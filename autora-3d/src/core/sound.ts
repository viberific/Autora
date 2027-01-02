/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Body3D, LibraryItem, MATERIAL_PRESETS, Point2D, RepeatLink, Rig, ShapeGroup } from '../types';
import type { Doc } from './doc';
import { AgentError } from './errors';

/**
 * What goes into the model is checked here, in three places: what a tool is called with (`soundArgs`), what it made
 * (`soundChange`), and what a file holds (`soundBodies` and the rest). One bad value kept in a model (a name that is a list, a
 * corner at 1e308) breaks every export, picture and save after it, far from where it came in.
 */

/** The furthest anything may be from the middle, and the biggest, mm: a kilometre. Past it the solid engine has no precision left. */
const FAR = 1e6;

// ---- What a tool is called with ------------------------------------------------------------------

type Schema = { type?: string | string[]; enum?: unknown[]; oneOf?: Schema[]; anyOf?: Schema[]; properties?: Record<string, Schema>; items?: Schema };

const WORDS: Record<string, string> = { number: 'a number', integer: 'a whole number', string: 'a text', boolean: 'true or false', array: 'a list', object: 'an object', null: 'null' };
const kindOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** A value as its schema wants it, where it only came in another dress ("40" for 40); `undefined` when it cannot be. */
function dressed(v: unknown, types: string[]): unknown {
  for (const t of types) {
    if (t === 'integer' ? typeof v === 'number' && Number.isFinite(v) : t === kindOf(v)) return typeof v === 'number' && !Number.isFinite(v) ? undefined : v;
  }
  if ((types.includes('number') || types.includes('integer')) && typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v);
  if (types.includes('string') && typeof v === 'number' && Number.isFinite(v)) return String(v);
  // A list or an object written out as text, and one thing where a list of them goes.
  const list = types.includes('array');
  if (typeof v === 'string' && ((list && /^\s*\[/.test(v)) || (types.includes('object') && /^\s*\{/.test(v)))) {
    try { return dressed(JSON.parse(v), types); } catch { return undefined; }
  }
  if (list && ((typeof v === 'string' && v.trim()) || kindOf(v) === 'object')) return [v];
  if (types.includes('boolean') && (v === 'true' || v === 'false')) return v === 'true';
  return undefined;
}

function fitted(v: unknown, s: Schema, at: string): unknown {
  const ways = s.oneOf ?? s.anyOf;
  if (ways) {
    for (const way of ways) {
      try { return fitted(v, way, at); } catch { /* another way of saying it may fit */ }
    }
    // The tool itself knows better words for what it wants here; only what no tool can read is stopped.
    if (typeof v === 'number' && !Number.isFinite(v)) throw new AgentError(`${at} must be a real number.`);
    return v;
  }
  const types = s.type === undefined ? [] : Array.isArray(s.type) ? s.type : [s.type];
  if (!types.length) return v;
  const got = dressed(v, types);
  if (got === undefined) throw new AgentError(`${at} must be ${types.map((t) => WORDS[t] ?? t).join(' or ')}, got ${typeof v === 'number' ? String(v) : (JSON.stringify(v) ?? 'nothing').slice(0, 60)}.`);
  if (Array.isArray(got) && s.items) return got.map((x, i) => fitted(x, s.items!, `${at}[${i}]`));
  if (got && typeof got === 'object' && !Array.isArray(got) && s.properties) return fittedObject(got as Record<string, unknown>, s.properties, at);
  return got;
}

function fittedObject(given: Record<string, unknown>, properties: Record<string, Schema>, at = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(given)) {
    const s = Object.hasOwn(properties, key) ? properties[key] : undefined;
    if (!s) { out[key] = v; continue; }
    // Some callers send null for everything they leave out.
    if (v === undefined || (v === null && !takesNull(s))) continue;
    out[key] = fitted(v, s, at ? `${at}.${key}` : key);
  }
  return out;
}

const takesNull = (s: Schema): boolean => (Array.isArray(s.type) ? s.type.includes('null') : s.type === 'null' || (s.type === undefined && !(s.oneOf ?? s.anyOf))) || (s.oneOf ?? s.anyOf ?? []).some(takesNull);

/** A call's arguments as the tool's own schema has them, or an AgentError that says which one is wrong. What the schema does not name is left as it is. */
export function soundArgs(schema: unknown, args: unknown): Record<string, unknown> {
  const given = args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  return fittedObject(given, (schema as Schema).properties ?? {});
}

// ---- What a tool made ------------------------------------------------------------------------------

const near = (n: unknown): n is number => typeof n === 'number' && Math.abs(n) <= FAR;
const ring = (r: unknown): r is Point2D[] => Array.isArray(r) && r.length >= 3 && r.every((p) => p && near(p.x) && near(p.y));
const nears = (r: unknown): r is number[] => {
  if (!Array.isArray(r)) return false;
  for (const n of r) if (!near(n)) return false;
  return true;
};

/** Whether a shape's numbers can be drawn. */
function drawable(b: Body3D): boolean {
  return ring(b.points) && near(b.extrusionHeight) && b.extrusionHeight > 0 && near(b.elevation ?? 0) && (!b.mesh || soundMesh(b.mesh));
}

const soundMesh = (m: NonNullable<Body3D['mesh']>): boolean =>
  nears(m.positions) && Array.isArray(m.indices) && m.positions.length >= 9 && m.positions.length % 3 === 0 && m.indices.length >= 3 && m.indices.length % 3 === 0 &&
  m.indices.every((i) => Number.isInteger(i) && i >= 0 && i * 3 < m.positions.length);

/** Refuses a change that made a shape nobody could draw, so nothing of it is kept. Only shapes that changed are looked at. */
export function soundChange(before: Doc, after: Doc): void {
  const was = new Set(before.bodies);
  const bad = after.bodies.find((b) => !was.has(b) && !drawable(b));
  if (bad) throw new AgentError(`That would leave "${bad.name}" with no size, or further than ${FAR / 1e6} km from the middle, so nothing was changed.`, 'Give sizes and places in millimetres.');
}

// ---- What a file holds -----------------------------------------------------------------------------

const MATERIALS = new Set<string>(MATERIAL_PRESETS.map((p) => p.id));
const text = (v: unknown, or: string) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : or);
const things = <T>(v: unknown): T[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** A shape from a file with what was wrong in it put right; null when there is no shape in it. The same object when it was fine. */
function soundBody(raw: unknown): Body3D | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Body3D;
  if (!drawable(b)) return null;
  const fix: Partial<Body3D> = {};
  if (typeof b.name !== 'string') fix.name = text(b.name, 'Shape');
  if (typeof b.color !== 'string') fix.color = '#6f7a93';
  if (!MATERIALS.has(b.materialType)) fix.materialType = 'matte';
  if (typeof b.visible !== 'boolean') fix.visible = true;
  if (b.basePoints !== undefined && !ring(b.basePoints)) { fix.basePoints = undefined; fix.cornerRadii = undefined; }
  if (b.cornerRadii !== undefined && !nears(b.cornerRadii)) fix.cornerRadii = undefined;
  if (b.holes !== undefined && !(Array.isArray(b.holes) && b.holes.every(ring))) { fix.holes = Array.isArray(b.holes) ? (b.holes as unknown[]).filter(ring) : undefined; fix.holeBases = undefined; fix.holeRadii = undefined; }
  if (b.holeBases !== undefined && !(Array.isArray(b.holeBases) && b.holeBases.every(ring))) { fix.holeBases = undefined; fix.holeRadii = undefined; }
  if (b.holeRadii !== undefined && !(Array.isArray(b.holeRadii) && b.holeRadii.every(nears))) fix.holeRadii = undefined;
  for (const key of ['edgeBevels', 'cornerBevels', 'rounded'] as const) {
    const list = b[key];
    if (list !== undefined && !(Array.isArray(list) && list.every((e) => e && near(e.size)))) (fix as Record<string, unknown>)[key] = things<{ size: number }>(list).filter((e) => near(e.size));
  }
  if (b.frame !== undefined && !(b.frame && [b.frame.x, b.frame.y, b.frame.h, b.frame.angle].every(near))) fix.frame = undefined;
  for (const key of ['surface', 'hair', 'physical'] as const) if (b[key] !== undefined && (b[key] === null || typeof b[key] !== 'object')) fix[key] = undefined;
  return Object.keys(fix).length ? { ...b, ...fix } : b;
}

/** The shapes of a file that can be drawn, each with an id of its own. `lost` counts the ones that could not be. */
export function soundBodies(raw: unknown[]): { bodies: Body3D[]; lost: number } {
  const used = new Set<string>();
  const bodies: Body3D[] = [];
  for (const one of raw) {
    const b = soundBody(one);
    if (!b) continue;
    let id = text(b.id, '') || 'body';
    for (let n = 2; used.has(id); n++) id = `${text(b.id, '') || 'body'}_${n}`;
    used.add(id);
    bodies.push(id === b.id ? b : { ...b, id });
  }
  return { bodies, lost: raw.length - bodies.length };
}

export const soundGroups = (raw: unknown): ShapeGroup[] =>
  things<ShapeGroup>(raw).filter((g) => typeof g.id === 'string').map((g) =>
    typeof g.name === 'string' && Array.isArray(g.bodyIds) ? g : { ...g, name: text(g.name, 'Group'), bodyIds: Array.isArray(g.bodyIds) ? g.bodyIds : [] });

const spot = (p: unknown): p is Point2D => !!p && near((p as Point2D).x) && near((p as Point2D).y);

export const soundRepeats = (raw: unknown): RepeatLink[] =>
  things<RepeatLink>(raw).filter((r) => typeof r.linkId === 'string' && typeof r.bodyId === 'string' && spot(r.start) && spot(r.end) && Number.isInteger(r.count) && r.count > 0 && r.count <= 1000);

export const soundLibrary = (raw: unknown): LibraryItem[] =>
  things<LibraryItem>(raw).filter((i) => typeof i.id === 'string' && Array.isArray(i.bodies)).map((i) => {
    const { bodies } = soundBodies(i.bodies);
    return bodies.length === i.bodies.length && bodies.every((b, n) => b === i.bodies[n]) && typeof i.name === 'string' && Array.isArray(i.groups) ? i : { ...i, name: text(i.name, 'Object'), bodies, groups: soundGroups(i.groups) };
  }).filter((i) => i.bodies.length);

const place3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(near);

export const isRig = (raw: unknown): raw is Rig => {
  const r = raw as Partial<Rig> | null;
  return !!r && typeof r === 'object' && Array.isArray(r.bones) && r.bones.every((b) => b && typeof b.id === 'string' && place3(b.head) && place3(b.tail));
};
