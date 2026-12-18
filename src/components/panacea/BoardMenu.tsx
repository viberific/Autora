import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { closeOnResize, menuTop, roomLeft } from "../../lib/panacea/menuResize";
import { keepAndShare } from "../../lib/frameStore";

/** `keys`: the entry's shortcut, shown beside it (S-S4): "Ctrl+Z", "F2". `heading`: in a group's list, the small heading
    the entry sits under (New's Write, Media, Build, Think & data, S-C3a); shown once, above the first entry that has it. */
type Entry = { label: string; icon?: ReactNode; act: () => void; keys?: string; heading?: string };

/** One thing the menu can do, a group of them that opens beside it, or a group of a piece's own controls. */
export type BoardMenuItem =
  | Entry
  | { label: string; icon?: ReactNode; items: Entry[] }
  /** A piece's settings: its real controls, drawn beside the list and used there; the menu stays open while they are. */
  | { label: string; icon?: ReactNode; controls: () => ReactNode };

/** One of the icons along a piece menu's top: what is most likely wanted on this piece now (docs/PANACEA-SPEC.md, S-M2). */
export interface BoardMenuIcon { label: string; icon: ReactNode; act: () => void; on?: boolean;
  /** Why it is in the row now (S-M2b), said on hover: "Pinned", "For a photo", "Always here". */
  why?: string;
  /** The label of one of the menu's control groups: the icon opens those controls beside the list instead of closing the
      menu (3D's Material opens Surface). Its `act` still runs first, to say which part of the group it is for. */
  opens?: string }

/** Where a kind of menu keeps its pins (S-M5, NA-5): per kind of menu, kept with the editors' frames' items (frameStore.ts),
    so a reload keeps them and, kept on the server too, another browser of the person's starts with them (MN-2). */
const pinItem = (kind: string) => `autora-board-pins-${kind.replace(/[^\w.-]/g, "-").slice(0, 60)}`;
/** Where they were kept before, in this browser only: still read, so nobody's pins go missing. */
const oldPinStore = (kind: string) => `autora:board-menu-pins:${kind}`;
function readPins(kind: string | undefined): string[] {
  if (!kind) return [];
  try {
    const got = JSON.parse(localStorage.getItem(`autora-frame:${pinItem(kind)}`) ?? localStorage.getItem(oldPinStore(kind)) ?? "[]") as unknown;
    return Array.isArray(got) ? got.filter((x): x is string => typeof x === "string").slice(0, MAX_ICONS) : [];
  } catch {
    return [];
  }
}
/** The icons along the top: six at most, pins first (S-M2a). */
const MAX_ICONS = 6;
const PinGlyph = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M12 16v5" /><path d="M8.5 3h7l-1 6 3.5 3.5h-12L9.5 9z" />
  </svg>
);

const opens = (it: BoardMenuItem) => "items" in it || "controls" in it;
const FOCUSABLE = "button:not(:disabled), input, [tabindex]:not([tabindex='-1'])";

/**
 * The board's menu, and a piece's: one short vertical list, a group opening beside it, the same shape as the right-click
 * menu in the Office windows (docs/TOOL-RAIL.md, M1). A piece's menu (a photo, a table, a board) also has its row of icons
 * on top, under Ask Autora's field, and its settings groups (each opens the piece's real controls beside the list). Every menu
 * that is given `ask` has that field at its very top. A right-click puts it
 * at the pointer; a finger gets it from the "⋯" on what is picked, placed clear of it by the caller. The keys work it: up
 * and down, right into a group, left out of it, Enter, Escape. It goes on a click elsewhere, a wheel, or the board moving
 * under it.
 */
export function BoardMenu({ x, y, at, items, onClose, label = "Board", icons, ask, pins: pinKind }: {
  x: number; y: number; at?: { x: number; y: number }; items: BoardMenuItem[]; onClose: () => void;
  label?: string;
  icons?: BoardMenuIcon[];
  /** Which kind of menu this is, for its pins (S-M5): "photo", "table", "board". Without it nothing pins. */
  pins?: string;
  /** "Ask Autora about this": the words go to the chat. */
  ask?: (text: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [question, setQuestion] = useState("");
  const [pinned, setPinned] = useState<string[]>(() => readPins(pinKind));
  const savePins = (next: string[]) => {
    setPinned(next);
    if (!pinKind) return;
    keepAndShare(pinItem(pinKind), JSON.stringify(next));
  };
  /** Pin or unpin an entry (by "Group › Entry", or its own label at the top level); the oldest pin goes past six. */
  const togglePin = (id: string) => {
    if (!pinKind) return;
    savePins(pinned.includes(id) ? pinned.filter((p) => p !== id) : [...pinned, id].slice(-MAX_ICONS));
  };
  const [where, setWhere] = useState({ x, y });
  const [subSide, setSubSide] = useState<"right" | "left" | "over">("right");
  const [subTop, setSubTop] = useState(0);
  // A phone's keyboard coming up or the page scrolling under it: placed again in what is left (S-F2, MN-11).
  const [view, setView] = useState(0);
  /** The Ask Autora box being typed in on a touch screen: the keyboard is up, so the menu sits in the middle of what is left. */
  const [typing, setTyping] = useState(false);
  const askFocus = () => {
    let coarse = false;
    try { coarse = window.matchMedia("(pointer: coarse)").matches; } catch { /* a desktop */ }
    if (!coarse) return;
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
  // The open group's entries start level with its row, kept inside the board.
  useLayoutEffect(() => {
    if (open === null) return;
    const row = box.current?.querySelectorAll<HTMLElement>(".pa-board-menu-main > button")[open];
    const sub = box.current?.querySelector<HTMLElement>(".pa-board-menu-sub");
    const host = box.current?.offsetParent;
    let top = (row?.offsetTop ?? 0) - 4;
    if (sub && host instanceof HTMLElement && box.current) top = Math.max(-box.current.offsetTop + 8, Math.min(top, host.clientHeight - box.current.offsetTop - sub.offsetHeight - 8));
    setSubTop(top);
  }, [open]);
  // At the pointer, kept inside the board: moved in from an edge, and a group opens on the side there is room.
  useLayoutEffect(() => {
    const el = box.current;
    const host = el?.offsetParent;
    if (!el || !(host instanceof HTMLElement)) return;
    const w = el.offsetWidth, h = el.offsetHeight, hw = host.clientWidth, hh = host.clientHeight;
    const wide = items.some((it) => "controls" in it) ? 300 : w;
    // Kept inside what the keyboard leaves, not under it (S-F2, MN-11).
    const room = roomLeft({ top: host.getBoundingClientRect().top, height: hh }, window.visualViewport);
    const cx = Math.max(8, Math.min(x, hw - w - 8));
    setWhere({ x: cx, y: menuTop(y, h, room, typing) });
    // Beside it where there is room; on a narrow screen (a phone) with room on neither side, over it, so it is never off the edge.
    setSubSide(cx + w + 4 + wide + 8 <= hw ? "right" : cx - 4 - wide >= 8 ? "left" : "over");
  }, [x, y, items, view, typing]);
  // Set up once: an owner that draws often (Music, every frame it plays) must not move the caret back or re-arm these each time.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const close = () => closeRef.current();
    // The caret waits in Ask Autora when the menu has it, so typing goes straight there; the down key reaches the entries.
    box.current?.querySelector<HTMLElement>(".pa-board-menu-ask input, .pa-board-menu-main > button")?.focus({ preventScroll: true });
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("wheel", away, { capture: true, passive: true });
    // The board itself can move under it (a pan, the camera): it is never left behind pointing at nothing.
    // Only what holds the menu: the chat beside it scrolling as a reply arrives leaves it open.
    const moved = (e: Event) => { const t = e.target; if (t instanceof Node && box.current && t.contains(box.current)) close(); };
    document.addEventListener("scroll", moved, { capture: true, passive: true });
    window.addEventListener("blur", close);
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
      window.removeEventListener("blur", close);
      unResize();
    };
  }, []);

  const rows = (sel: string) => [...(box.current?.querySelectorAll<HTMLElement>(sel) ?? [])];
  const MAIN = ".pa-board-menu-icons > button, .pa-board-menu-main > button";
  const step = (sel: string, d: number) => {
    const all = rows(sel);
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + d + all.length) % all.length]!.focus();
  };
  const back = () => { const i = open; setOpen(null); if (i !== null) rows(".pa-board-menu-main > button")[i]?.focus(); };
  // Each of FOCUSABLE's selectors is scoped to the open group: unscoped, "input" would match Ask Autora's field above it.
  const into = (i: number) => { setOpen(i); requestAnimationFrame(() => rows(FOCUSABLE.split(", ").map((s) => `.pa-board-menu-sub ${s}`).join(", "))[0]?.focus()); };
  const key = (e: ReactKeyboardEvent) => {
    const target = e.target as HTMLElement;
    const inSub = !!target.closest(".pa-board-menu-sub");
    // A piece's controls keep their own keys (a slider's arrows): only Escape leaves them.
    const inControls = !!target.closest(".pa-board-menu-controls");
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (inSub) back(); else onClose(); }
    else if (inControls) return;
    else if (target.closest(".pa-board-menu-ask")) {
      // Down from the field goes into the menu; every other key is the field's own.
      if (e.key === "ArrowDown") { e.preventDefault(); rows(MAIN)[0]?.focus(); }
      return;
    }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!inSub) setOpen(null);
      const first = rows(MAIN)[0];
      if (!inSub && ask && e.key === "ArrowUp" && document.activeElement === first) { box.current?.querySelector<HTMLElement>(".pa-board-menu-ask input")?.focus(); return; }
      step(inSub ? ".pa-board-menu-sub > button" : MAIN, e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "ArrowLeft" && inSub) { e.preventDefault(); back(); }
    else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && target.closest(".pa-board-menu-icons")) {
      e.preventDefault();
      step(".pa-board-menu-icons > button", e.key === "ArrowRight" ? 1 : -1);
    }
  };
  const run = (act: () => void) => { onClose(); act(); };
  // Every entry the menu has, by its pin id, so a pinned one can sit in the row of icons (S-M5).
  const entries = new Map<string, Entry>();
  for (const it of items) {
    if ("items" in it) for (const e of it.items) entries.set(`${it.label} › ${e.label}`, e);
    else if (!("controls" in it)) entries.set(it.label, it);
  }
  const pinnedIcons: BoardMenuIcon[] = pinned.flatMap((id) => {
    const e = entries.get(id);
    return e ? [{ label: e.label, icon: e.icon ?? <PinGlyph />, act: e.act, why: "Pinned" }] : [];
  });
  const row = pinKind
    ? [...pinnedIcons, ...(icons ?? []).filter((it) => !pinnedIcons.some((p) => p.label === it.label))].slice(0, MAX_ICONS)
    : icons ?? [];
  const pinKey = (id: string) => (e: ReactKeyboardEvent) => {
    if (pinKind && (e.key === "p" || e.key === "P") && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); togglePin(id); }
  };
  const pinMark = (id: string) => pinKind ? (
    <i className={`pa-board-menu-pin${pinned.includes(id) ? " is-on" : ""}`} title={pinned.includes(id) ? "Unpin (P)" : "Pin to the top (P)"}
      onClick={(e) => { e.stopPropagation(); togglePin(id); }}><PinGlyph /></i>
  ) : null;
  const mainItems: BoardMenuItem[] = pinKind && pinned.length ? [...items, { label: "Reset pins", act: () => savePins([]) }] : items;
  // The open group is the one by that name: a menu redrawn while it is open (a frame's controls changing what applies) can
  // gain or lose rows above it, and the same group stays open.
  const rowsKey = mainItems.map((it) => it.label).join("\n");
  const seen = useRef({ rowsKey, label: null as string | null });
  const itemsNow = useRef(mainItems);
  itemsNow.current = mainItems;
  useLayoutEffect(() => {
    const mainItems = itemsNow.current;
    const was = seen.current;
    if (rowsKey !== was.rowsKey && open !== null && was.label !== null && mainItems[open]?.label !== was.label) {
      const i = mainItems.findIndex((it) => it.label === was.label);
      seen.current = { rowsKey, label: i >= 0 ? was.label : null };
      setOpen(i >= 0 ? i : null);
      return;
    }
    seen.current = { rowsKey, label: open !== null ? mainItems[open]?.label ?? null : null };
  }, [rowsKey, open]);
  const sub = open !== null ? mainItems[open] : null;
  const send = () => { const q = question.trim(); if (!q || !ask) return; onClose(); ask(q); };

  return (
    <div ref={box} className="pa-board-menu pa-chrome" style={{ left: where.x, top: where.y }} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}>
      {/* Where it is about: a dot at the point a right-click fell on, moved back inside the board from an edge. */}
      {at && <i className="pa-board-menu-at" style={{ left: Math.max(8, Math.min(at.x, x)), top: Math.max(8, Math.min(at.y, y)) }} aria-hidden="true" />}
      <div className="pa-board-menu-list" role="menu" aria-label={label}>
        {/* Ask Autora is at the top of every menu: type, press Enter, and it is said in the chat. */}
        {ask && (
          <form className="pa-board-menu-ask" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input className="pa-input" value={question} placeholder="Ask Autora…" aria-label="Ask Autora"
              onPointerEnter={() => setOpen(null)} onChange={(e) => setQuestion(e.target.value)}
              onClick={askFocus} onBlur={() => setTyping(false)} />
          </form>
        )}
        {row.length > 0 && (
          <div className="pa-board-menu-icons" role="group" aria-label="Most used">
            {row.map((it) => (
              <button key={it.label} type="button" role="menuitem" aria-label={it.label} title={it.why ? `${it.label} (${it.why})` : it.label}
                aria-pressed={it.on === undefined ? undefined : it.on} className={it.on ? "is-on" : undefined}
                onPointerEnter={() => { if (!it.opens) setOpen(null); }}
                onClick={() => { const i = it.opens ? mainItems.findIndex((m) => m.label === it.opens && "controls" in m) : -1; if (i >= 0) { it.act(); into(i); } else run(it.act); }}>{it.icon}</button>
            ))}
          </div>
        )}
        <div className="pa-board-menu-main">
          {mainItems.map((it, i) => opens(it) ? (
            <button
              key={it.label} type="button" role="menuitem" aria-haspopup={"controls" in it ? "dialog" : "menu"} aria-expanded={open === i}
              className={open === i ? "is-open" : undefined}
              onPointerEnter={() => setOpen(i)}
              onClick={() => into(i)}
              onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); into(i); } }}
            >
              {it.icon}<span>{it.label}</span><i aria-hidden="true">›</i>
            </button>
          ) : (
            <button key={it.label} type="button" role="menuitem" onPointerEnter={() => setOpen(null)} onClick={() => run((it as Entry).act)}
              onKeyDown={it.label === "Reset pins" ? undefined : pinKey(it.label)}>
              {it.icon}<span>{it.label}</span>{(it as Entry).keys && <kbd>{(it as Entry).keys}</kbd>}{it.label !== "Reset pins" && pinMark(it.label)}
            </button>
          ))}
        </div>
      </div>
      {sub && "items" in sub && (
        <div className={`pa-board-menu-list pa-board-menu-sub is-${subSide}`} role="menu" aria-label={sub.label} style={{ top: subTop }}>
          {sub.items.map((it, i) => [
            it.heading && it.heading !== sub.items[i - 1]?.heading ? <h5 key={`h:${it.heading}`} className="pa-board-menu-h" role="presentation">{it.heading}</h5> : null,
            <button key={it.label} type="button" role="menuitem" onClick={() => run(it.act)} onKeyDown={pinKey(`${sub.label} › ${it.label}`)}>
              {it.icon}<span>{it.label}</span>{it.keys && <kbd>{it.keys}</kbd>}{pinMark(`${sub.label} › ${it.label}`)}
            </button>,
          ])}
        </div>
      )}
      {sub && "controls" in sub && (
        <div className={`pa-board-menu-list pa-board-menu-sub pa-board-menu-controls is-${subSide}`} role="dialog" aria-label={sub.label} style={{ top: subTop }}>
          <h5 className="pa-board-menu-h">{sub.label}</h5>
          {sub.controls()}
        </div>
      )}
    </div>
  );
}
