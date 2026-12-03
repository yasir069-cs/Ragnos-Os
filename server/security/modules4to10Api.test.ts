import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before } from 'node:test';
import { initialMembers } from '../../src/data/mockData.ts';
import { createServerApp } from '../createApp.ts';
import { resetModules4to10FallbackForTest } from '../routes/modules4to10Router.ts';
import { clearAllSessionsForTest, CSRF_COOKIE_NAME } from './auth.ts';

let server: http.Server;
let baseUrl = '';

function parseCookies(setCookies: string[]): Record<string, string> {
  const jar: Record<string, string> = {};
  for (const header of setCookies) {
    const firstPair = header.split(';')[0] ?? '';
    const eqIdx = firstPair.indexOf('=');
    if (eqIdx > 0) {
      jar[firstPair.slice(0, eqIdx).trim()] = decodeURIComponent(firstPair.slice(eqIdx + 1).trim());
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
  const cookies = parseCookies(res.headers.getSetCookie?.() ?? []);
  const body = (await res.json()) as Record<string, unknown>;
  return {
    res,
    body,
    cookies,
    headers: {
      'content-type': 'application/json',
      cookie: buildCookieHeader(cookies),
      'x-csrf-token': cookies[CSRF_COOKIE_NAME] || '',
    },
  };
}

before(async () => {
  process.env.NODE_ENV = 'test';
  clearAllSessionsForTest();
  resetModules4to10FallbackForTest();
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
  clearAllSessionsForTest();
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('Module 4 API: Attendance is strictly read-only on backend (POST /attendance, DELETE /attendance/:id, DELETE /zkteco/events return 403)', async () => {
  const admin = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');

  const postAtt = await fetch(`${baseUrl}/api/oracle/v1/attendance`, {
    method: 'POST',
    headers: admin.headers,
    body: JSON.stringify({ id: 'att-manual' }),
  });
  assert.equal(postAtt.status, 403);
  assert.equal(((await postAtt.json()) as Record<string, unknown>).error, 'READ_ONLY_ATTENDANCE');

  const delAtt = await fetch(`${baseUrl}/api/oracle/v1/attendance/att-1`, {
    method: 'DELETE',
    headers: admin.headers,
  });
  assert.equal(delAtt.status, 403);

  const clearEvents = await fetch(`${baseUrl}/api/oracle/v1/zkteco/events`, {
    method: 'DELETE',
    headers: admin.headers,
  });
  assert.equal(clearEvents.status, 403);
});

test('Module 5 API: Concurrent locker assignment allows only 1 booking & 1 receipt; maintenance locker blocked', async () => {
  resetModules4to10FallbackForTest();
  const rec = await loginAs('reception@ragnos.kw', 'RagnosDev#2026');

  // Maintenance locker (loc-5) is blocked with 409
  const maintRes = await fetch(`${baseUrl}/api/oracle/v1/lockers/loc-5/assign`, {
    method: 'POST',
    headers: rec.headers,
    body: JSON.stringify({
      memberId: 'mem-1',
      memberCode: '1001',
      memberNameEn: 'Fahad',
      lockerPlanId: 'lplan-1m',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      paymentMethod: 'knet', knetCardBrand: 'mastercard',
      idempotencyKey: 'idem-maint-1',
    }),
  });
  assert.equal(maintRes.status, 409);

  // Two simultaneous attempts on loc-10 -> only ONE succeeds (201), second gets 409
  const [a1, a2] = await Promise.all([
    fetch(`${baseUrl}/api/oracle/v1/lockers/loc-10/assign`, {
      method: 'POST',
      headers: rec.headers,
      body: JSON.stringify({
        memberId: 'mem-1',
        memberCode: '1001',
        memberNameEn: 'Fahad',
        lockerPlanId: 'lplan-1m',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        paymentMethod: 'knet', knetCardBrand: 'mastercard',
        idempotencyKey: 'idem-race-1',
      }),
    }),
    fetch(`${baseUrl}/api/oracle/v1/lockers/loc-10/assign`, {
      method: 'POST',
      headers: rec.headers,
      body: JSON.stringify({
        memberId: 'mem-2',
        memberCode: '1002',
        memberNameEn: 'Noura',
        lockerPlanId: 'lplan-1m',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        paymentMethod: 'knet', knetCardBrand: 'mastercard',
        idempotencyKey: 'idem-race-2',
      }),
    }),
  ]);
  const statuses = [a1.status, a2.status].sort();
  assert.deepEqual(statuses, [201, 409]);
});

test('Module 7 API: Payment Methods config is Admin/Owner only & Complimentary Days is STRICTLY Admin-only (Owner, Manager, Reception, Trainer denied)', async () => {
  resetModules4to10FallbackForTest();
  const owner = await loginAs('owner@ragnos.kw', 'RagnosDev#2026');
  const admin = await loginAs('admin@ragnos.kw', 'RagnosDev#2026');
  const manager = await loginAs('manager@ragnos.kw', 'RagnosDev#2026');
  const reception = await loginAs('reception@ragnos.kw', 'RagnosDev#2026');
  const trainer = await loginAs('trainer@ragnos.kw', 'RagnosDev#2026');

  // Payment method creation: Reception & Manager blocked (403), Owner succeeds (201)
  const recPm = await fetch(`${baseUrl}/api/oracle/v1/payment-methods`, {
    method: 'POST',
    headers: reception.headers,
    body: JSON.stringify({
      id: 'pm-link',
      code: 'pay_link',
      channelBucket: 'knet',
      nameEn: 'Payment Link',
      nameAr: 'رابط دفع',
      allowedRoles: ['admin'],
    }),
  });
  assert.equal(recPm.status, 403);

  const ownerPm = await fetch(`${baseUrl}/api/oracle/v1/payment-methods`, {
    method: 'POST',
    headers: owner.headers,
    body: JSON.stringify({
      id: 'pm-link',
      code: 'pay_link',
      channelBucket: 'knet',
      nameEn: 'Payment Link',
      nameAr: 'رابط دفع',
      allowedRoles: ['admin'],
    }),
  });
  assert.equal(ownerPm.status, 201);

  // Reception cannot use admin-only pm-link on locker assignment
  const recBlockedPay = await fetch(`${baseUrl}/api/oracle/v1/lockers/loc-20/assign`, {
    method: 'POST',
    headers: reception.headers,
    body: JSON.stringify({
      memberId: 'mem-1',
      lockerPlanId: 'lplan-1m',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      paymentMethod: 'knet', knetCardBrand: 'mastercard',
      paymentMethodConfigId: 'pm-link',
      idempotencyKey: 'idem-pm-block-1',
    }),
  });
  assert.equal(recBlockedPay.status, 403);

  // Complimentary Days: STRICTLY Admin only — Owner (master_key), Manager, Reception, Trainer ALL 403!
  const compPayload = JSON.stringify({
    extraDays: 7,
    reason: 'Maintenance closure compensation',
    idempotencyKey: 'comp-test-key-1',
    currentEndDate: '2026-12-31',
  });

  for (const [label, user] of [
    ['owner', owner],
    ['manager', manager],
    ['reception', reception],
    ['trainer', trainer],
  ] as const) {
    const r = await fetch(`${baseUrl}/api/oracle/v1/members/mem-1/complimentary-days`, {
      method: 'POST',
      headers: user.headers,
      body: compPayload,
    });
    assert.equal(r.status, 403, `Expected 403 for ${label}, got ${r.status}`);
  }

  // Admin succeeds (201) and replay with same idempotencyKey returns 200 idempotentReplay without adding extra days
  const adminComp1 = await fetch(`${baseUrl}/api/oracle/v1/members/mem-1/complimentary-days`, {
    method: 'POST',
    headers: admin.headers,
    body: compPayload,
  });
  assert.equal(adminComp1.status, 201);
  const compBody1 = (await adminComp1.json()) as { data: { newEndDate: string; revenueImpactKwd: number } };
  assert.equal(compBody1.data.newEndDate, '2027-01-07');
  assert.equal(compBody1.data.revenueImpactKwd, 0);

  const adminComp2 = await fetch(`${baseUrl}/api/oracle/v1/members/mem-1/complimentary-days`, {
    method: 'POST',
    headers: admin.headers,
    body: compPayload,
  });
  assert.equal(adminComp2.status, 200);
  const compBody2 = (await adminComp2.json()) as { idempotentReplay: boolean; data: { newEndDate: string } };
  assert.equal(compBody2.idempotentReplay, true);
  assert.equal(compBody2.data.newEndDate, '2027-01-07');
});

test('Module 9 & 10 API: Activity Logs are Admin/Owner-only & immutable; Gate Access Sync reports honest status', async () => {
  const owner = await loginAs('owner@ragnos.kw', 'RagnosDev#2026');
  const manager = await loginAs('manager@ragnos.kw', 'RagnosDev#2026');
  const reception = await loginAs('reception@ragnos.kw', 'RagnosDev#2026');
  const trainer = await loginAs('trainer@ragnos.kw', 'RagnosDev#2026');

  for (const [label, user] of [
    ['manager', manager],
    ['reception', reception],
    ['trainer', trainer],
  ] as const) {
    const r = await fetch(`${baseUrl}/api/oracle/v1/activity-logs`, {
      headers: { cookie: user.headers.cookie },
    });
    assert.equal(r.status, 403, `Expected 403 on activity-logs for ${label}`);
  }

  // Owner can read logs and sees Reception/Manager/Admin events; cannot delete logs (403)
  const ownerLogs = await fetch(`${baseUrl}/api/oracle/v1/activity-logs`, {
    headers: { cookie: owner.headers.cookie },
  });
  assert.equal(ownerLogs.status, 200);
  const logsJson = (await ownerLogs.json()) as { ok: boolean; data: Array<{ action: string }> };
  assert.equal(logsJson.ok, true);
  assert.ok(logsJson.data.length >= 3);

  const delLog = await fetch(`${baseUrl}/api/oracle/v1/activity-logs/act-srv-1`, {
    method: 'DELETE',
    headers: owner.headers,
  });
  assert.equal(delLog.status, 403);

  // Module 10: Update / Sync Gate Access reports honest pending status when ZKBio API env vars are unconfigured
  const syncRes = await fetch(`${baseUrl}/api/oracle/v1/members/mem-1/sync-gate-access`, {
    method: 'POST',
    headers: owner.headers,
    body: JSON.stringify({
      memberCode: '1001',
      fullNameEn: 'Fahad Al-Mutairi',
      zktecoPin: '1001',
      status: 'active',
      startDate: '2026-10-01',
      endDate: '2027-01-31',
      trigger: 'manual_button',
    }),
  });
  assert.equal(syncRes.status, 200);
  const syncBody = (await syncRes.json()) as {
    ok: boolean;
    data: { connectorConfigured: boolean; syncStatus: string; deviceDeliveryStatus: string };
  };
  assert.equal(syncBody.data.connectorConfigured, false);
  assert.equal(syncBody.data.syncStatus, 'pending');
  assert.equal(syncBody.data.deviceDeliveryStatus, 'unknown');
});

test('Different lockers compete for the same member, while retries and release preserve one receipt per booking', async () => {
  resetModules4to10FallbackForTest([
    { ...initialMembers[0], id: 'mem-exclusive', startDate: '2000-01-01', endDate: '2099-01-01' },
    { ...initialMembers[0], id: 'other-member', startDate: '2000-01-01', endDate: '2099-01-01' },
    { ...initialMembers[0], id: 'admission-only', planId: '', status: 'expired' },
  ]);
  const reception = await loginAs('reception@ragnos.kw', 'RagnosDev#2026');
  const payload = {
    memberId: 'mem-exclusive', lockerPlanId: 'lplan-1m',
    startDate: '2026-12-01', endDate: '2026-12-31', paymentMethod: 'knet', knetCardBrand: 'mastercard',
    idempotencyKey: 'test-exclusive-locker-a',
  };
  const post = (id: string, action: string, body: Record<string, unknown>) =>
    fetch(`${baseUrl}/api/oracle/v1/lockers/${id}/${action}`, {
      method: 'POST', headers: reception.headers, body: JSON.stringify(body),
    });
  const ids = ['loc-31', 'loc-32'];
  const ineligible = await post(ids[0], 'assign', { ...payload, memberId: 'admission-only' });
  assert.equal(ineligible.status, 409);
  assert.equal((await ineligible.json()).error, 'ACTIVE_MEMBERSHIP_REQUIRED');
  const responses = await Promise.all([
    post(ids[0], 'assign', payload),
    post(ids[1], 'assign', { ...payload, idempotencyKey: 'test-exclusive-locker-b' }),
  ]);
  assert.deepEqual(responses.map((res) => res.status).sort(), [201, 409]);
  const winnerIndex = responses.findIndex((res) => res.status === 201);
  const winner = ids[winnerIndex];
  const loser = ids[1 - winnerIndex];
  const request = winnerIndex === 0 ? payload : { ...payload, idempotencyKey: 'test-exclusive-locker-b' };
  const first = (await responses[winnerIndex].json()).data;
  assert.equal(first.receipt.grandTotalKwd, 10);
  assert.equal(first.receipt.lockerDepositKwd, 5);
  assert.equal(first.receipt.knetCardBrand, 'mastercard');
  const rejected = await responses[1 - winnerIndex].json();
  assert.equal(rejected.error, 'MEMBER_ALREADY_HAS_LOCKER');
  assert.equal(rejected.data, undefined);

  const replay = await post(winner, 'assign', request);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).data.receipt.id, first.receipt.id);
  const changedPayment = await post(winner, 'assign', { ...request, paymentMethod: 'cash' });
  assert.equal(changedPayment.status, 409);
  assert.equal((await changedPayment.json()).error, 'IDEMPOTENCY_CONFLICT');
  const reusedKey = await post(loser, 'assign', request);
  assert.equal(reusedKey.status, 409);
  assert.equal((await reusedKey.json()).error, 'IDEMPOTENCY_CONFLICT');

  const renewal = {
    ...request, isRenewal: true, startDate: '2027-01-01', endDate: '2027-01-31', idempotencyKey: 'test-exclusive-renew',
  };
  const wrongHolder = await post(winner, 'assign', { ...renewal, memberId: 'other-member' });
  assert.equal(wrongHolder.status, 409);
  const renewed = await post(winner, 'assign', renewal);
  assert.equal(renewed.status, 201);
  const renewedData = (await renewed.json()).data;
  assert.equal(renewedData.assignment.action, 'renewed');
  assert.equal(renewedData.receipt.grandTotalKwd, 5);
  assert.equal(renewedData.receipt.lockerDepositKwd, 0);

  const lateRelease = await post(winner, 'release', { memberId: payload.memberId, receiptId: first.receipt.id });
  assert.equal(lateRelease.status, 409);
  assert.equal((await lateRelease.json()).error, 'LOCKER_CHANGED');
  const release = await post(winner, 'release', { memberId: payload.memberId, receiptId: renewedData.receipt.id });
  assert.equal(release.status, 200);
  assert.equal((await release.json()).data.locker.status, 'available');
  const newBooking = await post(loser, 'assign', { ...payload, idempotencyKey: 'test-exclusive-after-release' });
  assert.equal(newBooking.status, 201);
});
