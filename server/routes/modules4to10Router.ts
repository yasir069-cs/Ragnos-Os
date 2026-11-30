import type { Router } from 'express';
import { getKuwaitDateTime, getKuwaitTodayIso, roundKwd, shiftIsoDate } from '../../src/lib/gymCalculations.ts';
import {
  canGrantComplimentaryDays,
  canUserUsePaymentMethod,
  generateDefault100Lockers,
  getDefaultPaymentMethodConfigs,
  previewComplimentaryDays,
} from '../../src/lib/modules4to10.ts';
import type {
  LockerAssignmentRecord,
  LockerPlan,
  LockerUnit,
  Member,
  PaymentMethodConfig,
  Receipt,
} from '../../src/types/ragnos.ts';
import { isOracleConnected, withConnection } from '../db/oracle.ts';
import { recordAuditEvent, requireCsrf } from '../security/auth.ts';
import { requireAuth, requireRoles, requireSection } from '../security/rbac.ts';
import {
  activityLogCreateSchema,
  complimentaryDaysSchema,
  gateSyncRequestSchema,
  isValidIdParam,
  lockerAssignSchema,
  lockerPlanSchema,
  paymentMethodConfigSchema,
} from '../security/schemas.ts';
import { queryStaffActivityLogs, recordStaffActivity } from '../services/activityLogService.ts';
import { executeMemberGateAccessSync } from '../services/zkbioSyncService.ts';

const fallbackLockerPlans: LockerPlan[] = [
  { id: 'lplan-1m', nameEn: '1 Month Locker Plan', nameAr: 'خطة خزانة شهر واحد', durationDays: 30, feeKwd: 10.0, depositKwd: 5.0, isActive: true },
  { id: 'lplan-3m', nameEn: '3 Months Locker Plan', nameAr: 'خطة خزانة ٣ أشهر', durationDays: 90, feeKwd: 25.0, depositKwd: 5.0, isActive: true },
  { id: 'lplan-6m', nameEn: '6 Months Locker Plan', nameAr: 'خطة خزانة ٦ أشهر', durationDays: 180, feeKwd: 45.0, depositKwd: 5.0, isActive: true },
  { id: 'lplan-12m', nameEn: '12 Months Locker Plan', nameAr: 'خطة خزانة ١٢ شهراً', durationDays: 365, feeKwd: 80.0, depositKwd: 5.0, isActive: true },
];

const fallbackLockers: LockerUnit[] = generateDefault100Lockers();
const fallbackLockerAssignments: LockerAssignmentRecord[] = [];
const lockerAssignIdempotencyCache = new Map<
  string,
  { assignment: LockerAssignmentRecord; receipt: Receipt; locker: LockerUnit }
>();
const inFlightLockerLocks = new Set<string>();

let fallbackPaymentMethods: PaymentMethodConfig[] = getDefaultPaymentMethodConfigs();
const referencedPaymentMethodCodes = new Set<string>(['knet', 'cash', 'card', 'bank_transfer']);

const complimentaryIdempotencyCache = new Map<
  string,
  {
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
>();

export function getServerPaymentMethods(): PaymentMethodConfig[] {
  return fallbackPaymentMethods;
}

export function resetModules4to10FallbackForTest(): void {
  fallbackPaymentMethods = getDefaultPaymentMethodConfigs();
  const fresh = generateDefault100Lockers();
  fallbackLockers.splice(0, fallbackLockers.length, ...fresh);
  fallbackLockerAssignments.length = 0;
  lockerAssignIdempotencyCache.clear();
  inFlightLockerLocks.clear();
  complimentaryIdempotencyCache.clear();
}

export function registerModules4to10Routes(router: Router): void {
  /* ============================================================================
   * MODULE 5 — LOCKER PLANS & ATOMIC LOCKER ASSIGNMENT
   * ============================================================================ */

  router.get('/locker-plans', requireAuth, requireSection('lockers'), async (_req, res) => {
    if (isOracleConnected()) {
      try {
        const rows = await withConnection(async (conn) => {
          const result = await conn.execute<Record<string, unknown>>(
            `SELECT * FROM locker_plans ORDER BY duration_days ASC`
          );
          return (result.rows || []).map((r): LockerPlan => ({
            id: String(r.ID),
            nameEn: String(r.NAME_EN),
            nameAr: String(r.NAME_AR),
            durationDays: Number(r.DURATION_DAYS),
            feeKwd: Number(r.FEE_KWD),
            depositKwd: Number(r.DEPOSIT_KWD ?? 0),
            isActive: Number(r.IS_ACTIVE ?? 1) === 1,
          }));
        });
        if (rows.length > 0) {
          res.json({ ok: true, data: rows });
          return;
        }
      } catch {
        // fallback below
      }
    }
    res.json({ ok: true, data: fallbackLockerPlans });
  });

  router.post(
    '/locker-plans',
    requireAuth,
    requireCsrf,
    requireSection('lockers'),
    requireRoles('master_key', 'admin', 'manager'),
    async (req, res) => {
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
                 name_en = :nameEn, name_ar = :nameAr, duration_days = :durationDays,
                 fee_kwd = :feeKwd, deposit_kwd = :depositKwd, is_active = :isActive
               WHEN NOT MATCHED THEN INSERT (
                 id, name_en, name_ar, duration_days, fee_kwd, deposit_kwd, is_active
               ) VALUES (
                 :id, :nameEn, :nameAr, :durationDays, :feeKwd, :depositKwd, :isActive
               )`,
              {
                id: p.id,
                nameEn: p.nameEn,
                nameAr: p.nameAr,
                durationDays: p.durationDays,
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
    }
  );

  router.delete(
    '/locker-plans/:id',
    requireAuth,
    requireCsrf,
    requireSection('lockers'),
    requireRoles('master_key', 'admin', 'manager'),
    async (req, res) => {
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
    }
  );

  router.post(
    '/lockers/:id/assign',
    requireAuth,
    requireCsrf,
    requireSection('lockers'),
    async (req, res) => {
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
      const d = parsed.data;
      const actor = req.authUser!;

      const cached = lockerAssignIdempotencyCache.get(d.idempotencyKey);
      if (cached) {
        res.status(200).json({ ok: true, idempotentReplay: true, data: cached });
        return;
      }

      const pmConfig =
        (d.paymentMethodConfigId
          ? fallbackPaymentMethods.find((m) => m.id === d.paymentMethodConfigId)
          : fallbackPaymentMethods.find(
              (m) => m.channelBucket === d.paymentMethod && m.enabled && !m.archived
            )) || null;

      if (pmConfig && !canUserUsePaymentMethod(pmConfig, { id: actor.id, role: actor.role })) {
        await recordStaffActivity({
          staffUserId: actor.id,
          staffUsername: actor.username,
          staffName: actor.fullNameEn,
          staffNameAr: actor.fullNameAr,
          staffRole: actor.role,
          module: 'lockers',
          action: 'LOCKER_ASSIGNMENT_DENIED',
          targetType: 'locker',
          targetId: lockerId,
          result: 'denied',
          summary: `Blocked locker assignment using unauthorized payment method "${pmConfig.nameEn}"`,
        });
        res.status(403).json({
          ok: false,
          error: 'PAYMENT_METHOD_NOT_PERMITTED',
          message: 'Selected payment method is not permitted for your account.',
        });
        return;
      }

      if (inFlightLockerLocks.has(lockerId)) {
        res.status(409).json({
          ok: false,
          error: 'LOCKER_ASSIGNMENT_CONFLICT',
          message: 'Another staff member is assigning this locker right now.',
        });
        return;
      }

      inFlightLockerLocks.add(lockerId);
      try {
        const plan = fallbackLockerPlans.find((p) => p.id === d.lockerPlanId);
        if (!plan || !plan.isActive) {
          res.status(400).json({ ok: false, error: 'INVALID_LOCKER_PLAN' });
          return;
        }

        const locker = fallbackLockers.find((l) => l.id === lockerId);
        if (!locker) {
          res.status(404).json({ ok: false, error: 'LOCKER_NOT_FOUND' });
          return;
        }
        if (locker.status === 'maintenance') {
          res.status(409).json({
            ok: false,
            error: 'LOCKER_UNDER_MAINTENANCE',
            message: `Locker ${locker.lockerNumber} is currently under maintenance.`,
          });
          return;
        }
        if (locker.status === 'occupied') {
          res.status(409).json({
            ok: false,
            error: 'LOCKER_ALREADY_OCCUPIED',
            message: `Locker ${locker.lockerNumber} is already booked.`,
          });
          return;
        }

        const feeKwd = roundKwd(plan.feeKwd);
        const discountKwd = roundKwd(Math.min(feeKwd, Math.max(0, d.discountKwd)));
        const depositKwd = roundKwd(plan.depositKwd ?? 0);
        const netPaidKwd = roundKwd(Math.max(0, feeKwd - discountKwd) + depositKwd);
        const kw = getKuwaitDateTime();
        const receiptNumber = String(10050 + fallbackLockerAssignments.length + 1);
        const receiptId = `rec-loc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const assignmentId = `lasgn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

        const methodChannel =
          pmConfig?.channelBucket ?? (d.paymentMethod === 'split' ? 'knet' : d.paymentMethod);

        const receipt: Receipt = {
          id: receiptId,
          receiptNumber,
          createdAt: kw.isoTimestamp,
          memberId: d.memberId,
          purpose: 'locker_rental',
          linkedEntityId: locker.id,
          idempotencyKey: d.idempotencyKey,
          memberNameEn: d.memberNameEn || 'Member',
          memberNameAr: d.memberNameAr || d.memberNameEn || 'عضو',
          memberCode: d.memberCode || d.memberId,
          memberPhone: d.memberPhone || '+965 00000000',
          memberGender: d.memberGender || locker.gender,
          membershipStartDate: d.startDate,
          membershipEndDate: d.endDate,
          items: [
            {
              id: `li-loc-${Date.now()}`,
              category: 'locker',
              descriptionEn: `Locker ${locker.lockerNumber} — ${plan.nameEn} (${d.startDate} to ${d.endDate})`,
              descriptionAr: `خزانة ${locker.lockerNumber} — ${plan.nameAr} (${d.startDate} إلى ${d.endDate})`,
              quantity: 1,
              unitPriceKwd: feeKwd,
            },
          ],
          subtotalKwd: feeKwd,
          discountKwd,
          remarks: d.remarks || undefined,
          taxRatePercent: 0,
          taxAmountKwd: 0,
          lockerDepositKwd: depositKwd,
          grandTotalKwd: netPaidKwd,
          paidAmountKwd: netPaidKwd,
          paymentMethod: d.paymentMethod,
          paymentMethodId: pmConfig?.id,
          paymentMethodLabelEn: pmConfig?.nameEn,
          paymentMethodLabelAr: pmConfig?.nameAr,
          paymentBreakdown: d.paymentBreakdown ?? {
            cashKwd: methodChannel === 'cash' ? netPaidKwd : 0,
            knetKwd: methodChannel === 'knet' ? netPaidKwd : 0,
            cardKwd: methodChannel === 'card' ? netPaidKwd : 0,
            bankTransferKwd: methodChannel === 'bank_transfer' ? netPaidKwd : 0,
          },
          status: 'PAID',
          format: 'A4',
          createdByRole: actor.role,
          createdByName: actor.fullNameEn,
          gymSnapshot: {
            gymNameEn: 'Ragnos GymOS',
            gymNameAr: 'راجنوس جيم أو إس',
            taglineEn: 'Kuwait Athletic Club',
            taglineAr: 'نادي الكويت الرياضي',
            logoUrl: '',
            addressEn: 'Kuwait City, Kuwait',
            addressAr: 'مدينة الكويت، الكويت',
            phone: '+965 22220000',
            email: 'info@ragnos.kw',
            website: 'https://ragnos.kw',
            crNumber: 'KW-CR-2026',
            termsEn: 'Locker rental is non-transferable and subject to club policy.',
            termsAr: 'إيجار الخزانة شخصي وغير قابل للتحويل ويخضع لسياسة النادي.',
            signatureName: actor.fullNameEn,
            stampLabel: 'OFFICIAL RECEIPT',
            showStamp: true,
            receiptFooterEn: 'Thank you for training with us.',
            receiptFooterAr: 'شكراً لتدربك معنا.',
          },
        };

        const assignment: LockerAssignmentRecord = {
          id: assignmentId,
          lockerId: locker.id,
          lockerNumber: locker.lockerNumber,
          zone: locker.zone || 'Men Section',
          gender: 'men',
          memberId: d.memberId,
          memberCode: receipt.memberCode,
          memberNameEn: receipt.memberNameEn,
          memberNameAr: receipt.memberNameAr,
          planId: plan.id,
          planNameEn: plan.nameEn,
          planNameAr: plan.nameAr,
          startDate: d.startDate,
          endDate: d.endDate,
          feeKwd,
          discountKwd,
          paidKwd: netPaidKwd,
          paymentMethodLabelEn: pmConfig?.nameEn ?? d.paymentMethod.toUpperCase(),
          paymentMethodLabelAr: pmConfig?.nameAr ?? d.paymentMethod.toUpperCase(),
          receiptId: receipt.id,
          receiptNumber: receipt.receiptNumber,
          action: 'assigned',
          performedByName: actor.fullNameEn,
          performedByRole: actor.role,
          timestamp: kw.isoTimestamp,
        };

        locker.status = 'occupied';
        locker.assignedMemberId = d.memberId;
        locker.planId = plan.id;
        locker.planNameEn = plan.nameEn;
        locker.planNameAr = plan.nameAr;
        locker.startDate = d.startDate;
        locker.endDate = d.endDate;
        locker.receiptId = receipt.id;
        locker.receiptNumber = receipt.receiptNumber;

        fallbackLockerAssignments.unshift(assignment);
        if (pmConfig?.code) referencedPaymentMethodCodes.add(pmConfig.code);

        const payload = { assignment, receipt, locker: { ...locker } };
        lockerAssignIdempotencyCache.set(d.idempotencyKey, payload);

        await recordStaffActivity({
          staffUserId: actor.id,
          staffUsername: actor.username,
          staffName: actor.fullNameEn,
          staffNameAr: actor.fullNameAr,
          staffRole: actor.role,
          module: 'lockers',
          action: 'LOCKER_ASSIGNED',
          targetType: 'locker',
          targetId: locker.id,
          targetLabel: `${locker.lockerNumber} -> ${receipt.memberNameEn} (${receipt.memberCode})`,
          summary: `Assigned ${locker.lockerNumber} (${plan.nameEn}, ${d.startDate} to ${d.endDate}), receipt #${receipt.receiptNumber}, paid KD ${netPaidKwd.toFixed(3)}`,
          beforeSummary: 'Status: available',
          afterSummary: `Status: occupied (${d.startDate} to ${d.endDate})`,
        });

        res.status(201).json({ ok: true, idempotentReplay: false, data: payload });
      } finally {
        inFlightLockerLocks.delete(lockerId);
      }
    }
  );

  /* ============================================================================
   * MODULE 7 — PAYMENT METHODS (ADMIN & OWNER ONLY) + COMPLIMENTARY DAYS (ADMIN ONLY)
   * ============================================================================ */

  router.get('/payment-methods', requireAuth, async (req, res) => {
    const actor = req.authUser!;
    const permitted = fallbackPaymentMethods.filter((m) =>
      canUserUsePaymentMethod(m, { id: actor.id, role: actor.role })
    );
    res.json({
      ok: true,
      data: fallbackPaymentMethods,
      permittedForCurrentUser: permitted,
    });
  });

  router.post(
    '/payment-methods',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    async (req, res) => {
      const parsed = paymentMethodConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const pm = parsed.data;
      const actor = req.authUser!;
      const nowIso = getKuwaitDateTime().isoTimestamp;

      const idx = fallbackPaymentMethods.findIndex((x) => x.id === pm.id);
      const record: PaymentMethodConfig = {
        ...pm,
        createdAt: idx >= 0 ? fallbackPaymentMethods[idx].createdAt : nowIso,
        updatedAt: nowIso,
      };
      if (idx >= 0) {
        fallbackPaymentMethods[idx] = record;
      } else {
        fallbackPaymentMethods.push(record);
      }

      if (isOracleConnected()) {
        try {
          await withConnection(async (conn) => {
            await conn.execute(
              `MERGE INTO payment_methods_config dst
               USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
               WHEN MATCHED THEN UPDATE SET
                 code = :code, channel_bucket = :channelBucket, name_en = :nameEn, name_ar = :nameAr,
                 enabled = :enabled, archived = :archived,
                 allowed_roles_json = :allowedRolesJson, allowed_user_ids_json = :allowedUserIdsJson,
                 updated_at = SYSTIMESTAMP
               WHEN NOT MATCHED THEN INSERT (
                 id, code, channel_bucket, name_en, name_ar, enabled, archived, is_built_in,
                 allowed_roles_json, allowed_user_ids_json
               ) VALUES (
                 :id, :code, :channelBucket, :nameEn, :nameAr, :enabled, :archived, :isBuiltIn,
                 :allowedRolesJson, :allowedUserIdsJson
               )`,
              {
                id: record.id,
                code: record.code,
                channelBucket: record.channelBucket,
                nameEn: record.nameEn,
                nameAr: record.nameAr,
                enabled: record.enabled ? 1 : 0,
                archived: record.archived ? 1 : 0,
                isBuiltIn: record.isBuiltIn ? 1 : 0,
                allowedRolesJson: JSON.stringify(record.allowedRoles),
                allowedUserIdsJson: JSON.stringify(record.allowedUserIds),
              },
              { autoCommit: true }
            );
          });
        } catch {
          // fallback already updated
        }
      }

      await recordStaffActivity({
        staffUserId: actor.id,
        staffUsername: actor.username,
        staffName: actor.fullNameEn,
        staffNameAr: actor.fullNameAr,
        staffRole: actor.role,
        module: 'settings',
        action: idx >= 0 ? 'PAYMENT_METHOD_UPDATED' : 'PAYMENT_METHOD_CREATED',
        targetType: 'payment_method',
        targetId: record.id,
        targetLabel: record.nameEn,
        summary: `${idx >= 0 ? 'Updated' : 'Created'} payment method "${record.nameEn}" (${record.enabled ? 'enabled' : 'disabled'}, roles: ${record.allowedRoles.join(', ') || 'specific users'})`,
      });

      res.status(idx >= 0 ? 200 : 201).json({ ok: true, data: record });
    }
  );

  router.delete(
    '/payment-methods/:id',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const actor = req.authUser!;
      const idx = fallbackPaymentMethods.findIndex((m) => m.id === req.params.id);
      if (idx < 0) {
        res.status(404).json({ ok: false, error: 'PAYMENT_METHOD_NOT_FOUND' });
        return;
      }
      const existing = fallbackPaymentMethods[idx];
      const isReferenced =
        existing.isBuiltIn || referencedPaymentMethodCodes.has(existing.code);

      if (isReferenced) {
        fallbackPaymentMethods[idx] = {
          ...existing,
          enabled: false,
          archived: true,
          updatedAt: getKuwaitDateTime().isoTimestamp,
        };
      } else {
        fallbackPaymentMethods.splice(idx, 1);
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
        data: isReferenced ? fallbackPaymentMethods[idx] : null,
      });
    }
  );

  /**
   * Module 7 — Strictly ADMIN-ONLY Complimentary Days (Grant Extra Days).
   * Owner (master_key), Manager, Reception, and Trainer MUST NOT have access.
   */
  router.post('/members/:id/complimentary-days', requireAuth, requireCsrf, async (req, res) => {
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

    const existingGrant = complimentaryIdempotencyCache.get(d.idempotencyKey);
    if (existingGrant) {
      res.status(200).json({ ok: true, idempotentReplay: true, data: existingGrant });
      return;
    }

    const todayIso = getKuwaitTodayIso();
    let currentEndDate = d.currentEndDate || todayIso;

    if (isOracleConnected()) {
      try {
        await withConnection(async (conn) => {
          const mRes = await conn.execute<Record<string, unknown>>(
            `SELECT end_date FROM members WHERE id = :id FOR UPDATE`,
            { id: memberId }
          );
          const row = mRes.rows?.[0];
          if (row?.END_DATE) {
            currentEndDate = String(row.END_DATE);
          }
          const nextEnd = shiftIsoDate(currentEndDate, d.extraDays);
          await conn.execute(
            `UPDATE members
                SET end_date = :nextEnd,
                    gate_sync_pending = 1,
                    gate_sync_status = 'pending',
                    gate_sync_version = NVL(gate_sync_version, 0) + 1
              WHERE id = :id`,
            { nextEnd, id: memberId },
            { autoCommit: true }
          );
        });
      } catch {
        // fallback below
      }
    }

    const preview = previewComplimentaryDays({
      actorRole: actor.role,
      member: {
        id: memberId,
        endDate: currentEndDate,
        status: 'active',
      } as Member,
      days: d.extraDays,
      reason: d.reason,
    });
    if (!preview.ok || !preview.oldEndDate || !preview.newEndDate) {
      res.status(400).json({ ok: false, error: preview.errorCode || 'INVALID_COMPLIMENTARY_DAYS' });
      return;
    }

    const kw = getKuwaitDateTime();
    const record = {
      memberId,
      oldEndDate: preview.oldEndDate,
      newEndDate: preview.newEndDate,
      extraDays: d.extraDays,
      reason: d.reason,
      revenueImpactKwd: 0,
      gateSyncStatus: 'pending' as const,
      grantedBy: actor.fullNameEn,
      timestamp: kw.isoTimestamp,
    };
    complimentaryIdempotencyCache.set(d.idempotencyKey, record);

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
      beforeSummary: `Expiry: ${preview.oldEndDate}`,
      afterSummary: `Expiry: ${preview.newEndDate} (Gate sync queued)`,
    });

    res.status(201).json({ ok: true, idempotentReplay: false, data: record });
  });

  /* ============================================================================
   * MODULE 9 — STAFF ACTIVITY LOGS (ADMIN & OWNER ONLY, IMMUTABLE)
   * ============================================================================ */

  router.get(
    '/activity-logs',
    requireAuth,
    requireRoles('master_key', 'admin'),
    async (req, res) => {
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
    }
  );

  router.post('/activity-logs/event', requireAuth, requireCsrf, async (req, res) => {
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
      summary: parsed.data.details,
      beforeSummary: parsed.data.beforeSummary,
      afterSummary: parsed.data.afterSummary,
    });
    res.status(201).json({ ok: true, data: saved });
  });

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
    async (req, res) => {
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
    }
  );
}
