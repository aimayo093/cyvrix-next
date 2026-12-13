# Cyvrix IT — premium dashboard redesign

**Date:** 2026-12-13  
**Status:** approved by the user's execution brief (implement directly)  
**Mode:** Operate — an authenticated workspace used to run the business.

## 1. Visual authority

The supplied 9-second reference and the extracted stills in
`design-references/cyvrix-dashboard/` are the visual authority. The reference
has:

- a deep navy sidebar with a light active item that curves into the workspace;
- a large pill command panel across the top;
- a two-column dashboard: a large deep-green intelligence card with a map-like
  field and a 2×2 stack of four compact KPI cards;
- service performance bars, a compact chronological activity feed, and white
  content containers with small status chips;
- appearance settings with a live preview, segmented theme controls, palette
  swatches, type scale, density, radius and motion.

The reference's green/gold travel content is not copied. Cyvrix's existing
brand identity is used instead.

## 2. Product truth and audit

- Next.js 16.5.1, React 19.3.1, TypeScript, Tailwind 4 utilities plus
  `app/admin/admin-theme.css`, Framer Motion 15 and Lucide icons.
- Admin authentication is `requireAdmin`; Security Center access is gated by
  `canManageSecurityCenter`. The layout and route-level guards are preserved.
- The current admin shell has a navy sidebar, white active pill, workspace
  header, notification/account menus and an appearance provider.
- Dashboard data is real: Prisma counts and daily series for enquiries,
  tickets, newsletter, clients and security scans; Vercel Web Analytics for
  visitors and top pages; audit log for activity; work queue for overdue
  tickets and follow-ups.
- Existing routes are the source of truth: Dashboard, Enquiries, Tickets,
  Clients, Procurement, Surveys, Email; Website content routes; Security
  Centre, Audit log, Status; Appearance, Profile, Settings.

**Not in the repository:** asset management, network monitoring, remote
support, field engineering, threat monitoring, vulnerability management,
compliance reports, projects, contracts, SLAs, billing, AI workforce,
automation, analytics reports, team management, integrations and Cyvrix Nexus.
The redesign does not add dead navigation for them. The closest existing routes
are documented in `docs/premium-dashboard-report.md`; any of these modules is a
separate engineering requirement.

## 3. Scope

**In scope**

1. Central admin tokens: surfaces, borders, radii, spacing, shadows, dark mode.
2. Application shell: sidebar geometry, curved active item, profile, grouped
   real navigation, command bar, header, page transitions, mobile drawer.
3. Dashboard composition: operations topology, four KPI cards, service
   performance, work queue, recent activity, business pulse, website focus.
4. Real data additions: active client count and open-ticket priority
   breakdown; no fabricated metrics.
5. Appearance centre: brand-safe presets, sidebar compact, density, text size,
   radius, shadow, motion, reduced motion, widget visibility, live preview.
6. Responsive, accessibility, reduced-motion and build/test verification.
7. Screenshots at representative widths and light/dark modes.

**Out of scope**

- New IT operations modules or routes.
- Public website redesign.
- Database schema changes or migrations.
- Replacing Prisma, auth, permissions, Vercel Analytics, Sentry or Security
  Center logic.
- Deep rewriting of every legacy CMS form/table. Those pages inherit the shell
  and tokens; table/filter redesign is a follow-up phase.

## 4. Design direction — “Cyvrix Operations Console”

**Thesis.** A calm, expensive operations console where the business graph is
the first thing you see and every number is a real record. It refuses the
generic SaaS pattern of a flat header over four equal stat cards.

**Palette.** Existing official Cyvrix tokens win over the provisional
screenshot values: sidebar `#041635`, accent `#1678CC`, public accent
`#2691F0`. The surface hierarchy is made crisper: workspace `#F1F5F9`, cards
`#FFFFFF`, border `#DCE4EF`, muted `#64748B`, highlight `#DBEAFE`. Dark mode:
workspace `#08111F`, surface `#101A2E`, border `#22324B`, text `#F2F7FF`.
Green/amber/red are status colours only.

**Type.** Keep Outfit for headings and Inter for body/data, self-hosted.
Tabular numerals for metrics.

**Geometry.** 244 px sidebar (76 px collapsed), 20 px card radius, 16 px gap,
24 px workspace padding, 68 px header. Pills for commands, status and period;
rounded rectangles for cards. No heavy glass, no neon, no multi-colour gradient
decor.

**Signature interaction.** The active navigation item is a light tab that
extends to the sidebar's right edge with concave fillets above and below. It
glides between items with Framer Motion and never moves the layout. On mobile
the sidebar becomes a focus-trapped drawer.

**Command bar.** A real global page/action search with `Ctrl/Cmd+K`, keyboard
results and quick links to existing routes. It does not pretend to search
records that no server-side search supports. The dashboard keeps its period
and focus controls.

**Dashboard.** A 12-column grid: 8-column operations topology card; 4-column
2×2 KPI stack; then service performance (8) and activity (4); work queue (8)
and business pulse (4). The topology uses real counts as nodes, not invented
geography. If there is no geographic data, the card says so through its form:
it is a service graph, not a map.

**Metrics.** Open tickets, overdue tickets, active clients, security score and
website visitors. Enquiries, newsletter and AI drafts remain visible in the
graph/business pulse. Every unavailable or restricted value renders “—” and a
reason, never zero. Percentage comparisons are only shown when a real series
supports them, labelled with the comparison period.

## 5. Component architecture

Keep the existing structure and extend it:

```text
components/admin/
  AdminLayoutClient.tsx        shell grid, header, drawer
  AdminSidebar.tsx             grouped nav, curved active tab
  AdminCommandBar.tsx          global search / Ctrl-K palette
  AdminHeaderMenus.tsx         notifications, account
  dashboard/
    premium.tsx                server widgets
    parts.tsx                  cards, sparklines, states
    charts.tsx                 accessible bar/line SVGs
    RefreshButton.tsx          real router.refresh control
  appearance/
    AdminAppearanceProvider.tsx
    AppearanceSettings.tsx
lib/
  admin-nav.ts                 real routes and groups only
  admin-appearance.ts          tokens/presets/preferences
  dashboard/loaders.ts         active clients, priority breakdown
app/admin/
  admin-theme.css              tokens, sidebar curves, cards, motion
  page.tsx                     new grid and widget gates
```

## 6. Acceptance

- Shell, dashboard and appearance match the reference's composition and
  interaction language in Cyvrix blue/navy/white.
- All existing routes and permissions still work.
- No new fake metrics, modules or dead links.
- Light/dark, 2560/1920/1440/1280/1024/768/390, collapsed sidebar and reduced
  motion verified.
- `npx tsc --noEmit`, `npm run lint`, `npm run test:dashboard`,
  `npm run test:appsec`, `npm run check:claims`, `npm run audit:gate` and
  `npm run build` pass.
- Screenshots saved under `design-references/verification/premium/` with a
  short README.

## 7. Known follow-ups

- Full visual pass on every legacy CMS table/form/filter page.
- Asset/endpoint, incident, field-engineering, project, contract, SLA, billing,
  team, integrations and Nexus modules if the business wants them.
- Cyvrix Nexus integration: none exists in this repository; do not link to it
  until an authenticated integration is built.
