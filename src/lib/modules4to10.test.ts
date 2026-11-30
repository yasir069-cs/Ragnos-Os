import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AttendanceRecord,
  DailyVisitor,
  InventoryItem,
  LockerAssignmentRecord,
  LockerUnit,
  Member,
  MembershipPlan,
  Receipt,
  StaffActivityLog,
} from '../types/ragnos';
import {
  applyMonotonicGateSyncResult,
  buildEnrichedAttendanceEvents,
  buildLockerReport,
  buildStockOnlyInventoryCsv,
  calculateLockerPlanEndDate,
  canAccessActivityLogs,
  canGrantComplimentaryDays,
  computeAttendanceOverviewStats,
  deduplicateAttendanceEvents,
  evaluateMemberGateEligibility,
  filterAttendanceHistory,
  filterStaffActivityLogs,
  generateDefault100Lockers,
  getDefaultPaymentMethodConfigs,
  getPermittedPaymentMethodsForUser,
  isPaymentMethodReferencedByReceipts,
  previewComplimentaryDays,
  previewVisitorConversion,
  sanitizeActivityLogText,
  selectLatestDistinctAccess,
  validateLockerAssignmentEligibility,
} from './modules4to10';

const SAMPLE_MEMBERS: Member[] = [
  {
    id: 'm1',
    memberCode: '127457',
    fullNameEn: 'Ahmed M Gouda Atia',
    fullNameAr: 'أحمد جودة عطية',
    phone: '+965 9402 4489',
    civilId: '293041500812',
    address: 'Salmiya',
    nationality: 'Egyptian',
    gender: 'men',
    emergencyContact: '+965 9402 4489',
    photoUrl: '/photos/ahmed.jpg',
    planId: 'p1',
    startDate: '2026-01-01',
    endDate: '2028-01-07',
    status: 'active',
    freezeDaysUsed: 0,
    zktecoPin: '127457',
    createdAt: '2026-01-01',
  },
  {
    id: 'm2',
    memberCode: '125575',
    fullNameEn: 'Mahmoud Eldesouky',
    fullNameAr: 'محمود الدسوقي',
    phone: '+965 9441 6792',
    address: 'Hawalli',
    nationality: 'Egyptian',
    gender: 'men',
    emergencyContact: '+965 9441 6792',
    photoUrl: undefined,
    planId: 'p1',
    startDate: '2026-01-01',
    endDate: '2027-01-01',
    status: 'active',
    freezeDaysUsed: 0,
    zktecoPin: '125575',
    createdAt: '2026-01-01',
  },
  {
    id: 'm3',
    memberCode: '182755',
    fullNameEn: 'Omar Abdel Salam',
    fullNameAr: 'عمر عبد السلام',
    phone: '+965 5042 5540',
    address: 'Salmiya',
    nationality: 'Kuwaiti',
    gender: 'men',
    emergencyContact: '+965 5042 5540',
    planId: 'p1',
    startDate: '2026-01-01',
    endDate: '2026-10-01',
    status: 'expired',
    freezeDaysUsed: 0,
    zktecoPin: '182755',
    createdAt: '2026-01-01',
  },
  {
    id: 'm4',
    memberCode: '180508',
    fullNameEn: 'Ali Hassan Suleiman',
    fullNameAr: 'علي حسن سليمان',
    phone: '+965 9943 4938',
    address: 'Jabriya',
    nationality: 'Kuwaiti',
    gender: 'men',
    emergencyContact: '+965 9943 4938',
    planId: 'p1',
    startDate: '2026-01-01',
    endDate: '2027-10-29',
    status: 'frozen',
    freezeDaysUsed: 5,
    zktecoPin: '180508',
    createdAt: '2026-01-01',
  },
];

/* ================= MODULE 4 TESTS ================= */

test('Module 4: twice-scanning same member increments unique count by 1, shows 1 Latest Access card, keeps 2 distinct History rows, ignores replay', () => {
  const today = '2026-11-30';
  const records: AttendanceRecord[] = [
    {
      id: 'att-1',
      sourceEventId: 'zk-evt-100',
      memberId: 'm1',
      memberCode: '127457',
      memberNameEn: 'Ahmed M Gouda Atia',
      memberNameAr: 'أحمد جودة عطية',
      gender: 'men',
      date: today,
      checkInTime: '12:04:49',
      verifiedBy: 'ZKTeco Gate',
      accessResult: 'granted',
      status: 'checked_in',
      source: 'zkteco_gate',
      gateDeviceId: 'zk-1',
    },
    // Exact replay of first scan (same sourceEventId) -> must be ignored
    {
      id: 'att-1-replay',
      sourceEventId: 'zk-evt-100',
      memberId: 'm1',
      memberCode: '127457',
      memberNameEn: 'Ahmed M Gouda Atia',
      memberNameAr: 'أحمد جودة عطية',
      gender: 'men',
      date: today,
      checkInTime: '12:04:49',
      verifiedBy: 'ZKTeco Gate',
      accessResult: 'granted',
      status: 'checked_in',
      source: 'zkteco_gate',
      gateDeviceId: 'zk-1',
    },
    // Second genuine scan 1 second later
    {
      id: 'att-2',
      sourceEventId: 'zk-evt-101',
      memberId: 'm1',
      memberCode: '127457',
      memberNameEn: 'Ahmed M Gouda Atia',
      memberNameAr: 'أحمد جودة عطية',
      gender: 'men',
      date: today,
      checkInTime: '12:04:50',
      verifiedBy: 'ZKTeco Gate',
      accessResult: 'granted',
      status: 'checked_in',
      source: 'zkteco_gate',
      gateDeviceId: 'zk-1',
    },
    // Denied attempt by expired member must NOT increment unique check-in count
    {
      id: 'att-denied',
      sourceEventId: 'zk-evt-102',
      memberId: 'm3',
      memberCode: '182755',
      memberNameEn: 'Omar Abdel Salam',
      memberNameAr: 'عمر عبد السلام',
      gender: 'men',
      date: today,
      checkInTime: '12:05:10',
      verifiedBy: 'ZKTeco Gate',
      accessResult: 'denied',
      denialReason: 'EXPIRED',
      status: 'denied',
      source: 'zkteco_gate',
      gateDeviceId: 'zk-1',
    },
    // Previous day check-in
    {
      id: 'att-prev',
      sourceEventId: 'zk-evt-099',
      memberId: 'm2',
      memberCode: '125575',
      memberNameEn: 'Mahmoud Eldesouky',
      memberNameAr: 'محمود الدسوقي',
      gender: 'men',
      date: '2026-11-29',
      checkInTime: '18:00:00',
      verifiedBy: 'ZKTeco Gate',
      accessResult: 'granted',
      status: 'checked_in',
      source: 'zkteco_gate',
      gateDeviceId: 'zk-1',
    },
  ];

  const deduped = deduplicateAttendanceEvents(records);
  assert.equal(deduped.length, 4);

  const stats = computeAttendanceOverviewStats(records, SAMPLE_MEMBERS, today);
  assert.equal(stats.todayUniqueCount, 1);
  assert.equal(stats.previousDayUniqueCount, 1);
  assert.equal(stats.activeMembersCount, 2);
  assert.equal(stats.expiredMembersCount, 1);
  assert.equal(stats.todayTotalScansCount, 2);
  assert.equal(stats.repeatScansToday, 1);
  assert.equal(stats.todayDeniedCount, 1);
  assert.equal(stats.grantPassRatePercent, 67);
  assert.equal(stats.latestDenialReasonToday, 'EXPIRED');

  const enriched = buildEnrichedAttendanceEvents(records, SAMPLE_MEMBERS, today);
  // History keeps both distinct scans for m1 + denied m3 + prev day m2 = 4 rows
  assert.equal(filterAttendanceHistory(enriched, '', 50).length, 4);
  assert.equal(filterAttendanceHistory(enriched, '127457', 50).length, 2);

  // Latest Access shows 1 card per distinct member
  const latestCards = selectLatestDistinctAccess(enriched, 4);
  assert.equal(latestCards.filter((c) => c.memberId === 'm1').length, 1);
  // Member m2 has no photo -> photoUrl MUST be null, never another member's photo
  const m2Card = latestCards.find((c) => c.memberId === 'm2');
  assert.equal(m2Card?.photoUrl, null);
  // Member m1 has profile photo -> resolved
  const m1Card = latestCards.find((c) => c.memberId === 'm1');
  assert.equal(m1Card?.photoUrl, '/photos/ahmed.jpg');
});

/* ================= MODULE 5 TESTS ================= */

test('Module 5: 100 configured lockers, assignment eligibility & Locker Report reconciliation', () => {
  const lockers100 = generateDefault100Lockers();
  assert.equal(lockers100.length, 100);
  assert.equal(calculateLockerPlanEndDate('2026-12-01', 30), '2026-12-30');

  const availableLocker = lockers100.find((l) => l.status === 'available')!;
  const maintenanceLocker = lockers100.find((l) => l.status === 'maintenance')!;
  const occupiedLocker: LockerUnit = { ...availableLocker, status: 'occupied', assignedMemberId: 'm1' };

  assert.equal(validateLockerAssignmentEligibility(availableLocker).ok, true);
  assert.equal(validateLockerAssignmentEligibility(occupiedLocker).errorCode, 'LOCKER_ALREADY_OCCUPIED');
  assert.equal(validateLockerAssignmentEligibility(maintenanceLocker).errorCode, 'LOCKER_UNDER_MAINTENANCE');

  const receipts: Receipt[] = [
    {
      id: 'rec-loc-1',
      receiptNumber: '10050',
      createdAt: '2026-11-30T10:00:00Z',
      memberId: 'm1',
      purpose: 'locker_rental',
      linkedEntityId: 'loc-1',
      memberNameEn: 'Ahmed',
      memberNameAr: 'أحمد',
      memberCode: '127457',
      memberPhone: '+965 9402 4489',
      memberGender: 'men',
      membershipStartDate: '2026-11-30',
      membershipEndDate: '2026-12-29',
      items: [
        {
          id: 'li-1',
          category: 'locker',
          descriptionEn: 'Locker #M-001 · Monthly Plan',
          descriptionAr: 'خزانة #M-001 · شهري',
          quantity: 1,
          unitPriceKwd: 10,
        },
      ],
      subtotalKwd: 10,
      discountKwd: 1,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: 9,
      paidAmountKwd: 9,
      paymentMethod: 'knet',
      paymentBreakdown: { knetKwd: 9, cashKwd: 0, cardKwd: 0, bankTransferKwd: 0 },
      status: 'PAID',
      format: '80mm',
      createdByRole: 'reception',
      createdByName: 'Jasem',
      gymSnapshot: {} as Receipt['gymSnapshot'],
    },
  ];
  const assignments: LockerAssignmentRecord[] = [
    {
      id: 'la-1',
      lockerId: 'loc-1',
      lockerNumber: 'M-001',
      zone: 'Men Section',
      gender: 'men',
      memberId: 'm1',
      memberCode: '127457',
      memberNameEn: 'Ahmed',
      memberNameAr: 'أحمد',
      planId: 'lp-1',
      planNameEn: '1 Month Locker',
      planNameAr: 'خزانة شهر',
      startDate: '2026-11-30',
      endDate: '2026-12-29',
      feeKwd: 10,
      discountKwd: 1,
      paidKwd: 9,
      paymentMethodLabelEn: 'KNET',
      paymentMethodLabelAr: 'كي نت',
      receiptId: 'rec-loc-1',
      receiptNumber: '10050',
      action: 'assigned',
      performedByName: 'Jasem',
      performedByRole: 'reception',
      timestamp: '2026-11-30T10:00:00Z',
    },
  ];

  const report = buildLockerReport({
    lockers: lockers100,
    assignments,
    receipts,
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
  });
  assert.equal(report.totalLockers, 100);
  assert.equal(report.grossCollectionsKwd, 10);
  assert.equal(report.discountTotalKwd, 1);
  assert.equal(report.netCollectionsKwd, 9);
  assert.equal(report.rows.length, 1);
});

/* ================= MODULE 6 TESTS ================= */

test('Module 6 acceptance example: 14-day pass (Dec 1-14) converts on Dec 1 to 30-day plan -> 44 continuous days through Jan 13', () => {
  const visitor: DailyVisitor = {
    id: 'v-14',
    visitorCode: '2014',
    fullNameEn: 'Nasser Al-Azmi',
    fullNameAr: 'ناصر العازمي',
    phone: '+965 9999 8888',
    civilId: '299010100111',
    gender: 'men',
    visitDate: '2026-12-01',
    passType: 'time_based',
    passPlan: '2_weeks',
    validUntilDate: '2026-12-14',
    checkInTime: '09:00',
    passFeeKwd: 25,
    purposeEn: '2 Weeks Pass',
    purposeAr: 'أسبوعان',
    status: 'active',
  };
  const plan30: MembershipPlan = {
    id: 'p-30',
    nameEn: '1 Month Standard',
    nameAr: 'شهر قياسي',
    durationDays: 30,
    priceKwd: 40,
    freezeDaysAllowed: 5,
    featuresEn: [],
    featuresAr: [],
    genderEligibility: 'both',
    isActive: true,
  };

  const preview = previewVisitorConversion({
    visitor,
    newPlan: plan30,
    conversionDateIso: '2026-12-01',
    members: SAMPLE_MEMBERS,
  });

  assert.equal(preview.isPassExpired, false);
  assert.equal(preview.remainingCalendarDays, 13); // Dec 2 .. Dec 14
  assert.equal(preview.profileStartDate, '2026-12-01');
  assert.equal(preview.newPlanStartDate, '2026-12-15');
  assert.equal(preview.finalExpiryDate, '2027-01-13');
  assert.equal(preview.totalContinuousDays, 44);
  assert.equal(preview.amountDueKwd, 40);
  assert.equal(preview.matchedExistingMember, null);

  // Expired pass retains history and contributes 0 unused calendar days
  const expiredPreview = previewVisitorConversion({
    visitor: { ...visitor, visitDate: '2026-11-01', validUntilDate: '2026-11-14' },
    newPlan: plan30,
    conversionDateIso: '2026-12-01',
    members: SAMPLE_MEMBERS,
  });
  assert.equal(expiredPreview.isPassExpired, true);
  assert.equal(expiredPreview.remainingCalendarDays, 0);
  assert.equal(expiredPreview.newPlanStartDate, '2026-12-01');
  assert.equal(expiredPreview.finalExpiryDate, '2026-12-30');

  // Visit-count pass preserves remaining visits
  const visitPreview = previewVisitorConversion({
    visitor: {
      ...visitor,
      passType: 'visit_count',
      passPlan: 'visit_5',
      totalVisits: 5,
      usedVisits: 2,
    },
    newPlan: plan30,
    conversionDateIso: '2026-12-01',
    members: SAMPLE_MEMBERS,
  });
  assert.equal(visitPreview.passType, 'visit_count');
  assert.equal(visitPreview.remainingVisits, 3);
});

/* ================= MODULE 7 TESTS ================= */

test('Module 7: payment method role/user filtering and strictly Admin-only complimentary days', () => {
  const methods = getDefaultPaymentMethodConfigs();
  // Restrict Cash to Admin only
  const restricted = methods.map((m) =>
    m.code === 'cash' ? { ...m, allowedRoles: ['admin' as const], allowedUserIds: [] } : m
  );

  const receptionAllowed = getPermittedPaymentMethodsForUser(restricted, {
    id: 'usr-2',
    role: 'reception',
  });
  assert.equal(receptionAllowed.some((m) => m.code === 'cash'), false);
  assert.equal(receptionAllowed.some((m) => m.code === 'knet'), true);

  // If specifically granted by userId, reception user gets it
  const userGranted = restricted.map((m) =>
    m.code === 'cash' ? { ...m, allowedUserIds: ['usr-2'] } : m
  );
  assert.equal(
    getPermittedPaymentMethodsForUser(userGranted, { id: 'usr-2', role: 'reception' }).some(
      (m) => m.code === 'cash'
    ),
    true
  );

  // Referenced payment method check
  assert.equal(isPaymentMethodReferencedByReceipts(methods[0], []), false);

  // Complimentary days: ONLY admin allowed — Owner (master_key), Manager, Reception, Trainer rejected
  assert.equal(canGrantComplimentaryDays('admin'), true);
  assert.equal(canGrantComplimentaryDays('master_key'), false);
  assert.equal(canGrantComplimentaryDays('manager'), false);
  assert.equal(canGrantComplimentaryDays('reception'), false);
  assert.equal(canGrantComplimentaryDays('trainer'), false);

  const ownerAttempt = previewComplimentaryDays({
    actorRole: 'master_key',
    member: SAMPLE_MEMBERS[0],
    days: 5,
    reason: 'VIP courtesy',
  });
  assert.equal(ownerAttempt.ok, false);
  assert.equal(ownerAttempt.errorCode, 'FORBIDDEN_ROLE');

  const adminGrant = previewComplimentaryDays({
    actorRole: 'admin',
    member: SAMPLE_MEMBERS[0],
    days: 5,
    reason: 'Medical recovery',
  });
  assert.equal(adminGrant.ok, true);
  assert.equal(adminGrant.oldEndDate, '2028-01-07');
  assert.equal(adminGrant.newEndDate, '2028-01-12');
  assert.equal(adminGrant.revenueImpactKwd, 0);
});

/* ================= MODULE 8 TESTS ================= */

test('Module 8: stock-only inventory CSV export omits all prices and monetary totals', () => {
  const items: InventoryItem[] = [
    {
      id: 'i1',
      sku: '4001',
      nameEn: 'Gold Whey',
      nameAr: 'واي بروتين',
      category: 'Protein',
      purchasePriceKwd: 16.5,
      sellingPriceKwd: 24.5,
      stock: 18,
      lowStockThreshold: 6,
      batchNumber: 'B1',
      expiryDate: '2027-08-30',
    },
  ];
  const csv = buildStockOnlyInventoryCsv(items);
  assert.ok(csv.includes('Quantity On Hand'));
  assert.ok(!csv.toLowerCase().includes('price'));
  assert.ok(!csv.toLowerCase().includes('kwd'));
  assert.ok(!csv.includes('24.5'));
  assert.ok(!csv.includes('16.5'));
});

/* ================= MODULE 9 TESTS ================= */

test('Module 9: activity logs RBAC, sanitization & filtering', () => {
  assert.equal(canAccessActivityLogs('master_key'), true);
  assert.equal(canAccessActivityLogs('admin'), true);
  assert.equal(canAccessActivityLogs('manager'), false);
  assert.equal(canAccessActivityLogs('reception'), false);
  assert.equal(canAccessActivityLogs('trainer'), false);

  const scrubbed = sanitizeActivityLogText(
    'CivilID 293041500812 password=MySecret123 token=abc123 data:image/png;base64,AAAA=='
  );
  assert.ok(scrubbed);
  assert.ok(!scrubbed.includes('293041500812'));
  assert.ok(scrubbed.includes('293*******12'));
  assert.ok(!scrubbed.includes('MySecret123'));
  assert.ok(!scrubbed.includes('AAAA=='));

  const logs: StaffActivityLog[] = [
    {
      id: 'l1',
      timestamp: '2026-11-30T10:00:00Z',
      kuwaitDate: '2026-11-30',
      actorUserId: 'usr-2',
      actorUsername: 'reception@ragnos.kw',
      actorNameEn: 'Jasem Al-Kandari',
      actorNameAr: 'جاسم الكندري',
      actorRole: 'reception',
      module: 'lockers',
      action: 'LOCKER_ASSIGNED',
      targetType: 'locker',
      targetId: 'loc-1',
      targetLabel: 'M-001',
      result: 'success',
    },
  ];
  assert.equal(filterStaffActivityLogs(logs, { fromDate: '2026-11-30', toDate: '2026-11-30' }).length, 1);
  assert.equal(filterStaffActivityLogs(logs, { fromDate: '2026-11-29', toDate: '2026-11-29' }).length, 0);
});

/* ================= MODULE 10 TESTS ================= */

test('Module 10: gate sync eligibility and monotonic version guard against out-of-order retries', () => {
  const today = '2026-11-30';
  assert.equal(evaluateMemberGateEligibility(SAMPLE_MEMBERS[0], today).eligibleForAccess, true);
  assert.equal(evaluateMemberGateEligibility(SAMPLE_MEMBERS[2], today).reasonCode, 'MEMBERSHIP_EXPIRED');
  assert.equal(evaluateMemberGateEligibility(SAMPLE_MEMBERS[3], today).reasonCode, 'MEMBERSHIP_FROZEN');

  const noPin = { ...SAMPLE_MEMBERS[0], zktecoPin: '', memberCode: '' };
  assert.equal(evaluateMemberGateEligibility(noPin, today).reasonCode, 'MISSING_PERSON_MAPPING');

  // Newer renewal has syncVersion = 3
  const newerMember: Member = {
    ...SAMPLE_MEMBERS[0],
    endDate: '2028-06-01',
    gateSyncVersion: 3,
    gateSyncStatus: 'synced',
  };

  // Out-of-order retry with syncVersion = 2 MUST NOT overwrite newer state
  const staleRes = applyMonotonicGateSyncResult(newerMember, {
    syncVersion: 2,
    status: 'failed',
    deviceDeliveryStatus: 'unknown',
    timestamp: '2026-11-30T12:00:00Z',
    error: 'Timeout',
    historyEntry: {
      id: 'gsh-stale',
      memberId: newerMember.id,
      memberCode: newerMember.memberCode,
      syncVersion: 2,
      initiatedByName: 'Admin',
      initiatedByRole: 'admin',
      action: 'grant_validity',
      validityStartDate: newerMember.startDate,
      validityEndDate: '2028-01-07',
      memberStatusAtSync: 'active',
      status: 'failed',
      deviceDeliveryStatus: 'unknown',
      connectorMode: 'offline',
      timestamp: '2026-11-30T12:00:00Z',
      message: 'Stale failure',
    },
  });
  assert.equal(staleRes.applied, false);
  assert.equal(staleRes.member.gateSyncStatus, 'synced');
  assert.equal(staleRes.member.gateSyncVersion, 3);
});
