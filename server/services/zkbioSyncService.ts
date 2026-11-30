import { getKuwaitDateTime, getKuwaitTodayIso } from '../../src/lib/gymCalculations.ts';
import { evaluateMemberGateEligibility } from '../../src/lib/modules4to10.ts';
import type {
  GateDeviceDeliveryStatus,
  GateSyncHistoryEntry,
  GateSyncStatus,
  Member,
  UserRole,
} from '../../src/types/ragnos.ts';

export interface ZkbioSyncExecutionResult {
  ok: boolean;
  memberId: string;
  connectorConfigured: boolean;
  action: 'grant_validity' | 'revoke_access';
  syncStatus: GateSyncStatus;
  deviceDeliveryStatus: GateDeviceDeliveryStatus;
  syncVersion: number;
  attemptedAt: string;
  succeededAt?: string;
  message: string;
  historyEntry: GateSyncHistoryEntry;
}

const latestVersionByMember = new Map<string, number>();

export function getZkbioConnectorConfig() {
  const baseUrl = (process.env.ZKBIO_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiToken = (process.env.ZKBIO_API_TOKEN || '').trim();
  const accessLevelIds = (process.env.ZKBIO_ACCESS_LEVEL_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const timeoutMs = Math.max(
    1500,
    Math.min(30_000, Number(process.env.ZKBIO_TIMEOUT_MS || 8000) || 8000)
  );
  return {
    baseUrl,
    apiToken,
    accessLevelIds,
    timeoutMs,
    configured: Boolean(baseUrl && apiToken),
  };
}

export async function executeMemberGateAccessSync(params: {
  member: Pick<Member, 'id' | 'memberCode' | 'fullNameEn' | 'zktecoPin' | 'status' | 'startDate' | 'endDate'>;
  requestedByName: string;
  requestedByRole: UserRole;
  requestedVersion?: number;
}): Promise<ZkbioSyncExecutionResult> {
  const kw = getKuwaitDateTime();
  const todayIso = getKuwaitTodayIso();
  const currentMax = latestVersionByMember.get(params.member.id) ?? 0;
  const syncVersion = Math.max(currentMax + 1, params.requestedVersion ?? 1);
  latestVersionByMember.set(params.member.id, syncVersion);

  const eligibility = evaluateMemberGateEligibility(params.member, todayIso);
  const config = getZkbioConnectorConfig();

  if (!eligibility.hasPersonMapping) {
    const entry: GateSyncHistoryEntry = {
      id: `gsync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId: params.member.id,
      memberCode: params.member.memberCode,
      syncVersion,
      initiatedByName: params.requestedByName,
      initiatedByRole: params.requestedByRole,
      action: 'revoke_access',
      validityStartDate: params.member.startDate,
      validityEndDate: params.member.endDate,
      memberStatusAtSync: params.member.status,
      status: 'failed',
      deviceDeliveryStatus: 'unknown',
      connectorMode: config.configured ? 'zkbio_api' : 'unconfigured',
      timestamp: kw.isoTimestamp,
      message: eligibility.message,
    };
    return {
      ok: false,
      memberId: params.member.id,
      connectorConfigured: config.configured,
      action: 'revoke_access',
      syncStatus: 'failed',
      deviceDeliveryStatus: 'unknown',
      syncVersion,
      attemptedAt: kw.isoTimestamp,
      message: eligibility.message,
      historyEntry: entry,
    };
  }

  const desiredAction: 'grant_validity' | 'revoke_access' =
    eligibility.action === 'grant_validity' ? 'grant_validity' : 'revoke_access';

  if (!config.configured) {
    const msg =
      desiredAction === 'grant_validity'
        ? `Membership saved in GymOS (${params.member.startDate} to ${params.member.endDate}); sync queued for ZKBio CVSecurity (PIN ${params.member.zktecoPin || params.member.memberCode}). Live ZKBio API connector is not configured in this environment (set ZKBIO_API_BASE_URL and ZKBIO_API_TOKEN).`
        : `Access revocation queued for ZKBio CVSecurity (${eligibility.message}). Live ZKBio API connector is not configured in this environment.`;

    const entry: GateSyncHistoryEntry = {
      id: `gsync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId: params.member.id,
      memberCode: params.member.memberCode,
      syncVersion,
      initiatedByName: params.requestedByName,
      initiatedByRole: params.requestedByRole,
      action: desiredAction,
      validityStartDate: params.member.startDate,
      validityEndDate: params.member.endDate,
      memberStatusAtSync: params.member.status,
      status: 'pending',
      deviceDeliveryStatus: 'unknown',
      connectorMode: 'unconfigured',
      timestamp: kw.isoTimestamp,
      message: msg,
    };

    return {
      ok: true,
      memberId: params.member.id,
      connectorConfigured: false,
      action: desiredAction,
      syncStatus: 'pending',
      deviceDeliveryStatus: 'unknown',
      syncVersion,
      attemptedAt: kw.isoTimestamp,
      message: msg,
      historyEntry: entry,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const pin = (params.member.zktecoPin || params.member.memberCode).trim();
    const endpoint =
      desiredAction === 'grant_validity'
        ? `${config.baseUrl}/api/person/add`
        : `${config.baseUrl}/api/accLevel/deleteLevel`;

    const payload =
      desiredAction === 'grant_validity'
        ? {
            pin,
            name: params.member.fullNameEn,
            accStartTime: `${params.member.startDate} 00:00:00`,
            accEndTime: `${params.member.endDate} 23:59:59`,
            accLevelIds: config.accessLevelIds.join(','),
            isDisabled: false,
          }
        : {
            pin,
            levelIds: config.accessLevelIds.join(','),
            isDisabled: true,
          };

    const url = `${endpoint}?access_token=${encodeURIComponent(config.apiToken)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`ZKBio CVSecurity returned HTTP ${response.status}`);
    }

    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.code !== undefined && Number(body.code) !== 0) {
      throw new Error(String(body.message || `ZKBio API error code ${body.code}`));
    }

    const msg =
      desiredAction === 'grant_validity'
        ? `Synced validity (${params.member.startDate} → ${params.member.endDate}) to ZKBio CVSecurity for PIN ${pin}. Device delivery pending terminal confirmation.`
        : `Revoked access in ZKBio CVSecurity for PIN ${pin} (${eligibility.message}). Device delivery pending terminal confirmation.`;

    const entry: GateSyncHistoryEntry = {
      id: `gsync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId: params.member.id,
      memberCode: params.member.memberCode,
      syncVersion,
      initiatedByName: params.requestedByName,
      initiatedByRole: params.requestedByRole,
      action: desiredAction,
      validityStartDate: params.member.startDate,
      validityEndDate: params.member.endDate,
      memberStatusAtSync: params.member.status,
      status: 'synced',
      deviceDeliveryStatus: 'pending_device',
      connectorMode: 'zkbio_api',
      timestamp: kw.isoTimestamp,
      message: msg,
    };

    return {
      ok: true,
      memberId: params.member.id,
      connectorConfigured: true,
      action: desiredAction,
      syncStatus: 'synced',
      deviceDeliveryStatus: 'pending_device',
      syncVersion,
      attemptedAt: kw.isoTimestamp,
      succeededAt: kw.isoTimestamp,
      message: msg,
      historyEntry: entry,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unable to reach ZKBio CVSecurity API';
    const entry: GateSyncHistoryEntry = {
      id: `gsync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId: params.member.id,
      memberCode: params.member.memberCode,
      syncVersion,
      initiatedByName: params.requestedByName,
      initiatedByRole: params.requestedByRole,
      action: desiredAction,
      validityStartDate: params.member.startDate,
      validityEndDate: params.member.endDate,
      memberStatusAtSync: params.member.status,
      status: 'failed',
      deviceDeliveryStatus: 'unknown',
      connectorMode: 'offline',
      timestamp: kw.isoTimestamp,
      message: `ZKBio CVSecurity sync failed: ${errMsg}`,
    };

    return {
      ok: false,
      memberId: params.member.id,
      connectorConfigured: true,
      action: desiredAction,
      syncStatus: 'failed',
      deviceDeliveryStatus: 'unknown',
      syncVersion,
      attemptedAt: kw.isoTimestamp,
      message: entry.message,
      historyEntry: entry,
    };
  } finally {
    clearTimeout(timer);
  }
}
