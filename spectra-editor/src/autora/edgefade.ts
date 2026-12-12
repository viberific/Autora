/**
 * A PDF on the canvas scrolls without a bar (docs/PANACEA-SPEC.md, S-M11; MN-6): its pages' scroller draws no scroll bar, and
 * the edge with more beyond it fades, as a document's does in Pages (office/shim/rail.js, `pm-more-up` / `pm-more-down`).
 * The scroller is Spectra's own and has no name of its own, so it is found from the pages it holds, and found again when the
 * viewer is drawn anew (another file opened). Only on the canvas (`?piece=1`): a phone's PDF window keeps its bar.
 */
const MARK = "autora-scroll";

function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  let at = el?.parentElement ?? null;
  while (at && at !== document.body) {
    const y = getComputedStyle(at).overflowY;
    if ((y === "auto" || y === "scroll") && at.scrollHeight > at.clientHeight + 4) return at;
    at = at.parentElement;
  }
  return null;
}

export function installEdgeFade(): void {
  let current: HTMLElement | null = null;
  const mark = () => {
    if (!current) return;
    const { scrollTop, scrollHeight, clientHeight } = current;
    current.classList.toggle("autora-more-up", scrollTop > 2);
    current.classList.toggle("autora-more-down", scrollTop + clientHeight < scrollHeight - 2);
  };
  const find = () => {
    const next = scrollerOf(document.querySelector<HTMLElement>(".docview-row > .page[data-page-id]"));
    if (next === current) { mark(); return; }
    if (current) { current.removeEventListener("scroll", mark); current.classList.remove(MARK, "autora-more-up", "autora-more-down"); }
    current = next;
    if (!current) return;
    current.classList.add(MARK);
    current.addEventListener("scroll", mark, { passive: true });
    mark();
  };
  // Cheap, and the viewer mounts late and is drawn anew with each file: look now and then rather than hook its insides.
  window.setInterval(find, 800);
  window.addEventListener("resize", find);
}
