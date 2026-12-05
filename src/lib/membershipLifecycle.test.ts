import assert from 'node:assert/strict';
import test from 'node:test';
import { changeMembershipFreeze, isPaidMembershipReceipt, membershipDaysRemaining, membershipReceiptPeriod, membershipReceiptPurpose, prepareMembershipTransfer } from './membershipLifecycle';

const source = {
  id: 'source', fullNameEn: 'Source Member', fullNameAr: 'العضو الأول',
  planId: 'plan-id', startDate: '2026-11-01', endDate: '2026-12-31', status: 'active' as const, freezeDaysUsed: 0,
};
const recipient = {
  ...source, id: 'recipient', fullNameEn: 'Recipient Member', fullNameAr: 'المستلم',
  planId: '', status: 'expired' as const,
};
const today = '2026-12-02';
const transferParams = {
  source, recipient, today, plan: { nameEn: 'Monthly', nameAr: 'شهري' },
  id: 'transfer-one', timestamp: '2026-12-02T10:00:00Z', staffName: 'Test Staff', role: 'admin' as const,
};

test('a freeze keeps days fixed, even after the old expiry, and resumes with the same balance', () => {
  assert.equal(membershipDaysRemaining(source, today), 30);
  const frozen = changeMembershipFreeze(source, 'freeze', today, 15);
  assert.ok(frozen.ok);
  assert.equal(frozen.coverage.endDate, '2026-12-31');
  assert.equal(frozen.coverage.freezeDaysUsed, 0);
  assert.equal(membershipDaysRemaining(frozen.coverage, '2027-01-11'), 30);
  const resumed = changeMembershipFreeze(frozen.coverage, 'unfreeze', '2027-01-11', 15);
  assert.ok(resumed.ok);
  assert.equal(resumed.coverage.endDate, '2027-02-09');
  assert.equal(resumed.coverage.freezeDaysUsed, 40);
  assert.equal(membershipDaysRemaining(resumed.coverage, '2027-01-11'), 30);
  assert.equal(membershipDaysRemaining(resumed.coverage, '2027-01-12'), 29);
});

test('admission-only and future memberships cannot be frozen today', () => {
  assert.equal(changeMembershipFreeze(recipient, 'freeze', today, 10).ok, false);
  assert.equal(changeMembershipFreeze({ ...source, startDate: '2026-12-03' }, 'freeze', today, 10).ok, false);
});

test('transfer moves coverage once and records both original account names', () => {
  const result = prepareMembershipTransfer(transferParams);
  assert.ok(result.ok);
  const [from, to] = result.changes;
  assert.equal(from.coverage.planId, '');
  assert.equal(membershipDaysRemaining(from.coverage, today), 0);
  assert.equal(membershipDaysRemaining(to.coverage, today), 30);
  assert.equal(to.history.transfer?.recipientNameEn, recipient.fullNameEn);
  assert.equal(from.history.transfer?.sourceNameEn, source.fullNameEn);
  assert.equal(prepareMembershipTransfer({ ...transferParams, recipient: { ...recipient, ...to.coverage } }).ok, false);
});

test('correcting the latest wrong recipient preserves the expiry and retains previous coverage', () => {
  const first = prepareMembershipTransfer(transferParams);
  assert.ok(first.ok);
  const [from, to] = first.changes;
  const nextRecipient = { ...recipient, id: 'next-recipient', fullNameEn: 'Corrected Member' };
  const correctionInput = {
    ...transferParams, source: { ...source, ...from.coverage }, previousRecipient: { ...recipient, ...to.coverage },
    recipient: nextRecipient, correction: from.history.transfer,
    id: 'transfer-two', timestamp: '2026-12-03T10:00:00Z', today: '2026-12-03',
  };
  const corrected = prepareMembershipTransfer(correctionInput);
  assert.ok(corrected.ok);
  assert.equal(corrected.changes[1].coverage.endDate, source.endDate);
  assert.equal(membershipDaysRemaining(corrected.changes[1].coverage, '2026-12-03'), 29);
  assert.equal(corrected.changes[2].coverage.planId, '');
  assert.equal(corrected.changes[2].history.transfer?.direction, 'reversed');
  assert.equal(prepareMembershipTransfer({
    ...correctionInput, previousRecipient: { ...correctionInput.previousRecipient, endDate: '2027-01-31' },
  }).ok, false);
});


test('receipt purpose reflects the selected plan and a renewed period follows existing coverage', () => {
  const plan = {
    id: source.planId, nameEn: 'Test plan', nameAr: 'خطة اختبار', durationDays: 30,
    priceKwd: 40, freezeDaysAllowed: 5, genderEligibility: 'both' as const, featuresEn: [], featuresAr: [], isActive: true,
  };
  assert.equal(membershipReceiptPurpose(recipient, plan.id), 'membership');
  assert.equal(membershipReceiptPurpose(source, plan.id), 'renewal');
  assert.equal(membershipReceiptPurpose(source, 'another-plan'), 'upgrade');
  assert.equal(membershipReceiptPeriod(recipient, plan, today).startDate, today);
  const renewal = membershipReceiptPeriod(source, plan, today);
  assert.equal(renewal.startDate, '2027-01-01');
  assert.equal(renewal.profileStart, source.startDate);
});

test('billing defaults to renewal for returning members, including expired coverage and transfers', () => {
  assert.equal(membershipReceiptPurpose(recipient), 'membership');
  const expired = { ...source, status: 'expired' as const };
  assert.equal(membershipReceiptPurpose(expired), 'renewal');
  assert.equal(membershipReceiptPurpose({ planId: '', planHistory: [{ action: 'initial_purchase' }] }), 'renewal');
  const transfer = prepareMembershipTransfer(transferParams);
  assert.ok(transfer.ok);
  const [sent, received] = transfer.changes;
  assert.equal(membershipReceiptPurpose({ ...sent.coverage, planHistory: [sent.history] }), 'renewal');
  assert.equal(membershipReceiptPurpose({ ...recipient, planHistory: [received.history] }), 'membership');
  assert.equal(membershipReceiptPurpose(source, 'replacement-plan', { canRenewCurrentPlan: false }), 'renewal');
});

test('legacy paid membership receipts count as a prior purchase, while cancelled and PT receipts do not', () => {
  const legacy = {
    status: 'PAID' as const,
    items: [{ id: 'item', category: 'membership' as const, descriptionEn: 'Membership', descriptionAr: 'عضوية', quantity: 1, unitPriceKwd: 40 }],
  };
  assert.equal(membershipReceiptPurpose(recipient, undefined, { hasPaidReceipt: isPaidMembershipReceipt(legacy) }), 'renewal');
  assert.equal(isPaidMembershipReceipt({ ...legacy, status: 'CANCELLED' }), false);
  assert.equal(isPaidMembershipReceipt({ ...legacy, purpose: 'pt_package' }), false);
  assert.equal(isPaidMembershipReceipt({ ...legacy, visitorId: 'visitor' }), false);
});
