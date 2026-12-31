/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { fail } from '../core/errors';
import { circuitTroubles } from '../core/circuitOps';
import { Circuit, valueOf, wireUp } from './circuit';
import { fig, long, partSays, unit } from './circuitSays';
import { planOf } from './plan';
import { World, initPhysics } from './world';

export interface CircuitRunArgs {
  /** How long it is left on, s. */
  seconds?: number;
  /** Switches put on or off for this run. */
  switches?: Record<string, boolean>;
}

/** What a circuit did, for whoever asked: every part's volts, amps and watts, how long the battery lasts, and what is wrong. */
export function circuitReport(c: Circuit, joints: Doc['joints']) {
  const slides = (id?: string) => joints?.find((j) => j.id === id)?.kind === 'slider';
  return {
    parts: Object.fromEntries(c.parts.map((s) => [s.part.name, `${partSays(s, slides(s.part.joint))}${s.part.kind === 'switch' ? (c.isOn(s.part.id) ? ' (on)' : ' (off)') : ''}${s.heat > 0.05 ? `, ${unit(s.heat, 'W')} of heat` : ''}${s.peakAmps > 1.5 * Math.abs(s.amps) && s.peakAmps > 0.001 ? `; ${unit(s.peakAmps, 'A')} at its most` : ''}`])),
    ...(() => {
      const lasts = c.parts.flatMap((s) => {
        if (s.part.kind !== 'battery') return [];
        const amps = -s.joules / Math.max(1e-9, c.time) / Math.max(0.01, valueOf(s.part, 'volts'));
        return amps > 1e-6 ? [`${s.part.name} lasts about ${long((valueOf(s.part, 'ampHours') * (s.charge ?? 1)) / amps)} like this`] : [];
      });
      return lasts.length ? { lasts } : {};
    })(),
    ...(c.notes.length ? { wrong: c.notes } : {}),
  };
}

/** Switches the circuit on for a while: with its motors turning what they turn, if they turn anything. */
export async function runCircuit(doc: Doc, a: CircuitRunArgs) {
  const parts = doc.circuit?.length ? doc.circuit : fail('The model has no circuit.', 'circuit_set makes one.');
  const seconds = Number(a.seconds ?? 2);
  if (!(seconds > 0 && seconds <= 20)) return fail('seconds must be from 0.1 to 20.');
  const moves = parts.some((p) => p.kind === 'motor' && p.joint);
  const set = (c: Circuit) => {
    for (const [name, on] of Object.entries(a.switches ?? {})) {
      const s = parts.find((p) => p.kind === 'switch' && (p.name === name || p.id === name)) ?? fail(`No switch "${name}".`, `Switches: ${parts.filter((p) => p.kind === 'switch').map((p) => p.name).join(', ') || 'none'}`);
      c.toggle(s.id, !!on);
    }
    return c;
  };
  let c: Circuit;
  let broke = false;
  if (!moves) {
    c = set(new Circuit(parts));
    while (c.time < seconds) c.step(Math.min(0.005, seconds / 200));
  } else {
    await initPhysics();
    const world = new World(planOf(doc), {});
    try {
      c = set(wireUp(world, parts, doc.joints)!);
      let pause = Date.now();
      while (world.time < seconds && !world.broke) {
        world.advance(0.02);
        if (Date.now() - pause > 12) { await new Promise((go) => setTimeout(go, 0)); pause = Date.now(); }
      }
      broke = world.broke;
    } finally {
      world.dispose();
    }
  }
  const troubles = circuitTroubles(parts);
  return {
    seconds: fig(c.time),
    ...circuitReport(c, doc.joints),
    ...(troubles.length ? { troubles } : {}),
    ...(broke ? { broke: 'The machine flew apart: a motor is far too strong for what it turns.' } : {}),
    estimate: 'Worked out from Ohm\'s and Kirchhoff\'s laws with ordinary figures for each part. Radio, noise and mains wiring are not in it; anything on the mains is for an electrician.',
  };
}
