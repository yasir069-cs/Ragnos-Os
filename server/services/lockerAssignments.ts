import { randomUUID } from 'node:crypto';
import type { Connection } from 'oracledb';
import { getKuwaitDateTime, getKuwaitTodayIso, formatKnetCardLabel, getDefaultPaymentBreakdown, roundKwd, validatePaymentBreakdown } from '../../src/lib/gymCalculations.ts';
import { canUserUsePaymentMethod, lockerRentalEndDate, memberCanRentLocker, validateLockerAssignmentEligibility } from '../../src/lib/modules4to10.ts';
import type { LockerAssignmentRecord, LockerPlan, LockerUnit, PaymentMethodConfig, Receipt } from '../../src/types/ragnos.ts';
import { ApiRouteError } from '../security/asyncHandler.ts';
import type { SafeAuthUser } from '../security/auth.ts';
import type { lockerAssignSchema } from '../security/schemas.ts';
import type { z } from 'zod';
import { initialGymSettings } from '../../src/data/mockData.ts';
import { readPaymentMethods } from './paymentMethods.ts';
import { mapReceiptRow, writeReceipt } from './receipts.ts';

type Row = Record<string, unknown>;
type AssignmentInput = z.infer<typeof lockerAssignSchema>;
export type LockerAssignmentPayload = { assignment: LockerAssignmentRecord; receipt: Receipt; locker: LockerUnit };

function optionalText(value: unknown): string | undefined {
  return value == null ? undefined : String(value);
}

export function mapLocker(row: Row): LockerUnit {
  return {
    id: String(row.ID), lockerNumber: String(row.LOCKER_NUMBER), size: row.SIZE_CODE === 'big' ? 'big' : 'small', gender: row.GENDER as LockerUnit['gender'],
    status: row.STATUS as LockerUnit['status'], monthlyFeeKwd: Number(row.MONTHLY_FEE_KWD),
    depositKwd: Number(row.DEPOSIT_KWD), assignedMemberId: optionalText(row.ASSIGNED_MEMBER_ID),
    zone: optionalText(row.ZONE_NAME), planId: optionalText(row.PLAN_ID),
    planNameEn: optionalText(row.PLAN_NAME_EN), planNameAr: optionalText(row.PLAN_NAME_AR),
    receiptId: optionalText(row.RECEIPT_ID), receiptNumber: optionalText(row.RECEIPT_NUMBER),
    startDate: optionalText(row.START_DATE), endDate: optionalText(row.END_DATE),
  };
}

export function mapLockerHistory(row: Row): LockerAssignmentRecord {
  return {
    id: String(row.ID), lockerId: String(row.LOCKER_ID), lockerNumber: String(row.LOCKER_NUMBER),
    zone: String(row.ZONE_NAME ?? 'Men Section'), gender: row.GENDER as LockerAssignmentRecord['gender'],
    memberId: String(row.MEMBER_ID), memberCode: String(row.MEMBER_CODE),
    memberNameEn: String(row.MEMBER_NAME_EN), memberNameAr: String(row.MEMBER_NAME_AR),
    planId: optionalText(row.PLAN_ID), planNameEn: String(row.PLAN_NAME_EN ?? ''),
    planNameAr: String(row.PLAN_NAME_AR ?? ''), startDate: String(row.START_DATE), endDate: String(row.END_DATE),
    feeKwd: Number(row.FEE_KWD), discountKwd: Number(row.DISCOUNT_KWD), paidKwd: Number(row.PAID_KWD),
    paymentMethodLabelEn: String(row.PAYMENT_METHOD_LABEL_EN ?? ''),
    paymentMethodLabelAr: String(row.PAYMENT_METHOD_LABEL_AR ?? ''),
    receiptId: optionalText(row.RECEIPT_ID), receiptNumber: optionalText(row.RECEIPT_NUMBER),
    action: row.ACTION_TYPE as LockerAssignmentRecord['action'], timestamp: String(row.EVENT_TIMESTAMP),
    performedByName: String(row.PERFORMED_BY_NAME), performedByRole: row.PERFORMED_BY_ROLE as SafeAuthUser['role'],
  };
}

export function mapLockerPlan(row: Row): LockerPlan {
  return {
    id: String(row.ID), nameEn: String(row.NAME_EN), nameAr: String(row.NAME_AR),
    size: row.SIZE_CODE === 'big' ? 'big' : 'small', durationMonths: row.DURATION_MONTHS == null ? undefined : Number(row.DURATION_MONTHS),
    durationDays: Number(row.DURATION_DAYS), feeKwd: Number(row.FEE_KWD),
    depositKwd: Number(row.DEPOSIT_KWD ?? 0), isActive: Number(row.IS_ACTIVE) === 1,
  };
}

export function validateLockerChange(locker: LockerUnit, input: AssignmentInput): void {
  if (input.isRenewal) {
    if (locker.status !== 'occupied' || locker.assignedMemberId !== input.memberId) {
      throw new ApiRouteError(409, 'LOCKER_RENEWAL_OWNER_MISMATCH', 'Only the current holder can renew this locker.');
    }
    if (locker.endDate && (input.endDate <= locker.endDate || input.startDate <= locker.endDate)) {
      throw new ApiRouteError(409, 'LOCKER_RENEWAL_OVERLAP', 'Renewal must extend the current booking without overlapping it.');
    }
    return;
  }
  const check = validateLockerAssignmentEligibility(locker);
  if (!check.ok) {
    throw new ApiRouteError(409, check.errorCode!, 'This locker is occupied or under maintenance.');
  }
}

export function validateLockerPlanForBooking(locker: LockerUnit, plan: LockerPlan, input: AssignmentInput): void {
  if ((locker.size ?? 'small') !== (plan.size ?? 'small')) {
    throw new ApiRouteError(400, 'LOCKER_SIZE_MISMATCH', 'Choose a plan for this locker size.');
  }
  if (plan.durationMonths && lockerRentalEndDate(input.startDate, plan) !== input.endDate) {
    throw new ApiRouteError(400, 'INVALID_LOCKER_PERIOD', 'The dates must match the selected locker plan.');
  }
}

export function buildLockerAssignment({
  input, locker, plan, actor, methods, receiptNumber, gymSnapshot = initialGymSettings,
}: {
  input: AssignmentInput; locker: LockerUnit; plan: LockerPlan; actor: SafeAuthUser;
  methods: PaymentMethodConfig[]; receiptNumber: string; gymSnapshot?: Receipt['gymSnapshot'];
}): LockerAssignmentPayload {
  const permitted = methods.filter((method) => canUserUsePaymentMethod(method, actor));
  const selected = input.paymentMethodConfigId
    ? permitted.find((method) => method.id === input.paymentMethodConfigId)
    : permitted.find((method) => method.channelBucket === input.paymentMethod);
  const isSplit = input.paymentMethod === 'split';
  if ((!isSplit && selected?.channelBucket !== input.paymentMethod) ||
      (input.paymentMethodConfigId && !selected) || permitted.length === 0) {
    throw new ApiRouteError(403, 'PAYMENT_METHOD_NOT_PERMITTED', 'Selected payment method is not permitted for your account.');
  }
  const feeKwd = roundKwd(plan.feeKwd);
  const discountKwd = roundKwd(Math.min(feeKwd, input.discountKwd));
  const deposit = input.isRenewal ? 0 : roundKwd(plan.depositKwd ?? 0);
  const total = roundKwd(feeKwd - discountKwd + deposit);
  const breakdown = isSplit ? input.paymentBreakdown : getDefaultPaymentBreakdown(input.paymentMethod, total);
  if (!breakdown || !validatePaymentBreakdown(total, breakdown).valid) {
    throw new ApiRouteError(400, 'PAYMENT_MISMATCH', 'The split payment must match the locker fee.');
  }
  const buckets = [
    ['cash', breakdown.cashKwd], ['knet', breakdown.knetKwd],
    ['card', breakdown.cardKwd], ['bank_transfer', breakdown.bankTransferKwd],
  ] as const;
  if (buckets.some(([bucket, amount]) => amount > 0 && !permitted.some((method) => method.channelBucket === bucket))) {
    throw new ApiRouteError(403, 'PAYMENT_METHOD_NOT_PERMITTED', 'One of the split payment methods is forbidden.');
  }
  if (breakdown.knetKwd > 0 && !input.knetCardBrand) {
    throw new ApiRouteError(400, 'KNET_CARD_BRAND_REQUIRED', 'Select Mastercard or Visa for KNET.');
  }
  const labelEn = isSplit ? 'Split Payment' : input.knetCardBrand && breakdown.knetKwd > 0
    ? formatKnetCardLabel(input.knetCardBrand, 'en') : selected!.nameEn;
  const labelAr = isSplit ? 'دفع مقسّم' : input.knetCardBrand && breakdown.knetKwd > 0
    ? formatKnetCardLabel(input.knetCardBrand, 'ar') : selected!.nameAr;
  const timestamp = getKuwaitDateTime().isoTimestamp;
  const receipt: Receipt = {
    id: randomUUID(), receiptNumber, createdAt: timestamp, memberId: input.memberId,
    purpose: 'locker_rental', linkedEntityId: locker.id, idempotencyKey: input.idempotencyKey,
    memberNameEn: input.memberNameEn ?? 'Member', memberNameAr: input.memberNameAr ?? input.memberNameEn ?? 'عضو',
    memberCode: input.memberCode ?? input.memberId, memberPhone: input.memberPhone ?? '',
    memberGender: input.memberGender ?? locker.gender, membershipStartDate: input.startDate, membershipEndDate: input.endDate,
    items: [{
      id: randomUUID(), category: 'locker',
      descriptionEn: `Locker ${locker.lockerNumber} · ${plan.nameEn} (${input.startDate} to ${input.endDate})`,
      descriptionAr: `خزانة ${locker.lockerNumber} · ${plan.nameAr} (${input.startDate} إلى ${input.endDate})`,
      quantity: 1, unitPriceKwd: feeKwd,
    }],
    subtotalKwd: feeKwd, discountKwd, discountReason: discountKwd > 0 ? 'Locker rental discount' : undefined,
    approvedBy: discountKwd > 0 ? actor.fullNameEn : undefined,
    remarks: input.remarks ?? undefined, taxRatePercent: 0, taxAmountKwd: 0, lockerDepositKwd: deposit,
    grandTotalKwd: total, paidAmountKwd: total, paymentMethod: input.paymentMethod,
    paymentMethodId: isSplit ? undefined : selected?.id, paymentMethodLabelEn: labelEn,
    paymentMethodLabelAr: labelAr, paymentBreakdown: breakdown,
    knetCardBrand: breakdown.knetKwd > 0 ? input.knetCardBrand : undefined, status: 'PAID',
    format: input.format, createdByRole: actor.role, createdByName: actor.fullNameEn, gymSnapshot,
  };
  const assignment: LockerAssignmentRecord = {
    id: randomUUID(), lockerId: locker.id, lockerNumber: locker.lockerNumber,
    zone: locker.zone ?? 'Men Section', gender: locker.gender, memberId: input.memberId,
    memberCode: receipt.memberCode, memberNameEn: receipt.memberNameEn, memberNameAr: receipt.memberNameAr,
    planId: plan.id, planNameEn: plan.nameEn, planNameAr: plan.nameAr, startDate: input.startDate, endDate: input.endDate,
    feeKwd, discountKwd, paidKwd: total, paymentMethodLabelEn: labelEn, paymentMethodLabelAr: labelAr,
    receiptId: receipt.id, receiptNumber, action: input.isRenewal ? 'renewed' : 'assigned',
    performedByName: actor.fullNameEn, performedByRole: actor.role, timestamp,
  };
  return { assignment, receipt, locker: {
    ...locker, status: 'occupied', assignedMemberId: input.memberId,
    startDate: input.startDate, endDate: input.endDate, monthlyFeeKwd: feeKwd,
    planId: plan.id, planNameEn: plan.nameEn, planNameAr: plan.nameAr, receiptId: receipt.id, receiptNumber,
  } };
}

export function assertSameBooking(
  previous: LockerAssignmentRecord, previousReceipt: Receipt, lockerId: string, input: AssignmentInput
): void {
  if (previous.lockerId !== lockerId || previous.memberId !== input.memberId ||
      previous.planId !== input.lockerPlanId || previous.startDate !== input.startDate ||
      previous.endDate !== input.endDate || previous.action !== (input.isRenewal ? 'renewed' : 'assigned') ||
      previousReceipt.paymentMethod !== input.paymentMethod ||
      previousReceipt.knetCardBrand !== input.knetCardBrand ||
      previous.discountKwd !== roundKwd(Math.min(previous.feeKwd, input.discountKwd)) ||
      (input.paymentMethod !== 'split' && input.paymentMethodConfigId &&
        previousReceipt.paymentMethodId !== input.paymentMethodConfigId)) {
    throw new ApiRouteError(409, 'IDEMPOTENCY_CONFLICT', 'This request key belongs to a different booking.');
  }
}

const snapshotColumns = {
  gymNameEn: 'GYM_NAME_EN', gymNameAr: 'GYM_NAME_AR', taglineEn: 'TAGLINE_EN', taglineAr: 'TAGLINE_AR',
  logoUrl: 'LOGO_URL', logoBackdrop: 'LOGO_BACKDROP', addressEn: 'ADDRESS_EN', addressAr: 'ADDRESS_AR',
  phone: 'PHONE', email: 'EMAIL', website: 'WEBSITE', instagram: 'INSTAGRAM',
  operatingHoursEn: 'OPERATING_HOURS_EN', operatingHoursAr: 'OPERATING_HOURS_AR', crNumber: 'CR_NUMBER',
  termsEn: 'TERMS_EN', termsAr: 'TERMS_AR', signatureName: 'SIGNATURE_NAME', stampLabel: 'STAMP_LABEL',
  receiptFooterEn: 'RECEIPT_FOOTER_EN', receiptFooterAr: 'RECEIPT_FOOTER_AR',
} as const;

function mapGymSnapshot(row?: Row): Receipt['gymSnapshot'] {
  if (!row) return initialGymSettings;
  return {
    ...Object.fromEntries(Object.entries(snapshotColumns).map(([key, column]) => [key, row[column] ?? ''])),
    showStamp: Number(row.SHOW_STAMP) === 1,
  } as Receipt['gymSnapshot'];
}

async function writeLockerHistory(conn: Connection, assignment: LockerAssignmentRecord): Promise<void> {
  await conn.execute(
    `INSERT INTO locker_assignments (
       id, locker_id, locker_number, zone_name, gender, member_id, member_code, member_name_en, member_name_ar,
       plan_id, plan_name_en, plan_name_ar, start_date, end_date, fee_kwd, discount_kwd, paid_kwd,
       payment_method_label_en, payment_method_label_ar, receipt_id, receipt_number,
       action_type, performed_by_name, performed_by_role, event_timestamp
     ) VALUES (
       :id, :lockerId, :lockerNumber, :zone, :gender, :memberId, :memberCode, :memberNameEn, :memberNameAr,
       :planId, :planNameEn, :planNameAr, :startDate, :endDate, :feeKwd, :discountKwd, :paidKwd,
       :paymentMethodLabelEn, :paymentMethodLabelAr, :receiptId, :receiptNumber,
       :action, :performedByName, :performedByRole, :timestamp
     )`,
    {
      ...assignment, planId: assignment.planId ?? null,
      receiptId: assignment.receiptId ?? null, receiptNumber: assignment.receiptNumber ?? null,
    }
  );
}

export async function assignOracleLocker(
  conn: Connection, lockerId: string, input: AssignmentInput, actor: SafeAuthUser
): Promise<{ payload: LockerAssignmentPayload; replay: boolean }> {
  // Lock the member before checking for other lockers. All locker bookings for that member serialize here.
  const member = (await conn.execute<Row>(
    `SELECT id, member_code, full_name_en, full_name_ar, phone, gender, plan_id, status, start_date, end_date FROM members WHERE id = :id FOR UPDATE`,
    { id: input.memberId }
  )).rows?.[0];
  if (!member) throw new ApiRouteError(404, 'MEMBER_NOT_FOUND', 'Member not found.');

  const lockerRow = (await conn.execute<Row>(
    'SELECT * FROM lockers WHERE id = :id FOR UPDATE', { id: lockerId }
  )).rows?.[0];
  if (!lockerRow) throw new ApiRouteError(404, 'LOCKER_NOT_FOUND', 'Locker not found.');
  const locker = mapLocker(lockerRow);

  const previousReceipt = (await conn.execute<Row>(
    'SELECT * FROM receipts WHERE idempotency_key = :requestKey', { requestKey: input.idempotencyKey }
  )).rows?.[0];
  if (previousReceipt) {
    const receiptId = String(previousReceipt.ID);
    const previousAssignment = (await conn.execute<Row>(
      `SELECT * FROM locker_assignments WHERE receipt_id = :receiptId
       AND action_type IN ('assigned', 'renewed')`, { receiptId }
    )).rows?.[0];
    if (!previousAssignment) {
      throw new ApiRouteError(409, 'IDEMPOTENCY_CONFLICT', 'This request key belongs to a different operation.');
    }
    const assignment = mapLockerHistory(previousAssignment);
    const rows = (await conn.execute<Row>(
      'SELECT * FROM receipt_items WHERE receipt_id = :receiptId', { receiptId }
    )).rows ?? [];
    const items = rows.map((row) => ({
      id: String(row.ID), category: 'locker', descriptionEn: String(row.DESCRIPTION_EN),
      descriptionAr: String(row.DESCRIPTION_AR), quantity: Number(row.QUANTITY), unitPriceKwd: Number(row.UNIT_PRICE_KWD),
    }));
    const receipt = mapReceiptRow(previousReceipt, new Map([[receiptId, items]])) as Receipt;
    assertSameBooking(assignment, receipt, lockerId, input);
    return { payload: { assignment, receipt, locker }, replay: true };
  }

  if (!memberCanRentLocker({
    planId: String(member.PLAN_ID ?? ''), status: member.STATUS as 'active',
    startDate: String(member.START_DATE), endDate: String(member.END_DATE),
  }, getKuwaitTodayIso())) {
    throw new ApiRouteError(409, 'ACTIVE_MEMBERSHIP_REQUIRED', 'Locker rental requires an active gym membership.');
  }
  const otherLocker = (await conn.execute<Row>(
    `SELECT locker_number FROM lockers WHERE status = 'occupied' AND assigned_member_id = :memberId
     AND id <> :lockerId FETCH FIRST 1 ROW ONLY`, { memberId: input.memberId, lockerId }
  )).rows?.[0];
  if (otherLocker) {
    throw new ApiRouteError(409, 'MEMBER_ALREADY_HAS_LOCKER',
      `This member already has locker ${String(otherLocker.LOCKER_NUMBER)}. Release or renew it first.`);
  }
  validateLockerChange(locker, input);
  if (member.GENDER !== locker.gender) {
    throw new ApiRouteError(400, 'LOCKER_MEMBER_GENDER_MISMATCH', 'This locker is unavailable for the member’s section.');
  }
  const planRow = (await conn.execute<Row>(
    'SELECT * FROM locker_plans WHERE id = :id AND is_active = 1', { id: input.lockerPlanId }
  )).rows?.[0];
  if (!planRow) throw new ApiRouteError(400, 'INVALID_LOCKER_PLAN', 'Select an active locker plan.');
  const plan = mapLockerPlan(planRow);
  validateLockerPlanForBooking(locker, plan, input);
  const settings = (await conn.execute<Row>("SELECT * FROM gym_settings WHERE id = 'default'")).rows?.[0];
  const methods = await readPaymentMethods(conn, true);
  const receiptCounter = (await conn.execute<{ MAX_NUM: number }>(
    `SELECT MAX(TO_NUMBER(REGEXP_SUBSTR(receipt_number, '^[0-9]{1,14}$'))) AS max_num FROM receipts`
  )).rows?.[0];
  const payload = buildLockerAssignment({
    input: {
      ...input, memberCode: String(member.MEMBER_CODE), memberNameEn: String(member.FULL_NAME_EN),
      memberNameAr: String(member.FULL_NAME_AR), memberPhone: String(member.PHONE), memberGender: locker.gender,
    },
    locker, plan, actor, methods,
    receiptNumber: String(Math.max(10000, Number(receiptCounter?.MAX_NUM ?? 0)) + 1),
    gymSnapshot: mapGymSnapshot(settings),
  });
  const updated = payload.locker;
  await conn.execute(
    `UPDATE lockers SET status = 'occupied', assigned_member_id = :memberId, start_date = :startDate, end_date = :endDate,
       monthly_fee_kwd = :fee, plan_id = :planId, plan_name_en = :nameEn, plan_name_ar = :nameAr,
       receipt_id = :receiptId, receipt_number = :receiptNumber WHERE id = :id`,
    {
      id: lockerId, memberId: input.memberId, startDate: input.startDate, endDate: input.endDate,
      fee: updated.monthlyFeeKwd, planId: updated.planId!, nameEn: updated.planNameEn!, nameAr: updated.planNameAr!,
      receiptId: payload.receipt.id, receiptNumber: payload.receipt.receiptNumber,
    }
  );
  await writeReceipt(conn, payload.receipt, false);
  await writeLockerHistory(conn, payload.assignment);
  await conn.commit();
  return { payload, replay: false };
}

export async function releaseOracleLocker(
  conn: Connection, lockerId: string, memberId: string, receiptId: string | null, actor: SafeAuthUser
): Promise<{ locker: LockerUnit; assignment?: LockerAssignmentRecord }> {
  const row = (await conn.execute<Row>('SELECT * FROM lockers WHERE id = :id FOR UPDATE', { id: lockerId })).rows?.[0];
  if (!row) throw new ApiRouteError(404, 'LOCKER_NOT_FOUND', 'Locker not found.');
  const locker = mapLocker(row);
  if (locker.status === 'available') return { locker };
  if (locker.status !== 'occupied' || locker.assignedMemberId !== memberId || (locker.receiptId ?? null) !== receiptId) {
    throw new ApiRouteError(409, 'LOCKER_CHANGED', 'The locker booking changed. Refresh and try again.');
  }
  const member = (await conn.execute<Row>(
    'SELECT member_code, full_name_en, full_name_ar FROM members WHERE id = :id', { id: memberId }
  )).rows?.[0];
  const { isoTimestamp, date } = getKuwaitDateTime();
  const assignment: LockerAssignmentRecord = {
    id: randomUUID(), lockerId, lockerNumber: locker.lockerNumber, zone: locker.zone ?? 'Men Section',
    gender: locker.gender, memberId, memberCode: String(member?.MEMBER_CODE ?? memberId),
    memberNameEn: String(member?.FULL_NAME_EN ?? 'Released'), memberNameAr: String(member?.FULL_NAME_AR ?? 'تم الإخلاء'),
    planId: locker.planId, planNameEn: locker.planNameEn ?? 'Released Locker', planNameAr: locker.planNameAr ?? 'إخلاء خزانة',
    startDate: locker.startDate ?? date, endDate: locker.endDate ?? date, feeKwd: 0, discountKwd: 0, paidKwd: 0,
    paymentMethodLabelEn: 'N/A', paymentMethodLabelAr: '—', receiptId: locker.receiptId, receiptNumber: locker.receiptNumber,
    action: 'released', performedByName: actor.fullNameEn, performedByRole: actor.role, timestamp: isoTimestamp,
  };
  await conn.execute(
    `UPDATE lockers SET status = 'available', assigned_member_id = NULL, start_date = NULL, end_date = NULL,
       plan_id = NULL, plan_name_en = NULL, plan_name_ar = NULL, receipt_id = NULL, receipt_number = NULL WHERE id = :id`,
    { id: lockerId }
  );
  await writeLockerHistory(conn, assignment);
  await conn.commit();
  return {
    assignment,
    locker: {
      ...locker, status: 'available', assignedMemberId: undefined, startDate: undefined, endDate: undefined,
      planId: undefined, planNameEn: undefined, planNameAr: undefined, receiptId: undefined, receiptNumber: undefined,
    },
  };
}
