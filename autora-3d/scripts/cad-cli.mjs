#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The headless command line for an Autora 3D design project: no browser, no window.
 *
 *   node autora-3d/scripts/cad-cli.mjs <project-dir> [options]
 *
 *   --check          compile and run every check in the design
 *   --test [name]    run stress tests (all, or one by title/file)
 *   --try [tab]      run Try it scenes headlessly
 *   --export 3mf|stl|glb|obj
 *   --build-it       the Build it package: parts, steps, shopping, print bed
 *   --bed Wx Dx H    print bed size for --build-it (default 220x220x250)
 *   --validate       prove the strength engine against textbook beam theory
 *   --all            everything above
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const enginePath = path.join(root, 'dist', 'autora-3d-engine', 'engine.mjs');
if (!fs.existsSync(enginePath)) {
  console.error(`Engine not built: run "npm run build:engine" in autora-3d first (missing ${enginePath}).`);
  process.exit(2);
}
const E = await import(enginePath);

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('-'));
if (!dir) {
  console.error('Usage: cad-cli.mjs <project-dir> [--check] [--test [name]] [--try [tab]] [--export fmt] [--build-it] [--validate] [--all]');
  process.exit(2);
}
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('-') ? args[i + 1] : null;
};

// Read the project: every file under the folder, paths relative to it.
const files = {};
(function walk(d, base = '') {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    const rel = base ? `${base}/${f}` : f;
    if (fs.statSync(p).isDirectory()) walk(p, rel);
    else files[rel] = fs.readFileSync(p, 'utf8');
  }
})(path.resolve(dir));

let exit = 0;
const say = (lines) => console.log(Array.isArray(lines) ? lines.join('\n') : lines);

await E.initManifold();

// 1. Compile.
let compiled;
try {
  compiled = E.compile(files, { design: 'design.json' });
} catch (e) {
  console.error(`COMPILE FAILED: ${e.message}${e.hint ? ` (${e.hint})` : ''}`);
  process.exit(2);
}
const doc = compiled.doc;
const design = compiled.design;
say(`Design "${design.title ?? path.basename(path.resolve(dir))}": ${doc.bodies.length} shapes, ${doc.joints?.length ?? 0} joints, ${doc.design?.parts.length ?? 0} parts`);
for (const n of compiled.notes ?? []) say(`  Note: ${n}`);

const wantAll = flag('--all');
const wantCheck = flag('--check') || wantAll;
const wantTest = flag('--test') || wantAll;
const wantTry = flag('--try') || wantAll;
const wantBuild = flag('--build-it') || wantAll;
const wantValidate = flag('--validate');
const exportFmt = value('--export');

// 2. Checks.
if (wantCheck) {
  const results = E.runChecks(doc);
  say('');
  say('CHECKS');
  say(E.checksText(results));
  if (results.some((r) => !r.pass)) exit = 1;
}

// 3. Stress tests.
if (wantTest) {
  const which = value('--test');
  const testFiles = Object.keys(files).filter((f) => f.endsWith('.test.json'));
  const picked = which ? testFiles.filter((f) => f === which || f.includes(which) || (files[f] ?? '').includes(which)) : testFiles;
  say('');
  say('STRESS TESTS');
  if (!picked.length) say('  No .test.json files in the project.');
  for (const f of picked) {
    try {
      const r = await E.runTest(doc, files[f], f);
      say(E.testText(r));
      // A result tab beside the test, as Claude 3D does: the last run, in full.
      const out = path.join(path.resolve(dir), f.replace(/\.test\.json$/, '.stress.json'));
      fs.writeFileSync(out, JSON.stringify({ ...r, ranAt: new Date().toISOString(), design: design.title ?? null }, null, 1));
      say(`  Result saved: ${path.relative(path.resolve(dir), out)}`);
      if (!r.pass) exit = 1;
    } catch (e) {
      say(`TEST ${f} FAILED TO RUN: ${e.message}`);
      exit = 1;
    }
  }
}

// 4. Try it scenes.
if (wantTry) {
  const which = value('--try');
  const tabFiles = Object.keys(files).filter((f) => f.endsWith('.tab.json'));
  const picked = which ? tabFiles.filter((f) => f === which || f.includes(which)) : tabFiles;
  say('');
  say('TRY IT');
  if (!picked.length) say('  No .tab.json files in the project.');
  const tested = new Set((doc.design?.parts ?? []).map((p) => p.name));
  for (const f of picked) {
    const tab = E.parseTab(files[f], f);
    if (!E.isTryTab(tab)) continue;
    const r = await E.runTab(doc, files[f], f, { tested });
    for (const scene of r.scenes) say(E.sceneText(scene));
    if (!r.pass) exit = 1;
  }
}

// 5. Build it.
if (wantBuild) {
  const bedArg = value('--bed');
  const bed = bedArg ? bedArg.split(/[x,]/).map(Number) : [220, 220, 250];
  say('');
  say('BUILD IT');
  const buildFile = Object.keys(files).find((f) => f.endsWith('build.tab.json'));
  if (buildFile) {
    const b = JSON.parse(files[buildFile]);
    if (b.parts?.length) {
      say('  Parts:');
      for (const p of b.parts) say(`    ${p.qty ?? 1} x ${p.name} — ${p.material ?? 'material not stated'}, ${(p.madeBy ?? []).join('/') || 'make it'}`);
    }
    if (b.steps?.length) {
      say('  Steps:');
      for (const s of b.steps) say(`    ${s.n}. ${s.text ?? s.work}${s.parts?.length ? ` (${s.parts.join(', ')})` : ''}`);
    }
    if (b.shopping?.length) {
      say('  Shopping:');
      for (const s of b.shopping) say(`    ${s.qty ?? 1} x ${s.name}${s.designation ? ` — ${s.designation}` : ''}`);
    }
    if (b.templates?.length) {
      say('  Templates:');
      for (const t of b.templates) say(`    ${t.name}${t.parts?.length ? ` (${t.parts.join(', ')})` : ''}`);
    }
  } else say('  No build.tab.json in the project.');
  const bedReport = E.layOut(doc, bed);
  say(E.bedText(bedReport));
  if (bedReport.tooBig.length) exit = 1;
}

// 6. Export.
if (exportFmt) {
  say('');
  say('EXPORT');
  const name = design.title ? design.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : 'model';
  if (exportFmt === '3mf') {
    const bytes = E.make3mf(doc, design.title ?? 'Autora 3D model');
    const out = path.join(path.resolve(dir), `${name}.3mf`);
    fs.writeFileSync(out, bytes);
    say(`  ${out} (${bytes.length} bytes)`);
  } else if (exportFmt === 'stl' || exportFmt === 'glb' || exportFmt === 'obj' || exportFmt === 'json') {
    const engine = new E.Engine(doc);
    const r = await engine.execute('export', { format: exportFmt });
    const res = r.result;
    const out = path.join(path.resolve(dir), `${name}.${exportFmt}`);
    if (exportFmt === 'stl' || exportFmt === 'glb') {
      const b64 = res?.base64 ?? res?.data ?? res;
      fs.writeFileSync(out, Buffer.from(String(b64), 'base64'));
    } else if (exportFmt === 'obj') {
      fs.writeFileSync(out, String(res?.obj ?? res?.text ?? res));
    } else {
      fs.writeFileSync(out, JSON.stringify(res?.doc ?? res, null, 1));
    }
    say(`  ${out} (${fs.statSync(out).size} bytes)`);
  } else {
    say(`  Unknown export format "${exportFmt}". Use 3mf, stl, glb, obj or json.`);
    exit = 2;
  }
}

// 7. Validate the strength engine against beam theory.
if (wantValidate) {
  say('');
  say('STRENGTH ENGINE VALIDATION (against textbook beam theory)');
  const checks = await E.validateStrength();
  say(E.physicsText(checks));
  if (checks.some((c) => !c.pass)) exit = 1;
}

process.exit(exit);
