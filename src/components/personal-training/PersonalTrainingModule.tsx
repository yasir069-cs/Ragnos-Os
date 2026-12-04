import { isAdultPtEligible, samePtClientAndStart } from '../../lib/trainingEligibility';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Dumbbell,
  Edit3,
  Plus,
  Printer,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { PtRateTier } from '../../data/mockData';
import type { DeskPlan } from '../../lib/operationsDesk';
import { getTranslations } from '../../i18n/translations';
import {
  getKuwaitTodayIso,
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
  KnetCardBrand,
  PaymentBreakdown,
  PaymentMethodConfig,
  PersonalTrainingAssignment,
  PtCategory,
  PtSessionLog,
  Receipt,
} from '../../types/ragnos';
import { ReceiptPreviewModal } from '../billing/ReceiptPreviewModal';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { KnetCardBrandSelector, PaymentMethodSelector, usePermittedPaymentMethods } from '../shared/PaymentMethodSelector';
import { MemberSearchSelect } from '../shared/MemberSearchSelect';
import { ConfirmModal, EmptyState, ModalDialog, StatusText } from '../shared/UiPrimitives';

import { OperationsDeskPanel } from '../operations/OperationsDeskPanel';
import { useOperationsDesk } from '../operations/useOperationsDesk';

type MemberRate = Omit<PtRateTier, 'category'> & { category: PtCategory; duration: number };

export function PersonalTrainingModule() {
  const memberCatalogue = useOperationsDesk('member-pt');
  const language = useRagnosStore((state) => state.language);
  const section = useRagnosStore((state) => state.setActiveSection);
  const [tab, setTab] = useState<'members' | 'non-members' | 'member-plans'>('members');
  const ar = language === 'ar';
  return <div className="space-y-4">
    <header className="desk-module-header">
      <h1 className="desk-heading">{ar ? 'التدريب الشخصي · 18+' : 'Personal training · 18+'}</h1>
    </header>
    <nav aria-label={ar ? 'أقسام التدريب' : 'Personal training sections'} className="flex flex-wrap gap-2">
      {([
        ['members', ar ? 'المشتركون' : 'Members'],
        ['non-members', ar ? 'غير المشتركين' : 'Non-members'],
        ['member-plans', ar ? 'خطط المشتركين' : 'Member plans'],
      ] as const).map(([key, name]) => <button key={key} type="button" aria-pressed={tab === key}
        className={tab === key ? 'desk-primary' : 'desk-control'} onClick={() => setTab(key)}>{name}</button>)}
      <button type="button" className="desk-control" onClick={() => section('trainers')}>{ar ? 'مدربو النادي' : 'Gym trainers'}</button>
    </nav>
    {tab === 'members' && <>
      {memberCatalogue.error && <div className="desk-panel flex items-center gap-2 p-3 text-sm">
        <p>{memberCatalogue.error}</p>
        <button type="button" className="desk-control" onClick={memberCatalogue.refresh}>{ar ? 'إعادة المحاولة' : 'Retry'}</button>
      </div>}
      {memberCatalogue.state && <MemberPersonalTraining catalogue={memberCatalogue.state.plans} />}
    </>}
    {tab === 'non-members' && <NonMemberPersonalTraining />}
    {tab === 'member-plans' && <OperationsDeskPanel deskKey="pt" controller={memberCatalogue} memberPlans />}
  </div>;
}

function NonMemberPersonalTraining() {
  const controller = useOperationsDesk('pt');
  return <OperationsDeskPanel deskKey="pt" controller={controller} />;
}

function MemberPersonalTraining({ catalogue }: { catalogue: DeskPlan[] }) {
  const {
    language,
    auth,
    members,
    staff,
    personalTraining: allAssignments,
    ptLogs: allLogs,
    receipts,
    settings,
    pendingMemberService,
    clearPendingMemberService,
    checkoutMemberPt,
    updatePtPackage,
    cancelPtPackage,
    deletePtPackage,
    logPtSession,
    updatePtSessionLog,
    deletePtSessionLog,
  } = useRagnosStore();
  const t = getTranslations(language);

  const personalTraining = allAssignments.filter((entry) => entry.clientType !== 'non_member');
  const assignmentIds = new Set(personalTraining.map((entry) => entry.id));
  const ptLogs = allLogs.filter((entry) => assignmentIds.has(entry.assignmentId));
  const trainers = staff.filter((entry) => entry.status === 'active' &&
    (entry.role === 'Senior Coach' || entry.role === 'Trainer'));

  const [assignOpen, setAssignOpen] = useState(false);
  const checkoutKey = useRef('');
  const submittingRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingPt, setEditingPt] = useState<PersonalTrainingAssignment | null>(null);
  const [selectedTierId, setSelectedTierId] = useState<string>('pt-rate-adult-12');
  const [sessionDuration, setSessionDuration] = useState(45);
  const [knetCardBrand, setKnetCardBrand] = useState<KnetCardBrand>();
  const [ptCategory, setPtCategory] = useState<PtCategory>('gym_adult');
  const [memberId, setMemberId] = useState(members[0]?.id ?? '');
  const [trainerId, setTrainerId] = useState(trainers[0]?.id ?? staff[0]?.id ?? '');
  const [packageNameEn, setPackageNameEn] = useState('12 Sessions (Gym PT · 45 Min)');
  const [packageNameAr, setPackageNameAr] = useState('١٢ جلسة (تدريب شخصي · ٤٥ دقيقة)');
  const [totalSessions, setTotalSessions] = useState('12');
  const [priceKwd, setPriceKwd] = useState('100.000');
  const [ptRemarks, setPtRemarks] = useState('');
  const { permitted: permittedPaymentMethods, defaultMethod, hasPermittedMethod } =
    usePermittedPaymentMethods();
  const [selectedPm, setSelectedPm] = useState<PaymentMethodConfig | null>(defaultMethod);
  const [isSplit, setIsSplit] = useState(false);
  const [paymentBreakdown, setPaymentBreakdown] = useState<PaymentBreakdown>(
    getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', 100)
  );
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);

  const [logTargetId, setLogTargetId] = useState<string | null>(null);
  const [sessionNotes, setSessionNotes] = useState('');

  const [confirmCancelPt, setConfirmCancelPt] = useState<PersonalTrainingAssignment | null>(null);
  const [confirmDeletePt, setConfirmDeletePt] = useState<PersonalTrainingAssignment | null>(null);

  const [editingLog, setEditingLog] = useState<PtSessionLog | null>(null);
  const [editLogNotes, setEditLogNotes] = useState('');
  const [editLogDate, setEditLogDate] = useState(getKuwaitTodayIso);
  const [editLogTime, setEditLogTime] = useState('10:00');
  const [confirmDeleteLog, setConfirmDeleteLog] = useState<PtSessionLog | null>(null);

  const rates: MemberRate[] = catalogue.filter((entry) => entry.scope === 'member' && entry.active).map((entry) => ({
    id: entry.id, category: entry.category === 'time_based' || entry.category === 'visit_count' ? 'gym_adult' : entry.category,
    labelEn: entry.nameEn, labelAr: entry.nameAr, sessions: entry.units, memberPriceKwd: entry.feeKwd,
    duration: entry.duration,
  }));
  const adultRates = rates.filter((rate) => rate.category === 'gym_adult');
  const adultMembers = members.filter((member) => isAdultPtEligible(member.dob, editingPt?.startDate));
  const ageMessage = language === 'ar'
    ? 'التدريب الشخصي للبالغين من عمر ١٨ سنة. يرجى إدخال تاريخ الميلاد أو استخدام الأكاديمية للناشئين.'
    : 'Personal Training requires a date of birth showing age 18+. Younger clients can enroll in Academy.';
  const swimRates = rates.filter((r) => r.category === 'swimming_private');
  const groupRates = rates.filter((r) => r.category === 'swimming_group');

  const numericPrice = roundKwd(Math.max(0, Number(priceKwd) || 0));
  const activeChannel = isSplit
    ? 'split'
    : (selectedPm?.channelBucket ?? defaultMethod?.channelBucket ?? 'knet');
  const effectivePtBreakdown = useMemo(
    () =>
      isSplit
        ? normalizePaymentBreakdown(paymentBreakdown)
        : getDefaultPaymentBreakdown(activeChannel, numericPrice),
    [isSplit, paymentBreakdown, activeChannel, numericPrice]
  );
  const splitValidation = useMemo(
    () => validatePaymentBreakdown(numericPrice, effectivePtBreakdown),
    [numericPrice, effectivePtBreakdown]
  );

  const applyTierPreset = (tier: MemberRate) => {
    setSelectedTierId(tier.id);
    setPtCategory(tier.category);
    setSessionDuration(tier.duration);
    setTotalSessions(String(tier.sessions));
    setPriceKwd(tier.memberPriceKwd.toFixed(3));
    setPackageNameEn(tier.labelEn);
    setPackageNameAr(tier.labelAr);
    setIsSplit(false);
    setKnetCardBrand(undefined);
    setPaymentBreakdown(getDefaultPaymentBreakdown(selectedPm?.channelBucket ?? defaultMethod?.channelBucket ?? 'knet', tier.memberPriceKwd));
  };

  const openAssignFromRate = (tier: MemberRate, selectedMemberId = '') => {
    checkoutKey.current = crypto.randomUUID();
    setEditingPt(null);
    setPtRemarks('');
    setMemberId(selectedMemberId);
    const memberTrainer = members.find((member) => member.id === selectedMemberId)?.assignedTrainerId;
    setTrainerId((tier.category !== 'gym_adult'
      ? trainers.find((entry) => entry.id === 'staff-mekky')?.id : trainers.find((entry) => entry.id === memberTrainer)?.id)
      ?? trainers[0]?.id ?? '');
    setSelectedPm(defaultMethod);
    applyTierPreset(tier);
    setAssignOpen(true);
  };

  useEffect(() => {
    if (pendingMemberService?.section !== 'personal_training' || auth.role === 'trainer') return;
    const member = adultMembers.find((entry) => entry.id === pendingMemberService.memberId);
    if (!member || !rates.length) {
      toast.error(!member ? ageMessage : (language === 'ar' ? 'لا توجد خطط نشطة.' : 'No active member PT plans.'));
    } else {
      openAssignFromRate(rates[0], member.id);
    }
    clearPendingMemberService();
  }, [pendingMemberService]);

  const openEditPt = (pt: PersonalTrainingAssignment) => {
    setEditingPt(pt);
    setSelectedTierId('');
    setPtCategory(pt.category ?? 'gym_adult');
    setMemberId(pt.memberId);
    setSessionDuration(pt.sessionDurationMins ?? 45);
    setTrainerId(pt.trainerId);
    setPackageNameEn(pt.packageNameEn);
    setPackageNameAr(pt.packageNameAr);
    setTotalSessions(String(pt.totalSessions));
    setPriceKwd(pt.priceKwd.toFixed(3));
    const bd = pt.paymentBreakdown
      ? normalizePaymentBreakdown(pt.paymentBreakdown)
      : getDefaultPaymentBreakdown(pt.paymentMethod ?? 'knet', pt.priceKwd);
    const inferred = pt.paymentMethod ?? inferPaymentMethodFromBreakdown(bd);
    const matchedPm =
      permittedPaymentMethods.find((m) => m.channelBucket === inferred) || defaultMethod;
    setSelectedPm(matchedPm);
    setIsSplit(inferred === 'split');
    setPaymentBreakdown(bd);
    setPtRemarks('');
    setAssignOpen(true);
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    const sessions = Math.max(1, Math.round(Number(totalSessions) || 0));
    const price = roundKwd(Math.max(0, Number(priceKwd) || 0));
    if (!editingPt && !hasPermittedMethod && price > 0) {
      toast.error(
        language === 'ar'
          ? 'لا توجد وسيلة دفع مفعّلة لحسابك. لا يمكن تحصيل المبلغ.'
          : 'No payment methods are enabled for your account. Collection is blocked.'
      );
      return;
    }
    if (!trainerId || !packageNameEn.trim() || !memberId ||
        (!editingPt && (!rates.some((rate) => rate.id === selectedTierId) || !trainers.some((trainer) => trainer.id === trainerId)))) {
      toast.error(language === 'ar' ? 'اختر العضو والخطة والمدرب.' : 'Select a member, an active plan, and a trainer.');
      return;
    }

    const chosenPm = isSplit ? null : (selectedPm ?? defaultMethod);
    const effectiveBreakdown = isSplit
      ? normalizePaymentBreakdown(paymentBreakdown)
      : getDefaultPaymentBreakdown(chosenPm?.channelBucket ?? 'knet', price);
    const splitCheck = validatePaymentBreakdown(price, effectiveBreakdown);
    if (!splitCheck.valid) {
      toast.error(t.billing.paymentMismatchError);
      return;
    }
    if (!editingPt && effectiveBreakdown.knetKwd > 0 && !knetCardBrand) {
      toast.error(language === 'ar' ? 'اختر نوع بطاقة كي نت.' : 'Select Mastercard or Visa for KNET.');
      return;
    }
    const effectiveMethod = inferPaymentMethodFromBreakdown(effectiveBreakdown);

    const payload = {
      memberId,
      clientType: 'member' as const,
      category: ptCategory,
      sessionDurationMins: sessionDuration,
      trainerId,
      packageNameEn: packageNameEn.trim(),
      packageNameAr: packageNameAr.trim() || packageNameEn.trim(),
      totalSessions: sessions,
      priceKwd: price,
      startDate: editingPt?.startDate ?? getKuwaitTodayIso(),
      goalEn: editingPt?.goalEn ?? '',
      goalAr: editingPt?.goalAr ?? '',
      paymentMethod: effectiveMethod,
      paymentBreakdown: effectiveBreakdown,
    };

    const dob = members.find((member) => member.id === memberId)?.dob;
    if ((!editingPt || !samePtClientAndStart(editingPt, payload)) &&
        (ptCategory === 'gym_youth' || !isAdultPtEligible(dob, payload.startDate))) {
      toast.error(ageMessage);
      return;
    }

    if (editingPt) {
      updatePtPackage(editingPt.id, payload);
      toast.success(t.personalTraining.editPackage);
    } else {
      const plan = catalogue.find((entry) => entry.id === selectedTierId);
      if (!plan) return;
      submittingRef.current = true;
      setIsSubmitting(true);
      try {
        const created = await checkoutMemberPt({
          requestId: checkoutKey.current, memberId, trainerId, planId: plan.id,
          expectedFee: price, expectedDuration: sessionDuration, expectedUnits: sessions,
          knetCardBrand: effectiveBreakdown.knetKwd > 0 ? knetCardBrand : undefined,
          paymentMethodId: chosenPm?.id, paymentBreakdown: effectiveBreakdown,
          format: settings.defaultReceiptFormat, remarks: ptRemarks.trim() || undefined,
        }, plan);
        if (!created.receipt) {
          toast.error(created.error || (language === 'ar' ? 'تعذر حفظ الحجز' : 'The booking could not be saved.'));
          return;
        }
        toast.success(`${t.personalTraining.assignPt} · ${created.receipt.receiptNumber}`);
        setPreviewReceipt(created.receipt);
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    }
    setAssignOpen(false);
    setEditingPt(null);
  };

  const handleLogSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!logTargetId) return;
    logPtSession({ assignmentId: logTargetId, notes: sessionNotes });
    toast.success(t.personalTraining.logSession);
    setLogTargetId(null);
    setSessionNotes('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="desk-caption">{personalTraining.filter((entry) => entry.status === 'active').length} {t.common.active} · {ptLogs.length} {t.personalTraining.completed}</p>
        <button type="button" className="desk-primary" disabled={!rates.length} onClick={() => {
          const first = adultRates[0] ?? swimRates[0];
          if (first && auth.role !== 'trainer') openAssignFromRate(first);
        }}><Plus size={16} />{t.personalTraining.assignPt}</button>
      </div>
      <section className="overflow-x-auto rounded-xl border border-desk-line bg-desk-panel">
        <table className="desk-table text-sm">
          <thead className="desk-table-head"><tr>
            <th scope="col" className="p-3 text-start">{t.personalTraining.planTierPreset}</th>
            <th scope="col" className="p-3 text-start">{t.personalTraining.sessions}</th>
            <th scope="col" className="p-3 text-start">{t.plans.priceKwd}</th>
            <th scope="col" className="p-3 text-end">{t.common.actions}</th>
          </tr></thead>
          <tbody className="divide-y divide-desk-line">
            {rates.map((rate) => <tr key={rate.id}>
              <td className="p-3">{language === 'ar' ? rate.labelAr : rate.labelEn}</td>
              <td className="p-3">{rate.sessions}</td>
              <td className="p-3">{formatKwd(rate.memberPriceKwd, language)}</td>
              <td className="p-3 text-end"><button type="button" className="desk-control" disabled={auth.role === 'trainer'} onClick={() => openAssignFromRate(rate)}>{t.personalTraining.assignPt}</button></td>
            </tr>)}
          </tbody>
        </table>
      </section>

      {/* Active PT Packages */}
      {personalTraining.length === 0 ? (
        <div className="desk-panel">
          <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
          {personalTraining.map((pt) => {
            const member = members.find((m) => m.id === pt.memberId);
            const trainer = staff.find((s) => s.id === pt.trainerId);
            const remaining = Math.max(0, pt.totalSessions - pt.completedSessions);
            const pct = Math.min(100, Math.round((pt.completedSessions / Math.max(1, pt.totalSessions)) * 100));
            const clientLabel = member ? language === 'ar' ? member.fullNameAr : member.fullNameEn : '—';

            return (
              <div
                key={pt.id}
                className="desk-panel p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-desk-ink">
                        {language === 'ar' ? pt.packageNameAr : pt.packageNameEn}
                      </h2>
                      <div className="text-xs text-[#00AEEF] font-medium mt-0.5">{clientLabel}</div>
                    </div>
                    <StatusText
                      status={
                        pt.status === 'active'
                          ? 'success'
                          : pt.status === 'completed'
                            ? 'gold'
                            : 'neutral'
                      }
                      label={
                        pt.status === 'active'
                          ? t.common.active
                          : pt.status === 'cancelled'
                            ? t.common.cancelled
                            : t.personalTraining.completed
                      }
                    />
                  </div>

                  <div className="mt-3 text-xs text-desk-secondary space-y-1">
                    <div className="flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                      <span>
                        {t.personalTraining.trainer}:{' '}
                        <strong>
                          {trainer ? (language === 'ar' ? trainer.fullNameAr : trainer.fullNameEn) : '—'}
                        </strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Dumbbell className="h-3.5 w-3.5 text-slate-400" />
                    </div>
                  </div>

                  {/* Progress */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-[11px] text-desk-muted tabular-nums mb-1.5">
                      <span>
                        {t.personalTraining.completed}: {pt.completedSessions}/{pt.totalSessions}
                      </span>
                      <span>
                        {t.personalTraining.remaining}: {remaining} · {pt.sessionDurationMins ?? 45}m
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-desk-fill"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-desk-line space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono font-semibold tabular-nums">
                        {formatKwd(pt.priceKwd, language)}
                      </div>
                      <div className="text-[10.5px] font-mono text-desk-muted">
                        {formatPaymentBreakdownText(
                          {
                            grandTotalKwd: pt.priceKwd,
                            paidAmountKwd: pt.priceKwd,
                            paymentMethod: pt.paymentMethod ?? 'knet',
                            paymentBreakdown: pt.paymentBreakdown,
                          },
                          language
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={remaining <= 0 || pt.status === 'cancelled'}
                      onClick={() => {
                        setLogTargetId(pt.id);
                        setSessionNotes('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00AEEF]/15 text-desk-accent hover:bg-[#00AEEF]/25 text-xs font-semibold disabled:opacity-40 transition-colors"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t.personalTraining.logSession}</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {pt.receiptId && (
                      <button
                        type="button"
                        onClick={() => {
                          const linked = receipts.find((r) => r.id === pt.receiptId);
                          if (linked) setPreviewReceipt(linked);
                        }}
                        data-testid={`print-pt-receipt-${pt.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-desk-line hover:border-[#00D9F5] text-[11px] font-medium"
                      >
                        <Printer className="h-3 w-3 text-[#00AEEF]" />
                        <span>{t.personalTraining.printReceipt}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditPt(pt)}
                      data-testid={`edit-pt-${pt.id}`}
                      aria-label={`${t.personalTraining.editPackage} ${pt.packageNameEn}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-desk-line hover:border-[#00D9F5] text-[11px] font-medium"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>{t.common.edit}</span>
                    </button>
                    {pt.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelPt(pt)}
                        data-testid={`cancel-pt-${pt.id}`}
                        aria-label={`${t.personalTraining.cancelPackage} ${pt.packageNameEn}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-[11px] font-medium"
                      >
                        <XCircle className="h-3 w-3" />
                        <span>{t.personalTraining.cancelPackage}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePt(pt)}
                      data-testid={`delete-pt-${pt.id}`}
                      aria-label={`${t.personalTraining.deletePackage} ${pt.packageNameEn}`}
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
      )}

      {/* Recent PT Session Logs */}
      <div className="desk-panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-desk-line text-sm font-semibold">
          {t.personalTraining.recentSessions}
        </div>
        <div className="divide-y divide-desk-line text-xs">
          {ptLogs.length === 0 ? (
            <div className="p-5 text-slate-500 text-center">{t.common.emptyTitle}</div>
          ) : (
            ptLogs.map((log) => {
              const member = members.find((m) => m.id === log.memberId);
              const trainer = staff.find((s) => s.id === log.trainerId);
              return (
                <div
                  key={log.id}
                  className="px-5 py-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-semibold">
                      {member
                        ? language === 'ar'
                          ? member.fullNameAr
                          : member.fullNameEn
                        : language === 'ar'
                          ? 'عميل غير مشترك'
                          : 'Non-Member Client'}
                    </span>
                    <span className="text-slate-400 mx-2">·</span>
                    <span className="text-[#00AEEF]">
                      {trainer ? (language === 'ar' ? trainer.fullNameAr : trainer.fullNameEn) : '—'}
                    </span>
                    <span className="text-slate-400 mx-2">·</span>
                    <span className="text-desk-muted">{log.notes}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-500 tabular-nums">
                      {log.date} · {log.time}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLog(log);
                        setEditLogNotes(log.notes);
                        setEditLogDate(log.date);
                        setEditLogTime(log.time);
                      }}
                      aria-label={`${t.personalTraining.editLog} ${log.date}`}
                      className="px-2 py-1 rounded-lg border border-desk-line hover:border-[#00D9F5] text-[11px]"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteLog(log)}
                      aria-label={`${t.personalTraining.deleteLog} ${log.date}`}
                      className="px-2 py-1 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Assign / Edit PT Modal */}
      <ModalDialog
        open={assignOpen}
        onClose={() => {
          setAssignOpen(false);
          setEditingPt(null);
        }}
        title={editingPt ? t.personalTraining.editPackage : t.personalTraining.assignPt}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleAssignSubmit}>
          <fieldset disabled={isSubmitting} className="min-w-0 space-y-4">
          <p className="text-xs text-desk-muted">{ageMessage}</p>
          <div>
            <label htmlFor="pt-tier-preset" className="block text-xs font-medium mb-1">
              {t.personalTraining.planTierPreset}
            </label>
            <select
              id="pt-tier-preset"
              value={selectedTierId}
              onChange={(e) => {
                const tier = rates.find((r) => r.id === e.target.value);
                if (tier) applyTierPreset(tier);
              }}
              className="desk-field w-full"
            >
              <option value="">{language === 'ar' ? 'اختر خطة' : 'Choose a plan'}</option>
              <optgroup label={t.personalTraining.gymAdultTitle}>
                {adultRates.map((r) => (
                  <option key={r.id} value={r.id}>
                    {language === 'ar' ? r.labelAr : r.labelEn} · {formatKwd(r.memberPriceKwd, language)}
                  </option>
                ))}
              </optgroup>
              <optgroup label={t.personalTraining.swimPrivateTitle}>
                {swimRates.map((r) => (
                  <option key={r.id} value={r.id}>
                    {language === 'ar' ? r.labelAr : r.labelEn} · {formatKwd(r.memberPriceKwd, language)}
                  </option>
                ))}
              </optgroup>
              <optgroup label={language === 'ar' ? 'حصص سباحة جماعية' : 'Swimming group classes'}>
                {groupRates.map((rate) => <option key={rate.id} value={rate.id}>
                  {language === 'ar' ? rate.labelAr : rate.labelEn} · {formatKwd(rate.memberPriceKwd, language)}
                </option>)}
              </optgroup>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="pt-member" className="block text-xs font-medium mb-1">
                  {t.billing.member}
                </label>
                <MemberSearchSelect id="pt-member" label={t.billing.member} language={language} selectedId={memberId}
                  onSelect={setMemberId} members={members.filter((member) =>
                    adultMembers.includes(member) || editingPt?.memberId === member.id)} />
              </div>


            <div>
              <label htmlFor="pt-trainer" className="block text-xs font-medium mb-1">
                {t.personalTraining.trainer}
              </label>
              <select
                id="pt-trainer"
                value={trainerId}
                onChange={(e) => setTrainerId(e.target.value)}
                className="desk-field w-full"
              >
                {staff.filter((entry) => trainers.includes(entry) || entry.id === editingPt?.trainerId).map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {language === 'ar' ? tr.fullNameAr : tr.fullNameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pt-pkg-en" className="block text-xs font-medium mb-1">
                {t.personalTraining.packageNameEn}
              </label>
              <input
                id="pt-pkg-en"
                type="text"
                value={packageNameEn}
                readOnly={!editingPt}
                onChange={(e) => setPackageNameEn(e.target.value)}
                className="desk-field w-full"
              />
            </div>
            <div>
              <label htmlFor="pt-pkg-ar" className="block text-xs font-medium mb-1">
                {t.personalTraining.packageNameAr}
              </label>
              <input
                id="pt-pkg-ar"
                type="text"
                dir="rtl"
                value={packageNameAr}
                readOnly={!editingPt}
                onChange={(e) => setPackageNameAr(e.target.value)}
                className="desk-field w-full"
              />
              <ArabicSuggestHelper
                englishValue={packageNameEn}
                arabicValue={packageNameAr}
                onApply={setPackageNameAr}
              />
            </div>
            <div>
              <label htmlFor="pt-sessions" className="block text-xs font-medium mb-1">
                {t.personalTraining.sessions}
              </label>
              <input
                id="pt-sessions"
                type="number"
                min={1}
                value={totalSessions}
                readOnly={!editingPt}
                onChange={(e) => setTotalSessions(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="pt-price" className="block text-xs font-medium mb-1">
                {t.plans.priceKwd}
              </label>
              <input
                id="pt-price"
                type="number"
                step="0.001"
                min={0}
                value={priceKwd}
                readOnly={!editingPt}
                onChange={(e) => {
                  setPriceKwd(e.target.value);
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
          </div>

          <div className="rounded-xl border border-desk-line bg-desk-nav p-3.5 space-y-2">
            <PaymentMethodSelector
              amountKwd={numericPrice}
              selectedMethodId={selectedPm?.id ?? ''}
              onSelectMethod={(m) => {
                setSelectedPm(m);
                setIsSplit(false);
                setPaymentBreakdown(getDefaultPaymentBreakdown(m.channelBucket, numericPrice));
              }}
              allowSplit={true}
              isSplit={isSplit}
              onToggleSplit={setIsSplit}
              splitBreakdown={effectivePtBreakdown}
              onChangeSplitBreakdown={setPaymentBreakdown}
              label={t.personalTraining.paymentChannel}
            />
            {!editingPt && effectivePtBreakdown.knetKwd > 0 && (
              <KnetCardBrandSelector name="member-pt-knet" value={knetCardBrand} onChange={setKnetCardBrand} />
            )}
            {isSplit && !splitValidation.valid && (
              <p className="text-[11px] text-red-500 font-medium">
                {t.billing.paymentMismatchError}
              </p>
            )}
          </div>

          {!editingPt && (
            <div>
              <label htmlFor="pt-remarks" className="block text-xs font-medium mb-1">
                {t.billing.remarks}
              </label>
              <input
                id="pt-remarks"
                data-testid="pt-remarks-input"
                type="text"
                maxLength={500}
                value={ptRemarks}
                onChange={(e) => setPtRemarks(e.target.value)}
                placeholder={t.billing.remarksPlaceholder}
                className="desk-field w-full"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-desk-line">
            <button
              type="button"
              onClick={() => setAssignOpen(false)}
              className="desk-control text-sm"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              data-testid="save-pt-package-btn"
              disabled={!editingPt && !hasPermittedMethod && numericPrice > 0}
              className="desk-primary text-sm disabled:opacity-50"
            >
              {t.common.save}
            </button>
          </div>
          </fieldset>
        </form>
      </ModalDialog>

      {/* Log Session Modal */}
      <ModalDialog
        open={Boolean(logTargetId)}
        onClose={() => setLogTargetId(null)}
        title={t.personalTraining.logSession}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleLogSubmit} className="space-y-4">
          <div>
            <label htmlFor="pt-log-notes" className="block text-xs font-medium mb-1">
              {language === 'ar' ? 'ملاحظات التمرين' : 'Workout & Session Notes'}
            </label>
            <textarea
              id="pt-log-notes"
              rows={3}
              value={sessionNotes}
              onChange={(e) => setSessionNotes(e.target.value)}
              placeholder={
                language === 'ar'
                  ? 'مثال: تمرين صدر وظهر + ٢٠ دقيقة كارديو'
                  : 'e.g. Upper body hypertrophy + 15 min conditioning'
              }
              className="desk-field w-full"
            />
          </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLogTargetId(null)}
                className="desk-control text-sm"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="desk-primary text-sm"
              >
                {t.common.save}
              </button>
            </div>
          </form>
        </ModalDialog>

      {/* Edit Session Log Modal */}
      <ModalDialog
        open={Boolean(editingLog)}
        onClose={() => setEditingLog(null)}
        title={t.personalTraining.editLog}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!editingLog) return;
            updatePtSessionLog(editingLog.id, {
              notes: editLogNotes.trim(),
              date: editLogDate,
              time: editLogTime,
            });
            toast.success(t.personalTraining.editLog);
            setEditingLog(null);
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pt-edit-log-date" className="block text-xs font-medium mb-1">
                {t.members.startDate}
              </label>
              <input
                id="pt-edit-log-date"
                type="date"
                value={editLogDate}
                onChange={(e) => setEditLogDate(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="pt-edit-log-time" className="block text-xs font-medium mb-1">
                {t.trainers.loginTime}
              </label>
              <input
                id="pt-edit-log-time"
                type="text"
                value={editLogTime}
                onChange={(e) => setEditLogTime(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
          </div>
          <div>
            <label htmlFor="pt-edit-log-notes" className="block text-xs font-medium mb-1">
              {language === 'ar' ? 'ملاحظات التمرين' : 'Workout & Session Notes'}
            </label>
            <textarea
              id="pt-edit-log-notes"
              rows={3}
              value={editLogNotes}
              onChange={(e) => setEditLogNotes(e.target.value)}
              className="desk-field w-full"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingLog(null)}
              className="desk-control text-sm"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="desk-primary text-sm"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmModal
        open={Boolean(confirmCancelPt)}
        onClose={() => setConfirmCancelPt(null)}
        onConfirm={() => {
          if (!confirmCancelPt) return;
          cancelPtPackage(confirmCancelPt.id);
          toast.info(t.personalTraining.cancelPackage);
        }}
        title={t.common.confirmCancelTitle}
        description={t.common.confirmCancelDesc}
        confirmLabel={t.personalTraining.cancelPackage}
        cancelLabel={t.common.close}
        tone="warning"
        confirmTestId="confirm-cancel-pt-btn"
      />

      <ConfirmModal
        open={Boolean(confirmDeletePt)}
        onClose={() => setConfirmDeletePt(null)}
        onConfirm={() => {
          if (!confirmDeletePt) return;
          deletePtPackage(confirmDeletePt.id);
          toast.success(t.personalTraining.deletePackage);
        }}
        title={t.common.confirmDeleteTitle}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.personalTraining.deletePackage}
        cancelLabel={t.common.cancel}
        tone="danger"
        confirmTestId="confirm-delete-pt-btn"
      />

      <ConfirmModal
        open={Boolean(confirmDeleteLog)}
        onClose={() => setConfirmDeleteLog(null)}
        onConfirm={() => {
          if (!confirmDeleteLog) return;
          deletePtSessionLog(confirmDeleteLog.id);
          toast.success(t.personalTraining.deleteLog);
        }}
        title={t.common.confirmDeleteTitle}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.personalTraining.deleteLog}
        cancelLabel={t.common.cancel}
        tone="danger"
        confirmTestId="confirm-delete-pt-log-btn"
      />

      <ReceiptPreviewModal
        receipt={previewReceipt}
        language={language}
        onClose={() => setPreviewReceipt(null)}
      />
    </div>
  );
}
