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
      await conn.execute('SELECT inventory_posted, knet_card_brand FROM receipts WHERE 1 = 0');
      await conn.execute('SELECT role, sections_json FROM role_permissions WHERE 1 = 0');
      await conn.execute('SELECT id, receipt_id FROM locker_assignments WHERE 1 = 0');
      await conn.execute('SELECT request_key FROM complimentary_grants WHERE 1 = 0');
      await conn.execute('SELECT transfer_json FROM membership_history WHERE 1 = 0');
      const academy = await conn.execute<{ ID: string }>("SELECT id FROM academy_desk WHERE id = 'default'");
      assert.equal(academy.rows?.[0]?.ID, 'default');
      const optionalFields = await conn.execute<{ COLUMN_NAME: string }>(
        `SELECT column_name FROM user_tab_columns
           WHERE table_name = 'MEMBERS' AND nullable = 'Y'
             AND column_name IN ('PLAN_ID', 'ADDRESS', 'NATIONALITY', 'EMERGENCY_CONTACT')`
      );
      assert.equal(optionalFields.rows?.length, 4);
      const guard = await conn.execute<{ INDEX_NAME: string }>(
        `SELECT index_name FROM all_indexes WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA')
           AND uniqueness = 'UNIQUE' AND status = 'VALID' AND index_name = 'UQ_LOCKER_OCCUPIED_MEMBER'`
      );
      assert.equal(guard.rows?.[0]?.INDEX_NAME, 'UQ_LOCKER_OCCUPIED_MEMBER');
    });
  } finally {
    await closeOraclePool();
  }
});
