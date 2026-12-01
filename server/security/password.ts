import crypto from 'crypto';
import { hash, verify } from '@node-rs/argon2';

export const SERVER_PBKDF2_ITERATIONS = 600_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };
const ARGON2_RECORD = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;

export interface ServerPasswordRecord {
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
}

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password1',
  'password123',
  'qwerty123',
  'admin123',
  'letmein1',
  'welcome1',
  '11111111',
  '00000000',
  'abcdefgh',
]);

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string') {
    return { valid: false, reason: 'Password is required.' };
  }
  if (password.length < 8) {
    return { valid: false, reason: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, reason: 'Password must not exceed 128 characters.' };
  }
  if (password.trim().length === 0) {
    return { valid: false, reason: 'Password cannot be whitespace only.' };
  }
  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase()) || /^(.)\1+$/.test(password)) {
    return { valid: false, reason: 'Password is too common or repetitive.' };
  }
  return { valid: true };
}

export async function hashPasswordServer(password: string): Promise<ServerPasswordRecord> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string.');
  }
  return {
    passwordHash: await hash(password, ARGON2_OPTIONS),
    passwordSalt: 'embedded',
    iterations: 0,
  };
}

let timingRecord: Promise<ServerPasswordRecord> | undefined;

export async function verifyUnknownPassword(password: string): Promise<void> {
  timingRecord ??= hashPasswordServer(crypto.randomBytes(32).toString('base64url'));
  await verifyPasswordServer(password, await timingRecord);
}

export async function verifyPasswordServer(
  password: string,
  record: Partial<ServerPasswordRecord> | null | undefined
): Promise<boolean> {
  if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
    return false;
  }
  if (
    !record ||
    typeof record.passwordHash !== 'string' ||
    typeof record.passwordSalt !== 'string' ||
    !record.passwordHash ||
    !record.passwordSalt
  ) {
    return false;
  }

  if (record.passwordHash.startsWith('$argon2id$')) {
    if (!ARGON2_RECORD.test(record.passwordHash)) return false;
    return verify(record.passwordHash, password).catch(() => false);
  }

  const iterations = Number(record.iterations);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 5_000_000) {
    return false;
  }

  let saltBuf: Buffer;
  let expectedBuf: Buffer;
  try {
    saltBuf = Buffer.from(record.passwordSalt, 'base64');
    expectedBuf = Buffer.from(record.passwordHash, 'base64');
  } catch {
    return false;
  }

  if (saltBuf.length !== SALT_BYTES || expectedBuf.length !== KEY_BYTES) {
    return false;
  }

  try {
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.pbkdf2(
        Buffer.from(password, 'utf8'),
        saltBuf,
        iterations,
        expectedBuf.length,
        'sha256',
        (err, key) => {
          if (err) reject(err);
          else resolve(key);
        }
      );
    });
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}
