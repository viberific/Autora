/*
 * The editor's commands, worked unseen (Documents, Sheets and Slides; docs/MODULES.md). GenOffice keeps them in two places: a
 * ribbon of tabs, and, in Documents and Slides, a right-click menu of its own for what is under the pointer. Neither is ever
 * shown. This file reads what both offer at a moment, presses one of their commands, and shows what a command opens (a grid of
 * sizes, a palette, a dialog) where the person chose it. menu-map.js says where each command goes in Autora's menu, and rail.js
 * draws that menu.
 */
(() => {
"use strict";
window.__autoraRibbon = ({ app, mine }) => {
  const root = document.documentElement;
  const RIBBON = ".ribbon, header.excel-header";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const style = document.createElement("style");
  style.textContent = `
    /* Out of the page's way and always as wide as it could ever need: at a piece's own width the editors fold groups of commands into
       one button, and which commands there are would depend on the size of the piece. */
    html.autora-rail-ui :is(.ribbon, header.excel-header) { position: fixed !important; left: 0 !important; top: 0 !important; right: auto !important; bottom: auto !important; width: 2600px !important; max-width: none !important;
      max-height: 0 !important; min-height: 0 !important; overflow: hidden !important; box-sizing: border-box; border: 0 !important; padding: 0 !important; visibility: hidden; pointer-events: none; }
    /* While a command needs it, it is laid out over the work, still unseen, with the button that is pressed where the person chose the
       command (lineUp), so what the button opens comes there. Over the editors' side panes (1000), as the menu is (rail.js). */
    html.autora-rail-ui.rail-ribbon :is(.ribbon, header.excel-header) { z-index: 19990; left: var(--rb-x, 8px) !important; top: var(--rb-y, 8px) !important; max-height: none !important; overflow: visible !important; }
    html.autora-rail-ui .ribbon-tabs { flex-wrap: nowrap; scrollbar-width: none; }
    html.autora-rail-ui .ribbon-tabs > * { flex: 0 0 auto; }
    html.autora-rail-ui.rail-ribbon .ribbon-body { overflow: visible !important; }
    /* What it opened (watch marks it) is seen: a list, a grid of sizes, a palette. A dialog a ribbon tab draws is seen whenever it is there. */
    html.autora-rail-ui :is(.ribbon, header.excel-header) :is([data-autora-open], .modal-backdrop, [role="dialog"], [role="alertdialog"]) { visibility: visible; pointer-events: auto; }
    /* The editor pins some of them to their button and hides them while it is out of sight, which the button always is. */
    html.autora-rail-ui :is(.ribbon, header.excel-header) [data-autora-open] { position-visibility: always !important; }
    html.autora-rail-ui :is(.ribbon, header.excel-header) [data-autora-open]:not(.modal-backdrop) { box-sizing: border-box; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px);
      box-shadow: var(--autora-shadow-lg, 0 16px 48px -10px #000); outline: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .16); border-radius: 10px; }
    /* A list read or used for the person: nothing of it is seen. */
    html.autora-quiet :is(.ribbon, header.excel-header) :is([data-autora-open], [data-autora-open] *) { visibility: hidden !important; }
    /* Sheets lays out in two rows, the ribbon's and the sheet's. Each is told its own, or the sheet would move up into the ribbon's (no
       height at all) now that the ribbon is not in its row. */
    html.autora-rail-ui .app-shell { grid-template-rows: 0 minmax(0, 1fr) !important; }
    html.autora-rail-ui .app-shell > header.excel-header { grid-row: 1; }
    html.autora-rail-ui .app-shell > .sheet-body { grid-row: 2; }
    html.autora-rail-ui .qa-btn, html.autora-rail-ui .autosave-toggle, html.autora-rail-ui .ribbon-tab-file { display: none !important; }
    /* The editor's own right-click menu is read, never seen (S-M7), and so is its File list. */
    html.autora-rail-ui .ctx-menu { visibility: hidden !important; pointer-events: none !important; }
    html.rail-listed .file-menu { opacity: 0 !important; }
  `;
  (document.head || root).appendChild(style);

  /* ---------------------------------------------------------------- one control */
  const isOn = (el) => !!el && (el.getAttribute("aria-pressed") === "true" || el.classList.contains("active") || el.classList.contains("is-active") || el.classList.contains("on") || el.matches(".pen-btn.down"));
  const isOff = (el) => !el || el.disabled || el.getAttribute("aria-disabled") === "true";
  const named = (el) => ["data-tip", "aria-label", "title"].map((a) => (el.getAttribute(a) || "").trim().toLowerCase()).filter(Boolean);
  /**
   * Press a button the way a hand does: some of the editors' buttons act on the press, not on the click. `hand`: this is the
   * command itself and not a step on the way to it, so it takes the focus as a real press would, from text being typed on a
   * slide too, which is when Slides writes that text down. A button that works on the text itself holds on to the focus (it
   * refuses the press), and then the text stays open.
   */
  function press(el, hand = false) {
    if (!el) return;
    const at = el.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, view: window, clientX: at.left + at.width / 2, clientY: at.top + at.height / 2, button: 0 };
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      const free = el.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, { ...init, pointerType: "mouse", isPrimary: true }) : new MouseEvent(type, init));
      const typed = document.activeElement;
      if (hand && type === "mousedown" && free && app === "slides" && typed instanceof HTMLElement && typed.isContentEditable && !el.closest("[data-keep-edit]")) typed.blur();
    }
    if (typeof el.click === "function") el.click(); else el.dispatchEvent(new MouseEvent("click", init));
  }
  /** The editor's button whose name starts with one of `starts` (is one of them, when `exact`: "Font" is not "Font color"), never one of ours and never an AI one. */
  function find(starts, exact = false) {
    for (const el of document.querySelectorAll("button, [role=button]")) {
      if (mine(el)) continue;
      const names = named(el);
      if (starts.some((s) => names.some((n) => (exact ? n === s : n.startsWith(s))))) return el;
    }
    return null;
  }
  /** The words on a control, without the glyph beside them ("Aa", "AB¹", an emoji): those are drawn as text too. */
  const GLYPH = ".rb-big-icon, .tool-icon-row, .tool-symbol, .ctx-key, .ctx-hint, .ctx-arrow, svg, i, kbd";
  function wordsOf(el) {
    let s = "";
    const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) s += c.nodeValue; else if (c.nodeType === 1 && !c.matches(GLYPH)) { s += " "; walk(c); } } };
    walk(el);
    return s.replace(/^[^\p{L}\p{N}#"]+/u, "").replace(/\s+/g, " ").trim();
  }
  /** What a ribbon control goes by: the start of its name, without the shortcut or the tip after it. */
  const FAMILY = /^(Entrance|Emphasis|Exit|Media|Motion path): (.+?) \((?:replaces|adds|append)/i;
  function short(el) {
    const shown = wordsOf(el);
    const names = ["data-tip", "aria-label", "title"].map((a) => (el.getAttribute(a) || "").trim()).filter(Boolean);
    // A drop-down that shows the choice in use has it as one of its names too ("General", "1pt"): it goes by the other.
    const said = (el.getAttribute("aria-haspopup") === "listbox" && names.find((s) => s !== shown)) || names[0] || "";
    // Its keys are not its name: "Paste Ctrl+V", or a tip that is nothing but them ("Ctrl+F").
    const tip = said.replace(/(^|\s+)(?:ctrl|shift|alt|cmd|⌘|⌥|⇧)[+\s]?\S*$/i, "").trim();
    // Slides' animations are named by their kind first: "Entrance: Fly In (replaces the shape's animations...".
    const kin = FAMILY.exec(tip);
    if (kin) return `${kin[1]} ${kin[2]}`;
    let nice = (tip || shown).split(/\s*[:—(]\s*/)[0].trim().replace(/^(insert|add|create)\s+(a|an|the)\s+/i, "").replace(/^(insert|add)\s+/i, "");
    if (nice.length > 24 && shown && shown.length <= 24) nice = shown;
    nice = nice.charAt(0).toUpperCase() + nice.slice(1);
    return nice.length > 24 ? `${nice.slice(0, 23)}…` : nice;
  }
  /** The keys a control's own tip gives: "Bold (Ctrl+B)", "Paste Ctrl+V", "From the start (F5; hidden slides skipped)". Not the ones it
      only speaks of ("Field (F9 to update)"). */
  const KEYS = "(?:(?:ctrl|alt|shift|cmd)\\+|[⌘⌥⇧])+[^\\s;,)]+|F\\d{1,2}";
  const KEY_IN = new RegExp(`\\((${KEYS})\\s*(?:[;,][^)]*)?\\)`, "i"), KEY_AFTER = new RegExp(`(?:^|\\s)(${KEYS})\\s*$`, "i");
  function keysOf(el) {
    for (const a of ["data-tip", "aria-label", "title"]) {
      const said = el.getAttribute(a) || "", m = KEY_IN.exec(said) || KEY_AFTER.exec(said);
      if (m) return m[1];
    }
    return "";
  }

  /* ---------------------------------------------------------------- the tabs */
  /* Which tab is open is read from the editor, never remembered: it opens one by itself when a table, a picture or a chart is
     picked, and takes it away again with the pick. */
  const tabEls = () => [...document.querySelectorAll(".ribbon-tabs button")].filter((b) => !mine(b) && !b.classList.contains("qa-btn") && !b.classList.contains("ribbon-tab-file"));
  const tabName = (b) => (b.textContent || "").trim().toLowerCase();
  const openTab = () => { const on = tabEls().find((b) => b.classList.contains("active")); return on ? tabName(on) : ""; };
  /** Opens a ribbon tab and waits for its controls, which the editor draws before its next task. The tab that is open is left
      alone: pressing it again folds the ribbon away. */
  async function showTab(name) {
    if (openTab() === name) return;
    press(tabEls().find((b) => tabName(b) === name) || null);
    for (let i = 0; i < 4 && openTab() !== name; i++) await null;
    for (let i = 0; i < 30 && openTab() && openTab() !== name; i++) await wait(10);
  }

  /**
   * The controls of the ribbon tab that is open, each with the id it keeps ("r:insert:chart"; a second one of the same name is
   * "...#2"). The arrow half of a split button is one of its own ("r:home:bullets ▾"): it opens a list the button does not. A field
   * to type a number in is "n:layout:indent left".
   */
  function controls() {
    const box = document.querySelector(RIBBON);
    if (!box) return [];
    const tab = openTab() || "home", out = [], count = new Map();
    const add = (kind, el, name, more) => {
      const base = `${kind}:${tab}:${name.toLowerCase()}`, n = (count.get(base) || 0) + 1;
      count.set(base, n);
      out.push({ id: n > 1 ? `${base}#${n}` : base, el, tab, name, names: named(el), on: isOn(el), off: isOff(el), key: keysOf(el), ...more });
    };
    for (const el of box.querySelectorAll("button, [role=button], .rb-caret-hit, input")) {
      if (mine(el) || el.closest(".ribbon-tabs, .qa-btn, [data-autora-hidden], [data-autora-open]") || el.classList.contains("ribbon-tab") || el.classList.contains("qa-btn")) continue;
      if (el.tagName === "INPUT") {
        const label = (el.getAttribute("aria-label") || wordsOf(el.closest("label") || el)).split(/\s*[:(]/)[0].trim();
        if (label && /^(text|number|checkbox)$/.test(el.type) && el.closest("label")) add("n", el, label.replace(/(pt|cm|s)$/, "").trim() || label, { value: el.type === "checkbox" ? el.checked : el.value, type: el.type });
        continue;
      }
      const half = el.classList.contains("rb-caret-hit") || (/caret/.test(el.className?.toString() || "") && !/command-row/.test(el.className?.toString() || ""));
      if (half) {
        const own = el.getAttribute("aria-label") || el.getAttribute("data-tip") || "";
        const main = el.classList.contains("rb-caret-hit") ? el.closest("button") : el.previousElementSibling?.matches?.("button") ? el.previousElementSibling : el.parentElement?.querySelector("button:not([class*=caret])");
        const name = (own && !/options$/i.test(own) ? own.split(/\s*[:—(]\s*/)[0] : main ? short(main) : "").trim();
        if (name) add("r", el, `${name} ▾`, { half: 1, off: isOff(el) || (el.classList.contains("rb-caret-hit") && isOff(main)) });
        continue;
      }
      const name = short(el);
      if (name.length > 1) add("r", el, name, { style: !!el.closest(".style-gallery") && !/more/.test(el.className?.toString() || ""), icon: el.querySelector("svg, img")?.outerHTML ?? "" });
    }
    return out;
  }
  /* What the last reading found, by id. `loose`: a ribbon with no tabs that open, where a command goes by its name alone. */
  let last = new Map(), loose = false;
  /** Everything the ribbon offers now, by id: each tab opened in turn, and Home again at the end. Quick (a few hundredths of a
      second), so it is read afresh each time the menu opens: what is picked decides which tabs there are and what is greyed.
      `only`: just the tab that is open, when the others must stay shut (a pen in use goes with its tab). */
  async function read(only = false) {
    const all = new Map(only ? last : []);
    const note = () => { for (const { el, ...c } of controls()) { void el; all.set(c.id, c); } };
    if (only) note();
    else {
      for (const tab of tabEls().map(tabName)) {
        await showTab(tab);
        if (openTab() === tab) note();
      }
      loose = !all.size;
      if (loose) note(); else await showTab("home");
    }
    last = all;
    return all;
  }
  /** What the last reading says of one of the menu's entries (menu-map.js: `at` is its tab and its name there), or null. */
  function seen(tool) {
    const kind = tool.field ? "n" : "r", id = `${kind}:${tool.at}`;
    return last.get(id) || (loose && last.get(`${kind}:home:${tool.at.slice(tool.at.indexOf(":") + 1)}`)) || null;
  }
  const tabOf = (tool) => (tool.at && !loose ? tool.at.slice(0, tool.at.indexOf(":")) : "");
  /** The colours a tab lays out as swatches, each called by its own code there ("#ff0000"). */
  const coloursOn = (tab) => [...last.values()].filter((c) => c.tab === tab && /^#[0-9a-f]{6}$/i.test(c.name)).map((c) => ({ at: c.id.slice(2), rgb: c.name, on: c.on }));
  /** The style cards of the document (Normal, Heading 1...), in the order its gallery has them. */
  const cards = () => [...last.values()].filter((c) => c.style);
  /** What was read that is not one of `known` (their ids), leaving out the colours and the cards: a command the map does not have. */
  const strays = (known) => [...last.values()].filter((c) => !known.has(c.id) && !c.style && !/^#[0-9a-f]{6}$/i.test(c.name));

  /* ---------------------------------------------------------------- what a command opens */
  /* What a command opens in the ribbon (a list under its button, a grid of sizes, a palette, a dialog that tab draws) is the
     editor's own, and is seen though the ribbon is not. While it is there the ribbon stays laid out, unseen, with the button
     where the person chose the command, and its tab stays open: the tab holds what it opened, so going back to another takes
     it away. `shown` is that command: its button, what it opened, and what watches for more. */
  let shown = null;
  const setAnchor = (on) => root.classList.toggle("rail-ribbon", on);
  /** What floats over the rest in something the editor has just added to its ribbon: a pop-up, and not a button drawn again. */
  function floating(el) {
    if (!(el instanceof HTMLElement) || el.closest("button")) return null;
    if (/^(absolute|fixed)$/.test(getComputedStyle(el).position)) return el;
    for (const c of el.children) { const p = floating(c); if (p) return p; }
    return null;
  }
  const moveRibbon = (x, y) => { root.style.setProperty("--rb-x", `${Math.round(x)}px`); root.style.setProperty("--rb-y", `${Math.round(y)}px`); };
  /** Puts the unseen ribbon so that `el` (the control about to be pressed) is where `at` is: what it opens comes under it. */
  function lineUp(el, at) {
    const box = el.closest(RIBBON);
    if (!box || !at) return;
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    moveRibbon(at.left - (r.left - b.left), at.top - (r.top - b.top));
  }
  /** Moves the ribbon until what it opened is inside the window. A dialog covers the window already. */
  function keepIn(pop) {
    const box = pop.closest(RIBBON);
    if (!box || pop.classList.contains("modal-backdrop")) return;
    const r = pop.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.width >= window.innerWidth && r.height >= window.innerHeight) return;
    const by = (lo, hi, size) => (hi > size - 8 ? Math.max(8 - lo, size - 8 - hi) : lo < 8 ? 8 - lo : 0);
    const dx = by(r.left, r.right, window.innerWidth), dy = by(r.top, r.bottom, window.innerHeight);
    if (dx || dy) moveRibbon(b.left + dx, b.top + dy);
  }
  /** Watches what the press of `button` opens in the ribbon, until it is gone. */
  function watch(button) {
    const box = button.closest(RIBBON);
    if (!box) return null;
    const it = { button, pops: new Set(), watch: null };
    it.watch = new MutationObserver((changes) => {
      for (const c of changes) for (const n of c.addedNodes) {
        // A choice made (a table put in) can open another tab: its controls are not something this command opened.
        if (!button.isConnected || !(n instanceof HTMLElement) || !n.isConnected || n.closest(".ribbon-tabs")) continue;
        const pop = floating(n);
        if (!pop) continue;
        pop.setAttribute("data-autora-open", "");
        it.pops.add(pop);
        setAnchor(true);
        keepIn(pop);
      }
      const had = it.pops.size;
      for (const p of it.pops) if (!p.isConnected) it.pops.delete(p);
      // Nothing of it left: the ribbon is out of the way again. Still watched, as a choice in a list can open another.
      if (had && !it.pops.size) setAnchor(false);
    });
    it.watch.observe(box, { childList: true, subtree: true });
    return it;
  }
  /** Nothing a command opened is wanted any more: what the editor left open goes with its tab (or by its own button on Home). */
  async function putAway() {
    const it = shown;
    shown = null;
    if (!it) return;
    it.watch.disconnect();
    setAnchor(false);
    if (![...it.pops].some((p) => p.isConnected)) return;
    if (openTab() && openTab() !== "home") await showTab("home");
    else if (it.button.isConnected) press(it.button);
  }
  /* The person moving on puts away what a command opened: a press in the work, Escape. The editor's own lists close by
     themselves then, so this only sees to one that did not. Only a real press: the ones this shim makes on the editor's
     buttons are not the person moving on (heard as such, they closed every list and dialog as it opened). */
  const elsewhere = (e) => e.isTrusted && !!shown && e.target instanceof Element && !mine(e.target)
    && !e.target.closest("[role=dialog], .modal, .modal-backdrop, #autora-pmenu") && ![...shown.pops].some((p) => p.contains(e.target));
  const moveOn = () => { const it = shown; setTimeout(() => { if (shown === it) void turn(putAway); }, 250); };
  document.addEventListener("pointerdown", (e) => { if (elsewhere(e)) moveOn(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && shown) moveOn(); }, true);

  /* One thing at a time: a command waits for the reading before it, and a list for the command. Everything that opens a tab or
     presses a button goes through here (rail.js). */
  let line = Promise.resolve();
  function turn(job) {
    const done = line.then(job);
    line = done.catch(() => undefined);
    return done;
  }

  /** The control an entry presses, on the tab that is open: by its id there, or by its name for the few that are on no tab. */
  function elOf(tool) {
    if (tool.name) return find([].concat(tool.name), !!tool.exact);
    const id = (seen(tool) || {}).id;
    return (id && (controls().find((c) => c.id === id) || {}).el) || null;
  }

  /** Presses an entry: the editor's own button, on its ribbon tab, with whatever it opens coming where `at` is. */
  async function run(tool, at = null) {
    if (tool.thumb || tool.file) { await runListed(tool); return; }
    await putAway();
    if (tabOf(tool)) await showTab(tabOf(tool));
    const el = elOf(tool);
    if (!el) return;
    shown = watch(el);
    if (shown) { setAnchor(true); lineUp(el, at); }
    press(el, true);
    // Drawn by the next frame, if it opens anything; a command that only does something leaves nothing laid out.
    await Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), wait(120)]);
    if (shown && !shown.pops.size) setAnchor(false);
  }

  /* ---------------------------------------------------------------- a drop-down's choices, in Autora's own menu (S-M3) */
  /** Opens a tool's list with nothing of it seen, and gives it to `use`. What `use` leaves open is closed again. */
  async function unseen(tool, use) {
    root.classList.add("autora-quiet");
    try {
      await putAway();
      if (tabOf(tool)) await showTab(tabOf(tool));
      const el = elOf(tool);
      if (!el || isOff(el)) return null;
      const it = watch(el);
      if (!it) return null;
      shown = it;
      press(el);
      for (let i = 0; i < 25 && !it.pops.size; i++) await (i < 6 ? null : wait(10));
      const pop = [...it.pops][0];
      const got = pop ? await use(pop, el) : null;
      for (let i = 0; i < 6; i++) await null;
      // Still open (it was only read): the same button closes it. A dialog the choice opened is the person's now, and stays.
      if (pop?.isConnected) press(el);
      for (let i = 0; i < 12 && pop?.isConnected; i++) await (i < 6 ? null : wait(10));
      if (![...it.pops].some((p) => p.isConnected)) { it.watch.disconnect(); if (shown === it) shown = null; setAnchor(false); }
      return got;
    } finally { root.classList.remove("autora-quiet"); }
  }
  /** One row of a list: the words it leads with, what is said after them, and whether it is the one in use. */
  function rowOf(el) {
    const parts = [];
    const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) { const s = c.nodeValue.replace(/\s+/g, " ").trim(); if (s) parts.push(s); } else if (c.nodeType === 1 && !c.matches("svg, img, i, kbd")) walk(c); } };
    walk(el);
    // A sample letter comes before the name of some ("A Dropped"): the name is what it is called.
    if (parts.length > 1 && parts[0].length === 1 && parts[0] !== "✓") parts.shift();
    const label = (parts[0] || "").replace(/\s*✓$/, "");
    return { el, label, hint: parts.slice(1).filter((s) => s !== "✓").join(" "), off: isOff(el),
      on: / *✓$/.test(parts.join(" ")) || el.getAttribute("aria-selected") === "true" || el.getAttribute("aria-checked") === "true" || el.classList.contains("active") || el.classList.contains("selected") };
  }
  const rowsIn = (pop) => {
    const all = [...pop.querySelectorAll("button, [role=option], [role^=menuitem]")];
    return all.filter((el) => !all.some((o) => o !== el && o.contains(el))).map(rowOf).filter((r) => r.label);
  };
  /** What a drop-down holds now: its choices, in words. Null when it holds none (a grid, a palette), which opens as itself. */
  const listOf = (tool) => unseen(tool, (pop, opener) => {
    const rows = rowsIn(pop).map(({ el, ...r }) => { void el; return r; });
    // Which one is in use may be said on the button only ("Margins — Narrow").
    const set = /\s—\s([^—]+)$/.exec(opener.closest("[data-tip]")?.getAttribute("data-tip") || "")?.[1];
    if (set && !rows.some((r) => r.on)) for (const r of rows) r.on = r.label === set;
    return rows.length ? rows : null;
  });
  /** Takes one of a drop-down's choices: the same row, by its words and its place. */
  const choose = (tool, row, i) => unseen(tool, (pop) => {
    const rows = rowsIn(pop), it = rows[i]?.label === row.label ? rows[i] : rows.find((r) => r.label === row.label);
    if (it && !it.off) press(it.el, true);
    return !!it;
  });
  /** Presses something inside what a tool opens, with nothing of it seen: `pick` finds it there (a colour in a palette). */
  const pickIn = (tool, pick) => unseen(tool, (pop) => { const el = pick(pop); if (el && !isOff(el)) press(el, true); return !!el; });
  /** Types into one of the ribbon's fields, or ticks it. */
  async function setField(tool, value) {
    if (tabOf(tool)) await showTab(tabOf(tool));
    const el = elOf(tool);
    if (!el || isOff(el)) return null;
    if (el.type === "checkbox") { if (el.checked !== !!value) el.click(); return el.checked; }
    el.focus({ preventScroll: true });
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(value));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    el.blur();
    for (let i = 0; i < 6; i++) await null;
    return (elOf(tool) || el).value;
  }

  /* ---------------------------------------------------------------- the editor's own right-click menu, and its File list */
  const ownMenu = () => document.querySelector(".ctx-menu:not(.ctx-submenu)");
  const ownRow = (el) => (el.matches("button") ? el : el.querySelector(":scope > button"));
  const lowered = (el) => wordsOf(el).toLowerCase();
  /** While the editor is being asked: the right-click it hears then is ours, and Autora's menu lets it through. */
  let asking = false;
  /** Asks the editor for its menu at a spot, as a right-click there would: it picks what is under the pointer, or keeps what is
      picked when the pointer is on it. With no spot it is asked for what is picked: at the caret, as the menu key would, or on a slide
      by a word of its own (office/patches/0005), which has nothing to hear the key when no text is being typed. */
  async function askOwn(spot) {
    const x = spot ? spot.x : 0, y = spot ? spot.y : 0;
    /* With no spot, whoever has the caret is asked. In a document that is not always the document: a dialog just closed, or a menu opened
       from the piece's handle, leaves the caret nowhere, and then half the commands were missing. */
    const page = app === "docs" && document.querySelector(".ProseMirror[contenteditable='true']");
    const el = spot ? (spot.el?.isConnected ? spot.el : document.elementFromPoint(x, y)) : page && !document.activeElement?.closest(".ProseMirror") ? page : document.activeElement;
    const told = !spot && app === "slides" && !(el instanceof HTMLElement && el.isContentEditable);
    if (told) window.dispatchEvent(new CustomEvent("autora:slides-ask"));
    else if (el) {
      asking = true;
      try { el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 2 })); }
      finally { asking = false; }
    }
    for (let i = 0; i < (told ? 20 : 6) && !ownMenu(); i++) await (i < 6 ? null : wait(4));
  }
  /** Opens one of its lists (Documents opens them under the pointer, Slides at a press) and gives the list. */
  async function openOwn(wrap) {
    const b = ownRow(wrap);
    if (!b || isOff(b)) return null;
    if (app === "slides") b.click();
    else b.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, view: window }));
    for (let i = 0; i < 25; i++) { const list = wrap.querySelector(".ctx-submenu"); if (list) return list; await (i < 4 ? null : wait(4)); }
    return null;
  }
  /** Closes it, each editor by the one thing that tells it nothing else: Slides hears its Escape first and keeps it. */
  function closeOwn() {
    if (!ownMenu()) return;
    if (app === "slides") { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); return; }
    // The styles pane's menu lies on a sheet of its own over the window, which is what hears the press.
    const on = document.querySelector(".styles-pane-menu-backdrop") || document;
    for (const type of ["mousedown", "mouseup"]) on.dispatchEvent(new MouseEvent(type, { bubbles: true, view: window }));
  }
  /**
   * What the editor's own menu offers for a spot, by the words of each entry ("c:edit hyperlink…"; one in a list is
   * "c:arrange>bring to front"). `lists` names the lists worth opening. The editor makes its pick on the way, so this comes
   * before the ribbon is read.
   */
  async function readOwn(spot, lists) {
    const out = new Map();
    await askOwn(spot);
    const menu = ownMenu();
    if (!menu) return out;
    for (const el of [...menu.children]) {
      const b = ownRow(el);
      if (!b) continue;
      const id = `c:${lowered(b)}`, inner = el !== b;
      if (!inner || !lists.has(id)) { out.set(id, { id, name: wordsOf(b), off: isOff(b), on: b.classList.contains("ctx-checked"), list: inner }); continue; }
      const list = await openOwn(el);
      for (const row of list ? list.querySelectorAll("button") : []) out.set(`${id}>${lowered(row)}`, { id: `${id}>${lowered(row)}`, name: wordsOf(row), off: isOff(row), on: row.classList.contains("ctx-checked") });
    }
    closeOwn();
    return out;
  }
  /** Presses one of its entries: the menu is asked for again at the same spot, since it went when it had been read. */
  async function pressOwn(id, spot) {
    await askOwn(spot);
    const menu = ownMenu();
    if (!menu) return false;
    const [first, second] = id.slice(2).split(">");
    const wrap = [...menu.children].find((el) => ownRow(el) && lowered(ownRow(el)) === first);
    const list = wrap && second ? await openOwn(wrap) : null;
    const el = second ? [...(list ? list.querySelectorAll("button") : [])].find((b) => lowered(b) === second) : wrap && ownRow(wrap);
    if (!el || isOff(el)) { closeOwn(); return false; }
    el.click();
    return true;
  }
  /** An entry of a list the editor opens itself (the slide list's menu, the File tab), by the words it shows. */
  async function pressListed(box, words) {
    for (let i = 0; i < 20; i++) {
      const el = [...document.querySelectorAll(`${box} button`)].find((b) => (b.textContent || "").trim().toLowerCase().startsWith(words));
      if (el) { if (!isOff(el)) press(el); return; }
      await wait(30);
    }
  }
  async function runListed(tool) {
    root.classList.add("rail-listed");
    try {
      if (tool.thumb) {
        const th = document.querySelector(".thumb.active, .sorter-item.active");
        if (!th) return;
        const at = th.getBoundingClientRect();
        await askOwn({ x: at.left + at.width / 2, y: at.top + at.height / 2, el: th });
        await pressListed(".ctx-menu", tool.thumb);
      } else {
        const tab = document.querySelector(".ribbon-tab-file");
        if (!tab) return;
        if (!document.querySelector(".file-menu")) tab.click();
        await pressListed(".file-menu", tool.file);
      }
    } finally {
      // What the entry opened (the editor's Print dialog) stays; a list left open because its entry was not there is put away.
      closeOwn();
      if (document.querySelector(".file-menu")) document.querySelector(".ribbon-tab-file")?.click();
      root.classList.remove("rail-listed");
    }
  }

  return { turn, find, press, isOn, isOff, keysOf, wait, openTab, showTab, tabs: () => tabEls().map(tabName), read, seen, coloursOn, cards, strays, run, putAway, listOf, choose, pickIn, setField, readOwn, pressOwn, asking: () => asking };
};
})();
