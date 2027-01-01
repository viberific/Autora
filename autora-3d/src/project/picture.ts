/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Doc } from '../core/doc';
import { aboutOf } from '../physics/about';
import { GREY, bent, bodySkin } from '../physics/body';
import { handShape, takeHold } from '../physics/hand';
import { fitText, personFor, poseOf, type PersonSize } from '../physics/person';
import { planOf } from '../physics/plan';
import { solidOf } from '../physics/solid';
import { buildBodyGeometry } from '../utils/bodyGeometry';
import { frameMatrix } from '../utils/frame';
import { BOARDS, LAMP, ROOM, STUDIO_EXPOSURE } from '../utils/studio';
import { readField, type Warm, type WarmField } from '../physics/warm';
import { rampAt, scaleOf } from '../utils/ramp';
import { xrayPixels } from './xrayPicture';
import { patternPixels, resolveSurface, textureRepeat, type ResolvedSurface } from '../utils/surface';

/**
 * A picture of the model with no browser and no graphics chip: the real shapes with their own finishes, standing in the same
 * studio as in the window (utils/studio.ts). What the agent judges its work by, and what the person sees in the thread, so
 * it is lit properly: smooth curves, reflections, soft shadows, shade where parts meet, on a plain pale floor.
 *
 * How it stays quick on a small computer: each dot is looked at in four spots, but where all four see the same triangle it is
 * lit once; what a rough or a smooth surface sees of the studio is worked out once, into small tables, for every picture after;
 * and shade is looked up in small shadow pictures, 24 from all round and 8 from the lamp.
 */
export interface PictureOptions {
  width?: number;
  height?: number;
  /** Where the camera looks from: a direction from the model to the eye (x right, y away, z up). */
  from?: [number, number, number];
  /** One plain colour behind it, as 0xRRGGBB, in place of the studio's floor. */
  background?: number;
  /** For a picture to keep: edges smoothed from nine spots and not four, and four times the directions of light and shade. */
  fine?: boolean;
  /** Not how it looks: an X-ray (as film, or by kind of material), or the colours of its temperatures. */
  as?: { kind: 'xray'; inks?: 'film' | 'kinds'; exposure?: number } | { kind: 'heat'; warm: Warm };
  /** Somebody using it: in its seat, or beside it when it has none. */
  person?: PersonSize;
  /** A hand that holds this shape or part. */
  hand?: string;
}

/** The named camera angles, as a direction from the model to the eye (x right, y away from the front, z up). */
export const PICTURE_VIEWS: Record<string, [number, number, number]> = {
  front: [0, -1, 0],
  back: [0, 1, 0],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 0, 1],
  corner: [1, -1.4, 0.9],
};

type V3 = [number, number, number];
const norm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const linear = (hex: string): V3 => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
/** Two directions square to one. */
const beside = (d: V3): [V3, V3] => { const s = norm(cross(Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0], d)); return [s, cross(d, s)]; };

// ---- What the studio looks like from the model -------------------------------------------------------------------

const [ACROSS, DOWN] = [64, 32];
/** Tables of it blurred for each of these roughnesses, and last of all for what is quite dull. */
const BLURS = [0.04, 0.14, 0.26, 0.4, 0.58, 0.8, 1];

/** The light that comes from a direction (y up). */
function studioLight(d: V3): V3 {
  let [near, light]: [number, V3 | null] = [Infinity, null];
  for (const b of BOARDS) {
    const n = norm([-b.at[0], -b.at[1], -b.at[2]]);
    const down = dot(d, n);
    const far = Math.abs(down) < 1e-6 ? -1 : dot(b.at, n) / down;
    if (far <= 0 || far >= near) continue;
    const [x, y] = beside(n);
    const at: V3 = [d[0] * far - b.at[0], d[1] * far - b.at[1], d[2] * far - b.at[2]];
    if (Math.abs(dot(at, x)) > b.w / 2 || Math.abs(dot(at, y)) > b.h / 2) continue;
    near = far;
    light = linear(b.color).map((v) => v * b.power) as V3;
  }
  if (light) return light;
  const [mid, end] = [linear(ROOM.middle), linear(d[1] > 0 ? ROOM.top : ROOM.low)];
  const t = Math.min(1, Math.abs(d[1]) * (d[1] > 0 ? ROOM.up : ROOM.down));
  return mid.map((v, i) => v + (end[i] - v) * t) as V3;
}

let tables: Float32Array[] | null = null;
function studioTables(): Float32Array[] {
  if (tables) return tables;
  // The studio in 2,048 spots, each the average of nine looks: x, y, z, how big it is, red, green, blue.
  const count = ACROSS * DOWN;
  const spots = new Float32Array(count * 7);
  const way = (x: number, y: number): V3 => { const [polar, round] = [(y / DOWN) * Math.PI, (x / ACROSS) * 2 * Math.PI]; return [Math.sin(polar) * Math.cos(round), Math.cos(polar), Math.sin(polar) * Math.sin(round)]; };
  for (let y = 0; y < DOWN; y++) for (let x = 0; x < ACROSS; x++) {
    const light: V3 = [0, 0, 0];
    for (let k = 0; k < 9; k++) studioLight(way(x + ((k % 3) + 0.5) / 3, y + (Math.floor(k / 3) + 0.5) / 3)).forEach((v, c) => { light[c] += v / 9; });
    const d = way(x + 0.5, y + 0.5);
    spots.set([...d, Math.hypot(d[0], d[2]), ...light], (y * ACROSS + x) * 7);
  }
  tables = BLURS.map((rough, level) => {
    const out = new Float32Array(ACROSS * DOWN * 3);
    const dull = level === BLURS.length - 1;
    const power = Math.min(1500, 2 / rough ** 4 - 2);
    // How much a spot counts, by how far it is from the middle of what is seen (-1 to 1), looked up: a power is slow.
    const counts = Float32Array.from({ length: 2049 }, (_, i) => { const c = i / 1024 - 1; return c <= 0 ? 0 : dull ? c : c * Math.pow((1 + c) / 2, power / 2); });
    for (let y = 0; y < DOWN; y++) for (let x = 0; x < ACROSS; x++) {
      const [dx, dy, dz] = way(x + 0.5, y + 0.5);
      let r = 0, g = 0, b = 0, all = 0;
      for (let s = 0; s < spots.length; s += 7) {
        const w = spots[s + 3] * counts[((dx * spots[s] + dy * spots[s + 1] + dz * spots[s + 2]) * 1024 + 1024.5) | 0];
        if (w < 1e-7) continue;
        r += spots[s + 4] * w; g += spots[s + 5] * w; b += spots[s + 6] * w; all += w;
      }
      out.set([r / all, g / all, b / all], (y * ACROSS + x) * 3);
    }
    return out;
  });
  return tables;
}

const seen: V3 = [0, 0, 0];
/** A table's light from a direction, smoothly between its spots. Answers in `seen`. */
function see(table: Float32Array, x: number, y: number, z: number, much: number, add: boolean) {
  const u = (Math.atan2(z, x) / (2 * Math.PI) + 1) * ACROSS - 0.5;
  const v = Math.max(0, Math.min(DOWN - 1.001, (Math.acos(Math.max(-1, Math.min(1, y))) / Math.PI) * DOWN - 0.5));
  const [u0, v0] = [Math.floor(u), Math.floor(v)];
  const [fu, fv] = [u - u0, v - v0];
  const [a, b] = [((u0 + ACROSS) % ACROSS) * 3, ((u0 + 1 + ACROSS) % ACROSS) * 3];
  const [p, q] = [v0 * ACROSS * 3, (v0 + 1) * ACROSS * 3];
  for (let k = 0; k < 3; k++) {
    const l = (table[p + a + k] * (1 - fu) + table[p + b + k] * fu) * (1 - fv) + (table[q + a + k] * (1 - fu) + table[q + b + k] * fu) * fv;
    seen[k] = (add ? seen[k] : 0) + l * much;
  }
}

// ---- The model as triangles ----------------------------------------------------------------------------------------

interface Skin {
  s: ResolvedSurface;
  colour: V3;
  /** Whose it is. */
  of?: Doc['bodies'][number];
  /** Its temperatures, when those are drawn. */
  field?: WarmField;
  /** Somebody using the model, or a hand on it: clear, whatever it is made of (GREY). */
  person?: true;
  pattern?: { size: number; colour: Float32Array; repeat: number };
}
interface Mesh {
  /** Corner by corner, three to a triangle; y up. */
  at: Float32Array;
  facing: Float32Array;
  uv?: Float32Array;
  paint?: Float32Array;
  skin: number;
}

function* meshesOf(doc: Doc): Generator<number, { meshes: Mesh[]; skins: Skin[] }> {
  const meshes: Mesh[] = [];
  const skins: Skin[] = [];
  for (const body of doc.bodies) {
    if (!body.visible) continue;
    const g = buildBodyGeometry(body, { soft: true });
    if (!g) continue;
    if (skins.length % 24 === 23) yield 0.02;
    if (body.frame) g.applyMatrix4(frameMatrix(body.frame));
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const flat = g.getIndex() ? g.toNonIndexed() : g;
    const floats = (name: string) => { const a = flat.getAttribute(name); return a ? (a.array as Float32Array) : undefined; };
    const s = resolveSurface(body);
    const skin: Skin = { s, colour: linear(s.color), of: body };
    const uv = floats('uv');
    if (s.pattern && uv) {
      const px = patternPixels(s.pattern.kind, s.color, s.pattern.color2);
      const colour = new Float32Array(px.size * px.size * 3);
      for (let i = 0; i < px.size * px.size; i++) for (let k = 0; k < 3; k++) colour[i * 3 + k] = LINEAR[px.rgba[i * 4 + k]];
      skin.pattern = { size: px.size, colour, repeat: textureRepeat(body, 'pattern') };
    }
    skins.push(skin);
    meshes.push({ at: floats('position')!, facing: floats('normal')!, uv: skin.pattern ? uv : undefined, paint: body.mesh?.colors ? floats('color') : undefined, skin: skins.length - 1 });
  }
  return { meshes, skins };
}

/** Somebody using the model as it is drawn, and how it fits them. */
export function personIn(doc: Doc, size: PersonSize): { at: Float32Array; facing: Float32Array; says: string } | null {
  if (!doc.bodies.some((b) => b.visible)) return null;
  const plan = planOf(doc);
  /** How high the first thing under a spot is. */
  const under = (from: THREE.Vector3, only?: string) => {
    let top: number | null = null;
    for (const b of doc.bodies) {
      const s = b.visible && (!only || b.id === only) ? solidOf(b) : null;
      if (!s || from.x < s.box.min[0] || from.x > s.box.max[0] || -from.z < s.box.min[1] || -from.z > s.box.max[1]) continue;
      const [t, x, y] = [s.soup, from.x, -from.z];
      for (let i = 0; i < t.length; i += 9) {
        const d = (t[i + 4] - t[i + 7]) * (t[i] - t[i + 6]) + (t[i + 6] - t[i + 3]) * (t[i + 1] - t[i + 7]);
        if (Math.abs(d) < 1e-9) continue;
        const u = ((t[i + 4] - t[i + 7]) * (x - t[i + 6]) + (t[i + 6] - t[i + 3]) * (y - t[i + 7])) / d;
        const v = ((t[i + 7] - t[i + 1]) * (x - t[i + 6]) + (t[i] - t[i + 6]) * (y - t[i + 7])) / d;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = u * t[i + 2] + v * t[i + 5] + (1 - u - v) * t[i + 8];
        if (z <= from.y && (top === null || z > top)) top = z;
      }
    }
    return top;
  };
  const about = aboutOf(plan, doc.groups);
  const who = personFor(plan, null, size, under, about);
  const pose = poseOf(who, () => new THREE.Matrix4());
  const skin = bodySkin();
  const [spots, ways] = [new Float32Array(skin.at.length), new Float32Array(skin.at.length)];
  bent(pose.frames, spots, ways, pose.held);
  const corners = (at: (v: number, k: number) => number) => Float32Array.from({ length: skin.order.length * 3 }, (_, i) => at(skin.order[Math.floor(i / 3)], i % 3));
  return { at: corners((c, k) => spots[c * 3 + k]), facing: corners((c, k) => ways[c * 3 + k]), says: fitText(who, pose.short) };
}

/** A grown-up's hand on a part, where it is easiest to take hold of from this side: its name, or a shape's. */
export function handOn(doc: Doc, name: string, from: V3): { at: Float32Array; facing: Float32Array } | null {
  const ids = new Set(doc.design?.parts.find((p) => p.name === name)?.shapes ?? doc.groups.find((g) => g.name === name)?.bodyIds ?? doc.bodies.filter((b) => b.name === name || b.id === name).map((b) => b.id));
  const soups = doc.bodies.filter((b) => b.visible && ids.has(b.id)).flatMap((b) => { const s = solidOf(b); return s ? [Float32Array.from(s.soup, (v, i) => (i % 3 === 0 ? v : i % 3 === 1 ? s.soup[i + 1] : -s.soup[i - 1]))] : []; });
  if (!soups.length) return null;
  const eye = new THREE.Vector3(...norm([from[0], from[2], -from[1]]));
  const right = Math.abs(eye.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(eye).normalize();
  const up = eye.clone().cross(right);
  // The skin nearest the eye, over the middle of it.
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (const s of soups) for (let i = 0; i < s.length; i += 3) box.expandByPoint(p.fromArray(s, i));
  const middle = box.getCenter(new THREE.Vector3());
  const spot = (at: THREE.Vector3) => {
    const ray = new THREE.Ray(at.clone().addScaledVector(eye, 1e5), eye.clone().negate());
    let best: { far: number; at: THREE.Vector3; out: THREE.Vector3 } | null = null;
    const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
    for (const s of soups) for (let i = 0; i < s.length; i += 9) {
      a.fromArray(s, i); b.fromArray(s, i + 3); c.fromArray(s, i + 6);
      const hit = ray.intersectTriangle(a, b, c, false, new THREE.Vector3());
      const far = hit?.distanceTo(ray.origin) ?? Infinity;
      if (hit && far < (best?.far ?? Infinity)) best = { far, at: hit, out: b.clone().sub(a).cross(c.clone().sub(a)).normalize() };
    }
    return best;
  };
  // Its middle may be a hole: then where its outline is, a step from the middle each way.
  const size = box.getSize(new THREE.Vector3());
  const found = spot(middle) ?? [right, up, right.clone().negate(), up.clone().negate()].flatMap((way) => [0.25, 0.4, 0.48].map((k) => spot(middle.clone().addScaledVector(way, k * (Math.abs(size.x * way.x) + Math.abs(size.y * way.y) + Math.abs(size.z * way.z)))))).find(Boolean);
  if (!found) return null;
  if (found.out.dot(eye) < 0) found.out.negate();
  const held = takeHold(soups, found.at, found.out, { up, right }, 1);
  const shape = handShape(held.curl);
  const turn = new THREE.Matrix3().setFromMatrix4(held.place);
  const corners = (of: Float32Array, way: boolean) => { const out = new Float32Array(shape.order.length * 3); shape.order.forEach((c, i) => { p.fromArray(of, c * 3); if (way) p.applyMatrix3(turn).normalize(); else p.applyMatrix4(held.place); p.toArray(out, i * 3); }); return out; };
  return { at: corners(shape.at, false), facing: corners(shape.facing, true) };
}

/** A little under the window's, which has no pale floor to light it from below. */
const EXPOSURE = STUDIO_EXPOSURE * 0.88;
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

// ---- Shade ------------------------------------------------------------------------------------------------------------

/** How far off the nearest thing is, looked at from a light: a shadow picture. */
interface Shade { x: V3; y: V3; d: V3; size: number; near: Float32Array; per: number }

/** Every solid shape's triangles, corners once each however many triangles share them. */
interface Soup { corners: Float32Array; order: Uint32Array }
function soupOf(meshes: Mesh[]): Soup {
  const total = meshes.reduce((n, m) => n + m.at.length / 3, 0);
  const corners = new Float32Array(total * 3);
  const order = new Uint32Array(total);
  let [count, at] = [0, 0];
  for (const m of meshes) {
    const known = new Map<string, number>();
    for (let i = 0; i < m.at.length; i += 3) {
      const key = `${m.at[i]},${m.at[i + 1]},${m.at[i + 2]}`;
      let n = known.get(key);
      if (n === undefined) { n = count++; known.set(key, n); corners.set([m.at[i], m.at[i + 1], m.at[i + 2]], n * 3); }
      order[at++] = n;
    }
  }
  return { corners: corners.slice(0, count * 3), order };
}

function shadeFrom({ corners, order }: Soup, d: V3, middle: V3, reach: number, size: number): Shade {
  const [x, y] = beside(d);
  const near = new Float32Array(size * size).fill(-Infinity);
  const per = size / (2 * reach);
  const [ox, oy] = [dot(middle, x), dot(middle, y)];
  // Each corner once, as the light sees it: across, up, and how near.
  const seenAt = new Float32Array(corners.length);
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = [corners[i], corners[i + 1], corners[i + 2]];
    seenAt[i] = (a * x[0] + b * x[1] + c * x[2] - ox + reach) * per;
    seenAt[i + 1] = (a * y[0] + b * y[1] + c * y[2] - oy + reach) * per;
    seenAt[i + 2] = a * d[0] + b * d[1] + c * d[2];
  }
  for (let t = 0; t < order.length; t += 3) {
    const a = order[t] * 3, b = order[t + 1] * 3, c = order[t + 2] * 3;
    const ax = seenAt[a], ay = seenAt[a + 1], bx = seenAt[b], by = seenAt[b + 1], cx = seenAt[c], cy = seenAt[c + 1];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    // What faces the light is enough: a solid's far side is behind it.
    if (area < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(size - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
    if (x0 > x1) continue;
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(size - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    if (y0 > y1) continue;
    // Straight across the triangle, so each step along a row adds the same.
    const ux = (by - cy) / area, uy = (cx - bx) / area, vx = (cy - ay) / area, vy = (ax - cx) / area;
    const az = seenAt[a + 2], bz = seenAt[b + 2], cz = seenAt[c + 2];
    const dz = ux * (az - cz) + vx * (bz - cz);
    for (let j = y0; j <= y1; j++) {
      let u = (x0 + 0.5 - cx) * ux + (j + 0.5 - cy) * uy;
      let v = (x0 + 0.5 - cx) * vx + (j + 0.5 - cy) * vy;
      let z = u * az + v * bz + (1 - u - v) * cz;
      let at = j * size + x0;
      for (let i = x0; i <= x1; i++, at++, u += ux, v += vx, z += dz) if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001 && z > near[at]) near[at] = z;
    }
  }
  return { x, y, d, size, near, per };
}
/** Whether a spot is in the light of one. `slack`: how much nearer something must be to stand in the way, mm. */
const litBy = (s: Shade, x: number, y: number, z: number, middle: V3, slack: number) => {
  const i = Math.floor(((x - middle[0]) * s.x[0] + (y - middle[1]) * s.x[1] + (z - middle[2]) * s.x[2]) * s.per + s.size / 2);
  const j = Math.floor(((x - middle[0]) * s.y[0] + (y - middle[1]) * s.y[1] + (z - middle[2]) * s.y[2]) * s.per + s.size / 2);
  if (i < 0 || j < 0 || i >= s.size || j >= s.size) return 1;
  return s.near[j * s.size + i] > x * s.d[0] + y * s.d[1] + z * s.d[2] + slack ? 0 : 1;
};

/** How light the floor is round the model, 0 to 1, on a sheet `across` mm wide. */
function floorShade(lamps: Shade[], domes: Shade[], middle: V3, floor: number, across: number, size: number, slack: number): Float32Array {
  let sheet = new Float32Array(size * size);
  const all = domes.reduce((n, d) => n + d.d[1], 0);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const [x, z] = [middle[0] + ((i + 0.5) / size - 0.5) * across, middle[2] + ((j + 0.5) / size - 0.5) * across];
    let [open, lit] = [0, 0];
    for (const d of domes) open += d.d[1] * litBy(d, x, floor, z, middle, slack);
    for (const l of lamps) lit += litBy(l, x, floor, z, middle, slack);
    sheet[j * size + i] = 0.2 + 0.46 * (open / all) + 0.34 * (lit / lamps.length);
  }
  // Smoothed twice each way: the few directions it was asked from no longer show.
  for (let pass = 0; pass < 4; pass++) {
    const [next, step] = [new Float32Array(size * size), pass % 2 ? size : 1];
    for (let at = 0; at < sheet.length; at++) {
      const edge = pass % 2 ? Math.floor(at / size) : at % size;
      let [sum, n] = [0, 0];
      for (let k = -2; k <= 2; k++) if (edge + k >= 0 && edge + k < size) { sum += sheet[at + k * step]; n++; }
      next[at] = sum / n;
    }
    sheet = next;
  }
  return sheet;
}

/** Evenly spread numbers that never clump (Halton). */
const spread = (i: number, base: number) => { let [f, r] = [1, 0]; for (let n = i; n > 0; n = Math.floor(n / base)) { f /= base; r += f * (n % base); } return r; };

// ---- The picture --------------------------------------------------------------------------------------------------------

/** The window's own way of bringing bright light into a picture (three's NeutralToneMapping), then the screen's curve. */
function tone(c: V3, out: Uint8Array, at: number) {
  let [r, g, b] = c;
  const low = Math.min(r, g, b);
  const off = low < 0.08 ? low - 6.25 * low * low : 0.04;
  r -= off; g -= off; b -= off;
  const peak = Math.max(r, g, b);
  if (peak > 0.76) {
    const now = 1 - 0.0576 / (peak + 0.24 - 0.76);
    const k = now / peak;
    const pale = 1 - 1 / (0.15 * (peak - now) + 1);
    r = r * k + (now - r * k) * pale; g = g * k + (now - g * k) * pale; b = b * k + (now - b * k) * pale;
  }
  out[at] = curve(r); out[at + 1] = curve(g); out[at + 2] = curve(b); out[at + 3] = 255;
}
const CURVE = Uint8Array.from({ length: 8193 }, (_, i) => { const v = i / 8192; return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); });
const curve = (v: number) => CURVE[v <= 0 ? 0 : v >= 1 ? 8192 : (v * 8192) | 0];

export interface Picture { width: number; height: number; pixels: Uint8Array }

/** Renders the model to RGBA pixels (width × height × 4). */
export function renderPixels(doc: Doc, opts: PictureOptions = {}): Picture {
  const steps = renderSteps(doc, opts);
  for (;;) { const s = steps.next(); if (s.done) return s.value; }
}

/** The same, a little at a time, for a window that must go on answering: each step gives how much is done, 0 to 1. */
export function* renderSteps(doc: Doc, opts: PictureOptions = {}): Generator<number, Picture> {
  const width = Math.max(16, Math.min(opts.fine ? 4096 : 2048, Math.round(opts.width ?? 720)));
  const height = Math.max(16, Math.min(opts.fine ? 4096 : 2048, Math.round(opts.height ?? 540)));
  const pixels = new Uint8Array(width * height * 4);
  const { meshes, skins } = yield* meshesOf(doc);
  // Somebody who uses it, and a hand on it, as the window shows them: both the same grey, and as clear.
  const sitting = opts.person && personIn(doc, opts.person);
  const holding = opts.hand && handOn(doc, opts.hand, opts.from ?? PICTURE_VIEWS.corner);
  if (sitting || holding) {
    const s: ResolvedSurface = resolveSurface({ color: GREY.color, materialType: 'matte' } as Doc['bodies'][number]);
    skins.push({ s, colour: linear(s.color), person: true });
    for (const body of [sitting, holding]) if (body) meshes.push({ at: body.at, facing: body.facing, skin: skins.length - 1 });
  }
  const side = opts.fine ? 3 : 2;
  const [W, H] = [width * side, height * side];
  yield 0.05;

  // The eye: square on for the named sides, so that they can be measured by; a little way off otherwise, as an eye is.
  const f = opts.from ?? PICTURE_VIEWS.corner;
  const eye = norm([f[0], f[2], -f[1]]);
  const up: V3 = Math.abs(eye[1]) > 0.98 ? [0, 0, -1] : [0, 1, 0];
  const right = norm(cross(up, eye));
  const above = cross(eye, right);
  const square = eye.filter((v) => Math.abs(v) < 1e-6).length === 2;

  const [lo, hi]: [V3, V3] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (const m of meshes) for (let i = 0; i < m.at.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.at[i + k]); hi[k] = Math.max(hi[k], m.at[i + k]); }
  const empty = !meshes.length || lo[0] > hi[0];
  if (empty) { lo.fill(0); hi.fill(1); }
  const middle: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const reach = Math.max(1e-3, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2);
  const away = square ? 0 : 1 / (reach * 5);
  // Seen at x, y with this much nearer or farther making it bigger or smaller.
  const project = (x: number, y: number, z: number): V3 => {
    const [a, b, c] = [x - middle[0], y - middle[1], z - middle[2]];
    const w = 1 / (1 - (a * eye[0] + b * eye[1] + c * eye[2]) * away);
    return [(a * right[0] + b * right[1] + c * right[2]) * w, (a * above[0] + b * above[1] + c * above[2]) * w, w];
  };
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  const placed = meshes.map((m) => {
    const out = new Float32Array(m.at.length);
    for (let i = 0; i < m.at.length; i += 3) {
      const p = project(m.at[i], m.at[i + 1], m.at[i + 2]);
      out[i] = p[0]; out[i + 1] = p[1];
      // Without a vanishing point nearness is how far along the line of sight; with one, w is (and is straight across a triangle).
      out[i + 2] = away ? p[2] : (m.at[i] * eye[0] + m.at[i + 1] * eye[1] + m.at[i + 2] * eye[2]);
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
    }
    return out;
  });
  if (empty) [x0, x1, y0, y1] = [-1, 1, -1, 1];
  const scale = Math.min((W * 0.88) / Math.max(1e-6, x1 - x0), (H * 0.88) / Math.max(1e-6, y1 - y0));
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];

  if (opts.as?.kind === 'xray') {
    yield* xrayPixels({ W, H, side, pixels, away, scale, cx, cy, reach, sheets: placed.map((at, n) => ({ at, body: skins[meshes[n].skin].of })) }, opts.as);
    return { width, height, pixels };
  }
  const heat = opts.as?.kind === 'heat' ? opts.as.warm : null;
  const [cold, hot] = heat ? scaleOf(heat.coolest, heat.hottest, heat.ambientC) : [0, 1];
  if (heat) for (const s of skins) if (s.of) { s.field = heat.fields.get(s.of.id); s.pattern = undefined; s.s = { ...s.s, opacity: 1, transmission: 0, metalness: 0, roughness: 0.7, clearcoat: 0, sheen: 0, glow: 0, scatter: 0 }; }
  // First who is seen at each spot: the triangle, and how near. Glass is kept apart, its nearest face alone.
  const near = new Float32Array(W * H).fill(-Infinity);
  const who = new Int32Array(W * H).fill(-1);
  const clear = skins.map((s) => s.person ? GREY.hides : s.s.opacity * (1 - s.s.transmission * 0.75));
  const glass = clear.some((c) => c < 1) ? { near: new Float32Array(W * H).fill(-Infinity), who: new Int32Array(W * H).fill(-1) } : null;
  const starts: number[] = [];
  let count = 0;
  placed.forEach((p, n) => {
    starts.push(count);
    const into = clear[meshes[n].skin] < 1 ? glass! : { near, who };
    for (let t = 0; t < p.length; t += 9) {
      const ax = (p[t] - cx) * scale + W / 2, ay = H / 2 - (p[t + 1] - cy) * scale;
      const bx = (p[t + 3] - cx) * scale + W / 2, by = H / 2 - (p[t + 4] - cy) * scale;
      const gx = (p[t + 6] - cx) * scale + W / 2, gy = H / 2 - (p[t + 7] - cy) * scale;
      const area = (bx - ax) * (gy - ay) - (gx - ax) * (by - ay);
      if (Math.abs(area) < 1e-9) continue;
      const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, gx) - 0.5)), i1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, gx) - 0.5));
      const j0 = Math.max(0, Math.ceil(Math.min(ay, by, gy) - 0.5)), j1 = Math.min(H - 1, Math.floor(Math.max(ay, by, gy) - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const fx = i + 0.5, fy = j + 0.5;
        const u = ((bx - fx) * (gy - fy) - (gx - fx) * (by - fy)) / area;
        const v = ((gx - fx) * (ay - fy) - (ax - fx) * (gy - fy)) / area;
        const w = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
        const z = u * p[t + 2] + v * p[t + 5] + w * p[t + 8];
        const at = j * W + i;
        if (z > into.near[at]) { into.near[at] = z; into.who[at] = count + t / 9; }
      }
    }
    count += p.length / 9;
  });

  // The lamp, spread over a disc, and light from all round: 8 and 24 shadow pictures.
  const lamp = norm(LAMP.position);
  const [lx, ly] = beside(lamp);
  const span = reach * 1.05;
  const solid = soupOf(meshes.filter((m) => clear[m.skin] >= 1));
  const [LAMPS, DOMES] = opts.fine ? [32, 96] : [8, 24];
  yield 0.1;
  const lamps: Shade[] = [];
  for (let i = 1; i <= LAMPS; i++) {
    const [r, a] = [Math.sqrt(spread(i, 2)) * 0.14, spread(i, 3) * 2 * Math.PI];
    lamps.push(shadeFrom(solid, norm([0, 1, 2].map((k) => lamp[k] + lx[k] * Math.cos(a) * r + ly[k] * Math.sin(a) * r) as V3), middle, span, 640));
    if (i % 4 === 0) yield 0.1 + (0.05 * i) / LAMPS;
  }
  const domes: Shade[] = [];
  for (let i = 1; i <= DOMES; i++) {
    const [h, a] = [Math.sqrt(1 - spread(i, 2) * 0.93), spread(i, 3) * 2 * Math.PI];
    const o = Math.sqrt(1 - h * h);
    domes.push(shadeFrom(solid, [Math.cos(a) * o, h, Math.sin(a) * o], middle, span, 320));
    if (i % 4 === 0) yield 0.15 + (0.05 * i) / DOMES;
  }
  const [slackL, slackD] = [(span / 640) * 5, (span / 320) * 4];

  yield 0.2;
  const T = studioTables();
  const dull = T[T.length - 1];
  const lampLight = linear(LAMP.color).map((v) => v * LAMP.intensity) as V3;
  // What glows shines on the rest: the strongest few, each as if from its middle, and nothing stands in its way.
  const lamps2 = meshes.flatMap((m) => {
    const { s } = skins[m.skin];
    if (s.glow < 0.05) return [];
    const [at, all]: [V3, V3] = [[0, 0, 0], [Infinity, Infinity, Infinity]];
    const most: V3 = [-Infinity, -Infinity, -Infinity];
    let area = 0;
    for (let i = 0; i < m.at.length; i += 9) {
      const c = cross([m.at[i + 3] - m.at[i], m.at[i + 4] - m.at[i + 1], m.at[i + 5] - m.at[i + 2]], [m.at[i + 6] - m.at[i], m.at[i + 7] - m.at[i + 1], m.at[i + 8] - m.at[i + 2]]);
      area += Math.hypot(...c) / 2;
      for (let k = 0; k < 3; k++) { all[k] = Math.min(all[k], m.at[i + k]); most[k] = Math.max(most[k], m.at[i + k]); }
    }
    for (let k = 0; k < 3; k++) at[k] = (all[k] + most[k]) / 2;
    const power = (s.glow * area) / 4;
    return [{ skin: m.skin, at, power, color: s.glowColor ? linear(s.glowColor) : skins[m.skin].colour }];
  }).sort((p, q) => q.power - p.power).slice(0, 4);
  const plain = opts.background === undefined ? null : ([16, 8, 0].map((k) => LINEAR[(opts.background! >> k) & 255]) as V3);
  const floor = lo[1];
  const out: V3 = [0, 0, 0];

  /** How much the last spot hides what is behind it, when it is glass. */
  let dense = 1;
  /** The colour of a spot on the model, into `out`. */
  const shine = (tri: number, sx: number, sy: number, turn: number, every: number) => {
    let n = starts.length - 1;
    // Which shape the triangle is of.
    let [a, b] = [0, n];
    while (a < b) { n = (a + b + 1) >> 1; if (starts[n] <= tri) a = n; else b = n - 1; }
    n = a;
    const [m, p] = [meshes[n], placed[n]];
    const t = (tri - starts[n]) * 9;
    const px = (sx - W / 2) / scale + cx, py = (H / 2 - sy) / scale + cy;
    const area = (p[t + 3] - p[t]) * (p[t + 7] - p[t + 1]) - (p[t + 6] - p[t]) * (p[t + 4] - p[t + 1]);
    let u = ((p[t + 3] - px) * (p[t + 7] - py) - (p[t + 6] - px) * (p[t + 4] - py)) / area;
    let v = ((p[t + 6] - px) * (p[t + 1] - py) - (p[t] - px) * (p[t + 7] - py)) / area;
    let w = 1 - u - v;
    if (away) { u *= p[t + 2]; v *= p[t + 5]; w *= p[t + 8]; const all = u + v + w; u /= all; v /= all; w /= all; }
    const mix = (q: Float32Array, k: number) => q[t + k] * u + q[t + 3 + k] * v + q[t + 6 + k] * w;
    const [x, y, z] = [mix(m.at, 0), mix(m.at, 1), mix(m.at, 2)];
    let [nx, ny, nz] = [mix(m.facing, 0), mix(m.facing, 1), mix(m.facing, 2)];
    let l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    // Towards the eye.
    let [ex, ey, ez] = eye;
    if (away) { ex = middle[0] + eye[0] / away - x; ey = middle[1] + eye[1] / away - y; ez = middle[2] + eye[2] / away - z; l = Math.hypot(ex, ey, ez); ex /= l; ey /= l; ez /= l; }
    let facing = nx * ex + ny * ey + nz * ez;
    if (facing < 0) { nx = -nx; ny = -ny; nz = -nz; facing = -facing; }
    facing = Math.max(0.02, facing);

    const { s, colour, pattern } = skins[m.skin];
    let [r, g, bl] = colour;
    if (m.paint) { r = mix(m.paint, 0); g = mix(m.paint, 1); bl = mix(m.paint, 2); }
    if (pattern && m.uv) {
      const q = (t / 9) * 6;
      const wrap = (c: number) => Math.floor((c * pattern.repeat - Math.floor(c * pattern.repeat)) * pattern.size) % pattern.size;
      const at = (wrap(m.uv[q + 1] * u + m.uv[q + 3] * v + m.uv[q + 5] * w) * pattern.size + wrap(m.uv[q] * u + m.uv[q + 2] * v + m.uv[q + 4] * w)) * 3;
      r = pattern.colour[at]; g = pattern.colour[at + 1]; bl = pattern.colour[at + 2];
    }
    let own = 0;
    const field = skins[m.skin].field;
    if (field) {
      const c = rampAt((readField(field, x, -z, y) - cold) / (hot - cold));
      [r, g, bl] = c.map((v) => LINEAR[Math.round(v * 255)]);
      own = 0.45;
    }
    const base: V3 = [r, g, bl];
    const rough = Math.max(0.05, s.roughness);

    // Shade: moved off the surface a little, so that it does not shade itself.
    const [ox, oy, oz] = [x + nx * slackD, y + ny * slackD, z + nz * slackD];
    let [open, most] = [0, 0];
    for (let i = turn; i < DOMES; i += every) {
      const d = domes[i];
      const c = d.d[0] * nx + d.d[1] * ny + d.d[2] * nz;
      if (c <= 0) continue;
      most += c;
      open += c * litBy(d, ox, oy, oz, middle, slackD * 0.4);
    }
    // Light from below is not in those directions: the floor gives it, less where the model stands in its way.
    const shade = most > 0 ? 0.2 + 0.8 * (open / most) : 0.62;
    let lit = 0;
    const toLamp = nx * lamp[0] + ny * lamp[1] + nz * lamp[2];
    if (toLamp > 0) {
      let n = 0;
      for (let i = turn; i < LAMPS; i += every, n++) lit += litBy(lamps[i], x + nx * slackL, y + ny * slackL, z + nz * slackL, middle, slackL * 0.5);
      lit /= n;
    }

    // What it mirrors: more at a glancing angle, less the rougher it is (Karis's fit).
    const back = 2 * facing;
    const [mx, my, mz] = [nx * back - ex, ny * back - ey, nz * back - ez];
    const level = Math.max(0, BLURS.findIndex((q) => q >= rough) - 1);
    const part = Math.max(0, Math.min(1, (rough - BLURS[level]) / ((BLURS[level + 1] ?? 1) - BLURS[level] || 1)));
    see(T[level], mx, my, mz, 1 - part, false);
    if (level + 1 < BLURS.length - 1) see(T[level + 1], mx, my, mz, part, true);
    else see(dull, mx, my, mz, part, true);
    const [c0, c1, c2, c3] = [1 - rough, 0.0425 - 0.0275 * rough, 1.04 - 0.572 * rough, -0.04 + 0.022 * rough];
    const a004 = Math.min(c0 * c0, Math.pow(2, -9.28 * facing)) * c0 + c1;
    const [fa, fb] = [-1.04 * a004 + c2, 1.04 * a004 + c3];
    const mirrored: V3 = [seen[0], seen[1], seen[2]];
    // A mirror in a corner mirrors the corner.
    const veil = Math.min(1, shade * 0.75 + 0.25 + (1 - shade) * 0.15 * facing);
    see(dull, nx, ny, nz, 1, false);

    // The lamp's own highlight (GGX).
    let gleam = 0;
    let edge = 0;
    if (lit > 0) {
      const h = norm([lamp[0] + ex, lamp[1] + ey, lamp[2] + ez]);
      const nh = Math.max(0, nx * h[0] + ny * h[1] + nz * h[2]);
      const a2 = rough ** 4;
      const d = a2 / (Math.PI * (nh * nh * (a2 - 1) + 1) ** 2);
      gleam = Math.min(12, (d * 0.25) / Math.max(0.05, toLamp * (1 - 0.5 * rough) + 0.5 * rough) / Math.max(0.05, facing * (1 - 0.5 * rough) + 0.5 * rough));
      edge = (1 - Math.max(0, ex * h[0] + ey * h[1] + ez * h[2])) ** 5;
    }
    const lacquer = s.clearcoat > 0 ? s.clearcoat * (0.04 + 0.96 * (1 - facing) ** 5) : 0;
    const coat: V3 = [0, 0, 0];
    if (lacquer) { const keep: V3 = [...seen]; see(T[0], mx, my, mz, lacquer, false); coat[0] = seen[0]; coat[1] = seen[1]; coat[2] = seen[2]; seen[0] = keep[0]; seen[1] = keep[1]; seen[2] = keep[2]; }
    const near: V3 = [0, 0, 0];
    for (const l of lamps2) {
      if (l.skin === m.skin) continue;
      const [dx, dy, dz] = [l.at[0] - x, l.at[1] - y, l.at[2] - z];
      const d2 = Math.max(1, dx * dx + dy * dy + dz * dz);
      const c = Math.max(0, (nx * dx + ny * dy + nz * dz) / Math.sqrt(d2));
      for (let k = 0; k < 3; k++) near[k] += (l.color[k] * l.power * c) / d2 / Math.PI;
    }
    const glowTint = s.glowColor ? linear(s.glowColor) : base;
    if (s.opacity < 1) dense = Math.max(s.opacity + (1 - s.opacity) * 0.75 * (1 - facing) ** 3, Math.min(1, Math.max(...mirrored) * (0.04 * fa + fb) * veil * 0.8));
    for (let k = 0; k < 3; k++) {
      const f0 = 0.04 + (base[k] - 0.04) * s.metalness;
      const body = base[k] * (1 - s.metalness);
      const direct = lampLight[k] * toLamp * lit;
      out[k] = body * (seen[k] * shade + (lit ? direct / Math.PI : 0))
        + mirrored[k] * (f0 * fa + fb) * veil
        + (lit ? direct * gleam * (f0 + (1 - f0) * edge) : 0)
        + base[k] * s.sheen * 0.35 * (1 - facing) ** 3 * seen[k]
        + glowTint[k] * (s.glow + own)
        + body * near[k]
        + base[k] * s.scatter * 0.32
        + coat[k];
    }
    // Somebody using it, or the hand: as the window draws them.
    if (skins[m.skin].person) {
      const turned = (from: number) => { const e = Math.min(1, Math.max(0, (1 - facing - from) / (1 - from))); return e * e * (3 - 2 * e); };
      dense = GREY.hides + (GREY.edge - GREY.hides) * turned(0.35);
      for (let k = 0; k < 3; k++) out[k] *= 1 - GREY.darker * turned(0.6);
    }
  };

  // The floor: pale, a pool of light under the model, and its shadow. Only when it is looked at from above. The shadow is
  // worked out once, on a sheet of its own, and smoothed there: soft, and nearly free however big the picture is.
  const onFloor = !plain && !empty && eye[1] > 0.12;
  const paper: V3 = [0.86, 0.875, 0.9];
  const sheet = 256;
  const [sheetSize, sheetShade] = [reach * 6, onFloor ? floorShade(lamps, domes, middle, floor, reach * 6, sheet, slackD * 0.5) : null];
  const ground = (sx: number, sy: number) => {
    if (plain) { out[0] = plain[0]; out[1] = plain[1]; out[2] = plain[2]; return; }
    const off = Math.hypot((sx - W / 2) / W, (sy - H * 0.55) / H);
    let glow = 1 - 0.5 * Math.min(1, off * 1.3) ** 1.8;
    if (sheetShade) {
      const px = (sx - W / 2) / scale + cx, py = (H / 2 - sy) / scale + cy;
      // From the eye, through this spot, down to the floor.
      let ax = middle[0] + right[0] * px + above[0] * py, ay = middle[1] + right[1] * px + above[1] * py, az = middle[2] + right[2] * px + above[2] * py;
      let dx = -eye[0], dy = -eye[1], dz = -eye[2];
      if (away) { const [qx, qy, qz] = [middle[0] + eye[0] / away, middle[1] + eye[1] / away, middle[2] + eye[2] / away]; dx = ax - qx; dy = ay - qy; dz = az - qz; ax = qx; ay = qy; az = qz; }
      const far = dy < -1e-6 ? (floor - ay) / dy : -1;
      const u = ((ax + dx * far - middle[0]) / sheetSize + 0.5) * sheet - 0.5, v = ((az + dz * far - middle[2]) / sheetSize + 0.5) * sheet - 0.5;
      if (far > 0 && u >= 0 && v >= 0 && u < sheet - 1 && v < sheet - 1) {
        const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, at = j * sheet + i;
        glow *= (sheetShade[at] * (1 - fu) + sheetShade[at + 1] * fu) * (1 - fv) + (sheetShade[at + sheet] * (1 - fu) + sheetShade[at + sheet + 1] * fu) * fv;
      }
    }
    out[0] = paper[0] * glow; out[1] = paper[1] * glow; out[2] = paper[2] * glow;
  };

  const shown = new Uint8Array(4);
  const spots = side * side;
  /** One spot, lit by every `every`th light from `turn` on, as the screen shows it: into `shown`. */
  const spot = (at: number, sx: number, sy: number, turn: number, every: number) => {
    const through = glass !== null && glass.who[at] >= 0 && glass.near[at] > near[at];
    if (who[at] >= 0) { shine(who[at], sx, sy, turn, every); out[0] *= EXPOSURE; out[1] *= EXPOSURE; out[2] *= EXPOSURE; }
    else ground(sx, sy);
    if (through) {
      const [r, g, b] = out;
      const tri = glass.who[at];
      shine(tri, sx, sy, turn, every);
      let n = starts.length - 1;
      while (starts[n] > tri) n--;
      const much = skins[meshes[n].skin].s.transmission > 0 ? Math.max(0.1, clear[meshes[n].skin] * 0.35) : dense;
      out[0] = r * (1 - much) + out[0] * EXPOSURE * much; out[1] = g * (1 - much) + out[1] * EXPOSURE * much; out[2] = b * (1 - much) + out[2] * EXPOSURE * much;
    }
    if (plain && who[at] < 0 && !through) for (let c = 0; c < 3; c++) shown[c] = curve(out[c]);
    else tone(out, shown, 0);
  };
  /** Which shape a triangle is of, -1 for the background. */
  const shapeAt = (tri: number): number => {
    if (tri < 0) return -1;
    let [a, b] = [0, starts.length - 1];
    while (a < b) { const n = (a + b + 1) >> 1; if (starts[n] <= tri) a = n; else b = n - 1; }
    return a;
  };
  for (let y = 0; y < height; y++) {
    if (y % 16 === 0) yield 0.25 + 0.75 * (y / height);
    for (let x = 0; x < width; x++) {
      const [first, to] = [y * side * W + x * side, (y * width + x) * 4];
      let same = true;
      for (let k = 1; k < spots && same; k++) {
        const at = first + (k % side) + Math.floor(k / side) * W;
        same = who[at] === who[first] && (!glass || glass.who[at] === glass.who[first]);
      }
      let r = 0, g = 0, b = 0;
      if (same) {
        spot(first, x * side + side / 2, y * side + side / 2, 0, 1);
        r = shown[0]; g = shown[1]; b = shown[2];
      } else {
        // Each spot asks its share of the lights, averaged as it is seen, so that a bright edge has no steps. Within one shape
        // each asks them all, or a fine mesh shows a dark line along every triangle that is in half shade.
        const own = shapeAt(who[first]);
        let within = own >= 0 && !glass;
        for (let k = 1; k < spots && within; k++) within = shapeAt(who[first + (k % side) + Math.floor(k / side) * W]) === own;
        for (let k = 0; k < spots; k++) {
          const [i, j] = [k % side, Math.floor(k / side)];
          spot(first + i + j * W, x * side + i + 0.5, y * side + j + 0.5, within ? 0 : k & 3, within ? 1 : 4);
          r += shown[0]; g += shown[1]; b += shown[2];
        }
        r = r / spots + 0.5; g = g / spots + 0.5; b = b / spots + 0.5;
      }
      pixels[to] = r; pixels[to + 1] = g; pixels[to + 2] = b; pixels[to + 3] = 255;
    }
  }
  return { width, height, pixels };
}
