import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useRaised } from "../lib/topLayer";
import { IconMoreH } from "./Icons";

/** How long a finger must rest on a message before its menu opens. */
const HOLD_MS = 500;
/** How far it may travel and still be a hold rather than a scroll. */
const HOLD_SLOP = 10;

interface ChatMenuEntry {
  label: string;
  icon: React.ReactNode;
  act: () => void;
  /** Already done (a face that is on, a reply already copied). */
  on?: boolean;
}

/**
 * The chat's own menu card: what a hold on a reply (or on what you said) opens. It floats over the conversation's sheet,
 * raised into the browser's top layer (lib/topLayer.ts) so no stacking order of the sheet can put it behind the messages,
 * and it never takes focus: the keyboard stays down until the person taps the blank.
 */
function ChatMenu({ x, y, label, entries, onClose }: { x: number; y: number; label: string; entries: ChatMenuEntry[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const { from } = useRaised(box);
  const [at, setAt] = useState({ x, y });
  const close = useRef(onClose);
  close.current = onClose;
  // Kept on the screen: the card is as tall as its entries, and a hold near the bottom or the right edge would run off it.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const width = el.offsetWidth, height = el.offsetHeight;
    const room = window.visualViewport?.width ?? window.innerWidth;
    const tall = window.visualViewport?.height ?? window.innerHeight;
    setAt({ x: Math.max(8, Math.min(x, room - width - 8)), y: Math.max(8, Math.min(y, tall - height - 8)) });
  }, [x, y, entries.length]);
  useEffect(() => {
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close.current(); };
    document.addEventListener("pointerdown", away, true);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close.current(); } };
    document.addEventListener("keydown", esc);
    const moved = (e: Event) => { const t = e.target; if (t instanceof Node && box.current && t.contains(box.current)) close.current(); };
    document.addEventListener("scroll", moved, { capture: true, passive: true });
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc);
      document.removeEventListener("scroll", moved, true);
    };
  }, []);
  return createPortal(
    <div ref={box} className="chat-menu pa-chrome" role="menu" aria-label={label}
      style={{ left: from.x + at.x, top: from.y + at.y }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}>
      {entries.map((it) => (
        <button key={it.label} type="button" role="menuitemcheckbox" aria-checked={it.on} className={`chat-menu-row${it.on ? " is-on" : ""}`}
          onClick={() => { close.current(); it.act(); }}>
          {it.icon}<span>{it.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}

/** The ⋯ a phone's row keeps when it has no room for a button each: what they did, as a menu under it. */
export function MoreMenu({ label, entries }: { label: string; entries: ChatMenuEntry[] }) {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button ref={button} type="button" className="btn icon ghost" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={!!at}
        onClick={() => { const r = button.current!.getBoundingClientRect(); setAt({ x: r.right - 200, y: r.bottom + 4 }); }}>
        <IconMoreH size={15} />
      </button>
      {at && <ChatMenu x={at.x} y={at.y} label={label} entries={entries} onClose={() => setAt(null)} />}
    </>
  );
}

/**
 * A finger held on one message: held still for HOLD_MS it opens the menu there, and the click that ends the hold is
 * swallowed so the press does not also open what it touched. Nothing here focuses anything: the keyboard stays down.
 *
 * Only the press is a React handler. The travel and the lift are native window listeners, added while a press is live and
 * taken away when it ends: a React pointermove on every message meant a synthetic event walked the whole thread on every
 * frame of a sheet drag, and that cost the drag frames (tests/ui-phone-sheet.test.ts).
 */
export function useHoldMenu(label: string, entries: () => ChatMenuEntry[]) {
  const [open, setOpen] = useState<{ x: number; y: number; entries: ChatMenuEntry[] } | null>(null);
  const press = useRef<{ x: number; y: number; timer: number; off: () => void } | null>(null);
  const held = useRef(false);
  const cancel = useCallback(() => {
    const p = press.current;
    if (!p) return;
    press.current = null;
    window.clearTimeout(p.timer);
    p.off();
  }, []);
  useEffect(() => cancel, [cancel]);
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    held.current = false;
    if (e.pointerType !== "touch" || e.button !== 0) return;
    const target = e.target as HTMLElement;
    // A control, a link or a field does its own thing: the menu is for the words and the blank around them.
    if (target.closest("button, a, input, textarea, select, [contenteditable], summary")) return;
    cancel();
    const { clientX: x, clientY: y } = e;
    const move = (ev: PointerEvent) => {
      const p = press.current;
      if (p && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > HOLD_SLOP) cancel();
    };
    const up = () => cancel();
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("pointercancel", up, { passive: true });
    const off = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    press.current = {
      x, y, off,
      timer: window.setTimeout(() => {
        const p = press.current;
        if (!p) return;
        press.current = null;
        p.off();
        held.current = true;
        setOpen({ x, y, entries: entries() });
      }, HOLD_MS),
    };
  };
  const onClickCapture = (e: ReactMouseEvent<HTMLElement>) => {
    // The menu is drawn from the message, so a press on one of its rows passes here too: that one is meant.
    if (!held.current || !e.currentTarget.contains(e.target as Node)) return;
    held.current = false;
    e.preventDefault();
    e.stopPropagation();
  };
  const onContextMenu = (e: { preventDefault: () => void }) => {
    if (press.current || held.current) e.preventDefault();
  };
  const node = open ? <ChatMenu x={open.x} y={open.y} label={label} entries={open.entries} onClose={() => setOpen(null)} /> : null;
  return { onPointerDown, onClickCapture, onContextMenu, node, isOpen: !!open };
}
