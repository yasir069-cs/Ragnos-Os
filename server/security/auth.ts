import crypto from 'crypto';
import type { CookieOptions, NextFunction, Request, Response } from 'express';
import type { RolePermissionConfig, RolePermissionsMap, UserRole } from '../../src/types/ragnos.ts';
import { isOracleConnected, withConnection } from '../db/oracle.ts';
import { isProductionRequest } from './runtimeConfig.ts';
import { navSectionsConfigSchema, safeJsonParse } from './schemas.ts';
import {
  DEFAULT_ROLE_PERMISSIONS,
  findFallbackUserById,
  findFallbackUserByUsername,
  getFallbackRolePermissions,
  type ServerUserRecord,
} from './fallbackUsers.ts';

export const SESSION_COOKIE_NAME = 'ragnos_sid';
export const CSRF_COOKIE_NAME = 'ragnos_csrf';

const IDLE_TIMEOUT_MS = 8 * 60 * 60 * 1000; // 8 hours
const PRODUCTION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const ABSOLUTE_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const MAX_SESSION_STORE_SIZE = 10_000;
const MAX_LOCKOUT_STORE_SIZE = 10_000;

// Ephemeral CSPRNG fallback when SESSION_SECRET env var is unset (safe per-boot dev secret)
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 32) return envSecret;
  return EPHEMERAL_DEV_SECRET;
}

export interface SessionRecord {
  sid: string;
  userId: string;
  username: string;
  fullNameEn: string;
  fullNameAr: string;
  role: UserRole;
  csrfToken: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  rememberMe: boolean;
}

export interface SafeAuthUser {
  id: string;
  username: string;
  fullNameEn: string;
  fullNameAr: string;
  phone?: string;
  role: UserRole;
  active: boolean;
  lastLogin: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUser?: SafeAuthUser;
      authSession?: SessionRecord;
      rolePermissions?: RolePermissionsMap;
    }
  }
}

const sessionStore = new Map<string, SessionRecord>();
const loginAttemptStore = new Map<string, { failures: number; lockedUntil: number; expiresAt: number }>();

function pruneAuthStores(): void {
  const now = Date.now();
  for (const [sid, sess] of sessionStore.entries()) {
    if (now > sess.expiresAt || now - sess.lastSeenAt > IDLE_TIMEOUT_MS) {
      sessionStore.delete(sid);
    }
  }
  for (const [key, entry] of loginAttemptStore.entries()) {
    if (entry.expiresAt <= now) {
      loginAttemptStore.delete(key);
    }
  }
}

const cleanupTimer = setInterval(pruneAuthStores, 10 * 60 * 1000);
cleanupTimer.unref();

function signSid(sid: string): string {
  const hmac = crypto.createHmac('sha256', getSessionSecret()).update(sid).digest('base64url');
  return `${sid}.${hmac}`;
}

export function signSessionToken(sid: string): string {
  return signSid(sid);
}

function verifySignedSid(token: string | undefined): string | null {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const sid = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!sid || !sig) return null;
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(sid).digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return null;
    return crypto.timingSafeEqual(a, b) ? sid : null;
  } catch {
    return null;
  }
}

export function stripUserSecrets(u: {
  id: string;
  username: string;
  fullNameEn: string;
  fullNameAr: string;
  phone?: string;
  role: UserRole;
  active: boolean;
  lastLogin: string;
}): SafeAuthUser {
  return {
    id: u.id,
    username: u.username,
    fullNameEn: u.fullNameEn,
    fullNameAr: u.fullNameAr,
    phone: u.phone,
    role: u.role,
    active: u.active,
    lastLogin: u.lastLogin,
  };
}

export function createAuthSession(user: SafeAuthUser, rememberMe = true): SessionRecord {
  const now = Date.now();
  const sid = crypto.randomBytes(24).toString('base64url');
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const rec: SessionRecord = {
    sid,
    userId: user.id,
    username: user.username,
    fullNameEn: user.fullNameEn,
    fullNameAr: user.fullNameAr,
    role: user.role,
    csrfToken,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + ABSOLUTE_TIMEOUT_MS,
    rememberMe,
  };
  if (sessionStore.size >= MAX_SESSION_STORE_SIZE) {
    pruneAuthStores();
    while (sessionStore.size >= MAX_SESSION_STORE_SIZE) {
      const oldestKey = sessionStore.keys().next().value;
      if (!oldestKey) break;
      sessionStore.delete(oldestKey);
    }
  }
  sessionStore.set(sid, rec);
  return rec;
}

export function revokeSessionBySid(sid: string): void {
  sessionStore.delete(sid);
}

export function revokeUserSessions(userId: string): void {
  for (const [sid, sess] of sessionStore.entries()) {
    if (sess.userId === userId) {
      sessionStore.delete(sid);
    }
  }
}

export function clearAllSessionsForTest(): void {
  sessionStore.clear();
  loginAttemptStore.clear();
}

type ExtendedCookieOptions = CookieOptions & { partitioned?: boolean };

function buildAuthCookieOptions(
  req: Request,
  httpOnly: boolean,
  expiresAt?: number
): ExtendedCookieOptions {
  const secure = isProductionRequest(req) || req.secure;
  const embedded = req.app.locals.allowIframeAuth === true && req.secure;
  const opts: ExtendedCookieOptions = {
    httpOnly,
    sameSite: embedded ? 'none' : 'lax',
    secure,
    path: '/',
  };
  if (embedded) opts.partitioned = true;
  if (expiresAt !== undefined) opts.maxAge = Math.max(0, expiresAt - Date.now());
  return opts;
}

export function setAuthCookies(req: Request, res: Response, session: SessionRecord): void {
  const expiresAt = session.rememberMe ? session.expiresAt : undefined;
  res.cookie(SESSION_COOKIE_NAME, signSid(session.sid), buildAuthCookieOptions(req, true, expiresAt));
  res.cookie(CSRF_COOKIE_NAME, session.csrfToken, buildAuthCookieOptions(req, false, expiresAt));
}

export function clearAuthCookies(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, buildAuthCookieOptions(req, true));
  res.clearCookie(CSRF_COOKIE_NAME, buildAuthCookieOptions(req, false));
}

function getLockoutKey(req: Request, username: string): string {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return `${ip}::${username.trim().toLowerCase()}`;
}

export function checkLoginLockout(req: Request, username: string): {
  locked: boolean;
  retryAfterSec: number;
} {
  const key = getLockoutKey(req, username);
  const entry = loginAttemptStore.get(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (entry.expiresAt <= now) {
    loginAttemptStore.delete(key);
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordFailedLoginAttempt(req: Request, username: string): {
  lockedNow: boolean;
  failures: number;
} {
  const key = getLockoutKey(req, username);
  const now = Date.now();
  const current = loginAttemptStore.get(key);
  const failures = (current && current.expiresAt > now ? current.failures : 0) + 1;
  const lockedNow = failures >= MAX_FAILED_ATTEMPTS;
  if (loginAttemptStore.size >= MAX_LOCKOUT_STORE_SIZE) {
    pruneAuthStores();
    while (loginAttemptStore.size >= MAX_LOCKOUT_STORE_SIZE) {
      const oldestKey = loginAttemptStore.keys().next().value;
      if (!oldestKey) break;
      loginAttemptStore.delete(oldestKey);
    }
  }
  loginAttemptStore.set(key, {
    failures,
    lockedUntil: lockedNow ? now + LOCKOUT_DURATION_MS : 0,
    expiresAt: now + LOCKOUT_DURATION_MS,
  });
  return { lockedNow, failures };
}

export function clearLoginAttempts(req: Request, username: string): void {
  loginAttemptStore.delete(getLockoutKey(req, username));
}

export async function lookupUserByUsername(username: string): Promise<ServerUserRecord | null> {
  const clean = username.trim().toLowerCase();
  if (!clean) return null;

  if (!isOracleConnected()) {
    return findFallbackUserByUsername(clean) ?? null;
  }

  return withConnection(async (conn) => {
    const res = await conn.execute<Record<string, unknown>>(
      `SELECT id, username, full_name_en, full_name_ar, phone,
              password_hash, password_salt, iterations, role, is_active, last_login
         FROM system_users
        WHERE LOWER(TRIM(username)) = :uname
        FETCH FIRST 1 ROWS ONLY`,
      { uname: clean }
    );
    const u = res.rows?.[0];
    if (!u) return null;
    return {
      id: String(u.ID),
      username: String(u.USERNAME),
      fullNameEn: String(u.FULL_NAME_EN),
      fullNameAr: String(u.FULL_NAME_AR),
      phone: u.PHONE ? String(u.PHONE) : undefined,
      passwordHash: String(u.PASSWORD_HASH || ''),
      passwordSalt: String(u.PASSWORD_SALT || ''),
      iterations: Number(u.ITERATIONS || 600000),
      role: String(u.ROLE) as UserRole,
      active: Number(u.IS_ACTIVE) === 1,
      lastLogin: String(u.LAST_LOGIN || '—'),
    };
  });
}

export async function lookupUserById(userId: string): Promise<SafeAuthUser | null> {
  if (!isOracleConnected()) {
    const u = findFallbackUserById(userId);
    return u && u.active ? stripUserSecrets(u) : null;
  }

  try {
    return await withConnection(async (conn) => {
      const res = await conn.execute<Record<string, unknown>>(
        `SELECT id, username, full_name_en, full_name_ar, phone, role, is_active, last_login
           FROM system_users
          WHERE id = :id
          FETCH FIRST 1 ROWS ONLY`,
        { id: userId }
      );
      const u = res.rows?.[0];
      if (!u || Number(u.IS_ACTIVE) !== 1) return null;
      return {
        id: String(u.ID),
        username: String(u.USERNAME),
        fullNameEn: String(u.FULL_NAME_EN),
        fullNameAr: String(u.FULL_NAME_AR),
        phone: u.PHONE ? String(u.PHONE) : undefined,
        role: String(u.ROLE) as UserRole,
        active: true,
        lastLogin: String(u.LAST_LOGIN || '—'),
      };
    });
  } catch {
    return null;
  }
}

export async function loadLiveRolePermissions(): Promise<RolePermissionsMap> {
  if (!isOracleConnected()) {
    return getFallbackRolePermissions();
  }

  return withConnection(async (conn) => {
    const res = await conn.execute<Record<string, unknown>>(`SELECT * FROM role_permissions`);
    const map: RolePermissionsMap = structuredClone(DEFAULT_ROLE_PERMISSIONS);
    for (const role of Object.values(map)) {
      for (const section of Object.keys(role.sections) as (keyof typeof role.sections)[]) {
        role.sections[section] = false;
      }
      role.canViewRevenue = false;
      role.canViewUnmaskedCivilId = false;
      role.canViewFinancialNotifications = false;
      role.canViewStockAlerts = false;
    }
    for (const rp of res.rows || []) {
      const role = String(rp.ROLE) as UserRole;
      if (!Object.hasOwn(map, role)) continue;
      const obj = safeJsonParse<Partial<RolePermissionConfig['sections']>>(rp.SECTIONS_JSON, {});
      const parsed = navSectionsConfigSchema.safeParse({ ...map[role].sections, ...obj });
      if (!parsed.success) continue;
      map[role] = {
        sections: parsed.data,
        canViewRevenue: Number(rp.CAN_VIEW_REVENUE) === 1,
        canViewUnmaskedCivilId: Number(rp.CAN_VIEW_UNMASKED_CIVIL_ID) === 1,
        canViewFinancialNotifications: Number(rp.CAN_VIEW_FINANCIAL_NOTIFS) === 1,
        canViewStockAlerts: Number(rp.CAN_VIEW_STOCK_ALERTS) === 1,
      };
    }
    return map;
  });
}

function extractBearerToken(req: Request): string | undefined {
  if (req.app.locals.allowIframeAuth !== true) return undefined;
  const authHeader = req.get('authorization');
  if (!authHeader || typeof authHeader !== 'string') return undefined;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || undefined;
}

export async function resolveSessionFromRequest(req: Request, touch = true): Promise<SessionRecord | null> {
  const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const rawBearer = !rawCookie ? extractBearerToken(req) : undefined;
  const sid = verifySignedSid(rawCookie || rawBearer);
  if (!sid) return null;

  const sess = sessionStore.get(sid);
  if (!sess) return null;

  const idleLimit = isProductionRequest(req) ? PRODUCTION_IDLE_TIMEOUT_MS : IDLE_TIMEOUT_MS;
  const hasExpired = () => Date.now() >= sess.expiresAt || Date.now() - sess.lastSeenAt >= idleLimit;
  if (hasExpired()) {
    sessionStore.delete(sid);
    return null;
  }

  const liveUser = await lookupUserById(sess.userId);
  if (!liveUser) {
    sessionStore.delete(sid);
    return null;
  }

  if (sessionStore.get(sid) !== sess || hasExpired()) return null;
  if (touch) sess.lastSeenAt = Date.now();
  sess.role = liveUser.role;
  req.authUser = liveUser;
  req.authSession = sess;
  return sess;
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const headerToken = req.get('x-csrf-token');
  const expectedToken = req.authSession?.csrfToken;
  if (!expectedToken) {
    res.status(401).json({ ok: false, error: 'UNAUTHENTICATED' });
    return;
  }
  if (typeof headerToken !== 'string' || !headerToken) {
    res.status(403).json({ ok: false, error: 'CSRF_TOKEN_MISSING' });
    return;
  }

  const headerBuf = Buffer.from(headerToken, 'utf8');
  const hasSessionCookie = Boolean(req.cookies?.[SESSION_COOKIE_NAME]);
  const hasBearerHeader = Boolean(extractBearerToken(req));

  // If using cookie-based session, enforce strict double-submit CSRF cookie check.
  // If in a third-party-cookie-blocked iframe using explicit Authorization: Bearer,
  // verify x-csrf-token directly against the server-side session csrfToken.
  if (hasSessionCookie || !hasBearerHeader) {
    const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
    if (typeof cookieToken !== 'string' || !cookieToken) {
      res.status(403).json({ ok: false, error: 'CSRF_TOKEN_MISSING' });
      return;
    }
    const cookieBuf = Buffer.from(cookieToken, 'utf8');
    if (cookieBuf.length !== headerBuf.length || !crypto.timingSafeEqual(cookieBuf, headerBuf)) {
      res.status(403).json({ ok: false, error: 'CSRF_TOKEN_INVALID' });
      return;
    }
  }

  const sessBuf = Buffer.from(expectedToken, 'utf8');
  if (sessBuf.length !== headerBuf.length || !crypto.timingSafeEqual(sessBuf, headerBuf)) {
    res.status(403).json({ ok: false, error: 'CSRF_SESSION_MISMATCH' });
    return;
  }

  next();
}

export async function recordAuditEvent(event: {
  actorUserId?: string;
  actorRole?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  ipAddress?: string;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
  details?: string;
}): Promise<void> {
  const safeIp = (event.ipAddress || '').slice(0, 64);
  const safeDetails = (event.details || '').slice(0, 400);

  if (isOracleConnected()) {
    try {
      await withConnection(async (conn) => {
        await conn.execute(
          `INSERT INTO security_audit_logs (
             id, actor_user_id, actor_role, action, target_type, target_id,
             ip_address, outcome, details
           ) VALUES (
             :id, :actorUserId, :actorRole, :action, :targetType, :targetId,
             :ipAddress, :outcome, :details
           )`,
          {
            id: `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
            actorUserId: event.actorUserId || null,
            actorRole: event.actorRole || null,
            action: event.action.slice(0, 64),
            targetType: event.targetType?.slice(0, 64) || null,
            targetId: event.targetId?.slice(0, 64) || null,
            ipAddress: safeIp || null,
            outcome: event.outcome,
            details: safeDetails || null,
          },
          { autoCommit: true }
        );
      });
      return;
    } catch {
      // Fallback to structured console log if security_audit_logs table is not yet applied
    }
  }

  if (process.env.NODE_ENV !== 'test') {
    console.info(
      JSON.stringify({
        audit: true,
        ts: new Date().toISOString(),
        action: event.action,
        outcome: event.outcome,
        actorRole: event.actorRole || 'anonymous',
        targetType: event.targetType,
      })
    );
  }
}
