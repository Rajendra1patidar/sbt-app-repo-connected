import { useMemo, useState } from "react";
import { SearchableSelect } from "../common/SearchableSelect";
import { FieldBlock, FormSheet, TextArea } from "../ui/blocks";
import { Field, Group, GroupRow, Pill, Stepper, Switch, TextButton, TextInput } from "../ui/kit";
import { LABOUR_RATES, SARIA_KG_PER_BUNDLE } from "../../lib/constants";
import { fmtDate, today } from "../../lib/format";
import { inr } from "../../lib/money";
import { useAppStore } from "../../store/useAppStore";

/* ---- Log a work session ----
 * Who moved how much cement, saria and balu today, shared by the group. It is a sheet now (Labour's "+"),
 * so a half-typed session asks "Discard changes?" instead of being lost. Today's estimates that carry
 * cement or saria can be pulled in to fill the quantities (saria is weighed in kg on an estimate but paid
 * per bundle here, so it is converted at about 81 kg a bundle). Balu is not a stock item, so it is typed. */

// Number boxes without the browser's little up/down arrows (they crowd a narrow box on desktop).
const NO_SPIN = "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

export function LabourSessionSheet({ sessions, knownWorkers, customers, estimates, items, currency, onSave, onClose }: any) {
  const todayStr = today();
  const [workerCount, setWorkerCount] = useState(1);
  const [names, setNames] = useState<string[]>([""]);
  const [customerId, setCustomerId] = useState("");
  const [cementQty, setCementQty] = useState("");
  const [sariaQty, setSariaQty] = useState("");
  const [baluQty, setBaluQty] = useState("");
  const [otherIncluded, setOtherIncluded] = useState(false);
  const [otherAmount, setOtherAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [importEstimateId, setImportEstimateId] = useState("");

  const itemById = (id: string) => (items || []).find((it: any) => it.id === id);
  const customerOptions = (customers || []).filter((c: any) => !c.archived || c.id === customerId).map((c: any) => ({ value: c.id, label: c.name }));

  const importedEstimateIds = new Set((sessions || []).map((s: any) => s.estimateId).filter(Boolean));

  // Labour is logged per day, so only today's estimates that carry cement/saria lines and haven't
  // already been pulled into a saved session are worth offering here.
  const estimateOptions = useMemo(() => (estimates || [])
    .filter((doc: any) => (doc.date || "") === todayStr)
    .filter((doc: any) => !importedEstimateIds.has(doc.id))
    .filter((doc: any) => (doc.lines || []).some((ln: any) => {
      const cat = itemById(ln.itemId)?.category;
      return cat === "Cement" || cat === "Saria";
    }))
    .sort((a: any, b: any) => (b.date || "").localeCompare(a.date || ""))
    .map((doc: any) => ({
      value: doc.id,
      label: `${doc.number}${doc.contractorName ? " · " + doc.contractorName : ""} · ${fmtDate(doc.date)}`,
    })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [estimates, sessions, items, todayStr]);

  const importFromEstimate = (estimateId: string) => {
    setImportEstimateId(estimateId);
    const doc = (estimates || []).find((d: any) => d.id === estimateId);
    if (!doc) return;
    // Always reset the customer and quantities before applying the newly picked estimate: otherwise
    // switching from one estimate to another leaves the previous pick's numbers in the fields, and it
    // looks as if both estimates were added together.
    setCustomerId(doc.customerId || "");
    let cementSum = 0;
    let sariaKg = 0;
    (doc.lines || []).forEach((ln: any) => {
      const cat = itemById(ln.itemId)?.category;
      if (cat === "Cement") cementSum += Number(ln.qty || 0);
      if (cat === "Saria") sariaKg += Number(ln.qty || 0);
    });
    const sariaBundles = sariaKg ? Math.round((sariaKg / SARIA_KG_PER_BUNDLE) * 100) / 100 : 0;
    setCementQty(cementSum ? String(cementSum) : "");
    setSariaQty(sariaBundles ? String(sariaBundles) : "");
    const noteParts = [`From estimate ${doc.number}`];
    if (sariaKg) noteParts.push(`Saria ${sariaKg}kg ≈ ${sariaBundles} bundles`);
    setNote(noteParts.join(" · "));
  };

  const setWorkerCountSafe = (n: number) => {
    const clamped = Math.max(1, Math.min(20, n));
    setWorkerCount(clamped);
    setNames((prev) => {
      const next = [...prev];
      while (next.length < clamped) next.push("");
      return next.slice(0, clamped);
    });
  };

  const toggleWorkerChip = (name: string) => {
    setNames((prev) => {
      const trimmedPrev = prev.map((n) => n.trim());
      let next: string[];
      if (trimmedPrev.includes(name)) {
        next = prev.filter((n) => n.trim() !== name);
        if (!next.length) next = [""];
      } else {
        const emptyIdx = prev.findIndex((n) => !n.trim());
        next = emptyIdx >= 0 ? prev.map((n, i) => (i === emptyIdx ? name : n)) : [...prev, name];
      }
      setWorkerCount(Math.max(1, Math.min(20, next.length)));
      return next;
    });
  };

  const lastSession = [...(sessions || [])].sort((a: any, b: any) => new Date(b.time).getTime() - new Date(a.time).getTime())[0];
  const useLastSessionWorkers = () => {
    if (!lastSession || !(lastSession.workers || []).length) return;
    setNames([...lastSession.workers]);
    setWorkerCount(lastSession.workers.length);
  };

  const cementAmt = Number(cementQty || 0) * LABOUR_RATES.cement;
  const sariaAmt = Number(sariaQty || 0) * LABOUR_RATES.saria;
  const baluAmt = Number(baluQty || 0) * LABOUR_RATES.balu;
  const otherAmt = otherIncluded ? Number(otherAmount || 0) : 0;
  const sessionTotal = cementAmt + sariaAmt + baluAmt + otherAmt;

  const canSave = names.some((n) => n.trim()) && sessionTotal > 0;
  const dirty = names.some((n) => n.trim()) || !!(customerId || cementQty || sariaQty || baluQty || otherIncluded || otherAmount || note.trim() || importEstimateId);

  const save = async () => {
    setSaving(true);
    const before = useAppStore.getState().labourSessions.length;
    try {
      await onSave({
        date: todayStr, time: new Date().toISOString(),
        customerId: customerId || undefined,
        estimateId: importEstimateId || undefined,
        workers: names.map((n) => n.trim()).filter(Boolean),
        cementQty: Number(cementQty || 0), sariaQty: Number(sariaQty || 0), baluQty: Number(baluQty || 0),
        otherIncluded, otherAmount: otherIncluded ? Number(otherAmount || 0) : 0,
        total: sessionTotal,
        note: note.trim(),
      });
      // The store reports a failed save with a toast instead of throwing. Only close when the session
      // really landed, so a failed save never throws away what was typed.
      if (useAppStore.getState().labourSessions.length > before) onClose();
    } finally { setSaving(false); }
  };

  const qtyInput = (label: string, value: string, set: (v: string) => void) => (
    <TextInput type="number" inputMode="decimal" min="0" step="any" aria-label={`${label} quantity`} value={value}
      onChange={(e) => set(e.target.value)} placeholder="0" className={`!w-24 text-right ${NO_SPIN}`} />
  );

  return (
    <FormSheet title="Log a work session" onClose={onClose} dirty={dirty} onSave={save} canSave={canSave} saving={saving}
      saveLabel="Save session"
      footerNote={
        <div className="mb-3 flex items-center justify-between px-1">
          <span className="text-[16px] text-mute">This session</span>
          <span className="text-lead font-medium tabular-nums text-ink">{inr(sessionTotal, currency)}</span>
        </div>
      }>
      <div className="space-y-4 pt-1">
        {estimateOptions.length > 0 && (
          <FieldBlock label="Pull materials from today's estimate (optional)">
            <SearchableSelect options={estimateOptions} value={importEstimateId} onChange={importFromEstimate} placeholder="Select an estimate…" />
            {importEstimateId && (
              <TextButton tone="quiet" className="!h-9 text-[14px]"
                onClick={() => { setImportEstimateId(""); setCementQty(""); setSariaQty(""); setNote(""); }}>
                Clear selection
              </TextButton>
            )}
          </FieldBlock>
        )}

        <FieldBlock label="Customer (optional)">
          <SearchableSelect options={customerOptions} value={customerId} onChange={setCustomerId} placeholder="Which customer's job is this for…" />
        </FieldBlock>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-micro text-mute">Workers</span>
            {lastSession && (lastSession.workers || []).length > 0 && (
              <TextButton className="!h-9 text-[14px]" title={lastSession.workers.join(", ")} onClick={useLastSessionWorkers}>Same as last session</TextButton>
            )}
          </div>
          {(knownWorkers || []).length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {knownWorkers.map((n: string) => (
                <Pill key={n} active={names.map((x) => x.trim()).includes(n)} onClick={() => toggleWorkerChip(n)}>{n}</Pill>
              ))}
            </div>
          )}
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[16px] text-ink">Number of workers</span>
            <Stepper label="workers" value={workerCount} min={1} max={20} onChange={(v) => setWorkerCountSafe(Number(v) || 1)} />
          </div>
          <datalist id="labour-worker-names">
            {(knownWorkers || []).map((n: string) => <option key={n} value={n} />)}
          </datalist>
          <div className="space-y-2">
            {names.map((n, i) => (
              <TextInput key={i} list="labour-worker-names" value={n} aria-label={`Worker ${i + 1} name`} placeholder={`Worker ${i + 1} name`}
                onChange={(e) => setNames((prev) => prev.map((x, idx) => (idx === i ? e.target.value : x)))} />
            ))}
          </div>
        </div>

        <FieldBlock label="Materials moved (shared by the group)">
          <Group>
            <GroupRow className="py-2.5">
              <div className="flex w-full items-center gap-3">
                <div className="min-w-0 flex-1"><p className="text-[16px] font-medium text-ink">Cement</p><p className="text-caption text-mute">{inr(LABOUR_RATES.cement, currency)} a bag</p></div>
                {qtyInput("Cement", cementQty, setCementQty)}
                <span className="w-16 text-right text-[16px] tabular-nums text-ink">{inr(cementAmt, currency)}</span>
              </div>
            </GroupRow>
            <GroupRow className="py-2.5">
              <div className="flex w-full items-center gap-3">
                <div className="min-w-0 flex-1"><p className="text-[16px] font-medium text-ink">Saria</p><p className="text-caption text-mute">{inr(LABOUR_RATES.saria, currency)} a bundle · about {SARIA_KG_PER_BUNDLE} kg</p></div>
                {qtyInput("Saria bundles", sariaQty, setSariaQty)}
                <span className="w-16 text-right text-[16px] tabular-nums text-ink">{inr(sariaAmt, currency)}</span>
              </div>
            </GroupRow>
            <GroupRow className="py-2.5">
              <div className="flex w-full items-center gap-3">
                <div className="min-w-0 flex-1"><p className="text-[16px] font-medium text-ink">Balu</p><p className="text-caption text-mute">{inr(LABOUR_RATES.balu, currency)} a unit</p></div>
                {qtyInput("Balu", baluQty, setBaluQty)}
                <span className="w-16 text-right text-[16px] tabular-nums text-ink">{inr(baluAmt, currency)}</span>
              </div>
            </GroupRow>
            <GroupRow className="py-2.5">
              <div className="flex w-full items-center justify-between gap-3">
                <span className="text-[16px] text-ink">Include “Other” work</span>
                <Switch checked={otherIncluded} onChange={setOtherIncluded} label="Include Other work" />
              </div>
            </GroupRow>
            {otherIncluded && (
              <GroupRow className="py-2.5">
                <div className="flex w-full items-center gap-3">
                  <div className="min-w-0 flex-1"><p className="text-[16px] font-medium text-ink">Other</p><p className="text-caption text-mute">Your own rate</p></div>
                  <TextInput type="number" inputMode="decimal" min="0" step="any" aria-label="Other amount" value={otherAmount} placeholder="₹"
                    onChange={(e) => setOtherAmount(e.target.value)} className={`!w-24 text-right ${NO_SPIN}`} />
                </div>
              </GroupRow>
            )}
          </Group>
        </FieldBlock>

        <Field label="Note (optional)">
          <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add any notes about this session" />
        </Field>
      </div>
    </FormSheet>
  );
}
