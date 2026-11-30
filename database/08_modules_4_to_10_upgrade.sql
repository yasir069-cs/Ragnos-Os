-- Ragnos GymOS — Oracle 26ai Schema Upgrade for Modules 4 through 10
-- Idempotent migration script (safe to re-run)

-- Module 4: Read-only Attendance Overview & Replay Deduplication
ALTER TABLE attendance_records ADD (
  source_event_id VARCHAR2(128),
  access_result VARCHAR2(16) DEFAULT 'granted',
  denial_reason VARCHAR2(64),
  member_phone VARCHAR2(32),
  membership_end_date VARCHAR2(16)
);
CREATE UNIQUE INDEX uq_att_source_event ON attendance_records (source_event_id);

-- Module 5: Locker Plans, Zones & Assignment History
CREATE TABLE locker_plans (
  id VARCHAR2(64) PRIMARY KEY,
  name_en VARCHAR2(128) NOT NULL,
  name_ar VARCHAR2(128) NOT NULL,
  duration_days NUMBER(5) NOT NULL,
  fee_kwd NUMBER(10,3) NOT NULL,
  deposit_kwd NUMBER(10,3) DEFAULT 0,
  is_active NUMBER(1) DEFAULT 1 NOT NULL
);

ALTER TABLE lockers ADD (
  zone_name VARCHAR2(64),
  plan_id VARCHAR2(64),
  plan_name_en VARCHAR2(128),
  plan_name_ar VARCHAR2(128),
  receipt_id VARCHAR2(64),
  receipt_number VARCHAR2(32)
);

CREATE TABLE locker_assignments (
  id VARCHAR2(64) PRIMARY KEY,
  locker_id VARCHAR2(64) NOT NULL,
  locker_number VARCHAR2(32) NOT NULL,
  zone_name VARCHAR2(64),
  gender VARCHAR2(16) NOT NULL,
  member_id VARCHAR2(64) NOT NULL,
  member_code VARCHAR2(32) NOT NULL,
  member_name_en VARCHAR2(128) NOT NULL,
  member_name_ar VARCHAR2(128) NOT NULL,
  plan_id VARCHAR2(64),
  plan_name_en VARCHAR2(128),
  plan_name_ar VARCHAR2(128),
  start_date VARCHAR2(16) NOT NULL,
  end_date VARCHAR2(16) NOT NULL,
  fee_kwd NUMBER(10,3) DEFAULT 0,
  discount_kwd NUMBER(10,3) DEFAULT 0,
  paid_kwd NUMBER(10,3) DEFAULT 0,
  payment_method_label_en VARCHAR2(64),
  payment_method_label_ar VARCHAR2(64),
  receipt_id VARCHAR2(64),
  receipt_number VARCHAR2(32),
  action_type VARCHAR2(24) NOT NULL,
  performed_by_name VARCHAR2(128),
  performed_by_role VARCHAR2(32),
  event_timestamp VARCHAR2(40) NOT NULL
);

-- Module 6: Daily Visitors Pass Type & Conversion Linkage
ALTER TABLE daily_visitors ADD (
  pass_type VARCHAR2(24) DEFAULT 'time_based',
  total_visits NUMBER(5),
  used_visits NUMBER(5),
  converted_member_code VARCHAR2(32),
  converted_at VARCHAR2(40),
  conversion_receipt_id VARCHAR2(64)
);

-- Module 7: Configurable Payment Methods & Complimentary Days
CREATE TABLE payment_methods (
  id VARCHAR2(64) PRIMARY KEY,
  code VARCHAR2(64) UNIQUE NOT NULL,
  channel_bucket VARCHAR2(24) NOT NULL,
  name_en VARCHAR2(128) NOT NULL,
  name_ar VARCHAR2(128) NOT NULL,
  is_enabled NUMBER(1) DEFAULT 1 NOT NULL,
  is_archived NUMBER(1) DEFAULT 0 NOT NULL,
  is_built_in NUMBER(1) DEFAULT 0 NOT NULL,
  allowed_roles_json CLOB,
  allowed_user_ids_json CLOB,
  created_at VARCHAR2(40) NOT NULL,
  updated_at VARCHAR2(40)
);

ALTER TABLE receipts ADD (
  payment_method_id VARCHAR2(64),
  payment_method_label_en VARCHAR2(128),
  payment_method_label_ar VARCHAR2(128)
);

ALTER TABLE membership_history ADD (
  complimentary_days NUMBER(5),
  reason VARCHAR2(256),
  idempotency_key VARCHAR2(128)
);

-- Module 9: Immutable Staff Activity Logs (Admin & Owner Only)
CREATE TABLE staff_activity_logs (
  id VARCHAR2(64) PRIMARY KEY,
  event_timestamp VARCHAR2(40) NOT NULL,
  kuwait_date VARCHAR2(16) NOT NULL,
  actor_user_id VARCHAR2(64) NOT NULL,
  actor_username VARCHAR2(128) NOT NULL,
  actor_name_en VARCHAR2(128) NOT NULL,
  actor_name_ar VARCHAR2(128) NOT NULL,
  actor_role VARCHAR2(32) NOT NULL,
  module_name VARCHAR2(64) NOT NULL,
  action_name VARCHAR2(64) NOT NULL,
  target_type VARCHAR2(64) NOT NULL,
  target_id VARCHAR2(64) NOT NULL,
  target_label VARCHAR2(256) NOT NULL,
  result_status VARCHAR2(16) NOT NULL,
  before_summary VARCHAR2(512),
  after_summary VARCHAR2(512),
  details VARCHAR2(512)
);
CREATE INDEX idx_staff_act_date ON staff_activity_logs (kuwait_date DESC, event_timestamp DESC);

-- Module 10: Member Gate Access Sync Tracking
ALTER TABLE members ADD (
  remaining_visits NUMBER(5),
  source_visitor_id VARCHAR2(64),
  gate_sync_status VARCHAR2(16) DEFAULT 'pending',
  gate_sync_version NUMBER(10) DEFAULT 0,
  gate_sync_last_attempt_at VARCHAR2(40),
  gate_sync_last_success_at VARCHAR2(40),
  gate_sync_last_error VARCHAR2(512),
  gate_sync_device_delivery VARCHAR2(32) DEFAULT 'unknown'
);

CREATE TABLE member_gate_sync_logs (
  id VARCHAR2(64) PRIMARY KEY,
  member_id VARCHAR2(64) NOT NULL,
  member_code VARCHAR2(32) NOT NULL,
  sync_version NUMBER(10) NOT NULL,
  initiated_by_name VARCHAR2(128) NOT NULL,
  initiated_by_role VARCHAR2(32) NOT NULL,
  sync_action VARCHAR2(24) NOT NULL,
  validity_start_date VARCHAR2(16) NOT NULL,
  validity_end_date VARCHAR2(16) NOT NULL,
  member_status_at_sync VARCHAR2(24) NOT NULL,
  sync_status VARCHAR2(16) NOT NULL,
  device_delivery_status VARCHAR2(32) NOT NULL,
  connector_mode VARCHAR2(24) NOT NULL,
  event_timestamp VARCHAR2(40) NOT NULL,
  message VARCHAR2(512)
);
