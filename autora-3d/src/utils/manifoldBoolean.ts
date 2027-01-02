/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import Module from 'manifold-3d';
import { weldVertices } from './meshHeal';

/**
 * Boolean cuts that always come out as a closed solid.
 *
 * A mesh boolean on triangles (three-bvh-csg) leaves hair-thin cracks and doubled faces wherever the cutter's surface
 * meets the body at a shallow angle or at a corner shared with another cutter. A slicer then has to guess. Manifold
 * (the library OpenSCAD now uses) is built to give a closed, correctly oriented result every time.
 * It starts up asynchronously (a WebAssembly module): call initManifold() once, before building geometry.
 */
type Wasm = Awaited<ReturnType<typeof Module>>;
let wasm: Wasm | null = null;
let starting: Promise<void> | null = null;

/** Starts the geometry engine. Safe to call again. `wasmUrl` is where the .wasm file is served from (browsers). */
export function initManifold(wasmUrl?: string): Promise<void> {
  if (wasm) return Promise.resolve();
  starting ??= (async () => {
    const m = await Module(wasmUrl ? { locateFile: () => wasmUrl } : undefined);
    m.setup();
    watchSolids(m);
    wasm = m;
  })();
  return starting;
}

export const manifoldReady = () => wasm !== null;

/** Why a combine did not happen, said to the person or agent. */
export class CombineError extends Error {}

// ---- Giving memory back ------------------------------------------------------------------------
/** A solid lives in the engine's own memory, which the browser never tidies: every one made has to be let go by hand. */
type Solid = InstanceType<Wasm['Manifold']>;
const made = new Set<Solid>();
let deep = 0;
const MAKERS = { still: ['cube', 'extrude', 'union'], own: ['subtract', 'intersect', 'decompose', 'transform', 'translate', 'simplify', 'splitByPlane', 'hull'] };

/** Notes every solid the calls used here give back. A call that is not in the lists above would leak what it makes. */
function watchSolids(m: Wasm) {
  const watch = (on: Record<string, (...a: unknown[]) => unknown>, names: string[]) => names.forEach((name) => {
    const plain = on[name];
    on[name] = function (this: unknown, ...a: unknown[]) {
      const out = plain.apply(this, a);
      for (const solid of Array.isArray(out) ? out : [out]) made.add(solid as Solid);
      return out;
    };
  });
  watch(m.Manifold as never, MAKERS.still);
  // Where a solid's own calls really are: the library puts another prototype in front of them.
  const one = m.Manifold.cube([1, 1, 1]);
  watch(Object.getPrototypeOf(one), MAKERS.own);
  tidy(() => undefined);
}

/** Runs `fn`, and lets go of every solid it made that is not kept. */
function tidy<T>(fn: () => T): T {
  deep++;
  try { return fn(); } catch (e) {
    // The engine throws a bare number (where its own words lie in its memory): nothing above could say anything about it.
    throw typeof e === 'number' ? new CombineError('The solid engine could not work that shape out.') : e;
  } finally {
    if (--deep === 0) { made.forEach((solid) => solid.delete()); made.clear(); }
  }
}

/** A solid kept as long as the list it was made from is in use. */
const letGo = new FinalizationRegistry<Solid>((solid) => solid.delete());
const keep = (from: object, solid: Solid | null) => { if (solid) { made.delete(solid); letGo.register(from, solid); } return solid; };

/** A closed triangle mesh as a Manifold, or null when it is not one (self-overlapping, open). */
function toManifold(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position');
  const idx = g.getIndex();
  const count = idx ? idx.count : pos.count;
  const raw: number[] = [];
  for (let t = 0; t < count; t++) {
    const i = idx ? idx.getX(t) : t;
    raw.push(pos.getX(i), pos.getY(i), pos.getZ(i));
  }
  const { coords, ids } = weldVertices(raw, 1e-4);
  // Welding can collapse a sliver to a line: drop those, a solid has none.
  const tris: number[] = [];
  for (let t = 0; t + 2 < ids.length; t += 3) {
    if (ids[t] !== ids[t + 1] && ids[t + 1] !== ids[t + 2] && ids[t + 2] !== ids[t]) tris.push(ids[t], ids[t + 1], ids[t + 2]);
  }
  const mesh = new wasm!.Mesh({ numProp: 3, vertProperties: new Float32Array(coords), triVerts: new Uint32Array(tris) });
  try {
    const m = new wasm!.Manifold(mesh);
    made.add(m);
    return m.status() === 'NoError' && !m.isEmpty() ? m : null;
  } catch {
    return null;
  }
}

/** Whether a surface is closed: every edge gone along as often one way as the other. */
export function isClosed(g: THREE.BufferGeometry): boolean {
  const pos = g.getAttribute('position');
  const idx = g.getIndex();
  const count = idx ? idx.count : pos.count;
  const names = new Map<string, number>();
  const ids = new Int32Array(count);
  for (let t = 0; t < count; t++) {
    const i = idx ? idx.getX(t) : t;
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    let n = names.get(key);
    if (n === undefined) names.set(key, (n = names.size));
    ids[t] = n;
  }
  const edges = new Map<number, number>();
  for (let t = 0; t < count; t += 3) for (let k = 0; k < 3; k++) {
    const [a, b] = [ids[t + k], ids[t + ((k + 1) % 3)]];
    if (a === b) continue;
    const key = Math.min(a, b) * names.size + Math.max(a, b);
    edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
  }
  for (const n of edges.values()) if (n) return false;
  return true;
}

/** An outline and its holes pushed up by `height` (along z) as a solid that is always closed; null when the engine is not started. */
export function extrudeSolid(rings: { x: number; y: number }[][], height: number): THREE.BufferGeometry | null {
  return tidy(() => {
    if (!wasm) return null;
    // Outside counter-clockwise, holes clockwise.
    const solid = wasm.Manifold.extrude(rings.map((r, n) => {
      const area = r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p.x * q.y - q.x * p.y; }, 0);
      const ring = r.map((p): [number, number] => [p.x, p.y]);
      return (area > 0) === (n === 0) ? ring : ring.reverse();
    }), height);
    if (solid.status() !== 'NoError' || solid.isEmpty()) return null;
    const out = solid.getMesh();
    const soup = new Float32Array(out.triVerts.length * 3);
    out.triVerts.forEach((v, i) => { for (let k = 0; k < 3; k++) soup[i * 3 + k] = out.vertProperties[v * out.numProp + k]; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(soup, 3));
    g.computeVertexNormals();
    return g;
  });
}

/**
 * Solids combined: `union` of all of `solids`, or the first with the rest taken out of it (`subtract`). Plain triangle soup in,
 * the same out ([x, y, z] runs and triangle indices). Throws CombineError when the engine is not started or a shape is not a
 * closed solid, naming which.
 */
export function combineSolids(solids: { positions: ArrayLike<number>; indices?: ArrayLike<number>; name: string }[], mode: 'union' | 'subtract'): { positions: number[]; indices: number[] } {
  return tidy(() => {
    if (!wasm) throw new CombineError('The solid engine is not started, so meshes cannot be joined or cut here.');
    const made = solids.map((s) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(s.positions), 3));
      if (s.indices) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(s.indices), 1));
      const m = toManifold(g);
      g.dispose();
      if (!m) throw new CombineError(`"${s.name}" is not a closed solid (its surface has holes or folds), so it cannot be joined or cut.`);
      return m;
    });
    const result = mode === 'union' ? wasm.Manifold.union(made) : made.slice(1).reduce((acc, c) => acc.subtract(c), made[0]);
    const out = result.simplify(1e-4).getMesh();
    const positions: number[] = [];
    for (let v = 0; v < out.vertProperties.length / out.numProp; v++) positions.push(out.vertProperties[v * out.numProp], out.vertProperties[v * out.numProp + 1], out.vertProperties[v * out.numProp + 2]);
    return { positions, indices: Array.from(out.triVerts) };
  });
}

/**
 * The hollows some solids leave under a level that nothing would run out of: a box up to there with the solids taken out of
 * it, in its separate pieces, less those that reach the box's side or bottom. Plain triangle soup in (z up), the same out.
 * Null when one of them is not a closed solid.
 */
export function hollowsUnder(soups: Float64Array[], level: number): { positions: number[]; indices: number[]; volume: number }[] | null {
  return tidy(() => {
    if (!wasm) return null;
    const solids = soups.map(soupSolid);
    if (solids.some((s) => !s)) return null;
    const whole = wasm.Manifold.union(solids as NonNullable<(typeof solids)[number]>[]);
    const { min, max } = whole.boundingBox();
    const out = 2;
    if (level <= min[2]) return [];
    const block = wasm.Manifold.cube([max[0] - min[0] + 2 * out, max[1] - min[1] + 2 * out, level - min[2] + out]).translate([min[0] - out, min[1] - out, min[2] - out]);
    return block.subtract(whole).decompose().flatMap((piece) => {
      const b = piece.boundingBox();
      if (b.min[0] < min[0] - out / 2 || b.max[0] > max[0] + out / 2 || b.min[1] < min[1] - out / 2 || b.max[1] > max[1] + out / 2 || b.min[2] < min[2] - out / 2) return [];
      const mesh = piece.getMesh();
      const positions: number[] = [];
      for (let v = 0; v < mesh.vertProperties.length / mesh.numProp; v++) positions.push(mesh.vertProperties[v * mesh.numProp], mesh.vertProperties[v * mesh.numProp + 1], mesh.vertProperties[v * mesh.numProp + 2]);
      return [{ positions, indices: Array.from(mesh.triVerts), volume: piece.volume() }];
    });
  });
}

/** `body` with every cutter taken out of it, as an indexed geometry; null when the engine is not started or an input is not a solid. */
export function subtractAll(body: THREE.BufferGeometry, cutters: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  return tidy(() => {
    if (!wasm) return null;
    let current = toManifold(body);
    if (!current) return null;
    for (const cutter of cutters) {
      const c = toManifold(cutter);
      if (!c) return null;
      current = current.subtract(c);
    }
    // Collapses the zero-area slivers a cut can leave (a slicer would have to delete them), keeping the solid closed.
    const out = current.simplify(1e-4).getMesh();
    const g = new THREE.BufferGeometry();
    const positions = new Float32Array((out.vertProperties.length / out.numProp) * 3);
    for (let v = 0; v < positions.length / 3; v++) {
      positions[v * 3] = out.vertProperties[v * out.numProp];
      positions[v * 3 + 1] = out.vertProperties[v * out.numProp + 1];
      positions[v * 3 + 2] = out.vertProperties[v * out.numProp + 2];
    }
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(out.triVerts), 1));
    return g;
  });
}

const soups = new WeakMap<object, ReturnType<typeof toManifold>>();
/** Triangle corners, one after the other, as a solid; null when they do not close. Kept with the list it was made from. */
const soupSolid = (soup: Float64Array) => {
  if (!wasm) return null;
  if (soups.has(soup)) return soups.get(soup)!;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(soup), 3));
  const m = toManifold(g);
  g.dispose();
  soups.set(soup, keep(soup, m));
  return m;
};

/** How much space two solids both fill (0 when either is not closed), the first one moved by `moved` when given. */
export function overlapVolume(a: Float64Array, b: Float64Array, moved?: THREE.Matrix4): number {
  return tidy(() => {
    const one = soupSolid(a);
    const two = one && soupSolid(b);
    if (!one || !two) return 0;
    return (moved ? one.transform(moved.elements as Parameters<typeof one.transform>[0]) : one).intersect(two).volume();
  });
}

/**
 * Where two solids run into each other, the first one moved by `moved` when given: how much space both fill, about how thick that
 * is (round things drawn with flat sides graze by hundredths of a mm without meaning it), and its middle. Null when either is
 * not a closed solid, so nothing can be said.
 */
export function meeting(a: Float64Array, b: Float64Array, moved?: THREE.Matrix4): { volume: number; thick: number; at: [number, number, number] } | null {
  return tidy(() => {
    const one = soupSolid(a);
    const two = one && soupSolid(b);
    if (!one || !two) return null;
    const both = (moved ? one.transform(moved.elements as Parameters<typeof one.transform>[0]) : one).intersect(two);
    const volume = both.volume();
    if (!(volume > 0)) return { volume: 0, thick: 0, at: [0, 0, 0] };
    const { min, max } = both.boundingBox();
    return { volume, thick: (2 * volume) / both.surfaceArea(), at: [0, 1, 2].map((k) => (min[k] + max[k]) / 2) as [number, number, number] };
  });
}

/** How far apart two solids are, up to `most`; 0 when they touch or either is not closed. */
export function gapBetween(a: Float64Array, b: Float64Array, most: number): number {
  return tidy(() => {
    const one = soupSolid(a);
    const two = one && soupSolid(b);
    return one && two ? one.minGap(two, most) : 0;
  });
}

/** How many convex pieces a form is cut into at most, and how much of it the pieces may add before that is good enough. */
const MOST_PIECES = 24;
const SPARE = 0.04;

/** Whether triangles close round something; null while the kernel is not running yet, and nobody can say. */
export const shuts = (soup: Float64Array): boolean | null => (wasm ? tidy(() => soupSolid(soup) !== null) : null);

/**
 * A solid as convex pieces that nearly fill it, for a physics engine to touch things with: the corners of each piece. The
 * piece with the most empty space in it is cut where that empties it most, until little is left. Null when it is not closed.
 */
export function convexSplit(soup: Float64Array): number[][] | null {
  return tidy(() => {
    const whole = soupSolid(soup);
    if (!whole) return null;
    type Part = { solid: typeof whole; hull: typeof whole; spare: number };
    const part = (solid: typeof whole): Part => {
      const hull = solid.hull();
      return { solid, hull, spare: hull.volume() - solid.volume() };
    };
    const box = whole.boundingBox();
    const size = Math.max(...box.max.map((v, k) => v - box.min[k]));
    // Detail finer than half a percent of its size does not change how it stands or rolls, and costs time at every cut.
    let parts = whole.simplify(size * 0.005).decompose().map(part);
    const volume = whole.volume();
    while (parts.length < MOST_PIECES && parts.reduce((sum, p) => sum + p.spare, 0) > volume * SPARE) {
      const worst = parts.reduce((a, b) => (b.spare > a.spare ? b : a));
      const b = worst.solid.boundingBox();
      let best: { cost: number; two: typeof whole[] } | null = null;
      for (let axis = 0; axis < 3; axis++) {
        const normal: [number, number, number] = [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0];
        for (const f of [0.25, 0.4, 0.5, 0.6, 0.75]) {
          const two = worst.solid.splitByPlane(normal, b.min[axis] + (b.max[axis] - b.min[axis]) * f).filter((m) => !m.isEmpty());
          if (two.length < 2) continue;
          const cost = two.reduce((sum, m) => sum + m.hull().volume(), 0);
          if (!best || cost < best.cost) best = { cost, two };
        }
      }
      if (!best || best.cost > worst.hull.volume() * 0.999) break;
      parts = [...parts.filter((p) => p !== worst), ...best.two.flatMap((m) => m.decompose()).map(part)];
    }
    return parts
      .sort((a, b) => b.hull.volume() - a.hull.volume())
      .slice(0, MOST_PIECES * 2)
      .map((p) => {
        const mesh = p.hull.getMesh();
        const out: number[] = [];
        for (let v = 0; v < mesh.vertProperties.length; v += mesh.numProp) out.push(mesh.vertProperties[v], mesh.vertProperties[v + 1], mesh.vertProperties[v + 2]);
        return out;
      });
  });
}
