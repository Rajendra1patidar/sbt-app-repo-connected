import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { api } from "../../lib/api";
import { ActionRow, DetailRow } from "../ui/blocks";
import { Group, GroupLabel, GroupRow, StatusChip, TextButton, type ChipTone } from "../ui/kit";

/* ---- Backups (owner only) ---- */

type RunStatus = "running" | "ok" | "error" | "skipped";

interface JobRun {
  job: string;
  day: string;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  summary: string;
  error: string;
}

interface BackupStatus {
  ready: boolean;
  problem: string | null;
  destinations: { telegram: boolean; email: boolean; emailDays: string[] };
  lastGoodBackup: {
    at: string;
    day: string;
    summary: string;
    sizeBytes: number | null;
    totalDocs: number | null;
    delivered: string[];
  } | null;
  lastBackupAttempt: JobRun | null;
  jobs: JobRun[];
}

const JOB_LABELS: Record<string, string> = {
  reconciliation: "Books check",
  reorder: "Low-stock alerts",
  deadStock: "Dead-stock alerts",
  credit: "Credit alerts",
  dailyReport: "Daily report",
  backup: "Backup",
  retention: "Old-data clean-up",
};

const STATUS_CHIP: Record<RunStatus, { label: string; tone: ChipTone }> = {
  ok: { label: "Done", tone: "gain" },
  skipped: { label: "Skipped", tone: "neutral" },
  running: { label: "Running", tone: "caution" },
  error: { label: "Failed", tone: "risk" },
};

function when(iso?: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function fmtSize(bytes?: number | null): string {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function whereItGoes(d: BackupStatus["destinations"]): string {
  const parts: string[] = [];
  if (d.telegram) parts.push("Telegram every night");
  if (d.email) parts.push(`email every ${d.emailDays.join(" and ")}`);
  return parts.length ? parts.join(", ") : "nowhere yet (set up Telegram, or BACKUP_EMAIL_TO)";
}

// The nightly backup goes to Telegram (and by email once a week). This card shows
// whether that is working, and lets the owner download the same encrypted file by hand.
export function BackupCard() {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [showJobs, setShowJobs] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s: BackupStatus = await api.backup.status();
        if (!cancelled) setStatus(s);
      } catch (err: any) {
        if (!cancelled) setLoadError(err?.message || "Couldn't load the backup status.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const runDownload = async () => {
    setDownloading(true);
    setDownloadError("");
    try {
      await api.backup.download();
    } catch (err: any) {
      setDownloadError(err?.message || "The download failed. Try again.");
    } finally {
      setDownloading(false);
    }
  };

  const good = status?.lastGoodBackup || null;
  const attempt = status?.lastBackupAttempt || null;
  const lastFailed = !!attempt && attempt.status === "error" && (!good || new Date(attempt.startedAt) > new Date(good.at));

  // One word for the state of the whole thing, next to the heading.
  const headline: { tone: ChipTone; label: string } | null = !status ? null
    : !status.ready ? { tone: "caution", label: "Not running" }
    : lastFailed ? { tone: "risk", label: "Last attempt failed" }
    : good ? { tone: "gain", label: "Working" }
    : { tone: "draft", label: "No backup yet" };

  const details = [fmtSize(good?.sizeBytes), good?.totalDocs ? `${good.totalDocs.toLocaleString("en-IN")} records` : ""].filter(Boolean).join(" · ");

  return (
    <>
      <GroupLabel right={headline ? <StatusChip tone={headline.tone} small>{headline.label}</StatusChip> : undefined}>Backups</GroupLabel>

      {loadError && <p role="alert" className="mb-2 rounded-control bg-bad-50 px-3 py-2 text-caption text-bad-600">{loadError}</p>}

      {status && !status.ready && (
        <p className="mb-2 rounded-control bg-warn-50 px-3 py-2 text-caption text-warn-700">
          Backups are not running yet: {status.problem}. Fix this on Render (Environment tab), redeploy, then come back here.
        </p>
      )}

      {lastFailed && attempt && (
        <p role="alert" className="mb-2 rounded-control bg-bad-50 px-3 py-2 text-caption text-bad-600">
          The last backup attempt ({when(attempt.startedAt)}) failed: {attempt.error || "unknown error"}
        </p>
      )}

      <Group>
        {status && status.ready && (
          <>
            {good ? (
              <>
                <DetailRow label="Last backup">{when(good.at)}</DetailRow>
                {details && <DetailRow label="Size">{details}</DetailRow>}
                {good.delivered.length > 0 && <DetailRow label="Sent by">{good.delivered.join(" and ")}</DetailRow>}
              </>
            ) : (
              <p className="px-4 py-4 text-[15px] text-mute">No backup yet. The first one is made tonight with the other nightly jobs.</p>
            )}
            <DetailRow label="Goes to">{whereItGoes(status.destinations)}</DetailRow>
          </>
        )}
        <ActionRow
          icon={downloading ? <Loader2 size={20} aria-hidden="true" className="animate-spin" /> : <Download size={20} aria-hidden="true" />}
          label="Download backup" disabled={downloading || (!!status && !status.ready)} onClick={runDownload}
        />
      </Group>
      <p className="mt-2 px-1 text-caption text-mute">
        An encrypted file with everything in the app. You need your BACKUP_PASSPHRASE to open it (see BACKUPS.md in the repo).
      </p>
      {downloadError && <p role="alert" className="mt-2 px-1 text-caption text-bad-600">{downloadError}</p>}

      {status && status.jobs.length > 0 && (
        <>
          <GroupLabel right={<TextButton onClick={() => setShowJobs((v) => !v)} className="!h-8 text-[14px]">{showJobs ? "Hide" : "Show"}</TextButton>}>Nightly jobs</GroupLabel>
          {showJobs && (
            <Group>
              {status.jobs.map((j) => {
                const st = STATUS_CHIP[j.status] || STATUS_CHIP.skipped;
                return (
                  <GroupRow key={j.job} className="min-h-[60px] py-2">
                    <div className="flex w-full min-w-0 items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[16px] font-medium text-ink">{JOB_LABELS[j.job] || j.job}</p>
                        <p className="break-words text-caption text-mute">{j.error || j.summary || "-"}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <StatusChip tone={st.tone} small>{st.label}</StatusChip>
                        <p className="text-caption text-mute">{when(j.startedAt)}</p>
                      </div>
                    </div>
                  </GroupRow>
                );
              })}
            </Group>
          )}
        </>
      )}
    </>
  );
}
