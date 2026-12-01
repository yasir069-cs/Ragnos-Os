import oracledb from 'oracledb';

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
oracledb.fetchAsString = [oracledb.CLOB];

let pool: oracledb.Pool | null = null;
let poolStartup: Promise<boolean> | null = null;
let retryAfter = 0;
let lastError: string | null = null;
let initializedAt: string | null = null;

export interface OracleStatus {
  configured: boolean;
  connected: boolean;
  driverMode: 'thin';
  connectionString: string;
  user: string;
  initializedAt: string | null;
  lastError: string | null;
}

function getOracleConfig() {
  const user = process.env.ORACLE_USER?.trim() || 'ragnos_app';
  const password = process.env.ORACLE_PASSWORD || '';
  const connectString =
    process.env.ORACLE_CONNECTION_STRING?.trim() || process.env.ORACLE_CONNECT_STRING?.trim() || 'localhost:1521/FREEPDB1';
  const poolMin = boundedInteger(process.env.ORACLE_POOL_MIN, 0, 20, 2);
  const poolMax = Math.max(poolMin, boundedInteger(process.env.ORACLE_POOL_MAX, 1, 30, 10));

  return {
    user,
    password,
    connectString,
    poolMin,
    poolMax,
    configured: Boolean(user && password && connectString),
  };
}

function boundedInteger(raw: string | undefined, min: number, max: number, fallback: number): number {
  const number = Number(raw);
  return raw && Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

export async function initOraclePool(): Promise<boolean> {
  if (pool) return true;
  if (poolStartup) return poolStartup;
  if (Date.now() < retryAfter) return false;

  poolStartup = startPool().finally(() => {
    poolStartup = null;
  });
  return poolStartup;
}

async function startPool(): Promise<boolean> {
  const cfg = getOracleConfig();
  if (!cfg.configured || /^(sys|system|pdbadmin|dbsnmp|sysbackup|sysdg|syskm|sysrac|c##.*)$/i.test(cfg.user)) {
    lastError = 'A dedicated Oracle application account must be configured.';
    retryAfter = Date.now() + 5_000;
    return false;
  }

  let candidate: oracledb.Pool | undefined;
  try {
    // node-oracledb 26 runs in Thin Mode by default (no Oracle Instant Client needed)
    candidate = await oracledb.createPool({
      user: cfg.user,
      password: cfg.password,
      connectString: cfg.connectString,
      poolMin: cfg.poolMin,
      poolMax: cfg.poolMax,
      poolIncrement: 1,
      queueTimeout: 5_000,
      queueMax: 100,
    });

    const conn = await candidate.getConnection();
    try {
      conn.callTimeout = 10_000;
      await conn.execute('SELECT 1 FROM DUAL');
    } finally {
      await conn.close();
    }

    pool = candidate;
    lastError = null;
    initializedAt = new Date().toISOString();
    return true;
  } catch {
    await candidate?.close(0).catch(() => undefined);
    lastError = 'Oracle connection unavailable.';
    retryAfter = Date.now() + 5_000;
    return false;
  }
}

export function isOracleConnected(): boolean {
  return pool !== null;
}

export function getOracleStatus(): OracleStatus {
  const cfg = getOracleConfig();
  return {
    configured: cfg.configured,
    connected: pool !== null,
    driverMode: 'thin',
    connectionString: cfg.connectString,
    user: cfg.user,
    initializedAt,
    lastError,
  };
}

export async function withConnection<T>(
  fn: (conn: oracledb.Connection) => Promise<T>
): Promise<T> {
  if (!pool) {
    const ok = await initOraclePool();
    if (!ok || !pool) {
      throw new Error(
        lastError || 'Oracle database pool is not connected. Verify local FREEPDB1 and .env.'
      );
    }
  }

  const conn = await pool.getConnection();
  try {
    conn.callTimeout = 25_000;
    return await fn(conn);
  } finally {
    await conn.close();
  }
}

export async function closeOraclePool(): Promise<void> {
  await poolStartup;
  if (pool) {
    try {
      await pool.close(5);
    } finally {
      pool = null;
    }
  }
}
