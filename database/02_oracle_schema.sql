-- ============================================================================
-- Ragnos GymOS — Step 2: Complete Oracle AI Database 26ai Relational Schema
-- Run as: ragnos_app@localhost:1521/FREEPDB1
-- Currency Precision: KWD NUMBER(10, 3) (Kuwaiti Dinar 3 decimal places)
-- Text Semantics: VARCHAR2(... CHAR) for full Arabic + English UTF-8 support
-- ============================================================================

-- 1. Gym Profile & Branding Settings
CREATE TABLE gym_settings (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  gym_name_en              VARCHAR2(200 CHAR)  NOT NULL,
  gym_name_ar              VARCHAR2(200 CHAR)  NOT NULL,
  tagline_en               VARCHAR2(300 CHAR),
  tagline_ar               VARCHAR2(300 CHAR),
  logo_url                 VARCHAR2(500 CHAR)  NOT NULL,
  logo_backdrop            VARCHAR2(16 CHAR)   DEFAULT 'dark' CHECK (logo_backdrop IN ('dark', 'light')),
  address_en               VARCHAR2(300 CHAR),
  address_ar               VARCHAR2(300 CHAR),
  phone                    VARCHAR2(40 CHAR),
  email                    VARCHAR2(120 CHAR),
  website                  VARCHAR2(200 CHAR),
  instagram                VARCHAR2(120 CHAR),
  operating_hours_en       VARCHAR2(200 CHAR),
  operating_hours_ar       VARCHAR2(200 CHAR),
  cr_number                VARCHAR2(80 CHAR),
  terms_en                 CLOB,
  terms_ar                 CLOB,
  signature_name           VARCHAR2(160 CHAR),
  stamp_label              VARCHAR2(160 CHAR),
  show_stamp               NUMBER(1)           DEFAULT 1 NOT NULL CHECK (show_stamp IN (0, 1)),
  receipt_footer_en        VARCHAR2(400 CHAR),
  receipt_footer_ar        VARCHAR2(400 CHAR),
  receipt_prefix           VARCHAR2(32 CHAR)   DEFAULT 'RGN-2026' NOT NULL,
  primary_color            VARCHAR2(16 CHAR)   DEFAULT '#00D9F5' NOT NULL,
  accent_color             VARCHAR2(16 CHAR)   DEFAULT '#FF6B2C' NOT NULL,
  default_receipt_format   VARCHAR2(8 CHAR)    DEFAULT 'A4' CHECK (default_receipt_format IN ('A4', '80mm')),
  tax_rate_percent         NUMBER(5, 2)        DEFAULT 0 NOT NULL,
  rounding_decimals        NUMBER(1)           DEFAULT 3 NOT NULL,
  max_discount_percent     NUMBER(5, 2)        DEFAULT 15 NOT NULL,
  ramadan_mode_enabled     NUMBER(1)           DEFAULT 0 NOT NULL CHECK (ramadan_mode_enabled IN (0, 1)),
  ramadan_hours_en         VARCHAR2(250 CHAR),
  ramadan_hours_ar         VARCHAR2(250 CHAR),
  updated_at               TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);

-- 2. System Users & PBKDF2 Authentication Credentials
CREATE TABLE system_users (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  username                 VARCHAR2(120 CHAR)  NOT NULL UNIQUE,
  full_name_en             VARCHAR2(180 CHAR)  NOT NULL,
  full_name_ar             VARCHAR2(180 CHAR)  NOT NULL,
  phone                    VARCHAR2(40 CHAR),
  password_hash            VARCHAR2(256 CHAR)  NOT NULL,
  password_salt            VARCHAR2(128 CHAR)  NOT NULL,
  iterations               NUMBER(8)           DEFAULT 600000 NOT NULL,
  role                     VARCHAR2(32 CHAR)   NOT NULL CHECK (role IN ('master_key', 'admin', 'manager', 'reception', 'trainer')),
  is_active                NUMBER(1)           DEFAULT 1 NOT NULL CHECK (is_active IN (0, 1)),
  last_login               VARCHAR2(40 CHAR),
  created_at               TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);

-- 3. Role Permissions Matrix
CREATE TABLE role_permissions (
  role                          VARCHAR2(32 CHAR) PRIMARY KEY CHECK (role IN ('master_key', 'admin', 'manager', 'reception', 'trainer')),
  sections_json                 CLOB              NOT NULL,
  can_view_revenue              NUMBER(1)         DEFAULT 0 NOT NULL CHECK (can_view_revenue IN (0, 1)),
  can_view_unmasked_civil_id    NUMBER(1)         DEFAULT 0 NOT NULL CHECK (can_view_unmasked_civil_id IN (0, 1)),
  can_view_financial_notifs     NUMBER(1)         DEFAULT 0 NOT NULL CHECK (can_view_financial_notifs IN (0, 1)),
  can_view_stock_alerts         NUMBER(1)         DEFAULT 0 NOT NULL CHECK (can_view_stock_alerts IN (0, 1)),
  updated_at                    TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);

-- 4. Staff & Trainers
CREATE TABLE staff_members (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  staff_code               VARCHAR2(40 CHAR)   NOT NULL UNIQUE,
  full_name_en             VARCHAR2(180 CHAR)  NOT NULL,
  full_name_ar             VARCHAR2(180 CHAR)  NOT NULL,
  role                     VARCHAR2(32 CHAR)   NOT NULL CHECK (role IN ('Senior Coach', 'Trainer', 'Reception', 'Manager')),
  specialty_en             VARCHAR2(250 CHAR)  NOT NULL,
  specialty_ar             VARCHAR2(250 CHAR)  NOT NULL,
  phone                    VARCHAR2(40 CHAR)   NOT NULL,
  email                    VARCHAR2(120 CHAR),
  civil_id                 VARCHAR2(20 CHAR),
  dob                      VARCHAR2(10 CHAR),
  hire_date                VARCHAR2(10 CHAR)   NOT NULL,
  id_card_valid_thru       VARCHAR2(10 CHAR),
  nationality              VARCHAR2(80 CHAR)   NOT NULL,
  address                  VARCHAR2(300 CHAR),
  emergency_contact        VARCHAR2(40 CHAR)   NOT NULL,
  salary_kwd               NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  shift_type               VARCHAR2(16 CHAR)   DEFAULT 'day' CHECK (shift_type IN ('day', 'night')),
  shift_en                 VARCHAR2(120 CHAR),
  shift_ar                 VARCHAR2(120 CHAR),
  prayer_break_time        VARCHAR2(160 CHAR),
  meal_break_time          VARCHAR2(160 CHAR),
  gender_assignment        VARCHAR2(16 CHAR)   DEFAULT 'both' CHECK (gender_assignment IN ('both', 'men', 'women')),
  status                   VARCHAR2(16 CHAR)   DEFAULT 'active' CHECK (status IN ('active', 'on_leave', 'inactive')),
  photo_url                CLOB,
  created_at               TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);

-- 5. Membership Plans
CREATE TABLE membership_plans (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  name_en                  VARCHAR2(200 CHAR)  NOT NULL,
  name_ar                  VARCHAR2(200 CHAR)  NOT NULL,
  duration_days            NUMBER(5)           NOT NULL,
  duration_unit            VARCHAR2(16 CHAR)   DEFAULT 'days' NOT NULL CHECK (duration_unit IN ('days', 'months')),
  duration_months          NUMBER(4),
  bonus_days               NUMBER(5)           DEFAULT 0 NOT NULL,
  offer_category           VARCHAR2(32 CHAR)   DEFAULT 'standard' CHECK (offer_category IN ('standard', 'special_offer', 'male_offer')),
  badge_en                 VARCHAR2(80 CHAR),
  badge_ar                 VARCHAR2(80 CHAR),
  price_kwd                NUMBER(10, 3)       NOT NULL,
  freeze_days_allowed      NUMBER(4)           DEFAULT 0 NOT NULL,
  features_en_json         CLOB                NOT NULL,
  features_ar_json         CLOB                NOT NULL,
  gender_eligibility       VARCHAR2(16 CHAR)   DEFAULT 'both' CHECK (gender_eligibility IN ('both', 'men', 'women')),
  is_active                NUMBER(1)           DEFAULT 1 NOT NULL CHECK (is_active IN (0, 1)),
  is_vip                   NUMBER(1)           DEFAULT 0 NOT NULL CHECK (is_vip IN (0, 1)),
  created_at               TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);

-- 6. Gym Members (Indexed for < 1s ZKTeco Gate Lookups)
CREATE TABLE members (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  member_code              VARCHAR2(40 CHAR)   NOT NULL UNIQUE,
  full_name_en             VARCHAR2(180 CHAR)  NOT NULL,
  full_name_ar             VARCHAR2(180 CHAR)  NOT NULL,
  phone                    VARCHAR2(40 CHAR)   NOT NULL,
  civil_id                 VARCHAR2(20 CHAR),
  civil_id_photo_url       CLOB,
  dob                      VARCHAR2(10 CHAR),
  occupation               VARCHAR2(120 CHAR),
  address                  VARCHAR2(300 CHAR)  NOT NULL,
  nationality              VARCHAR2(80 CHAR)   NOT NULL,
  gender                   VARCHAR2(10 CHAR)   NOT NULL CHECK (gender IN ('men', 'women')),
  emergency_contact        VARCHAR2(40 CHAR)   NOT NULL,
  photo_url                CLOB,
  plan_id                  VARCHAR2(64 CHAR)   NOT NULL REFERENCES membership_plans(id),
  start_date               VARCHAR2(10 CHAR)   NOT NULL,
  end_date                 VARCHAR2(10 CHAR)   NOT NULL,
  status                   VARCHAR2(16 CHAR)   DEFAULT 'active' NOT NULL CHECK (status IN ('active', 'expired', 'frozen', 'cancelled')),
  freeze_days_used         NUMBER(4)           DEFAULT 0 NOT NULL,
  frozen_at                VARCHAR2(10 CHAR),
  assigned_trainer_id      VARCHAR2(64 CHAR)   REFERENCES staff_members(id) ON DELETE SET NULL,
  zkteco_pin               VARCHAR2(32 CHAR)   UNIQUE,
  face_enrolled            NUMBER(1)           DEFAULT 0 NOT NULL CHECK (face_enrolled IN (0, 1)),
  face_enrolled_at         VARCHAR2(40 CHAR),
  referral_source          VARCHAR2(40 CHAR),
  referral_details         VARCHAR2(250 CHAR),
  gate_sync_pending        NUMBER(1)           DEFAULT 0 NOT NULL CHECK (gate_sync_pending IN (0, 1)),
  created_at               VARCHAR2(40 CHAR)   NOT NULL
);

CREATE INDEX idx_members_zkteco_pin ON members (zkteco_pin);
CREATE INDEX idx_members_status_end ON members (status, end_date);
CREATE INDEX idx_members_phone      ON members (phone);

-- 7. ZKTeco Gate Devices
CREATE TABLE zkteco_devices (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  name_en                  VARCHAR2(160 CHAR)  NOT NULL,
  name_ar                  VARCHAR2(160 CHAR)  NOT NULL,
  serial_number            VARCHAR2(64 CHAR)   NOT NULL UNIQUE,
  model                    VARCHAR2(120 CHAR)  NOT NULL,
  ip_address               VARCHAR2(45 CHAR)   NOT NULL,
  port                     NUMBER(5)           DEFAULT 4370 NOT NULL,
  protocol                 VARCHAR2(32 CHAR)   DEFAULT 'adms_push' CHECK (protocol IN ('adms_push', 'biotime_api', 'tcp_sdk')),
  section                  VARCHAR2(16 CHAR)   DEFAULT 'both' CHECK (section IN ('both', 'men', 'women')),
  direction                VARCHAR2(16 CHAR)   DEFAULT 'both' CHECK (direction IN ('both', 'entry', 'exit')),
  relay_duration_sec       NUMBER(3)           DEFAULT 3 NOT NULL,
  max_verify_ms            NUMBER(5)           DEFAULT 1000 NOT NULL,
  min_confidence_percent   NUMBER(5, 2)        DEFAULT 85 NOT NULL,
  allow_reentry_same_day   NUMBER(1)           DEFAULT 1 NOT NULL CHECK (allow_reentry_same_day IN (0, 1)),
  status                   VARCHAR2(16 CHAR)   DEFAULT 'online' CHECK (status IN ('online', 'offline', 'syncing')),
  last_heartbeat           VARCHAR2(40 CHAR),
  last_sync_at             VARCHAR2(40 CHAR),
  enrolled_count           NUMBER(6)           DEFAULT 0 NOT NULL
);

-- 8. Member Attendance (Manual Desk + ZKTeco Check-In / Check-Out)
CREATE TABLE attendance_records (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  member_id                VARCHAR2(64 CHAR)   NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  member_code              VARCHAR2(40 CHAR)   NOT NULL,
  member_name_en           VARCHAR2(180 CHAR)  NOT NULL,
  member_name_ar           VARCHAR2(180 CHAR)  NOT NULL,
  gender                   VARCHAR2(10 CHAR)   NOT NULL CHECK (gender IN ('men', 'women')),
  attendance_date          VARCHAR2(10 CHAR)   NOT NULL,
  check_in_time            VARCHAR2(10 CHAR)   NOT NULL,
  check_out_time           VARCHAR2(10 CHAR),
  verified_by              VARCHAR2(160 CHAR)  NOT NULL,
  check_in_photo_url       CLOB,
  status                   VARCHAR2(20 CHAR)   DEFAULT 'checked_in' CHECK (status IN ('checked_in', 'checked_out', 'cancelled')),
  source                   VARCHAR2(20 CHAR)   DEFAULT 'zkteco_gate' CHECK (source IN ('manual_desk', 'zkteco_gate')),
  gate_device_id           VARCHAR2(64 CHAR)   REFERENCES zkteco_devices(id) ON DELETE SET NULL,
  gate_device_name         VARCHAR2(160 CHAR),
  gate_latency_ms          NUMBER(6),
  check_out_source         VARCHAR2(20 CHAR)   CHECK (check_out_source IN ('manual_desk', 'zkteco_gate')),
  check_out_device_name    VARCHAR2(160 CHAR),
  check_out_latency_ms     NUMBER(6),
  created_at               TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);

CREATE INDEX idx_attendance_member_date ON attendance_records (member_id, attendance_date, status);
CREATE INDEX idx_attendance_date        ON attendance_records (attendance_date);

-- 9. ZKTeco Gate Telemetry & Verification Events
CREATE TABLE zkteco_gate_events (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  device_id                VARCHAR2(64 CHAR)   REFERENCES zkteco_devices(id) ON DELETE SET NULL,
  device_name_en           VARCHAR2(160 CHAR)  NOT NULL,
  device_name_ar           VARCHAR2(160 CHAR)  NOT NULL,
  serial_number            VARCHAR2(64 CHAR)   NOT NULL,
  event_timestamp          VARCHAR2(40 CHAR)   NOT NULL,
  event_type               VARCHAR2(20 CHAR)   CHECK (event_type IN ('CHECK_IN', 'CHECK_OUT', 'RE_ENTRY', 'DENIED')),
  check_in_time            VARCHAR2(10 CHAR),
  check_out_time           VARCHAR2(10 CHAR),
  member_id                VARCHAR2(64 CHAR)   REFERENCES members(id) ON DELETE SET NULL,
  member_code              VARCHAR2(40 CHAR),
  zkteco_pin               VARCHAR2(32 CHAR),
  member_name_en           VARCHAR2(180 CHAR)  NOT NULL,
  member_name_ar           VARCHAR2(180 CHAR)  NOT NULL,
  member_gender            VARCHAR2(10 CHAR)   CHECK (member_gender IN ('men', 'women')),
  confidence_percent       NUMBER(5, 2)        NOT NULL,
  response_time_ms         NUMBER(6)           NOT NULL,
  decision                 VARCHAR2(16 CHAR)   NOT NULL CHECK (decision IN ('OPENED', 'DENIED')),
  reason_code              VARCHAR2(40 CHAR)   NOT NULL,
  message_en               VARCHAR2(400 CHAR)  NOT NULL,
  message_ar               VARCHAR2(400 CHAR)  NOT NULL,
  relay_command            VARCHAR2(40 CHAR)   NOT NULL CHECK (relay_command IN ('CMD:DOOR_OPEN_RELAY_1', 'CMD:KEEP_LOCKED')),
  snapshot_url             CLOB,
  attendance_record_id     VARCHAR2(64 CHAR)   REFERENCES attendance_records(id) ON DELETE SET NULL,
  created_at               TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);

CREATE INDEX idx_zkteco_events_created ON zkteco_gate_events (created_at DESC);

-- 10. Inventory & Adjustments
CREATE TABLE inventory_items (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  sku                      VARCHAR2(64 CHAR)   NOT NULL UNIQUE,
  name_en                  VARCHAR2(200 CHAR)  NOT NULL,
  name_ar                  VARCHAR2(200 CHAR)  NOT NULL,
  category                 VARCHAR2(32 CHAR)   NOT NULL CHECK (category IN ('Protein', 'Creatine', 'Supplements', 'Accessories', 'Other')),
  purchase_price_kwd       NUMBER(10, 3)       NOT NULL,
  selling_price_kwd        NUMBER(10, 3)       NOT NULL,
  stock                    NUMBER(8)           DEFAULT 0 NOT NULL,
  low_stock_threshold      NUMBER(6)           DEFAULT 5 NOT NULL,
  batch_number             VARCHAR2(64 CHAR),
  expiry_date              VARCHAR2(10 CHAR),
  is_active                NUMBER(1)           DEFAULT 1 NOT NULL CHECK (is_active IN (0, 1))
);

CREATE TABLE inventory_adjustments (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  item_id                  VARCHAR2(64 CHAR)   NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  item_name_en             VARCHAR2(200 CHAR)  NOT NULL,
  item_name_ar             VARCHAR2(200 CHAR)  NOT NULL,
  delta                    NUMBER(8)           NOT NULL,
  reason                   VARCHAR2(300 CHAR)  NOT NULL,
  adjusted_by              VARCHAR2(120 CHAR)  NOT NULL,
  created_at               VARCHAR2(40 CHAR)   NOT NULL,
  is_cancelled             NUMBER(1)           DEFAULT 0 NOT NULL CHECK (is_cancelled IN (0, 1))
);

-- 11. Billing Receipts & Line Items (KWD 3-Decimal Precision)
CREATE TABLE receipts (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  receipt_number           VARCHAR2(64 CHAR)   NOT NULL UNIQUE,
  created_at               VARCHAR2(40 CHAR)   NOT NULL,
  member_id                VARCHAR2(64 CHAR)   REFERENCES members(id) ON DELETE SET NULL,
  visitor_id               VARCHAR2(64 CHAR),
  purpose                  VARCHAR2(32 CHAR),
  linked_entity_id         VARCHAR2(64 CHAR),
  idempotency_key          VARCHAR2(120 CHAR),
  member_name_en           VARCHAR2(180 CHAR)  NOT NULL,
  member_name_ar           VARCHAR2(180 CHAR)  NOT NULL,
  member_code              VARCHAR2(40 CHAR)   NOT NULL,
  member_phone             VARCHAR2(40 CHAR)   NOT NULL,
  member_gender            VARCHAR2(10 CHAR)   NOT NULL CHECK (member_gender IN ('men', 'women')),
  membership_start_date    VARCHAR2(10 CHAR),
  membership_end_date      VARCHAR2(10 CHAR),
  subtotal_kwd             NUMBER(10, 3)       NOT NULL,
  discount_kwd             NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  discount_reason          VARCHAR2(200 CHAR),
  approved_by              VARCHAR2(120 CHAR),
  tax_rate_percent         NUMBER(5, 2)        DEFAULT 0 NOT NULL,
  tax_amount_kwd           NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  locker_deposit_kwd       NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  grand_total_kwd          NUMBER(10, 3)       NOT NULL,
  paid_amount_kwd          NUMBER(10, 3)       NOT NULL,
  payment_method           VARCHAR2(24 CHAR)   DEFAULT 'knet' NOT NULL CHECK (payment_method IN ('knet', 'cash', 'card', 'bank_transfer', 'split')),
  cash_kwd                 NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  knet_kwd                 NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  card_kwd                 NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  bank_transfer_kwd        NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  status                   VARCHAR2(16 CHAR)   DEFAULT 'PAID' NOT NULL CHECK (status IN ('PAID', 'CANCELLED')),
  format                   VARCHAR2(8 CHAR)    DEFAULT 'A4' NOT NULL CHECK (format IN ('A4', '80mm')),
  created_by_role          VARCHAR2(32 CHAR)   NOT NULL,
  created_by_name          VARCHAR2(120 CHAR)  NOT NULL,
  gym_snapshot_json        CLOB                NOT NULL
);

CREATE INDEX idx_receipts_created ON receipts (created_at DESC);
CREATE INDEX idx_receipts_member  ON receipts (member_id);
CREATE UNIQUE INDEX idx_receipts_idempotency ON receipts (idempotency_key);
CREATE INDEX idx_receipts_purpose ON receipts (purpose);

CREATE TABLE receipt_items (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  receipt_id               VARCHAR2(64 CHAR)   NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  category                 VARCHAR2(32 CHAR)   NOT NULL CHECK (category IN ('membership', 'pt', 'academy', 'locker', 'protein', 'creatine', 'admission_fee', 'other')),
  description_en           VARCHAR2(250 CHAR)  NOT NULL,
  description_ar           VARCHAR2(250 CHAR)  NOT NULL,
  quantity                 NUMBER(6)           NOT NULL,
  unit_price_kwd           NUMBER(10, 3)       NOT NULL,
  inventory_item_id        VARCHAR2(64 CHAR)   REFERENCES inventory_items(id) ON DELETE SET NULL
);

CREATE TABLE membership_history (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  member_id                VARCHAR2(64 CHAR)   NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  action                   VARCHAR2(32 CHAR)   NOT NULL CHECK (action IN ('initial_purchase', 'renewal', 'upgrade', 'plan_change')),
  old_plan_id              VARCHAR2(64 CHAR),
  old_plan_name_en         VARCHAR2(200 CHAR),
  old_plan_name_ar         VARCHAR2(200 CHAR),
  new_plan_id              VARCHAR2(64 CHAR)   NOT NULL,
  new_plan_name_en         VARCHAR2(200 CHAR)  NOT NULL,
  new_plan_name_ar         VARCHAR2(200 CHAR)  NOT NULL,
  old_start_date           VARCHAR2(10 CHAR),
  old_end_date             VARCHAR2(10 CHAR),
  new_start_date           VARCHAR2(10 CHAR)   NOT NULL,
  new_end_date             VARCHAR2(10 CHAR)   NOT NULL,
  duration_label_en        VARCHAR2(160 CHAR)  NOT NULL,
  duration_label_ar        VARCHAR2(160 CHAR)  NOT NULL,
  bonus_days_included      NUMBER(5)           DEFAULT 0 NOT NULL,
  gross_kwd                NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  discount_kwd             NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  net_kwd                  NUMBER(10, 3)       DEFAULT 0 NOT NULL,
  receipt_id               VARCHAR2(64 CHAR)   REFERENCES receipts(id) ON DELETE SET NULL,
  receipt_number           VARCHAR2(64 CHAR),
  performed_by_name        VARCHAR2(120 CHAR)  NOT NULL,
  performed_by_role        VARCHAR2(32 CHAR)   NOT NULL,
  event_timestamp          VARCHAR2(40 CHAR)   NOT NULL,
  note                     VARCHAR2(400 CHAR)
);

CREATE INDEX idx_mem_hist_member ON membership_history (member_id, event_timestamp DESC);

-- 12. Staff Attendance
CREATE TABLE staff_attendance (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  staff_id                 VARCHAR2(64 CHAR)   NOT NULL REFERENCES staff_members(id) ON DELETE CASCADE,
  staff_code               VARCHAR2(40 CHAR)   NOT NULL,
  staff_name_en            VARCHAR2(180 CHAR)  NOT NULL,
  staff_name_ar            VARCHAR2(180 CHAR)  NOT NULL,
  role                     VARCHAR2(32 CHAR)   NOT NULL,
  shift_type               VARCHAR2(16 CHAR)   NOT NULL CHECK (shift_type IN ('day', 'night')),
  attendance_date          VARCHAR2(10 CHAR)   NOT NULL,
  login_time               VARCHAR2(10 CHAR)   NOT NULL,
  logout_time              VARCHAR2(10 CHAR),
  prayer_break_start       VARCHAR2(10 CHAR),
  prayer_break_end         VARCHAR2(10 CHAR),
  meal_break_type          VARCHAR2(16 CHAR)   DEFAULT 'lunch' CHECK (meal_break_type IN ('lunch', 'dinner')),
  meal_break_start         VARCHAR2(10 CHAR),
  meal_break_end           VARCHAR2(10 CHAR),
  status                   VARCHAR2(16 CHAR)   DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled'))
);

-- 13. Personal Training
CREATE TABLE pt_assignments (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  member_id                VARCHAR2(64 CHAR)   REFERENCES members(id) ON DELETE CASCADE,
  client_type              VARCHAR2(16 CHAR)   DEFAULT 'member' CHECK (client_type IN ('member', 'non_member')),
  walk_in_name_en          VARCHAR2(180 CHAR),
  walk_in_name_ar          VARCHAR2(180 CHAR),
  walk_in_phone            VARCHAR2(40 CHAR),
  category                 VARCHAR2(32 CHAR)   CHECK (category IN ('gym_adult', 'gym_youth', 'swimming_private')),
  session_duration_mins    NUMBER(4)           DEFAULT 45,
  trainer_id               VARCHAR2(64 CHAR)   NOT NULL REFERENCES staff_members(id),
  package_name_en          VARCHAR2(200 CHAR)  NOT NULL,
  package_name_ar          VARCHAR2(200 CHAR)  NOT NULL,
  total_sessions           NUMBER(4)           NOT NULL,
  completed_sessions       NUMBER(4)           DEFAULT 0 NOT NULL,
  price_kwd                NUMBER(10, 3)       NOT NULL,
  start_date               VARCHAR2(10 CHAR)   NOT NULL,
  goal_en                  VARCHAR2(250 CHAR),
  goal_ar                  VARCHAR2(250 CHAR),
  status                   VARCHAR2(16 CHAR)   DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled'))
);

CREATE TABLE pt_session_logs (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  assignment_id            VARCHAR2(64 CHAR)   NOT NULL REFERENCES pt_assignments(id) ON DELETE CASCADE,
  member_id                VARCHAR2(64 CHAR)   REFERENCES members(id) ON DELETE CASCADE,
  trainer_id               VARCHAR2(64 CHAR)   NOT NULL REFERENCES staff_members(id),
  session_date             VARCHAR2(10 CHAR)   NOT NULL,
  session_time             VARCHAR2(10 CHAR)   NOT NULL,
  notes                    VARCHAR2(500 CHAR)
);

-- 14. Lockers
CREATE TABLE lockers (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  locker_number            VARCHAR2(32 CHAR)   NOT NULL UNIQUE,
  gender                   VARCHAR2(10 CHAR)   NOT NULL CHECK (gender IN ('men', 'women')),
  status                   VARCHAR2(16 CHAR)   DEFAULT 'available' CHECK (status IN ('available', 'occupied', 'maintenance')),
  assigned_member_id       VARCHAR2(64 CHAR)   REFERENCES members(id) ON DELETE SET NULL,
  monthly_fee_kwd          NUMBER(10, 3)       DEFAULT 5 NOT NULL,
  deposit_kwd              NUMBER(10, 3)       DEFAULT 10 NOT NULL,
  start_date               VARCHAR2(10 CHAR),
  end_date                 VARCHAR2(10 CHAR)
);

-- 15. Academy Programs & Enrollments
CREATE TABLE academy_programs (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  name_en                  VARCHAR2(200 CHAR)  NOT NULL,
  name_ar                  VARCHAR2(200 CHAR)  NOT NULL,
  discipline               VARCHAR2(100 CHAR)  NOT NULL,
  coach_id                 VARCHAR2(64 CHAR)   NOT NULL REFERENCES staff_members(id),
  gender_eligibility       VARCHAR2(16 CHAR)   DEFAULT 'both' CHECK (gender_eligibility IN ('both', 'men', 'women')),
  age_group                VARCHAR2(60 CHAR),
  classes_count            NUMBER(4),
  session_duration_mins    NUMBER(4),
  schedule_en              VARCHAR2(300 CHAR)  NOT NULL,
  schedule_ar              VARCHAR2(300 CHAR)  NOT NULL,
  policy_en                VARCHAR2(400 CHAR),
  policy_ar                VARCHAR2(400 CHAR),
  weekly_slots_json        CLOB,
  fee_kwd                  NUMBER(10, 3)       NOT NULL,
  payment_method           VARCHAR2(24 CHAR)   DEFAULT 'knet' NOT NULL,
  payment_breakdown_json   CLOB,
  receipt_id               VARCHAR2(64 CHAR),
  capacity                 NUMBER(4)           NOT NULL,
  is_active                NUMBER(1)           DEFAULT 1 NOT NULL CHECK (is_active IN (0, 1))
);

CREATE TABLE academy_enrollments (
  program_id               VARCHAR2(64 CHAR)   NOT NULL REFERENCES academy_programs(id) ON DELETE CASCADE,
  member_id                VARCHAR2(64 CHAR)   NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  enrolled_at              TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  PRIMARY KEY (program_id, member_id)
);

-- 16. Daily Visitors
CREATE TABLE daily_visitors (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  visitor_code             VARCHAR2(40 CHAR)   NOT NULL UNIQUE,
  full_name_en             VARCHAR2(180 CHAR)  NOT NULL,
  full_name_ar             VARCHAR2(180 CHAR)  NOT NULL,
  phone                    VARCHAR2(40 CHAR)   NOT NULL,
  civil_id                 VARCHAR2(20 CHAR)   NOT NULL,
  gender                   VARCHAR2(10 CHAR)   NOT NULL CHECK (gender IN ('men', 'women')),
  visit_date               VARCHAR2(10 CHAR)   NOT NULL,
  valid_until_date         VARCHAR2(10 CHAR),
  pass_plan                VARCHAR2(16 CHAR)   DEFAULT '1_day' NOT NULL CHECK (pass_plan IN ('1_day', '1_week', '2_weeks')),
  check_in_time            VARCHAR2(10 CHAR)   NOT NULL,
  check_out_time           VARCHAR2(10 CHAR),
  pass_fee_kwd             NUMBER(10, 3)       DEFAULT 5 NOT NULL,
  payment_method           VARCHAR2(24 CHAR)   DEFAULT 'knet' NOT NULL CHECK (payment_method IN ('knet', 'cash', 'card', 'bank_transfer', 'split')),
  payment_breakdown_json   CLOB,
  receipt_id               VARCHAR2(64 CHAR),
  purpose_en               VARCHAR2(200 CHAR),
  purpose_ar               VARCHAR2(200 CHAR),
  converted_member_id      VARCHAR2(64 CHAR)   REFERENCES members(id) ON DELETE SET NULL,
  status                   VARCHAR2(16 CHAR)   DEFAULT 'active' CHECK (status IN ('active', 'checked_out', 'cancelled'))
);

ALTER TABLE receipts
  ADD CONSTRAINT fk_receipts_visitor FOREIGN KEY (visitor_id) REFERENCES daily_visitors(id) ON DELETE SET NULL;

-- 17. Ragnos Support Tickets & Replies
CREATE TABLE support_tickets (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  ticket_number            VARCHAR2(40 CHAR)   NOT NULL UNIQUE,
  category                 VARCHAR2(32 CHAR)   NOT NULL,
  priority                 VARCHAR2(16 CHAR)   DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'critical')),
  status                   VARCHAR2(16 CHAR)   DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  subject                  VARCHAR2(300 CHAR)  NOT NULL,
  description              CLOB                NOT NULL,
  affected_module          VARCHAR2(100 CHAR),
  device_serial            VARCHAR2(64 CHAR),
  contact_name             VARCHAR2(120 CHAR)  NOT NULL,
  contact_phone            VARCHAR2(40 CHAR)   NOT NULL,
  attachment_url           CLOB,
  system_context           VARCHAR2(200 CHAR)  NOT NULL,
  created_by_role          VARCHAR2(32 CHAR)   NOT NULL,
  created_at               VARCHAR2(40 CHAR)   NOT NULL,
  updated_at               VARCHAR2(40 CHAR)   NOT NULL
);

CREATE TABLE support_ticket_replies (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  ticket_id                VARCHAR2(64 CHAR)   NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_name              VARCHAR2(120 CHAR)  NOT NULL,
  author_role              VARCHAR2(24 CHAR)   NOT NULL CHECK (author_role IN ('club_staff', 'ragnos_support')),
  message                  CLOB                NOT NULL,
  created_at               VARCHAR2(40 CHAR)   NOT NULL
);

-- 18. Notifications
CREATE TABLE app_notifications (
  id                       VARCHAR2(64 CHAR)   PRIMARY KEY,
  category                 VARCHAR2(24 CHAR)   NOT NULL CHECK (category IN ('financial', 'membership', 'attendance', 'stock', 'training', 'support')),
  title_en                 VARCHAR2(200 CHAR)  NOT NULL,
  title_ar                 VARCHAR2(200 CHAR)  NOT NULL,
  body_en                  VARCHAR2(500 CHAR)  NOT NULL,
  body_ar                  VARCHAR2(500 CHAR)  NOT NULL,
  created_at               VARCHAR2(40 CHAR)   NOT NULL,
  target_section           VARCHAR2(32 CHAR)   NOT NULL
);

COMMIT;
