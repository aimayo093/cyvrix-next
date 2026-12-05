# Paperclip activation checklist

Status: **5 December 2026**. The procurement and marketing connection paths
are live and tested. The website/API side is built; the remaining work is
privacy sign-off, the other agents, and the read-scope decision.

The latest recorded state of the Paperclip company is its own implementation
record, outside this repository. Confirm the agent states in the Paperclip
board before acting; the website code cannot read them.

The Paperclip instruction source files were updated and applied on 5 December
2026: the approved firewall fallback is on Agents 13, 14 and 15, and Agent 13's
research API instruction is live.

## 1. Blockers

- [x] **Make the agents send the existing agent-key header.** The live Vercel
  project has a **Bypass** rule named "Cyvrix AI agents (read)" that matches
  the `x-cyvrix-agent-key` header. No new firewall rule is needed. The live
  test on 5 December 2026 (CYV-41) returned **HTTP 200 JSON** from
  `/api/integrations/paperclip/procurement/opportunities` with both headers.
  - The updated instructions are installed on Agents 13, 14 and 15.
  - The header only passes the firewall; the bearer token still authorises.
  - If the header ever fails, add the path rule in `docs/PAPERCLIP.md` step 3.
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

Live and ready: both are `idle`/`ready` with no error. The stale secret-binding
IDs in their trust boundaries were replaced with the real bindings on 5
December 2026; the sandbox kubeconfig was refreshed after a Docker restart.

- [x] `PAPERCLIP_PROCUREMENT_TOKEN` and `CYVRIX_SITE_ACCESS_KEY` are bound to
  both agents and allow-listed in their boundaries.
- [x] Both agents are resumed.
- [x] Agent 13 ran the real read: **HTTP 200 JSON**, one opportunity, title
  "Runswick Bay Public wifi design and install", status `Discovered`, deadline
  `2026-12-01T17:00:00Z`. Run cost $0.319447; task CYV-41 is `done`.
- [ ] Record one research item through
  `POST /api/integrations/paperclip/procurement/research` and confirm it lands
  as `Discovered` for a person to review.
- [ ] Confirm an agent cannot approve, submit, contact anyone, or move a
  record outside `Validated`, `Qualified` and research moves.
- [ ] Run the same read with Agent 14, or accept the binding check above and
  let its first real task prove the path.

## 3. Marketing agent (15)

Live and ready.

- [x] `PAPERCLIP_DRAFT_TOKEN` is set in Vercel (Production) and as the Paperclip
  secret `paperclip_draft_token`.
- [x] The live `cyvrix-website` skill was replaced with the current
  `docs/paperclip-skill.md`, including the firewall fallback and the corrected
  secret names.
- [x] The updated skill is attached to Agent 15.
- [x] `PAPERCLIP_DRAFT_TOKEN` and `CYVRIX_SITE_ACCESS_KEY` are bound, and both
  binding IDs are in its trust boundary.
- [x] The read-only test (CYV-42) returned **HTTP 200 JSON** with 0 drafts; the
  token was accepted and the agent-key header passed the firewall.
- [ ] Submit one blog or email draft, approve it in **Admin → AI drafts**, and
  confirm the blog becomes an unpublished post (or the email opens in the Email
  page).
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

All 20 Phase 2 and Phase 3 agents were created and approved. Agents 13, 14 and
15 are now active; the other 17 are still paused and need their activation
checklist completed.

- [ ] Give each agent its site-key binding, in its own boundary and its
  manager's boundary, and add it to the manager's `allowedAgentIds`.
- [ ] Run the sandbox environment test and one synthetic task per agent.
- [ ] Keep Agents 03, 12, 16, 19, 20 and 22 paused until a model provider for
  personal data is chosen, or until their inputs are anonymised.
- [ ] Check Agent 12's lead register for named individuals before activation.
- [x] The CEO is idle and its recent runs succeeded. CYV-33 is blocked on the
  founder decisions CYV-37 and CYV-38, not a workspace fault. The board-retry
  workaround is only needed if a run fails with `workspace_validation_failed`.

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
