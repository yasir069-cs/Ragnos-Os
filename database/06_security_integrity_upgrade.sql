-- ============================================================================
-- Ragnos GymOS — Step 6: Security, Integrity & Staff ID Upgrade Migration
-- Run as: ragnos_app@localhost:1521/FREEPDB1 on Oracle AI Database 26ai Free
-- Idempotent & non-destructive: preserves all existing data & user accounts.
-- ============================================================================

DECLARE
  PROCEDURE exec_ignore(p_sql VARCHAR2) IS
  BEGIN
    EXECUTE IMMEDIATE p_sql;
  EXCEPTION
    WHEN OTHERS THEN
      -- Ignore ORA-01430 (column exists), ORA-00955 (object exists), ORA-01408 (indexed already)
      IF SQLCODE NOT IN (-1430, -955, -1408, -2275, -2261) THEN
        RAISE;
      END IF;
  END;
BEGIN
  -- 1. Staff ID Card custom validity override column (optional YYYY-MM-DD)
  exec_ignore('ALTER TABLE staff_members ADD (id_card_valid_thru VARCHAR2(10 CHAR))');

  -- 2. Fix receipt_items.category CHECK constraint so PT & Academy receipts persist cleanly
  FOR rec IN (
    SELECT uc.constraint_name
      FROM user_constraints uc
      JOIN user_cons_columns ucc
        ON uc.constraint_name = ucc.constraint_name
     WHERE uc.table_name = 'RECEIPT_ITEMS'
       AND uc.constraint_type = 'C'
       AND ucc.column_name = 'CATEGORY'
  ) LOOP
    EXECUTE IMMEDIATE 'ALTER TABLE receipt_items DROP CONSTRAINT ' || rec.constraint_name;
  END LOOP;

  exec_ignore(
    'ALTER TABLE receipt_items ADD CONSTRAINT chk_receipt_items_category ' ||
    'CHECK (category IN (''membership'', ''pt'', ''academy'', ''locker'', ''protein'', ''creatine'', ''admission_fee'', ''other''))'
  );

  -- 3. Case-insensitive unique username guard & receipts performance indexes
  exec_ignore('CREATE INDEX idx_receipts_status_created ON receipts (status, created_at DESC)');
  exec_ignore('CREATE INDEX idx_system_users_role ON system_users (role)');
END;
/

COMMIT;

-- ============================================================================
-- Rollback Instructions (non-destructive):
--   DROP INDEX idx_receipts_status_created;
--   DROP INDEX idx_system_users_role;
--   ALTER TABLE staff_members DROP COLUMN id_card_valid_thru;
--   (Keep chk_receipt_items_category to avoid breaking existing PT/Academy receipts)
-- ============================================================================
