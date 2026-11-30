import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Dumbbell,
  Edit3,
  Plus,
  Printer,
  Trash2,
  UserCheck,
  Waves,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { PT_RATE_CARDS, type PtRateTier, TODAY_ISO } from '../../data/mockData';
import { getTranslations } from '../../i18n/translations';
import {
  formatKwd,
  formatPaymentBreakdownText,
  getDefaultPaymentBreakdown,
  inferPaymentMethodFromBreakdown,
  isValidKuwaitPhone,
  normalizePaymentBreakdown,
  roundKwd,
  validatePaymentBreakdown,
} from '../../lib/gymCalculations';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type {
  PaymentBreakdown,
  PaymentMethodConfig,
  PersonalTrainingAssignment,
  PtCategory,
  PtSessionLog,
  Receipt,
} from '../../types/ragnos';
import { ReceiptPreviewModal } from '../billing/ReceiptPreviewModal';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { KuwaitPhoneInput } from '../shared/KuwaitInputs';
import { PaymentMethodSelector, usePermittedPaymentMethods } from '../shared/PaymentMethodSelector';
import { ConfirmModal, EmptyState, ModalDialog, StatusText } from '../shared/UiPrimitives';

export function PersonalTrainingModule() {
  const {
    language,
    members,
    staff,
    personalTraining,
    ptLogs,
    receipts,
    settings,
    assignPtPackage,
    updatePtPackage,
    cancelPtPackage,
    deletePtPackage,
    logPtSession,
    updatePtSessionLog,
    deletePtSessionLog,
  } = useRagnosStore();
  const t = getTranslations(language);

  const trainers = staff.filter((s) => s.role === 'Senior Coach' || s.role === 'Trainer');

  const [assignOpen, setAssignOpen] = useState(false);
  const [editingPt, setEditingPt] = useState<PersonalTrainingAssignment | null>(null);
  const [selectedTierId, setSelectedTierId] = useState<string>('pt-rate-adult-12');
  const [clientType, setClientType] = useState<'member' | 'non_member'>('member');
  const [ptCategory, setPtCategory] = useState<PtCategory>('gym_adult');
  const [memberId, setMemberId] = useState(members[0]?.id ?? '');
  const [walkInNameEn, setWalkInNameEn] = useState('');
  const [walkInNameAr, setWalkInNameAr] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [trainerId, setTrainerId] = useState(trainers[0]?.id ?? staff[0]?.id ?? '');
  const [packageNameEn, setPackageNameEn] = useState('12 Sessions (Gym PT · 45 Min)');
  const [packageNameAr, setPackageNameAr] = useState('١٢ جلسة (تدريب شخصي · ٤٥ دقيقة)');
  const [totalSessions, setTotalSessions] = useState('12');
  const [priceKwd, setPriceKwd] = useState('100.000');
  const [goalEn, setGoalEn] = useState('Strength & Body Conditioning');
  const [goalAr, setGoalAr] = useState('القوة واللياقة البدنية');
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
  const [editLogDate, setEditLogDate] = useState(TODAY_ISO);
  const [editLogTime, setEditLogTime] = useState('10:00');
  const [confirmDeleteLog, setConfirmDeleteLog] = useState<PtSessionLog | null>(null);

  const adultRates = PT_RATE_CARDS.filter((r) => r.category === 'gym_adult');
  const youthRates = PT_RATE_CARDS.filter((r) => r.category === 'gym_youth');
  const swimRates = PT_RATE_CARDS.filter((r) => r.category === 'swimming_private');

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

  const applyTierPreset = (tier: PtRateTier, asNonMember: boolean) => {
    const price =
      asNonMember && tier.nonMemberPriceKwd ? tier.nonMemberPriceKwd : tier.memberPriceKwd;
    setSelectedTierId(tier.id);
    setPtCategory(tier.category);
    setTotalSessions(String(tier.sessions));
    setPriceKwd(price.toFixed(3));
    setPackageNameEn(
      asNonMember
        ? `${tier.sessions} Sessions Gym PT (Non-Member · 45 Min)`
        : tier.labelEn
    );
    setPackageNameAr(
      asNonMember
        ? `${tier.sessions} جلسة تدريب شخصي (غير مشترك · ٤٥ دقيقة)`
        : tier.labelAr
    );
    setGoalEn(
      tier.category === 'swimming_private'
        ? 'Private Swimming Technique (45 Min)'
        : tier.category === 'gym_youth'
          ? 'Youth Conditioning (Below 16Y)'
          : 'Strength & Conditioning'
    );
    setGoalAr(
      tier.category === 'swimming_private'
        ? 'تدريب سباحة خاص (٤٥ دقيقة)'
        : tier.category === 'gym_youth'
          ? 'لياقة الناشئين (تحت ١٦ سنة)'
          : 'القوة واللياقة البدنية'
    );
    if (!isSplit) {
      setPaymentBreakdown(
        getDefaultPaymentBreakdown(
          selectedPm?.channelBucket ?? defaultMethod?.channelBucket ?? 'knet',
          price
        )
      );
    }
  };

  const openAssignFromRate = (tier: PtRateTier, asNonMember = false) => {
    const price = asNonMember && tier.nonMemberPriceKwd ? tier.nonMemberPriceKwd : tier.memberPriceKwd;
    const defaultTrainer =
      tier.category === 'swimming_private'
        ? trainers.find((tr) => tr.id === 'staff-mekky')?.id ?? trainers[0]?.id
        : tier.category === 'gym_youth'
          ? trainers.find((tr) => tr.id === 'staff-tariq')?.id ?? trainers[0]?.id
          : trainers[0]?.id;

    setEditingPt(null);
    setPtRemarks('');
    setSelectedTierId(tier.id);
    setPtCategory(tier.category);
    setClientType(asNonMember ? 'non_member' : 'member');
    setMemberId(members[0]?.id ?? '');
    setWalkInNameEn('');
    setWalkInNameAr('');
    setWalkInPhone('');
    setTrainerId(defaultTrainer ?? staff[0]?.id ?? '');
    setTotalSessions(String(tier.sessions));
    setPriceKwd(price.toFixed(3));
    setPackageNameEn(
      asNonMember
        ? `${tier.sessions} Sessions Gym PT (Non-Member · 45 Min)`
        : tier.labelEn
    );
    setPackageNameAr(
      asNonMember
        ? `${tier.sessions} جلسة تدريب شخصي (غير مشترك · ٤٥ دقيقة)`
        : tier.labelAr
    );
    setGoalEn(
      tier.category === 'swimming_private'
        ? 'Private Swimming Technique (45 Min)'
        : tier.category === 'gym_youth'
          ? 'Youth Conditioning (Below 16Y)'
          : 'Strength & Conditioning'
    );
    setGoalAr(
      tier.category === 'swimming_private'
        ? 'تدريب سباحة خاص (٤٥ دقيقة)'
        : tier.category === 'gym_youth'
          ? 'لياقة الناشئين (تحت ١٦ سنة)'
          : 'القوة واللياقة البدنية'
    );
    setSelectedPm(defaultMethod);
    setIsSplit(false);
    setPaymentBreakdown(
      getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', price)
    );
    setAssignOpen(true);
  };

  const openEditPt = (pt: PersonalTrainingAssignment) => {
    setEditingPt(pt);
    setSelectedTierId('');
    setPtCategory(pt.category ?? 'gym_adult');
    setClientType(pt.clientType === 'non_member' ? 'non_member' : 'member');
    setMemberId(pt.clientType === 'non_member' ? members[0]?.id ?? '' : pt.memberId);
    setWalkInNameEn(pt.walkInNameEn ?? '');
    setWalkInNameAr(pt.walkInNameAr ?? '');
    setWalkInPhone(pt.walkInPhone ?? '');
    setTrainerId(pt.trainerId);
    setPackageNameEn(pt.packageNameEn);
    setPackageNameAr(pt.packageNameAr);
    setTotalSessions(String(pt.totalSessions));
    setPriceKwd(pt.priceKwd.toFixed(3));
    setGoalEn(pt.goalEn);
    setGoalAr(pt.goalAr);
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

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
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
    if (
      !trainerId ||
      !packageNameEn.trim() ||
      (clientType === 'member' && !memberId) ||
      (clientType === 'non_member' &&
        (!walkInNameEn.trim() || (walkInPhone.trim() !== '' && !isValidKuwaitPhone(walkInPhone))))
    ) {
      toast.error(
        language === 'ar'
          ? 'يرجى تعبئة الحقول المطلوبة والتأكد من صحة رقم الهاتف الكويتي (٨ أرقام)'
          : 'Complete required PT fields and ensure any Kuwait phone is 8 digits (+965).'
      );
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
    const effectiveMethod = inferPaymentMethodFromBreakdown(effectiveBreakdown);

    const payload = {
      memberId: clientType === 'member' ? memberId : 'walkin',
      clientType,
      walkInNameEn: clientType === 'non_member' ? walkInNameEn.trim() : undefined,
      walkInNameAr:
        clientType === 'non_member' ? walkInNameAr.trim() || walkInNameEn.trim() : undefined,
      walkInPhone: clientType === 'non_member' ? walkInPhone.trim() : undefined,
      category: ptCategory,
      sessionDurationMins: 45,
      trainerId,
      packageNameEn: packageNameEn.trim(),
      packageNameAr: packageNameAr.trim() || packageNameEn.trim(),
      totalSessions: sessions,
      priceKwd: price,
      startDate: editingPt?.startDate ?? TODAY_ISO,
      goalEn: goalEn.trim() || 'General Fitness',
      goalAr: goalAr.trim() || 'لياقة عامة',
      paymentMethod: effectiveMethod,
      paymentBreakdown: effectiveBreakdown,
    };

    if (editingPt) {
      updatePtPackage(editingPt.id, payload);
      toast.success(t.personalTraining.editPackage);
    } else {
      const created = assignPtPackage({
        ...payload,
        paymentMethodId: chosenPm?.id,
        paymentMethodLabelEn: chosenPm?.nameEn,
        paymentMethodLabelAr: chosenPm?.nameAr,
        format: settings.defaultReceiptFormat,
        remarks: ptRemarks.trim() || undefined,
      });
      toast.success(
        `${t.personalTraining.assignPt} · ${created.receipt.receiptNumber}`
      );
      setPreviewReceipt(created.receipt);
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t.personalTraining.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums flex flex-wrap items-center gap-2">
            <span>
              {personalTraining.filter((p) => p.status === 'active').length} {t.common.active} ·{' '}
              {ptLogs.length} {t.personalTraining.completed}
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1 text-[#0077B6] dark:text-[#00D9F5] font-medium">
              <Clock className="h-3.5 w-3.5" />
              {language === 'ar' ? 'مدة الحصة: ٤٥ دقيقة' : 'Session Duration: 45 Minutes'}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => openAssignFromRate(adultRates[2], false)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>{t.personalTraining.assignPt}</span>
        </button>
      </div>

      {/* Official Rate Cards Grid (Matching Gym PT, Below 16Y & Swimming Private Posters) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Gym PT Adult */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-bold">
                {language === 'ar' ? 'التدريب الشخصي للبالغين' : 'Gym Personal Training'}
              </h2>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'ar' ? 'عضو مقابل غير مشترك · ٤٥ دقيقة' : 'Member vs Non-Member · 45 Min'}
              </div>
            </div>
            <Dumbbell className="h-4 w-4 text-[#00AEEF]" />
          </div>

          <table className="w-full mt-2 text-xs">
            <thead>
              <tr className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 text-start">{t.personalTraining.sessions}</th>
                <th className="py-2 text-center">{language === 'ar' ? 'مشترك' : 'Member'}</th>
                <th className="py-2 text-end">{language === 'ar' ? 'غير مشترك' : 'Non-Member'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {adultRates.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 font-mono font-semibold">{r.sessions}</td>
                  <td className="py-2 text-center">
                    <button
                      type="button"
                      onClick={() => openAssignFromRate(r, false)}
                      className="px-2 py-1 rounded-lg bg-[#00AEEF]/10 hover:bg-[#00AEEF]/20 text-[#0077B6] dark:text-[#00D9F5] font-mono font-bold tabular-nums"
                    >
                      {r.memberPriceKwd} KD
                    </button>
                  </td>
                  <td className="py-2 text-end">
                    <button
                      type="button"
                      onClick={() => openAssignFromRate(r, true)}
                      className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#1A2230] hover:border-[#00D9F5] border border-transparent font-mono font-bold tabular-nums"
                    >
                      {r.nonMemberPriceKwd} KD
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Gym PT Below 16Y */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-bold">
                {language === 'ar' ? 'التدريب الشخصي (تحت ١٦ سنة)' : 'Gym PT (Below 16Y)'}
              </h2>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'ar' ? 'فئة الناشئين · ٤٥ دقيقة' : 'Youth Conditioning · 45 Min'}
              </div>
            </div>
            <UserCheck className="h-4 w-4 text-[#FF6B2C]" />
          </div>

          <table className="w-full mt-2 text-xs">
            <thead>
              <tr className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 text-start">{t.personalTraining.sessions}</th>
                <th className="py-2 text-end">{t.plans.priceKwd}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {youthRates.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 font-mono font-semibold">{r.sessions}</td>
                  <td className="py-2.5 text-end">
                    <button
                      type="button"
                      onClick={() => openAssignFromRate(r, false)}
                      className="px-2.5 py-1 rounded-lg bg-[#FF6B2C]/10 hover:bg-[#FF6B2C]/20 text-[#D9531E] dark:text-[#FF8A54] font-mono font-bold tabular-nums"
                    >
                      {r.memberPriceKwd} KD
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Swimming Pool Private Training */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-bold">
                {language === 'ar' ? 'السباحة الخاصة (فردي)' : 'Swimming Private Training'}
              </h2>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'ar' ? 'الحصص الفائتة غير قابلة للاسترجاع' : 'Single · Missed classes non-refundable'}
              </div>
            </div>
            <Waves className="h-4 w-4 text-[#00AEEF]" />
          </div>

          <table className="w-full mt-2 text-xs">
            <thead>
              <tr className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 text-start">{t.personalTraining.sessions}</th>
                <th className="py-2 text-end">{language === 'ar' ? 'السعر (فردي)' : 'Price (Single)'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {swimRates.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 font-mono font-semibold">{r.sessions}</td>
                  <td className="py-2 text-end">
                    <button
                      type="button"
                      onClick={() => openAssignFromRate(r, false)}
                      className="px-2.5 py-1 rounded-lg bg-[#00AEEF]/10 hover:bg-[#00AEEF]/20 text-[#0077B6] dark:text-[#00D9F5] font-mono font-bold tabular-nums"
                    >
                      {r.memberPriceKwd} KD
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active PT Packages */}
      {personalTraining.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F]">
          <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
          {personalTraining.map((pt) => {
            const member = members.find((m) => m.id === pt.memberId);
            const trainer = staff.find((s) => s.id === pt.trainerId);
            const remaining = Math.max(0, pt.totalSessions - pt.completedSessions);
            const pct = Math.min(100, Math.round((pt.completedSessions / Math.max(1, pt.totalSessions)) * 100));
            const clientLabel =
              pt.clientType === 'non_member'
                ? `${language === 'ar' ? pt.walkInNameAr || pt.walkInNameEn : pt.walkInNameEn} (${
                    language === 'ar' ? 'غير مشترك' : 'Non-Member'
                  })`
                : `${member ? (language === 'ar' ? member.fullNameAr : member.fullNameEn) : '—'} (${
                    member?.memberCode ?? ''
                  })`;

            return (
              <div
                key={pt.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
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

                  <div className="mt-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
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
                      <span>{language === 'ar' ? pt.goalAr : pt.goalEn}</span>
                    </div>
                  </div>

                  {/* Progress */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mb-1.5">
                      <span>
                        {t.personalTraining.completed}: {pt.completedSessions}/{pt.totalSessions}
                      </span>
                      <span>
                        {t.personalTraining.remaining}: {remaining} · {pt.sessionDurationMins ?? 45}m
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#00D9F5] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono font-semibold tabular-nums">
                        {formatKwd(pt.priceKwd, language)}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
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
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00AEEF]/15 text-[#0077B6] dark:text-[#00D9F5] hover:bg-[#00AEEF]/25 text-xs font-semibold disabled:opacity-40 transition-colors"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[11px] font-medium"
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[11px] font-medium"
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
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          {t.personalTraining.recentSessions}
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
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
                    <span className="text-slate-500 dark:text-slate-400">{log.notes}</span>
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
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[11px]"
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
        <form onSubmit={handleAssignSubmit} className="space-y-4">
          {/* Client Type Toggle (Member vs Non-Member) */}
          <div className="flex items-center gap-2 p-1 rounded-xl bg-slate-100 dark:bg-[#090D14]">
            <button
              type="button"
              onClick={() => {
                setClientType('member');
                const tier = PT_RATE_CARDS.find((r) => r.id === selectedTierId);
                if (tier) applyTierPreset(tier, false);
              }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-medium ${
                clientType === 'member'
                  ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              {language === 'ar' ? 'عضو مسجل' : 'Registered Member'}
            </button>
            <button
              type="button"
              onClick={() => {
                setClientType('non_member');
                const tier = PT_RATE_CARDS.find((r) => r.id === selectedTierId);
                if (tier) applyTierPreset(tier, true);
              }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-medium ${
                clientType === 'non_member'
                  ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              {language === 'ar' ? 'غير مشترك (زائر)' : 'Non-Member Client'}
            </button>
          </div>

          <div>
            <label htmlFor="pt-tier-preset" className="block text-xs font-medium mb-1">
              {t.personalTraining.planTierPreset}
            </label>
            <select
              id="pt-tier-preset"
              value={selectedTierId}
              onChange={(e) => {
                const tier = PT_RATE_CARDS.find((r) => r.id === e.target.value);
                if (tier) applyTierPreset(tier, clientType === 'non_member');
              }}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
            >
              <option value="">-- Custom Package --</option>
              <optgroup label={t.personalTraining.gymAdultTitle}>
                {adultRates.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.sessions} {t.personalTraining.sessions} — Member {r.memberPriceKwd} KD / Non-Member{' '}
                    {r.nonMemberPriceKwd} KD (45 Min)
                  </option>
                ))}
              </optgroup>
              <optgroup label={t.personalTraining.gymYouthTitle}>
                {youthRates.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.sessions} {t.personalTraining.sessions} — {r.memberPriceKwd} KD (Below 16Y · 45 Min)
                  </option>
                ))}
              </optgroup>
              <optgroup label={t.personalTraining.swimPrivateTitle}>
                {swimRates.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.sessions} {t.personalTraining.sessions} — {r.memberPriceKwd} KD (Private Swim · 45 Min)
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {clientType === 'member' ? (
              <div>
                <label htmlFor="pt-member" className="block text-xs font-medium mb-1">
                  {t.billing.member}
                </label>
                <select
                  id="pt-member"
                  value={memberId}
                  onChange={(e) => setMemberId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.memberCode} — {language === 'ar' ? m.fullNameAr : m.fullNameEn}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="pt-walkin-en" className="block text-xs font-medium mb-1">
                    {t.members.fullNameEn}
                  </label>
                  <input
                    id="pt-walkin-en"
                    type="text"
                    value={walkInNameEn}
                    onChange={(e) => setWalkInNameEn(e.target.value)}
                    placeholder="Hamad Al-Ajmi"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="pt-walkin-ar" className="block text-xs font-medium mb-1">
                    {t.members.fullNameAr}
                  </label>
                  <input
                    id="pt-walkin-ar"
                    type="text"
                    dir="rtl"
                    value={walkInNameAr}
                    onChange={(e) => setWalkInNameAr(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                  />
                  <ArabicSuggestHelper
                    englishValue={walkInNameEn}
                    arabicValue={walkInNameAr}
                    onApply={setWalkInNameAr}
                  />
                </div>
                <div>
                  <label htmlFor="pt-walkin-phone" className="block text-xs font-medium mb-1">
                    {t.members.phone}
                  </label>
                  <KuwaitPhoneInput
                    id="pt-walkin-phone"
                    value={walkInPhone}
                    onChange={setWalkInPhone}
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="pt-trainer" className="block text-xs font-medium mb-1">
                {t.personalTraining.trainer}
              </label>
              <select
                id="pt-trainer"
                value={trainerId}
                onChange={(e) => setTrainerId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                {trainers.map((tr) => (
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
                onChange={(e) => setPackageNameEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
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
                onChange={(e) => setPackageNameAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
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
                onChange={(e) => setTotalSessions(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="pt-goal-en" className="block text-xs font-medium mb-1">
                {t.personalTraining.goal} (EN)
              </label>
              <input
                id="pt-goal-en"
                type="text"
                value={goalEn}
                onChange={(e) => setGoalEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="pt-goal-ar" className="block text-xs font-medium mb-1">
                {t.personalTraining.goal} (AR)
              </label>
              <input
                id="pt-goal-ar"
                type="text"
                dir="rtl"
                value={goalAr}
                onChange={(e) => setGoalAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
              <ArabicSuggestHelper
                englishValue={goalEn}
                arabicValue={goalAr}
                onApply={setGoalAr}
              />
            </div>
          </div>

          {/* Payment Method & Split Channel Breakdown (Module 7 Permitted Methods) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D14] p-3.5 space-y-2">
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setAssignOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              data-testid="save-pt-package-btn"
              disabled={!editingPt && !hasPermittedMethod && numericPrice > 0}
              className="px-4 py-2 rounded-xl bg-[#00AEEF] disabled:opacity-50 text-[#090D14] text-xs font-semibold"
            >
              {t.common.save}
            </button>
          </div>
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
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
            />
          </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLogTargetId(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingLog(null)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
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
