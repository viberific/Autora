/** Map engine-local coordinates into the zoomed shared scene's screen coordinates. */
export function scaledFramePoint(
  rect: { left: number; top: number; width: number; height: number },
  size: { width: number; height: number },
  point: { x: number; y: number },
): { x: number; y: number } {
  if (![rect.left, rect.top, rect.width, rect.height, size.width, size.height, point.x, point.y].every(Number.isFinite) ||
      size.width <= 0 || size.height <= 0 || rect.width <= 0 || rect.height <= 0) throw new RangeError("The engine frame has no visible geometry.");
  return { x: rect.left + point.x * rect.width / size.width, y: rect.top + point.y * rect.height / size.height };
}

export function elementScale(element: HTMLElement): number {
  return element.offsetWidth > 0 ? element.getBoundingClientRect().width / element.offsetWidth : 1;
}

export function workRectVisible(
  rect: { left: number; top: number; width: number; height: number },
  viewport: { left: number; top: number; width: number; height: number },
): boolean {
  return rect.width > 0 && rect.height > 0 && viewport.width > 0 && viewport.height > 0 &&
    rect.left >= viewport.left - 1 && rect.top >= viewport.top - 1 &&
    rect.left + rect.width <= viewport.left + viewport.width + 1 &&
    rect.top + rect.height <= viewport.top + viewport.height + 1;
}

/** A menu is over the conversation, which has moved down for it (sheetMotion.ts): the work keeps the room a half sheet leaves. */
const pressed = () => !!document.querySelector(".conversation-flow.is-sheet[data-pressed]");

/** Where a maximised piece ends while a menu of its own is at the foot of its frame (menuDock.ts, menuInFrame); null when there is none. */
export function menuFoot(): number | null {
  const at = document.querySelector<HTMLElement>("iframe[data-menu-foot]")?.dataset.menuFoot;
  return at ? Number(at) : null;
}

/** Where the room for work ends on a phone: just above the conversation's sheet, which lies over the foot of the board.
    A sheet opened to the full screen covers the board; the work keeps the room a half sheet leaves, so nothing is
    re-framed into no room at all while the person reads. */
function aboveSheet(board: DOMRect): number {
  const sheet = document.querySelector(".conversation-flow.is-sheet")?.getBoundingClientRect();
  // On a phone on its side the open conversation is beside the board, not over its foot.
  if (!sheet || sheet.height === 0 || sheet.top >= board.bottom || sheet.bottom <= board.top || sheet.right <= board.left + 1) return board.bottom;
  /* A full sheet keeps the room a half sheet leaves. That room is the half sheet's own top edge (its 8px foot inset
     and its height, sheetHeights.ts), not a fraction of the board: the two differed by 7px, so opening to full
     re-framed the board and the dotted grid behind it shifted (2026-12-28). */
  const top = sheet.top - 8 > board.top + board.height * 0.2 && !pressed() ? sheet.top - 8 : halfSheetTop(board) - 8;
  return Math.min(board.bottom, top);
}

/** Where a half sheet's top edge sits on a board: its height (ConversationFlow.css, sheetHeights.ts) up from its foot. */
export function halfSheetTop(board: DOMRect): number {
  const half = Math.max(board.height * 0.55, Math.min(board.height, 320));
  return board.bottom - 8 - half;
}

/** The strip above the room for work that a piece's handle stands in, just outside its top-left corner (docs/PANACEA-SPEC.md,
    S-W2): the handle and the gap under it (styles/15-app-window.css, .pw-handle). A finger's handle is taller. */
const handleRoom = () => (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? 56 : 44);

/**
 * The room there is for work: the board, less what stands on it (the dock; a phone's conversation, a sheet over its foot) and less the
 * strip a piece's handle stands in. Whatever is framed or opened goes in here, so its handle is never put behind the app's header. (A
 * maximised piece on a desktop has the whole board: components/panacea/useFilled.ts.) A desktop's conversation is beside the board, not on it.
 */
export function workViewport(board: Element): { left: number; top: number; width: number; height: number } {
  const rect = board.getBoundingClientRect();
  /* The dock stands on the canvas along its right side: that band is kept clear of it. Not on a phone, where it is one small button in
     the handle's strip until it is tapped, and is over the work only while open. */
  const aside = !document.querySelector(".conversation-flow.is-sheet");
  const dock = aside ? document.querySelector(".conversation-flow__work-navigation")?.getBoundingClientRect() : undefined;
  const right = dock && dock.width > 0 && dock.left > rect.left && dock.left < rect.right ? dock.left - 8 : rect.right;
  const top = rect.top + handleRoom();
  return { left: rect.left, top, width: Math.max(0, right - rect.left), height: Math.max(0, aboveSheet(rect) - top) };
}

/** The middle of the board as it is seen: where a file opened from a menu, or pasted, goes. */
export function workMiddle(board: Element): [x: number, y: number] {
  const r = board.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + workViewport(board).height / 2];
}

/** The room a phone has for work with the conversation folded to its strip: what a piece is drawn to there, under its handle, and the `whole`
    of it, which a maximised photo, table or board fills (its handle is in the app's header then). */
export interface PhoneRoom { width: number; height: number; whole: number }

/** Measured while the sheet is at rest and the keyboard is down, and kept (`was`) while it is not, so reading or writing to Autora never
    changes the size of the work. The keyboard up for a piece on the board is the one exception: what fills the room ends above it (S-F7). */
export function phoneRoom(board: Element, was: PhoneRoom | null): PhoneRoom {
  const rect = board.getBoundingClientRect();
  const sheet = document.querySelector<HTMLElement>(".conversation-flow.is-sheet");
  const folded = !!sheet && sheet.matches(".is-collapsed, .is-empty") && !("gliding" in sheet.dataset);
  const keyboard = document.documentElement.hasAttribute("data-keyboard");
  // On its side with the keyboard up for the work, the strip has stepped aside (styles/19-phone-tools.css) and is no height at all.
  const at = sheet?.getBoundingClientRect();
  // A sheet opened to full covers the board: the card keeps the room a half sheet leaves, so it never collapses to nothing
  // while the person reads (the same floor as aboveSheet for the work on the board).
  const floor = halfSheetTop(rect);
  // On its side the open conversation is a column beside the board (ConversationFlow.css, .is-beside) and takes none of its height.
  // Only a sheet opened to full (its top at the top of the board) leaves the card the room a half sheet leaves; a sheet at
  // half or a little is followed exactly, so the card ends where the sheet starts. One pressed down by a menu leaves what a half sheet does.
  const sheetTop = pressed() ? floor : at && at.height > 0 && !sheet?.matches(".is-beside") ? (at.top <= rect.top + rect.height * 0.2 ? Math.max(at.top, floor) : at.top) : rect.bottom;
  // The canvas's menu, over the conversation (S-F2a), is as much the end of the room as the sheet is. An app's is in its card, along its foot: the card ends with it.
  const up = document.querySelector(".pa-board-menu.is-docked"), menu = up?.getBoundingClientRect();
  const docked = !!menu && menu.height > 0 && menu.width > rect.width * 0.7;
  const end = menu && (up?.matches(".is-in-card") ? menu.bottom + 8 : menu.top);
  const foot = menuFoot() ?? (docked && end !== undefined ? pressed() ? end : Math.min(sheetTop, end) : sheetTop);
  const whole = Math.max(0, foot - rect.top);
  // The card that fills the room follows the sheet as it is pulled: its height is the room above the sheet, live. The
  // pieces on the board keep the size they were drawn to, so pulling the sheet never reshapes what is on the canvas.
  // With the keyboard up, only the work being typed in follows it: writing to Autora leaves the card the room it had.
  if (was && was.width === rect.width) {
    if (keyboard && !docked && !board.querySelector("iframe[data-menu-up]") && !board.contains(document.activeElement)) return was;
    return { ...was, whole };
  }
  // Before it has once been at rest, by what its strip will hold: the message box in the sheet's own margins.
  const strip = sheet?.matches(".is-beside") ? 0 : folded && !keyboard ? rect.bottom - foot : (sheet?.querySelector<HTMLElement>(".conversation-flow__entry-area")?.offsetHeight ?? 112) + 26;
  const rest = Math.max(0, rect.height - strip);
  return { width: rect.width, height: Math.max(0, rest - handleRoom() - 8), whole };
}
