# Ragnos GymOS security audit

## Executive summary

The audit covered the frontend, Express API, Oracle access, schema and seed scripts, session handling, receipt workflows, ZKTeco integration, deployment configuration, and dependency graph. The baseline was `cb3b842`. The remediation branch keeps React, Express, Oracle, and the existing gym modules. It requires a separate rollout after Oracle staging verification.

The prior code had server-side role checks, signed HttpOnly sessions, CSRF checks on most writes, request size and rate limits, bound Oracle statements in the reviewed request paths, and dedicated schema scripts. Production readiness was undermined by demo fallback, broad browser persistence, sensitive attendance broadcasts, device trust defaults, and an outdated spreadsheet parser.

## Architecture map

| Boundary | Components | Data and authority |
| --- | --- | --- |
| Browser | `src/App.tsx`, Zustand, `src/lib/services/ragnosService.ts`, Vite | Login, fifteen modules, scoped API snapshots, file imports and exports. Managed mode keeps operational records in memory and saves language and theme preferences. |
| Express | `server.ts`, `server/createApp.ts`, `server/routes` | Authentication, sessions, role policies, validation, API and ADMS routing. The five configured roles are owner, admin, manager, reception and trainer. |
| Oracle | `server/db/oracle.ts`, thin node-oracledb pool, `database` | Primary operational database. Sensitive tables include `SYSTEM_USERS`, `MEMBERS`, `STAFF_MEMBERS`, `RECEIPTS`, `RECEIPT_ITEMS`, `ATTENDANCE_RECORDS`, `ZKTECO_GATE_EVENTS`, `SUPPORT_TICKETS` and the audit tables. |
| Devices | `server/routes/zktecoAdms.ts`, `server/services/zktecoVerification.ts`, ZKBio service | Trusted ingress carries device activity. Express checks credential, network policy and registration. The browser receives a data-free event signal and reads permitted records separately. |
| Deployment | Express production entry point, static Vite build, earlier Vercel integration | A managed deployment requires an Express runtime with private Oracle connectivity. The checkout contains no versioned Vercel API routing or production infrastructure. |

## Findings and remediation

Source links identify the control points in the proposed branch. The risk column describes the exposure and business impact.

| ID | Baseline severity | Source and affected surface | Risk and root cause | Remediation |
| --- | --- | --- | --- | --- |
| RG-01 · Demo fallback | High | [Production startup](../server.ts#L15) and [`POST /api/auth/login`](../server/routes/authRouter.ts#L61) | A production outage or a static-only deployment could present demo identity as a valid operational login. The Oracle seed hashes were also known fixtures. | Production requires Oracle, exact HTTPS origins and a configured session secret. The browser requires a live server identity. Known seed hashes are denied in production. The first owner can be provisioned explicitly. |
| RG-02 · Browser data retention | High | [Persisted application state](../src/stores/useRagnosStore.ts#L1495) and browser session handling | Browser-persisted identity, session tokens and operational snapshots could remain available after logout or on a shared terminal. | Managed mode stores language and theme only. In-memory state clears on logout or session invalidation. Earlier iframe tokens are removed. Explicit development iframe support keeps tokens in memory. |
| RG-03 · Excessive personal data exposure | High | [`GET /api/oracle/v1/stream` and `/bootstrap`](../server/routes/oracleCoreRouter.ts#L353) | Streams delivered member and device data beyond the audience that needed it. Masking an ID could leave its document image exposed. | Attendance permission gates the stream. Events contain only a type. Streams have per-user and global limits and recheck session and role. Scoped responses withhold restricted ID images and notification data. |
| RG-04 · Gate trust boundaries | High | [`/iclock/cdata` and `/iclock/getrequest`](../server/routes/zktecoAdms.ts#L130) and [`POST /api/oracle/v1/zkteco/verify-gate`](../server/routes/oracleCoreRouter.ts#L857) | Shared device trust defaults and browser-originated verification could affect physical gate decisions. | Production ADMS requires HTTPS, a header credential, a permitted source IP and an online registered device. Browser sessions cannot initiate production gate verification. Unknown devices fail closed. |
| RG-05 · Spreadsheet parser | High | [Dependency manifest](../package.json) and member spreadsheet uploads | The original SheetJS release carried high-severity parser advisories. | Locked the patched upstream 0.20.3 release with integrity metadata. Preserved spreadsheet import and export. [GHSA-4r6h-8v6p-xvw6](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6) · [GHSA-5pgg-2g8v-p4x9](https://github.com/advisories/GHSA-5pgg-2g8v-p4x9) |
| RG-06 · Receipt and stock integrity | High | [`POST /api/oracle/v1/billing/receipts`](../server/routes/oracleCoreRouter.ts#L2055) and [`GET /api/oracle/v1/payment-methods`](../server/routes/modules4to10Router.ts#L457) | Stock checks handled lines individually, and clients could supply a stock-posting option. An in-memory payment configuration could diverge from persisted records. | Aggregates quantities per SKU, locks in stable order, posts stock in the receipt transaction, and restricts cancellation. Reads channel policy from Oracle and checks it before posting new receipts. Existing receipt metadata updates return stored financial values. |
| RG-07 · Session controls | Medium | [Session cookie handling](../server/security/auth.ts#L206) and [`POST /api/auth/logout`](../server/routes/authRouter.ts#L179) | Proxy trust, session cookies, logout and role error handling were overly permissive in certain paths. | Trusts configured proxies only, applies production Secure/Lax cookies, honors session-only login, requires logout CSRF, preserves absolute expiry, shortens production idle expiry and fails on permission lookup errors. |
| RG-08 · Oracle startup and grants | Medium | [Oracle pool](../server/db/oracle.ts#L115), [`GET /api/oracle/v1/health`](../server/routes/oracleCoreRouter.ts#L341), and [local account provisioning](../database/01_create_user.sql#L9) | Pool startup and recovery lacked bounds, configuration details were exposed to privileged API callers, and application requests could run schema DDL. | Shares pool initialization, bounds retries and queues, closes failed pools, rejects known privileged Oracle accounts, returns coarse health, and moves production schema changes to deployment. |
| RG-09 · API and image validation | Medium | [ADMS photo validation](../server/security/schemas.ts#L667), [API error handling](../server/createApp.ts#L145), and [Vite configuration](../vite.config.ts) | Image fields trusted MIME labels or loose URL prefixes. Async errors could escape Express 4 handlers. Developer host settings were permissive. | Checks raster signatures and URL shape, forwards rejected handlers to a request-ID-bearing error handler, and limits Vite host and private source access. |
| RG-10 · Audit attribution | Medium | [`POST /api/oracle/v1/activity-logs/event`](../server/routes/modules4to10Router.ts#L734) and [`/api/oracle/v1/support/tickets/:id`](../server/routes/oracleOperationsRouter.ts#L1362) | Client-reported activity and server-confirmed operations could be mistaken for the same evidence. Some reply attribution came from the request. | Labels user-reported activity and uses authenticated staff identity for stored support replies. |

## Authentication and data handling

New and changed passwords use Argon2id with 19,456 KiB memory, two passes, parallelism one, a generated salt and a 32-byte output. The encoded record fits the existing `PASSWORD_HASH` column. Oracle logins migrate supported legacy PBKDF2-SHA256 hashes after successful verification and conditionally update the existing record. Password changes invalidate local sessions. Production uses a 30-minute idle timeout and 24-hour maximum session lifetime. Session and rate-limit state is owned by one Express process.

The branch avoids reading or rewriting earlier demo records in managed mode so clubs can migrate any locally entered records deliberately. Browser caches created by earlier releases require an explicit cleanup after any authorized export or migration.

## Remediation priorities and compatibility

1. Address production demo fallback, personal data exposure and the known spreadsheet advisories first. Managed deployments now require an API, including on a host that previously served the frontend alone.
2. Enforce authentication and role checks at the API, narrow browser and stream data, and validate device requests. Hosted staff sign-in requires the HTTPS ingress. Older ZKTeco devices may need a private gateway to supply the header credential.
3. Stage the Oracle migrations, payment policy and inventory posting changes. Existing club settings take precedence. Verify filtered payment methods and reconcile historical receipts before processing cancellations.
4. Prioritize Oracle-backed transactions for the remaining locker and membership workflows. Review MFA, shared sessions and audit retention after the core deployment and data controls are verified.

## Database changes and rollback

- `database/09_security_receipt_inventory.sql` adds the idempotent `RECEIPTS.INVENTORY_POSTED` flag. Existing rows default to zero because their stock history cannot be inferred reliably. Reconcile legacy cancellations through the normal inventory procedure.
- `database/10_role_defaults.sql` inserts only missing permission rows. Club overrides take precedence.
- `database/11_payment_method_defaults.sql` inserts the four built-in methods when the Oracle payment table is empty. Existing and archived configurations take precedence.
- `database/01_create_user.sql` prompts for the schema password and applies a finite tablespace quota. Tune the quota for the approved deployment.
- Roll back the application version while retaining the additive column and permission rows. Argon2id credentials require an Argon2id-capable application version. Keep an approved Oracle backup and a credential-compatible rollback build before rollout.
- Existing rows, users and passwords were preserved during this work. The migration and owner provisioning commands were prepared for an authorized operator and were left unapplied.

## Remaining risks and production gates

| Priority | Work still required |
| --- | --- |
| High | Locker assignment uses in-process assignment records and idempotency. Complimentary days also rely on an in-process idempotency cache. Persist the operations and idempotency keys in Oracle and test recovery and concurrent access before enabling those workflows in production. |
| High | Some renewal, visitor, training and academy payments span multiple coordinated operations. Move the financial and membership state changes into server-owned Oracle transactions and verify role and record-level access before rollout. |
| High | Confirm the actual Express deployment, Oracle TLS and grants, backup and restore, secret rotation, database data retention and device network isolation. Review old database provisioning and demo distribution before go-live. |
| High | Validate the new device credential handoff and receipt stock migration with representative staging records and the installed ZKTeco firmware. Ensure public ingress permits only the intended endpoints. |
| Medium | Move sessions and abuse limits to an approved shared store if deploying multiple Express workers. Evaluate MFA for privileged staff, and verify an operational password recovery procedure. |
| Medium | Establish biometric and Civil ID retention, export authorization, and monitoring. For user uploads, validate any external hosting policy and add scanning before introducing server-managed document uploads. |
| Medium | Establish signed audit retention off the application host and distinguish client observations from authoritative financial or device records. |

## Production deployment checklist

1. Provision a private Oracle service and dedicated runtime account. Reconcile existing schema upgrades through 08, apply migrations 09–11 and verify grants on staging. [Oracle setup](../database/README.md)
2. Establish the site profile and an owner with a unique password. Run `node --import tsx server/security/provisionOwner.ts` with `RAGNOS_OWNER_USERNAME`, `RAGNOS_OWNER_NAME` and `RAGNOS_BOOTSTRAP_PASSWORD` injected for that command only. Review role defaults and configured payment channels before granting staff access.
3. Set `NODE_ENV=production`, a fresh `SESSION_SECRET`, exact `ALLOWED_ORIGINS`, and the Oracle connection settings. Set `TRUST_PROXY` to the ingress address or private CIDR and have the ingress overwrite forwarded headers. Keep the console and database listener private.
4. Keep the standalone demo on a separate origin with fixture data. Managed builds use the authenticated Express API. Dev-only iframe behavior is available through `ALLOW_DEV_IFRAME_AUTH=true`.
5. Route ZKTeco through a private HTTPS gateway that puts the credential in `X-ZKTeco-Token`. Set `ZKTECO_ADMS_TOKEN`, `ZKTECO_ALLOWED_IPS`, and the permitted serials. Confirm successful authorized scans and denial for unregistered devices before enabling relay control.
6. Run the staging Oracle smoke test with `RAGNOS_RUN_ORACLE_INTEGRATION=1`, an explicitly selected staging connection, and `node --import tsx --test server/security/oracleIntegration.test.ts`. Exercise roles, payment-method authorization, receipt cancellation, stock reconciliation and the locker and membership workflows before promoting the build.

## Verification and score

- TypeScript and the Vite production build passed. The build warns about the size of the existing application bundle.
- The local suite reported 106 passing tests and one skipped Oracle integration test. The suite exercised session and role checks, invalid inputs, device access decisions and stock calculations. A local browser exercise signed in, opened all 15 modules and signed out. A separate browser exercise confirmed the managed static build refused sign-in without the API and did not cache demo state. Production startup without configuration exited before listening.
- A clean lockfile install succeeded. The baseline dependency scan reported one high-severity package with two advisories. The final `npm audit` reported zero known vulnerabilities.
- Oracle staging credentials, ZKTeco hardware and production ingress were unavailable. SQL migrations and owner provisioning require a staging run. The review used OWASP guidance as a reference. [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) · [OWASP API Security Top 10](https://owasp.org/www-project-api-security/) · [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

The score is a repository review, with 1 for a demonstrably effective control area, 0.5 for partial coverage and 0 for an important unmet control. The ten equally weighted areas are identity, sessions, authorization, privacy, input and uploads, Oracle, financial integrity, devices, dependencies and deployment. On that rubric the baseline is **3/10** and the proposed branch is **6/10**. Live production readiness remains subject to the gates above.

| Control | Baseline | Proposed |
| --- | ---: | ---: |
| Identity | 0.5 | 1 |
| Sessions | 0.5 | 0.5 |
| Authorization | 0.5 | 0.5 |
| Privacy | 0 | 0.5 |
| Input and uploads | 0.5 | 0.5 |
| Oracle | 0.5 | 0.5 |
| Financial integrity | 0 | 0.5 |
| Devices | 0 | 0.5 |
| Dependencies | 0 | 1 |
| Deployment | 0.5 | 0.5 |

## Files changed

| Area | Files |
| --- | --- |
| Runtime and deployment | `.env.example`, `.gitignore`, `server.ts`, `server/createApp.ts`, `vite.config.ts`, `README.md` |
| Browser | `src/App.tsx`, `src/components/auth/LoginScreen.tsx`, `src/components/billing/BillingModule.tsx`, `src/i18n/translations.ts`, `src/lib/services/ragnosService.ts`, `src/stores/useRagnosStore.ts` |
| API and services | `server/routes/authRouter.ts`, `server/routes/modules4to10Router.ts`, `server/routes/oracleCoreRouter.ts`, `server/routes/oracleOperationsRouter.ts`, `server/routes/zktecoAdms.ts`, `server/events/gateStream.ts`, `server/services/paymentMethods.ts`, `server/services/receiptInventory.ts`, `server/services/zktecoVerification.ts` |
| Security and dependencies | `server/security/asyncHandler.ts`, `server/security/auth.ts`, `server/security/password.ts`, `server/security/provisionOwner.ts`, `server/security/rbac.ts`, `server/security/runtimeConfig.ts`, `server/security/schemas.ts`, `package.json`, `package-lock.json` |
| Oracle and verification | `server/db/oracle.ts`, `database/01_create_user.sql`, `database/03_oracle_seed.sql`, `database/09_security_receipt_inventory.sql`, `database/10_role_defaults.sql`, `database/11_payment_method_defaults.sql`, `database/README.md`, `server/security/auditSuite.test.ts`, `server/security/hardening.test.ts`, `server/security/oracleIntegration.test.ts`, `server/security/security.test.ts`, `docs/security-audit.md` |
