import React, { useEffect, useState } from "react";
import { Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AlertCircle, Loader2, Phone } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { pathForView, viewForPath } from "../lib/routes";
import { NavRail, TabBar } from "./layout/AppNav";
import { ProfileSheet } from "./layout/ProfileSheet";
import { ScreenTitle } from "./layout/ScreenTitle";
import { GlobalSearchOverlay } from "./layout/GlobalSearchOverlay";
import { ChallanModal } from "./modals/ChallanModal";
import { ConfirmDeletePopup } from "./modals/ConfirmDeletePopup";
import { DeliveryModal } from "./modals/DeliveryModal";
import { EstimateSheet } from "./modals/EstimateSheet";
import { FieldModal } from "./modals/FieldModal";
import { InvoiceShareModal } from "./modals/InvoiceShareModal";
import { OrderModal } from "./modals/OrderModal";
import { OrderDetailModal } from "./modals/OrderDetailModal";
import { PaymentAllocationModal } from "./modals/PaymentAllocationModal";
import { PurchaseModal } from "./modals/PurchaseModal";
import { ReturnModal } from "./modals/ReturnModal";
import { OfflineSyncPanel } from "./views/OfflineSyncPanel";
import { LabourSessionSheet } from "./modals/LabourSessionSheet";
import { OfflineBanner } from "./layout/OfflineBanner";
import { initOfflineSync } from "../lib/offlineSync";
import { TransferModal } from "./modals/TransferModal";
import { ViewEstimateModal } from "./modals/ViewEstimateModal";
import { AdvancedBillingView } from "./views/AdvancedBillingView";
import { ApprovalsView } from "./views/ApprovalsView";
import { ContractorScorecardView } from "./views/ContractorScorecardView";
import { CustomerCreditView } from "./views/CustomerCreditView";
import { CashFlowForecastView } from "./views/CashFlowForecastView";
import { CustomerDetailView } from "./views/CustomerDetailView";
import { CustomersView } from "./views/CustomersView";
import { Dashboard } from "./views/Dashboard";
import { ChallansView } from "./views/ChallansView";
import { EstimatesView } from "./views/EstimatesView";
import { HubView } from "./views/HubView";
import { StockHealthView } from "./views/StockHealthView";
import { ExpensesView } from "./views/ExpensesView";
import { FinancialYearView } from "./views/FinancialYearView";
import { ToDoTrackingView } from "./views/InventoryView";
import { StockAdjustmentHistoryView } from "./views/StockAdjustmentHistoryView";
import { AuditLogView } from "./views/AuditLogView";
import { ItemsView } from "./views/ItemsView";
import { LabourTrackingView } from "./views/LabourTrackingView";
import { LedgerReportsView } from "./views/LedgerReportsView";
import { BankReconciliationView } from "./views/BankReconciliationView";
import { OrdersView } from "./views/OrdersView";
import { PaymentsView } from "./views/PaymentsView";
import { PurchasesView } from "./views/PurchasesView";
import { ReportsView } from "./views/ReportsView";
import { SettingsView } from "./views/SettingsView";
import { OwnerOnlyNotice } from "./common/OwnerOnlyNotice";
import { OWNER_ONLY_NAV_IDS, TABS, tabForView } from "../lib/constants";
import { PortalAdminView } from "./views/PortalAdminView";
import { ShareReportView } from "./views/ShareReportView";
import { VendorsView } from "./views/VendorsView";
import { GodownsView } from "./views/GodownsView";
import { VendorScorecardView } from "./views/VendorScorecardView";
import { ITEM_BRANDS, ITEM_CATEGORIES, ITEM_UNITS, LOW_STOCK_DEFAULT, WHATSAPP_GREEN } from "../lib/constants";
import { waLink } from "../lib/contactLinks";
import { fmtDate, fmtMoney, today } from "../lib/format";

/* ---- Main App shell: layout + router. All domain data/handlers live in useAppStore now. ---- */

export function InvoiceApp({ onSignOut }: { onSignOut: () => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const view = viewForPath(location.pathname);
  const goToView = (id: string, query?: string) => navigate(pathForView(id) + (query ? `?${query}` : ""));

  const [profileOpen, setProfileOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);

  const {
    loading, loadError, role, settings, customers, items, orders, estimates, challans,
    expenses, payments, labourSessions, labourWorkers, contractors, scoreRules, vendors, purchases, godowns,
    reorderSuggestions, deadStock, toast, modal, confirmDeleteFor, shareInvoice, autoReminder,
    fetchAll, setOnSignOut, showToast, openModal, closeModal, cancelConfirmDelete,
    setAutoReminder, setShareInvoice,
    saveCustomer, quickAddCustomer, quickAddItem, removeCustomer, restoreCustomer, shareCustomerPortalAccess, saveItem, removeItem, saveExpense, removeExpense,
    saveVendor, removeVendor, saveGodown, removeGodown, setDefaultGodown, transferStock, savePurchase, savePurchaseBatch, removePurchase,
    saveVendorPayment, savePurchasePayment, saveDocument, removeDoc, restoreDoc, updateDocStatus,
    savePayment, savePaymentSplit, saveReturn, saveDelivery, removePayment, saveOrder, removeOrder,
    payOrder, saveOrderPayment, attachOrderInvoice, removeOrderInvoice, saveLabourSession, removeLabourSession, saveContractorPhone, saveScoreRule, removeScoreRule,
    saveSettings, saveChallan, recordPaymentFor, applyStockAdjustments,
  } = useAppStore();

  useEffect(() => {
    setOnSignOut(onSignOut);
    // Once the first load has settled (it can end early if the free server is asleep), start the
    // offline sync: it sends anything queued last session and again every time the signal returns.
    // Without this, queued work only left the phone when someone tapped the sync chip.
    Promise.resolve(fetchAll()).catch(() => {}).then(() => initOfflineSync());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const printEstimate = (invoice: any) => {
    const customer = customers.find((c) => c.id === invoice.customerId);
    const lines = invoice.lines || [];

    // Fixed width matches the pre-cut strip (half of an A4 sheet, cut lengthwise:
    // 210mm / 2 = 105mm / 4.13in), trimmed 1mm to 104mm so the HP M1005's own
    // unprintable-area margin never clips the right edge of the content.
    // Only the height varies per estimate.
    const SLIP_WIDTH_MM = 104;
    const MIN_HEIGHT_MM = 127; // 5in — HP M1005 custom-media floor
    const MAX_HEIGHT_MM = 297; // 11.69in — matches the fixed strip loaded in the tray

    const rowFont = lines.length <= 4 ? 11.5 : lines.length <= 8 ? 11 : lines.length <= 14 ? 10 : 9.5;
    const rowLineMm = lines.length <= 8 ? 5.5 : 5;

    const rowsHtml = lines.map((ln: any) => {
      const it = items.find((i) => i.id === ln.itemId);
      const name = it?.name || "Item";
      const qty = Number(ln.qty || 0);
      const rate = ln.rate ?? it?.sellingPrice ?? 0;
      const discount = Number(ln.discountAmount || 0);
      const discountHtml = discount > 0 ? `<div class="ln" style="font-weight:400"><span class="ln-name">Discount</span><span class="ln-amt">-${fmtMoney(discount, settings.currency)}</span></div>` : "";
      return `<div class="ln"><span class="ln-name">${name} - ${qty} &times; ${fmtMoney(rate, settings.currency)}</span><span class="ln-amt">${fmtMoney(qty * rate, settings.currency)}</span></div>${discountHtml}`;
    }).join("");
    const discountLineCount = lines.filter((ln: any) => Number(ln.discountAmount || 0) > 0).length;

    const extraRows = [
      Number(invoice.freightCost || 0) > 0 ? `<div class="ln"><span>Freight</span><span>${fmtMoney(invoice.freightCost, settings.currency)}</span></div>` : "",
      Number(invoice.labourCost || 0) > 0 ? `<div class="ln"><span>Labour</span><span>${fmtMoney(invoice.labourCost, settings.currency)}</span></div>` : "",
      Number(invoice.previousDue || 0) > 0 ? `<div class="ln"><span>Previous due</span><span>${fmtMoney(invoice.previousDue, settings.currency)}</span></div>` : "",
    ];
    const extraRowCount = extraRows.filter(Boolean).length;
    const extrasHtml = extraRows.join("");
    // earlier balance: printed for reference below the total, never part of it
    const previousBalance = Number(invoice.previousBalance || 0);
    const previousBalanceHtml = previousBalance > 0
      ? `<div class="ln"><span>Previous balance</span><span>${fmtMoney(previousBalance, settings.currency)}</span></div><div class="ln"><span>Total with previous balance</span><span>${fmtMoney(Number(invoice.total || 0) + previousBalance, settings.currency)}</span></div>`
      : "";

    const statusNote = invoice.isAdvanceBooking
      ? "Advance Booked"
      : invoice.status === "Paid"
      ? "Paid"
      : invoice.status === "Partially Paid"
      ? "Partially Paid"
      : "Due";

    const amountPaid = Number(invoice.amountPaid || 0);
    const balanceDue = Number(invoice.total || 0) - amountPaid;
    const paidHtml = amountPaid > 0 ? `
      <div class="ln paid"><span>Paid</span><span>${fmtMoney(amountPaid, settings.currency)}</span></div>
      <div class="tot bal"><span>Balance due</span><span>${fmtMoney(balanceDue, settings.currency)}</span></div>
    ` : "";

    const notesHtml = invoice.notes ? `<div class="notes">${invoice.notes}</div>` : "";

    const bodyHtml = `
      <div class="hd"><span class="name">${customer?.name || "Customer"}</span><span class="doc">${fmtDate(invoice.date)}</span></div>
      <div class="place">${customer?.location || ""}</div>
      <div class="divider"></div>
      <div class="lines">${rowsHtml}${extrasHtml}</div>
      <div class="tot"><span>Total</span><span>${fmtMoney(invoice.total, settings.currency)}</span></div>
      ${previousBalanceHtml}
      ${paidHtml}
      ${notesHtml}
      <div class="stat">${statusNote}</div>
    `;

    // ---- estimate the CONTENT height in mm — used only to draw a "cut here"
    // line and to tell the user how much to trim. The @page itself is always
    // declared at the full MAX_HEIGHT_MM (see below) so it exactly matches the
    // fixed-length strip physically loaded in the tray. If the declared page
    // were shorter than what's actually loaded, the printer driver centers
    // the short page on the longer physical sheet instead of starting at the
    // top — that's what was causing the content to print mid-strip. ----
    const notesLines = invoice.notes ? Math.ceil(String(invoice.notes).length / 46) : 0;
    let estHeightMm =
      7 /* box top+bottom padding (4mm + 3mm) */ +
      5.5 /* header row */ + (customer?.location ? 4.5 : 0) /* place row */ + 3.5 /* divider */ +
      (lines.length + discountLineCount + extraRowCount) * rowLineMm +
      7 /* total row */ +
      (previousBalance > 0 ? rowLineMm * 2 : 0) /* previous balance rows */ +
      (amountPaid > 0 ? 11 : 0) /* paid + balance rows */ +
      (notesLines * 3.6) +
      5.5 /* status row */ +
      4 /* cut-line clearance */;
    estHeightMm = Math.min(MAX_HEIGHT_MM, Math.max(MIN_HEIGHT_MM, Math.ceil(estHeightMm)));
    const heightInches = (estHeightMm / 25.4).toFixed(1);

    const w = window.open("", "_blank", "width=480,height=680");
    if (!w) { showToast("Please allow pop-ups to print."); return; }
    w.document.write(`<!doctype html><html><head><title>${invoice.number}</title><style>
      @page { size: ${SLIP_WIDTH_MM}mm ${MAX_HEIGHT_MM}mm; margin: 0; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; width: ${SLIP_WIDTH_MM}mm; }
      body { font-family: Arial, Helvetica, sans-serif; color: #000; }
      .page { width: ${SLIP_WIDTH_MM}mm; height: ${MAX_HEIGHT_MM}mm; position: relative; }
      .box { width: ${SLIP_WIDTH_MM}mm; padding: 4mm 3.5mm 3mm; position: absolute; top: 0; left: 0; }
      .hd { display: flex; justify-content: space-between; align-items: baseline; }
      .name { font-weight: 700; font-size: 12px; }
      .doc { font-weight: 700; font-size: 12px; }
      .place { font-size: 10.5px; font-weight: 700; color: #000; margin-top: 0.4mm; }
      .divider { border-bottom: 0.4mm solid #000; margin: 2.2mm 0; }
      .ln { display: flex; justify-content: space-between; font-size: ${rowFont}px; font-weight: 700; padding: 0.7mm 0; border-bottom: 0.15mm dotted #000; }
      .tot { display: flex; justify-content: space-between; font-weight: 700; font-size: 13px; border-top: 0.45mm solid #000; margin-top: 1.8mm; padding-top: 1.8mm; }
      .paid { font-weight: 700; color: #000; border-bottom: none; margin-top: 0.6mm; }
      .tot.bal { border-top: none; margin-top: 0; padding-top: 0; color: #000; }
      .notes { font-size: 9px; font-weight: 700; color: #000; margin-top: 1.8mm; font-style: italic; word-break: break-word; }
      .stat { text-align: right; font-size: 9px; color: #000; margin-top: 1.2mm; font-weight: 700; text-decoration: underline; }
    </style></head><body><div class="page"><div class="box">${bodyHtml}</div></div></body></html>`);
    w.document.close();
    w.onload = () => {
      w.focus();
      w.alert(`This prints on the full 11.69in strip. Trim it to about ${heightInches}in (${estHeightMm}mm) tall — the rest of the strip below that is blank.\n\nStrip width stays fixed at 4.09in (104mm).\n\nIn the print dialog, set Paper size to your saved 104x297mm custom size, Margins to "None", and turn off "Headers and footers".`);
      w.print();
    };
  };

  // deleted estimates are soft-deleted and voided — they stay in `estimates` for the
  // list view (greyed out behind a toggle) but must never feed reports, dashboards,
  // counts, or any other aggregate/lookup surface
  const activeEstimates = estimates.filter((i: any) => !i.deleted);
  const overdueCount = activeEstimates.filter((i: any) => i.status === "Due" && i.dueDate && new Date(i.dueDate) < new Date()).length;
  const data = { customers, items, orders, estimates: activeEstimates, invoices: activeEstimates, challans, expenses, payments, labourSessions, purchases, vendors, scoreRules };
  const itemCategories = settings.itemCategories?.length ? settings.itemCategories : ITEM_CATEGORIES;
  const itemBrands = settings.itemBrands?.length ? settings.itemBrands : ITEM_BRANDS;

  /* ---- route table (replaces the old `switch (view)` in renderView) ---- */
  const routes = (
    <Routes>
      <Route path="/" element={<Dashboard data={data} settings={settings} role={role} openModal={openModal} go={goToView} reorderSuggestions={reorderSuggestions} godowns={godowns} saveDocument={saveDocument} savePayment={savePayment} savePurchase={savePurchase} saveCustomer={saveCustomer} saveExpense={saveExpense} saveReturn={saveReturn} showToast={showToast} onProfile={() => setProfileOpen(true)} />} />
      <Route path="/sell" element={<HubView tabId="sell" role={role} data={data} currency={settings.currency} openModal={openModal} go={goToView} onSearch={() => setGlobalSearchOpen(true)} />} />
      <Route path="/money" element={<HubView tabId="money" role={role} data={data} currency={settings.currency} openModal={openModal} go={goToView} onSearch={() => setGlobalSearchOpen(true)} />} />
      <Route path="/team" element={<HubView tabId="team" role={role} data={data} currency={settings.currency} scoreRules={scoreRules} openModal={openModal} go={goToView} onSearch={() => setGlobalSearchOpen(true)} />} />
      <Route path="/stock" element={<StockHealthView items={items} estimates={activeEstimates} purchases={purchases} vendors={vendors} godowns={godowns} reorderSuggestions={reorderSuggestions} currency={settings.currency} openModal={openModal} go={goToView} onSearch={() => setGlobalSearchOpen(true)} />} />
      <Route path="/customers" element={
        <CustomersView customers={customers} estimates={activeEstimates} currency={settings.currency} openModal={openModal} removeCustomer={removeCustomer} restoreCustomer={restoreCustomer} role={role}
          onSelectCustomer={(id: string) => navigate(`/customers/${id}`)} />
      } />
      <Route path="/customers/:customerId" element={<CustomerDetailRoute />} />
      <Route path="/items" element={<ItemsView items={items} categories={itemCategories} brands={itemBrands} openModal={openModal} currency={settings.currency} removeItem={removeItem} purchases={purchases} estimates={activeEstimates} applyStockAdjustments={applyStockAdjustments} godowns={godowns} reorderSuggestions={reorderSuggestions} deadStock={deadStock} />} />
      <Route path="/orders" element={<OrdersView orders={orders} items={items} vendors={vendors} categories={itemCategories} currency={settings.currency} openModal={openModal} payOrder={payOrder} removeOrder={removeOrder} attachOrderInvoice={attachOrderInvoice} removeOrderInvoice={removeOrderInvoice} />} />
      <Route path="/vendors" element={<VendorsView vendors={vendors} purchases={purchases} currency={settings.currency} openModal={openModal} removeVendor={removeVendor} />} />
      <Route path="/godowns" element={<GodownsView godowns={godowns} items={items} openModal={openModal} removeGodown={removeGodown} saveGodown={saveGodown} setDefaultGodown={setDefaultGodown} settings={settings} deadStock={deadStock} />} />
      <Route path="/purchases" element={<PurchasesView purchases={purchases} vendors={vendors} items={items} currency={settings.currency} openModal={openModal} removePurchase={removePurchase} />} />
      <Route path="/approvals" element={<ApprovalsView currency={settings.currency} />} />
      <Route path="/ledger" element={<LedgerReportsView currency={settings.currency} />} />
      <Route path="/bank-reconciliation" element={<BankReconciliationView currency={settings.currency} />} />
      <Route path="/financial-years" element={<FinancialYearView currency={settings.currency} />} />
      <Route path="/challans" element={<ChallansView docs={challans} currency={settings.currency} openModal={openModal} removeDoc={(id: string) => removeDoc("challan", id)} updateStatus={(id: string, s: string) => updateDocStatus("challan", id, s)} />} />
      <Route path="/estimates" element={
        <div>
          <div className="px-5 pt-1"><OfflineSyncPanel /></div>
          {autoReminder && overdueCount > 0 && <div className="mx-5 mt-2 flex items-center gap-2 rounded-control bg-warn-50 px-4 py-3 text-sm font-semibold text-warn-700"><AlertCircle size={16} /> {overdueCount} estimate{overdueCount !== 1 ? "s" : ""} overdue.</div>}
          <EstimatesView docs={estimates} customers={customers} items={items} payments={payments} currency={settings.currency} openModal={openModal}
            initialStatusFilter={searchParams.get("filter") || undefined}
            removeDoc={(id: string) => removeDoc("estimate", id)}
            restoreDoc={restoreDoc}
            recordPayment={recordPaymentFor} onReturn={(doc: any) => openModal("return", { doc })} onDeliver={(doc: any) => openModal("delivery", { doc })} onShareInvoice={(inv: any) => setShareInvoice(inv)}
            onSharePortalAccess={shareCustomerPortalAccess}
            onPrint={printEstimate}
            onView={(doc: any) => openModal("viewEstimate", { doc })} />
        </div>
      } />
      <Route path="/payments" element={<PaymentsView payments={payments} customers={customers} currency={settings.currency} openModal={openModal} removePayment={removePayment} estimates={activeEstimates} />} />
      <Route path="/expenses" element={<ExpensesView expenses={expenses} currency={settings.currency} openModal={openModal} removeExpense={removeExpense} />} />
      <Route path="/inventory" element={<ToDoTrackingView items={items} settings={settings} categories={itemCategories} orders={orders} openModal={openModal} reorderSuggestions={reorderSuggestions} deadStock={deadStock} applyStockAdjustments={applyStockAdjustments} godowns={godowns} purchases={purchases} estimates={activeEstimates} removeItem={removeItem} />} />
      <Route path="/stock-adjustments" element={<StockAdjustmentHistoryView items={items} currency={settings.currency} />} />
      <Route path="/labour" element={<LabourTrackingView sessions={labourSessions} onRemove={removeLabourSession} currency={settings.currency} customers={customers} openModal={openModal} />} />
      <Route path="/contractors" element={<ContractorScorecardView estimates={activeEstimates} items={items} currency={settings.currency} contractors={contractors} scoreRules={scoreRules} onSavePhone={saveContractorPhone} onSaveScoreRule={saveScoreRule} onRemoveScoreRule={removeScoreRule} showToast={showToast} />} />
      <Route path="/vendor-scorecard" element={<VendorScorecardView currency={settings.currency} />} />
      <Route path="/customer-credit" element={<CustomerCreditView currency={settings.currency} />} />
      <Route path="/cash-flow-forecast" element={<CashFlowForecastView currency={settings.currency} />} />
      <Route path="/reports" element={<ReportsView data={data} currency={settings.currency} settings={settings} />} />
      <Route path="/share-report" element={<ShareReportView invoices={activeEstimates} items={items} customers={customers} currency={settings.currency} settings={settings} />} />
      <Route path="/billing" element={<AdvancedBillingView autoReminder={autoReminder} setAutoReminder={setAutoReminder} overdueCount={overdueCount} settings={settings} />} />
      <Route path="/settings" element={<SettingsView settings={settings} setSettings={saveSettings} />} />
      <Route path="/customer-portal" element={<PortalAdminView settings={settings} showToast={showToast} />} />
      <Route path="/audit-log" element={<AuditLogView />} />
      <Route path="*" element={<Dashboard data={data} settings={settings} role={role} openModal={openModal} go={goToView} reorderSuggestions={reorderSuggestions} saveDocument={saveDocument} savePayment={savePayment} savePurchase={savePurchase} saveCustomer={saveCustomer} saveExpense={saveExpense} saveReturn={saveReturn} showToast={showToast} />} />
    </Routes>
  );

  /* ---- modal renderer (unchanged from before, just sourced from the store) ---- */
  const renderModal = () => {
    if (!modal) return null;
    const { type, payload } = modal;
    if (type === "viewEstimate") return <ViewEstimateModal doc={payload?.doc} customers={customers} items={items} currency={settings.currency} scoreRules={scoreRules} onClose={closeModal}
      onPrint={printEstimate}
      onShareInvoice={(doc: any) => { closeModal(); setShareInvoice(doc); }} />;

    if (type === "customer") {
      const editingCustomer = payload?.editingCustomer;
      return <FieldModal title={editingCustomer ? "Edit Customer" : "New Customer"} fields={[
        { key: "name",         label: "Customer name",                     required: true, placeholder: "Acme Co." },
        { key: "email",        label: "Email",                             placeholder: "name@example.com" },
        { key: "phone",        label: "Phone (with country code)",         placeholder: "+91 98765 43210" },
        { key: "location",     label: "Location / Address",                type: "location", placeholder: "City, area or full address" },
        { key: "creditLimit",  label: "Credit limit",                      type: "number", placeholder: "No limit", helpText: "Optional. Warns (doesn't block) when a new estimate would push this customer's outstanding balance past it." },
      ]} initial={editingCustomer ? {
        id: editingCustomer.id, name: editingCustomer.name, email: editingCustomer.email,
        phone: editingCustomer.phone, location: editingCustomer.location,
        locationLat: editingCustomer.lat, locationLng: editingCustomer.lng,
        creditLimit: editingCustomer.creditLimit,
      } : undefined} onClose={closeModal} onSave={saveCustomer} />;
    }

    if (type === "item") {
      const editingItem = payload?.editingItem;
      const vendorOptions = vendors.map((v: any) => ({ value: v.id, label: v.name }));
      return <FieldModal title={editingItem ? "Edit Item" : "New Item"} fields={[
        { key: "name",          label: "Item name",           required: true, placeholder: "Web design service" },
        { key: "category",      label: "Category",            type: "select", options: itemCategories.map((c: string) => ({ value: c, label: c })), required: true },
        { key: "brand",         label: "Brand",                type: "select", options: [{ value: "", label: "No brand" }, ...itemBrands.map((b: string) => ({ value: b, label: b }))] },
        { key: "trackingMode",  label: "Track by",            type: "toggle", options: [{ value: "unit", label: "Units" }, { value: "box", label: "Box" }, { value: "weight", label: "Weight (kg)" }] },
        { key: "size",          label: "Size",                placeholder: "e.g. 3x4 ft", showIf: (v: any) => v.trackingMode === "weight", helpText: "Same product, different sizes — give each size its own item." },
        { key: "sellingPrice",  label: "Selling price",       type: "number", required: true, placeholder: "0.00", showIf: (v: any) => v.trackingMode !== "weight" },
        { key: "sellingPrice",  label: "Selling price (₹/kg)", type: "number", required: true, placeholder: "0.00", showIf: (v: any) => v.trackingMode === "weight" },
        editingItem
          ? { key: "purchasePrice", label: "Avg. purchase cost", type: "number", readOnly: true, helpText: "Auto-calculated from your Purchases — record a Purchase to update it." }
          : { key: "purchasePrice", label: "Opening purchase price", type: "number", placeholder: "0.00", helpText: "Starting cost estimate — future Purchases will roll this forward automatically." },
        { key: "unit",          label: "Unit",                type: "datalist", options: ITEM_UNITS, placeholder: "kg / pc / bundle", showIf: (v: any) => v.trackingMode !== "weight" },
        { key: "stock",         label: editingItem ? "Stock (pieces)" : "Opening stock (pieces)", type: "number", placeholder: "0" },
        { key: "stockKg",       label: editingItem ? "Stock (kg)" : "Opening stock (kg)", type: "number", placeholder: "0", showIf: (v: any) => v.trackingMode === "weight", helpText: "Weighed total — kept separate from pieces since weight per piece varies." },
        { key: "lowStock",      label: "Low stock alert at",  type: "number", placeholder: `${LOW_STOCK_DEFAULT}` },
        { key: "piecesPerBox",  label: "Pieces per box",      type: "number", placeholder: "e.g. 30", required: true, showIf: (v: any) => v.trackingMode === "box" },
        { key: "vendorId",      label: "Preferred vendor (for reorder suggestions)", type: "select", options: vendorOptions },
      ]} initial={editingItem ? {
        id: editingItem.id, name: editingItem.name, category: editingItem.category || "Others",
        brand: editingItem.brand || "",
        sellingPrice: editingItem.sellingPrice ?? editingItem.price ?? 0, purchasePrice: editingItem.purchasePrice,
        unit: editingItem.unit, stock: editingItem.stock, lowStock: editingItem.lowStock ?? LOW_STOCK_DEFAULT,
        trackingMode: editingItem.trackingMode || "unit", piecesPerBox: editingItem.piecesPerBox || 0,
        size: editingItem.size || "", stockKg: editingItem.stockKg || 0,
        vendorId: editingItem.vendorId || "",
      } : { category: "Others", brand: "", trackingMode: "unit", piecesPerBox: 0, size: "", stockKg: 0 }} onClose={closeModal} onSave={saveItem} />;
    }

    if (type === "expense") return <FieldModal title="Record Expense" fields={[
      { key: "category", label: "Category", required: true, placeholder: "Travel, Software..." },
      { key: "vendor",   label: "Vendor",   placeholder: "Optional" },
      { key: "amount",   label: "Amount",   type: "number", required: true, placeholder: "0.00" },
      { key: "date",     label: "Date",     type: "date" },
    ]} initial={{ date: today() }} onClose={closeModal} onSave={saveExpense} />;

    if (type === "labourSession") return <LabourSessionSheet sessions={labourSessions} knownWorkers={labourWorkers} customers={customers} estimates={activeEstimates} items={items} currency={settings.currency} onSave={saveLabourSession} onClose={closeModal} />;

    if (type === "vendor") return <FieldModal title="New Vendor" fields={[
      { key: "name",     label: "Vendor name",        required: true, placeholder: "Ambuja Cement Distributor" },
      { key: "phone",    label: "Phone",               placeholder: "+91 98765 43210" },
      { key: "location", label: "Location / Address",  type: "location", placeholder: "City, area or full address" },
      { key: "notes",    label: "Notes",               type: "textarea", placeholder: "Optional" },
    ]} onClose={closeModal} onSave={saveVendor} />;

    if (type === "godown") {
      const editingGodown = payload?.editingGodown;
      return <FieldModal title={editingGodown ? "Edit Godown" : "New Godown"} fields={[
        { key: "name",     label: "Godown name",        required: true, placeholder: "Main City Godown" },
        { key: "location", label: "Location / Address",  type: "location", placeholder: "City, area or full address" },
        { key: "manager",  label: "Manager",             placeholder: "Optional" },
        { key: "capacity", label: "Capacity",            type: "number", placeholder: "Optional" },
        { key: "notes",    label: "Notes",               type: "textarea", placeholder: "Optional" },
      ]} initial={editingGodown ? {
        id: editingGodown.id, name: editingGodown.name, location: editingGodown.location || "",
        manager: editingGodown.manager || "", capacity: editingGodown.capacity, notes: editingGodown.notes || "",
        locationLat: editingGodown.lat, locationLng: editingGodown.lng,
      } : {}} onClose={closeModal} onSave={saveGodown} />;
    }

    if (type === "stockTransfer")
      return <TransferModal items={items} godowns={godowns} onClose={closeModal} onSave={transferStock} prefill={payload} />;

    if (type === "purchase")
      return <PurchaseModal vendors={vendors} items={items} godowns={godowns} currency={settings.currency} onClose={closeModal} onSave={savePurchaseBatch} onQuickAddItem={quickAddItem} />;

    if (type === "vendorPayment") {
      return <FieldModal title={`Pay ${payload?.vendorName || "Vendor"} (unallocated)`} fields={[
        { key: "amount", label: "Amount",  type: "number", required: true, placeholder: "0.00" },
        { key: "method", label: "Method",  type: "select", options: [{ value: "Cash", label: "Cash" }, { value: "Bank Transfer", label: "Bank Transfer" }, { value: "UPI", label: "UPI" }, { value: "Card", label: "Card" }] },
        { key: "date",   label: "Date",    type: "date" },
        { key: "notes",  label: "Notes",   placeholder: "Optional" },
      ]} initial={{ date: today(), vendorId: payload?.vendorId, amount: payload?.amount || "" }} onClose={closeModal}
        onSave={(v: any) => saveVendorPayment({ ...v, vendorId: payload?.vendorId })} />;
    }

    if (type === "purchasePayment") {
      // Godown is only asked here when this record hasn't been received yet
      // (an order-sourced restock still Pending) — that's the moment this
      // payment actually counts the stock. A "manual" purchase, or an order
      // already Received, already has its godown locked in from creation.
      const godownField = payload?.pending && godowns && godowns.length > 1
        ? [{ key: "godownId", label: "Receiving into", type: "select", options: godowns.map((g: any) => ({ value: g.id, label: g.name })) }]
        : [];
      return <FieldModal title={`Pay ${payload?.vendorName || "Purchase"}`} fields={[
        { key: "amount", label: `Amount (${fmtMoney(payload?.remaining || 0, settings.currency)} remaining)`, type: "number", required: true, placeholder: "0.00" },
        ...godownField,
        { key: "method", label: "Method",  type: "select", options: [{ value: "Cash", label: "Cash" }, { value: "Bank Transfer", label: "Bank Transfer" }, { value: "UPI", label: "UPI" }, { value: "Card", label: "Card" }] },
        { key: "date",   label: "Date",    type: "date" },
        { key: "notes",  label: "Notes",   placeholder: "Optional" },
      ]} initial={{ date: today(), amount: payload?.remaining || "", godownId: godowns?.find((g: any) => g.isDefault)?.id || godowns?.[0]?.id || "" }} onClose={closeModal}
        onSave={(v: any) => savePurchasePayment({ ...v, purchaseId: payload?.purchaseId })} />;
    }

    if (type === "order") return <OrderModal items={items} vendors={vendors} currency={settings.currency} onClose={closeModal} onSave={saveOrder} prefill={payload} />;

    if (type === "orderDetail")
      return <OrderDetailModal order={(orders || []).find((o: any) => o.id === payload?.order?.id) || payload?.order} items={items} vendors={vendors} currency={settings.currency}
        payOrder={payOrder} removeOrder={removeOrder} attachOrderInvoice={attachOrderInvoice} removeOrderInvoice={removeOrderInvoice}
        onClose={closeModal} />;

    if (type === "orderPayment") {
      // Same reasoning as purchasePayment above — an order's stock is only
      // ever counted once it's fully paid, so this is the one point where
      // asking "which godown" actually matters.
      const godownField = payload?.pending && godowns && godowns.length > 1
        ? [{ key: "godownId", label: "Receiving into", type: "select", options: godowns.map((g: any) => ({ value: g.id, label: g.name })) }]
        : [];
      return <FieldModal title={`Pay ${payload?.itemName || "Order"}`} fields={[
        { key: "amount", label: `Amount (${fmtMoney(payload?.remaining || 0, settings.currency)} remaining)`, type: "number", required: true, placeholder: "0.00" },
        ...godownField,
        { key: "method", label: "Method",  type: "select", options: [{ value: "Cash", label: "Cash" }, { value: "Bank Transfer", label: "Bank Transfer" }, { value: "UPI", label: "UPI" }, { value: "Card", label: "Card" }] },
        { key: "date",   label: "Date",    type: "date" },
        { key: "notes",  label: "Notes",   placeholder: "Optional" },
      ]} initial={{ date: today(), amount: payload?.remaining || "", godownId: godowns?.find((g: any) => g.isDefault)?.id || godowns?.[0]?.id || "" }} onClose={closeModal}
        onSave={(v: any) => saveOrderPayment({ ...v, orderId: payload?.orderId })} />;
    }

    if (type === "challan")
      return <ChallanModal onClose={closeModal} onSave={saveChallan} currency={settings.currency} />;

    if (type === "estimate")
      return <EstimateSheet customers={customers} items={items} godowns={godowns} estimates={activeEstimates} payments={payments} settings={settings}
        editingDoc={payload?.editingDoc} prefillCustomerId={payload?.customerId} prefill={payload?.prefill}
        onClose={closeModal}
        onSave={async (v: any, opts?: { send?: boolean; upiQrAmount?: number }) => {
          const doc = await saveDocument("estimate", v);
          if (doc && opts?.send) {
            if (doc._offlinePending) showToast("Saved on this device. You can send it once it syncs.");
            else {
              // saveDocument may have recorded a part payment against it — share the freshest copy
              const fresh = useAppStore.getState().estimates.find((e: any) => e.id === doc.id) || doc;
              setShareInvoice(opts.upiQrAmount ? { ...fresh, _upiQrAmount: opts.upiQrAmount } : fresh);
            }
          }
          return doc;
        }}
        onQuickAddCustomer={quickAddCustomer} onQuickAddItem={quickAddItem} />;

    if (type === "payment") {
      return <PaymentAllocationModal
        customers={customers}
        estimates={activeEstimates}
        currency={settings.currency}
        initialCustomerId={payload?.customerId || ""}
        initialInvoiceId={payload?.invoiceId || ""}
        onClose={closeModal}
        onSave={savePaymentSplit}
      />;
    }

    if (type === "return") {
      const returnDocId = payload?.doc?.id;
      if (!returnDocId) return null;
      return <ReturnModal doc={payload?.doc} items={items} currency={settings.currency} onClose={closeModal}
        onSave={(lines: { itemId: string; qty: number }[]) => saveReturn(returnDocId, lines)} />;
    }
    if (type === "delivery") {
      const deliveryDocId = payload?.doc?.id;
      if (!deliveryDocId) return null;
      return <DeliveryModal doc={payload?.doc} items={items} onClose={closeModal}
        onSave={(lines: { itemId: string; qty: number }[]) => saveDelivery(deliveryDocId, lines)} />;
    }
    return null;
  };

  const businessWa = settings.businessWhatsApp;
  const shareCustomer = shareInvoice ? customers.find((c: any) => c.id === shareInvoice.customerId) : null;
  const sharePayment = shareInvoice ? payments.find((p: any) => p.invoiceId === shareInvoice.id) : null;

  if (loading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-paper text-mute">
        <Loader2 size={28} className="animate-spin text-brand-600" />
        <p className="text-sm font-medium">Loading your data…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-paper px-6 text-center">
        <AlertCircle size={28} className="text-bad-600" />
        <p className="text-sm font-medium text-ink/70">{loadError}</p>
        <button onClick={() => window.location.reload()} className="rounded-pill bg-brand-500 px-4 py-2 text-sm font-semibold text-white">
          Try again
        </button>
        <button onClick={onSignOut} className="text-xs font-medium text-mute">Sign out</button>
      </div>
    );
  }

  const activeTab = tabForView(view);
  // These screens draw their own large title (and its actions); every other destination gets the shared one.
  const ownsTitle = ["dashboard", "sell", "stock", "money", "team", "estimates"].includes(view);
  const blocked = role === "staff" && OWNER_ONLY_NAV_IDS.has(view);
  // The one main task of a screen that uses the shared title: the solid "+" beside search.
  const screenActions: Record<string, { label: string; onClick: () => void }> = {
    customers: { label: "New customer", onClick: () => openModal("customer") },
    payments: { label: "Record payment", onClick: () => openModal("payment") },
    challans: { label: "New challan", onClick: () => openModal("challan") },
    items: { label: "New item", onClick: () => openModal("item") },
    godowns: { label: "New godown", onClick: () => openModal("godown") },
    orders: { label: "New order", onClick: () => openModal("order") },
    vendors: { label: "New vendor", onClick: () => openModal("vendor") },
    purchases: { label: "New purchase", onClick: () => openModal("purchase") },
    labour: { label: "Log a work session", onClick: () => openModal("labourSession") },
  };

  return (
    <div className="flex h-screen bg-paper font-sans text-ink">
      <NavRail active={activeTab} onNav={goToView} orgName={settings.orgName} ownerName={settings.ownerName} roleLabel={role === "staff" ? "Staff" : "Owner"} onProfile={() => setProfileOpen(true)} role={role} />
      <div className="relative min-w-0 flex-1 overflow-y-auto">
        <OfflineBanner />
        <div className="mx-auto w-full max-w-[760px]">
          {!blocked && !ownsTitle && <ScreenTitle view={view} onNav={goToView} onSearch={() => setGlobalSearchOpen(true)} action={screenActions[view]} />}
          {blocked ? <OwnerOnlyNotice onHome={() => goToView("dashboard")} /> : routes}
        </div>
      </div>

      <TabBar active={activeTab} onNav={goToView} role={role} />

      {profileOpen && (
        <ProfileSheet settings={settings} role={role} businessWa={businessWa} onClose={() => setProfileOpen(false)} onNav={goToView} onSignOut={onSignOut} onWhatsApp={() => { if (!businessWa) { goToView("settings"); showToast("Add a WhatsApp number in Settings first"); } }} />
      )}

      {renderModal()}
      {confirmDeleteFor && (
        <ConfirmDeletePopup
          label={confirmDeleteFor.label}
          title={confirmDeleteFor.title}
          confirmLabel={confirmDeleteFor.confirmLabel}
          description={confirmDeleteFor.description}
          onConfirm={confirmDeleteFor.onConfirm}
          onCancel={cancelConfirmDelete}
        />
      )}
      {globalSearchOpen && (
        <GlobalSearchOverlay
          customers={customers} items={items} estimates={activeEstimates} currency={settings.currency}
          onClose={() => setGlobalSearchOpen(false)}
          onSelectCustomer={(id: string) => { navigate(`/customers/${id}`); setGlobalSearchOpen(false); }}
          onSelectItem={() => { goToView("items"); setGlobalSearchOpen(false); }}
          onSelectEstimate={(doc: any) => { openModal("viewEstimate", { doc }); setGlobalSearchOpen(false); }}
        />
      )}

      {shareInvoice && (
        <InvoiceShareModal invoice={shareInvoice} customer={shareCustomer} items={items} settings={settings} payment={sharePayment} onClose={() => setShareInvoice(null)} />
      )}

      {toast && (
        <div className="fixed bottom-24 left-1/2 z-[80] -translate-x-1/2 flex items-center gap-3 rounded-full bg-ink pl-5 pr-2 py-2 text-sm font-medium text-paper shadow-sheet max-w-sm">
          <span className="text-center">{toast.message}</span>
          {toast.undo && (
            <button
              onClick={() => { toast.undo?.(); useAppStore.getState().clearToast(); }}
              className="shrink-0 rounded-full bg-paper/20 px-3 py-1.5 text-xs font-semibold hover:bg-paper/30"
            >
              {toast.actionLabel || "Undo"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Wraps CustomerDetailView so /customers/:customerId can drive it directly from the URL. */
function CustomerDetailRoute() {
  const { customerId } = useParams();
  const navigate = useNavigate();
  const { customers, estimates, payments, items, openModal, settings, role, restoreCustomer } = useAppStore();
  const customer = customers.find((c: any) => c.id === customerId);
  const activeEstimates = estimates.filter((i: any) => !i.deleted);
  return (
    <CustomerDetailView
      customer={customer}
      estimates={activeEstimates} payments={payments} items={items} openModal={openModal} currency={settings.currency}
      role={role} onRestore={restoreCustomer}
      onBack={() => navigate("/customers")}
    />
  );
}