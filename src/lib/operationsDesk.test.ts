import assert from 'node:assert/strict';
import test from 'node:test';
import { initialGymSettings } from '../data/mockData';
import { getDefaultPaymentMethodConfigs } from './modules4to10';
import {
  createOperationsDesk, deskPackageStatus, memberPtCatalogue, nextVisitorStart, operationsStateForRole, updateOperationsDesk,
  type DeskCharge, type DeskCustomerFields, type OperationsContext,
} from './operationsDesk';

const context: OperationsContext = {
  now: '2026-12-03T10:00:00Z', actor: { name: 'Front desk fixture', role: 'manager' },
  methods: getDefaultPaymentMethodConfigs(), snapshot: initialGymSettings, maxDiscountPercent: 0, taxRatePercent: 0,
};
const customer: DeskCustomerFields = { nameEn: 'Test customer', nameAr: '', phone: '55550901', dob: '1990-02-10', address: '', gender: 'men' };
const today = '2026-12-03';

function charge(planId: string, customerId: string, fee: number, units: number, duration: number, extra: Partial<DeskCharge> = {}): DeskCharge {
  return {
    requestId: 'request-one', planId, customerId, startDate: today,
    expectedFee: fee, expectedUnits: units, expectedDuration: duration,
    methodId: 'pm-knet', knetCardBrand: 'mastercard', format: 'A4',
    breakdown: { knetKwd: fee, cashKwd: 0, cardKwd: 0, bankTransferKwd: 0 }, ...extra,
  };
}

test('returning visitors keep DV IDs and can renew after expiry without re-registering', () => {
  const imported = updateOperationsDesk('visitors', createOperationsDesk('visitors'), { type: 'recover', id: 'v-old' }, { ...context, legacy: customer });
  assert.equal(imported.customerId, 'DV-101');
  const same = updateOperationsDesk('visitors', imported.state, { type: 'recover', id: 'v-old-other' }, { ...context, legacy: customer });
  assert.equal(same.customerId, 'DV-101');
  assert.equal(same.state.customers.length, 1);
  assert.deepEqual(same.state.customers[0].legacyIds, ['v-old', 'v-old-other']);
  const fields = charge('dv-plan-1_day', 'DV-101', 5, 1, 1);
  const paid = updateOperationsDesk('visitors', same.state, { type: 'charge', fields }, context);
  assert.equal(paid.state.receipts[0].receiptNumber, 'DVR-1001');
  assert.equal(nextVisitorStart(paid.state, 'DV-101', today), '2026-12-04');
  assert.equal(deskPackageStatus(paid.state.packages[0], '2026-12-04'), 'expired');
  assert.throws(() => updateOperationsDesk('visitors', paid.state, { type: 'charge', fields: { ...fields, requestId: 'request-two' } }, context), /already has a valid pass/);
  const renew = updateOperationsDesk('visitors', paid.state, {
    type: 'charge', fields: { ...fields, requestId: 'request-two', startDate: '2026-12-04', knetCardBrand: 'visa' },
  }, { ...context, now: '2026-12-04T10:00:00Z' });
  assert.equal(renew.state.customers.length, 1);
  assert.deepEqual(renew.state.receipts.map((receipt) => [receipt.memberId, receipt.knetCardBrand]), [
    ['DV-101', 'visa'], ['DV-101', 'mastercard'],
  ]);
});

test('visit packages only consume a visit on check-in and retain the checkout time', () => {
  const state = updateOperationsDesk('visitors', createOperationsDesk('visitors'), { type: 'customer', fields: customer }, context).state;
  const paid = updateOperationsDesk('visitors', state, { type: 'charge', fields: charge('dv-plan-visit_5', 'DV-101', 20, 5, 30) }, context).state;
  assert.equal(paid.packages[0].visits.length, 0);
  const id = paid.packages[0].id;
  const entered = updateOperationsDesk('visitors', paid, { type: 'entry', id, requestId: 'checkin' }, context).state;
  assert.throws(() => updateOperationsDesk('visitors', entered, { type: 'entry', id, requestId: 'checkin-two' }, context), /out before/);
  const left = updateOperationsDesk('visitors', entered, { type: 'checkout', id }, { ...context, now: '2026-12-03T12:00:00Z' }).state;
  assert.equal(left.packages[0].visits[0].endedAt, '2026-12-03T12:00:00Z');
  const conversion = { type: 'convert', id: 'DV-101', memberId: 'gym-member-101', memberCode: '1101' } as const;
  const converted = updateOperationsDesk('visitors', left, conversion, context).state;
  assert.deepEqual(converted.customers[0].convertedMember, { id: 'gym-member-101', code: '1101' });
  assert.deepEqual(converted.packages, left.packages);
  assert.deepEqual(converted.receipts, left.receipts);
  assert.deepEqual(updateOperationsDesk('visitors', converted, conversion, context).state, converted);
  assert.throws(() => updateOperationsDesk('visitors', converted, { ...conversion, memberId: 'another-member' }, context), /already linked/);
});

test('non-member PT has a separate price catalog and trainer requirements, and preserves package history', () => {
  let state = updateOperationsDesk('pt', createOperationsDesk('pt'), { type: 'customer', fields: customer }, context).state;
  state = updateOperationsDesk('pt', state, { type: 'trainer', fields: {
    nameEn: 'Coach fixture', nameAr: 'مدرب اختبار', phone: '', active: true, categories: ['gym_adult'],
  } }, context).state;
  assert.equal(state.customers[0].id, 'PT-101');
  const memberPlans = memberPtCatalogue().plans;
  assert.ok(state.plans.every((plan) => plan.scope === 'non_member'));
  assert.ok(memberPlans.every((plan) => plan.scope === 'member'));
  for (const plans of [state.plans, memberPlans]) {
    assert.deepEqual(plans.filter((plan) => plan.category === 'swimming_group').map((plan) => [plan.units, plan.feeKwd]), [[8, 40], [12, 50]]);
  }
  assert.equal(memberPlans.find((plan) => plan.id === 'pt-rate-adult-10-member')?.feeKwd, 80);
  const legacyPlan = { ...memberPlans[0], nameEn: 'Existing member plan', feeKwd: 123 };
  const oldState = { ...state, plans: [...state.plans, legacyPlan] };
  assert.deepEqual(memberPtCatalogue(oldState).plans, [legacyPlan]);
  assert.deepEqual(operationsStateForRole(oldState, 'admin', 'pt').plans, state.plans);
  assert.throws(() => updateOperationsDesk('pt', oldState, { type: 'plan', id: legacyPlan.id, fields: legacyPlan }, context), /plan type/);
  assert.throws(() => updateOperationsDesk('pt', oldState, { type: 'delete', id: legacyPlan.id, entity: 'plan' }, context), /member PT catalog/);
  const editedMemberPlan = updateOperationsDesk('member-pt', memberPtCatalogue(oldState), {
    type: 'plan', id: legacyPlan.id, fields: { ...legacyPlan, feeKwd: 125 },
  }, context).state;
  assert.equal(editedMemberPlan.plans[0].feeKwd, 125);
  assert.equal(oldState.plans.at(-1)?.feeKwd, 123);
  assert.equal(state.plans.find((plan) => plan.id === 'pt-rate-adult-10-non_member')?.feeKwd, 95);
  assert.throws(() => updateOperationsDesk('pt', state, { type: 'charge',
    fields: charge('pt-rate-adult-10-member', 'PT-101', 80, 10, 45, { trainerId: 'PTC-101' }),
  }, context), /active plan/);
  const fields = charge('pt-rate-adult-10-non_member', 'PT-101', 95, 10, 45, { trainerId: 'PTC-101' });
  assert.throws(() => updateOperationsDesk('pt', state, { type: 'charge', fields: { ...fields, knetCardBrand: undefined } }, context), /Mastercard or Visa/);
  const paid = updateOperationsDesk('pt', state, { type: 'charge', fields }, context).state;
  assert.equal(paid.receipts[0].receiptNumber, 'PTR-1001');
  assert.equal(updateOperationsDesk('pt', paid, { type: 'charge', fields }, context).state.receipts.length, 1);
  assert.throws(() => updateOperationsDesk('pt', paid, { type: 'delete', entity: 'trainer', id: 'PTC-101' }, context), /client history/);
  assert.throws(() => updateOperationsDesk('pt', paid, { type: 'delete', entity: 'plan', id: fields.planId }, context), /sales history/);
});
