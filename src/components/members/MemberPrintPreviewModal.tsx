import React, { useState } from 'react';
import { CalendarCheck2, Receipt as ReceiptIcon, Stamp } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { getTranslations } from '../../i18n/translations';
import {
  calculateAgeFromDob,
  ensureMemberPlanHistory,
  formatKwd,
  getKuwaitTodayIso,
  maskCivilIdWithPermission,
} from '../../lib/gymCalculations';
import { resolveDocDirection, type PrintDocLanguage } from '../../lib/printFormatting';
import type {
  AcademyProgram,
  AttendanceRecord,
  GymSettings,
  Language,
  LockerUnit,
  Member,
  MembershipPlan,
  PersonalTrainingAssignment,
  Receipt,
  StaffMember,
  UserRole,
} from '../../types/ragnos';
import {
  PrintFooterSignoff,
  PrintLetterhead,
  PrintPreviewShell,
  useDynamicPageStyle,
} from '../shared/PrintSheetPrimitives';

export function MemberPrintPreviewModal({
  member,
  language,
  settings,
  role,
  canViewUnmaskedCivilId,
  canViewBilling,
  memberPlan,
  memberCoach,
  memberLockers,
  memberPtPackages,
  memberAcademy,
  memberReceipts,
  memberAttendance,
  staff,
  onClose,
}: {
  member: Member | null;
  language: Language;
  settings: GymSettings;
  role: UserRole;
  canViewUnmaskedCivilId: boolean;
  canViewBilling: boolean;
  memberPlan?: MembershipPlan;
  memberCoach?: StaffMember;
  memberLockers: LockerUnit[];
  memberPtPackages: PersonalTrainingAssignment[];
  memberAcademy: AcademyProgram[];
  memberReceipts: Receipt[];
  memberAttendance: AttendanceRecord[];
  staff: StaffMember[];
  onClose: () => void;
}) {
  const [docLang, setDocLang] = useState<PrintDocLanguage>('bilingual');
  const [includeFinancials, setIncludeFinancials] = useState(true);
  const [includeAttendance, setIncludeAttendance] = useState(true);
  const [showStampSig, setShowStampSig] = useState(true);

  useDynamicPageStyle(Boolean(member), 'a4-portrait');

  if (!member) return null;

  const t = getTranslations(language);
  const kuwaitToday = getKuwaitTodayIso();
  const docDir = resolveDocDirection(docLang, language);
  const primaryAr = docLang === 'ar' || (docLang === 'bilingual' && language === 'ar');
  const displayLang: Language = docLang === 'ar' ? 'ar' : docLang === 'en' ? 'en' : language;
  const memberAge = calculateAgeFromDob(member.dob, kuwaitToday);
  const planHistory = ensureMemberPlanHistory(
    member,
    memberPlan ? [memberPlan] : [],
    memberReceipts
  );
  const maskedCivilId = maskCivilIdWithPermission(
    member.civilId,
    role,
    canViewUnmaskedCivilId
  );

  const passQrPayload = JSON.stringify({
    code: member.memberCode,
    name: member.fullNameEn,
    plan: memberPlan?.nameEn ?? 'Standard',
    validUntil: member.endDate,
    status: member.status,
    club: settings.gymNameEn,
  });

  const toolbarControls = (
    <>
      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
        <span>{t.printStudio.docLanguage}:</span>
        <select
          value={docLang}
          onChange={(e) => setDocLang(e.target.value as PrintDocLanguage)}
          data-testid="member-doc-lang-select"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-2 py-1 text-xs font-medium"
        >
          <option value="bilingual">{t.printStudio.bilingual}</option>
          <option value="en">{t.printStudio.englishOnly}</option>
          <option value="ar">{t.printStudio.arabicOnly}</option>
        </select>
      </label>

      <div className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
        {canViewBilling && (
          <button
            type="button"
            onClick={() => setIncludeFinancials((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
              includeFinancials
                ? 'border-[#00AEEF]/60 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5]'
                : 'border-slate-200 dark:border-slate-700 text-slate-500'
            }`}
          >
            <ReceiptIcon className="h-3 w-3" />
            <span>{t.printStudio.includeFinancials}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setIncludeAttendance((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
            includeAttendance
              ? 'border-[#00AEEF]/60 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5]'
              : 'border-slate-200 dark:border-slate-700 text-slate-500'
          }`}
        >
          <CalendarCheck2 className="h-3 w-3" />
          <span>{t.printStudio.includeAttendance}</span>
        </button>
        <button
          type="button"
          onClick={() => setShowStampSig((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
            showStampSig
              ? 'border-[#00AEEF]/60 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5]'
              : 'border-slate-200 dark:border-slate-700 text-slate-500'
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
      title={`${t.printStudio.memberDossierTitle} · ${member.memberCode}`}
      subtitle={`${member.fullNameEn} / ${member.fullNameAr}`}
      onClose={onClose}
      downloadLabel={t.printStudio.downloadPdf}
      downloadTestId="download-member-dossier-pdf-btn"
      printLabel={t.printStudio.printSheet}
      printTestId="print-member-dossier-btn"
      preset="a4-portrait"
      pdfFilename={`${member.memberCode}-Dossier-${settings.gymNameEn}`}
      language={language}
      toolbarControls={toolbarControls}
      maxWidth="max-w-5xl"
    >
      <div
        dir={docDir}
        data-testid="member-print-sheet"
        className="print-area bg-white text-slate-900 border border-slate-300 shadow-md w-[660px] sm:w-full max-w-[794px] p-6 sm:p-8 print:w-full print:max-w-none print:p-0 text-xs space-y-5"
      >
        <PrintLetterhead
          gym={settings}
          docTitleEn="MEMBER 360° DOSSIER & PASS"
          docTitleAr="ملف العضو الشامل وبطاقة العضوية"
          docNumber={member.memberCode}
          docLang={docLang}
          appLang={language}
          metaLines={[
            { label: t.reports.generatedOn, value: kuwaitToday, mono: true },
            { label: t.members.gender, value: t.common[member.gender] },
            { label: t.members.startDate, value: `${member.startDate} → ${member.endDate}`, mono: true },
          ]}
          statusBadge={{
            label: t.common[member.status],
            tone:
              member.status === 'active'
                ? 'paid'
                : member.status === 'cancelled' || member.status === 'expired'
                  ? 'cancelled'
                  : 'official',
          }}
        />

        {/* Member Identity + Digital Club Pass Strip */}
        <div className="print-avoid-break rounded-xl border border-slate-300 overflow-hidden bg-slate-50">
          <div className="px-4 py-2 bg-slate-100 text-slate-900 border-b border-slate-300 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
            <span className="text-[#0077B6]">{t.printStudio.membershipPass}</span>
            <span className="font-mono text-slate-700">{member.memberCode}</span>
          </div>

          <div className="p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0 flex-1">
              <div className="h-20 w-20 rounded-xl overflow-hidden border-2 border-[#00AEEF] bg-white shrink-0 flex items-center justify-center">
                {member.photoUrl ? (
                  <img
                    src={member.photoUrl}
                    alt={member.fullNameEn}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-lg font-bold text-[#0077B6]">
                    {member.fullNameEn
                      .split(' ')
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((w) => w[0]?.toUpperCase())
                      .join('')}
                  </span>
                )}
              </div>

              <div className="min-w-0 space-y-1">
                {(docLang === 'bilingual' || docLang === 'en') && (
                  <div className="text-base font-extrabold text-slate-900 leading-tight">
                    {member.fullNameEn}
                  </div>
                )}
                {(docLang === 'bilingual' || docLang === 'ar') && (
                  <div className="text-sm font-bold text-slate-800 leading-tight">
                    <span dir="rtl" className="inline-block">
                      {member.fullNameAr}
                    </span>
                  </div>
                )}
                <div className="text-[11px] font-mono text-slate-600" dir="ltr">
                  {member.phone} · {member.nationality}
                </div>
                <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-[#00AEEF]/15 border border-[#00AEEF]/40 text-[#0077B6] font-bold">
                    {memberPlan
                      ? primaryAr
                        ? memberPlan.nameAr
                        : memberPlan.nameEn
                      : '—'}
                  </span>
                  {memberPlan && (
                    <span className="font-mono font-bold text-slate-800 tabular-nums">
                      {formatKwd(memberPlan.priceKwd, displayLang)}
                    </span>
                  )}
                  {memberCoach && (
                    <span className="text-slate-600">
                      · {t.members.assignedCoach}:{' '}
                      <strong className="text-slate-900">
                        {primaryAr ? memberCoach.fullNameAr : memberCoach.fullNameEn}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center p-1.5 rounded-lg border border-slate-200 bg-white shrink-0">
              <QRCodeSVG value={passQrPayload} size={74} />
              <span className="text-[8.5px] font-mono text-slate-500 mt-0.5">
                {member.memberCode}
              </span>
            </div>
          </div>
        </div>

        {/* Personal Identity Matrix */}
        <div className="print-avoid-break grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[11px]">
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[9.5px] uppercase text-slate-500 font-semibold">
              {t.members.civilId}
            </div>
            <div className="font-mono font-bold text-slate-900 mt-0.5">{maskedCivilId}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[9.5px] uppercase text-slate-500 font-semibold">
              {t.members.dob}
            </div>
            <div className="font-mono font-bold text-slate-900 mt-0.5">
              {member.dob || '—'}
              {memberAge !== null ? ` (${memberAge} ${t.trainers.yearsOld})` : ''}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[9.5px] uppercase text-slate-500 font-semibold">
              {t.members.occupation}
            </div>
            <div className="font-semibold text-slate-900 mt-0.5">{member.occupation || '—'}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[9.5px] uppercase text-slate-500 font-semibold">
              {t.members.emergencyContact}
            </div>
            <div className="font-mono font-bold text-slate-900 mt-0.5" dir="ltr">
              {member.emergencyContact}
            </div>
          </div>
          <div className="col-span-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[9.5px] uppercase text-slate-500 font-semibold">
              {t.members.address}
            </div>
            <div className="font-semibold text-slate-900 mt-0.5">{member.address}</div>
          </div>
          <div className="col-span-2 sm:col-span-3 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[9.5px] uppercase text-slate-500 font-semibold">
              {t.members.referralQuestion}
            </div>
            <div className="font-semibold text-slate-900 mt-0.5">
              {member.referralSource ? t.members.referralOptions[member.referralSource] : '—'}
              {member.referralDetails ? ` · ${member.referralDetails}` : ''}
            </div>
          </div>
        </div>

        {/* Lockers, PT & Academy Summary */}
        <div className="print-avoid-break grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 text-[10.5px] font-bold uppercase tracking-wider text-slate-700">
              {t.members.assignedLocker}
            </div>
            <div className="p-3 text-[11px] space-y-1.5">
              {memberLockers.length === 0 ? (
                <div className="text-slate-500">{t.members.noLockerAssigned}</div>
              ) : (
                memberLockers.map((loc) => (
                  <div key={loc.id} className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#0077B6]">
                      {loc.lockerNumber} ({t.common[loc.gender]})
                    </span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {loc.startDate} → {loc.endDate} · {formatKwd(loc.monthlyFeeKwd, displayLang)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 text-[10.5px] font-bold uppercase tracking-wider text-slate-700">
              {t.members.academyEnrollments}
            </div>
            <div className="p-3 text-[11px] space-y-1.5">
              {memberAcademy.length === 0 ? (
                <div className="text-slate-500">{t.members.noAcademyEnrollments}</div>
              ) : (
                memberAcademy.map((prog) => (
                  <div key={prog.id} className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {primaryAr ? prog.nameAr : prog.nameEn}
                    </span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {formatKwd(prog.feeKwd, displayLang)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Membership Purchase & Upgrade History */}
        {planHistory.length > 0 && (
          <div className="print-avoid-break">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
              {t.members.planHistoryTitle}
            </div>
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100 text-slate-900 border-y border-slate-300 text-[10px] font-bold uppercase">
                  <th className="py-2 px-3 text-start">{t.common.actions}</th>
                  <th className="py-2 px-3 text-start">{t.members.plan}</th>
                  <th className="py-2 px-3 text-start">{t.reports.period}</th>
                  <th className="py-2 px-3 text-start">{t.billing.receiptNo}</th>
                  <th className="py-2 px-3 text-end">{t.billing.grandTotal}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 border border-slate-200">
                {planHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2 px-3 font-semibold">
                      {h.action === 'upgrade'
                        ? t.members.planHistoryActionUpgrade
                        : h.action === 'renewal'
                          ? t.members.planHistoryActionRenewal
                          : t.members.planHistoryActionInitial}
                    </td>
                    <td className="py-2 px-3">
                      {h.oldPlanNameEn
                        ? `${primaryAr ? h.oldPlanNameAr : h.oldPlanNameEn} → ${primaryAr ? h.newPlanNameAr : h.newPlanNameEn}`
                        : primaryAr
                          ? h.newPlanNameAr
                          : h.newPlanNameEn}
                    </td>
                    <td className="py-2 px-3 font-mono">
                      {h.newStartDate} → {h.newEndDate}
                    </td>
                    <td className="py-2 px-3 font-mono">{h.receiptNumber || '—'}</td>
                    <td className="py-2 px-3 text-end font-mono tabular-nums font-bold">
                      {formatKwd(h.netKwd, displayLang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Personal Training Packages */}
        {memberPtPackages.length > 0 && (
          <div className="print-avoid-break">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
              {t.members.personalTrainingPackages}
            </div>
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100 text-slate-900 border-y border-slate-300 text-[10px] font-bold uppercase">
                  <th className="py-2 px-3 text-start">{t.billing.description}</th>
                  <th className="py-2 px-3 text-start">{t.personalTraining.trainer}</th>
                  <th className="py-2 px-3 text-center">{t.personalTraining.sessions}</th>
                  <th className="py-2 px-3 text-end">{t.billing.grandTotal}</th>
                  <th className="py-2 px-3 text-center">{t.common.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 border border-slate-200">
                {memberPtPackages.map((pt) => {
                  const ptTrainer = staff.find((s) => s.id === pt.trainerId);
                  return (
                    <tr key={pt.id}>
                      <td className="py-2 px-3 font-semibold">
                        {primaryAr ? pt.packageNameAr : pt.packageNameEn}
                      </td>
                      <td className="py-2 px-3">
                        {ptTrainer
                          ? primaryAr
                            ? ptTrainer.fullNameAr
                            : ptTrainer.fullNameEn
                          : '—'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono tabular-nums">
                        {pt.completedSessions}/{pt.totalSessions}
                      </td>
                      <td className="py-2 px-3 text-end font-mono tabular-nums font-bold">
                        {formatKwd(pt.priceKwd, displayLang)}
                      </td>
                      <td className="py-2 px-3 text-center uppercase font-semibold">
                        {pt.status}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Financial Payment History (Role-Gated) */}
        {canViewBilling && includeFinancials && (
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
              {t.members.paymentHistory}
            </div>
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100 text-slate-900 border-y border-slate-300 text-[10px] font-bold uppercase">
                  <th className="py-2 px-3 text-start">{t.billing.receiptNo}</th>
                  <th className="py-2 px-3 text-start">{t.reports.generatedOn}</th>
                  <th className="py-2 px-3 text-end">{t.billing.paidAmount}</th>
                  <th className="py-2 px-3 text-center">{t.common.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 border border-slate-200">
                {memberReceipts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-500">
                      {t.common.emptyTitle}
                    </td>
                  </tr>
                ) : (
                  memberReceipts.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 px-3 font-mono font-semibold">{r.receiptNumber}</td>
                      <td className="py-2 px-3 font-mono text-slate-600">{r.createdAt.slice(0, 10)}</td>
                      <td className="py-2 px-3 text-end font-mono tabular-nums font-bold">
                        {formatKwd(r.paidAmountKwd, displayLang)}
                      </td>
                      <td className="py-2 px-3 text-center font-bold">{r.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Attendance History */}
        {includeAttendance && (
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
              {t.members.attendanceHistory} ({memberAttendance.length})
            </div>
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100 text-slate-900 border-y border-slate-300 text-[10px] font-bold uppercase">
                  <th className="py-2 px-3 text-start">#</th>
                  <th className="py-2 px-3 text-start">{t.members.startDate}</th>
                  <th className="py-2 px-3 text-center">{t.attendance.checkInTime}</th>
                  <th className="py-2 px-3 text-center">{t.common.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 border border-slate-200">
                {memberAttendance.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-500">
                      {t.common.emptyTitle}
                    </td>
                  </tr>
                ) : (
                  memberAttendance.map((a, idx) => (
                    <tr key={a.id}>
                      <td className="py-1.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                      <td className="py-1.5 px-3 font-mono">{a.date}</td>
                      <td className="py-1.5 px-3 text-center font-mono">{a.checkInTime}</td>
                      <td className="py-1.5 px-3 text-center font-mono">
                        {a.status === 'cancelled'
                          ? t.common.cancelled
                          : t.attendance.checkedInStatus}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <PrintFooterSignoff
          gym={settings}
          docLang={docLang}
          appLang={language}
          showStamp={showStampSig}
          signatureTitle={primaryAr ? 'المسؤول المعتمد' : 'Authorized Signatory'}
          footerNote={`${(primaryAr ? settings.addressAr : settings.addressEn) || settings.gymNameEn} · ${member.memberCode}`}
        />
      </div>
    </PrintPreviewShell>
  );
}
