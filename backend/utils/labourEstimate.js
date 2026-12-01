/**
 * Labour sessions pulled from an estimate: how much cement / saria the estimate carries, how much
 * earlier sessions already logged against it, and what is left. Used by the labour-session
 * controller so the same estimate can never be paid out for more than it holds, even if two
 * phones log it at once. (The app mirrors this in frontend/src/lib/labourEstimate.ts.)
 */

// Saria is weighed in kg on an estimate but paid per unit in Labour. Keep in step with
// SARIA_KG_PER_BUNDLE in frontend/src/lib/constants.ts.
const SARIA_KG_PER_UNIT = 81;

// Saria units are fractional (200 kg = 2.47 units), so allow a hair of slack for rounding.
const UNIT_TOLERANCE = 0.05;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Totals an estimate carries. `categoryOf(itemId)` returns the item's category ("Cement", "Saria", …). */
function estimateMaterials(doc, categoryOf) {
  let cement = 0;
  let sariaKg = 0;
  (doc.lines || []).forEach((ln) => {
    const cat = categoryOf(String(ln.itemId));
    if (cat === "Cement") cement += Number(ln.qty || 0);
    if (cat === "Saria") sariaKg += Number(ln.qty || 0);
  });
  return { cement, sariaKg, sariaUnits: sariaKg ? round2(sariaKg / SARIA_KG_PER_UNIT) : 0 };
}

/** What earlier sessions already logged against this estimate. */
function loggedAgainst(sessions) {
  return (sessions || []).reduce(
    (acc, s) => ({ cement: acc.cement + Number(s.cementQty || 0), saria: acc.saria + Number(s.sariaQty || 0) }),
    { cement: 0, saria: 0 }
  );
}

/** Returns null when the request fits within what is left, otherwise a message saying what is wrong. */
function overLogMessage(materials, logged, request) {
  const cementLeft = Math.max(0, materials.cement - logged.cement);
  const sariaLeft = Math.max(0, materials.sariaUnits - logged.saria);
  if (Number(request.cementQty || 0) > cementLeft + UNIT_TOLERANCE) {
    return `Only ${round2(cementLeft)} bag(s) of cement are left to log on this estimate.`;
  }
  if (Number(request.sariaQty || 0) > sariaLeft + UNIT_TOLERANCE) {
    return `Only ${round2(sariaLeft)} unit(s) of saria are left to log on this estimate.`;
  }
  return null;
}

module.exports = { SARIA_KG_PER_UNIT, UNIT_TOLERANCE, round2, estimateMaterials, loggedAgainst, overLogMessage };
