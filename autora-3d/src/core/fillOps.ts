/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MATTER, matterNamed, matterOf } from '../physics/matter';
import { solidOf } from '../physics/solid';
import { finishOfMatter } from '../utils/made';
import { hollowsUnder, manifoldReady } from '../utils/manifoldBoolean';
import { groupChain } from '../utils/groups';
import type { Doc } from './doc';
import { fail } from './errors';
import type { IdGen } from './doc';
import { addSurface, groupShapes, type OpResult } from './ops';

export interface FillArgs {
  /** The vessel: a shape, a group, or several shapes that hold it together. */
  in?: string[] | string;
  with?: string;
  /** How full: 1 is to the brim (0.8 without). */
  full?: number;
  /** Or how high it stands, mm above the ground. */
  level?: number;
  /** Or how much of it. */
  millilitres?: number;
  name?: string;
}

export const litres = (mm3: number) => (mm3 >= 1e5 ? `${Number((mm3 / 1e6).toPrecision(3))} L` : `${Number((mm3 / 1e3).toPrecision(3))} ml`);

/** Fills a vessel with a liquid: a shape of its own that fits the hollow, grouped with the vessel, whose weight it then adds to. */
export function fillVessel(doc: Doc, ids: IdGen, a: FillArgs): OpResult<{ id: string; of: string; holds: string; kg: number; level: number; brim: number; brimHolds: string }> {
  const asked = typeof a.in === 'string' ? [a.in] : Array.isArray(a.in) ? a.in : [];
  if (!asked.length) return fail('Say what to fill: in is the vessel, a shape or group id, or a list of them.');
  const wanted = new Set(asked.flatMap((id) => doc.groups.find((g) => g.id === id)?.bodyIds ?? [id]));
  const vessel = doc.bodies.filter((b) => wanted.has(b.id));
  if (!vessel.length) return fail(`No shape "${asked.join(', ')}".`);
  const matter = matterNamed(String(a.with ?? 'water'));
  if (matter?.family !== 'liquid') return fail(`"${a.with}" is not a liquid.`, `Liquids: ${MATTER.filter((m) => m.family === 'liquid').map((m) => m.id).join(', ')}`);
  if (!manifoldReady()) return fail('The solid engine has not started yet.', 'Try again in a moment.');
  // What is in it already takes up its own room: a second liquid goes on top of the first.
  const solids = vessel.flatMap((b) => solidOf(b) ?? []);
  const [lo, hi] = [Math.min(...solids.map((s) => s.box.min[2])), Math.max(...solids.map((s) => s.box.max[2]))];
  const at = (level: number) => {
    const all = hollowsUnder(solids.map((s) => s.soup), level);
    if (!all) return fail('That vessel is not a closed solid (its surface has holes or folds), so what it holds cannot be worked out.', 'Make it by cutting a smaller shape out of a bigger one.');
    return all.sort((x, y) => y.volume - x.volume)[0] ?? null;
  };
  // The brim: from the top down, the first level that holds, then closer to it.
  let holds = -1, spills = hi;
  for (let i = 0; i <= 40 && holds < 0; i++) {
    const level = hi - ((hi - lo) * i) / 40 - 1e-3;
    if ((at(level)?.volume ?? 0) > 1) holds = level; else spills = level;
  }
  if (holds < 0) return fail('It has no hollow that would hold a liquid: it would run out.', 'A vessel is open at the top at most: cut the hollow out with shape_subtract and leave a floor. Give all the shapes that hold it together.');
  for (let i = 0; i < 9 && spills - holds > 0.02; i++) { const mid = (holds + spills) / 2; if ((at(mid)?.volume ?? 0) > 1) holds = mid; else spills = mid; }
  const brim = at(holds)!;
  let bottom = Infinity;
  for (let i = 2; i < brim.positions.length; i += 3) bottom = Math.min(bottom, brim.positions[i]);
  let level = a.level ?? bottom + (holds - bottom) * (a.full ?? 0.8);
  if (a.millilitres !== undefined) {
    const want = Number(a.millilitres) * 1000;
    if (!(want > 0)) return fail('millilitres must be more than 0.');
    if (want > brim.volume * 1.0001) return fail(`It holds ${litres(brim.volume)} to the brim, less than ${litres(want)}.`);
    let [p, q] = [bottom, holds];
    for (let i = 0; i < 14; i++) { const mid = (p + q) / 2; if ((at(mid)?.volume ?? 0) < want) p = mid; else q = mid; }
    level = q;
  }
  if (!Number.isFinite(level) || level <= bottom + 0.05 || level > holds + 0.05) return fail(`The liquid must stand between ${bottom.toFixed(1)} mm (its floor) and ${holds.toFixed(1)} mm (its brim).`);
  const body = at(Math.min(level, holds));
  if (!body) return fail('Nothing would stay in it at that level.');
  const made = addSurface(doc, ids, { positions: body.positions, indices: body.indices }, { name: a.name ?? matter.name, color: finishOfMatter(matter.id).color, material: 'made' }, matter.name);
  const { id } = made.result;
  let next: Doc = { ...made.doc, bodies: made.doc.bodies.map((b) => (b.id === id ? { ...b, physical: { madeOf: matter.id } } : b)) };
  // They go together when moved, as they do when tried out.
  const home = vessel[0].groupId && vessel.every((b) => b.groupId === vessel[0].groupId) ? vessel[0].groupId : null;
  if (home) next = { ...next, bodies: next.bodies.map((b) => (b.id === id ? { ...b, groupId: home } : b)), groups: next.groups.map((g) => (g.id === home || groupChain(next.groups, home).some((x) => x.id === g.id) ? { ...g, bodyIds: [...g.bodyIds, id] } : g)) };
  else next = groupShapes(next, ids, { ids: [...vessel.map((b) => b.id), id], name: vessel[0].name }).doc;
  const volume = solidOf(next.bodies.find((b) => b.id === id)!)?.volume ?? body.volume;
  return { doc: next, result: { id, of: matter.id, holds: litres(volume), kg: Number((volume * 1e-9 * matterOf(next.bodies.find((b) => b.id === id)!).density).toPrecision(3)), level: Number(level.toFixed(1)), brim: Number(holds.toFixed(1)), brimHolds: litres(brim.volume) } };
}
