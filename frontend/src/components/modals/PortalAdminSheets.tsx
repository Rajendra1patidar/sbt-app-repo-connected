import { useState } from "react";
import { ActionRow, FieldBlock, FormSheet, SelectInput, TextArea } from "../ui/blocks";
import { ArrowUpIcon, TrashIcon } from "../ui/icons";
import { Group, GroupRow, Switch, TextButton, TextInput } from "../ui/kit";
import { PortalUploadButton, AddByLink } from "../views/PortalUploadButton";
import { confirm } from "../../lib/confirm";

/* ---- Customer portal: the three small forms ----
 * A category, a scheme and a portal item each open as a sheet from their list. A category or scheme only
 * changes the page you are editing (the page's "Save changes" sends it to customers); a portal item is saved
 * to the server by its own Save. */

export const HI_NOTE = "Optional. If you leave a Hindi box empty, people who pick Hindi see the English text.";
export const toDateInput = (d: any) => (d ? new Date(d).toISOString().slice(0, 10) : "");

// Same content, whatever order the keys came in (a record from the server and one built here list them differently).
const stable = (v: any): string => JSON.stringify(v, (_k, val) => (val && typeof val === "object" && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b))) : val));
const sameJson = (a: any, b: any) => stable(a) === stable(b);

function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Group>
      <GroupRow className="min-h-[52px] py-2">
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-[16px] text-ink">{label}</span>
          <Switch checked={checked} onChange={onChange} label={label} />
        </div>
      </GroupRow>
    </Group>
  );
}

/* ---- Category ---- */

export function PortalCategorySheet({ initial, index, count, onApply, onDelete, onMove, onUploaded, onClose }: {
  initial: any; index: number | null; count: number;
  onApply: (cat: any) => void; onDelete: () => void; onMove: (dir: number) => void; onUploaded: () => void; onClose: () => void;
}) {
  // What the sheet opened with (kept even if moving the category up or down changes `initial` underneath it).
  const [start] = useState<any>(() => ({ name: "", nameHi: "", imageUrl: "", visible: true, ...initial }));
  const [d, setD] = useState<any>(start);
  const isNew = index == null;
  const dirty = isNew ? !!(d.name || d.nameHi || d.imageUrl) : !sameJson(start, d);

  const remove = async () => {
    if (await confirm({ title: "Delete this category?", message: "It disappears from the portal once you save. Items in it stay, but need a new category.", confirmLabel: "Delete", tone: "danger" })) onDelete();
  };

  return (
    <FormSheet title={isNew ? "New category" : "Category"} onClose={onClose} dirty={dirty} onSave={() => onApply({ ...d, name: d.name.trim() })} canSave={!!d.name.trim()} saveLabel="Done" tall>
      <div className="space-y-4">
        <FieldBlock label="Name"><TextInput aria-label="Category name" value={d.name} autoFocus={isNew} onChange={(e) => setD({ ...d, name: e.target.value })} /></FieldBlock>
        <FieldBlock label="Name in Hindi (optional)" hint={HI_NOTE}>
          <TextInput aria-label="Category name in Hindi (optional)" lang="hi" value={d.nameHi || ""} onChange={(e) => setD({ ...d, nameHi: e.target.value })} />
        </FieldBlock>

        <div>
          <span className="mb-1 block text-micro text-mute">Cover picture</span>
          <div className="flex items-center gap-3">
            {d.imageUrl ? <img src={d.imageUrl} alt="" className="h-14 w-14 rounded-control object-cover" /> : <div className="h-14 w-14 rounded-control bg-paper" />}
            <PortalUploadButton label={d.imageUrl ? "Change cover" : "Upload cover"} accept="image/jpeg,image/png,image/webp" onUploaded={(u) => { setD((x: any) => ({ ...x, imageUrl: u[0] })); onUploaded(); }} />
            {d.imageUrl && <TextButton tone="risk" onClick={() => setD({ ...d, imageUrl: "" })} className="!h-11 text-[15px]">Remove</TextButton>}
          </div>
        </div>

        <SwitchRow label="Visible on the portal" checked={d.visible !== false} onChange={(v) => setD({ ...d, visible: v })} />

        {!isNew && (
          <div>
            <span className="mb-1 block text-micro text-mute">Order (applies right away)</span>
            <Group>
              <ActionRow icon={<ArrowUpIcon size={20} />} label="Move up" disabled={index === 0} onClick={() => onMove(-1)} />
              <ActionRow icon={<ArrowUpIcon size={20} className="rotate-180" />} label="Move down" disabled={index === count - 1} onClick={() => onMove(1)} />
            </Group>
          </div>
        )}

        {!isNew && (
          <Group>
            <ActionRow danger icon={<TrashIcon size={20} />} label="Delete category" onClick={remove} />
          </Group>
        )}
      </div>
    </FormSheet>
  );
}

/* ---- Scheme ---- */

export function PortalSchemeSheet({ initial, isNew, onApply, onDelete, onClose }: {
  initial: any; isNew: boolean; onApply: (scheme: any) => void; onDelete: () => void; onClose: () => void;
}) {
  const start = { title: "", description: "", titleHi: "", descriptionHi: "", active: true, ...initial, startsAt: toDateInput(initial?.startsAt), endsAt: toDateInput(initial?.endsAt) };
  const [d, setD] = useState<any>(start);
  const dirty = isNew ? !!(d.title || d.description || d.titleHi || d.descriptionHi || d.startsAt || d.endsAt) : !sameJson(start, d);
  const badRange = !!(d.startsAt && d.endsAt && d.endsAt < d.startsAt);

  const remove = async () => {
    if (await confirm({ title: "Delete this scheme?", message: "It disappears from the portal once you save.", confirmLabel: "Delete", tone: "danger" })) onDelete();
  };

  return (
    <FormSheet title={isNew ? "New scheme" : "Scheme"} onClose={onClose} dirty={dirty} onSave={() => onApply({ ...d, title: d.title.trim() })} canSave={!!d.title.trim() && !badRange} saveLabel="Done" tall>
      <div className="space-y-4">
        <FieldBlock label="Title"><TextInput aria-label="Scheme title" value={d.title} autoFocus={isNew} onChange={(e) => setD({ ...d, title: e.target.value })} /></FieldBlock>
        <FieldBlock label="Description"><TextArea aria-label="Description" rows={2} value={d.description || ""} onChange={(e) => setD({ ...d, description: e.target.value })} /></FieldBlock>
        <div className="grid grid-cols-2 gap-3">
          <FieldBlock label="Starts"><TextInput aria-label="Starts" type="date" value={d.startsAt} max={d.endsAt || undefined} onChange={(e) => setD({ ...d, startsAt: e.target.value })} /></FieldBlock>
          <FieldBlock label="Ends"><TextInput aria-label="Ends" type="date" value={d.endsAt} min={d.startsAt || undefined} onChange={(e) => setD({ ...d, endsAt: e.target.value })} /></FieldBlock>
        </div>
        {badRange && <p role="alert" className="text-caption text-bad-600">The end date is before the start date.</p>}
        <p className="-mt-2 text-caption text-mute">Customers see a scheme only while it is active and today falls between its start and end dates.</p>
        <SwitchRow label="Active" checked={d.active !== false} onChange={(v) => setD({ ...d, active: v })} />
        <FieldBlock label="Title in Hindi (optional)" hint={HI_NOTE}><TextInput aria-label="Scheme title in Hindi (optional)" lang="hi" value={d.titleHi || ""} onChange={(e) => setD({ ...d, titleHi: e.target.value })} /></FieldBlock>
        <FieldBlock label="Description in Hindi (optional)"><TextInput aria-label="Description in Hindi (optional)" lang="hi" value={d.descriptionHi || ""} onChange={(e) => setD({ ...d, descriptionHi: e.target.value })} /></FieldBlock>
        {!isNew && <Group><ActionRow danger icon={<TrashIcon size={20} />} label="Delete scheme" onClick={remove} /></Group>}
      </div>
    </FormSheet>
  );
}

/* ---- Portal item ---- */

export function PortalItemSheet({ initial, inventory, categories, saving, error, onSave, onDelete, onUploaded, onClose }: {
  initial: any; inventory: any[]; categories: any[]; saving: boolean; error: string;
  onSave: (item: any) => void; onDelete: () => void; onUploaded: () => void; onClose: () => void;
}) {
  const [d, setD] = useState<any>(initial);
  const isNew = !initial._id;
  const dirty = !sameJson(initial, d);

  return (
    <FormSheet title={isNew ? "New portal item" : "Portal item"} onClose={onClose} dirty={dirty} onSave={() => onSave(d)} canSave={!!d.name.trim()} saving={saving} saveLabel="Save item" tall>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-control bg-bad-50 px-3 py-2 text-caption text-bad-600">{error}</p>}
        <FieldBlock label="Pick from inventory (optional)">
          <SelectInput aria-label="Pick from inventory" value={d.item || ""} onChange={(e) => {
            const inv = inventory.find((x) => x._id === e.target.value);
            setD((x: any) => ({ ...x, item: e.target.value, name: x.name || inv?.name || "" }));
          }}>
            <option value="">None</option>
            {inventory.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
          </SelectInput>
        </FieldBlock>
        <FieldBlock label="Name shown to customers"><TextInput aria-label="Display name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></FieldBlock>
        <FieldBlock label="Short description"><TextArea aria-label="Short description" rows={2} value={d.description || ""} onChange={(e) => setD({ ...d, description: e.target.value })} /></FieldBlock>
        <FieldBlock label="Name in Hindi (optional)" hint={HI_NOTE}><TextInput aria-label="Name in Hindi (optional)" lang="hi" value={d.nameHi || ""} onChange={(e) => setD({ ...d, nameHi: e.target.value })} /></FieldBlock>
        <FieldBlock label="Description in Hindi (optional)"><TextArea aria-label="Description in Hindi (optional)" lang="hi" rows={2} value={d.descriptionHi || ""} onChange={(e) => setD({ ...d, descriptionHi: e.target.value })} /></FieldBlock>
        <FieldBlock label="Category">
          <SelectInput aria-label="Category" value={d.categoryId || ""} onChange={(e) => setD({ ...d, categoryId: e.target.value })}>
            <option value="">Choose a category</option>
            {categories.filter((c) => c._id).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
          </SelectInput>
          {categories.some((c) => !c._id && c.name?.trim()) && <p className="mt-1.5 text-caption text-warn-700">New categories appear in this list after you press Save changes on the Categories tab.</p>}
        </FieldBlock>

        <div>
          <span className="mb-1 block text-micro text-mute">Photos and video</span>
          {(d.photos || []).length > 0 && (
            <div className="mb-3 flex flex-wrap gap-3">
              {(d.photos || []).map((u: string, k: number) => (
                <div key={u} className="relative">
                  <img src={u} alt={`Photo ${k + 1}`} className="h-16 w-16 rounded-control object-cover" />
                  <button type="button" aria-label="Remove photo" onClick={() => setD({ ...d, photos: d.photos.filter((x: string) => x !== u) })}
                    className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border border-line bg-card text-[12px] text-ink shadow before:absolute before:-inset-2.5 before:content-['']">✕</button>
                </div>
              ))}
            </div>
          )}
          {d.videoUrl && <p className="mb-2 break-all text-caption text-mute">Video: {d.videoUrl}</p>}
          <div className="flex flex-wrap items-start gap-2">
            <PortalUploadButton label="Upload photos" accept="image/jpeg,image/png,image/webp" multiple onUploaded={(urls) => { setD((x: any) => ({ ...x, photos: [...(x.photos || []), ...urls].slice(0, 10) })); onUploaded(); }} />
            <PortalUploadButton label={d.videoUrl ? "Replace video" : "Upload video"} accept="video/mp4,video/webm,video/quicktime" onUploaded={(u) => { setD((x: any) => ({ ...x, videoUrl: u[0] })); onUploaded(); }} />
            {d.videoUrl && <TextButton tone="risk" onClick={() => setD({ ...d, videoUrl: "" })} className="!h-11 text-[15px]">Remove video</TextButton>}
          </div>
          <div className="mt-3 space-y-2">
            <AddByLink placeholder="Add photo by link (https)" onAdd={(u) => setD((x: any) => ({ ...x, photos: [...(x.photos || []), u].slice(0, 10) }))} />
            <AddByLink placeholder="Add video by link (https)" onAdd={(u) => setD((x: any) => ({ ...x, videoUrl: u }))} />
          </div>
          <p className="mt-2 text-caption text-mute">Up to 10 photos (resized automatically) and one video up to 40 MB. Keep videos short (under a minute).</p>
        </div>

        <SwitchRow label="Show on portal" checked={!!d.show} onChange={(v) => setD({ ...d, show: v })} />
        {!isNew && <Group><ActionRow danger icon={<TrashIcon size={20} />} label="Remove from portal" onClick={onDelete} /></Group>}
      </div>
    </FormSheet>
  );
}
