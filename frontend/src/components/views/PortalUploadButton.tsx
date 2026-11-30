import { useRef, useState } from "react";
import { Upload, Loader2, Link2 } from "lucide-react";
import { uploadPortalFile } from "../../lib/portalUpload";
import { SecondaryButton, TextInput, cx } from "../ui/kit";

const matches = (file: File, accept: string) => accept.split(",").some((t) => t.trim() === file.type);

/** Pick files (or drag them in on a computer) → uploads to Cloudinary → reports the resulting URLs. */
export function PortalUploadButton({ label, accept, multiple, onUploaded }: {
  label: string; accept: string; multiple?: boolean; onUploaded: (urls: string[]) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");

  const run = async (files: File[]) => {
    if (!files.length) return;
    const ok = files.filter((f) => matches(f, accept));
    if (!ok.length) { setError("That file type isn't allowed here."); return; }
    setBusy(true); setError("");
    const urls: string[] = [];
    try {
      for (const f of multiple ? ok : ok.slice(0, 1)) { setPct(0); urls.push(await uploadPortalFile(f, setPct)); }
    } catch (err: any) {
      setError(err.message || "Upload failed");
    } finally {
      setBusy(false);
      if (urls.length) onUploaded(urls);
    }
  };

  return (
    <div
      className={cx("inline-flex flex-col gap-1 rounded-control transition", over && "ring-2 ring-brand-500/40")}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); run(Array.from(e.dataTransfer.files)); }}
    >
      <SecondaryButton size="md" full={false} disabled={busy} onClick={() => ref.current?.click()} className="flex items-center gap-2 px-4 !text-[15px]">
        {busy ? <Loader2 size={16} aria-hidden="true" className="animate-spin" /> : <Upload size={16} aria-hidden="true" />}
        {busy ? `Uploading ${pct}%` : label}
      </SecondaryButton>
      <input ref={ref} type="file" accept={accept} multiple={multiple} className="hidden" onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ""; run(f); }} />
      {error && <span role="alert" className="max-w-xs px-1 text-caption text-bad-600">{error}</span>}
    </div>
  );
}

/** Optional: add media that already lives online by pasting its https link. */
export function AddByLink({ placeholder, onAdd }: { placeholder: string; onAdd: (url: string) => void }) {
  const [v, setV] = useState("");
  const [err, setErr] = useState("");
  const add = () => {
    if (!/^https:\/\//i.test(v.trim())) { setErr("Link must start with https://"); return; }
    onAdd(v.trim()); setV(""); setErr("");
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Link2 size={18} aria-hidden="true" className="shrink-0 text-mute" />
        <TextInput aria-label={placeholder} className="min-w-0 flex-1" placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} />
        <SecondaryButton size="md" full={false} onClick={add} className="shrink-0 px-4">Add</SecondaryButton>
      </div>
      {err && <span role="alert" className="px-1 text-caption text-bad-600">{err}</span>}
    </div>
  );
}
