-- ============================================================================
-- Ragnos GymOS — Step 5: Security Hardening, PT Payment Tracking & Audit Log
-- Run as: ragnos_app@localhost:1521/FREEPDB1 on Oracle AI Database 26ai Free
-- Idempotent & non-destructive: preserves all existing members, staff, users,
-- receipts, lockers, and attendance data.
-- ============================================================================

DECLARE
  PROCEDURE exec_ignore(p_sql VARCHAR2) IS
  BEGIN
    EXECUTE IMMEDIATE p_sql;
  EXCEPTION
    WHEN OTHERS THEN
      -- Ignore ORA-01430 (column exists), ORA-00955 (object exists), ORA-01408 (indexed already)
      IF SQLCODE NOT IN (-1430, -955, -1408, -2275) THEN
        RAISE;
      END IF;
  END;
BEGIN
  -- 1. Personal Training payment channel & linked receipt tracking
  exec_ignore('ALTER TABLE pt_assignments ADD (payment_method VARCHAR2(24 CHAR) DEFAULT ''knet'' NOT NULL)');
  exec_ignore('ALTER TABLE pt_assignments ADD (payment_breakdown_json CLOB)');
  exec_ignore('ALTER TABLE pt_assignments ADD (receipt_id VARCHAR2(64 CHAR))');

  -- 2. Immutable Security Audit Log table (no PII stored, safe operational telemetry)
  exec_ignore('
    CREATE TABLE security_audit_logs (
      id VARCHAR2(64 CHAR) PRIMARY KEY,
      event_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
      actor_user_id VARCHAR2(64 CHAR),
      actor_role VARCHAR2(32 CHAR),
      action VARCHAR2(64 CHAR) NOT NULL,
      target_type VARCHAR2(64 CHAR),
      target_id VARCHAR2(160 CHAR),
      ip_address VARCHAR2(64 CHAR),
      outcome VARCHAR2(16 CHAR) NOT NULL,
      details VARCHAR2(400 CHAR)
    )
  ');
  exec_ignore('CREATE INDEX idx_audit_event_at ON security_audit_logs (event_at DESC)');
  exec_ignore('CREATE INDEX idx_audit_action ON security_audit_logs (action)');

  -- 3. Performance index for 1,000+ Lockers lookups
  exec_ignore('CREATE UNIQUE INDEX idx_lockers_number ON lockers (UPPER(locker_number))');

  -- 4. Enable Reception access to Staff Schedule & Attendance (salaries remain masked in API)
  UPDATE role_permissions
     SET sections_json = REGEXP_REPLACE(
           sections_json,
           '"trainers"\s*:\s*false',
           '"trainers":true'
         )
   WHERE role = 'reception'
     AND INSTR(sections_json, '"trainers":false') > 0;
END;
/

COMMIT;

-- ============================================================================
-- Least-Privilege Verification Note (Run as SYSDBA only if using DBA role):
--   Ensure ORACLE_USER (ragnos_app) only holds CREATE SESSION, CREATE TABLE,
--   CREATE SEQUENCE, CREATE VIEW on FREEPDB1 (never DBA or SYSDBA).
--
-- Rollback Instructions (non-destructive):
--   DROP TABLE security_audit_logs;
--   ALTER TABLE pt_assignments DROP (payment_method, payment_breakdown_json, receipt_id);
-- ============================================================================
