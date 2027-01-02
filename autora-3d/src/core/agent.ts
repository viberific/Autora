/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Rig } from '../types';
import { glbBytes } from '../utils/glb';
import { objText, stlBytes, toBase64 } from '../utils/serialize';
import { initManifold } from '../utils/manifoldBoolean';
import { runCircuit, type CircuitRunArgs } from '../physics/circuitRun';
import { Doc, IdGen, emptyDoc, lostIn, parseDoc, savedDoc, settle } from './doc';
import type { CommandEntry, Who } from './commands';
import { AgentError } from './errors';
import { soundArgs, soundChange } from './sound';
import { ShapeSummary, summarize } from './inspect';
import { TOOL_SPECS, mentionedShapes, runDocTool, toolByName } from './tools';
import { loadTest, type LoadArgs } from '../physics/loadtest';
import { checkWorks, faultLines, faultsOf, mended } from '../physics/workings';
import { tryOut, type TryArgs } from '../physics/tryout';
import { make3mf } from '../project/threemf';
import { cutCSV, cutFiles, cutList } from '../project/making';
import { stockOf } from './designRun';
import { dropWaiting, runDesignTool } from './designRun';

/** What a tool call needs from whoever holds the model: the headless Engine, or the live app. */
export interface AgentHost {
  getDoc(): Doc;
  /** Commit a changed document. Must be visible to getDoc() straight away. */
  setDoc(doc: Doc): void;
  newIds(): IdGen;
  undo(): boolean;
  redo(): boolean;
  /** Increases on every change, so a caller can notice that someone else (a person at the screen) edited. */
  revision(): number;
  /** The commands made on the model so far, oldest first (the headless Engine keeps them). */
  commandLog?(): CommandEntry[];
  /** Things only a screen can do. Absent when headless. */
  ui?: (name: string, args: Record<string, any>) => unknown | Promise<unknown>;
}

export interface ToolResponse {
  ok: boolean;
  result?: unknown;
  error?: string;
  hint?: string;
  /** The shapes the result mentions, as they are now. */
  shapes?: ShapeSummary[];
  /** What in the model cannot work as the real thing does (physics/workings.ts). */
  cannotWorkYet?: string[];
  /** Whether the model changed. */
  changed: boolean;
  revision: number;
}

export interface ExecuteOptions {
  /** Refuse unless the model is still at this revision (so a stale plan cannot overwrite a person's edit). */
  ifRevision?: number;
  /** Who is calling. The default is the agent, which is refused the person's own commands (a brush stroke). */
  who?: Who;
}

const personsOwn = (name: string) => toolByName(name)?.authority === 'person';
const refusal = (name: string) =>
  name.startsWith('hair_')
    ? new AgentError(`${name} is the person's own hand, not a tool for you: styling hair by hand is theirs to do.`, 'Suggest how to groom it and tell them where the brush is (Groom in the Hair card of the 3D window). hair_set changes how it grows.')
    : new AgentError(`${name} is the person's own hand, not a tool for you: shaping a form by hand is theirs to do.`, 'Suggest what to change and tell them where the tool is (the Sculpt tool in the 3D window).');

const READ_ONLY = new Set(TOOL_SPECS.filter((t) => t.readOnly).map((t) => t.name));

/** Runs one tool call (or a batch) against a host. Never throws: a bad request comes back as { ok: false, error, hint }. */
export async function execute(host: AgentHost, name: string, args: unknown = {}, options: ExecuteOptions = {}): Promise<ToolResponse> {
  const fail = (e: unknown): ToolResponse => {
    if (e instanceof AgentError) return { ok: false, error: e.message, hint: e.hint, changed: false, revision: host.revision() };
    // The solid engine throws a bare number when it gives up.
    return { ok: false, error: e instanceof Error ? `Internal error: ${e.message}` : 'The solid engine could not work that shape out.', changed: false, revision: host.revision() };
  };
  try {
    // The exact geometry engine starts once, on the first call (a no-op after that).
    await initManifold().catch(() => undefined);
    if (options.ifRevision !== undefined && options.ifRevision !== host.revision() && !READ_ONLY.has(name)) {
      throw new AgentError(`The model changed since you looked (revision ${host.revision()}, you had ${options.ifRevision}).`, 'Call scene_get again and redo your plan.');
    }
    const spec = toolByName(name);
    if (!spec) throw new AgentError(`Unknown tool "${name}".`, `Tools: ${TOOL_SPECS.map((t) => t.name).join(', ')}`);

    if (personsOwn(name) && options.who !== 'person') throw refusal(name);

    args = soundArgs(spec.inputSchema, args);
    if (name === 'batch') {
      const made = await runBatch(host, args as any, options.who);
      return made.ok && made.changed ? { ...made, ...stillWrong(host.getDoc()) } : made;
    }

    // A try takes its time, so it cannot be one of the instant tools below; it reads the model and changes nothing.
    if (name === 'physics_try') return { ok: true, result: await tryOut(host.getDoc(), ((args && typeof args === 'object' ? args : {}) as TryArgs)), changed: false, revision: host.revision() };

    if (name === 'physics_check') {
      const was = host.getDoc();
      const revision = host.revision();
      const made = (args as { fix?: unknown })?.fix === true ? mended(was, host.newIds()) : { doc: was, mended: [] };
      const result = await checkWorks(made.doc);
      if (made.doc !== was) {
        if (host.revision() !== revision) throw new AgentError('The model changed while this was being worked out.', 'Call it again.');
        host.setDoc(made.doc);
      }
      return { ok: true, result: { ...result, ...(made.mended.length ? { mended: made.mended } : {}) }, changed: made.doc !== was, revision: host.revision() };
    }

    if (name === 'physics_load') return { ok: true, result: await loadTest(host.getDoc(), ((args && typeof args === 'object' ? args : {}) as LoadArgs)), changed: false, revision: host.revision() };

    if (name === 'circuit_run') return { ok: true, result: await runCircuit(host.getDoc(), ((args && typeof args === 'object' ? args : {}) as CircuitRunArgs)), changed: false, revision: host.revision() };

    // A design is checked, tested and compiled in its own time too.
    if (name.startsWith('design_')) {
      const was = host.getDoc();
      const revision = host.revision();
      const { doc, result } = await runDesignTool(was, name, (args && typeof args === 'object' ? args : {}) as Record<string, any>, host);
      const changed = doc !== was;
      // Someone else's edit while this was being worked out is not written over.
      if (changed && host.revision() !== revision) throw new AgentError('The model changed while this was being worked out.', 'Call it again.');
      if (changed) host.setDoc(doc);
      return { ok: true, result, changed, revision: host.revision() };
    }

    if (spec.uiOnly) {
      if (!host.ui) throw new AgentError(`"${name}" needs the live app (it needs a screen).`, 'The headless engine has no view.');
      const result = await host.ui(name, (args as Record<string, any>) ?? {});
      return { ok: true, result, changed: false, revision: host.revision() };
    }

    if (name === 'doc_set' || name === 'doc_clear') dropWaiting(host);
    const { doc, result, changed, extra } = runOne(host, host.getDoc(), host.newIds(), name, args);
    if (changed) host.setDoc(doc);
    const shapes = extra ?? mentionedShapes(doc, result).map((b) => summarize(doc, b));
    return { ok: true, result, shapes: shapes.length ? shapes : undefined, changed, revision: host.revision(), ...(LOOKS.has(name) ? stillWrong(doc) : {}) };
  } catch (e) {
    return fail(e);
  }
}

/** Where a model is looked at, what in it cannot work yet is said as well: a wheel welded on looks just like one that turns. */
const LOOKS = new Set(['render', 'scene_view', 'physics_get', 'joint_set', 'group_create']);
function stillWrong(doc: Doc): { cannotWorkYet?: string[] } {
  const lines = faultLines(faultsOf(doc));
  return lines.length ? { cannotWorkYet: lines } : {};
}

interface One {
  doc: Doc;
  result: unknown;
  changed: boolean;
  extra?: ShapeSummary[];
}

/** One non-UI tool against `doc`, without committing anything. */
function runOne(host: AgentHost, doc: Doc, ids: IdGen, name: string, args: unknown): One {
  const a = (args && typeof args === 'object' ? args : {}) as Record<string, any>;
  switch (name) {
    case 'doc_get':
      return { doc, result: savedDoc(doc), changed: false };
    case 'doc_set': {
      const next = parseDoc(a.doc);
      const lost = lostIn(a.doc);
      if (lost) throw new AgentError(`${lost} of the shapes in doc cannot be drawn.`, 'Each needs points (three or more {x, y}, mm) and an extrusionHeight above 0.');
      if (!next) throw new AgentError('doc must be a document from doc_get: { bodies: [...], groups: [...], repeats: [...], library: [...] }.');
      return { doc: next, result: { shapes: next.bodies.filter((b) => !b.repeatOf).length }, changed: true };
    }
    case 'doc_clear':
      return { doc: emptyDoc(), result: { cleared: doc.bodies.length }, changed: true };
    case 'history_log': {
      const log = host.commandLog?.() ?? [];
      const last = Math.max(1, Math.min(100, Math.round(Number(a.last ?? 20)) || 20));
      const since = a.since_revision === undefined ? -1 : Number(a.since_revision);
      const entries = log.filter((r) => r.revision > since).slice(-last);
      return { doc, result: { commands: entries, total: log.length }, changed: false };
    }
    case 'history_undo': {
      const ok = host.undo();
      if (!ok) throw new AgentError('Nothing to undo.');
      return { doc: host.getDoc(), result: { undone: true }, changed: false };
    }
    case 'history_redo': {
      const ok = host.redo();
      if (!ok) throw new AgentError('Nothing to redo.');
      return { doc: host.getDoc(), result: { redone: true }, changed: false };
    }
    case 'export': {
      const bodies = doc.bodies;
      if (a.format === 'json') return { doc, result: { format: 'json', filename: 'craft3d.json', text: JSON.stringify(savedDoc(doc)) }, changed: false };
      if (a.format === 'obj') {
        const text = objText(bodies);
        if (!text) throw new AgentError('Nothing visible to export.');
        return { doc, result: { format: 'obj', filename: 'craft3d.obj', text }, changed: false };
      }
      if (a.format === 'stl') {
        const bytes = stlBytes(bodies);
        if (!bytes) throw new AgentError('Nothing visible to export.');
        return { doc, result: { format: 'stl', filename: 'craft3d.stl', encoding: 'base64', bytes: bytes.length, data: toBase64(bytes) }, changed: false };
      }
      if (a.format === '3mf') {
        const bytes = make3mf(doc);
        return { doc, result: { format: '3mf', filename: 'craft3d.3mf', encoding: 'base64', bytes: bytes.length, data: toBase64(bytes) }, changed: false };
      }
      if (a.format === 'glb') {
        let rig: Rig | undefined;
        if (a.rig) {
          rig = doc.rig;
          if (!rig) throw new AgentError('There is no skeleton to export.', 'Call rig_add, then rig_bind.');
          const binds = Object.values(rig.bind ?? {});
          if (!binds.length) throw new AgentError('No shape is bound to the skeleton yet.', 'Call rig_bind.');
          const stale = Object.entries(rig.bind ?? {}).filter(([, b]) => b.stale).map(([id]) => id);
          if (stale.length) throw new AgentError(`These shapes changed after they were bound: ${stale.join(', ')}.`, 'Call rig_bind again, then export.');
        }
        const bytes = glbBytes(bodies, { scale: a.scale, pivot: a.pivot, groups: doc.groups, hair: a.hair !== false, rig });
        if (!bytes) throw new AgentError('Nothing visible to export.');
        return { doc, result: { format: 'glb', filename: 'craft3d.glb', encoding: 'base64', bytes: bytes.length, data: toBase64(bytes), ...(rig ? { rig: { bones: rig.bones.length, shapes: Object.keys(rig.bind ?? {}).length } } : {}) }, changed: false };
      }
      if (a.format === 'csv') {
        const items = cutList(doc);
        if (!items.length) throw new AgentError('Nothing visible to make.');
        return { doc, result: { format: 'csv', filename: 'cut-list.csv', text: cutCSV(items) }, changed: false };
      }
      if (a.format === 'svg' || a.format === 'dxf') {
        const made = cutFiles(doc, a.format, stockOf(a));
        if (!made) throw new AgentError('Nothing in the model is flat enough to cut from a sheet, or none of it fits the sheet.', 'design_run with what ["make"] says what each part is made from.');
        return { doc, result: { format: made.filename.endsWith('.zip') ? 'zip' : a.format, filename: made.filename, encoding: 'base64', bytes: made.data.length, data: toBase64(made.data), sheets: made.sheets, ...(made.tooBig.length ? { tooBig: made.tooBig } : {}) }, changed: false };
      }
      throw new AgentError('format must be "stl", "3mf", "glb", "obj", "svg", "dxf", "csv" or "json".');
    }
    default: {
      const out = runDocTool({ doc, ids }, name, args);
      const made = out.doc === doc ? doc : settle(out.doc);
      if (made !== doc) soundChange(doc, made);
      return { doc: made, result: out.result, changed: out.doc !== doc };
    }
  }
}

async function runBatch(host: AgentHost, a: { commands?: { tool: string; args?: unknown }[]; atomic?: boolean }, who?: Who): Promise<ToolResponse> {
  const commands = a.commands;
  if (!Array.isArray(commands) || !commands.length) throw new AgentError('commands must be a non-empty list of { tool, args }.');
  const atomic = a.atomic !== false;
  const ids = host.newIds();
  let doc = host.getDoc();
  const results: unknown[] = [];
  const touched = new Set<string>();
  let changed = false;
  for (let i = 0; i < commands.length; i++) {
    const c = commands[i];
    if (typeof c?.tool !== 'string') throw new AgentError(`Command ${i} must be { tool, args }. Nothing was changed.`);
    const spec = toolByName(c.tool);
    if (spec && personsOwn(c.tool) && who !== 'person') {
      if (atomic) throw new AgentError(`Command ${i} (${c.tool}): ${refusal(c.tool).message} Nothing was changed.`);
      results.push({ ok: false, error: refusal(c.tool).message });
      continue;
    }
    if (!spec || c.tool === 'batch' || spec.uiOnly || c.tool === 'history_undo' || c.tool === 'history_redo') {
      const why = c.tool === 'batch' ? 'batches cannot be nested' : spec?.uiOnly ? 'screen commands cannot be batched' : c.tool.startsWith('history') ? 'undo and redo cannot be batched' : `unknown tool "${c.tool}"`;
      if (atomic) throw new AgentError(`Command ${i} (${c.tool}): ${why}. Nothing was changed.`);
      results.push({ ok: false, error: why });
      continue;
    }
    try {
      // Each command sees the model as the commands before it left it (ids returned earlier are valid here).
      const shim: AgentHost = { ...host, getDoc: () => doc };
      const one = runOne(shim, doc, ids, c.tool, soundArgs(spec.inputSchema, c.args));
      doc = one.doc;
      changed = changed || one.changed;
      results.push({ ok: true, result: one.result });
      mentionedShapes(doc, one.result).forEach((b) => touched.add(b.id));
    } catch (e) {
      const msg = e instanceof AgentError ? e.message : e instanceof Error ? e.message : String(e);
      if (atomic) {
        throw new AgentError(`Command ${i} (${c.tool}) failed: ${msg} Nothing was changed.`, e instanceof AgentError ? e.hint : undefined);
      }
      results.push({ ok: false, error: msg });
    }
  }
  if (changed) host.setDoc(doc);
  const shapes = [...touched].map((id) => doc.bodies.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b).slice(0, 20).map((b) => summarize(doc, b));
  return { ok: true, result: { results }, shapes: shapes.length ? shapes : undefined, changed, revision: host.revision() };
}
