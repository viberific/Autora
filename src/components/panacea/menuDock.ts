import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { halfSheetTop } from "../../lib/frameCoordinates";
import { SHEET_MOVED, leaveSheet } from "./chatLayout";

/** Room kept between a docked menu and what is beside it: the margin a phone's sheet stands in. */
const GAP = 8;
/** The least a docked menu is worth: its head and the two rows of icons. */
const LEAST = 150;
/** While the keyboard is up, the menu's share of what is left between the header and its foot. The work has the rest. */
const SHARE = 0.55;
interface Edges { left: number; top: number; right: number; bottom: number }
interface DockBox { left: number; top: number; width: number; height: number }

/**
 * Where a menu docked on a phone stands (docs/PANACEA-SPEC.md, S-F2a): in the card of the app being used, along its foot, from side to side;
 * on the canvas, where there is no card, just over the conversation. It is as tall as what is in it, and the app's work ends where it starts
 * (`--menu-in-card`, styles/18-panacea.css). An open
 * conversation moves down for it: the menu starts where a half sheet does, so the work keeps its room, and `room` is the height that leaves
 * the sheet. Over a folded one, or with the keyboard up, the menu stands on what is left. While one of the menu's own fields is typed in,
 * the message box is of no use and the menu ends at the keyboard. On its side a phone has the conversation at the left; the canvas's menu is over that.
 */
function dockBox({ board, card, half, sheet, beside, folded, entry, lip, seen, content, typing, keyboard, sideways }: {
  board: Edges;
  /** The app that has the room; null on the canvas. */
  card: Edges | null;
  /** A half sheet's top edge on this board. */
  half: number;
  /** The conversation's sheet; null when there is none in sight. */
  sheet: Edges | null;
  /** It stands beside the work (a phone on its side, open). */
  beside: boolean;
  /** It is only a strip: folded, or nothing said yet. */
  folded: boolean;
  /** The message box, with what stands on it (the to-do list); null when there is none in sight. */
  entry: Edges | null;
  /** What the sheet needs over its message box at the least. */
  lip: number;
  /** What the keyboard leaves of the page. */
  seen: Edges;
  /** How tall the menu is with nothing in it cut off. */
  content: number;
  typing: boolean; keyboard: boolean; sideways: boolean;
}): DockBox & { room: number | null } {
  const ceiling = Math.max(seen.top, beside && sheet ? sheet.top : board.top) + GAP;
  if (sideways && !card) {
    const foot = (typing || !entry ? seen.bottom : Math.min(entry.top, seen.bottom)) - GAP;
    const left = (beside && sheet ? sheet.left : seen.left) + GAP;
    return { left, top: ceiling, width: beside && sheet ? sheet.right - sheet.left - GAP * 2 : Math.min(320, (seen.right - seen.left) * 0.42), height: Math.max(0, Math.min(content, foot - ceiling)), room: null };
  }
  // Beside the app the conversation has nothing to make way for.
  if (beside) sheet = null;
  const left = card?.left ?? sheet?.left ?? seen.left + GAP, right = card?.right ?? sheet?.right ?? seen.right - GAP;
  // The lowest the conversation can start: a strip where it is, an open one at its message box.
  const under = typing || !sheet ? Math.min(seen.bottom, card ? board.bottom : Infinity) : folded || !entry ? sheet.top : entry.top - lip;
  const foot = Math.min(under, seen.bottom) - GAP;
  const space = Math.max(0, foot - ceiling);
  const height = Math.min(content, space, Math.max(LEAST, keyboard || sideways ? space * SHARE : foot - half));
  const open = !!sheet && !folded && !typing;
  // In a card it starts where the card ended, so the work in it keeps its size.
  const top = open && !keyboard ? Math.min(card ? half - GAP : half, foot - height) : foot - height;
  // Typing in the menu's own field, an open conversation is as low as it goes, under the menu.
  return { left, top, width: right - left, height, room: open && sheet ? Math.round(sheet.bottom - top - height - GAP) : sheet && !folded ? 0 : null };
}

const FRAME_MENU = "autora:frame-menu";
/** The editor's own menu that is up, and how tall it is with nothing in it cut off, in the page's pixels. */
let inFrame: { frame: HTMLIFrameElement; tall: number } | null = null;
let stopWatching: (() => void) | null = null;

/** An editor's own menu, docked at the foot of its frame on a phone (src/frames/menu.ts), is up (and `tall`) or gone. It cannot be drawn
    outside the frame, so the frame of a maximised piece gets taller by it, and an open conversation moves down as it does for the page's own
    menu: the work in the frame keeps its room (`data-menu-foot` is where the frame's piece ends; lib/frameCoordinates.ts, phoneRoom). */
export function menuInFrame(frame: HTMLIFrameElement, up: boolean, tall: number): void {
  frame.toggleAttribute("data-menu-up", up);
  const k = frame.clientWidth ? frame.getBoundingClientRect().width / frame.clientWidth : 1;
  inFrame = up ? { frame, tall: tall > 0 ? tall * k : inFrame?.frame === frame ? inFrame.tall : 0 } : null;
  if (up && !stopWatching) {
    const again = () => { requestAnimationFrame(roomInFrame); };
    const watch = new ResizeObserver(again), vv = window.visualViewport;
    for (const it of document.querySelectorAll(".pa-board, .conversation-flow__entry")) watch.observe(it);
    vv?.addEventListener("resize", again);
    stopWatching = () => { watch.disconnect(); vv?.removeEventListener("resize", again); };
  } else if (!up) { stopWatching?.(); stopWatching = null; }
  if (!up) delete frame.dataset.menuFoot;
  roomInFrame();
  window.dispatchEvent(new CustomEvent<boolean>(FRAME_MENU, { detail: up }));
  window.dispatchEvent(new Event(SHEET_MOVED));
}

/** The conversation a maximised piece's own menu can move down: open, and under the piece. */
const underPiece = () => document.querySelector<HTMLElement>(".conversation-flow.is-sheet:not(.is-collapsed, .is-empty, .is-beside)");

function roomInFrame(): void {
  // A piece that went with its menu up takes the menu with it.
  if (inFrame && !inFrame.frame.isConnected) { inFrame = null; stopWatching?.(); stopWatching = null; }
  const board = document.querySelector<HTMLElement>(".pa-board"), sheet = underPiece(), entry = sheet?.querySelector(".conversation-flow__todos") ?? sheet?.querySelector(".conversation-flow__entry");
  if (!inFrame || !board || !sheet || !entry || !inFrame.frame.closest(".is-max")) { if (inFrame) delete inFrame.frame.dataset.menuFoot; leaveSheet(null); return; }
  if (!inFrame.tall) return;
  const at = board.getBoundingClientRect(), most = entry.getBoundingClientRect().top - lipOf(sheet);
  const foot = document.documentElement.hasAttribute("data-keyboard") ? most : Math.min(most, halfSheetTop(at) + inFrame.tall);
  inFrame.frame.dataset.menuFoot = String(Math.round(foot));
  leaveSheet(Math.round(sheet.getBoundingClientRect().bottom - foot));
  window.dispatchEvent(new Event(SHEET_MOVED));
}

/** Where such a menu has nothing to move down (a piece on the board, not maximised), an open conversation folds as it comes: the frame has
    its room then. It stays folded, as after any reach for the work (S-F7), so the work moves once and not at every menu. */
export function useChatUnderFrameMenu(on: boolean, folded: boolean, fold: (shut: boolean) => void): void {
  useEffect(() => {
    if (!on || folded) return;
    const heard = (e: Event) => { if ((e as CustomEvent<boolean>).detail && !document.querySelector(".is-max iframe[data-menu-up]")) fold(true); };
    window.addEventListener(FRAME_MENU, heard);
    return () => window.removeEventListener(FRAME_MENU, heard);
  }, [on, folded, fold]);
}

const same = (a: DockBox | null, b: DockBox) => !!a && (["left", "top", "width", "height"] as const).every((k) => Math.abs(a[k] - b[k]) < 0.5);

/** How tall a docked menu is with the level that shows at its full height: under its head, inside its border. */
function contentOf(menu: HTMLElement): number {
  const head = menu.querySelector<HTMLElement>(":scope > .pa-board-menu-head"), level = menu.querySelector<HTMLElement>(":scope > .pa-board-menu-list:last-child");
  return (head?.offsetHeight ?? 0) + (level?.scrollHeight ?? 0) + menu.offsetHeight - menu.clientHeight;
}

/** The sheet's own edge over its message box: its border, its column's padding and the gap in it. */
function lipOf(sheet: HTMLElement | null): number {
  const column = sheet?.querySelector(".conversation-flow__column"), look = column && getComputedStyle(column), px = (v?: string) => Number.parseFloat(v ?? "") || 0;
  return sheet ? sheet.clientTop + px(look?.paddingTop) + px(look?.rowGap) : 0;
}

/** Keeps a docked menu in its place as what is in it, the sheet, the message box and the keyboard change; has the conversation make way for it
    (leaveSheet); and tells the board, whose piece ends where the menu starts (lib/frameCoordinates.ts, phoneRoom). Null until it is placed,
    or when the menu is not docked. */
export function useMenuDock(on: boolean, menu: RefObject<HTMLElement | null>): DockBox | null {
  const [box, setBox] = useState<DockBox | null>(null);
  const again = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!on) return;
    let last: DockBox | null = null;
    const watch = new ResizeObserver(() => place());
    const place = () => {
      const board = document.querySelector<HTMLElement>(".pa-board"), el = menu.current;
      if (!board || !el) return;
      const sheet = document.querySelector<HTMLElement>(".conversation-flow.is-sheet");
      const entry = sheet?.querySelector<HTMLElement>(".conversation-flow__todos") ?? sheet?.querySelector<HTMLElement>(".conversation-flow__entry");
      const level = el.querySelector<HTMLElement>(":scope > .pa-board-menu-list:last-child");
      // What is in the level too: a list opened in its settings makes it taller with no other sign of it.
      for (const it of [board, sheet, entry, level, ...(level?.children ?? [])]) if (it) watch.observe(it);
      const typing = el.contains(document.activeElement) && !!document.activeElement?.matches("input, textarea");
      const keyboard = document.documentElement.hasAttribute("data-keyboard");
      const at = board.getBoundingClientRect(), said = entry?.getBoundingClientRect(), of = sheet?.getBoundingClientRect(), vv = window.visualViewport;
      const beside = !!sheet?.matches(".is-beside");
      // The app that has the room. One on the canvas beside others is no card to stand in.
      const card = board.querySelector(".pw-engine.is-max, .pa-surface.is-max")?.getBoundingClientRect() ?? null;
      el.classList.toggle("is-in-card", !!card);
      const where = {
        board: at, card, half: halfSheetTop(at), sheet: of && of.height > 0 ? of : null, beside, folded: !!sheet?.matches(".is-collapsed, .is-empty"),
        entry: said && said.height > 0 ? said : null, lip: lipOf(sheet),
        seen: { left: 0, right: window.innerWidth, top: vv?.offsetTop ?? 0, bottom: vv ? vv.offsetTop + vv.height : window.innerHeight },
        typing: typing && keyboard, keyboard, sideways: beside || at.width > at.height * 1.4,
      };
      // Its width first: how tall its content is follows from that.
      el.style.width = `${dockBox({ ...where, content: 0 }).width}px`;
      const { room, ...next } = dockBox({ ...where, content: contentOf(el) });
      leaveSheet(room);
      if (same(last, next)) return;
      last = next;
      setBox(next);
      if (card) document.documentElement.style.setProperty("--menu-in-card", `${next.height}px`); else document.documentElement.style.removeProperty("--menu-in-card");
      window.dispatchEvent(new Event(SHEET_MOVED));
      // The field being typed in stays in sight as the menu gets shorter.
      if (typing) requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: "nearest" }));
    };
    again.current = place;
    place();
    const vv = window.visualViewport, el = menu.current;
    // The keyboard's own mark on the page (lib/keyboard.ts) is made by the same events: read once it has been.
    const later = () => { requestAnimationFrame(place); };
    vv?.addEventListener("resize", later); vv?.addEventListener("scroll", later);
    el?.addEventListener("focusin", later); el?.addEventListener("focusout", later);
    window.addEventListener("resize", later); window.addEventListener(SHEET_MOVED, place);
    return () => {
      last = null;
      document.documentElement.style.removeProperty("--menu-in-card");
      again.current = null;
      watch.disconnect();
      vv?.removeEventListener("resize", later); vv?.removeEventListener("scroll", later);
      el?.removeEventListener("focusin", later); el?.removeEventListener("focusout", later);
      window.removeEventListener("resize", later); window.removeEventListener(SHEET_MOVED, place);
      leaveSheet(null);
      window.dispatchEvent(new Event(SHEET_MOVED));
    };
  }, [on, menu]);
  // Another level, a find, a group that came with a pick: as tall as that is.
  useLayoutEffect(() => { again.current?.(); });
  return box;
}
