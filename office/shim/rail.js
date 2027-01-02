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
    /* Comments are read against the words they are about, and a style is picked for them: with room for both the page stands beside the pane. */
    @media (min-width: 800px) { html.autora-docs.autora-desktop body:has(:is(aside.comments-pane, aside.styles-pane)) .editor-scroll { margin-right: 324px; } }
    /* Text fields: Autora's one focus look (src/styles/01-foundation.css), where the editors had a white ring, a blue one or a border alone. */
    html.autora-rail-ui :is(.find-panel, .find-replace-panel, .modal, [role="dialog"], aside, .comment-compose, .comment-edit-compose, .comment-reply-compose) :is(textarea, select, input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], .nav-search input)):focus {
      outline: none; border-color: var(--autora-accent, #6e5bff); box-shadow: 0 0 0 3px rgba(var(--autora-accent-rgb, 110, 91, 255), .2); }
    /* A dialog's tabs and buttons, reached with the keys: the ring the rest of Autora has, not the browser's black one. */
    html.autora-rail-ui :is(.modal, [role="dialog"]) button:focus-visible { outline: 2px solid var(--autora-accent, #6e5bff); outline-offset: 1px; box-shadow: none; }
    html.autora-docs .modal .fld-row { align-items: end; } /* two fields side by side stand in line, however long their names */
    /* What the editors left to the browser (its own grey buttons, Arial in the fields) is drawn as the rest of the dialog. No rule of
       theirs gives way to this: it weighs nothing. */
    :where(html.autora-rail-ui :is(.modal, [role="dialog"], aside, .find-panel, .find-replace-panel)) :where(button, input, select, textarea) { font-family: inherit; }
    :where(html.autora-rail-ui :is(.modal, [role="dialog"])) :where(button) { padding: 5px 12px; border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .16); border-radius: 10px; background: transparent; color: inherit; font-size: 13px; cursor: pointer; }
    :where(html.autora-rail-ui :is(.modal, [role="dialog"])) :where(button):where(:hover:not(:disabled)) { background: rgba(var(--autora-line-rgb, 255, 255, 255), .08); }
    :where(html.autora-rail-ui :is(.modal, [role="dialog"])) :where(button):where(:disabled) { opacity: .45; cursor: default; }
    :where(html.autora-rail-ui :is(.modal, [role="dialog"])) :where(input:not([type]), input:is([type="text"], [type="number"], [type="search"]), textarea) { padding: 6px 9px; border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .16); border-radius: 8px; background: transparent; color: inherit; font-size: 13px; }
    /* Icons' rows were as wide as its nine tabs side by side: what was past the card, Close with it, stood on the page behind. */
    html.autora-sheets .icons-dialog { grid-template-columns: minmax(0, 1fr); }
    html.autora-sheets .icons-dialog .dialog-tabs { flex-wrap: wrap; }
    html.autora-sheets .icons-grid[style*="51, 51, 51"] { color: light-dark(#333, var(--text)) !important; } /* its first ink is black, on a dark dialog too */
    html.autora-sheets .equation-presets { grid-template-columns: repeat(2, minmax(0, 1fr)); } /* three to a row cut the long ones off */
    /* On a phone a dialog is as wide as the phone at most and no taller than what is seen: it scrolls inside, and its own buttons stay at its foot. */
    html.autora-phone :is(.modal, .dialog-backdrop > [role="dialog"], .find-panel, .find-replace-panel) { box-sizing: border-box; min-width: 0 !important; max-width: calc(100vw - 16px) !important; }
    html.autora-phone :is(.modal, .dialog-backdrop > [role="dialog"]) { max-height: calc(100dvh - 16px); overflow: hidden auto; padding-bottom: 0; }
    html.autora-phone .dialog-backdrop > .format-cells-dialog { width: 560px; grid-template-columns: minmax(0, 1fr); }
    html.autora-phone .modal .modal-actions, html.autora-phone [role="dialog"] .dialog-actions { position: sticky; bottom: 0; z-index: 2; margin-top: 8px; padding: 8px 0 14px; background: var(--surface, var(--color-bg-page, inherit)); }
    html.autora-phone .modal :is(.modal-tabs, .dialog-tabs), html.autora-phone [role="dialog"] .dialog-tabs { flex-wrap: wrap; }
    html.autora-docs.autora-phone .find-panel { left: 8px; right: 8px; }
    html.autora-phone .find-panel .find-input { flex: 1; width: auto; min-width: 0; }
    html.autora-phone .icons-dialog .icons-toolbar { flex-wrap: wrap; padding: 0; }
    html.autora-phone .icons-dialog .icons-grid { grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); }
    html.autora-phone .modal .font-dialog-row { flex-wrap: wrap; }
    html.autora-phone .modal .chart-data-grid { display: block; overflow-x: auto; }
    html.autora-phone .print-dialog-body { flex-direction: column; height: auto; } /* the preview over what is chosen, not a sliver beside it */
    html.autora-phone .print-dialog-body > .print-preview-pane { flex: none; height: 36vh; }
    html.autora-phone .print-dialog-body > .print-options { width: auto; }
    /* The handles of picked words and the zoom are the page's: gone while a dialog, or a pane at the foot, stands over it. */
    html.autora-phone body:has(:is(.modal-backdrop, .dialog-backdrop, aside.styles-pane, aside.comments-pane)) #autora-docs-zoom,
    html.autora-phone body:has(:is(.modal-backdrop, .dialog-backdrop)) ~ #autora-touch, html.autora-phone body:has(:is(.modal-backdrop, .dialog-backdrop)) #autora-touch { display: none !important; }
    /* Words drawn in the colour of a border could not be read: what cannot be pressed yet, and what a pane says while it is empty. */
    html.autora-rail-ui :is(.find-btn, .find-action):disabled { color: var(--text-dim); opacity: .6; }
    html.autora-rail-ui :is(.comments-empty-sub, .outline-more) { color: var(--text-dim); }
    html.autora-docs .modal-chart .modal-actions { flex-direction: row-reverse; justify-content: flex-start; } /* Cancel, then what it does, as in every other dialog */
    /* A dialog's buttons beside its fields are the size of its words (they had the browser's own). */
    html.autora-sheets [role="dialog"] button.secondary { font-size: 13px; }
    /* Find has the same corner: with a pane there it stands beside it. */
    @media (min-width: 700px) { html.autora-desktop body:has(:is(aside.styles-pane, aside.comments-pane, aside.format-pane)) :is(.find-panel, .find-replace-panel) { right: 324px; max-width: calc(100vw - 336px); } }
    html.autora-phone :is(aside.styles-pane, aside.comments-pane, aside.format-pane, aside.nav-pane) { left: 8px; right: 8px; bottom: 8px; top: auto; width: auto !important; max-height: 55vh; }
    /* No status bar (S-K2, S-K3): its zoom is the wheel's, its word count and its notes are in the menu. */
    html.autora-rail-ui footer.status-bar { display: none !important; }
    /* A slide has the room there is: the margin above it was for a bar that is not here. */
    html.autora-slides .stage-col .stage-wrap { padding: 20px; }
    html.autora-phone .stage-col .stage-wrap { padding: 10px; }
    /* One slide is the one in front of them: nothing to choose from, so the slide has that room. */
    html.autora-phone .slide-list:not(.master-list):has(.thumb:only-child) { display: none; }
    /* Held upright, a phone has height to spare and no width: the slides are a row along the foot, away while the keyboard is up. */
    @media (max-width: 500px) {
      html.autora-phone .workspace:has(> .slide-list) { flex-direction: column-reverse; }
      html.autora-phone .slide-list { display: flex; gap: 8px; width: auto !important; padding: 8px; overflow: auto hidden; border-right: 0; border-top: 1px solid var(--border); scrollbar-width: none; }
      html.autora-phone .slide-list > * { flex: 0 0 auto; }
      html.autora-phone .slide-list .thumb { margin: 0; }
      html.autora-phone .thumb.drop-before { box-shadow: -7px 0 0 -2.5px var(--accent); }
      html.autora-phone .thumb.drop-after { box-shadow: 7px 0 0 -2.5px var(--accent); }
    }
    @media (max-width: 500px) and (max-height: 400px) { html.autora-phone .slide-list { display: none; } }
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
  const { view, findCommands, paintPick } = window.__autoraPieceMenu;
  /** How large the canvas draws this piece: its menu keeps the size every other menu has on the screen. */
  const askZoom = () => void tell("zoom").then((got) => setZoom(Number(got?.zoom)));

  /* ---------------------------------------------------------------- what is picked */
  const surface = () => document.querySelector('.ProseMirror[contenteditable="true"]') || document.querySelector(".ProseMirror");
  /** Slides: the text of a box while it is being typed in. */
  const typed = () => { const el = document.activeElement; return DECK && el instanceof HTMLElement && el.isContentEditable && !mine(el) ? el : null; };
  /** What the editor shows a tab of its own for, in the words the agent is told. */
  const ON_SLIDE = [["table design", "a table on the slide"], ["picture tools", "a picture on the slide"], ["chart design", "a chart on the slide"], ["shape tools", "a box or shape on the slide"]];
  /** Sheets: what stands on the sheet and is picked now. The editor has a tab for a chart and none for the other two, nor an entry to
      delete them but its own × in the grid, which is out of sight (the entries below press it). */
  const thing = () => { const el = SHEET && document.querySelector(".shape-editable.selected"); return el ? (el.querySelector(".xlsx-chart") ? "a chart" : el.querySelector(".xlsx-image") ? "a picture" : "a shape") : ""; };
  const tabsNow = () => { const on = thing(); return on ? [...rb.tabs(), "on a thing", `on ${on}`] : rb.tabs(); };
  /** The quick icons it starts with: those of what is picked, then Save, Undo and Redo, then the rest of its own (menu-map.js, `first`). */
  const iconsNow = () => {
    const tabs = tabsNow(), tab = Object.keys(MAP.first).find((t) => tabs.includes(t)), ends = ["@save", "undo", "redo"];
    return tab ? [...new Set([...MAP.first[tab], ...ends, ...MAP.defaults])] : MAP.defaults;
  };
  /** What a phone's bar starts with (S-F2b): the tools for what is picked, or for the place held. */
  const barNow = () => {
    const tabs = tabsNow(), tab = Object.keys(MAP.bar).find((t) => tabs.includes(t));
    return MAP.bar[tab || (!SHEET && picked() && "words") || "place"] || iconsNow();
  };
  /** What the person has picked, in a few words: some of the document, cells ("B2:D9"), what is picked on a slide. "" for nothing. */
  function picked() {
    if (SHEET && thing()) return `${thing()} on the sheet`;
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
    const pick = menu() ? saidPick : picked(), now = Date.now();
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
  /* What is linked in is changed where it comes from: a double-click on it goes there (S-L3). It is known by the mark it carries in its alt
     text (src/lib/panacea/joins.ts, joinMark), which ProseMirror's node for it has. A slide is one drawing, with nothing to find there. */
  const marked = (v) => { try { return /autora-join:([^"'\\&<>]+)/.exec(JSON.stringify(v) ?? "")?.[1] ?? ""; } catch { return ""; } };
  function linkedAt(el) {
    for (let at = el; at instanceof Element && !at.matches(".ProseMirror, body"); at = at.parentElement) {
      const node = at.pmViewDesc?.node;
      const from = node && marked([node.attrs, node.isLeaf ? node.marks.map((m) => m.attrs) : 0]);
      if (from) return from;
    }
    return "";
  }
  if (DOC) document.addEventListener("dblclick", (e) => {
    const from = linkedAt(e.target);
    if (!from) return;
    e.preventDefault(); e.stopPropagation();
    pieceAct("source", from);
  }, true);
  /** The piece's own actions: the page does them, not the editor. */
  const ACTS = {
    save: ["Save", "save", "Ctrl+S", "keep"], rename: ["Rename", "pencil", "F2"], new: [`New ${WHAT}`, "file-plus"], load: ["Open a file…", "folder-open"], versions: ["History", "history", "", "versions earlier restore"], duplicate: ["Duplicate", "copy"],
    download: [`Download .${DOC ? "docx" : SHEET ? "xlsx" : "pptx"}`, "download", "", `export ${DOC ? "word" : SHEET ? "excel" : "powerpoint"}`], pdf: ["Save as PDF", "file-text", "", "export"], control: ["Take control", "hand"], max: ["Maximise", "maximize", "", "full screen maximize"], close: ["Close", "x"], linkto: ["Link to…", "link"],
    // Back to the pictures of the pages, which only a phone has (DO-7).
    pages: ["Page view", "file"],
  };
  function pieceEntry(id) {
    const what = id.slice(1);
    if (what === "writes") return { id, label: "You write", icon: glyph("pencil"), on: writes === "person", stay: true, act: () => { writes = writes === "person" ? "agent" : "person"; pieceAct("writes"); } };
    if (what === "darkpages") { const pages = window.__autora.pages; return { id, label: "Dark pages", icon: glyph("moon"), says: "black white paper night mode", on: pages.dark(), stay: true, act: () => pages.choose(!pages.dark()) }; }
    /* A part of the sheet (LK-5, S-L1): the cells picked now, linked on their own, following them as rows go in above them. Offered
       only with a range picked and somewhere for it to go. */
    if (what === "linkpart") { const part = SHEET && links ? partPicked() : ""; return part ? { id, label: `Link ${part.replace(/^.*!/, "")} to…`, icon: glyph("link"), act: () => pieceAct("linkpart", part) } : null; }
    const a = ACTS[what];
    if (!a || (what === "pages" && !phone) || (what === "linkto" && !links)) return null;
    return what === "max" && maxed ? { id, label: "Restore", icon: glyph("minimize"), act: () => pieceAct("max") } : { id, label: a[0], icon: glyph(a[1]), key: a[2], says: a[3], act: () => pieceAct(what) };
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
  /** A picture or a shape on a sheet: what can be done to it is done by the editor's own gesture. */
  function thingEntry(id) {
    const on = thing(), box = document.querySelector(".shape-editable.selected");
    if (!on) return null;
    if (id === "thing:delete") return { id, label: on.replace(/^a /, "Delete the "), icon: glyph("trash-2"), act: () => document.querySelector(".shape-delete-button")?.click() };
    return on === "a shape" ? { id, label: "Type in it", icon: glyph("square-pen"), says: "edit text", act: () => box.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })) } : null;
  }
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
  /** A list's choices, in Autora's words. "Remove…" that the editor marks as how things stand now has nothing to remove: left out (S-M6). */
  const choicesOf = async (tool) => (await rb.turn(() => rb.listOf(tool)))?.map((row, at) => ({ ...row, at, shown: window.__autoraMenuSay(tool.id, row.label) }))
    .filter((row) => !(row.on && /^(remove|clear)\b/i.test(row.label)));
  /**
   * One entry ready to draw, or null when it is not for now: what cannot be used is left out and never greyed (S-M6), but for Undo and
   * Redo, which keep their place (S-W3). `act` runs it; `stay`, the menu is still there after (a switch, S-M3); `rows` and `take`, its
   * choices open beside it; `control`, its value is set under it.
   */
  function entryOf(tool) {
    if (typeof tool === "string") {
      if (tool === "ask") return { id: "ask", label: picked() ? "Ask Autora about this" : "Ask Autora", icon: glyph("sparkles"), act: (at) => ask.open(at) };
      return tool[0] === "@" ? pieceEntry(tool) : tool.startsWith("thing:") ? thingEntry(tool) : sheetEntry(tool);
    }
    if (tool.with && (rb.seen({ at: tool.with }) || { off: true }).off) return null;
    if (tool.needs && sheet() && !sheet().has[tool.needs]) return null;
    const e = { id: tool.id, label: tool.label, icon: glyph(tool.icon), says: tool.says, was: tool.was };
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
    if (tool.toggle) { e.on = !!now.on || !!(tool.is && sheet()?.has[tool.is]); e.stay = !MAP.shuts.test(tool.at || tool.id); }
    if (tool.list || tool.id === "fontfamily") { e.fonts = tool.id === "fontfamily"; e.rows = () => choicesOf(tool); e.take = (row) => rb.turn(() => rb.choose(tool, row, row.at)); }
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
    const tabs = tabsNow();
    const build = (g, path) => {
      const items = g.styles ? rb.cards().filter((c) => !c.off).map(cardEntry) : [];
      for (const it of g.items) {
        const got = it.items ? build(it, [...path, it.name]) : entryOf(it);
        // One entry left of a group inside this one is an entry here: no list of one to open.
        if (got) items.push(got.items?.length === 1 ? got.items[0] : got);
      }
      return items.length ? { id: `group:${path.join(">")}`, path, name: g.name, icon: glyph(g.icon), items } : null;
    };
    const out = MAP.groups.filter((g) => (!g.tab || tabs.includes(g.tab)) && ![g.hush].flat().some((tab) => tabs.includes(tab))).map((g) => build(g, [g.name])).filter(Boolean);
    // What the right-click was on comes first: a sheet's own group, on its tab.
    const here = MAP.groups.find((g) => g.at && about?.el?.closest(g.at)), i = here ? out.findIndex((g) => g.name === here.name) : -1;
    if (i > 0) out.unshift(...out.splice(i, 1));
    /* A command this map does not have (an editor that was given a new one) is offered all the same, under More, rather than lost
       (S-P7); tests/ui-office-menu-map.test.ts fails while there is one. */
    const strays = [
      ...rb.strays(KNOWN).filter((c) => !known(c.id) && !c.off).map((c) => ({ id: c.id, label: c.name, icon: glyph("ellipsis"), act: (at) => rb.turn(() => rb.run({ at: c.id.slice(2), field: c.id[0] === "n" }, at)) })),
      ...[...own.values()].filter((o) => !known(o.id) && !o.off).map((o) => ({ id: o.id, label: o.name, icon: glyph("ellipsis"), act: () => rb.turn(() => rb.pressOwn(o.id, about)) })),
    ];
    if (strays.length) out.splice(-1, 0, { id: "group:More", path: ["More"], name: "More", icon: glyph("ellipsis"), items: strays });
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

  function valueOf(tool) {
    if (tool.id === "fontsize") return stepper(tool, { now: () => parseFloat(sizeField()?.value) || 11, set: setSize, steps: SIZES, most: 400 });
    if (tool.id === "spacing") return choice(tool, ["1.0", "1.15", "1.5", "2.0", "2.5", "3.0"].map((v) => ({ label: v, set: () => rb.pickIn(tool, (pop) => [...pop.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(v))) })));
    return swatches(tool, INKS[tool.id].map(([name, rgb]) => ({ name, rgb, set: () => setColour(tool, rgb) })), (at) => { closeMenu(); return rb.turn(() => rb.run(palette(tool), at)); });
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
    const open = menu();
    if (!DOC || !open?.words?.range) return;
    open.words.range = wordsNow(open.words);
    paintPick(open.words.range, open.el);
  }
  /** Does `job` with the caret back in text being typed on a slide: there the editor's buttons work on that text, and a press made
      while it does not have the caret ends the typing. */
  let atWork = 0;
  async function inText(job) {
    if (!DECK || !menu()?.words) return job();
    const field = document.activeElement;
    giveWords(menu().words, true);
    atWork += 1;
    try { return await job(); } finally {
      atWork -= 1;
      const open = menu();
      if (open) { open.words = keepWords() || open.words; if (field instanceof HTMLElement && field.isConnected && !open.byFinger) field.focus({ preventScroll: true }); }
    }
  }
  /* ---------------------------------------------------------------- the menu */
  /** What an entry was called before 0.9.513, so what a person had pinned stays where they put it. */
  const WAS = { h1: "r:home:heading 1", numbers: "numbering" };
  /** The menu itself is the same for every framed editor: how it looks, moves and is found in is src/frames/menu.ts, made into `menu.js`
      beside this by office/shims.mjs. This says what is in it and what runs. */
  const { show, now: menu, close, setZoom, noteUse, stepper, choice, swatches } = window.__autoraPieceMenu.pieceMenu({
    what: WHAT, phone, defaults: iconsNow, bar: barNow, was: WAS, store, groups: () => groupsNow(), fixes: () => fixes, picked, words: keepWords,
    ask: (said, pick, range) => ask.send(said, pick, range),
    closed: (was, back) => {
      // A command still at work on the text has the caret and the words in it already: the ones kept are from before it, and would be gone.
      if (was.words && !atWork) giveWords(was.words, back);
      // Cells, or a slide with nothing being typed: the keys go on to where they went before, so Ctrl+Z and the arrows work at once.
      else if (!was.words && back && was.from instanceof HTMLElement && was.from !== document.body && was.from.isConnected) was.from.focus({ preventScroll: true });
    },
    during: (job) => inText(job),
    settled: () => rb.turn(() => rb.read(true)).then(followWords),
    // A value goes through the editor like a command, one at a time, with text being typed on a slide still open after it.
    setting: (job) => rb.turn(() => inText(job)).then(followWords),
    used: (id) => window.__autoraHands?.asked(id),
    finger: (down) => { void tell("finger", { down }); },
    tall: (px) => { void tell("menu-up", { up: true, tall: px }); },
    // The page keeps the room for it as its keyboard comes and goes; the editor is told the room it has now (menu.css, --pm-dock).
    docked: (up) => {
      void tell("menu-up", { up });
      requestAnimationFrame(refit);
      // The page makes room for the menu first, and the sheet has its own after that: the picked cell is brought into it.
      if (up && SHEET) setTimeout(() => {
        const s = menu() && window.__autoraSheet?.state(), row = s?.rows[0]?.startRow, col = s?.cols[0]?.startColumn;
        if (row !== undefined && col !== undefined) void window.__autoraSheet.run("sheet.command.scroll-to-cell", { range: { startRow: row, endRow: row, startColumn: col, endColumn: col } });
      }, 700);
    },
    keepsCaret: (words) => DECK && !!words,
    // Text being typed on a slide stays open while the caret is in the menu (Slides' own mark for its pop-ups).
    mark: (el) => { if (DECK) el.setAttribute("data-keep-edit", ""); },
  });
  /** Each opening has a number: one overtaken by a press, an Escape or another opening while the editor was being read is not drawn. */
  let opening = 0;
  /** What the word it was opened on was probably meant to be, when it is misspelt (docs.js). */
  let fixes = [];
  function closeMenu() { opening += 1; close(); }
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
    // Asked while the editor is read, so the menu opens no later; not waited for on a slow line.
    const meant = DOC && window.__autoraSpell ? Promise.race([window.__autoraSpell(spot).catch(() => []), new Promise((done) => setTimeout(done, 400, []))]) : [];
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
    fixes = (await meant).map((m) => ({ id: "fix:word", label: m.right, icon: glyph("spell-check"), act: m.act }));
    if (n !== opening) return;
    show(x, y, finger);
    if (open) menu().openPath(open);
  }

  const ask = window.__autoraAsk({
    app, store, tell, mine, icon: glyph, pick: picked, caret: caretSpot, busy: () => !!menu(), find: findCommands,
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
    if (e.isTrusted && e.pointerType === "" && e.button !== 2) { if (!menu()) fromKeys(); return; }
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
    if (!menu()) { opening += 1; return; }
    closeMenu();
    /* In a document that press only puts the menu away, and the words picked stay picked: Chromium drops them on the mousedown that
       follows even so, and that is stopped too. On a sheet or a slide it is a press like any other. */
    if (!DOC || e.target.closest(".ps-handle")) return;
    e.preventDefault();
    const stop = (ev) => { if (ev.isTrusted) ev.preventDefault(); };
    document.addEventListener("mousedown", stop, { capture: true, once: true });
    const over = (ms) => setTimeout(() => document.removeEventListener("mousedown", stop, true), ms);
    if (e.pointerType !== "touch") { over(100); return; }
    // A finger's mousedown comes when it lifts, however long the tap was.
    const lift = (up) => {
      if (up.pointerId !== e.pointerId) return;
      for (const type of ["pointerup", "pointercancel"]) document.removeEventListener(type, lift, true);
      over(400);
    };
    for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, lift, true);
  }, true);
  /* Escape puts a dialog away, every one of them: a good third of the editors' never listened for it, and with one open nothing else can be
     reached. The dialog has the key first; still there after that, its Cancel (or its only button) is pressed. Not where the other button
     throws something away (what was found of a file after a fall). */
  window.addEventListener("keydown", (e) => {
    const top = e.key === "Escape" && e.isTrusted && !menu() ? [...document.querySelectorAll(".modal-backdrop, .dialog-backdrop")].at(-1) : null;
    if (!top || top.querySelector(".recovery-dialog")) return;
    setTimeout(() => { if (!e.defaultPrevented && top.isConnected) top.querySelector(":is(.modal-actions, .dialog-actions) button:not(.btn-primary, .primary-action), :is(.modal-actions, .dialog-actions) button:only-child")?.click(); }, 60);
  }, true);
  /* The keyboard's way out of the editor (S-Y1). Tab is the document's (a tab, the next cell), so Escape twice, with nothing open for it
     to put away, and then Tab or Shift+Tab goes on to the next control, as it does everywhere else. Once is not enough: Escape and then Tab
     is how a sheet is worked in. */
  let escapes = 0, escapedAt = 0;
  window.addEventListener("keydown", (e) => {
    if (!e.isTrusted || ["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
    const soon = e.timeStamp - escapedAt < 3000;
    if (e.key === "Escape") { escapes = menu() || document.querySelector(".modal-backdrop, .dialog-backdrop") ? 0 : soon ? escapes + 1 : 1; escapedAt = e.timeStamp; return; }
    if (e.key === "Tab" && escapes > 1 && soon) {
      e.stopImmediatePropagation();
      // What a sheet types in are fields off the screen, which would each be a stop, and give the keys back to the sheet.
      for (const el of document.querySelectorAll('[contenteditable="true"][id^="__editor_"]')) el.tabIndex = -1;
    }
    escapes = 0;
  }, true);
  window.addEventListener("pointerdown", () => { escapes = 0; }, true);
  document.addEventListener("keydown", (e) => {
    if (!e.isTrusted && e.key === "Escape") return;
    if (e.key === "Escape" && !e.target?.closest?.("#autora-pmenu")) { opening += 1; if (menu()) { e.preventDefault(); e.stopPropagation(); closeMenu(); } return; }
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    /* Ctrl+S (or Cmd+S) is the menu's Save (S-S1, S-S2): the work is written and kept as a version, with the same tick: the
       window asks the editor to save (common.js), so the editor does not hear the key as well. */
    if (e.isTrusted && mod && !e.shiftKey && (e.key || "").toLowerCase() === "s") { e.preventDefault(); e.stopPropagation(); closeMenu(); pieceAct("save"); return; }
    // Printing is the document's own (docs.js, sheets.js), never the browser's picture of the whole page. Slides hears this one itself.
    if (e.isTrusted && mod && !e.shiftKey && !DECK && (e.key || "").toLowerCase() === "p" && window.__autoraMenu) { e.preventDefault(); e.stopPropagation(); closeMenu(); window.__autoraMenu("print"); return; }
    if (e.target instanceof Element && e.target.closest("#autora-pmenu, #autora-ask-pop, input, textarea, select")) return;
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); e.stopPropagation(); if (!menu()) fromKeys(); return; }
    // Zoom as everywhere else (S-M10): the editor's own zoom, whose buttons are in the bar that is not shown. Slides hears these itself.
    if (!mod || DECK) return;
    const step = e.key === "=" || e.key === "+" ? 1 : e.key === "-" || e.key === "_" ? -1 : 0;
    if (DOC && step) window.__autoraZoom?.step(step);
    else if (DOC && e.key === "0") window.__autoraZoom?.fit();
    else if (step) document.querySelectorAll("footer.status-bar .zoom-btn")[step > 0 ? 1 : 0]?.click();
    else return;
    e.preventDefault(); e.stopPropagation(); closeMenu();
  }, true);
  window.addEventListener("wheel", (e) => { if (menu() && !(e.target instanceof Element && e.target.closest("#autora-pmenu .pm-panel"))) closeMenu(); }, { capture: true, passive: true });
  // A phone's keyboard makes the window smaller: the menu keeps clear of it there, and goes on any other change of size (S-M4).
  window.addEventListener("resize", (e) => { if (!e.isTrusted || !menu()) return; if (touch()) menu().place(); else closeMenu(); });
  window.addEventListener("blur", () => { if (!touch()) closeMenu(); });
  // The page heard a press outside this frame, which a touch screen's frame is not told of any other way.
  hear("away", () => closeMenu());
  /* The page asks for it too: a right-click on the piece's handle, a phone's hold that opened the editor first (at a place in this frame).
     That can come late, once the editor is up: a menu the person has opened by then is left as it is. */
  hear("menu", (m) => { if (!menu()) void openMenu(Number(m?.x) || 24, Number(m?.y) || 24); });
  hear("writes", (m) => { writes = m?.writes === "person" ? "person" : "agent"; });
  // Link to… is offered only while the board says this piece's work can go into another (S-L1a, S-M6).
  hear("links", (m) => { links = m?.links === true; maxed = m?.maxed === true; });

  function listenToFingers() {
    if (DOC) {
      finger = window.__autoraTouch.words({ phone, view, on: inWork, menu: { open: (x, y, o) => void openMenu(x, y, o), isOpen: () => !!menu(), range: () => menu()?.words?.range || null } });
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
      setTimeout(() => void rb.turn(async () => { if (!menu() && !drawing()) await rb.read(); root.setAttribute("data-rail-scanned", "1"); }), 800);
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
