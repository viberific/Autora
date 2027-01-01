/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { CORNERS, HOLDS, JOINTS, SHARES, TRIANGLES } from './handMesh';

/**
 * A right hand that takes hold of a part: laid on it with the fingers across whatever bar or edge is there, then each finger closed,
 * one joint after the other, until it meets the part. Everything is in mm of a grown-up's hand, in the hand's own frame: the palm's
 * skin at the origin, y out of the back of the hand, the fingers along -z and the thumb towards -x.
 */
const MAX = (Math.PI / 180);
/** Each finger's bones, and how far its joints may close from the way the hand comes (radians) and how thick it is there, mm. */
const FINGERS: { bones: string[]; most: number[]; thick: number[]; open: number[] }[] = [
  // The thumb's first joint swings it round under the palm; its others bend like a finger's.
  { bones: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal'], most: [70 * MAX, 50 * MAX, 65 * MAX], thick: [12, 9.5, 8.5], open: [35 * MAX, 5 * MAX, 8 * MAX] },
  ...['index', 'middle', 'ring', 'pinky'].map((f, i) => ({
    bones: [`${f}-finger-phalanx-proximal`, `${f}-finger-phalanx-intermediate`, `${f}-finger-phalanx-distal`], most: [88 * MAX, 100 * MAX, 62 * MAX], thick: [9.5, 8.5, 7.5].map((t) => t * (i === 3 ? 0.85 : 1)), open: [14 * MAX, 4 * MAX, 2 * MAX],
  })),
];
const STEP = 4 * MAX;
export const HAND_GREY = '#a3a8b0';
/** From wrist to fingertip, mm. */
export const HAND_LONG = 185;

const read = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;

interface Bone { name: string; parent: number; /** From its parent, as it comes. */ local: THREE.Matrix4; /** In the hand's frame, as it comes. */ rest: THREE.Matrix4; back: THREE.Matrix4 }
interface Skin { at: Float32Array; facing: Float32Array; order: Uint32Array; holds: Uint8Array; shares: Uint8Array; bones: Bone[]; index: Map<string, number>; /** How low the palm's skin is, by squares of CELL across it: it is hollow. */ palm: Map<string, number> }
const CELL = 8;
const PALM = (x: number, z: number) => Math.abs(x) < 36 && z > -36 && z < 44;
let skin: Skin | null = null;

function handSkin(): Skin {
  if (skin) return skin;
  const raw = Float32Array.from(new Int16Array(read(CORNERS)), (c) => c / 200);
  const order = Uint32Array.from(new Uint16Array(read(TRIANGLES)));
  const own = JOINTS.map(([, at, turn]) => new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion(...turn), new THREE.Vector3(1, 1, 1)));
  const index = new Map(JOINTS.map(([name], i) => [name, i]));
  const spot = (name: string) => new THREE.Vector3().setFromMatrixPosition(own[index.get(name)!]);
  // The hand's frame: between the knuckles and the wrist, turned as the wrist is, and set on the skin of the palm.
  const middle = spot('index-finger-phalanx-proximal').add(spot('pinky-finger-phalanx-proximal')).multiplyScalar(0.5).lerp(spot('wrist'), 0.32);
  const frame = new THREE.Matrix4().extractRotation(own[index.get('wrist')!]).setPosition(middle);
  const into = frame.clone().invert();
  const p = new THREE.Vector3();
  let low = 0;
  for (let i = 0; i < raw.length; i += 3) {
    p.fromArray(raw, i).applyMatrix4(into);
    if (Math.abs(p.x) < 14 && Math.abs(p.z) < 14) low = Math.min(low, p.y);
  }
  into.premultiply(new THREE.Matrix4().makeTranslation(0, -low, 0));
  const at = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 3) p.fromArray(raw, i).applyMatrix4(into).toArray(at, i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setIndex(new THREE.BufferAttribute(order, 1));
  g.computeVertexNormals();
  const facing = new Float32Array(g.getAttribute('normal').array);
  const rests = own.map((m) => into.clone().multiply(m));
  const bones = JOINTS.map(([name], i): Bone => {
    // A finger's bones follow one another; each finger hangs from the wrist.
    const parent = i === 0 ? -1 : /metacarpal/.test(name) ? 0 : i - 1;
    return { name, parent, rest: rests[i], local: parent < 0 ? rests[i].clone() : rests[parent].clone().invert().multiply(rests[i]), back: rests[i].clone().invert() };
  });
  const holds = new Uint8Array(read(HOLDS));
  const shares = new Uint8Array(read(SHARES));
  // The palm's own skin, seen from below: a spot every few millimetres of each triangle that no finger moves.
  const palm = new Map<string, number>();
  const own4 = (c: number) => { let k = 0; for (let i = 1; i < 4; i++) if (shares[c * 4 + i] > shares[c * 4 + k]) k = i; return bones[holds[c * 4 + k]].name; };
  for (let t = 0; t < order.length; t += 3) {
    const three = [order[t], order[t + 1], order[t + 2]];
    if (three.some((c) => facing[c * 3 + 1] > 0 || !/wrist|metacarpal/.test(own4(c)))) continue;
    const [a, b, c] = three.map((i) => new THREE.Vector3().fromArray(at, i * 3));
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6 - i; j++) {
      p.copy(a).addScaledVector(b.clone().sub(a), i / 6).addScaledVector(c.clone().sub(a), j / 6);
      if (!PALM(p.x, p.z)) continue;
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
      palm.set(key, Math.min(palm.get(key) ?? Infinity, p.y));
    }
  }
  return (skin = { at, facing, order, holds, shares, bones, index, palm });
}

/** How far each finger's joints are closed, radians, thumb first. */
export type Curl = number[][];
export const openHand = (): Curl => FINGERS.map((f) => f.open.map((v) => -v));

/** Where every bone is with the fingers closed so far. */
function bonesAt(curl: Curl): THREE.Matrix4[] {
  const s = handSkin();
  const turned = new Map<number, number>();
  FINGERS.forEach((f, i) => f.bones.forEach((b, k) => turned.set(s.index.get(b)!, curl[i][k])));
  const out: THREE.Matrix4[] = [];
  s.bones.forEach((b, i) => {
    const m = b.parent < 0 ? b.local.clone() : out[b.parent].clone().multiply(b.local);
    const a = turned.get(i);
    if (a && b.name === 'thumb-metacarpal') {
      const at = new THREE.Vector3().setFromMatrixPosition(m);
      m.premultiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z)).premultiply(new THREE.Matrix4().makeRotationZ(a)).premultiply(new THREE.Matrix4().makeTranslation(at.x, at.y, at.z));
    } else if (a) m.multiply(new THREE.Matrix4().makeRotationX(-a));
    out.push(m);
  });
  return out;
}

/** The hand's skin with its fingers closed so far: triangles, three corners each, in the hand's frame. */
export function handShape(curl: Curl): { at: Float32Array; facing: Float32Array; order: Uint32Array } {
  const s = handSkin();
  const m = bonesAt(curl).map((b, i) => b.multiply(s.bones[i].back).elements);
  const [at, facing] = [new Float32Array(s.at.length), new Float32Array(s.at.length)];
  for (let c = 0; c < s.at.length / 3; c++) {
    const [x, y, z, a, b, d] = [s.at[c * 3], s.at[c * 3 + 1], s.at[c * 3 + 2], s.facing[c * 3], s.facing[c * 3 + 1], s.facing[c * 3 + 2]];
    let all = 0;
    for (let k = 0; k < 4; k++) all += s.shares[c * 4 + k];
    for (let k = 0; k < 4; k++) {
      const w = s.shares[c * 4 + k] / all;
      if (!w) continue;
      const e = m[s.holds[c * 4 + k]];
      for (let r = 0; r < 3; r++) {
        at[c * 3 + r] += w * (e[r] * x + e[r + 4] * y + e[r + 8] * z + e[r + 12]);
        facing[c * 3 + r] += w * (e[r] * a + e[r + 4] * b + e[r + 8] * d);
      }
    }
    const l = Math.hypot(facing[c * 3], facing[c * 3 + 1], facing[c * 3 + 2]) || 1;
    for (let r = 0; r < 3; r++) facing[c * 3 + r] /= l;
  }
  return { at, facing, order: s.order };
}

/** Spots spread over the part round where it is held, in squares to find the near ones quickly. */
class Spots {
  private cells = new Map<number, THREE.Vector3[]>();
  readonly all: THREE.Vector3[] = [];
  constructor(private side: number) {}
  private cell = (x: number, y: number, z: number) => this.cells.get(((x + 512) * 1024 + y + 512) * 1024 + z + 512);
  private of = (p: THREE.Vector3) => [p.x, p.y, p.z].map((v) => Math.floor(v / this.side));
  add(p: THREE.Vector3) {
    const [x, y, z] = this.of(p);
    const cell = this.cell(x, y, z);
    if (!cell) this.cells.set(((x + 512) * 1024 + y + 512) * 1024 + z + 512, [p]);
    // Two in the same place say nothing more.
    else if (cell.length > 60 || cell.some((q) => q.distanceToSquared(p) < 2)) return;
    else cell.push(p);
    this.all.push(p);
  }
  near(p: THREE.Vector3, r: number): boolean {
    const [i, j, k] = this.of(p);
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (this.cell(i + x, j + y, k + z)?.some((q) => q.distanceToSquared(p) < r * r)) return true;
    return false;
  }
  /** How far the nearest is, as far as `most`. Looked for outwards, a layer of cells at a time, until none further off can be nearer. */
  far(p: THREE.Vector3, most: number): number {
    const [i, j, k] = this.of(p);
    let best = most * most;
    for (let out = 0; out === 0 || ((out - 1) * this.side) ** 2 < best; out++) {
      for (let x = -out; x <= out; x++) for (let y = -out; y <= out; y++) {
        const edge = Math.abs(x) === out || Math.abs(y) === out;
        for (let z = -out; z <= out; z += edge || !out ? 1 : 2 * out) for (const q of this.cell(i + x, j + y, k + z) ?? []) best = Math.min(best, q.distanceToSquared(p));
      }
    }
    return Math.sqrt(best);
  }
}

export interface Held {
  /** From the hand's frame to where it is, its size in it. */
  place: THREE.Matrix4;
  curl: Curl;
  /** What it lies on: a bar or an edge the fingers go round, or nothing of the kind. */
  round: boolean;
}

/** The way a shape runs near a spot: along a bar or an edge every face looks square to it. Null on a wall, a ball or a corner. */
function runs(faces: { way: THREE.Vector3; area: number }[]): THREE.Vector3 | null {
  const m = [0, 0, 0, 0, 0, 0];
  let all = 0;
  for (const { way: n, area } of faces) { all += area; [n.x * n.x, n.y * n.y, n.z * n.z, n.x * n.y, n.x * n.z, n.y * n.z].forEach((v, i) => (m[i] += v * area)); }
  if (!all) return null;
  const a = [[m[0], m[3], m[4]], [m[3], m[1], m[5]], [m[4], m[5], m[2]]].map((r) => r.map((v) => v / all));
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  // Jacobi: turn away what is off the diagonal, the largest first.
  for (let pass = 0; pass < 24; pass++) {
    const [p, q] = ([[0, 1], [0, 2], [1, 2]] as const).reduce((x, y) => (Math.abs(a[y[0]][y[1]]) > Math.abs(a[x[0]][x[1]]) ? y : x));
    if (Math.abs(a[p][q]) < 1e-9) break;
    const t = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const [c, s] = [Math.cos(t), Math.sin(t)];
    for (let k = 0; k < 3; k++) { const [x, y] = [a[k][p], a[k][q]]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const [x, y] = [a[p][k], a[q][k]]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const [x, y] = [v[k][p], v[k][q]]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
  }
  const order = [0, 1, 2].sort((x, y) => a[x][x] - a[y][y]);
  const [least, next] = [a[order[0]][order[0]], a[order[1]][order[1]]];
  return next > 0.1 && least < 0.3 * next ? new THREE.Vector3(v[0][order[0]], v[1][order[0]], v[2][order[0]]).normalize() : null;
}

/**
 * Takes hold of a part at a spot on its skin. `soups`: its triangles, nine numbers each, where they are now. `out`: the way the skin
 * faces there. `up` and `right`: the viewer's, so that the arm comes from where theirs would. `size`: how big the hand is, 1 for life.
 */
export function takeHold(soups: Float32Array[], at: THREE.Vector3, out: THREE.Vector3, view: { up: THREE.Vector3; right: THREE.Vector3 }, size = 1): Held {
  const reach = 150 * size;
  const close: { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; way: THREE.Vector3; area: number }[] = [];
  const faces: { way: THREE.Vector3; area: number }[] = [];
  const box = new THREE.Box3();
  const ball = new THREE.Sphere(at, reach);
  for (const s of soups) for (let i = 0; i < s.length; i += 9) {
    // Most of a big part is nowhere near: passed over without a second look.
    if (Math.min(s[i], s[i + 3], s[i + 6]) > at.x + reach || Math.max(s[i], s[i + 3], s[i + 6]) < at.x - reach || Math.min(s[i + 1], s[i + 4], s[i + 7]) > at.y + reach || Math.max(s[i + 1], s[i + 4], s[i + 7]) < at.y - reach || Math.min(s[i + 2], s[i + 5], s[i + 8]) > at.z + reach || Math.max(s[i + 2], s[i + 5], s[i + 8]) < at.z - reach) continue;
    const [a, b, c] = [0, 3, 6].map((k) => new THREE.Vector3(s[i + k], s[i + k + 1], s[i + k + 2]));
    if (!box.setFromPoints([a, b, c]).intersectsSphere(ball)) continue;
    const way = b.clone().sub(a).cross(c.clone().sub(a));
    const area = way.length() / 2;
    if (area < 1e-9) continue;
    way.divideScalar(area * 2);
    close.push({ a, b, c, way, area });
    const far = new THREE.Triangle(a, b, c).closestPointToPoint(at, new THREE.Vector3()).distanceTo(at);
    // A long thin face counts for what of it is near, not for all its length.
    if (far < 42 * size) faces.push({ way, area: Math.min(area, (84 * size) ** 2) * (1 - far / (42 * size)) });
  }
  const along = runs(faces);
  const n = out.clone().normalize();
  const flat = (v: THREE.Vector3) => v.clone().addScaledVector(n, -v.dot(n));
  const bar = along && flat(along).length() > 0.5 ? flat(along).normalize() : null;
  let fingers: THREE.Vector3;
  if (bar) {
    fingers = new THREE.Vector3().crossVectors(bar, n).normalize();
    // The arm comes from below, or from the right.
    if (fingers.dot(view.up) - 0.5 * fingers.dot(view.right) < 0) fingers.negate();
  } else {
    fingers = flat(view.up.clone().addScaledVector(view.right, -0.35));
    if (fingers.lengthSq() < 1e-4) fingers = flat(view.right).negate();
    fingers.normalize();
  }
  const z = fingers.clone().negate();
  const place = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(n, z), n, z).scale(new THREE.Vector3(size, size, size)).setPosition(at);
  // A bar lies where the fingers begin; a wall under the whole of the palm.
  if (bar) place.multiply(new THREE.Matrix4().makeTranslation(0, 0, 16));

  // The part as the hand sees it.
  const into = place.clone().invert();
  const spots = new Spots(11);
  // Big faces are halved until they are small, and only what is in reach is looked at: every spot of it, a few mm apart.
  const look = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3) => {
    const middle = p.clone().add(q).add(r).divideScalar(3);
    const round = Math.max(middle.distanceTo(p), middle.distanceTo(q), middle.distanceTo(r));
    if (middle.length() - round > 150) return;
    const sides = [p.distanceTo(q), q.distanceTo(r), r.distanceTo(p)];
    const long = Math.max(...sides);
    if (long > 40) {
      const k = sides.indexOf(long);
      const [a, b, c] = [[p, q, r], [q, r, p], [r, p, q]][k];
      const half = a.clone().add(b).multiplyScalar(0.5);
      look(a, half, c);
      look(half, b, c);
      return;
    }
    const k = Math.max(1, Math.ceil(long / 4));
    const [u, w] = [q.clone().sub(p), r.clone().sub(p)];
    for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) {
      const spot = p.clone().addScaledVector(u, i / k).addScaledVector(w, j / k);
      if (spot.lengthSq() < 150 * 150) spots.add(spot);
    }
  };
  for (const { a, b, c } of close) look(...([a, b, c].map((v) => v.clone().applyMatrix4(into)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]));
  // Let down until the palm is on it, or lifted off whatever stands up under it.
  const { palm } = handSkin();
  let lift = -Infinity;
  for (const p of spots.all) {
    const low = PALM(p.x, p.z) && p.y < 32 ? palm.get(`${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`) : undefined;
    if (low !== undefined) lift = Math.max(lift, p.y - low);
  }
  if (lift < -32 || lift === 0) lift = 0;
  place.multiply(new THREE.Matrix4().makeTranslation(0, lift, 0));
  const settled = new Spots(11);
  for (const p of spots.all) settled.add(p.setY(p.y - lift));
  return { place, curl: closed(settled, !!bar), round: !!bar };
}

/**
 * The thumb can come from either side, so its ways are tried: the one that lies on the part without going into it, and round a bar
 * the one that gets furthest under it.
 */
function thumb(spots: Spots, round: boolean): number[] {
  const s = handSkin();
  const [f, base] = [FINGERS[0], s.index.get('thumb-metacarpal')!];
  const at = new THREE.Vector3().setFromMatrixPosition(s.bones[base].rest);
  const [there, back] = [new THREE.Matrix4().makeTranslation(at.x, at.y, at.z), new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z)];
  const spot = (m: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(m);
  let best = { cost: Infinity, curl: f.open.map((v) => -v) };
  for (let a = -45; a <= 95; a += 7) {
    const first = there.clone().multiply(new THREE.Matrix4().makeRotationZ(a * MAX)).multiply(back).multiply(s.bones[base].rest);
    const knuckle = first.clone().multiply(s.bones[base + 1].local);
    for (let b = -8; b <= 50; b += 9) {
      const second = knuckle.clone().multiply(new THREE.Matrix4().makeRotationX(-b * MAX)).multiply(s.bones[base + 2].local);
      for (let c = -8; c <= 64; c += 12) {
        const tip = spot(second.clone().multiply(new THREE.Matrix4().makeRotationX(-c * MAX)).multiply(s.bones[base + 3].local));
        const [p, q, r] = [spot(first), spot(knuckle), spot(second)];
        let cost = Math.abs(a - 15) * 0.02 + b * 0.02 + c * 0.02 + (round ? Math.max(0, tip.y + 34) * 0.5 : 0);
        for (const [on, thick, pull] of [[p.clone().lerp(q, 0.7), 11, 0], [q, 10, 0], [q.clone().lerp(r, 0.5), 9.5, 0.3], [r, 9, 0.6], [r.clone().lerp(tip, 0.6), 8.5, 1], [tip, 8, 1]] as [THREE.Vector3, number, number][]) {
          const gap = spots.far(on, 26);
          cost += gap < thick ? (thick - gap) * 5 : (gap - thick) * pull;
          // Not through the palm either.
          if (on !== q && on.y > -6 && on.x > -18) cost += 30;
          if (cost > best.cost) break;
        }
        if (cost < best.cost) best = { cost, curl: [a, b, c].map((v) => v * MAX) };
      }
    }
  }
  return best.curl;
}

/** Every finger closed until it meets what is there. */
function closed(spots: Spots, round: boolean): Curl {
  const s = handSkin();
  const curl = openHand();
  FINGERS.forEach((f, i) => {
    const ids = f.bones.map((b) => s.index.get(b)!);
    const ends = [...ids.slice(1), ids[ids.length - 1] + 1];
    /** Whether the finger, from one of its bones on, touches the part or the hand's own palm. */
    const meets = (from: number): boolean => {
      const m = bonesAt(curl);
      for (let k = from; k < ids.length; k++) {
        const [a, b] = [ids[k], ends[k]].map((id) => new THREE.Vector3().setFromMatrixPosition(m[id]));
        for (const t of k === ids.length - 1 ? [0.3, 0.65, 1] : [0.35, 0.7]) {
          const p = a.clone().lerp(b, t);
          if (spots.near(p, f.thick[k])) return true;
          if (k > 0 && curl[i][0] + curl[i][1] > 100 * MAX && p.y > -f.thick[k] * 0.9 && p.z > -42) return true;
        }
      }
      return false;
    };
    if (i === 0) { curl[0] = thumb(spots, round); return; }
    for (let k = 0; k < ids.length; k++) {
      while (curl[i][k] < f.most[k]) {
        const was = curl[i][k];
        curl[i][k] = Math.min(f.most[k], was + STEP);
        if (meets(k)) { curl[i][k] = was; break; }
      }
    }
    // Nothing there to close on: it does not make a fist of itself.
    if (curl[i].every((v, k) => v > f.most[k] - 1e-6)) curl[i] = f.most.map((v) => v * 0.55);
  });
  return curl;
}
