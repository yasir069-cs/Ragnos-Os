import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCalendarMonthsInclusive,
  aggregateReceiptTransparency,
  amountToWordsAr,
  amountToWordsEn,
  calculateAgeFromDob,
  calculatePlanPeriod,
  calculateReceiptTotals,
  computeAnnualRevenueBreakdown,
  computeMembershipDatesFromPlan,
  computeQuarterlyRevenueBreakdown,
  computeVisitorValidUntil,
  DAILY_VISITOR_PLANS,
  evaluateAttendanceCheckIn,
  extractKuwaitLocalDigits,
  formatCsvCell,
  formatKwd,
  formatPaymentBreakdownText,
  summarizeKnetCards,
  generateBulkLockers,
  getKuwaitDateFromTimestamp,
  getKuwaitTimeFromTimestamp,
  getKuwaitTodayIso,
  getMsUntilKuwaitMidnight,
  getNextNumericCode,
  inferPaymentMethodFromBreakdown,
  isTimestampInKuwaitDay,
  isValidCivilId,
  isValidKuwaitPhone,
  isValidRequiredCivilId,
  maskCivilId,
  maskCivilIdWithPermission,
  normalizeCivilIdInput,
  normalizeKuwaitPhone,
  previewMembershipUpgrade,
  searchMembersByQuery,
  shiftIsoDate,
  validateManualDiscount,
  validatePaymentBreakdown,
} from './gymCalculations';
import type { AttendanceRecord, Member, MembershipPlan, Receipt } from '../types/ragnos';

test('formatKwd enforces 3 decimal places for Kuwaiti Dinars', () => {
  assert.equal(formatKwd(25, 'en'), 'KD 25.000');
  assert.equal(formatKwd(25.5, 'en'), 'KD 25.500');
  assert.equal(formatKwd(180.125, 'ar'), '180.125 د.ك');
});

test('Kuwait phone enforces +965 and strictly 8 digits, and Civil ID enforces 12 digits', () => {
  assert.equal(isValidKuwaitPhone('99123456'), true);
  assert.equal(isValidKuwaitPhone('+965 55443322'), true);
  assert.equal(isValidKuwaitPhone('96501234'), true);
  assert.equal(extractKuwaitLocalDigits('+965 6555 613499'), '65556134');
  assert.equal(extractKuwaitLocalDigits('96501234'), '96501234');
  assert.equal(isValidKuwaitPhone('12345'), false);
  assert.equal(normalizeKuwaitPhone('99123456'), '+965 99123456');

  assert.equal(normalizeCivilIdInput('2940-5120-0812-999'), '294051200812');
  assert.equal(isValidCivilId(''), true);
  assert.equal(isValidCivilId('294051200812'), true);
  assert.equal(isValidCivilId('29405'), false);
});

test('calculateAgeFromDob and searchMembersByQuery work accurately', () => {
  assert.equal(calculateAgeFromDob('1989-06-12', '2026-11-17'), 37);
  assert.equal(calculateAgeFromDob('1996-11-22', '2026-11-17'), 29);
  assert.equal(calculateAgeFromDob(''), null);

  const sample: Member[] = [
    {
      id: 'm1',
      memberCode: 'RGN-1001',
      fullNameEn: 'Fahad Al-Mutairi',
      fullNameAr: 'فهد المطيري',
      phone: '+965 9912 3456',
      civilId: '293041500812',
      address: 'Salmiya',
      nationality: 'Kuwaiti',
      gender: 'men',
      emergencyContact: '+965 9900 1212',
      planId: 'plan-1',
      startDate: '2026-01-01',
      endDate: '2027-01-01',
      status: 'active',
      freezeDaysUsed: 0,
      createdAt: '2026-01-01',
    },
  ];
  assert.equal(searchMembersByQuery(sample, '99123456').length, 1);
  assert.equal(searchMembersByQuery(sample, '293041500812').length, 1);
  assert.equal(searchMembersByQuery(sample, 'فهد').length, 1);
  assert.equal(searchMembersByQuery(sample, 'unknown').length, 0);
});

test('maskCivilId respects simulated role permissions', () => {
  assert.equal(maskCivilId('294051200812', 'master_key'), '294051200812');
  assert.equal(maskCivilId('294051200812', 'admin'), '294051200812');
  assert.equal(maskCivilId('294051200812', 'manager'), '294•••••0812');
  assert.equal(maskCivilId('294051200812', 'reception'), '294•••••0812');
  assert.equal(maskCivilId('294051200812', 'trainer'), '••••••••••••');

  assert.equal(maskCivilIdWithPermission('294051200812', 'master_key', true), '294051200812');
  assert.equal(maskCivilIdWithPermission('294051200812', 'manager', false), '294•••••0812');
  assert.equal(maskCivilIdWithPermission('294051200812', 'reception', true), '294051200812');
  assert.equal(maskCivilIdWithPermission('294051200812', 'reception', false), '294•••••0812');
  assert.equal(maskCivilIdWithPermission('294051200812', 'trainer', false), '••••••••••••');
});

test('calculateReceiptTotals computes full-settlement KWD totals and discount limits', () => {
  const res = calculateReceiptTotals({
    items: [
      {
        id: '1',
        category: 'membership',
        descriptionEn: 'Quarterly Plan',
        descriptionAr: 'اشتراك ربع سنوي',
        quantity: 1,
        unitPriceKwd: 65,
      },
      {
        id: '2',
        category: 'locker',
        descriptionEn: 'Locker Rental',
        descriptionAr: 'تأجير خزانة',
        quantity: 1,
        unitPriceKwd: 5.5,
      },
    ],
    discountKwd: 5.5,
    taxRatePercent: 0,
    lockerDepositKwd: 10,
    maxDiscountPercent: 15,
  });

  assert.equal(res.subtotalKwd, 70.5);
  assert.equal(res.grandTotalKwd, 75);
  assert.equal(res.paidAmountKwd, 75);
  assert.equal(res.status, 'PAID');
  assert.equal(res.exceedsDiscountLimit, false);
});

test('evaluateAttendanceCheckIn prevents duplicates, expired, and frozen members', () => {
  const baseMember: Member = {
    id: 'm1',
    memberCode: 'RGN-1001',
    fullNameEn: 'Fahad Al-Mutairi',
    fullNameAr: 'فهد المطيري',
    phone: '+965 99112233',
    address: 'Salmiya, Block 4',
    nationality: 'Kuwaiti',
    gender: 'men',
    emergencyContact: '+965 99001122',
    planId: 'plan-monthly',
    startDate: '2026-11-01',
    endDate: '2026-12-01',
    status: 'active',
    freezeDaysUsed: 0,
    createdAt: '2026-11-01',
  };

  assert.equal(evaluateAttendanceCheckIn(baseMember, '2026-11-17', []).allowed, true);

  const existing: AttendanceRecord[] = [
    {
      id: 'a1',
      memberId: 'm1',
      memberCode: 'RGN-1001',
      memberNameEn: 'Fahad Al-Mutairi',
      memberNameAr: 'فهد المطيري',
      gender: 'men',
      date: '2026-11-17',
      checkInTime: '09:15',
      verifiedBy: 'Reception',
    },
  ];
  assert.equal(
    evaluateAttendanceCheckIn(baseMember, '2026-11-17', existing).reasonCode,
    'DUPLICATE_TODAY'
  );
  assert.equal(
    evaluateAttendanceCheckIn({ ...baseMember, status: 'frozen' }, '2026-11-17', []).reasonCode,
    'FROZEN'
  );
  assert.equal(
    evaluateAttendanceCheckIn({ ...baseMember, status: 'expired' }, '2026-11-17', []).reasonCode,
    'EXPIRED'
  );
  assert.equal(
    evaluateAttendanceCheckIn({ ...baseMember, status: 'cancelled' }, '2026-11-17', []).reasonCode,
    'CANCELLED'
  );
  assert.equal(
    evaluateAttendanceCheckIn(baseMember, '2026-11-17', [
      { ...existing[0], status: 'cancelled' },
    ]).allowed,
    true
  );
});

test('amountToWords converts KWD Dinars and Fils in English and Arabic', () => {
  assert.equal(amountToWordsEn(25.5), 'Twenty Five Kuwaiti Dinars and Five Hundred Fils Only');
  assert.equal(amountToWordsEn(180), 'One Hundred Eighty Kuwaiti Dinars Only');
  assert.ok(amountToWordsAr(25.5).includes('خمسمائة فلس'));
  assert.ok(amountToWordsAr(180).includes('مائة وثمانون'));
});

test('computeQuarterlyRevenueBreakdown and computeAnnualRevenueBreakdown aggregate settled receipts accurately', () => {
  const sampleReceipts: Array<Pick<Receipt, 'createdAt' | 'paidAmountKwd' | 'status'>> = [
    { createdAt: '2026-02-10T10:00:00Z', paidAmountKwd: 50, status: 'PAID' },
    { createdAt: '2026-05-12T10:00:00Z', paidAmountKwd: 75, status: 'PAID' },
    { createdAt: '2026-11-17T09:10:00Z', paidAmountKwd: 80, status: 'PAID' },
    { createdAt: '2026-11-18T11:00:00Z', paidAmountKwd: 120, status: 'CANCELLED' },
  ];

  const q = computeQuarterlyRevenueBreakdown(sampleReceipts, '2026');
  assert.equal(q.totalKwd, 205);
  assert.equal(q.totalReceipts, 3);
  assert.equal(q.rows.length, 4);
  assert.equal(q.rows[0].totalKwd, 50);
  assert.equal(q.rows[1].totalKwd, 75);
  assert.equal(q.rows[2].totalKwd, 0);
  assert.equal(q.rows[3].totalKwd, 80);

  const a = computeAnnualRevenueBreakdown(sampleReceipts, '2026');
  assert.equal(a.totalKwd, 205);
  assert.equal(a.rows.length, 12);
  assert.equal(a.rows[1].totalKwd, 50);
  assert.equal(a.rows[4].totalKwd, 75);
  assert.equal(a.rows[10].totalKwd, 80);
});

test('isValidRequiredCivilId rejects empty/partial values and accepts 12 digits', () => {
  assert.equal(isValidRequiredCivilId(''), false);
  assert.equal(isValidRequiredCivilId(undefined), false);
  assert.equal(isValidRequiredCivilId('29405120081'), false);
  assert.equal(isValidRequiredCivilId('294051200812'), true);
});

test('getNextNumericCode generates sequential numeric IDs for members, receipts, visitors, tickets, and SKUs', () => {
  assert.equal(getNextNumericCode([], 1001), '1001');
  assert.equal(getNextNumericCode(['1001', '1002', '1008'], 1001), '1009');
  assert.equal(getNextNumericCode(['10001', '10002'], 10001), '10003');
  assert.equal(getNextNumericCode(['2001', 'DAY-201'], 2001), '2002');
  assert.equal(getNextNumericCode(['3001', '3004'], 3001), '3005');
  assert.equal(getNextNumericCode(['4001', '4005'], 4001), '4006');
});

test('DAILY_VISITOR_PLANS and computeVisitorValidUntil calculate 5/15/25 KWD plans and validity accurately', () => {
  assert.equal(DAILY_VISITOR_PLANS['1_day'].feeKwd, 5);
  assert.equal(DAILY_VISITOR_PLANS['1_week'].feeKwd, 15);
  assert.equal(DAILY_VISITOR_PLANS['2_weeks'].feeKwd, 25);

  assert.equal(computeVisitorValidUntil('2026-11-17', '1_day'), '2026-11-17');
  assert.equal(computeVisitorValidUntil('2026-11-17', '1_week'), '2026-11-23');
  assert.equal(computeVisitorValidUntil('2026-11-17', '2_weeks'), '2026-11-30');
});

test('split payment breakdown reconciles 40 KWD (30 KNET + 10 Cash) accurately', () => {
  const split = { knetKwd: 30, cashKwd: 10, cardKwd: 0, bankTransferKwd: 0 };
  const valid = validatePaymentBreakdown(40, split);
  assert.equal(valid.valid, true);
  assert.equal(valid.allocatedKwd, 40);
  assert.equal(valid.remainingKwd, 0);
  assert.equal(inferPaymentMethodFromBreakdown(split), 'split');

  const short = validatePaymentBreakdown(40, {
    knetKwd: 30,
    cashKwd: 5,
    cardKwd: 0,
    bankTransferKwd: 0,
  });
  assert.equal(short.valid, false);
  assert.equal(short.remainingKwd, 5);

  const shortByOneFil = validatePaymentBreakdown(40, { ...split, cashKwd: 9.999 });
  assert.equal(shortByOneFil.valid, false);
  assert.equal(shortByOneFil.remainingKwd, 0.001);
  const overByOneFil = validatePaymentBreakdown(40, { ...split, cashKwd: 10.001 });
  assert.equal(overByOneFil.valid, false);
  assert.equal(overByOneFil.remainingKwd, -0.001);

  const label = formatPaymentBreakdownText(
    {
      grandTotalKwd: 40,
      paidAmountKwd: 40,
      paymentMethod: 'split',
      paymentBreakdown: split,
    },
    'en'
  );
  assert.equal(label, 'KNET: KD 30.000 + Cash: KD 10.000');
});

test('Kuwait 12:00 AM daily cycle resolves today, yesterday, midnight countdown, and day transactions cleanly', () => {
  // 2026-11-19T21:05:00Z === 2026-11-20 00:05 Asia/Kuwait (just after 12:00 AM!)
  const afterMidnight = new Date('2026-11-19T21:05:00.000Z');
  const today = getKuwaitTodayIso(afterMidnight);
  assert.equal(today, '2026-11-20');
  assert.equal(shiftIsoDate(today, -1), '2026-11-19');
  assert.equal(getKuwaitDateFromTimestamp('2026-11-19T21:05:00.000Z'), '2026-11-20');
  assert.equal(getKuwaitTimeFromTimestamp('2026-11-19T21:05:00.000Z'), '00:05');
  assert.equal(isTimestampInKuwaitDay('2026-11-19T21:05:00.000Z', '2026-11-20'), true);
  assert.equal(isTimestampInKuwaitDay('2026-11-19T20:59:00.000Z', '2026-11-20'), false);
  const msLeft = getMsUntilKuwaitMidnight(afterMidnight);
  assert.ok(msLeft > 23 * 3600 * 1000 && msLeft <= 24 * 3600 * 1000 + 100);
});

test('computeMembershipDatesFromPlan sets startDate to today and endDate to today + plan durationDays', () => {
  assert.deepEqual(computeMembershipDatesFromPlan('2026-11-20', 30), {
    startDate: '2026-11-20',
    endDate: '2026-12-20',
  });
  assert.deepEqual(computeMembershipDatesFromPlan('2026-11-20', 90), {
    startDate: '2026-11-20',
    endDate: '2027-02-18',
  });
  assert.deepEqual(computeMembershipDatesFromPlan('2026-11-20', 365), {
    startDate: '2026-11-20',
    endDate: '2027-11-20',
  });
});

test('generateBulkLockers generates custom 100/200 locker batches, skips duplicates, and enforces 1,000 limit', () => {
  const res = generateBulkLockers({
    prefix: 'B-',
    startIndex: 101,
    endIndex: 300,
    padLength: 0,
    gender: 'men',
    monthlyFeeKwd: 5,
    depositKwd: 10,
    existingNumbers: ['B-101', 'B-150'],
  });
  assert.equal(res.error, undefined);
  assert.equal(res.skippedExisting.length, 2);
  assert.equal(res.lockers.length, 198);
  assert.equal(res.lockers[0].lockerNumber, 'B-102');
  assert.equal(res.lockers[res.lockers.length - 1].lockerNumber, 'B-300');

  const padded = generateBulkLockers({
    prefix: 'W-',
    startIndex: 1,
    endIndex: 5,
    padLength: 3,
    gender: 'women',
    monthlyFeeKwd: 6,
    depositKwd: 10,
  });
  assert.deepEqual(
    padded.lockers.map((l) => l.lockerNumber),
    ['W-001', 'W-002', 'W-003', 'W-004', 'W-005']
  );

  const tooMany = generateBulkLockers({
    prefix: 'X-',
    startIndex: 1,
    endIndex: 1001,
    gender: 'men',
    monthlyFeeKwd: 5,
    depositKwd: 10,
  });
  assert.equal(tooMany.error, 'MAX_BATCH_EXCEEDED');
  assert.equal(tooMany.lockers.length, 0);

  const badRange = generateBulkLockers({
    prefix: 'X-',
    startIndex: 50,
    endIndex: 10,
    gender: 'men',
    monthlyFeeKwd: 5,
    depositKwd: 10,
  });
  assert.equal(badRange.error, 'INVALID_RANGE');
});

test('aggregateReceiptTransparency & period breakdowns compute 4 payment channels and 6 revenue sources', () => {
  const sampleReceipts: Receipt[] = [
    {
      id: 'r1',
      receiptNumber: '10001',
      createdAt: '2026-02-10T10:00:00Z',
      memberId: 'm1',
      memberNameEn: 'Member 1',
      memberNameAr: 'عضو ١',
      memberCode: '1001',
      memberPhone: '+965 99112233',
      memberGender: 'men',
      items: [
        {
          id: 'i1',
          category: 'membership',
          descriptionEn: 'Monthly Plan',
          descriptionAr: 'اشتراك شهري',
          quantity: 1,
          unitPriceKwd: 40,
        },
      ],
      subtotalKwd: 40,
      discountKwd: 0,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: 40,
      paidAmountKwd: 40,
      paymentMethod: 'split',
      paymentBreakdown: { knetKwd: 30, cashKwd: 10, cardKwd: 0, bankTransferKwd: 0 },
      status: 'PAID',
      format: 'A4',
      createdByRole: 'reception',
      createdByName: 'Jasem',
      gymSnapshot: {} as Receipt['gymSnapshot'],
    },
    {
      id: 'r2',
      receiptNumber: '10002',
      createdAt: '2026-05-12T10:00:00Z',
      memberId: 'm2',
      memberNameEn: 'Member 2',
      memberNameAr: 'عضو ٢',
      memberCode: '1002',
      memberPhone: '+965 99112244',
      memberGender: 'men',
      items: [
        {
          id: 'i2',
          category: 'pt',
          descriptionEn: '10 PT Sessions',
          descriptionAr: '١٠ حصص تدريب شخصي',
          quantity: 1,
          unitPriceKwd: 80,
        },
      ],
      subtotalKwd: 80,
      discountKwd: 0,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: 80,
      paidAmountKwd: 80,
      paymentMethod: 'card',
      paymentBreakdown: { knetKwd: 0, cashKwd: 0, cardKwd: 80, bankTransferKwd: 0 },
      status: 'PAID',
      format: 'A4',
      createdByRole: 'admin',
      createdByName: 'Khalid',
      gymSnapshot: {} as Receipt['gymSnapshot'],
    },
    {
      id: 'r3',
      receiptNumber: '10003',
      createdAt: '2026-11-17T09:10:00Z',
      memberId: 'm3',
      memberNameEn: 'Member 3',
      memberNameAr: 'عضو ٣',
      memberCode: '1003',
      memberPhone: '+965 99112255',
      memberGender: 'women',
      items: [
        {
          id: 'i3',
          category: 'locker',
          descriptionEn: 'Locker Rental',
          descriptionAr: 'تأجير خزانة',
          quantity: 1,
          unitPriceKwd: 5,
        },
        {
          id: 'i4',
          category: 'protein',
          descriptionEn: 'Whey Isolate',
          descriptionAr: 'بروتين',
          quantity: 1,
          unitPriceKwd: 22,
          inventoryItemId: 'inv-1',
        },
      ],
      subtotalKwd: 27,
      discountKwd: 0,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 10,
      grandTotalKwd: 37,
      paidAmountKwd: 37,
      paymentMethod: 'bank_transfer',
      paymentBreakdown: { knetKwd: 0, cashKwd: 0, cardKwd: 0, bankTransferKwd: 37 },
      status: 'PAID',
      format: 'A4',
      createdByRole: 'reception',
      createdByName: 'Jasem',
      gymSnapshot: {} as Receipt['gymSnapshot'],
    },
    {
      id: 'r4',
      receiptNumber: '10004',
      createdAt: '2026-11-18T11:00:00Z',
      memberId: '',
      visitorId: 'vis-1',
      memberNameEn: 'Visitor Pass',
      memberNameAr: 'زائر',
      memberCode: '2001',
      memberPhone: '+965 66001122',
      memberGender: 'men',
      items: [
        {
          id: 'i5',
          category: 'admission_fee',
          descriptionEn: '1 Day Pass',
          descriptionAr: 'تذكرة يوم',
          quantity: 1,
          unitPriceKwd: 5,
        },
      ],
      subtotalKwd: 5,
      discountKwd: 0,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: 5,
      paidAmountKwd: 5,
      paymentMethod: 'cash',
      paymentBreakdown: { knetKwd: 0, cashKwd: 5, cardKwd: 0, bankTransferKwd: 0 },
      status: 'PAID',
      format: '80mm',
      createdByRole: 'reception',
      createdByName: 'Jasem',
      gymSnapshot: {} as Receipt['gymSnapshot'],
    },
    {
      id: 'r5-cancelled',
      receiptNumber: '10005',
      createdAt: '2026-11-18T12:00:00Z',
      memberId: 'm1',
      memberNameEn: 'Cancelled',
      memberNameAr: 'ملغي',
      memberCode: '1001',
      memberPhone: '+965 99112233',
      memberGender: 'men',
      items: [
        {
          id: 'i6',
          category: 'other',
          descriptionEn: 'Other',
          descriptionAr: 'أخرى',
          quantity: 1,
          unitPriceKwd: 99,
        },
      ],
      subtotalKwd: 99,
      discountKwd: 0,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: 99,
      paidAmountKwd: 99,
      paymentMethod: 'cash',
      status: 'CANCELLED',
      format: 'A4',
      createdByRole: 'admin',
      createdByName: 'Khalid',
      gymSnapshot: {} as Receipt['gymSnapshot'],
    },
  ];

  const summary = aggregateReceiptTransparency(sampleReceipts);
  assert.equal(summary.receiptCount, 4);
  assert.equal(summary.channels.knetKwd, 30);
  assert.equal(summary.channels.cashKwd, 15);
  assert.equal(summary.channels.cardKwd, 80);
  assert.equal(summary.channels.bankTransferKwd, 37);
  assert.equal(summary.channels.totalKwd, 162);
  assert.equal(summary.sources.membershipKwd, 40);
  assert.equal(summary.sources.ptKwd, 80);
  assert.equal(summary.sources.lockerKwd, 15);
  assert.equal(summary.sources.inventoryKwd, 22);
  assert.equal(summary.sources.visitorKwd, 5);
  assert.equal(summary.sources.otherKwd, 0);

  const q = computeQuarterlyRevenueBreakdown(sampleReceipts, '2026');
  assert.equal(q.rows[0].knetKwd, 30);
  assert.equal(q.rows[0].cashKwd, 10);
  assert.equal(q.rows[1].cardKwd, 80);
  assert.equal(q.rows[3].bankTransferKwd, 37);
  assert.equal(q.rows[3].cashKwd, 5);

  const a = computeAnnualRevenueBreakdown(sampleReceipts, '2026');
  assert.equal(a.rows[1].knetKwd, 30);
  assert.equal(a.rows[4].cardKwd, 80);
  assert.equal(a.rows[10].bankTransferKwd, 37);
});

test('formatCsvCell neutralizes CSV spreadsheet formula injection payloads', () => {
  assert.equal(formatCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(formatCsvCell('+96599112233'), "'+96599112233");
  assert.equal(formatCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(formatCsvCell('-1+1'), "'-1+1");
  assert.equal(formatCsvCell('Normal Text'), 'Normal Text');
});

test('addCalendarMonthsInclusive and calculatePlanPeriod handle exact months, clamping, and day offers once', () => {
  // Dec 1 + 1 calendar month => Dec 31
  assert.equal(addCalendarMonthsInclusive('2026-12-01', 1), '2026-12-31');
  // Jan 1 + 3 calendar months => Mar 31
  assert.equal(addCalendarMonthsInclusive('2027-01-01', 3), '2027-03-31');
  // Jan 31 + 1 calendar month clamps cleanly to Feb 28 (non-leap year 2027)
  assert.equal(addCalendarMonthsInclusive('2027-01-31', 1), '2027-02-28');

  const offer37Days: MembershipPlan = {
    id: 'plan-37',
    nameEn: '30 + 7 Free Offer',
    nameAr: 'عرض ٣٠ + ٧ مجاناً',
    durationDays: 37,
    durationUnit: 'days',
    bonusDays: 7,
    priceKwd: 45,
    freezeDaysAllowed: 7,
    featuresEn: [],
    featuresAr: [],
    genderEligibility: 'both',
    isActive: true,
  };
  const period37 = calculatePlanPeriod('2026-12-01', offer37Days);
  assert.equal(period37.endDate, '2027-01-07');
});

test('previewMembershipUpgrade preserves purchased time on active memberships, restarts expired, and blocks frozen/cancelled', () => {
  const oneMonthPlan: MembershipPlan = {
    id: 'plan-1m',
    nameEn: '1 Calendar Month',
    nameAr: 'شهر ميلادي',
    durationDays: 30,
    durationUnit: 'months',
    durationMonths: 1,
    bonusDays: 0,
    priceKwd: 40,
    freezeDaysAllowed: 0,
    featuresEn: [],
    featuresAr: [],
    genderEligibility: 'both',
    isActive: true,
  };
  const threeMonthPlan: MembershipPlan = {
    id: 'plan-3m',
    nameEn: '3 Calendar Months',
    nameAr: '٣ أشهر ميلادية',
    durationDays: 90,
    durationUnit: 'months',
    durationMonths: 3,
    bonusDays: 7,
    priceKwd: 110,
    freezeDaysAllowed: 14,
    featuresEn: [],
    featuresAr: [],
    genderEligibility: 'both',
    isActive: true,
  };

  // Acceptance example: Dec 1 - Dec 31, upgraded on Dec 2 -> Jan 1 to Mar 31, profile Dec 1 to Mar 31
  const activeMember: Member = {
    id: 'm-acc',
    memberCode: '1099',
    fullNameEn: 'Naser Al-Sabah',
    fullNameAr: 'ناصر الصباح',
    phone: '+965 99123456',
    address: 'Salmiya',
    nationality: 'Kuwaiti',
    gender: 'men',
    emergencyContact: '+965 99000001',
    planId: 'plan-1m',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    status: 'active',
    freezeDaysUsed: 0,
    createdAt: '2026-12-01',
  };

  const activePreview = previewMembershipUpgrade({
    member: activeMember,
    currentPlan: oneMonthPlan,
    newPlan: threeMonthPlan,
    todayIso: '2026-12-02',
    discountKwd: 0,
    maxDiscountPercent: 15,
  });

  assert.equal(activePreview.allowed, true);
  assert.equal(activePreview.mode, 'active_extension');
  assert.equal(activePreview.upgradeStartDate, '2027-01-01');
  assert.equal(activePreview.upgradeEndDate, '2027-03-31');
  assert.equal(activePreview.profileStartDate, '2026-12-01');
  assert.equal(activePreview.profileEndDate, '2027-03-31');
  assert.equal(activePreview.bonusDaysIncluded, 7);
  assert.equal(activePreview.grossPriceKwd, 110);
  assert.equal(activePreview.finalPayableKwd, 110);

  // Day-based 37 total days (incl. 7 free) adds exactly 37 days once on top of current endDate
  const offer37Days: MembershipPlan = {
    id: 'plan-37d',
    nameEn: '37 Days Offer',
    nameAr: 'عرض ٣٧ يوم',
    durationDays: 37,
    durationUnit: 'days',
    bonusDays: 7,
    priceKwd: 45,
    freezeDaysAllowed: 7,
    featuresEn: [],
    featuresAr: [],
    genderEligibility: 'both',
    isActive: true,
  };
  const dayPreview = previewMembershipUpgrade({
    member: activeMember,
    currentPlan: oneMonthPlan,
    newPlan: offer37Days,
    todayIso: '2026-12-02',
  });
  assert.equal(dayPreview.upgradeStartDate, '2027-01-01');
  assert.equal(dayPreview.upgradeEndDate, '2027-02-06'); // Dec 31 + 37 days

  // Expired membership uses proposedStartDate
  const expiredPreview = previewMembershipUpgrade({
    member: { ...activeMember, status: 'expired', startDate: '2026-09-01', endDate: '2026-09-30' },
    currentPlan: oneMonthPlan,
    newPlan: threeMonthPlan,
    todayIso: '2026-12-02',
    proposedStartDate: '2026-12-05',
  });
  assert.equal(expiredPreview.allowed, true);
  assert.equal(expiredPreview.mode, 'expired_restart');
  assert.equal(expiredPreview.upgradeStartDate, '2026-12-05');
  assert.equal(expiredPreview.profileStartDate, '2026-12-05');
  assert.equal(expiredPreview.upgradeEndDate, '2027-03-04');

  // Frozen & cancelled members cannot silently reactivate
  const frozenPreview = previewMembershipUpgrade({
    member: { ...activeMember, status: 'frozen' },
    currentPlan: oneMonthPlan,
    newPlan: threeMonthPlan,
    todayIso: '2026-12-02',
  });
  assert.equal(frozenPreview.allowed, false);
  assert.equal(frozenPreview.blockReason, 'MEMBER_FROZEN');

  const cancelledPreview = previewMembershipUpgrade({
    member: { ...activeMember, status: 'cancelled' },
    currentPlan: oneMonthPlan,
    newPlan: threeMonthPlan,
    todayIso: '2026-12-02',
  });
  assert.equal(cancelledPreview.allowed, false);
  assert.equal(cancelledPreview.blockReason, 'MEMBER_CANCELLED');
});

test('validateManualDiscount and aggregateReceiptTransparency reconcile gross - discount = net across sources incl. Academy', () => {
  assert.equal(
    validateManualDiscount({ grossKwd: 40, discountKwd: -1, maxDiscountPercent: 15 }).errorCode,
    'NEGATIVE_DISCOUNT'
  );
  assert.equal(
    validateManualDiscount({ grossKwd: 40, discountKwd: 45, maxDiscountPercent: 15 }).errorCode,
    'EXCEEDS_GROSS'
  );
  assert.equal(
    validateManualDiscount({ grossKwd: 40, discountKwd: 10, maxDiscountPercent: 15 }).errorCode,
    'EXCEEDS_MAX_PERCENT'
  );
  const okDisc = validateManualDiscount({
    grossKwd: 40,
    discountKwd: 5,
    maxDiscountPercent: 15,
  });
  assert.equal(okDisc.ok, true);
  assert.equal(okDisc.cleanDiscountKwd, 5);
  assert.equal(okDisc.discountPercent, 12.5);

  // Reports -> Sources of Income: KD 40.000 membership with KD 5.000 discount = KD 35.000 net + Academy KD 60.000
  const receipts: Receipt[] = [
    {
      id: 'rec-m-disc',
      receiptNumber: '10010',
      createdAt: '2026-12-02T10:00:00+03:00',
      memberId: 'm1',
      purpose: 'membership',
      memberNameEn: 'Member One',
      memberNameAr: 'عضو واحد',
      memberCode: '1001',
      memberPhone: '+965 99112233',
      memberGender: 'men',
      items: [
        {
          id: 'item-1',
          category: 'membership',
          descriptionEn: 'Monthly Membership',
          descriptionAr: 'اشتراك شهري',
          quantity: 1,
          unitPriceKwd: 40,
        },
      ],
      subtotalKwd: 40,
      discountKwd: 5,
      discountReason: 'Corporate VIP',
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: 35,
      paidAmountKwd: 35,
      paymentMethod: 'knet',
      paymentBreakdown: { knetKwd: 35, cashKwd: 0, cardKwd: 0, bankTransferKwd: 0 },
      status: 'PAID',
      format: 'A4',
      createdByRole: 'reception',
      createdByName: 'Jasem',
      gymSnapshot: {} as Receipt['gymSnapshot'],
    },
    {
      id: 'rec-acad',
      receiptNumber: '10011',
      createdAt: '2026-12-02T11:00:00+03:00',
      memberId: 'm2',
      purpose: 'academy_program',
      memberNameEn: 'Member Two',
      memberNameAr: 'عضو اثنان',
      memberCode: '1002',
      memberPhone: '+965 99112244',
      memberGender: 'men',
      items: [
        {
          id: 'item-2',
          category: 'academy',
          descriptionEn: 'Swimming Academy',
          descriptionAr: 'أكاديمية السباحة',
          quantity: 1,
          unitPriceKwd: 60,
        },
      ],
      subtotalKwd: 60,
      discountKwd: 0,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: 60,
      paidAmountKwd: 60,
      paymentMethod: 'cash',
      paymentBreakdown: { knetKwd: 0, cashKwd: 60, cardKwd: 0, bankTransferKwd: 0 },
      status: 'PAID',
      format: 'A4',
      createdByRole: 'reception',
      createdByName: 'Jasem',
      gymSnapshot: {} as Receipt['gymSnapshot'],
    },
  ];

  const report = aggregateReceiptTransparency(receipts);
  const membershipDetail = report.sourceDetails.find((s) => s.key === 'membership');
  const academyDetail = report.sourceDetails.find((s) => s.key === 'academy');

  assert.equal(membershipDetail?.grossKwd, 40);
  assert.equal(membershipDetail?.discountKwd, 5);
  assert.equal(membershipDetail?.netKwd, 35);
  assert.equal(academyDetail?.grossKwd, 60);
  assert.equal(academyDetail?.netKwd, 60);
  assert.equal(report.sources.membershipKwd, 35);
  assert.equal(report.sources.academyKwd, 60);
  assert.equal(report.totalGrossKwd, 100);
  assert.equal(report.totalDiscountKwd, 5);
  assert.equal(report.totalNetKwd, 95);
  assert.equal(report.totalNetKwd, report.channels.totalKwd);
});


test('KNET report totals separate Visa and Mastercard, counting only the KNET split amount', () => {
  const visa = {
    createdAt: '2026-12-01T08:00:00Z', status: 'PAID' as const,
    paymentMethod: 'knet' as const, paymentMethodLabelEn: 'KNET', knetCardBrand: 'visa' as const,
    grandTotalKwd: 20, paidAmountKwd: 20,
  };
  const mastercard = {
    ...visa, grandTotalKwd: 40, paidAmountKwd: 40, paymentMethod: 'split' as const, knetCardBrand: 'mastercard' as const,
    paymentBreakdown: { knetKwd: 30, cashKwd: 10, cardKwd: 0, bankTransferKwd: 0 },
  };
  const legacy = { ...visa, grandTotalKwd: 5, paidAmountKwd: 5, knetCardBrand: undefined };
  const receipts = [visa, mastercard, legacy, { ...visa, status: 'CANCELLED' as const }];
  const expected = { mastercard: 30, visa: 20, unclassified: 5 };
  assert.deepEqual(summarizeKnetCards(receipts), expected);
  assert.deepEqual(computeQuarterlyRevenueBreakdown(receipts, '2026').rows[3].knetCards, expected);
  assert.deepEqual(computeAnnualRevenueBreakdown(receipts, '2026').rows[11].knetCards, expected);
  assert.equal(formatPaymentBreakdownText(visa), 'KNET (Visa): KD 20.000');
  assert.equal(formatPaymentBreakdownText(mastercard), 'KNET (Mastercard): KD 30.000 + Cash: KD 10.000');
  assert.equal(formatPaymentBreakdownText(legacy), 'KNET: KD 5.000');
});
