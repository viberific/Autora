/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';

/**
 * A pushed-up outline as it is drawn: every point lies where it does on the plain solid, but close to an edge the surface is
 * shaded as if the edge were a little rounded, as the edge of any real thing is. So it catches the light, and what is
 * measured, picked, cut and exported is not touched. Null when an outline is too fine for it (then it is drawn plainly).
 */

type P = { x: number; y: number };
/** Neighbouring sides that turn by less than this are one curved side, cos. */
const CURVED = Math.cos(THREE.MathUtils.degToRad(32));

interface Loop {
  p: P[];
  /** Which way each side faces, out of the solid: from point i to the next. */
  n: P[];
  /** Whether point i is a corner, and not a step on a curve. */
  sharp: boolean[];
}

const area = (p: P[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + (a.x * b.y - b.x * a.y) / 2; }, 0);

/** The solid is on the left of every side: outlines run round one way and holes the other. */
function loopOf(points: P[], hole: boolean): Loop | null {
  const p = points.map(({ x, y }) => ({ x, y }));
  if (p.length > 1 && Math.hypot(p[0].x - p[p.length - 1].x, p[0].y - p[p.length - 1].y) < 1e-6) p.pop();
  if (p.length < 3) return null;
  if (area(p) > 0 === hole) p.reverse();
  const n: P[] = [];
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long < 1e-6) return null;
    n.push({ x: (b.y - a.y) / long, y: -(b.x - a.x) / long });
  }
  return { p, n, sharp: p.map((_, i) => { const [a, b] = [n[(i + p.length - 1) % p.length], n[i]]; return a.x * b.x + a.y * b.y < CURVED; }) };
}

/** The loop moved `w` into the solid; null when it folds over itself. */
function inset({ p, n }: Loop, w: number): P[] | null {
  const count = p.length;
  const out = p.map((q, i) => {
    const [a, b] = [n[(i + count - 1) % count], n[i]];
    const k = 1 + a.x * b.x + a.y * b.y;
    if (k < 0.15) return null;
    return { x: q.x - ((a.x + b.x) / k) * w, y: q.y - ((a.y + b.y) / k) * w };
  });
  if (out.some((q) => !q)) return null;
  const moved = out as P[];
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const along = (moved[j].x - moved[i].x) * (p[j].x - p[i].x) + (moved[j].y - moved[i].y) * (p[j].y - p[i].y);
    if (along <= 0) return null;
  }
  return moved;
}

export function softSolid(shape: THREE.Shape, height: number): THREE.BufferGeometry | null {
  const loops = [loopOf(shape.getPoints(), false), ...shape.holes.map((h) => loopOf(h.getPoints(), true))];
  if (loops.some((l) => !l)) return null;
  const all = loops as Loop[];
  const round = all.reduce((s, l) => s + l.p.reduce((t, a, i) => { const b = l.p[(i + 1) % l.p.length]; return t + Math.hypot(b.x - a.x, b.y - a.y); }, 0), 0);
  const flat = all.reduce((s, l) => s + area(l.p), 0);
  let w = Math.min((flat / round) * 0.11, height * 0.12, 5 + height * 0.004);
  let inner: P[][] | null = null;
  for (let tries = 0; tries < 4 && !inner; tries++) {
    if (tries) w /= 2;
    const width = w;
    const moved = all.map((l) => inset(l, width));
    if (moved.every((m) => m)) inner = moved as P[][];
  }
  if (!inner || w < 1e-3) return null;

  const position: number[] = [];
  const normal: number[] = [];
  // From the drawing's x, y and up to the scene's.
  const point = (q: P, z: number, nx: number, ny: number, nz: number) => {
    const long = Math.hypot(nx, ny, nz);
    position.push(q.x, z, -q.y);
    normal.push(nx / long, nz / long, -ny / long);
  };
  type Corner = [q: P, z: number, nx: number, ny: number, nz: number];
  const triangle = (a: Corner, b: Corner, c: Corner) => { point(...a); point(...b); point(...c); };
  const four = (a: Corner, b: Corner, c: Corner, d: Corner) => { triangle(a, b, c); triangle(a, c, d); };

  // The two flat ends: the middle, and a border that turns towards the sides.
  const [outline, ...holes] = inner.map((l) => l.map((q) => new THREE.Vector2(q.x, q.y)));
  const faces = THREE.ShapeUtils.triangulateShape(outline, holes);
  const spots = inner.flat();
  if (!faces.length) return null;
  for (const [a, b, c] of faces) {
    triangle([spots[a], height, 0, 0, 1], [spots[b], height, 0, 0, 1], [spots[c], height, 0, 0, 1]);
    triangle([spots[a], 0, 0, 0, -1], [spots[c], 0, 0, 0, -1], [spots[b], 0, 0, 0, -1]);
  }
  all.forEach(({ p, n, sharp }, l) => {
    const count = p.length;
    /** Which way it faces at point i, seen from above: longer at a corner, so that where three faces meet it leans to all alike. */
    const at = p.map((_, i) => { const [a, b] = [n[(i + count - 1) % count], n[i]]; const k = 1 + a.x * b.x + a.y * b.y; return { x: (a.x + b.x) / k, y: (a.y + b.y) / k }; });
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const [a, b, ia, ib] = [p[i], p[j], inner![l][i], inner![l][j]];
      four([a, height, at[i].x, at[i].y, 1], [b, height, at[j].x, at[j].y, 1], [ib, height, 0, 0, 1], [ia, height, 0, 0, 1]);
      four([b, 0, at[j].x, at[j].y, -1], [a, 0, at[i].x, at[i].y, -1], [ia, 0, 0, 0, -1], [ib, 0, 0, 0, -1]);
      // The side between them, in up to three strips across and three up.
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      const near = Math.min(w, long * 0.35) / long;
      const across: [q: P, n: P][] = [[a, at[i]]];
      const part = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      if (sharp[i]) across.push([part(near), n[i]]);
      if (sharp[j]) across.push([part(1 - near), n[i]]);
      across.push([b, at[j]]);
      const up: [z: number, nz: number][] = [[0, -1], [w, 0], [height - w, 0], [height, 1]];
      for (let s = 0; s + 1 < across.length; s++) for (let t = 0; t + 1 < up.length; t++) {
        const [[q, m], [r, k]] = [across[s], across[s + 1]];
        const [[z, nz], [y, ny]] = [up[t], up[t + 1]];
        four([q, z, m.x, m.y, nz], [r, z, k.x, k.y, nz], [r, y, k.x, k.y, ny], [q, y, m.x, m.y, ny]);
      }
    }
  });
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  made.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return made;
}
