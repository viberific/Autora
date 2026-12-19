/**
 * The harness log: what broke on Autora's own side, written down so it can be fixed.
 *
 * The person, 2026-12-18: "if there's a harness failure, then it needs to go into some sort of file that we can fix
 * things. And it needs to be clear that there's something that's broken with the harness itself. I don't want the model
 * selection to be affected by that."
 *
 * A failure is sorted when it happens (`classifyFailure`):
 *  - harness: a tool server that would not start or dropped its connection, a tool that timed out or crashed inside
 *    Autora, a schema Autora could not use, the network or the proxy. Logged here, one line per tool and kind of error,
 *    with how often and when it was last seen. Never counted against a model (server/modelscore.ts).
 *  - model: the call itself was wrong (a tool that does not exist, arguments that do not fit, a garbled call). Counted
 *    against the model that made it.
 *  - unclear: anything else (a command that exited non-zero, a site that said 404, a file that was not there). Neither
 *    logged nor counted: a guess either way would teach the router the wrong thing.
 *
 * Kept as harness-issues.json (for the app) and harness-issues.md (to read or hand to whoever fixes it) in the state
 * directory, beside the settings.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { readDoc, saveDoc } from "./store";
import { isInputMistake } from "./toolhealth";
import { stateDir } from "./state";
import { errorMessage } from "../src/lib/errors";

type Fault = "harness" | "model" | "unclear";

interface HarnessIssue {
  id: string;
  tool: string;
  /** What kind of failure, in a few words: "timed out", "connection dropped". */
  kind: string;
  /** The error as it was last seen, first line only. */
  error: string;
  count: number;
  firstSeen: number;
  lastSeen: number;
  /** Marked fixed on the Status page; a new occurrence after this opens it again. */
  fixedAt?: number;
}

const KEEP = 200;
const issues: Record<string, HarnessIssue> = readDoc<Record<string, HarnessIssue>>("harness-issues") ?? {};

/* ---- sorting a failure ---------------------------------------------------------------------------------------- */

/** The call was wrong: the model's doing. */
const MODEL: Array<[RegExp, string]> = [
  [/-32602|\binvalid (?:params|arguments?|input)\b|validation (?:error|failed)|required (?:property|field|argument|parameter)|missing required|is a required|must (?:be|have) (?:a|an|one of|of type)|expected \w+,? (?:but )?(?:got|received)/i, "bad arguments"],
];

/** Something on Autora's side broke. Checked after MODEL, so an MCP server's own "invalid arguments" stays the model's. */
const HARNESS: Array<[RegExp, string, ((tool: string) => boolean)?]> = [
  [/connection\b.{0,40}?\b(?:dropped|closed|refused|reset|lost)\b|ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|fetch failed|network (?:error|is unreachable)|ENETUNREACH|-32000/i, "connection dropped"],
  [/\bproxy\b|\b407\b|tunnel(?:ing)? (?:socket|connection)/i, "proxy"],
  [/could not (?:start|launch|connect to|reach) (?:the |its )?(?:server|tool|mcp|process|browser)|failed to (?:start|launch|connect)|did not start|is not connected|not connected yet|is (?:not running|asleep)|spawn \S+ ENOENT|server (?:crashed|exited|is down|stopped)|process exited/i, "could not start or reach"],
  [/\b(?:TypeError|ReferenceError|SyntaxError|RangeError)\b|is not a function|Cannot read propert|of undefined|Cannot find module|Maximum call stack|out of memory|internal error|-32603/i, "crashed inside Autora"],
  [/(?:invalid|unsupported|bad) (?:input |output )?schema|outputSchema|structuredContent|schema (?:could not|was not valid)/i, "bad schema"],
  /* A tool that ran past its time. Not the terminal (a command that runs on is the command's) or an outside request (a slow site is the site's). */
  [/\bgave up after \d+s\b|\btimed? ?out\b|-32001|did not (?:answer|respond|finish)\b.{0,80}?\b(?:in time|within)|not responding|stopped answering/i, "timed out", (tool) => tool !== "terminal" && tool !== "http_request"],
  /* A tool server answering with its own server error. An outside site's 5xx is the site's, and is left unclear. */
  [/\b(?:HTTP |status |error )?5\d\d\b(?: (?:Internal|Bad Gateway|Service Unavailable|Gateway Timeout))?/i, "server error", (tool) => tool.startsWith("mcp__")],
];

/** Harness, model, or unclear, and why in a few words. */
export function classifyFailure(tool: string, text: string): { fault: Fault; reason: string } {
  const said = String(text ?? "");
  const first = said.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  if (isInputMistake(first)) return { fault: "model", reason: "arguments that did not fit" };
  for (const [pattern, reason] of MODEL) if (pattern.test(said)) return { fault: "model", reason };
  for (const [pattern, reason, only] of HARNESS) {
    if (only && !only(tool)) continue;
    if (pattern.test(said)) return { fault: "harness", reason };
  }
  return { fault: "unclear", reason: "" };
}

/* ---- the log -------------------------------------------------------------------------------------------------- */

/** The first line of an error with the parts that change every time (numbers, ids, paths) left out, so one fault is one line. */
function shapeOf(error: string): string {
  return error
    .replace(/\b[0-9a-f]{8,}\b/gi, "#")
    .replace(/\d+/g, "N")
    .replace(/(?:\/[\w.-]+){2,}/g, "<path>")
    .slice(0, 160);
}

const firstLine = (text: string) => (String(text ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "").slice(0, 300);

/** Write a harness failure down (or count it again). Returns the issue, so the chat can point at it. */
export function recordHarnessIssue(tool: string, kind: string, error: string, at = Math.floor(Date.now() / 1000)): HarnessIssue {
  const line = firstLine(error);
  const id = crypto.createHash("sha1").update(`${tool}\n${kind}\n${shapeOf(line)}`).digest("hex").slice(0, 10);
  const had = issues[id];
  const issue: HarnessIssue = had
    ? { ...had, error: line || had.error, count: had.count + 1, lastSeen: at }
    : { id, tool, kind, error: line, count: 1, firstSeen: at, lastSeen: at };
  delete issue.fixedAt;
  issues[id] = issue;
  /* The oldest settled ones go first when the log is full. */
  const all = Object.values(issues);
  if (all.length > KEEP) {
    all.sort((a, b) => Number(!a.fixedAt) - Number(!b.fixedAt) || a.lastSeen - b.lastSeen);
    for (const old of all.slice(0, all.length - KEEP)) delete issues[old.id];
  }
  persist();
  return issue;
}

/** Open issues first, then the most recent. */
export function harnessIssues(): HarnessIssue[] {
  return Object.values(issues).sort((a, b) => Number(Boolean(a.fixedAt)) - Number(Boolean(b.fixedAt)) || b.lastSeen - a.lastSeen);
}

export function markHarnessFixed(id: string, at = Math.floor(Date.now() / 1000)): HarnessIssue | null {
  const issue = issues[id];
  if (!issue) return null;
  issue.fixedAt = at;
  persist();
  return issue;
}

const when = (s: number) => new Date(s * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";

/** The log as a page to read: what is broken, how often, and since when. */
export function harnessMarkdown(): string {
  const list = harnessIssues();
  const open = list.filter((i) => !i.fixedAt);
  const lines = [
    "# Autora harness issues",
    "",
    "Things that broke on Autora's own side: a tool server, a timeout, a crash, the network. These are not the model's",
    "mistakes and never count against a model when Automatic chooses one. Fix them here; mark one fixed on the Status page.",
    "",
    open.length ? `${open.length} open.` : "Nothing open.",
    "",
  ];
  for (const i of list) {
    lines.push(`## ${i.fixedAt ? "[fixed] " : ""}${i.tool}: ${i.kind}`);
    lines.push("");
    lines.push(`- Error: ${i.error || "(no message)"}`);
    lines.push(`- Seen: ${i.count} time${i.count === 1 ? "" : "s"}, last ${when(i.lastSeen)}, first ${when(i.firstSeen)}`);
    if (i.fixedAt) lines.push(`- Marked fixed: ${when(i.fixedAt)}`);
    lines.push(`- Id: ${i.id}`);
    lines.push("");
  }
  return lines.join("\n");
}

let mdTimer: NodeJS.Timeout | null = null;
function persist(): void {
  saveDoc("harness-issues", () => issues);
  if (mdTimer) return;
  mdTimer = setTimeout(() => {
    mdTimer = null;
    try {
      fs.writeFileSync(path.join(stateDir(), "harness-issues.md"), harnessMarkdown(), { mode: 0o600 });
    } catch (err) {
      console.warn(`[harness] could not write harness-issues.md: ${errorMessage(err)}`);
    }
  }, 500);
  mdTimer.unref?.();
}

export function harnessRoutes(app: Express): void {
  app.get("/api/harness-issues", (req: Request, res: Response) => {
    if (req.query.format === "md") return res.type("text/markdown").send(harnessMarkdown());
    res.json({ issues: harnessIssues() });
  });
  app.post("/api/harness-issues/:id/fixed", (req: Request, res: Response) => {
    const issue = markHarnessFixed(String(req.params.id));
    if (!issue) return res.status(404).json({ error: "No such issue" });
    res.json({ ok: true, issue });
  });
}

/** For the tests: start from nothing. */
export function resetHarnessIssues(): void {
  for (const key of Object.keys(issues)) delete issues[key];
  persist();
}
