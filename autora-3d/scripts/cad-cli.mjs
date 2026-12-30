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
 *   --version-save <name> [--note <text>]   save the design as a named version
 *   --versions       list saved versions
 *   --version-restore <name>                put a saved version's design files back
 *   --version-diff <a> [--with <b>]         what changed between two versions (or one and now)
 *   --import-drawing <file.dxf|.svg> [--height mm]  bring a drawing in as a part
 *   --comment <text> --at x,y,z [--on <part>]  leave a note on the model
 *   --comments       list the comments;  --resolve <id> [--answer <text>]  mark one done
 *   --picture [file.png] [--size WxH] [--from x,y,z]  a PNG of the model, no browser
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

// A drawing brought in: read it, write it as a part, and add it to the design BEFORE compiling so the run sees it.
const importDrawing = value('--import-drawing');
let drawingReport = null;
if (importDrawing) {
  const dirAbs = path.resolve(dir);
  const drawingPath = path.isAbsolute(importDrawing) ? importDrawing : path.join(dirAbs, importDrawing);
  if (!fs.existsSync(drawingPath)) {
    console.error(`No drawing at ${drawingPath}.`);
    process.exit(2);
  }
  const writeFile = (rel, text) => {
    const out = path.join(dirAbs, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, text);
    return out;
  };
  try {
    const drawing = E.parseDrawing(path.basename(drawingPath), fs.readFileSync(drawingPath, 'utf8'));
    const heightArg = value('--height');
    const height = heightArg ? Number(heightArg) : 6;
    const base = path.basename(drawingPath).replace(/\.(dxf|svg)$/i, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'drawing';
    const part = E.drawingPart(drawing, { name: base, height });
    const rel = `parts/${base}.json`;
    writeFile(rel, JSON.stringify(part, null, 1));
    const designPath = path.join(dirAbs, 'design.json');
    const designJson = fs.existsSync(designPath) ? JSON.parse(fs.readFileSync(designPath, 'utf8')) : { format: 'autora-3d/1', title: base, parts: [], assembly: 'main.asm.json' };
    designJson.parts = Array.isArray(designJson.parts) ? designJson.parts : [];
    if (!designJson.parts.some((p) => p.name === base)) designJson.parts.push({ name: base, file: rel });
    writeFile('design.json', JSON.stringify(designJson, null, 1));
    const asmName = designJson.assembly ?? 'main.asm.json';
    const asmPath = path.join(dirAbs, asmName);
    const asmJson = fs.existsSync(asmPath) ? JSON.parse(fs.readFileSync(asmPath, 'utf8')) : { assembly: designJson.title ?? base, use: [], joints: [] };
    asmJson.use = Array.isArray(asmJson.use) ? asmJson.use : [];
    if (!asmJson.use.some((u) => u.name === base)) asmJson.use.push({ name: base, part: rel });
    writeFile(asmName, JSON.stringify(asmJson, null, 1));
    drawingReport = { base, drawing, height, rel };
    // Re-read the project so the compile below sees the new part.
    for (const k of Object.keys(files)) delete files[k];
    (function walk(d, base2 = '') {
      for (const f of fs.readdirSync(d)) {
        const p = path.join(d, f);
        const r = base2 ? `${base2}/${f}` : f;
        if (fs.statSync(p).isDirectory()) walk(p, r);
        else files[r] = fs.readFileSync(p, 'utf8');
      }
    })(dirAbs);
  } catch (e) {
    console.error(`DRAWING FAILED: ${e.message}`);
    process.exit(1);
  }
}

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
  const results = await E.runChecks(doc);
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

// 8. Named versions.
const dirAbs = path.resolve(dir);
const writeFile = (rel, text) => {
  const out = path.join(dirAbs, rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  return out;
};
const saveVersion = value('--version-save');
const listVersions = flag('--versions');
const restoreVersion = value('--version-restore');
const diffA = value('--version-diff');
const diffB = value('--with');
if (saveVersion || listVersions || restoreVersion || diffA) say('');
if (saveVersion) {
  say('VERSIONS');
  const out = E.saveVersion(files, saveVersion, value('--note') ?? undefined);
  writeFile(E.VERSIONS_FILE, out[E.VERSIONS_FILE]);
  const key = saveVersion.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  writeFile(`versions/${key}.json`, out[`versions/${key}.json`]);
  say(`  Saved version "${saveVersion}".`);
  say(E.versionsText(E.listVersions(out)));
}
if (listVersions) {
  say('VERSIONS');
  say(E.versionsText(E.listVersions(files)));
}
if (restoreVersion) {
  say('VERSIONS');
  try {
    const out = E.restoreVersion(files, restoreVersion);
    for (const [k, v] of Object.entries(out)) writeFile(k, v);
    say(`  Restored "${restoreVersion}" (${Object.keys(E.designFiles(out)).length} design files).`);
  } catch (e) {
    say(`  RESTORE FAILED: ${e.message}`);
    exit = 1;
  }
}
if (diffA) {
  say('VERSIONS');
  try {
    say(E.diffText(E.compareVersions(files, diffA, diffB)));
  } catch (e) {
    say(`  DIFF FAILED: ${e.message}`);
    exit = 1;
  }
}

// 9. A drawing brought in as a part (done before the compile; report it here).
if (drawingReport) {
  say('');
  say('DRAWING');
  say(E.drawingText(drawingReport.drawing));
  say(`  Added part "${drawingReport.base}" (${drawingReport.drawing.outlines.length} shapes, ${drawingReport.height} mm tall) to ${drawingReport.rel} and design.json.`);
}

// 10. Comments on the model.
const commentText = value('--comment');
const commentAt = value('--at');
const wantComments = flag('--comments');
const resolveId = value('--resolve');
if (commentText || wantComments || resolveId) say('');
if (commentText) {
  say('COMMENTS');
  if (!commentAt) {
    say('  --comment needs --at x,y,z (a point on the model, mm).');
    exit = 2;
  } else {
    const at = commentAt.split(/[, ]+/).map(Number);
    try {
      const { files: out, comment } = E.addComment(files, commentText, at, { part: value('--on') ?? undefined });
      writeFile(E.COMMENTS_FILE, out[E.COMMENTS_FILE]);
      say(`  Left ${comment.id} at [${comment.at.join(', ')}]: ${comment.text}`);
    } catch (e) {
      say(`  COMMENT FAILED: ${e.message}`);
      exit = 1;
    }
  }
}
if (resolveId) {
  say('COMMENTS');
  try {
    const out = E.resolveComment(files, resolveId, value('--answer') ?? undefined);
    writeFile(E.COMMENTS_FILE, out[E.COMMENTS_FILE]);
    say(`  Resolved ${resolveId}.`);
  } catch (e) {
    say(`  RESOLVE FAILED: ${e.message}`);
    exit = 1;
  }
}
if (wantComments) {
  say('COMMENTS');
  say(E.commentsText(E.readComments(files)));
}

// 11. A picture of the model, with no browser.
const pictureArg = args.includes('--picture') ? args[args.indexOf('--picture') + 1] : null;
if (args.includes('--picture')) {
  say('');
  say('PICTURE');
  const sizeArg = value('--size');
  const [pw, ph] = sizeArg ? sizeArg.split(/[x,]/).map(Number) : [720, 540];
  const fromArg = value('--from');
  const from = fromArg ? fromArg.split(/[, ]+/).map(Number) : undefined;
  try {
    const png = E.makePNG(doc, { width: pw, height: ph, ...(from && from.length === 3 ? { from } : {}) });
    const outName = pictureArg && !pictureArg.startsWith('-') ? pictureArg : `${design.title ? design.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : 'model'}.png`;
    const out = path.isAbsolute(outName) ? outName : path.join(dirAbs, outName);
    fs.writeFileSync(out, png);
    say(`  ${out} (${pw}×${ph}, ${png.length} bytes)`);
  } catch (e) {
    say(`  PICTURE FAILED: ${e.message}`);
    exit = 1;
  }
}

process.exit(exit);
