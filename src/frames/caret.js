/*
 * The caret is the person's. An editor in a frame may only take it while it has it, or as the person presses in it: one that focuses its
 * page as it opens or draws itself anew took it out of the message box in the middle of a sentence, and the rest of the sentence was given
 * to the editor as shortcuts. What an editor asked for meanwhile gets the focus when the frame is given it (the window calls
 * `frame.focus()` as its menu closes, or the person tabs in).
 *
 * A plain script, run before the editor's own: the PDF editor imports it (spectra-editor/src/autora/host.ts), Games is given a copy
 * (scripts/prepare-gdevelop-editor.mjs) and Images has it in its page (scripts/build-photo.mjs). The other editors never take the caret by
 * themselves. Test: tests/ui-caret.test.ts, each kind of piece.
 */
(() => {
  if (window.parent === window) return;
  const focus = HTMLElement.prototype.focus;
  let later = null, pressed = -Infinity;
  const press = (e) => { if (e.isTrusted) pressed = performance.now(); };
  for (const type of ["pointerdown", "pointerup"]) window.addEventListener(type, press, true);
  // A press in here a moment ago: a finger's can be answered before the frame has the focus. The frame left again: no longer.
  const mine = () => document.hasFocus() || performance.now() - pressed < 1000;

  HTMLElement.prototype.focus = function (options) {
    if (mine()) { later = null; focus.call(this, options); } else later = { el: this, options };
  };
  window.addEventListener("blur", (e) => { if (e.target === window) pressed = -Infinity; });
  window.addEventListener("focus", (e) => {
    if (e.target !== window) return;
    const asked = later;
    later = null;
    // By a press: what was pressed has it.
    if (asked?.el.isConnected && performance.now() - pressed > 1000) focus.call(asked.el, asked.options);
  });
})();
