# Cyvrix admin dashboard — visual verification

Captured 6 December 2026 from the local production build (`next build` + `next start`) and the
development build, against the local seeded PostgreSQL database.

## Final palette

The default is **Cyvrix Blue** — `#041635` navy, `#1678CC` action blue and `#E8EEF7` cool grey —
replacing the forest-green reference palette at the user's request. The original reference images
remain in `../cyvrix-dashboard/` for layout comparison only.

## Files

| File | What it shows |
| --- | --- |
| `01-dashboard-1440.png` | Dashboard at 1440 × 1000, expanded sidebar |
| `03-appearance-light-1440.png` | Appearance Centre, light mode, live preview |
| `04-appearance-harbour-1440.png` | Harbour preset selected |
| `05-appearance-dark-1440.png` | Appearance Centre, dark mode |
| `06-system-dark-1440.png` | System mode with an emulated dark OS preference |
| `07-dashboard-collapsed-1440.png` | Dashboard with the 72px collapsed sidebar |
| `08-dashboard-1920.png` | Dashboard at 1920 × 1080 |
| `09-dashboard-1280.png` | Dashboard at 1280 × 900 |
| `10-dashboard-1024.png` | Dashboard at 1024 × 900, sidebar still docked |
| `11-dashboard-768.png` | Dashboard at 768 × 900, drawer navigation |
| `12-dashboard-390.png` | Dashboard at 390 × 844, mobile top |
| `12b-dashboard-390-lower.png` | Mobile metric cards and work queue, scrolled |
| `13-mobile-drawer-390.png` | Mobile navigation drawer |
| `14-appearance-768.png` | Appearance Centre at 768 × 900 |
| `15-appearance-390.png` | Appearance Centre at 390 × 844 |
| `16-production-dashboard-1440.png` | Dashboard served by the production build |
| `17-account-menu-1440.png` | Account menu in the new shell |
| `18-notifications-1440.png` | Notifications menu empty state |
| `19-production-appearance-1440.png` | Appearance Centre served by the production build |

## Premium redesign (December 2026)

The admin shell and dashboard were refined again against the supplied video: curved active
navigation, a Ctrl-K command bar, a wider 8/4 operations grid, service-performance and priority
panels, and brand-safe appearance presets. The pre-redesign screenshots in this folder are the
**before** set; `premium/README.md` records the synthetic preview captures; production after-captures are pending deployment.

## Data

The local database contains the application seed (admin identity, services, FAQs, legal pages,
blog posts). It contains no operational leads, tickets, newsletter subscribers or security scans.
The dashboard therefore shows genuine zero and "not connected"/"no scan" states, not fabricated
production figures. The appearance preview uses explicitly labelled **illustrative** sample values
inside a design preview; it is not connected to operational data.

## Responsive checks

No horizontal page overflow was measured at 1920, 1440, 1280, 1024, 768 or 390 CSS pixels. The
sidebar is docked at 1024 and above, becomes an off-canvas drawer below 1024, and the mobile metric
cards are single-column at 390.
