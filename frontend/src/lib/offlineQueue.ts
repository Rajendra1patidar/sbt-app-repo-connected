/**
 * Offline queue for the flows a sales/field person needs to keep working
 * without signal: adding a new Customer, creating an Estimate or Delivery
 * Challan, recording a Payment, and doing a Stock Take. Everything else in
 * the app still requires connectivity (see the PWA setup in vite.config.ts
 * for why the app *shell* still opens offline even though most data actions
 * don't work without a network).
 *
 * Kept in IndexedDB (lib/localDb.ts), with localStorage as the fallback where IndexedDB isn't
 * available. It used to be localStorage only; it moved because localStorage is a single ~5 MB
 * pool shared with everything else on the site, and this queue is unsynced business records that
 * must never be squeezed out. The rules that matter:
 *   - An action counts as SAVED only once the write has committed. enqueueOfflineAction() returns
 *     a promise and resolves with the action only then (null = it could not be saved).
 *   - Every change is a read-modify-write inside ONE IndexedDB transaction, so two open tabs (say
 *     the browser and the installed app) can't overwrite each other's changes with stale copies.
 *   - Reads (the "N waiting" badge, the on-screen placeholders) are answered from a copy held in
 *     memory, loaded when the app starts and refreshed when another tab changes the queue.
 *   - Only one tab replays the queue at a time (Web Locks), so a reconnect that wakes two tabs
 *     doesn't send the same payment twice.
 * Data written by the old version is moved across on start, checked, and only then deleted from
 * localStorage (see hydrate below).
 *
 * Cross-record references (an offline Estimate for a customer who was also
 * just added offline, a Payment against that same offline Estimate) are
 * handled with a small ID-remap: anything created offline gets a temporary
 * "offline-..." id so the UI has something to work with immediately: see
 * setOfflineIdRemap/resolveOfflineId. Actions always replay in the order
 * they were created, so the customer/estimate a later action depends on has
 * already synced (and remapped to its real id) by the time that later
 * action's handler runs — see offlineSync.ts for where each handler
 * resolves these before calling the real API.
 *
 * Usage:
 *   registerOfflineHandler("challan", (payload) => api.documents("challan").create(payload));
 *   registerOfflineHandler("stockTake", (payload) => api.stockAdjustments.bulk(payload));
 *   ...
 *   enqueueOfflineAction("challan", v);           // when a save fails because we're offline
 *   flushOfflineQueue();                          // called automatically on reconnect + app load
 */

import type { Customer, CustomerInput, DocumentBody, DocumentInput, Estimate, Id, Payment, PaymentInput, ReturnLineInput, StockLineInput, MoneyInput } from "../types";
import { currentAccountId } from "./account";
import { errorMessage, errorStatus } from "./errors";
import { kvDelete, kvGet, kvUpdate, importLegacy, removeLegacy, forceLocalStorage, warmUpLocalDb, type KvKey } from "./localDb";

/** What each kind of queued action carries, i.e. everything needed to send it later. */
export interface OfflinePayloads {
  challan: DocumentInput;
  stockTake: { lines: StockLineInput[]; reason?: string; godownId?: Id };
  payment: PaymentInput;
  /** `tempId` stands in for the customer's id until the server gives the real one. */
  customer: { payload: CustomerInput; tempId: string };
  /** A new estimate. `placeholderId` is its temporary id; `partialAmountPaid` is money taken up front, sent as a payment after. */
  estimate: { payload: DocumentBody; idempotencyKey: string; placeholderId: string; partialAmountPaid?: MoneyInput; customerId?: Id; date?: string };
  estimateEdit: { id: Id; payload: DocumentBody };
  estimateReturn: { docId: Id; lines: ReturnLineInput[]; date?: string };
}

export type OfflineActionType = keyof OfflinePayloads;

/** The on-screen stand-in record kept for the kinds of action that create something. */
export interface OfflinePlaceholders {
  customer: Customer;
  estimate: Estimate;
  payment: Payment;
}
/** The stand-in record kept with a queued action of kind K (none for the kinds that create nothing). */
export type PlaceholderFor<K extends OfflineActionType> = K extends keyof OfflinePlaceholders ? OfflinePlaceholders[K] : undefined;

interface ActionBase {
  id: string;
  createdAt: string;
  /** Account that created it — only that account's login will sync it. */
  accountId?: string;
  /** Times a flush hit a (non-connectivity) server error for this action. */
  attempts?: number;
}

/** A queued action of kind K (every kind when K is left out). Check `.type` to narrow `.payload`. */
export type QueuedAction<K extends OfflineActionType = OfflineActionType> = {
  [P in K]: ActionBase & {
    type: P;
    payload: OfflinePayloads[P];
    /** The on-screen stand-in record, so it can be re-shown after a refresh. */
    placeholder?: PlaceholderFor<P>;
  };
}[K];

export type OfflineAction = QueuedAction;

export interface FailedAction {
  action: OfflineAction;
  message: string;
  status?: number;
  failedAt: string;
}

const MAX_FAILED = 50;

// ---- The copy held in memory ----
// Everything here covers ALL accounts on this device; the read functions below narrow it to the
// signed-in account. Changes are applied here at once (so the screen reacts immediately) and
// written to storage right behind; once the write has committed, this copy is replaced by what
// storage actually holds (see commit).
let queueMem: OfflineAction[] = [];
let failedMem: FailedAction[] = [];
let remapMem: Record<string, string> = {};

function parse<T>(text: string | null, fallback: T): T {
  if (!text) return fallback;
  try {
    const v = JSON.parse(text);
    return v == null ? fallback : (v as T);
  } catch {
    return fallback;
  }
}

/** Only the signed-in account's actions (older entries with no account tag count as theirs). */
function readQueue(): OfflineAction[] {
  void whenReady();
  const me = currentAccountId();
  if (!me) return [];
  return queueMem.filter((a) => !a.accountId || a.accountId === me);
}

type Listener = (queue: OfflineAction[]) => void;
const listeners = new Set<Listener>();
const failedListeners = new Set<(list: FailedAction[]) => void>();

function notify() {
  const queue = readQueue();
  for (const l of listeners) l(queue);
}

function notifyFailed() {
  const list = getFailedActions();
  for (const l of failedListeners) l(list);
}

/** Subscribe to queue changes (for a "N pending" badge). Returns an unsubscribe fn. */
export function subscribeOfflineQueue(listener: Listener) {
  listeners.add(listener);
  listener(readQueue());
  return () => {
    listeners.delete(listener);
  };
}

export function getOfflineQueue(): OfflineAction[] {
  return readQueue();
}

export function offlineQueueCount(): number {
  return readQueue().length;
}

// ---- Loading, and keeping every tab's copy current ----

let readyPromise: Promise<void> | null = null;

/**
 * Resolves once the queue has been loaded from storage (and anything an older version left in
 * localStorage has been moved across). Until then the read functions see an empty queue, so code
 * that is about to look at the queue (the app's data load, replaying it) waits for this first.
 */
export function whenOfflineQueueReady(): Promise<void> {
  return whenReady();
}
function whenReady(): Promise<void> {
  if (!readyPromise) readyPromise = hydrate();
  return readyPromise;
}

// Signed in already (the usual start): begin loading now, so it is done by the time it is needed.
if (typeof window !== "undefined" && currentAccountId()) {
  warmUpLocalDb();
  void whenReady();
}

const byCreated = (a: OfflineAction, b: OfflineAction) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

// What to keep when the old localStorage copy meets what IndexedDB already holds (it only does if a
// previous start was interrupted part-way). Union by id, so nothing is lost and nothing doubles.
// With nothing in IndexedDB the old text is kept exactly as it was.
function mergeQueueText(legacyText: string, currentText: string | null): string {
  const current = parse<OfflineAction[]>(currentText, []);
  if (!current.length) return legacyText;
  const have = new Set(current.map((a) => a.id));
  const extra = parse<OfflineAction[]>(legacyText, []).filter((a) => a && a.id && !have.has(a.id));
  return JSON.stringify([...current, ...extra].sort(byCreated));
}
function mergeFailedText(legacyText: string, currentText: string | null): string {
  const current = parse<FailedAction[]>(currentText, []);
  if (!current.length) return legacyText;
  const have = new Set(current.map((f) => f.action?.id));
  const extra = parse<FailedAction[]>(legacyText, []).filter((f) => f && f.action && !have.has(f.action.id));
  const all = [...current, ...extra].sort((x, y) => (x.failedAt < y.failedAt ? -1 : x.failedAt > y.failedAt ? 1 : 0));
  return JSON.stringify(all.slice(-MAX_FAILED));
}
function mergeRemapText(legacyText: string, currentText: string | null): string {
  if (!currentText) return legacyText;
  return JSON.stringify({ ...parse<Record<string, string>>(legacyText, {}), ...parse<Record<string, string>>(currentText, {}) });
}

async function hydrate(): Promise<void> {
  try {
    // Copy the old localStorage data across, but do NOT delete it yet: the three values belong
    // together, so all of them are copied and checked first. If any copy fails, nothing has been
    // deleted, and this page simply carries on with localStorage, exactly as the app always did.
    const keys: KvKey[] = ["queue", "failed", "idRemap"];
    const results = await Promise.all([
      importLegacy("queue", mergeQueueText, { keepOld: true }),
      importLegacy("failed", mergeFailedText, { keepOld: true }),
      importLegacy("idRemap", mergeRemapText, { keepOld: true }),
    ]);
    if (results.includes("kept-old-copy")) {
      forceLocalStorage();
    } else {
      results.forEach((r, i) => { if (r === "copied") removeLegacy(keys[i]); });
    }
  } catch {
    forceLocalStorage(); // anything unexpected: stay on the old, known-good storage
  }
  try { await refresh(); } catch { /* start empty; the next change reloads */ }
  startListening();
}

/** Replaces the in-memory copy with what storage holds right now. */
async function refresh(): Promise<void> {
  const [q, f, r] = await Promise.all([kvGet("queue"), kvGet("failed"), kvGet("idRemap")]);
  queueMem = parse<OfflineAction[]>(q, []);
  failedMem = parse<FailedAction[]>(f, []);
  remapMem = parse<Record<string, string>>(r, {});
  notify();
  notifyFailed();
}

let channel: BroadcastChannel | null = null;
let listening = false;
let pending = 0; // changes applied in memory whose write has not finished yet
let needsReload = false;

function startListening() {
  if (listening) return;
  listening = true;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("sbt-offline-queue");
      channel.onmessage = () => otherTabChanged();
    }
  } catch { /* no cross-tab messages: the visibility check below still catches up */ }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") otherTabChanged(); });
  }
}

function otherTabChanged() {
  if (pending > 0) needsReload = true; // our own writes are still landing: reload when they are done
  else void refresh().catch(() => { /* keep what we have */ });
}

function announce() {
  try { channel?.postMessage(1); } catch { /* ignore */ }
}

interface MemValues {
  queue: OfflineAction[];
  failed: FailedAction[];
  idRemap: Record<string, string>;
}
type MemKey = keyof MemValues;

function setMem<K extends MemKey>(key: K, value: MemValues[K]) {
  if (key === "queue") { queueMem = value as OfflineAction[]; notify(); }
  else if (key === "failed") { failedMem = value as FailedAction[]; notifyFailed(); }
  else remapMem = value as Record<string, string>;
}
function getMem<K extends MemKey>(key: K): MemValues[K] {
  return (key === "queue" ? queueMem : key === "failed" ? failedMem : remapMem) as MemValues[K];
}

/**
 * The one way anything changes: `transform` is applied to the memory copy straight away, then
 * written to storage as a single read-modify-write inside one transaction (durable: waits for the
 * disk). It must be a pure function of its input, because it runs on both copies. Resolves once
 * the write has COMMITTED; rejects if it could not be written (the memory copy is then put back to
 * what storage holds).
 */
async function commit<K extends MemKey>(key: K, transform: (cur: MemValues[K]) => MemValues[K], fallback: MemValues[K]): Promise<MemValues[K]> {
  setMem(key, transform(getMem(key)));
  pending++;
  let ok = false;
  let committed: MemValues[K] = fallback;
  try {
    const text = await kvUpdate(key, (cur) => JSON.stringify(transform(parse<MemValues[K]>(cur, fallback))), { durable: true });
    committed = parse<MemValues[K]>(text, fallback);
    ok = true;
    return committed;
  } finally {
    pending--;
    if (!ok) needsReload = true;
    // Only when nothing else is in flight is storage's answer the whole truth.
    if (pending === 0) {
      if (ok && !needsReload) setMem(key, committed);
      if (needsReload) {
        needsReload = false;
        void refresh().catch(() => { /* keep what we have */ });
      }
    }
    if (ok) announce();
  }
}

// ---- Adding, removing and editing queued actions ----

/**
 * Resolves with the queued action once it is SAFELY STORED, or null if it could NOT be saved
 * (device storage full or unavailable). Callers must check: null means the work is not stored.
 */
export async function enqueueOfflineAction<K extends OfflineActionType>(
  type: K,
  payload: OfflinePayloads[K],
  placeholder?: PlaceholderFor<K>
): Promise<OfflineAction | null> {
  const action = {
    id: typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    type,
    payload,
    createdAt: new Date().toISOString(),
    accountId: currentAccountId(),
    placeholder,
  } as OfflineAction;
  const add = (cur: OfflineAction[]) => (cur.some((a) => a.id === action.id) ? cur : [...cur, action]);
  await whenReady();
  try {
    await commit("queue", add, []);
  } catch {
    // The offline data snapshot is rebuildable and shares the device's storage quota — sacrifice
    // it before sacrificing the user's unsynced work.
    try {
      await kvDelete("dataCache");
      await commit("queue", add, []);
    } catch {
      return null;
    }
  }
  return action;
}

/** Fire-and-forget writes for edits the screen doesn't wait on. A failed write puts memory back. */
function background(p: Promise<unknown>) {
  p.catch((err) => console.warn("offlineQueue: could not save a change:", errorMessage(err) || err));
}

async function removeFromQueue(id: string): Promise<void> {
  await commit("queue", (cur) => cur.filter((a) => a.id !== id), []);
}

function setAttempts(id: string, attempts: number): Promise<unknown> {
  return commit("queue", (cur) => cur.map((a) => (a.id === id ? { ...a, attempts } : a)), []);
}

// ---- Failed list: actions the server genuinely rejected ----
// Kept (not silently dropped) so the user can see what didn't go through and
// retry or discard it from the Estimates screen's "waiting to sync" panel.

export function getFailedActions(): FailedAction[] {
  void whenReady();
  const me = currentAccountId();
  if (!me) return [];
  return failedMem.filter((f) => !f.action.accountId || f.action.accountId === me);
}

export function subscribeOfflineFailed(listener: (list: FailedAction[]) => void) {
  failedListeners.add(listener);
  listener(getFailedActions());
  return () => { failedListeners.delete(listener); };
}

/** Adds (or refreshes) the entry for a rejected action. Safe to repeat: one entry per action. */
function addFailed(action: OfflineAction, err: unknown): Promise<unknown> {
  const entry: FailedAction = { action, message: errorMessage(err) || "The server rejected this change.", status: errorStatus(err), failedAt: new Date().toISOString() };
  return commit("failed", (cur) => [...cur.filter((f) => f.action.id !== action.id), entry].slice(-MAX_FAILED), []);
}

export function discardFailedAction(id: string) {
  background(commit("failed", (cur) => cur.filter((f) => f.action.id !== id), []));
}

/** Puts a failed action back at the end of the queue. `overwrite` (edits only) drops the "changed elsewhere" check. */
export async function retryFailedAction(id: string, opts?: { overwrite?: boolean }): Promise<boolean> {
  await whenReady();
  const entry = failedMem.find((f) => f.action.id === id);
  if (!entry) return false;
  let action: OfflineAction = { ...entry.action, attempts: 0 };
  if (opts?.overwrite && action.type === "estimateEdit") {
    const { expectedUpdatedAt, ...rest } = action.payload?.payload || {};
    action = { ...action, payload: { ...action.payload, payload: rest } };
  }
  try {
    // Back in the queue first, then off the failed list: a crash in between leaves it in both
    // (it retries, and the failed list still shows it) rather than in neither.
    await commit("queue", (cur) => (cur.some((a) => a.id === action.id) ? cur : [...cur, action]), []);
    await commit("failed", (cur) => cur.filter((f) => f.action.id !== id), []);
  } catch {
    return false;
  }
  return true;
}

// ---- Queue editing helpers ----
/**
 * The first queued action `pred` accepts. Name the kind first and its payload comes back typed for
 * that kind: `findQueuedAction("estimate", (a) => a.payload.placeholderId === id)`.
 */
export function findQueuedAction<K extends OfflineActionType>(type: K, pred: (a: QueuedAction<K>) => boolean): QueuedAction<K> | undefined;
export function findQueuedAction(pred: (a: OfflineAction) => boolean): OfflineAction | undefined;
export function findQueuedAction(
  first: OfflineActionType | ((a: OfflineAction) => boolean),
  pred?: (a: never) => boolean
): OfflineAction | undefined {
  if (typeof first === "function") return readQueue().find(first);
  return readQueue().find((a) => a.type === first && !!pred && pred(a as never));
}

/**
 * Changes the payload (and/or stand-in record) of a queued action; it keeps its place in the queue.
 * Name the kind to get the patch checked: `updateQueuedAction<"estimate">(id, { payload })`.
 */
export function updateQueuedAction<K extends OfflineActionType = OfflineActionType>(
  id: string,
  patch: { payload?: OfflinePayloads[K]; placeholder?: PlaceholderFor<K> }
) {
  background(commit("queue", (cur) => cur.map((a) => (a.id === id ? ({ ...a, ...patch } as OfflineAction) : a)), []));
}

// What each action needs to exist first (refs) and what temp id it creates (provides).
function refsOf(a: OfflineAction): (string | undefined)[] {
  switch (a.type) {
    case "payment": return [a.payload?.invoiceId, a.payload?.customerId];
    case "estimate": return [a.payload?.payload?.customerId];
    case "estimateEdit": return [a.payload?.id, a.payload?.payload?.customerId];
    case "estimateReturn": return [a.payload?.docId];
    default: return [];
  }
}
function providesOf(a: OfflineAction): (string | undefined)[] {
  if (a.type === "estimate") return [a.payload?.placeholderId];
  if (a.type === "customer") return [a.payload?.tempId];
  return [];
}

/** The id plus everything in `queue` that depends on what that action would have created. */
function cascadeIds(queue: OfflineAction[], id: string): Set<string> {
  const ids = new Set<string>();
  const target = queue.find((a) => a.id === id);
  if (!target) return ids;
  ids.add(id);
  const provided = new Set<string>(providesOf(target).filter(Boolean) as string[]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const a of queue) {
      if (ids.has(a.id)) continue;
      if (refsOf(a).some((r) => r && provided.has(r))) {
        ids.add(a.id);
        providesOf(a).forEach((p) => p && provided.add(p));
        changed = true;
      }
    }
  }
  return ids;
}

/**
 * Removes a queued action AND everything queued that depends on what it would
 * have created (e.g. cancelling an unsynced estimate also cancels its queued
 * payments/returns). Returns the removed ids. Callers should refetch/rebuild
 * the on-screen lists afterwards.
 */
export function cancelQueuedAction(id: string): string[] {
  const ids = cascadeIds(readQueue(), id);
  if (!ids.size) return [];
  // Worked out again on what storage holds (another tab may have changed it); only this account's actions count.
  const remove = (cur: OfflineAction[]) => {
    const me = currentAccountId();
    const mine = cur.filter((a) => !a.accountId || a.accountId === me);
    const gone = cascadeIds(mine, id);
    return cur.filter((a) => !gone.has(a.id));
  };
  background(commit("queue", remove, []));
  return [...ids];
}

// Server answers that mean "not right now", not "this action is invalid":
// no connection, login expired, timeout, rate limit, and the 502/503/504 a
// sleeping Render instance returns while it boots. These keep the action
// queued; anything else 4xx is a real rejection.
const RETRY_LATER = new Set([0, 401, 408, 425, 429, 502, 503, 504]);
const MAX_SERVER_ERROR_ATTEMPTS = 5;

// ---- ID remap: temp "offline-..." ids -> real server ids ----
// Populated as each offline-created record actually syncs (see offlineSync.ts).
// Persisted (not just in-memory) so it survives a page reload mid-sync, and
// so a record created in an earlier session that hasn't synced yet still
// resolves correctly once it finally does.

/**
 * Call once a queued action's real record comes back from the server. Best effort, like it always
 * was: the new id is usable at once from memory even if it can't be written to storage (the record
 * already exists on the server, so this must never turn a success into a failure).
 */
export async function setOfflineIdRemap(tempId: string, realId: string): Promise<void> {
  try {
    await whenReady();
    await commit("idRemap", (cur) => ({ ...cur, [tempId]: realId }), {});
  } catch (err) {
    console.warn("offlineQueue: could not save an id mapping:", errorMessage(err) || err);
  }
}

/**
 * Resolves a possibly-temporary id to its real one. Returns the input
 * unchanged if it isn't an "offline-..." id, or if it is but hasn't been
 * remapped yet (caller decides how to handle that — see offlineSync.ts,
 * which treats an still-unresolved id as "this action's dependency hasn't
 * synced yet" and fails the action rather than sending a bogus id to the API).
 */
export function resolveOfflineId(id: string | undefined | null): string | undefined {
  if (!id || !id.startsWith("offline-")) return id ?? undefined;
  void whenReady();
  return remapMem[id] || id;
}

/** True if this id is still an unresolved offline placeholder. */
export function isUnresolvedOfflineId(id: string | undefined | null): boolean {
  if (!id || !id.startsWith("offline-")) return false;
  void whenReady();
  return !remapMem[id];
}

type Handler<K extends OfflineActionType> = (payload: OfflinePayloads[K]) => Promise<void>;
const handlers: { [K in OfflineActionType]?: Handler<K> } = {};

/** Called once at store setup — tells the queue how to actually replay each action type. */
export function registerOfflineHandler<K extends OfflineActionType>(type: K, handler: Handler<K>) {
  (handlers as Record<OfflineActionType, Handler<OfflineActionType> | undefined>)[type] = handler as Handler<OfflineActionType>;
}

let flushing = false;

/**
 * Runs `work` only if no other tab is already replaying the queue. When two tabs of the app are
 * open (the browser and the installed app), a reconnect wakes both; without this they would each
 * send the same queued payment. Where the browser has no Web Locks, it just runs.
 */
async function whileNoOtherTabFlushing(work: () => Promise<void>): Promise<void> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks || typeof locks.request !== "function") return work();
  let started = false;
  try {
    await locks.request("sbt-offline-flush", { ifAvailable: true }, async (lock: unknown) => {
      if (!lock) return; // another tab holds it: it is replaying the queue right now
      started = true;
      await work();
    });
  } catch (err) {
    if (started) throw err; // the replay itself failed: don't run it a second time
    return work(); // the lock could not be requested at all: run without it
  }
}

/**
 * Replays every queued action in the order it was created. Stops at the
 * first action that fails for a temporary reason (offline, expired login,
 * rate limit, server waking up — see RETRY_LATER) so the rest stay queued in
 * order for the next attempt. An action the server genuinely rejects (e.g.
 * 400 invalid) is dropped rather than retried forever, and reported via
 * onProgress so the caller can tell the user it didn't make it.
 *
 * This function only knows how to replay actions (via registerOfflineHandler)
 * — it doesn't know about the rest of the app's data. See lib/offlineSync.ts
 * for what actually calls this (on reconnect + app load) and refreshes the
 * app's data afterward.
 */
export async function flushOfflineQueue(onProgress?: (result: { action: OfflineAction; ok: boolean; error?: unknown }) => void) {
  if (flushing) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  if (!currentAccountId()) return; // signed out (or login expired) — nothing can sync until they sign back in
  flushing = true;
  try {
    await whenReady();
    await whileNoOtherTabFlushing(async () => {
      // Another tab may have replayed some of it since this tab last looked.
      try { if (pending === 0) await refresh(); } catch { /* use what we have */ }
      for (const action of readQueue()) {
        if (!readQueue().some((a) => a.id === action.id)) continue; // removed meanwhile (cancelled, or sent by another tab)
        const handler = handlers[action.type] as Handler<OfflineActionType> | undefined;
        if (!handler) continue; // handler not registered yet (e.g. store still initializing) — try again next flush
        try {
          await handler(action.payload);
        } catch (err) {
          const status = errorStatus(err);
          if (status !== undefined && RETRY_LATER.has(status)) {
            break; // not a rejection — keep this and everything after it queued, in order
          }
          if (typeof status === "number" && status >= 500) {
            // Some other server error: could be a passing glitch or a permanent
            // bug. Retry a few flushes, then give up so it can't block the queue forever.
            const attempts = (action.attempts || 0) + 1;
            if (attempts < MAX_SERVER_ERROR_ATTEMPTS) {
              await setAttempts(action.id, attempts).catch(() => undefined);
              break;
            }
          }
          // Recorded as failed BEFORE it leaves the queue: a crash in between leaves it in both
          // (it is tried once more, and the failed list de-duplicates), never in neither.
          try {
            await addFailed(action, err);
            await removeFromQueue(action.id);
          } catch {
            break; // could not save the outcome: leave it queued and stop
          }
          onProgress?.({ action, ok: false, error: err });
          continue;
        }
        // The server accepted it. Taking it off the queue is outside the try above on purpose: if
        // that write fails it must not be mistaken for the server rejecting the action.
        try {
          await removeFromQueue(action.id);
        } catch (err) {
          console.warn("offlineQueue: sent, but could not remove it from the queue:", errorMessage(err) || err);
          break; // stop here rather than carry on with a queue that may still list what was just sent
        }
        onProgress?.({ action, ok: true });
      }
    });
  } finally {
    flushing = false;
  }
}
