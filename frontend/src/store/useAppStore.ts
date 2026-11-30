import { create } from "zustand";
import { api, errorMessage, errorStatus } from "../lib/api";
import type {
  AppNotification, BillDocument, BulkAdjustmentResult, Challan, Contractor, Customer, CustomerInput, DeadStockRow,
  DocType, DocumentBody, DocumentInput, Estimate, Expense, ExpenseInput, Godown, GodownInput, Id, Item, ItemInput, LabourSession,
  ModalPayload, OrderBatchInput, OrderPaymentInput, Payment, PaymentInput, PaymentResult, PaymentSplitInput, Purchase,
  PurchaseBatchInput, PurchaseInput, PurchasePaymentInput, ReorderSuggestion, ReturnLineInput, ScoreRule,
  ScoreRuleInput, Settings, ShareInvoice, StockLineInput, TransferInput, UserRole, Vendor, VendorPaymentInput,
} from "../types";
import { isSentForApproval } from "../types";
import { ITEM_CATEGORIES } from "../lib/constants";
import { fmtMoney, fmtNum, today } from "../lib/format";
import { enqueueOfflineAction, findQueuedAction, updateQueuedAction, cancelQueuedAction, whenOfflineQueueReady, type OfflineActionType, type OfflinePayloads, type PlaceholderFor } from "../lib/offlineQueue";
import { customerPayload } from "../lib/customerPayload";
import { saveDataCache, loadDataCache } from "../lib/dataCache";
import { currentAccountId } from "../lib/account";
import { waitForServer } from "../lib/serverWake";
import { withOfflinePending, pickEditableFields } from "../lib/offlineRehydrate";
import { waLink } from "../lib/contactLinks";
import { portalAccessMessage } from "../lib/portalAccess";
import { compressImage } from "../lib/imageCompress";

/**
 * Central app store. This replaces the ~15 useState calls and every
 * save/remove handler that used to live inline in InvoiceApp.tsx.
 *
 * Views can now either keep receiving these as props (current InvoiceApp.tsx
 * still passes them down that way, so no view component had to change) or —
 * for new/rewritten views — call `useAppStore()` directly and skip the props
 * entirely. Both styles work against the same store.
 *
 * Typed with the shared types in ../types (Customer, Item, Estimate, Payment ...). Server answers are
 * typed in lib/api.ts, so a field that is misspelled here, or an answer that is not what the code
 * expects, is a compile error rather than a surprise on a customer's phone.
 */

// Pending optimistic-delete timers/undo closures. Not part of reactive state —
// nothing needs to re-render when a timer is scheduled or cleared.
const pendingDeletes: Record<string, () => void> = {};

// fetchAll() bookkeeping (see the comments inside it).
// shownForAccount: whose data is on screen right now. Lets a refresh keep the screen as it is, but
// never lets one login see another login's data while its own loads.
let shownForAccount: string | undefined;
let wakingTimer: ReturnType<typeof setTimeout> | undefined;
let retryingLoad = false;

type Toast = { message: string; undo?: () => void; actionLabel?: string } | null;
type ConfirmDelete = { label: string; description?: string; title?: string; confirmLabel?: string; onConfirm: () => void } | null;

// "Already exists" for a customer; when the match is in the archive, say how to get them back.
const duplicateMessage = (c: Customer) => c.archived
  ? `${c.name} is already in your archive with this phone number. Restore them from Customers (Archived) instead of adding them again.`
  : "A customer with this name and phone number already exists";

interface AppState {
  // ---- data loaded from the backend ----
  loading: boolean;
  loadError: string;
  // Set when fetchAll() couldn't reach the server and fell back to the last
  // locally cached snapshot instead (see lib/dataCache.ts) — the timestamp
  // of that snapshot, so the UI can tell the user the data on screen isn't
  // live. Empty string when showing real, freshly-fetched data.
  offlineDataAsOf: string;
  // True while the saved copy is on screen and the (free-plan) server is still waking up.
  // The offline banner turns this into a "Waking the server" note. Never persisted.
  serverWaking: boolean;
  settings: Settings;
  customers: Customer[];
  items: Item[];
  /** Orders are Purchase documents with source "order" (see types/index.ts). */
  orders: Purchase[];
  estimates: Estimate[];
  challans: Challan[];
  expenses: Expense[];
  payments: Payment[];
  labourSessions: LabourSession[];
  labourWorkers: string[];
  contractors: Contractor[];
  scoreRules: ScoreRule[];
  vendors: Vendor[];
  godowns: Godown[];
  purchases: Purchase[];
  reorderSuggestions: ReorderSuggestion[];
  deadStock: DeadStockRow[];
  notifications: AppNotification[];
  role: UserRole;

  // ---- ephemeral UI state ----
  toast: Toast;
  modal: { type: string; payload?: ModalPayload } | null;
  confirmDeleteFor: ConfirmDelete;
  shareInvoice: ShareInvoice | null;
  autoReminder: boolean;

  // Set once by InvoiceApp on mount so 401s anywhere in the store can sign the user out.
  onSignOut: (() => void) | null;
  setOnSignOut: (fn: () => void) => void;

  fetchAll: () => Promise<void>;
  showToast: (msg: string, opts?: { undo?: () => void; duration?: number; actionLabel?: string }) => void;
  clearToast: () => void;
  openModal: (type: string, payload?: ModalPayload) => void;
  closeModal: () => void;
  // title / confirmLabel let the same popup confirm something that is not a delete (e.g. archiving a customer).
  confirmThenDelete: (label: string, description: string | undefined, doDelete: () => void, opts?: { title?: string; confirmLabel?: string }) => void;
  cancelConfirmDelete: () => void;
  setAutoReminder: (v: boolean) => void;
  setShareInvoice: (inv: ShareInvoice | null) => void;
  refreshReorderSuggestions: () => Promise<void>;
  fetchNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearNotification: (id: string) => void;
  clearAllNotifications: () => void;

  saveCustomer: (v: CustomerInput) => Promise<Customer | undefined>;
  quickAddCustomer: (v: CustomerInput) => Promise<Customer | null>;
  quickAddItem: (v: ItemInput) => Promise<Item | null>;
  // Customers are archived, never deleted: removeCustomer archives, restoreCustomer brings them back.
  removeCustomer: (id: string) => void;
  restoreCustomer: (id: string) => Promise<void>;
  shareCustomerPortalAccess: (customerId: string) => Promise<void>;
  saveItem: (v: ItemInput) => Promise<void>;
  removeItem: (id: string) => void;
  saveExpense: (v: ExpenseInput) => Promise<Expense | undefined>;
  removeExpense: (id: string) => void;
  saveVendor: (v: Partial<Vendor>) => Promise<void>;
  removeVendor: (id: string) => void;
  saveGodown: (v: GodownInput) => Promise<void>;
  removeGodown: (id: string) => void;
  setDefaultGodown: (id: string) => Promise<void>;
  transferStock: (v: TransferInput) => Promise<void>;
  savePurchase: (v: PurchaseInput) => Promise<Purchase | undefined>;
  savePurchaseBatch: (v: PurchaseBatchInput) => Promise<Purchase[] | undefined>;
  removePurchase: (id: string) => void;
  saveVendorPayment: (v: VendorPaymentInput) => Promise<void>;
  savePurchasePayment: (v: PurchasePaymentInput) => Promise<void>;
  saveDocument: (type: DocType, v: DocumentInput) => Promise<BillDocument | undefined>;
  removeDoc: (type: DocType, id: string) => void;
  restoreDoc: (id: string) => Promise<void>;
  updateDocStatus: (type: DocType, id: string, s: string) => Promise<void>;
  savePayment: (v: PaymentInput) => Promise<Payment | undefined>;
  savePaymentSplit: (v: PaymentSplitInput) => Promise<void>;
  saveReturn: (docId: string, lines: ReturnLineInput[]) => Promise<void>;
  saveDelivery: (docId: string, lines: { itemId: string; qty: number }[]) => Promise<void>;
  removePayment: (id: string) => void;
  saveOrder: (v: OrderBatchInput) => Promise<void>;
  removeOrder: (id: string) => void;
  /** `itemName` is added by the Orders screen, which looks the item up; it is not stored on the order. */
  payOrder: (order: Purchase & { itemName?: string }) => void;
  saveOrderPayment: (v: OrderPaymentInput) => Promise<void>;
  attachOrderInvoice: (id: string, file: File) => Promise<void>;
  removeOrderInvoice: (id: string) => Promise<void>;
  saveLabourSession: (v: Partial<LabourSession>) => Promise<void>;
  removeLabourSession: (id: string) => void;
  saveContractorPhone: (name: string, phone: string) => Promise<void>;
  saveScoreRule: (v: ScoreRuleInput) => Promise<void>;
  removeScoreRule: (id: string) => void;
  saveSettings: (s: Partial<Settings>) => Promise<void>;
  applyStockAdjustments: (lines: StockLineInput[], reason?: string, godownId?: string) => Promise<BulkAdjustmentResult | null>;
  saveChallan: (v: DocumentInput) => Promise<void>;
  recordPaymentFor: (invoice: BillDocument) => void;
}

/** Estimates and challans are the same record kept in two lists; this applies a change to whichever list `key` names. */
function withDocList(state: AppState, key: "estimates" | "challans", next: (list: BillDocument[]) => BillDocument[]): Partial<AppState> {
  return key === "estimates" ? { estimates: next(state.estimates) } : { challans: next(state.challans) };
}

const docListKey = (type: DocType): "estimates" | "challans" => (type === "estimate" ? "estimates" : "challans");

export const useAppStore = create<AppState>()((set, get) => ({
  loading: true,
  loadError: "",
  offlineDataAsOf: "",
  serverWaking: false,
  settings: {
    orgName: "SHREE BALAJI TRADERS",
    ownerName: "SBT",
    email: "SARANGPUR SANDAWTA ROAD PADLYA MATAJI",
    currency: "₹",
    businessWhatsApp: "",
    upiId: "",
    itemCategories: ITEM_CATEGORIES,
  },
  customers: [],
  items: [],
  orders: [],
  estimates: [],
  challans: [],
  expenses: [],
  payments: [],
  labourSessions: [],
  labourWorkers: [],
  contractors: [],
  scoreRules: [],
  vendors: [],
  godowns: [],
  purchases: [],
  reorderSuggestions: [],
  deadStock: [],
  notifications: [],
  role: "owner",

  toast: null,
  modal: null,
  confirmDeleteFor: null,
  shareInvoice: null,
  autoReminder: false,

  onSignOut: null,
  setOnSignOut: (fn) => set({ onSignOut: fn }),

  fetchAll: async () => {
    const account = currentAccountId();
    // Nothing on screen belongs to this login yet. If this device saved a copy of the data last time,
    // show it at once instead of a spinner: the free server can need up to a minute to wake after a
    // quiet spell, and nobody should stare at "Loading" meanwhile. It is replaced the moment the
    // server answers. (loadDataCache never returns another account's copy; the derived lists are
    // cleared so nothing from a previous login lingers either.)
    if (!account || shownForAccount !== account) {
      // The queue is read right after the copy is shown (unsynced work stays visible), so it loads alongside it.
      const [cached] = await Promise.all([loadDataCache(), whenOfflineQueueReady()]);
      // Reading the saved copy takes a moment. If another load finished meanwhile and put fresh data on
      // screen, applying this older copy now would overwrite it, so look again before using it.
      if (cached && (!account || shownForAccount !== account)) {
        set({ ...cached.data, reorderSuggestions: [], notifications: [], deadStock: [], loading: false, loadError: "", offlineDataAsOf: cached.savedAt });
        const pending = withOfflinePending(get());
        if (Object.keys(pending).length) set(pending);
        shownForAccount = account;
      }
    }
    const showingData = !!account && shownForAccount === account;
    // With data already on screen a refresh leaves the screen alone; only a start with nothing
    // to show gets the full-screen loader.
    set({ loading: !showingData, loadError: "" });
    clearTimeout(wakingTimer);
    // Still showing the saved copy after a moment: the server is most likely waking up. Say so
    // rather than looking frozen (the banner reads serverWaking).
    if (showingData && get().offlineDataAsOf) wakingTimer = setTimeout(() => set({ serverWaking: true }), 2500);
    try {
      const [c, it, o, est, ch, ex, pay, st, ls, lw, ct, sr, vd, pu, rs, nt, me, gd, ds] = await Promise.all([
        api.customers.list(),
        api.items.list(),
        api.orders.list(),
        api.documents("estimate").list(),
        api.documents("challan").list(),
        api.expenses.list(),
        api.payments.list(),
        api.settings.get(),
        api.labourSessions.list(),
        api.labourSessions.workers(),
        api.contractors.list(),
        api.scoreRules.list().catch(() => []),
        api.vendors.list(),
        api.purchases.list(),
        api.reports.reorderSuggestions().catch(() => []),
        api.notifications.list().catch(() => []),
        api.auth.me().catch(() => ({ role: "owner" })),
        api.godowns.list().catch(() => []),
        api.reports.deadStock().catch(() => []),
      ]);
      clearTimeout(wakingTimer);
      await whenOfflineQueueReady(); // normally long done by now; the queue is layered onto the fresh data below
      set((state) => ({
        customers: c,
        items: it,
        orders: o,
        estimates: est,
        challans: ch,
        expenses: ex,
        payments: pay,
        labourSessions: ls,
        labourWorkers: lw,
        contractors: ct,
        scoreRules: sr || [],
        vendors: vd,
        purchases: pu,
        reorderSuggestions: rs || [],
        notifications: nt || [],
        role: me?.role === "staff" ? "staff" : "owner",
        settings: { ...state.settings, ...st },
        godowns: gd || [],
        deadStock: ds || [],
        loading: false,
        offlineDataAsOf: "",
        serverWaking: false,
      }));
      shownForAccount = account;
      // Snapshot this fresh state for the next time the app opens with no
      // connectivity — see the offline fallback below and lib/dataCache.ts.
      void saveDataCache(get()); // in the background; it never throws
      // Anything still queued (not yet synced) must stay visible.
      const pending = withOfflinePending(get());
      if (Object.keys(pending).length) set(pending);
    } catch (err) {
      clearTimeout(wakingTimer);
      if (errorStatus(err) === 401) { set({ serverWaking: false }); get().onSignOut?.(); return; }

      // The server could not be reached (status 0: no signal, or the connection dropped while it
      // was waking) or its front door answered 502/503/504 while it starts up.
      const serverDown = errorStatus(err) === 0 || errorStatus(err) === 502 || errorStatus(err) === 503 || errorStatus(err) === 504;
      if (serverDown) {
        if (!(!!account && shownForAccount === account)) {
          const [cached] = await Promise.all([loadDataCache(), whenOfflineQueueReady()]);
          if (cached && !(!!account && shownForAccount === account)) {
            set({ ...cached.data, reorderSuggestions: [], notifications: [], deadStock: [], loading: false, loadError: "", offlineDataAsOf: cached.savedAt });
            const pending = withOfflinePending(get());
            if (Object.keys(pending).length) set(pending);
            shownForAccount = account;
          }
        }
        if (!!account && shownForAccount === account) {
          // Keep what is on screen and say it is not live. Truly offline: the banner says so and the
          // app refreshes by itself when the connection returns (lib/offlineSync.ts). Server asleep:
          // keep checking quietly and reload as soon as it answers.
          const asOf = get().offlineDataAsOf || (await loadDataCache())?.savedAt || new Date().toISOString();
          const offline = errorStatus(err) === 0 && typeof navigator !== "undefined" && !navigator.onLine;
          set({ loading: false, loadError: "", offlineDataAsOf: asOf, serverWaking: !offline });
          if (!offline && !retryingLoad) {
            retryingLoad = true;
            void (async () => {
              try {
                if (await waitForServer()) await get().fetchAll();
              } finally {
                retryingLoad = false;
                set({ serverWaking: false });
              }
            })();
          }
          return;
        }
      }
      set({ loadError: errorMessage(err) || "Failed to load your data", loading: false, serverWaking: false });
    }
  },

  showToast: (message, opts) => {
    set({ toast: { message, undo: opts?.undo, actionLabel: opts?.actionLabel } });
    setTimeout(() => {
      set((state) => (state.toast && state.toast.message === message ? { toast: null } : {}));
    }, opts?.duration ?? 3000);
  },
  clearToast: () => set({ toast: null }),

  openModal: (type, payload) => set({ modal: { type, payload } }),
  closeModal: () => set({ modal: null }),

  confirmThenDelete: (label, description, doDelete, opts) => {
    set({
      confirmDeleteFor: {
        label,
        description,
        title: opts?.title,
        confirmLabel: opts?.confirmLabel,
        onConfirm: () => { doDelete(); set({ confirmDeleteFor: null }); },
      },
    });
  },
  cancelConfirmDelete: () => set({ confirmDeleteFor: null }),

  setAutoReminder: (v) => set({ autoReminder: v }),
  setShareInvoice: (inv) => set({ shareInvoice: inv }),

  refreshReorderSuggestions: async () => {
    try {
      const rs = await api.reports.reorderSuggestions();
      set({ reorderSuggestions: rs });
    } catch { /* non-critical */ }
  },

  fetchNotifications: async () => {
    try {
      const nt = await api.notifications.list();
      set({ notifications: nt || [] });
    } catch { /* non-critical — bell just shows stale data until the next successful poll */ }
  },
  markNotificationRead: (id) => {
    // optimistic: flip locally first, since this is purely a read/unread flag
    // with nothing else depending on the server round-trip completing first
    set((state) => ({ notifications: state.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
    api.notifications.markRead(id).catch(() => { /* worst case it re-shows as unread on next fetchAll */ });
  },
  markAllNotificationsRead: () => {
    set((state) => ({ notifications: state.notifications.map((n) => ({ ...n, read: true })) }));
    api.notifications.markAllRead().catch(() => { /* same as above */ });
  },
  clearNotification: (id) => {
    // optimistic removal — worst case a stale one reappears on the next fetch
    set((state) => ({ notifications: state.notifications.filter((n) => n.id !== id) }));
    api.notifications.remove(id).catch(() => { /* non-critical */ });
  },
  clearAllNotifications: () => {
    set({ notifications: [] });
    api.notifications.clearAll().catch(() => { /* non-critical */ });
  },

  // ---- internal helpers (not part of the public interface, but attached via closures below) ----

  saveCustomer: async (v) => {
    const { customers, showToast, closeModal } = get();
    const normName = (s?: string) => (s || "").trim().toLowerCase();
    const normPhone = (s?: string) => (s || "").replace(/\D/g, "");
    const duplicateOf = customers.find((c) => c.id !== v.id && normName(c.name) === normName(v.name) && normPhone(c.phone) === normPhone(v.phone));
    if (duplicateOf) { showToast(duplicateMessage(duplicateOf), { duration: duplicateOf.archived ? 7000 : undefined }); return; }
    try {
      const payload = customerPayload(v);
      if (v.id) {
        const id = v.id;
        const doc = await api.customers.update(id, payload);
        set((state) => ({ customers: state.customers.map((x) => (x.id === id ? doc : x)) }));
        showToast("Customer updated");
        closeModal();
        return doc;
      } else {
        const doc = await api.customers.create(payload);
        set((state) => ({ customers: [doc, ...state.customers] }));
        showToast("Customer added");
        closeModal();
        return doc;
      }
    } catch (err) {
      // Editing an existing customer offline isn't supported (same reasoning
      // as estimates/documents — no way to safely apply a concurrent edit
      // without the server's current copy), so this only queues a brand-new
      // customer, same as quickAddOfflineCustomer below.
      if (errorStatus(err) === 0 && !v.id) {
        const placeholder = await queueOfflineCustomer(set, v);
        if (!placeholder) return;
        showToast("You're offline — customer saved and will sync automatically once you're back online.");
        closeModal();
        return placeholder;
      }
      onApiError(get, err, "Failed to save customer");
    }
  },

  // Same duplicate-check + create as saveCustomer, but built for the quick-add
  // popup inside the estimate/challan form: it must NOT call closeModal() (that
  // would close the document form the person is in the middle of filling out),
  // and it hands the new customer straight back so the caller can select it.
  quickAddCustomer: async (v) => {
    const { customers, showToast } = get();
    const normName = (s?: string) => (s || "").trim().toLowerCase();
    const normPhone = (s?: string) => (s || "").replace(/\D/g, "");
    const duplicateOf = customers.find((c) => normName(c.name) === normName(v.name) && normPhone(c.phone) === normPhone(v.phone));
    if (duplicateOf) { showToast(duplicateMessage(duplicateOf), { duration: duplicateOf.archived ? 7000 : undefined }); return null; }
    try {
      const doc = await api.customers.create(customerPayload(v));
      set((state) => ({ customers: [doc, ...state.customers] }));
      showToast("Customer added");
      return doc;
    } catch (err) {
      if (errorStatus(err) === 0) {
        // This is the important case for a sales person offline: without
        // this, hitting "+ New customer" mid-estimate for someone not
        // already in the list would dead-end the whole sale. The returned
        // placeholder's id is usable immediately as the estimate's
        // customerId — see saveDocument's offline branch, which queues that
        // reference and resolves it to the real id once this customer syncs.
        const placeholder = await queueOfflineCustomer(set, v);
        if (!placeholder) return null;
        showToast("You're offline — customer saved and will sync automatically once you're back online.");
        return placeholder;
      }
      onApiError(get, err, "Failed to add customer");
      return null;
    }
  },

  // Same duplicate-check + create as saveItem, but built for the quick-add popup
  // inside the estimate form: it must NOT call closeModal() (that would close the
  // estimate form the person is in the middle of filling out), and it hands the
  // new item straight back so the caller can drop it onto a line.
  quickAddItem: async (v) => {
    const { items, showToast, refreshReorderSuggestions } = get();
    const normName = (s?: string) => (s || "").trim().toLowerCase();
    const isDuplicate = items.some((it) => !it.deleted && normName(it.name) === normName(v.name));
    if (isDuplicate) { showToast("An item with this name already exists"); return null; }
    try {
      const doc = await api.items.create(v);
      set((state) => ({ items: [doc, ...state.items] }));
      showToast("Item added");
      refreshReorderSuggestions();
      return doc;
    } catch (err) { onApiError(get, err, "Failed to add item"); return null; }
  },

  // Archives (never deletes) a customer: they disappear from the customer list, pickers and the
  // capture bar, while every bill, payment and ledger entry keeps pointing at them. Anything they
  // still owe stays in Customer credit until they pay. The server does the archiving (owner only).
  removeCustomer: (id) => {
    const { customers, estimates } = get();
    const c = customers.find((x) => x.id === id);
    const name = c?.name || "this customer";
    const owed = (estimates || [])
      .filter((e) => !e.deleted && String(e.customerId) === String(id))
      .reduce((sum: number, e) => sum + Math.max(0, Number(e.total || 0) - Number(e.amountPaid || 0)), 0);
    const description =
      `${name} will be hidden from your customer list and when you pick a customer. Their bills, payments and history stay in your records, and you can bring them back from Customers, Archived.` +
      (owed > 0.005 ? ` They still owe ${fmtMoney(owed, "₹")}, which stays in Customer credit until they pay.` : "");
    get().confirmThenDelete(name, description, async () => {
      try {
        const res = await api.customers.remove(id);
        const archived = res?.customer || { ...c, archived: true };
        set((state) => ({ customers: state.customers.map((x) => (x.id === id ? { ...x, ...archived, id } : x)) }));
        get().showToast(`${name} archived`, { undo: () => { get().restoreCustomer(id); }, duration: 7000 });
      } catch (err) { onApiError(get, err, "Failed to archive customer"); }
    }, { title: `Archive ${name}?`, confirmLabel: "Archive" });
  },

  restoreCustomer: async (id) => {
    try {
      const res = await api.customers.restore(id);
      const restored = res?.customer || { archived: false };
      set((state) => ({ customers: state.customers.map((x) => (x.id === id ? { ...x, ...restored, id, archived: false } : x)) }));
      const name = get().customers.find((x) => x.id === id)?.name || "Customer";
      get().showToast(`${name} restored`);
    } catch (err) { onApiError(get, err, "Failed to restore customer"); }
  },

  // Owner-triggered (re)issue of a customer's Booking Portal PIN — used both the
  // first time a customer needs one outside of the automatic advance-booking flow,
  // and to reset/re-send it if they've forgotten it. Always returns a fresh PIN.
  shareCustomerPortalAccess: async (customerId) => {
    const { customers, showToast } = get();
    const customer = customers.find((c) => c.id === customerId);
    try {
      const { phone, pin } = await api.customers.regeneratePortalPin(customerId);
      const usePhone = phone || customer?.phone;
      const message = portalAccessMessage(customer?.name || "", pin);
      showToast(`New Customer Portal PIN for ${customer?.name || "this customer"}: ${pin}`, {
        duration: 15000,
        actionLabel: "Send on WhatsApp",
        undo: () => { if (usePhone) window.open(waLink(usePhone, message), "_blank"); },
      });
    } catch (err) { onApiError(get, err, "Failed to generate a portal PIN"); }
  },

  saveChallan: async (v) => {
    const { showToast, closeModal } = get();
    try {
      const { doc } = await api.documents("challan").create(v);
      set((state) => ({ challans: [doc, ...state.challans] }));
      showToast("Challan saved");
      closeModal();
    } catch (err) {
      // status 0 = request never reached the server (see lib/api.ts) — that's
      // "we're offline", not a real rejection, so queue it for field staff
      // instead of losing the delivery challan they just filled out.
      if (errorStatus(err) === 0) {
        if (!(await queueOrWarn("challan", v))) return;
        showToast("You're offline — challan saved and will sync automatically once you're back online.");
        closeModal();
        return;
      }
      onApiError(get, err, "Failed to save challan");
    }
  },

  saveItem: async (v) => {
    const { items, showToast, closeModal, refreshReorderSuggestions } = get();
    const normName = (s?: string) => (s || "").trim().toLowerCase();
    const isDuplicate = items.some((it) => it.id !== v.id && normName(it.name) === normName(v.name));
    if (isDuplicate) { showToast("An item with this name already exists"); return; }
    try {
      if (v.id) {
        const { id, ...rest } = v;
        const doc = await api.items.update(id, rest);
        set((state) => ({ items: state.items.map((x) => (x.id === id ? doc : x)) }));
        showToast("Item updated");
      } else {
        const doc = await api.items.create(v);
        set((state) => ({ items: [doc, ...state.items] }));
        showToast("Item added");
      }
      closeModal();
      refreshReorderSuggestions();
    } catch (err) { onApiError(get, err, "Failed to save item"); }
  },

  removeItem: (id) => {
    const { items } = get();
    const it = items.find((x) => x.id === id);
    get().confirmThenDelete(it?.name || "this item", "This removes the item and its stock history.", () => {
      scheduleDelete(set, get, "Item", "items", id, () => api.items.remove(id));
    });
  },

  saveExpense: async (v) => {
    const { showToast, closeModal } = get();
    try {
      const doc = await api.expenses.create({ category: v.category, vendor: v.vendor, amount: Number(v.amount), date: v.date || today() });
      set((state) => ({ expenses: [doc, ...state.expenses] }));
      showToast("Expense recorded");
      closeModal();
      return doc;
    } catch (err) { onApiError(get, err, "Failed to record expense"); }
  },

  removeExpense: (id) => {
    scheduleDelete(set, get, "Expense", "expenses", id, () => api.expenses.remove(id));
  },

  saveVendor: async (v) => {
    const { showToast, closeModal } = get();
    try {
      const doc = await api.vendors.create(v);
      set((state) => ({ vendors: [doc, ...state.vendors] }));
      showToast("Vendor added");
      closeModal();
    } catch (err) { onApiError(get, err, "Failed to add vendor"); }
  },

  removeVendor: (id) => {
    scheduleDelete(set, get, "Vendor", "vendors", id, () => api.vendors.remove(id));
  },

  saveGodown: async (v) => {
    const { godowns, showToast, closeModal } = get();
    const normName = (s?: string) => (s || "").trim().toLowerCase();
    const isDuplicate = godowns.some((g) => g.id !== v.id && normName(g.name) === normName(v.name));
    if (isDuplicate) { showToast("A godown with this name already exists"); return; }
    // The location field's map picker writes locationLat/locationLng
    // (FieldModal's convention) — translate to the lat/lng the API expects.
    const { locationLat, locationLng, ...rest } = v;
    const payload = { ...rest, lat: locationLat !== undefined ? locationLat : v.lat, lng: locationLng !== undefined ? locationLng : v.lng };
    try {
      if (payload.id) {
        const { id, ...body } = payload;
        const doc = await api.godowns.update(id, body);
        set((state) => ({ godowns: state.godowns.map((x) => (x.id === id ? doc : x)) }));
        showToast("Godown updated");
      } else {
        const doc = await api.godowns.create(payload);
        set((state) => ({ godowns: [...state.godowns, doc] }));
        showToast("Godown added");
      }
      closeModal();
    } catch (err) { onApiError(get, err, "Failed to save godown"); }
  },

  removeGodown: (id) => {
    scheduleDelete(set, get, "Godown", "godowns", id, () => api.godowns.remove(id));
  },

  setDefaultGodown: async (id) => {
    const { showToast } = get();
    try {
      await api.godowns.setDefault(id);
      // The backend clears isDefault on every other godown for this owner —
      // mirror that locally rather than trying to patch just one record.
      set((state) => ({ godowns: state.godowns.map((g) => ({ ...g, isDefault: g.id === id })) }));
      showToast("Default godown updated");
    } catch (err) { onApiError(get, err, "Failed to set default godown"); }
  },

  transferStock: async (v) => {
    const { showToast, closeModal, fetchAll } = get();
    try {
      await api.godowns.transfer(v);
      showToast("Stock transferred");
      closeModal();
      // Both godown breakdowns live on the Item document, and there's no
      // per-item cache-patch worth writing for a two-sided move — a full
      // refresh keeps every screen (Item drawer, reports) consistent.
      await fetchAll();
    } catch (err) { onApiError(get, err, "Failed to transfer stock"); }
  },

  savePurchase: async (v) => {
    const { showToast, closeModal, refreshReorderSuggestions } = get();
    try {
      const result = await api.purchases.create({
        vendorId: v.vendorId,
        itemId: v.itemId,
        qty: Number(v.qty),
        rate: Number(v.rate),
        date: v.date || today(),
        paymentStatus: v.paymentStatus || "unpaid",
        amountPaid: v.amountPaid ? Number(v.amountPaid) : undefined,
        notes: v.notes,
      });
      // Above the approval limit the server records nothing and sends the purchase to the owner instead.
      if (isSentForApproval(result)) {
        showToast(result.message, { duration: 8000 });
        closeModal();
        return;
      }
      const { purchase, item } = result;
      set((state) => ({
        // A manually-logged purchase (source:"manual") only ever belongs in
        // the Purchases list — unlike an order, it has no matching card in Orders.
        purchases: [purchase, ...state.purchases],
        items: item ? state.items.map((x) => (x.id === item.id ? item : x)) : state.items,
      }));
      showToast("Purchase recorded");
      closeModal();
      refreshReorderSuggestions();
      return purchase;
    } catch (err) { onApiError(get, err, "Failed to record purchase"); }
  },

  // The New Purchase form lets you enter several items from one vendor visit
  // in one sitting, but the Purchase schema is still one-item-per-record (see
  // the comment in Purchase.js), so this creates one record per line — same
  // vendor/date/notes on each — via the existing single-item endpoint, one
  // at a time so two lines for the same item never race on the same
  // item's stock update.
  savePurchaseBatch: async (v) => {
    const { showToast, closeModal, refreshReorderSuggestions } = get();
    try {
      const created: Purchase[] = [];
      let sentForApproval = 0;
      let approvalMessage = "";
      let currentItems = get().items;
      for (const line of v.lines) {
        const result = await api.purchases.create({
          vendorId: v.vendorId,
          itemId: line.itemId,
          qty: Number(line.qty),
          qtyKg: line.qtyKg !== undefined ? Number(line.qtyKg) : undefined,
          rate: Number(line.rate),
          date: v.date || today(),
          paymentStatus: line.paymentStatus || "unpaid",
          amountPaid: line.amountPaid ? Number(line.amountPaid) : undefined,
          notes: v.notes,
          godownId: line.godownId || v.godownId || undefined,
        });
        // A line above the approval limit is sent to the owner instead of being recorded.
        if (isSentForApproval(result)) { sentForApproval++; approvalMessage = result.message; continue; }
        const { purchase, item } = result;
        created.push(purchase);
        if (item) currentItems = currentItems.map((x) => (x.id === item.id ? item : x));
      }
      if (created.length) set({ purchases: [...created.slice().reverse(), ...get().purchases], items: currentItems });
      if (sentForApproval && !created.length) showToast(approvalMessage, { duration: 8000 });
      else if (sentForApproval) showToast(`${created.length} recorded, ${sentForApproval} sent to the owner for approval (above the limit)`, { duration: 8000 });
      else showToast(created.length > 1 ? `${created.length} purchases recorded` : "Purchase recorded");
      closeModal();
      if (created.length) refreshReorderSuggestions();
      return created;
    } catch (err) { onApiError(get, err, "Failed to record purchase"); }
  },

  removePurchase: (id) => {
    const { purchases, items } = get();
    const p = purchases.find((x) => x.id === id);
    const itemName = p ? items.find((i) => i.id === p.itemId)?.name : undefined;
    get().confirmThenDelete(
      itemName ? `purchase of ${itemName}` : "this purchase",
      "This reverses the ledger entries but does NOT adjust the item's stock quantity — adjust it manually afterward if needed.",
      () => {
        scheduleDelete(set, get, "Purchase", "purchases", id, async () => {
          await api.purchases.remove(id);
          // If this card originated from an order, drop it from the orders
          // array too once the delete has actually committed.
          set((state) => ({ orders: state.orders.filter((o) => o.id !== id) }));
        });
      }
    );
  },

  saveVendorPayment: async (v) => {
    const { showToast, closeModal } = get();
    try {
      await api.vendors.recordPayment(v.vendorId, { amount: Number(v.amount), date: v.date || today(), method: v.method, notes: v.notes });
      // amountPaid on the underlying purchases isn't tracked per-payment here, so just
      // refresh the purchase list to reflect any state the backend may have changed
      const pu = await api.purchases.list();
      set({ purchases: pu });
      showToast("Payment recorded");
      closeModal();
    } catch (err) { onApiError(get, err, "Failed to record vendor payment"); }
  },

  savePurchasePayment: async (v) => {
    const { showToast, closeModal, refreshReorderSuggestions } = get();
    try {
      // Same endpoint/logic Orders uses — if this card is actually an
      // order-sourced restock (source:"order") and this payment pays it off
      // in full, `item` comes back non-null and stock has just been bumped.
      const { purchase, item } = await api.purchases.recordPayment(v.purchaseId, {
        amount: Number(v.amount), date: v.date || today(), method: v.method, notes: v.notes, godownId: v.godownId || undefined,
      });
      set((state) => ({
        purchases: state.purchases.map((x) => (x.id === purchase.id ? purchase : x)),
        // keep the mirrored Orders-screen card in sync too, if it exists there
        orders: state.orders.map((x) => (x.id === purchase.id ? purchase : x)),
        items: item ? state.items.map((x) => (x.id === item.id ? item : x)) : state.items,
      }));
      showToast(item ? `Paid in full — stock updated: +${fmtNum(purchase.qty)} added` : "Payment recorded");
      closeModal();
      if (item) refreshReorderSuggestions();
    } catch (err) { onApiError(get, err, "Failed to record payment"); }
  },

  saveDocument: async (type, v) => {
    const { showToast, closeModal } = get();
    const key = docListKey(type);
    let payload: DocumentBody | undefined;
    try {
      const body: DocumentBody = { customerId: v.customerId, date: v.date, dueDate: v.dueDate, lines: v.lines, notes: v.notes, total: v.total };
      payload = body;
      if (type === "estimate") {
        body.freightCost = v.freightCost || 0;
        body.labourCost = v.labourCost || 0;
        body.previousDue = v.previousDue || 0; // only non-zero when editing an OLD bill that carried one
        body.previousBalance = v.previousBalance || 0; // information for the printed bill, never part of the total
        body.contractorName = v.contractorName || "";
        body.destination = v.destination || "";
        if (v.status) body.status = v.status;
        if (v.isAdvanceBooking) body.isAdvanceBooking = true;
      }

      if (v.id) {
        body.expectedUpdatedAt = v.updatedAt;
        const { doc, lowStock, portalAccess } = await api.documents(type).update(v.id, body);
        set((state) => withDocList(state, key, (list) => list.map((x) => (x.id === v.id ? doc : x))));

        if (type === "estimate") {
          // editing an estimate can re-deduct/restock items server-side — pull fresh numbers
          const freshItems = await api.items.list();
          set({ items: freshItems });
        }

        // this edit just turned the estimate into an advance booking for a customer
        // who didn't already have Booking Portal access — surface the new PIN once,
        // with a one-tap way to send it, so it isn't silently lost after this toast.
        if (portalAccess?.pin) {
          announcePortalAccess(get, doc, portalAccess);
        } else if (lowStock && lowStock.length > 0) {
          showToast(`⚠️ Low stock: ${lowStock.map((i) => `${i.name} (${fmtNum(i.stock)} left)`).join(", ")}`);
        } else {
          showToast(`${doc.number} updated`);
        }
        closeModal();
        return;
      }

      // guards against the same submit landing twice (double-tap Save, or a retried
      // request after a slow/dropped response creating a duplicate document)
      const idempotencyKey = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const { doc, lowStock, portalAccess } = await api.documents(type).create(body, idempotencyKey);
      set((state) => withDocList(state, key, (list) => [doc, ...list]));

      let partialPaymentFailed = false;
      if (type === "estimate") {
        // (Earlier estimates used to be marked Paid here when their balance was
        // rolled into this one. That is gone: they stay open until really paid.)

        // customer paid part of the total up front — record it the same way a
        // normal partial payment against an invoice is recorded (Payment row +
        // ledger post + amountPaid/status recalc on the estimate), rather than
        // duplicating that accounting logic here.
        if (v.partialAmountPaid && Number(v.partialAmountPaid) > 0) {
          try {
            const { payment, invoice } = await api.payments.create({
              customerId: v.customerId, invoiceId: doc.id, amount: Number(v.partialAmountPaid), date: v.date, method: "Cash",
            });
            set((state) => ({
              payments: [payment, ...state.payments],
              estimates: invoice ? state.estimates.map((e) => (e.id === invoice.id ? invoice : e)) : state.estimates,
            }));
          } catch (err) {
            partialPaymentFailed = true;
          }
        }

        /* stock was deducted server-side — pull the fresh numbers */
        const freshItems = await api.items.list();
        set({ items: freshItems });
        if (portalAccess?.pin) {
          announcePortalAccess(get, doc, portalAccess);
        } else if (partialPaymentFailed) {
          showToast(`${doc.number} created, but the partial payment couldn't be recorded — add it from Payments.`);
        } else if (lowStock && lowStock.length > 0) {
          showToast(`⚠️ Low stock: ${lowStock.map((i) => `${i.name} (${fmtNum(i.stock)} left)`).join(", ")}`);
        } else if (v.partialAmountPaid && Number(v.partialAmountPaid) > 0) {
          showToast(`${doc.number} created — partial payment recorded`);
        } else {
          showToast(`${doc.number} created`);
        }
      } else {
        showToast(`${doc.number} created`);
      }
      closeModal();
      return doc;
    } catch (err) {
      // Offline branch is deliberately scoped to *creating* a brand-new
      // estimate — editing one offline is excluded: an edit can re-deduct
      // or restock items and carries an expectedUpdatedAt concurrency
      // check against the server's current copy, both of which assume
      // they're running against live data. Same reasoning that already
      // kept editing out of the Challan/Stock Take/Payment offline paths.
      if (errorStatus(err) === 0 && type === "estimate" && v.id && payload) {
        const { expectedUpdatedAt, status: _ignoredStatus, ...fields } = payload;
        if (String(v.id).startsWith("offline-")) {
          // Not on the server yet: fold the edit into the queued "create" itself,
          // so it syncs once, with the final numbers.
          const createAction = findQueuedAction("estimate", (a) => a.payload?.placeholderId === v.id);
          if (!createAction) { showToast("This estimate has already synced — reopen it and try again."); return; }
          updateQueuedAction<"estimate">(createAction.id, {
            payload: { ...createAction.payload, payload: { ...createAction.payload.payload, ...fields } },
            placeholder: createAction.placeholder && { ...createAction.placeholder, ...pickEditableFields(fields) },
          });
          set((state) => ({ estimates: state.estimates.map((e) => (e.id === v.id ? { ...e, ...pickEditableFields(fields) } : e)) }));
        } else {
          // Already on the server: queue one edit per estimate (a second offline
          // edit replaces the first, keeping the ORIGINAL version stamp so the
          // "changed elsewhere" check still compares against what was last synced).
          const existing = findQueuedAction("estimateEdit", (a) => a.payload?.id === v.id);
          if (existing) {
            updateQueuedAction<"estimateEdit">(existing.id, { payload: { id: existing.payload.id, payload: { ...payload, expectedUpdatedAt: existing.payload.payload?.expectedUpdatedAt } } });
            set((state) => ({ estimates: state.estimates.map((e) => (e.id === v.id ? { ...e, _offlineApplied: (e._offlineApplied || []).filter((x) => x !== existing.id) } : e)) }));
          } else if (!(await queueOrWarn("estimateEdit", { id: v.id, payload }))) {
            return;
          }
          applyPending(set, get);
        }
        showToast("You're offline — edit saved and will sync when you're back online. Stock updates after it syncs.");
        closeModal();
        return;
      }
      if (errorStatus(err) === 0 && type === "estimate" && !v.id && payload) {
        const idempotencyKey = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const placeholderId = `offline-${idempotencyKey}`;
        const placeholder: Estimate = {
          id: placeholderId,
          type: "estimate",
          number: "Pending sync",
          customerId: v.customerId,
          date: v.date,
          dueDate: v.dueDate,
          lines: v.lines ?? [],
          notes: v.notes,
          total: v.total ?? 0,
          status: payload.status === "Paid" ? "Paid" : Number(v.partialAmountPaid || 0) > 0 ? "Partially Paid" : (payload.status || "Due"),
          amountPaid: payload.status === "Paid" ? Number(v.total || 0) : Number(v.partialAmountPaid || 0),
          contractorName: payload.contractorName,
          destination: payload.destination,
          isAdvanceBooking: payload.isAdvanceBooking,
          freightCost: payload.freightCost,
          labourCost: payload.labourCost,
          previousDue: payload.previousDue,
          previousBalance: payload.previousBalance,
          _offlinePending: true,
        };
        if (!(await queueOrWarn("estimate", {
          payload, idempotencyKey, placeholderId,
          partialAmountPaid: v.partialAmountPaid, customerId: v.customerId, date: v.date,
        }, placeholder))) return;
        // Stock itself is deliberately left untouched here (unlike Stock Take's
        // optimistic numbers) — estimate lines mix weight/piece units in a way
        // that's easy to get subtly wrong client-side; safer to show the
        // last-known real stock until sync corrects it.
        set((state) => ({ estimates: [placeholder, ...state.estimates] }));
        showToast("You're offline — estimate saved and will sync automatically once you're back online. Stock won't update until then.");
        closeModal();
        return placeholder;
      }
      onApiError(get, err, "Failed to save document");
    }
  },

  removeDoc: (type, id) => {
    const key = docListKey(type);

    if (type === "estimate") {
      // estimates are soft-deleted server-side and stay in the list (flagged +
      // greyed out) with a Restore button available afterward — but deleting one
      // is still high-stakes (it can affect stock and payment history), so it
      // goes through the same confirm-first gate as Customers/Items/Payments.
      const estimate = get().estimates.find((x) => x.id === id);
      if (String(id).startsWith("offline-")) {
        get().confirmThenDelete(
          "this unsynced estimate",
          "It hasn't reached the server yet, so this simply discards it (along with any payments or returns you queued for it).",
          () => {
            const createAction = findQueuedAction("estimate", (a) => a.payload?.placeholderId === id);
            if (createAction) cancelQueuedAction(createAction.id);
            set((state) => ({ estimates: state.estimates.filter((x) => x.id !== id) }));
            get().fetchAll();
            get().showToast("Unsynced estimate discarded");
          }
        );
        return;
      }
      get().confirmThenDelete(
        estimate?.number || "this estimate",
        "This removes the estimate from your active lists. You can restore it afterward from \"Show deleted\".",
        () => {
          (async () => {
            try {
              const result = await api.documents("estimate").remove(id);
              set((state) => ({
                estimates: state.estimates.map((x) => (x.id === id ? result.doc ?? x : x)),
                items: result.items || state.items,
              }));
              get().showToast("Estimate deleted");
            } catch (err) { onApiError(get, err, "Failed to delete estimate"); }
          })();
        }
      );
      return;
    }

    const list = get()[key];
    scheduleDelete(set, get, "Challan", key, id, () => api.documents(type).remove(id), list);
  },

  restoreDoc: async (id) => {
    try {
      const result = await api.documents("estimate").restore(id);
      set((state) => ({
        estimates: state.estimates.map((x) => (x.id === id ? result.doc : x)),
        items: result.items || state.items,
      }));
      if (result.lowStock && result.lowStock.length > 0) {
        get().showToast(`⚠️ Low stock: ${result.lowStock.map((i) => `${i.name} (${fmtNum(i.stock)} left)`).join(", ")}`);
      } else {
        get().showToast(`${result.doc.number} restored`);
      }
    } catch (err) { onApiError(get, err, "Failed to restore estimate"); }
  },

  updateDocStatus: async (type, id, s) => {
    const key = docListKey(type);
    try {
      const doc = await api.documents(type).updateStatus(id, s);
      set((state) => withDocList(state, key, (list) => list.map((x) => (x.id === id ? doc : x))));
    } catch (err) { onApiError(get, err, "Failed to update status"); }
  },

  savePayment: async (v) => {
    const { showToast, closeModal } = get();
    try {
      const { payment, invoice } = await api.payments.create({ ...v, amount: Number(v.amount) });
      set((state) => ({
        payments: [payment, ...state.payments],
        estimates: invoice ? state.estimates.map((i) => (i.id === invoice.id ? invoice : i)) : state.estimates,
      }));
      const toastMessage = v.invoiceId
        ? invoice?.status === "Paid"
          ? "Payment recorded — estimate fully paid"
          : invoice?.status === "Partially Paid"
            ? "Partial payment recorded"
            : "Payment recorded"
        : "Advance payment recorded";
      showToast(toastMessage);
      closeModal();
      return payment;
    } catch (err) {
      if (errorStatus(err) === 0) {
        // Optimistic placeholder so the collection shows up in the Payments
        // list right away — a collector needs to see "yes, that's logged"
        // before walking into the next customer's shop with no signal.
        // Marked _offlinePending so it's visually distinguishable until the
        // full refresh after sync replaces it with the real record; doesn't
        // touch the estimate's due/paid status locally since that requires
        // the server's ledger logic — it'll catch up once synced.
        const optimistic: Payment = {
          id: `offline-${Date.now()}`,
          ...v,
          amount: Number(v.amount),
          _offlinePending: true,
        };
        if (!(await queueOrWarn("payment", v, optimistic))) return;
        // adds the payment row AND moves the estimate Due -> Partially Paid -> Paid
        applyPending(set, get);
        showToast("You're offline — payment saved and will sync automatically once you're back online.");
        closeModal();
        return optimistic;
      }
      onApiError(get, err, "Failed to record payment");
    }
  },

  // Records a single amount received against several due estimates at once (plus
  // an optional leftover as a general advance) by posting one Payment per estimate —
  // the backend/ledger already handle a single-invoice payment correctly, so this
  // just sequences that call once per allocation instead of needing a new API shape.
  savePaymentSplit: async (v) => {
    const { showToast, closeModal } = get();
    const allocations = (v.allocations || []).filter((a) => Number(a.amount) > 0);
    const advanceAmount = Number(v.advanceAmount || 0);
    if (!allocations.length && advanceAmount <= 0) return;

    const results: PaymentResult[] = [];
    const commit = () => {
      set((state) => {
        const invoiceById: Record<string, BillDocument> = {};
        for (const r of results) if (r.invoice) invoiceById[r.invoice.id] = r.invoice;
        return {
          payments: [...results.map((r) => r.payment), ...state.payments],
          estimates: state.estimates.map((e) => invoiceById[e.id] || e),
        };
      });
    };
    try {
      for (const a of allocations) {
        const { payment, invoice } = await api.payments.create({
          customerId: v.customerId,
          invoiceId: a.invoiceId,
          amount: Number(a.amount),
          date: v.date,
          method: v.method,
        });
        results.push({ payment, invoice });
      }
      if (advanceAmount > 0) {
        const { payment } = await api.payments.create({
          customerId: v.customerId,
          amount: advanceAmount,
          date: v.date,
          method: v.method,
        });
        results.push({ payment, invoice: null });
      }

      commit();

      const settledCount = results.filter((r) => r.invoice?.status === "Paid").length;
      showToast(
        allocations.length > 1
          ? `Payment recorded across ${allocations.length} estimates${settledCount ? ` — ${settledCount} settled` : ""}`
          : allocations.length === 1
            ? (results[0].invoice?.status === "Paid" ? "Payment recorded — estimate fully paid" : "Partial payment recorded")
            : "Advance payment recorded"
      );
      closeModal();
    } catch (err) {
      if (errorStatus(err) === 0) {
        // Keep whatever already reached the server, queue the rest as ordinary payments.
        if (results.length) commit();
        const doneAllocs = Math.min(results.length, allocations.length);
        const advanceDone = results.length > allocations.length;
        const todo: { invoiceId?: string; amount: number }[] = [
          ...allocations.slice(doneAllocs).map((a) => ({ invoiceId: a.invoiceId, amount: Number(a.amount) })),
          ...(advanceAmount > 0 && !advanceDone ? [{ amount: advanceAmount }] : []),
        ];
        for (const t of todo) {
          const pv: PaymentInput = { customerId: v.customerId, ...(t.invoiceId ? { invoiceId: t.invoiceId } : {}), amount: t.amount, date: v.date, method: v.method };
          const ph: Payment = { id: `offline-pay-${Date.now()}-${Math.random().toString(36).slice(2)}`, ...pv, amount: t.amount, _offlinePending: true };
          if (!(await queueOrWarn("payment", pv, ph))) return;
        }
        applyPending(set, get);
        showToast("You're offline — payment saved and will sync when you're back online.");
        closeModal();
        return;
      }
      onApiError(get, err, "Failed to record payment");
    }
  },

  saveReturn: async (docId, lines) => {
    const { showToast, closeModal, settings } = get();
    try {
      const { doc, payment, items: freshItems } = await api.documents("estimate").addReturn(docId, lines);
      set((state) => ({
        estimates: state.estimates.map((e) => (e.id === docId ? doc : e)),
        items: freshItems,
        // a return against goods that were never paid for (a Due or
        // Partially Paid estimate, up to what's still owed) books no cash
        // refund at all now — payment can be null in that case, so don't
        // push a null entry into the payments list.
        payments: payment ? [payment, ...state.payments] : state.payments,
      }));
      showToast(
        payment
          ? `Refund of ${fmtMoney(Math.abs(payment.amount), settings.currency)} recorded, stock updated`
          : "Return recorded, stock updated"
      );
      closeModal();
    } catch (err) {
      if (errorStatus(err) === 0) {
        // `date` is fixed now so the return books on the day it really happened, not the sync day.
        if (!(await queueOrWarn("estimateReturn", { docId, lines, date: today() }))) return;
        applyPending(set, get);
        showToast("You're offline — return saved and will sync when you're back online. Stock and any refund are worked out then.");
        closeModal();
        return;
      }
      onApiError(get, err, "Failed to record return");
    }
  },

  saveDelivery: async (docId, lines) => {
    const { showToast, closeModal } = get();
    try {
      const { doc } = await api.documents("estimate").addDelivery(docId, lines);
      set((state) => ({ estimates: state.estimates.map((e) => (e.id === docId ? doc : e)) }));
      const totalQty = lines.reduce((s, l) => s + Number(l.qty || 0), 0);
      showToast(`Collection recorded: ${fmtNum(totalQty)} item${totalQty !== 1 ? "s" : ""} taken`);
      closeModal();
    } catch (err) { onApiError(get, err, "Failed to record collection"); }
  },

  removePayment: (id) => {
    const { payments, settings, confirmThenDelete } = get();
    const p = payments.find((x) => x.id === id);
    confirmThenDelete(
      "this payment",
      p ? `This removes the recorded payment of ${fmtMoney(Math.abs(Number(p.amount || 0)), settings.currency)} and reopens the linked invoice's due amount.` : undefined,
      () => {
        scheduleDelete(set, get, "Payment", "payments", id, async () => {
          const { invoice } = await api.payments.remove(id);
          if (invoice) set((state) => ({ estimates: state.estimates.map((i) => (i.id === invoice.id ? invoice : i)) }));
        });
      }
    );
  },

  // The New Order form lets you enter several items for one vendor visit in
  // one sitting (same pattern as savePurchaseBatch below), but an Order is
  // still one Purchase (source:"order") document per item — so this creates
  // one per line, same vendor/date/notes on each, via the existing
  // single-item endpoint, one at a time.
  saveOrder: async (v) => {
    const { showToast, closeModal } = get();
    try {
      const created: Purchase[] = [];
      let currentItems = get().items;
      let receivedCount = 0;
      for (const line of v.lines) {
        const { order, item } = await api.orders.create({
          itemId: line.itemId, vendorId: v.vendorId, qty: line.qty, rate: line.rate, date: v.date, notes: v.notes,
        });
        created.push(order);
        if (item) {
          currentItems = currentItems.map((it) => (it.id === item.id ? item : it));
          receivedCount++;
        }
      }
      set((state) => ({
        // An order is a Purchase document under the hood (source:"order"), so
        // the same cards belong in both lists — the Purchases screen already
        // returns them too on its next fetch, this just keeps it in sync now.
        orders: [...created.slice().reverse(), ...state.orders],
        purchases: [...created.slice().reverse(), ...state.purchases],
        items: currentItems,
      }));
      showToast(
        created.length > 1
          ? `${created.length} orders placed${receivedCount > 0 ? " — stock updated" : ""}`
          : created[0]?.status === "Received"
          ? `Order placed — stock updated: +${fmtNum(created[0].qty)} added`
          : "Order placed"
      );
      closeModal();
    } catch (err) { onApiError(get, err, "Failed to place order"); }
  },

  removeOrder: (id) => {
    // Same document also lives in the purchases array (an order is a
    // Purchase under the hood) — once the delete actually commits (the 5s
    // undo window in scheduleDelete elapses without the user hitting Undo),
    // drop it from there too so the mirrored card disappears as well.
    scheduleDelete(set, get, "Order", "orders", id, async () => {
      await api.orders.remove(id);
      set((state) => ({ purchases: state.purchases.filter((p) => p.id !== id) }));
    });
  },

  // opens the payment modal for a pending order — paying it off in full is
  // what bumps stock now, replacing the old manual "mark as received" step
  payOrder: (order) =>
    get().openModal("orderPayment", {
      orderId: order.id, itemName: order.itemName,
      remaining: Math.round((Number(order.amount) - Number(order.amountPaid)) * 100) / 100,
      pending: order.status !== "Received",
    }),

  saveOrderPayment: async (v) => {
    const { showToast, closeModal, refreshReorderSuggestions } = get();
    try {
      const { order, item } = await api.orders.recordPayment(v.orderId, {
        amount: Number(v.amount), date: v.date || today(), method: v.method, notes: v.notes, godownId: v.godownId || undefined,
      });
      set((state) => ({
        orders: state.orders.map((o) => (o.id === order.id ? order : o)),
        // same underlying document — keep the mirrored Purchases-screen card in sync too
        purchases: state.purchases.map((p) => (p.id === order.id ? order : p)),
        items: item ? state.items.map((it) => (it.id === item.id ? item : it)) : state.items,
      }));
      showToast(order.status === "Received" ? `Paid in full — stock updated: +${fmtNum(order.qty)} added` : "Payment recorded");
      closeModal();
      if (item) refreshReorderSuggestions();
    } catch (err) { onApiError(get, err, "Failed to record payment"); }
  },

  // Attaches a photo of the vendor's paper bill to a pending order (or a
  // logged purchase) so it's on record before the order is paid off — the
  // whole point being to have the actual invoice to refer back to later,
  // not just what was typed in at order time. Purely a record-keeping aid;
  // doesn't touch stock, payment status, or the ledger.
  attachOrderInvoice: async (id, file) => {
    const { showToast } = get();
    try {
      const compressed = await compressImage(file);
      const order = await api.orders.attachInvoice(id, compressed);
      set((state) => ({
        orders: state.orders.map((o) => (o.id === order.id ? order : o)),
        purchases: state.purchases.map((p) => (p.id === order.id ? order : p)),
      }));
      showToast("Invoice photo attached");
    } catch (err) { onApiError(get, err, "Failed to attach invoice photo"); }
  },

  removeOrderInvoice: async (id) => {
    const { showToast } = get();
    try {
      const order = await api.orders.removeInvoice(id);
      set((state) => ({
        orders: state.orders.map((o) => (o.id === order.id ? order : o)),
        purchases: state.purchases.map((p) => (p.id === order.id ? order : p)),
      }));
      showToast("Invoice photo removed");
    } catch (err) { onApiError(get, err, "Failed to remove invoice photo"); }
  },

  recordPaymentFor: (invoice) =>
    get().openModal("payment", { invoiceId: invoice.id, customerId: invoice.customerId, amount: Number(invoice.total || 0) - Number(invoice.amountPaid || 0) }),

  saveLabourSession: async (v) => {
    const { showToast, labourWorkers } = get();
    try {
      const session = await api.labourSessions.create(v);
      set((state) => ({ labourSessions: [session, ...state.labourSessions] }));
      const newNames = (v.workers || []).filter((n: string) => !labourWorkers.includes(n));
      if (newNames.length) set((state) => ({ labourWorkers: [...state.labourWorkers, ...newNames].sort() }));
      showToast("Session saved");
    } catch (err) { onApiError(get, err, "Failed to save session"); }
  },

  removeLabourSession: (id) => {
    scheduleDelete(set, get, "Session", "labourSessions", id, () => api.labourSessions.remove(id));
  },

  saveContractorPhone: async (name, phone) => {
    const { showToast } = get();
    try {
      const doc = await api.contractors.create({ name, phone });
      set((state) => {
        const idx = state.contractors.findIndex((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
        const contractors = idx === -1 ? [doc, ...state.contractors] : (() => { const copy = [...state.contractors]; copy[idx] = doc; return copy; })();
        return { contractors };
      });
      showToast("Contractor number saved");
    } catch (err) { onApiError(get, err, "Failed to save contractor number"); }
  },

  saveScoreRule: async (v) => {
    const { showToast } = get();
    try {
      const doc = v.id ? await api.scoreRules.update(v.id, v) : await api.scoreRules.create(v);
      set((state) => {
        const idx = state.scoreRules.findIndex((x) => x.id === doc.id);
        const scoreRules = idx === -1 ? [doc, ...state.scoreRules] : (() => { const copy = [...state.scoreRules]; copy[idx] = doc; return copy; })();
        return { scoreRules };
      });
      showToast(v.id ? "Points rule updated" : "Points rule added");
    } catch (err) { onApiError(get, err, "Failed to save points rule"); }
  },

  removeScoreRule: (id) => {
    scheduleDelete(set, get, "Points rule", "scoreRules", id, () => api.scoreRules.remove(id));
  },

  // Applies a reviewed stock-take batch. Each successfully-changed line comes
  // back with the full updated item doc, which we splice into state directly
  // — no need to refetch the whole item list. Partial failures are normal
  // here (one bad line shouldn't block the rest), so this returns the raw
  // per-line results for the Stock Take screen to render, rather than
  // treating anything less than 100% success as an error.
  applyStockAdjustments: async (lines, reason, godownId) => {
    const { showToast, refreshReorderSuggestions } = get();
    try {
      const result = await api.stockAdjustments.bulk({ lines, reason, godownId });
      const updatedById = new Map<string, Item>();
      for (const r of result.results) {
        if (r.ok && r.changed && r.item) updatedById.set(r.item.id, r.item);
      }
      if (updatedById.size) {
        set((state) => ({
          items: state.items.map((it) => updatedById.get(it.id) || it),
        }));
      }
      showToast(
        result.failed > 0
          ? `Stock take applied: ${result.succeeded}/${result.total} lines (${result.failed} failed)`
          : `Stock take applied to ${result.succeeded} item${result.succeeded === 1 ? "" : "s"}`
      );
      refreshReorderSuggestions();
      return result;
    } catch (err) {
      if (errorStatus(err) === 0) {
        if (!(await queueOrWarn("stockTake", { lines, reason, godownId }))) return null;
        // Reflect the counted stock locally right away — a godown manager
        // doing a physical count needs to see it take effect immediately,
        // even though the real write hasn't reached the server yet. Synced
        // for real (and corrected if anything drifted) once back online.
        set((state) => ({
          items: state.items.map((it) => {
            const line = lines.find((l) => l.itemId === it.id);
            if (!line) return it;
            return { ...it, stock: line.newStock, stockKg: line.newStockKg ?? it.stockKg };
          }),
        }));
        showToast("You're offline — stock take saved and will sync automatically once you're back online.");
        return {
          succeeded: lines.length,
          total: lines.length,
          failed: 0,
          results: lines.map((l) => ({ ok: true, changed: true, itemId: l.itemId })),
          offline: true,
        };
      }
      onApiError(get, err, "Failed to apply stock take");
      return null;
    }
  },

  saveSettings: async (s) => {
    const { showToast } = get();
    try {
      const doc = await api.settings.update(s);
      set((state) => ({ settings: { ...state.settings, ...doc } }));
      showToast("Settings saved");
    } catch (err) { onApiError(get, err, "Failed to save settings"); }
  },
}));

/** Re-applies everything still queued onto the on-screen lists (see lib/offlineRehydrate.ts). */
function applyPending(set: SetState, get: () => AppState) {
  const pending = withOfflinePending(get());
  if (Object.keys(pending).length) set(pending);
}

/**
 * Saves an action to the offline queue. If the device's storage is full the
 * work can't be kept safely, so tell the user plainly instead of pretending
 * it was saved. Returns false in that case (caller should stop and leave the
 * form open).
 */
async function queueOrWarn<K extends OfflineActionType>(type: K, payload: OfflinePayloads[K], placeholder?: PlaceholderFor<K>): Promise<boolean> {
  // Resolves only once the action is safely stored on the device (see lib/offlineQueue.ts).
  if (await enqueueOfflineAction(type, payload, placeholder)) return true;
  useAppStore.getState().showToast("Couldn't save offline — this device's storage is full. Free up space or reconnect, then try again.", { duration: 8000 });
  return false;
}

/** Shared 401-handling: if the API call failed because the token's gone, sign out; otherwise toast the error. */
function onApiError(get: () => AppState, err: unknown, fallback: string) {
  if (errorStatus(err) === 401) { get().onSignOut?.(); return; }
  get().showToast(errorMessage(err) || fallback);
}

/**
 * Surfaces a freshly-generated Booking Portal PIN after saving an advance-booking
 * estimate — the PIN only ever comes back from the server once (see
 * customerPortalService.ensurePortalPin), so this is the only chance to hand it to
 * the owner. A longer-than-usual toast, plus a one-tap WhatsApp send so it doesn't
 * just get missed if the owner is mid-sale with a customer waiting.
 */
export function announcePortalAccess(get: () => AppState, doc: BillDocument, portalAccess: { phone?: string; pin: string }) {
  const { showToast, customers } = get();
  const customer = customers.find((c) => c.id === doc.customerId);
  const phone = portalAccess.phone || customer?.phone;
  const message = portalAccessMessage(customer?.name || "", portalAccess.pin);

  showToast(`${doc.number}: Booking Portal PIN for ${customer?.name || "this customer"} is ${portalAccess.pin} — share it with them`, {
    duration: 15000,
    actionLabel: "Send on WhatsApp",
    undo: () => { if (phone) window.open(waLink(phone, message), "_blank"); },
  });
}

/**
 * Shared by saveCustomer and quickAddCustomer's offline branches: queues the
 * create, mints a temp id usable immediately as a customerId elsewhere (an
 * estimate, a payment), and drops an optimistic placeholder into `customers`
 * so it's visible right away. See lib/offlineQueue.ts's remap mechanism for
 * how that temp id resolves to the real one once this customer syncs.
 */
async function queueOfflineCustomer(set: SetState, v: CustomerInput): Promise<Customer | null> {
  const tempId = `offline-cust-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const { id: _id, locationLat, locationLng, creditLimit, ...fields } = v;
  const placeholder: Customer = {
    ...fields,
    name: v.name ?? "",
    id: tempId,
    ...(locationLat != null ? { lat: locationLat } : {}),
    ...(locationLng != null ? { lng: locationLng } : {}),
    ...(creditLimit != null && creditLimit !== "" ? { creditLimit: Number(creditLimit) } : {}),
    _offlinePending: true,
  };
  if (!(await queueOrWarn("customer", { payload: v, tempId }, placeholder))) return null;
  set((state) => ({ customers: [placeholder, ...state.customers] }));
  return placeholder;
}

/**
 * Generic optimistic delete with a 5s undo window, used by every "trash can" button in the app.
 * Removes the item from store state immediately; the actual API call only fires after the window
 * elapses, unless the user taps Undo (which restores the item to its original position and cancels
 * the pending API call).
 */
type SetState = (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void;
/** The names of the store's lists of records (each item has an `id`). */
type ListKey = { [K in keyof AppState]: AppState[K] extends { id: string }[] ? K : never }[keyof AppState];

function scheduleDelete(
  set: SetState,
  get: () => AppState,
  label: string,
  listKey: ListKey,
  id: string,
  commit: () => Promise<unknown>,
  listOverride?: { id: string }[]
) {
  // Staff can't delete anything (the server refuses). Say so up front instead of
  // hiding the row for five seconds and then bringing it back with an error.
  if (get().role === "staff") {
    get().showToast(`Only the business owner can delete a ${label.toLowerCase()}.`);
    return;
  }
  const list: { id: string }[] = listOverride ?? get()[listKey];
  const index = list.findIndex((x) => x.id === id);
  if (index === -1) return;
  const item = list[index];
  const key = `${label}-${id}-${Date.now()}`;
  const restore = () => {
    set((state) => {
      const copy: { id: string }[] = [...state[listKey]];
      copy.splice(Math.min(index, copy.length), 0, item);
      return { [listKey]: copy } as Partial<AppState>;
    });
  };

  set((state) => ({ [listKey]: state[listKey].filter((x: { id: string }) => x.id !== id) } as Partial<AppState>));

  const timer = setTimeout(async () => {
    delete pendingDeletes[key];
    try { await commit(); }
    catch (err) { restore(); onApiError(get, err, `Failed to delete ${label}`); }
  }, 5000);

  pendingDeletes[key] = () => { clearTimeout(timer); restore(); };
  get().showToast(`${label} deleted`, { duration: 5000, undo: () => { pendingDeletes[key]?.(); delete pendingDeletes[key]; } });
}