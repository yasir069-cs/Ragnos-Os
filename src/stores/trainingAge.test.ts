import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { useRagnosStore } from './useRagnosStore';

const original = useRagnosStore.getState();
afterEach(() => useRagnosStore.setState(original, true));

test('Academy blocks adult enrollment and collection, while allowing an eligible junior', () => {
  const program = original.academyPrograms[0];
  const adult = { ...original.members[0], id: 'training-adult', dob: '1995-01-01' };
  const junior = { ...adult, id: 'training-junior', dob: '2014-01-01' };
  useRagnosStore.setState({ members: [adult, junior], academyPrograms: [program] });

  original.toggleMemberAcademyEnrollment(program.id, adult.id);
  assert.deepEqual(useRagnosStore.getState().academyPrograms[0].enrolledMemberIds, []);
  assert.equal(original.issueAcademyReceipt(program.id, adult.id), null);
  assert.equal(useRagnosStore.getState().receipts.length, original.receipts.length);
  assert.ok(original.issueAcademyReceipt(program.id, junior.id));
  assert.deepEqual(useRagnosStore.getState().academyPrograms[0].enrolledMemberIds, [junior.id]);
});

test('PT requires age 18 for walk-ins and rejects moving the youth tier back into PT', () => {
  const draft = {
    memberId: '', clientType: 'non_member' as const, walkInNameEn: 'Test walk-in',
    category: 'gym_adult' as const, trainerId: 'training-coach',
    packageNameEn: 'Adult package', packageNameAr: 'باقة للبالغين',
    totalSessions: 1, priceKwd: 10, startDate: '2026-12-03', goalEn: '', goalAr: '',
  };
  assert.equal(original.assignPtPackage(draft), null);
  assert.equal(original.assignPtPackage({ ...draft, walkInDob: '2008-12-04' }), null);
  assert.equal(original.assignPtPackage({ ...draft, walkInDob: '1995-12-03', category: 'gym_youth' }), null);
  assert.ok(original.assignPtPackage({ ...draft, walkInDob: '2008-12-03' }));
});
