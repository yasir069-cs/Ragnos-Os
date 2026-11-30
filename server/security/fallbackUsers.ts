import type { RolePermissionsMap, SystemUser, UserRole } from '../../src/types/ragnos.ts';
import { hashPasswordServer } from './password.ts';

export interface ServerUserRecord extends SystemUser {
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
}

/**
 * Default RBAC permission matrix aligned with the application store.
 * Notice: reception.sections.trainers is enabled (staff schedule/attendance),
 * while salary/revenue stays restricted via canViewRevenue: false.
 */
export const DEFAULT_ROLE_PERMISSIONS: RolePermissionsMap = {
  master_key: {
    sections: {
      dashboard: true,
      members: true,
      plans: true,
      billing: true,
      attendance: true,
      personal_training: true,
      lockers: true,
      academy: true,
      visitors: true,
      trainers: true,
      inventory: true,
      reports: true,
      activity_logs: true,
      settings: true,
      support: true,
    },
    canViewRevenue: true,
    canViewUnmaskedCivilId: true,
    canViewFinancialNotifications: true,
    canViewStockAlerts: true,
  },
  admin: {
    sections: {
      dashboard: true,
      members: true,
      plans: true,
      billing: true,
      attendance: true,
      personal_training: true,
      lockers: true,
      academy: true,
      visitors: true,
      trainers: true,
      inventory: true,
      reports: true,
      activity_logs: true,
      settings: true,
      support: true,
    },
    canViewRevenue: true,
    canViewUnmaskedCivilId: true,
    canViewFinancialNotifications: true,
    canViewStockAlerts: true,
  },
  manager: {
    sections: {
      dashboard: true,
      members: true,
      plans: true,
      billing: true,
      attendance: true,
      personal_training: true,
      lockers: true,
      academy: true,
      visitors: true,
      trainers: true,
      inventory: true,
      reports: true,
      activity_logs: false,
      settings: false,
      support: true,
    },
    canViewRevenue: true,
    canViewUnmaskedCivilId: false,
    canViewFinancialNotifications: true,
    canViewStockAlerts: true,
  },
  reception: {
    sections: {
      dashboard: true,
      members: true,
      plans: true,
      billing: true,
      attendance: true,
      personal_training: true,
      lockers: true,
      academy: true,
      visitors: true,
      trainers: true,
      inventory: true,
      reports: false,
      activity_logs: false,
      settings: false,
      support: true,
    },
    canViewRevenue: false,
    canViewUnmaskedCivilId: false,
    canViewFinancialNotifications: false,
    canViewStockAlerts: true,
  },
  trainer: {
    sections: {
      dashboard: true,
      members: true,
      plans: false,
      billing: false,
      attendance: true,
      personal_training: true,
      lockers: false,
      academy: true,
      visitors: false,
      trainers: true,
      inventory: false,
      reports: false,
      activity_logs: false,
      settings: false,
      support: true,
    },
    canViewRevenue: false,
    canViewUnmaskedCivilId: false,
    canViewFinancialNotifications: false,
    canViewStockAlerts: false,
  },
};

// In-memory PBKDF2-hashed user store used ONLY when Oracle DB is in local-store-fallback standby.
// Never exposes passwordHash/passwordSalt to the browser.
const fallbackUsers: ServerUserRecord[] = [
  {
    id: 'usr-master',
    username: 'owner@ragnos.kw',
    fullNameEn: 'Sheikh Faisal Al-Sabah',
    fullNameAr: 'الشيخ فيصل الصباح',
    phone: '+965 9900 1000',
    passwordHash: 'GcTXWYm4dsyJ0z0tu26XAYci0NzW6uHBnLgayaKAk8U=',
    passwordSalt: 'nzgWHvc98kKOipaqfCu2Uw==',
    iterations: 600000,
    role: 'master_key',
    active: true,
    lastLogin: '2026-11-17 09:00',
  },
  {
    id: 'usr-1',
    username: 'admin@ragnos.kw',
    fullNameEn: 'Khalid Al-Mutawa',
    fullNameAr: 'خالد المطوع',
    phone: '+965 9900 2000',
    passwordHash: 'stNs2In1xtJha6iJ+x0ZGcaWa03eTdakeXPbhWDXu4g=',
    passwordSalt: 'EnCvN2c9HXYoNGD7837iVw==',
    iterations: 600000,
    role: 'admin',
    active: true,
    lastLogin: '2026-11-17 08:30',
  },
  {
    id: 'usr-manager',
    username: 'manager@ragnos.kw',
    fullNameEn: 'Hamad Al-Subaie',
    fullNameAr: 'حمد السبيعي',
    phone: '+965 9940 1120',
    passwordHash: 'kzy34kQ2LS6Bof+c9toM4PoPchtl/PNkeS/UiOjTyOQ=',
    passwordSalt: 'WNiVOZgUPSEI/+abvt98AQ==',
    iterations: 600000,
    role: 'manager',
    active: true,
    lastLogin: '2026-11-17 08:02',
  },
  {
    id: 'usr-2',
    username: 'reception@ragnos.kw',
    fullNameEn: 'Jasem Al-Kandari',
    fullNameAr: 'جاسم الكندري',
    phone: '+965 6555 6134',
    passwordHash: 'DYwG435arRTiCqBeuECK/5l3550285g0KmefawtXFxk=',
    passwordSalt: 'JBPxpkxwLYFo3XY2mmhQOQ==',
    iterations: 600000,
    role: 'reception',
    active: true,
    lastLogin: '2026-11-17 07:05',
  },
  {
    id: 'usr-3',
    username: 'trainer@ragnos.kw',
    fullNameEn: 'Bader Al-Ajmi',
    fullNameAr: 'بدر العجمي',
    phone: '+965 5521 8830',
    passwordHash: '1EOHsFvU+9ARStd6efgsdPxfGYyRT0rnno6ixTrz/OM=',
    passwordSalt: 'XOwKzj2WLLC2PeCq86Xe3Q==',
    iterations: 600000,
    role: 'trainer',
    active: true,
    lastLogin: '2026-11-16 14:15',
  },
];

let fallbackRolePermissions: RolePermissionsMap = structuredClone(DEFAULT_ROLE_PERMISSIONS);

export function getFallbackRolePermissions(): RolePermissionsMap {
  return fallbackRolePermissions;
}

export function setFallbackRolePermission(
  role: UserRole,
  config: RolePermissionsMap[UserRole]
): void {
  const isAdminOrOwner = role === 'master_key' || role === 'admin';
  fallbackRolePermissions = {
    ...fallbackRolePermissions,
    [role]: {
      ...config,
      sections: {
        ...config.sections,
        activity_logs: isAdminOrOwner ? Boolean(config.sections.activity_logs ?? true) : false,
      },
    },
  };
}

export function findFallbackUserByUsername(username: string): ServerUserRecord | undefined {
  const clean = username.trim().toLowerCase();
  return fallbackUsers.find((u) => u.username.toLowerCase() === clean);
}

export function findFallbackUserById(id: string): ServerUserRecord | undefined {
  return fallbackUsers.find((u) => u.id === id);
}

export function listFallbackUsers(): ServerUserRecord[] {
  return [...fallbackUsers];
}

export async function createOrUpdateFallbackUser(input: {
  id?: string;
  username: string;
  fullNameEn: string;
  fullNameAr: string;
  phone?: string;
  password: string;
  role: UserRole;
  active?: boolean;
}): Promise<ServerUserRecord> {
  const hashed = await hashPasswordServer(input.password);
  const existingIdx = fallbackUsers.findIndex(
    (u) =>
      (input.id && u.id === input.id) ||
      u.username.toLowerCase() === input.username.trim().toLowerCase()
  );
  const rec: ServerUserRecord = {
    id:
      existingIdx >= 0
        ? fallbackUsers[existingIdx].id
        : input.id || `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    username: input.username.trim().toLowerCase(),
    fullNameEn: input.fullNameEn.trim(),
    fullNameAr: input.fullNameAr.trim() || input.fullNameEn.trim(),
    phone: input.phone?.trim() || undefined,
    passwordHash: hashed.passwordHash,
    passwordSalt: hashed.passwordSalt,
    iterations: hashed.iterations,
    role: input.role,
    active: input.active ?? true,
    lastLogin: existingIdx >= 0 ? fallbackUsers[existingIdx].lastLogin : '—',
  };
  if (existingIdx >= 0) {
    fallbackUsers[existingIdx] = rec;
  } else {
    fallbackUsers.push(rec);
  }
  return rec;
}

export function updateFallbackUserRole(id: string, role: UserRole): ServerUserRecord | null {
  const user = fallbackUsers.find((u) => u.id === id);
  if (!user) return null;
  user.role = role;
  return user;
}

export function toggleFallbackUserActive(id: string, active?: boolean): ServerUserRecord | null {
  const user = fallbackUsers.find((u) => u.id === id);
  if (!user) return null;
  user.active = typeof active === 'boolean' ? active : !user.active;
  return user;
}

export async function updateFallbackUserPassword(
  id: string,
  newPassword: string
): Promise<ServerUserRecord | null> {
  const user = fallbackUsers.find((u) => u.id === id);
  if (!user) return null;
  const hashed = await hashPasswordServer(newPassword);
  user.passwordHash = hashed.passwordHash;
  user.passwordSalt = hashed.passwordSalt;
  user.iterations = hashed.iterations;
  return user;
}

export function deleteFallbackUser(id: string): boolean {
  const idx = fallbackUsers.findIndex((u) => u.id === id);
  if (idx < 0) return false;
  if (fallbackUsers[idx].role === 'master_key') return false;
  fallbackUsers.splice(idx, 1);
  return true;
}
