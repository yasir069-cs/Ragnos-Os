import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before } from 'node:test';
import { createServerApp } from '../createApp.ts';
import {
  clearAllSessionsForTest,
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from './auth.ts';
import {
  DEFAULT_ROLE_PERMISSIONS,
  deleteFallbackUser,
  setFallbackRolePermission,
} from './fallbackUsers.ts';
import {
  lockerSchema,
  memberSchema,
  ptAssignmentSchema,
  rolePermissionUpdateSchema,
  zktecoPushSchema,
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

function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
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

before(async () => {
  process.env.NODE_ENV = 'test';
  clearAllSessionsForTest();
  const app = createServerApp({ isProduction: false });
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
  process.env.NODE_ENV = 'test';
  clearAllSessionsForTest();
  for (const role of Object.keys(DEFAULT_ROLE_PERMISSIONS) as Array<keyof typeof DEFAULT_ROLE_PERMISSIONS>) {
    setFallbackRolePermission(role, structuredClone(DEFAULT_ROLE_PERMISSIONS[role]));
  }
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('1. Spoofed X-Forwarded-Host header never reflects into CORS and untrusted Origin preflight is rejected with 403', async () => {
  const preflightRes = await fetch(`${baseUrl}/api/auth/me`, {
    method: 'OPTIONS',
    headers: {
      origin: 'https://evil.com',
      'x-forwarded-host': 'evil.com',
      'access-control-request-method': 'GET',
    },
  });
  assert.equal(preflightRes.status, 403);
  assert.equal(preflightRes.headers.get('access-control-allow-origin'), null);

  const getRes = await fetch(`${baseUrl}/api/oracle/v1/health`, {
    headers: {
      origin: 'https://evil.com',
      'x-forwarded-host': 'evil.com',
    },
  });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get('access-control-allow-origin'), null);
});

test('2. Admin cannot takeover, modify, or delete master_key across all 5 user management vectors', async () => {
  const adminLogin = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  assert.equal(adminLogin.res.status, 200);
  const headers = {
    'content-type': 'application/json',
    cookie: buildCookieHeader(adminLogin.cookies),
    'x-csrf-token': adminLogin.cookies[CSRF_COOKIE_NAME],
  };

  // Vector 1: POST /users with target master_key id
  const postById = await fetch(`${baseUrl}/api/auth/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id: 'usr-master',
      username: 'takeover@ragnos.kw',
      fullNameEn: 'Hijack',
      password: 'ValidPass#2026',
      role: 'admin',
    }),
  });
  assert.equal(postById.status, 403);

  // Vector 2: POST /users targeting master_key username with arbitrary id
  const postByUsername = await fetch(`${baseUrl}/api/auth/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id: 'usr-fake-takeover',
      username: 'owner@ragnos.kw',
      fullNameEn: 'Hijack Owner',
      password: 'ValidPass#2026',
      role: 'admin',
    }),
  });
  assert.equal(postByUsername.status, 403);

  // Vector 3: POST /users/:id/password targeting master_key
  const resetPwd = await fetch(`${baseUrl}/api/auth/users/usr-master/password`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ newPassword: 'ValidPass#2026' }),
  });
  assert.equal(resetPwd.status, 403);

  // Vector 4: PUT /users/:id/role targeting master_key
  const changeRole = await fetch(`${baseUrl}/api/auth/users/usr-master/role`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ role: 'reception' }),
  });
  assert.equal(changeRole.status, 403);

  // Vector 5: PUT /users/:id/active and DELETE /users/:id targeting master_key
  const toggleActive = await fetch(`${baseUrl}/api/auth/users/usr-master/active`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ active: false }),
  });
  assert.equal(toggleActive.status, 403);

  const deleteMaster = await fetch(`${baseUrl}/api/auth/users/usr-master`, {
    method: 'DELETE',
    headers,
  });
  assert.equal(deleteMaster.status, 403);
});

test('3. Session tokens are immediately revoked after password change, admin reset, role change, or deactivation', async () => {
  const adminLogin = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  const adminHeaders = {
    'content-type': 'application/json',
    cookie: buildCookieHeader(adminLogin.cookies),
    'x-csrf-token': adminLogin.cookies[CSRF_COOKIE_NAME],
  };
  const tempId = 'usr-audit-session-1';
  const tempUsername = 'audit.session@ragnos.kw';

  try {
    const createRes = await fetch(`${baseUrl}/api/auth/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        id: tempId,
        username: tempUsername,
        fullNameEn: 'Session Probe',
        password: 'AuditUser#2026',
        role: 'reception',
      }),
    });
    assert.equal(createRes.status, 201);

    // 3a. Self change-password revokes prior session
    const s1 = await loginAs(tempUsername, 'AuditUser#2026');
    assert.equal(s1.res.status, 200);
    const chgRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: buildCookieHeader(s1.cookies),
        'x-csrf-token': s1.cookies[CSRF_COOKIE_NAME],
      },
      body: JSON.stringify({
        currentPassword: 'AuditUser#2026',
        newPassword: 'AuditUser#2027',
      }),
    });
    assert.equal(chgRes.status, 200);
    const afterChangeMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { cookie: buildCookieHeader(s1.cookies) },
    });
    assert.equal(afterChangeMe.status, 401);

    // 3b. Admin password reset revokes prior session
    const s2 = await loginAs(tempUsername, 'AuditUser#2027');
    assert.equal(s2.res.status, 200);
    const adminReset = await fetch(`${baseUrl}/api/auth/users/${tempId}/password`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ newPassword: 'AuditUser#2028' }),
    });
    assert.equal(adminReset.status, 200);
    const afterResetMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { cookie: buildCookieHeader(s2.cookies) },
    });
    assert.equal(afterResetMe.status, 401);

    // 3c. Admin role update revokes prior session
    const s3 = await loginAs(tempUsername, 'AuditUser#2028');
    assert.equal(s3.res.status, 200);
    const roleRes = await fetch(`${baseUrl}/api/auth/users/${tempId}/role`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({ role: 'manager' }),
    });
    assert.equal(roleRes.status, 200);
    const afterRoleMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { cookie: buildCookieHeader(s3.cookies) },
    });
    assert.equal(afterRoleMe.status, 401);

    // 3d. Admin deactivation revokes prior session
    const s4 = await loginAs(tempUsername, 'AuditUser#2028');
    assert.equal(s4.res.status, 200);
    const deactivateRes = await fetch(`${baseUrl}/api/auth/users/${tempId}/active`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({ active: false }),
    });
    assert.equal(deactivateRes.status, 200);
    const afterDeactivateMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { cookie: buildCookieHeader(s4.cookies) },
    });
    assert.equal(afterDeactivateMe.status, 401);
  } finally {
    deleteFallbackUser(tempId);
  }
});

test('4. Weak, repetitive, and common passwords are rejected with 400 WEAK_PASSWORD', async () => {
  const adminLogin = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  const headers = {
    'content-type': 'application/json',
    cookie: buildCookieHeader(adminLogin.cookies),
    'x-csrf-token': adminLogin.cookies[CSRF_COOKIE_NAME],
  };

  for (const badPassword of ['12345678', 'password', 'aaaaaaaa']) {
    const res = await fetch(`${baseUrl}/api/auth/users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        username: 'weakcheck@ragnos.kw',
        fullNameEn: 'Weak Check',
        password: badPassword,
        role: 'reception',
      }),
    });
    assert.equal(res.status, 400, `Expected 400 for weak password "${badPassword}"`);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.error, 'WEAK_PASSWORD');
  }
});

test('5. ZKTeco push rejects SVG XSS payloads while accepting valid raster JPEG/PNG photo payloads', () => {
  const xssPayload = zktecoPushSchema.safeParse({
    memberCode: '1001',
    photoBase64: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
  });
  assert.equal(xssPayload.success, false);

  const urlXssPayload = zktecoPushSchema.safeParse({
    memberCode: '1001',
    snapshotUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
  });
  assert.equal(urlXssPayload.success, false);

  const validRaster = zktecoPushSchema.safeParse({
    memberCode: '1001',
    photoBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk',
  });
  assert.equal(validRaster.success, true);
});

test('6. ZKTeco ADMS fails closed in production when token unset, enforces token + IP allowlist, and rejects non-raster ATTPHOTO', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevToken = process.env.ZKTECO_ADMS_TOKEN;
  const prevStrict = process.env.ZKTECO_STRICT_AUTH;
  const prevIps = process.env.ZKTECO_ALLOWED_IPS;

  try {
    // 6a. Production fail-closed when ZKTECO_ADMS_TOKEN is unset
    process.env.NODE_ENV = 'production';
    delete process.env.ZKTECO_ADMS_TOKEN;
    delete process.env.ZKTECO_STRICT_AUTH;
    delete process.env.ZKTECO_ALLOWED_IPS;

    const failClosed = await fetch(`${baseUrl}/iclock/cdata?SN=ZK-PROD-01`);
    assert.equal(failClosed.status, 403);

    // 6b. Token enforcement + IP allowlist
    process.env.NODE_ENV = 'test';
    process.env.ZKTECO_ADMS_TOKEN = 'super-secret-gate-token';
    process.env.ZKTECO_ALLOWED_IPS = '127.0.0.1,::1,::ffff:127.0.0.1';

    const wrongToken = await fetch(`${baseUrl}/iclock/cdata?SN=ZK-PROD-01&token=wrong`);
    assert.equal(wrongToken.status, 403);

    const deviceHeaders = { 'x-zkteco-token': process.env.ZKTECO_ADMS_TOKEN };
    const validToken = await fetch(`${baseUrl}/iclock/cdata?SN=ZK-PROD-01`, { headers: deviceHeaders });
    assert.equal(validToken.status, 200);

    // IP mismatch blocks even with valid token
    process.env.ZKTECO_ALLOWED_IPS = '10.99.99.99';
    const ipBlocked = await fetch(`${baseUrl}/iclock/cdata?SN=ZK-PROD-01`, { headers: deviceHeaders });
    assert.equal(ipBlocked.status, 403);

    // 6c. Non-raster ATTPHOTO rejected
    process.env.ZKTECO_ALLOWED_IPS = '127.0.0.1,::1,::ffff:127.0.0.1';
    const badPhoto = await fetch(`${baseUrl}/iclock/cdata?SN=ZK-PROD-01&table=ATTPHOTO`, {
      method: 'POST',
      headers: { ...deviceHeaders, 'content-type': 'text/plain' },
      body: 'PIN=1001\tPhoto=<svg onload=alert(1)>',
    });
    assert.equal(badPhoto.status, 400);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevToken === undefined) delete process.env.ZKTECO_ADMS_TOKEN;
    else process.env.ZKTECO_ADMS_TOKEN = prevToken;
    if (prevStrict === undefined) delete process.env.ZKTECO_STRICT_AUTH;
    else process.env.ZKTECO_STRICT_AUTH = prevStrict;
    if (prevIps === undefined) delete process.env.ZKTECO_ALLOWED_IPS;
    else process.env.ZKTECO_ALLOWED_IPS = prevIps;
  }
});

test('7. Destructive DELETE endpoints reject reception and trainer with 403', async () => {
  const reception = await loginAs('reception@ragnos.kw', 'RagnosDev#2026');
  assert.equal(reception.res.status, 200);

  const trainer = await loginAs('trainer@ragnos.kw', 'RagnosDev#2026');
  assert.equal(trainer.res.status, 200);

  const deleteTargets = [
    '/api/oracle/v1/billing/receipts/rec-1',
    '/api/oracle/v1/members/mem-1',
    '/api/oracle/v1/plans/plan-1',
    '/api/oracle/v1/inventory/inv-1',
    '/api/oracle/v1/zkteco/events',
    '/api/oracle/v1/staff/stf-1',
  ];

  for (const actor of [reception, trainer]) {
    const headers = {
      cookie: buildCookieHeader(actor.cookies),
      'x-csrf-token': actor.cookies[CSRF_COOKIE_NAME],
    };
    for (const path of deleteTargets) {
      const res = await fetch(`${baseUrl}${path}`, { method: 'DELETE', headers });
      assert.equal(res.status, 403, `Expected 403 on DELETE ${path}, got ${res.status}`);
    }
  }
});

test('8. Role permissions reject unknown injected section keys and lock settings=true for admin', async () => {
  const strictSchemaCheck = rolePermissionUpdateSchema.safeParse({
    role: 'reception',
    config: {
      ...DEFAULT_ROLE_PERMISSIONS.reception,
      sections: {
        ...DEFAULT_ROLE_PERMISSIONS.reception.sections,
        injected_section: true,
      },
    },
  });
  assert.equal(strictSchemaCheck.success, false);

  const adminLogin = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  const putRes = await fetch(`${baseUrl}/api/oracle/v1/role-permissions`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      cookie: buildCookieHeader(adminLogin.cookies),
      'x-csrf-token': adminLogin.cookies[CSRF_COOKIE_NAME],
    },
    body: JSON.stringify({
      role: 'admin',
      config: {
        ...DEFAULT_ROLE_PERMISSIONS.admin,
        sections: {
          ...DEFAULT_ROLE_PERMISSIONS.admin.sections,
          settings: false,
        },
      },
    }),
  });
  assert.equal(putRes.status, 200);

  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { cookie: buildCookieHeader(adminLogin.cookies) },
  });
  assert.equal(meRes.status, 200);
  const body = (await meRes.json()) as {
    permissions: { admin: { sections: { settings: boolean } } };
  };
  assert.equal(body.permissions.admin.sections.settings, true);
});

test('9. Schemas reject reversed dates on members/lockers and invalid PT session/member integrity', () => {
  const badMemberDates = memberSchema.safeParse({
    id: 'mem-bad-date',
    memberCode: '9999',
    fullNameEn: 'Date Test',
    fullNameAr: 'اختبار',
    phone: '+965 99112233',
    gender: 'men',
    planId: 'plan-1m',
    startDate: '2026-12-01',
    endDate: '2026-11-01',
  });
  assert.equal(badMemberDates.success, false);

  const badLockerDates = lockerSchema.safeParse({
    id: 'loc-bad-date',
    lockerNumber: 'M-999',
    gender: 'men',
    monthlyFeeKwd: 5,
    depositKwd: 10,
    startDate: '2026-12-10',
    endDate: '2026-11-10',
  });
  assert.equal(badLockerDates.success, false);

  const badPtSessions = ptAssignmentSchema.safeParse({
    id: 'pt-bad-sess',
    memberId: 'mem-1',
    clientType: 'member',
    trainerId: 'stf-1',
    packageNameEn: '10 Sessions',
    packageNameAr: '١٠ حصص',
    totalSessions: 10,
    completedSessions: 11,
    priceKwd: 80,
    startDate: '2026-11-22',
  });
  assert.equal(badPtSessions.success, false);

  const missingPtMember = ptAssignmentSchema.safeParse({
    id: 'pt-bad-member',
    memberId: '',
    clientType: 'member',
    trainerId: 'stf-1',
    packageNameEn: '10 Sessions',
    packageNameAr: '١٠ حصص',
    totalSessions: 10,
    completedSessions: 0,
    priceKwd: 80,
    startDate: '2026-11-22',
  });
  assert.equal(missingPtMember.success, false);
});

test('10. API responses set Cache-Control: no-store headers to protect sensitive JSON data', async () => {
  const healthRes = await fetch(`${baseUrl}/api/oracle/v1/health`);
  assert.equal(healthRes.status, 200);
  assert.match(healthRes.headers.get('cache-control') || '', /no-store/);
  assert.equal(healthRes.headers.get('pragma'), 'no-cache');

  const adminLogin = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { cookie: buildCookieHeader(adminLogin.cookies) },
  });
  assert.equal(meRes.status, 200);
  assert.match(meRes.headers.get('cache-control') || '', /no-store/);
  assert.equal(meRes.headers.get('pragma'), 'no-cache');
  assert.ok(adminLogin.cookies[SESSION_COOKIE_NAME]);
});
