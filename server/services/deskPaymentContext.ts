import { initialGymSettings } from '../../src/data/mockData.ts';
import { resolveLiveReceiptSnapshot } from '../../src/lib/branding.ts';
import { canUserUsePaymentMethod } from '../../src/lib/modules4to10.ts';
import type { UserRole } from '../../src/types/ragnos.ts';
import { withConnection } from '../db/oracle.ts';
import { readPaymentMethods } from './paymentMethods.ts';

export async function readDeskPaymentContext(actor: { id: string; role: UserRole }) {
  return withConnection(async (conn) => {
    const row = (await conn.execute<Record<string, unknown>>(
      "SELECT gym_name_en, gym_name_ar, phone, cr_number, tax_rate_percent, max_discount_percent FROM gym_settings WHERE id = 'default'"
    )).rows?.[0];
    const snapshot = resolveLiveReceiptSnapshot(undefined, {
      ...initialGymSettings,
      gymNameEn: String(row?.GYM_NAME_EN ?? initialGymSettings.gymNameEn),
      gymNameAr: String(row?.GYM_NAME_AR ?? initialGymSettings.gymNameAr),
      phone: String(row?.PHONE ?? initialGymSettings.phone),
      crNumber: String(row?.CR_NUMBER ?? initialGymSettings.crNumber),
    });
    return {
      snapshot, methods: (await readPaymentMethods(conn)).filter((entry) => canUserUsePaymentMethod(entry, actor)),
      taxRatePercent: Number(row?.TAX_RATE_PERCENT ?? initialGymSettings.taxRatePercent),
      maxDiscountPercent: Number(row?.MAX_DISCOUNT_PERCENT ?? initialGymSettings.maxDiscountPercent),
    };
  });
}
