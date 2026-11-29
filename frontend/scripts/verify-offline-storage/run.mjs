// Checks the offline storage code (the saved data copy and the queue of unsynced work) against a
// standards-compliant fake IndexedDB. Not part of the build; run it before changing that code.
//
//   cd frontend
//   npm install --no-save fake-indexeddb      (a one-off; --no-save leaves package.json alone)
//   node scripts/verify-offline-storage/run.mjs
//
// It bundles the REAL source files (src/lib/localDb.ts, dataCache.ts, offlineQueue.ts, ...) and runs
// each *.test.mjs here against them, simulating the app being closed and reopened, two tabs, a disk
// that fills up, and old data left in localStorage by the previous version.
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

try {
  require.resolve("fake-indexeddb");
} catch {
  console.error("\nThis check needs the fake-indexeddb package. Install it once (it is not added to package.json):\n\n  npm install --no-save fake-indexeddb\n");
  process.exit(1);
}

const { build } = await import("esbuild");
const out = path.join(here, ".build");
rmSync(out, { recursive: true, force: true });
await build({
  entryPoints: { "data-copy": path.join(here, "entry-data-copy.ts"), queue: path.join(here, "entry-queue.ts") },
  bundle: true,
  platform: "node",
  format: "esm",
  outdir: out,
  outExtension: { ".js": ".mjs" },
  define: { "import.meta.env": JSON.stringify({ VITE_API_URL: "http://localhost:5000" }) },
  logLevel: "error",
});

let failed = 0;
const files = readdirSync(here).filter((f) => f.endsWith(".test.mjs")).sort();
for (const file of files) {
  console.log(`\n=== ${file} ===`);
  const r = spawnSync(process.execPath, [path.join(here, file)], { stdio: "inherit" });
  if (r.status !== 0) failed++;
}
rmSync(out, { recursive: true, force: true });
console.log(failed ? `\n${failed} of ${files.length} files FAILED` : `\nAll ${files.length} test files passed.`);
process.exit(failed ? 1 : 0);
