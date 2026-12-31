/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { settled, type PartState } from './circuit';

export const fig = (v: number, n = 3) => Number(v.toPrecision(n));
export const unit = (v: number, u: string) => (Math.abs(v) < 1e-7 ? `0 ${u}` : Math.abs(v) < 0.001 ? `${fig(v * 1e6)} µ${u}` : Math.abs(v) < 1 ? `${fig(v * 1000)} m${u}` : `${fig(v)} ${u}`);
export const long = (hours: number) => (hours > 48 ? `${fig(hours / 24)} days` : hours >= 1 ? `${fig(hours)} hours` : hours * 60 >= 1 ? `${fig(hours * 60)} minutes` : `${fig(hours * 3600)} seconds`);

/** What one part does now, in words. */
export function partSays(s: PartState, slides = false): string {
  if (s.dead) return s.dead;
  const { part } = s;
  const flow = `${unit(Math.abs(s.volts), 'V')}, ${unit(Math.abs(s.amps), 'A')}`;
  if (part.kind === 'battery') return `gives ${unit(-s.amps, 'A')} at ${unit(s.volts, 'V')}`;
  if (part.kind === 'lamp' || part.kind === 'led') return `${flow}; ${s.lit < 0.02 ? 'dark' : s.lit < 0.35 ? 'dim' : s.lit < 1.3 ? 'lit' : 'too bright'} (${Math.round(s.lit * 100)}% of what it is made for)`;
  if (part.kind === 'motor') return `${flow}; ${slides ? `${fig(s.speed ?? 0)} mm/s, ${fig(s.effort ?? 0)} N` : `${fig((s.speed ?? 0) / 6)} rpm, ${fig(s.effort ?? 0)} N·m`}`;
  return `${flow}, ${unit(Math.abs(s.watts), 'W')}`;
}

const told = new WeakMap<object, Map<string, string>>();
/** What each part does with the circuit left as it is drawn and nothing in the way of its motors, by id. */
export function circuitSays(doc: Pick<Doc, 'circuit' | 'joints'>): Map<string, string> {
  if (!doc.circuit?.length) return new Map();
  let says = told.get(doc.circuit);
  if (!says) {
    says = new Map(settled(doc.circuit, doc.joints).parts.map((s) => [s.part.id, partSays(s, doc.joints?.find((j) => j.id === s.part.joint)?.kind === 'slider')]));
    told.set(doc.circuit, says);
  }
  return says;
}
