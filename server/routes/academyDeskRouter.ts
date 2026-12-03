import type { Router } from 'express';
import oracledb from 'oracledb';
import { initialGymSettings } from '../../src/data/mockData.ts';
import {
  AcademyDeskError, academyCommandSchema, academyStateForRole, applyAcademyCommand, createAcademyDesk,
  type AcademyDeskState,
} from '../../src/lib/academyDesk.ts';
import { resolveLiveReceiptSnapshot } from '../../src/lib/branding.ts';
import { canUserUsePaymentMethod } from '../../src/lib/modules4to10.ts';
import { withConnection } from '../db/oracle.ts';
import { ApiRouteError, asyncHandler } from '../security/asyncHandler.ts';
import { requireCsrf } from '../security/auth.ts';
import { requireAuth, requireSection } from '../security/rbac.ts';
import { readPaymentMethods } from '../services/paymentMethods.ts';
import { ensureOracleAvailable } from './oracleCoreRouter.ts';

function readDesk(payload: string | null | undefined): AcademyDeskState {
  return payload ? JSON.parse(payload) as AcademyDeskState : createAcademyDesk();
}

export function registerAcademyDeskRoutes(router: Router) {
  router.get('/academy-desk', requireAuth, requireSection('academy'), asyncHandler(async (req, res) => {
    if (!ensureOracleAvailable(res)) return;
    const row = await withConnection(async (conn) => (await conn.execute<{ PAYLOAD: string | null }>(
      "SELECT payload FROM academy_desk WHERE id = 'default'"
    )).rows?.[0]);
    if (!row) throw new ApiRouteError(503, 'ACADEMY_SCHEMA_UNAVAILABLE', 'Academy storage is not ready.');
    res.json({ ok: true, data: academyStateForRole(readDesk(row.PAYLOAD), req.authUser!.role) });
  }));

  router.post('/academy-desk', requireAuth, requireCsrf, requireSection('academy'), asyncHandler(async (req, res) => {
    const parsed = academyCommandSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Check the required Academy fields.' });
      return;
    }
    if (!ensureOracleAvailable(res)) return;
    const actor = req.authUser!;
    try {
      const result = await withConnection(async (conn) => {
        const row = (await conn.execute<{ PAYLOAD: string | null }>(
          "SELECT payload FROM academy_desk WHERE id = 'default' FOR UPDATE"
        )).rows?.[0];
        if (!row) throw new ApiRouteError(503, 'ACADEMY_SCHEMA_UNAVAILABLE', 'Academy storage is not ready.');
        const state = readDesk(row.PAYLOAD);
        const forPurchase = parsed.data.type === 'purchase';
        const gym = forPurchase ? (await conn.execute<Record<string, unknown>>(
          "SELECT gym_name_en, gym_name_ar, phone, cr_number, tax_rate_percent, max_discount_percent FROM gym_settings WHERE id = 'default'"
        )).rows?.[0] : undefined;
        const methods = forPurchase ? (await readPaymentMethods(conn)).filter((method) => canUserUsePaymentMethod(method, actor)) : [];
        const snapshot = resolveLiveReceiptSnapshot(undefined, {
          ...initialGymSettings,
          gymNameEn: String(gym?.GYM_NAME_EN ?? initialGymSettings.gymNameEn),
          gymNameAr: String(gym?.GYM_NAME_AR ?? initialGymSettings.gymNameAr),
          phone: String(gym?.PHONE ?? initialGymSettings.phone),
          crNumber: String(gym?.CR_NUMBER ?? initialGymSettings.crNumber),
        });
        const updated = applyAcademyCommand(state, parsed.data, {
          now: new Date().toISOString(), actor: { id: actor.id, role: actor.role, name: actor.fullNameEn },
          methods, snapshot,
          taxRatePercent: Number(gym?.TAX_RATE_PERCENT ?? initialGymSettings.taxRatePercent),
          maxDiscountPercent: Number(gym?.MAX_DISCOUNT_PERCENT ?? initialGymSettings.maxDiscountPercent),
        });
        if (updated.state !== state) {
          await conn.execute(
            "UPDATE academy_desk SET payload = :payload, updated_at = SYSTIMESTAMP WHERE id = 'default'",
            { payload: { val: JSON.stringify(updated.state), type: oracledb.CLOB } }
          );
        }
        await conn.commit();
        return updated;
      });
      res.json({ ok: true, data: { ...result, state: academyStateForRole(result.state, actor.role) } });
    } catch (error) {
      if (!(error instanceof AcademyDeskError)) throw error;
      res.status(409).json({ ok: false, error: 'ACADEMY_ACTION_REJECTED', message: error.message });
    }
  }));
}
