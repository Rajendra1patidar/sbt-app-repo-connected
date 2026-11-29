# Update 2, item 14b: the sync queue moves to IndexedDB

Apply AFTER items 12, 13 and 14a (it uses the storage layer 14a added). Extract over your repo folder, saying yes
to overwrite. Frontend only: no backend change, no `npm install`, no settings. Commit and push; it goes live
when Netlify deploys.

## READ THIS FIRST: don't roll this back while anything is waiting to sync

Once this version has run, queued work lives in IndexedDB. The older version only looks in localStorage, so if you
went back to it, anything still waiting would be invisible there (not deleted, just not shown). If you ever need
to go back, first let everything sync (the "waiting to sync" number is 0), or ask me and I'll send a one-way export.

## What this is

Work done without a connection (a new customer, an estimate, a payment, a challan, a stock take, a return) waits in
a queue on the phone until it can be sent. That queue lived in localStorage: one ~5 MB pool shared with everything
else on the site, where it could be crowded out. It now lives in IndexedDB, with far more room.

## What changed

- **"Saved" now means saved on the disk.** Saving offline work is now confirmed before the app says "saved offline".
  If the phone can't store it, you get the existing "storage is full" message and nothing is pretended. (The
  function now returns a promise, so every place that uses it was updated. TypeScript flagged two spots where
  forgetting would have meant "always saved", and both are fixed.)
- **Two open tabs can't overwrite each other.** Every change to the queue is one read-and-write inside a single
  database transaction, so a tab with a stale picture (say the browser and the installed app) can't wipe out work
  added in the other. Each tab shows the other's changes within a moment.
- **Only one tab sends the queue.** When you reconnect, both tabs wake up; now only one replays the queue and the
  other waits. This is an addition beyond moving storage, and it matters: **only estimates are protected against
  being sent twice** (they carry an idempotency key). A payment, challan, customer, stock take or return sent
  twice would be recorded twice. Browsers without Web Locks just send as before.
- **Old data is moved across safely.** On the first start after the update, the queue, the failed list and the
  id map are copied into IndexedDB and each copy is read back and compared. Only when ALL THREE are confirmed are
  the old localStorage versions deleted. If any copy fails, nothing is deleted and that page carries on with
  localStorage exactly as before; the next start tries again. If both places hold entries, they are combined
  with nothing lost or doubled.
- **Failures are recorded before leaving the queue.** An action the server rejects is now written to the failed
  list first and only then removed from the queue. A crash in between leaves it in both (and the failed list never
  shows it twice), instead of in neither.
- **An action cancelled while a send is running is skipped**, instead of still being sent.
- **The app's data load waits for the queue to load** before showing "unsynced" rows on top, so they don't flicker
  on start-up. It waits at the last moment, so the downloads still begin immediately.

## Check it (about 5 minutes, Chrome on a computer is easiest)

1. **Before updating**, open the app, switch DevTools > Network to Offline, and add a payment or a customer. It
   shows as waiting. Then update and open the app again.
2. The waiting item should still be listed. DevTools > Application > **IndexedDB** > `sbt-offline` > `kv` shows
   `queue`; Application > **Local storage** no longer has `sbt_offline_queue`.
3. Go back online: it should send by itself and the waiting count should drop to 0.
4. Two tabs: open the app in two tabs, set one tab Offline, add a payment. The other tab's "waiting" count should
   rise within a second. Go online: it should be sent once (check the Payments list for no duplicate).

## Checked

- `tsc` clean, build passes, design check passes, backend 508 tests pass.
- **41 checks of the queue** (plus the 21 for the data copy from 14a), run against the real code and a
  standards-compliant fake IndexedDB, simulating the app closing and reopening: saving and reloading; one account
  never seeing another's work; the old data moved across byte for byte (and kept when any copy fails, including
  when only one of the three fails); replaying in order with temporary ids resolved; retry-later versus rejection;
  crash windows; cancel and retry; two tabs adding 80 actions at once with none lost; a stale tab unable to
  clobber another; only one tab sending; full-disk handling; durable writes.
- **Each safety rule was broken on purpose and the checks caught it** (8 of 8): non-atomic writes, no lock,
  deleting old data after a failed copy, no cross-tab refresh, reporting "saved" on failure, non-durable writes,
  losing an action in the crash window, and one login seeing another's queue. One of those (the crash window)
  was NOT caught at first; I added the missing tests, and now it is.
- **The checks are included**: `frontend/scripts/verify-offline-storage/`. Run them before changing this code:
  `cd frontend`, `npm install --no-save fake-indexeddb` (a one-off, does not touch package.json), then
  `npm run verify:offline`. They are not part of the build.

## NOT checked, and limits you should know

- **No real browser here.** Real IndexedDB in Safari and on your phones, real Web Locks, and the real
  cross-tab messages could only be checked against stand-ins. Steps 1-4 above are that check. The risk is
  highest on older iPhones.
- **A small double-send window remains, as before:** if the app is killed in the moment after the server accepts an
  action and before the queue write that removes it is saved, that action is sent again next time. For estimates
  that is harmless (idempotency key). For payments and the other types it would create a duplicate. The window is
  tiny, and slightly wider than before because the removal now waits for the disk to confirm. **The real fix is
  to give payments, challans, customers, stock takes and returns an idempotency key like estimates have (a
  backend change). I recommend it as a next step; say the word.**
- A copy of the OLD app still open in another tab right after the update keeps using localStorage. Anything it
  queues is picked up on the next start. Reloading that tab fixes it.
- Phones that clear a website's storage after a long time without use (Safari does this for sites you haven't
  opened in about a week, unless the app is installed to the home screen) can lose queued work. Same as before.
