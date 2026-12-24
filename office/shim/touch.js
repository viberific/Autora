/*
 * A finger in Documents, Sheets and Slides (docs/PANACEA-SPEC.md, S-F2, S-F4, S-F5). In a document: hold on a word to pick it and
 * slide to pick more, a handle under the caret and one at each end of picked words, and a strip above the finger showing the letters
 * around it. On a sheet or a slide, whose work is drawn and not words on a page: hold, and lift. Either way the lift opens the menu
 * (rail.js). A mouse is never handled here.
 */
(() => {
"use strict";
const HOLD_MS = 450, SLOP = 10;
/** The fingers on the screen now, so a pinch's two are not taken for a hold or a tap. */
const fingers = new Set();
let touchedAt = 0;
document.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") { fingers.add(e.pointerId); if (e.isTrusted) touchedAt = Date.now(); } }, true);
for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, (e) => { fingers.delete(e.pointerId); }, true);
/** Whether a finger was held, by the two events' own times: an editor that is busy hears the press and the lift together, and the timer that
    would have said so never ran. */
const heldFor = (down, up) => up.type === "pointerup" && up.timeStamp - down >= HOLD_MS;
/** Whether what is heard now is only the click a browser makes of a held finger's lift. Once a finger has touched the screen again it is a
    person, however quick. */
const echo = (lift, ms = 500) => Date.now() - lift < ms && touchedAt <= lift;

  /* touchWords:begin */
  /** The word around place `i` in a paragraph's text (the letter at `i`, or the one just before it, as a finger lands on
      either half of a letter), as [start, end); null on a space or a mark with no word beside it. */
  function touchWordSpan(text, i) {
    if (!text) return null;
    const word = (c) => /[\p{L}\p{N}\p{M}_]/u.test(c || "");
    const at = (k) => k >= 0 && k < text.length && word(text[k]);
    const k = at(i) ? i : at(i - 1) ? i - 1 : -1;
    if (k < 0) return null;
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
      for (const s of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) {
        if (k >= s.index && k < s.index + s.segment.length) return s.isWordLike === false ? null : [s.index, s.index + s.segment.length];
      }
    }
    // Without the browser's own word breaks: letters and digits, and an apostrophe between two of them (don't, l'été).
    const tick = (c) => c === "'" || c === "’";
    let a = k, b = k + 1;
    while (a > 0 && (word(text[a - 1]) || (tick(text[a - 1]) && word(text[a - 2])))) a -= 1;
    while (b < text.length && (word(text[b]) || (tick(text[b]) && word(text[b + 1])))) b += 1;
    return [a, b];
  }
  /** What the loupe shows: some letters before place `i` and after it, with the picked words (or nothing, for a caret) between.
      Line breaks and tabs show as spaces; a long pick shows its two ends. */
  function touchLoupeText(text, i, picked) {
    const flat = (s) => s.replace(/[\n\r\t]/g, " ");
    const a = picked ? Math.min(picked[0], picked[1]) : i, b = picked ? Math.max(picked[0], picked[1]) : i;
    const side = picked ? 8 : 14;
    let mark = flat(text.slice(a, b));
    if (mark.length > 24) mark = `${mark.slice(0, 11)}…${mark.slice(-11)}`;
    return { before: flat(text.slice(Math.max(0, a - side), a)), mark, after: flat(text.slice(b, b + side)) };
  }
  /* touchWords:end */

/**
 * A finger held on what an editor draws (a sheet's cells, a slide and its list): `open(x, y, el)` once it lifts, where it was held.
 * The press itself has already picked what is under it. `on(el)`: whether a hold there is one.
 */
function hold({ on, open }) {
  let timer = 0, making = null, heldAt = null, liftAt = 0, lastTouch = 0;
  const none = () => { clearTimeout(timer); making = null; };
  document.addEventListener("pointerdown", (e) => {
    // Any press ends a hold in the making: a second finger is a pinch, not a hold.
    none(); heldAt = null;
    if (e.pointerType !== "touch" || !(e.target instanceof Element) || !on(e.target)) return;
    lastTouch = Date.now();
    if (fingers.size > 1) return;
    const at = { x: e.clientX, y: e.clientY, el: e.target }, down = e.timeStamp;
    making = at;
    timer = setTimeout(() => { heldAt = at; navigator.vibrate?.(10); }, HOLD_MS);
    const move = (ev) => { if (!heldAt && Math.hypot(ev.clientX - at.x, ev.clientY - at.y) > SLOP) none(); };
    const lift = (ev) => {
      if (making === at && heldFor(down, ev)) heldAt = at;
      none();
      document.removeEventListener("pointermove", move, true); document.removeEventListener("pointerup", lift, true); document.removeEventListener("pointercancel", lift, true);
      const spot = heldAt;
      heldAt = null;
      // Ended by a lift, not by a scroll or a second finger.
      if (spot && ev.type === "pointerup") { liftAt = Date.now(); open(spot.x, spot.y, spot.el); }
    };
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", lift, true);
    document.addEventListener("pointercancel", lift, true);
  }, true);
  // The mouse events a browser makes of the lift are not a tap: they would press the menu's entry under the finger. The presses the
  // menu itself makes just then, to read the editor's commands (ribbon.js), are not the browser's.
  for (const type of ["mousedown", "mouseup", "click"]) document.addEventListener(type, (e) => { if (e.isTrusted && echo(liftAt)) { e.preventDefault(); e.stopPropagation(); } }, true);
  /** Whether a right-click heard now is only what a browser makes of a finger's long press. */
  return () => fingers.size > 0 || Date.now() - lastTouch < 700;
}

/**
 * A finger in a document's own words (S-F4, S-F5; the person, 2026-12-11): a press and hold on words picks the word under it, and
 * keeping the finger down and sliding it picks a word at a time up to wherever it goes, the page scrolling at its top and bottom
 * edges; the lift opens the menu, under what was picked. A hold on the page where there are no words (a margin, an empty line, a
 * picture) opens the menu at the press when the finger lifts. A hold inside words already picked keeps them. A plain tap puts the
 * caret where it lands, the editor's own way, and a handle then sits under the caret: dragged, it moves the caret a letter at a
 * time, held just above the finger so the finger never covers it, with a strip above showing the letters around it (the loupe).
 * Picked words get a handle at each end that trims or grows the pick the same way.
 *
 * `menu`: { open(x, y, { finger, spot }), isOpen(), range() } where range is what the open menu was opened on; `on(el)`: whether a
 * press there is one in the page; `view()`: the part of the screen a keyboard leaves.
 */
function words({ phone, view, menu, on }) {
  const style = document.createElement("style");
  style.textContent = `
    /* The browser's own long-press bubble stays away: the handles and the loupe are ours. */
    html.autora-docs #root { -webkit-touch-callout: none; }
    #autora-touch { position: fixed; inset: 0; z-index: 20001; pointer-events: none; --ps-accent: var(--autora-accent, #7fa3b8); }
    #autora-touch [hidden] { display: none; }
    #autora-touch .ps-handle { position: fixed; width: 44px; height: 44px; pointer-events: auto; touch-action: none; -webkit-tap-highlight-color: transparent; }
    #autora-touch .ps-handle::after { content: ""; position: absolute; top: 2px; width: 20px; height: 20px; background: var(--ps-accent); box-shadow: var(--autora-shadow, 0 1px 4px rgba(0, 0, 0, .35)); }
    #autora-touch .ps-caret::after { left: 12px; top: 6px; border-radius: 0 50% 50% 50%; transform: rotate(45deg); }
    #autora-touch .ps-start::after { right: 22px; border-radius: 50% 0 50% 50%; }
    #autora-touch .ps-end::after { left: 22px; border-radius: 0 50% 50% 50%; }
    #autora-touch .ps-handle.is-dragging::after { opacity: .55; }
    #autora-touch .ps-loupe { position: fixed; max-width: calc(100vw - 12px); box-sizing: border-box; padding: 6px 12px; border-radius: 12px; white-space: pre; overflow: hidden;
      background: var(--autora-s2, #151824); color: var(--autora-text, #edeff5); border: 1px solid var(--autora-border-strong, rgba(255, 255, 255, .16));
      box-shadow: var(--autora-shadow-lg, 0 12px 30px -8px rgba(0, 0, 0, .55)); font: 18px/1.3 var(--autora-font, Inter, system-ui, sans-serif); }
    #autora-touch .ps-loupe span { flex: none; }
    #autora-touch .ps-mark { background: var(--autora-accent-soft, rgba(127, 163, 184, .35)); border-radius: 3px; }
    #autora-touch .ps-bar { display: inline-block; width: 2px; height: 1.15em; margin: 0 1px; vertical-align: -0.2em; background: var(--ps-accent); }
  `;
  (document.head || document.documentElement).appendChild(style);
  /* PS_UNDER: how far under the picked words the menu opens, clear of the handles at their ends. PS_STILL: a finger on a handle that never
     went further than this was not dragging it. */
  const PS_FINGER = 14, PS_EDGE = 48, PS_HANDLE_IDLE_MS = 4000, PS_UNDER = 34, PS_STILL = 6;
  /** A hold has fired and its finger may still be down; when the menu last opened at a finger's lift. */
  let pmHeld = false, pmHeldAt = 0;
  /** The touch gesture in hand: null when no finger is down on the page. */
  let ps = null;
  /** When a finger last left the page, and when one last left it after a hold: the browser's own long-press menu and the
      mouse events it makes of the lift come after it, and must not undo what the hold picked. */
  let psLiftAt = 0, psHoldLiftAt = 0;
  /** When a finger last tapped the page: the caret it puts can come a moment later (the browser waits to see a double tap). */
  let psTapAt = 0;
  const psSurface = () => document.querySelector('.ProseMirror[contenteditable="true"]') || document.querySelector(".ProseMirror");
  const psIn = (node) => { const s = psSurface(); return !!(s && node && s.contains(node)); };
  /** The text position under a point, inside the page, or null. */
  const psCaretAt = (x, y) => {
    let node = null, offset = 0;
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) { node = p.offsetNode; offset = p.offset; } }
    else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); if (r) { node = r.startContainer; offset = r.startOffset; } }
    return node && psIn(node) ? { node, offset } : null;
  };
  const PS_BLOCK = "p, h1, h2, h3, h4, h5, h6, li, td, th, pre, blockquote, figcaption, dt, dd";
  /** The paragraph (or cell, or list item) a position is in, as one string, and the way back from a place in the string. */
  const psBlock = (node) => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    const block = el && (el.closest(PS_BLOCK) || el);
    if (!block || !psIn(block)) return null;
    const parts = [];
    let text = "";
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) { parts.push({ node: n, start: text.length }); text += n.data; }
    const indexOf = (n, o) => { const r = document.createRange(); r.setStart(block, 0); r.setEnd(n, o); return r.toString().length; };
    const pointAt = (i) => {
      if (!parts.length) return { node: block, offset: 0 };
      let p = parts[0];
      for (const q of parts) { if (q.start <= i) p = q; else break; }
      return { node: p.node, offset: Math.max(0, Math.min(p.node.data.length, i - p.start)) };
    };
    return { block, text, indexOf, pointAt };
  };
  /** The word at a position: its two ends as positions and its boxes on screen, or null on a space with no word beside it. */
  const psWordAt = (at) => {
    const b = psBlock(at.node);
    if (!b) return null;
    const span = touchWordSpan(b.text, b.indexOf(at.node, at.offset));
    if (!span) return null;
    const start = b.pointAt(span[0]), end = b.pointAt(span[1]);
    const r = document.createRange(); r.setStart(start.node, start.offset); r.setEnd(end.node, end.offset);
    return { start, end, rects: [...r.getClientRects()] };
  };
  const psNear = (rects, x, y, pad) => rects.some((r) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad);
  const psBefore = (a, b) => { try { const r = document.createRange(); r.setStart(b.node, b.offset); return r.comparePoint(a.node, a.offset) < 0; } catch { return false; } };
  /** Sets the page's selection; the editor reads it from the page as it does a person's own (its selectionchange). */
  const psSelect = (base, extent) => {
    const s = psSurface(), sel = window.getSelection();
    if (!s || !sel) return;
    if (document.activeElement !== s && typeof s.focus === "function") s.focus({ preventScroll: true });
    try { sel.setBaseAndExtent(base.node, base.offset, (extent || base).node, (extent || base).offset); } catch { /* the page changed under the finger */ }
  };
  /** What is picked in the page: the page's own selection, or, while the menu is open (its launcher holds the caret), the
      words it was opened on. */
  const psPicked = () => {
    const sel = window.getSelection();
    let r = null;
    if (menu.isOpen() && menu.range()) r = menu.range();
    else if (sel && sel.rangeCount && psIn(sel.anchorNode)) r = sel.getRangeAt(0);
    if (!r) return null;
    return { range: r, collapsed: r.collapsed, rects: [...r.getClientRects()].filter((q) => q.width || q.height) };
  };
  /** What scrolls the page: the nearest box around it that scrolls, else the document. */
  const psScroller = () => {
    for (let el = psSurface()?.parentElement; el && el !== document.body; el = el.parentElement) {
      const o = getComputedStyle(el).overflowY;
      if ((o === "auto" || o === "scroll") && el.scrollHeight > el.clientHeight + 1) return el;
    }
    return document.scrollingElement || document.documentElement;
  };

  /* The loupe and the handles live in one layer of their own, over the page and under the menu. */
  const psLayer = document.createElement("div");
  psLayer.id = "autora-touch";
  const psLoupe = document.createElement("div");
  psLoupe.className = "ps-loupe"; psLoupe.hidden = true; psLoupe.setAttribute("aria-hidden", "true");
  psLayer.appendChild(psLoupe);
  const psHandles = {};
  for (const kind of ["caret", "start", "end"]) {
    const h = document.createElement("div");
    h.className = `ps-handle ps-${kind}`; h.hidden = true; h.dataset.kind = kind;
    h.setAttribute("aria-hidden", "true");
    psLayer.appendChild(h);
    psHandles[kind] = h;
  }
  (document.body || document.documentElement).appendChild(psLayer);

  /** The loupe: the letters around a place in the page, larger, just above the finger, the place marked. */
  const psShowLoupe = (at, x, y, picked) => {
    const b = at && psBlock(at.node);
    if (!b) { psLoupe.hidden = true; return; }
    const i = b.indexOf(at.node, at.offset);
    const view = touchLoupeText(b.text, i, picked ? [b.indexOf(picked.start.node, picked.start.offset), b.indexOf(picked.end.node, picked.end.offset)] : null);
    psLoupe.replaceChildren();
    const add = (cls, text) => { const s = document.createElement("span"); if (cls) s.className = cls; s.textContent = text; psLoupe.appendChild(s); };
    add("", view.before); add(view.mark ? "ps-mark" : "ps-bar", view.mark); add("", view.after);
    psLoupe.hidden = false;
    const w = psLoupe.offsetWidth, h = psLoupe.offsetHeight;
    psLoupe.style.left = `${Math.round(Math.max(6, Math.min(x - w / 2, window.innerWidth - w - 6)))}px`;
    psLoupe.style.top = `${Math.round(Math.max(6, y - h - 64))}px`;
  };
  const psHideLoupe = () => { psLoupe.hidden = true; };

  /** Puts the handles where the caret or the picked words are now; none when the page has no caret of its own. */
  let psHandleIdle = 0, psHandlesOn = false, psDragging = null;
  const psPlaceHandles = () => {
    const p = psHandlesOn ? psPicked() : null;
    const box = (r) => r && (r.width || r.height) ? r : null;
    let caret = null, start = null, end = null;
    // With the menu open, the caret's handle steps aside; the ends of picked words keep theirs, to trim them.
    if (p && p.collapsed && !menu.isOpen()) {
      let r = box(p.range.getBoundingClientRect()) || box(p.range.getClientRects()[0]);
      if (!r) { const el = p.range.startContainer.nodeType === 1 ? p.range.startContainer : p.range.startContainer.parentElement; r = el && box(el.getBoundingClientRect()); if (r) r = { left: r.left, right: r.left, top: r.top, bottom: r.bottom }; }
      caret = r;
    } else if (p && p.rects.length) {
      start = p.rects[0]; end = p.rects[p.rects.length - 1];
    }
    // Each handle is a finger-sized box whose drawn tip is at its top middle: that tip sits on the caret, or on the pick's end.
    const put = (h, r, x) => {
      if (!r) { h.hidden = true; return; }
      h.hidden = false;
      h.style.left = `${Math.round(x - 22)}px`;
      h.style.top = `${Math.round(r.bottom)}px`;
    };
    put(psHandles.caret, caret, caret ? caret.left : 0);
    put(psHandles.start, start, start ? start.left : 0);
    put(psHandles.end, end, end ? end.right : 0);
  };
  const psShowHandles = () => {
    psHandlesOn = true;
    psPlaceHandles();
    clearTimeout(psHandleIdle);
    // The caret's handle goes when it has not been used for a while; picked words keep theirs while they are picked.
    psHandleIdle = setTimeout(() => { if (!psDragging && psPicked()?.collapsed) { psHandlesOn = false; psPlaceHandles(); } }, PS_HANDLE_IDLE_MS);
  };
  const psHideHandles = () => { psHandlesOn = false; clearTimeout(psHandleIdle); psPlaceHandles(); };

  /* Near the top or the bottom of the page's window, a finger that is picking or moving the caret scrolls the page, faster
     the nearer the edge, and what it points at is read again as the words go by. */
  let psScrollRaf = 0;
  const psAutoScroll = (point, again) => {
    cancelAnimationFrame(psScrollRaf);
    const tick = () => {
      psScrollRaf = 0;
      if (!point()) return;
      const { y } = point();
      const sc = psScroller();
      const box = sc === document.scrollingElement || sc === document.documentElement ? { top: 0, bottom: window.innerHeight } : sc.getBoundingClientRect();
      const vv = view();
      const top = Math.max(box.top, vv.top), bottom = Math.min(box.bottom, vv.top + vv.height);
      const d = y < top + PS_EDGE ? -(top + PS_EDGE - y) : y > bottom - PS_EDGE ? y - (bottom - PS_EDGE) : 0;
      if (!d) return;
      const step = Math.sign(d) * Math.ceil(Math.min(PS_EDGE, Math.abs(d)) / PS_EDGE * 16);
      const was = sc.scrollTop;
      sc.scrollTop = was + step;
      if (sc.scrollTop !== was) again();
      psScrollRaf = requestAnimationFrame(tick);
    };
    psScrollRaf = requestAnimationFrame(tick);
  };

  /** Picking a word at a time: from the word the hold started on to the word under the finger, whichever way it went. */
  const psExtend = (x, y) => {
    if (!ps || ps.mode !== "words") return;
    const at = psCaretAt(x, y);
    if (!at) return;
    const w = psWordAt(at) || { start: at, end: at };
    const a = ps.anchor;
    if (psBefore(w.start, a.start)) psSelect(a.end, w.start);
    else psSelect(a.start, psBefore(w.end, a.end) ? a.end : w.end);
    psShowLoupe(at, x, y, w.rects ? w : null);
  };
  /** The menu once the finger lifts: under the picked words (S-M2: never over them), or at the press, about what is there. */
  const psMenu = (g) => {
    const p = psPicked();
    pmHeldAt = Date.now();
    if (p && !p.collapsed && p.rects.length) {
      const first = p.rects[0], last = p.rects[p.rects.length - 1];
      menu.open(Math.max(8, Math.min(first.left, last.left)), last.bottom + PS_UNDER, { finger: true });
    } else if (g) menu.open(g.sx, g.sy, { finger: true, spot: { x: g.sx, y: g.sy, el: g.el } });
  };

  /* While a finger picks words or drags a handle the page must not scroll under it: its touchmove is the gesture's. */
  document.addEventListener("touchmove", (e) => {
    if ((ps && ps.mode) || psDragging) { if (e.cancelable) e.preventDefault(); }
  }, { capture: true, passive: false });
  // The browser's own way of picking text with a long press is not the one here, while a finger is down on the page.
  document.addEventListener("selectstart", (e) => { if (ps && ps.mode) e.preventDefault(); }, true);

  const psEnd = () => {
    clearTimeout(ps?.timer);
    cancelAnimationFrame(psScrollRaf);
    document.removeEventListener("pointermove", psMove, true);
    document.removeEventListener("pointerup", psUp, true);
    document.removeEventListener("pointercancel", psCancel, true);
    psHideLoupe();
    const was = ps;
    ps = null;
    psLiftAt = Date.now();
    if (was && was.mode) psHoldLiftAt = psLiftAt;
    setTimeout(() => { pmHeld = false; }, 900);
  };
  function psMove(e) {
    if (!ps || e.pointerId !== ps.id) return;
    ps.x = e.clientX; ps.y = e.clientY;
    if (!ps.mode) {
      // Moved before the hold: it is a scroll or a drag of the editor's own, not a hold.
      if (Math.hypot(e.clientX - ps.sx, e.clientY - ps.sy) > SLOP) { clearTimeout(ps.timer); ps.timer = 0; ps.moved = true; }
      return;
    }
    if (ps.mode === "words") {
      psExtend(e.clientX, e.clientY);
      psAutoScroll(() => (ps ? { y: ps.y } : null), () => { if (ps) psExtend(ps.x, ps.y); });
    }
  }
  function psUp(e) {
    if (!ps || e.pointerId !== ps.id) return;
    const g = ps;
    if (!g.mode && !g.moved && heldFor(g.down, e)) psHoldFired();
    psEnd();
    if (g.mode) { psHeldUp(g); return; }
    if (g.moved) return;
    // A tap: the editor puts the caret where it landed, and its handle follows (from selectionchange when the caret comes late).
    // Inside picked words the browser keeps them picked instead, so the caret is put there here (S-F5). Not for the second tap of a
    // double tap, which has only just picked them, nor for the third, which picks the paragraph.
    const again = Date.now() - psTapAt < 400;
    psTapAt = Date.now();
    setTimeout(() => {
      const now = psPicked();
      if (g.inPick && !again && now && !now.collapsed && !menu.isOpen()) { const at = psCaretAt(g.sx, g.sy); if (at) psSelect(at); }
      if (psPicked()?.collapsed) psShowHandles();
    }, 120);
  }
  /** The lift of a hold: the menu, and the handles of what it picked. */
  const psHeldUp = (g) => {
    psMenu(g);
    if (g.mode !== "blank") setTimeout(psShowHandles, 60);
  };
  function psCancel(e) {
    if (!ps || e.pointerId !== ps.id) return;
    const g = ps;
    psEnd();
    // The browser took the finger (a scroll that had already begun): words already picked keep their menu.
    if (g.mode === "words" || g.mode === "keep") psMenu(g);
  }
  const psHoldFired = () => {
    if (!ps) return;
    ps.timer = 0;
    pmHeld = true;
    navigator.vibrate?.(10);
    const { sx, sy } = ps;
    const p = psPicked();
    if (p && !p.collapsed && psNear(p.rects, sx, sy, 6)) { ps.mode = "keep"; return; }
    const at = psCaretAt(sx, sy);
    const w = at && psWordAt(at);
    if (w && psNear(w.rects, sx, sy, PS_FINGER)) {
      ps.mode = "words";
      ps.anchor = w;
      psHideHandles();
      psSelect(w.start, w.end);
      psShowLoupe(at, sx, sy, w);
      return;
    }
    ps.mode = "blank";
  };

  document.addEventListener("pointerdown", (e) => {
    // A press that has just put the menu away is only that (rail.js keeps it).
    if (e.defaultPrevented) return;
    if (e.pointerType !== "touch" || !(e.target instanceof Element) || e.target.closest(".ps-handle")) return;
    if (!on(e.target)) return;
    // A second finger is a pinch (docs.js zooms the page): neither finger is a hold or a tap, until both have left.
    if (ps || fingers.size > 1) { if (ps) { clearTimeout(ps.timer); ps.timer = 0; ps.moved = true; } return; }
    const picked = psPicked(), inPick = !!picked && !picked.collapsed && psNear(picked.rects, e.clientX, e.clientY, 6);
    // A new press puts the caret's handle away; the tap that ends it brings it back where the caret lands.
    psHideHandles();
    pmHeld = false;
    ps = { inPick, id: e.pointerId, down: e.timeStamp, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, el: e.target, mode: null, moved: false, anchor: null, timer: 0 };
    ps.timer = setTimeout(psHoldFired, HOLD_MS);
    document.addEventListener("pointermove", psMove, true);
    document.addEventListener("pointerup", psUp, true);
    document.addEventListener("pointercancel", psCancel, true);
  }, true);

  /** The caret's handle hangs over the words under the caret, in a box as wide as a finger. A finger that never moved on it was not
      dragging it: what it did, it did to the page it was on. Held, it picks the word there and the menu opens; a tap puts the caret there. */
  const psThrough = (d, held) => {
    psHideHandles();
    if (held) {
      ps = { id: d.id, sx: d.sx, sy: d.sy, x: d.sx, y: d.sy, el: document.elementFromPoint(d.sx, d.sy) || psSurface(), mode: null, moved: false, anchor: null, timer: 0 };
      const g = ps;
      psHoldFired();
      psEnd();
      psHeldUp(g);
      return;
    }
    const at = psCaretAt(d.sx, d.sy);
    if (at) psSelect(at);
    psTapAt = Date.now();
    psShowHandles();
  };

  /* A handle: pressed, it takes the finger. The caret (or that end of the pick) goes to the letter just above the finger, by
     the distance the finger was from it when the drag began, so the finger never covers what it is moving; the loupe says
     which letters it is between. Letting go of an end of a pick opens the menu again, under the pick. */
  for (const kind of ["caret", "start", "end"]) {
    const h = psHandles[kind];
    h.addEventListener("pointerdown", (e) => {
      e.preventDefault(); e.stopPropagation();
      const p = psPicked();
      if (!p) return;
      clearTimeout(psHandleIdle);
      const r = kind === "end" ? p.rects[p.rects.length - 1] : p.rects[0] || p.range.getBoundingClientRect();
      const lineY = r ? (r.top + r.bottom) / 2 : e.clientY - 20;
      const fixed = kind === "start" ? { node: p.range.endContainer, offset: p.range.endOffset }
        : kind === "end" ? { node: p.range.startContainer, offset: p.range.startOffset } : null;
      psDragging = { id: e.pointerId, kind, dy: e.clientY - lineY, fixed, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, down: e.timeStamp, far: 0 };
      try { h.setPointerCapture(e.pointerId); } catch { /* an older browser */ }
      h.classList.add("is-dragging");
    });
    const moveTo = () => {
      const d = psDragging;
      if (!d) return;
      const tx = d.x, ty = d.y - d.dy;
      const at = psCaretAt(tx, ty);
      if (!at) return;
      if (d.kind === "caret") psSelect(at);
      // An end never crosses the other: the pick keeps at least one letter.
      else if (d.kind === "start") { if (psBefore(at, d.fixed)) psSelect(d.fixed, at); }
      else if (psBefore(d.fixed, at)) psSelect(d.fixed, at);
      psPlaceHandles();
      psShowLoupe(at, tx, ty, null);
    };
    h.addEventListener("pointermove", (e) => {
      if (!psDragging || psDragging.id !== e.pointerId || psDragging.kind !== kind) return;
      psDragging.x = e.clientX; psDragging.y = e.clientY;
      psDragging.far = Math.max(psDragging.far, Math.hypot(e.clientX - psDragging.sx, e.clientY - psDragging.sy));
      moveTo();
      psAutoScroll(() => (psDragging ? { y: psDragging.y - psDragging.dy } : null), moveTo);
    });
    const done = (e) => {
      if (!psDragging || psDragging.id !== e.pointerId) return;
      const d = psDragging;
      psDragging = null;
      cancelAnimationFrame(psScrollRaf);
      h.classList.remove("is-dragging");
      psHideLoupe();
      if (kind === "caret" && e.type === "pointerup" && d.far < PS_STILL) { psThrough(d, heldFor(d.down, e)); return; }
      psShowHandles();
      if (kind !== "caret") psMenu(null);
    };
    h.addEventListener("pointerup", done);
    h.addEventListener("pointercancel", done);
  }
  // The mouse events a browser makes of a hold's lift land on the page and would put the caret there: they are not a tap. (Nor is a
  // press the menu makes on the ribbon, to read it: that one goes through.)
  for (const type of ["mousedown", "mouseup", "click", "dblclick"]) {
    document.addEventListener(type, (e) => {
      if (!e.isTrusted || !echo(psHoldLiftAt) || !(e.target instanceof Element) || !on(e.target)) return;
      e.preventDefault(); e.stopPropagation();
    }, true);
  }
  // Typing, a key, or the picked words going away puts the handles away; a scroll or the keyboard moves them with the words.
  document.addEventListener("beforeinput", (e) => { if (!psDragging && !(e.target instanceof Element && e.target.closest("#autora-pmenu, #autora-ask-pop"))) psHideHandles(); }, true);
  document.addEventListener("keydown", (e) => { if (!psDragging && !e.target?.closest?.("#autora-pmenu, #autora-ask-pop")) psHideHandles(); }, true);
  document.addEventListener("selectionchange", () => {
    if (psDragging || (ps && ps.mode) || menu.isOpen()) return;
    if (!psHandlesOn) { if (Date.now() - psTapAt < 700 && psPicked()?.collapsed) psShowHandles(); return; }
    const p = psPicked();
    if (!p) { psHideHandles(); return; }
    psPlaceHandles();
  });
  document.addEventListener("scroll", () => { if (psHandlesOn) psPlaceHandles(); }, { capture: true, passive: true });
  window.visualViewport?.addEventListener("resize", () => { if (psHandlesOn) psPlaceHandles(); });
  window.visualViewport?.addEventListener("scroll", () => { if (psHandlesOn) psPlaceHandles(); });
  const psFocusPage = () => {
    const s = psSurface();
    if (!s) return;
    if (psPicked()) { psSelect({ node: window.getSelection().anchorNode, offset: window.getSelection().anchorOffset }, { node: window.getSelection().focusNode, offset: window.getSelection().focusOffset }); }
    else {
      /* The editor's own caret first. Loading a document leaves it at the end, and an editor whose page is given a caret at its very start
         takes that for a slip of the browser's: it put its own back, and a long document opened scrolled to its last page. */
      s.editor?.commands?.setTextSelection?.(0);
      const first = s.querySelector(PS_BLOCK) || s;
      const walk = document.createTreeWalker(first, NodeFilter.SHOW_TEXT);
      const t = walk.nextNode();
      psSelect(t ? { node: t, offset: 0 } : { node: first, offset: 0 });
    }
    if (phone) setTimeout(() => { if (psPicked()) psShowHandles(); }, 60);
  };
  /* `busy`: a right-click heard now is only what a browser makes of a finger's long press. `justHeld`: the menu came up at a finger's
     lift a moment ago, and what the browser makes of that lift is not a press on it. */
  return { focusPage: psFocusPage, busy: () => pmHeld || !!ps || !!psDragging || Date.now() - psLiftAt < 900, justHeld: () => echo(pmHeldAt, 400) };
}

window.__autoraTouch = { hold, words };
})();
