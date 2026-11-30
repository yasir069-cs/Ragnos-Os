import React, { useEffect, useState } from 'react';
import { QrCode, ScrollText, Stamp } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { getTranslations } from '../../i18n/translations';
import { resolveLiveReceiptSnapshot } from '../../lib/branding';
import {
  amountToWordsAr,
  amountToWordsEn,
  formatKwd,
  formatPaymentBreakdownText,
  resolveReceiptBreakdown,
} from '../../lib/gymCalculations';
import {
  formatReceiptDateTimeParts,
  getCopyWatermarkMeta,
  resolveDocDirection,
  splitTermsLines,
  type PrintDocLanguage,
  type ReceiptCopyType,
} from '../../lib/printFormatting';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type { Language, Receipt, ReceiptFormat } from '../../types/ragnos';
import { BrandLogo } from '../shared/BrandLogo';
import { PrintPreviewShell, useDynamicPageStyle } from '../shared/PrintSheetPrimitives';

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
function toArabicOrdinal(num: number): string {
  return String(num)
    .split('')
    .map((d) => ARABIC_DIGITS[Number(d)] ?? d)
    .join('');
}

function formatReceiptCategoryLabel(category: string, docLang: PrintDocLanguage): string {
  if (category === 'academy') return docLang === 'ar' ? 'الأكاديمية' : 'ACADEMY';
  if (category === 'pt') return docLang === 'ar' ? 'تدريب شخصي' : 'PERSONAL TRAINING';
  if (category === 'membership') return docLang === 'ar' ? 'اشتراك' : 'MEMBERSHIP';
  if (category === 'locker') return docLang === 'ar' ? 'خزانة' : 'LOCKER';
  if (category === 'admission_fee') return docLang === 'ar' ? 'زيارة' : 'VISITOR PASS';
  return category.replace('_', ' ').toUpperCase();
}

export function ReceiptPreviewModal({
  receipt,
  language,
  onClose,
}: {
  receipt: Receipt | null;
  language: Language;
  onClose: () => void;
}) {
  const [formatMode, setFormatMode] = useState<ReceiptFormat>(receipt?.format ?? 'A4');
  const [docLang, setDocLang] = useState<PrintDocLanguage>('bilingual');
  const [copyType, setCopyType] = useState<ReceiptCopyType>('original');
  const [showTerms, setShowTerms] = useState(true);
  const [showQr, setShowQr] = useState(true);
  const [showStampOverride, setShowStampOverride] = useState(true);

  const liveSettings = useRagnosStore((s) => s.settings);
  const t = getTranslations(language);

  useEffect(() => {
    if (receipt) {
      setFormatMode(receipt.format);
      setCopyType('original');
      setDocLang('bilingual');
      setShowTerms(true);
      setShowQr(true);
      setShowStampOverride(liveSettings.showStamp);
    }
  }, [receipt, liveSettings.showStamp]);

  const is80mm = formatMode === '80mm';
  useDynamicPageStyle(Boolean(receipt), is80mm ? 'thermal-80mm' : 'a4-portrait');

  if (!receipt) return null;

  const snap = resolveLiveReceiptSnapshot(receipt.gymSnapshot, liveSettings);
  const dir = resolveDocDirection(docLang, language);
  const showEn = docLang === 'bilingual' || docLang === 'en';
  const showAr = docLang === 'bilingual' || docLang === 'ar';
  const primaryAr = docLang === 'ar' || (docLang === 'bilingual' && language === 'ar');
  const copyMeta = getCopyWatermarkMeta(copyType, docLang);

  const { dateStr, timeStr } = formatReceiptDateTimeParts(
    receipt.createdAt,
    docLang === 'ar' ? 'ar' : 'en'
  );

  const termsEnLines = splitTermsLines(snap.termsEn);
  const termsArLines = splitTermsLines(snap.termsAr);

  const paymentBreakdown = resolveReceiptBreakdown(receipt);
  const breakdownLang: Language = docLang === 'ar' ? 'ar' : 'en';
  const paymentSummaryText = formatPaymentBreakdownText(receipt, breakdownLang);

  const qrPayload = JSON.stringify({
    receipt: receipt.receiptNumber,
    cr: snap.crNumber,
    member: receipt.memberCode,
    startDate: receipt.membershipStartDate,
    endDate: receipt.membershipEndDate,
    payment: formatPaymentBreakdownText(receipt, 'en'),
    totalKwd: receipt.grandTotalKwd.toFixed(3),
    paidKwd: receipt.paidAmountKwd.toFixed(3),
    status: receipt.status,
    copy: copyType,
  });

  const statusPillCls =
    receipt.status === 'PAID'
      ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
      : 'bg-red-50 text-red-800 border border-red-300';

  const toolbarControls = (
    <>
      {/* Format Mode */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#090D14]">
        <button
          type="button"
          onClick={() => setFormatMode('A4')}
          data-testid="receipt-format-a4-btn"
          className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
            formatMode === 'A4'
              ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          {t.billing.formatA4}
        </button>
        <button
          type="button"
          onClick={() => setFormatMode('80mm')}
          data-testid="receipt-format-80mm-btn"
          className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
            formatMode === '80mm'
              ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          {t.billing.format80mm}
        </button>
      </div>

      {/* Document Language */}
      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
        <span>{t.printStudio.docLanguage}:</span>
        <select
          value={docLang}
          onChange={(e) => setDocLang(e.target.value as PrintDocLanguage)}
          data-testid="receipt-doc-lang-select"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-2 py-1 text-xs font-medium"
        >
          <option value="bilingual">{t.printStudio.bilingual}</option>
          <option value="en">{t.printStudio.englishOnly}</option>
          <option value="ar">{t.printStudio.arabicOnly}</option>
        </select>
      </label>

      {/* Copy Type Stamp */}
      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
        <span>{t.printStudio.copyType}:</span>
        <select
          value={copyType}
          onChange={(e) => setCopyType(e.target.value as ReceiptCopyType)}
          data-testid="receipt-copy-select"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-2 py-1 text-xs font-medium"
        >
          <option value="original">{t.printStudio.copyOriginal}</option>
          <option value="accounting">{t.printStudio.copyAccounting}</option>
          <option value="duplicate">{t.printStudio.copyDuplicate}</option>
        </select>
      </label>

      {/* Detail Toggles */}
      <div className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
        <button
          type="button"
          onClick={() => setShowTerms((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
            showTerms
              ? 'border-[#00AEEF]/60 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5]'
              : 'border-slate-200 dark:border-slate-700 text-slate-500'
          }`}
        >
          <ScrollText className="h-3 w-3" />
          <span>{t.printStudio.showTerms}</span>
        </button>
        <button
          type="button"
          onClick={() => setShowStampOverride((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
            showStampOverride
              ? 'border-[#00AEEF]/60 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5]'
              : 'border-slate-200 dark:border-slate-700 text-slate-500'
          }`}
        >
          <Stamp className="h-3 w-3" />
          <span>{t.printStudio.showStampSig}</span>
        </button>
        <button
          type="button"
          onClick={() => setShowQr((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
            showQr
              ? 'border-[#00AEEF]/60 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5]'
              : 'border-slate-200 dark:border-slate-700 text-slate-500'
          }`}
        >
          <QrCode className="h-3 w-3" />
          <span>{t.printStudio.showQr}</span>
        </button>
      </div>
    </>
  );

  return (
    <PrintPreviewShell
      title={`${receipt.receiptNumber} · ${snap.gymNameEn}`}
      subtitle={`${is80mm ? t.billing.format80mm : t.billing.formatA4} · ${copyMeta.badgeText}`}
      onClose={onClose}
      downloadLabel={t.printStudio.downloadPdf}
      downloadTestId="download-receipt-pdf-btn"
      printLabel={t.printStudio.printSheet}
      printTestId="print-receipt-btn"
      preset={is80mm ? 'thermal-80mm' : 'a4-portrait'}
      pdfFilename={`${receipt.receiptNumber}-${is80mm ? '80mm' : 'A4'}-${snap.gymNameEn}`}
      language={language}
      toolbarControls={toolbarControls}
      noticeText={t.billing.snapshotNotice}
      maxWidth="max-w-4xl"
    >
      {is80mm ? (
        /* ================= 80mm THERMAL POS SLIP (High-Contrast Print-Ready) ================= */
        <div
          dir={dir}
          data-testid="receipt-print-sheet"
          className="print-area print-thermal-80mm bg-white text-black border border-slate-300 shadow-sm w-[308px] sm:w-[320px] p-4 sm:p-5 print:w-[74mm] print:max-w-none print:p-0 text-[11px] leading-snug"
        >
          {/* Centered Club Header */}
          <div className="flex flex-col items-center text-center pb-3 print:pb-2 border-b-2 border-black">
            <BrandLogo
              src={snap.logoUrl}
              alt={snap.gymNameEn}
              backdrop={snap.logoBackdrop}
              className="h-12 w-24 rounded-lg mb-2"
              imgClassName="p-1"
              initialsClassName="text-sm"
            />
            {showEn && (
              <div className="text-sm font-extrabold text-black tracking-tight break-words max-w-full">
                {snap.gymNameEn}
              </div>
            )}
            {showAr && (
              <div className="text-[11.5px] font-bold text-slate-900 mt-0.5 break-words max-w-full" dir="rtl">
                {snap.gymNameAr}
              </div>
            )}
            <div className="text-[9.5px] text-slate-700 mt-1 break-words max-w-full">
              {primaryAr ? snap.addressAr : snap.addressEn}
            </div>
            <div className="text-[9.5px] text-slate-800 font-mono font-medium" dir="ltr">
              {snap.phone} • CR: {snap.crNumber}
            </div>
            {copyType !== 'original' && (
              <div className="mt-1.5 px-2 py-0.5 rounded bg-slate-100 border border-slate-400 text-[9px] font-bold uppercase tracking-wider text-black">
                {copyMeta.badgeText}
              </div>
            )}
          </div>

          {/* Receipt Number, Date, Time, Status & Payment Channel */}
          <div className="py-2.5 border-b border-dashed border-slate-500 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-extrabold text-xs text-black">
                #{receipt.receiptNumber}
              </span>
              <span className="text-[10.5px] font-semibold text-slate-900">{dateStr}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-slate-800 font-mono" dir="ltr">
                {docLang === 'ar' ? 'الوقت:' : 'Time:'} {timeStr}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase ${statusPillCls}`}>
                {receipt.status}
              </span>
            </div>
            <div className="pt-0.5 flex items-center justify-between gap-2 text-[10px]">
              <span className="font-semibold text-slate-700">
                {docLang === 'ar' ? 'طريقة الدفع:' : 'Paid via:'}
              </span>
              <span className="font-mono font-bold text-black px-1.5 py-0.5 rounded border border-slate-400 bg-slate-50">
                {paymentSummaryText}
              </span>
            </div>
          </div>

          {/* Billed To */}
          <div className="py-2.5 border-b border-dashed border-slate-500 space-y-0.5">
            <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-700">
              {docLang === 'ar' ? 'فاتورة إلى' : 'Billed To'}
            </div>
            {showEn && (
              <div className="text-xs font-extrabold text-black">{receipt.memberNameEn}</div>
            )}
            <div className="text-[10px] text-slate-800">
              {showAr && (
                <>
                  <span dir="rtl" className="font-semibold">{receipt.memberNameAr}</span> •{' '}
                </>
              )}
              <span className="font-mono font-bold">#{receipt.memberCode}</span> •{' '}
              <span className="font-mono" dir="ltr">
                {receipt.memberPhone}
              </span>
            </div>
            {(receipt.membershipStartDate || receipt.membershipEndDate) && (
              <div className="pt-1 text-[9.5px] font-mono text-slate-800 flex items-center justify-between gap-2">
                <span>
                  {docLang === 'ar' ? 'البدء:' : 'Start:'}{' '}
                  <strong className="text-black">{receipt.membershipStartDate || '—'}</strong>
                </span>
                <span>
                  {docLang === 'ar' ? 'الانتهاء:' : 'End:'}{' '}
                  <strong className="text-black">{receipt.membershipEndDate || '—'}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Compact Two-Line Item List */}
          <div className="py-2.5 border-b border-dashed border-slate-500 space-y-2.5">
            {receipt.items.map((item, idx) => (
              <div key={item.id} className="space-y-0.5">
                <div className="flex items-start justify-between gap-2 text-[11px] font-bold text-black">
                  <span>
                    {idx + 1}. {docLang === 'ar' ? item.descriptionAr : item.descriptionEn}
                  </span>
                  <span className="font-mono tabular-nums shrink-0">
                    {(item.quantity * item.unitPriceKwd).toFixed(3)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[9.5px] text-slate-700">
                  <span className="font-mono tabular-nums" dir="ltr">
                    [{formatReceiptCategoryLabel(item.category, docLang)}] {item.quantity} ×{' '}
                    {item.unitPriceKwd.toFixed(3)}
                  </span>
                  {docLang === 'bilingual' && (
                    <span dir="rtl" className="text-end font-medium">
                      {item.descriptionAr}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Totals Block */}
          <div className="py-2.5 space-y-1 text-[11px]">
            <div className="flex justify-between text-slate-800">
              <span>{t.billing.subtotal}</span>
              <span className="font-mono tabular-nums font-semibold">
                {receipt.subtotalKwd.toFixed(3)}
              </span>
            </div>
            {receipt.discountKwd > 0 && (
              <div
                data-testid="receipt-80mm-discount-row"
                className="flex justify-between text-slate-800"
              >
                <span>
                  {t.billing.discount}
                  {receipt.discountReason ? ` (${receipt.discountReason})` : ''}
                </span>
                <span className="font-mono tabular-nums font-semibold text-amber-800">
                  - {receipt.discountKwd.toFixed(3)}
                </span>
              </div>
            )}
            {receipt.taxAmountKwd > 0 && (
              <div className="flex justify-between text-slate-800">
                <span>
                  {t.printStudio.taxLabel} ({receipt.taxRatePercent}%)
                </span>
                <span className="font-mono tabular-nums font-semibold">
                  {receipt.taxAmountKwd.toFixed(3)}
                </span>
              </div>
            )}
            {receipt.lockerDepositKwd > 0 && (
              <div className="flex justify-between text-slate-800">
                <span>{t.billing.lockerDeposit}</span>
                <span className="font-mono tabular-nums font-semibold">
                  {receipt.lockerDepositKwd.toFixed(3)}
                </span>
              </div>
            )}
            <div className="py-1.5 mt-1.5 border-y-2 border-black flex justify-between items-baseline font-extrabold text-xs text-black bg-slate-100 px-1.5 rounded-sm">
              <span>{docLang === 'ar' ? 'الإجمالي النهائي' : 'GRAND TOTAL'}</span>
              <span className="font-mono tabular-nums">
                {receipt.grandTotalKwd.toFixed(3)} KWD
              </span>
            </div>
          </div>

          {/* Payment Channel Breakdown (80mm) */}
          <div className="py-2 border-b border-dashed border-slate-500 space-y-1 text-[10px]">
            <div className="font-bold uppercase text-slate-800">
              {docLang === 'ar' ? 'تفاصيل الدفع' : 'Payment Breakdown'}
            </div>
            {paymentBreakdown.knetKwd > 0 && (
              <div className="flex justify-between">
                <span>{docLang === 'ar' ? 'كي نت (أونلاين)' : 'KNET'}</span>
                <span className="font-mono tabular-nums font-bold">
                  {formatKwd(paymentBreakdown.knetKwd, breakdownLang)}
                </span>
              </div>
            )}
            {paymentBreakdown.cashKwd > 0 && (
              <div className="flex justify-between">
                <span>{docLang === 'ar' ? 'نقدي (كاش)' : 'Cash'}</span>
                <span className="font-mono tabular-nums font-bold">
                  {formatKwd(paymentBreakdown.cashKwd, breakdownLang)}
                </span>
              </div>
            )}
            {paymentBreakdown.cardKwd > 0 && (
              <div className="flex justify-between">
                <span>{docLang === 'ar' ? 'بطاقة بنكية' : 'Card'}</span>
                <span className="font-mono tabular-nums font-bold">
                  {formatKwd(paymentBreakdown.cardKwd, breakdownLang)}
                </span>
              </div>
            )}
            {paymentBreakdown.bankTransferKwd > 0 && (
              <div className="flex justify-between">
                <span>{docLang === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}</span>
                <span className="font-mono tabular-nums font-bold">
                  {formatKwd(paymentBreakdown.bankTransferKwd, breakdownLang)}
                </span>
              </div>
            )}
          </div>

          {receipt.remarks?.trim() && (
            <div
              data-testid="receipt-remarks-block"
              className="py-2 border-b border-dashed border-slate-500 text-[9.5px] text-slate-900 space-y-0.5"
            >
              <div className="font-bold uppercase tracking-wider text-slate-700">
                {docLang === 'ar' ? 'ملاحظات' : 'Remarks'}
              </div>
              <div className="whitespace-pre-wrap break-words font-medium">
                {receipt.remarks.trim()}
              </div>
            </div>
          )}

          {/* Amount in Words */}
          <div className="py-2 border-b border-dashed border-slate-500 space-y-1 text-[9.5px] text-slate-900 font-medium">
            {showEn && <div>In words (EN): {amountToWordsEn(receipt.grandTotalKwd)}</div>}
            {showAr && (
              <div dir="rtl" className="text-right">
                المبلغ كتابةً (AR): {amountToWordsAr(receipt.grandTotalKwd)}
              </div>
            )}
          </div>

          {/* Terms */}
          {showTerms && (
            <div className="py-2.5 text-[9.5px] text-slate-800 space-y-0.5 leading-snug">
              {(primaryAr ? termsArLines : termsEnLines).map((line, i) => (
                <div key={i}>
                  {primaryAr ? `${toArabicOrdinal(i + 1)}.` : `${i + 1}.`} {line}
                </div>
              ))}
            </div>
          )}

          {/* Signature + Club Stamp + QR */}
          <div className="pt-2 flex items-end justify-between gap-3">
            <div className="flex-1 space-y-2.5">
              <div className="pt-4">
                <div className="text-[10px] font-bold text-black mb-0.5">
                  {snap.signatureName}
                </div>
                <div className="border-t border-black pt-1 text-[9px] text-slate-700 w-36">
                  {primaryAr ? 'التوقيع المعتمد' : 'Authorised signature'}
                </div>
              </div>
              <div className="text-[9.5px] font-semibold text-slate-800">
                {primaryAr
                  ? snap.receiptFooterAr
                  : snap.receiptFooterEn || `Thank you for training with ${snap.gymNameEn}!`}
              </div>
            </div>

            <div className="flex flex-col items-center gap-2 shrink-0">
              {showStampOverride && snap.showStamp && (
                <div
                  title={snap.stampLabel}
                  className="px-2 py-1 rounded border-2 border-black text-[8px] font-mono font-extrabold uppercase tracking-wider text-black text-center max-w-[92px] leading-tight"
                >
                  {snap.stampLabel}
                </div>
              )}
              {showQr && <QRCodeSVG value={qrPayload} size={58} />}
            </div>
          </div>

          {/* Centered Minimal Footer */}
          <div className="mt-3.5 pt-2.5 border-t border-slate-400 text-center space-y-0.5">
            <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-black">
              {docLang === 'ar' ? 'إيصال صادر آلياً' : 'COMPUTER GENERATED RECEIPT'}
            </div>
            <div className="text-[8.5px] text-slate-700 font-mono">
              {primaryAr ? snap.gymNameAr : snap.gymNameEn} — {dateStr} • {timeStr} —{' '}
              {receipt.createdByName}
            </div>
          </div>
        </div>
      ) : (
        /* ================= A4 EXECUTIVE RECEIPT SHEET ================= */
        <div
          dir={dir}
          data-testid="receipt-print-sheet"
          className="print-area bg-white text-slate-900 border border-slate-200 shadow-sm w-[680px] sm:w-full max-w-[794px] overflow-hidden print:w-full print:max-w-none text-xs"
        >
          {/* Executive Cyan Accent Bar */}
          <div className="h-2 w-full bg-gradient-to-r from-[#0077B6] via-[#00AEEF] to-[#38BDF8]" />

          <div className="p-6 sm:p-8 print:p-0 print:pt-2">
            {/* Executive Club Header */}
            <div className="print-avoid-break flex flex-nowrap items-start justify-between gap-4 sm:gap-6 pb-4 print:pb-3 border-b border-slate-300">
              {/* Left: Framed Logo + Club Name & Info */}
              <div className="flex items-start gap-4 min-w-0 flex-1">
                <BrandLogo
                  src={snap.logoUrl}
                  alt={snap.gymNameEn}
                  backdrop={snap.logoBackdrop}
                  className="h-16 w-24 rounded-xl shrink-0"
                  imgClassName="p-1.5"
                  initialsClassName="text-base"
                />
                <div className="space-y-0.5 min-w-0 flex-1">
                  {showEn && (
                    <div className="text-lg font-extrabold tracking-tight text-slate-950 leading-tight break-words">
                      {snap.gymNameEn}
                    </div>
                  )}
                  {showAr && (
                    <div className="text-xs font-bold text-[#0077B6] leading-snug break-words">
                      <span dir="rtl" className="inline-block">
                        {snap.gymNameAr}
                      </span>
                    </div>
                  )}
                  <div className="text-[11px] text-slate-600 pt-0.5 break-words">
                    {primaryAr ? snap.addressAr : snap.addressEn}
                  </div>
                  <div className="text-[11px] text-slate-600 font-mono break-words" dir="ltr">
                    {snap.phone} • CR No.: {snap.crNumber}
                    {snap.instagram ? ` • @${snap.instagram.replace(/^@/, '')}` : ''}
                  </div>
                </div>
              </div>

              {/* Right: Receipt Title, Status Pill, Receipt No, Payment Channel, QR */}
              <div className="flex flex-col items-end text-end gap-1.5 shrink-0">
                <div className="text-[9.5px] font-extrabold uppercase tracking-widest text-[#0077B6]">
                  {docLang === 'ar' ? 'إيصال سداد رسمي' : 'OFFICIAL PAYMENT RECEIPT'}
                </div>
                <div className="flex items-center gap-1.5">
                  {copyType !== 'original' && (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-[10px] font-bold uppercase tracking-wider">
                      {copyMeta.badgeText}
                    </span>
                  )}
                  <span
                    className={`px-3 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide ${statusPillCls}`}
                  >
                    {receipt.status}
                  </span>
                </div>
                <div className="text-base font-extrabold font-mono text-slate-950 tracking-tight">
                  {receipt.receiptNumber}
                </div>
                <div className="text-[11px] text-slate-600">
                  {docLang === 'ar'
                    ? `التاريخ: ${dateStr} • الوقت: ${timeStr}`
                    : `Date: ${dateStr} • Time: ${timeStr}`}
                </div>
                {showQr && (
                  <div className="mt-0.5 p-1.5 rounded-lg border border-slate-300 bg-white">
                    <QRCodeSVG value={qrPayload} size={64} />
                  </div>
                )}
              </div>
            </div>

            {/* Billed To & Created By Summary Card */}
            <div className="print-avoid-break my-3.5 print:my-2.5 p-3.5 print:p-2.5 rounded-xl bg-slate-50 border border-slate-300/80 flex flex-nowrap items-start justify-between gap-4">
              <div className="space-y-0.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {docLang === 'ar' ? 'فاتورة إلى' : 'BILLED TO'}
                </div>
                {showEn && (
                  <div className="text-sm font-extrabold text-slate-950 pt-0.5">
                    {receipt.memberNameEn}
                  </div>
                )}
                {showAr && (
                  <div className="text-xs text-slate-700 font-semibold">
                    <span dir="rtl" className="inline-block">
                      {receipt.memberNameAr}
                    </span>
                  </div>
                )}
                <div className="text-[11px] text-slate-600 font-mono pt-0.5" dir="ltr">
                  ID: <strong className="text-slate-900">{receipt.memberCode}</strong> •{' '}
                  {receipt.memberPhone}
                </div>
                {(receipt.membershipStartDate || receipt.membershipEndDate) && (
                  <div className="pt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-white border border-[#00AEEF]/40 text-slate-700">
                      {docLang === 'ar' ? 'تاريخ البدء:' : 'Start:'}{' '}
                      <strong className="text-slate-950">
                        {receipt.membershipStartDate || '—'}
                      </strong>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-[#00AEEF]/40 text-slate-700">
                      {docLang === 'ar' ? 'تاريخ الانتهاء:' : 'End:'}{' '}
                      <strong className="text-slate-950">
                        {receipt.membershipEndDate || '—'}
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              <div className="text-end space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {docLang === 'ar' ? 'أصدر بواسطة وطريقة الدفع' : 'ISSUED BY & PAYMENT'}
                </div>
                <div className="text-xs font-bold text-slate-900">
                  {receipt.createdByName}
                </div>
                <div className="text-[11px] text-slate-600">
                  {dateStr} • {timeStr}
                </div>
                <div className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-white border border-slate-300 text-[11px] font-mono font-bold text-slate-900">
                  {paymentSummaryText}
                </div>
              </div>
            </div>

            {/* White-Paper Line Items Table Header */}
            <table className="w-full my-3 print:my-2 border-collapse rounded-lg overflow-hidden border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-slate-900 border-b border-slate-300 text-[11px] font-bold">
                  <th className="py-2 print:py-1.5 px-2.5 text-start w-10">#</th>
                  <th className="py-2 print:py-1.5 px-2.5 text-start">
                    {docLang === 'ar' ? 'التفاصيل' : 'Details'}
                  </th>
                  <th className="py-2 print:py-1.5 px-2.5 text-center w-16">{t.billing.qty}</th>
                  <th className="py-2 print:py-1.5 px-2.5 text-end w-28">
                    {docLang === 'ar' ? 'سعر الوحدة (د.ك)' : 'Unit price (KD)'}
                  </th>
                  <th className="py-2 print:py-1.5 px-2.5 text-end w-28">
                    {docLang === 'ar' ? 'المبلغ (د.ك)' : 'Amount (KD)'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {receipt.items.map((item, idx) => (
                  <tr key={item.id} className={idx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}>
                    <td className="py-2.5 print:py-1.5 px-2.5 font-mono text-slate-600 tabular-nums align-top">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 print:py-1.5 px-2.5 align-top">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-block px-2 py-0.5 rounded border border-[#00AEEF]/40 bg-[#00AEEF]/10 text-[9.5px] font-bold uppercase tracking-wide text-[#0077B6]">
                          {formatReceiptCategoryLabel(item.category, docLang)}
                        </span>
                        {showEn && (
                          <span className="font-bold text-slate-950 text-xs">
                            {item.descriptionEn}
                          </span>
                        )}
                      </div>
                      {showAr && (
                        <div
                          className={
                            docLang === 'ar'
                              ? 'font-bold text-slate-950 text-xs mt-0.5'
                              : 'text-[11px] text-slate-600 mt-0.5 ps-1'
                          }
                        >
                          <span dir="rtl" className="inline-block">
                            {item.descriptionAr}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 print:py-1.5 px-2.5 text-center font-mono tabular-nums align-top text-slate-800">
                      {item.quantity}
                    </td>
                    <td className="py-2.5 print:py-1.5 px-2.5 text-end font-mono tabular-nums align-top text-slate-800">
                      {item.unitPriceKwd.toFixed(3)}
                    </td>
                    <td className="py-2.5 print:py-1.5 px-2.5 text-end font-mono tabular-nums font-bold align-top text-slate-950">
                      {(item.quantity * item.unitPriceKwd).toFixed(3)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Payment Breakdown Card + Grand Total Executive Summary */}
            <div className="print-avoid-break flex flex-wrap justify-between items-stretch gap-4 mt-3 mb-3.5 print:mt-2 print:mb-2.5">
              <div className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 min-w-[235px] space-y-1.5 text-[11px]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200 pb-1">
                  {docLang === 'ar' ? 'تفاصيل الدفع' : 'PAYMENT BREAKDOWN'}
                </div>
                {paymentBreakdown.knetKwd > 0 && (
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-700 font-medium">
                      {docLang === 'ar' ? 'كي نت (أونلاين)' : 'KNET'}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-slate-950">
                      {formatKwd(paymentBreakdown.knetKwd, breakdownLang)}
                    </span>
                  </div>
                )}
                {paymentBreakdown.cashKwd > 0 && (
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-700 font-medium">
                      {docLang === 'ar' ? 'نقدي (كاش)' : 'Cash'}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-slate-950">
                      {formatKwd(paymentBreakdown.cashKwd, breakdownLang)}
                    </span>
                  </div>
                )}
                {paymentBreakdown.cardKwd > 0 && (
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-700 font-medium">
                      {docLang === 'ar' ? 'بطاقة بنكية' : 'Card'}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-slate-950">
                      {formatKwd(paymentBreakdown.cardKwd, breakdownLang)}
                    </span>
                  </div>
                )}
                {paymentBreakdown.bankTransferKwd > 0 && (
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-700 font-medium">
                      {docLang === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-slate-950">
                      {formatKwd(paymentBreakdown.bankTransferKwd, breakdownLang)}
                    </span>
                  </div>
                )}
                <div className="pt-1 border-t border-slate-200 flex justify-between gap-4 text-[10.5px]">
                  <span className="text-slate-600">
                    {docLang === 'ar' ? 'المبلغ المدفوع' : 'Amount Paid'}
                  </span>
                  <span className="font-mono font-bold text-emerald-700">
                    {formatKwd(receipt.paidAmountKwd, breakdownLang)}
                  </span>
                </div>
              </div>

              <div className="w-72 sm:w-80 print:w-72 space-y-1.5 text-xs ms-auto flex flex-col justify-between">
                <div className="space-y-1 px-1">
                  <div className="flex justify-between text-slate-600">
                    <span>{t.billing.subtotal}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {receipt.subtotalKwd.toFixed(3)} KWD
                    </span>
                  </div>
                  {receipt.discountKwd > 0 && (
                    <div
                      data-testid="receipt-a4-discount-row"
                      className="flex justify-between text-slate-700"
                    >
                      <span>
                        {t.billing.discount}
                        {receipt.discountReason ? ` (${receipt.discountReason})` : ''}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-amber-700">
                        - {receipt.discountKwd.toFixed(3)} KWD
                      </span>
                    </div>
                  )}
                  {receipt.taxAmountKwd > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>
                        {t.printStudio.taxLabel} ({receipt.taxRatePercent}%)
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {receipt.taxAmountKwd.toFixed(3)} KWD
                      </span>
                    </div>
                  )}
                  {receipt.lockerDepositKwd > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>{t.billing.lockerDeposit}</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {receipt.lockerDepositKwd.toFixed(3)} KWD
                      </span>
                    </div>
                  )}
                </div>

                <div className="px-3.5 py-2.5 rounded-xl bg-slate-100 text-slate-900 border-2 border-slate-900 flex justify-between items-baseline">
                  <span className="font-extrabold text-xs uppercase tracking-wide">
                    {docLang === 'ar' ? 'الإجمالي النهائي' : 'Grand Total'}
                  </span>
                  <span className="font-mono tabular-nums font-extrabold text-base text-[#0077B6]">
                    {receipt.grandTotalKwd.toFixed(3)} KWD
                  </span>
                </div>
              </div>
            </div>

            {receipt.remarks?.trim() && (
              <div
                data-testid="receipt-remarks-block"
                className="print-avoid-break my-3 print:my-2 p-3 print:p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1"
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {docLang === 'ar' ? 'ملاحظات' : 'REMARKS'}
                </div>
                <div className="text-xs font-medium text-slate-900 whitespace-pre-wrap break-words">
                  {receipt.remarks.trim()}
                </div>
              </div>
            )}

            {/* Amount in Words Box */}
            <div className="print-avoid-break my-3 print:my-2 p-3 print:p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {docLang === 'ar' ? 'المبلغ كتابةً' : 'AMOUNT IN WORDS'}
              </div>
              {showEn && (
                <div className="text-xs font-semibold text-slate-950">
                  In words (EN): {amountToWordsEn(receipt.grandTotalKwd)}
                </div>
              )}
              {showAr && (
                <div className="text-xs font-semibold text-slate-800 text-right" dir="rtl">
                  المبلغ كتابةً (AR): {amountToWordsAr(receipt.grandTotalKwd)}
                </div>
              )}
            </div>

            {/* Terms & Conditions + Official Stamp & Signature */}
            <div className="print-avoid-break mt-3 print:mt-2 pt-2.5 print:pt-2 border-t border-slate-200 grid grid-cols-12 gap-5 print:gap-4 items-end">
              <div className="col-span-8 space-y-1.5">
                {showTerms && (
                  <>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      {docLang === 'ar' ? 'الشروط والأحكام' : 'TERMS & CONDITIONS'}
                    </div>
                    {showEn && (
                      <div className="space-y-0.5 text-[10.5px] text-slate-600 leading-snug">
                        {termsEnLines.map((line, i) => (
                          <div key={i}>
                            {i + 1}. {line}
                          </div>
                        ))}
                      </div>
                    )}
                    {showAr && (
                      <div
                        dir="rtl"
                        className="space-y-0.5 text-[10.5px] text-slate-600 leading-snug pt-0.5"
                      >
                        {termsArLines.map((line, i) => (
                          <div key={i}>
                            {toArabicOrdinal(i + 1)}. {line}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="col-span-4 flex flex-col items-end justify-between gap-4 print:gap-3">
                {showStampOverride && snap.showStamp ? (
                  <div
                    title={snap.stampLabel}
                    className="px-3 py-1.5 rounded-lg border-2 border-[#0077B6] bg-[#00AEEF]/5 text-center shadow-xs"
                  >
                    <div className="text-[8px] font-bold uppercase tracking-widest text-slate-500">
                      {docLang === 'ar' ? 'الختم الرسمي' : 'OFFICIAL STAMP'}
                    </div>
                    <div className="text-[10px] font-mono font-extrabold text-[#0077B6] uppercase tracking-wider mt-0.5">
                      {snap.stampLabel}
                    </div>
                  </div>
                ) : (
                  <div className="h-6" />
                )}

                <div className="w-full max-w-[190px] text-end">
                  <div className="text-xs font-bold text-slate-900 mb-1">
                    {snap.signatureName}
                  </div>
                  <div className="border-t border-slate-400 pt-1 text-[10.5px] font-medium text-slate-600">
                    {primaryAr ? 'التوقيع المعتمد' : 'Authorised signature'}
                  </div>
                </div>
              </div>
            </div>

            {/* Minimal Centered Footer */}
            <div className="print-avoid-break mt-4 print:mt-3 pt-2.5 print:pt-2 border-t border-slate-200 text-center space-y-0.5">
              <div className="text-[11px] font-semibold text-slate-800">
                {primaryAr
                  ? snap.receiptFooterAr
                  : snap.receiptFooterEn || `Thank you for training with ${snap.gymNameEn}!`}
              </div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {docLang === 'ar' ? 'إيصال صادر آلياً' : 'COMPUTER GENERATED RECEIPT'}
              </div>
              <div className="text-[10px] text-slate-500 font-mono">
                {primaryAr ? snap.gymNameAr : snap.gymNameEn} — {dateStr} • {timeStr} —{' '}
                {receipt.createdByName}
              </div>
            </div>
          </div>
        </div>
      )}
    </PrintPreviewShell>
  );
}
