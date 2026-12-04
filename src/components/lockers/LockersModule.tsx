import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Edit3,
  Grid,
  Layers,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Unlock,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { getTranslations } from '../../i18n/translations';
import {
  formatKwd,
  generateBulkLockers,
  lockerNumbersForRange,
  getDefaultPaymentBreakdown,
  getKuwaitTodayIso,
  maskCivilIdWithPermission,
  roundKwd,
  searchMembersByQuery,
  shiftIsoDate,
  validatePaymentBreakdown,
} from '../../lib/gymCalculations';
import { calculateLockerPlanEndDate, findOccupiedLockerForMember, lockerRentalEndDate, memberCanRentLocker } from '../../lib/modules4to10';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type {
  KnetCardBrand,
  LockerSize,
  LockerPlan,
  LockerStatus,
  LockerUnit,
  PaymentBreakdown,
  PaymentMethodConfig,
  Receipt,
} from '../../types/ragnos';
import { ReceiptPreviewModal } from '../billing/ReceiptPreviewModal';
import {
  KnetCardBrandSelector,
  PaymentMethodSelector,
  usePermittedPaymentMethods,
} from '../shared/PaymentMethodSelector';
import { Avatar, ConfirmModal, EmptyState, ModalDialog, StatusText } from '../shared/UiPrimitives';

type LockerTab = 'map' | 'plans' | 'history';

export function LockersModule() {
  const {
    language,
    auth,
    rolePermissions,
    settings,
    lockers,
    lockerPlans,
    lockerAssignments,
    members,
    receipts,
    addLocker,
    setLockerSize,
    addLockersBulk,
    saveLockerPlan,
    deleteLockerPlan,
    assignLockerWithPlanReceipt,
    releaseLocker,
    toggleLockerMaintenance,
    deleteLockers,
    pendingMemberService,
    clearPendingMemberService,
  } = useRagnosStore();
  const t = getTranslations(language);
  const isAr = language === 'ar';
  const canViewUnmaskedCivilId = Boolean(rolePermissions[auth.role]?.canViewUnmaskedCivilId);
  const canManagePlans =
    auth.role === 'master_key' || auth.role === 'admin' || auth.role === 'manager';

  const { defaultMethod, hasPermittedMethod } = usePermittedPaymentMethods();

  const [bookingMemberId, setBookingMemberId] = useState('');
  useEffect(() => {
    if (pendingMemberService?.section !== 'lockers') return;
    const member = members.find((entry) => entry.id === pendingMemberService.memberId);
    if (!member || !memberCanRentLocker(member, getKuwaitTodayIso())) {
      toast.error(isAr ? 'يلزم اشتراك نادي سارٍ لاستئجار خزانة.' : 'Locker rental requires an active gym membership.');
    } else {
      setBookingMemberId(member.id);
    }
    clearPendingMemberService();
  }, [pendingMemberService, members, isAr, clearPendingMemberService]);
  const bookingMember = members.find((member) => member.id === bookingMemberId);
  const currentBooking = bookingMember ? findOccupiedLockerForMember(lockers, bookingMember.id) : undefined;
  const [activeTab, setActiveTab] = useState<LockerTab>('map');
  const [sizeFilter, setSizeFilter] = useState<'all' | LockerSize>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LockerStatus>('all');
  const [lockerSearch, setLockerSearch] = useState('');

  // Assign / Renew Locker Modal
  const [assignTarget, setAssignTarget] = useState<LockerUnit | null>(null);
  const [isRenewalMode, setIsRenewalMode] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [startDate, setStartDate] = useState(getKuwaitTodayIso());
  const [endDate, setEndDate] = useState(calculateLockerPlanEndDate(getKuwaitTodayIso(), 30));
  const [discountKwd, setDiscountKwd] = useState('0');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethodConfig | null>(
    defaultMethod
  );
  const [knetCardBrand, setKnetCardBrand] = useState<KnetCardBrand>();
  const [isSplitPayment, setIsSplitPayment] = useState(false);
  const [splitBreakdown, setSplitBreakdown] = useState<PaymentBreakdown>(
    getDefaultPaymentBreakdown('knet', 0)
  );
  const [lockerRemarks, setLockerRemarks] = useState('');
  const assignmentInFlight = useRef(false);
  const assignmentKey = useRef('');
  const [isAssigning, setIsAssigning] = useState(false);

  // Occupied / Maintenance Locker Detail Modal
  const [detailTarget, setDetailTarget] = useState<LockerUnit | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);

  // Locker Plan Add / Edit Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<LockerPlan | null>(null);
  const [planNameEn, setPlanNameEn] = useState('');
  const [planNameAr, setPlanNameAr] = useState('');
  const [planSize, setPlanSize] = useState<LockerSize>('small');
  const [planDurationDays, setPlanDurationDays] = useState('30');
  const [planFeeKwd, setPlanFeeKwd] = useState('5.000');
  const [planActive, setPlanActive] = useState(true);

  // Add single / bulk lockers
  const [addOpen, setAddOpen] = useState(false);
  const [newNumber, setNewNumber] = useState('');
  const [newSize, setNewSize] = useState<LockerSize>('small');
  const [newFee, setNewFee] = useState('5.000');
  const [newDeposit, setNewDeposit] = useState('5.000');

  const [bulkMode, setBulkMode] = useState<'add' | 'delete' | null>(null);
  const [bulkPrefix, setBulkPrefix] = useState('M-');
  const [bulkStartIndex, setBulkStartIndex] = useState('101');
  const [bulkEndIndex, setBulkEndIndex] = useState('120');
  const [bulkPadLength, setBulkPadLength] = useState('3');
  const [bulkSize, setBulkSize] = useState<LockerSize>('small');
  const [bulkFee, setBulkFee] = useState('5.000');
  const [bulkDeposit, setBulkDeposit] = useState('5.000');

  const [confirmReleaseTarget, setConfirmReleaseTarget] = useState<LockerUnit | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<LockerUnit[]>([]);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const activePlans = useMemo(() => lockerPlans.filter((plan) => plan.isActive &&
    (!assignTarget || (plan.size ?? 'small') === (assignTarget.size ?? 'small'))), [lockerPlans, assignTarget]);
  const selectedPlan = useMemo(
    () => activePlans.find((p) => p.id === selectedPlanId) ?? activePlans[0] ?? null,
    [lockerPlans, selectedPlanId, activePlans]
  );

  const memberMap = useMemo(() => {
    const map = new Map<string, (typeof members)[number]>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const filteredLockers = useMemo(() => {
    const q = lockerSearch.trim().toLowerCase();
    const matchedMemberIds = q
      ? new Set(searchMembersByQuery(members, lockerSearch).map((m) => m.id))
      : null;

    return lockers.filter((l) => {
      if (sizeFilter !== 'all' && (l.size ?? 'small') !== sizeFilter) return false;
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (q) {
        if (l.lockerNumber.toLowerCase().includes(q)) return true;
        if (l.assignedMemberId && matchedMemberIds?.has(l.assignedMemberId)) return true;
        return false;
      }
      return true;
    });
  }, [lockers, members, sizeFilter, statusFilter, lockerSearch]);

  const availableCount = lockers.filter((l) => l.status === 'available').length;
  const occupiedCount = lockers.filter((l) => l.status === 'occupied').length;
  const maintenanceCount = lockers.filter((l) => l.status === 'maintenance').length;

  const assignableMembers = useMemo(() => {
    const list = members.filter((member) => {
      if (!memberCanRentLocker(member, getKuwaitTodayIso())) return false;
      if (isRenewalMode) return member.id === assignTarget?.assignedMemberId;
      return member.gender === assignTarget?.gender && !findOccupiedLockerForMember(lockers, member.id);
    });
    return searchMembersByQuery(list, memberSearch);
  }, [members, lockers, assignTarget, isRenewalMode, memberSearch]);

  const bulkRange = {
    prefix: bulkPrefix, startIndex: Number(bulkStartIndex), endIndex: Number(bulkEndIndex), padLength: Number(bulkPadLength),
  };
  const generatedRange = lockerNumbersForRange(bulkRange);
  const rangeNumbers = new Set(generatedRange.numbers);
  const rangeLockers = bulkMode === 'delete' ? lockers.filter((locker) => rangeNumbers.has(locker.lockerNumber.toUpperCase())) : [];
  const occupiedInRange = rangeLockers.filter((locker) => locker.status === 'occupied').length;
  const removableLockers = rangeLockers.filter((locker) => locker.status !== 'occupied');
  const bulkPreview = generateBulkLockers({
    ...bulkRange, gender: 'men', size: bulkSize, monthlyFeeKwd: Number(bulkFee),
    depositKwd: Number(bulkDeposit), existingNumbers: lockers.map((locker) => locker.lockerNumber),
  });

  async function removeLockers(targets: LockerUnit[]) {
    setDeleteBusy(true);
    try {
      const result = await deleteLockers(targets.map((locker) => locker.id));
      if (!result.ok) {
        toast.error(result.error ?? (isAr ? 'تعذر حذف الخزائن' : 'Lockers could not be removed.'));
        return;
      }
      if (result.removed.length) {
        toast.success(isAr ? `تم حذف ${result.removed.length} خزانة` : `Removed ${result.removed.length} locker(s).`);
        setBulkMode(null);
        setAssignTarget(null);
        setDetailTarget(null);
      }
      if (result.removed.length < targets.length) {
        toast.info(isAr ? 'تم تجاوز الخزائن المحجوزة أو غير الموجودة.' : 'Booked or missing lockers were skipped.');
      }
    } finally {
      setDeleteBusy(false);
    }
  }

  const openAssignModal = (locker: LockerUnit, renewal = false) => {
    const defaultPlan = lockerPlans.find((plan) => plan.isActive &&
      (plan.size ?? 'small') === (locker.size ?? 'small'));
    const today = getKuwaitTodayIso();
    const baseStart = renewal && locker.endDate && locker.endDate >= today ? shiftIsoDate(locker.endDate, 1) : today;
    const compatible = members.filter((member) => member.gender === locker.gender &&
      memberCanRentLocker(member, today) && !findOccupiedLockerForMember(lockers, member.id));
    assignmentKey.current = crypto.randomUUID();

    setAssignTarget(locker);
    setIsRenewalMode(renewal);
    setMemberSearch('');
    setSelectedMemberId(
      renewal && locker.assignedMemberId
        ? locker.assignedMemberId
        : compatible.find((member) => member.id === bookingMemberId)?.id ?? (bookingMemberId ? '' : compatible[0]?.id ?? '')
    );
    setSelectedPlanId(defaultPlan?.id ?? '');
    setStartDate(baseStart);
    setEndDate(defaultPlan ? lockerRentalEndDate(baseStart, defaultPlan) : calculateLockerPlanEndDate(baseStart, 30));
    setDiscountKwd('0');
    setLockerRemarks('');
    setIsSplitPayment(false);
    setKnetCardBrand(undefined);
    setSelectedPaymentMethod(defaultMethod);
    setSplitBreakdown(
      getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', (defaultPlan?.feeKwd ?? 0) + (renewal ? 0 : defaultPlan?.depositKwd ?? 0))
    );
  };

  const handlePlanChange = (nextPlanId: string) => {
    setSelectedPlanId(nextPlanId);
    const p = lockerPlans.find((item) => item.id === nextPlanId);
    if (p) {
      setEndDate(lockerRentalEndDate(startDate, p));
      const disc = roundKwd(Math.max(0, Math.min(p.feeKwd, Number(discountKwd) || 0)));
      setSplitBreakdown(
        getDefaultPaymentBreakdown(
          selectedPaymentMethod?.channelBucket ?? 'knet',
          roundKwd(Math.max(0, p.feeKwd - disc) + (isRenewalMode ? 0 : p.depositKwd ?? 0))
        )
      );
    }
  };

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    if (selectedPlan) {
      setEndDate(lockerRentalEndDate(nextStart, selectedPlan));
    }
  };

  const grossFee = selectedPlan?.feeKwd ?? 0;
  const numericDiscount = roundKwd(Math.max(0, Math.min(grossFee, Number(discountKwd) || 0)));
  const insuranceDeposit = isRenewalMode ? 0 : selectedPlan?.depositKwd ?? 0;
  const netPayableKwd = roundKwd(Math.max(0, grossFee - numericDiscount) + insuranceDeposit);
  const paymentBreakdown = isSplitPayment ? splitBreakdown
    : getDefaultPaymentBreakdown(selectedPaymentMethod?.channelBucket ?? 'knet', netPayableKwd);

  const handleConfirmAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (assignmentInFlight.current) return;
    if (!assignTarget || !selectedMemberId || !selectedPlan) {
      toast.error(isAr ? 'اختر العضو وخطة الخزانة.' : 'Select a member and a locker plan.');
      return;
    }
    if (!assignableMembers.some((member) => member.id === selectedMemberId)) {
      toast.error(isAr ? 'يلزم اشتراك نادي سارٍ لاستئجار خزانة.' : 'Locker rental requires an active gym membership.');
      return;
    }
    if (paymentBreakdown.knetKwd > 0 && !knetCardBrand) {
      toast.error(isAr ? 'اختر نوع بطاقة كي نت.' : 'Select Mastercard or Visa for KNET.');
      return;
    }
    const otherLocker = findOccupiedLockerForMember(lockers, selectedMemberId, assignTarget.id);
    if (otherLocker) {
      toast.error(isAr
        ? `العضو لديه بالفعل الخزانة ${otherLocker.lockerNumber}. أخلها أو جدّدها أولاً.`
        : `This member already has locker ${otherLocker.lockerNumber}. Release or renew it first.`);
      return;
    }
    if (!hasPermittedMethod || !selectedPaymentMethod) {
      toast.error(
        isAr
          ? 'لا توجد وسيلة دفع مسموحة لحسابك.'
          : 'No enabled payment method is permitted for your account.'
      );
      return;
    }
    if (isSplitPayment) {
      const check = validatePaymentBreakdown(netPayableKwd, splitBreakdown);
      if (!check.valid) {
        toast.error(t.billing.paymentMismatchError);
        return;
      }
    }

    assignmentInFlight.current = true;
    setIsAssigning(true);
    try {
      const res = await assignLockerWithPlanReceipt({
        lockerId: assignTarget.id,
        memberId: selectedMemberId,
        lockerPlanId: selectedPlan.id,
        startDate,
        endDate,
        discountKwd: numericDiscount,
        paymentMethodId: selectedPaymentMethod.id,
        paymentMethod: isSplitPayment ? 'split' : selectedPaymentMethod.channelBucket,
        paymentMethodLabelEn: isSplitPayment ? 'Split Payment' : selectedPaymentMethod.nameEn,
        paymentMethodLabelAr: isSplitPayment ? 'دفع مقسّم' : selectedPaymentMethod.nameAr,
        paymentBreakdown,
        knetCardBrand: paymentBreakdown.knetKwd > 0 ? knetCardBrand : undefined,
        format: settings.defaultReceiptFormat,
        isRenewal: isRenewalMode,
        idempotencyKey: assignmentKey.current,
        remarks: lockerRemarks.trim() || undefined,
      });

      if (!res.ok) {
        toast.error(res.error || 'Could not assign locker.');
        return;
      }
      toast.success(
        isAr
          ? `تم ${isRenewalMode ? 'تجديد' : 'تخصيص'} الخزانة ${assignTarget.lockerNumber} وإصدار الإيصال #${res.receipt?.receiptNumber ?? ''}`
          : `${isRenewalMode ? 'Renewed' : 'Assigned'} locker ${assignTarget.lockerNumber} · Receipt #${res.receipt?.receiptNumber ?? ''}`
      );
      setAssignTarget(null);
      setDetailTarget(null);
      if (res.receipt) {
        setPreviewReceipt(res.receipt);
      }
    } finally {
      assignmentInFlight.current = false;
      setIsAssigning(false);
    }
  };

  const openReceiptById = (receiptId?: string, receiptNumber?: string) => {
    const found =
      (receiptId && receipts.find((r) => r.id === receiptId)) ||
      (receiptNumber && receipts.find((r) => r.receiptNumber === receiptNumber));
    if (found) {
      setPreviewReceipt(found);
    } else {
      toast.error(isAr ? 'الإيصال المرتبط غير موجود.' : 'Linked locker receipt not found.');
    }
  };

  const openAddPlan = () => {
    setEditingPlan(null);
    setPlanNameEn('');
    setPlanNameAr('');
    setPlanSize('small');
    setPlanDurationDays('30');
    setPlanFeeKwd('5.000');
    setPlanActive(true);
    setPlanModalOpen(true);
  };

  const openEditPlan = (p: LockerPlan) => {
    setEditingPlan(p);
    setPlanNameEn(p.nameEn);
    setPlanNameAr(p.nameAr);
    setPlanSize(p.size ?? 'small');
    setPlanDurationDays(String(p.durationDays));
    setPlanFeeKwd(p.feeKwd.toFixed(3));
    setPlanActive(p.isActive);
    setPlanModalOpen(true);
  };

  const handleSavePlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!planNameEn.trim()) {
      toast.error(isAr ? 'أدخل اسم خطة الخزانة.' : 'Enter a locker plan name.');
      return;
    }
    saveLockerPlan({
      id: editingPlan?.id,
      nameEn: planNameEn.trim(),
      nameAr: planNameAr.trim() || planNameEn.trim(),
      durationDays: Math.max(1, Math.round(Number(planDurationDays) || 30)),
      feeKwd: roundKwd(Math.max(0, Number(planFeeKwd) || 0)),
      size: planSize, durationMonths: editingPlan?.durationDays === Number(planDurationDays) ? editingPlan.durationMonths : undefined,
      depositKwd: 5,
      isActive: planActive,
    });
    toast.success(isAr ? 'تم حفظ خطة الخزانة' : 'Locker plan saved');
    setPlanModalOpen(false);
  };

  const handleAddSingleLocker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNumber.trim()) return;
    const result = await addLocker({
      lockerNumber: newNumber.trim(),
      gender: 'men',
      zone: 'Men Section',
      size: newSize,
      monthlyFeeKwd: Number(newFee) || 5,
      depositKwd: Number(newDeposit) || 0,
    });
    if (!result.ok) {
      toast.error(result.error ?? (isAr ? 'تعذر حفظ الخزانة' : 'Locker could not be saved.'));
      return;
    }
    toast.success(t.lockers.addLocker);
    setAddOpen(false);
    setNewNumber('');
  };

  const handleBulkSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkMode === 'delete') {
      if (!deleteBusy && removableLockers.length > 0) setDeleteTargets(removableLockers);
      return;
    }
    const res = await addLockersBulk({
      ...bulkRange,
      gender: 'men',
      size: bulkSize,
      monthlyFeeKwd: Number(bulkFee) || 5,
      depositKwd: Number(bulkDeposit) || 0,
    });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`${res.addedCount} ${t.lockers.bulkAddedMsg}`);
    setBulkMode(null);
  };

  const activeDetailLocker = detailTarget
    ? lockers.find((l) => l.id === detailTarget.id) ?? detailTarget
    : null;
  const activeDetailMember = activeDetailLocker?.assignedMemberId
    ? memberMap.get(activeDetailLocker.assignedMemberId)
    : undefined;

  return (
    <div className="space-y-6" data-testid="lockers-module">
      {/* Header */}
      <div className="desk-module-header">
        <div>
          <h1 className="desk-heading">{t.lockers.title}</h1>
          <p className="desk-caption tabular-nums">
            {lockers.length} {isAr ? 'خزانة مهيأة' : 'lockers'} ·{' '}
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
              {availableCount} {isAr ? 'متاحة' : 'Available'}
            </span>{' '}
            ·{' '}
            <span className="text-rose-600 dark:text-rose-400 font-semibold">
              {occupiedCount} {isAr ? 'محجوزة' : 'Booked'}
            </span>{' '}
            ·{' '}
            <span className="text-orange-600 dark:text-orange-400 font-semibold">
              {maintenanceCount} {isAr ? 'صيانة' : 'Maintenance'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBulkMode('add')}
            data-testid="bulk-add-lockers-btn"
            className="desk-control text-sm"
          >
            <Layers className="h-4 w-4" />
            <span>{t.lockers.bulkAddBtn}</span>
          </button>
          {canManagePlans && <button type="button" onClick={() => setBulkMode('delete')}
            className="desk-control text-sm" data-testid="bulk-delete-lockers-btn" disabled={deleteBusy}>
            <Trash2 size={16} /> {isAr ? 'حذف عدة خزائن' : 'Bulk remove'}
          </button>}

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            data-testid="add-locker-btn"
            className="desk-primary text-sm whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{t.lockers.addLocker}</span>
          </button>
        </div>
      </div>

      {bookingMember && <div className="desk-panel flex flex-wrap items-center gap-3 p-3 text-sm">
        <p><strong><bdi>{isAr ? bookingMember.fullNameAr : bookingMember.fullNameEn}</bdi></strong>{' · '}
          {currentBooking ? (isAr ? 'الخزانة الحالية' : 'Current locker') :
            (isAr ? 'اختر خزانة متاحة' : 'Select an available locker')}</p>
        {currentBooking && <button type="button" className="desk-control" onClick={() => setDetailTarget(currentBooking)}>
          <bdi>#{currentBooking.lockerNumber}</bdi>
        </button>}
        <button type="button" className="desk-control" onClick={() => setBookingMemberId('')}>{t.common.cancel}</button>
      </div>}

      {/* Module Tabs */}
      <div className="desk-choices w-fit">
        {(
          [
            { id: 'map', label: isAr ? `خريطة الخزائن (${lockers.length})` : `Locker map (${lockers.length})`, icon: Grid },
            { id: 'plans', label: isAr ? `خطط الخزائن (${lockerPlans.length})` : `Locker plans (${lockerPlans.length})`, icon: Tag },
            { id: 'history', label: isAr ? 'سجل التخصيصات' : 'Assignment history', icon: ClipboardList },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            data-testid={`lockers-tab-${id}`}
            aria-pressed={activeTab === id}
            className="desk-choice"
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: VISUAL LOCKER MAP (All 100 configured boxes rendered directly) */}
      {activeTab === 'map' && (
        <div className="space-y-4">
          {/* Legend + Filters */}
          <div className="desk-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="desk-choices">
                  {(
                    [
                      ['all', isAr ? 'كل الأحجام' : 'All sizes'],
                      ['small', isAr ? 'صغيرة' : 'Small'],
                      ['big', isAr ? 'كبيرة' : 'Big'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSizeFilter(val)}
                      aria-pressed={sizeFilter === val}
                      className="desk-choice"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="desk-choices">
                  {(
                    [
                      ['all', t.common.all],
                      ['available', isAr ? 'متاحة' : 'Available'],
                      ['occupied', isAr ? 'محجوزة' : 'Booked'],
                      ['maintenance', isAr ? 'صيانة' : 'Maintenance'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      aria-pressed={statusFilter === val}
                      className="desk-choice"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={lockerSearch}
                  onChange={(e) => setLockerSearch(e.target.value)}
                  data-testid="locker-search-input"
                  placeholder={t.lockers.searchPlaceholder}
                  aria-label={t.lockers.searchPlaceholder}
                  className="desk-field w-full ps-9 pe-3"
                />
              </div>
            </div>

            {/* Color + Text Status Legend */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-desk-line text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-2 text-desk-secondary">
                  <span className="inline-block size-2 rounded-full bg-emerald-600" />
                  {isAr ? 'متاحة — قابلة للتخصيص' : 'Available to assign'}
                </span>
                <span className="inline-flex items-center gap-2 text-desk-secondary">
                  <span className="inline-block size-2 rounded-full bg-rose-600" />
                  {isAr ? 'محجوزة — عرض التفاصيل / منع التداخل' : 'Booked'}
                </span>
                <span className="inline-flex items-center gap-2 text-desk-secondary">
                  <span className="inline-block size-2 rounded-full bg-amber-600" />
                  {isAr ? 'صيانة — محظورة مؤقتاً' : 'Under maintenance'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-desk-muted">
                {isAr
                  ? `عرض ${filteredLockers.length} من ${lockers.length} خزانة`
                  : `Showing ${filteredLockers.length} of ${lockers.length} lockers`}
              </span>
            </div>
          </div>

          {/* 100-Box Locker map Grid */}
          {filteredLockers.length === 0 ? (
            <div className="desk-panel">
              <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
            </div>
          ) : (
            <div
              data-testid="locker-visual-map"
              className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2"
            >
              {filteredLockers.map((locker) => {
                const assignedMember = locker.assignedMemberId
                  ? memberMap.get(locker.assignedMemberId)
                  : undefined;

                const statusText =
                  locker.status === 'available'
                    ? isAr
                      ? 'متاحة'
                      : 'Available'
                    : locker.status === 'occupied'
                      ? isAr
                        ? 'محجوزة'
                        : 'Booked'
                      : isAr
                        ? 'صيانة'
                        : 'Maintenance';

                return (
                  <button
                    key={locker.id}
                    type="button"
                    data-testid={`locker-box-${locker.lockerNumber}`}
                    data-locker-status={locker.status}
                    data-locker-size={locker.size ?? 'small'}
                    onClick={() => {
                      if (locker.status === 'available') {
                        openAssignModal(locker, false);
                      } else {
                        setDetailTarget(locker);
                      }
                    }}
                    className={`flex min-h-24 flex-col justify-between rounded-xl px-3 py-3 text-start text-white transition-colors ${
                      locker.status === 'available' ? 'bg-emerald-700 hover:bg-emerald-800'
                      : locker.status === 'occupied' ? 'bg-red-700 hover:bg-red-800' : 'bg-orange-700 hover:bg-orange-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <bdi dir="ltr" className="font-mono text-xs font-medium tabular-nums text-white">
                        {locker.lockerNumber}
                      </bdi>
                      {locker.status === 'available' ? (
                        <Unlock size={16} strokeWidth={1.5} className="shrink-0 text-white" />
                      ) : locker.status === 'occupied' ? (
                        <Lock size={16} strokeWidth={1.5} className="shrink-0 text-white" />
                      ) : (
                        <Wrench size={16} strokeWidth={1.5} className="shrink-0 text-white" />
                      )}
                    </div>

                    <div className="mt-2 w-full">
                      <div className="break-words text-xs text-white">
                        {statusText} · {locker.size === 'big' ? (isAr ? 'كبيرة' : 'Big') : (isAr ? 'صغيرة' : 'Small')}
                      </div>
                      {locker.status === 'occupied' && assignedMember && (
                        <div className="mt-1 truncate text-xs text-white" title={isAr ? assignedMember.fullNameAr : assignedMember.fullNameEn}>
                          <bdi dir="ltr">#{assignedMember.memberCode}</bdi>{' '}
                          <bdi>{isAr ? assignedMember.fullNameAr : assignedMember.fullNameEn}</bdi>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LOCKER PLANS */}
      {activeTab === 'plans' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-desk-muted">
              {isAr
                ? 'إدارة خطط إيجار الخزائن (المدة، الرسوم بالدينار الكويتي، وحالة التفعيل).'
                : 'Configure reusable locker rental plans with duration, KWD fee, and active status.'}
            </p>
            {canManagePlans && (
              <button
                type="button"
                onClick={openAddPlan}
                data-testid="add-locker-plan-btn"
                className="desk-primary text-sm"
              >
                <Plus className="w-4 h-4" />
                <span>{isAr ? 'إضافة خطة خزانة' : 'Add Locker Plan'}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {lockerPlans.map((plan) => (
              <div
                key={plan.id}
                className={`rounded-2xl border p-5 bg-desk-panel flex flex-col justify-between gap-4 ${
                  plan.isActive
                    ? 'border-desk-line'
                    : 'border-desk-line opacity-65'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-desk-ink">
                      {isAr ? plan.nameAr : plan.nameEn}
                    </h3>
                    <p className="text-xs text-desk-muted mt-0.5">
                      {plan.durationDays} {isAr ? 'يوم' : 'days'}
                    </p>
                  </div>
                  <StatusText
                    status={plan.isActive ? 'success' : 'neutral'}
                    label={plan.isActive ? (isAr ? 'نشطة' : 'Active') : isAr ? 'غير نشطة' : 'Inactive'}
                  />
                </div>

                <div className="text-2xl font-extrabold font-mono text-[#00AEEF] tabular-nums">
                  {formatKwd(plan.feeKwd, language)}
                </div>

                {canManagePlans && (
                  <div className="flex items-center gap-2 pt-3 border-t border-desk-line">
                    <button
                      type="button"
                      onClick={() => openEditPlan(plan)}
                      className="desk-control text-sm flex-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{t.common.edit}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        saveLockerPlan({
                          ...plan,
                          isActive: !plan.isActive,
                        })
                      }
                      className="desk-control text-sm"
                    >
                      {plan.isActive ? (isAr ? 'تعطيل' : 'Disable') : isAr ? 'تفعيل' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteLockerPlan(plan.id);
                        toast.success(isAr ? 'تم حذف خطة الخزانة' : 'Locker plan deleted');
                      }}
                      aria-label={`Delete ${plan.nameEn}`}
                      className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: ASSIGNMENT HISTORY */}
      {activeTab === 'history' && (
        <div className="desk-panel overflow-hidden">
          {lockerAssignments.length === 0 ? (
            <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
          ) : (
            <div className="overflow-x-auto">
              <table className="desk-table">
                <thead>
                  <tr className="desk-table-head">
                    <th scope="col" className="py-3 px-4 text-start">{t.lockers.lockerNo}</th>
                    <th scope="col" className="py-3 px-4 text-start">{t.billing.member}</th>
                    <th scope="col" className="py-3 px-4 text-start">{isAr ? 'الخطة' : 'Plan'}</th>
                    <th scope="col" className="py-3 px-4 text-start">{isAr ? 'فترة الإيجار' : 'Rental Dates'}</th>
                    <th scope="col" className="py-3 px-4 text-end">{isAr ? 'المدفوع' : 'Paid'}</th>
                    <th scope="col" className="py-3 px-4 text-start">{isAr ? 'الإجراء' : 'Action'}</th>
                    <th scope="col" className="py-3 px-4 text-end">{isAr ? 'الإيصال' : 'Receipt'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-desk-line">
                  {lockerAssignments.map((row) => (
                    <tr key={row.id} className="hover:bg-desk-raised">
                      <td className="py-3 px-4 font-mono font-bold text-[#00AEEF]">
                        {row.lockerNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-desk-ink">
                          {isAr ? row.memberNameAr : row.memberNameEn}
                        </div>
                        {row.memberCode && (
                          <div className="text-[11px] font-mono text-slate-500">#{row.memberCode}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">{isAr ? row.planNameAr : row.planNameEn}</td>
                      <td className="py-3 px-4 font-mono text-[11px]">
                        {row.startDate} → {row.endDate}
                      </td>
                      <td className="py-3 px-4 text-end font-mono font-semibold">
                        {formatKwd(row.paidKwd, language)}
                        <div className="text-[10px] font-sans font-normal text-slate-500">
                          {isAr ? row.paymentMethodLabelAr : row.paymentMethodLabelEn}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-desk-secondary">
                          {row.action.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-end">
                        {row.receiptId ? (
                          <button
                            type="button"
                            onClick={() => openReceiptById(row.receiptId, row.receiptNumber)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-desk-line hover:border-[#00D9F5] text-[11px] font-semibold"
                          >
                            <Printer className="w-3 h-3 text-[#00AEEF]" />
                            <span>#{row.receiptNumber}</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ASSIGN / RENEW LOCKER MODAL (Linked Locker Plan + Receipt) */}
      <ModalDialog
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={
          isRenewalMode
            ? `${isAr ? 'تجديد الخزانة' : 'Renew Locker'} · ${assignTarget?.lockerNumber ?? ''}`
            : `${t.lockers.assign} · ${assignTarget?.lockerNumber ?? ''}`
        }
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleConfirmAssignment} className="space-y-4">
          {assignTarget && !isRenewalMode && canManagePlans && <label className="flex flex-wrap items-center gap-2 text-sm">
            {isAr ? 'حجم الخزانة' : 'Locker size'}
            <select className="desk-field" value={assignTarget.size ?? 'small'} disabled={isAssigning}
              onChange={async (event) => {
                const size = event.target.value as LockerSize;
                const result = await setLockerSize(assignTarget.id, size);
                if (result.ok) openAssignModal({ ...assignTarget, size });
                else toast.error(result.error || 'Locker size could not be changed.');
              }}>
              <option value="small">{isAr ? 'صغيرة' : 'Small'}</option>
              <option value="big">{isAr ? 'كبيرة' : 'Big'}</option>
            </select>
          </label>}

          {/* Member Picker */}
          <div>
            <label htmlFor="loc-member-search" className="block text-xs font-semibold mb-1">
              {t.lockers.quickMemberSearch}
            </label>
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                id="loc-member-search"
                type="search"
                value={memberSearch}
                disabled={isRenewalMode}
                onChange={(e) => {
                  const val = e.target.value;
                  setMemberSearch(val);
                  const eligible = members.filter((member) => memberCanRentLocker(member, getKuwaitTodayIso()) && member.gender === assignTarget?.gender &&
                    !findOccupiedLockerForMember(lockers, member.id));
                  setSelectedMemberId(searchMembersByQuery(eligible, val)[0]?.id ?? '');
                }}
                data-testid="locker-member-search"
                placeholder={t.lockers.quickMemberSearch}
                className="desk-field w-full ps-9 pe-3 disabled:opacity-60"
              />
            </div>

            <div className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-desk-line divide-y divide-desk-line">
              {assignableMembers.map((m) => {
                const isSelected = m.id === selectedMemberId;
                if (isRenewalMode && !isSelected) return null;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => !isRenewalMode && setSelectedMemberId(m.id)}
                    data-testid={`locker-pick-member-${m.memberCode}`}
                    className={`w-full px-3 py-2 text-start flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-[#00AEEF]/15 border-s-2 border-[#00AEEF]'
                        : 'hover:bg-desk-raised'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        src={m.photoUrl}
                        name={isAr ? m.fullNameAr : m.fullNameEn}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {isAr ? m.fullNameAr : m.fullNameEn}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          #{m.memberCode} · {m.phone}
                          {m.civilId
                            ? ` · ${maskCivilIdWithPermission(m.civilId, auth.role, canViewUnmaskedCivilId)}`
                            : ''}
                        </div>
                      </div>
                    </div>
                    {isSelected && <UserCheck className="h-4 w-4 text-[#00AEEF] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Locker Plan Selection */}
          <div>
            <label htmlFor="loc-plan-select" className="block text-xs font-semibold mb-1">
              {isAr ? 'خطة الخزانة *' : 'Locker Plan *'}
            </label>
            <select
              id="loc-plan-select"
              value={selectedPlan?.id ?? ''}
              onChange={(e) => handlePlanChange(e.target.value)}
              data-testid="locker-plan-select"
              className="desk-field w-full font-semibold"
            >
              {activePlans.map((p) => (
                <option key={p.id} value={p.id}>
                  {isAr ? p.nameAr : p.nameEn} — {p.durationDays} {isAr ? 'يوم' : 'days'} —{' '}
                  {formatKwd(p.feeKwd, language)}
                </option>
              ))}
            </select>
          </div>

          {/* Dates & Discount */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="loc-start" className="block text-xs font-medium mb-1">
                {t.members.startDate}
              </label>
              <input
                id="loc-start"
                type="date"
                value={startDate}
                onChange={(e) => handleStartDateChange(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="loc-end" className="block text-xs font-medium mb-1">
                {t.members.endDate}
              </label>
              <input
                id="loc-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                readOnly={Boolean(selectedPlan?.durationMonths)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="loc-discount" className="block text-xs font-medium mb-1">
                {isAr ? 'الخصم (د.ك)' : 'Discount (KWD)'}
              </label>
              <input
                id="loc-discount"
                type="number"
                min="0"
                max={grossFee}
                step="0.001"
                value={discountKwd}
                onChange={(e) => setDiscountKwd(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
          </div>

          {/* Summary Box */}
          <div className="rounded-xl border border-[#00AEEF]/30 bg-[#00AEEF]/5 p-3.5 text-xs flex items-center justify-between">
            <div>
              <div className="font-bold text-desk-ink">
                {isAr ? 'إجمالي رسوم الخزانة (إيصال مرتبط)' : 'Locker Rental Payable (Linked Receipt)'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {isAr ? 'الرسوم:' : 'Fee:'} {formatKwd(grossFee, language)} ·{' '}
                {isAr ? 'الخصم:' : 'Discount:'} {formatKwd(numericDiscount, language)}
                {insuranceDeposit > 0 && <> · {isAr ? 'التأمين' : 'Insurance deposit'} {formatKwd(insuranceDeposit, language)}</>}
              </div>
            </div>
            <div className="text-lg font-extrabold font-mono text-[#00AEEF]">
              {formatKwd(netPayableKwd, language)}
            </div>
          </div>

          {/* Payment Method Selector */}
          <PaymentMethodSelector
            amountKwd={netPayableKwd}
            selectedMethodId={selectedPaymentMethod?.id ?? ''}
            onSelectMethod={(m) => { setSelectedPaymentMethod(m); if (m.channelBucket !== 'knet') setKnetCardBrand(undefined); }}
            allowSplit
            isSplit={isSplitPayment}
            onToggleSplit={setIsSplitPayment}
            splitBreakdown={splitBreakdown}
            onChangeSplitBreakdown={setSplitBreakdown}
          />
          {paymentBreakdown.knetKwd > 0 && (
            <KnetCardBrandSelector name="locker-knet" value={knetCardBrand} onChange={setKnetCardBrand} />
          )}

          <div>
            <label htmlFor="loc-remarks" className="block text-xs font-medium mb-1">
              {t.billing.remarks}
            </label>
            <input
              id="loc-remarks"
              data-testid="locker-remarks-input"
              type="text"
              maxLength={500}
              value={lockerRemarks}
              onChange={(e) => setLockerRemarks(e.target.value)}
              placeholder={t.billing.remarksPlaceholder}
              className="desk-field w-full"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-desk-line">
            {canManagePlans && assignTarget && !isRenewalMode && <button
              type="button" className="desk-control me-auto text-red-600" disabled={isAssigning || deleteBusy}
              onClick={() => setDeleteTargets([assignTarget])}>
              <Trash2 size={16} /> {t.lockers.deleteLocker}
            </button>}
            <button
              type="button"
              onClick={() => setAssignTarget(null)}
              className="desk-control text-sm"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={!selectedMemberId || !selectedPlan || !hasPermittedMethod || isAssigning ||
                (paymentBreakdown.knetKwd > 0 && !knetCardBrand)}
              data-testid="confirm-assign-locker-btn"
              className="desk-primary text-sm disabled:opacity-40"
            >
              {isAssigning
                ? isAr
                  ? 'جاري الحفظ...'
                  : 'Saving...'
                : isAr
                  ? 'تأكيد وإصدار الإيصال'
                  : 'Confirm & Issue Receipt'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* OCCUPIED / MAINTENANCE DETAIL MODAL */}
      <ModalDialog
        open={Boolean(activeDetailLocker)}
        onClose={() => setDetailTarget(null)}
        title={`${isAr ? 'تفاصيل الخزانة' : 'Locker Details'} · ${activeDetailLocker?.lockerNumber ?? ''}`}
        maxWidth="max-w-md"
      >
        {activeDetailLocker && (
          <div className="space-y-4 text-xs">
            {activeDetailLocker.status === 'maintenance' ? (
              <div className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-4 space-y-2">
                <div className="flex items-center gap-2 font-bold text-orange-800 dark:text-orange-200">
                  <Wrench className="w-4 h-4" />
                  <span>{isAr ? 'الخزانة قيد الصيانة' : 'Locker Under Maintenance'}</span>
                </div>
                <p className="text-orange-700 dark:text-orange-300">
                  {isAr
                    ? 'التخصيص الجديد محظور حتى إعادة الخزانة للخدمة.'
                    : 'New assignments are blocked until this locker is returned to service.'}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-rose-800 dark:text-rose-200 flex items-center gap-1.5">
                    <Lock className="w-4 h-4" />
                    {isAr ? 'محجوزة حالياً — الحجز المتداخل محظور' : 'Booked / Occupied — Overlap Blocked'}
                  </span>
                </div>
                {activeDetailMember && (
                  <div className="pt-2 border-t border-rose-500/20 space-y-1">
                    <div className="font-bold text-sm text-desk-ink">
                      {isAr ? activeDetailMember.fullNameAr : activeDetailMember.fullNameEn}
                    </div>
                    <div className="font-mono text-desk-secondary">
                      ID #{activeDetailMember.memberCode} · {activeDetailMember.phone}
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 pt-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block">{isAr ? 'الخطة' : 'Plan'}</span>
                    <span className="font-semibold text-desk-ink">
                      {isAr
                        ? activeDetailLocker.planNameAr || 'إيجار خزانة'
                        : activeDetailLocker.planNameEn || 'Locker Rental'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{isAr ? 'فترة الإيجار' : 'Rental Dates'}</span>
                    <span className="font-mono font-semibold text-desk-ink">
                      {activeDetailLocker.startDate} → {activeDetailLocker.endDate}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-2">
              {activeDetailLocker.status === 'occupied' && (
                <>
                  {activeDetailLocker.receiptId && (
                    <button
                      type="button"
                      onClick={() =>
                        openReceiptById(
                          activeDetailLocker.receiptId,
                          activeDetailLocker.receiptNumber
                        )
                      }
                      data-testid="reprint-locker-receipt-btn"
                      className="desk-primary text-sm flex-1"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>
                        {isAr ? 'إعادة طباعة الإيصال' : 'Reprint Receipt'} #
                        {activeDetailLocker.receiptNumber}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const target = activeDetailLocker;
                      setDetailTarget(null);
                      openAssignModal(target, true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{isAr ? 'تجديد' : 'Renew'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReleaseTarget(activeDetailLocker);
                      setDetailTarget(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إخلاء الخزانة' : 'Release'}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                disabled={activeDetailLocker.status === 'occupied'}
                onClick={async () => {
                  const result = await toggleLockerMaintenance(activeDetailLocker.id);
                  if (!result.ok) {
                    toast.error(result.error ?? (isAr ? 'تعذر تحديث الخزانة' : 'Locker change could not be saved.'));
                    return;
                  }
                  toast.info(
                    activeDetailLocker.status === 'maintenance'
                      ? isAr
                        ? `تم إعادة الخزانة ${activeDetailLocker.lockerNumber} للخدمة`
                        : `Locker ${activeDetailLocker.lockerNumber} returned to service`
                      : isAr
                        ? `تم تحويل الخزانة ${activeDetailLocker.lockerNumber} للصيانة`
                        : `Locker ${activeDetailLocker.lockerNumber} moved to maintenance`
                  );
                  setDetailTarget(null);
                }}
                data-testid="toggle-locker-maintenance-btn"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300 font-semibold"
              >
                {activeDetailLocker.status === 'maintenance' ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إعادة للخدمة (متاحة)' : 'Return to Service'}</span>
                  </>
                ) : (
                  <>
                    <Wrench className="w-3.5 h-3.5" />
                    <span>{isAr ? 'وضع الصيانة' : 'Set Maintenance'}</span>
                  </>
                )}
              </button>

              {canManagePlans && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTargets([activeDetailLocker]);
                  }}
                  aria-label={`Delete locker ${activeDetailLocker.lockerNumber}`}
                  className="p-2 rounded-xl border border-rose-500/30 text-rose-600 dark:text-rose-400"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </ModalDialog>

      {/* LOCKER PLAN ADD / EDIT MODAL */}
      <ModalDialog
        open={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        title={
          editingPlan
            ? isAr
              ? 'تعديل خطة الخزانة'
              : 'Edit Locker Plan'
            : isAr
              ? 'إضافة خطة خزانة'
              : 'Add Locker Plan'
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSavePlan} className="space-y-4">
          <label className="block space-y-1 text-xs">
            <span>{isAr ? 'حجم الخزانة' : 'Locker size'}</span>
            <select className="desk-field w-full" value={planSize} onChange={(event) => setPlanSize(event.target.value as LockerSize)}>
              <option value="small">{isAr ? 'صغيرة' : 'Small'}</option>
              <option value="big">{isAr ? 'كبيرة' : 'Big'}</option>
            </select>
          </label>
          <div>
            <label htmlFor="lp-name-en" className="block text-xs font-medium mb-1">
              {isAr ? 'اسم الخطة (EN) *' : 'Plan Name (EN) *'}
            </label>
            <input
              id="lp-name-en"
              type="text"
              required
              value={planNameEn}
              onChange={(e) => setPlanNameEn(e.target.value)}
              placeholder="Monthly Locker"
              className="desk-field w-full"
            />
          </div>
          <div>
            <label htmlFor="lp-name-ar" className="block text-xs font-medium mb-1">
              {isAr ? 'اسم الخطة (AR)' : 'Plan Name (AR)'}
            </label>
            <input
              id="lp-name-ar"
              type="text"
              dir="rtl"
              value={planNameAr}
              onChange={(e) => setPlanNameAr(e.target.value)}
              placeholder="إيجار خزانة شهري"
              className="desk-field w-full"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="lp-days" className="block text-xs font-medium mb-1">
                {isAr ? 'المدة (أيام)' : 'Duration (Days)'}
              </label>
              <input
                id="lp-days"
                type="number"
                min={1}
                value={planDurationDays}
                onChange={(e) => setPlanDurationDays(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="lp-fee" className="block text-xs font-medium mb-1">
                {isAr ? 'الرسوم (د.ك)' : 'Fee (KWD)'}
              </label>
              <input
                id="lp-fee"
                type="number"
                min={0}
                step="0.001"
                value={planFeeKwd}
                onChange={(e) => setPlanFeeKwd(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={planActive}
              onChange={(e) => setPlanActive(e.target.checked)}
              className="rounded border-desk-line"
            />
            <span>{isAr ? 'الخطة نشطة ومتاحة للتخصيص' : 'Plan is active for new assignments'}</span>
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-desk-line">
            <button
              type="button"
              onClick={() => setPlanModalOpen(false)}
              className="desk-control text-sm"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              data-testid="save-locker-plan-btn"
              className="desk-primary text-sm"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* ADD SINGLE LOCKER MODAL */}
      <ModalDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t.lockers.addLocker}
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleAddSingleLocker} className="space-y-4">
          <div>
            <label htmlFor="loc-num" className="block text-xs font-medium mb-1">
              {t.lockers.lockerNo}
            </label>
            <input
              id="loc-num"
              type="text"
              required
              placeholder="M-101"
              value={newNumber}
              onChange={(e) => setNewNumber(e.target.value)}
              className="desk-field w-full font-mono"
            />
          </div>
          <div>
            <label htmlFor="loc-size" className="block text-xs font-medium mb-1">{isAr ? 'الحجم' : 'Locker size'}</label>
            <select id="loc-size" value={newSize} className="desk-field w-full"
              onChange={(e) => { const size = e.target.value as LockerSize; setNewSize(size); setNewFee(size === 'big' ? '10.000' : '5.000'); }}>
              <option value="small">{isAr ? 'صغيرة' : 'Small'}</option>
              <option value="big">{isAr ? 'كبيرة' : 'Big'}</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="loc-fee" className="block text-xs font-medium mb-1">
                {t.lockers.monthlyFee}
              </label>
              <input
                id="loc-fee"
                type="number"
                step="0.001"
                value={newFee}
                onChange={(e) => setNewFee(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="loc-dep" className="block text-xs font-medium mb-1">
                {t.lockers.deposit}
              </label>
              <input
                id="loc-dep"
                type="number"
                step="0.001"
                value={newDeposit}
                onChange={(e) => setNewDeposit(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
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

      {/* BULK ADD LOCKERS MODAL */}
      <ModalDialog
        open={bulkMode !== null}
        onClose={() => setBulkMode(null)}
        title={bulkMode === 'delete' ? (isAr ? 'حذف عدة خزائن' : 'Bulk remove lockers') : t.lockers.bulkTitle}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleBulkSave} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label htmlFor="bulk-prefix" className="block text-xs font-medium mb-1">
                {t.lockers.prefix}
              </label>
              <input
                id="bulk-prefix"
                type="text"
                value={bulkPrefix}
                onChange={(e) => setBulkPrefix(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="bulk-start" className="block text-xs font-medium mb-1">
                {t.lockers.startIndex}
              </label>
              <input
                id="bulk-start"
                type="number"
                min={0}
                value={bulkStartIndex}
                onChange={(e) => setBulkStartIndex(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="bulk-end" className="block text-xs font-medium mb-1">
                {t.lockers.endIndex}
              </label>
              <input
                id="bulk-end"
                type="number"
                min={0}
                value={bulkEndIndex}
                onChange={(e) => setBulkEndIndex(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="bulk-pad" className="block text-xs font-medium mb-1">
                {t.lockers.padDigits}
              </label>
              <select
                id="bulk-pad"
                value={bulkPadLength}
                onChange={(e) => setBulkPadLength(e.target.value)}
                className="desk-field w-full font-mono"
              >
                <option value="0">0</option>
                <option value="3">3</option>
                <option value="4">4</option>
              </select>
            </div>
          </div>
          {bulkMode === 'add' && <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="bulk-size" className="block text-xs font-medium mb-1">{isAr ? 'الحجم' : 'Locker size'}</label>
              <select id="bulk-size" value={bulkSize} className="desk-field w-full"
                onChange={(e) => { const size = e.target.value as LockerSize; setBulkSize(size); setBulkFee(size === 'big' ? '10.000' : '5.000'); }}>
                <option value="small">{isAr ? 'صغيرة' : 'Small'}</option>
                <option value="big">{isAr ? 'كبيرة' : 'Big'}</option>
              </select>
            </div>
            <div>
              <label htmlFor="bulk-fee" className="block text-xs font-medium mb-1">
                {t.lockers.monthlyFee}
              </label>
              <input
                id="bulk-fee"
                type="number"
                step="0.001"
                value={bulkFee}
                onChange={(e) => setBulkFee(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="bulk-dep" className="block text-xs font-medium mb-1">
                {t.lockers.deposit}
              </label>
              <input
                id="bulk-dep"
                type="number"
                step="0.001"
                value={bulkDeposit}
                onChange={(e) => setBulkDeposit(e.target.value)}
                className="desk-field w-full font-mono"
              />
            </div>
          </div>}
          <div className="text-sm text-desk-muted" aria-live="polite">
            {generatedRange.error ? t.lockers.bulkInvalidRange : bulkMode === 'delete'
              ? (isAr ? `${removableLockers.length} قابلة للحذف · ${occupiedInRange} محجوزة`
                : `${removableLockers.length} eligible for removal · ${occupiedInRange} booked`)
              : (isAr ? `${bulkPreview.lockers.length} خزانة جديدة` : `${bulkPreview.lockers.length} new lockers ready`)}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setBulkMode(null)}
              className="desk-control text-sm"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={Boolean(generatedRange.error) || deleteBusy || (bulkMode === 'delete' ? !removableLockers.length : !bulkPreview.lockers.length)}
              className="desk-primary text-sm disabled:opacity-40"
            >
              {bulkMode === 'delete' ? (isAr ? 'مراجعة الحذف' : 'Review removal') : `${t.common.save} (${bulkPreview.lockers.length})`}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmModal
        open={Boolean(confirmReleaseTarget)}
        onClose={() => setConfirmReleaseTarget(null)}
        onConfirm={async () => {
          if (!confirmReleaseTarget) return;
          const result = await releaseLocker(confirmReleaseTarget);
          if (result.ok) toast.info(`${t.lockers.cancelBooking} · ${confirmReleaseTarget.lockerNumber}`);
          else toast.error(result.error ?? (isAr ? 'تعذر إخلاء الخزانة' : 'Locker release could not be saved.'));
        }}
        title={t.common.confirmCancelTitle}
        description={t.common.confirmCancelDesc}
        confirmLabel={t.lockers.cancelBooking}
        cancelLabel={t.common.cancel}
        tone="warning"
      />

      <ConfirmModal
        open={deleteTargets.length > 0}
        onClose={() => setDeleteTargets([])}
        onConfirm={() => { void removeLockers(deleteTargets); }}
        title={deleteTargets.length === 1 ? t.lockers.deleteLocker : (isAr ? 'حذف عدة خزائن' : 'Bulk remove lockers')}
        description={isAr ? `حذف ${deleteTargets.length} خزانة؟ ستبقى الإيصالات وسجل التخصيص محفوظة.`
          : `Remove ${deleteTargets.length} locker(s)? Receipts and assignment history are kept.`}
        confirmLabel={isAr ? 'تأكيد الحذف' : 'Confirm removal'}
        confirmTestId="confirm-remove-lockers"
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
