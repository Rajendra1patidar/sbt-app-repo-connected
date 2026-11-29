import { assert, freshBrowser, jwt, openApp, test, finish, settle, setLocks, breakWrites } from "./harness.mjs";
const APP = new URL("./.build/queue.mjs", import.meta.url).href;
setLocks(false);
const login = (app, id = "acct1") => app.api.setToken(jwt(id));
const err = (status, message = "x") => Object.assign(new Error(message), { status });
async function page() { const a = await openApp(APP); login(a); await a.whenOfflineQueueReady(); return a; }
async function reopened() { return page(); }

console.log("14b (2/3): replaying the queue");

await test("replays in the order created, resolving temporary ids as each record is really created", async () => {
  freshBrowser();
  const a = await page(); const calls = [];
  a.registerOfflineHandler("customer", async (q) => { calls.push(["customer", q.tempId]); await a.setOfflineIdRemap(q.tempId, "REAL-CUST"); });
  a.registerOfflineHandler("estimate", async (q) => {
    calls.push(["estimate", a.resolveOfflineId(q.payload.customerId)]);
    assert.equal(a.isUnresolvedOfflineId(q.payload.customerId), false, "the customer it needs is already created");
    await a.setOfflineIdRemap(q.placeholderId, "REAL-EST");
  });
  a.registerOfflineHandler("payment", async (p) => { calls.push(["payment", a.resolveOfflineId(p.invoiceId)]); });
  await a.enqueueOfflineAction("customer", { payload: {}, tempId: "offline-cust-1" });
  await a.enqueueOfflineAction("estimate", { payload: { customerId: "offline-cust-1" }, placeholderId: "offline-est-1" });
  await a.enqueueOfflineAction("payment", { invoiceId: "offline-est-1", amount: 5 });
  const progress = [];
  await a.flushOfflineQueue((p) => progress.push(p.ok));
  assert.deepEqual(calls, [["customer", "offline-cust-1"], ["estimate", "REAL-CUST"], ["payment", "REAL-EST"]]);
  assert.deepEqual(progress, [true, true, true]);
  assert.equal(a.getOfflineQueue().length, 0);
  const b = await reopened();
  assert.equal(b.getOfflineQueue().length, 0, "the empty queue is what was saved");
  assert.equal(b.resolveOfflineId("offline-cust-1"), "REAL-CUST", "id map survives a restart");
});

await test("each action is taken off the queue as soon as it is sent (a crash part-way doesn't resend the earlier ones)", async () => {
  freshBrowser();
  const a = await page(); let n = 0;
  a.registerOfflineHandler("payment", async () => { if (++n === 3) throw err(503); });
  for (let i = 0; i < 4; i++) await a.enqueueOfflineAction("payment", { i });
  await a.flushOfflineQueue();
  const b = await reopened();                                  // "app closed" right after the 503
  assert.deepEqual(b.getOfflineQueue().map((q) => q.payload.i), [2, 3], "0 and 1 are gone for good; 2 and 3 wait, in order");
});

await test("a temporary failure (offline, expired login, server waking) keeps it queued and stops the rest", async () => {
  for (const status of [0, 401, 408, 425, 429, 502, 503, 504]) {
    freshBrowser();
    const a = await page(); const seen = [];
    a.registerOfflineHandler("payment", async (p) => { seen.push(p.i); throw err(status); });
    await a.enqueueOfflineAction("payment", { i: 1 }); await a.enqueueOfflineAction("payment", { i: 2 });
    await a.flushOfflineQueue();
    assert.deepEqual(seen, [1], `status ${status}: stopped at the first`);
    assert.equal(a.getOfflineQueue().length, 2, `status ${status}: both still queued`);
    assert.equal(a.getFailedActions().length, 0, `status ${status}: not treated as a rejection`);
  }
});

await test("a real rejection moves it to the failed list (saved first), then carries on with the next", async () => {
  freshBrowser();
  const a = await page(); const ok = [];
  a.registerOfflineHandler("payment", async (p) => { if (p.i === 1) throw err(400, "Invalid amount"); ok.push(p.i); });
  await a.enqueueOfflineAction("payment", { i: 1 }); await a.enqueueOfflineAction("payment", { i: 2 });
  const progress = []; await a.flushOfflineQueue((p) => progress.push([p.action.payload.i, p.ok]));
  assert.deepEqual(ok, [2]);
  assert.deepEqual(progress, [[1, false], [2, true]]);
  const b = await reopened();
  assert.equal(b.getOfflineQueue().length, 0);
  const failed = b.getFailedActions();
  assert.equal(failed.length, 1);
  assert.equal(failed[0].message, "Invalid amount");
  assert.equal(failed[0].status, 400);
  assert.equal(failed[0].action.payload.i, 1);
});

await test("a stubborn server error is retried a few flushes, then given up on so it can't block the queue", async () => {
  freshBrowser();
  const a = await page();
  a.registerOfflineHandler("payment", async () => { throw err(500, "boom"); });
  await a.enqueueOfflineAction("payment", { i: 1 }); await a.enqueueOfflineAction("payment", { i: 2 });
  for (let k = 1; k <= 4; k++) { await a.flushOfflineQueue(); assert.equal(a.getOfflineQueue()[0].attempts, k); assert.equal(a.getFailedActions().length, 0); }
  const b = await reopened();
  assert.equal(b.getOfflineQueue()[0].attempts, 4, "the count survives a restart");
  b.registerOfflineHandler("payment", async () => { throw err(500, "boom"); });   // a reopened app registers its handlers again
  await b.flushOfflineQueue();                                 // 5th failure: given up on
  assert.equal(b.getFailedActions().length, 1);
  assert.equal(b.getFailedActions()[0].action.payload.i, 1);
});

await test("a crash between 'recorded as failed' and 'removed from queue' leaves it in both, and a retry doesn't double the failed entry", async () => {
  freshBrowser();
  const a = await page();
  const act = await a.enqueueOfflineAction("payment", { i: 1 });
  await a.kvUpdate("failed", () => JSON.stringify([{ action: act, message: "old", status: 400, failedAt: "2026-05-01T00:00:00.000Z" }]));
  const b = await reopened();                                  // reopened after the "crash"
  b.registerOfflineHandler("payment", async () => { throw err(400, "still bad"); });
  await b.flushOfflineQueue();
  assert.equal(b.getOfflineQueue().length, 0);
  assert.equal(b.getFailedActions().length, 1, "one entry, not two");
  assert.equal(b.getFailedActions()[0].message, "still bad");
});

await test("if the failure can't be recorded, the action stays queued: it is never lost", async () => {
  freshBrowser();
  const a = await page();
  a.registerOfflineHandler("payment", async () => { throw err(400, "Invalid"); });
  await a.enqueueOfflineAction("payment", { i: 1 });
  const restore = breakWrites(["failed"]);                     // the app can't write the failed list
  await a.flushOfflineQueue(); await settle(); restore();
  assert.equal(JSON.parse(await a.kvGet("queue")).length, 1, "still in storage's queue, not dropped into nowhere");
  assert.equal(a.getOfflineQueue().length, 1);
});

await test("if only the queue write fails after the failure was recorded, it ends up in BOTH lists (never in neither)", async () => {
  freshBrowser();
  const a = await page();
  a.registerOfflineHandler("payment", async () => { throw err(400, "Invalid"); });
  await a.enqueueOfflineAction("payment", { i: 1 });
  const restore = breakWrites(["queue"]);                      // recording it works, taking it off the queue does not
  await a.flushOfflineQueue(); await settle(); restore();
  const inFailed = JSON.parse(await a.kvGet("failed") || "[]").length;
  const inQueue = JSON.parse(await a.kvGet("queue") || "[]").length;
  assert.equal(inFailed, 1);
  assert.equal(inQueue, 1);
});

await test("if the sent action can't be taken off the queue, that is NOT mistaken for the server rejecting it", async () => {
  freshBrowser();
  const a = await page(); const progress = [];
  a.registerOfflineHandler("payment", async () => {});
  await a.enqueueOfflineAction("payment", { i: 1 }); await a.enqueueOfflineAction("payment", { i: 2 });
  const restore = breakWrites(["queue"]);
  await a.flushOfflineQueue((p) => progress.push(p));
  restore(); await settle();
  assert.equal(a.getFailedActions().length, 0, "not wrongly reported as failed");
  assert.equal(progress.length, 0, "no success reported for something not safely recorded");
  assert.equal(a.getOfflineQueue().length, 2, "memory matches what storage holds");
});

await test("an action cancelled while the queue is being sent is skipped, not sent", async () => {
  freshBrowser();
  const a = await page(); const sent = [];
  let ids;
  a.registerOfflineHandler("payment", async (p) => { sent.push(p.i); if (p.i === 1) a.cancelQueuedAction(ids[1]); });
  const x = await a.enqueueOfflineAction("payment", { i: 1 }); const y = await a.enqueueOfflineAction("payment", { i: 2 });
  ids = [x.id, y.id];
  await a.flushOfflineQueue(); await settle();
  assert.deepEqual(sent, [1]);
});

await test("nothing is sent while signed out, and nothing is sent twice by a second overlapping flush in the same tab", async () => {
  freshBrowser();
  const a = await page(); let n = 0;
  a.registerOfflineHandler("payment", async () => { n++; await settle(30); });
  await a.enqueueOfflineAction("payment", { i: 1 });
  await Promise.all([a.flushOfflineQueue(), a.flushOfflineQueue()]);
  assert.equal(n, 1);
  await a.enqueueOfflineAction("payment", { i: 2 });
  a.api.setToken(null); await a.flushOfflineQueue();
  assert.equal(n, 1, "signed out: not sent");
});

console.log("\nediting the queue");

await test("cancelling an unsynced record also cancels everything that depends on it, and that is saved", async () => {
  freshBrowser();
  const a = await page();
  const c = await a.enqueueOfflineAction("customer", { payload: {}, tempId: "offline-cust-1" });
  await a.enqueueOfflineAction("estimate", { payload: { customerId: "offline-cust-1" }, placeholderId: "offline-est-1" });
  await a.enqueueOfflineAction("payment", { invoiceId: "offline-est-1", amount: 1 });
  await a.enqueueOfflineAction("estimateReturn", { docId: "offline-est-1", lines: [] });
  const other = await a.enqueueOfflineAction("challan", { n: 7 });
  const removed = a.cancelQueuedAction(c.id);
  assert.equal(removed.length, 4, "customer, estimate, payment and return");
  assert.deepEqual(a.getOfflineQueue().map((q) => q.id), [other.id], "memory right away");
  await settle();
  const b = await reopened();
  assert.deepEqual(b.getOfflineQueue().map((q) => q.id), [other.id], "and in storage");
  assert.deepEqual(a.cancelQueuedAction("nope"), []);
});

await test("editing a queued action is saved", async () => {
  freshBrowser();
  const a = await page();
  const x = await a.enqueueOfflineAction("estimate", { payload: { total: 1 }, placeholderId: "offline-est-1" });
  a.updateQueuedAction(x.id, { payload: { payload: { total: 99 }, placeholderId: "offline-est-1" } });
  assert.equal(a.findQueuedAction((q) => q.id === x.id).payload.payload.total, 99, "visible at once");
  await settle();
  const b = await reopened();
  assert.equal(b.getOfflineQueue()[0].payload.payload.total, 99);
});

await test("retrying a failed action puts it back at the end of the queue (and can drop the 'changed elsewhere' check)", async () => {
  freshBrowser();
  const a = await page();
  a.registerOfflineHandler("estimateEdit", async () => { throw err(409, "changed elsewhere"); });
  await a.enqueueOfflineAction("estimateEdit", { id: "e1", payload: { total: 5, expectedUpdatedAt: "2026-05-01" } });
  await a.flushOfflineQueue();
  assert.equal(a.getFailedActions().length, 1);
  await a.enqueueOfflineAction("challan", { n: 1 });
  const fid = a.getFailedActions()[0].action.id;
  assert.equal(await a.retryFailedAction("missing"), false);
  assert.equal(await a.retryFailedAction(fid, { overwrite: true }), true);
  const q = a.getOfflineQueue();
  assert.deepEqual(q.map((x) => x.type), ["challan", "estimateEdit"], "at the end");
  assert.equal("expectedUpdatedAt" in q[1].payload.payload, false);
  assert.equal(q[1].payload.payload.total, 5);
  assert.equal(q[1].attempts, 0);
  assert.equal(a.getFailedActions().length, 0);
  const b = await reopened();
  assert.deepEqual(b.getOfflineQueue().map((x) => x.type), ["challan", "estimateEdit"]);
  assert.equal(b.getFailedActions().length, 0);
});

await test("discarding a failed action is saved", async () => {
  freshBrowser();
  const a = await page();
  a.registerOfflineHandler("payment", async () => { throw err(400); });
  await a.enqueueOfflineAction("payment", {}); await a.flushOfflineQueue();
  a.discardFailedAction(a.getFailedActions()[0].action.id); await settle();
  assert.equal(a.getFailedActions().length, 0);
  assert.equal((await reopened()).getFailedActions().length, 0);
});

finish();
