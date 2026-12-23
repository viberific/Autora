/*
 * The right-click menu of Documents, Sheets and Slides, and how GenOffice's editors sit in a piece (docs/PANACEA-SPEC.md, sections 4
 * and 5; docs/MODULES.md, "The office editors").
 *
 * The editor's ribbon, its own right-click menu, its status bar and its File tab are never seen. Everything they do is in one small
 * menu, opened by a right-click in the work (a long press on a phone, the menu key or Shift+F10) and gone the moment anything else
 * happens: Ask Autora on top, ten quick icons, All commands and Autora, the shape every piece's menu has (S-M2, S-M7; the page's own
 * is src/components/panacea/BoardMenu.tsx, and this one looks and moves as that does).
 *
 * Each time it opens, ribbon.js reads what the editor offers at that moment and menu-map.js says which group each command is in: an
 * entry is there when it can be used and not otherwise (S-M6). A command presses the editor's own button, so there is no second
 * bold; Save, Rename, Close and the like are asked of the page (op "piece"). Pins and habits are kept by the page (common.js,
 * "store"). ask.js is the Ask Autora box, touch.js a finger's picking of words. Only in the framed editor: the server's headless
 * render never gets any of it.
 */
(() => {
  "use strict";
  if (window.parent === window || typeof window.__autoraHeadless !== "undefined" || typeof window.__autoraHost === "function") return;
  let phone = false;
  try { phone = new URLSearchParams(location.search).get("phone") === "1"; } catch { /* no address: the desktop editor */ }
  const root = document.documentElement;
  const app = /\/(docs|sheets|slides)\//.exec(location.pathname)?.[1] ?? "docs";
  const DOC = app === "docs", SHEET = app === "sheets", DECK = app === "slides";
  const MAP = window.__autoraMenuMap[app];
  const WHAT = DOC ? "document" : SHEET ? "spreadsheet" : "presentation";
  root.classList.add("autora-rail-ui", phone ? "autora-phone" : "autora-desktop", `autora-${app}`);
  /* Slides (S-K3, Brian's answer 10): the slide list is a thin strip unless the person has widened it themselves. Written before
     the editor reads it, the first time only, so a width the person dragged to is kept. */
  if (DECK) {
    try { if (localStorage.getItem("ai-slides-thumbs-width") == null) localStorage.setItem("ai-slides-thumbs-width", "110"); } catch { /* no storage: the editor's own width */ }
  }
  // The ribbon starts open in the editor's own memory: its commands are only there to be pressed while it is.
  for (const key of ["aidocs.ribbonCollapsed", "ai-sheets-ribbon-collapsed", "ai-slides-ribbon-collapsed"]) {
    try { window.localStorage.setItem(key, "0"); } catch { /* no storage: the editor's default */ }
  }

  const style = document.createElement("style");
  style.textContent = `
    /* A side pane (Styles, Comments, the format pane) floats over the work: it never pushes the page or the slide sideways, so what is
       being worked on stays where it is. */
    html.autora-rail-ui :is(aside.styles-pane, aside.comments-pane, aside.format-pane, aside.nav-pane) {
      position: fixed !important; z-index: 60; box-sizing: border-box; border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .14) !important; border-radius: 12px; box-shadow: var(--autora-shadow-lg, 0 24px 60px -16px #000); overflow: hidden; }
    html.autora-desktop :is(aside.styles-pane, aside.comments-pane, aside.format-pane) { right: 12px; top: 12px; bottom: 12px; width: 300px !important; max-width: calc(100vw - 24px); }
    html.autora-desktop aside.nav-pane { left: 12px; top: 12px; bottom: 12px; }
    html.autora-phone :is(aside.styles-pane, aside.comments-pane, aside.format-pane, aside.nav-pane) { left: 8px; right: 8px; bottom: 8px; top: auto; width: auto !important; max-height: 55vh; }
    /* No status bar (S-K2, S-K3): its zoom is the wheel's, its word count and its notes are in the menu. */
    html.autora-rail-ui footer.status-bar { display: none !important; }
    html.autora-phone .slide-list { width: 76px !important; min-width: 0 !important; }
    html.autora-phone .thumb-resizer { display: none !important; }
    /* Sheets (S-K2, Brian's answer 9): the sheet tabs stay, and the formula bar with its name box shows only while a cell is being
       edited: slim, over that cell (the top of a phone's window, clear of the keyboard), never in a strip of its own over the
       grid. Parked off screen the rest of the time, so the editor keeps measuring it. */
    html.autora-sheets [data-u-comp="formula-bar"] { position: fixed !important; z-index: 72; left: -10000px; top: 0; width: min(560px, calc(100vw - 16px)) !important; box-sizing: border-box; border-radius: 8px; overflow: hidden; }
    html.autora-sheets body.autora-cell-edit [data-u-comp="formula-bar"] { left: var(--fb-x, 8px); top: var(--fb-y, 8px); box-shadow: 0 0 0 1px rgba(var(--autora-line-rgb, 255, 255, 255), .16), var(--autora-shadow-lg, 0 12px 32px -8px rgba(0, 0, 0, .55)); }
    html.autora-sheets [data-u-comp="formula-bar"] .goto-in-bar { display: none !important; } /* a second arrow by the name box's own: Go to a cell is in the menu */
    @keyframes autora-flash { 0%, 100% { box-shadow: 0 0 0 0 rgba(var(--autora-accent-rgb, 110, 91, 255), 0); } 30% { box-shadow: 0 0 0 4px rgba(var(--autora-accent-rgb, 110, 91, 255), .85); } }
    .autora-flash { animation: autora-flash 1.4s ease-in-out 2; border-radius: 6px; }
    /* A message the editor puts up for a moment ("Saved") sits at the foot of the window, centred, and never over the page itself. */
    html.autora-rail-ui :is([class*="toast"], [class*="Toast"]):not(html, body) { position: fixed !important; top: auto !important; left: 50% !important; right: auto !important; bottom: 12px !important; transform: translateX(-50%) !important; max-width: calc(100vw - 24px); z-index: 80; pointer-events: none; }

    /* A document is its page on the canvas, with no room of the editor's own around it; that there is more above or below is shown by
       the page itself, whose edge fades out there, and never by a bar beside it. */
    html.autora-docs #root { padding: 0 !important; }
    html.autora-docs .editor-scroll { padding: 0 !important; }
    html.autora-docs.autora-phone .editor-scroll { padding-bottom: 64px !important; } /* the last line, clear of the zoom at the foot */
    html.autora-docs, html.autora-docs body, html.autora-docs :is(.editor-scroll, .workspace) { background: transparent !important; }
    html.autora-docs .editor-scroll { scrollbar-width: none; --up: #000; --down: #000; }
    html.autora-docs .editor-scroll::-webkit-scrollbar { display: none; }
    html.autora-docs .editor-scroll:is(.pm-more-up, .pm-more-down) { -webkit-mask-image: linear-gradient(to bottom, var(--up), #000 28px, #000 calc(100% - 40px), var(--down)); mask-image: linear-gradient(to bottom, var(--up), #000 28px, #000 calc(100% - 40px), var(--down)); }
    html.autora-docs .editor-scroll.pm-more-up { --up: transparent; }
    html.autora-docs .editor-scroll.pm-more-down { --down: transparent; }

    /* The menu, as the page's own (BoardMenu, styles/18-panacea.css): the same panel, rows, icons and field, in the page's colours. It is
       over everything of the editors': a side pane (1000) or one of Univer's lists (10000) that covered part of it took its presses. */
    #autora-pmenu { --pm-line: var(--autora-border, rgba(255, 255, 255, .1)); --pm-text-2: var(--autora-text-2, #a8b0bf); --pm-text-3: var(--autora-text-3, #8b93a3); --pm-soft: var(--autora-accent-soft, rgba(127, 163, 184, .14)); --pm-accent: var(--autora-accent-light, #a7c3d6); --pm-bg: var(--autora-s2, #151824);
      position: fixed; inset: 0; z-index: 20000; pointer-events: none; color: var(--autora-text, #edeff5); font: calc(12px * var(--autora-ts, 1))/1.35 var(--autora-font, Inter, system-ui, sans-serif); }
    /* The words the menu is about, painted while the menu's field has the caret (paintPick). */
    ::highlight(autora-pick) { background-color: rgba(var(--autora-accent-rgb, 110, 91, 255), .35); }
    #autora-pmenu .autora-pickboxes > div { position: fixed; pointer-events: none; border-radius: 2px; background: rgba(var(--autora-accent-rgb, 110, 91, 255), .35); }
    #autora-pmenu .pm-panel { position: absolute; z-index: 1; pointer-events: auto; box-sizing: border-box; min-width: 176px; max-width: 248px; padding: 4px; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; scale: var(--pm-scale, 1); transform-origin: 0 0;
      border: 1px solid var(--autora-border-strong, rgba(255, 255, 255, .16)); border-radius: 12px; background: var(--pm-bg); box-shadow: var(--autora-shadow-lg, 0 24px 56px -14px rgba(0, 0, 0, .85), 0 4px 14px rgba(0, 0, 0, .5)); animation: pm-in .16s cubic-bezier(.32, .72, 0, 1); }
    #autora-pmenu .pm-panel::-webkit-scrollbar { display: none; }
    #autora-pmenu .pm-panel[data-depth="0"] { width: 248px; }
    /* A long panel has no bar: the edge that has more fades (S-M11). */
    #autora-pmenu .pm-panel::before, #autora-pmenu .pm-panel::after { content: ""; position: sticky; z-index: 2; display: block; height: 24px; pointer-events: none; opacity: 0; transition: opacity .12s; }
    #autora-pmenu .pm-panel::before { top: -4px; margin: -4px -4px -20px; background: linear-gradient(to bottom, var(--pm-bg), transparent); }
    #autora-pmenu .pm-panel::after { bottom: -4px; margin: -20px -4px -4px; background: linear-gradient(to top, var(--pm-bg), transparent); }
    #autora-pmenu .pm-panel.more-up::before, #autora-pmenu .pm-panel.more-down::after { opacity: 1; }
    @keyframes pm-in { from { opacity: 0; transform: translateY(4px); } }
    #autora-pmenu svg { width: 15px; height: 15px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
    #autora-pmenu .pm-launch { padding: 2px 2px 6px; margin-bottom: 4px; border-bottom: 1px solid var(--pm-line); }
    #autora-pmenu .pm-launch-in { width: 100%; height: 30px; box-sizing: border-box; padding: 0 8px; border: 1px solid var(--autora-border-strong, rgba(255, 255, 255, .16)); border-radius: 8px; background: rgba(var(--autora-line-rgb, 255, 255, 255), .04); color: inherit; font: inherit; }
    #autora-pmenu .pm-launch-in::placeholder { color: var(--pm-text-3); }
    #autora-pmenu .pm-launch-in:focus { outline: none; border-color: var(--pm-accent); }
    #autora-pmenu .pm-hits { display: flex; flex-direction: column; gap: 1px; margin-top: 4px; }
    #autora-pmenu [hidden] { display: none !important; }
    #autora-pmenu .pm-askrow { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 30px; padding: 4px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--pm-text-2); font: inherit; text-align: left; cursor: pointer; }
    #autora-pmenu .pm-askrow > svg { color: var(--pm-text-3); }
    #autora-pmenu .pm-askrow small { margin-left: 6px; font-size: .84em; color: var(--pm-text-3); }
    #autora-pmenu .pm-askrow:not(.pm-hitrow) { color: inherit; }
    #autora-pmenu .pm-hits:not([hidden]) + .pm-askrow { margin-top: 1px; border-top: 1px solid var(--pm-line); border-radius: 0 0 6px 6px; }
    #autora-pmenu .pm-askrow[aria-selected="true"], #autora-pmenu .pm-askrow[aria-selected="true"] > svg { background: var(--pm-soft); color: var(--pm-accent); }
    #autora-pmenu .pm-askrow[aria-selected="true"] > svg { background: none; }
    /* Two rows of five on every screen (the person's choice): the icons keep their size and their places. */
    #autora-pmenu .pm-icons { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 2px; padding: 0 0 4px; margin-bottom: 4px; border-bottom: 1px solid var(--pm-line); }
    #autora-pmenu .pm-icons button { position: relative; height: 34px; min-width: 0; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--pm-text-2); display: grid; place-items: center; cursor: pointer; }
    #autora-pmenu .pm-icons svg { width: 16px; height: 16px; }
    #autora-pmenu .pm-icons button:is(:hover, :focus-visible, [aria-pressed="true"]) { background: var(--pm-soft); color: var(--pm-accent); outline: none; }
    #autora-pmenu .pm-icons button:disabled { opacity: .45; cursor: default; background: transparent; color: var(--pm-text-2); }
    /* Why an icon is there (S-M2b): a dot for one the person pinned, a quieter one for one used often, none for a default. */
    #autora-pmenu .pm-why { position: absolute; top: 4px; right: 4px; width: 4px; height: 4px; border-radius: 50%; background: var(--pm-accent); opacity: .8; }
    #autora-pmenu .pm-why.used { background: var(--pm-text-2); opacity: .6; } #autora-pmenu .pm-why.default { display: none; }
    #autora-pmenu .pm-row { position: relative; display: flex; }
    #autora-pmenu .pm-row > button:first-child { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 7px 28px 7px 8px; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    #autora-pmenu .pm-row > button:first-child > svg { color: var(--pm-text-3); }
    #autora-pmenu .pm-row > .pm-plain:first-child { padding-right: 8px; }
    #autora-pmenu .pm-row > button:first-child:is(:hover, :focus-visible, .open) { background: var(--pm-soft); color: var(--pm-accent); outline: none; }
    #autora-pmenu .pm-row > button:first-child:disabled { opacity: .45; cursor: default; background: transparent; color: inherit; }
    #autora-pmenu .pm-row span, #autora-pmenu .pm-askrow span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #autora-pmenu .pm-row small { flex: none; max-width: 45%; font-size: .84em; color: var(--pm-text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #autora-pmenu kbd { flex: none; font: inherit; font-size: .84em; color: var(--pm-text-3); }
    #autora-pmenu .pm-check { display: none; }
    #autora-pmenu [aria-pressed="true"] > .pm-check { display: block; color: var(--pm-accent) !important; }
    /* A pin on every entry and every group (S-M5): seen while its row is pointed at or has the keys, and always once it is pinned. */
    #autora-pmenu .pm-pin { position: absolute; right: 4px; top: 50%; translate: 0 -50%; width: 22px; height: 22px; padding: 0; display: grid; place-items: center; border: 0; border-radius: 6px; background: transparent; color: var(--pm-text-3); cursor: pointer; opacity: 0; }
    #autora-pmenu .pm-pin svg { width: 12px; height: 12px; }
    #autora-pmenu .pm-group ~ .pm-pin { right: 22px; }
    #autora-pmenu .pm-row > .pm-group:first-child { padding-right: 8px; }
    #autora-pmenu .pm-row:is(:hover, :focus-within) .pm-pin { opacity: .7; }
    #autora-pmenu .pm-pin[aria-pressed="true"] { opacity: 1 !important; color: var(--pm-accent); }
    #autora-pmenu .pm-sep { height: 1px; margin: 4px 6px; background: var(--pm-line); }
    #autora-pmenu .pm-wait { padding: 7px 8px; color: var(--pm-text-3); }
    /* A value in the menu (S-M3): a stepper, a choice or swatches, under its entry. */
    #autora-pmenu .pm-ctl { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 2px 8px 8px 31px; }
    #autora-pmenu .pm-ctl button { min-height: 24px; padding: 2px 8px; border: 1px solid var(--pm-line); border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
    #autora-pmenu .pm-ctl button:is(:hover, :focus-visible) { background: var(--pm-soft); outline: none; }
    #autora-pmenu .pm-ctl button[aria-pressed="true"] { border-color: var(--pm-accent); box-shadow: inset 0 0 0 1px var(--pm-accent); }
    #autora-pmenu .pm-ctl.is-stepper button { width: 28px; padding: 0; }
    #autora-pmenu .pm-ctl-in { width: 56px; height: 26px; box-sizing: border-box; padding: 2px 6px; border: 1px solid var(--pm-line); border-radius: 6px; background: rgba(var(--autora-line-rgb, 255, 255, 255), .04); color: inherit; font: inherit; text-align: center; }
    #autora-pmenu .pm-ctl-in:focus { outline: none; border-color: var(--pm-accent); }
    #autora-pmenu .pm-ctl .pm-swatch { width: 22px; height: 22px; min-height: 0; padding: 0; border-radius: 50%; border: 1px solid var(--autora-border-strong, rgba(255, 255, 255, .16)); }
    #autora-pmenu .pm-ctl .pm-swatch.is-none { background: linear-gradient(135deg, transparent 46%, var(--autora-danger, #e5484d) 46%, var(--autora-danger, #e5484d) 54%, transparent 54%); }
    #autora-pmenu .pm-ctl .pm-more { width: 22px; height: 22px; min-height: 0; padding: 0; display: grid; place-items: center; border-radius: 50%; color: var(--pm-text-3); }
    /* A finger: the same menu (S-F2), with rows it can hit. No hover shows it a pin, and one that could not be seen was still there to be
       hit: it is always shown. The field is 16px, or an iPhone zooms the page into it; its hint is smaller, to be read whole. */
    @media (pointer: coarse) {
      #autora-pmenu :is(.pm-row > button:first-child, .pm-askrow) { min-height: 40px; }
      #autora-pmenu .pm-launch-in { height: 38px; font-size: 16px; }
      #autora-pmenu .pm-launch-in::placeholder { font-size: 13px; }
      #autora-pmenu .pm-pin { width: 34px; height: 34px; opacity: .45; }
      #autora-pmenu .pm-row > button:first-child { padding-right: 40px; }
      #autora-pmenu .pm-row > .pm-group:first-child { padding-right: 8px; }
      #autora-pmenu .pm-row > .pm-group:first-child:not(:last-child) > svg:last-child { margin-left: 34px; }
      #autora-pmenu .pm-ctl button { min-height: 34px; }
      #autora-pmenu .pm-ctl.is-stepper button { width: 38px; }
      #autora-pmenu .pm-ctl-in { height: 34px; font-size: 16px; }
      #autora-pmenu .pm-ctl { gap: 8px; padding-left: 12px; }
      #autora-pmenu .pm-ctl :is(.pm-swatch, .pm-more) { width: 30px; height: 30px; }
    }
    @media (prefers-reduced-motion: reduce) { #autora-pmenu * { animation: none !important; transition: none !important; } }
  `;
  (document.head || root).appendChild(style);

  const mine = (el) => !!el.closest("#autora-pmenu, #autora-ask-pop, #autora-touch") || el.classList.contains("ai-entry");
  const rb = window.__autoraRibbon({ app, mine });
  const glyph = (name, ink) => `<svg viewBox="0 0 24 24" aria-hidden="true">${(window.__autoraIcons || {})[name] || ""}${ink ? `<circle cx="19" cy="19" r="4" fill="${ink}" stroke-width="1"/>` : ""}</svg>`;
  /** Asks the page for something (src/components/OfficeWindow.tsx). Never fails: with no page there is nobody to ask. */
  const tell = (op, payload = {}) => { try { return Promise.resolve(window.__autora.host(op, payload)).catch(() => undefined); } catch { return Promise.resolve(undefined); } };
  const hear = (op, fn) => { try { window.__autora.onPush(op, fn); } catch { /* no page */ } };
  /** What the person pinned, what they use and what they have asked: kept by the page for the next visit. */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(`autora-piece-${app}-${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(`autora-piece-${app}-${k}`, JSON.stringify(v)); } catch { /* this session only */ } },
  };
  /** A phone or a touch screen, where the window losing the focus (the keyboard, the app switcher) is no reason to put the menu away. */
  const touch = () => phone || window.matchMedia("(pointer: coarse)").matches;
  /** The part of the screen a keyboard leaves: every panel is kept inside it (S-F2). */
  const view = () => { const v = window.visualViewport; return v ? { top: v.offsetTop, left: v.offsetLeft, width: v.width, height: v.height } : { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight }; };
  /* A piece is drawn at the canvas's zoom, and its menu with it. The menu keeps the size the page's own menus have on the screen, as
     far as the piece has room for it. */
  let zoom = 1;
  const scale = () => { const v = view(); return Math.max(0.5, Math.min(1 / zoom, 1.5, (v.width - 16) / 248, (v.height - 16) / 260)); };
  const askZoom = () => void tell("zoom").then((got) => { const z = Number(got?.zoom); if (!(z > 0) || Math.abs(z - zoom) < 0.005) return; zoom = z; menu?.place(); });
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || "");
  const keyLabel = (k) => (MAC ? k.replace(/Control\+/g, "⌃").replace(/Ctrl\+/g, "⌘").replace(/Alt\+/g, "⌥").replace(/Shift\+/g, "⇧") : k.replace("Control+", "Ctrl+"));

  /* ---------------------------------------------------------------- what is picked */
  const surface = () => document.querySelector('.ProseMirror[contenteditable="true"]') || document.querySelector(".ProseMirror");
  /** Slides: the text of a box while it is being typed in. */
  const typed = () => { const el = document.activeElement; return DECK && el instanceof HTMLElement && el.isContentEditable && !mine(el) ? el : null; };
  /** What the editor shows a tab of its own for, in the words the agent is told. */
  const ON_SLIDE = [["table design", "a table on the slide"], ["picture tools", "a picture on the slide"], ["chart design", "a chart on the slide"], ["shape tools", "a box or shape on the slide"]];
  /** What the person has picked, in a few words: some of the document, cells ("B2:D9"), what is picked on a slide. "" for nothing. */
  function picked() {
    if (SHEET) return String(document.querySelector("[data-u-comp='defined-name'] input")?.value || "").slice(0, 40);
    const el = DOC ? surface() : typed(), sel = window.getSelection();
    if (el && sel && !sel.isCollapsed && sel.anchorNode && el.contains(sel.anchorNode)) return String(sel).replace(/\s+/g, " ").trim().slice(0, 120);
    if (!DECK) return "";
    if (el) return "the text of a box on the slide";
    const tabs = rb.tabs();
    return (ON_SLIDE.find(([tab]) => tabs.includes(tab)) || ["", ""])[1];
  }
  /** Said to the page when it changes, at most once a second: the agent's briefing carries it. */
  let saidPick = "", saidAt = 0;
  const reportPick = () => {
    const pick = menu ? saidPick : picked(), now = Date.now();
    if (pick === saidPick || now - saidAt < 1000) return;
    saidPick = pick; saidAt = now;
    void tell("pick", { text: pick });
  };
  /** Where the caret or the picked words are on the screen, or null when they are not in the work. */
  function caretSpot() {
    const el = DOC ? surface() : typed(), sel = window.getSelection();
    if (!el || !sel || !sel.rangeCount || !sel.anchorNode || !el.contains(sel.anchorNode)) return null;
    const range = sel.getRangeAt(0);
    let r = range.getBoundingClientRect();
    if (!r.width && !r.height) r = range.getClientRects()[0] || r;
    // An empty line gives a caret no rectangle at all: the line's own box stands in for it.
    if (!r.width && !r.height) r = (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement)?.getBoundingClientRect() || r;
    return r.width || r.height ? r : null;
  }
  /** The picked cells as a part can name them: "B2:D9" (no whole rows or columns), with the sheet in front when the tab picked
      now is not the first ("Costs!B2:D9"). The tab is read from the sheet bar when it can be. */
  function partPicked() {
    const range = picked().toUpperCase().replace(/\$/g, "");
    if (!/^[A-Z]{1,3}\d{1,7}:[A-Z]{1,3}\d{1,7}$/.test(range)) return "";
    const tabs = [...document.querySelectorAll("[data-u-comp='slide-tab-item'], [class*='slide-tab-item']")];
    const on = tabs.find((t) => /active/i.test(String(t.className || "")) || t.getAttribute("aria-selected") === "true" || t.hasAttribute("data-active"));
    const name = on ? String(on.textContent || "").trim() : "";
    return on && tabs.indexOf(on) > 0 && /^[^!'[\]*?:/\\]{1,31}$/.test(name) ? `${name}!${range}` : range;
  }
  /** Documents: a pen in use. The editor puts it away when any other of its tabs is opened, so only its own is read then. */
  const drawing = () => DOC && rb.openTab() === "draw" && [...document.querySelectorAll(".ribbon button")].some((b) => rb.isOn(b) && /^(pen|highlighter|eraser)/i.test(b.getAttribute("data-tip") || ""));

  /* ---------------------------------------------------------------- the entries */
  /* What was read when the menu opened: what the editor's own menu had for the spot, the spot, and whether a slide has been copied. */
  let own = new Map(), about = null, slideCopied = false;
  /* What the page says of this piece: who writes its words (S-G1), whether its work can go into another now, whether it fills the board. */
  let writes = "agent", links = false, maxed = false;
  const pieceAct = (action, arg) => void tell("piece", arg === undefined ? { action } : { action, arg });
  /** The piece's own actions: the page does them, not the editor. */
  const ACTS = {
    save: ["Save", "save", "Ctrl+S"], rename: ["Rename", "pencil", "F2"], new: [`New ${WHAT}`, "file-plus"], load: ["Open a file…", "folder-open"], versions: ["History", "history"], duplicate: ["Duplicate", "copy"],
    download: [`Download .${DOC ? "docx" : SHEET ? "xlsx" : "pptx"}`, "download"], pdf: ["Save as PDF", "file-text"], control: ["Take control", "hand"], max: ["Maximise", "maximize"], close: ["Close", "x"], linkto: ["Link to…", "link"],
    // Back to the pictures of the pages, which only a phone has (DO-7).
    pages: ["Page view", "file"],
  };
  function pieceEntry(id) {
    const what = id.slice(1);
    if (what === "writes") return { id, label: "You write", icon: glyph("pencil"), on: writes === "person", stay: true, act: () => { writes = writes === "person" ? "agent" : "person"; pieceAct("writes"); } };
    if (what === "darkpages") { const pages = window.__autora.pages; return { id, label: "Dark pages", icon: glyph("moon"), says: "black white paper night", on: pages.dark(), stay: true, act: () => pages.choose(!pages.dark()) }; }
    /* A part of the sheet (LK-5, S-L1): the cells picked now, linked on their own, following them as rows go in above them. Offered
       only with a range picked and somewhere for it to go. */
    if (what === "linkpart") { const part = SHEET && links ? partPicked() : ""; return part ? { id, label: `Link ${part.replace(/^.*!/, "")} to…`, icon: glyph("link"), act: () => pieceAct("linkpart", part) } : null; }
    const a = ACTS[what];
    if (!a || (what === "pages" && !phone) || (what === "linkto" && !links)) return null;
    return what === "max" && maxed ? { id, label: "Restore", icon: glyph("minimize"), act: () => pieceAct("max") } : { id, label: a[0], icon: glyph(a[1]), key: a[2], act: () => pieceAct(what) };
  }

  /* Sheets has no buttons for its sheets, nor for rows and columns to hide: those were in Univer's own menus, which this one took the
     place of. office/patches/0006 hands over the commands (window.__autoraSheet). */
  let sheetNow = null;
  /** The sheet as it is, asked for once however many entries want it. */
  const sheet = () => { if (!sheetNow && window.__autoraSheet) { sheetNow = window.__autoraSheet.state(); queueMicrotask(() => { sheetNow = null; }); } return sheetNow; };
  /** How many rows (or columns) the picks take in: two cells of one row are one row. None when they are every one there is. */
  const covers = (picks, a, b) => { let n = 0, end = -1; for (const p of [...picks].sort((x, y) => x[a] - y[a])) { const from = Math.max(p[a], end + 1); if (p[b] >= from) { n += p[b] - from + 1; end = p[b]; } } return n; };
  const inPick = (s, what) => (what === "row" ? covers(s.rows, "startRow", "endRow") : covers(s.cols, "startColumn", "endColumn"));
  /** "Insert row", or "Insert 3 rows" with three picked. */
  const some = (label, what, n) => (n > 1 ? label.replace(what, `${n} ${what}s`) : label);
  /** The place in the workbook of the sheet shown just before or after the open one. */
  const next = (s, by) => { const to = s.seen[s.seen.findIndex((x) => x.id === s.on) + by]; return to && ["sheet.command.set-worksheet-order", { subUnitId: s.on, order: s.sheets.indexOf(to) }]; };
  const SHEETS = {
    "sheet:rename": [() => "Rename the sheet", "pencil", (s) => ["sheet.operation.rename-sheet", { subUnitId: s.on }]],
    "sheet:new": [() => "New sheet", "plus", (s) => ["sheet.command.insert-sheet", { index: s.sheets.findIndex((x) => x.id === s.on) + 1 }]],
    "sheet:copy": [() => "Duplicate the sheet", "copy", (s) => ["sheet.command.copy-sheet", { subUnitId: s.on }]],
    "sheet:left": [() => "Move it left", "arrow-left", (s) => next(s, -1)],
    "sheet:right": [() => "Move it right", "arrow-right", (s) => next(s, 1)],
    "sheet:hide": [() => "Hide the sheet", "eye-off", (s) => s.seen.length > 1 && ["sheet.command.set-worksheet-hidden", { subUnitId: s.on }]],
    "sheet:show": [() => "Show a hidden sheet", "eye", (s) => s.sheets.length > s.seen.length && s.sheets.filter((x) => x.hidden).map((x) => [x.name, ["sheet.command.set-worksheet-show", { subUnitId: x.id }]])],
    "sheet:delete": [() => "Delete the sheet", "trash-2", (s) => s.seen.length > 1 && ["sheet.command.remove-sheet", { subUnitId: s.on }]],
    "rows:hide": [(s) => some("Hide row", "row", inPick(s, "row")), "eye-off", (s) => s.rows.length > 0 && ["sheet.command.set-rows-hidden", { ranges: s.rows }]],
    "rows:show": [() => "Show the hidden rows", "eye", (s) => s.hiddenRows.length > 0 && ["sheet.command.set-specific-rows-visible", { ranges: s.hiddenRows }]],
    "cols:hide": [(s) => some("Hide column", "column", inPick(s, "column")), "eye-off", (s) => s.cols.length > 0 && ["sheet.command.set-col-hidden", { ranges: s.cols }]],
    "cols:show": [() => "Show the hidden columns", "eye", (s) => s.hiddenCols.length > 0 && ["sheet.command.set-col-visible-on-cols", { ranges: s.hiddenCols }]],
  };
  function sheetEntry(id) {
    const s = sheet(), it = SHEETS[id], does = s && it && it[2](s);
    if (!does) return null;
    const run = ([cmd, params]) => rb.turn(() => window.__autoraSheet.run(cmd, { unitId: s.unitId, subUnitId: s.on, ...params }));
    const e = { id, label: it[0](s), icon: glyph(it[1]) };
    // A choice of its own (which hidden sheet): beside the entry, as a drop-down's are.
    return Array.isArray(does[0]) ? { ...e, rows: () => does.map(([label]) => ({ label })), take: (_row, i) => run(does[i][1]) } : { ...e, act: () => run(does) };
  }

  /** What the editor says of an entry now, with how it is pressed; null when it does not offer it. */
  function offered(tool) {
    // Not a list of the same name: Delete is one entry for a heading in the list of headings, and a list for a table.
    const fromOwn = (words) => { const o = own.get(`c:${words}`); return o && !o.list && { ...o, on: o.on || /^unhide /.test(words), press: () => rb.pressOwn(o.id, about) }; };
    // Its own menu's, for what is under the pointer: a new slide between two others, and not after the one that is open.
    for (const words of tool.here || []) { const o = fromOwn(words); if (o) return { ...o, key: (rb.seen(tool) || {}).key }; }
    if (tool.own) return fromOwn(tool.own) || null;
    if (tool.thumb) {
      const o = fromOwn(tool.thumb) || fromOwn(([...own.keys()].find((k) => k.startsWith(`c:${tool.thumb}`)) || "c:").slice(2));
      if (o) return o;
      // Away from the slide list, its menu is asked for at the slide that is open.
      if (!document.querySelector(".thumb.active, .sorter-item.active")) return null;
      return { off: /^paste/.test(tool.thumb) && !slideCopied, press: () => rb.run(tool) };
    }
    if (tool.file) return document.querySelector(".ribbon-tab-file") ? { press: () => rb.run(tool) } : null;
    // A command of the menu bar the editor has on a desktop, which it is still listening for (docs.js, sheets.js).
    if (tool.menu) return window.__autoraMenu ? { press: () => window.__autoraMenu(tool.menu) } : null;
    if (tool.name) { const el = rb.find([].concat(tool.name), !!tool.exact); return el && { on: rb.isOn(el), off: rb.isOff(el), key: rb.keysOf(el), press: (at) => rb.run(tool, at) }; }
    const seen = tool.at && rb.seen(tool);
    return seen ? { ...seen, press: (at) => rb.run(tool, at) } : null;
  }
  /**
   * One entry ready to draw, or null when it is not for now: what cannot be used is left out and never greyed (S-M6), but for Undo and
   * Redo, which keep their place (S-W3). `act` runs it; `stay`, the menu is still there after (a switch, S-M3); `rows` and `take`, its
   * choices open beside it; `control`, its value is set under it.
   */
  function entryOf(tool) {
    if (typeof tool === "string") {
      if (tool === "ask") return { id: "ask", label: picked() ? "Ask Autora about this" : "Ask Autora", icon: glyph("sparkles"), act: (at) => ask.open(at) };
      return tool[0] === "@" ? pieceEntry(tool) : sheetEntry(tool);
    }
    if (tool.with && (rb.seen({ at: tool.with }) || { off: true }).off) return null;
    if (tool.needs && sheet() && !sheet().has[tool.needs]) return null;
    const e = { id: tool.id, label: tool.label, icon: glyph(tool.icon), says: tool.says };
    /* Rows or columns, as many as are picked. A whole row picked is every column, which says nothing of a column, and the other way
       about: what is about the other kind is not offered then. */
    if (tool.picks) { const s = sheet(), n = s ? inPick(s, tool.picks) : 1; if (!n) return null; e.label = some(tool.label, tool.picks, n); }
    if (tool.swatches) {
      const none = tool.none && rb.seen({ at: tool.none });
      const inks = [...rb.coloursOn(tool.swatches), ...(none ? [{ at: tool.none, rgb: "", on: false }] : [])];
      return inks.length ? { ...e, control: () => swatches(tool, inks.map((c) => ({ name: c.rgb || "None", rgb: c.rgb, on: c.on, set: () => rb.run({ at: c.at }) }))) } : null;
    }
    if (tool.chips) {
      const has = tool.chips.map(([at, label]) => ({ at, label, seen: rb.seen({ at }) })).filter((c) => c.seen && !c.seen.off);
      return has.length ? { ...e, control: () => choice(tool, has.map((c) => ({ label: c.label, on: c.seen.on, set: () => rb.run({ at: c.at }) }))) } : null;
    }
    if (tool.own && tool.own.endsWith(">*")) {
      const head = `c:${tool.own.slice(0, -1)}`, list = [...own.values()].filter((o) => o.id.startsWith(head));
      return list.length ? { ...e, rows: () => list.map((o) => ({ label: o.name, on: o.on, off: o.off })), take: (_row, i) => rb.turn(() => rb.pressOwn(list[i].id, about)) } : null;
    }
    const now = offered(tool);
    if (!now || (now.off && !tool.keep)) return null;
    e.key = now.key || tool.key || "";
    // A pen wears its ink: there are three alike but for that.
    if (tool.ink) e.icon = glyph(tool.icon, (/fill="(#[0-9a-f]{6})"/i.exec(now.icon || "") || [])[1]);
    e.off = !!now.off;
    e.act = (at) => rb.turn(() => now.press(at));
    if (tool.field && now.type === "checkbox") return { ...e, on: !!now.value, stay: true, act: () => rb.turn(() => rb.setField(tool, !(offered(tool) || now).value)) };
    if (tool.field) return { ...e, control: () => stepper(tool, { now: () => parseFloat((offered(tool) || now).value), set: (v) => rb.setField(tool, v), by: 0.5, least: 0 }) };
    if (tool.toggle) { e.on = !!now.on; e.stay = !MAP.shuts.test(tool.at || tool.id); }
    if (tool.list || tool.id === "fontfamily") { e.fonts = tool.id === "fontfamily"; e.rows = () => rb.turn(() => rb.listOf(tool)); e.take = (row, i) => rb.turn(() => rb.choose(tool, row, i)); }
    else if (tool.value) e.control = () => valueOf(tool);
    return e;
  }
  /** The document's own styles: Normal, its headings, its quotes, by the names it gives them. */
  const HEADING = /^heading (\d)$/i;
  const cardEntry = (c) => {
    const h = HEADING.exec(c.name);
    const icon = h ? `heading-${Math.min(6, Number(h[1]))}` : /title/i.test(c.name) ? "heading" : /quote/i.test(c.name) ? "quote" : /list/i.test(c.name) ? "list" : /normal|body|spacing|paragraph/i.test(c.name) ? "pilcrow" : "type";
    return { id: c.id, label: c.name, icon: glyph(icon), says: h ? `h${h[1]} head${h[1]} heading${h[1]}` : "", on: c.on, act: (at) => rb.turn(() => rb.run({ at: c.id.slice(2) }, at)) };
  };

  /** Every id the map has a place for, so what it does not know can be told apart. */
  const KNOWN = new Set();
  (function note(items) {
    for (const it of items) {
      if (typeof it === "string") continue;
      if (it.items) note(it.items);
      if (it.at) KNOWN.add(`${it.field ? "n" : "r"}:${it.at}`);
      if (it.none) KNOWN.add(`r:${it.none}`);
      for (const [at] of it.chips || []) KNOWN.add(`r:${at}`);
      for (const words of [it.own, it.thumb, ...(it.here || [])]) if (words) KNOWN.add(`c:${words}`);
    }
  })(MAP.groups);
  const known = (id) => KNOWN.has(id) || KNOWN.has(`${id.split(">")[0]}>*`) || MAP.leave.some((re) => re.test(id)) || (id.startsWith("c:") && [...KNOWN].some((k) => id.startsWith(k)));

  /** The groups as they are now, each with its entries and the groups inside it; one with nothing in it is not there. */
  function groupsNow() {
    const tabs = rb.tabs();
    const build = (g, path) => {
      const items = g.styles ? rb.cards().filter((c) => !c.off).map(cardEntry) : [];
      for (const it of g.items) {
        const got = it.items ? build(it, [...path, it.name]) : entryOf(it);
        // One entry left of a group inside this one is an entry here: no list of one to open.
        if (got) items.push(got.items?.length === 1 ? got.items[0] : got);
      }
      return items.length ? { id: `group:${path.join(">")}`, path, name: g.name, icon: g.icon, items } : null;
    };
    const out = MAP.groups.filter((g) => (!g.tab || tabs.includes(g.tab)) && !(g.hush && tabs.includes(g.hush))).map((g) => build(g, [g.name])).filter(Boolean);
    // What the right-click was on comes first: a sheet's own group, on its tab.
    const here = MAP.groups.find((g) => g.at && about?.el?.closest(g.at)), i = here ? out.findIndex((g) => g.name === here.name) : -1;
    if (i > 0) out.unshift(...out.splice(i, 1));
    /* A command this map does not have (an editor that was given a new one) is offered all the same, under More, rather than lost
       (S-P7); tests/ui-office-menu-map.test.ts fails while there is one. */
    const strays = [
      ...rb.strays(KNOWN).filter((c) => !known(c.id) && !c.off).map((c) => ({ id: c.id, label: c.name, icon: glyph("ellipsis"), act: (at) => rb.turn(() => rb.run({ at: c.id.slice(2), field: c.id[0] === "n" }, at)) })),
      ...[...own.values()].filter((o) => !known(o.id) && !o.off).map((o) => ({ id: o.id, label: o.name, icon: glyph("ellipsis"), act: () => rb.turn(() => rb.pressOwn(o.id, about)) })),
    ];
    if (strays.length) out.splice(-1, 0, { id: "group:More", path: ["More"], name: "More", icon: "ellipsis", items: strays });
    return out;
  }

  /* ---------------------------------------------------------------- values inside the menu (S-M3) */
  /* An entry that needs a value has its control right under it, and a change goes at once through the editor's own (unseen) control, so
     its undo, its tracked changes and You write see it as any other edit. The menu stays open. */
  const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
  // The editors' own swatches, matched by their colour: the palettes' standard row, and the highlighter's.
  const INKS = {
    color: [["Black", "rgb(0, 0, 0)"], ["Dark red", "rgb(192, 0, 0)"], ["Red", "rgb(255, 0, 0)"], ["Orange", "rgb(255, 192, 0)"], ["Green", "rgb(0, 176, 80)"], ["Light blue", "rgb(0, 176, 240)"], ["Blue", "rgb(0, 112, 192)"], ["Purple", "rgb(112, 48, 160)"], ["Automatic", ""]],
    highlight: [["Yellow", "rgb(255, 255, 0)"], ["Bright green", "rgb(0, 255, 0)"], ["Turquoise", "rgb(0, 255, 255)"], ["Pink", "rgb(255, 0, 255)"], ["Blue", "rgb(0, 0, 255)"], ["Red", "rgb(255, 0, 0)"], ["Grey", "rgb(192, 192, 192)"], ["No colour", ""]],
    fill: [["Yellow", "rgb(255, 255, 0)"], ["Light green", "rgb(146, 208, 80)"], ["Light blue", "rgb(0, 176, 240)"], ["Orange", "rgb(255, 192, 0)"], ["Red", "rgb(255, 0, 0)"], ["Green", "rgb(0, 176, 80)"], ["Blue", "rgb(0, 112, 192)"], ["Purple", "rgb(112, 48, 160)"], ["No fill", ""]],
  };
  const sizeField = () => [...document.querySelectorAll(DOC ? ".rb-font-size" : DECK ? ".rb-font-size input" : "input[aria-label='Font size']")].find((el) => !mine(el)) || null;
  async function setSize(v) {
    await rb.showTab("home");
    const el = sizeField();
    if (!el) return;
    if (SHEET) el.focus({ preventScroll: true });
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    if (!SHEET) return;
    /* A sheet's Enter blurs the field, and the blur is what applies the value. A field that could not take the focus (its ribbon is
       out of sight) is told it lost it, which applies the value all the same. */
    if (document.activeElement === el) el.blur(); else el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }
  /** What opens a colour's palette: the arrow beside the button, or the button itself. */
  const palette = (tool) => { const half = { ...tool, at: `${tool.at} ▾` }; return rb.seen(half) ? half : tool; };
  const setColour = (tool, rgb) => rb.pickIn(palette(tool), (pop) => [...pop.querySelectorAll("button")].find((b) => (rgb ? b.style.background === rgb || b.style.backgroundColor === rgb
    : /no colou?r|no fill|automatic/i.test(`${b.textContent} ${b.title} ${b.getAttribute("aria-label")}`))));

  const chip = (text, name) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; if (name) { b.setAttribute("aria-label", name); b.title = name; } hold(b); return b; };
  const control = (tool, kind) => { const box = document.createElement("div"); box.className = `pm-ctl is-${kind}`; box.dataset.ctl = tool.id; box.setAttribute("role", "group"); box.setAttribute("aria-label", tool.label); return box; };
  const press1 = (box, b) => box.querySelectorAll("[aria-pressed]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  /** The words stay picked while the menu is pressed: a press on it takes no focus from the work. */
  const hold = (el) => { el.addEventListener("pointerdown", (e) => e.preventDefault()); el.addEventListener("mousedown", (e) => e.preventDefault()); };
  /** A value goes through the editor like a command, one at a time, with text being typed on a slide still open after it. */
  const setting = (job) => { noteUse(null); void rb.turn(() => inText(job)).then(followWords); };

  function stepper(tool, { now, set, by = 1, least = 1, most = 9999, steps = null }) {
    const box = control(tool, "stepper");
    const field = document.createElement("input");
    const shown = () => { const v = now(); return Number.isFinite(v) ? String(v) : ""; };
    Object.assign(field, { type: "text", inputMode: "decimal", className: "pm-ctl-in", value: shown(), placeholder: "auto" });
    field.setAttribute("aria-label", tool.label);
    const go = (v) => { if (!(v >= least && v <= most)) { field.value = shown(); return; } field.value = String(v); setting(() => set(v)); };
    const from = () => { const v = parseFloat(field.value); return Number.isFinite(v) ? v : now() || least; };
    const down = chip("−", "Less"), up = chip("+", "More");
    down.addEventListener("click", () => { const v = from(); go(steps ? [...steps].reverse().find((x) => x < v) ?? Math.max(least, v - by) : Math.max(least, Math.round((v - by) * 100) / 100)); });
    up.addEventListener("click", () => { const v = from(); go(steps ? steps.find((x) => x > v) ?? Math.min(most, v + by) : Math.round((v + by) * 100) / 100); });
    field.addEventListener("keydown", (e) => {
      if (e.key === "Escape") return;
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); go(parseFloat(field.value)); }
    });
    box.append(down, field, up);
    return box;
  }
  function choice(tool, items) {
    const box = control(tool, "choice");
    for (const it of items) {
      const b = chip(it.label, `${tool.label} ${it.label}`);
      b.setAttribute("aria-pressed", String(!!it.on));
      b.addEventListener("click", () => { press1(box, b); setting(it.set); });
      box.append(b);
    }
    return box;
  }
  /** Colours: the ones reached for most, and the editor's whole palette behind the last. */
  function swatches(tool, items, more) {
    const box = control(tool, "swatches");
    for (const it of items) {
      const b = chip("", it.name);
      b.className = it.rgb ? "pm-swatch" : "pm-swatch is-none";
      if (it.rgb) b.style.background = it.rgb;
      b.setAttribute("aria-pressed", String(!!it.on));
      b.addEventListener("click", () => { press1(box, b); setting(it.set); });
      box.append(b);
    }
    if (more) {
      const b = chip("", "More colours…");
      b.className = "pm-more"; b.innerHTML = glyph("ellipsis");
      b.addEventListener("click", () => { const at = b.getBoundingClientRect(); closeMenu(); void rb.turn(() => rb.run(palette(tool), at)); });
      box.append(b);
    }
    return box;
  }
  function valueOf(tool) {
    if (tool.id === "fontsize") return stepper(tool, { now: () => parseFloat(sizeField()?.value) || 11, set: setSize, steps: SIZES, most: 400 });
    if (tool.id === "spacing") return choice(tool, ["1.0", "1.15", "1.5", "2.0", "2.5", "3.0"].map((v) => ({ label: v, set: () => rb.pickIn(tool, (pop) => [...pop.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(v))) })));
    return swatches(tool, INKS[tool.id].map(([name, rgb]) => ({ name, rgb, set: () => setColour(tool, rgb) })), true);
  }

  /* ---------------------------------------------------------------- finding one by typing (S-M9) */
  /* findCommands:begin */
  /**
   * How well an entry answers what was typed, lowest first: its name, one of the words it goes by ("b" is Bold, "h1" Heading 1), how
   * its name starts, then every word typed starting a word of its name, of what else it is called, of its group. A word in the middle
   * of another counts last. 9 is no answer.
   */
  function commandScore(typed, e) {
    const split = (s) => String(s || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const q = split(typed);
    if (!q.length) return 9;
    const name = split(e.label), all = [...name, ...split(e.says)];
    const starts = (words) => q.every((t) => words.some((w) => w.startsWith(t)));
    if (q.join(" ") === name.join(" ")) return 0;
    if (q.length === 1 && all.includes(q[0])) return 1;
    if (name.join(" ").startsWith(q.join(" "))) return 2;
    if (starts(name)) return 3;
    if (starts(all)) return 4;
    if (starts([...all, ...split(e.group)])) return 5;
    return q.length === 1 && q[0].length > 2 && all.some((w) => w.includes(q[0])) ? 6 : 9;
  }
  /** The best few for what was typed. Alike, the shorter name comes first and then the order of the menu, so a letter always lands on the same one. */
  function findCommands(typed, pool, limit = 3) {
    return pool.map((e, i) => ({ e, i, s: e.off ? 9 : commandScore(typed, e) })).filter((x) => x.s < 9)
      .sort((a, b) => a.s - b.s || a.e.label.length - b.e.label.length || a.i - b.i).slice(0, limit).map((x) => x.e);
  }
  /* findCommands:end */

  /* ---------------------------------------------------------------- the ten quick icons (S-M2a) */
  const SLOTS = 10, OFTEN = 3;
  const WHY = { pinned: "Pinned by you", used: "You use this often", default: `A default for ${WHAT}s` };
  /** What an entry was called before 0.9.513, so what a person had pinned stays where they put it. */
  const WAS = { h1: "r:home:heading 1", numbers: "numbering" };
  const pins = () => store.get("pins", []).map((id) => WAS[id] || id);
  const togglePin = (id) => { const p = pins(); store.set("pins", p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-SLOTS)); };
  const noteUse = (id) => { if (!id) return; window.__autoraHands?.asked(id); const u = store.get("use", {}); u[id] = (u[id] || 0) + 1; store.set("use", u); };
  /**
   * Which ten: the person's own pins first, then the defaults, then what they use most. One that cannot be used now is passed over.
   * A pin is only ever replaced by the person, never by use, so nothing they have learned to hit moves under their hand.
   */
  function quickRow(all) {
    const out = [];
    const add = (id, why) => { const e = all.get(id); if (e && !e.off && out.length < SLOTS && !out.some((x) => x.e.id === id)) out.push({ e, why }); };
    pins().forEach((id) => add(id, "pinned"));
    MAP.defaults.forEach((id) => add(id, "default"));
    Object.entries(store.get("use", {})).filter(([, n]) => n >= OFTEN).sort((a, b) => b[1] - a[1]).forEach(([id]) => add(id, "used"));
    return out;
  }

  /* ---------------------------------------------------------------- the words it was opened on */
  /** The words picked in a document, or the text being typed on a slide: the menu's own field takes the caret, so they are kept, painted
      while it is open, and given back. Cells picked in a table are the editor's own to keep: giving back a range would undo them. */
  function keepWords() {
    const el = DOC ? surface() : typed(), sel = window.getSelection();
    if (!el || !sel || !sel.rangeCount || !el.contains(sel.anchorNode) || el.querySelector(".selectedCell")) return el ? { el, range: null } : null;
    return { el, range: sel.getRangeAt(0).cloneRange() };
  }
  /** The same words where they are drawn now, by the document editor's own count of where they are: a paragraph that was given another
      spacing is drawn anew, and a range kept from before is empty then. */
  function wordsNow({ el, range }) {
    const view = range && DOC && el.editor?.view;
    if (!view) return range;
    try {
      const { from, to } = view.state.selection, a = view.domAtPos(from, 1), b = view.domAtPos(to, -1), r = document.createRange();
      r.setStart(a.node, a.offset);
      if (to > from) r.setEnd(b.node, b.offset);
      return r;
    } catch { return range; }
  }
  function giveWords(kept, focus) {
    if (!kept || !kept.el.isConnected) return;
    if (focus && document.activeElement !== kept.el) kept.el.focus({ preventScroll: true });
    const range = wordsNow(kept);
    if (!range) return;
    try { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range); } catch { /* the words went */ }
  }
  /** After a change with the menu still open: the words are painted where they are now. */
  function followWords() {
    if (!DOC || !menu?.words?.range) return;
    menu.words.range = wordsNow(menu.words);
    paintPick(menu.words.range, menu.el);
  }
  /** Does `job` with the caret back in text being typed on a slide: there the editor's buttons work on that text, and a press made
      while it does not have the caret ends the typing. */
  let atWork = 0;
  async function inText(job) {
    if (!DECK || !menu || !menu.words) return job();
    const field = document.activeElement;
    giveWords(menu.words, true);
    atWork += 1;
    try { return await job(); } finally {
      atWork -= 1;
      if (menu) { const now = keepWords(); if (now) menu.words = now; if (field instanceof HTMLElement && field.isConnected && !menu.byFinger) field.focus({ preventScroll: true }); }
    }
  }
  /* pickPaint:begin */
  /* The words a menu was opened on stay picked to the eye while it is open (the person, 2026-12-12: on a phone the text "doesn't
     stay highlighted purple, so can't see what text is highlighted"). A page has one selection, so the browser stops drawing the
     words' own once a field has the caret; they are painted instead (`::highlight(autora-pick)`). A browser that cannot paint a
     range gets boxes laid over the words. */
  const PICK_PAINT = "autora-pick";
  let pickBoxes = null;
  function unpaintPick() {
    try { if (typeof CSS !== "undefined" && CSS.highlights) CSS.highlights.delete(PICK_PAINT); } catch { /* not painted */ }
    pickBoxes?.remove(); pickBoxes = null;
  }
  /** Paints `range` (nothing for a bare caret); `into` holds the boxes where a range cannot be painted. */
  function paintPick(range, into) {
    unpaintPick();
    if (!range || range.collapsed) return;
    if (typeof Highlight === "function" && typeof CSS !== "undefined" && CSS.highlights) { CSS.highlights.set(PICK_PAINT, new Highlight(range)); return; }
    if (!into) return;
    pickBoxes = document.createElement("div");
    pickBoxes.className = "autora-pickboxes"; pickBoxes.setAttribute("aria-hidden", "true");
    for (const r of range.getClientRects()) {
      if (!r.width || !r.height) continue;
      const b = document.createElement("div");
      Object.assign(b.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      pickBoxes.appendChild(b);
    }
    into.prepend(pickBoxes);
  }
  /* pickPaint:end */

  /* ---------------------------------------------------------------- the menu */
  /** The open menu: its element, the words it is about, what had the keys before it, whether a finger opened it, and how it is put back in place. */
  let menu = null;
  /** Each opening has a number: one overtaken by a press, an Escape or another opening while the editor was being read is not drawn. */
  let opening = 0;
  function closeMenu() {
    opening += 1;
    if (!menu) return;
    const was = menu, hadFocus = !!document.activeElement && was.el.contains(document.activeElement);
    menu = null;
    unpaintPick();
    was.el.remove();
    was.gone();
    // Opened by a finger, closing gives the page no caret, so no keyboard comes up behind it.
    const back = hadFocus && !was.byFinger;
    // A command still at work on the text has the caret and the words in it already: the ones kept are from before it, and would be gone.
    if (was.words && !atWork) giveWords(was.words, back);
    // Cells, or a slide with nothing being typed: the keys go on to where they went before, so Ctrl+Z and the arrows work at once.
    else if (!was.words && back && was.from instanceof HTMLElement && was.from !== document.body && was.from.isConnected) was.from.focus({ preventScroll: true });
  }
  /**
   * Opens it at a place in the window. `spot`: what it is about, where a right-click or a finger was, and which the editor is asked
   * about; without one (from the keys, from the piece's handle, for words a finger picked) it is about what is picked already.
   */
  async function openMenu(x, y, { finger = false, spot = null, open = null } = {}) {
    closeMenu(); ask.close();
    const n = opening;
    /* Words picked this very moment (a double press, a finger's lift) are not yet the document editor's: it hears of a pick a little later,
       when the menu has the caret already. It is told to look now, or a command would work on what was picked before. */
    const looks = DOC && surface()?.editor?.view?.domObserver;
    if (looks) { looks.forceFlush(); looks.flush(); }
    askZoom();
    await rb.turn(async () => {
      if (n !== opening) return;
      await rb.putAway();
      about = spot;
      const pen = drawing();
      own = SHEET || pen ? new Map() : await rb.readOwn(spot, new Set(MAP.lists));
      // A right press on a sheet moves its pick a moment later: what applies is read once it has.
      if (SHEET && spot) await rb.wait(60);
      if (DECK && window.slidesApi?.hasSlideClipboard) slideCopied = await Promise.resolve(window.slidesApi.hasSlideClipboard()).catch(() => false);
      await rb.read(pen);
    });
    if (n !== opening) return;
    draw(x, y, finger);
    if (open) menu.openPath(open);
  }

  /* Where the pointer last really went. A menu that comes up or grows under a pointer at rest is told the pointer has entered it: that
     is not a person pointing at a row, and it closed the group just opened from the keys. */
  let real = false, last = { x: NaN, y: NaN };
  window.addEventListener("pointermove", (e) => { real = e.clientX !== last.x || e.clientY !== last.y; last = { x: e.clientX, y: e.clientY }; }, true);

  function draw(x, y, finger) {
    const pick = picked(), words = keepWords();
    const groups = groupsNow();
    const all = new Map();
    const gather = (g) => { for (const it of g.items) { if (it.items) gather(it); else if (!all.has(it.id)) all.set(it.id, { ...it, group: g.name }); } if (!all.has(g.id)) all.set(g.id, { id: g.id, label: g.name, icon: glyph(g.icon), path: g.path }); };
    groups.forEach(gather);
    const row = quickRow(all);

    const el = document.createElement("div");
    el.id = "autora-pmenu";
    // Text being typed on a slide stays open while the caret is in here (Slides' own mark for its pop-ups).
    if (DECK) el.setAttribute("data-keep-edit", "");
    const panels = [];
    let hover = 0, over = null;

    const at = (b) => { const r = b.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    /** Runs an entry: the menu goes, or stays with every switch in it read again (S-M3). */
    const fire = (e, b) => {
      if (e.path) { openPath(e.path); return; }
      noteUse(e.id);
      const from = at(b);
      if (!e.stay) { closeMenu(); void e.act(from); return; }
      void inText(() => e.act(from)).then(() => rb.turn(() => rb.read(true))).then(() => {
        if (!menu || menu.el !== el) return;
        followWords();
        const now = new Map();
        const walk = (g) => { for (const it of g.items) { if (it.items) walk(it); else now.set(it.id, it); } };
        groupsNow().forEach(walk);
        for (const b2 of el.querySelectorAll("[data-entry][aria-pressed]")) { const it = now.get(b2.dataset.entry); if (it && it.on !== undefined) b2.setAttribute("aria-pressed", String(!!it.on)); }
      });
    };

    const items = (pn) => [...pn.querySelectorAll(":scope > .pm-row > button:first-child, :scope > .pm-icons button")].filter((b) => !b.disabled && !b.hidden);
    const edges = (pn) => { pn.classList.toggle("more-up", pn.scrollTop > 2); pn.classList.toggle("more-down", pn.scrollTop + pn.clientHeight < pn.scrollHeight - 2); };
    const panel = (depth, title) => {
      const pn = document.createElement("div");
      pn.className = "pm-panel"; pn.dataset.depth = String(depth);
      pn.setAttribute("role", "menu"); pn.setAttribute("aria-label", title);
      pn.addEventListener("pointerdown", (e) => { if (!(e.target instanceof Element && e.target.closest(".pm-launch-in, .pm-ctl-in"))) e.preventDefault(); });
      pn.addEventListener("keydown", (e) => keys(e, pn, depth));
      pn.addEventListener("scroll", () => edges(pn), { passive: true });
      return pn;
    };
    const trim = (depth) => {
      while (panels.length > depth + 1) panels.pop().remove();
      panels[depth]?.querySelectorAll(".open").forEach((r) => { r.classList.remove("open"); r.setAttribute("aria-expanded", "false"); });
    };
    /** Back to the panel before, on the row that opened this one. */
    const back = (depth) => { const opener = panels[depth - 1].querySelector(".open"); trim(depth - 1); opener?.focus(); };
    /** Pointing at a row, after a short rest: longer while another group is open, since the pointer crosses other rows on its way to that
        group's entries and they must not snatch it away. */
    const pointed = (b, depth, act) => {
      b.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "mouse" || over === b || !real) return;
        over = b;
        clearTimeout(hover);
        const other = panels.length > depth + 1;
        if (!act && !other) return;
        hover = setTimeout(() => { if (menu?.el !== el || over !== b) return; if (act) act(); else trim(depth); }, other ? 280 : 90);
      });
      b.addEventListener("pointerleave", () => { if (over === b) { over = null; clearTimeout(hover); } });
    };
    const pinOf = (id, label) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "pm-pin"; b.tabIndex = -1; b.innerHTML = glyph("pin");
      const paint = () => { const on = pins().includes(id); b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-label", `${on ? "Unpin" : "Pin"} ${label}`); b.title = on ? "Unpin (P)" : "Pin to the top (P)"; };
      paint(); hold(b);
      b.addEventListener("click", (ev) => { ev.stopPropagation(); togglePin(id); paint(); });
      return b;
    };
    /** One row: its icon, its name, its keys and its pin; a chevron when it opens something beside it. */
    const rowOf = (label, icon, { key = "", hint = "", opens = false, on, id, pin = true } = {}) => {
      const r = document.createElement("div"); r.className = "pm-row";
      const b = document.createElement("button"); b.type = "button";
      b.setAttribute("role", on !== undefined ? "menuitemcheckbox" : "menuitem");
      b.innerHTML = `${icon}<span></span>${hint ? "<small></small>" : ""}${on !== undefined ? glyph("check").replace("<svg", '<svg class="pm-check"') : ""}${key && !phone ? "<kbd></kbd>" : ""}${opens ? glyph("chevron-right") : ""}`;
      b.querySelector("span").textContent = label;
      if (hint) b.querySelector("small").textContent = hint;
      if (key && !phone) b.querySelector("kbd").textContent = keyLabel(key);
      if (on !== undefined) b.setAttribute("aria-pressed", String(!!on));
      if (opens) { b.classList.add("pm-group"); b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false"); }
      if (!pin) b.classList.add("pm-plain");
      hold(b);
      r.append(b);
      if (pin) r.append(pinOf(id, label));
      return { r, b };
    };
    /** Opens a panel beside a row: at the right, or the left, or over the menu a little in when there is no room (a phone). */
    const beside = (b, depth, title, fill) => {
      trim(depth);
      b.classList.add("open"); b.setAttribute("aria-expanded", "true");
      const pn = panel(depth + 1, title);
      fill(pn);
      el.append(pn); panels.push(pn);
      set(pn, b, depth);
      return pn;
    };
    const set = (pn, b, depth) => {
      const v = view(), s = scale(), right = v.left + v.width - 8, bottom = v.top + v.height - 8;
      pn.style.maxHeight = `${Math.round(Math.min(560, (v.height - 16) / s))}px`;
      const w = pn.offsetWidth * s, h = pn.offsetHeight * s, r = b.getBoundingClientRect(), p = panels[depth].getBoundingClientRect();
      let left = p.right + 4;
      if (left + w > right) left = p.left - w - 4;
      if (left < v.left + 8) left = Math.max(v.left + 8, right - w);
      pn.style.left = `${Math.round(left)}px`;
      pn.style.top = `${Math.round(Math.max(v.top + 8, Math.min(r.top - 5 * s, bottom - h)))}px`;
      edges(pn);
    };

    /** A group: its entries, then what is inside it, in the order the map has them. */
    const groupRow = (g, depth) => {
      const top = g.name === "All commands";
      const { r, b } = rowOf(g.name, glyph(g.icon), { opens: true, id: g.id, pin: !top });
      b.dataset.group = g.name;
      const open = (focus) => {
        if (b.classList.contains("open") && panels.length > depth + 1) { if (focus) items(panels[depth + 1])[0]?.focus(); return; }
        const pn = beside(b, depth, g.name, (into) => {
          for (const it of g.items) into.append(...(it.items ? [groupRow(it, depth + 1)] : entryRow(it, depth + 1)));
          if (top) into.append(...resetRow());
        });
        if (focus) items(pn)[0]?.focus({ preventScroll: true });
      };
      pointed(b, depth, () => open(false));
      b.addEventListener("click", () => open(true));
      return r;
    };
    const entryRow = (e, depth) => {
      const { r, b } = rowOf(e.label, e.icon, { key: e.key, opens: !!e.rows, on: e.on, id: e.id });
      b.dataset.entry = e.id; b.disabled = !!e.off;
      if (e.rows) {
        const open = (focus) => void list(e, b, depth, focus);
        pointed(b, depth, () => open(false));
        b.addEventListener("click", () => open(true));
        return [r];
      }
      pointed(b, depth, null);
      const ctl = e.control ? e.control() : null;
      // An entry that takes a value has its control under it, and its row points at the control.
      b.addEventListener("click", () => (ctl ? ctl.querySelector("input, button")?.focus() : fire(e, b)));
      return ctl ? [r, ctl] : [r];
    };
    /** A drop-down's choices, beside its entry (S-M3). One that is no list (a grid of sizes, a palette) opens as the editor draws it. */
    const list = async (e, b, depth, focus) => {
      if (b.classList.contains("open") && panels.length > depth + 1) { if (focus) items(panels[depth + 1])[0]?.focus(); return; }
      const pn = beside(b, depth, e.label, (into) => { const w = document.createElement("div"); w.className = "pm-wait"; w.textContent = "…"; into.append(w); });
      const rows = await inText(e.rows);
      if (menu?.el !== el || !pn.isConnected) return;
      if (!rows) { trim(depth); if (focus) fire({ ...e, stay: false }, b); return; }
      pn.textContent = "";
      const ticks = rows.some((x) => x.on);
      rows.forEach((x, i) => {
        const { r, b: c } = rowOf(x.label, "", { hint: x.hint && x.hint.length < 28 ? x.hint : "", on: ticks ? !!x.on : undefined, pin: false });
        if (e.fonts) c.querySelector("span").style.fontFamily = `"${x.label}", sans-serif`;
        c.dataset.choice = x.label; c.disabled = !!x.off;
        c.addEventListener("click", () => { noteUse(e.id); closeMenu(); void e.take(x, i); });
        pn.append(r);
      });
      set(pn, b, depth);
      const now = pn.querySelector('[aria-pressed="true"]');
      if (now) pn.scrollTop = now.parentElement.offsetTop - pn.clientHeight / 2;
      edges(pn);
      if (focus) (now || items(pn)[0])?.focus({ preventScroll: true });
    };
    /** The person can put the quick icons back as they came (S-M5): at the foot of All commands, where every group is. */
    const resetRow = () => {
      const sep = document.createElement("div"); sep.className = "pm-sep"; sep.setAttribute("role", "separator");
      const { r, b } = rowOf("Reset quick icons", glyph("rotate-ccw"), { pin: false });
      b.dataset.entry = "reset-pins"; b.disabled = !pins().length;
      pointed(b, 1, null);
      b.addEventListener("click", () => { store.set("pins", []); redraw(); });
      return [sep, r];
    };
    const redraw = () => { closeMenu(); draw(x, y, finger); };
    const openPath = (path) => {
      const names = path[0] === "Autora" ? path : ["All commands", ...path];
      names.forEach((name, d) => panels[d]?.querySelector(`:scope > .pm-row > [data-group="${CSS.escape(name)}"]`)?.click());
    };

    /* The top: Ask Autora, which is also how anything is found by typing (S-M9). It resolves with no model, so "bold" is Bold before a
       finger leaves the key; what matches nothing goes to Autora with what was picked. */
    const main = panel(0, pick ? `Menu for “${pick.slice(0, 40)}”` : `${WHAT[0].toUpperCase()}${WHAT.slice(1)}`);
    const launch = document.createElement("div"); launch.className = "pm-launch";
    const field = document.createElement("input");
    Object.assign(field, { type: "text", className: "pm-launch-in", autocomplete: "off", spellcheck: false, placeholder: "Type a command, or ask Autora…" });
    field.setAttribute("aria-label", "Type a command, or ask Autora"); field.setAttribute("aria-autocomplete", "list");
    const found = document.createElement("div"); found.className = "pm-hits"; found.hidden = true;
    found.setAttribute("role", "listbox"); found.setAttribute("aria-label", "Matching commands");
    const askRow = document.createElement("button"); askRow.type = "button"; askRow.className = "pm-askrow"; askRow.hidden = true; askRow.tabIndex = -1;
    askRow.setAttribute("role", "option"); askRow.innerHTML = `${glyph("sparkles")}<span></span>`;
    launch.append(field, found, askRow);
    main.append(launch);
    let hits = [], chosen = 0;
    const send = () => { const said = field.value.trim(), range = menu?.words?.range; closeMenu(); ask.send(said, pick, range); };
    const choose = (i) => {
      chosen = i;
      [...found.children, askRow].forEach((b, j) => { b.setAttribute("aria-selected", String(j === i)); });
      const on = [...found.children, askRow][i];
      if (on?.id) field.setAttribute("aria-activedescendant", on.id); else field.removeAttribute("aria-activedescendant");
    };
    const take = (e, b) => { field.value = ""; if (e.rows || e.control || e.path) { search(); openTo(e); } else fire(e, b); };
    /** An entry found that opens something, or takes a value: the menu at its group, with it in the keys. */
    const openTo = (e) => {
      if (e.path) { openPath(e.path); return; }
      const home = groups.map(function where(g) { for (const it of g.items) { if (it.items) { const p = where(it); if (p) return p; } else if (it.id === e.id) return g.path; } return null; }).find(Boolean);
      if (!home) return;
      openPath(home);
      const b = panels[panels.length - 1].querySelector(`[data-entry="${CSS.escape(e.id)}"]`);
      b?.scrollIntoView({ block: "nearest" });
      b?.click();
    };
    const search = () => {
      const q = field.value.trim();
      hits = q ? findCommands(q, [...all.values()]) : [];
      found.textContent = ""; found.hidden = !hits.length;
      hits.forEach((e, i) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "pm-askrow pm-hitrow"; b.id = `pm-hit-${i}`; b.tabIndex = -1; b.dataset.hit = e.id;
        b.setAttribute("role", "option");
        b.innerHTML = `${e.icon}<span></span>${e.key && !phone ? "<kbd></kbd>" : ""}`;
        b.querySelector("span").append(e.label, ...(e.group ? [Object.assign(document.createElement("small"), { textContent: e.group })] : []));
        if (e.key && !phone) b.querySelector("kbd").textContent = keyLabel(e.key);
        hold(b);
        b.addEventListener("pointermove", () => { if (real) choose(i); });
        b.addEventListener("click", () => take(e, b));
        found.append(b);
      });
      askRow.id = "pm-hit-ask"; askRow.hidden = !q;
      askRow.querySelector("span").textContent = `Ask Autora: “${q}”`;
      if (q) trim(0);
      choose(0);
      place();
    };
    askRow.addEventListener("pointermove", () => { if (real) choose(hits.length); });
    askRow.addEventListener("click", send); hold(askRow);
    pointed(field, 0, null);
    field.addEventListener("input", search);
    field.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !field.value) { shortcut(e); return; }
      // Whatever it does with the key, the panel (keys) must not do it again.
      e.stopPropagation();
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        if (hits[chosen]) take(hits[chosen], found.children[chosen]); else if (field.value.trim()) send();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const many = hits.length + 1;
        if (field.value.trim()) choose((chosen + (e.key === "ArrowDown" ? 1 : -1) + many) % many);
        else { const rows = items(main); (e.key === "ArrowDown" ? rows[0] : rows[rows.length - 1])?.focus({ preventScroll: true }); }
      } else if (e.key === "Escape") { e.preventDefault(); if (field.value) { field.value = ""; search(); } else closeMenu(); }
    });
    /** One of the editor's own shortcuts, pressed while nothing is typed, is for the editor: the menu goes and the command is done. Cut,
        copy and paste are the browser's own to do, and go through to the work as they were pressed. */
    const shortcut = (e) => {
      e.stopPropagation();
      if (["Control", "Meta", "Shift"].includes(e.key)) return;
      const combo = `${e.ctrlKey || e.metaKey ? "Ctrl+" : ""}${e.shiftKey ? "Shift+" : ""}${e.key.length === 1 ? e.key.toUpperCase() : e.key}`;
      const it = [...all.values()].find((x) => x.act && !x.off && x.key && x.key.replace(/⌘|Control\+/g, "Ctrl+").replace(/⇧/g, "Shift+").toUpperCase() === combo.toUpperCase());
      const native = /^[xcva]$/i.test(e.key) && !e.shiftKey;
      closeMenu();
      if (!it || native) return;
      e.preventDefault();
      void it.act({ left: x, top: y, right: x, bottom: y, width: 0, height: 0 });
    };

    if (row.length) {
      const icons = document.createElement("div"); icons.className = "pm-icons";
      icons.setAttribute("role", "group"); icons.setAttribute("aria-label", "Quick icons");
      for (const { e, why } of row) {
        const b = document.createElement("button");
        b.type = "button"; b.dataset.entry = e.id; b.innerHTML = `${e.icon}<i class="pm-why ${why}"></i>`;
        b.setAttribute("role", e.on !== undefined ? "menuitemcheckbox" : "menuitem");
        b.title = `${e.label}${e.key && !phone ? `  ${keyLabel(e.key)}` : ""}\n${WHY[why]}`; b.setAttribute("aria-label", `${e.label}. ${WHY[why]}.`);
        if (e.on !== undefined) b.setAttribute("aria-pressed", String(!!e.on));
        hold(b); pointed(b, 0, null);
        b.addEventListener("click", () => (e.rows || e.control ? openTo(e) : fire(e, b)));
        // A right-click or P on it pins it where it is, or takes its pin away and gives the slot back (S-M5).
        b.addEventListener("contextmenu", (ev) => { ev.preventDefault(); ev.stopPropagation(); togglePin(e.id); redraw(); });
        icons.append(b);
      }
      main.append(icons);
    }
    // The root is short on every piece (S-M2): what it can do under All commands, and Autora.
    const autora = groups.find((g) => g.name === "Autora");
    const rest = groups.filter((g) => g !== autora);
    if (rest.length) main.append(groupRow({ id: "group:", name: "All commands", icon: "layout-grid", items: rest }, 0));
    if (autora) main.append(groupRow(autora, 0));
    el.append(main); panels.push(main);

    /** At the pointer, clear of the words it is about: a menu over them hides what the person is about to work on. Placed again as it
        grows and as a phone's keyboard comes and goes, so it is never under the keyboard. */
    const place = () => {
      const s = scale(), v = view(), right = v.left + v.width - 8, bottom = v.top + v.height - 8;
      root.style.setProperty("--pm-scale", s.toFixed(3));
      main.style.maxHeight = `${Math.round((v.height - 16) / s)}px`;
      const w = main.offsetWidth * s, h = main.offsetHeight * s;
      const r = words?.range && !words.range.collapsed ? words.range.getBoundingClientRect() : null;
      let top = y + 2 + h <= bottom ? y + 2 : y - 2 - h;
      if (r && r.height && top < r.bottom && top + h > r.top && y > r.top) top = r.bottom + 6;
      const left = x + 2 + w <= right ? x + 2 : x - 2 - w;
      main.style.left = `${Math.round(Math.max(v.left + 8, Math.min(left, right - w)))}px`;
      main.style.top = `${Math.round(Math.max(v.top + 8, Math.min(top, bottom - h)))}px`;
      edges(main);
    };
    function keys(e, pn, depth) {
      const cur = document.activeElement;
      if (cur instanceof Element && cur.closest(".pm-ctl-in") && e.key !== "Escape") return;
      const rows = items(pn), i = rows.indexOf(cur), inIcons = !!cur?.closest(".pm-icons");
      const go = (b) => { e.preventDefault(); e.stopPropagation(); b?.focus(); };
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (depth) back(depth); else closeMenu(); return; }
      if (e.key === "ArrowLeft" && depth && !inIcons) { e.preventDefault(); e.stopPropagation(); back(depth); return; }
      if (e.key === "ArrowRight" && cur?.classList.contains("pm-group")) { e.preventDefault(); e.stopPropagation(); cur.click(); return; }
      if (inIcons && /^Arrow/.test(e.key)) {
        const n = rows.filter((b) => b.closest(".pm-icons")).length;
        const to = i + { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 5, ArrowUp: -5 }[e.key];
        if (e.key === "ArrowUp" && to < 0) go(field); else if (e.key === "ArrowDown" && to >= n) go(rows[n]); else go(rows[(to + n) % n]);
        return;
      }
      if (e.key === "ArrowUp" && !depth && !inIcons && !rows[i - 1]) { go(field); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { go(rows[(i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]); return; }
      if (e.key === "Home" || e.key === "End") { go(e.key === "Home" ? rows[0] : rows[rows.length - 1]); return; }
      if (/^p$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const pin = cur?.closest(".pm-row")?.querySelector(".pm-pin");
        if (pin) { e.preventDefault(); e.stopPropagation(); pin.click(); return; }
        if (inIcons) { e.preventDefault(); e.stopPropagation(); togglePin(cur.dataset.entry); redraw(); return; }
      }
      // Any other letter goes into the field, so the menu can be typed into from anywhere in its first panel.
      if (!depth && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); field.focus({ preventScroll: true }); field.value += e.key; search(); }
    }

    document.body.append(el);
    place();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", place); vv?.addEventListener("scroll", place);
    menu = { el, words, from: document.activeElement, byFinger: finger, place, openPath, gone: () => { clearTimeout(hover); vv?.removeEventListener("resize", place); vv?.removeEventListener("scroll", place); } };
    paintPick(words?.range, el);
    /* The field takes the caret when a mouse or the keys opened the menu, so a person can type at once (S-M9). A finger's hold is
       different (Brian, 2026-12-12: "the keyboard and popup menu fight for space even when the keyboard isn't needed"): nothing takes
       the caret, the page gives its up so the keyboard goes down, and it comes only when the field is tapped. Text being typed on a
       slide keeps it: without it the typing would end. */
    if (!finger) field.focus({ preventScroll: true });
    else if (!DECK || !words) { const a = document.activeElement; if (a instanceof HTMLElement && a !== document.body && !el.contains(a)) a.blur(); }
  }

  const ask = window.__autoraAsk({
    app, store, tell, mine, icon: glyph, pick: picked, caret: caretSpot, busy: () => !!menu, find: findCommands,
    pool: () => { const out = []; const walk = (g) => { for (const it of g.items) { if (it.items) walk(it); else if (it.act && it.id !== "ask" && !it.control && !it.rows) out.push(it); } }; groupsNow().forEach(walk); return out; },
    run: (e, at) => { noteUse(e.id); void e.act(at); },
  });

  /* ---------------------------------------------------------------- when it opens, and when it goes */
  /** Whether a press here is one in the work: not on what is ours, a field, or a dialog of the editor's, which keep the browser's menu (that
      is how words are pasted into a field). */
  const inWork = (t) => t instanceof Element && !mine(t) && !t.closest("input, textarea, select, [role=dialog], .modal, .modal-backdrop") && !!t.closest("#root, body");
  /** Where the last right-click or lift was, for the keys: near what the person was last at. */
  let lastAt = null;
  let byTouch = () => false, finger = null;

  window.addEventListener("contextmenu", (e) => {
    if (rb.asking() || !inWork(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    // What a browser makes of a finger's long press: the finger's own lift opens the menu (touch.js).
    if (byTouch()) { if (DECK && typed()?.contains(e.target)) void openMenu(e.clientX, e.clientY, { finger: true, spot: { x: e.clientX, y: e.clientY, el: e.target } }); return; }
    // From the menu key, which a browser may send as a right-click with no pointer.
    if (e.isTrusted && e.pointerType === "" && e.button !== 2) { if (!menu) fromKeys(); return; }
    lastAt = { left: e.clientX, bottom: e.clientY };
    if (SHEET) pickTab(e.target);
    void openMenu(e.clientX, e.clientY, { spot: { x: e.clientX, y: e.clientY, el: e.target } });
  }, true);
  /** A right-click on a sheet's tab is about that sheet: it is opened first, as a click would. */
  function pickTab(target) {
    const tab = target.closest("[data-u-comp='slide-tab-item']");
    const id = tab && tab.getAttribute("data-id");
    const s = id && window.__autoraSheet?.state();
    if (s && s.on !== id) void window.__autoraSheet.run("sheet.command.set-worksheet-activate", { unitId: s.unitId, subUnitId: id });
  }
  /** From the keys (S-M1, S-Y1): at the caret, near what was last pointed at, or near the top of the work. */
  function fromKeys() {
    const work = document.querySelector(".stage-wrap")?.getBoundingClientRect();
    const s = caretSpot() || lastAt || { left: (work ? work.left : 16) + 24, bottom: (work ? work.top : 16) + 24 };
    void openMenu(s.left, s.bottom + 4);
  }
  document.addEventListener("pointerdown", (e) => {
    if (e.target instanceof Element && inWork(e.target)) lastAt = { left: e.clientX, bottom: e.clientY };
    if (!e.isTrusted || !(e.target instanceof Element) || e.target.closest("#autora-pmenu")) return;
    if (!menu) { opening += 1; return; }
    closeMenu();
    /* In a document that press only puts the menu away, and the words picked stay picked: Chromium drops them on the mousedown that
       follows even so, and that is stopped too. On a sheet or a slide it is a press like any other. */
    if (!DOC || e.target.closest(".ps-handle")) return;
    e.preventDefault();
    const stop = (ev) => { if (ev.isTrusted) ev.preventDefault(); };
    document.addEventListener("mousedown", stop, { capture: true, once: true });
    setTimeout(() => document.removeEventListener("mousedown", stop, true), 100);
  }, true);
  document.addEventListener("keydown", (e) => {
    if (!e.isTrusted && e.key === "Escape") return;
    if (e.key === "Escape" && !e.target?.closest?.("#autora-pmenu")) { opening += 1; if (menu) { e.preventDefault(); e.stopPropagation(); closeMenu(); } return; }
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    /* Ctrl+S (or Cmd+S) is the menu's Save (S-S1, S-S2): the work is written and kept as a version, with the same tick. The window's
       Save then presses the editor's own Ctrl+S, which is not a real key press and goes through to the editor. */
    if (e.isTrusted && mod && !e.shiftKey && (e.key || "").toLowerCase() === "s") { e.preventDefault(); e.stopPropagation(); closeMenu(); pieceAct("save"); return; }
    // Printing is the document's own (docs.js, sheets.js), never the browser's picture of the whole page. Slides hears this one itself.
    if (e.isTrusted && mod && !e.shiftKey && !DECK && (e.key || "").toLowerCase() === "p" && window.__autoraMenu) { e.preventDefault(); e.stopPropagation(); closeMenu(); window.__autoraMenu("print"); return; }
    if (e.target instanceof Element && e.target.closest("#autora-pmenu, #autora-ask-pop, input, textarea, select")) return;
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); e.stopPropagation(); if (!menu) fromKeys(); return; }
    // Zoom as everywhere else (S-M10): the editor's own zoom, whose buttons are in the bar that is not shown. Slides hears these itself.
    if (!mod || DECK) return;
    const step = e.key === "=" || e.key === "+" ? 1 : e.key === "-" || e.key === "_" ? -1 : 0;
    if (DOC && step) window.__autoraZoom?.step(step);
    else if (DOC && e.key === "0") window.__autoraZoom?.fit();
    else if (step) document.querySelectorAll("footer.status-bar .zoom-btn")[step > 0 ? 1 : 0]?.click();
    else return;
    e.preventDefault(); e.stopPropagation(); closeMenu();
  }, true);
  window.addEventListener("wheel", (e) => { if (menu && !(e.target instanceof Element && e.target.closest("#autora-pmenu .pm-panel"))) closeMenu(); }, { capture: true, passive: true });
  // A phone's keyboard makes the window smaller: the menu keeps clear of it there, and goes on any other change of size (S-M4).
  window.addEventListener("resize", (e) => { if (!e.isTrusted || !menu) return; if (touch()) menu.place(); else closeMenu(); });
  window.addEventListener("blur", () => { if (!touch()) closeMenu(); });
  // The page heard a press outside this frame, which a touch screen's frame is not told of any other way.
  hear("away", () => closeMenu());
  /* The page asks for it too: a right-click on the piece's handle, a phone's hold that opened the editor first (at a place in this frame).
     That can come late, once the editor is up: a menu the person has opened by then is left as it is. */
  hear("menu", (m) => { if (!menu) void openMenu(Number(m?.x) || 24, Number(m?.y) || 24); });
  hear("writes", (m) => { writes = m?.writes === "person" ? "person" : "agent"; });
  // Link to… is offered only while the board says this piece's work can go into another (S-L1a, S-M6).
  hear("links", (m) => { links = m?.links === true; maxed = m?.maxed === true; });

  function listenToFingers() {
    if (DOC) {
      finger = window.__autoraTouch.words({ phone, view, on: inWork, menu: { open: (x, y, o) => void openMenu(x, y, o), isOpen: () => !!menu, range: () => menu?.words?.range || null } });
      byTouch = finger.busy;
      hear("focus", () => finger.focusPage());
      /* The finger's lift after a long press is not a tap on the menu that opened under it, and nor is what the browser makes of the lift a
         moment later (a whole tap: down, up and click): for a moment after it opens, the menu takes no presses. */
      for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click"]) {
        document.addEventListener(type, (e) => { if (finger.justHeld() && e.target instanceof Element && e.target.closest("#autora-pmenu")) { e.preventDefault(); e.stopPropagation(); } }, true);
      }
    } else if (phone) {
      // Not in text being typed: there a finger picks words the browser's way, and its long press opens the menu (above).
      byTouch = window.__autoraTouch.hold({ on: (t) => inWork(t) && !t.closest("[contenteditable='true']"), open: (x, y, el) => { lastAt = { left: x, bottom: y }; void openMenu(x, y, { finger: true, spot: { x, y, el } }); } });
    }
  }

  if (DOC) {
    // That there is more of the document above or below: the page's edge fades out there.
    let frame = 0;
    const fade = () => {
      frame = 0;
      const sc = document.querySelector(".editor-scroll");
      if (!sc) return;
      sc.classList.toggle("pm-more-up", sc.scrollTop > 2);
      sc.classList.toggle("pm-more-down", sc.scrollTop + sc.clientHeight < sc.scrollHeight - 2);
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(fade); };
    document.addEventListener("scroll", soon, { capture: true, passive: true });
    window.addEventListener("resize", soon);
    setInterval(fade, 1000); // pages come and go as the words do
  }

  /* ---------------------------------------------------------------- once the editor is up */
  function start() {
    listenToFingers();
    setInterval(reportPick, 400);
    const up = setInterval(() => {
      if (!rb.find(["undo"])) return;
      clearInterval(up);
      // The page skeleton shown while this starts can go.
      void tell("ready");
      askZoom();
      /* An editor that fails while it draws is taken off its page by React, and what is left is blank. The page starts it again. */
      const shell = document.getElementById("root");
      if (shell) new MutationObserver((_, watch) => { if (!shell.childElementCount) { watch.disconnect(); closeMenu(); void tell("broke"); } }).observe(shell, { childList: true });
      /* Every tab once, so the first menu opens as quickly as the rest (a tab is drawn for the first time when it is first opened).
         Not under the hands of someone already working in the menu. */
      setTimeout(() => void rb.turn(async () => { if (!menu && !drawing()) await rb.read(); root.setAttribute("data-rail-scanned", "1"); }), 800);
    }, 500);
    if (DECK) {
      // The notes pane is put away once, when the deck is up (the editor opens with it showing); Notes in the menu brings it back.
      let tries = 0;
      const notes = setInterval(() => {
        const b = document.querySelector("footer.status-bar .status-notes-btn");
        if (b) { if (b.classList.contains("on")) b.click(); clearInterval(notes); }
        else if ((tries += 1) > 240) clearInterval(notes);
      }, 250);
    }
    if (SHEET) {
      /* The formula bar and its name box, over the cell while it is being edited (S-K2): the editor says when (office/patches/0006). Kept on
         the body, not the root: a class on the root tells the editor its room changed (below), and this changes nothing of the sheet's. */
      let follow = 0;
      const lay = () => {
        const bar = document.querySelector("[data-u-comp='formula-bar']"), cell = document.querySelector(".univer-absolute.univer-z-10 #univer-doc-main-canvas")?.closest(".univer-absolute.univer-z-10").getBoundingClientRect();
        if (!bar || !cell) return;
        const over = cell.top - bar.offsetHeight - 5;
        bar.style.setProperty("--fb-x", `${Math.round(Math.max(8, Math.min(cell.left, innerWidth - bar.offsetWidth - 8)))}px`);
        bar.style.setProperty("--fb-y", `${Math.round(over >= 8 ? over : cell.bottom + 5)}px`);
      };
      window.addEventListener("autora:sheet-edit", (e) => {
        document.body.classList.toggle("autora-cell-edit", !!e.detail);
        clearInterval(follow);
        // The cell grows as it is typed in and moves as the sheet is scrolled. A phone's bar keeps its place, clear of the keyboard.
        if (e.detail && !phone) { lay(); follow = setInterval(lay, 100); }
      });
    }
  }
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });

  /* Hiding the ribbon changes the room the page has without the editor being told (a canvas grid draws at the size it last
     measured), so it is told: a resize, a few times while the editor starts, and when a class that changes the room comes or
     goes. Laying the ribbon out for a command does not (it is over the work, not beside it), and a resize then would draw the
     whole sheet or slide again for every command. */
  const refit = () => window.dispatchEvent(new Event("resize"));
  for (const ms of [400, 1200, 2500, 5000]) setTimeout(refit, ms);
  const roomClasses = () => [...root.classList].filter((c) => !["rail-ribbon", "rail-listed", "autora-quiet"].includes(c)).join(" ");
  let roomWas = roomClasses();
  new MutationObserver(() => { const now = roomClasses(); if (now !== roomWas) { roomWas = now; refit(); } }).observe(root, { attributes: true, attributeFilter: ["class"] });
})();
