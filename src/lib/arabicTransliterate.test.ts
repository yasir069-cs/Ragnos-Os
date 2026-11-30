import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestArabicText } from './arabicTransliterate';

test('suggestArabicText translates common Kuwaiti and Arabic names accurately', () => {
  assert.equal(suggestArabicText('Salmaan'), 'سلمان');
  assert.equal(suggestArabicText('Salman Khan'), 'سلمان خان');
  assert.equal(suggestArabicText('Fahad Al-Mutairi'), 'فهد المطيري');
  assert.equal(suggestArabicText('Noura Al-Sabah'), 'نورة الصباح');
});

test('suggestArabicText phonetically transliterates unseen English names', () => {
  const res = suggestArabicText('Rami');
  assert.ok(res.length >= 3);
  assert.ok(/[\u0600-\u06FF]/.test(res));
});

test('suggestArabicText returns empty string for blank input', () => {
  assert.equal(suggestArabicText('   '), '');
});
