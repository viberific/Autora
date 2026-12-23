/**
 * The form box the person is writing in, through the page being drawn anew under it. Answers are put in the file on their own (keep.ts), and
 * the page is then drawn from the new file: the box is another one, and the caret was gone with the old, so the rest of what was being
 * typed went nowhere. The new box has the caret where it was, and what was typed in between.
 */
type Box = HTMLInputElement | HTMLTextAreaElement;
const isBox = (el: unknown): el is Box => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.matches(".page-form-input");

/** The box the person is writing in now. None once they are out of the PDF: its frame still remembers the box then. */
export const writingIn = (): Box | null => (document.hasFocus() && isBox(document.activeElement) ? document.activeElement : null);

/** How long the page has to bring the box back. Then keys are the editor's again. */
const WAIT = 4000;

export function installSameBox(): void {
  let box: Box | null = null, at: [number, number] = [0, 0];
  let gone: { id: string; typed: string; back: number; timer: number } | null = null;
  const letGo = () => { if (gone) window.clearTimeout(gone.timer); gone = null; };

  const caret = () => { if (box && box === writingIn()) at = [box.selectionStart ?? 0, box.selectionEnd ?? 0]; };
  document.addEventListener("selectionchange", caret);
  document.addEventListener("input", caret, true);
  document.addEventListener("focusin", (e) => { if (isBox(e.target)) { box = e.target; caret(); } });
  // Left by the person, or taken away with its page: told apart once the page has been drawn.
  document.addEventListener("focusout", (e) => { if (e.target === box) queueMicrotask(() => { if (box?.isConnected && box !== writingIn()) box = null; }); });

  const look = () => {
    if (box && !box.isConnected) {
      letGo();
      gone = { id: box.dataset.testid ?? "", typed: "", back: 0, timer: window.setTimeout(letGo, WAIT) };
      box = null;
    }
    if (!gone) return;
    const now = document.querySelector(`[data-testid="${CSS.escape(gone.id)}"]`);
    if (!isBox(now)) return;
    const { typed, back } = gone, [from, to] = at;
    letGo();
    now.focus({ preventScroll: true });
    now.setSelectionRange(Math.max(0, from - back), to);
    if (typed) document.execCommand("insertText", false, typed);
    else if (back) document.execCommand("delete");
  };
  new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener("pointerdown", (e) => { if (e.isTrusted) letGo(); }, true);
  window.addEventListener("keydown", (e) => {
    if (!gone || !e.isTrusted) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && [...e.key].length === 1) gone.typed += e.key;
    else if (plain && e.key === "Backspace") { if (gone.typed) gone.typed = [...gone.typed].slice(0, -1).join(""); else gone.back += 1; }
    else if (e.key === "Shift" || e.key === "CapsLock") return;
    else { letGo(); return; }
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}
