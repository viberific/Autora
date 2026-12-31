/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CircuitArgs } from '../core/circuitOps';
import { CIRCUIT_KINDS, KIND_IDS } from '../physics/circuit';
import type { Body3D, CircuitPart, Joint } from '../types';
import type { Control } from './piece';

type On = (id: string, fn: (v: unknown) => void) => void;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** The Circuit panel for one picked shape: what it is, what each of its ends goes to, and its numbers. */
export function circuitPanel(c: Control[], on: On, o: { body: Body3D; circuit: CircuitPart[]; joints: Joint[]; bodies: Body3D[]; onCircuit: (a: CircuitArgs) => void; says: (id: string) => string | null; troubles: string[] }) {
  const { body, circuit, onCircuit } = o;
  const it = circuit.find((p) => p.shape === body.id);
  c.push({ kind: 'choice', id: 'kind', label: 'In the circuit it is', value: it?.kind ?? '', options: [{ value: '', label: 'Nothing' }, ...KIND_IDS.map((k) => ({ value: k, label: CIRCUIT_KINDS[k].label, hint: CIRCUIT_KINDS[k].hint }))] });
  on('kind', (v) => {
    if (!v) { if (it) onCircuit({ remove: [it.id] }); return; }
    const kind = str(v);
    if (it) return onCircuit({ parts: [{ id: it.id, kind }] });
    const taken = new Set(circuit.map((p) => p.name));
    let name = body.name;
    for (let n = 2; taken.has(name); n++) name = `${body.name} ${n}`;
    // A motor turns what this shape is joined to, when there is one such joint.
    const near = o.joints.filter((j) => (j.kind === 'hinge' || j.kind === 'slider') && (j.a === body.id || j.b === body.id));
    onCircuit({ parts: [{ name, kind, shape: body.id, ...(kind === 'motor' && near.length === 1 ? { joint: near[0].id } : {}) }] });
  });
  if (!it) return;
  const spec = CIRCUIT_KINDS[it.kind];
  const now = o.says(it.id);
  if (now) c.push({ kind: 'note', text: now });
  const others = circuit.filter((p) => p !== it);
  spec.ends.forEach((end, k) => {
    // One line for every end there is to go to; ends that are joined already are one place.
    const seen = new Set<string>();
    const places = others.flatMap((p) => p.nets.map((net, i) => ({ net, label: `${p.name}: ${CIRCUIT_KINDS[p.kind].ends[i]}` }))).filter((x) => !seen.has(x.net) && seen.add(x.net));
    const joined = others.some((p) => p.nets.includes(it.nets[k]));
    c.push({ kind: 'choice', id: `end${k}`, label: `Its ${end} goes to`, value: joined ? it.nets[k] : '', options: [{ value: '', label: 'Nothing yet' }, ...places.map((x) => ({ value: x.net, label: x.label }))] });
    on(`end${k}`, (v) => { const nets = [...it.nets]; nets[k] = str(v) || `${it.id}.${k}`; onCircuit({ parts: [{ id: it.id, nets }] }); });
  });
  if (it.kind === 'motor') {
    const turnable = o.joints.filter((j) => j.kind === 'hinge' || j.kind === 'slider');
    c.push({ kind: 'choice', id: 'joint', label: 'It turns', value: it.joint ?? '', options: [{ value: '', label: 'Nothing' }, ...turnable.map((j) => ({ value: j.id, label: j.name }))] });
    on('joint', (v) => onCircuit({ parts: [{ id: it.id, joint: str(v) || null }] }));
  }
  if (it.kind === 'switch') {
    c.push({ kind: 'toggle', id: 'on', label: 'On to start with', value: !!it.on });
    on('on', (v) => onCircuit({ parts: [{ id: it.id, on: !!v }] }));
  }
  const slides = it.joint && o.joints.find((j) => j.id === it.joint)?.kind === 'slider';
  for (const [key, v] of Object.entries(spec.values)) {
    const unit = it.kind !== 'motor' ? v.unit : key === 'speed' ? (slides ? 'mm/s' : 'rpm') : key === 'strength' ? (slides ? 'N' : 'N·m') : v.unit;
    c.push({ kind: 'number', id: `v:${key}`, label: v.label, value: it.values?.[key] ?? v.usual, min: v.min, max: v.max, ...(unit ? { unit } : {}) });
    on(`v:${key}`, (x) => { const n = Number(x); if (x !== '' && Number.isFinite(n)) onCircuit({ parts: [{ id: it.id, values: { [key]: Math.min(v.max, Math.max(v.min, n)) } }] }); });
  }
  for (const text of o.troubles.slice(0, 3)) c.push({ kind: 'note', text });
}
