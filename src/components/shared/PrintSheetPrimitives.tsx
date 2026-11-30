import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import { toast } from 'sonner';
import { downloadElementAsPdf, printElementSafely } from '../../lib/pdfExport';
import {
  buildPrintPageCss,
  type PrintDocLanguage,
  type PrintPaperPreset,
} from '../../lib/printFormatting';
import type { GymProfileSnapshot, Language } from '../../types/ragnos';
import { BrandLogo } from './BrandLogo';

/**
 * Dynamically injects an @page CSS rule matching the active print preview preset
 * (A4 Portrait, A4 Landscape, 80mm Thermal, or CR80 Badge) and removes it when closed.
 */
export function useDynamicPageStyle(active: boolean, preset: PrintPaperPreset) {
  useEffect(() => {
    if (!active) return;
    const styleId = 'ragnos-dynamic-page-style';
    let el = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = styleId;
      document.head.appendChild(el);
    }
    el.textContent = buildPrintPageCss(preset);
    return () => {
      const existing = document.getElementById(styleId);
      if (existing) existing.remove();
    };
  }, [active, preset]);
}

export function PrintPreviewShell({
  title,
  subtitle,
  onPrint,
  onClose,
  printLabel,
  printTestId,
  downloadLabel,
  downloadTestId = 'download-pdf-btn',
  preset = 'a4-portrait',
  pdfFilename,
  language = 'en',
  toolbarControls,
  noticeText,
  maxWidth = 'max-w-5xl',
  children,
}: {
  title: string;
  subtitle?: string;
  onPrint?: () => void;
  onClose: () => void;
  printLabel: string;
  printTestId?: string;
  downloadLabel?: string;
  downloadTestId?: string;
  preset?: PrintPaperPreset;
  pdfFilename?: string;
  language?: Language;
  toolbarControls?: React.ReactNode;
  noticeText?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  const sheetContainerRef = useRef<HTMLDivElement>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const findPrintableElement = (): HTMLElement | null => {
    return (
      (sheetContainerRef.current?.querySelector('.print-area') as HTMLElement | null) ??
      (document.querySelector('.print-area') as HTMLElement | null)
    );
  };

  const handleDownloadPdf = async () => {
    const target = findPrintableElement();
    if (!target || exportingPdf) return;
    setExportingPdf(true);
    try {
      const savedName = await downloadElementAsPdf(target, {
        filename: pdfFilename || title,
        preset,
      });
      toast.success(
        language === 'ar' ? `تم تنزيل ${savedName}` : `Downloaded ${savedName}`
      );
    } catch {
      toast.error(
        language === 'ar'
          ? 'تعذر إنشاء ملف PDF — جرّب زر الطباعة'
          : 'Could not generate PDF — try Print instead'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleSafePrint = () => {
    const target = findPrintableElement();
    if (target) {
      printElementSafely(target, {
        preset,
        title: pdfFilename || title,
        onBlockedPrintFallback: (savedName) => {
          toast.info(
            language === 'ar'
              ? `تم تنزيل ${savedName} الجاهز للطباعة (الطباعة المباشرة محظورة في نافذة العرض)`
              : `Print dialog was blocked by preview frame — saved ${savedName} instead.`
          );
        },
        onError: () => {
          toast.error(
            language === 'ar' ? 'تعذرت الطباعة — استخدم تحميل PDF' : 'Print blocked — click Download PDF'
          );
        },
      });
      return;
    }
    if (onPrint) {
      onPrint();
    } else {
      window.print();
    }
  };

  const resolvedDownloadLabel =
    downloadLabel ?? (language === 'ar' ? 'تحميل PDF' : 'Download PDF');

  return (
    <div
      className="print-overlay fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-5 bg-black/75 backdrop-blur-[2px] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`print-dialog w-full ${maxWidth} rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-200/95 dark:bg-[#0B0F17] shadow-2xl my-auto max-h-[96vh] sm:max-h-[94vh] flex flex-col`}
      >
        {/* Studio Toolbar */}
        <div className="no-print px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] rounded-t-2xl space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                {title}
              </div>
              {subtitle && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {subtitle}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={exportingPdf}
                data-testid={downloadTestId}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] disabled:opacity-60 text-[#090D14] text-xs font-bold shadow-sm transition-colors whitespace-nowrap"
              >
                {exportingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>
                  {exportingPdf
                    ? language === 'ar'
                      ? 'جارٍ الحفظ…'
                      : 'Saving PDF…'
                    : resolvedDownloadLabel}
                </span>
              </button>
              <button
                type="button"
                onClick={handleSafePrint}
                data-testid={printTestId}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161D29] hover:border-[#00AEEF] text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{printLabel}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close print preview"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {toolbarControls && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 text-xs">
              {toolbarControls}
            </div>
          )}
        </div>

        {noticeText && (
          <div className="no-print px-3.5 sm:px-5 py-1.5 bg-cyan-50 dark:bg-cyan-950/30 border-b border-cyan-200/70 dark:border-cyan-900/40 text-[11px] text-cyan-900 dark:text-cyan-200 shrink-0">
            {noticeText}
          </div>
        )}

        {/* Paper Workspace: safe centering + horizontal pan on mobile */}
        <div ref={sheetContainerRef} className="print-scroll-wrap p-3 sm:p-6 overflow-auto flex-1">
          <div className="w-fit min-w-full flex justify-center print:block print:w-full">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PrintLetterhead({
  gym,
  docTitleEn,
  docTitleAr,
  docNumber,
  docLang,
  appLang,
  metaLines,
  statusBadge,
}: {
  gym: GymProfileSnapshot;
  docTitleEn: string;
  docTitleAr: string;
  docNumber?: string;
  docLang: PrintDocLanguage;
  appLang: Language;
  metaLines: Array<{ label: string; value: string; mono?: boolean }>;
  statusBadge?: { label: string; tone: 'paid' | 'cancelled' | 'official' };
}) {
  const showEn = docLang === 'bilingual' || docLang === 'en';
  const showAr = docLang === 'bilingual' || docLang === 'ar';
  const primaryAr = docLang === 'ar' || (docLang === 'bilingual' && appLang === 'ar');

  const badgeTone =
    statusBadge?.tone === 'paid'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
      : statusBadge?.tone === 'cancelled'
        ? 'bg-red-50 text-red-700 border-red-300'
        : 'bg-[#00AEEF]/10 text-[#0077B6] border-[#00AEEF]/40';

  return (
    <div className="print-avoid-break">
      {/* Top Executive Accent Strip */}
      <div className="h-1.5 w-full bg-gradient-to-r from-[#0077B6] via-[#00AEEF] to-[#0077B6] rounded-t-sm mb-4 print:mb-3" />

      <div className="flex flex-nowrap items-start justify-between gap-4 pb-4 print:pb-3 border-b-2 border-slate-900">
        {/* Club Identity */}
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <BrandLogo
            src={gym.logoUrl}
            alt={gym.gymNameEn}
            backdrop={gym.logoBackdrop}
            className="h-14 w-24 rounded-lg"
            imgClassName="p-1.5"
            initialsClassName="text-base"
          />
          <div className="min-w-0 flex-1 space-y-0.5">
            {showEn && (
              <div className="text-base font-extrabold tracking-tight text-slate-900 leading-tight break-words">
                {gym.gymNameEn}
              </div>
            )}
            {showAr && (
              <div className="text-sm font-bold text-slate-800 leading-tight break-words">
                <span dir="rtl" className="inline-block">
                  {gym.gymNameAr}
                </span>
              </div>
            )}
            <div className="text-[11px] text-slate-600 pt-0.5 break-words">
              {primaryAr ? gym.addressAr : gym.addressEn}
            </div>
            <div className="text-[11px] text-slate-700 font-mono break-words" dir="ltr">
              {gym.phone} · CR: {gym.crNumber}
              {gym.instagram ? ` · @${gym.instagram.replace(/^@/, '')}` : ''}
            </div>
            {(gym.operatingHoursEn || gym.operatingHoursAr) && (
              <div className="text-[10px] text-slate-500 break-words">
                {primaryAr ? gym.operatingHoursAr : gym.operatingHoursEn}
              </div>
            )}
          </div>
        </div>

        {/* Document Type & Meta Block */}
        <div className="text-end shrink-0 space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-100 text-slate-900 border border-slate-300 text-[10px] font-bold tracking-wider uppercase">
            {docLang === 'ar' ? docTitleAr : docLang === 'en' ? docTitleEn : `${docTitleEn} · ${docTitleAr}`}
          </div>
          {docNumber && (
            <div className="text-base font-extrabold font-mono text-slate-900 tracking-tight" dir="ltr">
              {docNumber}
            </div>
          )}
          <div className="space-y-0.5 text-[10.5px] text-slate-600">
            {metaLines.map((m, idx) => (
              <div key={idx}>
                <span className="text-slate-500">{m.label}: </span>
                <span className={m.mono ? 'font-mono font-semibold text-slate-800' : 'font-semibold text-slate-800'}>
                  {m.value}
                </span>
              </div>
            ))}
          </div>
          {statusBadge && (
            <div className="pt-0.5">
              <span
                className={`inline-block px-2.5 py-0.5 rounded border text-[10px] font-extrabold uppercase tracking-wider ${badgeTone}`}
              >
                {statusBadge.label}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function PrintFooterSignoff({
  gym,
  docLang,
  appLang,
  showStamp,
  signatureTitle,
  footerNote,
  rightSlot,
}: {
  gym: GymProfileSnapshot;
  docLang: PrintDocLanguage;
  appLang: Language;
  showStamp: boolean;
  signatureTitle: string;
  footerNote: string;
  rightSlot?: React.ReactNode;
}) {
  const primaryAr = docLang === 'ar' || (docLang === 'bilingual' && appLang === 'ar');

  return (
    <div className="print-avoid-break mt-6 print:mt-4 pt-4 print:pt-3 border-t border-slate-300 space-y-3 print:space-y-2">
      <div className="flex flex-wrap print:flex-nowrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-6">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">
              {signatureTitle}
            </div>
            <div className="mt-3 pt-1 border-t border-slate-400 min-w-[160px] text-xs font-bold text-slate-900">
              {gym.signatureName}
            </div>
          </div>

          {showStamp && gym.showStamp && (
            <div className="px-3 py-1.5 border-2 border-[#0077B6] text-[#0077B6] rounded-md font-mono text-[10px] font-extrabold tracking-widest uppercase bg-[#00AEEF]/[0.04] rotate-[-1.5deg]">
              <div className="border border-dashed border-[#00AEEF]/60 px-2 py-0.5 rounded-sm">
                {gym.stampLabel}
              </div>
            </div>
          )}
        </div>

        {rightSlot}
      </div>

      <div className="pt-2 border-t border-dashed border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
        <span>{primaryAr ? gym.receiptFooterAr : gym.receiptFooterEn}</span>
        <span className="font-medium">{footerNote}</span>
      </div>
    </div>
  );
}
