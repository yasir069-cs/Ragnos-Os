import assert from 'node:assert/strict';
import test from 'node:test';
import { initialGymSettings } from '../data/mockData';
import {
  academyPurchaseRemaining, academyPurchaseStatus, academyStateForRole, applyAcademyCommand, createAcademyDesk,
  quoteAcademyPurchase, type AcademyDeskContext, type AcademyDeskState, type AcademyPurchaseFields,
} from './academyDesk';
import { summarizeKnetCards } from './gymCalculations';
import { getDefaultPaymentMethodConfigs } from './modules4to10';

const firstname = { name: 'Test Learner', nameAr: 'متدرب اختبار', civilId: '295010100001', dob: '2015-01-01', address: 'Salmiya test address',
  guardianName: 'Test Guardian', guardianPhone: '55550104', gender: 'men' as const };
const today = '2026-12-03';
const context: AcademyDeskContext = {
  now: today + 'T08:00:00Z', actor: { id: 'fixture', name: 'Staff fixture', role: 'manager' },
  snapshot: initialGymSettings, maxDiscountPercent: 20, taxRatePercent: 0, methods: getDefaultPaymentMethodConfigs(),
};

function admit(state = createAcademyDesk()) {
  return applyAcademyCommand(state, { type: 'kid', kid: firstname }, context).state;
}

function payment(state: AcademyDeskState, input: Pick<AcademyPurchaseFields, 'kidId' | 'planId' | 'startDate' | 'coachId' | 'slotIds'>) {
  const booking = quoteAcademyPurchase(state, input, context.now);
  return {
    ...input, quote: booking.quote, requestId: 'checkout-1', discount: 0, methodId: 'pm-knet',
    knetCardBrand: 'visa', format: 'A4',
    breakdown: { knetKwd: booking.plan.feeKwd, cashKwd: 0, cardKwd: 0, bankTransferKwd: 0 },
  } satisfies AcademyPurchaseFields;
}

test('flyer rates stay distinct across fitness, monthly, group swimming and private swimming', () => {
  const state = createAcademyDesk();
  const rates = (category: string) => state.plans.filter((plan) => plan.category === category).map((plan) => [plan.classes, plan.feeKwd]);
  assert.deepEqual(rates('fitness_sessions'), [[1, 6], [10, 50], [20, 85]]);
  assert.deepEqual(rates('fitness_monthly'), [[12, 50]]);
  assert.deepEqual(rates('swim_group'), [[8, 40], [12, 50]]);
  assert.deepEqual(rates('swim_private'), [[1, 10], [10, 80], [14, 100], [18, 120]]);
  assert.equal(state.slots.filter((slot) => slot.coachId === 'AC-103' && slot.category === 'fitness_monthly').length, 3);
  assert.deepEqual(state.slots.filter((slot) => slot.coachId === 'AC-103' && slot.category === 'fitness_sessions')
    .map(({ weekday, start, end }) => [weekday, start, end]), [1, 3, 6].map((weekday) => [weekday, '17:00', '17:45']));
  assert.equal(state.slots.filter((slot) => slot.coachId === 'AC-101').length, 12);
});

test('Academy admissions reject adults and duplicate kids without using the gym member roster', () => {
  const state = admit();
  assert.equal(state.kids[0].id, 'A-101');
  assert.equal(state.kids[0].guardianPhone, '+965 55550104');
  assert.throws(() => applyAcademyCommand(state, { type: 'kid', kid: { ...firstname, civilId: '295010100008', guardianPhone: '55550105' } }, context), /already has an Academy ID/);
  assert.throws(() => applyAcademyCommand(state, { type: 'kid', kid: { ...firstname, name: 'Different Child' } }, context), /Civil ID/);
  assert.throws(() => applyAcademyCommand(state, { type: 'kid', kid: { ...firstname, civilId: '295010100009', dob: '2008-12-03' } }, context), /under 18/);
  assert.equal(academyStateForRole(state, 'trainer').kids.length, 0);
});

test('booked swimming classes are used when their time passes and renew on the original Academy ID', () => {
  const state = admit();
  const slots = state.slots.filter((entry) => entry.coachId === 'AC-102');
  const purchase = payment(state, {
    kidId: 'A-101', planId: 'AP-106', coachId: 'AC-102', slotIds: slots.map((entry) => entry.id), startDate: today,
  });
  const first = applyAcademyCommand(state, { type: 'purchase', purchase }, context).state;
  assert.equal(first.kids[0].id, 'A-101');
  assert.equal(first.receipts[0].receiptNumber, 'AR-1001');
  const booking = first.purchases[0];
  assert.equal(booking.appointments.length, 12);
  const firstEnd = booking.appointments[0];
  assert.equal(academyPurchaseRemaining(booking, `${firstEnd.day}T${firstEnd.end}:00+03:00`), 11);
  assert.equal(academyPurchaseStatus(booking, '2027-01-12T09:00:00Z'), 'expired');
  assert.equal(applyAcademyCommand(first, { type: 'purchase', purchase }, context).state.receipts.length, 1);
  assert.throws(() => applyAcademyCommand(first, { type: 'remove', entity: 'plan', id: booking.plan.id }, context), /preserve its history/);
  assert.throws(() => applyAcademyCommand(first, { type: 'remove', entity: 'coach', id: 'AC-102' }, context), /preserve their booking history/);

  const renewal = payment(first, { ...purchase, startDate: '2027-01-12' });
  const renewed = applyAcademyCommand(first, { type: 'purchase', purchase: { ...renewal, requestId: 'checkout-2' } }, context).state;
  assert.equal(renewed.purchases[0].kind, 'renewal');
  assert.equal(renewed.kids[0].id, 'A-101');
  assert.deepEqual(renewed.receipts.map((entry) => entry.receiptNumber), ['AR-1002', 'AR-1001']);
  assert.equal(summarizeKnetCards(renewed.receipts).visa, 100);
});

test('monthly access has no booked attendance and requires KNET brand for the KNET split amount', () => {
  const state = admit();
  const purchase = payment(state, { kidId: 'A-101', planId: 'AP-104', slotIds: [], startDate: today });
  const split = { ...purchase, methodId: undefined, breakdown: { ...purchase.breakdown, cashKwd: 15, knetKwd: 35 } };
  assert.throws(() => applyAcademyCommand(state, { type: 'purchase', purchase: { ...split, knetCardBrand: undefined } }, context), /Mastercard or Visa/);
  const paid = applyAcademyCommand(state, { type: 'purchase', purchase: { ...split, knetCardBrand: 'mastercard' } }, context).state;
  assert.deepEqual(paid.purchases[0].appointments, []);
  assert.equal(paid.purchases[0].endDate, '2027-01-02');
  assert.equal(summarizeKnetCards(paid.receipts).mastercard, 35);
  assert.throws(() => quoteAcademyPurchase(paid, purchase, context.now), /latest package/);
});

test('private sessions respect coach collisions without fabricating availability', () => {
  let state = admit();
  state = applyAcademyCommand(state, { type: 'kid', kid: { ...firstname, name: 'Second Learner', civilId: '295010100002' } }, context).state;
  const input = { kidId: 'A-101', planId: 'AP-107', startDate: today, coachId: 'AC-101', slotIds: [] as string[] };
  assert.throws(() => quoteAcademyPurchase(state, input, context.now), /timetable slot/);
  state = applyAcademyCommand(state, { type: 'slot', slot: {
    coachId: 'AC-101', category: 'swim_private', weekday: 4, start: '15:00', end: '15:45',
  } }, context).state;
  input.slotIds = [state.slots[0].id];
  const first = payment(state, input);
  const paid = applyAcademyCommand(state, { type: 'purchase', purchase: first }, context).state;
  assert.equal(paid.purchases[0].startDate, today);
  const next = quoteAcademyPurchase(paid, { ...input, kidId: 'A-102' }, context.now);
  assert.equal(next.startDate, '2026-12-10');
});
