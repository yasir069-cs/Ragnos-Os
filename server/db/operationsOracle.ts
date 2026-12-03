import oracledb from 'oracledb';
import { ApiRouteError } from '../security/asyncHandler.ts';
import { withConnection } from './oracle.ts';

let pool: oracledb.Pool | undefined;
let starting: Promise<oracledb.Pool> | undefined;

type Container = { DB_NAME: string; CONTAINER_NAME: string };
const identitySql = `SELECT SYS_CONTEXT('USERENV', 'DB_UNIQUE_NAME') AS db_name,
  SYS_CONTEXT('USERENV', 'CON_NAME') AS container_name FROM dual`;

async function openPool() {
  const user = process.env.OPERATIONS_ORACLE_USER?.trim();
  const password = process.env.OPERATIONS_ORACLE_PASSWORD;
  const connectString = process.env.OPERATIONS_ORACLE_CONNECTION_STRING?.trim();
  if (!user || !password || !connectString || /^(sys|system|pdbadmin|c##.*)$/i.test(user)) {
    throw new ApiRouteError(503, 'OPERATIONS_DB_UNAVAILABLE', 'Configure the separate Operations Oracle service.');
  }
  const primary = await withConnection(async (conn) => (await conn.execute<Container>(identitySql)).rows?.[0]);
  const candidate = await oracledb.createPool({
    user, password, connectString, poolMin: 0, poolMax: 5, poolIncrement: 1, queueTimeout: 5000,
  });
  try {
    const conn = await candidate.getConnection();
    try {
      conn.callTimeout = 10000;
      const operations = (await conn.execute<Container>(identitySql)).rows?.[0];
      if (!primary || !operations || (primary.DB_NAME === operations.DB_NAME &&
          primary.CONTAINER_NAME === operations.CONTAINER_NAME)) {
        throw new ApiRouteError(503, 'OPERATIONS_DB_NOT_ISOLATED', 'Operations needs a separate Oracle database or pluggable database.');
      }
      await conn.execute('SELECT payload FROM operations_desk WHERE 1 = 0');
    } finally {
      await conn.close();
    }
    pool = candidate;
    return candidate;
  } catch (error) {
    await candidate.close(0).catch(() => undefined);
    throw error;
  }
}

export async function withOperationsConnection<T>(action: (conn: oracledb.Connection) => Promise<T>): Promise<T> {
  let current = pool;
  if (!current) {
    starting ??= openPool().finally(() => { starting = undefined; });
    try {
      current = await starting;
    } catch (error) {
      if (error instanceof ApiRouteError) throw error;
      throw new ApiRouteError(503, 'OPERATIONS_DB_UNAVAILABLE', 'The separate Operations Oracle service is unavailable.');
    }
  }
  const conn = await current.getConnection();
  try {
    conn.callTimeout = 25000;
    return await action(conn);
  } finally {
    await conn.close();
  }
}

export async function closeOperationsOraclePool() {
  await starting?.catch(() => undefined);
  const current = pool;
  pool = undefined;
  await current?.close(5);
}
