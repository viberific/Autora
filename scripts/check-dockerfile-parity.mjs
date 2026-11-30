#!/usr/bin/env node
// Keeps the three Dockerfiles honest with each other.
//
// Dockerfile is the source of truth. Dockerfile.base holds copies of its two
// Rust stages and its dependency-install block, and Dockerfile.fast holds a copy
// of its runtime stage, because Dockerfiles cannot include one another. Copies
// drift: someone adds a font, a package or an ENV to Dockerfile and the fast
// path silently ships an image without it.
//
// So this compares them, allowing only the differences that are the point of the
// split, and fails the build if anything else has moved. It runs as a step in
// the image workflows, before anything is built, and takes a few milliseconds.
//
//   node scripts/check-dockerfile-parity.mjs        # exits 0 when in step
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const fail = [];
const ok = [];

// Collapse comments and blank lines: the three files carry different prose
// above the same instructions, and prose is not what has to match.
function instructions(text) {
  return text
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== "" && !l.trim().startsWith("#"));
}

// The runtime stage: everything from the last plain `FROM` to the end.
function runtimeStage(text) {
  const lines = text.split("\n");
  const start = lines.reduce((best, l, i) => (l.startsWith("FROM mirror.gcr.io/library/node:22-alpine") ? i : best), -1);
  if (start < 0) return null;
  return instructions(lines.slice(start).join("\n"));
}

// Where each source of the two Rust artefacts is written, in each file. That is
// the one difference allowed in the runtime stage: the stages themselves there,
// the prebuilt base here.
const RUST_COPY = /^COPY --from=(office-engine|photo|basedata) (\S+) (\S+)$/;

function normalisedRuntime(text) {
  return runtimeStage(text).map((l) => {
    const m = l.match(RUST_COPY);
    if (!m) return l;
    // Compare by what the line puts where, not by where it came from.
    return `COPY-RUST ${m[3]}`;
  });
}

// ── 1. the runtime stage: Dockerfile vs Dockerfile.fast ─────────────────────
const full = normalisedRuntime(read("Dockerfile"));
const fast = normalisedRuntime(read("Dockerfile.fast"));
if (!full || !fast) {
  fail.push("could not find the runtime stage in Dockerfile or Dockerfile.fast");
} else if (full.length !== fast.length) {
  fail.push(`runtime stage length differs: Dockerfile ${full.length} instructions, Dockerfile.fast ${fast.length}`);
} else {
  const drift = full.map((l, i) => [i, l, fast[i]]).filter(([, a, b]) => a !== b);
  if (drift.length) {
    for (const [i, a, b] of drift.slice(0, 8)) {
      fail.push(`runtime stage differs at instruction ${i + 1}:\n    Dockerfile      ${a}\n    Dockerfile.fast ${b}`);
    }
  } else {
    ok.push(`runtime stage identical (${full.length} instructions), apart from where the two Rust artefacts come from`);
  }
}

// ── 2. the Rust stages: Dockerfile vs Dockerfile.base ───────────────────────
// From the first FROM to the line before the build stage begins.
function rustStages(text, marker) {
  const lines = text.split("\n");
  const from = lines.findIndex((l) => l.startsWith("FROM"));
  const to = lines.findIndex((l) => l.includes(marker));
  if (from < 0 || to < 0) return null;
  return instructions(lines.slice(from, to).join("\n"));
}

const rustFull = rustStages(read("Dockerfile"), "stage 1: build");
const rustBase = rustStages(read("Dockerfile.base"), "stage 1: the app's dependencies");
if (!rustFull || !rustBase) {
  fail.push("could not find the Rust stages in Dockerfile or Dockerfile.base");
} else if (rustFull.join("\n") !== rustBase.join("\n")) {
  fail.push("the two Rust stages have drifted between Dockerfile and Dockerfile.base — fix both");
} else {
  ok.push(`Rust stages identical (${rustFull.length} instructions)`);
}

// ── 3. the dependency installs: Dockerfile's stage 1 vs Dockerfile.base ─────
// The five npm ci runs and the lockfiles they read.
function installs(text) {
  const lines = instructions(text);
  const first = lines.findIndex((l) => l.startsWith("COPY package.json package-lock.json"));
  const last = lines.findIndex((l) => l.startsWith("RUN npm --prefix autora-3d ci"));
  if (first < 0 || last < 0) return null;
  return lines.slice(first, last + 1);
}
const instFull = installs(read("Dockerfile"));
const instBase = installs(read("Dockerfile.base"));
if (!instFull || !instBase) {
  fail.push("could not find the npm install block in Dockerfile or Dockerfile.base");
} else if (instFull.join("\n") !== instBase.join("\n")) {
  fail.push("the npm install block has drifted between Dockerfile and Dockerfile.base — fix both");
} else {
  ok.push(`dependency installs identical (${instFull.length} instructions)`);
}

// ── 4. the base marker the fast build insists on ───────────────────────────
if (!read("Dockerfile.base").includes("/base/BUILT")) {
  fail.push("Dockerfile.base no longer writes /base/BUILT, which Dockerfile.fast requires");
} else {
  ok.push("base writes the /base/BUILT marker the fast path checks for");
}

for (const line of ok) console.log(`  ok  ${line}`);
if (fail.length) {
  for (const line of fail) console.error(`  !!  ${line}`);
  console.error("\ncheck-dockerfile-parity: FAILED — Dockerfile.fast or Dockerfile.base is out of step with Dockerfile.");
  process.exit(1);
}
console.log("check-dockerfile-parity: OK");
