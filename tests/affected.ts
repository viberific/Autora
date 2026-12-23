/**
 * Which test files a change can break: the ones whose imports reach a changed file.
 *
 * Read off the source with plain code (static `from "./x"` and `import("./x")`), so it costs nothing and needs no
 * build. A test that starts the app (tests/e2e-harness.ts) depends on server.ts, so a server change reaches it.
 * Used by `npm test -- --changed`; the full run is still what CI does.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SOURCE_DIRS = ["server", "src", "tests", "evals"];
const EXTENSIONS = [".ts", ".tsx", ".mts", ".js", ".mjs"];
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g;

/** Every source file the graph covers, relative to the root, with forward slashes. */
function sources(root: string): string[] {
  const out: string[] = ["server.ts"].filter((f) => fs.existsSync(path.join(root, f)));
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(rel); }
      else if (EXTENSIONS.some((x) => e.name.endsWith(x))) out.push(rel);
    }
  };
  for (const d of SOURCE_DIRS) if (fs.existsSync(path.join(root, d))) walk(d);
  return out;
}

function resolve(root: string, from: string, spec: string): string | null {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const tries = [base, ...EXTENSIONS.map((x) => base + x), ...EXTENSIONS.map((x) => `${base}/index${x}`), base.replace(/\.js$/, ".ts")];
  return tries.find((t) => fs.existsSync(path.join(root, t)) && fs.statSync(path.join(root, t)).isFile()) ?? null;
}

/**
 * What reaches a framed editor by other ways than an import: the Office editors' shims are read as text, and a test that drives a
 * built editor drives what it was built from. Who, and the files (or everything in the folder) it is made of.
 */
const MADE_OF: [string, string[]][] = [
  ["office/shims.mjs", ["office/shim", "src/frames"]],
  ["tests/office-piece.ts", ["office/shims.mjs", "office/patches", "office/vite", "office/host"]],
  ["tests/ui-pdf-menu.ts", ["spectra-editor/src/autora", "spectra-editor/overlay", "spectra-editor/overlay/renderer", "src/frames"]],
];
function filesOf(root: string, where: string): string[] {
  const full = path.join(root, where);
  if (!fs.existsSync(full)) return [];
  return fs.statSync(full).isFile() ? [where] : fs.readdirSync(full, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => `${where}/${e.name}`);
}

/** For each file, the files that import it. */
export function importedBy(root: string): Map<string, Set<string>> {
  const back = new Map<string, Set<string>>();
  const edge = (from: string, to: string) => {
    if (!back.has(to)) back.set(to, new Set());
    back.get(to)!.add(from);
  };
  for (const file of sources(root)) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const m of text.matchAll(IMPORT)) {
      const to = resolve(root, file, m[1]);
      if (to) edge(file, to);
    }
  }
  // The harness starts server.ts as a process rather than importing it.
  if (fs.existsSync(path.join(root, "tests/e2e-harness.ts"))) edge("tests/e2e-harness.ts", "server.ts");
  for (const [who, made] of MADE_OF) for (const f of made.flatMap((w) => filesOf(root, w))) edge(who, f);
  return back;
}

/** The files `entries` import, directly or not, themselves included: what a change to any of them can break there. */
export function dependsOn(root: string, entries: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length) {
    const f = queue.shift()!;
    if (seen.has(f) || !fs.existsSync(path.join(root, f))) continue;
    seen.add(f);
    for (const m of fs.readFileSync(path.join(root, f), "utf8").matchAll(IMPORT)) {
      const to = resolve(root, f, m[1]);
      if (to) queue.push(to);
    }
  }
  return seen;
}

/** Tests that read every source file from disk rather than importing it (the size ratchet): any source change reaches them. */
const READS_ALL_SOURCE = ["sizes.test.ts"];

/** The test files (names, as tests/run.ts lists them) that `changed` files can reach. */
export function affectedTests(root: string, changed: readonly string[]): string[] {
  const back = importedBy(root);
  const seen = new Set<string>();
  const queue = changed.map((f) => f.replace(/\\/g, "/"));
  while (queue.length) {
    const f = queue.shift()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const by of back.get(f) ?? []) queue.push(by);
  }
  const tests = [...seen].filter((f) => /^tests\/[^/]+\.test\.ts$/.test(f)).map((f) => f.slice("tests/".length));
  const source = changed.some((f) => /\.tsx?$/.test(f) && !f.replace(/\\/g, "/").startsWith("tests/"));
  if (source) for (const t of READS_ALL_SOURCE) if (fs.existsSync(path.join(root, "tests", t))) tests.push(t);
  return [...new Set(tests)].sort();
}

/** Files changed against `base` (committed on this branch, staged, unstaged and new). */
export function changedFiles(root: string, base: string): string[] {
  const git = (...args: string[]) => {
    try { return execFileSync("git", args, { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean); } catch { return []; }
  };
  return [...new Set([
    ...git("diff", "--name-only", `${base}...HEAD`),
    ...git("diff", "--name-only", "HEAD"),
    ...git("ls-files", "--others", "--exclude-standard"),
  ])];
}
