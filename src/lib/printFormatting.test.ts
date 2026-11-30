import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrintPageCss,
  computeActiveStaffIdDates,
  computeChartBreakdown,
  computeIdValidityDates,
  formatReceiptDateTimeParts,
  getCopyWatermarkMeta,
  isNumericOrCurrencyCell,
  resolveDocDirection,
  sanitizeStaffIdQrPayload,
  splitTermsLines,
} from './printFormatting';

test('buildPrintPageCss generates exact @page rules for every paper preset', () => {
  const a4p = buildPrintPageCss('a4-portrait');
  assert.match(a4p, /@page\s*\{\s*size:\s*A4 portrait;/);

  const a4l = buildPrintPageCss('a4-landscape');
  assert.match(a4l, /size:\s*A4 landscape;/);

  const thermal = buildPrintPageCss('thermal-80mm');
  assert.match(thermal, /size:\s*80mm 220mm;/);
  assert.match(thermal, /margin:\s*3mm 3mm;/);

  const cr80 = buildPrintPageCss('cr80-portrait');
  assert.match(cr80, /size:\s*54mm 86mm;/);
  assert.match(cr80, /margin:\s*0mm;/);
});

test('getCopyWatermarkMeta returns localized copy labels', () => {
  assert.equal(getCopyWatermarkMeta('original', 'en').badgeText, 'CUSTOMER ORIGINAL');
  assert.equal(getCopyWatermarkMeta('accounting', 'ar').badgeText, 'نسخة المحاسبة والإدارة');
  const bi = getCopyWatermarkMeta('duplicate', 'bilingual');
  assert.ok(bi.badgeText.includes('DUPLICATE COPY'));
  assert.ok(bi.badgeText.includes('نسخة مكررة'));
});

test('resolveDocDirection maps en/ar/bilingual accurately', () => {
  assert.equal(resolveDocDirection('en', 'ar'), 'ltr');
  assert.equal(resolveDocDirection('ar', 'en'), 'rtl');
  assert.equal(resolveDocDirection('bilingual', 'ar'), 'rtl');
  assert.equal(resolveDocDirection('bilingual', 'en'), 'ltr');
});

test('isNumericOrCurrencyCell detects numeric & KWD values without misclassifying dates or IDs', () => {
  assert.equal(isNumericOrCurrencyCell('50.000 KWD'), true);
  assert.equal(isNumericOrCurrencyCell('125.500 د.ك'), true);
  assert.equal(isNumericOrCurrencyCell('42'), true);
  assert.equal(isNumericOrCurrencyCell('KWD 95.000'), true);
  assert.equal(isNumericOrCurrencyCell('2026-11-18'), false);
  assert.equal(isNumericOrCurrencyCell('RGN-1004'), false);
  assert.equal(isNumericOrCurrencyCell('+96565556134'), false);
  assert.equal(isNumericOrCurrencyCell('Khaled Al-Mutairi'), false);
});

test('computeIdValidityDates adds 1 year and handles leap day safely', () => {
  assert.deepEqual(computeIdValidityDates('2025-03-10'), {
    issuedOn: '2025-03-10',
    validThru: '2026-03-10',
  });
  assert.deepEqual(computeIdValidityDates('2024-02-29'), {
    issuedOn: '2024-02-29',
    validThru: '2025-02-28',
  });
  assert.deepEqual(computeIdValidityDates(undefined, '2026-11-18'), {
    issuedOn: '2026-11-18',
    validThru: '2027-11-18',
  });
});

test('computeActiveStaffIdDates rolls historical hire dates forward past todayIso and honors overrides', () => {
  // Active staff hired on 2024-02-01 checked on 2026-11-22 must roll past 2025-02-01 and 2026-02-01 -> 2027-02-01
  assert.deepEqual(
    computeActiveStaffIdDates({ hireDate: '2024-02-01', todayIso: '2026-11-22' }),
    { issuedOn: '2024-02-01', validThru: '2027-02-01' }
  );

  // Explicit override takes priority
  assert.deepEqual(
    computeActiveStaffIdDates({
      hireDate: '2024-02-01',
      customValidThru: '2028-06-30',
      todayIso: '2026-11-22',
    }),
    { issuedOn: '2024-02-01', validThru: '2028-06-30' }
  );

  // Leap-day hire date rolls forward safely onto 2027-02-28
  assert.deepEqual(
    computeActiveStaffIdDates({ hireDate: '2024-02-29', todayIso: '2026-11-22' }),
    { issuedOn: '2024-02-29', validThru: '2027-02-28' }
  );
});

test('sanitizeStaffIdQrPayload never includes salary or Civil ID', () => {
  const staffWithSecrets = {
    staffCode: 'STF-102',
    fullNameEn: 'Tariq Al-Otaibi',
    role: 'Trainer' as const,
    shiftType: 'day' as const,
    nationality: 'Kuwaiti',
    emergencyContact: '+96566112233',
    salaryKwd: 650,
    civilId: '290010101234',
  };
  const payload = sanitizeStaffIdQrPayload(staffWithSecrets, 'The Gym Fahaheel', '2027-11-18');
  assert.ok(!payload.includes('650'));
  assert.ok(!payload.includes('290010101234'));
  assert.ok(!payload.includes('salary'));
  assert.ok(!payload.includes('civilId'));
  const parsed = JSON.parse(payload);
  assert.equal(parsed.id, 'STF-102');
  assert.equal(parsed.company, 'The Gym Fahaheel');
  assert.equal(parsed.validThru, '2027-11-18');
});

test('computeChartBreakdown sorts descending, limits maxItems, and computes percentages', () => {
  const breakdown = computeChartBreakdown(
    [
      { name: 'Plan A', value: 100 },
      { name: 'Plan B', value: 300 },
      { name: 'Plan C', value: 0 },
    ],
    2
  );
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown[0].name, 'Plan B');
  assert.equal(breakdown[0].percent, 75);
  assert.equal(breakdown[1].name, 'Plan A');
  assert.equal(breakdown[1].percent, 25);
});

test('splitTermsLines splits multi-sentence or numbered terms into clean lines', () => {
  const lines = splitTermsLines('1. First rule. 2. Second rule. Third rule.');
  assert.deepEqual(lines, ['First rule.', 'Second rule.', 'Third rule.']);
  assert.deepEqual(splitTermsLines('   '), []);
});

test('formatReceiptDateTimeParts formats Asia/Kuwait date and 24h time', () => {
  const res = formatReceiptDateTimeParts('2026-11-18T06:05:00.000Z', 'en');
  assert.equal(res.timeStr, '09:05');
  assert.ok(res.dateStr.includes('2026'));
});
