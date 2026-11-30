import type { Customer, DocumentReturn, Estimate, Id, Item, Payment } from "../types";
import { getOfflineQueue, isUnresolvedOfflineId } from "./offlineQueue";

/**
 * Re-applies everything still waiting in the offline queue on top of a base
 * snapshot (fresh server data, or the cached copy). Used after every
 * fetchAll() and right after a new offline action is queued, so the screen
 * always shows "last known server data + my unsynced changes".
 *
 * Idempotent: an estimate that already shows an action's effect carries that
 * action's id in `_offlineApplied`, so applying twice never double-counts a
 * payment or a return. Returns only the lists that changed.
 */

/** Estimate fields an edit is allowed to change (mirrors saveDocument's payload). */
export const EDITABLE_ESTIMATE_FIELDS = [
  "customerId", "date", "dueDate", "lines", "notes", "total",
  "freightCost", "labourCost", "previousDue", "previousBalance", "contractorName", "destination",
] as const;

export type EditableEstimateFields = Partial<Pick<Estimate, (typeof EDITABLE_ESTIMATE_FIELDS)[number]>>;

export function pickEditableFields(src: EditableEstimateFields): EditableEstimateFields {
  const out: Record<string, unknown> = {};
  for (const k of EDITABLE_ESTIMATE_FIELDS) if (k in src) out[k] = src[k];
  return out as EditableEstimateFields;
}

/** The part of the store this reads: the four lists a queued action can change. */
export interface RehydrateState {
  customers: Customer[];
  estimates: Estimate[];
  payments: Payment[];
  items: Item[];
}

const wasApplied = (doc: Estimate | undefined, id: string) => (doc?._offlineApplied || []).includes(id);
const markApplied = (doc: Estimate, id: string): Estimate => ({ ...doc, _offlineApplied: [...(doc._offlineApplied || []), id], _offlinePending: true });

export function applyOfflineQueue(state: RehydrateState): Partial<RehydrateState> {
  const queue = getOfflineQueue();
  if (!queue.length) return {};
  let { customers, estimates, payments, items } = state;
  const out: Partial<RehydrateState> = {};
  const has = (list: { id: Id }[], id: Id) => list.some((x) => x.id === id);
  const patchEstimate = (id: Id, fn: (e: Estimate) => Estimate) => {
    estimates = estimates.map((e) => (e.id === id ? fn(e) : e));
    out.estimates = estimates;
  };

  for (const a of queue) {
    switch (a.type) {
      case "customer": {
        const ph = a.placeholder;
        if (ph && isUnresolvedOfflineId(ph.id) && !has(customers, ph.id)) {
          customers = [ph, ...customers];
          out.customers = customers;
        }
        break;
      }

      case "estimate": {
        const ph = a.placeholder;
        if (ph && isUnresolvedOfflineId(ph.id) && !has(estimates, ph.id)) {
          estimates = [ph, ...estimates];
          out.estimates = estimates;
        }
        break;
      }

      case "payment": {
        const ph = a.placeholder;
        if (ph && !has(payments, ph.id)) {
          payments = [ph, ...payments];
          out.payments = payments;
        }
        const invId = a.payload?.invoiceId;
        const est = invId ? estimates.find((e) => e.id === invId) : undefined;
        if (invId && est && !wasApplied(est, a.id)) {
          // same rule the server uses: Paid when paid >= total, Partially Paid when > 0, else Due
          patchEstimate(invId, (e) => {
            const paid = Number(e.amountPaid || 0) + Number(a.payload?.amount || 0);
            const total = Number(e.total || 0);
            const status = total > 0 && paid >= total ? "Paid" : paid > 0 ? "Partially Paid" : "Due";
            return { ...markApplied(e, a.id), amountPaid: paid, status };
          });
        }
        break;
      }

      case "estimateEdit": {
        const id = a.payload?.id;
        const est = id ? estimates.find((e) => e.id === id) : undefined;
        if (id && est && !wasApplied(est, a.id)) {
          // status/amountPaid are untouched, exactly like the server's edit — payments drive those
          patchEstimate(id, (e) => ({ ...markApplied(e, a.id), ...pickEditableFields(a.payload?.payload || {}) }));
        }
        break;
      }

      case "estimateReturn": {
        const id = a.payload?.docId;
        const est = id ? estimates.find((e) => e.id === id) : undefined;
        if (id && est && !wasApplied(est, a.id)) {
          patchEstimate(id, (e) => {
            const soFar: Record<string, number> = {};
            for (const r of e.returns || []) soFar[r.itemId] = (soFar[r.itemId] || 0) + Number(r.qty || 0);
            const added: DocumentReturn[] = [];
            for (const l of a.payload?.lines || []) {
              const qty = Number(l.qty || 0);
              const line = (e.lines || []).find((x) => x.itemId === l.itemId);
              if (qty <= 0 || !line) continue;
              const q = Math.min(qty, Number(line.qty || 0) - (soFar[l.itemId] || 0));
              if (q <= 0) continue;
              soFar[l.itemId] = (soFar[l.itemId] || 0) + q;
              const it = items.find((i) => i.id === l.itemId);
              added.push({
                itemId: l.itemId, name: it?.name || "Item", qty: q, piecesQty: l.piecesQty,
                rate: Number(line.rate || 0), amount: q * Number(line.rate || 0), date: a.payload?.date, _offlinePending: true,
              });
            }
            // stock is deliberately NOT adjusted here (weight/piece/box units are easy to get subtly
            // wrong without the server) — the real numbers arrive when the return syncs.
            return { ...markApplied(e, a.id), returns: [...(e.returns || []), ...added] };
          });
        }
        break;
      }

      case "stockTake": {
        const lines = a.payload?.lines || [];
        items = items.map((it) => {
          const line = lines.find((l) => l.itemId === it.id);
          return line ? { ...it, stock: line.newStock, stockKg: line.newStockKg ?? it.stockKg } : it;
        });
        out.items = items;
        break;
      }
    }
  }
  return out;
}

/** Kept under its old name — fetchAll() uses this. */
export const withOfflinePending = applyOfflineQueue;
