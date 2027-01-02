import { Fragment, cloneElement, isValidElement, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { closeOnResize, menuTop, roomLeft } from "../../lib/panacea/menuResize";
import { usePointing } from "../../lib/panacea/menuPointer";
import { EngineFrame } from "../../lib/fullscreen";
import { useRaised } from "../../lib/topLayer";
import { keepAndShare } from "../../lib/frameStore";
import { createPortal, flushSync } from "react-dom";
import { usePhone } from "../../lib/screen";
import { useMenuDock } from "./menuDock";
import { FILE_WORDS } from "../../lib/panacea/fileOrder";
import { barOf } from "../../frames/bar";
import { hunt, isUse, showMe } from "../../frames/hunt";
import { topMatches } from "../../lib/panacea/menuSearch";
import { keyLabel } from "../../lib/panacea/keys";
import { IconCheck, IconChevron, IconGrid, IconHelp, IconPin, IconPinOff, IconRotateCcw, IconMoreH, IconSparkle, IconX } from "../Icons";

/** One thing the menu can do. `keys`: its shortcut, shown beside it (S-S4): "Ctrl+Z", "F2". `heading`: in a group's list,
    the small heading the entry sits under (New's Write, Media, Build, Think & data, S-C3a), shown once above the first that
    has it. `sep`: a thin line above it, between the blocks of a group (File's four, S-W3). `off`: it cannot run now and is
    shown greyed (only Save, Undo and Redo are ever kept greyed, S-M6). `on`: a switch that is on (You write). */
export type BoardMenuEntry = { label: string; icon?: ReactNode; act: () => void; keys?: string; heading?: string; sep?: boolean; off?: boolean; on?: boolean };

/** One thing the menu can do, a group of them that opens beside it, or a group of a piece's own controls. */
export type BoardMenuItem =
  | BoardMenuEntry
  | { label: string; icon?: ReactNode; items: BoardMenuEntry[] }
  /** A piece's settings: its real controls, drawn beside the list and used there; the menu stays open while they are. */
  | { label: string; icon?: ReactNode; controls: () => ReactNode;
    /** The names of its sections (`data-menu-section`), where it has several: docked on a phone, the way to each (S-F2b). */
    sections?: string[] }
  /** A group with lists of its own under its entries (Images' Layers, with Style and Mask), and All commands, which holds them all (S-M2). */
  | { label: string; icon?: ReactNode; folder: BoardMenuItem[] };
type MenuNode = BoardMenuItem;
type Settings = Extract<BoardMenuItem, { controls: () => ReactNode }>;
const ALL = "All commands";
/** Entries that fill a docked menu's card, three to a row. */
const ENOUGH = 15;

/** One of the icons along a piece menu's top (docs/PANACEA-SPEC.md, S-M2): the kind's defaults, after the person's pins. */
export interface BoardMenuIcon { label: string; icon: ReactNode; act: () => void; on?: boolean;
  /** Its shortcut (S-S4), said on hover beside its name: "Ctrl+Z". */
  keys?: string;
  /** Why it is in the row (S-M2b), said on hover: "Pinned", "A default for video", "Used often". */
  why?: string;
  /** The label of one of the menu's control groups: the icon opens those controls beside the list instead of closing the
      menu (3D's Material opens Surface). Its `act` still runs first, to say which part of the group it is for. */
  opens?: string;
  /** It was given no picture of its own: docked, where the picture is all there is, its name stands instead. */
  noPicture?: boolean }

/** Where a kind of menu keeps its pins (S-M5, NA-5): per kind of menu, kept with the editors' frames' items (frameStore.ts),
    so a reload keeps them and, kept on the server too, another browser of the person's starts with them (MN-2). */
const pinItem = (kind: string) => `autora-board-pins-${kind.replace(/[^\w.-]/g, "-").slice(0, 60)}`;
/** Where they were kept before, in this browser only: still read, so nobody's pins go missing. */
const oldPinStore = (kind: string) => `autora:board-menu-pins:${kind}`;
/** The icons along the top: two rows of five, pins first, then the kind's defaults, then what the person uses most (S-M2a). */
const MAX_ICONS = 10;
function readPins(kind: string | undefined): string[] {
  if (!kind) return [];
  try {
    const got = JSON.parse(localStorage.getItem(`autora-frame:${pinItem(kind)}`) ?? localStorage.getItem(oldPinStore(kind)) ?? "[]") as unknown;
    return Array.isArray(got) ? got.filter((x): x is string => typeof x === "string").slice(0, MAX_ICONS) : [];
  } catch {
    return [];
  }
}
/** Uses of an entry before it earns a slot of its own among the icons (S-M2a (3)). */
const USED_OFTEN = 3;
/** How often each entry of a kind of menu was used, in this browser: the third way a slot is filled. */
const usedItem = (kind: string) => `autora:board-menu-used:${kind.replace(/[^\w.-]/g, "-").slice(0, 60)}`;
function readUsed(kind: string | undefined): Record<string, number> {
  if (!kind) return {};
  try {
    const got = JSON.parse(localStorage.getItem(usedItem(kind)) ?? "{}") as unknown;
    if (!got || typeof got !== "object") return {};
    return Object.fromEntries(Object.entries(got as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === "number").slice(0, 200));
  } catch { return {}; }
}
function noteUse(kind: string | undefined, id: string) {
  if (!kind) return;
  const used = readUsed(kind);
  used[id] = (used[id] ?? 0) + 1;
  try { localStorage.setItem(usedItem(kind), JSON.stringify(used)); } catch { /* storage full or off: nothing learned */ }
}
type BarIcon = BoardMenuIcon & { pin?: string };
/** What typing in Ask Autora can find and run: an entry, an entry in a group, a group, an icon. */
interface Hit { label: string; group?: string; icon?: ReactNode; keys?: string; run: () => void }
const hunts = hunt();
/** Opened again and again with nothing used: this time the menu offers to show them (src/frames/hunt.ts). */
function useLost(can: boolean): boolean {
  const [lost, setLost] = useState(false);
  const counted = useRef(false);
  useEffect(() => { if (counted.current || !can) return; counted.current = true; setLost(hunts.opened(Date.now())); }, [can]);
  return lost;
}
/** What the typed words found, under the field, and after it the row that sends them to Autora (S-M9). */
function Found({ hits, typed, picked, point, send }: { hits: Hit[]; typed: string; picked: number; point: (i: number) => void; send: (show?: boolean) => void }) {
  const row = (i: number) => ({
    id: `pa-board-menu-hit-${i}`, type: "button", role: "option", tabIndex: -1, "aria-selected": picked === i,
    onPointerMove: () => point(i), onPointerDown: (e: { preventDefault: () => void }) => e.preventDefault(),
  } as const);
  return (
    <div className="pa-board-menu-hits" id="pa-board-menu-hits" role="listbox" aria-label="Tools, or ask Autora">
      {hits.map((h, i) => (
        <button key={`${h.group ?? ""}:${h.label}`} {...row(i)} className={picked === i ? "is-picked" : undefined} onClick={() => h.run()}>
          {h.icon ? sized(h.icon, 15) : <i className="pa-board-menu-hit-dot" aria-hidden="true" />}
          <span>{h.label}{h.group && <small>{h.group}</small>}</span>
          {h.keys && <kbd>{keyLabel(h.keys)}</kbd>}
        </button>
      ))}
      <button {...row(hits.length)} className={`is-ask${picked === hits.length ? " is-picked" : ""}`} onClick={() => send()}>
        <IconSparkle size={15} /><span>Ask Autora: “{typed}”</span>
      </button>
      <button {...row(hits.length + 1)} className={picked === hits.length + 1 ? "is-picked" : undefined} onClick={() => send(true)}>
        <IconHelp size={15} /><span>Show me how: “{typed}”</span>
      </button>
    </div>
  );
}
/** Whether a list has more above or below what shows: its edge there fades (S-M11; styles/18-panacea.css). */
const edges = (el: HTMLElement) => { el.classList.toggle("more-up", el.scrollTop > 2); el.classList.toggle("more-down", el.scrollTop + el.clientHeight < el.scrollHeight - 2); };

/** An icon at the menu's own size, whatever size the window that gave it drew it: one size down the list, one along the top. */
const sized = (icon: ReactNode, size: number): ReactNode => (isValidElement<{ size?: number }>(icon) && typeof icon.props.size === "number" && icon.props.size !== size ? cloneElement(icon, { size }) : icon);

const opens = (it: MenuNode): it is Exclude<MenuNode, BoardMenuEntry> => "items" in it || "controls" in it || "folder" in it;
const childrenOf = (it: MenuNode): MenuNode[] => ("folder" in it ? it.folder : "items" in it ? it.items : []);
const FOCUSABLE = "button:not(:disabled), input, [tabindex]:not([tabindex='-1'])";
const RESET = "Reset quick icons";

/** The menu's tree as the person sees it. A piece's menu (one given `icons`) has the Documents shape (S-M2): All commands,
    under which every group nests, and Autora, which holds Ask Autora about this and the piece's own Autora entries (You
    write, Take control). The canvas's menu has no icons and keeps its few entries at the root (S-C3). */
function treeOf(items: BoardMenuItem[], piece: boolean, docked: boolean, askRow: BoardMenuEntry | null, reset: BoardMenuEntry | null): MenuNode[] {
  // Docked on a phone there is room for the groups themselves (S-F2b): one tap less, and nothing to look for. Ask is the message box right under it.
  if (!piece || docked) return reset ? [...items, reset] : items;
  const mine = items.find((it): it is Extract<BoardMenuItem, { items: BoardMenuEntry[] }> => it.label === "Autora" && "items" in it);
  const rest = items.filter((it) => it !== mine);
  const autora = [...(askRow ? [askRow] : []), ...(mine?.items ?? [])];
  return [
    ...(rest.length || reset ? [{ label: ALL, icon: <IconGrid size={15} />, folder: [...rest, ...(reset ? [reset] : [])] }] : []),
    ...(autora.length ? [{ label: "Autora", icon: <IconSparkle size={15} />, items: autora }] : []),
  ];
}

/** What a phone's bar holds (S-F2b): of the menu's icons, or of its entries where it has none. */
function barFor(row: BarIcon[], root: MenuNode[], open: (i: number) => void): BarIcon[] {
  const own: BarIcon[] = row.length ? row : root.map((n, i) => ({ label: n.label, icon: n.icon, noPicture: !n.icon, why: "",
    ...("act" in n ? { act: n.act, on: n.on, keys: n.keys } : { act: () => open(i), opens: "\u0000group" }) }));
  const ends = { [FILE_WORDS.undo]: "undo", [FILE_WORDS.redo]: "redo", [FILE_WORDS.save]: "save" } as Record<string, "undo" | "redo" | "save">;
  return barOf(own, (it) => (it.why === "Pinned" ? null : ends[it.label] ?? null));
}

/** Docked: its head pulled down puts it away, as the conversation's sheet goes. */
const pullToClose = (onClose: () => void) => (e: ReactPointerEvent<HTMLElement>) => {
  const from = e.clientY;
  const up = (ev: PointerEvent) => { stopPull(); if (ev.type === "pointerup" && ev.clientY - from > 40) onClose(); };
  const stopPull = () => { window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
};

/** A phone's bar: the icons, More, and the way out; pulled down, the menu goes. */
function Bar({ icons, onPull, onMore, onClose }: { icons: ReactNode; onPull: (e: ReactPointerEvent<HTMLDivElement>) => void; onMore: () => void; onClose: () => void }) {
  return (
    <div className="pa-board-menu-bar" onPointerDown={onPull}>
      <div className="pa-board-menu-icons" role="group" aria-label="Quick icons">{icons}</div>
      <button type="button" aria-label="More" title="More" aria-haspopup="menu" onClick={onMore}><IconMoreH size={22} /></button>
      <button type="button" className="is-out" aria-label="Close the menu" onClick={onClose}><IconX size={18} /></button>
    </div>
  );
}

const coarse = () => { try { return window.matchMedia("(pointer: coarse)").matches; } catch { return false; } };

/** Gives the menu the keys as it opens, and puts it away on what is not about it (S-M4). */
function useMenuClose(box: RefObject<HTMLDivElement | null>, { docked, live, onClose }: { docked: boolean; live: boolean; onClose: () => void }): void {
  // Set up once: an owner that draws often (Music, every frame it plays) must not move the caret back or re-arm these each time.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const close = () => closeRef.current();
    // The caret waits in Ask Autora when the menu has it, so typing goes straight there; the down key reaches the entries.
    // Docked, no field takes it: that would bring the keyboard up.
    (docked ? box.current : box.current?.querySelector<HTMLElement>(".pa-board-menu-ask input, .pa-board-menu-main > button"))?.focus({ preventScroll: true });
    // Docked, it stays while the work is turned or a message is written: neither is under it.
    const beside = (t: Node) => docked && t instanceof Element && !!t.closest(live ? ".pa-board, .conversation-flow__entry textarea" : ".conversation-flow__entry textarea");
    const away = (e: Event) => { const t = e.target as Node; if (!box.current?.contains(t) && !beside(t)) close(); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("wheel", away, { capture: true, passive: true });
    // The board itself can move under it (a pan, the camera): it is never left behind pointing at nothing.
    // Only what holds the menu: the chat beside it scrolling as a reply arrives leaves it open.
    const moved = (e: Event) => { const t = e.target; if (!docked && t instanceof Node && box.current && t.contains(box.current)) close(); };
    document.addEventListener("scroll", moved, { capture: true, passive: true });
    // The window losing focus closes it on a desktop; on a touch screen the keyboard or the app switcher takes the focus, which
    // is no reason to put it away (as the Documents menu does, office/shim/rail.js pmTouch).
    const blur = () => { if (!docked && !coarse()) close(); };
    window.addEventListener("blur", blur);
    // A resize closes it too (S-M4): it was placed for the old size.
    const unResize = closeOnResize(close);
    // Escape with focus lost from the menu (a control that went away under it, such as Less) still puts it away.
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !box.current?.contains(document.activeElement)) { e.preventDefault(); close(); } };
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("keydown", esc);
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("wheel", away, true);
      document.removeEventListener("scroll", moved, true);
      window.removeEventListener("blur", blur);
      unResize();
    };
  }, [box, docked, live]);
}

/** Each open level beside the one it came from, level with its row, inside `hr`. */
function placeBeside(el: HTMLElement, hr: DOMRect, path: readonly number[]): void {
  const b = el.getBoundingClientRect();
  for (let d = 1; d <= path.length; d++) {
    const panel = el.querySelector<HTMLElement>(`:scope > .pa-board-menu-sub[data-depth="${d}"]`);
    const parent = d === 1 ? el.querySelector<HTMLElement>(":scope > .pa-board-menu-list") : el.querySelector<HTMLElement>(`:scope > .pa-board-menu-sub[data-depth="${d - 1}"]`);
    const row = (d === 1 ? el.querySelectorAll<HTMLElement>(".pa-board-menu-main > button") : parent?.querySelectorAll<HTMLElement>(":scope > button"))?.[path[d - 1]!];
    if (!panel || !parent || !row) continue;
    const p = parent.getBoundingClientRect(), r = row.getBoundingClientRect(), w = panel.offsetWidth, h = panel.offsetHeight;
    let left = p.right - b.left + 4;
    let over = false;
    if (b.left + left + w + 8 > hr.right) {
      left = p.left - b.left - 4 - w;
      if (b.left + left < hr.left + 8) { left = Math.max(hr.left + 8 - b.left, Math.min(p.left - b.left + 12, hr.right - 8 - w - b.left)); over = true; }
    }
    let top = r.top - b.top - 4;
    top = Math.min(top, hr.bottom - 8 - h - b.top);
    top = Math.max(top, hr.top + 8 - b.top);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.classList.toggle("is-over", over);
    edges(panel);
  }
}

/** The top of a level of a docked menu: the way back, what it is (or a tab for each part of it), and choosing quick icons by pressing entries. */
function DockHead({ title, sections, pinning, onPinning, onSection, onBack }: { title: string; sections: string[] | null; pinning: boolean | null; onPinning: () => void; onSection: (name: string) => void; onBack: () => void }) {
  return <>
    <button type="button" className="is-back" aria-label="Back" onClick={onBack}><IconChevron size={18} /></button>
    {sections ? <nav className="pa-board-menu-sections pa-chips" aria-label={title}>{sections.map((name) => <button key={name} type="button" onClick={() => onSection(name)}>{name}</button>)}</nav> : <b>{title}</b>}
    {pinning !== null && <button type="button" className={pinning ? "is-pinned" : undefined} aria-pressed={pinning} aria-label="Choose quick icons" onClick={onPinning}><IconPin size={16} /></button>}
  </>;
}

/** Docked, a short group does not leave its card empty: the groups after it follow, each under its name (S-F2b). */
function groupsAfter(root: MenuNode[], from: number): { label: string; items: BoardMenuEntry[] }[] {
  const now = root[from]!, out: { label: string; items: BoardMenuEntry[] }[] = [];
  if (!("items" in now)) return out;
  for (let k = 1, shown = now.items.length; k < root.length && shown < ENOUGH; k++) {
    const g = root[(from + k) % root.length]!;
    if (!("items" in g) || !g.items.length) continue;
    shown += g.items.length;
    out.push(g);
  }
  return out;
}
/** The same for a piece's few sliders: its other settings follow, with a tab for each. A group that has tabs of its own is long enough. */
function settingsAfter(root: MenuNode[], from: number): Settings[] {
  const all = root.filter((n): n is Settings => "controls" in n && !n.sections), i = all.indexOf(root[from] as Settings);
  return i < 0 ? [] : [...all.slice(i), ...all.slice(0, i)];
}

/**
 * The right-click menu of the canvas and of every piece drawn by the page (docs/PANACEA-SPEC.md, section 4): the same shape
 * as the Documents menu (office/shim/rail.js). Ask Autora at the very top, with the caret in it; a piece's ten icons in two
 * rows of five; then All commands, whose groups open beside it, and Autora. A group opens beside the list, and its entries or
 * its real controls beside that. The keys work it: up and down, right into a group, left out of it, Enter, P to pin, Escape,
 * and a letter typed anywhere in its first list goes into Ask Autora.
 * It goes on a click elsewhere, a wheel, a resize, or the board moving under it (S-M4).
 *
 * On a phone it is docked (S-F2a): not at the pointer but just over the conversation, one level at a time under a head with Back and
 * Close, and no taller than what is in it (S-F2b): icons without their names, every group in sight as one more, entries and settings side by
 * side. The conversation moves down for it; writing to Autora moves it up. The work above can be used with it open where the menu follows it (`live`).
 */
export function BoardMenu({ x, y, at, items, onClose, label = "Board", icons, ask, pins: pinKind, live = false }: {
  x: number; y: number; at?: { x: number; y: number }; items: BoardMenuItem[]; onClose: () => void;
  label?: string;
  /** The kind's own icons for the row along the top, its defaults (S-M2a): a piece's menu. Without them, the canvas's. */
  icons?: BoardMenuIcon[];
  /** Which kind of menu this is, for its pins (S-M5): "photo", "table", "video". Without it nothing pins. */
  pins?: string;
  /** "Ask Autora about this": the words go to the chat. */
  ask?: (text: string) => void;
  /** Its entries follow what is picked in the work while it is open: on a phone the work can be used under an open menu. */
  live?: boolean;
}) {
  const docked = usePhone();
  const opened = useContext(EngineFrame)?.menuOpened;
  useEffect(() => opened?.(), [opened]);
  const box = useRef<HTMLDivElement>(null);
  const { host, from } = useRaised(box, !docked);
  const dock = useMenuDock(docked, box);
  /** The groups open, by name from the root (the path below is where each is now). */
  const [openNames, setOpenNames] = useState<string[]>([]);
  const [question, setQuestion] = useState("");
  const lost = useLost(!!ask && !!icons);
  const [hit, setHit] = useState(0);
  const [pinned, setPinned] = useState<string[]>(() => readPins(pinKind));
  /** Docked, a row is a name and nothing else: its pin shows, and a press pins, while the head's pin is on. */
  const [pinning, setPinning] = useState(false);
  /** Docked, everything the bar has no place for, with the field that finds a tool over it. */
  const [more, setMore] = useState(false);
  /** How many finds there is room for. */
  const most = docked ? 6 : 3;
  const savePins = (next: string[]) => {
    setPinned(next);
    if (!pinKind) return;
    keepAndShare(pinItem(pinKind), JSON.stringify(next));
  };
  /** Pin or unpin an entry ("Group › Entry", or its own label at the root) or a group ("group:Name"); ten at most. */
  const togglePin = (id: string) => {
    if (!pinKind) return;
    savePins(pinned.includes(id) ? pinned.filter((p) => p !== id) : [...pinned, id].slice(-MAX_ICONS));
  };
  const [where, setWhere] = useState({ x, y });
  // A phone's keyboard coming up or the page scrolling under it: placed again in what is left (S-F2, MN-11).
  const [view, setView] = useState(0);
  /** The Ask Autora box being typed in on a touch screen: the keyboard is up, so the menu sits in the middle of what is left. */
  const [typing, setTyping] = useState(false);
  const askFocus = () => {
    if (!coarse()) return;
    setTyping(true);
    // Some phones say the keyboard's size only once it has finished coming up.
    for (const ms of [300, 700]) window.setTimeout(() => setView((n) => n + 1), ms);
  };
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const moved = () => setView((n) => n + 1);
    vv.addEventListener("resize", moved); vv.addEventListener("scroll", moved);
    return () => { vv.removeEventListener("resize", moved); vv.removeEventListener("scroll", moved); };
  }, []);
  // At the pointer, kept inside the board and inside what the keyboard leaves (S-F2, MN-11).
  useLayoutEffect(() => {
    const el = box.current, within = host.current, list = el?.querySelector<HTMLElement>(":scope > .pa-board-menu-list");
    if (!el || !within || docked) return;
    const room = roomLeft({ top: within.getBoundingClientRect().top, height: within.clientHeight }, window.visualViewport);
    // Taller than the room (a phone on its side): it scrolls.
    if (list) { list.style.maxHeight = `${Math.max(160, room.bottom - room.top - 16)}px`; edges(list); }
    const w = list?.offsetWidth ?? el.offsetWidth;
    setWhere({ x: Math.max(8, Math.min(x, within.clientWidth - w - 8)), y: menuTop(y, el.offsetHeight, room, typing) });
  }, [host, x, y, items, view, typing, docked]);
  // Each open level beside the one it came from, level with its row: on the right where there is room, else on the left, else
  // (a phone) over it a little in, so it is never off the edge. Placed before the frame is painted, by measuring.
  const narrow = useRef(false);
  useLayoutEffect(() => {
    const el = box.current, within = host.current;
    if (docked) { narrow.current = true; el?.querySelectorAll<HTMLElement>(":scope > .pa-board-menu-list").forEach(edges); return; }
    if (!el || !within) return;
    const hr = within.getBoundingClientRect();
    narrow.current = hr.width < 560;
    placeBeside(el, hr, path);
  });
  useMenuClose(box, { docked, live, onClose });

  const piece = icons !== undefined;
  const focusAsk = () => { flushSync(() => { setPath([]); setMore(true); }); box.current?.querySelector<HTMLElement>(".pa-board-menu-ask input")?.focus(); };
  const askRow: BoardMenuEntry | null = ask && piece ? { label: "Ask Autora about this", icon: <IconSparkle size={15} />, act: focusAsk } : null;
  const reset: BoardMenuEntry | null = pinKind && pinned.length ? { label: RESET, icon: docked ? <IconPinOff size={15} /> : <IconRotateCcw size={15} />, act: () => savePins([]), sep: piece } : null;
  const root = treeOf(items, piece, docked, askRow, reset);
  /** The open path: the row open at each level, from the root. It is found by name on every draw, so a group that comes or
      goes as the piece changes (a part picked adds Shape) leaves the person in the group they opened, not the one now in
      its place. */
  const path: number[] = [];
  for (let list = root, d = 0; d < openNames.length; d++) {
    const i = list.findIndex((n) => n.label === openNames[d]);
    if (i < 0) break;
    path.push(i);
    list = childrenOf(list[i]!);
  }
  const namesOf = (p: number[]): string[] => {
    const out: string[] = [];
    for (let list = root, d = 0; d < p.length; d++) { const n = list[p[d]!]; if (!n) break; out.push(n.label); list = childrenOf(n); }
    return out;
  };
  const setPath = (next: number[] | ((p: number[]) => number[])) => setOpenNames(namesOf(typeof next === "function" ? next(path) : next));
  /* Pointing acts a moment after the mouse came to rest: on the menu as it is by then. */
  const { pointed, real, stop } = usePointing();
  const goto = useRef(setPath);
  goto.current = setPath;
  /** Pointing at anything that is not a group puts away what is open beside its list. */
  const past = (d: number) => pointed(path.length > d, () => { if (openNames.length > d) goto.current((p) => p.slice(0, d)); });
  /** Entries and groups by pin id, with how to reach each. */
  const entries = new Map<string, BoardMenuEntry>();
  const groupPaths = new Map<string, number[]>();
  const walk = (list: MenuNode[], parent: string | null, at: number[]) => list.forEach((it, i) => {
    const here = [...at, i];
    if (opens(it) && it.label !== ALL && !groupPaths.has(it.label)) groupPaths.set(it.label, here);
    if ("folder" in it || "items" in it) walk(childrenOf(it), it.label === ALL ? null : it.label, here);
    else if (!("controls" in it) && it !== askRow && it !== reset) entries.set(parent ? `${parent} › ${it.label}` : it.label, it);
  });
  walk(root, null, []);
  const nodeAt = (p: number[]): MenuNode | null => { let list = root, node: MenuNode | null = null; for (const i of p) { node = list[i] ?? null; if (!node) return null; list = childrenOf(node); } return node; };

  const rows = (sel: string) => [...(box.current?.querySelectorAll<HTMLElement>(sel) ?? [])];
  const MAIN = ".pa-board-menu-icons > button, .pa-board-menu-main > button:not(:disabled)";
  const panelRows = (d: number) => (d === 0 ? MAIN : `.pa-board-menu-sub[data-depth="${d}"] > button:not(:disabled)`);
  const step = (sel: string, dir: number) => {
    const all = rows(sel);
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + dir + all.length) % all.length]!.focus();
  };
  /** Put the keys in the level just opened; docked, on the menu itself, since a field would bring the keyboard up. */
  const land = (d: number) => requestAnimationFrame(() => {
    if (docked) box.current?.focus({ preventScroll: true });
    else rows(FOCUSABLE.split(", ").map((s) => `.pa-board-menu-sub[data-depth="${d}"] ${s}`).join(", "))[0]?.focus();
  });
  /** Open the row `i` at level `d`, and put the keys in what it opened. */
  const into = (d: number, i: number) => {
    if (d === 0) jumped.current = 0;
    setPath((p) => [...p.slice(0, d), i]);
    land(d + 1);
  };
  /** The level an icon or a find went straight to: Back from there is back to the icons, not to lists the person never opened. */
  const jumped = useRef(0);
  /** Open the path to a group (a pinned group's icon, a find). */
  const openPath = (p: number[]) => {
    jumped.current = p.length;
    setPath(p);
    land(p.length);
  };
  const back = (d: number) => {
    const i = path[d - 1];
    setPath((p) => p.slice(0, d - 1));
    if (i !== undefined) requestAnimationFrame(() => rows(d - 1 === 0 ? ".pa-board-menu-main > button" : `.pa-board-menu-sub[data-depth="${d - 1}"] > button`)[i]?.focus());
  };
  const depthOf = (t: HTMLElement) => (t === box.current ? path.length : Number(t.closest<HTMLElement>(".pa-board-menu-sub")?.dataset.depth ?? 0));
  const key = (e: ReactKeyboardEvent) => {
    stop();
    // The row in the keys is the one that is lit: not the one the mouse was left on as well (styles/18-panacea.css).
    if (/^(Arrow|Home|End)/.test(e.key)) box.current?.setAttribute("data-keys", "");
    const target = e.target as HTMLElement;
    const d = depthOf(target);
    // A piece's controls keep their own keys (a slider's arrows): only Escape leaves them.
    const inControls = !!target.closest(".pa-board-menu-controls");
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (d > 0) back(d); else onClose(); }
    else if (inControls) return;
    else if (target.closest(".pa-board-menu-ask")) {
      // While something is typed, up and down move through what it found (Enter runs it); with nothing typed, down goes into
      // the menu. Every other key is the field's own.
      if (question.trim() && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        const n = topMatches(question.trim(), pool, most).length + 2;
        setHit((h) => (Math.min(h, n - 1) + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
      } else if (e.key === "ArrowDown") { e.preventDefault(); rows(MAIN)[0]?.focus(); }
      return;
    }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (d === 0) {
        setPath([]);
        const first = rows(MAIN)[0];
        if (ask && e.key === "ArrowUp" && document.activeElement === first) { box.current?.querySelector<HTMLElement>(".pa-board-menu-ask input")?.focus(); return; }
      } else setPath((p) => p.slice(0, d));
      step(panelRows(d), e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Home" || e.key === "End") { e.preventDefault(); rows(panelRows(d)).at(e.key === "Home" ? 0 : -1)?.focus(); }
    else if (e.key === "ArrowLeft" && d > 0) { e.preventDefault(); back(d); }
    else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && target.closest(".pa-board-menu-icons")) {
      e.preventDefault();
      step(".pa-board-menu-icons > button", e.key === "ArrowRight" ? 1 : -1);
    } else if (ask && d === 0 && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey && !e.nativeEvent.isComposing) {
      // Any other letter goes into Ask Autora, so the menu can be typed into from anywhere in its first list.
      e.preventDefault();
      setQuestion((q) => q + e.key); setHit(0);
      focusAsk();
    }
  };
  const run = (act: () => void) => { onClose(); act(); };
  /** Run an entry and count it, so what the person uses most earns a slot among the icons (S-M2a). */
  const runCounted = (id: string, act: () => void) => { noteUse(pinKind, id); run(act); };
  const runEntry = (id: string, e: BoardMenuEntry) => (e === askRow ? e.act() : e === reset ? run(e.act) : runCounted(id, e.act));

  // The row of icons (S-M2a): pins first, in their places; then the kind's own icons (its defaults); then what is used often.
  const pinnedIcons: Array<BoardMenuIcon & { pin: string }> = pinned.flatMap((id): Array<BoardMenuIcon & { pin: string }> => {
    if (id.startsWith("group:")) {
      const p = groupPaths.get(id.slice(6));
      const g = p && nodeAt(p);
      return p && g ? [{ label: g.label, icon: g.icon ?? <IconPin />, noPicture: !g.icon, act: () => openPath(p), why: "Pinned", pin: id, opens: "\u0000group" }] : [];
    }
    const e = entries.get(id);
    if (e) return e.off ? [] : [{ label: e.label, icon: e.icon ?? <IconPin />, noPicture: !e.icon, act: e.act, keys: e.keys, why: "Pinned", pin: id }];
    const own = icons?.find((it) => it.label === id);
    return own ? [{ ...own, why: "Pinned", pin: id }] : [];
  });
  /** An icon's pin id: the entry of the same name if the menu has one, else its own label. */
  const pinOf = (lbl: string) => [...entries].find(([, e]) => e.label === lbl)?.[0] ?? lbl;
  const used = pinKind && piece ? readUsed(pinKind) : {};
  const usedIcons: BoardMenuIcon[] = Object.entries(used)
    .filter(([id, n]) => n >= USED_OFTEN && !pinned.includes(id) && entries.has(id) && !entries.get(id)!.off)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => { const e = entries.get(id)!; return { label: e.label, icon: e.icon ?? <IconPin />, noPicture: !e.icon, act: () => runCounted(id, e.act), keys: e.keys, why: "Used often", pin: id }; });
  const row: Array<BoardMenuIcon & { pin?: string }> = pinKind
    ? [...pinnedIcons, ...(icons ?? []).map((it) => ({ ...it, keys: it.keys ?? [...entries.values()].find((e) => e.label === it.label)?.keys, pin: pinOf(it.label) })), ...usedIcons]
      .filter((it, i, all) => all.findIndex((x) => x.label === it.label) === i)
      .slice(0, MAX_ICONS)
    : (icons ?? []).slice(0, MAX_ICONS);
  const pinKey = (id: string) => (e: ReactKeyboardEvent) => {
    if (pinKind && (e.key === "p" || e.key === "P") && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); togglePin(id); }
  };
  const pinMark = (id: string) => pinKind ? (
    <i className={`pa-board-menu-pin${pinned.includes(id) ? " is-on" : ""}`} title={pinned.includes(id) ? "Unpin (P)" : "Pin to the top (P)"}
      onClick={(e) => { e.stopPropagation(); togglePin(id); }}><IconPin size={13} /></i>
  ) : null;
  const iconAct = (it: BarIcon) => () => {
    if (it.opens === "\u0000group") { it.act(); return; }
    const p = it.opens ? groupPaths.get(it.opens) : undefined;
    if (p) { it.act(); openPath(p); } else if (docked && live) { noteUse(pinKind, it.pin ?? it.label); it.act(); }
    else run(it.act);
  };

  const send = (show = false) => { const q = question.trim(); if (!q || !ask) return; hunts.used(); onClose(); ask(show ? showMe(q) : q); };
  // Ask Autora is also the menu's search (S-M9): every entry, group and icon it has, the best three for what is typed.
  const pool: Hit[] = [];
  const gather = (list: MenuNode[], parent: string | null, at: number[]) => list.forEach((it, i) => {
    const here = [...at, i];
    if ("folder" in it && it.label === ALL) gather(it.folder, null, here);
    else if ("items" in it || "folder" in it) { pool.push({ label: it.label, icon: it.icon, run: () => { setQuestion(""); openPath(here); } }); gather(childrenOf(it), it.label, here); }
    else if ("controls" in it) pool.push({ label: it.label, icon: it.icon, run: () => { setQuestion(""); openPath(here); } });
    else if (it !== askRow && it !== reset && !it.off) pool.push({ label: it.label, group: parent ?? undefined, icon: it.icon, keys: it.keys, run: () => runCounted(parent ? `${parent} › ${it.label}` : it.label, it.act) });
  });
  gather(root, null, []);
  // An icon that is also an entry is found once, as the entry, which has the icon's picture if it has none of its own.
  for (const it of row) { const same = pool.find((h) => h.label === it.label); if (same) same.icon ??= it.icon; else pool.push({ label: it.label, icon: it.icon, keys: it.keys, run: iconAct(it) }); }
  const typed = question.trim();
  const hits = typed ? topMatches(typed, pool, most) : [];
  // The row picked by the arrows: a tool, or past the last one, Ask Autora itself.
  const picked = Math.min(hit, hits.length + 1);
  const choose = () => { const h = hits[picked]; if (h) h.run(); else send(picked > hits.length); };

  /** One row of a list at level `d`: a group that opens, or an entry that runs. */
  const rowOf = (it: MenuNode, i: number, d: number, parent: string | null, list: MenuNode[]) => {
    const open = path[d] === i;
    // In a list with icons a row without one keeps their column, so every name starts at the same place.
        const icon = it.icon ? sized(it.icon, 15) : list.some((n) => n.icon) ? <i className="pa-board-menu-slot" aria-hidden="true" /> : null;
    const prev = list[i - 1];
    const heading = "act" in it && it.heading && !(prev && "act" in prev && prev.heading === it.heading)
      ? <h5 key={`h:${it.heading}`} className="pa-board-menu-h" role="presentation">{it.heading}</h5> : null;
    const sep = "act" in it && it.sep && i > 0 ? <div key={`s:${it.label}`} className="pa-board-menu-sep" role="separator" /> : null;
    if (opens(it)) {
      const gpin = it.label === ALL ? null : `group:${it.label}`;
      return [
        <button key={`${i}:${it.label}`} type="button" role="menuitem" aria-haspopup={"controls" in it ? "dialog" : "menu"} aria-expanded={open}
          className={open ? "is-open" : undefined}
          // Pointing opens a group beside the list; on a narrow screen, where it opens over the list, only a press does.
          {...pointed(path.length > d, () => { if (!narrow.current && openNames[d] !== it.label) goto.current((p) => [...p.slice(0, d), i]); })}
          onClick={() => into(d, i)}
          onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); into(d, i); } else if (gpin) pinKey(gpin)(e); }}>
          {icon}<span>{it.label}</span>{gpin && pinMark(gpin)}<IconChevron size={15} />
        </button>,
      ];
    }
    const id = parent ? `${parent} › ${it.label}` : it.label;
    const plain = it === askRow || it === reset;
    return [sep, heading,
      // Two entries may have one name (videos never given one): keyed by it alone, one stayed on in the next group opened.
      <button key={`${i}:${it.label}`} type="button" role={it.on !== undefined ? "menuitemcheckbox" : "menuitem"} aria-checked={it.on} disabled={it.off}
        className={it.off ? "is-off" : undefined}
        {...past(d)} onClick={() => (pinning && !plain ? togglePin(id) : runEntry(id, it))}
        onKeyDown={plain ? undefined : pinKey(id)}>
        {icon}<span>{it.label}</span>{it.on && <IconCheck size={14} />}{it.keys && <kbd>{keyLabel(it.keys)}</kbd>}{!plain && pinMark(id)}
      </button>,
    ];
  };

  const pull = pullToClose(onClose);

  const openNode = docked && path.length ? nodeAt(path) : null;
  const flow = docked && path.length === 1 ? settingsAfter(root, path[0]!) : [];
  const own = openNode && "controls" in openNode ? openNode.sections ?? flow.map((n) => n.label) : [];
  const tabs = own.length > 1 ? own : null;
  // The levels open now, each beside the last.
  const panels: ReactNode[] = [];
  let list: MenuNode[] = root;
  for (let d = 0; d < path.length; d++) {
    const node: MenuNode | undefined = list[path[d]!];
    if (!node || !opens(node)) break;
    const depth = d + 1;
    if ("controls" in node) {
      panels.push(
        <div key={`p${depth}`} data-depth={depth} className="pa-board-menu-list pa-board-menu-sub pa-board-menu-controls" role="dialog" aria-label={node.label} onScroll={(e) => edges(e.currentTarget)}>
          <h5 className="pa-board-menu-h">{node.label}</h5>
          {flow.length > 1 ? flow.map((n) => <section key={n.label} className="pa-menu-section" data-menu-section={n.label}><h6 className="pa-group-title">{n.label}</h6>{n.controls()}</section>) : node.controls()}
        </div>,
      );
      break;
    }
    const kids = childrenOf(node);
    const parent = node.label === ALL ? null : node.label;
    const after = docked && d === 0 ? groupsAfter(root, path[0]!).map((g) => <Fragment key={`g:${g.label}`}><h5 className="pa-board-menu-h" role="presentation">{g.label}</h5>{g.items.flatMap((it, i) => rowOf(it, i, depth, g.label, g.items))}</Fragment>) : null;
    panels.push(
      <div key={`p${depth}`} data-depth={depth} className="pa-board-menu-list pa-board-menu-sub" role="menu" aria-label={node.label} onScroll={(e) => edges(e.currentTarget)}>
        {kids.flatMap((it, i) => rowOf(it, i, depth, parent, kids))}
        {after}
      </div>,
    );
    list = kids;
  }

  /* Ask Autora is at the top of every menu: type, press Enter, and it is said in the chat. What was typed finds the tools whose names
     fit, each to click; the last row always sends it to Autora (S-M9). */
  const found = typed ? <Found hits={hits} typed={typed} picked={picked} point={(i) => { if (real()) setHit(i); }} send={send} /> : null;
  const askForm = ask && (
    <form className="pa-board-menu-ask" onSubmit={(e) => { e.preventDefault(); choose(); }}>
      <input className="pa-input" value={question} placeholder={docked ? "Find a tool…" : "Type a command, or ask Autora…"} aria-label={docked ? "Find a tool" : "Ask Autora"}
        aria-controls={typed ? "pa-board-menu-hits" : undefined} aria-autocomplete="list"
        aria-activedescendant={typed ? `pa-board-menu-hit-${picked}` : undefined}
        {...past(0)} onChange={(e) => { setQuestion(e.target.value); setHit(0); }}
        onClick={askFocus} onBlur={() => setTyping(false)} />
      {!docked && found}
      {lost && !typed && <div className="pa-board-menu-hits"><button type="button" onClick={() => { onClose(); ask(showMe()); }}><IconHelp size={15} /><span>Show me how…</span></button></div>}
    </form>
  );
  const toSection = (name: string) => box.current?.querySelector(`[data-menu-section="${CSS.escape(name)}"]`)?.scrollIntoView({ block: "start" });

  /* On a phone the first level is a bar (S-F2b): seven tools for what is picked, More, and the way out. A menu with no icons of its own has its entries there. */
  const barred = docked && !openNode && !more;
  const bar = docked ? barFor(row, root.filter((n) => n !== reset), (i) => openPath([i])) : [];
  /** An icon that no group has an entry for is a row under More, unless the bar has it. */
  const extra = docked && more ? row.filter((it) => !bar.includes(it) && !it.opens && ![...entries.values()].some((e) => e.label === it.label)) : [];
  /** Docked, a menu of a few groups and no icons (the canvas's) shows what is in them at once (S-F2b). */
  const inline = docked && !row.length && root.length <= 7;
  const iconButton = (it: BarIcon) => (
    <button key={it.label} type="button" role="menuitem" data-icon={it.label} aria-label={it.label} aria-description={it.why || undefined}
      title={`${it.label}${it.why ? ` (${it.why})` : ""}${it.keys ? ` · ${keyLabel(it.keys)}` : ""}`}
      aria-pressed={it.on === undefined ? undefined : it.on}
      className={`${it.on ? "is-on" : ""}${it.why === "Pinned" ? " is-pinned" : it.why === "Used often" ? " is-used" : ""}`.trim() || undefined}
      // A right-click or P on a quick icon pins it in its place, or unpins it and gives the slot back (S-M5).
      onContextMenu={pinKind && it.pin ? (e) => { e.preventDefault(); e.stopPropagation(); togglePin(it.pin!); } : undefined}
      onKeyDown={pinKind && it.pin ? pinKey(it.pin) : undefined}
      {...past(0)}
      onClick={iconAct(it)}>{docked && it.noPicture ? <span>{it.label}</span> : sized(it.icon, docked ? 22 : 16)}</button>
  );

  const drawn = (
    <div ref={box} className={`pa-board-menu pa-chrome${docked ? " is-docked" : ""}${barred ? " is-bar" : ""}${live ? " is-live" : ""}${pinning ? " is-pinning" : ""}`} tabIndex={docked ? -1 : undefined}
      style={docked ? dock ?? { visibility: "hidden" } : { left: from.x + where.x, top: from.y + where.y }} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}
      onClickCapture={(e) => { if (isUse(e.target)) hunts.used(); stop(); }} onInputCapture={(e) => { if (isUse(e.target)) hunts.used(); }} onPointerMoveCapture={() => { if (real()) box.current?.removeAttribute("data-keys"); }}>
      {/* Where it is about: a dot at the point a right-click fell on, moved back inside the board from an edge. */}
      {docked && !barred && (
        <div className="pa-board-menu-head" onPointerDown={pull}>
          {openNode ? <DockHead title={openNode.label} sections={tabs} pinning={pinKind && !("controls" in openNode) ? pinning : null} onPinning={() => setPinning((on) => !on)}
            onSection={toSection} onBack={() => { setPinning(false); if (path.length === jumped.current) { setPath([]); land(0); } else back(path.length); }} />
            : <><button type="button" className="is-back" aria-label="Back" onClick={() => { setQuestion(""); setMore(false); land(0); }}><IconChevron size={18} /></button>{askForm || <b>{label}</b>}</>}
          <button type="button" aria-label="Close the menu" onClick={onClose}><IconX size={18} /></button>
        </div>
      )}
      {at && !docked && <i className="pa-board-menu-at" style={{ left: Math.max(8, Math.min(at.x, x)) - where.x, top: Math.max(8, Math.min(at.y, y)) - where.y }} aria-hidden="true" />}
      <div className="pa-board-menu-list" data-root role="menu" aria-label={label} onScroll={(e) => edges(e.currentTarget)}>
        {!docked && askForm}
        {barred && (
          <Bar icons={bar.map(iconButton)} onPull={pull} onMore={() => { setMore(true); land(0); }} onClose={onClose} />
        )}
        {docked && found}
        {row.length > 0 && !docked && (
          <div className="pa-board-menu-icons" role="group" aria-label="Quick icons">
            {row.map(iconButton)}
          </div>
        )}
        {!(docked && found) && !barred && (
          <div className={`pa-board-menu-main${inline ? " is-inline" : ""}`}>
            {extra.map((it) => <button key={`x:${it.label}`} type="button" role="menuitem" onClick={iconAct(it)}>{sized(it.icon, 15)}<span>{it.label}</span></button>)}
            {root.flatMap((it, i) => (inline && "items" in it ? [] : rowOf(it, i, 0, null, root)))}
            {inline && root.map((g) => "items" in g && <Fragment key={g.label}>{!g.items[0]?.heading && <h5 className="pa-board-menu-h" role="presentation">{g.label}</h5>}{g.items.flatMap((it, i) => rowOf(it, i, 1, g.label, g.items))}</Fragment>)}
          </div>
        )}
      </div>
      {panels}
    </div>
  );
  // Placed on the window, so nothing it is drawn in may scale, move or clip it.
  return docked ? createPortal(drawn, document.body) : drawn;
}
