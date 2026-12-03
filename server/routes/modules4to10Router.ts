import { isProductionRequest } from '../security/runtimeConfig.ts';
import { ApiRouteError, asyncHandler } from '../security/asyncHandler.ts';
import type { Response, Router } from 'express';
import { initialLockerPlans, initialMembers } from '../../src/data/mockData.ts';
import { getKuwaitDateTime, getKuwaitTodayIso } from '../../src/lib/gymCalculations.ts';
import {
  canGrantComplimentaryDays,
  canUserUsePaymentMethod,
  findOccupiedLockerForMember,
  generateDefault100Lockers,
  getDefaultPaymentMethodConfigs,
  memberCanRentLocker,
  previewComplimentaryDays,
} from '../../src/lib/modules4to10.ts';
import type {
  LockerAssignmentRecord,
  LockerPlan,
  LockerUnit,
  Member,
  PaymentMethodConfig,
} from '../../src/types/ragnos.ts';
import { isOracleConnected, withConnection } from '../db/oracle.ts';
import { recordAuditEvent, requireCsrf } from '../security/auth.ts';
import { requireAuth, requireRoles, requireSection } from '../security/rbac.ts';
import {
  activityLogCreateSchema,
  lockerReleaseSchema,
  complimentaryDaysSchema,
  gateSyncRequestSchema,
  isValidIdParam,
  lockerAssignSchema,
  lockerPlanSchema,
  paymentMethodConfigSchema,
} from '../security/schemas.ts';
import {
  assertSameBooking, assignOracleLocker, buildLockerAssignment,
  mapLockerPlan, releaseOracleLocker, validateLockerChange, validateLockerPlanForBooking, type LockerAssignmentPayload,
} from '../services/lockerAssignments.ts';
import { readPaymentMethods, writePaymentMethod } from '../services/paymentMethods.ts';
import { queryStaffActivityLogs, recordStaffActivity } from '../services/activityLogService.ts';
import { executeMemberGateAccessSync } from '../services/zkbioSyncService.ts';

const fallbackLockerPlans: LockerPlan[] = [...initialLockerPlans];
let fallbackMembers = initialMembers;

const fallbackLockers: LockerUnit[] = generateDefault100Lockers();
const fallbackLockerAssignments: LockerAssignmentRecord[] = [];
const lockerAssignIdempotencyCache = new Map<
  string,
  LockerAssignmentPayload
>();

let fallbackPaymentMethods: PaymentMethodConfig[] = getDefaultPaymentMethodConfigs();
const referencedPaymentMethodCodes = new Set<string>(['knet', 'cash', 'card', 'bank_transfer']);

interface ComplimentaryGrant {
  memberId: string;
  oldEndDate: string;
  newEndDate: string;
  extraDays: number;
  reason: string;
  revenueImpactKwd: number;
  gateSyncStatus: 'pending';
  grantedBy: string;
  timestamp: string;
}

const complimentaryIdempotencyCache = new Map<string, ComplimentaryGrant>();

async function getServerPaymentMethods(): Promise<PaymentMethodConfig[]> {
  return isOracleConnected() ? withConnection((conn) => readPaymentMethods(conn)) : fallbackPaymentMethods;
}

export function resetModules4to10FallbackForTest(members: Member[] = initialMembers): void {
  fallbackMembers = members;
  fallbackLockerPlans.splice(0, fallbackLockerPlans.length, ...initialLockerPlans);
  fallbackPaymentMethods = getDefaultPaymentMethodConfigs();
  const fresh = generateDefault100Lockers();
  fallbackLockers.splice(0, fallbackLockers.length, ...fresh);
  fallbackLockerAssignments.length = 0;
  lockerAssignIdempotencyCache.clear();
  complimentaryIdempotencyCache.clear();
}

function sendLockerError(res: Response, error: unknown): void {
  if (error instanceof ApiRouteError) {
    res.status(error.status).json({ ok: false, error: error.code, message: error.message });
    return;
  }
  const text = error instanceof Error ? error.message : '';
  if (text.includes('ORA-00001')) {
    const duplicateMember = text.toUpperCase().includes('UQ_LOCKER_OCCUPIED_MEMBER');
    res.status(409).json({
      ok: false,
      error: duplicateMember ? 'MEMBER_ALREADY_HAS_LOCKER' : 'LOCKER_ASSIGNMENT_CONFLICT',
      message: duplicateMember ? 'This member already has an occupied locker.' : 'Another transaction was saved first. Try again.',
    });
    return;
  }
  res.status(503).json({ ok: false, error: 'LOCKER_SAVE_FAILED', message: 'Locker changes are temporarily unavailable.' });
}

export function registerModules4to10Routes(router: Router): void {
  /* ============================================================================
   * MODULE 5 — LOCKER PLANS & ATOMIC LOCKER ASSIGNMENT
   * ============================================================================ */

  router.get('/locker-plans', requireAuth, requireSection('lockers'), asyncHandler(async (req, res) => {
    if (isProductionRequest(req) && !isOracleConnected()) {
      res.status(503).json({ ok: false, error: 'ORACLE_DISCONNECTED' });
      return;
    }
    const plans = isOracleConnected()
      ? await withConnection(async (conn) => {
          const result = await conn.execute<Record<string, unknown>>(
            'SELECT * FROM locker_plans ORDER BY duration_days ASC'
          );
          return (result.rows ?? []).map(mapLockerPlan);
        })
      : fallbackLockerPlans;
    res.json({ ok: true, data: plans });
  }));

  router.post(
    '/locker-plans',
    requireAuth,
    requireCsrf,
    requireSection('lockers'),
    requireRoles('master_key', 'admin', 'manager'),
    asyncHandler(async (req, res) => {
      const parsed = lockerPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const p = parsed.data;
      const idx = fallbackLockerPlans.findIndex((x) => x.id === p.id);
      if (idx >= 0) fallbackLockerPlans[idx] = p;
      else fallbackLockerPlans.push(p);

      if (isOracleConnected()) {
        try {
          await withConnection(async (conn) => {
            await conn.execute(
              `MERGE INTO locker_plans dst
               USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
               WHEN MATCHED THEN UPDATE SET
                 name_en = :nameEn, name_ar = :nameAr, duration_days = :durationDays, size_code = :sizeCode, duration_months = :durationMonths,
                 fee_kwd = :feeKwd, deposit_kwd = :depositKwd, is_active = :isActive
               WHEN NOT MATCHED THEN INSERT (
                 id, name_en, name_ar, duration_days, size_code, duration_months, fee_kwd, deposit_kwd, is_active
               ) VALUES (
                 :id, :nameEn, :nameAr, :durationDays, :sizeCode, :durationMonths, :feeKwd, :depositKwd, :isActive
               )`,
              {
                id: p.id,
                nameEn: p.nameEn,
                nameAr: p.nameAr,
                durationDays: p.durationDays, sizeCode: p.size, durationMonths: p.durationMonths ?? null,
                feeKwd: p.feeKwd,
                depositKwd: p.depositKwd,
                isActive: p.isActive ? 1 : 0,
              },
              { autoCommit: true }
            );
          });
        } catch {
          // Best-effort Oracle write
        }
      }

      const actor = req.authUser!;
      await recordStaffActivity({
        staffUserId: actor.id,
        staffUsername: actor.username,
        staffName: actor.fullNameEn,
        staffNameAr: actor.fullNameAr,
        staffRole: actor.role,
        module: 'lockers',
        action: idx >= 0 ? 'LOCKER_PLAN_UPDATED' : 'LOCKER_PLAN_CREATED',
        targetType: 'locker_plan',
        targetId: p.id,
        targetLabel: p.nameEn,
        summary: `${idx >= 0 ? 'Updated' : 'Created'} locker plan "${p.nameEn}" (${p.durationDays}d, KD ${p.feeKwd.toFixed(3)})`,
      });

      res.status(201).json({ ok: true, data: p });
    })
  );

  router.delete(
    '/locker-plans/:id',
    requireAuth,
    requireCsrf,
    requireSection('lockers'),
    requireRoles('master_key', 'admin', 'manager'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const idx = fallbackLockerPlans.findIndex((p) => p.id === req.params.id);
      if (idx >= 0) fallbackLockerPlans.splice(idx, 1);

      if (isOracleConnected()) {
        try {
          await withConnection(async (conn) => {
            await conn.execute(
              `DELETE FROM locker_plans WHERE id = :id`,
              { id: req.params.id },
              { autoCommit: true }
            );
          });
        } catch {
          // ignore if standby
        }
      }
      res.json({ ok: true });
    })
  );

  router.post(
    '/lockers/:id/assign',
    requireAuth,
    requireCsrf,
    requireSection('lockers'),
    asyncHandler(async (req, res) => {
      const lockerId = req.params.id;
      if (!isValidIdParam(lockerId)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const parsed = lockerAssignSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const input = parsed.data;
      const actor = req.authUser!;
      try {
        let result: { payload: LockerAssignmentPayload; replay: boolean };
        if (isOracleConnected()) {
          result = await withConnection((conn) => assignOracleLocker(conn, lockerId, input, actor));
        } else {
          if (isProductionRequest(req)) throw new ApiRouteError(503, 'ORACLE_DISCONNECTED', 'Locker service unavailable.');
          const cached = lockerAssignIdempotencyCache.get(input.idempotencyKey);
          const locker = fallbackLockers.find((entry) => entry.id === lockerId);
          if (!locker) throw new ApiRouteError(404, 'LOCKER_NOT_FOUND', 'Locker not found.');
          if (cached) {
            assertSameBooking(cached.assignment, cached.receipt, lockerId, input);
            res.json({ ok: true, idempotentReplay: true, data: { ...cached, locker: { ...locker } } });
            return;
          }

          const member = fallbackMembers.find((candidate) => candidate.id === input.memberId);
          if (!member || !memberCanRentLocker(member, getKuwaitTodayIso())) {
            throw new ApiRouteError(409, 'ACTIVE_MEMBERSHIP_REQUIRED', 'Locker rental requires an active gym membership.');
          }
          const existing = findOccupiedLockerForMember(fallbackLockers, input.memberId, lockerId);
          if (existing) {
            throw new ApiRouteError(409, 'MEMBER_ALREADY_HAS_LOCKER',
              `This member already has locker ${existing.lockerNumber}. Release or renew it first.`);
          }
          validateLockerChange(locker, input);
          const plan = fallbackLockerPlans.find((entry) => entry.id === input.lockerPlanId && entry.isActive);
          if (!plan) throw new ApiRouteError(400, 'INVALID_LOCKER_PLAN', 'Select an active locker plan.');
          validateLockerPlanForBooking(locker, plan, input);
          const payload = buildLockerAssignment({
            input: {
              ...input, memberCode: member.memberCode, memberNameEn: member.fullNameEn,
              memberNameAr: member.fullNameAr, memberPhone: member.phone, memberGender: locker.gender,
            },
            locker, plan, actor, methods: fallbackPaymentMethods,
            receiptNumber: String(10051 + fallbackLockerAssignments.length),
          });
          Object.assign(locker, payload.locker);
          fallbackLockerAssignments.unshift(payload.assignment);
          lockerAssignIdempotencyCache.set(input.idempotencyKey, payload);
          const method = fallbackPaymentMethods.find((candidate) => candidate.id === payload.receipt.paymentMethodId);
          if (method) referencedPaymentMethodCodes.add(method.code);
          result = { payload, replay: false };
        }

        if (!result.replay) {
          const { assignment, receipt } = result.payload;
          await recordStaffActivity({
            staffUserId: actor.id, staffUsername: actor.username, staffName: actor.fullNameEn,
            staffNameAr: actor.fullNameAr, staffRole: actor.role, module: 'lockers',
            action: input.isRenewal ? 'LOCKER_RENEWED' : 'LOCKER_ASSIGNED', targetType: 'locker',
            targetId: lockerId, summary: `Locker ${assignment.lockerNumber}, receipt #${receipt.receiptNumber}`,
          });
        }
        res.status(result.replay ? 200 : 201).json({ ok: true, idempotentReplay: result.replay, data: result.payload });
      } catch (error) {
        sendLockerError(res, error);
      }
    })
  );

  router.post(
    '/lockers/:id/release', requireAuth, requireCsrf, requireSection('lockers'),
    asyncHandler(async (req, res) => {
      const lockerId = req.params.id;
      const input = lockerReleaseSchema.safeParse(req.body);
      if (!isValidIdParam(lockerId) || !input.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR' });
        return;
      }
      const { memberId, receiptId } = input.data;
      try {
        if (isOracleConnected()) {
          const data = await withConnection((conn) =>
            releaseOracleLocker(conn, lockerId, memberId, receiptId, req.authUser!));
          res.json({ ok: true, data });
          return;
        }
        if (isProductionRequest(req)) throw new ApiRouteError(503, 'ORACLE_DISCONNECTED', 'Locker service unavailable.');
        const locker = fallbackLockers.find((entry) => entry.id === lockerId);
        if (!locker) throw new ApiRouteError(404, 'LOCKER_NOT_FOUND', 'Locker not found.');
        if (locker.status !== 'available') {
          if (locker.status !== 'occupied' || locker.assignedMemberId !== memberId || (locker.receiptId ?? null) !== receiptId) {
            throw new ApiRouteError(409, 'LOCKER_CHANGED', 'The locker booking changed. Refresh and try again.');
          }
          Object.assign(locker, {
            status: 'available', assignedMemberId: undefined, planId: undefined, planNameEn: undefined,
            planNameAr: undefined, startDate: undefined, endDate: undefined, receiptId: undefined, receiptNumber: undefined,
          });
        }
        res.json({ ok: true, data: { locker } });
      } catch (error) {
        sendLockerError(res, error);
      }
    })
  );

  /* ============================================================================
   * MODULE 7 — PAYMENT METHODS (ADMIN & OWNER ONLY) + COMPLIMENTARY DAYS (ADMIN ONLY)
   * ============================================================================ */

  router.get('/payment-methods', requireAuth, asyncHandler(async (req, res) => {
    const actor = req.authUser!;
    const methods = await getServerPaymentMethods();
    const permitted = methods.filter((method) => canUserUsePaymentMethod(method, actor));
    const data = actor.role === 'master_key' || actor.role === 'admin'
      ? methods
      : permitted.map((method) => ({ ...method, allowedRoles: [actor.role], allowedUserIds: [] }));
    res.json({ ok: true, data });
  }));

  router.post(
    '/payment-methods',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    asyncHandler(async (req, res) => {
      const parsed = paymentMethodConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const pm = parsed.data;
      const actor = req.authUser!;
      const nowIso = getKuwaitDateTime().isoTimestamp;

      const methods = await getServerPaymentMethods();
      const previous = methods.find((method) => method.id === pm.id);
      const record: PaymentMethodConfig = {
        ...pm,
        isBuiltIn: previous?.isBuiltIn ?? false,
        createdAt: previous?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      if (isOracleConnected()) {
        await withConnection(async (conn) => {
          await writePaymentMethod(conn, record);
          await conn.commit();
        });
      } else {
        fallbackPaymentMethods = [...methods.filter((method) => method.id !== pm.id), record];
      }

      await recordStaffActivity({
        staffUserId: actor.id,
        staffUsername: actor.username,
        staffName: actor.fullNameEn,
        staffNameAr: actor.fullNameAr,
        staffRole: actor.role,
        module: 'settings',
        action: previous !== undefined ? 'PAYMENT_METHOD_UPDATED' : 'PAYMENT_METHOD_CREATED',
        targetType: 'payment_method',
        targetId: record.id,
        targetLabel: record.nameEn,
        summary: `${previous !== undefined ? 'Updated' : 'Created'} payment method "${record.nameEn}" (${record.enabled ? 'enabled' : 'disabled'}, roles: ${record.allowedRoles.join(', ') || 'specific users'})`,
      });

      res.status(previous !== undefined ? 200 : 201).json({ ok: true, data: record });
    })
  );

  router.delete(
    '/payment-methods/:id',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const actor = req.authUser!;
      const methods = await getServerPaymentMethods();
      const existing = methods.find((method) => method.id === req.params.id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'PAYMENT_METHOD_NOT_FOUND' });
        return;
      }
      const isReferenced = isOracleConnected() || existing.isBuiltIn || referencedPaymentMethodCodes.has(existing.code);
      const archived = isReferenced ? {
        ...existing, enabled: false, archived: true, updatedAt: getKuwaitDateTime().isoTimestamp,
      } : null;

      if (isOracleConnected() && archived) {
        await withConnection(async (conn) => {
          await writePaymentMethod(conn, archived);
          await conn.commit();
        });
      } else {
        fallbackPaymentMethods = [
          ...methods.filter((method) => method.id !== existing.id),
          ...(archived ? [archived] : []),
        ];
      }

      await recordStaffActivity({
        staffUserId: actor.id,
        staffUsername: actor.username,
        staffName: actor.fullNameEn,
        staffNameAr: actor.fullNameAr,
        staffRole: actor.role,
        module: 'settings',
        action: isReferenced ? 'PAYMENT_METHOD_ARCHIVED' : 'PAYMENT_METHOD_DELETED',
        targetType: 'payment_method',
        targetId: existing.id,
        targetLabel: existing.nameEn,
        summary: isReferenced
          ? `Archived payment method "${existing.nameEn}" (referenced by historical receipts)`
          : `Removed unused payment method "${existing.nameEn}"`,
      });

      res.json({
        ok: true,
        archived: isReferenced,
        data: archived,
      });
    })
  );

  /**
   * Module 7 — Strictly ADMIN-ONLY Complimentary Days (Grant Extra Days).
   * Owner (master_key), Manager, Reception, and Trainer MUST NOT have access.
   */
  router.post('/members/:id/complimentary-days', requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    const memberId = req.params.id;
    if (!isValidIdParam(memberId)) {
      res.status(400).json({ ok: false, error: 'INVALID_ID' });
      return;
    }

    const actor = req.authUser!;
    if (!canGrantComplimentaryDays(actor.role)) {
      await recordStaffActivity({
        staffUserId: actor.id,
        staffUsername: actor.username,
        staffName: actor.fullNameEn,
        staffNameAr: actor.fullNameAr,
        staffRole: actor.role,
        module: 'members',
        action: 'COMPLIMENTARY_DAYS_DENIED',
        targetType: 'member',
        targetId: memberId,
        result: 'denied',
        summary: `Blocked complimentary days attempt by role "${actor.role}" (strictly Admin-only)`,
      });
      await recordAuditEvent({
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'COMPLIMENTARY_DAYS_DENIED',
        targetType: 'member',
        targetId: memberId,
        ipAddress: req.ip,
        outcome: 'DENIED',
        details: 'Strictly Admin-only feature',
      });
      res.status(403).json({
        ok: false,
        error: 'ADMIN_ONLY_COMPLIMENTARY_DAYS',
        message: 'Only Admin users are permitted to grant complimentary extra days.',
      });
      return;
    }

    const parsed = complimentaryDaysSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const makeGrant = (endDate: string, status: Member['status']): ComplimentaryGrant => {
      const preview = previewComplimentaryDays({
        actorRole: actor.role, member: { id: memberId, endDate, status } as Member,
        days: d.extraDays, reason: d.reason,
      });
      if (!preview.ok || !preview.oldEndDate || !preview.newEndDate) {
        throw new ApiRouteError(400, preview.errorCode ?? 'INVALID_COMPLIMENTARY_DAYS', 'Complimentary days cannot be added.');
      }
      return {
        memberId, oldEndDate: preview.oldEndDate, newEndDate: preview.newEndDate, extraDays: d.extraDays,
        reason: d.reason, revenueImpactKwd: 0, gateSyncStatus: 'pending', grantedBy: actor.fullNameEn,
        timestamp: new Date().toISOString(),
      };
    };
    const checkReplay = (grant: ComplimentaryGrant): ComplimentaryGrant => {
      if (grant.memberId !== memberId || grant.extraDays !== d.extraDays || grant.reason !== d.reason) {
        throw new ApiRouteError(409, 'IDEMPOTENCY_CONFLICT', 'This request key belongs to a different extension.');
      }
      return grant;
    };

    let record: ComplimentaryGrant;
    try {
      if (isOracleConnected()) {
        const result = await withConnection(async (conn) => {
          const mRes = await conn.execute<{
            END_DATE: string; STATUS: Member['status']; PLAN_ID: string; START_DATE: string;
          }>('SELECT end_date, status, plan_id, start_date FROM members WHERE id = :id FOR UPDATE', { id: memberId });
          const member = mRes.rows?.[0];
          if (!member) throw new ApiRouteError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
          if (!member.PLAN_ID) throw new ApiRouteError(409, 'NO_MEMBERSHIP', 'A membership plan is required.');
          const grantRows = await conn.execute<Record<string, unknown>>(
            'SELECT * FROM complimentary_grants WHERE request_key = :key', { key: d.idempotencyKey }
          );
          const existing = grantRows.rows?.[0];
          if (existing) {
            const grant = checkReplay({
              memberId: String(existing.MEMBER_ID), oldEndDate: String(existing.OLD_END_DATE),
              newEndDate: String(existing.NEW_END_DATE), extraDays: Number(existing.EXTRA_DAYS),
              reason: String(existing.REASON), revenueImpactKwd: 0, gateSyncStatus: 'pending',
              grantedBy: String(existing.GRANTED_BY), timestamp: String(existing.EVENT_TIMESTAMP),
            });
            return { grant, replay: true };
          }
          if (d.currentEndDate !== member.END_DATE) {
            throw new ApiRouteError(409, 'MEMBER_EXPIRY_CHANGED', 'Membership expiry changed. Refresh before granting days.');
          }
          const grant = makeGrant(member.END_DATE, member.STATUS);
          const status = member.STATUS === 'frozen' ? 'frozen' : grant.newEndDate >= getKuwaitTodayIso() ? 'active' : 'expired';
          await conn.execute(
            `UPDATE members SET end_date = :endDate, status = :status, gate_sync_pending = 1,
               gate_sync_status = 'pending', gate_sync_version = NVL(gate_sync_version, 0) + 1 WHERE id = :id`,
            { endDate: grant.newEndDate, status, id: memberId }
          );
          const plan = (await conn.execute<{ NAME_EN: string; NAME_AR: string }>(
            'SELECT name_en, name_ar FROM membership_plans WHERE id = :id', { id: member.PLAN_ID }
          )).rows?.[0];
          await conn.execute(
            `INSERT INTO complimentary_grants (
               request_key, member_id, old_end_date, new_end_date, extra_days, reason, granted_by, event_timestamp,
               plan_id, start_date, plan_name_en, plan_name_ar
             ) VALUES (:key, :id, :oldEndDate, :newEndDate, :extraDays, :reason, :grantedBy, :timestamp,
               :planId, :startDate, :nameEn, :nameAr)`,
            {
              key: d.idempotencyKey, id: memberId, oldEndDate: grant.oldEndDate, newEndDate: grant.newEndDate,
              extraDays: grant.extraDays, reason: grant.reason, grantedBy: grant.grantedBy, timestamp: grant.timestamp,
              planId: member.PLAN_ID, startDate: member.START_DATE, nameEn: plan?.NAME_EN ?? null, nameAr: plan?.NAME_AR ?? null,
            }
          );
          await conn.commit();
          return { grant, replay: false };
        });
        if (result.replay) {
          res.json({ ok: true, idempotentReplay: true, data: result.grant });
          return;
        }
        record = result.grant;
      } else {
        if (isProductionRequest(req)) throw new ApiRouteError(503, 'ORACLE_DISCONNECTED', 'Membership service unavailable.');
        const existing = complimentaryIdempotencyCache.get(d.idempotencyKey);
        if (existing) {
          res.json({ ok: true, idempotentReplay: true, data: checkReplay(existing) });
          return;
        }
        record = makeGrant(d.currentEndDate ?? getKuwaitTodayIso(), 'active');
        complimentaryIdempotencyCache.set(d.idempotencyKey, record);
      }
    } catch (error) {
      if (error instanceof ApiRouteError) {
        res.status(error.status).json({ ok: false, error: error.code, message: error.message });
      } else if (error instanceof Error && error.message.includes('ORA-00001')) {
        res.status(409).json({ ok: false, error: 'IDEMPOTENCY_CONFLICT' });
      } else {
        res.status(503).json({ ok: false, error: 'COMPLIMENTARY_GRANT_FAILED' });
      }
      return;
    }

    await recordStaffActivity({
      staffUserId: actor.id,
      staffUsername: actor.username,
      staffName: actor.fullNameEn,
      staffNameAr: actor.fullNameAr,
      staffRole: actor.role,
      module: 'members',
      action: 'COMPLIMENTARY_DAYS_GRANTED',
      targetType: 'member',
      targetId: memberId,
      targetLabel: d.memberNameEn ? `${d.memberNameEn} (${d.memberCode || memberId})` : memberId,
      summary: `Granted +${d.extraDays} complimentary days (KD 0.000). Reason: ${d.reason}`,
      beforeSummary: `Expiry: ${record.oldEndDate}`,
      afterSummary: `Expiry: ${record.newEndDate}`,
    });

    res.status(201).json({ ok: true, idempotentReplay: false, data: record });
  }));

  /* ============================================================================
   * MODULE 9 — STAFF ACTIVITY LOGS (ADMIN & OWNER ONLY, IMMUTABLE)
   * ============================================================================ */

  router.get(
    '/activity-logs',
    requireAuth,
    requireRoles('master_key', 'admin'),
    asyncHandler(async (req, res) => {
      const logs = await queryStaffActivityLogs({
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        employee: typeof req.query.employee === 'string' ? req.query.employee : undefined,
        role: typeof req.query.role === 'string' ? req.query.role : undefined,
        module: typeof req.query.module === 'string' ? req.query.module : undefined,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
        result: typeof req.query.result === 'string' ? req.query.result : undefined,
      });
      res.json({ ok: true, data: logs });
    })
  );

  router.post('/activity-logs/event', requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    const parsed = activityLogCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const actor = req.authUser!;
    const saved = await recordStaffActivity({
      staffUserId: actor.id,
      staffUsername: actor.username,
      staffName: actor.fullNameEn,
      staffNameAr: actor.fullNameAr,
      staffRole: actor.role,
      module: parsed.data.module,
      action: parsed.data.action,
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
      targetLabel: parsed.data.targetLabel,
      result: parsed.data.result,
      summary: `Client observation: ${parsed.data.details}`,
      beforeSummary: parsed.data.beforeSummary,
      afterSummary: parsed.data.afterSummary,
    });
    res.status(201).json({ ok: true, data: saved });
  }));

  const rejectImmutableAudit = (
    _req: unknown,
    res: { status: (c: number) => { json: (b: unknown) => void } }
  ) => {
    res.status(403).json({
      ok: false,
      error: 'IMMUTABLE_AUDIT_LOG',
      message: 'Staff activity logs are immutable and cannot be edited or deleted.',
    });
  };
  router.put('/activity-logs/:id', requireAuth, requireCsrf, rejectImmutableAudit);
  router.patch('/activity-logs/:id', requireAuth, requireCsrf, rejectImmutableAudit);
  router.delete('/activity-logs/:id', requireAuth, requireCsrf, rejectImmutableAudit);

  /* ============================================================================
   * MODULE 10 — MEMBER PROFILE -> UPDATE / SYNC GATE ACCESS (ZKBio CVSecurity)
   * ============================================================================ */

  router.post(
    '/members/:id/sync-gate-access',
    requireAuth,
    requireCsrf,
    requireSection('members'),
    asyncHandler(async (req, res) => {
      const memberId = req.params.id;
      if (!isValidIdParam(memberId)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const parsed = gateSyncRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const actor = req.authUser!;
      const body = parsed.data;

      let memberSnapshot: {
        id: string;
        memberCode: string;
        fullNameEn: string;
        zktecoPin?: string;
        status: 'active' | 'expired' | 'frozen' | 'cancelled';
        startDate: string;
        endDate: string;
      } = {
        id: memberId,
        memberCode: body.memberCode || memberId,
        fullNameEn: body.fullNameEn || 'Member',
        zktecoPin: body.zktecoPin ?? body.memberCode ?? memberId,
        status: (body.status ?? 'active') as 'active' | 'expired' | 'frozen' | 'cancelled',
        startDate: body.startDate || getKuwaitTodayIso(),
        endDate: body.endDate || getKuwaitTodayIso(),
      };

      if (isOracleConnected()) {
        try {
          const dbMember = await withConnection(async (conn) => {
            const r = await conn.execute<Record<string, unknown>>(
              `SELECT id, member_code, full_name_en, zkteco_pin, status, start_date, end_date
                 FROM members WHERE id = :id FETCH FIRST 1 ROWS ONLY`,
              { id: memberId }
            );
            return r.rows?.[0] || null;
          });
          if (dbMember) {
            memberSnapshot = {
              id: String(dbMember.ID),
              memberCode: String(dbMember.MEMBER_CODE),
              fullNameEn: String(dbMember.FULL_NAME_EN),
              zktecoPin: dbMember.ZKTECO_PIN ? String(dbMember.ZKTECO_PIN) : undefined,
              status: String(dbMember.STATUS) as 'active' | 'expired' | 'frozen' | 'cancelled',
              startDate: String(dbMember.START_DATE),
              endDate: String(dbMember.END_DATE),
            };
          }
        } catch {
          // Use validated snapshot if Oracle standby
        }
      }

      const syncResult = await executeMemberGateAccessSync({
        member: memberSnapshot,
        requestedByName: actor.fullNameEn,
        requestedByRole: actor.role,
        requestedVersion: body.syncVersion,
      });

      if (isOracleConnected()) {
        try {
          await withConnection(async (conn) => {
            await conn.execute(
              `UPDATE members
                  SET gate_sync_pending = :pending,
                      gate_sync_status = :syncStatus,
                      gate_device_delivery_status = :devStatus,
                      gate_sync_version = GREATEST(NVL(gate_sync_version, 0), :ver),
                      gate_last_sync_attempt_at = :attemptAt,
                      gate_last_sync_success_at = CASE WHEN :successAt IS NOT NULL THEN :successAt ELSE gate_last_sync_success_at END,
                      gate_last_sync_error = :errMsg
                WHERE id = :id`,
              {
                pending: syncResult.syncStatus === 'synced' ? 0 : 1,
                syncStatus: syncResult.syncStatus,
                devStatus: syncResult.deviceDeliveryStatus,
                ver: syncResult.syncVersion,
                attemptAt: syncResult.attemptedAt,
                successAt: syncResult.succeededAt || null,
                errMsg: syncResult.syncStatus === 'failed' ? syncResult.message : null,
                id: memberId,
              },
              { autoCommit: true }
            );
          });
        } catch {
          // ignore if Oracle standby
        }
      }

      await recordStaffActivity({
        staffUserId: actor.id,
        staffUsername: actor.username,
        staffName: actor.fullNameEn,
        staffNameAr: actor.fullNameAr,
        staffRole: actor.role,
        module: 'members',
        action: 'GATE_ACCESS_SYNC_REQUESTED',
        targetType: 'member',
        targetId: memberId,
        targetLabel: `${memberSnapshot.fullNameEn} (${memberSnapshot.memberCode})`,
        result: syncResult.syncStatus === 'failed' ? 'failed' : 'success',
        summary: syncResult.message,
      });

      res.status(syncResult.ok ? 200 : 422).json({
        ok: syncResult.ok,
        data: syncResult,
      });
    })
  );
}
