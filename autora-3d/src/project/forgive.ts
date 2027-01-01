/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MAKERS } from './makers';
import { DesignError, faults, said } from './fault';

/**
 * Reads design files the way they were meant. A design is written by a language model from a page of description, and a smaller one
 * gets the wording of a joint or the name of a file slightly wrong far more often than the engineering. Whatever can only mean one
 * thing is put into the design's own words here, and each time that is said, so the next file is written right; whatever could mean
 * two things, or would be left out without a word (a size a shape does not take), is refused with what is taken instead.
 *
 * Only the files just written go through it: what is saved is already in the design's own words.
 */

type Bag = Record<string, unknown>;
type Files = Record<string, string>;
const isBag = (v: unknown): v is Bag => !!v && typeof v === 'object' && !Array.isArray(v);
const listed = (v: unknown, key = 'name'): unknown[] => (Array.isArray(v) ? v : isBag(v) ? Object.entries(v).map(([name, x]) => (isBag(x) ? { [key]: name, ...x } : x)) : []);
const isNum = (v: unknown): v is number | string => typeof v === 'number' || typeof v === 'string';

/** JSON with what people put in it all the same: a code fence round it, comments, a comma before a bracket. */
export function looseJson(text: string): unknown {
  try { return JSON.parse(text); } catch (first) {
    let out = '';
    const t = text.trim().replace(/^```\w*\s*/, '').replace(/```$/, '');
    for (let i = 0; i < t.length; i++) {
      if (t[i] === '"') { const from = i; for (i++; i < t.length && t[i] !== '"'; i++) if (t[i] === '\\') i++; out += t.slice(from, i + 1); continue; }
      if (t.startsWith('//', i)) { while (i < t.length && t[i] !== '\n') i++; out += '\n'; continue; }
      if (t.startsWith('/*', i)) { const to = t.indexOf('*/', i + 2); i = to < 0 ? t.length : to + 1; continue; }
      if (t[i] === ',' && /^\s*(\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*[\]}]/.test(t.slice(i + 1))) continue;
      out += t[i];
    }
    try { return JSON.parse(out); } catch { throw first; }
  }
}

/** The name in a reference, given as the name itself or as something that has it: "shaft", { joint: "shaft", ratio: -2 }, { part: "rotor" }. */
function named(v: unknown): string | undefined {
  if (typeof v === 'string') return v.trim() || undefined;
  if (!isBag(v)) return undefined;
  if (typeof v.part === 'string' && typeof v.frame === 'string') return `${v.part}.${v.frame}`;
  for (const k of ['joint', 'part', 'name', 'on', 'file', 'id']) if (typeof v[k] === 'string' && v[k]) return v[k] as string;
  return undefined;
}

const point = (v: unknown): unknown => (isBag(v) && ['x', 'y', 'z'].some((k) => isNum(v[k])) ? [v.x ?? 0, v.y ?? 0, v.z ?? 0] : v);
/** "z", "-y", "along x", { x: 1 } or [0, 0, 1]. */
function direction(v: unknown): unknown {
  const m = typeof v === 'string' ? /^\s*(?:along\s+)?([+-]?)([xyz])(?:[ -]?axis)?\s*$/i.exec(v) : null;
  return m ? [0, 1, 2].map((k) => ('xyz'[k] === m[2].toLowerCase() ? (m[1] === '-' ? -1 : 1) : 0)) : point(v);
}
const word = (s: string) => s.trim().replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(?=[\d-])/, 'p_');
const alike = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** "3:1" is 3 / 1. */
const ratio = (v: unknown) => (typeof v === 'string' && /^\s*-?[\d.]+\s*:\s*-?[\d.]+\s*$/.test(v) ? v.replace(':', '/') : v);

const JOINTS: Record<string, string> = {};
for (const [kind, others] of Object.entries({
  revolute: 'hinge pin rotary rotational rotating rotation turning swivel pivot axle shaft continuous bearing spin', slider: 'prismatic linear sliding slide translation translational rail', ball: 'spherical socket ballsocket ballandsocket ballsocketjoint', fixed: 'rigid weld welded bolt bolted glued static locked attached mounted', free: 'floating loose none',
})) for (const o of [kind, ...others.split(' ')]) JOINTS[o] = kind;
const STOCK: Record<string, string> = { box: 'box', cube: 'box', block: 'box', cuboid: 'box', rect: 'box', plate: 'box', roundedbox: 'roundedBox', sphere: 'sphere', cylinder: 'cylinder', cyl: 'cylinder', disc: 'cylinder', disk: 'cylinder', triangle: 'triangle', wedge: 'wedge', pentagon: 'pentagon', hexagon: 'hexagon', octagon: 'octagon', star: 'star' };
const STOCK_TAKES = 'kind, name, x, y (its middle), elevation or z (its underside), width (along x, or across when round), depth (along y), height, axis ("x" or "y": lying down, height its length and z its middle), turn, color, material';
const MAKES: Record<string, string> = { ...Object.fromEntries(Object.keys(MAKERS).map((k) => [k, k])), shaft: 'rod', extrude: 'outline', extrusion: 'outline', polygon: 'outline', profile: 'outline', lathe: 'turned', revolve: 'turned', revolved: 'turned', screw: 'bolt' };
/** What each kind of thing takes; anything else in it is told, never left out without a word. */
const TAKES = {
  use: 'name part at turn',
  joint: 'name kind a b point axis limit at rest sameWay free follows ratio close mate offset motor spring resist bearing',
  part: 'part material color madeBy params shapes bodies groups features frames checks mass com fixed friction bounce pressure qty bought designation format title notes',
  scene: 'title duration expect inputs actors steps engine loads chambers forces outside step camera hands radio',
} as const;
/** Words of the writer's own, which nothing reads and nobody misses. */
const REMARK = /^(_.*|notes?|comments?|about|description|desc|title|label|why|purpose|role|function|\$schema)$/i;

export interface Forgiven { files: Files; read: string[]; /** Parts the assembly uses that nobody has drawn yet. */ made: string[] }

export function forgive(all: Files, given: string[]): Forgiven {
  const files = { ...all };
  const read: string[] = [];
  const made: string[] = [];
  const wrong = faults();
  const tell = (line: string) => { if (!read.includes(line)) read.push(line); };
  const open = (path: string): Bag | null => {
    if (files[path] === undefined) return null;
    let v: unknown;
    try { v = looseJson(files[path]); } catch (e) { wrong.try(() => { throw new DesignError(`${path}: not valid JSON (${e instanceof Error ? e.message : String(e)}).`); }); return null; }
    if (!isBag(v)) { wrong.try(() => { throw new DesignError(`${path}: a file is an object { ... }, not ${said(v)}.`); }); return null; }
    return v;
  };
  const save = (path: string, v: Bag) => { files[path] = `${JSON.stringify(v, null, 2)}\n`; };
  /** The first of `from` that is there becomes `to`. */
  const call = (o: Bag, where: string, to: string, ...from: string[]) => {
    if (o[to] !== undefined) return;
    const k = from.find((f) => o[f] !== undefined);
    if (!k) return;
    o[to] = o[k];
    delete o[k];
    tell(`${where}: "${k}" is written "${to}".`);
  };
  const extra = (o: Bag, where: string, kind: keyof typeof TAKES) => {
    const takes: string[] = TAKES[kind].split(' ');
    const odd = Object.keys(o).filter((k) => !takes.includes(k) && !REMARK.test(k));
    if (odd.length) tell(`${where}: ${odd.map((k) => `"${k}"`).join(', ')} ${odd.length > 1 ? 'are' : 'is'} not read. It takes ${takes.join(', ')}.`);
  };

  // --- which file is which ---------------------------------------------------------------------------------
  for (const path of given) {
    if (files[path] === undefined || !path.endsWith('.json') || /\.(asm|tab|test)\.json$/.test(path) || path === 'design.json') continue;
    const v = open(path);
    if (!v) continue;
    const to = Array.isArray(v.scenes) ? '.tab.json' : Array.isArray(v.forces) && Array.isArray(v.clamps) ? '.test.json' : !path.startsWith('parts/') && files['main.asm.json'] === undefined && Array.isArray(v.joints) && (v.use ?? v.parts) ? 'asm' : null;
    if (!to) continue;
    const name = to === 'asm' ? 'main.asm.json' : path.replace(/\.json$/, to);
    files[name] = files[path];
    delete files[path];
    given = given.map((g) => (g === path ? name : g));
    tell(`${path} is kept as ${name}: that is how it is known for what it is.`);
  }

  const design = files['design.json'] !== undefined ? open('design.json') : null;
  const written = (path: string) => given.includes(path);
  // An assembly written inside design.json is taken out into its own file.
  if (design && written('design.json')) {
    const inside = isBag(design.assembly) ? design.assembly : design.use || (design.joints && !files['main.asm.json']) ? design : null;
    if (inside) {
      const { use, parts, joints, frames, circuit, components } = inside;
      const list = use ?? components ?? (inside === design && Array.isArray(parts) && parts.every((p) => isBag(p) && typeof p.file === 'string' && Object.keys(p).length <= 2) ? undefined : parts);
      save('main.asm.json', { ...(files['main.asm.json'] ? open('main.asm.json') ?? {} : {}), ...(list ? { use: list } : parts ? { use: parts } : {}), ...(joints ? { joints } : {}), ...(frames ? { frames } : {}), ...(circuit ? { circuit } : {}) });
      for (const k of ['use', 'joints', 'frames', 'circuit', 'components']) delete design[k];
      if (list === parts) delete design.parts;
      design.assembly = 'main.asm.json';
      given = [...given, 'main.asm.json'];
      tell('design.json: the parts used and the joints are kept in main.asm.json.');
    }
    if (Array.isArray(design.params)) design.params = Object.fromEntries(design.params.flatMap((p) => (isBag(p) && typeof p.name === 'string' ? [[p.name, Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'name'))]] : [])));
    save('design.json', design);
  }
  /** The files that hold a part: those in parts/, and any other that has shapes. */
  const partFiles = () => Object.keys(files).filter((f) => f.startsWith('parts/') || (/^[^/]+\.json$/.test(f) && !/\.(asm|tab|test)\.json$/.test(f) && f !== 'design.json' && f !== 'plan.json' && /"(shapes|bodies)"\s*:/.test(files[f])));
  /** The parts the plan's jobs name, in the order it names them. */
  const planned = (): string[] => { const jobs = files['plan.json'] === undefined ? null : open('plan.json')?.jobs; return [...new Set((Array.isArray(jobs) ? jobs : isBag(jobs) ? Object.values(jobs) : []).flatMap((j) => { const p = isBag(j) ? j.parts ?? j.part : Array.isArray(j) ? j : []; return Array.isArray(p) ? p : [p]; }).flatMap((p) => { const n = named(p); return n ? [word(n)] : []; }))]; };
  let asmPath = typeof design?.assembly === 'string' ? design.assembly : files['main.asm.json'] !== undefined ? 'main.asm.json' : null;
  if (asmPath && files[asmPath] === undefined) asmPath = Object.keys(files).find((f) => f.endsWith('.asm.json')) ?? (partFiles().length ? 'main.asm.json' : asmPath);
  // Only parts were written: a design is made of them.
  if (!asmPath && !(Array.isArray(design?.parts) && design.parts.length) && partFiles().length) asmPath = 'main.asm.json';
  if (asmPath && files[asmPath] === undefined && partFiles().length) {
    save(asmPath, { use: partFiles().map((f) => ({ name: word(f.replace(/^.*\//, '').replace(/\.json$/, '')), part: f })), joints: [] });
    given = [...given, asmPath];
    tell(`${asmPath} was not there, so one was made that uses ${partFiles().join(', ')}, each where it was drawn.`);
  }
  // Only the plan was written: its parts are there to be drawn.
  if (!partFiles().length && (asmPath ? files[asmPath] === undefined : !design?.parts) && planned().length) {
    asmPath = asmPath ?? 'main.asm.json';
    save(asmPath, { use: planned().map((name) => ({ name, part: `parts/${name}.json` })), joints: [] });
    given = [...given, asmPath];
    tell(`${asmPath} was made with the plan's parts, none of them drawn yet: ${planned().join(', ')}. Write its joints there.`);
  }
  if (design && asmPath && design.assembly !== asmPath) { design.assembly = asmPath; save('design.json', design); }

  // --- the parts ------------------------------------------------------------------------------------------
  const part = (path: string, v: Bag) => {
    call(v, path, 'shapes', 'shape', 'geometry', 'solids');
    if (isBag(v.shapes)) v.shapes = v.shapes.make || v.shapes.kind || v.shapes.type || v.shapes.draw ? [v.shapes] : listed(v.shapes);
    if (isBag(v.material)) v.material = named(v.material) ?? (v.material.material as string) ?? v.material;
    if (v.material !== undefined && typeof v.material !== 'string') wrong.try(() => { throw new DesignError(`${path}: material is a name such as "6061-T6" or "4140", not ${said(v.material)}.`); });
    if (v.fixed === 'true' || v.fixed === 'yes') v.fixed = true;
    if (isBag(v.frames)) for (const [k, f] of Object.entries(v.frames)) {
      if (Array.isArray(f) || (isBag(f) && !f.origin && isNum(f.x))) (v.frames as Bag)[k] = { origin: point(f) };
      else if (isBag(f)) { call(f, `${path} frame ${k}`, 'origin', 'at', 'point', 'position'); f.origin = point(f.origin); if (f.z !== undefined) f.z = direction(f.z); if (f.x !== undefined) f.x = direction(f.x); }
    }
    const names = new Set<string>();
    if (Array.isArray(v.shapes)) v.shapes.forEach((s, i) => {
      if (!isBag(s)) return;
      if (typeof s.name === 'string') names.add(s.name);
      wrong.try(() => shape(s, `${path} shape ${i + 1}${typeof s.name === 'string' ? ` (${s.name})` : ''}`));
    });
    if (Array.isArray(v.features)) v.features = v.features.map((f, i) => {
      if (!isBag(f)) return f;
      const where = `${path} feature ${i + 1}`;
      call(f, where, 'tool', 'feature', 'op', 'kind', 'type');
      if (!f.args) { const { tool, ...args } = f; if (Object.keys(args).length) f = { tool, args }; }
      const at = (x: unknown): unknown => (typeof x === 'string' && names.has(x) ? `@${x}` : Array.isArray(x) ? x.map(at) : x);
      const { args } = f as { args?: Bag };
      if (isBag(args)) for (const k of ['target', 'id', 'ids', 'from', 'cutters', 'shape', 'a', 'b']) if (args[k] !== undefined) { args[k] = at(args[k]); if (typeof args[k] === 'string' && (k === 'ids' || k === 'cutters' || (k === 'from' && f.tool === 'shapes_subtract'))) args[k] = [args[k]]; }
      return f;
    });
    extra(v, path, 'part');
  };
  const shape = (s: Bag, where: string) => {
    if (s.body || s.draw) return;
    const kind = [s.make, s.kind, s.type, s.shape].find((x) => typeof x === 'string') as string | undefined;
    if (!kind) throw new DesignError(`${where}: say its kind (${Object.values(STOCK).filter((x, i, a) => a.indexOf(x) === i).join(', ')}) or what to make (${Object.keys(MAKERS).join(', ')}).`);
    const k = alike(kind);
    const make = MAKES[k];
    const stock = STOCK[k];
    if (!make && !stock) throw new DesignError(`${where}: there is no shape called ${said(kind)}.`, `kind is one of ${[...new Set(Object.values(STOCK))].join(', ')}; make is one of ${Object.keys(MAKERS).join(', ')}. A cone or a dome is make "turned" with its profile.`);
    if ((make && s.make !== make) || (!make && s.kind !== stock)) tell(`${where}: ${s.make ? 'make' : s.kind ? 'kind' : s.type ? 'type' : 'shape'} ${said(kind)} is written ${make ? `make "${make}"` : `kind "${stock}"`}.`);
    for (const x of ['make', 'kind', 'type', 'shape']) delete s[x];
    const places = ['position', 'pos', 'location', 'center', 'centre', 'origin'];
    if (make) {
      s.make = make;
      const { takes } = MAKERS[make];
      const has = (w: string) => new RegExp(`\\b${w}\\b`).test(takes);
      if (s.at === undefined && (s.x !== undefined || s.y !== undefined || s.z !== undefined) && make !== 'loft') { s.at = [s.x ?? 0, s.y ?? 0, s.z ?? 0]; for (const c of ['x', 'y', 'z']) delete s[c]; tell(`${where}: x, y, z are written at [x, y, z].`); }
      call(s, where, 'at', ...places.filter((p) => !has(p)));
      if (make === 'link' && s.from !== undefined && s.to !== undefined && s.apart === undefined) {
        if (s.axis === undefined) throw new DesignError(`${where}: a link needs the way its pins point, axis [x, y, z], beside its two eyes.`, 'at [x, y, z] is its big eye, towards [x, y, z] its small one, width how thick it is along the axis.');
        [s.at, s.towards] = [s.from, s.to];
        delete s.from;
        delete s.to;
        tell(`${where}: a link's two eyes are written at and towards.`);
      }
      for (const c of ['at', 'from', 'to', 'towards']) if (s[c] !== undefined) s[c] = point(s[c]);
      if (s.axis !== undefined) s.axis = direction(s.axis);
      if (has('diameter')) { call(s, where, 'diameter', 'dia', 'd', 'od', 'outer_diameter', 'outerDiameter'); if (s.diameter === undefined && isNum(s.radius) && !has('radius')) { s.diameter = `2 * (${s.radius})`; delete s.radius; tell(`${where}: radius is written diameter, twice as much.`); } }
      if (has('bore')) { call(s, where, 'bore', 'hole', 'id', 'inner_diameter', 'innerDiameter'); if (s.bore === undefined && isNum(s.inner_radius ?? s.innerRadius)) { s.bore = `2 * (${s.inner_radius ?? s.innerRadius})`; delete s.inner_radius; delete s.innerRadius; } }
      if (has('length')) call(s, where, 'length', 'thickness', 'depth', ...(has('height') ? [] : ['height']), ...(has('width') ? [] : ['width']));
      if (has('teeth')) { call(s, where, 'module', 'mod', 'm'); if (!has('length')) call(s, where, 'width', 'length', 'thickness', 'height', 'face_width'); }
      const line = (v: unknown): unknown => (Array.isArray(v) ? v.map((p) => (isBag(p) && isNum(p.x) && !p.t && !p.at ? [p.x, p.y ?? 0, ...(p.z !== undefined ? [p.z] : [])] : p)) : v);
      for (const c of ['points', 'profile', 'path', 'line']) if (s[c] !== undefined) s[c] = line(s[c]);
      if (isBag(s.holes)) s.holes = [s.holes];
      return;
    }
    s.kind = stock;
    call(s, where, 'at', ...places);
    if (s.at !== undefined) {
      const at = point(s.at);
      if (!Array.isArray(at) || at.length < 2) throw new DesignError(`${where}: at is [x, y, z], not ${said(s.at)}.`);
      [s.x, s.y] = [at[0], at[1]];
      if (at[2] !== undefined) s.z = at[2];
      delete s.at;
      delete s.elevation;
    }
    const round = stock !== 'box' && stock !== 'roundedBox' && stock !== 'wedge';
    if (round) { call(s, where, 'width', 'diameter', 'dia', 'd'); if (s.width === undefined && isNum(s.radius ?? s.r)) { s.width = `2 * (${s.radius ?? s.r})`; delete s.radius; delete s.r; tell(`${where}: radius is written width, twice as much.`); } }
    call(s, where, 'size', 'dimensions', 'dims');
    if (s.size !== undefined) {
      const d = Array.isArray(s.size) ? s.size : isBag(s.size) ? [s.size.x ?? s.size.width, s.size.y ?? s.size.depth, s.size.z ?? s.size.height] : [s.size, s.size, s.size];
      [s.width, s.depth, s.height] = [s.width ?? d[0], s.depth ?? d[1], s.height ?? d[2]];
      delete s.size;
      tell(`${where}: size is written width (along x), depth (along y) and height.`);
    }
    // A box said by length, width and height is that long along x.
    if (!round && s.length !== undefined && s.height !== undefined) {
      if (s.depth === undefined) s.depth = s.width;
      else if (s.width !== undefined) throw new DesignError(`${where}: width, depth, height and length are one size too many. A box has width (along x), depth (along y) and height.`);
      s.width = s.length;
      delete s.length;
      tell(`${where}: length, width and height are read as width (along x), depth (along y) and height.`);
    }
    if (Array.isArray(s.axis) || (typeof s.axis === 'string' && !/^[xyz]$/.test(s.axis))) { const a = direction(s.axis); const n = Array.isArray(a) ? a.findIndex((c) => Math.abs(Number(c)) > 0.99) : -1; if (n >= 0) s.axis = 'xyz'[n]; }
    call(s, where, 'turn', 'rotation', 'rotate', 'angle');
    const odd = Object.keys(s).filter((x) => !['kind', 'name', 'x', 'y', 'z', 'elevation', 'width', 'depth', 'height', 'length', 'axis', 'turn', 'color', 'material', 'onTopOf'].includes(x) && !REMARK.test(x));
    if (odd.length) throw new DesignError(`${where}: ${stock} does not take ${odd.join(', ')}.`, `${stock} takes ${STOCK_TAKES}.`);
  };

  // --- how they go together ----------------------------------------------------------------------------------
  const asm = asmPath && files[asmPath] !== undefined ? open(asmPath) : null;
  if (asm && asmPath) {
    const at = asmPath;
    const mine = written(at);
    call(asm, at, 'use', 'parts', 'components', 'instances');
    if (asm.use === undefined && Array.isArray(design?.parts)) asm.use = design.parts;
    const fileFor = (p: string): string => {
      const has = (f: string) => files[f] !== undefined;
      const tries = [p, `${p}.json`, `parts/${p}`, `parts/${p}.json`];
      const hit = tries.find(has) ?? partFiles().find((f) => alike(f.replace(/^.*\//, '').replace(/\.json$/, '')) === alike(p.replace(/^.*\//, '').replace(/\.json$/, '')));
      const bare = p.replace(/\.json$/, '').split('/').map(word).join('/');
      return hit ?? (bare.includes('/') ? `${bare}.json` : `parts/${bare}.json`);
    };
    const renamed = new Map<string, string>();
    const uses = listed(asm.use).map((u, i) => {
      if (typeof u === 'string') u = { name: u.replace(/^.*\//, '').replace(/\.json$/, ''), part: u };
      if (!isBag(u)) return u;
      const where = `${at} use ${i + 1}`;
      if (typeof u.part !== 'string') call(u, where, 'part', 'file', 'path', 'src');
      if (Array.isArray(u.shapes)) { const { name, at: a, turn, position, part: _p, ...rest } = u; u = { name, part: rest, ...(a ?? position ? { at: a ?? position } : {}), ...(turn !== undefined ? { turn } : {}) }; }
      const own = u as Bag;
      const name = typeof own.name === 'string' && own.name.trim() ? own.name : typeof own.part === 'string' ? own.part.replace(/^.*\//, '').replace(/\.json$/, '') : undefined;
      if (name === undefined) return own;
      const fine = word(name);
      if (fine !== own.name) { if (own.name !== undefined) tell(`${where}: the part ${said(name)} is called "${fine}": letters, digits and _.`); renamed.set(alike(name), fine); own.name = fine; }
      if (isBag(own.part)) {
        const path = `parts/${fine}.json`;
        save(path, own.part);
        given = [...given, path];
        own.part = path;
        tell(`${where}: the part written there is kept as ${path}.`);
      } else {
        const path = fileFor(typeof own.part === 'string' ? own.part : fine);
        if (path !== own.part && own.part !== undefined) tell(`${where}: its file is "${path}".`);
        own.part = path;
        if (files[path] === undefined) { save(path, { part: fine, shapes: [] }); made.push(fine); }
      }
      call(own, where, 'at', 'position', 'pos', 'origin', 'offset');
      if (own.at !== undefined) own.at = point(own.at);
      call(own, where, 'turn', 'rotation', 'rotate');
      if (mine) extra(own, where, 'use');
      return own;
    });
    // A part that was drawn and that the plan names belongs in the model.
    for (const f of partFiles()) if (written(f) && !uses.some((u) => isBag(u) && u.part === f)) {
      const name = word(f.replace(/^.*\//, '').replace(/\.json$/, ''));
      if (!planned().includes(name) || uses.some((u) => isBag(u) && u.name === name)) continue;
      uses.push({ name, part: f });
      tell(`${at}: ${name} was added to "use", where it was drawn: the plan names it.`);
    }
    asm.use = uses;
    const parts = uses.flatMap((u) => (isBag(u) && typeof u.name === 'string' ? [{ name: u.name, file: String(u.part) }] : []));
    if (isBag(asm.frames)) for (const f of Object.values(asm.frames)) if (isBag(f)) { f.origin = point(f.origin); if (f.z !== undefined) f.z = direction(f.z); if (f.x !== undefined) f.x = direction(f.x); }

    if (asm.joints !== undefined && mine) {
      const joints = listed(asm.joints);
      const onePart = (v: unknown): string | undefined => {
        if (v === null) return 'ground';
        const t = named(v);
        if (t === undefined || parts.some((p) => p.name === t)) return t;
        const [head, ...tail] = t.replace(/^parts\//, '').replace(/\.json$/, '').split('.');
        const hit = parts.find((p) => p.name === head) ?? parts.find((p) => p.file === t) ?? parts.find((p) => alike(p.name) === alike(head));
        if (hit) return [hit.name, ...tail].join('.');
        return /^(none|earth|floor|fixed|base|world|static|null)$/i.test(head) ? ['ground', ...tail].join('.') : t;
      };
      joints.forEach((j, i) => {
        if (!isBag(j)) return;
        const where = `${at} joint ${typeof j.name === 'string' ? j.name : i + 1}`;
        const pair = [j.parts, j.between, j.bodies].find((x) => Array.isArray(x) && x.length === 2) as unknown[] | undefined;
        if (pair && j.a === undefined && j.b === undefined) { [j.a, j.b] = pair; for (const k of ['parts', 'between', 'bodies']) delete j[k]; tell(`${where}: its two parts are written a (what holds) and b (what moves).`); }
        call(j, where, 'kind', 'type', 'joint_type', 'jointType');
        call(j, where, 'a', 'parent', 'holder', 'base', 'body_a', 'bodyA', 'part_a', 'partA', 'fixed_part', 'from');
        call(j, where, 'b', 'child', 'moves', 'mover', 'moving', 'body_b', 'bodyB', 'part_b', 'partB', 'part', 'to');
        const kind = typeof j.kind === 'string' ? JOINTS[alike(j.kind)] : undefined;
        if (kind) j.kind = kind;
        for (const k of ['a', 'b']) if (j[k] !== undefined) j[k] = onePart(j[k]) ?? j[k];
        if (j.a === undefined && j.b !== undefined) { j.a = 'ground'; tell(`${where}: no a, so it is held by the ground.`); }
        if (typeof j.name !== 'string' || !j.name.trim()) { const b = named(j.b); if (b) { j.name = `${b.split('.')[0]}${joints.some((x) => x !== j && isBag(x) && x.name === b.split('.')[0]) ? '_joint' : ''}`; tell(`${where}: a joint needs a name; this one is called "${String(j.name)}".`); } }
        if (Array.isArray(j.at) || isBag(j.at)) { if (j.point === undefined) { j.point = j.at; tell(`${where}: where it is, is written point.`); } delete j.at; }
        call(j, where, 'point', 'pivot', 'origin', 'anchor', 'position', 'center', 'centre', 'location');
        if (j.point !== undefined) j.point = point(j.point);
        if (j.axis !== undefined) j.axis = direction(j.axis);
        call(j, where, 'limit', 'limits', 'range');
        if (isBag(j.limit)) j.limit = [j.limit.min ?? j.limit.from ?? j.limit.lower ?? null, j.limit.max ?? j.limit.to ?? j.limit.upper ?? null];
        call(j, where, 'follows', 'follow', 'geared_to', 'gearedTo', 'coupled_to', 'driven_by', 'drivenBy', 'gear');
        if (isBag(j.follows)) {
          const lead = named(j.follows);
          const r = j.follows.ratio ?? j.follows.by ?? j.follows.factor;
          if (lead) { if (j.ratio === undefined && r !== undefined) j.ratio = r; j.follows = lead; tell(`${where}: follows is the other joint's name, with ratio beside it: "follows": "${lead}"${j.ratio !== undefined ? `, "ratio": ${JSON.stringify(ratio(j.ratio))}` : ''}.`); }
        }
        if (j.ratio !== undefined) j.ratio = ratio(j.ratio);
        extra(j, where, 'joint');
      });
      // What it follows may be said by the part that joint moves.
      const names = joints.flatMap((j) => (isBag(j) && typeof j.name === 'string' ? [j.name] : []));
      for (const j of joints) if (isBag(j) && typeof j.follows === 'string' && !names.includes(j.follows)) {
        const f = j.follows;
        const near = names.filter((n) => alike(n) === alike(f));
        const moves = joints.filter((x): x is Bag => isBag(x) && x !== j && x.kind !== 'fixed' && typeof x.b === 'string' && alike(x.b.split('.')[0]) === alike(f)).map((x) => String(x.name));
        const hit = near.length === 1 ? near[0] : moves.length === 1 ? moves[0] : undefined;
        if (hit) { j.follows = hit; tell(`${at} joint ${String(j.name)}: it follows the joint "${hit}", not the part.`); }
      }
      asm.joints = joints;
    }
    if (mine || made.length || uses.length !== listed((open(at) ?? {}).use).length) save(at, asm);
    const used = new Set(parts.map((p) => p.file));
    const idle = partFiles().filter((f) => f.startsWith('parts/') && !used.has(f) && written(f));
    if (idle.length) tell(`${idle.join(', ')}: not in ${at}'s "use", so not in the model.`);
  }
  for (const path of [...new Set(given)]) if (partFiles().includes(path)) { const v = open(path); if (v) { part(path, v); save(path, v); } }

  // --- what is tried ----------------------------------------------------------------------------------------
  for (const path of given.filter((g) => g.endsWith('.tab.json'))) {
    const v = open(path);
    if (!v) continue;
    if (v.scenes === undefined && (v.steps || v.chambers || v.engine)) { const { format, let: names, sliders, readouts, props, ...scene } = v; for (const k of Object.keys(v)) delete v[k]; Object.assign(v, { ...(format ? { format } : {}), ...(names ? { let: names } : {}), ...(sliders ? { sliders } : {}), ...(readouts ? { readouts } : {}), ...(props ? { props } : {}), scenes: [scene] }); tell(`${path}: a scene goes in "scenes": [{ ... }].`); }
    if (isBag(v.scenes)) v.scenes = listed(v.scenes, 'title');
    if (!Array.isArray(v.scenes)) { save(path, v); continue; }
    v.scenes.forEach((s, i) => {
      if (!isBag(s)) return;
      const where = `${path} scene ${i + 1}`;
      call(s, where, 'title', 'name');
      if (typeof s.title !== 'string') s.title = typeof v.title === 'string' ? v.title : `Scene ${i + 1}`;
      call(s, where, 'expect', 'expects', 'checks');
      if (typeof s.expect === 'string') s.expect = [s.expect];
      if (Array.isArray(s.expect)) s.expect = s.expect.map((l) => (isBag(l) && typeof (l.text ?? l.expect ?? l.line) === 'string' ? l.text ?? l.expect ?? l.line : l));
      for (const k of ['loads', 'forces', 'chambers', 'steps']) if (isBag(s[k])) s[k] = ['joint', 'on', 'volume', 'drive', 'release'].some((x) => (s[k] as Bag)[x] !== undefined) ? [s[k]] : listed(s[k], k === 'loads' ? 'joint' : 'name');
      for (const st of Array.isArray(s.steps) ? s.steps : []) if (isBag(st)) for (const k of ['drive', 'release', 'push', 'carry']) if (isBag(st[k])) { const { joint, part: p, name, ...rest } = st[k] as Bag; const n = joint ?? p ?? name; if (typeof n === 'string') { st[k] = n; for (const [x, y] of Object.entries(rest)) st[x] ??= y; } }
      for (const l of Array.isArray(s.loads) ? s.loads : []) if (isBag(l) && isBag(l.joint)) l.joint = named(l.joint) ?? l.joint;
      for (const c of Array.isArray(s.chambers) ? s.chambers : []) if (isBag(c)) { if (isBag(c.openings)) c.openings = [c.openings]; if (isBag(c.burn) && isBag(c.burn.by)) c.burn.by = named(c.burn.by) ?? c.burn.by; }
      if (isBag(s.engine) && isBag(s.engine.crank)) s.engine.crank = named(s.engine.crank) ?? s.engine.crank;
      extra(s, where, 'scene');
    });
    save(path, v);
  }
  for (const path of given.filter((g) => g.endsWith('.test.json'))) {
    const v = open(path);
    if (!v) continue;
    call(v, path, 'body', 'part');
    if (isBag(v.body)) v.body = named(v.body) ?? v.body;
    for (const k of ['clamps', 'forces']) if (isBag(v[k])) v[k] = (v[k] as Bag).faces ? [v[k]] : listed(v[k]);
    save(path, v);
  }
  wrong.out();
  return { files, read, made };
}
