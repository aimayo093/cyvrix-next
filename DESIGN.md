# CYVRIX — DESIGN.md

The design system this site already uses, written down.

Read this before adding or changing anything the public sees. It is descriptive
rather than aspirational: every value below was extracted from the running
codebase, so following it keeps new work consistent with what is already there.

`docs/DECISIONS.md` covers **why** things are the way they are. This covers
**what they look like**.

---

## 1. Visual theme and atmosphere

A dark, technical, calm interface for a UK managed IT and cybersecurity firm.
Nothing here should read as a large enterprise. The site is deliberately quiet:
one accent colour, one display face, generous vertical rhythm, and no
decoration that is not carrying information.

The intent is a competent specialist, not a corporation. Restraint is the
positioning, not a limitation to grow out of.

**Feels like:** an operations console someone senior actually uses.
**Not:** a startup landing page, a consultancy brochure, or a security vendor
selling fear.

---

## 2. Colour palette and roles

Dark-first. There is one accent and it is used sparingly.

| Role | Hex | Where |
| --- | --- | --- |
| Accent | `#2691F0` | Primary buttons, links, icons, focus rings, active states |
| Accent hover | `#1678CC` | Pressed and hover states of solid accent surfaces |
| Accent text | `#7AB8F4` | Accent-coloured text on dark grounds, eyebrows, inline links |
| Page ground | `#020817` | The deepest surface. Body background |
| Brand navy | `#041635` | Hero and banded sections, one step up from the ground |
| Card surface | `#071126` | Cards and panels sitting on the page ground |
| Raised accent surface | `#061A3C` | Panels that need to read as the important one on a page |
| Sunken band | `#050F27` | Alternating section bands |
| Secondary accent | `#06B6D4` | Cyan. Rare, for a second signal only where blue is taken |

**Text on dark:**

| Weight of meaning | Class | Use |
| --- | --- | --- |
| Primary | `text-white` | Headings, key figures |
| Body | `text-slate-300` | Running copy. The default |
| Secondary | `text-slate-400` | Supporting detail, captions |
| Muted | `text-slate-500` | Legal lines, timestamps, disclaimers |
| Emphasis on dark | `text-slate-200` | Body copy that needs slight lift |

**Admin surfaces invert:** white cards on `bg-slate-50`, ink `#0B1F3A`, with the
admin accent `#1678CC` (a separate token from the public `#2691F0`). The public
site is dark; the admin is light. Do not mix them.

**Semantic colour is separate from the accent.** Emerald for clear, amber for
attention, rose for failure. These never stand in for the brand blue and the
brand blue never stands in for them.

---

## 3. Typography

Two faces, both self-hosted through `next/font` — never a CDN link, because the
Content-Security-Policy blocks external stylesheets and the fonts fail silently.

| Role | Face | Notes |
| --- | --- | --- |
| Display | **Outfit** (`font-outfit`) | Headings only, almost always `font-black` |
| Body | **Inter** (`font-inter`) | Everything else. The default |
| Data | monospace | Reference numbers, codes, counts |

**Scale.** Stay on the Tailwind steps. No arbitrary `text-[...]` sizes — the
codebase currently has zero and should keep it that way.

| Element | Classes |
| --- | --- |
| Page title | `font-outfit text-4xl font-black md:text-6xl` |
| Section heading | `font-outfit text-3xl font-black md:text-4xl` |
| Card heading | `font-outfit text-xl font-black` or `text-2xl` |
| Lead paragraph | `text-lg font-medium leading-relaxed text-slate-200` |
| Body | `text-base font-medium leading-relaxed text-slate-300` |
| Small print | `text-xs font-semibold leading-relaxed text-slate-500` |

**The eyebrow.** A recurring device above headings, and the reason weight 900
appears so often at small sizes. It is deliberate:

```
text-xs font-black uppercase tracking-[0.18em] text-[#7ab8f4]
```

**Weight discipline.** `font-black` belongs on display headings and eyebrows.
Body copy is `font-medium` or `font-semibold`. Weight 900 on running text
flattens hierarchy — if everything shouts, nothing is emphasis.

Headings carry `text-wrap: balance` globally, so a two-line title never orphans
a word.

---

## 4. Component styling

**Buttons.** Solid accent for the primary action, outline for the secondary,
and never two solid accent buttons competing in one view.

```
Primary    rounded-xl bg-[#2691F0] px-6 py-3.5 text-sm font-black text-white
           hover:bg-white hover:text-[#041635]
Secondary  rounded-xl border border-white/15 px-6 py-3.5 text-sm font-black text-white
           hover:bg-white/10
```

**Cards.** One border, one background, no card inside a card.

```
rounded-3xl border border-white/10 bg-[#071126] p-7 md:p-8
```

The important panel on a page uses `border-[#2691F0]/25 bg-[#061a3c]` instead —
one per view at most.

**Inputs.** Dark ground, accent focus ring, and a real label with `htmlFor`
matching the input's `id`. A placeholder is not a label: it disappears when
someone types, and assistive technology announces nothing.

**Focus.** Every interactive element shows keyboard focus:

```
focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2691F0]
focus-visible:ring-offset-2 focus-visible:ring-offset-[#020817]
```

---

## 5. Layout

**Container:** `max-w-7xl` for full sections, `max-w-3xl` for prose. Running
text stays near 65 characters.

**Section rhythm:** `py-16` compact, `py-20` standard, `py-24` generous,
`py-28` for a hero. Pick one per section and hold it.

**Horizontal padding:** `px-5` on mobile, `lg:px-8` on desktop, everywhere.

**Grids** use `gap`, not per-element margins. Wide content — tables, code,
diagrams — sits in its own `overflow-x-auto` container so the page body never
scrolls sideways.

---

## 6. Depth and elevation

Depth comes from surface colour, not from heavy shadow. Four steps:

1. Page ground `#020817`
2. Banded section `#050F27` or `#041635`
3. Card `#071126`
4. Raised panel `#061A3C`

Borders are `border-white/10` — visible enough to separate, quiet enough to
disappear. Shadow is reserved for genuinely floating things (dropdowns, sticky
bars), where it is `shadow-2xl shadow-black/50`.

**Radius.** `xl` (1rem) for controls and inputs, `2xl` (1.5rem) for panels,
`3xl` (2rem) for cards, `full` for pills and avatars. **Four values, not eight.**
The codebase currently has strays at `md` and `lg` — bring them onto the scale
rather than adding another step.

**Admin exception.** The authenticated admin workspace uses a 20px card radius
(`--admin-radius`, adjustable 8–24px in Appearance) because it is the reference
dashboard's card geometry. It is scoped to `.admin-shell`; it is a documented
token, not a public-site radius step.

---

## 7. Guardrails

**Never:**

- Publish a claim that is not verifiable against a public register or evidenced
  on request. `npm run check:claims` fails the build on this — see
  `docs/DECISIONS.md`.
- Put a `<label>` next to an input without `htmlFor` and a matching `id`.
- Nest a bordered card inside a bordered card.
- Add a fifth corner radius outside the documented admin `--admin-radius` token.
- Use emoji as section markers.
- Use `font-black` on running body copy.
- Add a transition without letting `prefers-reduced-motion` reduce it.
- Load a font from a CDN. The CSP blocks it and the failure is silent.

**Always:**

- One accent colour per view, one primary action per view.
- `text-balance` on headings.
- `tabular-nums` wherever digits line up in a column.
- `aria-hidden` on decorative marks.

---

## 8. Responsive behaviour

Mobile first. Breakpoints are Tailwind's defaults; `md` and `lg` do the work.

- Grids: one column, then `md:grid-cols-2`, then `lg:grid-cols-3`.
- Type steps up at `md`, not at `sm`.
- Touch targets are at least 44px — `min-h-13` or `py-3.5` on controls.
- The page body must never scroll horizontally at 375px. Check it.

---

## 9. Motion

Motion is quiet and mostly limited to state changes. There is no scroll-jacking,
no parallax, and no entrance animation on content a reader came to read.

**Curves** — defined in `app/globals.css`:

| Token | Value | Use |
| --- | --- | --- |
| `--ease-entrance` | `cubic-bezier(0.16, 1, 0.3, 1)` | Things arriving. Decelerates in |
| `--ease-move` | `cubic-bezier(0.4, 0, 0.2, 1)` | Moving between two states |
| `--ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` | Things leaving |

Interactive elements inherit `--ease-entrance` from the base layer, so a plain
`transition-colors` is already on the right curve.

**Duration:** 150–200ms for colour and small state changes, 300ms for anything
that moves or resizes. Longer than 400ms on a hover reads as sluggish.

**Reduced motion** is handled globally: transitions collapse to a single frame
rather than disappearing, so state still changes but stops moving.

---

## 10. Admin workspace (premium redesign)

The admin is an **Operate** surface: the task leads, the brand lives in the
details. It is light-first with a dark navy frame.

- **Shell.** 244px sidebar, 76px collapsed, 68px header, 20px card radius
  (admin-only exception, adjustable 8–24px), 16px card gap, 24-32px content
  padding. The active navigation item is a light tab that reaches the sidebar
  edge with concave dark notches above and below.
  It glides between items with Framer Motion; the mobile drawer keeps its focus
  trap and `inert` background.
- **Surfaces.** Workspace `#F1F5F9`, cards `#FFFFFF`, border `#DCE4EF`, muted
  `#64748B`, ink `#0B1F3A`, sidebar `#041635`, accent `#1678CC`. Dark mode:
  workspace `#08111F`, card `#101A2E`, border `#22324B`, text `#F2F7FF`, with
  brighter success/error/info tokens for contrast.
- **Command bar.** A real search over the admin routes and actions, with
  `Ctrl/Cmd+K`, keyboard options and honest “pages only” wording. It never
  claims to search records that each module owns.
- **Dashboard.** A 12-column grid: 8-column service-topology card, 4-column
  2×2 KPI stack, then service performance/activity and queue/business pulse.
  The topology uses real counts; there is no map because the app has no
  geographic data. Unavailable values are “—”, never zero.
- **Appearance.** Theme, four blue/navy/white/black brand presets, custom
  colours, type, density, radius, sidebar width, shadow, motion, reduced motion
  and dashboard-widget visibility. Preferences are per user, per browser, in
  the existing `cyvrix_admin_appearance_<userId>` cookie.
- **Scope.** Only existing routes and real data. The proposed asset, incident,
  network-monitoring, field-engineering, project, contract, SLA, billing, team,
  integration and Nexus modules do not exist in this repository and are not
  linked. Legacy CMS pages inherit the shell and token bridge; a deep table and
  form redesign is a separate phase.

## 11. Cyvrix Engineer app

From the founder's design of 16 December 2026. Only under `/engineer-app`.

- **Surfaces.** Ground `#0A1322`, panels `#17243A` with the `xl` (16px) radius and no border,
  available-for-work panel `#14303A`, fields `#0A1322` with a `white/20` border.
- **Accent.** Solid buttons and the logo square are `#1F5FC8`, which carries white
  text at 5.9:1. Links, icons and the current tab stay `#7AB8F4`.
- **Type.** Inter, 24px bold page titles, 18px bold panel titles, 16px body, 14px
  labels. Outfit only on the pages before signing in.
- **Bottom bar.** Five items, icon over label, 64px high, clear of the phone's
  home indicator.

---

## Agent prompt

> Follow `DESIGN.md` in the project root. Dark UI on `#020817`, one accent
> `#2691F0`, Outfit for headings at weight 900 and Inter for everything else.
> Cards are `rounded-3xl border-white/10 bg-[#071126]`. Four corner radii only:
> xl, 2xl, 3xl, full. Every input needs a real label with `htmlFor`. Every
> interactive element needs a visible `focus-visible` ring. No claim goes on the
> page that cannot be evidenced — `npm run check:claims` will fail the build.
> The authenticated `/admin` workspace is the exception: it is light-first on
> `#F1F5F9` with its own tokens and radius in section 10; do not apply the dark
> public-site palette there.
