import type {
  AttendanceRecord,
  DailyVisitor,
  GateDeviceDeliveryStatus,
  GateSyncHistoryEntry,
  GateSyncStatus,
  InventoryItem,
  LockerAssignmentRecord,
  LockerPlan,
  LockerUnit,
  Member,
  MembershipPlan,
  PaymentMethodConfig,
  Receipt,
  StaffActivityLog,
  UserRole,
} from '../types/ragnos';
import {
  addCalendarMonthsInclusive,
  calculatePlanPeriod,
  formatPaymentBreakdownText,
  roundKwd,
  shiftIsoDate,
} from './gymCalculations';

export function daysBetweenIso(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return 0;
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((endUtc - startUtc) / (24 * 60 * 60 * 1000));
}

/* ============================================================================
 * MODULE 4 — ATTENDANCE OVERVIEW (READ-ONLY LIVE MONITOR & DEDUPLICATION)
 * ============================================================================ */

export interface AttendanceOverviewStats {
  todayUniqueCount: number;
  previousDayUniqueCount: number;
  deltaCount: number;
  deltaPercent: number | null;
  activeMembersCount: number;
  expiredMembersCount: number;
  totalMembersCount: number;
  activeValidPercent: number;
  todayTotalScansCount: number;
  repeatScansToday: number;
  todayDeniedCount: number;
  grantPassRatePercent: number;
  latestDenialReasonToday: string | null;
}

export interface EnrichedAttendanceEvent {
  id: string;
  sourceEventId?: string;
  memberId: string;
  memberCode: string;
  memberNameEn: string;
  memberNameAr: string;
  phone: string;
  date: string;
  accessTime: string; // HH:mm:ss
  checkOutTime?: string;
  sortKey: string; // YYYY-MM-DDTHH:mm:ss
  expiryDate: string;
  daysLeft: number | null;
  memberStatus: Member['status'] | 'unknown';
  accessResult: 'granted' | 'denied';
  denialReason?: string;
  photoUrl: string | null; // Event photo -> linked member profile photo -> null (NEVER another member's photo)
  gateDeviceName?: string;
}

export function normalizeTimeWithSeconds(raw?: string): string {
  const clean = (raw || '').trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(clean)) return clean;
  if (/^\d{2}:\d{2}$/.test(clean)) return `${clean}:00`;
  const match = clean.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (match) {
    return `${match[1].padStart(2, '0')}:${match[2]}:${(match[3] || '00').padStart(2, '0')}`;
  }
  return '00:00:00';
}

export function computeAttendanceSourceKey(record: Pick<
  AttendanceRecord,
  'sourceEventId' | 'gateDeviceId' | 'memberCode' | 'memberId' | 'date' | 'checkInTime' | 'accessResult'
>): string {
  if (record.sourceEventId && record.sourceEventId.trim()) {
    return `src:${record.sourceEventId.trim()}`;
  }
  const timeSec = normalizeTimeWithSeconds(record.checkInTime);
  return `evt:${record.gateDeviceId || 'gate'}:${record.memberCode || record.memberId}:${record.date}:${timeSec}:${record.accessResult || 'granted'}`;
}

/**
 * Ignores duplicate deliveries of the same source event while keeping separate
 * genuine scans by the same member as distinct history rows.
 */
export function deduplicateAttendanceEvents(records: AttendanceRecord[]): AttendanceRecord[] {
  const seen = new Set<string>();
  const out: AttendanceRecord[] = [];
  for (const r of records) {
    if (r.status === 'cancelled') continue;
    const key = computeAttendanceSourceKey(r);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

/**
 * Strictly resolves the photo for an attendance event:
 * 1. Event-supplied photo (if valid non-empty URL/data URI)
 * 2. Linked member's own profile photo (matched strictly by memberId or exact memberCode)
 * 3. null (neutral placeholder) — NEVER falls back to another member's photo.
 */
export function resolveAttendancePhoto(
  record: AttendanceRecord,
  memberMapById: Map<string, Member>,
  memberMapByCode: Map<string, Member>
): string | null {
  const eventPhoto = record.checkInPhotoUrl?.trim();
  if (eventPhoto) return eventPhoto;

  const linked =
    (record.memberId ? memberMapById.get(record.memberId) : undefined) ??
    (record.memberCode ? memberMapByCode.get(record.memberCode.trim()) : undefined);

  const memberPhoto = linked?.photoUrl?.trim();
  return memberPhoto || null;
}

export function buildEnrichedAttendanceEvents(
  records: AttendanceRecord[],
  members: Member[],
  todayIso: string
): EnrichedAttendanceEvent[] {
  const deduped = deduplicateAttendanceEvents(records);
  const memberById = new Map<string, Member>();
  const memberByCode = new Map<string, Member>();
  for (const m of members) {
    memberById.set(m.id, m);
    memberByCode.set(m.memberCode.trim(), m);
  }

  return deduped
    .map((r): EnrichedAttendanceEvent => {
      const linked =
        (r.memberId ? memberById.get(r.memberId) : undefined) ??
        (r.memberCode ? memberByCode.get(r.memberCode.trim()) : undefined);

      const accessTime = normalizeTimeWithSeconds(r.checkInTime);
      const expiryDate = linked?.endDate || r.membershipEndDate || '';
      const daysLeft = expiryDate ? daysBetweenIso(todayIso, expiryDate) : null;
      const accessResult: 'granted' | 'denied' =
        r.accessResult === 'denied' || r.status === 'denied' ? 'denied' : 'granted';

      return {
        id: r.id,
        sourceEventId: r.sourceEventId,
        memberId: linked?.id || r.memberId,
        memberCode: linked?.memberCode || r.memberCode,
        memberNameEn: linked?.fullNameEn || r.memberNameEn,
        memberNameAr: linked?.fullNameAr || r.memberNameAr,
        phone: linked?.phone || r.memberPhone || '—',
        date: r.date,
        accessTime,
        checkOutTime: r.checkOutTime ? normalizeTimeWithSeconds(r.checkOutTime) : undefined,
        sortKey: `${r.date}T${accessTime}`,
        expiryDate,
        daysLeft,
        memberStatus: linked?.status ?? 'unknown',
        accessResult,
        denialReason: r.denialReason,
        photoUrl: resolveAttendancePhoto(r, memberById, memberByCode),
        gateDeviceName: r.gateDeviceName,
      };
    })
    .sort((a, b) => (a.sortKey < b.sortKey ? 1 : a.sortKey > b.sortKey ? -1 : b.id.localeCompare(a.id)));
}

/**
 * Counts unique members with a successful check-in for Today and Previous Day.
 * Multiple scans by the same member count ONCE in that day's total.
 * Denied attempts do NOT increment successful check-in totals.
 */
export function computeAttendanceOverviewStats(
  records: AttendanceRecord[],
  members: Member[],
  todayIso: string
): AttendanceOverviewStats {
  const prevIso = shiftIsoDate(todayIso, -1);
  const deduped = deduplicateAttendanceEvents(records);
  const todaySet = new Set<string>();
  const prevSet = new Set<string>();
  let todayTotalScansCount = 0;
  let todayDeniedCount = 0;
  let latestDenialReasonToday: string | null = null;
  let latestDenialTime = '';

  for (const r of deduped) {
    const isDenied = r.accessResult === 'denied' || r.status === 'denied';
    if (isDenied) {
      if (r.date === todayIso) {
        todayDeniedCount += 1;
        const timeKey = normalizeTimeWithSeconds(r.checkInTime);
        if (timeKey >= latestDenialTime) {
          latestDenialTime = timeKey;
          latestDenialReasonToday = r.denialReason?.trim() || null;
        }
      }
      continue;
    }
    const identity = r.memberId || r.memberCode;
    if (!identity) continue;
    if (r.date === todayIso) {
      todaySet.add(identity);
      todayTotalScansCount += 1;
    } else if (r.date === prevIso) {
      prevSet.add(identity);
    }
  }

  const todayUniqueCount = todaySet.size;
  const repeatScansToday = Math.max(0, todayTotalScansCount - todayUniqueCount);
  const totalAttemptsToday = todayTotalScansCount + todayDeniedCount;
  const grantPassRatePercent =
    totalAttemptsToday > 0 ? Math.round((todayTotalScansCount / totalAttemptsToday) * 100) : 100;
  const previousDayUniqueCount = prevSet.size;
  const deltaCount = todayUniqueCount - previousDayUniqueCount;
  const deltaPercent =
    previousDayUniqueCount > 0
      ? Math.round((deltaCount / previousDayUniqueCount) * 100)
      : null;

  let activeMembersCount = 0;
  let expiredMembersCount = 0;
  for (const m of members) {
    if (m.status === 'active' && m.endDate >= todayIso) {
      activeMembersCount += 1;
    } else if (m.status === 'expired' || (m.status === 'active' && m.endDate < todayIso)) {
      expiredMembersCount += 1;
    }
  }

  const totalMembersCount = members.length;
  const activeValidPercent =
    totalMembersCount > 0 ? Math.round((activeMembersCount / totalMembersCount) * 100) : 0;

  return {
    todayUniqueCount,
    previousDayUniqueCount,
    deltaCount,
    deltaPercent,
    activeMembersCount,
    expiredMembersCount,
    totalMembersCount,
    activeValidPercent,
    todayTotalScansCount,
    repeatScansToday,
    todayDeniedCount,
    grantPassRatePercent,
    latestDenialReasonToday,
  };
}

/**
 * Returns the 4 most recent distinct members (ordered newest first).
 * If the same member scans twice, only their most recent card appears here.
 */
export function selectLatestDistinctAccess(
  enrichedEvents: EnrichedAttendanceEvent[],
  limit = 4
): EnrichedAttendanceEvent[] {
  const seen = new Set<string>();
  const cards: EnrichedAttendanceEvent[] = [];
  for (const ev of enrichedEvents) {
    const key = ev.memberId || ev.memberCode;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    cards.push(ev);
    if (cards.length >= limit) break;
  }
  return cards;
}

/**
 * Filters Attendance History by name, member ID, or phone, returning newest 50 transactions.
 */
export function filterAttendanceHistory(
  enrichedEvents: EnrichedAttendanceEvent[],
  query: string,
  limit = 50
): EnrichedAttendanceEvent[] {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const filtered = !q
    ? enrichedEvents
    : enrichedEvents.filter((ev) => {
        const phoneDigits = ev.phone.replace(/\D/g, '');
        return (
          ev.memberNameEn.toLowerCase().includes(q) ||
          ev.memberNameAr.toLowerCase().includes(q) ||
          ev.memberCode.toLowerCase().includes(q) ||
          ev.phone.toLowerCase().includes(q) ||
          (digits.length >= 3 && (phoneDigits.includes(digits) || ev.memberCode.includes(digits)))
        );
      });
  return filtered.slice(0, limit);
}

/* ============================================================================
 * MODULE 5 — LOCKER PLANS, VISUAL MAP, CONCURRENCY GUARD & LOCKER REPORT
 * ============================================================================ */

export function lockerRentalEndDate(startDate: string, plan: Pick<LockerPlan, 'durationDays' | 'durationMonths'>): string {
  return plan.durationMonths ? addCalendarMonthsInclusive(startDate, plan.durationMonths)
    : calculateLockerPlanEndDate(startDate, plan.durationDays);
}

export function memberCanRentLocker(member: Pick<Member, 'planId' | 'status' | 'startDate' | 'endDate'>, today: string) {
  return Boolean(member.planId) && member.status === 'active' && member.startDate <= today && member.endDate >= today;
}

export function calculateLockerPlanEndDate(startDate: string, durationDays: number): string {
  const safeDays = Math.max(1, Math.round(durationDays));
  return shiftIsoDate(startDate, safeDays - 1);
}

export function validateLockerAssignmentEligibility(locker: LockerUnit | undefined): {
  ok: boolean;
  errorCode?: 'LOCKER_NOT_FOUND' | 'LOCKER_ALREADY_OCCUPIED' | 'LOCKER_UNDER_MAINTENANCE';
} {
  if (!locker) return { ok: false, errorCode: 'LOCKER_NOT_FOUND' };
  if (locker.status === 'occupied') return { ok: false, errorCode: 'LOCKER_ALREADY_OCCUPIED' };
  if (locker.status === 'maintenance') return { ok: false, errorCode: 'LOCKER_UNDER_MAINTENANCE' };
  return { ok: true };
}

export function findOccupiedLockerForMember(
  lockers: LockerUnit[], memberId: string, exceptLockerId?: string
): LockerUnit | undefined {
  return lockers.find((locker) => locker.id !== exceptLockerId &&
    locker.status === 'occupied' && locker.assignedMemberId === memberId);
}

export interface LockerReportRow {
  assignmentId: string;
  receiptId?: string;
  receiptNumber?: string;
  lockerNumber: string;
  zone: string;
  memberCode: string;
  memberNameEn: string;
  memberNameAr: string;
  planNameEn: string;
  planNameAr: string;
  startDate: string;
  endDate: string;
  grossKwd: number;
  discountKwd: number;
  collectedKwd: number;
  paymentMethodLabelEn: string;
  paymentMethodLabelAr: string;
  date: string;
}

export interface LockerReportSummary {
  totalLockers: number;
  occupiedCount: number;
  availableCount: number;
  maintenanceCount: number;
  occupancyRatePercent: number;
  assignmentsInPeriod: number;
  grossCollectionsKwd: number;
  discountTotalKwd: number;
  netCollectionsKwd: number;
  rows: LockerReportRow[];
}

/**
 * Builds the Locker Report for [fromDate, toDate] reconciled strictly to paid
 * Locker Rental receipts (matching Sources of Income -> Locker Rental).
 */
export function buildLockerReport(params: {
  lockers: LockerUnit[];
  assignments: LockerAssignmentRecord[];
  receipts: Receipt[];
  fromDate: string;
  toDate: string;
}): LockerReportSummary {
  const { lockers, assignments, receipts, fromDate, toDate } = params;
  const totalLockers = lockers.length;
  const occupiedCount = lockers.filter((l) => l.status === 'occupied').length;
  const availableCount = lockers.filter((l) => l.status === 'available').length;
  const maintenanceCount = lockers.filter((l) => l.status === 'maintenance').length;
  const occupancyRatePercent =
    totalLockers > 0 ? Math.round((occupiedCount / totalLockers) * 100) : 0;

  // Match the exact same paid locker receipts counted in Sources of Income -> Locker Rental
  const lockerReceiptsInRange = receipts.filter((r) => {
    if (r.status !== 'PAID') return false;
    const d = r.createdAt.slice(0, 10);
    if (d < fromDate || d > toDate) return false;
    return (
      r.purpose === 'locker_rental' ||
      r.items.some((it) => it.category === 'locker')
    );
  });

  const assignmentByReceiptId = new Map<string, LockerAssignmentRecord>();
  for (const a of assignments) {
    if (a.receiptId) assignmentByReceiptId.set(a.receiptId, a);
  }

  let grossCollectionsKwd = 0;
  let discountTotalKwd = 0;
  let netCollectionsKwd = 0;

  const rows: LockerReportRow[] = lockerReceiptsInRange.map((r) => {
    const linkedAssignment = assignmentByReceiptId.get(r.id);
    const lockerItemsGross = roundKwd(
      r.items
        .filter((it) => it.category === 'locker' || r.purpose === 'locker_rental')
        .reduce((sum, it) => sum + it.quantity * it.unitPriceKwd, 0)
    );
    const totalItemsGross = roundKwd(
      r.items.reduce((sum, it) => sum + it.quantity * it.unitPriceKwd, 0)
    );
    const share = totalItemsGross > 0 ? lockerItemsGross / totalItemsGross : 1;
    const allocDiscount = roundKwd((r.discountKwd || 0) * share);
    const allocNet = roundKwd(Math.max(0, lockerItemsGross - allocDiscount));

    grossCollectionsKwd = roundKwd(grossCollectionsKwd + lockerItemsGross);
    discountTotalKwd = roundKwd(discountTotalKwd + allocDiscount);
    netCollectionsKwd = roundKwd(netCollectionsKwd + allocNet);

    const firstLockerItem = r.items.find((it) => it.category === 'locker') ?? r.items[0];
    return {
      assignmentId: linkedAssignment?.id ?? `lrec-${r.id}`,
      receiptId: r.id,
      receiptNumber: r.receiptNumber,
      lockerNumber:
        linkedAssignment?.lockerNumber ??
        (firstLockerItem?.descriptionEn.match(/#([A-Za-z0-9-]+)/)?.[1] || 'Locker'),
      zone: linkedAssignment?.zone ?? 'Men Section',
      memberCode: r.memberCode,
      memberNameEn: r.memberNameEn,
      memberNameAr: r.memberNameAr,
      planNameEn: linkedAssignment?.planNameEn ?? firstLockerItem?.descriptionEn ?? 'Locker Rental',
      planNameAr: linkedAssignment?.planNameAr ?? firstLockerItem?.descriptionAr ?? 'إيجار خزانة',
      startDate: linkedAssignment?.startDate ?? r.membershipStartDate ?? r.createdAt.slice(0, 10),
      endDate: linkedAssignment?.endDate ?? r.membershipEndDate ?? r.createdAt.slice(0, 10),
      grossKwd: lockerItemsGross,
      discountKwd: allocDiscount,
      collectedKwd: allocNet,
      paymentMethodLabelEn: r.knetCardBrand
        ? formatPaymentBreakdownText(r, 'en')
        : linkedAssignment?.paymentMethodLabelEn ?? r.paymentMethodLabelEn ?? (r.paymentMethod || 'knet').toUpperCase(),
      paymentMethodLabelAr: r.knetCardBrand
        ? formatPaymentBreakdownText(r, 'ar')
        : linkedAssignment?.paymentMethodLabelAr ?? r.paymentMethodLabelAr ?? (r.paymentMethod || 'knet').toUpperCase(),
      date: r.createdAt.slice(0, 10),
    };
  });

  return {
    totalLockers,
    occupiedCount,
    availableCount,
    maintenanceCount,
    occupancyRatePercent,
    assignmentsInPeriod: rows.length,
    grossCollectionsKwd,
    discountTotalKwd,
    netCollectionsKwd,
    rows,
  };
}

export function generateDefault100Lockers(existingOccupied?: LockerUnit[]): LockerUnit[] {
  const existingMap = new Map<string, LockerUnit>();
  for (const l of existingOccupied || []) {
    existingMap.set(l.lockerNumber.toUpperCase(), l);
  }
  const units: LockerUnit[] = [];
  // 60 Men Lockers (M-001 to M-060) + 40 VIP & Pool Lockers (V-061 to V-100) = 100 exact configured lockers
  for (let i = 1; i <= 100; i += 1) {
    const isMainFloor = i <= 60;
    const prefix = isMainFloor ? 'M' : 'V';
    const num = String(i).padStart(3, '0');
    const lockerNumber = `${prefix}-${num}`;
    const legacyWomenNumber = !isMainFloor ? `W-${num}` : undefined;
    const existing = existingMap.get(lockerNumber) || (legacyWomenNumber ? existingMap.get(legacyWomenNumber) : undefined);
    const defaultZone = isMainFloor ? 'Men Section' : 'VIP & Pool Zone';
    if (existing) {
      const normalizedZone =
        !existing.zone || existing.zone === 'Women Section' ? defaultZone : existing.zone;
      units.push({
        ...existing,
        lockerNumber,
        gender: 'men',
        zone: normalizedZone,
      });
      continue;
    }
    let status: LockerUnit['status'] = 'available';
    if (i === 5 || i === 42 || i === 88) status = 'maintenance';
    units.push({
      id: `loc-${i}`,
      lockerNumber,
      gender: 'men',
      zone: defaultZone,
      status,
      monthlyFeeKwd: 5.0,
      depositKwd: 10.0,
    });
  }
  return units;
}

/* ============================================================================
 * MODULE 6 — DAILY VISITORS -> CONVERT TO MEMBER
 * ============================================================================ */

export interface VisitorConversionPreview {
  visitorId: string;
  passType: 'time_based' | 'visit_count';
  originalStartDate: string;
  originalValidUntilDate: string;
  conversionDate: string;
  isPassExpired: boolean;
  remainingCalendarDays: number;
  remainingVisits: number;
  newPlanId: string;
  newPlanNameEn: string;
  newPlanNameAr: string;
  newPlanStartDate: string;
  finalExpiryDate: string;
  profileStartDate: string;
  totalContinuousDays: number;
  amountDueKwd: number;
  matchedExistingMember: Member | null;
  matchReason?: 'phone' | 'civil_id' | 'already_linked';
}

export function findMatchingExistingMemberForVisitor(
  visitor: DailyVisitor,
  members: Member[]
): { member: Member | null; reason?: 'phone' | 'civil_id' | 'already_linked' } {
  if (visitor.convertedMemberId) {
    const linked = members.find((m) => m.id === visitor.convertedMemberId);
    if (linked) return { member: linked, reason: 'already_linked' };
  }
  const cleanCivil = (visitor.civilId || '').replace(/\D/g, '');
  if (cleanCivil.length === 12) {
    const byCivil = members.find((m) => (m.civilId || '').replace(/\D/g, '') === cleanCivil);
    if (byCivil) return { member: byCivil, reason: 'civil_id' };
  }
  const cleanPhone = (visitor.phone || '').replace(/\D/g, '').slice(-8);
  if (cleanPhone.length === 8) {
    const byPhone = members.find((m) => (m.phone || '').replace(/\D/g, '').slice(-8) === cleanPhone);
    if (byPhone) return { member: byPhone, reason: 'phone' };
  }
  return { member: null };
}

/**
 * Computes the exact carry-forward validity for Visitor -> Member conversion.
 *
 * Acceptance example:
 * - Visitor buys 14-day pass valid 2026-12-01 to 2026-12-14.
 * - Visits on 2026-12-01 and converts on 2026-12-01 buying a 30-day plan.
 * - Original start date: 2026-12-01 (counted once)
 * - Remaining calendar days preserved after conversion day: 2026-12-02 .. 2026-12-14 = 13 days
 * - New 30-day plan starts 2026-12-15 and ends 2027-01-13 (30 inclusive days)
 * - Total continuous covered days from 2026-12-01 through 2027-01-13 = 44 days.
 * - Amount due = newly purchased plan price ONLY.
 */
export function previewVisitorConversion(params: {
  visitor: DailyVisitor;
  newPlan: MembershipPlan;
  conversionDateIso: string;
  members: Member[];
  discountKwd?: number;
}): VisitorConversionPreview {
  const { visitor, newPlan, conversionDateIso, members } = params;
  const passType: 'time_based' | 'visit_count' =
    visitor.passType === 'visit_count' ||
    visitor.passPlan === 'visit_5' ||
    visitor.passPlan === 'visit_10'
      ? 'visit_count'
      : 'time_based';

  const originalStartDate = visitor.visitDate;
  const originalValidUntilDate = visitor.validUntilDate || visitor.visitDate;
  const duplicateCheck = findMatchingExistingMemberForVisitor(visitor, members);

  let isPassExpired = false;
  let remainingCalendarDays = 0;
  let remainingVisits = 0;
  let newPlanStartDate = conversionDateIso;
  let profileStartDate = originalStartDate;

  if (passType === 'time_based') {
    if (originalValidUntilDate < conversionDateIso) {
      // Expired pass retains history and contributes zero unused calendar days
      isPassExpired = true;
      remainingCalendarDays = 0;
      newPlanStartDate = conversionDateIso;
      profileStartDate = originalStartDate;
    } else {
      // Active time-based pass: conversion day is already covered (counted once),
      // remaining days after conversion date up through originalValidUntilDate are preserved,
      // and the new plan starts immediately on the day after originalValidUntilDate.
      isPassExpired = false;
      remainingCalendarDays = Math.max(0, daysBetweenIso(conversionDateIso, originalValidUntilDate));
      newPlanStartDate = shiftIsoDate(originalValidUntilDate, 1);
      profileStartDate = originalStartDate;
    }
  } else {
    // Visit-count pass: preserve remaining visits; new plan starts today (conversionDateIso)
    const total = Math.max(1, visitor.totalVisits ?? (visitor.passPlan === 'visit_10' ? 10 : 5));
    const used = Math.max(0, visitor.usedVisits ?? 1);
    remainingVisits = Math.max(0, total - used);
    isPassExpired = remainingVisits === 0;
    newPlanStartDate = conversionDateIso;
    profileStartDate = originalStartDate;
  }

  // If linking to an existing active member whose current end date is even further out, keep max
  if (
    duplicateCheck.member &&
    duplicateCheck.member.status === 'active' &&
    duplicateCheck.member.endDate >= newPlanStartDate
  ) {
    newPlanStartDate = shiftIsoDate(duplicateCheck.member.endDate, 1);
    if (duplicateCheck.member.startDate < profileStartDate) {
      profileStartDate = duplicateCheck.member.startDate;
    }
  }

  const finalExpiryDate =
    newPlan.durationUnit === 'months' && (newPlan.durationMonths ?? 0) > 0
      ? calculatePlanPeriod(newPlanStartDate, newPlan).endDate
      : shiftIsoDate(newPlanStartDate, Math.max(0, Math.round(Number(newPlan.durationDays) || 1) - 1));
  const totalContinuousDays =
    passType === 'time_based' && !isPassExpired
      ? daysBetweenIso(profileStartDate, finalExpiryDate) + 1
      : daysBetweenIso(newPlanStartDate, finalExpiryDate) + 1;

  const discount = Math.max(0, roundKwd(params.discountKwd ?? 0));
  const amountDueKwd = roundKwd(Math.max(0, newPlan.priceKwd - discount));

  return {
    visitorId: visitor.id,
    passType,
    originalStartDate,
    originalValidUntilDate,
    conversionDate: conversionDateIso,
    isPassExpired,
    remainingCalendarDays,
    remainingVisits,
    newPlanId: newPlan.id,
    newPlanNameEn: newPlan.nameEn,
    newPlanNameAr: newPlan.nameAr,
    newPlanStartDate,
    finalExpiryDate,
    profileStartDate,
    totalContinuousDays,
    amountDueKwd,
    matchedExistingMember: duplicateCheck.member,
    matchReason: duplicateCheck.reason,
  };
}

/* ============================================================================
 * MODULE 7 — PAYMENT METHODS & COMPLIMENTARY DAYS (ADMIN ONLY)
 * ============================================================================ */

export function getDefaultPaymentMethodConfigs(): PaymentMethodConfig[] {
  const allStaffRoles: UserRole[] = ['master_key', 'admin', 'manager', 'reception', 'trainer'];
  const createdAt = '2026-01-01T00:00:00.000Z';
  return [
    {
      id: 'pm-knet',
      code: 'knet',
      channelBucket: 'knet',
      nameEn: 'KNET',
      nameAr: 'كي نت',
      enabled: true,
      archived: false,
      isBuiltIn: true,
      allowedRoles: allStaffRoles,
      allowedUserIds: [],
      createdAt,
    },
    {
      id: 'pm-cash',
      code: 'cash',
      channelBucket: 'cash',
      nameEn: 'Cash',
      nameAr: 'نقدي (كاش)',
      enabled: true,
      archived: false,
      isBuiltIn: true,
      allowedRoles: allStaffRoles,
      allowedUserIds: [],
      createdAt,
    },
    {
      id: 'pm-card',
      code: 'card',
      channelBucket: 'card',
      nameEn: 'Card',
      nameAr: 'بطاقة بنكية',
      enabled: true,
      archived: false,
      isBuiltIn: true,
      allowedRoles: allStaffRoles,
      allowedUserIds: [],
      createdAt,
    },
    {
      id: 'pm-bank',
      code: 'bank_transfer',
      channelBucket: 'bank_transfer',
      nameEn: 'Bank Transfer',
      nameAr: 'تحويل بنكي',
      enabled: true,
      archived: false,
      isBuiltIn: true,
      allowedRoles: ['master_key', 'admin', 'manager', 'reception'],
      allowedUserIds: [],
      createdAt,
    },
  ];
}

export function canUserUsePaymentMethod(
  method: PaymentMethodConfig,
  user: { id?: string; role: UserRole }
): boolean {
  if (!method.enabled || method.archived) return false;
  const roleAllowed = method.allowedRoles.includes(user.role);
  const userAllowed = Boolean(user.id && method.allowedUserIds.includes(user.id));
  return roleAllowed || userAllowed;
}

export function getPermittedPaymentMethodsForUser(
  methods: PaymentMethodConfig[],
  user: { id?: string; role: UserRole }
): PaymentMethodConfig[] {
  return methods.filter((m) => canUserUsePaymentMethod(m, user));
}

export function isPaymentMethodReferencedByReceipts(
  method: PaymentMethodConfig,
  receipts: Receipt[]
): boolean {
  return receipts.some((r) => {
    if (r.paymentMethodId && r.paymentMethodId === method.id) return true;
    if (r.paymentMethod && r.paymentMethod === method.code) return true;
    if (r.paymentBreakdown) {
      if (method.code === 'knet' && r.paymentBreakdown.knetKwd > 0) return true;
      if (method.code === 'cash' && r.paymentBreakdown.cashKwd > 0) return true;
      if (method.code === 'card' && r.paymentBreakdown.cardKwd > 0) return true;
      if (method.code === 'bank_transfer' && r.paymentBreakdown.bankTransferKwd > 0) return true;
    }
    return false;
  });
}

export function canManagePaymentMethods(role: UserRole): boolean {
  // Strictly Admin and Owner (master_key) roles only
  return role === 'admin' || role === 'master_key';
}

export function canGrantComplimentaryDays(role: UserRole): boolean {
  // Strictly ONLY Admin role — Owner (master_key), Manager, Reception, Trainer MUST NOT have access.
  return role === 'admin';
}

export interface ComplimentaryDaysPreview {
  ok: boolean;
  errorCode?: 'FORBIDDEN_ROLE' | 'INVALID_DAYS' | 'REASON_REQUIRED' | 'MEMBER_CANCELLED';
  oldEndDate?: string;
  newEndDate?: string;
  daysAdded?: number;
  revenueImpactKwd: number;
}

export function previewComplimentaryDays(params: {
  actorRole: UserRole;
  member: Member;
  days: number;
  reason: string;
}): ComplimentaryDaysPreview {
  if (!canGrantComplimentaryDays(params.actorRole)) {
    return { ok: false, errorCode: 'FORBIDDEN_ROLE', revenueImpactKwd: 0 };
  }
  if (params.member.status === 'cancelled') {
    return { ok: false, errorCode: 'MEMBER_CANCELLED', revenueImpactKwd: 0 };
  }
  if (!Number.isInteger(params.days) || params.days < 1 || params.days > 365) {
    return { ok: false, errorCode: 'INVALID_DAYS', revenueImpactKwd: 0 };
  }
  if (!params.reason || !params.reason.trim()) {
    return { ok: false, errorCode: 'REASON_REQUIRED', revenueImpactKwd: 0 };
  }
  const oldEndDate = params.member.endDate;
  const newEndDate = shiftIsoDate(oldEndDate, params.days);
  return {
    ok: true,
    oldEndDate,
    newEndDate,
    daysAdded: params.days,
    revenueImpactKwd: 0,
  };
}

/* ============================================================================
 * MODULE 8 — INVENTORY STOCK-ONLY EXPORT (ZERO PRICE / COST FIELDS)
 * ============================================================================ */

export function buildStockOnlyInventoryCsv(items: InventoryItem[]): string {
  const headers = ['SKU', 'Product Name (EN)', 'Product Name (AR)', 'Category', 'Quantity On Hand', 'Low Stock Threshold', 'Stock Status', 'Batch #', 'Expiry Date'];
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = items.map((item) => {
    const status =
      item.isActive === false
        ? 'Discontinued'
        : item.stock <= item.lowStockThreshold
          ? 'Low Stock'
          : 'In Stock';
    return [
      esc(item.sku),
      esc(item.nameEn),
      esc(item.nameAr),
      esc(item.category),
      esc(item.stock),
      esc(item.lowStockThreshold),
      esc(status),
      esc(item.batchNumber || ''),
      esc(item.expiryDate || ''),
    ].join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

/* ============================================================================
 * MODULE 9 — STAFF ACTIVITY LOGS (ADMIN & OWNER ONLY, SENSITIVE DATA SCRUBBING)
 * ============================================================================ */

export function canAccessActivityLogs(role: UserRole): boolean {
  return role === 'master_key' || role === 'admin';
}

export function sanitizeActivityLogText(raw?: string, maxLen = 500): string | undefined {
  if (!raw) return undefined;
  let text = String(raw);
  // Strip base64 / data URI biometric images
  text = text.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, '[REDACTED_IMAGE]');
  // Strip passwords, tokens, bearer secrets
  text = text.replace(
    /(password|passwordHash|passwordSalt|token|secret|authorization|csrf|bearer)\s*[:=]\s*[^\s,;}"']+/gi,
    '$1=[REDACTED]'
  );
  // Mask 12-digit Kuwait Civil IDs (keep first 3 + last 2 digits only)
  text = text.replace(/\b(\d{3})\d{7}(\d{2})\b/g, '$1*******$2');
  return text.slice(0, maxLen);
}

export interface ActivityLogFilter {
  fromDate?: string;
  toDate?: string;
  employee?: string;
  role?: UserRole | 'ALL';
  module?: string;
  action?: string;
  result?: 'ALL' | 'success' | 'denied' | 'failed';
}

export function filterStaffActivityLogs(
  logs: StaffActivityLog[],
  filter: ActivityLogFilter
): StaffActivityLog[] {
  return logs.filter((log) => {
    if (filter.fromDate && log.kuwaitDate < filter.fromDate) return false;
    if (filter.toDate && log.kuwaitDate > filter.toDate) return false;
    if (filter.role && filter.role !== 'ALL' && log.actorRole !== filter.role) return false;
    if (filter.module && filter.module !== 'ALL' && log.module !== filter.module) return false;
    if (filter.result && filter.result !== 'ALL' && log.result !== filter.result) return false;
    if (filter.employee && filter.employee.trim()) {
      const q = filter.employee.trim().toLowerCase();
      const matchEmp =
        log.actorNameEn.toLowerCase().includes(q) ||
        log.actorNameAr.toLowerCase().includes(q) ||
        log.actorUsername.toLowerCase().includes(q) ||
        log.actorUserId.toLowerCase() === q;
      if (!matchEmp) return false;
    }
    if (filter.action && filter.action.trim()) {
      const q = filter.action.trim().toLowerCase();
      const matchAct =
        log.action.toLowerCase().includes(q) ||
        log.targetLabel.toLowerCase().includes(q) ||
        (log.details || '').toLowerCase().includes(q);
      if (!matchAct) return false;
    }
    return true;
  });
}

/* ============================================================================
 * MODULE 10 — MEMBER PROFILE -> UPDATE / SYNC GATE ACCESS
 * ============================================================================ */

export interface GateEligibilityDecision {
  eligibleForAccess: boolean;
  action: 'grant_validity' | 'revoke_access';
  hasPersonMapping: boolean;
  personPin: string | null;
  reasonCode:
    | 'ELIGIBLE_ACTIVE'
    | 'MISSING_PERSON_MAPPING'
    | 'MEMBERSHIP_EXPIRED'
    | 'MEMBERSHIP_FROZEN'
    | 'MEMBERSHIP_CANCELLED';
  message: string;
}

export function evaluateMemberGateEligibility(
  member: Pick<
    Member,
    'id' | 'memberCode' | 'fullNameEn' | 'zktecoPin' | 'status' | 'startDate' | 'endDate'
  >,
  todayIso: string
): GateEligibilityDecision {
  const personPin = (member.zktecoPin || member.memberCode || '').trim();
  if (!personPin) {
    return {
      eligibleForAccess: false,
      action: 'revoke_access',
      hasPersonMapping: false,
      personPin: null,
      reasonCode: 'MISSING_PERSON_MAPPING',
      message: 'Missing ZKTeco / ZKBio person PIN mapping on member profile.',
    };
  }
  if (member.status === 'cancelled') {
    return {
      eligibleForAccess: false,
      action: 'revoke_access',
      hasPersonMapping: true,
      personPin,
      reasonCode: 'MEMBERSHIP_CANCELLED',
      message: 'Membership is cancelled — access entitlement must remain revoked.',
    };
  }
  if (member.status === 'frozen') {
    return {
      eligibleForAccess: false,
      action: 'revoke_access',
      hasPersonMapping: true,
      personPin,
      reasonCode: 'MEMBERSHIP_FROZEN',
      message: 'Membership is frozen — access entitlement must remain suspended.',
    };
  }
  if (member.status === 'expired' || member.endDate < todayIso) {
    return {
      eligibleForAccess: false,
      action: 'revoke_access',
      hasPersonMapping: true,
      personPin,
      reasonCode: 'MEMBERSHIP_EXPIRED',
      message: `Membership expired on ${member.endDate} — access entitlement must not be granted.`,
    };
  }
  return {
    eligibleForAccess: true,
    action: 'grant_validity',
    hasPersonMapping: true,
    personPin,
    reasonCode: 'ELIGIBLE_ACTIVE',
    message: `Active membership (${member.startDate} → ${member.endDate}) eligible for gate access.`,
  };
}

/**
 * Monotonic guard so an older retry or out-of-order sync response can NEVER
 * overwrite a newer membership renewal, freeze, or cancellation.
 */
export function applyMonotonicGateSyncResult(
  member: Member,
  incoming: {
    syncVersion: number;
    status: GateSyncStatus;
    deviceDeliveryStatus: GateDeviceDeliveryStatus;
    timestamp: string;
    error?: string;
    historyEntry: GateSyncHistoryEntry;
  }
): { applied: boolean; member: Member } {
  const currentVersion = member.gateSyncVersion ?? 0;
  if (incoming.syncVersion < currentVersion) {
    return { applied: false, member };
  }

  const nextHistory = [incoming.historyEntry, ...(member.gateSyncHistory || [])].slice(0, 25);
  const updated: Member = {
    ...member,
    gateSyncVersion: incoming.syncVersion,
    gateSyncPending: incoming.status === 'pending',
    gateSyncStatus: incoming.status,
    gateSyncLastAttemptAt: incoming.timestamp,
    gateSyncLastSuccessAt:
      incoming.status === 'synced' ? incoming.timestamp : member.gateSyncLastSuccessAt,
    gateSyncLastError: incoming.status === 'failed' ? incoming.error || 'Sync failed' : undefined,
    gateSyncDeviceDelivery: incoming.deviceDeliveryStatus,
    gateSyncHistory: nextHistory,
  };
  return { applied: true, member: updated };
}
