/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import type { Doc } from '../core/doc';
import { matterOf } from '../physics/matter';
import { planOf, type Plan } from '../physics/plan';
import { near, solidOf } from '../physics/solid';
import { gapBetween, meeting } from '../utils/manifoldBoolean';
import { leastFor, whose } from './clearance';
import { matterFor, readJson, type Files, type PartFile } from './design';
import { figure } from './quantity';
import { parseTab, type TabFile } from './scene';

/**
 * What a careful engineer looks for before believing a design, found without being asked: parts that run into each other or have
 * stuck together, joints that do nothing, parts nothing holds, no material, weights counted twice, gears that will fight, and
 * everything the design claims but nothing proves. `WRONG` fails it; `LOOK` is worth a look; `NOT PROVED` says what is missing.
 */
export interface Remark { grade: 'WRONG' | 'LOOK' | 'NOT PROVED'; text: string; fix: string }

/** Two shapes of one part share more than this of the part: its weight is counted twice there. */
const TWICE = 0.03;
/** Shapes of a part this close, mm, are joined there. */
const TOUCHING = 0.3;
/** The most pairs of shapes whose shared space is worked out: past that it says so. */
const PAIRS = 4000;

export function review(doc: Doc): { remarks: Remark[]; pass: boolean } {
  const plan = planOf(doc);
  const files = doc.design?.files ?? {};
  const out: Remark[] = [];
  const say = (grade: Remark['grade'], text: string, fix: string) => out.push({ grade, text, fix });
  const parts = doc.design?.parts ?? [];
  const owner = new Map(parts.flatMap((p) => p.shapes.map((id) => [id, p.name] as const)));
  const nameOf = (i: number) => { const b = plan.parts[i].bodies.find((x) => owner.has(x.id)); return (b && owner.get(b.id)) ?? plan.parts[i].name; };

  joined(plan, owner, nameOf, say);
  clashes(plan, nameOf, say);
  adrift(doc, say);
  materials(doc, files, say);
  weights(plan, nameOf, say);
  gears(plan, nameOf, say);
  proofs(files, plan, nameOf, parts.map((p) => p.name), say);
  return { remarks: out, pass: !out.some((r) => r.grade === 'WRONG') };
}

type Say = (grade: Remark['grade'], text: string, fix: string) => void;

function joined(plan: Plan, owner: Map<string, string>, nameOf: (i: number) => string, say: Say) {
  // Parts the design says are two, which the physics takes as one lump: they overlap where nothing joins them.
  plan.parts.forEach((p) => {
    const names = [...new Set(p.bodies.map((b) => owner.get(b.id)).filter((n): n is string => !!n))];
    if (names.length < 2 || p.fixed && names.length === p.bodies.length && !plan.stuck.length) return;
    const by = plan.stuck.filter((s) => p.bodies.some((b) => b.name === s.a) && p.bodies.some((b) => b.name === s.b)).slice(0, 3).map((s) => `${s.a} in ${s.b}`);
    if (by.length) say(p.fixed ? 'LOOK' : 'WRONG', `${names.join(', ')} run into each other as drawn (${by.join('; ')}), so they move as one lump.`, 'Give them room, or a joint between them; if they really are one piece, a fixed joint says so.');
  });
  for (const n of plan.notes) if (/does nothing|cannot move|is left out/.test(n)) say('WRONG', n, 'Check which parts the joint names, and that they are not overlapping or bolted down.');
    else if (/filled in/.test(n)) say('LOOK', n, 'Close the surface, or make it from a solid shape.');
  const held = new Set(plan.joints.flatMap((j) => [j.a, j.b]));
  const loose = plan.parts.map((_, i) => i).filter((i) => !plan.parts[i].fixed && !held.has(i));
  if (loose.length && plan.joints.length) say('LOOK', `${loose.map(nameOf).join(', ')}: no joint holds ${loose.length > 1 ? 'them' : 'it'}, so ${loose.length > 1 ? 'they fall' : 'it falls'} free when it runs.`, 'Give it a joint (fixed, if it is bolted on), or "fixed": true if it stands still.');
  if (plan.joints.length && !plan.parts.some((p) => p.fixed) && !plan.joints.some((j) => j.b < 0)) say('LOOK', 'Nothing is bolted down: the whole machine can slide and tip.', 'Set "fixed": true on its frame, unless it should be free.');
  plan.parts.forEach((p, i) => p.bodies.forEach((b) => {
    const s = solidOf(b);
    if (!b.mesh || !s || s.pieces.length !== 1 || p.fixed && !held.has(i)) return;
    const hull = s.pieces[0];
    if (hull.kind === 'hull' && s.volume > 0 && s.volume < 0.85 * hullVolume(hull.points)) say('LOOK', `${nameOf(i)}'s ${b.name} is hollow or curved in, and touches other parts as if it were filled in.`, 'If something goes through it, make it upright or level (those keep their holes), or from several shapes.');
  }));
}
/** What a shape would fill if it were filled in, mm³. */
function hullVolume(points: number[]): number {
  const all = Array.from({ length: points.length / 3 }, (_, i) => new THREE.Vector3(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]));
  let six = 0;
  for (const f of new ConvexHull().setFromPoints(all).faces) six += f.normal.dot(f.edge.head().point) * f.area * 2;
  return six / 6;
}

/** Parts that would push each other apart, or jam, before anything has moved: the physics stops them, and they are drawn in each other. */
function clashes(plan: Plan, nameOf: (i: number) => string, say: Say) {
  const passes = new Set(plan.passing.flatMap(([a, b]) => [`${a},${b}`, `${b},${a}`]));
  let left = PAIRS;
  plan.parts.forEach((p, i) => plan.parts.slice(i + 1).forEach((q, n) => {
    const k = i + 1 + n;
    if (p.fixed && q.fixed) return;
    for (const x of p.bodies) for (const y of q.bodies) {
      const [s, t] = [solidOf(x), solidOf(y)];
      if (!s || !t || s.open || t.open || !near(s.box, t.box, 0) || left-- <= 0) continue;
      const hit = meeting(s.soup, t.soup);
      const least = leastFor(s, t);
      if (!hit || hit.volume < least.volume || hit.thick < least.thick) continue;
      const how = `${whose(nameOf(i), x.name)} and ${whose(nameOf(k), y.name)} are drawn ${figure(hit.volume)} mm³ into each other, near [${hit.at.map((v) => figure(v)).join(', ')}]`;
      say('WRONG', passes.has(`${i},${k}`) ? `${how}; a joint holds them or gears them together, so they pass through each other here and would not in metal.` : `${how}, so they jam.`, 'Move or trim one of them (a gear: set its teeth with "meshes").');
    }
  }));
}

/** Shapes of one part that touch none of the rest of it: a bearing left hanging in the air moves with its part, so nothing else shows it. */
function adrift(doc: Doc, say: Say) {
  for (const part of doc.design?.parts ?? []) {
    const shapes = doc.bodies.filter((b) => part.shapes.includes(b.id)).flatMap((b) => { const s = solidOf(b); return s && !s.open ? [{ name: b.name, s, in: -1 }] : []; });
    let clumps = 0;
    for (const start of shapes) {
      if (start.in >= 0) continue;
      const queue = [start];
      start.in = clumps++;
      for (let x = queue.pop(); x; x = queue.pop()) for (const y of shapes) {
        if (y.in >= 0 || !near(x.s.box, y.s.box, TOUCHING) || gapBetween(x.s.soup, y.s.soup, 2 * TOUCHING) > TOUCHING) continue;
        y.in = x.in;
        queue.push(y);
      }
    }
    if (clumps < 2) continue;
    const big = shapes.reduce((a, b) => (b.s.volume > a.s.volume ? b : a)).in;
    const off = shapes.filter((x) => x.in !== big).map((x) => x.name);
    say('WRONG', `${part.name}: ${off.length > 6 ? `${off.slice(0, 6).join(', ')} and ${off.length - 6} more` : off.join(', ')} ${off.length > 1 ? 'touch' : 'touches'} nothing else of this part: ${off.length > 1 ? 'they hang' : 'it hangs'} in the air.`, 'Check where it was put (an outline\'s points count from its "at"), join it on, or make it a part of its own.');
  }
}

function materials(doc: Doc, files: Files, say: Say) {
  const none: string[] = [];
  for (const p of doc.design?.parts ?? []) {
    const file = files[p.file] !== undefined ? safely(() => readJson<PartFile>(files, p.file)) : null;
    const shapes = doc.bodies.filter((b) => p.shapes.includes(b.id));
    if (!p.material && !file?.bodies?.length && shapes.every((b) => matterOf(b).id === 'plastic')) none.push(p.name);
    else if (p.material && !matterFor(p.material).known) say('WRONG', `${p.name}: nothing is known about "${p.material}", so its weight and strength are plastic's.`, 'Name a material from design_calculate what "materials".');
  }
  if (none.length) say('WRONG', `${none.join(', ')}: no material said, so ${none.length > 1 ? 'they weigh and bend' : 'it weighs and bends'} as PLA plastic.`, 'Give each part file its "material" (design_calculate what "choose_material" helps).');
}

function weights(plan: Plan, nameOf: (i: number) => string, say: Say) {
  let left = PAIRS;
  const twice: string[] = [];
  plan.parts.forEach((p, i) => {
    const solids = p.bodies.flatMap((b) => { const s = solidOf(b); return s && !s.open ? [s] : []; });
    const all = solids.reduce((v, s) => v + s.volume, 0);
    let shared = 0;
    for (let a = 0; a < solids.length; a++) for (let b = a + 1; b < solids.length; b++) {
      if (left <= 0 || !near(solids[a].box, solids[b].box, 0)) continue;
      left--;
      shared += meeting(solids[a].soup, solids[b].soup)?.volume ?? 0;
    }
    if (shared > TWICE * all) twice.push(`${nameOf(i)} (${figure((100 * shared) / all)}%, ${figure((p.mass * shared) / all)} kg)`);
  });
  if (twice.length) say('LOOK', `Shapes of one part overlap, so that much of its weight is counted twice: ${twice.join(', ')}.`, 'Let the shapes meet face to face, or join them (shapes_join).');
  if (left <= 0) say('LOOK', 'Too many shapes to look at every pair for weight counted twice.', 'Look at the heavy parts by themselves.');
}

function gears(plan: Plan, nameOf: (i: number) => string, say: Say) {
  const on = new Map(plan.joints.map((p) => [p.joint.id, p]));
  const passes = new Set(plan.passing.flatMap(([a, b]) => [`${a},${b}`, `${b},${a}`]));
  const top = (id: string, seen = 0): string => { const f = on.get(id)?.joint.follows; return f && seen < 50 ? top(f.joint, seen + 1) : id; };
  const linked = plan.joints.filter((p) => p.joint.follows || plan.joints.some((q) => q.joint.follows?.joint === p.joint.id));
  for (let i = 0; i < linked.length; i++) for (let k = i + 1; k < linked.length; k++) {
    const [p, q] = [linked[i], linked[k]];
    if (p.a === q.a || passes.has(`${p.a},${q.a}`) || top(p.joint.id) !== top(q.joint.id)) continue;
    if (plan.parts[p.a].bodies.some((x) => plan.parts[q.a].bodies.some((y) => near(solidOf(x)!.box, solidOf(y)!.box, 0)))) say('LOOK', `${nameOf(p.a)} and ${nameOf(q.a)} turn together but neither follows the other, so if their teeth meet they will fight and jam.`, `If they mesh, make ${q.joint.name} follow ${p.joint.name} (or the other way round); gears follow the gear they touch.`);
  }
}

function proofs(files: Files, plan: Plan, nameOf: (i: number) => string, parts: string[], say: Say) {
  const tabs = Object.keys(files).filter((f) => f.endsWith('.tab.json')).map((f) => safely(() => parseTab(files[f], f))).filter((t): t is TabFile => !!t);
  const scenes = tabs.flatMap((t) => t.scenes ?? []);
  const lines = scenes.flatMap((s) => s.expect ?? []);
  if (plan.joints.length) {
    if (!scenes.length) say('NOT PROVED', 'It has joints, but no scene that moves them.', 'Write run.tab.json: { scenes: [{ title, duration, steps: [{ drive, to, for, most }], expect: ["no stalls", "no overlaps", ...] }] }.');
    else if (!lines.length) say('NOT PROVED', 'Its scenes expect nothing, so they pass whatever happens.', 'Say what must come true in "expect": turns, travel, ratio, settled_speed, power.');
    if (scenes.length && !lines.some((l) => /no\s+overlaps?/i.test(l))) say('NOT PROVED', 'Parts on a joint, and gears, pass through each other here, and no scene looks whether they do.', 'Put "no overlaps" in a scene\'s expect.');
    if (scenes.length && plan.joints.some((j) => j.joint.close) && !lines.some((l) => /no\s+stalls?|settled_speed|turns/i.test(l))) say('NOT PROVED', 'Nothing says the linkage goes all the way round.', 'Expect "no stalls" and "turns of <crank> over 2".');
  }
  const tested = new Set(Object.keys(files).filter((f) => f.endsWith('.test.json')).map((f) => safely(() => (JSON.parse(files[f]) as { body?: string }).body)));
  const moving = [...new Set(plan.parts.map((_, i) => i).filter((i) => !plan.parts[i].fixed).map(nameOf))].filter((n) => parts.includes(n) && !tested.has(n));
  const untested = tested.size ? moving : parts.filter((n) => !tested.has(n));
  if (untested.length) say('NOT PROVED', `Strength: no saved test covers ${untested.length > 8 ? `${untested.slice(0, 8).join(', ')} and ${untested.length - 8} more` : untested.join(', ')}.`, 'For each one that carries load, work the load out (design_calculate) and write <part>.test.json.');
  const engines = scenes.filter((s) => s.engine || s.chambers?.some((c) => c.burn));
  if (engines.length) say('NOT PROVED', 'How hot the parts of the engine get: run its scene, then physics_heat with the heat into its walls as extra. Its oil is not worked out from the shapes.', 'cooling in physics_set says what blows on it; size the rest with design_calculate: fins, running_fit, plain_bearing.');
}

const safely = <T,>(f: () => T): T | null => { try { return f(); } catch { return null; } };

export function reviewText(r: ReturnType<typeof review>): string[] {
  if (!r.remarks.length) return ['Nothing found.'];
  return (['WRONG', 'LOOK', 'NOT PROVED'] as const).flatMap((g) => r.remarks.filter((x) => x.grade === g).map((x) => `${g}: ${x.text} ${x.fix}`));
}
