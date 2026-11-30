import { getKuwaitDateTime, getKuwaitTodayIso } from '../../src/lib/gymCalculations.ts';
import { filterStaffActivityLogs, sanitizeActivityLogText } from '../../src/lib/modules4to10.ts';
import type { ActivityLogResult, StaffActivityLog, UserRole } from '../../src/types/ragnos.ts';
import { isOracleConnected, withConnection } from '../db/oracle.ts';

function buildInitialServerLogs(): StaffActivityLog[] {
  const today = getKuwaitTodayIso();
  return [
    {
      id: 'act-srv-1',
      timestamp: `${today}T08:15:10+03:00`,
      kuwaitDate: today,
      actorUserId: 'usr-2',
      actorUsername: 'reception@ragnos.kw',
      actorNameEn: 'Jasem Al-Kandari',
      actorNameAr: 'جاسم الكندري',
      actorRole: 'reception',
      module: 'lockers',
      action: 'LOCKER_ASSIGNED',
      targetType: 'locker',
      targetId: 'loc-1',
      targetLabel: 'Locker M-001 -> Fahad Al-Mutairi (1001)',
      result: 'success',
      details: 'Assigned Locker M-001 (3 Months Plan) and issued linked receipt #10011',
      beforeSummary: 'Status: available',
      afterSummary: 'Status: occupied (2026-11-01 to 2027-01-31)',
    },
    {
      id: 'act-srv-2',
      timestamp: `${today}T09:42:05+03:00`,
      kuwaitDate: today,
      actorUserId: 'usr-2',
      actorUsername: 'reception@ragnos.kw',
      actorNameEn: 'Jasem Al-Kandari',
      actorNameAr: 'جاسم الكندري',
      actorRole: 'reception',
      module: 'visitors',
      action: 'VISITOR_REGISTERED',
      targetType: 'visitor',
      targetId: 'vis-1',
      targetLabel: 'Visitor #3001 — Talal Al-Enezi',
      result: 'success',
      details: 'Registered 14-day visitor pass (KNET KD 25.000)',
    },
    {
      id: 'act-srv-3',
      timestamp: `${today}T10:12:40+03:00`,
      kuwaitDate: today,
      actorUserId: 'usr-manager',
      actorUsername: 'manager@ragnos.kw',
      actorNameEn: 'Hamad Al-Subaie',
      actorNameAr: 'حمد السبيعي',
      actorRole: 'manager',
      module: 'inventory',
      action: 'INVENTORY_ADJUSTED',
      targetType: 'inventory',
      targetId: 'inv-1',
      targetLabel: 'Gold Standard Whey 5lb (SKU 1001)',
      result: 'success',
      details: 'Restocked +10 units (Weekly warehouse delivery)',
      beforeSummary: 'Qty: 8',
      afterSummary: 'Qty: 18',
    },
    {
      id: 'act-srv-4',
      timestamp: `${today}T11:05:18+03:00`,
      kuwaitDate: today,
      actorUserId: 'usr-3',
      actorUsername: 'trainer@ragnos.kw',
      actorNameEn: 'Bader Al-Ajmi',
      actorNameAr: 'بدر العجمي',
      actorRole: 'trainer',
      module: 'personal_training',
      action: 'PT_SESSION_LOGGED',
      targetType: 'pt_assignment',
      targetId: 'pt-1',
      targetLabel: 'Strength Hypertrophy — Fahad Al-Mutairi',
      result: 'success',
      details: 'Completed session 6 of 12',
    },
    {
      id: 'act-srv-5',
      timestamp: `${today}T11:30:00+03:00`,
      kuwaitDate: today,
      actorUserId: 'usr-1',
      actorUsername: 'admin@ragnos.kw',
      actorNameEn: 'Khalid Al-Mutawa',
      actorNameAr: 'خالد المطوع',
      actorRole: 'admin',
      module: 'members',
      action: 'GATE_ACCESS_SYNC_REQUESTED',
      targetType: 'member',
      targetId: 'mem-1',
      targetLabel: 'Fahad Al-Mutairi (ID 1001)',
      result: 'success',
      details: 'Queued ZKBio CVSecurity gate validity sync (2026-10-01 to 2027-01-31)',
    },
  ];
}

const fallbackActivityLogs: StaffActivityLog[] = buildInitialServerLogs();

export interface RecordStaffActivityInput {
  staffUserId: string;
  staffUsername?: string;
  staffName: string;
  staffNameAr?: string;
  staffRole: UserRole;
  module: string;
  action: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  result?: ActivityLogResult;
  summary: string;
  beforeSummary?: string;
  afterSummary?: string;
}

/**
 * Immutable append-only staff activity logger.
 * Strips secrets/passwords/tokens/biometrics and masks full 12-digit Civil IDs.
 * Never exposes edit or delete operations.
 */
export async function recordStaffActivity(
  input: RecordStaffActivityInput
): Promise<StaffActivityLog> {
  const kw = getKuwaitDateTime();
  const entry: StaffActivityLog = {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: kw.isoTimestamp,
    kuwaitDate: kw.date,
    actorUserId: input.staffUserId,
    actorUsername: sanitizeActivityLogText(input.staffUsername || input.staffUserId, 120) ?? '',
    actorNameEn: sanitizeActivityLogText(input.staffName, 160) ?? '',
    actorNameAr: sanitizeActivityLogText(input.staffNameAr || input.staffName, 160) ?? '',
    actorRole: input.staffRole,
    module: sanitizeActivityLogText(input.module, 60) ?? 'system',
    action: sanitizeActivityLogText(input.action, 80) ?? 'ACTION',
    targetType: sanitizeActivityLogText(input.targetType || 'system', 60) ?? 'system',
    targetId: sanitizeActivityLogText(input.targetId || '', 80) ?? '',
    targetLabel: sanitizeActivityLogText(input.targetLabel || '', 200) ?? '',
    result: input.result ?? 'success',
    details: sanitizeActivityLogText(input.summary, 600),
    beforeSummary: input.beforeSummary
      ? sanitizeActivityLogText(input.beforeSummary, 300)
      : undefined,
    afterSummary: input.afterSummary
      ? sanitizeActivityLogText(input.afterSummary, 300)
      : undefined,
  };

  fallbackActivityLogs.unshift(entry);
  if (fallbackActivityLogs.length > 2000) {
    fallbackActivityLogs.length = 2000;
  }

  if (isOracleConnected()) {
    try {
      await withConnection(async (conn) => {
        await conn.execute(
          `INSERT INTO staff_activity_logs (
             id, logged_at, kuwait_date, actor_user_id, actor_username, actor_name_en, actor_name_ar,
             actor_role, module_name, action_code, target_type, target_id, target_label,
             result_status, details_text, before_summary, after_summary
           ) VALUES (
             :id, :loggedAt, :kuwaitDate, :actorUserId, :actorUsername, :actorNameEn, :actorNameAr,
             :actorRole, :moduleName, :actionCode, :targetType, :targetId, :targetLabel,
             :resultStatus, :detailsText, :beforeSummary, :afterSummary
           )`,
          {
            id: entry.id,
            loggedAt: entry.timestamp,
            kuwaitDate: entry.kuwaitDate,
            actorUserId: entry.actorUserId,
            actorUsername: entry.actorUsername,
            actorNameEn: entry.actorNameEn,
            actorNameAr: entry.actorNameAr,
            actorRole: entry.actorRole,
            moduleName: entry.module,
            actionCode: entry.action,
            targetType: entry.targetType,
            targetId: entry.targetId,
            targetLabel: entry.targetLabel,
            resultStatus: entry.result,
            detailsText: entry.details || null,
            beforeSummary: entry.beforeSummary || null,
            afterSummary: entry.afterSummary || null,
          },
          { autoCommit: true }
        );
      });
    } catch {
      // Best-effort Oracle write; in-memory entry already recorded
    }
  }

  return entry;
}

export async function queryStaffActivityLogs(filters: {
  fromDate?: string;
  toDate?: string;
  employee?: string;
  role?: string;
  module?: string;
  action?: string;
  result?: string;
}): Promise<StaffActivityLog[]> {
  let sourceLogs: StaffActivityLog[] = [...fallbackActivityLogs];

  if (isOracleConnected()) {
    try {
      const dbLogs = await withConnection(async (conn) => {
        const res = await conn.execute<Record<string, unknown>>(
          `SELECT * FROM staff_activity_logs ORDER BY logged_at DESC FETCH FIRST 1000 ROWS ONLY`
        );
        return (res.rows || []).map((r): StaffActivityLog => ({
          id: String(r.ID),
          timestamp: String(r.LOGGED_AT),
          kuwaitDate: String(r.KUWAIT_DATE),
          actorUserId: String(r.ACTOR_USER_ID || ''),
          actorUsername: String(r.ACTOR_USERNAME || ''),
          actorNameEn: String(r.ACTOR_NAME_EN || ''),
          actorNameAr: String(r.ACTOR_NAME_AR || r.ACTOR_NAME_EN || ''),
          actorRole: String(r.ACTOR_ROLE) as UserRole,
          module: String(r.MODULE_NAME),
          action: String(r.ACTION_CODE),
          targetType: String(r.TARGET_TYPE || 'system'),
          targetId: String(r.TARGET_ID || ''),
          targetLabel: String(r.TARGET_LABEL || ''),
          result: String(r.RESULT_STATUS || 'success') as ActivityLogResult,
          details: r.DETAILS_TEXT ? String(r.DETAILS_TEXT) : undefined,
          beforeSummary: r.BEFORE_SUMMARY ? String(r.BEFORE_SUMMARY) : undefined,
          afterSummary: r.AFTER_SUMMARY ? String(r.AFTER_SUMMARY) : undefined,
        }));
      });
      if (dbLogs.length > 0) {
        sourceLogs = dbLogs;
      }
    } catch {
      // Fallback to in-memory logs if table not yet created
    }
  }

  const normalizedRole =
    filters.role && filters.role.toLowerCase() !== 'all'
      ? (filters.role as UserRole)
      : 'ALL';
  const normalizedResult =
    filters.result && filters.result.toLowerCase() !== 'all'
      ? (filters.result as ActivityLogResult)
      : 'ALL';

  return filterStaffActivityLogs(sourceLogs, {
    fromDate: filters.fromDate,
    toDate: filters.toDate,
    employee: filters.employee,
    role: normalizedRole,
    module: filters.module && filters.module.toLowerCase() !== 'all' ? filters.module : 'ALL',
    action: filters.action,
    result: normalizedResult,
  });
}
