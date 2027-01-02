import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fitBars, newProject, normalizeProject, type Project } from "../../lib/studio/model";
import { onStudioState, studioStateNow } from "../../lib/studio";
import { beforeLeaving } from "../../lib/leaving";
import { asPage, madeElsewhere, overtaken } from "../../lib/page";
import { AWAY, useAway } from "../../lib/away";
import { together } from "../../lib/together";

type SaveState = "saved" | "saving" | "error";
export type Edit = (draft: Project) => void;
/** What a component calls to change the song; `key` joins a quick run of one kind of edit (a slider) into one undo step. */
export type Editor = (fn: Edit, key?: string) => void;

/** The ids of clips whose notes, place or length differ between two songs: what the agent just touched. */
function touched(before: Project, after: Project): Set<string> {
  const was = new Map<string, string>();
  for (const t of before.tracks) for (const c of t.clips) was.set(c.id, JSON.stringify([t.id, c.start, c.length, c.notes.map((n) => [n.pitch, n.start, n.length, n.vel])]));
  const out = new Set<string>();
  for (const t of after.tracks) {
    for (const c of t.clips) {
      if (was.get(c.id) !== JSON.stringify([t.id, c.start, c.length, c.notes.map((n) => [n.pitch, n.start, n.length, n.vel])])) out.add(c.id);
    }
  }
  return out;
}

const HISTORY = 100;

/**
 * The song in the browser: edited here, kept on the server (server/studio.ts) where the agent works on it too.
 *
 *   - `edit` changes a copy, remembers the old one for undo, and saves after a pause in the person's edits;
 *   - when the agent changes the song the server says so and the new one is loaded; the old one goes on the undo
 *     stack, so the person can take any of the agent's changes back with Ctrl+Z;
 *   - while a note is being dragged (`hold`), an agent's change waits for the pointer to come up;
 *   - a change made here while the agent made another is put together with it, and both are kept (`flush`, `catchUp`).
 */
export function useSong(sessionId: string) {
  const [project, setProject] = useState<Project>(() => newProject("Untitled song"));
  const [ready, setReady] = useState(false);
  const [save, setSave] = useState<SaveState>("saved");
  const [notice, setNotice] = useState<string | null>(null);
  const [flash, setFlash] = useState<ReadonlySet<string>>(new Set());
  const [depth, setDepth] = useState({ undo: 0, redo: 0 });
  const live = useRef(project);
  const past = useRef<Project[]>([]);
  const future = useRef<Project[]>([]);
  /** The newest server revision this window has: loaded, or made by saving. */
  const known = useRef(-1);
  const holding = useRef(0);
  /** The song has moved on elsewhere, to be taken in as soon as it can be (`catchUp`): whether to light what changed, or null. */
  const waiting = useRef<{ mark: boolean } | null>(null);
  /** The song as it was at `known`: what a change made here and one made elsewhere are put together from (lib/together.ts). */
  const agreed = useRef(project);
  const lastKey = useRef<{ key: string; at: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const dirty = useRef(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const base = `/api/studio/${encodeURIComponent(sessionId)}`;

  const put = useCallback((next: Project) => {
    live.current = next;
    setProject(next);
  }, []);

  const counts = () => setDepth({ undo: past.current.length, redo: future.current.length });

  /** What Autora changed, lit for a moment. */
  const light = useCallback((before: Project, doc: Project) => {
    const hit = touched(before, doc);
    if (hit.size) {
      setFlash(hit);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlash(new Set()), 2200);
    }
  }, []);

  /** The song as the server has it, taken in. `mark` says the agent made the change, so what it touched is shown. */
  const load = useCallback(async (mark: boolean) => {
    try {
      const before = live.current;
      const res = await fetch(`${base}/doc`);
      const body = (await res.json().catch(() => null)) as { doc?: unknown; rev?: number; error?: string } | null;
      const doc = normalizeProject(body?.doc);
      if (!res.ok || !doc) throw new Error(body?.error ?? `Autora answered ${res.status}`);
      // Changed here while this was on its way: that is sent, and the two are put together (`flush`).
      if (live.current !== before) return;
      known.current = Number(body?.rev ?? 0);
      agreed.current = doc;
      if (mark && JSON.stringify(before) !== JSON.stringify(doc)) {
        past.current.push(before);
        if (past.current.length > HISTORY) past.current.shift();
        future.current = [];
        counts();
        light(before, doc);
      }
      put(doc);
      setReady(true);
    } catch (err) {
      setNotice(`The song could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [base, light, put]);

  const through = useAway((away) => { setSave(away ? "error" : "saving"); setNotice(away ? AWAY : null); });
  const flush = useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    let sent = live.current;
    try {
      while (dirty.current) {
        dirty.current = false;
        setSave("saving");
        const res = await through(() => {
          sent = live.current;
          const body = JSON.stringify({ doc: sent, rev: known.current });
          return fetch(`${base}/doc`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", ...asPage },
            body,
            // A page being closed takes its requests with it, but for a small one marked so (64 KB at most, and a letter can be three bytes).
            keepalive: document.hidden && body.length < 20_000,
          });
        });
        const said = (await res.json().catch(() => null)) as { rev?: number; error?: string; why?: string } | null;
        if (res.status === 409) {
          // Autora, or the person on another page, changed the song since this page last had it: both changes are kept, and saved as one.
          const fresh = (await (await through(() => fetch(`${base}/doc`))).json().catch(() => null)) as { doc?: unknown; rev?: number } | null;
          const doc = normalizeProject(fresh?.doc);
          if (!doc) throw new Error("the song could not be read");
          const before = live.current, both = together(agreed.current, before, doc), next = normalizeProject(both.doc) ?? doc;
          past.current.push(before);
          future.current = [];
          counts();
          if (said?.why !== "page") light(before, next);
          if (both.lost.length) setNotice(`${overtaken(said?.why, "The same thing")} while you were editing, so your last change to it was not kept. Undo (Ctrl+Z) brings it back.`);
          known.current = Number(fresh?.rev ?? known.current);
          agreed.current = doc;
          waiting.current = null;
          put(next);
          dirty.current = JSON.stringify(next) !== JSON.stringify(doc);
          if (!dirty.current) setSave("saved");
          continue;
        }
        if (!res.ok) throw new Error(said?.error ?? `Autora answered ${res.status}`);
        known.current = Math.max(known.current, Number(said?.rev ?? 0));
        agreed.current = sent;
        setSave(dirty.current ? "saving" : "saved");
      }
    } catch (err) {
      setSave("error");
      setNotice(`Your last change was not saved: ${err instanceof Error ? err.message : String(err)}`);
      dirty.current = true;
    } finally {
      saving.current = false;
    }
    if (waiting.current && !dirty.current && !holding.current) {
      const { mark } = waiting.current;
      waiting.current = null;
      void load(mark);
    }
  }, [base, light, load, put, through]);

  /** The song has moved on elsewhere: taken in now, or when what is being dragged is down. What was changed here and is not sent yet is
      sent first, and the two are put together. */
  const catchUp = useCallback((mark: boolean) => {
    waiting.current = { mark };
    if (holding.current > 0 || saving.current) return;
    waiting.current = null;
    if (dirty.current) void flush();
    else void load(mark);
  }, [flush, load]);

  const schedule = useCallback(() => {
    dirty.current = true;
    setSave("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 300);
  }, [flush]);

  useEffect(() => {
    void load(false);
  }, [load]);

  // The agent changed the song, or the person did on another page.
  useEffect(
    () =>
      onStudioState(() => {
        const now = studioStateNow();
        if (!now.open || now.rev === undefined) return;
        if (madeElsewhere(now) && now.rev > known.current) {
          catchUp(now.quiet !== now.rev);
        } else known.current = Math.max(known.current, now.rev);
      }),
    [catchUp],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    // Leaving with an edit not yet sent: send it now.
    if (dirty.current) void flush();
  }, [flush]);

  /** Change the song. `key` joins edits of one kind that come in a quick run (a slider) into one undo step. */
  const edit = useCallback((fn: Edit, key?: string) => {
    const next = structuredClone(live.current);
    fn(next);
    fitBars(next);
    const now = Date.now();
    const joined = key && lastKey.current?.key === key && now - lastKey.current.at < 900;
    lastKey.current = key ? { key, at: now } : null;
    if (!joined) {
      past.current.push(live.current);
      if (past.current.length > HISTORY) past.current.shift();
      counts();
    }
    future.current = [];
    counts();
    put(next);
    schedule();
  }, [put, schedule]);

  const undo = useCallback(() => {
    const back = past.current.pop();
    if (!back) return;
    future.current.push(live.current);
    lastKey.current = null;
    put(back);
    counts();
    schedule();
  }, [put, schedule]);

  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(live.current);
    lastKey.current = null;
    put(next);
    counts();
    schedule();
  }, [put, schedule]);

  /** Called with true when the pointer goes down on something being dragged, false when it comes up. */
  const hold = useCallback((on: boolean) => {
    holding.current = Math.max(0, holding.current + (on ? 1 : -1));
    if (holding.current === 0 && waiting.current) catchUp(waiting.current.mark);
  }, [catchUp]);

  const dismiss = useCallback(() => setNotice(null), []);

  /** Save now, not in a moment: the window's Save. Done when the server has the song as it is. */
  const saveNow = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    for (let waited = 0; saving.current && waited < 30_000; waited += 100) await new Promise((r) => setTimeout(r, 100));
    if (dirty.current) await flush();
  }, [flush]);
  useEffect(() => beforeLeaving(saveNow, true), [saveNow]);

  return useMemo(
    () => ({ project, live, ready, save, notice, flash, edit, undo, redo, hold, dismiss, saveNow, canUndo: depth.undo > 0, canRedo: depth.redo > 0 }),
    [project, ready, save, notice, flash, edit, undo, redo, hold, dismiss, saveNow, depth],
  );
}
