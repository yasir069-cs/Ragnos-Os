import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { initialMembers } from '../data/mockData';
import { useRagnosStore } from './useRagnosStore';

const original = useRagnosStore.getState();
afterEach(() => useRagnosStore.setState(original, true));

test('a second demo locker booking for an existing holder creates neither a booking nor a receipt', async () => {
  const occupied = original.lockers.find((locker) => locker.status === 'occupied' && locker.assignedMemberId);
  const available = original.lockers.find((locker) => locker.status === 'available');
  const plan = original.lockerPlans.find((entry) => entry.isActive);
  assert.ok(occupied?.assignedMemberId && available && plan);
  const result = await original.assignLockerWithPlanReceipt({
    memberId: occupied.assignedMemberId,
    lockerId: available.id,
    lockerPlanId: plan.id,
    startDate: '2026-12-02',
    endDate: '2027-01-01',
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /already has locker/);
  assert.equal(useRagnosStore.getState().receipts.length, original.receipts.length);
  assert.equal(useRagnosStore.getState().lockerAssignments.length, original.lockerAssignments.length);
});

test('duplicate member rows in a single import keep one member record', async () => {
  useRagnosStore.setState({ members: [] });
  const member = { ...initialMembers[0], id: 'import-fixture' };
  const duplicate = { ...member, id: 'same-member-another-id', memberCode: '9001' };
  const outcome = await original.importMembers([member, duplicate], 'skip_duplicates');
  assert.deepEqual(outcome, { added: 1, updated: 0, skipped: 1 });
  assert.equal(useRagnosStore.getState().members.length, 1);
});

test('member import keeps distinct Civil IDs even when members share a phone', async () => {
  useRagnosStore.setState({ members: [] });
  const first = { ...initialMembers[0], id: 'family-fixture-first', civilId: '200000000001' };
  const second = { ...first, id: 'family-fixture-second', civilId: '200000000002', memberCode: '9002' };
  const outcome = await original.importMembers([first, second], 'skip_duplicates');
  assert.deepEqual(outcome, { added: 2, updated: 0, skipped: 0 });
  assert.equal(useRagnosStore.getState().members.length, 2);
});

test('the same SKU is rejected regardless of casing and surrounding whitespace', async () => {
  const item = original.inventory[0];
  assert.ok(item);
  const result = await original.addInventoryItem({ ...item, sku: ` ${item.sku.toLowerCase()} ` });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'This SKU already exists.');
  assert.equal(useRagnosStore.getState().inventory.length, original.inventory.length);
});
