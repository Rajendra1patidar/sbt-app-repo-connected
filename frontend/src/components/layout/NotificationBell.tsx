import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Bell, CreditCard, FileText, Package, ShieldAlert, TrendingDown, Users, X } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";

import { IconButton } from "../ui/kit";
import { useSheetBehavior } from "../ui/useSheetBehavior";
/* ---- Notification bell: badge + dropdown inbox, backed by useAppStore ---- */

const ICONS: Record<string, any> = {
  "stock.low": Package,
  "stock.reorder-suggested": Package,
  "payment.received": CreditCard,
  "payment.refunded": CreditCard,
  "purchase.received": Package,
  "reconciliation.failed": ShieldAlert,
  "approval.requested": Users,
  "customer.credit-risk": TrendingDown,
  "portal.access-requested": Users,
  "estimate.created": FileText,
};

// Where tapping a notification takes you — only views that already exist.
// Notifications for the approval queue have nowhere to go yet, so those
// just mark themselves read without navigating.
function targetPath(n: any): string | null {
  switch (n.type) {
    case "stock.low":
    case "stock.reorder-suggested":
    case "purchase.received":
      return "/inventory";
    case "payment.received":
    case "payment.refunded":
      return "/payments";
    case "reconciliation.failed":
      return "/ledger";
    case "customer.credit-risk":
      return n.refId ? `/customers/${n.refId}` : "/customers";
    case "portal.access-requested":
      return "/customer-portal?tab=requests";
    case "estimate.created":
      return "/estimates";
    default:
      return null;
  }
}

function timeAgo(iso: string) {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

/* ---- Where the panel goes ----
 * The bell sits mid-row on the Today header (the profile button is to its right), so a panel
 * hung off the bell's right edge at a fixed width ran off the LEFT of a phone screen and left a
 * gap on the right. Instead the panel is placed from the bell's position but always kept on
 * screen: on a phone it spans the width with an even gutter, on a larger screen it hangs from
 * the bell and is clamped to the window. */
const GUTTER = 12;          // breathing room from every screen edge
const GAP = 8;              // between the bell and the panel
const DESKTOP_WIDTH = 360;  // dropdown width from `md` (768px) up

type Place = { left: number; top: number; width: number; maxHeight: number; phone: boolean };

function placeFor(anchor: DOMRect | undefined): Place {
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  const phone = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches;
  const width = phone ? vw - GUTTER * 2 : Math.min(DESKTOP_WIDTH, vw - GUTTER * 2);
  const right = anchor ? anchor.right : vw - GUTTER;
  const left = phone ? GUTTER : Math.min(Math.max(right - width, GUTTER), vw - width - GUTTER);
  const top = Math.max((anchor ? anchor.bottom : 56) + GAP, GAP);
  return { left, top, width, maxHeight: vh - top - GUTTER, phone };
}

type PanelProps = {
  notifications: any[];
  unreadCount: number;
  getAnchor: () => DOMRect | undefined;
  onClose: () => void;
  onSelect: (n: any) => void;
  onClear: (e: React.MouseEvent, id: string) => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
};

function NotificationPanel({ notifications, unreadCount, getAnchor, onClose, onSelect, onClear, onMarkAllRead, onClearAll }: PanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place>(() => placeFor(getAnchor()));

  // Escape closes, focus moves in and returns to the bell, Tab stays inside — same as every sheet.
  useSheetBehavior(panelRef, onClose);

  // Rotating the phone or resizing the window moves the bell: place the panel again.
  useEffect(() => {
    const update = () => setPlace(placeFor(getAnchor()));
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [getAnchor]);

  // Tapping the dim area (or empty window) closes. Only a press that STARTED there counts, so
  // dragging a text selection out of the panel doesn't close it, and the same tap can't close and reopen.
  const pressedBackdrop = useRef(false);

  return createPortal(
    <div
      className="fixed inset-0 z-[45] animate-fade-in"
      style={{ background: place.phone ? "var(--scrim)" : "transparent" }}
      onMouseDown={(e) => { pressedBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedBackdrop.current && e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={panelRef} role="dialog" aria-modal="true" aria-label="Notifications" tabIndex={-1}
        className="animate-pop-in absolute flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-capture outline-none"
        style={{
          left: place.left, top: place.top, width: place.width, transformOrigin: "top right",
          // Never taller than what is left of the screen below the bell (and clear of the home-indicator area).
          maxHeight: `max(200px, calc(${place.maxHeight}px - env(safe-area-inset-bottom, 0px)))`,
        }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
          <p className="text-sm font-semibold text-ink">Notifications</p>
          <div className="flex items-center gap-4">
            {unreadCount > 0 && (
              <button onClick={onMarkAllRead} className="-my-2 py-2 text-xs font-medium text-brand-600 hover:underline">
                Mark all read
              </button>
            )}
            {notifications.length > 0 && (
              <button onClick={onClearAll} className="-my-2 py-2 text-xs font-medium text-faint hover:text-bad-600 hover:underline">
                Clear all
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {notifications.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-faint">Nothing here yet.</p>
          )}
          {notifications.map((n) => {
            const Icon = ICONS[n.type] || Bell;
            return (
              <div
                key={n.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelect(n)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(n); } }}
                className={`group flex w-full cursor-pointer items-start gap-3 border-b border-line/60 px-4 py-3 text-left transition-colors hover:bg-paper ${n.read ? "" : "bg-brand-50/40"}`}
              >
                <div className={`mt-0.5 rounded-full p-1.5 ${n.read ? "bg-ink/5 text-faint" : "bg-brand-100 text-brand-600"}`}>
                  <Icon size={14} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm ${n.read ? "text-ink/70" : "font-semibold text-ink"}`}>{n.title}</p>
                  {n.body && <p className="mt-0.5 text-xs text-mute line-clamp-2">{n.body}</p>}
                  <p className="mt-1 text-[12px] text-faint">{timeAgo(n.createdAt)}</p>
                </div>
                {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" />}
                <IconButton label="Clear notification" tone="faint" layout="inline" className="mt-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100" onClick={(e) => onClear(e, n.id)}>
                  <X size={13} />
                </IconButton>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function NotificationBell() {
  const navigate = useNavigate();
  const { notifications, fetchNotifications, markNotificationRead, markAllNotificationsRead, clearNotification, clearAllNotifications } = useAppStore();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  // Refresh whenever the panel opens, so anything the nightly jobs or
  // another session created since the last full page load shows up —
  // fetchAll only ran once, on login.
  useEffect(() => {
    if (open) fetchNotifications();
  }, [open]);

  // The panel is drawn on top of the page (a portal), so it asks where the bell button is each time it needs to place itself.
  const getAnchor = useCallback(() => wrapRef.current?.querySelector("button")?.getBoundingClientRect(), []);
  const close = useCallback(() => setOpen(false), []);

  function handleSelect(n: any) {
    markNotificationRead(n.id);
    const path = targetPath(n);
    if (path) navigate(path);
    setOpen(false);
  }

  function handleClear(e: React.MouseEvent, id: string) {
    e.stopPropagation(); // don't trigger the row's own onClick (mark-read + navigate)
    clearNotification(id);
  }

  return (
    <div className="relative" ref={wrapRef}>
      <IconButton
        label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        variant="outline" layout="compact" aria-expanded={open} aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell size={18} className="text-mute" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-micro font-semibold leading-none text-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </IconButton>

      {open && (
        <NotificationPanel
          notifications={notifications}
          unreadCount={unreadCount}
          getAnchor={getAnchor}
          onClose={close}
          onSelect={handleSelect}
          onClear={handleClear}
          onMarkAllRead={markAllNotificationsRead}
          onClearAll={clearAllNotifications}
        />
      )}
    </div>
  );
}
