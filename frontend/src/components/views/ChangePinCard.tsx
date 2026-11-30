import { useState } from "react";
import { Lock } from "lucide-react";
import { api } from "../../lib/api";
import { useAppStore } from "../../store/useAppStore";
import { FieldBlock, FormSheet } from "../ui/blocks";
import { Group, GroupLabel, GroupRow, TextInput } from "../ui/kit";

/* ---- Change PIN ----
 * A row in Settings. Tapping it opens one sheet with the three PIN boxes (it used to walk through them one
 * at a time on the page). A new PIN is 4 to 6 digits; the current PIN box is more forgiving (up to 12)
 * because it only has to match whatever the PIN already is. Changing the PIN signs out every other device;
 * this one gets a fresh token back so the person changing it stays signed in. */

const MIN = 4;
const MAX = 6;
const CURRENT_MAX = 12;
const numOnly = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);
const pinClass = "text-center font-semibold tracking-[0.4em]";

export function ChangePinCard() {
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);

  return (
    <>
      <GroupLabel>Security</GroupLabel>
      <Group>
        <GroupRow onClick={() => { setChanged(false); setOpen(true); }} chevron className="min-h-[56px]">
          <div className="flex items-center gap-3">
            <Lock size={20} aria-hidden="true" className="text-mute" />
            <span className="text-[16px] text-ink">Change PIN</span>
          </div>
        </GroupRow>
      </Group>
      {changed && <p role="status" className="mt-2 rounded-control bg-good-50 px-3 py-2 text-caption text-good-600">PIN changed. Other devices will need the new PIN.</p>}
      {open && <ChangePinSheet onClose={() => setOpen(false)} onChanged={() => { setOpen(false); setChanged(true); }} />}
    </>
  );
}

function ChangePinSheet({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const canSave = cur.length >= MIN && next.length >= MIN && again.length >= MIN && !saving;
  const dirty = !!(cur || next || again);

  const save = async () => {
    if (!canSave) return;
    setError("");
    if (again !== next) { setError("The new PINs don't match. Try again."); setNext(""); setAgain(""); return; }
    setSaving(true);
    try {
      const res: any = await api.auth.changePin(cur, again);
      if (res?.token) api.setToken(res.token);
      useAppStore.getState().showToast("PIN changed");
      onChanged();
    } catch (err: any) {
      setError(err?.message || "Current PIN is incorrect.");
      setCur("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormSheet title="Change PIN" onClose={onClose} dirty={dirty} onSave={save} canSave={canSave} saving={saving} saveLabel="Save PIN">
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-control bg-bad-50 px-3 py-2 text-caption text-bad-600">{error}</p>}
        <FieldBlock label="Current PIN">
          <TextInput type="password" inputMode="numeric" autoComplete="off" maxLength={CURRENT_MAX} value={cur} placeholder="••••" className={pinClass} autoFocus
            onChange={(e) => setCur(numOnly(e.target.value, CURRENT_MAX))} />
        </FieldBlock>
        <FieldBlock label={`New PIN (${MIN} to ${MAX} digits)`}>
          <TextInput type="password" inputMode="numeric" autoComplete="off" maxLength={MAX} value={next} placeholder="••••" className={pinClass}
            onChange={(e) => setNext(numOnly(e.target.value, MAX))} />
        </FieldBlock>
        <FieldBlock label="New PIN again">
          <TextInput type="password" inputMode="numeric" autoComplete="off" maxLength={MAX} value={again} placeholder="••••" className={pinClass}
            onChange={(e) => setAgain(numOnly(e.target.value, MAX))} />
        </FieldBlock>
        <p className="text-caption text-mute">Changing your PIN signs out every other device.</p>
      </div>
    </FormSheet>
  );
}
