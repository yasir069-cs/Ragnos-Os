import { z } from 'zod';
import type { GymProfileSnapshot, PaymentMethodConfig, Receipt, UserRole } from '../types/ragnos';
import { normalizeDisplayDigits } from './branding';
import {
  addCalendarMonthsInclusive, calculateAgeFromDob, calculateReceiptTotals, getKuwaitDateFromTimestamp,
  getKuwaitTimeFromTimestamp, inferPaymentMethodFromBreakdown, isValidKuwaitPhone, normalizeKuwaitPhone,
  shiftIsoDate, validateManualDiscount, validatePaymentBreakdown,
} from './gymCalculations';

export const academyCategories = ['fitness_sessions', 'fitness_monthly', 'swim_group', 'swim_private'] as const;
export type AcademyCategory = (typeof academyCategories)[number];

const text = z.string().trim().min(1).max(160);
const id = z.string().max(70).regex(/^[a-zA-Z0-9_-]+$/);
const category = z.enum(academyCategories);
const day = z.iso.date();
const time = z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/);
const kidFields = z.object({
  name: text, nameAr: z.string().trim().max(160).optional(), civilId: z.string().regex(/^\d{12}$/).optional(), dob: day, address: z.string().trim().min(1).max(240),
  guardianName: text, guardianPhone: z.string().trim().min(8).max(32),
  gender: z.enum(['men', 'women']),
});
const planFields = z.object({
  nameEn: text, nameAr: text, category, feeKwd: z.number().finite().min(0.001).max(10000),
  classes: z.number().int().min(1).max(60), durationMinutes: z.number().int().min(15).max(180),
  minAge: z.number().int().min(0).max(17), maxAge: z.number().int().min(0).max(17),
  daysPerWeek: z.number().int().min(1).max(7).optional(),
  active: z.boolean(),
});
const coachFields = z.object({
  nameEn: text, nameAr: text, phone: z.string().trim().max(32),
  role: z.enum(['coach', 'trainer']), categories: z.array(category).min(1).max(4), active: z.boolean(),
});
const slotFields = z.object({
  coachId: id, category, weekday: z.number().int().min(0).max(6),
  start: time, end: time, capacity: z.number().int().min(1).max(100).optional(),
});
const amount = z.number().min(0).max(10000);
const purchaseFields = z.object({
  requestId: id, kidId: id, planId: id, startDate: day, coachId: id.optional(),
  slotIds: z.array(id).max(14), quote: z.string().max(11000), discount: amount,
  methodId: id.optional(), knetCardBrand: z.enum(['mastercard', 'visa']).optional(),
  breakdown: z.object({ cashKwd: amount, knetKwd: amount, cardKwd: amount, bankTransferKwd: amount }),
  format: z.enum(['A4', '80mm']), remarks: z.string().trim().max(500).optional(),
});

export const academyCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('kid'), id: id.optional(), kid: kidFields }),
  z.object({ type: z.literal('plan'), id: id.optional(), plan: planFields }),
  z.object({ type: z.literal('coach'), id: id.optional(), coach: coachFields }),
  z.object({ type: z.literal('slot'), id: id.optional(), slot: slotFields }),
  z.object({ type: z.literal('remove'), entity: z.enum(['plan', 'coach', 'slot']), id }),
  z.object({ type: z.literal('purchase'), purchase: purchaseFields }),
  z.object({ type: z.literal('void'), id }),
]);

export type AcademyCommand = z.infer<typeof academyCommandSchema>;
export type AcademyKidFields = z.infer<typeof kidFields>;
export type AcademyPlanFields = z.infer<typeof planFields>;
export type AcademyCoachFields = z.infer<typeof coachFields>;
export type AcademySlotFields = z.infer<typeof slotFields>;
export type AcademyPurchaseFields = z.infer<typeof purchaseFields>;

export type AcademyKid = AcademyKidFields & { id: string; createdAt: string };
export type AcademyPlan = AcademyPlanFields & { id: string };
export type AcademyCoach = AcademyCoachFields & { id: string };
export type AcademySlot = AcademySlotFields & { id: string };
export type AcademyAppointment = {
  day: string; start: string; end: string; coachId: string; slotId: string;
};
export type AcademyPurchase = {
  id: string; kidId: string; plan: AcademyPlan; coach?: { id: string; nameEn: string; nameAr: string };
  startDate: string; endDate: string; kind: 'new' | 'renewal' | 'upgrade';
  appointments: AcademyAppointment[];
  cancelledAt?: string; cancelledBy?: string;
};
export type AcademyDeskState = {
  nahedScheduleSet?: boolean;
  kids: AcademyKid[]; plans: AcademyPlan[]; coaches: AcademyCoach[]; slots: AcademySlot[];
  purchases: AcademyPurchase[]; receipts: Receipt[];
  nextKid: number; nextCoach: number; nextPlan: number; nextReceipt: number;
};
export type AcademyDeskContext = {
  now: string; actor: { id?: string; name: string; role: UserRole };
  methods: PaymentMethodConfig[]; snapshot: GymProfileSnapshot; maxDiscountPercent: number; taxRatePercent: number;
};

export const academyCategoryLabels: Record<AcademyCategory, [string, string]> = {
  fitness_sessions: ['Gym sessions', 'جلسات اللياقة'],
  fitness_monthly: ['Monthly fitness', 'لياقة شهرية'],
  swim_group: ['Swimming group classes', 'سباحة جماعية'],
  swim_private: ['Private swimming sessions', 'جلسات سباحة خاصة'],
};

export function createAcademyDesk(): AcademyDeskState {
  const plans: AcademyPlan[] = [];
  function add(nameEn: string, nameAr: string, category: AcademyCategory, classes: number, feeKwd: number,
    minAge: number, maxAge: number, daysPerWeek?: number) {
    plans.push({ id: `AP-${101 + plans.length}`, nameEn, nameAr, category, feeKwd, classes, minAge, maxAge,
      durationMinutes: 45, daysPerWeek, active: true });
  }
  for (const [count, fee] of [[1, 6], [10, 50], [20, 85]]) {
    add(`Kids gym · ${count} sessions`, `لياقة الأطفال · ${count} جلسة`, 'fitness_sessions', count, fee, 0, 15);
  }
  add('Kids fitness · Monthly', 'لياقة الأطفال · شهري', 'fitness_monthly', 12, 50, 5, 15);
  add('Swimming group · 8 classes', 'سباحة جماعية · 8 حصص', 'swim_group', 8, 40, 0, 17, 2);
  add('Swimming group · 12 classes', 'سباحة جماعية · 12 حصة', 'swim_group', 12, 50, 0, 17, 3);
  for (const [count, fee] of [[1, 10], [10, 80], [14, 100], [18, 120]]) {
    add(`Private swimming · ${count} sessions`, `سباحة خاصة · ${count} جلسة`, 'swim_private', count, fee, 0, 17);
  }
  const coaches: AcademyCoach[] = [
    { id: 'AC-101', nameEn: 'Mekky', nameAr: 'مكي', active: true, phone: '', role: 'coach', categories: ['swim_group', 'swim_private'] },
    { id: 'AC-102', nameEn: 'Vishnu', nameAr: 'فيشنو', active: true, phone: '', role: 'coach', categories: ['swim_group', 'swim_private'] },
    { id: 'AC-103', nameEn: 'Nahed', nameAr: 'ناهد', active: true, phone: '', role: 'trainer', categories: ['fitness_sessions', 'fitness_monthly'] },
  ];
  const slots: AcademySlot[] = [];
  function addSlots(coachId: string, category: AcademyCategory, weekdays: number[], start: string, end: string) {
    for (const weekday of weekdays) {
      slots.push({ id: `slot-${slots.length + 1}`, coachId, category, weekday, start, end });
    }
  }
  addSlots('AC-101', 'swim_group', [0, 1, 2, 3, 4, 6], '18:00', '18:45');
  addSlots('AC-101', 'swim_group', [0, 1, 2, 3, 4, 6], '19:00', '19:45');
  addSlots('AC-102', 'swim_group', [1, 3, 6], '12:00', '12:45');
  addSlots('AC-103', 'fitness_monthly', [1, 3, 6], '18:00', '19:00');
  addSlots('AC-103', 'fitness_sessions', [1, 3, 6], '17:00', '17:45');
  return { kids: [], purchases: [], receipts: [], coaches, slots, plans, nahedScheduleSet: true,
    nextKid: 101, nextPlan: 101 + plans.length, nextCoach: 104, nextReceipt: 1001 };
}

export function migrateAcademyDesk(state: AcademyDeskState): AcademyDeskState {
  if (state.nahedScheduleSet) return state;
  const coach = state.coaches.find((entry) => entry.id === 'AC-103' && entry.active && entry.categories.includes('fitness_sessions'));
  if (!coach || state.slots.some((slot) => slot.coachId === coach.id && slot.category === 'fitness_sessions')) {
    return { ...state, nahedScheduleSet: true };
  }
  const additional = [1, 3, 6].filter((weekday) => !state.slots.some((slot) =>
    slot.coachId === coach.id && slot.weekday === weekday && slot.start < '17:45' && slot.end > '17:00'))
    .map((weekday): AcademySlot => ({
      id: `nahed-fitness-${weekday}`, coachId: coach.id, category: 'fitness_sessions', weekday, start: '17:00', end: '17:45',
    }));
  return { ...state, nahedScheduleSet: true, slots: [...state.slots, ...additional] };
}

export function academyManager(role: UserRole) {
  return role === 'master_key' || role === 'admin' || role === 'manager';
}

export function academyStateForRole(state: AcademyDeskState, role: UserRole): AcademyDeskState {
  const visible = academyManager(role) ? state : { ...state, coaches: state.coaches.map((coach) => ({ ...coach, phone: '' })) };
  return role === 'trainer' ? { ...visible, kids: [], purchases: [], receipts: [] } : visible;
}

export class AcademyDeskError extends Error {}

function reject(message: string): never {
  throw new AcademyDeskError(message);
}

function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function timeOfDay(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

export function isAcademyAgeEligible(kid: Pick<AcademyKid, 'dob'>, plan: AcademyPlan, date: string) {
  const age = calculateAgeFromDob(kid.dob, date);
  return age !== null && age >= plan.minAge && age <= plan.maxAge && age < 18;
}

export function academyAppointmentElapsed(appointment: AcademyAppointment, now: string) {
  return `${appointment.day}T${appointment.end}:00+03:00` <=
    `${getKuwaitDateFromTimestamp(now)}T${getKuwaitTimeFromTimestamp(now)}:00+03:00`;
}

export function academyPurchaseRemaining(purchase: AcademyPurchase, now: string) {
  return purchase.cancelledAt ? 0 : purchase.appointments.filter((entry) => !academyAppointmentElapsed(entry, now)).length;
}

export function academyPurchaseStatus(purchase: AcademyPurchase, now: string) {
  const today = getKuwaitDateFromTimestamp(now);
  if (purchase.cancelledAt) return 'cancelled';
  if (purchase.endDate < today || (purchase.appointments.length > 0 && !academyPurchaseRemaining(purchase, now))) return 'expired';
  return purchase.startDate > today ? 'upcoming' : 'active';
}

export function quoteAcademyPurchase(
  state: AcademyDeskState,
  request: Pick<AcademyPurchaseFields, 'kidId' | 'planId' | 'startDate' | 'coachId' | 'slotIds'>,
  now: string
): Omit<AcademyPurchase, 'id'> & { quote: string } {
  const kid = state.kids.find((entry) => entry.id === request.kidId);
  const plan = state.plans.find((entry) => entry.id === request.planId && entry.active);
  if (!kid || !plan) reject('Select a child and an active Academy plan.');
  const today = getKuwaitDateFromTimestamp(now);
  if (!day.safeParse(request.startDate).success || request.startDate < today) reject('Choose a start date from today onward.');
  if (!isAcademyAgeEligible(kid, plan, today) || !isAcademyAgeEligible(kid, plan, request.startDate)) {
    reject('The child is outside the plan’s age range.');
  }

  const previous = state.purchases.filter((purchase) => purchase.kidId === kid.id && !purchase.cancelledAt);
  const sameCategory = previous.filter((purchase) => purchase.plan.category === plan.category);
  const latest = sameCategory[0];
  if (sameCategory.some((entry) => entry.endDate >= request.startDate)) {
    reject('Choose a start date after the child’s latest package in this category.');
  }
  const kind = latest ? latest.plan.id === plan.id ? 'renewal' : 'upgrade' : 'new';
  const appointments: AcademyAppointment[] = [];
  let startDate = request.startDate;
  let endDate = startDate;
  let coach: AcademyPurchase['coach'];
  if (plan.category === 'fitness_monthly') {
    endDate = addCalendarMonthsInclusive(startDate, 1);
  } else {
    const selected = state.coaches.find((entry) => entry.id === request.coachId && entry.active && entry.categories.includes(plan.category));
    if (!selected) reject('Choose an active coach for this plan.');
    coach = { id: selected.id, nameEn: selected.nameEn, nameAr: selected.nameAr };
    const slots = state.slots.filter((slot) => request.slotIds.includes(slot.id) &&
      slot.coachId === selected.id && slot.category === plan.category &&
      minutes(slot.end) - minutes(slot.start) >= plan.durationMinutes);
    if (!slots.length) reject('Choose at least one available timetable slot.');
    if (plan.daysPerWeek && new Set(slots.map((slot) => slot.weekday)).size !== plan.daysPerWeek) {
      reject(`Choose slots on ${plan.daysPerWeek} different days per week.`);
    }
    type Booking = AcademyAppointment & { kidId: string; category: AcademyCategory };
    const bookingsByDay = new Map<string, Booking[]>();
    for (const entry of state.purchases) {
      if (entry.cancelledAt) continue;
      for (const appointment of entry.appointments) {
        const bookings = bookingsByDay.get(appointment.day) ?? [];
        bookings.push({ ...appointment, kidId: entry.kidId, category: entry.plan.category });
        bookingsByDay.set(appointment.day, bookings);
      }
    }
    const available = [...slots].sort((a, b) => a.start.localeCompare(b.start));
    const deadline = plan.category === 'swim_group' ? addCalendarMonthsInclusive(startDate, 1) : shiftIsoDate(startDate, 729);
    for (let date = startDate; date <= deadline && appointments.length < plan.classes; date = shiftIsoDate(date, 1)) {
      const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
      if (!isAcademyAgeEligible(kid, plan, date)) break;
      const candidates = available.filter((slot) => slot.weekday === weekday);
      for (const slot of candidates) {
        const end = timeOfDay(minutes(slot.start) + plan.durationMinutes);
        if (Date.parse(`${date}T${slot.start}:00+03:00`) <= Date.parse(now)) continue;
        const overlaps = (bookingsByDay.get(date) ?? []).filter((entry) => entry.start < end && entry.end > slot.start);
        if (overlaps.some((entry) => entry.kidId === kid.id)) continue;
        const occupied = overlaps.filter((entry) => entry.coachId === selected.id);
        const shared = plan.category === 'swim_group' && occupied.every((entry) =>
          entry.category === plan.category && entry.start === slot.start && entry.end === end);
        if (occupied.length && (!shared || occupied.length >= (slot.capacity ?? Infinity))) continue;
        appointments.push({ day: date, start: slot.start, end, slotId: slot.id, coachId: selected.id });
        break;
      }
    }
    if (appointments.length !== plan.classes) reject('There is not enough timetable availability for this package.');
    startDate = appointments[0].day;
    endDate = appointments[appointments.length - 1].day;
  }

  const quote = JSON.stringify([plan.id, plan.feeKwd, plan.classes, coach?.id, kind, startDate, endDate,
    appointments.map((entry) => [entry.day, entry.start, entry.end, entry.slotId])]);
  return { kidId: kid.id, plan, coach, startDate, endDate, kind, appointments, quote };
}

function replaceRecord<T extends { id: string }>(entries: T[], record: T) {
  return entries.some((entry) => entry.id === record.id)
    ? entries.map((entry) => entry.id === record.id ? record : entry)
    : [record, ...entries];
}

export function applyAcademyCommand(
  state: AcademyDeskState, input: AcademyCommand, context: AcademyDeskContext
): { state: AcademyDeskState; kidId?: string; receiptId?: string } {
  const parsed = academyCommandSchema.safeParse(input);
  if (!parsed.success) reject('Check the required Academy fields.');
  const command = parsed.data;
  const { actor, now } = context;
  if (actor.role === 'trainer') reject('This Academy action requires front-desk access.');
  if (command.type !== 'kid' && command.type !== 'purchase' && !academyManager(actor.role)) {
    reject('An Academy manager must make this change.');
  }

  switch (command.type) {
    case 'kid': {
      const { kid, id } = command;
      const known = state.kids.find((entry) => entry.id === id);
      if (id && !known) reject('The child record could not be found.');
      if (!kid.civilId || !kid.nameAr) reject('Enter the child’s Arabic name and 12-digit Civil ID.');
      if (state.kids.some((entry) => entry.id !== id && entry.civilId === kid.civilId)) {
        reject('This Civil ID already has an Academy profile.');
      }
      const today = getKuwaitDateFromTimestamp(now);
      const age = calculateAgeFromDob(kid.dob, today);
      if (age === null || (age >= 18 && (!known || kid.dob !== known.dob))) reject('Academy admissions require a child under 18.');
      const phone = normalizeDisplayDigits(kid.guardianPhone);
      if (!isValidKuwaitPhone(phone)) reject('Enter a valid Kuwait guardian phone number.');
      const guardianPhone = normalizeKuwaitPhone(phone);
      const normalized = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim();
      if (state.kids.some((entry) => entry.id !== id && normalized(entry.name) === normalized(kid.name) &&
          entry.dob === kid.dob && (entry.guardianPhone === guardianPhone || normalized(entry.guardianName) === normalized(kid.guardianName)))) {
        reject('This child already has an Academy ID. Search the roster to use the existing profile.');
      }
      const record = { ...kid, guardianPhone, id: known?.id ?? `A-${state.nextKid}`, createdAt: known?.createdAt ?? now };
      return { state: { ...state, kids: replaceRecord(state.kids, record), nextKid: state.nextKid + (known ? 0 : 1) }, kidId: record.id };
    }
    case 'plan': {
      const { plan, id } = command;
      const known = state.plans.find((entry) => entry.id === id);
      if (id && !known) reject('The Academy plan could not be found.');
      if (plan.minAge > plan.maxAge) reject('Minimum age must be at or below maximum age.');
      if (plan.category === 'swim_group' && (!plan.daysPerWeek || plan.classes > plan.daysPerWeek * 4)) {
        reject('Set the group plan’s weekly frequency so all classes fit within one month.');
      }
      if (known && known.category !== plan.category && state.purchases.some((entry) => entry.plan.id === id)) {
        reject('Create a separate plan for a different category. This plan has purchase history.');
      }
      const record = { ...plan, id: id ?? `AP-${state.nextPlan}` };
      return { state: { ...state, plans: replaceRecord(state.plans, record), nextPlan: state.nextPlan + (id ? 0 : 1) } };
    }
    case 'coach': {
      const { coach, id } = command;
      if (id && !state.coaches.some((entry) => entry.id === id)) reject('The Academy coach could not be found.');
      const phone = normalizeDisplayDigits(coach.phone);
      if (phone && !isValidKuwaitPhone(phone)) reject('Enter a valid Kuwait coach phone number.');
      if (id && state.slots.some((slot) => slot.coachId === id && !coach.categories.includes(slot.category))) {
        reject('Remove the coach’s timetable slots in that category before changing their activities.');
      }
      const record = { ...coach, phone: phone ? normalizeKuwaitPhone(phone) : '', id: id ?? `AC-${state.nextCoach}` };
      return { state: { ...state, coaches: replaceRecord(state.coaches, record), nextCoach: state.nextCoach + (id ? 0 : 1) } };
    }
    case 'slot': {
      const { slot, id } = command;
      if (id && !state.slots.some((entry) => entry.id === id)) reject('The timetable slot could not be found.');
      if (!state.coaches.some((coach) => coach.id === slot.coachId && coach.categories.includes(slot.category))) {
        reject('Choose a coach who offers this activity.');
      }
      if (slot.end <= slot.start) reject('The slot must end after it starts on the same day.');
      if (state.slots.some((entry) => entry.id !== id && entry.coachId === slot.coachId &&
          entry.weekday === slot.weekday && entry.start < slot.end && entry.end > slot.start)) {
        reject('This coach already has an overlapping timetable slot.');
      }
      return { state: { ...state, slots: replaceRecord(state.slots, { ...slot, id: id ?? crypto.randomUUID() }) } };
    }
    case 'remove': {
      const { entity, id } = command;
      if (entity === 'plan') {
        if (state.purchases.some((entry) => entry.plan.id === id)) reject('Deactivate this plan to preserve its history.');
        return { state: { ...state, plans: state.plans.filter((entry) => entry.id !== id) } };
      }
      if (entity === 'coach') {
        if (state.purchases.some((entry) => entry.coach?.id === id)) reject('Deactivate this coach to preserve their booking history.');
        return { state: { ...state, coaches: state.coaches.filter((entry) => entry.id !== id), slots: state.slots.filter((entry) => entry.coachId !== id) } };
      }
      return { state: { ...state, slots: state.slots.filter((slot) => slot.id !== id) } };
    }
    case 'purchase': {
      const purchase = command.purchase;
      const replay = state.receipts.find((entry) => entry.idempotencyKey === purchase.requestId);
      if (replay) {
        if (replay.memberId !== purchase.kidId || !state.purchases.some((entry) => entry.id === replay.linkedEntityId && entry.plan.id === purchase.planId)) {
          reject('This checkout was already used for a different purchase.');
        }
        return { state, receiptId: replay.id };
      }
      const { quote, ...booking } = quoteAcademyPurchase(state, purchase, now);
      if (quote !== purchase.quote) reject('The plan or timetable changed. Review the updated schedule before charging.');
      const kid = state.kids.find((entry) => entry.id === booking.kidId)!;
      const selected = context.methods.find((method) => method.id === purchase.methodId);
      const bd = purchase.breakdown;
      const receivesPayment = Object.values(bd).some((value) => value > 0);
      const method = receivesPayment ? inferPaymentMethodFromBreakdown(bd) : selected?.channelBucket ?? 'knet';
      const buckets = [['cash', bd.cashKwd], ['knet', bd.knetKwd], ['card', bd.cardKwd], ['bank_transfer', bd.bankTransferKwd]] as const;
      if (!context.methods.length || (purchase.methodId && (!selected || selected.channelBucket !== method)) ||
        buckets.some(([bucket, cost]) => cost > 0 && !context.methods.some((entry) => entry.channelBucket === bucket))) {
        reject('Select a payment method permitted for your account.');
      }
      if (bd.knetKwd > 0 && !purchase.knetCardBrand) reject('Select Mastercard or Visa for KNET.');
      const discount = validateManualDiscount({
        grossKwd: booking.plan.feeKwd, discountKwd: purchase.discount, maxDiscountPercent: context.maxDiscountPercent,
      });
      if (!discount.ok) reject('Check the Academy discount against the club’s discount limit.');
      const items: Receipt['items'] = [{
        id: crypto.randomUUID(), category: 'academy', descriptionEn: booking.plan.nameEn,
        descriptionAr: booking.plan.nameAr, quantity: 1, unitPriceKwd: booking.plan.feeKwd,
      }];
      const totals = calculateReceiptTotals({
        items, discountKwd: discount.cleanDiscountKwd, taxRatePercent: context.taxRatePercent,
        lockerDepositKwd: 0, maxDiscountPercent: context.maxDiscountPercent,
      });
      if (!validatePaymentBreakdown(totals.grandTotalKwd, bd).valid) reject('The payment amounts must match the total.');
      const bookingId = crypto.randomUUID();
      const receipt: Receipt = {
        ...totals, id: crypto.randomUUID(), receiptNumber: `AR-${state.nextReceipt}`, memberId: kid.id,
        items, taxRatePercent: context.taxRatePercent, createdAt: now,
        memberNameEn: kid.name, memberNameAr: kid.nameAr || kid.name, memberCode: kid.id, memberPhone: kid.guardianPhone, memberGender: kid.gender,
        membershipStartDate: booking.startDate, membershipEndDate: booking.endDate, purpose: 'academy_program',
        linkedEntityId: bookingId, idempotencyKey: purchase.requestId, paymentBreakdown: bd, paymentMethod: method,
        paymentMethodId: selected?.id, paymentMethodLabelEn: selected?.nameEn, paymentMethodLabelAr: selected?.nameAr,
        knetCardBrand: bd.knetKwd > 0 ? purchase.knetCardBrand : undefined,
        createdByName: actor.name, createdByRole: actor.role, remarks: purchase.remarks,
        approvedBy: totals.discountKwd > 0 ? actor.name : undefined, format: purchase.format, lockerDepositKwd: 0,
        gymSnapshot: {
          ...context.snapshot,
          termsEn: booking.plan.category === 'fitness_monthly'
            ? 'Flexible access to scheduled kids fitness classes during the paid month.'
            : 'Missed sessions count as used. Academy bookings are non-transferable and non-refundable.',
          termsAr: booking.plan.category === 'fitness_monthly'
            ? 'حضور مرن لحصص الأطفال المجدولة خلال الشهر المدفوع.'
            : 'تُحتسب الحصص الفائتة. حجوزات الأكاديمية غير قابلة للتحويل أو الاسترداد.',
        },
      };
      return { state: { ...state, nextReceipt: state.nextReceipt + 1, receipts: [receipt, ...state.receipts],
        purchases: [{ ...booking, id: bookingId }, ...state.purchases] }, receiptId: receipt.id };
    }
    case 'void': {
      const receipt = state.receipts.find((entry) => entry.id === command.id);
      const booking = state.purchases.find((entry) => entry.id === receipt?.linkedEntityId);
      if (!receipt || !booking || receipt.status !== 'PAID') reject('The paid Academy receipt could not be found.');
      const starts = booking.appointments[0]
        ? Date.parse(`${booking.startDate}T${booking.appointments[0].start}:00+03:00`)
        : Date.parse(`${booking.startDate}T00:00:00+03:00`);
      if (starts <= Date.parse(now)) reject('A receipt can only be voided before the Academy package starts.');
      return { state: { ...state,
        receipts: replaceRecord(state.receipts, { ...receipt, status: 'CANCELLED' }),
        purchases: replaceRecord(state.purchases, { ...booking, cancelledAt: now, cancelledBy: actor.name }),
      } };
    }
  }
}
