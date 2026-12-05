import assert from 'node:assert/strict';
import test from 'node:test';
import type { AttendanceRecord, Member, ZktecoDevice } from '../types/ragnos';
import {
  buildZktecoBridgeManifest,
  deriveZktecoPin,
  evaluateZktecoGateAccess,
  findMemberByBiometricOrCode,
} from './zktecoGate';

const baseDevice: ZktecoDevice = {
  id: 'zk-men-gate',
  nameEn: 'Men Main Gate',
  nameAr: 'البوابة الرئيسية للرجال',
  serialNumber: 'CLXE224160088',
  model: 'ZKTeco SpeedFace-V5L [P]',
  ipAddress: '192.168.10.201',
  port: 4370,
  protocol: 'adms_push',
  section: 'men',
  direction: 'both',
  relayDurationSec: 3,
  maxVerifyMs: 1000,
  minConfidencePercent: 85,
  allowReEntrySameDay: true,
  status: 'online',
  lastHeartbeat: '2026-11-17 09:00:00',
  lastSyncAt: '2026-11-17 09:00:00',
  enrolledCount: 12,
};

const activeMenMember: Member = {
  id: 'mem-1',
  memberCode: 'RGN-1001',
  zktecoPin: '1001',
  faceEnrolled: true,
  fullNameEn: 'Fahad Al-Mutairi',
  fullNameAr: 'فهد المطيري',
  phone: '+965 5555 1234',
  address: 'Salmiya',
  nationality: 'Kuwaiti',
  gender: 'men',
  emergencyContact: '+965 5555 9999',
  planId: 'plan-1',
  startDate: '2026-11-01',
  endDate: '2026-12-30',
  status: 'active',
  freezeDaysUsed: 0,
  createdAt: '2026-11-01',
};

const expiredMenMember: Member = {
  ...activeMenMember,
  id: 'mem-2',
  memberCode: 'RGN-1003',
  zktecoPin: '1003',
  endDate: '2026-11-10',
  status: 'expired',
};

const frozenMenMember: Member = {
  ...activeMenMember,
  id: 'mem-3',
  memberCode: 'RGN-1005',
  zktecoPin: '1005',
  status: 'frozen',
};

test('deriveZktecoPin and findMemberByBiometricOrCode resolve PIN or numeric/legacy member code', () => {
  assert.equal(deriveZktecoPin('1001'), '1001');
  assert.equal(deriveZktecoPin('RGN-1001'), '1001');
  assert.equal(findMemberByBiometricOrCode([activeMenMember], '1001')?.id, 'mem-1');
  assert.equal(findMemberByBiometricOrCode([{ ...activeMenMember, memberCode: '1001' }], '1001')?.id, 'mem-1');
  assert.equal(findMemberByBiometricOrCode([activeMenMember], 'rgn-1001')?.id, 'mem-1');
  assert.equal(findMemberByBiometricOrCode([activeMenMember], '9999'), undefined);
});

test('evaluateZktecoGateAccess opens gate within 1s and logs check-in for active member', () => {
  const res = evaluateZktecoGateAccess({
    member: activeMenMember,
    device: baseDevice,
    todayDate: '2026-11-17',
    attendanceRecords: [],
    confidencePercent: 97.5,
    responseTimeMs: 220,
  });

  assert.equal(res.action, 'CHECK_IN');
  assert.equal(res.decision, 'OPENED');
  assert.equal(res.reasonCode, 'ACTIVE_VERIFIED');
  assert.equal(res.relayCommand, 'CMD:DOOR_OPEN_RELAY_1');
  assert.equal(res.shouldLogAttendance, true);
  assert.equal(res.withinOneSecond, true);
});

test('evaluateZktecoGateAccess logs check-out and opens gate when active member is already checked in', () => {
  const existingLog: AttendanceRecord = {
    id: 'att-1',
    memberId: activeMenMember.id,
    memberCode: activeMenMember.memberCode,
    memberNameEn: activeMenMember.fullNameEn,
    memberNameAr: activeMenMember.fullNameAr,
    gender: 'men',
    date: '2026-11-17',
    checkInTime: '08:00',
    verifiedBy: 'ZKTeco',
    status: 'checked_in',
  };

  const checkOutRes = evaluateZktecoGateAccess({
    member: activeMenMember,
    device: baseDevice,
    todayDate: '2026-11-17',
    attendanceRecords: [existingLog],
    confidencePercent: 96,
    responseTimeMs: 175,
  });
  assert.equal(checkOutRes.action, 'CHECK_OUT');
  assert.equal(checkOutRes.decision, 'OPENED');
  assert.equal(checkOutRes.reasonCode, 'CHECKOUT_VERIFIED');
  assert.equal(checkOutRes.shouldCheckOutAttendanceId, 'att-1');
  assert.equal(checkOutRes.shouldLogAttendance, false);
});

test('evaluateZktecoGateAccess keeps gate locked when membership is expired or frozen', () => {
  const expiredRes = evaluateZktecoGateAccess({
    member: expiredMenMember,
    device: baseDevice,
    todayDate: '2026-11-17',
    attendanceRecords: [],
    confidencePercent: 98.1,
    responseTimeMs: 185,
  });

  assert.equal(expiredRes.action, 'DENIED');
  assert.equal(expiredRes.decision, 'DENIED');
  assert.equal(expiredRes.reasonCode, 'EXPIRED');
  assert.equal(expiredRes.relayCommand, 'CMD:KEEP_LOCKED');
  assert.equal(expiredRes.shouldLogAttendance, false);

  const frozenRes = evaluateZktecoGateAccess({
    member: frozenMenMember,
    device: baseDevice,
    todayDate: '2026-11-17',
    attendanceRecords: [],
    confidencePercent: 95.0,
    responseTimeMs: 190,
  });

  assert.equal(frozenRes.decision, 'DENIED');
  assert.equal(frozenRes.reasonCode, 'FROZEN');
  assert.equal(frozenRes.relayCommand, 'CMD:KEEP_LOCKED');
});

test('gate access begins on the paid plan start date and requires an assigned plan', () => {
  const futureMember = { ...activeMenMember, startDate: '2026-11-18' };
  const context = { device: baseDevice, attendanceRecords: [], confidencePercent: 97, responseTimeMs: 180 };
  const before = evaluateZktecoGateAccess({ ...context, member: futureMember, todayDate: '2026-11-17' });
  assert.equal(before.reasonCode, 'NOT_STARTED');
  assert.equal(before.shouldLogAttendance, false);
  const onStart = evaluateZktecoGateAccess({ ...context, member: futureMember, todayDate: '2026-11-18' });
  assert.equal(onStart.decision, 'OPENED');
  const admission = evaluateZktecoGateAccess({ ...context, member: { ...futureMember, planId: '' }, todayDate: '2026-11-18' });
  assert.equal(admission.decision, 'DENIED');
});

test('evaluateZktecoGateAccess enforces gender gate restriction and confidence threshold', () => {
  const womenMember: Member = { ...activeMenMember, id: 'mem-w', gender: 'women' };
  const genderMismatch = evaluateZktecoGateAccess({
    member: womenMember,
    device: baseDevice,
    todayDate: '2026-11-17',
    attendanceRecords: [],
    confidencePercent: 96,
    responseTimeMs: 210,
  });
  assert.equal(genderMismatch.decision, 'DENIED');
  assert.equal(genderMismatch.reasonCode, 'GENDER_MISMATCH');

  const lowConfidence = evaluateZktecoGateAccess({
    member: activeMenMember,
    device: baseDevice,
    todayDate: '2026-11-17',
    attendanceRecords: [],
    confidencePercent: 72,
    responseTimeMs: 240,
  });
  assert.equal(lowConfidence.decision, 'DENIED');
  assert.equal(lowConfidence.reasonCode, 'LOW_CONFIDENCE');
});

test('evaluateZktecoGateAccess handles entry-only re-entry, exit-only without checkin, and offline status', () => {
  const existingLog: AttendanceRecord = {
    id: 'att-1',
    memberId: activeMenMember.id,
    memberCode: activeMenMember.memberCode,
    memberNameEn: activeMenMember.fullNameEn,
    memberNameAr: activeMenMember.fullNameAr,
    gender: 'men',
    date: '2026-11-17',
    checkInTime: '08:00',
    verifiedBy: 'ZKTeco',
    status: 'checked_in',
  };

  const entryReEntry = evaluateZktecoGateAccess({
    member: activeMenMember,
    device: baseDevice,
    todayDate: '2026-11-17',
    attendanceRecords: [existingLog],
    confidencePercent: 96,
    responseTimeMs: 175,
    scanDirection: 'entry',
  });
  assert.equal(entryReEntry.action, 'RE_ENTRY');
  assert.equal(entryReEntry.decision, 'OPENED');

  const exitNoCheckIn = evaluateZktecoGateAccess({
    member: activeMenMember,
    device: baseDevice,
    todayDate: '2026-11-17',
    attendanceRecords: [],
    confidencePercent: 96,
    responseTimeMs: 175,
    scanDirection: 'exit',
  });
  assert.equal(exitNoCheckIn.decision, 'DENIED');
  assert.equal(exitNoCheckIn.reasonCode, 'NO_ACTIVE_CHECKIN');

  const offlineRes = evaluateZktecoGateAccess({
    member: activeMenMember,
    device: { ...baseDevice, status: 'offline' },
    todayDate: '2026-11-17',
    attendanceRecords: [],
    confidencePercent: 99,
    responseTimeMs: 150,
  });
  assert.equal(offlineRes.decision, 'DENIED');
  assert.equal(offlineRes.reasonCode, 'DEVICE_OFFLINE');

  const manifest = JSON.parse(buildZktecoBridgeManifest(baseDevice, 'Stretch Fitness Center'));
  assert.equal(manifest.device.serialNumber, 'CLXE224160088');
  assert.equal(manifest.gateRules.handlesCheckInAndCheckOut, true);
});
