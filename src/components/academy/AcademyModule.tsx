import { academyAgeGroup, ACADEMY_AGE_GROUPS, canEnrollInAcademy } from '../../lib/trainingEligibility';
import { PT_RATE_CARDS } from '../../data/mockData';
import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Clock,
  Edit3,
  GraduationCap,
  Plus,
  Power,
  Printer,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { getTranslations } from '../../i18n/translations';
import {
  formatKwd,
  formatPaymentBreakdownText,
  getDefaultPaymentBreakdown,
  inferPaymentMethodFromBreakdown,
  normalizePaymentBreakdown,
  roundKwd,
  validatePaymentBreakdown,
} from '../../lib/gymCalculations';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type {
  AcademyProgram,
  PaymentBreakdown,
  PaymentMethodConfig,
  PlanGenderEligibility,
  Receipt,
} from '../../types/ragnos';
import { ReceiptPreviewModal } from '../billing/ReceiptPreviewModal';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { PaymentMethodSelector, usePermittedPaymentMethods } from '../shared/PaymentMethodSelector';
import { ConfirmModal, ModalDialog, StatusText } from '../shared/UiPrimitives';

const DAY_COLUMNS = [
  { key: 'sun', en: 'SUN', ar: 'الأحد' },
  { key: 'mon', en: 'MON', ar: 'الإثنين' },
  { key: 'tue', en: 'TUE', ar: 'الثلاثاء' },
  { key: 'wed', en: 'WED', ar: 'الأربعاء' },
  { key: 'thu', en: 'THU', ar: 'الخميس' },
  { key: 'fri', en: 'FRI', ar: 'الجمعة' },
  { key: 'sat', en: 'SAT', ar: 'السبت' },
] as const;

export function AcademyModule() {
  const {
    language,
    academyPrograms,
    members,
    staff,
    receipts,
    addAcademyProgram,
    updateAcademyProgram,
    toggleAcademyProgramActive,
    deleteAcademyProgram,
    toggleMemberAcademyEnrollment,
    issueAcademyReceipt,
  } = useRagnosStore();
  const t = getTranslations(language);

  const coaches = staff.filter((s) => s.role === 'Senior Coach' || s.role === 'Trainer');

  const [addOpen, setAddOpen] = useState(false);
  const [editingProgram, setEditingProgram] = useState<AcademyProgram | null>(null);
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [discipline, setDiscipline] = useState('Swimming Pool');
  const [coachId, setCoachId] = useState(coaches[0]?.id ?? staff[0]?.id ?? '');
  const [genderEligibility, setGenderEligibility] = useState<PlanGenderEligibility>('men');
  const [ageGroup, setAgeGroup] = useState('Under 18');
  const [privatePresetId, setPrivatePresetId] = useState('');
  const [classesCount, setClassesCount] = useState('8');
  const [sessionDurationMins, setSessionDurationMins] = useState('45');
  const [scheduleEn, setScheduleEn] = useState('Mon / Wed / Sat · 6:00 – 7:00 PM');
  const [scheduleAr, setScheduleAr] = useState('الإثنين / الأربعاء / السبت · ٦:٠٠ – ٧:٠٠ م');
  const [feeKwd, setFeeKwd] = useState('40.000');
  const [capacity, setCapacity] = useState('15');
  const { permitted: permittedPaymentMethods, defaultMethod, hasPermittedMethod } =
    usePermittedPaymentMethods();
  const [selectedPm, setSelectedPm] = useState<PaymentMethodConfig | null>(defaultMethod);
  const [isSplit, setIsSplit] = useState(false);
  const [paymentBreakdown, setPaymentBreakdown] = useState<PaymentBreakdown>(
    getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', 40)
  );
  const [initialMemberId, setInitialMemberId] = useState('');
  const [academyRemarks, setAcademyRemarks] = useState('');

  const [rosterProgram, setRosterProgram] = useState<AcademyProgram | null>(null);
  const [issueReceiptOnRosterEnroll, setIssueReceiptOnRosterEnroll] = useState(true);
  const [rosterSelectedPm, setRosterSelectedPm] = useState<PaymentMethodConfig | null>(
    defaultMethod
  );
  const [rosterIsSplit, setRosterIsSplit] = useState(false);
  const [rosterBreakdown, setRosterBreakdown] = useState<PaymentBreakdown>(
    getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', 40)
  );
  const [rosterRemarks, setRosterRemarks] = useState('');
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);
  const [confirmCancelProg, setConfirmCancelProg] = useState<AcademyProgram | null>(null);
  const [confirmDeleteProg, setConfirmDeleteProg] = useState<AcademyProgram | null>(null);

  const numericFee = roundKwd(Math.max(0, Number(feeKwd) || 0));
  const activeChannel = isSplit
    ? 'split'
    : (selectedPm?.channelBucket ?? defaultMethod?.channelBucket ?? 'knet');
  const effectiveProgBreakdown = useMemo(
    () =>
      isSplit
        ? normalizePaymentBreakdown(paymentBreakdown)
        : getDefaultPaymentBreakdown(activeChannel, numericFee),
    [isSplit, paymentBreakdown, activeChannel, numericFee]
  );
  const splitValidation = useMemo(
    () => validatePaymentBreakdown(numericFee, effectiveProgBreakdown),
    [numericFee, effectiveProgBreakdown]
  );

  const openRosterModal = (prog: AcademyProgram) => {
    const method = prog.paymentMethod ?? 'knet';
    const matchedPm =
      permittedPaymentMethods.find((m) => m.channelBucket === method) || defaultMethod;
    setRosterProgram(prog);
    setRosterSelectedPm(matchedPm);
    setRosterIsSplit(method === 'split');
    setRosterBreakdown(
      prog.paymentBreakdown
        ? normalizePaymentBreakdown(prog.paymentBreakdown)
        : getDefaultPaymentBreakdown(matchedPm?.channelBucket ?? 'knet', prog.feeKwd)
    );
    setRosterRemarks('');
  };

  // Unique captain timetables from programs that define weeklySlots
  const timetableRows = React.useMemo(() => {
    const seen = new Set<string>();
    return academyPrograms.filter((p) => {
      if (!p.weeklySlots) return false;
      const key = `${p.coachId}-${p.discipline}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [academyPrograms]);

  const openAddProgram = () => {
    setEditingProgram(null);
    setNameEn('');
    setNameAr('');
    setDiscipline('Swimming Pool');
    setCoachId(coaches[0]?.id ?? staff[0]?.id ?? '');
    setGenderEligibility('men');
    setAgeGroup('Under 18');
    setPrivatePresetId('');
    setClassesCount('8');
    setSessionDurationMins('45');
    setScheduleEn('');
    setScheduleAr('');
    setFeeKwd('40.000');
    setCapacity('15');
    setSelectedPm(defaultMethod);
    setIsSplit(false);
    setPaymentBreakdown(
      getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', 40)
    );
    setInitialMemberId('');
    setAcademyRemarks('');
    setAddOpen(true);
  };

  const openEditProgram = (prog: AcademyProgram) => {
    setEditingProgram(prog);
    setNameEn(prog.nameEn);
    setNameAr(prog.nameAr);
    setDiscipline(prog.discipline);
    setCoachId(prog.coachId);
    setGenderEligibility('men');
    setAgeGroup(academyAgeGroup(prog));
    setPrivatePresetId('');
    setClassesCount(String(prog.classesCount ?? 8));
    setSessionDurationMins(String(prog.sessionDurationMins ?? 45));
    setScheduleEn(prog.scheduleEn);
    setScheduleAr(prog.scheduleAr);
    setFeeKwd(prog.feeKwd.toFixed(3));
    setCapacity(String(prog.capacity));
    const method = prog.paymentMethod ?? 'knet';
    const matchedPm =
      permittedPaymentMethods.find((m) => m.channelBucket === method) || defaultMethod;
    setSelectedPm(matchedPm);
    setIsSplit(method === 'split');
    setPaymentBreakdown(
      prog.paymentBreakdown
        ? normalizePaymentBreakdown(prog.paymentBreakdown)
        : getDefaultPaymentBreakdown(matchedPm?.channelBucket ?? 'knet', prog.feeKwd)
    );
    setInitialMemberId('');
    setAddOpen(true);
  };

  const privatePresets = PT_RATE_CARDS.filter((tier) => tier.category !== 'gym_adult');
  const selectPrivatePreset = (id: string) => {
    setPrivatePresetId(id);
    const tier = privatePresets.find((entry) => entry.id === id);
    if (!tier) return;
    const swim = tier.category === 'swimming_private';
    setDiscipline(swim ? 'Private Swimming' : 'Junior Gym Training');
    setAgeGroup(swim ? 'Under 18' : 'Under 16');
    setNameEn(tier.labelEn);
    setNameAr(tier.labelAr);
    const coach = coaches.find((entry) => swim ? entry.id === 'staff-mekky'
      : ['staff-nahed', 'staff-tariq'].includes(entry.id));
    if (coach) setCoachId(coach.id);
    setClassesCount(String(tier.sessions));
    setSessionDurationMins('45');
    setScheduleEn('By appointment');
    setScheduleAr('حسب الموعد');
    setFeeKwd(tier.memberPriceKwd.toFixed(3));
    setIsSplit(false);
    setCapacity('1');
    setInitialMemberId('');
  };
  const ageProgram = { discipline, ageGroup, genderEligibility };
  const ageLabel = (program: Pick<AcademyProgram, 'ageGroup' | 'discipline'>) => {
    const group = academyAgeGroup(program);
    if (language !== 'ar') return group;
    if (group === '5–15 yrs') return '٥–١٥ سنة';
    if (group === 'Under 16') return 'أقل من ١٦ سنة';
    return 'أقل من ١٨ سنة';
  };
  const eligibilityMessage = language === 'ar'
    ? 'تتطلب الأكاديمية تاريخ ميلاد يطابق الفئة العمرية. التدريب الشخصي متاح من عمر ١٨ سنة.'
    : 'Academy requires a date of birth within the program’s age range. Ages 18+ can book Personal Training.';

  const handleSaveProgram = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameEn.trim() || !nameAr.trim()) {
      toast.error(
        language === 'ar'
          ? 'يرجى إدخال اسم البرنامج بالإنجليزية والعربية'
          : 'Enter English and Arabic academy program names.'
      );
      return;
    }

    if (!editingProgram && initialMemberId && numericFee > 0 && !hasPermittedMethod) {
      toast.error(
        language === 'ar'
          ? 'لا توجد وسيلة دفع مفعّلة لحسابك. لا يمكن تحصيل المبلغ.'
          : 'No payment methods are enabled for your account. Collection is blocked.'
      );
      return;
    }

    const chosenPm = isSplit ? null : (selectedPm ?? defaultMethod);
    const finalBreakdown = isSplit
      ? normalizePaymentBreakdown(paymentBreakdown)
      : getDefaultPaymentBreakdown(chosenPm?.channelBucket ?? 'knet', numericFee);

    if (isSplit && numericFee > 0) {
      const check = validatePaymentBreakdown(numericFee, finalBreakdown);
      if (!check.valid) {
        toast.error(t.billing.paymentMismatchError);
        return;
      }
    }

    const effectiveMethod = isSplit
      ? inferPaymentMethodFromBreakdown(finalBreakdown)
      : (chosenPm?.channelBucket ?? 'knet');

    const payload = {
      nameEn: nameEn.trim(),
      nameAr: nameAr.trim(),
      discipline: discipline.trim() || 'Fitness',
      coachId,
      genderEligibility,
      ageGroup: academyAgeGroup(ageProgram),
      classesCount: Math.max(1, Math.round(Number(classesCount) || 8)),
      sessionDurationMins: Math.max(15, Math.round(Number(sessionDurationMins) || 45)),
      scheduleEn: scheduleEn.trim(),
      scheduleAr: scheduleAr.trim() || scheduleEn.trim(),
      policyEn: editingProgram?.policyEn ?? '45 min/session · Missed classes are non-refundable.',
      policyAr:
        editingProgram?.policyAr ?? 'مدة الحصة ٤٥ دقيقة · الحصص الفائتة غير قابلة للاسترجاع.',
      feeKwd: numericFee,
      capacity: Math.max(1, Math.round(Number(capacity) || 12)),
      paymentMethod: effectiveMethod,
      paymentBreakdown: finalBreakdown,
    };

    if (editingProgram) {
      updateAcademyProgram(editingProgram.id, payload);
      toast.success(t.academy.editProgram);
    } else {
      const created = addAcademyProgram({
        ...payload,
        initialMemberId: initialMemberId || undefined,
        issueReceipt: Boolean(initialMemberId),
        remarks: academyRemarks.trim() || undefined,
      });
      if (!created) {
        toast.error(eligibilityMessage);
        return;
      }
      toast.success(t.academy.addProgram);
      if (created.receipt) {
        setPreviewReceipt(created.receipt);
      }
    }
    setAddOpen(false);
    setEditingProgram(null);
    setNameEn('');
    setNameAr('');
    setInitialMemberId('');
  };

  const liveRosterProgram = rosterProgram
    ? academyPrograms.find((p) => p.id === rosterProgram.id) || rosterProgram
    : null;

  const rosterFee = roundKwd(Math.max(0, liveRosterProgram?.feeKwd ?? 0));
  const rosterActiveChannel = rosterIsSplit
    ? 'split'
    : (rosterSelectedPm?.channelBucket ?? defaultMethod?.channelBucket ?? 'knet');
  const effectiveRosterBreakdown = useMemo(
    () =>
      rosterIsSplit
        ? normalizePaymentBreakdown(rosterBreakdown)
        : getDefaultPaymentBreakdown(rosterActiveChannel, rosterFee),
    [rosterIsSplit, rosterBreakdown, rosterActiveChannel, rosterFee]
  );
  const rosterSplitValidation = useMemo(
    () => validatePaymentBreakdown(rosterFee, effectiveRosterBreakdown),
    [rosterFee, effectiveRosterBreakdown]
  );

  return (
    <div className="space-y-6">
      <div className="desk-module-header">
        <div>
          <h1 className="desk-heading">{t.academy.title}</h1>
          <p className="desk-caption tabular-nums flex flex-wrap items-center gap-2">
            <span>
              {language === 'ar' ? 'أكاديمية تحت ١٨ سنة' : 'Under-18 Academy'}
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1 text-desk-accent font-medium">
              <Clock className="h-3.5 w-3.5" />
              {language === 'ar'
                ? 'مدة الحصة ٤٥ دقيقة · المسبح ٥:٠٠ ص – ٢:٠٠ ص'
                : '45 Min / Session · Pool 5:00 AM – 2:00 AM'}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={openAddProgram}
          data-testid="add-academy-btn"
          className="desk-primary text-sm whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>{t.academy.addProgram}</span>
        </button>
      </div>

      {/* Policy & Academy Rates Notice */}
      <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
        <div className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            {language === 'ar'
              ? 'السباحة الجماعية: ٨ حصص (٤٠ د.ك) / ١٢ حصة (٥٠ د.ك) · اللياقة للأطفال (٥–١٥ سنة): ١٢ حصة (٥٠ د.ك) · الحصص الفائتة لا تعوض ولا تسترد.'
              : 'Swimming Group: 8 Classes (40 KD) / 12 Classes (50 KD) · Fit Kids (5–15 Yrs): 12 Classes (50 KD) · Missed sessions cannot be replaced, transferred, or refunded.'}
          </span>
        </div>
      </div>

      {/* Weekly Captain Timetable */}
      {timetableRows.length > 0 && (
        <div className="desk-panel overflow-hidden">
          <div className="px-5 py-3.5 border-b border-desk-line flex items-center justify-between">
            <h2 className="text-sm font-bold">
              {language === 'ar'
                ? 'الجدول الأسبوعي للمدربين (الأكاديمية)'
                : 'Official Weekly Captain Timetable'}
            </h2>
            <span className="text-[11px] font-mono text-slate-500">
              {language === 'ar' ? '٤٥ دقيقة / حصة' : '45 Min / Session'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="desk-table">
              <thead>
                <tr className="desk-table-head">
                  <th scope="col" className="py-2.5 px-3 text-start">{t.academy.coach}</th>
                  <th scope="col" className="py-2.5 px-2 text-start">{t.academy.discipline}</th>
                  {DAY_COLUMNS.map((d) => (
                    <th key={d.key} scope="col" className="py-2.5 px-1.5 text-center">
                      {language === 'ar' ? d.ar : d.en}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-desk-line">
                {timetableRows.map((row) => {
                  const coach = staff.find((s) => s.id === row.coachId);
                  const slots = row.weeklySlots!;
                  return (
                    <tr key={row.id}>
                      <td className="py-3 px-3 font-bold text-desk-accent whitespace-nowrap">
                        {coach ? (language === 'ar' ? coach.fullNameAr : coach.fullNameEn) : '—'}
                      </td>
                      <td className="py-3 px-2 text-desk-secondary text-[11px]">
                        <div>{row.discipline}</div>
                        <div className="text-slate-400">({ageLabel(row)})</div>
                      </td>
                      {DAY_COLUMNS.map((d) => {
                        const val = slots[d.key];
                        const isOff = val === 'OFF' || val === '—';
                        const parts = val.split(' / ');
                        return (
                          <td
                            key={d.key}
                            className={`py-2.5 px-1.5 text-center font-mono text-[10px] leading-tight whitespace-nowrap ${
                              val === 'OFF'
                                ? 'text-red-500 font-bold'
                                : isOff
                                  ? 'text-slate-400'
                                  : 'text-slate-800 dark:text-slate-200 font-medium'
                            }`}
                          >
                            {parts.map((part, idx) => (
                              <div key={idx}>{part}</div>
                            ))}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Program Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
        {academyPrograms.map((prog) => {
          const coach = staff.find((s) => s.id === prog.coachId);
          const linkedReceipt = prog.receiptId
            ? receipts.find((r) => r.id === prog.receiptId)
            : undefined;
          const paymentLabel = formatPaymentBreakdownText(
            {
              grandTotalKwd: prog.feeKwd,
              paidAmountKwd: prog.feeKwd,
              paymentMethod: prog.paymentMethod ?? 'knet',
              paymentBreakdown: prog.paymentBreakdown,
            },
            language
          );

          return (
            <div
              key={prog.id}
              data-testid={`academy-card-${prog.id}`}
              className="desk-panel p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-[#00D9F5]/15 text-[#00AEEF] flex items-center justify-center shrink-0">
                      <GraduationCap className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-desk-ink">
                        {language === 'ar' ? prog.nameAr : prog.nameEn}
                      </h2>
                      <div className="text-xs text-[#00AEEF] font-medium">
                        {prog.discipline} · {ageLabel(prog)}
                        {prog.classesCount
                          ? ` · ${prog.classesCount} ${language === 'ar' ? 'حصة' : 'Classes'}`
                          : ''}{' '}
                        · {prog.sessionDurationMins ?? 45}m
                      </div>
                    </div>
                  </div>
                  <StatusText
                    status={prog.isActive ? 'success' : 'neutral'}
                    label={prog.isActive ? t.common.active : t.common.inactive}
                  />
                </div>

                <div className="mt-4 space-y-2 text-xs text-desk-secondary">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">{t.academy.coach}</span>
                    <span className="font-medium">
                      {coach ? (language === 'ar' ? coach.fullNameAr : coach.fullNameEn) : '—'}
                    </span>
                  </div>
                  <div className="flex items-start gap-1.5 text-desk-muted">
                    <Calendar className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{language === 'ar' ? prog.scheduleAr : prog.scheduleEn}</span>
                  </div>
                  {(prog.policyEn || prog.policyAr) && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-300/90">
                      {language === 'ar' ? prog.policyAr : prog.policyEn}
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-2 border-t border-desk-line">
                    <span className="text-slate-500">{t.academy.enrolled}</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {prog.enrolledMemberIds.length} / {prog.capacity}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-desk-line space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-mono font-bold tabular-nums">
                      {formatKwd(prog.feeKwd, language)}
                    </div>
                    <div className="text-[10.5px] font-mono text-desk-muted">
                      {paymentLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openRosterModal(prog)}
                    data-testid={`manage-roster-${prog.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00AEEF]/15 text-desk-accent hover:bg-[#00AEEF]/25 text-xs font-semibold"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>{t.academy.manageRoster}</span>
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {linkedReceipt && (
                    <button
                      type="button"
                      onClick={() => setPreviewReceipt(linkedReceipt)}
                      data-testid={`print-academy-receipt-${prog.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-desk-line hover:border-[#00D9F5] text-[11px] font-medium"
                    >
                      <Printer className="h-3 w-3 text-[#00AEEF]" />
                      <span>{t.academy.printReceipt}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditProgram(prog)}
                    data-testid={`edit-academy-${prog.id}`}
                    aria-label={`${t.academy.editProgram} ${prog.nameEn}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-desk-line hover:border-[#00D9F5] text-[11px] font-medium"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>{t.common.edit}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (prog.isActive) {
                        setConfirmCancelProg(prog);
                      } else {
                        toggleAcademyProgramActive(prog.id);
                        toast.success(t.academy.activateProgram);
                      }
                    }}
                    data-testid={`cancel-academy-${prog.id}`}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                      prog.isActive
                        ? 'border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                        : 'border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                    }`}
                  >
                    <Power className="h-3 w-3" />
                    <span>
                      {prog.isActive ? t.academy.cancelProgram : t.academy.activateProgram}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteProg(prog)}
                    data-testid={`delete-academy-${prog.id}`}
                    aria-label={`${t.academy.deleteProgram} ${prog.nameEn}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px] font-medium"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{t.common.delete}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Program Modal */}
      <ModalDialog
        open={addOpen}
        onClose={() => {
          setAddOpen(false);
          setEditingProgram(null);
        }}
        title={editingProgram ? t.academy.editProgram : t.academy.addProgram}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveProgram} className="space-y-3">
          {!editingProgram && (
            <div>
              <label htmlFor="academy-private-preset" className="mb-1 block text-xs font-medium">
                {language === 'ar' ? 'باقات فردية' : 'One-to-one packages'}
              </label>
              <select id="academy-private-preset" value={privatePresetId}
                onChange={(e) => selectPrivatePreset(e.target.value)} className="desk-field w-full">
                <option value="">{language === 'ar' ? 'برنامج مخصص أو جماعي' : 'Custom or group program'}</option>
                {privatePresets.map((tier) => (
                  <option key={tier.id} value={tier.id}>
                    {language === 'ar' ? tier.labelAr : tier.labelEn} · {formatKwd(tier.memberPriceKwd, language)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="aca-name-en" className="block text-xs font-medium mb-1">
                {t.plans.nameEn}
              </label>
              <input
                id="aca-name-en"
                type="text"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                placeholder="Swimming Pool Evening Cohort"
                className="desk-field w-full"
              />
            </div>
            <div>
              <label htmlFor="aca-name-ar" className="block text-xs font-medium mb-1">
                {t.plans.nameAr}
              </label>
              <input
                id="aca-name-ar"
                type="text"
                dir="rtl"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                className="desk-field w-full"
              />
              <ArabicSuggestHelper
                englishValue={nameEn}
                arabicValue={nameAr}
                onApply={setNameAr}
              />
            </div>
            <div>
              <label htmlFor="aca-disc" className="block text-xs font-medium mb-1">
                {t.academy.discipline}
              </label>
              <input
                id="aca-disc"
                type="text"
                value={discipline}
                onChange={(e) => setDiscipline(e.target.value)}
                className="desk-field w-full"
              />
            </div>
            <div>
              <label htmlFor="aca-coach" className="block text-xs font-medium mb-1">
                {t.academy.coach}
              </label>
              <select
                id="aca-coach"
                value={coachId}
                onChange={(e) => setCoachId(e.target.value)}
                className="desk-field w-full"
              >
                {coaches.map((c) => (
                  <option key={c.id} value={c.id}>
                    {language === 'ar' ? c.fullNameAr : c.fullNameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="aca-classes" className="block text-xs font-medium mb-1">
                {language === 'ar' ? 'عدد الحصص' : 'Classes Count'}
              </label>
              <input
                id="aca-classes"
                type="number"
                min={1}
                value={classesCount}
                onChange={(e) => setClassesCount(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="aca-dur" className="block text-xs font-medium mb-1">
                {language === 'ar' ? 'مدة الحصة (دقيقة)' : 'Session Duration (Min)'}
              </label>
              <input
                id="aca-dur"
                type="number"
                min={15}
                value={sessionDurationMins}
                onChange={(e) => setSessionDurationMins(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="aca-gender" className="block text-xs font-medium mb-1">
                {t.plans.genderEligibility}
              </label>
              <select
                id="aca-gender"
                value={genderEligibility}
                onChange={(e) => setGenderEligibility(e.target.value as PlanGenderEligibility)}
                className="desk-field w-full"
              >
                <option value="men">{t.common.men}</option>
              </select>
            </div>
            <div>
              <label htmlFor="aca-age" className="block text-xs font-medium mb-1">
                {t.academy.ageGroup}
              </label>
              <select id="aca-age" value={academyAgeGroup(ageProgram)}
                onChange={(e) => { setAgeGroup(e.target.value); setInitialMemberId(''); }}
                className="desk-field w-full">
                {ACADEMY_AGE_GROUPS.map((group) => (
                  <option key={group} value={group}>{ageLabel({ ageGroup: group, discipline: '' })}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="aca-fee" className="block text-xs font-medium mb-1">
                {t.academy.fee}
              </label>
              <input
                id="aca-fee"
                type="number"
                step="0.001"
                min={0}
                value={feeKwd}
                onChange={(e) => {
                  setFeeKwd(e.target.value);
                  const num = roundKwd(Math.max(0, Number(e.target.value) || 0));
                  if (!isSplit) {
                    setPaymentBreakdown(
                      getDefaultPaymentBreakdown(
                        selectedPm?.channelBucket ?? defaultMethod?.channelBucket ?? 'knet',
                        num
                      )
                    );
                  }
                }}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="aca-cap" className="block text-xs font-medium mb-1">
                {language === 'ar' ? 'السعة القصوى' : 'Capacity'}
              </label>
              <input
                id="aca-cap"
                type="number"
                min={1}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="aca-sch-en" className="block text-xs font-medium mb-1">
                {t.academy.schedule} (EN)
              </label>
              <input
                id="aca-sch-en"
                type="text"
                value={scheduleEn}
                onChange={(e) => setScheduleEn(e.target.value)}
                className="desk-field w-full"
              />
            </div>
            <div>
              <label htmlFor="aca-sch-ar" className="block text-xs font-medium mb-1">
                {t.academy.schedule} (AR)
              </label>
              <input
                id="aca-sch-ar"
                type="text"
                dir="rtl"
                value={scheduleAr}
                onChange={(e) => setScheduleAr(e.target.value)}
                className="desk-field w-full"
              />
            </div>
          </div>

          {/* Enrollment & Payment Method */}
          <div
            className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
              initialMemberId
                ? 'border-[#00AEEF]/60 bg-[#00AEEF]/[0.04]'
                : 'border-desk-line bg-desk-nav'
            }`}
          >
            {!editingProgram && (
              <div className="pb-2.5 border-b border-desk-line">
                <label
                  htmlFor="aca-initial-member"
                  className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1"
                >
                  {t.academy.initialMemberOptional}
                </label>
                <select
                  id="aca-initial-member"
                  data-testid="academy-initial-member-select"
                  value={initialMemberId}
                  onChange={(e) => setInitialMemberId(e.target.value)}
                  className="desk-field w-full desk-panel"
                >
                  <option value="">{t.academy.noInitialMember}</option>
                  {members
                    .filter((m) => canEnrollInAcademy(ageProgram, m))
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.memberCode} · {language === 'ar' ? m.fullNameAr : m.fullNameEn}
                      </option>
                    ))}
                </select>
                <p className="mt-1 text-xs text-desk-muted">{eligibilityMessage}</p>
              </div>
            )}

            <PaymentMethodSelector
              amountKwd={numericFee}
              selectedMethodId={selectedPm?.id ?? ''}
              onSelectMethod={(m) => {
                setSelectedPm(m);
                setIsSplit(false);
                setPaymentBreakdown(getDefaultPaymentBreakdown(m.channelBucket, numericFee));
              }}
              allowSplit={true}
              isSplit={isSplit}
              onToggleSplit={setIsSplit}
              splitBreakdown={effectiveProgBreakdown}
              onChangeSplitBreakdown={setPaymentBreakdown}
              label={t.academy.paymentChannel}
              compact={true}
            />
            {isSplit && !splitValidation.valid && (
              <p className="text-[11px] text-red-500 font-medium">
                {t.billing.paymentMismatchError}
              </p>
            )}

            {!editingProgram && initialMemberId && numericFee > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-desk-accent">
                  {language === 'ar'
                    ? `سيتم إصدار إيصال مدفوع بقيمة ${formatKwd(numericFee, language)} عند الحفظ.`
                    : `A PAID receipt (${formatKwd(numericFee, language)}) will be issued automatically on save.`}
                </div>
                <div>
                  <label htmlFor="aca-remarks" className="block text-xs font-medium mb-1">
                    {t.billing.remarks}
                  </label>
                  <input
                    id="aca-remarks"
                    data-testid="academy-remarks-input"
                    type="text"
                    maxLength={500}
                    value={academyRemarks}
                    onChange={(e) => setAcademyRemarks(e.target.value)}
                    placeholder={t.billing.remarksPlaceholder}
                    className="desk-field w-full desk-panel"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-desk-line">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="desk-control text-sm"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              data-testid="academy-save-btn"
              disabled={!editingProgram && Boolean(initialMemberId) && numericFee > 0 && !hasPermittedMethod}
              className="desk-primary text-sm disabled:opacity-50"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Roster Management Modal */}
      <ModalDialog
        open={Boolean(liveRosterProgram)}
        onClose={() => setRosterProgram(null)}
        title={
          liveRosterProgram
            ? `${t.academy.manageRoster}: ${
                language === 'ar' ? liveRosterProgram.nameAr : liveRosterProgram.nameEn
              }`
            : ''
        }
        maxWidth="max-w-lg"
      >
        {liveRosterProgram && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs text-desk-muted">
              <span>
                {t.academy.enrolled}: {liveRosterProgram.enrolledMemberIds.length} /{' '}
                {liveRosterProgram.capacity}
              </span>
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                {formatKwd(liveRosterProgram.feeKwd, language)}
              </span>
            </div>

            <div className="rounded-xl bg-desk-nav border border-desk-line p-3 space-y-2.5">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={issueReceiptOnRosterEnroll}
                  onChange={(e) => setIssueReceiptOnRosterEnroll(e.target.checked)}
                  className="rounded border-desk-line text-[#00AEEF]"
                />
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {t.academy.issueReceiptOnEnroll}
                </span>
              </label>

              {issueReceiptOnRosterEnroll && (
                <div className="pt-2 border-t border-desk-line space-y-2">
                  <PaymentMethodSelector
                    amountKwd={rosterFee}
                    selectedMethodId={rosterSelectedPm?.id ?? ''}
                    onSelectMethod={(m) => {
                      setRosterSelectedPm(m);
                      setRosterIsSplit(false);
                      setRosterBreakdown(getDefaultPaymentBreakdown(m.channelBucket, rosterFee));
                    }}
                    allowSplit={true}
                    isSplit={rosterIsSplit}
                    onToggleSplit={setRosterIsSplit}
                    splitBreakdown={effectiveRosterBreakdown}
                    onChangeSplitBreakdown={setRosterBreakdown}
                    label={t.academy.paymentChannel}
                    compact={true}
                  />
                  {rosterIsSplit && !rosterSplitValidation.valid && (
                    <p className="text-[11px] text-red-500 font-medium">
                      {t.billing.paymentMismatchError}
                    </p>
                  )}
                  <div>
                    <label htmlFor="aca-roster-remarks" className="block text-xs font-medium mb-1">
                      {t.billing.remarks}
                    </label>
                    <input
                      id="aca-roster-remarks"
                      data-testid="academy-roster-remarks-input"
                      type="text"
                      maxLength={500}
                      value={rosterRemarks}
                      onChange={(e) => setRosterRemarks(e.target.value)}
                      placeholder={t.billing.remarksPlaceholder}
                      className="desk-field w-full desk-panel"
                    />
                  </div>
                </div>
              )}
            </div>

            <p className="text-xs text-desk-muted">{eligibilityMessage}</p>
            <div className="max-h-64 overflow-y-auto divide-y divide-desk-line rounded-xl border border-desk-line">
              {members
                .filter(
                  (m) => liveRosterProgram.enrolledMemberIds.includes(m.id) ||
                    canEnrollInAcademy(liveRosterProgram, m)
                )
                .map((m) => {
                  const enrolled = liveRosterProgram.enrolledMemberIds.includes(m.id);
                  const memberReceipt = enrolled
                    ? receipts.find(
                        (r) =>
                          r.memberId === m.id &&
                          r.status !== 'CANCELLED' &&
                          r.items.some(
                            (it) =>
                              it.category === 'academy' &&
                              it.descriptionEn.includes(liveRosterProgram.nameEn)
                          )
                      )
                    : undefined;
                  return (
                    <div
                      key={m.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-desk-raised"
                    >
                      <label className="flex-1 flex items-center gap-2.5 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={enrolled}
                          data-testid={`roster-toggle-${m.memberCode}`}
                          onChange={() => {
                            if (!enrolled && issueReceiptOnRosterEnroll) {
                              if (rosterFee > 0 && !hasPermittedMethod) {
                                toast.error(
                                  language === 'ar'
                                    ? 'لا توجد وسيلة دفع مفعّلة لحسابك. لا يمكن تحصيل المبلغ.'
                                    : 'No payment methods are enabled for your account. Collection is blocked.'
                                );
                                return;
                              }
                              const chosenPm = rosterIsSplit
                                ? null
                                : (rosterSelectedPm ?? defaultMethod);
                              const finalRosterBreakdown = rosterIsSplit
                                ? normalizePaymentBreakdown(rosterBreakdown)
                                : getDefaultPaymentBreakdown(
                                    chosenPm?.channelBucket ?? 'knet',
                                    rosterFee
                                  );
                              if (rosterIsSplit && rosterFee > 0) {
                                const check = validatePaymentBreakdown(
                                  rosterFee,
                                  finalRosterBreakdown
                                );
                                if (!check.valid) {
                                  toast.error(t.billing.paymentMismatchError);
                                  return;
                                }
                              }
                              const effectiveRosterMethod = rosterIsSplit
                                ? inferPaymentMethodFromBreakdown(finalRosterBreakdown)
                                : (chosenPm?.channelBucket ?? 'knet');
                              const created = issueAcademyReceipt(liveRosterProgram.id, m.id, {
                                paymentMethod: effectiveRosterMethod,
                                paymentMethodId: chosenPm?.id,
                                paymentMethodLabelEn: chosenPm?.nameEn,
                                paymentMethodLabelAr: chosenPm?.nameAr,
                                paymentBreakdown: finalRosterBreakdown,
                                remarks: rosterRemarks.trim() || undefined,
                              });
                              if (created) {
                                toast.success(`${created.receiptNumber} · ${m.memberCode}`);
                                setPreviewReceipt(created);
                              } else {
                                toast.error(eligibilityMessage);
                              }
                            } else {
                              toggleMemberAcademyEnrollment(liveRosterProgram.id, m.id);
                            }
                          }}
                          className="rounded border-desk-line text-[#00AEEF]"
                        />
                        <div className="min-w-0">
                          <div className="font-medium truncate">
                            {language === 'ar' ? m.fullNameAr : m.fullNameEn}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">{m.memberCode}</div>
                        </div>
                      </label>
                      {memberReceipt && (
                        <button
                          type="button"
                          onClick={() => setPreviewReceipt(memberReceipt)}
                          data-testid={`roster-print-${m.memberCode}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-desk-line hover:border-[#00D9F5] text-[10.5px] font-medium shrink-0"
                        >
                          <Printer className="h-3 w-3 text-[#00AEEF]" />
                          <span>{t.academy.printReceipt}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </ModalDialog>

      <ReceiptPreviewModal
        receipt={previewReceipt}
        language={language}
        onClose={() => setPreviewReceipt(null)}
      />

      <ConfirmModal
        open={Boolean(confirmCancelProg)}
        onClose={() => setConfirmCancelProg(null)}
        onConfirm={() => {
          if (!confirmCancelProg) return;
          toggleAcademyProgramActive(confirmCancelProg.id);
          toast.info(t.academy.cancelProgram);
        }}
        title={t.common.confirmCancelTitle}
        description={t.common.confirmCancelDesc}
        confirmLabel={t.academy.cancelProgram}
        cancelLabel={t.common.close}
        tone="warning"
        confirmTestId="confirm-cancel-academy-btn"
      />

      <ConfirmModal
        open={Boolean(confirmDeleteProg)}
        onClose={() => setConfirmDeleteProg(null)}
        onConfirm={() => {
          if (!confirmDeleteProg) return;
          deleteAcademyProgram(confirmDeleteProg.id);
          toast.success(t.academy.deleteProgram);
        }}
        title={t.common.confirmDeleteTitle}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.academy.deleteProgram}
        cancelLabel={t.common.cancel}
        tone="danger"
        confirmTestId="confirm-delete-academy-btn"
      />
    </div>
  );
}
