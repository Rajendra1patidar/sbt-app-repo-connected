import { useEffect, useState } from "react";
import { ArrowDownToLine } from "lucide-react";
import { MessageIcon, WhatsAppIcon } from "../ui/icons";
import { Sheet, TextButton } from "../ui/kit";
import { smsLink, waLink } from "../../lib/contactLinks";
import { fmtDate, fmtMoney, fmtNum } from "../../lib/format";
import { drawQr, encodeQr, upiPayLink } from "../../lib/qr";

/* ---- InvoiceShareModal ----
 * The bill as an image (drawn on a canvas, below) with one-tap WhatsApp, SMS and download. A sheet like
 * every other task. The drawing code is unchanged: only the frame around the picture is new. */

export function InvoiceShareModal({ invoice, customer, items, settings, payment, onClose }: any) {
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const isOverdue = invoice.status === "Due" && invoice.dueDate && new Date(invoice.dueDate) < new Date();
  const statusColor = invoice.status === "Paid" ? "#10b981" : invoice.status === "Partially Paid" ? "#0284c7" : invoice.status === "Accepted" ? "#2563eb" : isOverdue ? "#e11d48" : "#d97706";

  // Short status text matching the printed slip ("Due" / "Paid" / "Overdue" ...), title-cased
  const compactStatusLabel = invoice.isAdvanceBooking
    ? "Advance Booked"
    : invoice.status === "Paid" ? "Paid"
    : invoice.status === "Partially Paid" ? "Partially Paid"
    : invoice.status === "Accepted" ? "Accepted"
    : isOverdue ? "Overdue" : "Due";

  useEffect(() => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;

    // Compact dashed-box receipt layout — mirrors the printed A4 estimate slip
    const CARD_W = 640;
    const PAD = 22;

    const lines = invoice.lines || [];
    const discountRowCount = lines.filter((ln: any) => Number(ln.discountAmount || 0) > 0).length;
    const itemFont = lines.length <= 4 ? 26 : lines.length <= 8 ? 23 : 20;
    const rowH = itemFont + 22;

    const extras = ([
      ["Freight", Number(invoice.freightCost || 0)],
      ["Labour", Number(invoice.labourCost || 0)],
      ["Previous due", Number(invoice.previousDue || 0)],
    ] as [string, number][]).filter(([, v]) => v > 0);
    // Earlier balance, printed for reference only (not part of the total).
    const previousBalance = Number(invoice.previousBalance || 0);

    const HEADER_H = 96;   // name/date + location + divider
    const TOTAL_H = 78;
    const NOTES_H = invoice.notes ? 34 : 0;
    const STAT_H = 40;
    const PREV_H = previousBalance > 0 ? 68 : 0;

    // Optional UPI payment QR (the estimate form's "Add your UPI QR to the bill" switch).
    const qrAmount = Number(invoice._upiQrAmount || 0);
    const upiId = String(settings?.upiId || "").trim();
    const qr = qrAmount > 0 && upiId
      ? encodeQr(upiPayLink({ upiId, name: settings?.orgName, amount: qrAmount, note: invoice.number }), "M")
      : null;
    const QR_PX = 6;
    const QR_TOTAL = qr ? (qr.size + 4) * QR_PX : 0;
    const QR_H = qr ? QR_TOTAL + 94 : 0;

    const H = HEADER_H + (lines.length + discountRowCount + extras.length) * rowH + TOTAL_H + PREV_H + NOTES_H + STAT_H + QR_H + PAD * 2;

    canvas.width = CARD_W; canvas.height = H;

    // white card with dashed border, like the print template
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, CARD_W, H);
    ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 2; ctx.setLineDash([7, 6]);
    ctx.strokeRect(1, 1, CARD_W - 2, H - 2); ctx.setLineDash([]);

    let y = PAD + 26;

    // header: customer name (left) + date (right), bold
    ctx.textAlign = "left"; ctx.font = "bold 26px Arial"; ctx.fillStyle = "#0f172a";
    ctx.fillText(customer?.name || "Customer", PAD, y);
    ctx.textAlign = "right"; ctx.fillText(fmtDate(invoice.date), CARD_W - PAD, y);
    ctx.textAlign = "left";

    // location
    y += 26; ctx.font = "20px Arial"; ctx.fillStyle = "#64748b";
    ctx.fillText(customer?.location || "", PAD, y);

    // divider
    y += 18; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(CARD_W - PAD, y); ctx.stroke();

    // line items — "name × qty" left, amount right, dotted underline
    const drawRow = (label: string, amount: number) => {
      y += rowH;
      ctx.fillStyle = "#0f172a"; ctx.font = `${itemFont}px Arial`; ctx.textAlign = "left";
      ctx.fillText(label, PAD, y);
      ctx.textAlign = "right"; ctx.fillText(fmtMoney(amount, settings.currency), CARD_W - PAD, y);
      ctx.textAlign = "left";
      ctx.strokeStyle = "#e2e8f0"; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(PAD, y + 10); ctx.lineTo(CARD_W - PAD, y + 10); ctx.stroke();
      ctx.setLineDash([]);
    };
    lines.forEach((ln: any) => {
      const it = items.find((i: any) => i.id === ln.itemId);
      const name = it?.name || "Item"; const qty = Number(ln.qty || 0); const price = ln.rate ?? it?.sellingPrice ?? 0;
      drawRow(`${name} × ${fmtNum(qty)}`, qty * price);
      const discount = Number(ln.discountAmount || 0);
      if (discount > 0) drawRow("  Discount", -discount);
    });
    extras.forEach(([label, val]) => drawRow(label, val));

    // total — bold, border-top
    y += 20; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(CARD_W - PAD, y); ctx.stroke();
    y += 36; ctx.font = "bold 28px Arial"; ctx.fillStyle = "#0f172a"; ctx.textAlign = "left";
    ctx.fillText("Total", PAD, y);
    ctx.textAlign = "right"; ctx.fillText(fmtMoney(invoice.total, settings.currency), CARD_W - PAD, y);
    ctx.textAlign = "left";

    // earlier balance - for reference, below the total
    if (previousBalance > 0) {
      y += 34; ctx.font = "22px Arial"; ctx.fillStyle = "#475569"; ctx.textAlign = "left";
      ctx.fillText("Previous balance", PAD, y);
      ctx.textAlign = "right"; ctx.fillText(fmtMoney(previousBalance, settings.currency), CARD_W - PAD, y);
      y += 34; ctx.font = "bold 22px Arial"; ctx.fillStyle = "#0f172a"; ctx.textAlign = "left";
      ctx.fillText("Total with previous balance", PAD, y);
      ctx.textAlign = "right"; ctx.fillText(fmtMoney(Number(invoice.total || 0) + previousBalance, settings.currency), CARD_W - PAD, y);
      ctx.textAlign = "left";
    }

    // notes — small italic
    if (invoice.notes) {
      y += 30; ctx.font = "italic 18px Arial"; ctx.fillStyle = "#475569";
      ctx.fillText(invoice.notes, PAD, y);
    }

    // status — right-aligned, colored to match status (Due/Paid/Overdue/etc.)
    y += 34; ctx.font = "bold 18px Arial"; ctx.fillStyle = statusColor; ctx.textAlign = "right";
    ctx.fillText(compactStatusLabel, CARD_W - PAD, y); ctx.textAlign = "left";

    // UPI QR — centred under the status, with what to pay and where
    if (qr) {
      y += 18; ctx.strokeStyle = "#e2e8f0"; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(CARD_W - PAD, y); ctx.stroke(); ctx.setLineDash([]);
      y += 14;
      drawQr(ctx, qr, Math.round((CARD_W - QR_TOTAL) / 2), y, QR_PX);
      y += QR_TOTAL + 26; ctx.textAlign = "center"; ctx.font = "bold 22px Arial"; ctx.fillStyle = "#0f172a";
      ctx.fillText(`Scan to pay ${fmtMoney(qrAmount, settings.currency)}`, CARD_W / 2, y);
      y += 26; ctx.font = "18px Arial"; ctx.fillStyle = "#64748b";
      ctx.fillText(`UPI: ${upiId}`, CARD_W / 2, y); ctx.textAlign = "left";
    }

    setImgUrl(canvas.toDataURL("image/png"));
  }, [invoice, customer, items, settings, payment, isOverdue, statusColor, compactStatusLabel]);

  const remainingDue = Number(invoice.total || 0) - Number(invoice.amountPaid || 0);
  const message = invoice.status === "Paid"
    ? `Hi ${customer?.name || ""}, thank you! Your payment for estimate ${invoice.number} (${fmtMoney(invoice.total, settings.currency)}) has been received.`
    : invoice.status === "Partially Paid"
    ? `Hi ${customer?.name || ""}, thanks for your payment on estimate ${invoice.number}. ${fmtMoney(remainingDue, settings.currency)} is still due.`
    : `Hi ${customer?.name || ""}, your estimate ${invoice.number} for ${fmtMoney(invoice.total, settings.currency)} is due on ${fmtDate(invoice.dueDate)}.`;
  const smsMsg = invoice.status === "Paid"
    ? `Hi ${customer?.name || ""}, payment for estimate ${invoice.number} (${fmtMoney(invoice.total, settings.currency)}) received. Thank you! - ${settings.orgName}`
    : invoice.status === "Partially Paid"
    ? `Hi ${customer?.name || ""}, payment received on estimate ${invoice.number}. ${fmtMoney(remainingDue, settings.currency)} still due. - ${settings.orgName}`
    : `Hi ${customer?.name || ""}, estimate ${invoice.number} for ${fmtMoney(invoice.total, settings.currency)} due ${fmtDate(invoice.dueDate)}. - ${settings.orgName}`;

  const phone = customer?.phone;
  const secondaryLink = "flex h-12 items-center justify-center gap-2 rounded-[14px] border border-rule bg-card text-[15px] font-semibold text-brand-600 transition active:scale-[0.985]";

  return (
    <Sheet onClose={onClose} title="Share estimate"
      trailing={<TextButton tone="quiet" onClick={onClose} className="-mr-1 shrink-0 px-1">Done</TextButton>}
      footer={
        <div className="flex flex-col gap-2">
          <a href={phone ? waLink(phone, message) : undefined} target="_blank" rel="noreferrer" aria-disabled={!phone || undefined}
            onClick={(e) => { if (!phone) e.preventDefault(); }}
            className={`flex h-[52px] w-full items-center justify-center gap-2 rounded-[14px] bg-brand-500 text-[16px] font-semibold text-white transition active:scale-[0.985] ${!phone ? "pointer-events-none opacity-40" : ""}`}>
            <WhatsAppIcon size={20} /> Send on WhatsApp
          </a>
          <div className="grid grid-cols-2 gap-2">
            <a href={imgUrl || undefined} download={`${invoice.number}.png`} aria-disabled={!imgUrl || undefined}
              onClick={(e) => { if (!imgUrl) e.preventDefault(); }}
              className={`${secondaryLink} ${!imgUrl ? "pointer-events-none opacity-40" : ""}`}>
              <ArrowDownToLine size={18} /> Download image
            </a>
            <a href={phone ? smsLink(phone, smsMsg) : undefined} aria-disabled={!phone || undefined}
              onClick={(e) => { if (!phone) e.preventDefault(); }}
              className={`${secondaryLink} ${!phone ? "pointer-events-none opacity-40" : ""}`}>
              <MessageIcon size={18} /> Send SMS
            </a>
          </div>
          {!phone && <p className="text-center text-caption text-bad-600">Add a phone number to enable sharing.</p>}
        </div>
      }>
      <div className="overflow-hidden rounded-group border border-line bg-paper">
        {imgUrl ? <img src={imgUrl} alt={`Estimate ${invoice.number}`} className="block h-auto w-full" />
          : <div className="flex h-40 items-center justify-center text-[15px] text-mute">Generating preview…</div>}
      </div>
      <p className="mt-3 text-caption text-mute">Press and hold the image to save it, then share from your gallery, or use the buttons below.</p>
      <div className="h-3" />
    </Sheet>
  );
}
