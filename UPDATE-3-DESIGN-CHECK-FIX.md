# Fix for the failing `check:design` step in GitHub Actions

`npm run check:design` reported 120 problems. All 120 are fixed here: class-name changes only, no logic. Extract over your repo folder, then commit and push.

## What changed
| Rule | Count | Change |
|---|---|---|
| `text-[9px]` to `text-[11.5px]` (under 12px) | 41 | now `text-micro` (12px) |
| `text-ink/25` to `text-ink/60` (too pale) | 54 | now `text-mute` (45 and above) or `text-faint` (below 45) |
| `text-brand/good/bad-400/500`, `text-warn-400/500` (too light) | 19 | now the `-600` shade (`-700` for warn) |
| white text on `bg-brand-600` | 6 | now `bg-brand-500` (`border-brand-600` on the same line too, in `ItemPickerSheet.tsx`) |

10 files, all under `frontend/src/components/`: `dashboard/` (AlertStrip, DueThisWeek, PositionBar, TodaySnapshot), `layout/` (BottomNav, Sidebar, Topbar), `modals/` (DocumentModal, ItemPickerSheet, StatusChoicePopup).

## What you will notice
- Text that was 9 to 11.5px in the Sidebar, BottomNav, alert strip and document sheet is now 12px. Labels there may sit a little tighter or wrap, so give those screens a quick look.
- Greys are a touch darker. Everything that was `text-ink/NN` is now one of the two readable greys.
- Save buttons and selected chips in the document and item-picker sheets use the solid `brand-500` blue.

## What I tested
I ran your real `scripts/check-design.mjs` on the original source (120 problems) and on the fixed source (OK, 0 problems). I did not run `npm run build`, since the changes are only class names inside strings.
