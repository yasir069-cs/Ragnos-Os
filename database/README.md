# Ragnos GymOS — Local Oracle AI Database 26ai Free Setup Guide

Target edition: **Oracle AI Database 26ai Free (`23.26.3`, Windows x64)**  
Default Pluggable Database (PDB): **`FREEPDB1`** on **`localhost:1521/FREEPDB1`**

---

## Step 1 — Verify Oracle Windows Services Are Running

Open PowerShell or Command Prompt on Windows and verify the listener:

```bat
lsnrctl status
```

You should see service **`FREEPDB1`** (and `FREE`) listening on port `1521`.  
If not running, start `OracleServiceFREE` and `OracleOraDB26Home1TNSListener` from `services.msc`.

---

## Step 2 — Create the `ragnos_app` Schema User (Run as `SYS`)

1. Open `database/01_create_user.sql` and change `"ChangeMe_Ragnos2026!"` to your chosen password.
2. Run via **SQLcl / SQL*Plus** or **Oracle SQL Developer**:

```bat
sqlplus sys/<YOUR_SYS_PASSWORD>@localhost:1521/FREEPDB1 as sysdba @database/01_create_user.sql
```

---

## Step 3 — Create All Tables & ZKTeco Indexes

Run `database/02_oracle_schema.sql` as `ragnos_app`:

```bat
sqlplus ragnos_app/<YOUR_APP_PASSWORD>@localhost:1521/FREEPDB1 @database/02_oracle_schema.sql
```

This creates all 18+ tables (`GYM_SETTINGS`, `SYSTEM_USERS`, `ROLE_PERMISSIONS`, `MEMBERSHIP_PLANS`, `MEMBERS`, `ATTENDANCE_RECORDS`, `ZKTECO_DEVICES`, `ZKTECO_GATE_EVENTS`, `RECEIPTS`, `RECEIPT_ITEMS`, `STAFF_MEMBERS`, `INVENTORY_ITEMS`, `LOCKERS`, `ACADEMY_PROGRAMS`, `SUPPORT_TICKETS`, etc.) with `NUMBER(10,3)` KWD precision and indexed `ZKTECO_PIN` lookup for sub-1s gate verification.

---

## Step 4 — Load Initial Seed Data

```bat
sqlplus ragnos_app/<YOUR_APP_PASSWORD>@localhost:1521/FREEPDB1 @database/03_oracle_seed.sql
sqlplus ragnos_app/<YOUR_APP_PASSWORD>@localhost:1521/FREEPDB1 @database/04_upgrade_schema.sql
sqlplus ragnos_app/<YOUR_APP_PASSWORD>@localhost:1521/FREEPDB1 @database/05_security_hardening.sql
```

Verify row counts:

```sql
SELECT 'MEMBERS' AS tbl, COUNT(*) AS cnt FROM members
UNION ALL SELECT 'PLANS', COUNT(*) FROM membership_plans
UNION ALL SELECT 'ZKTECO_DEVICES', COUNT(*) FROM zkteco_devices
UNION ALL SELECT 'SYSTEM_USERS', COUNT(*) FROM system_users;
```

---

## Step 5 — Configure `.env` & Start Node.js + Express Backend

Create `.env` from `.env.example` in the project root:

```env
PORT=3000
SESSION_SECRET=<generate-a-long-random-hex-string>
ALLOWED_ORIGINS=http://localhost:3000
ZKTECO_ADMS_TOKEN=<optional-shared-secret-for-zkteco-gates>
ORACLE_USER=ragnos_app
ORACLE_PASSWORD=ChangeMe_Ragnos2026!
ORACLE_CONNECTION_STRING=localhost:1521/FREEPDB1
ORACLE_POOL_MIN=2
ORACLE_POOL_MAX=10
```

Then install dependencies and start the server (`oracledb` runs in **Thin Mode** — no Instant Client required):

```bat
npm install
npm run dev
```

Health check URL: `http://localhost:3000/api/oracle/v1/health`
