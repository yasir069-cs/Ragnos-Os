-- Run after 11. Existing records are preserved. Resolve reported duplicates with staff before retrying.
WHENEVER SQLERROR EXIT SQL.SQLCODE

SELECT assigned_member_id, COUNT(*) AS occupied_count
FROM lockers
WHERE status = 'occupied' AND assigned_member_id IS NOT NULL
GROUP BY assigned_member_id HAVING COUNT(*) > 1;

SELECT COUNT(*) AS duplicate_civil_id_groups FROM (
  SELECT TRIM(civil_id) FROM members WHERE TRIM(civil_id) IS NOT NULL
  GROUP BY TRIM(civil_id) HAVING COUNT(*) > 1
);

SELECT COUNT(*) AS duplicate_sku_groups FROM (
  SELECT UPPER(TRIM(sku)) FROM inventory_items
  GROUP BY UPPER(TRIM(sku)) HAVING COUNT(*) > 1
);

SELECT COUNT(*) AS duplicate_staff_shift_groups FROM (
  SELECT staff_id, attendance_date FROM staff_attendance
  WHERE logout_time IS NULL AND status = 'active'
  GROUP BY staff_id, attendance_date HAVING COUNT(*) > 1
);

DECLARE
  existing_table NUMBER;
  PROCEDURE ensure_index(p_name VARCHAR2, p_ddl VARCHAR2) IS
    existing_count NUMBER;
  BEGIN
    SELECT COUNT(*) INTO existing_count FROM user_indexes WHERE index_name = p_name;
    IF existing_count = 0 THEN
      EXECUTE IMMEDIATE p_ddl;
    END IF;
  END;
BEGIN
  ensure_index('UQ_LOCKER_OCCUPIED_MEMBER',
    'CREATE UNIQUE INDEX uq_locker_occupied_member ON lockers '
    || '(CASE WHEN status = ''occupied'' THEN assigned_member_id END)');
  ensure_index('UQ_MEMBERS_CIVIL_ID',
    'CREATE UNIQUE INDEX uq_members_civil_id ON members (TRIM(civil_id))');
  ensure_index('UQ_INVENTORY_SKU_NORMALIZED',
    'CREATE UNIQUE INDEX uq_inventory_sku_normalized ON inventory_items (UPPER(TRIM(sku)))');
  ensure_index('UQ_STAFF_OPEN_SHIFT',
    'CREATE UNIQUE INDEX uq_staff_open_shift ON staff_attendance ('
    || 'CASE WHEN status = ''active'' AND logout_time IS NULL THEN staff_id END, '
    || 'CASE WHEN status = ''active'' AND logout_time IS NULL THEN attendance_date END)');
  SELECT COUNT(*) INTO existing_table FROM user_tables WHERE table_name = 'COMPLIMENTARY_GRANTS';
  IF existing_table = 0 THEN
    EXECUTE IMMEDIATE 'CREATE TABLE complimentary_grants ('
      || 'request_key VARCHAR2(120 CHAR) PRIMARY KEY, member_id VARCHAR2(64 CHAR) NOT NULL, '
      || 'old_end_date VARCHAR2(10 CHAR) NOT NULL, new_end_date VARCHAR2(10 CHAR) NOT NULL, '
      || 'extra_days NUMBER(3) NOT NULL, reason VARCHAR2(300 CHAR) NOT NULL, '
      || 'plan_id VARCHAR2(64 CHAR) NOT NULL, start_date VARCHAR2(10 CHAR) NOT NULL, '
      || 'plan_name_en VARCHAR2(160 CHAR), plan_name_ar VARCHAR2(160 CHAR), '
      || 'granted_by VARCHAR2(160 CHAR) NOT NULL, event_timestamp VARCHAR2(40 CHAR) NOT NULL)';
  END IF;
END;
/

-- Match the character lengths accepted by the API for bilingual booking history.
ALTER TABLE locker_plans MODIFY (name_en VARCHAR2(160 CHAR), name_ar VARCHAR2(160 CHAR));
ALTER TABLE lockers MODIFY (plan_name_en VARCHAR2(160 CHAR), plan_name_ar VARCHAR2(160 CHAR));
ALTER TABLE locker_assignments MODIFY (
  member_code VARCHAR2(40 CHAR), member_name_en VARCHAR2(180 CHAR), member_name_ar VARCHAR2(180 CHAR),
  plan_name_en VARCHAR2(160 CHAR), plan_name_ar VARCHAR2(160 CHAR),
  payment_method_label_en VARCHAR2(128 CHAR), payment_method_label_ar VARCHAR2(128 CHAR)
);

-- Match the previously available default plans for installations without a configured plan.
INSERT ALL
  INTO locker_plans (id, name_en, name_ar, duration_days, fee_kwd, deposit_kwd, is_active)
    VALUES ('lplan-1m', '1 Month Locker Plan', 'خطة خزانة شهر واحد', 30, 10, 5, 1)
  INTO locker_plans (id, name_en, name_ar, duration_days, fee_kwd, deposit_kwd, is_active)
    VALUES ('lplan-3m', '3 Months Locker Plan', 'خطة خزانة ٣ أشهر', 90, 25, 5, 1)
  INTO locker_plans (id, name_en, name_ar, duration_days, fee_kwd, deposit_kwd, is_active)
    VALUES ('lplan-6m', '6 Months Locker Plan', 'خطة خزانة ٦ أشهر', 180, 45, 5, 1)
  INTO locker_plans (id, name_en, name_ar, duration_days, fee_kwd, deposit_kwd, is_active)
    VALUES ('lplan-12m', '12 Months Locker Plan', 'خطة خزانة ١٢ شهراً', 365, 80, 5, 1)
SELECT 1 FROM dual WHERE NOT EXISTS (SELECT 1 FROM locker_plans);

COMMIT;
