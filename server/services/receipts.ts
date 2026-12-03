import type { Connection } from 'oracledb';
import type { Receipt } from '../../src/types/ragnos.ts';
import { getDefaultPaymentBreakdown } from '../../src/lib/gymCalculations.ts';
import { paymentMethodSchema, safeJsonParse } from '../security/schemas.ts';

export function mapReceiptRow(
  r: Record<string, unknown>,
  itemsByReceipt: Map<string, unknown[]>
) {
  const paidAmt = Number(r.PAID_AMOUNT_KWD);
  const paymentMethod = paymentMethodSchema.safeParse(r.PAYMENT_METHOD).data ?? 'knet';
  const cashKwd = Number(r.CASH_KWD ?? 0);
  const knetKwd = Number(r.KNET_KWD ?? 0);
  const cardKwd = Number(r.CARD_KWD ?? 0);
  const bankTransferKwd = Number(r.BANK_TRANSFER_KWD ?? 0);
  const hasBreakdown = cashKwd + knetKwd + cardKwd + bankTransferKwd > 0;
  return {
    id: String(r.ID),
    receiptNumber: String(r.RECEIPT_NUMBER),
    createdAt: String(r.CREATED_AT),
    memberId: r.MEMBER_ID ? String(r.MEMBER_ID) : '',
    visitorId: r.VISITOR_ID ? String(r.VISITOR_ID) : undefined,
    purpose: r.PURPOSE ? String(r.PURPOSE) : undefined,
    linkedEntityId: r.LINKED_ENTITY_ID ? String(r.LINKED_ENTITY_ID) : undefined,
    idempotencyKey: r.IDEMPOTENCY_KEY ? String(r.IDEMPOTENCY_KEY) : undefined,
    memberNameEn: String(r.MEMBER_NAME_EN),
    memberNameAr: String(r.MEMBER_NAME_AR),
    memberCode: String(r.MEMBER_CODE),
    memberPhone: String(r.MEMBER_PHONE),
    memberGender: String(r.MEMBER_GENDER),
    membershipStartDate: r.MEMBERSHIP_START_DATE ? String(r.MEMBERSHIP_START_DATE) : undefined,
    membershipEndDate: r.MEMBERSHIP_END_DATE ? String(r.MEMBERSHIP_END_DATE) : undefined,
    items: itemsByReceipt.get(String(r.ID)) || [],
    subtotalKwd: Number(r.SUBTOTAL_KWD),
    discountKwd: Number(r.DISCOUNT_KWD),
    discountReason: r.DISCOUNT_REASON ? String(r.DISCOUNT_REASON) : undefined,
    approvedBy: r.APPROVED_BY ? String(r.APPROVED_BY) : undefined,
    remarks: r.REMARKS ? String(r.REMARKS) : undefined,
    taxRatePercent: Number(r.TAX_RATE_PERCENT),
    taxAmountKwd: Number(r.TAX_AMOUNT_KWD),
    lockerDepositKwd: Number(r.LOCKER_DEPOSIT_KWD),
    grandTotalKwd: Number(r.GRAND_TOTAL_KWD),
    paidAmountKwd: paidAmt,
    paymentMethod,
    paymentMethodId: r.PAYMENT_METHOD_ID ? String(r.PAYMENT_METHOD_ID) : undefined,
    paymentMethodLabelEn: r.PAYMENT_METHOD_LABEL_EN ? String(r.PAYMENT_METHOD_LABEL_EN) : undefined,
    paymentMethodLabelAr: r.PAYMENT_METHOD_LABEL_AR ? String(r.PAYMENT_METHOD_LABEL_AR) : undefined,
    knetCardBrand: r.KNET_CARD_BRAND === 'mastercard' || r.KNET_CARD_BRAND === 'visa' ? r.KNET_CARD_BRAND : undefined,
    paymentBreakdown: hasBreakdown
      ? { cashKwd, knetKwd, cardKwd, bankTransferKwd }
      : getDefaultPaymentBreakdown(paymentMethod, paidAmt),
    status: String(r.STATUS),
    format: String(r.FORMAT),
    createdByRole: String(r.CREATED_BY_ROLE),
    createdByName: String(r.CREATED_BY_NAME),
    gymSnapshot: safeJsonParse(r.GYM_SNAPSHOT_JSON, {}),
  };
}

type NullableReceiptField = 'visitorId' | 'linkedEntityId' | 'idempotencyKey' |
  'membershipStartDate' | 'membershipEndDate' | 'remarks';
type ReceiptWrite = Omit<Receipt, 'gymSnapshot' | NullableReceiptField> &
  Partial<Record<NullableReceiptField, string | null>> & {
    gymSnapshot: Receipt['gymSnapshot'] | Record<string, unknown>;
  };

export async function writeReceipt(
  conn: Connection,
  r: ReceiptWrite,
  inventoryPosted: boolean
): Promise<void> {
  const { items: resolvedItems, subtotalKwd, discountKwd, discountReason, approvedBy,
    taxRatePercent: liveTaxRate, taxAmountKwd, lockerDepositKwd, grandTotalKwd, paidAmountKwd,
    paymentBreakdown: bd } = r;
  if (!bd) throw new Error('A payment breakdown is required before writing a receipt.');
  await conn.execute(
    `INSERT INTO receipts (
       id, receipt_number, created_at, member_id, visitor_id, purpose, linked_entity_id, idempotency_key,
       member_name_en, member_name_ar, member_code, member_phone, member_gender,
       membership_start_date, membership_end_date,
       subtotal_kwd, discount_kwd, discount_reason, approved_by, remarks, tax_rate_percent, tax_amount_kwd,
       locker_deposit_kwd, grand_total_kwd, paid_amount_kwd,
       payment_method, cash_kwd, knet_kwd, card_kwd, bank_transfer_kwd,
       status, format, created_by_role, created_by_name, gym_snapshot_json, inventory_posted,
       payment_method_id, payment_method_label_en, payment_method_label_ar, knet_card_brand
     ) VALUES (
       :id, :receiptNumber, :createdAt, :memberId, :visitorId, :purpose, :linkedEntityId, :idempotencyKey,
       :memberNameEn, :memberNameAr, :memberCode, :memberPhone, :memberGender,
       :membershipStartDate, :membershipEndDate,
       :subtotalKwd, :discountKwd, :discountReason, :approvedBy, :remarks, :taxRatePercent, :taxAmountKwd,
       :lockerDepositKwd, :grandTotalKwd, :paidAmountKwd,
       :paymentMethod, :cashKwd, :knetKwd, :cardKwd, :bankTransferKwd,
       :status, :format, :createdByRole, :createdByName, :gymSnapshotJson, :inventoryPosted,
       :paymentMethodId, :paymentMethodLabelEn, :paymentMethodLabelAr, :knetCardBrand
     )`,
    {
      id: r.id,
      receiptNumber: r.receiptNumber,
      createdAt: r.createdAt,
      memberId: r.memberId || null,
      visitorId: r.visitorId || null,
      purpose: r.purpose || null,
      linkedEntityId: r.linkedEntityId || null,
      idempotencyKey: r.idempotencyKey || null,
      memberNameEn: r.memberNameEn,
      memberNameAr: r.memberNameAr,
      memberCode: r.memberCode,
      memberPhone: r.memberPhone,
      memberGender: r.memberGender,
      membershipStartDate: r.membershipStartDate || null,
      membershipEndDate: r.membershipEndDate || null,
      subtotalKwd,
      discountKwd,
      discountReason: discountReason ?? null,
      approvedBy: approvedBy ?? null,
      remarks: r.remarks || null,
      taxRatePercent: liveTaxRate,
      taxAmountKwd,
      lockerDepositKwd,
      grandTotalKwd,
      paidAmountKwd,
      paymentMethod: r.paymentMethod,
      cashKwd: bd.cashKwd,
      knetKwd: bd.knetKwd,
      cardKwd: bd.cardKwd,
      bankTransferKwd: bd.bankTransferKwd,
      status: r.status,
      format: r.format,
      createdByRole: r.createdByRole,
      createdByName: r.createdByName,
      gymSnapshotJson: JSON.stringify(r.gymSnapshot || {}),
      inventoryPosted: inventoryPosted ? 1 : 0,
      paymentMethodId: r.paymentMethodId ?? null,
      paymentMethodLabelEn: r.paymentMethodLabelEn ?? null,
      paymentMethodLabelAr: r.paymentMethodLabelAr ?? null,
      knetCardBrand: r.knetCardBrand ?? null,
    },
    { autoCommit: false }
  );

  for (const item of resolvedItems) {
    await conn.execute(
      `INSERT INTO receipt_items (
         id, receipt_id, category, description_en, description_ar,
         quantity, unit_price_kwd, inventory_item_id
       ) VALUES (
         :id, :receiptId, :category, :descriptionEn, :descriptionAr,
         :quantity, :unitPriceKwd, :inventoryItemId
       )`,
      {
        id: item.id,
        receiptId: r.id,
        category: item.category,
        descriptionEn: item.descriptionEn,
        descriptionAr: item.descriptionAr,
        quantity: item.quantity,
        unitPriceKwd: item.unitPriceKwd,
        inventoryItemId: item.inventoryItemId || null,
      },
      { autoCommit: false }
    );
  }
}
