import { asyncHandler } from '../security/asyncHandler.ts';
import { Router } from 'express';
import { initialSystemUsers } from '../../src/data/mockData.ts';
import type { UserRole } from '../../src/types/ragnos.ts';
import { isOracleConnected, withConnection } from '../db/oracle.ts';
import {
  checkLoginLockout,
  clearAuthCookies,
  clearLoginAttempts,
  createAuthSession,
  loadLiveRolePermissions,
  lookupUserByUsername,
  recordAuditEvent,
  recordFailedLoginAttempt,
  requireCsrf,
  resolveSessionFromRequest,
  revokeSessionBySid,
  revokeUserSessions,
  setAuthCookies,
  signSessionToken,
  stripUserSecrets,
} from '../security/auth.ts';
import {
  createOrUpdateFallbackUser,
  deleteFallbackUser,
  findFallbackUserById,
  findFallbackUserByUsername,
  listFallbackUsers,
  toggleFallbackUserActive,
  updateFallbackUserPassword,
  updateFallbackUserRole,
} from '../security/fallbackUsers.ts';
import {
  hashPasswordServer,
  validatePasswordStrength,
  verifyPasswordServer,
  verifyUnknownPassword,
} from '../security/password.ts';
import { isProductionRequest } from '../security/runtimeConfig.ts';
import { requireAuth, requireRoles } from '../security/rbac.ts';
import {
  adminSetPasswordSchema,
  changePasswordSchema,
  createUserSchema,
  isValidIdParam,
  loginSchema,
  updateUserActiveSchema,
  updateUserRoleSchema,
} from '../security/schemas.ts';

function getTodayKuwaitTimestamp(): string {
  const shifted = new Date(Date.now() + 3 * 60 * 60 * 1000);
  return `${shifted.toISOString().slice(0, 10)} ${shifted.toISOString().slice(11, 16)}`;
}

const demoPasswordHashes = new Set(initialSystemUsers.map((user) => user.passwordHash));

export function createAuthRouter(): Router {
  const router = Router();

  router.post('/login', asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'INVALID_CREDENTIALS' });
      return;
    }

    const { username, password, rememberMe } = parsed.data;
    const lockout = checkLoginLockout(req, username);
    if (lockout.locked) {
      await recordAuditEvent({
        action: 'LOGIN_LOCKED',
        targetType: 'user',
        ipAddress: req.ip,
        outcome: 'DENIED',
        details: `Retry after ${lockout.retryAfterSec}s`,
      });
      res.status(429).json({
        ok: false,
        error: 'RATE_LIMITED',
        retryAfterSec: lockout.retryAfterSec,
      });
      return;
    }

    try {
      const userRecord = await lookupUserByUsername(username);
      const demoCredential = isProductionRequest(req) && demoPasswordHashes.has(userRecord?.passwordHash);
      if (!userRecord || !userRecord.active || demoCredential) {
        await verifyUnknownPassword(password);
        const failInfo = recordFailedLoginAttempt(req, username);
        await recordAuditEvent({
          action: failInfo.lockedNow ? 'LOGIN_LOCKED' : 'LOGIN_FAILED',
          targetType: 'user',
          ipAddress: req.ip,
          outcome: 'FAILURE',
        });
        res.status(failInfo.lockedNow ? 429 : 401).json({
          ok: false,
          error: failInfo.lockedNow ? 'RATE_LIMITED' : 'INVALID_CREDENTIALS',
        });
        return;
      }

      const valid = await verifyPasswordServer(password, userRecord);
      if (!valid) {
        const failInfo = recordFailedLoginAttempt(req, username);
        await recordAuditEvent({
          actorUserId: userRecord.id,
          actorRole: userRecord.role,
          action: failInfo.lockedNow ? 'LOGIN_LOCKED' : 'LOGIN_FAILED',
          targetType: 'user',
          targetId: userRecord.id,
          ipAddress: req.ip,
          outcome: 'FAILURE',
        });
        res.status(failInfo.lockedNow ? 429 : 401).json({
          ok: false,
          error: failInfo.lockedNow ? 'RATE_LIMITED' : 'INVALID_CREDENTIALS',
        });
        return;
      }

      clearLoginAttempts(req, username);

      const nowStamp = getTodayKuwaitTimestamp();
      if (isOracleConnected()) {
        const passwordRecord = userRecord.passwordHash?.startsWith('$argon2id$')
          ? userRecord
          : await hashPasswordServer(password);
        const updated = await withConnection((conn) => conn.execute(
          `UPDATE system_users SET last_login = :lastLogin,
              password_hash = :hash, password_salt = :salt, iterations = :iterations
            WHERE id = :id AND is_active = 1 AND password_hash = :previousHash`,
          {
            lastLogin: nowStamp, id: userRecord.id, previousHash: userRecord.passwordHash ?? null,
            hash: passwordRecord.passwordHash ?? null, salt: passwordRecord.passwordSalt ?? null,
            iterations: passwordRecord.iterations ?? 0,
          },
          { autoCommit: true }
        ));
        if (updated.rowsAffected !== 1) {
          res.status(401).json({ ok: false, error: 'INVALID_CREDENTIALS' });
          return;
        }
      } else {
        userRecord.lastLogin = nowStamp;
      }

      const safeUser = stripUserSecrets({ ...userRecord, lastLogin: nowStamp });
      const permissions = await loadLiveRolePermissions();
      const session = createAuthSession(safeUser, rememberMe);
      setAuthCookies(req, res, session);

      await recordAuditEvent({
        actorUserId: safeUser.id,
        actorRole: safeUser.role,
        action: 'LOGIN_SUCCESS',
        targetType: 'user',
        targetId: safeUser.id,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
      });

      res.json({
        ok: true,
        user: safeUser,
        permissions,
        ...(req.app.locals.allowIframeAuth ? {
          sessionToken: signSessionToken(session.sid), csrfToken: session.csrfToken,
        } : {}),
        oracleMode: isOracleConnected() ? 'oracle-live' : 'local-store-fallback',
      });
    } catch {
      res.status(500).json({ ok: false, error: 'AUTH_SERVICE_ERROR' });
    }
  }));

  router.post('/logout', asyncHandler(async (req, res) => {
    const sess = await resolveSessionFromRequest(req);
    if (sess) {
      let permitted = false;
      requireCsrf(req, res, () => { permitted = true; });
      if (!permitted) return;
      revokeSessionBySid(sess.sid);
      await recordAuditEvent({
        actorUserId: sess.userId,
        actorRole: sess.role,
        action: 'LOGOUT',
        targetType: 'session',
        ipAddress: req.ip,
        outcome: 'SUCCESS',
      });
    }
    clearAuthCookies(req, res);
    res.json({ ok: true });
  }));

  router.get('/me', asyncHandler(async (req, res) => {
    const sess = await resolveSessionFromRequest(req, false);
    if (!sess || !req.authUser) {
      res.status(401).json({ ok: false, authenticated: false, error: 'UNAUTHENTICATED' });
      return;
    }
    const permissions = await loadLiveRolePermissions();
    // Refresh CSRF cookie if missing while valid HttpOnly session exists
    setAuthCookies(req, res, sess);
    res.json({
      ok: true,
      authenticated: true,
      user: req.authUser,
      permissions,
      oracleMode: isOracleConnected() ? 'oracle-live' : 'local-store-fallback',
    });
  }));

  router.post('/change-password', requireAuth, requireCsrf, asyncHandler(async (req, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }

    const strength = validatePasswordStrength(parsed.data.newPassword);
    if (!strength.valid) {
      res.status(400).json({ ok: false, error: 'WEAK_PASSWORD', message: strength.reason });
      return;
    }

    const actor = req.authUser!;
    const currentRecord = await lookupUserByUsername(actor.username);
    if (!currentRecord) {
      res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
      return;
    }

    const validCurrent = await verifyPasswordServer(parsed.data.currentPassword, currentRecord);
    if (!validCurrent) {
      res.status(401).json({ ok: false, error: 'INVALID_CURRENT_PASSWORD' });
      return;
    }

    if (isOracleConnected()) {
      const hashed = await hashPasswordServer(parsed.data.newPassword);
      const updated = await withConnection(async (conn) => {
        return conn.execute(
          `UPDATE system_users
              SET password_hash = :ph, password_salt = :ps, iterations = :it
            WHERE id = :id AND is_active = 1 AND password_hash = :previousHash`,
          {
            ph: hashed.passwordHash,
            ps: hashed.passwordSalt,
            it: hashed.iterations,
            id: actor.id,
            previousHash: currentRecord.passwordHash ?? null,
          },
          { autoCommit: true }
        );
      });
      if (updated.rowsAffected !== 1) {
        res.status(409).json({ ok: false, error: 'ACCOUNT_CHANGED' });
        return;
      }
    } else {
      await updateFallbackUserPassword(actor.id, parsed.data.newPassword);
    }

    revokeUserSessions(actor.id);
    const freshSession = createAuthSession(actor, req.authSession?.rememberMe);
    setAuthCookies(req, res, freshSession);

    await recordAuditEvent({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'SELF_PASSWORD_CHANGE',
      targetType: 'user',
      targetId: actor.id,
      ipAddress: req.ip,
      outcome: 'SUCCESS',
    });

    res.json({
      ok: true,
      ...(req.app.locals.allowIframeAuth ? {
        sessionToken: signSessionToken(freshSession.sid), csrfToken: freshSession.csrfToken,
      } : {}),
    });
  }));

  // Safe user list (never returns passwordHash/passwordSalt/iterations)
  router.get('/users', requireAuth, requireRoles('master_key', 'admin'), asyncHandler(async (_req, res) => {
    if (!isOracleConnected()) {
      res.json({ ok: true, data: listFallbackUsers().map(stripUserSecrets) });
      return;
    }

    const rows = await withConnection(async (conn) => {
      const result = await conn.execute<Record<string, unknown>>(
        `SELECT id, username, full_name_en, full_name_ar, phone, role, is_active, last_login
           FROM system_users
          ORDER BY username ASC`
      );
      return (result.rows || []).map((u) =>
        stripUserSecrets({
          id: String(u.ID),
          username: String(u.USERNAME),
          fullNameEn: String(u.FULL_NAME_EN),
          fullNameAr: String(u.FULL_NAME_AR),
          phone: u.PHONE ? String(u.PHONE) : undefined,
          role: String(u.ROLE) as UserRole,
          active: Number(u.IS_ACTIVE) === 1,
          lastLogin: String(u.LAST_LOGIN || '—'),
        })
      );
    });
    res.json({ ok: true, data: rows });
  }));

  router.post(
    '/users',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    asyncHandler(async (req, res) => {
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }

      const data = parsed.data;
      const cleanUsername = data.username.trim().toLowerCase();
      // Only master_key can provision/modify master_key accounts
      if (data.role === 'master_key' && req.authUser?.role !== 'master_key') {
        await recordAuditEvent({
          actorUserId: req.authUser?.id,
          actorRole: req.authUser?.role,
          action: 'PRIVILEGE_ESCALATION_BLOCKED',
          targetType: 'user',
          targetId: data.id || cleanUsername,
          ipAddress: req.ip,
          outcome: 'DENIED',
        });
        res.status(403).json({ ok: false, error: 'FORBIDDEN' });
        return;
      }

      const strength = validatePasswordStrength(data.password);
      if (!strength.valid) {
        res.status(400).json({ ok: false, error: 'WEAK_PASSWORD', message: strength.reason });
        return;
      }

      if (!isOracleConnected()) {
        const existingById = data.id ? findFallbackUserById(data.id) : undefined;
        const existingByUsername = findFallbackUserByUsername(cleanUsername);
        if (
          (existingById?.role === 'master_key' || existingByUsername?.role === 'master_key') &&
          req.authUser?.role !== 'master_key'
        ) {
          await recordAuditEvent({
            actorUserId: req.authUser?.id,
            actorRole: req.authUser?.role,
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetType: 'user',
            targetId: existingById?.id || existingByUsername?.id || cleanUsername,
            ipAddress: req.ip,
            outcome: 'DENIED',
          });
          res.status(403).json({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        if (existingByUsername && data.id && existingByUsername.id !== data.id) {
          res.status(409).json({ ok: false, error: 'USERNAME_EXISTS' });
          return;
        }

        const created = await createOrUpdateFallbackUser({
          id: data.id,
          username: cleanUsername,
          fullNameEn: data.fullNameEn,
          fullNameAr: data.fullNameAr || data.fullNameEn,
          phone: data.phone,
          password: data.password,
          role: data.role,
          active: data.active ?? true,
        });
        if (existingById || existingByUsername) {
          revokeUserSessions(created.id);
        }
        await recordAuditEvent({
          actorUserId: req.authUser?.id,
          actorRole: req.authUser?.role,
          action: 'USER_SAVED',
          targetType: 'user',
          targetId: created.id,
          ipAddress: req.ip,
          outcome: 'SUCCESS',
        });
        res.status(201).json({ ok: true, data: stripUserSecrets(created) });
        return;
      }

      const existingCheck = await withConnection(async (conn) => {
        const resCheck = await conn.execute<Record<string, unknown>>(
          `SELECT id, LOWER(TRIM(username)) AS uname, role
             FROM system_users
            WHERE (:id IS NOT NULL AND id = :id)
               OR LOWER(TRIM(username)) = :uname`,
          { id: data.id || null, uname: cleanUsername }
        );
        return resCheck.rows || [];
      });

      const touchesMaster = existingCheck.some((r) => String(r.ROLE) === 'master_key');
      if (touchesMaster && req.authUser?.role !== 'master_key') {
        await recordAuditEvent({
          actorUserId: req.authUser?.id,
          actorRole: req.authUser?.role,
          action: 'PRIVILEGE_ESCALATION_BLOCKED',
          targetType: 'user',
          targetId: data.id || cleanUsername,
          ipAddress: req.ip,
          outcome: 'DENIED',
        });
        res.status(403).json({ ok: false, error: 'FORBIDDEN' });
        return;
      }
      const conflictRow = existingCheck.find(
        (r) => String(r.UNAME) === cleanUsername && data.id && String(r.ID) !== data.id
      );
      if (conflictRow) {
        res.status(409).json({ ok: false, error: 'USERNAME_EXISTS' });
        return;
      }

      const matchedByUsername = existingCheck.find((r) => String(r.UNAME) === cleanUsername);
      const userId = data.id || (matchedByUsername ? String(matchedByUsername.ID) : `usr-${Date.now()}`);
      const hashed = await hashPasswordServer(data.password);
      await withConnection(async (conn) => {
        await conn.execute(
          `MERGE INTO system_users dst
           USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
           WHEN MATCHED THEN UPDATE SET
             username = :username, full_name_en = :fullNameEn, full_name_ar = :fullNameAr,
             phone = :phone, password_hash = :passwordHash, password_salt = :passwordSalt,
             iterations = :iterations, role = :role, is_active = :isActive
           WHEN NOT MATCHED THEN INSERT (
             id, username, full_name_en, full_name_ar, phone, password_hash, password_salt,
             iterations, role, is_active, last_login
           ) VALUES (
             :id, :username, :fullNameEn, :fullNameAr, :phone, :passwordHash, :passwordSalt,
             :iterations, :role, :isActive, :lastLogin
           )`,
          {
            id: userId,
            username: cleanUsername,
            fullNameEn: data.fullNameEn,
            fullNameAr: data.fullNameAr || data.fullNameEn,
            phone: data.phone || null,
            passwordHash: hashed.passwordHash,
            passwordSalt: hashed.passwordSalt,
            iterations: hashed.iterations,
            role: data.role,
            isActive: data.active === false ? 0 : 1,
            lastLogin: '—',
          },
          { autoCommit: true }
        );
      });

      if (existingCheck.length > 0) {
        revokeUserSessions(userId);
      }

      const safeUser = stripUserSecrets({
        id: userId,
        username: cleanUsername,
        fullNameEn: data.fullNameEn,
        fullNameAr: data.fullNameAr || data.fullNameEn,
        phone: data.phone,
        role: data.role,
        active: data.active !== false,
        lastLogin: '—',
      });

      await recordAuditEvent({
        actorUserId: req.authUser?.id,
        actorRole: req.authUser?.role,
        action: 'USER_SAVED',
        targetType: 'user',
        targetId: userId,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
      });

      res.status(201).json({ ok: true, data: safeUser });
    })
  );

  router.post(
    '/users/:id/password',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const parsed = adminSetPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      const strength = validatePasswordStrength(parsed.data.newPassword);
      if (!strength.valid) {
        res.status(400).json({ ok: false, error: 'WEAK_PASSWORD', message: strength.reason });
        return;
      }

      if (!isOracleConnected()) {
        const target = listFallbackUsers().find((u) => u.id === req.params.id);
        if (!target) {
          res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
          return;
        }
        if (target.role === 'master_key' && req.authUser?.role !== 'master_key') {
          await recordAuditEvent({
            actorUserId: req.authUser?.id,
            actorRole: req.authUser?.role,
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetType: 'user',
            targetId: req.params.id,
            ipAddress: req.ip,
            outcome: 'DENIED',
          });
          res.status(403).json({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        await updateFallbackUserPassword(req.params.id, parsed.data.newPassword);
      } else {
        const targetRes = await withConnection(async (conn) =>
          conn.execute<Record<string, unknown>>(
            `SELECT role FROM system_users WHERE id = :id FETCH FIRST 1 ROWS ONLY`,
            { id: req.params.id }
          )
        );
        const targetRow = targetRes.rows?.[0];
        if (!targetRow) {
          res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
          return;
        }
        if (String(targetRow.ROLE) === 'master_key' && req.authUser?.role !== 'master_key') {
          await recordAuditEvent({
            actorUserId: req.authUser?.id,
            actorRole: req.authUser?.role,
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetType: 'user',
            targetId: req.params.id,
            ipAddress: req.ip,
            outcome: 'DENIED',
          });
          res.status(403).json({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        const hashed = await hashPasswordServer(parsed.data.newPassword);
        await withConnection(async (conn) => {
          await conn.execute(
            `UPDATE system_users
                SET password_hash = :ph, password_salt = :ps, iterations = :it
              WHERE id = :id`,
            {
              ph: hashed.passwordHash,
              ps: hashed.passwordSalt,
              it: hashed.iterations,
              id: req.params.id,
            },
            { autoCommit: true }
          );
        });
      }

      revokeUserSessions(req.params.id);
      await recordAuditEvent({
        actorUserId: req.authUser?.id,
        actorRole: req.authUser?.role,
        action: 'ADMIN_PASSWORD_RESET',
        targetType: 'user',
        targetId: req.params.id,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
      });
      res.json({ ok: true });
    })
  );

  router.put(
    '/users/:id/role',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const parsed = updateUserRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }
      if (parsed.data.role === 'master_key' && req.authUser?.role !== 'master_key') {
        res.status(403).json({ ok: false, error: 'FORBIDDEN' });
        return;
      }
      if (req.params.id === req.authUser?.id) {
        res.status(400).json({ ok: false, error: 'CANNOT_CHANGE_OWN_ROLE' });
        return;
      }

      if (!isOracleConnected()) {
        const target = findFallbackUserById(req.params.id);
        if (!target) {
          res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
          return;
        }
        if (target.role === 'master_key' && req.authUser?.role !== 'master_key') {
          await recordAuditEvent({
            actorUserId: req.authUser?.id,
            actorRole: req.authUser?.role,
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetType: 'user',
            targetId: req.params.id,
            ipAddress: req.ip,
            outcome: 'DENIED',
          });
          res.status(403).json({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        updateFallbackUserRole(req.params.id, parsed.data.role);
      } else {
        const targetRes = await withConnection(async (conn) =>
          conn.execute<Record<string, unknown>>(
            `SELECT role FROM system_users WHERE id = :id FETCH FIRST 1 ROWS ONLY`,
            { id: req.params.id }
          )
        );
        const targetRow = targetRes.rows?.[0];
        if (!targetRow) {
          res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
          return;
        }
        if (String(targetRow.ROLE) === 'master_key' && req.authUser?.role !== 'master_key') {
          await recordAuditEvent({
            actorUserId: req.authUser?.id,
            actorRole: req.authUser?.role,
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetType: 'user',
            targetId: req.params.id,
            ipAddress: req.ip,
            outcome: 'DENIED',
          });
          res.status(403).json({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        await withConnection(async (conn) => {
          await conn.execute(
            `UPDATE system_users SET role = :role WHERE id = :id`,
            { role: parsed.data.role, id: req.params.id },
            { autoCommit: true }
          );
        });
      }

      revokeUserSessions(req.params.id);
      await recordAuditEvent({
        actorUserId: req.authUser?.id,
        actorRole: req.authUser?.role,
        action: 'USER_ROLE_CHANGED',
        targetType: 'user',
        targetId: req.params.id,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
        details: `role=${parsed.data.role}`,
      });
      res.json({ ok: true });
    })
  );

  router.put(
    '/users/:id/active',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      const parsed = updateUserActiveSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        return;
      }

      if (req.params.id === req.authUser?.id && !parsed.data.active) {
        res.status(400).json({ ok: false, error: 'CANNOT_DISABLE_SELF' });
        return;
      }

      if (!isOracleConnected()) {
        const target = findFallbackUserById(req.params.id);
        if (!target) {
          res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
          return;
        }
        if (target.role === 'master_key' && req.authUser?.role !== 'master_key') {
          await recordAuditEvent({
            actorUserId: req.authUser?.id,
            actorRole: req.authUser?.role,
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetType: 'user',
            targetId: req.params.id,
            ipAddress: req.ip,
            outcome: 'DENIED',
          });
          res.status(403).json({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        toggleFallbackUserActive(req.params.id, parsed.data.active);
      } else {
        const targetRes = await withConnection(async (conn) =>
          conn.execute<Record<string, unknown>>(
            `SELECT role FROM system_users WHERE id = :id FETCH FIRST 1 ROWS ONLY`,
            { id: req.params.id }
          )
        );
        const targetRow = targetRes.rows?.[0];
        if (!targetRow) {
          res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
          return;
        }
        if (String(targetRow.ROLE) === 'master_key' && req.authUser?.role !== 'master_key') {
          await recordAuditEvent({
            actorUserId: req.authUser?.id,
            actorRole: req.authUser?.role,
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetType: 'user',
            targetId: req.params.id,
            ipAddress: req.ip,
            outcome: 'DENIED',
          });
          res.status(403).json({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        await withConnection(async (conn) => {
          await conn.execute(
            `UPDATE system_users SET is_active = :active WHERE id = :id`,
            { active: parsed.data.active ? 1 : 0, id: req.params.id },
            { autoCommit: true }
          );
        });
      }

      if (!parsed.data.active) {
        revokeUserSessions(req.params.id);
      }
      await recordAuditEvent({
        actorUserId: req.authUser?.id,
        actorRole: req.authUser?.role,
        action: 'USER_ACTIVE_TOGGLED',
        targetType: 'user',
        targetId: req.params.id,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
        details: `active=${parsed.data.active}`,
      });
      res.json({ ok: true });
    })
  );

  router.delete(
    '/users/:id',
    requireAuth,
    requireCsrf,
    requireRoles('master_key', 'admin'),
    asyncHandler(async (req, res) => {
      if (!isValidIdParam(req.params.id)) {
        res.status(400).json({ ok: false, error: 'INVALID_ID' });
        return;
      }
      if (req.params.id === req.authUser?.id) {
        res.status(400).json({ ok: false, error: 'CANNOT_DELETE_SELF' });
        return;
      }

      if (!isOracleConnected()) {
        const target = findFallbackUserById(req.params.id);
        if (!target) {
          res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
          return;
        }
        if (target.role === 'master_key') {
          await recordAuditEvent({
            actorUserId: req.authUser?.id,
            actorRole: req.authUser?.role,
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetType: 'user',
            targetId: req.params.id,
            ipAddress: req.ip,
            outcome: 'DENIED',
          });
          res.status(403).json({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        deleteFallbackUser(req.params.id);
      } else {
        const targetRes = await withConnection(async (conn) =>
          conn.execute<Record<string, unknown>>(
            `SELECT role FROM system_users WHERE id = :id FETCH FIRST 1 ROWS ONLY`,
            { id: req.params.id }
          )
        );
        const targetRow = targetRes.rows?.[0];
        if (!targetRow) {
          res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
          return;
        }
        if (String(targetRow.ROLE) === 'master_key') {
          await recordAuditEvent({
            actorUserId: req.authUser?.id,
            actorRole: req.authUser?.role,
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetType: 'user',
            targetId: req.params.id,
            ipAddress: req.ip,
            outcome: 'DENIED',
          });
          res.status(403).json({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        await withConnection(async (conn) => {
          await conn.execute(
            `DELETE FROM system_users WHERE id = :id AND role <> 'master_key'`,
            { id: req.params.id },
            { autoCommit: true }
          );
        });
      }

      revokeUserSessions(req.params.id);
      await recordAuditEvent({
        actorUserId: req.authUser?.id,
        actorRole: req.authUser?.role,
        action: 'USER_DELETED',
        targetType: 'user',
        targetId: req.params.id,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
      });
      res.json({ ok: true });
    })
  );

  return router;
}
