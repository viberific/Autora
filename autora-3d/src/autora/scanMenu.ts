/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PhysicsArgs } from '../core/physicsOps';
import { COOLING, heated, type WarmPart } from '../physics/warm';
import { TOP, graphics } from '../components/quality';
import type { Body3D } from '../types';
import type { Control, PieceEntry } from './piece';
import type { ScanState } from './useScan';

/** View's Graphics: left to the view, or a step picked by hand. */
export function graphicsPanel(panel: ScanMenu['panel']) {
  panel('graphics', 'Graphics', (l, on) => {
    const { auto, step } = graphics.get();
    l.push({ kind: 'toggle', id: 'auto', label: 'Auto', value: auto, hint: 'As fine as this computer keeps up with. Every shape is always shown' });
    on('auto', (v) => graphics.choose(v ? null : graphics.get().step));
    l.push({ kind: 'slider', id: 'step', label: auto ? 'Now at' : 'Detail', value: step, min: 1, max: TOP, step: 1 });
    on('step', (v) => graphics.choose(num(v, step)));
  });
}

type On = (id: string, fn: (v: unknown) => void) => void;
export interface ScanMenu {
  entry: (group: string, id: string, label: string, act: () => void, extra?: Partial<PieceEntry>) => void;
  panel: (id: string, label: string, build: (c: Control[], on: On) => void) => void;
  see: ScanState;
  bodies: Body3D[];
  picked: Body3D[];
  xray: boolean;
  onXray: () => void;
  onPhysical: (args: PhysicsArgs) => void;
  /** Heat from the circuit, W by shape. */
  extra: Map<string, number> | undefined;
}

const num = (v: unknown, or: number) => (v === '' || v === null || !Number.isFinite(Number(v)) ? or : Number(v));
const c = (v: number) => `${Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v).toLocaleString()} °C`;
const watts = (v: number) => (Math.abs(v) < 1 ? `${Math.round(v * 1000)} mW` : Math.abs(v) >= 1000 ? `${Number((v / 1000).toPrecision(3))} kW` : `${Number(v.toPrecision(3))} W`);
export const partText = (p: WarmPart) => `${p.hottest - p.coolest < 1 ? c(p.hottest) : `${c(p.coolest)} to ${c(p.hottest)}`}${p.says ? ` · ${p.says}` : ''}`;
const AFTERS: [number, string][] = [[0, 'Settled'], [10, '10 s'], [60, '1 min'], [600, '10 min'], [3600, '1 hour']];

/** View's X-ray and Heat map, and the panels each brings while it is on. */
export function scanMenu({ entry, panel, see, bodies, picked, xray, onXray, onPhysical, extra }: ScanMenu) {
  const { scan, warm } = see;
  if (!bodies.some((b) => b.visible)) return;
  const pick = (kind: 'xray' | 'heat') => () => {
    if (xray) onXray();
    see.onScan({ kind: scan.kind === kind ? null : kind });
  };
  entry('View', 'scan:xray', scan.kind === 'xray' ? 'X-ray: on' : 'X-ray', pick('xray'), { on: scan.kind === 'xray' });
  entry('View', 'scan:heat', scan.kind === 'heat' ? 'Heat map: on' : 'Heat map', pick('heat'), { on: scan.kind === 'heat' });
  if (scan.kind === 'xray') panel('scan', 'X-ray', (l, on) => {
    l.push({ kind: 'choice', id: 'inks', label: 'Drawn', value: scan.inks, options: [{ value: 'film', label: 'As film', hint: 'The thicker and heavier, the brighter' }, { value: 'kinds', label: 'By material', hint: 'As at an airport: plastic and wood orange, light metal and glass green, heavy metal blue' }] });
    on('inks', (v) => see.onScan({ inks: v === 'kinds' ? 'kinds' : 'film' }));
    l.push({ kind: 'slider', id: 'exposure', label: 'Strength', value: scan.exposure, min: 0.1, max: 6, step: 0.05 });
    on('exposure', (v) => see.onScan({ exposure: num(v, 1) }));
  });
  const one = picked.length === 1 ? picked[0] : null;
  const own = one?.physical;
  if (scan.kind === 'heat' || (one && (own?.heat || own?.heldC !== undefined))) panel('heat', 'Heat', (l, on) => {
    if (one) {
      const ids = [one.id];
      const p = warm?.parts.find((x) => x.id === one.id);
      l.push({ kind: 'heading', text: p ? `${one.name}: ${partText(p)}` : one.name });
      l.push({ kind: 'number', id: 'heat', label: 'Makes heat', value: own?.heat ?? 0, unit: 'W' });
      on('heat', (v) => onPhysical({ ids, heat: num(v, 0) || null }));
      l.push({ kind: 'toggle', id: 'held', label: 'Kept at a temperature', value: own?.heldC !== undefined, hint: 'A hot plate, or cooling water behind it' });
      on('held', (v) => onPhysical({ ids, heldC: v ? 80 : null }));
      if (own?.heldC !== undefined) {
        l.push({ kind: 'number', id: 'heldC', label: 'Kept at', value: own.heldC, unit: '°C' });
        on('heldC', (v) => onPhysical({ ids, heldC: num(v, own.heldC!) }));
      }
      l.push({ kind: 'choice', id: 'cooling', label: 'Cooled by', value: own?.cooling ?? 'still', options: Object.entries(COOLING).map(([value, x]) => ({ value, label: x.label, hint: x.hint })) });
      on('cooling', (v) => onPhysical({ ids, cooling: v as keyof typeof COOLING }));
    } else if (!heated(bodies, extra)) l.push({ kind: 'note', text: 'Nothing here makes heat yet. Pick a part, then give it watts or a temperature.' });
    if (scan.kind !== 'heat') return;
    l.push({ kind: 'choice', id: 'after', label: 'After', value: String(see.warmth.after ?? 0), options: AFTERS.map(([v, label]) => ({ value: String(v), label })) });
    on('after', (v) => see.onWarmth({ after: num(v, 0) || null }));
    l.push({ kind: 'slider', id: 'air', label: 'The air', value: see.warmth.ambientC, min: -40, max: 60, step: 1, unit: '°C' });
    on('air', (v) => see.onWarmth({ ambientC: num(v, 20) }));
    if (see.trouble) l.push({ kind: 'note', text: see.trouble });
    else if (!warm) l.push({ kind: 'note', text: 'Working it out' });
    else {
      const hot = [...warm.parts].sort((a, b) => b.hottest - a.hottest);
      const bad = hot.filter((p) => p.says);
      l.push({ kind: 'note', text: `${hot[0].name} is the hottest, ${c(hot[0].hottest)}. ${warm.makes ? `${watts(warm.makes)} goes in, ${watts(warm.sheds)} goes off into the air.` : ''}${bad.length ? ` ${bad.slice(0, 3).map((p) => `${p.name} ${p.says}`).join('. ')}.` : ''}` });
    }
  });
}
