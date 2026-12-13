# Premium admin redesign — verification

## Live production captures

These are the authoritative after captures. They were taken from
`https://www.cyvrix.co.uk/admin` and `/admin/appearance` on 13 December 2026,
against the production deployment of `cebb81e` (the merge of PR #35, which
includes #33 and #34).

| File | What it shows |
| --- | --- |
| `live-dashboard-1920.png` | Dashboard at 1920, light, expanded sidebar |
| `live-dashboard-1440.png` | Dashboard at 1440, light |
| `live-dashboard-2560.png` | Dashboard at 2560, light |
| `live-dashboard-390.png` | Dashboard at 390, mobile top |
| `live-dashboard-dark-1440.png` | Dashboard at 1440, dark mode |
| `live-dashboard-collapsed-1440.png` | Dashboard with the 76px collapsed sidebar |
| `live-sidebar-1440.png` | Active-tab flare and navigation at 1440 |
| `live-appearance-1440.png` | Appearance Centre, light mode, live preview |
| `live-appearance-dark-1440.png` | Appearance Centre, dark mode |
| `live-mobile-drawer-390.png` | Mobile navigation drawer at 390 |

Measured in the live session:

- No horizontal page overflow at 1920, 1440, 2560 or 390.
- The active tab's white pill and the sidebar both end at x=244; the inverse
  fillets flare above and below the tab.
- The collapsed sidebar is 76px. The mobile drawer opens and closes without
  overflow.
- The dashboard, appearance page and dark mode produce 0 console errors; the
  only warnings are two font-preload notices.
- An unauthenticated request to `/admin` redirects to
  `/login?next=%2Fadmin`.

The captures show aggregate counts and audit action labels only; no client
records, personal data or credentials are visible.

## Before

The previous shell is recorded in the parent folder:

- `../01-dashboard-1440.png` — dashboard, expanded sidebar
- `../05-appearance-dark-1440.png` — appearance, dark mode
- `../19-production-appearance-1440.png` — pre-redesign production appearance

## Design-stage preview (superseded)

These captures came from a temporary local harness that rendered the real shell
components and `admin-theme.css` with explicitly labelled synthetic figures. They
are kept for design comparison; the live captures above are the final evidence.

| File | What it shows |
| --- | --- |
| `preview-1920-light.png` | Premium shell and dashboard at 1920 |
| `preview-1280-light.png` | 1280 layout |
| `preview-1024-light.png` | 1024 layout, sidebar still docked |
| `preview-768-light.png` | 768 layout |
| `preview-390-light.png` | 390 mobile top |
| `preview-1440-dark.png` | Dark mode at 1440 |
| `preview-1440-collapsed.png` | Collapsed 76px sidebar |
| `preview-1440-command.png` | Ctrl-K command palette with a real page result |
| `preview-sidebar-curve.png` | Earlier active-tab detail |

## Data note

The preview numbers (`18`, `32`, `24`, `100`, `1,248`) are synthetic and
labelled on the page. The production dashboard uses the real Prisma loaders and
Vercel Analytics. A real zero is displayed as `0`; an unavailable or restricted
value is `—`, never a substituted zero.
