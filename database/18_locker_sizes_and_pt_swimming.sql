-- Apply in the gym schema. Existing receipt and booking snapshots are kept.
WHENEVER SQLERROR EXIT SQL.SQLCODE

DECLARE
  present NUMBER;
  PROCEDURE add_column(table_name_in VARCHAR2, column_name_in VARCHAR2, definition VARCHAR2) IS
    column_count NUMBER;
  BEGIN
    SELECT COUNT(*) INTO column_count FROM user_tab_columns
      WHERE table_name = table_name_in AND column_name = column_name_in;
    IF column_count = 0 THEN
      EXECUTE IMMEDIATE 'ALTER TABLE ' || table_name_in || ' ADD (' || definition || ')';
    END IF;
  END;
BEGIN
  add_column('LOCKERS', 'SIZE_CODE', 'size_code VARCHAR2(6 CHAR) DEFAULT ''small'' NOT NULL CHECK (size_code IN (''small'', ''big''))');
  add_column('LOCKER_PLANS', 'SIZE_CODE', 'size_code VARCHAR2(6 CHAR) DEFAULT ''small'' NOT NULL CHECK (size_code IN (''small'', ''big''))');
  add_column('LOCKER_PLANS', 'DURATION_MONTHS', 'duration_months NUMBER(3)');

  SELECT COUNT(*) INTO present FROM user_constraints WHERE constraint_name = 'CK_PT_CATEGORY_SWIM_GROUP';
  IF present = 0 THEN
    FOR old_check IN (
      SELECT constraint_name FROM user_constraints
      WHERE table_name = 'PT_ASSIGNMENTS' AND constraint_type = 'C'
        AND UPPER(search_condition_vc) LIKE '%CATEGORY%' AND UPPER(search_condition_vc) LIKE '%SWIMMING_PRIVATE%'
    ) LOOP
      EXECUTE IMMEDIATE 'ALTER TABLE pt_assignments DROP CONSTRAINT "' || old_check.constraint_name || '"';
    END LOOP;
    EXECUTE IMMEDIATE 'ALTER TABLE pt_assignments ADD CONSTRAINT ck_pt_category_swim_group CHECK (category IN (''gym_adult'', ''gym_youth'', ''swimming_private'', ''swimming_group''))';
  END IF;
END;
/

MERGE INTO locker_plans dst USING (
  SELECT (CASE size_code WHEN 'small' THEN 'lplan-' ELSE 'lplan-big-' END) || months || 'm' AS id,
    size_code, months, days, CASE size_code WHEN 'small' THEN small_fee ELSE big_fee END AS fee_kwd
  FROM (
    SELECT 1 months, 30 days, 5 small_fee, 10 big_fee FROM dual
    UNION ALL SELECT 3, 90, 10, 20 FROM dual
    UNION ALL SELECT 6, 180, 20, 40 FROM dual
    UNION ALL SELECT 12, 365, 30, 60 FROM dual
  ) CROSS JOIN (SELECT 'small' size_code FROM dual UNION ALL SELECT 'big' FROM dual)
) src ON (dst.id = src.id)
WHEN MATCHED THEN UPDATE SET dst.duration_months = src.months, dst.size_code = src.size_code,
  dst.fee_kwd = src.fee_kwd, dst.deposit_kwd = 5
  WHERE dst.duration_months IS NULL
WHEN NOT MATCHED THEN INSERT
  (id, name_en, name_ar, duration_days, duration_months, size_code, fee_kwd, deposit_kwd, is_active)
  VALUES (src.id, INITCAP(src.size_code) || ' locker · ' || src.months || ' months',
    CASE src.size_code WHEN 'small' THEN 'خزانة صغيرة' ELSE 'خزانة كبيرة' END || ' · ' || src.months || ' شهر',
    src.days, src.months, src.size_code, src.fee_kwd, 5, 1);

COMMIT;
