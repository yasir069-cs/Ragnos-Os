-- Separate Academy ledger. The singleton row serializes ID allocation, booking and receipt writes.
WHENEVER SQLERROR EXIT SQL.SQLCODE

BEGIN
  EXECUTE IMMEDIATE 'CREATE TABLE academy_desk (
    id VARCHAR2(16 CHAR) PRIMARY KEY,
    payload CLOB CHECK (payload IS JSON),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
  )';
EXCEPTION
  WHEN OTHERS THEN
    IF SQLCODE != -955 THEN RAISE; END IF;
END;
/

MERGE INTO academy_desk dst USING (SELECT 'default' id FROM dual) src ON (dst.id = src.id)
WHEN NOT MATCHED THEN INSERT (id) VALUES (src.id);

COMMIT;
