/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D } from '../types';
import { solidOf } from '../physics/solid';
import { MAKERS, makeShapes } from '../project/makers';
import { evenly } from '../utils/evenly';
import type { Doc, IdGen } from './doc';
import { settle } from './doc';
import { fail } from './errors';
import { addShape, buildMesh, editable, groupShapes, sculptBlend, type OpResult } from './ops';
import { setPhysics } from './physicsOps';

/**
 * What a person starts from on each side of 3D (autora/way.ts): a lump of clay to sculpt, or a machine part made to size. The parts
 * are the ones a design's files are made with (project/makers.ts), so a gear is the same gear whoever asks for it.
 */
export type Clay = 'ball' | 'egg' | 'limb' | 'block';
export const CLAYS: Record<Clay, string> = { ball: 'Ball of clay', egg: 'Egg of clay', limb: 'Limb of clay', block: 'Block of clay' };

const MOST_TRIANGLES = 30_000;

/** Where something this wide goes: beside what is there, or in the middle of nothing. */
const beside = (doc: Doc, wide: number): number => {
  const right = Math.max(...doc.bodies.filter((b) => b.visible).map((b) => solidOf(b)?.box.max[0] ?? -Infinity), -Infinity);
  return Number.isFinite(right) ? Math.round(right + wide / 2 + 15) : 0;
};

export function addClay(doc: Doc, ids: IdGen, kind: Clay): OpResult<{ id: string }> {
  const x = beside(doc, 60);
  const at = (z: number) => ({ x, y: 0, z });
  const part = { ball: { kind: 'sphere' as const, at: at(30), radius: 30 }, egg: { kind: 'ellipsoid' as const, at: at(40), radii: { x: 28, y: 28, z: 40 } }, limb: { kind: 'capsule' as const, at: at(18), to: at(110), radius: 18, radius2: 12 }, block: { kind: 'box' as const, at: at(28), radii: { x: 30, y: 30, z: 28 }, round: 8 } }[kind];
  const r = sculptBlend(doc, ids, { parts: [part], name: CLAYS[kind].replace(' of clay', ''), detail: 72 });
  return { doc: r.doc, result: { id: r.result.id } };
}

/** A shape made to size becomes one that can be sculpted: the same form, name and finish, with a surface fine enough for the brush. */
export function toClay(doc: Doc, ids: IdGen, id: string): OpResult<{ id: string }> {
  const old = editable(doc, id);
  if (old.mesh) return fail(`${old.name} can be sculpted already.`);
  const solid = solidOf(old) ?? fail(`${old.name} is not a closed shape.`);
  const long = Math.max(...solid.box.max.map((v, k) => v - solid.box.min[k]));
  // As fine as a brush wants, and no finer than one surface may be.
  let edge = long / 45;
  let soup = evenly(solid.soup, edge);
  while (soup.length / 9 > MOST_TRIANGLES && edge < long / 4) soup = evenly(solid.soup, (edge *= 1.3));
  const [vertices, triangles, seen]: [number[][], number[][], Map<string, number>] = [[], [], new Map()];
  for (let i = 0; i < soup.length; i += 9) {
    const t = [0, 3, 6].map((o) => {
      const p = [soup[i + o], soup[i + o + 1], soup[i + o + 2]].map((v) => Math.round(v * 1000) / 1000);
      const key = p.join();
      if (!seen.has(key)) seen.set(key, vertices.push(p) - 1);
      return seen.get(key)!;
    });
    if (new Set(t).size === 3) triangles.push(t);
  }
  const made = buildMesh(doc, ids, { vertices, triangles, name: old.name });
  const fresh = made.doc.bodies.find((b) => b.id === made.result.id)!;
  const { basePoints: _p, cornerRadii: _r, holes: _h, frame: _f, physical: _m, ...kept } = old as Body3D & Record<string, unknown>;
  const body = { ...kept, points: fresh.points, ...(fresh.basePoints ? { basePoints: fresh.basePoints } : {}), mesh: fresh.mesh, extrusionHeight: fresh.extrusionHeight, elevation: Math.round(solid.box.min[2] * 100) / 100 } as Body3D;
  return { doc: settle({ ...doc, bodies: doc.bodies.map((b) => (b.id === id ? body : b)) }), result: { id } };
}

interface Ready { label: string; hint: string; numbers: Record<string, { label: string; value: number; unit?: string }>; size?: string; wide: (v: Record<string, number>) => number }
const mm = 'mm';
const SIZES = ['M3', 'M4', 'M5', 'M6', 'M8', 'M10', 'M12', 'M16', 'M20', 'M24'];
/** The ready-made parts a person can add by themselves, with fair figures to start from. */
export const READY: Record<string, Ready> = {
  gear: { label: 'Gear', hint: 'Teeth that really mesh: gears with the same tooth size fit each other', numbers: { teeth: { label: 'Teeth', value: 24 }, module: { label: 'Tooth size (module)', value: 2, unit: mm }, width: { label: 'Thick', value: 10, unit: mm }, bore: { label: 'Hole', value: 8, unit: mm } }, wide: (v) => (v.teeth + 2) * v.module },
  bolt: { label: 'Bolt', hint: 'Metric, with a hex head', size: 'M8', numbers: { length: { label: 'Long', value: 30, unit: mm } }, wide: () => 36 },
  nut: { label: 'Nut', hint: 'Metric', size: 'M8', numbers: {}, wide: () => 36 },
  spring: { label: 'Coil spring', hint: 'Wound wire', numbers: { wire: { label: 'Wire', value: 2, unit: mm }, coil: { label: 'Coil across', value: 20, unit: mm }, turns: { label: 'Turns', value: 8 }, length: { label: 'Long', value: 50, unit: mm } }, wide: (v) => v.coil + v.wire },
  tube: { label: 'Tube', hint: 'Round, with a hole through it', numbers: { diameter: { label: 'Across', value: 30, unit: mm }, bore: { label: 'Hole', value: 24, unit: mm }, length: { label: 'Long', value: 80, unit: mm } }, wide: (v) => v.diameter },
  cam: { label: 'Cam', hint: 'Lifts what rides on it once a turn, without a jolt', numbers: { base: { label: 'Radius when shut', value: 15, unit: mm }, lift: { label: 'Lift', value: 6, unit: mm }, opens: { label: 'Open for', value: 120, unit: '°' }, roller: { label: 'Follower radius', value: 8, unit: mm }, width: { label: 'Thick', value: 10, unit: mm }, bore: { label: 'Hole', value: 10, unit: mm } }, wide: (v) => (v.base + v.lift) * 2 },
};
export const READY_SIZES = SIZES;

export interface ReadyArgs { kind: string; numbers?: Record<string, number>; size?: string }

export function addReady(doc: Doc, ids: IdGen, a: ReadyArgs): OpResult<{ ids: string[] }> {
  const r = Object.hasOwn(READY, a.kind) && Object.hasOwn(MAKERS, a.kind) ? READY[a.kind] : fail(`No ready-made "${a.kind}".`, `There are: ${Object.keys(READY).join(', ')}.`);
  const numbers = Object.fromEntries(Object.entries(r.numbers).map(([k, x]) => [k, a.numbers?.[k] ?? x.value]));
  const x = beside(doc, r.wide(numbers));
  const head = a.kind === 'bolt' ? 15 : 0;
  const made = makeShapes({ make: a.kind, at: [x, 0, head], ...numbers, ...(r.size ? { size: a.size ?? r.size } : {}) }, r.label, r.label, (name) => fail(`${name} is not a number.`));
  let next = doc;
  const added: string[] = [];
  for (const m of made) {
    if ('flat' in m) {
      const plain = addShape(next, ids, { kind: 'box', name: m.name, x, y: 0 });
      const { holes, ...flat } = m.flat;
      const { basePoints: _p, cornerRadii: _r, holes: _h, ...bare } = plain.doc.bodies.find((b) => b.id === plain.result.id)!;
      next = settle({ ...plain.doc, bodies: plain.doc.bodies.map((b) => (b.id === plain.result.id ? { ...bare, ...flat, ...(holes.length ? { holes } : {}) } : b)) });
      added.push(plain.result.id);
    } else {
      const mesh = buildMesh(next, ids, { ...m.mesh, name: m.name });
      next = mesh.doc;
      added.push(mesh.result.id);
    }
  }
  if (added.length > 1) next = groupShapes(next, ids, { ids: added, name: r.label }).doc;
  return { doc: setPhysics(next, { ids: added, madeOf: 'steel' }).doc, result: { ids: added } };
}
