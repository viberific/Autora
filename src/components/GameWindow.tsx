import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { keptAs } from "./SaveButton";
import { LoadButton } from "./LoadButton";
import { useWindowFull } from "../lib/fullscreen";
import { beforeLeaving } from "../lib/leaving";
import { madeElsewhere, pageId } from "../lib/page";
import { AWAY } from "../lib/away";
import { gameStateNow, onGamePlay, onGameState, useGameState } from "../lib/gamedesk";
import { onPieceAction, pieceAction, pieceStatusOf, setPieceStatus } from "../lib/pieceBus";
import { usePieceName } from "../lib/pieceName";
import { autoraGroup, fileGroup, lastIcons } from "./panacea/pieceMenu";
import { useWrites } from "../lib/useWrites";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import { UNSENT, sendWords } from "../lib/sendWords";
import { IconArrowLeft, IconCode, IconCube, IconDownload, IconEye, IconImage, IconList, IconPlay, IconPlus, IconSlides, IconSliders, IconStop, IconTrash, IconZap, IconGrid, IconLayers, IconMaximize, IconReload, IconSearch, IconGear, IconGame, IconWrench } from "./Icons";
import { IconWand } from "./ToolIcons";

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
  /** Something of the editor's own lies over the page: "Back to the scene" waits. */
  covered?: boolean;
};

/** Where a chat's game piece keeps the name the person gave it on its handle, when they gave it one. */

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
  const writes = useWrites(sessionId, "games", menu);
  const [loadNonce, setLoadNonce] = useState(0);
  const [keeping, setKeeping] = useState(false);
  const [name, rename] = usePieceName("game", sessionId, game.name);
  /* The colours the frame was opened with: its address, which must not change while it is up. */
  const [src] = useState(() => `/gdevelop-editor/index.html?autora=${encodeURIComponent(sessionId)}&page=${pageId}&theme=${encodeURIComponent(themeNow())}${phone ? "&phone=1" : ""}`);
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
      const msg = e.data as { autoraGame?: boolean; ready?: boolean; problem?: string; away?: boolean; kept?: boolean; overtaken?: boolean; saved?: boolean; rail?: GameRailState; playing?: boolean; menu?: { x?: unknown; y?: unknown } } | null;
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
      } else if (msg.kept) {
        setTrouble(null);
      } else if (msg.overtaken) {
        setTrouble("The same thing was changed elsewhere while you were working, so your last change to it was not kept.");
      } else if (typeof msg.away === "boolean") {
        // It keeps sending what was made until Autora can be reached (gdevelop-editor/overlay, AutoraStorageProvider).
        setPieceStatus("game", { unsaved: msg.away });
        setTrouble(msg.away ? AWAY : null);
      } else if (typeof msg.problem === "string") {
        setTrouble(`Your last change was not saved: ${msg.problem}`);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [openAt]);

  // What the agent did, or the person on another page: the server says the game moved on, and who moved it. The editor's own saves are not echoed back.
  useEffect(
    () =>
      onGameState(() => {
        const now = gameStateNow();
        if (!now.open || now.rev === undefined || !ready.current) return;
        if (madeElsewhere(now) && now.rev > known.current) {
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
      post({ autoraGameCmd: "theme", query: `autora=${encodeURIComponent(sessionId)}&page=${pageId}&theme=${encodeURIComponent(next)}${phone ? "&phone=1" : ""}` });
    });
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-font", "style"] });
    return () => watch.disconnect();
  }, [post, sessionId, phone]);

  /** Save: the editor saves what it has (it would a moment later anyway), then the game is kept in Artifacts. */
  const savedNow = useRef<(() => void) | null>(null);
  const written = useCallback(() => new Promise<void>((resolve) => {
    const t = setTimeout(done, 2500);
    function done() { clearTimeout(t); savedNow.current = null; resolve(); }
    savedNow.current = done;
    post({ autoraGameCmd: "save" });
  }), [post]);
  useEffect(() => beforeLeaving(written), [written]);
  const keep = useCallback(async () => {
    await written();
    return keptAs(await fetch(`/api/game/${encodeURIComponent(sessionId)}/keep`, { method: "POST" }));
  }, [written, sessionId]);
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const saveNow = useCallback(() => {
    setKeeping(true);
    // The handle says "Not saved" until a save goes through (S-W5).
    void keepRef.current().then(
      () => { setTrouble(null); setPieceStatus("game", { unsaved: false }); },
      (err: unknown) => { setTrouble(`Not kept in Artifacts: ${err instanceof Error ? err.message : String(err)}`); setPieceStatus("game", { unsaved: true }); },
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
    void sendWords(sessionId, `[Autora Games${name ? `: ${name.slice(0, 80)}` : ""}] ${words}`, { words, fromDoc: true })
      .then((ok) => { if (!ok) setTrouble(UNSENT); });
  }, [closeMenu, name, sessionId]);

  const shown = name || "Your game";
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
      case "rename-to": rename(arg); return true;
      default: return false;
    }
  }), [openAt, saveNow, rename]);

  /** The menu, built from what the editor says now (S-M6: what does not apply is left out). */
  const buildMenu = (r: GameRailState | null): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const go = (id: string) => () => runRef.current(id);
    const icons: BoardMenuIcon[] = [];
    const items: BoardMenuItem[] = [];
    if (r) {
      const scene = r.on === "scene";
      const show = (on: boolean, what: string) => `${on ? "Hide" : "Show"} ${what}`;
      // The row's defaults, always in this order (S-M2a): one that cannot be used now is passed over; Save, Undo and Redo last.
      const why = "A default for games";
      icons.push({ label: r.playing ? "Stop" : "Play", icon: r.playing ? <IconStop size={16} /> : <IconPlay size={16} />, on: r.playing, act: go("play"), why });
      if (r.playing) icons.push({ label: "Restart", icon: <IconReload size={16} />, act: go("restart"), why });
      icons.push({ label: "Add object", icon: <IconPlus size={16} />, act: go("addObject"), why });
      icons.push({ label: "Objects", icon: <IconCube size={16} />, on: r.panels.objects, act: go("objects"), why });
      if (r.picked) icons.push({ label: "Abilities", icon: <IconZap size={16} />, act: go("abilities"), why });
      if (r.picked || r.panels.properties) icons.push({ label: "Properties", icon: <IconSliders size={16} />, on: r.panels.properties, act: go("properties"), why });
      icons.push({ label: "Rules", icon: <IconCode size={16} />, on: r.on === "events", act: go("rules"), why });
      if (r.instances > 0) icons.push({ label: "Delete", icon: <IconTrash size={16} />, act: go("delete"), why });
      // A phone's bar has seven places (S-F2b): with an object picked, what is done to it comes before what adds another.
      if (phone && r.picked) { const own = ["Play", "Stop", "Delete", "Properties", "Abilities"], at = (i: BoardMenuIcon) => (own.indexOf(i.label) + 1 || own.length + 1); icons.sort((a, b) => at(a) - at(b)); }
      icons.push(...lastIcons({ why, save: saveNow, undo: { act: go("undo"), off: scene && !r.canUndo }, redo: { act: go("redo"), off: scene && !r.canRedo } }));

      items.push({ label: "Build", icon: <IconWrench size={15} />, items: [
        { label: "Add object", icon: <IconPlus size={15} />, act: go("addObject") },
        { label: show(r.panels.objects, "objects"), icon: <IconCube size={15} />, act: go("objects") },
        { label: show(r.panels.properties, "properties"), icon: <IconSliders size={15} />, act: go("properties") },
        { label: show(r.panels.layers, "layers"), icon: <IconLayers size={15} />, act: go("layers") },
        { label: show(r.panels.instances, "what is on the scene"), icon: <IconList size={15} />, act: go("instances") },
        { label: show(r.panels.groups, "object groups"), icon: <IconGrid size={15} />, act: go("groups") },
        ...(r.instances > 0 ? [{ label: "Delete", icon: <IconTrash size={15} />, act: go("delete"), keys: "Delete" }] : []),
      ] });
      items.push({ label: "Make it do things", icon: <IconWand size={15} />, items: [
        ...(r.picked ? [{ label: `Abilities of ${r.picked.slice(0, 40)}`, icon: <IconZap size={15} />, act: go("abilities") }] : []),
        { label: r.on === "events" ? "Back to the scene" : "Rules", icon: <IconCode size={15} />, act: go("rules") },
        { label: "Search the rules…", icon: <IconSearch size={15} />, act: go("search") },
      ] });
      items.push({ label: "Scenes", icon: <IconSlides size={15} />, items: [
        ...r.scenes.slice(0, 30).map((s) => ({ label: s, on: s === r.scene, heading: "Go to", act: go(`scene:${s}`) })),
        { label: "New scene", icon: <IconPlus size={15} />, heading: "This game", act: go("newScene") },
        { label: "Scene settings", icon: <IconSliders size={15} />, heading: "This scene", act: go("sceneSettings") },
        { label: "Scene variables", icon: <IconCode size={15} />, heading: "This scene", act: go("sceneVariables") },
      ] });
      items.push({ label: "View", icon: <IconEye size={15} />, items: [
        { label: r.mode === "3d" ? "See it in 2D" : "See it in 3D", icon: <IconCube size={15} />, act: go("mode") },
        { label: "Grid", icon: <IconGrid size={15} />, on: r.grid, act: go("grid") },
        { label: "Fit everything in view", icon: <IconMaximize size={15} />, act: go("fit") },
      ] });
      items.push({ label: "Game", icon: <IconGame size={15} />, items: [
        { label: "Pictures & sounds", icon: <IconImage size={15} />, act: go("pictures") },
        { label: r.projectManager ? "Close game settings" : "Game settings", icon: <IconSliders size={15} />, act: go("project") },
        { label: "Preferences", icon: <IconGear size={15} />, act: go("preferences") },
      ] });
    }
    // The one File group (S-W3), and who makes the game (S-G1) in Autora.
    const maxed = pieceStatusOf("game").maxed;
    items.push(fileGroup({ key: "game",
      save: { act: saveNow, off: !r }, open: () => setLoadNonce((n) => n + 1),
      undo: { act: go("undo"), off: !r || (r.on === "scene" && !r.canUndo) }, redo: { act: go("redo"), off: !r || (r.on === "scene" && !r.canRedo) },
      max: { act: () => { if (!pieceAction("game", "max")) setFull(!full); }, maxed: !!maxed || (phone && full) },
      out: r ? [{ label: "Export web game…", icon: <IconDownload size={15} />, act: go("export") }] : [] }));
    const ag = autoraGroup({ writes });
    if (ag) items.push(ag);
    // BoardMenu closes itself before an entry runs: put the keys back in the editor too.
    const told = (it: BoardMenuItem): BoardMenuItem => ("items" in it ? { ...it, items: it.items.map((e) => ({ ...e, act: () => { closeMenu(); e.act(); } })) } : "act" in it ? { ...it, act: () => { closeMenu(); it.act(); } } : it);
    return { icons: phone ? icons : icons.map((i) => ({ ...i, act: () => { closeMenu(); i.act(); } })), items: items.map(told) };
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
      {up && rail && rail.on !== "scene" && !rail.covered && (
        <button type="button" className="gm-back" onClick={() => { run("back"); frame.current?.focus(); }}>
          <IconArrowLeft size={13} /> Back to the scene
        </button>
      )}
      </div>
      {menu && (() => {
        const { icons, items } = buildMenu(up ? rail : null);
        const host = menuHost();
        const m = <BoardMenu x={menu.x} y={menu.y} at={menu.at} label={rail?.picked ? `${shown}: ${rail.picked}` : shown} icons={icons} items={items} pins="game" live
          onClose={closeMenu} ask={ask} />;
        return host && host !== root.current ? createPortal(m, host) : m;
      })()}
    </div>
  );
}
