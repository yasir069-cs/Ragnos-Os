-- ============================================================================
-- Ragnos GymOS — Step 1: Create Application Schema User in Oracle 26ai Free
-- Target PDB: FREEPDB1 (oracle-ai-database-free-26ai-23.26.3.windows.x64)
-- Run as: SYS AS SYSDBA (connected to FREEPDB1)
-- ============================================================================

ALTER SESSION SET CONTAINER = FREEPDB1;

-- Replace 'ChangeMe_Ragnos2026!' with your own strong password before running,
-- and set the same value in your .env file (ORACLE_PASSWORD=...).
CREATE USER ragnos_app IDENTIFIED BY "ChangeMe_Ragnos2026!"
  DEFAULT TABLESPACE USERS
  TEMPORARY TABLESPACE TEMP
  QUOTA UNLIMITED ON USERS;

GRANT CREATE SESSION TO ragnos_app;
GRANT CREATE TABLE TO ragnos_app;
GRANT CREATE VIEW TO ragnos_app;
GRANT CREATE SEQUENCE TO ragnos_app;
GRANT CREATE PROCEDURE TO ragnos_app;
GRANT CREATE TRIGGER TO ragnos_app;

COMMIT;
