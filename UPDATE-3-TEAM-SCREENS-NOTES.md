# Update 3, step 10a: the Team screens (and the old files cleared out)

Extract this zip over your repo folder (same level as `backend/` and `frontend/`), overwriting when asked. Frontend only: no backend change, no new settings, no `npm install`.

A zip can't delete files, so **after extracting, run this one command** from the repo folder. It removes 16 old files (2,718 lines) that nothing imports any more:

```
git rm frontend/src/components/layout/Sidebar.tsx frontend/src/components/layout/Topbar.tsx frontend/src/components/layout/BottomNav.tsx frontend/src/components/modals/DocumentModal.tsx frontend/src/components/modals/StatusChoicePopup.tsx frontend/src/components/modals/ItemPickerSheet.tsx frontend/src/components/modals/EstimateFilterSheet.tsx frontend/src/components/dashboard/AlertStrip.tsx frontend/src/components/dashboard/BalanceBeam.tsx frontend/src/components/dashboard/DueThisWeek.tsx frontend/src/components/dashboard/PositionBar.tsx frontend/src/components/dashboard/TodaySnapshot.tsx frontend/src/components/dashboard/UnderlineTabs.tsx frontend/src/components/views/DocumentList.tsx frontend/src/components/common/SwipeRow.tsx frontend/src/components/items/ItemDetailDrawer.tsx
```

These are exactly the files your `check-design.mjs` already listed as unused. I deleted them in my copy and the type check, design check and production build all stayed green. (The four backend files from the original list are not in this command: I could not tell which four were meant, so I left the backend alone. Tell me the names and I will check each one.)

This zip was made from the repo you uploaded (steps 1 to 8, 12, 13 and 14 in). Shared files that changed only a little, so if you edited them since, merge by hand: `InvoiceApp.tsx` (see "Wiring"), `layout/ScreenTitle.tsx` (one line) and `scripts/check-design.mjs` (the unused list is now empty).

## What changed

**Labour** · opens on today's total, then today's sessions (time, workers, customer, material chips, total, delete with Undo), each worker's share, and History by day (tap a day for its split). Logging a session is now a **sheet from the + button**, not a form at the top of the page. A half-typed session asks "Discard changes?". If a save fails, the sheet stays open with what you typed (before, the form cleared either way).

**Contractors** · period (Week / Month / Year / Custom), the total points, cement / saria / contractor counts, then contractors by amount billed. Tap one for a **sheet**: phone (tap to add or edit), points by cement and saria, every estimate in the period, Share or print. Points now show without trailing zeros (62.4, not 62.40). The maths is the same code as before.

**Points settings** · now a sheet. Rules are grouped by category, with a **Live / Upcoming / Ended** chip on schemes. Editing still uses the form sheet; deleting still shows the Undo toast.

**Approvals** · Pending / All. "Waiting for you" first, with Reject and Approve under each request; decided ones sit below as a record. Same actions and the same owner-only message as before.

**Share pop-ups** · the contractor share is a sheet (totals only, or full breakdown; WhatsApp or print). The bill share keeps its picture drawing exactly as it was; only the frame is new: WhatsApp on top, Download and SMS below. The customer portal share was already on the sheet in step 7.

**Short titles** · "Labour" and "Contractors" (the long names were cut off beside the + and search buttons).

## Wiring (`InvoiceApp.tsx`, four small edits)

1. Import `LabourSessionSheet`.
2. The Labour route passes `openModal` and no longer passes the form's props.
3. A new modal type, `labourSession`.
4. `screenActions.labour`: the + on the Labour title.

## Checked

Type check, design check and production build pass. I also drove the real app in headless Chromium against a stand-in server, at phone and desktop width: 64 checks on Labour, Contractors, Points settings and Approvals, and 12 on the bill share. They cover opening and saving, a failed save keeping the form, Discard changes, Escape closing only the top sheet, the 2 estimates of "Ramesh Patel" and "ramesh patel" merging, and no sideways scroll.

Not checked: your real server, a real phone, WhatsApp actually opening, and the printed contractor report. Try those once.

## Still to come

Step 10b (Profile): Settings, Audit log, Portal admin, location picker, Waiting-to-sync.
