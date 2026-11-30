# Update 2 — Profile screens (item 10b)

Extract this zip over your repo folder (same level as `backend/` and `frontend/`), overwriting when asked. Apply it after the Team zip (10a). Frontend only: no backend change, no new settings, no `npm install`. It touches none of the shared files (`InvoiceApp.tsx`, the store), so nothing you edited there can clash.

## What changed

**Settings**
- Same page, same single **Save changes** button, now in grouped sections: Business, Item categories, Item brands, WhatsApp, UPI, Staff approval limit, Staff accounts, Export, Backups, Security.
- Categories and brands are tags you can remove, with an Add box under them.
- **Save changes** is now off until you really change something. Before, it could look switched on with nothing changed.
- **Staff accounts**: the list is a group; **Add staff account** opens a sheet. Removing a login now asks first, because it can't be undone.
- **Change PIN** is one row that opens one sheet with all three boxes (it used to walk through them one at a time). Same rules: 4 to 6 digits, signs out your other devices.
- **Backups** shows one word for the state (Working, Not running, Last attempt failed, No backup yet), the facts in a group, a **Download backup** row, and the nightly jobs behind Show / Hide with a status chip each.
- A staff login still sees only their own PIN.

**Audit log**: entries grouped by day (Today, Yesterday, then the date), a chip on each (Created, Edited, Deleted), filter chips and a search box. It draws the newest 100 and has **Show more**.

**Customer portal**
- The tabs are a row of chips, with the number of waiting requests on Requests. A one-line banner points to them from the other tabs.
- Categories, Items and Schemes are lists with status chips (Visible / Hidden, Shown / Hidden, Live / Upcoming / Ended / Paused). Tapping one opens its sheet; **Add** rows open the same sheet empty.
- Category and scheme sheets only change the page. **Save changes** at the bottom sends them to customers, as before. A portal item saves to the server from its own **Save item**. Move up / Move down are inside the category sheet and apply right away.
- Requests show a New person / Existing customer chip, Approve & send PIN (opens WhatsApp as before), and Dismiss. Media and WhatsApp tabs are grouped fields.
- The page no longer draws its own title on top of the shell's.

**Waiting to sync**: now one quiet line ("2 changes waiting to sync", "1 need attention", **Sync now**). Tap the line for a sheet with everything: the ones that failed with the reason, Retry or Discard, and the ones still waiting with a remove button. Removing and discarding still ask first.

**Share estimate** is a sheet: the same picture, then three rows (Download image, Send on WhatsApp, Send by SMS). The picture drawing is untouched.

**Location picker** is a sheet over the form. The map and search code is untouched. A phone only starts a swipe-down from the sheet's top edge or title, so dragging the map won't close it.

None of these 12 screens imports `UIPrimitives` or draws its own pop-up any more. (The customer portal share pop-up was already on the shared sheet from the Sell screens.)

## Still using the old `UIPrimitives` file

The Money screens (Expenses, Ledger, Bank, Cash flow, Reports, Share report, Financial years, Advanced billing), as agreed. Also these nine, which are in none of the items you asked for: Dashboard, EstimatesView, OrdersView, StockHealthView, GlobalSearchOverlay, ViewEstimateModal, OwnerOnlyNotice and the two map cards (estimates, godowns). Say so if you want them moved too; until then `UIPrimitives.tsx` stays.

## Files in this zip

New: `modals/PortalAdminSheets.tsx` (the category, scheme and portal item sheets)

Rewritten: `views/SettingsView.tsx`, `views/ChangePinCard.tsx`, `views/StaffManagementCard.tsx`, `views/BackupCard.tsx`, `views/AuditLogView.tsx`, `views/PortalAdminView.tsx`, `views/PortalUploadButton.tsx`, `views/OfflineSyncPanel.tsx`, `modals/InvoiceShareModal.tsx`, `modals/LocationPickerModal.tsx`

## Tested

Type check, design check, production build and the offline-cache check pass. 68 checks in a real browser on a phone-sized screen against a stand-in server, including: edit and save settings; add and remove tags; add a staff login, cancel and confirm removing one; PIN mismatch, wrong current PIN and success; audit log grouping, filters and search; portal categories (edit, reorder, add, delete, save), items, schemes, requests (approve shows the PIN and opens WhatsApp, dismiss); the sync banner and sheet; the share sheet; the location sheet. The Team checks from the last zip pass again. No sideways scrolling, no tiny buttons, no console errors. I also looked at the screens in light and dark.

**Not tested here, please try once:** the map itself (needs your Mapbox key and internet; the sheet, search box, error message and Cancel were tested), photo and video uploads to Cloudinary, and the Export and Backup downloads. They use the same code as before.

## Try it on your phone (about three minutes)

1. Settings: **Save changes** should be off. Change the organization name, see the note, Save. Add a category tag and remove it.
2. Settings, **Add staff account**, then Cancel. Open **Change PIN**.
3. Audit log: tap Deleted, then search for something.
4. Customer portal: open a category, rename it, Done, then **Save changes**. Look at Requests.
5. With airplane mode on, make an estimate. The line "1 change waiting to sync" should appear; tap it.
6. A customer's location field, Map: search a place and **Use this location**.
7. Estimates, open one, More, **Share bill**.

## Commit

```
git add -A
git commit -m "Profile screens on the new design: Settings, Audit log, Customer portal, Waiting to sync, share and map sheets"
git push
```

Next: item 14b (the sync queue moves to IndexedDB), then item 15.
