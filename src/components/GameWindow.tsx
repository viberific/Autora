import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { keptAs } from "./SaveButton";
import { LoadButton } from "./LoadButton";
import { useWindowFull } from "../lib/fullscreen";
import { gameStateNow, onGamePlay, onGameState, useGameState } from "../lib/gamedesk";
import { onPieceAction, pieceAction, pieceStatusOf, setPieceStatus } from "../lib/pieceBus";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import {
  IconArrowLeft, IconCode, IconCopy, IconCube, IconDownload, IconEdit, IconEye, IconFolder, IconImage, IconLink, IconList,
  IconMaximize, IconMinimize, IconPlay, IconPlus, IconRepeat, IconRotateCcw, IconRotateCw, IconSave, IconSearch, IconSlides,
  IconSliders, IconStop, IconTable, IconTrash, IconX, IconZap,
} from "./Icons";
import { shortcut } from "../lib/panacea/keys";

/** What the editor says its entries should say now (gdevelop-editor/overlay/.../Autora/rail.js, `stateOf`). */
type GameRailState = {
  /** Which editor shows: the scene, its rules, or something else. */
  on: "scene" | "events" | "other";
  scene: string | null;
  scenes: string[];
  playing: boolean;
  mode: "2d" | "3d";
  grid: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** The name of the object picked, if one is. */
  picked: string | null;
  /** How many things on the scene are selected. */
  instances: number;
  panels: { objects: boolean; properties: boolean; layers: boolean; instances: boolean; groups: boolean };
  projectManager: boolean;
};

/** Where a chat's game piece keeps the name the person gave it on its handle, when they gave it one. */
const nameKey = (session: string) => `autora-game-name:${session}`;

/** The colours Autora sends the editor: the custom properties its own pages are drawn from (the editor's theme maps them). */
const THEME_TOKENS = ["--bg", "--s1", "--s2", "--s4", "--text", "--text-2", "--text-3", "--accent", "--accent-light"];

function themeNow(): string {
  const style = getComputedStyle(document.documentElement);
  const out: Record<string, string> = {};
  for (const token of THEME_TOKENS) {
    const value = style.getPropertyValue(token).trim();
    if (value) out[token] = value;
  }
  return JSON.stringify(out);
}

/**
 * Autora Games: the game, as a piece of work (docs/PANACEA-SPEC.md).
 *
 * The editor (gdevelop-editor/, GDevelop's, built into /gdevelop-editor/) is a page of this origin in a frame, so the person
 * has all of it: scenes, objects, behaviors, events, the preview. The game is not in the frame's hands: it lives on the
 * server (server/gamedesk.ts), where the agent's game_* tools work on it too. The editor saves what the person does there
 * by itself, a moment after they do it. This component is the rest of the wire, and a small one:
 *
 *   - the agent changes the game (the server says so) -> the editor is told to take the new version;
 *   - the editor says the game is open -> its menu has the game's tools (until then they wait: the engine is a few megabytes);
 *   - Autora's theme changes -> the editor starts again with the new colours (its own pending changes are saved first).
 *
 * It is a piece with no title bar and no tool bar (S-W1), on a phone too: the game floats on the board, its name is on the
 * handle, and every tool is in its menu, the shared one (BoardMenu), opened by a right-click on the scene or the menu key inside
 * the frame (rail.js), or a right-click on the handle outside it. The entries are what the editor says now (`rail`): what has
 * nothing to act on is left out (S-M6), so Abilities is there once an object is picked and Delete once one is placed.
 *
 * The frame's address is fixed for as long as the piece is up: changing it reloads the editor.
 */
export function GameWindow({ sessionId, phone }: { sessionId: string; phone: boolean }) {
  const game = useGameState();
  const frame = useRef<HTMLIFrameElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  /** The newest revision that was already told to the editor, or made in it. */
  const known = useRef(-1);
  const [up, setUp] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  /** What the editor says its entries should say now; null until it has said. */
  const [rail, setRail] = useState<GameRailState | null>(null);
  const [full, setFull] = useWindowFull();
  const [menu, setMenu] = useState<{ x: number; y: number; at: { x: number; y: number } } | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);
  const [keeping, setKeeping] = useState(false);
  const [name, setName] = useState(() => { try { return localStorage.getItem(nameKey(sessionId)) ?? ""; } catch { return ""; } });
  /* The colours the frame was opened with: its address, which must not change while it is up. */
  const [src] = useState(() => `/gdevelop-editor/index.html?autora=${encodeURIComponent(sessionId)}&theme=${encodeURIComponent(themeNow())}${phone ? "&phone=1" : ""}`);
  const lastTheme = useRef(themeNow());
  /** Where the menu is drawn: on the board, over the pieces; on a phone over the page, since the chat's sheet lies over the
      board there and would cover it. */
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  const menuHost = useCallback((): HTMLElement | null => (phoneRef.current ? document.body : root.current?.closest<HTMLElement>(".pa-board") ?? root.current), []);

  const post = useCallback((msg: Record<string, unknown>) => {
    frame.current?.contentWindow?.postMessage(msg, window.location.origin);
  }, []);

  /** Open the menu at a point of the page (client pixels), drawn where its host is. */
  const openAt = useCallback((cx: number, cy: number) => {
    const host = menuHost();
    if (!host) return;
    const hr = host === document.body ? { left: 0, top: 0 } : host.getBoundingClientRect();
    const hk = host === root.current && host.offsetWidth ? host.getBoundingClientRect().width / host.offsetWidth : 1;
    const x = (cx - hr.left) / hk, y = (cy - hr.top) / hk;
    if (Number.isFinite(x) && Number.isFinite(y)) setMenu({ x, y, at: { x, y } });
  }, [menuHost]);

  // What the editor says.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.origin !== window.location.origin) return;
      const msg = e.data as { autoraGame?: boolean; ready?: boolean; problem?: string; saved?: boolean; rail?: GameRailState; playing?: boolean; menu?: { x?: unknown; y?: unknown } } | null;
      if (!msg || typeof msg !== "object" || !msg.autoraGame) return;
      if (msg.rail && typeof msg.rail === "object") {
        setRail(msg.rail);
      } else if (typeof msg.playing === "boolean") {
        // A game started or stopped in the window: the menu's Play follows at once, not at the editor's next report.
        setRail((cur) => (cur ? { ...cur, playing: msg.playing as boolean } : cur));
      } else if (msg.menu && typeof msg.menu === "object") {
        // A right-click on the scene (frame pixels): the menu there, on the board.
        const f = frame.current;
        const fr = f.getBoundingClientRect(), k = f.offsetWidth ? fr.width / f.offsetWidth : 1;
        openAt(fr.left + Number(msg.menu.x) * k, fr.top + Number(msg.menu.y) * k);
      } else if (msg.saved) {
        savedNow.current?.();
      } else if (msg.ready) {
        ready.current = true;
        known.current = Math.max(known.current, gameStateNow().rev ?? 0);
        setUp(true);
        setTrouble(null);
      } else if (typeof msg.problem === "string") {
        setTrouble(`Your last change was not saved: ${msg.problem}`);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [openAt]);

  // What the agent did: the server says the game moved on, and who moved it. The editor's own saves are not echoed back.
  useEffect(
    () =>
      onGameState(() => {
        const now = gameStateNow();
        if (!now.open || now.rev === undefined || !ready.current) return;
        if (now.by === "agent" && now.rev > known.current) {
          known.current = now.rev;
          post({ autoraGameCmd: "reload" });
        } else {
          known.current = Math.max(known.current, now.rev);
        }
      }),
    [post],
  );

  // Autora's theme, followed as it is changed in Settings: the editor starts again with it.
  useEffect(() => {
    const watch = new MutationObserver(() => {
      const next = themeNow();
      if (!ready.current || next === lastTheme.current) return;
      lastTheme.current = next;
      post({ autoraGameCmd: "theme", query: `autora=${encodeURIComponent(sessionId)}&theme=${encodeURIComponent(next)}${phone ? "&phone=1" : ""}` });
    });
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-font", "style"] });
    return () => watch.disconnect();
  }, [post, sessionId, phone]);

  /** Save: the editor saves what it has (it would a moment later anyway), then the game is kept in Artifacts. */
  const savedNow = useRef<(() => void) | null>(null);
  const keep = useCallback(async () => {
    await new Promise<void>((resolve) => {
      const t = setTimeout(done, 2500);
      function done() { clearTimeout(t); savedNow.current = null; resolve(); }
      savedNow.current = done;
      post({ autoraGameCmd: "save" });
    });
    return keptAs(await fetch(`/api/game/${encodeURIComponent(sessionId)}/keep`, { method: "POST" }));
  }, [post, sessionId]);
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const saveNow = useCallback(() => {
    setKeeping(true);
    void keepRef.current().then(
      () => setTrouble(null),
      (err: unknown) => setTrouble(`Not kept in Artifacts: ${err instanceof Error ? err.message : String(err)}`),
    ).finally(() => setKeeping(false));
  }, []);

  /* The agent asked for the game to be played (game_play): Play is pressed as the person would, so the game starts in the window
     where they can watch it, and the editor makes the preview the agent plays. A window whose editor is still starting does it as
     soon as the editor says it is up. */
  const playAsked = useRef(false);
  useEffect(() => {
    const unsubscribe = onGamePlay(() => {
      if (ready.current) post({ autoraGameCmd: "run", id: "restart" });
      else playAsked.current = true;
    });
    return unsubscribe;
  }, [post]);
  useEffect(() => {
    if (up && playAsked.current) {
      playAsked.current = false;
      post({ autoraGameCmd: "run", id: "restart" });
    }
  }, [up, post]);

  /** An entry of the menu, picked: the editor runs it. */
  const run = useCallback((id: string) => post({ autoraGameCmd: "run", id }), [post]);
  const closeMenu = useCallback(() => {
    setMenu(null);
    frame.current?.focus();
  }, []);
  /** Something the menu cannot do, asked of the agent in this chat. */
  const ask = useCallback((text: string) => {
    closeMenu();
    const words = text.trim().slice(0, 4000);
    if (!words) return;
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `[Autora Games${name ? `: ${name.slice(0, 80)}` : ""}] ${words}`, fromDoc: true }),
    }).then((r) => { if (!r.ok) setTrouble("That did not reach Autora. Try again."); }).catch(() => setTrouble("That did not reach Autora. Try again."));
  }, [closeMenu, name, sessionId]);

  const shown = name || game.name || "Your game";
  useEffect(() => { setPieceStatus("game", { saving: keeping, name: shown, working: up ? undefined : "Starting the engine" }); }, [keeping, shown, up]);

  // The board's handle asks for what is this piece's own; the board does Maximise, Close and Rename's field.
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => onPieceAction("game", (action, arg) => {
    switch (action) {
      case "menu": {
        const r = root.current?.getBoundingClientRect();
        if (r) openAt(r.left + Math.min(48, r.width / 3), r.top + Math.min(48, r.height / 3));
        return true;
      }
      case "save": saveNow(); return true;
      case "load": setLoadNonce((n) => n + 1); return true;
      case "rename-to":
        if (typeof arg === "string" && arg.trim()) {
          const next = arg.trim().slice(0, 80);
          setName(next);
          try { localStorage.setItem(nameKey(sessionId), next); } catch { /* private browsing: the name lasts this visit */ }
        }
        return true;
      default: return false;
    }
  }), [openAt, saveNow, sessionId]);

  /** The menu, built from what the editor says now (S-M6: what does not apply is left out). */
  const buildMenu = (r: GameRailState | null): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const go = (id: string) => () => runRef.current(id);
    const icons: BoardMenuIcon[] = [];
    const items: BoardMenuItem[] = [];
    if (r) {
      const scene = r.on === "scene";
      const show = (on: boolean, what: string) => `${on ? "Hide" : "Show"} ${what}`;
      // The row along the top: Play first, then what the moment needs (S-M2), Save and Undo last (S-W3).
      icons.push({ label: r.playing ? "Stop" : "Play", icon: r.playing ? <IconStop size={16} /> : <IconPlay size={16} />, on: r.playing, act: go("play"), why: "Always here" });
      if (r.playing) icons.push({ label: "Restart", icon: <IconRepeat size={16} />, act: go("restart"), why: "While it plays" });
      icons.push({ label: "Add object", icon: <IconPlus size={16} />, act: go("addObject"), why: "To build" });
      if (r.picked) icons.push({ label: "Abilities", icon: <IconZap size={16} />, act: go("abilities"), why: `For ${r.picked}` });
      else icons.push({ label: "Objects", icon: <IconCube size={16} />, on: r.panels.objects, act: go("objects"), why: "To build" });
      if (r.instances > 0) icons.push({ label: "Delete", icon: <IconTrash size={16} />, act: go("delete"), why: "Something is picked" });
      icons.push({ label: "Save", icon: <IconSave size={16} />, act: saveNow, why: "Always here" });
      if (!scene || r.canUndo) icons.push({ label: "Undo", icon: <IconRotateCcw size={16} />, act: go("undo"), why: "To take back" });

      items.push({ label: "Build", icon: <IconCube size={15} />, items: [
        { label: "Add object", act: go("addObject") },
        { label: show(r.panels.objects, "objects"), icon: <IconCube size={15} />, act: go("objects") },
        { label: show(r.panels.properties, "properties"), icon: <IconSliders size={15} />, act: go("properties") },
        { label: show(r.panels.layers, "layers"), icon: <IconList size={15} />, act: go("layers") },
        { label: show(r.panels.instances, "what is on the scene"), icon: <IconTable size={15} />, act: go("instances") },
        { label: show(r.panels.groups, "object groups"), icon: <IconCopy size={15} />, act: go("groups") },
        ...(r.instances > 0 ? [{ label: "Delete", icon: <IconTrash size={15} />, act: go("delete"), keys: "Delete" }] : []),
      ] });
      items.push({ label: "Make it do things", icon: <IconZap size={15} />, items: [
        ...(r.picked ? [{ label: `Abilities of ${r.picked.slice(0, 40)}`, act: go("abilities") }] : []),
        { label: r.on === "events" ? "Back to the scene" : "Rules", icon: <IconCode size={15} />, act: go("rules") },
      ] });
      items.push({ label: "Scenes", icon: <IconSlides size={15} />, items: [
        ...r.scenes.slice(0, 30).map((s) => ({ label: s === r.scene ? `${s} (open)` : s, heading: "Go to", act: go(`scene:${s}`) })),
        { label: "New scene", icon: <IconPlus size={15} />, heading: "This game", act: go("newScene") },
        { label: "Scene settings", heading: "This scene", act: go("sceneSettings") },
        { label: "Scene variables", heading: "This scene", act: go("sceneVariables") },
      ] });
      items.push({ label: "View", icon: <IconEye size={15} />, items: [
        { label: r.mode === "3d" ? "See it in 2D" : "See it in 3D", act: go("mode") },
        { label: r.grid ? "Hide the grid" : "Show the grid", act: go("grid") },
        { label: "Zoom in", icon: <IconSearch size={15} />, act: go("zoomIn") },
        { label: "Zoom out", act: go("zoomOut") },
        { label: "Fit everything in view", act: go("fit") },
      ] });
      items.push({ label: "Game", icon: <IconImage size={15} />, items: [
        { label: "Pictures & sounds", icon: <IconImage size={15} />, act: go("pictures") },
        { label: r.projectManager ? "Close game settings" : "Game settings", icon: <IconSliders size={15} />, act: go("project") },
      ] });
    }
    const maxed = pieceStatusOf("game").maxed;
    items.push({ label: "File", icon: <IconFolder size={15} />, items: [
      ...(r ? [{ label: "Save", icon: <IconSave size={15} />, act: saveNow, keys: shortcut("save") }] : []),
      ...(r && (r.on !== "scene" || r.canUndo) ? [{ label: "Undo", icon: <IconRotateCcw size={15} />, act: go("undo"), keys: shortcut("undo") }] : []),
      ...(r && (r.on !== "scene" || r.canRedo) ? [{ label: "Redo", icon: <IconRotateCw size={15} />, act: go("redo"), keys: shortcut("redo") }] : []),
      { label: "Rename", icon: <IconEdit size={15} />, act: () => pieceAction("game", "rename"), keys: "F2" },
      ...(pieceStatusOf("game").links ? [{ label: "Link to…", icon: <IconLink size={15} />, act: () => pieceAction("game", "linkto") }] : []),
      { label: "Open a file…", icon: <IconFolder size={15} />, act: () => setLoadNonce((n) => n + 1) },
      ...(r ? [{ label: "Export web game", icon: <IconDownload size={15} />, act: go("export") }] : []),
      { label: maxed || (phone && full) ? "Restore" : phone ? "Full screen" : "Maximise", icon: maxed || (phone && full) ? <IconMinimize size={15} /> : <IconMaximize size={15} />,
        act: () => { if (!pieceAction("game", "max")) setFull(!full); } },
      { label: "Close", icon: <IconX size={15} />, act: () => pieceAction("game", "close") },
    ] });
    // BoardMenu closes itself before an entry runs: put the keys back in the editor too.
    const told = (it: BoardMenuItem): BoardMenuItem => ("items" in it ? { ...it, items: it.items.map((e) => ({ ...e, act: () => { closeMenu(); e.act(); } })) } : "act" in it ? { ...it, act: () => { closeMenu(); it.act(); } } : it);
    return { icons: icons.map((i) => ({ ...i, act: () => { closeMenu(); i.act(); } })).slice(0, 6), items: items.map(told) };
  };

  return (
    <div ref={root} className={`pdf-window game-window is-windowless ${phone ? "is-phone" : "is-desk"}${phone && full ? " is-full" : ""}`}>
      <LoadButton app="game" session={sessionId} buttonHidden openNonce={loadNonce} />
      {trouble && <div className="pdf-problem" role="status">{trouble}</div>}
      <div className="game-stage">
      <iframe
        ref={frame}
        className="pdf-frame"
        src={src}
        title={`${shown}, in Panacea · Games${up ? "" : " (starting the engine)"}`}
        /* No sandbox attribute: this is Autora's own build of GDevelop's editor, served from this origin under its own policy
           (server/gamedesk.ts serveGame: scripts from itself only, connections to this origin only, framed by this app only),
           and a sandbox that keeps the origin is no sandbox. It needs its origin for its engine's storage and for saving the
           game through Autora's routes. A game the person is making does not run here: previews are served apart (see previews). */
        allow="fullscreen; autoplay; gamepad"
      />
      {up && rail && rail.on !== "scene" && (
        <button type="button" className="gm-back" onClick={() => { run("back"); frame.current?.focus(); }}>
          <IconArrowLeft size={13} /> Back to the scene
        </button>
      )}
      </div>
      {menu && (() => {
        const { icons, items } = buildMenu(up ? rail : null);
        const host = menuHost();
        const m = <BoardMenu x={menu.x} y={menu.y} at={menu.at} label={rail?.picked ? `${shown}: ${rail.picked}` : shown} icons={icons} items={items} pins="game"
          onClose={closeMenu} ask={ask} />;
        return host && host !== root.current ? createPortal(m, host) : m;
      })()}
    </div>
  );
}
