import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { api } from "../../lib/api";
import { confirm } from "../../lib/confirm";
import { FieldBlock, FormSheet, ActionRow } from "../ui/blocks";
import { PlusIcon, TrashIcon } from "../ui/icons";
import { Avatar, Group, GroupLabel, GroupRow, IconButton, TextInput } from "../ui/kit";

/* ---- Staff accounts: create/list/remove logins that share the owner's business data ----
 * Adding a login is a task, so it opens as a sheet. Removing one deletes the login for good (no Undo
 * toast), so it asks first. */

const numOnly = (v: string) => v.replace(/\D/g, "").slice(0, 6);

export function StaffManagementCard() {
  const [staff, setStaff] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [ownerOnly, setOwnerOnly] = useState(false); // true if a staff account is viewing this (backend blocks it)
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    api.staff
      .list()
      .then(setStaff)
      .catch((err: any) => setOwnerOnly(err?.status === 403))
      .finally(() => setLoading(false));
  }, []);

  const removeStaffAccount = async (m: any) => {
    const who = m.name || m.email;
    if (!(await confirm({ title: `Remove ${who}'s account?`, message: "Their login is deleted and can't be brought back. You can add a new one any time.", confirmLabel: "Remove", tone: "danger" }))) return;
    setError("");
    setRemovingId(m.id);
    try {
      await api.staff.remove(m.id);
      setStaff((s) => s.filter((x) => x.id !== m.id));
    } catch (err: any) {
      setError(err?.message || "Couldn't remove that account");
    } finally {
      setRemovingId(null);
    }
  };

  // A staff login can't create other staff — that's enforced server-side,
  // this just avoids showing them a form that would only 403.
  if (ownerOnly) {
    return (
      <>
        <GroupLabel>Staff accounts</GroupLabel>
        <p className="px-1 text-caption text-mute">Only the business owner can manage staff accounts.</p>
      </>
    );
  }

  return (
    <>
      <GroupLabel right={!loading && staff.length > 0 ? <span>{staff.length}</span> : undefined}>Staff accounts</GroupLabel>
      <p className="mb-2 px-1 text-caption text-mute">
        Staff log in on their own and see your business data, scoped the same way yours is. A large manual purchase they create above your approval limit waits for your review instead of going through right away.
      </p>
      {error && <p role="alert" className="mb-2 rounded-control bg-bad-50 px-3 py-2 text-caption text-bad-600">{error}</p>}
      <Group>
        {loading ? (
          <p className="px-4 py-5 text-center text-[15px] text-mute">Loading…</p>
        ) : staff.map((m) => (
          <GroupRow key={m.id} className="min-h-[60px] py-2">
            <div className="flex w-full min-w-0 items-center gap-3">
              <Avatar name={m.name || m.email} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[16px] font-medium text-ink">{m.name || m.email}</p>
                {m.name && <p className="truncate text-caption text-mute">{m.email}</p>}
              </div>
              <IconButton label={`Remove ${m.name || m.email}'s account`} tone="danger" onClick={() => removeStaffAccount(m)} disabled={removingId === m.id}>
                {removingId === m.id ? <Loader2 size={18} className="animate-spin" /> : <TrashIcon size={20} />}
              </IconButton>
            </div>
          </GroupRow>
        ))}
        {!loading && <ActionRow icon={<PlusIcon size={20} />} label="Add staff account" onClick={() => { setError(""); setAdding(true); }} />}
      </Group>
      {adding && <AddStaffSheet onClose={() => setAdding(false)} onCreated={(created) => { setStaff((s) => [...s, created]); setAdding(false); }} />}
    </>
  );
}

function AddStaffSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (m: any) => void }) {
  const [form, setForm] = useState({ name: "", email: "", pin: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = !!(form.name || form.email || form.pin);

  const save = async () => {
    setError("");
    if (!form.email.trim()) { setError("Email is required"); return; }
    if (!/^\d{4,6}$/.test(form.pin)) { setError("PIN must be 4 to 6 digits"); return; }
    setSaving(true);
    try {
      const created = await api.staff.create({ email: form.email.trim(), pin: form.pin, name: form.name.trim() || undefined });
      onCreated(created);
    } catch (err: any) {
      setError(err?.message || "Couldn't create that staff account");
      setSaving(false);
    }
  };

  return (
    <FormSheet title="New staff account" onClose={onClose} dirty={dirty} onSave={save} canSave={!!form.email.trim() && form.pin.length >= 4} saving={saving} saveLabel="Add account">
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-control bg-bad-50 px-3 py-2 text-caption text-bad-600">{error}</p>}
        <FieldBlock label="Name (optional)">
          <TextInput value={form.name} placeholder="e.g. Suresh" autoFocus onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </FieldBlock>
        <FieldBlock label="Email">
          <TextInput type="email" value={form.email} placeholder="name@example.com" autoCapitalize="none" autoCorrect="off" onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
        </FieldBlock>
        <FieldBlock label="PIN (4 to 6 digits)">
          <TextInput type="password" inputMode="numeric" autoComplete="off" value={form.pin} placeholder="••••" onChange={(e) => setForm((f) => ({ ...f, pin: numOnly(e.target.value) }))} />
        </FieldBlock>
      </div>
    </FormSheet>
  );
}
