import { assert, freshBrowser, jwt, openApp, test, finish, settle, setLocks, breakWrites } from "./harness.mjs";
const APP = new URL("./.build/queue.mjs", import.meta.url).href;
setLocks(false);
const ACT = (id, extra = {}) => ({ id, type: "payment", payload: { amount: 1 }, createdAt: `2026-05-01T10:00:0${id.slice(-1)}.000Z`, accountId: "acct1", ...extra });
const login = (app, id = "acct1") => app.api.setToken(jwt(id));

console.log("14b (1/3): saving, reloading, accounts, moving the old data across");

await test("an enqueued action is saved, and still there after the app is closed and reopened", async () => {
  freshBrowser();
  const a = await openApp(APP); login(a);
  const act = await a.enqueueOfflineAction("payment", { amount: 500, invoiceId: "inv1" }, { id: "ph1" });
  assert.ok(act && act.id && act.accountId === "acct1");
  assert.equal(a.getOfflineQueue().length, 1);
  assert.equal(a.offlineQueueCount(), 1);
  const b = await openApp(APP); login(b); await b.whenOfflineQueueReady();      // app reopened
  assert.equal(b.getOfflineQueue().length, 1);
  assert.deepEqual(b.getOfflineQueue()[0].payload, { amount: 500, invoiceId: "inv1" });
  assert.equal(b.getOfflineQueue()[0].placeholder.id, "ph1");
  assert.equal(JSON.parse(await b.kvGet("queue")).length, 1, "really in IndexedDB");
  assert.equal(localStorage.getItem("sbt_offline_queue"), null, "and not in localStorage");
});

await test("enqueueing before the queue has even loaded still works", async () => {
  freshBrowser();
  const a = await openApp(APP); login(a);
  const [x, y] = await Promise.all([a.enqueueOfflineAction("challan", { n: 1 }), a.enqueueOfflineAction("challan", { n: 2 })]);
  assert.ok(x && y);
  const b = await openApp(APP); login(b); await b.whenOfflineQueueReady();
  assert.deepEqual(b.getOfflineQueue().map((q) => q.payload.n), [1, 2], "both saved, in order");
});

await test("one account can't see or sync another's actions, and changing yours never touches theirs", async () => {
  freshBrowser();
  const a = await openApp(APP); login(a, "acct1");
  await a.enqueueOfflineAction("payment", { who: "one" });
  login(a, "acct2");
  assert.equal(a.getOfflineQueue().length, 0, "acct2 sees nothing of acct1's");
  const mine = await a.enqueueOfflineAction("payment", { who: "two" });
  a.cancelQueuedAction(mine.id); await settle();
  const raw = JSON.parse(await a.kvGet("queue"));
  assert.deepEqual(raw.map((q) => q.payload.who), ["one"], "acct1's action untouched by acct2's changes");
  login(a, "acct1");
  assert.deepEqual(a.getOfflineQueue().map((q) => q.payload.who), ["one"]);
});

await test("signed out: nothing is visible", async () => {
  freshBrowser();
  const a = await openApp(APP); login(a);
  await a.enqueueOfflineAction("payment", {});
  a.api.setToken(null);
  assert.equal(a.getOfflineQueue().length, 0);
  assert.equal(a.offlineQueueCount(), 0);
});

console.log("\nmoving the old localStorage queue across");

await test("queue, failed list and id map are copied across identically, then removed from localStorage", async () => {
  const ls = freshBrowser();
  const q = JSON.stringify([ACT("a1"), ACT("a2"), ACT("a3")]);
  const f = JSON.stringify([{ action: ACT("f1"), message: "rejected", status: 400, failedAt: "2026-05-02T00:00:00.000Z" }]);
  const r = JSON.stringify({ "offline-cust-1": "real-1" });
  ls.setItem("sbt_offline_queue", q); ls.setItem("sbt_offline_failed", f); ls.setItem("sbt_offline_id_remap", r);
  const a = await openApp(APP); login(a); await a.whenOfflineQueueReady();
  assert.deepEqual(a.getOfflineQueue().map((x) => x.id), ["a1", "a2", "a3"], "order kept");
  assert.equal(a.getFailedActions().length, 1);
  assert.equal(a.resolveOfflineId("offline-cust-1"), "real-1");
  assert.equal(await a.kvGet("queue"), q, "byte for byte");
  assert.equal(await a.kvGet("failed"), f);
  assert.equal(await a.kvGet("idRemap"), r);
  assert.equal(ls.getItem("sbt_offline_queue"), null);
  assert.equal(ls.getItem("sbt_offline_failed"), null);
  assert.equal(ls.getItem("sbt_offline_id_remap"), null);
});

await test("moving across twice changes nothing (no duplicates)", async () => {
  const ls = freshBrowser();
  ls.setItem("sbt_offline_queue", JSON.stringify([ACT("a1"), ACT("a2")]));
  const a = await openApp(APP); login(a); await a.whenOfflineQueueReady();
  const b = await openApp(APP); login(b); await b.whenOfflineQueueReady();
  assert.deepEqual(b.getOfflineQueue().map((x) => x.id), ["a1", "a2"]);
});

await test("if IndexedDB already holds some actions, the two lists are combined with nothing lost or doubled", async () => {
  const ls = freshBrowser();
  const seed = await openApp(APP);
  await seed.kvSet("queue", JSON.stringify([ACT("a1"), ACT("a2")]));
  ls.setItem("sbt_offline_queue", JSON.stringify([ACT("a2"), ACT("a3")]));
  const a = await openApp(APP); login(a); await a.whenOfflineQueueReady();
  assert.deepEqual(a.getOfflineQueue().map((x) => x.id), ["a1", "a2", "a3"]);
  assert.equal(ls.getItem("sbt_offline_queue"), null);
});

await test("if the copy can't be written, NOTHING is deleted and the app carries on from localStorage as before", async () => {
  const ls = freshBrowser();
  const q = JSON.stringify([ACT("a1"), ACT("a2")]);
  ls.setItem("sbt_offline_queue", q);
  const restore = breakWrites(["queue", "failed", "idRemap"]);
  const a = await openApp(APP); login(a); await a.whenOfflineQueueReady();
  restore();
  assert.equal(await a.activeStore(), "localstorage");
  assert.equal(ls.getItem("sbt_offline_queue"), q, "old data untouched");
  assert.deepEqual(a.getOfflineQueue().map((x) => x.id), ["a1", "a2"], "still shown, so nobody thinks their work vanished");
  const added = await a.enqueueOfflineAction("payment", { n: 9 });
  assert.ok(added, "new work still saves (to localStorage, as it always did)");
  assert.equal(JSON.parse(ls.getItem("sbt_offline_queue")).length, 3);
  // next start, IndexedDB healthy again: everything moves across, once each
  const b = await openApp(APP); login(b); await b.whenOfflineQueueReady();
  assert.equal(await b.activeStore(), "indexeddb");
  assert.equal(b.getOfflineQueue().length, 3);
  assert.deepEqual(b.getOfflineQueue().map((x) => x.id).slice(0, 2), ["a1", "a2"]);
  assert.equal(ls.getItem("sbt_offline_queue"), null);
});

await test("all-or-nothing: if only ONE of the three copies fails, none of the old data is deleted", async () => {
  const ls = freshBrowser();
  const q = JSON.stringify([ACT("a1")]);
  const f = JSON.stringify([{ action: ACT("f1"), message: "m", failedAt: "2026-05-02T00:00:00.000Z" }]);
  ls.setItem("sbt_offline_queue", q); ls.setItem("sbt_offline_failed", f);
  const restore = breakWrites(["failed"]);               // the queue copies fine, the failed list does not
  const a = await openApp(APP); login(a); await a.whenOfflineQueueReady();
  restore();
  assert.equal(ls.getItem("sbt_offline_queue"), q, "the queue was copied but its old copy is NOT deleted");
  assert.equal(ls.getItem("sbt_offline_failed"), f);
  assert.equal(await a.activeStore(), "localstorage");
  assert.equal(a.getOfflineQueue().length, 1);
  assert.equal(a.getFailedActions().length, 1);
  const b = await openApp(APP); login(b); await b.whenOfflineQueueReady();      // healthy next start
  assert.equal(b.getOfflineQueue().length, 1, "no duplicate from the earlier partial copy");
  assert.equal(b.getFailedActions().length, 1);
  assert.equal(ls.getItem("sbt_offline_queue"), null);
});

await test("old data that isn't valid JSON is left in place and doesn't break anything", async () => {
  const ls = freshBrowser();
  ls.setItem("sbt_offline_queue", "{oops");
  const a = await openApp(APP); login(a); await a.whenOfflineQueueReady();
  assert.equal(a.getOfflineQueue().length, 0);
  assert.equal(ls.getItem("sbt_offline_queue"), "{oops");
  assert.ok(await a.enqueueOfflineAction("payment", {}), "new work still saves");
});

await test("with no IndexedDB at all it works from localStorage exactly as before", async () => {
  const ls = freshBrowser();
  delete globalThis.indexedDB;
  const a = await openApp(APP); login(a);
  assert.ok(await a.enqueueOfflineAction("payment", { n: 1 }));
  assert.equal(await a.activeStore(), "localstorage");
  assert.equal(JSON.parse(ls.getItem("sbt_offline_queue")).length, 1);
  const b = await openApp(APP); login(b); await b.whenOfflineQueueReady();
  assert.equal(b.getOfflineQueue().length, 1);
});

finish();
