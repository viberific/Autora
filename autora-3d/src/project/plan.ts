/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import '../calc/functions';
import { CalcError } from '../calc/calc';
import { kindsFor } from '../calc/guides';
import { lawNamed } from '../calc/laws';
import { ALWAYS, NEEDS, jobsOf } from '../calc/needs';
import { workOutRaw, type RawSum } from '../calc/workout';
import type { Doc } from '../core/doc';
import { matterById } from '../physics/matter';
import { solidOf } from '../physics/solid';
import type { ChamberSpec } from './acting';
import { closedIn } from './closed';
import { readJson, type Files, type Params } from './design';
import { DesignError, said } from './fault';
import type { Remark } from './review';
import { MM, amount, evaluate, figure, readable, type Quantity, type Scope } from './quantity';
import { parseTab, sliderValues, valuesOf, type SceneSpec } from './scene';
import { sameDims } from './units';

/**
 * The plan of a design (`plan.json`): what it is, what it must reach, the jobs that have to be done in it and which parts do them,
 * and the sums that size it. It is where the engineering is: whoever writes the design has the ideas, and this holds them to it.
 *
 * - Every kind of thing has jobs that must be done whatever it looks like (calc/needs.ts); one that no drawn part does is MISSING.
 * - Its sums are worked out again on every look, with the weights and sizes the model has now, so a part that got heavier shows up
 *   in the brakes. One that does not hold says by how much, and which size would put it right.
 * - It has to run on what is said to drive it: gas that nothing shuts in, or an engine that the scene turns by hand, is found.
 * - A thing that already exists is looked up first, and its real sizes are held against the model.
 */
export interface JobSpec { how?: string; parts?: string[]; why?: string }
export interface PlanSum { name: string; about?: string; given?: Record<string, unknown>; laws?: unknown[]; equations?: string[]; find?: string[]; check?: string[] }
export interface PlanFact { what: string; is: string; from?: string }
export interface PlanFile {
  what: string;
  real?: string;
  facts: PlanFact[];
  kinds: string[];
  targets: Record<string, number | string>;
  jobs: Record<string, JobSpec>;
  sums: PlanSum[];
  scale: number;
}

export const PLAN = 'plan.json';
export const PLAN_READS = 'plan.json: { what: "gas skateboard for one adult", real: "Cessna 172S" (only for a thing that exists), facts: [{ what: "wingspan", is: "11 m", from: "https://..." }], kinds: ["roll_along", "push_with_gas"], targets: { rider: "90 kg", speed: "30 km/h" }, jobs: { stop: { how: "disc on the rear axle, pulled by a cable", parts: ["disc", "caliper"] }, soften: "none: the tyres do it" }, sums: [{ name: "drive", laws: ["driving"], given: { mass: "rider + mass_all", speed: "speed" }, find: ["power"], check: ["power < 1.5 kW"] }] }';

type Bag = Record<string, unknown>;
const isBag = (v: unknown): v is Bag => !!v && typeof v === 'object' && !Array.isArray(v);
const texts = (v: unknown): string[] => (v === undefined ? [] : Array.isArray(v) ? v.map((x) => (isBag(x) ? String(x.name ?? x.part ?? '') : String(x))).filter(Boolean) : [String(v)]);

/** The plan as written, in whichever of the likely ways; null when there is none. */
export function readPlan(files: Files): PlanFile | null {
  if (files[PLAN] === undefined) return null;
  const raw = readJson<Bag>(files, PLAN);
  if (!isBag(raw)) throw new DesignError(`${PLAN} is an object.`, PLAN_READS);
  const facts = Array.isArray(raw.facts) ? raw.facts : isBag(raw.facts) ? Object.entries(raw.facts).map(([what, v]) => (isBag(v) ? { what, ...v } : { what, is: v })) : [];
  const jobs = Array.isArray(raw.jobs) ? Object.fromEntries(raw.jobs.flatMap((j) => (isBag(j) ? texts(j.job ?? j.name).map((n) => [n, j]) : []))) : isBag(raw.jobs) ? raw.jobs : {};
  const sums = Array.isArray(raw.sums) ? raw.sums : isBag(raw.sums) ? Object.entries(raw.sums).map(([name, s]) => ({ name, ...(s as Bag) })) : [];
  const kinds = texts(raw.kinds ?? raw.kind).map((k) => k.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const odd = kinds.filter((k) => !Object.hasOwn(NEEDS, k));
  if (odd.length) throw new DesignError(`${PLAN}: no kind is called ${odd.map(said).join(', ')}.`, `kinds are among: ${Object.keys(NEEDS).join(', ')}.`);
  return {
    what: String(raw.what ?? raw.title ?? ''),
    ...(typeof raw.real === 'string' && raw.real.trim() ? { real: raw.real } : {}),
    facts: facts.filter(isBag).map((f) => ({ what: String(f.what ?? f.name ?? ''), is: String(f.is ?? f.value ?? ''), ...(f.from ?? f.source ? { from: String(f.from ?? f.source) } : {}) })),
    kinds,
    targets: isBag(raw.targets) ? Object.fromEntries(Object.entries(raw.targets).flatMap(([k, v]) => (typeof v === 'number' || typeof v === 'string' ? [[k, v]] : isBag(v) && (typeof v.value === 'number' || typeof v.value === 'string') ? [[k, v.value as string]] : []))) : {},
    jobs: Object.fromEntries(Object.entries(jobs).map(([k, v]) => {
      const id = k.trim().toLowerCase().replace(/[\s-]+/g, '_');
      if (typeof v === 'string') return [id, /^\s*(none|not needed|no part|nothing)\b/i.test(v) ? { why: v.replace(/^\s*(none|not needed|no part|nothing)\b[\s:,.-]*/i, '') } : { how: v }];
      if (Array.isArray(v)) return [id, { parts: texts(v) }];
      const b = isBag(v) ? v : {};
      return [id, { ...(typeof (b.how ?? b.by) === 'string' ? { how: String(b.how ?? b.by) } : {}), ...(b.parts ?? b.part ? { parts: texts(b.parts ?? b.part) } : {}), ...(typeof (b.none ?? b.why_none) === 'string' ? { why: String(b.none ?? b.why_none) } : {}) }];
    })),
    sums: sums.filter(isBag).map((s, i) => ({ ...(s as unknown as PlanSum), name: String(s.name ?? `sum_${i + 1}`).replace(/[^\w]+/g, '_') })),
    scale: typeof raw.scale === 'number' && raw.scale > 0 ? raw.scale : typeof raw.scale === 'string' && /^1\s*[:/]\s*[\d.]+$/.test(raw.scale) ? 1 / Number(raw.scale.split(/[:/]/)[1]) : 1,
  };
}

// --------------------------------------------------------------------------------------------- the sums --

const BASES = ['m', 'kg', 's', 'K', 'A'];
/** A quantity written so that it is read back to the last figure; a plain one as radians, since a bare number would be taken in whatever unit it is put into. */
const exactly = (q: Quantity): string => {
  const part = (sign: number) => BASES.flatMap((b, i) => { const p = (q.dims[i] ?? 0) * sign; return p > 0 ? [p === 1 ? b : `${b}^${p}`] : []; });
  const [up, down] = [part(1), part(-1)];
  return up.length || down.length ? `${q.value} ${up.join('·') || '1'}${down.map((d) => `/${d}`).join('')}` : `${q.value} rad`;
};
/** Names a text mentions, leaving out the units after its figures. */
const namesInText = (t: string): string[] => t.replace(/(?<![\w.])\d[\d.]*(?:e[+-]?\d+)?\s*[A-Za-zµ°%Ω][\w^/·*µΩ-]*/gi, ' ').match(/[A-Za-z_][\w.]*/g) ?? [];

/** What the plan's sums may use by name: the targets, the design's params, what the model weighs and measures, and the sums before. */
export function known(doc: Doc, params: Params, plan: PlanFile): Map<string, Quantity> {
  const out = new Map<string, Quantity>();
  const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  let all = 0;
  for (const p of doc.design?.parts ?? []) {
    let kg = 0;
    for (const id of p.shapes) {
      const b = doc.bodies.find((x) => x.id === id);
      const s = b && solidOf(b);
      if (!s) continue;
      kg += s.volume * (b.physical?.density ?? matterById(b.physical?.madeOf)?.density ?? 1240) * 1e-9;
      s.box.min.forEach((v, k) => { box.min[k] = Math.min(box.min[k], v); });
      s.box.max.forEach((v, k) => { box.max[k] = Math.max(box.max[k], v); });
    }
    out.set(`mass_${p.name.replace(/\W/g, '_')}`, { value: kg, dims: [0, 1, 0] });
    all += kg;
  }
  if (all) {
    out.set('mass_all', { value: all, dims: [0, 1, 0] });
    ['x', 'y', 'z'].forEach((c, k) => out.set(`size_${c}`, { value: (box.max[k] - box.min[k]) / 1000, dims: [1, 0, 0] }));
  }
  for (const [k, q] of params.values) out.set(k.replace(/\W/g, '_'), q);
  for (const [k, v] of Object.entries(plan.targets)) {
    const n = k.replace(/\W/g, '_');
    try { out.set(n, typeof v === 'number' ? { value: v, dims: [0, 0, 0] } : evaluate(v, (x) => out.get(x))); out.set(`target_${n}`, out.get(n)!); } catch { /* A target in words sets no figure. */ }
  }
  return out;
}

/** What a plan's figures are called in a scene: its targets, what each sum found, the weights. Worked out only when one is asked for. */
export function planned(doc: Doc, params: Params): Scope {
  let all: Map<string, Quantity> | null = null;
  return (name) => {
    if (!all) {
      all = new Map();
      try {
        const plan = readPlan(doc.design?.files ?? {});
        if (plan) { all = known(doc, params, plan); runSums(doc, params, plan, false, all); }
      } catch { /* What is wrong with the plan is said by the plan's own check. */ }
    }
    return all.get(name);
  };
}

export interface SumRan { name: string; lines: string[]; pass: boolean; failed: { check: string; by: number; fix?: string }[]; error?: string }

/** One sum with what it mentions filled in. */
function asked(sum: PlanSum, scope: Map<string, Quantity>, took?: string[]): Bag {
  const { name: _n, about: _a, ...rest } = sum as PlanSum & Bag;
  const given = isBag(rest.given) ? { ...rest.given } : {};
  // "speed": "speed" says it is the plan's own speed.
  for (const [k, v] of Object.entries(given)) if (v === k && scope.has(k)) given[k] = exactly(scope.get(k)!);
  // What is to be found is worked out, also where a target has the same name: that one is target_<name>.
  const finds = new Set(texts(rest.find).map((t) => t.trim().split(/\s/)[0]));
  const spoken = [...Object.values(given), ...(rest.equations ?? []), ...texts(rest.check)].filter((t): t is string => typeof t === 'string');
  // A target that has the name of something in one of its laws is that: a slope that was asked for is never taken as flat without a word.
  const vars = new Set((Array.isArray(rest.laws) ? rest.laws : []).flatMap((l) => (typeof l === 'string' ? Object.keys(lawNamed(l)?.vars ?? {}) : [])));
  const taken = [...vars].filter((n) => scope.has(`target_${n}`) && !finds.has(n) && !Object.hasOwn(given, n));
  took?.push(...taken);
  for (const n of taken) given[n] = exactly(scope.get(n)!);
  for (const n of new Set(spoken.flatMap(namesInText))) if (scope.has(n) && !finds.has(n) && !Object.hasOwn(given, n)) given[n] = exactly(scope.get(n)!);
  return { ...rest, given };
}

export function runSums(doc: Doc, params: Params, plan: PlanFile, fixes = true, scope = known(doc, params, plan)): SumRan[] {
  const own = [...params.values].map(([k, q]) => [k.replace(/\W/g, '_'), q] as const);
  return plan.sums.map((sum) => {
    let raw: RawSum;
    const took: string[] = [];
    try { raw = workOutRaw(asked(sum, scope, took)); } catch (e) {
      if (!(e instanceof CalcError || e instanceof Error)) throw e;
      return { name: sum.name, lines: [], pass: false, failed: [], error: `${e.message}${e instanceof CalcError && e.hint && !e.hint.startsWith('work_out {') ? ` ${e.hint.slice(0, 300)}` : ''}` };
    }
    for (const [n, q] of raw.values) scope.set(`${sum.name}_${n.replace(/\W/g, '_')}`, q);
    const failed = raw.checks.filter((c) => c.spare < 0).map((c) => ({ check: c.line, by: -c.spare, ...(fixes ? better(sum, scope, own, c.src) : {}) }));
    return { name: sum.name, lines: [...(took.length ? [`with the target ${took.join(' and ')}`] : []), ...Object.entries(raw.found).map(([k, v]) => `${k} = ${v}`), ...raw.checks.map((c) => `${c.spare >= 0 ? 'holds' : 'FAILS'}: ${c.line}`), ...raw.outside.map((o) => `OUTSIDE: ${o}`)], pass: !failed.length, failed };
  });
}

/** The one size of the design that would put a failed check right with the least change, tried out on the sum itself. */
function better(sum: PlanSum, scope: Map<string, Quantity>, own: (readonly [string, Quantity])[], src: string): { fix?: string } {
  const text = JSON.stringify([sum.given ?? {}, sum.equations ?? [], sum.check ?? []]);
  const used = own.filter(([n, q]) => q.value && new RegExp(`\\b${n}\\b`).test(text)).slice(0, 8);
  const spare = (name: string, q: Quantity, f: number): number => {
    try { return workOutRaw(asked(sum, new Map(scope).set(name, { ...q, value: q.value * f }))).checks.reduce((m, c) => Math.min(m, c.spare), Infinity); } catch { return -Infinity; }
  };
  let best: { name: string; f: number; q: Quantity } | null = null;
  for (const [name, q] of used) for (const way of [1, -1]) {
    let lo = 1;
    let hi = 0;
    for (const step of [1.1, 1.3, 1.7, 2.5, 4]) { if (spare(name, q, step ** way) >= 0) { hi = step; break; } lo = step; }
    if (!hi || (best && lo >= Math.max(best.f, 1 / best.f))) continue;
    for (let i = 0; i < 8; i++) { const mid = Math.sqrt(lo * hi); if (spare(name, q, mid ** way) >= 0) hi = mid; else lo = mid; }
    if (!best || hi < Math.max(best.f, 1 / best.f)) best = { name, f: hi ** way, q };
  }
  if (!best) return used.length ? { fix: `No single size in this sum puts "${src}" right up to 4 times bigger or smaller: another material, another way of doing it, or a lower target.` } : {};
  const unit = sameDims(best.q.dims, MM.dims) ? 'mm' : undefined;
  // Rounded to the safe side, to what somebody would write.
  const v = best.q.value * best.f * (unit ? 1000 : 1);
  const grain = 10 ** (Math.floor(Math.log10(Math.abs(v))) - 1) / 2;
  const to = (best.f > 1 ? Math.ceil(v / grain - 1e-9) : Math.floor(v / grain + 1e-9)) * grain;
  return { fix: `${best.name} from ${readable(best.q.value, best.q.dims, unit)} to ${readable(to / (unit ? 1000 : 1), best.q.dims, unit)} would do (before counting what that adds in weight).` };
}

// ---------------------------------------------------------------------------------------- is it all there --

export interface PlanReport { remarks: Remark[]; sums: SumRan[]; next?: string; done: number; jobs: number }

type Played = SceneSpec & { scope: Scope };
/** The scenes, each with what its own names stand for. One that cannot be read says so itself when it is run. */
const scenesOf = (files: Files, params: Params): Played[] => Object.keys(files).filter((f) => f.endsWith('.tab.json')).flatMap((f) => {
  try {
    const tab = parseTab(files[f], f);
    const { scope } = valuesOf(tab, params, sliderValues(tab));
    return (tab.scenes ?? []).map((s) => ({ ...s, scope }));
  } catch { return []; }
});

/** The kinds a design shows itself to be, by what it does in its scenes. */
function shows(doc: Doc, scenes: SceneSpec[]): string[] {
  const chambers = scenes.flatMap((s) => (Array.isArray(s.chambers) ? s.chambers : []));
  return [
    ...(scenes.some((s) => s.engine) || chambers.some((c) => !c.liquid) ? ['push_with_gas'] : []), ...(chambers.some((c) => c.liquid) ? ['push_with_liquid'] : []),
    ...(doc.circuit?.length ? ['run_on_electricity'] : []), ...((doc.joints ?? []).some((j) => j.follows) ? ['pass_on_turning'] : []),
  ];
}

/** How much of a scene somebody turns this machine by hand, 0 to 1: a starter that lets go does not count. */
function byHand(s: SceneSpec): number {
  const n = (v: unknown, or: number) => { try { return v === undefined ? or : amount(v, 's', 'time'); } catch { return or; } };
  const all = n(s.duration, 1);
  const spans = (s.steps ?? []).filter((x) => x.drive && !x.starter).map((x) => { const t = n(x.t, 0); return n(x.for, all - t); });
  return Math.min(1, Math.max(0, ...spans) / all);
}

const LOOKED = new WeakMap<Doc, PlanReport | null>();
export function checkPlan(doc: Doc, params: Params): PlanReport | null {
  if (!LOOKED.has(doc)) LOOKED.set(doc, look(doc, params));
  return LOOKED.get(doc)!;
}

function look(doc: Doc, params: Params): PlanReport | null {
  const files = doc.design?.files ?? {};
  const plan = readPlan(files);
  if (!plan) return null;
  const out: Remark[] = [];
  const say = (grade: Remark['grade'], text: string, fix: string) => out.push({ grade, text, fix });
  const drawn = new Set((doc.design?.parts ?? []).map((p) => p.name));
  const scenes = scenesOf(files, params);
  const seen = shows(doc, scenes);
  if (!plan.kinds.length) say('MISSING', 'The plan does not say what kinds of thing this is, so nobody can say what it has to have.', `"kinds": some of ${Object.keys(NEEDS).join(', ')}. This one shows ${[...new Set([...seen, ...kindsFor(plan.what)])].join(', ') || 'none yet'}.`);
  const kinds = plan.kinds.length ? plan.kinds : seen;
  const newer = seen.filter((k) => !plan.kinds.includes(k));
  if (plan.kinds.length && newer.length) say('LOOK', `Its scenes and joints show it is also ${newer.join(' and ')}, which the plan does not say.`, 'If that is part of what it has to do, add it to "kinds" and answer its jobs.');

  // Every job done, by parts that are there.
  const jobs = jobsOf(kinds);
  const names = [...new Set([...Object.keys(plan.jobs), ...Object.keys(jobs)])];
  let next: string | undefined;
  let done = 0;
  const single = drawn.size < 2 && !(doc.joints ?? []).length;
  const wanted = names.filter((n) => !(single && Object.hasOwn(ALWAYS, n)));
  const open: string[] = [];
  for (const id of wanted) {
    const job = plan.jobs[id];
    const what = jobs[id] ?? job?.how ?? id;
    if (!job) { open.push(`${id} (${what})`); continue; }
    if (job.why !== undefined) {
      if (job.why.trim().length < 4) say('MISSING', `${id}: "none" needs its reason.`, `The job is ${what}. Say why nothing has to do it here, or which parts do.`); else done++;
      continue;
    }
    const lacking = (job.parts ?? []).filter((p) => !drawn.has(p));
    if (!job.parts?.length) say('MISSING', `${id}: no part is said to do it${job.how ? ` (${job.how})` : ''}.`, `"${id}": { how, parts: [...] }, or "none: why".`);
    else if (lacking.length) { say('MISSING', `${id}: ${lacking.join(', ')} ${lacking.length > 1 ? 'are' : 'is'} not drawn yet.`, `Draw ${lacking.length > 1 ? 'them' : 'it'} and put ${lacking.length > 1 ? 'them' : 'it'} in the assembly.`); next ??= `Draw ${lacking.join(', ')} for "${id}": ${job.how ?? what}.`; } else done++;
  }
  if (open.length) say('MISSING', `Nothing in the plan says what does ${open.length > 1 ? 'these jobs' : 'this job'}: ${open.join('; ')}.`, 'In "jobs", by that name: { how, parts }, or "none: why" where this one can do without.');
  const busy = new Set(Object.values(plan.jobs).flatMap((j) => j.parts ?? []));
  const idle = [...drawn].filter((p) => !busy.has(p));
  if (idle.length && Object.keys(plan.jobs).length) say('LOOK', `No job is said for ${idle.join(', ')}.`, 'Every part is there for something: put it with its job, or leave it out.');

  // Sized: targets, and a law of each kind worked out.
  const figures = Object.values(plan.targets).filter((v) => typeof v === 'number' || /\d/.test(v)).length;
  if (!figures) say('MISSING', 'No targets in figures: nothing says when it is good enough.', `"targets": ${kinds.map((k) => NEEDS[k]?.targets).filter(Boolean).slice(0, 3).join('; ')}. Guess what nobody said, and say you did.`);
  const laws = new Set(plan.sums.flatMap((s) => (Array.isArray(s.laws) ? s.laws : []).map((l) => (isBag(l) ? String(l.law) : String(l)))));
  for (const k of plan.kinds) if (NEEDS[k] && !NEEDS[k].sums.split(' ').some((l) => laws.has(l)) && !plan.sums.some((s) => s.name === k || s.about?.includes(k))) say('NOT PROVED', `${k}: nothing has been worked out for it.`, `A sum with ${NEEDS[k].sums.split(' ').slice(0, 5).join(', ')}, or equations of your own (name it "${k}").`);
  const sums = runSums(doc, params, plan);
  for (const s of sums) {
    if (s.error) say('WRONG', `Sum ${s.name} cannot be worked out: ${s.error}`, 'design_calculate { what: "work_out", with } takes the same words: try it there.');
    for (const f of s.failed) say('WRONG', `Sum ${s.name}: ${f.check}.`, f.fix ?? 'Change a size, a material or the way it is done.');
    if (!s.error && !(plan.sums.find((x) => x.name === s.name)?.check ?? []).length) say('NOT PROVED', `Sum ${s.name} is worked out but held against nothing.`, 'Give it "check": what must hold, such as "stress < steel.strength / 2".');
  }

  working(plan, doc, kinds, scenes, say);
  looked(plan, doc, params, say);
  if (!next && open.length) next = `Say in plan.json what does: ${open.slice(0, 4).join('; ')}.`;
  return { remarks: out, sums, done, jobs: wanted.length, ...(next ? { next } : {}) };
}

type Say = (grade: Remark['grade'], text: string, fix: string) => void;

/** Whether it goes by itself on what is said to drive it, and whether what is shut in is shut in. */
function working(plan: PlanFile, doc: Doc, kinds: string[], scenes: Played[], say: Say) {
  const joints = doc.joints ?? [];
  if (!joints.length) return;
  const gas = scenes.filter((s) => s.engine || (s.chambers ?? []).some((c) => !c.liquid));
  const burns = plan.jobs.light !== undefined && plan.jobs.light.why === undefined;
  if (kinds.includes('push_with_gas')) {
    const curve = scenes.some((s) => s.forces?.some((f) => f.joint !== undefined));
    if (!gas.length && curve) say('LOOK', 'Its engine is put in as a push on a joint, so the engine itself is not tried, only what it drives.', 'Fine for a bought engine: take the torque at each speed from its maker, and say so. One of your own design needs chambers with gas.');
    else if (!gas.length) say('WRONG', 'It is meant to work by gas, and no scene has any gas in it: as it is, only its shape is there.', 'In a scene: chambers (volume as a formula of the joints, openings, burn), or engine for a four-stroke of pistons.');
    else if (burns && !gas.some((s) => s.engine || s.chambers?.some((c) => c.burn))) say('WRONG', 'Something in it is there to light a charge, and nothing ever burns.', 'Give its chambers burn: { fuel, lights, by, lasts }.');
    const turned = gas.filter((s) => byHand(s) > 0.5);
    if (turned.length && turned.length === gas.length) say('WRONG', `"${turned[0].title}" turns it by hand most of the time, so nothing shows that it runs by itself.`, 'Make the drive a starter ("starter": true) for the first part of the scene, release it, and expect settled_speed.');
  }
  if (kinds.includes('push_with_liquid') && !scenes.some((s) => s.chambers?.some((c) => c.liquid))) say('WRONG', 'It is meant to work by a liquid, and no scene has any in it.', 'In a scene: chambers with liquid ("water", "VG 46"), volume as a formula of the joints, openings between them.');
  if (kinds.includes('run_on_electricity') && !doc.circuit?.length && !joints.some((j) => j.motor)) say('WRONG', 'It is meant to run on electricity, and it has neither a circuit nor a motor.', 'In main.asm.json: circuit, with its battery, switch, fuse, driver and motor.');
  if (!scenes.length) return;
  const lit = plan.jobs.light?.parts ?? [];
  const told = new Set<string>();
  for (const { scope, chambers } of scenes) for (const c of (chambers ?? []) as (ChamberSpec & { times?: number })[]) {
    if (told.has(c.name) || (c.liquid && !c.inside)) continue;
    told.add(c.name);
    if (!c.inside) { say('NOT PROVED', `Chamber ${c.name}: nobody looked whether its walls close round it.`, '"inside": [x, y, z], a point in it as drawn (with times, a formula of i): then it is looked at from there.'); continue; }
    let lights = !(burns && c.burn && lit.length);
    for (let i = 0; i < (Number(c.times) || 1); i++) {
      // As drawn: every joint reads what it is drawn at.
      const drawn: Scope = (n) => (n === 'i' ? { value: i, dims: [0, 0, 0] } : ((j) => (j ? { value: (j.start ?? 0) * (j.kind === 'slider' ? 1e-3 : Math.PI / 180), dims: j.kind === 'slider' ? [1, 0, 0] : [0, 0, 0] } : scope(n)))(joints.find((j) => j.name === n)));
      let at: [number, number, number];
      try { at = c.inside.map((v, k) => amount(v, 'mm', `inside[${k}]`, drawn)) as [number, number, number]; } catch (e) { say('WRONG', `Chamber ${c.name} inside: ${e instanceof Error ? e.message : String(e)}`, 'It is [x, y, z] as drawn, mm.'); lights = true; break; }
      const who = c.times ? `${c.name}${i + 1}` : c.name;
      const look = closedIn(doc, at);
      if (look.within) { say('LOOK', `Chamber ${who}: [${at.map((v) => figure(v)).join(', ')}] is inside ${look.within}, not in the gas.`, 'Give a point in the empty room.'); lights = true; continue; }
      if (lit.some((p) => look.sees.has(p))) lights = true;
      if (look.open > 0.06) { say('WRONG', `Chamber ${who} is open: from inside it, ${Math.round(look.open * 100)}% of all ways out meet no wall, mostly towards ${look.towards}. Whatever is in there would blow straight out.`, 'Close it: a cover, an end or a head on that side.'); continue; }
      let said = NaN;
      try { said = amount(c.volume, 'cc', 'volume', drawn); } catch { /* Its scene says what is wrong with it. */ }
      const room = look.room / 1000;
      if (said > 3 * room || said < room / 3) say('WRONG', `Chamber ${who}: its formula says ${figure(said)} cc as drawn, and about ${figure(room)} cc can be seen from inside it.`, 'The formula is not of this shape, or runs out of step with it: check it where the joints are drawn.');
    }
    if (!lights) say('WRONG', `Chamber ${c.name}: ${lit.join(', ')} cannot be seen from inside it, so it would light nothing.`, 'Put its tip through the wall into the gas, with a hole in the wall for it.');
  }
}

/** A thing that exists: looked up, and the size it is. */
function looked(plan: PlanFile, doc: Doc, params: Params, say: Say) {
  if (!plan.real) return;
  const sourced = plan.facts.filter((f) => f.from && f.from.length > 3);
  if (sourced.length < 3) say('MISSING', `It is meant to be ${plan.real}, and ${sourced.length ? `only ${sourced.length} of its facts say` : 'nothing says'} where they come from.`, 'Look it up (web search, then the maker\'s or an encyclopedia\'s page): its size, weight, power, speed and what it is made up of. Put each in "facts": { what, is, from }.');
  const of = known(doc, params, plan);
  const sizes = ['size_x', 'size_y', 'size_z'].flatMap((n) => { const q = of.get(n); return q ? [q.value / plan.scale] : []; });
  if (!sizes.length) return;
  for (const f of plan.facts) {
    let q: Quantity;
    try { q = evaluate(f.is); } catch { continue; }
    if (sameDims(q.dims, [1, 0, 0]) && /\b(length|long|wing ?span|span|width|wide|height|high|tall|overall)\b/i.test(f.what) && !/wheel ?base|track|chord|blade|tread|range|ceiling|stroke|inside|cabin|cockpit/i.test(f.what)) {
      const near = sizes.reduce((a, b) => (Math.abs(b - q.value) < Math.abs(a - q.value) ? b : a));
      if (Math.abs(near - q.value) > 0.06 * q.value) say('WRONG', `The real one's ${f.what} is ${f.is}, and the model measures ${sizes.map((s) => readable(s, [1, 0, 0])).join(' by ')}${plan.scale !== 1 ? ' at full size' : ''}.`, 'Put its sizes right, or say "scale" ("1:10") for a small model.');
    } else if (sameDims(q.dims, [0, 1, 0]) && /\b(empty|dry|kerb|curb|own)\b.*\b(weight|mass)\b|\b(weight|mass)\b.*\b(empty|dry|kerb|curb)\b/i.test(f.what)) {
      const mass = of.get('mass_all')!.value / plan.scale ** 3;
      if (mass > 1.4 * q.value || mass < 0.5 * q.value) say('LOOK', `The real one weighs ${f.is} empty, and the model ${readable(mass, [0, 1, 0])}.`, mass > q.value ? 'Solid where the real one is hollow? Thin the walls, or say the material.' : 'Something heavy is not there, or a material is wrong.');
    }
  }
}

/** The plan as lines, for a report. */
export function planText(r: PlanReport): string[] {
  const lines = [`${r.done} of ${r.jobs} jobs done.`];
  for (const g of ['MISSING', 'WRONG', 'LOOK', 'NOT PROVED'] as const) for (const x of r.remarks.filter((m) => m.grade === g)) lines.push(`${g}: ${x.text} ${x.fix}`);
  for (const s of r.sums) if (s.lines.length) lines.push(`Sum ${s.name}: ${s.lines.join('; ')}`);
  if (r.next) lines.push(`Next: ${r.next}`);
  return lines;
}
