import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { ChangePinCard } from "./ChangePinCard";
import { StaffManagementCard } from "./StaffManagementCard";
import { BackupCard } from "./BackupCard";
import { ITEM_CATEGORIES, ITEM_BRANDS } from "../../lib/constants";
import { api } from "../../lib/api";
import { useAppStore } from "../../store/useAppStore";
import { ActionRow, SelectInput } from "../ui/blocks";
import { CloseIcon, PlusIcon } from "../ui/icons";
import { Field, Group, GroupLabel, IconButton, PrimaryButton, SecondaryButton, TextInput } from "../ui/kit";

/* ---- Settings ----
 * One page and one Save button, in grouped sections: the business, item categories and brands, WhatsApp,
 * UPI, the staff approval limit, staff accounts, export, backups and the PIN. Everything you type waits for
 * "Save changes" at the bottom; staff accounts, export, backups and the PIN act on their own. A staff
 * login can read what the app needs from Settings but can't change any of it (the server refuses too) -
 * all they get here is their own PIN. */

const stable = (v: any): string => JSON.stringify(v, (_k, val) => (val && typeof val === "object" && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b))) : val));

export function SettingsView(props: any) {
  const role = useAppStore((s) => s.role);
  return role === "staff" ? <StaffSettingsView /> : <OwnerSettingsView {...props} />;
}

function StaffSettingsView() {
  return (
    <div className="px-5 pb-28 md:pb-12">
      <p className="mt-3 px-1 text-caption text-mute">Only the business owner can change settings. You can change your own PIN below.</p>
      <ChangePinCard />
    </div>
  );
}

/** A list of names you can remove, plus a box to add one (item categories, item brands). */
function TagList({ title, note, names, kind, onAdd, onRemove }: { title: string; note: string; names: string[]; kind: string; onAdd: (name: string) => void; onRemove: (name: string) => void }) {
  const [value, setValue] = useState("");
  const add = () => {
    const name = value.trim();
    if (!name) return;
    onAdd(name);
    setValue("");
  };
  return (
    <>
      <GroupLabel>{title}</GroupLabel>
      <p className="mb-2 px-1 text-caption text-mute">{note}</p>
      <Group className="p-4">
        <div className="flex flex-wrap gap-2">
          {names.map((n) => (
            <span key={n} className="inline-flex h-9 items-center gap-0.5 rounded-full bg-paper pl-3.5 pr-1 text-[14px] font-medium text-ink">
              {n}
              <IconButton label={`Remove ${kind} ${n}`} layout="compact" onClick={() => onRemove(n)}><CloseIcon size={14} /></IconButton>
            </span>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <TextInput value={value} aria-label={`New ${kind} name`} placeholder={`New ${kind} name`} className="min-w-0 flex-1"
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
          <SecondaryButton size="md" full={false} className="flex shrink-0 items-center gap-1 px-4" disabled={!value.trim()} onClick={add}><PlusIcon size={16} /> Add</SecondaryButton>
        </div>
      </Group>
    </>
  );
}

function OwnerSettingsView({ settings, setSettings }: any) {
  const withDefaults = (st: any) => ({ itemCategories: ITEM_CATEGORIES, itemBrands: ITEM_BRANDS, ...st });
  const [local, setLocal] = useState(() => withDefaults(settings));
  const [exporting, setExporting] = useState<"json" | "excel" | null>(null);
  const [exportError, setExportError] = useState("");
  const set = (k: string, v: any) => setLocal((s: any) => ({ ...s, [k]: v }));
  // Different from what is saved (a missing category/brand list counts as the defaults), whatever order the keys are in.
  const dirty = stable(local) !== stable(withDefaults(settings));

  const runExport = async (format: "json" | "excel") => {
    setExportError("");
    setExporting(format);
    try {
      if (format === "json") await api.dataExport.toJson();
      else await api.dataExport.toExcel();
    } catch (err: any) {
      setExportError(err.message || "Export failed");
    } finally {
      setExporting(null);
    }
  };

  const categories: string[] = local.itemCategories?.length ? local.itemCategories : ITEM_CATEGORIES;
  const addCategory = (name: string) => { if (!categories.some((c) => c.toLowerCase() === name.toLowerCase())) set("itemCategories", [...categories, name]); };
  const removeCategory = (name: string) => set("itemCategories", categories.filter((c) => c !== name));

  const brands: string[] = local.itemBrands?.length ? local.itemBrands : ITEM_BRANDS;
  const addBrand = (name: string) => { if (!brands.some((b) => b.toLowerCase() === name.toLowerCase())) set("itemBrands", [...brands, name]); };
  const removeBrand = (name: string) => set("itemBrands", brands.filter((b) => b !== name));

  const exportIcon = (format: "json" | "excel") => (exporting === format ? <Loader2 size={20} aria-hidden="true" className="animate-spin" /> : <Download size={20} aria-hidden="true" />);

  return (
    <div className="px-5 pb-28 md:pb-12">
      <GroupLabel>Business</GroupLabel>
      <Group className="space-y-4 p-4">
        <Field label="Organization name"><TextInput value={local.orgName || ""} placeholder="Acme Ltd." onChange={(e) => set("orgName", e.target.value)} /></Field>
        <Field label="Your name"><TextInput value={local.ownerName || ""} onChange={(e) => set("ownerName", e.target.value)} /></Field>
        <Field label="Address / Email"><TextInput value={local.email || ""} placeholder="Address or email" onChange={(e) => set("email", e.target.value)} /></Field>
        <Field label="Currency symbol">
          <SelectInput value={local.currency} onChange={(e) => set("currency", e.target.value)}>
            {["₹", "$", "€", "£"].map((c) => <option key={c} value={c}>{c}</option>)}
          </SelectInput>
        </Field>
      </Group>

      <TagList title="Item categories" kind="category" names={categories} onAdd={addCategory} onRemove={removeCategory}
        note="Used across Items, Orders and Inventory. Removing a category here won't change items already tagged with it." />
      <TagList title="Item brands" kind="brand" names={brands} onAdd={addBrand} onRemove={removeBrand}
        note="Used to filter and tag items on the Items page. Removing a brand here won't change items already tagged with it." />

      <GroupLabel>WhatsApp</GroupLabel>
      <Group className="p-4">
        <Field label="Business WhatsApp number (with country code)">
          <TextInput type="tel" value={local.businessWhatsApp || ""} placeholder="+91 98765 43210" onChange={(e) => set("businessWhatsApp", e.target.value)} />
        </Field>
      </Group>

      <GroupLabel>UPI payments (customer portal)</GroupLabel>
      <p className="mb-2 px-1 text-caption text-mute">
        Customers who owe money see a "Pay now" button on your portal. It opens GPay or PhonePe with the amount filled in, and the payment goes straight to this UPI ID. Leave it empty to hide the button.
      </p>
      <Group className="p-4">
        <Field label="Shop UPI ID">
          <TextInput value={local.upiId || ""} placeholder="shopname@okicici" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            onChange={(e) => set("upiId", e.target.value.trim())} />
        </Field>
      </Group>
      <p className="mt-2 px-1 text-caption text-mute">
        A business (merchant) UPI ID works best. Test it once with ₹1 from your own phone. Payments are not added to the app by themselves: when money arrives, record it in Payments as you do today.
      </p>

      <GroupLabel>Staff approval limit</GroupLabel>
      <p className="mb-2 px-1 text-caption text-mute">
        A manual purchase a staff member creates above this amount waits for your approval instead of going through right away. Set to 0 to turn this off. Your own purchases are never gated, whatever this says.
      </p>
      <Group className="p-4">
        <Field label={`Approval limit (${local.currency || "₹"})`}>
          <TextInput type="number" min={0} inputMode="decimal" value={local.approvalThreshold ?? 0} placeholder="0 = disabled"
            onChange={(e) => set("approvalThreshold", Number(e.target.value))} />
        </Field>
      </Group>

      <StaffManagementCard />

      <GroupLabel>Export your data</GroupLabel>
      <p className="mb-2 px-1 text-caption text-mute">
        Download everything (customers, items, orders, expenses, payments, purchases, ledger entries and more) as a single file. Useful as a manual backup, or to work with your data in Excel.
      </p>
      <Group>
        <ActionRow icon={exportIcon("excel")} label="Export to Excel" disabled={exporting !== null} onClick={() => runExport("excel")} />
        <ActionRow icon={exportIcon("json")} label="Export to JSON" disabled={exporting !== null} onClick={() => runExport("json")} />
      </Group>
      {exportError && <p role="alert" className="mt-2 px-1 text-caption text-bad-600">{exportError}</p>}

      <BackupCard />
      <ChangePinCard />

      <div className="mt-8">
        {dirty && <p className="mb-2 px-1 text-center text-caption text-mute">You have changes that aren't saved yet.</p>}
        <PrimaryButton disabled={!dirty} onClick={() => setSettings(local)}>Save changes</PrimaryButton>
      </div>
    </div>
  );
}
