/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { fail } from '../core/errors';
import { MATTER, ROOM_C, matterOf, warmthOf } from './matter';
import { circuitHeat } from './circuit';
import { heated, warmth } from './warm';
import { planOf, type Plan } from './plan';
import { lastsText } from '../calc/wear';
import type { PersonSize } from './person';
import { sitterOf } from './tryout';
import { World, initPhysics } from './world';
import type { V3 } from './solid';
import { HELD_BY, StrengthError, StrengthTest, hangs, limitOf, pinsOf, type HeldBy, type Load } from './strength';

/** A strength test with nobody watching: a load on a part, and in plain figures whether it holds. */
export interface LoadArgs {
  /** The hardest this joint pushes on it while the model runs, instead of kg or newtons. */
  from_joint?: string;
  seconds?: number;
  person?: PersonSize;
  ids?: string[];
  kg?: number;
  newtons?: number;
  load_on?: string;
  at?: { x?: number; y?: number; z?: number };
  over?: Load['over'];
  towards?: number | 'up' | 'down';
  held?: HeldBy;
  /** The temperature it is tested at, °C (default 20: room temperature). */
  ambientC?: number;
  /** Each part at the temperature it settles at, from what makes heat (physics_heat). */
  heated?: boolean;
}

const G = 9.81;
const figures = (v: number, n = 3) => Number(v.toPrecision(n));
const r1 = (v: number) => { const r = Math.round(v * 10) / 10; return r === 0 ? 0 : r; };

/** Runs the model and gives the hardest a joint pushed on the tested parts: where, which way and how much. */
async function hardest(plan: Plan, tested: Set<number>, id: string, seconds: number, person?: PersonSize): Promise<Pick<Load, 'at' | 'way' | 'newtons'> & { name: string }> {
  const j = plan.joints.find((p) => p.joint.id === id || p.joint.name === id) ?? fail(`No joint "${id}" that can move.`, `Joints: ${plan.joints.map((p) => `${p.joint.id} (${p.joint.name})`).join(', ') || 'none'}`);
  const [onA, onB] = [tested.has(j.a), tested.has(j.b)];
  if (onA === onB) return fail(`${j.joint.name} ${onA ? 'is inside what is tested' : 'does not touch what is tested'}, so it does not push on it.`, 'Give ids: one of the two parts it joins.');
  await initPhysics();
  const riders = person === undefined ? undefined : [sitterOf(plan, person)];
  const world = new World(plan, { riders });
  try {
    while (world.time < seconds && !world.broke) { world.advance(0.02); await new Promise((go) => setTimeout(go, 0)); }
    const got = world.bears(j.joint.id);
    if (world.broke || !got || !(got.peak > 0)) return fail(`${j.joint.name} carries nothing when the model runs.`, 'Give the load as kg or newtons.');
    return { at: j.joint.at, way: got.way.map((v) => (onA ? v : -v)) as V3, newtons: got.peak, name: j.joint.name };
  } finally {
    world.dispose();
  }
}

export async function loadTest(doc: Doc, a: LoadArgs) {
  let newtons = a.from_joint !== undefined ? 1 : a.newtons !== undefined ? Number(a.newtons) : a.kg !== undefined ? Number(a.kg) * G : fail('Say how much: kg or newtons.');
  if (!Number.isFinite(newtons) || newtons <= 0 || newtons > 1e8) return fail('The load must be more than nothing (and at most ten thousand tonnes).');
  if (a.held !== undefined && !HELD_BY.includes(a.held)) return fail(`held must be one of ${HELD_BY.join(', ')}.`);
  if (a.over !== undefined && a.over !== 'spot' && a.over !== 'face') return fail('over must be "spot" or "face".');
  const turn = typeof a.towards === 'number' ? (a.towards * Math.PI) / 180 : 0;
  let way: V3 = a.towards === undefined || a.towards === 'down' ? [0, 0, -1] : a.towards === 'up' ? [0, 0, 1] : typeof a.towards === 'number' && Number.isFinite(turn) ? [Math.cos(turn), Math.sin(turn), 0] : fail('towards must be degrees round from x (0 right, 90 away, 180 left, 270 to the front), "up" or "down".');

  const plan = planOf(doc);
  if (!plan.parts.length) return fail('There is nothing visible to test.', 'Add a shape first.');
  const ambientC = a.ambientC === undefined ? ROOM_C : Number(a.ambientC);
  if (!Number.isFinite(ambientC) || ambientC < -273 || ambientC > 3000) return fail('ambientC must be a temperature in °C, from -273 to 3000.');
  const shapesOf = (id: unknown) => {
    const members = doc.groups.find((g) => g.id === id)?.bodyIds ?? [String(id)];
    const there = members.filter((m) => plan.partOf.has(m));
    return there.length ? there : fail(`No visible shape "${String(id)}".`, `Shapes: ${doc.bodies.filter((b) => b.visible).slice(0, 12).map((b) => `${b.id} (${b.name})`).join(', ')}`);
  };
  if (a.ids !== undefined && (!Array.isArray(a.ids) || !a.ids.length)) return fail('ids must be a list of shape or group ids; leave it out for the whole model.');
  // A piece is tested whole: half of a group would not be held by the other half.
  const parts = new Set(a.ids ? a.ids.flatMap(shapesOf).map((id) => plan.partOf.get(id)!) : plan.parts.keys());
  // Something in the middle of a machine is held where it turns, not by the ground far below it.
  const held = a.held ?? (hangs(plan, parts) ? 'joints' : 'stands');
  const visible = doc.bodies.filter((b) => plan.partOf.has(b.id));
  const tested = visible.filter((b) => parts.has(plan.partOf.get(b.id)!));
  let hot: Map<string, number> | null = null;
  if (a.heated) {
    const extra = circuitHeat(doc);
    if (!heated(doc.bodies, extra)) return fail('Nothing makes heat, so nothing is warm.', 'Give a shape heat or heldC with physics_set, or test it at ambientC.');
    hot = new Map(warmth(doc.bodies, { ambientC, extra }).parts.map((p) => [p.id, p.hottest]));
  }
  const atC = (b: { id: string }) => hot?.get(b.id) ?? ambientC;
  let test: StrengthTest;
  try {
    test = new StrengthTest(tested, visible.filter((b) => !tested.includes(b)), 5000, atC);
  } catch (e) {
    if (e instanceof StrengthError) return fail(e.message, 'Shapes that are glued or screwed together must touch in the model.');
    throw e;
  }
  test.pins = pinsOf(plan, parts);
  const run = a.from_joint === undefined ? null : await hardest(plan, parts, String(a.from_joint), Math.min(20, Math.max(0.1, Number(a.seconds ?? 3) || 3)), a.person);
  if (run) {
    ({ newtons, way } = run);
    // The pin it is pushed at does not hold it as well.
    test.pins = test.pins.filter((p) => Math.hypot(...p.at.map((v, k) => v - run.at[k])) > 0.01);
  }
  if (held === 'joints' && !test.pins.length) return fail('No joint holds it to anything that stands.', 'Give held another way, or add the joint with joint_set.');
  const on = a.load_on === undefined ? null : shapesOf(a.load_on).filter((id) => test.bodies.some((b) => b.id === id));
  if (on && !on.length) return fail('load_on is not part of what is tested.', 'Add it to ids; it must touch the rest.');
  const box = on ? test.solids.filter((_, i) => on.includes(test.bodies[i].id)).reduce((all, s) => ({ min: all.min.map((v, k) => Math.min(v, s.box.min[k])), max: all.max.map((v, k) => Math.max(v, s.box.max[k])) }), { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }) : test.box;
  const top = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, box.max[2]];
  const at = [a.at?.x ?? run?.at[0] ?? top[0], a.at?.y ?? run?.at[1] ?? top[1], a.at?.z ?? run?.at[2] ?? top[2]].map(Number) as V3;
  if (!at.every(Number.isFinite)) return fail('at must be numbers: x, y and z in mm.');

  let pause = Date.now();
  // The server has other people to answer while this runs.
  const found = await test.solve({ at, way, newtons, over: a.over ?? 'spot' }, held, async () => {
    if (Date.now() - pause < 12) return;
    await new Promise((go) => setTimeout(go, 0));
    pause = Date.now();
  });
  const limit = limitOf(found);
  const kilos = (n: number) => (Number.isFinite(n) ? figures(n / G) : 'more than it could be given');
  const weak = test.bodies[found.weakestShape];
  // Warmth, said plainly: a threshold, not a thermal simulation. Nothing here works out how a part heats up.
  const warm = hot
    ? tested.map((b) => ({ id: matterOf(b).id, name: b.name, ...warmthOf(matterOf(b), atC(b)) })).sort((x, y) => x.keeps - y.keeps).slice(0, 12)
    : [...new Set(tested.map((b) => matterOf(b)))].map((m) => ({ id: m.id, name: m.name, ...warmthOf(m, ambientC) }));
  const soft = warm.filter((w) => w.soft);
  const lasts = newtons < limit ? lastsText(test.matters[found.weakestShape], found.worst, atC(weak)) : null;
  return {
    holds: newtons < limit,
    ...(found.tips !== null && found.tips <= newtons ? { why: found.tips === 0 ? 'it does not stand by itself' : 'it tips over' } : found.buckles !== null && newtons >= found.buckles ? { why: 'it bows sideways and folds (buckles)' } : newtons >= found.holds ? { why: `${weak.name} gives way` } : {}),
    kg: figures(newtons / G),
    holdsUpToKg: kilos(Math.min(found.holds, found.buckles ?? Infinity)),
    ...(found.buckles !== null ? { bucklesAtKg: kilos(found.buckles), materialHoldsKg: kilos(found.holds) } : {}),
    timesTheLoad: Number.isFinite(limit) ? figures(limit / newtons, 2) : undefined,
    ...(found.tips !== null ? { tipsAtKg: kilos(found.tips) } : {}),
    ...(run ? { load: `${figures(run.newtons)} N: the hardest ${run.name} pushed on it as the model ran` } : {}),
    bendsMm: figures(found.bends, 2),
    ...(lasts ? { comingAndGoing: lasts } : {}),
    weakest: { shape: weak.id, name: weak.name, madeOf: test.matters[found.weakestShape].id, at: { x: r1(found.weakest[0]), y: r1(found.weakest[1]), z: r1(found.weakest[2]) } },
    tested: { shapes: tested.slice(0, 12).map((b) => b.id), ...(tested.length > 12 ? { andMore: tested.length - 12 } : {}), kg: figures(test.mass) },
    held,
    ambientC,
    ...(soft.length ? { soft: soft.map((w) => `${w.name} is at or past its softening point (${w.softenC} °C): it has given up its stiffness and strength`) } : {}),
    ...(hot || ambientC !== ROOM_C ? { warmth: warm.map((w) => ({ ...(hot ? { name: w.name, atC: Math.round(w.atC) } : {}), madeOf: w.id, keeps: w.keeps, softenC: w.softenC, soft: w.soft })) } : {}),
    ...(found.notes.length ? { notes: found.notes } : {}),
    estimate: 'A steady load on one glued piece, with handbook strengths. Joints, screws, glue lines, print layers, wood grain and knocks are not in it; buckling is, for a perfectly straight part. Never the last word where someone could be hurt. Nothing in the model was changed.',
  };
}
