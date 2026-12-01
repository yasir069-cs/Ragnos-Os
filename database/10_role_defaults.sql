-- Insert only missing role rows. Existing club overrides take precedence.

MERGE INTO role_permissions dst
USING (
  SELECT 'master_key' AS role_key, '{"dashboard":true,"members":true,"plans":true,"billing":true,"attendance":true,"personal_training":true,"lockers":true,"academy":true,"visitors":true,"trainers":true,"inventory":true,"reports":true,"activity_logs":true,"settings":true,"support":true}' AS sections_json FROM dual
) src
ON (dst.role = src.role_key)
WHEN NOT MATCHED THEN INSERT (
  role, sections_json, can_view_revenue, can_view_unmasked_civil_id,
  can_view_financial_notifs, can_view_stock_alerts
) VALUES (src.role_key, src.sections_json, 1, 1, 1, 1);

MERGE INTO role_permissions dst
USING (
  SELECT 'admin' AS role_key, '{"dashboard":true,"members":true,"plans":true,"billing":true,"attendance":true,"personal_training":true,"lockers":true,"academy":true,"visitors":true,"trainers":true,"inventory":true,"reports":true,"activity_logs":true,"settings":true,"support":true}' AS sections_json FROM dual
) src
ON (dst.role = src.role_key)
WHEN NOT MATCHED THEN INSERT (
  role, sections_json, can_view_revenue, can_view_unmasked_civil_id,
  can_view_financial_notifs, can_view_stock_alerts
) VALUES (src.role_key, src.sections_json, 1, 1, 1, 1);

MERGE INTO role_permissions dst
USING (
  SELECT 'manager' AS role_key, '{"dashboard":true,"members":true,"plans":true,"billing":true,"attendance":true,"personal_training":true,"lockers":true,"academy":true,"visitors":true,"trainers":true,"inventory":true,"reports":true,"settings":false,"support":true}' AS sections_json FROM dual
) src
ON (dst.role = src.role_key)
WHEN NOT MATCHED THEN INSERT (
  role, sections_json, can_view_revenue, can_view_unmasked_civil_id,
  can_view_financial_notifs, can_view_stock_alerts
) VALUES (src.role_key, src.sections_json, 1, 0, 1, 1);

MERGE INTO role_permissions dst
USING (
  SELECT 'reception' AS role_key, '{"dashboard":true,"members":true,"plans":true,"billing":true,"attendance":true,"personal_training":true,"lockers":true,"academy":true,"visitors":true,"trainers":false,"inventory":true,"reports":false,"settings":false,"support":true}' AS sections_json FROM dual
) src
ON (dst.role = src.role_key)
WHEN NOT MATCHED THEN INSERT (
  role, sections_json, can_view_revenue, can_view_unmasked_civil_id,
  can_view_financial_notifs, can_view_stock_alerts
) VALUES (src.role_key, src.sections_json, 0, 0, 0, 1);

MERGE INTO role_permissions dst
USING (
  SELECT 'trainer' AS role_key, '{"dashboard":true,"members":true,"plans":false,"billing":false,"attendance":true,"personal_training":true,"lockers":false,"academy":true,"visitors":false,"trainers":true,"inventory":false,"reports":false,"settings":false,"support":true}' AS sections_json FROM dual
) src
ON (dst.role = src.role_key)
WHEN NOT MATCHED THEN INSERT (
  role, sections_json, can_view_revenue, can_view_unmasked_civil_id,
  can_view_financial_notifs, can_view_stock_alerts
) VALUES (src.role_key, src.sections_json, 0, 0, 0, 0);

COMMIT;
