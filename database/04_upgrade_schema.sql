-- ============================================================================
-- Ragnos GymOS — Step 4: Idempotent Schema & Numeric ID Upgrade Script
-- Run as: ragnos_app@localhost:1521/FREEPDB1 on an existing Oracle 26ai DB
-- Safely adds new columns and migrates prefixed IDs to sequential numeric IDs
-- while keeping staff_members.staff_code (STF-101...) untouched.
-- ============================================================================

DECLARE
  PROCEDURE exec_ignore(p_sql VARCHAR2) IS
  BEGIN
    EXECUTE IMMEDIATE p_sql;
  EXCEPTION
    WHEN OTHERS THEN
      -- Ignore ORA-01430 (column exists), ORA-02275 (constraint exists), ORA-01451 (not null already)
      IF SQLCODE NOT IN (-1430, -2275, -1451, -2261) THEN
        RAISE;
      END IF;
  END;
BEGIN
  -- 1. Members: referral source tracking
  exec_ignore('ALTER TABLE members ADD (referral_source VARCHAR2(40 CHAR))');
  exec_ignore('ALTER TABLE members ADD (referral_details VARCHAR2(250 CHAR))');

  -- 2. Receipts: split-payment channels, membership period dates, visitor link
  exec_ignore('ALTER TABLE receipts ADD (visitor_id VARCHAR2(64 CHAR))');
  exec_ignore('ALTER TABLE receipts ADD (membership_start_date VARCHAR2(10 CHAR))');
  exec_ignore('ALTER TABLE receipts ADD (membership_end_date VARCHAR2(10 CHAR))');
  exec_ignore('ALTER TABLE receipts ADD (payment_method VARCHAR2(24 CHAR) DEFAULT ''knet'' NOT NULL)');
  exec_ignore('ALTER TABLE receipts ADD (cash_kwd NUMBER(10, 3) DEFAULT 0 NOT NULL)');
  exec_ignore('ALTER TABLE receipts ADD (knet_kwd NUMBER(10, 3) DEFAULT 0 NOT NULL)');
  exec_ignore('ALTER TABLE receipts ADD (card_kwd NUMBER(10, 3) DEFAULT 0 NOT NULL)');
  exec_ignore('ALTER TABLE receipts ADD (bank_transfer_kwd NUMBER(10, 3) DEFAULT 0 NOT NULL)');
  exec_ignore('ALTER TABLE receipts ADD CONSTRAINT fk_receipts_visitor FOREIGN KEY (visitor_id) REFERENCES daily_visitors(id) ON DELETE SET NULL');

  -- 3. Daily Visitors: multi-day plans & linked receipts
  exec_ignore('ALTER TABLE daily_visitors ADD (valid_until_date VARCHAR2(10 CHAR))');
  exec_ignore('ALTER TABLE daily_visitors ADD (pass_plan VARCHAR2(16 CHAR) DEFAULT ''1_day'' NOT NULL)');
  exec_ignore('ALTER TABLE daily_visitors ADD (payment_method VARCHAR2(24 CHAR) DEFAULT ''knet'' NOT NULL)');
  exec_ignore('ALTER TABLE daily_visitors ADD (payment_breakdown_json CLOB)');
  exec_ignore('ALTER TABLE daily_visitors ADD (receipt_id VARCHAR2(64 CHAR))');

  -- 4. Academy Programs: payment method & linked receipt tracking
  exec_ignore('ALTER TABLE academy_programs ADD (payment_method VARCHAR2(24 CHAR) DEFAULT ''knet'' NOT NULL)');
  exec_ignore('ALTER TABLE academy_programs ADD (payment_breakdown_json CLOB)');
  exec_ignore('ALTER TABLE academy_programs ADD (receipt_id VARCHAR2(64 CHAR))');
END;
/

-- 4. Convert legacy prefixed entity codes to pure numeric IDs (Staff IDs untouched)
UPDATE members
   SET member_code = REGEXP_REPLACE(member_code, '[^0-9]', '')
 WHERE REGEXP_LIKE(member_code, '[^0-9]')
   AND LENGTH(REGEXP_REPLACE(member_code, '[^0-9]', '')) > 0;

UPDATE attendance_records
   SET member_code = REGEXP_REPLACE(member_code, '[^0-9]', '')
 WHERE REGEXP_LIKE(member_code, '[^0-9]')
   AND LENGTH(REGEXP_REPLACE(member_code, '[^0-9]', '')) > 0;

UPDATE zkteco_gate_events
   SET member_code = REGEXP_REPLACE(member_code, '[^0-9]', '')
 WHERE member_code IS NOT NULL
   AND REGEXP_LIKE(member_code, '[^0-9]')
   AND LENGTH(REGEXP_REPLACE(member_code, '[^0-9]', '')) > 0;

-- Convert legacy receipt_number (e.g. RGN-2026-0101 -> 10001)
UPDATE receipts
   SET receipt_number = TO_CHAR(10000 + TO_NUMBER(SUBSTR(REGEXP_REPLACE(receipt_number, '[^0-9]', ''), -4)))
 WHERE REGEXP_LIKE(receipt_number, '[^0-9]')
   AND LENGTH(REGEXP_REPLACE(receipt_number, '[^0-9]', '')) > 0;

UPDATE receipts
   SET member_code = REGEXP_REPLACE(member_code, '[^0-9]', '')
 WHERE REGEXP_LIKE(member_code, '[^0-9]')
   AND LENGTH(REGEXP_REPLACE(member_code, '[^0-9]', '')) > 0;

-- Backfill KNET amount on legacy receipts that have all channel columns = 0
UPDATE receipts
   SET knet_kwd = paid_amount_kwd,
       payment_method = 'knet'
 WHERE cash_kwd = 0 AND knet_kwd = 0 AND card_kwd = 0 AND bank_transfer_kwd = 0 AND paid_amount_kwd > 0;

-- Convert legacy visitor_code (e.g. DAY-201 -> 2001)
UPDATE daily_visitors
   SET visitor_code = TO_CHAR(1800 + TO_NUMBER(REGEXP_REPLACE(visitor_code, '[^0-9]', ''))),
       valid_until_date = NVL(valid_until_date, visit_date)
 WHERE REGEXP_LIKE(visitor_code, '[^0-9]')
   AND LENGTH(REGEXP_REPLACE(visitor_code, '[^0-9]', '')) > 0;

-- Convert legacy support tickets (e.g. TKT-2026-101 -> 3001)
UPDATE support_tickets
   SET ticket_number = TO_CHAR(2900 + TO_NUMBER(SUBSTR(REGEXP_REPLACE(ticket_number, '[^0-9]', ''), -3)))
 WHERE REGEXP_LIKE(ticket_number, '[^0-9]')
   AND LENGTH(REGEXP_REPLACE(ticket_number, '[^0-9]', '')) > 0;

-- Convert legacy inventory SKUs (e.g. RGN-PRO-001 -> 4001)
UPDATE inventory_items
   SET sku = TO_CHAR(4000 + TO_NUMBER(REGEXP_REPLACE(sku, '[^0-9]', '')))
 WHERE REGEXP_LIKE(sku, '[^0-9]')
   AND LENGTH(REGEXP_REPLACE(sku, '[^0-9]', '')) > 0;

COMMIT;
