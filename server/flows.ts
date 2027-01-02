/**
 * Running a flow: the blocks of src/lib/flows/blocks.ts, one after another, with nothing in between that guesses.
 *
 * Every block here does the same thing every time it is given the same things. The two that do not -- "Ask AI" and
 * "Have the agent" -- go through `io`, are checked against the automation budget first, and what they cost is added to
 * the run. Everything that touches the world (the network, files, the shell, a notice) is in `io` too, so this file can
 * be tested with nothing real behind it (tests/flows.test.ts).
 *
 * Limits, so a flow written in a hurry cannot run away: a run does at most MAX_BLOCKS blocks, a loop goes round at most
 * MAX_LOOP times, a wait is at most ten minutes, a value is at most MAX_VALUE characters, and one automation can start
 * another only RUN_DEPTH deep.
 */

import { blockDef, type FlowRun, type FlowStep, type FlowWhen } from "../src/lib/flows/blocks";
import { describeChange, MAX_TRIES } from "./scheduler";

export interface FlowIO {
  /** A web page's words (HTML made into text), or any other answer as it came. */
  getPage: (url: string) => Promise<string>;
  /** What an address answers, as it is. */
  getData: (url: string) => Promise<string>;
  request: (method: string, url: string, body: string) => Promise<{ status: number; text: string }>;
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, text: string, append: boolean) => Promise<void>;
  shell: (command: string) => Promise<{ ok: boolean; output: string }>;
  notify: (message: string, ok: boolean) => void;
  /** One model call, no tools. */
  ai: (question: string, about: string) => Promise<{ text: string; usd: number }>;
  /** A whole agent turn in a chat of its own. */
  agent: (task: string) => Promise<{ ok: boolean; text: string; usd: number; session: string | null }>;
  /** Another automation, by id; null when there is none. */
  runFlow: (id: string, depth: number) => Promise<FlowRun | null>;
  /** Why a model may not be woken now (the day's automation budget is spent), or null. */
  budgetRefusal: () => string | null;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  now: () => number;
}

/** What a run is handed: the flow's parts it reads, and its memory, which it changes. */
export interface Runnable {
  id: string;
  name: string;
  when: FlowWhen;
  steps: FlowStep[];
  memory: Record<string, string>;
  /** How many runs before this one. */
  runCount: number;
}

const MAX_BLOCKS = 5000;
const MAX_LOOP = 1000;
const MAX_VALUE = 500_000;
const MAX_WAIT_MS = 10 * 60_000;
export const RUN_DEPTH = 3;

class Stop extends Error {
  constructor(readonly ok: boolean, message: string) { super(message); }
}

const clip = (s: string) => (s.length > MAX_VALUE ? s.slice(0, MAX_VALUE) : s);
const preview = (s: string) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > 160 ? `${one.slice(0, 157)}…` : one;
};
const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

/** The values a run can see, by name, case and spacing ignored. */
class Values {
  private map = new Map<string, string>();
  set(name: string, value: string) { if (name.trim()) this.map.set(key(name), clip(value)); }
  get(name: string): string | undefined { return this.map.get(key(name)); }
  has(name: string) { return this.map.has(key(name)); }
}

/** {name} replaced by its value; a name nothing has made is left as it was written, so the mistake shows. */
export function fill(text: string, values: { get: (name: string) => string | undefined }): string {
  return text.replace(/\{([^{}\n]{1,60})\}/g, (whole, name: string) => values.get(name) ?? whole);
}

/** The first number in some text, reading "1,299.00", "$12" and "-3.5" as people write them. */
export function numberIn(text: string): number | null {
  const m = /-?\d[\d,]*(?:\.\d+)?|-?\.\d+/.exec(text);
  if (!m) return null;
  const n = Number(m[0].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/**
 * Arithmetic, and nothing else: numbers, + - * / %, brackets, and round, floor, ceil, abs, min, max. Read by hand
 * rather than handed to anything that evaluates code: a sum is written by a person or a model, and it must not be able
 * to do anything but add up.
 */
export function workOut(sum: string): number {
  const src = sum.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/[$€£¥%](?=\s*\d)/g, "");
  let i = 0;
  const peek = () => { while (src[i] === " ") i++; return src[i]; };
  const fail = (why: string): never => { throw new Error(why); };
  const FNS: Record<string, (...a: number[]) => number> = {
    round: (x, d = 0) => { const f = 10 ** d; return Math.round(x * f) / f; },
    floor: Math.floor, ceil: Math.ceil, abs: Math.abs, min: Math.min, max: Math.max,
  };
  const primary = (): number => {
    const c = peek();
    if (c === "(") { i++; const v = expr(); if (peek() !== ")") fail("a bracket is not closed"); i++; return v; }
    if (c === "-") { i++; return -primary(); }
    if (c === "+") { i++; return primary(); }
    const num = /^(\d+(?:\.\d+)?|\.\d+)/.exec(src.slice(i));
    if (num) { i += num[0].length; return Number(num[0]); }
    const word = /^[a-z]+/i.exec(src.slice(i));
    if (word && FNS[word[0].toLowerCase()]) {
      i += word[0].length;
      if (peek() !== "(") fail(`${word[0]} needs brackets`);
      i++;
      const args: number[] = [];
      if (peek() !== ")") { args.push(expr()); while (peek() === ",") { i++; args.push(expr()); } }
      if (peek() !== ")") fail("a bracket is not closed");
      i++;
      return FNS[word[0].toLowerCase()](...args);
    }
    return fail(c === undefined ? "the sum ends too soon" : `"${src.slice(i, i + 12)}" is not a number`);
  };
  const term = (): number => {
    let v = primary();
    for (;;) {
      const c = peek();
      if (c === "*" || c === "×") { i++; v *= primary(); } else if (c === "/" || c === "÷") { i++; v /= primary(); } else if (c === "%") { i++; v %= primary(); } else return v;
    }
  };
  const expr = (): number => {
    let v = term();
    for (;;) {
      const c = peek();
      if (c === "+") { i++; v += term(); } else if (c === "-") { i++; v -= term(); } else return v;
    }
  };
  const result = expr();
  if (peek() !== undefined) fail(`"${src.slice(i, i + 12)}" does not belong in a sum`);
  if (!Number.isFinite(result)) fail("the answer is not a number (a division by nothing?)");
  return result;
}

/** A number as a person writes it: no float noise. */
function show(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(6)));
}

/** A field of JSON data by its path: items.0.price, items[0].price, or "" for the whole. */
export function pickPath(data: string, path: string): string {
  let node: unknown;
  try { node = JSON.parse(data); } catch { throw new Error("that is not JSON data, so there are no fields to pick"); }
  for (const part of path.replace(/\[(\d+)\]/g, ".$1").split(".").map((p) => p.trim()).filter(Boolean)) {
    if (node === null || typeof node !== "object") throw new Error(`there is nothing at "${part}"`);
    node = Array.isArray(node) && /^-?\d+$/.test(part) ? node.at(Number(part)) : (node as Record<string, unknown>)[part];
    if (node === undefined) throw new Error(`there is no "${part}" in it`);
  }
  return typeof node === "string" ? node : JSON.stringify(node, null, 2);
}

/** The pieces a "for each" or "count" works through. */
export function piecesOf(text: string, unit: string): string[] {
  if (unit === "word" || unit === "words") return text.split(/\s+/).filter(Boolean);
  if (unit === "item" || unit === "items") {
    try {
      const data = JSON.parse(text);
      if (Array.isArray(data)) return data.map((x) => (typeof x === "string" ? x : JSON.stringify(x)));
    } catch { /* not a JSON list: one item per line */ }
  }
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

function compare(op: string, left: string, right: string): boolean {
  const l = left.trim();
  const r = right.trim();
  switch (op) {
    case "contains": return l.toLowerCase().includes(r.toLowerCase());
    case "not_contains": return !l.toLowerCase().includes(r.toLowerCase());
    case "is": return numericEqual(l, r) ?? l.toLowerCase() === r.toLowerCase();
    case "is_not": return !(numericEqual(l, r) ?? l.toLowerCase() === r.toLowerCase());
    case "more": case "less": {
      const a = numberIn(l);
      const b = numberIn(r);
      if (a === null || b === null) throw new Error(`"${preview(a === null ? l : r) || "(empty)"}" has no number in it to compare`);
      return op === "more" ? a > b : a < b;
    }
    case "starts": return l.toLowerCase().startsWith(r.toLowerCase());
    case "ends": return l.toLowerCase().endsWith(r.toLowerCase());
    case "matches": return regex(r).test(l);
    case "empty": return l === "";
    case "not_empty": return l !== "";
    default: throw new Error(`"${op}" is not a condition`);
  }
}

/** "200" is "200.0", but "v2" is not "2": numbers compare as numbers only when both sides are only a number. */
function numericEqual(a: string, b: string): boolean | null {
  const plain = /^-?[\d,]*\.?\d+$/;
  if (!plain.test(a) || !plain.test(b)) return null;
  return Number(a.replace(/,/g, "")) === Number(b.replace(/,/g, ""));
}

function regex(pattern: string, flags = "i"): RegExp {
  try { return new RegExp(pattern, flags); } catch { throw new Error(`"${pattern}" is not a pattern that can be read`); }
}

/** Run a flow. Never throws: whatever stops it is in the run it hands back. */
export async function runFlow(
  flow: Runnable,
  io: FlowIO,
  opts: { reason: FlowRun["reason"]; body?: string; depth?: number; signal?: AbortSignal; runId: string },
): Promise<FlowRun> {
  const started = io.now();
  const run: FlowRun = {
    id: opts.runId, at: Math.floor(started / 1000), finished: null, reason: opts.reason, ok: false, error: null, trace: [], spent: 0, session: null,
  };
  const values = new Values();
  const d = new Date(started);
  const p2 = (x: number) => String(x).padStart(2, "0");
  const today = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const time = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  for (const [name, value] of Object.entries(flow.memory)) if (!name.startsWith("seen:")) values.set(name, value);
  values.set("today", today);
  values.set("time", time);
  values.set("now", `${today} ${time}`);
  values.set("weekday", d.toLocaleDateString("en-GB", { weekday: "long" }));
  values.set("automation", flow.name);
  values.set("run number", String(flow.runCount + 1));
  if (flow.when.kind === "webhook" || opts.body !== undefined) values.set("webhook body", opts.body ?? "");
  let done = 0;

  const line = (step: FlowStep, ok: boolean, text: string, value?: string, t0 = io.now()) => {
    run.trace.push({ step: step.id, ok, text, ...(value !== undefined ? { value: preview(value) } : {}), ms: Math.max(0, io.now() - t0) });
    if (run.trace.length > 600) run.trace.splice(0, run.trace.length - 600);
  };

  const steps = async (list: FlowStep[] | undefined): Promise<void> => {
    for (const s of list ?? []) {
      if (opts.signal?.aborted) throw new Stop(false, "It was stopped.");
      if (s.off) continue;
      if (++done > MAX_BLOCKS) throw new Stop(false, `It did more than ${MAX_BLOCKS} blocks in one run, so it was stopped (a loop that never ends?).`);
      await one(s);
    }
  };

  /** The day's budget stopped this run before its model was asked. */
  let held = false;
  const one = async (s: FlowStep): Promise<void> => {
    const def = blockDef(s.kind);
    if (!def) return;
    const t0 = io.now();
    const a = (k: string) => fill(s.args[k] ?? "", values);
    const raw = (k: string) => (s.args[k] ?? "").trim();
    const save = (value: string, note: string) => {
      const name = raw(def.saves ?? "save");
      values.set(name, value);
      line(s, true, name ? `${note} → {${name}}` : note, value, t0);
    };
    const model = () => {
      const refused = io.budgetRefusal();
      if (refused) { held = true; throw new Error(refused); }
    };
    try {
      switch (s.kind) {
        case "get_page": {
          const url = a("url").trim();
          if (!/^https?:\/\//i.test(url)) throw new Error("a web page's address starts with http:// or https://");
          const text = await io.getPage(url);
          return save(text, `Got ${text.length.toLocaleString("en-US")} characters from ${url}`);
        }
        case "get_data": {
          const url = a("url").trim();
          if (!/^https?:\/\//i.test(url)) throw new Error("an address starts with http:// or https://");
          const text = await io.getData(url);
          return save(text, `Got ${text.length.toLocaleString("en-US")} characters of data`);
        }
        case "read_file": {
          const text = await io.readFile(a("path").trim());
          return save(text, `Read ${a("path").trim()}`);
        }
        case "run_command": {
          const out = await io.shell(a("command"));
          if (!out.ok) throw new Error(`the command failed: ${preview(out.output.split("\n").slice(-3).join(" ")) || "it printed nothing"}`);
          return save(out.output, "Ran the command");
        }
        case "between": {
          const text = a("source");
          const start = a("start");
          const end = a("end");
          const from = start ? text.toLowerCase().indexOf(start.toLowerCase()) : 0;
          if (from < 0) throw new Error(`"${start}" is not in the text`);
          const after = from + start.length;
          const to = end ? text.toLowerCase().indexOf(end.toLowerCase(), after) : -1;
          if (end && to < 0) throw new Error(`"${end}" does not come after "${start}"`);
          const cut = text.slice(after, to < 0 ? undefined : to).trim();
          return save(cut, "Took the text between");
        }
        case "find": {
          const text = a("source");
          const what = raw("what");
          let found: string;
          if (what === "number") {
            const n = numberIn(text);
            if (n === null) throw new Error("there is no number in it");
            found = show(n);
          } else if (what === "numbers") {
            found = [...text.matchAll(/-?\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, "")).join("\n");
          } else if (what === "line" || what === "lines") {
            const needle = a("text").toLowerCase();
            const hits = text.split(/\r?\n/).filter((l) => l.toLowerCase().includes(needle)).map((l) => l.trim());
            found = what === "line" ? hits[0] ?? "" : hits.join("\n");
          } else {
            const re = regex(a("pattern"), "gi");
            const hits = [...text.matchAll(re)].slice(0, 1000).map((m) => m[1] ?? m[0]);
            found = hits.join("\n");
          }
          return save(found, found ? "Found it" : "Found nothing");
        }
        case "pick": return save(pickPath(a("source"), a("path")), `Picked ${a("path") || "the whole"}`);
        case "replace": {
          const find = a("find");
          if (!find) throw new Error("say what to replace");
          return save(a("source").split(find).join(a("with")), "Replaced it");
        }
        case "change_case": {
          const text = a("source");
          const count = Math.max(1, Math.min(10_000, Math.floor(Number(a("lines")) || 5)));
          const lines = text.split(/\r?\n/);
          const out = raw("how") === "upper" ? text.toUpperCase()
            : raw("how") === "lower" ? text.toLowerCase()
              : raw("how") === "first" ? lines.slice(0, count).join("\n")
                : raw("how") === "last" ? lines.slice(-count).join("\n")
                  : text.trim();
          return save(out, "Tidied it");
        }
        case "set": return save(a("text"), "Set it");
        case "math": {
          const result = show(workOut(a("sum")));
          return save(result, `Worked it out: ${result}`);
        }
        case "count": {
          const text = a("source");
          const unit = raw("unit");
          const c = unit === "characters" ? text.length : piecesOf(text, unit).length;
          return save(String(c), `Counted ${c} ${unit}`);
        }
        case "append": {
          const name = raw("name");
          if (!name) throw new Error("say which value to add to");
          const before = values.get(name) ?? "";
          values.set(name, before ? `${before}\n${a("text")}` : a("text"));
          return line(s, true, `Added a line to {${name}}`, values.get(name), t0);
        }
        case "if": {
          const op = raw("op");
          const left = a("left");
          let holds: boolean;
          if (op === "changed" || op === "same") {
            const memo = `seen:${s.id}`;
            const tried = `${memo}:tries`;
            const before = flow.memory[memo];
            const remember = () => { flow.memory[memo] = clip(left); delete flow.memory[tried]; };
            if (before === undefined) {
              remember();
              line(s, true, "First look: remembered it, so there is nothing to compare with yet", undefined, t0);
              values.set("what changed", "");
              holds = op === "same";
              return steps(holds ? s.then : s.else);
            }
            const changed = before !== left;
            values.set("what changed", changed ? describeChange(before, left) : "");
            holds = op === "changed" ? changed : !changed;
            /* Remembered once what follows from the change has worked. Remembered before, a step that failed (or a budget
               that was spent) was the last anyone heard of it; now the next run sees the same change, MAX_TRIES times in all. */
            line(s, true, holds ? "Yes" : "No", undefined, t0);
            try {
              await steps(holds ? s.then : s.else);
            } catch (err) {
              // Not tried at all when the budget held it back.
              const tries = Number(flow.memory[tried] ?? 0) + (held ? 0 : 1);
              if ((err instanceof Stop && err.ok) || tries >= MAX_TRIES) remember();
              else if (changed) flow.memory[tried] = String(tries);
              throw err;
            }
            return remember();
          } else {
            holds = compare(op, left, a("right"));
          }
          line(s, true, holds ? "Yes" : "No", undefined, t0);
          return steps(holds ? s.then : s.else);
        }
        case "for_each": {
          const pieces = piecesOf(a("source"), raw("unit"));
          const name = raw("save") || "item";
          if (pieces.length > MAX_LOOP) throw new Error(`there are ${pieces.length} of them; a loop goes round at most ${MAX_LOOP} times`);
          line(s, true, `${pieces.length} ${raw("unit")}${pieces.length === 1 ? "" : "s"} to go through`, undefined, t0);
          for (let k = 0; k < pieces.length; k++) {
            values.set(name, pieces[k]);
            values.set("position", String(k + 1));
            await steps(s.then);
          }
          return;
        }
        case "repeat": {
          const times = Math.floor(Number(a("times")));
          if (!Number.isFinite(times) || times < 0) throw new Error("say how many times, as a number");
          if (times > MAX_LOOP) throw new Error(`a loop goes round at most ${MAX_LOOP} times`);
          line(s, true, `${times} time${times === 1 ? "" : "s"}`, undefined, t0);
          for (let k = 0; k < times; k++) {
            values.set("round", String(k + 1));
            await steps(s.then);
          }
          return;
        }
        case "wait": {
          const amount = Number(a("amount"));
          if (!Number.isFinite(amount) || amount < 0) throw new Error("say how long, as a number");
          const ms = Math.min(MAX_WAIT_MS, amount * (raw("unit") === "minutes" ? 60_000 : 1000));
          await io.sleep(ms, opts.signal);
          return line(s, true, `Waited ${show(ms / 1000)} seconds`, undefined, t0);
        }
        case "stop": {
          const ok = raw("how") !== "failed";
          const message = a("message").trim();
          line(s, ok, `Stopped here${message ? `: ${message}` : ""}`, undefined, t0);
          throw new Stop(ok, message || (ok ? "" : "It stopped itself as failed."));
        }
        case "remember": {
          const name = raw("name");
          if (!name) throw new Error("say what to call it");
          const value = a("text");
          flow.memory[name] = clip(value);
          values.set(name, value);
          return line(s, true, `Remembered {${name}} for next time`, value, t0);
        }
        case "forget": {
          const name = raw("name");
          for (const k of Object.keys(flow.memory)) if (key(k) === key(name)) delete flow.memory[k];
          values.set(name, "");
          return line(s, true, `Forgot {${name}}`, undefined, t0);
        }
        case "notify": {
          const message = a("message").trim() || flow.name;
          io.notify(message, true);
          return line(s, true, "Told you", message, t0);
        }
        case "write_file": {
          const append = raw("how") !== "replace";
          let text = a("text");
          if (append && !text.endsWith("\n")) text += "\n";
          await io.writeFile(a("path").trim(), text, append);
          return line(s, true, `${append ? "Added to" : "Wrote"} ${a("path").trim()}`, undefined, t0);
        }
        case "send_request": {
          const url = a("url").trim();
          if (!/^https?:\/\//i.test(url)) throw new Error("an address starts with http:// or https://");
          const method = raw("method") || "GET";
          const out = await io.request(method, url, ["POST", "PUT", "PATCH"].includes(method) ? a("body") : "");
          const name = raw("save");
          if (name) values.set(`${name} status`, String(out.status));
          return save(out.text, `${method} answered ${out.status}`);
        }
        case "run_flow": {
          const depth = (opts.depth ?? 0) + 1;
          if (depth > RUN_DEPTH) throw new Error(`automations may start each other only ${RUN_DEPTH} deep`);
          const id = raw("flow");
          if (!id) throw new Error("say which automation to run");
          if (id === flow.id) throw new Error("an automation cannot start itself");
          const other = await io.runFlow(id, depth);
          if (!other) throw new Error("there is no such automation any more");
          run.spent += other.spent;
          if (!other.ok) throw new Error(`it failed: ${other.error ?? "it did not finish"}`);
          return line(s, true, "Ran it", undefined, t0);
        }
        case "log": return line(s, true, a("text") || "(nothing)", undefined, t0);
        case "ask_ai": {
          model();
          const out = await io.ai(a("question"), a("source"));
          run.spent += out.usd;
          return save(out.text.trim(), `The model answered${out.usd ? ` ($${out.usd.toFixed(4)})` : ""}`);
        }
        case "ask_agent": {
          model();
          const out = await io.agent(a("task"));
          run.spent += out.usd;
          if (out.session) run.session = out.session;
          if (!out.ok) throw new Error(`the agent did not finish: ${preview(out.text) || "no reason given"}`);
          return save(out.text.trim(), `The agent replied${out.usd ? ` ($${out.usd.toFixed(3)})` : ""}`);
        }
      }
    } catch (err) {
      if (err instanceof Stop) throw err;
      const why = (err as Error)?.message ?? String(err);
      line(s, false, why, undefined, t0);
      throw new Stop(false, `"${def.title}" failed: ${why}`);
    }
  };

  try {
    await steps(flow.steps);
    run.ok = true;
  } catch (err) {
    if (err instanceof Stop) {
      run.ok = err.ok;
      run.error = err.ok ? null : err.message;
    } else {
      run.error = (err as Error)?.message ?? String(err);
    }
  }
  run.finished = Math.floor(io.now() / 1000);
  return run;
}
