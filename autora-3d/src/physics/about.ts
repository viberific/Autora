/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ShapeGroup } from '../types';
import type { Plan } from './plan';
import { hullOf, waterline, weightWith, type Hull } from './water';

/** Where a model is tried: the surroundings drawn round it. */
export type PlaceKind = 'water' | 'road' | 'room' | 'bench' | 'park' | 'moon' | 'space';

/** What can be told about a model from its parts: what it rolls on, which way, and where it would be at home. */
export interface About {
  /** The parts that are wheels on the ground. */
  wheels: number[];
  /** Which way it rolls: degrees round from x, seen from above. 0 when it does not. */
  heading: number;
  /** It stands on wheels in one line, so it falls over unless somebody balances it: a bicycle, a scooter. */
  balances: boolean;
  /** What a rider would sit on and hold: the heaviest loose part that is not a wheel. -1 when nothing is loose. */
  body: number;
  /** It is a boat: its hull, and how high the water stands on it as it is drawn, mm. Null for anything else. */
  floats: { level: number; hull: Hull } | null;
  /** Its longest side, mm. */
  size: number;
  /** Where it would be at home. */
  place: PlaceKind;
}

const ON_ROADS = /\b(bi|tri|motor|mono)?(cycle|bike|trike)s?\b|\b(car|truck|lorry|van|bus|scooter|skateboard|wagon|cart|go-?kart|tractor|vehicle|trailer|buggy|pedals?|tyres?|tires?)\b/i;
const HULLS = /\b(boats?|hulls?|canoes?|kayaks?|rafts?|yachts?|dinghy|catamaran|ferry|barge|(row|sail|motor|speed|tug|life|house)boats?|(surf|paddle)[ -]?boards?)\b/i;
const INDOORS = /\b(table|chair|stool|shelf|shelves|bookcase|desk|lamp|sofa|couch|bed|cabinet|drawers?|cupboard|door|wardrobe|dresser|nightstand|mirror|rug|fireplace|tv|piano)\b/i;
const OUTDOORS = /\b(tree|swing|slide|bench|tent|garden|fence|gate|bridge|house|shed|cabin|barn|tower|well|fountain|dog|cat|horse|cow|sheep|deer|fox|bear|lion|dinosaur|dragon|elephant|giraffe|bird|birdhouse|kennel|greenhouse|see-?saw|playground|statue|windmill|rocket|plane|glider|kite)\b/i;

/** Smaller than this it stands on a workbench, whatever it is: a toy car is a thing on a table. */
const ON_A_BENCH = 450;
/** Bigger than this it does not fit in a room. */
const INDOORS_AT_MOST = 2600;

export function aboutOf(plan: Plan, groups: ShapeGroup[] = []): About {
  const { parts } = plan;
  const floor = Math.min(0, ...parts.map((p) => p.box.min[2]));
  const span = [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.box.max[k])) - Math.min(...parts.map((p) => p.box.min[k])));
  const size = Math.max(...span);

  // A wheel turns about a level axle, is as high as it is long, thinner along the axle, and reaches the ground.
  const wheels = new Map<number, [number, number]>();
  for (const { joint, a, b } of plan.joints) {
    if (joint.kind !== 'hinge') continue;
    const [x, y, z] = joint.axis;
    const flat = Math.hypot(x, y);
    if (flat < 0.98 * Math.hypot(x, y, z)) continue;
    for (const i of [a, b]) {
      if (i < 0 || parts[i].fixed) continue;
      const { min, max } = parts[i].box;
      const high = max[2] - min[2];
      const [ux, uy] = [Math.abs(x) / flat, Math.abs(y) / flat];
      // How far its box goes along the axle and across it, for an axle that lies along x or y or between them.
      const [along, across] = [(max[0] - min[0]) * ux + (max[1] - min[1]) * uy, (max[0] - min[0]) * uy + (max[1] - min[1]) * ux];
      const middle = joint.at[2] - min[2];
      if (min[2] < floor + size * 0.02 && high > size * 0.04 && Math.abs(middle - high / 2) < high * 0.06 && (along < across * 0.9 ? Math.abs(across - high) < high * 0.35 : false)) wheels.set(i, [x / flat, y / flat]);
    }
  }
  const on = [...wheels.keys()];
  const axle = on.length ? wheels.get(on[0])! : null;
  const heading = axle ? ((Math.atan2(axle[0], -axle[1]) * 180) / Math.PI + 360) % 180 : 0;
  // In one line: nothing but its wheels on the ground, and those narrow for how high it is.
  const down = parts.flatMap((p, i) => (p.box.min[2] < floor + size * 0.02 ? [i] : []));
  const track = axle ? down.flatMap((i) => [0, 1].map((s) => { const b = parts[i].box; const c = [0, 1].map((k) => (b.min[k] + b.max[k]) / 2); const half = ((b.max[0] - b.min[0]) * axle[0] ** 2 + (b.max[1] - b.min[1]) * axle[1] ** 2) / 2; return c[0] * axle[0] + c[1] * axle[1] + (s ? half : -half); })) : [];
  const balances = on.length > 0 && down.every((i) => wheels.has(i)) && Math.max(...track) - Math.min(...track) < span[2] * 0.2;

  const loose = parts.flatMap((p, i) => (p.fixed || wheels.has(i) ? [] : [i]));
  // The one its wheels are on, when it has any; else the heaviest.
  const bears = (i: number) => plan.joints.filter(({ a, b }) => (a === i && wheels.has(b)) || (b === i && wheels.has(a))).length;
  const body = loose.sort((a, b) => bears(b) - bears(a) || parts[b].mass - parts[a].mass)[0] ?? -1;
  const hull = body >= 0 && !on.length && [...groups.map((g) => g.name), parts[body].name, ...parts[body].bodies.map((b) => b.name)].some((x) => HULLS.test(x.replace(/[_\-\d.]+/g, ' '))) ? hullOf(plan, body) : null;
  const floats = hull ? { hull, level: waterline(hull, weightWith(plan, body)) } : null;

  const names = [...groups.map((g) => g.name), ...parts.flatMap((p) => p.bodies.map((b) => b.name))].join(' , ');
  const place: PlaceKind = floats ? 'water' : size < ON_A_BENCH ? 'bench'
    : on.length || ON_ROADS.test(names) ? 'road'
    : INDOORS.test(names) && size < INDOORS_AT_MOST * 1.5 ? 'room'
    : OUTDOORS.test(names) || size > INDOORS_AT_MOST ? 'park'
    : 'room';
  return { body, floats, wheels: on, heading: hull?.heading ?? heading, balances, size, place };
}
