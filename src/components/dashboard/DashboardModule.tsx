import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  Clock,
  Dumbbell,
  GraduationCap,
  Lock,
  MapPin,
  Package,
  Phone,
  Plus,
  UserPlus,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { initialGymSettings } from '../../data/mockData';
import { getTranslations } from '../../i18n/translations';
import { normalizeDisplayDigits, resolveGymDisplayName } from '../../lib/branding';
import {
  formatKwd,
  getKuwaitTimeFromTimestamp,
  getKuwaitDateFromTimestamp,
  getKuwaitTodayIso,
  getMsUntilKuwaitMidnight,
  isTimestampInKuwaitDay,
  isGymBillingReceipt,
  shiftIsoDate,
} from '../../lib/gymCalculations';
import { canRoleAccessSection, useRagnosStore } from '../../stores/useRagnosStore';
import type { NavSection } from '../../types/ragnos';
import { StatusText } from '../shared/UiPrimitives';

export function DashboardModule() {
  const {
    language,
    auth,
    settings,
    members,
    attendance,
    receipts: allReceipts,
    lockers,
    personalTraining,
    academyPrograms,
    inventory,
    rolePermissions,
    setActiveSection,
    startMemberBillingFlow,
  } = useRagnosStore();
  const receipts = useMemo(() => allReceipts.filter(isGymBillingReceipt), [allReceipts]);
  const t = getTranslations(language);
  const isAr = language === 'ar';

  const gymName = resolveGymDisplayName(settings, language);
  const configuredBranch = (isAr ? settings.branchNameAr : settings.branchNameEn)?.trim();
  const branchSubtitle = configuredBranch && configuredBranch !== "MEN'S GYM"
    ? configuredBranch
    : (isAr ? 'نادي الرجال' : "Men's gym");
  const liveLocation =
    (isAr ? settings.addressAr : settings.addressEn)?.trim() ||
    (isAr ? 'الكويت' : 'Kuwait');
  const liveHours =
    (isAr ? settings.operatingHoursAr : settings.operatingHoursEn)?.trim() ||
    (isAr ? 'النادي 24 ساعة · المسبح 5 ص – 2 ص' : 'Gym 24 hours · Pool 5:00 AM – 2:00 AM');
  const liveTagline = (isAr ? settings.taglineAr : settings.taglineEn)?.trim();
  const defaultTagline = isAr ? initialGymSettings.taglineAr : initialGymSettings.taglineEn;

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
  const attendanceByDate = useMemo(() => {
    const dates = Array.from({ length: 7 }, (_, index) => shiftIsoDate(todayIso, index - 6));
    const visitorsByDate = new Map(dates.map((date) => [date, new Set<string>()]));
    for (const entry of attendance) {
      if (entry.status !== 'cancelled' && entry.accessResult !== 'denied') {
        visitorsByDate.get(entry.date)?.add(entry.memberId);
      }
    }
    return dates.map((date) => ({ date, count: visitorsByDate.get(date)?.size ?? 0 }));
  }, [attendance, todayIso]);
  const yesterdayIso = attendanceByDate[5].date;

  const metrics = useMemo(() => {
    const totalMembers = members.length;
    const active = members.filter((member) => member.status === 'active' && member.planId &&
      member.startDate <= todayIso && member.endDate >= todayIso);
    const activeMembers = active.length;
    const frozenMembers = members.filter((m) => m.status === 'frozen').length;
    const expiredMembers = members.filter((member) => member.status === 'expired' ||
      (member.status === 'active' && member.endDate < todayIso)).length;
    const cancelledMembers = members.filter((m) => m.status === 'cancelled').length;
    const activeRate = Math.round((activeMembers / Math.max(1, totalMembers)) * 100);
    const expiredRate = Math.round((expiredMembers / Math.max(1, totalMembers)) * 100);

    const todayAttendance = attendanceByDate[6].count;
    const yesterdayAttendance = attendanceByDate[5].count;
    const attendanceDelta = todayAttendance - yesterdayAttendance;
    const attendanceDeltaPct =
      yesterdayAttendance > 0
        ? Math.round((attendanceDelta / yesterdayAttendance) * 100)
        : null;

    const todayTransactions = receipts.filter((r) =>
      isTimestampInKuwaitDay(r.createdAt, todayIso)
    );
    const todayRevenue = todayTransactions
      .filter((r) => r.status === 'PAID')
      .reduce((sum, r) => sum + r.paidAmountKwd, 0);

    const occupiedLockers = lockers.filter((l) => l.status === 'occupied').length;
    const totalLockers = lockers.length;

    const activePt = personalTraining.filter((p) => p.clientType !== 'non_member' && p.status === 'active');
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

    const expiringMembers = active
      .map((m) => {
        const diffMs = new Date(m.endDate).getTime() - new Date(todayIso).getTime();
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        return { member: m, diffDays };
      })
      .filter((item) => item.diffDays <= 14)
      .sort((a, b) => a.diffDays - b.diffDays);

    const dailyFils = new Map<string, number>();
    for (const receipt of receipts) {
      if (receipt.status !== 'PAID') continue;
      const date = getKuwaitDateFromTimestamp(receipt.createdAt);
      dailyFils.set(date, (dailyFils.get(date) ?? 0) + Math.round(receipt.paidAmountKwd * 1000));
    }
    const shortDate = new Intl.DateTimeFormat(language === 'ar' ? 'ar-KW' : 'en-KW', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const shortMonth = new Intl.DateTimeFormat(language === 'ar' ? 'ar-KW' : 'en-KW', { month: 'short', timeZone: 'UTC' });
    const revenueSeries = attendanceByDate.map(({ date }) => ({
      label: shortDate.format(new Date(date)), revenue: (dailyFils.get(date) ?? 0) / 1000,
    }));
    const admissions = new Map<string, number>();
    for (const member of members) {
      if (!member.createdAt) continue;
      const month = getKuwaitDateFromTimestamp(member.createdAt).slice(0, 7);
      admissions.set(month, (admissions.get(month) ?? 0) + 1);
    }
    const month = new Date(`${todayIso.slice(0, 7)}-01T00:00:00Z`);
    const admissionSeries = Array.from({ length: 6 }, (_, index) => {
      const day = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() - 5 + index, 1));
      return { label: shortMonth.format(day), admissions: admissions.get(day.toISOString().slice(0, 7)) ?? 0 };
    });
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
      weekRevenueTotal: attendanceByDate.reduce((fils, { date }) => fils + (dailyFils.get(date) ?? 0), 0) / 1000,
      revenueSeries,
      admissionSeries,
    };
  }, [
    members,
    attendanceByDate,
    receipts,
    lockers,
    personalTraining,
    academyPrograms,
    inventory,
    todayIso,
    language,
  ]);

  const attendanceSeries = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(isAr ? 'ar-KW' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      numberingSystem: 'latn',
      timeZone: 'UTC',
    });
    return attendanceByDate.map((entry) => ({
      ...entry,
      day: formatter.format(new Date(entry.date)),
    }));
  }, [attendanceByDate, isAr]);

  const tick = { fontSize: isAr ? 13 : 12, fill: 'var(--desk-muted)' };
  const tooltipStyle = {
    backgroundColor: 'var(--desk-panel)',
    borderColor: 'var(--desk-line)',
    borderRadius: 8,
    color: 'var(--desk-ink)',
    fontSize: 13,
  };

  const pulseTiles: Array<{
    id: string;
    label: string;
    value: string;
    sub: string;
    icon: React.ComponentType<{ className?: string; size?: number; strokeWidth?: number }>;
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
      section: 'inventory',
      allowed: canInventory,
      alert: metrics.lowStockCount > 0,
    },
  ];

  const attendanceChange = metrics.attendanceDelta > 0
    ? `+${metrics.attendanceDelta}`
    : String(metrics.attendanceDelta);
  const attendanceChangePercent = metrics.attendanceDeltaPct === null
    ? ''
    : ` (${metrics.attendanceDeltaPct > 0 ? '+' : ''}${metrics.attendanceDeltaPct}%)`;

  const stats = [
    {
      id: 'kpi-todays-attendance',
      label: t.dashboard.todayAttendance,
      value: metrics.todayAttendance,
      detail: (
        <>
          <bdi
            dir="ltr"
            className={metrics.attendanceDelta > 0
              ? 'text-emerald-700 dark:text-emerald-400'
              : metrics.attendanceDelta < 0
                ? 'text-rose-700 dark:text-rose-400'
                : undefined}
          >
            {attendanceChange}{attendanceChangePercent}
          </bdi>{' '}
          {isAr ? 'مقارنة بأمس' : 'vs yesterday'}
        </>
      ),
    },
    {
      id: 'kpi-yesterdays-attendance',
      label: t.dashboard.yesterdayAttendance,
      value: metrics.yesterdayAttendance,
      detail: <time dateTime={yesterdayIso} dir="ltr">{yesterdayIso}</time>,
    },
    {
      id: 'kpi-active-members',
      label: t.dashboard.activeMembers,
      value: metrics.activeMembers,
      rate: metrics.activeRate,
      detail: <>{metrics.totalMembers} {t.dashboard.totalMembers.toLowerCase()} · {metrics.frozenMembers} {t.common.frozen.toLowerCase()}</>,
    },
    {
      id: 'kpi-expired-members',
      label: t.dashboard.expiredMembers,
      value: metrics.expiredMembers,
      rate: metrics.expiredRate,
      detail: <>{metrics.expiringMembers.length} {t.dashboard.expiringSoon.toLowerCase()} · {metrics.cancelledMembers} {t.common.cancelled.toLowerCase()}</>,
    },
  ];

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 border-b border-desk-line pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-desk-muted">
            <time
              dateTime={todayIso}
              className="inline-flex items-center gap-2 rounded-md border border-desk-line bg-desk-panel px-2 py-1"
            >
              <Clock size={16} strokeWidth={1.5} aria-hidden="true" />
              {isAr ? 'تاريخ الكويت' : 'Kuwait date'}
              <bdi dir="ltr" className="font-mono text-xs tabular-nums">{todayIso}</bdi>
            </time>
            <bdi>{branchSubtitle}</bdi>
          </div>
          <h1 data-testid="dashboard-gym-heading" className="text-3xl font-medium leading-tight break-words sm:text-4xl">
            <bdi>{gymName}</bdi>
          </h1>
          {liveTagline && liveTagline !== liveHours && liveTagline !== defaultTagline && (
            <p className="text-sm text-desk-secondary"><bdi>{normalizeDisplayDigits(liveTagline)}</bdi></p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-desk-muted">
            <span data-testid="dashboard-gym-location" className="inline-flex items-center gap-2">
              <MapPin size={16} strokeWidth={1.5} className="shrink-0" />
              <bdi>{normalizeDisplayDigits(liveLocation)}</bdi>
            </span>
            <span className="inline-flex items-center gap-2">
              <Clock size={16} strokeWidth={1.5} className="shrink-0" />
              <bdi>{normalizeDisplayDigits(liveHours)}</bdi>
            </span>
            {settings.phone && (
              <span className="inline-flex items-center gap-2">
                <Phone size={16} strokeWidth={1.5} className="shrink-0" />
                <bdi dir="ltr" className="font-mono text-xs tabular-nums">{settings.phone}</bdi>
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canAttendance && (
            <button type="button" onClick={() => setActiveSection('attendance')} className="desk-control text-sm">
              <ClipboardCheck size={16} strokeWidth={1.5} />
              {t.dashboard.checkInNow}
            </button>
          )}
          {canMembers && (
            <button type="button" onClick={() => setActiveSection('members')} className="desk-control text-sm">
              <UserPlus size={16} strokeWidth={1.5} />
              {t.dashboard.admitMember}
            </button>
          )}
          {canBilling && (
            <button type="button" onClick={() => setActiveSection('billing')} className="desk-primary text-sm">
              <Plus size={16} strokeWidth={1.5} />
              {t.dashboard.newReceipt}
            </button>
          )}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {stats.map(({ id, label, value, rate, detail }) => (
          <div key={id} data-testid={id} className="desk-panel flex flex-col p-4 sm:p-5">
            <div className="min-h-10 text-sm font-medium text-desk-secondary sm:min-h-0">{label}</div>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-mono text-3xl font-medium tabular-nums">{value}</span>
              {rate !== undefined && (
                <bdi dir="ltr" className="font-mono text-xs tabular-nums text-desk-muted">{rate}%</bdi>
              )}
            </div>
            <div className="mt-auto pt-3 text-xs leading-relaxed text-desk-muted">{detail}</div>
          </div>
        ))}
      </div>

      <div className="desk-panel grid grid-cols-2 gap-px overflow-hidden bg-desk-line lg:grid-cols-4">
        {pulseTiles.map((tile) => {
          const Icon = tile.icon;
          return (
            <button
              key={tile.id}
              type="button"
              disabled={!tile.allowed}
              onClick={() => setActiveSection(tile.section)}
              className="flex min-w-0 items-start gap-2 bg-desk-panel p-3 text-start transition-colors hover:bg-desk-raised focus-visible:-outline-offset-2 disabled:hover:bg-desk-panel sm:gap-3 sm:p-4"
            >
              <Icon size={16} strokeWidth={1.5} className={`mt-1 shrink-0 ${tile.alert ? 'text-amber-700 dark:text-amber-400' : 'text-desk-muted'}`} />
              <span className="min-w-0">
                <span className="block text-xs leading-relaxed text-desk-secondary sm:text-sm">{tile.label}</span>
                <bdi dir="ltr" className="mt-1 block font-mono text-lg font-medium tabular-nums rtl:text-right">{tile.value}</bdi>
                <span className="block text-xs leading-relaxed text-desk-muted">{tile.sub}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {canRevenue && (
          <section className="desk-panel flex flex-col p-4 sm:p-5 lg:row-span-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-medium">{t.dashboard.revenue7Days}</h2>
                <bdi className="mt-2 block font-mono text-2xl font-medium tabular-nums text-desk-accent">
                  {formatKwd(metrics.weekRevenueTotal, language)}
                </bdi>
              </div>
            </div>
            <div dir="ltr" className="mt-4 min-h-60 flex-1 lg:min-h-72">
              <ResponsiveContainer width="100%" height="100%" minHeight={240}>
                <AreaChart data={metrics.revenueSeries} margin={{ top: 12, right: 12, bottom: 4, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--desk-line)" />
                  <XAxis dataKey="label" tickFormatter={normalizeDisplayDigits} tick={tick} tickMargin={8} axisLine={false} tickLine={false} reversed={isAr} />
                  <YAxis width={36} tick={tick} axisLine={false} tickLine={false} orientation={isAr ? 'right' : 'left'} />
                  <Tooltip
                    labelFormatter={(label) => normalizeDisplayDigits(String(label))}
                    formatter={(val) => [formatKwd(Number(val ?? 0), language), t.dashboard.revenue]}
                    contentStyle={tooltipStyle}
                    labelStyle={{ color: 'var(--desk-ink)' }}
                    itemStyle={{ color: 'var(--desk-ink)' }}
                  />
                  <Area type="monotone" dataKey="revenue" stroke="var(--desk-accent)" strokeWidth={2} fill="var(--desk-accent)" fillOpacity={0.12} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>
        )}

        <section className="desk-panel p-4 sm:p-5">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-base font-medium">{t.dashboard.attendanceTrend}</h2>
            <span className="text-xs text-desk-muted">{t.common.men}</span>
          </div>
          <div dir="ltr" className={canRevenue ? 'h-36' : 'h-64'}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={attendanceSeries} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--desk-line)" />
                <XAxis
                  dataKey="day"
                  tick={tick}
                  tickMargin={8}
                  axisLine={false}
                  tickLine={false}
                  reversed={isAr}
                  minTickGap={14}
                />
                <YAxis width={26} allowDecimals={false} tick={tick} axisLine={false} tickLine={false} orientation={isAr ? 'right' : 'left'} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelStyle={{ color: 'var(--desk-ink)' }}
                  itemStyle={{ color: 'var(--desk-ink)' }}
                />
                <Bar dataKey="count" name={t.dashboard.checkIns} radius={[3, 3, 0, 0]} maxBarSize={40} isAnimationActive={false}>
                  {attendanceSeries.map(({ date }) => (
                    <Cell key={date} fill={date === todayIso ? 'var(--desk-accent)' : 'var(--desk-series-soft)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="desk-panel p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-medium">{isAr ? 'تسجيل الأعضاء حسب الشهر' : 'Member admissions by month'}</h2>
          </div>
          <div className="text-sm text-desk-secondary">
            <bdi className="font-mono font-medium tabular-nums">{metrics.activeMembers}</bdi> {t.common.active.toLowerCase()}
          </div>
          <div dir="ltr" className="mt-2 h-28">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={metrics.admissionSeries} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <XAxis dataKey="label" tick={tick} tickMargin={8} axisLine={false} tickLine={false} padding={{ left: 14, right: 14 }} reversed={isAr} />
                <YAxis hide allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: 'var(--desk-ink)' }} itemStyle={{ color: 'var(--desk-ink)' }} />
                <Line type="monotone" dataKey="admissions" name={isAr ? 'التسجيلات' : 'Admissions'} stroke="var(--desk-series)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Bottom Operational Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Expiring Memberships */}
        <div className="desk-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-desk-line flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-medium">
                {t.dashboard.expiringSoon}
              </h2>
              <span className="font-mono text-xs tabular-nums text-desk-muted">
                {metrics.expiringMembers.length}
              </span>
            </div>
            {canMembers && (
              <button
                type="button"
                onClick={() => setActiveSection('members')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-desk-accent hover:underline"
              >
                <span>{t.dashboard.viewAll}</span>
                <ArrowRight size={16} strokeWidth={1.5} className="rtl:-scale-x-100" />
              </button>
            )}
          </div>
          <div className="divide-y divide-desk-line">
            {metrics.expiringMembers.length === 0 ? (
              <div className="p-6 text-sm text-desk-muted text-center">
                {t.common.emptyTitle}
              </div>
            ) : (
              metrics.expiringMembers.map(({ member: m, diffDays }) => (
                <div
                  key={m.id}
                  className="px-4 sm:px-5 py-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 sm:gap-3 hover:bg-desk-raised transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate">
                        <bdi>{isAr ? m.fullNameAr : m.fullNameEn}</bdi>
                      </span>
                      <span
                        className={`text-xs shrink-0 ${
                          diffDays <= 3
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {diffDays <= 0 ? (isAr ? 'اليوم' : 'Due today') : (isAr ? `${diffDays} يوم` : `${diffDays}d`)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-desk-muted">
                      <bdi dir="ltr" className="font-mono tabular-nums">{m.memberCode}</bdi> · {t.members.endDate}{' '}
                      <bdi dir="ltr" className="font-mono tabular-nums">{m.endDate}</bdi>
                    </div>
                  </div>
                  {canBilling && <button
                    type="button"
                    onClick={() => startMemberBillingFlow({ mode: 'renew', memberId: m.id, planId: m.planId })}
                    className="desk-control shrink-0 text-sm"
                  >
                    {t.dashboard.renew}
                  </button>}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Today's Transactions (12:00 AM Daily Cycle) */}
        <div
          data-testid="dashboard-today-transactions-panel"
          className="desk-panel overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-desk-line flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-medium">
                  {canRevenue ? t.dashboard.recentTransactions : t.dashboard.recentAdmissions}
                </h2>
              </div>
              {canRevenue && (
                <p className="mt-1 text-xs text-desk-muted">
                  <time dateTime={todayIso} dir="ltr" className="font-mono tabular-nums">{todayIso}</time> · {t.dashboard.sinceMidnight} ·{' '}
                  <strong className="font-mono font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
                    <bdi>{formatKwd(metrics.todayRevenue, language)}</bdi>
                  </strong>
                </p>
              )}
            </div>
            {canRevenue && (
              <button
                type="button"
                onClick={() => setActiveSection('billing')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-desk-accent hover:underline shrink-0"
              >
                <span>{t.dashboard.viewAll}</span>
                <ArrowRight size={16} strokeWidth={1.5} className="rtl:-scale-x-100" />
              </button>
            )}
          </div>
          <div className="divide-y divide-desk-line max-h-80 overflow-y-auto">
            {canRevenue ? (
              metrics.todayTransactions.length === 0 ? (
                <div className="p-6 text-sm text-desk-muted text-center">
                  {t.dashboard.noTransactionsToday}
                </div>
              ) : (
                metrics.todayTransactions.map((r) => {
                  const timeStr = getKuwaitTimeFromTimestamp(r.createdAt);
                  return (
                    <div
                      key={r.id}
                      className="px-4 sm:px-5 py-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 sm:gap-3 hover:bg-desk-raised transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium truncate">
                            <bdi>{isAr ? r.memberNameAr : r.memberNameEn}</bdi>
                          </span>
                          <StatusText
                            status={r.status === 'PAID' ? 'success' : 'neutral'}
                            label={r.status === 'PAID' ? (isAr ? t.common.paid : 'Paid') : (isAr ? t.common.cancelled : 'Cancelled')}
                          />
                        </div>
                        <div className="text-xs text-desk-muted font-mono tabular-nums mt-1">
                          <bdi dir="ltr">#{r.receiptNumber} · {todayIso}{timeStr ? ` ${timeStr}` : ''}</bdi>
                        </div>
                      </div>
                      <div className="shrink-0 font-mono text-sm font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
                        <bdi>{formatKwd(r.paidAmountKwd, language)}</bdi>
                      </div>
                    </div>
                  );
                })
              )
            ) : (
              members.slice(0, 4).map((m) => (
                <div
                  key={m.id}
                  className="px-5 py-4 flex items-center justify-between gap-3 hover:bg-desk-raised transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">
                      <bdi>{isAr ? m.fullNameAr : m.fullNameEn}</bdi>
                    </div>
                    <div className="text-xs text-desk-muted font-mono mt-1">
                      <bdi dir="ltr">{m.memberCode} · {m.startDate}</bdi>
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
