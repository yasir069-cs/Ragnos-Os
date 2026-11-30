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

export function releaseMemberLockers(lockers: LockerUnit[], memberId: string): LockerUnit[] {
  return lockers.map((l) =>
    l.assignedMemberId === memberId
      ? {
          ...l,
          status: 'available',
          assignedMemberId: undefined,
          startDate: undefined,
          endDate: undefined,
        }
      : l
  );
}

export function cascadeDeleteMemberState(params: {
  memberId: string;
  members: Member[];
  lockers: LockerUnit[];
  academyPrograms: AcademyProgram[];
  personalTraining: PersonalTrainingAssignment[];
  ptLogs: PtSessionLog[];
  attendance: AttendanceRecord[];
}) {
  const { memberId } = params;
  return {
    members: params.members.filter((m) => m.id !== memberId),
    lockers: releaseMemberLockers(params.lockers, memberId),
    academyPrograms: params.academyPrograms.map((prog) => ({
      ...prog,
      enrolledMemberIds: prog.enrolledMemberIds.filter((id) => id !== memberId),
    })),
    personalTraining: params.personalTraining.filter(
      (pt) => !(pt.clientType !== 'non_member' && pt.memberId === memberId)
    ),
    ptLogs: params.ptLogs.filter((l) => l.memberId !== memberId),
    attendance: params.attendance.filter((a) => a.memberId !== memberId),
  };
}

export function recomputePtAfterLogDelete(
  personalTraining: PersonalTrainingAssignment[],
  ptLogs: PtSessionLog[],
  logId: string
) {
  const targetLog = ptLogs.find((l) => l.id === logId);
  const nextLogs = ptLogs.filter((l) => l.id !== logId);
  if (!targetLog) {
    return { personalTraining, ptLogs: nextLogs };
  }
  const nextPt = personalTraining.map((pt) => {
    if (pt.id !== targetLog.assignmentId) return pt;
    const nextCompleted = Math.max(0, pt.completedSessions - 1);
    const nextStatus: PersonalTrainingAssignment['status'] =
      pt.status === 'cancelled'
        ? 'cancelled'
        : nextCompleted >= pt.totalSessions
          ? 'completed'
          : 'active';
    return {
      ...pt,
      completedSessions: nextCompleted,
      status: nextStatus,
    };
  });
  return { personalTraining: nextPt, ptLogs: nextLogs };
}

export function revertInventoryAdjustmentState(
  inventory: InventoryItem[],
  adjustments: InventoryAdjustment[],
  adjustmentId: string,
  mode: 'cancel' | 'delete'
) {
  const target = adjustments.find((a) => a.id === adjustmentId);
  if (!target) {
    return { inventory, inventoryAdjustments: adjustments };
  }
  const shouldRevertStock = !target.cancelled;
  const nextInventory = shouldRevertStock
    ? inventory.map((item) =>
        item.id === target.itemId
          ? { ...item, stock: Math.max(0, item.stock - target.delta) }
          : item
      )
    : inventory;

  const nextAdjustments =
    mode === 'delete'
      ? adjustments.filter((a) => a.id !== adjustmentId)
      : adjustments.map((a) => (a.id === adjustmentId ? { ...a, cancelled: true } : a));

  return { inventory: nextInventory, inventoryAdjustments: nextAdjustments };
}
