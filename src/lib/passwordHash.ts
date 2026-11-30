/**
 * Frontend-only hashing does NOT make the app secure. Anyone with browser access can
 * edit localStorage. Real authentication must be done by the backend API (Oracle) with
 * server-side password hashing and sessions/JWT.
 */

export const PBKDF2_ITERATIONS = 600_000;
const SALT_BYTES = 16;
const DERIVED_BITS = 256;

export interface PasswordHashRecord {
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
}

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is not available in this environment.');
  }
  return subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array | null {
  try {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function hashPassword(password: string): Promise<PasswordHashRecord> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string.');
  }

  const subtle = getSubtleCrypto();
  const salt = new Uint8Array(SALT_BYTES);
  globalThis.crypto.getRandomValues(salt);

  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derivedBuffer = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    DERIVED_BITS
  );

  return {
    passwordHash: bytesToBase64(new Uint8Array(derivedBuffer)),
    passwordSalt: bytesToBase64(salt),
    iterations: PBKDF2_ITERATIONS,
  };
}

export async function verifyPassword(
  password: string,
  record: Partial<PasswordHashRecord> | null | undefined
): Promise<boolean> {
  if (typeof password !== 'string' || password.length === 0) {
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
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 5_000_000) {
    return false;
  }

  const salt = base64ToBytes(record.passwordSalt);
  const expectedHash = base64ToBytes(record.passwordHash);
  if (!salt || !expectedHash || salt.length === 0 || expectedHash.length === 0) {
    return false;
  }

  try {
    const subtle = getSubtleCrypto();
    const keyMaterial = await subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );

    const derivedBuffer = await subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: new Uint8Array(salt),
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      expectedHash.length * 8
    );

    return constantTimeEqual(new Uint8Array(derivedBuffer), expectedHash);
  } catch {
    return false;
  }
}
