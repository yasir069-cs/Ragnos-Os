import type { Connection } from 'oracledb';
import type { MembershipCoverage } from '../../src/lib/membershipLifecycle.ts';
import { changeMembershipFreeze, membershipReceiptPeriod, membershipReceiptPurpose, prepareMembershipTransfer } from '../../src/lib/membershipLifecycle.ts';
import type { MembershipHistoryEntry, MembershipTransfer, Member } from '../../src/types/ragnos.ts';
import { z } from 'zod';
import { academyAgeGroup } from '../../src/lib/trainingEligibility.ts';
import { ApiRouteError, asyncHandler } from '../security/asyncHandler.ts';
import crypto from 'crypto';
import type { Response, Router } from 'express';
import type { Receipt } from '../../src/types/ragnos.ts';
import {
  getKuwaitTodayIso,
  isBookingReceipt,
  previewMembershipUpgrade,
  roundKwd,
  validateManualDiscount,
  validatePaymentBreakdown,
} from '../../src/lib/gymCalculations.ts';
import { getOracleStatus, isOracleConnected, withConnection } from '../db/oracle.ts';
import { registerSseClient } from '../events/gateStream.ts';
import {
  loadLiveRolePermissions,
  recordAuditEvent,
  requireCsrf,
  resolveSessionFromRequest,
  stripUserSecrets,
} from '../security/auth.ts';
import {
  requireAuth,
  requireRoles,
  requireSection,
  sanitizeMemberForRequest,
  sanitizeStaffForRequest,
} from '../security/rbac.ts';
import {
  bulkMembersSchema,
  isSafeAssetOrImageUrl,
  isValidIdParam,
  memberProfileSchema,
  memberSchema,
  memberUpgradePreviewSchema,
  memberUpgradeSchema,
  planSchema,
  receiptSchema,
  rasterMimeType,
  safeJsonParse,
  zktecoDeviceSchema,
  zktecoPushSchema,
  zktecoVerifyGateSchema,
} from '../security/schemas.ts';
import { recordStaffActivity } from '../services/activityLogService.ts';
import { verifyAndProcessGateScan } from '../services/zktecoVerification.ts';
import { canUserUsePaymentMethod } from '../../src/lib/modules4to10.ts';
import { readPaymentMethods } from '../services/paymentMethods.ts';
import { mapLocker, mapLockerHistory } from '../services/lockerAssignments.ts';
import { mapReceiptRow, writeReceipt } from '../services/receipts.ts';
import { aggregateStockItems } from '../services/receiptInventory.ts';
import { enqueueDoorOpenCommand, isIpAllowedForAdms } from './zktecoAdms.ts';
import { isProductionRequest } from '../security/runtimeConfig.ts';

let modules123SchemaReady = false;

async function tryOracleDdl(
  conn: { execute: (sql: string) => Promise<unknown> },
  sql: string
): Promise<void> {
  try {
    await conn.execute(sql);
  } catch (err) {
    const errorNum = (err as { errorNum?: number })?.errorNum;
    if (
      errorNum === 1430 || // column already exists
      errorNum === 955 || // name already used by an existing object
      errorNum === 1408 || // such column list already indexed
      errorNum === 2260 ||
      errorNum === 2261 ||
      errorNum === 2264 ||
      errorNum === 2275
    ) {
      return;
    }
    throw err;
  }
}

export async function ensureModules123OracleSchema(conn: {
  execute: (sql: string) => Promise<unknown>;
}): Promise<void> {
  if (modules123SchemaReady || process.env.NODE_ENV === 'production') return;
  await tryOracleDdl(
    conn,
    `ALTER TABLE membership_plans ADD (duration_unit VARCHAR2(16 CHAR) DEFAULT 'days' NOT NULL)`
  );
  await tryOracleDdl(
    conn,
    `ALTER TABLE membership_plans ADD (duration_months NUMBER(4))`
  );
  await tryOracleDdl(
    conn,
    `ALTER TABLE members ADD (gate_sync_pending NUMBER(1) DEFAULT 0 NOT NULL)`
  );
  await tryOracleDdl(
    conn,
    `ALTER TABLE receipts ADD (purpose VARCHAR2(32 CHAR))`
  );
  await tryOracleDdl(
    conn,
    `ALTER TABLE receipts ADD (linked_entity_id VARCHAR2(64 CHAR))`
  );
  await tryOracleDdl(
    conn,
    `ALTER TABLE receipts ADD (idempotency_key VARCHAR2(120 CHAR))`
  );
  await tryOracleDdl(
    conn,
    `ALTER TABLE receipts ADD (remarks VARCHAR2(500 CHAR))`
  );
  await tryOracleDdl(
    conn,
    `CREATE UNIQUE INDEX idx_receipts_idempotency ON receipts (idempotency_key)`
  );
  await tryOracleDdl(
    conn,
    `CREATE INDEX idx_receipts_purpose ON receipts (purpose)`
  );
  await tryOracleDdl(
    conn,
    `CREATE TABLE membership_history (
      id VARCHAR2(64 CHAR) PRIMARY KEY,
      member_id VARCHAR2(64 CHAR) NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      action VARCHAR2(32 CHAR) NOT NULL CHECK (action IN ('initial_purchase', 'renewal', 'upgrade', 'plan_change')),
      old_plan_id VARCHAR2(64 CHAR),
      old_plan_name_en VARCHAR2(200 CHAR),
      old_plan_name_ar VARCHAR2(200 CHAR),
      new_plan_id VARCHAR2(64 CHAR) NOT NULL,
      new_plan_name_en VARCHAR2(200 CHAR) NOT NULL,
      new_plan_name_ar VARCHAR2(200 CHAR) NOT NULL,
      old_start_date VARCHAR2(10 CHAR),
      old_end_date VARCHAR2(10 CHAR),
      new_start_date VARCHAR2(10 CHAR) NOT NULL,
      new_end_date VARCHAR2(10 CHAR) NOT NULL,
      duration_label_en VARCHAR2(160 CHAR) NOT NULL,
      duration_label_ar VARCHAR2(160 CHAR) NOT NULL,
      bonus_days_included NUMBER(5) DEFAULT 0 NOT NULL,
      gross_kwd NUMBER(10, 3) DEFAULT 0 NOT NULL,
      discount_kwd NUMBER(10, 3) DEFAULT 0 NOT NULL,
      net_kwd NUMBER(10, 3) DEFAULT 0 NOT NULL,
      receipt_id VARCHAR2(64 CHAR) REFERENCES receipts(id) ON DELETE SET NULL,
      receipt_number VARCHAR2(64 CHAR),
      performed_by_name VARCHAR2(120 CHAR) NOT NULL,
      performed_by_role VARCHAR2(32 CHAR) NOT NULL,
      event_timestamp VARCHAR2(40 CHAR) NOT NULL,
      note VARCHAR2(400 CHAR)
    )`
  );
  await tryOracleDdl(
    conn,
    `CREATE INDEX idx_mem_hist_member ON membership_history (member_id, event_timestamp DESC)`
  );
  await tryOracleDdl(
    conn,
    `ALTER TABLE receipts ADD (inventory_posted NUMBER(1) DEFAULT 0 NOT NULL CHECK (inventory_posted IN (0, 1)))`
  );
  modules123SchemaReady = true;
}

export function mapPlanRow(p: Record<string, unknown>) {
  return {
    id: String(p.ID),
    nameEn: String(p.NAME_EN),
    nameAr: String(p.NAME_AR),
    durationDays: Number(p.DURATION_DAYS),
    durationUnit: (p.DURATION_UNIT === 'months' ? 'months' : 'days') as 'days' | 'months',
    durationMonths: p.DURATION_MONTHS != null ? Number(p.DURATION_MONTHS) : undefined,
    bonusDays: Number(p.BONUS_DAYS || 0),
    offerCategory: (p.OFFER_CATEGORY || 'standard') as 'standard' | 'special_offer' | 'male_offer',
    badgeEn: p.BADGE_EN ? String(p.BADGE_EN) : undefined,
    badgeAr: p.BADGE_AR ? String(p.BADGE_AR) : undefined,
    priceKwd: Number(p.PRICE_KWD),
    freezeDaysAllowed: Number(p.FREEZE_DAYS_ALLOWED || 0),
    featuresEn: safeJsonParse<string[]>(p.FEATURES_EN_JSON, []),
    featuresAr: safeJsonParse<string[]>(p.FEATURES_AR_JSON, []),
    genderEligibility: (p.GENDER_ELIGIBILITY || 'both') as 'both' | 'men' | 'women',
    isActive: Number(p.IS_ACTIVE) === 1,
    isVip: Number(p.IS_VIP || 0) === 1,
  };
}

const membershipHistoryRows = `
  SELECT id, member_id, action, old_plan_id, old_plan_name_en, old_plan_name_ar,
         new_plan_id, new_plan_name_en, new_plan_name_ar, old_start_date, old_end_date,
         new_start_date, new_end_date, duration_label_en, duration_label_ar, bonus_days_included,
         gross_kwd, discount_kwd, net_kwd, receipt_id, receipt_number, performed_by_name,
         performed_by_role, event_timestamp, note, transfer_json
    FROM membership_history
  UNION ALL
  SELECT request_key, member_id, 'complimentary_days', plan_id, plan_name_en, plan_name_ar,
         plan_id, NVL(plan_name_en, plan_id), NVL(plan_name_ar, plan_id), start_date, old_end_date,
         start_date, new_end_date, '+' || TO_CHAR(extra_days) || ' Complimentary Days',
         '+' || TO_CHAR(extra_days) || ' أيام مجانية', extra_days,
         0, 0, 0, CAST(NULL AS VARCHAR2(64)), CAST(NULL AS VARCHAR2(64)), granted_by, 'admin',
         event_timestamp, reason, CAST(NULL AS VARCHAR2(2000))
    FROM complimentary_grants`;

export function mapMembershipHistoryRow(r: Record<string, unknown>) {
  return {
    id: String(r.ID),
    memberId: String(r.MEMBER_ID),
    action: String(r.ACTION),
    oldPlanId: r.OLD_PLAN_ID ? String(r.OLD_PLAN_ID) : undefined,
    oldPlanNameEn: r.OLD_PLAN_NAME_EN ? String(r.OLD_PLAN_NAME_EN) : undefined,
    oldPlanNameAr: r.OLD_PLAN_NAME_AR ? String(r.OLD_PLAN_NAME_AR) : undefined,
    newPlanId: String(r.NEW_PLAN_ID),
    newPlanNameEn: String(r.NEW_PLAN_NAME_EN),
    newPlanNameAr: String(r.NEW_PLAN_NAME_AR),
    oldStartDate: r.OLD_START_DATE ? String(r.OLD_START_DATE) : undefined,
    oldEndDate: r.OLD_END_DATE ? String(r.OLD_END_DATE) : undefined,
    newStartDate: String(r.NEW_START_DATE),
    newEndDate: String(r.NEW_END_DATE),
    durationLabelEn: String(r.DURATION_LABEL_EN),
    durationLabelAr: String(r.DURATION_LABEL_AR),
    bonusDaysIncluded: Number(r.BONUS_DAYS_INCLUDED || 0),
    grossKwd: Number(r.GROSS_KWD || 0),
    discountKwd: Number(r.DISCOUNT_KWD || 0),
    netKwd: Number(r.NET_KWD || 0),
    receiptId: r.RECEIPT_ID ? String(r.RECEIPT_ID) : undefined,
    receiptNumber: r.RECEIPT_NUMBER ? String(r.RECEIPT_NUMBER) : undefined,
    performedByName: String(r.PERFORMED_BY_NAME),
    performedByRole: String(r.PERFORMED_BY_ROLE),
    timestamp: String(r.EVENT_TIMESTAMP),
    note: r.NOTE ? String(r.NOTE) : undefined,
    transfer: safeJsonParse<MembershipHistoryEntry['transfer']>(r.TRANSFER_JSON, undefined),
  };
}

export function ensureOracleAvailable(res: Response): boolean {
  if (!isOracleConnected()) {
    res.status(503).json({
      ok: false,
      error: 'ORACLE_DISCONNECTED',
      message: 'Local Oracle AI Database 26ai (FREEPDB1) is currently in standby.',
    });
    return false;
  }
  return true;
}

export function mapMemberRow(r: Record<string, unknown>, planHistory?: unknown[]) {
  return {
    id: r.ID,
    memberCode: r.MEMBER_CODE,
    fullNameEn: r.FULL_NAME_EN,
    fullNameAr: r.FULL_NAME_AR,
    phone: r.PHONE,
    civilId: r.CIVIL_ID ? String(r.CIVIL_ID) : undefined,
    civilIdPhotoUrl: r.CIVIL_ID_PHOTO_URL || undefined,
    dob: r.DOB || undefined,
    occupation: r.OCCUPATION || undefined,
    address: r.ADDRESS || '',
    nationality: r.NATIONALITY || '',
    gender: r.GENDER,
    emergencyContact: r.EMERGENCY_CONTACT || '',
    photoUrl: r.PHOTO_URL || undefined,
    planId: String(r.PLAN_ID ?? ''),
    startDate: r.START_DATE,
    endDate: r.END_DATE,
    status: r.STATUS,
    freezeDaysUsed: Number(r.FREEZE_DAYS_USED || 0),
    frozenAt: r.FROZEN_AT || undefined,
    assignedTrainerId: r.ASSIGNED_TRAINER_ID || undefined,
    zktecoPin: r.ZKTECO_PIN || undefined,
    faceEnrolled: Number(r.FACE_ENROLLED || 0) === 1,
    faceEnrolledAt: r.FACE_ENROLLED_AT || undefined,
    referralSource: r.REFERRAL_SOURCE || undefined,
    referralDetails: r.REFERRAL_DETAILS || undefined,
    gateSyncPending: Number(r.GATE_SYNC_PENDING || 0) === 1,
    gateSyncVersion: Number(r.GATE_SYNC_VERSION || 0),
    gateSyncStatus: r.GATE_SYNC_STATUS || undefined,
    planHistory: planHistory && planHistory.length > 0 ? planHistory : undefined,
    createdAt: r.CREATED_AT,
  };
}

export function mapAttendanceRow(r: Record<string, unknown>) {
  return {
    id: r.ID,
    memberId: r.MEMBER_ID,
    memberCode: r.MEMBER_CODE,
    memberNameEn: r.MEMBER_NAME_EN,
    memberNameAr: r.MEMBER_NAME_AR,
    gender: r.GENDER,
    date: r.ATTENDANCE_DATE,
    checkInTime: r.CHECK_IN_TIME,
    checkOutTime: r.CHECK_OUT_TIME || undefined,
    verifiedBy: r.VERIFIED_BY,
    checkInPhotoUrl: r.CHECK_IN_PHOTO_URL || undefined,
    status: r.STATUS || 'checked_in',
    source: r.SOURCE || 'zkteco_gate',
    gateDeviceId: r.GATE_DEVICE_ID || undefined,
    gateDeviceName: r.GATE_DEVICE_NAME || undefined,
    gateLatencyMs: r.GATE_LATENCY_MS != null ? Number(r.GATE_LATENCY_MS) : undefined,
    checkOutSource: r.CHECK_OUT_SOURCE || undefined,
    checkOutDeviceName: r.CHECK_OUT_DEVICE_NAME || undefined,
    checkOutLatencyMs:
      r.CHECK_OUT_LATENCY_MS != null ? Number(r.CHECK_OUT_LATENCY_MS) : undefined,
  };
}

function hasValidZktecoPushToken(headerToken?: string): boolean {
  const configured = process.env.ZKTECO_ADMS_TOKEN?.trim();
  if (!configured || !headerToken) return false;
  const a = Buffer.from(configured, 'utf8');
  const b = Buffer.from(headerToken.trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function updateCoverage(conn: Connection, id: string, coverage: MembershipCoverage) {
  await conn.execute(
    `UPDATE members SET plan_id = :planId, start_date = :startDate, end_date = :endDate, status = :status,
       freeze_days_used = :freezeDaysUsed, frozen_at = :frozenAt, gate_sync_pending = 1,
       gate_sync_status = 'pending', gate_sync_version = NVL(gate_sync_version, 0) + 1 WHERE id = :id`,
    {
      id, planId: coverage.planId || null, startDate: coverage.startDate, endDate: coverage.endDate,
      status: coverage.status, freezeDaysUsed: coverage.freezeDaysUsed, frozenAt: coverage.frozenAt ?? null,
    }
  );
}

const membershipStateRequest = z.object({ action: z.enum(['freeze', 'unfreeze']) });
const transferRequest = z.object({
  recipientId: z.string().refine((value) => isValidIdParam(value)),
  correctsId: z.string().uuid().optional(),
});

export function registerOracleCoreRoutes(router: Router): void {
  // Public Health Check (no host/user/error leakage to unauthenticated callers)
  router.get('/health', asyncHandler(async (req, res) => {
    const oracle = getOracleStatus();
    const available = oracle.connected || !isProductionRequest(req);
    res.status(available ? 200 : 503).json({
      ok: available,
      service: 'ragnos-gymos-api',
      mode: oracle.connected ? 'oracle-live' : available ? 'local-store-fallback' : 'unavailable',
      oracle: { configured: oracle.configured, connected: oracle.connected, driverMode: oracle.driverMode },
      timestamp: new Date().toISOString(),
    });
  }));

  router.get('/stream', requireAuth, requireSection('attendance'), (req, res) => {
    registerSseClient(res, req.authUser!.id, async () => {
      const session = await resolveSessionFromRequest(req, false);
      if (!session) return false;
      const permissions = await loadLiveRolePermissions();
      return permissions[session.role]?.sections.attendance === true;
    });
  });

  // Role-filtered Bootstrap Snapshot from Oracle 26ai Free (zero password hashes or unauthorized PII)
  router.get('/bootstrap', requireAuth, asyncHandler(async (req, res) => {
    if (!ensureOracleAvailable(res)) return;
    const role = req.authUser!.role;
    const cfg = req.rolePermissions![role];
    const canSeeUsers = role === 'master_key' || role === 'admin';
    const canSeeBilling = Boolean(cfg.sections.billing || (cfg.sections.reports && cfg.canViewRevenue));
    const canSeeInventory = Boolean(cfg.sections.inventory || cfg.sections.billing);

    try {
      const payload = await withConnection(async (conn) => {
        await ensureModules123OracleSchema(conn);
        const [
          settingsRes,
          permsRes,
          usersRes,
          plansRes,
          membersRes,
          memberHistRes,
          attRes,
          zkDevRes,
          zkEvtRes,
          staffRes,
          staffAttRes,
          invRes,
          invAdjRes,
          recRes,
          recItemsRes,
          ptRes,
          ptLogRes,
          lockerRes,
          lockerHistoryRes,
          acaRes,
          acaEnrRes,
          visRes,
          tktRes,
          tktRepRes,
          notifRes,
        ] = await Promise.all([
          conn.execute<Record<string, unknown>>(`SELECT * FROM gym_settings WHERE id = 'default'`),
          conn.execute<Record<string, unknown>>(`SELECT * FROM role_permissions`),
          canSeeUsers
            ? conn.execute<Record<string, unknown>>(
                `SELECT id, username, full_name_en, full_name_ar, phone, role, is_active, last_login FROM system_users ORDER BY username ASC`
              )
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          conn.execute<Record<string, unknown>>(`SELECT * FROM membership_plans ORDER BY price_kwd ASC`),
          cfg.sections.members
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM members ORDER BY created_at DESC, member_code ASC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.members
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM (${membershipHistoryRows}) ORDER BY event_timestamp ASC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.attendance
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM attendance_records ORDER BY attendance_date DESC, check_in_time DESC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.attendance
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM zkteco_devices ORDER BY id ASC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.attendance
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM zkteco_gate_events ORDER BY event_timestamp DESC FETCH FIRST 80 ROWS ONLY`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.trainers || cfg.sections.personal_training || cfg.sections.academy
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM staff_members ORDER BY staff_code ASC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.trainers
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM staff_attendance ORDER BY attendance_date DESC, login_time DESC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          canSeeInventory
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM inventory_items ORDER BY sku ASC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          canSeeInventory
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM inventory_adjustments ORDER BY created_at DESC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          canSeeBilling
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM receipts ORDER BY created_at DESC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          canSeeBilling
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM receipt_items`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.personal_training
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM pt_assignments ORDER BY start_date DESC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.personal_training
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM pt_session_logs ORDER BY session_date DESC, session_time DESC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.lockers
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM lockers ORDER BY locker_number ASC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.lockers
            ? conn.execute<Record<string, unknown>>('SELECT * FROM locker_assignments ORDER BY event_timestamp DESC')
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.academy
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM academy_programs`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.academy
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM academy_enrollments`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.visitors
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM daily_visitors ORDER BY visit_date DESC, check_in_time DESC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.support
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM support_tickets ORDER BY created_at DESC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          cfg.sections.support
            ? conn.execute<Record<string, unknown>>(`SELECT * FROM support_ticket_replies ORDER BY created_at ASC`)
            : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
          conn.execute<Record<string, unknown>>(`SELECT * FROM app_notifications ORDER BY created_at DESC FETCH FIRST 20 ROWS ONLY`),
        ]);

        const sRow = settingsRes.rows?.[0];
        const settings = sRow
          ? {
              gymNameEn: sRow.GYM_NAME_EN,
              gymNameAr: sRow.GYM_NAME_AR,
              taglineEn: sRow.TAGLINE_EN,
              taglineAr: sRow.TAGLINE_AR,
              logoUrl: sRow.LOGO_URL,
              logoBackdrop: sRow.LOGO_BACKDROP || 'dark',
              addressEn: sRow.ADDRESS_EN,
              addressAr: sRow.ADDRESS_AR,
              phone: sRow.PHONE,
              email: sRow.EMAIL,
              website: sRow.WEBSITE,
              instagram: sRow.INSTAGRAM || undefined,
              operatingHoursEn: sRow.OPERATING_HOURS_EN || undefined,
              operatingHoursAr: sRow.OPERATING_HOURS_AR || undefined,
              crNumber: sRow.CR_NUMBER,
              termsEn: sRow.TERMS_EN,
              termsAr: sRow.TERMS_AR,
              signatureName: sRow.SIGNATURE_NAME,
              stampLabel: sRow.STAMP_LABEL,
              showStamp: Number(sRow.SHOW_STAMP) === 1,
              receiptFooterEn: sRow.RECEIPT_FOOTER_EN,
              receiptFooterAr: sRow.RECEIPT_FOOTER_AR,
              receiptPrefix: sRow.RECEIPT_PREFIX,
              primaryColor: sRow.PRIMARY_COLOR,
              accentColor: sRow.ACCENT_COLOR,
              defaultReceiptFormat: sRow.DEFAULT_RECEIPT_FORMAT,
              taxRatePercent: Number(sRow.TAX_RATE_PERCENT),
              roundingDecimals: Number(sRow.ROUNDING_DECIMALS),
              maxDiscountPercent: Number(sRow.MAX_DISCOUNT_PERCENT),
              ramadanModeEnabled: Number(sRow.RAMADAN_MODE_ENABLED) === 1,
              ramadanHoursEn: sRow.RAMADAN_HOURS_EN,
              ramadanHoursAr: sRow.RAMADAN_HOURS_AR,
            }
          : undefined;

        const rolePermissions: Record<string, unknown> = {};
        for (const rp of permsRes.rows || []) {
          rolePermissions[String(rp.ROLE)] = {
            sections: safeJsonParse(rp.SECTIONS_JSON, {}),
            canViewRevenue: Number(rp.CAN_VIEW_REVENUE) === 1,
            canViewUnmaskedCivilId: Number(rp.CAN_VIEW_UNMASKED_CIVIL_ID) === 1,
            canViewFinancialNotifications: Number(rp.CAN_VIEW_FINANCIAL_NOTIFS) === 1,
            canViewStockAlerts: Number(rp.CAN_VIEW_STOCK_ALERTS) === 1,
          };
        }

        const itemsByReceipt = new Map<string, unknown[]>();
        for (const it of recItemsRes.rows || []) {
          const rid = String(it.RECEIPT_ID);
          const list = itemsByReceipt.get(rid) || [];
          list.push({
            id: it.ID,
            category: it.CATEGORY,
            descriptionEn: it.DESCRIPTION_EN,
            descriptionAr: it.DESCRIPTION_AR,
            quantity: Number(it.QUANTITY),
            unitPriceKwd: Number(it.UNIT_PRICE_KWD),
            inventoryItemId: it.INVENTORY_ITEM_ID || undefined,
          });
          itemsByReceipt.set(rid, list);
        }

        const enrollmentsByProg = new Map<string, string[]>();
        for (const en of acaEnrRes.rows || []) {
          const pid = String(en.PROGRAM_ID);
          const list = enrollmentsByProg.get(pid) || [];
          list.push(String(en.MEMBER_ID));
          enrollmentsByProg.set(pid, list);
        }

        const repliesByTicket = new Map<string, unknown[]>();
        for (const rep of tktRepRes.rows || []) {
          const tid = String(rep.TICKET_ID);
          const list = repliesByTicket.get(tid) || [];
          list.push({
            id: rep.ID,
            authorName: rep.AUTHOR_NAME,
            authorRole: rep.AUTHOR_ROLE,
            message: rep.MESSAGE,
            createdAt: rep.CREATED_AT,
          });
          repliesByTicket.set(tid, list);
        }

        const historyByMember = new Map<string, unknown[]>();
        for (const hr of memberHistRes.rows || []) {
          const mid = String(hr.MEMBER_ID);
          const list = historyByMember.get(mid) || [];
          list.push(mapMembershipHistoryRow(hr));
          historyByMember.set(mid, list);
        }

        return {
          settings,
          rolePermissions: Object.keys(rolePermissions).length > 0 ? rolePermissions : undefined,
          systemUsers: canSeeUsers
            ? (usersRes.rows || []).map((u) =>
                stripUserSecrets({
                  id: String(u.ID),
                  username: String(u.USERNAME),
                  fullNameEn: String(u.FULL_NAME_EN),
                  fullNameAr: String(u.FULL_NAME_AR),
                  phone: u.PHONE ? String(u.PHONE) : undefined,
                  role: String(u.ROLE) as typeof role,
                  active: Number(u.IS_ACTIVE) === 1,
                  lastLogin: String(u.LAST_LOGIN || '—'),
                })
              )
            : undefined,
          plans: (plansRes.rows || []).map(mapPlanRow),
          members: (membersRes.rows || []).map((row) =>
            sanitizeMemberForRequest(
              mapMemberRow(row, historyByMember.get(String(row.ID))),
              req
            )
          ),
          attendance: (attRes.rows || []).map(mapAttendanceRow),
          zktecoDevices: (zkDevRes.rows || []).map((d) => ({
            id: d.ID,
            nameEn: d.NAME_EN,
            nameAr: d.NAME_AR,
            serialNumber: d.SERIAL_NUMBER,
            model: d.MODEL,
            ipAddress: d.IP_ADDRESS,
            port: Number(d.PORT),
            protocol: d.PROTOCOL,
            section: d.SECTION,
            direction: d.DIRECTION || 'both',
            relayDurationSec: Number(d.RELAY_DURATION_SEC),
            maxVerifyMs: Number(d.MAX_VERIFY_MS),
            minConfidencePercent: Number(d.MIN_CONFIDENCE_PERCENT),
            allowReEntrySameDay: Number(d.ALLOW_REENTRY_SAME_DAY) === 1,
            status: d.STATUS,
            lastHeartbeat: d.LAST_HEARTBEAT || '',
            lastSyncAt: d.LAST_SYNC_AT || '',
            enrolledCount: Number(d.ENROLLED_COUNT || 0),
          })),
          zktecoEvents: (zkEvtRes.rows || []).map((e) => ({
            id: e.ID,
            deviceId: e.DEVICE_ID || '',
            deviceNameEn: e.DEVICE_NAME_EN,
            deviceNameAr: e.DEVICE_NAME_AR,
            serialNumber: e.SERIAL_NUMBER,
            timestamp: e.EVENT_TIMESTAMP,
            eventType: e.EVENT_TYPE || undefined,
            checkInTime: e.CHECK_IN_TIME || undefined,
            checkOutTime: e.CHECK_OUT_TIME || undefined,
            memberId: e.MEMBER_ID || undefined,
            memberCode: e.MEMBER_CODE || undefined,
            zktecoPin: e.ZKTECO_PIN || undefined,
            memberNameEn: e.MEMBER_NAME_EN,
            memberNameAr: e.MEMBER_NAME_AR,
            memberGender: e.MEMBER_GENDER || undefined,
            confidencePercent: Number(e.CONFIDENCE_PERCENT),
            responseTimeMs: Number(e.RESPONSE_TIME_MS),
            decision: e.DECISION,
            reasonCode: e.REASON_CODE,
            messageEn: e.MESSAGE_EN,
            messageAr: e.MESSAGE_AR,
            relayCommand: e.RELAY_COMMAND,
            snapshotUrl: e.SNAPSHOT_URL || undefined,
            attendanceRecordId: e.ATTENDANCE_RECORD_ID || undefined,
          })),
          staff: (staffRes.rows || []).map((r) =>
            sanitizeStaffForRequest(
              {
                id: r.ID,
                staffCode: r.STAFF_CODE,
                fullNameEn: r.FULL_NAME_EN,
                fullNameAr: r.FULL_NAME_AR,
                role: r.ROLE,
                specialtyEn: r.SPECIALTY_EN,
                specialtyAr: r.SPECIALTY_AR,
                phone: r.PHONE,
                email: r.EMAIL || '',
                civilId: r.CIVIL_ID ? String(r.CIVIL_ID) : undefined,
                dob: r.DOB || undefined,
                hireDate: r.HIRE_DATE,
                idCardValidThru: r.ID_CARD_VALID_THRU || undefined,
                nationality: r.NATIONALITY,
                address: r.ADDRESS || undefined,
                emergencyContact: r.EMERGENCY_CONTACT,
                salaryKwd: Number(r.SALARY_KWD),
                shiftType: r.SHIFT_TYPE,
                shiftEn: r.SHIFT_EN,
                shiftAr: r.SHIFT_AR,
                prayerBreakTime: r.PRAYER_BREAK_TIME,
                mealBreakTime: r.MEAL_BREAK_TIME,
                genderAssignment: r.GENDER_ASSIGNMENT,
                status: r.STATUS,
                photoUrl: r.PHOTO_URL || undefined,
              },
              req
            )
          ),
          staffAttendance: (staffAttRes.rows || []).map((sa) => ({
            id: sa.ID,
            staffId: sa.STAFF_ID,
            staffCode: sa.STAFF_CODE,
            staffNameEn: sa.STAFF_NAME_EN,
            staffNameAr: sa.STAFF_NAME_AR,
            role: sa.ROLE,
            shiftType: sa.SHIFT_TYPE,
            date: sa.ATTENDANCE_DATE,
            loginTime: sa.LOGIN_TIME,
            logoutTime: sa.LOGOUT_TIME || undefined,
            prayerBreakStart: sa.PRAYER_BREAK_START || undefined,
            prayerBreakEnd: sa.PRAYER_BREAK_END || undefined,
            mealBreakType: sa.MEAL_BREAK_TYPE || 'lunch',
            mealBreakStart: sa.MEAL_BREAK_START || undefined,
            mealBreakEnd: sa.MEAL_BREAK_END || undefined,
            status: sa.STATUS || 'active',
          })),
          inventory: (invRes.rows || []).map((i) => ({
            id: i.ID,
            sku: i.SKU,
            nameEn: i.NAME_EN,
            nameAr: i.NAME_AR,
            category: i.CATEGORY,
            purchasePriceKwd: Number(i.PURCHASE_PRICE_KWD),
            sellingPriceKwd: Number(i.SELLING_PRICE_KWD),
            stock: Number(i.STOCK),
            lowStockThreshold: Number(i.LOW_STOCK_THRESHOLD),
            batchNumber: i.BATCH_NUMBER || '',
            expiryDate: i.EXPIRY_DATE || '',
            isActive: Number(i.IS_ACTIVE ?? 1) === 1,
          })),
          inventoryAdjustments: (invAdjRes.rows || []).map((a) => ({
            id: a.ID,
            itemId: a.ITEM_ID,
            itemNameEn: a.ITEM_NAME_EN,
            itemNameAr: a.ITEM_NAME_AR,
            delta: Number(a.DELTA),
            reason: a.REASON,
            adjustedBy: a.ADJUSTED_BY,
            createdAt: a.CREATED_AT,
            cancelled: Number(a.IS_CANCELLED) === 1,
          })),
          receipts: (recRes.rows || []).map((r) => mapReceiptRow(r, itemsByReceipt)),
          personalTraining: (ptRes.rows || []).map((pt) => ({
            id: pt.ID,
            memberId: pt.MEMBER_ID || '',
            planId: pt.PLAN_ID || undefined,
            clientType: pt.CLIENT_TYPE || 'member',
            walkInNameEn: pt.WALK_IN_NAME_EN || undefined,
            walkInNameAr: pt.WALK_IN_NAME_AR || undefined,
            walkInPhone: pt.WALK_IN_PHONE || undefined,
            walkInDob: pt.WALK_IN_DOB || undefined,
            category: pt.CATEGORY || undefined,
            sessionDurationMins:
              pt.SESSION_DURATION_MINS != null ? Number(pt.SESSION_DURATION_MINS) : 45,
            trainerId: pt.TRAINER_ID,
            packageNameEn: pt.PACKAGE_NAME_EN,
            packageNameAr: pt.PACKAGE_NAME_AR,
            totalSessions: Number(pt.TOTAL_SESSIONS),
            completedSessions: Number(pt.COMPLETED_SESSIONS),
            priceKwd: Number(pt.PRICE_KWD),
            paymentMethod: pt.PAYMENT_METHOD || 'knet',
            paymentBreakdown: pt.PAYMENT_BREAKDOWN_JSON
              ? safeJsonParse(pt.PAYMENT_BREAKDOWN_JSON, undefined)
              : undefined,
            receiptId: pt.RECEIPT_ID || undefined,
            startDate: pt.START_DATE,
            goalEn: pt.GOAL_EN || '',
            goalAr: pt.GOAL_AR || '',
            status: pt.STATUS,
          })),
          ptLogs: (ptLogRes.rows || []).map((l) => ({
            id: l.ID,
            assignmentId: l.ASSIGNMENT_ID,
            memberId: l.MEMBER_ID || '',
            trainerId: l.TRAINER_ID,
            date: l.SESSION_DATE,
            time: l.SESSION_TIME,
            notes: l.NOTES || '',
          })),
          lockers: (lockerRes.rows ?? []).map(mapLocker),
          lockerAssignments: (lockerHistoryRes.rows ?? []).map(mapLockerHistory),
          academyPrograms: (acaRes.rows || []).map((a) => ({
            id: a.ID,
            nameEn: a.NAME_EN,
            nameAr: a.NAME_AR,
            discipline: a.DISCIPLINE,
            coachId: a.COACH_ID,
            genderEligibility: a.GENDER_ELIGIBILITY,
            ageGroup: academyAgeGroup({ ageGroup: String(a.AGE_GROUP ?? ''), discipline: String(a.DISCIPLINE ?? '') }),
            classesCount: a.CLASSES_COUNT != null ? Number(a.CLASSES_COUNT) : undefined,
            sessionDurationMins:
              a.SESSION_DURATION_MINS != null ? Number(a.SESSION_DURATION_MINS) : undefined,
            scheduleEn: a.SCHEDULE_EN,
            scheduleAr: a.SCHEDULE_AR,
            policyEn: a.POLICY_EN || undefined,
            policyAr: a.POLICY_AR || undefined,
            weeklySlots: a.WEEKLY_SLOTS_JSON
              ? safeJsonParse(a.WEEKLY_SLOTS_JSON, undefined)
              : undefined,
            feeKwd: Number(a.FEE_KWD),
            paymentMethod: a.PAYMENT_METHOD || 'knet',
            paymentBreakdown: a.PAYMENT_BREAKDOWN_JSON
              ? safeJsonParse(a.PAYMENT_BREAKDOWN_JSON, undefined)
              : undefined,
            receiptId: a.RECEIPT_ID || undefined,
            capacity: Number(a.CAPACITY),
            enrolledMemberIds: enrollmentsByProg.get(String(a.ID)) || [],
            isActive: Number(a.IS_ACTIVE) === 1,
          })),
          dailyVisitors: (visRes.rows || []).map((v) => ({
            id: v.ID,
            visitorCode: v.VISITOR_CODE,
            fullNameEn: v.FULL_NAME_EN,
            fullNameAr: v.FULL_NAME_AR,
            phone: v.PHONE,
            civilId: cfg.canViewUnmaskedCivilId ? v.CIVIL_ID || '' : '',
            gender: v.GENDER,
            visitDate: v.VISIT_DATE,
            validUntilDate: v.VALID_UNTIL_DATE || v.VISIT_DATE,
            passPlan: v.PASS_PLAN || '1_day',
            checkInTime: v.CHECK_IN_TIME,
            checkOutTime: v.CHECK_OUT_TIME || undefined,
            passFeeKwd: Number(v.PASS_FEE_KWD),
            paymentMethod: v.PAYMENT_METHOD || 'knet',
            paymentBreakdown: v.PAYMENT_BREAKDOWN_JSON
              ? safeJsonParse(v.PAYMENT_BREAKDOWN_JSON, undefined)
              : undefined,
            receiptId: v.RECEIPT_ID || undefined,
            purposeEn: v.PURPOSE_EN || '',
            purposeAr: v.PURPOSE_AR || '',
            convertedMemberId: v.CONVERTED_MEMBER_ID || undefined,
            status: v.STATUS || 'active',
          })),
          supportTickets: (tktRes.rows || []).map((t) => ({
            id: t.ID,
            ticketNumber: t.TICKET_NUMBER,
            category: t.CATEGORY,
            priority: t.PRIORITY,
            status: t.STATUS,
            subject: t.SUBJECT,
            description: t.DESCRIPTION,
            affectedModule: t.AFFECTED_MODULE || undefined,
            deviceSerial: t.DEVICE_SERIAL || undefined,
            contactName: t.CONTACT_NAME,
            contactPhone: t.CONTACT_PHONE,
            attachmentUrl: t.ATTACHMENT_URL || undefined,
            systemContext: t.SYSTEM_CONTEXT,
            createdByRole: t.CREATED_BY_ROLE,
            createdAt: t.CREATED_AT,
            updatedAt: t.UPDATED_AT,
            replies: repliesByTicket.get(String(t.ID)) || [],
          })),
          notifications: (notifRes.rows || [])
            .filter((n) => {
              const cat = String(n.CATEGORY);
              const target = String(n.TARGET_SECTION) as keyof typeof cfg.sections;
              if (!Object.hasOwn(cfg.sections, target) || cfg.sections[target] !== true) return false;
              if (cat === 'financial' && !cfg.canViewFinancialNotifications) return false;
              if (cat === 'stock' && !cfg.canViewStockAlerts) return false;
              return true;
            })
            .map((n) => ({
              id: n.ID,
              category: n.CATEGORY,
              titleEn: n.TITLE_EN,
              titleAr: n.TITLE_AR,
              bodyEn: n.BODY_EN,
              bodyAr: n.BODY_AR,
              createdAt: n.CREATED_AT,
              targetSection: n.TARGET_SECTION,
            })),
        };
      });

      res.json({ ok: true, data: payload });
    } catch {
      res.status(500).json({ ok: false, error: 'BOOTSTRAP_FAILED' });
    }
  }));

  // ZKTeco Sub-1s Gate Verification API
  router.post(
    '/zkteco/verify-gate',
    requireAuth,
    requireCsrf,
    requireSection('attendance'),
    asyncHandler(async (req, res) => {
      if (isProductionRequest(req)) {
        res.status(403).json({ ok: false, error: 'DEVICE_VERIFICATION_REQUIRED' });
        return;
      }
      const parsed = zktecoVerifyGateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      try {
        const result = await verifyAndProcessGateScan({ ...parsed.data, verifiedByDevice: false });
        res.json({ ok: true, data: result });
      } catch {
        res.status(500).json({ ok: false, error: 'GATE_VERIFY_FAILED' });
      }
    })
  );

  // The production webhook is reserved for authenticated device traffic.
  router.post('/zkteco/push', asyncHandler(async (req, res) => {
    const tokenOk = isIpAllowedForAdms(req) && hasValidZktecoPushToken(req.get('x-zkteco-token'));
    if (!tokenOk) {
      if (isProductionRequest(req)) {
        res.status(401).json({ ok: false, error: 'UNAUTHENTICATED' });
        return;
      }
      const sess = await resolveSessionFromRequest(req);
      if (!sess || !req.authUser) {
        res.status(401).json({ ok: false, error: 'UNAUTHENTICATED' });
        return;
      }
      req.rolePermissions = await loadLiveRolePermissions();
      let sectionOk = false;
      requireSection('attendance')(req, res, () => {
        sectionOk = true;
      });
      if (!sectionOk) return;
      // Require CSRF for browser-session caller
      let csrfOk = false;
      requireCsrf(req, res, () => {
        csrfOk = true;
      });
      if (!csrfOk) return;
    }

    const parsed = zktecoPushSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }

    if (!ensureOracleAvailable(res)) return;
    try {
      const body = parsed.data;
      const rawPhoto = body.snapshotUrl || body.photoUrl || body.photoBase64;
      let snapshotUrl: string | undefined;
      if (typeof rawPhoto === 'string' && rawPhoto.trim()) {
        const cleanPhoto = rawPhoto.trim();
        if (isSafeAssetOrImageUrl(cleanPhoto)) {
          snapshotUrl = cleanPhoto;
        } else {
          const b64 = cleanPhoto.replace(/\s+/g, '');
          const mime = rasterMimeType(b64);
          if (mime) snapshotUrl = `data:${mime};base64,${b64}`;
        }
      }

      const result = await verifyAndProcessGateScan({
        deviceId: body.deviceId,
        deviceSerial: body.deviceSerial,
        zktecoPin: body.zktecoPin || body.pin,
        memberCode: body.memberCode,
        confidencePercent: body.confidencePercent,
        direction: 'entry',
        snapshotUrl,
        verifiedByDevice: tokenOk,
      });
      if (tokenOk && result.decision === 'OPENED' && body.deviceSerial) {
        enqueueDoorOpenCommand(body.deviceSerial, result.relayDurationSec);
      }
      res.json({ ok: true, data: result });
    } catch {
      res.status(500).json({ ok: false, error: 'ZKTECO_PUSH_FAILED' });
    }
  }));

  router.post(
    '/zkteco/devices',
    requireAuth,
    requireCsrf,
    requireSection('attendance'),
    asyncHandler(async (req, res) => {
      const parsed = zktecoDeviceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const d = parsed.data;
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `MERGE INTO zkteco_devices dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET
               name_en = :nameEn, name_ar = :nameAr, serial_number = :serialNumber,
               model = :model, ip_address = :ipAddress, port = :port,
               protocol = :protocol, section = :section, direction = :direction,
               relay_duration_sec = :relayDurationSec, max_verify_ms = :maxVerifyMs,
               min_confidence_percent = :minConfidencePercent,
               allow_reentry_same_day = :allowReEntrySameDay,
               status = :status, last_heartbeat = :lastHeartbeat,
               last_sync_at = :lastSyncAt, enrolled_count = :enrolledCount
             WHEN NOT MATCHED THEN INSERT (
               id, name_en, name_ar, serial_number, model, ip_address, port,
               protocol, section, direction, relay_duration_sec, max_verify_ms,
               min_confidence_percent, allow_reentry_same_day, status,
               last_heartbeat, last_sync_at, enrolled_count
             ) VALUES (
               :id, :nameEn, :nameAr, :serialNumber, :model, :ipAddress, :port,
               :protocol, :section, :direction, :relayDurationSec, :maxVerifyMs,
               :minConfidencePercent, :allowReEntrySameDay, :status,
               :lastHeartbeat, :lastSyncAt, :enrolledCount
             )`,
            {
              id: d.id,
              nameEn: d.nameEn,
              nameAr: d.nameAr,
              serialNumber: d.serialNumber,
              model: d.model,
              ipAddress: d.ipAddress,
              port: d.port,
              protocol: d.protocol,
              section: d.section,
              direction: d.direction,
              relayDurationSec: d.relayDurationSec,
              maxVerifyMs: d.maxVerifyMs,
              minConfidencePercent: d.minConfidencePercent,
              allowReEntrySameDay: d.allowReEntrySameDay ? 1 : 0,
              status: d.status,
              lastHeartbeat: d.lastHeartbeat || null,
              lastSyncAt: d.lastSyncAt || null,
              enrolledCount: d.enrolledCount,
            },
            { autoCommit: true }
          );
        });
        res.status(201).json({ ok: true, data: d });
      } catch {
        res.status(500).json({ ok: false, error: 'DEVICE_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/zkteco/devices/:id',
    requireAuth,
    requireCsrf,
    requireSection('attendance'),
    requireRoles('master_key', 'admin', 'manager'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `DELETE FROM zkteco_devices WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'DEVICE_DELETE_FAILED' });
      }
    })
  );

  // Module 4: Attendance & gate event logs are strictly read-only for staff
  router.delete(
    '/zkteco/events',
    requireAuth,
    requireCsrf,
    requireSection('attendance'),
    asyncHandler(async (req, res) => {
      const actor = req.authUser!;
      await recordStaffActivity({
        staffUserId: actor.id,
        staffName: actor.fullNameEn,
        staffRole: actor.role,
        module: 'attendance',
        action: 'ATTENDANCE_CLEAR_DENIED',
        targetType: 'attendance',
        result: 'denied',
        summary: 'Blocked attempt to clear live gate attendance events (Attendance is read-only)',
      });
      res.status(403).json({
        ok: false,
        error: 'READ_ONLY_ATTENDANCE',
        message: 'Attendance and gate access logs are read-only and cannot be modified or deleted by staff.',
      });
    })
  );

  // Members CRUD
  router.get('/members', requireAuth, requireSection('members'), asyncHandler(async (req, res) => {
    if (!ensureOracleAvailable(res)) return;
    try {
      const rows = await withConnection(async (conn) => {
        await ensureModules123OracleSchema(conn);
        const [result, histRes] = await Promise.all([
          conn.execute<Record<string, unknown>>(
            `SELECT * FROM members ORDER BY created_at DESC, member_code ASC`
          ),
          conn.execute<Record<string, unknown>>(
            `SELECT * FROM (${membershipHistoryRows}) ORDER BY event_timestamp ASC`
          ),
        ]);
        const historyByMember = new Map<string, unknown[]>();
        for (const hr of histRes.rows || []) {
          const mid = String(hr.MEMBER_ID);
          const list = historyByMember.get(mid) || [];
          list.push(mapMembershipHistoryRow(hr));
          historyByMember.set(mid, list);
        }
        return (result.rows || []).map((row) =>
          sanitizeMemberForRequest(mapMemberRow(row, historyByMember.get(String(row.ID))), req)
        );
      });
      res.json({ ok: true, data: rows });
    } catch {
      res.status(500).json({ ok: false, error: 'MEMBERS_FETCH_FAILED' });
    }
  }));

  router.post('/members', requireAuth, requireCsrf, requireSection('members'), asyncHandler(async (req, res) => {
    const parsed = memberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    if (!ensureOracleAvailable(res)) return;
    const m = parsed.data;
    try {
      await withConnection(async (conn) => {
        await ensureModules123OracleSchema(conn);
        await conn.execute(
          `MERGE INTO members dst
           USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
           WHEN MATCHED THEN UPDATE SET
             member_code = :memberCode, full_name_en = :fullNameEn, full_name_ar = :fullNameAr,
             phone = :phone, civil_id = COALESCE(:civilId, dst.civil_id),
             dob = :dob, occupation = :occupation, address = :address, nationality = :nationality,
             gender = :gender, emergency_contact = :emergencyContact, photo_url = :photoUrl,
             plan_id = :planId, start_date = :startDate, end_date = :endDate, status = :status,
             freeze_days_used = :freezeDaysUsed, frozen_at = :frozenAt,
             assigned_trainer_id = :assignedTrainerId, zkteco_pin = :zktecoPin,
             face_enrolled = :faceEnrolled, face_enrolled_at = :faceEnrolledAt,
             referral_source = :referralSource, referral_details = :referralDetails,
             gate_sync_pending = :gateSyncPending
           WHEN NOT MATCHED THEN INSERT (
             id, member_code, full_name_en, full_name_ar, phone, civil_id, civil_id_photo_url,
             dob, occupation, address, nationality, gender, emergency_contact, photo_url,
             plan_id, start_date, end_date, status, freeze_days_used, frozen_at,
             assigned_trainer_id, zkteco_pin, face_enrolled, face_enrolled_at,
             referral_source, referral_details, gate_sync_pending, created_at
           ) VALUES (
             :id, :memberCode, :fullNameEn, :fullNameAr, :phone, :civilId, :civilIdPhotoUrl,
             :dob, :occupation, :address, :nationality, :gender, :emergencyContact, :photoUrl,
             :planId, :startDate, :endDate, :status, :freezeDaysUsed, :frozenAt,
             :assignedTrainerId, :zktecoPin, :faceEnrolled, :faceEnrolledAt,
             :referralSource, :referralDetails, :gateSyncPending, :createdAt
           )`,
          {
            id: m.id,
            memberCode: m.memberCode,
            fullNameEn: m.fullNameEn,
            fullNameAr: m.fullNameAr,
            phone: m.phone,
            civilId: m.civilId || null,
            civilIdPhotoUrl: m.civilIdPhotoUrl || null,
            dob: m.dob || null,
            occupation: m.occupation || null,
            address: m.address || null,
            nationality: m.nationality || null,
            gender: m.gender,
            emergencyContact: m.emergencyContact || null,
            photoUrl: m.photoUrl || null,
            planId: m.planId || null,
            startDate: m.startDate,
            endDate: m.endDate,
            status: !m.planId && m.status !== 'cancelled' ? 'expired' : m.status,
            freezeDaysUsed: m.freezeDaysUsed,
            frozenAt: m.frozenAt || null,
            assignedTrainerId: m.assignedTrainerId || null,
            zktecoPin: m.zktecoPin || null,
            faceEnrolled: m.faceEnrolled === false ? 0 : 1,
            faceEnrolledAt: m.faceEnrolledAt || null,
            referralSource: m.referralSource || 'walk_in',
            referralDetails: m.referralDetails || null,
            gateSyncPending: m.gateSyncPending ? 1 : 0,
            createdAt: m.createdAt || getKuwaitTodayIso(),
          },
          { autoCommit: false }
        );
        if (Array.isArray(m.planHistory) && m.planHistory.length > 0) {
          for (const h of m.planHistory) {
            if (h.action === 'complimentary_days' || !h.newPlanId) continue;
            await conn.execute(
              `MERGE INTO membership_history dst
               USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
               WHEN NOT MATCHED THEN INSERT (
                 id, member_id, action, old_plan_id, old_plan_name_en, old_plan_name_ar,
                 new_plan_id, new_plan_name_en, new_plan_name_ar, old_start_date, old_end_date,
                 new_start_date, new_end_date, duration_label_en, duration_label_ar,
                 bonus_days_included, gross_kwd, discount_kwd, net_kwd, receipt_id,
                 receipt_number, performed_by_name, performed_by_role, event_timestamp, note
               ) VALUES (
                 :id, :memberId, :action, :oldPlanId, :oldPlanNameEn, :oldPlanNameAr,
                 :newPlanId, :newPlanNameEn, :newPlanNameAr, :oldStartDate, :oldEndDate,
                 :newStartDate, :newEndDate, :durationLabelEn, :durationLabelAr,
                 :bonusDaysIncluded, :grossKwd, :discountKwd, :netKwd, :receiptId,
                 :receiptNumber, :performedByName, :performedByRole, :eventTimestamp, :note
               )`,
              {
                id: h.id,
                memberId: m.id,
                action: h.action,
                oldPlanId: h.oldPlanId || null,
                oldPlanNameEn: h.oldPlanNameEn || null,
                oldPlanNameAr: h.oldPlanNameAr || null,
                newPlanId: h.newPlanId,
                newPlanNameEn: h.newPlanNameEn,
                newPlanNameAr: h.newPlanNameAr,
                oldStartDate: h.oldStartDate || null,
                oldEndDate: h.oldEndDate || null,
                newStartDate: h.newStartDate,
                newEndDate: h.newEndDate,
                durationLabelEn: h.durationLabelEn,
                durationLabelAr: h.durationLabelAr,
                bonusDaysIncluded: h.bonusDaysIncluded ?? 0,
                grossKwd: h.grossKwd,
                discountKwd: h.discountKwd ?? 0,
                netKwd: h.netKwd,
                receiptId: h.receiptId || null,
                receiptNumber: h.receiptNumber || null,
                performedByName: h.performedByName,
                performedByRole: h.performedByRole,
                eventTimestamp: h.timestamp,
                note: h.note || null,
              },
              { autoCommit: false }
            );
          }
        }
        await conn.commit();
      });
      res.status(201).json({ ok: true, data: sanitizeMemberForRequest(m, req) });
    } catch (error) {
      if (error instanceof Error && error.message.includes('ORA-00001')) {
        const duplicateCivilId = error.message.toUpperCase().includes('UQ_MEMBERS_CIVIL_ID');
        res.status(409).json({
          ok: false, error: duplicateCivilId ? 'DUPLICATE_MEMBER_CIVIL_ID' : 'DUPLICATE_MEMBER_IDENTIFIER',
          message: duplicateCivilId ? 'This Civil ID is already registered.' : 'A member with this identifier already exists.',
        });
        return;
      }
      res.status(500).json({ ok: false, error: 'MEMBER_SAVE_FAILED' });
    }
  }));

  router.patch(
    '/members/:id/profile', requireAuth, requireCsrf, requireSection('members'),
    requireRoles('master_key', 'admin', 'manager', 'reception'),
    asyncHandler(async (req, res) => {
      const profile = memberProfileSchema.safeParse(req.body);
      const { id } = req.params;
      if (!profile.success || !isValidIdParam(id)) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR' });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const m = profile.data;
      try {
        const updated = await withConnection((conn) => conn.execute(
          `UPDATE members SET full_name_en = :fullNameEn, full_name_ar = :fullNameAr,
             phone = :phone, civil_id = COALESCE(:civilId, civil_id), dob = :dob, occupation = :occupation,
             address = :address, nationality = :nationality, gender = :gender,
             emergency_contact = :emergencyContact, photo_url = :photoUrl,
             referral_source = :referralSource, referral_details = :referralDetails
           WHERE id = :id`,
          {
            id, fullNameEn: m.fullNameEn, fullNameAr: m.fullNameAr, phone: m.phone,
            civilId: m.civilId || null, dob: m.dob || null, occupation: m.occupation || null,
            address: m.address || null, nationality: m.nationality || null, gender: m.gender,
            emergencyContact: m.emergencyContact || null, photoUrl: m.photoUrl || null,
            referralSource: m.referralSource || 'walk_in', referralDetails: m.referralDetails || null,
          },
          { autoCommit: true }
        ));
        if (!updated.rowsAffected) throw new ApiRouteError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
        res.json({ ok: true });
      } catch (error) {
        if ((error as { errorNum?: number })?.errorNum === 1) {
          throw new ApiRouteError(409, 'DUPLICATE_MEMBER_CIVIL_ID', 'This Civil ID is already registered.');
        }
        throw error;
      }
    })
  );

  router.post(
    '/members/:id/membership-state', requireAuth, requireCsrf, requireSection('members'),
    requireRoles('master_key', 'admin', 'manager', 'reception'),
    asyncHandler(async (req, res) => {
      const body = membershipStateRequest.safeParse(req.body);
      const { id } = req.params;
      if (!body.success || !isValidIdParam(id)) {
        res.status(400).json({ ok: false, error: 'INVALID_MEMBERSHIP_ACTION' });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      try {
        const coverage = await withConnection(async (conn) => {
          const row = (await conn.execute<Record<string, unknown>>(
            'SELECT * FROM members WHERE id = :id FOR UPDATE', { id }
          )).rows?.[0];
          if (!row) throw new ApiRouteError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
          const member = mapMemberRow(row) as Member;
          const plan = (await conn.execute<{ FREEZE_DAYS_ALLOWED: number }>(
            'SELECT freeze_days_allowed FROM membership_plans WHERE id = :id', { id: member.planId || null }
          )).rows?.[0];
          const result = changeMembershipFreeze(member, body.data.action, getKuwaitTodayIso(), plan?.FREEZE_DAYS_ALLOWED ?? 0);
          if (!result.ok) throw new ApiRouteError(409, 'INVALID_MEMBERSHIP_STATE', result.message);
          await updateCoverage(conn, id, result.coverage);
          await conn.commit();
          return result.coverage;
        });
        res.json({ ok: true, data: coverage });
      } catch (error) {
        if (!(error instanceof ApiRouteError)) throw error;
        res.status(error.status).json({ ok: false, error: error.code, message: error.message });
      }
    })
  );

  router.post(
    '/members/:id/transfers', requireAuth, requireCsrf, requireSection('members'),
    requireRoles('master_key', 'admin', 'manager', 'reception'),
    asyncHandler(async (req, res) => {
      const body = transferRequest.safeParse(req.body);
      const sourceId = req.params.id;
      if (!body.success || !isValidIdParam(sourceId)) {
        res.status(400).json({ ok: false, error: 'INVALID_TRANSFER' });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const { recipientId, correctsId } = body.data;
      const actor = req.authUser!;
      try {
        const changes = await withConnection(async (conn) => {
          let correction: MembershipTransfer | undefined;
          if (correctsId) {
            const row = (await conn.execute<{ TRANSFER_JSON: string }>(
              'SELECT transfer_json FROM membership_history WHERE member_id = :memberId AND id = :id',
              { memberId: sourceId, id: `${correctsId}-sent` }
            )).rows?.[0];
            correction = safeJsonParse<MembershipTransfer | undefined>(row?.TRANSFER_JSON, undefined);
            if (!correction) throw new ApiRouteError(404, 'TRANSFER_NOT_FOUND', 'Transfer record not found.');
          }

          const members = new Map<string, Member>();
          const ids = [...new Set([sourceId, recipientId, ...(correction ? [correction.recipientId] : [])])].sort();
          for (const id of ids) {
            const row = (await conn.execute<Record<string, unknown>>(
              'SELECT * FROM members WHERE id = :id FOR UPDATE', { id }
            )).rows?.[0];
            if (!row) throw new ApiRouteError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
            members.set(id, mapMemberRow(row) as Member);
          }
          if (correctsId) {
            const latest = (await conn.execute<{ ID: string }>(
              `SELECT id FROM membership_history
                 WHERE member_id = :id AND transfer_json IS NOT NULL AND id LIKE '%-sent'
                 ORDER BY event_timestamp DESC, id DESC FETCH FIRST 1 ROW ONLY`, { id: sourceId }
            )).rows?.[0];
            if (latest?.ID !== `${correctsId}-sent`) {
              throw new ApiRouteError(409, 'TRANSFER_CHANGED', 'Only the most recent transfer can be corrected.');
            }
          }
          const source = members.get(sourceId)!;
          const previousRecipient = correction ? members.get(correction.recipientId) : undefined;
          const planId = previousRecipient?.planId || source.planId;
          const plan = (await conn.execute<{ NAME_EN: string; NAME_AR: string }>(
            'SELECT name_en, name_ar FROM membership_plans WHERE id = :id', { id: planId || null }
          )).rows?.[0];
          if (!plan) throw new ApiRouteError(409, 'NO_TRANSFERABLE_PLAN', 'An active membership plan is required.');
          const result = prepareMembershipTransfer({
            source, recipient: members.get(recipientId)!, previousRecipient, correction,
            plan: { nameEn: plan.NAME_EN, nameAr: plan.NAME_AR }, today: getKuwaitTodayIso(), id: crypto.randomUUID(),
            timestamp: new Date().toISOString(), staffName: actor.fullNameEn, role: actor.role,
          });
          if (!result.ok) throw new ApiRouteError(409, 'TRANSFER_NOT_ALLOWED', result.message);

          for (const change of result.changes) {
            await updateCoverage(conn, change.id, change.coverage);
            const h = change.history;
            await conn.execute(
              `INSERT INTO membership_history (
                id, member_id, action, old_plan_id, old_start_date, old_end_date,
                new_plan_id, new_plan_name_en, new_plan_name_ar, new_start_date, new_end_date,
                duration_label_en, duration_label_ar, performed_by_name, performed_by_role, event_timestamp, transfer_json
              ) VALUES (
                :id, :memberId, 'plan_change', :oldPlanId, :oldStartDate, :oldEndDate,
                :newPlanId, :newPlanNameEn, :newPlanNameAr, :newStartDate, :newEndDate,
                :labelEn, :labelAr, :staffName, :role, :eventTimestamp, :transferJson
              )`,
              {
                id: h.id, memberId: h.memberId, oldPlanId: h.oldPlanId ?? null,
                oldStartDate: h.oldStartDate ?? null, oldEndDate: h.oldEndDate ?? null,
                newPlanId: h.newPlanId, newPlanNameEn: h.newPlanNameEn, newPlanNameAr: h.newPlanNameAr,
                newStartDate: h.newStartDate, newEndDate: h.newEndDate,
                labelEn: 'Membership transfer', labelAr: 'نقل العضوية', staffName: h.performedByName,
                role: h.performedByRole, eventTimestamp: h.timestamp, transferJson: JSON.stringify(h.transfer),
              }
            );
          }
          await conn.commit();
          return result.changes;
        });
        res.json({ ok: true, data: changes });
      } catch (error) {
        if (!(error instanceof ApiRouteError)) throw error;
        res.status(error.status).json({ ok: false, error: error.code, message: error.message });
      }
    })
  );

  // Module 2: Server-authoritative Membership Upgrade Preview
  router.post(
    '/members/:id/upgrade-preview',
    requireAuth,
    requireCsrf,
    requireSection('members'),
    requireRoles('master_key', 'admin', 'manager', 'reception'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const parsed = memberUpgradePreviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      try {
        const result = await withConnection(async (conn) => {
          await ensureModules123OracleSchema(conn);
          const [memRes, planRes, settingsRes] = await Promise.all([
            conn.execute<Record<string, unknown>>(
              `SELECT * FROM members WHERE id = :id FETCH FIRST 1 ROWS ONLY`,
              { id: req.params.id }
            ),
            conn.execute<Record<string, unknown>>(
              `SELECT * FROM membership_plans`
            ),
            conn.execute<Record<string, unknown>>(
              `SELECT tax_rate_percent, max_discount_percent FROM gym_settings WHERE id = 'default'`
            ),
          ]);
          const memRow = memRes.rows?.[0];
          if (!memRow) return { errorStatus: 404 as const, errorCode: 'MEMBER_NOT_FOUND' };
          const allPlans = (planRes.rows || []).map(mapPlanRow);
          const newPlan = allPlans.find((p) => p.id === parsed.data.newPlanId);
          if (!newPlan) return { errorStatus: 404 as const, errorCode: 'PLAN_NOT_FOUND' };
          const member = mapMemberRow(memRow) as {
            id: string;
            planId: string;
            startDate: string;
            endDate: string;
            status: 'active' | 'expired' | 'frozen' | 'cancelled';
          };
          const currentPlan = allPlans.find((p) => p.id === member.planId);
          const sRow = settingsRes.rows?.[0];
          const preview = previewMembershipUpgrade({
            member,
            currentPlan,
            newPlan,
            todayIso: getKuwaitTodayIso(),
            proposedStartDate: parsed.data.proposedStartDate,
            discountKwd: parsed.data.discountKwd,
            taxRatePercent: Number(sRow?.TAX_RATE_PERCENT ?? 0),
            maxDiscountPercent: Number(sRow?.MAX_DISCOUNT_PERCENT ?? 100),
          });
          return { ok: true as const, data: preview };
        });
        if ('errorStatus' in result && result.errorStatus) {
          res.status(result.errorStatus).json({ ok: false, error: result.errorCode });
          return;
        }
        res.json(result);
      } catch {
        res.status(500).json({ ok: false, error: 'UPGRADE_PREVIEW_FAILED' });
      }
    })
  );

  // Module 2: Atomic Transactional & Idempotent Membership Upgrade + Receipt + History
  router.post(
    '/members/:id/upgrade',
    requireAuth,
    requireCsrf,
    requireSection('members'),
    requireRoles('master_key', 'admin', 'manager', 'reception'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const parsed = memberUpgradeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const body = parsed.data;
      const actor = req.authUser!;

      try {
        const result = await withConnection(async (conn) => {
          await ensureModules123OracleSchema(conn);

          const memRes = await conn.execute<Record<string, unknown>>(
            `SELECT * FROM members WHERE id = :id FOR UPDATE`,
            { id: req.params.id }
          );
          const memRow = memRes.rows?.[0];
          if (!memRow) return { errorStatus: 404 as const, errorCode: 'MEMBER_NOT_FOUND' };

          // A retry waits for the first request on this member to commit.
          const existingRecRes = await conn.execute<Record<string, unknown>>(
            `SELECT * FROM receipts WHERE idempotency_key = :ikey FETCH FIRST 1 ROWS ONLY`,
            { ikey: body.idempotencyKey }
          );
          const existingRec = existingRecRes.rows?.[0];
          if (existingRec) {
            if (existingRec.MEMBER_ID !== req.params.id || existingRec.PURPOSE !== 'upgrade') {
              return { errorStatus: 409 as const, errorCode: 'IDEMPOTENCY_CONFLICT' };
            }
            const rid = String(existingRec.ID);
            const [itemRows, histRes] = await Promise.all([
              conn.execute<Record<string, unknown>>(
                `SELECT * FROM receipt_items WHERE receipt_id = :rid`,
                { rid }
              ),
              conn.execute<Record<string, unknown>>(
                `SELECT * FROM (${membershipHistoryRows}) WHERE member_id = :id ORDER BY event_timestamp ASC`,
                { id: req.params.id }
              ),
            ]);
            const itemsMap = new Map<string, unknown[]>([
              [
                rid,
                (itemRows.rows || []).map((it) => ({
                  id: it.ID,
                  category: it.CATEGORY,
                  descriptionEn: it.DESCRIPTION_EN,
                  descriptionAr: it.DESCRIPTION_AR,
                  quantity: Number(it.QUANTITY),
                  unitPriceKwd: Number(it.UNIT_PRICE_KWD),
                  inventoryItemId: it.INVENTORY_ITEM_ID || undefined,
                })),
              ],
            ]);
            const historyList = (histRes.rows || []).map(mapMembershipHistoryRow);
            const historyEntry = historyList.find((entry) => entry.receiptId === rid);
            if (historyEntry?.newPlanId !== body.newPlanId) {
              return { errorStatus: 409 as const, errorCode: 'IDEMPOTENCY_CONFLICT' };
            }
            return {
              ok: true as const,
              idempotentReplay: true,
              data: {
                member: sanitizeMemberForRequest(mapMemberRow(memRow, historyList), req),
                receipt: mapReceiptRow(existingRec, itemsMap),
                historyEntry,
              },
            };
          }

          const [planRes, settingsRes, maxNumRes] = await Promise.all([
            conn.execute<Record<string, unknown>>(`SELECT * FROM membership_plans`),
            conn.execute<Record<string, unknown>>(`SELECT * FROM gym_settings WHERE id = 'default'`),
            conn.execute<Record<string, unknown>>(
              `SELECT MAX(CASE WHEN REGEXP_LIKE(receipt_number, '^[0-9]+$') THEN TO_NUMBER(receipt_number) ELSE 10000 END) AS MAX_NUM FROM receipts`
            ),
          ]);

          const allPlans = (planRes.rows || []).map(mapPlanRow);
          const newPlan = allPlans.find((p) => p.id === body.newPlanId);
          if (!newPlan) return { errorStatus: 404 as const, errorCode: 'PLAN_NOT_FOUND' };

          const memberObj = mapMemberRow(memRow) as {
            id: string;
            memberCode: string;
            fullNameEn: string;
            fullNameAr: string;
            phone: string;
            gender: 'men' | 'women';
            planId: string;
            startDate: string;
            endDate: string;
            status: 'active' | 'expired' | 'frozen' | 'cancelled';
          };
          const currentPlan = allPlans.find((p) => p.id === memberObj.planId);
          const sRow = settingsRes.rows?.[0];
          const liveTaxRate = Number(sRow?.TAX_RATE_PERCENT ?? 0);
          const liveMaxDisc = Number(sRow?.MAX_DISCOUNT_PERCENT ?? 100);

          const preview = previewMembershipUpgrade({
            member: memberObj,
            currentPlan,
            newPlan,
            todayIso: getKuwaitTodayIso(),
            proposedStartDate: body.proposedStartDate,
            discountKwd: body.discountKwd,
            taxRatePercent: liveTaxRate,
            maxDiscountPercent: liveMaxDisc,
          });

          if (!preview.allowed) {
            return {
              errorStatus: 409 as const,
              errorCode: 'MEMBER_FROZEN_OR_CANCELLED',
              message: preview.blockReason,
            };
          }
          if (!preview.discountValidation.ok) {
            return {
              errorStatus: 400 as const,
              errorCode: preview.discountValidation.errorCode || 'INVALID_DISCOUNT',
            };
          }

          const bd = body.paymentBreakdown ?? {
            cashKwd: body.paymentMethod === 'cash' ? preview.finalPayableKwd : 0,
            knetKwd:
              body.paymentMethod === 'knet' || body.paymentMethod === 'split'
                ? preview.finalPayableKwd
                : 0,
            cardKwd: body.paymentMethod === 'card' ? preview.finalPayableKwd : 0,
            bankTransferKwd:
              body.paymentMethod === 'bank_transfer' ? preview.finalPayableKwd : 0,
          };
          const bdCheck = validatePaymentBreakdown(preview.finalPayableKwd, bd);
          if (!bdCheck.valid) {
            return { errorStatus: 400 as const, errorCode: 'PAYMENT_MISMATCH' };
          }

          if (bd.knetKwd > 0 && !body.knetCardBrand) {
            return { errorStatus: 400 as const, errorCode: 'KNET_CARD_BRAND_REQUIRED' };
          }
          const nextRecNum = String(
            Math.max(10000, Number(maxNumRes.rows?.[0]?.MAX_NUM ?? 10000)) + 1
          );
          const stamp = Date.now();
          const rand = Math.random().toString(36).slice(2, 6);
          const receiptId = `rec-upg-${stamp}-${rand}`;
          const itemId = `li-upg-${stamp}-${rand}`;
          const historyId = `hist-upg-${stamp}-${rand}`;
          const nowIso = new Date().toISOString();
          const approvedBy = preview.discountKwd > 0 ? actor.fullNameEn : null;

          const snapshotObj = sRow
            ? {
                gymNameEn: sRow.GYM_NAME_EN,
                gymNameAr: sRow.GYM_NAME_AR,
                taglineEn: sRow.TAGLINE_EN,
                taglineAr: sRow.TAGLINE_AR,
                logoUrl: sRow.LOGO_URL,
                logoBackdrop: sRow.LOGO_BACKDROP || 'dark',
                addressEn: sRow.ADDRESS_EN,
                addressAr: sRow.ADDRESS_AR,
                phone: sRow.PHONE,
                email: sRow.EMAIL,
                website: sRow.WEBSITE,
                instagram: sRow.INSTAGRAM || undefined,
                operatingHoursEn: sRow.OPERATING_HOURS_EN || undefined,
                operatingHoursAr: sRow.OPERATING_HOURS_AR || undefined,
                crNumber: sRow.CR_NUMBER,
                termsEn: sRow.TERMS_EN,
                termsAr: sRow.TERMS_AR,
                signatureName: sRow.SIGNATURE_NAME,
                stampLabel: sRow.STAMP_LABEL,
                showStamp: Number(sRow.SHOW_STAMP) === 1,
                receiptFooterEn: sRow.RECEIPT_FOOTER_EN,
                receiptFooterAr: sRow.RECEIPT_FOOTER_AR,
              }
            : {};

          await conn.execute(
            `UPDATE members
                SET plan_id = :newPlanId,
                    start_date = :profileStartDate,
                    end_date = :profileEndDate,
                    status = 'active',
                    frozen_at = NULL,
                    gate_sync_pending = 1
              WHERE id = :id`,
            {
              newPlanId: newPlan.id,
              profileStartDate: preview.profileStartDate,
              profileEndDate: preview.profileEndDate,
              id: memberObj.id,
            },
            { autoCommit: false }
          );

          await conn.execute(
            `INSERT INTO receipts (
               id, receipt_number, created_at, member_id, visitor_id, purpose, linked_entity_id,
               idempotency_key, member_name_en, member_name_ar, member_code, member_phone,
               member_gender, membership_start_date, membership_end_date, subtotal_kwd, discount_kwd,
               discount_reason, approved_by, remarks, tax_rate_percent, tax_amount_kwd, locker_deposit_kwd,
               grand_total_kwd, paid_amount_kwd, payment_method, cash_kwd, knet_kwd, card_kwd,
               bank_transfer_kwd, status, format, created_by_role, created_by_name, gym_snapshot_json, knet_card_brand
             ) VALUES (
               :id, :receiptNumber, :createdAt, :memberId, NULL, 'upgrade', :linkedEntityId,
               :idempotencyKey, :memberNameEn, :memberNameAr, :memberCode, :memberPhone,
               :memberGender, :membershipStartDate, :membershipEndDate, :subtotalKwd, :discountKwd,
               :discountReason, :approvedBy, :remarks, :taxRatePercent, :taxAmountKwd, 0,
               :grandTotalKwd, :paidAmountKwd, :paymentMethod, :cashKwd, :knetKwd, :cardKwd,
               :bankTransferKwd, 'PAID', :format, :createdByRole, :createdByName, :gymSnapshotJson, :knetCardBrand
             )`,
            {
              id: receiptId,
              receiptNumber: nextRecNum,
              createdAt: nowIso,
              memberId: memberObj.id,
              linkedEntityId: memberObj.id,
              idempotencyKey: body.idempotencyKey,
              memberNameEn: memberObj.fullNameEn,
              memberNameAr: memberObj.fullNameAr,
              memberCode: memberObj.memberCode,
              memberPhone: memberObj.phone,
              memberGender: memberObj.gender,
              membershipStartDate: preview.upgradeStartDate,
              membershipEndDate: preview.upgradeEndDate,
              subtotalKwd: preview.grossPriceKwd,
              discountKwd: preview.discountKwd,
              discountReason: body.discountReason || null,
              approvedBy,
              remarks: body.remarks || body.note || null,
              taxRatePercent: liveTaxRate,
              taxAmountKwd: preview.taxAmountKwd,
              grandTotalKwd: preview.finalPayableKwd,
              paidAmountKwd: preview.finalPayableKwd,
              paymentMethod: body.paymentMethod,
              cashKwd: bd.cashKwd,
              knetKwd: bd.knetKwd,
              cardKwd: bd.cardKwd,
              bankTransferKwd: bd.bankTransferKwd,
              format: body.format,
              createdByRole: actor.role,
              createdByName: actor.fullNameEn,
              gymSnapshotJson: JSON.stringify(snapshotObj),
              knetCardBrand: bd.knetKwd > 0 ? body.knetCardBrand ?? null : null,
            },
            { autoCommit: false }
          );

          await conn.execute(
            `INSERT INTO receipt_items (
               id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd, inventory_item_id
             ) VALUES (
               :id, :receiptId, 'membership', :descriptionEn, :descriptionAr, 1, :unitPriceKwd, NULL
             )`,
            {
              id: itemId,
              receiptId,
              descriptionEn: `Plan Upgrade · ${newPlan.nameEn} (${preview.upgradeStartDate} → ${preview.upgradeEndDate})`,
              descriptionAr: `ترقية باقة · ${newPlan.nameAr} (${preview.upgradeStartDate} ← ${preview.upgradeEndDate})`,
              unitPriceKwd: preview.grossPriceKwd,
            },
            { autoCommit: false }
          );

          const historyEntry = {
            id: historyId,
            memberId: memberObj.id,
            action: 'upgrade' as const,
            oldPlanId: preview.oldPlanId,
            oldPlanNameEn: preview.oldPlanNameEn,
            oldPlanNameAr: preview.oldPlanNameAr,
            newPlanId: preview.newPlanId,
            newPlanNameEn: preview.newPlanNameEn,
            newPlanNameAr: preview.newPlanNameAr,
            oldStartDate: preview.oldStartDate,
            oldEndDate: preview.oldEndDate,
            newStartDate: preview.upgradeStartDate,
            newEndDate: preview.upgradeEndDate,
            durationLabelEn: preview.durationLabelEn,
            durationLabelAr: preview.durationLabelAr,
            bonusDaysIncluded: preview.bonusDaysIncluded,
            grossKwd: preview.grossPriceKwd,
            discountKwd: preview.discountKwd,
            netKwd: preview.finalPayableKwd,
            receiptId,
            receiptNumber: nextRecNum,
            performedByName: actor.fullNameEn,
            performedByRole: actor.role,
            timestamp: nowIso,
            note: body.note || undefined,
          };

          await conn.execute(
            `INSERT INTO membership_history (
               id, member_id, action, old_plan_id, old_plan_name_en, old_plan_name_ar,
               new_plan_id, new_plan_name_en, new_plan_name_ar, old_start_date, old_end_date,
               new_start_date, new_end_date, duration_label_en, duration_label_ar,
               bonus_days_included, gross_kwd, discount_kwd, net_kwd, receipt_id,
               receipt_number, performed_by_name, performed_by_role, event_timestamp, note
             ) VALUES (
               :id, :memberId, :action, :oldPlanId, :oldPlanNameEn, :oldPlanNameAr,
               :newPlanId, :newPlanNameEn, :newPlanNameAr, :oldStartDate, :oldEndDate,
               :newStartDate, :newEndDate, :durationLabelEn, :durationLabelAr,
               :bonusDaysIncluded, :grossKwd, :discountKwd, :netKwd, :receiptId,
               :receiptNumber, :performedByName, :performedByRole, :eventTimestamp, :note
             )`,
            {
              id: historyEntry.id,
              memberId: historyEntry.memberId,
              action: historyEntry.action,
              oldPlanId: historyEntry.oldPlanId || null,
              oldPlanNameEn: historyEntry.oldPlanNameEn || null,
              oldPlanNameAr: historyEntry.oldPlanNameAr || null,
              newPlanId: historyEntry.newPlanId,
              newPlanNameEn: historyEntry.newPlanNameEn,
              newPlanNameAr: historyEntry.newPlanNameAr,
              oldStartDate: historyEntry.oldStartDate || null,
              oldEndDate: historyEntry.oldEndDate || null,
              newStartDate: historyEntry.newStartDate,
              newEndDate: historyEntry.newEndDate,
              durationLabelEn: historyEntry.durationLabelEn,
              durationLabelAr: historyEntry.durationLabelAr,
              bonusDaysIncluded: historyEntry.bonusDaysIncluded,
              grossKwd: historyEntry.grossKwd,
              discountKwd: historyEntry.discountKwd,
              netKwd: historyEntry.netKwd,
              receiptId,
              receiptNumber: nextRecNum,
              performedByName: actor.fullNameEn,
              performedByRole: actor.role,
              eventTimestamp: nowIso,
              note: body.note || null,
            },
            { autoCommit: false }
          );

          await conn.commit();

          const [updatedMemRes, fullHistRes] = await Promise.all([
            conn.execute<Record<string, unknown>>(
              `SELECT * FROM members WHERE id = :id FETCH FIRST 1 ROWS ONLY`,
              { id: memberObj.id }
            ),
            conn.execute<Record<string, unknown>>(
              `SELECT * FROM (${membershipHistoryRows}) WHERE member_id = :id ORDER BY event_timestamp ASC`,
              { id: memberObj.id }
            ),
          ]);
          const fullHistory = (fullHistRes.rows || []).map(mapMembershipHistoryRow);
          const updatedMember = updatedMemRes.rows?.[0]
            ? sanitizeMemberForRequest(mapMemberRow(updatedMemRes.rows[0], fullHistory), req)
            : undefined;

          const receipt = {
            id: receiptId,
            receiptNumber: nextRecNum,
            createdAt: nowIso,
            memberId: memberObj.id,
            purpose: 'upgrade' as const,
            linkedEntityId: memberObj.id,
            idempotencyKey: body.idempotencyKey,
            memberNameEn: memberObj.fullNameEn,
            memberNameAr: memberObj.fullNameAr,
            memberCode: memberObj.memberCode,
            memberPhone: memberObj.phone,
            memberGender: memberObj.gender,
            membershipStartDate: preview.upgradeStartDate,
            membershipEndDate: preview.upgradeEndDate,
            items: [
              {
                id: itemId,
                category: 'membership' as const,
                descriptionEn: `Plan Upgrade · ${newPlan.nameEn} (${preview.upgradeStartDate} → ${preview.upgradeEndDate})`,
                descriptionAr: `ترقية باقة · ${newPlan.nameAr} (${preview.upgradeStartDate} ← ${preview.upgradeEndDate})`,
                quantity: 1,
                unitPriceKwd: preview.grossPriceKwd,
              },
            ],
            subtotalKwd: preview.grossPriceKwd,
            discountKwd: preview.discountKwd,
            discountReason: body.discountReason || undefined,
            approvedBy: approvedBy || undefined,
            remarks: body.remarks || body.note || undefined,
            taxRatePercent: liveTaxRate,
            taxAmountKwd: preview.taxAmountKwd,
            lockerDepositKwd: 0,
            grandTotalKwd: preview.finalPayableKwd,
            paidAmountKwd: preview.finalPayableKwd,
            paymentMethod: body.paymentMethod,
            paymentBreakdown: bd,
            knetCardBrand: bd.knetKwd > 0 ? body.knetCardBrand : undefined,
            status: 'PAID' as const,
            format: body.format,
            createdByRole: actor.role,
            createdByName: actor.fullNameEn,
            gymSnapshot: snapshotObj,
          };

          return {
            ok: true as const,
            idempotentReplay: false,
            data: { member: updatedMember, receipt, historyEntry },
          };
        });

        if ('errorStatus' in result && result.errorStatus) {
          res.status(result.errorStatus).json({
            ok: false,
            error: result.errorCode,
            message: 'message' in result ? result.message : undefined,
          });
          return;
        }

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'MEMBER_PLAN_UPGRADED',
          targetType: 'member',
          targetId: req.params.id,
          ipAddress: req.ip,
          outcome: 'SUCCESS',
          details: `plan=${body.newPlanId} replay=${result.idempotentReplay}`,
        });

        res.status(result.idempotentReplay ? 200 : 201).json(result);
      } catch {
        res.status(500).json({ ok: false, error: 'MEMBER_UPGRADE_FAILED' });
      }
    })
  );

  router.post(
    '/members/bulk',
    requireAuth,
    requireCsrf,
    requireSection('members'),
    asyncHandler(async (req, res) => {
      const parsed = bulkMembersSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const rows = parsed.data.members;
      if (rows.length === 0) {
        res.json({ ok: true, count: 0 });
        return;
      }
      try {
        await withConnection(async (conn) => {
          for (const m of rows) {
            await conn.execute(
              `MERGE INTO members dst
               USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
               WHEN MATCHED THEN UPDATE SET
                 member_code = :memberCode, full_name_en = :fullNameEn, full_name_ar = :fullNameAr,
                 phone = :phone, civil_id = :civilId, dob = :dob, occupation = :occupation,
                 address = :address, nationality = :nationality, gender = :gender,
                 emergency_contact = :emergencyContact, plan_id = :planId,
                 start_date = :startDate, end_date = :endDate, status = :status,
                 freeze_days_used = :freezeDaysUsed, zkteco_pin = :zktecoPin,
                 referral_source = :referralSource, referral_details = :referralDetails
               WHEN NOT MATCHED THEN INSERT (
                 id, member_code, full_name_en, full_name_ar, phone, civil_id, dob, occupation,
                 address, nationality, gender, emergency_contact, plan_id, start_date, end_date,
                 status, freeze_days_used, zkteco_pin, face_enrolled, referral_source,
                 referral_details, created_at
               ) VALUES (
                 :id, :memberCode, :fullNameEn, :fullNameAr, :phone, :civilId, :dob, :occupation,
                 :address, :nationality, :gender, :emergencyContact, :planId, :startDate, :endDate,
                 :status, :freezeDaysUsed, :zktecoPin, :faceEnrolled, :referralSource,
                 :referralDetails, :createdAt
               )`,
              {
                id: m.id,
                memberCode: m.memberCode,
                fullNameEn: m.fullNameEn,
                fullNameAr: m.fullNameAr,
                phone: m.phone,
                civilId: m.civilId || null,
                dob: m.dob || null,
                occupation: m.occupation || null,
                address: m.address || null,
                nationality: m.nationality || null,
                gender: m.gender,
                emergencyContact: m.emergencyContact || null,
                planId: m.planId || null,
                startDate: m.startDate,
                endDate: m.endDate,
                status: !m.planId && m.status !== 'cancelled' ? 'expired' : m.status,
                freezeDaysUsed: m.freezeDaysUsed,
                zktecoPin: m.zktecoPin || m.memberCode,
                faceEnrolled: m.faceEnrolled === false ? 0 : 1,
                referralSource: m.referralSource || 'walk_in',
                referralDetails: m.referralDetails || null,
                createdAt: m.createdAt || new Date().toISOString().slice(0, 10),
              },
              { autoCommit: false }
            );
          }
          await conn.commit();
        });
        res.status(201).json({ ok: true, count: rows.length });
      } catch (error) {
        if (error instanceof Error && error.message.includes('ORA-00001')) {
          res.status(409).json({ ok: false, error: 'DUPLICATE_MEMBER_IDENTIFIER', message: 'The import contains an existing member identifier.' });
          return;
        }
        res.status(500).json({ ok: false, error: 'MEMBERS_BULK_FAILED' });
      }
    })
  );

  router.delete(
    '/members/:id',
    requireAuth,
    requireCsrf,
    requireSection('members'),
    requireRoles('master_key', 'admin', 'manager'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const id = req.params.id;
      try {
        await withConnection(async (conn) => {
          await conn.execute('SELECT id FROM members WHERE id = :id FOR UPDATE', { id });
          await conn.execute(
            `UPDATE lockers
                SET status = 'available', assigned_member_id = NULL, start_date = NULL, end_date = NULL,
                    plan_id = NULL, plan_name_en = NULL, plan_name_ar = NULL, receipt_id = NULL, receipt_number = NULL
              WHERE assigned_member_id = :id`,
            { id },
            { autoCommit: false }
          );
          await conn.execute(`DELETE FROM members WHERE id = :id`, { id }, { autoCommit: false });
          await conn.commit();
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'MEMBER_DELETE_FAILED' });
      }
    })
  );

  // Membership Plans
  router.get('/plans', requireAuth, asyncHandler(async (_req, res) => {
    if (!ensureOracleAvailable(res)) return;
    try {
      const rows = await withConnection(async (conn) => {
        await ensureModules123OracleSchema(conn);
        const result = await conn.execute<Record<string, unknown>>(
          `SELECT * FROM membership_plans ORDER BY price_kwd ASC`
        );
        return (result.rows || []).map(mapPlanRow);
      });
      res.json({ ok: true, data: rows });
    } catch {
      res.status(500).json({ ok: false, error: 'PLANS_FETCH_FAILED' });
    }
  }));

  router.post('/plans', requireAuth, requireCsrf, requireSection('plans'), asyncHandler(async (req, res) => {
    const parsed = planSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    if (!ensureOracleAvailable(res)) return;
    const p = parsed.data;
    try {
      await withConnection(async (conn) => {
        await ensureModules123OracleSchema(conn);
        await conn.execute(
          `MERGE INTO membership_plans dst
           USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
           WHEN MATCHED THEN UPDATE SET
             name_en = :nameEn, name_ar = :nameAr, duration_days = :durationDays,
             duration_unit = :durationUnit, duration_months = :durationMonths,
             bonus_days = :bonusDays, offer_category = :offerCategory,
             badge_en = :badgeEn, badge_ar = :badgeAr, price_kwd = :priceKwd,
             freeze_days_allowed = :freezeDaysAllowed,
             features_en_json = :featuresEnJson, features_ar_json = :featuresArJson,
             gender_eligibility = :genderEligibility, is_active = :isActive, is_vip = :isVip
           WHEN NOT MATCHED THEN INSERT (
             id, name_en, name_ar, duration_days, duration_unit, duration_months, bonus_days, offer_category,
             badge_en, badge_ar, price_kwd, freeze_days_allowed,
             features_en_json, features_ar_json, gender_eligibility, is_active, is_vip
           ) VALUES (
             :id, :nameEn, :nameAr, :durationDays, :durationUnit, :durationMonths, :bonusDays, :offerCategory,
             :badgeEn, :badgeAr, :priceKwd, :freezeDaysAllowed,
             :featuresEnJson, :featuresArJson, :genderEligibility, :isActive, :isVip
           )`,
          {
            id: p.id,
            nameEn: p.nameEn,
            nameAr: p.nameAr,
            durationDays: p.durationDays,
            durationUnit: p.durationUnit ?? 'days',
            durationMonths: p.durationMonths ?? null,
            bonusDays: p.bonusDays,
            offerCategory: p.offerCategory,
            badgeEn: p.badgeEn || null,
            badgeAr: p.badgeAr || null,
            priceKwd: p.priceKwd,
            freezeDaysAllowed: p.freezeDaysAllowed,
            featuresEnJson: JSON.stringify(p.featuresEn),
            featuresArJson: JSON.stringify(p.featuresAr),
            genderEligibility: p.genderEligibility,
            isActive: p.isActive ? 1 : 0,
            isVip: p.isVip ? 1 : 0,
          },
          { autoCommit: true }
        );
      });
      res.status(201).json({ ok: true, data: p });
    } catch {
      res.status(500).json({ ok: false, error: 'PLAN_SAVE_FAILED' });
    }
  }));

  router.delete(
    '/plans/:id',
    requireAuth,
    requireCsrf,
    requireSection('plans'),
    requireRoles('master_key', 'admin', 'manager'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `DELETE FROM membership_plans WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'PLAN_DELETE_FAILED' });
      }
    })
  );

  // Attendance
  router.get('/attendance', requireAuth, requireSection('attendance'), asyncHandler(async (_req, res) => {
    if (!ensureOracleAvailable(res)) return;
    try {
      const rows = await withConnection(async (conn) => {
        const result = await conn.execute<Record<string, unknown>>(
          `SELECT * FROM attendance_records ORDER BY attendance_date DESC, check_in_time DESC`
        );
        return (result.rows || []).map(mapAttendanceRow);
      });
      res.json({ ok: true, data: rows });
    } catch {
      res.status(500).json({ ok: false, error: 'ATTENDANCE_FETCH_FAILED' });
    }
  }));

  // Module 4: Attendance is strictly read-only for staff; only trusted gate ingestion writes events.
  router.post(
    '/attendance',
    requireAuth,
    requireCsrf,
    requireSection('attendance'),
    asyncHandler(async (req, res) => {
      const actor = req.authUser!;
      await recordStaffActivity({
        staffUserId: actor.id,
        staffName: actor.fullNameEn,
        staffRole: actor.role,
        module: 'attendance',
        action: 'ATTENDANCE_MANUAL_WRITE_DENIED',
        targetType: 'attendance',
        result: 'denied',
        summary: 'Blocked manual attendance add/edit request (Attendance is read-only in GymOS)',
      });
      res.status(403).json({
        ok: false,
        error: 'READ_ONLY_ATTENDANCE',
        message: 'Attendance records are read-only and managed exclusively by trusted gate ingestion.',
      });
    })
  );

  router.delete(
    '/attendance/:id',
    requireAuth,
    requireCsrf,
    requireSection('attendance'),
    asyncHandler(async (req, res) => {
      const actor = req.authUser!;
      await recordStaffActivity({
        staffUserId: actor.id,
        staffName: actor.fullNameEn,
        staffRole: actor.role,
        module: 'attendance',
        action: 'ATTENDANCE_DELETE_DENIED',
        targetType: 'attendance',
        targetId: req.params.id,
        result: 'denied',
        summary: `Blocked manual deletion of attendance record ${req.params.id} (Attendance is read-only)`,
      });
      res.status(403).json({
        ok: false,
        error: 'READ_ONLY_ATTENDANCE',
        message: 'Attendance records are read-only and cannot be deleted.',
      });
    })
  );

  // Billing Receipts — Server-recalculated totals, validated manual discounts, idempotency, atomic inventory lock
  router.get('/billing/receipts', requireAuth, requireSection('billing'), asyncHandler(async (_req, res) => {
    if (!ensureOracleAvailable(res)) return;
    try {
      const data = await withConnection(async (conn) => {
        await ensureModules123OracleSchema(conn);
        const recRes = await conn.execute<Record<string, unknown>>(
          `SELECT * FROM receipts ORDER BY created_at DESC`
        );
        const itemsRes = await conn.execute<Record<string, unknown>>(`SELECT * FROM receipt_items`);
        const itemsByReceipt = new Map<string, unknown[]>();
        for (const it of itemsRes.rows || []) {
          const rid = String(it.RECEIPT_ID);
          const list = itemsByReceipt.get(rid) || [];
          list.push({
            id: it.ID,
            category: it.CATEGORY,
            descriptionEn: it.DESCRIPTION_EN,
            descriptionAr: it.DESCRIPTION_AR,
            quantity: Number(it.QUANTITY),
            unitPriceKwd: Number(it.UNIT_PRICE_KWD),
            inventoryItemId: it.INVENTORY_ITEM_ID || undefined,
          });
          itemsByReceipt.set(rid, list);
        }

        return (recRes.rows || []).map((r) => mapReceiptRow(r, itemsByReceipt));
      });
      res.json({ ok: true, data });
    } catch {
      res.status(500).json({ ok: false, error: 'RECEIPTS_FETCH_FAILED' });
    }
  }));

  router.post(
    '/billing/receipts',
    requireAuth,
    requireCsrf,
    requireSection('billing'),
    asyncHandler(async (req, res) => {
      const parsed = receiptSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const { membershipPlanId, ...r } = parsed.data;
      const actor = req.authUser!;

      try {
        const result = await withConnection(async (conn) => {
          await ensureModules123OracleSchema(conn);

          if (r.idempotencyKey) {
            const idemRes = await conn.execute<Record<string, unknown>>(
              `SELECT * FROM receipts WHERE idempotency_key = :ikey`,
              { ikey: r.idempotencyKey }
            );
            const previous = idemRes.rows?.[0];
            if (previous && String(previous.ID) !== r.id) {
              if (!membershipPlanId || String(previous.MEMBER_ID ?? '') !== r.memberId ||
                  String(previous.VISITOR_ID ?? '') !== (r.visitorId ?? '') ||
                  previous.PURPOSE !== (r.purpose ?? null) ||
                  String(previous.LINKED_ENTITY_ID ?? '') !== membershipPlanId) {
                return { errorStatus: 409 as const, errorCode: 'IDEMPOTENCY_CONFLICT' };
              }
              const id = String(previous.ID);
              const oldItems = await conn.execute<Record<string, unknown>>(
                'SELECT * FROM receipt_items WHERE receipt_id = :id', { id }
              );
              const rows = (oldItems.rows ?? []).map((item) => ({
                id: item.ID, category: item.CATEGORY, descriptionEn: item.DESCRIPTION_EN,
                descriptionAr: item.DESCRIPTION_AR, quantity: Number(item.QUANTITY),
                unitPriceKwd: Number(item.UNIT_PRICE_KWD), inventoryItemId: item.INVENTORY_ITEM_ID ?? undefined,
              }));
              return { ok: true as const, idempotentReplay: true, data: mapReceiptRow(previous, new Map([[id, rows]])) };
            }
          }

          const existingRes = await conn.execute<Record<string, unknown>>(
            `SELECT * FROM receipts WHERE id = :id FOR UPDATE`,
            { id: r.id }
          );
          const existing = existingRes.rows?.[0];
          if (existing) {
            if (existing.STATUS === 'CANCELLED' && r.status !== 'CANCELLED') {
              return { errorStatus: 409 as const, errorCode: 'RECEIPT_CANCELLED_IMMUTABLE' };
            }

            const itemsRes = await conn.execute<Record<string, unknown>>(
              `SELECT * FROM receipt_items WHERE receipt_id = :id`, { id: r.id }
            );
            const oldItems = (itemsRes.rows ?? []).map((item) => ({
              id: item.ID, category: item.CATEGORY,
              descriptionEn: item.DESCRIPTION_EN, descriptionAr: item.DESCRIPTION_AR,
              quantity: Number(item.QUANTITY), unitPriceKwd: Number(item.UNIT_PRICE_KWD),
              inventoryItemId: item.INVENTORY_ITEM_ID ? String(item.INVENTORY_ITEM_ID) : undefined,
            }));
            const cancelling = existing.STATUS === 'PAID' && r.status === 'CANCELLED';
            if (cancelling) {
              if (!['master_key', 'admin', 'manager'].includes(actor.role)) {
                return { errorStatus: 403 as const, errorCode: 'FORBIDDEN' };
              }
              if (Number(existing.INVENTORY_POSTED) === 1) {
                for (const [inventoryId, quantity] of aggregateStockItems(oldItems)) {
                  await conn.execute(
                    `UPDATE inventory_items SET stock = stock + :quantity WHERE id = :id`,
                    { id: inventoryId, quantity }
                  );
                }
              }
            }

            await conn.execute(
              `UPDATE receipts SET status = :status, format = :format, remarks = :remarks WHERE id = :id`,
              { id: r.id, status: r.status, format: r.format, remarks: r.remarks ?? null },
            );
            await conn.commit();
            const stored = { ...existing, STATUS: r.status, FORMAT: r.format, REMARKS: r.remarks };
            return {
              ok: true as const, idempotentReplay: true,
              data: mapReceiptRow(stored, new Map([[r.id, oldItems]])),
            };
          }

          if (r.visitorId || r.purpose === 'visitor_pass' || r.purpose === 'academy_program' ||
              r.items.some((item) => item.category === 'academy')) {
            return { errorStatus: 409 as const, errorCode: 'USE_OPERATIONS_DESK' };
          }
          if (isBookingReceipt({ purpose: r.purpose ?? undefined, items: r.items })) {
            return { errorStatus: 409 as const, errorCode: 'USE_BOOKING' };
          }
          if (r.status !== 'PAID') {
            return { errorStatus: 400 as const, errorCode: 'INVALID_RECEIPT_STATUS' };
          }

          const dupRes = await conn.execute<Record<string, unknown>>(
            `SELECT id FROM receipts WHERE receipt_number = :num FETCH FIRST 1 ROWS ONLY`,
            { num: r.receiptNumber }
          );
          if (dupRes.rows?.length) {
            return { errorStatus: 409 as const, errorCode: 'DUPLICATE_RECEIPT_NUMBER' };
          }

          // Load live server tax rate and discount threshold
          const settingsRes = await conn.execute<Record<string, unknown>>(
            `SELECT tax_rate_percent, max_discount_percent FROM gym_settings WHERE id = 'default'`
          );
          const liveTaxRate = Number(settingsRes.rows?.[0]?.TAX_RATE_PERCENT ?? r.taxRatePercent ?? 0);
          const liveMaxDiscount = Number(settingsRes.rows?.[0]?.MAX_DISCOUNT_PERCENT ?? 100);

          let membership: {
            member: Member;
            plan: ReturnType<typeof mapPlanRow>;
            period: ReturnType<typeof membershipReceiptPeriod>;
          } | undefined;
          if (membershipPlanId) {
            const memberRow = (await conn.execute<Record<string, unknown>>(
              'SELECT * FROM members WHERE id = :id FOR UPDATE', { id: r.memberId }
            )).rows?.[0];
            const planRow = (await conn.execute<Record<string, unknown>>(
              'SELECT * FROM membership_plans WHERE id = :id AND is_active = 1', { id: membershipPlanId }
            )).rows?.[0];
            if (!memberRow || !planRow || r.visitorId || r.lockerDepositKwd !== 0) {
              return { errorStatus: 400 as const, errorCode: 'INVALID_MEMBERSHIP_PLAN' };
            }
            const member = mapMemberRow(memberRow) as Member;
            const plan = mapPlanRow(planRow);
            if (member.status === 'frozen') {
              return { errorStatus: 409 as const, errorCode: 'MEMBERSHIP_FROZEN' };
            }
            if ((plan.genderEligibility !== 'both' && plan.genderEligibility !== member.gender) ||
                membershipReceiptPurpose(member, plan.id) !== r.purpose) {
              return { errorStatus: 409 as const, errorCode: 'MEMBERSHIP_CHANGED' };
            }
            const period = membershipReceiptPeriod(member, plan, getKuwaitTodayIso());
            if (r.membershipStartDate !== period.startDate || r.membershipEndDate !== period.endDate) {
              return { errorStatus: 409 as const, errorCode: 'MEMBERSHIP_PERIOD_CHANGED' };
            }
            membership = { member, plan, period };
            r.linkedEntityId = plan.id;
            r.memberNameEn = member.fullNameEn;
            r.memberNameAr = member.fullNameAr;
            r.memberCode = member.memberCode;
            r.memberPhone = member.phone;
            r.memberGender = member.gender;
            r.createdAt = new Date().toISOString();
            r.items = [{
              id: r.items[0].id, category: 'membership', descriptionEn: plan.nameEn, descriptionAr: plan.nameAr,
              quantity: 1, unitPriceKwd: plan.priceKwd,
            }];
          }

          const stockItems = aggregateStockItems(r.items);
          const prices = new Map<string, number>();
          for (const [inventoryId, quantity] of stockItems) {
            const result = await conn.execute<Record<string, unknown>>(
              `SELECT selling_price_kwd, stock FROM inventory_items
                WHERE id = :id AND is_active = 1 FOR UPDATE`,
              { id: inventoryId }
            );
            const row = result.rows?.[0];
            if (!row) return { errorStatus: 400 as const, errorCode: 'INVALID_INVENTORY_ITEM' };
            if (Number(row.STOCK) < quantity) {
              return { errorStatus: 409 as const, errorCode: 'INSUFFICIENT_STOCK' };
            }
            prices.set(inventoryId, Number(row.SELLING_PRICE_KWD));
          }

          const resolvedItems = r.items.map((item) => ({
            ...item,
            unitPriceKwd: roundKwd(item.inventoryItemId ? prices.get(item.inventoryItemId)! : item.unitPriceKwd),
          }));

          const subtotalKwd = roundKwd(
            resolvedItems.reduce((sum, it) => sum + it.quantity * it.unitPriceKwd, 0)
          );
          const discCheck = validateManualDiscount({
            grossKwd: subtotalKwd,
            discountKwd: r.discountKwd ?? 0,
            maxDiscountPercent: liveMaxDiscount,
          });
          if (!discCheck.ok) {
            return {
              errorStatus: 400 as const,
              errorCode: discCheck.errorCode || 'INVALID_DISCOUNT',
            };
          }
          const discountKwd = discCheck.cleanDiscountKwd;
          const discountReason = discountKwd > 0 ? r.discountReason || null : null;
          const approvedBy = discountKwd > 0 ? actor.fullNameEn : null;
          const afterDiscount = roundKwd(Math.max(0, subtotalKwd - discountKwd));
          const taxAmountKwd = roundKwd(afterDiscount * (Math.max(0, liveTaxRate) / 100));
          const lockerDepositKwd = roundKwd(r.lockerDepositKwd || 0);
          const grandTotalKwd = roundKwd(afterDiscount + taxAmountKwd + lockerDepositKwd);
          const paidAmountKwd = grandTotalKwd;

          const bd = r.paymentBreakdown ?? {
            cashKwd: r.paymentMethod === 'cash' ? grandTotalKwd : 0,
            knetKwd: r.paymentMethod === 'knet' || r.paymentMethod === 'split' ? grandTotalKwd : 0,
            cardKwd: r.paymentMethod === 'card' ? grandTotalKwd : 0,
            bankTransferKwd: r.paymentMethod === 'bank_transfer' ? grandTotalKwd : 0,
          };

          const checkBd = validatePaymentBreakdown(grandTotalKwd, bd);
          if (!checkBd.valid) {
            return { errorStatus: 400 as const, errorCode: 'PAYMENT_MISMATCH' };
          }

          if (r.knetCardBrand && bd.knetKwd <= 0) {
            return { errorStatus: 400 as const, errorCode: 'KNET_BRAND_WITHOUT_KNET_PAYMENT' };
          }

          const methods = (await readPaymentMethods(conn, true)).filter((method) =>
            canUserUsePaymentMethod(method, actor)
          );
          const selectedId = r.paymentMethodId || r.paymentMethodConfigId;
          const selected = selectedId ? methods.find((method) => method.id === selectedId) : undefined;
          const usedBuckets = [
            ['cash', bd.cashKwd], ['knet', bd.knetKwd],
            ['card', bd.cardKwd], ['bank_transfer', bd.bankTransferKwd],
          ] as const;
          const allowed = selectedId === undefined || selectedId === null || Boolean(selected);
          const bucketsAuthorized = usedBuckets.every(([bucket, amount]) =>
            amount === 0 || methods.some((method) => method.channelBucket === bucket)
          );
          const selectedMatches = !selected || r.paymentMethod === 'split' || selected.channelBucket === r.paymentMethod;
          const methodMatchesBreakdown = r.paymentMethod === 'split' ||
            usedBuckets.every(([bucket, amount]) => amount === 0 || bucket === r.paymentMethod);
          if (!allowed || !bucketsAuthorized || !selectedMatches || !methodMatchesBreakdown) {
            return { errorStatus: 403 as const, errorCode: 'PAYMENT_METHOD_FORBIDDEN' };
          }

          await writeReceipt(conn, {
            ...r, items: resolvedItems as Receipt['items'], subtotalKwd, discountKwd,
            visitorId: r.visitorId ?? undefined,
            membershipStartDate: r.membershipStartDate ?? undefined,
            membershipEndDate: r.membershipEndDate ?? undefined, remarks: r.remarks ?? undefined,
            discountReason: discountReason ?? undefined, approvedBy: approvedBy ?? undefined,
            taxRatePercent: liveTaxRate, taxAmountKwd, lockerDepositKwd, grandTotalKwd, paidAmountKwd,
            paymentBreakdown: bd, paymentMethodId: selected?.id, paymentMethodLabelEn: selected?.nameEn,
            paymentMethodLabelAr: selected?.nameAr, createdByRole: actor.role, createdByName: actor.fullNameEn,
            gymSnapshot: r.gymSnapshot ?? {},
          }, stockItems.length > 0);

          for (const [inventoryId, quantity] of stockItems) {
            await conn.execute(
              `UPDATE inventory_items SET stock = stock - :quantity WHERE id = :id`,
              { id: inventoryId, quantity },
            );
          }

          let billingMember: ReturnType<typeof mapMemberRow> | undefined;
          if (membership) {
            const { member, plan, period } = membership;
            await updateCoverage(conn, member.id, {
              planId: plan.id, startDate: period.profileStart, endDate: period.profileEnd,
              status: 'active', freezeDaysUsed: member.freezeDaysUsed,
            });
            await conn.execute(
              `INSERT INTO membership_history (
                id, member_id, action, old_plan_id, old_plan_name_en, old_plan_name_ar, old_start_date, old_end_date,
                new_plan_id, new_plan_name_en, new_plan_name_ar, new_start_date, new_end_date,
                duration_label_en, duration_label_ar, bonus_days_included, gross_kwd, discount_kwd, net_kwd,
                receipt_id, receipt_number, performed_by_name, performed_by_role, event_timestamp
              ) VALUES (
                :id, :memberId, :action, :oldPlanId,
                (SELECT name_en FROM membership_plans WHERE id = :oldPlanId),
                (SELECT name_ar FROM membership_plans WHERE id = :oldPlanId),
                :oldStartDate, :oldEndDate, :planId, :planNameEn, :planNameAr, :startDate, :endDate,
                :durationEn, :durationAr, :bonusDays, :grossKwd, :discountKwd, :netKwd, :receiptId, :receiptNumber,
                :actorName, :actorRole, :createdAt
              )`,
              {
                id: crypto.randomUUID(), memberId: member.id,
                action: r.purpose === 'membership' ? 'initial_purchase' : r.purpose,
                oldPlanId: member.planId || null, oldStartDate: member.planId ? member.startDate : null,
                oldEndDate: member.planId ? member.endDate : null,
                planId: plan.id, planNameEn: plan.nameEn, planNameAr: plan.nameAr,
                startDate: period.startDate, endDate: period.endDate,
                durationEn: period.durationLabelEn, durationAr: period.durationLabelAr, bonusDays: plan.bonusDays,
                grossKwd: subtotalKwd, discountKwd, netKwd: grandTotalKwd, receiptId: r.id, receiptNumber: r.receiptNumber,
                actorName: actor.fullNameEn, actorRole: actor.role, createdAt: r.createdAt,
              }
            );
            const updated = (await conn.execute<Record<string, unknown>>(
              'SELECT * FROM members WHERE id = :id', { id: member.id }
            )).rows![0];
            const history = await conn.execute<Record<string, unknown>>(
              `SELECT * FROM (${membershipHistoryRows}) WHERE member_id = :id ORDER BY event_timestamp ASC`, { id: member.id }
            );
            billingMember = mapMemberRow(updated, (history.rows ?? []).map(mapMembershipHistoryRow));
          }

          await conn.commit();
          return {
            ok: true as const,
            idempotentReplay: false,
            data: {
              ...r,
              billingMember: billingMember ? sanitizeMemberForRequest(billingMember, req) : undefined,
              subtotalKwd,
              discountKwd,
              discountReason: discountReason || undefined,
              approvedBy: approvedBy || undefined,
              remarks: r.remarks || undefined,
              taxRatePercent: liveTaxRate,
              taxAmountKwd,
              lockerDepositKwd,
              grandTotalKwd,
              paidAmountKwd,
              paymentBreakdown: bd,
              paymentMethodId: selected?.id,
              paymentMethodLabelEn: selected?.nameEn,
              paymentMethodLabelAr: selected?.nameAr,
              createdByRole: actor.role,
              createdByName: actor.fullNameEn,
            },
          };
        });

        if ('errorStatus' in result && typeof result.errorStatus === 'number') {
          res.status(result.errorStatus).json({ ok: false, error: result.errorCode });
          return;
        }

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'RECEIPT_SAVED',
          targetType: 'receipt',
          targetId: r.id,
          ipAddress: req.ip,
          outcome: 'SUCCESS',
          details: `total=${result.data.grandTotalKwd}`,
        });

        res.status(result.idempotentReplay ? 200 : 201).json({
          ok: true,
          idempotentReplay: result.idempotentReplay,
          data: result.data,
        });
      } catch (error) {
        if ((error as { errorNum?: number }).errorNum === 1) {
          res.status(409).json({ ok: false, error: 'RECEIPT_ALREADY_EXISTS' });
          return;
        }
        res.status(500).json({ ok: false, error: 'RECEIPT_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/billing/receipts/:id',
    requireAuth,
    requireCsrf,
    requireSection('billing'),
    requireRoles('master_key', 'admin', 'manager'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `DELETE FROM receipts WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'RECEIPT_DELETE_FAILED' });
      }
    })
  );
}
