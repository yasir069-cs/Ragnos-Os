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
        <h2 className="text-lg font-bold text-desk-ink">
          {isAr ? 'الوصول مقصور على المدير العام والمالك' : 'Restricted to Admin & Owner'}
        </h2>
        <p className="text-sm text-desk-secondary mt-1">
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
    <div className="space-y-6" data-testid="activity-logs-module">
      {/* Header */}
      <div className="desk-module-header">
        <div>
          <h1 className="desk-heading flex items-center gap-3">
            <ClipboardList className="size-5 text-desk-muted" />
            {isAr ? 'سجل نشاط الموظفين' : 'Staff activity logs'}
          </h1>
          <p className="desk-caption flex items-center gap-2">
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
          className="desk-control text-sm disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          {isAr ? 'تحديث السجل' : 'Refresh Logs'}
        </button>
      </div>

      {/* Filters Card */}
      <div className="desk-panel space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-desk-secondary">
            <Filter className="w-3.5 h-3.5" />
            {isAr ? 'تصفية السجل' : 'Audit filters'}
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
                  : 'border-desk-line text-desk-secondary hover:bg-desk-raised'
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
              className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-desk-line text-desk-secondary hover:bg-desk-raised"
            >
              {isAr ? 'آخر ٧ أيام' : 'Last 7 Days'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFromDate(shiftIsoDate(todayIso, -29));
                setToDate(todayIso);
              }}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-desk-line text-desk-secondary hover:bg-desk-raised"
            >
              {isAr ? 'آخر ٣٠ يوم' : 'Last 30 Days'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-desk-line text-desk-secondary hover:bg-desk-raised"
            >
              {isAr ? 'كل التواريخ' : 'All Dates'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          <label className="block text-xs">
            <span className="text-desk-muted font-medium">
              {isAr ? 'من تاريخ' : 'From Date'}
            </span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="desk-field mt-1 w-full text-desk-ink"
            />
          </label>

          <label className="block text-xs">
            <span className="text-desk-muted font-medium">
              {isAr ? 'إلى تاريخ' : 'To Date'}
            </span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="desk-field mt-1 w-full text-desk-ink"
            />
          </label>

          <label className="block text-xs">
            <span className="text-desk-muted font-medium">
              {isAr ? 'الموظف' : 'Employee'}
            </span>
            <input
              type="text"
              value={employee}
              onChange={(e) => setEmployee(e.target.value)}
              placeholder={isAr ? 'الاسم أو البريد...' : 'Name or email...'}
              className="desk-field mt-1 w-full text-desk-ink"
            />
          </label>

          <label className="block text-xs">
            <span className="text-desk-muted font-medium">
              {isAr ? 'الصلاحية' : 'Role'}
            </span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole | 'ALL')}
              className="desk-field mt-1 w-full text-desk-ink"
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
            <span className="text-desk-muted font-medium">
              {isAr ? 'القسم' : 'Module'}
            </span>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="desk-field mt-1 w-full text-desk-ink capitalize"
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
            <span className="text-desk-muted font-medium">
              {isAr ? 'الإجراء / الهدف' : 'Action / Target'}
            </span>
            <input
              type="text"
              value={actionQuery}
              onChange={(e) => setActionQuery(e.target.value)}
              placeholder={isAr ? 'بحث بالإجراء...' : 'Filter action...'}
              className="desk-field mt-1 w-full text-desk-ink"
            />
          </label>

          <label className="block text-xs">
            <span className="text-desk-muted font-medium">
              {isAr ? 'النتيجة' : 'Result'}
            </span>
            <select
              value={resultFilter}
              onChange={(e) =>
                setResultFilter(e.target.value as 'ALL' | 'success' | 'denied' | 'failed')
              }
              className="desk-field mt-1 w-full text-desk-ink"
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
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-desk-line shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-desk-line flex items-center justify-between">
          <span className="text-sm font-medium text-desk-muted">
            {isAr ? 'سجلات التدقيق' : 'Audit Entries'} ({filteredLogs.length})
          </span>
          <span className="text-[11px] text-desk-muted">
            {isAr ? 'للقراءة فقط · لا يمكن الحذف أو التعديل' : 'Read-only · Append-only'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="desk-table">
            <thead>
              <tr className="desk-table-head">
                <th scope="col" className="py-3 px-4 text-start">{isAr ? 'التاريخ والوقت' : 'Timestamp'}</th>
                <th scope="col" className="py-3 px-4 text-start">{isAr ? 'الموظف' : 'Staff & Role'}</th>
                <th scope="col" className="py-3 px-4 text-start">{isAr ? 'القسم / الإجراء' : 'Module & Action'}</th>
                <th scope="col" className="py-3 px-4 text-start">{isAr ? 'الهدف' : 'Target'}</th>
                <th scope="col" className="py-3 px-4 text-start">{isAr ? 'النتيجة' : 'Result'}</th>
                <th scope="col" className="py-3 px-4 text-start">{isAr ? 'التفاصيل والتغييرات' : 'Details / Diff'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-desk-muted">
                    {isAr
                      ? 'لا توجد سجلات نشاط ضمن الفلتر المحدد.'
                      : 'No staff activity logs match the selected filters.'}
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-desk-raised align-top"
                  >
                    <td className="py-3 px-4 font-mono whitespace-nowrap text-desk-secondary">
                      <div className="font-semibold text-desk-ink">
                        {log.kuwaitDate}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {log.timestamp.slice(11, 19)}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-bold text-desk-ink">
                        {isAr ? log.actorNameAr : log.actorNameEn}
                      </div>
                      <div className="text-[11px] text-desk-muted">
                        {log.actorUsername} ·{' '}
                        <span className="font-semibold uppercase">
                          {isAr
                            ? ROLE_LABELS[log.actorRole]?.ar ?? log.actorRole
                            : ROLE_LABELS[log.actorRole]?.en ?? log.actorRole}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-block px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase text-desk-secondary">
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
                        <div className="mt-1 text-[11px] text-desk-muted space-y-0.5">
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
