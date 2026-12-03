import type { AcademyProgram, Member, PersonalTrainingAssignment } from '../types/ragnos';
import { calculateAgeFromDob, getKuwaitTodayIso } from './gymCalculations';

export const ACADEMY_AGE_GROUPS = ['Under 18', '5–15 yrs', 'Under 16'] as const;

export function academyAgeGroup(program: Pick<AcademyProgram, 'ageGroup' | 'discipline'>) {
  if (program.discipline.trim().toLowerCase() === 'kids fitness' || program.ageGroup === '5–15 yrs') {
    return '5–15 yrs';
  }
  if (program.discipline.trim().toLowerCase() === 'junior gym training' || program.ageGroup === 'Under 16') {
    return 'Under 16';
  }
  return 'Under 18';
}

export function isAcademyAgeEligible(
  program: Pick<AcademyProgram, 'ageGroup' | 'discipline'>,
  dob: string | undefined,
  date = getKuwaitTodayIso()
): boolean {
  const age = calculateAgeFromDob(dob, date);
  if (age === null || age >= 18) return false;
  const group = academyAgeGroup(program);
  if (group === '5–15 yrs') return age >= 5 && age <= 15;
  if (group === 'Under 16') return age < 16;
  return true;
}

export function canEnrollInAcademy(
  program: Pick<AcademyProgram, 'ageGroup' | 'discipline' | 'genderEligibility'>,
  member: Pick<Member, 'dob' | 'gender'>
): boolean {
  return isAcademyAgeEligible(program, member.dob) &&
    (program.genderEligibility === 'both' || program.genderEligibility === member.gender);
}

export function isAdultPtEligible(dob: string | undefined, date = getKuwaitTodayIso()): boolean {
  const age = calculateAgeFromDob(dob, date);
  return age !== null && age >= 18;
}

type PtBooking = Pick<PersonalTrainingAssignment, 'clientType' | 'memberId' | 'walkInDob' | 'category' | 'startDate'>;

export function samePtClientAndStart(previous: PtBooking, next: PtBooking): boolean {
  const previousWalkIn = previous.clientType === 'non_member';
  const nextWalkIn = next.clientType === 'non_member';
  return previousWalkIn === nextWalkIn && previous.startDate === next.startDate &&
    (previous.category ?? 'gym_adult') === (next.category ?? 'gym_adult') &&
    (nextWalkIn ? previous.walkInDob === next.walkInDob : previous.memberId === next.memberId);
}
