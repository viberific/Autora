/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CIRCUIT_KINDS, KIND_IDS, valueOf } from '../physics/circuit';
import type { CircuitPart } from '../types';
import { fail } from './errors';
import type { Doc, IdGen } from './doc';
import { need, type OpResult } from './ops';

/** The electric circuit of a model: what is a battery, a lamp, a motor, and which ends are joined. */
export interface CircuitPartArgs {
  id?: string;
  name?: string;
  kind?: string;
  /** The net of each end, in the order of its kind; or by what the end is called. */
  nets?: string[] | Record<string, string>;
  values?: Record<string, number | null>;
  on?: boolean;
  shape?: string | null;
  joint?: string | null;
}
export interface CircuitArgs { parts?: CircuitPartArgs[]; remove?: string[]; clear?: boolean }

const find = (all: CircuitPart[], key: unknown) => all.find((p) => p.id === key) ?? all.find((p) => p.name === key) ?? all.find((p) => p.name.toLowerCase() === String(key).toLowerCase());
const kindNamed = (v: unknown) => KIND_IDS.find((k) => k === String(v).toLowerCase()) ?? fail(`No circuit part "${String(v)}".`, `Kinds: ${KIND_IDS.join(', ')}`);

/** What is not right about how it is joined up: ends left hanging, nothing to push it, the ends of a supply on one net. */
export function circuitTroubles(all: CircuitPart[]): string[] {
  const out: string[] = [];
  const uses = new Map<string, number>();
  for (const p of all) for (const n of p.nets) uses.set(n, (uses.get(n) ?? 0) + 1);
  for (const p of all) {
    const { ends } = CIRCUIT_KINDS[p.kind];
    p.nets.forEach((n, k) => { if (uses.get(n) === 1) out.push(`${p.name}: its ${ends[k]} goes nowhere.`); });
    if ((p.kind === 'battery' || p.kind === 'supply') && p.nets[0] === p.nets[1]) out.push(`${p.name}: both its ends are on "${p.nets[0]}": a dead short.`);
    if (p.kind === 'motor' && !p.joint) out.push(`${p.name} turns nothing: give it the joint it drives.`);
  }
  if (all.length && !all.some((p) => p.kind === 'battery' || p.kind === 'supply' || p.kind === 'pulses')) out.push('Nothing pushes any current: it needs a battery or a supply.');
  return out;
}

const viewOf = (doc: Doc, p: CircuitPart) => ({
  id: p.id, name: p.name, kind: p.kind,
  nets: Object.fromEntries(p.nets.map((n, k) => [CIRCUIT_KINDS[p.kind].ends[k], n])),
  values: Object.fromEntries(Object.entries(CIRCUIT_KINDS[p.kind].values).map(([k, v]) => [k, `${valueOf(p, k)}${v.unit ? ` ${v.unit}` : ''}`])),
  ...(p.kind === 'switch' ? { on: !!p.on } : {}),
  ...(p.shape ? { shape: `${p.shape} (${doc.bodies.find((b) => b.id === p.shape)?.name ?? '?'})` } : {}),
  ...(p.joint ? { joint: `${p.joint} (${doc.joints?.find((j) => j.id === p.joint)?.name ?? '?'})` } : {}),
});

export function circuitGet(doc: Doc) {
  const all = doc.circuit ?? [];
  const troubles = circuitTroubles(all);
  return { parts: all.map((p) => viewOf(doc, p)), ...(troubles.length ? { troubles } : {}), kinds: Object.fromEntries(KIND_IDS.map((k) => [k, `ends: ${CIRCUIT_KINDS[k].ends.join(', ')}; values: ${Object.entries(CIRCUIT_KINDS[k].values).map(([n, v]) => `${n}${v.unit ? ` (${v.unit})` : ''} ${v.usual}`).join(', ')}`])) };
}

/** Adds circuit parts, changes ones that are there (by id or name), or takes them out. */
export function setCircuit(doc: Doc, ids: IdGen, a: CircuitArgs): OpResult<{ parts: ReturnType<typeof viewOf>[]; removed?: string[]; troubles?: string[] }> {
  let all = a.clear ? [] : [...(doc.circuit ?? [])];
  const removed: string[] = [];
  for (const key of a.remove ?? []) {
    const p = find(all, key) ?? fail(`No circuit part "${key}".`, `Parts: ${all.map((x) => x.name).join(', ') || 'none'}`);
    all = all.filter((x) => x !== p);
    removed.push(p.name);
  }
  if (!a.clear && !removed.length && !a.parts?.length) return fail('Say what to add, change or remove: parts, remove or clear.');
  const touched: string[] = [];
  for (const g of a.parts ?? []) {
    if (!g || typeof g !== 'object') return fail('Each part is an object: { name, kind, nets, values }.');
    const old = g.id !== undefined ? find(all, g.id) ?? fail(`No circuit part "${g.id}".`) : g.name !== undefined ? find(all, g.name) : undefined;
    const kind = g.kind !== undefined ? kindNamed(g.kind) : old?.kind ?? fail(`${g.name ?? 'The new part'} needs a kind.`, `Kinds: ${KIND_IDS.join(', ')}`);
    const spec = CIRCUIT_KINDS[kind];
    const same = old && old.kind === kind;
    const taken = new Set(all.filter((x) => x !== old).map((x) => x.name));
    let name = g.name?.trim() || old?.name || spec.label;
    if (!g.name && !old) for (let n = 2; taken.has(name); n++) name = `${spec.label} ${n}`;
    if (taken.has(name)) return fail(`Two circuit parts cannot both be called "${name}".`);
    const id = old?.id ?? ids('circuit');
    // An end nobody joined to anything has a net to itself.
    let nets = same ? [...old.nets] : spec.ends.map((_, k) => old?.nets[k] ?? `${id}.${k}`);
    if (Array.isArray(g.nets)) {
      if (g.nets.length !== spec.ends.length) return fail(`${name}: nets needs ${spec.ends.length} names, for its ${spec.ends.join(', ')}.`);
      nets = g.nets.map(String);
    } else if (g.nets) for (const [end, net] of Object.entries(g.nets)) {
      const k = spec.ends.indexOf(end);
      if (k < 0) return fail(`${name} has no end "${end}".`, `Its ends: ${spec.ends.join(', ')}`);
      nets[k] = String(net);
    }
    if (nets.some((n) => !n.trim())) return fail(`${name}: a net needs a name.`);
    const values: Record<string, number> = same ? { ...old.values } : {};
    for (const [key, raw] of Object.entries(g.values ?? {})) {
      const v = spec.values[key] ?? fail(`${name}: a ${spec.label.toLowerCase()} has no "${key}".`, `Its values: ${Object.keys(spec.values).join(', ') || 'none'}`);
      if (raw === null) { delete values[key]; continue; }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < v.min || n > v.max) return fail(`${name}: ${key} must be from ${v.min} to ${v.max}${v.unit ? ` ${v.unit}` : ''}.`);
      values[key] = n;
    }
    let joint = g.joint === null ? undefined : g.joint === undefined ? (kind === 'motor' ? old?.joint : undefined) : (doc.joints?.find((j) => j.id === g.joint) ?? doc.joints?.find((j) => j.name === g.joint) ?? fail(`${name}: no joint "${g.joint}".`, `Joints: ${(doc.joints ?? []).map((j) => `${j.id} (${j.name})`).join(', ') || 'none'}`)).id;
    if (kind !== 'motor') { if (g.joint) return fail('Only a motor turns a joint.'); joint = undefined; }
    const turned = joint ? doc.joints!.find((j) => j.id === joint)! : null;
    if (turned && turned.kind !== 'hinge' && turned.kind !== 'slider') return fail(`${name}: only a hinge or a slider can be driven.`);
    // What the joint's own motor was set to is what this one does, until it is told otherwise.
    if (turned && joint !== old?.joint && turned.motor) { values.speed ??= Math.abs(turned.motor.speed) || 60; values.strength ??= turned.motor.strength; }
    const shape = g.shape === null ? undefined : g.shape !== undefined ? shapeOf(doc, g.shape, name) : old?.shape ?? turned?.b ?? turned?.a ?? undefined;
    const next: CircuitPart = { id, name, kind, nets, ...(Object.keys(values).length ? { values } : {}), ...(spec.switches && (g.on ?? old?.on) ? { on: true } : {}), ...(shape ? { shape } : {}), ...(joint ? { joint } : {}) };
    all = old ? all.map((x) => (x === old ? next : x)) : [...all, next];
    touched.push(id);
  }
  if (all.length > 200) return fail('A circuit takes up to 200 parts.');
  const { circuit: _was, ...rest } = doc;
  const doc2: Doc = all.length ? { ...rest, circuit: all } : rest;
  const troubles = circuitTroubles(all);
  return { doc: doc2, result: { parts: all.filter((p) => touched.includes(p.id)).map((p) => viewOf(doc2, p)), ...(removed.length ? { removed } : {}), ...(troubles.length ? { troubles } : {}) } };
}

function shapeOf(doc: Doc, key: string, name: string): string {
  const g = doc.groups.find((x) => x.id === key || x.name === key);
  if (g) return doc.bodies.find((b) => g.bodyIds.includes(b.id))?.id ?? fail(`${name}: the group is empty.`);
  return (doc.bodies.find((b) => b.id === key) ?? doc.bodies.find((b) => b.name === key) ?? need(doc, key)).id;
}

/** The circuit after shapes and joints went: what was one of them stays in the circuit, without it. */
export function followCircuit(circuit: CircuitPart[] | undefined, doc: Pick<Doc, 'bodies' | 'joints'>): CircuitPart[] | undefined {
  if (!circuit?.length) return circuit;
  const shapes = new Set(doc.bodies.map((b) => b.id));
  const joints = new Set((doc.joints ?? []).map((j) => j.id));
  let changed = false;
  const out = circuit.map((p) => {
    if ((!p.shape || shapes.has(p.shape)) && (!p.joint || joints.has(p.joint))) return p;
    changed = true;
    const { shape, joint, ...rest } = p;
    return { ...rest, ...(shape && shapes.has(shape) ? { shape } : {}), ...(joint && joints.has(joint) ? { joint } : {}) };
  });
  return changed ? out : circuit;
}

export const isCircuitPart = (raw: unknown): raw is CircuitPart => {
  const p = raw as Partial<CircuitPart> | null;
  return !!p && typeof p.id === 'string' && typeof p.name === 'string' && !!p.kind && p.kind in CIRCUIT_KINDS && Array.isArray(p.nets) && p.nets.length === CIRCUIT_KINDS[p.kind].ends.length && p.nets.every((n) => typeof n === 'string');
};
