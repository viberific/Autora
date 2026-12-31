/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { fail } from '../core/errors';
import { circuitHeat } from './circuit';
import { heated, warmth, WarmError } from './warm';

const fig = (v: number, n = 3) => Number(v.toPrecision(n));

/** How hot everything gets, in plain figures (physics_heat). */
export function heatOf(doc: Doc, a: { after?: number; ambientC?: number; extra?: Record<string, number> }) {
  const extra = new Map(circuitHeat(doc) ?? []);
  for (const [id, w] of Object.entries(a.extra ?? {})) {
    if (!doc.bodies.some((b) => b.id === id)) return fail(`extra: no shape "${id}".`);
    if (!Number.isFinite(Number(w))) return fail('extra is watts by shape id.');
    extra.set(id, (extra.get(id) ?? 0) + Number(w));
  }
  if (a.after !== undefined && !(Number(a.after) > 0 && Number(a.after) <= 1e6)) return fail('after must be seconds, more than nothing.');
  if (a.ambientC !== undefined && !(Number(a.ambientC) >= -200 && Number(a.ambientC) <= 2000)) return fail('ambientC must be a temperature in °C, from -200 to 2000.');
  if (!heated(doc.bodies, extra)) return fail('Nothing makes heat, so it is all as warm as the air.', 'Give a shape heat (W) or heldC (°C) with physics_set, or watts in extra.');
  let w;
  try {
    w = warmth(doc.bodies, { extra, ...(a.after !== undefined ? { after: Number(a.after) } : {}), ...(a.ambientC !== undefined ? { ambientC: Number(a.ambientC) } : {}) });
  } catch (e) {
    if (e instanceof WarmError) return fail(e.message);
    throw e;
  }
  const parts = [...w.parts].sort((x, y) => Math.abs(y.hottest - w.ambientC) - Math.abs(x.hottest - w.ambientC));
  return {
    ...(w.after === null ? { settled: true, twoThirdsOfTheWayIn: `${fig(w.pace, 2)} s` } : { after: `${w.after} s` }),
    ambientC: w.ambientC,
    wattsIn: fig(w.makes),
    wattsOffIntoTheAir: fig(w.sheds),
    parts: parts.slice(0, 40).map((p) => ({
      shape: p.id, name: p.name, madeOf: p.matter.id, hottestC: fig(p.hottest), coolestC: fig(p.coolest),
      ...(p.makes ? { makesW: fig(p.makes) } : {}), ...(Math.abs(p.grown) >= 0.001 ? { growsMm: fig(p.grown, 2) } : {}),
      ...(p.keeps < 0.995 ? { strengthLeft: `${Math.round(p.keeps * 100)}%` } : {}), ...(p.says ? { says: p.says } : {}),
    })),
    ...(parts.length > 40 ? { andCooler: parts.length - 40 } : {}),
    estimate: 'Handbook figures for conducting, dry metal-to-metal joints and air that rises by itself: good to a fifth or so. Air shut in between parts, grease, paint and heat that comes back from a warm room are not in it.',
  };
}
