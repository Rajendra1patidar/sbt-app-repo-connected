import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { api } from "../../lib/api";
import { waLink } from "../../lib/contactLinks";
import { confirm } from "../../lib/confirm";
import { localToday } from "../../lib/estimates";
import { portalAccessMessage } from "../../lib/portalAccess";
import { ActionRow, DetailRow, EmptyNote, FilterChips } from "../ui/blocks";
import { PlusIcon } from "../ui/icons";
import { Field, Group, GroupLabel, GroupRow, PrimaryButton, StatusChip, TextButton, TextInput, type ChipTone } from "../ui/kit";
import { HI_NOTE, PortalCategorySheet, PortalItemSheet, PortalSchemeSheet, toDateInput } from "../modals/PortalAdminSheets";
import { PortalUploadButton, AddByLink } from "./PortalUploadButton";

/* ---- Customer portal (admin) ----
 * What visitors see on your customer portal, in six tabs. Categories, Schemes and Media are edited here and
 * sent to customers together by "Save changes" at the bottom. A portal item is saved by its own sheet.
 * Requests are people asking for a PIN: one tap approves and opens WhatsApp with the message ready. */

type Tab = "categories" | "items" | "schemes" | "media" | "requests" | "whatsapp";
const TAB_LABELS: Record<Tab, string> = { categories: "Categories", items: "Items", schemes: "Schemes", media: "Media", requests: "Requests", whatsapp: "WhatsApp" };
const TABS: Tab[] = ["categories", "items", "schemes", "media", "requests", "whatsapp"];
const SAVED_TABS: Tab[] = ["categories", "schemes", "media"];

const timeAgo = (iso: string) => {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
};
const emptyItem = { name: "", nameHi: "", description: "", descriptionHi: "", categoryId: "", photos: [] as string[], videoUrl: "", show: true, item: "" };

type SheetState =
  | { kind: "category"; index: number | null }
  | { kind: "scheme"; index: number | null }
  | { kind: "item"; item: any }
  | null;

function schemeChip(s: any, today: string): { tone: ChipTone; label: string } {
  if (s.active === false) return { tone: "draft", label: "Paused" };
  const start = toDateInput(s.startsAt);
  const end = toDateInput(s.endsAt);
  if (start && today < start) return { tone: "action", label: "Upcoming" };
  if (end && today > end) return { tone: "draft", label: "Ended" };
  return { tone: "gain", label: "Live" };
}

export function PortalAdminView({ settings, showToast }: any) {
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(window.location.search).get("tab") === "requests" ? "requests" : "categories"));
  const [requests, setRequests] = useState<any[]>([]);
  const [busyId, setBusyId] = useState("");
  const [approved, setApproved] = useState<{ name: string; pin: string; link: string; isNew: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [content, setContent] = useState<any>({ categories: [], schemes: [], heroVideoUrl: "" });
  const [savedJson, setSavedJson] = useState(JSON.stringify({ categories: [], schemes: [], heroVideoUrl: "" }));
  const [items, setItems] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [sheet, setSheet] = useState<SheetState>(null);
  const contentDirty = JSON.stringify(content) !== savedJson;
  const today = localToday();

  useEffect(() => {
    api.portalAdmin.get()
      .then((r: any) => { setContent(r.content); setSavedJson(JSON.stringify(r.content)); setItems(r.items); setInventory(r.inventory); })
      .catch((e: any) => setError(e.message || "Could not load"))
      .finally(() => setLoading(false));
    refreshRequests();
  }, []);

  useEffect(() => { if (tab === "requests") refreshRequests(); }, [tab]);

  function refreshRequests() {
    api.portalAdmin.accessRequests().then((r: any) => setRequests(r.requests || [])).catch(() => {});
  }

  // One tap: makes the customer (if new), issues the PIN and opens WhatsApp with the message ready to send.
  // The WhatsApp window is opened right away, while the tap still counts, so the browser doesn't block it.
  const approve = async (r: any) => {
    const win = window.open("", "_blank");
    setBusyId(r._id); setError("");
    try {
      const out = await api.portalAdmin.approveRequest(r._id);
      const link = waLink(out.customer.phone, portalAccessMessage(out.customer.name, out.pin, out.lang === "hi" ? "hi" : "en"));
      setApproved({ name: out.customer.name, pin: out.pin, link, isNew: out.isNew });
      setRequests((l) => l.filter((x) => x._id !== r._id));
      if (win) win.location.href = link;
      showToast?.(`PIN ${out.pin} ready for ${out.customer.name}`);
    } catch (e: any) {
      win?.close();
      setError(e.message || "Could not approve this request");
    } finally { setBusyId(""); }
  };

  const dismiss = async (r: any) => {
    setBusyId(r._id); setError("");
    try {
      await api.portalAdmin.dismissRequest(r._id);
      setRequests((l) => l.filter((x) => x._id !== r._id));
      showToast?.("Request dismissed");
    } catch (e: any) { setError(e.message || "Could not dismiss"); } finally { setBusyId(""); }
  };

  const saveContent = async () => {
    setSaving(true); setError("");
    try {
      const saved = await api.portalAdmin.saveContent({
        heroVideoUrl: content.heroVideoUrl,
        heroTitle: content.heroTitle,
        heroSubtitle: content.heroSubtitle,
        heroTitleHi: content.heroTitleHi,
        heroSubtitleHi: content.heroSubtitleHi,
        categories: content.categories,
        schemes: content.schemes.map((s: any) => ({ ...s, startsAt: s.startsAt || null, endsAt: s.endsAt || null })),
      });
      setContent(saved); setSavedJson(JSON.stringify(saved)); showToast?.("Customer portal saved");
    } catch (e: any) { setError(e.message || "Save failed"); } finally { setSaving(false); }
  };

  const saveItem = async (draft: any) => {
    setSaving(true); setError("");
    try {
      const saved = await api.portalAdmin.saveItem({ ...draft, item: draft.item || null });
      setItems((list) => (draft._id ? list.map((i) => (i._id === saved._id ? saved : i)) : [saved, ...list]));
      setSheet(null); showToast?.("Portal item saved");
    } catch (e: any) { setError(e.message || "Save failed"); } finally { setSaving(false); }
  };

  const removeItem = async (id: string): Promise<boolean> => {
    if (!(await confirm({ title: "Remove this item from the customer portal?", message: "Customers will no longer see it.", confirmLabel: "Remove", tone: "danger" }))) return false;
    try {
      await api.portalAdmin.removeItem(id);
      setItems((l) => l.filter((i) => i._id !== id));
      return true;
    } catch (e: any) { setError(e.message || "Could not remove that item"); return false; }
  };

  const openSheet = (s: SheetState) => { setError(""); setSheet(s); };

  const applyCategory = (index: number | null, cat: any) => {
    setContent((c: any) => ({ ...c, categories: index == null ? [...c.categories, cat] : c.categories.map((x: any, k: number) => (k === index ? { ...x, ...cat } : x)) }));
    setSheet(null);
  };
  const deleteCategory = (index: number) => { setContent((c: any) => ({ ...c, categories: c.categories.filter((_: any, k: number) => k !== index) })); setSheet(null); };
  const moveCat = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= content.categories.length) return;
    setContent((c: any) => { const a = [...c.categories]; [a[i], a[j]] = [a[j], a[i]]; return { ...c, categories: a }; });
    setSheet({ kind: "category", index: j });
  };
  const applyScheme = (index: number | null, s: any) => {
    setContent((c: any) => ({ ...c, schemes: index == null ? [...c.schemes, s] : c.schemes.map((x: any, k: number) => (k === index ? { ...x, ...s } : x)) }));
    setSheet(null);
  };
  const deleteScheme = (index: number) => { setContent((c: any) => ({ ...c, schemes: c.schemes.filter((_: any, k: number) => k !== index) })); setSheet(null); };

  const uploadedHint = () => showToast?.("Uploaded. Press Save to show it to customers.");
  const catName = (id: string) => content.categories.find((c: any) => String(c._id) === id)?.name || "No category";

  if (loading) return <p className="px-5 py-10 text-center text-[15px] text-mute"><Loader2 className="mx-auto mb-2 animate-spin" aria-hidden="true" />Loading…</p>;

  return (
    <div className="px-5 pb-28 md:pb-12">
      <p className="mt-3 px-1 text-caption text-mute">What visitors see on your customer portal. Anyone can browse; they sign in with their mobile number and PIN only when they tap "Enquire now". Prices are never shown, and enquiries go to you on WhatsApp.</p>

      <FilterChips className="mt-3" ariaLabel="Portal sections" value={tab} onChange={(v) => setTab(v as Tab)}
        options={TABS.map((t) => ({ value: t, label: TAB_LABELS[t], count: t === "requests" && requests.length > 0 ? requests.length : undefined }))} />

      {requests.length > 0 && tab !== "requests" && (
        <Group className="mt-3">
          <GroupRow onClick={() => setTab("requests")} chevron className="min-h-[52px]">
            <span className="text-[15px] font-medium text-insight-600">{requests.length} {requests.length === 1 ? "person is" : "people are"} waiting for a PIN. Tap to review.</span>
          </GroupRow>
        </Group>
      )}
      {error && !sheet && <p role="alert" className="mt-3 rounded-control bg-bad-50 px-3 py-2 text-caption text-bad-600">{error}</p>}

      {tab === "categories" && (
        <>
          <GroupLabel right={content.categories.length > 0 ? <span>{content.categories.length}</span> : undefined}>Categories</GroupLabel>
          <Group>
            {content.categories.map((c: any, i: number) => (
              <GroupRow key={c._id || i} onClick={() => openSheet({ kind: "category", index: i })} chevron className="min-h-[64px] py-2">
                <div className="flex items-center gap-3">
                  {c.imageUrl ? <img src={c.imageUrl} alt="" className="h-11 w-11 shrink-0 rounded-control object-cover" /> : <div className="h-11 w-11 shrink-0 rounded-control bg-paper" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lead font-medium text-ink">{c.name || "Untitled category"}</p>
                    {c.nameHi && <p lang="hi" className="truncate text-caption text-mute">{c.nameHi}</p>}
                  </div>
                  <StatusChip tone={c.visible !== false ? "gain" : "draft"} small>{c.visible !== false ? "Visible" : "Hidden"}</StatusChip>
                </div>
              </GroupRow>
            ))}
            <ActionRow icon={<PlusIcon size={20} />} label="Add category" onClick={() => openSheet({ kind: "category", index: null })} />
          </Group>
        </>
      )}

      {tab === "items" && (
        <>
          <GroupLabel right={items.length > 0 ? <span>{items.length}</span> : undefined}>Portal items</GroupLabel>
          <Group>
            {items.length === 0 && <EmptyNote text={'No items yet. Only items you add here and mark "Show on portal" are visible to customers.'} />}
            {items.map((i) => (
              <GroupRow key={i._id} onClick={() => openSheet({ kind: "item", item: { ...emptyItem, ...i, item: i.item || "" } })} chevron className="min-h-[64px] py-2">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lead font-medium text-ink">{i.name}</p>
                    <p className="truncate text-caption text-mute">{catName(i.categoryId)} · {i.photos?.length || 0} photo{(i.photos?.length || 0) === 1 ? "" : "s"}</p>
                  </div>
                  <StatusChip tone={i.show ? "gain" : "draft"} small>{i.show ? "Shown" : "Hidden"}</StatusChip>
                </div>
              </GroupRow>
            ))}
            <ActionRow icon={<PlusIcon size={20} />} label="Add portal item" onClick={() => openSheet({ kind: "item", item: { ...emptyItem } })} />
          </Group>
        </>
      )}

      {tab === "schemes" && (
        <>
          <GroupLabel right={content.schemes.length > 0 ? <span>{content.schemes.length}</span> : undefined}>Schemes</GroupLabel>
          <Group>
            {content.schemes.map((s: any, i: number) => {
              const chip = schemeChip(s, today);
              const dates = [s.startsAt && `from ${toDateInput(s.startsAt)}`, s.endsAt && `to ${toDateInput(s.endsAt)}`].filter(Boolean).join(" ");
              return (
                <GroupRow key={s._id || i} onClick={() => openSheet({ kind: "scheme", index: i })} chevron className="min-h-[64px] py-2">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-lead font-medium text-ink">{s.title || "Untitled scheme"}</p>
                      <p className="truncate text-caption text-mute">{dates || "No dates (always, while active)"}</p>
                    </div>
                    <StatusChip tone={chip.tone} small>{chip.label}</StatusChip>
                  </div>
                </GroupRow>
              );
            })}
            <ActionRow icon={<PlusIcon size={20} />} label="Add scheme" onClick={() => openSheet({ kind: "scheme", index: null })} />
          </Group>
          <p className="mt-2 px-1 text-caption text-mute">Customers see a scheme only while it is active and today falls between its start and end dates. {HI_NOTE}</p>
        </>
      )}

      {tab === "media" && (
        <>
          <GroupLabel>Home page headline</GroupLabel>
          <Group className="space-y-4 p-4">
            <Field label="Headline"><TextInput aria-label="Headline" maxLength={80} placeholder="e.g. your shop's tagline (optional)" value={content.heroTitle || ""} onChange={(e) => setContent({ ...content, heroTitle: e.target.value })} /></Field>
            <Field label="Sub-headline"><TextInput aria-label="Sub-headline" maxLength={200} placeholder="One line under the headline (optional)" value={content.heroSubtitle || ""} onChange={(e) => setContent({ ...content, heroSubtitle: e.target.value })} /></Field>
            <Field label="Headline in Hindi (optional)"><TextInput aria-label="Headline in Hindi (optional)" lang="hi" maxLength={120} value={content.heroTitleHi || ""} onChange={(e) => setContent({ ...content, heroTitleHi: e.target.value })} /></Field>
            <Field label="Sub-headline in Hindi (optional)"><TextInput aria-label="Sub-headline in Hindi (optional)" lang="hi" maxLength={300} value={content.heroSubtitleHi || ""} onChange={(e) => setContent({ ...content, heroSubtitleHi: e.target.value })} /></Field>
          </Group>
          <p className="mt-2 px-1 text-caption text-mute">{HI_NOTE}</p>

          <GroupLabel>Shop walkthrough video</GroupLabel>
          <Group className="space-y-3 p-4">
            {content.heroVideoUrl && <video src={content.heroVideoUrl} controls preload="metadata" className="max-h-64 w-full rounded-control bg-black" />}
            <div className="flex flex-wrap items-center gap-2">
              <PortalUploadButton label={content.heroVideoUrl ? "Replace video" : "Upload video"} accept="video/mp4,video/webm,video/quicktime" onUploaded={(u) => { setContent((c: any) => ({ ...c, heroVideoUrl: u[0] })); uploadedHint(); }} />
              {content.heroVideoUrl && <TextButton tone="risk" onClick={() => setContent({ ...content, heroVideoUrl: "" })} className="text-[15px]">Remove</TextButton>}
            </div>
            <AddByLink placeholder="Or paste a video link (https)" onAdd={(u) => setContent((c: any) => ({ ...c, heroVideoUrl: u }))} />
          </Group>
          <p className="mt-2 px-1 text-caption text-mute">After uploading, press Save changes so customers see it. Videos up to 40 MB (MP4 recommended). Keep it short: the free plan allows about 1 GB of video viewing a month.</p>
        </>
      )}

      {tab === "requests" && (
        <>
          {approved && (
            <Group className="mt-4 space-y-3 p-4">
              <div>
                <p className="text-caption text-mute">PIN for {approved.name}{approved.isNew && " (added to Customers)"}</p>
                <p className="text-[40px] font-semibold leading-[48px] tracking-[0.3em] tabular-nums text-ink">{approved.pin}</p>
              </div>
              <p className="text-caption text-mute">WhatsApp should have opened with the message ready: just press Send there. If it did not open, use the button.</p>
              <a href={approved.link} target="_blank" rel="noopener noreferrer" className="flex h-[52px] w-full items-center justify-center rounded-[14px] bg-brand-500 text-[16px] font-semibold text-white transition active:scale-[0.985]">Open WhatsApp</a>
              <TextButton tone="quiet" onClick={() => setApproved(null)} className="w-full">Close</TextButton>
            </Group>
          )}
          <GroupLabel right={requests.length > 0 ? <span>{requests.length}</span> : undefined}>Waiting for a PIN</GroupLabel>
          <Group>
            {requests.length === 0 && <EmptyNote text={'No one is waiting. When someone taps "Request access" on your portal they appear here, and you get an alert.'} />}
            {requests.map((r) => (
              <GroupRow key={r._id} className="py-3">
                <div className="w-full min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-lead font-medium text-ink">{r.name}</p>
                      <p className="text-caption text-mute">{r.phone}</p>
                    </div>
                    {r.existingCustomer ? <StatusChip tone="caution" small className="mt-0.5">Existing customer</StatusChip> : <StatusChip tone="gain" small className="mt-0.5">New person</StatusChip>}
                  </div>
                  {r.note && <p className="mt-1.5 break-words text-caption text-mute">“{r.note}”</p>}
                  <p className="mt-1 text-caption text-mute">{timeAgo(r.updatedAt)}{r.requestCount > 1 ? ` · asked ${r.requestCount} times` : ""}{r.lang === "hi" ? " · using Hindi" : ""}</p>
                  <p className={`mt-1 text-caption ${r.existingCustomer ? "text-warn-700" : "text-good-600"}`}>
                    {r.existingCustomer ? `Already a customer (${r.existingCustomer.name}). Approving gives a NEW PIN; the old PIN stops working.` : "Approving adds them to Customers."}
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <PrimaryButton size="md" full={false} className="flex flex-1 items-center justify-center gap-2" disabled={busyId === r._id} onClick={() => approve(r)}>
                      {busyId === r._id && <Loader2 className="animate-spin" size={16} aria-hidden="true" />}{r.existingCustomer ? "Send new PIN" : "Approve & send PIN"}
                    </PrimaryButton>
                    <TextButton tone="quiet" disabled={busyId === r._id} onClick={() => dismiss(r)} className="shrink-0 px-3">Dismiss</TextButton>
                  </div>
                </div>
              </GroupRow>
            ))}
          </Group>
          <p className="mt-2 px-1 text-caption text-mute">Approving opens WhatsApp with the PIN message in the customer's language. Nothing is sent until you press Send.</p>
        </>
      )}

      {tab === "whatsapp" && (
        <>
          <GroupLabel>Enquiries</GroupLabel>
          <Group><DetailRow label="Enquiries go to">{settings.businessWhatsApp || "Not set"}</DetailRow></Group>
          <p className="mt-2 px-1 text-caption text-mute">Change this number in Settings (Business WhatsApp).</p>
        </>
      )}

      {SAVED_TABS.includes(tab) && (
        <div className="mt-8">
          {contentDirty && <p className="mb-2 px-1 text-center text-caption text-mute">You have changes that customers can't see yet.</p>}
          <PrimaryButton disabled={!contentDirty || saving} onClick={saveContent}>{saving ? "Saving…" : "Save changes"}</PrimaryButton>
        </div>
      )}

      {sheet?.kind === "category" && (
        <PortalCategorySheet
          initial={sheet.index == null ? {} : content.categories[sheet.index]} index={sheet.index} count={content.categories.length}
          onApply={(cat) => applyCategory(sheet.index, cat)} onDelete={() => sheet.index != null && deleteCategory(sheet.index)}
          onMove={(d) => sheet.index != null && moveCat(sheet.index, d)} onUploaded={uploadedHint} onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === "scheme" && (
        <PortalSchemeSheet
          initial={sheet.index == null ? {} : content.schemes[sheet.index]} isNew={sheet.index == null}
          onApply={(s) => applyScheme(sheet.index, s)} onDelete={() => sheet.index != null && deleteScheme(sheet.index)} onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === "item" && (
        <PortalItemSheet
          initial={sheet.item} inventory={inventory} categories={content.categories} saving={saving} error={error}
          onSave={saveItem} onUploaded={uploadedHint} onClose={() => setSheet(null)}
          onDelete={async () => { if (sheet.item._id && (await removeItem(sheet.item._id))) setSheet(null); }}
        />
      )}
    </div>
  );
}
