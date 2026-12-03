import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createServerApp, type CreateServerAppOptions } from '../createApp.ts';
import { aggregateStockItems } from '../services/receiptInventory.ts';
import { mapReceiptRow } from '../services/receipts.ts';
import { createAuthRouter } from '../routes/authRouter.ts';
import { createOracleApiRouter } from '../routes/oracleApi.ts';
import { broadcastGateEvent } from '../events/gateStream.ts';
import { createOrUpdateFallbackUser, deleteFallbackUser } from './fallbackUsers.ts';
import { hashPasswordServer, validatePasswordStrength, verifyPasswordServer } from './password.ts';
import { assertProductionConfiguration } from './runtimeConfig.ts';
import { isSafeAssetOrImageUrl } from './schemas.ts';

async function withServer(options: CreateServerAppOptions, callback: (url: string) => Promise<void>) {
  const app = createServerApp(options);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    await callback(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('Argon2id records are uniquely salted and legacy PBKDF2 records remain verifiable', async () => {
  const password = 'An example passphrase with natural words';
  assert.equal(validatePasswordStrength(password).valid, true);
  const first = await hashPasswordServer(password);
  const second = await hashPasswordServer(password);
  assert.match(first.passwordHash, /^\$argon2id\$/);
  assert.notEqual(first.passwordHash, second.passwordHash);
  assert.equal(await verifyPasswordServer(password, first), true);
  assert.equal(await verifyPasswordServer('Different passphrase', first), false);

  const salt = randomBytes(16);
  const iterations = 100_000;
  assert.equal(await verifyPasswordServer(password, {
    passwordSalt: salt.toString('base64'),
    passwordHash: pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('base64'),
    iterations,
  }), true);
});

test('production requires a session secret, exact TLS origins and an explicit Oracle service', () => {
  const environment = {
    SESSION_SECRET: randomBytes(32).toString('hex'),
    ALLOWED_ORIGINS: 'https://gym.example.test',
    ORACLE_PASSWORD: 'test-config-placeholder',
    ORACLE_CONNECTION_STRING: 'localhost:1521/FREEPDB1',
  };
  assert.doesNotThrow(() => assertProductionConfiguration(environment));
  assert.throws(() => assertProductionConfiguration({ ...environment, SESSION_SECRET: undefined }), /SESSION_SECRET/);
  assert.throws(() => assertProductionConfiguration({ ...environment, ALLOWED_ORIGINS: 'http://gym.example.test' }), /ALLOWED_ORIGINS/);
  assert.throws(() => assertProductionConfiguration({ ...environment, ORACLE_CONNECTION_STRING: undefined }), /Oracle/);
});

test('production reports degraded readiness and refuses sign-in without Oracle', async () => {
  const original = process.env.ORACLE_PASSWORD;
  delete process.env.ORACLE_PASSWORD;
  try {
    await withServer({ isProduction: true, trustProxy: 'loopback' }, async (url) => {
      const health = await fetch(`${url}/api/oracle/v1/health`);
      assert.equal(health.status, 503);
      const info = await health.json();
      assert.equal(info.mode, 'unavailable');
      assert.equal('connectionString' in info.oracle, false);
      assert.ok(health.headers.get('x-request-id'));
      assert.match(health.headers.get('content-security-policy') ?? '', /frame-ancestors 'self'/);

      const login = await fetch(`${url}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https' },
        body: JSON.stringify({ username: 'reader@example.test', password: 'Example passphrase' }),
      });
      assert.equal(login.status, 503);
      assert.equal(login.headers.has('set-cookie'), false);
    });
  } finally {
    if (original !== undefined) process.env.ORACLE_PASSWORD = original;
  }
});

test('cookie login honors session-only mode, logout uses CSRF and gate notifications contain only their type', async () => {
  const username = `test-${randomUUID()}@example.test`;
  const password = randomBytes(24).toString('base64url');
  const user = await createOrUpdateFallbackUser({
    username, password, fullNameEn: 'Test user', fullNameAr: 'مستخدم تجريبي', role: 'admin',
  });
  try {
    await withServer({ isProduction: false }, async (url) => {
      const res = await fetch(`${url}/api/auth/login`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password, rememberMe: false }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal('sessionToken' in data, false);
      const cookies = res.headers.getSetCookie();
      assert.ok(cookies.every((cookie) => !/max-age|expires/i.test(cookie)));
      const cookie = cookies.map((value) => value.split(';')[0]).join('; ');
      const csrf = /ragnos_csrf=([^;]+)/.exec(cookie)?.[1];
      assert.ok(csrf);
      const csrfHeaders = { cookie, 'x-csrf-token': csrf };

      const stream = await fetch(`${url}/api/oracle/v1/stream`, { headers: { cookie } });
      assert.equal(stream.status, 200);
      const reader = stream.body!.getReader();
      const decode = new TextDecoder();
      assert.deepEqual(JSON.parse(decode.decode((await reader.read()).value).trim().slice(6)), { type: 'heartbeat' });
      broadcastGateEvent('gate_event');
      assert.deepEqual(JSON.parse(decode.decode((await reader.read()).value).trim().slice(6)), { type: 'gate_event' });
      await reader.cancel();

      const logout = await fetch(`${url}/api/auth/logout`, { method: 'POST', headers: csrfHeaders });
      assert.equal(logout.status, 200);
      const me = await fetch(`${url}/api/auth/me`, { headers: { cookie } });
      assert.equal(me.status, 401);
    });
  } finally {
    if (user) deleteFallbackUser(user.id);
  }
});

test('image fields accept a matching raster signature and approved URLs', () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aemkAAAAASUVORK5CYII=';
  assert.equal(isSafeAssetOrImageUrl(`data:image/png;base64,${png}`), true);
  assert.equal(isSafeAssetOrImageUrl(`data:image/jpeg;base64,${png}`), false);
  assert.equal(isSafeAssetOrImageUrl('/assets/profile.png'), true);
  assert.equal(isSafeAssetOrImageUrl('https://images.example.test/profile.png'), true);
  assert.equal(isSafeAssetOrImageUrl('http://images.example.test/profile.png'), false);
});

test('stock requirements combine quantities per SKU and use a stable lock order', () => {
  assert.deepEqual(aggregateStockItems([
    { inventoryItemId: 'sku-b', quantity: 2 },
    { inventoryItemId: 'sku-a', quantity: 1 },
    { inventoryItemId: 'sku-b', quantity: 3 },
    { quantity: 4 },
  ]), [['sku-a', 1], ['sku-b', 5]]);
});


test('Oracle receipt rows preserve the card brand and keep legacy cash out of KNET totals', () => {
  const items = new Map();
  const oldCash = mapReceiptRow({ PAYMENT_METHOD: 'cash', PAID_AMOUNT_KWD: 10 }, items);
  assert.equal(oldCash.paymentBreakdown.cashKwd, 10);
  assert.equal(oldCash.paymentBreakdown.knetKwd, 0);
  assert.equal(oldCash.knetCardBrand, undefined);
  const visa = mapReceiptRow({
    PAYMENT_METHOD: 'split', PAID_AMOUNT_KWD: 20, CASH_KWD: 5, KNET_KWD: 15, KNET_CARD_BRAND: 'visa',
  }, items);
  assert.equal(visa.paymentBreakdown.knetKwd, 15);
  assert.equal(visa.knetCardBrand, 'visa');
});

test('all registered protected API routes require a session', async () => {
  const families = [
    { prefix: '/api/auth', router: createAuthRouter(), publicPaths: new Set(['/login', '/logout']) },
    { prefix: '/api/oracle/v1', router: createOracleApiRouter(), publicPaths: new Set(['/health']) },
  ];
  const routes = families.flatMap(({ prefix, router, publicPaths }) => {
    const stack = router.stack as Array<{ route?: { path: string; methods: Record<string, boolean> } }>;
    return stack.flatMap(({ route }) => {
      if (!route || publicPaths.has(route.path)) return [];
      return Object.entries(route.methods).filter(([, registered]) => registered).map(([method]) => ({
        method: method.toUpperCase(),
        path: prefix + route.path.replace(/:[a-zA-Z]+/g, 'fixture-id'),
      }));
    });
  });
  assert.ok(routes.length >= 60);
  await withServer({ isProduction: false }, async (url) => {
    for (const { path, method } of routes) {
      const response = await fetch(url + path, { method });
      await response.body?.cancel();
      assert.equal(response.status, 401, `${method} ${path}`);
    }
  });
});
