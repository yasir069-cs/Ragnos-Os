import { randomUUID } from 'node:crypto';
import { getKuwaitTodayIso, inferPaymentMethodFromBreakdown, validatePaymentBreakdown } from '../../src/lib/gymCalculations.ts';
import type { DeskPlan } from '../../src/lib/operationsDesk.ts';
import { isAdultPtEligible } from '../../src/lib/trainingEligibility.ts';
import type { MemberPtCheckout, PersonalTrainingAssignment, PtCategory, Receipt } from '../../src/types/ragnos.ts';
import { withConnection } from '../db/oracle.ts';
import { ApiRouteError } from '../security/asyncHandler.ts';
import type { SafeAuthUser } from '../security/auth.ts';
import { readDeskPaymentContext } from './deskPaymentContext.ts';
import { mapReceiptRow, writeReceipt } from './receipts.ts';

type Booking = { assignment: PersonalTrainingAssignment; receipt: Receipt };
type Row = Record<string, unknown>;

export async function checkoutMemberPt(
  input: MemberPtCheckout,
  actor: SafeAuthUser,
  catalogue: () => Promise<DeskPlan[]>,
): Promise<Booking> {
  const { requestId, memberId, trainerId, planId, paymentBreakdown, format } = input;
  const assignmentId = `pt-${requestId}`;
  const receiptId = `rec-pt-${requestId}`;
  const cardBrand = paymentBreakdown.knetKwd > 0 ? input.knetCardBrand : undefined;
  const method = inferPaymentMethodFromBreakdown(paymentBreakdown);
  const payment = await readDeskPaymentContext(actor);
  const plans = await catalogue();
  const selected = payment.methods.find((entry) => entry.id === input.paymentMethodId);
  const allowed = new Set(payment.methods.map((entry) => entry.channelBucket));
  const channels = [['cash', paymentBreakdown.cashKwd], ['knet', paymentBreakdown.knetKwd],
    ['card', paymentBreakdown.cardKwd], ['bank_transfer', paymentBreakdown.bankTransferKwd]] as const;

  const book = () => withConnection(async (conn): Promise<Booking> => {
    const member = (await conn.execute<Row>(
      'SELECT id, member_code, full_name_en, full_name_ar, phone, gender, dob FROM members WHERE id = :id FOR UPDATE',
      { id: memberId },
    )).rows?.[0];
    if (!member) throw new ApiRouteError(404, 'MEMBER_NOT_FOUND', 'Select an existing gym member.');
    const stored = (await conn.execute<Row>(
      'SELECT * FROM receipts WHERE id = :id', { id: receiptId },
    )).rows?.[0];
    if (stored) {
      const previous = (await conn.execute<Row>(
        'SELECT * FROM pt_assignments WHERE id = :id AND receipt_id = :receiptId', { id: assignmentId, receiptId },
      )).rows?.[0];
      if (!previous || previous.MEMBER_ID !== memberId || previous.TRAINER_ID !== trainerId ||
          previous.PLAN_ID !== planId || Number(previous.TOTAL_SESSIONS) !== input.expectedUnits ||
          Number(previous.SESSION_DURATION_MINS) !== input.expectedDuration ||
          stored.PAYMENT_METHOD !== method || (stored.PAYMENT_METHOD_ID ?? undefined) !== input.paymentMethodId ||
          (stored.KNET_CARD_BRAND ?? undefined) !== cardBrand || Number(stored.SUBTOTAL_KWD) !== input.expectedFee ||
          channels.some(([key, amount]) => Number(stored[`${key.toUpperCase()}_KWD`]) !== amount)) {
        throw new ApiRouteError(409, 'PT_CHECKOUT_ALREADY_USED', 'This payment request was used for a different PT booking.');
      }
      const itemRows = (await conn.execute<Row>(
        'SELECT * FROM receipt_items WHERE receipt_id = :id', { id: receiptId },
      )).rows ?? [];
      const items = itemRows.map((item) => ({ id: String(item.ID), category: 'pt',
        descriptionEn: String(item.DESCRIPTION_EN), descriptionAr: String(item.DESCRIPTION_AR),
        quantity: Number(item.QUANTITY), unitPriceKwd: Number(item.UNIT_PRICE_KWD) }));
      return {
        assignment: {
          id: assignmentId, memberId, trainerId, planId, clientType: 'member',
          category: previous.CATEGORY as PtCategory, sessionDurationMins: Number(previous.SESSION_DURATION_MINS),
          packageNameEn: String(previous.PACKAGE_NAME_EN), packageNameAr: String(previous.PACKAGE_NAME_AR),
          totalSessions: Number(previous.TOTAL_SESSIONS), completedSessions: Number(previous.COMPLETED_SESSIONS),
          priceKwd: Number(previous.PRICE_KWD), paymentMethod: method, paymentBreakdown, receiptId,
          startDate: String(previous.START_DATE), status: previous.STATUS as PersonalTrainingAssignment['status'],
          goalEn: String(previous.GOAL_EN ?? ''), goalAr: String(previous.GOAL_AR ?? ''),
        },
        receipt: mapReceiptRow(stored, new Map([[receiptId, items]])) as Receipt,
      };
    }

    const today = getKuwaitTodayIso();
    if (!isAdultPtEligible(member.DOB ? String(member.DOB) : undefined, today)) {
      throw new ApiRouteError(409, 'PT_AGE_INELIGIBLE', 'Personal Training requires a date of birth showing age 18+.');
    }
    const plan = plans.find((entry) => entry.id === planId && entry.scope === 'member' && entry.active);
    if (!plan || plan.category === 'time_based' || plan.category === 'visit_count' ||
        plan.feeKwd !== input.expectedFee || plan.units !== input.expectedUnits || plan.duration !== input.expectedDuration) {
      throw new ApiRouteError(409, 'PT_PLAN_CHANGED', 'The member PT plan changed. Refresh the catalog and review the current terms.');
    }
    const trainer = (await conn.execute<Row>(
      "SELECT id FROM staff_members WHERE id = :id AND status = 'active' AND role IN ('Senior Coach', 'Trainer') FOR UPDATE",
      { id: trainerId },
    )).rows?.[0];
    if (!trainer) throw new ApiRouteError(409, 'PT_TRAINER_UNAVAILABLE', 'Select an active gym trainer.');
    const duplicate = (await conn.execute<Row>(
      `SELECT id FROM pt_assignments WHERE member_id = :memberId AND trainer_id = :trainerId
        AND start_date = :today AND status = 'active'
        AND (plan_id = :planId OR (plan_id IS NULL AND category = :category AND total_sessions = :units
          AND LOWER(package_name_en) = LOWER(:name))) FETCH FIRST 1 ROW ONLY`,
      { memberId, trainerId, today, planId, category: plan.category, units: plan.units, name: plan.nameEn },
    )).rows?.length;
    if (duplicate) throw new ApiRouteError(409, 'PT_BOOKING_EXISTS', 'This member already has the plan with the trainer for today.');
    if ((input.paymentMethodId && selected?.channelBucket !== method) ||
        channels.some(([channel, amount]) => amount > 0 && !allowed.has(channel))) {
      throw new ApiRouteError(403, 'PAYMENT_METHOD_NOT_PERMITTED', 'Use a payment method permitted for your account.');
    }
    if (paymentBreakdown.knetKwd > 0 && !cardBrand) {
      throw new ApiRouteError(400, 'KNET_CARD_BRAND_REQUIRED', 'Select Mastercard or Visa for KNET.');
    }
    if (!validatePaymentBreakdown(plan.feeKwd, paymentBreakdown).valid) {
      throw new ApiRouteError(400, 'PAYMENT_MISMATCH', 'The payment must match the PT plan price.');
    }
    const number = (await conn.execute<{ MAX_NUM: number }>(
      `SELECT MAX(TO_NUMBER(REGEXP_SUBSTR(receipt_number, '^[0-9]{1,14}$'))) AS max_num FROM receipts`
    )).rows?.[0]?.MAX_NUM;
    const receipt: Receipt = {
      id: receiptId, receiptNumber: String(Math.max(10000, Number(number ?? 0)) + 1), idempotencyKey: requestId,
      createdAt: new Date().toISOString(), memberId, linkedEntityId: assignmentId, purpose: 'pt_package',
      memberNameEn: String(member.FULL_NAME_EN), memberNameAr: String(member.FULL_NAME_AR),
      memberPhone: String(member.PHONE), memberCode: String(member.MEMBER_CODE), memberGender: member.GENDER === 'women' ? 'women' : 'men',
      items: [{ id: randomUUID(), category: 'pt', quantity: 1, unitPriceKwd: plan.feeKwd,
        descriptionEn: `PT · ${plan.nameEn}`, descriptionAr: `تدريب شخصي · ${plan.nameAr}` }],
      subtotalKwd: plan.feeKwd, discountKwd: 0, taxRatePercent: 0, taxAmountKwd: 0, lockerDepositKwd: 0,
      grandTotalKwd: plan.feeKwd, paidAmountKwd: plan.feeKwd, paymentMethod: method, paymentBreakdown,
      paymentMethodId: selected?.id, paymentMethodLabelEn: selected?.nameEn, paymentMethodLabelAr: selected?.nameAr,
      knetCardBrand: cardBrand, remarks: input.remarks, status: 'PAID', format,
      createdByRole: actor.role, createdByName: actor.fullNameEn, gymSnapshot: payment.snapshot,
    };
    const assignment: PersonalTrainingAssignment = {
      id: assignmentId, memberId, trainerId, planId, clientType: 'member', category: plan.category,
      sessionDurationMins: plan.duration, packageNameEn: plan.nameEn, packageNameAr: plan.nameAr,
      totalSessions: plan.units, completedSessions: 0, priceKwd: plan.feeKwd, paymentMethod: method,
      paymentBreakdown, receiptId, startDate: today, goalEn: '', goalAr: '', status: 'active',
    };
    await writeReceipt(conn, receipt, false);
    await conn.execute(
      `INSERT INTO pt_assignments (id, member_id, client_type, plan_id, trainer_id, category, session_duration_mins,
        package_name_en, package_name_ar, total_sessions, price_kwd, payment_method, payment_breakdown_json,
        receipt_id, start_date, status)
      VALUES (:id, :memberId, 'member', :planId, :trainerId, :category, :duration, :nameEn, :nameAr,
        :units, :price, :method, :breakdown, :receiptId, :today, 'active')`,
      { id: assignmentId, memberId, planId, trainerId, category: plan.category, duration: plan.duration,
        nameEn: plan.nameEn, nameAr: plan.nameAr, units: plan.units, price: plan.feeKwd, method,
        breakdown: JSON.stringify(paymentBreakdown), receiptId, today },
    );
    await conn.commit();
    return { receipt, assignment };
  });

  try {
    return await book();
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('ORA-00001')) throw error;
    return book();
  }
}
