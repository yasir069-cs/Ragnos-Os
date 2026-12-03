import type { Router } from 'express';
import oracledb from 'oracledb';
import { initialGymSettings } from '../../src/data/mockData.ts';
import {
  AcademyDeskError, academyCommandSchema, academyStateForRole, applyAcademyCommand, createAcademyDesk, migrateAcademyDesk,
  type AcademyDeskState,
} from '../../src/lib/academyDesk.ts';
import { resolveLiveReceiptSnapshot } from '../../src/lib/branding.ts';
import { withConnection } from '../db/oracle.ts';
import { withOperationsConnection } from '../db/operationsOracle.ts';
import { readDeskPaymentContext } from '../services/deskPaymentContext.ts';
import { ApiRouteError, asyncHandler } from '../security/asyncHandler.ts';
import { requireCsrf } from '../security/auth.ts';
import { requireAuth, requireSection } from '../security/rbac.ts';

async function readDesk(payload: string | null): Promise<AcademyDeskState> {
  if (payload) return migrateAcademyDesk(JSON.parse(payload) as AcademyDeskState);
  // Copy the previous Academy workspace on its first Operations write. The gym copy is read-only.
  try {
    const legacy = await withConnection(async (conn) => (await conn.execute<{ PAYLOAD: string | null }>(
      "SELECT payload FROM academy_desk WHERE id = 'default'"
    )).rows?.[0]?.PAYLOAD);
    return legacy ? migrateAcademyDesk(JSON.parse(legacy) as AcademyDeskState) : createAcademyDesk();
  } catch (error) {
    if ((error as { errorNum?: number }).errorNum !== 942) throw error;
    return createAcademyDesk();
  }
}

export function registerAcademyDeskRoutes(router: Router) {
  router.get('/academy-desk', requireAuth, requireSection('academy'), asyncHandler(async (req, res) => {
    const row = await withOperationsConnection(async (conn) => (await conn.execute<{ PAYLOAD: string | null }>(
      "SELECT payload FROM operations_desk WHERE id = 'academy'"
    )).rows?.[0]);
    if (!row) throw new ApiRouteError(503, 'ACADEMY_SCHEMA_UNAVAILABLE', 'Academy storage is not ready.');
    res.json({ ok: true, data: academyStateForRole(await readDesk(row.PAYLOAD), req.authUser!.role) });
  }));

  router.post('/academy-desk', requireAuth, requireCsrf, requireSection('academy'), asyncHandler(async (req, res) => {
    const parsed = academyCommandSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Check the required Academy fields.' });
      return;
    }
    const actor = req.authUser!;
    const payment = parsed.data.type === 'purchase' ? await readDeskPaymentContext(actor) : {
      methods: [], snapshot: resolveLiveReceiptSnapshot(undefined, initialGymSettings), taxRatePercent: 0, maxDiscountPercent: 0,
    };
    try {
      const result = await withOperationsConnection(async (conn) => {
        const row = (await conn.execute<{ PAYLOAD: string | null }>(
          "SELECT payload FROM operations_desk WHERE id = 'academy' FOR UPDATE"
        )).rows?.[0];
        if (!row) throw new ApiRouteError(503, 'ACADEMY_SCHEMA_UNAVAILABLE', 'Academy storage is not ready.');
        const state = await readDesk(row.PAYLOAD);
        const updated = applyAcademyCommand(state, parsed.data, {
          ...payment, now: new Date().toISOString(), actor: { id: actor.id, role: actor.role, name: actor.fullNameEn },
        });
        if (updated.state !== state) {
          await conn.execute(
            "UPDATE operations_desk SET payload = :payload, updated_at = SYSTIMESTAMP WHERE id = 'academy'",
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
