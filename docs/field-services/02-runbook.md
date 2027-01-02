# Field Services: switching on, running and recovering

## Switching on

1. Apply migrations `20261216120000_field_services_recruitment`,
   `20261216180000_field_services_jobs`, `20261217120000_field_services_photos`,
   `20261217150000_field_services_expenses`, `20261217160000_field_services_push`,
   `20261217180000_field_services_messages`, `20261217200000_field_services_invoices`,
   `20261218090000_field_services_partners_commercial`,
   `20261218100000_field_services_partner_rework`,
   `20261218120000_field_services_dispatch_sla`,
   `20261218140000_field_services_report_forms`,
   `20261218160000_field_services_customer_invoices`,
   `20261218180000_field_services_leave_notification_prefs`,
   `20261218190000_field_services_invoice_sequence_access`,
   `20261218200000_field_services_freeagent_photo_minimums`,
   `20261219090000_close_public_api_roles`,
   `20261223120000_field_services_job_message_retention`,
   `20261223130000_field_services_conversation_engineer_name`,
   `20261223160000_field_services_retention_policy`,
   `20261223170000_field_services_retention_review_fixes`,
   `20270102120000_field_services_references_interviews_agreements`,
   `20270102130000_field_services_sla_alerts`,
   `20270102140000_field_services_report_signing`,
   `20270102150000_field_services_multi_engineer_jobs` and
   `20270102160000_field_services_six_year_retention`
   (dry run first, then apply, with the founder's approval, as for every production
   migration). Apply each **before** deploying the code that uses it, and do not
   promote a branch in Vercel: Admin → Field services and the daily job read the
   tables even while the service is switched off.
2. Settle section 6 of `01-assessment.md`, including the proposed management retention policy in `03-retention-policy.md`.
3. Publish the privacy policy sections from `privacy-notice-draft.md` (engineers
   who register with us, and partner organisations and their people). Publishing
   emails every account holder. Engineer registration needs the first heading;
   partner registration needs the second. The proposed six-year retention periods
   remain subject to final legal and data protection review; do not describe them
   as legally approved, and do not publish the policy or open registration until
   that review is recorded and the published wording matches the configured
   retention settings.
4. In Admin → Field services → Services, review the seeded service catalogue and
   add or retire entries. In Rates & margins, set the target and minimum
   contribution margins and create/activate the customer and engineer rate cards
   (draft → submit for review → approve → activate). Configure partner
   organisations and their white-label arrangements in Partners, including each
   partner's agreed payment terms in days. In Dispatch,
   review the matching weights (default 30/25/20/15/10, total 100%) and add any
   active SLA policies you actually intend to keep; in Services add any
   service/category report fields you need; check the transaction pooler is
   configured before live dispatch/SLA traffic. Set
   `FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER` to the issuer name/address lines
   and optionally `FIELD_SERVICES_CUSTOMER_PAYMENT_DETAILS` before issuing any
   customer invoice. For FreeAgent, create an app in the FreeAgent Developer
   Dashboard, add a redirect URI such as
   `https://www.cyvrix.co.uk/api/admin/field-services/accounting/freeagent/complete`
   and set `FREEAGENT_CLIENT_ID`, `FREEAGENT_CLIENT_SECRET` and
   `FREEAGENT_REDIRECT_URI` (plus `FREEAGENT_SANDBOX=true` while testing against
   the sandbox). Connect it from Customer billing; sending an invoice creates a
   Draft in FreeAgent and never emails the customer from CYVRIX. Set a service's
   minimum report photos in Services if required. In Agreements, publish any
   reviewed agreement wording engineers must accept before approval (the system
   does not write or legally review it). In Dispatch, choose the administrator
   accounts that receive SLA warning and breach emails, or leave empty for none.
   For multi-engineer jobs enter Engineers needed on the job form (default 1);
   each accepted engineer gets their own assignment, report and pay. Do not
   publish rates, coverage or SLA claims on the public site.
5. For phone notifications (optional), make a key pair on your own computer with
   `npx web-push generate-vapid-keys` in this repository. In Vercel, set
   `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` for Production, the private one as
   Sensitive. Never paste the private key anywhere else. Keep the pair: changing
   it stops notifications on each phone until the engineer next opens the app.
   For invoices (optional), set `FIELD_SERVICES_INVOICE_ADDRESS` to the address
   engineers should put on an invoice to CYVRIX. Every engineer who can invoice sees
   it, and it stays on each invoice already sent.
   Then set `FIELD_SERVICES_ENABLED=true` for Production and redeploy.
   It must be a new build: pages built while it was off answer "not found".
6. Register with an address of your own. Check the welcome email arrives, confirm
   it, install the app on a real Android phone and a real iPhone, upload a PDF,
   and review yourself in Admin → Field services. Then create a test job, offer it
   to yourself, accept it on the phone, work through it, add photos with the camera
   and from the gallery, claim an expense with a photo of a receipt, and send a
   report. Turn notifications on in Profile, choose one notification category to
   turn off, lock the phone, and offer yourself another job. Also record a leave
   period covering a test job in Schedule and check the job cannot be offered
   during it, then remove the leave. Cancel
   the test jobs and refuse the claim rather than approving them, or they are
   recorded as money owed.
7. Check the public links: the Field Engineering card on the home and services pages and the footer link to `/field-services`, `/partner-registration` and `/engineer-network`; the footer Staff Sign In link opens `/admin/field-services` after staff sign-in. Navigation/Footer CMS can still override or extend these, but the code keeps the routes visible if a cached footer predates them.
8. Test the partner path: apply at `/partner-registration`, approve the
   application in Admin → Field services → Partners, set the password from the
   emailed link, add a site, create a work order, prepare and send a quotation,
   accept it as the partner, create the field job from the work order, and check
   the commercial snapshot, margin and SLA snapshot on the job page. Check the
   matching recommendations explain their scores. Test a service-specific
   report field, a customer signature and the Print / save PDF page as both
   staff and partner. Test a customer signing link from the report page: open it
   in a private window, sign, confirm the signed record shows on the report and
   the link cannot be used twice. Test references, an interview proposal and an
   agreement acceptance from a test engineer account, and a job needing two
   engineers with two offers and two reports. Then open Customer billing, create a draft invoice from
   the work order's accepted quotation or completed job, check the partner
   payment terms and due date, issue it, print it as the partner finance user,
   raise and resolve a dispute, record a partial test payment, download the CSV
   register and then reverse or void the test records. Do not leave test rate
   cards, test report fields, test invoices or test SLA policies active for real work.

Admin → Field services → Overview checks the privacy policy, the email, storage and
virus scanner settings, the notification keys, the invoice address and the switch. It cannot check the migration, the advice in
step 2, the phone tests or the navigation links. Partners, Services and Rates & margins
have their own tabs; rate cards only take effect once a version is active, and the
database refuses overlapping versions at the same precedence and scope.

Admin → Field services → Retention holds the proposed management retention
configuration, legal holds, dry-run control and run history. Defaults are six
years for completed-work records after final job/work-order closure, six years
from the financial year end (default 31 March) for accounting records, and six
years for closed applications and their documents, non-essential job photos and
routine location fields on closed applications. Unconfirmed registrations delete
after 30 days. Destructive deletion starts disabled. Save the settings, run a dry
run, review the counts, then type `ENABLE DESTRUCTIVE RETENTION` to enable; a
settings change disables destructive deletion again until a fresh clean dry run.
Place a legal hold before any unresolved dispute, investigation, insurance claim,
litigation or regulatory matter, or when money is outstanding. The daily job
still runs a dry run while destructive deletion is off.

| Variable | Effect | Unset |
| --- | --- | --- |
| `FIELD_SERVICES_ENABLED` | `true`, `1` or `on` opens `/field-services`, the app, uploads and emails. Registration also needs the privacy policy section | Off |
| `FIELD_SERVICES_REMINDERS` | `off` stops install reminders not yet sent | On |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Phone notifications. Both must be set and whole | Not offered; emails go out as usual |
| `FIELD_SERVICES_INVOICE_ADDRESS` | The address on engineers' invoices, under the company name. At least three parts, with commas or new lines between them | Engineers cannot send invoices. Payments can still be recorded |
| `FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER` | The issuer name and address lines printed on customer invoices, with new lines between them; frozen into each invoice at issue | Customer invoices cannot be issued |
| `FIELD_SERVICES_CUSTOMER_PAYMENT_DETAILS` | Optional payment instructions printed on issued customer invoices; frozen at issue | No payment instructions block is printed |
| `FREEAGENT_CLIENT_ID`, `FREEAGENT_CLIENT_SECRET`, `FREEAGENT_REDIRECT_URI` | FreeAgent OAuth app credentials and the exact callback URL registered in FreeAgent | FreeAgent connection card says not configured; manual CSV still works |
| `FREEAGENT_SANDBOX` | `true`, `1` or `on` uses `api.sandbox.freeagent.com` instead of production FreeAgent | Production FreeAgent API |
| `MALWARE_SCAN_URL`, `MALWARE_SCAN_API_KEY` | Verisys Antivirus API endpoint and API key. The UK-region scan endpoint is `https://gb1.api.av.ionxsolutions.com/v1/malware/scan/file` (EU/US/AP have their own region hosts); the key is sent as `X-API-Key` | Files get structural checks only, not an external malware scan |

It also uses `CRON_SECRET`, the email settings, `NEXT_PUBLIC_SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY`.

## Switching off

Remove `FIELD_SERVICES_ENABLED` and redeploy. `/field-services` and the app answer
404, engineers cannot use the app, and no email goes out. `/engineer-network` stays,
because it only explains how joining works; it says registration is not open and
links to the contact page instead. Admin → Field services keeps working, with a
notice, so records can still be looked after. Emails caused by changes made there
wait, and go out when it is switched on again. The app's icons, offline page and service worker
are plain files and can still be fetched; they hold nothing about anyone. Switching
off deletes nothing, but the daily job still deletes records that have reached
their time limit, because the privacy policy promises it. The code can also be
rolled back with the tables left in place: the older code never reads them.
**Do not roll back while engineers are signed in** to a version that does not know
the `ENGINEER` role; end their sessions first.

## When something goes wrong

| What | What happens | What to do |
| --- | --- | --- |
| Email provider down | Registrations still work; emails wait and retry | Nothing, or Send again on the engineer's page. See Field services → Emails |
| An email shows "Interrupted while sending" | It may have gone out | Ask the engineer, then Send again if not |
| File storage down | Uploads are refused and nothing is recorded | Try later |
| Log shows `orphaned upload` | A file was stored, its record was not, and the clean-up failed | Delete that path from the `engineer-documents` bucket, or from `job-photos` or `expense-receipts` if the log names it |
| A bad app release | The new version waits until each engineer presses Update | Fix `public/engineer-app/sw.js`, change `VERSION`, deploy |
| The service worker itself is faulty | Pages still come from the network | Deploy a `sw.js` that only calls `self.registration.unregister()` |
| Engineer loses a phone | Nothing private is stored on it, but they may be signed in | They reset their password, which signs out every device |
| The daily job reports `retention` | A file or a record could not be deleted, or a record was held. It was kept and will be tried again the next day | If it repeats, look for `retention` in the Vercel logs, check file storage and the database, then review Admin → Field services → Retention run history |
| A closed application must be kept longer, for example for a dispute | It is deleted after the configured application period; its page in Admin → Field services shows the date | Reopen it before then, or place a legal hold in Admin → Field services → Retention if it must be preserved despite closure |
| Records must be preserved during a dispute, investigation, insurance claim, litigation, regulatory matter or overdue payment | Automatic retention is paused for matching records | Place a legal hold in Admin → Field services → Retention with the category and reason; release it with a reason when resolved. Unpaid issued invoices, open disputes, owed pay and claimed expenses hold automatically |
| An engineer does not turn up, or is suspended during a job | A suspended engineer cannot see the site or go on | Open the job, then Take the job back, with what they are owed, and offer it again |
| A job was accepted with the wrong pay or time | Accepted terms are fixed | Take the job back, correct it and offer it again |
| Two people say they have the same job | Only as many as Engineers needed can hold it; each has their own assignment, report and pay | Check Engineers on this job; the extra offer closes when places are full |
| Several engineers are on a job and it needs cancelling | Cancelling is refused until they are taken off one at a time, so each person's pay is recorded | In End it early take each engineer off (recording what they are owed), then cancel the job |
| A customer signing link will not open or sign | It expires after 7 days, is cancelled when a new link is created, and works once | Create a new link from the report page and send that one |
| An SLA warning or breach email did not arrive | No recipients are configured, the job is paused/over, or the daily cron has not run yet | Choose recipients in Dispatch and press Check SLA alerts now; check Field services → Emails |
| A photo shows a person, a password or customer data | It stays until someone removes it | Open the job, then Remove under the photo, with a reason. The file is deleted for good |
| An expense was approved by mistake | It is owed, and the claim cannot be changed | Do not pay it or record it as paid. The admin has no undo, so have a developer correct the record |
| An engineer gets no notifications | They may be off, blocked on the phone, or signed out. The emails still go | Field services → Emails shows "phone notification" rows and what happened. Ask them to turn it off and on in Profile |
| The log shows `push not accepted` with 401 or 403 | The two keys are not a pair, or were changed | Check both in Vercel, then redeploy |
| A payment was recorded by mistake | — | Field services → Earnings → Paid → Recorded by mistake? |
| An invoice is wrong | Nobody can change it, not even the engineer | Open it, then Send it back with the reason. They send another, and what is owed stays the same |
| A payment on an invoice was recorded by mistake | It is undone for the whole invoice, not one job | Open the invoice, then Recorded by mistake? |
| An engineer charges VAT but was paid for the job without an invoice | A job recorded as paid cannot go on one | Put it back to owed under Earnings → Paid, ask them to invoice, then record the whole payment on the invoice |
| An account is past six years and still there | We owe that engineer money | Pay it and record it; the next daily run deletes the account |
| Someone asks for their data or its deletion | — | Use the privacy request process. Deleting the `User` row removes the profile, skills, documents' records, history and emails; delete the files in the `engineer-documents` bucket first. Job photos stay with the job's record: remove any that show the person from the job's page |

## Testing

```bash
npm run test:field-services          # rules, emails, service worker: no database
npm run test:field-services-billing  # customer billing rules: no database
npm run test:field-services-freeagent # FreeAgent mapping/OAuth helpers: no database
npm run test:field-retention         # retention date calculations and legal-hold matching: no database
npm run test:field-services-db       # recruitment through FreeAgent; needs a throwaway local Postgres; see the file's header
```
