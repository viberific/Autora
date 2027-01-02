/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AgentHost, ExecuteOptions, ToolResponse, execute } from './agent';
import { CommandEntry, CommandRecord, MAX_LOG, Who, describeEdit, summarizeArgs } from './commands';
import { Doc, IdGen, counterIds, emptyDoc, savedDoc, settle } from './doc';
import { dropWaiting, keepWaiting, waitingOf } from './designRun';
import { TOOL_SPECS, ToolSpec } from './tools';
import type { Aside } from '../project/desk';
import type { Body3D } from '../types';

/**
 * The whole modeller without a screen: a model, undo history and every tool an agent can call.
 * Runs in Node (scheduled jobs, hooks, servers) or in a browser tab.
 *
 *   const model = new Engine();
 *   const r = await model.execute('shape_add', { kind: 'box', width: 80, depth: 40, height: 30 });
 *   await model.execute('edge_bevel', { id: r.shapes![0].id, group: 'top', size: 4, style: 'round' });
 *   const stl = await model.execute('export', { format: 'stl' });
 */
/** Whether two models are the same to the last number, so that a turn right round is no step to undo. What was not touched is the same object, so this is quick. */
function sameModel(a: Doc, b: Doc): boolean {
  if (a.bodies.length !== b.bodies.length) return false;
  const same = (x: unknown, y: unknown) => x === y || JSON.stringify(x) === JSON.stringify(y);
  const { bodies: _a, ...restA } = a;
  const { bodies: _b, ...restB } = b;
  return a.bodies.every((x, i) => {
    const y = b.bodies[i];
    if (x === y) return true;
    if (x.id !== y.id || x.mesh !== y.mesh) return false;
    return same({ ...x, mesh: undefined }, { ...y, mesh: undefined });
  }) && [...new Set([...Object.keys(restA), ...Object.keys(restB)])].every((k) => same(restA[k as keyof typeof restA], restB[k as keyof typeof restB]));
}

/** A call as it goes to another thread: the model it is for and everything the call stands on, as plain data. */
export interface Job {
  doc: Doc;
  revision: number;
  name: string;
  args: unknown;
  who?: Who;
  /** What the last design_set sent and could not use. */
  waiting?: Aside;
}
/** What comes back. Of the model only what the call changed: a shape it left alone is its number in the job's list. */
export interface JobDone {
  res: ToolResponse;
  doc?: Omit<Doc, 'bodies'> & { bodies: (Body3D | number)[] };
  waiting?: Aside;
}

/** Runs a job on a model of its own: what the other thread does (server/cadworker.ts). */
export async function doJob(job: Job): Promise<JobDone> {
  const engine = new Engine(job.doc, job.revision);
  if (job.waiting) keepWaiting(engine, job.waiting);
  const start = engine.getDoc();
  const at = new Map(job.doc.bodies.map((b, i) => [b, i]));
  const res = await engine.execute(job.name, job.args, { who: job.who });
  const doc = engine.getDoc();
  return { res, waiting: waitingOf(engine), ...(doc === start ? {} : { doc: { ...doc, bodies: doc.bodies.map((b) => at.get(b) ?? b) } }) };
}

interface RunOptions extends ExecuteOptions {
  /** Stops a call that is worked out elsewhere. */
  signal?: AbortSignal;
  /** Work it out on this thread, now: not behind the calls waiting for the other one. */
  here?: boolean;
}

/** What stays with the model it is about: its history, and the calls that are over before a message could be sent. */
const HERE = /^(history_|doc_get$|scene_get$|shape_get$|library_list$|library_share$)/;
/** How often a change is made again because somebody else changed the model meanwhile. */
const TRIES = 3;

export class Engine implements AgentHost {
  private doc: Doc;
  private past: Doc[] = [];
  private future: Doc[] = [];
  private rev = 0;
  private ids: IdGen;
  private listeners = new Set<(doc: Doc, revision: number) => void>();
  private log: CommandRecord[] = [];
  private count = 0;
  private watchers = new Set<(entry: CommandEntry) => void>();

  /** Where calls are worked out, when it is not here: on a thread of its own, so that a long one holds nothing else up. */
  elsewhere?: (job: Job, signal?: AbortSignal) => Promise<JobDone>;
  /** The calls that wait their turn: each starts from the model the one before it left. */
  private line: Promise<unknown> = Promise.resolve();

  constructor(doc: Doc = emptyDoc(), revision = 0) {
    this.doc = settle(doc);
    this.rev = revision;
    this.ids = counterIds(this.doc, revision + 1);
  }

  /** The tools an agent may call, as JSON-Schema specs (for MCP, or an LLM's tool list). */
  static readonly tools: ToolSpec[] = TOOL_SPECS.filter((t) => !t.uiOnly && t.authority !== 'person');

  get tools(): ToolSpec[] {
    return Engine.tools;
  }

  getDoc = () => this.doc;
  revision = () => this.rev;
  newIds = () => this.ids;

  /** Commits a model. With `who` the change is also logged as a command of that name (the window sends whole models, so it is described from the difference). */
  setDoc = (doc: Doc, who?: Who) => {
    if (doc === this.doc || sameModel(doc, this.doc)) return;
    const before = this.doc;
    this.past.push(this.doc);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.doc = settle(doc);
    this.ids = counterIds(this.doc, this.rev + 1);
    this.rev++;
    if (who) this.record({ name: who === 'person' ? 'person_edit' : 'agent_edit', who, ok: true, changed: true, summary: describeEdit(before, this.doc), before, after: this.doc });
    this.listeners.forEach((fn) => fn(this.doc, this.rev));
  };

  undo = () => {
    const prev = this.past.pop();
    if (!prev) return false;
    this.future.push(this.doc);
    this.doc = prev;
    this.rev++;
    this.listeners.forEach((fn) => fn(this.doc, this.rev));
    return true;
  };

  redo = () => {
    const next = this.future.pop();
    if (!next) return false;
    this.past.push(this.doc);
    this.doc = next;
    this.rev++;
    this.listeners.forEach((fn) => fn(this.doc, this.rev));
    return true;
  };

  /** Runs a tool. Never throws: errors come back as { ok: false, error, hint }. */
  async execute(name: string, args: unknown = {}, options?: RunOptions): Promise<ToolResponse> {
    if (this.elsewhere && !options?.here && options?.ifRevision === undefined) {
      const turn = this.line.then(() => (HERE.test(name) ? this.now(name, args, options) : this.away(name, args, options)));
      this.line = turn.catch(() => undefined);
      return turn;
    }
    return this.now(name, args, options);
  }

  private async now(name: string, args: unknown, options?: RunOptions): Promise<ToolResponse> {
    const before = this.doc;
    const res = await execute(this, name, args, options);
    this.note(name, args, options?.who, res, before);
    return res;
  }

  /** One call worked out on the other thread, and what it changed put into this model. */
  private async away(name: string, args: unknown, options?: RunOptions): Promise<ToolResponse> {
    for (let n = 1; ; n++) {
      const before = this.doc;
      const from = this.rev;
      let done: JobDone;
      try {
        done = await this.elsewhere!({ doc: before, revision: from, name, args, who: options?.who, waiting: waitingOf(this) }, options?.signal);
      } catch (e) {
        done = { res: { ok: false, error: e instanceof Error ? e.message : String(e), changed: false, revision: this.rev } };
        this.note(name, args, options?.who, done.res, before);
        return done.res;
      }
      // Somebody else's edit meanwhile is not written over: the call is worked out again on the model as it is now.
      if (done.doc && this.rev !== from) {
        if (n < TRIES) continue;
        const res: ToolResponse = { ok: false, error: 'The model changed while this was being worked out.', hint: 'Call it again.', changed: false, revision: this.rev };
        this.note(name, args, options?.who, res, this.doc);
        return res;
      }
      if (done.waiting) keepWaiting(this, done.waiting); else dropWaiting(this);
      if (done.doc) this.setDoc({ ...done.doc, bodies: done.doc.bodies.map((b) => (typeof b === 'number' ? before.bodies[b] : b)) });
      const res = { ...done.res, revision: this.rev };
      this.note(name, args, options?.who, res, before);
      return res;
    }
  }

  private note(name: string, args: unknown, who: Who | undefined, res: ToolResponse, before: Doc): void {
    // Reading is not a command; history_undo and history_redo are recorded too, so the log says how the model got where it is.
    const readOnly = Engine.tools.find((t) => t.name === name)?.readOnly || TOOL_SPECS.find((t) => t.name === name)?.readOnly;
    if (!readOnly) {
      this.record({
        name,
        who: who ?? 'agent',
        ok: res.ok,
        changed: res.changed || this.doc !== before,
        summary: res.ok ? summarizeArgs(name, args) : `${summarizeArgs(name, args)}: ${res.error ?? 'failed'}`.slice(0, 160),
        ...(this.doc !== before ? { before, after: this.doc } : {}),
      });
    }
  }

  /** The commands made so far, oldest first, without the models they carry. */
  commandLog = (): CommandEntry[] => this.log.map(({ before: _b, after: _a, ...entry }) => entry);

  /** Be told of every command as it is logged. Returns the way to stop. */
  onCommand = (fn: (entry: CommandEntry) => void): (() => void) => {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  };

  /**
   * Puts the model back as it was before command `n` (a new change on top, so it can itself be undone; the log keeps the whole
   * story). False when that command did not change anything or is no longer kept.
   */
  revertTo = (n: number, who: Who = 'person'): boolean => {
    const rec = this.log.find((r) => r.n === n);
    if (!rec?.before) return false;
    const before = this.doc;
    this.setDoc(rec.before);
    if (this.doc !== before) this.record({ name: 'history_revert', who, ok: true, changed: true, summary: `back to before command ${n} (${rec.name})`, before, after: this.doc });
    return true;
  };

  private record(r: Omit<CommandRecord, 'n' | 'revision' | 'at'>) {
    const rec: CommandRecord = { ...r, n: ++this.count, revision: this.rev, at: Date.now() };
    this.log.push(rec);
    if (this.log.length > MAX_LOG) this.log.shift();
    const { before: _b, after: _a, ...entry } = rec;
    this.watchers.forEach((fn) => fn(entry));
  }

  /** Be told whenever the model changes. Returns the way to stop. */
  subscribe(fn: (doc: Doc, revision: number) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  toJSON() {
    return savedDoc(this.doc);
  }
}
