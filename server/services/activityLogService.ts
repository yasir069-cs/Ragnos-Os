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
    actorNameEn: sanitizeActivityLogText(input.staffName, 128) ?? '',
    actorNameAr: sanitizeActivityLogText(input.staffNameAr || input.staffName, 128) ?? '',
    actorRole: input.staffRole,
    module: sanitizeActivityLogText(input.module, 60) ?? 'system',
    action: sanitizeActivityLogText(input.action, 64) ?? 'ACTION',
    targetType: sanitizeActivityLogText(input.targetType || 'system', 60) ?? 'system',
    targetId: sanitizeActivityLogText(input.targetId || 'system', 64) ?? 'system',
    targetLabel: sanitizeActivityLogText(input.targetLabel || input.targetId || 'System', 200) ?? 'System',
    result: input.result ?? 'success',
    details: sanitizeActivityLogText(input.summary, 512),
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
             id, event_timestamp, kuwait_date, actor_user_id, actor_username, actor_name_en, actor_name_ar,
             actor_role, module_name, action_name, target_type, target_id, target_label,
             result_status, details, before_summary, after_summary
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
    } catch (error) {
      console.error('[GymOS] Staff activity persistence failed.', { oracleCode: (error as { code?: string }).code });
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
  const normalizedRole =
    filters.role && filters.role.toLowerCase() !== 'all'
      ? (filters.role as UserRole)
      : 'ALL';
  const normalizedResult =
    filters.result && filters.result.toLowerCase() !== 'all'
      ? (filters.result as ActivityLogResult)
      : 'ALL';

  const filter = {
    fromDate: filters.fromDate,
    toDate: filters.toDate,
    employee: filters.employee,
    role: normalizedRole,
    module: filters.module && filters.module.toLowerCase() !== 'all' ? filters.module : 'ALL',
    action: filters.action,
    result: normalizedResult,
  } as const;

  if (!isOracleConnected()) return filterStaffActivityLogs(fallbackActivityLogs, filter);
  return withConnection(async (conn) => {
    const rows = (await conn.execute<Record<string, unknown>>(
      `SELECT * FROM staff_activity_logs
        WHERE (:fromDate IS NULL OR kuwait_date >= :fromDate)
          AND (:toDate IS NULL OR kuwait_date <= :toDate)
          AND (:role IS NULL OR actor_role = :role)
          AND (:moduleName IS NULL OR module_name = :moduleName)
          AND (:result IS NULL OR result_status = :result)
          AND (:employee IS NULL OR INSTR(LOWER(actor_name_en), :employee) > 0
            OR INSTR(LOWER(actor_name_ar), :employee) > 0 OR INSTR(LOWER(actor_username), :employee) > 0
            OR LOWER(actor_user_id) = :employee)
          AND (:action IS NULL OR INSTR(LOWER(action_name), :action) > 0
            OR INSTR(LOWER(target_label), :action) > 0 OR INSTR(LOWER(details), :action) > 0)
        ORDER BY event_timestamp DESC, id DESC FETCH FIRST 1000 ROWS ONLY`,
      {
        fromDate: filter.fromDate || null, toDate: filter.toDate || null,
        role: filter.role === 'ALL' ? null : filter.role, moduleName: filter.module === 'ALL' ? null : filter.module,
        result: filter.result === 'ALL' ? null : filter.result,
        employee: filter.employee?.trim().toLowerCase() || null, action: filter.action?.trim().toLowerCase() || null,
      },
    )).rows ?? [];
    return rows.map((row): StaffActivityLog => ({
      id: String(row.ID), timestamp: String(row.EVENT_TIMESTAMP), kuwaitDate: String(row.KUWAIT_DATE),
      actorUserId: String(row.ACTOR_USER_ID), actorUsername: String(row.ACTOR_USERNAME),
      actorNameEn: String(row.ACTOR_NAME_EN), actorNameAr: String(row.ACTOR_NAME_AR),
      actorRole: row.ACTOR_ROLE as UserRole, module: String(row.MODULE_NAME),
      action: String(row.ACTION_NAME), targetType: String(row.TARGET_TYPE),
      targetId: String(row.TARGET_ID), targetLabel: String(row.TARGET_LABEL), result: row.RESULT_STATUS as ActivityLogResult,
      details: row.DETAILS == null ? undefined : String(row.DETAILS),
      beforeSummary: row.BEFORE_SUMMARY == null ? undefined : String(row.BEFORE_SUMMARY),
      afterSummary: row.AFTER_SUMMARY == null ? undefined : String(row.AFTER_SUMMARY),
    }));
  });
}
