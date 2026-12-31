/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { settle, type Doc } from '../core/doc';
import { checksText, runChecks } from './checks';
import { addComment, commentsText, readComments, resolveComment, type Comment } from './comments';
import { DesignError, builtMark, compile, decompile, markOf, partMark, readJson, summary, type AssemblyFile, type DesignFile, type Files } from './design';
import { drawingPart, drawingText, parseDrawing } from './drawing';
import { isTryTab, parseTab, runTab, sceneText } from './scene';
import { review, reviewText } from './review';
import { runTest, testText } from './stress';
import { bedText, layOut } from './threemf';
import { compareVersions, diffText, listVersions, restoreVersion, saveVersion, type VersionEntry } from './versions';

/**
 * What is done with a model as a design (its files, checks, saved tests, scenes, build list, versions and comments), for the agent's
 * tools and the window's menu alike, so the two cannot say different things. A model that was only modelled counts too: its files
 * are written out from it the first time they are needed, and its shapes, groups and joints stay the ones it has.
 */

/** The model with files that say what it is now. Unchanged when it has them; the shapes are never touched. */
export function asDesign(doc: Doc): Doc {
  if (doc.design && builtMark(doc) === doc.design.built) return doc;
  if (!doc.bodies.some((b) => b.visible)) throw new DesignError('There is nothing in the model yet.', 'Add a shape first, or write a design with design_set.');
  const { files } = decompile(doc);
  const made = compile(files).doc.design!;
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));
  const joints = (doc.joints ?? []).map(({ ref: _r, ...j }) => j);
  return {
    ...doc,
    design: {
      ...made,
      files,
      // Compiling names groups and joints afresh; the ones in the model are found again by what they hold.
      parts: made.parts.map((p) => ({ ...p, group: p.group ? doc.groups.find((g) => same(g.bodyIds.filter((id) => !doc.bodies.find((b) => b.id === id)?.repeatOf), p.shapes))?.id : undefined, mark: partMark(doc, p.shapes) })),
      joints: Object.fromEntries(joints.map((j) => [j.name, j.id])),
      built: builtMark(doc),
      jointMark: markOf(joints),
    },
  };
}

/** The model with other files kept beside its design, when they say nothing about its shapes (versions, comments). */
const kept = (doc: Doc, files: Files): Doc => ({ ...doc, design: { ...doc.design!, files } });

export const filesOf = (doc: Doc): Files => asDesign(doc).design!.files;

/** Writes files into the design (null takes one away) and makes the model from them. `replace` starts from no files at all. */
export function writeDesign(doc: Doc, given: Record<string, unknown>, replace = false): { doc: Doc; report: ReturnType<typeof summary> } {
  const empty = !doc.design && !doc.bodies.length;
  const files: Files = replace || empty ? {} : { ...filesOf(doc) };
  for (const [path, value] of Object.entries(given)) {
    if (!/^[\w][\w./ -]*$/.test(path) || path.includes('..')) throw new DesignError(`"${path}" is not a file name for a design.`, 'design.json, main.asm.json, parts/<name>.json, <name>.test.json, <name>.tab.json');
    if (value === null) delete files[path];
    else files[path] = typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`;
  }
  const c = compile(files);
  return { doc: settle(c.doc), report: summary(c) };
}

export function saveAs(doc: Doc, name: string, note?: string): Doc {
  const d = asDesign(doc);
  return kept(d, saveVersion(d.design!.files, name, note));
}

export const versionsOf = (doc: Doc): VersionEntry[] => (doc.design ? listVersions(doc.design.files) : []);

export const goBackTo = (doc: Doc, name: string): Doc => settle(compile(restoreVersion(doc.design?.files ?? {}, name)).doc);

export const differences = (doc: Doc, a: string, b?: string): string[] => diffText(compareVersions(filesOf(doc), a, b ?? null));

export function comment(doc: Doc, text: string, at: [number, number, number], on: { part?: string; bodyId?: string; author?: string } = {}): { doc: Doc; comment: Comment } {
  // Where the design is behind the model, leaving a note is no reason to write its parts out again.
  const d = doc.design ? doc : asDesign(doc);
  const out = addComment(d.design!.files, text, at, on);
  return { doc: kept(d, out.files), comment: out.comment };
}

export const commentsOf = (doc: Doc): Comment[] => (doc.design ? readComments(doc.design.files) : []);

export function answer(doc: Doc, id: string, text?: string): Doc {
  if (!doc.design) throw new DesignError(`No comment ${id}.`, 'None have been left.');
  return kept(doc, resolveComment(doc.design.files, id, text));
}

/** A DXF or SVG drawing as a part of the design, its outlines pushed up `height` mm. */
export function bringDrawing(doc: Doc, file: string, text: string, height = 6, called?: string): { doc: Doc; part: string; lines: string[] } {
  let drawing;
  try {
    drawing = parseDrawing(file, text);
  } catch (e) {
    throw new DesignError(e instanceof Error ? e.message : String(e), 'Save it as DXF or SVG.');
  }
  if (!drawing.outlines.length) throw new DesignError(`${file} has no closed outline to make a shape of.`, drawing.skipped.slice(0, 4).join('; ') || undefined);
  const files: Files = doc.bodies.length || doc.design ? { ...filesOf(doc) } : {};
  const design: DesignFile = files['design.json'] ? readJson<DesignFile>(files, 'design.json') : { format: 'autora-3d/1', title: 'Untitled', units: 'metric', assembly: 'main.asm.json' };
  const asmPath = design.assembly ?? 'main.asm.json';
  const asm: AssemblyFile = files[asmPath] ? readJson<AssemblyFile>(files, asmPath) : { assembly: design.title ?? 'Assembly', use: [], joints: [] };
  const base = (called ?? file.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '')).replace(/[^A-Za-z0-9_]+/g, '_').replace(/^[^A-Za-z_]+|_+$/g, '') || 'drawing';
  let name = base;
  for (let n = 2; asm.use?.some((u) => u.name === name) || files[`parts/${name}.json`] !== undefined; n++) name = `${base}_${n}`;
  const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
  files[`parts/${name}.json`] = json(drawingPart(drawing, { name, height }));
  files[asmPath] = json({ ...asm, use: [...(asm.use ?? []), { name, part: `parts/${name}.json` }] });
  files['design.json'] = json({ ...design, ...(design.parts ? { parts: [...design.parts, { name, file: `parts/${name}.json` }] } : {}), assembly: asmPath });
  return { doc: settle(compile(files).doc), part: name, lines: drawingText(drawing).map((l) => l.trim()) };
}

export type RunKind = 'review' | 'checks' | 'tests' | 'scenes' | 'build';
export interface Ran { what: RunKind; name: string; pass: boolean | null; lines: string[] }

/** The files of the design that are saved strength tests, and those with scenes to try. */
export const testsIn = (files: Files) => Object.keys(files).filter((f) => f.endsWith('.test.json'));
export const scenesIn = (files: Files) => Object.keys(files).filter((f) => {
  if (!f.endsWith('.tab.json')) return false;
  try { return isTryTab(parseTab(files[f], f)); } catch { return true; }
});
/** A file's own title, for a menu; its name when it has none. */
export function titleOf(files: Files, path: string): string {
  try {
    const t = (JSON.parse(files[path]) as { title?: unknown }).title;
    if (typeof t === 'string' && t.trim()) return t.trim();
  } catch { /* It says so itself when it is run. */ }
  return path.replace(/^.*\//, '').replace(/\.(test|tab)\.json$/, '');
}

/** Runs what the design says about itself. One that cannot be run is a failure with its reason, and the rest still run. */
export async function runDesign(given: Doc, what: RunKind[], only?: string, bed?: [number, number, number]): Promise<Ran[]> {
  const doc = asDesign(given);
  const files = doc.design!.files;
  const out: Ran[] = [];
  const wanted = (f: string) => !only || f === only || f.includes(only) || titleOf(files, f).toLowerCase().includes(only.toLowerCase());
  const one = async (kind: RunKind, name: string, work: () => Promise<Omit<Ran, 'what' | 'name'>>) => {
    try {
      out.push({ what: kind, name, ...(await work()) });
    } catch (e) {
      out.push({ what: kind, name, pass: false, lines: [`Could not be run: ${e instanceof Error ? e.message : String(e)}`] });
    }
  };
  if (what.includes('review')) await one('review', 'Review', async () => { const r = review(doc); return { pass: r.pass, lines: reviewText(r) }; });
  if (what.includes('checks')) await one('checks', 'Checks', async () => { const r = await runChecks(doc); return { pass: r.length ? r.every((c) => c.pass) : null, lines: checksText(r) }; });
  if (what.includes('tests')) for (const f of testsIn(files).filter(wanted)) await one('tests', f, async () => { const r = await runTest(doc, files[f], f); return { pass: r.pass, lines: testText(r) }; });
  if (what.includes('scenes')) {
    const tested = new Set(doc.design!.parts.map((p) => p.name));
    for (const f of scenesIn(files).filter(wanted)) await one('scenes', f, async () => { const r = await runTab(doc, files[f], f, { tested }); return { pass: r.pass, lines: r.scenes.flatMap(sceneText) }; });
  }
  if (what.includes('build')) await one('build', 'Build it', async () => {
    const r = layOut(doc, bed);
    const list = Object.keys(files).find((f) => f.endsWith('build.tab.json'));
    return { pass: r.tooBig.length === 0, lines: [...(list ? buildLines(files[list]) : []), ...bedText(r)] };
  });
  return out;
}

export const commentLines = (doc: Doc): string[] => commentsText(commentsOf(doc)).map((l) => l.trim());

/** The build list as lines: its parts, steps, shopping and templates. */
export function buildLines(raw: string): string[] {
  type Item = { qty?: number; name: string; material?: string; madeBy?: string[]; designation?: string; parts?: string[] };
  let b: { parts?: Item[]; steps?: { n: number; text?: string; work?: string; parts?: string[] }[]; shopping?: Item[]; templates?: Item[] };
  try {
    b = JSON.parse(raw) as typeof b;
  } catch {
    return ['build.tab.json is not valid JSON.'];
  }
  const with_ = (parts?: string[]) => (parts?.length ? ` (${parts.join(', ')})` : '');
  const out: string[] = [];
  if (b.parts?.length) out.push('Parts:', ...b.parts.map((p) => `  ${p.qty ?? 1} x ${p.name}: ${p.material ?? 'material not stated'}, ${(p.madeBy ?? []).join('/') || 'make it'}`));
  if (b.steps?.length) out.push('Steps:', ...b.steps.map((s) => `  ${s.n}. ${s.text ?? s.work ?? ''}${with_(s.parts)}`));
  if (b.shopping?.length) out.push('Shopping:', ...b.shopping.map((s) => `  ${s.qty ?? 1} x ${s.name}${s.designation ? `, ${s.designation}` : ''}`));
  if (b.templates?.length) out.push('Templates:', ...b.templates.map((t) => `  ${t.name}${with_(t.parts)}`));
  return out.length ? out : ['Nothing in build.tab.json.'];
}
