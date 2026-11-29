import { assert, freshBrowser, jwt, openApp, test, finish } from "./harness.mjs";
const APP = new URL("./.build/data-copy.mjs", import.meta.url).href;
const STATE = { customers: [{ id: "c1", name: "Ramesh" }], items: [{ id: "i1" }], role: "owner", settings: { gst: false }, reorderSuggestions: ["not cached"] };
const LEGACY = (accountId, savedAt, extra = {}) => JSON.stringify({ savedAt, accountId, data: { customers: [{ id: "old" }], ...extra } });

console.log("14a: saved data copy -> IndexedDB");

await test("saves and loads after a restart, from IndexedDB", async () => {
  freshBrowser();
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  await a.saveDataCache(STATE);
  assert.equal(await a.activeStore(), "indexeddb");
  const b = await openApp(APP);               // app closed and reopened
  const snap = await b.loadDataCache();
  assert.deepEqual(snap.data.customers, STATE.customers);
  assert.equal(snap.data.role, "owner");
  assert.equal(snap.accountId, "acct1");
  assert.ok(!("reorderSuggestions" in snap.data), "derived lists are not saved");
  assert.equal(localStorage.getItem("sbt_data_cache"), null, "nothing goes to localStorage any more");
});

await test("never shows one account's copy to another login", async () => {
  freshBrowser();
  const a = await openApp(APP); a.api.setToken(jwt("acct1")); await a.saveDataCache(STATE);
  a.api.setToken(jwt("acct2"));
  assert.equal(await a.loadDataCache(), null);
  a.api.setToken(jwt("acct1"));
  assert.ok(await a.loadDataCache());
});

await test("saving while signed out stores nothing (it would belong to nobody)", async () => {
  freshBrowser();
  const a = await openApp(APP); a.api.setToken(null);
  await a.saveDataCache(STATE);
  assert.equal(await a.kvGet("dataCache"), null);
});

await test("a copy with no account tag is never shown, even to a signed-in login", async () => {
  freshBrowser();
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  await a.kvSet("dataCache", JSON.stringify({ savedAt: "2026-01-01T00:00:00Z", data: { customers: [{ id: "leak" }] } }));
  assert.equal(await a.loadDataCache(), null);
});

await test("garbage in storage is treated as no copy, not a crash", async () => {
  freshBrowser();
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  await a.kvSet("dataCache", "{not json"); assert.equal(await a.loadDataCache(), null);
  await a.kvSet("dataCache", JSON.stringify({ savedAt: "x", accountId: "acct1" })); assert.equal(await a.loadDataCache(), null);
});

console.log("\nmoving the old localStorage copy across");

await test("copies it to IndexedDB byte for byte, then deletes the old one", async () => {
  const ls = freshBrowser();
  const raw = LEGACY("acct1", "2026-05-01T10:00:00.000Z");
  ls.setItem("sbt_data_cache", raw);
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  const snap = await a.loadDataCache();                       // first start after the update
  assert.deepEqual(snap.data.customers, [{ id: "old" }]);
  assert.equal(await a.kvGet("dataCache"), raw, "the copy is identical to what localStorage held");
  assert.equal(ls.getItem("sbt_data_cache"), null, "old copy deleted once the new one is confirmed");
});

await test("a save before the first load still moves the old copy first (no lost older data, no stale overwrite)", async () => {
  const ls = freshBrowser();
  ls.setItem("sbt_data_cache", LEGACY("acct1", "2026-05-01T10:00:00.000Z"));
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  await a.saveDataCache(STATE);                                // newer than the legacy one
  const snap = await a.loadDataCache();
  assert.deepEqual(snap.data.customers, STATE.customers, "the fresh save wins over the old copy");
  assert.equal(ls.getItem("sbt_data_cache"), null);
});

await test("when both exist, the newer one is kept", async () => {
  // IndexedDB newer than localStorage
  let ls = freshBrowser();
  let a = await openApp(APP); a.api.setToken(jwt("acct1"));
  const newer = LEGACY("acct1", "2026-06-01T00:00:00.000Z", { marker: "idb" });
  await a.kvSet("dataCache", newer);
  ls.setItem("sbt_data_cache", LEGACY("acct1", "2026-05-01T00:00:00.000Z", { marker: "ls" }));
  let b = await openApp(APP); b.api.setToken(jwt("acct1"));
  assert.equal((await b.loadDataCache()).data.marker, "idb");
  assert.equal(ls.getItem("sbt_data_cache"), null);
  // localStorage newer than IndexedDB
  ls = freshBrowser();
  a = await openApp(APP); a.api.setToken(jwt("acct1"));
  await a.kvSet("dataCache", LEGACY("acct1", "2026-05-01T00:00:00.000Z", { marker: "idb" }));
  ls.setItem("sbt_data_cache", LEGACY("acct1", "2026-06-01T00:00:00.000Z", { marker: "ls" }));
  b = await openApp(APP); b.api.setToken(jwt("acct1"));
  assert.equal((await b.loadDataCache()).data.marker, "ls");
});

await test("if the copy can't be written to IndexedDB, the old data is NOT deleted", async () => {
  const ls = freshBrowser();
  const raw = LEGACY("acct1", "2026-05-01T10:00:00.000Z");
  ls.setItem("sbt_data_cache", raw);
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  assert.equal(await a.activeStore(), "indexeddb");
  const proto = IDBObjectStore.prototype, realPut = proto.put;
  proto.put = function () { throw new DOMException("disk full", "QuotaExceededError"); };
  try { assert.equal(await a.importLegacy("dataCache", (l) => l), "kept-old-copy"); } finally { proto.put = realPut; }
  assert.equal(ls.getItem("sbt_data_cache"), raw, "still there, untouched");
});

await test("if the copy reads back DIFFERENTLY from what was written, the old data is NOT deleted", async () => {
  const ls = freshBrowser();
  const raw = LEGACY("acct1", "2026-05-01T10:00:00.000Z");
  ls.setItem("sbt_data_cache", raw);
  const a = await openApp(APP);
  await a.activeStore();
  // The write succeeds, but the verification read (the 2nd read of the import) comes back altered.
  const realGet = IDBObjectStore.prototype.get; let reads = 0;
  IDBObjectStore.prototype.get = function (k) {
    const req = realGet.call(this, k);
    if (++reads === 2) {
      let real;
      Object.defineProperty(req, "result", { configurable: true, get: () => (real === undefined ? undefined : "SOMETHING ELSE"), set: (v) => { real = v; } });
    }
    return req;
  };
  let result;
  try { result = await a.importLegacy("dataCache", (legacy) => legacy); } finally { IDBObjectStore.prototype.get = realGet; }
  assert.equal(reads >= 2, true, "the verification read really happened");
  assert.equal(result, "kept-old-copy");
  assert.equal(ls.getItem("sbt_data_cache"), raw, "old copy still there, untouched");
});

await test("control: the same import with an honest read-back succeeds and deletes the old copy", async () => {
  const ls = freshBrowser();
  ls.setItem("sbt_data_cache", LEGACY("acct1", "2026-05-01T10:00:00.000Z"));
  const a = await openApp(APP);
  assert.equal(await a.importLegacy("dataCache", (legacy) => legacy), "imported");
  assert.equal(ls.getItem("sbt_data_cache"), null);
});

await test("old data that isn't valid JSON is left alone and nothing crashes", async () => {
  const ls = freshBrowser();
  ls.setItem("sbt_data_cache", "{broken");
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  assert.equal(await a.loadDataCache(), null);
  assert.equal(ls.getItem("sbt_data_cache"), "{broken", "not deleted: we could not read it, so we can't say it is safe to drop");
});

await test("importing again with nothing old does nothing", async () => {
  freshBrowser();
  const a = await openApp(APP);
  assert.equal(await a.importLegacy("dataCache", (l) => l), "nothing-to-import");
});

console.log("\nsigning out");

await test("sign-out removes the copy from IndexedDB and any old localStorage one", async () => {
  const ls = freshBrowser();
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  await a.saveDataCache(STATE);
  ls.setItem("sbt_data_cache", "stale old copy");
  a.api.setToken(null);
  a.clearPrivateCaches();
  const b = await openApp(APP);
  assert.equal(await b.kvGet("dataCache"), null);
  assert.equal(ls.getItem("sbt_data_cache"), null);
});

await test("a save still in flight when someone signs out can't bring the copy back", async () => {
  freshBrowser();
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  const saving = a.saveDataCache(STATE);       // not awaited
  a.clearPrivateCaches();                      // sign-out right behind it
  await saving;
  assert.equal(await a.kvGet("dataCache"), null);
});

console.log("\nwhen IndexedDB isn't available");

await test("falls back to localStorage, exactly as before", async () => {
  const ls = freshBrowser();
  delete globalThis.indexedDB;
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  await a.saveDataCache(STATE);
  assert.equal(await a.activeStore(), "localstorage");
  assert.ok(ls.getItem("sbt_data_cache"));
  const b = await openApp(APP);
  assert.deepEqual((await b.loadDataCache()).data.customers, STATE.customers);
});

await test("falls back when opening the database fails", async () => {
  const ls = freshBrowser();
  globalThis.indexedDB = { open() { throw new Error("SecurityError"); } };
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  await a.saveDataCache(STATE);
  assert.equal(await a.activeStore(), "localstorage");
  assert.ok(ls.getItem("sbt_data_cache"));
});

await test("in fallback mode a full localStorage just means no saved copy (no crash)", async () => {
  freshBrowser();
  delete globalThis.indexedDB;
  const a = await openApp(APP); a.api.setToken(jwt("acct1"));
  globalThis.__lsFull = true;
  await a.saveDataCache(STATE);               // must not throw
  assert.equal(await a.loadDataCache(), null);
});

console.log("\nshared by two open tabs");

await test("two tabs updating the same value never lose each other's changes", async () => {
  freshBrowser();
  const t1 = await openApp(APP), t2 = await openApp(APP);
  const add = (tab, tag, i) => tab.kvUpdate("queue", (cur) => JSON.stringify([...(cur ? JSON.parse(cur) : []), `${tag}${i}`]));
  await Promise.all(Array.from({ length: 40 }, (_, i) => Promise.all([add(t1, "a", i), add(t2, "b", i)])));
  const all = JSON.parse(await t1.kvGet("queue"));
  assert.equal(all.length, 80);
  assert.equal(new Set(all).size, 80, "all 80 present, none duplicated or lost");
});

await test("operations run in the order they were asked for", async () => {
  freshBrowser();
  const a = await openApp(APP);
  const p = [a.kvSet("queue", "1"), a.kvSet("queue", "2"), a.kvDelete("queue"), a.kvSet("queue", "3")];
  await Promise.all(p);
  assert.equal(await a.kvGet("queue"), "3");
});

await test("an update that throws changes nothing", async () => {
  freshBrowser();
  const a = await openApp(APP);
  await a.kvSet("queue", "keep");
  await assert.rejects(a.kvUpdate("queue", () => { throw new Error("boom"); }), /boom/);
  assert.equal(await a.kvGet("queue"), "keep");
  assert.equal(await a.kvUpdate("queue", (c) => c + "!"), "keep!", "and later operations still work");
});

finish();
