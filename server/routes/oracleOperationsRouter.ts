import { academyAgeGroup, canEnrollInAcademy, isAdultPtEligible, samePtClientAndStart } from '../../src/lib/trainingEligibility.ts';
import { ApiRouteError, asyncHandler } from '../security/asyncHandler.ts';
import type { Router } from 'express';
import { isOracleConnected, withConnection } from '../db/oracle.ts';
import { recordAuditEvent, requireCsrf } from '../security/auth.ts';
import { setFallbackRolePermission } from '../security/fallbackUsers.ts';
import {
  requireAuth,
  requireRoles,
  requireSection,
  sanitizeStaffForRequest,
} from '../security/rbac.ts';
import {
  academySchema,
  bulkDeleteLockersSchema,
  bulkLockersSchema,
  inventoryAdjustmentSchema,
  inventorySchema,
  isValidIdParam,
  lockerSchema,
  memberPtCheckoutSchema,
  ptAssignmentSchema,
  ptLogSchema,
  rolePermissionUpdateSchema,
  settingsSchema,
  staffAttendanceSchema,
  staffSchema,
  supportTicketSchema,
  visitorSchema,
} from '../security/schemas.ts';
import { checkoutMemberPt } from '../services/memberPtCheckout.ts';
import { readMemberPtCatalogue } from './operationsDeskRouter.ts';
import { ensureOracleAvailable } from './oracleCoreRouter.ts';

export function registerOracleOperationsRoutes(router: Router): void {
  // Staff
  router.get('/staff', requireAuth, requireSection('trainers'), asyncHandler(async (req, res) => {
    if (!ensureOracleAvailable(res)) return;
    try {
      const rows = await withConnection(async (conn) => {
        const result = await conn.execute<Record<string, unknown>>(
          `SELECT * FROM staff_members ORDER BY staff_code ASC`
        );
        return (result.rows || []).map((r) =>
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
        );
      });
      res.json({ ok: true, data: rows });
    } catch {
      res.status(500).json({ ok: false, error: 'STAFF_FETCH_FAILED' });
    }
  }));

  router.post(
    '/staff',
    requireAuth,
    requireCsrf,
    requireSection('trainers'),
    requireRoles('master_key', 'admin', 'manager'),
    asyncHandler(async (req, res) => {
      const parsed = staffSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const s = parsed.data;
      try {
        await withConnection(async (conn) => {
          const baseBinds = {
            id: s.id,
            staffCode: s.staffCode,
            fullNameEn: s.fullNameEn,
            fullNameAr: s.fullNameAr,
            role: s.role,
            specialtyEn: s.specialtyEn,
            specialtyAr: s.specialtyAr,
            phone: s.phone,
            email: s.email || null,
            civilId: s.civilId || null,
            dob: s.dob || null,
            hireDate: s.hireDate,
            nationality: s.nationality,
            address: s.address || null,
            emergencyContact: s.emergencyContact,
            salaryKwd: s.salaryKwd,
            shiftType: s.shiftType,
            shiftEn: s.shiftEn || null,
            shiftAr: s.shiftAr || null,
            prayerBreakTime: s.prayerBreakTime || null,
            mealBreakTime: s.mealBreakTime || null,
            genderAssignment: s.genderAssignment,
            status: s.status,
            photoUrl: s.photoUrl || null,
          };
          try {
            await conn.execute(
              `MERGE INTO staff_members dst
               USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
               WHEN MATCHED THEN UPDATE SET
                 staff_code = :staffCode, full_name_en = :fullNameEn, full_name_ar = :fullNameAr,
                 role = :role, specialty_en = :specialtyEn, specialty_ar = :specialtyAr,
                 phone = :phone, email = :email, civil_id = :civilId, dob = :dob,
                 hire_date = :hireDate, id_card_valid_thru = :idCardValidThru,
                 nationality = :nationality, address = :address,
                 emergency_contact = :emergencyContact, salary_kwd = :salaryKwd,
                 shift_type = :shiftType, shift_en = :shiftEn, shift_ar = :shiftAr,
                 prayer_break_time = :prayerBreakTime, meal_break_time = :mealBreakTime,
                 gender_assignment = :genderAssignment, status = :status, photo_url = :photoUrl
               WHEN NOT MATCHED THEN INSERT (
                 id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar,
                 phone, email, civil_id, dob, hire_date, id_card_valid_thru, nationality, address,
                 emergency_contact, salary_kwd, shift_type, shift_en, shift_ar,
                 prayer_break_time, meal_break_time, gender_assignment, status, photo_url
               ) VALUES (
                 :id, :staffCode, :fullNameEn, :fullNameAr, :role, :specialtyEn, :specialtyAr,
                 :phone, :email, :civilId, :dob, :hireDate, :idCardValidThru, :nationality, :address,
                 :emergencyContact, :salaryKwd, :shiftType, :shiftEn, :shiftAr,
                 :prayerBreakTime, :mealBreakTime, :genderAssignment, :status, :photoUrl
               )`,
              { ...baseBinds, idCardValidThru: s.idCardValidThru || null },
              { autoCommit: true }
            );
          } catch (err) {
            // Backward-compatibility fallback if database/06_security_integrity_upgrade.sql is not yet applied
            if (!(err instanceof Error && err.message.includes('ORA-00904'))) {
              throw err;
            }
            await conn.execute(
              `MERGE INTO staff_members dst
               USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
               WHEN MATCHED THEN UPDATE SET
                 staff_code = :staffCode, full_name_en = :fullNameEn, full_name_ar = :fullNameAr,
                 role = :role, specialty_en = :specialtyEn, specialty_ar = :specialtyAr,
                 phone = :phone, email = :email, civil_id = :civilId, dob = :dob,
                 hire_date = :hireDate, nationality = :nationality, address = :address,
                 emergency_contact = :emergencyContact, salary_kwd = :salaryKwd,
                 shift_type = :shiftType, shift_en = :shiftEn, shift_ar = :shiftAr,
                 prayer_break_time = :prayerBreakTime, meal_break_time = :mealBreakTime,
                 gender_assignment = :genderAssignment, status = :status, photo_url = :photoUrl
               WHEN NOT MATCHED THEN INSERT (
                 id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar,
                 phone, email, civil_id, dob, hire_date, nationality, address,
                 emergency_contact, salary_kwd, shift_type, shift_en, shift_ar,
                 prayer_break_time, meal_break_time, gender_assignment, status, photo_url
               ) VALUES (
                 :id, :staffCode, :fullNameEn, :fullNameAr, :role, :specialtyEn, :specialtyAr,
                 :phone, :email, :civilId, :dob, :hireDate, :nationality, :address,
                 :emergencyContact, :salaryKwd, :shiftType, :shiftEn, :shiftAr,
                 :prayerBreakTime, :mealBreakTime, :genderAssignment, :status, :photoUrl
               )`,
              baseBinds,
              { autoCommit: true }
            );
          }
        });
        res.status(201).json({ ok: true, data: sanitizeStaffForRequest(s, req) });
      } catch {
        res.status(500).json({ ok: false, error: 'STAFF_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/staff/:id',
    requireAuth,
    requireCsrf,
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
            `DELETE FROM staff_members WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'STAFF_DELETE_FAILED' });
      }
    })
  );

  // Staff Attendance
  router.post(
    '/staff-attendance',
    requireAuth,
    requireCsrf,
    requireSection('trainers'),
    asyncHandler(async (req, res) => {
      const parsed = staffAttendanceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const sa = parsed.data;
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `MERGE INTO staff_attendance dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET
               login_time = :loginTime, logout_time = :logoutTime,
               prayer_break_start = :prayerBreakStart, prayer_break_end = :prayerBreakEnd,
               meal_break_type = :mealBreakType, meal_break_start = :mealBreakStart,
               meal_break_end = :mealBreakEnd, status = :status
             WHEN NOT MATCHED THEN INSERT (
               id, staff_id, staff_code, staff_name_en, staff_name_ar, role, shift_type,
               attendance_date, login_time, logout_time, prayer_break_start,
               prayer_break_end, meal_break_type, meal_break_start, meal_break_end, status
             ) VALUES (
               :id, :staffId, :staffCode, :staffNameEn, :staffNameAr, :role, :shiftType,
               :attendanceDate, :loginTime, :logoutTime, :prayerBreakStart,
               :prayerBreakEnd, :mealBreakType, :mealBreakStart, :mealBreakEnd, :status
             )`,
            {
              id: sa.id,
              staffId: sa.staffId,
              staffCode: sa.staffCode,
              staffNameEn: sa.staffNameEn,
              staffNameAr: sa.staffNameAr,
              role: sa.role,
              shiftType: sa.shiftType,
              attendanceDate: sa.date,
              loginTime: sa.loginTime,
              logoutTime: sa.logoutTime || null,
              prayerBreakStart: sa.prayerBreakStart || null,
              prayerBreakEnd: sa.prayerBreakEnd || null,
              mealBreakType: sa.mealBreakType,
              mealBreakStart: sa.mealBreakStart || null,
              mealBreakEnd: sa.mealBreakEnd || null,
              status: sa.status,
            },
            { autoCommit: true }
          );
        });
        res.status(201).json({ ok: true, data: sa });
      } catch (error) {
        if (error instanceof Error && error.message.toUpperCase().includes('UQ_STAFF_OPEN_SHIFT')) {
          res.status(409).json({ ok: false, error: 'STAFF_ALREADY_CLOCKED_IN', message: 'This staff member is already clocked in.' });
          return;
        }
        res.status(500).json({ ok: false, error: 'STAFF_ATTENDANCE_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/staff-attendance/:id',
    requireAuth,
    requireCsrf,
    requireSection('trainers'),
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
            `DELETE FROM staff_attendance WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'STAFF_ATTENDANCE_DELETE_FAILED' });
      }
    })
  );

  // Inventory & Adjustments
  router.get('/inventory', requireAuth, requireSection('inventory'), asyncHandler(async (_req, res) => {
    if (!ensureOracleAvailable(res)) return;
    try {
      const rows = await withConnection(async (conn) => {
        const result = await conn.execute<Record<string, unknown>>(
          `SELECT * FROM inventory_items ORDER BY sku ASC`
        );
        return (result.rows || []).map((r) => ({
          id: r.ID,
          sku: r.SKU,
          nameEn: r.NAME_EN,
          nameAr: r.NAME_AR,
          category: r.CATEGORY,
          purchasePriceKwd: Number(r.PURCHASE_PRICE_KWD),
          sellingPriceKwd: Number(r.SELLING_PRICE_KWD),
          stock: Number(r.STOCK),
          lowStockThreshold: Number(r.LOW_STOCK_THRESHOLD),
          batchNumber: r.BATCH_NUMBER || '',
          expiryDate: r.EXPIRY_DATE || '',
          isActive: Number(r.IS_ACTIVE ?? 1) === 1,
        }));
      });
      res.json({ ok: true, data: rows });
    } catch {
      res.status(500).json({ ok: false, error: 'INVENTORY_FETCH_FAILED' });
    }
  }));

  router.post(
    '/inventory',
    requireAuth,
    requireCsrf,
    requireSection('inventory'),
    asyncHandler(async (req, res) => {
      const parsed = inventorySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const i = parsed.data;
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `MERGE INTO inventory_items dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET
               sku = :sku, name_en = :nameEn, name_ar = :nameAr, category = :category,
               purchase_price_kwd = :purchasePriceKwd, selling_price_kwd = :sellingPriceKwd,
               stock = :stock, low_stock_threshold = :lowStockThreshold,
               batch_number = :batchNumber, expiry_date = :expiryDate, is_active = :isActive
             WHEN NOT MATCHED THEN INSERT (
               id, sku, name_en, name_ar, category, purchase_price_kwd, selling_price_kwd,
               stock, low_stock_threshold, batch_number, expiry_date, is_active
             ) VALUES (
               :id, :sku, :nameEn, :nameAr, :category, :purchasePriceKwd, :sellingPriceKwd,
               :stock, :lowStockThreshold, :batchNumber, :expiryDate, :isActive
             )`,
            {
              id: i.id,
              sku: i.sku,
              nameEn: i.nameEn,
              nameAr: i.nameAr,
              category: i.category,
              purchasePriceKwd: i.purchasePriceKwd,
              sellingPriceKwd: i.sellingPriceKwd,
              stock: i.stock,
              lowStockThreshold: i.lowStockThreshold,
              batchNumber: i.batchNumber || null,
              expiryDate: i.expiryDate || null,
              isActive: i.isActive ? 1 : 0,
            },
            { autoCommit: true }
          );
        });
        res.status(201).json({ ok: true, data: i });
      } catch (error) {
        if (error instanceof Error && error.message.includes('ORA-00001')) {
          res.status(409).json({ ok: false, error: 'DUPLICATE_SKU', message: 'This SKU already exists.' });
          return;
        }
        res.status(500).json({ ok: false, error: 'INVENTORY_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/inventory/:id',
    requireAuth,
    requireCsrf,
    requireSection('inventory'),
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
            `DELETE FROM inventory_items WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'INVENTORY_DELETE_FAILED' });
      }
    })
  );

  router.post(
    '/inventory-adjustments',
    requireAuth,
    requireCsrf,
    requireSection('inventory'),
    asyncHandler(async (req, res) => {
      const parsed = inventoryAdjustmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const adj = parsed.data;
      const actorName = req.authUser?.fullNameEn || adj.adjustedBy;
      try {
        const result = await withConnection(async (conn) => {
          const itemRes = await conn.execute<Record<string, unknown>>(
            `SELECT id FROM inventory_items WHERE id = :itemId FETCH FIRST 1 ROWS ONLY`,
            { itemId: adj.itemId }
          );
          if ((itemRes.rows || []).length === 0) {
            return { errorStatus: 400 as const, errorCode: 'INVALID_INVENTORY_ITEM' };
          }
          await conn.execute(
            `MERGE INTO inventory_adjustments dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET is_cancelled = :isCancelled
             WHEN NOT MATCHED THEN INSERT (
               id, item_id, item_name_en, item_name_ar, delta, reason, adjusted_by, created_at, is_cancelled
             ) VALUES (
               :id, :itemId, :itemNameEn, :itemNameAr, :delta, :reason, :adjustedBy, :createdAt, :isCancelled
             )`,
            {
              id: adj.id,
              itemId: adj.itemId,
              itemNameEn: adj.itemNameEn,
              itemNameAr: adj.itemNameAr,
              delta: adj.delta,
              reason: adj.reason,
              adjustedBy: actorName,
              createdAt: adj.createdAt,
              isCancelled: adj.cancelled ? 1 : 0,
            },
            { autoCommit: true }
          );
          return { ok: true as const };
        });
        if ('errorStatus' in result && result.errorStatus) {
          res.status(result.errorStatus).json({ ok: false, error: result.errorCode });
          return;
        }
        res.status(201).json({ ok: true, data: { ...adj, adjustedBy: actorName } });
      } catch {
        res.status(500).json({ ok: false, error: 'INVENTORY_ADJ_FAILED' });
      }
    })
  );

  router.delete(
    '/inventory-adjustments/:id',
    requireAuth,
    requireCsrf,
    requireSection('inventory'),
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
            `DELETE FROM inventory_adjustments WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'INVENTORY_ADJ_DELETE_FAILED' });
      }
    })
  );

  router.post('/pt/checkout', requireAuth, requireCsrf, requireSection('personal_training'),
    requireRoles('master_key', 'admin', 'manager', 'reception'), asyncHandler(async (req, res) => {
      const parsed = memberPtCheckoutSchema.safeParse(req.body);
      if (!parsed.success) throw new ApiRouteError(400, 'VALIDATION_ERROR', 'Check the member PT checkout fields.');
      if (!ensureOracleAvailable(res)) return;
      const booking = await checkoutMemberPt(parsed.data, req.authUser!, async () => (await readMemberPtCatalogue()).plans);
      res.status(201).json({ ok: true, data: booking });
    }));

  // Personal Training & Logs (with payment method & receipt tracking)
  router.post(
    '/pt',
    requireAuth,
    requireCsrf,
    requireSection('personal_training'),
    asyncHandler(async (req, res) => {
      const parsed = ptAssignmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const pt = parsed.data;
      try {
        await withConnection(async (conn) => {
          const previous = (await conn.execute<{
            MEMBER_ID: string | null; CLIENT_TYPE: 'member' | 'non_member' | null; START_DATE: string;
            CATEGORY: typeof pt.category; WALK_IN_DOB: string | null;
          }>(
            'SELECT member_id, client_type, start_date, category, walk_in_dob FROM pt_assignments WHERE id = :id FOR UPDATE',
            { id: pt.id }
          )).rows?.[0];
          if (!previous && pt.clientType === 'member') {
            throw new ApiRouteError(409, 'USE_PT_CHECKOUT', 'Use member PT checkout to create an assignment and receipt together.');
          }
          if (pt.clientType === 'non_member' && previous?.CLIENT_TYPE !== 'non_member') {
            throw new ApiRouteError(409, 'USE_OPERATIONS_DESK', 'Register non-member PT clients in the Operations desk.');
          }
          const booking = { ...pt, category: pt.category ?? undefined, walkInDob: pt.walkInDob ?? undefined };
          if (!previous || !samePtClientAndStart({
            memberId: previous.MEMBER_ID ?? '', clientType: previous.CLIENT_TYPE ?? undefined,
            startDate: previous.START_DATE, category: previous.CATEGORY ?? undefined,
            walkInDob: previous.WALK_IN_DOB ?? undefined,
          }, booking)) {
            const dob = pt.clientType === 'non_member' ? booking.walkInDob
              : (await conn.execute<{ DOB: string | null }>(
                'SELECT dob FROM members WHERE id = :id', { id: pt.memberId }
              )).rows?.[0]?.DOB ?? undefined;
            if (pt.category === 'gym_youth' || !isAdultPtEligible(dob, pt.startDate)) {
              throw new ApiRouteError(400, 'PT_AGE_INELIGIBLE', 'Personal Training requires a date of birth showing age 18+.');
            }
          }
          await conn.execute(
            `MERGE INTO pt_assignments dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET
               member_id = :memberId, client_type = :clientType,
               walk_in_name_en = :walkInNameEn, walk_in_name_ar = :walkInNameAr,
               walk_in_phone = :walkInPhone, walk_in_dob = :walkInDob, category = :category,
               session_duration_mins = :sessionDurationMins, trainer_id = :trainerId,
               package_name_en = :packageNameEn, package_name_ar = :packageNameAr,
               total_sessions = :totalSessions, completed_sessions = :completedSessions,
               price_kwd = :priceKwd, payment_method = :paymentMethod,
               payment_breakdown_json = :paymentBreakdownJson, receipt_id = :receiptId,
               start_date = :startDate, goal_en = :goalEn,
               goal_ar = :goalAr, status = :status
             WHEN NOT MATCHED THEN INSERT (
               id, member_id, client_type, walk_in_name_en, walk_in_name_ar, walk_in_phone, walk_in_dob,
               category, session_duration_mins, trainer_id, package_name_en, package_name_ar,
               total_sessions, completed_sessions, price_kwd, payment_method,
               payment_breakdown_json, receipt_id, start_date, goal_en, goal_ar, status
             ) VALUES (
               :id, :memberId, :clientType, :walkInNameEn, :walkInNameAr, :walkInPhone, :walkInDob,
               :category, :sessionDurationMins, :trainerId, :packageNameEn, :packageNameAr,
               :totalSessions, :completedSessions, :priceKwd, :paymentMethod,
               :paymentBreakdownJson, :receiptId, :startDate, :goalEn, :goalAr, :status
             )`,
            {
              id: pt.id,
              memberId: pt.clientType === 'member' ? pt.memberId : null,
              clientType: pt.clientType,
              walkInNameEn: pt.walkInNameEn || null,
              walkInNameAr: pt.walkInNameAr || null,
              walkInPhone: pt.walkInPhone || null,
              walkInDob: pt.clientType === 'non_member' ? pt.walkInDob ?? null : null,
              category: pt.category || null,
              sessionDurationMins: pt.sessionDurationMins,
              trainerId: pt.trainerId,
              packageNameEn: pt.packageNameEn,
              packageNameAr: pt.packageNameAr,
              totalSessions: pt.totalSessions,
              completedSessions: pt.completedSessions,
              priceKwd: pt.priceKwd,
              paymentMethod: pt.paymentMethod,
              paymentBreakdownJson: pt.paymentBreakdown ? JSON.stringify(pt.paymentBreakdown) : null,
              receiptId: pt.receiptId || null,
              startDate: pt.startDate,
              goalEn: pt.goalEn || null,
              goalAr: pt.goalAr || null,
              status: pt.status,
            },
            { autoCommit: true }
          );
        });
        res.status(201).json({ ok: true, data: pt });
      } catch (error) {
        if (error instanceof ApiRouteError) {
          res.status(error.status).json({ ok: false, error: error.code, message: error.message });
          return;
        }
        res.status(500).json({ ok: false, error: 'PT_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/pt/:id',
    requireAuth,
    requireCsrf,
    requireSection('personal_training'),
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
            `DELETE FROM pt_assignments WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'PT_DELETE_FAILED' });
      }
    })
  );

  router.post(
    '/pt-logs',
    requireAuth,
    requireCsrf,
    requireSection('personal_training'),
    asyncHandler(async (req, res) => {
      const parsed = ptLogSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const l = parsed.data;
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `MERGE INTO pt_session_logs dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET
               session_date = :sessionDate, session_time = :sessionTime, notes = :notes
             WHEN NOT MATCHED THEN INSERT (
               id, assignment_id, member_id, trainer_id, session_date, session_time, notes
             ) VALUES (
               :id, :assignmentId, :memberId, :trainerId, :sessionDate, :sessionTime, :notes
             )`,
            {
              id: l.id,
              assignmentId: l.assignmentId,
              memberId: l.memberId || null,
              trainerId: l.trainerId,
              sessionDate: l.date,
              sessionTime: l.time,
              notes: l.notes || '',
            },
            { autoCommit: true }
          );
        });
        res.status(201).json({ ok: true, data: l });
      } catch {
        res.status(500).json({ ok: false, error: 'PT_LOG_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/pt-logs/:id',
    requireAuth,
    requireCsrf,
    requireSection('personal_training'),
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
            `DELETE FROM pt_session_logs WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'PT_LOG_DELETE_FAILED' });
      }
    })
  );

  // Lockers (single & bulk custom index batch up to 1,000 lockers)
  router.post(
    '/lockers',
    requireAuth,
    requireCsrf,
    requireSection('lockers'),
    asyncHandler(async (req, res) => {
      const parsed = lockerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const l = parsed.data;
      if (l.status === 'occupied' || l.assignedMemberId) {
        res.status(409).json({ ok: false, error: 'LOCKER_ASSIGNMENT_REQUIRED', message: 'Use the locker assignment form.' });
        return;
      }
      try {
        const saved = await withConnection(async (conn) => {
          const result = await conn.execute(
            `MERGE INTO lockers dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET
               locker_number = :lockerNumber, gender = :gender, status = :status, size_code = :sizeCode,
               monthly_fee_kwd = :monthlyFeeKwd, deposit_kwd = :depositKwd, zone_name = :zone
               WHERE dst.status <> 'occupied'
             WHEN NOT MATCHED THEN INSERT (
               id, locker_number, gender, status, size_code, monthly_fee_kwd, deposit_kwd, zone_name
             ) VALUES (
               :id, :lockerNumber, :gender, :status, :sizeCode, :monthlyFeeKwd, :depositKwd, :zone
             )`,
            {
              id: l.id, lockerNumber: l.lockerNumber.toUpperCase(), gender: l.gender, status: l.status, sizeCode: l.size,
              monthlyFeeKwd: l.monthlyFeeKwd, depositKwd: l.depositKwd, zone: l.zone ?? null,
            },
            { autoCommit: true }
          );
          return result.rowsAffected === 1;
        });
        if (!saved) {
          res.status(409).json({ ok: false, error: 'LOCKER_ALREADY_OCCUPIED', message: 'Release the current booking first.' });
          return;
        }
        res.status(201).json({ ok: true, data: l });
      } catch (error) {
        if (error instanceof Error && error.message.includes('ORA-00001')) {
          res.status(409).json({ ok: false, error: 'DUPLICATE_LOCKER_NUMBER', message: 'This locker number already exists.' });
          return;
        }
        res.status(500).json({ ok: false, error: 'LOCKER_SAVE_FAILED' });
      }
    })
  );

  router.post(
    '/lockers/bulk',
    requireAuth,
    requireCsrf,
    requireSection('lockers'),
    asyncHandler(async (req, res) => {
      const parsed = bulkLockersSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const byNumber = new Map(parsed.data.lockers.map((locker) => [locker.lockerNumber.toUpperCase(), locker]));
      try {
        const added = await withConnection(async (conn) => {
          const inserted = [];
          for (const lockerNumber of [...byNumber.keys()].sort()) {
            const locker = byNumber.get(lockerNumber)!;
            const status = locker.status === 'maintenance' ? 'maintenance' : 'available';
            try {
              const result = await conn.execute(
                `MERGE INTO lockers dst
                 USING (SELECT :lockerNumber AS locker_number FROM DUAL) src
                    ON (UPPER(dst.locker_number) = src.locker_number)
                 WHEN NOT MATCHED THEN INSERT (id, locker_number, gender, status, size_code, zone_name, monthly_fee_kwd, deposit_kwd)
                 VALUES (:id, :lockerNumber, :gender, :status, :sizeCode, :zone, :monthlyFeeKwd, :depositKwd)`,
                {
                  id: locker.id, lockerNumber, gender: locker.gender, status, sizeCode: locker.size, zone: locker.zone ?? null,
                  monthlyFeeKwd: locker.monthlyFeeKwd, depositKwd: locker.depositKwd,
                }
              );
              if (result.rowsAffected === 1) {
                inserted.push({
                  id: locker.id, lockerNumber, gender: locker.gender, status, size: locker.size, zone: locker.zone,
                  monthlyFeeKwd: locker.monthlyFeeKwd, depositKwd: locker.depositKwd,
                });
              }
            } catch (error) {
              if (!(error instanceof Error) || !error.message.includes('ORA-00001')) throw error;
              const existing = await conn.execute(
                'SELECT id FROM lockers WHERE UPPER(locker_number) = :lockerNumber', { lockerNumber }
              );
              if (!existing.rows?.length) throw error;
            }
          }
          await conn.commit();
          return inserted;
        });
        res.status(201).json({ ok: true, count: added.length, data: added });
      } catch {
        res.status(500).json({ ok: false, error: 'LOCKERS_BULK_FAILED' });
      }
    })
  );

  router.post('/lockers/bulk-delete', requireAuth, requireCsrf, requireSection('lockers'),
    requireRoles('master_key', 'admin', 'manager'), asyncHandler(async (req, res) => {
      const parsed = bulkDeleteLockersSchema.safeParse(req.body);
      if (!parsed.success) throw new ApiRouteError(400, 'VALIDATION_ERROR', 'Select between 1 and 1,000 lockers.');
      if (!ensureOracleAvailable(res)) return;
      const ids = [...new Set(parsed.data.ids)].sort();
      const binds = Object.fromEntries(ids.map((id, index) => [`id${index}`, id]));
      const where = `id IN (${Object.keys(binds).map((name) => `:${name}`).join(', ')}) AND status <> 'occupied'`;
      const removed = await withConnection(async (conn) => {
        const eligible = (await conn.execute<{ ID: string }>(
          `SELECT id FROM lockers WHERE ${where} ORDER BY id FOR UPDATE`, binds,
        )).rows ?? [];
        const eligibleSet = new Set(eligible.map((row) => row.ID));
        if (!eligibleSet.size) return [];
        const lockedBinds = Object.fromEntries(Object.entries(binds).filter(([, id]) => eligibleSet.has(id)));
        const deletion = await conn.execute(
          `DELETE FROM lockers WHERE id IN (${Object.keys(lockedBinds).map((name) => `:${name}`).join(', ')}) AND status <> 'occupied'`,
          lockedBinds,
        );
        if (deletion.rowsAffected !== eligibleSet.size) {
          throw new ApiRouteError(409, 'LOCKER_CHANGED', 'A locker changed during removal. Review the range again.');
        }
        await conn.commit();
        return [...eligibleSet];
      });
      res.json({ ok: true, data: removed });
    })
  );

  router.delete(
    '/lockers/:id',
    requireAuth,
    requireCsrf,
    requireSection('lockers'),
    requireRoles('master_key', 'admin', 'manager'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      try {
        const removed = await withConnection(async (conn) => {
          return conn.execute(
            `DELETE FROM lockers WHERE id = :id AND status <> 'occupied'`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        if (removed.rowsAffected !== 1) {
          res.status(409).json({ ok: false, error: 'LOCKER_NOT_REMOVED', message: 'Release the current booking before deleting this locker.' });
          return;
        }
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'LOCKER_DELETE_FAILED' });
      }
    })
  );

  router.patch('/lockers/:id/size', requireAuth, requireCsrf, requireSection('lockers'),
    requireRoles('master_key', 'admin', 'manager'), asyncHandler(async (req, res) => {
      const { size } = req.body ?? {};
      const { id } = req.params;
      if (!isValidIdParam(id) || (size !== 'small' && size !== 'big')) {
        res.status(400).json({ ok: false, error: 'INVALID_LOCKER_SIZE' });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const updated = await withConnection((conn) => conn.execute(
        "UPDATE lockers SET size_code = :size WHERE id = :id AND status <> 'occupied'",
        { id, size }, { autoCommit: true }
      ));
      if (!updated.rowsAffected) {
        res.status(409).json({ ok: false, message: 'Only an unbooked locker can change size.' });
        return;
      }
      res.json({ ok: true });
    })
  );

  // Academy Programs & Enrollments
  router.post(
    '/academy',
    requireAuth,
    requireCsrf,
    requireSection('academy'),
    asyncHandler(async (req, res) => {
      const parsed = academySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const a = { ...parsed.data, ageGroup: academyAgeGroup(parsed.data) };
      try {
        await withConnection(async (conn) => {
          const existing = await conn.execute(
            'SELECT id FROM academy_programs WHERE id = :id FOR UPDATE', { id: a.id }
          );
          if (!existing.rows?.length) {
            throw new ApiRouteError(409, 'USE_OPERATIONS_DESK', 'Create new Academy plans in the Academy desk.');
          }
          await conn.execute(
            `MERGE INTO academy_programs dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET
               name_en = :nameEn, name_ar = :nameAr, discipline = :discipline,
               coach_id = :coachId, gender_eligibility = :genderEligibility,
               age_group = :ageGroup, classes_count = :classesCount,
               session_duration_mins = :sessionDurationMins,
               schedule_en = :scheduleEn, schedule_ar = :scheduleAr,
               policy_en = :policyEn, policy_ar = :policyAr,
               weekly_slots_json = :weeklySlotsJson,
               fee_kwd = :feeKwd, payment_method = :paymentMethod,
               payment_breakdown_json = :paymentBreakdownJson, receipt_id = :receiptId,
               capacity = :capacity, is_active = :isActive
             WHEN NOT MATCHED THEN INSERT (
               id, name_en, name_ar, discipline, coach_id, gender_eligibility, age_group,
               classes_count, session_duration_mins, schedule_en, schedule_ar,
               policy_en, policy_ar, weekly_slots_json, fee_kwd, payment_method,
               payment_breakdown_json, receipt_id, capacity, is_active
             ) VALUES (
               :id, :nameEn, :nameAr, :discipline, :coachId, :genderEligibility, :ageGroup,
               :classesCount, :sessionDurationMins, :scheduleEn, :scheduleAr,
               :policyEn, :policyAr, :weeklySlotsJson, :feeKwd, :paymentMethod,
               :paymentBreakdownJson, :receiptId, :capacity, :isActive
             )`,
            {
              id: a.id,
              nameEn: a.nameEn,
              nameAr: a.nameAr,
              discipline: a.discipline,
              coachId: a.coachId,
              genderEligibility: a.genderEligibility,
              ageGroup: a.ageGroup || null,
              classesCount: a.classesCount ?? null,
              sessionDurationMins: a.sessionDurationMins ?? null,
              scheduleEn: a.scheduleEn,
              scheduleAr: a.scheduleAr,
              policyEn: a.policyEn || null,
              policyAr: a.policyAr || null,
              weeklySlotsJson: a.weeklySlots ? JSON.stringify(a.weeklySlots) : null,
              feeKwd: a.feeKwd,
              paymentMethod: a.paymentMethod || 'knet',
              paymentBreakdownJson: a.paymentBreakdown ? JSON.stringify(a.paymentBreakdown) : null,
              receiptId: a.receiptId || null,
              capacity: a.capacity,
              isActive: a.isActive ? 1 : 0,
            },
            { autoCommit: false }
          );

          const enrolled = (await conn.execute<{ MEMBER_ID: string }>(
            'SELECT member_id FROM academy_enrollments WHERE program_id = :id', { id: a.id }
          )).rows ?? [];
          const existingIds = new Set(enrolled.map((member) => member.MEMBER_ID));
          const addedIds = [...new Set(a.enrolledMemberIds)].filter((id) => !existingIds.has(id));
          if (addedIds.length) {
            if (!a.isActive || new Set(a.enrolledMemberIds).size > a.capacity) {
              throw new ApiRouteError(409, 'ACADEMY_FULL_OR_INACTIVE', 'The Academy program is full or inactive.');
            }
            const placeholders = addedIds.map((_, index) => `:${index + 1}`).join(', ');
            const eligible = (await conn.execute<{ DOB: string | null; GENDER: 'men' | 'women' }>(
              `SELECT dob, gender FROM members WHERE id IN (${placeholders})`, addedIds
            )).rows ?? [];
            if (eligible.length !== addedIds.length ||
                eligible.some((member) => !canEnrollInAcademy(a, { dob: member.DOB ?? undefined, gender: member.GENDER }))) {
              throw new ApiRouteError(400, 'ACADEMY_AGE_INELIGIBLE', 'New enrollments require a matching date of birth and program eligibility.');
            }
          }

          await conn.execute(
            `DELETE FROM academy_enrollments WHERE program_id = :pid`,
            { pid: a.id },
            { autoCommit: false }
          );
          for (const mid of new Set(a.enrolledMemberIds)) {
            await conn.execute(
              `INSERT INTO academy_enrollments (program_id, member_id) VALUES (:pid, :mid)`,
              { pid: a.id, mid },
              { autoCommit: false }
            );
          }
          await conn.commit();
        });
        res.status(201).json({ ok: true, data: a });
      } catch (error) {
        if (error instanceof ApiRouteError) {
          res.status(error.status).json({ ok: false, error: error.code, message: error.message });
          return;
        }
        res.status(500).json({ ok: false, error: 'ACADEMY_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/academy/:id',
    requireAuth,
    requireCsrf,
    requireSection('academy'),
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
            `DELETE FROM academy_programs WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'ACADEMY_DELETE_FAILED' });
      }
    })
  );

  // Daily Visitors
  router.post(
    '/visitors',
    requireAuth,
    requireCsrf,
    requireSection('visitors'),
    asyncHandler(async (req, res) => {
      const parsed = visitorSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const v = parsed.data;
      try {
        await withConnection(async (conn) => {
          const existing = await conn.execute(
            'SELECT id FROM daily_visitors WHERE id = :id FOR UPDATE', { id: v.id }
          );
          if (!existing.rows?.length) {
            throw new ApiRouteError(409, 'USE_OPERATIONS_DESK', 'Register new visitors in the Operations desk.');
          }
          await conn.execute(
            `MERGE INTO daily_visitors dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET
               full_name_en = :fullNameEn, full_name_ar = :fullNameAr, phone = :phone,
               civil_id = :civilId, gender = :gender, visit_date = :visitDate,
               valid_until_date = :validUntilDate, pass_plan = :passPlan,
               check_out_time = :checkOutTime, pass_fee_kwd = :passFeeKwd,
               payment_method = :paymentMethod, payment_breakdown_json = :paymentBreakdownJson,
               receipt_id = :receiptId,
               purpose_en = :purposeEn, purpose_ar = :purposeAr,
               converted_member_id = :convertedMemberId, status = :status
             WHEN NOT MATCHED THEN INSERT (
               id, visitor_code, full_name_en, full_name_ar, phone, civil_id, gender,
               visit_date, valid_until_date, pass_plan, check_in_time, check_out_time, pass_fee_kwd,
               payment_method, payment_breakdown_json, receipt_id,
               purpose_en, purpose_ar, converted_member_id, status
             ) VALUES (
               :id, :visitorCode, :fullNameEn, :fullNameAr, :phone, :civilId, :gender,
               :visitDate, :validUntilDate, :passPlan, :checkInTime, :checkOutTime, :passFeeKwd,
               :paymentMethod, :paymentBreakdownJson, :receiptId,
               :purposeEn, :purposeAr, :convertedMemberId, :status
             )`,
            {
              id: v.id,
              visitorCode: v.visitorCode,
              fullNameEn: v.fullNameEn,
              fullNameAr: v.fullNameAr,
              phone: v.phone,
              civilId: v.civilId || '000000000000',
              gender: v.gender,
              visitDate: v.visitDate,
              validUntilDate: v.validUntilDate || v.visitDate,
              passPlan: v.passPlan,
              checkInTime: v.checkInTime,
              checkOutTime: v.checkOutTime || null,
              passFeeKwd: v.passFeeKwd,
              paymentMethod: v.paymentMethod,
              paymentBreakdownJson: v.paymentBreakdown ? JSON.stringify(v.paymentBreakdown) : null,
              receiptId: v.receiptId || null,
              purposeEn: v.purposeEn || null,
              purposeAr: v.purposeAr || null,
              convertedMemberId: v.convertedMemberId || null,
              status: v.status,
            },
            { autoCommit: true }
          );
        });
        res.status(201).json({ ok: true, data: v });
      } catch (error) {
        if (error instanceof ApiRouteError) {
          res.status(error.status).json({ ok: false, error: error.code, message: error.message });
          return;
        }
        res.status(500).json({ ok: false, error: 'VISITOR_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/visitors/:id',
    requireAuth,
    requireCsrf,
    requireSection('visitors'),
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
            `DELETE FROM daily_visitors WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'VISITOR_DELETE_FAILED' });
      }
    })
  );

  // Settings
  router.get('/settings/gym-profile', requireAuth, asyncHandler(async (_req, res) => {
    if (!ensureOracleAvailable(res)) return;
    try {
      const settings = await withConnection(async (conn) => {
        const result = await conn.execute<Record<string, unknown>>(
          `SELECT * FROM gym_settings WHERE id = 'default'`
        );
        const r = result.rows?.[0];
        if (!r) return null;
        return {
          gymNameEn: r.GYM_NAME_EN,
          gymNameAr: r.GYM_NAME_AR,
          taglineEn: r.TAGLINE_EN,
          taglineAr: r.TAGLINE_AR,
          logoUrl: r.LOGO_URL,
          logoBackdrop: r.LOGO_BACKDROP || 'dark',
          addressEn: r.ADDRESS_EN,
          addressAr: r.ADDRESS_AR,
          phone: r.PHONE,
          email: r.EMAIL,
          website: r.WEBSITE,
          instagram: r.INSTAGRAM || undefined,
          operatingHoursEn: r.OPERATING_HOURS_EN || undefined,
          operatingHoursAr: r.OPERATING_HOURS_AR || undefined,
          crNumber: r.CR_NUMBER,
          termsEn: r.TERMS_EN,
          termsAr: r.TERMS_AR,
          signatureName: r.SIGNATURE_NAME,
          stampLabel: r.STAMP_LABEL,
          showStamp: Number(r.SHOW_STAMP) === 1,
          receiptFooterEn: r.RECEIPT_FOOTER_EN,
          receiptFooterAr: r.RECEIPT_FOOTER_AR,
          receiptPrefix: r.RECEIPT_PREFIX,
          primaryColor: r.PRIMARY_COLOR,
          accentColor: r.ACCENT_COLOR,
          defaultReceiptFormat: r.DEFAULT_RECEIPT_FORMAT,
          taxRatePercent: Number(r.TAX_RATE_PERCENT),
          roundingDecimals: Number(r.ROUNDING_DECIMALS),
          maxDiscountPercent: Number(r.MAX_DISCOUNT_PERCENT),
          ramadanModeEnabled: Number(r.RAMADAN_MODE_ENABLED) === 1,
          ramadanHoursEn: r.RAMADAN_HOURS_EN,
          ramadanHoursAr: r.RAMADAN_HOURS_AR,
        };
      });
      res.json({ ok: true, data: settings });
    } catch {
      res.status(500).json({ ok: false, error: 'SETTINGS_FETCH_FAILED' });
    }
  }));

  router.put(
    '/settings/gym-profile',
    requireAuth,
    requireCsrf,
    requireSection('settings'),
    asyncHandler(async (req, res) => {
      const parsed = settingsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const s = parsed.data;
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `UPDATE gym_settings SET
               gym_name_en = :gymNameEn, gym_name_ar = :gymNameAr,
               tagline_en = :taglineEn, tagline_ar = :taglineAr,
               logo_url = :logoUrl, logo_backdrop = :logoBackdrop,
               address_en = :addressEn, address_ar = :addressAr,
               phone = :phone, email = :email, website = :website, instagram = :instagram,
               operating_hours_en = :operatingHoursEn, operating_hours_ar = :operatingHoursAr,
               cr_number = :crNumber, terms_en = :termsEn, terms_ar = :termsAr,
               signature_name = :signatureName, stamp_label = :stampLabel,
               show_stamp = :showStamp, receipt_footer_en = :receiptFooterEn,
               receipt_footer_ar = :receiptFooterAr, receipt_prefix = :receiptPrefix,
               primary_color = :primaryColor, accent_color = :accentColor,
               default_receipt_format = :defaultReceiptFormat,
               tax_rate_percent = :taxRatePercent, rounding_decimals = :roundingDecimals,
               max_discount_percent = :maxDiscountPercent,
               ramadan_mode_enabled = :ramadanModeEnabled,
               ramadan_hours_en = :ramadanHoursEn, ramadan_hours_ar = :ramadanHoursAr,
               updated_at = SYSTIMESTAMP
             WHERE id = 'default'`,
            {
              gymNameEn: s.gymNameEn,
              gymNameAr: s.gymNameAr,
              taglineEn: s.taglineEn || null,
              taglineAr: s.taglineAr || null,
              logoUrl: s.logoUrl,
              logoBackdrop: s.logoBackdrop,
              addressEn: s.addressEn || null,
              addressAr: s.addressAr || null,
              phone: s.phone || null,
              email: s.email || null,
              website: s.website || null,
              instagram: s.instagram || null,
              operatingHoursEn: s.operatingHoursEn || null,
              operatingHoursAr: s.operatingHoursAr || null,
              crNumber: s.crNumber || null,
              termsEn: s.termsEn || null,
              termsAr: s.termsAr || null,
              signatureName: s.signatureName || null,
              stampLabel: s.stampLabel || null,
              showStamp: s.showStamp ? 1 : 0,
              receiptFooterEn: s.receiptFooterEn || null,
              receiptFooterAr: s.receiptFooterAr || null,
              receiptPrefix: s.receiptPrefix,
              primaryColor: s.primaryColor,
              accentColor: s.accentColor,
              defaultReceiptFormat: s.defaultReceiptFormat,
              taxRatePercent: s.taxRatePercent,
              roundingDecimals: s.roundingDecimals,
              maxDiscountPercent: s.maxDiscountPercent,
              ramadanModeEnabled: s.ramadanModeEnabled ? 1 : 0,
              ramadanHoursEn: s.ramadanHoursEn || null,
              ramadanHoursAr: s.ramadanHoursAr || null,
            },
            { autoCommit: true }
          );
        });
        await recordAuditEvent({
          actorUserId: req.authUser?.id,
          actorRole: req.authUser?.role,
          action: 'SETTINGS_UPDATED',
          targetType: 'gym_settings',
          ipAddress: req.ip,
          outcome: 'SUCCESS',
        });
        res.json({ ok: true, data: s });
      } catch {
        res.status(500).json({ ok: false, error: 'SETTINGS_SAVE_FAILED' });
      }
    })
  );

  // Role Permissions (also updates fallback role matrix when Oracle is in standby)
  router.put(
    '/role-permissions',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    asyncHandler(async (req, res) => {
      const parsed = rolePermissionUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const { role, config } = parsed.data;
      if (role === 'master_key' && req.authUser?.role !== 'master_key') {
        res.status(403).json({ ok: false, error: 'FORBIDDEN' });
        return;
      }
      const normalizedConfig =
        role === 'master_key' || role === 'admin'
          ? {
              ...config,
              sections: { ...config.sections, settings: true },
            }
          : config;
      if (!isOracleConnected()) {
        setFallbackRolePermission(
          role,
          normalizedConfig as unknown as Parameters<typeof setFallbackRolePermission>[1]
        );
        await recordAuditEvent({
          actorUserId: req.authUser?.id,
          actorRole: req.authUser?.role,
          action: 'ROLE_PERMISSIONS_UPDATED',
          targetType: 'role',
          targetId: role,
          ipAddress: req.ip,
          outcome: 'SUCCESS',
        });
        res.json({ ok: true });
        return;
      }
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `MERGE INTO role_permissions dst
             USING (SELECT :role AS role FROM DUAL) src ON (dst.role = src.role)
             WHEN MATCHED THEN UPDATE SET
               sections_json = :sectionsJson,
               can_view_revenue = :canViewRevenue,
               can_view_unmasked_civil_id = :canViewUnmaskedCivilId,
               can_view_financial_notifs = :canViewFinancialNotifs,
               can_view_stock_alerts = :canViewStockAlerts,
               updated_at = SYSTIMESTAMP
             WHEN NOT MATCHED THEN INSERT (
               role, sections_json, can_view_revenue, can_view_unmasked_civil_id,
               can_view_financial_notifs, can_view_stock_alerts
             ) VALUES (
               :role, :sectionsJson, :canViewRevenue, :canViewUnmaskedCivilId,
               :canViewFinancialNotifs, :canViewStockAlerts
             )`,
            {
              role,
              sectionsJson: JSON.stringify(normalizedConfig.sections || {}),
              canViewRevenue: normalizedConfig.canViewRevenue ? 1 : 0,
              canViewUnmaskedCivilId: normalizedConfig.canViewUnmaskedCivilId ? 1 : 0,
              canViewFinancialNotifs: normalizedConfig.canViewFinancialNotifications ? 1 : 0,
              canViewStockAlerts: normalizedConfig.canViewStockAlerts ? 1 : 0,
            },
            { autoCommit: true }
          );
        });
        await recordAuditEvent({
          actorUserId: req.authUser?.id,
          actorRole: req.authUser?.role,
          action: 'ROLE_PERMISSIONS_UPDATED',
          targetType: 'role',
          targetId: role,
          ipAddress: req.ip,
          outcome: 'SUCCESS',
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'ROLE_PERM_SAVE_FAILED' });
      }
    })
  );

  // Support Tickets & Replies
  router.get('/support/tickets', requireAuth, requireSection('support'), asyncHandler(async (_req, res) => {
    if (!ensureOracleAvailable(res)) return;
    try {
      const data = await withConnection(async (conn) => {
        const tktRes = await conn.execute<Record<string, unknown>>(
          `SELECT * FROM support_tickets ORDER BY created_at DESC`
        );
        const repRes = await conn.execute<Record<string, unknown>>(
          `SELECT * FROM support_ticket_replies ORDER BY created_at ASC`
        );
        const repliesByTicket = new Map<string, unknown[]>();
        for (const rep of repRes.rows || []) {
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

        return (tktRes.rows || []).map((t) => ({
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
        }));
      });
      res.json({ ok: true, data });
    } catch {
      res.status(500).json({ ok: false, error: 'TICKETS_FETCH_FAILED' });
    }
  }));

  router.post(
    '/support/tickets',
    requireAuth,
    requireCsrf,
    requireSection('support'),
    asyncHandler(async (req, res) => {
      const parsed = supportTicketSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (!ensureOracleAvailable(res)) return;
      const t = parsed.data;
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `MERGE INTO support_tickets dst
             USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
             WHEN MATCHED THEN UPDATE SET
               status = :status, updated_at = :updatedAt
             WHEN NOT MATCHED THEN INSERT (
               id, ticket_number, category, priority, status, subject, description,
               affected_module, device_serial, contact_name, contact_phone,
               attachment_url, system_context, created_by_role, created_at, updated_at
             ) VALUES (
               :id, :ticketNumber, :category, :priority, :status, :subject, :description,
               :affectedModule, :deviceSerial, :contactName, :contactPhone,
               :attachmentUrl, :systemContext, :createdByRole, :createdAt, :updatedAt
             )`,
            {
              id: t.id,
              ticketNumber: t.ticketNumber,
              category: t.category,
              priority: t.priority,
              status: t.status,
              subject: t.subject,
              description: t.description,
              affectedModule: t.affectedModule || null,
              deviceSerial: t.deviceSerial || null,
              contactName: t.contactName,
              contactPhone: t.contactPhone,
              attachmentUrl: t.attachmentUrl || null,
              systemContext: t.systemContext,
              createdByRole: req.authUser?.role || t.createdByRole || 'reception',
              createdAt: t.createdAt,
              updatedAt: t.updatedAt,
            },
            { autoCommit: false }
          );

          const canPostSupportReply =
            req.authUser?.role === 'master_key' || req.authUser?.role === 'admin';
          for (const rep of t.replies) {
            await conn.execute(
              `MERGE INTO support_ticket_replies dst
               USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
               WHEN NOT MATCHED THEN INSERT (id, ticket_id, author_name, author_role, message, created_at)
               VALUES (:id, :ticketId, :authorName, :authorRole, :message, :createdAt)`,
              {
                id: rep.id,
                ticketId: t.id,
                authorName: req.authUser!.fullNameEn,
                authorRole: canPostSupportReply ? rep.authorRole : 'club_staff',
                message: rep.message,
                createdAt: rep.createdAt,
              },
              { autoCommit: false }
            );
          }

          await conn.commit();
        });
        res.status(201).json({ ok: true, data: t });
      } catch {
        res.status(500).json({ ok: false, error: 'TICKET_SAVE_FAILED' });
      }
    })
  );

  router.delete(
    '/support/tickets/:id',
    requireAuth,
    requireCsrf,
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
            `DELETE FROM support_tickets WHERE id = :id`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'TICKET_DELETE_FAILED' });
      }
    })
  );
}
