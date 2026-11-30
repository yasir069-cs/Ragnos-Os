import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Dumbbell,
  History,
  RefreshCw,
  ScanLine,
  Search,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  User,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useRagnosStore } from '../../stores/useRagnosStore';
import { getKuwaitDateTime, getKuwaitTodayIso } from '../../lib/gymCalculations';
import {
  buildEnrichedAttendanceEvents,
  computeAttendanceOverviewStats,
  filterAttendanceHistory,
  selectLatestDistinctAccess,
  type EnrichedAttendanceEvent,
} from '../../lib/modules4to10';
import { subscribeGateStream } from '../../lib/services/ragnosService';

function formatDisplayDate(iso: string, isAr: boolean): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat(isAr ? 'ar-KW' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function formatKuwaitHeaderDate(now: Date, isAr: boolean): string {
  return new Intl.DateTimeFormat(isAr ? 'ar-KW' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kuwait',
  }).format(now);
}

interface MemberPhotoFrameProps {
  photoUrl: string | null;
  alt: string;
  size: 'card' | 'thumb';
}

const MemberPhotoFrame: React.FC<MemberPhotoFrameProps> = ({ photoUrl, alt, size }) => {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(photoUrl && !failed);

  if (size === 'thumb') {
    return (
      <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
        {showImage ? (
          <img
            src={photoUrl!}
            alt={alt}
            onError={() => setFailed(true)}
            className="w-full h-full object-cover object-top"
          />
        ) : (
          <User className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
        )}
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-slate-100 dark:bg-slate-800/80 flex items-center justify-center">
      {showImage ? (
        <img
          src={photoUrl!}
          alt={alt}
          onError={() => setFailed(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 text-slate-400 dark:text-slate-500 select-none">
          <div className="w-16 h-16 rounded-xl bg-slate-200/80 dark:bg-slate-700/70 flex items-center justify-center">
            <User className="w-8 h-8" aria-hidden="true" />
          </div>
          <span className="text-[10px] font-mono font-semibold tracking-wider uppercase">
            No Photo
          </span>
        </div>
      )}
    </div>
  );
};

export const AttendanceModule: React.FC = () => {
  const language = useRagnosStore((s) => s.language);
  const isAr = language === 'ar';
  const settings = useRagnosStore((s) => s.settings);
  const attendance = useRagnosStore((s) => s.attendance);
  const members = useRagnosStore((s) => s.members);
  const attendanceFeedStatus = useRagnosStore((s) => s.attendanceFeedStatus);
  const attendanceLastSyncAt = useRagnosStore((s) => s.attendanceLastSyncAt);
  const refreshAttendanceOverview = useRagnosStore((s) => s.refreshAttendanceOverview);

  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [clockNow, setClockNow] = useState<Date>(() => new Date());

  // Live Kuwait clock + SSE live gate event subscription + periodic catch-up refresh
  useEffect(() => {
    const tick = setInterval(() => setClockNow(new Date()), 15_000);
    const unsubscribe = subscribeGateStream(() => {
      void refreshAttendanceOverview();
    });
    const syncInterval = setInterval(() => {
      void refreshAttendanceOverview();
    }, 30_000);
    void refreshAttendanceOverview();
    return () => {
      clearInterval(tick);
      clearInterval(syncInterval);
      unsubscribe();
    };
  }, [refreshAttendanceOverview]);

  const kuwaitNow = useMemo(() => getKuwaitDateTime(clockNow), [clockNow]);
  const todayIso = useMemo(() => getKuwaitTodayIso(clockNow), [clockNow]);

  const enrichedEvents = useMemo(
    () => buildEnrichedAttendanceEvents(attendance, members, todayIso),
    [attendance, members, todayIso]
  );

  const stats = useMemo(
    () => computeAttendanceOverviewStats(attendance, members, todayIso),
    [attendance, members, todayIso]
  );

  const latestFourCards = useMemo(
    () => selectLatestDistinctAccess(enrichedEvents, 4),
    [enrichedEvents]
  );

  const historyRows = useMemo(
    () => filterAttendanceHistory(enrichedEvents, searchQuery, 50),
    [enrichedEvents, searchQuery]
  );

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setClockNow(new Date());
    try {
      await refreshAttendanceOverview();
    } finally {
      setIsRefreshing(false);
    }
  };

  const gymTitle = isAr ? settings.gymNameAr : settings.gymNameEn;
  const branchLabel = isAr ? 'نادي الرجال' : "MEN'S GYM";

  const renderStatusTag = (ev: EnrichedAttendanceEvent) => {
    if (ev.accessResult === 'denied') {
      return (
        <span
          title={ev.denialReason || 'Access Denied'}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold uppercase tracking-wide bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30"
        >
          <XCircle className="w-3 h-3 shrink-0" />
          {isAr ? 'مرفوض' : 'DENIED'}
        </span>
      );
    }
    if (ev.memberStatus === 'frozen') {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-mono font-bold uppercase tracking-wide bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30">
          {isAr ? 'مجمّد' : 'FROZEN'}
        </span>
      );
    }
    if (ev.memberStatus === 'cancelled') {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-mono font-bold uppercase tracking-wide bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          {isAr ? 'ملغي' : 'CANCELLED'}
        </span>
      );
    }
    if (ev.memberStatus === 'expired' || (ev.daysLeft !== null && ev.daysLeft < 0)) {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-mono font-bold uppercase tracking-wide bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30">
          {isAr ? 'منتهي' : 'EXPIRED'}
        </span>
      );
    }
    const days = Math.max(0, ev.daysLeft ?? 0);
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-mono font-bold uppercase tracking-wide bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 tabular-nums">
        {isAr ? `متبقي ${days} يوم` : `${days} DAYS LEFT`}
      </span>
    );
  };

  const passRatePct = Math.max(0, Math.min(100, stats.grantPassRatePercent));

  return (
    <div className="space-y-5" data-testid="attendance-overview-module">
      {/* Top Slate-Teal Command Bar */}
      <header className="rounded-xl bg-gradient-to-r from-[#162934] via-[#1C3340] to-[#172C38] text-white px-4 sm:px-6 py-4 border border-[#2C4B5C]/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-6 min-w-0">
          {/* Gym Brand Block */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0 overflow-hidden">
              {settings.logoUrl ? (
                <img
                  src={settings.logoUrl}
                  alt={gymTitle}
                  className="w-8 h-8 object-contain"
                />
              ) : (
                <Dumbbell className="w-5 h-5 text-[#00D9F5]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-wide uppercase truncate text-white">
                {gymTitle}
              </div>
              <div className="text-[11px] font-mono font-bold tracking-widest uppercase text-teal-300/90 truncate">
                {branchLabel}
              </div>
            </div>
          </div>

          <div className="hidden sm:block h-9 w-px bg-white/15 shrink-0" />

          {/* Attendance Overview Title */}
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white leading-tight">
              {isAr ? 'نظرة عامة على الحضور' : 'Attendance Overview'}
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              {isAr ? 'مراقبة دخول الأعضاء المباشرة' : 'Live member access monitoring'}
            </p>
          </div>
        </div>

        {/* Right Telemetry Cluster: Kuwait Date/Time, Feed Status, Last Sync & Refresh */}
        <div className="flex flex-wrap items-center gap-3 sm:gap-4 lg:justify-end">
          <div className="text-start lg:text-end">
            <div className="text-[11px] text-slate-300 font-medium">
              {formatKuwaitHeaderDate(clockNow, isAr)}
            </div>
            <div className="text-lg font-extrabold font-mono tracking-tight tabular-nums text-white leading-tight">
              {kuwaitNow.timeHm}
            </div>
          </div>

          <div className="hidden sm:block h-8 w-px bg-white/15 shrink-0" />

          <div className="flex flex-col items-start sm:items-end">
            {attendanceFeedStatus === 'live' ? (
              <span
                data-testid="attendance-feed-status"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-400/35"
              >
                <Wifi className="w-3.5 h-3.5 shrink-0" />
                {isAr ? 'مباشر' : 'LIVE'}
              </span>
            ) : attendanceFeedStatus === 'delayed' ? (
              <span
                data-testid="attendance-feed-status"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-bold uppercase tracking-wider bg-amber-500/20 text-amber-200 border border-amber-400/40"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {isAr ? 'متأخر' : 'DELAYED'}
              </span>
            ) : (
              <span
                data-testid="attendance-feed-status"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-bold uppercase tracking-wider bg-rose-500/25 text-rose-200 border border-rose-400/40"
              >
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                {isAr ? 'غير متصل' : 'OFFLINE'}
              </span>
            )}
            <span className="text-[11px] font-mono text-slate-300 mt-1 tabular-nums">
              {isAr ? `مزامنة ${attendanceLastSyncAt}` : `Synced ${attendanceLastSyncAt}`}
            </span>
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 active:bg-white/25 border border-white/20 text-xs font-semibold text-white transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </header>

      {/* Connection Drop Alert (shown only when delayed or offline) */}
      {attendanceFeedStatus !== 'live' && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            attendanceFeedStatus === 'offline'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
          }`}
        >
          <span>
            {attendanceFeedStatus === 'offline'
              ? isAr
                ? `انقطع الاتصال بخدمة الحضور. آخر مزامنة ناجحة: ${attendanceLastSyncAt}. سيتم استرجاع الأحداث الفائتة تلقائياً دون تكرار عند عودة الاتصال.`
                : `Attendance feed is currently Offline. Last successful sync: ${attendanceLastSyncAt}. Missed events will be caught up without duplicates on reconnect.`
              : isAr
                ? `تحديث الحضور متأخر. آخر مزامنة ناجحة: ${attendanceLastSyncAt}.`
                : `Attendance feed is Delayed. Last successful sync: ${attendanceLastSyncAt}.`}
          </span>
        </div>
      )}

      {/* Section 1: Overview — 4 Single-Elevation KPI Cards */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {isAr ? 'نظرة عامة' : 'Overview'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? 'إحصائيات مباشرة من قاعدة بيانات الحضور (أعضاء فريدون يومياً)'
                : 'Live totals from the attendance database'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* TODAY */}
          <div
            data-testid="kpi-attendance-today"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {isAr ? 'اليوم' : 'TODAY'}
                </span>
                <span className="h-8 w-8 rounded-lg bg-[#00AEEF]/10 text-[#00AEEF] flex items-center justify-center">
                  <Calendar className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-2.5 flex-wrap">
                <span className="text-3xl font-extrabold font-mono text-slate-950 dark:text-white tabular-nums">
                  {stats.todayUniqueCount.toLocaleString()}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-mono font-semibold tabular-nums ${
                    stats.deltaCount >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {stats.deltaCount >= 0 ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5" />
                  )}
                  {stats.deltaCount >= 0 ? `+${stats.deltaCount}` : stats.deltaCount}
                  {stats.deltaPercent !== null
                    ? ` (${stats.deltaPercent >= 0 ? `+${stats.deltaPercent}%` : `${stats.deltaPercent}%`})`
                    : ''}{' '}
                  {isAr ? 'مقارنة بالأمس' : 'vs yesterday'}
                </span>
              </div>
            </div>
            <p className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400">
              {isAr ? 'عدد الأعضاء الفريدين الذين دخلوا اليوم' : 'Unique members checked in today'}
            </p>
          </div>

          {/* PREVIOUS DAY */}
          <div
            data-testid="kpi-attendance-prev"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {isAr ? 'اليوم السابق' : 'PREVIOUS DAY'}
                </span>
                <span className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                  <History className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-3 text-3xl font-extrabold font-mono text-slate-950 dark:text-white tabular-nums">
                {stats.previousDayUniqueCount.toLocaleString()}
              </div>
            </div>
            <p className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {isAr
                ? `دخول الأمس الفريد · فرق اليوم ${stats.deltaCount >= 0 ? `+${stats.deltaCount}` : stats.deltaCount}`
                : `Yesterday's unique check-ins · today is ${stats.deltaCount >= 0 ? `+${stats.deltaCount}` : stats.deltaCount}`}
            </p>
          </div>

          {/* TOTAL GATE SCANS */}
          <div
            data-testid="kpi-attendance-total-scans"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {isAr ? 'إجمالي مسحات البوابة' : 'TOTAL GATE SCANS'}
                </span>
                <span className="h-8 w-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <ScanLine className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-2.5 flex-wrap">
                <span className="text-3xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {stats.todayTotalScansCount.toLocaleString()}
                </span>
                <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {passRatePct}% {isAr ? 'مقبولة' : 'granted'}
                </span>
              </div>
            </div>
            <div className="mt-4 space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${passRatePct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  {isAr
                    ? 'إجمالي حركات الدخول اليوم'
                    : 'Total granted entries today'}
                </span>
                <span className="font-mono font-medium">
                  {stats.repeatScansToday > 0
                    ? isAr
                      ? `+${stats.repeatScansToday} مكررة`
                      : `+${stats.repeatScansToday} repeat`
                    : isAr
                      ? 'دون تكرار'
                      : '0 repeats'}
                </span>
              </div>
            </div>
          </div>

          {/* DENIED ATTEMPTS */}
          <div
            data-testid="kpi-attendance-denied"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {isAr ? 'محاولات الدخول المرفوضة' : 'DENIED ATTEMPTS'}
                </span>
                <span
                  className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                    stats.todayDeniedCount > 0
                      ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-2.5 flex-wrap">
                <span
                  className={`text-3xl font-extrabold font-mono tabular-nums ${
                    stats.todayDeniedCount > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-950 dark:text-white'
                  }`}
                >
                  {stats.todayDeniedCount.toLocaleString()}
                </span>
                <span
                  className={`text-xs font-mono font-semibold ${
                    stats.todayDeniedCount > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {stats.todayDeniedCount > 0
                    ? isAr
                      ? 'تنبيه بوابة اليوم'
                      : 'Blocked today'
                    : isAr
                      ? 'البوابة سليمة'
                      : 'All clear'}
                </span>
              </div>
            </div>
            <p className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {stats.todayDeniedCount > 0
                ? stats.latestDenialReasonToday
                  ? isAr
                    ? `آخر سبب: ${stats.latestDenialReasonToday}`
                    : `Latest: ${stats.latestDenialReasonToday}`
                  : isAr
                    ? 'محاولات دخول غير مصرح بها اليوم'
                    : 'Blocked gate attempts recorded today'
                : isAr
                  ? 'لا توجد محاولات دخول مرفوضة اليوم'
                  : 'No blocked gate entries today'}
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Latest Access — 4 Large Prominent Photo Cards */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {isAr ? 'أحدث عمليات الدخول' : 'Latest Access'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr ? 'أحدث ٤ أعضاء فريدين' : 'Most recent 4 unique members'}
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {isAr ? `آخر تحديث ${attendanceLastSyncAt}` : `Last sync ${attendanceLastSyncAt}`}
          </span>
        </div>

        {latestFourCards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11161F] py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            {isAr
              ? 'لا توجد عمليات دخول مسجلة بعد.'
              : 'No gate access events recorded yet.'}
          </div>
        ) : (
          <div
            data-testid="latest-access-cards"
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
          >
            {latestFourCards.map((ev) => {
              const isDenied = ev.accessResult === 'denied';
              const displayName = isAr ? ev.memberNameAr : ev.memberNameEn;
              return (
                <article
                  key={ev.id}
                  data-testid="latest-access-card"
                  className={`rounded-xl border bg-white dark:bg-[#11161F] overflow-hidden flex flex-col border-t-2 ${
                    isDenied
                      ? 'border-rose-200 dark:border-rose-900/60 border-t-rose-500'
                      : 'border-slate-200 dark:border-slate-800 border-t-emerald-500'
                  }`}
                >
                  {/* Large Prominent Photo Frame */}
                  <div className="relative aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <MemberPhotoFrame photoUrl={ev.photoUrl} alt={displayName} size="card" />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent"
                    />

                    {/* Crisp Hairline Access Result Tag */}
                    <div className="absolute bottom-2.5 start-2.5">
                      {isDenied ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10.5px] font-mono font-bold uppercase tracking-wide bg-rose-600/95 text-white border border-rose-400/40">
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                          {isAr ? 'الدخول مرفوض' : 'ACCESS DENIED'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10.5px] font-mono font-bold uppercase tracking-wide bg-[#162934]/95 text-white border border-white/20">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          {isAr ? 'تم تسجيل الدخول' : 'ACCESS RECORDED'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Member Identity & Timestamp Footer */}
                  <div className="p-4 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug line-clamp-1">
                        {displayName}
                      </h3>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {isAr ? `رقم العضو ${ev.memberCode}` : `ID ${ev.memberCode}`}
                      </p>
                      {isDenied && ev.denialReason && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1 line-clamp-1">
                          {ev.denialReason}
                        </p>
                      )}
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px]">
                      <span
                        className={`font-mono font-bold uppercase tracking-wider ${
                          isDenied
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {isDenied
                          ? isAr
                            ? 'مرفوض'
                            : 'DENIED'
                          : isAr
                            ? 'دخول'
                            : 'ACCESS'}
                      </span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                        {ev.accessTime}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Find Member Search */}
      <section className="rounded-xl bg-white dark:bg-[#11161F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {isAr ? 'البحث عن عضو' : 'Find Member'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? 'ابحث بالاسم أو رقم العضو أو رقم الهاتف'
                : 'Search by name, member ID or phone number'}
            </p>
          </div>
          {searchQuery.trim() && (
            <span className="text-xs font-mono text-[#00AEEF] tabular-nums">
              {isAr
                ? `${historyRows.length} نتيجة مطابقة`
                : `${historyRows.length} match${historyRows.length === 1 ? '' : 'es'}`}
            </span>
          )}
        </div>

        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label={
              isAr ? 'البحث عن عضو بالاسم أو الرقم أو الهاتف' : 'Find Member by name, ID or phone'
            }
            placeholder={
              isAr
                ? 'أدخل الاسم أو رقم العضو أو رقم الهاتف...'
                : 'Enter name, member ID or phone...'
            }
            className="w-full ps-10 pe-10 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#090D14] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00AEEF]/30 focus:border-[#00AEEF]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={isAr ? 'مسح البحث' : 'Clear search'}
              className="absolute end-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </section>

      {/* Section 4: Attendance History — Latest 50 Transactions (Strictly Read-Only) */}
      <section className="rounded-xl bg-white dark:bg-[#11161F] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {isAr ? 'سجل الحضور' : 'Attendance History'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr ? 'أحدث ٥٠ حركة دخول' : 'Latest 50 transactions'}
            </p>
          </div>
          <span className="text-xs font-mono font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {isAr
              ? `عرض ${historyRows.length} سجل`
              : `Showing ${historyRows.length} transaction${historyRows.length === 1 ? '' : 's'}`}
          </span>
        </div>

        {/* Desktop Table View (testids strictly on desktop table rows) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0E1116] text-[11px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5 text-start">{isAr ? 'العضو' : 'MEMBER'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'الرقم' : 'ID'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'الهاتف' : 'PHONE'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'تاريخ الدخول' : 'ACCESS DATE'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'وقت الدخول' : 'ACCESS TIME'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'الانتهاء' : 'EXPIRY'}</th>
                <th className="py-3 px-5 text-end">{isAr ? 'الحالة' : 'STATUS'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
              {historyRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 px-5 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    {searchQuery.trim()
                      ? isAr
                        ? 'لا توجد سجلات مطابقة للبحث.'
                        : 'No attendance transactions match your search.'
                      : isAr
                        ? 'لا توجد حركات حضور مسجلة.'
                        : 'No attendance transactions recorded.'}
                  </td>
                </tr>
              ) : (
                historyRows.map((ev) => {
                  const displayName = isAr ? ev.memberNameAr : ev.memberNameEn;
                  return (
                    <tr
                      key={ev.id}
                      data-testid="attendance-history-row"
                      className={`hover:bg-slate-50/80 dark:hover:bg-[#161D29]/60 transition-colors ${
                        ev.accessResult === 'denied'
                          ? 'bg-rose-50/40 dark:bg-rose-950/15'
                          : ''
                      }`}
                    >
                      <td className="py-3 px-5">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <MemberPhotoFrame
                            photoUrl={ev.photoUrl}
                            alt={displayName}
                            size="thumb"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {displayName}
                            </div>
                            {ev.accessResult === 'denied' && ev.denialReason && (
                              <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                                {ev.denialReason}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                        {ev.memberCode}
                      </td>
                      <td
                        className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums"
                        dir="ltr"
                      >
                        {ev.phone}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {formatDisplayDate(ev.date, isAr)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                        {ev.accessTime}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {formatDisplayDate(ev.expiryDate, isAr)}
                      </td>
                      <td className="py-3 px-5 text-end whitespace-nowrap">
                        {renderStatusTag(ev)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Responsive Card View (< md) */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
          {historyRows.length === 0 ? (
            <div className="py-8 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
              {searchQuery.trim()
                ? isAr
                  ? 'لا توجد سجلات مطابقة للبحث.'
                  : 'No attendance transactions match your search.'
                : isAr
                  ? 'لا توجد حركات حضور مسجلة.'
                  : 'No attendance transactions recorded.'}
            </div>
          ) : (
            historyRows.map((ev) => {
              const displayName = isAr ? ev.memberNameAr : ev.memberNameEn;
              return (
                <div
                  key={ev.id}
                  className={`p-4 space-y-2.5 ${
                    ev.accessResult === 'denied' ? 'bg-rose-50/40 dark:bg-rose-950/15' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MemberPhotoFrame photoUrl={ev.photoUrl} alt={displayName} size="thumb" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {displayName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          #{ev.memberCode} · <span dir="ltr">{ev.phone}</span>
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">{renderStatusTag(ev)}</div>
                  </div>
                  {ev.accessResult === 'denied' && ev.denialReason && (
                    <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                      {ev.denialReason}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/70">
                    <span>
                      {formatDisplayDate(ev.date, isAr)} · {ev.accessTime}
                    </span>
                    <span>
                      {isAr ? 'الانتهاء:' : 'Exp:'} {formatDisplayDate(ev.expiryDate, isAr)}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
