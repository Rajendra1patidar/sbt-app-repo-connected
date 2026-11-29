// Tiny test runner + browser-ish globals shared by the item 14 checks.
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import "fake-indexeddb/auto";

export { assert };

export function makeLocalStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (globalThis.__lsFull) { const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; } m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
    keys: () => [...m.keys()],
  };
}

export function jwt(id) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b({ alg: "none" })}.${b({ id })}.sig`;
}

/** A fresh "browser profile": empty localStorage and an empty IndexedDB. */
export function freshBrowser() {
  const ls = makeLocalStorage();
  globalThis.window = globalThis;
  globalThis.localStorage = ls;
  globalThis.indexedDB = new IDBFactory();
  globalThis.__lsFull = false;
  return ls;
}

let n = 0;
/** A fresh copy of the app's modules, as after closing and reopening the app (same browser profile). */
export async function openApp(file) {
  return import(`${file}?load=${++n}`);
}

const results = [];
export async function test(name, fn) {
  try { await fn(); results.push([true, name]); console.log("  ok   " + name); }
  catch (e) { results.push([false, name]); console.log("  FAIL " + name + "\n       " + String(e.stack || e).split("\n").slice(0, 4).join("\n       ")); }
}
export function finish() {
  const bad = results.filter((r) => !r[0]).length;
  console.log(`\n${results.length - bad}/${results.length} passed`);
  process.exit(bad ? 1 : 0);
}

// ---- extras for the queue checks ----
export const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

/** Web Locks stand-in, shared by every "tab" in this process (exclusive, ifAvailable supported). */
const held = new Set();
export const fakeLocks = {
  async request(name, opts, cb) {
    if (opts && opts.ifAvailable && held.has(name)) return cb(null);
    held.add(name);
    try { return await cb({ name }); } finally { held.delete(name); }
  },
};
export function setLocks(on) {
  Object.defineProperty(globalThis.navigator, "locks", { value: on ? fakeLocks : undefined, configurable: true, writable: true });
}

/** Makes IndexedDB writes to the given kv keys fail (until restored). `when` can limit it further. */
export function breakWrites(keys, { times = Infinity } = {}) {
  const proto = IDBObjectStore.prototype, real = proto.put;
  let n = 0;
  proto.put = function (value, key) {
    if (keys.includes(key) && n < times) { n++; throw new DOMException("disk full", "QuotaExceededError"); }
    return real.call(this, value, key);
  };
  return () => { proto.put = real; };
}
