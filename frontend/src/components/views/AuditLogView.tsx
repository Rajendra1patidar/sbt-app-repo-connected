import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { EmptyNote, FilterChips } from "../ui/blocks";
import { Group, GroupLabel, GroupRow, SearchField, StatusChip, type ChipTone } from "../ui/kit";

/* ---- Audit Log ----
 * Read-only view over AuditLog (see backend/models/AuditLog.js): every create/edit/delete recorded across
 * the app, with who did it and when, newest first and grouped by day. Owner-only: the API returns 403 for a
 * staff login, surfaced below as a plain message rather than a crash. Fetches on its own, same pattern as
 * StockAdjustmentHistoryView: this is looked at occasionally, not on every screen load.
 */

const ACTION_CHIP: Record<string, { tone: ChipTone; label: string }> = {
  create: { tone: "gain", label: "Created" },
  update: { tone: "action", label: "Edited" },
  delete: { tone: "risk", label: "Deleted" },
};
const PAGE = 100;

// The day an entry belongs to on this phone's clock, as a sortable key and as a label.
const dayKey = (iso?: string) => {
  if (!iso) return "unknown";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
function dayLabel(key: string) {
  if (key === "unknown") return "Earlier";
  const now = new Date();
  const todayKey = dayKey(now.toISOString());
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (key === todayKey) return "Today";
  if (key === dayKey(y.toISOString())) return "Yesterday";
  const [yy, mm, dd] = key.split("-").map(Number);
  return new Date(yy, mm - 1, dd).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: yy === now.getFullYear() ? undefined : "numeric" });
}
const timeOf = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "");

export function AuditLogView() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState<string>("");
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api.auditLogs
      .list()
      .then((docs: any[]) => { if (!cancelled) setRows(docs); })
      .catch((err: any) => { if (!cancelled) setError(err.message || "Failed to load the audit log"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const filtered = useMemo(() => {
    let out = rows;
    if (actionFilter) out = out.filter((r) => r.action === actionFilter);
    const q = search.trim().toLowerCase();
    if (q) {
      out = out.filter((r) =>
        (r.model || "").toLowerCase().includes(q) ||
        (r.label || "").toLowerCase().includes(q) ||
        (r.actorId?.name || "").toLowerCase().includes(q)
      );
    }
    return out;
  }, [rows, search, actionFilter]);

  // A long log would be thousands of rows: draw the newest 100 and let the person ask for more.
  const visible = filtered.slice(0, shown);
  const days: { key: string; rows: any[] }[] = [];
  visible.forEach((r) => {
    const key = dayKey(r.createdAt);
    const last = days[days.length - 1];
    if (last && last.key === key) last.rows.push(r);
    else days.push({ key, rows: [r] });
  });

  return (
    <div className="px-5 pb-28 md:pb-12">
      <p className="mt-3 px-1 text-caption text-mute">Every record created, edited or deleted across the app, with who did it and when.</p>

      <SearchField className="mt-3 !h-11" value={search} onChange={(v) => { setSearch(v); setShown(PAGE); }} placeholder="Search by record, item or who" ariaLabel="Search the audit log" />
      <FilterChips className="mt-3" ariaLabel="Filter by action" value={actionFilter} onChange={(v) => { setActionFilter(v); setShown(PAGE); }}
        options={[{ value: "", label: "All" }, { value: "create", label: "Created" }, { value: "update", label: "Edited" }, { value: "delete", label: "Deleted" }]} />

      {loading ? (
        <p className="py-10 text-center text-[15px] text-mute">Loading…</p>
      ) : error ? (
        <Group className="mt-4"><p role="alert" className="px-4 py-8 text-center text-[15px] text-bad-600">{error}</p></Group>
      ) : filtered.length === 0 ? (
        <Group className="mt-4"><EmptyNote text={rows.length === 0 ? "No activity recorded yet." : "Nothing matches."} /></Group>
      ) : (
        <>
          {days.map((d) => (
            <div key={d.key}>
              <GroupLabel right={<span>{d.rows.length}</span>}>{dayLabel(d.key)}</GroupLabel>
              <Group>
                {d.rows.map((r) => {
                  const chip = ACTION_CHIP[r.action] || { tone: "neutral" as ChipTone, label: String(r.action || "") };
                  return (
                    <GroupRow key={r.id} className="py-3">
                      <div className="flex w-full min-w-0 items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="break-words text-[16px] font-medium text-ink">{r.model}{r.label ? ` · ${r.label}` : ""}</p>
                          <p className="text-caption text-mute">
                            {r.actorId?.name || "Unknown user"}{r.actorId?.role ? ` (${r.actorId.role})` : ""} · {timeOf(r.createdAt)}
                          </p>
                          {r.changedFields?.length > 0 && <p className="break-words text-caption text-mute">Changed: {r.changedFields.join(", ")}</p>}
                        </div>
                        <StatusChip tone={chip.tone} small className="mt-0.5">{chip.label}</StatusChip>
                      </div>
                    </GroupRow>
                  );
                })}
              </Group>
            </div>
          ))}
          {filtered.length > shown && (
            <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mt-3 h-11 w-full text-[15px] font-medium text-brand-600">
              Show more ({filtered.length - shown} left)
            </button>
          )}
        </>
      )}
    </div>
  );
}
