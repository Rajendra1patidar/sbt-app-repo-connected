import { useState } from "react";
import { EditIcon, TrashIcon } from "../ui/icons";
import { EmptyNote } from "../ui/blocks";
import { Group, GroupLabel, GroupRow, IconButton, Pill, Sheet, StatusChip, TextButton } from "../ui/kit";
import { FieldModal } from "./FieldModal";
import { qtyText, shortDate } from "../../lib/money";
import { endOfMonth, endOfQuarter, startOfMonth, startOfQuarter } from "../../lib/period";
import { ITEM_CATEGORIES } from "../../lib/constants";

/* ---- Points settings: category base rates + brand bonus / scheme rules ----
 * A rule with no brand is a category's base rate. A rule with a brand is a bonus (or penalty) added on
 * top of that category's base rate, for that one brand only. Either kind can be permanent (no dates)
 * or a dated scheme that only applies inside its window. Rules are grouped by category; a scheme says
 * whether it is live, coming up or over. Deleting goes through the store's Undo toast. */

const toDateInput = (d: any) => (d ? new Date(d).toISOString().slice(0, 10) : "");

// The shop's own calendar day (not UTC), so a scheme flips from "Upcoming" to "Live" at local midnight.
const localToday = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
};

function presetRange(kind: "thisMonth" | "nextMonth" | "thisQuarter") {
  const now = new Date();
  if (kind === "nextMonth") {
    const anchor = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return { startDate: toDateInput(startOfMonth(anchor)), endDate: toDateInput(endOfMonth(anchor)) };
  }
  if (kind === "thisQuarter") return { startDate: toDateInput(startOfQuarter(now)), endDate: toDateInput(endOfQuarter(now)) };
  return { startDate: toDateInput(startOfMonth(now)), endDate: toDateInput(endOfMonth(now)) };
}

function describeRule(r: any) {
  const scope = r.brand ? `${r.category} / ${r.brand}` : `${r.category} (base rate)`;
  const sign = r.brand && Number(r.pointsPerUnit) >= 0 ? "+" : "";
  const rate = `${sign}${qtyText(r.pointsPerUnit)} pt${Number(r.pointsPerUnit) === 1 ? "" : "s"}/unit`;
  const window = r.startDate && r.endDate ? `${shortDate(r.startDate)} – ${shortDate(r.endDate)}` : "Always";
  return { scope, rate, window };
}

function schemeChip(r: any) {
  if (!r.startDate || !r.endDate) return null;
  const now = localToday();
  if (now < toDateInput(r.startDate)) return <StatusChip tone="due" small>Upcoming</StatusChip>;
  if (now > toDateInput(r.endDate)) return <StatusChip tone="neutral" small>Ended</StatusChip>;
  return <StatusChip tone="gain" small>Live</StatusChip>;
}

export function ScoreRulesModal({ scoreRules, items, onSave, onRemove, onClose }: any) {
  const [editing, setEditing] = useState<any | null>(null); // rule being edited, or {} for a new one
  const [formSeed, setFormSeed] = useState<any>({});

  const brandOptions = Array.from(new Set((items || []).map((i: any) => i.brand).filter(Boolean))) as string[];

  const rules = [...(scoreRules || [])].sort((a: any, b: any) => {
    if (a.category !== b.category) return a.category.localeCompare(b.category);
    if (!!a.brand !== !!b.brand) return a.brand ? 1 : -1;
    return (a.brand || "").localeCompare(b.brand || "");
  });
  const byCategory = new Map<string, any[]>();
  rules.forEach((r: any) => byCategory.set(r.category, [...(byCategory.get(r.category) || []), r]));

  const openAdd = (seed: any = {}) => { setFormSeed(seed); setEditing({}); };
  const openEdit = (r: any) => {
    setFormSeed({
      category: r.category,
      appliesTo: r.brand ? "brand" : "category",
      brand: r.brand || "",
      pointsPerUnit: String(r.pointsPerUnit),
      scheduleType: r.startDate ? "scheme" : "always",
      label: r.label || "",
      startDate: toDateInput(r.startDate),
      endDate: toDateInput(r.endDate),
    });
    setEditing(r);
  };

  const handleFormSave = (v: any) => {
    const isScheme = v.scheduleType === "scheme";
    onSave({
      id: editing?.id,
      category: v.category,
      brand: v.appliesTo === "brand" ? (v.brand || "").trim() : "",
      label: isScheme ? (v.label || "").trim() : "",
      pointsPerUnit: Number(v.pointsPerUnit),
      startDate: isScheme ? v.startDate : null,
      endDate: isScheme ? v.endDate : null,
    });
    setEditing(null);
  };

  const ruleRow = (r: any) => {
    const d = describeRule(r);
    return (
      <GroupRow key={r.id} className="min-h-[64px] py-2">
        <div className="flex w-full items-center gap-1">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate text-lead font-medium text-ink">{r.brand || "Base rate"}</p>
              {schemeChip(r)}
            </div>
            <p className="text-caption text-mute">{d.rate} · {d.window}{r.label ? ` · ${r.label}` : ""}</p>
          </div>
          <IconButton label={`Edit ${d.scope}`} layout="compact" onClick={() => openEdit(r)}><EditIcon size={18} /></IconButton>
          <IconButton label={`Delete ${d.scope}`} layout="compact" tone="danger" onClick={() => onRemove(r.id)}><TrashIcon size={18} /></IconButton>
        </div>
      </GroupRow>
    );
  };

  return (
    <>
      <Sheet onClose={onClose} title="Points settings" tall
        trailing={<TextButton tone="quiet" onClick={onClose} className="-mr-1 shrink-0 px-1">Done</TextButton>}>
        <p className="text-[15px] leading-[22px] text-mute">
          Set a category's base points per unit, or a bonus (or penalty) for one brand. A live scheme always beats the permanent rate.
          New rules only count estimates from today onward.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <Pill onClick={() => openAdd({ scheduleType: "always" })}>Add rule</Pill>
          <Pill onClick={() => openAdd({ scheduleType: "scheme", ...presetRange("thisMonth") })}>This month scheme</Pill>
          <Pill onClick={() => openAdd({ scheduleType: "scheme", ...presetRange("nextMonth") })}>Next month scheme</Pill>
          <Pill onClick={() => openAdd({ scheduleType: "scheme", ...presetRange("thisQuarter") })}>This quarter scheme</Pill>
        </div>

        {rules.length === 0 ? (
          <Group className="mt-4">
            <EmptyNote text="No custom rules yet. Cement counts 1 point a bag and Saria 0.1 point a kg until you add one." />
          </Group>
        ) : (
          [...byCategory.entries()].map(([category, list]) => (
            <div key={category}>
              <GroupLabel right={<span>{list.length}</span>}>{category}</GroupLabel>
              <Group>{list.map(ruleRow)}</Group>
            </div>
          ))
        )}
        <div className="h-3" />
      </Sheet>

      {editing && (
        <FieldModal
          title={editing.id ? "Edit points rule" : "Add points rule"}
          fields={[
            { key: "category", label: "Category", type: "select", required: true, options: ITEM_CATEGORIES.map((c: string) => ({ value: c, label: c })) },
            { key: "appliesTo", label: "Applies to", type: "toggle", options: [{ value: "category", label: "Whole category" }, { value: "brand", label: "Specific brand" }] },
            { key: "brand", label: "Brand", type: "datalist", options: brandOptions, placeholder: "e.g. Ultratech", showIf: (v: any) => v.appliesTo === "brand", required: true },
            { key: "pointsPerUnit", label: "Points per unit", type: "number", required: true, placeholder: "e.g. 1.5", helpText: "The exact points value per bag/kg — not a multiplier. For a brand rule this is added on top of the category's base rate." },
            { key: "scheduleType", label: "When", type: "toggle", options: [{ value: "always", label: "Always" }, { value: "scheme", label: "Time-limited scheme" }] },
            { key: "label", label: "Scheme name (optional)", type: "text", placeholder: "e.g. October slow-season boost", showIf: (v: any) => v.scheduleType === "scheme" },
            { key: "startDate", label: "From", type: "date", required: true, showIf: (v: any) => v.scheduleType === "scheme" },
            { key: "endDate", label: "To", type: "date", required: true, showIf: (v: any) => v.scheduleType === "scheme" },
          ]}
          initial={{ appliesTo: "category", scheduleType: "always", ...formSeed }}
          onClose={() => setEditing(null)}
          onSave={handleFormSave}
        />
      )}
    </>
  );
}
