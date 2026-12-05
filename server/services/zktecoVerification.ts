import type oracledb from 'oracledb';
import { randomUUID } from 'node:crypto';
import { getKuwaitDateTime } from '../../src/lib/gymCalculations.ts';
import { withConnection } from '../db/oracle.ts';
import { broadcastGateEvent } from '../events/gateStream.ts';

export interface VerifyGateInput {
  deviceSerial?: string;
  deviceId?: string;
  zktecoPin?: string;
  memberCode?: string;
  confidencePercent?: number;
  direction?: 'auto' | 'entry' | 'exit';
  snapshotUrl?: string;
  verifiedByDevice?: boolean;
}

export interface VerifyGateResult {
  eventId: string;
  decision: 'OPENED' | 'DENIED';
  eventType: 'CHECK_IN' | 'CHECK_OUT' | 'RE_ENTRY' | 'DENIED';
  reasonCode: string;
  relayCommand: 'CMD:DOOR_OPEN_RELAY_1' | 'CMD:KEEP_LOCKED';
  relayDurationSec: number;
  responseTimeMs: number;
  messageEn: string;
  messageAr: string;
  member?: {
    id: string;
    memberCode: string;
    fullNameEn: string;
    fullNameAr: string;
    gender: string;
    status: string;
    endDate: string;
  };
  attendanceRecordId?: string;
}

function makeId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

export async function verifyAndProcessGateScan(
  input: VerifyGateInput
): Promise<VerifyGateResult> {
  const startedAt = performance.now();
  const { date: dateIso, timeHm: hhmm, timeHms } = getKuwaitDateTime();
  const timestamp = `${dateIso} ${timeHms}`;
  const confidence = input.confidencePercent ?? (input.verifiedByDevice ? 98.5 : 0);

  return withConnection(async (conn: oracledb.Connection) => {
    const devRes = await conn.execute<Record<string, unknown>>(
      `SELECT id, name_en, name_ar, serial_number, section, direction,
              relay_duration_sec, max_verify_ms, min_confidence_percent,
              allow_reentry_same_day, status
         FROM zkteco_devices
        WHERE (:serial IS NOT NULL OR :devId IS NOT NULL)
          AND (:serial IS NULL OR serial_number = :serial)
          AND (:devId IS NULL OR id = :devId)
        FETCH FIRST 1 ROWS ONLY`,
      {
        serial: input.deviceSerial || null,
        devId: input.deviceId || null,
      }
    );

    const device = devRes.rows?.[0];
    if (!device) {
      return {
        eventId: makeId('zk-denied'),
        decision: 'DENIED',
        eventType: 'DENIED',
        reasonCode: 'UNKNOWN_DEVICE',
        relayCommand: 'CMD:KEEP_LOCKED',
        relayDurationSec: 0,
        responseTimeMs: Math.max(1, Math.round(performance.now() - startedAt)),
        messageEn: 'Gate terminal is not registered.',
        messageAr: 'جهاز البوابة غير مسجل.',
      };
    }
    const deviceId = String(device.ID);
    const deviceNameEn = String(device.NAME_EN);
    const deviceNameAr = String(device.NAME_AR);
    const serialNumber = String(device.SERIAL_NUMBER);
    const deviceSection = String(device.SECTION || 'both');
    const relayDurationSec = Number(device.RELAY_DURATION_SEC ?? 3);
    const minConfidence = Number(device.MIN_CONFIDENCE_PERCENT ?? 85);
    const allowReEntry = Number(device.ALLOW_REENTRY_SAME_DAY ?? 1) === 1;
    const deviceStatus = String(device.STATUS);

    if (deviceStatus !== 'online') {
      const elapsed = Math.max(1, Math.round(performance.now() - startedAt));
      return await logAndBroadcast(conn, {
        deviceId,
        deviceNameEn,
        deviceNameAr,
        serialNumber,
        timestamp,
        eventType: 'DENIED',
        zktecoPin: input.zktecoPin,
        memberCode: input.memberCode,
        memberNameEn: 'Unknown',
        memberNameAr: 'غير معروف',
        confidencePercent: confidence,
        responseTimeMs: elapsed,
        decision: 'DENIED',
        reasonCode: 'DEVICE_OFFLINE',
        messageEn: 'Gate terminal is marked offline.',
        messageAr: 'جهاز البوابة غير متصل حالياً.',
        relayCommand: 'CMD:KEEP_LOCKED',
        relayDurationSec,
        snapshotUrl: input.snapshotUrl,
      });
    }

    const memRes = await conn.execute<Record<string, unknown>>(
      `SELECT id, member_code, full_name_en, full_name_ar, gender, status,
              plan_id, start_date, end_date, zkteco_pin, face_enrolled, photo_url
         FROM members
        WHERE (:pin IS NOT NULL AND (zkteco_pin = :pin OR member_code = :pin))
           OR (:mcode IS NOT NULL AND (member_code = :mcode OR id = :mcode))
        FETCH FIRST 1 ROWS ONLY`,
      {
        pin: input.zktecoPin || null,
        mcode: input.memberCode || null,
      }
    );

    const member = memRes.rows?.[0];
    if (!member) {
      const elapsed = Math.max(1, Math.round(performance.now() - startedAt));
      return await logAndBroadcast(conn, {
        deviceId,
        deviceNameEn,
        deviceNameAr,
        serialNumber,
        timestamp,
        eventType: 'DENIED',
        zktecoPin: input.zktecoPin,
        memberCode: input.memberCode,
        memberNameEn: 'Unrecognized Face / PIN',
        memberNameAr: 'عضو غير مسجل',
        confidencePercent: confidence,
        responseTimeMs: elapsed,
        decision: 'DENIED',
        reasonCode: 'UNKNOWN_MEMBER',
        messageEn: 'Member not found in Oracle DB — gate remains locked.',
        messageAr: 'العضو غير مسجل في قاعدة البيانات — البوابة مقفلة.',
        relayCommand: 'CMD:KEEP_LOCKED',
        relayDurationSec,
        snapshotUrl: input.snapshotUrl,
      });
    }

    const memberId = String(member.ID);
    const memberCode = String(member.MEMBER_CODE);
    const fullNameEn = String(member.FULL_NAME_EN);
    const fullNameAr = String(member.FULL_NAME_AR);
    const gender = String(member.GENDER) as 'men' | 'women';
    const status = String(member.STATUS);
    const startDate = String(member.START_DATE ?? '');
    const endDate = String(member.END_DATE ?? '');
    const faceEnrolled = Number(member.FACE_ENROLLED ?? 0) === 1;
    const effectivePhotoUrl =
      input.snapshotUrl || (member.PHOTO_URL ? String(member.PHOTO_URL) : undefined);
    const memberPayload = {
      id: memberId,
      memberCode,
      fullNameEn,
      fullNameAr,
      gender,
      status,
      endDate,
    };

    const deny = async (reasonCode: string, messageEn: string, messageAr: string) => {
      const elapsed = Math.max(1, Math.round(performance.now() - startedAt));
      return logAndBroadcast(conn, {
        deviceId,
        deviceNameEn,
        deviceNameAr,
        serialNumber,
        timestamp,
        eventType: 'DENIED',
        memberId,
        memberCode,
        zktecoPin: String(member.ZKTECO_PIN || input.zktecoPin || ''),
        memberNameEn: fullNameEn,
        memberNameAr: fullNameAr,
        memberGender: gender,
        confidencePercent: confidence,
        responseTimeMs: elapsed,
        decision: 'DENIED',
        reasonCode,
        messageEn,
        messageAr,
        relayCommand: 'CMD:KEEP_LOCKED',
        relayDurationSec,
        snapshotUrl: input.snapshotUrl,
        member: memberPayload,
      });
    };

    if (!faceEnrolled && !input.verifiedByDevice) {
      return deny(
        'FACE_NOT_ENROLLED',
        'Face template not enrolled on gate — gate remains locked.',
        'بصمة الوجه غير مسجلة — لن تفتح البوابة.'
      );
    }

    if (confidence < minConfidence) {
      return deny(
        'LOW_CONFIDENCE',
        `Match confidence ${confidence.toFixed(1)}% below threshold (${minConfidence}%).`,
        `نسبة التطابق ${confidence.toFixed(1)}% أقل من الحد المطلوب.`
      );
    }

    if (deviceSection !== 'both' && deviceSection !== gender) {
      return deny(
        'GENDER_MISMATCH',
        `Gate restricted to ${deviceSection} section only.`,
        'هذه البوابة مخصصة لقسم مختلف.'
      );
    }

    if (status === 'frozen') {
      return deny(
        'FROZEN',
        'Membership is currently frozen — gate will NOT open.',
        'العضوية مجمدة حالياً — لن تفتح البوابة.'
      );
    }

    if (status === 'cancelled') {
      return deny(
        'CANCELLED',
        'Membership cancelled — gate will NOT open.',
        'تم إلغاء العضوية — لن تفتح البوابة.'
      );
    }

    if (startDate > dateIso) {
      return deny('NOT_STARTED', 'Membership has not started.', 'لم تبدأ العضوية بعد.');
    }
    if (status !== 'active' || !member.PLAN_ID || !startDate || endDate < dateIso) {
      return deny(
        'EXPIRED',
        `Membership expired on ${endDate} — gate will NOT open.`,
        `انتهت صلاحية العضوية في ${endDate} — لن تفتح البوابة.`
      );
    }

    // Entry-only attendance policy: ZKTeco field machine verifies member & photo on entry.
    // Check-out is not tracked; existing same-day check-in logs either prevent duplicates or record re-entry.
    const attRes = await conn.execute<Record<string, unknown>>(
      `SELECT id, check_in_time, status
         FROM attendance_records
        WHERE member_id = :mid
          AND attendance_date = :dt
          AND status <> 'cancelled'
        ORDER BY check_in_time DESC
        FETCH FIRST 1 ROWS ONLY`,
      { mid: memberId, dt: dateIso }
    );

    const existingToday = attRes.rows?.[0];
    if (existingToday && !allowReEntry) {
      return deny(
        'DUPLICATE_TODAY',
        `Already checked in today at ${String(existingToday.CHECK_IN_TIME)}.`,
        `تم تسجيل الدخول مسبقاً اليوم الساعة ${String(existingToday.CHECK_IN_TIME)}.`
      );
    }

    const isReEntry = Boolean(existingToday);
    const newAttId = makeId('att');
    const elapsed = Math.max(1, Math.round(performance.now() - startedAt));

    await conn.execute(
      `INSERT INTO attendance_records (
         id, member_id, member_code, member_name_en, member_name_ar, gender,
         attendance_date, check_in_time, verified_by, check_in_photo_url,
         status, source, gate_device_id, gate_device_name, gate_latency_ms
       ) VALUES (
         :id, :mid, :mcode, :nameEn, :nameAr, :gender,
         :dt, :cin, :vby, :photo,
         'checked_in', 'zkteco_gate', :did, :dname, :lat
       )`,
      {
        id: newAttId,
        mid: memberId,
        mcode: memberCode,
        nameEn: fullNameEn,
        nameAr: fullNameAr,
        gender,
        dt: dateIso,
        cin: hhmm,
        vby: deviceNameEn,
        photo: effectivePhotoUrl || null,
        did: deviceId,
        dname: deviceNameEn,
        lat: elapsed,
      },
      { autoCommit: false }
    );

    return logAndBroadcast(conn, {
      deviceId,
      deviceNameEn,
      deviceNameAr,
      serialNumber,
      timestamp,
      eventType: isReEntry ? 'RE_ENTRY' : 'CHECK_IN',
      checkInTime: hhmm,
      memberId,
      memberCode,
      zktecoPin: String(member.ZKTECO_PIN || ''),
      memberNameEn: fullNameEn,
      memberNameAr: fullNameAr,
      memberGender: gender,
      confidencePercent: confidence,
      responseTimeMs: elapsed,
      decision: 'OPENED',
      reasonCode: isReEntry ? 'REENTRY_VERIFIED' : 'ACTIVE_VERIFIED',
      messageEn: `${isReEntry ? 'Re-entry' : 'Checked in'} & verified in ${elapsed}ms — gate opened for ${relayDurationSec}s.`,
      messageAr: `تم التحقق وفتح البوابة خلال ${elapsed} مللي ثانية لمدة ${relayDurationSec} ثوانٍ.`,
      relayCommand: 'CMD:DOOR_OPEN_RELAY_1',
      relayDurationSec,
      attendanceRecordId: newAttId,
      snapshotUrl: effectivePhotoUrl,
      member: memberPayload,
    });
  });
}

async function logAndBroadcast(
  conn: oracledb.Connection,
  event: {
    deviceId: string;
    deviceNameEn: string;
    deviceNameAr: string;
    serialNumber: string;
    timestamp: string;
    eventType: 'CHECK_IN' | 'CHECK_OUT' | 'RE_ENTRY' | 'DENIED';
    checkInTime?: string;
    checkOutTime?: string;
    memberId?: string;
    memberCode?: string;
    zktecoPin?: string;
    memberNameEn: string;
    memberNameAr: string;
    memberGender?: string;
    confidencePercent: number;
    responseTimeMs: number;
    decision: 'OPENED' | 'DENIED';
    reasonCode: string;
    messageEn: string;
    messageAr: string;
    relayCommand: 'CMD:DOOR_OPEN_RELAY_1' | 'CMD:KEEP_LOCKED';
    relayDurationSec: number;
    snapshotUrl?: string;
    attendanceRecordId?: string;
    member?: VerifyGateResult['member'];
  }
): Promise<VerifyGateResult> {
  const eventId = makeId('zke');

  await conn.execute(
    `INSERT INTO zkteco_gate_events (
       id, device_id, device_name_en, device_name_ar, serial_number,
       event_timestamp, event_type, check_in_time, check_out_time,
       member_id, member_code, zkteco_pin, member_name_en, member_name_ar,
       member_gender, confidence_percent, response_time_ms, decision,
       reason_code, message_en, message_ar, relay_command, snapshot_url,
       attendance_record_id
     ) VALUES (
       :id, :did, :dnameEn, :dnameAr, :sn,
       :ts, :etype, :cin, :cout,
       :mid, :mcode, :pin, :mnameEn, :mnameAr,
       :mgender, :conf, :ms, :decision,
       :reason, :msgEn, :msgAr, :cmd, :snap,
       :attId
     )`,
    {
      id: eventId,
      did: event.deviceId,
      dnameEn: event.deviceNameEn,
      dnameAr: event.deviceNameAr,
      sn: event.serialNumber,
      ts: event.timestamp,
      etype: event.eventType,
      cin: event.checkInTime || null,
      cout: event.checkOutTime || null,
      mid: event.memberId || null,
      mcode: event.memberCode || null,
      pin: event.zktecoPin || null,
      mnameEn: event.memberNameEn,
      mnameAr: event.memberNameAr,
      mgender: event.memberGender || null,
      conf: event.confidencePercent,
      ms: event.responseTimeMs,
      decision: event.decision,
      reason: event.reasonCode,
      msgEn: event.messageEn,
      msgAr: event.messageAr,
      cmd: event.relayCommand,
      snap: event.snapshotUrl || null,
      attId: event.attendanceRecordId || null,
    },
    { autoCommit: false }
  );

  await conn.commit();

  const result: VerifyGateResult = {
    eventId,
    decision: event.decision,
    eventType: event.eventType,
    reasonCode: event.reasonCode,
    relayCommand: event.relayCommand,
    relayDurationSec: event.relayDurationSec,
    responseTimeMs: event.responseTimeMs,
    messageEn: event.messageEn,
    messageAr: event.messageAr,
    member: event.member,
    attendanceRecordId: event.attendanceRecordId,
  };

  broadcastGateEvent('gate_event');

  return result;
}
