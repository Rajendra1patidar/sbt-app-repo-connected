# Update 3, item 15b: real types for everything in `lib/`

Extract this zip over your repo folder (same level as `backend/` and `frontend/`), saying yes to overwrite. **Apply 15a first** (it is the base: this zip includes newer copies of three of its files, `types/index.ts`, `lib/api.ts` and `store/useAppStore.ts`). Frontend only: no backend change, no `npm install`, no settings.

Two shared screens changed slightly, so if you edited them since the last zip, merge by hand: `components/dashboard/CaptureBar.tsx` (one function made generic) and `components/views/OfflineSyncPanel.tsx` (the labels, four small lines).

## What changed

Loose `any` in `src/lib/`: 132 -> 0. Whole app: 919 -> 784.

- **The offline queue now knows what each queued action carries.** `OfflinePayloads` lists the seven kinds (customer, estimate, estimate edit, estimate return, payment, challan, stock take) and exactly what each one holds. Queueing something with the wrong fields, or replaying it with the wrong ones, is now a compile error. This is the part of the app where a mistake is costliest, because the person is offline and cannot see it fail.
- **`offlineQueue`, `offlineSync`, `offlineRehydrate`, `dataCache`, `localDb`:** all typed. `dataCache` has a real `CachedData` shape. The queue's handlers, the id-remap and the "what the screen shows while it waits" logic use real Customer / Estimate / Payment / Item types.
- **Business-logic helpers typed with real records:** `points`, `estimates` (state chips, grouping, payment habit), `stockStatus`, `stockCover`, `bookingLogic`, `daySummary`, `brief`, `money`, `contractorMessages`, `stockTakeParser`, `estimateDraft`.
- **`captureParser`** (the quick-capture bar): every action now says which Item / Customer / Vendor / Estimate it matched, and the "which one?" candidates are typed per kind. `CaptureBar`'s picker is generic to match.
- **`mapbox`:** the loader returns the real library type (type only, so the map library is still kept out of the main download; `check:precache` confirms).
- **New small files:** `lib/errors.ts` (the `errorStatus` / `errorMessage` helpers, moved out of `api.ts`, which re-exports them so nothing else changes) and `lib/customerPayload.ts` (the customer form's conversion, shared by the store and the offline sync).

## Behaviour changes, all small

- **A customer added while offline now syncs with its map location and credit limit.** Before, the raw form went to the server, so a location picked on the map (sent as `locationLat` / `locationLng`) was dropped and an empty credit limit was not turned into "no limit". It now uses the same conversion as saving online.
- A payment queued offline now has its amount converted to a number when it is sent (it was passed as typed).
- A purchase no longer has a "deleted" check in the stock-cover maths: the server has no such field on purchases, so it never did anything.
- In the "Waiting to sync" panel, a queued change of a kind this version does not know (from another version of the app) shows "Queued change" instead of blank. The Return and Delivery labels are unchanged.

## Caught on the way

`npm run verify:offline` failed after my first pass: I had changed how `findQueuedAction` and `updateQueuedAction` are called, and your 14b tests call them the old way. I put the old call shapes back (the typed forms are added on top: `findQueuedAction("estimate", ...)` and `updateQueuedAction<"estimate">(id, ...)`), so **the tests are unchanged and all 4 files pass (62 checks)**.

## Checked

- `tsc` clean, production build passes, precache check passes (map library still out of the offline cache), design check passes, `verify:offline` 4/4 files.
- Backend untouched; its tests were not re-run.

## NOT checked

- No real browser or server. Worth one real test: go offline, add a customer with a map location and a credit limit, add an estimate for them, come back online, and confirm the customer shows the location and the estimate syncs.

## Still loose, and why

- `Loose` (one named alias) is still used by the Money-screen API answers from 15a, and now also by the Customer Portal client (`customerPortalApi`), whose screen is not typed yet.
- The remaining 784 are all in components (`src/components`, `App.tsx`). Next is 15c.

## Still to come

15c: components, busiest first (`InvoiceApp`, `EstimateSheet`, the views and modals). Then item 16 (split the store).
