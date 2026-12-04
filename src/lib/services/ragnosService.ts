import type {
  AcademyProgram,
  AppNotification,
  AttendanceRecord,
  DailyVisitor,
  GymSettings,
  InventoryAdjustment,
  InventoryItem,
  LockerAssignmentRecord,
  LockerPlan,
  LockerUnit,
  Member,
  MemberProfileDetails,
  MembershipHistoryEntry,
  MembershipPlan,
  PaymentBreakdown,
  PaymentMethod,
  PaymentMethodConfig,
  MemberPtCheckout,
  PersonalTrainingAssignment,
  PtSessionLog,
  Receipt,
  ReceiptFormat,
  RolePermissionConfig,
  RolePermissionsMap,
  StaffActivityLog,
  StaffAttendanceRecord,
  StaffMember,
  SupportTicket,
  SystemUser,
  UserRole,
  ZktecoDevice,
  ZktecoGateEvent,
  GateSyncHistoryEntry,
  GateDeviceDeliveryStatus,
  GateSyncStatus,
} from '../../types/ragnos';
import type { OperationsCommand, OperationsDesk, OperationsDeskId } from '../operationsDesk';
import type { AcademyCommand, AcademyDeskState } from '../academyDesk';
import type { MembershipCoverage, TransferChange } from '../membershipLifecycle';
import type { MembershipUpgradePreview } from '../gymCalculations';

export const standaloneDemoBuild = import.meta.env?.VITE_DEMO_MODE === 'true';

export const FUTURE_ORACLE_ENDPOINTS = {
  baseUrl: '/api/oracle/v1',
  health: '/health',
  stream: '/stream',
  bootstrap: '/bootstrap',
  members: '/members',
  plans: '/plans',
  receipts: '/billing/receipts',
  attendance: '/attendance',
  zktecoVerifyGate: '/zkteco/verify-gate',
  zktecoDevices: '/zkteco/devices',
  zktecoEvents: '/zkteco/events',
  zktecoAdmsCdata: '/iclock/cdata',
  staff: '/staff',
  staffAttendance: '/staff-attendance',
  inventory: '/inventory',
  inventoryAdjustments: '/inventory-adjustments',
  pt: '/pt',
  ptLogs: '/pt-logs',
  lockers: '/lockers',
  lockerPlans: '/locker-plans',
  academy: '/academy',
  visitors: '/visitors',
  paymentMethods: '/payment-methods',
  activityLogs: '/activity-logs',
  settings: '/settings/gym-profile',
  users: '/users',
  rolePermissions: '/role-permissions',
  supportTickets: '/support/tickets',
} as const;

export interface OracleHealthResponse {
  ok: boolean;
  mode: 'oracle-live' | 'local-store-fallback';
  oracle: {
    configured: boolean;
    connected: boolean;
    driverMode: 'thin';
    connectionString: string;
    user: string;
    lastError: string | null;
  };
}

export interface OracleBootstrapPayload {
  settings?: GymSettings;
  rolePermissions?: RolePermissionsMap;
  systemUsers?: SystemUser[];
  plans?: MembershipPlan[];
  members?: Member[];
  attendance?: AttendanceRecord[];
  zktecoDevices?: ZktecoDevice[];
  zktecoEvents?: ZktecoGateEvent[];
  staff?: StaffMember[];
  staffAttendance?: StaffAttendanceRecord[];
  inventory?: InventoryItem[];
  inventoryAdjustments?: InventoryAdjustment[];
  receipts?: Receipt[];
  personalTraining?: PersonalTrainingAssignment[];
  ptLogs?: PtSessionLog[];
  lockers?: LockerUnit[];
  lockerAssignments?: LockerAssignmentRecord[];
  academyPrograms?: AcademyProgram[];
  dailyVisitors?: DailyVisitor[];
  supportTickets?: SupportTicket[];
  notifications?: AppNotification[];
}

export interface RagnosApiContract {
  members: {
    list: () => Promise<Member[]>;
    save: (member: Member) => Promise<Member>;
  };
  plans: {
    list: () => Promise<MembershipPlan[]>;
  };
  receipts: {
    list: () => Promise<Receipt[]>;
    issue: (receipt: Receipt) => Promise<Receipt>;
  };
  attendance: {
    list: () => Promise<AttendanceRecord[]>;
  };
  staff: {
    list: () => Promise<StaffMember[]>;
  };
  inventory: {
    list: () => Promise<InventoryItem[]>;
  };
  settings: {
    get: () => Promise<GymSettings>;
  };
}

function readCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  const pairs = document.cookie.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return '';
}

const IFRAME_FALLBACK_AUTH_KEY = 'ragnos_iframe_auth_fallback';
let memoryFallbackAuth: { token: string; csrfToken: string } | null = null;

function clearIframeFallbackAuth(): void {
  memoryFallbackAuth = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.removeItem(IFRAME_FALLBACK_AUTH_KEY);
  } catch {
    // Ignore storage access errors
  }
}

// Clear credentials persisted by older clients even before the next login.
clearIframeFallbackAuth();

function syncIframeFallbackAuth(sessionToken?: string, csrfToken?: string): void {
  // If browser accepted the CSRF cookie, rely exclusively on HttpOnly + CSRF cookies
  if (readCookie('ragnos_csrf')) {
    clearIframeFallbackAuth();
    return;
  }
  if (!sessionToken || !csrfToken) return;
  memoryFallbackAuth = { token: sessionToken, csrfToken };

}

function buildSecurityHeaders(method?: string, extra?: HeadersInit): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((extra as Record<string, string>) || {}),
  };
  const cookieCsrf = readCookie('ragnos_csrf');
  const fallback = !cookieCsrf ? memoryFallbackAuth : null;
  if (!cookieCsrf && fallback?.token) {
    headers.Authorization = `Bearer ${fallback.token}`;
  }
  const upper = (method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(upper)) {
    const csrf = cookieCsrf || fallback?.csrfToken || '';
    if (csrf) headers['x-csrf-token'] = csrf;
  }
  return headers;
}

export interface AuthUserSummary {
  id: string;
  username: string;
  fullNameEn: string;
  fullNameAr: string;
  phone?: string;
  role: UserRole;
  active: boolean;
  lastLogin: string;
}

export interface AuthSessionResponse {
  ok: boolean;
  error?: string;
  oracleMode?: 'oracle-live' | 'local-store-fallback';
  user?: AuthUserSummary;
  permissions?: RolePermissionsMap | RolePermissionConfig;
  sessionToken?: string;
  csrfToken?: string;
}

export interface AuthApiResult<T> {
  status: number;
  data: T | null;
  backendResponded: boolean;
}

async function authJson<T>(path: string, init?: RequestInit): Promise<AuthApiResult<T>> {
  if (standaloneDemoBuild || typeof window === 'undefined' || typeof fetch !== 'function') {
    return { status: 0, data: null, backendResponded: false };
  }
  try {
    const res = await fetch(`/api/auth${path}`, {
      credentials: 'include',
      ...init,
      headers: buildSecurityHeaders(init?.method, init?.headers),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    const text = await res.text();
    const trimmed = text.trim();
    const looksJson =
      contentType.toLowerCase().includes('application/json') ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[');
    if (!looksJson || !trimmed) {
      return { status: res.status, data: null, backendResponded: false };
    }
    const parsed = JSON.parse(trimmed) as T;
    if (!parsed || typeof parsed !== 'object') {
      return { status: res.status, data: null, backendResponded: false };
    }
    return { status: res.status, data: parsed, backendResponded: true };
  } catch {
    return { status: 0, data: null, backendResponded: false };
  }
}

export const authApi = {
  login: async (username: string, password: string, rememberMe = true) => {
    const res = await authJson<AuthSessionResponse>('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, rememberMe }),
    });
    if (res.data?.ok) {
      syncIframeFallbackAuth(res.data.sessionToken, res.data.csrfToken);
    }
    return res;
  },
  logout: async () => {
    const res = await authJson<{ ok: boolean }>('/logout', { method: 'POST' });
    clearIframeFallbackAuth();
    return res;
  },
  me: async () => {
    const res = await authJson<AuthSessionResponse>('/me', { method: 'GET' });
    if (res.status === 401) {
      clearIframeFallbackAuth();
    }
    return res;
  },
  changePassword: async (currentPassword: string, newPassword: string) => {
    const res = await authJson<{
      ok: boolean;
      error?: string;
      sessionToken?: string;
      csrfToken?: string;
    }>('/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (res.data?.ok) {
      syncIframeFallbackAuth(res.data.sessionToken, res.data.csrfToken);
    }
    return res;
  },
  listUsers: () =>
    authJson<{ ok: boolean; data?: AuthUserSummary[]; error?: string }>('/users', {
      method: 'GET',
    }),
  createUser: (payload: {
    id?: string;
    username: string;
    fullNameEn: string;
    fullNameAr: string;
    phone?: string;
    password: string;
    role: UserRole;
    active?: boolean;
  }) =>
    authJson<{ ok: boolean; data?: AuthUserSummary; error?: string }>('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  setUserPassword: (userId: string, newPassword: string) =>
    authJson<{ ok: boolean; error?: string }>(`/users/${encodeURIComponent(userId)}/password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }),
  setUserRole: (userId: string, role: UserRole) =>
    authJson<{ ok: boolean; data?: AuthUserSummary; error?: string }>(
      `/users/${encodeURIComponent(userId)}/role`,
      {
        method: 'PUT',
        body: JSON.stringify({ role }),
      }
    ),
  setUserActive: (userId: string, active?: boolean) =>
    authJson<{ ok: boolean; data?: AuthUserSummary; error?: string }>(
      `/users/${encodeURIComponent(userId)}/active`,
      {
        method: 'PUT',
        body: JSON.stringify(active === undefined ? {} : { active }),
      }
    ),
  deleteUser: (userId: string) =>
    authJson<{ ok: boolean; error?: string }>(`/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
};

async function apiJson<T>(path: string, init?: RequestInit): Promise<T | null> {
  if (standaloneDemoBuild || typeof window === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`${FUTURE_ORACLE_ENDPOINTS.baseUrl}${path}`, {
      credentials: 'include',
      ...init,
      headers: buildSecurityHeaders(init?.method, init?.headers),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; data?: T };
    return json?.data ?? (json as unknown as T);
  } catch {
    return null;
  }
}

export interface StrictApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  message?: string;
  idempotentReplay?: boolean;
}

async function apiJsonStrict<T>(path: string, init?: RequestInit): Promise<StrictApiResult<T>> {
  if (standaloneDemoBuild || typeof window === 'undefined' || typeof fetch !== 'function') {
    return { ok: false, status: 0, error: 'NO_FETCH' };
  }
  try {
    const res = await fetch(`${FUTURE_ORACLE_ENDPOINTS.baseUrl}${path}`, {
      credentials: 'include',
      ...init,
      headers: buildSecurityHeaders(init?.method, init?.headers),
    });
    const text = await res.text();
    const parsed = text.trim()
      ? (JSON.parse(text) as {
          ok?: boolean;
          data?: T;
          error?: string;
          message?: string;
          idempotentReplay?: boolean;
        })
      : {};
    if (!res.ok || parsed.ok === false) {
      return {
        ok: false,
        status: res.status,
        error: parsed.error || `HTTP_${res.status}`,
        message: parsed.message,
      };
    }
    return {
      ok: true,
      status: res.status,
      data: parsed.data,
      idempotentReplay: parsed.idempotentReplay,
    };
  } catch {
    return { ok: false, status: 0, error: 'NETWORK_ERROR' };
  }
}

export const operationsDeskService = {
  load: (key: OperationsDeskId) => apiJsonStrict<OperationsDesk>(`/operations-desk/${key}`),
  save: (key: OperationsDeskId, command: OperationsCommand) =>
    apiJsonStrict<{ state: OperationsDesk; customerId?: string; receiptId?: string }>(
      `/operations-desk/${key}`, { method: 'POST', body: JSON.stringify(command) }
    ),
};

export const academyDeskService = {
  load: () => apiJsonStrict<AcademyDeskState>('/academy-desk'),
  save: (command: AcademyCommand) => apiJsonStrict<{ state: AcademyDeskState; kidId?: string; receiptId?: string }>(
    '/academy-desk', { method: 'POST', body: JSON.stringify(command) }
  ),
};

export async function checkOracleHealth(): Promise<OracleHealthResponse | null> {
  if (standaloneDemoBuild || typeof window === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`${FUTURE_ORACLE_ENDPOINTS.baseUrl}${FUTURE_ORACLE_ENDPOINTS.health}`, {
      credentials: 'include',
    });
    if (!res.ok) return null;
    const contentType = res.headers?.get?.('content-type') || '';
    const text = await res.text();
    const trimmed = text.trim();
    if (!contentType.toLowerCase().includes('application/json') && !trimmed.startsWith('{')) {
      return null;
    }
    const parsed = JSON.parse(trimmed) as Partial<OracleHealthResponse>;
    if (typeof parsed?.ok !== 'boolean' || typeof parsed?.mode !== 'string') {
      return null;
    }
    return parsed as OracleHealthResponse;
  } catch {
    return null;
  }
}

export async function fetchOracleBootstrap(): Promise<OracleBootstrapPayload | null> {
  return apiJson<OracleBootstrapPayload>(FUTURE_ORACLE_ENDPOINTS.bootstrap);
}

export async function previewMemberUpgradeViaOracle(
  memberId: string,
  payload: { newPlanId: string; proposedStartDate?: string; discountKwd?: number }
): Promise<StrictApiResult<MembershipUpgradePreview>> {
  return apiJsonStrict<MembershipUpgradePreview>(
    `${FUTURE_ORACLE_ENDPOINTS.members}/${encodeURIComponent(memberId)}/upgrade-preview`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function upgradeMemberViaOracle(
  memberId: string,
  payload: {
    newPlanId: string;
    proposedStartDate?: string;
    discountKwd?: number;
    discountReason?: string;
    paymentMethod: PaymentMethod;
    paymentBreakdown?: PaymentBreakdown;
    knetCardBrand?: Receipt['knetCardBrand'];
    format: ReceiptFormat;
    idempotencyKey: string;
    note?: string;
    remarks?: string;
  }
): Promise<
  StrictApiResult<{
    member?: Member;
    receipt: Receipt;
    historyEntry?: MembershipHistoryEntry;
  }>
> {
  return apiJsonStrict(
    `${FUTURE_ORACLE_ENDPOINTS.members}/${encodeURIComponent(memberId)}/upgrade`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function saveReceiptStrictViaOracle(
  receipt: Receipt,
  membershipPlanId?: string,
): Promise<StrictApiResult<Receipt & { billingMember?: Member }>> {
  return apiJsonStrict(
    FUTURE_ORACLE_ENDPOINTS.receipts,
    {
      method: 'POST',
      body: JSON.stringify({ ...receipt, membershipPlanId }),
    }
  );
}

export async function verifyZktecoGateViaOracle(payload: {
  deviceId?: string;
  deviceSerial?: string;
  zktecoPin?: string;
  memberCode?: string;
  confidencePercent?: number;
  direction?: 'auto' | 'entry' | 'exit';
  snapshotUrl?: string;
}) {
  return apiJson<Record<string, unknown>>(FUTURE_ORACLE_ENDPOINTS.zktecoVerifyGate, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export const oracleSync = {
  saveMember: (m: Member) =>
    apiJsonStrict<Member>(FUTURE_ORACLE_ENDPOINTS.members, {
      method: 'POST', body: JSON.stringify({
        ...m, civilId: /^\d{12}$/.test(m.civilId ?? '') ? m.civilId : undefined,
      }),
    }),
  saveMemberProfile: (id: string, profile: MemberProfileDetails) =>
    apiJsonStrict(`${FUTURE_ORACLE_ENDPOINTS.members}/${encodeURIComponent(id)}/profile`, {
      method: 'PATCH', body: JSON.stringify({
        ...profile, civilId: /^\d{12}$/.test(profile.civilId ?? '') ? profile.civilId : undefined,
      }),
    }),
  changeMembershipState: (id: string, action: 'freeze' | 'unfreeze') =>
    apiJsonStrict<MembershipCoverage>(`${FUTURE_ORACLE_ENDPOINTS.members}/${encodeURIComponent(id)}/membership-state`, {
      method: 'POST', body: JSON.stringify({ action }),
    }),
  transferMembership: (id: string, recipientId: string, correctsId?: string) =>
    apiJsonStrict<TransferChange[]>(`${FUTURE_ORACLE_ENDPOINTS.members}/${encodeURIComponent(id)}/transfers`, {
      method: 'POST', body: JSON.stringify({ recipientId, correctsId }),
    }),
  saveMembersBulk: (members: Member[]) =>
    apiJsonStrict<unknown>(`${FUTURE_ORACLE_ENDPOINTS.members}/bulk`, {
      method: 'POST',
      body: JSON.stringify({ members }),
    }),
  deleteMember: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.members}/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  savePlan: (p: MembershipPlan) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.plans, { method: 'POST', body: JSON.stringify(p) }),
  deletePlan: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.plans}/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  saveReceipt: (r: Receipt) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.receipts, {
      method: 'POST',
      body: JSON.stringify(r),
    }),
  deleteReceipt: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.receipts}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  saveAttendance: (a: AttendanceRecord) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.attendance, { method: 'POST', body: JSON.stringify(a) }),
  deleteAttendance: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.attendance}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  saveZktecoDevice: (d: ZktecoDevice) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.zktecoDevices, {
      method: 'POST',
      body: JSON.stringify(d),
    }),
  deleteZktecoDevice: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.zktecoDevices}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  clearZktecoEvents: () =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.zktecoEvents, { method: 'DELETE' }),

  saveStaff: (s: StaffMember) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.staff, { method: 'POST', body: JSON.stringify(s) }),
  deleteStaff: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.staff}/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  saveStaffAttendance: (sa: StaffAttendanceRecord) =>
    apiJsonStrict<StaffAttendanceRecord>(FUTURE_ORACLE_ENDPOINTS.staffAttendance, {
      method: 'POST',
      body: JSON.stringify(sa),
    }),
  deleteStaffAttendance: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.staffAttendance}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  saveInventoryItem: (i: InventoryItem) =>
    apiJsonStrict<InventoryItem>(FUTURE_ORACLE_ENDPOINTS.inventory, { method: 'POST', body: JSON.stringify(i) }),
  deleteInventoryItem: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.inventory}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  saveInventoryAdjustment: (adj: InventoryAdjustment) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.inventoryAdjustments, {
      method: 'POST',
      body: JSON.stringify(adj),
    }),
  deleteInventoryAdjustment: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.inventoryAdjustments}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  checkoutMemberPt: (input: MemberPtCheckout) =>
    apiJsonStrict<{ receipt: Receipt; assignment: PersonalTrainingAssignment }>(`${FUTURE_ORACLE_ENDPOINTS.pt}/checkout`, {
      method: 'POST', body: JSON.stringify(input),
    }),
  savePtAssignment: (pt: PersonalTrainingAssignment) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.pt, { method: 'POST', body: JSON.stringify(pt) }),
  deletePtAssignment: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.pt}/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  savePtLog: (log: PtSessionLog) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.ptLogs, { method: 'POST', body: JSON.stringify(log) }),
  deletePtLog: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.ptLogs}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  updateLockerSize: (id: string, size: LockerUnit['size']) =>
    apiJsonStrict(`${FUTURE_ORACLE_ENDPOINTS.lockers}/${encodeURIComponent(id)}/size`, {
      method: 'PATCH', body: JSON.stringify({ size }),
    }),
  saveLocker: (l: LockerUnit) =>
    apiJsonStrict<LockerUnit>(FUTURE_ORACLE_ENDPOINTS.lockers, {
      method: 'POST', body: JSON.stringify(l),
    }),
  saveLockersBulk: (lockers: LockerUnit[]) =>
    apiJsonStrict<LockerUnit[]>(`${FUTURE_ORACLE_ENDPOINTS.lockers}/bulk`, {
      method: 'POST',
      body: JSON.stringify({ lockers }),
    }),
  deleteLockers: (ids: string[]) =>
    apiJsonStrict<string[]>(`${FUTURE_ORACLE_ENDPOINTS.lockers}/bulk-delete`, {
      method: 'POST', body: JSON.stringify({ ids }),
    }),

  saveAcademyProgram: (a: AcademyProgram) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.academy, { method: 'POST', body: JSON.stringify(a) }),
  deleteAcademyProgram: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.academy}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  saveVisitor: (v: DailyVisitor) =>
    apiJson(FUTURE_ORACLE_ENDPOINTS.visitors, { method: 'POST', body: JSON.stringify(v) }),
  deleteVisitor: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.visitors}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  saveSettings: (s: GymSettings) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.settings, { method: 'PUT', body: JSON.stringify(s) }),

  saveSystemUser: (u: SystemUser) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.users, { method: 'POST', body: JSON.stringify(u) }),
  deleteSystemUser: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.users}/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  saveRolePermission: (role: UserRole, config: RolePermissionConfig) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.rolePermissions, {
      method: 'PUT',
      body: JSON.stringify({ role, config }),
    }),

  saveSupportTicket: (t: SupportTicket) =>
    void apiJson(FUTURE_ORACLE_ENDPOINTS.supportTickets, {
      method: 'POST',
      body: JSON.stringify(t),
    }),
  deleteSupportTicket: (id: string) =>
    void apiJson(`${FUTURE_ORACLE_ENDPOINTS.supportTickets}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Modules 5, 7, 9, 10 API calls
  fetchLockerPlans: () =>
    apiJsonStrict<LockerPlan[]>(FUTURE_ORACLE_ENDPOINTS.lockerPlans),
  saveLockerPlan: (p: LockerPlan) =>
    apiJsonStrict<LockerPlan>(FUTURE_ORACLE_ENDPOINTS.lockerPlans, {
      method: 'POST',
      body: JSON.stringify(p),
    }),
  deleteLockerPlan: (id: string) =>
    apiJsonStrict(`${FUTURE_ORACLE_ENDPOINTS.lockerPlans}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  assignLockerAtomic: (
    lockerId: string,
    payload: {
      memberId: string;
      memberCode?: string;
      memberNameEn?: string;
      memberNameAr?: string;
      memberPhone?: string;
      memberGender?: 'men' | 'women';
      lockerPlanId: string;
      startDate: string;
      endDate: string;
      discountKwd?: number;
      paymentMethodConfigId?: string;
      paymentMethod?: PaymentMethod;
      paymentBreakdown?: PaymentBreakdown;
      knetCardBrand?: Receipt['knetCardBrand'];
      isRenewal?: boolean;
      format?: ReceiptFormat;
      idempotencyKey: string;
      remarks?: string;
    }
  ) =>
    apiJsonStrict<{ assignment: LockerAssignmentRecord; receipt: Receipt; locker: LockerUnit }>(
      `${FUTURE_ORACLE_ENDPOINTS.lockers}/${encodeURIComponent(lockerId)}/assign`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  releaseLocker: (lockerId: string, memberId: string, receiptId: string | null) =>
    apiJsonStrict<{ locker: LockerUnit; assignment?: LockerAssignmentRecord }>(
      `${FUTURE_ORACLE_ENDPOINTS.lockers}/${encodeURIComponent(lockerId)}/release`,
      { method: 'POST', body: JSON.stringify({ memberId, receiptId }) }
    ),

  fetchPaymentMethods: () =>
    apiJsonStrict<PaymentMethodConfig[]>(FUTURE_ORACLE_ENDPOINTS.paymentMethods),
  savePaymentMethod: (pm: PaymentMethodConfig) =>
    apiJsonStrict<PaymentMethodConfig>(FUTURE_ORACLE_ENDPOINTS.paymentMethods, {
      method: 'POST',
      body: JSON.stringify(pm),
    }),
  deleteOrArchivePaymentMethod: (id: string) =>
    apiJsonStrict<PaymentMethodConfig | null>(
      `${FUTURE_ORACLE_ENDPOINTS.paymentMethods}/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  grantComplimentaryDays: (
    memberId: string,
    payload: {
      extraDays: number;
      reason: string;
      idempotencyKey: string;
      currentEndDate?: string;
      memberNameEn?: string;
      memberCode?: string;
    }
  ) =>
    apiJsonStrict<{
      memberId: string;
      oldEndDate: string;
      newEndDate: string;
      extraDays: number;
      reason: string;
      revenueImpactKwd: number;
      gateSyncStatus: GateSyncStatus;
      grantedBy: string;
      timestamp: string;
    }>(`${FUTURE_ORACLE_ENDPOINTS.members}/${encodeURIComponent(memberId)}/complimentary-days`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  fetchActivityLogs: (query?: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v && v !== 'all') qs.set(k, v);
      }
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiJsonStrict<StaffActivityLog[]>(`${FUTURE_ORACLE_ENDPOINTS.activityLogs}${suffix}`);
  },
  recordActivityEvent: (payload: {
    module: string;
    action: string;
    targetType?: string;
    targetId?: string;
    targetLabel?: string;
    result?: 'success' | 'denied' | 'failed';
    details: string;
    beforeSummary?: string;
    afterSummary?: string;
  }) =>
    apiJsonStrict<StaffActivityLog>(`${FUTURE_ORACLE_ENDPOINTS.activityLogs}/event`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncMemberGateAccess: (
    memberId: string,
    payload: {
      memberCode?: string;
      fullNameEn?: string;
      zktecoPin?: string | null;
      status?: 'active' | 'expired' | 'frozen' | 'cancelled';
      startDate?: string;
      endDate?: string;
      gender?: 'men' | 'women';
      syncVersion?: number;
    }
  ) =>
    apiJsonStrict<{
      ok: boolean;
      memberId: string;
      connectorConfigured: boolean;
      action: 'grant_validity' | 'revoke_access';
      syncStatus: GateSyncStatus;
      deviceDeliveryStatus: GateDeviceDeliveryStatus;
      syncVersion: number;
      attemptedAt: string;
      succeededAt?: string;
      message: string;
      historyEntry: GateSyncHistoryEntry;
    }>(`${FUTURE_ORACLE_ENDPOINTS.members}/${encodeURIComponent(memberId)}/sync-gate-access`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function subscribeGateStream(onEvent: () => void): () => void {
  if (standaloneDemoBuild || typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }
  const source = new EventSource(
    `${FUTURE_ORACLE_ENDPOINTS.baseUrl}${FUTURE_ORACLE_ENDPOINTS.stream}`
  );
  source.onmessage = (evt) => {
    try {
      const parsed = JSON.parse(evt.data) as { type?: string };
      if (parsed.type === 'gate_event' || parsed.type === 'attendance_updated') {
        onEvent();
      }
    } catch {
      // Ignore malformed SSE message
    }
  };
  return () => {
    source.close();
  };
}
