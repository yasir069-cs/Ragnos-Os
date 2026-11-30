import type { SystemUser, UserRole } from '../types/ragnos';
import { hashPassword } from './passwordHash';

const VALID_ROLES: ReadonlySet<UserRole> = new Set([
  'master_key',
  'admin',
  'manager',
  'reception',
  'trainer',
]);

export interface PendingUserPasswordMigration {
  userId: string;
  plainPassword: string;
}

export interface SanitizedUsersResult {
  users: SystemUser[];
  pendingMigrations: PendingUserPasswordMigration[];
  hadLegacyPlainFields: boolean;
}

function hasValidHashRecord(raw: Record<string, unknown>): boolean {
  const iterations = Number(raw.iterations);
  return (
    typeof raw.passwordHash === 'string' &&
    raw.passwordHash.length > 0 &&
    typeof raw.passwordSalt === 'string' &&
    raw.passwordSalt.length > 0 &&
    Number.isInteger(iterations) &&
    iterations > 0
  );
}

/**
 * Synchronously strips any plain-text `password` / `pass` fields from persisted
 * user records so plain secrets never enter Zustand state or localStorage again.
 * Records containing legacy plain-text passwords are queued for async PBKDF2 hashing.
 */
export function sanitizePersistedUsers(
  rawUsers: unknown,
  defaultUsers: SystemUser[]
): SanitizedUsersResult {
  if (!Array.isArray(rawUsers)) {
    return {
      users: defaultUsers,
      pendingMigrations: [],
      hadLegacyPlainFields: false,
    };
  }

  const sanitized: SystemUser[] = [];
  const pendingMigrations: PendingUserPasswordMigration[] = [];
  let hadLegacyPlainFields = false;

  rawUsers.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return;
    }

    const raw = entry as Record<string, unknown>;
    if (typeof raw.username !== 'string' || !raw.username.trim()) {
      return;
    }

    const cleanUsername = raw.username.trim();
    const fallbackMatch = defaultUsers.find(
      (d) =>
        d.id === raw.id || d.username.trim().toLowerCase() === cleanUsername.toLowerCase()
    );

    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : fallbackMatch?.id || `usr-migrated-${index}`;

    const role: UserRole =
      typeof raw.role === 'string' && VALID_ROLES.has(raw.role as UserRole)
        ? (raw.role as UserRole)
        : (fallbackMatch?.role ?? 'reception');

    const fullNameEn =
      typeof raw.fullNameEn === 'string' && raw.fullNameEn.trim()
        ? raw.fullNameEn.trim()
        : (fallbackMatch?.fullNameEn ?? cleanUsername);

    const fullNameAr =
      typeof raw.fullNameAr === 'string' && raw.fullNameAr.trim()
        ? raw.fullNameAr.trim()
        : (fallbackMatch?.fullNameAr ?? fullNameEn);

    const legacyPlain =
      typeof raw.password === 'string' && raw.password.length > 0
        ? raw.password
        : typeof raw.pass === 'string' && raw.pass.length > 0
          ? raw.pass
          : null;

    if ('password' in raw || 'pass' in raw) {
      hadLegacyPlainFields = true;
    }

    let passwordHash = '';
    let passwordSalt = '';
    let iterations = 0;

    if (legacyPlain) {
      pendingMigrations.push({ userId: id, plainPassword: legacyPlain });
    } else if (hasValidHashRecord(raw)) {
      passwordHash = String(raw.passwordHash);
      passwordSalt = String(raw.passwordSalt);
      iterations = Number(raw.iterations);
    } else if (fallbackMatch) {
      passwordHash = fallbackMatch.passwordHash ?? '';
      passwordSalt = fallbackMatch.passwordSalt ?? '';
      iterations = fallbackMatch.iterations ?? 0;
    }

    const cleanUser: SystemUser = {
      id,
      username: cleanUsername,
      fullNameEn,
      fullNameAr,
      ...(typeof raw.phone === 'string' && raw.phone.trim() ? { phone: raw.phone.trim() } : {}),
      passwordHash,
      passwordSalt,
      iterations,
      role,
      active: typeof raw.active === 'boolean' ? raw.active : (fallbackMatch?.active ?? true),
      lastLogin:
        typeof raw.lastLogin === 'string' && raw.lastLogin.trim()
          ? raw.lastLogin
          : (fallbackMatch?.lastLogin ?? '—'),
    };

    sanitized.push(cleanUser);
  });

  if (sanitized.length === 0) {
    return {
      users: defaultUsers,
      pendingMigrations: [],
      hadLegacyPlainFields,
    };
  }

  return {
    users: sanitized,
    pendingMigrations,
    hadLegacyPlainFields,
  };
}

/**
 * Full async migration helper for persisted user arrays (useful both on store load and tests).
 */
export async function migrateLegacySystemUsers(
  rawUsers: unknown,
  defaultUsers: SystemUser[]
): Promise<{ users: SystemUser[]; migratedCount: number }> {
  const { users, pendingMigrations } = sanitizePersistedUsers(rawUsers, defaultUsers);
  if (pendingMigrations.length === 0) {
    return { users, migratedCount: 0 };
  }

  const hashedById = new Map<string, Awaited<ReturnType<typeof hashPassword>>>();
  for (const item of pendingMigrations) {
    try {
      const hashed = await hashPassword(item.plainPassword);
      hashedById.set(item.userId, hashed);
    } catch {
      // Ignore corrupt/unhashable legacy entries without crashing
    }
  }

  const migratedUsers = users.map((user) => {
    const hashed = hashedById.get(user.id);
    if (!hashed) return user;
    return {
      ...user,
      passwordHash: hashed.passwordHash,
      passwordSalt: hashed.passwordSalt,
      iterations: hashed.iterations,
    };
  });

  return { users: migratedUsers, migratedCount: hashedById.size };
}
