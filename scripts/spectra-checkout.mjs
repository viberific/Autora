/**
 * The pinned Spectra-PDF checkout (spectra/PIN.json), cloned once into
 * .cache/spectra/spectra-pdf and reused. The engine build (build-spectra.mjs)
 * and the editor's source (prepare-spectra-editor.mjs) both read from it.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const pin = JSON.parse(fs.readFileSync(path.join(root, "spectra/PIN.json"), "utf8"));
const cache = path.join(root, ".cache/spectra");
export const src = path.join(cache, "spectra-pdf");

/** A network step is tried three times, a pause between: one slow answer from GitHub (a fetch that timed out after five
 *  minutes) failed a whole build that a second try would have finished. */
function run(cmd, args, tries = 3) {
  for (let i = 1; ; i++) {
    const r = spawnSync(cmd, args, { stdio: "inherit" });
    if (r.status === 0) return;
    if (i >= tries) throw new Error(`${cmd} ${args.join(" ")} failed (${r.status ?? r.signal})`);
    console.warn(`[spectra] ${cmd} ${args[0]} … failed (${r.status ?? r.signal}); trying again`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10_000 * i);
  }
}

/** The pinned checkout, cloned once and reused; the sha is what is asked for,
 *  so a cached tree from another pin is refetched rather than reused. */
export function checkout(log = () => undefined) {
  const head = spawnSync("git", ["-C", src, "rev-parse", "HEAD"], { encoding: "utf8" });
  if (head.status === 0 && head.stdout.trim() === pin.sha) {
    log(`checkout already at ${pin.sha.slice(0, 12)}`);
    return;
  }
  fs.rmSync(src, { recursive: true, force: true });
  fs.mkdirSync(cache, { recursive: true });
  log(`cloning ${pin.repo} at ${pin.sha.slice(0, 12)}`);
  /* The pinned commit alone, whole: a partial clone fetched its files lazily during the checkout, a second trip to the
     network that could not be tried again on its own. */
  run("git", ["init", "-q", src], 1);
  run("git", ["-C", src, "remote", "add", "origin", pin.repo], 1);
  run("git", ["-C", src, "fetch", "--depth", "1", "origin", pin.sha]);
  run("git", ["-C", src, "checkout", "-q", "--detach", pin.sha], 1);
}
