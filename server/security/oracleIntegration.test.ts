import assert from 'node:assert/strict';
import test from 'node:test';
import { closeOraclePool, initOraclePool, withConnection } from '../db/oracle.ts';

test('Oracle app account, bind variables, and receipt migration smoke check', {
  skip: process.env.RAGNOS_RUN_ORACLE_INTEGRATION !== '1' ? 'Requires an explicitly configured Oracle staging database' : false,
}, async () => {
  assert.ok(process.env.ORACLE_CONNECTION_STRING?.trim(), 'Specify the Oracle staging service explicitly');
  try {
    assert.equal(await initOraclePool(), true);
    await withConnection(async (conn) => {
      const session = await conn.execute<{ APP_USER: string; VALUE: number }>(
        "SELECT SYS_CONTEXT('USERENV', 'SESSION_USER') AS app_user, :value AS value FROM dual",
        { value: 42 },
      );
      const row = session.rows?.[0];
      assert.equal(row?.APP_USER, (process.env.ORACLE_USER || 'ragnos_app').toUpperCase());
      assert.equal(row?.VALUE, 42);
      await conn.execute('SELECT inventory_posted FROM receipts WHERE 1 = 0');
      await conn.execute('SELECT role, sections_json FROM role_permissions WHERE 1 = 0');
    });
  } finally {
    await closeOraclePool();
  }
});
