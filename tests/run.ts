/**
 * The test runner.
 *
 * `npm test` used to be a chain of `&&`: the first file that failed stopped
 * the rest, so one broken test hid every test after it and a change that
 * broke two things looked like a change that broke one. Every file is run
 * here whatever the others did, and the summary says which ones failed.
 *
 *   npm test                  every file, one after another
 *   npm test -- pdf office    only files whose name contains one of these
 *   npm test -- -j 4          up to four files at once. Each test has its own
 *                             state directory and port, but the ones that
 *                             start Chromium fight over it and over the CPU
 *                             (a download test lost its page), so those run
 *                             one at a time, beside the others.
 *   npm test -- --changed     only files a change can reach: whose imports lead to a
 *                             file changed against origin/main (or --changed <ref>),
 *                             committed or not (tests/affected.ts). The quick check
 *                             before a push; CI still runs everything.
 *   npm test -- --no-ui       leave out the ui-* files, which drive the built app
 *   npm test -- --shard 2/4   the second of four slices of the files (every third one, in name order, the fourth the photo files), for CI to run on
 *                             separate machines: the browser files run one at a time, so a single machine's wall time is
 *                             the sum of them (28 of the test job's 41 minutes), and a second machine is the only way
 *                             to shorten it that does not make Chromium fight itself for the CPU.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { affectedTests, changedFiles } from "./affected";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);

const args = process.argv.slice(2);
let jobs = 1;
let changedAgainst: string | null = null;
let noUi = false;
let shard: [number, number] | null = null;
const filters: string[] = [];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "-j" || args[i] === "--jobs") jobs = Math.max(1, Number(args[++i]) || 1);
  else if (args[i] === "--changed") changedAgainst = args[i + 1] && !args[i + 1].startsWith("-") ? args[++i] : "origin/main";
  else if (args[i] === "--no-ui") noUi = true;
  else if (args[i] === "--needs") i += 1;
  else if (args[i] === "--shard") {
    const m = /^(\d+)\/(\d+)$/.exec(args[++i] ?? "");
    if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) { console.error("--shard takes k/n, e.g. 2/3"); process.exit(1); }
    shard = [Number(m[1]), Number(m[2])];
  }
  else filters.push(args[i]);
}

const root = path.join(here, "..");
const reached = changedAgainst ? new Set(affectedTests(root, changedFiles(root, changedAgainst))) : null;
const files = fs
  .readdirSync(here)
  .filter((name) => name.endsWith(".test.ts"))
  .filter((name) => filters.length === 0 || filters.some((f) => name.includes(f)))
  .filter((name) => !reached || reached.has(name))
  .filter((name) => !noUi || !name.startsWith("ui-"))
  .sort();
/* A slice: every n-th file in name order, so the slow ones (ui-*, e2e-*) are spread across slices instead of sitting together in one.
   The exception is a file that needs Autora Photo's own build (a Rust program, the slowest thing CI builds, about ten minutes): those
   go to the last slice, so only one machine has to compile it (`npm test -- --shard 4/4 --needs photo` says whether a slice has any).
   With more than two slices that machine takes the photo files alone, because its compile already costs what the others spend on their
   share of the rest; with two or one it also takes its share. */
const needsPhoto = (name: string) => /photo/.test(name);
const sliced = !shard ? [...files] : (() => {
  const [k, n] = shard;
  const rest = files.filter((f) => !needsPhoto(f));
  const lanes = n > 2 ? n - 1 : n;
  const mine = k <= lanes ? rest.filter((_, i) => i % lanes === k - 1) : [];
  return [...mine, ...(k === n ? files.filter(needsPhoto) : [])].sort();
})();
files.length = 0;
files.push(...sliced);
if (shard) console.log(`Slice ${shard[0]} of ${shard[1]}: ${files.length} test files.`);
// What a slice needs built, for CI to build only that: `npm test -- --shard 2/3 --needs photo` prints "yes" or "no" and stops.
const needsAt = args.indexOf("--needs");
if (needsAt >= 0) { console.log(files.some(needsPhoto) ? "yes" : "no"); process.exit(0); }
let skipped3d = 0;
if (reached) console.log(`${files.length} test files reach what changed against ${changedAgainst}.`);
/* The tests that import Autora 3D's source cannot load without its own install (`npm --prefix autora-3d ci`). Off CI they are
   left out, saying so, rather than failing as if the modeller were broken; CI installs it and runs them (it sets CI). */
if (!process.env.CI && !fs.existsSync(path.join(root, "autora-3d", "node_modules"))) {
  const needs3d = files.filter((name) => /["']\.\.\/autora-3d\//.test(fs.readFileSync(path.join(here, name), "utf8")));
  if (needs3d.length) {
    console.log(`Skipped ${needs3d.length} that need autora-3d installed (npm --prefix autora-3d ci): ${needs3d.join(", ")}`);
    skipped3d = needs3d.length;
    const keep = files.filter((name) => !needs3d.includes(name));
    files.length = 0;
    files.push(...keep);
  }
}

if (files.length === 0) {
  if (reached || skipped3d) {
    if (skipped3d) process.exit(0);
    console.log("No test file reaches the files that changed.");
    process.exit(0);
  }
  console.error(filters.length ? `No tests match ${filters.join(", ")}` : "No tests found in tests/*.test.ts");
  process.exit(1);
}

type Result = { file: string; ok: boolean; ms: number; code: number | null };

/** The longest a test file may run, in seconds (the slowest takes about two minutes). */
const LIMIT_S = Number(process.env.AUTORA_TEST_TIMEOUT_S) || 900;

function run(file: string): Promise<Result> {
  const started = Date.now();
  const serial = jobs === 1;
  if (serial) console.log(`\n== ${file} ==`);
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", path.join(here, file)],
      // Serial runs print as they go; parallel ones keep each file's output
      // together and print it when the file ends.
      { stdio: serial ? "inherit" : ["ignore", "pipe", "pipe"], env: { ...process.env, NODE_ENV: "development" } },
    );
    let out = "";
    if (!serial) {
      child.stdout?.on("data", (d) => { out += d; });
      child.stderr?.on("data", (d) => { out += d; });
    }
    let done = false;
    const finish = (code: number | null, note = "") => {
      if (done) return;
      done = true;
      clearTimeout(limit);
      if (!serial) {
        child.stdout?.destroy();
        child.stderr?.destroy();
        process.stdout.write(`\n== ${file} ==\n${out}${note}`);
      } else if (note) process.stdout.write(note);
      resolve({ file, ok: code === 0, code, ms: Date.now() - started });
    };
    /* A file that never ends (a hang) must be a named failure, not a CI run that goes on for hours: it is killed after
       LIMIT seconds. */
    const limit = setTimeout(() => {
      child.kill("SIGKILL");
      finish(null, `\n${file} did not finish in ${LIMIT_S} seconds and was stopped.\n`);
    }, LIMIT_S * 1000);
    /* `exit`, not only `close`: a test that leaves a process behind (a server, a fake CLI) keeps its output pipes open,
       and `close` then never comes for a file that has long finished. A moment is given for the last of its output. */
    child.on("exit", (code) => setTimeout(() => finish(code), 1500));
    child.on("close", (code) => finish(code));
  });
}

/** A test that starts a browser. */
const usesBrowser = (file: string) =>
  /chromium|playwright|LiveBrowser|launchBrowser|startApp\(/.test(fs.readFileSync(path.join(here, file), "utf8"));

const results: Result[] = [];
const browserQueue = jobs > 1 ? files.filter(usesBrowser) : [];
const queue = files.filter((f) => !browserQueue.includes(f));
const lane = async (q: string[]) => {
  for (let file = q.shift(); file; file = q.shift()) results.push(await run(file));
};
await Promise.all([
  ...Array.from({ length: Math.min(Math.max(jobs - (browserQueue.length ? 1 : 0), 1), queue.length || 1) }, () => lane(queue)),
  lane(browserQueue),
]);
results.sort((a, b) => (a.file < b.file ? -1 : 1));

const failed = results.filter((r) => !r.ok);
console.log(`\n${"-".repeat(52)}`);
for (const r of results) {
  console.log(`${r.ok ? "pass" : "FAIL"}  ${r.file.padEnd(26)} ${(r.ms / 1000).toFixed(1)}s`);
}
console.log(
  failed.length === 0
    ? `\nAll ${results.length} test files passed.`
    : `\n${failed.length} of ${results.length} test files failed: ${failed.map((f) => f.file).join(", ")}`,
);
process.exit(failed.length === 0 ? 0 : 1);
