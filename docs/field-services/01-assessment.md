# Field Services: assessment, plan and what is built

Written 16 December 2026 from the code on `main` at `b6a6356`. The founder's
specification (Cyvrix Field Services, 46 sections) is the source; section
numbers below are the specification's.

**Status: Phase 1 is built and switched off.** It covers recruitment,
registration, the application, staff review, the welcome email and an
installable app. Only `/engineer-network`, which explains how joining
works, is public until `FIELD_SERVICES_ENABLED=true` is set,
and registration stays closed until the privacy policy covers engineers. Phases 2 to 9 are plans, not features.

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

Searched for and not found in this repository: Xero or any accounting
integration, payments, SMS or WhatsApp sending, web push, routing or maps,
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

## 4. Email

| Email | When | Stops when |
| --- | --- | --- |
| Welcome, with confirmation and install links | On registration | Never repeated unless staff press Send again |
| Install reminders | 24 hours, 72 hours, 7 days | The app is seen installed, reminders are off, or the application is closed |
| Status changes | Submitted, more information, assessment, conditional, approved, suspended, not accepted | — |
| "You already have an account" | Someone registers with a used address | At most one a day |

Each is a row written with the event that owes it, so a mail outage loses
nothing and nobody is emailed twice. New ones go straight after the response;
retries (5 minutes, 30 minutes, 2 hours, 12 hours, then daily, six tries) go when
the next email is sent or the daily job runs. A run that dies mid-send is marked
failed, not repeated. "Sent" means the mail provider accepted it.

Installed, standalone use and unknown are recorded separately, and only from
what the browser reports. A link click is never counted.

## 5. Specification coverage

| Phase | Scope | State |
| --- | --- | --- |
| 0 | Assessment, security model, plan | Done: this document |
| 1 | Recruitment pages, registration, profile, documents, approval, invitation | Built, switched off except the public `/engineer-network` page and the admin. Not built: agreements (stage 9), references, interview scheduling, phone verification, photo uploads |
| 2 | Engineer app | Part built with Phase 1: identity, install page, home, application, availability. Not built: push notifications, calendar exceptions and leave |
| 3 | Partner portal | Not started |
| 4 | Service catalogue, rate cards, quotations, margins | Not started. The skills catalogue exists |
| 5 | Matching, dispatch, offers, SLA | Not started |
| 6 | On-site work, evidence, reports | Not started |
| 7 | Quality, earnings, expenses, invoicing | Not started. Needs an accounting decision |
| 8 | Nexus and AI agents | Not started. No Nexus contract exists here. Engineer data must not reach the DeepSeek agents (`DECISIONS.md` §20, D4) |
| 9 | Hardening and launch | Not started |

Build order from here: agreements (once reviewed), then Phase 3 partners and
Phase 4 rate cards, because a work order cannot be offered without a customer,
a price and a rate.

## 6. To settle before switching on

These are decisions and professional advice, not software. The software
records the outcomes; it does not make the arrangement compliant.

1. **How engineers will be engaged.** Employment status, IR35 and off-payroll
   rules, and whether supplying engineers to other businesses makes CYVRIX an
   employment business under the 2003 Conduct Regulations.
2. **Contracts.** A reviewed subcontractor agreement, confidentiality terms, code
   of conduct, and payment and expense terms. None has been written or
   generated. The app has nowhere to accept one until they exist.
3. **Insurance.** What CYVRIX's own policies cover when a subcontractor is on a
   client's site, and what each engineer must hold.
4. **Right to work, and health and safety**, for anyone sent to a site.
5. **Privacy.** The policy wording in `privacy-notice-draft.md`. Closed and
   abandoned applications are kept for 12 months (founder, 16 December 2026) and
   unconfirmed registrations for 30 days; the daily job deletes both.
6. **Virus scanning.** Uploads from the public are now possible. They get the
   site's structural checks; a real scanner runs only if `MALWARE_SCAN_URL` and
   `MALWARE_SCAN_API_KEY` are set. Set one before opening registration.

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
  steps and file upload from a phone still need checking on real devices.
