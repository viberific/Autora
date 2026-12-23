/**
 * The PDF piece's menu: on a desktop, the PDF's whole interface, as Pages' menu is the document's (office/shim/rail.js,
 * docs/PANACEA-SPEC.md sections 4 and 5). A right-click anywhere on the PDF opens it at the pointer, a long press does on a
 * touch screen, the Menu key or Shift+F10 does from the keys, and a right-click on the piece's handle does from the board.
 *
 * It is Pages' menu in the PDF's terms, with the same parts and the same names (so the board's tests can drive both alike):
 * Ask Autora at the top with the caret in it, then ten quick icons in two rows of five, then All commands, whose groups are
 * the PDF's (piece-menu.ts). Every entry is one of Spectra's own commands, a tool of the bar's run the way the bar ran it, or one
 * of the piece's own actions, which the window does (src/components/SpectraWindow.tsx). Nothing here is a second editor.
 *
 * Mounted by rail.tsx in place of the bar, the grid, the top bar and the left panel when the window opened this frame as a piece
 * (`?piece=1`); the trays stay, since they are how a tool is set. On a phone (`?phone=1`) it is mounted beside the phone's bar,
 * as Pages' is: a press and hold on the page opens it at the finger.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { getCommandContext, invokeCommand, isCommandEnabled } from "../renderer/commands/context";
import { availableMenus, type MenuNode } from "../renderer/commands/menus";
import { COMMANDS, type CommandId } from "../renderer/commands/registry";
import { tCommandTitle } from "../renderer/i18n";
import { ICONS, TOOLS, type Tile } from "./rail-tools";
import { isOn, type Open } from "./rail-need";
import { choosePages, onPagesChange, pagesDark } from "./paper";
import { letGo } from "./fingers";
import { SHAPES, SHAPE_ICONS, SHAPE_NAMES, TRAYS, detectNow, onToolValues, remembered, setDetect, setShapeTo, setToolColor, setToolWidth, shapeNow, toolMode, widths } from "./tool-values";
import { COMMAND_ENTRIES, KEPT_GREYED, PDF_AUTORA, PDF_GROUPS, PIN_SLOTS, describe, matchIds, pieceAsks, quickRow, togglePin } from "./piece-menu";

/** Every command the menu names must be one of Spectra's: said once, at start, so a typo is a console error and not a dead entry. */
for (const c of Object.values(COMMAND_ENTRIES)) {
  if (!(c.command in COMMANDS)) console.error(`[autora piece] the menu names ${c.command}, which Spectra does not have`);
}

interface Entry {
  id: string;
  label: string;
  icon: string;
  color?: string;
  key?: string;
  off: boolean;
  on?: boolean;
  /** Whether it can take one of the ten slots: every entry can, the editor's own menus' too (S-M5, PD-5); Ask Autora cannot. */
  pinnable: boolean;
  run: () => void;
  /** It works inside the menu (Ask Autora puts the caret in the menu's own field), so the menu stays open. */
  keep?: boolean;
}

interface Group { name: string; icon: string; items: Entry[]; groups?: Group[] }

const PINS_KEY = "autora-piece-pdf-pins";
function loadPins(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(PINS_KEY) ?? "[]") as unknown;
    return Array.isArray(saved) ? saved.filter((x): x is string => typeof x === "string").slice(0, PIN_SLOTS) : [];
  } catch { return []; }
}
function savePins(pins: string[]): void {
  try { localStorage.setItem(PINS_KEY, JSON.stringify(pins)); } catch { /* not kept */ }
}


const WHY: Record<string, string> = { pinned: "Pinned by you", default: "A default for PDFs" };

/* The words the menu is about stay picked to the eye while it is open (the person, 2026-12-12: on a phone the text "doesn't
   stay highlighted purple, so can't see what text is highlighted"). The launcher takes the caret (S-M9) and a page has one
   selection, so the browser stops drawing the words' own: they are painted instead (`::highlight(autora-pick)`, autora.css),
   and picked again when the menu goes, as Pages' are (office/shim/rail.js, paintPick). */
const PICK_PAINT = "autora-pick";
type Paints = { set(name: string, paint: unknown): void; delete(name: string): void };
function paints(): { reg: Paints; Paint: new (...ranges: Range[]) => unknown } | null {
  const reg = (CSS as unknown as { highlights?: Paints }).highlights;
  const Paint = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  return reg && typeof Paint === "function" ? { reg, Paint } : null;
}
/** Paints `range` purple, or takes the paint off (null). */
function paintPick(range: Range | null): void {
  const p = paints();
  if (!p) return;
  if (range && !range.collapsed) p.reg.set(PICK_PAINT, new p.Paint(range));
  else p.reg.delete(PICK_PAINT);
}
/** The words picked in a page's text layer, as a range of their own; null when nothing is, or the selection is anywhere else. */
function pickedRange(): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount || !sel.anchorNode) return null;
  const at = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode.parentElement;
  return at?.closest(".textLayer") ? sel.getRangeAt(0).cloneRange() : null;
}

/** The piece's own actions go to the window, which does them or hands them to the board (src/lib/pieceBus.ts). */
const tell = (action: string): void => { if (window.parent !== window) window.parent.postMessage({ type: "autora:spectra:piece", action }, location.origin); };

function Icon({ name }: { name: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] ?? ICONS.grid }} />;
}

/** Where a press may not open the menu: our own parts, and the editor's fields and sheets, which keep the browser's own menu. */
const NOT_HERE = "#autora-pmenu, input, textarea, select, [contenteditable='true'], [role=dialog], .nav-pane, .tool-dock, .secondary-toolbar, .autora-tray";
const onWork = (target: EventTarget | null): target is Element => target instanceof Element && !!target.closest(".app-shell") && !target.closest(NOT_HERE);

/** The visible area: a phone keyboard or a pinch shrinks it, and the menu must stay inside it. */
function view(): { left: number; top: number; width: number; height: number } {
  const v = window.visualViewport;
  return v ? { left: v.offsetLeft, top: v.offsetTop, width: v.width, height: v.height } : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

/** The editor's own menus, as one sub-menu each: what the menu bar held, so nothing the editor could do is out of reach (S-P7). */
function menuBar(): Group {
  const ctx = getCommandContext();
  const flat = (nodes: MenuNode[]): Entry[] => nodes.flatMap((n): Entry[] => {
    if (n.kind === "separator") return [];
    if (n.kind === "submenu") return flat(n.items);
    if (n.kind === "command") {
      const c = COMMANDS[n.command];
      return [{ id: `menu:${n.command}`, label: tCommandTitle(n.command, c.title), icon: "lines", off: !isCommandEnabled(n.command), pinnable: true, run: () => { invokeCommand(n.command); } }];
    }
    return ctx ? n.build(ctx).map((leaf, j) => ({ id: `menu:${n.id}:${j}`, label: leaf.label, icon: "lines", off: !!leaf.disabled, pinnable: true, run: () => leaf.run(ctx) })) : [];
  });
  return { name: "Menu bar", icon: "menu", items: [], groups: availableMenus().map((m) => ({ name: `${m.label} menu`, icon: "menu", items: flat(m.items) })).filter((g) => g.items.length) };
}

interface Props {
  open: Open;
  /** Runs a tool of the bar's as the bar did (rail.tsx `pick`: Sign's own arming, the dock put away...). */
  onPick: (t: Tile) => void;
  /** Whether a tool of the bar's can be used now. */
  enabled: (t: Tile) => boolean;
  /** The words picked on a page, with their page (rail.tsx `readPick`). */
  readPick: () => string;
}

export function PieceMenu({ open, onPick, enabled, readPick }: Props) {
  const [at, setAt] = useState<{ x: number; y: number; picked: string } | null>(null);
  const [path, setPath] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [pins, setPinsState] = useState(loadPins);
  const [held, setHeld] = useState(false);
  const dark = useSyncExternalStore(onPagesChange, pagesDark);
  const setPins = useCallback((p: string[]) => { setPinsState(p); savePins(p); }, []);
  const atRef = useRef(at);
  atRef.current = at;
  // The caret goes in Ask Autora as the menu opens, so a person can type at once (S-M9).
  const launcher = useRef<HTMLInputElement | null>(null);

  /** The words the menu was opened on: painted while it is open, and picked again when it goes (so an entry finds them). */
  const saved = useRef<Range | null>(null);
  const close = useCallback(() => {
    const range = saved.current;
    saved.current = null;
    paintPick(null);
    if (range && atRef.current) {
      try { const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(range); } catch { /* the page changed under it */ }
    }
    setAt(null); setPath([]); setQ("");
  }, []);
  const show = useCallback((x: number, y: number) => { saved.current = pickedRange(); setPath([]); setQ(""); setAt({ x, y, picked: readPick() }); }, [readPick]);

  /* ------------------------------------------------------------- opening and putting away */
  const heldAt = useRef(0);
  useEffect(() => {
    const ctxMenu = (e: MouseEvent) => {
      if (!onWork(e.target)) return;
      e.preventDefault(); e.stopPropagation();
      if (Date.now() - heldAt.current < 900) return;
      show(e.clientX, e.clientY);
    };
    let hold = 0;
    const down = (e: PointerEvent) => {
      // A press anywhere off the menu puts it away, and does nothing else: it must not also drop a note on the page.
      if (atRef.current && e.isTrusted && !(e.target instanceof Element && e.target.closest("#autora-pmenu .pm-panel"))) {
        e.preventDefault(); e.stopPropagation(); close(); return;
      }
      if (e.pointerType !== "touch" || !onWork(e.target)) return;
      window.clearTimeout(hold);
      const sx = e.clientX, sy = e.clientY;
      let fired = false;
      const move = (m: PointerEvent) => { if (hold && Math.hypot(m.clientX - sx, m.clientY - sy) > 10) { window.clearTimeout(hold); hold = 0; } };
      const lift = () => { if (fired) heldAt.current = Date.now(); window.clearTimeout(hold); hold = 0; document.removeEventListener("pointermove", move, true); document.removeEventListener("pointerup", lift, true); document.removeEventListener("pointercancel", lift, true); };
      const hear = () => { document.addEventListener("pointermove", move, true); document.addEventListener("pointerup", lift, true); document.addEventListener("pointercancel", lift, true); };
      // What the tool in hand began under the finger is let go (this hears it too), and the finger's own lift is waited for again.
      hold = window.setTimeout(() => { hold = 0; letGo(); fired = true; heldAt.current = Date.now(); hear(); navigator.vibrate?.(8); show(sx, sy); }, 480);
      hear();
    };
    // The finger's lift after a long press is not a tap on the menu that opened under it.
    const swallow = (e: Event) => { if (Date.now() - heldAt.current < 400 && e.target instanceof Element && e.target.closest("#autora-pmenu")) { e.preventDefault(); e.stopPropagation(); } };
    const keys = (e: KeyboardEvent) => {
      if (atRef.current) {
        if (e.key === "Escape" && !(e.target instanceof Element && e.target.closest("#autora-pmenu"))) { e.preventDefault(); e.stopPropagation(); close(); }
        return;
      }
      const field = e.target instanceof Element && !!e.target.closest("input, textarea, select, [contenteditable='true'], [role=dialog]");
      const menuKey = e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");
      // `#` asks Autora, as it does in a document: here there is no text to type it into, so it opens the menu's own field.
      const hash = e.key === "#" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing;
      if (field || !(menuKey || hash)) return;
      e.preventDefault(); e.stopPropagation();
      const shell = document.querySelector(".app-shell")?.getBoundingClientRect();
      show((shell?.left ?? 0) + 40, (shell?.top ?? 0) + 40);
    };
    const wheel = (e: WheelEvent) => { if (atRef.current && !(e.target instanceof Element && e.target.closest("#autora-pmenu .pm-panel"))) close(); };
    const resize = (e: Event) => { if (e.isTrusted) close(); };
    const blur = () => { if (!window.matchMedia("(pointer: coarse)").matches) close(); };
    // From the window: a right-click on the piece's handle (`x`, `y` in this frame's pixels), and whether the person holds the PDF.
    const fromHost = (e: Event) => { const d = (e as CustomEvent<{ x?: number; y?: number }>).detail; delete pieceAsks().menu; show(Number(d?.x) || 24, Number(d?.y) || 24); };
    const holding = (e: Event) => setHeld(!!(e as CustomEvent<{ held?: boolean }>).detail?.held);
    window.addEventListener("contextmenu", ctxMenu, true);
    document.addEventListener("pointerdown", down, true);
    for (const type of ["pointerup", "mousedown", "mouseup", "click"]) document.addEventListener(type, swallow, true);
    document.addEventListener("keydown", keys, true);
    document.addEventListener("wheel", wheel, { capture: true, passive: true });
    window.addEventListener("resize", resize);
    window.addEventListener("blur", blur);
    window.addEventListener("autora-piece-menu", fromHost);
    window.addEventListener("autora-piece-held", holding);
    // What the window asked before this menu was listening (host.ts pieceAsks): the person's hold, and a right-click on the handle.
    const asked = pieceAsks();
    if (asked.held !== undefined) setHeld(asked.held);
    if (asked.menu) { const at = asked.menu; delete asked.menu; show(at.x, at.y); }
    return () => {
      window.removeEventListener("contextmenu", ctxMenu, true);
      document.removeEventListener("pointerdown", down, true);
      for (const type of ["pointerup", "mousedown", "mouseup", "click"]) document.removeEventListener(type, swallow, true);
      document.removeEventListener("keydown", keys, true);
      document.removeEventListener("wheel", wheel, { capture: true });
      window.removeEventListener("resize", resize);
      window.removeEventListener("blur", blur);
      window.removeEventListener("autora-piece-menu", fromHost);
      window.removeEventListener("autora-piece-held", holding);
    };
  }, [close, show]);

  /* ------------------------------------------------------------- what it holds */
  const entryOf = useCallback((id: string): Entry | null => {
    // A pinned group opens the menu at that group; a pinned entry of the editor's own menus is that entry (S-M5, PD-5).
    if (id.startsWith("group:")) {
      const g = PDF_GROUPS.find((x) => `group:${x.name}` === id);
      return g ? { id, label: g.name, icon: g.icon, off: false, pinnable: true, keep: true, run: () => setPath(["All commands", g.name]) } : null;
    }
    if (id.startsWith("menu:")) {
      const find = (g: Group): Entry | undefined => g.items.find((e) => e.id === id) ?? g.groups?.map(find).find(Boolean);
      return find(menuBar()) ?? null;
    }
    const d = describe(id);
    if (!d) return null;
    if (id.startsWith("@")) {
      const action = id.slice(1);
      if (action === "darkpages") return { id, ...d, off: false, on: dark, pinnable: true, keep: true, run: () => choosePages(!dark) };
      const label = action === "control" && held ? "Hand back" : d.label;
      return { id, ...d, label, off: false, pinnable: true, run: () => tell(action) };
    }
    if (id.startsWith("cmd:")) {
      const c = COMMAND_ENTRIES[id.slice(4)];
      const command = c.command as CommandId;
      return { id, ...d, off: !isCommandEnabled(command), pinnable: true, run: () => { invokeCommand(command); } };
    }
    if (id.startsWith("panel:")) {
      const panel = id.slice(6);
      const showing = !!open.pane?.open && open.pane.panel === panel;
      return {
        id, ...d, off: !open.work.doc, on: showing, pinnable: true,
        // The panel showing is put away (the pane is a toggle); any other is opened in its place.
        run: () => { if (showing) invokeCommand("view.navPane"); else getCommandContext()?.dispatch({ type: "UI_OPEN_NAV_PANEL", panel } as never); },
      };
    }
    const t = TOOLS[id];
    return { id, ...d, off: id !== "select" && !enabled(t), on: isOn(t, open), pinnable: true, run: () => onPick(t) };
  }, [open, held, dark, enabled, onPick]);

  const groups = useMemo<Group[]>(() => {
    if (!at) return [];
    // What does not apply to the PDF as it is now is left out, and a group left with nothing is left out too (S-M6).
    const mine: Group[] = PDF_GROUPS.map((g) => ({ name: g.name, icon: g.icon, items: g.ids.map(entryOf).filter((e): e is Entry => !!e && (!e.off || KEPT_GREYED.has(e.id))) }))
      .filter((g) => g.items.length > 0);
    // Autora's own group, as a document's has (S-K4, PD-1): Ask Autora about the PDF or the words picked, in the menu's own field.
    const askEntry: Entry = { id: "ask", label: at.picked ? "Ask Autora about this" : "Ask Autora", icon: "spark", off: false, pinnable: false, keep: true,
      run: () => { setPath([]); launcher.current?.focus({ preventScroll: true }); } };
    return [{ name: "All commands", icon: "grid", items: [], groups: [...mine, menuBar()] }, { name: "Autora", icon: "spark", items: [askEntry, ...PDF_AUTORA.map(entryOf).filter((e): e is Entry => !!e && !e.off)] }];
  }, [at, entryOf]);
  const row = useMemo(() => (at ? quickRow(pins, (id) => !!entryOf(id)).map(({ id, why }) => ({ e: entryOf(id), why })).filter((x): x is { e: Entry; why: "pinned" | "default" } => !!x.e) : []), [at, pins, entryOf]);
  const pool = useMemo(() => {
    const all: Entry[] = row.map((x) => x.e);
    // Ask Autora is the field itself, so typed words never land on it as a command.
    const walk = (g: Group) => { all.push(...g.items.filter((e) => !e.off && e.id !== "ask")); g.groups?.forEach(walk); };
    groups.forEach(walk);
    return all;
  }, [row, groups]);
  const hits = useMemo(() => matchIds(q, pool).map((id) => pool.find((e) => e.id === id)).filter((e): e is Entry => !!e), [q, pool]);

  const fire = useCallback((e: Entry) => { if (e.off) return; if (!e.keep) close(); e.run(); }, [close]);
  const ask = useCallback(() => {
    const instruction = q.trim();
    if (!instruction || !atRef.current) return;
    if (window.parent !== window) window.parent.postMessage({ type: "autora:spectra:ask", instruction, picked: atRef.current.picked }, location.origin);
    close();
  }, [q, close]);

  /* ------------------------------------------------------------- where it sits */
  const host = useRef<HTMLDivElement | null>(null);
  const place = useCallback(() => {
    const now = atRef.current;
    const menu = host.current;
    if (!now || !menu) return;
    const vw = view(), right = vw.left + vw.width - 8, bottom = vw.top + vw.height - 8;
    const panels = Array.from(menu.querySelectorAll<HTMLElement>(":scope > .pm-panel"));
    panels.forEach((pn, depth) => {
      pn.style.maxHeight = `${Math.round(vw.height - 16)}px`;
      const w = pn.offsetWidth, h = pn.offsetHeight;
      if (depth === 0) {
        const top = now.y + 2 + h <= bottom ? now.y + 2 : now.y - 2 - h;
        const left = now.x + 2 + w <= right ? now.x + 2 : now.x - 2 - w;
        pn.style.left = `${Math.round(Math.max(vw.left + 8, Math.min(left, right - w)))}px`;
        pn.style.top = `${Math.round(Math.max(vw.top + 8, Math.min(top, bottom - h)))}px`;
        return;
      }
      const parent = panels[depth - 1].getBoundingClientRect();
      const opener = panels[depth - 1].querySelector<HTMLElement>(".pm-group.open")?.getBoundingClientRect() ?? parent;
      let left = parent.right + 4;
      if (left + w > right) left = parent.left - w - 4;
      if (left < vw.left + 8) left = Math.max(vw.left + 8, right - w);
      pn.style.left = `${Math.round(left)}px`;
      pn.style.top = `${Math.round(Math.max(vw.top + 8, Math.min(opener.top - 6, bottom - h)))}px`;
    });
  }, []);
  useLayoutEffect(() => { place(); });
  useEffect(() => {
    const vv = window.visualViewport;
    vv?.addEventListener("resize", place); vv?.addEventListener("scroll", place);
    return () => { vv?.removeEventListener("resize", place); vv?.removeEventListener("scroll", place); };
  }, [place]);
  /* While it is open the words it is about stay purple. A phone's own long press can pick its word a moment after the menu
     opened at the hold: those words are the ones it is about. */
  const opened = !!at;
  useEffect(() => {
    if (!opened) return;
    paintPick(saved.current);
    const late = () => {
      if (saved.current) return;
      const r = pickedRange();
      if (!r) return;
      saved.current = r;
      paintPick(r);
      setAt((a) => (a && !a.picked ? { ...a, picked: readPick() } : a));
    };
    document.addEventListener("selectionchange", late);
    return () => { document.removeEventListener("selectionchange", late); paintPick(null); };
  }, [opened, readPick]);
  useEffect(() => { if (at) launcher.current?.focus({ preventScroll: true }); }, [at]);
  // A new panel takes the focus when it was opened from the keys.
  const focusNext = useRef(-1);
  useLayoutEffect(() => {
    const depth = focusNext.current;
    if (depth < 0) return;
    focusNext.current = -1;
    const pn = host.current?.querySelectorAll<HTMLElement>(":scope > .pm-panel")[depth];
    if (pn) focusables(pn)[0]?.focus({ preventScroll: true });
  });

  /* ------------------------------------------------------------- the keys (S-M8) */
  const openGroup = (depth: number, name: string, focus: boolean) => {
    if (focus) focusNext.current = depth + 1;
    setPath((p) => [...p.slice(0, depth), name]);
  };
  const back = (depth: number) => {
    const opener = host.current?.querySelectorAll<HTMLElement>(":scope > .pm-panel")[depth - 1]?.querySelector<HTMLElement>(".pm-group.open");
    setPath((p) => p.slice(0, depth - 1));
    window.setTimeout(() => opener?.focus({ preventScroll: true }), 0);
  };
  const panelKeys = (e: ReactKeyboardEvent<HTMLDivElement>, depth: number) => {
    const pn = e.currentTarget;
    if (e.target === launcher.current) return;
    const list = focusables(pn);
    const cur = document.activeElement as HTMLElement | null;
    const inIcons = !!cur?.closest(".pm-icons");
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (depth > 0) back(depth); else close(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const rows = inIcons && e.key === "ArrowDown" ? list.filter((b) => !b.closest(".pm-icons")) : list;
      const j = rows.indexOf(cur as HTMLButtonElement);
      if (depth === 0 && e.key === "ArrowUp" && (inIcons || j === 0)) { launcher.current?.focus({ preventScroll: true }); return; }
      (inIcons && e.key === "ArrowDown" ? rows[0] : rows[(j + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length])?.focus();
      return;
    }
    if (inIcons && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      const ic = Array.from(pn.querySelectorAll<HTMLButtonElement>(".pm-icons button:not(:disabled)"));
      const j = ic.indexOf(cur as HTMLButtonElement);
      ic[(j + (e.key === "ArrowRight" ? 1 : -1) + ic.length) % ic.length]?.focus();
      return;
    }
    if (e.key === "ArrowRight" && cur?.dataset.group) { e.preventDefault(); openGroup(depth, cur.dataset.group, true); return; }
    if (e.key === "ArrowLeft" && depth > 0) { e.preventDefault(); back(depth); return; }
    if ((e.key === "p" || e.key === "P") && !e.ctrlKey && !e.metaKey) {
      const pin = cur?.parentElement?.classList.contains("pm-row") ? cur.parentElement.querySelector<HTMLButtonElement>(":scope > .pm-pin") : null;
      if (pin) { e.preventDefault(); e.stopPropagation(); pin.click(); return; }
    }
    // Any other printable key pressed on a row goes into Ask Autora, so the menu can be typed into from anywhere in it.
    if (depth === 0 && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); setQ((v) => v + e.key); launcher.current?.focus({ preventScroll: true }); return;
    }
    if (e.key === "Home") { e.preventDefault(); list[0]?.focus(); }
    if (e.key === "End") { e.preventDefault(); list[list.length - 1]?.focus(); }
  };
  /* With nothing typed, the editor's own shortcuts still work from Ask Autora's field: the menu goes and the command is done. */
  const SHORTCUTS: Record<string, () => void> = { z: () => invokeCommand("edit.undo"), y: () => invokeCommand("edit.redo"), f: () => invokeCommand("edit.find"), a: () => invokeCommand("edit.selectAll"), c: () => invokeCommand("edit.copy"), s: () => tell("save") };
  const launchKeys = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !q) {
      const run = SHORTCUTS[e.key.toLowerCase()];
      if (run) { e.preventDefault(); e.stopPropagation(); close(); run(); }
      return;
    }
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); if (hits[0]) fire(hits[0]); else ask(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const root = e.currentTarget.closest<HTMLElement>(".pm-panel");
      const second = hits.length > 1 && e.key === "ArrowDown" ? root?.querySelectorAll<HTMLElement>(".pm-hitrow")[1] : null;
      (second ?? (root ? focusables(root)[0] : null))?.focus({ preventScroll: true });
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); if (q) setQ(""); else close(); }
  };

  /* ------------------------------------------------------------- drawing it */
  const hover = useRef(0);
  const enter = (depth: number, name: string) => (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse") return;
    window.clearTimeout(hover.current);
    // On its way across to the open group's entries the pointer crosses other rows, and those must not snatch the group away.
    hover.current = window.setTimeout(() => openGroup(depth, name, false), path.length > depth ? 280 : 90);
  };
  const keep = (e: ReactPointerEvent) => { if (!(e.target instanceof Element && e.target.closest(".pm-launch-in, .pm-ctl input"))) e.preventDefault(); };
  const pinBtn = (e: Entry) => {
    const on = pins.includes(e.id);
    return (
      <button type="button" className="pm-pin" tabIndex={-1} aria-pressed={on} aria-label={`${on ? "Unpin" : "Pin"} ${e.label}`} title={on ? "Unpin" : "Pin to the grid (P)"} onClick={(ev) => { ev.stopPropagation(); setPins(togglePin(pins, e.id)); }}>
        <Icon name="pin" />
      </button>
    );
  };
  /** A group of the PDF's own has a pin too: pinned, it is an icon in the grid that opens the menu at it (S-M5, PD-5). */
  const groupRow = (g: Group, depth: number) => {
    const pinnable = PDF_GROUPS.some((x) => x.name === g.name);
    const button = (
      <button key={g.name} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={path[depth] === g.name} className={`${pinnable ? "" : "pm-row "}pm-group${path[depth] === g.name ? " open" : ""}`} data-group={g.name}
        onPointerEnter={enter(depth, g.name)} onPointerLeave={() => window.clearTimeout(hover.current)} onClick={() => openGroup(depth, g.name, true)}>
        <Icon name={g.icon} /><span>{g.name}</span><Icon name="chev" />
      </button>
    );
    if (!pinnable) return button;
    return <div key={g.name} className="pm-row">{button}{pinBtn({ id: `group:${g.name}`, label: `${g.name} group`, icon: g.icon, off: false, pinnable: true, run: () => undefined })}</div>;
  };
  const entryRow = (e: Entry) => {
    const hit = hits.findIndex((h) => h.id === e.id);
    return (
      <div key={e.id} className="pm-row">
        <button type="button" role={e.on !== undefined ? "menuitemcheckbox" : "menuitem"} aria-pressed={e.on} data-entry={e.id} data-hit={hit < 0 ? "" : String(hit)} disabled={e.off} style={{ ["--tc" as string]: e.color ?? "var(--pm-icon)" }} onClick={() => fire(e)}>
          <Icon name={e.icon} /><span>{e.label}</span>{e.key && <kbd>{e.key}</kbd>}
        </button>
        {e.pinnable && pinBtn(e)}
      </div>
    );
  };
  /* A marking tool's values are controls under its entry (S-M3, MN-3): its colours and a thickness. A change arms the tool with
     it at once and the menu stays open; the tool's tray, if it is up, follows. */
  const [, repaint] = useState(0);
  useEffect(() => onToolValues(() => repaint((n) => n + 1)), []);
  /** The figure is Spectra's own strip's, which is there once Shapes is armed: it is set as soon as it can be. */
  const pickFigure = (f: string, tries = 20) => {
    if (document.querySelector(`[data-testid="shape-type-${f}"]`)) { setShapeTo(f); return; }
    if (tries > 0) window.setTimeout(() => pickFigure(f, tries - 1), 50);
  };
  const valueRow = (e: Entry) => {
    if (e.off) return null;
    /* Arms the tool unless it already is, read from the editor itself rather than from the entry: the entry's `on` is from the
       last repaint, and after a figure was just picked it can still say off, which would put the tool away instead. */
    const arm = (mode: string) => {
      if ((getCommandContext()?.state.ui?.tool as string | undefined) !== mode) e.run();
      repaint((n) => n + 1);
    };
    if (e.id === "redact") {
      const d = detectNow();
      return (
        <div key={`${e.id}:ctl`} className="pm-ctl" data-ctl="redact" role="group" aria-label="A click redacts">
          {(["word", "line"] as const).map((v) => (
            <button key={v} type="button" className="pm-choice" data-detect={v} aria-pressed={d === v} onClick={() => { setDetect(v); arm("redact"); }}>{v === "word" ? "A word" : "A line"}</button>
          ))}
        </div>
      );
    }
    const mode = toolMode(e.id);
    if (!mode) return null;
    const spec = TRAYS[mode];
    const color = remembered[mode] ?? spec.start;
    const figure = mode === "shape" ? shapeNow() : null;
    return (
      <div key={`${e.id}:ctl`} className="pm-ctl" data-ctl={e.id} role="group" aria-label={`${e.label} options`}>
        {figure && SHAPES.map((f) => (
          <button key={f} type="button" className="pm-figure" data-shape={f} title={SHAPE_NAMES[f]} aria-label={SHAPE_NAMES[f]} aria-pressed={figure === f} onClick={() => { arm(mode); pickFigure(f); }}>
            <Icon name={SHAPE_ICONS[f]} />
          </button>
        ))}
        {spec.presets.map((c) => (
          <button key={c} type="button" className="pm-swatch" style={{ background: c }} aria-label={`${e.label} colour ${c}`} aria-pressed={color === c} onClick={() => { setToolColor(mode, c); arm(mode); }} />
        ))}
        <label className="pm-wheel" title="More colours">
          <input type="color" value={color} aria-label={`${e.label}: any colour`} onChange={(ev) => { setToolColor(mode, ev.target.value); arm(mode); }} />
        </label>
        {spec.width && (
          <input type="range" className="pm-ctl-range" min={spec.width.min} max={spec.width.max} step={spec.width.step} value={widths[spec.width.mode] ?? spec.width.start}
            aria-label={`${e.label} ${spec.width.label.toLowerCase()}`} onChange={(ev) => { setToolWidth(mode, Number(ev.target.value)); arm(mode); }} />
        )}
      </div>
    );
  };

  if (!at) return null;
  // The panels open: the root, then one for each group along the path.
  const open_: { depth: number; group: Group }[] = [];
  let level: Group[] = groups;
  path.forEach((name, depth) => {
    const g = level.find((x) => x.name === name);
    if (!g) return;
    open_.push({ depth: depth + 1, group: g });
    level = g.groups ?? [];
  });
  return createPortal(
    <div id="autora-pmenu" ref={host}>
      <div className="pm-scrim" />
      <div className="pm-panel" data-depth="0" role="menu" aria-label={at.picked ? `Menu for ${at.picked.slice(0, 40)}` : "PDF"} onPointerDown={keep} onKeyDown={(e) => panelKeys(e, 0)}>
        <div className="pm-launch">
          <input ref={launcher} type="text" className="pm-launch-in" autoComplete="off" spellCheck={false} placeholder="Type a command, or ask Autora…" aria-label="Type a command, or ask Autora" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={launchKeys} />
          <div className="pm-hits" role="listbox" aria-label="Matching commands" hidden={!hits.length}>
            {hits.map((e, i) => (
              <button key={e.id} type="button" tabIndex={-1} role="option" aria-selected={i === 0} className="pm-askrow pm-hitrow" data-hit-idx={i} style={{ ["--tc" as string]: e.color ?? "var(--pm-icon)" }} onClick={() => fire(e)}>
                <Icon name={e.icon} /><span>{e.label}</span>{i === 0 && <kbd>↵</kbd>}
              </button>
            ))}
          </div>
          <button type="button" className="pm-askrow" hidden={!q.trim()} data-hit={String(hits.length)} onClick={ask}>
            <Icon name="spark" /><span>{hits.length ? `Ask Autora: “${q.trim()}”` : `Ask Autora “${q.trim()}”`}</span>
          </button>
        </div>
        {row.length > 0 && (
          <div className="pm-icons" role="group" aria-label="Quick tools">
            {row.map(({ e, why }) => {
              const hit = hits.findIndex((h) => h.id === e.id);
              return (
                <button key={e.id} type="button" role="menuitem" data-entry={e.id} data-hit={hit < 0 ? "" : String(hit)} disabled={e.off} aria-pressed={e.on} aria-label={`${e.label}. ${WHY[why]}.`} title={`${e.label}${e.key ? `  ${e.key}` : ""}\n${WHY[why]}`} style={{ ["--tc" as string]: e.color ?? "var(--pm-icon)" }} onClick={() => fire(e)}>
                  <Icon name={e.icon} /><i className={`pm-why ${why}`} />
                </button>
              );
            })}
          </div>
        )}
        {groups.map((g) => groupRow(g, 0))}
      </div>
      {open_.map(({ depth, group }) => (
        <div key={`${depth}-${group.name}`} className="pm-panel" data-depth={depth} role="menu" aria-label={group.name} onPointerDown={keep} onPointerEnter={() => window.clearTimeout(hover.current)} onKeyDown={(e) => panelKeys(e, depth)}>
          {group.items.flatMap((e) => [entryRow(e), valueRow(e)])}
          {group.items.length > 0 && !!group.groups?.length && <div className="pm-sep" role="separator" />}
          {group.groups?.map((g) => groupRow(g, depth))}
          {group.name === "All commands" && (
            <>
              <div className="pm-sep" role="separator" />
              <button type="button" role="menuitem" className="pm-row" data-entry="reset-pins" disabled={!pins.length} onClick={() => setPins([])}>
                <Icon name="cycle" /><span>Reset quick icons</span>
              </button>
            </>
          )}
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** What the arrow keys step through in a panel: its rows, its icons and the Ask Autora row. */
function focusables(pn: HTMLElement): HTMLButtonElement[] {
  return Array.from(pn.querySelectorAll<HTMLButtonElement>(":scope > .pm-row > button:first-child, :scope > button.pm-row, :scope > .pm-icons button, :scope > .pm-launch .pm-askrow")).filter((b) => !b.disabled && !b.hidden);
}

