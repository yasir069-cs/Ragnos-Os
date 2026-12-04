import { changeMembershipFreeze, prepareMembershipTransfer, membershipReceiptPeriod, membershipReceiptPurpose, type TransferChange } from '../lib/membershipLifecycle';
import { academyAgeGroup, canEnrollInAcademy, isAdultPtEligible, samePtClientAndStart } from '../lib/trainingEligibility';
import { create } from 'zustand';
import {
  GYM_LOGO_PATH,
  initialAcademyPrograms,
  initialActivityLogs,
  initialAttendance,
  initialDailyVisitors,
  initialGymSettings,
  initialInventory,
  initialInventoryAdjustments,
  initialLockerAssignments,
  initialLockerPlans,
  initialLockers,
  initialMembers,
  initialNotifications,
  initialPaymentMethods,
  initialPersonalTraining,
  initialPlans,
  initialPtLogs,
  initialReceipts,
  initialRolePermissions,
  initialStaff,
  initialStaffAttendance,
  initialSupportTickets,
  initialSystemUsers,
  initialZktecoDevices,
  initialZktecoEvents,
  OFFICIAL_LOGO_PATH,
} from '../data/mockData';
import { sanitizePersistedUsers, type PendingUserPasswordMigration } from '../lib/authMigration';
import { syncDerivedBrandingFields } from '../lib/branding';
import {
  cascadeDeleteMemberState,
  recomputePtAfterLogDelete,
  releaseMemberLockers,
  revertInventoryAdjustmentState,
} from '../lib/crudHelpers';
import {
  calculatePlanPeriod,
  calculateReceiptTotals,
  computeVisitorValidUntil,
  DAILY_VISITOR_PLANS,
  ensureMemberPlanHistory,
  evaluateAttendanceCheckIn,
  extractKuwaitLocalDigits,
  formatPlanDurationLabels,
  generateBulkLockers,
  getDefaultPaymentBreakdown,
  getKuwaitDateTime,
  getKuwaitTodayIso,
  isBookingReceipt,
  isGymBillingReceipt,
  getNextNumericCode,
  inferPaymentMethodFromBreakdown,
  normalizeCivilIdInput,
  normalizeKuwaitPhone,
  normalizePaymentBreakdown,
  previewMembershipUpgrade,
  resolveReceiptBreakdown,
  roundKwd,
  shiftIsoDate,
  validateManualDiscount,
  validatePaymentBreakdown,
  type BulkLockerInput,
} from '../lib/gymCalculations';
import {
  applyMonotonicGateSyncResult,
  lockerRentalEndDate,
  memberCanRentLocker,
  canAccessActivityLogs,
  canGrantComplimentaryDays,
  canUserUsePaymentMethod,
  computeAttendanceSourceKey,
  evaluateMemberGateEligibility,
  getPermittedPaymentMethodsForUser,
  isPaymentMethodReferencedByReceipts,
  previewComplimentaryDays,
  previewVisitorConversion,
  sanitizeActivityLogText,
  validateLockerAssignmentEligibility,
  findOccupiedLockerForMember,
  type ActivityLogFilter,
} from '../lib/modules4to10';
import { hashPassword, verifyPassword } from '../lib/passwordHash';
import {
  authApi,
  checkOracleHealth,
  fetchOracleBootstrap,
  oracleSync,
  saveReceiptStrictViaOracle,
  standaloneDemoBuild,
  upgradeMemberViaOracle,
  verifyZktecoGateViaOracle,
} from '../lib/services/ragnosService';
import {
  deriveZktecoPin,
  evaluateZktecoGateAccess,
  findMemberByBiometricOrCode,
} from '../lib/zktecoGate';
import type {
  AcademyProgram,
  AppNotification,
  AttendanceRecord,
  DailyVisitor,
  DailyVisitorPlan,
  GateDeviceDeliveryStatus,
  GateSyncHistoryEntry,
  GateSyncStatus,
  GenderSection,
  GymProfileSnapshot,
  GymSettings,
  InventoryAdjustment,
  InventoryItem,
  Language,
  LockerAssignmentRecord,
  LockerPlan,
  LockerUnit,
  Member,
  MemberProfileDetails,
  MembershipHistoryEntry,
  MembershipPlan,
  NavSection,
  NotificationCategory,
  PaymentBreakdown,
  PaymentMethod,
  PaymentMethodConfig,
  MemberPtCheckout,
  PersonalTrainingAssignment,
  PtSessionLog,
  Receipt,
  ReceiptFormat,
  ReceiptLineItem,
  ReceiptPurpose,
  ReferralSource,
  RolePermissionConfig,
  RolePermissionsMap,
  StaffActivityLog,
  StaffAttendanceRecord,
  StaffMember,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
  SystemUser,
  ThemeMode,
  UserRole,
  VisitorPassType,
  ZktecoDevice,
  ZktecoGateDirection,
  ZktecoGateEvent,
} from '../types/ragnos';

const allowStandaloneDemo = standaloneDemoBuild || import.meta.env?.DEV === true || typeof window === 'undefined';
const PREFERENCES_KEY = 'ragnos_preferences_v1';
let authGeneration = 0;

const STORAGE_KEY = standaloneDemoBuild ? 'ragnos_demo_state_v1' : 'ragnos_gymos_frontend_state_v1';

export interface AuthSession {
  authenticated: boolean;
  userId?: string;
  username: string;
  displayNameEn: string;
  displayNameAr: string;
  role: UserRole;
}

export function canRoleAccessSection(
  role: UserRole,
  section: NavSection,
  rolePermissions?: RolePermissionsMap
): boolean {
  // Module 9: Staff Activity Logs strictly Admin & Owner only
  if (section === 'activity_logs') {
    return canAccessActivityLogs(role);
  }
  const matrix = rolePermissions ?? initialRolePermissions;
  const config = matrix[role];
  if (!config || !config.sections) return false;
  if ((role === 'admin' || role === 'master_key') && section === 'settings') return true;
  return Boolean(config.sections[section]);
}

export function filterNotificationsForRole(
  notifications: AppNotification[],
  role: UserRole,
  rolePermissions: RolePermissionsMap
): AppNotification[] {
  const perms = rolePermissions[role] ?? initialRolePermissions[role];
  return notifications.filter((n) => {
    switch (n.category) {
      case 'financial':
        return perms.canViewFinancialNotifications && perms.sections.billing;
      case 'stock':
        return perms.canViewStockAlerts && perms.sections.inventory;
      case 'membership':
        return perms.sections.members;
      case 'attendance':
        return perms.sections.attendance || perms.sections.visitors;
      case 'training':
        return perms.sections.personal_training || perms.sections.academy;
      case 'support':
        return Boolean(perms.sections.support);
      default:
        return false;
    }
  });
}

interface PersistedSlice {
  language: Language;
  theme: ThemeMode;
  auth: AuthSession;
  activeSection: NavSection;
  settings: GymSettings;
  members: Member[];
  plans: MembershipPlan[];
  receipts: Receipt[];
  attendance: AttendanceRecord[];
  staff: StaffMember[];
  staffAttendance: StaffAttendanceRecord[];
  inventory: InventoryItem[];
  inventoryAdjustments: InventoryAdjustment[];
  systemUsers: SystemUser[];
  personalTraining: PersonalTrainingAssignment[];
  ptLogs: PtSessionLog[];
  lockers: LockerUnit[];
  lockerPlans: LockerPlan[];
  lockerAssignments: LockerAssignmentRecord[];
  academyPrograms: AcademyProgram[];
  dailyVisitors: DailyVisitor[];
  paymentMethods: PaymentMethodConfig[];
  activityLogs: StaffActivityLog[];
  complimentaryKeysUsed: Record<string, boolean>;
  rolePermissions: RolePermissionsMap;
  notifications: AppNotification[];
  readNotificationIds: string[];
  zktecoDevices: ZktecoDevice[];
  zktecoEvents: ZktecoGateEvent[];
  supportTickets: SupportTicket[];
}

function getDefaultPersistedSlice(): PersistedSlice {
  return {
    language: 'en',
    theme: 'dark',
    auth: {
      authenticated: false,
      userId: 'usr-admin',
      username: 'admin@ragnos.kw',
      displayNameEn: 'Khalid Al-Mutawa',
      displayNameAr: 'خالد المطوع',
      role: 'admin',
    },
    activeSection: 'dashboard',
    settings: initialGymSettings,
    members: initialMembers,
    plans: initialPlans,
    receipts: initialReceipts,
    attendance: initialAttendance,
    staff: initialStaff,
    staffAttendance: initialStaffAttendance,
    inventory: initialInventory,
    inventoryAdjustments: initialInventoryAdjustments,
    systemUsers: initialSystemUsers,
    personalTraining: initialPersonalTraining,
    ptLogs: initialPtLogs,
    lockers: initialLockers,
    lockerPlans: initialLockerPlans,
    lockerAssignments: initialLockerAssignments,
    academyPrograms: initialAcademyPrograms,
    dailyVisitors: initialDailyVisitors,
    paymentMethods: initialPaymentMethods,
    activityLogs: initialActivityLogs,
    complimentaryKeysUsed: {},
    rolePermissions: initialRolePermissions,
    notifications: initialNotifications,
    readNotificationIds: [],
    zktecoDevices: initialZktecoDevices,
    zktecoEvents: initialZktecoEvents,
    supportTickets: initialSupportTickets,
  };
}

function getManagedState(): PersistedSlice {
  return {
    ...getDefaultPersistedSlice(),
    auth: {
      authenticated: false, username: '', displayNameEn: '', displayNameAr: '', role: 'reception',
    },
    members: [], plans: [], receipts: [], attendance: [], staff: [], staffAttendance: [],
    inventory: [], inventoryAdjustments: [], systemUsers: [], personalTraining: [], ptLogs: [],
    lockers: [], lockerPlans: [], lockerAssignments: [], academyPrograms: [], dailyVisitors: [],
    paymentMethods: [], activityLogs: [], notifications: [], readNotificationIds: [],
    zktecoDevices: [], zktecoEvents: [], supportTickets: [],
  };
}

function readPreferences(): Partial<Pick<PersistedSlice, 'language' | 'theme'>> {
  try {
    const stored = JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) || '{}');
    return {
      ...(stored.language === 'en' || stored.language === 'ar' ? { language: stored.language } : {}),
      ...(stored.theme === 'dark' || stored.theme === 'light' ? { theme: stored.theme } : {}),
    };
  } catch {
    return {};
  }
}

function mergeRolePermissions(
  defaults: RolePermissionsMap,
  saved?: Partial<RolePermissionsMap>
): RolePermissionsMap {
  const mergeOne = (role: UserRole): RolePermissionConfig => ({
    ...defaults[role],
    ...(saved?.[role] ?? {}),
    sections: {
      ...defaults[role].sections,
      ...(saved?.[role]?.sections ?? {}),
      activity_logs: canAccessActivityLogs(role),
    },
  });
  return {
    master_key: {
      ...mergeOne('master_key'),
      sections: { ...mergeOne('master_key').sections, settings: true, activity_logs: true },
    },
    admin: {
      ...mergeOne('admin'),
      sections: { ...mergeOne('admin').sections, settings: true, activity_logs: true },
    },
    manager: {
      ...mergeOne('manager'),
      sections: { ...mergeOne('manager').sections, activity_logs: false },
    },
    reception: {
      ...mergeOne('reception'),
      sections: { ...mergeOne('reception').sections, activity_logs: false },
    },
    trainer: {
      ...mergeOne('trainer'),
      sections: { ...mergeOne('trainer').sections, activity_logs: false },
    },
  };
}

let pendingUserMigrations: PendingUserPasswordMigration[] = [];
let pendingPlainFieldCleanup = false;
let activeMigrationPromise: Promise<void> | null = null;

function isHttpRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof fetch === 'function' &&
    typeof window.location?.protocol === 'string' &&
    /^https?:$/i.test(window.location.protocol)
  );
}

const STANDALONE_AUTH_STORAGE_KEY = standaloneDemoBuild ? 'ragnos_demo_auth_v1' : 'ragnos_standalone_auth_v1';
const STANDALONE_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

interface StandaloneAuthStored {
  username: string;
  displayNameEn: string;
  displayNameAr: string;
  role: UserRole;
  expiresAt: number;
}

function loadStandaloneAuthSession(): AuthSession | null {
  if (!allowStandaloneDemo || typeof window === 'undefined') return null;
  const storages = [window.localStorage, window.sessionStorage].filter(Boolean);
  for (const store of storages) {
    try {
      const raw = store.getItem(STANDALONE_AUTH_STORAGE_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<StandaloneAuthStored>;
      if (
        typeof parsed?.username === 'string' &&
        typeof parsed?.displayNameEn === 'string' &&
        typeof parsed?.displayNameAr === 'string' &&
        typeof parsed?.role === 'string' &&
        typeof parsed?.expiresAt === 'number'
      ) {
        if (parsed.expiresAt > Date.now()) {
          return {
            authenticated: true,
            username: parsed.username,
            displayNameEn: parsed.displayNameEn,
            displayNameAr: parsed.displayNameAr,
            role: parsed.role as UserRole,
          };
        }
        clearStandaloneAuthSession();
      }
    } catch {
      // Ignore storage access or JSON errors
    }
  }
  return null;
}

function saveStandaloneAuthSession(auth: AuthSession, rememberMe = true): void {
  if (typeof window === 'undefined') return;
  const payload: StandaloneAuthStored = {
    username: auth.username,
    displayNameEn: auth.displayNameEn,
    displayNameAr: auth.displayNameAr,
    role: auth.role,
    expiresAt: Date.now() + STANDALONE_SESSION_TTL_MS,
  };
  try {
    if (rememberMe) {
      window.localStorage?.setItem(STANDALONE_AUTH_STORAGE_KEY, JSON.stringify(payload));
      window.sessionStorage?.removeItem(STANDALONE_AUTH_STORAGE_KEY);
    } else {
      window.sessionStorage?.setItem(STANDALONE_AUTH_STORAGE_KEY, JSON.stringify(payload));
      window.localStorage?.removeItem(STANDALONE_AUTH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy errors
  }
}

function clearStandaloneAuthSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem(STANDALONE_AUTH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  try {
    window.sessionStorage?.removeItem(STANDALONE_AUTH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function restoreSeedUserHashes(users: SystemUser[]): SystemUser[] {
  let changed = false;
  const next = users.map((u) => {
    if (u.passwordHash && u.passwordSalt && (u.iterations ?? 0) > 0) {
      return u;
    }
    const seedMatch = initialSystemUsers.find(
      (seed) =>
        seed.id === u.id || seed.username.trim().toLowerCase() === u.username.trim().toLowerCase()
    );
    if (!seedMatch) return u;
    changed = true;
    return {
      ...u,
      passwordHash: seedMatch.passwordHash,
      passwordSalt: seedMatch.passwordSalt,
      iterations: seedMatch.iterations,
    };
  });
  return changed ? next : users;
}

function sanitizeSliceForPersistence(slice: PersistedSlice, stripHashes: boolean): PersistedSlice {
  return {
    ...slice,
    systemUsers: slice.systemUsers.map((u) => {
      const clean = { ...u } as SystemUser & { password?: unknown; pass?: unknown };
      delete clean.password;
      delete clean.pass;
      if (stripHashes) {
        clean.passwordHash = '';
        clean.passwordSalt = '';
        clean.iterations = 0;
      }
      return clean;
    }),
  };
}

function toNumericEntityCode(raw: string | undefined, fallbackOffset = 0): string {
  if (!raw) return '';
  if (/^\d+$/.test(raw.trim())) return raw.trim();
  const digits = raw.replace(/\D/g, '');
  if (!digits) return raw;
  const num = Number(digits);
  return Number.isFinite(num) ? String(fallbackOffset > 0 ? fallbackOffset + (num % 10000) : num) : raw;
}

function normalizeReceiptNumericNumber(raw: string | undefined, idx: number): string {
  if (!raw) return String(10001 + idx);
  if (/^\d{4,}$/.test(raw.trim())) return raw.trim();
  const tailMatch = raw.match(/(\d+)$/);
  if (tailMatch) {
    const n = Number(tailMatch[1]);
    return String(n >= 10000 ? n : 10000 + n);
  }
  return String(10001 + idx);
}

function normalizeEntitiesNumeric(data: {
  members: Member[];
  attendance: AttendanceRecord[];
  receipts: Receipt[];
  dailyVisitors: DailyVisitor[];
  inventory: InventoryItem[];
  supportTickets: SupportTicket[];
  zktecoEvents: ZktecoGateEvent[];
}) {
  const members = data.members.map((m, idx) => {
    const numericCode = /^\d+$/.test(m.memberCode?.trim() || '')
      ? m.memberCode.trim()
      : toNumericEntityCode(m.memberCode) || String(1001 + idx);
    return {
      ...m,
      memberCode: numericCode,
      zktecoPin: m.zktecoPin || numericCode,
    };
  });

  const attendance = data.attendance.map((a) => ({
    ...a,
    memberCode: /^\d+$/.test(a.memberCode?.trim() || '')
      ? a.memberCode.trim()
      : toNumericEntityCode(a.memberCode) || a.memberCode,
  }));

  const receipts = data.receipts.map((rec, idx) => {
    const paid = rec.paidAmountKwd ?? rec.grandTotalKwd;
    const paymentBreakdown = resolveReceiptBreakdown({
      grandTotalKwd: rec.grandTotalKwd,
      paidAmountKwd: paid,
      paymentMethod: rec.paymentMethod,
      paymentBreakdown: rec.paymentBreakdown,
    });
    const paymentMethod = rec.paymentMethod ?? inferPaymentMethodFromBreakdown(paymentBreakdown);
    const cleaned: Record<string, unknown> = { ...rec };
    delete cleaned.remainingBalanceKwd;
    delete cleaned.nextDueDate;
    return {
      ...(cleaned as unknown as Receipt),
      receiptNumber: normalizeReceiptNumericNumber(rec.receiptNumber, idx),
      memberCode: /^\d+$/.test(rec.memberCode?.trim() || '')
        ? rec.memberCode.trim()
        : toNumericEntityCode(rec.memberCode) || rec.memberCode,
      paidAmountKwd: rec.status === 'CANCELLED' ? 0 : rec.grandTotalKwd,
      status: (rec.status === 'CANCELLED' ? 'CANCELLED' : 'PAID') as Receipt['status'],
      paymentMethod,
      paymentBreakdown,
    };
  });

  const dailyVisitors = data.dailyVisitors.map((v, idx) => {
    const passPlan: DailyVisitorPlan = v.passPlan ?? '1_day';
    const numericVisitorCode = /^\d+$/.test(v.visitorCode?.trim() || '')
      ? v.visitorCode.trim()
      : v.visitorCode?.startsWith('DAY-')
        ? String(1800 + (Number(v.visitorCode.replace(/\D/g, '')) || 201 + idx))
        : String(2001 + idx);
    return {
      ...v,
      visitorCode: numericVisitorCode,
      civilId: v.civilId ?? '',
      passPlan,
      validUntilDate: v.validUntilDate ?? computeVisitorValidUntil(v.visitDate, passPlan),
      paymentMethod: v.paymentMethod ?? 'knet',
      paymentBreakdown:
        v.paymentBreakdown ?? getDefaultPaymentBreakdown(v.paymentMethod ?? 'knet', v.passFeeKwd),
    };
  });

  const inventory = data.inventory.map((item, idx) => ({
    ...item,
    sku: /^\d+$/.test(item.sku?.trim() || '') ? item.sku.trim() : String(4001 + idx),
  }));

  const supportTickets = data.supportTickets.map((t, idx) => ({
    ...t,
    ticketNumber: /^\d+$/.test(t.ticketNumber?.trim() || '')
      ? t.ticketNumber.trim()
      : String(3001 + idx),
  }));

  const zktecoEvents = data.zktecoEvents.map((ev) => ({
    ...ev,
    memberCode: ev.memberCode
      ? /^\d+$/.test(ev.memberCode.trim())
        ? ev.memberCode.trim()
        : toNumericEntityCode(ev.memberCode)
      : undefined,
  }));

  return {
    members,
    attendance,
    receipts,
    dailyVisitors,
    inventory,
    supportTickets,
    zktecoEvents,
  };
}

function loadInitialState(): PersistedSlice {
  if (!allowStandaloneDemo) return { ...getManagedState(), ...readPreferences() };
  const defaults = getDefaultPersistedSlice();
  pendingUserMigrations = [];
  pendingPlainFieldCleanup = false;
  if (typeof window === 'undefined') return defaults;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedSlice>;
      const LEGACY_PLAN_IDS = ['plan-monthly', 'plan-quarterly', 'plan-yearly', 'plan-gold'];
      const LEGACY_PLAN_MAP: Record<string, string> = {
        'plan-monthly': 'plan-spec-1m-1w',
        'plan-quarterly': 'plan-spec-3m-3m',
        'plan-yearly': 'plan-spec-6m-45d',
        'plan-gold': 'plan-spec-1y-6m',
      };
      const isPrePosterSnapshot =
        Array.isArray(parsed.plans) && parsed.plans.some((p) => LEGACY_PLAN_IDS.includes(p.id));

      const normalizedPlans: MembershipPlan[] = (
        isPrePosterSnapshot
          ? [
              ...defaults.plans,
              ...(parsed.plans ?? []).filter((p) => !LEGACY_PLAN_IDS.includes(p.id)),
            ]
          : Array.isArray(parsed.plans)
            ? parsed.plans
            : defaults.plans
      ).map((p) => ({ ...p, genderEligibility: 'men' as const }));

      const rawMembers: Member[] = Array.isArray(parsed.members)
        ? parsed.members.map((m) => ({
            ...m,
            gender: m.gender === 'women' ? 'women' : 'men',
            planId: LEGACY_PLAN_MAP[m.planId] ?? m.planId ?? '',
          }))
        : defaults.members;

      const baseStaff: StaffMember[] = Array.isArray(parsed.staff)
        ? parsed.staff.map((st, idx) => {
            const normalizedId = st.id === 'staff-nahed' ? 'staff-tariq' : st.id;
            const fallback = defaults.staff.find((d) => d.id === normalizedId);
            const cleanNameEn =
              st.fullNameEn === 'Noura Al-Subaie'
                ? 'Hamad Al-Subaie'
                : st.fullNameEn === 'Hessa Al-Qabandi'
                  ? 'Saad Al-Qabandi'
                  : normalizedId === 'staff-tariq' && st.fullNameEn === 'Cap. Tariq'
                    ? 'Cap. Nahed'
                    : st.fullNameEn;
            const cleanNameAr =
              st.fullNameAr === 'نورة السبيعي'
                ? 'حمد السبيعي'
                : st.fullNameAr === 'حصة القبندي'
                  ? 'سعد القبندي'
                  : normalizedId === 'staff-tariq' && st.fullNameAr === 'الكابتن طارق'
                    ? 'الكابتن ناهد'
                    : st.fullNameAr;
            const cleanPhoto =
              st.photoUrl?.includes('female') && fallback?.photoUrl
                ? fallback.photoUrl
                : st.photoUrl;
            return {
              ...(fallback ?? {}),
              ...st,
              id: normalizedId,
              fullNameEn: cleanNameEn,
              fullNameAr: cleanNameAr,
              photoUrl: cleanPhoto,
              genderAssignment: 'men' as const,
              staffCode: st.staffCode || fallback?.staffCode || `STF-${101 + idx}`,
              salaryKwd: typeof st.salaryKwd === 'number' ? st.salaryKwd : (fallback?.salaryKwd ?? 500),
              hireDate: st.hireDate || fallback?.hireDate || getKuwaitTodayIso(),
              nationality: st.nationality || fallback?.nationality || 'Kuwaiti',
              address: st.address || fallback?.address || defaults.settings.addressEn,
              emergencyContact: st.emergencyContact || fallback?.emergencyContact || st.phone,
              shiftType: st.shiftType || fallback?.shiftType || 'day',
              prayerBreakTime: st.prayerBreakTime || fallback?.prayerBreakTime || '11:45 – 12:05 (Dhuhr)',
              mealBreakTime:
                st.mealBreakTime ||
                fallback?.mealBreakTime ||
                (st.shiftType === 'night' ? '20:00 – 20:45 (Dinner)' : '13:00 – 13:45 (Lunch)'),
            };
          })
        : defaults.staff;

      const missingPosterCoaches = isPrePosterSnapshot
        ? defaults.staff.filter((ds) => !baseStaff.some((bs) => bs.id === ds.id))
        : [];
      const normalizedStaff = [...baseStaff, ...missingPosterCoaches];

      const LEGACY_ACADEMY_IDS = ['aca-1', 'aca-2', 'aca-3'];
      const hasLegacyAcademy =
        Array.isArray(parsed.academyPrograms) &&
        parsed.academyPrograms.some((a) => LEGACY_ACADEMY_IDS.includes(a.id));
      const normalizedAcademy: AcademyProgram[] = (
        hasLegacyAcademy
          ? [
              ...defaults.academyPrograms,
              ...(parsed.academyPrograms ?? []).filter((a) => !LEGACY_ACADEMY_IDS.includes(a.id)),
            ]
          : Array.isArray(parsed.academyPrograms)
            ? parsed.academyPrograms
            : defaults.academyPrograms
      ).map((a) => ({
        ...a,
        ageGroup: academyAgeGroup(a),
        coachId: a.coachId === 'staff-nahed' ? 'staff-tariq' : a.coachId,
        genderEligibility: 'men' as const,
      }));

      const normalizedPt: PersonalTrainingAssignment[] = isPrePosterSnapshot
        ? [
            ...defaults.personalTraining,
            ...(parsed.personalTraining ?? []).filter(
              (pt) => !['pt-1', 'pt-2', 'pt-3'].includes(pt.id)
            ),
          ]
        : Array.isArray(parsed.personalTraining)
          ? parsed.personalTraining
          : defaults.personalTraining;

      const sanitizedUsersRes = sanitizePersistedUsers(parsed.systemUsers, defaults.systemUsers);
      const existingUsers = sanitizedUsersRes.users.map((u) =>
        u.id === 'usr-manager' && u.fullNameEn === 'Noura Al-Subaie'
          ? { ...u, fullNameEn: 'Hamad Al-Subaie', fullNameAr: 'حمد السبيعي' }
          : u
      );
      pendingUserMigrations = sanitizedUsersRes.pendingMigrations;
      pendingPlainFieldCleanup = sanitizedUsersRes.hadLegacyPlainFields;
      const missingDefaultUsers = defaults.systemUsers.filter(
        (du) => !existingUsers.some((eu) => eu.role === du.role)
      );

      const rawSettings = { ...defaults.settings, ...(parsed.settings || {}) };
      const migratedSettings: GymSettings = {
        ...rawSettings,
        branchNameEn:
          !rawSettings.branchNameEn || rawSettings.branchNameEn === "MEN'S & WOMEN'S GYM"
            ? defaults.settings.branchNameEn
            : rawSettings.branchNameEn,
        branchNameAr:
          !rawSettings.branchNameAr || rawSettings.branchNameAr === 'قسم الرجال والسيدات'
            ? defaults.settings.branchNameAr
            : rawSettings.branchNameAr,
        signatureName:
          rawSettings.signatureName === 'Noura Al-Subaie · Club Director'
            ? defaults.settings.signatureName
            : rawSettings.signatureName,
        gymNameEn:
          rawSettings.gymNameEn === 'Ragnos Athletic Club Kuwait' ||
          rawSettings.gymNameEn === 'The Gym Fahaheel'
            ? defaults.settings.gymNameEn
            : rawSettings.gymNameEn,
        gymNameAr:
          rawSettings.gymNameAr === 'نادي راغنوس الرياضي الكويت' ||
          rawSettings.gymNameAr === 'ذا جيم الفحيحيل'
            ? defaults.settings.gymNameAr
            : rawSettings.gymNameAr,
        logoUrl:
          !rawSettings.logoUrl ||
          rawSettings.logoUrl === OFFICIAL_LOGO_PATH ||
          rawSettings.logoUrl.includes('Screenshot_2026-11-17_122216_ff83b0e1.png') ||
          rawSettings.logoUrl.includes('Ragnos_GymOS_Logo_bd361121.png')
            ? GYM_LOGO_PATH
            : rawSettings.logoUrl,
        addressEn:
          rawSettings.addressEn === 'Salem Al-Mubarak St, Block 4, Salmiya, Kuwait' ||
          rawSettings.addressEn === 'Makkah St, Block 10, Fahaheel, Kuwait'
            ? defaults.settings.addressEn
            : rawSettings.addressEn,
        addressAr:
          rawSettings.addressAr === 'شارع سالم المبارك، قطعة ٤، السالمية، الكويت' ||
          rawSettings.addressAr === 'شارع مكة، قطعة ١٠، الفحيحيل، الكويت'
            ? defaults.settings.addressAr
            : rawSettings.addressAr,
        stampLabel:
          rawSettings.stampLabel === 'RAGNOS ATHLETIC CLUB · KUWAIT' ||
          rawSettings.stampLabel === 'THE GYM FAHAHEEL · KUWAIT'
            ? defaults.settings.stampLabel
            : rawSettings.stampLabel,
        phone:
          rawSettings.phone === '+965 2571 8840' ? defaults.settings.phone : rawSettings.phone,
        taglineEn:
          rawSettings.taglineEn === 'Strength · Technology · Precision'
            ? defaults.settings.taglineEn
            : rawSettings.taglineEn,
        taglineAr:
          rawSettings.taglineAr === 'القوة · التكنولوجيا · الدقة'
            ? defaults.settings.taglineAr
            : rawSettings.taglineAr,
        instagram: rawSettings.instagram || defaults.settings.instagram,
        operatingHoursEn: rawSettings.operatingHoursEn || defaults.settings.operatingHoursEn,
        operatingHoursAr: rawSettings.operatingHoursAr || defaults.settings.operatingHoursAr,
        termsEn:
          rawSettings.termsEn?.startsWith('Memberships are non-refundable and non-transferable except')
            ? defaults.settings.termsEn
            : rawSettings.termsEn,
        termsAr:
          rawSettings.termsAr?.startsWith('الاشتراكات غير قابلة للاسترجاع أو التحويل إلا بموافقة')
            ? defaults.settings.termsAr
            : rawSettings.termsAr,
        receiptFooterEn:
          rawSettings.receiptFooterEn?.includes('Ragnos Athletic Club') ||
          rawSettings.receiptFooterEn?.includes('The Gym Fahaheel')
            ? defaults.settings.receiptFooterEn
            : rawSettings.receiptFooterEn,
        receiptFooterAr:
          rawSettings.receiptFooterAr?.includes('نادي راغنوس') ||
          rawSettings.receiptFooterAr?.includes('ذا جيم الفحيحيل')
            ? defaults.settings.receiptFooterAr
            : rawSettings.receiptFooterAr,
        ramadanHoursEn:
          rawSettings.ramadanHoursEn?.includes('09:00 AM – 03:00 AM') ||
          rawSettings.ramadanHoursEn?.includes('(Asia/Kuwait)')
            ? defaults.settings.ramadanHoursEn
            : rawSettings.ramadanHoursEn,
        ramadanHoursAr:
          rawSettings.ramadanHoursAr?.includes('٠٩:٠٠ صباحاً') ||
          rawSettings.ramadanHoursAr?.includes('(توقيت الكويت)')
            ? defaults.settings.ramadanHoursAr
            : rawSettings.ramadanHoursAr,
      };

      const normalizedEntities = normalizeEntitiesNumeric({
        members: rawMembers,
        attendance: Array.isArray(parsed.attendance) ? parsed.attendance : defaults.attendance,
        receipts: Array.isArray(parsed.receipts) ? parsed.receipts : defaults.receipts,
        dailyVisitors: Array.isArray(parsed.dailyVisitors)
          ? parsed.dailyVisitors
          : defaults.dailyVisitors,
        inventory: Array.isArray(parsed.inventory) ? parsed.inventory : defaults.inventory,
        supportTickets: Array.isArray(parsed.supportTickets)
          ? parsed.supportTickets
          : defaults.supportTickets,
        zktecoEvents: Array.isArray(parsed.zktecoEvents)
          ? parsed.zktecoEvents
          : defaults.zktecoEvents,
      });

      const normalizedNotifications: AppNotification[] = Array.isArray(parsed.notifications)
        ? parsed.notifications.map((n) =>
            n.id === 'not-1' && n.titleEn === 'Outstanding Receipt Due'
              ? defaults.notifications[0]
              : n
          )
        : defaults.notifications;

      const normalizedLockers = Array.isArray(parsed.lockers)
        ? parsed.lockers.map((locker) => ({ ...locker, gender: 'men' as const, zone: 'Men Section',
          size: locker.size === 'big' ? 'big' as const : 'small' as const }))
        : defaults.lockers;

      const merged: PersistedSlice = {
        ...defaults,
        ...parsed,
        plans: normalizedPlans,
        members: normalizedEntities.members,
        attendance: normalizedEntities.attendance.map((a) => ({
          ...a,
          gender: 'men' as const,
          gateDeviceId: a.gateDeviceId === 'zk-women-gate' ? 'zk-men-gate' : a.gateDeviceId,
          gateDeviceName: a.gateDeviceName === 'Women Gate' ? 'Men Main Gate' : a.gateDeviceName,
        })),
        personalTraining: normalizedPt.map((pt) => ({
          ...pt,
          trainerId: pt.trainerId === 'staff-nahed' ? 'staff-tariq' : pt.trainerId,
        })),
        academyPrograms: normalizedAcademy,
        receipts: normalizedEntities.receipts.map((r) => ({ ...r, memberGender: 'men' as const })),
        dailyVisitors: normalizedEntities.dailyVisitors.map((v) => ({ ...v, gender: 'men' as const })),
        inventory: normalizedEntities.inventory,
        lockers: normalizedLockers,
        lockerPlans:
          Array.isArray(parsed.lockerPlans) && parsed.lockerPlans.length > 0
            ? parsed.lockerPlans.some((plan: LockerPlan) => !plan.size)
              ? [
                  ...parsed.lockerPlans.map((plan: LockerPlan) => ({
                    ...plan, ...(defaults.lockerPlans.find((item) => item.id === plan.id) ?? { size: 'small' as const }), isActive: plan.isActive,
                  })),
                  ...defaults.lockerPlans.filter((plan) => plan.size === 'big' && !parsed.lockerPlans?.some((item: LockerPlan) => item.id === plan.id)),
                ]
              : parsed.lockerPlans
            : defaults.lockerPlans,
        lockerAssignments: Array.isArray(parsed.lockerAssignments)
          ? parsed.lockerAssignments.map((la) => ({
              ...la,
              gender: 'men' as const,
              zone: 'Men Section',
              lockerNumber: la.lockerNumber?.startsWith('W-')
                ? `V-${la.lockerNumber.slice(2)}`
                : la.lockerNumber,
            }))
          : defaults.lockerAssignments,
        paymentMethods:
          Array.isArray(parsed.paymentMethods) && parsed.paymentMethods.length > 0
            ? parsed.paymentMethods
            : defaults.paymentMethods,
        activityLogs: Array.isArray(parsed.activityLogs)
          ? parsed.activityLogs
          : defaults.activityLogs,
        complimentaryKeysUsed:
          parsed.complimentaryKeysUsed && typeof parsed.complimentaryKeysUsed === 'object'
            ? parsed.complimentaryKeysUsed
            : {},
        notifications: normalizedNotifications,
        staff: normalizedStaff,
        staffAttendance: Array.isArray(parsed.staffAttendance)
          ? parsed.staffAttendance
          : defaults.staffAttendance,
        systemUsers: [...missingDefaultUsers, ...existingUsers],
        settings: migratedSettings,
        rolePermissions: mergeRolePermissions(defaults.rolePermissions, parsed.rolePermissions),
        zktecoDevices: (
          Array.isArray(parsed.zktecoDevices)
            ? parsed.zktecoDevices
            : defaults.zktecoDevices
        )
          .filter((d) => d.id !== 'zk-women-gate' && d.section !== 'women')
          .map((d) => ({ ...d, section: 'men' as const })),
        zktecoEvents: normalizedEntities.zktecoEvents.map((ev) => ({
          ...ev,
          memberGender: 'men' as const,
          deviceId: ev.deviceId === 'zk-women-gate' ? 'zk-men-gate' : ev.deviceId,
          deviceNameEn:
            ev.deviceNameEn?.includes('Women Gate')
              ? 'Men Main Gate · SpeedFace-V5L'
              : ev.deviceNameEn,
          deviceNameAr:
            ev.deviceNameAr?.includes('بوابة السيدات')
              ? 'بوابة الرجال الرئيسية · SpeedFace-V5L'
              : ev.deviceNameAr,
        })),
        supportTickets: normalizedEntities.supportTickets,
        auth: isHttpRuntime()
          ? (loadStandaloneAuthSession() ?? {
              ...defaults.auth,
              ...(parsed.auth || {}),
              authenticated: false,
            })
          : { ...defaults.auth, ...(parsed.auth || {}) },
      };
      return merged;
    }
  } catch {
    // Ignore corrupt localStorage and fall back to defaults
  }

  if (isHttpRuntime()) {
    const standaloneAuth = loadStandaloneAuthSession();
    if (standaloneAuth) {
      return { ...defaults, auth: standaloneAuth };
    }
  }

  return defaults;
}

function persistState(slice: PersistedSlice, stripHashes: boolean) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(sanitizeSliceForPersistence(slice, stripHashes))
    );
  } catch {
    // Ignore quota errors in private browsing
  }
}

function extractSnapshot(s: GymSettings): GymProfileSnapshot {
  return {
    gymNameEn: s.gymNameEn,
    gymNameAr: s.gymNameAr,
    taglineEn: s.taglineEn,
    taglineAr: s.taglineAr,
    logoUrl: s.logoUrl,
    logoBackdrop: s.logoBackdrop,
    addressEn: s.addressEn,
    addressAr: s.addressAr,
    phone: s.phone,
    email: s.email,
    website: s.website,
    instagram: s.instagram,
    operatingHoursEn: s.operatingHoursEn,
    operatingHoursAr: s.operatingHoursAr,
    crNumber: s.crNumber,
    termsEn: s.termsEn,
    termsAr: s.termsAr,
    signatureName: s.signatureName,
    stampLabel: s.stampLabel,
    showStamp: s.showStamp,
    receiptFooterEn: s.receiptFooterEn,
    receiptFooterAr: s.receiptFooterAr,
  };
}

function makeNotification(params: {
  category: NotificationCategory;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  targetSection: NavSection;
}): AppNotification {
  const now = new Date();
  const timeStr = `${getKuwaitTodayIso()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return {
    id: `not-${crypto.randomUUID()}`,
    createdAt: timeStr,
    ...params,
  };
}

export type RoleCapabilityKey =
  | 'canViewRevenue'
  | 'canViewUnmaskedCivilId'
  | 'canViewFinancialNotifications'
  | 'canViewStockAlerts';

export interface PendingBillingIntent {
  mode: 'renew' | 'upgrade';
  memberId: string;
  planId?: string;
}

export type MemberServiceIntent = { section: 'personal_training' | 'lockers'; memberId: string };

interface RagnosStore extends PersistedSlice {
  isSimulatingLoad: boolean;
  oracleMode: 'checking' | 'oracle-live' | 'local-store-fallback';
  backendMode: 'checking' | 'online' | 'standalone';
  pendingBillingIntent: PendingBillingIntent | null;
  pendingMemberService: MemberServiceIntent | null;
  attendanceFeedStatus: 'live' | 'delayed' | 'offline';
  attendanceLastSyncAt: string;
  hydrateFromOracle: (options?: { fromLogin?: boolean }) => Promise<void>;
  refreshFromOracle: () => Promise<void>;
  validateServerSession: () => Promise<void>;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setActiveSection: (section: NavSection) => void;
  startMemberBillingFlow: (intent: PendingBillingIntent) => void;
  clearPendingBillingIntent: () => void;
  startMemberService: (intent: MemberServiceIntent) => void;
  clearPendingMemberService: () => void;
  login: (params: { username: string; password: string; rememberMe?: boolean }) => Promise<{
    ok: boolean;
    error?: string;
  }>;
  logout: () => void;

  // Module 4 — Attendance Overview (read-only refresh & idempotent ingest)
  refreshAttendanceOverview: () => Promise<{ ok: boolean; status: 'live' | 'delayed' | 'offline' }>;
  ingestGateEventIdempotent: (record: AttendanceRecord) => { inserted: boolean };

  // Module 5 — Locker Plans & Atomic Receipt-Linked Assignment
  saveLockerPlan: (plan: Omit<LockerPlan, 'id'> & { id?: string }) => LockerPlan;
  deleteLockerPlan: (id: string) => void;
  assignLockerWithPlanReceipt: (params: {
    lockerId: string;
    memberId: string;
    lockerPlanId: string;
    startDate: string;
    endDate: string;
    discountKwd?: number;
    paymentMethodId?: string;
    paymentMethod?: PaymentMethod;
    paymentMethodLabelEn?: string;
    paymentMethodLabelAr?: string;
    paymentBreakdown?: PaymentBreakdown;
    knetCardBrand?: Receipt['knetCardBrand'];
    format?: ReceiptFormat;
    idempotencyKey?: string;
    isRenewal?: boolean;
    remarks?: string;
  }) => Promise<{ ok: boolean; error?: string; receipt?: Receipt; assignment?: LockerAssignmentRecord }>;

  // Module 7 — Payment Methods & Admin-Only Complimentary Days
  savePaymentMethod: (
    method: Omit<PaymentMethodConfig, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ) => Promise<{ ok: boolean; error?: string; method?: PaymentMethodConfig }>;
  togglePaymentMethodEnabled: (id: string) => Promise<{ ok: boolean; error?: string }>;
  removeOrArchivePaymentMethod: (
    id: string
  ) => Promise<{ ok: boolean; archived?: boolean; error?: string }>;
  grantComplimentaryDays: (params: {
    memberId: string;
    extraDays: number;
    reason: string;
    idempotencyKey: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    message?: string;
    oldEndDate?: string;
    newEndDate?: string;
    idempotentReplay?: boolean;
  }>;

  // Module 9 — Staff Activity Logs (Admin & Owner only)
  recordStaffActivity: (entry: {
    module: string;
    action: string;
    targetType?: string;
    targetId?: string;
    targetLabel?: string;
    result?: 'success' | 'denied' | 'failed';
    details: string;
    beforeSummary?: string;
    afterSummary?: string;
  }) => void;
  loadActivityLogs: (filter?: ActivityLogFilter) => Promise<void>;

  // Module 10 — Member Profile -> Update / Sync Gate Access
  syncMemberGateAccess: (memberId: string) => Promise<{
    ok: boolean;
    status: GateSyncStatus;
    deviceDeliveryStatus: GateDeviceDeliveryStatus;
    message: string;
  }>;

  // Members
  addMember: (
    data: Omit<Member, 'id' | 'memberCode' | 'createdAt' | 'freezeDaysUsed' | 'status'>
  ) => Promise<Member | null>;
  updateMember: (id: string, profile: MemberProfileDetails) => Promise<boolean>;
  cancelMember: (id: string) => void;
  deleteMember: (id: string) => void;
  changeMembershipState: (id: string, action: 'freeze' | 'unfreeze') => Promise<{ ok: boolean; message: string }>;
  renewMember: (id: string, planId?: string) => void;
  upgradeMemberPlan: (id: string, newPlanId: string) => void;
  upgradeMemberWithReceipt: (params: {
    memberId: string;
    newPlanId: string;
    proposedStartDate?: string;
    discountKwd?: number;
    discountReason?: string;
    paymentMethod: PaymentMethod;
    paymentMethodId?: string;
    paymentMethodLabelEn?: string;
    paymentMethodLabelAr?: string;
    paymentBreakdown?: PaymentBreakdown;
    knetCardBrand?: Receipt['knetCardBrand'];
    format: ReceiptFormat;
    idempotencyKey: string;
    note?: string;
    remarks?: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    message?: string;
    member?: Member;
    receipt?: Receipt;
    historyEntry?: MembershipHistoryEntry;
  }>;
  transferMember: (id: string, recipientId: string, correctsId?: string) => Promise<{ ok: boolean; message: string }>;
  importMembers: (
    imported: Member[],
    mode: 'skip_duplicates' | 'upsert'
  ) => Promise<{ added: number; updated: number; skipped: number }>;

  // Plans
  addPlan: (data: Omit<MembershipPlan, 'id'>) => void;
  updatePlan: (id: string, patch: Partial<MembershipPlan>) => void;
  togglePlanActive: (id: string) => void;
  deletePlan: (id: string) => void;

  // Billing & Receipts
  createReceipt: (params: {
    memberId?: string;
    visitorId?: string;
    membershipPlanId?: string;
    membershipStartDate?: string;
    membershipEndDate?: string;
    items: ReceiptLineItem[];
    discountKwd?: number;
    discountReason?: string;
    purpose?: ReceiptPurpose;
    linkedEntityId?: string;
    idempotencyKey?: string;
    lockerDepositKwd: number;
    paymentMethod?: PaymentMethod;
    paymentMethodId?: string;
    paymentMethodLabelEn?: string;
    paymentMethodLabelAr?: string;
    knetCardBrand?: Receipt['knetCardBrand'];
    paymentBreakdown?: PaymentBreakdown;
    format: ReceiptFormat;
    remarks?: string;
  }) => Receipt | null;
  submitReceipt: (params: {
    memberId?: string;
    visitorId?: string;
    membershipPlanId?: string;
    membershipStartDate?: string;
    membershipEndDate?: string;
    items: ReceiptLineItem[];
    discountKwd?: number;
    discountReason?: string;
    purpose?: ReceiptPurpose;
    linkedEntityId?: string;
    idempotencyKey?: string;
    lockerDepositKwd: number;
    paymentMethod?: PaymentMethod;
    paymentMethodId?: string;
    paymentMethodLabelEn?: string;
    paymentMethodLabelAr?: string;
    knetCardBrand?: Receipt['knetCardBrand'];
    paymentBreakdown?: PaymentBreakdown;
    format: ReceiptFormat;
    remarks?: string;
  }) => Promise<{ ok: boolean; error?: string; message?: string; receipt?: Receipt }>;
  updateReceipt: (
    receiptId: string,
    params: {
      memberId?: string;
      visitorId?: string;
      membershipStartDate?: string;
      membershipEndDate?: string;
      items?: ReceiptLineItem[];
      discountKwd?: number;
      discountReason?: string;
      purpose?: ReceiptPurpose;
      linkedEntityId?: string;
      lockerDepositKwd?: number;
      paymentMethod?: PaymentMethod;
      paymentMethodId?: string;
      paymentMethodLabelEn?: string;
      paymentMethodLabelAr?: string;
      paymentBreakdown?: PaymentBreakdown;
      format: ReceiptFormat;
      remarks?: string;
    }
  ) => Receipt | null;
  duplicateReceipt: (receiptId: string) => Promise<Receipt | null>;
  cancelReceipt: (receiptId: string) => Promise<boolean>;
  deleteReceipt: (receiptId: string) => void;

  // Attendance
  checkInMember: (
    memberId: string,
    checkInPhotoUrl?: string
  ) => {
    ok: boolean;
    reasonCode: 'OK' | 'DUPLICATE_TODAY' | 'EXPIRED' | 'FROZEN' | 'CANCELLED' | 'NOT_FOUND';
    message: string;
  };
  checkOutAttendance: (attendanceId: string) => void;
  updateAttendance: (
    attendanceId: string,
    patch: Partial<Pick<AttendanceRecord, 'date' | 'checkInTime' | 'checkOutTime' | 'status'>>
  ) => void;
  cancelAttendance: (attendanceId: string) => void;
  deleteAttendance: (attendanceId: string) => void;

  // Personal Training
  checkoutMemberPt: (input: MemberPtCheckout, plan: import('../lib/operationsDesk').DeskPlan) => Promise<{
    receipt?: Receipt; error?: string;
  }>;
  assignPtPackage: (
    data: Omit<PersonalTrainingAssignment, 'id' | 'completedSessions' | 'status'> & {
      format?: ReceiptFormat;
      knetCardBrand?: Receipt['knetCardBrand'];
      paymentMethodId?: string;
      paymentMethodLabelEn?: string;
      paymentMethodLabelAr?: string;
      remarks?: string;
      idempotencyKey?: string;
    }
  ) => { assignment: PersonalTrainingAssignment; receipt: Receipt } | null;
  updatePtPackage: (id: string, patch: Partial<PersonalTrainingAssignment>) => void;
  cancelPtPackage: (id: string) => void;
  deletePtPackage: (id: string) => void;
  logPtSession: (params: { assignmentId: string; notes: string }) => void;
  updatePtSessionLog: (logId: string, patch: { notes?: string; date?: string; time?: string }) => void;
  deletePtSessionLog: (logId: string) => void;

  // Lockers
  setLockerSize: (id: string, size: NonNullable<LockerUnit['size']>) => Promise<{ ok: boolean; error?: string }>;
  addLocker: (data: {
    lockerNumber: string;
    size?: LockerUnit['size'];
    gender: GenderSection;
    zone?: string;
    monthlyFeeKwd: number;
    depositKwd: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  addLockersBulk: (input: Omit<BulkLockerInput, 'existingNumbers'>) => Promise<{
    addedCount: number;
    skippedExisting: string[];
    error?: string;
  }>;
  releaseLocker: (booking: LockerUnit) => Promise<{ ok: boolean; error?: string }>;
  toggleLockerMaintenance: (lockerId: string) => Promise<{ ok: boolean; error?: string }>;
  deleteLockers: (ids: string[]) => Promise<{ ok: boolean; removed: string[]; error?: string }>;

  // Academy
  addAcademyProgram: (
    data: Omit<AcademyProgram, 'id' | 'enrolledMemberIds' | 'isActive'> & {
      initialMemberId?: string;
      issueReceipt?: boolean;
      format?: ReceiptFormat;
      remarks?: string;
    }
  ) => { program: AcademyProgram; receipt?: Receipt } | null;
  updateAcademyProgram: (id: string, patch: Partial<AcademyProgram>) => void;
  toggleAcademyProgramActive: (id: string) => void;
  deleteAcademyProgram: (id: string) => void;
  toggleMemberAcademyEnrollment: (programId: string, memberId: string) => void;
  issueAcademyReceipt: (
    programId: string,
    memberId: string,
    options?: {
      paymentMethod?: PaymentMethod;
      paymentMethodId?: string;
      paymentMethodLabelEn?: string;
      paymentMethodLabelAr?: string;
      paymentBreakdown?: PaymentBreakdown;
      format?: ReceiptFormat;
      remarks?: string;
    }
  ) => Receipt | null;

  // Daily Visitors
  registerDailyVisitor: (data: {
    fullNameEn: string;
    fullNameAr: string;
    phone: string;
    civilId: string;
    gender: GenderSection;
    passType?: VisitorPassType;
    passPlan: DailyVisitorPlan;
    totalVisits?: number;
    passFeeKwd?: number;
    paymentMethod?: PaymentMethod;
    paymentMethodId?: string;
    paymentMethodLabelEn?: string;
    paymentMethodLabelAr?: string;
    paymentBreakdown?: PaymentBreakdown;
    format?: ReceiptFormat;
    purposeEn: string;
    purposeAr: string;
    remarks?: string;
  }) => DailyVisitor;
  updateDailyVisitor: (id: string, patch: Partial<DailyVisitor>) => void;
  checkOutVisitor: (visitorId: string) => void;
  cancelDailyVisitor: (visitorId: string) => void;
  deleteDailyVisitor: (visitorId: string) => void;
  convertVisitorToMember: (
    visitorId: string,
    planId: string,
    options?: {
      discountKwd?: number;
      paymentMethod?: PaymentMethod;
      paymentMethodId?: string;
      paymentMethodLabelEn?: string;
      paymentMethodLabelAr?: string;
      paymentBreakdown?: PaymentBreakdown;
      issueReceipt?: boolean;
      format?: ReceiptFormat;
      remarks?: string;
      fullNameEn?: string;
      fullNameAr?: string;
      phone?: string;
      civilId?: string;
      dob?: string;
      occupation?: string;
      address?: string;
      nationality?: string;
      emergencyContact?: string;
      assignedTrainerId?: string;
      photoUrl?: string;
      civilIdPhotoUrl?: string;
      referralSource?: ReferralSource;
      referralDetails?: string;
    }
  ) => Promise<{ member: Member; receipt?: Receipt; alreadyConverted?: boolean } | null>;

  // Staff & Staff Attendance / Breaks
  addStaff: (data: Omit<StaffMember, 'id' | 'staffCode'> & { staffCode?: string }) => void;
  updateStaff: (id: string, patch: Partial<StaffMember>) => void;
  cancelStaff: (id: string) => void;
  removeStaff: (id: string) => void;
  staffClockIn: (staffId: string) => Promise<{ ok: boolean; message: string }>;
  staffClockOut: (recordId: string) => void;
  updateStaffAttendance: (recordId: string, patch: Partial<StaffAttendanceRecord>) => void;
  cancelStaffAttendance: (recordId: string) => void;
  deleteStaffAttendance: (recordId: string) => void;
  startStaffBreak: (recordId: string, breakType: 'prayer' | 'meal') => void;
  endStaffBreak: (recordId: string, breakType: 'prayer' | 'meal') => void;

  // Inventory (Module 8: prices optional, default 0)
  addInventoryItem: (
    data: Omit<InventoryItem, 'id' | 'purchasePriceKwd' | 'sellingPriceKwd'> & {
      purchasePriceKwd?: number;
      sellingPriceKwd?: number;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  updateInventoryItem: (id: string, patch: Partial<InventoryItem>) => Promise<{ ok: boolean; error?: string }>;
  toggleInventoryItemActive: (id: string) => void;
  deleteInventoryItem: (id: string) => void;
  adjustInventoryStock: (itemId: string, delta: number, reason: string) => void;
  cancelInventoryAdjustment: (adjustmentId: string) => void;
  deleteInventoryAdjustment: (adjustmentId: string) => void;

  // Settings, Users, Tick-Based Role Permissions & Notifications
  updateSettings: (patch: Partial<GymSettings>) => void;
  addSystemUser: (data: {
    username: string;
    fullNameEn: string;
    fullNameAr: string;
    phone?: string;
    password: string;
    role: UserRole;
    active?: boolean;
  }) => Promise<{ ok: boolean; error?: string; user?: SystemUser }>;
  updateSystemUserPassword: (
    userId: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  changeOwnPassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  updateSystemUserRole: (userId: string, role: UserRole) => void;
  removeSystemUser: (userId: string) => void;
  toggleSystemUserActive: (userId: string) => void;
  toggleRoleSectionPermission: (role: UserRole, section: NavSection) => void;
  toggleRoleCapabilityPermission: (role: UserRole, capability: RoleCapabilityKey) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: (ids: string[]) => void;
  resetDemoData: () => void;

  // ZKTeco Gate & Facial Recognition
  processZktecoGateScan: (params: {
    deviceId: string;
    memberId?: string;
    pinOrCode?: string;
    confidencePercent?: number;
    snapshotUrl?: string;
    responseTimeMs?: number;
    scanDirection?: ZktecoGateDirection;
  }) => ZktecoGateEvent | null;
  addZktecoDevice: (
    data: Omit<ZktecoDevice, 'id' | 'lastHeartbeat' | 'lastSyncAt' | 'enrolledCount'>
  ) => ZktecoDevice;
  updateZktecoDevice: (deviceId: string, patch: Partial<ZktecoDevice>) => void;
  toggleZktecoDeviceStatus: (deviceId: string) => void;
  syncZktecoDeviceTemplates: (deviceId: string) => void;
  deleteZktecoDevice: (deviceId: string) => void;
  clearZktecoEvents: () => void;
  toggleMemberFaceEnrollment: (memberId: string) => void;

  // Support Tickets
  createSupportTicket: (data: {
    category: SupportTicketCategory;
    priority: SupportTicketPriority;
    subject: string;
    description: string;
    affectedModule?: string;
    deviceSerial?: string;
    contactName: string;
    contactPhone: string;
    attachmentUrl?: string;
  }) => SupportTicket;
  replySupportTicket: (
    ticketId: string,
    message: string,
    authorRole?: 'club_staff' | 'ragnos_support'
  ) => void;
  updateSupportTicketStatus: (ticketId: string, status: SupportTicketStatus) => void;
  deleteSupportTicket: (ticketId: string) => void;
}

function saveFromState(state: RagnosStore) {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ language: state.language, theme: state.theme }));
    } catch {
      // Preferences are optional when local storage is unavailable.
    }
  }
  if (!allowStandaloneDemo || state.oracleMode === 'oracle-live') return;
  const stripHashes = isHttpRuntime() && state.backendMode !== 'standalone';
  persistState(
    {
      language: state.language,
      theme: state.theme,
      auth: state.auth,
      activeSection: state.activeSection,
      settings: state.settings,
      members: state.members,
      plans: state.plans,
      receipts: state.receipts,
      attendance: state.attendance,
      staff: state.staff,
      staffAttendance: state.staffAttendance,
      inventory: state.inventory,
      inventoryAdjustments: state.inventoryAdjustments,
      systemUsers: state.systemUsers,
      personalTraining: state.personalTraining,
      ptLogs: state.ptLogs,
      lockers: state.lockers,
      lockerPlans: state.lockerPlans,
      lockerAssignments: state.lockerAssignments,
      academyPrograms: state.academyPrograms,
      dailyVisitors: state.dailyVisitors,
      paymentMethods: state.paymentMethods,
      activityLogs: state.activityLogs,
      complimentaryKeysUsed: state.complimentaryKeysUsed,
      rolePermissions: state.rolePermissions,
      notifications: state.notifications,
      readNotificationIds: state.readNotificationIds,
      zktecoDevices: state.zktecoDevices,
      zktecoEvents: state.zktecoEvents,
      supportTickets: state.supportTickets,
    },
    stripHashes
  );
}

export const useRagnosStore = create<RagnosStore>((set, get) => ({
  ...loadInitialState(),
  isSimulatingLoad: false,
  oracleMode: standaloneDemoBuild ? 'local-store-fallback' : 'checking',
  backendMode: !standaloneDemoBuild && isHttpRuntime() ? 'checking' : 'standalone',
  pendingBillingIntent: null,
  pendingMemberService: null,
  attendanceFeedStatus: 'live',
  attendanceLastSyncAt: getKuwaitDateTime().timeHm,

  hydrateFromOracle: async (options) => {
    if (standaloneDemoBuild) return;
    const generation = authGeneration;
    const health = await checkOracleHealth();
    if (generation !== authGeneration) return;
    const backendFromHealth = Boolean(health);
    const detectedMode: 'oracle-live' | 'local-store-fallback' =
      health?.mode === 'oracle-live' || (!allowStandaloneDemo && get().auth.authenticated)
        ? 'oracle-live' : 'local-store-fallback';

    if (isHttpRuntime()) {
      if (options?.fromLogin) {
        const currentRole = get().auth.role;
        const nextBackendMode = backendFromHealth ? 'online' : get().backendMode;
        set({ oracleMode: detectedMode, backendMode: nextBackendMode });
        if (
          nextBackendMode === 'online' &&
          (currentRole === 'admin' || currentRole === 'master_key')
        ) {
          const usersRes = await authApi.listUsers();
          if (generation !== authGeneration) return;
          if (usersRes.data?.ok && Array.isArray(usersRes.data.data)) {
            set({ systemUsers: usersRes.data.data });
          }
        }
      } else {
        const meRes = await authApi.me();
        if (generation !== authGeneration) return;
        if (allowStandaloneDemo && get().oracleMode !== 'oracle-live' && !backendFromHealth && !meRes.backendResponded) {
          const standaloneAuth = loadStandaloneAuthSession();
          set((s) => ({
            backendMode: 'standalone',
            oracleMode: 'local-store-fallback',
            systemUsers: restoreSeedUserHashes(s.systemUsers),
            auth: standaloneAuth ?? { ...s.auth, authenticated: false },
          }));
          saveFromState(get());
          return;
        }

        clearStandaloneAuthSession();
        if (!meRes.data?.ok || !meRes.data.user || (!allowStandaloneDemo && meRes.data.oracleMode !== 'oracle-live')) {
          if (meRes.status === 401 || meRes.data?.error === 'UNAUTHENTICATED') {
            set((s) => ({
              backendMode: 'online',
              oracleMode: detectedMode,
              ...(s.oracleMode === 'oracle-live' || !allowStandaloneDemo
                ? { ...getManagedState(), language: s.language, theme: s.theme, pendingBillingIntent: null, pendingMemberService: null }
                : { auth: { ...s.auth, authenticated: false } }),
            }));
          } else {
            set({ backendMode: 'online', oracleMode: detectedMode });
          }
          return;
        }

        const serverUser = meRes.data.user;
        const serverPerms = meRes.data.permissions;
        set((s) => ({
          backendMode: 'online',
          oracleMode: meRes.data?.oracleMode ?? detectedMode,
          auth: {
            authenticated: true,
            userId: serverUser.id,
            username: serverUser.username,
            displayNameEn: serverUser.fullNameEn,
            displayNameAr: serverUser.fullNameAr,
            role: serverUser.role,
          },
          rolePermissions: serverPerms
            ? 'sections' in serverPerms
              ? mergeRolePermissions(s.rolePermissions, {
                  [serverUser.role]: serverPerms,
                })
              : mergeRolePermissions(s.rolePermissions, serverPerms)
            : s.rolePermissions,
        }));

        if (serverUser.role === 'admin' || serverUser.role === 'master_key') {
          const usersRes = await authApi.listUsers();
          if (generation !== authGeneration) return;
          if (usersRes.data?.ok && Array.isArray(usersRes.data.data)) {
            set({ systemUsers: usersRes.data.data });
          }
        }
      }
    } else if (detectedMode !== 'oracle-live') {
      set({ backendMode: 'standalone', oracleMode: detectedMode });
      return;
    }

    if (detectedMode !== 'oracle-live') {
      saveFromState(get());
      return;
    }

    if (!get().auth.authenticated) return;
    const current = get();
    const [data, paymentMethods, lockerPlans] = await Promise.all([
      fetchOracleBootstrap(),
      oracleSync.fetchPaymentMethods(),
      canRoleAccessSection(current.auth.role, 'lockers', current.rolePermissions)
        ? oracleSync.fetchLockerPlans()
        : Promise.resolve(null),
    ]);
    if (!data || generation !== authGeneration) return;
    set((s) => {
      const normalized = normalizeEntitiesNumeric({
        members: data.members ?? [],
        attendance: data.attendance ?? [],
        receipts: data.receipts ?? [],
        dailyVisitors: data.dailyVisitors ?? [],
        inventory: data.inventory ?? [],
        supportTickets: data.supportTickets ?? [],
        zktecoEvents: data.zktecoEvents ?? [],
      });
      return {
        oracleMode: 'oracle-live',
        settings: data.settings ? { ...s.settings, ...data.settings } : s.settings,
        rolePermissions: data.rolePermissions
          ? mergeRolePermissions(initialRolePermissions, data.rolePermissions)
          : s.rolePermissions,
        systemUsers:
          data.systemUsers ?? [],
        plans: data.plans ?? [],
        members: normalized.members,
        attendance: normalized.attendance,
        zktecoDevices:
          data.zktecoDevices ?? [],
        zktecoEvents: normalized.zktecoEvents,
        staff: data.staff ?? [],
        staffAttendance: data.staffAttendance ?? [],
        inventory: normalized.inventory,
        inventoryAdjustments: data.inventoryAdjustments ?? [],
        receipts: normalized.receipts,
        personalTraining: data.personalTraining ?? [],
        ptLogs: data.ptLogs ?? [],
        lockers: data.lockers ?? [],
        lockerAssignments: data.lockerAssignments ?? [],
        lockerPlans: lockerPlans?.ok ? lockerPlans.data ?? [] : [],
        paymentMethods: paymentMethods.ok ? paymentMethods.data ?? [] : [],
        academyPrograms: data.academyPrograms ?? [],
        dailyVisitors: normalized.dailyVisitors,
        supportTickets: normalized.supportTickets,
        notifications:
          data.notifications ?? [],
      };
    });
    saveFromState(get());
  },

  refreshFromOracle: async () => {
    if (get().oracleMode !== 'oracle-live' || !get().auth.authenticated) return;
    const generation = authGeneration;
    const data = await fetchOracleBootstrap();
    if (!data || generation !== authGeneration) return;
    set({
      attendance: data.attendance ?? [],
      zktecoDevices: data.zktecoDevices ?? [],
      zktecoEvents: data.zktecoEvents ?? [],
    });
    saveFromState(get());
  },

  validateServerSession: async () => {
    const state = get();
    if (!state.auth.authenticated || state.backendMode !== 'online') return;
    const generation = authGeneration;
    const me = await authApi.me();
    if (generation !== authGeneration) return;

    if (me.status === 401 || (me.data?.user && me.data.user.id !== state.auth.userId)) {
      authGeneration += 1;
      clearStandaloneAuthSession();
      set((current) => ({
        ...getManagedState(),
        language: current.language,
        theme: current.theme,
        oracleMode: 'checking',
        pendingBillingIntent: null,
      }));
      return;
    }

    const permissions = me.data?.permissions;
    const user = me.data?.user;
    if (!user || !permissions) return;
    const rolePermissions = 'sections' in permissions
      ? permissions
      : permissions[user.role];
    const nextConfig = mergeRolePermissions(initialRolePermissions, { [user.role]: rolePermissions })[user.role];
    if (user.role !== state.auth.role ||
        JSON.stringify(nextConfig) !== JSON.stringify(state.rolePermissions[user.role])) {
      await get().hydrateFromOracle();
    }
  },

  setLanguage: (language) => {
    set({ language });
    saveFromState(get());
  },

  toggleLanguage: () => {
    const next = get().language === 'en' ? 'ar' : 'en';
    set({ language: next });
    saveFromState(get());
  },

  setTheme: (theme) => {
    set({ theme });
    saveFromState(get());
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    set({ theme: next });
    saveFromState(get());
  },

  setActiveSection: (section) => {
    set({ activeSection: section, pendingMemberService: null });
    saveFromState(get());
  },

  startMemberBillingFlow: (intent) => {
    set({
      pendingBillingIntent: intent,
      pendingMemberService: null,
      activeSection: 'billing',
    });
    saveFromState(get());
  },

  clearPendingBillingIntent: () => {
    set({ pendingBillingIntent: null });
  },

  startMemberService: (intent) => {
    set({ activeSection: intent.section, pendingMemberService: intent, pendingBillingIntent: null });
    saveFromState(get());
  },

  clearPendingMemberService: () => set({ pendingMemberService: null }),

  login: async ({ username, password, rememberMe = true }) => {
    const generation = ++authGeneration;
    const cleanUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!cleanUser || typeof password !== 'string' || password.length === 0) {
      return { ok: false, error: 'INVALID_CREDENTIALS' };
    }

    if (isHttpRuntime() && get().backendMode !== 'standalone') {
      const res = await authApi.login(cleanUser, password, rememberMe);
      if (generation !== authGeneration) return { ok: false, error: 'AUTH_UNAVAILABLE' };
      if (res.backendResponded) {
        clearStandaloneAuthSession();
        if (res.data?.ok && !allowStandaloneDemo && res.data.oracleMode !== 'oracle-live') {
          return { ok: false, error: 'AUTH_UNAVAILABLE' };
        }
        if (!res.data?.ok || !res.data.user) {
          set({ backendMode: 'online' });
          return {
            ok: false,
            error:
              res.data?.error ||
              (res.status === 429 ? 'RATE_LIMITED' : 'INVALID_CREDENTIALS'),
          };
        }
        const user = res.data.user;
        const serverPerms = res.data.permissions;
        set((s) => ({
          ...(res.data?.oracleMode === 'oracle-live' ? { ...getManagedState(), language: s.language, theme: s.theme } : {}),
          backendMode: 'online',
          auth: {
            authenticated: true,
            userId: user.id,
            username: user.username,
            displayNameEn: user.fullNameEn,
            displayNameAr: user.fullNameAr,
            role: user.role,
          },
          oracleMode: res.data?.oracleMode ?? s.oracleMode,
          activeSection: 'dashboard',
          rolePermissions: serverPerms
            ? 'sections' in serverPerms
              ? mergeRolePermissions(s.rolePermissions, {
                  [user.role]: serverPerms,
                })
              : mergeRolePermissions(s.rolePermissions, serverPerms)
            : s.rolePermissions,
        }));
        saveFromState(get());
        void get().hydrateFromOracle({ fromLogin: true });
        return { ok: true };
      }

      if (!allowStandaloneDemo || get().oracleMode === 'oracle-live') return { ok: false, error: 'AUTH_UNAVAILABLE' };
      set((s) => ({
        backendMode: 'standalone',
        oracleMode: 'local-store-fallback',
        systemUsers: restoreSeedUserHashes(s.systemUsers),
      }));
    }

    if (!allowStandaloneDemo) return { ok: false, error: 'AUTH_UNAVAILABLE' };
    await ensureLegacyUsersMigrated();
    const restoredUsers = restoreSeedUserHashes(get().systemUsers);
    if (restoredUsers !== get().systemUsers) {
      set({ systemUsers: restoredUsers });
    }
    const state = get();

    const roleUsernameAliases: Record<string, string> = {
      owner: 'owner@ragnos.kw',
      master_key: 'owner@ragnos.kw',
      admin: 'admin@ragnos.kw',
      manager: 'manager@ragnos.kw',
      reception: 'reception@ragnos.kw',
      trainer: 'trainer@ragnos.kw',
    };
    const lookupUsername = roleUsernameAliases[cleanUser] ?? cleanUser;

    const matchedSystemUser = state.systemUsers.find(
      (u) => u.username.trim().toLowerCase() === lookupUsername
    );
    if (!matchedSystemUser || !matchedSystemUser.active) {
      return { ok: false, error: 'INVALID_CREDENTIALS' };
    }

    const passwordMatches = await verifyPassword(password, matchedSystemUser);
    if (!passwordMatches) {
      return { ok: false, error: 'INVALID_CREDENTIALS' };
    }

    const todayIso = getKuwaitTodayIso();
    const now = new Date();
    const stamp = `${todayIso} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const auth: AuthSession = {
      authenticated: true,
      userId: matchedSystemUser.id,
      username: matchedSystemUser.username,
      displayNameEn: matchedSystemUser.fullNameEn,
      displayNameAr: matchedSystemUser.fullNameAr,
      role: matchedSystemUser.role,
    };
    if (isHttpRuntime()) {
      saveStandaloneAuthSession(auth, rememberMe);
    }
    set((s) => ({
      auth,
      activeSection: 'dashboard',
      systemUsers: s.systemUsers.map((u) =>
        u.id === matchedSystemUser.id ? { ...u, lastLogin: stamp } : u
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      oracleSync.saveSystemUser({ ...matchedSystemUser, lastLogin: stamp });
    }
    saveFromState(get());
    return { ok: true };
  },

  logout: () => {
    authGeneration += 1;
    clearStandaloneAuthSession();
    if (isHttpRuntime() && get().backendMode !== 'standalone') {
      void authApi.logout();
    }
    if (get().oracleMode === 'oracle-live' || !allowStandaloneDemo) {
      set((s) => ({ ...getManagedState(), language: s.language, theme: s.theme, oracleMode: 'checking', pendingBillingIntent: null, pendingMemberService: null }));
      return;
    } else {
      set((s) => ({ auth: { ...s.auth, authenticated: false }, pendingMemberService: null }));
    }
    saveFromState(get());
  },

  addMember: async (data) => {
    const state = get();
    const todayIso = getKuwaitTodayIso();
    const nextCode = getNextNumericCode(
      state.members.map((m) => m.memberCode),
      1001
    );
    const cleanCivil = data.civilId ? normalizeCivilIdInput(data.civilId) : '';
    if (cleanCivil && state.members.some((member) => normalizeCivilIdInput(member.civilId ?? '') === cleanCivil)) return null;
    const effectiveStartDate = data.startDate || todayIso;
    const plan = state.plans.find((p) => p.id === data.planId);
    const planLabels = plan
      ? formatPlanDurationLabels(plan)
      : { en: `${effectiveStartDate} → ${data.endDate}`, ar: `${effectiveStartDate} → ${data.endDate}` };
    const memberId = `mem-${crypto.randomUUID()}`;
    const initialHistoryEntry: MembershipHistoryEntry = {
      id: `hist-init-${crypto.randomUUID()}`,
      memberId,
      action: 'initial_purchase',
      newPlanId: data.planId,
      newPlanNameEn: plan?.nameEn ?? data.planId,
      newPlanNameAr: plan?.nameAr ?? data.planId,
      newStartDate: effectiveStartDate,
      newEndDate: data.endDate,
      durationLabelEn: planLabels.en,
      durationLabelAr: planLabels.ar,
      bonusDaysIncluded: plan?.bonusDays ?? 0,
      grossKwd: plan?.priceKwd ?? 0,
      discountKwd: 0,
      netKwd: plan?.priceKwd ?? 0,
      performedByName: state.auth.displayNameEn,
      performedByRole: state.auth.role,
      timestamp: new Date().toISOString(),
    };
    const newMember: Member = {
      ...data,
      startDate: effectiveStartDate,
      civilId: cleanCivil,
      phone: normalizeKuwaitPhone(data.phone),
      emergencyContact: data.emergencyContact ? normalizeKuwaitPhone(data.emergencyContact) : '',
      id: memberId,
      memberCode: nextCode,
      zktecoPin: nextCode,
      faceEnrolled: true,
      faceEnrolledAt: todayIso,
      referralSource: data.referralSource || 'walk_in',
      referralDetails: data.referralDetails?.trim() || undefined,
      status: !plan || data.endDate < todayIso ? 'expired' : 'active',
      freezeDaysUsed: 0,
      createdAt: todayIso,
      gateSyncPending: true,
      planHistory: plan ? [initialHistoryEntry] : [],
    };
    const notif = makeNotification({
      category: 'membership',
      titleEn: 'New Member Admitted',
      titleAr: 'تسجيل عضو جديد',
      bodyEn: `${newMember.fullNameEn} (${newMember.memberCode}) registered.`,
      bodyAr: `تم تسجيل العضو ${newMember.fullNameAr} (${newMember.memberCode}).`,
      targetSection: 'members',
    });
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.saveMember(newMember);
      if (generation !== authGeneration) return null;
      if (!result.ok) throw new Error(result.message ?? 'Member could not be saved.');
    } else if (!allowStandaloneDemo) {
      return null;
    }
    set((current) => ({
      members: [newMember, ...current.members],
      notifications: [notif, ...current.notifications].slice(0, 20),
    }));
    saveFromState(get());
    return newMember;
  },

  importMembers: async (imported, mode) => {
    const state = get();
    const nextMembers = [...state.members];
    const usedCodes = nextMembers.map((m) => m.memberCode);
    const codeSet = new Set(usedCodes);
    const changedMembers: Member[] = [];
    let added = 0;
    let updated = 0;
    let skipped = 0;

    const findMatchIndex = (candidate: Member): number => {
      const civilId = normalizeCivilIdInput(candidate.civilId ?? '');
      const validCivilId = civilId.length === 12;
      if (validCivilId) {
        const exact = nextMembers.findIndex((member) => normalizeCivilIdInput(member.civilId ?? '') === civilId);
        if (exact >= 0) return exact;
      }
      const canMatch = (member: Member) => {
        const existingCivilId = normalizeCivilIdInput(member.civilId ?? '');
        return !validCivilId || existingCivilId.length !== 12 || existingCivilId === civilId;
      };
      const byKey = nextMembers.findIndex((member) => canMatch(member) &&
        (member.id === candidate.id || member.memberCode === candidate.memberCode));
      if (byKey >= 0) return byKey;

      const phone = extractKuwaitLocalDigits(candidate.phone);
      if (phone.length !== 8) return -1;
      const matches = nextMembers.map((member, index) => ({ member, index }))
        .filter(({ member }) => canMatch(member) && extractKuwaitLocalDigits(member.phone) === phone);
      return matches.length === 1 ? matches[0].index : -1;
    };

    for (const item of imported) {
      const matchIdx = findMatchIndex(item);
      if (matchIdx >= 0) {
        if (mode === 'skip_duplicates') {
          skipped += 1;
          continue;
        }
        const existing = nextMembers[matchIdx];
        const merged: Member = {
          ...existing,
          ...item,
          id: existing.id,
          memberCode: existing.memberCode,
          civilId: item.civilId || existing.civilId,
          zktecoPin: existing.zktecoPin || existing.memberCode,
          photoUrl: item.photoUrl || existing.photoUrl,
          civilIdPhotoUrl: item.civilIdPhotoUrl || existing.civilIdPhotoUrl,
          assignedTrainerId: item.assignedTrainerId || existing.assignedTrainerId,
          createdAt: item.createdAt || existing.createdAt,
        };
        nextMembers[matchIdx] = merged;
        changedMembers.push(merged);
        updated += 1;
        continue;
      }

      const numericCandidate = /^\d+$/.test(item.memberCode.trim())
        ? item.memberCode.trim()
        : '';
      const resolvedCode =
        numericCandidate && !codeSet.has(numericCandidate)
          ? numericCandidate
          : getNextNumericCode(usedCodes, 1001);
      usedCodes.push(resolvedCode);
      codeSet.add(resolvedCode);

      const cleanId =
        item.id && !nextMembers.some((m) => m.id === item.id)
          ? item.id
          : `mem-imp-${resolvedCode}-${Date.now().toString(36)}`;

      const created: Member = {
        ...item,
        id: cleanId,
        memberCode: resolvedCode,
        zktecoPin: resolvedCode,
        faceEnrolled: item.faceEnrolled ?? true,
        faceEnrolledAt: item.faceEnrolledAt || getKuwaitTodayIso(),
        referralSource: item.referralSource || 'walk_in',
      };
      nextMembers.push(created);
      changedMembers.push(created);
      added += 1;
    }

    const finalMembers = [...nextMembers.slice(state.members.length), ...nextMembers.slice(0, state.members.length)];
    const notif =
      added + updated > 0
        ? makeNotification({
            category: 'membership',
            titleEn: 'Members Backup Imported',
            titleAr: 'تم استيراد بيانات الأعضاء',
            bodyEn: `Imported ${added} new member(s) and updated ${updated} record(s).`,
            bodyAr: `تم استيراد ${added} عضو جديد وتحديث ${updated} سجل.`,
            targetSection: 'members',
          })
        : null;

    if (state.oracleMode === 'oracle-live' && changedMembers.length > 0) {
      const generation = authGeneration;
      const result = await oracleSync.saveMembersBulk(
        [...new Map(changedMembers.map((member) => [member.id, member])).values()]
      );
      if (generation !== authGeneration || !result.ok) {
        throw new Error(result.message ?? 'Member import could not be saved.');
      }
    }
    set((current) => {
      const byId = new Map(changedMembers.map((member) => [member.id, member]));
      const newIds = finalMembers.filter((member) => byId.has(member.id) &&
        !current.members.some((existing) => existing.id === member.id));
      return {
        members: [...newIds, ...current.members.map((member) => byId.get(member.id) ?? member)],
        notifications: notif ? [notif, ...current.notifications].slice(0, 20) : current.notifications,
      };
    });
    saveFromState(get());
    return { added, updated, skipped };
  },

  updateMember: async (id, profile) => {
    const state = get();
    if (!state.members.some((member) => member.id === id)) return false;
    const civilId = profile.civilId === undefined ? undefined : normalizeCivilIdInput(profile.civilId);
    if (civilId && state.members.some((member) =>
      member.id !== id && normalizeCivilIdInput(member.civilId ?? '') === civilId)) return false;
    const details: MemberProfileDetails = {
      ...profile, civilId, phone: normalizeKuwaitPhone(profile.phone),
      emergencyContact: profile.emergencyContact ? normalizeKuwaitPhone(profile.emergencyContact) : '',
    };
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.saveMemberProfile(id, details);
      if (generation !== authGeneration || result.error === 'DUPLICATE_MEMBER_CIVIL_ID') return false;
      if (!result.ok) throw new Error(result.message ?? 'Member could not be saved.');
    } else if (!allowStandaloneDemo) {
      return false;
    }
    set((current) => ({
      members: current.members.map((member) =>
        member.id === id ? { ...member, ...details, civilId: civilId ?? member.civilId } : member),
    }));
    saveFromState(get());
    return true;
  },

  cancelMember: (id) => {
    const target = get().members.find((m) => m.id === id);
    set((s) => ({
      members: s.members.map((m) =>
        m.id === id
          ? {
              ...m,
              status: 'cancelled',
              frozenAt: undefined,
              gateSyncPending: true,
              gateSyncStatus: 'pending',
              gateSyncVersion: (m.gateSyncVersion ?? 0) + 1,
            }
          : m
      ),
      lockers: releaseMemberLockers(s.lockers, id),
    }));
    if (target) {
      get().recordStaffActivity({
        module: 'members',
        action: 'MEMBERSHIP_CANCELLED',
        targetType: 'member',
        targetId: target.id,
        targetLabel: `${target.fullNameEn} (#${target.memberCode})`,
        result: 'success',
        beforeSummary: `Status: ${target.status}`,
        afterSummary: 'Status: cancelled (gate sync queued)',
        details: `Cancelled membership for ${target.fullNameEn} (#${target.memberCode})`,
      });
    }
    if (get().oracleMode === 'oracle-live') {
      const updated = get().members.find((m) => m.id === id);
      if (updated) oracleSync.saveMember(updated);
      get().lockers.forEach((l) => {
        if (l.status === 'available' && !l.assignedMemberId) oracleSync.saveLocker(l);
      });
    }
    saveFromState(get());
  },

  deleteMember: (id) => {
    const target = get().members.find((m) => m.id === id);
    set((s) =>
      cascadeDeleteMemberState({
        memberId: id,
        members: s.members,
        lockers: s.lockers,
        academyPrograms: s.academyPrograms,
        personalTraining: s.personalTraining,
        ptLogs: s.ptLogs,
        attendance: s.attendance,
      })
    );
    if (target) {
      get().recordStaffActivity({
        module: 'members',
        action: 'MEMBER_DELETED',
        targetType: 'member',
        targetId: target.id,
        targetLabel: `${target.fullNameEn} (#${target.memberCode})`,
        result: 'success',
        details: `Deleted member profile ${target.fullNameEn} (#${target.memberCode})`,
      });
    }
    if (get().oracleMode === 'oracle-live') oracleSync.deleteMember(id);
    saveFromState(get());
  },

  changeMembershipState: async (id, action) => {
    const state = get();
    const member = state.members.find((entry) => entry.id === id);
    if (!member) return { ok: false, message: 'Member not found.' };
    let coverage;
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.changeMembershipState(id, action);
      if (generation !== authGeneration || !result.ok || !result.data) {
        return { ok: false, message: result.message ?? 'Membership could not be updated.' };
      }
      coverage = result.data;
    } else {
      if (!allowStandaloneDemo) return { ok: false, message: 'Membership service unavailable.' };
      const allowance = state.plans.find((plan) => plan.id === member.planId)?.freezeDaysAllowed ?? 0;
      const result = changeMembershipFreeze(member, action, getKuwaitTodayIso(), allowance);
      if (!result.ok) return result;
      coverage = result.coverage;
    }
    set((current) => ({
      members: current.members.map((entry) => entry.id === id ? {
        ...entry, ...coverage, frozenAt: coverage.frozenAt ?? undefined,
        gateSyncPending: true, gateSyncStatus: 'pending', gateSyncVersion: (entry.gateSyncVersion ?? 0) + 1,
      } : entry),
    }));
    get().recordStaffActivity({
      module: 'members', action: action === 'freeze' ? 'MEMBERSHIP_FROZEN' : 'MEMBERSHIP_UNFROZEN',
      targetType: 'member', targetId: id, targetLabel: member.fullNameEn,
      details: action === 'freeze' ? 'Membership paused' : `Membership resumed through ${coverage.endDate}`,
    });
    saveFromState(get());
    return { ok: true, message: action === 'freeze' ? 'Membership frozen.' : `Membership resumed through ${coverage.endDate}.` };
  },

  renewMember: (id, planId) => {
    const state = get();
    const member = state.members.find((m) => m.id === id);
    if (!member || member.status === 'frozen' || member.status === 'cancelled') return;
    const chosenPlan =
      state.plans.find((p) => p.id === (planId || member.planId)) || state.plans[0];
    if (!chosenPlan) return;
    const todayIso = getKuwaitTodayIso();
    const isActiveCoverage = member.status === 'active' && member.endDate >= todayIso;
    const periodStart = isActiveCoverage ? shiftIsoDate(member.endDate, 1) : todayIso;
    const period = calculatePlanPeriod(periodStart, chosenPlan);
    const profileStart = isActiveCoverage ? member.startDate : period.startDate;
    const profileEnd = period.endDate;
    const baseHistory = ensureMemberPlanHistory(member, state.plans, state.receipts);
    const oldPlan = state.plans.find((p) => p.id === member.planId);
    const histEntry: MembershipHistoryEntry = {
      id: `hist-ren-${crypto.randomUUID()}`,
      memberId: member.id,
      action: 'renewal',
      oldPlanId: member.planId,
      oldPlanNameEn: oldPlan?.nameEn ?? member.planId,
      oldPlanNameAr: oldPlan?.nameAr ?? member.planId,
      oldStartDate: member.startDate,
      oldEndDate: member.endDate,
      newPlanId: chosenPlan.id,
      newPlanNameEn: chosenPlan.nameEn,
      newPlanNameAr: chosenPlan.nameAr,
      newStartDate: period.startDate,
      newEndDate: period.endDate,
      durationLabelEn: period.durationLabelEn,
      durationLabelAr: period.durationLabelAr,
      bonusDaysIncluded: chosenPlan.bonusDays ?? 0,
      grossKwd: chosenPlan.priceKwd,
      discountKwd: 0,
      netKwd: chosenPlan.priceKwd,
      performedByName: state.auth.displayNameEn,
      performedByRole: state.auth.role,
      timestamp: new Date().toISOString(),
    };
    set((s) => ({
      members: s.members.map((m) =>
        m.id === id
          ? {
              ...m,
              planId: chosenPlan.id,
              startDate: profileStart,
              endDate: profileEnd,
              status: 'active',
              frozenAt: undefined,
              gateSyncPending: true,
              planHistory: [...baseHistory, histEntry],
            }
          : m
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().members.find((m) => m.id === id);
      if (updated) oracleSync.saveMember(updated);
    }
    saveFromState(get());
  },

  upgradeMemberPlan: (id, newPlanId) => {
    const state = get();
    const member = state.members.find((m) => m.id === id);
    const plan = state.plans.find((p) => p.id === newPlanId);
    if (!member || !plan) return;
    const preview = previewMembershipUpgrade({
      member,
      currentPlan: state.plans.find((p) => p.id === member.planId),
      newPlan: plan,
      todayIso: getKuwaitTodayIso(),
      taxRatePercent: state.settings.taxRatePercent,
      maxDiscountPercent: state.settings.maxDiscountPercent,
    });
    if (!preview.allowed) return;
    const baseHistory = ensureMemberPlanHistory(member, state.plans, state.receipts);
    const histEntry: MembershipHistoryEntry = {
      id: `hist-upg-${crypto.randomUUID()}`,
      memberId: member.id,
      action: 'upgrade',
      oldPlanId: preview.oldPlanId,
      oldPlanNameEn: preview.oldPlanNameEn,
      oldPlanNameAr: preview.oldPlanNameAr,
      oldStartDate: preview.oldStartDate,
      oldEndDate: preview.oldEndDate,
      newPlanId: preview.newPlanId,
      newPlanNameEn: preview.newPlanNameEn,
      newPlanNameAr: preview.newPlanNameAr,
      newStartDate: preview.upgradeStartDate,
      newEndDate: preview.upgradeEndDate,
      durationLabelEn: preview.durationLabelEn,
      durationLabelAr: preview.durationLabelAr,
      bonusDaysIncluded: preview.bonusDaysIncluded,
      grossKwd: preview.grossPriceKwd,
      discountKwd: preview.discountKwd,
      netKwd: preview.finalPayableKwd,
      performedByName: state.auth.displayNameEn,
      performedByRole: state.auth.role,
      timestamp: new Date().toISOString(),
    };
    set((s) => ({
      members: s.members.map((m) =>
        m.id === id
          ? {
              ...m,
              planId: plan.id,
              startDate: preview.profileStartDate,
              endDate: preview.profileEndDate,
              status: 'active',
              frozenAt: undefined,
              gateSyncPending: true,
              planHistory: [...baseHistory, histEntry],
            }
          : m
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().members.find((m) => m.id === id);
      if (updated) oracleSync.saveMember(updated);
    }
    saveFromState(get());
  },

  upgradeMemberWithReceipt: async (params) => {
    const state = get();
    const existingByIdem = state.receipts.find(
      (r) => params.idempotencyKey && r.idempotencyKey === params.idempotencyKey
    );
    if (existingByIdem) {
      const existingMember = state.members.find((m) => m.id === params.memberId);
      const existingHist = existingMember?.planHistory?.find(
        (h) => h.receiptId === existingByIdem.id
      );
      return {
        ok: true,
        member: existingMember,
        receipt: existingByIdem,
        historyEntry: existingHist,
      };
    }

    const member = state.members.find((m) => m.id === params.memberId);
    if (!member) {
      return { ok: false, error: 'MEMBER_NOT_FOUND', message: 'Member not found.' };
    }
    const newPlan = state.plans.find((p) => p.id === params.newPlanId);
    if (!newPlan) {
      return { ok: false, error: 'PLAN_NOT_FOUND', message: 'Selected plan not found.' };
    }

    const preview = previewMembershipUpgrade({
      member,
      currentPlan: state.plans.find((p) => p.id === member.planId),
      newPlan,
      todayIso: getKuwaitTodayIso(),
      proposedStartDate: params.proposedStartDate,
      discountKwd: params.discountKwd ?? 0,
      taxRatePercent: state.settings.taxRatePercent,
      maxDiscountPercent: state.settings.maxDiscountPercent,
    });
    if (!preview.allowed) {
      return {
        ok: false,
        error: preview.blockReason ?? 'UPGRADE_BLOCKED',
        message:
          preview.blockReason === 'MEMBER_FROZEN'
            ? 'Frozen membership cannot be upgraded.'
            : 'Cancelled membership cannot be upgraded.',
      };
    }
    if (!preview.discountValidation.ok) {
      return {
        ok: false,
        error: preview.discountValidation.errorCode ?? 'INVALID_DISCOUNT',
        message: 'Discount amount is invalid or exceeds allowed limit.',
      };
    }

    if (state.oracleMode === 'oracle-live') {
      const res = await upgradeMemberViaOracle(member.id, {
        newPlanId: newPlan.id,
        proposedStartDate: params.proposedStartDate,
        discountKwd: preview.discountKwd,
        discountReason: params.discountReason?.trim() || undefined,
        paymentMethod: params.paymentMethod,
        paymentBreakdown: params.paymentBreakdown,
        knetCardBrand: params.knetCardBrand,
        format: params.format,
        idempotencyKey: params.idempotencyKey,
        note: params.note,
        remarks: params.remarks?.trim() || undefined,
      });
      if (!res.ok || !res.data?.receipt) {
        return {
          ok: false,
          error: res.error ?? 'UPGRADE_FAILED',
          message: res.message,
        };
      }
      const serverMember = res.data.member;
      const serverReceipt = res.data.receipt;
      const serverHist = res.data.historyEntry;
      set((s) => {
        const alreadyReceipt = s.receipts.some((r) => r.id === serverReceipt.id);
        return {
          members: s.members.map((m) => {
            if (m.id !== member.id) return m;
            if (serverMember) return serverMember;
            const baseHistory = ensureMemberPlanHistory(m, s.plans, s.receipts);
            const hasHist = serverHist ? baseHistory.some((h) => h.id === serverHist.id) : false;
            return {
              ...m,
              planId: newPlan.id,
              startDate: preview.profileStartDate,
              endDate: preview.profileEndDate,
              status: 'active',
              frozenAt: undefined,
              gateSyncPending: true,
              planHistory:
                serverHist && !hasHist ? [...baseHistory, serverHist] : baseHistory,
            };
          }),
          receipts: alreadyReceipt ? s.receipts : [serverReceipt, ...s.receipts],
        };
      });
      saveFromState(get());
      const finalMember = get().members.find((m) => m.id === member.id);
      return {
        ok: true,
        member: finalMember,
        receipt: serverReceipt,
        historyEntry: serverHist,
      };
    }

    const receiptNumber = getNextNumericCode(
      state.receipts.map((r) => r.receiptNumber),
      10001
    );
    const paymentBreakdown = params.paymentBreakdown
      ? normalizePaymentBreakdown(params.paymentBreakdown)
      : getDefaultPaymentBreakdown(params.paymentMethod ?? 'knet', preview.finalPayableKwd);
    const paymentMethod = params.paymentMethod ?? inferPaymentMethodFromBreakdown(paymentBreakdown);
    const receiptId = `rec-upg-${crypto.randomUUID()}`;
    const timestamp = new Date().toISOString();

    const newReceipt: Receipt = {
      id: receiptId,
      receiptNumber,
      createdAt: timestamp,
      memberId: member.id,
      memberNameEn: member.fullNameEn,
      memberNameAr: member.fullNameAr,
      memberCode: member.memberCode,
      memberPhone: member.phone,
      memberGender: member.gender,
      membershipStartDate: preview.upgradeStartDate,
      membershipEndDate: preview.upgradeEndDate,
      items: [
        {
          id: `li-upg-${crypto.randomUUID()}`,
          category: 'membership',
          descriptionEn: `Plan Upgrade · ${preview.oldPlanNameEn} → ${preview.newPlanNameEn} (${preview.upgradeStartDate} to ${preview.upgradeEndDate})`,
          descriptionAr: `ترقية اشتراك · ${preview.oldPlanNameAr} ← ${preview.newPlanNameAr} (${preview.upgradeStartDate} إلى ${preview.upgradeEndDate})`,
          quantity: 1,
          unitPriceKwd: preview.grossPriceKwd,
        },
      ],
      subtotalKwd: preview.grossPriceKwd,
      discountKwd: preview.discountKwd,
      discountReason:
        preview.discountKwd > 0 ? params.discountReason?.trim() || 'Upgrade discount' : undefined,
      approvedBy: preview.discountKwd > 0 ? state.auth.displayNameEn : undefined,
      remarks: params.remarks?.trim() || params.note?.trim() || undefined,
      taxRatePercent: state.settings.taxRatePercent,
      taxAmountKwd: preview.taxAmountKwd,
      lockerDepositKwd: 0,
      grandTotalKwd: preview.finalPayableKwd,
      paidAmountKwd: preview.finalPayableKwd,
      paymentMethod,
      paymentMethodId: params.paymentMethodId,
      paymentMethodLabelEn: params.paymentMethodLabelEn,
      paymentMethodLabelAr: params.paymentMethodLabelAr,
      knetCardBrand: paymentBreakdown.knetKwd > 0 ? params.knetCardBrand : undefined,
      paymentBreakdown,
      status: 'PAID',
      format: params.format,
      purpose: 'upgrade',
      linkedEntityId: member.id,
      idempotencyKey: params.idempotencyKey,
      createdByRole: state.auth.role,
      createdByName: state.auth.displayNameEn,
      gymSnapshot: extractSnapshot(state.settings),
    };

    const baseHistory = ensureMemberPlanHistory(member, state.plans, state.receipts);
    const historyEntry: MembershipHistoryEntry = {
      id: `hist-upg-${crypto.randomUUID()}`,
      memberId: member.id,
      action: 'upgrade',
      oldPlanId: preview.oldPlanId,
      oldPlanNameEn: preview.oldPlanNameEn,
      oldPlanNameAr: preview.oldPlanNameAr,
      oldStartDate: preview.oldStartDate,
      oldEndDate: preview.oldEndDate,
      newPlanId: preview.newPlanId,
      newPlanNameEn: preview.newPlanNameEn,
      newPlanNameAr: preview.newPlanNameAr,
      newStartDate: preview.upgradeStartDate,
      newEndDate: preview.upgradeEndDate,
      durationLabelEn: preview.durationLabelEn,
      durationLabelAr: preview.durationLabelAr,
      bonusDaysIncluded: preview.bonusDaysIncluded,
      grossKwd: preview.grossPriceKwd,
      discountKwd: preview.discountKwd,
      netKwd: preview.finalPayableKwd,
      receiptId: newReceipt.id,
      receiptNumber: newReceipt.receiptNumber,
      performedByName: state.auth.displayNameEn,
      performedByRole: state.auth.role,
      timestamp,
      note: params.note?.trim() || undefined,
    };

    const updatedMember: Member = {
      ...member,
      planId: newPlan.id,
      startDate: preview.profileStartDate,
      endDate: preview.profileEndDate,
      status: 'active',
      frozenAt: undefined,
      gateSyncPending: true,
      gateSyncStatus: 'pending',
      gateSyncVersion: (member.gateSyncVersion ?? 0) + 1,
      planHistory: [...baseHistory, historyEntry],
    };

    const finNotif = makeNotification({
      category: 'financial',
      titleEn: `Plan Upgraded · #${newReceipt.receiptNumber}`,
      titleAr: `تمت ترقية الاشتراك · #${newReceipt.receiptNumber}`,
      bodyEn: `${member.fullNameEn} (${member.memberCode}) → ${newPlan.nameEn} · KD ${newReceipt.grandTotalKwd.toFixed(3)}`,
      bodyAr: `${member.fullNameAr} (${member.memberCode}) ← ${newPlan.nameAr} · ${newReceipt.grandTotalKwd.toFixed(3)} د.ك`,
      targetSection: 'members',
    });

    set((s) => ({
      members: s.members.map((m) => (m.id === member.id ? updatedMember : m)),
      receipts: [newReceipt, ...s.receipts],
      notifications: [finNotif, ...s.notifications].slice(0, 20),
    }));
    get().recordStaffActivity({
      module: 'members',
      action: 'MEMBERSHIP_UPGRADED',
      targetType: 'member',
      targetId: member.id,
      targetLabel: `${member.fullNameEn} (#${member.memberCode})`,
      result: 'success',
      beforeSummary: `${preview.oldPlanNameEn} (${preview.oldEndDate})`,
      afterSummary: `${preview.newPlanNameEn} (${preview.profileEndDate}) · Receipt #${newReceipt.receiptNumber}`,
      details: `Upgraded ${member.fullNameEn} to ${newPlan.nameEn} for KD ${newReceipt.grandTotalKwd.toFixed(3)}`,
    });
    saveFromState(get());
    return {
      ok: true,
      member: updatedMember,
      receipt: newReceipt,
      historyEntry,
    };
  },

  transferMember: async (id, recipientId, correctsId) => {
    const state = get();
    let changes: TransferChange[];
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.transferMembership(id, recipientId, correctsId);
      if (generation !== authGeneration || !result.ok || !result.data) {
        return { ok: false, message: result.message ?? 'Membership transfer could not be saved.' };
      }
      changes = result.data;
    } else {
      if (!allowStandaloneDemo) return { ok: false, message: 'Membership service unavailable.' };
      const source = state.members.find((member) => member.id === id);
      const recipient = state.members.find((member) => member.id === recipientId);
      if (!source || !recipient) return { ok: false, message: 'Choose an existing member.' };
      const latest = source.planHistory?.filter((entry) => entry.transfer?.direction === 'sent').at(-1)?.transfer;
      if (correctsId && latest?.id !== correctsId) {
        return { ok: false, message: 'Only the most recent transfer can be corrected.' };
      }
      const correction = correctsId ? latest : undefined;
      const previousRecipient = correction
        ? state.members.find((member) => member.id === correction.recipientId) : undefined;
      const plan = state.plans.find((entry) => entry.id === (previousRecipient?.planId || source.planId));
      if (!plan) return { ok: false, message: 'An active membership plan is required.' };
      const result = prepareMembershipTransfer({
        source, recipient, previousRecipient, correction, plan,
        today: getKuwaitTodayIso(), timestamp: new Date().toISOString(), id: crypto.randomUUID(),
        staffName: state.auth.displayNameEn, role: state.auth.role,
      });
      if (!result.ok) return result;
      changes = result.changes;
    }

    const byId = new Map(changes.map((change) => [change.id, change]));
    set((current) => ({
      members: current.members.map((member) => {
        const change = byId.get(member.id);
        if (!change) return member;
        return {
          ...member, ...change.coverage, frozenAt: change.coverage.frozenAt ?? undefined,
          gateSyncPending: true, gateSyncStatus: 'pending', gateSyncVersion: (member.gateSyncVersion ?? 0) + 1,
          planHistory: [...ensureMemberPlanHistory(member, current.plans, current.receipts), change.history],
        };
      }),
    }));
    saveFromState(get());
    return { ok: true, message: correctsId ? 'Transfer corrected.' : 'Membership transferred.' };
  },

  addPlan: (data) => {
    const newPlan: MembershipPlan = {
      ...data,
      priceKwd: roundKwd(data.priceKwd),
      id: `plan-${crypto.randomUUID()}`,
    };
    set((s) => ({ plans: [...s.plans, newPlan] }));
    if (get().oracleMode === 'oracle-live') oracleSync.savePlan(newPlan);
    saveFromState(get());
  },

  updatePlan: (id, patch) => {
    set((s) => ({
      plans: s.plans.map((p) =>
        p.id === id
          ? {
              ...p,
              ...patch,
              priceKwd: patch.priceKwd !== undefined ? roundKwd(patch.priceKwd) : p.priceKwd,
            }
          : p
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().plans.find((p) => p.id === id);
      if (updated) oracleSync.savePlan(updated);
    }
    saveFromState(get());
  },

  togglePlanActive: (id) => {
    set((s) => ({
      plans: s.plans.map((p) => (p.id === id ? { ...p, isActive: !p.isActive } : p)),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().plans.find((p) => p.id === id);
      if (updated) oracleSync.savePlan(updated);
    }
    saveFromState(get());
  },

  deletePlan: (id) => {
    set((s) => ({
      plans: s.plans.filter((p) => p.id !== id),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deletePlan(id);
    saveFromState(get());
  },

  createReceipt: (params) => {
    const state = get();
    if (params.idempotencyKey) {
      const existing = state.receipts.find((r) => r.idempotencyKey === params.idempotencyKey);
      if (existing) return existing;
    }

    const member = params.memberId
      ? state.members.find((m) => m.id === params.memberId)
      : undefined;
    if (params.membershipPlanId && member?.status === 'frozen') return null;
    const visitor = params.visitorId
      ? state.dailyVisitors.find((v) => v.id === params.visitorId)
      : undefined;

    if (!member && !visitor) {
      return null;
    }

    const itemsSubtotal = roundKwd(
      params.items.reduce(
        (sum, item) => sum + Math.max(0, item.quantity) * Math.max(0, item.unitPriceKwd),
        0
      )
    );
    const discountValidation = validateManualDiscount({
      grossKwd: itemsSubtotal,
      discountKwd: params.discountKwd ?? 0,
      maxDiscountPercent: state.settings.maxDiscountPercent,
    });
    if (!discountValidation.ok) {
      return null;
    }

    const todayIso = getKuwaitTodayIso();
    const selectedPlan =
      params.membershipPlanId && !params.visitorId && member
        ? state.plans.find((p) => p.id === params.membershipPlanId)
        : undefined;

    let computedPlanDates: {
      periodStart: string;
      periodEnd: string;
      profileStart: string;
      profileEnd: string;
      durationLabelEn: string;
      durationLabelAr: string;
    } | null = null;
    if (selectedPlan && member) {
      const period = membershipReceiptPeriod(member, selectedPlan, todayIso, params.membershipStartDate);
      computedPlanDates = { ...period, periodStart: period.startDate, periodEnd: period.endDate };
    }

    const calc = calculateReceiptTotals({
      items: params.items,
      discountKwd: discountValidation.cleanDiscountKwd,
      taxRatePercent: state.settings.taxRatePercent,
      lockerDepositKwd: params.lockerDepositKwd,
      maxDiscountPercent: state.settings.maxDiscountPercent,
    });

    const receiptNumber = getNextNumericCode(
      state.receipts.map((r) => r.receiptNumber),
      10001
    );
    const paymentBreakdown = params.paymentBreakdown
      ? normalizePaymentBreakdown(params.paymentBreakdown)
      : getDefaultPaymentBreakdown(params.paymentMethod ?? 'knet', calc.grandTotalKwd);
    const paymentMethod = params.paymentMethod ?? inferPaymentMethodFromBreakdown(paymentBreakdown);

    const resolvedStartDate =
      computedPlanDates?.periodStart ??
      params.membershipStartDate ??
      member?.startDate ??
      visitor?.visitDate;
    const resolvedEndDate =
      computedPlanDates?.periodEnd ??
      params.membershipEndDate ??
      member?.endDate ??
      visitor?.validUntilDate;

    const resolvedPurpose: ReceiptPurpose =
      params.purpose ??
      (params.visitorId
        ? 'visitor_pass'
        : selectedPlan
          ? 'renewal'
          : 'other_service');

    const newReceipt: Receipt = {
      id: `rec-${crypto.randomUUID()}`,
      receiptNumber,
      createdAt: new Date().toISOString(),
      memberId: member?.id ?? '',
      visitorId: params.visitorId,
      memberNameEn: member?.fullNameEn ?? visitor?.fullNameEn ?? '',
      memberNameAr: member?.fullNameAr ?? visitor?.fullNameAr ?? '',
      memberCode: member?.memberCode ?? visitor?.visitorCode ?? '',
      memberPhone: member?.phone ?? visitor?.phone ?? '',
      memberGender: member?.gender ?? visitor?.gender ?? 'men',
      membershipStartDate: resolvedStartDate,
      membershipEndDate: resolvedEndDate,
      items: params.items,
      subtotalKwd: calc.subtotalKwd,
      discountKwd: calc.discountKwd,
      discountReason:
        calc.discountKwd > 0 ? params.discountReason?.trim() || 'Manual discount' : undefined,
      approvedBy: calc.discountKwd > 0 ? state.auth.displayNameEn : undefined,
      remarks: params.remarks?.trim() || undefined,
      taxRatePercent: state.settings.taxRatePercent,
      taxAmountKwd: calc.taxAmountKwd,
      lockerDepositKwd: calc.lockerDepositKwd,
      grandTotalKwd: calc.grandTotalKwd,
      paidAmountKwd: calc.paidAmountKwd,
      paymentMethod,
      paymentMethodId: params.paymentMethodId,
      paymentMethodLabelEn: params.paymentMethodLabelEn,
      paymentMethodLabelAr: params.paymentMethodLabelAr,
      knetCardBrand: paymentBreakdown.knetKwd > 0 ? params.knetCardBrand : undefined,
      paymentBreakdown,
      status: calc.status,
      format: params.format,
      purpose: resolvedPurpose,
      linkedEntityId: params.linkedEntityId ?? (params.visitorId || member?.id),
      idempotencyKey: params.idempotencyKey,
      createdByRole: state.auth.role,
      createdByName: state.auth.displayNameEn,
      gymSnapshot: extractSnapshot(state.settings),
    };

    let updatedMember: Member | undefined;
    const updatedMembers =
      selectedPlan && computedPlanDates && !params.visitorId && member
        ? state.members.map((m) => {
            if (m.id !== member.id) return m;
            const baseHistory = ensureMemberPlanHistory(m, state.plans, state.receipts);
            const oldPlan = state.plans.find((p) => p.id === m.planId);
            const histEntry: MembershipHistoryEntry = {
              id: `hist-rec-${crypto.randomUUID()}`,
              memberId: m.id,
              action: !m.planId ? 'initial_purchase' : resolvedPurpose === 'upgrade' ? 'upgrade' : 'renewal',
              oldPlanId: m.planId,
              oldPlanNameEn: oldPlan?.nameEn ?? m.planId,
              oldPlanNameAr: oldPlan?.nameAr ?? m.planId,
              oldStartDate: m.startDate,
              oldEndDate: m.endDate,
              newPlanId: selectedPlan.id,
              newPlanNameEn: selectedPlan.nameEn,
              newPlanNameAr: selectedPlan.nameAr,
              newStartDate: computedPlanDates.periodStart,
              newEndDate: computedPlanDates.periodEnd,
              durationLabelEn: computedPlanDates.durationLabelEn,
              durationLabelAr: computedPlanDates.durationLabelAr,
              bonusDaysIncluded: selectedPlan.bonusDays ?? 0,
              grossKwd: calc.subtotalKwd,
              discountKwd: calc.discountKwd,
              netKwd: calc.grandTotalKwd,
              receiptId: newReceipt.id,
              receiptNumber: newReceipt.receiptNumber,
              performedByName: state.auth.displayNameEn,
              performedByRole: state.auth.role,
              timestamp: newReceipt.createdAt,
            };
            updatedMember = {
              ...m,
              planId: selectedPlan.id,
              startDate: computedPlanDates.profileStart,
              endDate: computedPlanDates.profileEnd,
              status: 'active',
              frozenAt: undefined,
              gateSyncPending: true,
              planHistory: [...baseHistory, histEntry],
            };
            return updatedMember;
          })
        : state.members;

    const updatedInventory = state.inventory.map((inv) => {
      const soldQty = params.items
        .filter((it) => it.inventoryItemId === inv.id)
        .reduce((sum, it) => sum + it.quantity, 0);
      if (soldQty > 0) {
        return { ...inv, stock: Math.max(0, inv.stock - soldQty) };
      }
      return inv;
    });

    const finNotif = makeNotification({
      category: 'financial',
      titleEn: `Receipt ${newReceipt.receiptNumber} Issued`,
      titleAr: `إصدار الإيصال ${newReceipt.receiptNumber}`,
      bodyEn: `${newReceipt.memberNameEn} · KD ${newReceipt.grandTotalKwd.toFixed(3)} (${newReceipt.status})`,
      bodyAr: `${newReceipt.memberNameAr} · ${newReceipt.grandTotalKwd.toFixed(3)} د.ك`,
      targetSection: 'billing',
    });

    set({
      members: updatedMembers,
      receipts: [newReceipt, ...state.receipts],
      inventory: updatedInventory,
      notifications: [finNotif, ...state.notifications].slice(0, 20),
    });
    if (get().oracleMode === 'oracle-live') {
      oracleSync.saveReceipt(newReceipt);
      if (updatedMember) oracleSync.saveMember(updatedMember);
    }
    saveFromState(get());
    return newReceipt;
  },

  submitReceipt: async (params) => {
    const state = get();
    if (params.idempotencyKey) {
      const existing = state.receipts.find((r) => r.idempotencyKey === params.idempotencyKey);
      if (existing) {
        return { ok: true, receipt: existing };
      }
    }
    const member = params.memberId
      ? state.members.find((m) => m.id === params.memberId)
      : undefined;
    const selectedPlan = state.plans.find((plan) => plan.id === params.membershipPlanId && plan.isActive);
    if (params.membershipPlanId && (!member || !selectedPlan ||
      (selectedPlan.genderEligibility !== 'both' && selectedPlan.genderEligibility !== member.gender) ||
      membershipReceiptPurpose(member, selectedPlan.id) !== params.purpose)) {
      return { ok: false, error: 'INVALID_MEMBERSHIP_PLAN', message: 'Select an eligible plan for this membership purchase.' };
    }
    if (selectedPlan && member?.status === 'frozen') {
      return { ok: false, error: 'MEMBERSHIP_FROZEN', message: 'Resume the membership before changing its plan.' };
    }
    if (params.visitorId || params.purpose === 'visitor_pass' || params.purpose === 'academy_program' ||
        params.items.some((item) => item.category === 'academy')) {
      return { ok: false, error: 'USE_OPERATIONS_DESK', message: 'Issue this receipt from its own desk.' };
    }
    if (isBookingReceipt(params)) {
      return { ok: false, error: 'USE_BOOKING', message: 'Issue this receipt with its PT assignment or locker booking.' };
    }
    if (!member) return { ok: false, error: 'MEMBER_REQUIRED', message: 'Please select a member.' };
    const itemsSubtotal = roundKwd(
      params.items.reduce(
        (sum, item) => sum + Math.max(0, item.quantity) * Math.max(0, item.unitPriceKwd),
        0
      )
    );
    const discountValidation = validateManualDiscount({
      grossKwd: itemsSubtotal,
      discountKwd: params.discountKwd ?? 0,
      maxDiscountPercent: state.settings.maxDiscountPercent,
    });
    if (!discountValidation.ok) {
      return {
        ok: false,
        error: discountValidation.errorCode ?? 'INVALID_DISCOUNT',
        message: 'Invalid discount amount.',
      };
    }

    if ((params.paymentBreakdown?.knetKwd ?? (params.paymentMethod === 'knet' ? 1 : 0)) > 0 && !params.knetCardBrand) {
      return { ok: false, error: 'KNET_CARD_BRAND_REQUIRED', message: 'Select Mastercard or Visa for KNET.' };
    }

    if (state.oracleMode !== 'oracle-live') {
      const created = get().createReceipt(params);
      if (!created) {
        return { ok: false, error: 'RECEIPT_CREATE_FAILED' };
      }
      return { ok: true, receipt: created };
    }

    const generation = authGeneration;
    const calc = calculateReceiptTotals({
      items: params.items,
      discountKwd: discountValidation.cleanDiscountKwd,
      taxRatePercent: state.settings.taxRatePercent,
      lockerDepositKwd: params.lockerDepositKwd,
      maxDiscountPercent: state.settings.maxDiscountPercent,
    });
    const receiptNumber = getNextNumericCode(
      state.receipts.map((r) => r.receiptNumber),
      10001
    );
    const paymentBreakdown = params.paymentBreakdown
      ? normalizePaymentBreakdown(params.paymentBreakdown)
      : getDefaultPaymentBreakdown(params.paymentMethod ?? 'knet', calc.grandTotalKwd);
    const paymentMethod = params.paymentMethod ?? inferPaymentMethodFromBreakdown(paymentBreakdown);
    const resolvedPurpose: ReceiptPurpose = params.purpose ?? 'other_service';

    const draftReceipt: Receipt = {
      id: `rec-${crypto.randomUUID()}`,
      receiptNumber,
      createdAt: new Date().toISOString(),
      memberId: member.id,
      memberNameEn: member.fullNameEn,
      memberNameAr: member.fullNameAr,
      memberCode: member.memberCode,
      memberPhone: member.phone,
      memberGender: member.gender,
      membershipStartDate: params.membershipStartDate ?? member?.startDate,
      membershipEndDate: params.membershipEndDate ?? member?.endDate,
      items: params.items,
      subtotalKwd: calc.subtotalKwd,
      discountKwd: calc.discountKwd,
      discountReason:
        calc.discountKwd > 0 ? params.discountReason?.trim() || 'Manual discount' : undefined,
      approvedBy: calc.discountKwd > 0 ? state.auth.displayNameEn : undefined,
      taxRatePercent: state.settings.taxRatePercent,
      taxAmountKwd: calc.taxAmountKwd,
      lockerDepositKwd: calc.lockerDepositKwd,
      grandTotalKwd: calc.grandTotalKwd,
      paidAmountKwd: calc.paidAmountKwd,
      paymentMethod,
      paymentMethodId: params.paymentMethodId,
      knetCardBrand: paymentBreakdown.knetKwd > 0 ? params.knetCardBrand : undefined,
      paymentBreakdown,
      status: calc.status,
      format: params.format,
      purpose: resolvedPurpose,
      linkedEntityId: params.linkedEntityId ?? member.id,
      idempotencyKey: params.idempotencyKey,
      createdByRole: state.auth.role,
      createdByName: state.auth.displayNameEn,
      gymSnapshot: extractSnapshot(state.settings),
    };

    const res = await saveReceiptStrictViaOracle(draftReceipt, selectedPlan?.id);
    if (!res.ok || !res.data || generation !== authGeneration) {
      if (generation === authGeneration && [
        'RECEIPT_ALREADY_EXISTS', 'DUPLICATE_RECEIPT_NUMBER', 'MEMBERSHIP_CHANGED', 'MEMBERSHIP_PERIOD_CHANGED',
      ].includes(res.error ?? '')) {
        await get().hydrateFromOracle({ fromLogin: true });
        return {
          ok: false, error: res.error,
          message: 'The receipt or membership changed. Review the updated details and try again.',
        };
      }
      return { ok: false, error: res.error ?? 'RECEIPT_SAVE_FAILED', message: res.message };
    }

    const { billingMember, ...savedReceipt } = res.data;
    set((current) => ({
      members: billingMember ? current.members.map((entry) => entry.id === billingMember.id ? billingMember : entry) : current.members,
      receipts: current.receipts.some((receipt) => receipt.id === savedReceipt.id)
        ? current.receipts
        : [savedReceipt, ...current.receipts],
    }));
    if (selectedPlan && !billingMember) void get().hydrateFromOracle({ fromLogin: true });
    saveFromState(get());
    return { ok: true, receipt: savedReceipt };
  },

  updateReceipt: (receiptId, params) => {
    const state = get();
    const existing = state.receipts.find((r) => r.id === receiptId);
    if (!existing) return null;
    if (!params.items) {
      const updated = { ...existing, format: params.format, remarks: params.remarks?.trim() || undefined };
      set((current) => ({ receipts: current.receipts.map((receipt) => receipt.id === receiptId ? updated : receipt) }));
      if (state.oracleMode === 'oracle-live') void oracleSync.saveReceipt(updated);
      saveFromState(get());
      return updated;
    }
    const member = params.memberId
      ? state.members.find((m) => m.id === params.memberId)
      : undefined;
    const itemsSubtotal = roundKwd(
      params.items.reduce(
        (sum, item) => sum + Math.max(0, item.quantity) * Math.max(0, item.unitPriceKwd),
        0
      )
    );
    const requestedDiscount =
      params.discountKwd !== undefined ? params.discountKwd : existing.discountKwd;
    const discountValidation = validateManualDiscount({
      grossKwd: itemsSubtotal,
      discountKwd: requestedDiscount,
      maxDiscountPercent: state.settings.maxDiscountPercent,
    });
    if (!discountValidation.ok) {
      return null;
    }
    const calc = calculateReceiptTotals({
      items: params.items,
      discountKwd: discountValidation.cleanDiscountKwd,
      taxRatePercent: existing.taxRatePercent,
      lockerDepositKwd: params.lockerDepositKwd ?? existing.lockerDepositKwd,
      maxDiscountPercent: state.settings.maxDiscountPercent,
    });
    const paymentBreakdown = params.paymentBreakdown
      ? normalizePaymentBreakdown(params.paymentBreakdown)
      : getDefaultPaymentBreakdown(
          params.paymentMethod ?? existing.paymentMethod ?? 'knet',
          calc.grandTotalKwd
        );
    const paymentMethod = params.paymentMethod ?? inferPaymentMethodFromBreakdown(paymentBreakdown);
    const updated: Receipt = {
      ...existing,
      memberId: member ? member.id : existing.memberId,
      visitorId: params.visitorId ?? existing.visitorId,
      memberNameEn: member ? member.fullNameEn : existing.memberNameEn,
      memberNameAr: member ? member.fullNameAr : existing.memberNameAr,
      memberCode: member ? member.memberCode : existing.memberCode,
      memberPhone: member ? member.phone : existing.memberPhone,
      memberGender: member ? member.gender : existing.memberGender,
      membershipStartDate:
        params.membershipStartDate ?? member?.startDate ?? existing.membershipStartDate,
      membershipEndDate: params.membershipEndDate ?? member?.endDate ?? existing.membershipEndDate,
      items: params.items,
      subtotalKwd: calc.subtotalKwd,
      discountKwd: calc.discountKwd,
      discountReason:
        calc.discountKwd > 0
          ? params.discountReason?.trim() || existing.discountReason || 'Manual discount'
          : undefined,
      approvedBy:
        calc.discountKwd > 0 ? existing.approvedBy ?? state.auth.displayNameEn : undefined,
      taxAmountKwd: calc.taxAmountKwd,
      lockerDepositKwd: calc.lockerDepositKwd,
      grandTotalKwd: calc.grandTotalKwd,
      paidAmountKwd: existing.status === 'CANCELLED' ? 0 : calc.paidAmountKwd,
      paymentMethod,
      paymentBreakdown,
      purpose: params.purpose ?? existing.purpose,
      linkedEntityId: params.linkedEntityId ?? existing.linkedEntityId,
      format: params.format,
      remarks: params.remarks !== undefined ? (params.remarks.trim() || undefined) : existing.remarks,
    };
    set((s) => ({
      receipts: s.receipts.map((r) => (r.id === receiptId ? updated : r)),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.saveReceipt(updated);
    saveFromState(get());
    return updated;
  },

  duplicateReceipt: async (receiptId) => {
    const state = get();
    const source = state.receipts.find((r) => r.id === receiptId);
    if (!source || source.status !== 'PAID' || !isGymBillingReceipt(source) || isBookingReceipt(source)) return null;
    const receiptNumber = getNextNumericCode(
      state.receipts.map((r) => r.receiptNumber),
      10001
    );
    const copy: Receipt = {
      ...source,
      id: `rec-${crypto.randomUUID()}`,
      idempotencyKey: crypto.randomUUID(),
      items: source.items.map((item) => ({ ...item, id: crypto.randomUUID() })),
      receiptNumber,
      createdAt: new Date().toISOString(),
      createdByRole: state.auth.role,
      createdByName: state.auth.displayNameEn,
      gymSnapshot: extractSnapshot(state.settings),
    };
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const saved = await saveReceiptStrictViaOracle(copy);
      if (!saved.ok || !saved.data || generation !== authGeneration) return null;
      const created = saved.data;
      set((current) => ({
        receipts: [created, ...current.receipts.filter((receipt) => receipt.id !== copy.id)],
      }));
      void get().hydrateFromOracle({ fromLogin: true });
      return saved.data;
    }
    set((current) => ({ receipts: [copy, ...current.receipts] }));
    saveFromState(get());
    return copy;
  },

  cancelReceipt: async (receiptId) => {
    const state = get();
    const receipt = state.receipts.find((row) => row.id === receiptId);
    if (!receipt || receipt.status !== 'PAID') return false;
    const cancelled: Receipt = { ...receipt, status: 'CANCELLED' };
    const generation = authGeneration;
    const saved = state.oracleMode === 'oracle-live'
      ? await saveReceiptStrictViaOracle(cancelled)
      : { ok: true, data: cancelled };
    if (!saved.ok || !saved.data || generation !== authGeneration) return false;
    const updated = saved.data;
    set((current) => ({
      receipts: current.receipts.map((row) => row.id === receiptId ? updated : row),
    }));
    if (state.oracleMode === 'oracle-live') void get().hydrateFromOracle({ fromLogin: true });
    saveFromState(get());
    return true;
  },

  deleteReceipt: (receiptId) => {
    set((s) => ({
      receipts: s.receipts.filter((r) => r.id !== receiptId),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteReceipt(receiptId);
    saveFromState(get());
  },

  checkInMember: (memberId, checkInPhotoUrl) => {
    const state = get();
    const liveTodayIso = getKuwaitTodayIso();
    const member = state.members.find((m) => m.id === memberId);
    if (!member) {
      return { ok: false, reasonCode: 'NOT_FOUND', message: 'Member not found' };
    }
    const evalResult = evaluateAttendanceCheckIn(member, liveTodayIso, state.attendance);
    if (!evalResult.allowed) {
      return {
        ok: false,
        reasonCode: evalResult.reasonCode,
        message: state.language === 'ar' ? evalResult.messageAr : evalResult.messageEn,
      };
    }

    const now = new Date();
    const checkInTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const rec: AttendanceRecord = {
      id: `att-${crypto.randomUUID()}`,
      memberId: member.id,
      memberCode: member.memberCode,
      memberNameEn: member.fullNameEn,
      memberNameAr: member.fullNameAr,
      gender: member.gender,
      date: liveTodayIso,
      checkInTime,
      verifiedBy: state.auth.displayNameEn,
      checkInPhotoUrl: checkInPhotoUrl || member.photoUrl,
      status: 'checked_in',
      source: 'manual_desk',
    };
    set({ attendance: [rec, ...state.attendance] });
    if (get().oracleMode === 'oracle-live') oracleSync.saveAttendance(rec);
    saveFromState(get());
    return {
      ok: true,
      reasonCode: 'OK',
      message: state.language === 'ar' ? evalResult.messageAr : evalResult.messageEn,
    };
  },

  checkOutAttendance: (attendanceId) => {
    const now = new Date();
    const checkOutTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    set((s) => ({
      attendance: s.attendance.map((a) =>
        a.id === attendanceId
          ? { ...a, checkOutTime, status: 'checked_out', checkOutSource: 'manual_desk' }
          : a
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().attendance.find((a) => a.id === attendanceId);
      if (updated) oracleSync.saveAttendance(updated);
    }
    saveFromState(get());
  },

  updateAttendance: (attendanceId, patch) => {
    set((s) => ({
      attendance: s.attendance.map((a) =>
        a.id === attendanceId
          ? {
              ...a,
              ...patch,
              status:
                patch.status ??
                (patch.checkOutTime
                  ? 'checked_out'
                  : a.status === 'cancelled'
                    ? 'cancelled'
                    : 'checked_in'),
            }
          : a
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().attendance.find((a) => a.id === attendanceId);
      if (updated) oracleSync.saveAttendance(updated);
    }
    saveFromState(get());
  },

  cancelAttendance: (attendanceId) => {
    set((s) => ({
      attendance: s.attendance.map((a) =>
        a.id === attendanceId ? { ...a, status: 'cancelled' } : a
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().attendance.find((a) => a.id === attendanceId);
      if (updated) oracleSync.saveAttendance(updated);
    }
    saveFromState(get());
  },

  deleteAttendance: (attendanceId) => {
    set((s) => ({
      attendance: s.attendance.filter((a) => a.id !== attendanceId),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteAttendance(attendanceId);
    saveFromState(get());
  },

  checkoutMemberPt: async (input, plan) => {
    const state = get();
    if (state.auth.role === 'trainer') return { error: 'Front-desk access is required.' };
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.checkoutMemberPt(input);
      if (generation !== authGeneration || !result.ok || !result.data) {
        return { error: result.message || 'The member PT booking could not be saved.' };
      }
      const { assignment, receipt } = result.data;
      set((current) => ({
        personalTraining: [assignment, ...current.personalTraining.filter((entry) => entry.id !== assignment.id)],
        receipts: [receipt, ...current.receipts.filter((entry) => entry.id !== receipt.id)],
      }));
      return { receipt };
    }
    if (!allowStandaloneDemo) return { error: 'The member PT booking service is unavailable.' };
    const trainer = state.staff.find((entry) => entry.id === input.trainerId && entry.status === 'active' &&
      (entry.role === 'Trainer' || entry.role === 'Senior Coach'));
    if (!trainer || !plan.active || plan.scope !== 'member' || plan.id !== input.planId ||
        plan.category === 'time_based' || plan.category === 'visit_count') return { error: 'Choose an active member plan and trainer.' };
    const method = inferPaymentMethodFromBreakdown(input.paymentBreakdown);
    const allowed = getPermittedPaymentMethodsForUser(state.paymentMethods, { id: state.auth.userId, role: state.auth.role });
    const selected = allowed.find((entry) => entry.id === input.paymentMethodId);
    const supported = new Set(allowed.map((entry) => entry.channelBucket));
    if ((input.paymentMethodId && selected?.channelBucket !== method) ||
        (input.paymentBreakdown.knetKwd > 0 && (!supported.has('knet') || !input.knetCardBrand)) ||
        (input.paymentBreakdown.cashKwd > 0 && !supported.has('cash')) ||
        (input.paymentBreakdown.cardKwd > 0 && !supported.has('card')) ||
        (input.paymentBreakdown.bankTransferKwd > 0 && !supported.has('bank_transfer')) ||
        !validatePaymentBreakdown(plan.feeKwd, input.paymentBreakdown).valid) {
      return { error: 'Review the payment method and amounts.' };
    }
    const existing = state.receipts.find((entry) => entry.idempotencyKey === input.requestId);
    if (existing) {
      const booking = state.personalTraining.find((entry) => entry.receiptId === existing.id);
      const breakdown = existing.paymentBreakdown;
      if (booking?.memberId !== input.memberId || booking.trainerId !== input.trainerId || booking.planId !== input.planId ||
          existing.knetCardBrand !== input.knetCardBrand ||
          breakdown?.cashKwd !== input.paymentBreakdown.cashKwd || breakdown.knetKwd !== input.paymentBreakdown.knetKwd ||
          breakdown.cardKwd !== input.paymentBreakdown.cardKwd || breakdown.bankTransferKwd !== input.paymentBreakdown.bankTransferKwd) {
        return { error: 'This payment request was used for a different PT booking.' };
      }
      return { receipt: existing };
    }
    const created = get().assignPtPackage({
      memberId: input.memberId, clientType: 'member', trainerId: trainer.id, planId: plan.id, category: plan.category,
      sessionDurationMins: plan.duration, packageNameEn: plan.nameEn, packageNameAr: plan.nameAr,
      totalSessions: plan.units, priceKwd: plan.feeKwd, startDate: getKuwaitTodayIso(), goalEn: '', goalAr: '',
      paymentMethod: method, paymentBreakdown: input.paymentBreakdown, paymentMethodId: selected?.id,
      paymentMethodLabelEn: selected?.nameEn, paymentMethodLabelAr: selected?.nameAr,
      knetCardBrand: input.knetCardBrand, format: input.format, remarks: input.remarks, idempotencyKey: input.requestId,
    });
    return created ? { receipt: created.receipt } : { error: 'The member is ineligible or already has this PT booking.' };
  },

  assignPtPackage: (data) => {
    const state = get();
    if (state.oracleMode === 'oracle-live') return null;
    const member = state.members.find((m) => m.id === data.memberId);
    const dob = data.clientType === 'non_member' ? data.walkInDob : member?.dob;
    if (data.category === 'gym_youth' || !isAdultPtEligible(dob, data.startDate)) return null;
    const clientNameEn =
      data.clientType === 'non_member'
        ? data.walkInNameEn?.trim() || 'Non-Member Client'
        : (member?.fullNameEn ?? 'Member');
    const clientNameAr =
      data.clientType === 'non_member'
        ? data.walkInNameAr?.trim() || data.walkInNameEn?.trim() || 'عميل غير مشترك'
        : (member?.fullNameAr ?? '');
    const clientPhone =
      data.clientType === 'non_member'
        ? normalizeKuwaitPhone(data.walkInPhone || '+965 00000000')
        : (member?.phone ?? '+965 00000000');

    const duplicate = state.personalTraining.some((assignment) =>
      assignment.status === 'active' && assignment.trainerId === data.trainerId &&
      assignment.startDate === data.startDate &&
      (data.planId && assignment.planId ? assignment.planId === data.planId :
        assignment.category === data.category && assignment.totalSessions === data.totalSessions &&
        assignment.packageNameEn.trim().toLowerCase() === data.packageNameEn.trim().toLowerCase()) &&
      (data.clientType === 'non_member'
        ? assignment.clientType === 'non_member' && normalizeKuwaitPhone(assignment.walkInPhone ?? '') === clientPhone &&
          (assignment.walkInNameEn ?? '').trim().toLowerCase() === clientNameEn.toLowerCase()
        : assignment.clientType !== 'non_member' && assignment.memberId === data.memberId)
    );
    if (duplicate) return null;

    const priceKwd = roundKwd(Math.max(0, data.priceKwd));
    const paymentBreakdown = data.paymentBreakdown
      ? normalizePaymentBreakdown(data.paymentBreakdown)
      : getDefaultPaymentBreakdown(data.paymentMethod ?? 'knet', priceKwd);
    const paymentMethod = data.paymentMethod ?? inferPaymentMethodFromBreakdown(paymentBreakdown);
    const receiptId = `rec-pt-${crypto.randomUUID()}`;
    const receiptNumber = getNextNumericCode(
      state.receipts.map((r) => r.receiptNumber),
      10001
    );

    const {
      format: requestedFormat, remarks: requestedRemarks, knetCardBrand, idempotencyKey,
      paymentMethodId, paymentMethodLabelEn, paymentMethodLabelAr, ...assignmentFields
    } = data;

    const assignmentId = `pt-${crypto.randomUUID()}`;
    const assignment: PersonalTrainingAssignment = {
      ...assignmentFields,
      priceKwd,
      paymentMethod,
      paymentBreakdown,
      receiptId,
      id: assignmentId,
      completedSessions: 0,
      status: 'active',
    };

    const ptReceipt: Receipt = {
      id: receiptId,
      receiptNumber,
      createdAt: new Date().toISOString(),
      memberId: data.clientType === 'non_member' ? '' : (member?.id ?? data.memberId),
      memberNameEn: clientNameEn,
      memberNameAr: clientNameAr,
      memberCode: member?.memberCode || 'PT',
      memberPhone: clientPhone,
      memberGender: member?.gender ?? 'men',
      items: [
        {
          id: `li-pt-${crypto.randomUUID()}`,
          category: 'pt',
          descriptionEn: `PT · ${assignment.packageNameEn}`,
          descriptionAr: `تدريب شخصي · ${assignment.packageNameAr}`,
          quantity: 1,
          unitPriceKwd: priceKwd,
        },
      ],
      subtotalKwd: priceKwd,
      discountKwd: 0,
      remarks: requestedRemarks?.trim() || undefined,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: priceKwd,
      paidAmountKwd: priceKwd,
      paymentMethod,
      paymentMethodId, paymentMethodLabelEn, paymentMethodLabelAr,
      knetCardBrand: paymentBreakdown.knetKwd > 0 ? knetCardBrand : undefined,
      paymentBreakdown,
      status: 'PAID',
      format: requestedFormat ?? state.settings.defaultReceiptFormat ?? '80mm',
      purpose: 'pt_package',
      linkedEntityId: assignmentId,
      idempotencyKey,
      createdByRole: state.auth.role,
      createdByName: state.auth.displayNameEn,
      gymSnapshot: extractSnapshot(state.settings),
    };

    const notif = makeNotification({
      category: 'training',
      titleEn: 'New PT Package Assigned',
      titleAr: 'تعيين باقة تدريب شخصي جديدة',
      bodyEn: `${assignment.packageNameEn} for ${clientNameEn} · KD ${priceKwd.toFixed(3)}`,
      bodyAr: `${assignment.packageNameAr} — ${clientNameAr}`,
      targetSection: 'personal_training',
    });
    set({
      personalTraining: [assignment, ...state.personalTraining],
      receipts: [ptReceipt, ...state.receipts],
      notifications: [notif, ...state.notifications].slice(0, 20),
    });
    saveFromState(get());
    return { assignment, receipt: ptReceipt };
  },

  updatePtPackage: (id, patch) => {
    const existing = get().personalTraining.find((entry) => entry.id === id);
    if (!existing) return;
    const proposed = { ...existing, ...patch };
    const dob = proposed.clientType === 'non_member' ? proposed.walkInDob
      : get().members.find((member) => member.id === proposed.memberId)?.dob;
    if (!samePtClientAndStart(existing, proposed) &&
        (proposed.category === 'gym_youth' || !isAdultPtEligible(dob, proposed.startDate))) return;
    set((s) => ({
      personalTraining: s.personalTraining.map((pt) => {
        if (pt.id !== id) return pt;
        const nextTotal = patch.totalSessions !== undefined ? Math.max(1, patch.totalSessions) : pt.totalSessions;
        const nextCompleted = Math.min(pt.completedSessions, nextTotal);
        const nextStatus =
          patch.status ??
          (pt.status === 'cancelled'
            ? 'cancelled'
            : nextCompleted >= nextTotal
              ? 'completed'
              : 'active');
        return {
          ...pt,
          ...patch,
          totalSessions: nextTotal,
          completedSessions: nextCompleted,
          priceKwd: patch.priceKwd !== undefined ? roundKwd(patch.priceKwd) : pt.priceKwd,
          walkInPhone: patch.walkInPhone ? normalizeKuwaitPhone(patch.walkInPhone) : patch.walkInPhone,
          status: nextStatus,
        };
      }),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().personalTraining.find((pt) => pt.id === id);
      if (updated) oracleSync.savePtAssignment(updated);
    }
    saveFromState(get());
  },

  cancelPtPackage: (id) => {
    set((s) => ({
      personalTraining: s.personalTraining.map((pt) =>
        pt.id === id ? { ...pt, status: 'cancelled' } : pt
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().personalTraining.find((pt) => pt.id === id);
      if (updated) oracleSync.savePtAssignment(updated);
    }
    saveFromState(get());
  },

  deletePtPackage: (id) => {
    set((s) => ({
      personalTraining: s.personalTraining.filter((pt) => pt.id !== id),
      ptLogs: s.ptLogs.filter((l) => l.assignmentId !== id),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deletePtAssignment(id);
    saveFromState(get());
  },

  logPtSession: ({ assignmentId, notes }) => {
    const state = get();
    const target = state.personalTraining.find((p) => p.id === assignmentId);
    if (!target || target.status === 'cancelled' || target.completedSessions >= target.totalSessions) return;
    const nextCompleted = target.completedSessions + 1;
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const log: PtSessionLog = {
      id: `ptl-${crypto.randomUUID()}`,
      assignmentId,
      memberId: target.memberId,
      trainerId: target.trainerId,
      date: getKuwaitTodayIso(),
      time,
      notes: notes.trim() || 'Completed PT coaching session',
    };
    const member = state.members.find((m) => m.id === target.memberId);
    const trainer = state.staff.find((s) => s.id === target.trainerId);
    const notif = makeNotification({
      category: 'training',
      titleEn: 'PT Session Logged',
      titleAr: 'تم تسجيل جلسة تدريب شخصي',
      bodyEn: `${trainer?.fullNameEn ?? 'Coach'} logged session (${nextCompleted}/${target.totalSessions}) for ${member?.fullNameEn ?? 'Member'}.`,
      bodyAr: `سجّل ${trainer?.fullNameAr ?? 'المدرب'} جلسة (${nextCompleted}/${target.totalSessions}) للعضو ${member?.fullNameAr ?? ''}.`,
      targetSection: 'personal_training',
    });
    set({
      personalTraining: state.personalTraining.map((p) =>
        p.id === assignmentId
          ? {
              ...p,
              completedSessions: nextCompleted,
              status: nextCompleted >= p.totalSessions ? 'completed' : 'active',
            }
          : p
      ),
      ptLogs: [log, ...state.ptLogs],
      notifications: [notif, ...state.notifications].slice(0, 20),
    });
    if (get().oracleMode === 'oracle-live') {
      const updatedPt = get().personalTraining.find((p) => p.id === assignmentId);
      if (updatedPt) oracleSync.savePtAssignment(updatedPt);
      oracleSync.savePtLog(log);
    }
    saveFromState(get());
  },

  updatePtSessionLog: (logId, patch) => {
    set((s) => ({
      ptLogs: s.ptLogs.map((l) => (l.id === logId ? { ...l, ...patch } : l)),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().ptLogs.find((l) => l.id === logId);
      if (updated) oracleSync.savePtLog(updated);
    }
    saveFromState(get());
  },

  deletePtSessionLog: (logId) => {
    const targetLog = get().ptLogs.find((l) => l.id === logId);
    set((s) => recomputePtAfterLogDelete(s.personalTraining, s.ptLogs, logId));
    if (get().oracleMode === 'oracle-live') {
      oracleSync.deletePtLog(logId);
      if (targetLog) {
        const updatedPt = get().personalTraining.find((p) => p.id === targetLog.assignmentId);
        if (updatedPt) oracleSync.savePtAssignment(updatedPt);
      }
    }
    saveFromState(get());
  },

  setLockerSize: async (id, size) => {
    const state = get();
    const locker = state.lockers.find((entry) => entry.id === id);
    if (!locker || locker.status === 'occupied') return { ok: false, error: 'Only an unbooked locker can change size.' };
    if (!['master_key', 'admin', 'manager'].includes(state.auth.role)) return { ok: false, error: 'A manager must set the locker size.' };
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.updateLockerSize(id, size);
      if (!result.ok || generation !== authGeneration) return { ok: false, error: result.message || 'Locker size could not be saved.' };
    } else if (!allowStandaloneDemo) {
      return { ok: false, error: 'Locker service unavailable.' };
    }
    set((current) => ({ lockers: current.lockers.map((entry) => entry.id === id ? { ...entry, size } : entry) }));
    saveFromState(get());
    return { ok: true };
  },

  addLocker: async (data) => {
    const lockerNumber = data.lockerNumber.trim().toUpperCase();
    if (get().lockers.some((locker) => locker.lockerNumber.trim().toUpperCase() === lockerNumber)) {
      return { ok: false, error: 'This locker number already exists.' };
    }
    const locker: LockerUnit = { ...data, id: `loc-${crypto.randomUUID()}`, lockerNumber, status: 'available' };
    if (get().oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.saveLocker(locker);
      if (generation !== authGeneration || !result.ok) {
        return { ok: false, error: result.message ?? 'Locker could not be saved.' };
      }
    } else if (!allowStandaloneDemo) {
      return { ok: false, error: 'Locker service unavailable.' };
    }
    set((state) => ({ lockers: [...state.lockers, locker] }));
    saveFromState(get());
    return { ok: true };
  },

  addLockersBulk: async (input) => {
    const state = get();
    const preview = generateBulkLockers({
      ...input, existingNumbers: state.lockers.map((locker) => locker.lockerNumber),
    });
    if (preview.error || preview.lockers.length === 0) {
      return { addedCount: 0, skippedExisting: preview.skippedExisting, error: preview.error };
    }
    let added = preview.lockers;
    let skippedExisting = preview.skippedExisting;
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.saveLockersBulk(preview.lockers);
      if (generation !== authGeneration || !result.ok || !result.data) {
        return { addedCount: 0, skippedExisting, error: result.message ?? 'Locker batch could not be saved.' };
      }
      added = result.data;
      const addedNumbers = new Set(added.map((locker) => locker.lockerNumber));
      skippedExisting = [...skippedExisting, ...preview.lockers
        .filter((locker) => !addedNumbers.has(locker.lockerNumber)).map((locker) => locker.lockerNumber)];
    } else if (!allowStandaloneDemo) {
      return { addedCount: 0, skippedExisting, error: 'Locker service unavailable.' };
    }
    set((current) => {
      const existing = new Set(current.lockers.map((locker) => locker.lockerNumber.toUpperCase()));
      return { lockers: [...current.lockers, ...added.filter((locker) => !existing.has(locker.lockerNumber))] };
    });
    saveFromState(get());
    return { addedCount: added.length, skippedExisting };
  },

  releaseLocker: async (booking) => {
    const state = get();
    const lockerId = booking.id;
    const target = state.lockers.find((l) => l.id === lockerId);
    if (!target || target.status !== 'occupied' || !target.assignedMemberId ||
        target.assignedMemberId !== booking.assignedMemberId || target.receiptId !== booking.receiptId) {
      return { ok: false, error: 'This locker has no current booking.' };
    }
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.releaseLocker(lockerId, target.assignedMemberId, target.receiptId ?? null);
      if (generation !== authGeneration || !result.ok || !result.data) {
        return { ok: false, error: result.message ?? 'Locker release could not be saved.' };
      }
      const { locker, assignment } = result.data;
      set((s) => ({
        lockers: s.lockers.map((item) => item.id === locker.id ? locker : item),
        lockerAssignments: assignment && !s.lockerAssignments.some((item) => item.id === assignment.id)
          ? [assignment, ...s.lockerAssignments] : s.lockerAssignments,
      }));
      return { ok: true };
    }
    if (!allowStandaloneDemo) return { ok: false, error: 'Locker service unavailable.' };
    const prevMember = target?.assignedMemberId
      ? state.members.find((m) => m.id === target.assignedMemberId)
      : undefined;
    const releaseRecord: LockerAssignmentRecord | null = target
      ? {
          id: `lasgn-rel-${crypto.randomUUID()}`,
          lockerId: target.id,
          lockerNumber: target.lockerNumber,
          zone: target.zone || 'Men Section',
          gender: 'men',
          memberId: prevMember?.id || target.assignedMemberId || '',
          memberCode: prevMember?.memberCode || '',
          memberNameEn: prevMember?.fullNameEn || 'Released',
          memberNameAr: prevMember?.fullNameAr || 'تم الإخلاء',
          planId: target.planId,
          planNameEn: target.planNameEn || 'Released Locker',
          planNameAr: target.planNameAr || 'إخلاء خزانة',
          startDate: target.startDate || getKuwaitTodayIso(),
          endDate: target.endDate || getKuwaitTodayIso(),
          feeKwd: 0,
          discountKwd: 0,
          paidKwd: 0,
          paymentMethodLabelEn: 'N/A',
          paymentMethodLabelAr: '—',
          receiptId: target.receiptId,
          receiptNumber: target.receiptNumber,
          action: 'released',
          performedByName: state.auth.displayNameEn,
          performedByRole: state.auth.role,
          timestamp: new Date().toISOString(),
        }
      : null;

    set((s) => ({
      lockers: s.lockers.map((l) =>
        l.id === lockerId
          ? {
              ...l,
              status: 'available',
              assignedMemberId: undefined,
              startDate: undefined,
              endDate: undefined,
              planId: undefined,
              planNameEn: undefined,
              planNameAr: undefined,
              receiptId: undefined,
              receiptNumber: undefined,
            }
          : l
      ),
      lockerAssignments: releaseRecord
        ? [releaseRecord, ...s.lockerAssignments]
        : s.lockerAssignments,
    }));
    if (target) {
      get().recordStaffActivity({
        module: 'lockers',
        action: 'LOCKER_RELEASED',
        targetType: 'locker',
        targetId: target.id,
        targetLabel: `Locker ${target.lockerNumber}`,
        result: 'success',
        beforeSummary: prevMember ? `Occupied by ${prevMember.fullNameEn}` : 'Occupied',
        afterSummary: 'Available',
        details: `Released locker ${target.lockerNumber}`,
      });
    }
    saveFromState(get());
    return { ok: true };
  },

  toggleLockerMaintenance: async (lockerId) => {
    const state = get();
    const target = state.lockers.find((l) => l.id === lockerId);
    if (!target || target.status === 'occupied') {
      return { ok: false, error: 'Release the current booking first.' };
    }
    const goingAvailable = target.status === 'maintenance';
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.saveLocker({ ...target, status: goingAvailable ? 'available' : 'maintenance' });
      if (generation !== authGeneration || !result.ok) {
        return { ok: false, error: result.message ?? 'Locker change could not be saved.' };
      }
    } else if (!allowStandaloneDemo) {
      return { ok: false, error: 'Locker service unavailable.' };
    }
    const maintRecord: LockerAssignmentRecord | null = target
      ? {
          id: `lasgn-mnt-${crypto.randomUUID()}`,
          lockerId: target.id,
          lockerNumber: target.lockerNumber,
          zone: target.zone || 'Men Section',
          gender: 'men',
          memberId: '',
          memberCode: '',
          memberNameEn: goingAvailable ? 'Returned to Service' : 'Placed in Maintenance',
          memberNameAr: goingAvailable ? 'إعادة للخدمة' : 'قيد الصيانة',
          planNameEn: goingAvailable ? 'Maintenance Cleared' : 'Maintenance Mode',
          planNameAr: goingAvailable ? 'انتهاء الصيانة' : 'وضع الصيانة',
          startDate: getKuwaitTodayIso(),
          endDate: getKuwaitTodayIso(),
          feeKwd: 0,
          discountKwd: 0,
          paidKwd: 0,
          paymentMethodLabelEn: 'N/A',
          paymentMethodLabelAr: '—',
          action: 'maintenance',
          performedByName: state.auth.displayNameEn,
          performedByRole: state.auth.role,
          timestamp: new Date().toISOString(),
        }
      : null;

    set((s) => ({
      lockers: s.lockers.map((l) => {
        if (l.id !== lockerId) return l;
        if (l.status === 'maintenance') {
          return { ...l, status: 'available' };
        }
        return {
          ...l,
          status: 'maintenance',
          assignedMemberId: undefined,
          startDate: undefined,
          endDate: undefined,
          planId: undefined,
          planNameEn: undefined,
          planNameAr: undefined,
          receiptId: undefined,
          receiptNumber: undefined,
        };
      }),
      lockerAssignments: maintRecord ? [maintRecord, ...s.lockerAssignments] : s.lockerAssignments,
    }));
    if (target) {
      get().recordStaffActivity({
        module: 'lockers',
        action: goingAvailable ? 'LOCKER_RETURNED_TO_SERVICE' : 'LOCKER_MAINTENANCE_SET',
        targetType: 'locker',
        targetId: target.id,
        targetLabel: `Locker ${target.lockerNumber}`,
        result: 'success',
        beforeSummary: `Status: ${target.status}`,
        afterSummary: `Status: ${goingAvailable ? 'available' : 'maintenance'}`,
        details: `${goingAvailable ? 'Returned' : 'Moved'} locker ${target.lockerNumber} ${goingAvailable ? 'to service' : 'to maintenance'}`,
      });
    }
    saveFromState(get());
    return { ok: true };
  },

  deleteLockers: async (ids) => {
    const state = get();
    const failed = { ok: false, removed: [] as string[] };
    if (!['master_key', 'admin', 'manager'].includes(state.auth.role)) {
      return { ...failed, error: 'A manager must delete lockers.' };
    }
    const requested = new Set(ids);
    if (!requested.size || requested.size > 1000) return { ...failed, error: 'Select between 1 and 1,000 lockers.' };
    let removed = state.lockers.filter((locker) => requested.has(locker.id) && locker.status !== 'occupied')
      .map((locker) => locker.id);
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const response = await oracleSync.deleteLockers([...requested]);
      if (!response.ok || !response.data || generation !== authGeneration) {
        return { ...failed, error: response.message || 'Lockers could not be removed.' };
      }
      removed = response.data;
    } else if (!allowStandaloneDemo) {
      return { ...failed, error: 'Locker service unavailable.' };
    }
    const deleted = new Set(removed);
    set((current) => ({ lockers: current.lockers.filter((locker) => !deleted.has(locker.id)) }));
    saveFromState(get());
    return { ok: true, removed };
  },

  addAcademyProgram: (data) => {
    const state = get();
    const {
      initialMemberId,
      issueReceipt = Boolean(initialMemberId),
      format: requestedFormat,
      remarks: requestedRemarks,
      ...progFields
    } = data;

    const feeKwd = roundKwd(Math.max(0, progFields.feeKwd));
    const paymentBreakdown = progFields.paymentBreakdown
      ? normalizePaymentBreakdown(progFields.paymentBreakdown)
      : getDefaultPaymentBreakdown(progFields.paymentMethod ?? 'knet', feeKwd);
    const paymentMethod =
      progFields.paymentMethod ?? inferPaymentMethodFromBreakdown(paymentBreakdown);

    const enrolledMember = initialMemberId
      ? state.members.find((m) => m.id === initialMemberId)
      : undefined;

    if (initialMemberId && (!enrolledMember || !canEnrollInAcademy(progFields, enrolledMember))) return null;

    let generatedReceipt: Receipt | undefined;
    const programId = `aca-${crypto.randomUUID()}`;

    if (enrolledMember && issueReceipt && feeKwd > 0) {
      const receiptId = `rec-aca-${crypto.randomUUID()}`;
      const receiptNumber = getNextNumericCode(
        state.receipts.map((r) => r.receiptNumber),
        10001
      );
      generatedReceipt = {
        id: receiptId,
        receiptNumber,
        createdAt: new Date().toISOString(),
        memberId: enrolledMember.id,
        memberCode: enrolledMember.memberCode,
        memberNameEn: enrolledMember.fullNameEn,
        memberNameAr: enrolledMember.fullNameAr,
        memberPhone: enrolledMember.phone,
        memberGender: enrolledMember.gender,
        membershipStartDate: getKuwaitTodayIso(),
        items: [
          {
            id: `li-aca-${crypto.randomUUID()}`,
            category: 'academy',
            descriptionEn: `${progFields.nameEn} (${progFields.discipline})`,
            descriptionAr: `${progFields.nameAr} (${progFields.discipline})`,
            quantity: 1,
            unitPriceKwd: feeKwd,
          },
        ],
        subtotalKwd: feeKwd,
        discountKwd: 0,
        discountReason: '',
        remarks: requestedRemarks?.trim() || undefined,
        taxRatePercent: 0,
        taxAmountKwd: 0,
        lockerDepositKwd: 0,
        grandTotalKwd: feeKwd,
        paidAmountKwd: feeKwd,
        paymentMethod,
        paymentBreakdown,
        status: 'PAID',
        format: requestedFormat ?? state.settings.defaultReceiptFormat ?? '80mm',
        purpose: 'academy_program',
        linkedEntityId: programId,
        createdByRole: state.auth.role,
        createdByName: state.auth.displayNameEn,
        gymSnapshot: extractSnapshot(state.settings),
      };
    }

    const program: AcademyProgram = {
      ...progFields,
      ageGroup: academyAgeGroup(progFields),
      feeKwd,
      paymentMethod,
      paymentBreakdown,
      receiptId: generatedReceipt?.id ?? progFields.receiptId,
      id: programId,
      enrolledMemberIds: enrolledMember ? [enrolledMember.id] : [],
      isActive: true,
    };

    set((s) => ({
      academyPrograms: [program, ...s.academyPrograms],
      receipts: generatedReceipt ? [generatedReceipt, ...s.receipts] : s.receipts,
    }));
    if (get().oracleMode === 'oracle-live') {
      oracleSync.saveAcademyProgram(program);
      if (generatedReceipt) oracleSync.saveReceipt(generatedReceipt);
    }
    saveFromState(get());
    return { program, receipt: generatedReceipt };
  },

  updateAcademyProgram: (id, patch) => {
    set((s) => ({
      academyPrograms: s.academyPrograms.map((p) => {
        if (p.id !== id) return p;
        const nextFee = patch.feeKwd !== undefined ? roundKwd(patch.feeKwd) : p.feeKwd;
        const nextBreakdown = patch.paymentBreakdown
          ? normalizePaymentBreakdown(patch.paymentBreakdown)
          : patch.paymentMethod && patch.paymentMethod !== 'split'
            ? getDefaultPaymentBreakdown(patch.paymentMethod, nextFee)
            : p.paymentBreakdown;
        const nextMethod =
          patch.paymentMethod ??
          (nextBreakdown ? inferPaymentMethodFromBreakdown(nextBreakdown) : p.paymentMethod);
        return {
          ...p,
          ...patch,
          ageGroup: academyAgeGroup({ ...p, ...patch }),
          feeKwd: nextFee,
          paymentMethod: nextMethod,
          paymentBreakdown: nextBreakdown,
        };
      }),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().academyPrograms.find((p) => p.id === id);
      if (updated) oracleSync.saveAcademyProgram(updated);
    }
    saveFromState(get());
  },

  toggleAcademyProgramActive: (id) => {
    set((s) => ({
      academyPrograms: s.academyPrograms.map((p) =>
        p.id === id ? { ...p, isActive: !p.isActive } : p
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().academyPrograms.find((p) => p.id === id);
      if (updated) oracleSync.saveAcademyProgram(updated);
    }
    saveFromState(get());
  },

  deleteAcademyProgram: (id) => {
    set((s) => ({
      academyPrograms: s.academyPrograms.filter((p) => p.id !== id),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteAcademyProgram(id);
    saveFromState(get());
  },

  toggleMemberAcademyEnrollment: (programId, memberId) => {
    const member = get().members.find((entry) => entry.id === memberId);
    set((s) => ({
      academyPrograms: s.academyPrograms.map((prog) => {
        if (prog.id !== programId) return prog;
        const exists = prog.enrolledMemberIds.includes(memberId);
        if (exists) {
          return {
            ...prog,
            enrolledMemberIds: prog.enrolledMemberIds.filter((id) => id !== memberId),
          };
        }
        if (!prog.isActive || !member || !canEnrollInAcademy(prog, member) || prog.enrolledMemberIds.length >= prog.capacity) {
          return prog;
        }
        return {
          ...prog,
          enrolledMemberIds: [...prog.enrolledMemberIds, memberId],
        };
      }),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().academyPrograms.find((p) => p.id === programId);
      if (updated) oracleSync.saveAcademyProgram(updated);
    }
    saveFromState(get());
  },

  issueAcademyReceipt: (programId, memberId, options) => {
    const state = get();
    const prog = state.academyPrograms.find((p) => p.id === programId);
    const member = state.members.find((m) => m.id === memberId);
    if (!prog || !member || !prog.isActive || !canEnrollInAcademy(prog, member)) return null;

    const existing = state.receipts.find((receipt) => receipt.purpose === 'academy_program' &&
      receipt.linkedEntityId === programId && receipt.memberId === memberId && receipt.status === 'PAID');
    if (existing) {
      if (!prog.enrolledMemberIds.includes(memberId) && prog.enrolledMemberIds.length < prog.capacity) {
        get().toggleMemberAcademyEnrollment(programId, memberId);
      }
      return existing;
    }
    if (!prog.enrolledMemberIds.includes(memberId) && prog.enrolledMemberIds.length >= prog.capacity) return null;

    const feeKwd = roundKwd(Math.max(0, prog.feeKwd));
    const paymentBreakdown = options?.paymentBreakdown
      ? normalizePaymentBreakdown(options.paymentBreakdown)
      : prog.paymentBreakdown
        ? normalizePaymentBreakdown(prog.paymentBreakdown)
        : getDefaultPaymentBreakdown(options?.paymentMethod ?? prog.paymentMethod ?? 'knet', feeKwd);
    const paymentMethod =
      options?.paymentMethod ??
      prog.paymentMethod ??
      inferPaymentMethodFromBreakdown(paymentBreakdown);

    const receiptId = `rec-aca-${crypto.randomUUID()}`;
    const receiptNumber = getNextNumericCode(
      state.receipts.map((r) => r.receiptNumber),
      10001
    );
    const receipt: Receipt = {
      id: receiptId,
      receiptNumber,
      createdAt: new Date().toISOString(),
      memberId: member.id,
      memberCode: member.memberCode,
      memberNameEn: member.fullNameEn,
      memberNameAr: member.fullNameAr,
      memberPhone: member.phone,
      memberGender: member.gender,
      membershipStartDate: getKuwaitTodayIso(),
      items: [
        {
          id: `li-aca-${crypto.randomUUID()}`,
          category: 'academy',
          descriptionEn: `${prog.nameEn} (${prog.discipline})`,
          descriptionAr: `${prog.nameAr} (${prog.discipline})`,
          quantity: 1,
          unitPriceKwd: feeKwd,
        },
      ],
      subtotalKwd: feeKwd,
      discountKwd: 0,
      discountReason: '',
      remarks: options?.remarks?.trim() || undefined,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: feeKwd,
      paidAmountKwd: feeKwd,
      paymentMethod,
      paymentBreakdown,
      status: 'PAID',
      format: options?.format ?? state.settings.defaultReceiptFormat ?? '80mm',
      purpose: 'academy_program',
      linkedEntityId: prog.id,
      createdByRole: state.auth.role,
      createdByName: state.auth.displayNameEn,
      gymSnapshot: extractSnapshot(state.settings),
    };

    const enrolledAlready = prog.enrolledMemberIds.includes(member.id);
    const nextEnrolled =
      !enrolledAlready && prog.enrolledMemberIds.length < prog.capacity
        ? [...prog.enrolledMemberIds, member.id]
        : prog.enrolledMemberIds;

    set((s) => ({
      academyPrograms: s.academyPrograms.map((p) =>
        p.id === programId
          ? {
              ...p,
              enrolledMemberIds: nextEnrolled,
              paymentMethod,
              paymentBreakdown,
              receiptId,
            }
          : p
      ),
      receipts: [receipt, ...s.receipts],
    }));

    if (get().oracleMode === 'oracle-live') {
      const updated = get().academyPrograms.find((p) => p.id === programId);
      if (updated) oracleSync.saveAcademyProgram(updated);
      oracleSync.saveReceipt(receipt);
    }
    saveFromState(get());
    return receipt;
  },

  registerDailyVisitor: (data) => {
    const state = get();
    const now = new Date();
    const checkInTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const planMeta = DAILY_VISITOR_PLANS[data.passPlan] ?? DAILY_VISITOR_PLANS['1_day'];
    const passType: VisitorPassType =
      data.passType ?? (data.passPlan === 'visit_5' || data.passPlan === 'visit_10' ? 'visit_count' : 'time_based');
    const totalVisits =
      passType === 'visit_count'
        ? data.totalVisits ?? (data.passPlan === 'visit_10' ? 10 : 5)
        : undefined;
    const todayIso = getKuwaitTodayIso();
    const passFeeKwd = roundKwd(data.passFeeKwd ?? planMeta.feeKwd);
    const validUntilDate = computeVisitorValidUntil(todayIso, planMeta.id);
    const visitorCode = getNextNumericCode(
      state.dailyVisitors.map((v) => v.visitorCode),
      2001
    );
    const paymentBreakdown = data.paymentBreakdown
      ? normalizePaymentBreakdown(data.paymentBreakdown)
      : getDefaultPaymentBreakdown(data.paymentMethod ?? 'knet', passFeeKwd);
    const paymentMethod = data.paymentMethod ?? inferPaymentMethodFromBreakdown(paymentBreakdown);
    const visitorId = `vis-${crypto.randomUUID()}`;
    const receiptId = `rec-vis-${crypto.randomUUID()}`;
    const receiptNumber = getNextNumericCode(
      state.receipts.map((r) => r.receiptNumber),
      10001
    );

    const visitor: DailyVisitor = {
      id: visitorId,
      visitorCode,
      fullNameEn: data.fullNameEn.trim(),
      fullNameAr: data.fullNameAr.trim() || data.fullNameEn.trim(),
      phone: normalizeKuwaitPhone(data.phone),
      civilId: normalizeCivilIdInput(data.civilId),
      gender: data.gender,
      visitDate: todayIso,
      validUntilDate,
      passType,
      passPlan: planMeta.id,
      totalVisits,
      usedVisits: passType === 'visit_count' ? 1 : undefined,
      checkInTime,
      passFeeKwd,
      paymentMethod,
      paymentBreakdown,
      receiptId,
      purposeEn: data.purposeEn.trim() || planMeta.labelEn,
      purposeAr: data.purposeAr.trim() || planMeta.labelAr,
      status: 'active',
    };

    const visitorReceipt: Receipt = {
      id: receiptId,
      receiptNumber,
      createdAt: new Date().toISOString(),
      memberId: '',
      visitorId,
      memberNameEn: visitor.fullNameEn,
      memberNameAr: visitor.fullNameAr,
      memberCode: visitor.visitorCode,
      memberPhone: visitor.phone,
      memberGender: visitor.gender,
      membershipStartDate: todayIso,
      membershipEndDate: validUntilDate,
      items: [
        {
          id: `li-vis-${crypto.randomUUID()}`,
          category: 'admission_fee',
          descriptionEn: `Visitor Pass — ${planMeta.labelEn}`,
          descriptionAr: `تذكرة زائر — ${planMeta.labelAr}`,
          quantity: 1,
          unitPriceKwd: passFeeKwd,
        },
      ],
      subtotalKwd: passFeeKwd,
      discountKwd: 0,
      remarks: data.remarks?.trim() || undefined,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: 0,
      grandTotalKwd: passFeeKwd,
      paidAmountKwd: passFeeKwd,
      paymentMethod,
      paymentMethodId: data.paymentMethodId,
      paymentMethodLabelEn: data.paymentMethodLabelEn,
      paymentMethodLabelAr: data.paymentMethodLabelAr,
      paymentBreakdown,
      status: 'PAID',
      format: data.format ?? state.settings.defaultReceiptFormat ?? '80mm',
      purpose: 'visitor_pass',
      linkedEntityId: visitorId,
      createdByRole: state.auth.role,
      createdByName: state.auth.displayNameEn,
      gymSnapshot: extractSnapshot(state.settings),
    };

    const notif = makeNotification({
      category: 'attendance',
      titleEn: 'Daily Visitor Checked In',
      titleAr: 'تسجيل دخول زائر يومي',
      bodyEn: `${visitor.fullNameEn} (${visitor.visitorCode}) · ${planMeta.labelEn} · KD ${passFeeKwd.toFixed(3)}`,
      bodyAr: `تم تسجيل دخول الزائر ${visitor.fullNameAr} (${visitor.visitorCode}) · ${planMeta.labelAr}.`,
      targetSection: 'visitors',
    });
    set({
      dailyVisitors: [visitor, ...state.dailyVisitors],
      receipts: [visitorReceipt, ...state.receipts],
      notifications: [notif, ...state.notifications].slice(0, 20),
    });
    get().recordStaffActivity({
      module: 'visitors',
      action: 'VISITOR_REGISTERED',
      targetType: 'visitor',
      targetId: visitor.id,
      targetLabel: `${visitor.fullNameEn} (#${visitor.visitorCode})`,
      result: 'success',
      afterSummary: `${planMeta.labelEn} · Valid ${todayIso} → ${validUntilDate} · KD ${passFeeKwd.toFixed(3)}`,
      details: `Registered visitor ${visitor.fullNameEn} on ${planMeta.labelEn} (Receipt #${receiptNumber})`,
    });
    if (get().oracleMode === 'oracle-live') {
      void oracleSync.saveVisitor(visitor).then(() => {
        oracleSync.saveReceipt(visitorReceipt);
      });
    }
    saveFromState(get());
    return visitor;
  },

  updateDailyVisitor: (id, patch) => {
    set((s) => ({
      dailyVisitors: s.dailyVisitors.map((v) =>
        v.id === id
          ? {
              ...v,
              ...patch,
              phone: patch.phone ? normalizeKuwaitPhone(patch.phone) : v.phone,
              passFeeKwd: patch.passFeeKwd !== undefined ? roundKwd(patch.passFeeKwd) : v.passFeeKwd,
            }
          : v
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().dailyVisitors.find((v) => v.id === id);
      if (updated) oracleSync.saveVisitor(updated);
    }
    saveFromState(get());
  },

  checkOutVisitor: (visitorId) => {
    const now = new Date();
    const checkOutTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    set((s) => ({
      dailyVisitors: s.dailyVisitors.map((v) =>
        v.id === visitorId ? { ...v, checkOutTime, status: 'checked_out' } : v
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().dailyVisitors.find((v) => v.id === visitorId);
      if (updated) oracleSync.saveVisitor(updated);
    }
    saveFromState(get());
  },

  cancelDailyVisitor: (visitorId) => {
    set((s) => ({
      dailyVisitors: s.dailyVisitors.map((v) =>
        v.id === visitorId ? { ...v, status: 'cancelled' } : v
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().dailyVisitors.find((v) => v.id === visitorId);
      if (updated) oracleSync.saveVisitor(updated);
    }
    saveFromState(get());
  },

  deleteDailyVisitor: (visitorId) => {
    set((s) => ({
      dailyVisitors: s.dailyVisitors.filter((v) => v.id !== visitorId),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteVisitor(visitorId);
    saveFromState(get());
  },

  convertVisitorToMember: async (visitorId, planId, options) => {
    const state = get();
    const visitor = state.dailyVisitors.find((v) => v.id === visitorId);
    if (!visitor || !planId || !planId.trim()) return null;

    // Idempotent guard: repeat conversion returns existing linked member & receipt without duplicating
    if (visitor.convertedMemberId) {
      const existingMember = state.members.find((m) => m.id === visitor.convertedMemberId);
      const existingReceipt = visitor.conversionReceiptId
        ? state.receipts.find((r) => r.id === visitor.conversionReceiptId)
        : undefined;
      if (existingMember) {
        return { member: existingMember, receipt: existingReceipt, alreadyConverted: true };
      }
      return null;
    }

    const plan = state.plans.find((p) => p.id === planId);
    if (!plan) return null;

    const todayIso = getKuwaitTodayIso();
    const preview = previewVisitorConversion({
      visitor,
      newPlan: plan,
      conversionDateIso: todayIso,
      members: state.members,
      discountKwd: options?.discountKwd ?? 0,
    });

    const timestamp = new Date().toISOString();
    let targetMember: Member;

    const resolvedNameEn = options?.fullNameEn?.trim() || visitor.fullNameEn;
    const resolvedNameAr = options?.fullNameAr?.trim() || visitor.fullNameAr || resolvedNameEn;
    const resolvedPhone = options?.phone?.trim() ? normalizeKuwaitPhone(options.phone) : visitor.phone;
    const resolvedCivilId = options?.civilId?.trim() ? normalizeCivilIdInput(options.civilId) : visitor.civilId;
    const resolvedDob = options?.dob?.trim() || undefined;
    const resolvedOccupation = options?.occupation?.trim() || undefined;
    const resolvedAddress = options?.address?.trim() || 'Kuwait';
    const resolvedNationality = options?.nationality?.trim() || 'Kuwaiti';
    const resolvedEmergencyContact = options?.emergencyContact?.trim()
      ? normalizeKuwaitPhone(options.emergencyContact)
      : resolvedPhone;
    const resolvedReferralSource = options?.referralSource ?? 'walk_in';
    const resolvedReferralDetails = options?.referralDetails?.trim() || undefined;

    if (preview.matchedExistingMember) {
      // Link to existing member instead of creating a duplicate
      const existing = preview.matchedExistingMember;
      targetMember = {
        ...existing,
        fullNameEn: resolvedNameEn,
        fullNameAr: resolvedNameAr,
        phone: resolvedPhone,
        civilId: resolvedCivilId || existing.civilId,
        dob: resolvedDob ?? existing.dob,
        occupation: resolvedOccupation ?? existing.occupation,
        address: options?.address?.trim() || existing.address,
        nationality: options?.nationality?.trim() || existing.nationality,
        gender: 'men',
        emergencyContact: options?.emergencyContact?.trim()
          ? normalizeKuwaitPhone(options.emergencyContact)
          : existing.emergencyContact,
        assignedTrainerId:
          options?.assignedTrainerId !== undefined
            ? options.assignedTrainerId || undefined
            : existing.assignedTrainerId,
        photoUrl: options?.photoUrl !== undefined ? options.photoUrl || undefined : existing.photoUrl,
        civilIdPhotoUrl:
          options?.civilIdPhotoUrl !== undefined
            ? options.civilIdPhotoUrl || undefined
            : existing.civilIdPhotoUrl,
        referralSource: options?.referralSource ?? existing.referralSource,
        referralDetails: resolvedReferralDetails ?? existing.referralDetails,
        planId: plan.id,
        startDate: preview.profileStartDate,
        endDate: preview.finalExpiryDate,
        status: 'active',
        frozenAt: undefined,
        sourceVisitorId: visitor.id,
        remainingVisits:
          preview.passType === 'visit_count'
            ? (existing.remainingVisits ?? 0) + preview.remainingVisits
            : existing.remainingVisits,
        gateSyncPending: true,
        gateSyncStatus: 'pending',
        gateSyncVersion: (existing.gateSyncVersion ?? 0) + 1,
      };
      set((s) => ({
        members: s.members.map((m) => (m.id === existing.id ? targetMember : m)),
      }));
    } else {
      const created = await state.addMember({
        fullNameEn: resolvedNameEn,
        fullNameAr: resolvedNameAr,
        phone: resolvedPhone,
        civilId: resolvedCivilId,
        dob: resolvedDob,
        occupation: resolvedOccupation,
        address: resolvedAddress,
        nationality: resolvedNationality,
        gender: 'men',
        emergencyContact: resolvedEmergencyContact,
        assignedTrainerId: options?.assignedTrainerId || undefined,
        photoUrl: options?.photoUrl || undefined,
        civilIdPhotoUrl: options?.civilIdPhotoUrl || undefined,
        referralSource: resolvedReferralSource,
        referralDetails: resolvedReferralDetails,
        planId: plan.id,
        startDate: preview.profileStartDate,
        endDate: preview.finalExpiryDate,
        sourceVisitorId: visitor.id,
        remainingVisits: preview.passType === 'visit_count' ? preview.remainingVisits : undefined,
        gateSyncPending: true,
        gateSyncStatus: 'pending',
        gateSyncVersion: 1,
      });
      if (!created) return null;
      targetMember = created;
    }

    // Charge ONLY for the newly purchased plan; original visitor pass stays in Daily Visitors
    let issuedReceipt: Receipt | undefined;
    if (options?.issueReceipt !== false) {
      issuedReceipt =
        get().createReceipt({
          memberId: targetMember.id,
          membershipStartDate: preview.newPlanStartDate,
          membershipEndDate: preview.finalExpiryDate,
          discountKwd: options?.discountKwd ?? 0,
          remarks: options?.remarks,
          purpose: 'membership',
          linkedEntityId: targetMember.id,
          idempotencyKey: `vis-conv-${visitor.id}-${plan.id}`,
          items: [
            {
              id: `li-conv-${crypto.randomUUID()}`,
              category: 'membership',
              descriptionEn: `${plan.nameEn} (Visitor Conversion · ${preview.newPlanStartDate} → ${preview.finalExpiryDate})`,
              descriptionAr: `${plan.nameAr} (تحويل زائر · ${preview.newPlanStartDate} ← ${preview.finalExpiryDate})`,
              quantity: 1,
              unitPriceKwd: plan.priceKwd,
            },
          ],
          lockerDepositKwd: 0,
          paymentMethod: options?.paymentMethod ?? 'knet',
          paymentMethodId: options?.paymentMethodId,
          paymentMethodLabelEn: options?.paymentMethodLabelEn,
          paymentMethodLabelAr: options?.paymentMethodLabelAr,
          paymentBreakdown: options?.paymentBreakdown,
          format: options?.format ?? state.settings.defaultReceiptFormat ?? '80mm',
        }) ?? undefined;
    }

    const carryNote =
      preview.passType === 'visit_count'
        ? `Preserved ${preview.remainingVisits} remaining visit(s) from visitor pass #${visitor.visitorCode}.`
        : preview.isPassExpired
          ? `Converted expired visitor pass #${visitor.visitorCode} (${preview.originalStartDate} → ${preview.originalValidUntilDate}); 0 unused calendar days carried.`
          : `Preserved ${preview.remainingCalendarDays} unused calendar day(s) from visitor pass #${visitor.visitorCode} (${preview.originalStartDate} → ${preview.originalValidUntilDate}); ${preview.totalContinuousDays} total continuous covered days.`;

    const currentMember = get().members.find((m) => m.id === targetMember.id) ?? targetMember;
    const baseHistory = ensureMemberPlanHistory(currentMember, get().plans, get().receipts);
    const convHistoryEntry: MembershipHistoryEntry = {
      id: `hist-vconv-${crypto.randomUUID()}`,
      memberId: currentMember.id,
      action: 'visitor_conversion',
      oldPlanId: visitor.passPlan,
      oldPlanNameEn: `Visitor Pass (${visitor.passPlan})`,
      oldPlanNameAr: `تذكرة زائر (${visitor.passPlan})`,
      oldStartDate: preview.originalStartDate,
      oldEndDate: preview.originalValidUntilDate,
      newPlanId: plan.id,
      newPlanNameEn: plan.nameEn,
      newPlanNameAr: plan.nameAr,
      newStartDate: preview.newPlanStartDate,
      newEndDate: preview.finalExpiryDate,
      durationLabelEn:
        preview.passType === 'time_based'
          ? `${preview.totalContinuousDays} Continuous Days`
          : `${plan.durationDays} Days + ${preview.remainingVisits} Visits`,
      durationLabelAr:
        preview.passType === 'time_based'
          ? `${preview.totalContinuousDays} يوم متواصل`
          : `${plan.durationDays} يوم + ${preview.remainingVisits} زيارات`,
      bonusDaysIncluded: preview.remainingCalendarDays,
      grossKwd: plan.priceKwd,
      discountKwd: options?.discountKwd ?? 0,
      netKwd: preview.amountDueKwd,
      receiptId: issuedReceipt?.id,
      receiptNumber: issuedReceipt?.receiptNumber,
      performedByName: state.auth.displayNameEn,
      performedByRole: state.auth.role,
      timestamp,
      note: carryNote,
    };

    const finalMember: Member = {
      ...currentMember,
      startDate: preview.profileStartDate,
      endDate: preview.finalExpiryDate,
      sourceVisitorId: visitor.id,
      gateSyncPending: true,
      gateSyncStatus: 'pending',
      gateSyncVersion: (currentMember.gateSyncVersion ?? 0) + 1,
      planHistory: [...baseHistory, convHistoryEntry],
    };

    // Preserve original visitor attendance by adding a linked historical check-in if none exists
    const hasOriginalCheckIn = get().attendance.some(
      (a) =>
        a.memberId === finalMember.id &&
        a.date === visitor.visitDate &&
        a.sourceEventId === `vis-checkin-${visitor.id}`
    );
    const preservedAttendance: AttendanceRecord[] = hasOriginalCheckIn
      ? []
      : [
          {
            id: `att-vis-${visitor.id}`,
            sourceEventId: `vis-checkin-${visitor.id}`,
            memberId: finalMember.id,
            memberNameEn: finalMember.fullNameEn,
            memberNameAr: finalMember.fullNameAr,
            memberCode: finalMember.memberCode,
            memberPhone: finalMember.phone,
            gender: finalMember.gender,
            date: visitor.visitDate,
            checkInTime: `${visitor.checkInTime}:00`,
            checkOutTime: visitor.checkOutTime,
            membershipEndDate: finalMember.endDate,
            accessResult: 'granted',
            status: visitor.checkOutTime ? 'checked_out' : 'checked_in',
            verifiedBy: 'reception',
            gateDeviceName: 'Visitor Pass History',
          },
        ];

    set((s) => ({
      members: s.members.map((m) => (m.id === finalMember.id ? finalMember : m)),
      dailyVisitors: s.dailyVisitors.map((v) =>
        v.id === visitorId
          ? {
              ...v,
              fullNameEn: finalMember.fullNameEn,
              fullNameAr: finalMember.fullNameAr,
              phone: finalMember.phone,
              civilId: finalMember.civilId,
              gender: 'men',
              convertedMemberId: finalMember.id,
              convertedMemberCode: finalMember.memberCode,
              convertedAt: timestamp,
              conversionReceiptId: issuedReceipt?.id,
            }
          : v
      ),
      // Keep original visitor payment in Daily Visitors (purpose: 'visitor_pass'), link memberId for member profile history
      receipts: s.receipts.map((r) =>
        r.id === visitor.receiptId
          ? { ...r, memberId: finalMember.id, linkedEntityId: finalMember.id }
          : r
      ),
      attendance: [...preservedAttendance, ...s.attendance],
    }));

    get().recordStaffActivity({
      module: 'visitors',
      action: 'VISITOR_CONVERTED_TO_MEMBER',
      targetType: 'member',
      targetId: finalMember.id,
      targetLabel: `${finalMember.fullNameEn} (#${finalMember.memberCode})`,
      result: 'success',
      beforeSummary: `Visitor #${visitor.visitorCode} (${preview.originalStartDate} → ${preview.originalValidUntilDate})`,
      afterSummary: `Member #${finalMember.memberCode} (${preview.profileStartDate} → ${preview.finalExpiryDate})`,
      details: `${carryNote} Charged KD ${preview.amountDueKwd.toFixed(3)} for ${plan.nameEn}.`,
    });

    if (get().oracleMode === 'oracle-live') {
      const updatedVisitor = get().dailyVisitors.find((v) => v.id === visitorId);
      if (updatedVisitor) void oracleSync.saveVisitor(updatedVisitor);
      void oracleSync.saveMember(finalMember);
    }
    saveFromState(get());
    return { member: finalMember, receipt: issuedReceipt };
  },

  addStaff: (data) => {
    const state = get();
    const maxNum = state.staff.reduce((max, st) => {
      const n = Number(st.staffCode?.replace(/\D/g, '')) || 100;
      return Math.max(max, n);
    }, 100);
    const cleanCivil = data.civilId ? normalizeCivilIdInput(data.civilId) : undefined;
    const member: StaffMember = {
      ...data,
      staffCode: data.staffCode?.trim() || `STF-${maxNum + 1}`,
      civilId: cleanCivil || undefined,
      address: data.address?.trim() || state.settings.addressEn || 'Kuwait',
      phone: normalizeKuwaitPhone(data.phone),
      emergencyContact: normalizeKuwaitPhone(data.emergencyContact || data.phone),
      salaryKwd: roundKwd(data.salaryKwd),
      id: `staff-${crypto.randomUUID()}`,
    };
    set({ staff: [member, ...state.staff] });
    if (get().oracleMode === 'oracle-live') oracleSync.saveStaff(member);
    saveFromState(get());
  },

  updateStaff: (id, patch) => {
    set((s) => ({
      staff: s.staff.map((st) =>
        st.id === id
          ? {
              ...st,
              ...patch,
              phone: patch.phone ? normalizeKuwaitPhone(patch.phone) : st.phone,
              emergencyContact: patch.emergencyContact
                ? normalizeKuwaitPhone(patch.emergencyContact)
                : st.emergencyContact,
              salaryKwd: patch.salaryKwd !== undefined ? roundKwd(patch.salaryKwd) : st.salaryKwd,
            }
          : st
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().staff.find((st) => st.id === id);
      if (updated) oracleSync.saveStaff(updated);
    }
    saveFromState(get());
  },

  cancelStaff: (id) => {
    set((s) => ({
      staff: s.staff.map((st) =>
        st.id === id
          ? { ...st, status: st.status === 'inactive' ? 'active' : 'inactive' }
          : st
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().staff.find((st) => st.id === id);
      if (updated) oracleSync.saveStaff(updated);
    }
    saveFromState(get());
  },

  removeStaff: (id) => {
    set((s) => ({
      staff: s.staff.filter((st) => st.id !== id),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteStaff(id);
    saveFromState(get());
  },

  staffClockIn: async (staffId) => {
    const state = get();
    const st = state.staff.find((item) => item.id === staffId);
    if (!st) return { ok: false, message: 'Staff member not found' };

    const todayIso = getKuwaitTodayIso();
    const active = state.staffAttendance.find(
      (r) => r.staffId === staffId && r.date === todayIso && !r.logoutTime && r.status !== 'cancelled'
    );
    if (active) {
      return {
        ok: false,
        message:
          state.language === 'ar'
            ? `${st.fullNameAr} مسجل دخول بالفعل الساعة ${active.loginTime}`
            : `${st.fullNameEn} is already clocked in at ${active.loginTime}.`,
      };
    }

    const now = new Date();
    const loginTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const rec: StaffAttendanceRecord = {
      id: `satt-${crypto.randomUUID()}`,
      staffId: st.id,
      staffCode: st.staffCode,
      staffNameEn: st.fullNameEn,
      staffNameAr: st.fullNameAr,
      role: st.role,
      shiftType: st.shiftType,
      date: todayIso,
      loginTime,
      mealBreakType: st.shiftType === 'night' ? 'dinner' : 'lunch',
      status: 'active',
    };
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.saveStaffAttendance(rec);
      if (generation !== authGeneration || !result.ok) {
        return { ok: false, message: result.message ?? 'Staff check-in could not be saved.' };
      }
    } else if (!allowStandaloneDemo) {
      return { ok: false, message: 'Staff attendance service unavailable.' };
    }
    set((current) => ({ staffAttendance: [rec, ...current.staffAttendance] }));
    saveFromState(get());
    return {
      ok: true,
      message:
        state.language === 'ar'
          ? `تم تسجيل دخول ${st.fullNameAr} (${loginTime})`
          : `${st.fullNameEn} clocked in at ${loginTime}`,
    };
  },

  staffClockOut: (recordId) => {
    const record = get().staffAttendance.find((entry) => entry.id === recordId);
    if (!record || record.status !== 'active' || record.logoutTime) return;
    const now = new Date();
    const logoutTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    set((s) => ({
      staffAttendance: s.staffAttendance.map((r) =>
        r.id === recordId
          ? {
              ...r,
              logoutTime,
              status: 'completed',
              prayerBreakEnd: r.prayerBreakStart && !r.prayerBreakEnd ? logoutTime : r.prayerBreakEnd,
              mealBreakEnd: r.mealBreakStart && !r.mealBreakEnd ? logoutTime : r.mealBreakEnd,
            }
          : r
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().staffAttendance.find((r) => r.id === recordId);
      if (updated) oracleSync.saveStaffAttendance(updated);
    }
    saveFromState(get());
  },

  updateStaffAttendance: (recordId, patch) => {
    set((s) => ({
      staffAttendance: s.staffAttendance.map((r) =>
        r.id === recordId ? { ...r, ...patch } : r
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().staffAttendance.find((r) => r.id === recordId);
      if (updated) oracleSync.saveStaffAttendance(updated);
    }
    saveFromState(get());
  },

  cancelStaffAttendance: (recordId) => {
    set((s) => ({
      staffAttendance: s.staffAttendance.map((r) =>
        r.id === recordId ? { ...r, status: 'cancelled' } : r
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().staffAttendance.find((r) => r.id === recordId);
      if (updated) oracleSync.saveStaffAttendance(updated);
    }
    saveFromState(get());
  },

  deleteStaffAttendance: (recordId) => {
    set((s) => ({
      staffAttendance: s.staffAttendance.filter((r) => r.id !== recordId),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteStaffAttendance(recordId);
    saveFromState(get());
  },

  startStaffBreak: (recordId, breakType) => {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    set((s) => ({
      staffAttendance: s.staffAttendance.map((r) => {
        if (r.id !== recordId) return r;
        if (breakType === 'prayer') {
          return { ...r, prayerBreakStart: time, prayerBreakEnd: undefined };
        }
        return { ...r, mealBreakStart: time, mealBreakEnd: undefined };
      }),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().staffAttendance.find((r) => r.id === recordId);
      if (updated) oracleSync.saveStaffAttendance(updated);
    }
    saveFromState(get());
  },

  endStaffBreak: (recordId, breakType) => {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    set((s) => ({
      staffAttendance: s.staffAttendance.map((r) => {
        if (r.id !== recordId) return r;
        if (breakType === 'prayer') {
          return { ...r, prayerBreakEnd: time };
        }
        return { ...r, mealBreakEnd: time };
      }),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().staffAttendance.find((r) => r.id === recordId);
      if (updated) oracleSync.saveStaffAttendance(updated);
    }
    saveFromState(get());
  },

  addInventoryItem: async (data) => {
    const sku = data.sku.trim();
    if (get().inventory.some((item) => item.sku.trim().toUpperCase() === sku.toUpperCase())) {
      return { ok: false, error: 'This SKU already exists.' };
    }
    const item: InventoryItem = {
      ...data, sku, isActive: data.isActive ?? true,
      purchasePriceKwd: roundKwd(data.purchasePriceKwd ?? 0),
      sellingPriceKwd: roundKwd(data.sellingPriceKwd ?? 0),
      id: `inv-${crypto.randomUUID()}`,
    };
    if (get().oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.saveInventoryItem(item);
      if (generation !== authGeneration || !result.ok) {
        return { ok: false, error: result.message ?? 'Inventory item could not be saved.' };
      }
    } else if (!allowStandaloneDemo) {
      return { ok: false, error: 'Inventory service unavailable.' };
    }
    set((s) => ({ inventory: [item, ...s.inventory] }));
    get().recordStaffActivity({
      module: 'inventory', action: 'INVENTORY_ITEM_CREATED', targetType: 'inventory',
      targetId: item.id, targetLabel: `${item.nameEn} (SKU ${item.sku})`, result: 'success',
      afterSummary: `Qty: ${item.stock} · Threshold: ${item.lowStockThreshold}`,
      details: `Added inventory item ${item.nameEn}`,
    });
    saveFromState(get());
    return { ok: true };
  },

  updateInventoryItem: async (id, patch) => {
    const state = get();
    const previous = state.inventory.find((item) => item.id === id);
    if (!previous) return { ok: false, error: 'Inventory item not found.' };
    const sku = (patch.sku ?? previous.sku).trim();
    if (state.inventory.some((item) => item.id !== id && item.sku.trim().toUpperCase() === sku.toUpperCase())) {
      return { ok: false, error: 'This SKU already exists.' };
    }
    const updated: InventoryItem = {
      ...previous, ...patch, id, sku,
      purchasePriceKwd: roundKwd(patch.purchasePriceKwd ?? previous.purchasePriceKwd),
      sellingPriceKwd: roundKwd(patch.sellingPriceKwd ?? previous.sellingPriceKwd),
    };
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const result = await oracleSync.saveInventoryItem(updated);
      if (generation !== authGeneration || !result.ok) {
        return { ok: false, error: result.message ?? 'Inventory item could not be saved.' };
      }
    } else if (!allowStandaloneDemo) {
      return { ok: false, error: 'Inventory service unavailable.' };
    }
    set((s) => ({ inventory: s.inventory.map((item) => item.id === id ? updated : item) }));
    get().recordStaffActivity({
      module: 'inventory', action: 'INVENTORY_ITEM_UPDATED', targetType: 'inventory',
      targetId: id, targetLabel: `${updated.nameEn} (SKU ${updated.sku})`, result: 'success',
      beforeSummary: `Qty: ${previous.stock}`, afterSummary: `Qty: ${updated.stock}`,
      details: `Updated inventory item ${updated.nameEn}`,
    });
    saveFromState(get());
    return { ok: true };
  },

  toggleInventoryItemActive: (id) => {
    set((s) => ({
      inventory: s.inventory.map((i) =>
        i.id === id ? { ...i, isActive: i.isActive === false ? true : false } : i
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().inventory.find((i) => i.id === id);
      if (updated) oracleSync.saveInventoryItem(updated);
    }
    saveFromState(get());
  },

  deleteInventoryItem: (id) => {
    set((s) => ({
      inventory: s.inventory.filter((i) => i.id !== id),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteInventoryItem(id);
    saveFromState(get());
  },

  adjustInventoryStock: (itemId, delta, reason) => {
    const state = get();
    const target = state.inventory.find((i) => i.id === itemId);
    if (!target) return;
    const nextStock = Math.max(0, target.stock + delta);
    const adj: InventoryAdjustment = {
      id: `adj-${crypto.randomUUID()}`,
      itemId: target.id,
      itemNameEn: target.nameEn,
      itemNameAr: target.nameAr,
      delta,
      reason: reason.trim() || 'Manual stock adjustment',
      adjustedBy: state.auth.displayNameEn,
      createdAt: new Date().toISOString(),
    };
    const nextNotifs =
      nextStock <= target.lowStockThreshold
        ? [
            makeNotification({
              category: 'stock',
              titleEn: 'Low Stock Alert',
              titleAr: 'تنبيه انخفاض المخزون',
              bodyEn: `${target.nameEn} is down to ${nextStock} units.`,
              bodyAr: `${target.nameAr} وصل إلى ${nextStock} وحدات فقط.`,
              targetSection: 'inventory',
            }),
            ...state.notifications,
          ].slice(0, 20)
        : state.notifications;

    set({
      inventory: state.inventory.map((i) => (i.id === itemId ? { ...i, stock: nextStock } : i)),
      inventoryAdjustments: [adj, ...state.inventoryAdjustments],
      notifications: nextNotifs,
    });
    if (get().oracleMode === 'oracle-live') {
      const updatedItem = get().inventory.find((i) => i.id === itemId);
      if (updatedItem) oracleSync.saveInventoryItem(updatedItem);
      oracleSync.saveInventoryAdjustment(adj);
    }
    saveFromState(get());
  },

  cancelInventoryAdjustment: (adjustmentId) => {
    const prevAdj = get().inventoryAdjustments.find((a) => a.id === adjustmentId);
    set((s) =>
      revertInventoryAdjustmentState(s.inventory, s.inventoryAdjustments, adjustmentId, 'cancel')
    );
    if (get().oracleMode === 'oracle-live' && prevAdj) {
      const updatedItem = get().inventory.find((i) => i.id === prevAdj.itemId);
      if (updatedItem) oracleSync.saveInventoryItem(updatedItem);
      const updatedAdj = get().inventoryAdjustments.find((a) => a.id === adjustmentId);
      if (updatedAdj) oracleSync.saveInventoryAdjustment(updatedAdj);
    }
    saveFromState(get());
  },

  deleteInventoryAdjustment: (adjustmentId) => {
    const prevAdj = get().inventoryAdjustments.find((a) => a.id === adjustmentId);
    set((s) =>
      revertInventoryAdjustmentState(s.inventory, s.inventoryAdjustments, adjustmentId, 'delete')
    );
    if (get().oracleMode === 'oracle-live') {
      oracleSync.deleteInventoryAdjustment(adjustmentId);
      if (prevAdj) {
        const updatedItem = get().inventory.find((i) => i.id === prevAdj.itemId);
        if (updatedItem) oracleSync.saveInventoryItem(updatedItem);
      }
    }
    saveFromState(get());
  },

  updateSettings: (patch) => {
    set((s) => {
      const normalizedPatch: Partial<GymSettings> = {
        ...patch,
        phone: patch.phone ? normalizeKuwaitPhone(patch.phone) : undefined,
      };
      if (normalizedPatch.phone === undefined) {
        delete normalizedPatch.phone;
      }
      const nextSettings = syncDerivedBrandingFields(s.settings, normalizedPatch);
      const nextSnapshot = extractSnapshot(nextSettings);
      return {
        settings: nextSettings,
        receipts: s.receipts.map((rec) => ({
          ...rec,
          gymSnapshot: nextSnapshot,
        })),
      };
    });
    if (get().oracleMode === 'oracle-live') oracleSync.saveSettings(get().settings);
    saveFromState(get());
  },

  addSystemUser: async (data) => {
    const cleanUsername = data.username.trim().toLowerCase();
    if (!cleanUsername || !data.fullNameEn.trim() || typeof data.password !== 'string' || !data.password.trim()) {
      return { ok: false, error: 'MISSING_FIELDS' };
    }
    if (data.password.length < 8) {
      return { ok: false, error: 'PASSWORD_TOO_SHORT' };
    }

    if (isHttpRuntime() && get().backendMode !== 'standalone') {
      const res = await authApi.createUser({
        username: cleanUsername,
        fullNameEn: data.fullNameEn.trim(),
        fullNameAr: data.fullNameAr.trim() || data.fullNameEn.trim(),
        phone: data.phone ? normalizeKuwaitPhone(data.phone) : undefined,
        password: data.password,
        role: data.role,
        active: data.active ?? true,
      });
      if (res.backendResponded) {
        set({ backendMode: 'online' });
        if (!res.data?.ok || !res.data.data) {
          return { ok: false, error: res.data?.error || 'CREATE_USER_FAILED' };
        }
        const createdUser: SystemUser = res.data.data;
        set((s) => ({ systemUsers: [createdUser, ...s.systemUsers] }));
        saveFromState(get());
        return { ok: true, user: createdUser };
      }
      if (!allowStandaloneDemo || get().oracleMode === 'oracle-live') return { ok: false, error: 'AUTH_UNAVAILABLE' };
      set((s) => ({
        backendMode: 'standalone',
        oracleMode: 'local-store-fallback',
        systemUsers: restoreSeedUserHashes(s.systemUsers),
      }));
    }

    const state = get();
    const exists = state.systemUsers.some(
      (u) => u.username.trim().toLowerCase() === cleanUsername
    );
    if (exists) {
      return { ok: false, error: 'USERNAME_EXISTS' };
    }
    const hashed = await hashPassword(data.password);
    const newUser: SystemUser = {
      id: `usr-${crypto.randomUUID()}`,
      username: cleanUsername,
      fullNameEn: data.fullNameEn.trim(),
      fullNameAr: data.fullNameAr.trim() || data.fullNameEn.trim(),
      phone: data.phone ? normalizeKuwaitPhone(data.phone) : undefined,
      passwordHash: hashed.passwordHash,
      passwordSalt: hashed.passwordSalt,
      iterations: hashed.iterations,
      role: data.role,
      active: data.active ?? true,
      lastLogin: '—',
    };
    set((s) => ({ systemUsers: [newUser, ...s.systemUsers] }));
    if (get().oracleMode === 'oracle-live') oracleSync.saveSystemUser(newUser);
    saveFromState(get());
    return { ok: true, user: newUser };
  },

  updateSystemUserPassword: async (userId, newPassword) => {
    if (typeof newPassword !== 'string' || !newPassword.trim()) {
      return { ok: false, error: 'MISSING_FIELDS' };
    }
    if (newPassword.length < 8) {
      return { ok: false, error: 'PASSWORD_TOO_SHORT' };
    }
    if (isHttpRuntime() && get().backendMode !== 'standalone') {
      const res = await authApi.setUserPassword(userId, newPassword);
      if (res.backendResponded) {
        set({ backendMode: 'online' });
        if (!res.data?.ok) {
          return { ok: false, error: res.data?.error || 'UPDATE_PASSWORD_FAILED' };
        }
        return { ok: true };
      }
      if (!allowStandaloneDemo || get().oracleMode === 'oracle-live') return { ok: false, error: 'AUTH_UNAVAILABLE' };
      set((s) => ({
        backendMode: 'standalone',
        oracleMode: 'local-store-fallback',
        systemUsers: restoreSeedUserHashes(s.systemUsers),
      }));
    }

    const exists = get().systemUsers.some((u) => u.id === userId);
    if (!exists) {
      return { ok: false, error: 'USER_NOT_FOUND' };
    }
    const hashed = await hashPassword(newPassword);
    set((s) => ({
      systemUsers: s.systemUsers.map((u) =>
        u.id === userId
          ? {
              ...u,
              passwordHash: hashed.passwordHash,
              passwordSalt: hashed.passwordSalt,
              iterations: hashed.iterations,
            }
          : u
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().systemUsers.find((u) => u.id === userId);
      if (updated) oracleSync.saveSystemUser(updated);
    }
    saveFromState(get());
    return { ok: true };
  },

  changeOwnPassword: async (currentPassword, newPassword) => {
    if (!currentPassword || typeof newPassword !== 'string' || newPassword.trim().length < 8) {
      return {
        ok: false,
        error: !currentPassword ? 'MISSING_FIELDS' : 'PASSWORD_TOO_SHORT',
      };
    }
    const cleanNew = newPassword.trim();
    if (isHttpRuntime() && get().backendMode !== 'standalone') {
      const res = await authApi.changePassword(currentPassword, cleanNew);
      if (res.backendResponded) {
        set({ backendMode: 'online' });
        return {
          ok: Boolean(res.data?.ok),
          error: res.data?.error || (res.data?.ok ? undefined : 'INVALID_CREDENTIALS'),
        };
      }
      if (!allowStandaloneDemo || get().oracleMode === 'oracle-live') return { ok: false, error: 'AUTH_UNAVAILABLE' };
      set((s) => ({
        backendMode: 'standalone',
        oracleMode: 'local-store-fallback',
        systemUsers: restoreSeedUserHashes(s.systemUsers),
      }));
    }

    const currentUsername = get().auth.username.trim().toLowerCase();
    const users = restoreSeedUserHashes(get().systemUsers);
    const target = users.find((u) => u.username.trim().toLowerCase() === currentUsername);
    if (!target || !target.active) {
      return { ok: false, error: 'INVALID_CREDENTIALS' };
    }
    const matches = await verifyPassword(currentPassword, target);
    if (!matches) {
      return { ok: false, error: 'INVALID_CREDENTIALS' };
    }
    const hashed = await hashPassword(cleanNew);
    set({
      systemUsers: users.map((u) =>
        u.id === target.id
          ? {
              ...u,
              passwordHash: hashed.passwordHash,
              passwordSalt: hashed.passwordSalt,
              iterations: hashed.iterations,
            }
          : u
      ),
    });
    if (get().oracleMode === 'oracle-live') {
      const updated = get().systemUsers.find((u) => u.id === target.id);
      if (updated) oracleSync.saveSystemUser(updated);
    }
    saveFromState(get());
    return { ok: true };
  },

  updateSystemUserRole: (userId, role) => {
    if (isHttpRuntime() && get().backendMode !== 'standalone') {
      void authApi.setUserRole(userId, role).then((res) => {
        if (res.backendResponded) {
          set({ backendMode: 'online' });
          if (res.data?.ok && res.data.data) {
            set((s) => ({
              systemUsers: s.systemUsers.map((u) => (u.id === userId ? { ...u, role } : u)),
            }));
            saveFromState(get());
          }
          return;
        }
        if (!allowStandaloneDemo || get().oracleMode === 'oracle-live') return;
        set((s) => ({
          backendMode: 'standalone',
          oracleMode: 'local-store-fallback',
          systemUsers: restoreSeedUserHashes(s.systemUsers).map((u) =>
            u.id === userId ? { ...u, role } : u
          ),
        }));
        saveFromState(get());
      });
      return;
    }
    set((s) => ({
      systemUsers: s.systemUsers.map((u) => (u.id === userId ? { ...u, role } : u)),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().systemUsers.find((u) => u.id === userId);
      if (updated) oracleSync.saveSystemUser(updated);
    }
    saveFromState(get());
  },

  removeSystemUser: (userId) => {
    if (isHttpRuntime() && get().backendMode !== 'standalone') {
      void authApi.deleteUser(userId).then((res) => {
        if (res.backendResponded) {
          set({ backendMode: 'online' });
          if (res.data?.ok) {
            set((s) => ({
              systemUsers: s.systemUsers.filter((u) => u.id !== userId),
            }));
            saveFromState(get());
          }
          return;
        }
        if (!allowStandaloneDemo || get().oracleMode === 'oracle-live') return;
        set((s) => ({
          backendMode: 'standalone',
          oracleMode: 'local-store-fallback',
          systemUsers: restoreSeedUserHashes(s.systemUsers).filter((u) => u.id !== userId),
        }));
        saveFromState(get());
      });
      return;
    }
    set((s) => ({
      systemUsers: s.systemUsers.filter((u) => u.id !== userId),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteSystemUser(userId);
    saveFromState(get());
  },

  toggleSystemUserActive: (userId) => {
    if (isHttpRuntime() && get().backendMode !== 'standalone') {
      const curr = get().systemUsers.find((u) => u.id === userId);
      const nextActive = curr ? !curr.active : true;
      void authApi.setUserActive(userId, nextActive).then((res) => {
        if (res.backendResponded) {
          set({ backendMode: 'online' });
          if (res.data?.ok) {
            set((s) => ({
              systemUsers: s.systemUsers.map((u) =>
                u.id === userId ? { ...u, active: nextActive } : u
              ),
            }));
            saveFromState(get());
          }
          return;
        }
        if (!allowStandaloneDemo || get().oracleMode === 'oracle-live') return;
        set((s) => ({
          backendMode: 'standalone',
          oracleMode: 'local-store-fallback',
          systemUsers: restoreSeedUserHashes(s.systemUsers).map((u) =>
            u.id === userId ? { ...u, active: !u.active } : u
          ),
        }));
        saveFromState(get());
      });
      return;
    }
    set((s) => ({
      systemUsers: s.systemUsers.map((u) => (u.id === userId ? { ...u, active: !u.active } : u)),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().systemUsers.find((u) => u.id === userId);
      if (updated) oracleSync.saveSystemUser(updated);
    }
    saveFromState(get());
  },

  toggleRoleSectionPermission: (role, section) => {
    if ((role === 'admin' || role === 'master_key') && section === 'settings') return; // Prevent admin/master lockout
    if (section === 'activity_logs') return; // Module 9: locked strictly to Admin & Owner
    set((s) => {
      const current = s.rolePermissions[role];
      const nextSections = {
        ...current.sections,
        [section]: !current.sections[section],
      };
      return {
        rolePermissions: {
          ...s.rolePermissions,
          [role]: {
            ...current,
            sections: nextSections,
          },
        },
      };
    });
    if (get().oracleMode === 'oracle-live' || get().backendMode === 'online') {
      oracleSync.saveRolePermission(role, get().rolePermissions[role]);
    }
    saveFromState(get());
  },

  toggleRoleCapabilityPermission: (role, capability) => {
    set((s) => {
      const current = s.rolePermissions[role];
      return {
        rolePermissions: {
          ...s.rolePermissions,
          [role]: {
            ...current,
            [capability]: !current[capability],
          },
        },
      };
    });
    if (get().oracleMode === 'oracle-live' || get().backendMode === 'online') {
      oracleSync.saveRolePermission(role, get().rolePermissions[role]);
    }
    saveFromState(get());
  },

  markNotificationRead: (id) => {
    set((s) => ({
      readNotificationIds: s.readNotificationIds.includes(id)
        ? s.readNotificationIds
        : [...s.readNotificationIds, id],
    }));
    saveFromState(get());
  },

  markAllNotificationsRead: (ids) => {
    set((s) => ({
      readNotificationIds: Array.from(new Set([...s.readNotificationIds, ...ids])),
    }));
    saveFromState(get());
  },

  resetDemoData: () => {
    if (isHttpRuntime() && get().oracleMode === 'oracle-live') return;
    const defaults = getDefaultPersistedSlice();
    set((s) => ({
      ...defaults,
      auth: s.auth,
      language: s.language,
      theme: s.theme,
    }));
    saveFromState(get());
  },

  processZktecoGateScan: ({
    deviceId,
    memberId,
    pinOrCode,
    confidencePercent,
    snapshotUrl,
    responseTimeMs,
    scanDirection,
  }) => {
    const state = get();
    const device = state.zktecoDevices.find((d) => d.id === deviceId) ?? state.zktecoDevices[0];
    if (!device) return null;

    const member = memberId
      ? state.members.find((m) => m.id === memberId)
      : pinOrCode
        ? findMemberByBiometricOrCode(state.members, pinOrCode)
        : undefined;

    const latencyMs = Math.min(
      980,
      Math.max(120, Math.round(responseTimeMs ?? 170 + Math.random() * 190))
    );
    const confidence = Number((confidencePercent ?? (member ? 96.4 : 41.2)).toFixed(1));

    const liveTodayIso = getKuwaitTodayIso();
    const evalRes = evaluateZktecoGateAccess({
      member,
      device,
      todayDate: liveTodayIso,
      attendanceRecords: state.attendance,
      confidencePercent: confidence,
      responseTimeMs: latencyMs,
      scanDirection,
    });

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const timeShort = `${hh}:${mm}`;
    const timestamp = `${liveTodayIso} ${hh}:${mm}:${ss}`;

    let nextAttendance = state.attendance;
    let attendanceRecordId: string | undefined;
    let checkInTimeStr: string | undefined;
    let checkOutTimeStr: string | undefined;

    if (evalRes.decision === 'OPENED' && evalRes.action === 'CHECK_IN' && evalRes.shouldLogAttendance && member) {
      attendanceRecordId = `att-zk-${crypto.randomUUID()}`;
      checkInTimeStr = timeShort;
      const newAtt: AttendanceRecord = {
        id: attendanceRecordId,
        memberId: member.id,
        memberCode: member.memberCode,
        memberNameEn: member.fullNameEn,
        memberNameAr: member.fullNameAr,
        gender: member.gender,
        date: liveTodayIso,
        checkInTime: timeShort,
        verifiedBy: device.nameEn,
        checkInPhotoUrl: snapshotUrl || member.photoUrl,
        status: 'checked_in',
        source: 'zkteco_gate',
        gateDeviceId: device.id,
        gateDeviceName: device.nameEn,
        gateLatencyMs: latencyMs,
      };
      nextAttendance = [newAtt, ...state.attendance];
    } else if (
      evalRes.decision === 'OPENED' &&
      evalRes.action === 'CHECK_OUT' &&
      evalRes.shouldCheckOutAttendanceId
    ) {
      attendanceRecordId = evalRes.shouldCheckOutAttendanceId;
      checkOutTimeStr = timeShort;
      const matchedRec = state.attendance.find((a) => a.id === evalRes.shouldCheckOutAttendanceId);
      checkInTimeStr = matchedRec?.checkInTime;
      nextAttendance = state.attendance.map((a) =>
        a.id === evalRes.shouldCheckOutAttendanceId
          ? {
              ...a,
              checkOutTime: timeShort,
              status: 'checked_out',
              checkOutSource: 'zkteco_gate',
              checkOutDeviceName: device.nameEn,
              checkOutLatencyMs: latencyMs,
            }
          : a
      );
    }

    const event: ZktecoGateEvent = {
      id: `zke-${crypto.randomUUID()}`,
      deviceId: device.id,
      deviceNameEn: device.nameEn,
      deviceNameAr: device.nameAr,
      serialNumber: device.serialNumber,
      timestamp,
      eventType: evalRes.action,
      checkInTime: checkInTimeStr,
      checkOutTime: checkOutTimeStr,
      memberId: member?.id,
      memberCode: member?.memberCode,
      zktecoPin: member ? member.zktecoPin || deriveZktecoPin(member.memberCode) : pinOrCode,
      memberNameEn: member?.fullNameEn ?? 'Unknown Face / Visitor',
      memberNameAr: member?.fullNameAr ?? 'وجه غير معروف / زائر',
      memberGender: member?.gender,
      confidencePercent: confidence,
      responseTimeMs: latencyMs,
      decision: evalRes.decision,
      reasonCode: evalRes.reasonCode,
      messageEn: evalRes.messageEn,
      messageAr: evalRes.messageAr,
      relayCommand: evalRes.relayCommand,
      snapshotUrl: snapshotUrl || member?.photoUrl,
      attendanceRecordId,
    };

    const nextNotifications =
      evalRes.decision === 'DENIED'
        ? [
            makeNotification({
              category: 'attendance',
              titleEn: `Gate Locked · ${member ? member.memberCode : 'Unknown Face'}`,
              titleAr: `البوابة مغلقة · ${member ? member.memberCode : 'وجه غير معروف'}`,
              bodyEn: `${device.nameEn}: ${evalRes.messageEn}`,
              bodyAr: `${device.nameAr}: ${evalRes.messageAr}`,
              targetSection: 'attendance',
            }),
            ...state.notifications,
          ].slice(0, 20)
        : state.notifications;

    set({
      attendance: nextAttendance,
      zktecoEvents: [event, ...state.zktecoEvents].slice(0, 80),
      zktecoDevices: state.zktecoDevices.map((d) =>
        d.id === device.id ? { ...d, lastHeartbeat: timestamp } : d
      ),
      notifications: nextNotifications,
    });
    if (get().oracleMode === 'oracle-live') {
      void verifyZktecoGateViaOracle({
        deviceId: device.id,
        deviceSerial: device.serialNumber,
        zktecoPin: member ? member.zktecoPin || deriveZktecoPin(member.memberCode) : pinOrCode,
        memberCode: member?.memberCode,
        confidencePercent: confidence,
        direction: scanDirection === 'entry' || scanDirection === 'exit' ? scanDirection : 'auto',
        snapshotUrl,
      });
    }
    saveFromState(get());
    return event;
  },

  addZktecoDevice: (data) => {
    const now = new Date();
    const ts = `${getKuwaitTodayIso()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:00`;
    const activeMatching = get().members.filter(
      (m) => m.faceEnrolled !== false && (data.section === 'both' || m.gender === data.section)
    ).length;
    const device: ZktecoDevice = {
      ...data,
      id: `zk-${crypto.randomUUID()}`,
      lastHeartbeat: ts,
      lastSyncAt: ts,
      enrolledCount: activeMatching,
    };
    set((s) => ({ zktecoDevices: [...s.zktecoDevices, device] }));
    if (get().oracleMode === 'oracle-live') oracleSync.saveZktecoDevice(device);
    saveFromState(get());
    return device;
  },

  updateZktecoDevice: (deviceId, patch) => {
    set((s) => ({
      zktecoDevices: s.zktecoDevices.map((d) => (d.id === deviceId ? { ...d, ...patch } : d)),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().zktecoDevices.find((d) => d.id === deviceId);
      if (updated) oracleSync.saveZktecoDevice(updated);
    }
    saveFromState(get());
  },

  toggleZktecoDeviceStatus: (deviceId) => {
    const now = new Date();
    const ts = `${getKuwaitTodayIso()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    set((s) => ({
      zktecoDevices: s.zktecoDevices.map((d) =>
        d.id === deviceId
          ? {
              ...d,
              status: d.status === 'online' ? 'offline' : 'online',
              lastHeartbeat: ts,
            }
          : d
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().zktecoDevices.find((d) => d.id === deviceId);
      if (updated) oracleSync.saveZktecoDevice(updated);
    }
    saveFromState(get());
  },

  syncZktecoDeviceTemplates: (deviceId) => {
    const now = new Date();
    const ts = `${getKuwaitTodayIso()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    set((s) => {
      const target = s.zktecoDevices.find((d) => d.id === deviceId);
      const count = target
        ? s.members.filter(
            (m) =>
              m.faceEnrolled !== false &&
              m.status === 'active' &&
              (target.section === 'both' || m.gender === target.section)
          ).length
        : 0;
      return {
        zktecoDevices: s.zktecoDevices.map((d) =>
          d.id === deviceId
            ? {
                ...d,
                status: 'online',
                lastHeartbeat: ts,
                lastSyncAt: ts,
                enrolledCount: count,
              }
            : d
        ),
      };
    });
    if (get().oracleMode === 'oracle-live') {
      const updated = get().zktecoDevices.find((d) => d.id === deviceId);
      if (updated) oracleSync.saveZktecoDevice(updated);
    }
    saveFromState(get());
  },

  deleteZktecoDevice: (deviceId) => {
    set((s) => ({
      zktecoDevices: s.zktecoDevices.filter((d) => d.id !== deviceId),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteZktecoDevice(deviceId);
    saveFromState(get());
  },

  clearZktecoEvents: () => {
    set({ zktecoEvents: [] });
    if (get().oracleMode === 'oracle-live') oracleSync.clearZktecoEvents();
    saveFromState(get());
  },

  toggleMemberFaceEnrollment: (memberId) => {
    const todayIso = getKuwaitTodayIso();
    set((s) => ({
      members: s.members.map((m) =>
        m.id === memberId
          ? {
              ...m,
              faceEnrolled: m.faceEnrolled === false,
              zktecoPin: m.zktecoPin || deriveZktecoPin(m.memberCode),
              faceEnrolledAt: todayIso,
            }
          : m
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().members.find((m) => m.id === memberId);
      if (updated) oracleSync.saveMember(updated);
    }
    saveFromState(get());
  },

  createSupportTicket: (data) => {
    const state = get();
    const now = new Date();
    const ts = `${getKuwaitTodayIso()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const ticketNumber = getNextNumericCode(
      state.supportTickets.map((tkt) => tkt.ticketNumber),
      3001
    );
    const ticket: SupportTicket = {
      id: `tkt-${crypto.randomUUID()}`,
      ticketNumber,
      category: data.category,
      priority: data.priority,
      status: 'open',
      subject: data.subject.trim(),
      description: data.description.trim(),
      affectedModule: data.affectedModule?.trim() || undefined,
      deviceSerial: data.deviceSerial?.trim() || undefined,
      contactName: data.contactName.trim() || state.auth.displayNameEn,
      contactPhone: normalizeKuwaitPhone(data.contactPhone || state.settings.phone),
      attachmentUrl: data.attachmentUrl,
      systemContext: `Ragnos GymOS v2.6.0 · ${state.settings.gymNameEn} · Role: ${state.auth.role}`,
      createdByRole: state.auth.role,
      createdAt: ts,
      updatedAt: ts,
      replies: [],
    };
    const notif = makeNotification({
      category: 'support',
      titleEn: `Support Ticket Raised · ${ticket.ticketNumber}`,
      titleAr: `تم رفع تذكرة دعم · ${ticket.ticketNumber}`,
      bodyEn: ticket.subject,
      bodyAr: ticket.subject,
      targetSection: 'support',
    });
    set({
      supportTickets: [ticket, ...state.supportTickets],
      notifications: [notif, ...state.notifications].slice(0, 20),
    });
    if (get().oracleMode === 'oracle-live') oracleSync.saveSupportTicket(ticket);
    saveFromState(get());
    return ticket;
  },

  replySupportTicket: (ticketId, message, authorRole = 'club_staff') => {
    const clean = message.trim();
    if (!clean) return;
    const state = get();
    const now = new Date();
    const ts = `${getKuwaitTodayIso()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    set({
      supportTickets: state.supportTickets.map((tkt) =>
        tkt.id === ticketId
          ? {
              ...tkt,
              updatedAt: ts,
              status: tkt.status === 'open' && authorRole === 'ragnos_support' ? 'in_progress' : tkt.status,
              replies: [
                ...tkt.replies,
                {
                  id: `rep-${crypto.randomUUID()}`,
                  authorName:
                    authorRole === 'ragnos_support'
                      ? 'Ragnos Engineering Support'
                      : state.auth.displayNameEn,
                  authorRole,
                  message: clean,
                  createdAt: ts,
                },
              ],
            }
          : tkt
      ),
    });
    if (get().oracleMode === 'oracle-live') {
      const updated = get().supportTickets.find((tkt) => tkt.id === ticketId);
      if (updated) oracleSync.saveSupportTicket(updated);
    }
    saveFromState(get());
  },

  updateSupportTicketStatus: (ticketId, status) => {
    const now = new Date();
    const ts = `${getKuwaitTodayIso()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    set((s) => ({
      supportTickets: s.supportTickets.map((tkt) =>
        tkt.id === ticketId ? { ...tkt, status, updatedAt: ts } : tkt
      ),
    }));
    if (get().oracleMode === 'oracle-live') {
      const updated = get().supportTickets.find((tkt) => tkt.id === ticketId);
      if (updated) oracleSync.saveSupportTicket(updated);
    }
    saveFromState(get());
  },

  deleteSupportTicket: (ticketId) => {
    set((s) => ({
      supportTickets: s.supportTickets.filter((tkt) => tkt.id !== ticketId),
    }));
    if (get().oracleMode === 'oracle-live') oracleSync.deleteSupportTicket(ticketId);
    saveFromState(get());
  },

  /* ==========================================================================
   * MODULES 4, 5, 7, 9, 10 ACTIONS
   * ========================================================================== */

  refreshAttendanceOverview: async () => {
    const kuwaitNow = getKuwaitDateTime();
    if (!isHttpRuntime()) {
      set({ attendanceFeedStatus: 'live', attendanceLastSyncAt: kuwaitNow.timeHm });
      return { ok: true, status: 'live' };
    }
    const health = await checkOracleHealth();
    if (!health) {
      set({ attendanceFeedStatus: 'offline' });
      return { ok: false, status: 'offline' };
    }
    if (health.mode === 'oracle-live') {
      const data = await fetchOracleBootstrap();
      if (data && Array.isArray(data.attendance)) {
        set((s) => {
          const existingKeys = new Set(s.attendance.map((r) => computeAttendanceSourceKey(r)));
          const merged = [...s.attendance];
          for (const incoming of data.attendance!) {
            const key = computeAttendanceSourceKey(incoming);
            if (!existingKeys.has(key)) {
              existingKeys.add(key);
              merged.unshift(incoming);
            }
          }
          return {
            attendance: merged,
            attendanceFeedStatus: 'live',
            attendanceLastSyncAt: kuwaitNow.timeHm,
          };
        });
        saveFromState(get());
        return { ok: true, status: 'live' };
      }
      set({ attendanceFeedStatus: 'delayed' });
      return { ok: false, status: 'delayed' };
    }
    set({ attendanceFeedStatus: 'live', attendanceLastSyncAt: kuwaitNow.timeHm });
    return { ok: true, status: 'live' };
  },

  ingestGateEventIdempotent: (record) => {
    const state = get();
    const key = computeAttendanceSourceKey(record);
    const exists = state.attendance.some((r) => computeAttendanceSourceKey(r) === key);
    if (exists) return { inserted: false };
    set((s) => ({
      attendance: [record, ...s.attendance],
      attendanceFeedStatus: 'live',
      attendanceLastSyncAt: getKuwaitDateTime().timeHm,
    }));
    saveFromState(get());
    return { inserted: true };
  },

  saveLockerPlan: (planInput) => {
    const plan: LockerPlan = {
      id: planInput.id || `lplan-${crypto.randomUUID()}`,
      size: planInput.size ?? 'small', durationMonths: planInput.durationMonths,
      nameEn: planInput.nameEn.trim(),
      nameAr: planInput.nameAr.trim() || planInput.nameEn.trim(),
      durationDays: Math.max(1, Math.round(planInput.durationDays)),
      feeKwd: roundKwd(Math.max(0, planInput.feeKwd)),
      depositKwd: planInput.depositKwd !== undefined ? roundKwd(Math.max(0, planInput.depositKwd)) : 0,
      isActive: planInput.isActive ?? true,
    };
    set((s) => {
      const exists = s.lockerPlans.some((p) => p.id === plan.id);
      return {
        lockerPlans: exists
          ? s.lockerPlans.map((p) => (p.id === plan.id ? plan : p))
          : [...s.lockerPlans, plan],
      };
    });
    get().recordStaffActivity({
      module: 'lockers',
      action: planInput.id ? 'LOCKER_PLAN_UPDATED' : 'LOCKER_PLAN_CREATED',
      targetType: 'locker_plan',
      targetId: plan.id,
      targetLabel: plan.nameEn,
      result: 'success',
      afterSummary: `${plan.durationDays} days · KD ${plan.feeKwd.toFixed(3)} · ${plan.isActive ? 'Active' : 'Inactive'}`,
      details: `Saved locker plan ${plan.nameEn} (${plan.durationDays}d, KD ${plan.feeKwd.toFixed(3)})`,
    });
    if (get().backendMode === 'online') {
      void oracleSync.saveLockerPlan(plan);
    }
    saveFromState(get());
    return plan;
  },

  deleteLockerPlan: (id) => {
    const target = get().lockerPlans.find((p) => p.id === id);
    set((s) => ({ lockerPlans: s.lockerPlans.filter((p) => p.id !== id) }));
    if (target) {
      get().recordStaffActivity({
        module: 'lockers',
        action: 'LOCKER_PLAN_DELETED',
        targetType: 'locker_plan',
        targetId: id,
        targetLabel: target.nameEn,
        result: 'success',
        details: `Deleted locker plan ${target.nameEn}`,
      });
    }
    if (get().backendMode === 'online') {
      void oracleSync.deleteLockerPlan(id);
    }
    saveFromState(get());
  },

  assignLockerWithPlanReceipt: async (params) => {
    const state = get();
    const locker = state.lockers.find((l) => l.id === params.lockerId);
    const member = state.members.find((m) => m.id === params.memberId);
    const plan = state.lockerPlans.find((p) => p.id === params.lockerPlanId);

    if (!member || !locker) return { ok: false, error: 'Member or locker not found.' };
    const startDate = params.startDate || getKuwaitTodayIso();
    if (!plan) return { ok: false, error: 'Locker plan not found.' };
    const endDate = params.endDate || lockerRentalEndDate(startDate, plan);
    const idempotencyKey = params.idempotencyKey ?? crypto.randomUUID();
    const existing = state.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
    if (existing && state.oracleMode !== 'oracle-live') {
      const assignment = state.lockerAssignments.find((entry) => entry.receiptId === existing.id &&
        (entry.action === 'assigned' || entry.action === 'renewed'));
      if (assignment && assignment.lockerId === locker.id && assignment.memberId === member.id &&
          assignment.planId === plan.id && assignment.startDate === startDate && assignment.endDate === endDate &&
          assignment.action === (params.isRenewal ? 'renewed' : 'assigned')) {
        return { ok: true, receipt: existing, assignment };
      }
      return { ok: false, error: 'This request key belongs to a different booking.' };
    }
    if (!memberCanRentLocker(member, getKuwaitTodayIso())) return { ok: false, error: 'Locker rental requires an active gym membership.' };
    if (!plan.isActive || (locker.size ?? 'small') !== (plan.size ?? 'small')) {
      return { ok: false, error: 'Choose an active plan for this locker size.' };
    }
    if (plan.durationMonths && endDate !== lockerRentalEndDate(startDate, plan)) {
      return { ok: false, error: 'The dates must match the selected locker plan.' };
    }
    const otherLocker = findOccupiedLockerForMember(state.lockers, member.id, locker.id);
    if (state.oracleMode !== 'oracle-live' && otherLocker) {
      return { ok: false, error: `This member already has locker ${otherLocker.lockerNumber}. Release or renew it first.` };
    }
    if (member.gender !== locker.gender) return { ok: false, error: 'This locker is unavailable for the member’s section.' };

    if (state.oracleMode !== 'oracle-live') {
      if (!allowStandaloneDemo) return { ok: false, error: 'Locker service unavailable.' };
      if (params.isRenewal) {
        if (locker.status !== 'occupied' || locker.assignedMemberId !== member.id) {
          return { ok: false, error: 'Only the current holder can renew this locker.' };
        }
        if (locker.endDate && (endDate <= locker.endDate || startDate <= locker.endDate)) {
          return { ok: false, error: 'Renewal must extend the current booking without overlapping it.' };
        }
      } else if (!validateLockerAssignmentEligibility(locker).ok) {
        return { ok: false, error: 'This locker is occupied or under maintenance.' };
      }
    }

    // Verify payment method permission
    const permitted = getPermittedPaymentMethodsForUser(state.paymentMethods, {
      id: state.auth.userId,
      role: state.auth.role,
    });
    if (permitted.length === 0) {
      return {
        ok: false,
        error: 'No payment method is enabled and permitted for your account.',
      };
    }
    const chosenConfig = params.paymentMethodId
      ? state.paymentMethods.find((m) => m.id === params.paymentMethodId)
      : permitted[0];
    if (
      chosenConfig &&
      !canUserUsePaymentMethod(chosenConfig, { id: state.auth.userId, role: state.auth.role })
    ) {
      return {
        ok: false,
        error: 'You are not permitted to collect payments using the selected payment method.',
      };
    }

    const discountKwd = roundKwd(Math.max(0, Math.min(plan.feeKwd, params.discountKwd ?? 0)));
    const depositKwd = params.isRenewal ? 0 : (plan.depositKwd ?? 0);
    const netKwd = roundKwd(Math.max(0, plan.feeKwd - discountKwd) + depositKwd);
    const channel: PaymentMethod = params.paymentMethod ?? chosenConfig?.channelBucket ?? 'knet';
    const labelEn = params.paymentMethodLabelEn ?? chosenConfig?.nameEn ?? channel.toUpperCase();
    const labelAr = params.paymentMethodLabelAr ?? chosenConfig?.nameAr ?? labelEn;
    if (state.oracleMode === 'oracle-live') {
      const generation = authGeneration;
      const apiRes = await oracleSync.assignLockerAtomic(locker.id, {
        memberId: member.id, lockerPlanId: plan.id, startDate, endDate, discountKwd,
        paymentMethodConfigId: chosenConfig?.id, paymentMethod: channel,
        paymentBreakdown: params.paymentBreakdown, knetCardBrand: params.knetCardBrand, idempotencyKey, isRenewal: params.isRenewal,
        format: params.format ?? state.settings.defaultReceiptFormat,
        remarks: params.remarks?.trim() || undefined,
      });
      if (generation !== authGeneration || !apiRes.ok || !apiRes.data) {
        return { ok: false, error: apiRes.message || 'Locker booking could not be saved.' };
      }
      const { locker: savedLocker, assignment, receipt } = apiRes.data;
      set((s) => ({
        lockers: s.lockers.map((item) => item.id === savedLocker.id ? savedLocker : item),
        lockerAssignments: s.lockerAssignments.some((item) => item.id === assignment.id)
          ? s.lockerAssignments : [assignment, ...s.lockerAssignments],
        receipts: s.receipts.some((item) => item.id === receipt.id) ? s.receipts : [receipt, ...s.receipts],
      }));
      return { ok: true, receipt, assignment };
    }

    const receiptNumber = getNextNumericCode(
      get().receipts.map((r) => r.receiptNumber),
      10001
    );
    const timestamp = new Date().toISOString();
    const receiptId = `rec-lck-${crypto.randomUUID()}`;
    const paymentBreakdown = params.paymentBreakdown
      ? normalizePaymentBreakdown(params.paymentBreakdown)
      : getDefaultPaymentBreakdown(channel, netKwd);

    if (!validatePaymentBreakdown(netKwd, paymentBreakdown).valid) return { ok: false, error: 'Payment amounts must match the locker total.' };
    if (plan.size && paymentBreakdown.knetKwd > 0 && !params.knetCardBrand) {
      return { ok: false, error: 'Select Mastercard or Visa for KNET.' };
    }

    const lockerReceipt: Receipt = {
      id: receiptId,
      receiptNumber,
      createdAt: timestamp,
      memberId: member.id,
      memberNameEn: member.fullNameEn,
      memberNameAr: member.fullNameAr,
      memberCode: member.memberCode,
      memberPhone: member.phone,
      memberGender: member.gender,
      membershipStartDate: startDate,
      membershipEndDate: endDate,
      items: [
        {
          id: `li-lck-${crypto.randomUUID()}`,
          category: 'locker',
          descriptionEn: `Locker #${locker.lockerNumber} — ${plan.nameEn} (${startDate} to ${endDate})`,
          descriptionAr: `خزانة #${locker.lockerNumber} — ${plan.nameAr} (${startDate} إلى ${endDate})`,
          quantity: 1,
          unitPriceKwd: plan.feeKwd,
        },
      ],
      subtotalKwd: plan.feeKwd,
      discountKwd,
      discountReason: discountKwd > 0 ? 'Locker rental discount' : undefined,
      approvedBy: discountKwd > 0 ? state.auth.displayNameEn : undefined,
      remarks: params.remarks?.trim() || undefined,
      taxRatePercent: 0,
      taxAmountKwd: 0,
      lockerDepositKwd: depositKwd,
      grandTotalKwd: netKwd,
      paidAmountKwd: netKwd,
      paymentMethod: channel,
      paymentMethodId: chosenConfig?.id,
      paymentMethodLabelEn: labelEn,
      paymentMethodLabelAr: labelAr,
      paymentBreakdown,
      knetCardBrand: paymentBreakdown.knetKwd > 0 ? params.knetCardBrand : undefined,
      status: 'PAID',
      format: params.format ?? state.settings.defaultReceiptFormat ?? '80mm',
      purpose: 'locker_rental',
      linkedEntityId: locker.id,
      idempotencyKey,
      createdByRole: state.auth.role,
      createdByName: state.auth.displayNameEn,
      gymSnapshot: extractSnapshot(state.settings),
    };

    const assignment: LockerAssignmentRecord = {
      id: `lasgn-${crypto.randomUUID()}`,
      lockerId: locker.id,
      lockerNumber: locker.lockerNumber,
      zone: locker.zone || 'Men Section',
      gender: locker.gender,
      memberId: member.id,
      memberCode: member.memberCode,
      memberNameEn: member.fullNameEn,
      memberNameAr: member.fullNameAr,
      planId: plan.id,
      planNameEn: plan.nameEn,
      planNameAr: plan.nameAr,
      startDate,
      endDate,
      feeKwd: plan.feeKwd,
      discountKwd,
      paidKwd: netKwd,
      paymentMethodLabelEn: labelEn,
      paymentMethodLabelAr: labelAr,
      receiptId: lockerReceipt.id,
      receiptNumber: lockerReceipt.receiptNumber,
      action: params.isRenewal ? 'renewed' : 'assigned',
      performedByName: state.auth.displayNameEn,
      performedByRole: state.auth.role,
      timestamp,
    };

    set((s) => ({
      lockers: s.lockers.map((l) =>
        l.id === locker.id
          ? {
              ...l,
              status: 'occupied',
              assignedMemberId: member.id,
              startDate,
              endDate,
              monthlyFeeKwd: plan.feeKwd,
              planId: plan.id,
              planNameEn: plan.nameEn,
              planNameAr: plan.nameAr,
              receiptId: lockerReceipt.id,
              receiptNumber: lockerReceipt.receiptNumber,
            }
          : l
      ),
      lockerAssignments: [assignment, ...s.lockerAssignments],
      receipts: [lockerReceipt, ...s.receipts],
    }));

    get().recordStaffActivity({
      module: 'lockers',
      action: params.isRenewal ? 'LOCKER_RENEWED' : 'LOCKER_ASSIGNED',
      targetType: 'locker',
      targetId: locker.id,
      targetLabel: `Locker ${locker.lockerNumber} → ${member.fullNameEn} (#${member.memberCode})`,
      result: 'success',
      afterSummary: `${plan.nameEn} (${startDate} → ${endDate}) · KD ${netKwd.toFixed(3)} · Receipt #${receiptNumber}`,
      details: `${params.isRenewal ? 'Renewed' : 'Assigned'} locker ${locker.lockerNumber} to ${member.fullNameEn} on ${plan.nameEn}`,
    });

    saveFromState(get());
    return { ok: true, receipt: lockerReceipt, assignment };
  },

  savePaymentMethod: async (input) => {
    const state = get();
    if (state.auth.role !== 'admin' && state.auth.role !== 'master_key') {
      return { ok: false, error: 'Only Admin or Owner can manage payment methods.' };
    }
    const nowIso = new Date().toISOString();
    const id = input.id || `pm-custom-${crypto.randomUUID()}`;
    const code =
      input.code?.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_') ||
      input.nameEn.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_') ||
      `custom_${Date.now()}`;
    const method: PaymentMethodConfig = {
      id,
      code,
      channelBucket: input.channelBucket,
      nameEn: input.nameEn.trim(),
      nameAr: input.nameAr.trim() || input.nameEn.trim(),
      enabled: input.enabled,
      archived: input.archived ?? false,
      isBuiltIn: input.isBuiltIn ?? false,
      allowedRoles: input.allowedRoles,
      allowedUserIds: input.allowedUserIds ?? [],
      createdAt: input.createdAt || nowIso,
      updatedAt: nowIso,
    };

    set((s) => {
      const exists = s.paymentMethods.some((m) => m.id === method.id);
      return {
        paymentMethods: exists
          ? s.paymentMethods.map((m) => (m.id === method.id ? method : m))
          : [...s.paymentMethods, method],
      };
    });

    if (state.backendMode === 'online' && isHttpRuntime()) {
      const apiRes = await oracleSync.savePaymentMethod(method);
      if (apiRes.ok) {
        void get().loadActivityLogs();
      } else {
        get().recordStaffActivity({
          module: 'settings',
          action: input.id ? 'PAYMENT_METHOD_UPDATED' : 'PAYMENT_METHOD_CREATED',
          targetType: 'payment_method',
          targetId: method.id,
          targetLabel: method.nameEn,
          result: 'success',
          afterSummary: `Enabled: ${method.enabled} · Roles: ${method.allowedRoles.join(', ') || 'specific staff only'}`,
          details: `Saved payment method "${method.nameEn}" (${method.channelBucket})`,
        });
      }
    } else {
      get().recordStaffActivity({
        module: 'settings',
        action: input.id ? 'PAYMENT_METHOD_UPDATED' : 'PAYMENT_METHOD_CREATED',
        targetType: 'payment_method',
        targetId: method.id,
        targetLabel: method.nameEn,
        result: 'success',
        afterSummary: `Enabled: ${method.enabled} · Roles: ${method.allowedRoles.join(', ') || 'specific staff only'}`,
        details: `Saved payment method "${method.nameEn}" (${method.channelBucket})`,
      });
    }
    saveFromState(get());
    return { ok: true, method };
  },

  togglePaymentMethodEnabled: async (id) => {
    const state = get();
    if (state.auth.role !== 'admin' && state.auth.role !== 'master_key') {
      return { ok: false, error: 'Only Admin or Owner can modify payment methods.' };
    }
    const target = state.paymentMethods.find((m) => m.id === id);
    if (!target) return { ok: false, error: 'Payment method not found.' };
    const updated: PaymentMethodConfig = {
      ...target,
      enabled: !target.enabled,
      archived: !target.enabled ? false : target.archived,
      updatedAt: new Date().toISOString(),
    };
    set((s) => ({
      paymentMethods: s.paymentMethods.map((m) => (m.id === id ? updated : m)),
    }));
    if (state.backendMode === 'online' && isHttpRuntime()) {
      const apiRes = await oracleSync.savePaymentMethod(updated);
      if (apiRes.ok) {
        void get().loadActivityLogs();
      } else {
        get().recordStaffActivity({
          module: 'settings',
          action: updated.enabled ? 'PAYMENT_METHOD_ENABLED' : 'PAYMENT_METHOD_DISABLED',
          targetType: 'payment_method',
          targetId: id,
          targetLabel: updated.nameEn,
          result: 'success',
          details: `${updated.enabled ? 'Enabled' : 'Disabled'} payment method "${updated.nameEn}"`,
        });
      }
    } else {
      get().recordStaffActivity({
        module: 'settings',
        action: updated.enabled ? 'PAYMENT_METHOD_ENABLED' : 'PAYMENT_METHOD_DISABLED',
        targetType: 'payment_method',
        targetId: id,
        targetLabel: updated.nameEn,
        result: 'success',
        details: `${updated.enabled ? 'Enabled' : 'Disabled'} payment method "${updated.nameEn}"`,
      });
    }
    saveFromState(get());
    return { ok: true };
  },

  removeOrArchivePaymentMethod: async (id) => {
    const state = get();
    if (state.auth.role !== 'admin' && state.auth.role !== 'master_key') {
      return { ok: false, error: 'Only Admin or Owner can remove or archive payment methods.' };
    }
    const target = state.paymentMethods.find((m) => m.id === id);
    if (!target) return { ok: false, error: 'Payment method not found.' };

    const referenced = isPaymentMethodReferencedByReceipts(target, state.receipts);
    if (referenced || target.isBuiltIn) {
      const archivedMethod: PaymentMethodConfig = {
        ...target,
        enabled: false,
        archived: true,
        updatedAt: new Date().toISOString(),
      };
      set((s) => ({
        paymentMethods: s.paymentMethods.map((m) => (m.id === id ? archivedMethod : m)),
      }));
      if (state.backendMode === 'online' && isHttpRuntime()) {
        const apiRes = await oracleSync.deleteOrArchivePaymentMethod(id);
        if (apiRes.ok) {
          void get().loadActivityLogs();
        } else {
          get().recordStaffActivity({
            module: 'settings',
            action: 'PAYMENT_METHOD_ARCHIVED',
            targetType: 'payment_method',
            targetId: id,
            targetLabel: target.nameEn,
            result: 'success',
            details: `Archived payment method "${target.nameEn}" (preserved historical receipts)`,
          });
        }
      } else {
        get().recordStaffActivity({
          module: 'settings',
          action: 'PAYMENT_METHOD_ARCHIVED',
          targetType: 'payment_method',
          targetId: id,
          targetLabel: target.nameEn,
          result: 'success',
          details: `Archived payment method "${target.nameEn}" (preserved historical receipts)`,
        });
      }
      saveFromState(get());
      return { ok: true, archived: true };
    }

    set((s) => ({
      paymentMethods: s.paymentMethods.filter((m) => m.id !== id),
    }));
    if (state.backendMode === 'online' && isHttpRuntime()) {
      const apiRes = await oracleSync.deleteOrArchivePaymentMethod(id);
      if (apiRes.ok) {
        void get().loadActivityLogs();
      } else {
        get().recordStaffActivity({
          module: 'settings',
          action: 'PAYMENT_METHOD_DELETED',
          targetType: 'payment_method',
          targetId: id,
          targetLabel: target.nameEn,
          result: 'success',
          details: `Deleted unused custom payment method "${target.nameEn}"`,
        });
      }
    } else {
      get().recordStaffActivity({
        module: 'settings',
        action: 'PAYMENT_METHOD_DELETED',
        targetType: 'payment_method',
        targetId: id,
        targetLabel: target.nameEn,
        result: 'success',
        details: `Deleted unused custom payment method "${target.nameEn}"`,
      });
    }
    saveFromState(get());
    return { ok: true, archived: false };
  },

  grantComplimentaryDays: async ({ memberId, extraDays, reason, idempotencyKey }) => {
    const state = get();
    // Module 7: Strictly ONLY Admin role — Owner (master_key), Manager, Reception, Trainer MUST NOT have access
    if (!canGrantComplimentaryDays(state.auth.role)) {
      get().recordStaffActivity({
        module: 'members',
        action: 'COMPLIMENTARY_DAYS_DENIED',
        targetType: 'member',
        targetId: memberId,
        targetLabel: memberId,
        result: 'denied',
        details: `Denied complimentary days request by role "${state.auth.role}" (Admin-only action)`,
      });
      return {
        ok: false,
        error: 'ADMIN_ONLY_COMPLIMENTARY_DAYS',
        message: 'Only Admin accounts can grant complimentary days.',
      };
    }

    const member = state.members.find((m) => m.id === memberId);
    if (!member?.planId) {
      return { ok: false, error: 'MEMBER_NOT_FOUND', message: 'Member not found.' };
    }

    if (idempotencyKey && state.complimentaryKeysUsed[idempotencyKey]) {
      return {
        ok: true,
        oldEndDate: member.endDate,
        newEndDate: member.endDate,
        idempotentReplay: true,
        message: 'Complimentary extension already applied.',
      };
    }

    const preview = previewComplimentaryDays({
      actorRole: state.auth.role,
      member,
      days: extraDays,
      reason,
    });
    if (!preview.ok || !preview.newEndDate || !preview.oldEndDate) {
      return {
        ok: false,
        error: preview.errorCode || 'INVALID_REQUEST',
        message:
          preview.errorCode === 'REASON_REQUIRED'
            ? 'Please enter a reason for granting complimentary days.'
            : preview.errorCode === 'INVALID_DAYS'
              ? 'Complimentary days must be a positive whole number (1–365).'
              : 'Cannot grant complimentary days for this member.',
      };
    }

    let oldEndDate = preview.oldEndDate;
    let newEndDate = preview.newEndDate;
    let timestamp = new Date().toISOString();
    const recordedOnServer = state.oracleMode === 'oracle-live';
    if (recordedOnServer) {
      const generation = authGeneration;
      const apiRes = await oracleSync.grantComplimentaryDays(member.id, {
        extraDays, reason: reason.trim(), idempotencyKey, currentEndDate: member.endDate,
        memberNameEn: member.fullNameEn, memberCode: member.memberCode,
      });
      if (generation !== authGeneration || !apiRes.ok || !apiRes.data) {
        return { ok: false, error: apiRes.error ?? 'COMPLIMENTARY_GRANT_FAILED', message: apiRes.message };
      }
      if (apiRes.idempotentReplay) {
        void get().refreshFromOracle();
        return { ok: true, ...apiRes.data, idempotentReplay: true };
      }
      ({ oldEndDate, newEndDate, timestamp } = apiRes.data);
    } else if (!allowStandaloneDemo) {
      return { ok: false, error: 'COMPLIMENTARY_GRANT_FAILED' };
    }
    const todayIso = getKuwaitTodayIso();
    const currentPlan = state.plans.find((p) => p.id === member.planId);
    const baseHistory = ensureMemberPlanHistory(member, state.plans, state.receipts);
    const histEntry: MembershipHistoryEntry = {
      id: `hist-comp-${crypto.randomUUID()}`,
      memberId: member.id,
      action: 'complimentary_days',
      oldPlanId: member.planId,
      oldPlanNameEn: currentPlan?.nameEn ?? member.planId,
      oldPlanNameAr: currentPlan?.nameAr ?? member.planId,
      oldStartDate: member.startDate,
      oldEndDate: oldEndDate,
      newPlanId: member.planId,
      newPlanNameEn: `${currentPlan?.nameEn ?? 'Membership'} (+${extraDays} Free Days)`,
      newPlanNameAr: `${currentPlan?.nameAr ?? 'الاشتراك'} (+${extraDays} أيام مجانية)`,
      newStartDate: member.startDate,
      newEndDate: newEndDate,
      durationLabelEn: `+${extraDays} Complimentary Days`,
      durationLabelAr: `+${extraDays} أيام مجانية`,
      bonusDaysIncluded: extraDays,
      grossKwd: 0,
      discountKwd: 0,
      netKwd: 0,
      performedByName: state.auth.displayNameEn,
      performedByRole: state.auth.role,
      timestamp,
      note: reason.trim(),
    };

    const nextStatus =
      member.status === 'frozen'
        ? 'frozen'
        : newEndDate >= todayIso
          ? 'active'
          : 'expired';

    set((s) => ({
      members: s.members.map((m) =>
        m.id === member.id
          ? {
              ...m,
              endDate: newEndDate,
              status: nextStatus,
              gateSyncPending: true,
              gateSyncStatus: 'pending',
              gateSyncVersion: (m.gateSyncVersion ?? 0) + 1,
              planHistory: [...baseHistory, histEntry],
            }
          : m
      ),
      complimentaryKeysUsed: idempotencyKey
        ? { ...s.complimentaryKeysUsed, [idempotencyKey]: true }
        : s.complimentaryKeysUsed,
    }));

    if (recordedOnServer) {
      void get().loadActivityLogs();
    } else {
      get().recordStaffActivity({
        module: 'members',
        action: 'COMPLIMENTARY_DAYS_GRANTED',
        targetType: 'member',
        targetId: member.id,
        targetLabel: `${member.fullNameEn} (#${member.memberCode})`,
        result: 'success',
        beforeSummary: `Expiry: ${oldEndDate}`,
        afterSummary: `Expiry: ${newEndDate} (+${extraDays} days · KD 0.000)`,
        details: `Admin granted +${extraDays} complimentary days. Reason: ${reason.trim()}`,
      });
    }

    saveFromState(get());
    return {
      ok: true,
      oldEndDate: oldEndDate,
      newEndDate: newEndDate,
    };
  },

  recordStaffActivity: (entry) => {
    const state = get();
    const kuwait = getKuwaitDateTime();
    const tempId = `act-${crypto.randomUUID()}`;
    const logItem: StaffActivityLog = {
      id: tempId,
      timestamp: kuwait.isoTimestamp,
      kuwaitDate: kuwait.date,
      actorUserId: state.auth.userId || state.auth.username || 'system',
      actorUsername: state.auth.username || 'system',
      actorNameEn: state.auth.displayNameEn || 'System',
      actorNameAr: state.auth.displayNameAr || 'النظام',
      actorRole: state.auth.role,
      module: entry.module,
      action: entry.action,
      targetType: entry.targetType || 'record',
      targetId: entry.targetId || '',
      targetLabel: sanitizeActivityLogText(entry.targetLabel) || '',
      result: entry.result || 'success',
      beforeSummary: sanitizeActivityLogText(entry.beforeSummary),
      afterSummary: sanitizeActivityLogText(entry.afterSummary),
      details: sanitizeActivityLogText(entry.details) || '',
    };

    set((s) => ({
      activityLogs: [logItem, ...s.activityLogs].slice(0, 500),
    }));

    if (state.backendMode === 'online' && isHttpRuntime()) {
      void oracleSync
        .recordActivityEvent({
          module: logItem.module,
          action: logItem.action,
          targetType: logItem.targetType,
          targetId: logItem.targetId,
          targetLabel: logItem.targetLabel,
          result: logItem.result,
          details: logItem.details || '',
          beforeSummary: logItem.beforeSummary,
          afterSummary: logItem.afterSummary,
        })
        .then((res) => {
          if (res.ok && res.data?.id) {
            set((s) => ({
              activityLogs: s.activityLogs.map((row) =>
                row.id === tempId ? res.data! : row
              ),
            }));
          }
        });
    }
  },

  loadActivityLogs: async (filter) => {
    const state = get();
    if (!canAccessActivityLogs(state.auth.role)) return;
    if (state.backendMode !== 'online' || !isHttpRuntime()) return;
    const res = await oracleSync.fetchActivityLogs({
      fromDate: filter?.fromDate,
      toDate: filter?.toDate,
      employee: filter?.employee,
      role: filter?.role && filter.role !== 'ALL' ? filter.role : undefined,
      module: filter?.module && filter.module !== 'ALL' ? filter.module : undefined,
      action: filter?.action,
      result: filter?.result && filter.result !== 'ALL' ? filter.result : undefined,
    });
    if (res.ok && Array.isArray(res.data)) {
      set((s) => {
        const map = new Map<string, StaffActivityLog>();
        for (const row of res.data!) map.set(row.id, row);
        for (const local of s.activityLogs) {
          if (!map.has(local.id)) map.set(local.id, local);
        }
        const merged = Array.from(map.values())
          .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
          .slice(0, 500);
        return { activityLogs: merged };
      });
    }
  },

  syncMemberGateAccess: async (memberId) => {
    const state = get();
    const member = state.members.find((m) => m.id === memberId);
    if (!member) {
      return {
        ok: false,
        status: 'failed',
        deviceDeliveryStatus: 'unknown',
        message: 'Member not found.',
      };
    }

    const todayIso = getKuwaitTodayIso();
    const eligibility = evaluateMemberGateEligibility(member, todayIso);
    const syncVersion = Math.max(1, (member.gateSyncVersion ?? 0) + 1);
    const nowIso = new Date().toISOString();

    if (state.backendMode === 'online' && isHttpRuntime()) {
      const apiRes = await oracleSync.syncMemberGateAccess(member.id, {
        memberCode: member.memberCode,
        fullNameEn: member.fullNameEn,
        zktecoPin: member.zktecoPin || member.memberCode,
        status: member.status,
        startDate: member.startDate,
        endDate: member.endDate,
        gender: member.gender,
        syncVersion,
      });

      if (apiRes.ok && apiRes.data) {
        const payload = apiRes.data;
        set((s) => ({
          members: s.members.map((m) => {
            if (m.id !== member.id) return m;
            return applyMonotonicGateSyncResult(m, {
              syncVersion: payload.syncVersion,
              status: payload.syncStatus,
              deviceDeliveryStatus: payload.deviceDeliveryStatus,
              timestamp: payload.attemptedAt,
              error: payload.syncStatus === 'failed' ? payload.message : undefined,
              historyEntry: payload.historyEntry,
            }).member;
          }),
        }));
        void get().loadActivityLogs();
        saveFromState(get());
        return {
          ok: payload.ok,
          status: payload.syncStatus,
          deviceDeliveryStatus: payload.deviceDeliveryStatus,
          message: payload.message,
        };
      }
    }

    // Honest offline / unconfigured fallback — NEVER claim live hardware sync succeeded
    const fallbackStatus: GateSyncStatus = eligibility.hasPersonMapping ? 'pending' : 'failed';
    const fallbackDevice: GateDeviceDeliveryStatus = eligibility.hasPersonMapping
      ? 'unknown'
      : 'not_applicable';
    const fallbackMsg = eligibility.hasPersonMapping
      ? `Membership saved in GymOS (${member.startDate} → ${member.endDate}). ZKBio CVSecurity API connector is not configured in this environment — queued as Pending until server-side ZKBIO_API_BASE_URL & ZKBIO_API_TOKEN are set.`
      : eligibility.message;

    const historyEntry: GateSyncHistoryEntry = {
      id: `gsync-${crypto.randomUUID()}`,
      memberId: member.id,
      memberCode: member.memberCode,
      syncVersion,
      initiatedByName: state.auth.displayNameEn,
      initiatedByRole: state.auth.role,
      action: eligibility.action,
      validityStartDate: member.startDate,
      validityEndDate: member.endDate,
      memberStatusAtSync: member.status,
      status: fallbackStatus,
      deviceDeliveryStatus: fallbackDevice,
      connectorMode: 'unconfigured',
      timestamp: nowIso,
      message: fallbackMsg,
    };

    set((s) => ({
      members: s.members.map((m) =>
        m.id === member.id
          ? applyMonotonicGateSyncResult(m, {
              syncVersion,
              status: fallbackStatus,
              deviceDeliveryStatus: fallbackDevice,
              timestamp: nowIso,
              error: fallbackStatus === 'failed' ? fallbackMsg : undefined,
              historyEntry,
            }).member
          : m
      ),
    }));

    get().recordStaffActivity({
      module: 'members',
      action: 'GATE_ACCESS_SYNC_REQUESTED',
      targetType: 'member',
      targetId: member.id,
      targetLabel: `${member.fullNameEn} (#${member.memberCode})`,
      result: fallbackStatus === 'failed' ? 'failed' : 'success',
      afterSummary: `ZKBio: ${fallbackStatus} · Device: ${fallbackDevice}`,
      details: fallbackMsg,
    });
    saveFromState(get());
    return {
      ok: fallbackStatus !== 'failed',
      status: fallbackStatus,
      deviceDeliveryStatus: fallbackDevice,
      message: fallbackMsg,
    };
  },
}));

export function ensureLegacyUsersMigrated(): Promise<void> {
  if (pendingUserMigrations.length === 0 && !pendingPlainFieldCleanup) {
    return Promise.resolve();
  }
  if (activeMigrationPromise) {
    return activeMigrationPromise;
  }

  const queue = [...pendingUserMigrations];
  const needsCleanup = pendingPlainFieldCleanup;
  pendingUserMigrations = [];
  pendingPlainFieldCleanup = false;

  activeMigrationPromise = (async () => {
    const hashedMap = new Map<string, Awaited<ReturnType<typeof hashPassword>>>();
    for (const item of queue) {
      try {
        const hashed = await hashPassword(item.plainPassword);
        hashedMap.set(item.userId, hashed);
      } catch {
        // Ignore invalid plain-text migration item without crashing
      }
    }

    if (hashedMap.size > 0 || needsCleanup) {
      useRagnosStore.setState((s) => ({
        systemUsers: s.systemUsers.map((u) => {
          const hashed = hashedMap.get(u.id);
          return hashed
            ? {
                ...u,
                passwordHash: hashed.passwordHash,
                passwordSalt: hashed.passwordSalt,
                iterations: hashed.iterations,
              }
            : u;
        }),
      }));
      saveFromState(useRagnosStore.getState());
    }
  })().finally(() => {
    activeMigrationPromise = null;
  });

  return activeMigrationPromise;
}

export async function reloadAndMigratePersistedStore(): Promise<void> {
  const reloaded = loadInitialState();
  useRagnosStore.setState({
    ...reloaded,
    oracleMode: !standaloneDemoBuild && isHttpRuntime() ? 'checking' : 'local-store-fallback',
    backendMode: !standaloneDemoBuild && isHttpRuntime() ? 'checking' : 'standalone',
  });
  await ensureLegacyUsersMigrated();
}

void ensureLegacyUsersMigrated();
