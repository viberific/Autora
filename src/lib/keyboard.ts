/**
 * The on-screen keyboard, on a phone or a tablet: how much of the foot of the screen it covers right now.
 *
 * Android's browser is asked (index.html, `interactive-widget=resizes-content`) to make the page shorter while its keyboard
 * is up, so there is nothing to cover. An iPhone ignores that and lays the keyboard over the page, so the page sizes itself
 * to what is left: `--kb` on the document is the height the keyboard covers (0 when it is down, or when the page has already
 * been made shorter), and `data-keyboard` is set while it is up. The app's height, a piece full screen and the conversation
 * read them (styles.css), so the work, the menu and the message box stay above the keyboard (docs/PANACEA-SPEC.md, S-F7).
 */

/** Less than this is a browser's own bar sliding in or out, not a keyboard. */
export const KEYBOARD_MIN_PX = 120;

/** How much of the layout's foot is under the keyboard, from the layout's height and the part of it that is visible. A
    pinch-zoom shows less of the page too, but at a scale above one: the visible height is measured back at the page's scale, so
    a zoom is never taken for a keyboard. Where the page has been scrolled to show a field (offsetTop) does not change it. */
export function keyboardCover(layoutHeight: number, visible: { height: number; scale?: number } | null | undefined): number {
  if (!visible || !(layoutHeight > 0)) return 0;
  const cover = Math.round(layoutHeight - visible.height * (visible.scale && visible.scale > 0 ? visible.scale : 1));
  return cover >= KEYBOARD_MIN_PX ? cover : 0;
}

/** Follows the keyboard for as long as the page is open; returns the way to stop. */
export function followKeyboard(doc: Document = document, win: Window = window): () => void {
  const vv = win.visualViewport;
  if (!vv) return () => undefined;
  const root = doc.documentElement;
  let last = -1;
  /* The tallest the layout has been: with the keyboard down that is the whole screen. Android resizes the layout itself
     (index.html, interactive-widget=resizes-content), so innerHeight is ALREADY short while its keyboard is up and
     keyboardCover(innerHeight, vv) is 0 there -- which is why the card sat still until the keyboard had finished
     leaving and then jumped. Remembering the tall height gives the keyboard's own height on both platforms, and
     --app-h follows the visible area frame by frame as the keyboard slides away (R13, 2026-12-29). */
  let full = win.innerHeight;
  let width = win.innerWidth;
  const update = () => {
    /* A rotation changes what "the whole screen" is; the page is not a keyboard then. */
    if (win.innerWidth !== width) { width = win.innerWidth; full = win.innerHeight; }
    if (win.innerHeight > full) full = win.innerHeight;
    const cover = keyboardCover(full, vv);
    const visible = Math.round(vv.height * (vv.scale && vv.scale > 0 ? vv.scale : 1));
    if (cover === last) return;
    last = cover;
    root.style.setProperty("--kb", `${cover}px`);
    if (cover > 0) {
      root.setAttribute("data-keyboard", "");
      root.style.setProperty("--app-h", `${visible}px`);
    } else {
      root.removeAttribute("data-keyboard");
      root.style.removeProperty("--app-h");
    }
    /* An iPhone scrolls the page up to show the field being typed in. The page now fits above the keyboard, so that scroll
       would only push the top of the app off the screen: it is put back. */
    if (cover > 0 && (win.scrollY || doc.scrollingElement?.scrollTop)) win.scrollTo(0, 0);
  };
  update();
  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);
  return () => {
    vv.removeEventListener("resize", update);
    vv.removeEventListener("scroll", update);
    root.style.removeProperty("--kb");
    root.style.removeProperty("--app-h");
    root.removeAttribute("data-keyboard");
  };
}
