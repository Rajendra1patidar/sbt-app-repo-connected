import { useState } from "react";
import { EmptyNote } from "../ui/blocks";
import { ChevronDownIcon, TrashIcon } from "../ui/icons";
import { DetailRow } from "../ui/blocks";
import { Field, Group, GroupLabel, GroupRow, HeroMoney, IconButton, StatusChip, TextInput } from "../ui/kit";
import { LABOUR_RATES } from "../../lib/constants";
import { fmtDate, today } from "../../lib/format";
import { inr } from "../../lib/money";

/* ---- Labour ----
 * What the loading crew earned: today's total, today's sessions, each worker's share, and a date range
 * of earlier days. A session is logged from the "+" (the sheet in modals/LabourSessionSheet.tsx), either
 * from one of today's estimates (the row shows its number) or as miscellaneous work (the chip shows the kind of work).
 * Each session's total is shared work: when several workers logged it, it is split evenly between them. */

export function LabourTrackingView({ sessions, onRemove, currency, customers, openModal }: any) {
  const todayStr = today();
  const [fromDate, setFromDate] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 6); return d.toISOString().slice(0, 10); });
  const [toDate, setToDate] = useState(todayStr);
  const [expandedDay, setExpandedDay] = useState<string | null>(null);

  const customerById = (id: string) => (customers || []).find((c: any) => c.id === id);

  const earningsByWorker = (list: any[]) => {
    const totals: Record<string, number> = {};
    list.forEach((s: any) => {
      const workers = (s.workers || []).filter(Boolean);
      if (workers.length === 0) return;
      const share = Number(s.total || 0) / workers.length;
      workers.forEach((w: string) => { totals[w] = (totals[w] || 0) + share; });
    });
    return totals;
  };

  const all: any[] = sessions || [];
  const todaySessions = all.filter((s: any) => s.date === todayStr).sort((a: any, b: any) => new Date(b.time).getTime() - new Date(a.time).getTime());
  const todayTotal = todaySessions.reduce((s: number, x: any) => s + Number(x.total || 0), 0);
  const todayEarnings = Object.entries(earningsByWorker(todaySessions)).sort((a, b) => b[1] - a[1]);

  const rangeSessions = all.filter((s: any) => s.date >= fromDate && s.date <= toDate);
  const byDay: Record<string, number> = {};
  rangeSessions.forEach((s: any) => { byDay[s.date] = (byDay[s.date] || 0) + Number(s.total || 0); });
  const dayRows = Object.keys(byDay).sort((a, b) => b.localeCompare(a));
  const rangeTotal = dayRows.reduce((s, d) => s + byDay[d], 0);
  const dayEarnings = expandedDay ? Object.entries(earningsByWorker(rangeSessions.filter((s: any) => s.date === expandedDay))).sort((a, b) => b[1] - a[1]) : [];

  const materialChip = (key: string, label: string, amount: number) => (
    <StatusChip key={key} tone="neutral" dot={false} small>{label} {inr(amount, currency)}</StatusChip>
  );

  return (
    <div className="px-5 pb-28 md:pb-12">
      <Group className="mt-3 px-4 py-4">
        <p className="text-caption text-mute">Earned today</p>
        <HeroMoney value={todayTotal} currency={currency} size="md" showPaise={false} />
        <p className="text-caption text-mute">{todaySessions.length} session{todaySessions.length === 1 ? "" : "s"}</p>
      </Group>

      <GroupLabel>Today's sessions</GroupLabel>
      <Group>
        {todaySessions.length === 0 ? (
          <EmptyNote text="No sessions logged yet today." cta="Log a work session" onCta={() => openModal("labourSession")} />
        ) : todaySessions.map((s: any) => (
          <GroupRow key={s.id} className="py-3">
            <div className="flex w-full items-start gap-3">
              <span className="w-14 shrink-0 pt-0.5 text-caption tabular-nums text-mute">
                {new Date(s.time).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-lead font-medium text-ink">{(s.workers || []).join(", ") || "—"}</p>
                {s.customerId && <p className="truncate text-caption text-brand-600">{customerById(s.customerId)?.name || "Unknown customer"}</p>}
                {s.estimateNumber && <p className="text-caption text-mute">{s.estimateNumber}</p>}
                {s.note && <p className="text-caption italic text-mute">{s.note}</p>}
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {s.cementQty > 0 && materialChip("cement", "Cement", s.cementQty * LABOUR_RATES.cement)}
                  {s.sariaQty > 0 && materialChip("saria", "Saria", s.sariaQty * LABOUR_RATES.saria)}
                  {s.baluQty > 0 && materialChip("balu", "Balu", s.baluQty * LABOUR_RATES.balu)}
                  {s.otherIncluded && materialChip("other", s.workType || "Other", Number(s.otherAmount || 0))}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span className="text-lead font-medium tabular-nums text-ink">{inr(s.total, currency)}</span>
                <IconButton label="Delete labour entry" tone="danger" layout="compact" onClick={() => onRemove(s.id)}><TrashIcon size={18} /></IconButton>
              </div>
            </div>
          </GroupRow>
        ))}
      </Group>

      {todayEarnings.length > 0 && (
        <>
          <GroupLabel>Each worker's share today</GroupLabel>
          <Group>
            {todayEarnings.map(([name, amt]) => <DetailRow key={name} label={name}>{inr(amt, currency)}</DetailRow>)}
          </Group>
        </>
      )}

      <GroupLabel right={dayRows.length > 0 ? <span className="tabular-nums">{inr(rangeTotal, currency)}</span> : undefined}>History</GroupLabel>
      <Group className="mb-3 grid grid-cols-2 gap-3 p-3">
        <Field label="From"><TextInput type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></Field>
        <Field label="To"><TextInput type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></Field>
      </Group>
      <Group>
        {dayRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-[15px] text-mute">No sessions in this range.</p>
        ) : dayRows.map((d) => {
          const open = expandedDay === d;
          return (
            <div key={d} className="border-t border-line first:border-t-0">
              <button type="button" aria-expanded={open} onClick={() => setExpandedDay(open ? null : d)}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left transition-colors active:bg-paper">
                <span className="text-[16px] text-ink">{fmtDate(d)}</span>
                <span className="flex items-center gap-2">
                  <span className="text-[16px] tabular-nums text-ink">{inr(byDay[d], currency)}</span>
                  <ChevronDownIcon size={18} className={`text-faint transition-transform ${open ? "rotate-180" : ""}`} />
                </span>
              </button>
              {open && (
                <div className="bg-paper px-4 py-2">
                  {dayEarnings.length === 0 ? (
                    <p className="py-1 text-caption text-mute">No workers recorded for this day.</p>
                  ) : dayEarnings.map(([name, amt]) => (
                    <div key={name} className="flex items-center justify-between py-1.5">
                      <span className="text-[15px] text-mute">{name}</span>
                      <span className="text-[15px] tabular-nums text-ink">{inr(amt, currency)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </Group>
    </div>
  );
}
