# Duplicate prevention review

An occupied locker remains assigned until staff release it, even if the rental end date has passed. A member can renew their existing locker. The renewal must extend the booking and creates one new receipt. Releasing the locker makes the member eligible to book another.

Oracle locks the member and the locker before checking availability. A single transaction writes the booking, receipt, receipt line, and history. A unique index independently enforces one occupied locker per member. A repeat request with the same key and booking returns the original receipt. A stale release is rejected after a booking changes. The browser filters unavailable members and applies the managed change after confirmation from the server.

## Review by module

| Module | Duplicate control or remaining work |
| --- | --- |
| Dashboard | Read-only summaries use shared member, attendance, and receipt data. |
| Members | A provided Civil ID must be unique. Members may share a phone number. Import detects duplicates within the file as well as existing matches. Membership upgrade retries use the original member and plan, and complimentary grants record the request key with the expiry change. |
| Membership Plans | The existing record ID identifies updates. Distinct plans can share a label when their terms differ. |
| Billing and Receipts | Receipt numbers, IDs and request keys are unique in Oracle. A normal retry keeps the original receipt. The explicit receipt-copy action remains available. |
| Attendance | The event source ID identifies gate-event retries. Attendance can contain a real check-in and check-out for the same member. Hardware replay still needs staging verification. |
| Personal Training | The store blocks repeat creation of an identical active client, trainer, package and start date. Multi-terminal purchase and session logging still need server-owned transactions. |
| Lockers | Browser, API and Oracle enforce one occupied locker per member. Renewal and release target the current booking. Locker and receipt records commit together. |
| Academy | Oracle enrollment keys identify one member per program. The browser reuses an existing paid enrollment receipt. Receipt collection and enrollment still need a single server transaction across terminals. |
| Daily Visitors | The conversion UI blocks resubmission during processing. Existing local conversions reuse their member and receipt. Repeat visits remain allowed. Cross-terminal conversion needs a single server transaction. |
| Trainers and Staff | Staff codes are unique. Oracle and the browser prevent a second open clock-in for the same staff member and Kuwait attendance date. |
| Inventory | The SKU is unique after trimming and case folding. Managed item forms wait for Oracle before showing success. Stock adjustments remain a separate workflow. |
| Reports | Read-only totals use the underlying receipt and attendance records. Correct historical duplicates at their source so all reports agree. |
| Staff Activity Logs | Legitimate repeated events are retained. Feedback for a booking retry comes from the original booking without logging a second assignment. |
| Settings | Existing Oracle keys identify roles, staff login names, payment methods and individual registered devices. Separate payment labels can share a channel. |
| Support | Ticket and reply IDs identify records. Distinct replies may use the same text. |

## Staging rollout

1. Back up Oracle and run the preflight queries in migration 12. Resolve any returned groups with staff before applying the unique indexes. Preserve the receipt and booking history when reconciling locker assignments.
2. Apply migration 12 during a staging or maintenance window. It creates unique indexes, a complimentary-day grant table and default locker plans for an empty plans table. Rerun after any reported conflict is resolved. Managed startup checks that all required guards are present.
3. Sign in as two staff users. Try assigning different lockers to the same test member simultaneously. Confirm one success, one conflict, and one receipt and history entry. Confirm a retry returns the same receipt. Then renew the winner, reject a release submitted from a stale tab, release the current booking, and verify the member can book again.
4. Run the opt-in Oracle integration test and verify used data and policy settings in staging. Local tests cover the browser, fallback API and data handling. The local Oracle images could not start because container storage ran out of space. Run the database checks against the designated staging service before rollout. [Oracle setup](../database/README.md)
