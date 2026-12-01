import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { initialSystemUsers } from '../../src/data/mockData.ts';
import { closeOraclePool, withConnection } from '../db/oracle.ts';
import { hashPasswordServer, validatePasswordStrength } from './password.ts';

const username = process.env.RAGNOS_OWNER_USERNAME?.trim().toLowerCase();
const displayName = process.env.RAGNOS_OWNER_NAME?.trim();
const password = process.env.RAGNOS_BOOTSTRAP_PASSWORD;

async function provision(): Promise<void> {
  if (!username || !/^[^\s@]+@[^\s@]+$/.test(username) || username.length > 120 ||
      !displayName || displayName.length > 160 || !password || password.length < 15 ||
      !validatePasswordStrength(password).valid) {
    throw new Error('Configure owner username, owner name, and a unique bootstrap password of at least 15 characters.');
  }
  if (!process.env.ORACLE_CONNECTION_STRING?.trim() && !process.env.ORACLE_CONNECT_STRING?.trim()) {
    throw new Error('Select the target Oracle service explicitly before provisioning.');
  }

  const record = await hashPasswordServer(password);
  const demoHashes = new Set(initialSystemUsers.map((user) => user.passwordHash));
  await withConnection(async (conn) => {
    await conn.execute('LOCK TABLE system_users IN EXCLUSIVE MODE NOWAIT');
    const existing = await conn.execute<{ PASSWORD_HASH: string }>(
      "SELECT password_hash FROM system_users WHERE role = 'master_key' AND is_active = 1"
    );
    if (existing.rows?.some((row) => !demoHashes.has(row.PASSWORD_HASH))) {
      throw new Error('An active provisioned owner already exists.');
    }
    await conn.execute(
      `INSERT INTO system_users (
        id, username, full_name_en, full_name_ar, password_hash, password_salt, iterations, role, is_active
      ) VALUES (:id, :username, :name, :name, :hash, :salt, :iterations, 'master_key', 1)`,
      {
        id: randomUUID(), username, name: displayName,
        hash: record.passwordHash, salt: record.passwordSalt, iterations: record.iterations,
      },
    );
    await conn.commit();
  });
}

try {
  await provision();
  console.info('The first production owner was provisioned.');
} catch {
  console.error('Owner provisioning failed. Check the Oracle connection, unique username, active owner count and bootstrap settings.');
  process.exitCode = 1;
} finally {
  await closeOraclePool();
}
