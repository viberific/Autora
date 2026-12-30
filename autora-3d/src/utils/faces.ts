/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Body3D, FaceSel, Point2D } from '../types';
import { getBase, holeLocal, holeLoops, holeOf, isHoleIndex, outwardNormal, wallEnds, withHoles, withOutline } from './outline';

/** The thinnest a drag leaves a shape, mm, and the thinnest a number may make it. */
export const MIN_HEIGHT = 2;
export const MIN_GIVEN_HEIGHT = 0.1;
/** To the nearest `step`: whole millimetres for a drag, hundredths for a number. */
const to = (n: number, step: number) => (step === 1 ? Math.round(n) : Math.round(n / step) / Math.round(1 / step));
const EXACT = 0.01;
export const MAX_HEIGHT = 600;

/** The sharp outline a wall belongs to: the shape's own, or one hole's. */
export const wallBase = (body: Body3D, index: number) => (isHoleIndex(index) ? holeLoops(body)[holeOf(index)]?.base ?? [] : getBase(body));

/**
 * Slides one wall along its outward normal (away from the material); positive pushes it out.
 * `from` is the outline to start from, so a drag can be re-applied to where it began.
 */
export function offsetWall(body: Body3D, index: number, dist: number, from?: Point2D[], step = 1): Partial<Body3D> | null {
  const ends = wallEnds(body, index);
  if (!ends) return null;
  const n = outwardNormal(ends.a, ends.b, ends.winding);
  const base = (from ?? wallBase(body, index)).map((p) => ({ ...p }));
  const side = isHoleIndex(index) ? holeLocal(index) : index;
  [side, (side + 1) % base.length].forEach((i) => {
    base[i] = { x: to(base[i].x + n.x * dist, step), y: to(base[i].y + n.y * dist, step) };
  });
  if (isHoleIndex(index)) {
    const bases = holeLoops(body).map((l) => l.base);
    bases[holeOf(index)] = base;
    return withHoles(body, { holeBases: bases });
  }
  return withOutline(body, { basePoints: base });
}

/** Limits for pulling the bottom face down (negative) or pushing it up (positive) with the top fixed. */
export function bottomRange(body: Body3D, least = MIN_HEIGHT): { min: number; max: number } {
  return { min: -(body.elevation ?? 0), max: Math.max(0, to(body.extrusionHeight - least, EXACT)) };
}

/** Moves the bottom face by `delta` (negative = down) while the top stays where it is. */
export function moveBottom(body: Body3D, delta: number, step = 1): Partial<Body3D> {
  const { min, max } = bottomRange(body, step === 1 ? MIN_HEIGHT : MIN_GIVEN_HEIGHT);
  const d = Math.max(min, Math.min(max, to(delta, step)));
  return { elevation: to((body.elevation ?? 0) + d, EXACT), extrusionHeight: to(body.extrusionHeight - d, EXACT) };
}

/** Pulls a face outward by `delta` mm (negative pushes it in), to whole millimetres unless `exact`. Returns the changes to apply to the body. */
export function extrudeFace(body: Body3D, face: FaceSel, delta: number, exact = false): Partial<Body3D> | null {
  if (face.kind === 'top') {
    return { extrusionHeight: Math.max(exact ? MIN_GIVEN_HEIGHT : Math.min(MIN_HEIGHT, body.extrusionHeight), Math.min(MAX_HEIGHT, to(body.extrusionHeight + delta, exact ? EXACT : 1))) };
  }
  if (face.kind === 'bottom') return moveBottom(body, -delta, exact ? EXACT : 1);
  return face.index === undefined ? null : offsetWall(body, face.index, delta, undefined, exact ? EXACT : 1);
}

export const sameFace = (a: FaceSel | null | undefined, b: FaceSel | null | undefined) =>
  !!a && !!b && a.bodyId === b.bodyId && a.kind === b.kind && a.index === b.index;

/** The one number that describes a face: the shape's height for top and bottom, its size across the wall for a wall. */
export function faceMeasure(body: Body3D, face: FaceSel): { label: string; value: number } | null {
  if (face.kind !== 'wall') return { label: 'Height', value: body.extrusionHeight };
  if (face.index === undefined) return null;
  const ends = wallEnds(body, face.index);
  if (!ends) return null;
  const n = outwardNormal(ends.a, ends.b, ends.winding);
  const ring = isHoleIndex(face.index) ? holeLoops(body)[holeOf(face.index)].outline.points : body.points;
  const d = ring.map((p) => p.x * n.x + p.y * n.y);
  const label = Math.abs(n.x) > 0.7 ? 'Width' : Math.abs(n.y) > 0.7 ? 'Depth' : 'Size';
  return { label, value: Math.max(...d) - Math.min(...d) };
}

/** Changes made by typing a new value for a face's number. */
export function setFaceMeasure(body: Body3D, face: FaceSel, value: number): Partial<Body3D> | null {
  const m = faceMeasure(body, face);
  // Pushing a hole's wall out of the material makes the hole smaller.
  const sign = face.index !== undefined && isHoleIndex(face.index) ? -1 : 1;
  return m ? extrudeFace(body, face, (value - m.value) * sign, true) : null;
}
