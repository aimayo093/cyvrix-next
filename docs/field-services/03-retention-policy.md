# Field Services data retention policy (proposed management policy)

**Status:** proposed management retention policy adopted for implementation on 23 December 2026 and extended to applications, job photographs and routine-location fields on 2 January 2027, **pending final legal and data protection review by the adviser**. This document records a management decision only. It is not legal advice and must not be presented as professional legal approval.

## 1. Purpose and scope

This policy covers personal data and business records held in CYVRIX Field Services: engineer applications and accounts, completed work orders, completion reports, customer acknowledgements, contractual service delivery records, job photographs, routine location fields, accounting records, messages and legal holds.

The periods below are configurable by an authorised administrator in **Admin → Field services → Retention**. The privacy notice, `/engineer-network` wording, database configuration and daily retention job must stay consistent with the configuration.

## 2. Proposed periods (defaults)

| Record class | Proposed default | Runs from | Notes |
| --- | --- | --- | --- |
| Essential completed-work records: work orders, completion reports, customer acknowledgements, contractual service delivery records, job messages kept with the job | **6 years** | Final job or work-order closure (completion or cancellation) | After the period, personal fields are irreversibly anonymised because the database never hard-deletes these business records. |
| Accounting records: customer invoices, payments, credits/reversals, expenses and amounts paid or owed to engineers | **6 years** | End of the relevant financial year | Or longer where legally required. Financial year end defaults to 31 March and is configurable (month/day). |
| Non-essential job photographs | **6 years** | Final job closure | The stored file is securely deleted from private storage; the minimal tombstone row is anonymised later with the job record. Expense receipts follow accounting retention as financial evidence. |
| Routine location fields on closed applications (town, postcode area, travel radius, overnight travel) | **6 years** (2,192 days) | When the application closes | Kept with the application until deletion after six years. The engineer app does not collect GPS or location history. Job site addresses and postcode districts are part of the essential work record for six years. |
| Closed or abandoned engineer applications and accounts, CVs and documents | **6 years** | Closure or last change | Updated from 12 months on 2 January 2027. |
| Unconfirmed engineer registrations | **30 days** | Registration | Existing rule; daily job deletes them. |

All record classes default to six years; unconfirmed registrations are deleted after 30 days. The admin form and database checks enforce that photo retention does not exceed the work-record period.

## 3. What the daily retention job does

The daily `/api/cron/field-services` job runs these steps even while Field Services is switched off, because deletion was promised to data subjects:

1. Delete unconfirmed registrations after the configured unconfirmed period.
2. Delete closed or abandoned applications after the configured application period, unless the account still owes money, has an unanswered expense claim, or is under a legal hold.
3. Run the work-record retention job:
   - Identify closed jobs and partner work orders whose photo, work-record or accounting period has ended.
   - Load active legal holds and apply automatic blockers: unresolved disputes, unpaid issued customer invoices, amounts owed to engineers, claimed expenses. Any matching hold or blocker prevents every automatic action on that record.
   - In **dry-run** mode (the default while destructive deletion is off), record counts of what would be processed and change nothing.
   - In **apply** mode, remove eligible photograph and expense-receipt files through private storage first; only after successful file removal is the database tombstone updated. Failed removals leave the record untouched for the next run and mark the run failed.
   - Anonymise expired essential work records in one transaction: job, reports, events, job conversations/messages, photo tombstones, job assignments and customer signing-link records. Personal fields are overwritten with `[redacted]` / `Anonymised` (signer names and drawn signatures are cleared); the record's anonymisation timestamp is set and database guards refuse any further change.
   - Anonymise expired accounting personal details (customer invoice billing identity and notes, expense details, engineer name on amounts paid/owed) while keeping the financial amounts, dates and references needed for accounting. Engineer-issued invoices remain as issued accounting records because tax rules may require the issuer's details; keep them under the longer statutory period where needed.
   - Keep routine location fields on closed applications with the application until deletion after six years (default 2,192 days).
4. Write a `FieldRetentionRun` row containing counts only (no names, addresses or message contents) and an audit-log entry for each record action/legal-hold change.
5. Count item failures; a run with failures is marked `failed`, the cron returns HTTP 500, and the affected records stay in place for retry. A run that exceeds its time budget stops early and records `stoppedEarly`.

## 4. Legal holds

Authorised administrators can place a legal hold in **Admin → Field services → Retention** for a global scope or a specific job, partner work order, customer invoice, partner organisation or engineer profile. Categories are: unresolved dispute, investigation, insurance claim, litigation, regulatory requirement, outstanding financial obligation, or other, each with a checkable reason and optional internal note.

An active hold blocks automatic deletion/anonymisation of matching records, their linked invoices/partners/engineers, and all associated photos. Holds are released only by an authorised administrator with a release reason; both placement and release are audited. The following are held automatically without a manual hold:

- open customer invoice disputes;
- unpaid issued customer invoices (outstanding balance);
- amounts owed to engineers (`owed`);
- claimed expenses waiting for a decision.

## 5. Dry-run before destructive deletion

Destructive deletion is **off by default**. The admin can run a dry run at any time and review the counts. Enabling destructive deletion requires:

1. Saving the retention settings.
2. A completed dry run after the latest settings change with zero failures.
3. Typing `ENABLE DESTRUCTIVE RETENTION` to confirm.

Changing any retention period turns destructive deletion off again and requires a fresh dry run. The daily cron runs a dry run automatically while the switch is off.

## 6. Administrative configuration and audit

- Settings live in `FieldRetentionSetting` (singleton `default`); only `SUPER_ADMIN` and `ADMIN` may change them or place/release holds.
- `FieldLegalHold` and `FieldRetentionRun` are server-only tables with RLS and API-role privileges revoked, like the other Field Services tables.
- Actions write `AuditLog` rows (`field_retention.*`, `field_legal_hold.*`) with IDs and counts only, never customer or engineer names or message text.
- The database guards for FieldJob, events, reports, photos, expenses, earnings, customer invoices, partner work-order events and engineer conversations/messages permit only a one-way anonymisation transition and refuse later changes.

## 7. Review points still for the adviser and accountant

- Confirm the six-year work-record, accounting, application, photo and routine-location periods (or set the agreed values in admin).
- Confirm the financial year end used for accounting retention (default 31 March) and whether any record class requires a longer statutory period.
- Confirm the wording on international notification providers, photographing work on customer sites and messages retained with the job record.
- The policy must never be described as legally approved until that review is recorded. Do not open registration or publish the privacy policy while it says it is awaiting final confirmation.
