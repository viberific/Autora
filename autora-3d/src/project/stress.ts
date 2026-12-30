/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { planOf } from '../physics/plan';
import { StrengthError, StrengthTest, limitOf, pinsOf, type HeldBy, type Load } from '../physics/strength';
import type { V3 } from '../physics/solid';
import { partNamed } from './scene';
import { DesignError, matterFor } from './design';

/** A saved stress test: one part, how it is held, what pushes on it, and what passing means. */
export interface TestFile {
  format?: string;
  title?: string;
  /** Safety factor it must hold, e.g. 2: twice the load before it gives way. */
  target?: number;
  /** The part under test, by its design name. */
  body?: string;
  clamps?: { name?: string; faces?: V3[][] }[];
  forces?: { name?: string; faces?: V3[][]; force?: V3; supports?: boolean }[];
  inputs?: string[];
  down?: string;
}

export interface TestReport {
  title: string;
  pass: boolean;
  /** Load it gives way at, over the load applied. */
  factor: number | null;
  target: number;
  body: string;
  applied: { name: string; newtons: number; at: V3; way: V3 }[];
  weakest: { shape: string; material: string; at: V3 } | null;
  holdsUpToN: number | null;
  /** Where it bows sideways and folds, when that comes before the material gives way. */
  bucklesAtN: number | null;
  bendsMm: number | null;
  tipsAtN: number | null;
  notes: string[];
  notChecked: string[];
  result: string;
}

export function parseTest(text: string, path = 'test'): TestFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new DesignError(`${path} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new DesignError(`${path} must be a JSON object.`);
  return raw as TestFile;
}

const firstFace = (faces: V3[][] | undefined, what: string, file: string): V3 => {
  const p = faces?.[0]?.[0];
  if (!Array.isArray(p) || p.length !== 3 || !p.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    throw new DesignError(`${file}: ${what} needs faces: [[[x, y, z]]] — a point on the part, in mm.`);
  }
  return p as V3;
};

const NOT_CHECKED = [
  'Heat, wear, repeated and sudden loads, screws, welds and glue lines are NOT CHECKED.',
  'Print layers and wood grain are NOT CHECKED. Buckling is checked for a perfectly straight part.',
  'A pass is an estimate from handbook strengths, never a fact.',
];

/** Runs one saved stress test against the model. Nothing in the model changes. */
export async function runTest(doc: Doc, text: string, path = 'test'): Promise<TestReport> {
  const file = parseTest(text, path);
  const title = file.title ?? path;
  const target = typeof file.target === 'number' && file.target > 0 ? file.target : 2;
  const bodyName = file.body;
  if (!bodyName) throw new DesignError(`${path}: say which part is tested (body).`);
  const plan = planOf(doc);
  const part = partNamed(doc, plan, bodyName);
  if (part === null) {
    const names = doc.design?.parts.map((p) => p.name) ?? [];
    throw new DesignError(`${path}: no part called "${bodyName}".`, names.length ? `Parts: ${names.join(', ')}` : 'Compile a design first.');
  }
  const tested = doc.bodies.filter((b) => plan.partOf.get(b.id) === part);
  const others = doc.bodies.filter((b) => plan.partOf.has(b.id) && plan.partOf.get(b.id) !== part);
  let test: StrengthTest;
  try {
    test = new StrengthTest(tested, others, 5000);
  } catch (e) {
    if (e instanceof StrengthError) throw new DesignError(`${path}: ${e.message}`);
    throw e;
  }
  test.pins = pinsOf(plan, new Set([part]));
  const clamps: V3[][] = [];
  for (const c of file.clamps ?? []) {
    const face = c.faces?.[0];
    if (!Array.isArray(face) || !face.length) throw new DesignError(`${path}: clamp "${c.name ?? 'clamp'}" needs faces: [[[x, y, z], ...]] — points on the part, in mm.`);
    clamps.push(face as V3[]);
  }
  test.clamps = clamps;
  // A test that names its clamps is held there and nowhere else: a joint at the point being pushed
  // (the rod on the lever's tip) must not also hold it, or it could not bend at all.
  if (clamps.length) test.pins = [];
  const loads: Load[] = [];
  const applied: TestReport['applied'] = [];
  for (const f of file.forces ?? []) {
    const at = firstFace(f.faces, `force "${f.name ?? 'force'}"`, path);
    const vec = f.force;
    if (!Array.isArray(vec) || vec.length !== 3 || !vec.every((n) => typeof n === 'number' && Number.isFinite(n))) {
      throw new DesignError(`${path}: force "${f.name ?? 'force'}" needs force: [x, y, z] in newtons.`);
    }
    const newtons = Math.hypot(...(vec as number[]));
    if (newtons < 1e-9) throw new DesignError(`${path}: force "${f.name ?? 'force'}" is zero.`);
    const way = (vec as number[]).map((n) => n / newtons) as V3;
    loads.push({ at, way, newtons, over: 'spot' });
    applied.push({ name: f.name ?? 'force', newtons: Number(newtons.toPrecision(4)), at, way });
  }
  if (!loads.length) throw new DesignError(`${path}: a test needs at least one force.`);
  const total = loads.reduce((sum, l) => sum + l.newtons, 0);
  // Clamped or pinned: held where it is joined to what stands; otherwise it stands on the ground.
  const held: HeldBy = clamps.length || test.pins.length ? 'joints' : 'stands';
  const notes: string[] = [];
  if (clamps.length) {
    for (const f of file.forces ?? []) if (f.supports === false) notes.push(`${f.name ?? 'A force'} is not counted as a support.`);
  }
  let found;
  try {
    found = await test.solveAll(loads, held);
  } catch (e) {
    if (e instanceof StrengthError) throw new DesignError(`${path}: ${e.message}`);
    throw e;
  }
  const limit = limitOf(found);
  const unbounded = !Number.isFinite(limit);
  const factor = unbounded ? null : Number((limit / total).toPrecision(3));
  // What a part is made of may have no breaking strength here: the figures are then another material's, and prove nothing.
  const written = doc.design?.parts.find((p) => p.name === bodyName)?.material;
  const unknown = !!written && !matterFor(written).known;
  const pass = !unknown && (unbounded || (factor !== null && factor >= target));
  const weak = test.bodies[found.weakestShape];
  const material = test.matters[found.weakestShape].id;
  const report: TestReport = {
    title,
    pass,
    factor,
    target,
    body: bodyName,
    applied,
    weakest: weak ? { shape: weak.name, material, at: found.weakest } : null,
    holdsUpToN: Number.isFinite(found.holds) ? Number(found.holds.toPrecision(4)) : null,
    bucklesAtN: found.buckles === null ? null : Number(found.buckles.toPrecision(4)),
    bendsMm: Number(found.bends.toPrecision(3)),
    tipsAtN: found.tips === null ? null : Number(found.tips.toPrecision(4)),
    notes: [...notes, ...found.notes],
    notChecked: [...NOT_CHECKED, ...(unknown ? [`"${written}" has no known breaking strength here. The figures are for ${material}, which it is not.`] : [])],
    result: unknown
      ? `CANNOT SAY: "${written}" has no known breaking strength here, so this test proves nothing. Give the part a material that has one.`
      : pass
      ? `PASS (estimated) ${unbounded ? 'holds with any load' : `${factor}x`} against a target of ${target}`
      : `FAIL against a target of ${target}: safety factor ${factor ?? 'none'}${found.tips !== null && found.tips <= total ? ' (it tips over first)' : found.buckles !== null ? ' (it buckles first)' : ''}`,
  };
  return report;
}

/** A stress test's report as plain lines, for the command line and the agent. */
export function testText(r: TestReport): string[] {
  const out = [`TEST "${r.title}" on ${r.body}`];
  for (const a of r.applied) out.push(`  ${a.name}: ${a.newtons} N at [${a.at.map((v) => Number(v.toFixed(2))).join(', ')}], pushing [${a.way.map((v) => Number(v.toFixed(3))).join(', ')}]`);
  if (r.weakest) out.push(`  Weakest: ${r.weakest.shape} (${r.weakest.material}) at [${r.weakest.at.map((v) => Number(v.toFixed(1))).join(', ')}]`);
  if (r.holdsUpToN !== null) out.push(`  Gives way at ${r.holdsUpToN} N; bends ${r.bendsMm} mm at this load`);
  if (r.bucklesAtN !== null) out.push(`  Bows sideways and folds (buckles) at ${r.bucklesAtN} N, before the material gives way`);
  if (r.tipsAtN !== null) out.push(`  Tips over at ${r.tipsAtN} N`);
  for (const n of r.notes) out.push(`  Note: ${n}`);
  for (const n of r.notChecked) out.push(`  ${n}`);
  out.push(`  Result: ${r.result}`);
  return out;
}
