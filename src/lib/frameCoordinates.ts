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

/** Where the room for work ends on a phone: just above the conversation's sheet, which lies over the foot of the board.
    A sheet opened to the full screen covers the board; the work keeps the room a half sheet leaves, so nothing is
    re-framed into no room at all while the person reads. */
function aboveSheet(board: DOMRect): number {
  const sheet = document.querySelector(".conversation-flow.is-sheet")?.getBoundingClientRect();
  if (!sheet || sheet.height === 0 || sheet.top >= board.bottom || sheet.bottom <= board.top) return board.bottom;
  const top = sheet.top - 8 > board.top + board.height * 0.2 ? sheet.top - 8 : board.top + board.height * 0.45;
  return Math.min(board.bottom, top);
}

/** The conversation's floating window on a desktop, where it is on screen; none on a phone, where it is a sheet. */
function floatingConversation(): DOMRect | undefined {
  const box = document.querySelector(".conversation-flow.is-float")?.getBoundingClientRect();
  return box && box.width > 0 && box.height > 0 ? box : undefined;
}

/** The strip above the room for work that a piece's handle stands in, just outside its top-left corner (docs/PANACEA-SPEC.md,
    S-W2): the handle and the gap under it (styles/15-app-window.css, .pw-handle). A finger's handle is taller. */
const handleRoom = () => (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? 56 : 44);
/** The shape a piece of work usually has, to choose the room it stands largest in. */
const USUAL = { w: 1056, h: 740 };

/**
 * The room there is for work: the board, less what stands on it (the conversation, the dock) and less the strip a piece's handle
 * stands in. Whatever is framed, opened or maximised goes in here, so its handle is never put behind the app's header.
 */
export function workViewport(board: Element): { left: number; top: number; width: number; height: number } {
  const rect = board.getBoundingClientRect();
  const float = floatingConversation();
  const phone = !!document.querySelector(".conversation-flow.is-sheet");
  const navigation = document.querySelector(".conversation-flow__work-navigation")?.getBoundingClientRect();
  const overlaps = (other: DOMRect) => other.left < rect.right && other.right > rect.left && other.top < rect.bottom && other.bottom > rect.top;
  const top = rect.top + handleRoom();
  // A phone's sheet lies over the foot of the canvas: the room for work ends above it.
  let bottom = float ? rect.bottom : aboveSheet(rect);
  /* The dock stands on the canvas along one side: that side's band is kept clear of it. Not on a phone, where it is one small
     button in the handle's strip until it is tapped, and lies over the work only while it is open: the work has the width. */
  let left = rect.left;
  let right = rect.right;
  if (!phone && navigation && navigation.width > 0 && overlaps(navigation)) {
    if (navigation.left - left < right - navigation.right) left = Math.max(left, navigation.right + 8);
    else right = Math.min(right, navigation.left - 8);
  }
  /* The desktop's floating conversation is kept clear too: the work has the band beside it, on the side with more of the board.
     That band is the same whatever is said, while the room above a short conversation goes as it grows: so the work is put above
     one standing at the foot of the board only where a piece stands clearly larger there (a tablet, a narrow window). */
  if (float && overlaps(float)) {
    const size = (w: number, h: number) => Math.min(Math.max(0, w) / USUAL.w, Math.max(0, h) / USUAL.h);
    const onLeft = float.left - left < right - float.right;
    const beside = size(onLeft ? right - (float.right + 8) : float.left - 8 - left, bottom - top);
    const atFoot = float.top - rect.top > rect.bottom - float.bottom;
    const above = atFoot ? size(right - left, float.top - 8 - top) : 0;
    if (above > beside * 1.25) bottom = Math.min(bottom, float.top - 8);
    else if (onLeft) left = Math.max(left, float.right + 8);
    else right = Math.min(right, float.left - 8);
  }
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** The room a phone has for work with the conversation folded to its strip: what a piece is drawn to there. Measured while the sheet
    is at rest and the keyboard is down, and kept (`was`) while it is not, so reading or typing never changes the size of the work. */
export function phoneRoom(board: Element, was: { width: number; height: number } | null): { width: number; height: number } {
  const rect = board.getBoundingClientRect();
  const sheet = document.querySelector<HTMLElement>(".conversation-flow.is-sheet");
  const atRest = !!sheet && sheet.matches(".is-collapsed, .is-empty") && !("gliding" in sheet.dataset) && !document.documentElement.hasAttribute("data-keyboard");
  if (was && was.width === rect.width && !atRest) return was;
  // Before it has once been at rest, by what its strip will hold: the message box in the sheet's own margins.
  const strip = atRest ? rect.bottom - sheet.getBoundingClientRect().top : (sheet?.querySelector<HTMLElement>(".conversation-flow__entry-area")?.offsetHeight ?? 112) + 26;
  return { width: rect.width, height: Math.max(0, rect.height - handleRoom() - strip - 8) };
}
