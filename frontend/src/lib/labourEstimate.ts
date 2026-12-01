import { SARIA_KG_PER_BUNDLE } from "./constants";
import { round2 } from "./format";

/* ---- Labour sessions and today's estimates ----
 * Pure maths, no React: what an estimate carries (cement bags, saria kg → units), what earlier work
 * sessions already logged against it, and what is left. The Log-a-work-session sheet uses this to
 * list only estimates that still have work to log, and to fill the quantities. The backend repeats
 * the same check in utils/labourEstimate.js so an estimate can never be paid for twice. */

/** Saria units are fractional (200 kg = 2.47 units), so allow a hair of slack for rounding. */
export const UNIT_TOLERANCE = 0.05;

export type EstimateLabourState = "ready" | "part" | "done";

export interface EstimateLabourStatus {
  doc: any;
  total: { cement: number; sariaKg: number; saria: number };
  logged: { cement: number; saria: number };
  left: { cement: number; saria: number };
  state: EstimateLabourState;
}

export const sariaKgToUnits = (kg: number) => (kg ? round2(kg / SARIA_KG_PER_BUNDLE) : 0);

/** How much of one estimate is still to be logged. `categoryOf(itemId)` gives an item's category. */
export function estimateLabourStatus(doc: any, sessions: any[], categoryOf: (itemId: string) => string | undefined): EstimateLabourStatus {
  let cement = 0;
  let sariaKg = 0;
  (doc.lines || []).forEach((ln: any) => {
    const cat = categoryOf(ln.itemId);
    if (cat === "Cement") cement += Number(ln.qty || 0);
    if (cat === "Saria") sariaKg += Number(ln.qty || 0);
  });
  const saria = sariaKgToUnits(sariaKg);

  let loggedCement = 0;
  let loggedSaria = 0;
  (sessions || []).forEach((s: any) => {
    if (!s.estimateId || String(s.estimateId) !== String(doc.id)) return;
    loggedCement += Number(s.cementQty || 0);
    loggedSaria += Number(s.sariaQty || 0);
  });

  // Anything under the tolerance counts as nothing left, so 2.47 logged against 2.47 is "done".
  const leftOf = (total: number, logged: number) => {
    const l = round2(Math.max(0, total - logged));
    return l <= UNIT_TOLERANCE ? 0 : l;
  };
  const left = { cement: leftOf(cement, loggedCement), saria: leftOf(saria, loggedSaria) };
  const state: EstimateLabourState = left.cement === 0 && left.saria === 0 ? "done" : loggedCement > 0 || loggedSaria > 0 ? "part" : "ready";

  return {
    doc,
    total: { cement, sariaKg, saria },
    logged: { cement: round2(loggedCement), saria: round2(loggedSaria) },
    left,
    state,
  };
}

/** Today's estimates that carry cement or saria and still have some of it to log. Fully logged ones are left out. */
export function openEstimatesForLabour(
  estimates: any[], sessions: any[], categoryOf: (itemId: string) => string | undefined, dateStr: string,
): EstimateLabourStatus[] {
  return (estimates || [])
    .filter((doc: any) => !doc.deleted && (doc.date || "") === dateStr)
    .map((doc: any) => estimateLabourStatus(doc, sessions, categoryOf))
    .filter((st) => (st.total.cement > 0 || st.total.saria > 0) && st.state !== "done")
    .sort((a, b) => String(a.doc.number || "").localeCompare(String(b.doc.number || ""), undefined, { numeric: true }));
}

const trim = (n: number) => String(round2(n));

/** The lines shown on an estimate card, e.g. "Cement 10 bags · Saria 200 kg = 2.47 units" or "Cement 40 bags · 15 already logged → 25 left". */
export function estimateSummaryLines(st: EstimateLabourStatus): string[] {
  const parts: string[] = [];
  // A material that is already fully logged has nothing left to show on a part-done card.
  if (st.total.cement > 0 && st.left.cement > 0) {
    parts.push(st.logged.cement > 0
      ? `Cement ${trim(st.total.cement)} bags · ${trim(st.logged.cement)} already logged → ${trim(st.left.cement)} left`
      : `Cement ${trim(st.total.cement)} bags`);
  }
  if (st.total.saria > 0 && st.left.saria > 0) {
    parts.push(st.logged.saria > 0
      ? `Saria ${trim(st.total.sariaKg)} kg = ${trim(st.total.saria)} units · ${trim(st.logged.saria)} already logged → ${trim(st.left.saria)} left`
      : `Saria ${trim(st.total.sariaKg)} kg = ${trim(st.total.saria)} units`);
  }
  // Part-done cards need a line each; untouched ones fit on one.
  return st.state === "part" ? parts : [parts.join(" · ")];
}

/** Over the limit? Returns a short message to show under the box, or "" when the quantity fits. */
export function overLimitMessage(kind: "cement" | "saria", qty: number, left: number): string {
  if (!(qty > left + UNIT_TOLERANCE)) return "";
  const what = kind === "cement" ? "bags" : "units";
  return left > 0 ? `Only ${trim(left)} ${what} left on this estimate` : `Nothing left to log on this estimate`;
}
