import crypto from 'crypto';

export const SERVER_PBKDF2_ITERATIONS = 600_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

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
  const hasLetter = /[A-Za-z]/.test(password);
  const hasDigitOrSymbol = /[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password);
  if (!hasLetter || !hasDigitOrSymbol) {
    return {
      valid: false,
      reason: 'Password must combine letters with at least one number or symbol.',
    };
  }
  return { valid: true };
}

export async function hashPasswordServer(password: string): Promise<ServerPasswordRecord> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string.');
  }
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.pbkdf2(
      Buffer.from(password, 'utf8'),
      salt,
      SERVER_PBKDF2_ITERATIONS,
      KEY_BYTES,
      'sha256',
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });

  return {
    passwordHash: derived.toString('base64'),
    passwordSalt: salt.toString('base64'),
    iterations: SERVER_PBKDF2_ITERATIONS,
  };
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

  if (saltBuf.length === 0 || expectedBuf.length === 0) {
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
