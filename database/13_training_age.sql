-- Preserve legacy PT history. New walk-in assignments supply a date of birth.
WHENEVER SQLERROR EXIT SQL.SQLCODE

DECLARE
  dob_columns NUMBER;
BEGIN
  SELECT COUNT(*) INTO dob_columns
    FROM user_tab_columns
   WHERE table_name = 'PT_ASSIGNMENTS' AND column_name = 'WALK_IN_DOB';
  IF dob_columns = 0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE pt_assignments ADD (walk_in_dob VARCHAR2(10 CHAR))';
  END IF;
END;
/
