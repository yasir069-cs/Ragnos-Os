import { membershipDaysRemaining } from '../../lib/membershipLifecycle';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Gift,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Snowflake,
  Trash2,
  Upload,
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
  formatPaymentBreakdownText,
  formatPlanDurationLabels,
  getDefaultPaymentBreakdown,
  getKuwaitTodayIso,
  isGymBillingReceipt,
  getMsUntilKuwaitMidnight,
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
import { suggestArabicText } from '../../lib/arabicTransliterate';
import { useVisitorConversion, type VisitorConversion } from '../../stores/visitorConversion';
import { nextArabicSuggestion } from '../shared/BilingualNameFields';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { CivilIdInput, KuwaitPhoneInput } from '../shared/KuwaitInputs';
import {
  KnetCardBrandSelector,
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

const NATIONALITY_REGIONS = ['KW', 'SA', 'AE', 'QA', 'BH', 'OM', 'YE', 'IQ', 'IR', 'JO', 'PS', 'IL',
  'LB', 'SY', 'EG', 'TR', 'CY', 'IN', 'PK'] as const;
const regionNamesEn = new Intl.DisplayNames('en', { type: 'region' });
const nationalityAliases: Record<string, string> = {
  Kuwaiti: 'KW', Saudi: 'SA', Emirati: 'AE', Qatari: 'QA', Bahraini: 'BH', Omani: 'OM', Yemeni: 'YE',
  Iraqi: 'IQ', Iranian: 'IR', Jordanian: 'JO', Palestinian: 'PS', Israeli: 'IL', Lebanese: 'LB',
  Syrian: 'SY', Egyptian: 'EG', Turkish: 'TR', Cypriot: 'CY', Indian: 'IN', Pakistani: 'PK',
};

function nationalityChoice(value: string): string {
  if (!value) return '';
  return nationalityAliases[value] ?? NATIONALITY_REGIONS.find((region) => regionNamesEn.of(region) === value) ?? 'other';
}

const memberFormSchema = z.object({
  fullNameEn: z.string().trim().min(1, 'Name is required').max(160),
  fullNameAr: z.string().trim().max(160),
  phone: z.string().refine(isValidKuwaitPhone, 'Enter a valid 8-digit Kuwait phone (+965)'),
  civilId: z.string().refine(isValidRequiredCivilId, 'Valid 12-digit Kuwait Civil ID is mandatory'),
  address: z.string().trim().max(240),
  nationality: z.string().trim().max(80),
  gender: z.enum(['men', 'women']),
  emergencyContact: z
    .string()
    .refine((value) => !value.replace(/^\+965\s*/, '').trim() || isValidKuwaitPhone(value), 'Enter a valid 8-digit emergency phone (+965)'),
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
  planId: z.string(),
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
    lockers,
    lockerAssignments,
    academyPrograms,
    staff,
    settings,
    rolePermissions,
    addMember,
    updateMember,
    cancelMember,
    deleteMember,
    changeMembershipState,
    upgradeMemberWithReceipt,
    startMemberBillingFlow,
    startMemberService,
    transferMember,
    importMembers,
    grantComplimentaryDays,
    hydrateFromOracle,
  } = useRagnosStore();
  const t = getTranslations(language);
  const [kuwaitToday, setKuwaitToday] = useState(getKuwaitTodayIso);
  useEffect(() => {
    const refresh = () => setKuwaitToday(getKuwaitTodayIso());
    const timer = window.setTimeout(refresh, getMsUntilKuwaitMidnight());
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [kuwaitToday]);
  const ar = language === 'ar';
  const nationalityNames = useMemo(() => new Intl.DisplayNames(language, { type: 'region' }), [language]);
  const noPlanLabel = ar ? 'تسجيل فقط' : 'Admission only';
  const displayedStatus = (member: Member) => member.status === 'active' && !membershipDaysRemaining(member, kuwaitToday)
    ? 'expired' : member.status;
  const remainingLabel = (member: Member) => {
    const days = membershipDaysRemaining(member, kuwaitToday);
    return days ? ` (${days} ${ar ? 'يوم' : days === 1 ? 'day' : 'days'})` : '';
  };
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

  // Upgrade Plan Modal State (Module 2 + Module 7 permitted payment methods)
  const [upgradeTarget, setUpgradeTarget] = useState<Member | null>(null);
  const [upgradePlanId, setUpgradePlanId] = useState('');
  const [upgradeProposedStart, setUpgradeProposedStart] = useState(kuwaitToday);
  const [upgradeDiscountKwd, setUpgradeDiscountKwd] = useState('0');
  const [upgradeDiscountReason, setUpgradeDiscountReason] = useState('');
  const [upgradeRemarks, setUpgradeRemarks] = useState('');
  const [upgradeCardBrand, setUpgradeCardBrand] = useState<Receipt['knetCardBrand']>();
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
  const [dob, setDob] = useState('');
  const [occupation, setOccupation] = useState('');
  const [address, setAddress] = useState('Salmiya, Block 4');
  const [nationality, setNationality] = useState('');
  const [nationalityRegion, setNationalityRegion] = useState('');
  const [gender, setGender] = useState<GenderSection>('men');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [referralSource, setReferralSource] = useState<ReferralSource>('instagram');
  const [referralDetails, setReferralDetails] = useState('');
  const [planId, setPlanId] = useState('');
  const [startDate, setStartDate] = useState(kuwaitToday);
  const [endDate, setEndDate] = useState(() =>
    plans[0] ? calculatePlanPeriod(kuwaitToday, plans[0]).endDate : kuwaitToday
  );
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Transfer state
  const [profileTab, setProfileTab] = useState<'profile' | 'plan' | 'payments' | 'lockers'>('profile');
  const [transferQuery, setTransferQuery] = useState('');
  const [transferRecipientId, setTransferRecipientId] = useState('');
  const [transferCorrectionId, setTransferCorrectionId] = useState<string>();
  const [transferAccepted, setTransferAccepted] = useState(false);
  const [membershipBusy, setMembershipBusy] = useState(false);
  const [transferBusy, setTransferBusy] = useState(false);

  const openTransfer = (member: Member, correctsId?: string) => {
    setTransferQuery('');
    setTransferRecipientId('');
    setTransferCorrectionId(correctsId);
    setTransferAccepted(false);
    setTransferTarget(member);
  };

  const isTrainer = auth.role === 'trainer';
  const canModifyMembers = auth.role !== 'trainer';

  const [conversion, setConversion] = useState<VisitorConversion>();
  const pendingConversion = useVisitorConversion((state) => state.pending);

  const openAddModal = () => {
    setConversion(undefined);
    const todayNow = getKuwaitTodayIso();
    setEditingMember(null);
    setFullNameEn('');
    setFullNameAr('');
    setPhone('');
    setCivilId('');
    setDob('');
    setOccupation('');
    setAddress('');
    setNationality('');
    setNationalityRegion('');
    setGender('men');
    setEmergencyContact('');
    setPhotoUrl('');
    setReferralSource('walk_in');
    setReferralDetails('');
    setPlanId('');
    setStartDate(todayNow);
    setEndDate(todayNow);
    setFormErrors({});
    setFormModalOpen(true);
  };

  useEffect(() => {
    if (!pendingConversion || !canModifyMembers) return;
    openAddModal();
    setConversion(pendingConversion);
    setFullNameEn(pendingConversion.nameEn);
    setFullNameAr(pendingConversion.nameAr || suggestArabicText(pendingConversion.nameEn));
    setPhone(pendingConversion.phone);
    setDob(pendingConversion.dob ?? '');
    setAddress(pendingConversion.address ?? '');
    useVisitorConversion.getState().setPending();
  }, [pendingConversion, canModifyMembers]);

  const openEditModal = (m: Member) => {
    setConversion(undefined);
    const todayNow = getKuwaitTodayIso();
    setEditingMember(m);
    setFullNameEn(m.fullNameEn);
    setFullNameAr(m.fullNameAr);
    setPhone(m.phone);
    setCivilId(m.civilId ?? '');
    setDob(m.dob ?? '');
    setOccupation(m.occupation ?? '');
    setAddress(m.address);
    setNationality(m.nationality ?? '');
    setNationalityRegion(nationalityChoice(m.nationality ?? ''));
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
    setUpgradeCardBrand(undefined);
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
    if (effectiveUpgradeBreakdown.knetKwd > 0 && !upgradeCardBrand) {
      setUpgradeError(ar ? 'اختر نوع بطاقة كي نت.' : 'Select Mastercard or Visa for KNET.');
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
        knetCardBrand: effectiveUpgradeBreakdown.knetKwd > 0 ? upgradeCardBrand : undefined,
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

  const memberSaveInFlight = useRef(false);
  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (memberSaveInFlight.current) return;
    if (conversion?.savedMember) {
      memberSaveInFlight.current = true;
      try {
        await conversion.link(conversion.savedMember);
        setConversion(undefined);
        setFormModalOpen(false);
        toast.success(ar ? 'تم ربط سجل الزائر بالعضوية' : 'Visitor linked to the gym member.');
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Visitor record could not be linked.');
      } finally {
        memberSaveInFlight.current = false;
      }
      return;
    }
    const effectiveStartDate = startDate || getKuwaitTodayIso();
    const editCivilId = !editingMember || canViewUnmaskedCivilId;
    if (nationalityRegion === 'other' && !nationality.trim()) {
      setFormErrors({ nationality: ar ? 'أدخل الجنسية' : 'Enter the nationality.' });
      return;
    }
    const parsed = memberFormSchema.extend({ civilId: editCivilId ? memberFormSchema.shape.civilId : z.string() }).safeParse({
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

    const chosenPlan = plans.find((p) => p.id === planId);
    const resolvedEndDate = chosenPlan
      ? (endDate || calculatePlanPeriod(effectiveStartDate, chosenPlan).endDate)
      : effectiveStartDate;
    if (resolvedEndDate < effectiveStartDate || (!editingMember && planId && effectiveStartDate < getKuwaitTodayIso())) {
      setFormErrors({ endDate: ar ? 'يرجى اختيار تاريخ بدء صالح من اليوم فصاعدًا' : 'Choose a valid membership start date from today onward.' });
      return;
    }
    const memberDetails = {
      fullNameEn: parsed.data.fullNameEn,
      fullNameAr: parsed.data.fullNameAr || parsed.data.fullNameEn,
      phone: parsed.data.phone,
      civilId: parsed.data.civilId,
      address: parsed.data.address,
      nationality: parsed.data.nationality,
      gender: parsed.data.gender,
      emergencyContact: parsed.data.emergencyContact,
      referralSource: parsed.data.referralSource,
      referralDetails: referralDetails.trim() || undefined,
      dob: dob.trim() || undefined,
      occupation: occupation.trim() || undefined,
      photoUrl: photoUrl || undefined,
    };

    if (memberSaveInFlight.current) return;
    memberSaveInFlight.current = true;
    try {
      if (editingMember) {
        const saved = await updateMember(editingMember.id, {
          ...memberDetails, civilId: editCivilId ? memberDetails.civilId : undefined,
        });
        if (!saved) {
          setFormErrors({ civilId: language === 'ar' ? 'هذا الرقم المدني مسجل لعضو آخر.' : 'This Civil ID is already registered.' });
          return;
        }
        toast.success(
          language === 'ar' ? 'تم تحديث بيانات العضو' : `Updated ${parsed.data.fullNameEn}`
        );
      } else {
        const saved = await addMember({
          ...memberDetails, planId, startDate: effectiveStartDate, endDate: resolvedEndDate,
        });
        if (!saved) {
          setFormErrors({ civilId: language === 'ar' ? 'هذا الرقم المدني مسجل لعضو آخر.' : 'This Civil ID is already registered.' });
          return;
        }
        if (conversion) {
          setConversion({ ...conversion, savedMember: saved });
          try {
            await conversion.link(saved);
          } catch {
            toast.error(ar ? 'حُفظ العضو. اضغط حفظ مرة أخرى لربط سجل الزائر.' : 'Member saved. Select Save again to link the visitor record.');
            return;
          }
          setConversion(undefined);
        }
        toast.success(
          language === 'ar' ? 'تم تسجيل العضو الجديد' : `Added member ${parsed.data.fullNameEn}`
        );
        if (chosenPlan && canViewBilling) {
          startMemberBillingFlow({ mode: 'new', memberId: saved.id, planId: chosenPlan.id, startDate: effectiveStartDate });
        }
      }
      setFormModalOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Member could not be saved.');
    } finally {
      memberSaveInFlight.current = false;
    }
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

  const handleConfirmImport = async () => {
    if (!importResult || importResult.rows.length === 0) return;
    if (memberSaveInFlight.current) return;
    memberSaveInFlight.current = true;
    try {
      const summary = await importMembers(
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
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Member import could not be saved.');
    } finally {
      memberSaveInFlight.current = false;
    }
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
    <div className="space-y-6">
      <div className="desk-module-header">
        <div>
          <h1 className="desk-heading">{t.members.title}</h1>
          <p className="desk-caption">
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
              className="desk-control text-sm whitespace-nowrap"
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
                className="desk-control text-sm whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5 text-[#FF6B2C]" />
                <span>{t.members.importMembers}</span>
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="desk-primary text-sm whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>{t.members.addMember}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="desk-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="desk-choices">
          {filterOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setFilter(opt.id);
                setPage(1);
              }}
              aria-pressed={filter === opt.id}
              className="desk-choice whitespace-nowrap"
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
            className="desk-field w-full ps-9 pe-3"
          />
        </div>
      </div>

      {/* Members Table */}
      <div className="desk-panel overflow-hidden">
        {paginated.length === 0 ? (
          <EmptyState
            title={t.common.emptyTitle}
            description={t.common.emptyDesc}
            action={
              canModifyMembers ? (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="desk-primary text-sm"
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
                <tr className="desk-table-head">
                  <th scope="col" className="py-3 px-4 text-start">
                    <button
                      type="button"
                      onClick={() => toggleSort('code')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      <span>{t.members.memberCode}</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th scope="col" className="py-3 px-4 text-start">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      <span>{language === 'ar' ? t.members.fullNameAr : t.members.fullNameEn}</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th scope="col" className="py-3 px-4 text-start">{t.members.phone}</th>
                  <th scope="col" className="py-3 px-4 text-start">{t.members.civilId}</th>
                  <th scope="col" className="py-3 px-4 text-start">{t.members.plan}</th>
                  <th scope="col" className="py-3 px-4 text-start">
                    <button
                      type="button"
                      onClick={() => toggleSort('endDate')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      <span>{t.members.endDate}</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th scope="col" className="py-3 px-4 text-start">{t.common.status}</th>
                  <th scope="col" className="py-3 px-4 text-end">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-desk-line text-xs">
                {paginated.map((m) => {
                  const plan = plans.find((p) => p.id === m.planId);
                  return (
                    <tr
                      key={m.id}
                      className="hover:bg-desk-raised transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums font-medium text-desk-muted">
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
                            <div className="font-medium text-desk-ink">
                              <bdi>{language === 'ar' ? m.fullNameAr : m.fullNameEn}</bdi>
                            </div>
                            <div className="text-[11px] text-desk-muted">
                              {language === 'ar'
                                ? ({ Kuwaiti: 'كويتي', Egyptian: 'مصري', Saudi: 'سعودي', Lebanese: 'لبناني', Jordanian: 'أردني', Indian: 'هندي' }[
                                    m.nationality
                                  ] ?? m.nationality)
                                : m.nationality}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        <bdi dir="ltr">{m.phone}</bdi>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-desk-muted">
                        {maskCivilIdWithPermission(m.civilId, auth.role, canViewUnmaskedCivilId)}
                      </td>
                      <td className="py-3 px-4">
                        {plan ? (language === 'ar' ? plan.nameAr : plan.nameEn) : noPlanLabel}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        {m.planId ? m.endDate : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText
                          status={
                            !m.planId ? 'neutral' : displayedStatus(m) === 'active'
                              ? 'success'
                              : m.status === 'frozen'
                                ? 'warning'
                                : m.status === 'cancelled'
                                  ? 'neutral'
                                  : 'danger'
                          }
                          label={m.planId ? t.common[displayedStatus(m)] + remainingLabel(m) : noPlanLabel}
                        />
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => { setProfileTab('profile'); setProfileMember(m); }}
                            aria-label={`${t.members.viewProfile} ${m.fullNameEn}`}
                            className="px-2.5 py-1.5 rounded-lg border border-desk-line hover:border-[#00D9F5] text-[11px] font-medium inline-flex items-center gap-1"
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
                                className="p-1.5 rounded-lg border border-desk-line hover:border-[#00D9F5] text-desk-secondary"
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
                                  className="p-1.5 rounded-lg border border-desk-line hover:border-amber-500 text-amber-600 dark:text-amber-400"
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
                                className="p-1.5 rounded-lg border border-desk-line hover:border-red-500 text-red-500"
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
        <div className="px-4 py-3 border-t border-desk-line flex items-center justify-between text-xs text-desk-muted">
          <span className="tabular-nums">
            {t.common.page} {safePage} {t.common.of} {totalPages} ({filteredMembers.length})
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-desk-line disabled:opacity-40 hover:border-[#00D9F5]"
            >
              <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
              <span>{t.common.previous}</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-desk-line disabled:opacity-40 hover:border-[#00D9F5]"
            >
              <span>{t.common.next}</span>
              <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </button>
          </div>
        </div>
      </div>

      <ModalDialog
        open={Boolean(liveProfileMember)}
        onClose={() => setProfileMember(null)}
        title={t.members.viewProfile}
        maxWidth="max-w-5xl"
      >
        {liveProfileMember && (() => {
          const member = liveProfileMember;
          const name = ar ? member.fullNameAr : member.fullNameEn;
          const plan = plans.find((entry) => entry.id === member.planId);
          const payments = receipts.filter((receipt) => receipt.memberId === member.id && isGymBillingReceipt(receipt))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          const history = [...ensureMemberPlanHistory(member, plans, payments)].reverse();
          const latestTransfer = history.find((entry) => entry.transfer?.direction === 'sent')?.transfer;
          const assigned = lockers.filter((locker) => locker.assignedMemberId === member.id);
          const lockerHistory = lockerAssignments.filter((item) => item.memberId === member.id)
            .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
          const status = displayedStatus(member);
          const age = calculateAgeFromDob(member.dob, kuwaitToday);
          const tabs: Array<{ id: typeof profileTab; label: string }> = [
            { id: 'profile', label: ar ? 'الملف الشخصي' : 'Profile' },
            { id: 'plan', label: ar ? 'الخطة' : 'Plan' },
            ...(canViewBilling && !isTrainer ? [{ id: 'payments' as const, label: ar ? 'المدفوعات' : 'Payments' }] : []),
            { id: 'lockers', label: ar ? 'الخزائن' : 'Lockers' },
          ] as const;
          const personalDetails = [
            { label: t.members.fullNameEn, value: member.fullNameEn },
            { label: t.members.fullNameAr, value: member.fullNameAr },
            { label: t.members.phone, value: member.phone },
            { label: t.members.civilId, value: maskCivilIdWithPermission(member.civilId, auth.role, canViewUnmaskedCivilId) },
            { label: t.members.nationality, value: member.nationality },
            { label: t.members.dob, value: member.dob && age !== null ? `${member.dob} (${age})` : member.dob },
            { label: t.members.occupation, value: member.occupation },
            { label: t.members.address, value: member.address },
            ...(member.assignedTrainerId ? [{
              label: ar ? 'المدرب' : 'Assigned trainer',
              value: staff.find((trainer) => trainer.id === member.assignedTrainerId)?.[ar ? 'fullNameAr' : 'fullNameEn'],
            }] : []),
            { label: t.members.emergencyContact, value: member.emergencyContact },
          ];

          return (
            <div className="space-y-5" data-testid="member-360-profile">
              <header className="flex flex-wrap items-center justify-between gap-4 border-b border-desk-line pb-4">
                <div className="flex min-w-0 items-center gap-4">
                  <Avatar key={member.photoUrl ?? member.id} src={member.photoUrl} name={name} size="profile" />
                  <div className="min-w-0">
                    <h2 className="break-words text-2xl font-semibold"><bdi>{name}</bdi></h2>
                    <p className="mt-0.5 font-mono text-xs text-desk-muted">#{member.memberCode}</p>
                    <div className="mt-2" data-testid="member-coverage-status">
                      <StatusText
                        status={!member.planId ? 'neutral' : status === 'active' ? 'success' : status === 'frozen' ? 'warning' : 'neutral'}
                        label={member.planId ? t.common[status] + remainingLabel(member) : noPlanLabel}
                      />
                    </div>
                  </div>
                </div>
                <button type="button" className="desk-control text-sm" onClick={async () => {
                  setKuwaitToday(getKuwaitTodayIso());
                  await hydrateFromOracle();
                }}>
                  <RefreshCw className="h-4 w-4" /> {ar ? 'تحديث' : 'Refresh'}
                </button>
              </header>
              <nav aria-label={ar ? 'أقسام العضو' : 'Member sections'} className="flex flex-wrap gap-2">
                {tabs.map((tab) => (
                  <button key={tab.id} type="button" aria-pressed={profileTab === tab.id}
                    className={profileTab === tab.id ? 'desk-primary text-sm' : 'desk-control text-sm'}
                    onClick={() => setProfileTab(tab.id)}>
                    {tab.label}
                  </button>
                ))}
              </nav>

              {profileTab === 'profile' && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{ar ? 'البيانات الشخصية' : 'Personal details'}</h3>
                    <div className="flex flex-wrap gap-2">
                      {canModifyMembers && (
                        <button type="button" className="desk-control text-sm" onClick={() => openEditModal(member)}>
                          <Edit3 className="h-4 w-4" /> {t.common.edit}
                        </button>
                      )}
                      <button type="button" data-testid="open-member-pdf-btn" className="desk-control text-sm"
                        onClick={() => setPrintDossierMember(member)}>
                        <Printer className="h-4 w-4" /> {ar ? 'طباعة الملف' : 'Print profile'}
                      </button>
                    </div>
                  </div>
                  {canModifyMembers && canRoleAccessSection(auth.role, 'personal_training', rolePermissions) &&
                    <button type="button" className="desk-control text-sm" onClick={() => startMemberService({ section: 'personal_training', memberId: member.id })}>
                      {ar ? 'تعيين تدريب شخصي' : 'Assign personal training'}
                    </button>}
                  <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-desk-line bg-desk-line sm:grid-cols-2 lg:grid-cols-3">
                    {personalDetails.map(({ label, value }) => (
                      <div key={label} className="bg-desk-panel p-3">
                        <dt className="text-xs text-desk-muted">{label}</dt>
                        <dd className="mt-1 break-words text-sm font-medium"><bdi>{value || '—'}</bdi></dd>
                      </div>
                    ))}
                  </dl>
                  {canModifyMembers && (
                    <div className="flex flex-wrap gap-2">
                      {member.planId && status !== 'cancelled' && (
                        <button type="button" onClick={() => setCancelTarget(member)} className="desk-control text-sm">
                          <Ban className="h-4 w-4" /> {t.members.cancelMembership}
                        </button>
                      )}
                      <button type="button" onClick={() => setDeleteTarget(member)} className="desk-control text-sm text-red-600">
                        <Trash2 className="h-4 w-4" /> {t.members.deleteMember}
                      </button>
                    </div>
                  )}
                </section>
              )}

              {profileTab === 'plan' && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-desk-line bg-desk-nav p-4">
                    <div>
                      <h3 className="text-base font-semibold">{plan ? (ar ? plan.nameAr : plan.nameEn) : noPlanLabel}</h3>
                      {member.planId && <p className="mt-1 text-sm text-desk-muted"><bdi dir="ltr">{member.startDate} → {member.endDate}</bdi></p>}
                    </div>
                    {canModifyMembers && (
                      <div className="flex flex-wrap gap-2">
                        {canViewBilling && member.status !== 'frozen' && (
                          <button type="button" className="desk-primary text-sm" data-testid="profile-renew-member-btn" onClick={() => {
                            setProfileMember(null);
                            startMemberBillingFlow({ mode: 'renew', memberId: member.id, planId: member.planId || undefined });
                          }}>
                            <RefreshCw className="h-4 w-4" />
                            {member.planId ? t.members.renew : ar ? 'اختيار خطة' : 'Choose plan'}
                          </button>
                        )}
                        {member.planId && canViewBilling && member.status !== 'frozen' && (
                          <button type="button" className="desk-control text-sm" data-testid="profile-upgrade-member-btn"
                            onClick={() => openUpgradeModal(member)}>{t.members.upgrade}</button>
                        )}
                        {member.planId && (status === 'active' || status === 'frozen') && (
                          <button type="button" className="desk-control text-sm" disabled={membershipBusy} onClick={async () => {
                            setMembershipBusy(true);
                            try {
                              const result = await changeMembershipState(member.id, status === 'frozen' ? 'unfreeze' : 'freeze');
                              if (result.ok) toast.success(result.message);
                              else toast.error(result.message);
                            } finally {
                              setMembershipBusy(false);
                            }
                          }}>
                            <Snowflake className="h-4 w-4" />
                            {status === 'frozen' ? t.members.unfreeze : t.members.freeze}
                          </button>
                        )}
                        {canGrantExtraDays && member.planId && (status === 'active' || status === 'frozen') && (
                          <button type="button" className="desk-control text-sm" data-testid="grant-extra-days-btn"
                            onClick={() => openComplimentaryModal(member)}>
                            <Gift className="h-4 w-4" /> {ar ? 'منح أيام إضافية' : 'Grant extra days'}
                          </button>
                        )}
                        {member.planId && status === 'active' && membershipDaysRemaining(member, kuwaitToday) > 0 &&
                          member.startDate <= kuwaitToday && (
                            <button type="button" className="desk-control text-sm" onClick={() => openTransfer(member)}>
                              {t.members.transfer}
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold">{t.members.planHistoryTitle}</h3>
                  <div data-testid="member-plan-history" className="divide-y divide-desk-line rounded-xl border border-desk-line">
                    {!history.length && <p className="p-3 text-sm text-desk-muted">{t.members.noPlanHistory}</p>}
                    {history.map((entry) => {
                      const transfer = entry.transfer;
                      let action: string = t.members.planHistoryActionInitial;
                      if (transfer) action = transfer.direction === 'reversed' ? (ar ? 'تم تصحيح المستلم السابق' : 'Previous recipient corrected')
                        : transfer.direction === 'received' ? (ar ? 'نقل وارد' : 'Transfer received')
                        : transfer.correctsId ? (ar ? 'تم تصحيح النقل' : 'Transfer corrected') : (ar ? 'نقل صادر' : 'Transfer sent');
                      else if (entry.action === 'upgrade') action = t.members.planHistoryActionUpgrade;
                      else if (entry.action === 'renewal') action = t.members.planHistoryActionRenewal;
                      else if (entry.action === 'complimentary_days') action = ar ? 'أيام إضافية' : 'Extra days';
                      else if (entry.action === 'plan_change') action = ar ? 'تغيير الخطة' : 'Plan changed';
                      return (
                        <article key={entry.id} className="space-y-1 p-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="font-semibold">{action} · {ar ? entry.newPlanNameAr : entry.newPlanNameEn}</h4>
                            <span className="font-mono text-xs text-desk-muted"><bdi dir="ltr">{entry.timestamp.slice(0, 10)}</bdi></span>
                          </div>
                          <p className="text-xs text-desk-secondary">
                            <bdi dir="ltr">{entry.newStartDate} → {entry.newEndDate}</bdi>
                            {(entry.complimentaryDays ?? entry.bonusDaysIncluded) > 0 &&
                              <> · +{entry.complimentaryDays ?? entry.bonusDaysIncluded} {ar ? 'يوم إضافي' : 'extra days'}</>}
                          </p>
                          {transfer && <p className="text-xs text-desk-secondary">
                            <bdi>{ar ? transfer.sourceNameAr : transfer.sourceNameEn}</bdi>
                            {' → '}<bdi>{ar ? transfer.recipientNameAr : transfer.recipientNameEn}</bdi>
                          </p>}
                          <p className="text-xs text-desk-muted">
                            {ar ? 'بواسطة' : 'By'} <bdi>{entry.performedByName}</bdi>
                            {entry.receiptNumber && <> · #{entry.receiptNumber}</>}
                          </p>
                          {entry.note && <p className="text-xs text-desk-muted">{entry.note}</p>}
                          {canModifyMembers && !member.planId && transfer?.direction === 'sent' && transfer.id === latestTransfer?.id && (
                            <button type="button" className="desk-control mt-1 text-xs" onClick={() => openTransfer(member, transfer.id)}>
                              <Edit3 className="h-3 w-3" /> {ar ? 'تصحيح المستلم' : 'Correct recipient'}
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {profileTab === 'payments' && canViewBilling && !isTrainer && (
                <section className="space-y-3" data-testid="member-payment-history">
                  <h3 className="text-sm font-semibold">{t.members.paymentHistory}</h3>
                  {!payments.length ? <p className="text-sm text-desk-muted">{ar ? 'لا توجد مدفوعات' : 'No payments yet'}</p> : (
                    <div className="overflow-x-auto rounded-xl border border-desk-line">
                      <table className="desk-table text-sm">
                        <thead><tr className="desk-table-head">
                          <th scope="col" className="p-3 text-start">{ar ? 'رقم الإيصال' : 'Receipt no.'}</th>
                          <th scope="col" className="p-3 text-start">{ar ? 'تاريخ الدفع' : 'Payment date'}</th>
                          <th scope="col" className="p-3 text-start">{t.billing.paymentMethod}</th>
                          <th scope="col" className="p-3 text-start">{ar ? 'المبلغ المدفوع' : 'Amount paid'}</th>
                          <th scope="col" className="p-3 text-start">{t.common.status}</th>
                        </tr></thead>
                        <tbody className="divide-y divide-desk-line">
                          {payments.map((receipt) => (
                            <tr key={receipt.id}>
                              <td className="p-3"><button className="font-medium text-desk-accent hover:underline" type="button"
                                onClick={() => setUpgradedReceipt(receipt)}>#{receipt.receiptNumber}</button></td>
                              <td className="p-3"><bdi dir="ltr">{receipt.createdAt.slice(0, 10)}</bdi></td>
                              <td className="p-3">{formatPaymentBreakdownText(receipt, language)}</td>
                              <td className="p-3">{formatKwd(receipt.paidAmountKwd, language)}</td>
                              <td className="p-3">{receipt.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {profileTab === 'lockers' && (
                <section className="space-y-4" data-testid="member-locker-history">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{ar ? 'الخزائن الحالية' : 'Current lockers'}</h3>
                    {canModifyMembers && canRoleAccessSection(auth.role, 'lockers', rolePermissions) && <button type="button"
                      className="desk-control text-sm" onClick={() => startMemberService({ section: 'lockers', memberId: member.id })}>
                      {assigned.length ? (ar ? 'إدارة الخزانة' : 'Manage locker') : (ar ? 'استئجار خزانة' : 'Rent locker')}
                    </button>}
                  </div>
                  {!assigned.length && <p className="text-sm text-desk-muted">{t.members.noLockerAssigned}</p>}
                  {assigned.map((locker) => (
                    <div key={locker.id} className="rounded-xl border border-desk-line p-3 text-sm">
                      <strong>#{locker.lockerNumber}</strong> · <bdi dir="ltr">{locker.startDate ?? '—'} → {locker.endDate ?? '—'}</bdi>
                    </div>
                  ))}
                  <h3 className="text-sm font-semibold">{ar ? 'سجل الخزائن' : 'Locker history'}</h3>
                  <div className="divide-y divide-desk-line rounded-xl border border-desk-line">
                    {!lockerHistory.length && <p className="p-3 text-sm text-desk-muted">{ar ? 'لا يوجد سجل' : 'No locker history'}</p>}
                    {lockerHistory.map((item) => (
                      <div key={item.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
                        <div>
                          <strong>#{item.lockerNumber}</strong> · {ar
                            ? { assigned: 'تخصيص', renewed: 'تجديد', released: 'إخلاء', maintenance: 'صيانة' }[item.action]
                            : { assigned: 'Assigned', renewed: 'Renewed', released: 'Released', maintenance: 'Maintenance' }[item.action]}
                          <p className="text-xs text-desk-muted"><bdi dir="ltr">{item.startDate} → {item.endDate}</bdi></p>
                        </div>
                        <div className="text-xs text-desk-muted"><bdi dir="ltr">{item.timestamp.slice(0, 10)}</bdi> · {item.performedByName}</div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          );
        })()}
      </ModalDialog>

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
                {ar ? 'الاسم' : 'Name'} <span className="text-red-500">*</span>
              </label>
              <input
                id="m-name-en"
                required
                type="text"
                value={fullNameEn}
                onChange={(e) => {
                  setFullNameAr(nextArabicSuggestion(fullNameEn, e.target.value, fullNameAr));
                  setFullNameEn(e.target.value);
                }}
                className="desk-field w-full"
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
                className="desk-field w-full"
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
                {t.members.phone} <span className="text-red-500">*</span>
              </label>
              <KuwaitPhoneInput id="m-phone" value={phone} onChange={setPhone} required />
              {formErrors.phone && (
                <p className="text-[11px] text-red-500 mt-1">{formErrors.phone}</p>
              )}
            </div>

            <div>
              <label htmlFor="m-civil-id" className="block text-xs font-medium mb-1">
                {t.members.civilId} <span className="text-red-500">*</span>
              </label>
              {editingMember && !canViewUnmaskedCivilId ? (
                <input id="m-civil-id" className="desk-field w-full" value={civilId} readOnly />
              ) : (
                <CivilIdInput id="m-civil-id" value={civilId} onChange={setCivilId}
                  required isInvalid={Boolean(formErrors.civilId)} />
              )}
              {formErrors.civilId && (
                <p className="text-[11px] text-red-500 mt-1">{formErrors.civilId}</p>
              )}
            </div>

            <div>
              <label htmlFor="m-nationality" className="block text-xs font-medium mb-1">
                {t.members.nationality}
              </label>
              <select id="m-nationality" value={nationalityRegion} className="desk-field w-full"
                onChange={(event) => {
                  const region = event.target.value;
                  setNationalityRegion(region);
                  setNationality(region && region !== 'other' ? regionNamesEn.of(region) ?? region : '');
                }}>
                <option value="">{ar ? 'اختر الجنسية' : 'Select nationality'}</option>
                {NATIONALITY_REGIONS.map((region) => (
                  <option key={region} value={region}>{nationalityNames.of(region)}</option>
                ))}
                <option value="other">{ar ? 'أخرى' : 'Other'}</option>
              </select>
              {nationalityRegion === 'other' && (
                <input aria-label={ar ? 'الجنسية الأخرى' : 'Other nationality'} maxLength={80}
                  className="desk-field mt-2 w-full" value={nationality} onChange={(event) => setNationality(event.target.value)} />
              )}
              {formErrors.nationality && <p className="mt-1 text-xs text-red-600">{formErrors.nationality}</p>}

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
                className="desk-field w-full"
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

            {!editingMember && canViewBilling && (
            <div>
              <label htmlFor="m-plan" className="block text-xs font-medium mb-1">
                {t.members.plan}
              </label>
              <select
                id="m-plan"
                value={planId}
                onChange={(e) => handlePlanChange(e.target.value)}
                className="desk-field w-full"
              >
                <option value="">{ar ? 'بدون خطة – تسجيل فقط' : 'No plan — admission only'}</option>
                {plans.filter((p) => p.isActive && (p.genderEligibility === 'both' || p.genderEligibility === gender)).map((p) => (
                  <option key={p.id} value={p.id}>
                    {language === 'ar' ? p.nameAr : p.nameEn} — {formatKwd(p.priceKwd, language)}
                  </option>
                ))}
              </select>
            </div>
            )}

            <div>
              <label htmlFor="m-dob" className="block text-xs font-medium mb-1">
                {t.members.dob}
              </label>
              <input
                id="m-dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="desk-field w-full font-mono"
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
                className="desk-field w-full"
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

            {!editingMember && planId && (
              <div>
                <label htmlFor="m-start" className="mb-1 block text-xs font-medium">{t.members.startDate}</label>
                <input id="m-start" type="date" min={getKuwaitTodayIso()} value={startDate} className="desk-field w-full"
                  onChange={(event) => {
                    const date = event.target.value;
                    setStartDate(date);
                    const plan = plans.find((entry) => entry.id === planId);
                    if (date && plan) setEndDate(calculatePlanPeriod(date, plan).endDate);
                  }} />
              </div>
            )}
            {!editingMember && planId && (
              <div>
                <label htmlFor="m-end" className="block text-xs font-medium mb-1">
                  {t.members.endDate}
                </label>
                <input
                  id="m-end"
                  type="date"
                  value={endDate}
                  readOnly
                  className="desk-field w-full font-mono"
                />
                {formErrors.endDate && <p className="mt-1 text-xs text-red-600">{formErrors.endDate}</p>}
              </div>
            )}
          </div>

          {/* Acquisition & Referral Container: Where did you hear about the gym? */}
          <div
            data-testid="member-referral-container"
            className="rounded-xl border border-desk-line bg-desk-nav p-3.5 space-y-3"
          >
            <div>
              <div className="text-sm font-medium text-desk-secondary">
                {t.members.referralTitle}
              </div>
              <div className="text-xs font-semibold mt-0.5 text-desk-ink">
                {t.members.referralQuestion}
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
                        ? 'border-[#00D9F5] bg-[#00D9F5]/15 text-desk-accent font-semibold'
                        : 'border-desk-line bg-desk-panel text-desk-secondary hover:border-[#00D9F5]/50'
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
                className="desk-field w-full"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-desk-line">
            <button
              type="button"
              onClick={() => setFormModalOpen(false)}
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

      <ModalDialog
        open={Boolean(transferTarget)}
        onClose={() => { if (!transferBusy) setTransferTarget(null); }}
        title={transferCorrectionId ? (ar ? 'تصحيح مستلم العضوية' : 'Correct membership recipient') : t.members.transfer}
        maxWidth="max-w-md"
      >
        {transferTarget && (() => {
          const recipient = members.find((member) => member.id === transferRecipientId);
          const correction = transferTarget.planHistory?.find((entry) => entry.transfer?.id === transferCorrectionId)?.transfer;
          const available = transferQuery.trim()
            ? searchMembersByQuery(members, transferQuery)
              .filter((member) => member.id !== transferTarget.id && member.id !== correction?.recipientId).slice(0, 8)
            : [];
          const eligible = recipient && recipient.status !== 'frozen' && membershipDaysRemaining(recipient, kuwaitToday) === 0;
          return (
            <form className="space-y-4" onSubmit={async (event) => {
              event.preventDefault();
              if (!recipient || !eligible || !transferAccepted || transferBusy) return;
              setTransferBusy(true);
              try {
                const result = await transferMember(transferTarget.id, recipient.id, transferCorrectionId);
                if (!result.ok) {
                  toast.error(result.message);
                  return;
                }
                toast.success(result.message);
                setProfileTab('plan');
                setTransferTarget(null);
              } finally {
                setTransferBusy(false);
              }
            }}>
              <div>
                <label htmlFor="transfer-member-search" className="mb-1 block text-sm font-medium">{t.members.transferToName}</label>
                <input id="transfer-member-search" type="search" className="desk-field w-full" value={transferQuery}
                  placeholder={ar ? 'الاسم أو رقم العضو' : 'Search by name or member number'}
                  disabled={transferBusy}
                  onChange={(event) => { setTransferQuery(event.target.value); setTransferRecipientId(''); setTransferAccepted(false); }} />
              </div>
              {available.length > 0 && (
                <div className="divide-y divide-desk-line rounded-xl border border-desk-line">
                  {available.map((member) => (
                    <button key={member.id} type="button" aria-pressed={member.id === transferRecipientId}
                      disabled={transferBusy} className="block w-full p-2.5 text-start text-sm hover:bg-desk-raised"
                      onClick={() => { setTransferRecipientId(member.id); setTransferAccepted(false); }}>
                      <bdi>{ar ? member.fullNameAr : member.fullNameEn}</bdi> · #{member.memberCode}
                    </button>
                  ))}
                </div>
              )}
              {recipient && (
                <div className="space-y-2 rounded-xl border border-desk-line bg-desk-nav p-3 text-sm">
                  <p className="font-semibold">
                    {ar ? 'هل تريد تأكيد نقل العضوية إلى' : 'Transfer this membership to'} <bdi>{ar ? recipient.fullNameAr : recipient.fullNameEn}</bdi>?
                  </p>
                  <p className="text-xs text-desk-muted">
                    {ar ? 'ينتقل رصيد الأيام المتبقية فقط. تبقى الإيصالات وبيانات الحساب مع أصحابها.'
                      : 'Only the remaining membership days move. Receipts and account details stay with their original members.'}
                  </p>
                  {eligible ? (
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={transferAccepted} disabled={transferBusy}
                        onChange={(event) => setTransferAccepted(event.target.checked)} />
                      {ar ? 'أوافق وأؤكد النقل' : 'I confirm the transfer'}
                    </label>
                  ) : <p className="text-xs text-red-600">{ar ? 'لدى المستلم عضوية سارية' : 'This member already has an active or frozen membership.'}</p>}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" className="desk-control text-sm" disabled={transferBusy} onClick={() => setTransferTarget(null)}>{t.common.cancel}</button>
                <button type="submit" className="desk-primary text-sm" disabled={!eligible || !transferAccepted || transferBusy}>
                  {ar ? 'تأكيد النقل' : 'Confirm transfer'}
                </button>
              </div>
            </form>
          );
        })()}
      </ModalDialog>

      {/* Cancel Membership Confirmation Modal */}
      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          const result = await cancelMember(cancelTarget.id);
          if (!result.ok) {
            toast.error(result.message || (ar ? 'تعذر إلغاء العضوية' : 'Membership could not be cancelled.'));
            return;
          }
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
          <div className="rounded-xl border border-desk-line bg-desk-nav p-3 text-xs">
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
          <div className="rounded-xl border border-desk-line bg-desk-nav p-3 text-xs">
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
          <p className="text-xs text-desk-muted">
            {t.members.exportSubtitle}
          </p>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-desk-nav">
            <button
              type="button"
              onClick={() => setExportScope('all')}
              aria-pressed={exportScope === 'all'}
              className="desk-choice"
            >
              {t.members.exportAll} ({members.length})
            </button>
            <button
              type="button"
              onClick={() => setExportScope('filtered')}
              aria-pressed={exportScope === 'filtered'}
              className="desk-choice"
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
                className="rounded-xl border border-desk-line hover:border-[#00D9F5] bg-desk-nav p-3 text-start transition-colors"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-desk-ink">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#00AEEF] shrink-0" />
                  <span>{opt.label}</span>
                </div>
                <div className="text-[11px] text-desk-muted mt-1">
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
          <p className="text-xs text-desk-muted">
            {t.members.importSubtitle}
          </p>

          <label className="block rounded-2xl border-2 border-dashed border-desk-line hover:border-[#00D9F5] bg-desk-nav p-5 text-center cursor-pointer transition-colors">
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
            <div className="text-xs font-semibold text-desk-ink">
              {importLoading
                ? 'Reading file...'
                : importFileName || t.members.selectFile}
            </div>
            <div className="text-[11px] text-desk-muted mt-1">
              {t.members.selectFileHint}
            </div>
          </label>

          {importResult && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl border border-desk-line p-2.5">
                  <div className="text-[11px] text-slate-500">{t.members.detectedFormat}</div>
                  <div className="font-bold mt-0.5">{importResult.detectedFormat}</div>
                </div>
                <div className="rounded-xl border border-desk-line p-2.5">
                  <div className="text-[11px] text-slate-500">{t.members.validRows}</div>
                  <div className="font-bold font-mono mt-0.5">{importResult.rows.length}</div>
                </div>
                <div className="rounded-xl border border-desk-line p-2.5">
                  <div className="text-[11px] text-slate-500">{t.members.newRecords}</div>
                  <div className="font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {importResult.rows.filter((r) => !r.isDuplicate).length}
                  </div>
                </div>
                <div className="rounded-xl border border-desk-line p-2.5">
                  <div className="text-[11px] text-slate-500">{t.members.duplicateRows}</div>
                  <div className="font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                    {importResult.rows.filter((r) => r.isDuplicate).length}
                  </div>
                </div>
              </div>

              {importResult.rows.length > 0 && (
                <>
                  <div className="rounded-xl border border-desk-line p-3 space-y-2">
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

                  <div className="max-h-60 overflow-auto rounded-xl border border-desk-line">
                    <table className="w-full text-start border-collapse text-[11px]">
                      <thead className="sticky top-0 bg-desk-nav text-desk-secondary">
                        <tr>
                          <th scope="col" className="py-2 px-3 text-start">{t.members.memberCode}</th>
                          <th scope="col" className="py-2 px-3 text-start">{t.members.fullNameEn}</th>
                          <th scope="col" className="py-2 px-3 text-start">{t.members.phone}</th>
                          <th scope="col" className="py-2 px-3 text-start">{t.members.civilId}</th>
                          <th scope="col" className="py-2 px-3 text-start">{t.common.status}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-desk-line">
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
              className="desk-control text-sm"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={!importResult || importResult.rows.length === 0}
              onClick={handleConfirmImport}
              data-testid="confirm-import-members-btn"
              className="desk-primary text-sm disabled:opacity-50"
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
            memberAcademy={academyPrograms.filter((a) =>
              a.enrolledMemberIds.includes(livePrintMember.id)
            )}
            memberReceipts={receipts.filter((r) => r.memberId === livePrintMember.id)}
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
                  className="desk-field w-full"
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
                  className="desk-field w-full"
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
                    className="desk-field w-full font-mono"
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
                  className="desk-field w-full font-mono"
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
                  className="desk-field w-full"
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
                <div className="font-bold text-desk-accent">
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
                <div className="font-mono font-bold text-desk-accent">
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
              <div className="sm:col-span-2 pt-2 border-t border-desk-line grid grid-cols-3 gap-2">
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
                <div className="rounded-xl border border-desk-line bg-desk-nav p-3.5">
                  <PaymentMethodSelector
                    amountKwd={upgradePreview.finalPayableKwd}
                    selectedMethodId={upgradeSelectedPm?.id ?? ''}
                    onSelectMethod={(m) => { setUpgradeSelectedPm(m); if (m.channelBucket !== 'knet') setUpgradeCardBrand(undefined); }}
                    allowSplit={true}
                    isSplit={upgradeIsSplit}
                    onToggleSplit={(split) => setUpgradeIsSplit(split)}
                    splitBreakdown={effectiveUpgradeBreakdown}
                    onChangeSplitBreakdown={(next) => setUpgradeSplitBreakdown(next)}
                  />
                  {effectiveUpgradeBreakdown.knetKwd > 0 && (
                    <KnetCardBrandSelector name="upgrade-knet" value={upgradeCardBrand} onChange={setUpgradeCardBrand} />
                  )}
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
                    className="desk-field w-full"
                  />
                </div>
              </div>
            )}

            {upgradeError && (
              <p data-testid="upgrade-error-msg" className="text-xs text-red-500 font-semibold">
                {upgradeError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-desk-line">
              <button
                type="button"
                disabled={isSubmittingUpgrade}
                onClick={() => setUpgradeTarget(null)}
                className="desk-control text-sm"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                data-testid="confirm-upgrade-plan-btn"
                disabled={!upgradePreview.allowed || !hasPermittedMethod || isSubmittingUpgrade}
                className="desk-primary text-sm disabled:opacity-50"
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
                  className="desk-field w-full font-mono"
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
                  className="desk-field w-full"
                />
              </div>

              {compPreview && compPreview.ok && (
                <div
                  data-testid="comp-days-preview"
                  className="rounded-xl border border-desk-line bg-desk-nav p-3.5 grid grid-cols-2 gap-2.5 text-xs"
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

              <div className="flex justify-end gap-2 pt-3 border-t border-desk-line">
                <button
                  type="button"
                  disabled={submittingComp}
                  onClick={() => setCompTarget(null)}
                  className="desk-control text-sm"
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
