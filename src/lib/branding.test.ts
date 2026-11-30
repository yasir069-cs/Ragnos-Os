import test from 'node:test';
import assert from 'node:assert/strict';
import { initialGymSettings } from '../data/mockData';
import {
  buildDocumentTitle,
  DEFAULT_CLUB_LOGO_PATH,
  extractBranchLocationBadge,
  formatLostCardNotice,
  getGymInitials,
  resolveGymDisplayName,
  resolveLiveReceiptSnapshot,
  resolveLogoBackdrop,
  syncDerivedBrandingFields,
} from './branding';

test('resolveGymDisplayName returns localized name with safe fallback', () => {
  assert.equal(
    resolveGymDisplayName({ gymNameEn: 'Titan Iron', gymNameAr: 'تايتن أيرون' }, 'en'),
    'Titan Iron'
  );
  assert.equal(
    resolveGymDisplayName({ gymNameEn: 'Titan Iron', gymNameAr: 'تايتن أيرون' }, 'ar'),
    'تايتن أيرون'
  );
  assert.equal(
    resolveGymDisplayName({ gymNameEn: 'Titan Iron', gymNameAr: '' }, 'ar'),
    'Titan Iron'
  );
});

test('extractBranchLocationBadge derives city & country from address dynamically', () => {
  assert.equal(
    extractBranchLocationBadge('Block 3, Salmiya, Kuwait', 'قطعة ٣، السالمية، الكويت', 'en'),
    'Salmiya · Kuwait'
  );
  assert.equal(
    extractBranchLocationBadge('Block 3, Salmiya, Kuwait', 'قطعة ٣، السالمية، الكويت', 'ar'),
    'السالمية · الكويت'
  );
  assert.equal(extractBranchLocationBadge('Kuwait City', 'مدينة الكويت', 'en'), 'Kuwait City');
});

test('buildDocumentTitle formats club heading cleanly', () => {
  assert.equal(
    buildDocumentTitle({ gymNameEn: 'Apex Club', gymNameAr: 'أبيكس' }, 'en', 'Billing'),
    'Apex Club — Billing'
  );
  assert.equal(
    buildDocumentTitle({ gymNameEn: 'Apex Club', gymNameAr: 'أبيكس' }, 'ar'),
    'أبيكس'
  );
});

test('syncDerivedBrandingFields updates stamp, footers, and logo backdrop when rebranding', () => {
  const updated = syncDerivedBrandingFields(initialGymSettings, {
    gymNameEn: 'Titan Iron Club',
    gymNameAr: 'نادي تايتن أيرون',
    phone: '+965 9988 7766',
    logoUrl: 'data:image/svg+xml,<svg/>',
  });

  assert.equal(updated.stampLabel, 'TITAN IRON CLUB · KUWAIT');
  assert.ok(updated.receiptFooterEn.includes('Titan Iron Club'));
  assert.ok(updated.receiptFooterEn.includes('+965 9988 7766'));
  assert.ok(updated.receiptFooterAr.includes('نادي تايتن أيرون'));
  assert.equal(updated.logoBackdrop, 'light');

  const resetDefault = syncDerivedBrandingFields(updated, {
    logoUrl: DEFAULT_CLUB_LOGO_PATH,
  });
  assert.equal(resetDefault.logoBackdrop, 'dark');
});

test('syncDerivedBrandingFields preserves manually customized stamp labels', () => {
  const customPrev = { ...initialGymSettings, stampLabel: 'CUSTOM SEAL 2026' };
  const updated = syncDerivedBrandingFields(customPrev, { gymNameEn: 'New Gym Co' });
  assert.equal(updated.stampLabel, 'CUSTOM SEAL 2026');
});

test('resolveLiveReceiptSnapshot overlays active Settings onto legacy receipt snapshots', () => {
  const rebrandedSettings = {
    ...initialGymSettings,
    gymNameEn: 'KuwFit Pro',
    gymNameAr: 'كوف فت برو',
    logoUrl: 'https://example.com/kuwfit.png',
    addressEn: 'Sharq, Kuwait',
    stampLabel: 'KUWFIT PRO · KUWAIT',
  };
  const resolved = resolveLiveReceiptSnapshot(initialGymSettings, rebrandedSettings);
  assert.equal(resolved.gymNameEn, 'KuwFit Pro');
  assert.equal(resolved.gymNameAr, 'كوف فت برو');
  assert.equal(resolved.logoUrl, 'https://example.com/kuwfit.png');
  assert.equal(resolved.addressEn, 'Sharq, Kuwait');
  assert.equal(resolved.stampLabel, 'KUWFIT PRO · KUWAIT');
});

test('formatLostCardNotice reflects dynamic club name without hardcoding', () => {
  const en = formatLostCardNotice('Titan Iron', 'تايتن', 'en');
  assert.ok(en.includes('Titan Iron'));
  assert.ok(!en.includes('The Gym Fahaheel'));

  const ar = formatLostCardNotice('Titan Iron', 'تايتن', 'ar');
  assert.ok(ar.includes('تايتن'));
  assert.ok(!ar.includes('ذا جيم الفحيحيل'));
});

test('getGymInitials and resolveLogoBackdrop handle empty/custom logos safely', () => {
  assert.equal(getGymInitials('Titan Iron Club'), 'TI');
  assert.equal(getGymInitials('Stretch'), 'ST');
  assert.equal(resolveLogoBackdrop({ logoUrl: DEFAULT_CLUB_LOGO_PATH }), 'dark');
  assert.equal(resolveLogoBackdrop({ logoUrl: 'data:image/png;base64,abc' }), 'light');
  assert.equal(resolveLogoBackdrop({ logoUrl: 'data:image/png;base64,abc', logoBackdrop: 'dark' }), 'dark');
});
