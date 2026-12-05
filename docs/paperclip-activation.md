# Paperclip activation checklist

Status: **5 December 2026**. The website/API side is built and tested. This
page tracks the live setup that is still outstanding.

The latest recorded state of the Paperclip company is 23 November 2026 (its
own implementation record, outside this repository). Confirm the agent states
in the Paperclip board before acting; the website code cannot read them.

The Paperclip instruction source files were updated on 5 December 2026 with
the approved firewall fallback and Agent 13's research API instruction. Those
changes still need to be applied to the live agents (`phase1-bundle.json` and
`phase23-bundle.json` in the Paperclip platform, outside this repository).

## 1. Blockers

- [ ] **Make the agents send the existing agent-key header.** The live Vercel
  project already has a **Bypass** rule named "Cyvrix AI agents (read)" that
  matches the `x-cyvrix-agent-key` header. No new firewall rule is needed. The
  last recorded agent call to
  `/api/integrations/paperclip/procurement/…` returned `429` with a "Vercel
  Security Checkpoint" page because the request did not carry that header.
  - Apply the updated instruction bundle to Agents 13, 14 and 15 (the source
    was updated on 5 December 2026 with this fallback) and retry.
  - The header only passes the firewall; the bearer token still authorises.
  - If the header still fails, add the path rule in `docs/PAPERCLIP.md` step 3.
- [ ] **Publish the privacy text before switching on data sources.**
  - Before a read token is used, the published privacy policy must disclose
    that client enquiry and ticket details reach Paperclip's agents (DECISIONS
    §15). The repository's default text has no such line; the published copy
    is the CMS page in **Admin → Legal Pages**.
  - Before any official procurement feed is switched on, publish the
    "Business contacts from public tenders" section from
    `docs/procurement/privacy-notice-draft.md`. `lib/procurement/privacy-gate.ts`
    refuses to enable a feed until the published policy contains it.
  - Do not publish either section without the founder's sign-off.

## 2. Procurement agents (13 and 14)

Recorded as created, approved, environment-tested and synthetically tested;
both are paused.

- [ ] Confirm the `PAPERCLIP_PROCUREMENT_TOKEN` secret is bound to Agents 13
  and 14, and that the token in Vercel is the same one (the site answers `401`,
  not `404`, when it is set).
- [ ] Confirm both agents have the site-key secret if the header fallback is
  used.
- [ ] Resume one agent at a time.
- [ ] Run one real read:

  ```bash
  curl -s "https://cyvrix.co.uk/api/integrations/paperclip/procurement/opportunities?limit=1" \
    -H "Authorization: Bearer $PAPERCLIP_PROCUREMENT_TOKEN" \
    -H "x-cyvrix-agent-key: $CYVRIX_SITE_ACCESS_KEY"
  ```

- [ ] Record one research item through
  `POST /api/integrations/paperclip/procurement/research` and confirm it lands
  as `Discovered` for a person to review.
- [ ] Confirm an agent cannot approve, submit, contact anyone, or move a
  record outside `Validated`, `Qualified` and research moves.

## 3. Marketing agent (15)

Recorded as created and approved; paused.

- [ ] Attach the `cyvrix-website` skill to Agent 15.
- [ ] Bind `PAPERCLIP_DRAFT_TOKEN` only. Never bind the read token.
- [ ] Resume it and submit one blog or email draft.
- [ ] Approve it in **Admin → AI drafts** and confirm the blog becomes an
  unpublished post (or the email opens in the Email page).
- [ ] Confirm a draft with a claims finding cannot be approved until edited
  clean.

## 4. Read scope

The read token opens `/feed` (names and contact details) and `/snapshot`
(counts only). They share one token, so the read token cannot be given to a
DeepSeek agent.

- [ ] Decide one of:
  - keep the read scope off and post weekly counts to the CEO by hand; or
  - split `/snapshot` onto its own no-personal-data token; or
  - move the agent that needs the feed to a provider with a UK or EU
    data-processing agreement.
- [ ] Until that decision, do not bind `PAPERCLIP_READ_TOKEN` to any agent.

## 5. The rest of the 24-role workforce

All 20 Phase 2 and Phase 3 agents were recorded as created and approved, then
paused. Most still need their activation checklist completed.

- [ ] Give each agent its site-key binding, in its own boundary and its
  manager's boundary, and add it to the manager's `allowedAgentIds`.
- [ ] Run the sandbox environment test and one synthetic task per agent.
- [ ] Keep Agents 03, 12, 16, 19, 20 and 22 paused until a model provider for
  personal data is chosen, or until their inputs are anonymised.
- [ ] Check Agent 12's lead register for named individuals before activation.
- [ ] Fix the CEO's stuck execution workspace (the documented board-retry
  workaround) before relying on it to delegate.

## 6. Not built by design

These are deliberately out of scope until a separate decision:

- requirements extraction from tender documents by agents (buyer staff names
  cannot go to DeepSeek);
- agent drafting of tender answers and documents, and pricing;
- agents approving, submitting, sending or contacting anyone;
- a webhook from the site to Paperclip, or scheduled publishing, until
  Paperclip is on a public HTTPS host;
- portal automation (D8);
- ChatGPT email ingestion (D1-B), the Sell2Wales monthly-download fallback,
  and eTendersNI coverage.
