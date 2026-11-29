import { useState } from "react";
import { ActionRow, DetailRow, EmptyNote, StatRow } from "../ui/blocks";
import { ChevronLeftIcon, ChevronRightIcon, ShareIcon } from "../ui/icons";
import { Avatar, Field, Group, GroupLabel, GroupRow, IconButton, SearchField, Segmented, Sheet, TextButton, TextInput } from "../ui/kit";
import { ContractorSharePopup } from "../modals/ContractorSharePopup";
import { FieldModal } from "../modals/FieldModal";
import { ScoreRulesModal } from "../modals/ScoreRulesModal";
import { waLink } from "../../lib/contactLinks";
import { buildContractorListMessage, buildContractorMessage, capForWhatsApp, printContractorReport } from "../../lib/contractorMessages";
import { fmtDate } from "../../lib/format";
import { inr, qtyText } from "../../lib/money";
import { PeriodPreset, getPeriodRange } from "../../lib/period";
import { estimatePoints } from "../../lib/points";

/* ---- Contractor scorecard ----
 * Who brings you business and what points they have earned: pick a period, see the total, then the
 * contractors ranked by what they billed. Tap one for the sheet: phone, points by cement and saria,
 * every estimate in the period, and share or print. Points settings opens the rules sheet. */

export function ContractorScorecardView({ estimates, items, currency, contractors, scoreRules, onSavePhone, onSaveScoreRule, onRemoveScoreRule, showToast }: any) {
  const [openContractor, setOpenContractor] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [preset, setPreset] = useState<PeriodPreset>("month");
  const [anchor, setAnchor] = useState(new Date());
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [sharePopup, setSharePopup] = useState<{ scope: "single" | "all"; name?: string } | null>(null);
  const [editingPhoneFor, setEditingPhoneFor] = useState<string | null>(null);
  const [showRulesModal, setShowRulesModal] = useState(false);

  const phoneByName: Record<string, string> = {};
  (contractors || []).forEach((c: any) => { phoneByName[c.name.trim().toLowerCase()] = c.phone || ""; });
  const phoneFor = (name: string) => phoneByName[name.trim().toLowerCase()] || "";

  const range = getPeriodRange(preset, anchor, customFrom, customTo);
  const shiftPeriod = (dir: number) => {
    setAnchor((a) => {
      const next = new Date(a);
      if (preset === "week") next.setDate(next.getDate() + dir * 7);
      else if (preset === "year") next.setFullYear(next.getFullYear() + dir);
      else next.setMonth(next.getMonth() + dir);
      return next;
    });
  };

  const filteredEstimates = (estimates || []).filter((est: any) => {
    if (!est.date) return false;
    if (!range.from || !range.to) return true;
    const d = new Date(est.date);
    return d >= range.from && d <= range.to;
  });

  const byContractor: Record<string, {
    total: number; count: number; cementQty: number; sariaQty: number; cementPoints: number; sariaPoints: number; points: number;
    itemMap: Record<string, { name: string; qty: number; amount: number }>;
    estimatesList: { id: string; number: string; date: string; total: number; cementQty: number; sariaQty: number; points: number }[];
  }> = {};
  // Maps lowercased name -> the canonical (first-seen) display casing, so
  // "Ramesh" and "ramesh" typed on different estimates land in the same
  // bucket instead of fragmenting into two contractors with split points —
  // matching the case-insensitive nameKey lookup used for phone numbers.
  const canonicalCaseByLower: Record<string, string> = {};
  filteredEstimates.forEach((est: any) => {
    const raw = (est.contractorName || "").trim();
    if (!raw) return;
    const lower = raw.toLowerCase();
    if (!canonicalCaseByLower[lower]) canonicalCaseByLower[lower] = raw;
    const name = canonicalCaseByLower[lower];
    if (!byContractor[name]) byContractor[name] = { total: 0, count: 0, cementQty: 0, sariaQty: 0, cementPoints: 0, sariaPoints: 0, points: 0, itemMap: {}, estimatesList: [] };
    byContractor[name].total += Number(est.total || 0);
    byContractor[name].count += 1;
    (est.lines || []).forEach((ln: any) => {
      const it = items.find((i: any) => i.id === ln.itemId);
      const itemName = it?.name || "Unknown item";
      const qty = Number(ln.qty || 0);
      const amount = qty * Number(ln.rate ?? it?.sellingPrice ?? 0) - Number(ln.discountAmount || 0);
      if (!byContractor[name].itemMap[itemName]) byContractor[name].itemMap[itemName] = { name: itemName, qty: 0, amount: 0 };
      byContractor[name].itemMap[itemName].qty += qty;
      byContractor[name].itemMap[itemName].amount += amount;
    });
    // estimatePoints reads each line's category/brand + this estimate's own
    // date, so it naturally picks up whichever rule (scheme or permanent)
    // was active on that date — no separate cement/saria detection needed here.
    const estPts = estimatePoints(est, items, scoreRules);
    byContractor[name].cementQty += estPts.cementQty;
    byContractor[name].sariaQty += estPts.sariaQty;
    byContractor[name].cementPoints += estPts.cementPoints;
    byContractor[name].sariaPoints += estPts.sariaPoints;
    byContractor[name].points += estPts.points;
    byContractor[name].estimatesList.push({
      id: est.id, number: est.number || "", date: est.date || "",
      total: Number(est.total || 0), cementQty: estPts.cementQty, sariaQty: estPts.sariaQty, points: estPts.points,
    });
  });
  Object.values(byContractor).forEach((c) => c.estimatesList.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));

  const q = search.trim().toLowerCase();
  const contractorNames = Object.keys(byContractor)
    .filter((name) => !q || name.toLowerCase().includes(q))
    .sort((a, b) => byContractor[b].total - byContractor[a].total);

  const overallPoints = Object.values(byContractor).reduce((s, c) => s + c.points, 0);
  const overallCementQty = Object.values(byContractor).reduce((s, c) => s + c.cementQty, 0);
  const overallSariaQty = Object.values(byContractor).reduce((s, c) => s + c.sariaQty, 0);

  const handleShareChoice = (mode: "summary" | "full", channel: "whatsapp" | "print") => {
    if (!sharePopup) return;
    if (sharePopup.scope === "single") {
      const name = sharePopup.name!;
      const c = byContractor[name];
      if (channel === "whatsapp") {
        if (!phoneFor(name)) {
          showToast?.("No phone saved for this contractor — add one first");
          setSharePopup(null);
          return;
        }
        window.open(waLink(phoneFor(name), capForWhatsApp(buildContractorMessage(name, c, currency, range.label, mode))), "_blank");
      } else {
        printContractorReport([{ name, c }], range.label, mode, currency, `${name} — Contractor Report`);
      }
    } else {
      if (channel === "whatsapp") {
        window.open(waLink("", capForWhatsApp(buildContractorListMessage(contractorNames, byContractor, currency, range.label, mode))), "_blank");
      } else {
        printContractorReport(contractorNames.map((name) => ({ name, c: byContractor[name] })), range.label, mode, currency, "Contractor Points Report");
      }
    }
    setSharePopup(null);
  };

  const opened = openContractor ? byContractor[openContractor] : null;
  const ruleCount = (scoreRules || []).length;

  return (
    <div className="px-5 pb-28 md:pb-12">
      <div className="mt-3">
        <Segmented ariaLabel="Period" value={preset} onChange={(v) => setPreset(v as PeriodPreset)}
          options={[{ value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "year", label: "Year" }, { value: "custom", label: "Custom" }]} />
      </div>
      {preset === "custom" ? (
        <Group className="mt-3 grid grid-cols-2 gap-3 p-3">
          <Field label="From"><TextInput type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} /></Field>
          <Field label="To"><TextInput type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} /></Field>
        </Group>
      ) : (
        <div className="mt-1 flex items-center justify-between">
          <IconButton label="Previous period" onClick={() => shiftPeriod(-1)}><ChevronLeftIcon size={20} /></IconButton>
          <span className="text-[16px] font-medium text-ink">{range.label}</span>
          <IconButton label="Next period" onClick={() => shiftPeriod(1)}><ChevronRightIcon size={20} /></IconButton>
        </div>
      )}

      {overallPoints > 0 && (
        <>
          <Group className="mt-3 px-4 py-4">
            <p className="text-caption text-mute">Total contractor points · {range.label}</p>
            <p className="mt-0.5 text-hero-md tabular-nums text-ink">{qtyText(overallPoints)}</p>
          </Group>
          <div className="mt-3">
            <StatRow stats={[
              { label: "Cement", value: `${qtyText(overallCementQty)} bags` },
              { label: "Saria", value: `${qtyText(overallSariaQty)} kg` },
              { label: "Contractors", value: String(Object.keys(byContractor).length) },
            ]} />
          </div>
        </>
      )}

      <Group className="mt-3">
        <GroupRow onClick={() => setShowRulesModal(true)} chevron className="min-h-[56px] py-2">
          <p className="text-[16px] text-ink">Points settings</p>
          <p className="text-caption text-mute">{ruleCount > 0 ? `${ruleCount} custom rule${ruleCount === 1 ? "" : "s"}` : "Cement 1 point a bag, Saria 0.1 point a kg"}</p>
        </GroupRow>
      </Group>

      {Object.keys(byContractor).length > 0 && (
        <SearchField className="mt-4 !h-11" value={search} onChange={setSearch} placeholder="Search contractors" />
      )}

      {contractorNames.length === 0 ? (
        <Group className="mt-4">
          <EmptyNote text={q ? `No contractors match “${search}”.` : "No estimates with a contractor name fall in this period."} />
        </Group>
      ) : (
        <>
          <GroupLabel right={<span>{contractorNames.length}</span>}>By amount billed</GroupLabel>
          <Group>
            {contractorNames.map((name) => {
              const c = byContractor[name];
              return (
                <GroupRow key={name} onClick={() => setOpenContractor(name)} chevron className="min-h-[64px] py-2.5">
                  <div className="flex items-center gap-3">
                    <Avatar name={name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-lead font-medium text-ink">{name}</p>
                      <p className="truncate text-caption text-mute">{c.count} estimate{c.count !== 1 ? "s" : ""} · {inr(c.total, currency)}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-lead font-medium tabular-nums text-ink">{qtyText(c.points)}</p>
                      <p className="text-caption text-mute">points</p>
                    </div>
                  </div>
                </GroupRow>
              );
            })}
          </Group>
          <Group className="mt-3">
            <ActionRow icon={<ShareIcon size={20} />} label="Share or print this list" onClick={() => setSharePopup({ scope: "all" })} />
          </Group>
        </>
      )}

      {openContractor && opened && (
        <ContractorSheet
          name={openContractor} c={opened} phone={phoneFor(openContractor)} currency={currency} rangeLabel={range.label}
          onClose={() => setOpenContractor(null)}
          onEditPhone={() => setEditingPhoneFor(openContractor)}
          onShare={() => setSharePopup({ scope: "single", name: openContractor })}
        />
      )}

      {editingPhoneFor && (
        <FieldModal
          title={`${editingPhoneFor} — phone number`}
          fields={[{ key: "phone", label: "Phone number", type: "tel", placeholder: "e.g. 9876543210" }]}
          initial={{ phone: phoneFor(editingPhoneFor) }}
          onClose={() => setEditingPhoneFor(null)}
          onSave={(v: any) => { onSavePhone(editingPhoneFor, v.phone || ""); setEditingPhoneFor(null); }}
        />
      )}

      {sharePopup && (
        <ContractorSharePopup
          title={sharePopup.scope === "single" ? sharePopup.name! : `${contractorNames.length} contractors`}
          onFormat={handleShareChoice}
          onCancel={() => setSharePopup(null)}
        />
      )}

      {showRulesModal && (
        <ScoreRulesModal
          scoreRules={scoreRules}
          items={items}
          onSave={onSaveScoreRule}
          onRemove={onRemoveScoreRule}
          onClose={() => setShowRulesModal(false)}
        />
      )}
    </div>
  );
}

/** One contractor in the chosen period: phone, points by material, each estimate, share or print. */
function ContractorSheet({ name, c, phone, currency, rangeLabel, onClose, onEditPhone, onShare }: any) {
  const longName = name.length > 22;
  return (
    <Sheet onClose={onClose} label={`Contractor ${name}`}
      title={<span className={longName ? "block whitespace-normal text-[22px] leading-7" : undefined}>{name}</span>}
      trailing={<TextButton tone="quiet" onClick={onClose} className="-mr-1 shrink-0 px-1">Done</TextButton>}>
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-caption text-mute">Points · {rangeLabel}</p>
          <p className="text-hero-sm tabular-nums text-ink">{qtyText(c.points)}</p>
        </div>
        <div className="text-right">
          <p className="text-caption text-mute">Billed</p>
          <p className="text-lead font-medium tabular-nums text-ink">{inr(c.total, currency)}</p>
        </div>
      </div>

      <Group className="mt-4">
        <GroupRow onClick={onEditPhone} className="min-h-[52px]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[16px] text-mute">Phone</span>
            <span className="flex min-w-0 items-center gap-3">
              <span className="truncate text-[16px] tabular-nums text-ink">{phone || "Not saved"}</span>
              <span className="shrink-0 text-[15px] font-medium text-brand-600">{phone ? "Edit" : "Add"}</span>
            </span>
          </div>
        </GroupRow>
      </Group>

      <GroupLabel>Points</GroupLabel>
      <Group>
        {c.cementQty > 0 || c.sariaQty > 0 ? (
          <>
            {c.cementQty > 0 && <DetailRow label={`Cement · ${qtyText(c.cementQty)} bag${c.cementQty !== 1 ? "s" : ""}`}>{qtyText(c.cementPoints)} pts</DetailRow>}
            {c.sariaQty > 0 && <DetailRow label={`Saria · ${qtyText(c.sariaQty)} kg`}>{qtyText(c.sariaPoints)} pts</DetailRow>}
            <DetailRow label="Total points">{qtyText(c.points)} pts</DetailRow>
          </>
        ) : (
          <p className="px-4 py-5 text-[15px] text-mute">No cement or saria on this contractor's estimates in this period.</p>
        )}
      </Group>

      <GroupLabel right={<span>{c.estimatesList.length}</span>}>Estimates in this period</GroupLabel>
      <Group>
        {c.estimatesList.map((e: any) => (
          <GroupRow key={e.id} className="min-h-[56px] py-2">
            <div className="flex w-full items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-[16px] font-medium text-ink">{e.number || "Estimate"}</p>
                <p className="truncate text-caption text-mute">{fmtDate(e.date)} · {inr(e.total, currency)}</p>
              </div>
              <span className={`shrink-0 text-[15px] tabular-nums ${e.points > 0 ? "font-medium text-ink" : "text-mute"}`}>{qtyText(e.points)} pts</span>
            </div>
          </GroupRow>
        ))}
      </Group>

      <Group className="mt-4">
        <ActionRow icon={<ShareIcon size={20} />} label="Share or print" onClick={onShare} />
      </Group>
      <div className="h-3" />
    </Sheet>
  );
}
