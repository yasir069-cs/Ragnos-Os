import { asyncHandler } from '../security/asyncHandler.ts';
import crypto from 'crypto';
import express, { type Request, Router } from 'express';
import { isOracleConnected, withConnection } from '../db/oracle.ts';
import { broadcastGateEvent } from '../events/gateStream.ts';
import { recordAuditEvent } from '../security/auth.ts';
import { rasterMimeType } from '../security/schemas.ts';
import { isProductionRequest } from '../security/runtimeConfig.ts';
import { verifyAndProcessGateScan } from '../services/zktecoVerification.ts';

const pendingRelayQueue = new Map<string, string[]>();
const recentPunchCache = new Map<string, number>();
const SERIAL_REGEX = /^[A-Za-z0-9_-]{3,64}$/;
const MAX_ATTPHOTO_BASE64_LEN = 2_000_000; // ~1.5 MB binary JPEG/PNG
const MAX_QUEUE_DEVICES = 250;
const MAX_QUEUE_PER_DEVICE = 50;
const PUNCH_DEDUP_MS = 15_000;

export function enqueueDoorOpenCommand(serialNumber: string, seconds = 3): void {
  if (!SERIAL_REGEX.test(serialNumber)) return;
  if (!pendingRelayQueue.has(serialNumber) && pendingRelayQueue.size >= MAX_QUEUE_DEVICES) {
    const oldest = pendingRelayQueue.keys().next().value;
    if (oldest) pendingRelayQueue.delete(oldest);
  }
  const queue = pendingRelayQueue.get(serialNumber) || [];
  const cmdId = Date.now().toString().slice(-6);
  const pulseHex = String(Math.min(15, Math.max(1, seconds))).padStart(2, '0');
  queue.push(`C:${cmdId}:CONTROL DEVICE 010101${pulseHex}`);
  if (queue.length > MAX_QUEUE_PER_DEVICE) {
    queue.splice(0, queue.length - MAX_QUEUE_PER_DEVICE);
  }
  pendingRelayQueue.set(serialNumber, queue);
}

export function isIpAllowedForAdms(req: Request): boolean {
  const allowRaw = (process.env.ZKTECO_ALLOWED_IPS || '').trim();
  if (!allowRaw) return !isProductionRequest(req);
  const allowSet = new Set(
    allowRaw
      .split(',')
      .map((s) => s.trim().replace(/^::ffff:/i, ''))
      .filter(Boolean)
  );
  const clientIp = (req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/i, '');
  return allowSet.has(clientIp);
}

function verifyAdmsToken(req: Request): boolean {
  const configuredToken = process.env.ZKTECO_ADMS_TOKEN?.trim();
  const requireToken =
    process.env.ZKTECO_STRICT_AUTH === 'true' ||
    isProductionRequest(req) || process.env.NODE_ENV === 'production';

  if (!configuredToken) {
    return !requireToken;
  }
  const supplied = req.get('x-zkteco-token')?.trim();
  if (!supplied) return false;
  const a = Buffer.from(configuredToken, 'utf8');
  const b = Buffer.from(supplied, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function isDuplicatePunch(key: string): boolean {
  const now = Date.now();
  const prev = recentPunchCache.get(key);
  if (prev && now - prev < PUNCH_DEDUP_MS) {
    return true;
  }
  if (recentPunchCache.size >= 5000) {
    for (const [k, ts] of recentPunchCache.entries()) {
      if (now - ts >= PUNCH_DEDUP_MS) recentPunchCache.delete(k);
    }
    while (recentPunchCache.size >= 5000) {
      const oldest = recentPunchCache.keys().next().value;
      if (!oldest) break;
      recentPunchCache.delete(oldest);
    }
  }
  recentPunchCache.set(key, now);
  return false;
}

async function isAuthorizedDeviceSerial(sn: string, production: boolean): Promise<boolean> {
  if (!SERIAL_REGEX.test(sn)) return false;

  const envAllowList = (process.env.ZKTECO_ALLOWED_SERIALS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (envAllowList.length > 0 && !envAllowList.includes(sn)) return false;
  if (!isOracleConnected() && !production && process.env.NODE_ENV !== 'production' && envAllowList.includes(sn)) return true;

  if (!isOracleConnected()) {
    return !production && process.env.NODE_ENV !== 'production' && process.env.ZKTECO_STRICT_SERIAL !== 'true';
  }

  try {
    return await withConnection(async (conn) => {
      const res = await conn.execute<Record<string, unknown>>(
        `SELECT id FROM zkteco_devices WHERE serial_number = :sn AND status = 'online' FETCH FIRST 1 ROWS ONLY`,
        { sn }
      );
      return (res.rows || []).length > 0;
    });
  } catch {
    return false;
  }
}

function validateSafePhotoBase64(rawBase64: string): string | null {
  const clean = rawBase64.replace(/\s+/g, '');
  if (!clean || clean.length < 32 || clean.length > MAX_ATTPHOTO_BASE64_LEN) return null;
  const mime = rasterMimeType(clean);
  return mime ? `data:${mime};base64,${clean}` : null;
}

export function createZktecoAdmsRouter(): Router {
  const router = Router();
  router.use((req, res, next) => {
    if (isProductionRequest(req) && !req.secure) {
      res.status(403).type('text/plain').send('ERROR: HTTPS_REQUIRED');
      return;
    }
    next();
  });
  router.use(express.text({ type: '*/*', limit: '2mb' }));

  // ZKTeco ADMS Initial Handshake & Option Fetch
  router.get('/cdata', asyncHandler(async (req, res) => {
    const sn = String(req.query.SN || '').trim();
    if (!SERIAL_REGEX.test(sn) || !isIpAllowedForAdms(req) || !verifyAdmsToken(req)) {
      await recordAuditEvent({
        action: 'ZKTECO_HANDSHAKE_REJECTED',
        targetType: 'zkteco_device',
        targetId: sn || 'missing_sn',
        ipAddress: req.ip,
        outcome: 'DENIED',
      });
      res.status(403).type('text/plain').send('ERROR: UNAUTHORIZED_DEVICE');
      return;
    }

    const authorized = await isAuthorizedDeviceSerial(sn, isProductionRequest(req));
    if (!authorized) {
      await recordAuditEvent({
        action: 'ZKTECO_UNREGISTERED_SERIAL',
        targetType: 'zkteco_device',
        targetId: sn,
        ipAddress: req.ip,
        outcome: 'DENIED',
      });
      res.status(403).type('text/plain').send('ERROR: UNREGISTERED_DEVICE');
      return;
    }

    if (isOracleConnected()) {
      try {
        await withConnection(async (conn) => {
          await conn.execute(
            `UPDATE zkteco_devices
                SET status = 'online',
                    last_heartbeat = TO_CHAR(SYSTIMESTAMP, 'YYYY-MM-DD HH24:MI:SS')
              WHERE serial_number = :sn`,
            { sn },
            { autoCommit: true }
          );
        });
      } catch {
        // Non-fatal heartbeat update failure
      }
    }

    res
      .status(200)
      .type('text/plain')
      .send(
        [
          `GET OPTION FROM: ${sn}`,
          'ATTLOGStamp=None',
          'OPERLOGStamp=9999',
          'ATTPHOTOStamp=None',
          'ErrorDelay=30',
          'Delay=5',
          'TransTimes=00:00;14:05',
          'TransInterval=1',
          'TransFlag=TransData AttLog\tOpLog\tAttPhoto',
          'Realtime=1',
          'Encrypt=0',
        ].join('\n')
      );
  }));

  // ZKTeco ADMS Real-Time Attendance / Face Punch & Capture Photo Push
  router.post('/cdata', asyncHandler(async (req, res) => {
    const sn = String(req.query.SN || '').trim();
    const table = String(req.query.table || 'ATTLOG').toUpperCase();
    const rawBody = typeof req.body === 'string' ? req.body : '';

    if (
      !SERIAL_REGEX.test(sn) ||
      !isIpAllowedForAdms(req) ||
      !verifyAdmsToken(req) ||
      !(await isAuthorizedDeviceSerial(sn, isProductionRequest(req)))
    ) {
      await recordAuditEvent({
        action: 'ZKTECO_PUSH_REJECTED',
        targetType: 'zkteco_device',
        targetId: sn || 'missing_sn',
        ipAddress: req.ip,
        outcome: 'DENIED',
      });
      res.status(403).type('text/plain').send('ERROR: UNAUTHORIZED_DEVICE');
      return;
    }

    if (!rawBody.trim()) {
      res.status(200).type('text/plain').send('OK');
      return;
    }

    if (table === 'ATTPHOTO' || table === 'BIOPHOTO' || table === 'USERPIC') {
      const pinMatch = rawBody.match(/PIN=([A-Za-z0-9_-]{1,40})/i);
      const photoMatch = rawBody.match(/(?:Photo|Content|CMD)=([A-Za-z0-9+/=\s]{32,})/i);
      const pin = pinMatch?.[1]?.trim();
      const dataUri = photoMatch?.[1] ? validateSafePhotoBase64(photoMatch[1]) : null;

      if (!dataUri) {
        await recordAuditEvent({
          action: 'ZKTECO_INVALID_PHOTO_REJECTED',
          targetType: 'zkteco_device',
          targetId: sn,
          ipAddress: req.ip,
          outcome: 'DENIED',
        });
        res.status(400).type('text/plain').send('ERROR: INVALID_PHOTO_PAYLOAD');
        return;
      }

      if (pin && dataUri && isOracleConnected()) {
        try {
          await withConnection(async (conn) => {
            await conn.execute(
              `UPDATE attendance_records
                  SET check_in_photo_url = :photo
                WHERE id = (
                  SELECT id FROM (
                    SELECT id FROM attendance_records
                     WHERE member_code = :pin
                        OR member_id = (SELECT id FROM members WHERE zkteco_pin = :pin OR member_code = :pin FETCH FIRST 1 ROWS ONLY)
                     ORDER BY attendance_date DESC, check_in_time DESC
                  ) WHERE ROWNUM = 1
                )`,
              { photo: dataUri, pin },
              { autoCommit: true }
            );
          });
          broadcastGateEvent('attendance_updated');
        } catch {
          // Non-fatal photo attachment failure
        }
      }
      res.status(200).type('text/plain').send('OK');
      return;
    }

    if (table !== 'ATTLOG') {
      res.status(200).type('text/plain').send('OK');
      return;
    }

    const lines = rawBody
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 500);

    let processed = 0;

    for (const line of lines) {
      const cols = line.split('\t');
      const pin = (cols[0] || '').trim();
      const punchStamp = (cols[1] || '').trim().slice(0, 32);
      if (!pin || pin.length > 40) continue;
      if (isDuplicatePunch(`${sn}::${pin}::${punchStamp}`)) continue;

      if (isOracleConnected()) {
        try {
          const result = await verifyAndProcessGateScan({
            deviceSerial: sn,
            zktecoPin: pin,
            confidencePercent: 98.5,
            direction: 'entry',
            verifiedByDevice: true,
          });
          if (result.decision === 'OPENED') {
            enqueueDoorOpenCommand(sn, result.relayDurationSec);
          }
          processed += 1;
        } catch {
          // Continue processing remaining punch lines
        }
      }
    }

    res.status(200).type('text/plain').send(`OK: ${processed}`);
  }));

  // ZKTeco ADMS Polling for Pending Door Relay Commands
  router.get('/getrequest', asyncHandler(async (req, res) => {
    const sn = String(req.query.SN || '').trim();
    if (
      !SERIAL_REGEX.test(sn) ||
      !isIpAllowedForAdms(req) ||
      !verifyAdmsToken(req) ||
      !(await isAuthorizedDeviceSerial(sn, isProductionRequest(req)))
    ) {
      res.status(403).type('text/plain').send('ERROR: UNAUTHORIZED_DEVICE');
      return;
    }

    const queue = pendingRelayQueue.get(sn);
    if (queue && queue.length > 0) {
      const cmd = queue.shift()!;
      res.status(200).type('text/plain').send(cmd);
      return;
    }

    res.status(200).type('text/plain').send('OK');
  }));

  return router;
}
