-- ============================================================================
-- Ragnos GymOS — Step 1: Create Application Schema User in Oracle 26ai Free
-- Target PDB: FREEPDB1 (oracle-ai-database-free-26ai-23.26.3.windows.x64)
-- Run as: SYS AS SYSDBA (connected to FREEPDB1)
-- ============================================================================

ALTER SESSION SET CONTAINER = FREEPDB1;

SET VERIFY OFF
ACCEPT ragnos_schema_password CHAR PROMPT 'New dedicated Oracle schema password: ' HIDE
CREATE USER ragnos_app IDENTIFIED BY "&ragnos_schema_password"
  DEFAULT TABLESPACE USERS
  TEMPORARY TABLESPACE TEMP
  QUOTA 1G ON USERS;
UNDEFINE ragnos_schema_password

GRANT CREATE SESSION TO ragnos_app;
GRANT CREATE TABLE TO ragnos_app;
GRANT CREATE VIEW TO ragnos_app;
GRANT CREATE SEQUENCE TO ragnos_app;
GRANT CREATE PROCEDURE TO ragnos_app;
GRANT CREATE TRIGGER TO ragnos_app;

COMMIT;
