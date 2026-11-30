-- ============================================================================
-- Ragnos GymOS — Modules 1, 2 & 3 Oracle Upgrade Migration
-- Target: Stretch Fitness Center (Oracle AI Database 26ai Free / FREEPDB1)
-- Safe to run once on existing installations prior to starting updated backend.
-- Preserves all existing members, plans, receipts, and links.
-- ============================================================================

-- 1. Membership Plans: Support calendar-month vs day-based duration calculations
ALTER TABLE membership_plans ADD (
  duration_unit   VARCHAR2(16 CHAR) DEFAULT 'days' NOT NULL,
  duration_months NUMBER(4)
);

ALTER TABLE membership_plans ADD CONSTRAINT chk_plan_duration_unit
  CHECK (duration_unit IN ('days', 'months'));

-- 2. Members: Track pending gate validity sync when plans/dates change
ALTER TABLE members ADD (
  gate_sync_pending NUMBER(1) DEFAULT 0 NOT NULL
);

ALTER TABLE members ADD CONSTRAINT chk_member_gate_sync_pending
  CHECK (gate_sync_pending IN (0, 1));

-- 3. Receipts: Track payment purpose, linked source entity, and idempotency key
ALTER TABLE receipts ADD (
  purpose          VARCHAR2(32 CHAR),
  linked_entity_id VARCHAR2(64 CHAR),
  idempotency_key  VARCHAR2(120 CHAR)
);

CREATE UNIQUE INDEX idx_receipts_idempotency ON receipts (idempotency_key);
CREATE INDEX idx_receipts_purpose ON receipts (purpose);

-- 4. Permanent Membership Purchase & Upgrade History Ledger
CREATE TABLE membership_history (
  id                  VARCHAR2(64 CHAR)   PRIMARY KEY,
  member_id           VARCHAR2(64 CHAR)   NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  action              VARCHAR2(32 CHAR)   NOT NULL CHECK (action IN ('initial_purchase', 'renewal', 'upgrade', 'plan_change')),
  old_plan_id         VARCHAR2(64 CHAR),
  old_plan_name_en    VARCHAR2(200 CHAR),
  old_plan_name_ar    VARCHAR2(200 CHAR),
  new_plan_id         VARCHAR2(64 CHAR)   NOT NULL,
  new_plan_name_en    VARCHAR2(200 CHAR)  NOT NULL,
  new_plan_name_ar    VARCHAR2(200 CHAR)  NOT NULL,
  old_start_date      VARCHAR2(10 CHAR),
  old_end_date        VARCHAR2(10 CHAR),
  new_start_date      VARCHAR2(10 CHAR)   NOT NULL,
  new_end_date        VARCHAR2(10 CHAR)   NOT NULL,
  duration_label_en   VARCHAR2(160 CHAR)  NOT NULL,
  duration_label_ar   VARCHAR2(160 CHAR)  NOT NULL,
  bonus_days_included NUMBER(5)           DEFAULT 0 NOT NULL,
  gross_kwd           NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  discount_kwd        NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  net_kwd             NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  receipt_id          VARCHAR2(64 CHAR)   REFERENCES receipts(id) ON DELETE SET NULL,
  receipt_number      VARCHAR2(64 CHAR),
  performed_by_name   VARCHAR2(120 CHAR)  NOT NULL,
  performed_by_role   VARCHAR2(32 CHAR)   NOT NULL,
  event_timestamp     VARCHAR2(40 CHAR)   NOT NULL,
  note                VARCHAR2(400 CHAR)
);

CREATE INDEX idx_mem_hist_member ON membership_history (member_id, event_timestamp DESC);

COMMIT;
