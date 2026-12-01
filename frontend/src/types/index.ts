/**
 * Shared data types for everything the backend sends and the store holds.
 *
 * Shapes come from backend/models/*.js, as they look AFTER lib/api.ts normalize():
 * Mongo's `_id` is renamed `id`, and `owner` / `__v` are dropped. Dates the server stores as
 * "YYYY-MM-DD" strings are `string`; timestamps (createdAt / updatedAt) arrive as ISO strings.
 *
 * Fields the server may leave out are optional. Money and quantities are plain numbers.
 */

export type Id = string;

export interface InvoiceLine {
  itemId: string;
  qty: number;
  rate: number;
  discountAmount?: number;
  // Weight-mode items only: pieces physically removed, captured independently
  // of `qty` (which holds the weighed kg for these items).
  piecesQty?: number;
  // Which godown this line dispatches from. Omitted falls back to the
  // owner's default godown on the backend.
  godownId?: string;
  /** Not stored by the server; some screens and older drafts add it for display. */
  name?: string;
}

/** Added by the client (never the server) to a record that still has unsynced work layered on it. See lib/offlineRehydrate.ts. */
export interface OfflineMarks {
  _offlinePending?: boolean;
  _offlineApplied?: string[];
}

interface Stamped {
  id: Id;
  createdAt?: string;
  updatedAt?: string;
}

export type UserRole = "owner" | "staff";

export interface AuthUser extends Stamped {
  name?: string;
  email: string;
  role: UserRole;
  ownerId?: Id | null;
}

export interface Customer extends Stamped, OfflineMarks {
  name: string;
  email?: string;
  phone?: string;
  location?: string;
  lat?: number;
  lng?: number;
  /** Soft limit; null / unset = no limit. */
  creditLimit?: number | null;
  /** Archived customers are hidden from lists and pickers but keep their history. */
  archived?: boolean;
  archivedAt?: string | null;
}

export type TrackingMode = "unit" | "box" | "weight";

export interface StockAtGodown {
  godownId: Id;
  stock: number;
  stockKg: number;
}

export interface Item extends Stamped {
  vendorId?: Id;
  name: string;
  sellingPrice: number;
  /** Legacy: very old records may carry this instead of sellingPrice. */
  price?: number;
  purchasePrice: number;
  unit?: string;
  stock: number;
  lowStock: number;
  category: string;
  brand?: string;
  trackingMode: TrackingMode;
  piecesPerBox?: number;
  // Weight-mode items
  size?: string;
  stockKg?: number;
  avgWeightPerPiece?: number;
  stockByGodown?: StockAtGodown[];
  /** Soft-deleted items stay readable on old documents but are hidden from lists and pickers. */
  deleted?: boolean;
  deletedAt?: string;
}

export interface DocumentReturn {
  itemId: Id;
  name?: string;
  qty: number;
  piecesQty?: number;
  rate?: number;
  amount?: number;
  date?: string;
  _offlinePending?: boolean;
}

export interface DocumentDelivery {
  itemId: Id;
  name?: string;
  qty: number;
  date?: string;
}

export interface DocumentHistoryEntry {
  action: string;
  date?: string;
  note?: string;
}

export interface LabelledAmount {
  label?: string;
  amount?: number;
}

/**
 * One backend "Document": an estimate (the bill) or a challan (the route sheet).
 * They share one table, told apart by `type`; the challan-only fields are simply unset on estimates.
 */
export interface BillDocument extends Stamped, OfflineMarks {
  type: "estimate" | "challan";
  number: string;
  customerId?: Id;
  date?: string;
  dueDate?: string;
  lines: InvoiceLine[];
  notes?: string;
  total: number;
  /** Free text on the server; for estimates normally "Due", "Partially Paid" or "Paid". */
  status: string;
  /** Payments applied (positive payments minus refunds). */
  amountPaid: number;
  cogsTotal?: number;
  isAdvanceBooking?: boolean;
  freightCost?: number;
  labourCost?: number;
  previousDue?: number;
  previousBalance?: number;
  contractorName?: string;
  destination?: string;
  // Challan (route sheet) fields
  route?: string;
  fromDate?: string;
  toDate?: string;
  byWhom?: string;
  transporter?: string;
  expenses?: LabelledAmount[];
  incomes?: LabelledAmount[];
  deliveryFee?: number;
  feeVerified?: boolean;
  returns?: DocumentReturn[];
  deliveries?: DocumentDelivery[];
  history?: DocumentHistoryEntry[];
  deleted?: boolean;
  deletedAt?: string;
}

export type Estimate = BillDocument;
export type Challan = BillDocument;

export type PaymentType = "advance" | "partial" | "full" | "refund";

export interface Payment extends Stamped, OfflineMarks {
  customerId?: Id;
  amount: number;
  date?: string;
  method?: string;
  invoiceId?: Id;
  invoiceNumber?: string;
  type?: PaymentType;
  /** True while the estimate it belongs to is soft-deleted. */
  hidden?: boolean;
}

export interface Expense extends Stamped {
  category: string;
  vendor?: string;
  amount: number;
  date?: string;
}

export interface Vendor extends Stamped {
  name: string;
  phone?: string;
  location?: string;
  notes?: string;
  leadTimeDays?: number;
}

export interface Godown extends Stamped {
  name: string;
  location?: string;
  lat?: number;
  lng?: number;
  manager?: string;
  capacity?: number;
  notes?: string;
  isDefault?: boolean;
  archived?: boolean;
}

export type PaymentStatus = "unpaid" | "partial" | "paid";
export type ReceiveStatus = "Pending" | "Received";

export interface InvoiceImageRef {
  provider?: "telegram" | "cloudinary";
  fileId?: string;
  messageId?: number;
  mimeType?: string;
  uploadedAt?: string;
}

export interface Purchase extends Stamped {
  itemId: Id;
  vendorId?: Id;
  qty: number;
  qtyKg?: number;
  godownId?: Id;
  rate?: number;
  amount?: number;
  amountPaid?: number;
  paymentStatus?: PaymentStatus;
  source: "order" | "manual";
  status?: ReceiveStatus;
  date?: string;
  notes?: string;
  invoiceImage?: InvoiceImageRef;
}

export interface Contractor extends Stamped {
  name: string;
  phone?: string;
}

export type LabourSessionKind = "estimate" | "misc";

export interface LabourSession extends Stamped {
  customerId?: Id;
  estimateId?: Id;
  /** EST-0412: kept on the session so the Labour list can show it without loading estimates. */
  estimateNumber?: string;
  /** "estimate" = materials moved for an estimate; "misc" = a flat-amount job. Older sessions read back as "estimate". */
  kind?: LabourSessionKind;
  /** Miscellaneous only: Truck unloading, Shifting stock, Godown cleaning or Other. */
  workType?: string;
  date: string;
  /** ISO time the session was logged. */
  time: string;
  workers: string[];
  cementQty?: number;
  sariaQty?: number;
  baluQty?: number;
  otherIncluded?: boolean;
  otherAmount?: number;
  total: number;
  note?: string;
}

export interface ScoreRule extends Stamped {
  category: string;
  /** "" = a category rule; a brand name = an extra on top of the category rate. */
  brand?: string;
  label?: string;
  pointsPerUnit: number;
  /** Both set = a scheme for that window; both null = the standing rate. */
  startDate?: string | null;
  endDate?: string | null;
}

export interface Settings {
  orgName: string;
  ownerName: string;
  email: string;
  currency: string;
  businessWhatsApp: string;
  upiId: string;
  approvalThreshold?: number;
  itemCategories: string[];
  itemBrands?: string[];
}

export type NotificationType =
  | "estimate.created"
  | "stock.low"
  | "payment.received"
  | "payment.refunded"
  | "purchase.received"
  | "reconciliation.failed"
  | "stock.reorder-suggested"
  | "approval.requested"
  | "customer.credit-risk"
  | "stock.dead-stock"
  | "portal.access-requested";

export interface AppNotification extends Stamped {
  createdAt: string;
  type: NotificationType;
  title: string;
  body?: string;
  refId?: Id;
  read: boolean;
}

export interface StockAdjustment extends Stamped {
  itemId: Id;
  godownId?: Id;
  previousStock: number;
  newStock: number;
  delta: number;
  rate: number;
  valueChange: number;
  previousStockKg?: number;
  newStockKg?: number;
  deltaKg?: number;
  reason?: string;
  batchId?: string;
  date: string;
}

/** One row of GET /api/reports/reorder-suggestions. Note `itemId`, not `id`: these are report rows, not records. */
export interface ReorderSuggestion {
  itemId: Id;
  name: string;
  unit?: string;
  stock: number;
  lowStock: number;
  mode: "pace" | "static";
  dailyRate: number | null;
  daysLeft: number | null;
  suggestedQty: number | null;
  leadTimeDays: number | null;
  reorderPoint: number | null;
  needsReorder: boolean;
  vendor: { id: Id; name: string; phone?: string } | null;
}

/** One row of GET /api/reports/dead-stock. */
export interface DeadStockRow {
  itemId: Id;
  name: string;
  category?: string;
  isWeight: boolean;
  stock?: number;
  stockKg?: number;
  value: number;
  /** null = never sold. */
  lastSaleDate: string | null;
}

/**
 * Orders are not a separate collection: the server stores them as Purchase documents with
 * source "order" (see backend/controllers/orderController.js). The old backend/models/Order.js is unused.
 */
export type Order = Purchase;

// ---------------------------------------------------------------------------------------------
// API responses. Many endpoints answer with an envelope, not the bare record, so the shapes are
// written out here exactly as the controllers send them.
// ---------------------------------------------------------------------------------------------

/**
 * A response shape nobody has written down yet (ledger, reports, financial years, audit log, bank
 * statement, portal admin, backups, item insights). It is `any` on purpose, in one named place, so
 * each can be tightened with a single edit when its screen is typed. Do not use it for anything new.
 */
export type Loose = any;

/** What a create/update call accepts: the record's own fields, none required, never the server-set ones. */
export type Draft<T> = Partial<Omit<T, "id" | "createdAt" | "updatedAt">>;

export interface LowStockEntry {
  itemId?: Id;
  name: string;
  stock: number;
}

/** A Booking Portal PIN, which the server only ever shows once. */
export interface PortalAccess {
  phone?: string;
  pin: string;
}

export interface LoginResult {
  token: string;
  user: { id: Id; email: string; name?: string };
}

export interface ArchiveResult {
  message: string;
  id: Id;
  archived: boolean;
  customer?: Customer;
}

/** POST/PUT /api/estimates|challans */
export interface DocumentResult {
  doc: BillDocument;
  lowStock?: LowStockEntry[];
  portalAccess?: PortalAccess;
  totalAdjusted?: unknown;
}

/** DELETE /api/estimates/:id. A challan is hard-deleted, so it comes back with no `doc`. */
export interface DocumentRemoveResult {
  message: string;
  id: Id;
  doc?: BillDocument;
  items?: Item[];
}

export interface DocumentRestoreResult {
  doc: BillDocument;
  lowStock?: LowStockEntry[];
  items?: Item[];
}

export interface DocumentReturnResult {
  doc: BillDocument;
  /** null when the goods were never paid for, so no cash refund is booked. */
  payment: Payment | null;
  invoice?: BillDocument | null;
  items: Item[];
}

export interface DocumentDeliveryResult {
  doc: BillDocument;
}

export interface PaymentResult {
  payment: Payment;
  /** The estimate this payment was applied to, with its new status. Unset for a general advance. */
  invoice?: BillDocument | null;
}

export interface PaymentRemoveResult {
  message: string;
  id: Id;
  invoice?: BillDocument | null;
}

/** Orders and purchases are the same document. `item` is set when stock was just added. */
export interface PurchaseResult {
  purchase: Purchase;
  order: Purchase;
  item?: Item | null;
}

/**
 * Answer to a staff member's manual purchase above the approval limit: nothing was recorded, it was
 * sent to the owner instead. (HTTP 202.)
 */
export interface SentForApproval {
  message: string;
  approvalRequestId: Id;
}

export function isSentForApproval(r: PurchaseResult | SentForApproval): r is SentForApproval {
  return "approvalRequestId" in r;
}

export interface BulkAdjustmentLineResult {
  itemId?: Id;
  ok: boolean;
  changed?: boolean;
  item?: Item;
  message?: string;
  previousStock?: number;
  newStock?: number;
}

export interface BulkAdjustmentResult {
  batchId?: string;
  total: number;
  succeeded: number;
  failed: number;
  results: BulkAdjustmentLineResult[];
  /** Set only on the locally-made result when the stock take was queued offline. */
  offline?: boolean;
}

export interface StockLineInput {
  itemId: Id;
  newStock: number;
  newStockKg?: number;
  reason?: string;
  godownId?: Id;
}

export interface MessageResult {
  message: string;
}

export interface PinChangeResult extends MessageResult {
  token?: string;
}

export interface PortalPinResult {
  phone: string;
  pin: string;
}

/** Body of POST .../payments on a purchase, an order or a vendor. */
export interface PaymentBody {
  amount: number;
  date?: string;
  method?: string;
  notes?: string;
  godownId?: Id;
}

/** Body of POST /api/inventory/transfer: move stock from one godown to another. */
export interface TransferInput {
  itemId: Id;
  fromGodownId: Id;
  toGodownId: Id;
  qty: number;
  qtyKg?: number;
}

// ---------------------------------------------------------------------------------------------
// Store inputs: what the screens hand to the store's save/remove actions.
// ---------------------------------------------------------------------------------------------

export type DocType = "estimate" | "challan";

/** Money typed into a form arrives as text; the store turns it into a number. */
export type MoneyInput = number | string;

/** The customer form. Its map picker writes locationLat / locationLng; the store turns those into lat / lng. */
export type CustomerInput = Omit<Draft<Customer>, "creditLimit"> & {
  id?: Id;
  locationLat?: number;
  locationLng?: number;
  /** "" means "no limit". */
  creditLimit?: MoneyInput | null;
};

export type GodownInput = Draft<Godown> & { id?: Id; locationLat?: number; locationLng?: number };

export type ItemInput = Draft<Item> & { id?: Id };

export interface ExpenseInput {
  category: string;
  vendor?: string;
  amount: MoneyInput;
  date?: string;
}

export interface PurchaseInput {
  vendorId?: Id;
  itemId: Id;
  qty: MoneyInput;
  rate: MoneyInput;
  date?: string;
  paymentStatus?: PaymentStatus;
  amountPaid?: MoneyInput;
  notes?: string;
}

export interface PurchaseLineInput {
  itemId: Id;
  qty: MoneyInput;
  qtyKg?: MoneyInput;
  rate: MoneyInput;
  paymentStatus?: PaymentStatus;
  amountPaid?: MoneyInput;
  godownId?: Id;
}

export interface PurchaseBatchInput {
  vendorId?: Id;
  date?: string;
  notes?: string;
  godownId?: Id;
  lines: PurchaseLineInput[];
}

export interface OrderLineInput {
  itemId: Id;
  qty: number;
  rate?: number;
}

export interface OrderBatchInput {
  vendorId?: Id;
  date?: string;
  notes?: string;
  lines: OrderLineInput[];
}

/** A payment out to a vendor, a purchase or an order. The id says which. */
export interface PayoutInput {
  amount: MoneyInput;
  date?: string;
  method?: string;
  notes?: string;
  godownId?: Id;
}
export type VendorPaymentInput = PayoutInput & { vendorId: Id };
export type PurchasePaymentInput = PayoutInput & { purchaseId: Id };
export type OrderPaymentInput = PayoutInput & { orderId: Id };

/** An estimate or challan as the form hands it over. `partialAmountPaid` is money taken up front, recorded as a payment. */
export type DocumentInput = Draft<BillDocument> & {
  id?: Id;
  updatedAt?: string;
  partialAmountPaid?: MoneyInput;
};

export type PaymentInput = Omit<Draft<Payment>, "amount"> & { amount: MoneyInput };

export interface PaymentSplitInput {
  customerId: Id;
  date?: string;
  method?: string;
  allocations: { invoiceId: Id; amount: MoneyInput }[];
  advanceAmount?: MoneyInput;
}

export type ScoreRuleInput = Draft<ScoreRule> & { id?: Id };

export interface ReturnLineInput {
  itemId: Id;
  qty: number;
  piecesQty?: number;
}

/** An estimate with the extra the UPI-QR print slip carries while it is being shared. */
export type ShareInvoice = BillDocument & { _upiQrAmount?: number };

/** What an estimate form is pre-filled with when the quick-capture bar opens it. */
export interface EstimatePrefill {
  customerId?: Id;
  lines?: Partial<InvoiceLine>[];
  freightCost?: number;
  labourCost?: number;
  contractorName?: string;
  note?: string;
  startAtReview?: boolean;
}

/**
 * Everything any pop-up can be opened with. Each pop-up reads only its own few fields; they are all
 * optional here because one store field carries them all. (A tighter one-payload-per-pop-up union is
 * possible once the screens that open pop-ups are typed.)
 */
export interface ModalPayload {
  // estimate / payment / return / delivery / view
  doc?: BillDocument;
  editingDoc?: BillDocument;
  prefill?: EstimatePrefill;
  customerId?: Id;
  invoiceId?: Id;
  amount?: MoneyInput;
  // edit forms
  editingCustomer?: Customer;
  editingItem?: Item;
  editingGodown?: Godown;
  // orders and purchases
  order?: Purchase;
  orderId?: Id;
  purchaseId?: Id;
  vendorId?: Id;
  vendorName?: string;
  itemName?: string;
  remaining?: number;
  pending?: boolean;
  // order / transfer pre-fill
  itemId?: Id;
  qty?: number;
  rate?: number;
  fromGodownId?: Id;
  toGodownId?: Id;
}

/** The body sent when an estimate or challan is created or edited. `expectedUpdatedAt` lets the server refuse an edit made on stale data. */
export type DocumentBody = Draft<BillDocument> & { expectedUpdatedAt?: string };

/** Anything shaped like an item (a full Item, a partly-filled one, or none at all). For helpers that read stock figures. */
export type ItemLike = Partial<Item> | null | undefined;

/** A date as a "YYYY-MM-DD" string, a Date, or missing. */
export type DateLike = string | Date | null | undefined;

/** One contractor's totals for a period, as the Contractor scorecard works them out and the share messages read them. */
export interface ContractorTotals {
  total: number;
  count: number;
  cementQty: number;
  sariaQty: number;
  cementPoints?: number;
  sariaPoints?: number;
  points?: number;
  itemMap: Record<string, { name: string; qty: number; amount: number }>;
}
