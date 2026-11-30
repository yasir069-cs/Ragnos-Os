import React, { useMemo, useState } from 'react';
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
  getDefaultPaymentBreakdown,
  getKuwaitTodayIso,
  maskCivilIdWithPermission,
  roundKwd,
  searchMembersByQuery,
  validatePaymentBreakdown,
} from '../../lib/gymCalculations';
import { calculateLockerPlanEndDate } from '../../lib/modules4to10';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type {
  GenderSection,
  LockerPlan,
  LockerStatus,
  LockerUnit,
  PaymentBreakdown,
  PaymentMethodConfig,
  Receipt,
} from '../../types/ragnos';
import { ReceiptPreviewModal } from '../billing/ReceiptPreviewModal';
import {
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
    addLockersBulk,
    saveLockerPlan,
    deleteLockerPlan,
    assignLockerWithPlanReceipt,
    releaseLocker,
    toggleLockerMaintenance,
    deleteLocker,
  } = useRagnosStore();
  const t = getTranslations(language);
  const isAr = language === 'ar';
  const canViewUnmaskedCivilId = Boolean(rolePermissions[auth.role]?.canViewUnmaskedCivilId);
  const canManagePlans =
    auth.role === 'master_key' || auth.role === 'admin' || auth.role === 'manager';

  const { defaultMethod, hasPermittedMethod } = usePermittedPaymentMethods();

  const [activeTab, setActiveTab] = useState<LockerTab>('map');
  const [zoneFilter, setZoneFilter] = useState<'all' | 'Men Section' | 'VIP & Pool Zone'>('all');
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
  const [isSplitPayment, setIsSplitPayment] = useState(false);
  const [splitBreakdown, setSplitBreakdown] = useState<PaymentBreakdown>(
    getDefaultPaymentBreakdown('knet', 0)
  );
  const [lockerRemarks, setLockerRemarks] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);

  // Occupied / Maintenance Locker Detail Modal
  const [detailTarget, setDetailTarget] = useState<LockerUnit | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);

  // Locker Plan Add / Edit Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<LockerPlan | null>(null);
  const [planNameEn, setPlanNameEn] = useState('');
  const [planNameAr, setPlanNameAr] = useState('');
  const [planDurationDays, setPlanDurationDays] = useState('30');
  const [planFeeKwd, setPlanFeeKwd] = useState('5.000');
  const [planActive, setPlanActive] = useState(true);

  // Add single / bulk lockers
  const [addOpen, setAddOpen] = useState(false);
  const [newNumber, setNewNumber] = useState('');
  const [newGender, setNewGender] = useState<GenderSection>('men');
  const [newFee, setNewFee] = useState('5.000');
  const [newDeposit, setNewDeposit] = useState('0.000');

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkPrefix, setBulkPrefix] = useState('M-');
  const [bulkStartIndex, setBulkStartIndex] = useState('101');
  const [bulkEndIndex, setBulkEndIndex] = useState('120');
  const [bulkPadLength, setBulkPadLength] = useState('3');
  const [bulkGender, setBulkGender] = useState<GenderSection>('men');
  const [bulkFee, setBulkFee] = useState('5.000');
  const [bulkDeposit, setBulkDeposit] = useState('0.000');

  const [confirmReleaseTarget, setConfirmReleaseTarget] = useState<LockerUnit | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<LockerUnit | null>(null);

  const activePlans = useMemo(() => lockerPlans.filter((p) => p.isActive), [lockerPlans]);
  const selectedPlan = useMemo(
    () => lockerPlans.find((p) => p.id === selectedPlanId) ?? activePlans[0] ?? null,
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
      if (zoneFilter !== 'all' && l.zone !== zoneFilter) return false;
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (q) {
        if (l.lockerNumber.toLowerCase().includes(q)) return true;
        if (l.assignedMemberId && matchedMemberIds?.has(l.assignedMemberId)) return true;
        return false;
      }
      return true;
    });
  }, [lockers, members, zoneFilter, statusFilter, lockerSearch]);

  const availableCount = lockers.filter((l) => l.status === 'available').length;
  const occupiedCount = lockers.filter((l) => l.status === 'occupied').length;
  const maintenanceCount = lockers.filter((l) => l.status === 'maintenance').length;

  const assignableMembers = useMemo(() => {
    const list = assignTarget ? members.filter((m) => m.gender === assignTarget.gender) : members;
    return searchMembersByQuery(list, memberSearch);
  }, [members, assignTarget, memberSearch]);

  const bulkPreview = useMemo(
    () =>
      generateBulkLockers({
        prefix: bulkPrefix,
        startIndex: Number(bulkStartIndex),
        endIndex: Number(bulkEndIndex),
        padLength: Number(bulkPadLength) || 0,
        gender: bulkGender,
        monthlyFeeKwd: Number(bulkFee) || 0,
        depositKwd: Number(bulkDeposit) || 0,
        existingNumbers: lockers.map((l) => l.lockerNumber),
      }),
    [bulkPrefix, bulkStartIndex, bulkEndIndex, bulkPadLength, bulkGender, bulkFee, bulkDeposit, lockers]
  );

  const openAssignModal = (locker: LockerUnit, renewal = false) => {
    const defaultPlan = activePlans[0] ?? lockerPlans[0];
    const today = getKuwaitTodayIso();
    const baseStart = renewal && locker.endDate && locker.endDate >= today ? locker.endDate : today;
    const duration = defaultPlan?.durationDays ?? 30;
    const compatible = members.filter((m) => m.gender === locker.gender);

    setAssignTarget(locker);
    setIsRenewalMode(renewal);
    setMemberSearch('');
    setSelectedMemberId(
      renewal && locker.assignedMemberId
        ? locker.assignedMemberId
        : compatible[0]?.id ?? members[0]?.id ?? ''
    );
    setSelectedPlanId(defaultPlan?.id ?? '');
    setStartDate(baseStart);
    setEndDate(calculateLockerPlanEndDate(baseStart, duration));
    setDiscountKwd('0');
    setLockerRemarks('');
    setIsSplitPayment(false);
    setSelectedPaymentMethod(defaultMethod);
    setSplitBreakdown(
      getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', defaultPlan?.feeKwd ?? 5)
    );
  };

  const handlePlanChange = (nextPlanId: string) => {
    setSelectedPlanId(nextPlanId);
    const p = lockerPlans.find((item) => item.id === nextPlanId);
    if (p) {
      setEndDate(calculateLockerPlanEndDate(startDate, p.durationDays));
      const disc = roundKwd(Math.max(0, Math.min(p.feeKwd, Number(discountKwd) || 0)));
      setSplitBreakdown(
        getDefaultPaymentBreakdown(
          selectedPaymentMethod?.channelBucket ?? 'knet',
          roundKwd(Math.max(0, p.feeKwd - disc))
        )
      );
    }
  };

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    if (selectedPlan) {
      setEndDate(calculateLockerPlanEndDate(nextStart, selectedPlan.durationDays));
    }
  };

  const grossFee = selectedPlan?.feeKwd ?? 0;
  const numericDiscount = roundKwd(Math.max(0, Math.min(grossFee, Number(discountKwd) || 0)));
  const netPayableKwd = roundKwd(Math.max(0, grossFee - numericDiscount));

  const handleConfirmAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget || !selectedMemberId || !selectedPlan) {
      toast.error(isAr ? 'اختر العضو وخطة الخزانة.' : 'Select a member and a locker plan.');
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
        paymentBreakdown: isSplitPayment
          ? splitBreakdown
          : getDefaultPaymentBreakdown(selectedPaymentMethod.channelBucket, netPayableKwd),
        format: settings.defaultReceiptFormat,
        isRenewal: isRenewalMode,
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
    setPlanDurationDays('30');
    setPlanFeeKwd('5.000');
    setPlanActive(true);
    setPlanModalOpen(true);
  };

  const openEditPlan = (p: LockerPlan) => {
    setEditingPlan(p);
    setPlanNameEn(p.nameEn);
    setPlanNameAr(p.nameAr);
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
      depositKwd: 0,
      isActive: planActive,
    });
    toast.success(isAr ? 'تم حفظ خطة الخزانة' : 'Locker plan saved');
    setPlanModalOpen(false);
  };

  const handleAddSingleLocker = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNumber.trim()) return;
    addLocker({
      lockerNumber: newNumber.trim(),
      gender: 'men',
      zone: 'Men Section',
      monthlyFeeKwd: Number(newFee) || 5,
      depositKwd: Number(newDeposit) || 0,
    });
    toast.success(t.lockers.addLocker);
    setAddOpen(false);
    setNewNumber('');
  };

  const handleBulkSave = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addLockersBulk({
      prefix: bulkPrefix,
      startIndex: Number(bulkStartIndex),
      endIndex: Number(bulkEndIndex),
      padLength: Number(bulkPadLength) || 0,
      gender: bulkGender,
      monthlyFeeKwd: Number(bulkFee) || 5,
      depositKwd: Number(bulkDeposit) || 0,
    });
    if (res.error) {
      toast.error(t.lockers.bulkInvalidRange);
      return;
    }
    toast.success(`${res.addedCount} ${t.lockers.bulkAddedMsg}`);
    setBulkOpen(false);
  };

  const activeDetailLocker = detailTarget
    ? lockers.find((l) => l.id === detailTarget.id) ?? detailTarget
    : null;
  const activeDetailMember = activeDetailLocker?.assignedMemberId
    ? memberMap.get(activeDetailLocker.assignedMemberId)
    : undefined;

  return (
    <div className="space-y-5" data-testid="lockers-module">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t.lockers.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {lockers.length} {isAr ? 'خزانة مهيأة' : 'Configured Lockers'} ·{' '}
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
            onClick={() => setBulkOpen(true)}
            data-testid="bulk-add-lockers-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#00AEEF]/40 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5] hover:bg-[#00AEEF]/20 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Layers className="h-4 w-4" />
            <span>{t.lockers.bulkAddBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            data-testid="add-locker-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{t.lockers.addLocker}</span>
          </button>
        </div>
      </div>

      {/* Module Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
        {(
          [
            { id: 'map', label: isAr ? `خريطة الخزائن (${lockers.length})` : `Visual Map (${lockers.length})`, icon: Grid },
            { id: 'plans', label: isAr ? `خطط الخزائن (${lockerPlans.length})` : `Locker Plans (${lockerPlans.length})`, icon: Tag },
            { id: 'history', label: isAr ? 'سجل التخصيصات' : 'Assignment History', icon: ClipboardList },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            data-testid={`lockers-tab-${id}`}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === id
                ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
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
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Zone / Status Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090D14]">
                  {(
                    [
                      ['all', isAr ? 'كل الأقسام' : 'All Zones'],
                      ['Men Section', isAr ? 'قسم الرجال' : 'Men Section'],
                      ['VIP & Pool Zone', isAr ? 'منطقة VIP والمسبح' : 'VIP & Pool Zone'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setZoneFilter(val)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        zoneFilter === val
                          ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090D14]">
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
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        statusFilter === val
                          ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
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
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] ps-9 pe-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
                />
              </div>
            </div>

            {/* Color + Text Status Legend */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                  <span className="w-3.5 h-3.5 rounded bg-emerald-500 border border-emerald-600 inline-block" />
                  {isAr ? 'متاحة — قابلة للتخصيص' : 'Available (Green) — Can be assigned'}
                </span>
                <span className="inline-flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-300">
                  <span className="w-3.5 h-3.5 rounded bg-rose-500 border border-rose-600 inline-block" />
                  {isAr ? 'محجوزة — عرض التفاصيل / منع التداخل' : 'Booked / Occupied (Red) — Prevents overlap'}
                </span>
                <span className="inline-flex items-center gap-2 font-semibold text-orange-700 dark:text-orange-300">
                  <span className="w-3.5 h-3.5 rounded bg-orange-500 border border-orange-600 inline-block" />
                  {isAr ? 'صيانة — محظورة مؤقتاً' : 'Maintenance (Orange) — Blocked until returned'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {isAr
                  ? `عرض ${filteredLockers.length} من ${lockers.length} خزانة`
                  : `Showing ${filteredLockers.length} of ${lockers.length} lockers`}
              </span>
            </div>
          </div>

          {/* 100-Box Visual Map Grid */}
          {filteredLockers.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F]">
              <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
            </div>
          ) : (
            <div
              data-testid="locker-visual-map"
              className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-8 lg:grid-cols-10 gap-2"
            >
              {filteredLockers.map((locker) => {
                const assignedMember = locker.assignedMemberId
                  ? memberMap.get(locker.assignedMemberId)
                  : undefined;

                const styleClass =
                  locker.status === 'available'
                    ? 'bg-emerald-500/12 hover:bg-emerald-500/20 border-emerald-500/50 text-emerald-900 dark:text-emerald-100'
                    : locker.status === 'occupied'
                      ? 'bg-rose-500/14 hover:bg-rose-500/22 border-rose-500/60 text-rose-900 dark:text-rose-100'
                      : 'bg-orange-500/15 hover:bg-orange-500/25 border-orange-500/60 text-orange-900 dark:text-orange-100';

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
                    onClick={() => {
                      if (locker.status === 'available') {
                        openAssignModal(locker, false);
                      } else {
                        setDetailTarget(locker);
                      }
                    }}
                    className={`rounded-xl border-2 p-2.5 text-start transition-all flex flex-col justify-between min-h-[82px] focus:outline-none focus:ring-2 focus:ring-[#00D9F5] ${styleClass}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono font-extrabold text-xs tracking-tight">
                        {locker.lockerNumber}
                      </span>
                      {locker.status === 'available' ? (
                        <Unlock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : locker.status === 'occupied' ? (
                        <Lock className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                      ) : (
                        <Wrench className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
                      )}
                    </div>

                    <div className="mt-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider opacity-90">
                        {statusText}
                      </div>
                      {locker.status === 'occupied' && assignedMember && (
                        <div className="text-[10px] truncate font-medium opacity-85 mt-0.5">
                          #{assignedMember.memberCode}{' '}
                          {isAr ? assignedMember.fullNameAr : assignedMember.fullNameEn}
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
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? 'إدارة خطط إيجار الخزائن (المدة، الرسوم بالدينار الكويتي، وحالة التفعيل).'
                : 'Configure reusable locker rental plans with duration, KWD fee, and active status.'}
            </p>
            {canManagePlans && (
              <button
                type="button"
                onClick={openAddPlan}
                data-testid="add-locker-plan-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold"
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
                className={`rounded-2xl border p-5 bg-white dark:bg-[#11161F] flex flex-col justify-between gap-4 ${
                  plan.isActive
                    ? 'border-slate-200 dark:border-slate-800'
                    : 'border-slate-200/60 dark:border-slate-800/60 opacity-65'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {isAr ? plan.nameAr : plan.nameEn}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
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
                  <div className="flex items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => openEditPlan(plan)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-xs font-semibold"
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
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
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
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
          {lockerAssignments.length === 0 ? (
            <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1116] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 text-start">{t.lockers.lockerNo}</th>
                    <th className="py-3 px-4 text-start">{t.billing.member}</th>
                    <th className="py-3 px-4 text-start">{isAr ? 'الخطة' : 'Plan'}</th>
                    <th className="py-3 px-4 text-start">{isAr ? 'فترة الإيجار' : 'Rental Dates'}</th>
                    <th className="py-3 px-4 text-end">{isAr ? 'المدفوع' : 'Paid'}</th>
                    <th className="py-3 px-4 text-start">{isAr ? 'الإجراء' : 'Action'}</th>
                    <th className="py-3 px-4 text-end">{isAr ? 'الإيصال' : 'Receipt'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {lockerAssignments.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-[#161D29]/60">
                      <td className="py-3 px-4 font-mono font-bold text-[#00AEEF]">
                        {row.lockerNumber}
                        <div className="text-[10px] font-sans font-normal text-slate-500">
                          {row.zone}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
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
                        <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {row.action.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-end">
                        {row.receiptId ? (
                          <button
                            type="button"
                            onClick={() => openReceiptById(row.receiptId, row.receiptNumber)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[11px] font-semibold"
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
                  const genderList = assignTarget
                    ? members.filter((m) => m.gender === assignTarget.gender)
                    : members;
                  const first = searchMembersByQuery(genderList, val)[0];
                  if (first) setSelectedMemberId(first.id);
                }}
                data-testid="locker-member-search"
                placeholder={t.lockers.quickMemberSearch}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] ps-9 pe-3 py-2 text-xs disabled:opacity-60"
              />
            </div>

            <div className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800">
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
                        : 'hover:bg-slate-50 dark:hover:bg-[#161D29]/70'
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
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-semibold"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          {/* Summary Box */}
          <div className="rounded-xl border border-[#00AEEF]/30 bg-[#00AEEF]/5 p-3.5 text-xs flex items-center justify-between">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">
                {isAr ? 'إجمالي رسوم الخزانة (إيصال مرتبط)' : 'Locker Rental Payable (Linked Receipt)'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {isAr ? 'الرسوم:' : 'Fee:'} {formatKwd(grossFee, language)} ·{' '}
                {isAr ? 'الخصم:' : 'Discount:'} {formatKwd(numericDiscount, language)}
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
            onSelectMethod={(m) => setSelectedPaymentMethod(m)}
            allowSplit
            isSplit={isSplitPayment}
            onToggleSplit={setIsSplitPayment}
            splitBreakdown={splitBreakdown}
            onChangeSplitBreakdown={setSplitBreakdown}
          />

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
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setAssignTarget(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={!selectedMemberId || !selectedPlan || !hasPermittedMethod || isAssigning}
              data-testid="confirm-assign-locker-btn"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-bold disabled:opacity-40"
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
                    <div className="font-bold text-sm text-slate-900 dark:text-white">
                      {isAr ? activeDetailMember.fullNameAr : activeDetailMember.fullNameEn}
                    </div>
                    <div className="font-mono text-slate-600 dark:text-slate-300">
                      ID #{activeDetailMember.memberCode} · {activeDetailMember.phone}
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 pt-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block">{isAr ? 'الخطة' : 'Plan'}</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {isAr
                        ? activeDetailLocker.planNameAr || 'إيجار خزانة'
                        : activeDetailLocker.planNameEn || 'Locker Rental'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{isAr ? 'فترة الإيجار' : 'Rental Dates'}</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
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
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] font-bold"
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
                onClick={() => {
                  toggleLockerMaintenance(activeDetailLocker.id);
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
                    setConfirmDeleteTarget(activeDetailLocker);
                    setDetailTarget(null);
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
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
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
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={planActive}
              onChange={(e) => setPlanActive(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700"
            />
            <span>{isAr ? 'الخطة نشطة ومتاحة للتخصيص' : 'Plan is active for new assignments'}</span>
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setPlanModalOpen(false)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              data-testid="save-locker-plan-btn"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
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
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
            />
          </div>
          <div>
            <label htmlFor="loc-gender" className="block text-xs font-medium mb-1">
              {t.members.gender}
            </label>
            <select
              id="loc-gender"
              value={newGender}
              onChange={(e) => setNewGender(e.target.value as GenderSection)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
            >
              <option value="men">{t.common.men}</option>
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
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

      {/* BULK ADD LOCKERS MODAL */}
      <ModalDialog
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title={t.lockers.bulkTitle}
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              >
                <option value="0">0</option>
                <option value="3">3</option>
                <option value="4">4</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="bulk-gender" className="block text-xs font-medium mb-1">
                {t.members.gender}
              </label>
              <select
                id="bulk-gender"
                value={bulkGender}
                onChange={(e) => setBulkGender(e.target.value as GenderSection)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="men">{t.common.men}</option>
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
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
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
          <div className="text-xs font-mono text-[#00AEEF]">
            {bulkPreview.error
              ? t.lockers.bulkInvalidRange
              : `${bulkPreview.lockers.length} new lockers ready`}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setBulkOpen(false)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={Boolean(bulkPreview.error) || bulkPreview.lockers.length === 0}
              className="px-4 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold disabled:opacity-40"
            >
              {t.common.save} ({bulkPreview.lockers.length})
            </button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmModal
        open={Boolean(confirmReleaseTarget)}
        onClose={() => setConfirmReleaseTarget(null)}
        onConfirm={() => {
          if (!confirmReleaseTarget) return;
          releaseLocker(confirmReleaseTarget.id);
          toast.info(`${t.lockers.cancelBooking}: ${confirmReleaseTarget.lockerNumber}`);
        }}
        title={t.common.confirmCancelTitle}
        description={t.common.confirmCancelDesc}
        confirmLabel={t.lockers.cancelBooking}
        cancelLabel={t.common.cancel}
        tone="warning"
      />

      <ConfirmModal
        open={Boolean(confirmDeleteTarget)}
        onClose={() => setConfirmDeleteTarget(null)}
        onConfirm={() => {
          if (!confirmDeleteTarget) return;
          deleteLocker(confirmDeleteTarget.id);
          toast.success(`${t.lockers.deleteLocker}: ${confirmDeleteTarget.lockerNumber}`);
        }}
        title={t.common.confirmDeleteTitle}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.lockers.deleteLocker}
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
