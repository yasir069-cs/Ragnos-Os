import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before } from 'node:test';
import type { Request } from 'express';
import { createServerApp } from '../createApp.ts';
import {
  clearAllSessionsForTest,
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from './auth.ts';
import {
  DEFAULT_ROLE_PERMISSIONS,
  deleteFallbackUser,
} from './fallbackUsers.ts';
import {
  sanitizeMemberForRequest,
  sanitizeStaffForRequest,
} from './rbac.ts';
import {
  isSafeAssetOrImageUrl,
  isValidIdParam,
  memberUpgradeSchema,
  planSchema,
  receiptSchema,
  safeJsonParse,
} from './schemas.ts';

let server: http.Server;
let baseUrl = '';

function parseCookies(setCookies: string[]): Record<string, string> {
  const jar: Record<string, string> = {};
  for (const header of setCookies) {
    const firstPair = header.split(';')[0] ?? '';
    const eqIdx = firstPair.indexOf('=');
    if (eqIdx > 0) {
      const k = firstPair.slice(0, eqIdx).trim();
      const v = firstPair.slice(eqIdx + 1).trim();
      jar[k] = decodeURIComponent(v);
    }
  }
  return jar;
}

async function loginAs(username: string, password: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  const cookies = parseCookies(setCookies);
  const body = (await res.json()) as Record<string, unknown>;
  return { res, body, setCookies, cookies };
}

function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
}

before(async () => {
  process.env.NODE_ENV = 'test';
  clearAllSessionsForTest();
  const app = createServerApp({ isProduction: false, trustProxy: 'loopback', allowIframeAuth: true });
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  clearAllSessionsForTest();
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('Security headers include Permissions-Policy without camera/mic/geo and omit X-Powered-By', async () => {
  const res = await fetch(`${baseUrl}/api/oracle/v1/health`);
  assert.equal(res.status, 200);
  assert.equal(
    res.headers.get('permissions-policy'),
    'camera=(), microphone=(), geolocation=()'
  );
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
  const json = (await res.json()) as Record<string, unknown>;
  assert.equal(json.mode, 'local-store-fallback');
});

test('Unauthenticated access to protected endpoints and ?autostart=1 fail closed with 401', async () => {
  const protectedGets = [
    '/api/oracle/v1/bootstrap',
    '/api/oracle/v1/stream',
    '/api/oracle/v1/settings/gym-profile',
    '/api/auth/users',
    '/api/auth/me?autostart=1',
  ];

  for (const path of protectedGets) {
    const res = await fetch(`${baseUrl}${path}`);
    assert.equal(res.status, 401, `Expected 401 on ${path}, got ${res.status}`);
  }
});

test('Login sets HttpOnly session cookie, omits password hashes, and locks after 5 failures', async () => {
  const okLogin = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  assert.equal(okLogin.res.status, 200);
  assert.equal(okLogin.body.ok, true);

  const user = okLogin.body.user as Record<string, unknown>;
  assert.equal(user.username, 'admin@ragnos.kw');
  assert.equal('passwordHash' in user, false);
  assert.equal('passwordSalt' in user, false);
  assert.equal('password' in user, false);

  const sidHeader = okLogin.setCookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
  const csrfHeader = okLogin.setCookies.find((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`));
  assert.ok(sidHeader);
  assert.ok(sidHeader.toLowerCase().includes('httponly'));
  assert.ok(csrfHeader);
  assert.ok(okLogin.cookies[SESSION_COOKIE_NAME]);
  assert.ok(okLogin.cookies[CSRF_COOKIE_NAME]);

  // Verify /api/auth/me succeeds with session cookie
  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { cookie: buildCookieHeader(okLogin.cookies) },
  });
  assert.equal(meRes.status, 200);

  // Brute-force lockout on a dedicated probe username after 5 bad attempts
  for (let i = 0; i < 4; i += 1) {
    const fail = await loginAs('brute-probe@ragnos.kw', 'WrongPass!1');
    assert.equal(fail.res.status, 401);
  }
  const locked = await loginAs('brute-probe@ragnos.kw', 'WrongPass!1');
  assert.equal(locked.res.status, 429);
  assert.equal(locked.body.error, 'RATE_LIMITED');
});

test('CSRF double-submit check blocks mutating requests missing or mismatching x-csrf-token', async () => {
  const { cookies } = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  const cookieHeader = buildCookieHeader(cookies);

  const missingCsrf = await fetch(`${baseUrl}/api/oracle/v1/role-permissions`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      cookie: cookieHeader,
    },
    body: JSON.stringify({
      role: 'reception',
      config: DEFAULT_ROLE_PERMISSIONS.reception,
    }),
  });
  assert.equal(missingCsrf.status, 403);
  const missingBody = (await missingCsrf.json()) as Record<string, unknown>;
  assert.equal(missingBody.error, 'CSRF_TOKEN_MISSING');

  const badCsrf = await fetch(`${baseUrl}/api/oracle/v1/role-permissions`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      cookie: cookieHeader,
      'x-csrf-token': 'tampered-token-value',
    },
    body: JSON.stringify({
      role: 'reception',
      config: DEFAULT_ROLE_PERMISSIONS.reception,
    }),
  });
  assert.equal(badCsrf.status, 403);

  const validCsrf = await fetch(`${baseUrl}/api/oracle/v1/role-permissions`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      cookie: cookieHeader,
      'x-csrf-token': cookies[CSRF_COOKIE_NAME],
    },
    body: JSON.stringify({
      role: 'reception',
      config: DEFAULT_ROLE_PERMISSIONS.reception,
    }),
  });
  assert.equal(validCsrf.status, 200);
});

test('Server-side RBAC blocks unauthorized roles across billing, settings, users, and masks Civil ID + salary', async () => {
  const trainerLogin = await loginAs('trainer@ragnos.kw', 'RagnosDev#2026');
  assert.equal(trainerLogin.res.status, 200);

  const trainerBillingGet = await fetch(`${baseUrl}/api/oracle/v1/billing/receipts`, {
    headers: { cookie: buildCookieHeader(trainerLogin.cookies) },
  });
  assert.equal(trainerBillingGet.status, 403);

  const trainerBillingPost = await fetch(`${baseUrl}/api/oracle/v1/billing/receipts`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: buildCookieHeader(trainerLogin.cookies),
      'x-csrf-token': trainerLogin.cookies[CSRF_COOKIE_NAME],
    },
    body: JSON.stringify({ id: 'rec-x' }),
  });
  assert.equal(trainerBillingPost.status, 403);

  const receptionLogin = await loginAs('reception@ragnos.kw', 'RagnosDev#2026');
  assert.equal(receptionLogin.res.status, 200);

  const receptionUsers = await fetch(`${baseUrl}/api/auth/users`, {
    headers: { cookie: buildCookieHeader(receptionLogin.cookies) },
  });
  assert.equal(receptionUsers.status, 403);

  const receptionSettings = await fetch(`${baseUrl}/api/oracle/v1/settings/gym-profile`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      cookie: buildCookieHeader(receptionLogin.cookies),
      'x-csrf-token': receptionLogin.cookies[CSRF_COOKIE_NAME],
    },
    body: JSON.stringify({ gymNameEn: 'Hack Gym', gymNameAr: 'اختراق' }),
  });
  assert.equal(receptionSettings.status, 403);

  // Reception IS allowed to access staff section (passes RBAC before Oracle standby 503 check)
  const receptionStaff = await fetch(`${baseUrl}/api/oracle/v1/staff`, {
    headers: { cookie: buildCookieHeader(receptionLogin.cookies) },
  });
  assert.notEqual(receptionStaff.status, 401);
  assert.notEqual(receptionStaff.status, 403);

  // Verify RBAC data sanitization masks Civil ID and salary for reception
  const fakeReqReception = {
    authUser: {
      id: 'usr-2',
      username: 'reception@ragnos.kw',
      fullNameEn: 'Jasem',
      fullNameAr: 'جاسم',
      role: 'reception',
      active: true,
      lastLogin: '—',
    },
    rolePermissions: DEFAULT_ROLE_PERMISSIONS,
  } as unknown as Request;

  const sanitizedStaff = sanitizeStaffForRequest(
    { id: 'st-1', civilId: '294051200812', salaryKwd: 650 },
    fakeReqReception
  );
  assert.equal(sanitizedStaff.salaryKwd, 0);
  assert.equal(sanitizedStaff.civilId, '294•••••0812');

  const sanitizedMember = sanitizeMemberForRequest(
    { id: 'm-1', civilId: '294051200812' },
    fakeReqReception
  );
  assert.equal(sanitizedMember.civilId, '294•••••0812');
});

test('Zod validation rejects invalid IDs, SVG/XSS URLs, malformed receipts, and weak passwords', async () => {
  const { cookies } = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  const headers = {
    'content-type': 'application/json',
    cookie: buildCookieHeader(cookies),
    'x-csrf-token': cookies[CSRF_COOKIE_NAME],
  };

  const badIdRes = await fetch(`${baseUrl}/api/oracle/v1/members/..%2Fetc%2Fpasswd`, {
    method: 'DELETE',
    headers,
  });
  assert.equal(badIdRes.status, 400);

  const weakUserRes = await fetch(`${baseUrl}/api/auth/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      username: 'weakuser@ragnos.kw',
      fullNameEn: 'Weak User',
      password: '123',
      role: 'reception',
    }),
  });
  assert.equal(weakUserRes.status, 400);

  const badReceiptRes = await fetch(`${baseUrl}/api/oracle/v1/billing/receipts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id: 'rec-tampered',
      items: [], // min 1 required
      grandTotalKwd: -10,
    }),
  });
  assert.equal(badReceiptRes.status, 400);
  const badRecBody = (await badReceiptRes.json()) as Record<string, unknown>;
  assert.equal(badRecBody.error, 'VALIDATION_ERROR');

  assert.equal(isValidIdParam('mem_1001-a'), true);
  assert.equal(isValidIdParam('../hack'), false);
  assert.equal(isSafeAssetOrImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeAssetOrImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeAssetOrImageUrl('data:image/png;base64,iVBORw0KGgoAAAANS='), true);
  assert.equal(isSafeAssetOrImageUrl('/assets/aistudio/logo.png'), true);
  assert.equal(receiptSchema.safeParse({ id: 'bad/id' }).success, false);

  const protoCheck = safeJsonParse<Record<string, unknown>>(
    '{"__proto__":{"polluted":"yes"},"safe":123}',
    {}
  );
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(protoCheck.safe, 123);
});

test('Password lifecycle: admin creates user (min 8 chars), user changes own password, old password rejected', async () => {
  const adminLogin = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  const tempId = 'usr-sec-test-1';

  try {
    const createRes = await fetch(`${baseUrl}/api/auth/users`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: buildCookieHeader(adminLogin.cookies),
        'x-csrf-token': adminLogin.cookies[CSRF_COOKIE_NAME],
      },
      body: JSON.stringify({
        id: tempId,
        username: 'secprobe@ragnos.kw',
        fullNameEn: 'Sec Probe',
        fullNameAr: 'اختبار أمان',
        password: 'InitialPass#2026',
        role: 'reception',
      }),
    });
    assert.equal(createRes.status, 201);

    const probeLogin = await loginAs('secprobe@ragnos.kw', 'InitialPass#2026');
    assert.equal(probeLogin.res.status, 200);

    const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: buildCookieHeader(probeLogin.cookies),
        'x-csrf-token': probeLogin.cookies[CSRF_COOKIE_NAME],
      },
      body: JSON.stringify({
        currentPassword: 'InitialPass#2026',
        newPassword: 'UpdatedPass#2026',
      }),
    });
    assert.equal(changeRes.status, 200);

    const oldPassRetry = await loginAs('secprobe@ragnos.kw', 'InitialPass#2026');
    assert.equal(oldPassRetry.res.status, 401);

    const newPassRetry = await loginAs('secprobe@ragnos.kw', 'UpdatedPass#2026');
    assert.equal(newPassRetry.res.status, 200);
  } finally {
    deleteFallbackUser(tempId);
  }
});

test('ZKTeco ADMS rejects invalid serials and enforces strict token/photo checks', async () => {
  const badSerial = await fetch(`${baseUrl}/iclock/cdata?SN=../bad`);
  assert.equal(badSerial.status, 403);

  const validHandshake = await fetch(`${baseUrl}/iclock/cdata?SN=ZK-TEST-001`);
  assert.equal(validHandshake.status, 200);
  const text = await validHandshake.text();
  assert.ok(text.includes('GET OPTION FROM: ZK-TEST-001'));

  const invalidPush = await fetch(`${baseUrl}/api/oracle/v1/zkteco/push`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ memberCode: '1001' }),
  });
  assert.equal(invalidPush.status, 401);
});

test('HTTPS proxy requests set SameSite=None; Secure; Partitioned cookies and cookie-blocked Bearer fallback keeps /me and CSRF working', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-proto': 'https',
    },
    body: JSON.stringify({ username: 'admin@ragnos.kw', password: 'RagnosDev#2026' }),
  });
  assert.equal(loginRes.status, 200);
  const setCookies = loginRes.headers.getSetCookie?.() ?? [];
  const sidCookie = setCookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
  assert.ok(sidCookie);
  const lower = sidCookie.toLowerCase();
  assert.ok(lower.includes('samesite=none'), `Expected SameSite=None in ${sidCookie}`);
  assert.ok(lower.includes('secure'), `Expected Secure in ${sidCookie}`);
  assert.ok(lower.includes('partitioned'), `Expected Partitioned in ${sidCookie}`);

  const body = (await loginRes.json()) as {
    ok: boolean;
    sessionToken?: string;
    csrfToken?: string;
  };
  assert.equal(body.ok, true);
  assert.ok(body.sessionToken);
  assert.ok(body.csrfToken);

  // Simulate an iframe where third-party cookies are stripped: no Cookie header, only Bearer + x-csrf-token
  const meWithBearer = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${body.sessionToken}` },
  });
  assert.equal(meWithBearer.status, 200);

  const mutatingWithoutCsrf = await fetch(`${baseUrl}/api/oracle/v1/role-permissions`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${body.sessionToken}`,
    },
    body: JSON.stringify({
      role: 'reception',
      config: DEFAULT_ROLE_PERMISSIONS.reception,
    }),
  });
  assert.equal(mutatingWithoutCsrf.status, 403);

  const mutatingWithCsrf = await fetch(`${baseUrl}/api/oracle/v1/role-permissions`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${body.sessionToken}`,
      'x-csrf-token': body.csrfToken!,
    },
    body: JSON.stringify({
      role: 'reception',
      config: DEFAULT_ROLE_PERMISSIONS.reception,
    }),
  });
  assert.equal(mutatingWithCsrf.status, 200);
});

test('Modules 2 & 3 Zod schemas validate calendar-month plans, upgrade idempotencyKey, and receipt purpose', () => {
  const validMonthPlan = planSchema.safeParse({
    id: 'plan-3m-test',
    nameEn: '3 Calendar Months',
    nameAr: '٣ أشهر ميلادية',
    durationDays: 90,
    durationUnit: 'months',
    durationMonths: 3,
    bonusDays: 0,
    priceKwd: 110,
  });
  assert.equal(validMonthPlan.success, true);

  const missingIdemUpgrade = memberUpgradeSchema.safeParse({
    newPlanId: 'plan-3m-test',
    discountKwd: 5,
  });
  assert.equal(missingIdemUpgrade.success, false);

  const validUpgrade = memberUpgradeSchema.safeParse({
    newPlanId: 'plan-3m-test',
    discountKwd: 5,
    discountReason: 'Promo',
    paymentMethod: 'knet',
    format: 'A4',
    idempotencyKey: 'upg-123456',
  });
  assert.equal(validUpgrade.success, true);

  const invalidPurposeReceipt = receiptSchema.safeParse({
    id: 'rec-100',
    receiptNumber: '10099',
    createdAt: '2026-12-02T10:00:00+03:00',
    purpose: 'invalid_purpose',
    memberNameEn: 'Test Member',
    memberNameAr: 'عضو',
    memberCode: '1001',
    memberPhone: '+965 99112233',
    memberGender: 'men',
    items: [
      {
        id: 'i1',
        category: 'membership',
        descriptionEn: 'Plan',
        descriptionAr: 'خطة',
        quantity: 1,
        unitPriceKwd: 40,
      },
    ],
    subtotalKwd: 40,
    grandTotalKwd: 35,
    paidAmountKwd: 35,
  });
  assert.equal(invalidPurposeReceipt.success, false);
});

