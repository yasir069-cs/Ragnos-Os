-- Run only as part of a new or migrated installation with an empty payment_methods table.
-- Existing configurations, including archived methods, take precedence.
INSERT ALL
  INTO payment_methods (id, code, channel_bucket, name_en, name_ar, is_enabled, is_archived, is_built_in,
    allowed_roles_json, allowed_user_ids_json, created_at) VALUES ('pm-knet', 'knet', 'knet', 'KNET', 'كي نت', 1, 0, 1, '["master_key","admin","manager","reception","trainer"]', '[]', TO_CHAR(SYSTIMESTAMP, 'YYYY-MM-DD HH24:MI:SS'))
  INTO payment_methods (id, code, channel_bucket, name_en, name_ar, is_enabled, is_archived, is_built_in,
    allowed_roles_json, allowed_user_ids_json, created_at) VALUES ('pm-cash', 'cash', 'cash', 'Cash', 'نقدي (كاش)', 1, 0, 1, '["master_key","admin","manager","reception","trainer"]', '[]', TO_CHAR(SYSTIMESTAMP, 'YYYY-MM-DD HH24:MI:SS'))
  INTO payment_methods (id, code, channel_bucket, name_en, name_ar, is_enabled, is_archived, is_built_in,
    allowed_roles_json, allowed_user_ids_json, created_at) VALUES ('pm-card', 'card', 'card', 'Card', 'بطاقة بنكية', 1, 0, 1, '["master_key","admin","manager","reception","trainer"]', '[]', TO_CHAR(SYSTIMESTAMP, 'YYYY-MM-DD HH24:MI:SS'))
  INTO payment_methods (id, code, channel_bucket, name_en, name_ar, is_enabled, is_archived, is_built_in,
    allowed_roles_json, allowed_user_ids_json, created_at) VALUES ('pm-bank', 'bank_transfer', 'bank_transfer', 'Bank Transfer', 'تحويل بنكي', 1, 0, 1, '["master_key","admin","manager","reception"]', '[]', TO_CHAR(SYSTIMESTAMP, 'YYYY-MM-DD HH24:MI:SS'))
SELECT 1 FROM dual WHERE NOT EXISTS (SELECT 1 FROM payment_methods);

COMMIT;
