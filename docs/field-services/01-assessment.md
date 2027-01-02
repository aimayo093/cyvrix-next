# Field Services: assessment, plan and what is built

Written 16 December 2026 from the code on `main` at `b6a6356`; updated 18
December 2026 for the partner portal and commercial engine. The founder's
specification (Cyvrix Field Services, 46 sections) is the source; section
numbers below are the specification's.

**Status: Phases 1, 3, 4, 5, 6 and the manual part of Phase 7, and a first
version of jobs and the engineer app, are built and switched off.** Phase 1
covers recruitment, registration, the application, staff review, the welcome
email and an installable app. Jobs (section 3a) covers creating a job, offering
it, accepting it, doing it, reporting on it, claiming expenses, engineers'
invoices and recording what is owed. Phase 3 adds the partner portal and work
orders; Phase 4 adds the configurable service catalogue, separate customer and
engineer rate cards, quotations, commercial snapshots and margin controls
(section 3b); Phase 5 adds the explainable matching engine, dispatch board views,
SLA policies, snapshots and countdowns, external SLA alert emails and
multi-engineer assignments (section 3c); Phase 6 adds configurable service
report forms, customer signature capture, print-ready report versions and a
customer-facing signing link (section 3d); Phase 7 adds customer invoices,
payment terms, receipts, disputes, aged-debt reporting, a manual accounting CSV
export and FreeAgent OAuth Draft invoice sync (section 3e). References,
interview scheduling and versioned agreement acceptances add the unblocked
Phase 2 application steps (section 3f). Per-service minimum report
photo counts are enforced in Phase 6. The public marketing pages
`/field-services`, `/partner-registration` and `/engineer-network` are
readable while field services is off, and are linked from the home/services
Field Engineering card, the service detail page and the site footer.
Registration, the partner portal, the engineer app and emails stay gated by
`FIELD_SERVICES_ENABLED=true` (and the privacy policy sections). Registration
stays closed until the privacy policy covers engineers (and partner
registration until it covers partner organisations and their people).
Self-billing and credit notes are deferred pending the accountant's decision;
phone verification, maps/routing, automatic allocation, separate partner finance
documents, message attachments, offline reporting, the rest of Phases 2 and 8 to
9 are a plan, not a feature. Section 5 gives the state of each phase.

## 1. What already exists, and what is reused

| Needed | What the site has | Decision |
| --- | --- | --- |
| Framework | Next.js 16 App Router, server actions, Prisma 7 on Supabase Postgres, Vercel | Extend it. No second application |
| Accounts and sign-in | Its own: `User`, scrypt passwords, HMAC session cookie, one `UserSession` row per device, TOTP for staff, self-service reset. Supabase Auth tables exist but are not used | Reused whole. One new role, `ENGINEER`. No second sign-in system |
| Email confirmation | `VerificationToken`: hashed, 24 hours, single use | Reused |
| Email sending | `lib/send-email.ts`: SMTP, then Resend | Reused; gained an optional HTML part |
| Reliable email | None: callers send inside the request | New `OutboxEmail` table |
| Private files | Supabase bucket with no policies, five-minute signed links, structural file checks, optional virus scanner | Same code, a separate `engineer-documents` bucket |
| Audit log | Append-only and hash-chained in the database | Reused |
| Customers | `ClientCompany` and `Contact`; `Organisation` for tender buyers and research targets | Phase 3 partners will be `ClientCompany` records with a partner flag, so there is no second customer list |
| Leads and quotes | `Lead`, `QuoteRequest`, `Proposal` | `/field-services` sends enquiries to the existing quote form |
| Work orders | `work_orders`: a title, free-text status and one assignee, used only by satisfaction surveys | Too thin to dispatch from. Phase 4 migrates it; it is not duplicated |
| Daily jobs | Three Vercel crons | One added, 07:30 UTC |
| Approvals with step-up codes | Procurement's Approval Centre | Reused for rate cards and payments in Phases 4 and 7 |

## 2. What does not exist

Searched for and not found in this repository: accounting integration (FreeAgent
OAuth was added in Phase 7), payments, SMS or WhatsApp sending, routing or maps,
ServiceNow, ConnectWise, HaloPSA or similar connectors, and any Cyvrix Nexus
integration. There is a read-only operations feed (`DECISIONS.md` §15) that could
carry field services figures later. Each of these needs an account, credentials
or a contract before it can be built, and none is claimed anywhere on the site.

## 3. Decisions made in Phase 1

- **The app lives at `cyvrix.co.uk/engineer-app`, not `engineer.cyvrix.co.uk`.**
  The specification prefers a subdomain if the architecture suits it. Here the
  session cookie belongs to the one host, so a subdomain would need either a
  cookie shared across every subdomain (which the specification warns against)
  or a second sign-in. The path gives a separate app identity, icon, scope and
  service worker, and needs no DNS change. Moving later means a redirect and a
  fresh install, so decide before many engineers install it.
- **The app has its own sign-in page** using the same sign-in action. An installed
  iPhone app opens anything outside its own address in a separate browser,
  which would not be signed in.
- **The service worker stores two files:** the offline page and its icon. No page,
  form, API reply or document is ever stored on the phone. There is no offline
  working, and the app says so plainly when the connection goes.
- **Off until switched on.** `FIELD_SERVICES_ENABLED` is an on switch. Registration
  also needs the privacy policy section to be published, checked on every
  registration.
- **Registering never reveals who has an account.** The form always answers "check
  your email"; the email tells the truth to the address's owner.
- **Approval is a person's decision with evidence.** The server refuses it until
  the address is confirmed, a skill has been verified (with how), the CV is
  accepted, no document is waiting, and the founder has recorded an engagement
  classification. The database refuses an approval with no classification even
  if the code is wrong. Uploading a certificate never marks it verified.
- **What an engineer prefers is not what they are.** The preference ("through my
  limited company") and CYVRIX's recorded classification are separate fields.
  Nothing copies one to the other, and only the founder records the second.
- **As little as needed is collected.** The first half of a postcode, no home
  address, no identity, right-to-work or bank documents, no location tracking.
  Upload tells people not to send identity documents.
- **Reviews are limited to administrators** (`ADMIN`, `SUPER_ADMIN`), and opening
  a document is audited.

## 3a. Decisions made for jobs

Built before partners and rate cards, at the founder's request (16 December
2026), because CYVRIX can already take work by hand: an administrator enters the
job and its pay. Partners and rate cards can fill the same record later.

- **A job is a new record (`FieldJob`), not `work_orders`.** That table drives
  satisfaction surveys and has a title, a free-text status and one assignee.
- **No customer charge is stored.** The specification forbids showing it to
  engineers, and nothing needs it yet. When it is added, keep it out of
  `FieldJob` and out of `job-views.ts`.
- **An offer hides the customer and the site.** Engineers see the town and the
  first half of the postcode. The address, contact and instructions appear once
  they accept, and go when the job is over or the engineer is suspended. The
  form refuses an offer whose wording names the customer, the contact or the
  first line of the address; it cannot catch every way of hinting at them.
- **Offering is a person's choice, and nobody bids.** Several engineers may hold
  an offer at the same pay and the first to accept gets it. The rules that
  cannot be outweighed: approved, every skill checked by a person, switched to
  available, and free at that time. Usual days and hours are shown, not enforced.
  Distance is not calculated: there is no mapping provider.
- **A job can need more than one engineer** (2 January 2027). Each accepted
  offer creates a `FieldJobAssignment` with its own progress, report, photos and
  pay; `engineersRequired` (1 to 20, default 1) controls how many places are
  filled. Offers stay open while places remain and close once enough have
  accepted. One accepted offer per engineer per job is kept by a partial unique
  index. The job-level status is derived from its active assignments: with one
  assignment it behaves exactly as before; with several it shows the furthest
  active stage, and the job completes only when every remaining assignment is
  complete (or released). The primary `engineerId`/`engineerName` fields follow
  the first active or completed assignment for compatibility; permissions,
  engineer views, photos, messages and reports use the assignment. Releasing or
  cancelling one engineer records that person's part separately. Cancelling a
  job with several active engineers is refused until they are taken off one at a
  time so each person's pay is recorded separately.
- **The agreed pay, terms and time cannot change after acceptance** (trigger).
  To change them, take the job back and offer it again.
- **Times come from the engineer pressing a button.** No location is read.
- **Reports are kept as sent.** A correction is a new version. "Agreed on site
  with" is a name the engineer typed, shown as that and not as a signature.
- **Photos are optional, and only our own copy is kept** (17 December 2026). The
  phone shrinks a picture and the server decodes it and saves it again as a plain
  JPEG. That drops the location and phone details, and anything attached to the
  file, so photos are not sent to the virus scanner. They can be added from
  arriving until the report is sent, and again if it is sent back, 20 to a report. Sending the report makes
  them part of it, and the database stops them changing.
- **Photos show the customer's premises, so they follow the site's rules.** The
  engineer sees their own while they hold the job; afterwards, only how many
  there were. Someone who takes the job over does not see the last engineer's.
  Pictures are passed through the server on each request, with no link to share.
- **Looking at a photo is not audited; adding and deleting one is.** Unlike a CV,
  photos are part of the report and load with it, so a line for each would bury
  the audit log without saying more than "opened the job".
- **An administrator can delete a photo, with a reason**, for one that shows a
  person or a password. The file goes; the reason and who did it stay.
- **The time shown is when we received a photo**, not when it was taken. Nothing
  here proves when or where a picture was taken, and no page says it does.
- **Approving a report records what is owed.** Ending a job early asks what is
  owed, because work already done may have to be paid for whatever the customer
  does. Only the founder records a payment, with its date and bank reference.
  The site moves no money and holds no bank details.
- **Expenses are claimed on the job they belong to** (17 December 2026), by the
  engineer who holds or held it: someone taken off a job may already have paid
  for a train. Each needs a receipt, or a reason there is none. Receipts are kept
  like photos, as our own copy, and can be opened by that engineer and by
  administrators. An administrator says yes to the whole amount or no with a
  reason, and the page shows the job's terms above the claims.
  Nothing checks a claim against those terms automatically. VAT is not recorded.
- **Engineers can invoice for work in the app** (17 December 2026). They choose
  from what we already owe them and add their own number, name and address. One
  amount can be on one invoice at a time (partial unique index), and an invoice
  cannot be altered once sent (trigger): it is withdrawn, or sent back with a
  reason, and another is sent. An administrator checks it; only the founder
  records the payment, once, for everything on it, and can undo one recorded by mistake.
- **No invoice is needed to be paid.** The founder can record a payment for a job
  with no invoice, and for an invoice nobody has checked, which accepts it.
  Being suspended does not stop someone invoicing for work already done.
- **Who can invoice follows CYVRIX's recorded classification**, not the
  engineer's preference: independent contractors and subcontracting companies.
  Employees and agency workers are told no invoice is needed. If the
  classification changes, an open invoice shows administrators a warning.
- **VAT is added at 20% when the engineer gives a VAT number**, worked out on the
  whole invoice to the nearest penny. The number's shape is checked, not whether
  it is theirs: the page links to the gov.uk checker. No other rate, the flat
  rate scheme, the construction reverse charge or CIS deductions are handled.
- **Expenses are not put on invoices.** They are paid back from the claim, which
  has the receipt. Whether a registered engineer should charge VAT on them is a
  question for the accountant (section 6).
- **No bank details are asked for or stored**, and no due date is shown, because
  no payment terms have been agreed. The admin shows how long each has waited.
- **A claim waiting for an answer holds up the application-retention deletion**, like money owed.
- **Notifications are per phone and off until the engineer turns them on.** The
  browser asks for permission only when they press the button, and the first
  notification proves it works. Signing out stops them on that phone; being signed
  out by time does not, or they would stop every eight hours. They come back by
  themselves when the same engineer signs in again on the same phone, and never
  for a different one. An iPhone needs the app installed first. A phone whose
  engineer has not signed in on it for about 30 days is forgotten with its session.
- **Messages are between an engineer and CYVRIX only** (17 December 2026). A job
  can be discussed while its offer is open, and from accepting it onwards, even
  after the engineer is off it, because pay or an expense may need settling. The
  general conversation is open to anyone with a confirmed email address and an
  open account, including when suspended or refused. Engineers see our side only as "CYVRIX"; administrators
  see which of them wrote.
- **A message cannot give the customer away early.** Until the engineer has the
  job, one that names the customer, the contact, their number or the first line
  of the address is refused, as in an offer. It cannot catch every hint.
- **One email for each unread batch.** More messages send nothing until the first
  is read or 12 hours pass. A message about a job goes to whoever created it, a
  general one to whoever last wrote to that engineer, or to every administrator.
- **Urgent is for an engineer with the job in hand**, and tells every
  administrator at once. It is not an emergency line: the page says to call 999.
- **New messages appear within about 20 seconds while a page is open.** It asks
  again rather than holding a connection open, because the database has few to spare.
- **Leave is absolute; the weekly schedule is a preference** (17 December 2026).
  Engineers record one-off leave periods on the Schedule page (up to 20 future
  periods, each up to 60 days, stored in `availability.leave`). A job that
  overlaps recorded leave cannot be offered or accepted and is flagged in
  matching; jobs outside usual days or hours still only get a matching note.
  Phone notification choices are per category in Profile and stored in
  `EngineerProfile.pushPrefs`; they never stop emails.
- **Not built:** files in messages (photos and receipts go on the job), notes
  only staff can see, messages with partners, and deleting one message.
- **Job emails carry no customer, address or amount**, nor the reasons and
  messages people type, which might name one. Those are read in the app. Staff updates go to
  whoever created the job.
- **Deleting an engineer keeps the work, including job messages.** The
  application-retention deletion removes the account; the job, report, payment and messages about the
  job stay with the name on them. Each conversation snapshots the engineer's name
  when it opens. The general conversation goes with the account. Staff can read
  the kept messages on the job page after the account is gone. An account still
  owed money, or holding a job, cannot be deleted (database constraint).
- **Records now have a proposed six-year retention policy** (founder, 23
  December 2026; extended to applications, photos and routine-location fields on
  2 January 2027), pending final legal and data protection review: six years
  from final job/work-order closure for essential work orders, completion
  reports, customer acknowledgements and contractual delivery records; six years
  from the relevant financial year end for accounting records, or longer where
  required; six years for closed applications, CVs and documents, non-essential
  job photographs and routine-location fields kept with the application;
  unconfirmed registrations still delete after 30 days. All configurable by
  administrators with legal holds, dry-run and audit. See
  `03-retention-policy.md`. No legal approval is recorded.

## 3b. Decisions made for partners and the commercial engine

- **Partners have their own tables and organisations, not a second customer
  list.** `PartnerOrganisation`, `PartnerMembership`, `PartnerSite`,
  `PartnerWorkOrder`, `WorkOrderQuotation`, `PartnerWorkOrderEvent` and
  `PartnerMessage` are separate from `ClientCompany` and from engineer records.
  A partner account is an ordinary `CLIENT` sign-in attached to a membership;
  `partnerMembership.role` carries the organisation permissions (organisation
  administrator, dispatch requester, technical contact, finance user, read-only
  reporting user). Every portal query is scoped to the membership's
  organisation, and another organisation's records read as not found.
- **The portal keeps work orders apart from jobs.** A partner's work order
  carries its commercial and customer-facing lifecycle; when an administrator
  creates a field job, the job's operational status is mirrored back onto the
  work order. This keeps one source of truth for operational transitions while
  preserving partner-facing status and history. If a partner asks for rework
  after completion, the linked field job is reopened to `rework_required` so
  the engineer can send a new report; any payment already recorded stays as it
  is and a second approval does not create a duplicate payment obligation.
- **White-label is configuration, not impersonation.** Brand name, report
  template, contact rules, on-site identification, escalation and
  confidentiality are recorded on the partner organisation and shown to the
  partner. The system never presents another organisation's identity as its own.
- **The service catalogue is data.** `ServiceCatalogueItem` and
  `ServiceCatalogueSkill` hold requirements (skills, experience, certifications,
  tools, insurance, security, duration, SLA, pricing, reporting, evidence and
  regional availability). The migration seeds a starting catalogue from the
  specification; administrators edit or retire entries in Admin → Field
  services → Services without a deploy.
- **Customer and engineer rate cards are independent and versioned.** Both
  sides use `RateCard`, `RateCardVersion` and `RateCardEntry`, with statuses
  draft → under review → approved → active → expired → archived and inclusive
  effective dates. Only a draft version can be edited; active versions are frozen
  by database trigger. Customer precedence is contract reference, customer,
  regional, standard; engineer precedence is classification, regional, standard.
  A tie at the same precedence and specificity is refused rather than guessed.
- **Prices are snapshotted, not recalculated.** `FieldJobCommercial` stores the
  customer charge (excluding VAT), VAT rate, other direct costs and rate-version
  references, separate from `FieldJob` and never selected by `job-views.ts`.
  The customer charge and engineer pay are fixed once the job leaves draft; the
  accepted pay on an offer stays frozen as before. An accepted partner quotation
  is an approved job-specific price override.
- **Money is integer pence and VAT is separate.** Contribution is customer charge
  minus engineer pay, travel, other direct costs and approved expenses; margin is
  basis points. Customer revenue and VAT are never mixed. This build supports
  0% and 20% VAT only; the Construction Industry Scheme, VAT reverse charge,
  flat-rate scheme and CIS deductions are not handled (section 6).
- **Margin controls never block legally due engineer pay.** Below the configured
  minimum contribution margin only the founder can approve, with a written
  reason. Below target is warned, not blocked. Admin and founder roles manage
  commercial settings; `FINANCE_VIEWER` can view margins; engineers and partners
  never see engineer pay, margins or other partners' commercial terms.
- **Partner registration is gated by the privacy policy.** Partner registration
  needs the published privacy policy to include the partner section in
  `privacy-notice-draft.md`, just as engineer registration needs the engineer
  section.

## 3c. Decisions made for matching, dispatch and SLA

- **Eligibility is absolute; scoring only ranks engineers who are already
  eligible.** Approved account, active user, accepting work, every required
  skill verified by a person, and no overlapping held job are checked before a
  score exists. Nothing, however high the score, bypasses those filters.
- **Matching is deterministic and explainable.** Default weights are technical
  skill 30%, geographic suitability 25%, availability 20%, relevant service
  quality 15% and commercial suitability 10%, adjustable by administrators in
  Admin → Field services → Dispatch and forced to total 100% (also by database
  check). Each recommendation shows every factor's score, weighted contribution
  and a plain-English reason. Ties break by name then id.
- **Geographic suitability uses recorded postcode area and travel radius, not
  distance.** No mapping or routing provider is configured, so straight-line
  and journey distances are not calculated and the UI says so. A geographic map
  is therefore not shown; coverage is shown as real approved-engineer counts
  and verified skills by postcode area.
- **Fairness by construction.** No protected characteristics or irrelevant
  personal data are inputs. Limited assignment history scores neutrally rather
  than as a penalty, and declined offers are never counted. Quality uses only
  completed assignments and reports returned for rework.
- **Dispatch views are real data only.** List, Kanban, calendar, timeline,
  engineer workload, coverage and partner-queue views show existing jobs and
  partner work orders; there are no simulated engineers or invented SLAs.
  Automatic allocation, customer-specific board filters and maps remain unbuilt.
- **External SLA alerts are emails to configured administrator accounts**
  (2 January 2027). In Dispatch, administrators choose up to 20 active
  `ADMIN`/`SUPER_ADMIN` accounts; leaving the list empty turns alerts off. When
  an unmet target is inside its warning lead time or breached, one email per
  job, target, state and recipient is queued through the outbox. The outbox
  dedupe key prevents repeats, a warning that becomes a breach is not sent late
  (the breach email takes over), and paused, draft, completed or cancelled jobs
  do not alert. The daily field-services cron runs the scan and there is a
  Check SLA alerts now button in Dispatch. Vercel Hobby only runs daily crons, so
  a warning can arrive after its lead time on that plan; a breach is still
  reported. This is not a paging or SMS service.
- **SLA policies are configurable and snapshotted.** Policies set working days,
  working hours, holidays and targets for acknowledgement, engineer acceptance,
  arrival, restoration and resolution after the scheduled start. Deadlines use
  business minutes in Europe/London; no other time zone is supported in this
  build, and the UI says Europe/London only. The most specific active policy
  matching a partner work order's country, partner, service category and
  service level is applied automatically when the field job is created; staff
  can apply one manually while a job is a draft. The snapshot is fixed after
  the draft and policy edits do not change existing jobs.
- **Holds pause the clock.** Moving a job on hold records the pause; resuming
  shifts outstanding deadlines by the paused time. Breach and warning states
  are calculated from real job events, with due-soon warnings configured in
  minutes. Warnings and breaches are shown on the job and dispatch views and
  are also emailed to configured administrators through the outbox (section
  3c); without recipients, or before the daily cron/manual check runs, the
  warning remains visible in the app only.
- **Dispatch is not to be switched on before the transaction pooler.**
  `DATABASE_URL` still uses the session pooler with 15 connections (section 7);
  configure the transaction pooler before running live dispatch/SLA traffic.

## 3d. Decisions made for report forms, signatures and PDF reports

- **Report forms are configurable data (`ReportFormField`).** Administrators
  add fields scoped to a service, a service category or all work, with a
  stable key, label, type (short text, long text, number, date, yes/no or
  choose-from-list), required flag, options, help text and sort order. A
  service-specific field with the same key overrides a category field, then a
  global field. Retired fields are kept so old reports still display labels.
- **Answers and signatures are snapshotted with the report version.** The
  engineer's answers are validated and cleaned on the server, stored in
  `FieldJobReport.answers`, and included in the report immutability trigger: a
  sent version cannot have its answers or signature changed. A correction is a
  new report version.
- **A customer signature is optional and evidence, not proof of identity.** The
  signature pad captures a small PNG in the browser; the server validates its
  format, PNG magic bytes and size, and requires the name of the person who
  signed. It is labelled as recorded by the engineer, not as a verified
  digital signature. No signature is collected without the customer's
  agreement; the engineer can leave it blank.
- **Print-ready report pages, with PDF via the browser.** Staff and partners
  can open an approved report version at a dedicated print page and use the
  browser's Print / Save as PDF. No server-side PDF library is added; this keeps
  the dependency surface small and renders the same immutable version. Partner
  pages show the partner's recorded white-label brand/report note only when
  configured by CYVRIX; approved evidence photos are served through a separate
  partner-authorised route scoped to that organisation's work orders.
- **Minimum photos can be configured per service.** `ServiceCatalogueItem.minimumPhotos`
  (0 to 20, default 0) is edited in Admin → Field services → Services. The
  engineer's report page shows the requirement and `submitReport` refuses a
  report until enough of that engineer's unsent photos are attached (they are
  then frozen with the report version).
- **Customers can sign through a separate single-use link** (2 January 2027).
  An administrator or the approved engineer who submitted the report version
  can create a seven-day signing link from the report page or the engineer's job
  page. Only a SHA-256 hash of the token is stored. The public page at
  `/report-sign/<token>` shows the report text (not photos, site contact or
  internal notes) and records the signer's typed name, drawn PNG signature and
  time, validated on the server and rate limited. Creating a new link revokes any
  unused one; signing is single-use and immutable under database trigger. The
  signature is stored separately in `FieldReportSigningLink` so the report text
  stays frozen; it is displayed on staff report pages and print pages, and the
  signing page states it is a drawn signature, not a verified digital
  certificate. Retention anonymises the signer name and signature with the work
  record after the proposed six-year period.
- **Still missing from Phase 6:** offline report capture (deliberately not added
  without a privacy assessment). The engineer's device browser remains a signing
  surface too; the link is an alternative, not a customer portal account.

## 3e. Decisions made for customer invoices, payment terms and disputes

- **Customer invoices are raised from the accepted commercial record, not
  retyped.** A staff draft from a partner work order snapshots the accepted
  quotation's lines and totals when there is one, otherwise the linked
  completed job's `FieldJobCommercial` charge and VAT treatment. A completed
  job without a partner work order can be invoiced from its commercial snapshot.
  One active invoice is allowed per work order and per job by partial unique
  indexes; voiding an invoice frees the source for a fresh invoice.
- **Issued invoices are frozen.** Drafts may be edited before issue. On issue
  the server records the issue date, due date calculated from the invoice's
  payment terms (0 to 120 days), the issuer name/address snapshot from
  `FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER` and optional payment instructions
  from `FIELD_SERVICES_CUSTOMER_PAYMENT_DETAILS`. Database triggers freeze the
  bill-to, lines, totals, VAT, source links, dates and issuer snapshot once
  issued. Lines, payments, disputes and history are append-only, with only the
  controlled transitions allowed. Voiding keeps the record and needs a reason;
  an invoice with recorded payments must have those reversed first.
- **Partner payment terms are configuration.** `PartnerOrganisation.paymentTermsDays`
  defaults to 30 and is set on the partner's admin page; the draft copies it
  and staff may override the draft terms before issue. Due dates are calendar
  days from the issue date and are displayed as date-only values in UTC.
- **Receipts are recorded, never moved.** Only the founder can record or
  reverse a customer payment. Partial payments are allowed; the balance updates
  automatically. The site holds no bank details and moves no money. A reversal
  keeps the original payment row and records who reversed it and why.
- **Disputes are their own record.** Organisation administrators and finance
  users can open one dispute at a time on an issued invoice and withdraw it
  while open; staff resolve it with a written note. An open dispute pauses
  payment recording and shows the invoice as disputed in aged-debt views.
- **Partner visibility is scoped.** Only `org_admin` and `finance_user` partner
  roles see invoices. Drafts are staff-only; issued and void invoices are
  visible only inside the owning organisation. The invoice print page is
  print-ready and uses the same browser Print / Save as PDF approach as reports
  and engineers' invoices.
- **Accounting uses FreeAgent, with a manual CSV fallback.** The admin Customer
  billing tab shows outstanding, overdue, disputed and paid figures, aged-debt
  buckets and a downloadable CSV register of issued/void invoices and payments.
  An administrator can connect FreeAgent via OAuth 2.0 (tokens sealed with
  `AUTH_SECRET` in a server-only table) and send an issued invoice as a
  **Draft** in FreeAgent; CYVRIX never emails the customer from that sync, and
  FreeAgent handles sending, external status and payments. Existing contacts
  are matched by organisation name or billing email; otherwise one is created
  with the invoice's billing details. FreeAgent requires
  `FREEAGENT_CLIENT_ID`, `FREEAGENT_CLIENT_SECRET` and
  `FREEAGENT_REDIRECT_URI` (and optional `FREEAGENT_SANDBOX=true`). Duplicate
  uploads are prevented per local invoice by `FreeAgentInvoiceLink`. Self-billing,
  credit notes and multi-currency are not built yet; only GBP and 0%/20% VAT are
  handled, consistent with the rest of the field services build.
- **Operational requirement:** set `FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER`
  before issuing invoices; issuing is refused without it. The issuer and
  payment details are frozen into each issued invoice so later environment
  changes do not rewrite history.

## 3f. Decisions made for references, interviews and agreements

- **References are collected in the application** (2 January 2027). An
  applicant lists two to five referees (name, organisation, relationship, and an
  email address or phone number). Two are required before submitting. Staff
  record a check with how it was verified; a checked reference stays on the
  record and the applicant cannot remove it. No email is sent to referees; staff
  check them directly. References are deleted with the application under the
  configured application retention period (six years by default).
- **Interviews are staff-proposed slots the engineer accepts or declines.**
  Staff propose a future UK-time slot (15 to 240 minutes, phone, video or in
  person, optional details) from the engineer's admin page; the engineer sees
  proposed and booked interviews in the app and can accept one proposed time.
  Accepting cancels any other proposed slots. Staff can cancel with a reason or
  mark a scheduled interview complete with an outcome note. Email notifications
  go through the outbox; details are read in the app, not in the email.
- **Agreements are admin-managed, versioned wording; legal text is user-side.**
  `EngineerAgreement` holds drafts and immutable published/retired versions
  keyed by a stable key; publishing a version freezes its wording by database
  trigger and retires the previous published version for the same key.
  Engineers accept each published version in the app; `EngineerAgreementAcceptance`
  records the profile, version, title, SHA-256 of the wording, typed name and
  timestamp and can never be rewritten. A required published version blocks
  submission and approval until accepted. The system does not write or legally
  review agreements; the reviewed wording still has to be supplied in
  Admin → Field services → Agreements. Retiring a version keeps existing
  acceptances.

## 4. Email

| Email | When | Stops when |
| --- | --- | --- |
| Welcome, with confirmation and install links | On registration | Never repeated unless staff press Send again |
| Install reminders | 24 hours, 72 hours, 7 days | The app is seen installed, reminders are off, or the application is closed |
| Status changes | Submitted, more information, assessment, conditional, approved, suspended, not accepted | — |
| Job offer | An offer is made | The offer has ended before it is sent |
| Job updates to the engineer | Taken off, site changed, report sent back or approved, cancelled, expense approved or refused, payment recorded | The job has moved on |
| Job updates to staff | Accepted, declined, given up, on hold, report sent, expense claimed | The person no longer manages jobs |
| Invoice updates to the engineer | Sent back, payment recorded or corrected. One for the whole invoice, not one for each job | The invoice has changed again |
| New invoice, to staff | An engineer sends one. It goes to every administrator | It was withdrawn or dealt with first |
| New message, to the engineer | An administrator writes, and nothing from us is already waiting unread | It has been read in the app, or the engineer can no longer discuss the job |
| New message, to staff | An engineer writes, and nothing from them is already waiting unread. An urgent one is sent even so, but at most every 10 minutes while unread | It has been read |
| Interview invitation, confirmation or cancellation | Staff propose, engineer books, staff cancel | The interview has changed since |
| SLA warning or breach | An unmet target is in the lead time or breached, to configured administrators | The job is over, paused, or the SLA state changed; deduped per job/target/state/recipient |
| "You already have an account" | Someone registers with a used address | At most one a day |

Each is a row written with the event that owes it, so a mail outage loses
nothing and nobody is emailed twice. New ones go straight after the response;
retries (5 minutes, 30 minutes, 2 hours, 12 hours, then daily, six tries) go when
the next email is sent or the daily job runs. A run that dies mid-send is marked
failed, not repeated. "Sent" means the mail provider accepted it.

**Phone notifications** go with five of these: job offers, job updates to the
engineer, invoice updates, messages to the engineer and status changes. Each is its own row in the same table, written only
if the engineer has a phone turned on at that moment. It is tried once, because a
phone should not buzz about old news and the email carries the same message.
It goes before any emails waiting, and whether or not email is working.
"Sent" means the browser maker's service accepted it, not that it was shown.

Installed, standalone use and unknown are recorded separately, and only from
what the browser reports. A link click is never counted.

## 5. Specification coverage

| Phase | Scope | State |
| --- | --- | --- |
| 0 | Assessment, security model, plan | Done: this document |
| 1 | Recruitment pages, registration, profile, documents, approval, invitation | Built, switched off except the public `/engineer-network` page and the admin. Includes references, staff-proposed interviews and versioned agreement acceptances (2 January 2027). Not built: phone verification, photo uploads |
| 2 | Engineer app | Part built with Phase 1: identity, install page, home, application, availability, jobs, messages, earnings, notifications, recorded leave/time off that blocks offers during those periods, per-category phone notification choices, references, interviews and agreement acceptance. Not built: phone verification |
| 3 | Partner portal | Built, switched off with field services: registration and approval, organisation team roles, sites, work orders, quotations and approval, bulk CSV request import, completion acceptance/rework, work-order and general messages, white-label settings, admin partner pages. Not built: separate finance documents/invoices UI; message attachments |
| 4 | Service catalogue, rate cards, quotations, margins | Built: service catalogue, customer and engineer rate cards with versioning and effective dates, deterministic resolution, margin controls, job commercial snapshots, accepted quotations, admin pages. Not built: using an accepted quotation to generate a customer invoice (Phase 7); multicurrency accounting/exchange-rate records beyond storing a currency code |
| 5 | Matching, dispatch, offers, SLA | Built: eligibility rules, explainable weighted matching, dispatch views (list, Kanban, calendar, timeline, workload, coverage, partner queue), configurable SLA policies, per-job SLA snapshots, pause/resume on hold, warnings and lateness, multi-engineer assignments with per-engineer offers/progress/reports/pay, and external SLA alert emails to configured administrators (2 January 2027). Not built: maps/routing distances, automatic offers/allocation, customer-specific board permissions beyond existing partner scoping |
| 6 | On-site work, evidence, reports | Built: progress, holds with reasons, written report versions, photos, enforced per-service minimum photo counts, configurable service/category report fields, optional customer signature capture, print-ready report versions with PDF via browser print, partner-authorised approved photo access, and a separate single-use customer signing link (2 January 2027). Not built: offline reporting |
| 7 | Quality, earnings, expenses, invoicing | Built: report review and rework, amounts owed, expense claims, engineers' invoices, payments recorded by the founder, customer invoices from accepted quotations or completed jobs, partner payment terms and due dates, receipts and reversals, partner disputes, aged-debt view, CSV register, and FreeAgent OAuth connection with Draft invoice sync. Not built: self-billing, credit notes/refunds and multi-currency accounting; FreeAgent needs app credentials and a connected account |
| 8 | Nexus and AI agents | Not started. No Nexus contract exists here. Engineer data must not reach the DeepSeek agents (`DECISIONS.md` §20, D4) |
| 9 | Hardening and launch | Not started |

Build order from here: still settle the reviewed agreement wording (the
acceptance framework is built), the proposed retention policy and the privacy
policy sections with the adviser, configure the transaction pooler (section 7)
before live dispatch/SLA use, and give the accountant the payment terms, VAT and
self-billing decisions. Create a FreeAgent developer app, set its environment
variables and connect it in Customer billing; the manual CSV register remains
available as a fallback. Configure agreement drafts, interview times and SLA
alert recipients in Admin → Field services, and check that the privacy notice
covers the signing link's signer name and signature. Phase 8 Nexus
reporting/agents remains blocked because no Nexus contract exists; keep engineer
data away from the DeepSeek agents. The remaining gaps are phone verification,
maps/routing distances, automatic allocation, customer-specific dispatch board
permissions, separate partner finance documents, message attachments, offline
reporting, self-billing/credit notes/multi-currency accounting, Phase 9
hardening and real-device testing. Phases 3 to 7 are ready for setup and
testing now, but field services and partner registration remain switched off
until the launch steps in the runbook are completed, and destructive retention
deletion remains off until a reviewed dry run is enabled.

## 6. To settle before switching on

These are decisions and professional advice, not software. The software
records the outcomes; it does not make the arrangement compliant.

1. **How engineers will be engaged.** Employment status, IR35 and off-payroll
   rules, and whether supplying engineers to other businesses makes CYVRIX an
   employment business under the 2003 Conduct Regulations.
2. **Contracts.** A reviewed subcontractor agreement, confidentiality terms, code
   of conduct, and payment and expense terms. None has been written or
   generated. The versioned acceptance framework is built in Admin → Field
   services → Agreements; the wording still has to be supplied and reviewed, and
   nothing is shown to engineers until a version is published.
3. **Insurance.** What CYVRIX's own policies cover when a subcontractor is on a
   client's site, and what each engineer must hold.
4. **Right to work, and health and safety**, for anyone sent to a site.
5. **Privacy and retention.** The policy wording in `privacy-notice-draft.md`
   and the proposed management retention policy in `03-retention-policy.md`.
   Closed and abandoned applications are kept for six years (extended from 12
   months on 2 January 2027) and unconfirmed registrations for 30 days; the
   daily job deletes both. The proposed six-year completed-work, accounting,
   application, photo and location retention periods, configurable admin
   settings and legal holds were
   adopted as management policy on 23 December 2026 subject to final legal and
   data protection review; do not describe them as legally approved. Destructive
   deletion is off by default and needs a clean dry run after the latest settings
   change before it can be enabled.
6. **Virus scanning.** Uploads from the public are now possible. They get the
   site's structural checks; a real Verisys Antivirus scan runs only if
   `MALWARE_SCAN_URL` and `MALWARE_SCAN_API_KEY` are set (UK endpoint:
   `https://gb1.api.av.ionxsolutions.com/v1/malware/scan/file`). Set one before
   opening registration.

7. **Tax on what engineers are paid.** Ask an accountant: whether the Construction
   Industry Scheme or its VAT reverse charge covers any of the work, how expenses
   should be treated for VAT, and whether the invoice the app makes meets HMRC's
   rules. The app assumes none of them applies. Also agree when invoices are due.
8. **Customer charging and rate cards.** Before using customer rate cards and
   quotations for real work, agree the contract rates, which rate kinds apply
   (hourly, half-day, daily, fixed, call-outs, out-of-hours, travel, mileage,
   materials, cancellation and no-access), the minimum and target contribution
   margins, who may approve an override below the minimum, and the customer
   payment terms. Quotations and these rate cards are commercial records, not
   invoices; customer invoicing and accounting are Phase 7.
9. **Partner onboarding and white-label authority.** Agree the partner terms,
   insurance and compliance evidence expected, and which white-label arrangements
   are contractually authorised before approving partner organisations or setting
   a white-label brand or report template.

## 7. Risks and known limits

- The daily job is the only timer, so a retry or reminder can be up to a day
  late unless other email traffic prompts it sooner.
- The site reaches Postgres through a session pooler with 15 connections
  (`DECISIONS.md` §7). Dispatch in Phase 5 should not start until
  `DATABASE_URL` uses the transaction pooler.
- A single account has a single role. A client's employee who also wants to be an
  engineer needs a second email address; the form tells them so by email.
- Application and device tests so far are in a desktop browser at phone size. **No
  physical Android phone or iPhone has been used.** Installation, the iPhone
  steps, file upload from a phone and notifications arriving on a locked one
  still need checking on real devices.
