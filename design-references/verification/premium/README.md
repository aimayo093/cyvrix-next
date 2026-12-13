# Premium admin redesign — verification

These captures come from a temporary local preview harness that rendered the
**real** admin shell components, navigation, command bar and `admin-theme.css`.
The figures are explicitly labelled synthetic; they are not workspace data and
the harness was removed before the production commit.

## Before

The previous shell is recorded in the parent folder:

- `../01-dashboard-1440.png` — dashboard, expanded sidebar
- `../05-appearance-dark-1440.png` — appearance, dark mode
- `../19-production-appearance-1440.png` - pre-redesign production appearance

## After (design preview)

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
| `preview-sidebar-curve.png` | Active-tab curve detail |

The preview had no horizontal page overflow at any captured width. It was
checked in light, dark and collapsed modes; the production dashboard and
appearance page will be captured after deployment. Until then, the pre-redesign
captures in the parent folder are the production references.

## Data note

The preview numbers (`18`, `32`, `24`, `100`, `1,248`) are synthetic and
labelled on the page. The production dashboard uses the real Prisma loaders
and Vercel Analytics; unavailable values render as `—`, never zero.
