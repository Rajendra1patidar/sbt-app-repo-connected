/**
 * Thin API client for the SBT backend.
 *
 * Set VITE_API_URL in the environment (Netlify build env var, or a local .env)
 * to point at the deployed backend, e.g. https://sbt-backend.onrender.com
 * Falls back to localhost for local dev.
 */

import type {
  AppNotification, ArchiveResult, AuthUser, BillDocument, BulkAdjustmentResult, Contractor, Customer, DeadStockRow,
  Draft, DocumentDeliveryResult, DocumentRemoveResult, DocumentResult, DocumentRestoreResult, DocumentReturnResult,
  Expense, Godown, Id, Item, LabourSession, LoginResult, Loose, MessageResult, Payment, PaymentBody, PaymentRemoveResult,
  PaymentResult, PinChangeResult, PortalPinResult, Purchase, PurchaseResult, ReorderSuggestion, ScoreRule,
  SentForApproval, Settings, StockAdjustment, StockLineInput, TransferInput, Vendor,
} from "../types";

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "");
const TOKEN_KEY = "sbt_token";

let token: string | null =
  typeof window !== "undefined" ? window.localStorage.getItem(TOKEN_KEY) : null;

function setToken(t: string | null) {
  token = t;
  if (typeof window === "undefined") return;
  if (t) window.localStorage.setItem(TOKEN_KEY, t);
  else window.localStorage.removeItem(TOKEN_KEY);
}

function getToken() {
  return token;
}

/**
 * Fires whenever a request comes back 401 (token missing/expired/invalid).
 * App.tsx subscribes to this so an expired token — still sitting in
 * localStorage from a previous session — kicks the user back to the
 * login screen instead of leaving them stuck on a dashboard where every
 * API call silently fails.
 */
type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

function onUnauthorized(listener: UnauthorizedListener) {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function handleUnauthorized() {
  setToken(null);
  for (const listener of unauthorizedListeners) listener();
}

/** Mongo docs come back as _id — the whole frontend expects `id`. */
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    const { _id, __v, owner, ...rest } = value as Record<string, unknown>;
    const out: Record<string, unknown> = { ...rest };
    for (const key of Object.keys(out)) {
      const v = out[key];
      if (v && typeof v === "object") out[key] = normalize(v);
    }
    if (_id) out.id = _id;
    return out;
  }
  return value;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export { errorStatus, errorMessage } from "./errors";

/** The server's own message from a JSON error body, if it sent one. */
function bodyMessage(body: unknown): string | undefined {
  const message = (body as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : undefined;
}

/**
 * `raw` skips normalize(): the Customer Portal admin screen links products to
 * categories by their Mongo `_id` and sends those ids back on save, so it needs
 * the response exactly as the server sent it (normalize() renames `_id` to `id`).
 */
async function request<T = unknown>(path: string, options: RequestInit = {}, raw = false): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...options, headers });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* empty body, e.g. some 204s */
  }

  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    throw new ApiError(bodyMessage(body) || `Request failed (${res.status})`, res.status);
  }
  return (raw ? body : normalize(body)) as T;
}

/**
 * True when the server answers its health check. Never throws. Used to find out
 * whether a sleeping free-plan server has woken up yet (see lib/serverWake.ts).
 * Deliberately a plain request with no auth header, so it needs no CORS preflight.
 */
async function ping(timeoutMs = 8000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_URL}/api/health`, { cache: "no-store", signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Downloads a file from an authenticated endpoint and triggers a browser
 * "Save As" for it. Separate from `request()` because that helper always
 * parses the response as JSON — this streams back binary/text and hands
 * it to the browser as a Blob instead.
 */
async function downloadFile(path: string, fallbackFilename: string) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { headers });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      message = bodyMessage(await res.json()) || message;
    } catch {
      /* non-JSON error body */
    }
    if (res.status === 401) handleUnauthorized();
    throw new ApiError(message, res.status);
  }

  const disposition = res.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^"]+)"?/);
  const filename = match ? match[1] : fallbackFilename;

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Same contract as `request()`, but for endpoints that take a file
 * (multipart/form-data) instead of JSON — invoice-photo uploads are the only
 * current use. Deliberately doesn't set a Content-Type header: the browser
 * fills that in itself, including the multipart boundary, which is required
 * for the server to be able to parse the body at all.
 */
async function requestFile<T = unknown>(path: string, file: File, fieldName: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const formData = new FormData();
  formData.append(fieldName, file);

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: "POST", headers, body: formData });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }

  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    throw new ApiError(bodyMessage(body) || `Request failed (${res.status})`, res.status);
  }
  return normalize(body) as T;
}

/**
 * Fetches a binary response (currently just invoice photos) with the auth
 * header attached. Plain <img src="..."> can't send an Authorization header,
 * so the photo is fetched as a Blob here and handed to the caller to turn
 * into an object URL — see components/views/OrdersView.tsx.
 */
async function requestBlob(path: string): Promise<Blob> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { headers });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }

  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    let message = `Request failed (${res.status})`;
    try {
      message = bodyMessage(await res.json()) || message;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(message, res.status);
  }
  return res.blob();
}

/** The five calls every plain collection has. Individual collections override the ones whose answer is not the bare record. */
function crud<T>(base: string) {
  return {
    list: () => request<T[]>(base),
    create: (v: Draft<T>) => request<T>(base, { method: "POST", body: JSON.stringify(v) }),
    update: (id: Id, v: Draft<T>) => request<T>(`${base}/${id}`, { method: "PUT", body: JSON.stringify(v) }),
    remove: (id: Id) => request<unknown>(`${base}/${id}`, { method: "DELETE" }),
  };
}

function documents(type: "estimate" | "challan") {
  const base = `/api/${type}s`;
  return {
    list: () => request<BillDocument[]>(base),
    create: (v: Draft<BillDocument>, idempotencyKey?: string) =>
      request<DocumentResult>(base, { method: "POST", body: JSON.stringify(v), headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined }),
    update: (id: Id, v: Draft<BillDocument> & { expectedUpdatedAt?: string }) =>
      request<DocumentResult>(`${base}/${id}`, { method: "PUT", body: JSON.stringify(v) }),
    updateStatus: (id: Id, status: string) =>
      request<BillDocument>(`${base}/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    addReturn: (id: Id, lines: { itemId: Id; qty: number }[], date?: string) =>
      request<DocumentReturnResult>(`${base}/${id}/returns`, { method: "POST", body: JSON.stringify({ lines, date }) }),
    addDelivery: (id: Id, lines: { itemId: Id; qty: number }[], date?: string) =>
      request<DocumentDeliveryResult>(`${base}/${id}/deliveries`, { method: "POST", body: JSON.stringify({ lines, date }) }),
    remove: (id: Id) => request<DocumentRemoveResult>(`${base}/${id}`, { method: "DELETE" }),
    restore: (id: Id) => request<DocumentRestoreResult>(`${base}/${id}/restore`, { method: "POST" }),
  };
}

/** Query string from only the values that are set (an unset value must not turn into the text "undefined"). */
function query(params: Record<string, string | undefined>): string {
  const entries = Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined && e[1] !== "");
  return entries.length ? `?${new URLSearchParams(entries).toString()}` : "";
}

export const api = {
  setToken,
  getToken,
  onUnauthorized,
  ping,

  auth: {
    register: (email: string, pin: string, name?: string) =>
      request<LoginResult>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, pin, name }) }),
    login: (email: string, pin: string) =>
      request<LoginResult>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, pin }) }),
    me: () => request<AuthUser>("/api/auth/me"),
    changePin: (currentPin: string, newPin: string) =>
      request<PinChangeResult>("/api/auth/change-pin", { method: "POST", body: JSON.stringify({ currentPin, newPin }) }),
    forgotPin: (email: string) =>
      request<MessageResult>("/api/auth/forgot-pin", { method: "POST", body: JSON.stringify({ email }) }),
    resetPin: (email: string, token: string, newPin: string) =>
      request<MessageResult>("/api/auth/reset-pin", { method: "POST", body: JSON.stringify({ email, token, newPin }) }),
  },

  customers: {
    ...crud<Customer>("/api/customers"),
    // remove() archives (the server never deletes a customer); restore() brings an archived one back.
    remove: (id: Id) => request<ArchiveResult>(`/api/customers/${id}`, { method: "DELETE" }),
    restore: (id: Id) => request<ArchiveResult>(`/api/customers/${id}/restore`, { method: "POST" }),
    // Issues (or re-issues) this customer's Booking Portal PIN, e.g. to hand it
    // to them again if they've forgotten it.
    regeneratePortalPin: (id: Id) => request<PortalPinResult>(`/api/customers/${id}/portal-pin`, { method: "POST" }),
  },
  items: {
    ...crud<Item>("/api/items"),
    lowStock: () => request<Item[]>("/api/items/meta/low-stock"),
    insights: (id: Id) => request<Loose>(`/api/items/${id}/insights`),
  },
  // An order is a Purchase document with source "order" (see backend/controllers/orderController.js).
  orders: {
    ...crud<Purchase>("/api/orders"),
    create: (v: Draft<Purchase>) => request<PurchaseResult>("/api/orders", { method: "POST", body: JSON.stringify(v) }),
    recordPayment: (id: Id, v: PaymentBody) => request<PurchaseResult>(`/api/orders/${id}/payments`, { method: "POST", body: JSON.stringify(v) }),
    attachInvoice: (id: Id, file: File) => requestFile<Purchase>(`/api/orders/${id}/invoice`, file, "invoice"),
    getInvoiceImage: (id: Id) => requestBlob(`/api/orders/${id}/invoice-image`),
    removeInvoice: (id: Id) => request<Purchase>(`/api/orders/${id}/invoice`, { method: "DELETE" }),
  },
  expenses: crud<Expense>("/api/expenses"),
  payments: {
    ...crud<Payment>("/api/payments"),
    create: (v: Draft<Payment>) => request<PaymentResult>("/api/payments", { method: "POST", body: JSON.stringify(v) }),
    remove: (id: Id) => request<PaymentRemoveResult>(`/api/payments/${id}`, { method: "DELETE" }),
  },
  contractors: crud<Contractor>("/api/contractors"),
  scoreRules: crud<ScoreRule>("/api/score-rules"),

  capture: {
    // AI fallback for the quick-capture bar — only called when the local
    // regex parser can't confidently read what was typed. Backend resolves
    // item/customer/vendor ids itself (it has the DB), so this only ever
    // sends the raw typed line, nothing else.
    parse: (text: string) => request<Loose>("/api/capture/parse", { method: "POST", body: JSON.stringify({ text }) }),
  },

  vendors: {
    ...crud<Vendor>("/api/vendors"),
    findDuplicate: (name: string, phone: string) =>
      request<{ duplicate: boolean; vendor: Vendor | null }>(
        `/api/vendors/meta/find-duplicate?name=${encodeURIComponent(name)}&phone=${encodeURIComponent(phone)}`
      ),
    statement: (id: Id) => request<Loose>(`/api/vendors/${id}/statement`),
    recordPayment: (id: Id, v: PaymentBody & { vendorId?: never }) =>
      request<Loose>(`/api/vendors/${id}/payments`, { method: "POST", body: JSON.stringify(v) }),
  },

  godowns: {
    ...crud<Godown>("/api/godowns"),
    setDefault: (id: Id) => request<Godown>(`/api/godowns/${id}/set-default`, { method: "PUT" }),
    transfer: (v: TransferInput) => request<Loose>(`/api/inventory/transfer`, { method: "POST", body: JSON.stringify(v) }),
  },

  purchases: {
    ...crud<Purchase>("/api/purchases"),
    // Above a staff member's approval limit the server answers "sent for approval" instead of the purchase.
    create: (v: Draft<Purchase>) => request<PurchaseResult | SentForApproval>("/api/purchases", { method: "POST", body: JSON.stringify(v) }),
    recordPayment: (id: Id, v: PaymentBody) => request<PurchaseResult>(`/api/purchases/${id}/payments`, { method: "POST", body: JSON.stringify(v) }),
    attachInvoice: (id: Id, file: File) => requestFile<Purchase>(`/api/purchases/${id}/invoice`, file, "invoice"),
    getInvoiceImage: (id: Id) => requestBlob(`/api/purchases/${id}/invoice-image`),
    removeInvoice: (id: Id) => request<Purchase>(`/api/purchases/${id}/invoice`, { method: "DELETE" }),
  },

  ledger: {
    trialBalance: (from?: string, to?: string) =>
      request<Loose>(`/api/ledger/trial-balance${from && to ? `?startDate=${from}&endDate=${to}` : ""}`),
    profitAndLoss: (from?: string, to?: string) =>
      request<Loose>(`/api/ledger/profit-loss${from && to ? `?startDate=${from}&endDate=${to}` : ""}`),
    balanceSheet: (asOfDate?: string) => request<Loose>(`/api/ledger/balance-sheet${asOfDate ? `?asOfDate=${asOfDate}` : ""}`),
    dayBook: (from?: string, to?: string) =>
      request<Loose>(`/api/ledger/day-book${from && to ? `?startDate=${from}&endDate=${to}` : ""}`),
    accountBalance: (account: string, from?: string, to?: string) => {
      const params = new URLSearchParams({ account });
      if (from) params.set("startDate", from);
      if (to) params.set("endDate", to);
      return request<Loose>(`/api/ledger/account-balance?${params.toString()}`);
    },
    stockValuation: () => request<Loose>("/api/ledger/stock-valuation"),
    customerStatement: (id: Id) => request<Loose>(`/api/ledger/customers/${id}/statement`),
  },

  financialYears: {
    list: () => request<Loose>("/api/financial-years"),
    create: (v: object) => request<Loose>("/api/financial-years", { method: "POST", body: JSON.stringify(v) }),
    close: (id: Id) => request<Loose>(`/api/financial-years/${id}/close`, { method: "POST" }),
  },

  labourSessions: {
    list: (from?: string, to?: string) => request<LabourSession[]>(`/api/labour-sessions${from && to ? `?from=${from}&to=${to}` : ""}`),
    create: (v: Draft<LabourSession>) => request<LabourSession>("/api/labour-sessions", { method: "POST", body: JSON.stringify(v) }),
    remove: (id: Id) => request<unknown>(`/api/labour-sessions/${id}`, { method: "DELETE" }),
    workers: () => request<string[]>("/api/labour-sessions/meta/workers"),
  },

  // Customer Portal admin: every call is `raw` (see request()) because PortalAdminView works with `_id`.
  portalAdmin: {
    get: () => request<Loose>("/api/portal-admin", {}, true),
    saveContent: (v: object) => request<Loose>("/api/portal-admin/content", { method: "PUT", body: JSON.stringify(v) }, true),
    saveItem: (v: object) => request<Loose>("/api/portal-admin/items", { method: "POST", body: JSON.stringify(v) }, true),
    removeItem: (id: Id) => request<Loose>(`/api/portal-admin/items/${id}`, { method: "DELETE" }, true),
    // Asks the server for a signed Cloudinary upload; the file itself then goes browser → Cloudinary.
    uploadUrl: (v: { contentType: string; size: number }) =>
      request<Loose>("/api/portal-admin/upload-url", { method: "POST", body: JSON.stringify(v) }, true),
    // "Request access" from the public portal: list who is waiting, approve (makes the customer + PIN), dismiss.
    accessRequests: () => request<Loose>("/api/portal-admin/access-requests", {}, true),
    approveRequest: (id: Id) => request<Loose>(`/api/portal-admin/access-requests/${id}/approve`, { method: "POST" }, true),
    dismissRequest: (id: Id) => request<Loose>(`/api/portal-admin/access-requests/${id}/dismiss`, { method: "POST" }, true),
  },
  settings: {
    get: () => request<Settings>("/api/settings"),
    update: (v: Partial<Settings>) => request<Settings>("/api/settings", { method: "PUT", body: JSON.stringify(v) }),
  },

  stockAdjustments: {
    list: (itemId?: Id) => request<StockAdjustment[]>(`/api/stock-adjustments${itemId ? `?itemId=${itemId}` : ""}`),
    create: (v: { itemId: Id; newStock: number; newStockKg?: number; reason?: string; date?: string; godownId?: Id }) =>
      request<Loose>("/api/stock-adjustments", { method: "POST", body: JSON.stringify(v) }),
    // `godownId` sets which location every line was counted at (a stock take
    // is normally done one physical location at a time); an individual line
    // can still override it via its own `godownId` if ever needed.
    bulk: (v: { lines: StockLineInput[]; reason?: string; date?: string; godownId?: Id }) =>
      request<BulkAdjustmentResult>("/api/stock-adjustments/bulk", { method: "POST", body: JSON.stringify(v) }),
  },

  // Owner-only (server returns 403 for a staff login) — see routes/auditLogRoutes.js.
  auditLogs: {
    list: (params?: { model?: string; docId?: string; action?: string }) =>
      request<Loose>(`/api/audit-logs${query({ model: params?.model, docId: params?.docId, action: params?.action })}`),
  },

  dataExport: {
    toJson: () => downloadFile("/api/export/json", "sbt-export.json"),
    toExcel: () => downloadFile("/api/export/excel", "sbt-export.xlsx"),
  },

  // Owner-only. `download` saves the encrypted copy of the whole database (open it
  // with backend/scripts/restoreBackup.js and your BACKUP_PASSPHRASE); `status` says
  // when the last good nightly backup happened and how each nightly job last went.
  backup: {
    status: () => request<Loose>("/api/backup/status"),
    download: () => downloadFile("/api/backup/download", "sbt-backup.sbtbackup"),
  },

  documents,

  reports: {
    summary: () => request<Loose>("/api/reports/summary"),
    reorderSuggestions: () => request<ReorderSuggestion[]>("/api/reports/reorder-suggestions"),
    deadStock: () => request<DeadStockRow[]>("/api/reports/dead-stock"),
    arAging: (asOfDate?: string) => request<Loose>(`/api/reports/ar-aging${asOfDate ? `?asOfDate=${asOfDate}` : ""}`),
    customerCredit: () => request<Loose>("/api/reports/customer-credit"),
    vendorScorecard: () => request<Loose>("/api/reports/vendor-scorecard"),
    cashFlowForecast: () => request<Loose>("/api/reports/cash-flow-forecast"),
  },

  notifications: {
    list: () => request<AppNotification[]>("/api/notifications"),
    unreadCount: () => request<{ count: number }>("/api/notifications/unread-count"),
    markRead: (id: Id) => request<unknown>(`/api/notifications/${id}/read`, { method: "PATCH" }),
    markAllRead: () => request<unknown>("/api/notifications/mark-all-read", { method: "PATCH" }),
    remove: (id: Id) => request<unknown>(`/api/notifications/${id}`, { method: "DELETE" }),
    clearAll: () => request<unknown>("/api/notifications", { method: "DELETE" }),
  },

  approvals: {
    list: (status?: string) => request<Loose>(`/api/approvals${status ? `?status=${status}` : ""}`),
    approve: (id: Id, note?: string) => request<Loose>(`/api/approvals/${id}/approve`, { method: "POST", body: JSON.stringify({ note }) }),
    reject: (id: Id, note?: string) => request<Loose>(`/api/approvals/${id}/reject`, { method: "POST", body: JSON.stringify({ note }) }),
  },

  staff: {
    list: () => request<AuthUser[]>("/api/auth/staff"),
    create: (v: { email: string; pin: string; name?: string }) => request<AuthUser>("/api/auth/staff", { method: "POST", body: JSON.stringify(v) }),
    remove: (id: Id) => request<unknown>(`/api/auth/staff/${id}`, { method: "DELETE" }),
  },

  bankStatement: {
    import: (rows: { date: string; description: string; amount: number }[]) =>
      request<Loose>("/api/bank-statement/import", { method: "POST", body: JSON.stringify({ rows }) }),
    list: (matched?: boolean) => request<Loose>(`/api/bank-statement${matched !== undefined ? `?matched=${matched}` : ""}`),
    candidates: (date: string, amount: number) => request<Loose>(`/api/bank-statement/candidates?date=${date}&amount=${amount}`),
    match: (id: Id, ledgerEntryId: Id) => request<Loose>(`/api/bank-statement/${id}/match`, { method: "POST", body: JSON.stringify({ ledgerEntryId }) }),
    unmatch: (id: Id) => request<Loose>(`/api/bank-statement/${id}/unmatch`, { method: "POST" }),
  },
};
