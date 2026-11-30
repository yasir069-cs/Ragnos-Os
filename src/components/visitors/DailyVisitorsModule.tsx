import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  Edit3,
  Plus,
  Printer,
  Trash2,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { getTranslations } from '../../i18n/translations';
import {
  DAILY_VISITOR_PLANS,
  computeVisitorValidUntil,
  formatKwd,
  formatPaymentBreakdownText,
  getDefaultPaymentBreakdown,
  getKuwaitTodayIso,
  isValidKuwaitPhone,
  isValidRequiredCivilId,
  normalizePaymentBreakdown,
  roundKwd,
  validatePaymentBreakdown,
} from '../../lib/gymCalculations';
import { previewVisitorConversion } from '../../lib/modules4to10';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type {
  DailyVisitor,
  DailyVisitorPlan,
  GenderSection,
  PaymentBreakdown,
  PaymentMethodConfig,
  Receipt,
  ReceiptFormat,
  ReferralSource,
} from '../../types/ragnos';
import { ReceiptPreviewModal } from '../billing/ReceiptPreviewModal';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { CivilIdInput, KuwaitPhoneInput } from '../shared/KuwaitInputs';
import {
  PaymentMethodSelector,
  usePermittedPaymentMethods,
} from '../shared/PaymentMethodSelector';
import { ConfirmModal, EmptyState, ModalDialog, StatusText } from '../shared/UiPrimitives';

const VISITOR_PLAN_ORDER: DailyVisitorPlan[] = [
  '1_day',
  '1_week',
  '2_weeks',
  'visit_5',
  'visit_10',
];

const REFERRAL_SOURCES: ReferralSource[] = [
  'instagram',
  'snapchat',
  'tiktok',
  'google_maps',
  'friend_referral',
  'walk_in',
  'promotion',
  'other',
];

export function DailyVisitorsModule() {
  const {
    language,
    dailyVisitors,
    members,
    plans,
    staff,
    receipts,
    settings,
    registerDailyVisitor,
    updateDailyVisitor,
    cancelDailyVisitor,
    deleteDailyVisitor,
    convertVisitorToMember,
  } = useRagnosStore();
  const trainers = useMemo(
    () => staff.filter((s) => s.role === 'Senior Coach' || s.role === 'Trainer'),
    [staff]
  );
  const t = getTranslations(language);
  const isAr = language === 'ar';
  const todayIso = useMemo(() => getKuwaitTodayIso(), []);
  const { defaultMethod, hasPermittedMethod } = usePermittedPaymentMethods();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingVisitor, setEditingVisitor] = useState<DailyVisitor | null>(null);
  const [fullNameEn, setFullNameEn] = useState('');
  const [fullNameAr, setFullNameAr] = useState('');
  const [phone, setPhone] = useState('');
  const [civilId, setCivilId] = useState('');
  const [civilIdError, setCivilIdError] = useState(false);
  const [gender, setGender] = useState<GenderSection>('men');
  const [passPlan, setPassPlan] = useState<DailyVisitorPlan>('1_day');
  const [passFeeKwd, setPassFeeKwd] = useState('5.000');
  const [purposeEn, setPurposeEn] = useState('1 Day Pass');
  const [purposeAr, setPurposeAr] = useState('تذكرة يوم واحد');

  const [regMethod, setRegMethod] = useState<PaymentMethodConfig | null>(defaultMethod);
  const [regIsSplit, setRegIsSplit] = useState(false);
  const [regBreakdown, setRegBreakdown] = useState<PaymentBreakdown>(
    getDefaultPaymentBreakdown('knet', 5)
  );
  const [visitorRemarks, setVisitorRemarks] = useState('');

  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);
  const [confirmCancelTarget, setConfirmCancelTarget] = useState<DailyVisitor | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<DailyVisitor | null>(null);

  // Convert Visitor to Member Modal (Module 6 — Full New-Member Profile Parity + Carry-Forward)
  const [convertTarget, setConvertTarget] = useState<DailyVisitor | null>(null);
  const [convertFullNameEn, setConvertFullNameEn] = useState('');
  const [convertFullNameAr, setConvertFullNameAr] = useState('');
  const [convertPhone, setConvertPhone] = useState('');
  const [convertCivilId, setConvertCivilId] = useState('');
  const [convertDob, setConvertDob] = useState('');
  const [convertOccupation, setConvertOccupation] = useState('');
  const [convertAddress, setConvertAddress] = useState('Salmiya, Block 4');
  const [convertNationality, setConvertNationality] = useState('Kuwaiti');
  const [convertEmergencyContact, setConvertEmergencyContact] = useState('');
  const [convertAssignedTrainerId, setConvertAssignedTrainerId] = useState('');
  const [convertPhotoUrl, setConvertPhotoUrl] = useState('');
  const [convertCivilIdPhotoUrl, setConvertCivilIdPhotoUrl] = useState('');
  const [convertReferralSource, setConvertReferralSource] = useState<ReferralSource>('walk_in');
  const [convertReferralDetails, setConvertReferralDetails] = useState('');
  const [convertPlanId, setConvertPlanId] = useState<string>('');
  const [convertDiscount, setConvertDiscount] = useState<string>('0');
  const [convertMethod, setConvertMethod] = useState<PaymentMethodConfig | null>(defaultMethod);
  const [convertIsSplit, setConvertIsSplit] = useState(false);
  const [convertBreakdown, setConvertBreakdown] = useState<PaymentBreakdown>(
    getDefaultPaymentBreakdown('knet', 0)
  );
  const [convertFormat, setConvertFormat] = useState<ReceiptFormat>(settings.defaultReceiptFormat);
  const [convertRemarks, setConvertRemarks] = useState('');
  const [convertIssueReceipt, setConvertIssueReceipt] = useState<boolean>(true);

  const activeMembershipPlans = useMemo(() => plans.filter((p) => p.isActive), [plans]);
  const selectedConvertPlan = useMemo(
    () => activeMembershipPlans.find((p) => p.id === convertPlanId) ?? null,
    [activeMembershipPlans, convertPlanId]
  );

  const conversionPreview = useMemo(() => {
    if (!convertTarget || !selectedConvertPlan) return null;
    return previewVisitorConversion({
      visitor: convertTarget,
      newPlan: selectedConvertPlan,
      conversionDateIso: todayIso,
      members,
      discountKwd: Math.max(0, Number(convertDiscount) || 0),
    });
  }, [convertTarget, selectedConvertPlan, todayIso, members, convertDiscount]);

  const numericFee = roundKwd(Math.max(0, Number(passFeeKwd) || 0));
  const computedValidUntil = useMemo(
    () => computeVisitorValidUntil(editingVisitor?.visitDate ?? todayIso, passPlan),
    [editingVisitor, todayIso, passPlan]
  );

  const handlePlanSelect = (planId: DailyVisitorPlan) => {
    const meta = DAILY_VISITOR_PLANS[planId];
    setPassPlan(planId);
    setPassFeeKwd(meta.feeKwd.toFixed(3));
    setPurposeEn(meta.labelEn);
    setPurposeAr(meta.labelAr);
    if (!regIsSplit) {
      setRegBreakdown(
        getDefaultPaymentBreakdown(regMethod?.channelBucket ?? 'knet', meta.feeKwd)
      );
    }
  };

  const openAddVisitor = () => {
    setEditingVisitor(null);
    setFullNameEn('');
    setFullNameAr('');
    setPhone('');
    setCivilId('');
    setCivilIdError(false);
    setGender('men');
    const meta = DAILY_VISITOR_PLANS['1_day'];
    setPassPlan('1_day');
    setPassFeeKwd(meta.feeKwd.toFixed(3));
    setPurposeEn(meta.labelEn);
    setPurposeAr(meta.labelAr);
    setRegMethod(defaultMethod);
    setRegIsSplit(false);
    setRegBreakdown(
      getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', meta.feeKwd)
    );
    setVisitorRemarks('');
    setModalOpen(true);
  };

  const openEditVisitor = (v: DailyVisitor) => {
    setEditingVisitor(v);
    setFullNameEn(v.fullNameEn);
    setFullNameAr(v.fullNameAr);
    setPhone(v.phone);
    setCivilId(v.civilId ?? '');
    setCivilIdError(false);
    setGender('men');
    const plan = v.passPlan ?? '1_day';
    setPassPlan(plan);
    setPassFeeKwd(v.passFeeKwd.toFixed(3));
    setPurposeEn(v.purposeEn);
    setPurposeAr(v.purposeAr);
    setRegMethod(defaultMethod);
    setRegIsSplit(v.paymentMethod === 'split');
    setRegBreakdown(
      v.paymentBreakdown
        ? normalizePaymentBreakdown(v.paymentBreakdown)
        : getDefaultPaymentBreakdown(v.paymentMethod ?? 'knet', v.passFeeKwd)
    );
    setVisitorRemarks('');
    setModalOpen(true);
  };

  const handleSaveVisitor = (e: React.FormEvent) => {
    e.preventDefault();
    const validCivil = isValidRequiredCivilId(civilId);
    setCivilIdError(!validCivil);

    if (!fullNameEn.trim() || !isValidKuwaitPhone(phone) || !validCivil) {
      toast.error(
        !validCivil
          ? t.visitors.civilIdRequiredError
          : isAr
            ? 'تحقق من الاسم ورقم الهاتف الكويتي (+965)'
            : 'Provide visitor name and valid 8-digit Kuwait phone.'
      );
      return;
    }

    if (!editingVisitor && (!hasPermittedMethod || !regMethod)) {
      toast.error(
        isAr
          ? 'لا توجد وسيلة دفع مسموحة لحسابك.'
          : 'No enabled payment method is permitted for your account.'
      );
      return;
    }

    const channel = regIsSplit ? 'split' : regMethod?.channelBucket ?? 'knet';
    const effectiveBreakdown = regIsSplit
      ? normalizePaymentBreakdown(regBreakdown)
      : getDefaultPaymentBreakdown(channel, numericFee);
    const checkSplit = validatePaymentBreakdown(numericFee, effectiveBreakdown);
    if (!checkSplit.valid) {
      toast.error(t.billing.paymentMismatchError);
      return;
    }

    const planMeta = DAILY_VISITOR_PLANS[passPlan];
    const passType = planMeta.passType;

    if (editingVisitor) {
      updateDailyVisitor(editingVisitor.id, {
        fullNameEn: fullNameEn.trim(),
        fullNameAr: fullNameAr.trim() || fullNameEn.trim(),
        phone,
        civilId: civilId.trim(),
        gender,
        passType,
        passPlan,
        totalVisits: planMeta.visitAllowance,
        validUntilDate: computedValidUntil,
        passFeeKwd: numericFee,
        paymentMethod: channel,
        paymentBreakdown: effectiveBreakdown,
        purposeEn: purposeEn.trim(),
        purposeAr: purposeAr.trim() || purposeEn.trim(),
      });
      toast.success(`${t.visitors.editVisitor}: ${editingVisitor.visitorCode}`);
    } else {
      const created = registerDailyVisitor({
        fullNameEn: fullNameEn.trim(),
        fullNameAr: fullNameAr.trim() || fullNameEn.trim(),
        phone,
        civilId: civilId.trim(),
        gender,
        passType,
        passPlan,
        totalVisits: planMeta.visitAllowance,
        passFeeKwd: numericFee,
        paymentMethod: channel,
        paymentMethodId: regMethod?.id,
        paymentMethodLabelEn: regIsSplit ? 'Split Payment' : regMethod?.nameEn,
        paymentMethodLabelAr: regIsSplit ? 'دفع مقسّم' : regMethod?.nameAr,
        paymentBreakdown: effectiveBreakdown,
        format: settings.defaultReceiptFormat,
        purposeEn: purposeEn.trim(),
        purposeAr: purposeAr.trim() || purposeEn.trim(),
        remarks: visitorRemarks.trim() || undefined,
      });
      toast.success(`${t.visitors.registerVisitor}: ${created.visitorCode}`);
      if (created.receiptId) {
        const latestReceipts = useRagnosStore.getState().receipts;
        const linked = latestReceipts.find((r) => r.id === created.receiptId);
        if (linked) setPreviewReceipt(linked);
      }
    }
    setModalOpen(false);
    setEditingVisitor(null);
  };

  const openVisitorReceipt = (v: DailyVisitor) => {
    const found =
      (v.receiptId && receipts.find((r) => r.id === v.receiptId)) ||
      receipts.find((r) => r.visitorId === v.id) ||
      receipts.find((r) => r.memberCode === v.visitorCode);
    if (found) {
      setPreviewReceipt(found);
      return;
    }
    toast.error(
      isAr
        ? 'لم يتم العثور على إيصال مرتبط بهذا الزائر'
        : 'No receipt linked to this visitor record yet.'
    );
  };

  const openConvertModal = (v: DailyVisitor) => {
    const cleanPhone = v.phone.replace(/\D/g, '');
    const cleanCivil = (v.civilId ?? '').replace(/\D/g, '');
    const matched = members.find(
      (m) =>
        (cleanCivil.length === 12 && m.civilId?.replace(/\D/g, '') === cleanCivil) ||
        (cleanPhone.length >= 8 && m.phone.replace(/\D/g, '') === cleanPhone)
    );
    setConvertTarget(v);
    setConvertFullNameEn(matched?.fullNameEn ?? v.fullNameEn ?? '');
    setConvertFullNameAr(matched?.fullNameAr ?? v.fullNameAr ?? v.fullNameEn ?? '');
    setConvertPhone(matched?.phone ?? v.phone ?? '');
    setConvertCivilId(matched?.civilId ?? v.civilId ?? '');
    setConvertDob(matched?.dob ?? '');
    setConvertOccupation(matched?.occupation ?? '');
    setConvertAddress(matched?.address ?? settings.addressEn ?? 'Salmiya, Block 4');
    setConvertNationality(matched?.nationality ?? 'Kuwaiti');
    setConvertEmergencyContact(matched?.emergencyContact ?? v.phone ?? '');
    setConvertAssignedTrainerId(matched?.assignedTrainerId ?? '');
    setConvertPhotoUrl(matched?.photoUrl ?? '');
    setConvertCivilIdPhotoUrl(matched?.civilIdPhotoUrl ?? '');
    setConvertReferralSource(matched?.referralSource ?? 'walk_in');
    setConvertReferralDetails(matched?.referralDetails ?? '');
    setConvertPlanId('');
    setConvertDiscount('0');
    setConvertIssueReceipt(true);
    setConvertMethod(defaultMethod);
    setConvertIsSplit(false);
    setConvertBreakdown(getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', 0));
    setConvertFormat(settings.defaultReceiptFormat);
    setConvertRemarks('');
  };

  const handleConvertPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setConvertPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleConvertCivilIdPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setConvertCivilIdPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleConvertPlanSelect = (nextPlanId: string) => {
    setConvertPlanId(nextPlanId);
    const chosen = activeMembershipPlans.find((p) => p.id === nextPlanId);
    if (chosen && !convertIsSplit) {
      const due = roundKwd(Math.max(0, chosen.priceKwd - (Number(convertDiscount) || 0)));
      setConvertBreakdown(
        getDefaultPaymentBreakdown(convertMethod?.channelBucket ?? 'knet', due)
      );
    }
  };

  const handleConfirmConvert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertTarget || !selectedConvertPlan || !conversionPreview) {
      toast.error(t.visitors.selectPlanRequired);
      return;
    }
    if (
      convertFullNameEn.trim().length < 2 ||
      convertFullNameAr.trim().length < 2 ||
      !isValidKuwaitPhone(convertPhone) ||
      !isValidRequiredCivilId(convertCivilId) ||
      convertAddress.trim().length < 3 ||
      convertNationality.trim().length < 2 ||
      !isValidKuwaitPhone(convertEmergencyContact)
    ) {
      toast.error(
        isAr
          ? 'يرجى استكمال كافة بيانات العضو المطلوبة (الاسم، الهاتف، الرقم المدني ١٢ رقم، العنوان، الجنسية، هاتف الطوارئ)'
          : 'Complete all required customer details (EN/AR names, +965 phone, 12-digit Civil ID, address, nationality, emergency contact).'
      );
      return;
    }
    if (convertIssueReceipt && (!hasPermittedMethod || !convertMethod)) {
      toast.error(
        isAr
          ? 'لا توجد وسيلة دفع مسموحة لحسابك.'
          : 'No enabled payment method is permitted for your account.'
      );
      return;
    }
    const channel = convertIsSplit ? 'split' : convertMethod?.channelBucket ?? 'knet';
    const effectiveBreakdown = convertIsSplit
      ? normalizePaymentBreakdown(convertBreakdown)
      : getDefaultPaymentBreakdown(channel, conversionPreview.amountDueKwd);
    if (convertIssueReceipt) {
      const check = validatePaymentBreakdown(conversionPreview.amountDueKwd, effectiveBreakdown);
      if (!check.valid) {
        toast.error(t.billing.paymentMismatchError);
        return;
      }
    }

    const result = convertVisitorToMember(convertTarget.id, selectedConvertPlan.id, {
      discountKwd: roundKwd(Math.max(0, Number(convertDiscount) || 0)),
      paymentMethod: channel,
      paymentMethodId: convertMethod?.id,
      paymentMethodLabelEn: convertIsSplit ? 'Split Payment' : convertMethod?.nameEn,
      paymentMethodLabelAr: convertIsSplit ? 'دفع مقسّم' : convertMethod?.nameAr,
      paymentBreakdown: effectiveBreakdown,
      issueReceipt: convertIssueReceipt,
      format: convertFormat,
      remarks: convertRemarks.trim() || undefined,
      fullNameEn: convertFullNameEn.trim(),
      fullNameAr: convertFullNameAr.trim(),
      phone: convertPhone.trim(),
      civilId: convertCivilId.trim(),
      dob: convertDob.trim() || undefined,
      occupation: convertOccupation.trim() || undefined,
      address: convertAddress.trim(),
      nationality: convertNationality.trim(),
      emergencyContact: convertEmergencyContact.trim(),
      assignedTrainerId: convertAssignedTrainerId || undefined,
      photoUrl: convertPhotoUrl || undefined,
      civilIdPhotoUrl: convertCivilIdPhotoUrl || undefined,
      referralSource: convertReferralSource,
      referralDetails: convertReferralDetails.trim() || undefined,
    });
    if (!result) {
      toast.error(t.visitors.selectPlanRequired);
      return;
    }
    toast.success(
      isAr
        ? `تم تحويل الزائر إلى عضو #${result.member.memberCode} (انتهاء: ${result.member.endDate})`
        : `Converted to Member #${result.member.memberCode} (Continuous expiry: ${result.member.endDate})`
    );
    setConvertTarget(null);
    if (result.receipt) setPreviewReceipt(result.receipt);
  };

  const activeVisitorCount = dailyVisitors.filter((v) => v.status !== 'cancelled').length;

  return (
    <div className="space-y-5" data-testid="daily-visitors-module">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t.visitors.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {dailyVisitors.length} {t.nav.visitors} · {activeVisitorCount}{' '}
            {t.attendance.checkedInStatus}
          </p>
        </div>

        <button
          type="button"
          onClick={openAddVisitor}
          data-testid="add-visitor-btn"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>{t.visitors.registerVisitor}</span>
        </button>
      </div>

      {/* Visitor Pass Plans Quick Overview (Time-Based & Visit-Count) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {VISITOR_PLAN_ORDER.map((planId) => {
          const meta = DAILY_VISITOR_PLANS[planId];
          return (
            <div
              key={planId}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-3.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {isAr ? meta.labelAr : meta.labelEn}
                </div>
                <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {meta.passType === 'visit_count'
                    ? isAr
                      ? `${meta.visitAllowance} زيارات (عدد زيارات)`
                      : `${meta.visitAllowance} visits · Visit-Count`
                    : `${meta.durationDays} ${isAr ? 'أيام · مدة زمنية' : 'days · Time-Based'}`}
                </div>
              </div>
              <div className="text-sm font-extrabold font-mono text-[#00AEEF] tabular-nums shrink-0">
                {formatKwd(meta.feeKwd, language)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Visitors Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
        {dailyVisitors.length === 0 ? (
          <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0E1116]">
                  <th className="py-3 px-4 text-start">{t.visitors.visitorCode}</th>
                  <th className="py-3 px-4 text-start">{t.billing.member}</th>
                  <th className="py-3 px-4 text-start">{t.members.phone}</th>
                  <th className="py-3 px-4 text-start">{t.visitors.passPlan}</th>
                  <th className="py-3 px-4 text-start">{t.visitors.passFee}</th>
                  <th className="py-3 px-4 text-start">{t.common.status}</th>
                  <th className="py-3 px-4 text-end">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
                {dailyVisitors.map((v) => {
                  const planMeta = DAILY_VISITOR_PLANS[v.passPlan ?? '1_day'];
                  const validUntil =
                    v.validUntilDate || computeVisitorValidUntil(v.visitDate, v.passPlan ?? '1_day');
                  const isVisitCount =
                    v.passType === 'visit_count' || planMeta.passType === 'visit_count';
                  const breakdownLabel = formatPaymentBreakdownText(
                    {
                      grandTotalKwd: v.passFeeKwd,
                      paidAmountKwd: v.passFeeKwd,
                      paymentMethod: v.paymentMethod ?? 'knet',
                      paymentBreakdown: v.paymentBreakdown,
                    },
                    language
                  );
                  return (
                    <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-[#161D29]/70">
                      <td className="py-3 px-4 font-mono font-bold text-[#00AEEF]">
                        {v.visitorCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {isAr ? v.fullNameAr : v.fullNameEn}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t.common[v.gender]} · {v.checkInTime}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono" dir="ltr">
                        {v.phone}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium flex items-center gap-1.5">
                          <span>{isAr ? planMeta.labelAr : planMeta.labelEn}</span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {isVisitCount
                              ? isAr
                                ? 'زيارات'
                                : 'Visit-Count'
                              : isAr
                                ? 'زمني'
                                : 'Time-Based'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {isVisitCount
                            ? `${Math.max(0, (v.totalVisits ?? planMeta.visitAllowance ?? 5) - (v.usedVisits ?? 1))} / ${v.totalVisits ?? planMeta.visitAllowance ?? 5} ${isAr ? 'زيارات متبقية' : 'visits left'}`
                            : `${v.visitDate} → ${validUntil}`}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold tabular-nums">
                          {formatKwd(v.passFeeKwd, language)}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          {breakdownLabel}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {v.status === 'cancelled' ? (
                          <StatusText status="neutral" label={t.common.cancelled} />
                        ) : v.convertedMemberId ? (
                          <StatusText
                            status="success"
                            label={
                              v.convertedMemberCode
                                ? `${t.visitors.converted} (#${v.convertedMemberCode})`
                                : t.visitors.converted
                            }
                          />
                        ) : (
                          <StatusText status="success" label={t.attendance.checkedInStatus} />
                        )}
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openVisitorReceipt(v)}
                            data-testid={`visitor-receipt-${v.visitorCode}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[11px] font-medium"
                          >
                            <Printer className="h-3 w-3 text-[#00AEEF]" />
                            <span>{t.visitors.viewReceipt}</span>
                          </button>
                          {v.status !== 'cancelled' && !v.convertedMemberId && (
                            <button
                              type="button"
                              onClick={() => openConvertModal(v)}
                              data-testid={`convert-visitor-${v.visitorCode}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00AEEF]/15 text-[#0077B6] dark:text-[#00D9F5] hover:bg-[#00AEEF]/25 text-[11px] font-semibold"
                            >
                              <UserPlus className="h-3 w-3" />
                              <span>{t.visitors.convertToMember}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditVisitor(v)}
                            data-testid={`edit-visitor-${v.visitorCode}`}
                            aria-label={`${t.visitors.editVisitor} ${v.fullNameEn}`}
                            title={t.visitors.editVisitor}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          {v.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => setConfirmCancelTarget(v)}
                              data-testid={`cancel-visitor-${v.visitorCode}`}
                              aria-label={`${t.visitors.cancelVisit} ${v.fullNameEn}`}
                              title={t.visitors.cancelVisit}
                              className="p-1.5 rounded-lg border border-amber-200 dark:border-amber-900/60 text-amber-600 dark:text-amber-400"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTarget(v)}
                            data-testid={`delete-visitor-${v.visitorCode}`}
                            aria-label={`${t.visitors.deleteVisitor} ${v.fullNameEn}`}
                            title={t.visitors.deleteVisitor}
                            className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Register / Edit Visitor Modal */}
      <ModalDialog
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingVisitor(null);
        }}
        title={editingVisitor ? t.visitors.editVisitor : t.visitors.registerVisitor}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveVisitor} className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>{t.visitors.passPlan} *</span>
              <span className="font-mono text-[11px] text-[#00AEEF]">
                {t.visitors.validUntil}: {computedValidUntil}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {VISITOR_PLAN_ORDER.map((planId) => {
                const meta = DAILY_VISITOR_PLANS[planId];
                const selected = passPlan === planId;
                return (
                  <button
                    key={planId}
                    type="button"
                    data-testid={`visitor-plan-${planId}`}
                    onClick={() => handlePlanSelect(planId)}
                    className={`rounded-xl border p-2.5 text-start transition-colors ${
                      selected
                        ? 'border-[#00AEEF] bg-[#00AEEF]/10 text-slate-900 dark:text-white'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D14] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <div className="text-[11px] font-bold">
                      {isAr ? meta.labelAr : meta.labelEn}
                    </div>
                    <div className="text-xs font-extrabold font-mono text-[#00AEEF] mt-1 tabular-nums">
                      {formatKwd(meta.feeKwd, language)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="v-name-en" className="block text-xs font-medium mb-1">
                {t.members.fullNameEn} *
              </label>
              <input
                id="v-name-en"
                type="text"
                required
                value={fullNameEn}
                onChange={(e) => setFullNameEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="v-name-ar" className="block text-xs font-medium mb-1">
                {t.members.fullNameAr}
              </label>
              <input
                id="v-name-ar"
                type="text"
                dir="rtl"
                value={fullNameAr}
                onChange={(e) => setFullNameAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
              <ArabicSuggestHelper
                englishValue={fullNameEn}
                arabicValue={fullNameAr}
                onApply={setFullNameAr}
              />
            </div>
            <div>
              <label htmlFor="v-phone" className="block text-xs font-medium mb-1">
                {t.members.phone} *
              </label>
              <KuwaitPhoneInput id="v-phone" value={phone} onChange={setPhone} placeholder="98765432" />
            </div>
            <div>
              <label htmlFor="v-civil" className="block text-xs font-medium mb-1">
                {t.members.civilId} <span className="text-red-500">*</span>
              </label>
              <CivilIdInput
                id="v-civil"
                required
                isInvalid={civilIdError}
                value={civilId}
                onChange={(val) => {
                  setCivilId(val);
                  if (civilIdError && isValidRequiredCivilId(val)) setCivilIdError(false);
                }}
              />
              {civilIdError && (
                <p className="text-[11px] text-red-500 mt-1">{t.visitors.civilIdRequiredError}</p>
              )}
            </div>
            <div>
              <label htmlFor="v-gender" className="block text-xs font-medium mb-1">
                {t.members.gender}
              </label>
              <select
                id="v-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderSection)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="men">{t.common.men}</option>
              </select>
            </div>
            <div>
              <label htmlFor="v-fee" className="block text-xs font-medium mb-1">
                {t.visitors.passFee}
              </label>
              <input
                id="v-fee"
                type="number"
                step="0.001"
                value={passFeeKwd}
                onChange={(e) => setPassFeeKwd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          <PaymentMethodSelector
            amountKwd={numericFee}
            selectedMethodId={regMethod?.id ?? ''}
            onSelectMethod={(m) => setRegMethod(m)}
            allowSplit
            isSplit={regIsSplit}
            onToggleSplit={setRegIsSplit}
            splitBreakdown={regBreakdown}
            onChangeSplitBreakdown={setRegBreakdown}
          />

          {!editingVisitor && (
            <div>
              <label htmlFor="v-remarks" className="block text-xs font-medium mb-1">
                {t.billing.remarks}
              </label>
              <input
                id="v-remarks"
                data-testid="visitor-remarks-input"
                type="text"
                maxLength={500}
                value={visitorRemarks}
                onChange={(e) => setVisitorRemarks(e.target.value)}
                placeholder={t.billing.remarksPlaceholder}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={!editingVisitor && !hasPermittedMethod}
              data-testid="save-visitor-btn"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold disabled:opacity-40"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Convert Visitor to Member Modal (Module 6 — Full Benefit Carry-Forward + Full Member Profile) */}
      <ModalDialog
        open={Boolean(convertTarget)}
        onClose={() => setConvertTarget(null)}
        title={t.visitors.convertModalTitle}
        maxWidth="max-w-3xl"
      >
        {convertTarget && (
          <form onSubmit={handleConfirmConvert} className="space-y-4">
            {/* Original Visitor Pass Summary */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D14] p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 dark:text-white">
                  {isAr ? convertTarget.fullNameAr : convertTarget.fullNameEn}
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#00AEEF]/15 text-[#0077B6] dark:text-[#00D9F5]">
                  {convertTarget.passType === 'visit_count' ||
                  convertTarget.passPlan === 'visit_5' ||
                  convertTarget.passPlan === 'visit_10'
                    ? isAr
                      ? 'تذكرة عدد زيارات'
                      : 'Visit-Count Pass'
                    : isAr
                      ? 'تذكرة مدة زمنية'
                      : 'Time-Based Pass'}
                </span>
              </div>
              <div className="font-mono text-[11px] text-slate-500">
                #{convertTarget.visitorCode} · {convertTarget.phone} ·{' '}
                {isAr ? 'صلاحية التذكرة:' : 'Original pass:'} {convertTarget.visitDate} →{' '}
                {convertTarget.validUntilDate}
              </div>
            </div>

            {/* Full New Member Customer Details */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                {isAr ? 'بيانات ملف العضو الكاملة' : 'Full Member Profile Details'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="conv-name-en" className="block text-xs font-medium mb-1">
                    {t.members.fullNameEn} <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="conv-name-en"
                    data-testid="convert-fullname-en"
                    type="text"
                    required
                    value={convertFullNameEn}
                    onChange={(e) => setConvertFullNameEn(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="conv-name-ar" className="block text-xs font-medium mb-1">
                    {t.members.fullNameAr} <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="conv-name-ar"
                    data-testid="convert-fullname-ar"
                    type="text"
                    required
                    dir="rtl"
                    value={convertFullNameAr}
                    onChange={(e) => setConvertFullNameAr(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                  />
                  <ArabicSuggestHelper
                    englishValue={convertFullNameEn}
                    arabicValue={convertFullNameAr}
                    onApply={setConvertFullNameAr}
                  />
                </div>
                <div>
                  <label htmlFor="conv-phone" className="block text-xs font-medium mb-1">
                    {t.members.phone} <span className="text-red-500">*</span>
                  </label>
                  <KuwaitPhoneInput
                    id="conv-phone"
                    value={convertPhone}
                    onChange={setConvertPhone}
                    placeholder="99887766"
                  />
                </div>
                <div>
                  <label htmlFor="conv-civil" className="block text-xs font-medium mb-1">
                    {t.members.civilId} <span className="text-red-500">*</span>
                  </label>
                  <CivilIdInput
                    id="conv-civil"
                    required
                    value={convertCivilId}
                    onChange={setConvertCivilId}
                  />
                </div>
                <div>
                  <label htmlFor="conv-nationality" className="block text-xs font-medium mb-1">
                    {t.members.nationality} <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="conv-nationality"
                    data-testid="convert-nationality"
                    type="text"
                    required
                    value={convertNationality}
                    onChange={(e) => setConvertNationality(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="conv-address" className="block text-xs font-medium mb-1">
                    {t.members.address} <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="conv-address"
                    data-testid="convert-address"
                    type="text"
                    required
                    value={convertAddress}
                    onChange={(e) => setConvertAddress(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="conv-emergency" className="block text-xs font-medium mb-1">
                    {t.members.emergencyContact} <span className="text-red-500">*</span>
                  </label>
                  <KuwaitPhoneInput
                    id="conv-emergency"
                    value={convertEmergencyContact}
                    onChange={setConvertEmergencyContact}
                    placeholder="99001122"
                  />
                </div>
                <div>
                  <label htmlFor="conv-trainer" className="block text-xs font-medium mb-1">
                    {t.personalTraining.trainer}
                  </label>
                  <select
                    id="conv-trainer"
                    value={convertAssignedTrainerId}
                    onChange={(e) => setConvertAssignedTrainerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                  >
                    <option value="">{isAr ? '-- بدون مدرب مخصص --' : '-- No assigned trainer --'}</option>
                    {trainers.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {isAr ? tr.fullNameAr : tr.fullNameEn}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="conv-dob" className="block text-xs font-medium mb-1">
                    {t.members.dob}
                  </label>
                  <input
                    id="conv-dob"
                    type="date"
                    value={convertDob}
                    onChange={(e) => setConvertDob(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="conv-occupation" className="block text-xs font-medium mb-1">
                    {t.members.occupation}
                  </label>
                  <input
                    id="conv-occupation"
                    type="text"
                    value={convertOccupation}
                    onChange={(e) => setConvertOccupation(e.target.value)}
                    placeholder={isAr ? 'مثال: مهندس بترول' : 'e.g. Petroleum Engineer'}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="conv-photo" className="block text-xs font-medium mb-1">
                    {t.members.photoUrl}
                  </label>
                  <input
                    id="conv-photo"
                    type="file"
                    accept="image/*"
                    onChange={handleConvertPhotoUpload}
                    className="w-full text-xs text-slate-500 file:me-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200"
                  />
                </div>
                <div>
                  <label htmlFor="conv-civil-photo" className="block text-xs font-medium mb-1">
                    {t.members.civilIdPhoto}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="conv-civil-photo"
                      type="file"
                      accept="image/*"
                      onChange={handleConvertCivilIdPhotoUpload}
                      className="w-full text-xs text-slate-500 file:me-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200"
                    />
                    {convertCivilIdPhotoUrl && (
                      <img
                        src={convertCivilIdPhotoUrl}
                        alt="Civil ID Preview"
                        className="h-9 w-14 rounded object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Referral Source */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {t.members.referralQuestion} <span className="text-red-500">*</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {REFERRAL_SOURCES.map((src) => {
                    const selected = convertReferralSource === src;
                    return (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setConvertReferralSource(src)}
                        className={`px-2.5 py-2 rounded-lg text-[11px] font-medium border text-start transition-colors ${
                          selected
                            ? 'border-[#00D9F5] bg-[#00D9F5]/10 text-slate-900 dark:text-[#00D9F5]'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090D14] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {t.members.referralOptions[src]}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={convertReferralDetails}
                  onChange={(e) => setConvertReferralDetails(e.target.value)}
                  placeholder={t.members.referralDetailsPlaceholder}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="convert-plan-select" className="block text-xs font-semibold mb-1.5">
                  {t.members.plan} <span className="text-red-500">*</span>
                </label>
                <select
                  id="convert-plan-select"
                  required
                  value={convertPlanId}
                  onChange={(e) => handleConvertPlanSelect(e.target.value)}
                  data-testid="convert-visitor-plan-select"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                >
                  <option value="">{t.visitors.selectPlanPrompt}</option>
                  {activeMembershipPlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {isAr ? p.nameAr : p.nameEn} — {formatKwd(p.priceKwd, language)} (
                      {p.durationDays} {t.common.days})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="convert-discount" className="block text-xs font-semibold mb-1.5">
                  {isAr ? 'الخصم (د.ك)' : 'Discount (KWD)'}
                </label>
                <input
                  id="convert-discount"
                  type="number"
                  min={0}
                  step="0.001"
                  value={convertDiscount}
                  onChange={(e) => setConvertDiscount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            {/* Conversion Benefit Carry-Forward Preview */}
            {conversionPreview && (
              <div
                data-testid="visitor-conversion-preview"
                className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs space-y-2.5"
              >
                <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-200">
                  <CalendarCheck className="w-4 h-4" />
                  <span>
                    {isAr
                      ? 'معاينة التحويل وحفظ رصيد التذكرة'
                      : 'Conversion & Remaining Benefit Preview'}
                  </span>
                </div>

                {conversionPreview.matchedExistingMember && (
                  <div className="rounded-lg bg-amber-500/15 border border-amber-500/35 p-2.5 text-amber-800 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <strong>
                        {isAr ? 'تم العثور على عضو مطابق:' : 'Existing Member Matched:'}
                      </strong>{' '}
                      #{conversionPreview.matchedExistingMember.memberCode}{' '}
                      {isAr
                        ? conversionPreview.matchedExistingMember.fullNameAr
                        : conversionPreview.matchedExistingMember.fullNameEn}{' '}
                      ({conversionPreview.matchReason}).{' '}
                      {isAr
                        ? 'سيتم ربط سجل الزائر بالعضو الحالي دون إنشاء تكرار.'
                        : 'Visitor history & receipts will link to this member ID without creating a duplicate.'}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2 rounded-lg bg-white/70 dark:bg-slate-950/60">
                    <span className="text-slate-500 block">
                      {isAr ? 'تاريخ البداية المحفوظ' : 'Original Start Date (Preserved)'}
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {conversionPreview.profileStartDate}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-white/70 dark:bg-slate-950/60">
                    <span className="text-slate-500 block">
                      {isAr ? 'الرصيد المرحّل من التذكرة' : 'Carried-Forward Benefit'}
                    </span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-300">
                      {conversionPreview.passType === 'visit_count'
                        ? isAr
                          ? `${conversionPreview.remainingVisits} زيارة متبقية`
                          : `${conversionPreview.remainingVisits} remaining visit(s)`
                        : conversionPreview.isPassExpired
                          ? isAr
                            ? 'تذكرة منتهية (٠ أيام إضافية)'
                            : 'Expired pass (0 unused days)'
                          : isAr
                            ? `${conversionPreview.remainingCalendarDays} يوم متبقٍ محفوظ`
                            : `${conversionPreview.remainingCalendarDays} unused calendar day(s)`}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-white/70 dark:bg-slate-950/60">
                    <span className="text-slate-500 block">
                      {isAr ? 'بداية الاشتراك الجديد' : 'New Plan Starts'}
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {conversionPreview.newPlanStartDate}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-white/70 dark:bg-slate-950/60">
                    <span className="text-slate-500 block">
                      {isAr ? 'تاريخ الانتهاء النهائي' : 'Final Continuous Expiry'}
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                      {conversionPreview.finalExpiryDate} ({conversionPreview.totalContinuousDays}{' '}
                      {isAr ? 'يوم' : 'days'})
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-emerald-500/20 flex items-center justify-between">
                  <span className="text-slate-700 dark:text-slate-200 font-medium">
                    {isAr
                      ? 'المبلغ المطلوب (الخطة الجديدة فقط — تذكرة الزائر محفوظة)'
                      : 'Amount Due (New Plan Only — Original visitor payment retained)'}
                  </span>
                  <span className="text-base font-extrabold font-mono text-emerald-700 dark:text-emerald-300">
                    {formatKwd(conversionPreview.amountDueKwd, language)}
                  </span>
                </div>
              </div>
            )}

            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={convertIssueReceipt}
                onChange={(e) => setConvertIssueReceipt(e.target.checked)}
                data-testid="convert-issue-receipt-checkbox"
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>{t.visitors.issueMembershipReceipt}</span>
            </label>

            {convertIssueReceipt && conversionPreview && (
              <div className="space-y-3">
                <PaymentMethodSelector
                  amountKwd={conversionPreview.amountDueKwd}
                  selectedMethodId={convertMethod?.id ?? ''}
                  onSelectMethod={(m) => setConvertMethod(m)}
                  allowSplit
                  isSplit={convertIsSplit}
                  onToggleSplit={setConvertIsSplit}
                  splitBreakdown={convertBreakdown}
                  onChangeSplitBreakdown={setConvertBreakdown}
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="conv-format" className="block text-xs font-medium mb-1">
                      {t.settings.defaultFormat}
                    </label>
                    <select
                      id="conv-format"
                      value={convertFormat}
                      onChange={(e) => setConvertFormat(e.target.value as ReceiptFormat)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                    >
                      <option value="80mm">{t.billing.format80mm}</option>
                      <option value="A4">{t.billing.formatA4}</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="conv-remarks" className="block text-xs font-medium mb-1">
                      {t.billing.remarks}
                    </label>
                    <input
                      id="conv-remarks"
                      data-testid="convert-remarks-input"
                      type="text"
                      maxLength={500}
                      value={convertRemarks}
                      onChange={(e) => setConvertRemarks(e.target.value)}
                      placeholder={t.billing.remarksPlaceholder}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setConvertTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={
                  !selectedConvertPlan || (convertIssueReceipt && !hasPermittedMethod)
                }
                data-testid="confirm-convert-visitor-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-bold disabled:opacity-40"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>{t.visitors.convertToMember}</span>
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      <ConfirmModal
        open={Boolean(confirmCancelTarget)}
        onClose={() => setConfirmCancelTarget(null)}
        onConfirm={() => {
          if (!confirmCancelTarget) return;
          cancelDailyVisitor(confirmCancelTarget.id);
          toast.info(`${t.visitors.cancelVisit}: ${confirmCancelTarget.visitorCode}`);
        }}
        title={t.common.confirmCancelTitle}
        description={t.common.confirmCancelDesc}
        confirmLabel={t.visitors.cancelVisit}
        cancelLabel={t.common.cancel}
        tone="warning"
      />

      <ConfirmModal
        open={Boolean(confirmDeleteTarget)}
        onClose={() => setConfirmDeleteTarget(null)}
        onConfirm={() => {
          if (!confirmDeleteTarget) return;
          deleteDailyVisitor(confirmDeleteTarget.id);
          toast.success(`${t.visitors.deleteVisitor}: ${confirmDeleteTarget.visitorCode}`);
        }}
        title={t.common.confirmDeleteTitle}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.visitors.deleteVisitor}
        cancelLabel={t.common.cancel}
        tone="danger"
      />

      <ReceiptPreviewModal
        receipt={previewReceipt}
        language={language}
        onClose={() => setPreviewReceipt(null)}
      />
    </div>
  );
}
