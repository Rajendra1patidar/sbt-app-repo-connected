import { fmtMoney, fmtNum } from "./format";
import { notice } from "./confirm";
import type { ContractorTotals } from "../types";

/* ---- Contractor share message/print builders ----
 * `c` here is a ContractorScorecardView aggregate that already carries the
 * correctly-computed points (honoring any category/brand ScoreRules and
 * schemes active on each estimate's own date) — points, cementPoints and
 * sariaPoints — so these builders just read them rather than re-deriving
 * points with the old fixed 1-bag/10kg formula. */

export function buildContractorMessage(name: string, c: ContractorTotals, currency: string, periodLabel: string, mode: "summary" | "full") {
  const points = c.points ?? 0;
  let msg = `*${name} — Contractor Summary*\n${periodLabel}\n\n`;
  msg += `Points: ${fmtNum(points)}\n`;
  msg += `Estimates: ${c.count} · Total: ${fmtMoney(c.total, currency)}\n`;
  if (mode === "full") {
    if (c.cementQty > 0) msg += `Cement: ${fmtNum(c.cementQty)} bags (${fmtNum(c.cementPoints ?? c.cementQty)} pts)\n`;
    if (c.sariaQty > 0) msg += `Saria: ${fmtNum(c.sariaQty)} kg (${fmtNum(c.sariaPoints ?? 0)} pts)\n`;
    const itemRows = Object.values(c.itemMap).sort((a, b) => b.amount - a.amount);
    if (itemRows.length) {
      msg += `\nItems:\n`;
      itemRows.forEach((r) => { msg += `• ${r.name} — ${fmtNum(r.qty)} units — ${fmtMoney(r.amount, currency)}\n`; });
    }
  }
  return msg;
}

export function buildContractorListMessage(names: string[], byContractor: Record<string, ContractorTotals>, currency: string, periodLabel: string, mode: "summary" | "full") {
  let msg = `*Contractor Points — ${periodLabel}*\n\n`;
  names.forEach((name) => {
    const c = byContractor[name];
    const points = c.points ?? 0;
    msg += `${name} — ${fmtNum(points)} pts · ${fmtMoney(c.total, currency)}\n`;
    if (mode === "full") {
      if (c.cementQty > 0) msg += `  Cement: ${fmtNum(c.cementQty)} bags\n`;
      if (c.sariaQty > 0) msg += `  Saria: ${fmtNum(c.sariaQty)} kg\n`;
    }
  });
  return msg;
}

export function capForWhatsApp(msg: string) {
  return msg.length > 1800 ? msg.slice(0, 1750) + "\n…(truncated — use Print for the full list)" : msg;
}

export function printContractorReport(rows: { name: string; c: ContractorTotals }[], periodLabel: string, mode: "summary" | "full", currency: string, heading: string) {
  const rowsHtml = rows.map(({ name, c }) => {
    const points = c.points ?? 0;
    const itemsHtml = mode === "full"
      ? `<tr><td colspan="4" class="sub-row"><div class="sub">${
          [
            c.cementQty > 0 ? `Cement: ${fmtNum(c.cementQty)} bags` : "",
            c.sariaQty > 0 ? `Saria: ${fmtNum(c.sariaQty)} kg` : "",
            ...Object.values(c.itemMap).sort((a, b) => b.amount - a.amount).map((r) => `${r.name}: ${fmtNum(r.qty)} units — ${fmtMoney(r.amount, currency)}`),
          ].filter(Boolean).join("<br/>")
        }</div></td></tr>`
      : "";
    return `<tr><td>${name}</td><td>${c.count}</td><td>${fmtNum(points)}</td><td>${fmtMoney(c.total, currency)}</td></tr>${itemsHtml}`;
  }).join("");

  const w = window.open("", "_blank", "width=800,height=900");
  if (!w) { void notice({ title: "Allow pop-ups to print", message: "Your browser blocked the print window. Allow pop-ups for this site, then try again." }); return; }
  w.document.write(`<!doctype html><html><head><title>${heading}</title><style>
    @page { size: A4; margin: 14mm; }
    body { font-family: Arial, Helvetica, sans-serif; color:#0f172a; }
    h1 { font-size: 16px; margin-bottom:2px; }
    .period { font-size: 11px; color:#64748b; margin-bottom: 14px; }
    table { width:100%; border-collapse: collapse; font-size: 11px; }
    th, td { text-align:left; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
    th { color:#64748b; font-size:10px; text-transform:uppercase; }
    .sub-row td { padding-top:0; border-bottom: 1px solid #e2e8f0; }
    .sub { font-size: 10px; color:#475569; padding: 2px 0 8px 8px; }
  </style></head><body>
    <h1>${heading}</h1>
    <div class="period">${periodLabel}</div>
    <table><thead><tr><th>Contractor</th><th>Estimates</th><th>Points</th><th>Total</th></tr></thead><tbody>${rowsHtml}</tbody></table>
  </body></html>`);
  w.document.close();
  w.focus();
  w.print();
}
