import type {
  AttendanceRecord,
  Member,
  ZktecoDenialReason,
  ZktecoDevice,
  ZktecoGateDecision,
  ZktecoGateDirection,
} from '../types/ragnos';

export function deriveZktecoPin(memberCode: string): string {
  const digits = memberCode.replace(/\D/g, '');
  return digits || memberCode.trim();
}

export function findMemberByBiometricOrCode(
  members: Member[],
  pinOrCode: string
): Member | undefined {
  const normalized = pinOrCode.trim().toLowerCase();
  if (!normalized) return undefined;
  const digitsOnly = normalized.replace(/\D/g, '');
  return members.find((m) => {
    const pin = (m.zktecoPin || deriveZktecoPin(m.memberCode)).toLowerCase();
    return (
      m.id.toLowerCase() === normalized ||
      m.memberCode.toLowerCase() === normalized ||
      pin === normalized ||
      (digitsOnly.length > 0 && pin === digitsOnly)
    );
  });
}

export interface ZktecoEvaluationResult {
  action: 'CHECK_IN' | 'CHECK_OUT' | 'RE_ENTRY' | 'DENIED';
  decision: ZktecoGateDecision;
  reasonCode: ZktecoDenialReason;
  relayCommand: 'CMD:DOOR_OPEN_RELAY_1' | 'CMD:KEEP_LOCKED';
  shouldLogAttendance: boolean;
  shouldCheckOutAttendanceId?: string;
  withinOneSecond: boolean;
  messageEn: string;
  messageAr: string;
}

export function evaluateZktecoGateAccess(params: {
  member?: Member;
  device: ZktecoDevice;
  todayDate: string;
  attendanceRecords: AttendanceRecord[];
  confidencePercent: number;
  responseTimeMs: number;
  scanDirection?: ZktecoGateDirection;
}): ZktecoEvaluationResult {
  const {
    member,
    device,
    todayDate,
    attendanceRecords,
    confidencePercent,
    responseTimeMs,
    scanDirection,
  } = params;
  const withinOneSecond = responseTimeMs <= device.maxVerifyMs;
  const effectiveDirection: ZktecoGateDirection = scanDirection ?? device.direction ?? 'both';

  if (device.status === 'offline') {
    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'DEVICE_OFFLINE',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: `Device ${device.serialNumber} is offline — gate relay remains locked.`,
      messageAr: `الجهاز ${device.serialNumber} غير متصل — تظل البوابة مغلقة.`,
    };
  }

  if (!member) {
    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'UNKNOWN_MEMBER',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: 'Unrecognized face or biometric PIN — gate will NOT open.',
      messageAr: 'لم يتم التعرف على الوجه أو الرقم الحيوي — لن تفتح البوابة.',
    };
  }

  if (confidencePercent < device.minConfidencePercent) {
    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'LOW_CONFIDENCE',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: `Face match ${confidencePercent}% below ${device.minConfidencePercent}% threshold — gate locked.`,
      messageAr: `نسبة تطابق الوجه ${confidencePercent}% أقل من الحد المطلوب ${device.minConfidencePercent}% — البوابة مغلقة.`,
    };
  }

  if (member.faceEnrolled === false) {
    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'FACE_NOT_ENROLLED',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: 'Member face template is not enrolled on ZKTeco gate — register at reception.',
      messageAr: 'بصمة الوجه غير مسجلة على جهاز ZKTeco — يرجى التسجيل في الاستقبال.',
    };
  }

  if (device.section !== 'both' && member.gender !== device.section) {
    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'GENDER_MISMATCH',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: `Gate restricted to ${device.section.toUpperCase()} section — access denied.`,
      messageAr:
        device.section === 'men'
          ? 'هذه البوابة مخصصة لقسم الرجال فقط — تم رفض الدخول.'
          : 'هذه البوابة مخصصة لقسم السيدات فقط — تم رفض الدخول.',
    };
  }

  if (member.status === 'cancelled') {
    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'CANCELLED',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: 'Membership is cancelled — gate will NOT open.',
      messageAr: 'العضوية ملغاة — لن تفتح البوابة.',
    };
  }

  if (member.status === 'frozen') {
    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'FROZEN',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: 'Membership is frozen — gate will NOT open until unfrozen.',
      messageAr: 'العضوية مجمدة حالياً — لن تفتح البوابة حتى يتم إلغاء التجميد.',
    };
  }

  if (member.startDate > todayDate) {
    return {
      action: 'DENIED', decision: 'DENIED', reasonCode: 'NOT_STARTED', relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false, withinOneSecond,
      messageEn: 'Membership has not started.', messageAr: 'لم تبدأ العضوية بعد.',
    };
  }

  if (member.status !== 'active' || !member.planId || !member.startDate || member.endDate < todayDate) {
    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'EXPIRED',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: `Membership expired on ${member.endDate} — gate will NOT open.`,
      messageAr: `انتهت صلاحية العضوية في ${member.endDate} — لن تفتح البوابة.`,
    };
  }

  const activeSessionToday = attendanceRecords.find(
    (r) =>
      r.memberId === member.id &&
      r.date === todayDate &&
      !r.checkOutTime &&
      r.status !== 'cancelled'
  );

  // ZKTeco Check-Out Handling (Exit gate or Auto Entry/Exit turnstile when member is currently inside)
  if (activeSessionToday) {
    if (effectiveDirection === 'exit' || effectiveDirection === 'both') {
      return {
        action: 'CHECK_OUT',
        decision: 'OPENED',
        reasonCode: 'CHECKOUT_VERIFIED',
        relayCommand: 'CMD:DOOR_OPEN_RELAY_1',
        shouldLogAttendance: false,
        shouldCheckOutAttendanceId: activeSessionToday.id,
        withinOneSecond,
        messageEn: `Checked out in ${responseTimeMs}ms (in at ${activeSessionToday.checkInTime}) — exit gate opened for ${device.relayDurationSec}s.`,
        messageAr: `تم تسجيل الخروج خلال ${responseTimeMs} مللي ثانية (الدخول ${activeSessionToday.checkInTime}) — فُتحت بوابة الخروج لمدة ${device.relayDurationSec} ثوانٍ.`,
      };
    }

    // Entry-only gate when already checked in
    if (device.allowReEntrySameDay) {
      return {
        action: 'RE_ENTRY',
        decision: 'OPENED',
        reasonCode: 'REENTRY_VERIFIED',
        relayCommand: 'CMD:DOOR_OPEN_RELAY_1',
        shouldLogAttendance: false,
        withinOneSecond,
        messageEn: `Active membership verified in ${responseTimeMs}ms — entry gate opened (already inside since ${activeSessionToday.checkInTime}).`,
        messageAr: `تم التحقق من العضوية خلال ${responseTimeMs} مللي ثانية — فُتحت بوابة الدخول (مسجل مسبقاً منذ ${activeSessionToday.checkInTime}).`,
      };
    }

    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'REENTRY_VERIFIED',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: `Already checked in at ${activeSessionToday.checkInTime} — anti-passback locked entry gate.`,
      messageAr: `تم تسجيل الدخول مسبقاً الساعة ${activeSessionToday.checkInTime} — منع التكرار أبقى البوابة مغلقة.`,
    };
  }

  // Exit-only gate when member has no active check-in
  if (effectiveDirection === 'exit') {
    return {
      action: 'DENIED',
      decision: 'DENIED',
      reasonCode: 'NO_ACTIVE_CHECKIN',
      relayCommand: 'CMD:KEEP_LOCKED',
      shouldLogAttendance: false,
      withinOneSecond,
      messageEn: 'No open check-in session found today to check out.',
      messageAr: 'لا يوجد تسجيل دخول مفتوح اليوم لتسجيل الخروج منه.',
    };
  }

  return {
    action: 'CHECK_IN',
    decision: 'OPENED',
    reasonCode: 'ACTIVE_VERIFIED',
    relayCommand: 'CMD:DOOR_OPEN_RELAY_1',
    shouldLogAttendance: true,
    withinOneSecond,
    messageEn: `Checked in & verified in ${responseTimeMs}ms — gate opened for ${device.relayDurationSec}s.`,
    messageAr: `تم تسجيل الدخول والتحقق خلال ${responseTimeMs} مللي ثانية — فُتحت البوابة لمدة ${device.relayDurationSec} ثوانٍ.`,
  };
}

export function buildZktecoBridgeManifest(device: ZktecoDevice, gymName: string): string {
  const payload = {
    club: gymName,
    integration: 'Ragnos GymOS ZKTeco Sub-1s Gate Bridge',
    device: {
      id: device.id,
      name: device.nameEn,
      model: device.model,
      serialNumber: device.serialNumber,
      ipAddress: device.ipAddress,
      port: device.port,
      protocol: device.protocol,
      section: device.section,
      direction: device.direction ?? 'both',
    },
    gateRules: {
      maxVerifyLatencyMs: device.maxVerifyMs,
      relayOpenSeconds: device.relayDurationSec,
      minFaceConfidencePercent: device.minConfidencePercent,
      blockExpiredMemberships: true,
      blockFrozenMemberships: true,
      handlesCheckInAndCheckOut: true,
      allowReEntrySameDay: device.allowReEntrySameDay,
    },
    endpoints: {
      admsPushCdata: `/iclock/cdata?SN=${device.serialNumber}&table=ATTLOG`,
      admsGetCommand: `/iclock/getrequest?SN=${device.serialNumber}`,
      restVerifyGate: `/api/zkteco/verify-gate`,
    },
    sampleWebhookRequest: {
      sn: device.serialNumber,
      pin: '1001',
      verifyType: 'FACE',
      direction: device.direction ?? 'both',
      confidence: 97.8,
      timestamp: '2026-11-17T09:15:02+03:00',
    },
    sampleWebhookResponseCheckIn: {
      action: 'CHECK_IN',
      decision: 'OPENED',
      relayCommand: 'CMD:DOOR_OPEN_RELAY_1',
      relayDurationMs: device.relayDurationSec * 1000,
      latencyMs: 215,
    },
    sampleWebhookResponseCheckOut: {
      action: 'CHECK_OUT',
      decision: 'OPENED',
      relayCommand: 'CMD:DOOR_OPEN_RELAY_1',
      relayDurationMs: device.relayDurationSec * 1000,
      latencyMs: 192,
    },
    sampleWebhookResponseDenied: {
      action: 'DENIED',
      decision: 'DENIED',
      reason: 'EXPIRED',
      relayCommand: 'CMD:KEEP_LOCKED',
      latencyMs: 184,
    },
  };
  return JSON.stringify(payload, null, 2);
}
