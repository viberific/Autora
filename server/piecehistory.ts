/**
 * History, in every piece's File menu (docs/PANACEA-SPEC.md, S-G7): who changed what and when, and going back. Each window keeps its own log of
 * commands (commandlog.ts) and its own way back; it hands both over here (`keepsHistory`), so the page has one list to draw and one address to ask,
 * whatever the piece is (src/components/HistoryList.tsx).
 *
 *   GET  /api/history/:session/:piece?slot=          { rows } newest first
 *   POST /api/history/:session/:piece?slot=  { n }   back to just before change n, itself a new change on top
 */
import express, { type Express, type Request, type Response } from "express";
import type { OfficeCommand } from "./commandlog";
import { isSessionId } from "./session-types";
import { errorMessage } from "../src/lib/errors";
import type { HistoryRow } from "../src/lib/pieceHistory";

interface PieceLog {
  rows: (session: string, slot: number) => HistoryRow[] | Promise<HistoryRow[]>;
  /** Null when done, else why not, for the person to read. */
  back: (session: string, n: number, slot: number) => string | null | Promise<string | null>;
}
const logs = new Map<string, PieceLog>();
/** A window that keeps a log says so once, under the piece's own name ("studio", "pages"). */
export const keepsHistory = (piece: string, log: PieceLog): void => { logs.set(piece, log); };

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A command's account as the person reads it: its own words, without the numbers the agent goes by. */
export function plainly(c: Pick<OfficeCommand, "name" | "summary" | "plain">): string {
  if (c.plain) return capital(c.plain);
  const back = /^(?:went )?back to before command \d+ \(([\s\S]*?)\)?$/.exec(c.summary);
  if (back) return `Went back to before: ${capital(back[1]!)}`;
  return capital(c.summary.replace(/ by you$/, "").replace(/ \((?:joined|linked) from [^)]*\)/g, ""));
}

/** Going back, for the person: what was gone back to before. */
export const wentBack = (c: Pick<OfficeCommand, "name" | "summary" | "plain">): string => `went back to before: ${plainly(c)}`;

/** A log as rows, the newest first. `kept`: whether what was there just before a change is still kept; `file`: where that is to be had as a file. */
export function historyRows(log: OfficeCommand[], kept: (c: OfficeCommand) => boolean, file?: (c: OfficeCommand) => string): HistoryRow[] {
  return log.map((c) => {
    const back = kept(c);
    return {
      n: c.n, at: c.at, what: plainly(c), back,
      who: c.name === "linked" ? "link" as const : / by you$/.test(c.summary) ? "person" as const : c.who,
      ...(back && file ? { file: file(c) } : {}),
    };
  }).reverse();
}

export function historyRoutes(app: Express, opts: { exists: (id: string) => boolean }): void {
  const asked = (req: Request, res: Response): { log: PieceLog; id: string; slot: number } | null => {
    const id = String(req.params.session), log = logs.get(String(req.params.piece));
    if (!isSessionId(id) || !opts.exists(id) || !log) { res.status(404).json({ error: "There is no history to read here." }); return null; }
    return { log, id, slot: Math.max(1, Math.min(99, Math.round(Number(req.query.slot)) || 1)) };
  };
  const answer = async (res: Response, work: () => Promise<unknown>) => {
    try { await work(); } catch (err) { res.status(500).json({ error: errorMessage(err) }); }
  };
  app.get("/api/history/:session/:piece", (req, res) => {
    const a = asked(req, res);
    if (a) void answer(res, async () => { res.json({ rows: await a.log.rows(a.id, a.slot) }); });
  });
  app.post("/api/history/:session/:piece", express.json({ limit: "1kb" }), (req, res) => {
    const a = asked(req, res);
    if (!a) return;
    const n = Number(req.body?.n);
    if (!Number.isInteger(n)) { res.status(400).json({ error: "n must be a change from the history." }); return; }
    void answer(res, async () => {
      const problem = await a.log.back(a.id, n, a.slot);
      if (problem) res.status(404).json({ error: problem }); else res.json({ ok: true });
    });
  });
}
