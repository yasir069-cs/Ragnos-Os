import type { Member, MembershipHistoryEntry, MembershipPlan, MembershipTransfer, Receipt, ReceiptPurpose, UserRole } from '../types/ragnos';
import { calculatePlanPeriod, shiftIsoDate } from './gymCalculations';

export type MembershipCoverage = Pick<Member, 'planId' | 'startDate' | 'endDate' | 'status' | 'freezeDaysUsed' | 'frozenAt'>;

function calendarDays(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000);
}

export function membershipDaysRemaining(member: MembershipCoverage, today: string): number {
  if (!member.planId || member.status === 'cancelled' || member.status === 'expired') return 0;
  const date = member.status === 'frozen' ? member.frozenAt ?? today : today;
  const start = member.startDate > date ? member.startDate : date;
  const days = calendarDays(start, member.endDate) + 1;
  return Number.isFinite(days) ? Math.max(0, days) : 0;
}

export function changeMembershipFreeze(
  member: MembershipCoverage,
  action: 'freeze' | 'unfreeze',
  today: string,
  allowance: number
): { ok: true; coverage: MembershipCoverage } | { ok: false; message: string } {
  if (action === 'freeze') {
    if (member.status !== 'active' || member.startDate > today || membershipDaysRemaining(member, today) === 0) {
      return { ok: false, message: 'Only an active membership that has started can be frozen.' };
    }
    if (member.freezeDaysUsed >= allowance) return { ok: false, message: 'This plan’s freeze allowance is exhausted.' };
    return { ok: true, coverage: { ...coverageOf(member), status: 'frozen', frozenAt: today } };
  }
  if (member.status !== 'frozen' || !member.frozenAt || member.frozenAt > today) {
    return { ok: false, message: 'A frozen membership with a valid freeze date is required.' };
  }
  const daysPaused = calendarDays(member.frozenAt, today);
  if (!Number.isFinite(daysPaused) || !membershipDaysRemaining(member, today)) {
    return { ok: false, message: 'This freeze record requires review before resuming.' };
  }
  return {
    ok: true,
    coverage: {
      ...coverageOf(member), status: 'active', frozenAt: undefined,
      endDate: shiftIsoDate(member.endDate, daysPaused),
      freezeDaysUsed: member.freezeDaysUsed + daysPaused,
    },
  };
}

function coverageOf(member: MembershipCoverage): MembershipCoverage {
  return {
    planId: member.planId, startDate: member.startDate, endDate: member.endDate,
    status: member.status, freezeDaysUsed: member.freezeDaysUsed, frozenAt: member.frozenAt,
  };
}

type TransferMember = MembershipCoverage & Pick<Member, 'id' | 'fullNameEn' | 'fullNameAr'>;
export type TransferChange = { id: string; coverage: MembershipCoverage; history: MembershipHistoryEntry };

export function prepareMembershipTransfer(input: {
  source: TransferMember; recipient: TransferMember; previousRecipient?: TransferMember;
  correction?: MembershipTransfer; plan: Pick<MembershipPlan, 'nameEn' | 'nameAr'>;
  today: string; id: string; timestamp: string; staffName: string; role: UserRole;
}): { ok: true; changes: TransferChange[] } | { ok: false; message: string } {
  const { source, recipient, previousRecipient, correction, today } = input;
  if (recipient.id === source.id || recipient.id === previousRecipient?.id) {
    return { ok: false, message: 'Choose a different member to receive the transfer.' };
  }
  if (recipient.status === 'frozen' || membershipDaysRemaining(recipient, today) > 0) {
    return { ok: false, message: 'The recipient already has a membership with remaining days.' };
  }

  const currentHolder = correction ? previousRecipient : source;
  if (!currentHolder || currentHolder.status !== 'active' || currentHolder.startDate > today ||
      !membershipDaysRemaining(currentHolder, today)) {
    return { ok: false, message: 'The membership must be active and have remaining days.' };
  }
  if (correction && (source.planId || correction.recipientId !== currentHolder.id ||
      currentHolder.planId !== correction.planId || currentHolder.endDate !== correction.endDate ||
      currentHolder.startDate !== correction.startDate || currentHolder.freezeDaysUsed !== correction.freezeDaysUsed)) {
    return { ok: false, message: 'The membership changed after this transfer. Review the plan history before correcting it.' };
  }

  const planId = currentHolder.planId;
  const endDate = currentHolder.endDate;
  const previousCoverage = coverageOf(recipient);
  const newCoverage: MembershipCoverage = {
    planId, startDate: today, endDate, status: 'active', freezeDaysUsed: currentHolder.freezeDaysUsed,
  };
  const transfer: MembershipTransfer = {
    id: input.id, sourceId: source.id, recipientId: recipient.id,
    sourceNameEn: source.fullNameEn, sourceNameAr: source.fullNameAr,
    recipientNameEn: recipient.fullNameEn, recipientNameAr: recipient.fullNameAr,
    planId, startDate: today, endDate, freezeDaysUsed: currentHolder.freezeDaysUsed,
    previousCoverage, correctsId: correction?.id,
  };
  const emptyCoverage: MembershipCoverage = { planId: '', startDate: today, endDate: today, status: 'expired', freezeDaysUsed: 0 };
  const entry = (member: TransferMember, direction: 'sent' | 'received' | 'reversed'): MembershipHistoryEntry => ({
    id: `${input.id}-${direction}`, memberId: member.id, action: 'plan_change',
    oldPlanId: member.planId || undefined, oldStartDate: member.startDate, oldEndDate: member.endDate,
    newPlanId: planId, newPlanNameEn: input.plan.nameEn, newPlanNameAr: input.plan.nameAr,
    newStartDate: today, newEndDate: endDate,
    durationLabelEn: '', durationLabelAr: '', bonusDaysIncluded: 0,
    grossKwd: 0, discountKwd: 0, netKwd: 0,
    performedByName: input.staffName, performedByRole: input.role, timestamp: input.timestamp,
    transfer: { ...transfer, direction },
  });
  const changes: TransferChange[] = [
    { id: source.id, coverage: emptyCoverage, history: entry(source, 'sent') },
    { id: recipient.id, coverage: newCoverage, history: entry(recipient, 'received') },
  ];
  if (correction && previousRecipient) {
    changes.push({ id: previousRecipient.id, coverage: correction.previousCoverage, history: entry(previousRecipient, 'reversed') });
  }
  return { ok: true, changes };
}


export type MembershipReceiptPurpose = Extract<ReceiptPurpose, 'membership' | 'renewal' | 'upgrade'>;

export function isPaidMembershipReceipt(receipt: Pick<Receipt, 'status' | 'visitorId' | 'purpose' | 'items'>): boolean {
  return receipt.status === 'PAID' && !receipt.visitorId && (
    receipt.purpose === 'membership' || receipt.purpose === 'renewal' || receipt.purpose === 'upgrade' ||
    (!receipt.purpose && receipt.items.some((item) => item.category === 'membership'))
  );
}

export function canBuyMembershipPlan(
  plan: Pick<MembershipPlan, 'isActive' | 'genderEligibility'>,
  member: Pick<Member, 'gender'>,
): boolean {
  return plan.isActive && (plan.genderEligibility === 'both' || plan.genderEligibility === member.gender);
}

export function membershipReceiptPurpose(
  member: { planId: string; planHistory?: Pick<MembershipHistoryEntry, 'action' | 'transfer'>[] },
  planId?: string,
  { hasPaidReceipt = false, canRenewCurrentPlan = true } = {},
): MembershipReceiptPurpose {
  if (!member.planId && !hasPaidReceipt && !member.planHistory?.some((entry) =>
    entry.action === 'initial_purchase' || entry.action === 'renewal' || entry.action === 'upgrade' ||
    entry.action === 'visitor_conversion' || entry.transfer?.direction === 'sent'
  )) return 'membership';
  if (planId && member.planId && canRenewCurrentPlan && member.planId !== planId) return 'upgrade';
  return 'renewal';
}

export function membershipReceiptPeriod(
  member: MembershipCoverage,
  plan: MembershipPlan,
  today: string,
  proposedStartDate = today
) {
  const keepsCurrentCoverage = Boolean(member.planId) && member.status === 'active' && member.endDate >= today;
  const startDate = keepsCurrentCoverage ? shiftIsoDate(member.endDate, 1) : proposedStartDate;
  const period = calculatePlanPeriod(startDate, plan);
  return {
    ...period,
    profileStart: keepsCurrentCoverage ? member.startDate : period.startDate,
    profileEnd: period.endDate,
  };
}
