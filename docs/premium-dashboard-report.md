# Premium admin redesign — engineering report

**Date:** 2026-12-13  
**Branch:** `feat/premium-dashboard`  
**Scope:** Cyvrix admin workspace, dashboard and appearance centre  
**Reference:** supplied 9-second dashboard video and extracted stills in
`design-references/cyvrix-dashboard/`

## 1. Summary

The admin workspace now follows the reference composition in Cyvrix blue, white
and black:

- A 244px navy sidebar with a light active tab that curves into the workspace.
- A global `Ctrl/Cmd+K` command bar over the real admin routes.
- A wider 8/4 operations dashboard: request-time service topology, four real KPI
  cards, service performance, audit activity, work queue and business pulse.
- A brand-safe appearance centre with four blue/navy/white/black presets,
  live preview, custom colours, type/density/radius, dark mode, reduced motion,
  sidebar collapse and dashboard-widget visibility.
- Responsive layouts verified at 1920/1440/1280/1024/768/390, light and
  dark, expanded and collapsed. The ultra-wide 2560 capture is taken from the
  live production page after deployment.

The redesign does **not** add the proposed asset, incident, network-monitoring,
field-engineering, project, contract, SLA, billing, team, integration or Nexus
modules. Those routes and data models do not exist; adding dead navigation
would violate the brief's own rule.

## 2. Before and after

Before (previous production design):

- `design-references/verification/01-dashboard-1440.png`
- `design-references/verification/05-appearance-dark-1440.png`
- `design-references/verification/19-production-appearance-1440.png`

After (preview harness using the real shell and theme CSS; synthetic figures
are labelled):

- `design-references/verification/premium/preview-1920-light.png`
- `design-references/verification/premium/preview-1440-dark.png`
- `design-references/verification/premium/preview-1440-collapsed.png`
- `design-references/verification/premium/preview-1440-command.png`
- `design-references/verification/premium/preview-sidebar-curve.png`
- `design-references/verification/premium/preview-390-light.png`

Live production captures will be added after deployment:

- `design-references/verification/premium/live-dashboard-1440.png`
- `design-references/verification/premium/live-dashboard-1920.png`
- `design-references/verification/premium/live-dashboard-390.png`
- `design-references/verification/premium/live-appearance-1440.png`

## 3. Modified files and components

New:

- `components/admin/AdminCommandBar.tsx` — accessible page/action search.
- `components/admin/dashboard/RefreshButton.tsx` — real `router.refresh`.
- `docs/superpowers/specs/2026-12-13-premium-dashboard-design.md` — design contract.

Changed:

- `app/admin/admin-theme.css` — tokens, brand palettes, curved tab, chart bars,
  dark status contrast, legacy token bridge.
- `app/admin/page.tsx` — 8/4 composition and saved widget visibility.
- `components/admin/AdminLayoutClient.tsx` — 68px header, command bar,
  responsive title.
- `components/admin/AdminSidebar.tsx` — real route groups, curved active tab.
- `components/admin/AdminChromeFallback.tsx` — matching loading frame.
- `components/admin/dashboard/premium.tsx` — topology, KPI, service, activity,
  queue and pulse widgets.
- `components/admin/dashboard/toolbar.tsx` — focus/period/action bar; global
  search moved to the shell.
- `components/admin/dashboard/data.ts` and `lib/dashboard/loaders.ts` — active
  clients, overdue tickets and open-ticket priority aggregates.
- `components/admin/appearance/AppearanceSettings.tsx` — widget visibility,
  sidebar collapse, brand presets.
- `lib/admin-appearance.ts` — four brand-safe presets, widget preference,
  contrast correction.
- `lib/admin-nav.ts` — Overview/Operations/Website/Security/Account groups;
  every existing route retained.
- `DESIGN.md` — documented admin workspace system.
- `design-references/verification/README.md` and `premium/` — evidence.

## 4. Architectural decisions

- **Preserve the existing Next.js/Prisma architecture.** No framework or
  database migration; no new route; no auth change.
- **Real data only.** Existing loaders and Vercel Analytics supply every value.
  `{ok:false}` and absent data render `—`, never zero. The topology is a service
  graph because the app has no geographic client/endpoint data.
- **Isolated aggregates.** Active clients, overdue tickets and ticket priorities
  each use their own count/groupBy query and per-request cache, so one failed
  read cannot blank the KPI figures. Overdue is counted by the database, not
  truncated from the work-queue page.
- **Official brand first.** The official `#041635` navy and `#1678CC` admin
  accent remain; the reference's surface hierarchy is applied through
  `#F1F5F9`, `#FFFFFF`, `#DCE4EF` and `#DBEAFE`.
- **Brand-safe appearance.** Harbour, Terracotta, Runway and Lagoon are removed.
  Four blue/navy/white/black presets and a personal custom palette remain.
- **Legacy bridge.** 32 existing CMS pages inherit the new surfaces and core
  brand utilities through the token bridge; deep table/form redesign is a
  follow-up rather than a risky bulk rewrite.
- **No dead navigation.** Every nav item maps to a real page; Security Center
  and Settings keep their existing role gates. Procurement remains the known
  environment-gated page (`PROCUREMENT_ENABLED`), unchanged.

## 5. Preserved functionality

- Authentication, session handling, 2FA setup, role checks and `inert` mobile
  drawer behaviour.
- Every existing admin route and nav item, including the 20 Website pages,
  Security Centre, audit log, status, profile and settings.
- All dashboard data: work queue, enquiries, tickets, newsletter, website
  traffic, security scans, AI drafts and audit activity.
- Appearance save/cancel/reset, per-user cookie, dark/system mode, reduced
  motion and the live preview.
- No database schema changes. No API changes. No public-site changes.

## 6. Verification

- `npx tsc --noEmit` — passed.
- `npm run lint` — passed.
- `npm run test:dashboard` — 91/91 passed, including nav coverage in both
  directions, ticket-priority vocabulary merging, appearance defaults and the
  normalized 7-day period change.
- `npm run test:appsec` — passed.
- `npm run check:claims` — passed.
- `npm run audit:gate` — passed.
- `npm run build` — passed; `/admin` and `/admin/appearance` are in the route
  manifest.
- Preview harness measured no horizontal overflow at 1920, 1440, 1280, 1024,
  768 or 390; light, dark and collapsed checked. 2560 is checked live after
  deployment.
- Command palette tested with text input, one result, keyboard selection and
  `aria-expanded`/`aria-selected`.

## 7. Security

- Security posture remains gated by `canManageSecurityCenter`; other roles are
  redirected to `/admin` and never receive scan findings.
- Settings remains `requireSuperAdmin`; no permission was widened.
- The command bar searches route names only; it does not expose record data.
- No secrets or tokens are placed in client components. The appearance cookie
  remains `httpOnly`, same-site, path-scoped to `/admin`.
- No new external service, subscription or credential.

## 8. Outstanding issues and dependencies

- Deep visual redesign of the 32 legacy CMS forms/tables/filters is not in this
  phase; they inherit the shell and token bridge.
- The proposed IT-operations modules and Cyvrix Nexus integration are not
  implemented in this repository. They need new routes and, for most, new
  Prisma models and a migration.
- Billing, revenue, contracts, SLAs and managed-endpoint counts have no data
  source; they are deliberately absent rather than simulated.
- The production system still has the firewall/route-check issue documented in
  the Security Center; unrelated to this redesign.

## 9. Deployment and rollback

- Merge the PR into `main`; Vercel builds and deploys production.
- Verify `/admin` and `/admin/appearance` with the signed-in admin session.
- Rollback: redeploy the previous successful Vercel deployment or revert the
  merge commit. No database migration means rollback is code-only.
