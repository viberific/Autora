/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { BevelStyle, Body3D, RoundedEdge } from '../types';
import { Nearest } from '../form/mesh';
import { buildBodyGeometry } from './bodyGeometry';
import { isClosed, subtractAll } from './manifoldBoolean';
import { meshGeometry } from './meshImport';
import { frameMatrix } from './frame';

/**
 * The sharp edges of a shape that has no outline to find them by: a sculpted or lofted surface, a mesh, or a profile drawn on a wall
 * (a curved skateboard deck). They are found on its surface, where two faces meet at an angle, and each can be rounded or cut flat by a
 * cutter run along it. Edges are rounded in steps, as they were asked for: the rim of a board whose corners were rounded first runs on
 * round those corners. All of it is in the shape's own space, y up, from its underside.
 */
export interface Crease {
  /** From where its middle is, so an edge that gets rounded is still the one that was picked. */
  index: number;
  /** As an outline's edges are told apart: the vertical ones are corners, the others the top or the bottom by which way they face. */
  kind: 'top' | 'bottom' | 'corner';
  path: THREE.Vector3[];
  closed: boolean;
  /** For each step of the path, the two faces that meet there: `into` lies in the face, away from the edge, and `out` is the face's normal. */
  sides: [Side, Side][];
  /** Whether the path stops, at each end, where another sharp edge starts: a cut then goes on past it, into the air. */
  open: [boolean, boolean];
  /** Its middle (x, y, height), by which a rounding finds its edge again after the shape is moved or stretched. */
  at: [number, number, number];
}
interface Side { into: THREE.Vector3; out: THREE.Vector3; face: number }
interface Surface { points: THREE.Vector3[]; faces: Uint32Array; normals: THREE.Vector3[]; next: Int32Array; shut: boolean; creases: Crease[]; geometry: THREE.BufferGeometry | null; /** What the last rounding made of it. */ then?: { asked: string; surface: Surface } }

/** Two faces that meet at less than this are one curved surface, and an edge that turns by more than this has a corner in it. */
const SHARP = Math.cos(THREE.MathUtils.degToRad(35));
const TURN = Math.cos(THREE.MathUtils.degToRad(40));
/** With more edges than this it is a faceted form, whose facets are its look. */
const MOST = 400;
const ROUND_STEPS = 14;

/** Shapes whose edges are found on their surface. */
export const byCreases = (body: Body3D): boolean => !!body.mesh || !!body.frame;

const first = new WeakMap<object, { like: string; surface: Surface }>();
/** The shape before any of its edges were rounded. Kept with its mesh or outline, so moving it up or down or about does not ask again. */
function sharpOf(body: Body3D): Surface {
  const key = body.mesh ?? body.points;
  const like = JSON.stringify([body.extrusionHeight, body.frame ?? null, body.mesh ? null : body.holes ?? null]);
  const kept = first.get(key);
  if (kept?.like === like) return kept.surface;
  const plain = { ...body, rounded: undefined, elevation: 0 };
  const surface = surfaceFrom(body.mesh ? meshGeometry(plain) : buildBodyGeometry(plain), body);
  first.set(key, { like, surface });
  return surface;
}

interface Stage { surface: Surface; done: { edge: RoundedEdge; crease: Crease }[] }
/** The shape step by step: each step's edges are found on what the steps before it left. The last has nothing more done to it. */
function stagesOf(body: Body3D): Stage[] {
  let surface = sharpOf(body);
  const stages: Stage[] = [];
  const steps = [...new Set((body.rounded ?? []).map((r) => r.step))].sort((a, b) => a - b);
  for (const step of steps) {
    const now = surface;
    const done = body.rounded!.filter((r) => r.step === step).flatMap((edge) => { const crease = nearest(now, edge); return crease && edge.size > 0 ? [{ edge, crease }] : []; });
    const asked = JSON.stringify(done.map(({ edge, crease }) => [crease.index, edge.size, edge.style]));
    if (now.then?.asked !== asked) {
      const cutters = done.flatMap(({ edge, crease }) => cutter(crease, edge.size, edge.style) ?? []);
      const cut = cutters.length && now.geometry ? subtractAll(now.geometry, cutters) : null;
      cutters.forEach((c) => c.dispose());
      now.then = { asked, surface: cut ? surfaceFrom(cut, body) : now };
    }
    stages.push({ surface: now, done });
    surface = now.then.surface;
  }
  return [...stages, { surface, done: [] }];
}
const lastOf = (body: Body3D) => { const all = stagesOf(body); return all[all.length - 1].surface; };
/** The shape with its edges rounded, standing on its elevation; null when nothing is. */
export function roundedGeometry(body: Body3D): THREE.BufferGeometry | null {
  const s = body.rounded?.length ? lastOf(body) : null;
  return s?.geometry ? s.geometry.clone().translate(0, body.elevation ?? 0, 0) : null;
}
/** What stays the same object for as long as the shape's surface does, however it is moved up or down. */
export const surfaceKey = (body: Body3D): object => (body.rounded?.length ? lastOf(body) : body.mesh!);

/** Its edges now: those still sharp, and those that were rounded. */
function edgesNow(body: Body3D): { crease: Crease; surface: Surface; edge?: RoundedEdge }[] {
  const all = stagesOf(body);
  const done = all.flatMap(({ surface, done }) => done.map((d) => ({ ...d, surface })));
  const taken = new Set(done.map((d) => d.crease.index));
  const { surface } = all[all.length - 1];
  return [...done, ...surface.creases.filter((c) => !taken.has(c.index)).map((crease) => ({ crease, surface }))];
}

function surfaceFrom(g: THREE.BufferGeometry | null, body: Body3D): Surface {
  const none: Surface = { points: [], faces: new Uint32Array(), normals: [], next: new Int32Array(), shut: false, creases: [], geometry: null };
  if (!g) return none;
  const pos = g.getAttribute('position');
  const idx = g.getIndex();
  const count = idx ? idx.count : pos.count;
  const names = new Map<string, number>();
  const points: THREE.Vector3[] = [];
  const faces: number[] = [];
  for (let t = 0; t + 2 < count; t += 3) {
    const tri = [0, 1, 2].map((k) => {
      const v = idx ? idx.getX(t + k) : t + k;
      const key = `${Math.round(pos.getX(v) * 500)},${Math.round(pos.getY(v) * 500)},${Math.round(pos.getZ(v) * 500)}`;
      let n = names.get(key);
      if (n === undefined) { names.set(key, (n = points.length)); points.push(new THREE.Vector3(pos.getX(v), pos.getY(v), pos.getZ(v))); }
      return n;
    });
    if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[2] !== tri[0]) faces.push(...tri);
  }
  const shut = isClosed(g);
  // A surface may have come in inside out.
  let inside = 0;
  const cross = new THREE.Vector3();
  for (let t = 0; t < faces.length; t += 3) inside += points[faces[t]].dot(cross.crossVectors(points[faces[t + 1]], points[faces[t + 2]]));
  if (inside < 0) for (let t = 0; t < faces.length; t += 3) [faces[t + 1], faces[t + 2]] = [faces[t + 2], faces[t + 1]];
  const geometry = new THREE.BufferGeometry().setFromPoints(points).setIndex(faces);
  g.dispose();
  const [e1, e2] = [new THREE.Vector3(), new THREE.Vector3()];
  const normals: THREE.Vector3[] = [];
  for (let t = 0; t < faces.length; t += 3) normals.push(e1.subVectors(points[faces[t + 1]], points[faces[t]]).cross(e2.subVectors(points[faces[t + 2]], points[faces[t]])).clone().normalize());
  // Which face is over each of a face's three sides.
  const next = new Int32Array(faces.length).fill(-1);
  const seen = new Map<number, number>();
  for (let i = 0; i < faces.length; i++) {
    const [a, b] = [faces[i], faces[i - (i % 3) + ((i + 1) % 3)]];
    const key = Math.min(a, b) * points.length + Math.max(a, b);
    const other = seen.get(key);
    if (other === undefined) seen.set(key, i);
    else { next[i] = other; next[other] = i; }
  }
  const surface: Surface = { points, faces: Uint32Array.from(faces), normals, next, shut, creases: [], geometry };
  if (shut) surface.creases = chains(surface, body);
  return surface;
}

/** A whole number for a place, the same for as long as it is that place (to a tenth of a millimetre). */
function numberOf(at: number[]): number {
  let n = 7;
  for (const v of at) n = (Math.imul(n, 31) + Math.round(v * 10)) | 0;
  return n >>> 1;
}

/** One step along a sharp edge, from `a` to `b`. */
interface Step { a: number; b: number; sides: [Side, Side] }

function chains(s: Surface, body: Body3D): Crease[] {
  const steps: Step[] = [];
  const at = new Map<number, number[]>();
  const along = new THREE.Vector3();
  for (let i = 0; i < s.faces.length; i++) {
    const j = s.next[i];
    if (j <= i) continue;
    const [f, g] = [Math.floor(i / 3), Math.floor(j / 3)];
    if (s.normals[f].dot(s.normals[g]) > SHARP) continue;
    const [a, b] = [s.faces[i], s.faces[f * 3 + ((i + 1) % 3)]];
    along.subVectors(s.points[b], s.points[a]).normalize();
    const into = (t: number, corner: number): Side => {
      const v = s.points[s.faces[t * 3 + ((corner + 2) % 3)]].clone().sub(s.points[a]);
      return { into: v.addScaledVector(along, -v.dot(along)).normalize(), out: s.normals[t], face: t };
    };
    const sides: [Side, Side] = [into(f, i % 3), into(g, j % 3)];
    // An inside corner has nothing to take away.
    if (sides[1].into.dot(sides[0].out) > -1e-3) continue;
    for (const v of [a, b]) at.set(v, [...(at.get(v) ?? []), steps.length]);
    steps.push({ a, b, sides });
    if (steps.length > 20000) return [];
  }
  const way = (k: number, from: number) => { const e = steps[k]; return s.points[e.a === from ? e.b : e.a].clone().sub(s.points[from]).normalize(); };
  /** The step the edge goes on with past a point, or -1 where it stops: a meeting of three, or a corner. */
  const onward = (k: number, v: number): number => {
    const here = at.get(v)!;
    if (here.length !== 2) return -1;
    const n = here[0] === k ? here[1] : here[0];
    return way(k, v).dot(way(n, v)) < -TURN ? n : -1;
  };
  const used = new Uint8Array(steps.length);
  const found: Crease[] = [];
  for (let k = 0; k < steps.length; k++) {
    if (used[k]) continue;
    // Back to where it starts, or all the way round.
    let [first, from] = [k, steps[k].a];
    let closed = false;
    for (;;) {
      const back = onward(first, from);
      if (back < 0) break;
      if (back === k) { closed = true; break; }
      from = steps[back].a === from ? steps[back].b : steps[back].a;
      first = back;
    }
    if (closed) [first, from] = [k, steps[k].a];
    const path = [s.points[from]];
    const sides: [Side, Side][] = [];
    let end = from;
    for (let e = first; e >= 0 && !used[e]; ) {
      used[e] = 1;
      const forward = steps[e].a === end;
      sides.push(forward ? steps[e].sides : [steps[e].sides[1], steps[e].sides[0]]);
      end = forward ? steps[e].b : steps[e].a;
      path.push(s.points[end]);
      e = onward(e, end);
    }
    if (closed) path.pop();
    const middle = path.reduce((m, p) => m.add(p), new THREE.Vector3()).divideScalar(path.length);
    const own = [middle.x, -middle.z, middle.y].map((v) => Math.round(v * 1000) / 1000) as [number, number, number];
    found.push({ index: numberOf(own), kind: 'top', path, closed, sides, open: [at.get(from)!.length > 1, at.get(end)!.length > 1], at: own });
    if (found.length > MOST) return [];
  }
  const turn = body.frame ? new THREE.Matrix4().extractRotation(frameMatrix(body.frame)) : null;
  const up = (v: THREE.Vector3) => (turn ? v.clone().applyMatrix4(turn).y : v.y);
  for (const c of found) {
    const run = c.path[c.path.length - 1].clone().sub(c.path[0]);
    const faces = c.sides.reduce((sum, [a, b]) => sum + up(a.out) + up(b.out), 0);
    c.kind = !c.closed && run.lengthSq() > 0 && Math.abs(up(run.normalize())) > 0.75 ? 'corner' : faces < 0 ? 'bottom' : 'top';
  }
  return found;
}

// ---- What is rounded ---------------------------------------------------------------------------------------------------

/** The edge of a surface a rounding is on: the nearest to where it was. */
function nearest(s: Surface, r: RoundedEdge): Crease | null {
  const far = (c: Crease) => Math.hypot(...c.at.map((v, k) => v - r.at[k]));
  return s.creases.reduce<Crease | null>((best, c) => (!best || far(c) < far(best) ? c : best), null);
}
/** The rounding on an edge, if it has one. */
export const roundingOf = (body: Body3D, index: number): RoundedEdge | undefined => (body.rounded?.length ? edgesNow(body).find((e) => e.crease.index === index)?.edge : undefined);

/** Sets the size or the way some edges are rounded; 0 makes them sharp again. `usual` is the size one starts with. */
export function roundEdges(body: Body3D, edges: number[], patch: { size?: number; style?: BevelStyle }, usual: number): Partial<Body3D> {
  const picked = edgesNow(body).filter((e) => edges.includes(e.crease.index));
  const had = new Set(picked.map((e) => e.edge));
  const kept = (body.rounded ?? []).filter((r) => !had.has(r));
  if (patch.size !== undefined && patch.size <= 0) return { rounded: kept.length ? kept : undefined };
  const most = roundLimit(body, edges);
  const step = Math.max(0, ...(body.rounded ?? []).map((r) => r.step)) + 1;
  const made = picked.map(({ crease, edge }): RoundedEdge => ({ at: edge?.at ?? crease.at, step: edge?.step ?? step, size: Math.min(most, patch.size ?? edge?.size ?? usual), style: patch.style ?? edge?.style ?? 'round' }));
  const rounded = [...kept, ...made.filter((r) => r.size > 0)];
  return { rounded: rounded.length ? rounded : undefined };
}

/** How far some edges may be cut back at once: as far as the faces beside them go, or half of that when more than one is. */
export function roundLimit(body: Body3D, edges: number[]): number {
  const picked = edgesNow(body).filter((e) => edges.includes(e.crease.index));
  let most = Infinity;
  for (const { crease: c, surface } of picked) {
    const k = Math.floor(c.sides.length / 2);
    const from = c.path[k].clone().lerp(c.path[(k + 1) % c.path.length], 0.5);
    for (const side of c.sides[k]) most = Math.min(most, reach(surface, side, from));
  }
  return Number.isFinite(most) ? Math.max(0, Math.round(most * (picked.length > 1 ? 0.49 : 0.96) * 10) / 10) : 0;
}

/** How far a face goes on from its edge, with what curves gently on from it. */
function reach(s: Surface, side: Side, from: THREE.Vector3): number {
  const seen = new Set([side.face]);
  const open = [side.face];
  let far = 0;
  while (open.length) {
    const t = open.pop()!;
    for (let k = 0; k < 3; k++) {
      far = Math.max(far, s.points[s.faces[t * 3 + k]].clone().sub(from).dot(side.into));
      const n = s.next[t * 3 + k] < 0 ? -1 : Math.floor(s.next[t * 3 + k] / 3);
      if (n < 0 || seen.has(n) || s.normals[n].dot(side.out) < 0.82 || s.normals[n].dot(s.normals[t]) < SHARP) continue;
      seen.add(n);
      open.push(n);
    }
  }
  return far;
}

/** What is cut away to round or flatten an edge: a solid in the shape's own space. */
function cutter(c: Crease, size: number, style: BevelStyle): THREE.BufferGeometry | null {
  const past = Math.max(0.05, size * 0.02);
  const count = c.path.length;
  const steps = c.sides.length;
  const dirs = c.sides.map((_, i) => c.path[(i + 1) % count].clone().sub(c.path[i]).normalize());
  /** The cross-section at a step of the edge, from the edge: along one face, over the edge through the air, and back along the curve. */
  const section = ([a, b]: [Side, Side]): THREE.Vector3[] => {
    const inside = Math.acos(THREE.MathUtils.clamp(a.into.dot(b.into), -1, 1));
    const radius = size * Math.tan(inside / 2);
    const mid = a.into.clone().add(b.into).normalize().multiplyScalar(radius / Math.sin(inside / 2));
    const [A, B] = [a.into.clone().multiplyScalar(size), b.into.clone().multiplyScalar(size)];
    const outer = a.out.clone().add(b.out);
    outer.multiplyScalar((2 * past) / Math.max(0.2, outer.lengthSq()));
    const ring = [A.clone().addScaledVector(a.out, past), outer, B.clone().addScaledVector(b.out, past), B];
    if (style === 'round') {
      const [from, to] = [B.clone().sub(mid), A.clone().sub(mid)];
      const sweep = from.angleTo(to);
      for (let i = 1; i < ROUND_STEPS; i++) {
        const t = i / ROUND_STEPS;
        ring.push(mid.clone().addScaledVector(from, Math.sin((1 - t) * sweep) / Math.sin(sweep)).addScaledVector(to, Math.sin(t * sweep) / Math.sin(sweep)));
      }
    }
    ring.push(A);
    return ring;
  };
  const own = c.sides.map(section);
  const rings = c.path.map((p, i) => {
    const [before, after] = [c.closed ? (i - 1 + steps) % steps : i - 1, i < steps ? i : -1];
    const both = [before, after].filter((k) => k >= 0);
    // Both steps' sections are carried on to the plane that halves the turn between them, and meet there.
    const across = both.reduce((sum, k) => sum.add(dirs[k]), new THREE.Vector3()).normalize();
    return own[both[0]].map((_, m) => both.reduce((sum, k) => {
      const w = own[k][m];
      return sum.add(w).addScaledVector(dirs[k], -w.dot(across) / dirs[k].dot(across));
    }, new THREE.Vector3()).divideScalar(both.length).add(p));
  });
  if (!c.closed) {
    if (c.open[0]) rings[0].forEach((v) => v.addScaledVector(dirs[0], -size - past));
    if (c.open[1]) rings[count - 1].forEach((v) => v.addScaledVector(dirs[steps - 1], size + past));
  }
  const n = rings[0].length;
  const positions = rings.flat().flatMap((v) => [v.x, v.y, v.z]);
  const indices: number[] = [];
  for (let i = 0; i < (c.closed ? count : count - 1); i++) for (let m = 0; m < n; m++) {
    const [p, q] = [i * n, ((i + 1) % count) * n];
    const o = (m + 1) % n;
    indices.push(p + m, p + o, q + m, p + o, q + o, q + m);
  }
  if (!c.closed) {
    const x = c.sides[0][0].into;
    const y = c.sides[0][0].out;
    const lid = THREE.ShapeUtils.triangulateShape(own[0].map((w) => new THREE.Vector2(w.dot(x), w.dot(y))), []);
    const ccw = THREE.ShapeUtils.area(own[0].map((w) => new THREE.Vector2(w.dot(x), w.dot(y)))) > 0;
    // The sides run one way round the section, so the lids go by them and not by which way the triangulation came out.
    const good = lid.map((t) => { const [p, q, r] = t.map((k) => new THREE.Vector2(own[0][k].dot(x), own[0][k].dot(y))); return (THREE.ShapeUtils.area([p, q, r]) > 0) === ccw ? t : [t[0], t[2], t[1]]; });
    for (const [a, b, d] of good) indices.push(a, d, b, (count - 1) * n + a, (count - 1) * n + b, (count - 1) * n + d);
  }
  let volume = 0;
  const at = (i: number) => new THREE.Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]).sub(c.path[0]);
  for (let t = 0; t < indices.length; t += 3) volume += at(indices[t]).dot(at(indices[t + 1]).cross(at(indices[t + 2])));
  if (!Number.isFinite(volume) || Math.abs(volume) < 1e-9) return null;
  if (volume < 0) for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(positions), 3));
  g.setIndex(indices);
  return g;
}

/** Its edges, each where it is drawn and picked: on the curve once it is rounded, and not in the air where it was. */
export function creaseLines(body: Body3D): { kind: Crease['kind']; index: number; points: { x: number; y: number; z: number }[] }[] {
  const lift = body.elevation ?? 0;
  return edgesNow(body).map(({ crease: c, edge: r }) => {
    const line = c.path.map((p, i) => {
      const at = p.clone().setY(p.y + lift);
      if (!r) return at;
      const [a, b] = c.sides[Math.min(i, c.sides.length - 1)];
      const inside = a.into.angleTo(b.into);
      const deep = r.style === 'round' ? r.size * Math.tan(inside / 2) * (1 / Math.sin(inside / 2) - 1) : r.size * Math.cos(inside / 2);
      return at.addScaledVector(a.into.clone().add(b.into).normalize(), deep * 0.94);
    });
    return { kind: c.kind, index: c.index, points: c.closed ? [...line, line[0]] : line };
  });
}

/** The same shape with its roundings worked into its surface, for what goes on to change that surface point by point. */
export function withRoundings(body: Body3D): Body3D {
  if (!body.mesh || !body.rounded?.length) return body;
  const s = lastOf(body);
  const positions = s.points.flatMap((p) => [p.x, -p.z, p.y].map((v) => Math.round(v * 1000) / 1000));
  const was = body.mesh;
  let colors: number[] | undefined;
  if (was.colors) {
    const near = new Nearest(was.positions, Math.max(body.extrusionHeight, 1) / 24);
    colors = s.points.flatMap((p) => { const v = Math.max(0, near.find(p.x, -p.z, p.y)); return was.colors!.slice(v * 3, v * 3 + 3); });
  }
  return { ...body, rounded: undefined, mesh: { positions, indices: Array.from(s.faces), ...(colors ? { colors } : {}), ...(was.shade ? { shade: was.shade } : {}) } };
}
