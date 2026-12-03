import assert from 'node:assert/strict';
import test from 'node:test';
import { academyAgeGroup, isAcademyAgeEligible, isAdultPtEligible } from './trainingEligibility';

const swimming = { discipline: 'Swimming Pool', ageGroup: 'All Ages' };
const date = '2026-12-03';

test('the 18th birthday moves eligibility from Academy to adult PT', () => {
  assert.equal(academyAgeGroup(swimming), 'Under 18');
  assert.equal(isAcademyAgeEligible(swimming, '2008-12-04', date), true);
  assert.equal(isAdultPtEligible('2008-12-04', date), false);
  assert.equal(isAcademyAgeEligible(swimming, '2008-12-03', date), false);
  assert.equal(isAdultPtEligible('2008-12-03', date), true);
});

test('Fit Kids stays ages 5–15 and junior gym training excludes age 16', () => {
  const kids = { discipline: 'Kids Fitness', ageGroup: 'Under 18' };
  const junior = { discipline: 'Junior Gym Training', ageGroup: 'Under 18' };
  assert.equal(isAcademyAgeEligible(kids, '2021-12-04', date), false);
  assert.equal(isAcademyAgeEligible(kids, '2021-12-03', date), true);
  assert.equal(isAcademyAgeEligible(kids, '2010-12-04', date), true);
  assert.equal(isAcademyAgeEligible(kids, '2010-12-03', date), false);
  assert.equal(isAcademyAgeEligible(junior, '2010-12-04', date), true);
  assert.equal(isAcademyAgeEligible(junior, '2010-12-03', date), false);
});

test('missing, future and invalid calendar dates are ineligible', () => {
  for (const dob of [undefined, '2027-01-01', '2011-02-29', '2010-04-31']) {
    assert.equal(isAcademyAgeEligible(swimming, dob, date), false);
    assert.equal(isAdultPtEligible(dob, date), false);
  }
});
