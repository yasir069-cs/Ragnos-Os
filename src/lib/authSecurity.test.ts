import test from 'node:test';
import assert from 'node:assert/strict';
import { initialSystemUsers } from '../data/mockData';
import { migrateLegacySystemUsers } from './authMigration';
import { hashPassword, PBKDF2_ITERATIONS, verifyPassword } from './passwordHash';
import { reloadAndMigratePersistedStore, useRagnosStore } from '../stores/useRagnosStore';

function installMockBrowserStorage(initialRaw?: string) {
  const store = new Map<string, string>();
  if (typeof initialRaw === 'string') {
    store.set('ragnos_gymos_frontend_state_v1', initialRaw);
  }
  const fakeWindow = {
    location: { search: '' },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
    },
  };
  Object.defineProperty(globalThis, 'window', {
    value: fakeWindow,
    configurable: true,
    writable: true,
  });
  return store;
}

test('hashPassword produces unique salts and hashes >= 600,000 iterations for the same password', async () => {
  const first = await hashPassword('ClubSecret#2026');
  const second = await hashPassword('ClubSecret#2026');

  assert.ok(first.iterations >= 600_000);
  assert.equal(first.iterations, PBKDF2_ITERATIONS);
  assert.notEqual(first.passwordSalt, second.passwordSalt);
  assert.notEqual(first.passwordHash, second.passwordHash);
  assert.ok(first.passwordHash.length > 0);
  assert.ok(first.passwordSalt.length > 0);
});

test('verifyPassword accepts the right password and rejects wrong, empty, and malformed records', async () => {
  const record = await hashPassword('KuwaitGym!99');

  assert.equal(await verifyPassword('KuwaitGym!99', record), true);
  assert.equal(await verifyPassword('WrongPass!99', record), false);
  assert.equal(await verifyPassword('', record), false);
  assert.equal(await verifyPassword('KuwaitGym!99', null), false);
  assert.equal(await verifyPassword('KuwaitGym!99', { ...record, iterations: 0 }), false);
  assert.equal(await verifyPassword('KuwaitGym!99', { ...record, passwordSalt: '!!!' }), false);
});

test('login fails with generic INVALID_CREDENTIALS for wrong password, empty password, unknown user, and inactive user', async () => {
  const storage = installMockBrowserStorage();
  await reloadAndMigratePersistedStore();
  const store = useRagnosStore.getState();

  const wrongPass = await store.login({
    username: 'admin@ragnos.kw',
    password: 'wrong-password',
  });
  assert.deepEqual(wrongPass, { ok: false, error: 'INVALID_CREDENTIALS' });

  const emptyPass = await store.login({
    username: 'admin@ragnos.kw',
    password: '',
  });
  assert.deepEqual(emptyPass, { ok: false, error: 'INVALID_CREDENTIALS' });

  const unknownUser = await store.login({
    username: 'unknown-user@ragnos.kw',
    password: 'RagnosDev#2026',
  });
  assert.deepEqual(unknownUser, { ok: false, error: 'INVALID_CREDENTIALS' });

  const trainerUser = useRagnosStore
    .getState()
    .systemUsers.find((u) => u.username === 'trainer@ragnos.kw');
  assert.ok(trainerUser);
  useRagnosStore.getState().toggleSystemUserActive(trainerUser.id);

  const inactiveLogin = await useRagnosStore.getState().login({
    username: 'trainer@ragnos.kw',
    password: 'RagnosDev#2026',
  });
  assert.deepEqual(inactiveLogin, { ok: false, error: 'INVALID_CREDENTIALS' });
  assert.equal(useRagnosStore.getState().auth.authenticated, false);
  assert.ok(storage.get('ragnos_gymos_frontend_state_v1'));
});

test('login succeeds only with the correct password (trimmed & case-insensitive username) and persisted JSON contains no plain-text password', async () => {
  const storage = installMockBrowserStorage();
  await reloadAndMigratePersistedStore();

  // Seed user login with case-insensitive, whitespace-padded username
  const seedOk = await useRagnosStore.getState().login({
    username: '  ADMIN@Ragnos.kw ',
    password: 'RagnosDev#2026',
  });
  assert.equal(seedOk.ok, true);
  assert.equal(useRagnosStore.getState().auth.authenticated, true);
  assert.equal(useRagnosStore.getState().auth.role, 'admin');

  // Create new user via addSystemUser and confirm no plain password is saved
  const secretPass = 'SalmanUnique!456';
  const created = await useRagnosStore.getState().addSystemUser({
    username: 'Salman@TheGym.kw',
    fullNameEn: 'Salman Al-Mutairi',
    fullNameAr: 'سلمان المطيري',
    password: secretPass,
    role: 'reception',
    active: true,
  });
  assert.equal(created.ok, true);
  assert.ok(created.user);
  assert.equal('password' in created.user, false);
  assert.ok(created.user.passwordHash);
  assert.ok(created.user.passwordSalt);
  assert.ok((created.user.iterations ?? 0) >= 600_000);

  const persistedJson = storage.get('ragnos_gymos_frontend_state_v1') ?? '';
  assert.equal(persistedJson.includes(secretPass), false);
  assert.equal(persistedJson.includes('RagnosDev#2026'), false);
  assert.equal(persistedJson.includes('"password":'), false);

  useRagnosStore.getState().logout();
  const wrongNewPass = await useRagnosStore.getState().login({
    username: 'salman@thegym.kw',
    password: 'WrongPassword',
  });
  assert.deepEqual(wrongNewPass, { ok: false, error: 'INVALID_CREDENTIALS' });

  const rightNewPass = await useRagnosStore.getState().login({
    username: 'salman@thegym.kw',
    password: secretPass,
  });
  assert.equal(rightNewPass.ok, true);
  assert.equal(useRagnosStore.getState().auth.role, 'reception');
});

test('migration converts plain-text password and pass users into hashed users without crashing on malformed entries', async () => {
  const { users, migratedCount } = await migrateLegacySystemUsers(
    [
      null,
      42,
      { badObject: true },
      {
        id: 'usr-legacy-1',
        username: 'legacy1@ragnos.kw',
        fullNameEn: 'Legacy One',
        fullNameAr: 'قديم ١',
        password: 'LegacyPassword!1',
        role: 'reception',
        active: true,
      },
      {
        id: 'usr-legacy-2',
        username: 'legacy2@ragnos.kw',
        fullNameEn: 'Legacy Two',
        fullNameAr: 'قديم ٢',
        pass: 'LegacyPassword!2',
        role: 'trainer',
        active: true,
      },
    ],
    initialSystemUsers
  );

  assert.equal(migratedCount, 2);
  assert.equal(users.length, 2);
  for (const u of users) {
    assert.equal('password' in u, false);
    assert.equal('pass' in u, false);
    assert.ok((u.passwordHash ?? '').length > 0);
    assert.ok((u.passwordSalt ?? '').length > 0);
    assert.ok((u.iterations ?? 0) >= 600_000);
  }
  assert.equal(await verifyPassword('LegacyPassword!1', users[0]), true);
  assert.equal(await verifyPassword('LegacyPassword!2', users[1]), true);

  // Full store migration from persisted localStorage JSON
  const legacyStorage = installMockBrowserStorage(
    JSON.stringify({
      systemUsers: [
        {
          id: 'usr-stored-plain',
          username: 'stored@ragnos.kw',
          fullNameEn: 'Stored Plain User',
          fullNameAr: 'مستخدم قديم',
          password: 'OldBrowserPass!77',
          role: 'manager',
          active: true,
          lastLogin: '—',
        },
      ],
    })
  );

  await reloadAndMigratePersistedStore();
  const afterMigrationJson = legacyStorage.get('ragnos_gymos_frontend_state_v1') ?? '';
  assert.equal(afterMigrationJson.includes('OldBrowserPass!77'), false);
  assert.equal(afterMigrationJson.includes('"password":'), false);

  const migratedLogin = await useRagnosStore.getState().login({
    username: 'stored@ragnos.kw',
    password: 'OldBrowserPass!77',
  });
  assert.equal(migratedLogin.ok, true);
  assert.equal(useRagnosStore.getState().auth.role, 'manager');
});

test('Vercel static HTTPS deployment falls back to standalone PBKDF2 auth, repairs stripped hashes, persists session, and supports password/user changes', async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;

  try {
    const localMap = new Map<string, string>();
    const sessionMap = new Map<string, string>();

    // Seed stale localStorage where systemUsers had hashes stripped during an HTTP run
    localMap.set(
      'ragnos_gymos_frontend_state_v1',
      JSON.stringify({
        systemUsers: initialSystemUsers.map((u) => ({
          ...u,
          passwordHash: '',
          passwordSalt: '',
          iterations: 0,
        })),
      })
    );

    const makeStorage = (map: Map<string, string>) => ({
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
      removeItem: (k: string) => {
        map.delete(k);
      },
      clear: () => {
        map.clear();
      },
    });

    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { protocol: 'https:', search: '' },
        localStorage: makeStorage(localMap),
        sessionStorage: makeStorage(sessionMap),
      },
      configurable: true,
      writable: true,
    });

    globalThis.fetch = (async () =>
      new Response('<!doctype html><html><body>Not Found</body></html>', {
        status: 404,
        headers: { 'content-type': 'text/html' },
      })) as typeof fetch;

    await reloadAndMigratePersistedStore();
    await useRagnosStore.getState().hydrateFromOracle();
    assert.equal(useRagnosStore.getState().backendMode, 'standalone');
    assert.equal(useRagnosStore.getState().auth.authenticated, false);

    // Wrong password still rejected
    const badLogin = await useRagnosStore.getState().login({
      username: 'admin@ragnos.kw',
      password: 'WrongPassword!',
      rememberMe: true,
    });
    assert.deepEqual(badLogin, { ok: false, error: 'INVALID_CREDENTIALS' });

    // Correct seed password succeeds on static HTTPS Vercel
    const okLogin = await useRagnosStore.getState().login({
      username: 'admin@ragnos.kw',
      password: 'RagnosDev#2026',
      rememberMe: true,
    });
    assert.equal(okLogin.ok, true);
    assert.equal(useRagnosStore.getState().auth.authenticated, true);
    assert.equal(useRagnosStore.getState().auth.role, 'admin');
    assert.equal(useRagnosStore.getState().backendMode, 'standalone');
    assert.ok(localMap.get('ragnos_standalone_auth_v1'));

    // Hashes were restored and persisted (never plain passwords)
    const persisted = JSON.parse(localMap.get('ragnos_gymos_frontend_state_v1') || '{}') as {
      systemUsers?: Array<{ username: string; passwordHash: string; iterations: number }>;
    };
    const persistedAdmin = persisted.systemUsers?.find((u) => u.username === 'admin@ragnos.kw');
    assert.ok(persistedAdmin?.passwordHash);
    assert.ok((persistedAdmin?.iterations ?? 0) >= 600_000);

    // Survives page reload on Vercel
    await reloadAndMigratePersistedStore();
    await useRagnosStore.getState().hydrateFromOracle();
    assert.equal(useRagnosStore.getState().auth.authenticated, true);
    assert.equal(useRagnosStore.getState().auth.username, 'admin@ragnos.kw');

    // Change own password in standalone mode and verify login with new password
    const pwRes = await useRagnosStore
      .getState()
      .changeOwnPassword('RagnosDev#2026', 'NewAdminPass#99');
    assert.equal(pwRes.ok, true);

    useRagnosStore.getState().logout();
    assert.equal(localMap.get('ragnos_standalone_auth_v1'), undefined);
    assert.equal(useRagnosStore.getState().auth.authenticated, false);

    const oldPwLogin = await useRagnosStore.getState().login({
      username: 'admin@ragnos.kw',
      password: 'RagnosDev#2026',
    });
    assert.deepEqual(oldPwLogin, { ok: false, error: 'INVALID_CREDENTIALS' });

    const newPwLogin = await useRagnosStore.getState().login({
      username: 'admin@ragnos.kw',
      password: 'NewAdminPass#99',
      rememberMe: false,
    });
    assert.equal(newPwLogin.ok, true);
    assert.ok(sessionMap.get('ragnos_standalone_auth_v1'));

    // Create a new user in standalone HTTPS mode
    const createRes = await useRagnosStore.getState().addSystemUser({
      username: 'vercel.desk@ragnos.kw',
      fullNameEn: 'Vercel Reception',
      fullNameAr: 'استقبال فيرسل',
      password: 'DeskUser#2026',
      role: 'reception',
    });
    assert.equal(createRes.ok, true);
    assert.ok(createRes.user?.passwordHash);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  }
});

test('HTTP runtime with an Express backend strictly rejects 401/429 JSON errors and never falls back to client PBKDF2 auth', async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;

  try {
    const localMap = new Map<string, string>();
    const sessionMap = new Map<string, string>();
    localMap.set(
      'ragnos_standalone_auth_v1',
      JSON.stringify({
        username: 'admin@ragnos.kw',
        displayNameEn: 'Spoofed',
        displayNameAr: 'مزيف',
        role: 'admin',
        expiresAt: Date.now() + 60_000,
      })
    );

    const makeStorage = (map: Map<string, string>) => ({
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
      removeItem: (k: string) => {
        map.delete(k);
      },
      clear: () => {
        map.clear();
      },
    });

    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { protocol: 'https:', search: '' },
        localStorage: makeStorage(localMap),
        sessionStorage: makeStorage(sessionMap),
      },
      configurable: true,
      writable: true,
    });

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/oracle/v1/health')) {
        return new Response(JSON.stringify({ ok: true, mode: 'local-store-fallback' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/api/auth/me')) {
        return new Response(JSON.stringify({ ok: false, error: 'UNAUTHENTICATED' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/api/auth/login')) {
        return new Response(JSON.stringify({ ok: false, error: 'INVALID_CREDENTIALS' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    await reloadAndMigratePersistedStore();
    await useRagnosStore.getState().hydrateFromOracle();

    // Server /me 401 cleared any spoofed standalone session
    assert.equal(useRagnosStore.getState().backendMode, 'online');
    assert.equal(useRagnosStore.getState().auth.authenticated, false);
    assert.equal(localMap.get('ragnos_standalone_auth_v1'), undefined);

    // Even with the right seed password, a server 401 MUST NOT fall back to local PBKDF2
    const serverRejected = await useRagnosStore.getState().login({
      username: 'admin@ragnos.kw',
      password: 'RagnosDev#2026',
    });
    assert.deepEqual(serverRejected, { ok: false, error: 'INVALID_CREDENTIALS' });
    assert.equal(useRagnosStore.getState().backendMode, 'online');
    assert.equal(useRagnosStore.getState().auth.authenticated, false);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  }
});

