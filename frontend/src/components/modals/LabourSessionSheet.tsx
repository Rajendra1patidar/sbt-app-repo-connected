import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { SearchableSelect } from "../common/SearchableSelect";
import { FieldBlock, FormSheet, TextArea } from "../ui/blocks";
import { Group, GroupRow, Pill, Segmented, StatusChip, TextButton, TextInput } from "../ui/kit";
import { LABOUR_RATES, SARIA_KG_PER_BUNDLE } from "../../lib/constants";
import { today } from "../../lib/format";
import { estimateSummaryLines, openEstimatesForLabour, overLimitMessage, type EstimateLabourStatus } from "../../lib/labourEstimate";
import { inr } from "../../lib/money";
import { useAppStore } from "../../store/useAppStore";

/* ---- Log a work session ----
 * Two ways to log what the crew did today, picked at the top:
 *
 *  - From today's estimate: only today's estimates that still have cement or saria left to log are
 *    offered (a fully logged one is hidden, so nothing is paid twice; a part-done one stays, showing
 *    what is left). Picking one fills the customer and the quantities from it. Saria is weighed in kg
 *    on an estimate and paid per unit here, converted at SARIA_KG_PER_BUNDLE kg a unit. Every box
 *    stays editable, and balu (which is never on an estimate) is typed.
 *  - Miscellaneous: a flat amount for a job that has no estimate (truck unloading, shifting stock…).
 *
 * It is a sheet (Labour's "+"), so a half-typed session asks "Discard changes?" instead of being lost. */

// Number boxes without the browser's little up/down arrows (they crowd a narrow box on desktop).
const NO_SPIN = "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

const WORK_TYPES = ["Truck unloading", "Shifting stock", "Godown cleaning", "Other"];

type Mode = "estimate" | "misc";

export function LabourSessionSheet({ sessions, knownWorkers, customers, estimates, items, currency, onSave, onClose }: any) {
  const todayStr = today();
  const [mode, setMode] = useState<Mode>("estimate");

  // From today's estimate
  const [pickedId, setPickedId] = useState("");
  const [cementQty, setCementQty] = useState("");
  const [sariaQty, setSariaQty] = useState("");
  const [baluQty, setBaluQty] = useState("");

  // Miscellaneous
  const [workType, setWorkType] = useState(WORK_TYPES[0]);
  const [amount, setAmount] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [note, setNote] = useState("");

  // Workers (shared by both modes)
  const [selected, setSelected] = useState<string[]>([]);
  const [extraNames, setExtraNames] = useState<string[]>([]);
  const [addingWorker, setAddingWorker] = useState(false);
  const [newWorker, setNewWorker] = useState("");

  const [saving, setSaving] = useState(false);

  const customerName = (id?: string) => (customers || []).find((c: any) => c.id === id)?.name as string | undefined;
  const customerOptions = (customers || []).filter((c: any) => !c.archived || c.id === customerId).map((c: any) => ({ value: c.id, label: c.name }));

  // ---- today's estimates that still have work to log ----
  const openEstimates = useMemo(() => {
    const categoryOf = (itemId: string) => (items || []).find((it: any) => it.id === itemId)?.category as string | undefined;
    return openEstimatesForLabour(estimates, sessions, categoryOf, todayStr);
  }, [estimates, sessions, items, todayStr]);

  const picked: EstimateLabourStatus | undefined = openEstimates.find((st) => st.doc.id === pickedId);

  const pickEstimate = (st: EstimateLabourStatus) => {
    // Fill from what is LEFT on the estimate, replacing whatever a previously picked one put in the
    // boxes, so switching estimates never looks like the two were added together.
    setPickedId(st.doc.id);
    setCementQty(st.left.cement > 0 ? String(st.left.cement) : "");
    setSariaQty(st.left.saria > 0 ? String(st.left.saria) : "");
    setBaluQty("");
  };

  const changeEstimate = () => { setPickedId(""); setCementQty(""); setSariaQty(""); setBaluQty(""); };

  // ---- workers ----
  const workerNames = useMemo(() => {
    const all: string[] = [...(knownWorkers || []), ...extraNames];
    return all.filter((n, i) => all.indexOf(n) === i);
  }, [knownWorkers, extraNames]);

  const toggleWorker = (name: string) =>
    setSelected((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));

  const lastSession = [...(sessions || [])].sort((a: any, b: any) => new Date(b.time).getTime() - new Date(a.time).getTime())[0];
  const lastWorkers: string[] = ((lastSession?.workers || []) as string[]).filter(Boolean);
  const useLastSessionWorkers = () => {
    if (!lastWorkers.length) return;
    setExtraNames((prev) => [...prev, ...lastWorkers.filter((n) => !(knownWorkers || []).includes(n) && !prev.includes(n))]);
    setSelected(lastWorkers);
  };

  const addWorker = () => {
    const name = newWorker.trim();
    if (!name) return;
    // Same name in any capitalisation is the same person: reuse the one already on the list.
    const existing = workerNames.find((n) => n.toLowerCase() === name.toLowerCase());
    const finalName = existing || name;
    if (!existing) setExtraNames((prev) => [...prev, finalName]);
    setSelected((prev) => (prev.includes(finalName) ? prev : [...prev, finalName]));
    setNewWorker("");
    setAddingWorker(false);
  };

  // ---- amounts ----
  const cementAmt = Number(cementQty || 0) * LABOUR_RATES.cement;
  const sariaAmt = Number(sariaQty || 0) * LABOUR_RATES.saria;
  const baluAmt = Number(baluQty || 0) * LABOUR_RATES.balu;
  const estimateTotal = cementAmt + sariaAmt + baluAmt;
  const miscTotal = Number(amount || 0);
  const sessionTotal = mode === "estimate" ? (picked ? estimateTotal : 0) : miscTotal;

  const cementError = picked ? overLimitMessage("cement", Number(cementQty || 0), picked.left.cement) : "";
  const sariaError = picked ? overLimitMessage("saria", Number(sariaQty || 0), picked.left.saria) : "";

  const canSave = selected.length > 0 && sessionTotal > 0 && (mode === "misc" || (!!picked && !cementError && !sariaError));
  const dirty = selected.length > 0 || !!(pickedId || baluQty || amount || customerId || note.trim());

  const save = async () => {
    setSaving(true);
    const before = useAppStore.getState().labourSessions.length;
    const common = { date: todayStr, time: new Date().toISOString(), workers: selected, total: sessionTotal };
    try {
      await onSave(mode === "estimate" && picked ? {
        ...common,
        kind: "estimate",
        estimateId: picked.doc.id,
        estimateNumber: picked.doc.number,
        customerId: picked.doc.customerId || undefined,
        cementQty: Number(cementQty || 0), sariaQty: Number(sariaQty || 0), baluQty: Number(baluQty || 0),
        otherIncluded: false, otherAmount: 0,
        note: "",
      } : {
        ...common,
        kind: "misc",
        workType,
        customerId: customerId || undefined,
        cementQty: 0, sariaQty: 0, baluQty: 0,
        // A miscellaneous job is stored as the flat "Other" amount, so Labour and Reports total it like before.
        otherIncluded: true, otherAmount: miscTotal,
        note: note.trim(),
      });
      // The store reports a failed save with a toast instead of throwing. Only close when the session
      // really landed, so a failed save never throws away what was typed.
      if (useAppStore.getState().labourSessions.length > before) onClose();
    } finally { setSaving(false); }
  };

  const qtyInput = (label: string, value: string, set: (v: string) => void, invalid = false) => (
    <TextInput type="number" inputMode="decimal" min="0" step="any" aria-label={`${label} quantity`} aria-invalid={invalid || undefined} value={value}
      onChange={(e) => set(e.target.value)} placeholder="0" className={`!w-24 text-right ${NO_SPIN} ${invalid ? "ring-2 ring-bad-600/50" : ""}`} />
  );

  const materialRow = (name: string, caption: string, input: ReactNode, amountText: string, error?: string) => (
    <GroupRow className="py-2.5">
      <div className="w-full">
        <div className="flex w-full items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-medium text-ink">{name}</p>
            <p className="text-caption text-mute">{caption}</p>
          </div>
          {input}
          <span className="w-16 text-right text-[16px] tabular-nums text-ink">{amountText}</span>
        </div>
        {error && <p role="alert" className="mt-1 text-caption text-bad-600">{error}</p>}
      </div>
    </GroupRow>
  );

  const workersBlock = (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-micro text-mute">Workers</span>
        {lastWorkers.length > 0 && (
          <TextButton className="!h-9 text-[14px]" title={lastWorkers.join(", ")} onClick={useLastSessionWorkers}>Same as last session</TextButton>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {workerNames.map((n) => <Pill key={n} active={selected.includes(n)} onClick={() => toggleWorker(n)}>{n}</Pill>)}
        {!addingWorker && <Pill onClick={() => setAddingWorker(true)}>New worker</Pill>}
      </div>
      {addingWorker && (
        <div className="mt-2 flex items-center gap-2">
          <TextInput autoFocus value={newWorker} aria-label="New worker name" placeholder="Worker name"
            onChange={(e) => setNewWorker(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addWorker(); } }} />
          <TextButton onClick={addWorker} disabled={!newWorker.trim()}>Add</TextButton>
          <TextButton tone="quiet" onClick={() => { setAddingWorker(false); setNewWorker(""); }}>Cancel</TextButton>
        </div>
      )}
    </div>
  );

  // ---- what the sheet's pinned button says ----
  const saveLabel = mode === "estimate" && !picked ? "Pick an estimate to continue" : "Save session";

  return (
    <FormSheet title="Log a work session" onClose={onClose} dirty={dirty} onSave={save} canSave={canSave} saving={saving} canvas
      saveLabel={saveLabel}
      footerNote={
        <div className="mb-3 flex items-center justify-between px-1">
          <span className="text-[16px] text-mute">This session</span>
          <span className="text-lead font-medium tabular-nums text-ink">{inr(sessionTotal, currency)}</span>
        </div>
      }>
      <div className="space-y-4 pt-1">
        <Segmented ariaLabel="Kind of work" value={mode} onChange={(v) => setMode(v as Mode)}
          options={[{ value: "estimate", label: "From today's estimate" }, { value: "misc", label: "Miscellaneous" }]} />

        {mode === "estimate" && !picked && (
          <div>
            <p className="mb-2 px-1 text-caption text-mute">Today's estimates with cement or saria · {openEstimates.length}</p>
            {openEstimates.length === 0 ? (
              <Group className="px-4 py-6 text-center">
                <p className="text-[16px] text-ink">Nothing left to log from today's estimates.</p>
                <p className="mt-1 text-caption text-mute">Estimates that are fully logged are hidden. For work with no estimate, use Miscellaneous.</p>
                <TextButton className="mt-2" onClick={() => setMode("misc")}>Log miscellaneous work</TextButton>
              </Group>
            ) : (
              <div className="space-y-2.5">
                {openEstimates.map((st) => {
                  const lines = estimateSummaryLines(st);
                  const name = customerName(st.doc.customerId) || st.doc.contractorName || "No customer";
                  return (
                    <button key={st.doc.id} type="button" onClick={() => pickEstimate(st)}
                      className="block w-full rounded-group border border-line bg-card px-4 py-3 text-left transition-colors active:bg-paper">
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-[17px] font-semibold text-ink">{st.doc.number}</span>
                        <StatusChip tone={st.state === "part" ? "caution" : "paid"} dot={false} small>{st.state === "part" ? "Part done" : "Ready"}</StatusChip>
                      </div>
                      <p className="text-[16px] text-ink">{name}</p>
                      {lines.map((l, i) => <p key={i} className="text-caption text-mute">{l}</p>)}
                    </button>
                  );
                })}
              </div>
            )}
            {openEstimates.length > 0 && <p className="mt-3 px-1 text-center text-caption text-mute">Fully logged estimates are hidden, so nothing is paid twice.</p>}
          </div>
        )}

        {mode === "estimate" && picked && (
          <>
            <FieldBlock label="Estimate">
              <Group className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[17px] font-semibold text-ink">{picked.doc.number}</p>
                  <p className="truncate text-caption text-mute">{customerName(picked.doc.customerId) || picked.doc.contractorName || "No customer"} · customer comes from the estimate</p>
                </div>
                <TextButton className="shrink-0" onClick={changeEstimate}>Change</TextButton>
              </Group>
            </FieldBlock>

            <FieldBlock label="Materials moved · filled from the estimate, still editable">
              <Group>
                {picked.total.cement > 0 && materialRow(
                  "Cement",
                  `${picked.logged.cement > 0 ? `${picked.left.cement} left of ${picked.total.cement} bags` : `Estimate ${picked.total.cement} bags`} · ${inr(LABOUR_RATES.cement, currency)} a bag`,
                  qtyInput("Cement", cementQty, setCementQty, !!cementError), inr(cementAmt, currency), cementError,
                )}
                {picked.total.saria > 0 && materialRow(
                  "Saria",
                  `${picked.logged.saria > 0 ? `${picked.left.saria} units left of ${picked.total.saria}` : `Estimate ${picked.total.sariaKg} kg ÷ ${SARIA_KG_PER_BUNDLE} = ${picked.total.saria} units`} · ${inr(LABOUR_RATES.saria, currency)} a unit`,
                  qtyInput("Saria units", sariaQty, setSariaQty, !!sariaError), inr(sariaAmt, currency), sariaError,
                )}
                {materialRow(
                  "Balu", `Not on estimates · type it · ${inr(LABOUR_RATES.balu, currency)} a unit`,
                  qtyInput("Balu", baluQty, setBaluQty), inr(baluAmt, currency),
                )}
              </Group>
            </FieldBlock>

            {workersBlock}
          </>
        )}

        {mode === "misc" && (
          <>
            <FieldBlock label="What was the work?">
              <div className="flex flex-wrap gap-2">
                {WORK_TYPES.map((t) => <Pill key={t} active={workType === t} onClick={() => setWorkType(t)}>{t}</Pill>)}
              </div>
            </FieldBlock>

            <Group>
              <GroupRow className="py-2.5">
                <div className="flex w-full items-center justify-between gap-3">
                  <span className="text-[16px] text-ink">Amount for this work</span>
                  <TextInput type="number" inputMode="decimal" min="0" step="any" aria-label="Amount for this work" value={amount} placeholder="₹"
                    onChange={(e) => setAmount(e.target.value)} className={`!w-28 text-right ${NO_SPIN}`} />
                </div>
              </GroupRow>
            </Group>

            <FieldBlock label="Customer (optional)">
              <SearchableSelect options={customerOptions} value={customerId} onChange={setCustomerId} placeholder="Not for a specific customer" />
              {customerId && (
                <TextButton tone="quiet" className="!h-9 text-[14px]" onClick={() => setCustomerId("")}>Not for a specific customer</TextButton>
              )}
            </FieldBlock>

            {workersBlock}

            <FieldBlock label="Note (optional)">
              <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. two trucks of bricks" />
            </FieldBlock>
          </>
        )}
      </div>
    </FormSheet>
  );
}
