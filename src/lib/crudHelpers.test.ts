import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cascadeDeleteMemberState,
  recomputePtAfterLogDelete,
  releaseMemberLockers,
  revertInventoryAdjustmentState,
} from './crudHelpers';
import type {
  AcademyProgram,
  AttendanceRecord,
  InventoryAdjustment,
  InventoryItem,
  LockerUnit,
  Member,
  PersonalTrainingAssignment,
  PtSessionLog,
} from '../types/ragnos';

test('releaseMemberLockers frees occupied lockers belonging to the member only', () => {
  const lockers: LockerUnit[] = [
    {
      id: 'l1',
      lockerNumber: 'M-101',
      gender: 'men',
      status: 'occupied',
      assignedMemberId: 'm1',
      startDate: '2026-11-01',
      endDate: '2026-12-01',
      monthlyFeeKwd: 5,
      depositKwd: 10,
    },
    {
      id: 'l2',
      lockerNumber: 'M-102',
      gender: 'men',
      status: 'occupied',
      assignedMemberId: 'm2',
      startDate: '2026-11-01',
      endDate: '2026-12-01',
      monthlyFeeKwd: 5,
      depositKwd: 10,
    },
  ];

  const next = releaseMemberLockers(lockers, 'm1');
  assert.equal(next[0].status, 'available');
  assert.equal(next[0].assignedMemberId, undefined);
  assert.equal(next[1].status, 'occupied');
  assert.equal(next[1].assignedMemberId, 'm2');
});

test('cascadeDeleteMemberState releases lockers, cleans academy rosters, attendance, and member PT while keeping walk-in PT', () => {
  const members: Member[] = [
    {
      id: 'm1',
      memberCode: 'RGN-1001',
      fullNameEn: 'Fahad',
      fullNameAr: 'فهد',
      phone: '+965 99112233',
      address: 'Fahaheel',
      nationality: 'Kuwaiti',
      gender: 'men',
      emergencyContact: '+965 99001122',
      planId: 'p1',
      startDate: '2026-11-01',
      endDate: '2026-12-01',
      status: 'active',
      freezeDaysUsed: 0,
      createdAt: '2026-11-01',
    },
  ];
  const lockers: LockerUnit[] = [
    {
      id: 'l1',
      lockerNumber: 'M-101',
      gender: 'men',
      status: 'occupied',
      assignedMemberId: 'm1',
      startDate: '2026-11-01',
      endDate: '2026-12-01',
      monthlyFeeKwd: 5,
      depositKwd: 10,
    },
  ];
  const academyPrograms: AcademyProgram[] = [
    {
      id: 'ac1',
      nameEn: 'Swim',
      nameAr: 'سباحة',
      discipline: 'Swimming',
      coachId: 's1',
      genderEligibility: 'both',
      ageGroup: 'All',
      scheduleEn: 'Daily',
      scheduleAr: 'يومي',
      feeKwd: 40,
      capacity: 10,
      enrolledMemberIds: ['m1', 'm2'],
      isActive: true,
    },
  ];
  const personalTraining: PersonalTrainingAssignment[] = [
    {
      id: 'pt1',
      memberId: 'm1',
      clientType: 'member',
      trainerId: 's1',
      packageNameEn: 'Member PT',
      packageNameAr: 'تدريب',
      totalSessions: 10,
      completedSessions: 2,
      priceKwd: 80,
      startDate: '2026-11-01',
      goalEn: 'Strength',
      goalAr: 'قوة',
      status: 'active',
    },
    {
      id: 'pt2',
      memberId: 'walkin',
      clientType: 'non_member',
      walkInNameEn: 'Walk-in Guest',
      trainerId: 's1',
      packageNameEn: 'Guest PT',
      packageNameAr: 'تدريب زائر',
      totalSessions: 1,
      completedSessions: 0,
      priceKwd: 10,
      startDate: '2026-11-01',
      goalEn: 'Trial',
      goalAr: 'تجربة',
      status: 'active',
    },
  ];
  const ptLogs: PtSessionLog[] = [
    {
      id: 'log1',
      assignmentId: 'pt1',
      memberId: 'm1',
      trainerId: 's1',
      date: '2026-11-10',
      time: '10:00',
      notes: 'Done',
    },
  ];
  const attendance: AttendanceRecord[] = [
    {
      id: 'att1',
      memberId: 'm1',
      memberCode: 'RGN-1001',
      memberNameEn: 'Fahad',
      memberNameAr: 'فهد',
      gender: 'men',
      date: '2026-11-18',
      checkInTime: '08:00',
      verifiedBy: 'Reception',
    },
  ];

  const result = cascadeDeleteMemberState({
    memberId: 'm1',
    members,
    lockers,
    academyPrograms,
    personalTraining,
    ptLogs,
    attendance,
  });

  assert.equal(result.members.length, 0);
  assert.equal(result.lockers[0].status, 'available');
  assert.equal(result.lockers[0].assignedMemberId, undefined);
  assert.deepEqual(result.academyPrograms[0].enrolledMemberIds, ['m2']);
  assert.equal(result.personalTraining.length, 1);
  assert.equal(result.personalTraining[0].id, 'pt2');
  assert.equal(result.ptLogs.length, 0);
  assert.equal(result.attendance.length, 0);
});

test('recomputePtAfterLogDelete decrements completedSessions and reverts completed status to active', () => {
  const personalTraining: PersonalTrainingAssignment[] = [
    {
      id: 'pt1',
      memberId: 'm1',
      trainerId: 's1',
      packageNameEn: '10 Sessions',
      packageNameAr: '١٠ جلسات',
      totalSessions: 10,
      completedSessions: 10,
      priceKwd: 80,
      startDate: '2026-11-01',
      goalEn: 'Fitness',
      goalAr: 'لياقة',
      status: 'completed',
    },
  ];
  const ptLogs: PtSessionLog[] = [
    {
      id: 'log-last',
      assignmentId: 'pt1',
      memberId: 'm1',
      trainerId: 's1',
      date: '2026-11-18',
      time: '11:00',
      notes: 'Final session',
    },
  ];

  const next = recomputePtAfterLogDelete(personalTraining, ptLogs, 'log-last');
  assert.equal(next.ptLogs.length, 0);
  assert.equal(next.personalTraining[0].completedSessions, 9);
  assert.equal(next.personalTraining[0].status, 'active');
});

test('revertInventoryAdjustmentState restores stock once on cancel and removes row on delete', () => {
  const inventory: InventoryItem[] = [
    {
      id: 'inv1',
      sku: 'SKU-1',
      nameEn: 'Whey',
      nameAr: 'واي',
      category: 'Protein',
      purchasePriceKwd: 12,
      sellingPriceKwd: 18,
      stock: 15,
      lowStockThreshold: 5,
      batchNumber: 'B1',
      expiryDate: '2027-12-31',
    },
  ];
  const adjustments: InventoryAdjustment[] = [
    {
      id: 'adj1',
      itemId: 'inv1',
      itemNameEn: 'Whey',
      itemNameAr: 'واي',
      delta: 5,
      reason: 'Restock',
      adjustedBy: 'Admin',
      createdAt: '2026-11-18',
    },
  ];

  const afterCancel = revertInventoryAdjustmentState(inventory, adjustments, 'adj1', 'cancel');
  assert.equal(afterCancel.inventory[0].stock, 10);
  assert.equal(afterCancel.inventoryAdjustments[0].cancelled, true);

  // Deleting an already-cancelled adjustment must NOT revert stock a second time
  const afterDelete = revertInventoryAdjustmentState(
    afterCancel.inventory,
    afterCancel.inventoryAdjustments,
    'adj1',
    'delete'
  );
  assert.equal(afterDelete.inventory[0].stock, 10);
  assert.equal(afterDelete.inventoryAdjustments.length, 0);
});
