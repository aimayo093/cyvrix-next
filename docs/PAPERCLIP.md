# Connecting Paperclip to the CYVRIX website

Paperclip runs on your own computer, so the website cannot call it. Instead,
Paperclip's agents call the website: they read what is happening and submit
drafts, and you approve anything before it goes public. Why it is built this
way is in `docs/DECISIONS.md` section 15.

```
Paperclip (your computer)                    cyvrix.co.uk
  Agent 15 (marketing) ── draft token ─▶  POST /api/integrations/paperclip/drafts
  any drafter ─────────── draft token ─▶  GET  /api/integrations/paperclip/drafts?since=…
  Agents 13 / 14 ─── procurement token ▶  /api/integrations/paperclip/procurement/…
                                                       │
                                     you, in /admin/ai-drafts: edit, approve, reject
```

The read token is not used by the current Paperclip agents: all of them run on
DeepSeek, and `/feed` holds names and contact details. It remains available for
the Executive OS or a future agent on a UK or EU data-processing provider. See
DECISIONS section 15.

## 1. Make three tokens (the procurement one is optional)

Run this once per token, and keep each value somewhere safe (a password
manager). They must all be different. Never paste them into a chat or a
ticket. The third, optional, token is for procurement (step 4a).

```bash
openssl rand -hex 32
```

- **Read token**: lets an agent see enquiries, tickets, privacy requests and
  the company snapshot. **Do not give it to any agent running on DeepSeek** (or
  any model provider without a UK or EU data-processing agreement): the feed
  contains names and contact details. The snapshot has no personal data, but
  shares the token. See DECISIONS section 15. No current Paperclip agent may
  hold this token.
- **Draft token**: lets an agent submit drafts and see your review. It cannot
  read client data. Give it only to the marketing agent (Agent 15).
- **Procurement token**: lets an agent read opportunities and organisations
  with no personal data, record research, and validate or qualify records
  (step 4a). Give it only to the procurement agents (13 and 14).

## 2. Add them to Vercel

Vercel → the **cyvrix-next** project → **Settings → Environment Variables**,
Production, **Sensitive** on:

| Name | Value |
| --- | --- |
| `PAPERCLIP_READ_TOKEN` | the read token (not for a DeepSeek agent) |
| `PAPERCLIP_DRAFT_TOKEN` | the draft token (Agent 15) |
| `PAPERCLIP_PROCUREMENT_TOKEN` | the procurement token (Agents 13 and 14), optional |

Then **Deployments → latest Production → ⋯ → Redeploy**. Until a token is set,
its routes answer 404, as if they did not exist.

The Security Center's **Paperclip Integration Tokens** check confirms the
tokens are set, long enough and different. If the procurement token matches
either of the others, the site turns procurement access off (step 4a). AI
drafts shows whether drafts and read are on. The procurement status is
reported by the same check.

## 3. Let Paperclip through the firewall

Bot protection challenges anything that is not a browser, which includes
Paperclip. The live project already has a Bypass rule named **Cyvrix AI agents
(read)** that matches the `x-cyvrix-agent-key` header. Keep that rule and make
sure every agent sends the header on API calls as well as on public pages.

For a new project, add the header rule (preferred) or a path rule:

Vercel → project → **Firewall → Configure → + New Rule**

- **Header rule:** *Request Header* `x-cyvrix-agent-key` → *Equals* → the
  `CYVRIX_SITE_ACCESS_KEY` value → **Bypass**.
- **Or path rule:** *Request Path* → *Starts with* → `/api/integrations/` →
  **Bypass**. This is broader: it skips bot protection for the whole path, so
  prefer the header rule.

- **Save**, then **Review changes → Publish**

The tokens still protect these routes, and the site rate-limits them (300
requests an hour per address, 120 reads, 120 procurement calls and 60 draft
calls an hour in total).

If a request still gets a **429 with an HTML "Vercel Security Checkpoint"**, it
did not match a Bypass rule. Send
`x-cyvrix-agent-key: $CYVRIX_SITE_ACCESS_KEY` on the API request as well as the
bearer token. The header only passes the firewall; the bearer token still
authorises. Check the rule in Vercel if the header does not pass either.

## 4. Give the tokens to Paperclip

In Paperclip, add the tokens as company secrets (for example
`CYVRIX_READ_TOKEN`, `CYVRIX_DRAFT_TOKEN` and
`CYVRIX_PROCUREMENT_TOKEN`) and reference them only from the agents that need
each one. Load `docs/paperclip-skill.md` into every agent that talks to the
website: it explains the API, the content rules and how to read your feedback.
The procurement agents also need the site key (`CYVRIX_SITE_ACCESS_KEY`) if the
firewall fallback in step 3 is used.

## 4a. Procurement access (optional)

A third token, `PAPERCLIP_PROCUREMENT_TOKEN`, lets an agent read procurement
opportunities and organisations with no personal data, record research, and
validate or qualify records (DECISIONS section 20, founder decision D4: organisations and roles only).
Make it the same way as the others (step 1). It must differ from both: if it
equals either, procurement access stays off. Add it in Vercel (step 2) and give
it only to the procurement agents (13 and 14). Until it is set, the
`/api/integrations/paperclip/procurement/` routes answer 404.

The live Paperclip company uses the 24-role workforce in its own organisation
record. The marketing role is **Agent 15**; the earlier CMO, Copywriter and
Social Manager roles were terminated. Give Agent 15 the `cyvrix-website` skill
and the draft token only. Give Agents 13 and 14 the procurement token. None of
them may hold the read token.

## 5. Which agent gets which token

| Agent | Reports to | Token | Job |
| --- | --- | --- | --- |
| 15 Marketing, SEO & Digital Growth | CCO | draft | Blog, email and social drafts for review; never publishes |
| 13 Tender & Public Sector Procurement | CCO | procurement | Read opportunities, record research, validate or qualify |
| 14 Channel Partnerships & Subcontracting | CCO | procurement | Read organisations, record programmes, validate or qualify |
| Executive OS (not a Paperclip agent) | you | read | Read the feed and snapshot; never a DeepSeek agent |

Start with one agent and check one action end to end before activating the
others. Paperclip budgets cap spend per agent; set them before turning
heartbeats on.

## 6. Reviewing

Open **Admin → AI drafts** (the sidebar badge counts what is waiting):

- **Blog**: approving creates a *draft* post in Blog & Insights. Publish it from there.
- **Email**: approving opens the Email page with subject and body filled in. Add the recipient and send.
- **Social**: approving makes it ready. Copy it (or "Open in LinkedIn"), post it, then **Mark as posted**.
- **Proposals**: accept or reject. You carry out the action.

Anything that breaks the site's claims rules (a certification not held, an
uptime figure, a guarantee, a client count, a superlative) shows in red and
cannot be approved until you edit it out. Rejecting needs a reason: the agent
reads it on its next heartbeat and should do better next time.

## Checking it works

```bash
curl -s https://cyvrix.co.uk/api/integrations/paperclip/snapshot -H "Authorization: Bearer $CYVRIX_READ_TOKEN"
```

A JSON snapshot means reading works. A 404 means the token is not set in
Vercel (or the deploy predates it); 401 means the token is wrong; an HTML page
mentioning "Vercel Security Checkpoint" means the request did not match the
agent-key Bypass rule in step 3. Send the header, or check the rule.

For the procurement scope:

```bash
curl -s "https://cyvrix.co.uk/api/integrations/paperclip/procurement/opportunities?limit=1" \
  -H "Authorization: Bearer $PAPERCLIP_PROCUREMENT_TOKEN" \
  -H "x-cyvrix-agent-key: $CYVRIX_SITE_ACCESS_KEY"
```

A JSON page of opportunities means the scope works. The current activation
state and the remaining steps are in
[`docs/paperclip-activation.md`](paperclip-activation.md).
