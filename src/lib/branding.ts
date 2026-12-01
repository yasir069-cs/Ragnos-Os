import type { GymProfileSnapshot, GymSettings, Language } from '../types/ragnos';

export const DEFAULT_CLUB_LOGO_PATH = '/assets/aistudio/ragnos-gymos-logo_3d4be7da.png';

export function normalizeDisplayDigits(text: string) {
  return text.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

export function resolveGymDisplayName(
  settings: Pick<GymProfileSnapshot, 'gymNameEn' | 'gymNameAr'>,
  language: Language
): string {
  const en = settings.gymNameEn?.trim() || '';
  const ar = settings.gymNameAr?.trim() || '';
  if (language === 'ar') {
    return ar || en || 'نظام إدارة النادي';
  }
  return en || ar || 'Gym Management System';
}

export function getGymInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'GYM';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

export function extractBranchLocationBadge(
  addressEn: string,
  addressAr: string,
  language: Language
): string {
  const raw = (language === 'ar' ? addressAr : addressEn)?.trim() || '';
  if (!raw) {
    return language === 'ar' ? 'الكويت' : 'Kuwait';
  }
  const sep = language === 'ar' ? '·' : '·';
  const parts = raw
    .split(/[,،]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[parts.length - 2]} ${sep} ${parts[parts.length - 1]}`;
  }
  return parts[0] || raw;
}

export function buildDocumentTitle(
  settings: Pick<GymProfileSnapshot, 'gymNameEn' | 'gymNameAr'>,
  language: Language,
  sectionLabel?: string
): string {
  const club = resolveGymDisplayName(settings, language);
  const cleanSection = sectionLabel?.trim();
  return cleanSection ? `${club} — ${cleanSection}` : club;
}

export function resolveLogoBackdrop(
  settings: Pick<GymProfileSnapshot, 'logoUrl' | 'logoBackdrop'>
): 'dark' | 'light' {
  if (settings.logoBackdrop === 'light' || settings.logoBackdrop === 'dark') {
    return settings.logoBackdrop;
  }
  const url = settings.logoUrl?.trim() || '';
  if (!url || url === DEFAULT_CLUB_LOGO_PATH) {
    return 'dark';
  }
  return 'light';
}

export function buildDefaultStampLabel(gymNameEn: string): string {
  const clean = gymNameEn.trim().toUpperCase();
  return clean ? `${clean} · KUWAIT` : 'OFFICIAL CLUB STAMP · KUWAIT';
}

export function buildDefaultReceiptFooterEn(gymNameEn: string, phone: string): string {
  const cleanName = gymNameEn.trim() || 'our gym';
  const cleanPhone = phone.trim();
  return cleanPhone
    ? `Thank you for training at ${cleanName} · WhatsApp: ${cleanPhone}`
    : `Thank you for training at ${cleanName}`;
}

export function buildDefaultReceiptFooterAr(gymNameAr: string, phone: string): string {
  const cleanName = gymNameAr.trim() || 'نادينا';
  const cleanPhone = phone.trim();
  return cleanPhone
    ? `شكراً لتدريبك في ${cleanName} · واتساب: ${cleanPhone}`
    : `شكراً لتدريبك في ${cleanName}`;
}

/**
 * When an operator rebrands the gym name or contact phone in Settings, keep derived
 * stamp & receipt footer strings automatically in sync if they still reflect the
 * previous gym's auto-generated or default values.
 */
export function syncDerivedBrandingFields(
  prev: GymSettings,
  patch: Partial<GymSettings>
): GymSettings {
  const next: GymSettings = { ...prev, ...patch };

  const prevEn = prev.gymNameEn.trim();
  const nextEn = next.gymNameEn.trim();
  const prevAr = prev.gymNameAr.trim();
  const nextAr = next.gymNameAr.trim();
  const prevPhone = prev.phone.trim();
  const nextPhone = next.phone.trim();

  if (patch.stampLabel === undefined && nextEn && prevEn !== nextEn) {
    const prevStampUpper = prev.stampLabel.trim().toUpperCase();
    const expectedPrevStamp = buildDefaultStampLabel(prevEn).toUpperCase();
    if (!prevStampUpper || prevStampUpper === expectedPrevStamp || (prevEn && prevStampUpper.includes(prevEn.toUpperCase()))) {
      next.stampLabel = buildDefaultStampLabel(nextEn);
    }
  }

  if (patch.receiptFooterEn === undefined && (prevEn !== nextEn || prevPhone !== nextPhone)) {
    const currentFooter = prev.receiptFooterEn.trim();
    const expectedPrev = buildDefaultReceiptFooterEn(prevEn, prevPhone);
    if (!currentFooter || currentFooter === expectedPrev || (prevEn && currentFooter.includes(prevEn))) {
      next.receiptFooterEn = buildDefaultReceiptFooterEn(nextEn, nextPhone);
    }
  }

  if (patch.receiptFooterAr === undefined && (prevAr !== nextAr || prevPhone !== nextPhone)) {
    const currentFooterAr = prev.receiptFooterAr.trim();
    const expectedPrevAr = buildDefaultReceiptFooterAr(prevAr, prevPhone);
    if (!currentFooterAr || currentFooterAr === expectedPrevAr || (prevAr && currentFooterAr.includes(prevAr))) {
      next.receiptFooterAr = buildDefaultReceiptFooterAr(nextAr, nextPhone);
    }
  }

  if (patch.logoUrl !== undefined && patch.logoBackdrop === undefined) {
    const url = patch.logoUrl.trim();
    next.logoBackdrop = !url || url === DEFAULT_CLUB_LOGO_PATH ? 'dark' : 'light';
  }

  return next;
}

/**
 * Resolves live company branding for bills, invoices, A4 receipts, 80mm thermal slips,
 * and reports so rebranding in Settings immediately updates every printable document.
 */
export function resolveLiveReceiptSnapshot(
  snapshot: GymProfileSnapshot | undefined,
  liveSettings: GymSettings
): GymProfileSnapshot {
  return {
    gymNameEn: liveSettings.gymNameEn.trim() || snapshot?.gymNameEn || 'Gym Management System',
    gymNameAr: liveSettings.gymNameAr.trim() || snapshot?.gymNameAr || liveSettings.gymNameEn.trim() || 'النادي الرياضي',
    taglineEn: liveSettings.taglineEn.trim() || snapshot?.taglineEn || '',
    taglineAr: liveSettings.taglineAr.trim() || snapshot?.taglineAr || '',
    logoUrl: liveSettings.logoUrl || snapshot?.logoUrl || DEFAULT_CLUB_LOGO_PATH,
    logoBackdrop: resolveLogoBackdrop(liveSettings),
    addressEn: liveSettings.addressEn.trim() || snapshot?.addressEn || 'Kuwait',
    addressAr: liveSettings.addressAr.trim() || snapshot?.addressAr || 'الكويت',
    phone: liveSettings.phone.trim() || snapshot?.phone || '',
    email: liveSettings.email.trim() || snapshot?.email || '',
    website: liveSettings.website.trim() || snapshot?.website || '',
    instagram: liveSettings.instagram?.trim() ?? snapshot?.instagram ?? '',
    operatingHoursEn: liveSettings.operatingHoursEn?.trim() || snapshot?.operatingHoursEn || '',
    operatingHoursAr: liveSettings.operatingHoursAr?.trim() || snapshot?.operatingHoursAr || '',
    crNumber: liveSettings.crNumber.trim() || snapshot?.crNumber || '',
    termsEn: liveSettings.termsEn.trim() || snapshot?.termsEn || '',
    termsAr: liveSettings.termsAr.trim() || snapshot?.termsAr || '',
    signatureName: liveSettings.signatureName.trim() || snapshot?.signatureName || '',
    stampLabel: liveSettings.stampLabel.trim() || buildDefaultStampLabel(liveSettings.gymNameEn),
    showStamp: liveSettings.showStamp,
    receiptFooterEn:
      liveSettings.receiptFooterEn.trim() ||
      buildDefaultReceiptFooterEn(liveSettings.gymNameEn, liveSettings.phone),
    receiptFooterAr:
      liveSettings.receiptFooterAr.trim() ||
      buildDefaultReceiptFooterAr(liveSettings.gymNameAr, liveSettings.phone),
  };
}

export function formatLostCardNotice(
  gymNameEn: string,
  gymNameAr: string,
  language: Language
): string {
  if (language === 'ar') {
    const club = gymNameAr.trim() || gymNameEn.trim() || 'النادي';
    return `هذه البطاقة ملك لنادي ${club} ومخصصة للموظفين المعتمدين فقط. في حال العثور عليها يرجى تسليمها للاستقبال.`;
  }
  const club = gymNameEn.trim() || gymNameAr.trim() || 'the club';
  return `Property of ${club}. Authorized personnel only. If found, please return to reception.`;
}
