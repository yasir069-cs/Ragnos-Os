export type Language = 'en' | 'ar';
export type ThemeMode = 'light' | 'dark';
export type UserRole = 'master_key' | 'admin' | 'manager' | 'reception' | 'trainer';
export type GenderSection = 'men' | 'women';
export type PlanGenderEligibility = 'both' | 'men' | 'women';

export type NavSection =
  | 'dashboard'
  | 'members'
  | 'plans'
  | 'billing'
  | 'attendance'
  | 'personal_training'
  | 'lockers'
  | 'academy'
  | 'visitors'
  | 'trainers'
  | 'inventory'
  | 'reports'
  | 'activity_logs'
  | 'settings'
  | 'support';

export type MemberStatus = 'active' | 'expired' | 'frozen' | 'cancelled';

export type ReferralSource =
  | 'instagram'
  | 'snapchat'
  | 'tiktok'
  | 'google_maps'
  | 'friend_referral'
  | 'walk_in'
  | 'promotion'
  | 'other';

export type MembershipHistoryAction =
  | 'initial_purchase'
  | 'renewal'
  | 'upgrade'
  | 'plan_change'
  | 'visitor_conversion'
  | 'complimentary_days';

export interface MembershipTransfer {
  id: string;
  sourceId: string;
  recipientId: string;
  sourceNameEn: string;
  sourceNameAr: string;
  recipientNameEn: string;
  recipientNameAr: string;
  planId: string;
  startDate: string;
  endDate: string;
  freezeDaysUsed: number;
  previousCoverage: {
    planId: string;
    startDate: string;
    endDate: string;
    status: MemberStatus;
    freezeDaysUsed: number;
    frozenAt?: string;
  };
  correctsId?: string;
}

export interface MembershipHistoryEntry {
  id: string;
  memberId: string;
  action: MembershipHistoryAction;
  oldPlanId?: string;
  oldPlanNameEn?: string;
  oldPlanNameAr?: string;
  newPlanId: string;
  newPlanNameEn: string;
  newPlanNameAr: string;
  oldStartDate?: string;
  oldEndDate?: string;
  newStartDate: string;
  newEndDate: string;
  durationLabelEn: string;
  durationLabelAr: string;
  bonusDaysIncluded: number;
  complimentaryDays?: number;
  reason?: string;
  idempotencyKey?: string;
  grossKwd: number;
  discountKwd: number;
  netKwd: number;
  receiptId?: string;
  receiptNumber?: string;
  performedByName: string;
  performedByRole: UserRole;
  timestamp: string;
  transfer?: MembershipTransfer & { direction: 'sent' | 'received' | 'reversed' };
  note?: string;
}

export type GateSyncStatus = 'pending' | 'synced' | 'failed';
export type GateDeviceDeliveryStatus = 'confirmed' | 'pending_device' | 'not_applicable' | 'unknown';

export interface GateSyncHistoryEntry {
  id: string;
  memberId: string;
  memberCode: string;
  syncVersion: number;
  initiatedByName: string;
  initiatedByRole: UserRole;
  action: 'grant_validity' | 'revoke_access';
  validityStartDate: string;
  validityEndDate: string;
  memberStatusAtSync: MemberStatus;
  status: GateSyncStatus;
  deviceDeliveryStatus: GateDeviceDeliveryStatus;
  connectorMode: 'zkbio_api' | 'unconfigured' | 'offline';
  timestamp: string;
  message: string;
}

export interface Member {
  id: string;
  memberCode: string;
  fullNameEn: string;
  fullNameAr: string;
  phone: string; // 8 digits stored with +965 prefix or normalized
  civilId?: string;
  civilIdPhotoUrl?: string;
  dob?: string; // YYYY-MM-DD
  occupation?: string;
  address: string;
  nationality: string;
  gender: GenderSection;
  emergencyContact: string;
  photoUrl?: string;
  referralSource?: ReferralSource;
  referralDetails?: string;
  planId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: MemberStatus;
  freezeDaysUsed: number;
  frozenAt?: string;
  assignedTrainerId?: string;
  zktecoPin?: string;
  faceEnrolled?: boolean;
  faceEnrolledAt?: string;
  planHistory?: MembershipHistoryEntry[];
  remainingVisits?: number;
  sourceVisitorId?: string;
  gateSyncPending?: boolean;
  gateSyncStatus?: GateSyncStatus;
  gateSyncVersion?: number;
  gateSyncLastAttemptAt?: string;
  gateSyncLastSuccessAt?: string;
  gateSyncLastError?: string;
  gateSyncDeviceDelivery?: GateDeviceDeliveryStatus;
  gateSyncHistory?: GateSyncHistoryEntry[];
  createdAt: string;
}

export type MemberProfileDetails = Pick<Member,
  'fullNameEn' | 'fullNameAr' | 'phone' | 'civilId' | 'dob' | 'occupation' | 'address' |
  'nationality' | 'gender' | 'emergencyContact' | 'photoUrl' | 'referralSource' | 'referralDetails'
>;

export type PlanOfferCategory = 'standard' | 'special_offer' | 'male_offer';
export type PlanDurationUnit = 'days' | 'months';

export interface MembershipPlan {
  id: string;
  nameEn: string;
  nameAr: string;
  durationDays: number;
  durationUnit?: PlanDurationUnit;
  durationMonths?: number;
  bonusDays?: number;
  offerCategory?: PlanOfferCategory;
  badgeEn?: string;
  badgeAr?: string;
  priceKwd: number;
  freezeDaysAllowed: number;
  featuresEn: string[];
  featuresAr: string[];
  genderEligibility: PlanGenderEligibility;
  isActive: boolean;
  isVip?: boolean;
}

export type ReceiptItemCategory =
  | 'membership'
  | 'pt'
  | 'academy'
  | 'locker'
  | 'protein'
  | 'creatine'
  | 'admission_fee'
  | 'other';

export interface ReceiptLineItem {
  id: string;
  category: ReceiptItemCategory;
  descriptionEn: string;
  descriptionAr: string;
  quantity: number;
  unitPriceKwd: number;
  inventoryItemId?: string;
}

export type PaymentStatus = 'PAID' | 'CANCELLED';
export type ReceiptFormat = 'A4' | '80mm';
export type PaymentMethod = 'knet' | 'cash' | 'card' | 'bank_transfer' | 'split';
export type KnetCardBrand = 'mastercard' | 'visa';

export interface PaymentBreakdown {
  cashKwd: number;
  knetKwd: number;
  cardKwd: number;
  bankTransferKwd: number;
}

export interface PaymentMethodConfig {
  id: string;
  code: string; // built-in codes: 'knet' | 'cash' | 'card' | 'bank_transfer' or custom slug
  channelBucket: 'knet' | 'cash' | 'card' | 'bank_transfer';
  nameEn: string;
  nameAr: string;
  enabled: boolean;
  archived: boolean;
  isBuiltIn?: boolean;
  allowedRoles: UserRole[];
  allowedUserIds: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface GymProfileSnapshot {
  gymNameEn: string;
  gymNameAr: string;
  taglineEn: string;
  taglineAr: string;
  logoUrl: string;
  logoBackdrop?: 'dark' | 'light';
  addressEn: string;
  addressAr: string;
  phone: string;
  email: string;
  website: string;
  instagram?: string;
  operatingHoursEn?: string;
  operatingHoursAr?: string;
  crNumber: string;
  termsEn: string;
  termsAr: string;
  signatureName: string;
  stampLabel: string;
  showStamp: boolean;
  receiptFooterEn: string;
  receiptFooterAr: string;
}

export type ReceiptPurpose =
  | 'membership'
  | 'renewal'
  | 'upgrade'
  | 'locker_rental'
  | 'visitor_pass'
  | 'pt_package'
  | 'academy_program'
  | 'store_product'
  | 'other_service';

export interface Receipt {
  id: string;
  receiptNumber: string;
  createdAt: string; // ISO string
  memberId: string;
  visitorId?: string;
  purpose?: ReceiptPurpose;
  linkedEntityId?: string;
  idempotencyKey?: string;
  memberNameEn: string;
  memberNameAr: string;
  memberCode: string;
  memberPhone: string;
  memberGender: GenderSection;
  membershipStartDate?: string;
  membershipEndDate?: string;
  items: ReceiptLineItem[];
  subtotalKwd: number;
  discountKwd: number;
  discountReason?: string;
  remarks?: string;
  approvedBy?: string;
  taxRatePercent: number;
  taxAmountKwd: number;
  lockerDepositKwd: number;
  grandTotalKwd: number;
  paidAmountKwd: number;
  paymentMethod?: PaymentMethod;
  paymentMethodId?: string;
  paymentMethodLabelEn?: string;
  paymentMethodLabelAr?: string;
  knetCardBrand?: KnetCardBrand;
  paymentBreakdown?: PaymentBreakdown;
  status: PaymentStatus;
  format: ReceiptFormat;
  createdByRole: UserRole;
  createdByName: string;
  gymSnapshot: GymProfileSnapshot;
}

export interface AttendanceRecord {
  id: string;
  sourceEventId?: string;
  memberId: string;
  memberCode: string;
  memberNameEn: string;
  memberNameAr: string;
  memberPhone?: string;
  membershipEndDate?: string;
  gender: GenderSection;
  date: string; // YYYY-MM-DD
  checkInTime: string; // HH:mm or HH:mm:ss
  checkOutTime?: string; // HH:mm or HH:mm:ss
  verifiedBy: string;
  checkInPhotoUrl?: string;
  accessResult?: 'granted' | 'denied';
  denialReason?: string;
  status?: 'checked_in' | 'checked_out' | 'cancelled' | 'denied';
  source?: 'manual_desk' | 'zkteco_gate';
  gateDeviceId?: string;
  gateDeviceName?: string;
  gateLatencyMs?: number;
  checkOutSource?: 'manual_desk' | 'zkteco_gate';
  checkOutDeviceName?: string;
  checkOutLatencyMs?: number;
}

export type StaffRole = 'Senior Coach' | 'Trainer' | 'Reception' | 'Manager';
export type StaffStatus = 'active' | 'on_leave' | 'inactive';
export type ShiftType = 'day' | 'night';

export interface StaffMember {
  id: string;
  staffCode: string;
  fullNameEn: string;
  fullNameAr: string;
  role: StaffRole;
  specialtyEn: string;
  specialtyAr: string;
  phone: string;
  email: string;
  civilId?: string;
  dob?: string;
  hireDate: string;
  idCardValidThru?: string;
  nationality: string;
  address?: string;
  emergencyContact: string;
  salaryKwd: number;
  shiftType: ShiftType;
  shiftEn: string;
  shiftAr: string;
  prayerBreakTime: string;
  mealBreakTime: string; // Lunch break (day) or Dinner break (night)
  genderAssignment: PlanGenderEligibility;
  status: StaffStatus;
  photoUrl?: string;
}

export interface StaffAttendanceRecord {
  id: string;
  staffId: string;
  staffCode: string;
  staffNameEn: string;
  staffNameAr: string;
  role: StaffRole;
  shiftType: ShiftType;
  date: string; // YYYY-MM-DD
  loginTime: string; // HH:mm
  logoutTime?: string; // HH:mm
  prayerBreakStart?: string; // HH:mm
  prayerBreakEnd?: string; // HH:mm
  mealBreakType: 'lunch' | 'dinner';
  mealBreakStart?: string; // HH:mm
  mealBreakEnd?: string; // HH:mm
  status?: 'active' | 'completed' | 'cancelled';
}

export type InventoryCategory =
  | 'Protein'
  | 'Creatine'
  | 'Supplements'
  | 'Accessories'
  | 'Other';

export interface InventoryItem {
  id: string;
  sku: string;
  nameEn: string;
  nameAr: string;
  category: InventoryCategory;
  purchasePriceKwd: number;
  sellingPriceKwd: number;
  stock: number;
  lowStockThreshold: number;
  batchNumber: string;
  expiryDate: string; // YYYY-MM-DD
  isActive?: boolean;
}

export interface InventoryAdjustment {
  id: string;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  delta: number;
  reason: string;
  adjustedBy: string;
  createdAt: string;
  cancelled?: boolean;
}

export interface GymSettings extends GymProfileSnapshot {
  branchNameEn?: string;
  branchNameAr?: string;
  receiptPrefix: string;
  primaryColor: string;
  accentColor: string;
  defaultReceiptFormat: ReceiptFormat;
  taxRatePercent: number;
  roundingDecimals: number;
  maxDiscountPercent: number;
  ramadanModeEnabled: boolean;
  ramadanHoursEn: string;
  ramadanHoursAr: string;
}

export interface SystemUser {
  id: string;
  username: string;
  fullNameEn: string;
  fullNameAr: string;
  phone?: string;
  passwordHash?: string;
  passwordSalt?: string;
  iterations?: number;
  role: UserRole;
  active: boolean;
  lastLogin: string;
}

export type PtCategory = 'gym_adult' | 'gym_youth' | 'swimming_private' | 'swimming_group';

export interface MemberPtCheckout {
  requestId: string;
  memberId: string;
  trainerId: string;
  planId: string;
  expectedFee: number;
  expectedUnits: number;
  expectedDuration: number;
  paymentMethodId?: string;
  paymentBreakdown: PaymentBreakdown;
  knetCardBrand?: KnetCardBrand;
  format: ReceiptFormat;
  remarks?: string;
}

export interface PersonalTrainingAssignment {
  id: string;
  planId?: string;
  memberId: string;
  clientType?: 'member' | 'non_member';
  walkInNameEn?: string;
  walkInNameAr?: string;
  walkInPhone?: string;
  walkInDob?: string;
  category?: PtCategory;
  sessionDurationMins?: number;
  trainerId: string;
  packageNameEn: string;
  packageNameAr: string;
  totalSessions: number;
  completedSessions: number;
  priceKwd: number;
  paymentMethod?: PaymentMethod;
  paymentBreakdown?: PaymentBreakdown;
  receiptId?: string;
  startDate: string;
  goalEn: string;
  goalAr: string;
  status: 'active' | 'completed' | 'cancelled';
}

export interface PtSessionLog {
  id: string;
  assignmentId: string;
  memberId: string;
  trainerId: string;
  date: string;
  time: string;
  notes: string;
}

export type LockerSize = 'small' | 'big';
export type LockerStatus = 'available' | 'occupied' | 'maintenance';

export interface LockerPlan {
  id: string;
  size?: LockerSize;
  durationMonths?: number;
  nameEn: string;
  nameAr: string;
  durationDays: number;
  feeKwd: number;
  depositKwd?: number;
  isActive: boolean;
}

export interface LockerAssignmentRecord {
  id: string;
  lockerId: string;
  lockerNumber: string;
  zone: string;
  gender: GenderSection;
  memberId: string;
  memberCode: string;
  memberNameEn: string;
  memberNameAr: string;
  planId?: string;
  planNameEn: string;
  planNameAr: string;
  startDate: string;
  endDate: string;
  feeKwd: number;
  discountKwd: number;
  paidKwd: number;
  paymentMethodLabelEn: string;
  paymentMethodLabelAr: string;
  receiptId?: string;
  receiptNumber?: string;
  action: 'assigned' | 'renewed' | 'released' | 'maintenance';
  performedByName: string;
  performedByRole: UserRole;
  timestamp: string;
}

export interface LockerUnit {
  id: string;
  size?: LockerSize;
  lockerNumber: string;
  gender: GenderSection;
  zone?: string;
  status: LockerStatus;
  assignedMemberId?: string;
  planId?: string;
  planNameEn?: string;
  planNameAr?: string;
  receiptId?: string;
  receiptNumber?: string;
  monthlyFeeKwd: number;
  depositKwd: number;
  startDate?: string;
  endDate?: string;
}

export interface AcademyWeeklySlot {
  sun: string;
  mon: string;
  tue: string;
  wed: string;
  thu: string;
  fri: string;
  sat: string;
}

export interface AcademyProgram {
  id: string;
  nameEn: string;
  nameAr: string;
  discipline: string;
  coachId: string;
  genderEligibility: PlanGenderEligibility;
  ageGroup: string;
  classesCount?: number;
  sessionDurationMins?: number;
  scheduleEn: string;
  scheduleAr: string;
  policyEn?: string;
  policyAr?: string;
  weeklySlots?: AcademyWeeklySlot;
  feeKwd: number;
  paymentMethod?: PaymentMethod;
  paymentBreakdown?: PaymentBreakdown;
  receiptId?: string;
  capacity: number;
  enrolledMemberIds: string[];
  isActive: boolean;
}

export type DailyVisitorPlan = '1_day' | '1_week' | '2_weeks' | 'visit_5' | 'visit_10';
export type VisitorPassType = 'time_based' | 'visit_count';

export interface DailyVisitor {
  id: string;
  visitorCode: string;
  fullNameEn: string;
  fullNameAr: string;
  phone: string;
  civilId?: string;
  gender: GenderSection;
  visitDate: string;
  passType?: VisitorPassType;
  passPlan?: DailyVisitorPlan;
  validUntilDate?: string;
  totalVisits?: number;
  usedVisits?: number;
  checkInTime: string;
  checkOutTime?: string;
  passFeeKwd: number;
  purposeEn: string;
  purposeAr: string;
  paymentMethod?: PaymentMethod;
  paymentMethodId?: string;
  paymentMethodLabelEn?: string;
  paymentMethodLabelAr?: string;
  paymentBreakdown?: PaymentBreakdown;
  receiptId?: string;
  convertedMemberId?: string;
  convertedMemberCode?: string;
  convertedAt?: string;
  conversionReceiptId?: string;
  status?: 'active' | 'checked_out' | 'cancelled';
}

export type ActivityLogResult = 'success' | 'denied' | 'failed';

export interface StaffActivityLog {
  id: string;
  timestamp: string; // ISO string
  kuwaitDate: string; // YYYY-MM-DD in Asia/Kuwait
  actorUserId: string;
  actorUsername: string;
  actorNameEn: string;
  actorNameAr: string;
  actorRole: UserRole;
  module: string;
  action: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  result: ActivityLogResult;
  beforeSummary?: string;
  afterSummary?: string;
  details?: string;
}

export interface RolePermissionConfig {
  sections: Record<NavSection, boolean>;
  canViewRevenue: boolean;
  canViewUnmaskedCivilId: boolean;
  canViewFinancialNotifications: boolean;
  canViewStockAlerts: boolean;
}

export type RolePermissionsMap = Record<UserRole, RolePermissionConfig>;

export type NotificationCategory =
  | 'financial'
  | 'membership'
  | 'attendance'
  | 'stock'
  | 'training'
  | 'support';

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  createdAt: string;
  targetSection: NavSection;
}

export type ZktecoProtocol = 'adms_push' | 'biotime_api' | 'tcp_sdk';
export type ZktecoDeviceStatus = 'online' | 'offline' | 'syncing';
export type ZktecoGateDirection = 'both' | 'entry' | 'exit';

export interface ZktecoDevice {
  id: string;
  nameEn: string;
  nameAr: string;
  serialNumber: string;
  model: string;
  ipAddress: string;
  port: number;
  protocol: ZktecoProtocol;
  section: PlanGenderEligibility;
  direction?: ZktecoGateDirection;
  relayDurationSec: number;
  maxVerifyMs: number;
  minConfidencePercent: number;
  allowReEntrySameDay: boolean;
  status: ZktecoDeviceStatus;
  lastHeartbeat: string;
  lastSyncAt: string;
  enrolledCount: number;
}

export type ZktecoGateDecision = 'OPENED' | 'DENIED';
export type ZktecoDenialReason =
  | 'ACTIVE_VERIFIED'
  | 'CHECKOUT_VERIFIED'
  | 'REENTRY_VERIFIED'
  | 'NO_ACTIVE_CHECKIN'
  | 'EXPIRED'
  | 'NOT_STARTED'
  | 'FROZEN'
  | 'CANCELLED'
  | 'GENDER_MISMATCH'
  | 'FACE_NOT_ENROLLED'
  | 'LOW_CONFIDENCE'
  | 'UNKNOWN_MEMBER'
  | 'DEVICE_OFFLINE';

export interface ZktecoGateEvent {
  id: string;
  sourceEventId?: string;
  deviceId: string;
  deviceNameEn: string;
  deviceNameAr: string;
  serialNumber: string;
  timestamp: string;
  eventType?: 'CHECK_IN' | 'CHECK_OUT' | 'RE_ENTRY' | 'DENIED';
  checkInTime?: string;
  checkOutTime?: string;
  memberId?: string;
  memberCode?: string;
  zktecoPin?: string;
  memberNameEn: string;
  memberNameAr: string;
  memberGender?: GenderSection;
  confidencePercent: number;
  responseTimeMs: number;
  decision: ZktecoGateDecision;
  reasonCode: ZktecoDenialReason;
  messageEn: string;
  messageAr: string;
  relayCommand: 'CMD:DOOR_OPEN_RELAY_1' | 'CMD:KEEP_LOCKED';
  snapshotUrl?: string;
  attendanceRecordId?: string;
}

export type SupportTicketCategory =
  | 'zkteco_hardware'
  | 'billing_kwd'
  | 'members_attendance'
  | 'printing_rtl'
  | 'roles_security'
  | 'bug_report'
  | 'feature_request';

export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'critical';
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SupportTicketReply {
  id: string;
  authorName: string;
  authorRole: 'club_staff' | 'ragnos_support';
  message: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  subject: string;
  description: string;
  affectedModule?: string;
  deviceSerial?: string;
  contactName: string;
  contactPhone: string;
  attachmentUrl?: string;
  systemContext: string;
  createdByRole: UserRole;
  createdAt: string;
  updatedAt: string;
  replies: SupportTicketReply[];
}
