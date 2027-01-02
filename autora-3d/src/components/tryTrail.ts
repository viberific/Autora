/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Player } from '../project/scene';
import type { World } from '../physics/world';

/** One thing that can be followed on a graph while a model is tried: a joint's angle or speed, the pressure in a chamber. */
export interface Graphable { id: string; label: string; unit: string }
export interface Graph extends Graphable { points: [number, number][] }

/** How far back it goes, s of the model's own time, and how often it is noted. */
const BACK = 12;
const EVERY = 1 / 30;

/**
 * What everything that can be followed has read lately, so that a graph chosen halfway already has its past. Nothing is drawn here: the
 * menu asks for the one the person chose.
 */
export function createTrail() {
  let follow: (Graphable & { read: () => number; points: [number, number][] })[] = [];
  let next = 0;
  return {
    /** Begins again on a world. */
    of(world: World, player: Player | null) {
      const was = new Map(follow.map((f) => [f.id, f.points]));
      follow = [];
      const add = (id: string, label: string, unit: string, read: () => number) => {
        const points = was.get(id) ?? [];
        // Started over: the clock went back, and what came before is another try.
        follow.push({ id, label, unit, read, points: points.length && points[points.length - 1][0] > world.time + EVERY ? [] : points });
      };
      for (const { joint: j } of world.plan.joints.slice(0, 40)) {
        if (j.kind === 'fixed') continue;
        const slides = j.kind === 'slider';
        add(`at:${j.id}`, `${slides ? 'Travel' : 'Angle'} of ${j.name}`, slides ? 'mm' : '°', () => (j.start ?? 0) + (world.joint(j.id) ?? 0));
        if (j.kind !== 'ball') add(`speed:${j.id}`, `Speed of ${j.name}`, slides ? 'mm/s' : 'rpm', () => (world.speed(j.id) ?? 0) / (slides ? 1 : 6));
      }
      for (const { name, read } of player ? [...player.machine.pressures(), ...player.acting.pressures()] : []) add(`bar:${name}`, `Pressure in ${name}`, 'bar', () => read() / 1e5);
      next = 0;
    },
    note(world: World) {
      const t = world.time;
      if (t < next && next - t <= EVERY) return;
      next = t + EVERY;
      for (const f of follow) {
        const v = f.read();
        if (!Number.isFinite(v)) continue;
        f.points.push([t, v]);
        while (f.points.length && f.points[0][0] < t - BACK) f.points.shift();
      }
    },
    choices: (): Graphable[] => follow.map(({ id, label, unit }) => ({ id, label, unit })),
    graph(id: string | null): Graph | null {
      const f = id && follow.find((x) => x.id === id || x.label.toLowerCase() === id.toLowerCase());
      return f ? { id: f.id, label: f.label, unit: f.unit, points: f.points.map(([t, v]) => [Number(t.toFixed(3)), Number(v.toPrecision(5))]) } : null;
    },
  };
}
