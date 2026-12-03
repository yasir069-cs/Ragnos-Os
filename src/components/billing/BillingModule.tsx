import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Copy,
  Edit3,
  Eye,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { PT_RATE_CARDS } from '../../data/mockData';
import { getTranslations } from '../../i18n/translations';
import {
  calculateReceiptTotals,
  DAILY_VISITOR_PLANS,
  formatKnetCardLabel,
  formatKwd,
  formatPaymentBreakdownText,
  formatPlanDurationLabels,
  getDefaultPaymentBreakdown,
  getKuwaitTodayIso,
  inferPaymentMethodFromBreakdown,
  normalizePaymentBreakdown,
  resolveReceiptBreakdown,
  roundKwd,
  searchMembersByQuery,
  summarizeKnetCards,
  validateManualDiscount,
  validatePaymentBreakdown,
} from '../../lib/gymCalculations';
import { membershipReceiptPeriod, membershipReceiptPurpose, type MembershipReceiptPurpose } from '../../lib/membershipLifecycle';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type {
  DailyVisitorPlan,
  KnetCardBrand,
  PaymentBreakdown,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentStatus,
  Receipt,
  ReceiptFormat,
  ReceiptItemCategory,
  ReceiptLineItem,
  ReceiptPurpose,
} from '../../types/ragnos';
import { PaymentMethodSelector, usePermittedPaymentMethods } from '../shared/PaymentMethodSelector';
import { ConfirmModal, EmptyState, ModalDialog, StatusText } from '../shared/UiPrimitives';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';

type BillingPurposeChoice =
  | 'membership_renewal'
  | 'locker_rental'
  | 'visitor_pass'
  | 'pt_package'
  | 'academy_program'
  | 'store_product'
  | 'other_service';

export function BillingModule() {
  const {
    auth,
    language,
    members,
    plans,
    lockers,
    academyPrograms,
    inventory,
    receipts,
    settings,
    pendingBillingIntent,
    clearPendingBillingIntent,
    submitReceipt,
    updateReceipt,
    duplicateReceipt,
    cancelReceipt,
    deleteReceipt,
  } = useRagnosStore();
  const t = getTranslations(language);
  const ar = language === 'ar';
  const membershipLabels: Record<MembershipReceiptPurpose, string> = {
    membership: ar ? 'خطة جديدة' : 'New plan',
    renewal: ar ? 'تجديد' : 'Renew',
    upgrade: ar ? 'ترقية' : 'Upgrade',
  };
  const canCancelReceipt = ['master_key', 'admin', 'manager'].includes(auth.role);

  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>('ALL');
  const [search, setSearch] = useState('');
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingReceipt, setEditingReceipt] = useState<Receipt | null>(null);
  const [membershipIntent, setMembershipIntent] = useState<MembershipReceiptPurpose>('membership');
  const [cancelTarget, setCancelTarget] = useState<Receipt | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Receipt | null>(null);

  // Create / Edit Receipt State (Module 3 — Search Member, Structured Purpose, Manual Discount)
  const [memberId, setMemberId] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [purposeChoice, setPurposeChoice] = useState<BillingPurposeChoice>('membership_renewal');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [selectedLockerId, setSelectedLockerId] = useState(lockers[0]?.id ?? '');
  const [selectedVisitorPlan, setSelectedVisitorPlan] = useState<DailyVisitorPlan>('1_day');
  const [selectedPtPreset, setSelectedPtPreset] = useState(`${PT_RATE_CARDS[0]?.id ?? 'pt-1'}:member`);
  const [selectedAcademyId, setSelectedAcademyId] = useState(
    academyPrograms.find((a) => a.isActive)?.id ?? academyPrograms[0]?.id ?? ''
  );
  const [selectedInventoryId, setSelectedInventoryId] = useState(
    inventory.find((i) => i.isActive !== false)?.id ?? inventory[0]?.id ?? ''
  );
  const [otherDescEn, setOtherDescEn] = useState('');
  const [otherDescAr, setOtherDescAr] = useState('');
  const [otherAmountKwd, setOtherAmountKwd] = useState('10.000');

  const [lockerDepositKwd, setLockerDepositKwd] = useState('0');
  const [discountKwd, setDiscountKwd] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const { permitted: permittedPaymentMethods, defaultMethod, hasPermittedMethod } =
    usePermittedPaymentMethods();
  const [formatMode, setFormatMode] = useState<ReceiptFormat>(settings.defaultReceiptFormat);
  const [selectedPm, setSelectedPm] = useState<PaymentMethodConfig | null>(defaultMethod);
  const [isSplit, setIsSplit] = useState(false);
  const [knetCardBrand, setKnetCardBrand] = useState<KnetCardBrand>();
  const [splitBreakdown, setSplitBreakdown] = useState<PaymentBreakdown>({
    cashKwd: 0,
    knetKwd: 0,
    cardKwd: 0,
    bankTransferKwd: 0,
  });
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmittingReceipt, setIsSubmittingReceipt] = useState(false);
  const receiptIdemKeyRef = useRef('');
  const receiptSubmissionInFlight = useRef(false);

  const selectedMember = useMemo(
    () => members.find((m) => m.id === memberId) ?? null,
    [members, memberId]
  );

  const memberSearchResults = useMemo(() => {
    const q = memberSearch.trim();
    if (!q) return [];
    const byId = members.find((member) => member.id === q);
    return byId ? [byId] : searchMembersByQuery(members, q).slice(0, 10);
  }, [members, memberSearch]);
  const eligiblePlans = useMemo(() => plans.filter((plan) =>
    plan.isActive && (plan.genderEligibility === 'both' || plan.genderEligibility === selectedMember?.gender)
  ), [plans, selectedMember?.gender]);
  const currentPlan = plans.find((plan) => plan.id === selectedMember?.planId);
  const membershipOptions = eligiblePlans.filter((plan) =>
    selectedMember && membershipReceiptPurpose(selectedMember, plan.id) === membershipIntent);
  const showReceiptDetails = Boolean(selectedMember || editingReceipt);
  const admissionOnlyLabel = ar ? 'تسجيل فقط' : 'Admission only';
  const membershipBlocked = !editingReceipt && purposeChoice === 'membership_renewal' &&
    selectedMember?.status === 'frozen';

  const structuredItemSpec = useMemo<{
    item: ReceiptLineItem;
    purpose: ReceiptPurpose;
    linkedEntityId?: string;
    planForDates?: (typeof plans)[number];
  }>(() => {
    if (purposeChoice === 'membership_renewal') {
      const plan = plans.find((p) => p.id === selectedPlanId && (editingReceipt || (p.isActive &&
        selectedMember && (p.genderEligibility === 'both' || p.genderEligibility === selectedMember.gender) &&
        membershipReceiptPurpose(selectedMember, p.id) === membershipIntent)));
      return {
        item: {
          id: 'li-purpose-membership',
          category: 'membership',
          descriptionEn: plan?.nameEn ?? 'Membership',
          descriptionAr: plan?.nameAr ?? 'اشتراك',
          quantity: 1,
          unitPriceKwd: plan?.priceKwd ?? 0,
        },
        purpose: membershipIntent,
        linkedEntityId: plan?.id,
        planForDates: plan,
      };
    }

    if (purposeChoice === 'locker_rental') {
      const loc = lockers.find((l) => l.id === selectedLockerId) || lockers[0];
      return {
        item: {
          id: 'li-purpose-locker',
          category: 'locker',
          descriptionEn: loc ? `Locker #${loc.lockerNumber} Rental` : 'Locker Rental',
          descriptionAr: loc ? `إيجار خزانة #${loc.lockerNumber}` : 'إيجار خزانة',
          quantity: 1,
          unitPriceKwd: loc?.monthlyFeeKwd ?? 5,
        },
        purpose: 'locker_rental',
        linkedEntityId: loc?.id,
      };
    }

    if (purposeChoice === 'visitor_pass') {
      const meta = DAILY_VISITOR_PLANS[selectedVisitorPlan] ?? DAILY_VISITOR_PLANS['1_day'];
      return {
        item: {
          id: 'li-purpose-visitor',
          category: 'admission_fee',
          descriptionEn: meta.labelEn,
          descriptionAr: meta.labelAr,
          quantity: 1,
          unitPriceKwd: meta.feeKwd,
        },
        purpose: 'visitor_pass',
        linkedEntityId: editingReceipt?.visitorId || meta.id,
      };
    }

    if (purposeChoice === 'pt_package') {
      const [rawId, variant] = selectedPtPreset.split(':');
      const tier = PT_RATE_CARDS.find((r) => r.id === rawId) || PT_RATE_CARDS[0];
      const isNonMember = variant === 'non_member' && tier?.nonMemberPriceKwd !== undefined;
      const price = tier
        ? isNonMember
          ? tier.nonMemberPriceKwd!
          : tier.memberPriceKwd
        : 0;
      return {
        item: {
          id: 'li-purpose-pt',
          category: 'pt',
          descriptionEn: tier
            ? isNonMember
              ? `${tier.sessions} Sessions Gym PT (Non-Member · 45 Min)`
              : tier.labelEn
            : 'Personal Training Package',
          descriptionAr: tier
            ? isNonMember
              ? `${tier.sessions} جلسة تدريب شخصي (غير مشترك · ٤٥ دقيقة)`
              : tier.labelAr
            : 'باقة تدريب شخصي',
          quantity: 1,
          unitPriceKwd: price,
        },
        purpose: 'pt_package',
        linkedEntityId: tier?.id,
      };
    }

    if (purposeChoice === 'academy_program') {
      const prog =
        academyPrograms.find((a) => a.id === selectedAcademyId) ||
        academyPrograms.find((a) => a.isActive) ||
        academyPrograms[0];
      return {
        item: {
          id: 'li-purpose-academy',
          category: 'academy',
          descriptionEn: prog?.nameEn ?? 'Academy Program',
          descriptionAr: prog?.nameAr ?? 'برنامج الأكاديمية',
          quantity: 1,
          unitPriceKwd: prog?.feeKwd ?? 0,
        },
        purpose: 'academy_program',
        linkedEntityId: prog?.id,
      };
    }

    if (purposeChoice === 'store_product') {
      const prod =
        inventory.find((i) => i.id === selectedInventoryId) ||
        inventory.find((i) => i.isActive !== false) ||
        inventory[0];
      const cat: ReceiptItemCategory =
        prod?.category === 'Protein'
          ? 'protein'
          : prod?.category === 'Creatine'
            ? 'creatine'
            : 'other';
      return {
        item: {
          id: 'li-purpose-store',
          category: cat,
          descriptionEn: prod?.nameEn ?? 'Store Item',
          descriptionAr: prod?.nameAr ?? 'منتج المتجر',
          quantity: 1,
          unitPriceKwd: prod?.sellingPriceKwd ?? 0,
          inventoryItemId: prod?.id,
        },
        purpose: 'store_product',
        linkedEntityId: prod?.id,
      };
    }

    const amt = Math.max(0, roundKwd(Number(otherAmountKwd) || 0));
    const descEn = otherDescEn.trim() || 'Club Service';
    const descAr = otherDescAr.trim() || otherDescEn.trim() || 'خدمة النادي';
    return {
      item: {
        id: 'li-purpose-other',
        category: 'other',
        descriptionEn: descEn,
        descriptionAr: descAr,
        quantity: 1,
        unitPriceKwd: amt,
      },
      purpose: 'other_service',
      linkedEntityId: editingReceipt?.linkedEntityId,
    };
  }, [
    purposeChoice,
    plans,
    selectedPlanId,
    membershipIntent,
    lockers,
    selectedLockerId,
    selectedVisitorPlan,
    selectedPtPreset,
    academyPrograms,
    selectedAcademyId,
    inventory,
    selectedInventoryId,
    otherAmountKwd,
    otherDescEn,
    otherDescAr,
    editingReceipt,
    selectedMember,
  ]);

  const items = useMemo(() => [structuredItemSpec.item], [structuredItemSpec.item]);

  const computedMembershipPeriod =
    !editingReceipt && purposeChoice === 'membership_renewal' && structuredItemSpec.planForDates && selectedMember
      ? membershipReceiptPeriod(selectedMember, structuredItemSpec.planForDates, getKuwaitTodayIso())
      : null;

  const discountValidation = useMemo(() => {
    const gross = roundKwd(
      items.reduce((sum, item) => sum + Math.max(0, item.quantity) * Math.max(0, item.unitPriceKwd), 0)
    );
    const rawDiscount = discountKwd.trim() === '' ? 0 : Number(discountKwd);
    return validateManualDiscount({
      grossKwd: gross,
      discountKwd: rawDiscount,
      maxDiscountPercent: settings.maxDiscountPercent,
    });
  }, [items, discountKwd, settings.maxDiscountPercent]);

  const calc = useMemo(
    () =>
      calculateReceiptTotals({
        items,
        discountKwd: discountValidation.ok ? discountValidation.cleanDiscountKwd : 0,
        taxRatePercent: settings.taxRatePercent,
        lockerDepositKwd:
          purposeChoice === 'locker_rental' || Boolean(editingReceipt?.lockerDepositKwd)
            ? Number(lockerDepositKwd) || 0
            : 0,
        maxDiscountPercent: settings.maxDiscountPercent,
      }),
    [items, discountValidation, settings.taxRatePercent, settings.maxDiscountPercent, purposeChoice, editingReceipt, lockerDepositKwd]
  );

  const activeChannel: PaymentMethod = isSplit
    ? 'split'
    : (selectedPm?.channelBucket ?? defaultMethod?.channelBucket ?? 'knet');

  const effectiveBreakdown: PaymentBreakdown = useMemo(() => {
    if (isSplit) {
      return normalizePaymentBreakdown(splitBreakdown);
    }
    return getDefaultPaymentBreakdown(activeChannel, calc.grandTotalKwd);
  }, [isSplit, splitBreakdown, activeChannel, calc.grandTotalKwd]);

  const paymentValidation = useMemo(
    () => validatePaymentBreakdown(calc.grandTotalKwd, effectiveBreakdown),
    [calc.grandTotalKwd, effectiveBreakdown]
  );

  const needsKnetBrand = !editingReceipt && effectiveBreakdown.knetKwd > 0;

  const freshReceiptKey = () => `rec-${crypto.randomUUID()}`;

  useEffect(() => {
    if (!pendingBillingIntent) return;
    const targetMember = members.find((member) => member.id === pendingBillingIntent.memberId);
    const intent = !targetMember?.planId ? 'membership' : pendingBillingIntent.mode === 'upgrade' ? 'upgrade' : 'renewal';
    const choices = plans.filter((plan) => targetMember && plan.isActive &&
      (plan.genderEligibility === 'both' || plan.genderEligibility === targetMember.gender) &&
      membershipReceiptPurpose(targetMember, plan.id) === intent);
    const preferredPlan = choices.find((plan) => plan.id === pendingBillingIntent.planId);
    const chosenPlan = preferredPlan ?? (intent === 'renewal' ? choices[0] : undefined);
    setEditingReceipt(null);
    setMembershipIntent(intent);
    setMemberId(targetMember?.id ?? '');
    setMemberSearch('');
    setPurposeChoice('membership_renewal');
    setSelectedPlanId(chosenPlan?.id ?? '');
    setLockerDepositKwd('0');
    setDiscountKwd('0');
    setDiscountReason('');
    setRemarks('');
    setFormatMode(settings.defaultReceiptFormat);
    setSelectedPm(defaultMethod);
    setIsSplit(false);
    setKnetCardBrand(undefined);
    setSplitBreakdown(getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', chosenPlan?.priceKwd ?? 0));
    setSubmitError(null);
    setIsSubmittingReceipt(false);
    receiptIdemKeyRef.current = freshReceiptKey();
    setCreateOpen(true);
    clearPendingBillingIntent();
  }, [
    pendingBillingIntent, members, plans, settings.defaultReceiptFormat, defaultMethod, clearPendingBillingIntent,
  ]);

  const handleMemberSelect = (nextMemberId: string) => {
    const member = members.find((entry) => entry.id === nextMemberId);
    const canRenew = member && plans.some((plan) => plan.id === member.planId && plan.isActive &&
      (plan.genderEligibility === 'both' || plan.genderEligibility === member.gender));
    setMemberId(nextMemberId);
    setPurposeChoice('membership_renewal');
    setMembershipIntent(member?.planId ? canRenew ? 'renewal' : 'upgrade' : 'membership');
    setSelectedPlanId('');
    setKnetCardBrand(undefined);
    setSplitBreakdown(getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', 0));
    setIsSplit(false);
    setSubmitError(null);
    receiptIdemKeyRef.current = freshReceiptKey();
  };

  const openCreateModal = () => {
    setEditingReceipt(null);
    handleMemberSelect('');
    setMemberSearch('');
    setSelectedLockerId(lockers[0]?.id ?? '');
    setSelectedVisitorPlan('1_day');
    setSelectedPtPreset(`${PT_RATE_CARDS[0]?.id ?? 'pt-1'}:member`);
    setSelectedAcademyId(academyPrograms.find((a) => a.isActive)?.id ?? academyPrograms[0]?.id ?? '');
    setSelectedInventoryId(inventory.find((i) => i.isActive !== false)?.id ?? inventory[0]?.id ?? '');
    setOtherDescEn('');
    setOtherDescAr('');
    setOtherAmountKwd('10.000');
    setLockerDepositKwd('0');
    setDiscountKwd('0');
    setDiscountReason('');
    setRemarks('');
    setFormatMode(settings.defaultReceiptFormat);
    setSelectedPm(defaultMethod);
    setIsSubmittingReceipt(false);
    setCreateOpen(true);
  };

  const openEditModal = (r: Receipt) => {
    const resolved = resolveReceiptBreakdown(r);
    const inferredMethod = r.paymentMethod ?? inferPaymentMethodFromBreakdown(resolved);
    const matchedPm =
      permittedPaymentMethods.find((m) => m.id === r.paymentMethodId) ||
      permittedPaymentMethods.find((m) => m.channelBucket === inferredMethod) ||
      defaultMethod;
    setEditingReceipt(r);
    setMembershipIntent(r.purpose === 'upgrade' || r.purpose === 'renewal' ? r.purpose : 'membership');
    setMemberId(r.memberId);
    setKnetCardBrand(r.knetCardBrand);
    setMemberSearch('');
    setLockerDepositKwd(String(r.lockerDepositKwd));
    setDiscountKwd((r.discountKwd ?? 0).toFixed(3));
    setDiscountReason(r.discountReason ?? '');
    setRemarks(r.remarks ?? '');
    setFormatMode(r.format);
    setSelectedPm(matchedPm);
    setIsSplit(inferredMethod === 'split');
    setSplitBreakdown(resolved);
    setSubmitError(null);
    setIsSubmittingReceipt(false);

    // Map existing receipt into structured purpose & description without multi-row editor
    const primaryItem = r.items[0];
    if (r.visitorId || r.purpose === 'visitor_pass' || primaryItem?.category === 'admission_fee') {
      setPurposeChoice('visitor_pass');
    } else if (r.purpose === 'locker_rental' || primaryItem?.category === 'locker') {
      const matchedLoc = lockers.find(
        (l) => l.id === r.linkedEntityId || primaryItem?.descriptionEn.includes(l.lockerNumber)
      );
      if (matchedLoc) {
        setPurposeChoice('locker_rental');
        setSelectedLockerId(matchedLoc.id);
      } else {
        setPurposeChoice('other_service');
        setOtherDescEn(r.items.map((it) => it.descriptionEn).join(' + ') || 'Locker Rental');
        setOtherDescAr(r.items.map((it) => it.descriptionAr).join(' + ') || 'إيجار خزانة');
        setOtherAmountKwd(r.subtotalKwd.toFixed(3));
      }
    } else if (r.purpose === 'academy_program' || primaryItem?.category === 'academy') {
      const matchedAcad = academyPrograms.find(
        (a) => a.id === r.linkedEntityId || a.nameEn === primaryItem?.descriptionEn
      );
      if (matchedAcad) {
        setPurposeChoice('academy_program');
        setSelectedAcademyId(matchedAcad.id);
      } else {
        setPurposeChoice('other_service');
        setOtherDescEn(r.items.map((it) => it.descriptionEn).join(' + '));
        setOtherDescAr(r.items.map((it) => it.descriptionAr).join(' + '));
        setOtherAmountKwd(r.subtotalKwd.toFixed(3));
      }
    } else if (r.purpose === 'pt_package' || primaryItem?.category === 'pt') {
      setPurposeChoice('other_service');
      setOtherDescEn(r.items.map((it) => it.descriptionEn).join(' + '));
      setOtherDescAr(r.items.map((it) => it.descriptionAr).join(' + '));
      setOtherAmountKwd(r.subtotalKwd.toFixed(3));
    } else {
      const matchedPlan = plans.find(
        (p) => p.id === r.linkedEntityId || p.nameEn === primaryItem?.descriptionEn
      );
      if (matchedPlan && r.items.length === 1 && matchedPlan.priceKwd === r.subtotalKwd) {
        setPurposeChoice('membership_renewal');
        setSelectedPlanId(matchedPlan.id);
      } else {
        setPurposeChoice('other_service');
        setOtherDescEn(r.items.map((it) => it.descriptionEn).join(' + ') || 'Club Service');
        setOtherDescAr(r.items.map((it) => it.descriptionAr).join(' + ') || 'خدمة النادي');
        setOtherAmountKwd(r.subtotalKwd.toFixed(3));
      }
    }
    setCreateOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (receiptSubmissionInFlight.current) return;
    const isVisitorReceipt = Boolean(editingReceipt?.visitorId);
    if (!memberId && !isVisitorReceipt) {
      setSubmitError(t.billing.memberRequiredError);
      toast.error(t.billing.memberRequiredError);
      return;
    }
    if (membershipBlocked) {
      setSubmitError(ar ? 'استأنف العضوية قبل تغيير خطتها.' : 'Resume the membership before changing its plan.');
      return;
    }
    if (!editingReceipt && purposeChoice === 'membership_renewal' && !computedMembershipPeriod) {
      setSubmitError(ar ? 'اختر خطة عضوية.' : 'Choose a membership plan.');
      return;
    }
    if (needsKnetBrand && !knetCardBrand) {
      setSubmitError(ar ? 'اختر نوع بطاقة كي نت.' : 'Select Mastercard or Visa for KNET.');
      return;
    }
    if (!discountValidation.ok) {
      const msg =
        discountValidation.errorCode === 'NEGATIVE_DISCOUNT'
          ? t.billing.negativeDiscountError
          : discountValidation.errorCode === 'EXCEEDS_GROSS'
            ? t.billing.exceedsGrossError
            : `${t.billing.exceedsMaxDiscountError} (${settings.maxDiscountPercent}%)`;
      setSubmitError(msg);
      toast.error(msg);
      return;
    }
    if (calc.subtotalKwd + calc.lockerDepositKwd <= 0) {
      setSubmitError(t.billing.purposeRequiredError);
      toast.error(t.billing.purposeRequiredError);
      return;
    }
    if (!hasPermittedMethod) {
      const msg =
        language === 'ar'
          ? 'لا توجد وسيلة دفع مفعّلة لحسابك. لا يمكن تحصيل المبلغ.'
          : 'No payment methods are enabled for your account. Collection is blocked.';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }
    if (!paymentValidation.valid) {
      setSubmitError(t.billing.paymentMismatchError);
      toast.error(t.billing.paymentMismatchError);
      return;
    }

    setSubmitError(null);
    const finalMethod = isSplit ? inferPaymentMethodFromBreakdown(effectiveBreakdown) : activeChannel;
    const chosenPm = isSplit ? null : (selectedPm ?? defaultMethod);

    if (editingReceipt) {
      const updated = updateReceipt(editingReceipt.id, {
        memberId,
        visitorId: editingReceipt.visitorId,
        membershipStartDate: editingReceipt.membershipStartDate,
        membershipEndDate: editingReceipt.membershipEndDate,
        items,
        discountKwd: discountValidation.cleanDiscountKwd,
        discountReason:
          discountValidation.cleanDiscountKwd > 0
            ? discountReason.trim() || 'Manual discount'
            : undefined,
        remarks: remarks.trim() || undefined,
        purpose: editingReceipt.purpose ?? structuredItemSpec.purpose,
        linkedEntityId: editingReceipt.linkedEntityId ?? structuredItemSpec.linkedEntityId,
        lockerDepositKwd: calc.lockerDepositKwd,
        paymentMethod: finalMethod,
        paymentMethodId: chosenPm?.id,
        paymentMethodLabelEn: chosenPm?.nameEn,
        paymentMethodLabelAr: chosenPm?.nameAr,
        paymentBreakdown: effectiveBreakdown,
        format: formatMode,
      });
      setCreateOpen(false);
      setEditingReceipt(null);
      if (updated) {
        toast.success(
          language === 'ar'
            ? `تم تحديث الإيصال ${updated.receiptNumber}`
            : `Updated receipt ${updated.receiptNumber}`
        );
      }
      return;
    }

    receiptSubmissionInFlight.current = true;
    setIsSubmittingReceipt(true);
    try {
      const selectedPlan =
        purposeChoice === 'membership_renewal' ? structuredItemSpec.planForDates : undefined;
      const res = await submitReceipt({
        memberId,
        membershipPlanId: selectedPlan?.id,
        membershipStartDate: computedMembershipPeriod?.startDate,
        membershipEndDate: computedMembershipPeriod?.endDate,
        items: items.map((item) => ({ ...item, id: crypto.randomUUID() })),
        discountKwd: discountValidation.cleanDiscountKwd,
        discountReason:
          discountValidation.cleanDiscountKwd > 0
            ? discountReason.trim() || 'Manual discount'
            : undefined,
        remarks: remarks.trim() || undefined,
        purpose: structuredItemSpec.purpose,
        linkedEntityId: structuredItemSpec.linkedEntityId ?? memberId,
        idempotencyKey: receiptIdemKeyRef.current || freshReceiptKey(),
        lockerDepositKwd: calc.lockerDepositKwd,
        paymentMethod: finalMethod,
        paymentMethodId: chosenPm?.id,
        paymentMethodLabelEn: chosenPm?.nameEn,
        paymentMethodLabelAr: chosenPm?.nameAr,
        paymentBreakdown: effectiveBreakdown,
        knetCardBrand: needsKnetBrand ? knetCardBrand : undefined,
        format: formatMode,
      });
      if (!res.ok || !res.receipt) {
        setSubmitError(res.message || res.error || 'Could not issue receipt.');
        toast.error(res.message || res.error || 'Could not issue receipt.');
        return;
      }
      const created = res.receipt;
      setCreateOpen(false);
      setPreviewReceipt(created);
      toast.success(
        selectedPlan && computedMembershipPeriod
          ? language === 'ar'
            ? `تم إصدار الإيصال ${created.receiptNumber} وتحديث الاشتراك حتى ${computedMembershipPeriod.endDate}`
            : `Issued receipt ${created.receiptNumber} · Membership updated (${computedMembershipPeriod.startDate} → ${computedMembershipPeriod.endDate})`
          : language === 'ar'
            ? `تم إصدار الإيصال ${created.receiptNumber}`
            : `Issued receipt ${created.receiptNumber}`
      );
    } finally {
      receiptSubmissionInFlight.current = false;
      setIsSubmittingReceipt(false);
    }
  };

  const filtered = receipts.filter((r) => {
    if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.receiptNumber.toLowerCase().includes(q) ||
      r.memberNameEn.toLowerCase().includes(q) ||
      r.memberNameAr.includes(q) ||
      r.memberCode.toLowerCase().includes(q) ||
      formatPaymentBreakdownText(r, language).toLowerCase().includes(q)
    );
  });

  const paidReceipts = useMemo(() => receipts.filter((receipt) => receipt.status === 'PAID'), [receipts]);
  const knetCards = useMemo(() => summarizeKnetCards(paidReceipts), [paidReceipts]);
  const channelTotals = useMemo(() => {
    let total = 0;
    let cash = 0;
    let knet = 0;
    let cardBank = 0;
    for (const r of paidReceipts) {
      total += r.paidAmountKwd;
      const bd = resolveReceiptBreakdown(r);
      cash += bd.cashKwd;
      knet += bd.knetKwd;
      cardBank += bd.cardKwd + bd.bankTransferKwd;
    }
    return {
      total: roundKwd(total),
      cash: roundKwd(cash),
      knet: roundKwd(knet),
      cardBank: roundKwd(cardBank),
    };
  }, [paidReceipts]);

  return (
    <div className="space-y-6">
      <div className="desk-module-header">
        <div>
          <h1 className="desk-heading">{t.billing.title}</h1>
          <p className="desk-caption tabular-nums">
            {t.billing.paidAmount}: {formatKwd(channelTotals.total, language)} ·{' '}
            {paidReceipts.length}{' '}
            {language === 'ar' ? 'إيصالات مدفوعة بالكامل' : 'settled receipts'}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="desk-primary text-sm whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>{t.billing.createReceipt}</span>
        </button>
      </div>

      {/* Payment Channel Reconciliation Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="desk-panel p-4">
          <div className="text-[11px] text-desk-muted">
            {t.billing.paidAmount}
          </div>
          <div className="text-lg font-bold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            {formatKwd(channelTotals.total, language)}
          </div>
        </div>
        <div className="desk-panel p-4">
          <div className="text-[11px] text-desk-muted">
            {t.billing.knetCollected}
          </div>
          <div
            data-testid="billing-knet-total"
            className="text-lg font-bold font-mono tabular-nums mt-1 text-[#00AEEF]"
          >
            {formatKwd(channelTotals.knet, language)}
          </div>
        </div>
        <div className="desk-panel p-4">
          <div className="text-[11px] text-desk-muted">
            {t.billing.cashCollected}
          </div>
          <div
            data-testid="billing-cash-total"
            className="text-lg font-bold font-mono tabular-nums mt-1 text-amber-600 dark:text-amber-400"
          >
            {formatKwd(channelTotals.cash, language)}
          </div>
        </div>
        <div className="desk-panel p-4">
          <div className="text-[11px] text-desk-muted">
            {t.billing.cardBankCollected}
          </div>
          <div className="text-lg font-bold font-mono tabular-nums mt-1 text-slate-800 dark:text-slate-200">
            {formatKwd(channelTotals.cardBank, language)}
          </div>
        </div>
      </div>

      <section aria-label={ar ? 'تفاصيل بطاقات كي نت' : 'KNET card totals'} className="desk-panel p-4">
        <h2 className="mb-3 text-sm font-medium">{ar ? 'تفاصيل تحصيل كي نت' : 'KNET collections by card'}</h2>
        <dl className="grid gap-2 sm:grid-cols-3">
          {([
            [formatKnetCardLabel('mastercard', language), knetCards.mastercard],
            [formatKnetCardLabel('visa', language), knetCards.visa],
            [ar ? 'كي نت بدون نوع بطاقة' : 'KNET (Unclassified)', knetCards.unclassified],
          ] as const).map(([label, amount]) => (
            <div key={label} className="flex items-center justify-between gap-2 rounded-lg border border-desk-line px-3 py-2">
              <dt className="text-xs text-desk-muted">{label}</dt>
              <dd className="font-mono text-sm font-medium tabular-nums">{formatKwd(amount, language)}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Filter & Search Bar */}
      <div className="desk-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="desk-choices">
          {(['ALL', 'PAID', 'CANCELLED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              aria-pressed={statusFilter === st}
              className="desk-choice whitespace-nowrap"
            >
              {st === 'ALL'
                ? t.common.all
                : t.common[st.toLowerCase() as 'paid' | 'cancelled']}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.common.search}
            aria-label={t.common.search}
            className="desk-field w-full ps-9 pe-3"
          />
        </div>
      </div>

      {/* Receipts Ledger */}
      <div className="desk-panel overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="desk-table-head">
                  <th scope="col" className="py-3 px-4 text-start">{t.billing.receiptNo}</th>
                  <th scope="col" className="py-3 px-4 text-start">{t.billing.member}</th>
                  <th scope="col" className="py-3 px-4 text-start">{t.billing.paymentBreakdown}</th>
                  <th scope="col" className="py-3 px-4 text-end">{t.billing.grandTotal}</th>
                  <th scope="col" className="py-3 px-4 text-end">{t.billing.paidAmount}</th>
                  <th scope="col" className="py-3 px-4 text-start">{t.common.status}</th>
                  <th scope="col" className="py-3 px-4 text-end">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-desk-line text-xs">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-desk-raised">
                    <td className="py-3 px-4 font-mono font-semibold text-[#00AEEF]">
                      <div>{r.receiptNumber}</div>
                      {r.purpose && r.purpose in membershipLabels && (
                        <div className="mt-0.5 font-sans text-xs font-normal text-desk-secondary">
                          {membershipLabels[r.purpose as MembershipReceiptPurpose]}
                        </div>
                      )}
                      {r.membershipStartDate && r.membershipEndDate && (
                        <div className="text-[10px] text-slate-500 font-normal mt-0.5">
                          {r.membershipStartDate} → {r.membershipEndDate}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium">
                        {language === 'ar' ? r.memberNameAr : r.memberNameEn}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {r.memberCode}
                        {r.visitorId ? ` · ${t.visitors.visitorPassLabel}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[11px] font-mono text-desk-secondary">
                      {formatPaymentBreakdownText(r, language)}
                    </td>
                    <td className="py-3 px-4 text-end font-mono tabular-nums font-medium">
                      <div>{formatKwd(r.grandTotalKwd, language)}</div>
                      {r.discountKwd > 0 && (
                        <div className="text-[10px] text-amber-600 dark:text-amber-400">
                          -{formatKwd(r.discountKwd, language)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-end font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatKwd(r.paidAmountKwd, language)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText
                        status={r.status === 'PAID' ? 'success' : 'neutral'}
                        label={t.common[r.status === 'PAID' ? 'paid' : 'cancelled']}
                      />
                    </td>
                    <td className="py-3 px-4 text-end">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewReceipt(r)}
                          title={t.billing.preview}
                          aria-label={`${t.billing.preview} ${r.receiptNumber}`}
                          className="p-1.5 rounded-lg border border-desk-line hover:border-[#00D9F5]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const dup = await duplicateReceipt(r.id);
                            if (dup) {
                              toast.success(
                                language === 'ar'
                                  ? `تم نسخ الإيصال ${dup.receiptNumber}`
                                  : `Duplicated as ${dup.receiptNumber}`
                              );
                            } else {
                              toast.error(t.billing.operationFailed);
                            }
                          }}
                          disabled={r.status !== 'PAID'}
                          title={t.billing.duplicate}
                          aria-label={`${t.billing.duplicate} ${r.receiptNumber}`}
                          className="p-1.5 rounded-lg border border-desk-line hover:border-[#00D9F5]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(r)}
                          title={t.billing.editReceipt}
                          aria-label={`${t.billing.editReceipt} ${r.receiptNumber}`}
                          data-testid={`edit-receipt-${r.receiptNumber}`}
                          className="p-1.5 rounded-lg border border-desk-line hover:border-[#00D9F5]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {r.status !== 'CANCELLED' && canCancelReceipt && (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(r)}
                            title={t.billing.cancelReceipt}
                            aria-label={`${t.billing.cancelReceipt} ${r.receiptNumber}`}
                            data-testid={`cancel-receipt-${r.receiptNumber}`}
                            className="p-1.5 rounded-lg border border-desk-line hover:border-amber-500 text-amber-600 dark:text-amber-400"
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(r)}
                          title={t.billing.deleteReceipt}
                          aria-label={`${t.billing.deleteReceipt} ${r.receiptNumber}`}
                          data-testid={`delete-receipt-${r.receiptNumber}`}
                          className="p-1.5 rounded-lg border border-desk-line hover:border-red-500 text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Receipt Modal */}
      <ModalDialog
        open={createOpen}
        onClose={() => {
          if (receiptSubmissionInFlight.current) return;
          setCreateOpen(false);
          setEditingReceipt(null);
        }}
        title={editingReceipt ? `${t.billing.editReceipt} · ${editingReceipt.receiptNumber}` : t.billing.createReceipt}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {/* Member Search & Format */}
          <div className={showReceiptDetails ? "grid grid-cols-1 sm:grid-cols-3 gap-4 items-start" : ""}>
            <div className="sm:col-span-2">
              <label htmlFor="rec-member-search" className="block text-xs font-medium mb-1">
                {editingReceipt?.visitorId ? t.billing.visitorReadonlyNote
                  : selectedMember ? t.billing.member : t.billing.searchMemberLabel}
              </label>

              {editingReceipt?.visitorId ? (
                <div
                  data-testid="billing-visitor-readonly"
                  className="w-full rounded-xl border border-desk-line bg-desk-nav px-3 py-2 text-xs"
                >
                  {editingReceipt.memberCode} —{' '}
                  {language === 'ar' ? editingReceipt.memberNameAr : editingReceipt.memberNameEn} (
                  {t.visitors.visitorPassLabel})
                </div>
              ) : selectedMember ? (
                <div
                  data-testid="billing-selected-member"
                  className="rounded-xl border border-[#00AEEF]/60 bg-[#00AEEF]/[0.06] px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-desk-ink truncate">
                      <span className="font-mono text-[#00AEEF] me-1.5">
                        #{selectedMember.memberCode}
                      </span>
                      {language === 'ar' ? selectedMember.fullNameAr : selectedMember.fullNameEn}
                    </div>
                    <div className="text-[11px] text-desk-muted font-mono mt-0.5">
                      <bdi dir="ltr">{selectedMember.phone}</bdi> ·{' '}
                      {selectedMember.planId ? (
                        <>
                          {currentPlan ? `${ar ? currentPlan.nameAr : currentPlan.nameEn} · ` : ''}
                          {t.common[selectedMember.status]} · <bdi dir="ltr">{selectedMember.endDate}</bdi>
                        </>
                      ) : admissionOnlyLabel}
                    </div>
                  </div>
                  {!editingReceipt && (
                    <button
                      type="button"
                      data-testid="billing-change-member-btn"
                      onClick={() => {
                        handleMemberSelect('');
                        setMemberSearch('');
                      }}
                      className="px-2.5 py-1 rounded-lg border border-desk-line bg-desk-panel text-[11px] font-semibold hover:border-[#00AEEF] shrink-0"
                    >
                      {t.billing.changeMember}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="rec-member-search"
                      data-testid="billing-member-search"
                      type="search"
                      value={memberSearch}
                      onChange={(e) => {
                        setMemberSearch(e.target.value);
                        setSubmitError(null);
                      }}
                      autoComplete="off"
                      aria-controls={memberSearch.trim() ? 'rec-member-results' : undefined}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        if (memberSearchResults.length === 1) handleMemberSelect(memberSearchResults[0].id);
                      }}
                      placeholder={ar ? 'الاسم أو الهاتف أو رقم العضو' : 'Name, phone number, or member ID'}
                      className="desk-field w-full ps-8 pe-3"
                    />
                  </div>
                  {Boolean(memberSearch.trim()) && <div
                    id="rec-member-results"
                    data-testid="billing-member-results"
                    className="max-h-40 overflow-y-auto rounded-xl border border-desk-line bg-desk-nav divide-y divide-desk-line"
                  >
                    {memberSearchResults.length === 0 ? (
                      <div className="px-3 py-2 text-[11px] text-slate-500">
                        {t.billing.noMatchingMembers}
                      </div>
                    ) : (
                      memberSearchResults.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          data-testid={`billing-member-option-${m.memberCode}`}
                          onClick={() => handleMemberSelect(m.id)}
                          className="w-full px-3 py-2 text-start hover:bg-[#00AEEF]/10 transition-colors flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-[#00AEEF] me-1.5">
                              {m.memberCode}
                            </span>
                            <span className="font-semibold text-desk-ink">
                              {m.fullNameEn}
                            </span>
                            <span className="text-slate-500 ms-1.5" dir="rtl">
                              ({m.fullNameAr})
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 shrink-0">
                            <bdi dir="ltr">{m.phone}</bdi> · {m.planId ? t.common[m.status] : admissionOnlyLabel}
                          </div>
                        </button>
                      ))
                    )}
                  </div>}
                </div>
              )}
            </div>

            {showReceiptDetails && <div>
              <label htmlFor="rec-format" className="block text-xs font-medium mb-1">
                {ar ? 'صيغة الإيصال' : 'Receipt format'}
              </label>
              <select
                id="rec-format"
                value={formatMode}
                onChange={(e) => setFormatMode(e.target.value as ReceiptFormat)}
                className="desk-field w-full"
              >
                <option value="A4">{t.billing.formatA4}</option>
                <option value="80mm">{t.billing.format80mm}</option>
              </select>
            </div>}
          </div>

          {showReceiptDetails && <fieldset disabled={isSubmittingReceipt} className="min-w-0 space-y-4">
          {/* Structured Payment Purpose & Service Selection (No Multi-Row Line Items Editor) */}
          <div className="rounded-xl border border-desk-line bg-desk-nav p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="rec-purpose" className="block text-xs font-medium mb-1">
                  {t.billing.paymentPurpose}
                </label>
                <select
                  id="rec-purpose"
                  data-testid="billing-purpose-select"
                  value={purposeChoice}
                  onChange={(e) => {
                    const next = e.target.value as BillingPurposeChoice;
                    setPurposeChoice(next);
                    if (next === 'locker_rental') {
                      const loc = lockers.find((l) => l.id === selectedLockerId) || lockers[0];
                      setLockerDepositKwd(String(loc?.depositKwd ?? 0));
                    } else {
                      setLockerDepositKwd('0');
                    }
                    receiptIdemKeyRef.current = freshReceiptKey();
                    setSubmitError(null);
                  }}
                  className="desk-field w-full desk-panel"
                >
                  <option value="membership_renewal">{ar ? 'عضوية' : 'Membership'}</option>
                  <option value="locker_rental">{t.billing.purposeLocker}</option>
                  <option value="visitor_pass">{t.billing.purposeVisitor}</option>
                  <option value="pt_package">{t.billing.purposePt}</option>
                  <option value="academy_program">{t.billing.purposeAcademy}</option>
                  <option value="store_product">{t.billing.purposeStore}</option>
                  <option value="other_service">{t.billing.purposeOther}</option>
                </select>
              </div>

              {purposeChoice === 'membership_renewal' && (
                <>
                  {!editingReceipt && (
                    <div>
                      <label htmlFor="rec-membership-action" className="mb-1 block text-xs font-medium">
                        {ar ? 'إجراء العضوية' : 'Membership action'}
                      </label>
                      <select id="rec-membership-action" value={membershipIntent} className="desk-field w-full"
                        disabled={membershipBlocked}
                        onChange={(event) => {
                          setMembershipIntent(event.target.value as MembershipReceiptPurpose);
                          setSelectedPlanId('');
                          setSubmitError(null);
                          receiptIdemKeyRef.current = freshReceiptKey();
                        }}>
                        {selectedMember?.planId ? (
                          <>
                            <option value="renewal">{membershipLabels.renewal}</option>
                            <option value="upgrade">{membershipLabels.upgrade}</option>
                          </>
                        ) : <option value="membership">{membershipLabels.membership}</option>}
                      </select>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <label htmlFor="rec-plan-select" className="mb-1 block text-xs font-medium">
                      {ar ? 'خطة العضوية' : 'Membership plan'}
                    </label>
                    <select
                      id="rec-plan-select"
                      data-testid="receipt-plan-select"
                      value={selectedPlanId}
                      onChange={(event) => {
                        setSelectedPlanId(event.target.value);
                        setSubmitError(null);
                        receiptIdemKeyRef.current = freshReceiptKey();
                      }}
                      disabled={membershipBlocked}
                      className="desk-field w-full"
                    >
                      <option value="">{ar ? 'اختر خطة' : 'Choose a plan'}</option>
                      {(editingReceipt ? plans.filter((plan) => plan.isActive || plan.id === selectedPlanId) : membershipOptions).map((plan) => {
                        const labels = formatPlanDurationLabels(plan);
                        return (
                          <option key={plan.id} value={plan.id}>
                            {ar ? plan.nameAr : plan.nameEn} · {ar ? labels.ar : labels.en} ({formatKwd(plan.priceKwd, language)})
                          </option>
                        );
                      })}
                    </select>
                    {membershipBlocked ? (
                      <p className="mt-1 text-xs text-desk-muted">{ar ? 'استأنف العضوية قبل تغيير خطتها.' : 'Resume the membership before changing its plan.'}</p>
                    ) : !editingReceipt && !membershipOptions.length ? (
                      <p className="mt-1 text-xs text-desk-muted">{ar ? 'لا توجد خطط متاحة لهذا الإجراء.' : 'No eligible plans for this action.'}</p>
                    ) : computedMembershipPeriod && (
                      <p className="mt-1 text-xs text-desk-muted">
                        <bdi dir="ltr">{computedMembershipPeriod.startDate} → {computedMembershipPeriod.endDate}</bdi>
                      </p>
                    )}
                  </div>
                </>
              )}

              {purposeChoice === 'locker_rental' && (
                <div>
                  <label htmlFor="rec-locker-select" className="block text-xs font-medium mb-1">
                    {t.lockers.lockerNo}
                  </label>
                  <select
                    id="rec-locker-select"
                    value={selectedLockerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedLockerId(nextId);
                      const loc = lockers.find((l) => l.id === nextId);
                      if (loc) setLockerDepositKwd(String(loc.depositKwd));
                      receiptIdemKeyRef.current = freshReceiptKey();
                    }}
                    className="desk-field w-full desk-panel"
                  >
                    {lockers.map((l) => (
                      <option key={l.id} value={l.id}>
                        #{l.lockerNumber} ({t.common[l.gender]}) — {formatKwd(l.monthlyFeeKwd, language)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {purposeChoice === 'visitor_pass' && (
                <div>
                  <label htmlFor="rec-visitor-plan" className="block text-xs font-medium mb-1">
                    {t.visitors.passPlan}
                  </label>
                  <select
                    id="rec-visitor-plan"
                    value={selectedVisitorPlan}
                    onChange={(e) => {
                      setSelectedVisitorPlan(e.target.value as DailyVisitorPlan);
                      receiptIdemKeyRef.current = freshReceiptKey();
                    }}
                    className="desk-field w-full desk-panel"
                  >
                    {(Object.keys(DAILY_VISITOR_PLANS) as DailyVisitorPlan[]).map((k) => {
                      const meta = DAILY_VISITOR_PLANS[k];
                      return (
                        <option key={k} value={k}>
                          {language === 'ar' ? meta.labelAr : meta.labelEn} —{' '}
                          {formatKwd(meta.feeKwd, language)}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {purposeChoice === 'pt_package' && (
                <div>
                  <label htmlFor="rec-pt-select" className="block text-xs font-medium mb-1">
                    {t.billing.purposePt}
                  </label>
                  <select
                    id="rec-pt-select"
                    value={selectedPtPreset}
                    onChange={(e) => {
                      setSelectedPtPreset(e.target.value);
                      receiptIdemKeyRef.current = freshReceiptKey();
                    }}
                    className="desk-field w-full desk-panel"
                  >
                    {PT_RATE_CARDS.filter((tier) => editingReceipt || tier.category !== 'gym_youth').map((r) => (
                      <React.Fragment key={r.id}>
                        <option value={`${r.id}:member`}>
                          {language === 'ar' ? r.labelAr : r.labelEn} ({formatKwd(r.memberPriceKwd, language)})
                        </option>
                        {r.nonMemberPriceKwd && r.nonMemberPriceKwd !== r.memberPriceKwd && (
                          <option value={`${r.id}:non_member`}>
                            {language === 'ar'
                              ? `${r.sessions} جلسة (غير مشترك)`
                              : `${r.sessions} Sessions Gym PT (Non-Member)`}{' '}
                            ({formatKwd(r.nonMemberPriceKwd, language)})
                          </option>
                        )}
                      </React.Fragment>
                    ))}
                  </select>
                </div>
              )}

              {purposeChoice === 'academy_program' && (
                <div>
                  <label htmlFor="rec-academy-select" className="block text-xs font-medium mb-1">
                    {t.billing.purposeAcademy}
                  </label>
                  <select
                    id="rec-academy-select"
                    value={selectedAcademyId}
                    onChange={(e) => {
                      setSelectedAcademyId(e.target.value);
                      receiptIdemKeyRef.current = freshReceiptKey();
                    }}
                    className="desk-field w-full desk-panel"
                  >
                    {academyPrograms
                      .filter((a) => a.isActive)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {language === 'ar' ? a.nameAr : a.nameEn} ({formatKwd(a.feeKwd, language)})
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {purposeChoice === 'store_product' && (
                <div>
                  <label htmlFor="rec-store-select" className="block text-xs font-medium mb-1">
                    {t.billing.purposeStore}
                  </label>
                  <select
                    id="rec-store-select"
                    value={selectedInventoryId}
                    onChange={(e) => {
                      setSelectedInventoryId(e.target.value);
                      receiptIdemKeyRef.current = freshReceiptKey();
                    }}
                    className="desk-field w-full desk-panel"
                  >
                    {inventory
                      .filter((i) => i.isActive !== false)
                      .map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {language === 'ar' ? inv.nameAr : inv.nameEn}
                          {inv.sellingPriceKwd > 0
                            ? ` (${formatKwd(inv.sellingPriceKwd, language)})`
                            : ''}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {purposeChoice === 'other_service' && (
                <div>
                  <label htmlFor="rec-other-amount" className="block text-xs font-medium mb-1">
                    {t.billing.manualAmountKwd}
                  </label>
                  <input
                    id="rec-other-amount"
                    data-testid="billing-other-amount"
                    type="number"
                    step="0.001"
                    min="0"
                    value={otherAmountKwd}
                    onChange={(e) => {
                      setOtherAmountKwd(e.target.value);
                      receiptIdemKeyRef.current = freshReceiptKey();
                    }}
                    className="desk-field w-full desk-panel font-mono"
                  />
                </div>
              )}
            </div>

            {purposeChoice === 'other_service' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="rec-other-desc-en" className="block text-xs font-medium mb-1">
                    {t.billing.serviceDescriptionEn}
                  </label>
                  <input
                    id="rec-other-desc-en"
                    data-testid="billing-other-desc-en"
                    type="text"
                    value={otherDescEn}
                    onChange={(e) => setOtherDescEn(e.target.value)}
                    placeholder="e.g. Towel & Day Locker Fee"
                    className="desk-field w-full desk-panel"
                  />
                </div>
                <div>
                  <label htmlFor="rec-other-desc-ar" className="block text-xs font-medium mb-1">
                    {t.billing.serviceDescriptionAr}
                  </label>
                  <input
                    id="rec-other-desc-ar"
                    type="text"
                    dir="rtl"
                    value={otherDescAr}
                    onChange={(e) => setOtherDescAr(e.target.value)}
                    placeholder="مثال: رسوم منشفة وخزانة يومية"
                    className="desk-field w-full desk-panel"
                  />
                </div>
              </div>
            )}

            {(purposeChoice === 'locker_rental' || Boolean(editingReceipt?.lockerDepositKwd)) && (
              <div className="max-w-xs">
                <label htmlFor="rec-deposit" className="block text-xs font-medium mb-1">
                  {t.billing.lockerDeposit}
                </label>
                <input
                  id="rec-deposit"
                  type="number"
                  step="0.001"
                  min={0}
                  value={lockerDepositKwd}
                  onChange={(e) => setLockerDepositKwd(e.target.value)}
                  className="desk-field w-full desk-panel font-mono"
                />
              </div>
            )}

            {/* Manual Discount + Reason */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-desk-line">
              <div>
                <label htmlFor="rec-discount" className="block text-xs font-medium mb-1">
                  {t.billing.discount}
                </label>
                <input
                  id="rec-discount"
                  data-testid="billing-discount-input"
                  type="number"
                  step="0.001"
                  value={discountKwd}
                  onChange={(e) => {
                    setDiscountKwd(e.target.value);
                    receiptIdemKeyRef.current = freshReceiptKey();
                    setSubmitError(null);
                  }}
                  className="desk-field w-full desk-panel font-mono"
                />
                {!discountValidation.ok && (
                  <p data-testid="billing-discount-error" className="text-[11px] text-red-500 mt-1 font-medium">
                    {discountValidation.errorCode === 'NEGATIVE_DISCOUNT'
                      ? t.billing.negativeDiscountError
                      : discountValidation.errorCode === 'EXCEEDS_GROSS'
                        ? t.billing.exceedsGrossError
                        : `${t.billing.exceedsMaxDiscountError} (${settings.maxDiscountPercent}%)`}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="rec-discount-reason" className="block text-xs font-medium mb-1">
                  {t.billing.discountReason}
                </label>
                <input
                  id="rec-discount-reason"
                  data-testid="billing-discount-reason"
                  type="text"
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                  placeholder={language === 'ar' ? 'سبب الخصم (اختياري)' : 'Optional discount reason'}
                  className="desk-field w-full desk-panel"
                />
              </div>
            </div>
          </div>

          {/* Payment Method & Split Channel Accounting (Module 7 Permitted Methods) */}
          <div
            data-testid="billing-payment-breakdown-panel"
            className="rounded-xl border border-desk-line bg-desk-nav p-4 space-y-3"
          >
            <PaymentMethodSelector
              amountKwd={calc.grandTotalKwd}
              selectedMethodId={selectedPm?.id ?? ''}
              onSelectMethod={(m) => {
                setSelectedPm(m);
                setIsSplit(false);
                if (m.channelBucket !== 'knet') setKnetCardBrand(undefined);
                setSplitBreakdown(getDefaultPaymentBreakdown(m.channelBucket, calc.grandTotalKwd));
              }}
              allowSplit={true}
              isSplit={isSplit}
              onToggleSplit={setIsSplit}
              splitBreakdown={effectiveBreakdown}
              onChangeSplitBreakdown={setSplitBreakdown}
              label={t.billing.paymentMethod}
            />
            {needsKnetBrand && (
              <fieldset className="space-y-2 border-t border-desk-line pt-3">
                <legend className="text-sm font-medium">{ar ? 'نوع بطاقة كي نت' : 'KNET card brand'}</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['mastercard', 'visa'] as const).map((brand) => (
                    <label key={brand} className="desk-choice flex justify-start gap-2">
                      <input
                        type="radio"
                        name="rec-knet-card-brand"
                        value={brand}
                        checked={knetCardBrand === brand}
                        onChange={() => { setKnetCardBrand(brand); setSubmitError(null); }}
                        required
                      />
                      {brand === 'mastercard' ? 'Mastercard' : 'Visa'}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {isSplit && !paymentValidation.valid && (
              <p className="text-[11px] text-red-500 font-medium">
                {t.billing.paymentMismatchError}
              </p>
            )}
          </div>

          {/* Optional Receipt Remarks */}
          <div>
            <label htmlFor="rec-remarks" className="block text-xs font-medium mb-1">
              {t.billing.remarks}
            </label>
            <input
              id="rec-remarks"
              data-testid="billing-remarks-input"
              type="text"
              maxLength={500}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={t.billing.remarksPlaceholder}
              className="desk-field w-full"
            />
          </div>

          {/* Live Summary: Gross / Discount / Final Payable */}
          <div className={`grid grid-cols-2 gap-3 rounded-xl border border-desk-line bg-desk-nav p-4 text-xs ${editingReceipt ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
            <div>
              <div className="text-slate-500">{t.billing.grossAmount}</div>
              <div data-testid="billing-gross-total" className="font-mono font-bold text-sm mt-0.5">
                {formatKwd(roundKwd(calc.subtotalKwd + calc.lockerDepositKwd), language)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">{t.billing.discount}</div>
              <div
                data-testid="billing-discount-total"
                className="font-mono font-bold text-sm text-amber-600 dark:text-amber-400 mt-0.5"
              >
                - {formatKwd(calc.discountKwd, language)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">{t.billing.finalPayable}</div>
              <div
                data-testid="billing-final-payable"
                className="font-mono font-extrabold text-sm text-emerald-600 dark:text-emerald-400 mt-0.5"
              >
                {formatKwd(calc.grandTotalKwd, language)}
              </div>
            </div>
            {editingReceipt && (
              <div>
                <div className="text-slate-500">{t.common.status}</div>
                <div className="mt-1">
                  <StatusText status={editingReceipt.status === 'PAID' ? 'success' : 'danger'}
                    label={editingReceipt.status === 'PAID' ? t.common.paid : t.common.cancelled} />
                </div>
              </div>
            )}
          </div>

          {submitError && (
            <p data-testid="billing-submit-error" className="text-xs text-red-500 font-semibold">
              {submitError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-desk-line">
            <button
              type="button"
              disabled={isSubmittingReceipt}
              onClick={() => setCreateOpen(false)}
              className="desk-control text-sm"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              data-testid="billing-submit-btn"
              disabled={isSubmittingReceipt || !hasPermittedMethod || membershipBlocked ||
                (!editingReceipt && purposeChoice === 'membership_renewal' && !computedMembershipPeriod) ||
                (needsKnetBrand && !knetCardBrand)}
              className="desk-primary text-sm disabled:opacity-50"
            >
              {editingReceipt ? t.common.save : t.billing.createReceipt}
            </button>
          </div>
          </fieldset>}
        </form>
      </ModalDialog>

      {/* Receipt Preview Modal */}
      <ReceiptPreviewModal
        receipt={previewReceipt}
        language={language}
        onClose={() => setPreviewReceipt(null)}
      />

      {/* Cancel Receipt Confirm */}
      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          const saved = await cancelReceipt(cancelTarget.id);
          if (saved) toast.info(`${cancelTarget.receiptNumber} ${t.common.cancelled}`);
          else toast.error(t.billing.operationFailed);
        }}
        title={t.billing.cancelReceipt}
        description={t.common.confirmCancelDesc}
        confirmLabel={t.billing.cancelReceipt}
        cancelLabel={t.common.close}
        tone="warning"
        confirmTestId="confirm-cancel-receipt-btn"
      >
        {cancelTarget && (
          <div className="rounded-xl border border-desk-line bg-desk-nav p-3 text-xs font-mono">
            {cancelTarget.receiptNumber} · {formatKwd(cancelTarget.grandTotalKwd, language)}
          </div>
        )}
      </ConfirmModal>

      {/* Delete Receipt Confirm */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteReceipt(deleteTarget.id);
          toast.success(
            language === 'ar'
              ? `تم حذف الإيصال ${deleteTarget.receiptNumber}`
              : `Deleted receipt ${deleteTarget.receiptNumber}`
          );
        }}
        title={t.billing.deleteReceipt}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        confirmTestId="confirm-delete-receipt-btn"
      >
        {deleteTarget && (
          <div className="rounded-xl border border-desk-line bg-desk-nav p-3 text-xs font-mono">
            {deleteTarget.receiptNumber} · {formatKwd(deleteTarget.grandTotalKwd, language)}
          </div>
        )}
      </ConfirmModal>
    </div>
  );
}
