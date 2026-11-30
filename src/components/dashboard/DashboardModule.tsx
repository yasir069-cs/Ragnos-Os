import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ClipboardCheck,
  Clock,
  CreditCard,
  Dumbbell,
  GraduationCap,
  History,
  Lock,
  MapPin,
  Package,
  Phone,
  Plus,
  TrendingDown,
  TrendingUp,
  UserPlus,
  UserX,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import {
  attendance7DaysSeries,
  membershipGrowthSeries,
  revenue7DaysSeries,
} from '../../data/mockData';
import { getTranslations } from '../../i18n/translations';
import { resolveGymDisplayName } from '../../lib/branding';
import {
  formatKwd,
  getKuwaitTimeFromTimestamp,
  getKuwaitTodayIso,
  getMsUntilKuwaitMidnight,
  isTimestampInKuwaitDay,
  shiftIsoDate,
} from '../../lib/gymCalculations';
import { canRoleAccessSection, useRagnosStore } from '../../stores/useRagnosStore';
import type { NavSection } from '../../types/ragnos';
import { BrandLogo } from '../shared/BrandLogo';
import { StatusText } from '../shared/UiPrimitives';

export function DashboardModule() {
  const {
    language,
    theme,
    auth,
    settings,
    members,
    attendance,
    receipts,
    lockers,
    personalTraining,
    academyPrograms,
    inventory,
    rolePermissions,
    setActiveSection,
    startMemberBillingFlow,
    renewMember,
  } = useRagnosStore();
  const t = getTranslations(language);
  const isAr = language === 'ar';

  const gymName = resolveGymDisplayName(settings, language);
  const branchSubtitle = isAr ? 'نادي الرجال' : "MEN'S GYM";
  const liveLocation =
    (isAr ? settings.addressAr : settings.addressEn)?.trim() ||
    (isAr ? 'الكويت' : 'Kuwait');
  const liveHours =
    (isAr ? settings.operatingHoursAr : settings.operatingHoursEn)?.trim() ||
    (isAr ? 'النادي ٢٤ ساعة · المسبح ٥ ص – ٢ ص' : 'Gym 24 Hours · Pool 5:00 AM – 2:00 AM');
  const liveTagline = (isAr ? settings.taglineAr : settings.taglineEn)?.trim();

  const canBilling = canRoleAccessSection(auth.role, 'billing', rolePermissions);
  const canRevenue = Boolean(rolePermissions[auth.role]?.canViewRevenue) && canBilling;
  const canMembers = canRoleAccessSection(auth.role, 'members', rolePermissions);
  const canAttendance = canRoleAccessSection(auth.role, 'attendance', rolePermissions);
  const canLockers = canRoleAccessSection(auth.role, 'lockers', rolePermissions);
  const canPt = canRoleAccessSection(auth.role, 'personal_training', rolePermissions);
  const canAcademy = canRoleAccessSection(auth.role, 'academy', rolePermissions);
  const canInventory = canRoleAccessSection(auth.role, 'inventory', rolePermissions);

  const [dayTick, setDayTick] = useState(0);

  useEffect(() => {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const scheduleMidnightRefresh = () => {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(() => {
        setDayTick((n) => n + 1);
        scheduleMidnightRefresh();
      }, getMsUntilKuwaitMidnight());
    };
    scheduleMidnightRefresh();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setDayTick((n) => n + 1);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (timerId) clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const todayIso = useMemo(() => getKuwaitTodayIso(), [dayTick]);
  const yesterdayIso = useMemo(() => shiftIsoDate(todayIso, -1), [todayIso]);

  const metrics = useMemo(() => {
    const totalMembers = members.length;
    const activeMembers = members.filter((m) => m.status === 'active').length;
    const frozenMembers = members.filter((m) => m.status === 'frozen').length;
    const expiredMembers = members.filter((m) => m.status === 'expired').length;
    const cancelledMembers = members.filter((m) => m.status === 'cancelled').length;
    const activeRate = Math.round((activeMembers / Math.max(1, totalMembers)) * 100);
    const expiredRate = Math.round((expiredMembers / Math.max(1, totalMembers)) * 100);

    const activeTodayAttendance = attendance.filter(
      (a) => a.date === todayIso && a.status !== 'cancelled' && a.accessResult !== 'denied'
    );
    const activeYesterdayAttendance = attendance.filter(
      (a) => a.date === yesterdayIso && a.status !== 'cancelled' && a.accessResult !== 'denied'
    );
    const todayUniqueIds = new Set(activeTodayAttendance.map((a) => a.memberId));
    const yesterdayUniqueIds = new Set(activeYesterdayAttendance.map((a) => a.memberId));
    const todayAttendance = todayUniqueIds.size;
    const yesterdayAttendance = yesterdayUniqueIds.size;
    const attendanceDelta = todayAttendance - yesterdayAttendance;
    const attendanceDeltaPct =
      yesterdayAttendance > 0
        ? Math.round((attendanceDelta / yesterdayAttendance) * 100)
        : null;

    const todayTransactions = receipts.filter((r) =>
      isTimestampInKuwaitDay(r.createdAt, todayIso)
    );
    const paidReceipts = receipts.filter((r) => r.status === 'PAID');
    const monthlyRevenue = paidReceipts.reduce((sum, r) => sum + r.paidAmountKwd, 0);
    const todayRevenue = todayTransactions
      .filter((r) => r.status === 'PAID')
      .reduce((sum, r) => sum + r.paidAmountKwd, 0);

    const occupiedLockers = lockers.filter((l) => l.status === 'occupied').length;
    const totalLockers = lockers.length;

    const activePt = personalTraining.filter((p) => p.status === 'active');
    const ptSessionsRemaining = activePt.reduce(
      (sum, p) => sum + Math.max(0, p.totalSessions - p.completedSessions),
      0
    );

    const activePrograms = academyPrograms.filter((p) => p.isActive);
    const totalEnrolled = activePrograms.reduce(
      (sum, p) => sum + p.enrolledMemberIds.length,
      0
    );

    const activeProducts = inventory.filter((i) => i.isActive !== false);
    const lowStockCount = activeProducts.filter(
      (i) => i.stock <= i.lowStockThreshold
    ).length;

    const expiringMembers = members
      .filter((m) => m.status === 'active')
      .map((m) => {
        const diffMs = new Date(m.endDate).getTime() - new Date(todayIso).getTime();
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        return { member: m, diffDays };
      })
      .filter((item) => item.diffDays <= 14)
      .sort((a, b) => a.diffDays - b.diffDays);

    const weekRevenueTotal = revenue7DaysSeries.reduce((s, d) => s + d.revenue, 0);
    const latestGrowthActive =
      membershipGrowthSeries[membershipGrowthSeries.length - 1]?.active ?? activeMembers;

    return {
      totalMembers,
      activeMembers,
      frozenMembers,
      expiredMembers,
      cancelledMembers,
      activeRate,
      expiredRate,
      todayAttendance,
      yesterdayAttendance,
      attendanceDelta,
      attendanceDeltaPct,
      todayTransactions,
      paidReceipts,
      monthlyRevenue,
      todayRevenue,
      occupiedLockers,
      totalLockers,
      activePtCount: activePt.length,
      ptSessionsRemaining,
      activeProgramsCount: activePrograms.length,
      totalEnrolled,
      activeProductsCount: activeProducts.length,
      lowStockCount,
      expiringMembers,
      weekRevenueTotal,
      latestGrowthActive,
    };
  }, [
    members,
    attendance,
    receipts,
    lockers,
    personalTraining,
    academyPrograms,
    inventory,
    todayIso,
    yesterdayIso,
  ]);

  const liveAttendanceSeries = useMemo(() => {
    if (attendance7DaysSeries.length === 0) return attendance7DaysSeries;
    return attendance7DaysSeries.map((entry, idx) =>
      idx === attendance7DaysSeries.length - 1
        ? { ...entry, men: metrics.todayAttendance }
        : entry
    );
  }, [metrics.todayAttendance]);

  const gridStroke = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const tickFill = theme === 'dark' ? '#94A3B8' : '#64748B';

  const pulseTiles: Array<{
    id: string;
    label: string;
    value: string;
    sub: string;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
    section: NavSection;
    allowed: boolean;
    alert?: boolean;
  }> = [
    {
      id: 'lockers',
      label: t.dashboard.lockersOccupied,
      value: `${metrics.occupiedLockers}/${metrics.totalLockers}`,
      sub: isAr
        ? `${Math.max(0, metrics.totalLockers - metrics.occupiedLockers)} متاحة الآن`
        : `${Math.max(0, metrics.totalLockers - metrics.occupiedLockers)} available`,
      icon: Lock,
      accent: 'text-[#00AEEF] bg-[#00AEEF]/10',
      section: 'lockers',
      allowed: canLockers,
    },
    {
      id: 'pt',
      label: t.dashboard.activePtPackages,
      value: String(metrics.activePtCount),
      sub: isAr
        ? `${metrics.ptSessionsRemaining} جلسة متبقية`
        : `${metrics.ptSessionsRemaining} sessions left`,
      icon: Dumbbell,
      accent: 'text-[#FF6B2C] bg-[#FF6B2C]/10',
      section: 'personal_training',
      allowed: canPt,
    },
    {
      id: 'academy',
      label: t.dashboard.academyEnrolled,
      value: String(metrics.totalEnrolled),
      sub: isAr
        ? `${metrics.activeProgramsCount} برامج نشطة`
        : `${metrics.activeProgramsCount} active programs`,
      icon: GraduationCap,
      accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
      section: 'academy',
      allowed: canAcademy,
    },
    {
      id: 'inventory',
      label: t.dashboard.stockAlerts,
      value: String(metrics.lowStockCount),
      sub: isAr
        ? `من أصل ${metrics.activeProductsCount} منتج`
        : `of ${metrics.activeProductsCount} active SKUs`,
      icon: metrics.lowStockCount > 0 ? AlertTriangle : Package,
      accent:
        metrics.lowStockCount > 0
          ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
          : 'text-slate-600 dark:text-slate-300 bg-slate-500/10',
      section: 'inventory',
      allowed: canInventory,
      alert: metrics.lowStockCount > 0,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Executive Command Header — Single Elevation */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <BrandLogo
              src={settings.logoUrl}
              alt={gymName}
              backdrop={settings.logoBackdrop}
              className="h-14 w-20 sm:h-16 sm:w-24 rounded-xl shrink-0"
              imgClassName="p-1.5"
              initialsClassName="text-lg"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1
                  data-testid="dashboard-gym-heading"
                  className="text-lg sm:text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white break-words"
                >
                  {gymName}
                </h1>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#0077B6] dark:text-[#00D9F5]">
                  {branchSubtitle}
                </span>
              </div>

              {liveTagline && (
                <p className="text-xs text-slate-500 dark:text-slate-400">{liveTagline}</p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs text-slate-600 dark:text-slate-300">
                <span
                  data-testid="dashboard-gym-location"
                  className="inline-flex items-center gap-1.5 font-medium"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#FF6B2C] shrink-0" />
                  <span>{liveLocation}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <Clock className="h-3.5 w-3.5 text-[#00AEEF] shrink-0" />
                  <span>{liveHours}</span>
                </span>
                {settings.phone && (
                  <span
                    className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-500 dark:text-slate-400"
                    dir="ltr"
                  >
                    <Phone className="h-3 w-3 text-emerald-500 shrink-0" />
                    <span>{settings.phone}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Primary Desk Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canAttendance && (
              <button
                type="button"
                onClick={() => setActiveSection('attendance')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#00AEEF] hover:text-[#00AEEF] transition-colors whitespace-nowrap"
              >
                <ClipboardCheck className="h-3.5 w-3.5 text-[#00AEEF]" />
                <span>{t.dashboard.checkInNow}</span>
              </button>
            )}
            {canMembers && (
              <button
                type="button"
                onClick={() => setActiveSection('members')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#FF6B2C] hover:text-[#FF6B2C] transition-colors whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5 text-[#FF6B2C]" />
                <span>{t.dashboard.admitMember}</span>
              </button>
            )}
            {canBilling && (
              <button
                type="button"
                onClick={() => setActiveSection('billing')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-bold transition-colors whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>{t.dashboard.newReceipt}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Today's Attendance */}
        <div
          data-testid="kpi-todays-attendance"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.dashboard.todayAttendance}
              </span>
              <span className="h-8 w-8 rounded-lg bg-[#00AEEF]/10 text-[#00AEEF] flex items-center justify-center">
                <ClipboardCheck className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2.5">
              <span className="text-3xl font-extrabold font-mono tabular-nums text-slate-950 dark:text-white">
                {metrics.todayAttendance}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-mono font-semibold tabular-nums ${
                  metrics.attendanceDelta >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {metrics.attendanceDelta >= 0 ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" />
                )}
                {metrics.attendanceDelta >= 0
                  ? `+${metrics.attendanceDelta}`
                  : metrics.attendanceDelta}
                {metrics.attendanceDeltaPct !== null
                  ? ` (${metrics.attendanceDeltaPct >= 0 ? `+${metrics.attendanceDeltaPct}%` : `${metrics.attendanceDeltaPct}%`})`
                  : ''}
              </span>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{isAr ? 'أعضاء فريدون اليوم' : 'Unique check-ins today'}</span>
            <span className="font-mono">{todayIso}</span>
          </div>
        </div>

        {/* Yesterday's Attendance */}
        <div
          data-testid="kpi-yesterdays-attendance"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.dashboard.yesterdayAttendance}
              </span>
              <span className="h-8 w-8 rounded-lg bg-[#FF6B2C]/10 text-[#FF6B2C] flex items-center justify-center">
                <History className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-slate-950 dark:text-white">
              {metrics.yesterdayAttendance}
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{t.attendance.checkedInStatus}</span>
            <span className="font-mono">{yesterdayIso}</span>
          </div>
        </div>

        {/* Active Members */}
        <div
          data-testid="kpi-active-members"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.dashboard.activeMembers}
              </span>
              <span className="h-8 w-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {metrics.activeMembers}
              </span>
              <span className="text-xs font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {metrics.activeRate}%
              </span>
            </div>
          </div>
          <div className="mt-4 space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${metrics.activeRate}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                {metrics.totalMembers} {t.dashboard.totalMembers}
              </span>
              <span>
                {metrics.frozenMembers} {t.common.frozen}
              </span>
            </div>
          </div>
        </div>

        {/* Expired Members */}
        <div
          data-testid="kpi-expired-members"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.dashboard.expiredMembers}
              </span>
              <span className="h-8 w-8 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <UserX className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                {metrics.expiredMembers}
              </span>
              <span className="text-xs font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                {metrics.expiredRate}%
              </span>
            </div>
          </div>
          <div className="mt-4 space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-rose-500 transition-all"
                style={{ width: `${metrics.expiredRate}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                {metrics.expiringMembers.length} {t.dashboard.expiringSoon}
              </span>
              <span className="capitalize">
                {metrics.cancelledMembers} {t.common.cancelled.toLowerCase()}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Live Club Operations Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {pulseTiles.map((tile) => {
          const Icon = tile.icon;
          return (
            <button
              key={tile.id}
              type="button"
              disabled={!tile.allowed}
              onClick={() => tile.allowed && setActiveSection(tile.section)}
              className={`text-start rounded-xl border p-4 bg-white dark:bg-[#11161F] transition-colors flex items-center gap-3.5 ${
                tile.alert
                  ? 'border-amber-300 dark:border-amber-700/70'
                  : 'border-slate-200 dark:border-slate-800'
              } ${
                tile.allowed
                  ? 'hover:border-[#00AEEF] cursor-pointer'
                  : 'opacity-70 cursor-default'
              }`}
            >
              <div
                className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${tile.accent}`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {tile.label}
                </div>
                <div className="text-lg font-extrabold font-mono tabular-nums text-slate-950 dark:text-white leading-tight mt-0.5">
                  {tile.value}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {tile.sub}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Analytics Charts Grid (Men's Gym Only) */}
      <div className={`grid grid-cols-1 ${canRevenue ? 'lg:grid-cols-3' : 'lg:grid-cols-2'} gap-4`}>
        {canRevenue && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {t.dashboard.revenue7Days}
              </h2>
              <span className="text-xs font-bold font-mono tabular-nums text-[#00AEEF]">
                {formatKwd(metrics.weekRevenueTotal, language)}
              </span>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenue7DaysSeries}>
                  <defs>
                    <linearGradient id="stretchCyanGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00D9F5" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#00D9F5" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis
                    dataKey={isAr ? 'dayAr' : 'day'}
                    tick={{ fontSize: 11, fill: tickFill }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: tickFill }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(val) => [
                      formatKwd(Number(val ?? 0), language),
                      t.dashboard.monthlyRevenue,
                    ]}
                    contentStyle={{
                      backgroundColor: theme === 'dark' ? '#0E1116' : '#FFFFFF',
                      borderColor: gridStroke,
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#00AEEF"
                    strokeWidth={2.25}
                    fill="url(#stretchCyanGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* 7-Day Gym Attendance (Men's Gym) */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {t.dashboard.attendanceTrend}
            </h2>
            <span className="text-[11px] font-mono font-semibold text-[#0077B6] dark:text-[#00D9F5]">
              {t.common.men}
            </span>
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={liveAttendanceSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis
                  dataKey={isAr ? 'dayAr' : 'day'}
                  tick={{ fontSize: 11, fill: tickFill }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: tickFill }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: theme === 'dark' ? '#0E1116' : '#FFFFFF',
                    borderColor: gridStroke,
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="men" name={t.common.men} fill="#00AEEF" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Membership Growth */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {t.dashboard.membershipGrowth}
            </h2>
            <span className="text-xs font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {metrics.latestGrowthActive} {t.common.active}
            </span>
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={membershipGrowthSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis
                  dataKey={isAr ? 'monthAr' : 'month'}
                  tick={{ fontSize: 11, fill: tickFill }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: tickFill }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: theme === 'dark' ? '#0E1116' : '#FFFFFF',
                    borderColor: gridStroke,
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="active"
                  name={t.dashboard.activeMembers}
                  stroke="#16A34A"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#16A34A' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Operational Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Expiring Memberships */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#F59E0B]" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {t.dashboard.expiringSoon}
              </h2>
              <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                {metrics.expiringMembers.length}
              </span>
            </div>
            {canMembers && (
              <button
                type="button"
                onClick={() => setActiveSection('members')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#00AEEF] hover:underline"
              >
                <span>{t.dashboard.viewAll}</span>
                <ArrowRight className="h-3 w-3 rtl:rotate-180" />
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {metrics.expiringMembers.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                {t.common.emptyTitle}
              </div>
            ) : (
              metrics.expiringMembers.map(({ member: m, diffDays }) => (
                <div
                  key={m.id}
                  className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 hover:bg-slate-50/70 dark:hover:bg-[#161D29]/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {isAr ? m.fullNameAr : m.fullNameEn}
                      </span>
                      <span
                        className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md border shrink-0 ${
                          diffDays <= 3
                            ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                            : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20'
                        }`}
                      >
                        {diffDays <= 0 ? (isAr ? 'اليوم' : 'Due') : `${diffDays}d`}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      {m.memberCode} · {t.members.endDate}: {m.endDate}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (canBilling) {
                        startMemberBillingFlow({
                          mode: 'renew',
                          memberId: m.id,
                          planId: m.planId,
                        });
                        return;
                      }
                      renewMember(m.id);
                      toast.success(
                        isAr
                          ? `تم تجديد اشتراك ${m.fullNameAr}`
                          : `Renewed membership for ${m.fullNameEn}`
                      );
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-[#00AEEF] hover:text-[#00AEEF] transition-colors shrink-0"
                  >
                    {t.dashboard.renew}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Today's Transactions (12:00 AM Daily Cycle) */}
        <div
          data-testid="dashboard-today-transactions-panel"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-[#00AEEF]" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {canRevenue ? t.dashboard.recentTransactions : t.dashboard.recentAdmissions}
                </h2>
              </div>
              {canRevenue && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                  {todayIso} · {t.dashboard.sinceMidnight} ·{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {formatKwd(metrics.todayRevenue, language)}
                  </strong>
                </p>
              )}
            </div>
            {canRevenue && (
              <button
                type="button"
                onClick={() => setActiveSection('billing')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#00AEEF] hover:underline shrink-0"
              >
                <span>{t.dashboard.viewAll}</span>
                <ArrowRight className="h-3 w-3 rtl:rotate-180" />
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {canRevenue ? (
              metrics.todayTransactions.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">
                  {t.dashboard.noTransactionsToday}
                </div>
              ) : (
                metrics.todayTransactions.map((r) => {
                  const timeStr = getKuwaitTimeFromTimestamp(r.createdAt);
                  return (
                    <div
                      key={r.id}
                      className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 hover:bg-slate-50/70 dark:hover:bg-[#161D29]/50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {isAr ? r.memberNameAr : r.memberNameEn}
                          </span>
                          <StatusText
                            status={r.status === 'PAID' ? 'success' : 'neutral'}
                            label={t.common[r.status === 'PAID' ? 'paid' : 'cancelled']}
                          />
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          #{r.receiptNumber} · {todayIso}
                          {timeStr ? ` ${timeStr}` : ''}
                        </div>
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                        {formatKwd(r.paidAmountKwd, language)}
                      </div>
                    </div>
                  );
                })
              )
            ) : (
              members.slice(0, 4).map((m) => (
                <div
                  key={m.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#161D29]/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {isAr ? m.fullNameAr : m.fullNameEn}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                      {m.memberCode} · {m.startDate}
                    </div>
                  </div>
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
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
