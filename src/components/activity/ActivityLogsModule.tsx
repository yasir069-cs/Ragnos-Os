import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Filter,
  Lock,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useRagnosStore } from '../../stores/useRagnosStore';
import { getKuwaitTodayIso, shiftIsoDate } from '../../lib/gymCalculations';
import { canAccessActivityLogs, filterStaffActivityLogs } from '../../lib/modules4to10';
import type { UserRole } from '../../types/ragnos';

const ROLE_LABELS: Record<UserRole, { en: string; ar: string }> = {
  master_key: { en: 'Owner', ar: 'المالك' },
  admin: { en: 'Admin', ar: 'المدير العام' },
  manager: { en: 'Manager', ar: 'المدير' },
  reception: { en: 'Reception', ar: 'الاستقبال' },
  trainer: { en: 'Trainer', ar: 'مدرب' },
};

export const ActivityLogsModule: React.FC = () => {
  const language = useRagnosStore((s) => s.language);
  const isAr = language === 'ar';
  const auth = useRagnosStore((s) => s.auth);
  const activityLogs = useRagnosStore((s) => s.activityLogs);
  const loadActivityLogs = useRagnosStore((s) => s.loadActivityLogs);

  const todayIso = useMemo(() => getKuwaitTodayIso(), []);
  const [fromDate, setFromDate] = useState(todayIso);
  const [toDate, setToDate] = useState(todayIso);
  const [employee, setEmployee] = useState('');
  const [role, setRole] = useState<UserRole | 'ALL'>('ALL');
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');
  const [actionQuery, setActionQuery] = useState('');
  const [resultFilter, setResultFilter] = useState<'ALL' | 'success' | 'denied' | 'failed'>('ALL');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const allowed = canAccessActivityLogs(auth.role);

  useEffect(() => {
    if (!allowed) return;
    void loadActivityLogs({ fromDate, toDate });
  }, [allowed, fromDate, toDate, loadActivityLogs]);

  const uniqueModules = useMemo(() => {
    const set = new Set<string>(['members', 'lockers', 'visitors', 'billing', 'inventory', 'settings', 'attendance', 'auth']);
    for (const row of activityLogs) set.add(row.module);
    return Array.from(set).sort();
  }, [activityLogs]);

  const filteredLogs = useMemo(
    () =>
      filterStaffActivityLogs(activityLogs, {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        employee: employee || undefined,
        role,
        module: moduleFilter,
        action: actionQuery || undefined,
        result: resultFilter,
      }),
    [activityLogs, fromDate, toDate, employee, role, moduleFilter, actionQuery, resultFilter]
  );

  if (!allowed) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-8 text-center max-w-xl mx-auto mt-10">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {isAr ? 'الوصول مقصور على المدير العام والمالك' : 'Restricted to Admin & Owner'}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
          {isAr
            ? 'سجلات نشاط الموظفين غير متاحة لصلاحية حسابك.'
            : 'Staff Activity Logs are available exclusively to Admin and Owner accounts.'}
        </p>
      </div>
    );
  }

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await loadActivityLogs({
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        employee: employee || undefined,
        role,
        module: moduleFilter,
        action: actionQuery || undefined,
        result: resultFilter,
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="activity-logs-module">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <ClipboardList className="w-6 h-6 text-teal-600 dark:text-teal-400" />
            {isAr ? 'سجل نشاط الموظفين' : 'Staff Activity Logs'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-slate-400" />
            {isAr
              ? 'سجل تدقيق غير قابل للتعديل أو الحذف — مقتصر على المدير العام والمالك (توقيت الكويت)'
              : 'Immutable audit trail — Admin & Owner only (Kuwait time, sensitive credentials & Civil IDs masked)'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          {isAr ? 'تحديث السجل' : 'Refresh Logs'}
        </button>
      </div>

      {/* Filters Card */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            <Filter className="w-3.5 h-3.5" />
            {isAr ? 'تصفية السجل' : 'Audit Filters'}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setFromDate(todayIso);
                setToDate(todayIso);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                fromDate === todayIso && toDate === todayIso
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isAr ? 'اليوم (الكويت)' : 'Today (Kuwait)'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFromDate(shiftIsoDate(todayIso, -6));
                setToDate(todayIso);
              }}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isAr ? 'آخر ٧ أيام' : 'Last 7 Days'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFromDate(shiftIsoDate(todayIso, -29));
                setToDate(todayIso);
              }}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isAr ? 'آخر ٣٠ يوم' : 'Last 30 Days'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isAr ? 'كل التواريخ' : 'All Dates'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          <label className="block text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {isAr ? 'من تاريخ' : 'From Date'}
            </span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
            />
          </label>

          <label className="block text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {isAr ? 'إلى تاريخ' : 'To Date'}
            </span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
            />
          </label>

          <label className="block text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {isAr ? 'الموظف' : 'Employee'}
            </span>
            <input
              type="text"
              value={employee}
              onChange={(e) => setEmployee(e.target.value)}
              placeholder={isAr ? 'الاسم أو البريد...' : 'Name or email...'}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
            />
          </label>

          <label className="block text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {isAr ? 'الصلاحية' : 'Role'}
            </span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole | 'ALL')}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
            >
              <option value="ALL">{isAr ? 'كل الصلاحيات' : 'All Roles'}</option>
              {(['master_key', 'admin', 'manager', 'reception', 'trainer'] as UserRole[]).map(
                (r) => (
                  <option key={r} value={r}>
                    {isAr ? ROLE_LABELS[r].ar : ROLE_LABELS[r].en}
                  </option>
                )
              )}
            </select>
          </label>

          <label className="block text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {isAr ? 'القسم' : 'Module'}
            </span>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white capitalize"
            >
              <option value="ALL">{isAr ? 'كل الأقسام' : 'All Modules'}</option>
              {uniqueModules.map((mod) => (
                <option key={mod} value={mod}>
                  {mod}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {isAr ? 'الإجراء / الهدف' : 'Action / Target'}
            </span>
            <input
              type="text"
              value={actionQuery}
              onChange={(e) => setActionQuery(e.target.value)}
              placeholder={isAr ? 'بحث بالإجراء...' : 'Filter action...'}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
            />
          </label>

          <label className="block text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {isAr ? 'النتيجة' : 'Result'}
            </span>
            <select
              value={resultFilter}
              onChange={(e) =>
                setResultFilter(e.target.value as 'ALL' | 'success' | 'denied' | 'failed')
              }
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
            >
              <option value="ALL">{isAr ? 'الكل' : 'All Results'}</option>
              <option value="success">{isAr ? 'ناجح' : 'Success'}</option>
              <option value="denied">{isAr ? 'مرفوض (صلاحية)' : 'Denied'}</option>
              <option value="failed">{isAr ? 'فشل' : 'Failed'}</option>
            </select>
          </label>
        </div>
      </div>

      {/* Immutable Audit Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {isAr ? 'سجلات التدقيق' : 'Audit Entries'} ({filteredLogs.length})
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isAr ? 'للقراءة فقط · لا يمكن الحذف أو التعديل' : 'Read-only · Append-only'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 text-start">{isAr ? 'التاريخ والوقت' : 'Timestamp'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'الموظف' : 'Staff & Role'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'القسم / الإجراء' : 'Module & Action'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'الهدف' : 'Target'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'النتيجة' : 'Result'}</th>
                <th className="py-3 px-4 text-start">{isAr ? 'التفاصيل والتغييرات' : 'Details / Diff'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'لا توجد سجلات نشاط ضمن الفلتر المحدد.'
                      : 'No staff activity logs match the selected filters.'}
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top"
                  >
                    <td className="py-3 px-4 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {log.kuwaitDate}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {log.timestamp.slice(11, 19)}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {isAr ? log.actorNameAr : log.actorNameEn}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {log.actorUsername} ·{' '}
                        <span className="font-semibold uppercase">
                          {isAr
                            ? ROLE_LABELS[log.actorRole]?.ar ?? log.actorRole
                            : ROLE_LABELS[log.actorRole]?.en ?? log.actorRole}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-block px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                        {log.module}
                      </span>
                      <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 mt-1">
                        {log.action}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        {log.targetLabel || '—'}
                      </div>
                      <div className="text-[11px] text-slate-500 uppercase">{log.targetType}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {log.result === 'success' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold uppercase text-[10px]">
                          <CheckCircle2 className="w-3 h-3" />
                          {isAr ? 'ناجح' : 'Success'}
                        </span>
                      ) : log.result === 'denied' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold uppercase text-[10px]">
                          <ShieldAlert className="w-3 h-3" />
                          {isAr ? 'مرفوض' : 'Denied'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 font-bold uppercase text-[10px]">
                          <XCircle className="w-3 h-3" />
                          {isAr ? 'فشل' : 'Failed'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <div className="text-slate-700 dark:text-slate-200">{log.details}</div>
                      {(log.beforeSummary || log.afterSummary) && (
                        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                          {log.beforeSummary && (
                            <div>
                              <span className="font-semibold">{isAr ? 'قبل:' : 'Before:'}</span>{' '}
                              {log.beforeSummary}
                            </div>
                          )}
                          {log.afterSummary && (
                            <div>
                              <span className="font-semibold">{isAr ? 'بعد:' : 'After:'}</span>{' '}
                              {log.afterSummary}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
