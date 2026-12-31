import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { halfSheetTop } from "../../lib/frameCoordinates";
import { SHEET_MOVED } from "./chatLayout";

/** Room kept between a docked menu and what is beside it: the margin a phone's sheet stands in. */
const GAP = 8;
/** The least a docked menu is worth: its head and the two rows of icons. */
const LEAST = 150;
/** While the keyboard is up, the menu's share of what is left between the header and its foot. The work has the rest. */
const SHARE = 0.55;

interface Edges { left: number; top: number; right: number; bottom: number }
interface DockBox { left: number; top: number; width: number; height: number }

/**
 * Where a menu docked on a phone stands (docs/PANACEA-SPEC.md, S-F2a): over the conversation, from a half sheet's top down to the message
 * box, which stays in sight. With the keyboard up the message box is higher, and the menu goes up with it. While one of the menu's own
 * fields is typed in, the message box is of no use and the menu ends at the keyboard. On its side a phone has the conversation at the
 * left, and the menu over that.
 */
function dockBox({ board, half, sheet, entry, seen, typing, keyboard, sideways }: {
  board: Edges;
  /** A half sheet's top edge on this board. */
  half: number;
  /** The conversation, where it stands beside the work (a phone on its side, open). */
  sheet: Edges | null;
  /** The message box; null when there is none in sight. */
  entry: Edges | null;
  /** What the keyboard leaves of the page. */
  seen: Edges;
  typing: boolean; keyboard: boolean; sideways: boolean;
}): DockBox {
  const foot = (typing || !entry ? seen.bottom : Math.min(entry.top, seen.bottom)) - GAP;
  const ceiling = Math.max(seen.top, sheet?.top ?? board.top) + GAP;
  if (sideways) {
    const left = (sheet?.left ?? seen.left) + GAP;
    return { left, top: ceiling, width: sheet ? sheet.right - sheet.left - GAP * 2 : Math.min(320, (seen.right - seen.left) * 0.42), height: Math.max(0, foot - ceiling) };
  }
  const room = Math.max(0, foot - ceiling);
  const height = Math.min(room, Math.max(LEAST, keyboard ? room * SHARE : foot - half));
  const left = entry?.left ?? seen.left + GAP, right = entry?.right ?? seen.right - GAP;
  return { left, top: foot - height, width: right - left, height };
}

const FRAME_MENU = "autora:frame-menu";
/** An editor's own menu, docked at the foot of its frame on a phone (src/frames/menu.ts), is up or gone: while it is up the frame ends at the
    message box with the keyboard up too, so that menu rises with it (lib/frameCoordinates.ts, phoneRoom). */
export function menuInFrame(frame: HTMLIFrameElement, up: boolean): void {
  frame.toggleAttribute("data-menu-up", up);
  window.dispatchEvent(new CustomEvent<boolean>(FRAME_MENU, { detail: up }));
  window.dispatchEvent(new Event(SHEET_MOVED));
}

/** Such a menu folds an open conversation as it comes: the frame has its room then, and the menu stands where the conversation was. It
    stays folded, as after any reach for the work (S-F7), so the work moves once and not at every menu. */
export function useChatUnderFrameMenu(on: boolean, folded: boolean, fold: (shut: boolean) => void): void {
  useEffect(() => {
    if (!on || folded) return;
    const heard = (e: Event) => { if ((e as CustomEvent<boolean>).detail) fold(true); };
    window.addEventListener(FRAME_MENU, heard);
    return () => window.removeEventListener(FRAME_MENU, heard);
  }, [on, folded, fold]);
}

const same = (a: DockBox | null, b: DockBox) => !!a && (["left", "top", "width", "height"] as const).every((k) => Math.abs(a[k] - b[k]) < 0.5);

/** Keeps a docked menu in its place as the sheet, the message box and the keyboard move, and tells the board, whose piece ends where the
    menu starts (lib/frameCoordinates.ts, phoneRoom). Null until it is placed, or when the menu is not docked. */
export function useMenuDock(on: boolean, menu: RefObject<HTMLElement | null>): DockBox | null {
  const [box, setBox] = useState<DockBox | null>(null);
  useLayoutEffect(() => {
    if (!on) return;
    let last: DockBox | null = null;
    const watch = new ResizeObserver(() => place());
    const place = () => {
      const board = document.querySelector<HTMLElement>(".pa-board");
      if (!board) return;
      const sheet = document.querySelector<HTMLElement>(".conversation-flow.is-sheet");
      const entry = sheet?.querySelector<HTMLElement>(".conversation-flow__entry");
      for (const el of [board, sheet, entry]) if (el) watch.observe(el);
      const typing = !!menu.current?.contains(document.activeElement) && !!document.activeElement?.matches("input, textarea");
      const keyboard = document.documentElement.hasAttribute("data-keyboard");
      const at = board.getBoundingClientRect(), said = entry?.getBoundingClientRect(), vv = window.visualViewport;
      const beside = !!sheet?.matches(".is-beside");
      const next = dockBox({
        board: at, half: halfSheetTop(at), sheet: beside ? sheet!.getBoundingClientRect() : null, entry: said && said.height > 0 ? said : null,
        seen: { left: 0, right: window.innerWidth, top: vv?.offsetTop ?? 0, bottom: vv ? vv.offsetTop + vv.height : window.innerHeight },
        typing: typing && keyboard, keyboard, sideways: beside || at.width > at.height * 1.4,
      });
      if (same(last, next)) return;
      last = next;
      setBox(next);
      window.dispatchEvent(new Event(SHEET_MOVED));
      // The field being typed in stays in sight as the menu gets shorter.
      if (typing) requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: "nearest" }));
    };
    place();
    const vv = window.visualViewport, el = menu.current;
    // The keyboard's own mark on the page (lib/keyboard.ts) is made by the same events: read once it has been.
    const later = () => { requestAnimationFrame(place); };
    vv?.addEventListener("resize", later); vv?.addEventListener("scroll", later);
    el?.addEventListener("focusin", later); el?.addEventListener("focusout", later);
    window.addEventListener("resize", later); window.addEventListener(SHEET_MOVED, place);
    return () => {
      last = null;
      watch.disconnect();
      vv?.removeEventListener("resize", later); vv?.removeEventListener("scroll", later);
      el?.removeEventListener("focusin", later); el?.removeEventListener("focusout", later);
      window.removeEventListener("resize", later); window.removeEventListener(SHEET_MOVED, place);
      window.dispatchEvent(new Event(SHEET_MOVED));
    };
  }, [on, menu]);
  return box;
}
