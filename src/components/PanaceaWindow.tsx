import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { CANVAS_BAR_SLOT } from "../lib/workspace";
import type { Value } from "../lib/panacea/atoms";
import type { DocMode } from "../lib/panacea/oldDoc";
import { boardMarkdown, boardSvg, createBoard, tidy, type BoardState } from "../lib/panacea/board";
import { estimateHeight, fade, nearestFree, refocus, removeSurface, restore, setValue, snap, surfaceParams, uid, valueAt, valueProblem, type Canvas, type Panel, type Surface } from "../lib/panacea/canvas";
import { KINDS, type SurfaceKind } from "../lib/panacea/kinds";
import type { Recipe } from "../lib/panacea/library";
import { BUILTINS } from "../lib/panacea/library";
import { treeLive } from "../lib/panacea/wiring";
import { densityOf, newProfile, normalizeProfile, noteUse, preferredSide, usageKey, type Profile } from "../lib/panacea/profile";
import { bindsOf, parseBind, type Node } from "../lib/panacea/recipe";
import { addSurfaceTo, copySurfaceTo, placeRecipe, type SurfaceInput } from "../lib/panacea/rules";
import { filteredRows, looksTabular, splitDelimited, tableCsv, tableFrom } from "../lib/panacea/surfaces";
import { onPanaceaCommand } from "../lib/panacea";
import { Board, type BoardHandle, type NewFileKind } from "./panacea/Board";
import { LibraryPicker } from "./LibraryPicker";

/** The window each blank file from the board's menu opens in. */
const NEW_MODE: Record<NewFileKind, WorkspaceMode> = { docx: "pages", xlsx: "sheets", pptx: "slides", pdf: "pdf" };
import { BOARD_PIECE, DOC_PIECE, FLOWCHART_PIECE } from "./panacea/Summon";
import { standaloneSvg } from "./panacea/Chart";
import { PanaceaCtx, type PanaceaApi } from "./panacea/context";
import { autoSettings, renderFull } from "./panacea/imagegl";
import type { PanelActions } from "./panacea/PanelCard";
import { pictureOf } from "./panacea/Surfaces";
import { useCanvas } from "./panacea/useCanvas";
import { isAppBind, useAppValues, wantedApps } from "./panacea/useAppValues";
import { MODEL_PART, isModelBind } from "../lib/panacea/apps/model";
import { GAME_OBJECT, isGameBind } from "../lib/panacea/apps/game";
import { VIDEO_CLIP, isVideoBind } from "../lib/panacea/apps/video";
import { MUSIC_TRACK } from "../lib/panacea/apps/music";
import { keptAs } from "./SaveButton";
import { loadInto, type LoadResult } from "./LoadButton";
import { loadable, type LoadApp } from "../lib/loadable";
import type { ArtifactInfo } from "../lib/notebooks";
import { keepRoute } from "../lib/panacea/flows";
import { openRoute, startSentence, type NewEntry } from "../lib/panacea/newWork";
import { placeWindow, windowTitle } from "../lib/panacea/windows";
import { dropSplit, dropSpot } from "../lib/panacea/drop";
import { PANACEA_LOADED, offerKeep } from "../lib/panaceaBridge";
import { IconX } from "./Icons";
import { usePhone } from "../lib/stage";
import type { HostedWork } from "../lib/workspaceScene";
import { pieceKey, WORKSPACE_MODES, workspaceMode, type NativeWorkspaceActions, type PieceKey, type WorkspaceMode } from "../lib/workspace";
import { sure, sureOfThree, sureOr } from "../lib/sure";
import type { MutableRefObject } from "react";

const show = (v: Value | undefined) => {
  const s = JSON.stringify(v ?? null);
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
};

/**
 * Panacea: the canvas window, beside the conversation.
 *
 * A blank dotted grid. The person says what they want to do (in the chat, or the box along the bottom), or drops a
 * photo or a table on it, and the controls for that work appear around it: panels built from a library of small,
 * calm atoms, placed by the agent, by Panacea's own rules, or summoned by the person with a double-click. They move,
 * widen, pin and group; they fade when the work moves on and come back with a click. Nothing is offered on its own.
 * The canvas lives on the server (server/panacea.ts), where the agent's panacea_* tools work on it.
 */
/** The canvas value that says which track, part or clip a control acts on. */
const pickOf = (bind: string) => (isModelBind(bind) ? MODEL_PART : isVideoBind(bind) ? VIDEO_CLIP : isGameBind(bind) ? GAME_OBJECT : MUSIC_TRACK);

/** Whether a canvas's name says nothing the header does not already: the chat's own title, or the name a new chat starts with. */
const sameName = (name: string, chat: string | undefined) => { const n = name.trim(); return !n || n === (chat ?? "").trim() || n === "New Session" || n === "Canvas"; };

/** What Ctrl+C on a piece puts on the clipboard: a mark naming the piece, which Ctrl+V on the canvas reads back. */
const copyMark = (pieces: readonly Surface[]) => `autora-piece:${pieces.map((s) => s.id).join(",")}`;

export function PanaceaWindow({ sessionId, hosted = [], nativeOpen = true, scene, followTarget, onJump, onCloseWork, navigationHost, nativeActions, following, followWaiting, onFollow }: {
  sessionId: string;
  hosted?: readonly HostedWork[];
  nativeOpen?: boolean;
  scene?: MutableRefObject<BoardHandle | null>;
  followTarget?: WorkspaceMode | null;
  onJump?: (mode: WorkspaceMode) => void;
  onCloseWork?: (key: PieceKey) => void;
  navigationHost?: HTMLElement | null;
  nativeActions?: MutableRefObject<NativeWorkspaceActions | null>;
  /** Follow, drawn in the dock (S-C1a): given when the workspace has no bar of its own for it. */
  following?: boolean;
  followWaiting?: boolean;
  onFollow?: () => void;
}) {
  const phone = usePhone();
  // The canvas is read and kept whenever it has anything to keep: its own work, or the layout of the apps' windows on it.
  const doc = useCanvas(sessionId, nativeOpen || hosted.length > 0);
  const { canvas, edit, quietly, live, saveNow, refresh } = doc;
  const base = `/api/panacea/${encodeURIComponent(sessionId)}`;
  const [recipes, setRecipes] = useState<Recipe[]>(() => BUILTINS.filter((r) => treeLive(r.tree)));
  const [profile, setProfile] = useState<Profile>(() => newProfile());
  /** The profile has been read: until then nobody knows whether the hint was shown (S-A6). */
  const [profileRead, setProfileRead] = useState(false);
  const [displayProfile, setDisplayProfile] = useState<Profile>(() => newProfile());
  const [pointerBusy, setPointerBusy] = useState(false);
  const [fieldBusy, setFieldBusy] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const board = useRef<BoardHandle | null>(null);
  const touched = useRef(new Set<string>());
  const activityTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const focusedKind = canvas.surfaces.find((surface) => surface.id === canvas.focus)?.kind;
  // The apps a panel drives (the song, for a Music panel): read off the app and changed there, not kept on the canvas.
  const appsWanted = useMemo(() => wantedApps(canvas.panels.map((p) => p.tree)), [canvas.panels]);
  const apps = useAppValues(sessionId, appsWanted, setProblem);

  // Learning may reveal controls or change density, but never midway through typing or dragging.
  useEffect(() => {
    if (!pointerBusy && !fieldBusy) setDisplayProfile(profile);
  }, [profile, pointerBusy, fieldBusy]);
  useEffect(() => {
    const release = () => setPointerBusy(false);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, []);
  useEffect(() => {
    const timers = activityTimers.current;
    return () => { for (const timer of timers.values()) clearTimeout(timer); timers.clear(); };
  }, []);

  const loadLibrary = useCallback(async () => {
    const got = (await fetch("/api/panacea/library").then((r) => r.json()).catch(() => null)) as { recipes?: Recipe[] } | null;
    if (got?.recipes?.length) setRecipes(got.recipes);
  }, []);
  useEffect(() => {
    void loadLibrary();
    void fetch("/api/panacea/profile").then((r) => r.json()).then((b: { profile?: unknown }) => { setProfile(normalizeProfile(b?.profile)); setProfileRead(true); }).catch(() => undefined);
  }, [loadLibrary]);
  // The agent may have composed something new: the picker should find it.
  useEffect(() => { void loadLibrary(); }, [canvas.panels.length, loadLibrary]);

  const flash = useCallback((text: string) => {
    setToast(text);
    setTimeout(() => setToast((t) => (t === text ? null : t)), 3200);
  }, []);

  // ------------------------------------------------------------- telling --

  /** What the person did, told to the server: the next turn, the companion and the profile hear it. Nothing is offered
      back onto the canvas (docs/PANACEA-SPEC.md, S-A1): a piece's controls are in its right-click menu. */
  const tell = useCallback(async (text: string, extra: Record<string, unknown> = {}) => {
    if (extra.kind === "focus" || extra.kind === "selection") await saveNow();
    await fetch(`${base}/activity`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, ...extra }) }).catch(() => null);
  }, [base, saveNow]);

  const sendPrompt = useCallback((text: string) => {
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) })
      .then((r) => { if (!r.ok) setProblem(`The message was not sent (${r.status}). Try again from the conversation.`); })
      .catch(() => setProblem("Could not send the message. Check the connection and try again."));
  }, [sessionId]);

  // ----------------------------------------------------------- the api --

  const set = useCallback((key: string, v: Value, panel: Panel, label: string) => {
    const bad = valueProblem(live.current, key, v);
    if (bad) { setProblem(`That value does not fit: ${bad}.`); return; }
    const first = !panel.touched && !touched.current.has(panel.id);
    touched.current.add(panel.id);
    if (isAppBind(key)) {
      // An app's value: the app changes (useAppValues); the canvas only notes that the panel was used.
      apps.write(key, v, live.current.values[pickOf(key)]);
      quietly((d) => { const p = d.panels.find((x) => x.id === panel.id); if (p) p.touched = Date.now(); });
    } else edit((d) => {
      setValue(d, key, v);
      const p = d.panels.find((x) => x.id === panel.id);
      if (p) p.touched = Date.now();
    }, label, key);
    const boundSurface = parseBind(key).surface;
    const usageKind = live.current.surfaces.find((surface) => surface.id === (boundSurface ?? panel.context ?? live.current.focus))?.kind;
    setProfile((p) => { const next = structuredClone(p); noteUse(next, usageKey(key), 1, usageKind); return next; });
    // The first use of a panel: a composed one joins the library; its recipe id is written on it.
    if (first) {
      void fetch(`${base}/use`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ panel }) })
        .then((r) => r.json()).then((b: { recipe?: string }) => {
          if (b?.recipe && b.recipe !== panel.recipe) quietly((d) => { const p = d.panels.find((x) => x.id === panel.id); if (p) p.recipe = b.recipe; });
        }).catch(() => undefined);
    }
    // Told once they settle, not on every frame of a drag.
    const timers = activityTimers.current;
    const t = timers.get(key);
    if (t) clearTimeout(t);
    timers.set(key, setTimeout(() => {
      timers.delete(key);
      const { surface } = parseBind(key);
      const where = surface ? live.current.surfaces.find((s) => s.id === surface)?.title : null;
      const now = isAppBind(key) ? v : valueAt(live.current, key);
      void tell(`set ${label.replace(/ .*$/, "") || key} to ${show(now)}${where ? ` on ${where}` : ""} (panel "${panel.title}")`, { bind: key, value: now, panel: panel.id });
    }, 650));
  }, [apps, base, edit, live, quietly, tell]);

  /** A native surface as the file it is kept as (its picture as edited, its rows as filtered, its words), saved to the
      project: what Export does, and what a line drawn from it to another window sends. */
  const keepSurface = useCallback(async (s: Surface, as?: "svg"): Promise<{ artifact: string; name: string; mime: string }> => {
    let blob: Blob;
    if (s.kind === "image") {
      const img = pictureOf(s.id);
      if (!img) throw new Error("The picture is not loaded yet.");
      blob = await renderFull(img, s.params, "png");
    } else if (s.kind === "board") {
      blob = as === "svg"
        ? new Blob([boardSvg(s.board!, s.title)], { type: "image/svg+xml" })
        : new Blob([boardMarkdown(s.board!, s.title)], { type: "text/markdown" });
    } else {
      blob = new Blob([tableCsv(s.table!.columns, filteredRows(s.table!, s.params))], { type: "text/csv" });
    }
    const res = await fetch(`${base}/deliver?name=${encodeURIComponent(s.title)}`, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
    const body = (await res.json().catch(() => null)) as { artifact?: string; name?: string; mime?: string; error?: string } | null;
    if (!res.ok || !body?.artifact) throw new Error(body?.error ?? `Autora answered ${res.status}`);
    return { artifact: body.artifact, name: body.name ?? s.title, mime: body.mime ?? blob.type };
  }, [base]);

  const act = useCallback((bind: string) => {
    const { surface, param } = parseBind(bind);
    const s = live.current.surfaces.find((x) => x.id === surface);
    if (!s) return;
    if (param === "reset" || param === "clear") {
      const fresh = surfaceParams(s.kind, s.table);
      edit((d) => {
        const t = d.surfaces.find((x) => x.id === s.id)!;
        for (const [k, v] of Object.entries(fresh)) if (param === "reset" ? k !== "compare" : k.startsWith("filter.") || k === "search") setValue(d, `@${t.id}.${k}`, v);
      }, param === "reset" ? `Reset ${s.title}` : `Cleared filters on ${s.title}`);
      void tell(`${param === "reset" ? "reset" : "cleared the filters on"} ${s.title}`);
    } else if (param === "tidy") {
      if (!s.board) return;
      edit((d) => { const t = d.surfaces.find((x) => x.id === s.id); if (t?.board) t.board = tidy(t.board); }, `Tidied ${s.title}`);
      void tell(`tidied the board ${s.title}`);
    } else if (param === "auto") {
      const img = pictureOf(s.id);
      if (!img) return;
      const auto = autoSettings(img);
      edit((d) => { const t = d.surfaces.find((x) => x.id === s.id)!; for (const [k, v] of Object.entries(auto)) t.params[k] = v; }, `Auto on ${s.title}`);
      void tell(`pressed Auto on ${s.title}: ${Object.entries(auto).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    } else if (param === "export" || param === "exportsvg") {
      void (async () => {
        try {
          const kept = await keepSurface(s, param === "exportsvg" ? "svg" : undefined);
          flash(`Exported ${kept.name} to the project.`);
          void tell(`exported ${kept.name}`);
        } catch (err) {
          setProblem(`Not exported: ${err instanceof Error ? err.message : String(err)}`);
        }
      })();
    }
  }, [edit, flash, keepSurface, live, tell]);

  /* The person connected two pieces of work on the board (a line drawn from one's node onto a window, or the node's
     list): what the first is kept as is opened in the second, with no turn. A native surface is kept as Export keeps
     it; an app's window by the route its own Save calls. The line that stays is noted by the server. */
  const link = useCallback((from: string, to: WorkspaceMode) => {
    void (async () => {
      const there = WORKSPACE_MODES[to].name;
      try {
        const s = live.current.surfaces.find((x) => x.id === from);
        const work = hosted.find((w) => w.id === from);
        let kept: { artifact: string; name: string; mime: string };
        if (s) kept = await keepSurface(s);
        else {
          const route = work ? keepRoute(work.mode, sessionId) : null;
          if (!route) throw new Error("That cannot be sent this way. Save it, then use Load in the other window.");
          const res = await fetch(route, { method: "POST" });
          const body = (await res.json().catch(() => null)) as { artifact?: string; name?: string; error?: string } | null;
          if (!res.ok || !body?.artifact) throw new Error(body?.error ?? `Autora answered ${res.status}`);
          kept = { artifact: body.artifact, name: body.name ?? "the file", mime: "" };
        }
        const out = await loadInto(to as LoadApp, sessionId, { id: kept.artifact, name: kept.name, mime: kept.mime } as ArtifactInfo);
        if (!out) return;
        if (s) await fetch(`${base}/flow`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to, what: s.name || s.title, artifact: s.artifact }) }).catch(() => undefined);
        // Where it went is shown: the camera goes to the window it is in now (opened by this, if it was not open).
        board.current?.jump(`engine:${to}`);
        flash(`Sent ${kept.name} to ${there}.`);
        void tell(`connected ${s ? `"${s.title}"` : work?.title ?? "a window"} to ${there} on the board: ${kept.name} is open there now`);
      } catch (err) {
        setProblem(`Not sent to ${there}: ${err instanceof Error ? err.message : String(err)}`);
      }
    })();
  }, [base, flash, hosted, keepSurface, live, sessionId, tell]);

  /** The person joined one window into another on the board (Board's hover to join): said, and the agent is told. */
  const joined = useCallback((from: string, to: string) => {
    const a = windowTitle(from), b = windowTitle(to);
    flash(`Joined: the ${a} table is in ${b} now, and follows ${a}.`);
    void tell(`joined ${a} into ${b} on the board: the spreadsheet's table is shown in the document and kept up to date as the spreadsheet changes`);
  }, [flash, tell]);

  const ask = useCallback((text: string, panel: Panel) => {
    const vals = [...new Set(bindsOf(panel.tree))].map((b) => `${b}=${show(valueAt(live.current, b))}`).join(", ");
    sendPrompt(`${text}${vals ? `\n\n(From the Panacea panel "${panel.title}": ${vals}.)` : ""}`);
  }, [live, sendPrompt]);

  const expand = useCallback((panel: Panel, open: boolean) => {
    edit((d) => { const p = d.panels.find((x) => x.id === panel.id); if (p) p.expanded = open; }, open ? `More on ${panel.title}` : `Less on ${panel.title}`);
    if (open) void tell(`opened More on "${panel.title}"`);
  }, [edit, tell]);

  const setMode = useCallback((id: string, mode: DocMode) => {
    const s = live.current.surfaces.find((x) => x.id === id);
    const what = s?.kind === "board" ? "board" : "document";
    edit((d) => {
      const t = d.surfaces.find((x) => x.id === id);
      if (t?.doc) t.doc = { ...t.doc, mode };
      if (t?.board) t.board = { ...t.board, mode };
    }, mode === "agent" ? `Autora may write in ${s?.title ?? `the ${what}`}` : `${s?.title ?? `The ${what}`} is yours to write`);
    void tell(mode === "agent"
      ? `let you write in the ${what} ${s?.title ?? ""}`
      : `took back writing the ${what} ${s?.title ?? ""}: ${what === "board" ? "arrange, link and ask questions" : "you format and structure"}, the words are theirs`);
  }, [edit, live, tell]);

  /** A board changed in its view: a step of history with its label, or (a selection) only its panels brought up to date. */
  const writeBoard = useCallback((id: string, next: BoardState, label: string | null) => {
    const apply = (d: Canvas) => {
      const t = d.surfaces.find((x) => x.id === id);
      if (!t) return;
      t.board = next;
      KINDS[t.kind].settle?.(t);
    };
    if (!label) {
      quietly(apply);
      const timers = activityTimers.current;
      const key = `selection:${id}`;
      const prior = timers.get(key);
      if (prior) clearTimeout(prior);
      timers.set(key, setTimeout(() => {
        timers.delete(key);
        if (live.current.focus === id) void tell("", { kind: "selection", surface: id });
      }, 400));
      return;
    }
    const title = live.current.surfaces.find((x) => x.id === id)?.title ?? "the board";
    edit(apply, `${label} on ${title}`);
    const timers = activityTimers.current;
    const t = timers.get(`board:${id}`);
    if (t) clearTimeout(t);
    timers.set(`board:${id}`, setTimeout(() => { timers.delete(`board:${id}`); void tell(`worked on the board ${title} (${label.toLowerCase()})`); }, 2500));
  }, [edit, live, quietly, tell]);

  const hold = doc.hold;
  const setParams = useCallback((surface: string, values: Record<string, Value>, label: string) => {
    for (const [name, v] of Object.entries(values)) {
      const bad = valueProblem(live.current, `@${surface}.${name}`, v);
      if (bad) { setProblem(`That value does not fit: ${bad}.`); return; }
    }
    edit((d) => { for (const [name, v] of Object.entries(values)) setValue(d, `@${surface}.${name}`, v); }, label);
  }, [edit, live]);
  // Kept steady (onJump is a new function on each of the workspace's draws), so the canvas's api does not change with it.
  const jumpRef = useRef(onJump);
  jumpRef.current = onJump;
  const goTo = useCallback((id: string) => {
    const mode = id.startsWith("engine:") ? id.slice(7).split("~")[0] : null;
    if (mode && mode in WORKSPACE_MODES) jumpRef.current?.(mode as WorkspaceMode);
    requestAnimationFrame(() => board.current?.jump(id));
  }, []);
  const api: PanaceaApi = useMemo(() => ({
    canvas, profile: displayProfile, sessionId, set, setParams, act, ask, hold, expand, writeBoard, setMode, goTo, refresh: doc.refresh,
    value: (key: string) => apps.read(key, canvas.values[pickOf(key)]) ?? valueAt(canvas, key),
    options: apps.options,
  }), [apps, canvas, displayProfile, sessionId, set, setParams, act, ask, hold, expand, writeBoard, setMode, goTo, doc.refresh]);

  // ------------------------------------------------------- panel actions --

  const dismiss = useCallback((panel: Panel) => {
    void fetch(`${base}/activity`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "dismiss", recipe: panel.recipe ?? panel.id, text: `waved away "${panel.title}"` }) }).catch(() => undefined);
    if (panel.recipe) {
      setProfile((p) => ({ ...p, dismissed: { ...p.dismissed, [panel.recipe!]: (p.dismissed[panel.recipe!] ?? 0) + 1 } }));
    }
  }, [base]);

  const actions = useMemo<Omit<PanelActions, "grab" | "widen">>(() => ({
    pin: (panel) => edit((d) => { const p = d.panels.find((x) => x.id === panel.id); if (p) p.pinned = !p.pinned; }, panel.pinned ? `Unpinned ${panel.title}` : `Pinned ${panel.title}`),
    writes: (panel) => {
      const agent = panel.writes !== "agent";
      edit((d) => { const p = d.panels.find((x) => x.id === panel.id); if (!p) return; if (agent) p.writes = "agent"; else delete p.writes; }, agent ? `Autora may write in ${panel.title}` : `${panel.title} is yours to write`);
      void tell(agent ? `let you fill "${panel.title}"` : `took back writing "${panel.title}": ask and suggest, the words are theirs`);
    },
    close: (panel) => {
      edit((d) => { fade(d, panel.id); }, `Put away ${panel.title}`);
      void tell(`put away "${panel.title}"`);
    },
    notThis: (panel) => {
      edit((d) => { fade(d, panel.id); }, `Not this: ${panel.title}`);
      dismiss(panel);
    },
    keep: (panel) => {
      edit((d) => { const p = d.panels.find((x) => x.id === panel.id); if (p) p.state = "live"; }, `Kept ${panel.title}`);
      void fetch(`${base}/use`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ panel: { ...panel, state: "live" } }) })
        .then((r) => r.json()).then((b: { recipe?: string }) => {
          if (b?.recipe) { quietly((d) => { const p = d.panels.find((x) => x.id === panel.id); if (p) p.recipe = b.recipe; }); flash(`"${panel.title}" is in the library now.`); void loadLibrary(); }
        }).catch(() => undefined);
      void tell(`kept the bespoke piece "${panel.title}" in the library`);
    },
    discard: (panel) => {
      edit((d) => { d.panels = d.panels.filter((x) => x.id !== panel.id); }, `Discarded ${panel.title}`);
      void tell(`discarded the draft "${panel.title}"`);
    },
    wake: (panel) => edit((d) => { const p = d.panels.find((x) => x.id === panel.id); if (p) p.state = "live"; }, `Brought back ${panel.title}`),
  }), [edit, quietly, tell, dismiss, base, flash, loadLibrary]);

  // ------------------------------------------------------------- board --

  const pickRecipe = useCallback((r: Recipe, at: { x: number; y: number }) => {
    // A document is a Pages document (docs/PANACEA-SPEC.md, S-D1): a new blank one, opened as the canvas's Documents piece.
    if (r.id === DOC_PIECE) {
      newFileRef.current?.("docx");
      return;
    }
    // Not a panel: a board, a surface of its own, where it was asked for.
    if ((r.id === BOARD_PIECE || r.id === FLOWCHART_PIECE)) {
      let err: string | null = null;
      edit((d) => {
        // Where it can be seen whole, as an agent's surface is: a board is too big to hang off the point they double-clicked.
        const flow = r.id === FLOWCHART_PIECE;
        const made = addSurfaceTo(d, { kind: "board", name: flow ? "Flowchart" : "Board", board: flow ? createBoard("guide", "flowchart") : createBoard() });
        if ("error" in made) err = made.error;
      }, r.id === FLOWCHART_PIECE ? "Added a flowchart" : "Added a board");
      if (err) setProblem(err);
      else void tell("added a board to think on");
      return;
    }
    let recipe = r;
    if (r.id.startsWith("blank.")) {
      // A blank piece gets a value of its own, so two sliders summoned are two values.
      let name = "value";
      for (let i = 2; live.current.values[name] !== undefined; i++) name = `value${i}`;
      const rebind = (n: Node): Node => ({ ...n, ...(n.bind ? { bind: name } : {}), ...(n.children ? { children: n.children.map(rebind) } : {}) });
      recipe = { ...r, tree: rebind(r.tree) };
    }
    let placed: Panel | null = null;
    edit((d) => {
      // Where the person asked for it, or the free spot nearest there: it never lands on top of something.
      const spot = nearestFree(d, recipe.w, estimateHeight(recipe.tree, recipe.w), { x: at.x + recipe.w / 2, y: at.y + 40 });
      const p = placeRecipe(d, recipe, { at: spot, by: "person", why: "You added it.", side: preferredSide(profile) });
      if ("error" in p) setProblem(p.error);
      else placed = p;
    }, `Summoned ${r.name}`);
    if (placed) void tell(`summoned "${r.name}"`, { kind: "use", recipe: r.id });
  }, [edit, live, profile, tell]);
  const onPick = useCallback((recipe: Recipe, at: { x: number; y: number }) => {
    if (nativeOpen && doc.ready) { pickRecipe(recipe, at); return; }
    void (async () => {
      const opened = await fetch(`${base}/open`, { method: "POST" });
      if (!opened.ok) throw new Error("The native workspace is switched off or could not be opened.");
      await refresh();
      pickRecipe(recipe, at);
    })().catch((error: unknown) => setProblem(error instanceof Error ? error.message : String(error)));
  }, [nativeOpen, doc.ready, pickRecipe, base, refresh]);
  const createFlowchart = useCallback(async () => {
    if (!sessionId) throw new Error("Open a workspace chat first.");
    const opened = await fetch(`${base}/open`, { method: "POST" });
    if (!opened.ok) throw new Error("The native workspace is switched off or could not be opened.");
    await saveNow();
    await refresh();
    let id = "";
    edit((draft) => {
      const made = addSurfaceTo(draft, { kind: "board", name: "Flowchart", board: createBoard("guide", "flowchart") });
      if ("error" in made) throw new Error(made.error);
      id = draft.surfaces.at(-1)?.id ?? "";
    }, "Added a flowchart");
    await saveNow();
    onJump?.("panacea");
    requestAnimationFrame(() => board.current?.jump(id));
  }, [sessionId, base, refresh, edit, saveNow, onJump]);
  useEffect(() => {
    if (nativeActions) nativeActions.current = { createFlowchart };
    return () => { if (nativeActions) nativeActions.current = null; };
  }, [nativeActions, createFlowchart]);

  const onFocus = useCallback((id: string) => {
    const s = live.current.surfaces.find((x) => x.id === id);
    edit((d) => { refocus(d, id); }, `Worked on ${s?.title ?? "a surface"}`);
    void tell(`moved to working on ${s?.title ?? id}`, { kind: "focus", surface: id });
  }, [edit, live, tell]);

  const addSurface = useCallback((input: SurfaceInput) => {
    let err: string | null = null;
    edit((d) => {
      const made = addSurfaceTo(d, input);
      if ("error" in made) err = made.error;
    }, `Added ${input.title ?? input.name}`);
    if (err) setProblem(err);
    else void tell(`added ${KINDS[input.kind].noun.replace(/^an? /, "the ")} ${input.name}`);
  }, [edit, tell]);

  const onFiles = useCallback((files: File[], at: { x: number; y: number }) => {
    void (async () => {
      const before = new Set(live.current.surfaces.map((x) => x.id));
      /* Every file is opened or named, never dropped without a word (S-C7): a big drop opens the first few and says which it left. */
      const { take, note } = dropSplit(files);
      const problems: string[] = [];
      for (const [i, f] of take.entries()) {
        try {
          const request = (how: "" | "replace" | "insert" | "beside" = "") => fetch(`${base}/import?name=${encodeURIComponent(f.name)}${how ? `&${how}=true` : ""}`, { method: "POST", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
          type Imported = { kind?: SurfaceKind | "engine" | "canvas"; engine?: string; artifact?: string; name?: string; px?: { w: number; h: number } | null; table?: SurfaceInput["table"]; doc?: SurfaceInput["doc"]; error?: string; replaceRequired?: boolean; canInsert?: boolean; canBeside?: boolean; slot?: number };
          let res = await request();
          let body = await res.json().catch(() => null) as Imported | null;
          /* A document dropped on the open one (answer 5, S-C7): put this one in at its end, open it in a piece of its own beside
             it (CV-16, one window per file), or open it in place of that one. */
          if (res.status === 409 && body?.replaceRequired && body.canInsert && body.canBeside) {
            const how = await sureOfThree(`There is already a document open in Documents. Put ${f.name} in at its end, open it beside that one, or open it in its place (save a copy first if you want to keep it)?`, "Insert", "Open beside", "Replace");
            if (how === "cancel") continue;
            if (how === "yes" || how === "other") {
              res = await request(how === "yes" ? "insert" : "beside");
              body = await res.json().catch(() => null) as Imported | null;
            }
          } else if (res.status === 409 && body?.replaceRequired && body.canInsert) {
            const how = await sureOr(`There is already a document open in Documents. Put ${f.name} in at its end, or open it in place of that one (save a copy first if you want to keep it)?`, "Insert", "Replace");
            if (how === "cancel") continue;
            if (how === "yes") {
              res = await request("insert");
              body = await res.json().catch(() => null) as Imported | null;
            }
          }
          if (res.status === 409 && body?.replaceRequired) {
            if (!body.canInsert && !(await sure(`${body.error ?? "This replaces open work."} Save a copy first if you want to keep it.`, "Replace work"))) continue;
            res = body.artifact
              ? await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/load`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ app: "panacea", artifact: body.artifact, replace: true, ...(body.engine ? { engine: body.engine } : {}) }),
              })
              : await request("replace");
            body = await res.json().catch(() => null) as Imported | null;
          }
          if (!res.ok || !body?.kind) throw new Error(body?.error ?? `Autora answered ${res.status}`);
          if (body.kind === "engine") {
            const mode = workspaceMode(body.engine ?? "");
            if (!mode || mode === "panacea") throw new Error("The imported file did not identify a supported work surface.");
            // The app's window goes where the file was let go, as a native piece does (S-C7). A phone's window is the screen. A
            // document opened beside another is its own piece (`engine:pages~2`, CV-16).
            const id = `engine:${pieceKey(mode, body.slot ?? 1)}`;
            if (!phone) {
              const size = board.current?.opens(mode);
              const spot = dropSpot(at, i);
              // Around the pointer, as a native piece is (rules.ts), not hung from it by its corner and mostly off the screen.
              edit((d) => {
                const wins = d.windows ?? (d.windows = []);
                const was = wins.find((w) => w.id === id);
                const { w, h } = was ?? size ?? { w: 1056, h: 740 };
                placeWindow(wins, id, { x: snap(spot.x - w / 2), y: snap(spot.y - h / 2), w, h }, { front: true });
              }, `Put ${f.name} where it was dropped`);
            }
            board.current?.jump(id);
            onJump?.(mode);
            continue;
          }
          if (body.kind === "canvas") {
            await refresh();
            requestAnimationFrame(() => board.current?.fit());
            continue;
          }
          if (!nativeOpen) {
            const open = await fetch(`${base}/open`, { method: "POST" });
            if (!open.ok) throw new Error("The native surface could not be opened.");
            await refresh();
          }
          addSurface({ kind: body.kind, name: body.name ?? f.name, artifact: body.artifact, px: body.px, table: body.table, doc: body.doc, at: dropSpot(at, i) });
        } catch (err) {
          problems.push(`${f.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (note) problems.push(note);
      if (problems.length) setProblem(problems.join(" "));
      // The person has just asked for these, so they are brought into view whole; what else is on the canvas stays as it was seen.
      window.setTimeout(() => {
        const made = live.current.surfaces.filter((x) => !before.has(x.id)).map((x) => x.id);
        if (made.length) board.current?.bringIn(made);
      }, 60);
    })();
  }, [base, addSurface, refresh, nativeOpen, onJump, sessionId, edit, phone, live]);
  const loaded = useCallback(async (result: { kind?: string; engine?: string }) => {
    if (result.kind === "engine") {
      const mode = workspaceMode(result.engine ?? "");
      if (!mode || mode === "panacea") throw new Error("The loaded file did not identify a supported work surface.");
      board.current?.jump(`engine:${mode}`);
      onJump?.(mode);
    } else {
      await refresh();
      requestAnimationFrame(() => board.current?.fit());
    }
  }, [refresh, onJump]);

  /* The board's right-click menu. New: a blank file of that kind, made and opened in its window as the toolbox beside the
     message box does (server/newfile.ts), and the view goes to it. Open file: a saved file from Artifacts, opened where it
     belongs, as Load does. Neither starts a turn. */
  const newFileRef = useRef<((kind: NewFileKind) => void) | null>(null);
  const newFile = useCallback((kind: NewFileKind) => {
    if (!sessionId) return;
    void (async () => {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/new`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }),
      });
      const body = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Autora answered ${res.status}`);
      const mode = NEW_MODE[kind];
      onJump?.(mode);
      // The window arrives with the next state from the server: go to it once it is on the board.
      for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => setTimeout(r, 150));
        if (document.querySelector(`.pw-engine[data-work="engine:${mode}"]`)) { board.current?.jump(`engine:${mode}`); break; }
      }
    })().catch((err: unknown) => setProblem(err instanceof Error ? err.message : String(err)));
  }, [sessionId, onJump]);
  newFileRef.current = newFile;
  /* New's other kinds (lib/panacea/newWork.ts, S-C3a): an app opened on its own blank work with no turn, as a new file is;
     or, for a kind with nothing to show until something is put in it, the sentence to Autora started in the chat box. */
  const newWork = useCallback((entry: NewEntry) => {
    if (entry.ask) { startSentence(entry.ask); return; }
    const route = sessionId ? openRoute(entry.kind, sessionId) : null;
    if (!route) return;
    void (async () => {
      const res = await fetch(route, { method: "POST" });
      const body = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Autora answered ${res.status}`);
      onJump?.(entry.mode);
      for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => setTimeout(r, 150));
        if (document.querySelector(`.pw-engine[data-work="engine:${entry.mode}"]`)) { board.current?.jump(`engine:${entry.mode}`); break; }
      }
    })().catch((err: unknown) => setProblem(`${entry.label} was not opened: ${err instanceof Error ? err.message : String(err)}`));
  }, [sessionId, onJump]);
  const [opening, setOpening] = useState(false);
  const openFile = useCallback(() => setOpening(true), []);
  const closeOpening = useCallback(() => setOpening(false), []);
  const openFilter = useCallback((f: ArtifactInfo) => loadable("panacea", f), []);
  const openPicked = useCallback((file: ArtifactInfo) => {
    setOpening(false);
    void (async () => {
      const result = await loadInto("panacea", sessionId, file);
      if (result) await loaded(result);
    })().catch((err: unknown) => setProblem(err instanceof Error ? err.message : String(err)));
  }, [sessionId, loaded]);

  /* Pieces copied or cut, one or several (S-S1, S-S3, S-C5a): kept here, with a mark on the clipboard that says which, so Ctrl+V
     or the canvas menu's Paste puts them where they are pasted: copies, or the pieces themselves the first time after a cut. */
  const copied = useRef<{ pieces: Surface[]; cut: boolean } | null>(null);
  const duplicateSurface = useCallback((s: Surface, at?: { x: number; y: number }) => {
    let err: string | null = null;
    edit((d) => { const made = copySurfaceTo(d, s, at); if ("error" in made) err = made.error; }, `Copied ${s.title}`);
    if (err) setProblem(err);
    else void tell(`made a copy of ${s.title}`);
  }, [edit, tell]);
  const copyPieces = useCallback((ids: readonly string[], cut: boolean) => {
    const pieces = live.current.surfaces.filter((x) => ids.includes(x.id));
    if (!pieces.length) return false;
    copied.current = { pieces: JSON.parse(JSON.stringify(pieces)) as Surface[], cut };
    void navigator.clipboard?.writeText?.(copyMark(pieces)).catch(() => undefined);
    const what = pieces.length > 1 ? `${pieces.length} pieces` : pieces[0]!.title;
    if (cut) {
      edit((d) => { for (const s of pieces) removeSurface(d, s.id); }, `Cut ${what}`);
      void tell(`cut ${what} from the canvas`);
    }
    flash(`${cut ? "Cut" : "Copied"} ${what}. Paste puts ${pieces.length > 1 ? "them" : "it"} where you point.`);
    return true;
  }, [edit, tell, live, flash]);
  const pastePieces = useCallback((at: { x: number; y: number }) => {
    const held = copied.current;
    if (!held) return;
    const { pieces, cut } = held;
    held.cut = false;
    const left = Math.min(...pieces.map((s) => s.x)), right = Math.max(...pieces.map((s) => s.x + s.w));
    const top = Math.min(...pieces.map((s) => s.y)), bottom = Math.max(...pieces.map((s) => s.y + s.h));
    const what = pieces.length > 1 ? `${pieces.length} pieces` : pieces[0]!.title;
    let err: string | null = null;
    edit((d) => {
      for (const s of pieces) {
        // Several keep their places beside each other, about the point.
        const made = copySurfaceTo(d, s, { x: at.x + s.x + s.w / 2 - (left + right) / 2, y: at.y + s.y + s.h / 2 - (top + bottom) / 2 }, cut);
        if ("error" in made) { err = made.error; return; }
      }
    }, `${cut ? "Moved" : "Copied"} ${what}`);
    if (err) setProblem(err);
    else void tell(cut ? `put ${what} back on the canvas` : `made a copy of ${what}`);
  }, [edit, tell]);

  const onPaste = useCallback((text: string, at: { x: number; y: number }) => {
    if (copied.current && text.trim() === copyMark(copied.current.pieces)) { pastePieces(at); return; }
    // Rows (most lines split the same way by tabs, commas or semicolons) are a table; anything else is words, and
    // lands as a page that is the person's to write on.
    const table = looksTabular(text) ? tableFrom(splitDelimited(text)) : null;
    if (table) { addSurface({ kind: "data", name: "Pasted table", title: "Pasted table", table, at }); return; }
    /* Plain words keep their lines: a document reads its text as Markdown, where a single line break is only a space, so
       pasted notes ran together as one paragraph. Text that is Markdown already (headings, lists, code) is left as it is.
       The page is called by its first line, as a person would call it. */
    const plain = text.trim().replace(/\r\n?/g, "\n");
    const marked = /^(\s*([-*+]|\d+[.)])\s+|#{1,6}\s+|```|>\s)/m.test(plain);
    const first = plain.split("\n")[0]!.replace(/^#{1,6}\s+/, "").trim();
    const title = (first && first.length <= 48 ? first : "Pasted text").replace(/[\\/:*?"<>|]+/g, "-");
    // Words are a document, and documents are Pages (docs/PANACEA-SPEC.md, S-S3): they go in as Markdown and open there.
    onFiles([new File([marked ? plain : plain.replace(/\n+/g, "\n\n")], `${title}.md`, { type: "text/markdown" })], at);
  }, [addSurface, onFiles, pastePieces]);

  const onRemoveSurface = useCallback((s: Surface) => {
    edit((d) => { removeSurface(d, s.id); }, `Removed ${s.title}`);
    void tell(`removed ${s.title} from the canvas`);
  }, [edit, tell]);

  /** Each native piece's own Undo and Redo, naming the step (its menu and Ctrl+Z on it; no canvas-wide undo: decision 3),
      and the pieces taken off in this sitting, which the board's menu brings back. */
  const { steps: pieceSteps, undoPiece, redoPiece, removed: removedPieces, bringBack } = doc;
  const history = useMemo(() => ({
    steps: pieceSteps, onUndo: undoPiece, onRedo: redoPiece,
    removed: [...removedPieces].reverse().map((r) => ({ label: r.label, act: () => { bringBack(r.surface.id); void tell(`brought back ${r.label}`); } })),
  }), [pieceSteps, undoPiece, redoPiece, removedPieces, bringBack, tell]);

  /** Panels put away, newest first, each brought back by a click in the board's right-click menu (no corner chip: S-X6). */
  const putAway = useMemo(() => [...canvas.gone].reverse().map((g) => ({
    label: g.title,
    act: () => { edit((d) => { restore(d, g.id); }, `Brought back ${g.title}`); void tell(`brought back "${g.title}"`); },
  })), [canvas.gone, edit, tell]);

  /** The hint was shown: kept with the person's profile, so it is never shown again (S-A6). */
  const onHinted = useCallback(() => {
    setProfile((p) => ({ ...p, hinted: Date.now() }));
    void fetch(`${base}/activity`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "hinted" }) }).catch(() => undefined);
  }, [base]);

  const onSurfaceSize = useCallback((s: Surface, px: { w: number; h: number }) => {
    if (s.px?.w === px.w && s.px?.h === px.h) return;
    quietly((d) => { const t = d.surfaces.find((x) => x.id === s.id); if (t) { t.px = px; KINDS[t.kind].settle?.(t); } });
  }, [quietly]);

  const onMoved = useCallback((panel: Panel, box: { x: number; y: number; w: number }) => {
    const anchor = live.current.surfaces.find((s) => s.id === panel.context);
    void tell(`moved "${panel.title}"`, anchor ? { kind: "move", box, anchor: { x: anchor.x, y: anchor.y, w: anchor.w, h: anchor.h } } : {});
  }, [live, tell]);

  const select = useCallback((ids: Set<string>) => setSelected(ids), []);

  // ---------------------------------------------------------- commands --

  useEffect(() => {
    if (!sessionId || !nativeOpen) return;
    const off = onPanaceaCommand((cmd) => {
      void (async () => {
        const claim = (await fetch(`${base}/claim?id=${encodeURIComponent(cmd.id)}`, { method: "POST" }).then((r) => r.json()).catch(() => null)) as { won?: boolean } | null;
        if (!claim?.won) return;
        const reply = (ok: boolean, value: unknown) =>
          fetch(`${base}/reply`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: cmd.id, ok, value }) }).catch(() => undefined);
        try {
          if (cmd.name === "render") {
            const s = live.current.surfaces.find((x) => x.id === cmd.args.surface);
            const img = s ? pictureOf(s.id) : null;
            if (!s || !img) throw new Error("That picture is not loaded in the window.");
            const format = cmd.args.format === "jpeg" ? "jpeg" : "png";
            const blob = await renderFull(img, s.params, format);
            const res = await fetch(`${base}/deliver?name=${encodeURIComponent(String(cmd.args.name ?? s.title))}`, { method: "POST", headers: { "Content-Type": `image/${format}` }, body: blob });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error((body as { error?: string } | null)?.error ?? `Autora answered ${res.status}`);
            await reply(true, body);
          } else if (cmd.name === "chart") {
            const svg = root.current?.querySelector<SVGSVGElement>(`[data-panel="${CSS.escape(String(cmd.args.panel))}"] svg.pa-chart`);
            if (!svg) throw new Error("That panel has no chart on screen.");
            const res = await fetch(`${base}/deliver?name=${encodeURIComponent(String(cmd.args.name ?? "chart"))}`, { method: "POST", headers: { "Content-Type": "image/svg+xml" }, body: standaloneSvg(svg) });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error((body as { error?: string } | null)?.error ?? `Autora answered ${res.status}`);
            await reply(true, body);
          } else await reply(false, { message: `The window does not know ${cmd.name}.` });
        } catch (err) {
          await reply(false, { message: err instanceof Error ? err.message : String(err) });
        }
      })();
    });
    void fetch(`${base}/ready`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ready: true }) }).catch(() => undefined);
    return () => {
      off();
      void fetch(`${base}/ready`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ready: false }), keepalive: true }).catch(() => undefined);
    };
  }, [base, live, saveNow, refresh, sessionId, nativeOpen]);

  // -------------------------------------------------------------- keys --

  const putAwaySelected = useCallback(() => {
    if (!selected.size) return;
    const ids = [...selected];
    edit((d) => { for (const id of ids) { const p = d.panels.find((x) => x.id === id); if (p && !p.pinned) fade(d, id); } }, ids.length > 1 ? `Put away ${ids.length} panels` : "Put away a panel");
    setSelected(new Set());
  }, [selected, edit]);

  const group = useCallback(() => {
    const ids = [...selected];
    if (ids.length < 2) return;
    const grouped = ids.every((id) => { const g = live.current.panels.find((p) => p.id === ids[0])?.group; return g && live.current.panels.find((p) => p.id === id)?.group === g; });
    const g = uid("g");
    edit((d) => { for (const p of d.panels) if (ids.includes(p.id)) { if (grouped) delete p.group; else p.group = g; } }, grouped ? "Ungrouped panels" : "Grouped panels");
  }, [selected, edit, live]);

  const onKey = (e: ReactKeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest(".pw-engine,.scrim")) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); saveCanvas(); return; }
    if (target.closest("input, textarea, select, iframe")) return;
    // Ctrl+Z is the piece's being worked on (decision 3): the canvas itself has no undo.
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); const at = live.current.focus; if (at) { if (e.shiftKey) doc.redoPiece(at); else doc.undoPiece(at); } }
    else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); const at = live.current.focus; if (at) doc.redoPiece(at); }
    else if (mod && (e.key.toLowerCase() === "c" || e.key.toLowerCase() === "x") && !window.getSelection()?.toString()) {
      const several = board.current?.picked() ?? [], at = live.current.focus;
      if (copyPieces(several.length > 1 ? several : at ? [at] : [], e.key.toLowerCase() === "x")) e.preventDefault();
    }
    // Ctrl+D makes a copy of the piece being worked on, as the menu's Duplicate does (S-S1). A piece that took the key for
    // its own Duplicate (Music's clip) has already said so.
    else if (mod && e.key.toLowerCase() === "d" && !e.shiftKey) {
      if (e.defaultPrevented) return;
      const s = live.current.surfaces.find((x) => x.id === live.current.focus);
      if (s) { e.preventDefault(); duplicateSurface(s); }
    }
    else if (mod && e.key.toLowerCase() === "g") { e.preventDefault(); group(); }
    else if (e.key === "/") { e.preventDefault(); board.current?.summonHere(); }
    else if (e.key === "Delete" || e.key === "Backspace") { if (selected.size) { e.preventDefault(); putAwaySelected(); } }
    else if (e.key === "Escape") setSelected(new Set());
  };

  const keep = useCallback(async () => {
    await doc.saveNow();
    return keptAs(await fetch(`${base}/keep`, { method: "POST" }));
  }, [doc, base]);
  /* Save canvas (the canvas menu's entry and Ctrl+S on the board, S-C3c): a copy kept in Artifacts. A saved canvas opens
     again with the canvas menu's Open a file… (a .panacea.json opens as the canvas). Saving is silent (S-W5):
     only a failure is said, as "Not saved" and why. */
  const saveCanvas = useCallback(() => {
    if (!nativeOpen || !doc.ready) return;
    void keep().catch((err: unknown) => setProblem(`Not saved. ${err instanceof Error ? err.message : String(err)}`));
  }, [keep, nativeOpen, doc.ready]);

  // On a phone the bar is gone; the message box's folder sheet opens files here and saves the canvas (panaceaBridge).
  useEffect(() => {
    const onLoaded = (e: Event) => { void loaded((e as CustomEvent<LoadResult>).detail).catch((err: unknown) => setProblem(err instanceof Error ? err.message : String(err))); };
    window.addEventListener(PANACEA_LOADED, onLoaded);
    return () => window.removeEventListener(PANACEA_LOADED, onLoaded);
  }, [loaded]);
  useEffect(() => offerKeep(nativeOpen && doc.ready ? keep : null), [keep, nativeOpen, doc.ready]);

  /* Where the canvas's controls are shown: the slot in the app's header. Found once it is in the page (the header is
     drawn before this window, but a window can outlive a header that is redrawn). */
  const [barHost, setBarHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const find = () => setBarHost(document.getElementById(CANVAS_BAR_SLOT));
    find();
    const watch = new MutationObserver(find);
    const header = document.querySelector(".top");
    if (header) watch.observe(header, { childList: true });
    return () => watch.disconnect();
  }, []);
  const note = doc.notice ?? problem;
  /* The bar (canvas name, and Saving… or Not saved when there is that to say) is for native work. Save canvas and Load
     canvas… are in the canvas menu, not on it (S-C3c). With none on the canvas it has nothing to say,
     so it is there in place but unseen and out of reach, and arrives with the first piece of work. A problem or a load in
     progress is always said. Files are put on the canvas by dropping or pasting them. */
  const idleBar = !note && !canvas.surfaces.length && !canvas.panels.length;
  const selectionGrouped = selected.size > 1 && (() => { const ids = [...selected]; const g = canvas.panels.find((p) => p.id === ids[0])?.group; return !!g && ids.every((id) => canvas.panels.find((p) => p.id === id)?.group === g); })();

  return (
    <PanaceaCtx.Provider value={api}>
      <div ref={root} className="pa-window" data-density={densityOf(displayProfile, focusedKind)} data-surface-kind={focusedKind ?? "none"}
        tabIndex={0} onKeyDown={onKey} aria-label="Panacea"
        onPointerDownCapture={() => setPointerBusy(true)}
        onFocusCapture={(e) => { if ((e.target as HTMLElement).closest("input,textarea,[contenteditable='true']")) setFieldBusy(true); }}
        onBlurCapture={(e) => { if (!(e.relatedTarget as HTMLElement | null)?.closest?.("input,textarea,[contenteditable='true']")) setFieldBusy(false); }}>
        {/* The canvas's name and whether it is saved are in the app's one header on a desktop,
            not in a second bar under it: drawn here, shown there (the slot App.tsx keeps in the header). */}
        {!phone && barHost && createPortal(
          <div className="pa-canvas-bar" data-idle={idleBar ? "" : undefined} {...(idleBar ? ({ inert: "" } as object) : {})}>
            {/* One name in the header, not two: a canvas still called what its chat is (or was, before the chat was named
                from its first message) shows no name of its own until the pointer or the keys are on its bar. */}
            {nativeOpen && <input className={`st-song-name${sameName(canvas.name, barHost.dataset.chat) ? " is-same" : ""}`} value={canvas.name} size={Math.max(4, canvas.name.length + 1)} maxLength={80} aria-label="Canvas name"
              title="The canvas's name" disabled={!doc.ready}
              onChange={(e) => { const name = e.target.value; edit((d) => { d.name = name; }, "Renamed the canvas", "name"); }} />}
            {nativeOpen && <span className={`pdf-bar-note st-save is-${doc.save}`}>{!doc.ready ? doc.notice ? "Not loaded" : "Opening the canvas…" : doc.save === "saving" ? "Saving…" : doc.save === "error" ? "Not saved" : ""}</span>}
          </div>, barHost)}
        {note && (
          <div className="pdf-problem" role="status">
            {note}
            <button type="button" className="btn-x st-x" onClick={() => { setProblem(null); doc.dismiss(); }} aria-label="Dismiss"><IconX size={11} /></button>
          </div>
        )}
        <Board
          canvas={canvas}
          fresh={doc.fresh}
          edit={edit}
          quiet={quietly}
          loaded={doc.ready}
          hold={doc.hold}
          recipes={recipes}
          actions={actions}
          selected={selected}
          setSelected={select}
          onPick={onPick}
          onFocus={onFocus}
          onFiles={onFiles} onLink={link} onJoined={joined}
          onPaste={onPaste}
          onRemoveSurface={onRemoveSurface}
          onDuplicateSurface={duplicateSurface}
          onCopySurfaces={copyPieces}
          onSay={flash}
          onSurfaceSize={onSurfaceSize}
          history={history}
          putAway={putAway}
          hintFirstPiece={profileRead && !profile.hinted}
          onHinted={onHinted}
          onMoved={onMoved}
          handle={board}
          scene={scene}
          hosted={hosted}
          ready={hosted.length > 0 || !nativeOpen || doc.ready}
          followTarget={followTarget}
          onJumpWork={onJump}
          onCloseWork={onCloseWork}
          navigationHost={navigationHost}
          onNewFile={sessionId ? newFile : undefined} onNewWork={sessionId ? newWork : undefined}
          onOpenFile={sessionId ? openFile : undefined}
          onSaveCanvas={sessionId && nativeOpen && doc.ready ? saveCanvas : undefined}
          onEndJoin={(from, to, how, part) => void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/endjoin`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from, to, how, ...(part ? { part } : {}) }),
          }).catch(() => undefined)}
          following={following}
          followWaiting={followWaiting}
          lit={doc.fresh}
          onFollow={onFollow}
        >
          {selected.size > 1 && (
            <div className="pa-selbar pa-chrome" role="toolbar" aria-label="Picked panels">
              <span>{selected.size} picked</span>
              <button type="button" onClick={group}>{selectionGrouped ? "Ungroup" : "Group"}</button>
              <button type="button" onClick={putAwaySelected}>Put away</button>
            </div>
          )}
          {toast && <div className="pa-toast pa-chrome" role="status">{toast}</div>}
        </Board>
        {opening && (
          <LibraryPicker tabs={["files"]} title="Open a file" action="Open" filter={openFilter} single onClose={closeOpening}
            onPick={(picked) => { if (picked.files[0]) openPicked(picked.files[0]); }} />
        )}
      </div>
    </PanaceaCtx.Provider>
  );
}
