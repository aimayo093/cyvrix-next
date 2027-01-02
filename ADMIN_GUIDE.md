# CYVRIX Technologies Admin & CMS Guide

Welcome to the premium CYVRIX Technologies Business Control Panel and CMS. This guide details how to manage the website content, client accounts, support desks, and operations logs.

---

## 1. Initial Login & Setup

The admin panel is securely located at the `/admin` path of the CYVRIX platform. 

### Credentials
- **URL**: `https://your-domain.co.uk/admin` (or `http://localhost:3000/admin` in development)
- **Default Email**: `admin@cyvrix.co.uk`
- **Default Password**: `ChangeMeNow!2026`

> [!IMPORTANT]  
> To protect corporate data and security status, update the administrator password immediately after logging in for the first time. Navigate to the **Profile & Company** section inside the Control Panel to make this update.

---

## 2. Admin Modules Overview

The CYVRIX Admin dashboard is split into dedicated, secure modules designed to manage specific operational areas of the agency:

### A. Website CMS & Page Builder
- **Path**: `/admin/pages`
- Edit public landing pages, legal texts, custom meta descriptions, and Open Graph previews for search optimization (SEO).
- Draft or publish pages dynamically with full sort order control.

### B. Dynamic Services & Industry Managers
- **Paths**: `/admin/services`, `/admin/industries`
- Create and edit service offerings (e.g. *Managed IT Support*, *Cybersecurity Services*) and vertical pages (e.g. *Logistics*, *Fintech*).
- Define included scopes, client problems solved, step-by-step processes, and specific compliance mappings.

### C. Case Studies & Insights (Blog)
- **Paths**: `/admin/case-studies`, `/admin/blog`
- Share corporate success stories detailing client challenges, custom solutions, and positive outcomes.
- Publish search-optimized technology guides and blog posts categorized by strategic tags.

### D. Leads CRM & Quotes Panel
- **Paths**: `/admin/leads`, `/admin/quotes`
- Track inbound sales inquiries submitted via the [Contact Form](/contact).
- Generate, update, and manage formal corporate scopes and proposals for prospects and existing clients.

### E. Support Desk (Tickets)
- **Path**: `/admin/tickets`
- Respond directly to client support tickets submitted through the public help form or the secure Client Portal.
- Track ticket numbers, assign priorities (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`), categorize, and post client-facing message replies.

### F. Client Account Management & Document Vault
- **Paths**: `/admin/clients`, `/admin/media`
- Create Client Company records (assigning legal name, custom contacts, and partnership notes).
- Upload critical PDF deliverables, network maps, SLA agreements, or compliance sheets directly into the secure, encrypted **Document Vault**.

### G. Security Audit Logs
- **Path**: `/admin/audit-logs`
- View a permanent, chronological audit trail recording administrative actions (user log-ins, page modifications, proposal creation, and ticket status changes) to ensure complete data integrity.

### H. Procurement (tenders, leads and partnerships)
*Route: `/admin/procurement`*
- **Opportunities**: tenders, commercial leads, partnership programmes and assignments. Each needs a source link or quote. Open one to move its status; moves that need the founder, an approval, a receipt or an evidence document say so and are refused without them.
- **Packages**: the exact documents, price and declarations for one destination. Lock a package, then request approval. To change anything afterwards, revise it (a new version); the old approval stops working.
- **Approval Centre**: the founder approves exactly what is shown, with a fresh authenticator code. Nothing is sent from the site: submit on the portal yourself, press "Start", then record the outcome with the portal's reference and the receipt uploaded under Documents.
- **Organisations**: the 52 research targets and any others. Research targets are not partners.
- **Documents**: private storage, opened through short-lived links. Mark AI-written drafts as such; only independently issued certificates are "certified evidence".
- **Company facts**: verified details used to fill forms (founder only). Leave "public" unticked for anything withheld from the website.
- **Accounts**: one row per supplier portal (Find a Tender, Sell2Wales and others) with CYVRIX's account status, reference, contact alias and renewal date. The credential field is the *name* of the password-manager entry, never the password; something that looks like a password is refused. A portal can hold only one live account.
- **Standing registration policy** (founder only, with an authenticator code): on a portal confirmed as free, a registration package that makes no declarations and carries no price is approved at once. Anything with a declaration or a price still comes to you. You still register by hand and upload the confirmation. The confirmed registration becomes that portal's account record if there is none, or replaces one that is pending, incomplete, expired, suspended or unknown (its previous status is kept in the history). An account already active is never replaced: the duplicate registration is logged for you to check. Changing a portal's address, registration page or cost switches its policy off.
- **Partnerships**: programmes run by manufacturers and other organisations. "Verified" needs the page it was checked against. "Pursue" opens a partnership opportunity.
- **Assessment** (on each opportunity): score each category 0 to 5; a disqualifier overrides the total. It is a recommendation, not a chance of winning. Earlier assessments are kept.
- **Deadlines** tab: submission deadlines and last days for questions on records not yet submitted, 14 days ahead and 7 days back (London time). Shown in the admin only; nothing is sent. Dates from a notice follow the buyer's changes, and each change is in the record's history. Set dates by hand on the opportunity page.
- **Tender documents** (on each opportunity): "List documents from the notice", then "Fetch a copy" for documents on an official notice service. Documents on a buyer's own e-tendering portal need your sign-in: download them yourself and upload them here. Every file gets the site's structural checks (file type, size, no macros or embedded content where those are checked); an antivirus scan runs only when `MALWARE_SCAN_URL` and `MALWARE_SCAN_API_KEY` are set, and each document records whether it was scanned externally. A stored copy never changes. These are the buyer's documents, never CYVRIX evidence.
- **Requirements checklist** (on each opportunity): enter each requirement word for word, with its source. A mandatory requirement is "met" only with a current evidence document. Final approval is refused while a mandatory requirement is unchecked, partly met or not met, or (for a tender) before any are recorded. Unmet mandatory requirements are suggested as disqualifiers in the assessment.
- **Compliance matrix** (on each opportunity with requirements): "Download compliance matrix (CSV)" gives the checklist as a spreadsheet, one row per requirement with its source, status and evidence.
- **Registration pack** (founder only, a link on each portal in Accounts): the verified company details and current documents that portal's form asks for, and what is missing. Facts whose key names a certification, accreditation or clearance (for example `iso_27001_certified`, `cmmc_level`, `sc_clearance`) are never filled in: answer them from the certificate. A document counts by its latest version only.
- **Partnerships summary**: counts at the top of the Partnerships tab, from target organisations to active assignments. Partnership revenue is not shown; nothing records it yet.
- **Manual submission**: on a locked package, "Download the manifest" lists every file with its SHA-256 fingerprint. Before uploading to a portal, check each file (`certutil -hashfile "<file>" SHA256` on Windows). The Start button lists the checks only you can make.
- **Off switch**: set `PROCUREMENT_ENABLED=false` in Vercel and redeploy to hide these pages, refuse procurement uploads and actions, turn off the procurement agent API and stop the daily feed run. Remove it (or set `true`) to turn it back on. Nothing is deleted.
- Design and reasons: `docs/procurement/` and `docs/DECISIONS.md` section 20.

### I. Field services (engineers and their jobs)
*Route: `/admin/field-services`. Administrators only. Engineers cannot register until `FIELD_SERVICES_ENABLED=true` is set in Vercel; this page works before then.*
- **Overview**: how many engineers are at each stage and whose move it is, what still has to be done before anyone can register, what approval needs, and what is not built yet.
- **Engineers**: everyone who has registered, with a filter by status and a search by name, town, postcode area or skill. Open one to review it.
- **Reviewing**: start with "Under review". Check skills and certifications with evidence and say how you checked; accept or refuse each document; then decide. Asking for more information, refusing, suspending and conditional approval need a message, which the engineer sees in the app and by email. Internal notes are for staff, but the engineer can ask for a copy of what is held about them.
- **Approval** is refused until the email address is confirmed, at least one skill is verified, the CV is accepted, no document is waiting and the founder has recorded an engagement classification.
- **Engagement classification** (founder only): CYVRIX's own assessment of how the person would be engaged, with its basis. It is not what the engineer said they prefer. Take advice on employment status and IR35 first.
- **Deletion**: an application that was withdrawn, refused or closed is deleted with its account and files after six years, and one the engineer never finished six years after its last change. The application's page here shows the date. Putting a closed one back under review stops the countdown; closing it again starts a new six-year period. Deletion carries on while field services is switched off.
- **Jobs**: "New job" creates one and tells nobody. The first half of the form is what any engineer offered the job reads, so keep the customer and the site out of it. The second half is seen only by the engineer who accepts. The pay is what CYVRIX pays the engineer; never enter what the customer is charged.
- **Offering a job**: the job's page lists the approved engineers who can take it and says why the others cannot. Choose one or more; the first to accept gets it. You cannot offer jobs while field services is switched off. To change a job that is being offered, withdraw the offers first.
- **While a job is under way**: the page shows each step as the engineer records it, and whoever created the job is emailed when it is accepted, declined, put on hold, given up or reported. "Take the job back" and "Cancel the job" both ask what the engineer is still owed under the terms they accepted.
- **Reports**: approve a report, or send it back saying what to change, for example to ask for a photo. Photos are optional and shown with the report; any not sent with one are listed separately on the job's page. Select one to see it full size. The time under a photo is when we received it. "Remove" deletes a photo for good, for example one that shows a person or a password, and keeps your reason. Approving completes the job and records the agreed pay as owed.
- **Expenses**: an engineer can claim a cost on a job, with a receipt or a reason there is none. The job's page shows the claims under the job's terms. Approve the whole amount, which records it as owed, or refuse it and say why; you cannot change the amount, but they can claim again. Claims waiting are counted on the Overview and listed under Earnings.
- **Earnings**: what is owed to engineers and what has been paid. The site pays nobody. The founder pays by bank, then records the date and the bank's payment reference, which the engineer sees. Never enter bank details. Pay is agreed before VAT, and it is owed whether or not an invoice is sent.
- **Invoices** (under Earnings): engineers who work for themselves or through their own company can send an invoice for jobs you already owe them for. Open it, check the name, address and any VAT number, then accept it, or send it back and say why. To pay one, the founder pays the total by bank, then records it on the invoice, which marks every job on it as paid. Engineers can only send invoices once the address for them is set (see the Overview).
- **Messages**: what engineers have written and your replies. Each engineer has one general conversation and one for each job they are offered or have. The tab opens on those waiting for a reply, urgent ones first, and can be searched by engineer, job or words. A conversation stays there until someone replies or presses "No reply needed"; opening it is not enough. To start one, use "Messages" on the engineer's page or beside their name under Offers on the job's page. Engineers see your side as "CYVRIX", without your name. Messages cannot be changed or deleted, so never put passwords or door codes in them.
- **Skills catalogue**: add skills, or retire one so it is no longer offered. Engineers who already have it keep it.
- **Emails**: every email owed to an engineer, or to one of us about a job or a message, and whether our mail provider accepted it. Phone notifications are listed here too; each goes with an email, so one that fails needs nothing doing. "Send again" is on the engineer's page.
- Switching on, switching off and what to do when something fails: `docs/field-services/02-runbook.md`.

---

## 3. Creating a New Client Portal Account

To onboard a new corporate client onto the secure Client Portal:

1. **Create the Company Record**:
   - Navigate to `/admin/clients` and click **New Client Company**.
   - Input the registered corporate details (e.g., registered name, primary billing, and security contacts) and save.

2. **Register the Client User**:
   - Navigate to `/admin/users` and click **Create User**.
   - Input the client's email, name, and associate them with the newly created Client Company.
   - Set their role to `CLIENT`.
   - Vercel/Supabase Auth will issue an invite or you can communicate their login credentials.

3. **Upload covered services**:
   - Navigate to `/admin/quotes` and create an active Proposal containing their SLA pricing.
   - Once they accept the proposal, the system activates their Covered Technologies dashboard immediately.
