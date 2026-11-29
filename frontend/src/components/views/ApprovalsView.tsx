import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { fmtDate } from "../../lib/format";
import { inr } from "../../lib/money";
import { EmptyNote } from "../ui/blocks";
import { Group, GroupLabel, GroupRow, PrimaryButton, SecondaryButton, Segmented, StatusChip, type ChipTone } from "../ui/kit";

/* ---- Approvals ----
 * Purchases a staff login submitted above the approval limit (Settings), waiting on the owner.
 * Pending ones come first with Reject / Approve under them; decided ones are a quiet record below. */

const STATUS: Record<string, { tone: ChipTone; label: string }> = {
  pending: { tone: "caution", label: "Pending" },
  approved: { tone: "paid", label: "Approved" },
  rejected: { tone: "overdue", label: "Rejected" },
};

type Tab = "pending" | "all";

export function ApprovalsView({ currency }: { currency: string }) {
  const [approvals, setApprovals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<{ id: string; action: "approve" | "reject" } | null>(null);
  const [tab, setTab] = useState<Tab>("pending");

  useEffect(() => {
    setLoading(true);
    setError("");
    api.approvals
      .list(tab === "pending" ? "pending" : undefined)
      .then(setApprovals)
      // The backend 403s a staff account here: say so plainly, since this screen is owner-only by design.
      .catch((err: any) =>
        setError(err?.status === 403 ? "Only the business owner can review approvals." : err?.message || "Couldn't load approvals"),
      )
      .finally(() => setLoading(false));
  }, [tab]);

  const act = async (id: string, action: "approve" | "reject") => {
    setBusy({ id, action });
    setError("");
    try {
      if (action === "approve") await api.approvals.approve(id);
      else await api.approvals.reject(id);
      setApprovals((list) => list.filter((a) => a.id !== id));
    } catch (err: any) {
      setError(err?.message || "That didn't go through — try again.");
    } finally {
      setBusy(null);
    }
  };

  const waiting = approvals.filter((a) => a.status === "pending");
  const decided = approvals.filter((a) => a.status !== "pending");

  const row = (a: any) => {
    const status = STATUS[a.status] || { tone: "neutral" as ChipTone, label: String(a.status || "") };
    const isBusy = busy?.id === a.id;
    return (
      <GroupRow key={a.id} className="py-3">
        <div className="w-full">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-lead font-medium capitalize text-ink">{a.type}</p>
            <p className="text-caption text-mute">Requested {fmtDate(a.createdAt)}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <p className="text-lead font-medium tabular-nums text-ink">{inr(a.amount, currency)}</p>
            <StatusChip tone={status.tone} small>{status.label}</StatusChip>
          </div>
        </div>
        {a.payload?.notes && <p className="mt-1.5 text-caption italic text-mute">“{a.payload.notes}”</p>}
        {a.status === "pending" ? (
          <div className="mt-3 flex gap-2">
            <SecondaryButton full={false} className="flex-1" disabled={isBusy} onClick={() => act(a.id, "reject")}>
              {isBusy && busy?.action === "reject" ? "Rejecting…" : "Reject"}
            </SecondaryButton>
            <PrimaryButton size="md" full={false} className="flex-1" disabled={isBusy} onClick={() => act(a.id, "approve")}>
              {isBusy && busy?.action === "approve" ? "Approving…" : "Approve"}
            </PrimaryButton>
          </div>
        ) : (
          a.resolvedAt && <p className="mt-1 text-caption text-mute">{status.label} on {fmtDate(a.resolvedAt)}</p>
        )}
        </div>
      </GroupRow>
    );
  };

  return (
    <div className="px-5 pb-28 md:pb-12">
      <div className="mt-3">
        <Segmented ariaLabel="Show approvals" value={tab} onChange={(v) => setTab(v as Tab)}
          options={[{ value: "pending", label: "Pending" }, { value: "all", label: "All" }]} />
      </div>

      {error && <p role="alert" className="mt-3 rounded-control bg-bad-100 px-3 py-2.5 text-[14px] leading-[19px] text-bad-600">{error}</p>}

      {loading ? (
        <Group className="mt-4"><p className="px-4 py-8 text-center text-[15px] text-mute">Loading…</p></Group>
      ) : approvals.length === 0 ? (
        !error && <Group className="mt-4"><EmptyNote text={tab === "pending" ? "Nothing is waiting for your approval." : "No approval requests yet."} /></Group>
      ) : (
        <>
          {waiting.length > 0 && (
            <>
              <GroupLabel right={<span>{waiting.length}</span>}>Waiting for you</GroupLabel>
              <Group>{waiting.map(row)}</Group>
            </>
          )}
          {decided.length > 0 && (
            <>
              <GroupLabel right={<span>{decided.length}</span>}>Decided</GroupLabel>
              <Group>{decided.map(row)}</Group>
            </>
          )}
        </>
      )}
    </div>
  );
}
