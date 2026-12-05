import type {
  AttendanceRecord,
  DailyVisitorPlan,
  GenderSection,
  KnetCardBrand,
  LockerUnit,
  Member,
  MembershipHistoryEntry,
  MembershipPlan,
  PaymentBreakdown,
  PaymentMethod,
  PaymentStatus,
  Receipt,
  ReceiptLineItem,
  ReceiptPurpose,
  UserRole,
} from '../types/ragnos';

/**
 * Round a KWD monetary figure to 3 decimal places (1 KWD = 1000 Fils).
 */
export function roundKwd(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/**
 * Format KWD currency with exact 3 decimal places (e.g. KD 25.500).
 */
export function formatKwd(amount: number, lang: 'en' | 'ar' = 'en'): string {
  const safe = roundKwd(amount);
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
  return lang === 'ar' ? `${formatted} د.ك` : `KD ${formatted}`;
}

/**
 * Extract up to 8 local Kuwait digits, safely preserving 8-digit numbers that happen to begin with 965
 * while stripping explicit +965 / 00965 or 11-digit 965XXXXXXXX prefixes.
 */
export function extractKuwaitLocalDigits(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (
    trimmed.startsWith('+965') ||
    trimmed.startsWith('00965') ||
    (digits.startsWith('965') && digits.length > 8)
  ) {
    const afterPrefix = digits.startsWith('00965') ? digits.slice(5) : digits.slice(3);
    return afterPrefix.slice(0, 8);
  }
  return digits.slice(0, 8);
}

/**
 * Normalize a Kuwait phone number (+965 followed by up to 8 digits).
 */
export function normalizeKuwaitPhone(input: string): string {
  const local = extractKuwaitLocalDigits(input);
  return local ? `+965 ${local}` : '+965 ';
}

export function isValidKuwaitPhone(input: string): boolean {
  const local = extractKuwaitLocalDigits(input);
  return /^\d{8}$/.test(local);
}

export function normalizeCivilIdInput(input: string): string {
  return input.replace(/\D/g, '').slice(0, 12);
}

export function isValidCivilId(input?: string): boolean {
  if (!input || input.trim() === '') return true; // Civil ID is optional unless required by form
  return /^\d{12}$/.test(input.trim());
}

export function isValidRequiredCivilId(input?: string): boolean {
  return Boolean(input && /^\d{12}$/.test(input.trim()));
}

/**
 * Generates the next sequential numeric code (e.g. 1001, 1002... or 10001, 10002...)
 * safely handling deleted records and any legacy prefixed strings.
 */
export function getNextNumericCode(
  existingCodes: Array<string | undefined | null>,
  startAt: number
): string {
  let maxVal = startAt - 1;
  for (const raw of existingCodes) {
    if (!raw) continue;
    const digits = String(raw).replace(/\D/g, '');
    if (!digits) continue;
    const parsed = Number(digits);
    if (Number.isFinite(parsed) && parsed > maxVal) {
      maxVal = parsed;
    }
  }
  return String(maxVal + 1);
}

export interface DailyVisitorPlanMeta {
  id: DailyVisitorPlan;
  passType: 'time_based' | 'visit_count';
  durationDays: number;
  visitAllowance?: number;
  feeKwd: number;
  labelEn: string;
  labelAr: string;
}

export const DAILY_VISITOR_PLANS: Record<DailyVisitorPlan, DailyVisitorPlanMeta> = {
  '1_day': {
    id: '1_day',
    passType: 'time_based',
    durationDays: 1,
    feeKwd: 5.0,
    labelEn: '1 Day Pass',
    labelAr: 'تذكرة يوم واحد',
  },
  '1_week': {
    id: '1_week',
    passType: 'time_based',
    durationDays: 7,
    feeKwd: 15.0,
    labelEn: '1 Week Pass (7 Days)',
    labelAr: 'تذكرة أسبوع واحد (٧ أيام)',
  },
  '2_weeks': {
    id: '2_weeks',
    passType: 'time_based',
    durationDays: 14,
    feeKwd: 25.0,
    labelEn: '2 Weeks Pass (14 Days)',
    labelAr: 'تذكرة أسبوعين (١٤ يوماً)',
  },
  visit_5: {
    id: 'visit_5',
    passType: 'visit_count',
    durationDays: 30,
    visitAllowance: 5,
    feeKwd: 20.0,
    labelEn: '5 Visits Pass',
    labelAr: 'باقة ٥ زيارات',
  },
  visit_10: {
    id: 'visit_10',
    passType: 'visit_count',
    durationDays: 60,
    visitAllowance: 10,
    feeKwd: 35.0,
    labelEn: '10 Visits Pass',
    labelAr: 'باقة ١٠ زيارات',
  },
};

export function computeVisitorValidUntil(visitDate: string, plan: DailyVisitorPlan): string {
  const meta = DAILY_VISITOR_PLANS[plan] ?? DAILY_VISITOR_PLANS['1_day'];
  const base = /^\d{4}-\d{2}-\d{2}$/.test(visitDate)
    ? new Date(`${visitDate}T00:00:00Z`)
    : new Date();
  base.setUTCDate(base.getUTCDate() + Math.max(0, meta.durationDays - 1));
  return base.toISOString().slice(0, 10);
}

/**
 * Compute membership validity dates starting on the purchase/issuance date (today)
 * and ending at startIso + plan durationDays.
 */
export function computeMembershipDatesFromPlan(
  startIso: string,
  durationDays: number
): { startDate: string; endDate: string } {
  const cleanStart = /^\d{4}-\d{2}-\d{2}$/.test(startIso)
    ? startIso
    : getKuwaitTodayIso();
  const safeDays = Math.max(0, Math.round(Number(durationDays) || 0));
  return {
    startDate: cleanStart,
    endDate: shiftIsoDate(cleanStart, safeDays),
  };
}

/**
 * Compute inclusive calendar-month end date.
 * Examples:
 *   - 2026-12-01 + 1 month  -> 2026-12-31
 *   - 2027-01-01 + 3 months -> 2027-03-31
 *   - 2026-01-31 + 1 month  -> 2026-02-28 (clamped to month end)
 */
export function addCalendarMonthsInclusive(startIso: string, months: number): string {
  const cleanStart = /^\d{4}-\d{2}-\d{2}$/.test(startIso) ? startIso : getKuwaitTodayIso();
  const [y, m, d] = cleanStart.split('-').map(Number);
  const safeMonths = Math.max(1, Math.round(Number(months) || 1));
  const totalMonthIndex = m - 1 + safeMonths;
  const targetY = y + Math.floor(totalMonthIndex / 12);
  const targetM0 = totalMonthIndex % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetY, targetM0 + 1, 0)).getUTCDate();
  if (d > lastDayOfTargetMonth) {
    return new Date(Date.UTC(targetY, targetM0, lastDayOfTargetMonth)).toISOString().slice(0, 10);
  }
  const anniversaryMinusOne = new Date(Date.UTC(targetY, targetM0, d) - 86_400_000);
  return anniversaryMinusOne.toISOString().slice(0, 10);
}

export interface PlanPeriodCalculation {
  startDate: string;
  endDate: string;
  durationUnit: 'days' | 'months';
  durationDays: number;
  durationMonths: number;
  durationLabelEn: string;
  durationLabelAr: string;
}

export function formatPlanDurationLabels(
  plan: Pick<MembershipPlan, 'durationDays' | 'durationUnit' | 'durationMonths' | 'bonusDays'>
): { en: string; ar: string } {
  if (plan.durationUnit === 'months' && (plan.durationMonths ?? 0) > 0) {
    const m = Math.max(1, Math.round(plan.durationMonths!));
    const bonusPartEn = plan.bonusDays ? ` (incl. +${plan.bonusDays}d free)` : '';
    const bonusPartAr = plan.bonusDays ? ` (شامل +${plan.bonusDays} يوم مجاني)` : '';
    return {
      en: `${m} calendar ${m === 1 ? 'month' : 'months'}${bonusPartEn}`,
      ar: `${m} ${m === 1 ? 'شهر ميلادي' : 'أشهر ميلادية'}${bonusPartAr}`,
    };
  }
  const days = Math.max(1, Math.round(Number(plan.durationDays) || 1));
  const bonusPartEn = plan.bonusDays ? ` (incl. ${plan.bonusDays} free)` : '';
  const bonusPartAr = plan.bonusDays ? ` (شامل ${plan.bonusDays} مجاني)` : '';
  return {
    en: `${days} days${bonusPartEn}`,
    ar: `${days} يوم${bonusPartAr}`,
  };
}

export function calculatePlanPeriod(
  startIso: string,
  plan: Pick<MembershipPlan, 'durationDays' | 'durationUnit' | 'durationMonths' | 'bonusDays'>
): PlanPeriodCalculation {
  const cleanStart = /^\d{4}-\d{2}-\d{2}$/.test(startIso) ? startIso : getKuwaitTodayIso();
  const labels = formatPlanDurationLabels(plan);
  if (plan.durationUnit === 'months' && (plan.durationMonths ?? 0) > 0) {
    const months = Math.max(1, Math.round(plan.durationMonths!));
    const endDate = addCalendarMonthsInclusive(cleanStart, months);
    return {
      startDate: cleanStart,
      endDate,
      durationUnit: 'months',
      durationDays: Math.max(1, Math.round(Number(plan.durationDays) || months * 30)),
      durationMonths: months,
      durationLabelEn: labels.en,
      durationLabelAr: labels.ar,
    };
  }
  const safeDays = Math.max(1, Math.round(Number(plan.durationDays) || 1));
  const dates = computeMembershipDatesFromPlan(cleanStart, safeDays);
  return {
    startDate: dates.startDate,
    endDate: dates.endDate,
    durationUnit: 'days',
    durationDays: safeDays,
    durationMonths: 0,
    durationLabelEn: labels.en,
    durationLabelAr: labels.ar,
  };
}

export type DiscountValidationError =
  | 'INVALID_DISCOUNT'
  | 'NEGATIVE_DISCOUNT'
  | 'EXCEEDS_GROSS'
  | 'EXCEEDS_MAX_PERCENT';

export interface DiscountValidationResult {
  ok: boolean;
  errorCode?: DiscountValidationError;
  cleanDiscountKwd: number;
  discountPercent: number;
  maxAllowedKwd: number;
}

export function validateManualDiscount(params: {
  grossKwd: number;
  discountKwd: number;
  maxDiscountPercent?: number;
}): DiscountValidationResult {
  const gross = roundKwd(Math.max(0, Number(params.grossKwd) || 0));
  const raw = Number(params.discountKwd);
  const maxPct =
    params.maxDiscountPercent === undefined
      ? 100
      : Math.min(100, Math.max(0, Number(params.maxDiscountPercent) || 0));
  const maxAllowedKwd = roundKwd((gross * maxPct) / 100);

  if (!Number.isFinite(raw)) {
    return {
      ok: false,
      errorCode: 'INVALID_DISCOUNT',
      cleanDiscountKwd: 0,
      discountPercent: 0,
      maxAllowedKwd,
    };
  }
  const clean = roundKwd(raw);
  if (clean < 0) {
    return {
      ok: false,
      errorCode: 'NEGATIVE_DISCOUNT',
      cleanDiscountKwd: clean,
      discountPercent: 0,
      maxAllowedKwd,
    };
  }
  if (clean > gross + 0.0005) {
    return {
      ok: false,
      errorCode: 'EXCEEDS_GROSS',
      cleanDiscountKwd: clean,
      discountPercent: gross > 0 ? roundKwd((clean / gross) * 100) : 100,
      maxAllowedKwd,
    };
  }
  const pct = gross > 0 ? roundKwd((clean / gross) * 100) : 0;
  if (maxPct < 100 && clean > 0 && pct > maxPct + 0.01) {
    return {
      ok: false,
      errorCode: 'EXCEEDS_MAX_PERCENT',
      cleanDiscountKwd: clean,
      discountPercent: pct,
      maxAllowedKwd,
    };
  }
  return {
    ok: true,
    cleanDiscountKwd: clean,
    discountPercent: pct,
    maxAllowedKwd,
  };
}

export type UpgradeBlockReason = 'MEMBER_FROZEN' | 'MEMBER_CANCELLED';

export interface MembershipUpgradePreview {
  allowed: boolean;
  blockReason?: UpgradeBlockReason;
  mode: 'active_extension' | 'expired_restart' | 'blocked';
  oldPlanId: string;
  oldPlanNameEn: string;
  oldPlanNameAr: string;
  oldStartDate: string;
  oldEndDate: string;
  newPlanId: string;
  newPlanNameEn: string;
  newPlanNameAr: string;
  upgradeStartDate: string;
  upgradeEndDate: string;
  profileStartDate: string;
  profileEndDate: string;
  durationLabelEn: string;
  durationLabelAr: string;
  bonusDaysIncluded: number;
  grossPriceKwd: number;
  discountKwd: number;
  discountValidation: DiscountValidationResult;
  taxAmountKwd: number;
  finalPayableKwd: number;
}

export function previewMembershipUpgrade(params: {
  member: Pick<Member, 'id' | 'planId' | 'startDate' | 'endDate' | 'status'>;
  currentPlan?: Pick<MembershipPlan, 'id' | 'nameEn' | 'nameAr'>;
  newPlan: Pick<
    MembershipPlan,
    'id' | 'nameEn' | 'nameAr' | 'durationDays' | 'durationUnit' | 'durationMonths' | 'bonusDays' | 'priceKwd'
  >;
  todayIso?: string;
  proposedStartDate?: string;
  discountKwd?: number;
  taxRatePercent?: number;
  maxDiscountPercent?: number;
}): MembershipUpgradePreview {
  const todayIso = params.todayIso && /^\d{4}-\d{2}-\d{2}$/.test(params.todayIso)
    ? params.todayIso
    : getKuwaitTodayIso();
  const labels = formatPlanDurationLabels(params.newPlan);
  const bonusDaysIncluded = Math.max(0, Math.round(Number(params.newPlan.bonusDays) || 0));
  const grossPriceKwd = roundKwd(Math.max(0, Number(params.newPlan.priceKwd) || 0));
  const discountValidation = validateManualDiscount({
    grossKwd: grossPriceKwd,
    discountKwd: params.discountKwd ?? 0,
    maxDiscountPercent: params.maxDiscountPercent,
  });
  const effectiveDiscount = discountValidation.ok
    ? discountValidation.cleanDiscountKwd
    : Math.min(grossPriceKwd, Math.max(0, roundKwd(Number(params.discountKwd) || 0)));
  const afterDiscount = roundKwd(Math.max(0, grossPriceKwd - effectiveDiscount));
  const taxAmountKwd = roundKwd(
    afterDiscount * (Math.max(0, Number(params.taxRatePercent) || 0) / 100)
  );
  const finalPayableKwd = roundKwd(afterDiscount + taxAmountKwd);

  const oldPlanNameEn = params.currentPlan?.nameEn ?? params.member.planId;
  const oldPlanNameAr = params.currentPlan?.nameAr ?? params.member.planId;

  if (params.member.status === 'frozen' || params.member.status === 'cancelled') {
    return {
      allowed: false,
      blockReason: params.member.status === 'frozen' ? 'MEMBER_FROZEN' : 'MEMBER_CANCELLED',
      mode: 'blocked',
      oldPlanId: params.member.planId,
      oldPlanNameEn,
      oldPlanNameAr,
      oldStartDate: params.member.startDate,
      oldEndDate: params.member.endDate,
      newPlanId: params.newPlan.id,
      newPlanNameEn: params.newPlan.nameEn,
      newPlanNameAr: params.newPlan.nameAr,
      upgradeStartDate: params.member.startDate,
      upgradeEndDate: params.member.endDate,
      profileStartDate: params.member.startDate,
      profileEndDate: params.member.endDate,
      durationLabelEn: labels.en,
      durationLabelAr: labels.ar,
      bonusDaysIncluded,
      grossPriceKwd,
      discountKwd: effectiveDiscount,
      discountValidation,
      taxAmountKwd,
      finalPayableKwd,
    };
  }

  const isActiveCoverage =
    params.member.status === 'active' && params.member.endDate >= todayIso;

  if (isActiveCoverage) {
    const upgradeStartDate = shiftIsoDate(params.member.endDate, 1);
    const upgradeEndDate =
      params.newPlan.durationUnit === 'months' && (params.newPlan.durationMonths ?? 0) > 0
        ? addCalendarMonthsInclusive(upgradeStartDate, params.newPlan.durationMonths!)
        : shiftIsoDate(
            params.member.endDate,
            Math.max(1, Math.round(Number(params.newPlan.durationDays) || 1))
          );

    return {
      allowed: true,
      mode: 'active_extension',
      oldPlanId: params.member.planId,
      oldPlanNameEn,
      oldPlanNameAr,
      oldStartDate: params.member.startDate,
      oldEndDate: params.member.endDate,
      newPlanId: params.newPlan.id,
      newPlanNameEn: params.newPlan.nameEn,
      newPlanNameAr: params.newPlan.nameAr,
      upgradeStartDate,
      upgradeEndDate,
      profileStartDate: params.member.startDate,
      profileEndDate: upgradeEndDate,
      durationLabelEn: labels.en,
      durationLabelAr: labels.ar,
      bonusDaysIncluded,
      grossPriceKwd,
      discountKwd: effectiveDiscount,
      discountValidation,
      taxAmountKwd,
      finalPayableKwd,
    };
  }

  const cleanProposedStart =
    params.proposedStartDate && /^\d{4}-\d{2}-\d{2}$/.test(params.proposedStartDate)
      ? params.proposedStartDate
      : todayIso;
  const period = calculatePlanPeriod(cleanProposedStart, params.newPlan);

  return {
    allowed: true,
    mode: 'expired_restart',
    oldPlanId: params.member.planId,
    oldPlanNameEn,
    oldPlanNameAr,
    oldStartDate: params.member.startDate,
    oldEndDate: params.member.endDate,
    newPlanId: params.newPlan.id,
    newPlanNameEn: params.newPlan.nameEn,
    newPlanNameAr: params.newPlan.nameAr,
    upgradeStartDate: period.startDate,
    upgradeEndDate: period.endDate,
    profileStartDate: period.startDate,
    profileEndDate: period.endDate,
    durationLabelEn: period.durationLabelEn,
    durationLabelAr: period.durationLabelAr,
    bonusDaysIncluded,
    grossPriceKwd,
    discountKwd: effectiveDiscount,
    discountValidation,
    taxAmountKwd,
    finalPayableKwd,
  };
}

export function ensureMemberPlanHistory(
  member: Pick<
    Member,
    'id' | 'planId' | 'startDate' | 'endDate' | 'createdAt' | 'planHistory'
  >,
  plans: Array<
    Pick<
      MembershipPlan,
      'id' | 'nameEn' | 'nameAr' | 'durationDays' | 'durationUnit' | 'durationMonths' | 'bonusDays' | 'priceKwd'
    >
  >,
  receipts: Array<
    Pick<
      Receipt,
      | 'id'
      | 'receiptNumber'
      | 'memberId'
      | 'createdAt'
      | 'subtotalKwd'
      | 'discountKwd'
      | 'grandTotalKwd'
      | 'createdByName'
      | 'createdByRole'
      | 'status'
      | 'purpose'
      | 'items'
    >
  >
): MembershipHistoryEntry[] {
  if (member.planHistory && member.planHistory.length > 0) {
    return member.planHistory;
  }
  if (!member.planId) return [];
  const currentPlan = plans.find((p) => p.id === member.planId);
  const matchingReceipt = receipts
    .filter((r) => r.memberId === member.id && r.status !== 'CANCELLED' &&
      (r.purpose === 'membership' || r.purpose === 'renewal' || r.purpose === 'upgrade' ||
        (!r.purpose && r.items.some((item) => item.category === 'membership'))))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  const labels = currentPlan
    ? formatPlanDurationLabels(currentPlan)
    : { en: `${member.startDate} → ${member.endDate}`, ar: `${member.startDate} → ${member.endDate}` };

  return [
    {
      id: `hist-base-${member.id}`,
      memberId: member.id,
      action: 'initial_purchase',
      newPlanId: member.planId,
      newPlanNameEn: currentPlan?.nameEn ?? member.planId,
      newPlanNameAr: currentPlan?.nameAr ?? member.planId,
      newStartDate: member.startDate,
      newEndDate: member.endDate,
      durationLabelEn: labels.en,
      durationLabelAr: labels.ar,
      bonusDaysIncluded: currentPlan?.bonusDays ?? 0,
      grossKwd: matchingReceipt?.subtotalKwd ?? currentPlan?.priceKwd ?? 0,
      discountKwd: matchingReceipt?.discountKwd ?? 0,
      netKwd: matchingReceipt?.grandTotalKwd ?? currentPlan?.priceKwd ?? 0,
      receiptId: matchingReceipt?.id,
      receiptNumber: matchingReceipt?.receiptNumber,
      performedByName: matchingReceipt?.createdByName ?? 'System',
      performedByRole: matchingReceipt?.createdByRole ?? 'reception',
      timestamp: matchingReceipt?.createdAt ?? `${member.createdAt || member.startDate}T09:00:00+03:00`,
    },
  ];
}

export function normalizePaymentBreakdown(
  raw?: Partial<PaymentBreakdown> | null
): PaymentBreakdown {
  return {
    cashKwd: roundKwd(Math.max(0, Number(raw?.cashKwd ?? 0) || 0)),
    knetKwd: roundKwd(Math.max(0, Number(raw?.knetKwd ?? 0) || 0)),
    cardKwd: roundKwd(Math.max(0, Number(raw?.cardKwd ?? 0) || 0)),
    bankTransferKwd: roundKwd(Math.max(0, Number(raw?.bankTransferKwd ?? 0) || 0)),
  };
}

export function getDefaultPaymentBreakdown(
  method: PaymentMethod,
  totalKwd: number
): PaymentBreakdown {
  const safeTotal = roundKwd(Math.max(0, totalKwd));
  switch (method) {
    case 'cash':
      return { cashKwd: safeTotal, knetKwd: 0, cardKwd: 0, bankTransferKwd: 0 };
    case 'card':
      return { cashKwd: 0, knetKwd: 0, cardKwd: safeTotal, bankTransferKwd: 0 };
    case 'bank_transfer':
      return { cashKwd: 0, knetKwd: 0, cardKwd: 0, bankTransferKwd: safeTotal };
    case 'split':
      return { cashKwd: 0, knetKwd: safeTotal, cardKwd: 0, bankTransferKwd: 0 };
    case 'knet':
    default:
      return { cashKwd: 0, knetKwd: safeTotal, cardKwd: 0, bankTransferKwd: 0 };
  }
}

export function sumPaymentBreakdown(breakdown: PaymentBreakdown): number {
  return roundKwd(
    Math.max(0, breakdown.cashKwd) +
      Math.max(0, breakdown.knetKwd) +
      Math.max(0, breakdown.cardKwd) +
      Math.max(0, breakdown.bankTransferKwd)
  );
}

export function validatePaymentBreakdown(
  grandTotalKwd: number,
  breakdown: PaymentBreakdown
): { valid: boolean; allocatedKwd: number; remainingKwd: number } {
  const total = roundKwd(Math.max(0, grandTotalKwd));
  const allocatedKwd = sumPaymentBreakdown(breakdown);
  const remainingKwd = roundKwd(total - allocatedKwd);
  return {
    valid: remainingKwd === 0,
    allocatedKwd,
    remainingKwd,
  };
}

export function inferPaymentMethodFromBreakdown(breakdown: PaymentBreakdown): PaymentMethod {
  const active: Array<PaymentMethod> = [];
  if (breakdown.knetKwd > 0.0005) active.push('knet');
  if (breakdown.cashKwd > 0.0005) active.push('cash');
  if (breakdown.cardKwd > 0.0005) active.push('card');
  if (breakdown.bankTransferKwd > 0.0005) active.push('bank_transfer');
  if (active.length > 1) return 'split';
  return active[0] ?? 'knet';
}

export function resolveReceiptBreakdown(
  receipt: Pick<Receipt, 'grandTotalKwd' | 'paidAmountKwd' | 'paymentMethod' | 'paymentBreakdown'>
): PaymentBreakdown {
  const target = roundKwd(Math.max(0, receipt.paidAmountKwd ?? receipt.grandTotalKwd));
  if (receipt.paymentBreakdown) {
    const norm = normalizePaymentBreakdown(receipt.paymentBreakdown);
    if (sumPaymentBreakdown(norm) > 0 || target === 0) {
      return norm;
    }
  }
  return getDefaultPaymentBreakdown(receipt.paymentMethod ?? 'knet', target);
}

export function isBookingReceipt(receipt: { purpose?: ReceiptPurpose; items: ReadonlyArray<Pick<ReceiptLineItem, 'category'>> }): boolean {
  return receipt.purpose === 'pt_package' || receipt.purpose === 'locker_rental' ||
    receipt.items.some((item) => item.category === 'pt' || item.category === 'locker');
}

export function receiptHasServiceEntitlement(receipt: {
  purpose?: string | null; items: ReadonlyArray<{ category: string }>;
}): boolean {
  return ['membership', 'renewal', 'upgrade', 'locker_rental', 'pt_package', 'visitor_pass', 'academy_program']
    .some((purpose) => purpose === receipt.purpose) ||
    receipt.items.some((item) => ['membership', 'locker', 'pt', 'academy'].includes(item.category));
}

export function isGymBillingReceipt(receipt: Receipt): boolean {
  if (receipt.visitorId || receipt.purpose === 'visitor_pass' || receipt.purpose === 'academy_program' ||
      /^(?:AR|PTR|DVR)-/.test(receipt.receiptNumber)) return false;
  if (receipt.items.some((item) => item.category === 'academy')) return false;
  const isPt = receipt.purpose === 'pt_package' || receipt.items.some((item) => item.category === 'pt');
  return !isPt || Boolean(receipt.memberId && !/^PT-/.test(receipt.memberCode));
}

export function formatKnetCardLabel(brand: KnetCardBrand | undefined, lang: 'en' | 'ar' = 'en'): string {
  const label = lang === 'ar' ? 'كي نت' : 'KNET';
  if (!brand) return label;
  return `${label} (${brand === 'mastercard' ? 'Mastercard' : 'Visa'})`;
}

type ReceiptPaymentAmounts = Pick<Receipt, 'paidAmountKwd' | 'paymentMethod' | 'paymentBreakdown' | 'knetCardBrand'> &
  Partial<Pick<Receipt, 'grandTotalKwd'>>;

export function summarizeKnetCards(receipts: ReadonlyArray<ReceiptPaymentAmounts & Pick<Receipt, 'status'>>) {
  const totals = { mastercard: 0, visa: 0, unclassified: 0 };
  for (const receipt of receipts) {
    if (receipt.status === 'CANCELLED') continue;
    const breakdown = resolveReceiptBreakdown({ ...receipt, grandTotalKwd: receipt.grandTotalKwd ?? receipt.paidAmountKwd });
    totals[receipt.knetCardBrand ?? 'unclassified'] += breakdown.knetKwd;
  }
  return {
    mastercard: roundKwd(totals.mastercard), visa: roundKwd(totals.visa), unclassified: roundKwd(totals.unclassified),
  };
}

export function formatPaymentBreakdownText(
  receipt: Pick<
    Receipt,
    'grandTotalKwd' | 'paidAmountKwd' | 'paymentMethod' | 'paymentBreakdown'
  > &
    Partial<Pick<Receipt, 'paymentMethodLabelEn' | 'paymentMethodLabelAr' | 'knetCardBrand'>>,
  lang: 'en' | 'ar' = 'en'
): string {
  const customLabel =
    lang === 'ar' ? receipt.paymentMethodLabelAr : receipt.paymentMethodLabelEn;
  const bd = resolveReceiptBreakdown(receipt);
  const parts: string[] = [];
  if (bd.knetKwd > 0) {
    parts.push(`${formatKnetCardLabel(receipt.knetCardBrand, lang)}: ${formatKwd(bd.knetKwd, lang)}`);
  }
  if (bd.cashKwd > 0) {
    parts.push(`${lang === 'ar' ? 'نقدي' : 'Cash'}: ${formatKwd(bd.cashKwd, lang)}`);
  }
  if (bd.cardKwd > 0) {
    parts.push(`${lang === 'ar' ? 'بطاقة' : 'Card'}: ${formatKwd(bd.cardKwd, lang)}`);
  }
  if (bd.bankTransferKwd > 0) {
    parts.push(`${lang === 'ar' ? 'تحويل بنكي' : 'Bank'}: ${formatKwd(bd.bankTransferKwd, lang)}`);
  }
  if (customLabel && parts.length <= 1 && receipt.paymentMethod !== 'split' && (!receipt.knetCardBrand || bd.knetKwd === 0)) {
    const amt = roundKwd(Math.max(0, receipt.paidAmountKwd ?? receipt.grandTotalKwd));
    return `${customLabel}: ${formatKwd(amt, lang)}`;
  }
  if (parts.length === 0) {
    return customLabel || (lang === 'ar' ? 'كي نت' : 'KNET');
  }
  return parts.join(' + ');
}

/**
 * Calculate age in completed years from a YYYY-MM-DD date of birth.
 */
export function calculateAgeFromDob(
  dob?: string,
  referenceIso = '2026-11-17'
): number | null {
  const birthDate = dob?.trim();
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(referenceIso)) return null;
  const parsed = new Date(birthDate + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== birthDate) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ry, rm, rd] = referenceIso.split('-').map(Number);
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) {
    age -= 1;
  }
  return age >= 0 && age < 130 ? age : null;
}

/**
 * Fast multi-field search for members by Name (EN/AR), Member Code, Phone digits, or Civil ID.
 */
export function searchMembersByQuery(members: Member[], query: string): Member[] {
  const q = query.trim().toLowerCase();
  if (!q) return members;
  const qDigits = q.replace(/\D/g, '');
  return members.filter((m) => {
    if (m.fullNameEn.toLowerCase().includes(q)) return true;
    if (m.fullNameAr.includes(query.trim())) return true;
    if (m.memberCode.toLowerCase().includes(q)) return true;
    if (m.phone.toLowerCase().includes(q)) return true;
    if (m.civilId && m.civilId.includes(q)) return true;
    if (qDigits.length >= 2) {
      const mPhoneDigits = extractKuwaitLocalDigits(m.phone);
      if (mPhoneDigits.includes(qDigits)) return true;
      if (m.civilId && m.civilId.includes(qDigits)) return true;
    }
    return false;
  });
}

/**
 * Mask Civil ID depending on simulated frontend role.
 * Note: Real authorization & PII masking must be enforced by the future Oracle backend.
 */
export function maskCivilId(civilId: string | undefined, role: UserRole): string {
  if (!civilId || civilId.trim() === '') return '—';
  const clean = civilId.trim();
  if (role === 'admin' || role === 'master_key') return clean;
  if (role === 'reception' || role === 'manager') {
    if (clean.length < 6) return '••••••••';
    return `${clean.slice(0, 3)}•••••${clean.slice(-4)}`;
  }
  return '••••••••••••';
}

export function maskCivilIdWithPermission(
  civilId: string | undefined,
  role: UserRole,
  canViewUnmaskedCivilId: boolean
): string {
  if (!civilId || civilId.trim() === '') return '—';
  const clean = civilId.trim();
  if (canViewUnmaskedCivilId) return clean;
  if (role === 'reception' || role === 'manager' || role === 'admin' || role === 'master_key') {
    if (clean.length < 6) return '••••••••';
    return `${clean.slice(0, 3)}•••••${clean.slice(-4)}`;
  }
  return '••••••••••••';
}

export interface ReceiptCalculationResult {
  subtotalKwd: number;
  discountKwd: number;
  taxAmountKwd: number;
  lockerDepositKwd: number;
  grandTotalKwd: number;
  paidAmountKwd: number;
  status: PaymentStatus;
  discountPercent: number;
  exceedsDiscountLimit: boolean;
}

export function calculateReceiptTotals(params: {
  items: ReceiptLineItem[];
  discountKwd: number;
  taxRatePercent: number;
  lockerDepositKwd: number;
  maxDiscountPercent: number;
}): ReceiptCalculationResult {
  const subtotalKwd = roundKwd(
    params.items.reduce(
      (sum, item) => sum + Math.max(0, item.quantity) * Math.max(0, item.unitPriceKwd),
      0
    )
  );
  const clampedDiscount = roundKwd(Math.min(Math.max(0, params.discountKwd), subtotalKwd));
  const afterDiscount = roundKwd(Math.max(0, subtotalKwd - clampedDiscount));
  const taxAmountKwd = roundKwd(afterDiscount * (Math.max(0, params.taxRatePercent) / 100));
  const lockerDepositKwd = roundKwd(Math.max(0, params.lockerDepositKwd));
  const grandTotalKwd = roundKwd(afterDiscount + taxAmountKwd + lockerDepositKwd);
  const paidAmountKwd = grandTotalKwd;
  const status: PaymentStatus = 'PAID';

  const discountPercent =
    subtotalKwd > 0 ? roundKwd((clampedDiscount / subtotalKwd) * 100) : 0;
  const exceedsDiscountLimit = discountPercent > params.maxDiscountPercent;

  return {
    subtotalKwd,
    discountKwd: clampedDiscount,
    taxAmountKwd,
    lockerDepositKwd,
    grandTotalKwd,
    paidAmountKwd,
    status,
    discountPercent,
    exceedsDiscountLimit,
  };
}

export interface CheckInEligibility {
  allowed: boolean;
  reasonCode: 'OK' | 'DUPLICATE_TODAY' | 'EXPIRED' | 'FROZEN' | 'CANCELLED';
  messageEn: string;
  messageAr: string;
}

export function evaluateAttendanceCheckIn(
  member: Member,
  todayDate: string,
  records: AttendanceRecord[]
): CheckInEligibility {
  if (member.status === 'cancelled') {
    return {
      allowed: false,
      reasonCode: 'CANCELLED',
      messageEn: 'Membership is cancelled. Renew or reactivate before checking in.',
      messageAr: 'العضوية ملغاة. يرجى التجديد أو إعادة التفعيل قبل تسجيل الدخول.',
    };
  }

  if (member.status === 'frozen') {
    return {
      allowed: false,
      reasonCode: 'FROZEN',
      messageEn: 'Membership is currently frozen. Unfreeze before checking in.',
      messageAr: 'العضوية مجمدة حالياً. يرجى إلغاء التجميد قبل تسجيل الدخول.',
    };
  }

  if (!member.planId || member.status === 'expired' || member.endDate < todayDate) {
    return {
      allowed: false,
      reasonCode: 'EXPIRED',
      messageEn: `Membership expired on ${member.endDate}. Please renew to check in.`,
      messageAr: `انتهت صلاحية العضوية في ${member.endDate}. يرجى التجديد لتسجيل الدخول.`,
    };
  }

  const activeSessionToday = records.find(
    (r) =>
      r.memberId === member.id &&
      r.date === todayDate &&
      r.status !== 'cancelled'
  );
  if (activeSessionToday) {
    return {
      allowed: false,
      reasonCode: 'DUPLICATE_TODAY',
      messageEn: `Already checked in today at ${activeSessionToday.checkInTime}.`,
      messageAr: `تم تسجيل الدخول مسبقاً اليوم الساعة ${activeSessionToday.checkInTime}.`,
    };
  }

  return {
    allowed: true,
    reasonCode: 'OK',
    messageEn: 'Membership verified and active.',
    messageAr: 'تم التحقق من العضوية وهي نشطة.',
  };
}

const EN_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function intToEnglishWords(n: number): string {
  if (n === 0) return 'Zero';
  const convertHundreds = (num: number): string => {
    let out = '';
    if (num >= 100) {
      out += `${EN_ONES[Math.floor(num / 100)]} Hundred `;
      num %= 100;
    }
    if (num >= 20) {
      out += `${EN_TENS[Math.floor(num / 10)]} `;
      num %= 10;
    }
    if (num > 0) {
      out += `${EN_ONES[num]} `;
    }
    return out.trim();
  };

  let remaining = Math.floor(n);
  const parts: string[] = [];
  if (remaining >= 1000) {
    const thousands = Math.floor(remaining / 1000);
    parts.push(`${convertHundreds(thousands)} Thousand`);
    remaining %= 1000;
  }
  if (remaining > 0) {
    parts.push(convertHundreds(remaining));
  }
  return parts.join(' ').trim();
}

export function amountToWordsEn(amountKwd: number): string {
  const safe = roundKwd(Math.max(0, amountKwd));
  const dinars = Math.floor(safe);
  const fils = Math.round((safe - dinars) * 1000);

  const dinarLabel = dinars === 1 ? 'Kuwaiti Dinar' : 'Kuwaiti Dinars';
  if (fils === 0) {
    return `${intToEnglishWords(dinars)} ${dinarLabel} Only`;
  }
  if (dinars === 0) {
    return `${intToEnglishWords(fils)} Fils Only`;
  }
  return `${intToEnglishWords(dinars)} ${dinarLabel} and ${intToEnglishWords(fils)} Fils Only`;
}

const AR_ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];
const AR_TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const AR_HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function intToArabicWords(n: number): string {
  if (n === 0) return 'صفر';
  const convertUnder1000 = (num: number): string => {
    const segs: string[] = [];
    if (num >= 100) {
      segs.push(AR_HUNDREDS[Math.floor(num / 100)]);
      num %= 100;
    }
    if (num > 0) {
      if (num < 20) {
        segs.push(AR_ONES[num]);
      } else {
        const u = num % 10;
        const t = Math.floor(num / 10);
        if (u > 0) {
          segs.push(`${AR_ONES[u]} و${AR_TENS[t]}`);
        } else {
          segs.push(AR_TENS[t]);
        }
      }
    }
    return segs.join(' و');
  };

  let remaining = Math.floor(n);
  const parts: string[] = [];
  if (remaining >= 1000) {
    const thousands = Math.floor(remaining / 1000);
    if (thousands === 1) parts.push('ألف');
    else if (thousands === 2) parts.push('ألفان');
    else if (thousands >= 3 && thousands <= 10) parts.push(`${convertUnder1000(thousands)} آلاف`);
    else parts.push(`${convertUnder1000(thousands)} ألف`);
    remaining %= 1000;
  }
  if (remaining > 0) {
    parts.push(convertUnder1000(remaining));
  }
  return parts.join(' و');
}

export function amountToWordsAr(amountKwd: number): string {
  const safe = roundKwd(Math.max(0, amountKwd));
  const dinars = Math.floor(safe);
  const fils = Math.round((safe - dinars) * 1000);

  const dinarLabel = dinars === 1 ? 'دينار كويتي' : dinars === 2 ? 'ديناران كويتيان' : dinars >= 3 && dinars <= 10 ? 'دنانير كويتية' : 'ديناراً كويتياً';
  if (fils === 0) {
    return `فقط ${intToArabicWords(dinars)} ${dinarLabel} لا غير`;
  }
  if (dinars === 0) {
    return `فقط ${intToArabicWords(fils)} فلس لا غير`;
  }
  return `فقط ${intToArabicWords(dinars)} ${dinarLabel} و${intToArabicWords(fils)} فلس لا غير`;
}

export function formatCsvCell(value: string | number | undefined): string {
  const raw = String(value ?? '');
  const str = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface BulkLockerInput {
  size?: LockerUnit['size'];
  prefix: string;
  startIndex: number;
  endIndex: number;
  padLength?: number;
  gender: GenderSection;
  monthlyFeeKwd: number;
  depositKwd: number;
  existingNumbers?: string[];
}

export interface BulkLockerResult {
  lockers: LockerUnit[];
  skippedExisting: string[];
  error?: string;
}

export function lockerNumbersForRange(input: Pick<BulkLockerInput, 'prefix' | 'startIndex' | 'endIndex' | 'padLength'>):
  { numbers: string[]; error?: string } {
  const start = Math.floor(Number(input.startIndex));
  const end = Math.floor(Number(input.endIndex));
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) {
    return { numbers: [], error: 'INVALID_RANGE' };
  }
  const totalCount = end - start + 1;
  if (totalCount > 1000) {
    return { numbers: [], error: 'MAX_BATCH_EXCEEDED' };
  }
  const prefix = String(input.prefix ?? '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const padLength = Math.max(0, Math.min(6, Math.floor(Number(input.padLength ?? 0) || 0)));
  const numbers = Array.from({ length: totalCount }, (_, index) =>
    prefix + String(start + index).padStart(padLength, '0'));
  return { numbers };
}

export function generateBulkLockers(input: BulkLockerInput): BulkLockerResult {
  const range = lockerNumbersForRange(input);
  if (range.error) return { lockers: [], skippedExisting: [], error: range.error };
  const monthlyFeeKwd = roundKwd(Math.max(0, Number(input.monthlyFeeKwd) || 0));
  const depositKwd = roundKwd(Math.max(0, Number(input.depositKwd) || 0));
  const existingSet = new Set(
    (input.existingNumbers ?? []).map((n) => n.trim().toUpperCase()).filter(Boolean)
  );

  const lockers: LockerUnit[] = [];
  const skippedExisting: string[] = [];
  const stamp = Date.now().toString(36);

  for (const [index, lockerNumber] of range.numbers.entries()) {
    if (existingSet.has(lockerNumber)) {
      skippedExisting.push(lockerNumber);
      continue;
    }
    existingSet.add(lockerNumber);
    lockers.push({
      id: `loc-${stamp}-${Number(input.startIndex) + index}`,
      lockerNumber,
      gender: input.gender,
      size: input.size ?? 'small',
      status: 'available',
      monthlyFeeKwd,
      depositKwd,
    });
  }

  return { lockers, skippedExisting };
}

export interface PeriodRevenueRow {
  key: string;
  labelEn: string;
  labelAr: string;
  receiptCount: number;
  totalKwd: number;
  knetKwd: number;
  knetCards: ReturnType<typeof summarizeKnetCards>;
  cashKwd: number;
  cardKwd: number;
  bankTransferKwd: number;
  avgTicketKwd: number;
  sharePercent: number;
}

export type IncomeSourceKey =
  | 'membership'
  | 'pt'
  | 'locker'
  | 'academy'
  | 'visitor'
  | 'inventory'
  | 'other';

export interface IncomeSourceDetail {
  key: IncomeSourceKey;
  grossKwd: number;
  discountKwd: number;
  taxKwd: number;
  netKwd: number;
}

export interface ReceiptTransparencySummary {
  receiptCount: number;
  channels: {
    knetKwd: number;
    cashKwd: number;
    cardKwd: number;
    bankTransferKwd: number;
    totalKwd: number;
  };
  sources: {
    membershipKwd: number;
    ptKwd: number;
    lockerKwd: number;
    academyKwd: number;
    visitorKwd: number;
    inventoryKwd: number;
    otherKwd: number;
  };
  sourceDetails: IncomeSourceDetail[];
  totalGrossKwd: number;
  totalDiscountKwd: number;
  totalNetKwd: number;
}

function classifyReceiptItemSource(
  item: { category: ReceiptLineItem['category']; inventoryItemId?: string },
  receipt: { visitorId?: string; purpose?: ReceiptPurpose }
): IncomeSourceKey {
  if (item.category === 'admission_fee') return 'visitor';
  if (item.category === 'pt') return 'pt';
  if (item.category === 'locker') return 'locker';
  if (item.category === 'academy') return 'academy';
  if (item.category === 'protein' || item.category === 'creatine' || Boolean(item.inventoryItemId)) {
    return 'inventory';
  }
  if (item.category === 'membership') return 'membership';
  if (receipt.visitorId || receipt.purpose === 'visitor_pass') return 'visitor';
  if (receipt.purpose === 'pt_package') return 'pt';
  if (receipt.purpose === 'locker_rental') return 'locker';
  if (receipt.purpose === 'academy_program') return 'academy';
  if (receipt.purpose === 'store_product') return 'inventory';
  if (
    receipt.purpose === 'membership' ||
    receipt.purpose === 'renewal' ||
    receipt.purpose === 'upgrade'
  ) {
    return 'membership';
  }
  return 'other';
}

export function aggregateReceiptTransparency(
  receipts: Array<
    Pick<
      Receipt,
      | 'status'
      | 'paidAmountKwd'
      | 'grandTotalKwd'
      | 'paymentMethod'
      | 'paymentBreakdown'
      | 'visitorId'
      | 'lockerDepositKwd'
      | 'items'
    > &
      Partial<Pick<Receipt, 'discountKwd' | 'taxAmountKwd' | 'purpose'>>
  >
): ReceiptTransparencySummary {
  const active = receipts.filter((r) => r.status !== 'CANCELLED');
  let knetKwd = 0;
  let cashKwd = 0;
  let cardKwd = 0;
  let bankTransferKwd = 0;

  const sourceAcc: Record<IncomeSourceKey, { gross: number; discount: number; tax: number; net: number }> = {
    membership: { gross: 0, discount: 0, tax: 0, net: 0 },
    pt: { gross: 0, discount: 0, tax: 0, net: 0 },
    locker: { gross: 0, discount: 0, tax: 0, net: 0 },
    academy: { gross: 0, discount: 0, tax: 0, net: 0 },
    visitor: { gross: 0, discount: 0, tax: 0, net: 0 },
    inventory: { gross: 0, discount: 0, tax: 0, net: 0 },
    other: { gross: 0, discount: 0, tax: 0, net: 0 },
  };

  for (const r of active) {
    const bd = resolveReceiptBreakdown({
      grandTotalKwd: r.grandTotalKwd,
      paidAmountKwd: r.paidAmountKwd,
      paymentMethod: r.paymentMethod,
      paymentBreakdown: r.paymentBreakdown,
    });
    knetKwd += bd.knetKwd;
    cashKwd += bd.cashKwd;
    cardKwd += bd.cardKwd;
    bankTransferKwd += bd.bankTransferKwd;

    const settledTotal = roundKwd(Math.max(0, r.paidAmountKwd ?? r.grandTotalKwd ?? 0));
    const itemTotals = r.items.map((it) => ({
      source: classifyReceiptItemSource(it, r),
      cat: it.category,
      amt: roundKwd(Math.max(0, it.quantity) * Math.max(0, it.unitPriceKwd)),
    }));
    const itemsGross = roundKwd(itemTotals.reduce((s, it) => s + it.amt, 0));
    const deposit = roundKwd(Math.max(0, r.lockerDepositKwd ?? 0));
    const grossSum = roundKwd(itemsGross + deposit);
    const explicitDiscount = roundKwd(
      Math.min(Math.max(0, Number(r.discountKwd ?? 0) || 0), itemsGross)
    );
    const explicitTax = roundKwd(Math.max(0, Number(r.taxAmountKwd ?? 0) || 0));

    if (r.visitorId && itemTotals.every((it) => it.cat === 'admission_fee')) {
      const vGross = itemsGross > 0 ? itemsGross : settledTotal;
      sourceAcc.visitor.gross += vGross;
      sourceAcc.visitor.discount += explicitDiscount;
      sourceAcc.visitor.tax += explicitTax;
      sourceAcc.visitor.net += settledTotal;
      continue;
    }

    if (grossSum <= 0) {
      const fallbackKey: IncomeSourceKey = r.visitorId ? 'visitor' : 'other';
      sourceAcc[fallbackKey].gross += settledTotal;
      sourceAcc[fallbackKey].net += settledTotal;
      continue;
    }

    const expectedTotalWithDiscount = roundKwd(
      Math.max(0, itemsGross - explicitDiscount) + explicitTax + deposit
    );
    const useExplicitDiscount =
      explicitDiscount > 0 || Math.abs(expectedTotalWithDiscount - settledTotal) <= 0.005;

    if (useExplicitDiscount) {
      if (deposit > 0) {
        sourceAcc.locker.gross += deposit;
        sourceAcc.locker.net += deposit;
      }
      let allocatedDiscount = 0;
      let allocatedTax = 0;
      const itemsAfterDiscTotal = roundKwd(Math.max(0, itemsGross - explicitDiscount));
      itemTotals.forEach((it, idx) => {
        const isLast = idx === itemTotals.length - 1;
        const itemDiscount =
          explicitDiscount <= 0 || itemsGross <= 0
            ? 0
            : isLast
              ? roundKwd(explicitDiscount - allocatedDiscount)
              : roundKwd((it.amt / itemsGross) * explicitDiscount);
        allocatedDiscount = roundKwd(allocatedDiscount + itemDiscount);
        const itemAfterDisc = roundKwd(Math.max(0, it.amt - itemDiscount));
        const itemTax =
          explicitTax <= 0 || itemsAfterDiscTotal <= 0
            ? 0
            : isLast
              ? roundKwd(explicitTax - allocatedTax)
              : roundKwd((itemAfterDisc / itemsAfterDiscTotal) * explicitTax);
        allocatedTax = roundKwd(allocatedTax + itemTax);

        sourceAcc[it.source].gross += it.amt;
        sourceAcc[it.source].discount += itemDiscount;
        sourceAcc[it.source].tax += itemTax;
        sourceAcc[it.source].net += roundKwd(itemAfterDisc + itemTax);
      });
    } else {
      const ratio = settledTotal / grossSum;
      if (deposit > 0) {
        sourceAcc.locker.gross += deposit;
        sourceAcc.locker.net += deposit * ratio;
      }
      for (const it of itemTotals) {
        const share = it.amt * ratio;
        sourceAcc[it.source].gross += it.amt;
        sourceAcc[it.source].discount += Math.max(0, it.amt - share);
        sourceAcc[it.source].net += share;
      }
    }
  }

  const orderedKeys: IncomeSourceKey[] = [
    'membership',
    'pt',
    'locker',
    'academy',
    'visitor',
    'inventory',
    'other',
  ];
  const sourceDetails: IncomeSourceDetail[] = orderedKeys.map((key) => ({
    key,
    grossKwd: roundKwd(sourceAcc[key].gross),
    discountKwd: roundKwd(sourceAcc[key].discount),
    taxKwd: roundKwd(sourceAcc[key].tax),
    netKwd: roundKwd(sourceAcc[key].net),
  }));

  const totalKwd = roundKwd(knetKwd + cashKwd + cardKwd + bankTransferKwd);
  const totalGrossKwd = roundKwd(sourceDetails.reduce((s, d) => s + d.grossKwd, 0));
  const totalDiscountKwd = roundKwd(sourceDetails.reduce((s, d) => s + d.discountKwd, 0));
  const totalNetKwd = roundKwd(sourceDetails.reduce((s, d) => s + d.netKwd, 0));

  return {
    receiptCount: active.length,
    channels: {
      knetKwd: roundKwd(knetKwd),
      cashKwd: roundKwd(cashKwd),
      cardKwd: roundKwd(cardKwd),
      bankTransferKwd: roundKwd(bankTransferKwd),
      totalKwd,
    },
    sources: {
      membershipKwd: roundKwd(sourceAcc.membership.net),
      ptKwd: roundKwd(sourceAcc.pt.net),
      lockerKwd: roundKwd(sourceAcc.locker.net),
      academyKwd: roundKwd(sourceAcc.academy.net),
      visitorKwd: roundKwd(sourceAcc.visitor.net),
      inventoryKwd: roundKwd(sourceAcc.inventory.net),
      otherKwd: roundKwd(sourceAcc.other.net),
    },
    sourceDetails,
    totalGrossKwd,
    totalDiscountKwd,
    totalNetKwd,
  };
}

const QUARTER_META: Array<{ q: number; en: string; ar: string }> = [
  { q: 1, en: 'Q1 (Jan – Mar)', ar: 'الربع الأول (يناير – مارس)' },
  { q: 2, en: 'Q2 (Apr – Jun)', ar: 'الربع الثاني (أبريل – يونيو)' },
  { q: 3, en: 'Q3 (Jul – Sep)', ar: 'الربع الثالث (يوليو – سبتمبر)' },
  { q: 4, en: 'Q4 (Oct – Dec)', ar: 'الربع الرابع (أكتوبر – ديسمبر)' },
];

const MONTH_META: Array<{ m: number; en: string; ar: string }> = [
  { m: 1, en: 'January', ar: 'يناير' },
  { m: 2, en: 'February', ar: 'فبراير' },
  { m: 3, en: 'March', ar: 'مارس' },
  { m: 4, en: 'April', ar: 'أبريل' },
  { m: 5, en: 'May', ar: 'مايو' },
  { m: 6, en: 'June', ar: 'يونيو' },
  { m: 7, en: 'July', ar: 'يوليو' },
  { m: 8, en: 'August', ar: 'أغسطس' },
  { m: 9, en: 'September', ar: 'سبتمبر' },
  { m: 10, en: 'October', ar: 'أكتوبر' },
  { m: 11, en: 'November', ar: 'نوفمبر' },
  { m: 12, en: 'December', ar: 'ديسمبر' },
];

type RevenueAggregateInput = Pick<Receipt, 'createdAt' | 'paidAmountKwd' | 'status'> &
  Partial<Pick<Receipt, 'grandTotalKwd' | 'paymentMethod' | 'paymentBreakdown' | 'knetCardBrand'>>;

function buildPeriodRowChannels(matched: RevenueAggregateInput[]) {
  let knetKwd = 0;
  let cashKwd = 0;
  let cardKwd = 0;
  let bankTransferKwd = 0;
  for (const r of matched) {
    const bd = resolveReceiptBreakdown({
      grandTotalKwd: r.grandTotalKwd ?? r.paidAmountKwd,
      paidAmountKwd: r.paidAmountKwd,
      paymentMethod: r.paymentMethod,
      paymentBreakdown: r.paymentBreakdown,
    });
    knetKwd += bd.knetKwd;
    cashKwd += bd.cashKwd;
    cardKwd += bd.cardKwd;
    bankTransferKwd += bd.bankTransferKwd;
  }
  return {
    knetKwd: roundKwd(knetKwd),
    knetCards: summarizeKnetCards(matched),
    cashKwd: roundKwd(cashKwd),
    cardKwd: roundKwd(cardKwd),
    bankTransferKwd: roundKwd(bankTransferKwd),
  };
}

export function computeQuarterlyRevenueBreakdown(
  receipts: RevenueAggregateInput[],
  targetYear: string
): { rows: PeriodRevenueRow[]; totalKwd: number; totalReceipts: number } {
  const active = receipts.filter(
    (r) => r.status !== 'CANCELLED' && r.createdAt.slice(0, 4) === targetYear
  );
  const grandTotal = roundKwd(active.reduce((s, r) => s + r.paidAmountKwd, 0));

  const rows: PeriodRevenueRow[] = QUARTER_META.map((qm) => {
    const matched = active.filter((r) => {
      const month = Number(r.createdAt.slice(5, 7));
      const quarter = Math.ceil(month / 3);
      return quarter === qm.q;
    });
    const totalKwd = roundKwd(matched.reduce((s, r) => s + r.paidAmountKwd, 0));
    const count = matched.length;
    const channels = buildPeriodRowChannels(matched);
    return {
      key: `Q${qm.q}-${targetYear}`,
      labelEn: `${targetYear} · ${qm.en}`,
      labelAr: `${targetYear} · ${qm.ar}`,
      receiptCount: count,
      totalKwd,
      ...channels,
      avgTicketKwd: count > 0 ? roundKwd(totalKwd / count) : 0,
      sharePercent: grandTotal > 0 ? Math.round((totalKwd / grandTotal) * 1000) / 10 : 0,
    };
  });

  return { rows, totalKwd: grandTotal, totalReceipts: active.length };
}

export function computeAnnualRevenueBreakdown(
  receipts: RevenueAggregateInput[],
  targetYear: string
): { rows: PeriodRevenueRow[]; totalKwd: number; totalReceipts: number } {
  const active = receipts.filter(
    (r) => r.status !== 'CANCELLED' && r.createdAt.slice(0, 4) === targetYear
  );
  const grandTotal = roundKwd(active.reduce((s, r) => s + r.paidAmountKwd, 0));

  const rows: PeriodRevenueRow[] = MONTH_META.map((mm) => {
    const monthStr = String(mm.m).padStart(2, '0');
    const matched = active.filter((r) => r.createdAt.slice(5, 7) === monthStr);
    const totalKwd = roundKwd(matched.reduce((s, r) => s + r.paidAmountKwd, 0));
    const count = matched.length;
    const channels = buildPeriodRowChannels(matched);
    return {
      key: `${targetYear}-${monthStr}`,
      labelEn: `${mm.en} ${targetYear}`,
      labelAr: `${mm.ar} ${targetYear}`,
      receiptCount: count,
      totalKwd,
      ...channels,
      avgTicketKwd: count > 0 ? roundKwd(totalKwd / count) : 0,
      sharePercent: grandTotal > 0 ? Math.round((totalKwd / grandTotal) * 1000) / 10 : 0,
    };
  });

  return { rows, totalKwd: grandTotal, totalReceipts: active.length };
}

const KUWAIT_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

export function getKuwaitTodayIso(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + KUWAIT_UTC_OFFSET_MS);
  return shifted.toISOString().slice(0, 10);
}

export function getKuwaitDateTime(now: Date = new Date()): {
  date: string;
  timeHm: string;
  timeHms: string;
  isoTimestamp: string;
} {
  const shifted = new Date(now.getTime() + KUWAIT_UTC_OFFSET_MS);
  const iso = shifted.toISOString();
  const date = iso.slice(0, 10);
  const timeHms = iso.slice(11, 19);
  const timeHm = iso.slice(11, 16);
  return {
    date,
    timeHm,
    timeHms,
    isoTimestamp: `${date}T${timeHms}+03:00`,
  };
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function getKuwaitYesterdayIso(now: Date = new Date()): string {
  return shiftIsoDate(getKuwaitTodayIso(now), -1);
}

export function getMsUntilKuwaitMidnight(now: Date = new Date()): number {
  const shiftedMs = now.getTime() + KUWAIT_UTC_OFFSET_MS;
  const msIntoDay = ((shiftedMs % 86400000) + 86400000) % 86400000;
  return Math.max(1000, 86400000 - msIntoDay + 50);
}

export function getKuwaitDateFromTimestamp(timestamp: string): string {
  const raw = String(timestamp ?? '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(raw)) {
    return raw.slice(0, 10);
  }
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return getKuwaitTodayIso(parsed);
  }
  return raw.slice(0, 10);
}

export function getKuwaitTimeFromTimestamp(timestamp: string): string {
  const raw = String(timestamp ?? '').trim();
  if (!raw) return '';
  const spaceTime = raw.match(/^\d{4}-\d{2}-\d{2}\s+(\d{2}:\d{2})/);
  if (spaceTime) return spaceTime[1];
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    const shifted = new Date(parsed.getTime() + KUWAIT_UTC_OFFSET_MS);
    return shifted.toISOString().slice(11, 16);
  }
  return '';
}

export function isTimestampInKuwaitDay(timestamp: string, dayIso: string): boolean {
  return getKuwaitDateFromTimestamp(timestamp) === dayIso;
}

