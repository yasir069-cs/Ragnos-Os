-- Run in the dedicated Operations Oracle database or PDB, using its application schema.
WHENEVER SQLERROR EXIT SQL.SQLCODE

BEGIN
  EXECUTE IMMEDIATE 'CREATE TABLE operations_desk (
    id VARCHAR2(16 CHAR) PRIMARY KEY,
    payload CLOB CHECK (payload IS JSON),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
  )';
EXCEPTION
  WHEN OTHERS THEN
    IF SQLCODE != -955 THEN RAISE; END IF;
END;
/

MERGE INTO operations_desk dst
USING (SELECT 'academy' id FROM dual UNION ALL SELECT 'pt' FROM dual UNION ALL SELECT 'visitors' FROM dual) src
ON (dst.id = src.id)
WHEN NOT MATCHED THEN INSERT (id) VALUES (src.id);

COMMIT;
