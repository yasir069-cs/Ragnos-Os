import type { Connection } from 'oracledb';
import { paymentMethodConfigSchema, safeJsonParse } from '../security/schemas.ts';
import type { PaymentMethodConfig } from '../../src/types/ragnos.ts';

export async function readPaymentMethods(conn: Connection, lock = false): Promise<PaymentMethodConfig[]> {
  const result = await conn.execute<Record<string, unknown>>(
    lock ? 'SELECT * FROM payment_methods FOR UPDATE' : 'SELECT * FROM payment_methods ORDER BY created_at, id',
  );
  return (result.rows ?? []).flatMap((row) => {
    const parsed = paymentMethodConfigSchema.safeParse({
      id: row.ID, code: row.CODE, channelBucket: row.CHANNEL_BUCKET,
      nameEn: row.NAME_EN, nameAr: row.NAME_AR,
      enabled: Number(row.IS_ENABLED) === 1, archived: Number(row.IS_ARCHIVED) === 1,
      isBuiltIn: Number(row.IS_BUILT_IN) === 1,
      allowedRoles: safeJsonParse(row.ALLOWED_ROLES_JSON, []),
      allowedUserIds: safeJsonParse(row.ALLOWED_USER_IDS_JSON, []),
    });
    return parsed.success ? [{
      ...parsed.data,
      createdAt: String(row.CREATED_AT),
      updatedAt: row.UPDATED_AT ? String(row.UPDATED_AT) : undefined,
    }] : [];
  });
}

export async function writePaymentMethod(conn: Connection, method: PaymentMethodConfig): Promise<void> {
  await conn.execute(
    `MERGE INTO payment_methods dst
     USING (SELECT :id AS id FROM dual) src ON (dst.id = src.id)
     WHEN MATCHED THEN UPDATE SET code = :code, channel_bucket = :channel_bucket,
       name_en = :name_en, name_ar = :name_ar, is_enabled = :enabled, is_archived = :archived,
       allowed_roles_json = :roles, allowed_user_ids_json = :users, updated_at = :updated_at
     WHEN NOT MATCHED THEN INSERT (
       id, code, channel_bucket, name_en, name_ar, is_enabled, is_archived, is_built_in,
       allowed_roles_json, allowed_user_ids_json, created_at, updated_at
     ) VALUES (
       :id, :code, :channel_bucket, :name_en, :name_ar, :enabled, :archived, :built_in,
       :roles, :users, :created_at, :updated_at
     )`,
    {
      id: method.id, code: method.code, channel_bucket: method.channelBucket,
      name_en: method.nameEn, name_ar: method.nameAr, enabled: Number(method.enabled),
      archived: Number(method.archived), built_in: Number(method.isBuiltIn),
      roles: JSON.stringify(method.allowedRoles), users: JSON.stringify(method.allowedUserIds),
      created_at: method.createdAt, updated_at: method.updatedAt ?? null,
    },
  );
}
