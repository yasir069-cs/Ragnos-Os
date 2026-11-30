import test from 'node:test';
import assert from 'node:assert/strict';
import { computePdfPagePlacement, sanitizePdfFilename } from './pdfExport';

test('sanitizePdfFilename removes unsafe characters and ensures .pdf extension', () => {
  assert.equal(sanitizePdfFilename('RCP-2026-0001 · Titan Iron Club'), 'RCP-2026-0001_·_Titan_Iron_Club.pdf');
  assert.equal(sanitizePdfFilename('Invoice / 2026:01.pdf'), 'Invoice_-_2026-01.pdf');
  assert.equal(sanitizePdfFilename('   '), 'document.pdf');
});

test('computePdfPagePlacement configures continuous 80mm thermal roll PDF height cleanly', () => {
  const res = computePdfPagePlacement({
    preset: 'thermal-80mm',
    imageWidthPx: 320,
    imageHeightPx: 640,
  });
  assert.equal(res.pageWidthMm, 80);
  assert.equal(res.drawWidthMm, 74);
  assert.equal(res.drawHeightMm, 148);
  assert.equal(res.pageHeightMm, 154);
  assert.equal(res.pageOffsetsMm.length, 1);
});

test('computePdfPagePlacement keeps single A4 page for standard receipts and paginates tall reports', () => {
  const single = computePdfPagePlacement({
    preset: 'a4-portrait',
    imageWidthPx: 794,
    imageHeightPx: 1050,
  });
  assert.equal(single.pageWidthMm, 210);
  assert.equal(single.pageHeightMm, 297);
  assert.equal(single.pageOffsetsMm.length, 1);

  const slightOverflow = computePdfPagePlacement({
    preset: 'a4-portrait',
    imageWidthPx: 794,
    imageHeightPx: 1320,
  });
  assert.equal(slightOverflow.pageOffsetsMm.length, 1);

  const multiPage = computePdfPagePlacement({
    preset: 'a4-portrait',
    imageWidthPx: 794,
    imageHeightPx: 2500,
  });
  assert.equal(multiPage.pageOffsetsMm.length, 3);
});

test('computePdfPagePlacement supports A4 landscape and CR80 ID cards', () => {
  const landscape = computePdfPagePlacement({
    preset: 'a4-landscape',
    imageWidthPx: 1080,
    imageHeightPx: 720,
  });
  assert.equal(landscape.orientation, 'landscape');
  assert.equal(landscape.pageWidthMm, 297);
  assert.equal(landscape.pageHeightMm, 210);

  const cr80 = computePdfPagePlacement({
    preset: 'cr80-portrait',
    imageWidthPx: 340,
    imageHeightPx: 540,
  });
  assert.equal(cr80.pageWidthMm, 54);
  assert.equal(cr80.pageHeightMm, 86);
  assert.equal(cr80.pageOffsetsMm.length, 1);
});
