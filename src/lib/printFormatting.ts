import type { Language, StaffMember } from '../types/ragnos';

export type PrintPaperPreset =
  | 'a4-portrait'
  | 'a4-landscape'
  | 'thermal-80mm'
  | 'a4-id-sheet'
  | 'cr80-portrait';

export type PrintDocLanguage = 'bilingual' | 'en' | 'ar';
export type ReceiptCopyType = 'original' | 'accounting' | 'duplicate';
export type ReportDensity = 'standard' | 'compact';

export interface PrintPageConfig {
  sizeCss: string;
  marginCss: string;
  labelEn: string;
  labelAr: string;
}

export const PRINT_PAGE_CONFIGS: Record<PrintPaperPreset, PrintPageConfig> = {
  'a4-portrait': {
    sizeCss: 'A4 portrait',
    marginCss: '10mm 11mm 11mm 11mm',
    labelEn: 'A4 Portrait',
    labelAr: 'A4 عمودي',
  },
  'a4-landscape': {
    sizeCss: 'A4 landscape',
    marginCss: '10mm 12mm 12mm 12mm',
    labelEn: 'A4 Landscape',
    labelAr: 'A4 أفقي',
  },
  'thermal-80mm': {
    sizeCss: '80mm 220mm',
    marginCss: '3mm 3mm',
    labelEn: '80mm Thermal Roll',
    labelAr: 'ورق حراري 80 مم',
  },
  'a4-id-sheet': {
    sizeCss: 'A4 portrait',
    marginCss: '14mm 12mm',
    labelEn: 'A4 Cut-Out Sheet (Front + Back)',
    labelAr: 'ورقة A4 للقص (وجه + ظهر)',
  },
  'cr80-portrait': {
    sizeCss: '54mm 86mm',
    marginCss: '0mm',
    labelEn: 'CR80 Direct Card Printer',
    labelAr: 'طابعة بطاقات CR80 مباشرة',
  },
};

export function buildPrintPageCss(preset: PrintPaperPreset): string {
  const cfg = PRINT_PAGE_CONFIGS[preset] ?? PRINT_PAGE_CONFIGS['a4-portrait'];
  return `@media print { @page { size: ${cfg.sizeCss}; margin: ${cfg.marginCss}; } }`;
}

export function getCopyWatermarkMeta(
  copyType: ReceiptCopyType,
  docLang: PrintDocLanguage
): { badgeText: string; watermarkText: string } {
  const dict: Record<ReceiptCopyType, { en: string; ar: string }> = {
    original: {
      en: 'CUSTOMER ORIGINAL',
      ar: 'نسخة العميل الأصلية',
    },
    accounting: {
      en: 'CLUB ACCOUNTING COPY',
      ar: 'نسخة المحاسبة والإدارة',
    },
    duplicate: {
      en: 'DUPLICATE COPY',
      ar: 'نسخة مكررة',
    },
  };

  const entry = dict[copyType] ?? dict.original;
  if (docLang === 'en') {
    return { badgeText: entry.en, watermarkText: entry.en };
  }
  if (docLang === 'ar') {
    return { badgeText: entry.ar, watermarkText: entry.ar };
  }
  return {
    badgeText: `${entry.en} · ${entry.ar}`,
    watermarkText: entry.en,
  };
}

export function resolveDocDirection(docLang: PrintDocLanguage, appLang: Language): 'ltr' | 'rtl' {
  if (docLang === 'ar') return 'rtl';
  if (docLang === 'en') return 'ltr';
  return appLang === 'ar' ? 'rtl' : 'ltr';
}

export function isNumericOrCurrencyCell(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  // Dates like 2026-11-18 or member/receipt codes like RGN-1001 are not numeric metrics
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  if (/^[A-Za-z]+-\d+/.test(s)) return false;
  if (s.startsWith('+965')) return false;
  // Matches KWD / د.ك / pure numbers / percentages / +/- deltas
  return (
    /^-?\d[\d,.]*(\s*(KWD|KD|د\.ك|%|yrs))?$/i.test(s) ||
    /^(KWD|KD)\s*-?\d[\d,.]*$/i.test(s)
  );
}

export function computeIdValidityDates(
  hireDate?: string,
  fallbackIso = '2026-11-18'
): { issuedOn: string; validThru: string } {
  const baseStr = hireDate && /^\d{4}-\d{2}-\d{2}$/.test(hireDate) ? hireDate : fallbackIso;
  const parts = baseStr.split('-').map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (!year || !month || !day) {
    return { issuedOn: fallbackIso, validThru: '2027-11-18' };
  }
  const nextYear = year + 1;
  // Handle Feb 29 safely
  const safeDay = month === 2 && day === 29 ? 28 : day;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    issuedOn: baseStr,
    validThru: `${nextYear}-${pad(month)}-${pad(safeDay)}`,
  };
}

/**
 * Computes active Staff ID dates:
 * - Honors an explicit YYYY-MM-DD customValidThru if provided.
 * - Otherwise rolls the annual hireDate anniversary forward year-by-year so an active
 *   staff ID card never displays an expired past date like 2025-02-01.
 */
export function computeActiveStaffIdDates(params: {
  hireDate?: string;
  customValidThru?: string;
  todayIso?: string;
}): { issuedOn: string; validThru: string } {
  const today =
    params.todayIso && /^\d{4}-\d{2}-\d{2}$/.test(params.todayIso)
      ? params.todayIso
      : new Date().toISOString().slice(0, 10);

  const issuedOn =
    params.hireDate && /^\d{4}-\d{2}-\d{2}$/.test(params.hireDate) ? params.hireDate : today;

  if (params.customValidThru && /^\d{4}-\d{2}-\d{2}$/.test(params.customValidThru)) {
    return { issuedOn, validThru: params.customValidThru };
  }

  const [baseYear, month, day] = issuedOn.split('-').map(Number);
  if (!baseYear || !month || !day) {
    return computeIdValidityDates(undefined, today);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const formatYear = (yr: number) => {
    const isLeap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
    const safeDay = month === 2 && day === 29 && !isLeap ? 28 : day;
    return `${yr}-${pad(month)}-${pad(safeDay)}`;
  };

  let targetYear = baseYear + 1;
  let candidate = formatYear(targetYear);
  while (candidate <= today && targetYear < 2100) {
    targetYear += 1;
    candidate = formatYear(targetYear);
  }

  return { issuedOn, validThru: candidate };
}

/**
 * Explicitly constructs the public QR payload for corporate Staff ID cards.
 * Never includes confidential HR data such as salaryKwd or civilId.
 */
export function sanitizeStaffIdQrPayload(
  staff: Pick<
    StaffMember,
    'staffCode' | 'fullNameEn' | 'role' | 'shiftType' | 'nationality' | 'emergencyContact'
  >,
  companyNameEn: string,
  validThru: string
): string {
  return JSON.stringify({
    id: staff.staffCode,
    name: staff.fullNameEn,
    role: staff.role,
    shift: staff.shiftType,
    nationality: staff.nationality,
    emergency: staff.emergencyContact,
    company: companyNameEn,
    validThru,
  });
}

export interface ChartBreakdownRow {
  name: string;
  value: number;
  percent: number;
}

export function computeChartBreakdown(
  items: Array<{ name: string; value: number }>,
  maxItems = 6
): ChartBreakdownRow[] {
  const positive = items.filter((i) => Number.isFinite(i.value) && i.value > 0);
  if (positive.length === 0) return [];
  const total = positive.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return [];
  return [...positive]
    .sort((a, b) => b.value - a.value)
    .slice(0, maxItems)
    .map((item) => ({
      name: item.name,
      value: item.value,
      percent: Math.round((item.value / total) * 1000) / 10,
    }));
}

export function splitTermsLines(raw: string): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];
  const parts = cleaned
    .split(/\r?\n|(?<=[.!?؟])\s+/)
    .map((s) => s.trim().replace(/^\d+[.)]\s*/, ''))
    .filter(Boolean);
  return parts.length > 0 ? parts : [cleaned];
}

export function formatReceiptDateTimeParts(
  iso: string,
  locale: 'en' | 'ar' = 'en'
): { dateStr: string; timeStr: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { dateStr: iso.slice(0, 10), timeStr: '00:00' };
  }
  const dateStr = d.toLocaleDateString(locale === 'ar' ? 'ar-KW' : 'en-GB', {
    timeZone: 'Asia/Kuwait',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = d.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kuwait',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return { dateStr, timeStr };
}
