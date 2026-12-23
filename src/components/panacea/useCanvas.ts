import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { newCanvas, normalizeCanvas, type Canvas, type Surface } from "../../lib/panacea/canvas";
import { onPanaceaState, panaceaStateNow } from "../../lib/panacea";
import { readCanvasResponse } from "../../lib/panacea/canvasResponse";
import { beforeLeaving } from "../../lib/leaving";
import { asPage, madeElsewhere, overtaken } from "../../lib/page";

type SaveState = "saved" | "saving" | "error";

/** One step of a piece's history: the piece before it, and what it was. */
interface Step {
  surface: Surface;
  label: string;
  by: "person" | "agent";
  at: number;
}

/** A piece's history as menus show it: the step Undo and Redo would take, by name. */
interface PieceSteps { undo: string | null; redo: string | null }

/** A piece taken off the canvas in this sitting, which the board's menu can bring back. */
interface Removed { surface: Surface; label: string; at: number }

export type Edit = (draft: Canvas) => void;
/** Change the canvas. `label` names the step in the history; `key` joins a quick run of one kind of edit (a slider) into one step. */
export type Editor = (fn: Edit, label: string, key?: string) => void;

const HISTORY = 120;

/**
 * The canvas in the browser: edited here, kept on the server (server/panacea.ts) where the agent works on it too.
 *
 *   - `edit` changes a copy and saves after a pause;
 *   - when the agent changes the canvas the server says so and the new one is loaded;
 *   - there is no canvas-wide undo (decision 3, 2026-12-12): each native piece (a photo, a table, a board) keeps its
 *     own history of named steps, the person's and the agent's, walked with `undoPiece` and `redoPiece` from its menu
 *     or with Ctrl+Z while it is the piece being worked on; a piece taken off the canvas can be brought back
 *     (`bringBack`) from the board's menu;
 *   - while something is being dragged (`hold`), an agent's change waits for the pointer to come up.
 */
export function useCanvas(sessionId: string, enabled = true) {
  const [canvas, setCanvas] = useState<Canvas>(() => newCanvas());
  const [ready, setReady] = useState(false);
  const [save, setSave] = useState<SaveState>("saved");
  const [notice, setNotice] = useState<string | null>(null);
  /** Panels and pieces the agent just placed or changed: lit for a moment. */
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [steps, setSteps] = useState<Readonly<Record<string, PieceSteps>>>({});
  const [removed, setRemoved] = useState<readonly Removed[]>([]);
  const live = useRef(canvas);
  /** Each piece's own history, by its id. */
  const pieces = useRef(new Map<string, { past: Step[]; future: Step[] }>());
  const gone = useRef<Removed[]>([]);
  const known = useRef(-1);
  const holding = useRef(0);
  const waiting = useRef(false);
  const lastKey = useRef<{ key: string; at: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const dirty = useRef(false);
  const localRevision = useRef(0);
  const freshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The first load is where the canvas starts, not a step. */
  const ready_ = useRef(false);

  const base = `/api/panacea/${encodeURIComponent(sessionId)}`;

  const put = useCallback((next: Canvas) => {
    live.current = next;
    setCanvas(next);
  }, []);

  const sync = useCallback(() => {
    const out: Record<string, PieceSteps> = {};
    for (const [id, h] of pieces.current) out[id] = { undo: h.past.at(-1)?.label ?? null, redo: h.future.at(-1)?.label ?? null };
    setSteps(out);
    setRemoved([...gone.current]);
  }, []);

  const stack = useCallback((id: string) => {
    let h = pieces.current.get(id);
    if (!h) { h = { past: [], future: [] }; pieces.current.set(id, h); }
    return h;
  }, []);

  /**
   * What changed from `before` to `after`, put on each piece's own history: a piece that changed gets a step (unless
   * this is the same quick run as its last one), a piece that went is kept to be brought back. A piece that came is
   * not a step: Remove takes it off again.
   */
  const remember = useCallback((before: Canvas, after: Canvas, label: string, by: Step["by"], joined = false) => {
    const now = Date.now();
    const next = new Map(after.surfaces.map((s) => [s.id, s]));
    let changed = false;
    for (const s of before.surfaces) {
      const then = next.get(s.id);
      if (!then) {
        gone.current = [...gone.current.filter((g) => g.surface.id !== s.id), { surface: s, label: s.title, at: now }].slice(-12);
        pieces.current.delete(s.id);
        changed = true;
        continue;
      }
      if (JSON.stringify(then) === JSON.stringify(s)) continue;
      const h = stack(s.id);
      if (!joined || !h.past.length) {
        h.past.push({ surface: s, label, by, at: now });
        if (h.past.length > HISTORY) h.past.shift();
      }
      h.future = [];
      changed = true;
    }
    // A piece that is back (brought back, or put back by Autora) is no longer one to bring back.
    const back = gone.current.filter((g) => next.has(g.surface.id));
    if (back.length) { gone.current = gone.current.filter((g) => !next.has(g.surface.id)); changed = true; }
    if (changed) sync();
  }, [sync, stack]);

  const flush = useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      while (dirty.current) {
        dirty.current = false;
        const mine = byPerson.current;
        byPerson.current = false;
        setSave("saving");
        const body = JSON.stringify({ doc: live.current, rev: known.current });
        const res = await fetch(`${base}/doc`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...asPage },
          body,
          // A page being closed takes its requests with it, but for a small one marked so (64 KB at most, and a letter can be three bytes).
          keepalive: document.hidden && body.length < 20_000,
        });
        const said = (await res.json().catch(() => null)) as { rev?: number; error?: string; why?: string } | null;
        if (res.status === 409) {
          // The agent, or the person on another page, changed the canvas since this window last loaded it: take theirs rather than undo it unseen.
          waiting.current = false;
          dirty.current = false;
          const got = (await fetch(`${base}/doc`).then((r) => r.json()).catch(() => null)) as { doc?: unknown; rev?: number } | null;
          const doc = normalizeCanvas(got?.doc);
          if (doc) {
            if (mine) remember(live.current, doc, "Your last change", "person");
            known.current = Number(got?.rev ?? known.current);
            put(doc);
          }
          if (mine) setNotice(`${overtaken(said?.why, "The canvas")} while you were working, so your last change was not kept. Undo on that piece brings it back.`);
          setSave("saved");
          return;
        }
        if (!res.ok) throw new Error(said?.error ?? `Autora answered ${res.status}`);
        known.current = Math.max(known.current, Number(said?.rev ?? 0));
        setSave(dirty.current ? "saving" : "saved");
      }
    } catch (err) {
      setSave("error");
      setNotice(`Your last change was not saved: ${err instanceof Error ? err.message : String(err)}`);
      dirty.current = true;
    } finally {
      saving.current = false;
    }
  }, [base, put, remember]);

  /* Whether what is waiting to be saved holds something the person did. Housekeeping (a panel nudged clear of its
     neighbour, a window's first place, a ghost drifting off) is saved the same way, but if the agent has changed the
     canvas meanwhile it is simply dropped: the person did nothing, so there is nothing to tell them was not kept. */
  const byPerson = useRef(false);
  const schedule = useCallback((person = true) => {
    if (person) byPerson.current = true;
    dirty.current = true;
    setSave("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 350);
  }, [flush]);

  /** The canvas as the server has it, taken in. `mark` says the agent made the change (a step, and what it touched lit), or that the person did on another page (a step). */
  const load = useCallback(async (mark: boolean | "page", strict = false) => {
    const beganAt = localRevision.current;
    try {
      const res = await fetch(`${base}/doc`);
      const { doc, rev } = await readCanvasResponse(res);
      // An older startup/refresh reply cannot replace work made while it was in flight.
      if (localRevision.current !== beganAt) return;
      const before = live.current;
      known.current = rev;
      if (JSON.stringify(before) !== JSON.stringify(doc) && ready_.current) {
        if (mark === "page") remember(before, doc, "Your change on another page", "person");
        else remember(before, doc, agentLabel(before, doc), "agent");
        if (mark === true) {
          const was = new Map(before.panels.map((p) => [p.id, JSON.stringify(p)]));
          const hit = new Set(doc.panels.filter((p) => was.get(p.id) !== JSON.stringify(p)).map((p) => p.id));
          // A piece whose work the agent changed (not only moved): it glows where the change landed (S-G7, AG-4).
          const work = (x: Surface) => JSON.stringify({ ...x, x: 0, y: 0, w: 0, h: 0 });
          const had = new Map(before.surfaces.map((x) => [x.id, work(x)]));
          for (const x of doc.surfaces) if (had.get(x.id) !== work(x)) hit.add(x.id);
          if (hit.size) {
            setFresh(hit);
            if (freshTimer.current) clearTimeout(freshTimer.current);
            freshTimer.current = setTimeout(() => setFresh(new Set()), 2200);
          }
        }
      }
      put(doc);
      ready_.current = true;
      setReady(true);
      setNotice((previous) => previous?.startsWith("The canvas could not be loaded:") ? null : previous);
    } catch (err) {
      setNotice(`The canvas could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
      if (strict) throw err;
    }
  }, [base, put, remember]);

  useEffect(() => {
    if (enabled) void load(false);
  }, [load, enabled]);

  useEffect(
    () =>
      onPanaceaState(() => {
        if (!enabled) return;
        const now = panaceaStateNow();
        if (!now.open || now.rev === undefined) return;
        if (madeElsewhere(now) && now.rev > known.current) {
          const page = now.by === "person";
          if (holding.current > 0) waiting.current = true;
          // A change made here at the same moment, and not sent yet: sent now, so it is refused and said rather than lost.
          else if (page && dirty.current && byPerson.current) void flush();
          else void load(page ? "page" : now.quiet !== now.rev);
        } else known.current = Math.max(known.current, now.rev);
      }),
    [load, enabled, flush],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (freshTimer.current) clearTimeout(freshTimer.current);
    if (dirty.current) void flush();
  }, [flush]);

  const edit: Editor = useCallback((fn, label, key) => {
    const next = structuredClone(live.current);
    fn(next);
    if (JSON.stringify(next) === JSON.stringify(live.current)) return;
    localRevision.current += 1;
    const now = Date.now();
    const joined = key && lastKey.current?.key === key && now - lastKey.current.at < 900;
    lastKey.current = key ? { key, at: now } : null;
    remember(live.current, next, label, "person", Boolean(joined));
    put(next);
    schedule();
  }, [put, schedule, remember]);

  /** A change that is not a step of its own (a recipe id written on a panel, a ghost drifting off). */
  const quietly = useCallback((fn: Edit) => {
    const next = structuredClone(live.current);
    fn(next);
    localRevision.current += 1;
    put(next);
    schedule(false);
  }, [put, schedule]);

  /** One piece put back as a step had it (or forward again): the rest of the canvas, and every other piece, stay as they are. */
  const walk = useCallback((id: string, from: "past" | "future") => {
    const h = pieces.current.get(id);
    const step = h?.[from].pop();
    const now = live.current.surfaces.find((s) => s.id === id);
    if (!h || !step || !now) return;
    h[from === "past" ? "future" : "past"].push({ ...step, surface: now });
    const next = structuredClone(live.current);
    next.surfaces = next.surfaces.map((s) => s.id === id ? structuredClone(step.surface) : s);
    lastKey.current = null;
    localRevision.current += 1;
    put(next);
    sync();
    schedule();
  }, [put, schedule, sync]);
  const undoPiece = useCallback((id: string) => walk(id, "past"), [walk]);
  const redoPiece = useCallback((id: string) => walk(id, "future"), [walk]);

  /** A piece taken off in this sitting put back where it was. */
  const bringBack = useCallback((id: string) => {
    const g = gone.current.find((x) => x.surface.id === id);
    if (!g || live.current.surfaces.some((s) => s.id === id)) return;
    const next = structuredClone(live.current);
    next.surfaces.push(structuredClone(g.surface));
    gone.current = gone.current.filter((x) => x.surface.id !== id);
    localRevision.current += 1;
    put(next);
    sync();
    schedule();
  }, [put, schedule, sync]);

  const hold = useCallback((on: boolean) => {
    holding.current = Math.max(0, holding.current + (on ? 1 : -1));
    if (holding.current === 0 && waiting.current) {
      waiting.current = false;
      void load(true);
    }
  }, [load]);

  const dismiss = useCallback(() => setNotice(null), []);

  const saveNow = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    for (let waited = 0; saving.current && waited < 30_000; waited += 100) await new Promise((r) => setTimeout(r, 100));
    if (dirty.current) await flush();
  }, [flush]);
  useEffect(() => beforeLeaving(saveNow, true), [saveNow]);
  const refresh = useCallback(() => load(false, true), [load]);

  return useMemo(
    () => ({ canvas, live, ready, save, notice, fresh, steps, removed, edit, quietly, undoPiece, redoPiece, bringBack, hold, dismiss, saveNow, refresh }),
    [canvas, ready, save, notice, fresh, steps, removed, edit, quietly, undoPiece, redoPiece, bringBack, hold, dismiss, saveNow, refresh],
  );
}

/** What an agent's change did, in a few words, for its step in the history. */
function agentLabel(before: Canvas, after: Canvas): string {
  const added = after.panels.filter((p) => !before.panels.some((b) => b.id === p.id));
  const gone = before.panels.filter((p) => !after.panels.some((a) => a.id === p.id));
  const surfaces = after.surfaces.filter((s) => !before.surfaces.some((b) => b.id === s.id));
  if (surfaces.length) return `Autora added ${surfaces[0]!.title}`;
  if (added.length) return `Autora placed ${added[0]!.title}${added.length > 1 ? ` and ${added.length - 1} more` : ""}`;
  if (gone.length) return `Autora put away ${gone[0]!.title}`;
  return "Autora changed values";
}
