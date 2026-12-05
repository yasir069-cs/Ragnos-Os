import React, { useMemo, useState } from 'react';
import { BarChart2, Download, FileText, LayoutGrid, Stamp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { getTranslations } from '../../i18n/translations';
import {
  aggregateReceiptTransparency,
  computeAnnualRevenueBreakdown,
  computeQuarterlyRevenueBreakdown,
  formatCsvCell,
  formatKnetCardLabel,
  formatKwd,
  formatPaymentBreakdownText,
  getKuwaitTodayIso,
  getKuwaitDateFromTimestamp,
  isGymBillingReceipt,
  isTimestampInKuwaitDay,
  summarizeKnetCards,
} from '../../lib/gymCalculations';
import { buildLockerReport } from '../../lib/modules4to10';
import {
  computeChartBreakdown,
  isNumericOrCurrencyCell,
  resolveDocDirection,
  type PrintDocLanguage,
  type ReportDensity,
} from '../../lib/printFormatting';
import { useRagnosStore } from '../../stores/useRagnosStore';
import {
  PrintFooterSignoff,
  PrintLetterhead,
  PrintPreviewShell,
  useDynamicPageStyle,
} from '../shared/PrintSheetPrimitives';

type ReportTab =
  | 'dailyCollection'
  | 'monthlyRevenue'
  | 'quarterlyRevenue'
  | 'annualRevenue'
  | 'attendanceReport'
  | 'membershipSales'
  | 'planWiseSales'
  | 'newAdmissions'
  | 'expiredMemberships'
  | 'lockerReport'
  | 'inventoryReport';

export function ReportsModule() {
  const {
    language,
    auth,
    settings,
    members,
    plans,
    receipts: allReceipts,
    attendance,
    inventory,
    lockers,
    lockerAssignments,
  } = useRagnosStore();
  const receipts = useMemo(() => allReceipts.filter(isGymBillingReceipt), [allReceipts]);
  const t = getTranslations(language);
  const isAr = language === 'ar';

  const todayIso = getKuwaitTodayIso();
  const [activeReport, setActiveReport] = useState<ReportTab>('dailyCollection');
  const [fromDate, setFromDate] = useState(`${todayIso.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(todayIso);
  const [selectedYear, setSelectedYear] = useState(todayIso.slice(0, 4));
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [density, setDensity] = useState<ReportDensity>('standard');
  const [docLang, setDocLang] = useState<PrintDocLanguage>('bilingual');
  const [showKpis, setShowKpis] = useState(true);
  const [showBreakdown, setShowBreakdown] = useState(true);
  const [showStampSig, setShowStampSig] = useState(true);

  const isDailyCollection = activeReport === 'dailyCollection';
  const isAnnualOrQuarterly =
    activeReport === 'quarterlyRevenue' || activeReport === 'annualRevenue';

  const availableYears = useMemo(() => {
    const years = new Set<string>([todayIso.slice(0, 4), '2025']);
    receipts.forEach((r) => {
      const y = getKuwaitDateFromTimestamp(r.createdAt).slice(0, 4);
      if (/^\d{4}$/.test(y)) years.add(y);
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [receipts, todayIso]);

  const liveClubLocation =
    (language === 'ar' ? settings.addressAr : settings.addressEn)?.trim() ||
    (language === 'ar' ? 'الكويت' : 'Kuwait');

  const activePeriodText = isDailyCollection
    ? todayIso
    : isAnnualOrQuarterly
      ? `${selectedYear}-01-01 → ${selectedYear}-12-31`
      : `${fromDate} → ${toDate}`;

  useDynamicPageStyle(
    pdfPreviewOpen,
    orientation === 'landscape' ? 'a4-landscape' : 'a4-portrait'
  );

  const reportTabs: Array<{ id: ReportTab; label: string }> = [
    { id: 'dailyCollection', label: t.reports.dailyCollection },
    { id: 'monthlyRevenue', label: t.reports.monthlyRevenue },
    { id: 'quarterlyRevenue', label: t.reports.quarterlyRevenue },
    { id: 'annualRevenue', label: t.reports.annualRevenue },
    { id: 'attendanceReport', label: t.reports.attendanceReport },
    { id: 'membershipSales', label: t.reports.membershipSales },
    { id: 'planWiseSales', label: t.reports.planWiseSales },
    { id: 'newAdmissions', label: t.reports.newAdmissions },
    { id: 'expiredMemberships', label: t.reports.expiredMemberships },
    {
      id: 'lockerReport',
      label: language === 'ar' ? 'تقرير الخزائن' : 'Locker Report',
    },
    { id: 'inventoryReport', label: t.reports.inventoryReport },
  ];

  const lockerReport = useMemo(
    () =>
      buildLockerReport({
        lockers,
        assignments: lockerAssignments,
        receipts,
        fromDate,
        toDate,
      }),
    [lockers, lockerAssignments, receipts, fromDate, toDate]
  );

  const activeReportLabel =
    reportTabs.find((x) => x.id === activeReport)?.label ?? t.reports.title;

  const isFinancialReport =
    activeReport === 'dailyCollection' ||
    activeReport === 'monthlyRevenue' ||
    activeReport === 'quarterlyRevenue' ||
    activeReport === 'annualRevenue' ||
    activeReport === 'membershipSales';

  const scopedFinancialReceipts = useMemo(() => {
    if (!isFinancialReport) return [];
    if (isDailyCollection) {
      return receipts.filter(
        (r) => r.status !== 'CANCELLED' && isTimestampInKuwaitDay(r.createdAt, todayIso)
      );
    }
    if (isAnnualOrQuarterly) {
      return receipts.filter(
        (r) => r.status !== 'CANCELLED' && getKuwaitDateFromTimestamp(r.createdAt).slice(0, 4) === selectedYear
      );
    }
    return receipts.filter((r) => {
      if (r.status === 'CANCELLED') return false;
      const d = getKuwaitDateFromTimestamp(r.createdAt);
      if (d < fromDate || d > toDate) return false;
      return activeReport !== 'membershipSales' || r.purpose === 'membership' || r.purpose === 'renewal' ||
        r.purpose === 'upgrade' || r.items.some((item) => item.category === 'membership');
    });
  }, [activeReport, isFinancialReport, isDailyCollection, isAnnualOrQuarterly, receipts, todayIso, selectedYear, fromDate, toDate]);

  const transparency = useMemo(
    () => aggregateReceiptTransparency(scopedFinancialReceipts),
    [scopedFinancialReceipts]
  );

  const knetCards = useMemo(() => summarizeKnetCards(scopedFinancialReceipts), [scopedFinancialReceipts]);
  const knetReportRows = [
    [formatKnetCardLabel('mastercard', language), knetCards.mastercard],
    [formatKnetCardLabel('visa', language), knetCards.visa],
    [isAr ? 'كي نت بدون نوع بطاقة' : 'KNET (Unclassified)', knetCards.unclassified],
  ] as const;

  const resolveReceiptSourceLabel = (r: (typeof receipts)[number]): string => {
    if (r.visitorId) return t.reports.sourceVisitor;
    const cats = new Set(r.items.map((it) => it.category));
    if (cats.has('academy')) return t.reports.sourceAcademy;
    if (cats.has('pt')) return t.reports.sourcePt;
    if (cats.has('membership')) return t.reports.sourceMembership;
    if (cats.has('locker') || r.lockerDepositKwd > 0) return t.reports.sourceLocker;
    if (cats.has('admission_fee')) return t.reports.sourceVisitor;
    if (cats.has('protein') || cats.has('creatine') || r.items.some((it) => it.inventoryItemId)) {
      return t.reports.sourceInventory;
    }
    return t.reports.sourceOther;
  };

  const reportData = useMemo(() => {
    const validReceipts = receipts.filter((r) => {
      if (r.status === 'CANCELLED') return false;
      const d = getKuwaitDateFromTimestamp(r.createdAt);
      return d >= fromDate && d <= toDate;
    });

    if (activeReport === 'dailyCollection') {
      const todayRecs = scopedFinancialReceipts;
      return {
        columns: [
          t.billing.receiptNo,
          t.billing.member,
          t.reports.revenueSourceCol,
          t.billing.paymentBreakdown,
          t.billing.paidAmount,
          t.common.status,
        ],
        rows: todayRecs.map((r) => [
          r.receiptNumber,
          language === 'ar' ? r.memberNameAr : r.memberNameEn,
          resolveReceiptSourceLabel(r),
          formatPaymentBreakdownText(r, language),
          formatKwd(r.paidAmountKwd, language),
          r.status,
        ]),
        chart: todayRecs.map((r) => ({ name: r.receiptNumber, value: r.paidAmountKwd })),
        totalLabel: formatKwd(
          todayRecs.reduce((s, r) => s + r.paidAmountKwd, 0),
          language
        ),
      };
    }

    if (activeReport === 'quarterlyRevenue') {
      const qData = computeQuarterlyRevenueBreakdown(receipts, selectedYear);
      return {
        columns: [
          t.reports.period,
          t.reports.receiptCount,
          t.billing.paymentChannelKnet,
          formatKnetCardLabel('mastercard', language),
          formatKnetCardLabel('visa', language),
          t.billing.paymentChannelCash,
          t.billing.paymentChannelCard,
          t.billing.paymentChannelBank,
          t.reports.summaryTotal,
          t.reports.revenueShare,
        ],
        rows: qData.rows.map((r) => [
          language === 'ar' ? r.labelAr : r.labelEn,
          String(r.receiptCount),
          formatKwd(r.knetKwd, language),
          formatKwd(r.knetCards.mastercard, language),
          formatKwd(r.knetCards.visa, language),
          formatKwd(r.cashKwd, language),
          formatKwd(r.cardKwd, language),
          formatKwd(r.bankTransferKwd, language),
          formatKwd(r.totalKwd, language),
          `${r.sharePercent}%`,
        ]),
        chart: qData.rows.map((r) => ({
          name: r.key.split('-')[0],
          value: r.totalKwd,
        })),
        totalLabel: formatKwd(qData.totalKwd, language),
      };
    }

    if (activeReport === 'annualRevenue') {
      const aData = computeAnnualRevenueBreakdown(receipts, selectedYear);
      return {
        columns: [
          t.reports.period,
          t.reports.receiptCount,
          t.billing.paymentChannelKnet,
          formatKnetCardLabel('mastercard', language),
          formatKnetCardLabel('visa', language),
          t.billing.paymentChannelCash,
          t.billing.paymentChannelCard,
          t.billing.paymentChannelBank,
          t.reports.summaryTotal,
          t.reports.revenueShare,
        ],
        rows: aData.rows.map((r) => [
          language === 'ar' ? r.labelAr : r.labelEn,
          String(r.receiptCount),
          formatKwd(r.knetKwd, language),
          formatKwd(r.knetCards.mastercard, language),
          formatKwd(r.knetCards.visa, language),
          formatKwd(r.cashKwd, language),
          formatKwd(r.cardKwd, language),
          formatKwd(r.bankTransferKwd, language),
          formatKwd(r.totalKwd, language),
          `${r.sharePercent}%`,
        ]),
        chart: aData.rows.map((r) => ({
          name:
            language === 'ar'
              ? r.labelAr.split(' ')[0]
              : r.labelEn.split(' ')[0].slice(0, 3),
          value: r.totalKwd,
        })),
        totalLabel: formatKwd(aData.totalKwd, language),
      };
    }

    if (activeReport === 'monthlyRevenue' || activeReport === 'membershipSales') {
      return {
        columns: [
          t.billing.receiptNo,
          t.billing.member,
          t.reports.revenueSourceCol,
          t.billing.paymentBreakdown,
          t.billing.paidAmount,
          t.common.status,
        ],
        rows: scopedFinancialReceipts.map((r) => [
          r.receiptNumber,
          language === 'ar' ? r.memberNameAr : r.memberNameEn,
          resolveReceiptSourceLabel(r),
          formatPaymentBreakdownText(r, language),
          formatKwd(r.paidAmountKwd, language),
          r.status,
        ]),
        chart: scopedFinancialReceipts.map((r) => ({ name: r.receiptNumber, value: r.paidAmountKwd })),
        totalLabel: formatKwd(
          scopedFinancialReceipts.reduce((s, r) => s + r.paidAmountKwd, 0),
          language
        ),
      };
    }

    if (activeReport === 'attendanceReport') {
      const filteredAtt = attendance.filter(
        (a) => a.status !== 'cancelled' && a.date >= fromDate && a.date <= toDate
      );
      const countByDate = new Map<string, number>();
      for (const rec of filteredAtt) {
        countByDate.set(rec.date, (countByDate.get(rec.date) || 0) + 1);
      }
      const chart = Array.from(countByDate.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, count]) => ({ name: date, value: count }));
      return {
        columns: [
          t.members.memberCode,
          t.billing.member,
          t.reports.attendanceDate,
          t.attendance.checkInTime,
          t.common.status,
        ],
        rows: filteredAtt.map((a) => [
          a.memberCode,
          language === 'ar' ? a.memberNameAr : a.memberNameEn,
          a.date,
          a.checkInTime,
          t.attendance.checkedInStatus,
        ]),
        chart,
        totalLabel: String(filteredAtt.length),
      };
    }

    if (activeReport === 'planWiseSales') {
      const planRows = plans.map((p) => {
        const subs = members.filter((m) => m.planId === p.id).length;
        return {
          name: language === 'ar' ? p.nameAr : p.nameEn,
          subs,
          estRevenue: subs * p.priceKwd,
        };
      });
      return {
        columns: [t.members.plan, t.plans.subscribers, t.dashboard.monthlyRevenue],
        rows: planRows.map((pr) => [pr.name, String(pr.subs), formatKwd(pr.estRevenue, language)]),
        chart: planRows.map((pr) => ({ name: pr.name, value: pr.estRevenue })),
        totalLabel: formatKwd(
          planRows.reduce((s, p) => s + p.estRevenue, 0),
          language
        ),
      };
    }

    if (activeReport === 'newAdmissions') {
      const adm = members.filter((m) => m.createdAt >= fromDate && m.createdAt <= toDate);
      return {
        columns: [t.members.memberCode, t.billing.member, t.members.gender, t.members.startDate],
        rows: adm.map((m) => [
          m.memberCode,
          language === 'ar' ? m.fullNameAr : m.fullNameEn,
          t.common[m.gender],
          m.startDate,
        ]),
        chart: [
          { name: t.common.men, value: adm.filter((m) => m.gender === 'men').length },
        ],
        totalLabel: String(adm.length),
      };
    }

    if (activeReport === 'expiredMemberships') {
      const exp = members.filter((m) => m.status === 'expired');
      return {
        columns: [t.members.memberCode, t.billing.member, t.members.phone, t.members.endDate],
        rows: exp.map((m) => [
          m.memberCode,
          language === 'ar' ? m.fullNameAr : m.fullNameEn,
          m.phone,
          m.endDate,
        ]),
        chart: [{ name: t.common.expired, value: exp.length }],
        totalLabel: String(exp.length),
      };
    }

    if (activeReport === 'lockerReport') {
      const collected = new Map<string, number>();
      for (const row of lockerReport.rows) {
        collected.set(row.lockerNumber, (collected.get(row.lockerNumber) || 0) + row.collectedKwd);
      }
      const chart = Array.from(collected, ([name, value]) => ({ name, value }));
      return {
        columns: [
          t.billing.receiptNo,
          t.lockers.lockerNo,
          t.billing.member,
          language === 'ar' ? 'الخطة' : 'Plan',
          language === 'ar' ? 'فترة الإيجار' : 'Rental Dates',
          language === 'ar' ? 'الرسوم' : 'Fee',
          t.billing.discount,
          language === 'ar' ? 'الصافي المحصّل' : 'Collected',
          t.billing.paymentMethod,
        ],
        rows: lockerReport.rows.map((r) => [
          r.receiptNumber || '—',
          `#${r.lockerNumber}`,
          `${r.memberCode} · ${language === 'ar' ? r.memberNameAr : r.memberNameEn}`,
          language === 'ar' ? r.planNameAr : r.planNameEn,
          `${r.startDate} → ${r.endDate}`,
          formatKwd(r.grossKwd, language),
          r.discountKwd > 0 ? `- ${formatKwd(r.discountKwd, language)}` : formatKwd(0, language),
          formatKwd(r.collectedKwd, language),
          language === 'ar' ? r.paymentMethodLabelAr : r.paymentMethodLabelEn,
        ]),
        chart:
          chart.length > 0
            ? chart
            : [
                { name: language === 'ar' ? 'محجوزة' : 'Occupied', value: lockerReport.occupiedCount },
                { name: language === 'ar' ? 'متاحة' : 'Available', value: lockerReport.availableCount },
                { name: language === 'ar' ? 'صيانة' : 'Maintenance', value: lockerReport.maintenanceCount },
              ],
        totalLabel: formatKwd(lockerReport.netCollectionsKwd, language),
      };
    }

    // inventoryReport (Module 8 — Stock quantities ONLY, zero prices or monetary valuation)
    const totalUnits = inventory.reduce((s, i) => s + i.stock, 0);
    return {
      columns: [
        t.inventory.sku,
        t.billing.description,
        t.inventory.category,
        language === 'ar' ? 'الكمية المتوفرة' : 'Qty On Hand',
        language === 'ar' ? 'حد التنبيه' : 'Low Threshold',
        t.common.status,
        t.inventory.batch,
        language === 'ar' ? 'تاريخ الانتهاء' : 'Expiry Date',
      ],
      rows: inventory.map((i) => [
        i.sku,
        language === 'ar' ? i.nameAr : i.nameEn,
        i.category,
        String(i.stock),
        String(i.lowStockThreshold),
        i.stock <= 0
          ? language === 'ar'
            ? 'نفد المخزون'
            : 'Out of Stock'
          : i.stock <= i.lowStockThreshold
            ? t.inventory.lowStock
            : language === 'ar'
              ? 'متوفر'
              : 'In Stock',
        i.batchNumber || '—',
        i.expiryDate || '—',
      ]),
      chart: inventory.map((i) => ({ name: i.sku, value: i.stock })),
      totalLabel: `${totalUnits} ${language === 'ar' ? 'وحدة' : 'units'}`,
    };
  }, [activeReport, fromDate, toDate, selectedYear, receipts, scopedFinancialReceipts, attendance, plans, members, inventory, lockerReport, language, t]);

  const handleExportCsv = () => {
    const header = reportData.columns.map(formatCsvCell).join(',');
    const body = reportData.rows.map((r) => r.map(formatCsvCell).join(',')).join('\n');
    const csv = `\uFEFF${header}\n${body}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ragnos-${activeReport}-${todayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(
      language === 'ar' ? 'تم تصدير التقرير بصيغة CSV' : `Exported ${activeReport}.csv`
    );
  };

  const chartTick = { fontSize: 12, fill: 'var(--desk-muted)' };

  return (
    <div className="space-y-6">
      <div className="desk-module-header no-print">
        <div>
          <h1 className="desk-heading">{t.reports.title}</h1>
          <p className="desk-caption">
            {liveClubLocation} · {reportData.rows.length} {isAr ? 'سجل' : reportData.rows.length === 1 ? 'row' : 'rows'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="desk-control text-sm whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-[#16A34A]" />
            <span>{t.common.exportCsv}</span>
          </button>
          <button
            type="button"
            onClick={() => setPdfPreviewOpen(true)}
            data-testid="open-report-pdf-btn"
            className="desk-primary text-sm whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>{t.common.exportPdf}</span>
          </button>
        </div>
      </div>

      {/* Report Selector & Date Range */}
      <div className="desk-panel p-4 space-y-3 no-print">
        <div className="flex flex-wrap gap-1">
          {reportTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveReport(tab.id)}
              aria-pressed={activeReport === tab.id}
              className="desk-choice whitespace-nowrap"
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-desk-line pt-3 text-sm">
          {isDailyCollection ? (
            <div className="flex items-center gap-2 text-desk-muted">
              {isAr ? 'تاريخ الكويت' : 'Kuwait date'}
              <time className="font-mono text-xs tabular-nums" dateTime={todayIso} dir="ltr">{todayIso}</time>
            </div>
          ) : isAnnualOrQuarterly ? (
            <label className="flex items-center gap-2">
              <span className="text-slate-500 font-medium">{t.reports.fiscalYear}</span>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                data-testid="report-fiscal-year-select"
                className="desk-field font-mono font-semibold"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label className="flex items-center gap-2">
                <span className="text-slate-500">{t.reports.fromDate}</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="desk-field font-mono"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="text-slate-500">{t.reports.toDate}</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="desk-field font-mono"
                />
              </label>
            </>
          )}
        </div>
      </div>

      {/* Inline Report Body */}
      <div className={`${pdfPreviewOpen ? 'no-print' : 'print-area'} space-y-4`}>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="desk-panel p-5 flex flex-col justify-center">
            <div className="text-xs text-desk-muted">
              {activeReportLabel}
            </div>
            <div
              data-testid="report-summary-total"
              className="mt-2 font-mono text-2xl font-medium tabular-nums text-desk-accent"
            >
              {reportData.totalLabel}
            </div>
            <div className="mt-1 text-xs text-desk-muted tabular-nums">
              <bdi dir="ltr">{activePeriodText}</bdi>
            </div>
            {isFinancialReport && (
              <div
                data-testid="report-kpi-channels"
                className="mt-4 space-y-2 border-t border-desk-line pt-3 text-xs tabular-nums"
              >
                <div className="flex justify-between">
                  <span className="text-desk-muted">{t.billing.paymentChannelKnet}:</span>
                  <span className="font-mono font-medium text-desk-ink">
                    {formatKwd(transparency.channels.knetKwd, language)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-desk-muted">{t.billing.paymentChannelCash}:</span>
                  <span className="font-mono font-medium text-desk-ink">
                    {formatKwd(transparency.channels.cashKwd, language)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-desk-muted">{t.billing.paymentChannelCard}:</span>
                  <span className="font-mono font-medium text-desk-ink">
                    {formatKwd(transparency.channels.cardKwd, language)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-desk-muted">{t.billing.paymentChannelBank}:</span>
                  <span className="font-mono font-medium text-desk-ink">
                    {formatKwd(transparency.channels.bankTransferKwd, language)}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-2 desk-panel p-5 no-print">
            {reportData.chart.length > 0 ? (
              <div dir="ltr" className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reportData.chart}>
                    <CartesianGrid vertical={false} stroke="var(--desk-line)" />
                    <XAxis
                      dataKey="name"
                      interval={isAnnualOrQuarterly ? 0 : 'preserveEnd'}
                      tick={chartTick}
                      axisLine={false}
                      tickLine={false}
                      reversed={isAr}
                    />
                    <YAxis tick={chartTick} axisLine={false} tickLine={false} orientation={isAr ? 'right' : 'left'} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--desk-panel)',
                        borderColor: 'var(--desk-line)',
                        borderRadius: 8,
                        color: 'var(--desk-ink)',
                        fontSize: 13,
                      }}
                      itemStyle={{ color: 'var(--desk-ink)' }}
                    />
                    <Bar dataKey="value" fill="var(--desk-fill)" maxBarSize={48} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="grid min-h-56 place-items-center text-sm text-desk-muted">{t.common.emptyTitle}</div>
            )}
          </div>
        </div>

        {isFinancialReport && (
          <div
            data-testid="report-transparency-panel"
            className="grid grid-cols-1 lg:grid-cols-2 gap-4"
          >
            {/* Payment Channel Transparency */}
            <div className="desk-panel p-4 space-y-2.5 text-desk-ink">
              <div className="flex items-center justify-between text-sm font-medium text-desk-ink">
                <span>{t.reports.revenueChannels}</span>
                <span className="font-mono text-desk-accent">
                  {formatKwd(transparency.channels.totalKwd, language)}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {(
                  [
                    [t.billing.paymentChannelKnet, transparency.channels.knetKwd],
                    [t.billing.paymentChannelCash, transparency.channels.cashKwd],
                    [t.billing.paymentChannelCard, transparency.channels.cardKwd],
                    [t.billing.paymentChannelBank, transparency.channels.bankTransferKwd],
                  ] as const
                ).map(([label, val]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-desk-line bg-desk-nav p-2.5"
                  >
                    <div className="flex min-h-8 items-center text-xs leading-snug text-desk-muted">
                      {label}
                    </div>
                    <div className="mt-1 font-mono font-medium tabular-nums text-desk-ink">
                      {formatKwd(val, language)}
                    </div>
                  </div>
                ))}
              </div>
              <dl className="space-y-2 border-t border-desk-line pt-3 text-xs" aria-label={isAr ? 'تفاصيل بطاقات كي نت' : 'KNET card totals'}>
                {knetReportRows.map(([label, amount]) => (
                  <div key={label} className="flex justify-between gap-2">
                    <dt className="text-desk-muted">{label}</dt>
                    <dd className="font-mono font-medium tabular-nums">{formatKwd(amount, language)}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Sources of Income (Gross / Discount / Net) */}
            <div className="desk-panel p-4 space-y-2.5 text-desk-ink">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-desk-ink">
                <span>{t.reports.incomeSourcesTitle}</span>
                <span className="font-mono text-desk-muted">
                  {transparency.receiptCount} {t.reports.receiptCount} · {t.reports.reconcilesToChannels}:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {formatKwd(transparency.totalNetKwd, language)}
                  </strong>
                </span>
              </div>
              <div className="overflow-x-auto">
                <table
                  data-testid="report-income-sources-table"
                  className="desk-table"
                >
                  <thead>
                    <tr className="desk-table-head">
                      <th scope="col" className="py-1.5 px-2 text-start">{t.reports.revenueSourceCol}</th>
                      <th scope="col" className="py-1.5 px-2 text-end">{t.reports.grossCol}</th>
                      <th scope="col" className="py-1.5 px-2 text-end">{t.reports.discountCol}</th>
                      <th scope="col" className="py-1.5 px-2 text-end">{t.reports.netCol}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-desk-line">
                    {transparency.sourceDetails.map((row) => {
                      const label =
                        row.key === 'membership'
                          ? t.reports.sourceMembership
                          : row.key === 'pt'
                            ? t.reports.sourcePt
                            : row.key === 'locker'
                              ? t.reports.sourceLocker
                              : row.key === 'academy'
                                ? t.reports.sourceAcademy
                                : row.key === 'visitor'
                                  ? t.reports.sourceVisitor
                                  : row.key === 'inventory'
                                    ? t.reports.sourceInventory
                                    : t.reports.sourceOther;
                      return (
                        <tr key={row.key} data-testid={`income-source-row-${row.key}`}>
                          <td className="py-1.5 px-2 font-medium text-slate-800 dark:text-slate-200">
                            {label}
                          </td>
                          <td className="py-1.5 px-2 text-end font-mono tabular-nums text-desk-secondary">
                            {formatKwd(row.grossKwd, language)}
                          </td>
                          <td className="py-1.5 px-2 text-end font-mono tabular-nums text-amber-600 dark:text-amber-400">
                            {row.discountKwd > 0 ? `- ${formatKwd(row.discountKwd, language)}` : formatKwd(0, language)}
                          </td>
                          <td className="py-1.5 px-2 text-end font-mono tabular-nums font-bold text-desk-ink">
                            {formatKwd(row.netKwd, language)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-desk-line font-bold text-desk-ink">
                      <td className="py-2 px-2 text-start">{t.reports.totalRowLabel}</td>
                      <td className="py-2 px-2 text-end font-mono tabular-nums">
                        {formatKwd(transparency.totalGrossKwd, language)}
                      </td>
                      <td className="py-2 px-2 text-end font-mono tabular-nums text-amber-600 dark:text-amber-400">
                        {transparency.totalDiscountKwd > 0
                          ? `- ${formatKwd(transparency.totalDiscountKwd, language)}`
                          : formatKwd(0, language)}
                      </td>
                      <td
                        data-testid="income-sources-net-total"
                        className="py-2 px-2 text-end font-mono tabular-nums text-[#00AEEF]"
                      >
                        {formatKwd(transparency.totalNetKwd, language)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeReport === 'lockerReport' && (
          <div
            data-testid="locker-report-summary"
            className="grid grid-cols-2 sm:grid-cols-5 gap-3"
          >
            <div className="desk-panel p-4">
              <div className="text-[11px] text-slate-500">
                {language === 'ar' ? 'إجمالي الخزائن' : 'Total Lockers'}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1">
                {lockerReport.totalLockers}
              </div>
            </div>
            <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-desk-panel p-4">
              <div className="text-[11px] text-slate-500">
                {language === 'ar' ? 'محجوزة / نسبة الإشغال' : 'Occupied · Occupancy'}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1 text-red-600 dark:text-red-400">
                {lockerReport.occupiedCount} ({lockerReport.occupancyRatePercent}%)
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-desk-panel p-4">
              <div className="text-[11px] text-slate-500">
                {language === 'ar' ? 'متاحة' : 'Available'}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
                {lockerReport.availableCount}
              </div>
            </div>
            <div className="rounded-2xl border border-orange-200 dark:border-orange-900/50 bg-desk-panel p-4">
              <div className="text-[11px] text-slate-500">
                {language === 'ar' ? 'صيانة' : 'Maintenance'}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1 text-orange-600 dark:text-orange-400">
                {lockerReport.maintenanceCount}
              </div>
            </div>
            <div className="rounded-2xl border border-[#00AEEF]/40 bg-desk-panel p-4">
              <div className="text-[11px] text-slate-500">
                {language === 'ar'
                  ? 'تحصيلات إيجار الخزائن (متطابق مع الإيرادات)'
                  : 'Locker Rental Collections'}
              </div>
              <div
                data-testid="locker-report-net-collections"
                className="text-xl font-bold font-mono tabular-nums mt-1 text-[#00AEEF]"
              >
                {formatKwd(lockerReport.netCollectionsKwd, language)}
              </div>
            </div>
          </div>
        )}

        <div className="desk-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="desk-table-head">
                  {reportData.columns.map((col, idx) => (
                    <th key={idx} scope="col" className="py-3 px-4 text-start">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-desk-line text-xs">
                {reportData.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={reportData.columns.length}
                      className="py-8 text-center text-slate-500"
                    >
                      {t.common.emptyTitle}
                    </td>
                  </tr>
                ) : (
                  reportData.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-desk-raised">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="py-3 px-4 font-mono tabular-nums">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Official A4 PDF & Print Preview Studio */}
      {pdfPreviewOpen && (() => {
        const docDir = resolveDocDirection(docLang, language);
        const primaryAr = docLang === 'ar' || (docLang === 'bilingual' && language === 'ar');
        const breakdownRows = computeChartBreakdown(reportData.chart, 6);
        const maxBreakdownVal = breakdownRows.reduce((m, r) => Math.max(m, r.value), 0) || 1;
        const reportRef = `REP-${activeReport.slice(0, 6).toUpperCase()}-${todayIso.replace(/-/g, '')}`;
        const cellPad = density === 'compact' ? 'py-1.5 px-2.5 text-[11px]' : 'py-2.5 px-3 text-xs';
        const enReports = getTranslations('en').reports as Record<string, string>;
        const arReports = getTranslations('ar').reports as Record<string, string>;
        const enTitle =
          activeReport === 'lockerReport' ? 'Locker Report' : (enReports[activeReport] ?? activeReport);
        const arTitle =
          activeReport === 'lockerReport' ? 'تقرير الخزائن' : (arReports[activeReport] ?? activeReport);

        const toolbarControls = (
          <>
            {/* Page Orientation */}
            <div className="desk-choices">
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                data-testid="report-orientation-portrait-btn"
                aria-pressed={orientation === 'portrait'}
                className="desk-choice"
              >
                {t.printStudio.portrait}
              </button>
              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                data-testid="report-orientation-landscape-btn"
                aria-pressed={orientation === 'landscape'}
                className="desk-choice"
              >
                {t.printStudio.landscape}
              </button>
            </div>

            {/* Row Density */}
            <div className="desk-choices">
              <button
                type="button"
                onClick={() => setDensity('standard')}
                aria-pressed={density === 'standard'}
                className="desk-choice"
              >
                {t.printStudio.standard}
              </button>
              <button
                type="button"
                onClick={() => setDensity('compact')}
                aria-pressed={density === 'compact'}
                className="desk-choice"
              >
                {t.printStudio.compact}
              </button>
            </div>

            {/* Document Language */}
            <label className="inline-flex items-center gap-1.5 text-[11px] text-desk-secondary">
              <span>{t.printStudio.docLanguage}:</span>
              <select
                value={docLang}
                onChange={(e) => setDocLang(e.target.value as PrintDocLanguage)}
                data-testid="report-doc-lang-select"
                className="desk-field font-medium"
              >
                <option value="bilingual">{t.printStudio.bilingual}</option>
                <option value="en">{t.printStudio.englishOnly}</option>
                <option value="ar">{t.printStudio.arabicOnly}</option>
              </select>
            </label>

            {/* Section Visibility Toggles */}
            <div className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
              <button
                type="button"
                onClick={() => setShowKpis((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                  showKpis
                    ? 'border-[#00AEEF]/60 bg-[#00AEEF]/10 text-desk-accent'
                    : 'border-desk-line text-slate-500'
                }`}
              >
                <LayoutGrid className="h-3 w-3" />
                <span>{t.printStudio.showKpis}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBreakdown((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                  showBreakdown
                    ? 'border-[#00AEEF]/60 bg-[#00AEEF]/10 text-desk-accent'
                    : 'border-desk-line text-slate-500'
                }`}
              >
                <BarChart2 className="h-3 w-3" />
                <span>{t.printStudio.showBreakdown}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowStampSig((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                  showStampSig
                    ? 'border-[#00AEEF]/60 bg-[#00AEEF]/10 text-desk-accent'
                    : 'border-desk-line text-slate-500'
                }`}
              >
                <Stamp className="h-3 w-3" />
                <span>{t.printStudio.showStampSig}</span>
              </button>
            </div>
          </>
        );

        return (
          <PrintPreviewShell
            title={`${t.reports.pdfPreview} · ${activeReportLabel}`}
            subtitle={`${orientation === 'landscape' ? t.printStudio.landscape : t.printStudio.portrait} · ${activePeriodText}`}
            onClose={() => setPdfPreviewOpen(false)}
            downloadLabel={t.printStudio.downloadPdf}
            downloadTestId="download-report-pdf-btn"
            printLabel={t.printStudio.printSheet}
            printTestId="print-report-pdf-btn"
            preset={orientation === 'landscape' ? 'a4-landscape' : 'a4-portrait'}
            pdfFilename={`${settings.gymNameEn}-${reportRef}`}
            language={language}
            toolbarControls={toolbarControls}
            maxWidth={orientation === 'landscape' ? 'max-w-6xl' : 'max-w-5xl'}
          >
            <div
              dir={docDir}
              data-testid="report-print-sheet"
              className={`print-area bg-white text-slate-900 border border-slate-300 shadow-md p-6 sm:p-8 print:w-full print:max-w-none print:p-0 text-xs ${
                orientation === 'landscape'
                  ? 'w-[860px] sm:w-full max-w-[1080px]'
                  : 'w-[680px] sm:w-full max-w-[794px]'
              }`}
            >
              <PrintLetterhead
                gym={settings}
                docTitleEn={`REPORT · ${enTitle}`}
                docTitleAr={`تقرير · ${arTitle}`}
                docNumber={reportRef}
                docLang={docLang}
                appLang={language}
                metaLines={[
                  { label: t.reports.period, value: activePeriodText, mono: true },
                  { label: t.reports.generatedOn, value: todayIso, mono: true },
                  {
                    label: t.printStudio.preparedBy,
                    value: `${primaryAr ? auth.displayNameAr : auth.displayNameEn} (${t.roles[auth.role]})`,
                  },
                ]}
                statusBadge={{
                  label: liveClubLocation,
                  tone: 'official',
                }}
              />

              {/* Executive KPI Summary Strip */}
              {showKpis && (
                <div className="print-avoid-break my-4 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-slate-100 text-slate-900 border-2 border-[#00AEEF]/60">
                      <div className="text-[10px] uppercase tracking-wider text-slate-600 font-semibold">
                        {t.reports.summaryTotal}
                      </div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-[#0077B6] mt-1">
                        {reportData.totalLabel}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        {t.printStudio.recordsCount}
                      </div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                        {reportData.rows.length}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        {t.reports.period}
                      </div>
                      <div className="text-[11px] font-bold font-mono tabular-nums text-slate-800 mt-1.5">
                        {activePeriodText}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        {t.printStudio.reportRef}
                      </div>
                      <div className="text-[11px] font-bold font-mono text-slate-800 mt-1.5">
                        {reportRef}
                      </div>
                    </div>
                  </div>
                  {isFinancialReport && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px] font-mono border border-slate-200 rounded-xl p-2.5 bg-slate-50/80">
                      <div>
                        <span className="text-desk-muted">{t.billing.paymentChannelKnet}: </span>
                        <strong>{formatKwd(transparency.channels.knetKwd, language)}</strong>
                      </div>
                      <div>
                        <span className="text-desk-muted">{t.billing.paymentChannelCash}: </span>
                        <strong>{formatKwd(transparency.channels.cashKwd, language)}</strong>
                      </div>
                      <div>
                        <span className="text-desk-muted">{t.billing.paymentChannelCard}: </span>
                        <strong>{formatKwd(transparency.channels.cardKwd, language)}</strong>
                      </div>
                      <div>
                        <span className="text-desk-muted">{t.billing.paymentChannelBank}: </span>
                        <strong>{formatKwd(transparency.channels.bankTransferKwd, language)}</strong>
                      </div>
                      {knetReportRows.map(([label, amount]) => (
                        <div key={label}>
                          <span className="text-desk-muted">{label} </span>
                          <strong>{formatKwd(amount, language)}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Print-Safe Vector Distribution Breakdown */}
              {showBreakdown && breakdownRows.length > 0 && (
                <div className="print-avoid-break my-4 p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    <span>{t.printStudio.showBreakdown}</span>
                    <span className="font-mono text-slate-500">Top {breakdownRows.length}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                    {breakdownRows.map((item, idx) => (
                      <div key={`${item.name}-${idx}`} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-slate-800 truncate pe-2">
                            {item.name}
                          </span>
                          <span className="font-mono tabular-nums text-slate-700 shrink-0">
                            {item.percent}%
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#00AEEF]"
                            style={{ width: `${Math.max(4, (item.value / maxBreakdownVal) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Print Sources of Income Breakdown */}
              {isFinancialReport && showBreakdown && (
                <div className="print-avoid-break my-4 rounded-xl border border-slate-300 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-100 border-b border-slate-300 flex items-center justify-between text-[11px] font-bold text-slate-900">
                    <span>{t.reports.incomeSourcesTitle}</span>
                    <span className="font-mono text-[#0077B6]">
                      {formatKwd(transparency.totalNetKwd, language)}
                    </span>
                  </div>
                  <table className="w-full border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-1.5 px-3 text-start">{t.reports.revenueSourceCol}</th>
                        <th className="py-1.5 px-3 text-end">{t.reports.grossCol}</th>
                        <th className="py-1.5 px-3 text-end">{t.reports.discountCol}</th>
                        <th className="py-1.5 px-3 text-end">{t.reports.netCol}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {transparency.sourceDetails.map((row) => {
                        const label =
                          row.key === 'membership'
                            ? t.reports.sourceMembership
                            : row.key === 'pt'
                              ? t.reports.sourcePt
                              : row.key === 'locker'
                                ? t.reports.sourceLocker
                                : row.key === 'academy'
                                  ? t.reports.sourceAcademy
                                  : row.key === 'visitor'
                                    ? t.reports.sourceVisitor
                                    : row.key === 'inventory'
                                      ? t.reports.sourceInventory
                                      : t.reports.sourceOther;
                        return (
                          <tr key={row.key}>
                            <td className="py-1.5 px-3 font-medium text-slate-800">{label}</td>
                            <td className="py-1.5 px-3 text-end font-mono tabular-nums">
                              {formatKwd(row.grossKwd, language)}
                            </td>
                            <td className="py-1.5 px-3 text-end font-mono tabular-nums text-amber-700">
                              {row.discountKwd > 0
                                ? `- ${formatKwd(row.discountKwd, language)}`
                                : formatKwd(0, language)}
                            </td>
                            <td className="py-1.5 px-3 text-end font-mono tabular-nums font-bold text-slate-900">
                              {formatKwd(row.netKwd, language)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 border-t border-slate-300 font-bold">
                        <td className="py-1.5 px-3 text-start">{t.reports.totalRowLabel}</td>
                        <td className="py-1.5 px-3 text-end font-mono tabular-nums">
                          {formatKwd(transparency.totalGrossKwd, language)}
                        </td>
                        <td className="py-1.5 px-3 text-end font-mono tabular-nums text-amber-700">
                          {transparency.totalDiscountKwd > 0
                            ? `- ${formatKwd(transparency.totalDiscountKwd, language)}`
                            : formatKwd(0, language)}
                        </td>
                        <td className="py-1.5 px-3 text-end font-mono tabular-nums text-[#0077B6]">
                          {formatKwd(transparency.totalNetKwd, language)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {/* Multi-Page Executive Data Table */}
              <table className="w-full border-collapse my-4">
                <thead>
                  <tr className="bg-slate-100 text-slate-900 border-y border-slate-300 text-[10.5px] font-bold uppercase tracking-wider">
                    <th className="py-2.5 px-3 text-start rounded-ss-md">#</th>
                    {reportData.columns.map((col, idx) => {
                      const sampleVal = reportData.rows[0]?.[idx] ?? '';
                      const alignEnd = isNumericOrCurrencyCell(sampleVal);
                      const isLast = idx === reportData.columns.length - 1;
                      return (
                        <th
                          key={idx}
                          className={`py-2.5 px-3 ${alignEnd ? 'text-end' : 'text-start'} ${
                            isLast ? 'rounded-se-md' : ''
                          }`}
                        >
                          {col}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 border-b border-slate-300">
                  {reportData.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={reportData.columns.length + 1}
                        className="py-8 text-center text-slate-500"
                      >
                        {t.common.emptyTitle}
                      </td>
                    </tr>
                  ) : (
                    reportData.rows.map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
                        <td className={`${cellPad} font-mono text-slate-500 tabular-nums`}>
                          {rIdx + 1}
                        </td>
                        {row.map((cell, cIdx) => {
                          const numeric = isNumericOrCurrencyCell(cell);
                          return (
                            <td
                              key={cIdx}
                              className={`${cellPad} ${
                                numeric
                                  ? 'font-mono tabular-nums text-end font-semibold text-slate-900'
                                  : 'text-start text-slate-800'
                              }`}
                            >
                              {cell}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
                {reportData.rows.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-100 border-t-2 border-slate-900 font-bold text-xs">
                      <td className="py-2.5 px-3 text-start uppercase tracking-wider" colSpan={2}>
                        {t.printStudio.totalSummary} ({reportData.rows.length})
                      </td>
                      <td
                        className="py-2.5 px-3 text-end font-mono tabular-nums text-[#0077B6]"
                        colSpan={Math.max(1, reportData.columns.length - 1)}
                      >
                        {reportData.totalLabel}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>

              <PrintFooterSignoff
                gym={settings}
                docLang={docLang}
                appLang={language}
                showStamp={showStampSig}
                signatureTitle={primaryAr ? 'المسؤول المعتمد' : 'Authorized Signatory'}
                footerNote={`${liveClubLocation} · ${reportRef}`}
              />
            </div>
          </PrintPreviewShell>
        );
      })()}
    </div>
  );
}
