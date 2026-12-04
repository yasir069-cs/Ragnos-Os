# Ragnos GymOS Oracle setup

Use the Oracle 26ai Free pluggable database for local testing. Use a designated staging service for migration rehearsal and a dedicated runtime login with access to the application schema for deployment.

## Fresh local schema

1. Connect SQL*Plus to the local `FREEPDB1` service with an administrative account.

   ```text
   sqlplus "sys@localhost:1521/FREEPDB1 as sysdba"
   @database/01_create_user.sql
   ```

   The script prompts for the dedicated schema password. Enter credentials at prompts and keep them out of command history.

2. Connect as the dedicated schema user and run the current base schema and later upgrades.

   ```text
   sqlplus ragnos_app@localhost:1521/FREEPDB1
   @database/02_oracle_schema.sql
   @database/04_upgrade_schema.sql
   @database/05_security_hardening.sql
   @database/06_security_integrity_upgrade.sql
   @database/08_modules_4_to_10_upgrade.sql
   @database/09_security_receipt_inventory.sql
   @database/10_role_defaults.sql
   @database/11_payment_method_defaults.sql
   @database/12_duplicate_guards.sql
   @database/13_training_age.sql
   @database/14_member_workflows.sql
   @database/15_receipt_knet_card_brand.sql
   @database/18_locker_sizes_and_pt_swimming.sql
   @database/19_member_pt_catalogue.sql
   ```

   Migration 07 targets older installations. The current base schema already includes its objects. Migration 08 is a one-time upgrade. Compare the schema objects and constraints with the migration history before applying any missing script to an existing service.

   For a disposable fixture database, run `03_oracle_seed.sql` after 02 and before the upgrades. The fixture includes development identities and role rows.

3. Copy `.env.example` to `.env`. Set `ORACLE_USER`, `ORACLE_PASSWORD`, and `ORACLE_CONNECTION_STRING` for the dedicated account. Run `npm run dev` for local development.

## Existing databases and production

Back up the database first and verify restore on staging. Reconcile unapplied older upgrades with the installed schema. Run 09 to add the receipt inventory marker, 10 to insert missing role defaults, and 11 to initialize payment channels if the table is empty. The existing role and payment configurations take precedence. Run 12 in staging and review its duplicate preflight before rollout. It adds unique guards and the complimentary day request ledger, and initializes default locker plans only if the table is empty. Resolve conflicting active records through staff review before retrying the migration. [Duplicate review](../docs/duplicate-prevention.md) Review the role and payment policies before making the system available to staff.

Provide site information and provision a unique owner through the one-time command documented in the security audit. Use a private Oracle connection, TLS ingress, and a runtime account with operation-level grants. Stage the receipt, payment, role, and ZKTeco workflows before rollout. [Security audit and deployment checklist](../docs/security-audit.md)

Migration 13 adds the optional walk-in date of birth column for adult Personal Training. Existing assignments and enrollment history are preserved.

Migration 14 allows admission without a plan and stores transfer correction history. Existing membership and receipt rows are preserved.


## Separate Operations storage

Provision a separate Oracle database or pluggable database with a dedicated application account. Run `@database/17_operations_desk.sql` in that account, then set `OPERATIONS_ORACLE_USER`, `OPERATIONS_ORACLE_PASSWORD`, and `OPERATIONS_ORACLE_CONNECTION_STRING` on the server. The runtime rejects connecting Operations to the same Oracle container as the gym database. Billing settings and staff permissions still come from the gym. Vercel demo uses independent browser storage for these desks.

A previous `academy_desk` installed using migration 16 remains a read-only source. Its records seed the Academy workspace in Operations on the first write. Keep the primary copy as an archive through migration verification. Previous visitor and non-member PT records and their original receipts remain available in their history views. Staff can reuse those profiles from Previous records to assign a new independent ID and sell a new pass or package. Existing gym member PT still uses the gym ledger.

Member PT plans are stored in the gym schema. Apply migration 19 there. On first access with the previous Operations database connected, existing member PT plan definitions are copied into the gym catalog.
