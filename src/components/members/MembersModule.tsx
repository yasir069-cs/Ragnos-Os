import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Dumbbell,
  Edit3,
  Eye,
  FileSpreadsheet,
  Gift,
  GraduationCap,
  History,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Snowflake,
  Trash2,
  Upload,
  UserCheck,
  Wifi,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { getTranslations } from '../../i18n/translations';
import {
  calculateAgeFromDob,
  calculatePlanPeriod,
  ensureMemberPlanHistory,
  formatKwd,
  formatPlanDurationLabels,
  getDefaultPaymentBreakdown,
  getKuwaitTodayIso,
  inferPaymentMethodFromBreakdown,
  isValidKuwaitPhone,
  isValidRequiredCivilId,
  maskCivilIdWithPermission,
  normalizePaymentBreakdown,
  previewMembershipUpgrade,
  searchMembersByQuery,
  validatePaymentBreakdown,
} from '../../lib/gymCalculations';
import {
  canGrantComplimentaryDays,
  previewComplimentaryDays,
} from '../../lib/modules4to10';
import {
  buildMembersExportPayload,
  parseMemberImportFile,
  triggerFileDownload,
  type MemberExportFormat,
  type MemberImportMode,
  type MemberImportParseResult,
} from '../../lib/memberImportExport';
import { canRoleAccessSection, useRagnosStore } from '../../stores/useRagnosStore';
import type {
  GenderSection,
  Member,
  PaymentBreakdown,
  PaymentMethodConfig,
  Receipt,
  ReceiptFormat,
  ReferralSource,
} from '../../types/ragnos';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { CivilIdInput, KuwaitPhoneInput } from '../shared/KuwaitInputs';
import {
  PaymentMethodSelector,
  usePermittedPaymentMethods,
} from '../shared/PaymentMethodSelector';
import { Avatar, ConfirmModal, EmptyState, ModalDialog, StatusText } from '../shared/UiPrimitives';
import { ReceiptPreviewModal } from '../billing/ReceiptPreviewModal';
import { MemberPrintPreviewModal } from './MemberPrintPreviewModal';

type MemberFilter = 'all' | 'men' | 'active' | 'expired' | 'frozen' | 'cancelled';
type SortField = 'name' | 'endDate' | 'code';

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

const memberFormSchema = z.object({
  fullNameEn: z.string().trim().min(2, 'English name is required'),
  fullNameAr: z.string().trim().min(2, 'Arabic name is required'),
  phone: z.string().refine(isValidKuwaitPhone, 'Enter a valid 8-digit Kuwait phone (+965)'),
  civilId: z.string().refine(isValidRequiredCivilId, 'Valid 12-digit Kuwait Civil ID is mandatory'),
  address: z.string().trim().min(3, 'Address is required'),
  nationality: z.string().trim().min(2, 'Nationality is required'),
  gender: z.enum(['men']),
  emergencyContact: z
    .string()
    .refine(isValidKuwaitPhone, 'Enter a valid 8-digit emergency phone (+965)'),
  referralSource: z.enum([
    'instagram',
    'snapchat',
    'tiktok',
    'google_maps',
    'friend_referral',
    'walk_in',
    'promotion',
    'other',
  ]),
  planId: z.string().min(1),
  startDate: z.string().min(1),
  endDate: z.string().optional(),
});

export function MembersModule() {
  const {
    language,
    auth,
    members,
    plans,
    receipts,
    attendance,
    lockers,
    lockerAssignments,
    personalTraining,
    ptLogs,
    academyPrograms,
    staff,
    settings,
    rolePermissions,
    addMember,
    updateMember,
    cancelMember,
    deleteMember,
    freezeMember,
    unfreezeMember,
    upgradeMemberWithReceipt,
    startMemberBillingFlow,
    transferMember,
    importMembers,
    grantComplimentaryDays,
    syncMemberGateAccess,
  } = useRagnosStore();
  const t = getTranslations(language);
  const kuwaitToday = getKuwaitTodayIso();
  const { defaultMethod, hasPermittedMethod } = usePermittedPaymentMethods();

  const canViewUnmaskedCivilId = Boolean(rolePermissions[auth.role]?.canViewUnmaskedCivilId);
  const canViewBilling = canRoleAccessSection(auth.role, 'billing', rolePermissions);
  // Module 7: STRICTLY Admin only (Owner/master_key, Manager, Reception, Trainer MUST NOT have access)
  const canGrantExtraDays = canGrantComplimentaryDays(auth.role);

  const [filter, setFilter] = useState<MemberFilter>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('code');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 6;

  // Modals & Drawers
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [profileMember, setProfileMember] = useState<Member | null>(null);
  const [printDossierMember, setPrintDossierMember] = useState<Member | null>(null);
  const [transferTarget, setTransferTarget] = useState<Member | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Member | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Member | null>(null);

  // Module 7 — Admin-Only Complimentary Days Modal State
  const [compTarget, setCompTarget] = useState<Member | null>(null);
  const [compDays, setCompDays] = useState('5');
  const [compReason, setCompReason] = useState('');
  const [compError, setCompError] = useState<string | null>(null);
  const [submittingComp, setSubmittingComp] = useState(false);
  const compIdemKeyRef = useRef('');

  // Module 10 — Gate Sync loading state
  const [syncingGateMemberId, setSyncingGateMemberId] = useState<string | null>(null);

  // Upgrade Plan Modal State (Module 2 + Module 7 permitted payment methods)
  const [upgradeTarget, setUpgradeTarget] = useState<Member | null>(null);
  const [upgradePlanId, setUpgradePlanId] = useState('');
  const [upgradeProposedStart, setUpgradeProposedStart] = useState(kuwaitToday);
  const [upgradeDiscountKwd, setUpgradeDiscountKwd] = useState('0');
  const [upgradeDiscountReason, setUpgradeDiscountReason] = useState('');
  const [upgradeRemarks, setUpgradeRemarks] = useState('');
  const [upgradeSelectedPm, setUpgradeSelectedPm] = useState<PaymentMethodConfig | null>(defaultMethod);
  const [upgradeIsSplit, setUpgradeIsSplit] = useState(false);
  const [upgradeSplitBreakdown, setUpgradeSplitBreakdown] = useState<PaymentBreakdown>({
    cashKwd: 0,
    knetKwd: 0,
    cardKwd: 0,
    bankTransferKwd: 0,
  });
  const [upgradeFormat, setUpgradeFormat] = useState<ReceiptFormat>(settings.defaultReceiptFormat);
  const [upgradeError, setUpgradeError] = useState<string | null>(null);
  const [isSubmittingUpgrade, setIsSubmittingUpgrade] = useState(false);
  const [upgradedReceipt, setUpgradedReceipt] = useState<Receipt | null>(null);
  const upgradeIdemKeyRef = useRef('');

  // Import & Export Backup Modals
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportScope, setExportScope] = useState<'all' | 'filtered'>('all');
  const [importFileName, setImportFileName] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const [importMode, setImportMode] = useState<MemberImportMode>('skip_duplicates');
  const [importResult, setImportResult] = useState<MemberImportParseResult | null>(null);

  // Form state
  const [fullNameEn, setFullNameEn] = useState('');
  const [fullNameAr, setFullNameAr] = useState('');
  const [phone, setPhone] = useState('');
  const [civilId, setCivilId] = useState('');
  const [civilIdPhotoUrl, setCivilIdPhotoUrl] = useState('');
  const [dob, setDob] = useState('');
  const [occupation, setOccupation] = useState('');
  const [address, setAddress] = useState('Salmiya, Block 4');
  const [nationality, setNationality] = useState('Kuwaiti');
  const [gender, setGender] = useState<GenderSection>('men');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [referralSource, setReferralSource] = useState<ReferralSource>('instagram');
  const [referralDetails, setReferralDetails] = useState('');
  const [planId, setPlanId] = useState(plans[0]?.id ?? 'plan-spec-1m-1w');
  const [startDate, setStartDate] = useState(kuwaitToday);
  const [endDate, setEndDate] = useState(() =>
    plans[0] ? calculatePlanPeriod(kuwaitToday, plans[0]).endDate : kuwaitToday
  );
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Transfer state
  const [transferNameEn, setTransferNameEn] = useState('');
  const [transferNameAr, setTransferNameAr] = useState('');
  const [transferPhone, setTransferPhone] = useState('');

  const isTrainer = auth.role === 'trainer';
  const canModifyMembers = auth.role !== 'trainer';

  const openAddModal = () => {
    const todayNow = getKuwaitTodayIso();
    const defaultPlan = plans.find((p) => p.isActive) || plans[0];
    setEditingMember(null);
    setFullNameEn('');
    setFullNameAr('');
    setPhone('');
    setCivilId('');
    setCivilIdPhotoUrl('');
    setDob('');
    setOccupation('');
    setAddress('Salmiya, Block 4');
    setNationality('Kuwaiti');
    setGender('men');
    setEmergencyContact('');
    setPhotoUrl('');
    setReferralSource('instagram');
    setReferralDetails('');
    setPlanId(defaultPlan?.id ?? '');
    setStartDate(todayNow);
    setEndDate(defaultPlan ? calculatePlanPeriod(todayNow, defaultPlan).endDate : todayNow);
    setFormErrors({});
    setFormModalOpen(true);
  };

  const openEditModal = (m: Member) => {
    const todayNow = getKuwaitTodayIso();
    setEditingMember(m);
    setFullNameEn(m.fullNameEn);
    setFullNameAr(m.fullNameAr);
    setPhone(m.phone);
    setCivilId(m.civilId ?? '');
    setCivilIdPhotoUrl(m.civilIdPhotoUrl ?? '');
    setDob(m.dob ?? '');
    setOccupation(m.occupation ?? '');
    setAddress(m.address);
    setNationality(m.nationality);
    setGender(m.gender);
    setEmergencyContact(m.emergencyContact);
    setPhotoUrl(m.photoUrl ?? '');
    setReferralSource(m.referralSource ?? 'walk_in');
    setReferralDetails(m.referralDetails ?? '');
    setPlanId(m.planId);
    setStartDate(m.startDate || todayNow);
    setEndDate(m.endDate);
    setFormErrors({});
    setFormModalOpen(true);
  };

  const handlePlanChange = (nextPlanId: string) => {
    setPlanId(nextPlanId);
    const chosen = plans.find((p) => p.id === nextPlanId);
    if (chosen && startDate) {
      setEndDate(calculatePlanPeriod(startDate, chosen).endDate);
    }
  };

  const freshUpgradeKey = (mId: string) =>
    `upg-${mId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const openUpgradeModal = (m: Member) => {
    const activePlans = plans.filter((p) => p.isActive);
    const currentPlan = plans.find((p) => p.id === m.planId);
    const higher = activePlans
      .filter((p) => p.id !== m.planId && (!currentPlan || p.priceKwd >= currentPlan.priceKwd))
      .sort((a, b) => a.priceKwd - b.priceKwd)[0];
    const fallback = activePlans.find((p) => p.id !== m.planId) || activePlans[0] || plans[0];
    const chosen = higher || fallback;
    const todayNow = getKuwaitTodayIso();
    setUpgradeTarget(m);
    setUpgradePlanId(chosen?.id ?? m.planId);
    setUpgradeProposedStart(todayNow);
    setUpgradeDiscountKwd('0');
    setUpgradeDiscountReason('');
    setUpgradeRemarks('');
    setUpgradeSelectedPm(defaultMethod);
    setUpgradeIsSplit(false);
    setUpgradeSplitBreakdown(
      getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', chosen?.priceKwd ?? 0)
    );
    setUpgradeFormat(settings.defaultReceiptFormat);
    setUpgradeError(null);
    setIsSubmittingUpgrade(false);
    upgradeIdemKeyRef.current = freshUpgradeKey(m.id);
  };

  const openComplimentaryModal = (m: Member) => {
    setCompTarget(m);
    setCompDays('5');
    setCompReason('');
    setCompError(null);
    setSubmittingComp(false);
    compIdemKeyRef.current = `comp-${m.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  };

  const liveCompTarget = compTarget
    ? members.find((m) => m.id === compTarget.id) || compTarget
    : null;

  const compPreview = useMemo(() => {
    if (!liveCompTarget) return null;
    return previewComplimentaryDays({
      actorRole: auth.role,
      member: liveCompTarget,
      days: Number(compDays),
      reason: compReason,
    });
  }, [auth.role, liveCompTarget, compDays, compReason]);

  const handleConfirmComplimentaryDays = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveCompTarget || submittingComp) return;
    if (!canGrantExtraDays) {
      setCompError(
        language === 'ar'
          ? 'صلاحية منح الأيام المجانية مقتصرة على المدير العام فقط'
          : 'Only Admin users are permitted to grant complimentary days.'
      );
      return;
    }
    const parsedDays = Number(compDays);
    if (!Number.isInteger(parsedDays) || parsedDays <= 0) {
      setCompError(
        language === 'ar' ? 'أدخل عدداً صحيحاً موجباً من الأيام' : 'Enter a positive whole number of days.'
      );
      return;
    }
    if (compReason.trim().length < 3) {
      setCompError(
        language === 'ar' ? 'سبب المنح مطلوب (٣ أحرف على الأقل)' : 'A reason is required (minimum 3 characters).'
      );
      return;
    }
    setCompError(null);
    setSubmittingComp(true);
    try {
      const res = await grantComplimentaryDays({
        memberId: liveCompTarget.id,
        extraDays: parsedDays,
        reason: compReason.trim(),
        idempotencyKey: compIdemKeyRef.current || `comp-${liveCompTarget.id}-${Date.now()}`,
      });
      if (!res.ok) {
        setCompError(res.message || res.error || 'Failed to grant complimentary days');
        toast.error(res.message || res.error || 'Failed to grant complimentary days');
        return;
      }
      toast.success(
        language === 'ar'
          ? `تمت إضافة ${parsedDays} يوم مجاني · الانتهاء الجديد: ${res.newEndDate} (الأثر المالي: 0.000 د.ك)`
          : `Granted +${parsedDays} complimentary days · New expiry: ${res.newEndDate} (Revenue impact: KD 0.000)`
      );
      setCompTarget(null);
    } finally {
      setSubmittingComp(false);
    }
  };

  const handleSyncGateAccess = async (memberIdToSync: string) => {
    if (syncingGateMemberId) return;
    setSyncingGateMemberId(memberIdToSync);
    try {
      const res = await syncMemberGateAccess(memberIdToSync);
      if (res.status === 'synced') {
        toast.success(res.message);
      } else if (res.status === 'pending') {
        toast.info(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setSyncingGateMemberId(null);
    }
  };

  const liveUpgradeTarget = upgradeTarget
    ? members.find((m) => m.id === upgradeTarget.id) || upgradeTarget
    : null;

  const upgradePreview = useMemo(() => {
    if (!liveUpgradeTarget) return null;
    const newPlan = plans.find((p) => p.id === upgradePlanId) || plans[0];
    if (!newPlan) return null;
    const currentPlan = plans.find((p) => p.id === liveUpgradeTarget.planId);
    return previewMembershipUpgrade({
      member: liveUpgradeTarget,
      currentPlan,
      newPlan,
      todayIso: getKuwaitTodayIso(),
      proposedStartDate: upgradeProposedStart,
      discountKwd: Number(upgradeDiscountKwd) || 0,
      taxRatePercent: settings.taxRatePercent,
      maxDiscountPercent: settings.maxDiscountPercent,
    });
  }, [
    liveUpgradeTarget,
    plans,
    upgradePlanId,
    upgradeProposedStart,
    upgradeDiscountKwd,
    settings.taxRatePercent,
    settings.maxDiscountPercent,
  ]);

  const effectiveUpgradeBreakdown: PaymentBreakdown = useMemo(() => {
    if (!upgradePreview) {
      return { cashKwd: 0, knetKwd: 0, cardKwd: 0, bankTransferKwd: 0 };
    }
    if (upgradeIsSplit) {
      return normalizePaymentBreakdown(upgradeSplitBreakdown);
    }
    const channel = upgradeSelectedPm?.channelBucket ?? defaultMethod?.channelBucket ?? 'knet';
    return getDefaultPaymentBreakdown(channel, upgradePreview.finalPayableKwd);
  }, [upgradeIsSplit, upgradeSplitBreakdown, upgradeSelectedPm, defaultMethod, upgradePreview]);

  const upgradePaymentValidation = useMemo(() => {
    const total = upgradePreview?.finalPayableKwd ?? 0;
    return validatePaymentBreakdown(total, effectiveUpgradeBreakdown);
  }, [upgradePreview, effectiveUpgradeBreakdown]);

  const handleConfirmUpgrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveUpgradeTarget || !upgradePreview || isSubmittingUpgrade) return;
    if (!upgradePreview.allowed) {
      setUpgradeError(
        upgradePreview.blockReason === 'MEMBER_FROZEN'
          ? t.members.frozenUpgradeBlocked
          : t.members.cancelledUpgradeBlocked
      );
      return;
    }
    if (!hasPermittedMethod) {
      setUpgradeError(
        language === 'ar'
          ? 'لا توجد وسيلة دفع مفعّلة لحسابك'
          : 'No payment methods are enabled for your account.'
      );
      return;
    }
    const rawDiscount = Number(upgradeDiscountKwd);
    if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
      setUpgradeError(t.billing.negativeDiscountError);
      return;
    }
    if (!upgradePreview.discountValidation.ok) {
      const code = upgradePreview.discountValidation.errorCode;
      setUpgradeError(
        code === 'NEGATIVE_DISCOUNT'
          ? t.billing.negativeDiscountError
          : code === 'EXCEEDS_GROSS'
            ? t.billing.exceedsGrossError
            : `${t.billing.exceedsMaxDiscountError} (${settings.maxDiscountPercent}%)`
      );
      return;
    }
    if (!upgradePaymentValidation.valid) {
      setUpgradeError(t.billing.paymentMismatchError);
      return;
    }

    setUpgradeError(null);
    setIsSubmittingUpgrade(true);
    try {
      const chosenPm = upgradeSelectedPm ?? defaultMethod;
      const finalMethod = upgradeIsSplit
        ? inferPaymentMethodFromBreakdown(effectiveUpgradeBreakdown)
        : (chosenPm?.channelBucket ?? 'knet');
      const res = await upgradeMemberWithReceipt({
        memberId: liveUpgradeTarget.id,
        newPlanId: upgradePreview.newPlanId,
        proposedStartDate:
          upgradePreview.mode === 'expired_restart' ? upgradeProposedStart : undefined,
        discountKwd: upgradePreview.discountValidation.cleanDiscountKwd,
        discountReason: upgradeDiscountReason.trim() || undefined,
        remarks: upgradeRemarks.trim() || undefined,
        paymentMethod: finalMethod,
        paymentMethodId: upgradeIsSplit ? undefined : chosenPm?.id,
        paymentMethodLabelEn: upgradeIsSplit ? undefined : chosenPm?.nameEn,
        paymentMethodLabelAr: upgradeIsSplit ? undefined : chosenPm?.nameAr,
        paymentBreakdown: effectiveUpgradeBreakdown,
        format: upgradeFormat,
        idempotencyKey: upgradeIdemKeyRef.current || freshUpgradeKey(liveUpgradeTarget.id),
      });
      if (!res.ok) {
        setUpgradeError(res.message || res.error || 'Upgrade failed');
        toast.error(res.message || res.error || 'Upgrade failed');
        return;
      }
      toast.success(
        `${t.members.upgradeSuccess} (${res.receipt?.receiptNumber ?? ''} · ${upgradePreview.profileStartDate} → ${upgradePreview.profileEndDate})`
      );
      setUpgradeTarget(null);
      if (res.receipt) {
        setUpgradedReceipt(res.receipt);
      }
    } finally {
      setIsSubmittingUpgrade(false);
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleCivilIdPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCivilIdPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveMember = (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveStartDate = editingMember ? editingMember.startDate : getKuwaitTodayIso();
    const parsed = memberFormSchema.safeParse({
      fullNameEn,
      fullNameAr,
      phone,
      civilId,
      address,
      nationality,
      gender,
      emergencyContact,
      referralSource,
      planId,
      startDate: effectiveStartDate,
      endDate,
    });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        errs[key] = issue.message;
      }
      setFormErrors(errs);
      return;
    }

    const chosenPlan = plans.find((p) => p.id === planId) ?? plans[0];
    const resolvedEndDate = editingMember
      ? (endDate || editingMember.endDate)
      : (chosenPlan ? calculatePlanPeriod(effectiveStartDate, chosenPlan).endDate : effectiveStartDate);

    if (editingMember) {
      updateMember(editingMember.id, {
        ...parsed.data,
        endDate: resolvedEndDate,
        referralDetails: referralDetails.trim() || undefined,
        dob: dob.trim() || undefined,
        occupation: occupation.trim() || undefined,
        civilIdPhotoUrl: civilIdPhotoUrl || undefined,
        photoUrl: photoUrl || undefined,
      });
      toast.success(
        language === 'ar' ? 'تم تحديث بيانات العضو' : `Updated ${parsed.data.fullNameEn}`
      );
    } else {
      addMember({
        ...parsed.data,
        endDate: resolvedEndDate,
        referralDetails: referralDetails.trim() || undefined,
        dob: dob.trim() || undefined,
        occupation: occupation.trim() || undefined,
        civilIdPhotoUrl: civilIdPhotoUrl || undefined,
        photoUrl: photoUrl || undefined,
      });
      toast.success(
        language === 'ar' ? 'تم تسجيل العضو الجديد' : `Added member ${parsed.data.fullNameEn}`
      );
    }
    setFormModalOpen(false);
  };

  const filteredMembers = useMemo(() => {
    const queryMatched = search.trim() ? searchMembersByQuery(members, search) : members;
    const list = queryMatched.filter((m) => {
      if (filter === 'men' && m.gender !== 'men') return false;
      if (filter === 'active' && m.status !== 'active') return false;
      if (filter === 'expired' && m.status !== 'expired') return false;
      if (filter === 'frozen' && m.status !== 'frozen') return false;
      if (filter === 'cancelled' && m.status !== 'cancelled') return false;
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') {
        cmp = a.fullNameEn.localeCompare(b.fullNameEn);
      } else if (sortBy === 'endDate') {
        cmp = a.endDate.localeCompare(b.endDate);
      } else {
        const numA = Number(a.memberCode);
        const numB = Number(b.memberCode);
        cmp =
          Number.isFinite(numA) && Number.isFinite(numB)
            ? numA - numB
            : a.memberCode.localeCompare(b.memberCode);
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [members, filter, search, sortBy, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filteredMembers.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortAsc((v) => !v);
    } else {
      setSortBy(field);
      setSortAsc(true);
    }
  };

  const filterOptions: Array<{ id: MemberFilter; label: string }> = [
    { id: 'all', label: t.common.all },
    { id: 'men', label: t.common.men },
    { id: 'active', label: t.common.active },
    { id: 'expired', label: t.common.expired },
    { id: 'frozen', label: t.common.frozen },
    { id: 'cancelled', label: t.common.cancelled },
  ];

  const liveProfileMember = profileMember
    ? members.find((m) => m.id === profileMember.id) || profileMember
    : null;

  const handleImportFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setImportLoading(true);
    setImportFileName(file.name);
    try {
      const parsed = await parseMemberImportFile(file, {
        existingMembers: members,
        plans,
        todayIso: getKuwaitTodayIso(),
      });
      setImportResult(parsed);
      if (parsed.rows.length === 0) {
        toast.warning(t.members.noRowsFound);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to read file');
      setImportResult(null);
    } finally {
      setImportLoading(false);
    }
  };

  const handleConfirmImport = () => {
    if (!importResult || importResult.rows.length === 0) return;
    const summary = importMembers(
      importResult.rows.map((r) => r.member),
      importMode
    );
    toast.success(
      language === 'ar'
        ? `تم الاستيراد: ${summary.added} جديد · ${summary.updated} محدث · ${summary.skipped} متجاهل`
        : `Imported ${summary.added} new · Updated ${summary.updated} · Skipped ${summary.skipped}`
    );
    setImportModalOpen(false);
    setImportResult(null);
    setImportFileName('');
  };

  const handleExportFormat = (fmt: MemberExportFormat) => {
    const sourceList = exportScope === 'filtered' ? filteredMembers : members;
    if (sourceList.length === 0) {
      toast.warning(t.common.emptyTitle);
      return;
    }
    const payload = buildMembersExportPayload(sourceList, plans, fmt);
    triggerFileDownload(payload);
    toast.success(
      language === 'ar'
        ? `تم تصدير ${sourceList.length} عضو بصيغة ${fmt.toUpperCase()}`
        : `Exported ${sourceList.length} member(s) as ${payload.filename}`
    );
    setExportModalOpen(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t.members.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {!canViewUnmaskedCivilId
              ? t.members.civilIdMaskedNote
              : `${filteredMembers.length} ${t.nav.members}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isTrainer && (
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              data-testid="export-members-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11161F] hover:border-[#00D9F5] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-[#00AEEF]" />
              <span>{t.members.exportMembers}</span>
            </button>
          )}
          {canModifyMembers && (
            <>
              <button
                type="button"
                onClick={() => {
                  setImportResult(null);
                  setImportFileName('');
                  setImportMode('skip_duplicates');
                  setImportModalOpen(true);
                }}
                data-testid="import-members-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11161F] hover:border-[#00D9F5] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5 text-[#FF6B2C]" />
                <span>{t.members.importMembers}</span>
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>{t.members.addMember}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090D14]">
          {filterOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setFilter(opt.id);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === opt.id
                  ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={t.common.search}
            aria-label={t.common.search}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] ps-9 pe-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
          />
        </div>
      </div>

      {/* Members Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
        {paginated.length === 0 ? (
          <EmptyState
            title={t.common.emptyTitle}
            description={t.common.emptyDesc}
            action={
              canModifyMembers ? (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="px-4 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
                >
                  {t.members.addMember}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0E1116]">
                  <th className="py-3 px-4 text-start">
                    <button
                      type="button"
                      onClick={() => toggleSort('code')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      <span>{t.members.memberCode}</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-start">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      <span>{language === 'ar' ? t.members.fullNameAr : t.members.fullNameEn}</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-start">{t.members.phone}</th>
                  <th className="py-3 px-4 text-start">{t.members.civilId}</th>
                  <th className="py-3 px-4 text-start">{t.members.plan}</th>
                  <th className="py-3 px-4 text-start">
                    <button
                      type="button"
                      onClick={() => toggleSort('endDate')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      <span>{t.members.endDate}</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-start">{t.common.status}</th>
                  <th className="py-3 px-4 text-end">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
                {paginated.map((m) => {
                  const plan = plans.find((p) => p.id === m.planId);
                  return (
                    <tr
                      key={m.id}
                      className="hover:bg-slate-50 dark:hover:bg-[#161D29]/70 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums font-medium text-[#00AEEF]">
                        {m.memberCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar
                            src={m.photoUrl}
                            name={language === 'ar' ? m.fullNameAr : m.fullNameEn}
                            size="sm"
                          />
                          <div>
                            <div className="font-medium text-slate-900 dark:text-white">
                              {language === 'ar' ? m.fullNameAr : m.fullNameEn}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {t.common[m.gender]} ·{' '}
                              {language === 'ar'
                                ? ({ Kuwaiti: 'كويتي', Egyptian: 'مصري', Saudi: 'سعودي', Lebanese: 'لبناني', Jordanian: 'أردني', Indian: 'هندي' }[
                                    m.nationality
                                  ] ?? m.nationality)
                                : m.nationality}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap" dir="ltr">
                        {m.phone}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {maskCivilIdWithPermission(m.civilId, auth.role, canViewUnmaskedCivilId)}
                      </td>
                      <td className="py-3 px-4">
                        {plan ? (language === 'ar' ? plan.nameAr : plan.nameEn) : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        {m.endDate}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText
                          status={
                            m.status === 'active'
                              ? 'success'
                              : m.status === 'frozen'
                                ? 'warning'
                                : m.status === 'cancelled'
                                  ? 'neutral'
                                  : 'danger'
                          }
                          label={t.common[m.status]}
                        />
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setProfileMember(m)}
                            aria-label={`${t.members.viewProfile} ${m.fullNameEn}`}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[11px] font-medium inline-flex items-center gap-1"
                          >
                            <Eye className="h-3 w-3" />
                            <span>{t.members.viewProfile}</span>
                          </button>
                          {!isTrainer && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(m)}
                                title={t.common.edit}
                                aria-label={`${t.common.edit} ${m.fullNameEn}`}
                                data-testid={`edit-member-${m.memberCode}`}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-slate-600 dark:text-slate-300"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              {m.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  onClick={() => setCancelTarget(m)}
                                  title={t.members.cancelMembership}
                                  aria-label={`${t.members.cancelMembership} ${m.fullNameEn}`}
                                  data-testid={`cancel-member-${m.memberCode}`}
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-amber-600 dark:text-amber-400"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(m)}
                                title={t.members.deleteMember}
                                aria-label={`${t.members.deleteMember} ${m.fullNameEn}`}
                                data-testid={`delete-member-${m.memberCode}`}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-500 text-red-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            {t.common.page} {safePage} {t.common.of} {totalPages} ({filteredMembers.length})
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-[#00D9F5]"
            >
              <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
              <span>{t.common.previous}</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-[#00D9F5]"
            >
              <span>{t.common.next}</span>
              <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </button>
          </div>
        </div>
      </div>

      {/* Add / Edit Member Modal */}
      <ModalDialog
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        title={editingMember ? t.members.editMember : t.members.addMember}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveMember} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="m-name-en" className="block text-xs font-medium mb-1">
                {t.members.fullNameEn}
              </label>
              <input
                id="m-name-en"
                type="text"
                value={fullNameEn}
                onChange={(e) => setFullNameEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              />
              {formErrors.fullNameEn && (
                <p className="text-[11px] text-red-500 mt-1">{formErrors.fullNameEn}</p>
              )}
            </div>

            <div>
              <label htmlFor="m-name-ar" className="block text-xs font-medium mb-1">
                {t.members.fullNameAr}
              </label>
              <input
                id="m-name-ar"
                type="text"
                dir="rtl"
                value={fullNameAr}
                onChange={(e) => setFullNameAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              />
              <ArabicSuggestHelper
                englishValue={fullNameEn}
                arabicValue={fullNameAr}
                onApply={setFullNameAr}
              />
              {formErrors.fullNameAr && (
                <p className="text-[11px] text-red-500 mt-1">{formErrors.fullNameAr}</p>
              )}
            </div>

            <div>
              <label htmlFor="m-phone" className="block text-xs font-medium mb-1">
                {t.members.phone}
              </label>
              <KuwaitPhoneInput id="m-phone" value={phone} onChange={setPhone} />
              {formErrors.phone && (
                <p className="text-[11px] text-red-500 mt-1">{formErrors.phone}</p>
              )}
            </div>

            <div>
              <label htmlFor="m-civil-id" className="block text-xs font-medium mb-1">
                {t.members.civilId} <span className="text-red-500">*</span>
              </label>
              <CivilIdInput
                id="m-civil-id"
                value={civilId}
                onChange={setCivilId}
                required
                isInvalid={Boolean(formErrors.civilId)}
              />
              {formErrors.civilId && (
                <p className="text-[11px] text-red-500 mt-1">{formErrors.civilId}</p>
              )}
            </div>

            <div>
              <label htmlFor="m-gender" className="block text-xs font-medium mb-1">
                {t.members.gender}
              </label>
              <select
                id="m-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderSection)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              >
                <option value="men">{t.common.men}</option>
              </select>
            </div>

            <div>
              <label htmlFor="m-nationality" className="block text-xs font-medium mb-1">
                {t.members.nationality}
              </label>
              <input
                id="m-nationality"
                type="text"
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              />
            </div>

            <div>
              <label htmlFor="m-address" className="block text-xs font-medium mb-1">
                {t.members.address}
              </label>
              <input
                id="m-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              />
              {formErrors.address && (
                <p className="text-[11px] text-red-500 mt-1">{formErrors.address}</p>
              )}
            </div>

            <div>
              <label htmlFor="m-emergency" className="block text-xs font-medium mb-1">
                {t.members.emergencyContact}
              </label>
              <KuwaitPhoneInput
                id="m-emergency"
                value={emergencyContact}
                onChange={setEmergencyContact}
                placeholder="99001122"
              />
              {formErrors.emergencyContact && (
                <p className="text-[11px] text-red-500 mt-1">{formErrors.emergencyContact}</p>
              )}
            </div>

            <div>
              <label htmlFor="m-plan" className="block text-xs font-medium mb-1">
                {t.members.plan}
              </label>
              <select
                id="m-plan"
                value={planId}
                onChange={(e) => handlePlanChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {language === 'ar' ? p.nameAr : p.nameEn} — {formatKwd(p.priceKwd, language)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="m-dob" className="block text-xs font-medium mb-1">
                {t.members.dob}
              </label>
              <input
                id="m-dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              />
            </div>

            <div>
              <label htmlFor="m-occupation" className="block text-xs font-medium mb-1">
                {t.members.occupation}
              </label>
              <input
                id="m-occupation"
                type="text"
                placeholder={language === 'ar' ? 'مثال: مهندس بترول' : 'e.g. Petroleum Engineer'}
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              />
            </div>

            <div>
              <label htmlFor="m-photo" className="block text-xs font-medium mb-1">
                {t.members.photoUrl}
              </label>
              <input
                id="m-photo"
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                className="w-full text-xs text-slate-500 file:me-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200"
              />
            </div>

            <div>
              <label htmlFor="m-civil-photo" className="block text-xs font-medium mb-1">
                {t.members.civilIdPhoto}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="m-civil-photo"
                  type="file"
                  accept="image/*"
                  onChange={handleCivilIdPhotoUpload}
                  className="w-full text-xs text-slate-500 file:me-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200"
                />
                {civilIdPhotoUrl && (
                  <img
                    src={civilIdPhotoUrl}
                    alt="Civil ID Preview"
                    className="h-9 w-14 rounded object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                  />
                )}
              </div>
            </div>

            {editingMember && (
              <div>
                <label htmlFor="m-end" className="block text-xs font-medium mb-1">
                  {t.members.endDate}
                </label>
                <input
                  id="m-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
                />
              </div>
            )}
          </div>

          {/* Acquisition & Referral Container: Where did you hear about the gym? */}
          <div
            data-testid="member-referral-container"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090D14]/70 p-3.5 space-y-3"
          >
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#00AEEF]">
                {t.members.referralTitle}
              </div>
              <div className="text-xs font-semibold mt-0.5 text-slate-900 dark:text-slate-100">
                {t.members.referralQuestion} <span className="text-red-500">*</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {REFERRAL_SOURCES.map((src) => {
                const selected = referralSource === src;
                return (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setReferralSource(src)}
                    data-testid={`referral-option-${src}`}
                    className={`px-2.5 py-2 rounded-lg border text-[11px] font-medium text-start transition-colors ${
                      selected
                        ? 'border-[#00D9F5] bg-[#00D9F5]/15 text-[#0077B6] dark:text-[#00D9F5] font-semibold'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11161F] text-slate-600 dark:text-slate-300 hover:border-[#00D9F5]/50'
                    }`}
                  >
                    {t.members.referralOptions[src]}
                  </button>
                );
              })}
            </div>

            <div>
              <label htmlFor="m-referral-details" className="block text-[11px] font-medium mb-1">
                {t.members.referralDetails}
              </label>
              <input
                id="m-referral-details"
                type="text"
                value={referralDetails}
                onChange={(e) => setReferralDetails(e.target.value)}
                placeholder={t.members.referralDetailsPlaceholder}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setFormModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Complete 360° Member Profile Modal */}
      <ModalDialog
        open={Boolean(liveProfileMember)}
        onClose={() => setProfileMember(null)}
        title={
          liveProfileMember
            ? `${language === 'ar' ? liveProfileMember.fullNameAr : liveProfileMember.fullNameEn} · ${liveProfileMember.memberCode}`
            : ''
        }
        maxWidth="max-w-3xl"
      >
        {liveProfileMember && (() => {
          const memberPlan = plans.find((p) => p.id === liveProfileMember.planId);
          const memberCoach = liveProfileMember.assignedTrainerId
            ? staff.find((s) => s.id === liveProfileMember.assignedTrainerId)
            : undefined;
          const memberLockers = lockers.filter(
            (l) => l.assignedMemberId === liveProfileMember.id
          );
          const memberPtPackages = personalTraining.filter(
            (p) => p.memberId === liveProfileMember.id
          );
          const memberPtLogs = ptLogs.filter((l) => l.memberId === liveProfileMember.id);
          const memberAcademy = academyPrograms.filter((a) =>
            a.enrolledMemberIds.includes(liveProfileMember.id)
          );
          const memberReceipts = receipts.filter((r) => r.memberId === liveProfileMember.id);
          const memberAttendance = attendance.filter((a) => a.memberId === liveProfileMember.id);
          const memberPlanHistory = ensureMemberPlanHistory(
            liveProfileMember,
            plans,
            memberReceipts
          );
          const memberAge = calculateAgeFromDob(liveProfileMember.dob, kuwaitToday);

          return (
            <div className="space-y-5" data-testid="member-360-profile">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <Avatar
                    src={liveProfileMember.photoUrl}
                    name={
                      language === 'ar'
                        ? liveProfileMember.fullNameAr
                        : liveProfileMember.fullNameEn
                    }
                    size="lg"
                  />
                  <div>
                    <div className="text-base font-bold">
                      {language === 'ar'
                        ? liveProfileMember.fullNameAr
                        : liveProfileMember.fullNameEn}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      <span dir="ltr">{liveProfileMember.phone}</span> ·{' '}
                      {t.common[liveProfileMember.gender]} · {liveProfileMember.nationality} ·{' '}
                      {liveProfileMember.address}
                    </div>
                    <div className="mt-1">
                      <StatusText
                        status={
                          liveProfileMember.status === 'active'
                            ? 'success'
                            : liveProfileMember.status === 'frozen'
                              ? 'warning'
                              : liveProfileMember.status === 'cancelled'
                                ? 'neutral'
                                : 'danger'
                        }
                        label={t.common[liveProfileMember.status]}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="open-member-pdf-btn"
                    onClick={() => setPrintDossierMember(liveProfileMember)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#00AEEF]/60 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5] hover:bg-[#00AEEF]/20 text-xs font-semibold"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>{t.printStudio.memberDossierBtn}</span>
                  </button>

                  {canModifyMembers && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(liveProfileMember)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-xs font-medium"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>{t.common.edit}</span>
                      </button>
                    {liveProfileMember.status === 'frozen' ? (
                      <button
                        type="button"
                        onClick={() => {
                          unfreezeMember(liveProfileMember.id);
                          toast.success(t.members.unfreeze);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-xs font-medium"
                      >
                        {t.members.unfreeze}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const res = freezeMember(liveProfileMember.id);
                          if (res.ok) toast.success(res.message);
                          else toast.error(res.message);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-600 dark:text-amber-400 text-xs font-medium"
                      >
                        <Snowflake className="h-3.5 w-3.5" />
                        <span>{t.members.freeze}</span>
                      </button>
                    )}
                    {canViewBilling && (
                      <>
                        <button
                          type="button"
                          data-testid="profile-renew-member-btn"
                          onClick={() => {
                            setProfileMember(null);
                            startMemberBillingFlow({
                              mode: 'renew',
                              memberId: liveProfileMember.id,
                              planId: liveProfileMember.planId,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>{t.members.renew}</span>
                        </button>
                        <button
                          type="button"
                          data-testid="profile-upgrade-member-btn"
                          onClick={() => openUpgradeModal(liveProfileMember)}
                          className="px-3 py-1.5 rounded-lg border border-[#00AEEF]/60 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5] hover:bg-[#00AEEF]/20 text-xs font-semibold"
                        >
                          {t.members.upgrade}
                        </button>
                      </>
                    )}
                    {canGrantExtraDays && (
                      <button
                        type="button"
                        data-testid="grant-extra-days-btn"
                        onClick={() => openComplimentaryModal(liveProfileMember)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-purple-500/40 bg-purple-500/10 text-purple-700 dark:text-purple-300 hover:bg-purple-500/20 text-xs font-semibold"
                      >
                        <Gift className="h-3.5 w-3.5" />
                        <span>{language === 'ar' ? 'منح أيام مجانية' : 'Grant Extra Days'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setTransferNameEn('');
                        setTransferNameAr('');
                        setTransferPhone('');
                        setTransferTarget(liveProfileMember);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
                    >
                      {t.members.transfer}
                    </button>
                    {liveProfileMember.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(liveProfileMember)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-600 dark:text-amber-400 text-xs font-medium"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>{t.members.cancelMembership}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(liveProfileMember)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 text-xs font-medium hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t.members.deleteMember}</span>
                    </button>
                    </>
                  )}
                </div>
              </div>

              {/* Active Plan & Assigned Coach Card */}
              <div className="p-4 rounded-xl bg-[#00AEEF]/[0.06] border border-[#00D9F5]/30 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[#00AEEF] font-bold">
                    {t.members.plan}
                  </div>
                  <div className="text-sm font-bold mt-0.5">
                    {memberPlan
                      ? language === 'ar'
                        ? memberPlan.nameAr
                        : memberPlan.nameEn
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                    {liveProfileMember.startDate} → {liveProfileMember.endDate} ·{' '}
                    {t.members.freeze}: {liveProfileMember.freezeDaysUsed}/
                    {memberPlan?.freezeDaysAllowed ?? 0} {t.common.days}
                  </div>
                </div>
                <div className="text-end space-y-1">
                  {memberPlan && (
                    <div className="font-mono font-bold text-sm text-[#0077B6] dark:text-[#00D9F5] tabular-nums">
                      {formatKwd(memberPlan.priceKwd, language)}
                    </div>
                  )}
                  {memberCoach && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t.members.assignedCoach}:{' '}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {language === 'ar' ? memberCoach.fullNameAr : memberCoach.fullNameEn}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Module 10: Membership Saved & ZKBio CVSecurity Gate Access Sync Panel */}
              {(() => {
                const syncStatus = liveProfileMember.gateSyncStatus ?? 'pending';
                const devStatus = liveProfileMember.gateSyncDeviceDelivery ?? 'unknown';
                const syncHistory = liveProfileMember.gateSyncHistory ?? [];
                const latestSyncMessage =
                  liveProfileMember.gateSyncLastError || syncHistory[0]?.message;
                const isSyncingNow = syncingGateMemberId === liveProfileMember.id;

                const syncBadge =
                  syncStatus === 'synced'
                    ? {
                        cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
                        label: language === 'ar' ? 'متزامن مع ZKBio' : 'Synced to ZKBio',
                        icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                      }
                    : syncStatus === 'failed'
                      ? {
                          cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
                          label: language === 'ar' ? 'فشل التزامن' : 'Failed',
                          icon: <XCircle className="h-3.5 w-3.5" />,
                        }
                      : {
                          cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
                          label: language === 'ar' ? 'بانتظار التزامن' : 'Pending',
                          icon: <Clock className="h-3.5 w-3.5" />,
                        };

                const devLabel =
                  devStatus === 'confirmed'
                    ? language === 'ar'
                      ? 'تم التوصيل للجهاز'
                      : 'Confirmed on Terminal'
                    : devStatus === 'pending_device'
                      ? language === 'ar'
                        ? 'بانتظار التوصيل للجهاز'
                        : 'Pending Device Delivery'
                      : devStatus === 'not_applicable'
                        ? language === 'ar'
                          ? 'غير مطبق'
                          : 'Not Applicable'
                        : language === 'ar'
                          ? 'غير مؤكد / خادم ZKBio غير متصل'
                          : 'Unconfirmed (ZKBio Not Configured)';

                return (
                  <div
                    data-testid="member-gate-sync-panel"
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B0F17] p-4 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-[#00AEEF]" />
                        <span className="font-bold text-slate-900 dark:text-white">
                          {language === 'ar'
                            ? 'حالة الاشتراك وتزامن بوابة الدخول (ZKBio CVSecurity)'
                            : 'Membership Save & ZKBio CVSecurity Gate Access Sync'}
                        </span>
                      </div>
                      {canModifyMembers && (
                        <button
                          type="button"
                          disabled={isSyncingNow}
                          data-testid="sync-gate-access-btn"
                          onClick={() => void handleSyncGateAccess(liveProfileMember.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00AEEF] hover:bg-[#00D9F5] disabled:opacity-60 text-[#090D14] text-xs font-semibold transition-colors"
                        >
                          <Wifi className={`h-3.5 w-3.5 ${isSyncingNow ? 'animate-pulse' : ''}`} />
                          <span>
                            {isSyncingNow
                              ? language === 'ar'
                                ? 'جارٍ التزامن...'
                                : 'Syncing...'
                              : language === 'ar'
                                ? 'تحديث / مزامنة صلاحية البوابة'
                                : 'Update / Sync Gate Access'}
                          </span>
                        </button>
                      )}
                    </div>

                    {/* Two explicit answers: (1) Membership Saved? (2) Access System Received Validity? */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-lg border border-emerald-500/30 bg-white dark:bg-[#11161F] p-3 space-y-1">
                        <div className="text-[10.5px] uppercase tracking-wider text-slate-500 font-semibold">
                          {language === 'ar' ? '١. هل تم حفظ الاشتراك؟' : '1. Was the membership saved?'}
                        </div>
                        <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {language === 'ar' ? 'محفوظ في GymOS' : 'Saved in GymOS'} ·{' '}
                            {t.common[liveProfileMember.status]}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {liveProfileMember.startDate} → {liveProfileMember.endDate} · v
                          {liveProfileMember.gateSyncVersion ?? 1}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-3 space-y-1">
                        <div className="text-[10.5px] uppercase tracking-wider text-slate-500 font-semibold">
                          {language === 'ar'
                            ? '٢. هل استلم نظام الدخول الصلاحية الجديدة؟'
                            : '2. Has ZKBio received the new validity?'}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            data-testid="gate-sync-status-badge"
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-bold ${syncBadge.cls}`}
                          >
                            {syncBadge.icon}
                            <span>{syncBadge.label}</span>
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {language === 'ar' ? 'توصيل الجهاز:' : 'Device:'}{' '}
                            <strong className="text-slate-700 dark:text-slate-200">{devLabel}</strong>
                          </span>
                        </div>
                        {latestSyncMessage && (
                          <div
                            data-testid="gate-sync-message"
                            className="text-[11px] text-slate-600 dark:text-slate-300"
                          >
                            {latestSyncMessage}
                          </div>
                        )}
                        <div className="text-[10.5px] font-mono text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                          {liveProfileMember.gateSyncLastAttemptAt && (
                            <span>
                              {language === 'ar' ? 'آخر محاولة:' : 'Last attempt:'}{' '}
                              {liveProfileMember.gateSyncLastAttemptAt.slice(0, 19).replace('T', ' ')}
                            </span>
                          )}
                          {liveProfileMember.gateSyncLastSuccessAt && (
                            <span>
                              {language === 'ar' ? 'آخر نجاح:' : 'Last success:'}{' '}
                              {liveProfileMember.gateSyncLastSuccessAt.slice(0, 19).replace('T', ' ')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {syncHistory.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                          {language === 'ar' ? 'سجل محاولات تزامن البوابة' : 'Recent Gate Sync History'}
                        </div>
                        <div className="divide-y divide-slate-200 dark:divide-slate-800/80 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F]">
                          {syncHistory.slice(0, 4).map((entry) => (
                            <div
                              key={entry.id}
                              className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-mono text-slate-400">
                                  {entry.timestamp.slice(0, 19).replace('T', ' ')}
                                </span>
                                <span className="font-semibold uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                                  {entry.action}
                                </span>
                                <span className="truncate text-slate-600 dark:text-slate-300">
                                  {entry.message}
                                </span>
                              </div>
                              <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                v{entry.syncVersion} · {entry.status} / {entry.deviceDeliveryStatus}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Personal & Identity Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">{t.members.civilId}</div>
                  <div className="font-mono font-semibold mt-1">
                    {maskCivilIdWithPermission(
                      liveProfileMember.civilId,
                      auth.role,
                      canViewUnmaskedCivilId
                    )}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">{t.members.dob}</div>
                  <div className="font-mono font-semibold mt-1">
                    {liveProfileMember.dob || '—'}
                    {memberAge !== null ? ` (${memberAge} ${t.trainers.yearsOld})` : ''}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">{t.members.occupation}</div>
                  <div className="font-semibold mt-1">{liveProfileMember.occupation || '—'}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">{t.members.nationality}</div>
                  <div className="font-semibold mt-1">{liveProfileMember.nationality}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">{t.members.address}</div>
                  <div className="font-semibold mt-1">{liveProfileMember.address}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">{t.members.emergencyContact}</div>
                  <div className="font-mono font-semibold mt-1" dir="ltr">
                    {liveProfileMember.emergencyContact}
                  </div>
                </div>
                <div className="sm:col-span-2 md:col-span-3 p-3 rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">{t.members.referralQuestion}</div>
                  <div className="font-semibold mt-1">
                    {liveProfileMember.referralSource
                      ? t.members.referralOptions[liveProfileMember.referralSource]
                      : '—'}
                    {liveProfileMember.referralDetails ? ` · ${liveProfileMember.referralDetails}` : ''}
                  </div>
                </div>
              </div>

              {liveProfileMember.civilIdPhotoUrl && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800">
                  <div className="text-xs font-medium text-slate-500 mb-2">
                    {t.members.civilIdPhoto}
                  </div>
                  {canViewUnmaskedCivilId ? (
                    <img
                      src={liveProfileMember.civilIdPhotoUrl}
                      alt="Member Civil ID"
                      className="max-h-40 rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
                    />
                  ) : (
                    <div className="text-xs text-amber-600 dark:text-amber-400">
                      {t.members.civilIdMaskedNote}
                    </div>
                  )}
                </div>
              )}

              {/* Assigned Locker(s) */}
              <div>
                <h3 className="text-xs font-semibold mb-2 flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-[#FF6B2C]" />
                  <span>{t.members.assignedLocker}</span>
                </h3>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {memberLockers.length === 0 ? (
                    <div className="p-3 text-slate-500">{t.members.noLockerAssigned}</div>
                  ) : (
                    memberLockers.map((loc) => {
                      const latestAssign = lockerAssignments.find(
                        (a) => a.lockerId === loc.id && a.memberId === liveProfileMember.id
                      );
                      const linkedLockerReceipt = latestAssign?.receiptId
                        ? receipts.find((r) => r.id === latestAssign.receiptId)
                        : loc.receiptId
                          ? receipts.find((r) => r.id === loc.receiptId)
                          : undefined;
                      return (
                        <div
                          key={loc.id}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[#00AEEF]">
                              #{loc.lockerNumber}
                            </span>
                            <span className="text-slate-500">
                              ({loc.zone || t.common[loc.gender]})
                            </span>
                            {latestAssign && (
                              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                                · {language === 'ar' ? latestAssign.planNameAr : latestAssign.planNameEn}
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-slate-500 tabular-nums">
                            {loc.startDate} → {loc.endDate}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold tabular-nums">
                              {formatKwd(latestAssign?.paidKwd ?? loc.monthlyFeeKwd, language)}
                            </span>
                            {linkedLockerReceipt && (
                              <button
                                type="button"
                                onClick={() => setUpgradedReceipt(linkedLockerReceipt)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[10.5px] font-medium"
                              >
                                <Printer className="h-3 w-3 text-[#00AEEF]" />
                                <span>{linkedLockerReceipt.receiptNumber}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Personal Training (PT) Packages & Sessions */}
              <div>
                <h3 className="text-xs font-semibold mb-2 flex items-center gap-1.5">
                  <Dumbbell className="h-3.5 w-3.5 text-[#00AEEF]" />
                  <span>{t.members.personalTrainingPackages}</span>
                </h3>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {memberPtPackages.length === 0 ? (
                    <div className="p-3 text-slate-500">{t.members.noPtPackages}</div>
                  ) : (
                    memberPtPackages.map((pt) => {
                      const ptTrainer = staff.find((s) => s.id === pt.trainerId);
                      const remaining = Math.max(0, pt.totalSessions - pt.completedSessions);
                      return (
                        <div key={pt.id} className="p-3.5 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold">
                              {language === 'ar' ? pt.packageNameAr : pt.packageNameEn}
                            </span>
                            <StatusText
                              status={pt.status === 'active' ? 'success' : 'neutral'}
                              label={
                                pt.status === 'active'
                                  ? t.common.active
                                  : pt.status === 'cancelled'
                                    ? t.common.cancelled
                                    : t.personalTraining.completed
                              }
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              {t.personalTraining.trainer}:{' '}
                              <strong className="text-slate-700 dark:text-slate-200">
                                {ptTrainer
                                  ? language === 'ar'
                                    ? ptTrainer.fullNameAr
                                    : ptTrainer.fullNameEn
                                  : '—'}
                              </strong>
                            </span>
                            <span className="font-mono tabular-nums">
                              {pt.completedSessions}/{pt.totalSessions} ({t.members.sessionsRemaining}:{' '}
                              {remaining}) · {pt.sessionDurationMins ?? 45}m ·{' '}
                              {formatKwd(pt.priceKwd, language)}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                  {memberPtLogs.length > 0 && (
                    <div className="px-3.5 py-2.5 bg-slate-50/70 dark:bg-[#090D14] space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500">
                        {t.personalTraining.recentSessions}
                      </div>
                      {memberPtLogs.map((log) => (
                        <div
                          key={log.id}
                          className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300"
                        >
                          <span>{log.notes}</span>
                          <span className="font-mono text-slate-400">
                            {log.date} · {log.time}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Academy Enrollments */}
              <div>
                <h3 className="text-xs font-semibold mb-2 flex items-center gap-1.5">
                  <GraduationCap className="h-3.5 w-3.5 text-emerald-500" />
                  <span>{t.members.academyEnrollments}</span>
                </h3>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {memberAcademy.length === 0 ? (
                    <div className="p-3 text-slate-500">{t.members.noAcademyEnrollments}</div>
                  ) : (
                    memberAcademy.map((prog) => {
                      const coach = staff.find((s) => s.id === prog.coachId);
                      return (
                        <div
                          key={prog.id}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <div className="font-semibold">
                              {language === 'ar' ? prog.nameAr : prog.nameEn}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {prog.discipline} ·{' '}
                              {coach
                                ? language === 'ar'
                                  ? coach.fullNameAr
                                  : coach.fullNameEn
                                : '—'}
                            </div>
                          </div>
                          <div className="text-end font-mono text-[11px]">
                            <div>{language === 'ar' ? prog.scheduleAr : prog.scheduleEn}</div>
                            <div className="font-bold text-[#00AEEF]">
                              {formatKwd(prog.feeKwd, language)}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Membership Purchase & Upgrade History */}
              <div data-testid="member-plan-history">
                <h3 className="text-xs font-semibold mb-2 flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5 text-[#00AEEF]" />
                  <span>{t.members.planHistoryTitle}</span>
                </h3>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {memberPlanHistory.length === 0 ? (
                    <div className="p-3 text-slate-500">{t.members.noPlanHistory}</div>
                  ) : (
                    memberPlanHistory.map((h) => {
                      const actionLabel =
                        h.action === 'upgrade'
                          ? t.members.planHistoryActionUpgrade
                          : h.action === 'renewal'
                            ? t.members.planHistoryActionRenewal
                            : h.action === 'visitor_conversion'
                              ? language === 'ar'
                                ? 'تحويل زائر'
                                : 'Visitor Conversion'
                              : h.action === 'complimentary_days'
                                ? language === 'ar'
                                  ? 'أيام مجانية'
                                  : 'Complimentary Days'
                                : t.members.planHistoryActionInitial;
                      return (
                        <div key={h.id} className="p-3 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  h.action === 'upgrade'
                                    ? 'bg-[#00AEEF]/15 text-[#0077B6] dark:text-[#00D9F5]'
                                    : h.action === 'complimentary_days'
                                      ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300'
                                      : h.action === 'visitor_conversion'
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                {actionLabel}
                              </span>
                              <span className="font-bold text-slate-900 dark:text-white">
                                {h.oldPlanNameEn
                                  ? `${language === 'ar' ? h.oldPlanNameAr : h.oldPlanNameEn} → ${language === 'ar' ? h.newPlanNameAr : h.newPlanNameEn}`
                                  : language === 'ar'
                                    ? h.newPlanNameAr
                                    : h.newPlanNameEn}
                              </span>
                            </div>
                            <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                              {formatKwd(h.netKwd, language)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            <span>
                              {h.newStartDate} → {h.newEndDate}
                              {h.oldEndDate ? ` (prev ${h.oldEndDate})` : ''} ·{' '}
                              {language === 'ar' ? h.durationLabelAr : h.durationLabelEn}
                            </span>
                            <span>
                              {h.receiptNumber ? `#${h.receiptNumber} · ` : ''}
                              {h.performedByName} · {h.timestamp.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          {h.note && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              {h.note}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Payment History */}
              {!isTrainer && canViewBilling && (
                <div>
                  <h3 className="text-xs font-semibold mb-2">{t.members.paymentHistory}</h3>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {memberReceipts.length === 0 ? (
                      <div className="p-3 text-slate-500">{t.common.emptyTitle}</div>
                    ) : (
                      memberReceipts.map((r) => (
                        <div key={r.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                          <span className="font-mono">{r.receiptNumber}</span>
                          <span className="font-mono tabular-nums">
                            {formatKwd(r.grandTotalKwd, language)}
                          </span>
                          <StatusText
                            status={r.status === 'PAID' ? 'success' : 'neutral'}
                            label={r.status}
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Attendance History */}
              <div>
                <h3 className="text-xs font-semibold mb-2">{t.members.attendanceHistory}</h3>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {memberAttendance.length === 0 ? (
                    <div className="p-3 text-slate-500">{t.common.emptyTitle}</div>
                  ) : (
                    memberAttendance.map((a) => (
                      <div key={a.id} className="px-3.5 py-2.5 flex items-center justify-between font-mono">
                        <span>{a.date}</span>
                        <span className="inline-flex items-center gap-2">
                          <span>{a.checkInTime}</span>
                          <StatusText
                            status={a.status === 'cancelled' ? 'neutral' : 'success'}
                            label={
                              a.status === 'cancelled'
                                ? t.common.cancelled
                                : t.attendance.checkedInStatus
                            }
                          />
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </ModalDialog>

      {/* Transfer Membership Modal */}
      <ModalDialog
        open={Boolean(transferTarget)}
        onClose={() => setTransferTarget(null)}
        title={t.members.transfer}
        maxWidth="max-w-md"
      >
        {transferTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!transferNameEn.trim() || !isValidKuwaitPhone(transferPhone)) {
                toast.error('Provide valid recipient name and 8-digit Kuwait phone.');
                return;
              }
              transferMember(transferTarget.id, transferNameEn, transferNameAr, transferPhone);
              toast.success(t.members.transfer);
              setTransferTarget(null);
            }}
            className="space-y-4"
          >
            <div>
              <label htmlFor="tr-name-en" className="block text-xs font-medium mb-1">
                {t.members.transferToName}
              </label>
              <input
                id="tr-name-en"
                type="text"
                value={transferNameEn}
                onChange={(e) => setTransferNameEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="tr-name-ar" className="block text-xs font-medium mb-1">
                {t.members.fullNameAr}
              </label>
              <input
                id="tr-name-ar"
                type="text"
                dir="rtl"
                value={transferNameAr}
                onChange={(e) => setTransferNameAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
              <ArabicSuggestHelper
                englishValue={transferNameEn}
                arabicValue={transferNameAr}
                onApply={setTransferNameAr}
              />
            </div>
            <div>
              <label htmlFor="tr-phone" className="block text-xs font-medium mb-1">
                {t.members.transferPhone}
              </label>
              <KuwaitPhoneInput
                id="tr-phone"
                value={transferPhone}
                onChange={setTransferPhone}
                placeholder="99112233"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold inline-flex items-center gap-1"
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>{t.common.save}</span>
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Cancel Membership Confirmation Modal */}
      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => {
          if (!cancelTarget) return;
          cancelMember(cancelTarget.id);
          toast.info(
            language === 'ar'
              ? `تم إلغاء عضوية ${cancelTarget.fullNameAr}`
              : `Cancelled membership for ${cancelTarget.fullNameEn}`
          );
        }}
        title={t.members.cancelMembership}
        description={t.members.cancelMemberDesc}
        confirmLabel={t.members.cancelMembership}
        cancelLabel={t.common.close}
        tone="warning"
        confirmTestId="confirm-cancel-member-btn"
      >
        {cancelTarget && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D14] p-3 text-xs">
            <div className="font-bold">
              {language === 'ar' ? cancelTarget.fullNameAr : cancelTarget.fullNameEn}
            </div>
            <div className="font-mono text-[11px] text-[#00AEEF]">{cancelTarget.memberCode}</div>
          </div>
        )}
      </ConfirmModal>

      {/* Delete Member Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteMember(deleteTarget.id);
          if (profileMember?.id === deleteTarget.id) {
            setProfileMember(null);
          }
          toast.success(
            language === 'ar'
              ? `تم حذف العضو ${deleteTarget.fullNameAr}`
              : `Deleted member ${deleteTarget.fullNameEn} (${deleteTarget.memberCode})`
          );
        }}
        title={t.members.deleteMember}
        description={t.members.deleteMemberDesc}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        tone="danger"
        confirmTestId="confirm-delete-member-btn"
      >
        {deleteTarget && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D14] p-3 text-xs">
            <div className="font-bold">
              {language === 'ar' ? deleteTarget.fullNameAr : deleteTarget.fullNameEn}
            </div>
            <div className="font-mono text-[11px] text-[#00AEEF]">{deleteTarget.memberCode}</div>
          </div>
        )}
      </ConfirmModal>

      {/* Export Members Multi-Format Modal */}
      <ModalDialog
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title={t.members.exportTitle}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.members.exportSubtitle}
          </p>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-[#090D14]">
            <button
              type="button"
              onClick={() => setExportScope('all')}
              className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                exportScope === 'all'
                  ? 'bg-white dark:bg-[#1A2230] text-[#00AEEF] shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              {t.members.exportAll} ({members.length})
            </button>
            <button
              type="button"
              onClick={() => setExportScope('filtered')}
              className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                exportScope === 'filtered'
                  ? 'bg-white dark:bg-[#1A2230] text-[#00AEEF] shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              {t.members.exportFiltered} ({filteredMembers.length})
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  fmt: 'xlsx',
                  label: 'Excel (.xlsx)',
                  sub: 'Microsoft Excel Workbook',
                },
                {
                  fmt: 'sql',
                  label: 'Oracle SQL (.sql)',
                  sub: 'INSERT INTO members',
                },
                {
                  fmt: 'csv',
                  label: 'CSV (.csv)',
                  sub: 'UTF-8 Spreadsheet',
                },
                {
                  fmt: 'json',
                  label: 'JSON (.json)',
                  sub: 'Structured Backup',
                },
                {
                  fmt: 'xml',
                  label: 'Oracle XML (.xml)',
                  sub: '<ROWSET><ROW>',
                },
                {
                  fmt: 'tsv',
                  label: 'TSV (.tsv)',
                  sub: 'Tab-Separated',
                },
              ] as Array<{ fmt: MemberExportFormat; label: string; sub: string }>
            ).map((opt) => (
              <button
                key={opt.fmt}
                type="button"
                onClick={() => handleExportFormat(opt.fmt)}
                data-testid={`export-format-${opt.fmt}`}
                className="rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#00D9F5] bg-slate-50/70 dark:bg-[#090D14] p-3 text-start transition-colors"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#00AEEF] shrink-0" />
                  <span>{opt.label}</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {opt.sub}
                </div>
              </button>
            ))}
          </div>
        </div>
      </ModalDialog>

      {/* Import Members Multi-Format Modal */}
      <ModalDialog
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title={t.members.importTitle}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.members.importSubtitle}
          </p>

          <label className="block rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#00D9F5] bg-slate-50/60 dark:bg-[#090D14] p-5 text-center cursor-pointer transition-colors">
            <input
              type="file"
              accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv,.tsv,.sql,.json,.xml,.txt,*"
              onChange={(e) => {
                void handleImportFileSelected(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
              data-testid="import-members-file-input"
              className="hidden"
            />
            <Upload className="h-6 w-6 text-[#00AEEF] mx-auto mb-2" />
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              {importLoading
                ? 'Reading file...'
                : importFileName || t.members.selectFile}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {t.members.selectFileHint}
            </div>
          </label>

          {importResult && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                  <div className="text-[11px] text-slate-500">{t.members.detectedFormat}</div>
                  <div className="font-bold mt-0.5">{importResult.detectedFormat}</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                  <div className="text-[11px] text-slate-500">{t.members.validRows}</div>
                  <div className="font-bold font-mono mt-0.5">{importResult.rows.length}</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                  <div className="text-[11px] text-slate-500">{t.members.newRecords}</div>
                  <div className="font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {importResult.rows.filter((r) => !r.isDuplicate).length}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                  <div className="text-[11px] text-slate-500">{t.members.duplicateRows}</div>
                  <div className="font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                    {importResult.rows.filter((r) => r.isDuplicate).length}
                  </div>
                </div>
              </div>

              {importResult.rows.length > 0 && (
                <>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                    <div className="text-xs font-semibold">{t.members.importModeLabel}</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="import-mode"
                          checked={importMode === 'skip_duplicates'}
                          onChange={() => setImportMode('skip_duplicates')}
                        />
                        <span>{t.members.skipDuplicates}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="import-mode"
                          checked={importMode === 'upsert'}
                          onChange={() => setImportMode('upsert')}
                        />
                        <span>{t.members.upsertExisting}</span>
                      </label>
                    </div>
                  </div>

                  <div className="max-h-60 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-start border-collapse text-[11px]">
                      <thead className="sticky top-0 bg-slate-100 dark:bg-[#0E1116] text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="py-2 px-3 text-start">{t.members.memberCode}</th>
                          <th className="py-2 px-3 text-start">{t.members.fullNameEn}</th>
                          <th className="py-2 px-3 text-start">{t.members.phone}</th>
                          <th className="py-2 px-3 text-start">{t.members.civilId}</th>
                          <th className="py-2 px-3 text-start">{t.common.status}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {importResult.rows.slice(0, 25).map((row) => (
                          <tr key={`${row.rowIndex}-${row.member.memberCode}`}>
                            <td className="py-1.5 px-3 font-mono font-bold text-[#00AEEF]">
                              {row.member.memberCode}
                            </td>
                            <td className="py-1.5 px-3">
                              <div className="font-semibold">{row.member.fullNameEn}</div>
                              {row.warnings.length > 0 && (
                                <div className="text-[10px] text-amber-600 dark:text-amber-400">
                                  {row.warnings.join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 px-3 font-mono" dir="ltr">
                              {row.member.phone}
                            </td>
                            <td className="py-1.5 px-3 font-mono">
                              {row.member.civilId || '—'}
                            </td>
                            <td className="py-1.5 px-3">
                              <StatusText
                                status={row.isDuplicate ? 'warning' : 'success'}
                                label={row.isDuplicate ? 'Match' : 'New'}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportModalOpen(false)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={!importResult || importResult.rows.length === 0}
              onClick={handleConfirmImport}
              data-testid="confirm-import-members-btn"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] disabled:opacity-50 text-[#090D14] text-xs font-bold"
            >
              {t.members.importAction}
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* Member 360° Dossier & Pass Print Studio */}
      {printDossierMember && (() => {
        const livePrintMember =
          members.find((m) => m.id === printDossierMember.id) ?? printDossierMember;
        return (
          <MemberPrintPreviewModal
            member={livePrintMember}
            language={language}
            settings={settings}
            role={auth.role}
            canViewUnmaskedCivilId={canViewUnmaskedCivilId}
            canViewBilling={!isTrainer && canViewBilling}
            memberPlan={plans.find((p) => p.id === livePrintMember.planId)}
            memberCoach={
              livePrintMember.assignedTrainerId
                ? staff.find((s) => s.id === livePrintMember.assignedTrainerId)
                : undefined
            }
            memberLockers={lockers.filter((l) => l.assignedMemberId === livePrintMember.id)}
            memberPtPackages={personalTraining.filter((p) => p.memberId === livePrintMember.id)}
            memberAcademy={academyPrograms.filter((a) =>
              a.enrolledMemberIds.includes(livePrintMember.id)
            )}
            memberReceipts={receipts.filter((r) => r.memberId === livePrintMember.id)}
            memberAttendance={attendance.filter((a) => a.memberId === livePrintMember.id)}
            staff={staff}
            onClose={() => setPrintDossierMember(null)}
          />
        );
      })()}

      {/* Upgrade Membership Plan Modal (Module 2) */}
      <ModalDialog
        open={Boolean(liveUpgradeTarget)}
        onClose={() => {
          if (!isSubmittingUpgrade) setUpgradeTarget(null);
        }}
        title={
          liveUpgradeTarget
            ? `${t.members.upgradeModalTitle} · ${
                language === 'ar' ? liveUpgradeTarget.fullNameAr : liveUpgradeTarget.fullNameEn
              } (${liveUpgradeTarget.memberCode})`
            : t.members.upgradeModalTitle
        }
        maxWidth="max-w-2xl"
      >
        {liveUpgradeTarget && upgradePreview && (
          <form onSubmit={handleConfirmUpgrade} className="space-y-4">
            {!upgradePreview.allowed && (
              <div
                data-testid="upgrade-blocked-notice"
                className="rounded-xl border border-amber-400/60 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="font-semibold">
                  {upgradePreview.blockReason === 'MEMBER_FROZEN'
                    ? t.members.frozenUpgradeBlocked
                    : t.members.cancelledUpgradeBlocked}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="upg-plan" className="block text-xs font-medium mb-1">
                  {t.members.newPlan}
                </label>
                <select
                  id="upg-plan"
                  data-testid="upgrade-plan-select"
                  value={upgradePlanId}
                  disabled={!upgradePreview.allowed || isSubmittingUpgrade}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setUpgradePlanId(nextId);
                    upgradeIdemKeyRef.current = freshUpgradeKey(liveUpgradeTarget.id);
                    const nextPlan = plans.find((p) => p.id === nextId);
                    if (nextPlan && upgradeIsSplit) {
                      setUpgradeSplitBreakdown(
                        getDefaultPaymentBreakdown(
                          upgradeSelectedPm?.channelBucket ?? 'knet',
                          nextPlan.priceKwd
                        )
                      );
                    }
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                >
                  {plans
                    .filter((p) => p.isActive)
                    .map((p) => {
                      const dLabels = formatPlanDurationLabels(p);
                      return (
                        <option key={p.id} value={p.id}>
                          {language === 'ar' ? p.nameAr : p.nameEn} ·{' '}
                          {language === 'ar' ? dLabels.ar : dLabels.en} —{' '}
                          {formatKwd(p.priceKwd, language)}
                        </option>
                      );
                    })}
                </select>
              </div>

              <div>
                <label htmlFor="upg-format" className="block text-xs font-medium mb-1">
                  {t.settings.defaultFormat}
                </label>
                <select
                  id="upg-format"
                  value={upgradeFormat}
                  disabled={!upgradePreview.allowed || isSubmittingUpgrade}
                  onChange={(e) => setUpgradeFormat(e.target.value as ReceiptFormat)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                >
                  <option value="80mm">{t.billing.format80mm}</option>
                  <option value="A4">{t.billing.formatA4}</option>
                </select>
              </div>

              {upgradePreview.mode === 'expired_restart' && (
                <div>
                  <label htmlFor="upg-start-date" className="block text-xs font-medium mb-1">
                    {t.members.proposedStartDate}
                  </label>
                  <input
                    id="upg-start-date"
                    data-testid="upgrade-proposed-start-date"
                    type="date"
                    value={upgradeProposedStart}
                    onChange={(e) => {
                      setUpgradeProposedStart(e.target.value);
                      upgradeIdemKeyRef.current = freshUpgradeKey(liveUpgradeTarget.id);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                  />
                </div>
              )}

              <div>
                <label htmlFor="upg-discount" className="block text-xs font-medium mb-1">
                  {t.billing.discount}
                </label>
                <input
                  id="upg-discount"
                  data-testid="upgrade-discount-input"
                  type="number"
                  step="0.001"
                  value={upgradeDiscountKwd}
                  disabled={!upgradePreview.allowed || isSubmittingUpgrade}
                  onChange={(e) => {
                    setUpgradeDiscountKwd(e.target.value);
                    upgradeIdemKeyRef.current = freshUpgradeKey(liveUpgradeTarget.id);
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>

              <div>
                <label htmlFor="upg-discount-reason" className="block text-xs font-medium mb-1">
                  {t.billing.discountReason}
                </label>
                <input
                  id="upg-discount-reason"
                  data-testid="upgrade-discount-reason"
                  type="text"
                  value={upgradeDiscountReason}
                  disabled={!upgradePreview.allowed || isSubmittingUpgrade}
                  onChange={(e) => setUpgradeDiscountReason(e.target.value)}
                  placeholder={language === 'ar' ? 'سبب الخصم (اختياري)' : 'Optional reason'}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
            </div>

            {/* Pre-save Upgrade Coverage & Pricing Summary */}
            <div
              data-testid="upgrade-preview-summary"
              className="rounded-xl border border-[#00AEEF]/30 bg-[#00AEEF]/[0.05] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
            >
              <div>
                <div className="text-[11px] text-slate-500">{t.members.currentPlan}</div>
                <div className="font-bold">
                  {language === 'ar' ? upgradePreview.oldPlanNameAr : upgradePreview.oldPlanNameEn}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">{t.members.currentExpiry}</div>
                <div className="font-mono font-bold">{upgradePreview.oldEndDate}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">{t.members.newPlan}</div>
                <div className="font-bold text-[#0077B6] dark:text-[#00D9F5]">
                  {language === 'ar' ? upgradePreview.newPlanNameAr : upgradePreview.newPlanNameEn}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">{t.members.purchasedDuration}</div>
                <div className="font-semibold">
                  {language === 'ar'
                    ? upgradePreview.durationLabelAr
                    : upgradePreview.durationLabelEn}
                  {' · '}
                  {t.members.includedBonusDays}:{' '}
                  <span className="font-mono">
                    {upgradePreview.bonusDaysIncluded > 0
                      ? `+${upgradePreview.bonusDaysIncluded}d`
                      : t.members.noneBonus}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">{t.members.upgradeCoverageDates}</div>
                <div className="font-mono font-bold text-[#0077B6] dark:text-[#00D9F5]">
                  {upgradePreview.upgradeStartDate} → {upgradePreview.upgradeEndDate}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">
                  {t.members.continuousProfileDates}
                </div>
                <div className="font-mono font-bold">
                  {upgradePreview.profileStartDate} → {upgradePreview.profileEndDate}
                </div>
              </div>
              <div className="sm:col-span-2 pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2">
                <div>
                  <div className="text-[11px] text-slate-500">{t.billing.grossAmount}</div>
                  <div className="font-mono font-semibold">
                    {formatKwd(upgradePreview.grossPriceKwd, language)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{t.billing.discount}</div>
                  <div className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                    - {formatKwd(upgradePreview.discountKwd, language)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{t.billing.finalPayable}</div>
                  <div className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                    {formatKwd(upgradePreview.finalPayableKwd, language)}
                  </div>
                </div>
              </div>
            </div>

            {/* Payment Method (Module 7 — Permitted Methods Only) */}
            {upgradePreview.allowed && (
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090D14]/70 p-3.5">
                  <PaymentMethodSelector
                    amountKwd={upgradePreview.finalPayableKwd}
                    selectedMethodId={upgradeSelectedPm?.id ?? ''}
                    onSelectMethod={(m) => setUpgradeSelectedPm(m)}
                    allowSplit={true}
                    isSplit={upgradeIsSplit}
                    onToggleSplit={(split) => setUpgradeIsSplit(split)}
                    splitBreakdown={effectiveUpgradeBreakdown}
                    onChangeSplitBreakdown={(next) => setUpgradeSplitBreakdown(next)}
                  />
                </div>
                <div>
                  <label htmlFor="upg-remarks" className="block text-xs font-medium mb-1">
                    {t.billing.remarks}
                  </label>
                  <input
                    id="upg-remarks"
                    data-testid="upgrade-remarks-input"
                    type="text"
                    maxLength={500}
                    value={upgradeRemarks}
                    disabled={isSubmittingUpgrade}
                    onChange={(e) => setUpgradeRemarks(e.target.value)}
                    placeholder={t.billing.remarksPlaceholder}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
                  />
                </div>
              </div>
            )}

            {upgradeError && (
              <p data-testid="upgrade-error-msg" className="text-xs text-red-500 font-semibold">
                {upgradeError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={isSubmittingUpgrade}
                onClick={() => setUpgradeTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                data-testid="confirm-upgrade-plan-btn"
                disabled={!upgradePreview.allowed || !hasPermittedMethod || isSubmittingUpgrade}
                className="px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] disabled:opacity-50 text-[#090D14] text-xs font-semibold"
              >
                {t.members.upgradeConfirmBtn}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Module 7: Admin-Only Complimentary Days Modal */}
      {canGrantExtraDays && (
        <ModalDialog
          open={Boolean(liveCompTarget)}
          onClose={() => {
            if (!submittingComp) setCompTarget(null);
          }}
          title={
            liveCompTarget
              ? `${language === 'ar' ? 'منح أيام مجانية' : 'Grant Complimentary Days'} · ${
                  language === 'ar' ? liveCompTarget.fullNameAr : liveCompTarget.fullNameEn
                } (${liveCompTarget.memberCode})`
              : ''
          }
          maxWidth="max-w-md"
        >
          {liveCompTarget && (
            <form onSubmit={handleConfirmComplimentaryDays} className="space-y-4">
              <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-3 text-xs text-purple-800 dark:text-purple-200">
                {language === 'ar'
                  ? 'هذه الصلاحية مقتصرة على المدير العام فقط. لا يُحتسب أي إيراد مالي (0.000 د.ك) وتُجدول مزامنة البوابة تلقائياً.'
                  : 'Admin-only action. Extends membership expiry with KD 0.000 revenue impact and queues ZKBio gate sync automatically.'}
              </div>

              <div>
                <label htmlFor="comp-days-input" className="block text-xs font-medium mb-1">
                  {language === 'ar' ? 'عدد الأيام الإضافية (عدد صحيح موجب)' : 'Extra Days (positive whole number)'}
                </label>
                <input
                  id="comp-days-input"
                  data-testid="comp-days-input"
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  required
                  value={compDays}
                  onChange={(e) => {
                    setCompDays(e.target.value);
                    setCompError(null);
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>

              <div>
                <label htmlFor="comp-reason-input" className="block text-xs font-medium mb-1">
                  {language === 'ar' ? 'السبب (مطلوب)' : 'Reason (Required)'}
                </label>
                <textarea
                  id="comp-reason-input"
                  data-testid="comp-reason-input"
                  rows={2}
                  required
                  value={compReason}
                  onChange={(e) => {
                    setCompReason(e.target.value);
                    setCompError(null);
                  }}
                  placeholder={
                    language === 'ar'
                      ? 'مثال: تعويض صيانة المسبح / تقدير ولاء العضو'
                      : 'e.g. Pool maintenance compensation / loyalty goodwill'
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>

              {compPreview && compPreview.ok && (
                <div
                  data-testid="comp-days-preview"
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D14] p-3.5 grid grid-cols-2 gap-2.5 text-xs"
                >
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {language === 'ar' ? 'الانتهاء الحالي' : 'Current Expiry'}
                    </div>
                    <div className="font-mono font-bold mt-0.5">{compPreview.oldEndDate}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {language === 'ar' ? 'الانتهاء الجديد' : 'New Expiry'}
                    </div>
                    <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {compPreview.newEndDate}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {language === 'ar' ? 'الأثر المالي' : 'Revenue Impact'}
                    </div>
                    <div className="font-mono font-bold mt-0.5">
                      {formatKwd(0, language)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {language === 'ar' ? 'مزامنة البوابة' : 'Gate Sync'}
                    </div>
                    <div className="font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
                      {language === 'ar' ? 'سيتم الجدولة تلقائياً' : 'Queued for ZKBio'}
                    </div>
                  </div>
                </div>
              )}

              {compError && (
                <p data-testid="comp-error-msg" className="text-xs text-red-500 font-semibold">
                  {compError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={submittingComp}
                  onClick={() => setCompTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  data-testid="confirm-grant-extra-days-btn"
                  disabled={submittingComp}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {language === 'ar' ? 'تأكيد منح الأيام' : 'Confirm Extra Days'}
                </button>
              </div>
            </form>
          )}
        </ModalDialog>
      )}

      {/* Receipt Preview after Upgrade or Locker Reprint */}
      <ReceiptPreviewModal
        receipt={upgradedReceipt}
        language={language}
        onClose={() => setUpgradedReceipt(null)}
      />
    </div>
  );
}
