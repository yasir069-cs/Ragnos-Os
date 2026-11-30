import oracledb from 'oracledb';

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
oracledb.fetchAsString = [oracledb.CLOB];

let pool: oracledb.Pool | null = null;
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
  const password = process.env.ORACLE_PASSWORD?.trim() || '';
  const connectString =
    process.env.ORACLE_CONNECTION_STRING?.trim() || 'localhost:1521/FREEPDB1';
  const poolMin = Math.max(1, Number(process.env.ORACLE_POOL_MIN || 2));
  const poolMax = Math.max(poolMin, Number(process.env.ORACLE_POOL_MAX || 10));

  return {
    user,
    password,
    connectString,
    poolMin,
    poolMax,
    configured: Boolean(user && password && connectString),
  };
}

export async function initOraclePool(): Promise<boolean> {
  const cfg = getOracleConfig();
  if (!cfg.configured) {
    lastError = 'ORACLE_PASSWORD not set in environment (.env)';
    return false;
  }

  if (pool) {
    return true;
  }

  try {
    // node-oracledb 26 runs in Thin Mode by default (no Oracle Instant Client needed)
    pool = await oracledb.createPool({
      user: cfg.user,
      password: cfg.password,
      connectString: cfg.connectString,
      poolMin: cfg.poolMin,
      poolMax: cfg.poolMax,
      poolIncrement: 1,
    });

    const conn = await pool.getConnection();
    try {
      await conn.execute('SELECT 1 FROM DUAL');
    } finally {
      await conn.close();
    }

    lastError = null;
    initializedAt = new Date().toISOString();
    return true;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    pool = null;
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
    return await fn(conn);
  } finally {
    await conn.close();
  }
}

export async function closeOraclePool(): Promise<void> {
  if (pool) {
    try {
      await pool.close(5);
    } finally {
      pool = null;
    }
  }
}
