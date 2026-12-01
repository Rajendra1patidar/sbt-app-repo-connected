import { useMemo, useState } from "react";
import { EmptyState } from "../common/UIPrimitives";
import { DetailRow } from "../ui/blocks";
import { ChevronDownIcon, SearchIcon } from "../ui/icons";
import { Group, GroupLabel, GroupRow, InsightNote, LargeTitle, PrimaryButton, RoundButton, SearchField, SecondaryButton, Segmented, Sheet, StatusChip, cx, type ChipTone } from "../ui/kit";
import { NAV, NAV_BLURB, TABS } from "../../lib/constants";
import { inr, inrCompact, inrRate, qtyText, unitLabel } from "../../lib/money";
import { COVER_WINDOW_DAYS, computeCover, groupByCategory, type CoverRow, type CoverTier } from "../../lib/stockCover";

/* ---- Stock ----
 * What is running short, and how long the rest will last, as a list you can read. Every row says what the
 * item is, how much is on hand and how many days that covers: a colour dot with words (never colour alone),
 * plus a short bar when a sales pace is known. Colour is days of cover (14+ blue, 7 to 14 yellow, 5 to 7
 * orange, under 5 red).
 * "Needs attention" comes first, most urgent on top. Below it, all stock by category (or by godown), folded
 * so it never becomes a wall; By value ranks where the money is sitting. Tap a row for the number, the
 * reorder suggestion and the actions. Search narrows whatever view is open. */

const TIER_COLOR: Record<CoverTier, string> = { ok: "rgb(var(--c-brand-400))", watch: "#F1C21B", soon: "#FF832B", now: "#DA1E28" };
// The quiet band behind a By value row, so the bars read as a chart without fighting the text on top.
const VALUE_TINT: Record<CoverTier, string> = { ok: "rgb(var(--c-brand-100) / 0.7)", watch: "rgb(241 194 27 / 0.22)", soon: "rgb(255 131 43 / 0.2)", now: "rgb(218 30 40 / 0.14)" };
const QTY_TONE: Record<CoverTier, string> = { now: "text-bad-600", soon: "text-warn-700", watch: "text-ink", ok: "text-ink" };
const URGENCY: Record<CoverTier, number> = { now: 0, soon: 1, watch: 2, ok: 3 };

const ATTENTION_CAP = 8;
const GROUP_CAP = 40;
const VALUE_CAP = 12;

// An item with nothing on hand is out, whatever its pace says (a weight item at 0 kg can still hold pieces).
const tierOf = (r: CoverRow): CoverTier => (r.stock <= 0 ? "now" : r.tier);
// Something worth saying about it: a pace, a low level, or nothing left. Otherwise the row stays one quiet line.
const isKnown = (r: CoverRow) => r.days != null || r.low || r.stock <= 0;
// "bags" in a sentence ("order 40 bags"); the quantity column keeps the compact "40 bag" the Items screen uses.
const units = (r: CoverRow, n: number) => unitLabel({ unit: r.unit }, n);

const byName = (a: CoverRow, b: CoverRow) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
// In a group: by urgency, then what has a measured cover (soonest out first), then the rest by name.
const byUrgencyThenName = (a: CoverRow, b: CoverRow) => URGENCY[tierOf(a)] - URGENCY[tierOf(b)] || (a.days ?? 999) - (b.days ?? 999) || byName(a, b);
// Of what is running short, the one that costs the most for every day it is out comes first.
const byUrgency = (a: CoverRow, b: CoverRow) => URGENCY[tierOf(a)] - URGENCY[tierOf(b)] || b.dailyValue - a.dailyValue || (a.days ?? 999) - (b.days ?? 999) || byName(a, b);

/** How long it lasts, in words that follow a comma: "3 days of cover", "low on stock". */
function coverPhrase(r: CoverRow): string {
  if (r.stock <= 0) return "out of stock";
  if (r.days == null) return r.low ? "low on stock" : "few recent sales";
  if (r.days <= 0) return "less than a day of cover";
  return `${r.days} day${r.days === 1 ? "" : "s"} of cover`;
}
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function statusOf(r: CoverRow): { tone: ChipTone; label: string } {
  if (r.stock <= 0) return { tone: "risk", label: "Out of stock" };
  if (r.days == null) return r.low ? { tone: "risk", label: "Low" } : { tone: "neutral", label: "Few recent sales" };
  if (r.tier === "now") return { tone: "risk", label: "Order now" };
  if (r.tier === "soon") return { tone: "caution", label: "Running short" };
  if (r.tier === "watch") return { tone: "neutral", label: "Getting low" };
  return { tone: "paid", label: "Well covered" };
}

/* ---- one row ---- */

function StockRow({ row, right, caption, rightTone = true, valueShare, onOpen }: {
  row: CoverRow; right: string; caption?: string; rightTone?: boolean; valueShare?: number; onOpen: () => void;
}) {
  const tier = tierOf(row);
  // The bar runs the full width of the row, so every bar has the same track and they can be compared.
  // A full bar is a month of cover, the same month the pace is measured over.
  const bar = valueShare == null && row.days != null ? Math.min(100, Math.max(4, (Math.max(0, row.days) / COVER_WINDOW_DAYS) * 100)) : null;
  return (
    <GroupRow onClick={onOpen} ariaLabel={caption ? `${row.name}, ${right}, ${caption}` : `${row.name}, ${right}`}
      className={cx("relative overflow-hidden", caption ? "min-h-[64px] py-2.5" : "min-h-[52px] py-3")}>
      {valueShare != null && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0" style={{ width: `${Math.max(3, valueShare * 100)}%`, background: VALUE_TINT[tier] }} />
      )}
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 break-words text-lead font-medium text-ink">{row.name}</p>
            {caption && (
              <p className="flex items-center gap-1.5 text-caption text-mute">
                {isKnown(row) && <i aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: TIER_COLOR[tier] }} />}
                <span className="min-w-0 truncate">{caption}</span>
              </p>
            )}
          </div>
          <p className={cx("shrink-0 text-right text-lead font-medium tabular-nums", rightTone ? QTY_TONE[tier] : "text-ink")}>{right}</p>
        </div>
        {bar != null && (
          <div aria-hidden="true" className="mt-2 h-1 overflow-hidden rounded-full bg-fill">
            <div className="h-full rounded-full" style={{ width: `${bar}%`, background: TIER_COLOR[tier] }} />
          </div>
        )}
      </div>
    </GroupRow>
  );
}

/* ---- one item, opened: the number, the suggestion, the actions ---- */

function StockSheet({ row, godowns, currency, openModal, onClose }: { row: CoverRow; godowns: any[]; currency: string; openModal: (type: string, payload?: any) => void; onClose: () => void }) {
  const multi = (godowns || []).length > 1;
  const main = row.holdings.find((h) => h.id === row.mainGodownId) || row.holdings[0];
  const donor = row.holdings.filter((h) => h.id !== main?.id)[0];
  const status = statusOf(row);
  const unknown = row.days == null;

  const hero = row.stock <= 0 ? "Out" : unknown ? `${qtyText(row.stock)} ${row.unit}` : row.days! <= 0 ? "Under a day" : `${row.days} day${row.days === 1 ? "" : "s"}`;
  const sub = row.stock <= 0 ? "of stock"
    : unknown ? (row.low ? "in stock, below the level you set for this item" : "in stock, not enough recent sales to measure cover")
    : `of cover at about ${qtyText(row.perDay || 0)} ${units(row, row.perDay || 0)} a day`;
  const suggestion = row.suggestQty > 0
    ? `Order ${qtyText(row.suggestQty)} ${units(row, row.suggestQty)}${row.vendorName ? ` from ${row.vendorName}` : ""}.${row.lastRate ? ` Last price ${inrRate(row.lastRate, currency)} a ${row.unit}.` : ""}`
    : null;
  // Move enough to cover two weeks at the main godown, never more than the other godown holds.
  const need = row.perDay && main ? Math.ceil(row.perDay * 14 - main.qty) : 0;
  const moveQty = donor && need > 0 ? Math.min(Math.floor(donor.qty), need) : undefined;
  const act = (fn: () => void) => () => { onClose(); fn(); };
  const calm = row.stock <= 0 || row.low ? "Create a purchase to restock."
    : unknown ? "Sell a few more and a pace will show here." : "Plenty of cover. Nothing to order yet.";

  const buy = (
    <PrimaryButton size={donor && multi ? "md" : "lg"} full={!(donor && multi)} className={donor && multi ? "flex-1" : undefined}
      onClick={act(() => openModal("order", { itemId: row.id, qty: row.suggestQty || undefined, vendorId: row.vendorId, rate: row.lastRate }))}>
      Create purchase
    </PrimaryButton>
  );

  return (
    <Sheet onClose={onClose} label={`Stock of ${row.name}`}
      footer={donor && multi ? (
        <div className="flex gap-2">
          {buy}
          <SecondaryButton full={false} className="flex-1 !leading-tight" onClick={act(() => openModal("stockTransfer", { itemId: row.id, fromGodownId: donor.id, toGodownId: main?.id, qty: moveQty }))}>
            Move from {donor.name}
          </SecondaryButton>
        </div>
      ) : buy}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-section text-ink">{row.name}</h2>
          <p className="mt-0.5 text-[15px] text-mute">{row.category}</p>
        </div>
        <StatusChip tone={status.tone} className="mt-1">{status.label}</StatusChip>
      </div>

      <p className="mt-4 text-hero-md tabular-nums text-ink">{hero}</p>
      <p className="text-caption text-mute">{sub}</p>

      {suggestion ? (
        <InsightNote className="mt-3">{suggestion}</InsightNote>
      ) : (
        <p className="mt-3 text-[15px] text-mute">{calm}</p>
      )}

      <Group className="mt-4">
        <DetailRow label="On hand">{qtyText(row.stock)} {row.unit}</DetailRow>
        <DetailRow label="Stock value">{inr(row.value, currency)}</DetailRow>
        {row.lastRate ? <DetailRow label="Last price">{inrRate(row.lastRate, currency)} a {row.unit}</DetailRow> : null}
      </Group>

      {multi && row.holdings.length > 0 && (
        <>
          <GroupLabel>By godown</GroupLabel>
          <Group>
            {row.holdings.map((h) => <DetailRow key={h.id} label={h.name}>{qtyText(h.qty)} {row.unit}</DetailRow>)}
          </Group>
        </>
      )}
      <div className="h-3" />
    </Sheet>
  );
}

/* ---- the screen ---- */

export function StockHealthView({ items, estimates, purchases, vendors, godowns, reorderSuggestions, currency, openModal, go, onSearch }: any) {
  const [mode, setMode] = useState<"cover" | "godown" | "value">("cover");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [uncapped, setUncapped] = useState<Record<string, boolean>>({});

  const cover = useMemo(() => computeCover({ items, estimates, purchases, vendors, godowns, reorderSuggestions }), [items, estimates, purchases, vendors, godowns, reorderSuggestions]);
  const totalValue = useMemo(() => cover.reduce((s, r) => s + r.value, 0), [cover]);

  // One filter at the top, so every view below narrows the same way.
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => (q ? cover.filter((r) => r.name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q)) : cover), [cover, q]);

  const attention = useMemo(() => rows.filter((r) => tierOf(r) !== "ok").sort(byUrgency), [rows]);
  const byCategory = useMemo(() => groupByCategory(rows).map((g) => ({ ...g, rows: [...g.rows].sort(byUrgencyThenName) })), [rows]);
  const byGodown = useMemo(() => (godowns || []).map((g: any) => {
    const id = String(g.id);
    const list = rows.filter((r) => r.holdings.some((h) => h.id === id)).sort(byUrgencyThenName);
    const qtyAt = (r: CoverRow) => r.holdings.find((h) => h.id === id)?.qty ?? 0;
    // What is held here, valued at the purchase price: the item's share that sits in this godown.
    const value = list.reduce((s, r) => s + (r.stock > 0 ? r.value * (qtyAt(r) / r.stock) : 0), 0);
    return { key: id, label: g.name as string, rows: list, qtyAt, value };
  }).filter((g: any) => g.rows.length > 0), [rows, godowns]);
  const byValue = useMemo(() => rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value), [rows]);

  const openRow = openId ? cover.find((r) => r.id === openId) || null : null;
  const members = TABS.find((t) => t.id === "stock")!.members.map((id) => NAV.find((n) => n.id === id)).filter(Boolean) as any[];

  const open = (id: string) => () => setOpenId(id);
  const qtyLine = (r: CoverRow, qty = r.stock) => `${qtyText(qty)} ${r.unit}`;

  // The first group opens, the rest fold, so the screen is an index you can open, not a wall. Searching opens them all.
  const isFolded = (key: string, index: number) => (folded[key] !== undefined ? folded[key] : !q && index > 0);
  const showAll = (key: string, total: number, cap: number) => !uncapped[key] && total > cap && (
    <button type="button" onClick={() => setUncapped({ ...uncapped, [key]: true })} className="mt-1 h-11 w-full text-[15px] font-medium text-brand-600">Show all {total} items</button>
  );

  const section = (key: string, label: string, list: CoverRow[], qtyOf: (r: CoverRow) => number, value: number, index: number, inTotal = false) => {
    const shut = isFolded(key, index);
    return (
      <div key={key}>
        <button type="button" aria-expanded={!shut} onClick={() => setFolded({ ...folded, [key]: !shut })}
          className="mt-1 flex min-h-[44px] w-full items-center justify-between gap-3 px-1 text-left text-caption text-mute">
          <span className="inline-flex min-w-0 items-center gap-1">
            <ChevronDownIcon size={14} className={cx("shrink-0 transition-transform", shut && "-rotate-90")} />
            <span className="truncate">{label}</span> <span className="shrink-0 text-faint">· {list.length}</span>
          </span>
          <span className="shrink-0 tabular-nums">{inrCompact(value, currency)}</span>
        </button>
        {!shut && (
          <>
            <Group>
              {(uncapped[key] ? list : list.slice(0, GROUP_CAP)).map((r) => (
                <StockRow key={r.id} row={r} right={qtyLine(r, qtyOf(r))} caption={isKnown(r) ? `${sentence(coverPhrase(r))}${inTotal && r.days != null && r.days > 0 ? " in total" : ""}` : undefined} onOpen={open(r.id)} />
              ))}
            </Group>
            {showAll(key, list.length, GROUP_CAP)}
          </>
        )}
      </div>
    );
  };

  const nothing = <Group className="mt-3"><p className="px-4 py-8 text-center text-[15px] text-mute">No items match “{query.trim()}”.</p></Group>;

  return (
    <div className="px-5 pb-28 md:pb-12">
      <LargeTitle title="Stock"
        subtitle={cover.length > 0 ? `${cover.length} item${cover.length === 1 ? "" : "s"}, ${inrCompact(totalValue, currency)} in stock at cost` : undefined}
        right={<RoundButton label="Search" onClick={onSearch}><SearchIcon size={22} /></RoundButton>} />

      {cover.length === 0 ? (
        <Group className="mt-4"><EmptyState text="Add items to see how long your stock will last." cta="New item" onCta={() => openModal("item")} /></Group>
      ) : (
        <>
          <div className="mt-3.5">
            <Segmented ariaLabel="Stock view" options={[{ value: "cover", label: "By cover" }, { value: "godown", label: "By godown" }, { value: "value", label: "By value" }]} value={mode} onChange={(v) => setMode(v as any)} />
          </div>
          <SearchField className="mt-3 !h-11" value={query} onChange={setQuery} placeholder="Find an item" ariaLabel="Find an item in stock" />

          {rows.length === 0 && nothing}

          {rows.length > 0 && mode === "cover" && (
            <>
              {(!q || attention.length > 0) && (
                <>
                  <GroupLabel className="mt-5" right={attention.length > 0 ? <span className="tabular-nums">{attention.length} item{attention.length === 1 ? "" : "s"}</span> : undefined}>Needs attention</GroupLabel>
                  {attention.length > 0 ? (
                    <>
                      <Group>
                        {(uncapped.attention ? attention : attention.slice(0, ATTENTION_CAP)).map((r) => {
                          const order = r.suggestQty > 0 ? `, order ${qtyText(r.suggestQty)} ${units(r, r.suggestQty)}` : "";
                          return <StockRow key={r.id} row={r} right={qtyLine(r)} caption={`${sentence(coverPhrase(r))}${order}`} onOpen={open(r.id)} />;
                        })}
                      </Group>
                      {showAll("attention", attention.length, ATTENTION_CAP)}
                    </>
                  ) : (
                    <Group><p className="px-4 py-5 text-[15px] text-mute">Nothing is running short. Items that are low, or have under 14 days of cover, show up here.</p></Group>
                  )}
                </>
              )}
              <GroupLabel className="mt-6" right={q ? <span className="tabular-nums">{rows.length} item{rows.length === 1 ? "" : "s"}</span> : undefined}>{q ? "Results" : "All stock"}</GroupLabel>
              {byCategory.map((g, i) => section(`cover:${g.label}`, g.label, g.rows, (r) => r.stock, g.rows.reduce((s, r) => s + r.value, 0), i))}
            </>
          )}

          {rows.length > 0 && mode === "godown" && (
            byGodown.length > 0
              ? <div className="mt-3">{byGodown.map((g: any, i: number) => section(`godown:${g.key}`, g.label, g.rows, g.qtyAt, g.value, i, (godowns || []).length > 1))}</div>
              : <Group className="mt-3"><p className="px-4 py-8 text-center text-[15px] text-mute">Stock isn't split across godowns yet.</p></Group>
          )}

          {rows.length > 0 && mode === "value" && (
            byValue.length > 0 ? (
              <>
                <GroupLabel className="mt-5">Most money in stock</GroupLabel>
                <Group>
                  {(uncapped.value ? byValue : byValue.slice(0, VALUE_CAP)).map((r) => {
                    const phrase = isKnown(r) ? `, ${coverPhrase(r)}` : "";
                    return <StockRow key={r.id} row={r} right={inr(r.value, currency)} rightTone={false} valueShare={r.value / (byValue[0]?.value || 1)} caption={`${qtyLine(r)}${phrase}`} onOpen={open(r.id)} />;
                  })}
                </Group>
                {showAll("value", byValue.length, VALUE_CAP)}
                <p className="px-1 pt-2 text-micro text-mute">Bars show the value of stock on hand. Total at purchase price, {inr(totalValue, currency)}.</p>
              </>
            ) : (
              <Group className="mt-3"><p className="px-4 py-8 text-center text-[15px] text-mute">Stock value shows here once your items have a purchase price.</p></Group>
            )
          )}
        </>
      )}

      <GroupLabel className="mt-6">More in Stock</GroupLabel>
      <Group>
        {members.map((n) => (
          <GroupRow key={n.id} onClick={() => go(n.id)} chevron className="min-h-[60px] py-2">
            <p className="text-[16px] text-ink">{n.label}</p>
            <p className="text-micro text-mute">{NAV_BLURB[n.id]}</p>
          </GroupRow>
        ))}
      </Group>

      {openRow && <StockSheet row={openRow} godowns={godowns} currency={currency} openModal={openModal} onClose={() => setOpenId(null)} />}
    </div>
  );
}
