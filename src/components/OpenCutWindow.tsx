import { sayOnCanvas } from "../lib/panaceaBridge";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBootWatch } from "../lib/bootWatch";
import { holdSurface, useCollab } from "../lib/collab";
import { LoadButton } from "./LoadButton";
import { useWindowFull } from "../lib/fullscreen";
import { onVideoCommand, onVideoState, useVideoState, videoStateNow, type VideoCommand } from "../lib/opencut";
import { PROJECTS, workOf } from "../lib/opencutWork";
import { asPage, madeElsewhere, pageId } from "../lib/page";
import { AWAY, useAway } from "../lib/away";
import { onPieceAction, setPieceStatus } from "../lib/pieceBus";
import { autoraGroup, fileGroup, lastIcons } from "./panacea/pieceMenu";
import { useWrites } from "../lib/useWrites";
import { beforeLeaving } from "../lib/leaving";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import { MenuControls, menuControls, type MenuControl } from "./panacea/MenuControls";
import { UNSENT, sendWords } from "../lib/sendWords";
import { showHistory } from "../lib/pieceHistory";
import {
  IconCopy, IconCutLeft, IconCutRight, IconDownload, IconFolder, IconImage, IconPause, IconPlay, IconRotateCcw, IconRotateCw,
  IconScenes, IconScissors, IconTimeline, IconTitle, IconTransition, IconContrast, IconPlus, IconTrash } from "./Icons";

/**
 * The video window: OpenCut's editor, beside the conversation.
 *
 * The editor is its own build (opencut-editor/), served at /opencut-editor/
 * and run in a frame sandboxed without an origin, so it cannot reach this app
 * or its API. This component is its only way out, and the whole wire between
 * them is `postMessage`:
 *
 *   frame -> here   store requests (where its projects and media are kept: the
 *                   server, see server/opencut.ts), its state, a finished export
 *   here -> frame   the answers, Autora's theme, and the agent's commands
 *
 * The agent does not edit the project behind the editor's back. It asks the
 * editor to, and the editor does it with its own timeline commands.
 *
 * It is a piece with no title bar (MD-4, docs/PANACEA-SPEC.md S-W1), on a phone too: the preview and the timeline are one
 * piece, its name is on the board's handle, and every tool is in its menu, the shared one (BoardMenu, as
 * Music's), drawn here from what the frame says it holds (opencut-editor/src/autora/piece.tsx) when a right-click, a held
 * finger or the menu key asks for it inside the frame, or a right-click on the handle outside it.
 *
 *   frame -> here   menu (where, its entries, and the picked title's controls), menu-title (those controls again, once one changed)
 *   here -> frame   tool (the entry picked), title (one of its controls changed), menu-at (open it at this point)
 */

/** One of the frame's entries (opencut-editor/src/autora/piece.tsx, MenuEntry). */
interface FrameEntry { id: string; label: string; group: string; on?: boolean; keys?: string }
/** Controls for what is picked, under a name of their own (opencut-editor/src/autora/looks.ts). */
interface Look { label: string; controls: MenuControl[] }
const menuLooks = (said: unknown): Look[] => (Array.isArray(said) ? said as Array<Partial<Look> | null> : []).flatMap((l) => {
  const controls = menuControls(l?.controls);
  return typeof l?.label === "string" && controls.length ? [{ label: l.label, controls }] : [];
}).slice(0, 4);

/** The menu's groups, in order (docs/MEDIA-MENUS.md, Video); File is last and adds the window's own entries. */
const GROUPS: Array<[string, ReactNode]> = [
  ["Media file", <IconImage key="m" size={15} />],
  ["Add", <IconPlus key="a" size={15} />], ["Clip", <IconScissors key="c" size={15} />], ["Timeline", <IconTimeline key="t" size={15} />], ["Scenes", <IconScenes key="s" size={15} />],
  ["Playback", <IconPlay key="p" size={15} />], ["Projects", <IconFolder key="r" size={15} />],
];
/** The icons along the menu's top, in the order they are wanted, while the work needs them (S-M2). */
const QUICK: Array<[string, string]> = [
  // On a file of the Media panel, what is done with it.
  ["media:add", "A default for a file"], ["media:remove", "A default for a file"],
  ["play", "A default for video"], ["split", "A default for video"], ["delete", "A default for video"], ["duplicate", "A default for video"],
  ["splitleft", "A default for video"], ["splitright", "A default for video"], ["media", "A default for video"], ["text", "A default for video"],
];
const quickIcon = (id: string, on?: boolean): ReactNode => {
  switch (id) {
    case "play": return on ? <IconPause size={16} /> : <IconPlay size={16} />;
    case "split": return <IconScissors size={16} />;
    case "splitleft": return <IconCutLeft size={16} />;
    case "splitright": return <IconCutRight size={16} />;
    case "delete": case "media:remove": return <IconTrash size={16} />;
    case "media:add": return <IconPlus size={16} />;
    case "duplicate": return <IconCopy size={16} />;
    case "media": return <IconImage size={16} />;
    case "text": return <IconTitle size={16} />;
    case "undo": return <IconRotateCcw size={16} />;
    case "redo": return <IconRotateCw size={16} />;
    default: return <IconDownload size={16} />;
  }
};
/** A switch has a tick while it is on, as Music's Loop does. */
const SWITCHES = new Set(["snapping", "ripple", "bookmark"]);

/** The theme tokens the editor takes from this page (opencut-editor/src/autora/autora.css, `--a-*`). */
const THEME: Array<[string, string]> = [
  ["--bg", "--a-bg"], ["--s1", "--a-s1"], ["--s2", "--a-s2"], ["--s3", "--a-s3"], ["--s4", "--a-s4"], ["--sink", "--a-sink"],
  ["--border", "--a-border"], ["--border-strong", "--a-border-strong"],
  ["--text", "--a-text"], ["--text-2", "--a-text-2"], ["--text-3", "--a-text-3"],
  ["--accent", "--a-accent"], ["--accent-light", "--a-accent-light"], ["--accent-deep", "--a-accent-deep"], ["--on-accent", "--a-on-accent"],
  ["--accent-soft", "--a-accent-soft"], ["--accent-line", "--a-accent-line"], ["--accent-2", "--a-accent-2"],
  ["--live", "--a-live"], ["--warn", "--a-warn"], ["--danger", "--a-danger"],
  ["--sans", "--a-sans"], ["--mono", "--a-mono"], ["--r-sm", "--a-r-sm"], ["--r", "--a-r"], ["--r-lg", "--a-r-lg"],
];

function themeVars(): Record<string, string> {
  const css = getComputedStyle(document.documentElement);
  const out: Record<string, string> = {};
  for (const [from, to] of THEME) {
    const v = css.getPropertyValue(from).trim();
    if (v) out[to] = v;
  }
  return out;
}

/** How long the editor may take: an export or an import is as long as the file. */
const LONG: Record<string, number> = { export: 31 * 60_000, import_media: 11 * 60_000 };

export function OpenCutWindow({ sessionId, phone }: { sessionId: string; phone: boolean }) {
  const desk = useVideoState();
  const frame = useRef<HTMLIFrameElement>(null);
  /* The project the frame opens on is the one open when the window mounted, and the frame's address never changes
     after that: it moves between projects itself, and a new address would reload it in the middle of the agent's work. */
  const [opening] = useState(desk.projectId ?? null);
  const mine = useCollab().held.includes("video");
  const [full] = useWindowFull();
  /** Autora's theme, and whether the editor has the whole area: then its panels run to the edges (autora.css, `data-full`). */
  const looks = useRef(() => ({ type: "autora:opencut:theme", vars: themeVars(), full }));
  looks.current = () => ({ type: "autora:opencut:theme", vars: themeVars(), full });
  /** A piece with no title bar, on a phone as well (MD-4, PC-1): its menu holds what the bar did. */
  const windowless = true;
  const root = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; at: { x: number; y: number }; entries: FrameEntry[]; title: MenuControl[]; looks: Look[] } | null>(null);
  const writes = useWrites(sessionId, "video", menu);
  const [loadNonce, setLoadNonce] = useState(0);
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);

  /** This window's frame has said it is up: until then a command sent to it would be lost, so it claims none. */
  const up = useRef(false);
  /** Goes up when the frame is loaded afresh: a start that failed or stalled is tried once more by itself. */
  const [generation, setGeneration] = useState(0);
  useBootWatch(() => up.current, `${sessionId}:${generation}`, "video editor", setTrouble);

  const post = useCallback((msg: Record<string, unknown>) => {
    frame.current?.contentWindow?.postMessage(msg, "*");
  }, []);

  const query = `session=${encodeURIComponent(sessionId)}`;

  /** Each project this page has read or written: the revision it was at, and its work (lib/opencutWork.ts). */
  const held = useRef(new Map<string, { rev: number; work: string }>());
  /** The project in the frame, as it says. */
  const here = useRef<string | null>(null);
  const followRef = useRef<(project: string) => Promise<void>>(async () => undefined);

  const through = useAway((away) => { setUnsaved(away); setTrouble(away ? AWAY : null); });
  /** What the editor keeps, kept on the server. Media files go as bytes; everything else as JSON. */
  const store = useCallback(async (req: { op: string; ns: string; key?: string; value?: unknown }): Promise<unknown> => {
    if (req.op === "captions") {
      const res = await fetch(`/api/opencut/captions${req.key ? `?lang=${encodeURIComponent(req.key)}` : ""}`, req.value ? { method: "POST", headers: { "Content-Type": "audio/wav" }, body: req.value as Blob } : undefined);
      return (await res.json().catch(() => null)) ?? { error: { message: `Autora answered ${res.status}` } };
    }
    const isFiles = req.ns.startsWith("files/");
    if (isFiles && req.op === "get") {
      const res = await fetch(`/api/opencut/file?ns=${encodeURIComponent(req.ns)}&key=${encodeURIComponent(req.key ?? "")}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Autora answered ${res.status}`);
      const meta = JSON.parse(decodeURIComponent(res.headers.get("X-Opencut-Meta") ?? "%7B%7D")) as { name?: string; type?: string; lastModified?: number };
      return { name: meta.name ?? req.key, type: meta.type ?? "", lastModified: meta.lastModified ?? 0, blob: await res.blob() };
    }
    if (isFiles && req.op === "set") {
      const kept = req.value as { name: string; type: string; lastModified: number; blob: Blob };
      const q = new URLSearchParams({ ns: req.ns, key: req.key ?? "", name: kept.name, type: kept.type, modified: String(kept.lastModified) });
      const res = await through(() => fetch(`/api/opencut/file?${q}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: kept.blob }));
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? `Autora answered ${res.status}`);
      return null;
    }
    // Not application/json: the app's own parser stops at 5 MB, and a project with its thumbnail is not far off.
    // A project goes with the revision this page has of it, so an old copy is never written over another page's work.
    const project = req.ns === PROJECTS && (req.op === "get" || req.op === "set") ? req.key : undefined;
    const has = project ? held.current.get(project) : undefined;
    const res = await through(() => fetch(`/api/opencut/kv?${query}`, {
      method: "POST", headers: { "Content-Type": "text/plain", ...asPage }, body: JSON.stringify(project && req.op === "set" && has ? { ...req, rev: has.rev } : req),
    }));
    const body = (await res.json().catch(() => null)) as { value?: unknown; rev?: number; error?: { message?: string } } | null;
    if (res.status === 409 && project) {
      // Someone's newer work is there: it is taken. Said only when there was a change here that goes with it.
      if (workOf(req.value) !== has?.work) setTrouble("The video was changed on another page, so your last change here was not kept.");
      window.setTimeout(() => void followRef.current(project), 0);
      return null;
    }
    if (!res.ok) throw new Error(body?.error?.message ?? `Autora answered ${res.status}`);
    if (project && typeof body?.rev === "number") held.current.set(project, { rev: body.rev, work: workOf(req.op === "set" ? req.value : body.value) });
    return body?.value ?? null;
  }, [query, through]);

  const send = useCallback((path: string, body: unknown) => {
    void fetch(`/api/opencut/${path}?${query}`, { method: "POST", headers: { "Content-Type": "application/json", ...asPage }, body: JSON.stringify(body) }).catch(() => undefined);
  }, [query]);

  /** Commands in flight to the frame: its answers find their way back here. */
  const waiting = useRef(new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>());
  const seq = useRef(0);
  const toFrame = useCallback((name: string, args: Record<string, unknown>): Promise<unknown> => new Promise((resolve, reject) => {
    const id = ++seq.current;
    const timer = setTimeout(() => {
      waiting.current.delete(id);
      reject(new Error(`The editor did not answer ${name}`));
    }, LONG[name] ?? 120_000);
    waiting.current.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    post({ type: "autora:opencut:command", id, name, args });
  }), [post]);

  /* The same project open on another page (a phone and a computer): what is done there is taken here, one time after another, and a
     project the other page opened in this chat is opened here too. A change made here meanwhile is written first, so it is refused and
     said if it cannot be kept, never dropped without a word. */
  const following = useRef<{ again: boolean } | null>(null);
  followRef.current = async (project) => {
    if (following.current) { following.current.again = true; return; }
    const run: { again: boolean } = { again: true };
    following.current = run;
    try {
      while (run.again && up.current && here.current === project) { run.again = false; await toFrame("follow", { projectId: project }); }
    } catch { /* the frame went: it reads the project as it is when it is back */ }
    following.current = null;
  };
  useEffect(() => onVideoState(() => {
    const now = videoStateNow();
    if (!now.open || !now.projectId || !up.current) return;
    if (now.projectId !== here.current) {
      if (now.on !== undefined && now.on !== pageId) void toFrame("open_project", { projectId: now.projectId }).catch(() => undefined);
    } else if (madeElsewhere(now) && (now.rev ?? 0) > (held.current.get(now.projectId)?.rev ?? Infinity)) {
      const project = now.projectId;
      void toFrame("keep", {}).catch(() => undefined).then(() => followRef.current(project));
    }
  }), [toFrame]);

  /* The editor writes its project a moment after a change: asked for at once when the chat is left or the page put away. */
  useEffect(() => beforeLeaving(() => (up.current ? toFrame("keep", {}) : Promise.resolve()), true), [toFrame]);

  // What the frame says.
  useEffect(() => {
    const answer = (id: unknown, run: () => Promise<unknown>) => {
      if (typeof id !== "number") return;
      run().then(
        (value) => post({ type: "autora:opencut:result", id, ok: true, value }),
        (err: unknown) => {
          const message = String((err as Error)?.message ?? err);
          setTrouble(message);
          post({ type: "autora:opencut:result", id, ok: false, value: { message } });
        },
      );
    };
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const msg = e.data as Record<string, unknown> | null;
      if (!msg || typeof msg !== "object") return;
      switch (msg.type) {
        case "autora:opencut:store":
          answer(msg.id, () => store(msg.req as { op: string; ns: string }));
          break;
        case "autora:opencut:deliver":
          answer(msg.id, async () => {
            const q = new URLSearchParams({ session: sessionId, name: String(msg.name ?? "video.mp4"), mime: String(msg.mime ?? "video/mp4") });
            const res = await fetch(`/api/opencut/deliver?${q}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: msg.data as ArrayBuffer });
            const body = (await res.json().catch(() => null)) as { artifact?: string; error?: { message?: string } } | null;
            if (!res.ok || !body?.artifact) throw new Error(body?.error?.message ?? `Autora answered ${res.status}`);
            return { artifact: body.artifact };
          });
          break;
        case "autora:opencut:state":
          here.current = typeof msg.projectId === "string" ? msg.projectId : null;
          send("state", { projectId: msg.projectId ?? null, name: msg.name ?? null });
          break;
        case "autora:opencut:menu": {
          /* The frame asked for its menu at a point of its own: drawn on the board (or on this window), where that point is. */
          const f = frame.current, host = root.current?.closest<HTMLElement>(".pa-board") ?? root.current;
          if (!f || !host || !Array.isArray(msg.entries)) break;
          const fr = f.getBoundingClientRect(), k = f.offsetWidth ? fr.width / f.offsetWidth : 1;
          const hr = host.getBoundingClientRect(), hk = host === root.current && host.offsetWidth ? hr.width / host.offsetWidth : 1;
          const x = (fr.left + Number(msg.x) * k - hr.left) / hk, y = (fr.top + Number(msg.y) * k - hr.top) / hk;
          const entries = (msg.entries as unknown[]).filter((e): e is FrameEntry => !!e && typeof (e as FrameEntry).id === "string" && typeof (e as FrameEntry).label === "string").slice(0, 120);
          setMenu({ x, y, at: { x, y }, entries, title: menuControls(msg.title), looks: menuLooks(msg.looks) });
          break;
        }
        case "autora:opencut:menu-title":
          setMenu((m) => (m ? { ...m, title: menuControls(msg.title), looks: menuLooks(msg.looks) } : m));
          break;
        case "autora:opencut:changed":
          send("changed", {});
          break;
        case "autora:opencut:pick":
          send("pick", { text: String(msg.text ?? "") });
          break;
        case "autora:opencut:ready":
          up.current = true;
          setTrouble(null);
          post(looks.current());
          send("ready", { ready: true });
          break;
        case "autora:opencut:problem": {
          // The editor could not start, and said why: shown here, and told to the server so the agent hears it at once.
          if (up.current) break;
          const message = String(msg.message ?? "it stopped while starting").slice(0, 300);
          setTrouble(`The video editor could not start: ${message}`);
          send("ready", { ready: false, problem: message });
          break;
        }
        case "autora:opencut:reply": {
          const w = typeof msg.id === "number" ? waiting.current.get(msg.id) : undefined;
          if (!w || typeof msg.id !== "number") break;
          waiting.current.delete(msg.id);
          if (msg.ok) w.resolve(msg.value);
          else w.reject(new Error(String((msg.value as { message?: string } | null)?.message ?? "The editor could not do that")));
          break;
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [post, send, sessionId, store]);

  // A window that has just mounted (or reloaded its frame) has a frame that has not started: the server must not send it
  // commands yet.
  useEffect(() => {
    up.current = false;
    send("ready", { ready: false });
  }, [send, generation]);

  /* Up, it says so again every few seconds: the server forgets when it restarts (an update), and a word said once would
     then leave the agent waiting on an editor that is plainly there. */
  useEffect(() => {
    const beat = window.setInterval(() => { if (up.current) send("ready", { ready: true }); }, 5000);
    return () => window.clearInterval(beat);
  }, [send]);

  /* Not up after half a minute (a fetch that stalled, a start that hung): the frame is loaded once more, as a person would
     reload it. Only once: a second failure is said, not hidden behind more tries. */
  useEffect(() => {
    if (generation > 0) return;
    const timer = window.setTimeout(() => {
      if (up.current) return;
      setTrouble("The video editor is taking a while to start, so it is being loaded again.");
      setGeneration(1);
    }, 30_000);
    return () => window.clearTimeout(timer);
  }, [generation]);

  // Autora's theme, followed: another theme, font or text size here is another one in the editor.
  useEffect(() => {
    const push = () => post(looks.current());
    push();
    const observer = new MutationObserver(push);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-font", "style", "class"] });
    return () => observer.disconnect();
  }, [post, full]);

  /** One command from the agent, done by the editor and answered. */
  const play = useCallback(async (cmd: VideoCommand): Promise<unknown> => {
    let args = cmd.args;
    const name = cmd.name;
    // A file to import comes through the app's own route, by a link the agent's tool made.
    if (name === "import_media" && typeof args.sourceToken === "string") {
      const res = await fetch(`/api/opencut/source/${encodeURIComponent(args.sourceToken)}?${query}`);
      if (!res.ok) throw new Error("The file to import is no longer available");
      const { sourceToken: _t, ...rest } = args;
      args = { ...rest, file: await res.blob() };
      await toFrame("panel", { tab: "media", quiet: true }).catch(() => undefined);
    }
    return await toFrame(name, args);
  }, [query, toFrame]);

  // The agent's commands for this chat. The first window to claim one does it: the same chat open in two tabs must not cut twice.
  useEffect(() => onVideoCommand((cmd) => {
    if (!up.current) return;
    void (async () => {
      const claim = await fetch(`/api/opencut/claim?${query}&id=${encodeURIComponent(cmd.id)}`, { method: "POST", headers: asPage })
        .then((r) => (r.ok ? (r.json() as Promise<{ won?: boolean }>) : { won: false }))
        .catch(() => ({ won: false }));
      if (!claim.won) return;
      try {
        send("reply", { id: cmd.id, ok: true, value: await play(cmd) });
      } catch (err) {
        send("reply", { id: cmd.id, ok: false, value: { message: String((err as Error)?.message ?? err) } });
      }
    })();
  }), [play, query, send]);

  /** Save: the editor writes the project now. A video project is yours across chats, so it stays here (Export makes the
      video file, which goes to Artifacts). */
  const keep = useCallback(async () => {
    await toFrame("save", {});
    return "Saved the project";
  }, [toFrame]);

  /* The board's handle and the menu ask; this window does what is its own (Board.tsx does Maximise, Close, Rename's field). */
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const mineRef = useRef(mine);
  mineRef.current = mine;
  const saveNow = useCallback(() => {
    setSaving(true);
    void keepRef.current().then(
      () => { setUnsaved(false); setTrouble(null); },
      (err: unknown) => { setUnsaved(true); setTrouble(`Not saved: ${err instanceof Error ? err.message : String(err)}`); },
    ).finally(() => setSaving(false));
  }, []);
  useEffect(() => onPieceAction("video", (action, arg) => {
    switch (action) {
      case "menu": post({ type: "autora:opencut:menu-at", x: 16, y: 16 }); return true;
      case "save": saveNow(); return true;
      case "load": setLoadNonce((n) => n + 1); return true;
      case "control": void holdSurface(sessionId, "video", !mineRef.current); return true;
      case "rename-to":
        if (typeof arg === "string" && arg.trim()) void toFrame("rename", { name: arg.trim().slice(0, 80) }).catch((err: unknown) => setTrouble(`Not renamed: ${err instanceof Error ? err.message : String(err)}`));
        return true;
      default: return false;
    }
  }), [post, saveNow, sessionId, toFrame]);
  useEffect(() => { if (windowless) setPieceStatus("video", { saving, unsaved, name: desk.name ?? "" }); }, [windowless, saving, unsaved, desk.name]);

  /** The menu, built from what the frame holds now and the window's own entries (S-M6: what does not apply is left out). */
  const buildMenu = ({ entries, title, looks }: { entries: FrameEntry[]; title: MenuControl[]; looks: Look[] }): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const close = () => setMenu(null);
    const tool = (id: string) => () => { post({ type: "autora:opencut:tool", id }); };
    const entry = (e: FrameEntry) => ({ label: e.label, ...(SWITCHES.has(e.id) || e.id.startsWith("scene:") ? { on: !!e.on } : {}), keys: e.keys, act: () => { tool(e.id)(); if (e.id !== "play") close(); } });
    const byId = new Map(entries.map((e) => [e.id, e]));
    const onFile = byId.has("media:add");
    const icons: BoardMenuIcon[] = QUICK.flatMap(([id, why]): BoardMenuIcon[] => {
      if (onFile && !/^(media|text)/.test(id)) return []; // The clip's own are for a clip.
      const e = byId.get(id);
      // With a title picked, the T is that title's look; without one it adds a title, as Add's Text always does.
      if (id === "text" && title.length) return [{ label: "Text", icon: quickIcon(id), act: () => undefined, opens: "Text", why }];
      return e ? [{ label: e.label, icon: quickIcon(id, e.on), on: e.on, act: tool(id), why }] : [];
    });
    icons.push(...lastIcons({ why: "A default for video", save: saveNow, undo: { act: tool("undo"), off: !byId.get("undo") }, redo: { act: tool("redo"), off: !byId.get("redo") } }));
    const items: BoardMenuItem[] = GROUPS.flatMap(([group, icon]) => {
      const list = entries.filter((e) => e.group === group);
      return list.length ? [{ label: group, icon, items: list.map(entry) }] : [];
    });
    // The picked title's look is set in the menu itself (S-M3), first, since it is what is being worked on.
    const setTitle = (id: string, value: unknown) => post({ type: "autora:opencut:title", id, value });
    // Then how the picked clips come in and go out, and their light and colour.
    items.unshift(...looks.map(({ label, controls }) => ({ label, icon: label === "Transition" ? <IconTransition size={15} /> : <IconContrast size={15} />, controls: () => <MenuControls controls={controls} set={setTitle} /> })));
    if (title.length) items.unshift({ label: "Text", icon: <IconTitle size={15} />, controls: () => <MenuControls controls={title} set={setTitle} /> });
    const run = (fn: () => void) => () => { close(); fn(); };
    // The one File group (S-W3), and Take control and who writes in Autora (S-W6). The editor's own Settings and Shortcuts
    // are the Projects group's, not the file's.
    const own = (id: string) => byId.get(id);
    const out = ["export"].flatMap((id) => { const e = own(id); return e ? [{ ...entry(e), label: "Export…", icon: <IconDownload size={15} /> }] : []; });
    const extra = ["settings", "shortcuts"].flatMap((id) => { const e = own(id); return e ? [entry(e)] : []; });
    if (extra.length) {
      const projects = items.find((it): it is Extract<BoardMenuItem, { items: unknown }> => it.label === "Projects" && "items" in it);
      if (projects) projects.items.push(...extra); else items.push({ label: "Projects", icon: <IconFolder size={15} />, items: extra });
    }
    const undo = own("undo"), redo = own("redo");
    items.push(fileGroup({ key: "video", wrap: run,
      save: { act: saveNow, off: !desk.name }, open: () => setLoadNonce((n) => n + 1),
      // The editor's own copy of the project, listed with the others under Projects.
      ...(desk.projectId && desk.name ? { duplicate: () => void toFrame("save", {}).then(() => toFrame("project_duplicate", { projectId: desk.projectId }))
        .then(() => sayOnCanvas(`Made a copy of ${desk.name}, listed under Projects`), (err: unknown) => setTrouble(`No copy was made: ${err instanceof Error ? err.message : String(err)}`)) } : {}),
      undo: { act: tool("undo"), off: !undo }, redo: { act: tool("redo"), off: !redo }, history: () => showHistory({ session: sessionId, mode: "video" }), out }));
    const ag = autoraGroup({ wrap: run, writes, control: { mine, act: () => void holdSurface(sessionId, "video", !mine) } });
    if (ag) items.push(ag);
    return { icons, items };
  };

  /** Ask Autora, from the menu: a message to this chat about the video (the picked clips are already in its briefing). */
  const ask = useCallback((text: string) => {
    setMenu(null);
    const words = text.trim().slice(0, 4000);
    if (!words) return;
    void sendWords(sessionId, `[Autora Video${desk.name ? `: ${desk.name.slice(0, 80)}` : ""}] ${words}`, { words, fromDoc: true })
      .then((ok) => { if (!ok) setTrouble(UNSENT); });
  }, [desk.name, sessionId]);

  return (
    <div ref={root} className={`pdf-window${phone ? " is-phone" : ""}${phone && full ? " is-full" : ""}${windowless ? " is-windowless" : ""}`}>
      {windowless && <LoadButton app="video" session={sessionId} buttonHidden openNonce={loadNonce} />}
      {trouble && <div className="pdf-problem" role="status">{trouble}</div>}
      <div className="office-stage">
        <iframe
          ref={frame}
          key={generation}
          className="pdf-frame"
          src={`/opencut-editor/index.html?session=${encodeURIComponent(sessionId)}${opening ? `&project=${encodeURIComponent(opening)}` : ""}${phone ? "&phone=1" : ""}${windowless ? "&piece=1" : ""}`}
          title={`${desk.name ?? "Video"}, in Panacea · Video`}
          sandbox="allow-scripts allow-downloads allow-modals allow-popups"
          allow="autoplay; fullscreen"
        />
      </div>
      {menu && (() => {
        const { icons, items } = buildMenu(menu);
        const host = root.current?.closest<HTMLElement>(".pa-board") ?? root.current;
        const m = <BoardMenu x={menu.x} y={menu.y} at={menu.at} label={desk.name || "Video"} icons={icons} items={items} pins="video"
          onClose={() => { setMenu(null); frame.current?.focus(); }} ask={ask} />;
        return host && host !== root.current ? createPortal(m, host) : m;
      })()}
    </div>
  );
}
