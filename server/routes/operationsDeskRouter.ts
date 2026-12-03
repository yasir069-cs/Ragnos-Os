import type { Router } from 'express';
import oracledb from 'oracledb';
import {
  createOperationsDesk, migrateOperationsDesk, operationsCommandSchema, OperationsDeskError, operationsStateForRole, updateOperationsDesk,
  type DeskCustomerFields, type OperationsDesk, type OperationsDeskId,
} from '../../src/lib/operationsDesk.ts';
import { withConnection } from '../db/oracle.ts';
import { withOperationsConnection } from '../db/operationsOracle.ts';
import { ApiRouteError, asyncHandler } from '../security/asyncHandler.ts';
import { requireCsrf } from '../security/auth.ts';
import { requireAuth, requireSection } from '../security/rbac.ts';
import { readDeskPaymentContext } from '../services/deskPaymentContext.ts';
import { initialGymSettings } from '../../src/data/mockData.ts';
import { resolveLiveReceiptSnapshot } from '../../src/lib/branding.ts';

export async function recoverDeskCustomer(key: OperationsDeskId, id: string): Promise<DeskCustomerFields | undefined> {
  const sql = key === 'visitors'
    ? 'SELECT full_name_en AS name_en, full_name_ar AS name_ar, phone, gender FROM daily_visitors WHERE id = :id'
    : "SELECT walk_in_name_en AS name_en, walk_in_name_ar AS name_ar, walk_in_phone AS phone, walk_in_dob AS dob FROM pt_assignments WHERE id = :id AND client_type = 'non_member'";
  return withConnection(async (conn) => {
    const row = (await conn.execute<Record<string, unknown>>(sql, { id })).rows?.[0];
    if (!row) return undefined;
    return {
      nameEn: String(row.NAME_EN ?? ''), nameAr: String(row.NAME_AR ?? ''), phone: String(row.PHONE ?? ''),
      dob: row.DOB ? String(row.DOB) : undefined, gender: row.GENDER === 'women' ? 'women' : 'men', address: '',
    };
  });
}

function stateFromRow(row: { PAYLOAD: string | null } | undefined, key: OperationsDeskId) {
  if (!row) throw new ApiRouteError(503, 'OPERATIONS_SCHEMA_UNAVAILABLE', 'Operations storage is not ready.');
  return row.PAYLOAD ? migrateOperationsDesk(key, JSON.parse(row.PAYLOAD) as OperationsDesk) : createOperationsDesk(key);
}

export function registerOperationsDeskRoutes(router: Router) {
  for (const key of ['pt', 'visitors'] as const) {
    const section = key === 'pt' ? 'personal_training' : 'visitors';
    const path = `/operations-desk/${key}`;
    router.get(path, requireAuth, requireSection(section), asyncHandler(async (req, res) => {
      const row = await withOperationsConnection(async (conn) => (await conn.execute<{ PAYLOAD: string | null }>(
        'SELECT payload FROM operations_desk WHERE id = :id', { id: key }
      )).rows?.[0]);
      res.json({ ok: true, data: operationsStateForRole(stateFromRow(row, key), req.authUser!.role, key) });
    }));
    router.post(path, requireAuth, requireCsrf, requireSection(section), asyncHandler(async (req, res) => {
      const parsed = operationsCommandSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, message: 'Check the required fields.' });
        return;
      }
      const actor = req.authUser!;
      let command = parsed.data;
      if (actor.role === 'trainer' && (key !== 'pt' || command.type !== 'entry')) {
        throw new ApiRouteError(403, 'FORBIDDEN', 'Front-desk access is required.');
      }
      if (command.type === 'convert') {
        const id = command.memberId;
        const member = await withConnection(async (conn) => (await conn.execute<{ MEMBER_CODE: string }>(
          'SELECT member_code FROM members WHERE id = :id', { id }
        )).rows?.[0]);
        if (key !== 'visitors' || !member) throw new ApiRouteError(404, 'MEMBER_NOT_FOUND', 'Gym member was not found.');
        command = { ...command, memberCode: String(member.MEMBER_CODE) };
      }
      const legacy = command.type === 'recover' ? await recoverDeskCustomer(key, command.id) : undefined;
      const payment = command.type === 'charge' ? await readDeskPaymentContext(actor) : {
        snapshot: resolveLiveReceiptSnapshot(undefined, initialGymSettings),
        methods: [], taxRatePercent: 0, maxDiscountPercent: 0,
      };
      try {
        const updated = await withOperationsConnection(async (conn) => {
          const row = (await conn.execute<{ PAYLOAD: string | null }>(
            'SELECT payload FROM operations_desk WHERE id = :id FOR UPDATE', { id: key }
          )).rows?.[0];
          const state = stateFromRow(row, key);
          const result = updateOperationsDesk(key, state, command, {
            ...payment, legacy, now: new Date().toISOString(), actor: { id: actor.id, name: actor.fullNameEn, role: actor.role },
          });
          if (result.state !== state) {
            await conn.execute('UPDATE operations_desk SET payload = :payload, updated_at = SYSTIMESTAMP WHERE id = :id', {
              id: key, payload: { val: JSON.stringify(result.state), type: oracledb.CLOB },
            });
          }
          await conn.commit();
          return result;
        });
        res.json({ ok: true, data: { ...updated, state: operationsStateForRole(updated.state, actor.role, key) } });
      } catch (error) {
        if (!(error instanceof OperationsDeskError)) throw error;
        res.status(409).json({ ok: false, error: 'DESK_ACTION_REJECTED', message: error.message });
      }
    }));
  }
}
