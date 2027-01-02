/**
 * Brings Autora 3D's source in from the standalone 3D-Modeling repository.
 *
 *   node scripts/sync-autora-3d.mjs [path to a checkout of 3D-Modeling]     (default: ../3D-Modeling)
 *   node scripts/sync-autora-3d.mjs --specs     only rewrite server/specs/cad.ts from the copy already here (after a
 *                                               autora-3d/patches/*.patch change made in autora-3d/, until it is upstream)
 *
 * Autora 3D is a sketch-and-extrude CAD modeller that is also its own app, so its source lives in its own repository and
 * a copy is carried here, in autora-3d/, the way spectra-editor/ is: a sub-project with its own dependencies, built into
 * dist/autora-3d/ (the window's page) and dist/autora-3d-engine/ (the headless model the agent's `cad_*` tools run on).
 * Never edit autora-3d/ by hand: change the app in its repository and run this. It also rewrites server/specs/cad.ts,
 * the agent's tool list (and cadphysics.ts, caddesign.ts and cadsculpt.ts, its physics, design and sculpting tools), from the tools the copy declares, so the two cannot drift apart.
 */
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const specsOnly = process.argv[2] === "--specs";
const to = path.join(root, "autora-3d");
const from = specsOnly ? to : path.resolve(process.argv[2] ?? path.join(root, "..", "3D-Modeling"));
if (!existsSync(path.join(from, "src", "core", "tools.ts"))) {
  console.error(`${from} is not a checkout of 3D-Modeling (no src/core/tools.ts).`);
  process.exit(1);
}
let commit = "unknown";
if (!specsOnly) {

// 1. The source: everything a build needs, nothing it produces.
rmSync(path.join(to, "src"), { recursive: true, force: true });
mkdirSync(to, { recursive: true });
cpSync(path.join(from, "src"), path.join(to, "src"), { recursive: true });
for (const file of ["index.html", "vite.config.ts", "tsconfig.json", "package-lock.json"]) cpSync(path.join(from, file), path.join(to, file));

// 2. Its package.json, with the build scripts Autora runs (the app's own scripts for tests and servers stay in its repository).
const pkg = JSON.parse(readFileSync(path.join(from, "package.json"), "utf8"));
const own = {
  name: "autora-3d",
  private: true,
  version: pkg.version,
  type: "module",
  description: pkg.description,
  scripts: {
    typecheck: "tsc --noEmit",
    build: "npm run build:app && npm run build:engine",
    "build:app": "vite build --outDir ../dist/autora-3d --emptyOutDir",
    "build:engine":
      "esbuild src/core/index.ts --bundle --platform=node --format=esm --outfile=../dist/autora-3d-engine/engine.mjs --log-level=error --banner:js=\"import{createRequire}from'module';const require=createRequire(import.meta.url);\" && node -e \"for(const f of ['manifold-3d/manifold.wasm','@mujoco/mujoco/mujoco.wasm'])require('fs').copyFileSync('node_modules/'+f,'../dist/autora-3d-engine/'+f.split('/').pop())\"",
  },
  dependencies: pkg.dependencies,
  devDependencies: Object.fromEntries(Object.entries(pkg.devDependencies ?? {}).filter(([k]) => !k.startsWith("@modelcontextprotocol"))),
};
writeFileSync(path.join(to, "package.json"), JSON.stringify(own, null, 2) + "\n");
try {
  commit = execFileSync("git", ["-C", from, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
} catch {
  // Not a git checkout: the copy still works, it just cannot say where it came from.
}
writeFileSync(path.join(to, "SOURCE.json"), JSON.stringify({ repo: "3D-Modeling", commit }, null, 2) + "\n");
}

// 3. The agent's tools, written from what the copy declares.
const scratch = path.join(os.tmpdir(), `autora-3d-sync-${process.pid}`);
mkdirSync(scratch, { recursive: true });
const bundle = path.join(scratch, "tools.mjs");
await build({
  entryPoints: [path.join(to, "src", "core", "tools.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: bundle,
  logLevel: "error",
  banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" },
  nodePaths: [path.join(from, "node_modules")],
});
const { TOOL_SPECS } = await import(pathToFileURL(bundle).href);
rmSync(scratch, { recursive: true, force: true });

/* Exporting is the one tool that changes shape here: the file cannot come back as base64 in the conversation, so
   server/caddesk.ts saves it as an artifact (with this name, if one is given) and the reply says what it is called. */
const EXPORT_NOTE = " The file is saved as an artifact the person can download from the thread, and the reply names it; pass name to choose the file name.";
const specs = TOOL_SPECS.filter((t) => !t.uiOnly && t.authority !== "person").map((t) => ({
  name: `cad_${t.name}`,
  group: "files",
  description: t.name === "export" ? t.description.replace(/, returned as base64/g, "") + EXPORT_NOTE : t.description,
  parameters: t.name === "export" ? { ...t.inputSchema, properties: { ...t.inputSchema.properties, name: { type: "string", description: "File name, without or with the extension." } } } : t.inputSchema,
}));
/* The tools mention each other by their own names ("call scene_get again"); the agent knows them as cad_scene_get. */
const bare = TOOL_SPECS.filter((t) => t.name.includes("_") && !t.uiOnly && t.authority !== "person").map((t) => t.name);
const prefix = (text) => text.replace(new RegExp(`(?<![\\w])(${bare.join("|")})(?![\\w])`, "g"), "cad_$1");
/* Autora's own specs say what is allowed, not what is forbidden: `additionalProperties` is left out. */
const written = JSON.parse(prefix(JSON.stringify(specs)).replace(/,?"additionalProperties":(true|false)/g, ""));
written.find((t) => t.name === "cad_batch").description += " Inside commands, name a tool as shape_add or cad_shape_add; both work.";

/* The physics tools are a file of their own, so neither grows past what a file here may hold (tests/sizes.test.ts). */
const physics = (t) => /^cad_(physics|joint|circuit|rig)_/.test(t.name);
const design = (t) => /^cad_(design_|export$)/.test(t.name);
const sculpt = (t) => /^cad_(sculpt|mesh|hair)_/.test(t.name);
/** The calls that only read, for planning (server/modes.ts): all the modeller says read, but for the two that keep a file for the person. */
const looks = TOOL_SPECS.filter((t) => t.readOnly && !["export", "render"].includes(t.name)).map((t) => `cad_${t.name}`).filter((n) => written.some((t) => t.name === n));
/** The choices a tool offers stand on one line, not a line each. */
const lines = (tools) => JSON.stringify(tools, null, 2).replace(/\[\n\s+("[^"\n]*"(?:,\n\s+"[^"\n]*")*)\n\s+\]/g, (_, list) => `[${list.replace(/,\n\s+/g, ", ")}]`)
  .replace(/\{\n\s+("type": "[a-z]+")\n\s+\}/g, "{ $1 }");
const file = (about, imports, name, tools, more = "", after = "") => `/**
 * ${about}
 *
 * GENERATED by scripts/sync-autora-3d.mjs from autora-3d/src/core/tools.ts -- do not edit by hand.
 */

import type { ToolSpec } from "../tools";
${imports}
export const ${name}: ToolSpec[] = ${lines(tools).replace(/\n\]$/, `${more}\n]`)} as ToolSpec[];
${after}`;
const specsDir = path.join(root, "server", "specs");
writeFileSync(path.join(specsDir, "cadphysics.ts"), file("Autora 3D's tools for what a model does: what its parts are made of, how they are joined, circuits, skeletons, and trying it.", "", "cadPhysicsSPECS", written.filter(physics)));
writeFileSync(path.join(specsDir, "caddesign.ts"), file("Autora 3D's tools for a model as a design: its files, checks, saved tests, versions, comments, drawings and the files it leaves as.", "", "cadDesignSPECS", written.filter(design)));
writeFileSync(path.join(specsDir, "cadsculpt.ts"), file("Autora 3D's tools for forms that are not made to size: blends, lofts, meshes, their style and skin, hair.", "", "cadSculptSPECS", written.filter(sculpt)));
writeFileSync(path.join(specsDir, "cad.ts"), file(
  "Autora 3D's tools, as the agent sees them: one `cad_*` tool for every call the modeller declares.\n * (`export` is not here: it is `cad_export`, in server/caddesk.ts, because only the server can put the file somewhere.)",
  'import { cadDesignSPECS } from "./caddesign";\nimport { cadPhysicsSPECS } from "./cadphysics";\nimport { cadSculptSPECS } from "./cadsculpt";\n', "cadSPECS", written.filter((t) => !physics(t) && !design(t) && !sculpt(t)), ",\n  ...cadPhysicsSPECS,\n  ...cadDesignSPECS,\n  ...cadSculptSPECS"));
writeFileSync(path.join(specsDir, "cadlooks.ts"), `/**
 * Written by scripts/sync-autora-3d.mjs from autora-3d/: not by hand.
 */

/** The calls that only read the model and change nothing: what planning may run. */
export const CAD_LOOKS: ReadonlySet<string> = new Set([
  ${looks.map((n) => `"${n}"`).join(", ")},
]);
`);
console.log(specsOnly ? `${specs.length} tools written to server/specs/cad.ts from autora-3d/.` : `autora-3d/ is now ${commit.slice(0, 7)} from ${from}; ${specs.length} tools written to server/specs/cad.ts.`);
