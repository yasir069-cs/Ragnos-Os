-- Run in the gym schema.
WHENEVER SQLERROR EXIT SQL.SQLCODE

BEGIN
  EXECUTE IMMEDIATE 'CREATE TABLE member_pt_catalogue (
    id VARCHAR2(16 CHAR) PRIMARY KEY,
    payload CLOB CHECK (payload IS JSON)
  )';
EXCEPTION
  WHEN OTHERS THEN
    IF SQLCODE != -955 THEN RAISE; END IF;
END;
/

DECLARE
  column_count NUMBER;
BEGIN
  SELECT COUNT(*) INTO column_count FROM user_tab_columns
    WHERE table_name = 'PT_ASSIGNMENTS' AND column_name = 'PLAN_ID';
  IF column_count = 0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE pt_assignments ADD (plan_id VARCHAR2(64 CHAR))';
  END IF;
END;
/

MERGE INTO member_pt_catalogue dst USING (SELECT 'default' id FROM dual) src ON (dst.id = src.id)
WHEN NOT MATCHED THEN INSERT (id) VALUES (src.id);

UPDATE lockers SET zone_name = 'Men Section' WHERE zone_name IS NULL OR zone_name <> 'Men Section';

COMMIT;
