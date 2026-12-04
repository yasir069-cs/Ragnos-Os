import { z } from 'zod';
import { initialStaff, PT_RATE_CARDS } from '../data/mockData';
import type { Receipt } from '../types/ragnos';
import type { AcademyDeskContext } from './academyDesk';
import { normalizeDisplayDigits } from './branding';
import {
  DAILY_VISITOR_PLANS, getKuwaitDateFromTimestamp, inferPaymentMethodFromBreakdown,
  isValidKuwaitPhone, normalizeKuwaitPhone, roundKwd, shiftIsoDate, validatePaymentBreakdown,
} from './gymCalculations';
import { isAdultPtEligible } from './trainingEligibility';

export type OperationsDeskId = 'pt' | 'visitors' | 'member-pt';
const id = z.string().max(70).regex(/^[a-zA-Z0-9_-]+$/);
const text = z.string().trim().min(1).max(160);
const categories = ['gym_adult', 'swimming_private', 'swimming_group', 'time_based', 'visit_count'] as const;
const ptCategories = ['gym_adult', 'swimming_private', 'swimming_group'] as const;
const scope = z.enum(['member', 'non_member', 'visitor']);
const amount = z.number().min(0).max(10000);
const personSchema = z.object({
  nameEn: text, nameAr: z.string().trim().max(160), phone: z.string().trim().min(8).max(32),
  dob: z.iso.date().optional(), gender: z.enum(['men', 'women']), address: z.string().trim().max(240),
});
const planSchema = z.object({
  nameEn: text, nameAr: text, scope, category: z.enum(categories),
  units: z.number().int().min(1).max(365), duration: z.number().int().min(1).max(365),
  feeKwd: amount.positive(), active: z.boolean(),
});
const trainerSchema = z.object({
  nameEn: text, nameAr: text, phone: z.string().trim().max(32),
  categories: z.array(z.enum(ptCategories)).min(1).max(3), active: z.boolean(),
});
const chargeSchema = z.object({
  requestId: id, customerId: id, planId: id, trainerId: id.optional(), startDate: z.iso.date(),
  expectedFee: amount, expectedUnits: z.number().int().min(1), expectedDuration: z.number().int().min(1),
  methodId: id.optional(), knetCardBrand: z.enum(['mastercard', 'visa']).optional(),
  breakdown: z.object({ knetKwd: amount, cashKwd: amount, cardKwd: amount, bankTransferKwd: amount }),
  format: z.enum(['A4', '80mm']),
});
export const operationsCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('customer'), id: id.optional(), fields: personSchema }),
  z.object({ type: z.literal('recover'), id }),
  z.object({ type: z.literal('convert'), id, memberId: id, memberCode: text }),
  z.object({ type: z.literal('plan'), id: id.optional(), fields: planSchema }),
  z.object({ type: z.literal('trainer'), id: id.optional(), fields: trainerSchema }),
  z.object({ type: z.literal('delete'), entity: z.enum(['plan', 'trainer']), id }),
  z.object({ type: z.literal('charge'), fields: chargeSchema }),
  z.object({ type: z.literal('entry'), id, requestId: id, notes: z.string().trim().max(280).optional() }),
  z.object({ type: z.literal('checkout'), id }),
  z.object({ type: z.literal('void'), id }),
]);
export type OperationsCommand = z.infer<typeof operationsCommandSchema>;
export type DeskCustomerFields = z.infer<typeof personSchema>;
export type DeskPlanFields = z.infer<typeof planSchema>;
export type DeskTrainerFields = z.infer<typeof trainerSchema>;
export type DeskCategory = DeskPlanFields['category'];
export type DeskCharge = z.infer<typeof chargeSchema>;
export type DeskCustomer = DeskCustomerFields & { id: string; createdAt: string; legacyIds: string[]; convertedMember?: { id: string; code: string } };
export type DeskPlan = DeskPlanFields & { id: string };
export type DeskTrainer = DeskTrainerFields & { id: string };
export type DeskUse = { id: string; at: string; by: string; endedAt?: string; notes?: string };
export type DeskPackage = {
  id: string; customerId: string; plan: DeskPlan; trainer?: DeskTrainer; startDate: string;
  endDate?: string; receiptId: string; visits: DeskUse[]; cancelledAt?: string;
};
export type OperationsDesk = {
  swimmingGroupAdded?: boolean;
  customers: DeskCustomer[]; plans: DeskPlan[]; trainers: DeskTrainer[]; packages: DeskPackage[]; receipts: Receipt[];
  nextCustomer: number; nextPlan: number; nextTrainer: number; nextReceipt: number;
};
export type OperationsContext = AcademyDeskContext & { legacy?: DeskCustomerFields };

export const deskCategoryLabels: Record<DeskCategory, [string, string]> = {
  gym_adult: ['Gym PT', 'التدريب الشخصي'],
  swimming_private: ['Private swimming', 'سباحة خاصة'],
  swimming_group: ['Swimming group classes', 'حصص سباحة جماعية'],
  time_based: ['Day pass', 'دخول حسب المدة'],
  visit_count: ['Visit pack', 'باقة زيارات'],
};

export function createOperationsDesk(key: OperationsDeskId, demo = false): OperationsDesk {
  const plans: DeskPlan[] = [];
  if (key !== 'visitors') {
    const audience = key === 'member-pt' ? 'member' : 'non_member';
    for (const rate of PT_RATE_CARDS) {
      if (rate.category === 'gym_youth') continue;
      plans.push({
        id: `${rate.id}-${audience}`, nameEn: rate.labelEn, nameAr: rate.labelAr, scope: audience,
        category: rate.category, units: rate.sessions, duration: 45, active: true,
        feeKwd: audience === 'non_member' ? rate.nonMemberPriceKwd ?? rate.memberPriceKwd : rate.memberPriceKwd,
      });
    }
  } else {
    for (const plan of Object.values(DAILY_VISITOR_PLANS)) {
      plans.push({ id: `dv-plan-${plan.id}`, nameEn: plan.labelEn, nameAr: plan.labelAr, scope: 'visitor',
        category: plan.passType, units: plan.visitAllowance ?? plan.durationDays, duration: plan.durationDays,
        feeKwd: plan.feeKwd, active: true });
    }
  }
  const trainers: DeskTrainer[] = key === 'pt' && demo ? initialStaff
    .filter((staff) => staff.status === 'active' && (staff.role === 'Trainer' || staff.role === 'Senior Coach'))
    .map((staff, index) => ({
      id: `PTC-${101 + index}`, nameEn: staff.fullNameEn, nameAr: staff.fullNameAr, phone: '',
      categories: /swim|aquatic|pool/i.test(staff.specialtyEn) ? ['swimming_private'] : ['gym_adult'], active: true,
    })) : [];
  return migrateOperationsDesk(key, { customers: [], plans, trainers, packages: [], receipts: [],
    nextCustomer: 101, nextPlan: 101, nextTrainer: 101 + trainers.length, nextReceipt: 1001 });
}

export function migrateOperationsDesk(key: OperationsDeskId, state: OperationsDesk): OperationsDesk {
  if (key === 'visitors' || state.swimmingGroupAdded) return state;
  const scopes: DeskPlan['scope'][] = key === 'member-pt' ? ['member'] :
    state.plans.some((plan) => plan.scope === 'member') ? ['member', 'non_member'] : ['non_member'];
  const groupPlans = scopes.flatMap((scope) =>
    [[8, 40], [12, 50]].map(([units, feeKwd]): DeskPlan => ({
      id: `pt-swim-group-${units}-${scope}`, scope, category: 'swimming_group', units, duration: 45,
      nameEn: `Swimming group · ${units} classes`, nameAr: `سباحة جماعية · ${units} حصة`, feeKwd, active: true,
    })));
  return {
    ...state, swimmingGroupAdded: true,
    plans: [...state.plans, ...groupPlans.filter((entry) => !state.plans.some((plan) => plan.id === entry.id))],
    trainers: state.trainers.map((trainer) => trainer.categories.includes('swimming_private') &&
      !trainer.categories.includes('swimming_group') ? { ...trainer, categories: [...trainer.categories, 'swimming_group'] } : trainer),
  };
}

export function memberPtCatalogue(legacy?: OperationsDesk): OperationsDesk {
  const seed = createOperationsDesk('member-pt');
  if (!legacy?.plans.some((plan) => plan.scope === 'member')) return seed;
  const migrated = migrateOperationsDesk('member-pt', legacy);
  return { ...seed, nextPlan: migrated.nextPlan, plans: migrated.plans.filter((plan) => plan.scope === 'member') };
}

export function operationsManager(role: OperationsContext['actor']['role']) {
  return role === 'master_key' || role === 'admin' || role === 'manager';
}

export function operationsStateForRole(state: OperationsDesk, role: OperationsContext['actor']['role'], key: OperationsDeskId) {
  const visible = key === 'pt' ? { ...state, plans: state.plans.filter((plan) => plan.scope === 'non_member') } : state;
  if (role !== 'trainer') return visible;
  return {
    ...visible, receipts: [],
    customers: key === 'pt' ? visible.customers.map((entry) => ({ ...entry, phone: '', dob: undefined, address: '' })) : [],
    packages: key === 'pt' ? visible.packages : [],
    trainers: visible.trainers.map((trainer) => ({ ...trainer, phone: '' })),
  };
}

export class OperationsDeskError extends Error {}
function reject(message: string): never { throw new OperationsDeskError(message); }

const cleanName = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const isPt = (category: DeskCategory) => category === 'gym_adult' || category === 'swimming_private' || category === 'swimming_group';
const matches = (a: DeskCustomerFields, b: DeskCustomerFields) =>
  a.phone === b.phone && (cleanName(a.nameEn) === cleanName(b.nameEn) || Boolean(a.nameAr && b.nameAr && cleanName(a.nameAr) === cleanName(b.nameAr)));

export function deskPackageStatus(entry: DeskPackage, today: string) {
  if (entry.cancelledAt) return 'cancelled';
  if (entry.startDate > today) return 'upcoming';
  if (entry.endDate && entry.endDate < today) return 'expired';
  if (entry.plan.category !== 'time_based' && entry.visits.length >= entry.plan.units) return 'completed';
  return 'active';
}

export function nextVisitorStart(state: OperationsDesk, customerId: string, today: string) {
  const end = state.packages.filter((entry) => entry.customerId === customerId &&
      ['active', 'upcoming'].includes(deskPackageStatus(entry, today)))
    .reduce((latest, entry) => entry.endDate && entry.endDate > latest ? entry.endDate : latest, '');
  return end >= today ? shiftIsoDate(end, 1) : today;
}

function replace<T extends { id: string }>(entries: T[], value: T) {
  return entries.some((entry) => entry.id === value.id)
    ? entries.map((entry) => entry.id === value.id ? value : entry) : [value, ...entries];
}

export function updateOperationsDesk(
  key: OperationsDeskId, state: OperationsDesk, input: OperationsCommand, context: OperationsContext,
): { state: OperationsDesk; customerId?: string; receiptId?: string } {
  const parsed = operationsCommandSchema.safeParse(input);
  if (!parsed.success) reject('Check the required fields.');
  const command = parsed.data;
  const { actor, now } = context;
  if (key === 'member-pt' && command.type !== 'plan' && !(command.type === 'delete' && command.entity === 'plan')) {
    reject('Only member PT plans can be changed in this catalog.');
  }

  const today = getKuwaitDateFromTimestamp(now);
  if (actor.role === 'trainer' && (key !== 'pt' || command.type !== 'entry')) reject('Front-desk access is required.');
  if (['plan', 'trainer', 'delete', 'void'].includes(command.type) && !operationsManager(actor.role)) {
    reject('A manager must make this change.');
  }
  if (command.type === 'convert') {
    const visitor = state.customers.find((entry) => entry.id === command.id);
    if (key !== 'visitors' || !visitor) reject('Visitor profile was not found.');
    if (visitor.convertedMember && visitor.convertedMember.id !== command.memberId) {
      reject('This visitor is already linked to a gym member.');
    }
    return { state: { ...state, customers: replace(state.customers, {
      ...visitor, convertedMember: { id: command.memberId, code: command.memberCode },
    }) } };
  }
  if (command.type === 'customer' || command.type === 'recover') {
    const old = command.type === 'customer' && command.id ? state.customers.find((entry) => entry.id === command.id) : undefined;
    if (command.type === 'customer' && command.id && !old) reject('The original profile could not be found.');
    const fields = command.type === 'recover' ? context.legacy : command.fields;
    if (!fields) reject('The previous record could not be found.');
    const validated = personSchema.safeParse(fields);
    if (!validated.success) reject('This previous record needs a valid name and phone before it can be reused.');
    const phone = normalizeDisplayDigits(validated.data.phone);
    if (!isValidKuwaitPhone(phone)) reject('Enter a valid Kuwait phone number.');
    if (key === 'pt' && command.type === 'customer' && validated.data.dob && !isAdultPtEligible(validated.data.dob, today)) {
      reject('Personal Training requires a date of birth showing age 18+.');
    }
    const details = { ...validated.data, phone: normalizeKuwaitPhone(phone) };
    const existing = state.customers.find((entry) => entry.id !== old?.id && (
      (command.type === 'recover' && entry.legacyIds.includes(command.id)) || matches(entry, details)));
    if (existing && command.type === 'customer') reject('This customer already has a profile. Search by name or phone.');
    const keep = old ?? existing;
    const record = { ...(keep && command.type === 'recover' ? keep : details),
      id: keep?.id ?? `${key === 'pt' ? 'PT' : 'DV'}-${state.nextCustomer}`,
      createdAt: keep?.createdAt ?? now, convertedMember: keep?.convertedMember, legacyIds: command.type === 'recover'
        ? [...new Set([...(keep?.legacyIds ?? []), command.id])] : keep?.legacyIds ?? [],
    };
    return { state: { ...state, customers: replace(state.customers, record), nextCustomer: state.nextCustomer + (keep ? 0 : 1) }, customerId: record.id };
  }
  if (command.type === 'plan') {
    const { id, fields } = command;
    const expectedScope = key === 'member-pt' ? 'member' : key === 'pt' ? 'non_member' : 'visitor';
    if (fields.scope !== expectedScope || (key !== 'visitors') !== isPt(fields.category)) {
      reject('Select a plan type from this section.');
    }
    const old = state.plans.find((plan) => plan.id === id);
    if (id && !old) reject('This plan could not be found.');
    if (old && (old.scope !== fields.scope || old.category !== fields.category)) reject('Create a plan in the other catalog instead.');
    const plan = { ...fields, id: id ?? `${key === 'member-pt' ? 'PTPM' : key === 'pt' ? 'PTP' : 'DVP'}-${state.nextPlan}` };
    return { state: { ...state, plans: replace(state.plans, plan), nextPlan: state.nextPlan + (id ? 0 : 1) } };
  }
  if (command.type === 'trainer') {
    const { id, fields } = command;
    if (key !== 'pt' || (id && !state.trainers.some((trainer) => trainer.id === id))) reject('This trainer could not be found.');
    const phone = normalizeDisplayDigits(fields.phone);
    if (phone && !isValidKuwaitPhone(phone)) reject('Enter a valid Kuwait trainer phone number.');
    const trainer = { ...fields, phone: phone ? normalizeKuwaitPhone(phone) : '', id: id ?? `PTC-${state.nextTrainer}` };
    return { state: { ...state, trainers: replace(state.trainers, trainer), nextTrainer: state.nextTrainer + (id ? 0 : 1) } };
  }
  if (command.type === 'delete') {
    if (command.entity === 'plan') {
      if (key === 'pt' && state.plans.some((plan) => plan.id === command.id && plan.scope !== 'non_member')) {
        reject('Manage gym member plans in the member PT catalog.');
      }
      if (state.packages.some((entry) => entry.plan.id === command.id)) reject('Deactivate this plan to keep its sales history.');
      return { state: { ...state, plans: state.plans.filter((entry) => entry.id !== command.id) } };
    }
    if (state.packages.some((entry) => entry.trainer?.id === command.id)) reject('Deactivate this trainer to keep their client history.');
    return { state: { ...state, trainers: state.trainers.filter((entry) => entry.id !== command.id) } };
  }
  if (command.type === 'charge') {
    const purchase = command.fields;
    const replay = state.receipts.find((entry) => entry.idempotencyKey === purchase.requestId);
    if (replay) {
      if (replay.memberId !== purchase.customerId || !state.packages.some((entry) => entry.receiptId === replay.id &&
          entry.plan.id === purchase.planId && entry.startDate === purchase.startDate && entry.trainer?.id === purchase.trainerId)) {
        reject('This checkout was already used for a different purchase.');
      }
      return { state, receiptId: replay.id };
    }
    const customer = state.customers.find((entry) => entry.id === purchase.customerId);
    const plan = state.plans.find((entry) => entry.id === purchase.planId && entry.active &&
      entry.scope === (key === 'pt' ? 'non_member' : 'visitor'));
    if (!customer || !plan) reject('Select an existing profile and an active plan.');
    if (plan.feeKwd !== purchase.expectedFee || plan.units !== purchase.expectedUnits || plan.duration !== purchase.expectedDuration) {
      reject('The plan changed. Review the current terms before collecting payment.');
    }
    if (purchase.startDate < today) reject('Choose a start date from today onward.');
    const trainer = state.trainers.find((entry) => entry.id === purchase.trainerId && entry.active &&
      entry.categories.some((category) => category === plan.category));
    if (key === 'pt' && (!trainer || !isAdultPtEligible(customer.dob, today))) reject('Choose a trainer and verify the client is at least 18.');
    if (key === 'pt' && state.packages.some((entry) => entry.customerId === customer.id &&
      entry.plan.id === plan.id && entry.trainer?.id === trainer?.id && entry.startDate === purchase.startDate &&
      ['active', 'upcoming'].includes(deskPackageStatus(entry, today)))) {
      reject('This client already has this package with this trainer for the selected start date.');
    }
    if (key === 'visitors' && purchase.startDate < nextVisitorStart(state, customer.id, today)) {
      reject('The visitor already has a valid pass. Choose a start date after it ends or renew once the visits are used.');
    }
    const selected = context.methods.find((entry) => entry.id === purchase.methodId);
    const breakdown = purchase.breakdown;
    const method = inferPaymentMethodFromBreakdown(breakdown);
    const channels = [['knet', breakdown.knetKwd], ['cash', breakdown.cashKwd], ['card', breakdown.cardKwd], ['bank_transfer', breakdown.bankTransferKwd]] as const;
    if ((purchase.methodId && (!selected || selected.channelBucket !== method)) || !context.methods.length ||
      channels.some(([channel, value]) => value > 0 && !context.methods.some((entry) => entry.channelBucket === channel))) {
      reject('Use a payment method permitted for this account.');
    }
    if (breakdown.knetKwd > 0 && !purchase.knetCardBrand) reject('Select Mastercard or Visa for KNET.');
    if (!validatePaymentBreakdown(plan.feeKwd, breakdown).valid) reject('Payment amounts must match the plan price.');
    const packageId = crypto.randomUUID();
    const endDate = key === 'visitors' ? shiftIsoDate(purchase.startDate, plan.duration - 1) : undefined;
    const receipt: Receipt = {
      id: crypto.randomUUID(), receiptNumber: `${key === 'pt' ? 'PTR' : 'DVR'}-${state.nextReceipt}`, createdAt: now,
      memberId: customer.id, memberCode: customer.id, memberNameEn: customer.nameEn, memberNameAr: customer.nameAr || customer.nameEn,
      memberPhone: customer.phone, memberGender: customer.gender, linkedEntityId: packageId, idempotencyKey: purchase.requestId,
      membershipStartDate: purchase.startDate, membershipEndDate: endDate, purpose: key === 'pt' ? 'pt_package' : 'visitor_pass',
      items: [{ id: crypto.randomUUID(), category: key === 'pt' ? 'pt' : 'admission_fee', descriptionEn: plan.nameEn, descriptionAr: plan.nameAr, quantity: 1, unitPriceKwd: plan.feeKwd }],
      subtotalKwd: plan.feeKwd, discountKwd: 0, taxRatePercent: 0, taxAmountKwd: 0, lockerDepositKwd: 0,
      grandTotalKwd: plan.feeKwd, paidAmountKwd: roundKwd(plan.feeKwd),
      paymentMethod: method, paymentBreakdown: breakdown, paymentMethodId: selected?.id,
      paymentMethodLabelEn: selected?.nameEn, paymentMethodLabelAr: selected?.nameAr,
      knetCardBrand: breakdown.knetKwd > 0 ? purchase.knetCardBrand : undefined,
      status: 'PAID', format: purchase.format, createdByName: actor.name, createdByRole: actor.role, gymSnapshot: context.snapshot,
    };
    const packageEntry = { id: packageId, customerId: customer.id, plan, trainer, startDate: purchase.startDate, endDate, receiptId: receipt.id, visits: [] };
    return { state: { ...state, packages: [packageEntry, ...state.packages], receipts: [receipt, ...state.receipts], nextReceipt: state.nextReceipt + 1 }, receiptId: receipt.id };
  }
  const entry = state.packages.find((record) => record.id === command.id);
  if (!entry) reject('This package could not be found.');
  if (command.type === 'entry') {
    if (entry.visits.some((visit) => visit.id === command.requestId)) return { state };
    if (deskPackageStatus(entry, today) !== 'active') reject('This package has no available sessions or visits today.');
    if (key === 'visitors' && state.packages.some((item) => item.customerId === entry.customerId &&
      item.visits.some((visit) => !visit.endedAt))) reject('Check this visitor out before starting another visit.');
    const visits = [...entry.visits, { id: command.requestId, at: now, by: actor.name, notes: command.notes }];
    return { state: { ...state, packages: replace(state.packages, { ...entry, visits }) } };
  }
  if (command.type === 'checkout') {
    if (key !== 'visitors') reject('Checkout is only available for Daily Visitors.');
    const open = entry.visits.find((visit) => !visit.endedAt);
    if (!open) reject('No open visit was found.');
    return { state: { ...state, packages: replace(state.packages, { ...entry,
      visits: entry.visits.map((visit) => visit.id === open.id ? { ...visit, endedAt: now } : visit) }) } };
  }
  if (entry.cancelledAt || entry.visits.length) reject('A package can only be voided before it is used.');
  return { state: { ...state, packages: replace(state.packages, { ...entry, cancelledAt: now }),
    receipts: state.receipts.map((receipt) => receipt.id === entry.receiptId ? { ...receipt, status: 'CANCELLED' } : receipt) } };
}
