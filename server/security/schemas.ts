import { z } from 'zod';

export const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidIdParam(id: string | undefined): id is string {
  return typeof id === 'string' && SAFE_ID_REGEX.test(id);
}

export function rasterMimeType(base64: string): string | null {
  if (base64.length > 2_500_000 || base64.length < 12 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return null;
  }
  const header = Buffer.from(base64.slice(0, 24), 'base64');
  if (header.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg';
  if (header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (['GIF87a', 'GIF89a'].includes(header.toString('ascii', 0, 6))) return 'image/gif';
  if (header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function isSafeAssetOrImageUrl(url?: string | null): boolean {
  const trimmed = url?.trim();
  if (!trimmed) return true;
  if (trimmed.length > 2_500_032 || /[\\\x00-\x1f\x7f]/.test(trimmed)) return false;
  if (trimmed.startsWith('/')) {
    return /^(?:\/assets\/|\/src\/assets\/)/.test(trimmed) && !/(?:\.\.|%)/.test(trimmed);
  }
  const raster = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.*)$/i.exec(trimmed);
  if (raster) return rasterMimeType(raster[2]) === raster[1].toLowerCase().replace('image/jpg', 'image/jpeg');

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return sanitizePrototypeKeys(parsed) as T;
  } catch {
    return fallback;
  }
}

export function sanitizePrototypeKeys<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => sanitizePrototypeKeys(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = sanitizePrototypeKeys(v);
    }
    return out as T;
  }
  return val;
}

const safeId = z.string().trim().regex(SAFE_ID_REGEX, 'Invalid ID format');
const optionalSafeUrl = z
  .string()
  .trim()
  .max(3_000_000)
  .refine((u) => isSafeAssetOrImageUrl(u), 'Unsafe or unsupported image/asset URL')
  .optional()
  .or(z.literal(''));

export const userRoleSchema = z.enum(['master_key', 'admin', 'manager', 'reception', 'trainer']);
export const genderSchema = z.enum(['men', 'women']);
export const planEligibilitySchema = z.enum(['both', 'men', 'women']);
export const paymentMethodSchema = z.enum(['knet', 'cash', 'card', 'bank_transfer', 'split']);

export const paymentBreakdownSchema = z.object({
  cashKwd: z.number().min(0).max(100_000),
  knetKwd: z.number().min(0).max(100_000),
  cardKwd: z.number().min(0).max(100_000),
  bankTransferKwd: z.number().min(0).max(100_000),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(128),
  rememberMe: z.boolean().optional().default(true),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

export const adminSetPasswordSchema = z.object({
  newPassword: z.string().min(8).max(128),
});

export const createUserSchema = z.object({
  id: safeId.optional(),
  username: z.string().trim().min(3).max(120),
  fullNameEn: z.string().trim().min(1).max(160),
  fullNameAr: z.string().trim().min(1).max(160).optional(),
  phone: z.string().trim().max(40).optional(),
  password: z.string().min(8).max(128),
  role: userRoleSchema,
  active: z.boolean().optional(),
});

export const updateUserRoleSchema = z.object({
  role: userRoleSchema,
});

export const updateUserActiveSchema = z.object({
  active: z.boolean(),
});

export const membershipHistoryEntrySchema = z.object({
  id: safeId,
  memberId: z.string().trim().min(1).max(64),
  action: z.enum([
    'initial_purchase',
    'renewal',
    'upgrade',
    'plan_change',
    'visitor_conversion',
    'complimentary_days',
  ]),
  oldPlanId: z.string().trim().max(80).optional().nullable(),
  oldPlanNameEn: z.string().trim().max(200).optional().nullable(),
  oldPlanNameAr: z.string().trim().max(200).optional().nullable(),
  newPlanId: z.string().trim().min(1).max(80),
  newPlanNameEn: z.string().trim().min(1).max(200),
  newPlanNameAr: z.string().trim().min(1).max(200),
  oldStartDate: z.string().trim().max(20).optional().nullable(),
  oldEndDate: z.string().trim().max(20).optional().nullable(),
  newStartDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  newEndDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  durationLabelEn: z.string().trim().max(160),
  durationLabelAr: z.string().trim().max(160),
  bonusDaysIncluded: z.number().int().min(0).max(3650).optional().default(0),
  grossKwd: z.number().min(0).max(100_000),
  discountKwd: z.number().min(0).max(100_000).optional().default(0),
  netKwd: z.number().min(0).max(100_000),
  receiptId: z.string().trim().max(64).optional().nullable(),
  receiptNumber: z.string().trim().max(64).optional().nullable(),
  performedByName: z.string().trim().max(120),
  performedByRole: userRoleSchema,
  timestamp: z.string().trim().max(40),
  note: z.string().trim().max(400).optional().nullable(),
});

const memberFields = z.object({
  id: safeId,
  memberCode: z.string().trim().min(1).max(40),
  fullNameEn: z.string().trim().min(1).max(160),
  fullNameAr: z.string().trim().min(1).max(160),
  phone: z.string().trim().min(6).max(40),
  civilId: z.string().trim().regex(/^(?:[0-9]{12})?$/).optional().nullable(),
  civilIdPhotoUrl: optionalSafeUrl.nullable(),
  dob: z.string().trim().max(20).optional().nullable(),
  occupation: z.string().trim().max(120).optional().nullable(),
  address: z.string().trim().max(240).optional().default(''),
  nationality: z.string().trim().max(80).optional().default(''),
  gender: genderSchema,
  emergencyContact: z.string().trim().max(40).optional(),
  photoUrl: optionalSafeUrl.nullable(),
  planId: z.string().trim().max(80).optional().default(''),
  startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['active', 'expired', 'frozen', 'cancelled']).optional().default('active'),
  freezeDaysUsed: z.number().int().min(0).max(9999).optional().default(0),
  frozenAt: z.string().trim().max(20).optional().nullable(),
  assignedTrainerId: z.string().trim().max(64).optional().nullable(),
  zktecoPin: z.string().trim().max(40).optional().nullable(),
  faceEnrolled: z.boolean().optional(),
  faceEnrolledAt: z.string().trim().max(30).optional().nullable(),
  referralSource: z
    .enum([
      'instagram',
      'snapchat',
      'tiktok',
      'google_maps',
      'friend_referral',
      'walk_in',
      'promotion',
      'other',
    ])
    .optional(),
  referralDetails: z.string().trim().max(250).optional().nullable(),
  planHistory: z.array(membershipHistoryEntrySchema).max(200).optional(),
  gateSyncPending: z.boolean().optional().default(false),
  createdAt: z.string().trim().max(30).optional(),
});

export const memberProfileSchema = memberFields.pick({
  fullNameEn: true, fullNameAr: true, phone: true, civilId: true, dob: true, occupation: true,
  address: true, nationality: true, gender: true, emergencyContact: true, photoUrl: true,
  referralSource: true, referralDetails: true,
});

export const memberAdmissionSchema = memberProfileSchema.extend({
  id: safeId,
  civilId: z.string().regex(/^[0-9]{12}$/),
  phone: z.string().trim().regex(/^(?:\+965\s*)?[0-9]{8}$/),
  dob: z.iso.date().optional().nullable(),
});

export const memberSchema = memberFields.refine((m) => m.endDate >= m.startDate, {
  message: 'Membership end date must be on or after start date',
  path: ['endDate'],
});

export const bulkMembersSchema = z.object({
  members: z.array(memberSchema).max(5000),
});

export const planSchema = z.object({
  id: safeId,
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  durationDays: z.number().int().min(1).max(3650),
  durationUnit: z.enum(['days', 'months']).optional().default('days'),
  durationMonths: z.number().int().min(1).max(120).optional().nullable(),
  bonusDays: z.number().int().min(0).max(365).optional().default(0),
  offerCategory: z.enum(['standard', 'special_offer', 'male_offer']).optional().default('standard'),
  badgeEn: z.string().trim().max(80).optional().nullable(),
  badgeAr: z.string().trim().max(80).optional().nullable(),
  priceKwd: z.number().min(0).max(100_000),
  freezeDaysAllowed: z.number().int().min(0).max(365).optional().default(0),
  featuresEn: z.array(z.string().max(200)).max(30).optional().default([]),
  featuresAr: z.array(z.string().max(200)).max(30).optional().default([]),
  genderEligibility: planEligibilitySchema.optional().default('both'),
  isActive: z.boolean().optional().default(true),
  isVip: z.boolean().optional().default(false),
});

export const memberUpgradePreviewSchema = z.object({
  newPlanId: safeId,
  proposedStartDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  discountKwd: z.number().max(100_000).optional().default(0),
});

export const memberUpgradeSchema = z.object({
  newPlanId: safeId,
  proposedStartDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  discountKwd: z.number().max(100_000).optional().default(0),
  discountReason: z.string().trim().max(200).optional().nullable(),
  paymentMethod: paymentMethodSchema.optional().default('knet'),
  paymentBreakdown: paymentBreakdownSchema.optional(),
  knetCardBrand: z.enum(['mastercard', 'visa']).optional(),
  format: z.enum(['A4', '80mm']).optional().default('A4'),
  idempotencyKey: z.string().trim().min(4).max(120),
  note: z.string().trim().max(400).optional().nullable(),
  remarks: z.string().trim().max(500).optional().nullable(),
});

export const attendanceSchema = z.object({
  id: safeId,
  memberId: z.string().trim().min(1).max(64),
  memberCode: z.string().trim().min(1).max(40),
  memberNameEn: z.string().trim().min(1).max(160),
  memberNameAr: z.string().trim().min(1).max(160),
  gender: genderSchema,
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkInTime: z.string().trim().min(4).max(16),
  checkOutTime: z.string().trim().max(16).optional().nullable(),
  verifiedBy: z.string().trim().max(100).optional(),
  checkInPhotoUrl: optionalSafeUrl.nullable(),
  status: z.enum(['checked_in', 'checked_out', 'cancelled']).optional(),
  source: z.enum(['manual_desk', 'zkteco_gate']).optional(),
  gateDeviceId: z.string().trim().max(64).optional().nullable(),
  gateDeviceName: z.string().trim().max(120).optional().nullable(),
  gateLatencyMs: z.number().int().min(0).max(60000).optional().nullable(),
  checkOutSource: z.enum(['manual_desk', 'zkteco_gate']).optional().nullable(),
  checkOutDeviceName: z.string().trim().max(120).optional().nullable(),
  checkOutLatencyMs: z.number().int().min(0).max(60000).optional().nullable(),
});

export const receiptLineItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  category: z.enum([
    'membership',
    'pt',
    'academy',
    'locker',
    'protein',
    'creatine',
    'admission_fee',
    'other',
  ]),
  descriptionEn: z.string().trim().min(1).max(240),
  descriptionAr: z.string().trim().min(1).max(240),
  quantity: z.number().int().min(1).max(500),
  unitPriceKwd: z.number().min(0).max(100_000),
  inventoryItemId: z.string().trim().max(64).optional().nullable(),
});

export const receiptPurposeSchema = z.enum([
  'membership',
  'renewal',
  'upgrade',
  'locker_rental',
  'visitor_pass',
  'pt_package',
  'academy_program',
  'store_product',
  'other_service',
]);

export const receiptSchema = z.object({
  id: safeId,
  receiptNumber: z.string().trim().min(1).max(40),
  createdAt: z.string().trim().min(10).max(40),
  memberId: z.string().trim().max(64).optional().default(''),
  visitorId: z.string().trim().max(64).optional().nullable(),
  membershipPlanId: safeId.optional(),
  purpose: receiptPurposeSchema.optional(),
  linkedEntityId: z.string().trim().max(64).optional().nullable(),
  idempotencyKey: z.string().trim().max(120).optional().nullable(),
  memberNameEn: z.string().trim().min(1).max(160),
  memberNameAr: z.string().trim().min(1).max(160),
  memberCode: z.string().trim().min(1).max(40),
  memberPhone: z.string().trim().min(1).max(40),
  memberGender: genderSchema,
  membershipStartDate: z.string().trim().max(20).optional().nullable(),
  membershipEndDate: z.string().trim().max(20).optional().nullable(),
  items: z.array(receiptLineItemSchema).min(1).max(100),
  subtotalKwd: z.number().min(0).max(1_000_000),
  discountKwd: z.number().max(1_000_000).optional().default(0),
  discountReason: z.string().trim().max(200).optional().nullable(),
  approvedBy: z.string().trim().max(120).optional().nullable(),
  remarks: z.string().trim().max(500).optional().nullable(),
  taxRatePercent: z.number().min(0).max(100).optional().default(0),
  taxAmountKwd: z.number().min(0).max(1_000_000).optional().default(0),
  lockerDepositKwd: z.number().min(0).max(100_000).optional().default(0),
  grandTotalKwd: z.number().min(0).max(1_000_000),
  paidAmountKwd: z.number().min(0).max(1_000_000),
  paymentMethod: paymentMethodSchema.optional().default('knet'),
  paymentMethodId: safeId.optional(),
  paymentMethodConfigId: z.string().trim().max(64).optional().nullable(),
  paymentMethodLabelEn: z.string().trim().max(120).optional().nullable(),
  paymentMethodLabelAr: z.string().trim().max(120).optional().nullable(),
  knetCardBrand: z.enum(['mastercard', 'visa']).optional(),
  paymentBreakdown: paymentBreakdownSchema.optional(),
  status: z.enum(['PAID', 'CANCELLED']).optional().default('PAID'),
  format: z.enum(['A4', '80mm']).optional().default('A4'),
  createdByRole: userRoleSchema.optional(),
  createdByName: z.string().trim().max(160).optional(),
  gymSnapshot: z.record(z.string(), z.unknown()).optional(),
});

export const staffSchema = z.object({
  id: safeId,
  staffCode: z.string().trim().min(1).max(40),
  fullNameEn: z.string().trim().min(1).max(160),
  fullNameAr: z.string().trim().min(1).max(160),
  role: z.enum(['Senior Coach', 'Trainer', 'Reception', 'Manager']),
  specialtyEn: z.string().trim().max(160).optional().default(''),
  specialtyAr: z.string().trim().max(160).optional().default(''),
  phone: z.string().trim().min(6).max(40),
  email: z.string().trim().max(120).optional().default(''),
  civilId: z.string().trim().max(24).optional().nullable(),
  dob: z.string().trim().max(20).optional().nullable(),
  hireDate: z.string().trim().min(8).max(20),
  idCardValidThru: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  nationality: z.string().trim().max(80).optional().default('Kuwaiti'),
  address: z.string().trim().max(240).optional().nullable(),
  emergencyContact: z.string().trim().max(40).optional().default(''),
  salaryKwd: z.number().min(0).max(100_000),
  shiftType: z.enum(['day', 'night']).optional().default('day'),
  shiftEn: z.string().trim().max(120).optional().default(''),
  shiftAr: z.string().trim().max(120).optional().default(''),
  prayerBreakTime: z.string().trim().max(40).optional().default(''),
  mealBreakTime: z.string().trim().max(40).optional().default(''),
  genderAssignment: planEligibilitySchema.optional().default('both'),
  status: z.enum(['active', 'on_leave', 'inactive']).optional().default('active'),
  photoUrl: optionalSafeUrl.nullable(),
});

export const staffAttendanceSchema = z.object({
  id: safeId,
  staffId: z.string().trim().min(1).max(64),
  staffCode: z.string().trim().min(1).max(40),
  staffNameEn: z.string().trim().min(1).max(160),
  staffNameAr: z.string().trim().min(1).max(160),
  role: z.enum(['Senior Coach', 'Trainer', 'Reception', 'Manager']),
  shiftType: z.enum(['day', 'night']),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  loginTime: z.string().trim().min(4).max(16),
  logoutTime: z.string().trim().max(16).optional().nullable(),
  prayerBreakStart: z.string().trim().max(16).optional().nullable(),
  prayerBreakEnd: z.string().trim().max(16).optional().nullable(),
  mealBreakType: z.enum(['lunch', 'dinner']).optional().default('lunch'),
  mealBreakStart: z.string().trim().max(16).optional().nullable(),
  mealBreakEnd: z.string().trim().max(16).optional().nullable(),
  status: z.enum(['active', 'completed', 'cancelled']).optional().default('active'),
});

export const inventorySchema = z.object({
  id: safeId,
  sku: z.string().trim().min(1).max(40),
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  category: z.enum(['Protein', 'Creatine', 'Supplements', 'Accessories', 'Other']),
  purchasePriceKwd: z.number().min(0).max(100_000).optional().default(0),
  sellingPriceKwd: z.number().min(0).max(100_000).optional().default(0),
  stock: z.number().int().min(0).max(1_000_000),
  lowStockThreshold: z.number().int().min(0).max(100_000),
  batchNumber: z.string().trim().max(60).optional().default(''),
  expiryDate: z.string().trim().max(20).optional().default(''),
  isActive: z.boolean().optional().default(true),
});

export const inventoryAdjustmentSchema = z.object({
  id: safeId,
  itemId: z.string().trim().min(1).max(64),
  itemNameEn: z.string().trim().min(1).max(160),
  itemNameAr: z.string().trim().min(1).max(160),
  delta: z.number().int().min(-100_000).max(100_000),
  reason: z.string().trim().min(1).max(240),
  adjustedBy: z.string().trim().min(1).max(160),
  createdAt: z.string().trim().min(8).max(40),
  cancelled: z.boolean().optional(),
});

export const memberPtCheckoutSchema = z.object({
  requestId: z.uuid(),
  memberId: safeId,
  trainerId: safeId,
  planId: safeId,
  expectedFee: z.number().positive().max(10000),
  expectedUnits: z.number().int().min(1).max(365),
  expectedDuration: z.number().int().min(1).max(365),
  paymentMethodId: safeId.optional(),
  paymentBreakdown: paymentBreakdownSchema,
  knetCardBrand: z.enum(['mastercard', 'visa']).optional(),
  format: z.enum(['A4', '80mm']),
  remarks: z.string().trim().max(500).optional(),
});

export const ptAssignmentSchema = z.object({
  id: safeId,
  memberId: z.string().trim().max(64).optional().default(''),
  clientType: z.enum(['member', 'non_member']).optional().default('member'),
  walkInNameEn: z.string().trim().max(160).optional().nullable(),
  walkInNameAr: z.string().trim().max(160).optional().nullable(),
  walkInPhone: z.string().trim().max(40).optional().nullable(),
  walkInDob: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  category: z.enum(['gym_adult', 'gym_youth', 'swimming_private', 'swimming_group']).optional().nullable(),
  sessionDurationMins: z.number().int().min(15).max(180).optional().default(45),
  trainerId: z.string().trim().min(1).max(64),
  packageNameEn: z.string().trim().min(1).max(160),
  packageNameAr: z.string().trim().min(1).max(160),
  totalSessions: z.number().int().min(1).max(200),
  completedSessions: z.number().int().min(0).max(200).optional().default(0),
  priceKwd: z.number().min(0).max(100_000),
  paymentMethod: paymentMethodSchema.optional().default('knet'),
  paymentBreakdown: paymentBreakdownSchema.optional(),
  receiptId: z.string().trim().max(64).optional().nullable(),
  startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  goalEn: z.string().trim().max(240).optional().default(''),
  goalAr: z.string().trim().max(240).optional().default(''),
  status: z.enum(['active', 'completed', 'cancelled']).optional().default('active'),
}).refine((pt) => pt.completedSessions <= pt.totalSessions, {
  message: 'Completed sessions cannot exceed total sessions',
  path: ['completedSessions'],
}).refine((pt) => pt.clientType !== 'member' || Boolean(pt.memberId && pt.memberId.trim()), {
  message: 'memberId is required for member PT assignments',
  path: ['memberId'],
});

export const ptLogSchema = z.object({
  id: safeId,
  assignmentId: z.string().trim().min(1).max(64),
  memberId: z.string().trim().max(64).optional().default(''),
  trainerId: z.string().trim().min(1).max(64),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().trim().min(4).max(16),
  notes: z.string().trim().max(500).optional().default(''),
});

export const lockerSchema = z.object({
  size: z.enum(['small', 'big']).optional().default('small'),
  id: safeId,
  lockerNumber: z.string().trim().min(1).max(32),
  gender: genderSchema,
  zone: z.string().trim().max(64).optional(),
  status: z.enum(['available', 'occupied', 'maintenance']).optional().default('available'),
  assignedMemberId: z.string().trim().max(64).optional().nullable(),
  monthlyFeeKwd: z.number().min(0).max(10_000),
  depositKwd: z.number().min(0).max(10_000),
  startDate: z.string().trim().max(20).optional().nullable(),
  endDate: z.string().trim().max(20).optional().nullable(),
}).refine((l) => !l.startDate || !l.endDate || l.endDate >= l.startDate, {
  message: 'Locker end date must be on or after start date',
  path: ['endDate'],
});

export const bulkDeleteLockersSchema = z.object({
  ids: z.array(z.string().refine(isValidIdParam)).min(1).max(1000),
});

export const bulkLockersSchema = z.object({
  lockers: z.array(lockerSchema).min(1).max(1000),
});

export const academySchema = z.object({
  id: safeId,
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  discipline: z.string().trim().min(1).max(100),
  coachId: z.string().trim().min(1).max(64),
  genderEligibility: planEligibilitySchema.optional().default('both'),
  ageGroup: z.string().trim().max(80).optional().default(''),
  classesCount: z.number().int().min(1).max(500).optional().nullable(),
  sessionDurationMins: z.number().int().min(15).max(300).optional().nullable(),
  scheduleEn: z.string().trim().max(200).optional().default(''),
  scheduleAr: z.string().trim().max(200).optional().default(''),
  policyEn: z.string().trim().max(500).optional().nullable(),
  policyAr: z.string().trim().max(500).optional().nullable(),
  weeklySlots: z.record(z.string(), z.string().max(120)).optional().nullable(),
  feeKwd: z.number().min(0).max(100_000),
  paymentMethod: paymentMethodSchema.optional().default('knet'),
  paymentBreakdown: paymentBreakdownSchema.optional(),
  receiptId: z.string().trim().max(64).optional().nullable(),
  capacity: z.number().int().min(1).max(1000),
  enrolledMemberIds: z.array(z.string().max(64)).max(1000).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

export const visitorSchema = z.object({
  id: safeId,
  visitorCode: z.string().trim().min(1).max(40),
  fullNameEn: z.string().trim().min(1).max(160),
  fullNameAr: z.string().trim().min(1).max(160),
  phone: z.string().trim().min(6).max(40),
  civilId: z.string().trim().max(24).optional().default(''),
  gender: genderSchema,
  visitDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  passType: z.enum(['time_based', 'visit_count']).optional().default('time_based'),
  passPlan: z.enum(['1_day', '1_week', '2_weeks', 'visit_5', 'visit_10']).optional().default('1_day'),
  validUntilDate: z.string().trim().max(20).optional(),
  totalVisits: z.number().int().min(1).max(200).optional(),
  usedVisits: z.number().int().min(0).max(200).optional(),
  checkInTime: z.string().trim().min(4).max(16),
  checkOutTime: z.string().trim().max(16).optional().nullable(),
  passFeeKwd: z.number().min(0).max(10_000),
  purposeEn: z.string().trim().max(200).optional().default(''),
  purposeAr: z.string().trim().max(200).optional().default(''),
  paymentMethod: paymentMethodSchema.optional().default('knet'),
  paymentMethodConfigId: z.string().trim().max(64).optional().nullable(),
  paymentMethodLabelEn: z.string().trim().max(120).optional().nullable(),
  paymentMethodLabelAr: z.string().trim().max(120).optional().nullable(),
  paymentBreakdown: paymentBreakdownSchema.optional(),
  receiptId: z.string().trim().max(64).optional().nullable(),
  convertedMemberId: z.string().trim().max(64).optional().nullable(),
  convertedAt: z.string().trim().max(40).optional().nullable(),
  status: z.enum(['active', 'checked_out', 'cancelled']).optional().default('active'),
});

export const settingsSchema = z.object({
  gymNameEn: z.string().trim().min(1).max(160),
  gymNameAr: z.string().trim().min(1).max(160),
  branchNameEn: z.string().trim().max(160).optional(),
  branchNameAr: z.string().trim().max(160).optional(),
  taglineEn: z.string().trim().max(240).optional().default(''),
  taglineAr: z.string().trim().max(240).optional().default(''),
  logoUrl: z
    .string()
    .trim()
    .max(3_000_000)
    .refine((u) => isSafeAssetOrImageUrl(u), 'Unsafe logo URL'),
  logoBackdrop: z.enum(['dark', 'light']).optional().default('dark'),
  addressEn: z.string().trim().max(300).optional().default(''),
  addressAr: z.string().trim().max(300).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  email: z.string().trim().max(120).optional().default(''),
  website: z.string().trim().max(160).optional().default(''),
  instagram: z.string().trim().max(120).optional().nullable(),
  operatingHoursEn: z.string().trim().max(200).optional().nullable(),
  operatingHoursAr: z.string().trim().max(200).optional().nullable(),
  crNumber: z.string().trim().max(60).optional().default(''),
  termsEn: z.string().trim().max(2000).optional().default(''),
  termsAr: z.string().trim().max(2000).optional().default(''),
  signatureName: z.string().trim().max(120).optional().default(''),
  stampLabel: z.string().trim().max(120).optional().default(''),
  showStamp: z.boolean().optional().default(true),
  receiptFooterEn: z.string().trim().max(500).optional().default(''),
  receiptFooterAr: z.string().trim().max(500).optional().default(''),
  receiptPrefix: z.string().trim().max(30).optional().default('RGN-2026'),
  primaryColor: z.string().trim().regex(/^#[0-9A-Fa-f]{3,8}$/).optional().default('#00D9F5'),
  accentColor: z.string().trim().regex(/^#[0-9A-Fa-f]{3,8}$/).optional().default('#FF6B2C'),
  defaultReceiptFormat: z.enum(['A4', '80mm']).optional().default('A4'),
  taxRatePercent: z.number().min(0).max(50).optional().default(0),
  roundingDecimals: z.number().int().min(0).max(3).optional().default(3),
  maxDiscountPercent: z.number().min(0).max(100).optional().default(15),
  ramadanModeEnabled: z.boolean().optional().default(false),
  ramadanHoursEn: z.string().trim().max(200).optional().default(''),
  ramadanHoursAr: z.string().trim().max(200).optional().default(''),
});

export const navSectionsConfigSchema = z
  .object({
    dashboard: z.boolean(),
    members: z.boolean(),
    plans: z.boolean(),
    billing: z.boolean(),
    attendance: z.boolean(),
    personal_training: z.boolean(),
    lockers: z.boolean(),
    academy: z.boolean(),
    visitors: z.boolean(),
    trainers: z.boolean(),
    inventory: z.boolean(),
    reports: z.boolean(),
    activity_logs: z.boolean().optional().default(false),
    settings: z.boolean(),
    support: z.boolean(),
  })
  .strict();

export const rolePermissionUpdateSchema = z.object({
  role: userRoleSchema,
  config: z.object({
    sections: navSectionsConfigSchema,
    canViewRevenue: z.boolean(),
    canViewUnmaskedCivilId: z.boolean(),
    canViewFinancialNotifications: z.boolean(),
    canViewStockAlerts: z.boolean(),
  }),
});

export const supportTicketSchema = z.object({
  id: safeId,
  ticketNumber: z.string().trim().min(1).max(40),
  category: z.enum([
    'zkteco_hardware',
    'billing_kwd',
    'members_attendance',
    'printing_rtl',
    'roles_security',
    'bug_report',
    'feature_request',
  ]),
  priority: z.enum(['low', 'normal', 'high', 'critical']),
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional().default('open'),
  subject: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(4000),
  affectedModule: z.string().trim().max(80).optional().nullable(),
  deviceSerial: z.string().trim().max(80).optional().nullable(),
  contactName: z.string().trim().min(1).max(160),
  contactPhone: z.string().trim().min(4).max(40),
  attachmentUrl: optionalSafeUrl.nullable(),
  systemContext: z.string().trim().max(500).optional().default(''),
  createdByRole: userRoleSchema.optional(),
  createdAt: z.string().trim().max(40),
  updatedAt: z.string().trim().max(40),
  replies: z
    .array(
      z.object({
        id: safeId,
        authorName: z.string().trim().min(1).max(160),
        authorRole: z.enum(['club_staff', 'ragnos_support']),
        message: z.string().trim().min(1).max(4000),
        createdAt: z.string().trim().max(40),
      })
    )
    .max(200)
    .optional()
    .default([]),
});

export const zktecoDeviceSchema = z.object({
  id: safeId,
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  serialNumber: z.string().trim().min(1).max(80),
  model: z.string().trim().min(1).max(80),
  ipAddress: z.string().trim().min(3).max(80),
  port: z.number().int().min(1).max(65535).optional().default(4370),
  protocol: z.enum(['adms_push', 'biotime_api', 'tcp_sdk']).optional().default('adms_push'),
  section: planEligibilitySchema.optional().default('both'),
  direction: z.enum(['both', 'entry', 'exit']).optional().default('both'),
  relayDurationSec: z.number().int().min(1).max(30).optional().default(3),
  maxVerifyMs: z.number().int().min(100).max(30000).optional().default(1000),
  minConfidencePercent: z.number().min(50).max(100).optional().default(85),
  allowReEntrySameDay: z.boolean().optional().default(true),
  status: z.enum(['online', 'offline', 'syncing']).optional().default('online'),
  lastHeartbeat: z.string().trim().max(40).optional().nullable(),
  lastSyncAt: z.string().trim().max(40).optional().nullable(),
  enrolledCount: z.number().int().min(0).max(1_000_000).optional().default(0),
});

export const zktecoVerifyGateSchema = z.object({
  deviceSerial: z.string().trim().max(80).optional(),
  deviceId: z.string().trim().max(64).optional(),
  zktecoPin: z.string().trim().max(40).optional(),
  memberCode: z.string().trim().max(40).optional(),
  confidencePercent: z.number().min(0).max(100).optional(),
  direction: z.enum(['auto', 'entry', 'exit']).optional(),
  snapshotUrl: optionalSafeUrl,
  verifiedByDevice: z.boolean().optional(),
});

export function isSafePushPhotoPayload(raw?: string | null): boolean {
  if (!raw || raw.trim() === '') return true;
  const trimmed = raw.trim();
  if (trimmed.length > 2_500_000) return false;
  if (trimmed.startsWith('data:') || trimmed.startsWith('http') || trimmed.startsWith('/')) {
    return isSafeAssetOrImageUrl(trimmed);
  }
  return rasterMimeType(trimmed.replace(/\s+/g, '')) !== null;
}

export const zktecoPushSchema = z.object({
  deviceId: z.string().trim().max(64).optional(),
  deviceSerial: z.string().trim().max(80).optional(),
  zktecoPin: z.string().trim().max(40).optional(),
  pin: z.string().trim().max(40).optional(),
  memberCode: z.string().trim().max(40).optional(),
  confidencePercent: z.number().min(0).max(100).optional(),
  snapshotUrl: optionalSafeUrl,
  photoUrl: optionalSafeUrl,
  photoBase64: z
    .string()
    .max(2_500_000)
    .refine((v) => isSafePushPhotoPayload(v), 'Unsafe or invalid photoBase64 payload')
    .optional(),
  sourceEventId: z.string().trim().max(120).optional(),
});

// Module 5: Locker Plans & Atomic Assignment
export const lockerPlanSchema = z.object({
  size: z.enum(['small', 'big']).optional().default('small'),
  durationMonths: z.number().int().min(1).max(120).optional(),
  id: safeId,
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  durationDays: z.number().int().min(1).max(3650),
  feeKwd: z.number().min(0).max(10_000),
  depositKwd: z.number().min(0).max(10_000).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const lockerAssignSchema = z.object({
  knetCardBrand: z.enum(['mastercard', 'visa']).optional(),
  memberId: safeId,
  memberCode: z.string().trim().min(1).max(40).optional(),
  memberNameEn: z.string().trim().min(1).max(160).optional(),
  memberNameAr: z.string().trim().min(1).max(160).optional(),
  memberPhone: z.string().trim().max(40).optional(),
  memberGender: genderSchema.optional(),
  lockerPlanId: safeId,
  startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  discountKwd: z.number().min(0).max(10_000).optional().default(0),
  paymentMethodConfigId: z.string().trim().max(64).optional(),
  paymentMethod: paymentMethodSchema.optional().default('knet'),
  paymentBreakdown: paymentBreakdownSchema.optional(),
  isRenewal: z.boolean().optional().default(false),
  format: z.enum(['A4', '80mm']).optional().default('A4'),
  idempotencyKey: z.string().trim().min(4).max(120),
  remarks: z.string().trim().max(500).optional().nullable(),
}).refine((d) => d.endDate >= d.startDate, {
  message: 'Locker end date must be on or after start date',
  path: ['endDate'],
});

export const lockerReleaseSchema = z.object({
  memberId: safeId,
  receiptId: safeId.nullable(),
});

// Module 6: Visitor -> Member Conversion
export const visitorConvertSchema = z.object({
  newPlanId: safeId,
  conversionDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  discountKwd: z.number().min(0).max(10_000).optional().default(0),
  paymentMethodConfigId: z.string().trim().max(64).optional(),
  paymentMethod: paymentMethodSchema.optional().default('knet'),
  paymentBreakdown: paymentBreakdownSchema.optional(),
  idempotencyKey: z.string().trim().min(4).max(120),
  remarks: z.string().trim().max(500).optional().nullable(),
});

// Module 7: Payment Method Configuration & Admin-Only Complimentary Days
export const paymentMethodConfigSchema = z.object({
  id: safeId,
  code: z.string().trim().min(1).max(64),
  channelBucket: z.enum(['knet', 'cash', 'card', 'bank_transfer']).optional().default('knet'),
  nameEn: z.string().trim().min(1).max(120),
  nameAr: z.string().trim().min(1).max(120),
  enabled: z.boolean().optional().default(true),
  archived: z.boolean().optional().default(false),
  isBuiltIn: z.boolean().optional().default(false),
  allowedRoles: z.array(userRoleSchema).max(10).optional().default([]),
  allowedUserIds: z.array(safeId).max(200).optional().default([]),
});

export const complimentaryDaysSchema = z.object({
  extraDays: z.number().int().min(1).max(365),
  reason: z.string().trim().min(3).max(300),
  idempotencyKey: z.string().trim().min(4).max(120),
  currentEndDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  memberNameEn: z.string().trim().max(160).optional(),
  memberCode: z.string().trim().max(40).optional(),
});

// Module 9: Staff Activity Logs (immutable creation mirror)
export const activityLogCreateSchema = z.object({
  module: z.string().trim().min(1).max(60),
  action: z.string().trim().min(1).max(80),
  targetType: z.string().trim().max(60).optional().default('system'),
  targetId: z.string().trim().max(80).optional().default(''),
  targetLabel: z.string().trim().max(200).optional().default(''),
  result: z.enum(['success', 'denied', 'failed']).optional().default('success'),
  details: z.string().trim().min(1).max(800),
  beforeSummary: z.string().trim().max(400).optional(),
  afterSummary: z.string().trim().max(400).optional(),
});

// Module 10: Member Profile -> Update / Sync Gate Access
export const gateSyncRequestSchema = z.object({
  memberCode: z.string().trim().max(40).optional(),
  fullNameEn: z.string().trim().max(160).optional(),
  zktecoPin: z.string().trim().max(40).optional().nullable(),
  status: z.enum(['active', 'expired', 'frozen', 'cancelled']).optional(),
  startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  gender: genderSchema.optional(),
  syncVersion: z.number().int().min(0).max(1_000_000).optional(),
});

