-- Admission without membership and editable transfers. Existing records are preserved.
WHENEVER SQLERROR EXIT SQL.SQLCODE

DECLARE
  transfer_column NUMBER;
BEGIN
  FOR existing IN (
    SELECT column_name FROM user_tab_columns
    WHERE table_name = 'MEMBERS' AND column_name IN ('PLAN_ID', 'ADDRESS', 'NATIONALITY', 'EMERGENCY_CONTACT')
      AND nullable = 'N'
  ) LOOP
    EXECUTE IMMEDIATE 'ALTER TABLE members MODIFY (' || existing.column_name || ' NULL)';
  END LOOP;
  SELECT COUNT(*) INTO transfer_column FROM user_tab_columns
    WHERE table_name = 'MEMBERSHIP_HISTORY' AND column_name = 'TRANSFER_JSON';
  IF transfer_column = 0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE membership_history ADD (transfer_json VARCHAR2(2000 CHAR))';
  END IF;
END;
/
