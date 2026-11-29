import { assert, freshBrowser, jwt, openApp, test, finish, settle, setLocks, breakWrites } from "./harness.mjs";
const APP = new URL("./.build/queue.mjs", import.meta.url).href;
const login = (app, id = "acct1") => app.api.setToken(jwt(id));
async function tab() { const a = await openApp(APP); login(a); await a.whenOfflineQueueReady(); return a; }

console.log("14b (3/3): two tabs, locks, durability, full disk");
setLocks(false);

await test("two open tabs adding at the same time never lose each other's work (80 of 80)", async () => {
  freshBrowser();
  const t1 = await tab(), t2 = await tab();
  await Promise.all(Array.from({ length: 40 }, (_, i) => Promise.all([
    t1.enqueueOfflineAction("payment", { tab: 1, i }), t2.enqueueOfflineAction("payment", { tab: 2, i }),
  ])));
  await settle(150);
  const raw = JSON.parse(await t1.kvGet("queue"));
  assert.equal(raw.length, 80);
  assert.equal(new Set(raw.map((a) => a.id)).size, 80);
  assert.equal(t1.getOfflineQueue().length, 80, "tab 1 sees everything");
  assert.equal(t2.getOfflineQueue().length, 80, "tab 2 sees everything");
});

await test("a tab with an out-of-date picture can't wipe out another tab's work", async () => {
  freshBrowser();
  const t1 = await tab(), t2 = await tab();
  await t1.enqueueOfflineAction("payment", { who: "tab1" });
  assert.equal(t2.getOfflineQueue().length, 0, "precondition: tab 2 hasn't heard about it yet (its picture is stale)");
  await t2.enqueueOfflineAction("payment", { who: "tab2" });       // written from the stale picture
  const raw = JSON.parse(await t1.kvGet("queue"));
  assert.deepEqual(raw.map((a) => a.payload.who).sort(), ["tab1", "tab2"], "both survive in storage");
  await settle(100);
  assert.equal(t1.getOfflineQueue().length, 2);
  assert.equal(t2.getOfflineQueue().length, 2);
});

await test("a change in one tab shows up in the other, and its listeners are told", async () => {
  freshBrowser();
  const t1 = await tab(), t2 = await tab(); const heard = [];
  t2.subscribeOfflineQueue((q) => heard.push(q.length));
  const x = await t1.enqueueOfflineAction("payment", { n: 1 });
  await settle(100);
  assert.equal(t2.getOfflineQueue().length, 1);
  assert.equal(heard[heard.length - 1], 1);
  t1.cancelQueuedAction(x.id); await settle(100);
  assert.equal(t2.getOfflineQueue().length, 0);
  assert.equal(heard[heard.length - 1], 0);
});

await test("a failed list change in one tab reaches the other too", async () => {
  freshBrowser();
  const t1 = await tab(), t2 = await tab();
  t1.registerOfflineHandler("payment", async () => { throw Object.assign(new Error("bad"), { status: 400 }); });
  await t1.enqueueOfflineAction("payment", {}); await t1.flushOfflineQueue(); await settle(100);
  assert.equal(t2.getFailedActions().length, 1);
  assert.equal(t2.getOfflineQueue().length, 0);
});

console.log("\nonly one tab sends the queue");

await test("with two tabs open, a reconnect that wakes both sends each action exactly once", async () => {
  freshBrowser(); setLocks(true);
  const t1 = await tab(), t2 = await tab(); const sent = [];
  const handler = (name) => async (p) => { sent.push(`${name}:${p.i}`); await settle(15); };
  t1.registerOfflineHandler("payment", handler("t1")); t2.registerOfflineHandler("payment", handler("t2"));
  for (let i = 0; i < 5; i++) await t1.enqueueOfflineAction("payment", { i });
  await settle(100);
  await Promise.all([t1.flushOfflineQueue(), t2.flushOfflineQueue()]);
  await settle(100);
  const ids = sent.map((s) => s.split(":")[1]).sort();
  assert.deepEqual(ids, ["0", "1", "2", "3", "4"], `each exactly once, got ${sent.join(" ")}`);
  assert.equal(JSON.parse(await t1.kvGet("queue")).length, 0);
  setLocks(false);
});

await test("a tab that arrives after the other has finished finds the queue empty and sends nothing", async () => {
  freshBrowser(); setLocks(true);
  const t1 = await tab(), t2 = await tab(); let n = 0;
  t1.registerOfflineHandler("payment", async () => { n++; }); t2.registerOfflineHandler("payment", async () => { n++; });
  await t1.enqueueOfflineAction("payment", { i: 1 }); await settle(100);
  await t1.flushOfflineQueue(); await settle(100);
  await t2.flushOfflineQueue();
  assert.equal(n, 1);
  setLocks(false);
});

await test("if the browser has no Web Locks, the queue is still sent", async () => {
  freshBrowser(); setLocks(false);
  const a = await tab(); let n = 0;
  a.registerOfflineHandler("payment", async () => { n++; });
  await a.enqueueOfflineAction("payment", {}); await a.flushOfflineQueue();
  assert.equal(n, 1);
});

await test("if requesting the lock itself breaks, it runs without one (and a failing replay is not run twice)", async () => {
  freshBrowser();
  Object.defineProperty(globalThis.navigator, "locks", { value: { request: async () => { throw new Error("SecurityError"); } }, configurable: true, writable: true });
  const a = await tab(); let n = 0;
  a.registerOfflineHandler("payment", async () => { n++; });
  await a.enqueueOfflineAction("payment", {}); await a.flushOfflineQueue();
  assert.equal(n, 1);
  setLocks(false);
});

console.log("\nsaving safely");

await test("queue writes ask the disk to confirm (durable), not just the cache", async () => {
  freshBrowser();
  const calls = []; const real = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (store, mode, opts) { calls.push({ mode, opts }); return real.call(this, store, mode, opts); };
  try {
    const a = await tab();
    calls.length = 0;
    await a.enqueueOfflineAction("payment", {});
    assert.ok(calls.some((c) => c.mode === "readwrite" && c.opts && c.opts.durability === "strict"), JSON.stringify(calls));
  } finally { IDBDatabase.prototype.transaction = real; }
});

await test("a full disk: the rebuildable data copy is sacrificed first, and the work is still saved", async () => {
  freshBrowser();
  const a = await tab();
  await a.saveDataCache({ customers: [{ id: "c" }] });
  assert.ok(await a.kvGet("dataCache"), "precondition: a saved copy exists");
  const restore = breakWrites(["queue"], { times: 1 });          // the first write fails, as if full
  const act = await a.enqueueOfflineAction("payment", { n: 1 });
  restore();
  assert.ok(act, "the work was saved on the retry");
  assert.equal(await a.kvGet("dataCache"), null, "the copy was dropped to make room");
  assert.equal(JSON.parse(await a.kvGet("queue")).length, 1);
});

await test("still full after that: it says so (null), and the screen does not pretend it was saved", async () => {
  freshBrowser();
  const a = await tab();
  const restore = breakWrites(["queue"]);
  const act = await a.enqueueOfflineAction("payment", { n: 1 });
  restore(); await settle();
  assert.equal(act, null);
  assert.equal(a.getOfflineQueue().length, 0, "not shown as waiting");
  assert.equal(await a.kvGet("queue"), null, "and nothing half-written");
  assert.ok(await a.enqueueOfflineAction("payment", { n: 2 }), "and the next try, once there is room, works");
});

await test("a background edit that can't be written is put back on screen to match what is really saved", async () => {
  freshBrowser();
  const a = await tab();
  const x = await a.enqueueOfflineAction("estimate", { payload: { total: 1 }, placeholderId: "offline-est-1" });
  const restore = breakWrites(["queue"]);
  a.updateQueuedAction(x.id, { payload: { payload: { total: 2 }, placeholderId: "offline-est-1" } });
  await settle(100); restore();
  assert.equal(a.getOfflineQueue()[0].payload.payload.total, 1, "memory agrees with storage again");
});

await test("saving an id mapping can fail without turning a successful send into an error", async () => {
  freshBrowser();
  const a = await tab();
  const restore = breakWrites(["idRemap"]);
  await a.setOfflineIdRemap("offline-cust-9", "REAL-9");          // must not throw
  restore();
  assert.equal(a.resolveOfflineId("offline-cust-9"), "REAL-9", "still usable this session");
});

await test("many saves started together all land, in the order asked", async () => {
  freshBrowser();
  const a = await tab();
  await Promise.all(Array.from({ length: 12 }, (_, i) => a.enqueueOfflineAction("payment", { i })));
  assert.deepEqual(a.getOfflineQueue().map((q) => q.payload.i), Array.from({ length: 12 }, (_, i) => i));
  const b = await tab();
  assert.deepEqual(b.getOfflineQueue().map((q) => q.payload.i), Array.from({ length: 12 }, (_, i) => i));
});

console.log("\nlistening for changes");

await test("a listener is called straight away, again once the saved queue has loaded, and stops when unsubscribed", async () => {
  freshBrowser();
  const seed = await tab(); await seed.enqueueOfflineAction("payment", { n: 1 }); await seed.enqueueOfflineAction("payment", { n: 2 });
  const a = await openApp(APP); login(a);                         // opened, NOT yet loaded
  const seen = []; const off = a.subscribeOfflineQueue((q) => seen.push(q.length));
  assert.equal(seen[0], 0, "immediately: nothing loaded yet");
  await a.whenOfflineQueueReady();
  assert.equal(seen[seen.length - 1], 2, "told again once loaded");
  off(); const n = seen.length;
  await a.enqueueOfflineAction("payment", { n: 3 });
  assert.equal(seen.length, n, "no more calls after unsubscribing");
});

finish();
