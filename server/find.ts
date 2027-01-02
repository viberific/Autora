/**
 * Find anything: one search over the chats (their names and what was said in them), the saved files, the notebooks, the
 * memories and the skills. The box it fills is src/components/FindBox.tsx (Ctrl+K).
 *
 * What was said is read from each chat's own log, newest chat first, a line at a time, for a second at most: there is no
 * index to keep in step, and a log that is not reached is said so (`partial`) rather than passed off as "nothing there".
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Express, Request, Response } from "express";
import { listArtifacts } from "./artifacts";
import type { MemoryRecord } from "./memory";
import { listNotebooks } from "./notebooks";
import { listSkills } from "./skills";
import { stateDir } from "./state";

type FindKind = "chat" | "said" | "file" | "notebook" | "memory" | "skill";
interface FindHit {
  kind: FindKind;
  /** What to open: a chat's id, a file's, a notebook's, a memory's, a skill's name. */
  id: string;
  title: string;
  /** The words around what was found. */
  text?: string;
  ts?: number;
  /** For `said`: the turn it was said in, by the seq of its message. */
  turn?: number;
  /** For `memory`: which part of the Mind it is in. */
  bucket?: string;
}

const PER_KIND = 8;
const SAID_PER_CHAT = 2;
const READ_MS = 1_000;

/** The words asked for. All of them have to be there, in any order. */
const wordsOf = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);

/** A line of the text around the first word found in it. */
export function snippet(text: string, words: readonly string[], room = 120): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const low = flat.toLowerCase();
  const at = Math.max(0, Math.min(...words.map((w) => low.indexOf(w)).filter((i) => i >= 0), flat.length));
  const from = at <= 40 ? 0 : flat.indexOf(" ", at - 40) + 1;
  const cut = flat.slice(from, from + room).trimEnd();
  return `${from > 0 ? "…" : ""}${cut}${from + room < flat.length ? "…" : ""}`;
}

/** Where the words were said in one chat: the turn, and who said it in which words. Newest last, as the log is. */
async function saidIn(id: string, words: readonly string[], until: number, stopped: () => boolean): Promise<{ hits: { turn: number; text: string; ts: number }[]; whole: boolean }> {
  const hits: { turn: number; text: string; ts: number }[] = [];
  let turn = 0, reply = "", ts = 0;
  const look = (text: string) => {
    const low = text.toLowerCase();
    if (turn && words.every((w) => low.includes(w)) && hits.at(-1)?.turn !== turn) hits.push({ turn, text: snippet(text, words), ts });
  };
  const input = fs.createReadStream(path.join(stateDir(), "sessions", id, "events.jsonl"), { encoding: "utf8", highWaterMark: 256 * 1024 });
  try {
    for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
      if (Date.now() > until || stopped()) return { hits, whole: false };
      // Only what was said is read; a log is mostly steps and pictures, and parsing those is what would take the time.
      const head = line.slice(0, 400);
      const user = head.includes('"turn.user"');
      if (!user && !head.includes('"turn.agent.text"')) continue;
      let e: { kind?: string; seq?: number; ts?: number; payload?: { text?: string; shown?: string; retract?: boolean } };
      try { e = JSON.parse(line); } catch { continue; }
      if (e.kind === "turn.user") {
        look(reply);
        reply = "";
        turn = Number(e.seq) || 0;
        ts = Number(e.ts) || 0;
        look(String(e.payload?.shown ?? e.payload?.text ?? ""));
      } else if (e.kind === "turn.agent.text" && !e.payload?.retract) {
        reply += String(e.payload?.text ?? "");
      }
    }
    look(reply);
  } catch {
    // No log yet, or one that went while it was read: nothing was said there.
  } finally {
    input.destroy();
  }
  return { hits, whole: true };
}

async function find(q: string, from: {
  chats: readonly { id: string; title: string; ts: number }[];
  memories: readonly MemoryRecord[];
  stopped?: () => boolean;
}): Promise<{ hits: FindHit[]; partial: boolean }> {
  const words = wordsOf(q);
  if (words.length === 0) return { hits: [], partial: false };
  const has = (...texts: (string | undefined)[]) => { const low = texts.join(" ").toLowerCase(); return words.every((w) => low.includes(w)); };
  const chats = [...from.chats].sort((a, b) => b.ts - a.ts);
  const hits: FindHit[] = [];
  const add = (list: FindHit[]) => hits.push(...list.slice(0, PER_KIND));
  add(chats.filter((c) => has(c.title)).map((c) => ({ kind: "chat", id: c.id, title: c.title, ts: c.ts })));
  add(listArtifacts().filter((a) => has(a.name, a.note)).sort((a, b) => b.ts - a.ts)
    .map((a) => ({ kind: "file", id: a.id, title: a.name, ...(a.note ? { text: snippet(a.note, words) } : {}), ts: a.ts })));
  add(listNotebooks().flatMap((b) => {
    const entry = has(b.title, b.purpose) ? null : b.entries.find((e) => has(e.title, e.text));
    if (entry === undefined) return [];
    const text = entry ? [entry.title, entry.text].filter(Boolean).join(": ") : b.purpose;
    return [{ kind: "notebook" as const, id: b.id, title: b.title, ...(text ? { text: snippet(text, words) } : {}), ts: b.updated }];
  }));
  add(from.memories.filter((m) => !m.superseded_by && has(m.title, m.body))
    .map((m) => ({ kind: "memory", id: m.id, title: m.title, text: snippet(m.body, words), bucket: m.kind })));
  add(listSkills().filter((s) => has(s.name, s.description)).map((s) => ({ kind: "skill", id: s.name, title: s.name, text: snippet(s.description, words) })));

  const until = Date.now() + READ_MS;
  const stopped = from.stopped ?? (() => false);
  const said: FindHit[] = [];
  let partial = false;
  for (const c of chats) {
    if (said.length >= PER_KIND) { partial = true; break; }
    const found = await saidIn(c.id, words, until, stopped);
    for (const h of found.hits.slice(-SAID_PER_CHAT).reverse()) said.push({ kind: "said", id: c.id, title: c.title, text: h.text, ts: h.ts, turn: h.turn });
    if (!found.whole) { partial = true; break; }
  }
  add(said);
  return { hits, partial };
}

export function findRoutes(app: Express, deps: { chats: () => { id: string; title: string; ts: number }[]; memories: () => readonly MemoryRecord[] }) {
  app.get("/api/find", async (req: Request, res: Response) => {
    let gone = false;
    res.on("close", () => { gone = true; });
    const found = await find(String(req.query.q ?? "").slice(0, 200), { chats: deps.chats(), memories: deps.memories(), stopped: () => gone });
    if (!gone) res.json(found);
  });
}
