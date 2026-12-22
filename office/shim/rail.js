/*
 * The one tool bar, in Pages, Sheets and Slides (docs/TOOL-RAIL.md): round coloured tools down the right side of a desktop
 * and along the bottom of a phone, as many as fit and never scrolling, and a grid button last that opens every tool in a
 * modal. It replaces the ribbon on both, and nothing is shown of the ribbon at all: it is closed to nothing (its place in the
 * layout kept, because Sheets lays out in rows and a row that goes missing moves every other row up).
 *
 * Every command of the ribbon is a tool. The common ones are listed here (TOOLS) with a colour per verb and a place on the
 * bar; the rest are read from the ribbon itself once the editor is up (it opens each tab once, unseen, and notes its
 * controls), and appear in All tools under the name of their tab, each one pinnable like the others. A tool presses the
 * editor's own button, found by the start of the name each carries (`data-tip`, `aria-label`, `title`), so there is nothing
 * to keep in step with the editor but the names, and no second implementation of bold. A command that opens a drop-down (a
 * colour, borders, a table size) has its drop-down open beside the bar, because while it runs the ribbon is laid out, unseen,
 * at a fixed place there. The agent has every tool whatever is shown. Pins live in the page's storage, which a frame with no
 * origin only has for the session (common.js). Runs only in the framed editor; the server's headless render never gets it.
 */
(() => {
  "use strict";
  if (window.parent === window || typeof window.__autoraHeadless !== "undefined" || typeof window.__autoraHost === "function") return;
  let phone = false;
  try { phone = new URLSearchParams(location.search).get("phone") === "1"; } catch { /* no address: the desktop editor */ }
  const root = document.documentElement;
  const app = /\/(docs|sheets|slides)\//.exec(location.pathname)?.[1] ?? "docs";
  /* Pages and Sheets on a desktop have no bar at all: their tools are a card that comes to what the person picks, beside it and
     never over it, and goes when the pick does (docs/TOOL-RAIL.md, "Pages and Sheets: the card"). Sheets' formula bar rides in
     that card. Slides, and every phone, keep the bar. */
  const card = !phone && app === "sheets";
  /* Pages has no row of tools standing across the top. Its tools are the card that comes to the words picked and goes when they are
     not (the rule for every control in Panacea: there when the work needs it, gone when it does not). */
  root.classList.add("autora-rail-ui", phone ? "autora-phone" : card ? "autora-card" : "autora-desktop", `autora-${app}`);
  /* Slides (S-K3, Brian's answer 10): the slide list is a thin strip unless the person has widened it themselves. Written before
     the editor reads it, the first time only, so a width the person dragged to is kept. */
  if (app === "slides") {
    try { if (localStorage.getItem("ai-slides-thumbs-width") == null) localStorage.setItem("ai-slides-thumbs-width", "110"); } catch { /* no storage: the editor's own width */ }
  }
  /* Last pointer-up position over the editor canvas: the card opens here (sheets = last click on grid; docs = end of selection). */
  let lastPointer = null;

  const css = `
    html.autora-rail-ui .ribbon, html.autora-rail-ui header.excel-header { max-height: 0 !important; min-height: 0 !important; overflow: hidden !important; visibility: hidden; border: 0 !important; padding: 0 !important; }
    /* The ribbon is never seen. While a command needs it, it is laid out over the work, still unseen, with the button that is pressed
       where the person chose the command (lineUp), so what the button opens comes there. */
    html.autora-rail-ui.rail-ribbon .ribbon, html.autora-rail-ui.rail-ribbon header.excel-header {
      position: fixed !important; z-index: 85; left: var(--rb-x, 8px) !important; top: var(--rb-y, 8px) !important; right: auto !important; bottom: auto !important; width: min(680px, calc(100vw - 16px));
      box-sizing: border-box; overflow: visible !important; visibility: hidden; pointer-events: none; max-height: none !important; }
    html.autora-rail-ui.rail-ribbon .ribbon-body { overflow: visible !important; }
    /* What it opened (watchShown marks it) is seen: a list, a grid of sizes, a palette. A dialog a ribbon tab draws is seen whenever it is there. */
    html.autora-rail-ui :is(.ribbon, header.excel-header) :is([data-autora-open], .modal-backdrop, [role="dialog"], [role="alertdialog"]) { visibility: visible; pointer-events: auto; }
    /* The editor pins some of them to their button and hides them while it is out of sight, which the button always is. */
    html.autora-rail-ui :is(.ribbon, header.excel-header) [data-autora-open] { position-visibility: always !important; }
    html.autora-rail-ui :is(.ribbon, header.excel-header) [data-autora-open]:not(.modal-backdrop) { box-sizing: border-box; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px);
      box-shadow: var(--autora-shadow-lg, 0 16px 48px -10px #000); outline: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .16); border-radius: 10px; }
    /* Sheets lays out in two rows, the ribbon's and the sheet's. Each is told its own, or the sheet would move up into the ribbon's (no
       height at all) while a command has the ribbon out of the way. */
    html.autora-rail-ui .app-shell { grid-template-rows: 0 minmax(0, 1fr) !important; }
    html.autora-rail-ui .app-shell > header.excel-header { grid-row: 1; }
    html.autora-rail-ui .app-shell > .sheet-body { grid-row: 2; }
    /* A side pane (Styles, Comments, the format pane) floats over the work area, beside the bar (above the dock on a phone): it never
       pushes the page or the slide sideways, so what is being worked on stays where it is. */
    html.autora-rail-ui aside.styles-pane, html.autora-rail-ui aside.comments-pane, html.autora-rail-ui aside.format-pane, html.autora-rail-ui aside.nav-pane {
      position: fixed !important; z-index: 60; box-sizing: border-box; border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .14) !important; border-radius: 16px; box-shadow: var(--autora-shadow-lg, 0 24px 60px -16px #000); overflow: hidden; }
    html.autora-desktop aside.styles-pane, html.autora-desktop aside.comments-pane, html.autora-desktop aside.format-pane { right: 12px; top: 12px; bottom: 12px; width: 300px !important; }
    html.autora-desktop aside.nav-pane { left: 12px; top: 12px; bottom: 12px; }
    html.autora-phone aside.styles-pane, html.autora-phone aside.comments-pane, html.autora-phone aside.format-pane, html.autora-phone aside.nav-pane { left: 8px; right: 8px; bottom: 64px; top: auto; width: auto !important; max-height: 55vh; }
    /* A list the menu presses an entry of for the person (the slide list's menu, the File tab) is never seen. */
    html.rail-listed .ctx-menu, html.rail-listed .file-menu { opacity: 0 !important; }
    html.autora-rail-ui .qa-btn, html.autora-rail-ui .autosave-toggle, html.autora-rail-ui .ribbon-tab-file { display: none !important; }
    html.autora-rail-ui .ribbon-tabs { overflow-x: auto; flex-wrap: nowrap; scrollbar-width: none; }
    html.autora-rail-ui .ribbon-tabs::-webkit-scrollbar { display: none; }
    html.autora-rail-ui .ribbon-tabs > * { flex: 0 0 auto; }
    html.autora-rail-ui .ribbon-body { overflow-x: auto; }
    html.autora-phone footer.status-bar, html.autora-phone .status-bar { display: none !important; }
    html.autora-phone #root { box-sizing: border-box; padding-bottom: 56px; }
    html.autora-phone .ribbon-tab { min-height: 40px; padding: 0 12px; border-radius: 12px; }
    html.autora-phone .slide-list { width: 76px !important; min-width: 0 !important; }
    html.autora-phone .thumb-resizer, html.autora-phone .notes-pane { display: none !important; }
    /* The card (Pages and Sheets on a desktop): nothing on screen until something is picked; then one small card beside the pick. */
    html.autora-card aside.styles-pane, html.autora-card aside.comments-pane, html.autora-card aside.format-pane { right: 12px; top: 12px; bottom: 12px; width: 300px !important; }
    html.autora-card aside.nav-pane { left: 12px; top: 12px; bottom: 12px; }
    html.autora-card.autora-docs #autora-rail { width: max-content; max-width: min(560px, calc(100vw - 16px)); }
    html.autora-card #autora-rail { left: 0; top: 0; flex-direction: row; flex-wrap: wrap; justify-content: flex-start; max-width: min(436px, calc(100vw - 16px)); gap: 2px; padding: 4px; border-radius: 12px;
      opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .12s, visibility 0s .12s; }
    html.autora-card #autora-rail[data-open="1"] { opacity: 1; visibility: visible; pointer-events: auto; transition: opacity .12s; }
    html.autora-card.autora-sheets #autora-rail { width: min(436px, calc(100vw - 16px)); }
    /* The card is solid: the words beside it must not read through it. */
    html.autora-card #autora-rail { background: var(--autora-s2, #151824); -webkit-backdrop-filter: none; backdrop-filter: none; }
    html.autora-card #autora-rail button.rb { width: 30px; height: 30px; }
    html.autora-card #autora-rail button.rb svg { width: 16px; height: 16px; }
    html.autora-card #autora-rail button.rb[data-need="0"] { display: none; }
    html.autora-card #autora-rail .div { width: 1px; height: 20px; margin: 0 2px; align-self: center; }
    html.autora-card #autora-rail .fx-slot { flex: 0 0 100%; height: var(--fx-h, 28px); }
    /* Sheets' formula bar (Univer's own, name box and all) leaves its strip at the top and sits in the card's first row; out of sight with the card. */
    html.autora-card [data-u-comp="formula-bar"] { position: fixed !important; z-index: 72; left: -10000px; top: 0; width: var(--fx-w, 428px) !important; box-sizing: border-box; border-radius: 8px; overflow: hidden; }
    html.autora-card.fx-on [data-u-comp="formula-bar"] { left: var(--fx-x); top: var(--fx-y); }
    /* Sheets (S-K2, Brian's answer 9): the sheet tabs stay, the status bar goes, and the formula bar with its name box shows only
       while a cell is being edited: slim, at the foot of the window (the top of a phone's, clear of the keyboard), never in a
       strip of its own over the grid. Parked off screen the rest of the time, so the editor keeps measuring it. */
    html.autora-sheets footer.status-bar { display: none !important; }
    /* Slides (S-K3, answer 10): no status bar; the notes pane is put away when a deck opens and comes back from the menu's Notes. */
    html.autora-slides footer.status-bar { display: none !important; }
    html.autora-sheets [data-u-comp="formula-bar"] { position: fixed !important; z-index: 72; left: -10000px; top: 0; width: min(560px, calc(100vw - 16px)) !important; box-sizing: border-box; border-radius: 8px; overflow: hidden; }
    html.autora-sheets:not(.fx-on) body.autora-cell-edit [data-u-comp="formula-bar"] { left: 8px; top: auto; bottom: 8px; box-shadow: var(--autora-shadow-lg, 0 12px 32px -8px rgba(0,0,0,.55)); }
    html.autora-sheets.autora-phone body.autora-cell-edit [data-u-comp="formula-bar"] { top: 8px; bottom: auto; }
    @keyframes autora-flash { 0%, 100% { box-shadow: 0 0 0 0 rgba(var(--autora-accent-rgb, 110, 91, 255), 0); } 30% { box-shadow: 0 0 0 4px rgba(var(--autora-accent-rgb, 110, 91, 255), .85); } }
    .autora-flash { animation: autora-flash 1.4s ease-in-out 2; border-radius: 6px; }
    /* A message the editor puts up for a moment ("Saved") sits at the foot of the window, centred, and never over the page itself
       (above the dock on a phone). */
    html.autora-rail-ui :is([class*="toast"], [class*="Toast"]):not(html, body) { position: fixed !important; top: auto !important; left: 50% !important; right: auto !important; bottom: 12px !important; transform: translateX(-50%) !important; max-width: calc(100vw - 24px); z-index: 80; pointer-events: none; }
    html.autora-rail-ui.autora-phone :is([class*="toast"], [class*="Toast"]):not(html, body) { bottom: 68px !important; }

    #autora-rail { position: fixed; z-index: 70; box-sizing: border-box; display: flex; align-items: center; gap: 4px; padding: 8px; font-family: inherit;
      background: var(--autora-s2, rgba(21,24,36,.92)); border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .13); box-shadow: var(--autora-shadow-lg, 0 18px 48px -12px rgba(0,0,0,.7)); backdrop-filter: blur(8px); }
    html.autora-desktop #autora-rail { right: 10px; top: 50%; transform: translateY(-50%); flex-direction: column; gap: 3px; padding: 5px; border-radius: 999px; max-height: calc(100% - 16px); overflow: hidden; }
    html.autora-phone #autora-rail { left: 0; right: 0; bottom: 0; height: 56px; justify-content: center; gap: 2px; padding: 8px 6px; border-width: 1px 0 0; border-radius: 0; background: var(--autora-s1, #0e1016); box-shadow: none; }
    #autora-rail button.rb { --tc: var(--autora-text-2, #98a1b6); flex: none; display: grid; place-items: center; border: 0; border-radius: 50%; cursor: pointer; padding: 0; color: var(--tc);
      background: color-mix(in srgb, var(--tc) 16%, transparent); touch-action: manipulation; transition: background .15s, box-shadow .15s; }
    html.autora-desktop #autora-rail button.rb { width: 34px; height: 34px; }
    html.autora-desktop #autora-rail button.rb svg { width: 18px; height: 18px; }
    html.autora-phone #autora-rail button.rb { width: 40px; height: 40px; }
    #autora-rail button.rb:hover:not(:disabled) { background: color-mix(in srgb, var(--tc) 28%, transparent); }
    #autora-rail button.rb.on { color: #fff; background: var(--tc); box-shadow: 0 6px 18px color-mix(in srgb, var(--tc) 45%, transparent); }
    #autora-rail button.rb:disabled { opacity: .35; cursor: default; }
    #autora-rail button.rb svg, .ar-tile svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    /* The bar follows the work (RULES below): a tool the document has nothing for collapses out of its place and fades, and the others slide;
       it comes back the same way. Hidden, it is out of the tab order and cannot be pressed. */
    #autora-rail button.rb { transition: background .15s, box-shadow .15s, opacity .25s, transform .25s, height .25s, width .25s, margin .25s; }
    html.autora-desktop #autora-rail button.rb[data-need="0"] { height: 0; margin: -1.5px 0; opacity: 0; transform: scale(.6); pointer-events: none; visibility: hidden; transition: background .15s, opacity .25s, transform .25s, height .25s, margin .25s, visibility 0s .25s; }
    html.autora-phone #autora-rail button.rb[data-need="0"] { width: 0; margin: 0 -1px; opacity: 0; transform: scale(.6); pointer-events: none; visibility: hidden; transition: background .15s, opacity .25s, transform .25s, width .25s, margin .25s, visibility 0s .25s; }
    @media (prefers-reduced-motion: reduce) { #autora-rail button.rb { transition: none !important; } }
    #autora-rail .div { flex: none; background: rgba(var(--autora-line-rgb, 255, 255, 255), .13); }
    html.autora-desktop #autora-rail .div { width: 20px; height: 1px; margin: 2px 0; }
    html.autora-phone #autora-rail .div { width: 1px; height: 24px; margin: 0 2px; }

    #autora-grid { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: 16px; background: var(--autora-scrim, rgba(8,9,13,.5)); backdrop-filter: var(--autora-scrim-blur, blur(10px) saturate(140%)); -webkit-backdrop-filter: var(--autora-scrim-blur, blur(10px) saturate(140%)); font-family: inherit; }
    #autora-grid .box { width: min(560px, 100%); max-height: min(88vh, 720px); overflow-y: auto; box-sizing: border-box; padding: 16px; border-radius: 20px; background: var(--autora-s1, #0e1016); border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .13); color: var(--autora-text, #edeff5); box-shadow: var(--autora-shadow-lg, 0 30px 80px -20px #000); }
    html.autora-phone #autora-grid .box { width: min(340px, 100%); padding: 12px; }
    #autora-grid .head { display: flex; align-items: center; gap: 8px; }
    #autora-grid h3 { margin: 0; font-size: 15px; font-weight: 600; flex: 1; }
    #autora-grid h4 { margin: 14px 4px 8px; font-size: 10.5px; font-weight: 500; letter-spacing: .08em; text-transform: uppercase; color: var(--autora-text-3, #7a8297); }
    #autora-grid .hint { margin: 4px 0 0; font-size: 12px; color: var(--autora-text-3, #7a8297); min-height: 1.4em; }
    #autora-grid .plain { border: 0; background: transparent; color: var(--autora-text-2, #98a1b6); font: inherit; font-size: 12px; padding: 4px 8px; border-radius: 999px; cursor: pointer; }
    #autora-grid .plain:hover { background: var(--autora-s2, #151824); color: var(--autora-text, #edeff5); }
    #autora-grid .x { width: 30px; height: 30px; padding: 0; border-radius: 50%; display: grid; place-items: center; }
    .ar-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
    html.autora-phone .ar-tiles { grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; }
    .ar-wrap { position: relative; --tc: var(--autora-text-2, #98a1b6); }
    .ar-tile { width: 100%; height: 76px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 0 4px; box-sizing: border-box; border: 0; border-radius: 16px; cursor: pointer; font: inherit; font-size: 11.5px; line-height: 1.15; text-align: center;
      color: var(--tc); background: color-mix(in srgb, var(--tc) 16%, transparent); }
    .ar-tile span { color: var(--autora-text, #edeff5); }
    .ar-tile:hover:not(:disabled) { background: color-mix(in srgb, var(--tc) 26%, transparent); }
    .ar-tile:disabled { opacity: .35; cursor: default; }
    .ar-tile.on { box-shadow: inset 0 0 0 1px rgba(var(--autora-accent-rgb, 110, 91, 255), .6); }
    html.autora-phone .ar-tile { height: 56px; border-radius: 14px; gap: 4px; font-size: 10px; }
    .ar-pin { position: absolute; top: 4px; right: 4px; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: pointer; background: transparent; color: var(--autora-text-3, #7a8297); }
    .ar-pin svg { width: 11px; height: 11px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    .ar-pin.on { color: #fff; background: var(--tc); }

    /* Ask Autora button and popover (card mode: appears when there is a selection). */
    #autora-ask-btn { flex: none; display: flex; align-items: center; gap: 4px; padding: 0 10px; height: 30px; border: 0; border-radius: 999px; background: var(--autora-accent, #6e5bff); color: #fff; font: 600 11.5px/1 inherit; cursor: pointer; white-space: nowrap; }
    html.autora-card #autora-ask-btn { height: 26px; font-size: 11px; }
    #autora-ask-btn svg { width: 14px; height: 14px; fill: none; stroke: none; }
    #autora-ask-btn:hover { opacity: .9; }
    /* A finger's way to the menu: the "⋯" on the selection (a hold selects, so the menu is never the hold's). */
    #autora-more { position: fixed; z-index: 94; display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border-radius: 999px;
      border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .16); background: var(--autora-s2, #151824); color: var(--autora-text, #edeff5); box-shadow: var(--autora-shadow-lg, 0 10px 24px -8px rgba(0,0,0,.7)); cursor: pointer; }
    #autora-more:active { transform: scale(.94); }
    #autora-more svg { width: 17px; height: 17px; }
    /* The context menu (M1): a short vertical list of groups at the pointer, a group's entries beside it. */
    #autora-menu { position: fixed; z-index: 95; left: 0; top: 0; font-family: inherit; }
    #autora-menu .am-list { display: flex; flex-direction: column; min-width: 168px; padding: 4px; box-sizing: border-box; border-radius: 10px;
      background: var(--autora-s2, rgba(21,24,36,.96)); border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .13); box-shadow: var(--autora-shadow-lg, 0 18px 48px -12px rgba(0,0,0,.7)); color: var(--autora-text, #edeff5); }
    #autora-menu .am-sub { position: absolute; min-width: 200px; }
    #autora-menu button { display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 10px; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
    #autora-menu button span { flex: 1; white-space: nowrap; }
    #autora-menu button i { font-style: normal; opacity: .6; }
    #autora-menu button kbd { font: inherit; font-size: 11px; opacity: .55; }
    #autora-menu button svg { width: 16px; height: 16px; flex: 0 0 16px; color: var(--tc, currentColor); stroke: currentColor; fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    #autora-menu button:is(:hover, :focus-visible, [aria-expanded="true"]):not(:disabled) { background: rgba(var(--autora-line-rgb, 255, 255, 255), .08); outline: none; }
    #autora-menu button.on { box-shadow: inset 2px 0 0 var(--tc, var(--autora-accent-light, #8b7bff)); }
    #autora-menu button:disabled { opacity: .4; cursor: default; }
    /* The pinned row: round icons in the bar's colours, above the groups. */
    #autora-menu .am-pins { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px 2px 6px; margin-bottom: 4px; border-bottom: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .1); }
    #autora-menu .am-pins[hidden] { display: none; }
    /* Ask Autora, at the top of every menu: type and press Enter, and it is said in the chat. */
    .autora-menu-ask { display: block; padding: 2px 2px 6px; margin-bottom: 4px; border-bottom: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .1); }
    .autora-menu-ask input { width: 100%; box-sizing: border-box; height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .14);
      background: rgba(var(--autora-line-rgb, 255, 255, 255), .04); color: var(--autora-text, #edeff5); font: inherit; font-size: 12px; outline: none; }
    .autora-menu-ask input::placeholder { color: var(--autora-text-3, #7a8297); }
    .autora-menu-ask input:focus { border-color: rgba(var(--autora-accent-rgb, 139, 123, 255), .7); box-shadow: 0 0 0 3px rgba(var(--autora-accent-rgb, 139, 123, 255), .18); }
    #autora-menu .am-pins button { width: 30px; height: 30px; padding: 0; justify-content: center; border-radius: 50%; background: color-mix(in srgb, var(--tc) 20%, transparent); }
    #autora-menu .am-pins button svg { color: var(--tc); }
    #autora-menu .am-pins button:is(:hover, :focus-visible):not(:disabled) { background: color-mix(in srgb, var(--tc) 34%, transparent); }
    #autora-menu .am-pins button.on { box-shadow: inset 0 0 0 1px var(--tc); }
    /* An entry and its pin. The pin shows on the row the pointer or the keys are on, and stays lit once pinned. */
    #autora-menu .am-row { display: flex; align-items: center; }
    #autora-menu .am-row > button:first-child { flex: 1; min-width: 0; }
    #autora-menu button.am-pin { flex: 0 0 26px; width: 26px; height: 26px; padding: 0; justify-content: center; opacity: 0; }
    #autora-menu button.am-pin svg { width: 13px; height: 13px; color: currentColor; }
    #autora-menu .am-row:is(:hover, :focus-within) button.am-pin, #autora-menu button.am-pin.is-pinned { opacity: .85; }
    #autora-menu button.am-pin.is-pinned { color: var(--autora-accent-light, #8b7bff); }
    /* The pinned tools the bar could not fit: a short named list behind the spill button, so a pin is never silently gone. */
    /* "#autora-rail button.rb" above is more specific than a lone id, so a hidden spill button used to be drawn all the same: a chevron
       with nothing behind it. The hidden state has to out-rank the bar's own rule. */
    #autora-rail button#autora-spill[hidden] { display: none; }
    #autora-spill-pop { position: fixed; z-index: 100; display: flex; flex-direction: column; gap: 2px; padding: 6px; background: var(--autora-s1, #0e1016); border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .18); border-radius: 14px; box-shadow: var(--autora-shadow-lg, 0 20px 50px -10px #000); font-family: inherit; }
    #autora-spill-pop .ar-spill-row { display: flex; align-items: center; gap: 10px; width: 100%; height: 32px; padding: 0 10px; border: 0; border-radius: 8px; background: none; color: var(--autora-text, #edeff5); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }
    #autora-spill-pop .ar-spill-row:hover, #autora-spill-pop .ar-spill-row:focus-visible { background: rgba(var(--autora-line-rgb, 255, 255, 255), .08); outline: none; }
    #autora-spill-pop .ar-spill-row svg { width: 16px; height: 16px; flex: none; color: var(--tc, var(--autora-text-2, #98a1b6)); }
    #autora-spill-pop .ar-spill-row.on { background: rgba(var(--autora-accent-rgb, 110, 91, 255), .22); }
    #autora-ask-pop { position: fixed; z-index: 100; background: var(--autora-s1, #0e1016); border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .18); border-radius: 14px; padding: 10px 12px; box-shadow: var(--autora-shadow-lg, 0 20px 50px -10px #000); width: min(300px,calc(100vw - 24px)); display: flex; flex-direction: column; gap: 8px; font-family: inherit; }
    #autora-ask-pop-title { font-size: 12px; font-weight: 600; color: var(--autora-text, #edeff5); }
    #autora-ask-pop-sub { font-size: 11px; color: var(--autora-text-3, #7a8297); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #autora-ask-input { background: rgba(var(--autora-line-rgb, 255, 255, 255), .07); border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .12); border-radius: 8px; padding: 7px 10px; color: var(--autora-text, #edeff5); font: inherit; font-size: 12.5px; outline: none; width: 100%; box-sizing: border-box; }
    #autora-ask-input:focus { border-color: rgba(var(--autora-accent-rgb, 110, 91, 255), .6); box-shadow: 0 0 0 3px rgba(var(--autora-accent-rgb, 110, 91, 255), .18); }
    #autora-ask-pop .ask-files { display: flex; flex-direction: column; gap: 2px; }
    #autora-ask-pop .ask-files[hidden] { display: none; }
    #autora-ask-pop .ask-file { display: flex; align-items: center; gap: 6px; width: 100%; padding: 5px 8px; border: 0; border-radius: 7px; background: transparent; color: var(--autora-text, #edeff5); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
    #autora-ask-pop .ask-file span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #autora-ask-pop .ask-file:hover, #autora-ask-pop .ask-file.is-active { background: rgba(var(--autora-accent-rgb, 110, 91, 255), .22); }
    #autora-ask-pop .ask-picked { display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 7px; background: rgba(var(--autora-accent-rgb, 110, 91, 255), .18); color: var(--autora-text, #edeff5); font-size: 11.5px; }
    #autora-ask-pop .ask-picked[hidden] { display: none; }
    #autora-ask-pop .ask-sugs { display: flex; flex-direction: column; gap: 2px; }
    #autora-ask-pop .ask-sugs[hidden] { display: none; }
    #autora-ask-pop .ask-sug { display: flex; align-items: center; gap: 6px; width: 100%; padding: 5px 8px; border: 0; border-radius: 7px; background: transparent; color: var(--autora-text, #edeff5); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
    #autora-ask-pop .ask-sug svg { width: 14px; height: 14px; flex: none; color: var(--tc, var(--autora-text-2, #98a1b6)); fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    #autora-ask-pop .ask-sug span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #autora-ask-pop .ask-sug small { flex: none; font-size: 10.5px; color: var(--autora-text-3, #7a8297); }
    #autora-ask-pop .ask-sug:hover, #autora-ask-pop .ask-sug.is-active { background: rgba(var(--autora-accent-rgb, 110, 91, 255), .22); }
    #autora-ask-pop .ask-picked span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #autora-ask-pop .ask-picked button { border: 0; background: transparent; color: var(--autora-text-2, #98a1b6); cursor: pointer; font: inherit; padding: 0 4px; }
    #autora-ask-foot { display: flex; gap: 6px; justify-content: flex-end; }
    #autora-ask-foot button { border: 0; border-radius: 8px; padding: 5px 12px; font: inherit; font-size: 12px; cursor: pointer; }
    .ask-cancel { background: rgba(var(--autora-line-rgb, 255, 255, 255), .06); color: var(--autora-text-2, #98a1b6); }
    .ask-cancel:hover { background: rgba(var(--autora-line-rgb, 255, 255, 255), .12); }
    .ask-send { background: var(--autora-accent, #6e5bff); color: #fff; font-weight: 500; }
    .ask-send:hover:not(:disabled) { background: var(--autora-accent-deep, #5a48e8); }
    .ask-send:disabled { opacity: .4; cursor: default; }
  `;
  const style = document.createElement("style");
  style.textContent = css;
  (document.head || root).appendChild(style);

  // The ribbon starts open in the editor's own memory (the ribbon sheet needs its body); the CSS above is what hides it.
  for (const key of ["aidocs.ribbonCollapsed", "ai-sheets-ribbon-collapsed", "ai-slides-ribbon-collapsed"]) {
    try { window.localStorage.setItem(key, "0"); } catch { /* no storage: the editor's default */ }
  }

  /* ---------------------------------------------------------------- the tools */
  const BLUE = "#2563eb", EMERALD = "#059669", AMBER = "#f59e0b", PURPLE = "#9333ea", INDIGO = "#4f46e5", SKY = "#0284c7", GOLD = "#d97706", ROSE = "#e11d48", CYAN = "#0891b2", SLATE = "#94a3b8";
  /** id, label, group, icon, colour, what it presses, how, flags. `jump` opens the ribbon on the control (and on `tab` first). */
  const t = (id, label, group, icon, color, starts, o = {}) => ({ id, label, group, icon, color, starts: starts || [], ...o });

  /* Glyphs the bar needs that the generated set (rail-icons.js) has no good one for: a font and a font size must not share one,
     and Bullets must not read as an alignment. Looked up first by svg(), so the generated file is left as generated. */
  const EXTRA_ICONS = {
    "minus": '<path d="M5 12h14"/>',
    "panel-bottom": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 15h18"/>',
    "font-family": '<path d="m3 18 5-12 5 12"/><path d="M5 14h6"/><circle cx="18" cy="15" r="3"/><path d="M21 12v6"/>',
    "font-size": '<path d="m2 18 5-12 5 12"/><path d="M4 14h6"/><path d="M19 4v16"/><path d="m16 7 3-3 3 3"/><path d="m16 17 3 3 3-3"/>',
    "bullets": '<circle cx="5" cy="6" r="1.6" fill="currentColor"/><circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="5" cy="18" r="1.6" fill="currentColor"/><path d="M10 6h11"/><path d="M10 12h11"/><path d="M10 18h11"/>',
    "printer": '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
    "shapes": '<path d="M8.3 10a.7.7 0 0 1-.6-1.1L11.4 2.6a.7.7 0 0 1 1.2 0l3.7 6.3a.7.7 0 0 1-.6 1.1z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/>',
    "chart-column": '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    "line-spacing": '<path d="M12 6h9"/><path d="M12 12h9"/><path d="M12 18h9"/><path d="M5 5v14"/><path d="m2 8 3-3 3 3"/><path d="m2 16 3 3 3-3"/>',
  };
  const HIST = [t("undo", "Undo", "History", "undo-2", SLATE, ["undo"], { phone: 1, desktop: 1 }), t("redo", "Redo", "History", "redo-2", SLATE, ["redo"], { desktop: 1 })];
  const CLIP = [
    t("cut", "Cut", "Clipboard", "scissors", SLATE, ["cut"]), t("copy", "Copy", "Clipboard", "copy", SLATE, ["copy"]),
    t("paste", "Paste", "Clipboard", "clipboard-paste", SLATE, ["paste"]), t("painter", "Format painter", "Clipboard", "paintbrush", SLATE, ["format painter"]),
  ];

  const TOOLS = {
    // Pages on a phone: the row is Bold, Italic and All tools; everything else is in All tools.
    docs: [
      ...HIST.map((h) => ({ ...h, phone: 0 })),
      t("bold", "Bold", "Text", "bold", EMERALD, ["bold"], { phone: 1, desktop: 1 }),
      t("italic", "Italic", "Text", "italic", EMERALD, ["italic"], { phone: 1, desktop: 1 }),
      t("underline", "Underline", "Text", "underline", EMERALD, ["underline"], { desktop: 1 }),
      t("strike", "Strikethrough", "Text", "strikethrough", EMERALD, ["strikethrough"]),
      t("highlight", "Highlight", "Text", "highlighter", AMBER, ["text highlight color"], { pop: 1, desktop: 1 }),
      t("color", "Text colour", "Text", "baseline", PURPLE, ["font color"], { pop: 1, desktop: 1 }),
      t("larger", "Bigger text", "Text", "a-arrow-up", EMERALD, ["increase font size"]),
      t("smaller", "Smaller text", "Text", "a-arrow-down", EMERALD, ["decrease font size"]),
      t("clearfmt", "Clear formatting", "Text", "eraser", ROSE, ["clear all formatting"]),
      // The font and its size are drop-downs of the editor's own (the caret beside each box), found by their whole name.
      t("fontfamily", "Font", "Text", "font-family", EMERALD, ["font"], { pop: 1, exact: 1, desktop: 1 }),
      t("fontsize", "Font size", "Text", "font-size", EMERALD, ["font size"], { pop: 1, exact: 1, desktop: 1 }),
      t("h1", "Heading", "Paragraph", "heading-1", INDIGO, ["heading 1"]),
      t("bullets", "Bullets", "Paragraph", "bullets", SKY, ["bullets"], { desktop: 1 }),
      t("numbering", "Numbering", "Paragraph", "list-ordered", SKY, ["numbering"], { desktop: 1 }),
      t("left", "Align left", "Paragraph", "align-left", INDIGO, ["align left"], { desktop: 1 }),
      t("centre", "Centre", "Paragraph", "align-center", INDIGO, ["center"], { desktop: 1 }),
      t("right", "Align right", "Paragraph", "align-right", INDIGO, ["align right"]),
      t("justify", "Justify", "Paragraph", "align-justify", INDIGO, ["justify"]),
      t("indent", "Indent", "Paragraph", "indent-increase", INDIGO, ["increase indent"]),
      t("outdent", "Outdent", "Paragraph", "indent-decrease", INDIGO, ["decrease indent"]),
      t("spacing", "Line spacing", "Paragraph", "line-spacing", INDIGO, ["line spacing"], { pop: 1 }),
      // Put into the document: each is on the Insert tab, which the bar opens (unseen) before it presses.
      t("table", "Table", "Insert", "table", CYAN, ["insert a table"], { pop: 1, tab: "insert", desktop: 1 }),
      t("picture", "Picture", "Insert", "image", CYAN, ["insert a picture"], { tab: "insert", desktop: 1 }),
      t("pagebreak", "Page break", "Insert", "panel-top", CYAN, ["start the next paragraph on a new page"], { tab: "insert", desktop: 1 }),
      t("comment", "Comment", "Insert", "message-square", GOLD, ["add a comment on the selection", "select the text to comment on first"], { tab: "insert", desktop: 1 }),
      t("ruler", "Ruler", "View", "ruler", BLUE, ["show/hide the ruler"], { tab: "view", desktop: 1 }),
      /* What S-K1 names in Insert, Page and Review, as fixed entries (not only what the ribbon scan happens to find), each by the
         editor's own name for its button on its tab. A drop-down (Size, Margins...) opens beside the menu, as Font does. */
      t("link", "Link", "Insert", "link", CYAN, ["insert hyperlink"], { tab: "insert" }),
      t("header", "Header", "Insert", "panel-top", CYAN, ["edit header"], { tab: "insert" }),
      t("footer", "Footer", "Insert", "panel-bottom", CYAN, ["edit footer"], { tab: "insert" }),
      t("contents", "Table of contents", "Insert", "book-open", CYAN, ["add a table of contents"], { tab: "references", pop: 1 }),
      t("pagesize", "Page size", "Page", "layout-template", INDIGO, ["size"], { tab: "layout", exact: 1, pop: 1 }),
      t("margins", "Margins", "Page", "layout-grid", INDIGO, ["margins"], { tab: "layout", exact: 1, pop: 1 }),
      t("orientation", "Orientation", "Page", "arrow-right-left", INDIGO, ["orientation"], { tab: "layout", exact: 1, pop: 1 }),
      t("columns", "Columns", "Page", "columns-3", INDIGO, ["columns"], { tab: "layout", exact: 1, pop: 1 }),
      t("spelling", "Spelling", "Review", "spell-check", GOLD, ["check spelling as you type"], { tab: "review" }),
      t("find", "Find", "Edit", "search", BLUE, ["find text in the document"]), t("replace", "Replace", "Edit", "replace", BLUE, ["find and replace"]),
      t("selectall", "Select all", "Edit", "text-select", BLUE, ["select the whole document"]), t("words", "Word count", "Edit", "hash", SKY, ["word count"]),
      t("track", "Track changes", "Edit", "file-diff", ROSE, ["track changes"]),
      // What the status bar held, which a piece does not show (docs/PANACEA-SPEC.md, S-W1): its views, Go To and the zoom.
      t("goto", "Go to page", "View", "search", BLUE, ["go to"], { exact: 1 }),
      t("printlayout", "Print layout", "View", "panel-top", BLUE, ["print layout"], { exact: 1 }),
      t("weblayout", "Web layout", "View", "panel-top", BLUE, ["web layout"], { exact: 1 }),
      t("outline", "Outline", "View", "list-ordered", BLUE, ["outline"], { exact: 1 }),
      t("readmode", "Read mode", "View", "eye", BLUE, ["read mode"], { exact: 1 }),
      t("zoomout", "Zoom out", "View", "minus", BLUE, [], { css: "footer.status-bar .zoom-btn", nth: 0 }),
      t("zoomin", "Zoom in", "View", "plus", BLUE, [], { css: "footer.status-bar .zoom-btn", nth: 1 }),
      t("zoomto", "Zoom…", "View", "search", BLUE, [], { css: "footer.status-bar .zoom-value", pop: 1 }),
      ...CLIP,
    ],
    sheets: [
      ...HIST,
      t("bold", "Bold", "Text", "bold", EMERALD, ["bold"], { phone: 1, desktop: 1 }),
      t("italic", "Italic", "Text", "italic", EMERALD, ["italic"], { phone: 1, desktop: 1 }),
      t("underline", "Underline", "Text", "underline", EMERALD, ["underline"], { desktop: 1 }),
      t("strike", "Strikethrough", "Text", "strikethrough", EMERALD, ["strikethrough"]),
      t("larger", "Bigger text", "Text", "a-arrow-up", EMERALD, ["increase font size"]), t("smaller", "Smaller text", "Text", "a-arrow-down", EMERALD, ["decrease font size"]),
      t("fontfamily", "Font", "Text", "font-family", EMERALD, ["font family"], { exact: 1, desktop: 1 }),
      t("fontsize", "Font size", "Text", "font-size", EMERALD, ["font size"], { exact: 1, desktop: 1 }),
      t("color", "Text colour", "Colour", "baseline", PURPLE, ["font color"], { desktop: 1 }),
      t("fill", "Fill colour", "Colour", "paint-bucket", AMBER, ["fill color"], { phone: 1, desktop: 1 }),
      t("borders", "Borders", "Colour", "grid-3x3", INDIGO, ["borders"], { pop: 1 }),
      t("left", "Align left", "Align", "align-left", INDIGO, ["align left"], { desktop: 1 }), t("centre", "Centre", "Align", "align-center", INDIGO, ["align center"]),
      t("right", "Align right", "Align", "align-right", INDIGO, ["align right"]), t("wrap", "Wrap text", "Align", "wrap-text", INDIGO, ["wrap text"], { desktop: 1 }),
      t("merge", "Merge cells", "Align", "merge", INDIGO, ["merge cells"], { pop: 1 }),
      t("currency", "Currency", "Numbers", "dollar-sign", GOLD, ["currency"], { desktop: 1 }), t("percent", "Percent", "Numbers", "percent", GOLD, ["percent"], { desktop: 1 }),
      t("thousands", "Thousands", "Numbers", "hash", GOLD, ["thousands"]), t("moredec", "More decimals", "Numbers", "plus", GOLD, ["increase decimal"]), t("lessdec", "Fewer decimals", "Numbers", "table-properties", GOLD, ["decrease decimal"]),
      t("insrow", "Insert row", "Cells", "rows-3", CYAN, ["insert row"], { phone: 1, desktop: 1 }), t("inscol", "Insert column", "Cells", "columns-3", CYAN, ["insert column"], { phone: 1, desktop: 1 }),
      t("delrow", "Delete row", "Cells", "trash-2", ROSE, ["delete row"]), t("delcol", "Delete column", "Cells", "trash-2", ROSE, ["delete column"]),
      t("fmtcells", "Format cells", "Cells", "table-properties", BLUE, ["format cells"]),
      t("autosum", "AutoSum", "Data", "sigma", SKY, ["autosum"], { pop: 1, phone: 1, desktop: 1 }), t("sort", "Sort & filter", "Data", "funnel", SKY, ["sort & filter"], { pop: 1 }),
      t("cond", "Conditional formatting", "Data", "palette", AMBER, ["conditional formatting"], { pop: 1 }), t("astable", "Format as table", "Data", "table-properties", INDIGO, ["format as table"], { pop: 1 }),
      t("styles", "Cell styles", "Data", "palette", PURPLE, ["cell styles"], { pop: 1 }),
      t("replace", "Replace", "Edit", "replace", BLUE, ["replace"]), t("goto", "Go to", "Edit", "search", BLUE, ["go to"]),
      ...CLIP,
    ],
    slides: [
      ...HIST,
      t("newslide", "New slide", "Slides", "square-plus", CYAN, ["new blank slide"], { phone: 1, desktop: 1 }),
      t("layoutpick", "Layout", "Slides", "layout-template", INDIGO, ["change current slide layout"], { pop: 1, phone: 1, desktop: 1 }),
      t("section", "Add section", "Slides", "plus", CYAN, ["add a section"]),
      t("present", "Present", "Slides", "play", ROSE, ["full-screen show"], { phone: 1, desktop: 1 }),
      t("bold", "Bold", "Text", "bold", EMERALD, ["bold"], { phone: 1, desktop: 1 }),
      t("italic", "Italic", "Text", "italic", EMERALD, ["italic"], { phone: 1, desktop: 1 }),
      t("underline", "Underline", "Text", "underline", EMERALD, ["underline"], { phone: 1, desktop: 1 }),
      t("strike", "Strikethrough", "Text", "strikethrough", EMERALD, ["strikethrough"]),
      t("color", "Text colour", "Text", "baseline", PURPLE, ["font color"], { pop: 1, desktop: 1 }),
      t("larger", "Bigger text", "Text", "a-arrow-up", EMERALD, ["increase font size"], { desktop: 1 }), t("smaller", "Smaller text", "Text", "a-arrow-down", EMERALD, ["decrease font size"], { desktop: 1 }),
      t("clearfmt", "Clear formatting", "Text", "eraser", ROSE, ["clear all formatting"]), t("para", "Paragraph", "Text", "align-left", INDIGO, ["paragraph"], { pop: 1 }),
      t("formatpane", "Format pane", "Arrange", "panel-right", BLUE, ["show or hide the format pane"], { desktop: 1 }), t("arrange", "Align & distribute", "Arrange", "layout-grid", INDIGO, ["align or evenly distribute"], { pop: 1 }),
      t("notes", "Notes", "Arrange", "message-square", SKY, ["hide notes", "show notes"]),
      /* SL-2 (S-K3): Duplicate and Delete slide are only on the slide list's own menu in the editor, so they are pressed there
         (`thumb`, the editor's words); Insert's picture, shape, table and chart are its Insert tab's buttons, by their tips. */
      t("dupslide", "Duplicate slide", "Slides", "copy", CYAN, [], { thumb: "duplicate slide" }),
      t("delslide", "Delete slide", "Slides", "trash-2", ROSE, [], { thumb: "delete slide" }),
      t("picture", "Picture", "Insert", "image", CYAN, ["insert a picture"], { tab: "insert" }),
      t("shape", "Shape", "Insert", "shapes", CYAN, ["insert a shape"], { pop: 1, tab: "insert" }),
      t("table", "Table", "Insert", "table", CYAN, ["insert a table"], { pop: 1, tab: "insert" }),
      t("chart", "Chart", "Insert", "chart-column", CYAN, ["insert a chart"], { pop: 1, tab: "insert" }),
      /* DO-6 (S-P7): the editor's File tab is hidden; Open, Save, Save as and Export as PDF are the piece's own, and what is
         left (Print, Export as images) is pressed in that tab's own list (`file`, the editor's words). Pages' File tab has
         only Open, Save and Save as, all in the menu already. */
      t("print", "Print…", "File", "printer", SLATE, [], { file: "print" }),
      t("images", "Export as images…", "File", "image", SLATE, [], { file: "export as images" }),
      ...CLIP,
    ],
  }[app];

  /* ------------------------------------------------------------ the editor's own buttons */
  const named = (el) => ["data-tip", "aria-label", "title"].map((a) => (el.getAttribute(a) || "").trim().toLowerCase()).filter(Boolean);
  const mine = (el) => el.closest("#autora-rail, #autora-grid, #autora-ask-pop, #autora-menu, #autora-touch") || el.classList.contains("ai-entry");
  /** The editor's button whose name starts with one of `starts` (is one of them, when `exact`: "Font" is not "Font color"), never one of ours and never an AI one. */
  function find(starts, exact = false) {
    for (const el of document.querySelectorAll("button, [role=button]")) {
      if (mine(el)) continue;
      const names = named(el);
      if (starts.some((s) => names.some((n) => (exact ? n === s : n.startsWith(s))))) return el;
    }
    return null;
  }
  const isOn = (el) => !!el && (el.getAttribute("aria-pressed") === "true" || el.classList.contains("active") || el.classList.contains("is-active") || el.classList.contains("on"));
  const isOff = (el) => !el || el.disabled || el.getAttribute("aria-disabled") === "true";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /** Press a button the way a hand does: some of the editors' buttons act on the press, not on the click. */
  function press(el) {
    if (!el) return;
    const at = el.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, view: window, clientX: at.left + at.width / 2, clientY: at.top + at.height / 2, button: 0 };
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      el.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, { ...init, pointerType: "mouse", isPrimary: true }) : new MouseEvent(type, init));
    }
    el.click();
  }

  /** The label a ribbon control goes by: the start of its name, without the shortcut or the tip after it. */
  const short = (el) => {
    const shown = (el.textContent || "").trim().replace(/\s+/g, " ");
    const tip = (el.getAttribute("data-tip") || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim();
    let nice = (tip || shown).split(/\s*[:—(]\s*/)[0].trim().replace(/^(insert|add|create)\s+(a|an|the)\s+/i, "").replace(/^(insert|add)\s+/i, "");
    if (nice.length > 24 && shown && shown.length <= 24) nice = shown;
    nice = nice.charAt(0).toUpperCase() + nice.slice(1);
    return nice.length > 24 ? `${nice.slice(0, 23)}…` : nice;
  };
  /** The controls of the ribbon tab that is open: not the tabs, not the title row, not a drop-down's second half. */
  function controlsOfTab() {
    const box = document.querySelector(".ribbon, header.excel-header");
    if (!box) return [];
    const out = [];
    for (const el of box.querySelectorAll("button, [role=button]")) {
      if (mine(el) || el.closest(".ribbon-tabs, .qa-btn") || el.classList.contains("ribbon-tab") || el.classList.contains("qa-btn")) continue;
      if (/caret/.test(el.className?.toString() || "")) continue;
      const label = short(el);
      if (!label || label.length < 2) continue;
      out.push({ el, label, names: named(el), icon: el.querySelector("svg, img")?.outerHTML ?? "" });
    }
    return out;
  }

  /* ----------------------------------------------- which ribbon tab is open, and every command on every tab */
  const TABS = {
    docs: [["home", "Home", BLUE], ["insert", "Insert", CYAN], ["draw", "Draw", PURPLE], ["design", "Design", AMBER], ["layout", "Layout", INDIGO], ["references", "References", SKY], ["review", "Review", GOLD], ["view", "View", BLUE]],
    sheets: [["home", "Home", BLUE], ["insert", "Insert", CYAN], ["page layout", "Page layout", INDIGO], ["formulas", "Formulas", SKY], ["data", "Data", SKY], ["review", "Review", GOLD], ["view", "View", BLUE]],
    slides: [["home", "Home", BLUE], ["insert", "Insert", CYAN], ["draw", "Draw", PURPLE], ["design", "Design", AMBER], ["transitions", "Transitions", INDIGO], ["animations", "Animations", GOLD], ["slide show", "Slide show", ROSE], ["review", "Review", GOLD], ["view", "View", BLUE]],
  }[app];
  const RIBBON = ".ribbon, header.excel-header";
  /* Which tab is open is read from the editor, never remembered: it opens one by itself when a table, a picture or a chart is
     picked, and takes it away again with the pick. */
  const tabEls = () => [...document.querySelectorAll(".ribbon-tabs button")].filter((b) => !mine(b) && !b.classList.contains("qa-btn") && !b.classList.contains("ribbon-tab-file"));
  const tabName = (b) => (b.textContent || "").trim().toLowerCase();
  const openTab = () => { const on = tabEls().find((b) => b.classList.contains("active")); return on ? tabName(on) : ""; };
  /** Opens a ribbon tab (unseen) and waits for its controls, which the editor draws before its next task. The tab that is open
      is left alone: pressing it again folds the ribbon away. */
  async function showTab(name) {
    if (openTab() === name) return;
    press(tabEls().find((b) => tabName(b) === name) || null);
    for (let i = 0; i < 4 && openTab() !== name; i++) await null;
    for (let i = 0; i < 30 && openTab() && openTab() !== name; i++) await wait(10);
  }
  /** Every curated tool already names its button, so a command the ribbon has under one of those names is not listed twice. */
  const curated = (names) => TOOLS.some((x) => x.starts.some((s) => names.some((n) => n.startsWith(s))));
  let scanned = false;
  async function scan() {
    if (scanned) return;
    scanned = true;
    const found = [];
    for (const [key, label, color] of TABS) {
      await showTab(key);
      const seen = new Set();
      for (const c of controlsOfTab()) {
        const id = `r:${key}:${c.label.toLowerCase()}`;
        if (seen.has(id) || curated(c.names)) continue;
        seen.add(id);
        found.push({ id, label: c.label, group: label, color, tab: key, names: c.names.length ? c.names : [c.label.toLowerCase()], iconHtml: c.icon, starts: [], auto: 1, pop: /dropdown|caret|menu/.test(c.el.className?.toString() || "") || !!c.el.getAttribute("aria-haspopup") });
      }
    }
    await showTab("home");
    for (const x of found) { TOOLS.push(x); byId.set(x.id, x); }
    refresh();
    // Every command is read and the Home tab is back: tools can be pressed and their state read (tests wait for this).
    root.setAttribute("data-rail-scanned", "1");
  }

  let busy = false;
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
  function watchShown(button) {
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
  /** An entry of a list the editor opens itself (the slide list's menu, the File tab), by the words it shows. */
  async function pressListed(box, words) {
    for (let i = 0; i < 20; i++) {
      const el = [...document.querySelectorAll(`${box} button`)].find((b) => (b.textContent || "").trim().toLowerCase().startsWith(words));
      if (el) { if (!isOff(el)) press(el); return; }
      await wait(30);
    }
  }
  async function runListed(tool) {
    document.documentElement.classList.add("rail-listed");
    try {
      if (tool.thumb) {
        const th = document.querySelector(".thumb.active, .sorter-item.active");
        if (!th) return;
        const at = th.getBoundingClientRect();
        th.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: at.left + at.width / 2, clientY: at.top + at.height / 2, button: 2 }));
        await pressListed(".ctx-menu", tool.thumb);
      } else {
        const tab = document.querySelector(".ribbon-tab-file");
        if (!tab) return;
        if (!document.querySelector(".file-menu")) tab.click();
        await pressListed(".file-menu", tool.file);
      }
    } finally {
      // What the entry opened (the editor's Print dialog) stays; a list left open because its entry was not there is put away.
      if (document.querySelector(".ctx-menu")) document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      if (document.querySelector(".file-menu")) document.querySelector(".ribbon-tab-file")?.click();
      document.documentElement.classList.remove("rail-listed");
    }
  }
  /** Presses a tool: the editor's own button, on its ribbon tab, with whatever it opens coming where `at` is. */
  async function run(tool, at = null) {
    if (busy) return;
    busy = true;
    try {
      if (tool.thumb || tool.file) { await runListed(tool); return; }
      await putAway();
      await showTab(tool.tab || "home");
      const el = tool.auto
        ? (controlsOfTab().find((c) => c.names.join("|") === tool.names.join("|") || c.label === tool.label) || {}).el
        : tool.css ? byCss(tool) : find(tool.starts, tool.exact);
      if (!el) return;
      shown = watchShown(el);
      if (shown) { setAnchor(true); lineUp(el, at || cardSpot()); }
      press(el);
      // Drawn by the next frame, if it opens anything; a command that only does something leaves nothing laid out.
      await Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), wait(120)]);
      if (shown && !shown.pops.size) setAnchor(false);
    } finally { busy = false; }
  }
  /* The person moving on puts away what a command opened: a press in the work, Escape. The editor's own lists close by
     themselves then, so this only sees to one that did not. Only a real press: the ones this shim makes on the editor's
     buttons are not the person moving on (heard as such, they closed every list and dialog as it opened). */
  const elsewhere = (e) => e.isTrusted && !!shown && e.target instanceof Element && !mine(e.target)
    && !e.target.closest("[role=dialog], .modal, .modal-backdrop, #autora-pmenu") && ![...shown.pops].some((p) => p.contains(e.target));
  const moveOn = () => { const it = shown; setTimeout(() => { if (shown === it) void putAway(); }, 250); };
  document.addEventListener("pointerdown", (e) => { if (elsewhere(e)) moveOn(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && shown && !grid) moveOn(); }, true);

  /* ---------------------------------------------------------------- card positioning (docs / sheets desktop) */
  /*
   * Ask Autora contract (host op: "ask-selection"):
   *   payload: { app: "docs"|"sheets"|"slides", range: string, text: string, instruction: string }
   *   The shell's OfficeWindow.tsx handles "ask-selection" by posting to /api/sessions/:id/message
   *   with a prefixed user message: "[Autora App: range] instruction\n<selection>text</selection>"
   *   Another engine opts in by calling window.__autora.host("ask-selection", payload) with the same shape.
   */
  function cardSpot() {
    if (app === "docs") {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const r = sel.getRangeAt(0).getBoundingClientRect();
        if (r.width || r.height) return r;
      }
    }
    if (lastPointer) return { left: lastPointer.x, top: lastPointer.y, right: lastPointer.x, bottom: lastPointer.y, width: 0, height: 0 };
    return null;
  }

  /** Pages: where the caret (or the picked words) is on screen, the line the card must never cover. Null when the caret is not in the page. */
  function caretSpot() {
    const sel = window.getSelection();
    const surface = document.querySelector(".ProseMirror");
    if (!sel || !sel.rangeCount || !surface || !sel.anchorNode || !surface.contains(sel.anchorNode)) return null;
    const range = sel.getRangeAt(0);
    let r = range.getBoundingClientRect();
    if (!r.width && !r.height) r = range.getClientRects()[0] || r;
    // An empty line gives a caret no rectangle at all: the line's own box stands in for it.
    if (!r.width && !r.height) {
      const el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
      r = el ? el.getBoundingClientRect() : r;
    }
    return r.width || r.height ? r : null;
  }
  /** Pages: follow the caret as it moves, at most once a frame. */
  let following = 0;
  function followCaret() {
    if (following || app !== "docs" || !card) return;
    following = requestAnimationFrame(() => {
      following = 0;
      if (!bar || bar.getAttribute("data-open") !== "1") return;
      const spot = caretSpot();
      if (spot) placeCard(spot);
    });
  }

  /* cardRect:begin */
  /** Where the Pages card goes. Never intersects `surface` unless nothing else fits. Pure: rects in, a position out. */
  function cardRect({ caret, surface, viewport, cardW, cardH, margin, statusTop }) {
    const gap = 8;
    // The status bar is a no-go band: its buttons and zoom must stay reachable, so nothing is placed below its top edge.
    const floor = (statusTop == null ? viewport.height : statusTop) - margin;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
    const fits = (l, t) => l >= margin && t >= margin && l + cardW <= viewport.width - margin && t + cardH <= floor;
    const midY = (caret.top + caret.bottom) / 2;
    const sideTop = clamp(midY - cardH / 2, margin, Math.max(margin, floor - cardH));
    const right = surface.right + gap;
    if (fits(right, sideTop)) return { left: right, top: sideTop, placed: "right" };
    const left = surface.left - gap - cardW;
    if (fits(left, sideTop)) return { left, top: sideTop, placed: "left" };
    // Above or below: on the caret, kept inside the surface's own width (and the window's).
    const alongX = clamp(clamp(caret.left, surface.left, Math.max(surface.left, surface.right - cardW)), margin, Math.max(margin, viewport.width - margin - cardW));
    const above = surface.top - gap - cardH;
    if (fits(alongX, above)) return { left: alongX, top: above, placed: "above" };
    const below = surface.bottom + gap;
    if (fits(alongX, below)) return { left: alongX, top: below, placed: "below" };
    /* No gutter holds the card at its natural width (the page is nearly the whole window). Shrinking into the wider gutter still keeps
       it off the words, which is the rule that matters; sitting over the line being typed is not an option. */
    const MIN_W = 120;
    const rightRoom = viewport.width - margin - right;
    const leftRoom = surface.left - gap - margin;
    const room = Math.max(rightRoom, leftRoom);
    if (room >= MIN_W) {
      const w = Math.min(cardW, Math.floor(room));
      const l = rightRoom >= leftRoom ? right : surface.left - gap - w;
      return { left: Math.max(margin, l), top: sideTop, placed: "gutter", width: w };
    }
    // Only when the page fills the window entirely: as low as it can sit without covering the status bar.
    return { left: clamp(caret.left, margin, Math.max(margin, viewport.width - margin - cardW)), top: Math.max(margin, floor - cardH), placed: "fallback" };
  }
  /* cardRect:end */

  function placeCard(spot) {
    if (!bar || !spot) return;
    if (app === "docs") {
      /* Out of the text column: beside the page, then above it, then below it. Over the work only when the page fills the window. */
      const surfaceEl = document.querySelector(".ProseMirror");
      const caret = { left: spot.left, top: spot.top, right: spot.right, bottom: spot.bottom };
      const sr = surfaceEl ? surfaceEl.getBoundingClientRect() : caret;
      const surface = { left: sr.left, top: sr.top, right: sr.right, bottom: sr.bottom };
      const statusEl = document.querySelector(".status-bar");
      const sbr = statusEl ? statusEl.getBoundingClientRect() : null;
      const statusTop = sbr && sbr.height > 0 ? sbr.top : window.innerHeight;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      // The width the card wants with nothing in its way: remembered while it is at full size, so a shrink can be undone when the
      // window grows again (asking the shrunken card would always say "this fits the gutter" and it would never widen back).
      if (!cardMaxW) bar.dataset.natw = String(Math.round(bar.offsetWidth || 200));
      const natW = Number(bar.dataset.natw) || (bar.offsetWidth || 200);
      const size = () => {
        const h = bar.offsetHeight || 48;
        const at = cardRect({ caret, surface, viewport, cardW: natW, cardH: h, margin: 8, statusTop });
        return { at, h };
      };
      let { at } = size();
      const want = at.width && Math.abs(at.width - (bar.offsetWidth || 0)) > 1 ? at.width : 0;
      if (want) {
        cardMaxW = want;
        bar.style.width = `${Math.round(want)}px`;
        balanceCard();
        ({ at } = size());
      } else if (cardMaxW && !at.width) {
        cardMaxW = 0;
        bar.style.width = "";
        balanceCard();
        ({ at } = size());
      }
      bar.style.left = `${Math.round(at.left)}px`;
      bar.style.top = `${Math.round(at.top)}px`;
      bar.setAttribute("data-placed", at.placed);
      return;
    }
    const margin = 10;
    const cardW = bar.offsetWidth || 200;
    const cardH = bar.offsetHeight || 48;
    let left = spot.left;
    let top = (spot.bottom != null ? spot.bottom : spot.top) + 10;
    if (left + cardW > window.innerWidth - margin) left = Math.max(margin, window.innerWidth - cardW - margin);
    if (top + cardH > window.innerHeight - margin) top = Math.max(margin, (spot.top || 0) - cardH - 10);
    if (left < margin) left = margin;
    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(top)}px`;
  }

  function openCard(spot) {
    // The right-click menu is the one thing at the pointer while it is open. In Sheets it is the only one: a click in the grid
    // brings nothing up (the person asked for no pop-up on a pick); the tools are a right-click away, pinned ones first.
    if (!card || !bar || app === "sheets" || document.getElementById("autora-menu")) return;
    if (app === "docs") placeCard(caretSpot() || spot);
    else if (spot) placeCard(spot);
    bar.setAttribute("data-open", "1");
  }

  function closeCard() {
    if (!card || !bar) return;
    bar.setAttribute("data-open", "0");
    root.classList.remove("fx-on");
    closeAsk();
  }

  if (card) {
    // Open the card when the person interacts with the grid (sheets) or the document (docs).
    document.addEventListener("pointerup", (e) => {
      if (!bar || !e.target || mine(e.target) || e.button !== 0) return;
      const inWork = !!(
        (app === "sheets" && e.target.closest?.("#univer-container, .spreadsheet, [data-u-comp]")) ||
        (app === "docs" && e.target.closest?.(".ProseMirror, [contenteditable='true']"))
      );
      if (inWork) {
        lastPointer = { x: e.clientX, y: e.clientY };
        setTimeout(() => { const c = readContext(); if (c.doc) openCard(cardSpot()); }, 60);
      }
    }, true);

    // Close when the person clicks outside both the editor and our card.
    document.addEventListener("pointerdown", (e) => {
      if (!bar || bar.getAttribute("data-open") !== "1" || !e.target || mine(e.target)) return;
      const keepOpen = !!(
        (app === "sheets" && e.target.closest?.("#univer-container, .spreadsheet, [data-u-comp]")) ||
        (app === "docs" && e.target.closest?.(".ProseMirror, [contenteditable='true']"))
      );
      // Pages keeps its card while the document is open: a click in the page's empty space or outside it does not put it away.
      if (!keepOpen && app !== "docs") setTimeout(closeCard, 50);
    }, true);

    // For docs: also open/update card position when the selection changes.
    if (app === "docs") {
      document.addEventListener("selectionchange", () => {
        if (!bar) return;
        const sel = window.getSelection();
        const surface = document.querySelector(".ProseMirror");
        if (sel && surface && sel.anchorNode && surface.contains(sel.anchorNode)) {
          const spot = (() => {
            if (!sel.rangeCount) return null;
            const r = sel.getRangeAt(0).getBoundingClientRect();
            return (r.width || r.height) ? r : null;
          })();
          if (spot) lastPointer = { x: spot.right || spot.left, y: spot.bottom || spot.top };
          /* Only words that are picked bring the card up from here. A bare caret is the person's click (the pointer handler above opens
             it) or the editor putting one in the document by itself as it loads, and that must not show tools nobody asked for. */
          if (!sel.isCollapsed) setTimeout(() => { const c = readContext(); if (c.doc) openCard(spot || cardSpot()); }, 50);
          else followCaret();
        } else if (bar.getAttribute("data-open") === "1" && app !== "docs") {
          setTimeout(() => {
            const sel2 = window.getSelection();
            const s2 = document.querySelector(".ProseMirror");
            if (!sel2 || !s2 || !sel2.anchorNode || !s2.contains(sel2.anchorNode)) closeCard();
          }, 200);
        }
      });
    }

    // Pages' card stays while the document is open; it goes when the document is not in front (the page is hidden), and not for a click or a blur.
    if (app === "docs") document.addEventListener("visibilitychange", () => { if (document.hidden) closeCard(); });

    // Escape closes the card.
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && bar && bar.getAttribute("data-open") === "1" && !grid) closeCard(); }, true);

    /* The card belongs to the cell (or words) it came to (R17b). It sits at a point on the screen, so when the work moves under
       it -- a scroll, a pan, a zoom, the window resized, the pick moved with the keys -- it would stay where it was and drift
       off its cell, across the work. So it goes as soon as the view moves, and comes back at the pick on the next click. A
       formula being typed in its bar is the exception: that bar is where the person is typing, and it stays with them. */
    const typingFx = () => !!document.activeElement?.closest?.("[data-u-comp='formula-bar']");
    const viewMoved = (e) => {
      // Pages' card goes with its line: a scroll, a wheel or a resize moves it to where the caret now is, rather than putting it away.
      if (app === "docs") { followCaret(); return; }
      // Only what the person does: this shim tells the editor of its own changes with made-up resizes (refit, below).
      if (!e.isTrusted || !bar || bar.getAttribute("data-open") !== "1" || typingFx()) return;
      if (e.target instanceof Element && mine(e.target)) return;
      closeCard();
    };
    const WORK = app === "sheets" ? "#univer-container, .spreadsheet, [data-u-comp]" : ".ProseMirror, [contenteditable='true']";
    // A scroll of the work itself (the page, or the grid's own panes), not of a list or field that scrolls inside a dialog.
    const ofWork = (e) => e.target === document || e.target === document.documentElement || e.target === document.body
      || (e.target instanceof Element && (e.target.matches(WORK) || !!e.target.querySelector?.(WORK)));
    document.addEventListener("wheel", (e) => { if (e.target instanceof Element && e.target.closest(WORK)) viewMoved(e); }, { capture: true, passive: true });
    document.addEventListener("scroll", (e) => { if (bar?.getAttribute("data-open") === "1" && ofWork(e)) viewMoved(e); }, { capture: true, passive: true });
    window.addEventListener("resize", viewMoved);
    // In Sheets the keys move the pick to another cell (Pages' card follows its selection as it changes, above).
    const MOVES = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", "Tab", "Enter"]);
    if (app === "sheets") document.addEventListener("keydown", (e) => { if (MOVES.has(e.key) && !e.altKey) viewMoved(e); }, true);
  }

  /* ------------------------------------------------------- the bar follows the work */
  /*
   * What the work needs on the bar now (docs/TOOL-RAIL.md, "The bar follows the work"). A tool with a rule is there when its rule says so;
   * one without is always there (once a document is open: with none, the bar has no tools). Everything stays in All tools. An app with no
   * RULES keeps the bar it has always had (all three have them now).
   */
  const RULES = {
    docs: {
      // Words that are picked: what can be done to them.
      bold: (c) => c.selected, italic: (c) => c.selected, underline: (c) => c.selected,
      strike: (c) => c.selected, highlight: (c) => c.selected, color: (c) => c.selected, larger: (c) => c.selected, smaller: (c) => c.selected,
      clearfmt: (c) => c.selected, painter: (c) => c.selected, cut: (c) => c.selected, copy: (c) => c.selected,
      // A paragraph with words in it: how it sits and is spaced; a list item or picked paragraphs: how far in.
      left: (c) => c.text, centre: (c) => c.text, right: (c) => c.text, justify: (c) => c.text, spacing: (c) => c.text,
      // The font and its size, once there are words; a comment is on words that are picked.
      fontfamily: (c) => c.text, fontsize: (c) => c.text, comment: (c) => c.selected,
      indent: (c) => c.inList || c.selected, outdent: (c) => c.inList || c.selected,
      // The editor's own word on whether there is anything to take back or put back.
      undo: (c) => c.undo, redo: (c) => c.redo,
    },
    slides: {
      // Something on the slide picked (the editor's own Bold is lit): what can be done to it, and how it sits among the others.
      bold: (c) => c.selected, italic: (c) => c.selected, underline: (c) => c.selected, strike: (c) => c.selected, color: (c) => c.selected,
      larger: (c) => c.selected, smaller: (c) => c.selected, clearfmt: (c) => c.selected, para: (c) => c.selected, arrange: (c) => c.selected,
      formatpane: (c) => c.selected, cut: (c) => c.selected, copy: (c) => c.selected,
      undo: (c) => c.undo, redo: (c) => c.redo,
    },
    sheets: {
      // A block of cells picked: how it sits, wraps, joins, is bordered and written as numbers, and what can be done to it as data.
      left: (c) => c.range, centre: (c) => c.range, right: (c) => c.range, wrap: (c) => c.range, merge: (c) => c.range, borders: (c) => c.range,
      currency: (c) => c.range, percent: (c) => c.range, thousands: (c) => c.range, moredec: (c) => c.range, lessdec: (c) => c.range,
      strike: (c) => c.range, sort: (c) => c.range, cond: (c) => c.range, astable: (c) => c.range, styles: (c) => c.range,
      undo: (c) => c.undo, redo: (c) => c.redo,
    },
  }[app];
  /** What the open document has, read off the editor's page (a few times a second, with the bar's other state). */
  function readContext() {
    if (app === "docs") {
      const surface = document.querySelector('.ProseMirror[contenteditable="true"]') || document.querySelector(".ProseMirror");
      const sel = window.getSelection();
      const inside = !!(surface && sel && sel.anchorNode && surface.contains(sel.anchorNode));
      const at = inside ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
      const undo = find(["undo"]), redo = find(["redo"]);
      return {
        doc: !!surface, text: !!surface && (surface.textContent || "").trim().length > 0,
        selected: inside && !sel.isCollapsed, inList: !!at?.closest("li"),
        undo: !!undo && !isOff(undo), redo: !!redo && !isOff(redo),
        pick: inside && !sel.isCollapsed ? String(sel).replace(/\s+/g, " ").trim().slice(0, 120) : "",
      };
    }
    if (app === "sheets") {
      // The grid is drawn on a canvas; the name box above it says what is picked ("A1", or "A1:B3", "A:A", "3:3" for more than a cell).
      const box = document.querySelector("[data-u-comp='defined-name'] input");
      const undo = find(["undo"]), redo = find(["redo"]);
      return { doc: !!box, range: !!box && String(box.value || "").includes(":"), pick: box ? String(box.value || "").slice(0, 40) : "", undo: !!undo && !isOff(undo), redo: !!redo && !isOff(redo) };
    }
    if (app === "slides") {
      // The slide is drawn on a canvas, but the ribbon's own buttons know what is picked: they are lit when a box or shape is, dim when not.
      const bold = find(["bold"]), undo = find(["undo"]), redo = find(["redo"]);
      const picked = !!bold && !isOff(bold);
      return { doc: !!document.querySelector(".stage-wrap, .slide-list"), selected: picked, pick: picked ? "a box or shape on the slide" : "", undo: !!undo && !isOff(undo), redo: !!redo && !isOff(redo) };
    }
    return { doc: true };
  }
  /*
   * The editor reads "no document", "no words" or "nothing picked" for a beat while it re-renders; each is held for a while before the bar
   * believes it (a document or words for two seconds, a Slides pick for under one), so tools do not blink out and back.
   */
  const HOLD = { doc: 2000, text: 2000, selected: app === "slides" ? 800 : 0 };
  const lastTrue = {};
  function steady(raw) {
    const now = Date.now();
    const out = { ...raw };
    for (const [key, ms] of Object.entries(HOLD)) {
      if (!ms || !(key in raw)) continue;
      if (raw[key]) lastTrue[key] = now;
      else if (lastTrue[key] && now - lastTrue[key] < ms) out[key] = true;
    }
    return out;
  }
  /** What the person has picked, said to the host when it changes (at most once a second): the agent's briefing carries it. */
  let sentPick = "", sentAt = 0;
  function reportPick(c) {
    const pick = c.doc ? String(c.pick || "") : "";
    const now = Date.now();
    if (pick === sentPick || now - sentAt < 1000) return;
    sentPick = pick; sentAt = now;
    try { void window.__autora.host("pick", { text: pick }).catch(() => undefined); } catch { /* no host: nobody to tell */ }
  }
  /* Pages on a phone keeps Bold and Italic on the row whether or not words are picked (the row is just Bold, Italic, All tools). */
  const alwaysOnPhone = (tool) => phone && app === "docs" && (tool.id === "bold" || tool.id === "italic");
  const needed = (tool, c) => !!c.doc && (alwaysOnPhone(tool) ? true : RULES[tool.id] ? !!RULES[tool.id](c) : true);
  /** Marks which of the pinned tools the work needs and the bar has room for. Anything the work needs but the bar cannot hold goes
      behind the spill button, and every pinned tool stays in All tools, so a pinned tool is never silently gone. */
  function applyNeed() {
    if (!RULES || !bar) return;
    const c = steady(readContext());
    reportPick(c);
    const buttons = [...bar.querySelectorAll("button[data-tool]")];
    const wants = buttons.map((b) => needed(byId.get(b.dataset.tool), c));
    // Pages' and Sheets' card shows all needed tools with no space limit; the phone's bar and the side bar respect capacity().
    let free = capacity(wants.filter(Boolean).length);
    const spare = [];
    buttons.forEach((b, i) => {
      const want = wants[i];
      const fits = want && free > 0;
      if (fits && free !== Infinity) free--;
      if (want && !fits) spare.push(b.dataset.tool);
      const mark = fits ? "1" : "0";
      if (b.dataset.need !== mark) b.dataset.need = mark;
    });
    paintSpill(spare);
    // A small divider stands between groups of tools (Pages), and only where a shown tool is on each side of it.
    if (app === "docs") {
      const seps = [...bar.querySelectorAll("i.div[data-sep]")];
      for (const s of seps) s.hidden = true;
      let sep = null, seen = false;
      for (const el of bar.children) {
        if (el.matches("i.div[data-sep]")) sep = el;
        else if (el.matches("button[data-tool]") && el.dataset.need === "1") {
          if (sep && seen) sep.hidden = false;
          sep = null;
          seen = true;
        }
      }
    }
  }

  /* ------------------------------------------------------------------ the bar and the grid */
  const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${EXTRA_ICONS[name] || (window.__autoraIcons || {})[name] || (window.__autoraIcons || {}).plus || ""}</svg>`;
  const iconOf = (tool) => (tool.iconHtml ? tool.iconHtml.replace(/<svg/, '<svg style="width:20px;height:20px"') : svg(tool.icon));
  const PINS = `autora-rail-pins-${app}`;
  let pins = (() => {
    try { const saved = JSON.parse(localStorage.getItem(PINS) || "null"); if (Array.isArray(saved)) return saved; } catch { /* the defaults */ }
    return TOOLS.filter((x) => x.desktop).map((x) => x.id);
  })();
  const savePins = () => { try { localStorage.setItem(PINS, JSON.stringify(pins)); } catch { /* this session only */ } };
  const byId = new Map(TOOLS.map((x) => [x.id, x]));
  const shownIds = () => (phone ? TOOLS.filter((x) => x.phone).map((x) => x.id) : pins.filter((id) => byId.has(id)));

  // The sizes every app's bar uses (docs/TOOL-RAIL.md, "Sizes").
  const BTN = phone ? 40 : 34, GAP = phone ? 2 : 3, PAD = phone ? 8 : 5;
  /* How many buttons fit. Measured along the direction the bar really runs, read off the bar itself: a bar laid out in a row runs
     across the window (its width: a phone's dock, the card), one laid out in a column runs up the side (its height). It used to
     decide by `phone` alone, so a bar docked across the top on a desktop was measured by the window's height. The All tools button
     and the divider before it are taken off first. */
  const runsDown = () => !!bar && getComputedStyle(bar).flexDirection.startsWith("column");
  const room = () => {
    const space = runsDown() ? window.innerHeight - 16 : window.innerWidth;
    const reserved = (BTN + GAP) + (GAP + 1 + 4);
    return Math.max(1, Math.floor((space - 2 * PAD - reserved + GAP) / (BTN + GAP)));
  };
  /** How many of `total` tools the bar can show at once: all of them in the card (it wraps onto more rows), and otherwise what
      fits, less the one place the spill button takes when there are more than fit. */
  const capacity = (total) => {
    if (card) return Infinity;
    const r = room();
    return total > r ? Math.max(1, r - 1) : r;
  };

  let bar = null, grid = null, toast = "";
  const svgSpill = () => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const swallow = (el) => { el.addEventListener("pointerdown", (e) => e.preventDefault()); el.addEventListener("mousedown", (e) => e.preventDefault()); };

  /** A control named by where it is rather than by its name (the status bar's zoom buttons are called only "−" and "+"). */
  const byCss = (tool) => document.querySelectorAll(tool.css)[tool.nth || 0] || null;
  function state(tool) {
    if (tool.thumb) return { on: false, off: !document.querySelector(".thumb.active, .sorter-item.active"), found: true };
    if (tool.file) return { on: false, off: false, found: !!document.querySelector(".ribbon-tab-file") };
    if (tool.auto || tool.tab) return { on: false, off: false, found: true };
    const el = tool.css ? byCss(tool) : find(tool.starts, tool.exact);
    return { on: isOn(el), off: isOff(el), found: !!el, key: el && !phone ? shortcutOf(el, tool.id) : "" };
  }
  /** The editor's own shortcut for a command, as its button names it: "Bold (Ctrl+B)" or "Paste Ctrl+V". Kept working: the editor handles the keys. */
  const COMMON = { bold: "Ctrl+B", italic: "Ctrl+I", underline: "Ctrl+U", undo: "Ctrl+Z", redo: "Ctrl+Y", cut: "Ctrl+X", copy: "Ctrl+C", paste: "Ctrl+V", find: "Ctrl+F", replace: "Ctrl+H", selectall: "Ctrl+A", goto: "Ctrl+G", left: "Ctrl+L", centre: "Ctrl+E", right: "Ctrl+R", justify: "Ctrl+J", newslide: "Ctrl+M" };
  function shortcutOf(el, id) {
    for (const n of [el.getAttribute("data-tip"), el.getAttribute("aria-label"), el.getAttribute("title")]) {
      const m = /\(((?:ctrl|shift|alt|cmd|⌘)[^)]*)\)/i.exec(n || "") || /\b((?:ctrl|shift|alt)\+[A-Za-z0-9+]+)\s*$/i.exec(n || "");
      if (m) return m[1];
    }
    return COMMON[id] || "";
  }

  function drawBar() {
    if (!bar) return;
    bar.textContent = "";
    // In the sheets card, the formula bar occupies the first full row.
    if (card && app === "sheets") {
      const fxSlot = document.createElement("div");
      fxSlot.className = "fx-slot";
      bar.appendChild(fxSlot);
    }
    // Pages: headings and alignment sit in groups of their own, and a small divider stands where one group ends and the next begins.
    const SEG = { h1: "Heading", left: "Align", centre: "Align", right: "Align", justify: "Align" };
    let lastSeg = null;
    for (const id of RULES ? shownIds() : shownIds().slice(0, room())) {
      const tool = byId.get(id);
      const seg = SEG[id] || tool.group;
      if (app === "docs" && lastSeg !== null && seg !== lastSeg) {
        const sep = document.createElement("i");
        sep.className = "div";
        sep.dataset.sep = "1";
        sep.setAttribute("aria-hidden", "true");
        bar.appendChild(sep);
      }
      lastSeg = seg;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "rb";
      b.dataset.tool = id;
      if (tool.starts.length) b.dataset.starts = tool.starts.join("|");
      b.style.setProperty("--tc", tool.color);
      b.title = tool.label;
      b.setAttribute("aria-label", tool.label);
      b.innerHTML = iconOf(tool);
      swallow(b);
      b.addEventListener("click", () => void run(tool, bar ? bar.getBoundingClientRect() : null));
      if (RULES) b.dataset.need = "1";
      bar.appendChild(b);
    }
    // Marked before the first frame is drawn, so nothing fades that was never in; a transition runs on each change from there.
    if (RULES) applyNeed();
    // Ask Autora button: shown in the card when there is something selected.
    if (card) {
      const askBtn = document.createElement("button");
      askBtn.type = "button";
      askBtn.id = "autora-ask-btn";
      askBtn.setAttribute("aria-label", "Ask Autora");
      askBtn.title = "Ask Autora";
      // Sparkle icon (filled paths, no stroke)
      askBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.7 4.6L18 9.3l-4.3 1.7L12 15.6l-1.7-4.6L6 9.3l4.3-1.7L12 3z" fill="currentColor"/><path d="M19 15l.85 2.3L22 18.15l-2.15.85L19 21.3l-.85-2.3-2.15-.85 2.15-.85L19 15z" fill="currentColor"/></svg>Ask Autora`;
      swallow(askBtn);
      askBtn.addEventListener("click", openAsk);
      bar.appendChild(askBtn);
    }
    // The tools the bar has no room for wait here, named, rather than vanishing: a pin the person cannot find is a broken promise.
    spillBtn = document.createElement("button");
    spillBtn.type = "button";
    spillBtn.className = "rb";
    spillBtn.id = "autora-spill";
    spillBtn.hidden = true;
    spillBtn.style.setProperty("--tc", "#98a1b6");
    spillBtn.setAttribute("aria-haspopup", "menu");
    spillBtn.innerHTML = svgSpill();
    swallow(spillBtn);
    spillBtn.addEventListener("click", openSpill);
    bar.appendChild(spillBtn);
    const div = document.createElement("i");
    div.className = "div";
    bar.appendChild(div);
    const g = document.createElement("button");
    g.type = "button";
    g.className = "rb";
    g.style.setProperty("--tc", "#98a1b6");
    g.title = "All tools";
    g.setAttribute("aria-label", "All tools");
    g.setAttribute("aria-haspopup", "dialog");
    g.innerHTML = svg("layout-grid");
    swallow(g);
    g.addEventListener("click", openGrid);
    bar.appendChild(g);
    paint();
  }

  /** The tools that are on or off (a command that does something once is not): they carry aria-pressed. */
  const TOGGLES = new Set(["bold", "italic", "underline", "strike", "bullets", "numbering", "left", "centre", "right", "justify", "wrap", "track"]);
  /** Which tools are lit or dimmed: read from the editor's own buttons, a few times a second (only while its Home tab is the one open). */
  /** Pages' card: how many rows, and how wide, so the tools fall in even rows (none with fewer than 3 once there are 6 or more) and never past the window. */
  let balanced = "";
  // 0 while the card is at its natural width; the width it had to shrink to when the window leaves no gutter wide enough for it.
  let cardMaxW = 0;
  function balanceCard() {
    if (!bar || !card || app !== "docs") return;
    // Anything laid out takes a gap, even one with no width of its own.
    const items = [...bar.children].filter((el) => getComputedStyle(el).display !== "none");
    const cs = getComputedStyle(bar);
    const gap = parseFloat(cs.columnGap) || 0;
    const chrome = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    const cap = Math.min(560, window.innerWidth - 16, cardMaxW || Infinity);
    const widths = items.map((el) => { const c = getComputedStyle(el); return el.getBoundingClientRect().width + (parseFloat(c.marginLeft) || 0) + (parseFloat(c.marginRight) || 0); });
    const sig = `${cap}|${widths.map(Math.round).join(",")}`;
    if (sig === balanced && bar.style.width) return;
    balanced = sig;
    const isTool = items.map((el) => el.tagName === "BUTTON");
    const count = isTool.filter(Boolean).length;
    // "No row with fewer than 3" only holds while 3 fit: on a card shrunk into a gutter, 2 (or 1) per row is the honest answer.
    const perRow = Math.max(1, Math.floor((cap - chrome) / Math.max(1, Math.max(0, ...widths) + gap)));
    const min = count >= 6 ? Math.min(3, perRow) : 1;
    const avail = (w) => w - chrome;
    // Greedy wrap at width w, as the browser does it: the buttons in each row.
    const layout = (w) => {
      const rows = [0]; let used = 0, n = 0;
      widths.forEach((iw, i) => {
        const need = (n ? gap : 0) + iw;
        if (n && used + need > avail(w) + 0.01) { rows.push(0); used = 0; n = 0; }
        used += (n ? gap : 0) + iw; n += 1;
        if (isTool[i]) rows[rows.length - 1] += 1;
      });
      return rows;
    };
    const total = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, widths.length - 1) + chrome;
    let best = Math.min(total, cap);
    if (total > cap) {
      const widest = Math.max(...widths) + chrome;
      const first = Math.ceil((total - chrome) / Math.max(1, Math.ceil(total / cap))) + chrome;
      let found = false;
      for (let rowsWanted = Math.ceil(total / cap); rowsWanted <= Math.max(1, count) && !found; rowsWanted++) {
        for (let w = Math.max(widest, Math.ceil((total - chrome) / rowsWanted) + chrome); w <= cap; w += 2) {
          const rows = layout(w);
          if (rows.length === rowsWanted && Math.min(...rows) >= min) { best = w; found = true; break; }
        }
      }
      if (!found) best = Math.max(first, widest) > cap ? cap : Math.max(first, widest);
    }
    bar.style.width = `${Math.ceil(best)}px`;
    // The browser has the last word on where a row breaks: read it back, and widen a little while a row is short.
    const rowsNow = () => {
      const tops = new Map();
      for (const el of items) if (el.tagName === "BUTTON") { const r = el.getBoundingClientRect(), t = Math.round((r.top + r.bottom) / 2 / 8); tops.set(t, (tops.get(t) || 0) + 1); }
      return [...tops.values()];
    };
    // A row that came out short widens in 2px steps -- but each read is a forced layout, so only a few.
    for (let w = Math.ceil(best), steps = 0; w < cap && steps < 24; w += 2, steps += 1) {
      if (Math.min(...rowsNow()) >= min) break;
      bar.style.width = `${w + 2}px`;
    }
  }

  function paint() {
    /* Which tools the work needs and the bar can hold is worked out on every tab: it is what puts the overflow behind the spill
       button. Only the lit/dim read the editor's own buttons, and those exist on its Home tab alone. Returning here before
       applyNeed() left the spill button unpainted -- and so invisible -- whenever another tab was open. */
    applyNeed();
    balanceCard();
    // The card's size changes as tools come and go: keep it clear of the caret's line.
    followCaret();
    const tab = openTab();
    if (tab && tab !== "home") {
      // A phone's row of tools reads Home's buttons, so it goes back there once a command elsewhere has nothing open.
      if (phone && app !== "docs" && !busy && !(shown && shown.pops.size) && !document.querySelector("[role=dialog]:not(#autora-grid .box), .modal-backdrop")) void showTab("home");
      return;
    }
    if (bar) {
      for (const b of bar.querySelectorAll("button[data-tool]")) {
        const s = state(byId.get(b.dataset.tool));
        b.classList.toggle("on", !!s.on);
        // A toggle says whether it is on to a screen reader and to anything that reads the page, as well as in its colour.
        if (TOGGLES.has(b.dataset.tool)) b.setAttribute("aria-pressed", String(!!s.on));
        b.disabled = !!s.off;
        if (s.key) { const label = byId.get(b.dataset.tool).label; b.title = `${label} (${s.key})`; }
        if (b.dataset.starts) b.toggleAttribute("data-linked", !!s.found);
      }
    }
    if (grid) {
      for (const b of grid.querySelectorAll("button[data-tile]")) {
        const s = state(byId.get(b.dataset.tile));
        b.classList.toggle("on", !!s.on);
        b.disabled = !!s.off;
      }
    }
  }
  function refresh() { drawBar(); if (grid) fillGrid?.(); }

  let fillGrid = null;
  function openGrid() {
    closeGrid();
    grid = document.createElement("div");
    grid.id = "autora-grid";
    grid.setAttribute("role", "presentation");
    const box = document.createElement("div");
    box.className = "box";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "All tools");
    grid.appendChild(box);
    const head = document.createElement("div");
    head.className = "head";
    head.innerHTML = "<h3>All tools</h3>";
    if (!phone) {
      const reset = document.createElement("button");
      reset.type = "button"; reset.className = "plain"; reset.textContent = "Reset bar";
      reset.addEventListener("click", () => { pins = TOOLS.filter((x) => x.desktop).map((x) => x.id); savePins(); refresh(); });
      head.appendChild(reset);
    }
    const x = document.createElement("button");
    x.type = "button"; x.className = "plain x"; x.setAttribute("aria-label", "Close"); x.innerHTML = svg("x");
    x.addEventListener("click", closeGrid);
    head.appendChild(x);
    box.appendChild(head);
    const hint = document.createElement("p");
    hint.className = "hint";
    box.appendChild(hint);
    const body = document.createElement("div");
    box.appendChild(body);

    fillGrid = () => {
      const ids = shownIds();
      // The same count the bar itself uses to decide what it shows, so the sentence and the bar cannot disagree.
      const fits = Math.min(capacity(ids.length), ids.length);
      // The card wraps onto more rows rather than cutting a tool off, so on it "N fit ... the rest" is a riddle with no rest.
      const line = card
        ? `All ${ids.length} pinned tools are on the card; anything the document has no use for waits here.`
        : `Pin the tools you use most. ${fits} fit on the bar at this window size; the rest wait in All tools (${ids.length} pinned).`;
      hint.textContent = toast || (phone ? "Tap a tool to use it." : line);
      body.textContent = "";
      const groups = [];
      for (const tool of TOOLS) if (!groups.includes(tool.group)) groups.push(tool.group);
      for (const g of groups) {
        const h = document.createElement("h4");
        h.textContent = g;
        body.appendChild(h);
        const tiles = document.createElement("div");
        tiles.className = "ar-tiles";
        for (const tool of TOOLS.filter((y) => y.group === g)) {
          const wrap = document.createElement("div");
          wrap.className = "ar-wrap";
          wrap.style.setProperty("--tc", tool.color);
          const b = document.createElement("button");
          b.type = "button";
          b.className = "ar-tile";
          b.dataset.tile = tool.id;
          b.innerHTML = `${iconOf(tool)}<span></span>`;
          b.querySelector("span").textContent = tool.label;
          swallow(b);
          b.addEventListener("click", () => { closeGrid(); void run(tool); });
          wrap.appendChild(b);
          if (!phone) {
            const pin = document.createElement("button");
            const pinned = ids.includes(tool.id);
            pin.type = "button";
            pin.className = `ar-pin${pinned ? " on" : ""}`;
            pin.setAttribute("aria-pressed", String(pinned));
            pin.setAttribute("aria-label", `${pinned ? "Unpin" : "Pin"} ${tool.label} ${pinned ? "from" : "to"} the bar`);
            pin.innerHTML = svg("pin");
            pin.addEventListener("click", () => {
              if (pinned) pins = pins.filter((p) => p !== tool.id);
              else if (ids.length >= 24) { toast = "That is a lot of pins. Unpin a few first."; refresh(); return; }
              else pins = [...pins, tool.id];
              toast = "";
              savePins(); refresh();
            });
            wrap.appendChild(pin);
          }
          tiles.appendChild(wrap);
        }
        body.appendChild(tiles);
      }
      paint();
    };
    toast = "";
    fillGrid();
    grid.addEventListener("click", (e) => { if (e.target === grid) closeGrid(); });
    document.body.appendChild(grid);
  }
  function closeGrid() { grid?.remove(); grid = null; fillGrid = null; }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && grid) closeGrid(); }, true);

  /* ---------------------------------------------------------------- Spill: the pinned tools the bar has no room for */
  let spillBtn = null, spillPop = null, spareIds = [];

  function paintSpill(ids) {
    spareIds = ids;
    if (!spillBtn) return;
    const hide = ids.length === 0;
    if (spillBtn.hidden !== hide) spillBtn.hidden = hide;
    if (hide) { closeSpill(); return; }
    const label = `${ids.length} more pinned tool${ids.length === 1 ? "" : "s"}`;
    spillBtn.title = label;
    spillBtn.setAttribute("aria-label", label);
    if (spillPop) fillSpill();
  }

  function closeSpill() {
    if (!spillPop) return;
    spillPop.remove();
    spillPop = null;
    spillBtn?.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", spillOutside, true);
  }

  function spillOutside(e) { if (spillPop && !spillPop.contains(e.target) && !spillBtn?.contains(e.target)) closeSpill(); }

  function fillSpill() {
    if (!spillPop) return;
    spillPop.textContent = "";
    for (const id of spareIds) {
      const tool = byId.get(id);
      if (!tool) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ar-spill-row";
      b.setAttribute("role", "menuitem");
      b.style.setProperty("--tc", tool.color);
      b.innerHTML = `${iconOf(tool)}<span></span>`;
      b.querySelector("span").textContent = tool.label;
      if (state(tool).on) b.classList.add("on");
      swallow(b);
      b.addEventListener("click", () => { const near = spillBtn ? spillBtn.getBoundingClientRect() : null; closeSpill(); void run(tool, near); });
      spillPop.appendChild(b);
    }
  }

  /* Opens under the button where there is room, above it when the bar sits at the foot of the window (a phone), and always inside it. */
  function placeSpill() {
    if (!spillPop || !spillBtn) return;
    const r = spillBtn.getBoundingClientRect();
    const w = Math.min(196, window.innerWidth - 16);
    const h = spillPop.offsetHeight;
    spillPop.style.width = `${w}px`;
    spillPop.style.left = `${Math.round(Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8))}px`;
    const below = r.bottom + 6;
    spillPop.style.top = `${Math.round(Math.max(8, Math.min(below, window.innerHeight - h - 8)))}px`;
  }

  function openSpill() {
    if (spillPop) { closeSpill(); return; }
    if (!spareIds.length) return;
    spillPop = document.createElement("div");
    spillPop.id = "autora-spill-pop";
    spillPop.setAttribute("role", "menu");
    spillPop.setAttribute("aria-label", "Pinned tools the bar has no room for");
    fillSpill();
    document.body.appendChild(spillPop);
    spillBtn?.setAttribute("aria-expanded", "true");
    placeSpill();
    document.addEventListener("pointerdown", spillOutside, true);
    spillPop.querySelector("button")?.focus({ preventScroll: true });
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && spillPop) closeSpill(); }, true);
  window.addEventListener("resize", () => { if (spillPop) placeSpill(); });

  /* ---------------------------------------------------------------- Ask Autora popover */
  /* docTrigger:begin */
  /** Whether a plain `#` or `/` keystroke in Pages opens the chat/file popover instead of typing into the page.
      Fires mid-line (text before or after the caret, or a selection) or on an empty line, except `#` when it
      would start a Markdown heading (`#`, `##`... at the very start of a line with nothing after the caret). */
  function docTrigger(key, before, after, hasSelection) {
    if (key !== "#" && key !== "/") return null;
    if (hasSelection) return key === "#" ? "ask" : "file";
    if (key === "/") return "file";
    if (!after && /^#*$/.test(before)) return null;
    return "ask";
  }
  /* docTrigger:end */
  /* matchArtifacts:begin */
  /** Filter session artifacts by filename query, preserving order on ties and keeping at most the top 3 matches. */
  function matchArtifacts(query, list) {
    if (!Array.isArray(list)) return [];
    const q = String(query || "").trim().toLowerCase();
    if (!q) return list.slice(0, 3);
    const score = (name) => {
      const n = String(name || "").toLowerCase();
      if (n === q) return 0;
      if (n.startsWith(q)) return 1;
      if (n.split(/[\s._-]+/).some((w) => w.startsWith(q))) return 2;
      if (n.includes(q)) return 3;
      return 9;
    };
    return list
      .map((a, i) => ({ a, s: score(a.name), i }))
      .filter((x) => x.s < 9)
      .sort((x, y) => x.s - y.s || x.i - y.i)
      .slice(0, 3)
      .map((x) => x.a);
  }
  /* matchArtifacts:end */
  /* askSuggest:begin */
  /** The word of an Ask Autora instruction that commands are matched against: the whole text while it is one word, then the
      word being typed at the end once it is three letters or more, so "make this bold" offers Bold. Nothing for one letter. */
  function askCommandWord(text) {
    const t = String(text || "");
    const trimmed = t.trim();
    if (trimmed.length < 2) return "";
    if (!/\s/.test(trimmed)) return trimmed;
    if (/\s$/.test(t)) return "";
    const last = trimmed.split(/\s+/).pop() || "";
    return last.length >= 3 ? last : "";
  }
  /** Up to three suggestions while typing in Ask Autora: earlier requests that start with what is typed, then matching
      commands (already ranked), then earlier requests that only contain it. A request exactly as typed is not offered back. */
  function askSuggest(text, past, cmdHits, limit = 3) {
    const q = String(text || "").trim().toLowerCase();
    if (q.length < 2) return [];
    const asks = Array.isArray(past) ? past.filter((p) => typeof p === "string" && p.trim()) : [];
    const lower = (p) => p.trim().toLowerCase();
    const starts = asks.filter((p) => lower(p) !== q && lower(p).startsWith(q));
    const contains = asks.filter((p) => lower(p) !== q && !lower(p).startsWith(q) && lower(p).includes(q));
    const out = [];
    const seen = new Set();
    const push = (s) => { const k = s.kind === "cmd" ? `cmd:${s.e.id}` : `ask:${lower(s.text)}`; if (!seen.has(k) && out.length < limit) { seen.add(k); out.push(s); } };
    starts.forEach((p) => push({ kind: "ask", text: p.trim() }));
    (Array.isArray(cmdHits) ? cmdHits : []).forEach((e) => { if (e && e.id) push({ kind: "cmd", e }); });
    contains.forEach((p) => push({ kind: "ask", text: p.trim() }));
    return out;
  }
  /** The newest request first, each once, at most twenty: what Ask Autora offers back while typing. */
  function rememberAskList(list, text) {
    const t = String(text || "").trim();
    const prev = Array.isArray(list) ? list.filter((p) => typeof p === "string") : [];
    if (!t) return prev.slice(0, 20);
    return [t, ...prev.filter((p) => p.trim().toLowerCase() !== t.toLowerCase())].slice(0, 20);
  }
  /* askSuggest:end */
  /** Text before and after the current caret/selection within its paragraph or block inside `.ProseMirror`. */
  function blockTextSplit(surface, sel) {
    if (!surface || !sel || !sel.rangeCount || !sel.anchorNode || !surface.contains(sel.anchorNode)) return null;
    const range = sel.getRangeAt(0);
    const at = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const block = at?.closest("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, td, th") || surface;
    const clean = (s) => String(s || "").replace(/\u200b/g, "");
    const rBefore = document.createRange();
    rBefore.selectNodeContents(block);
    rBefore.setEnd(range.startContainer, range.startOffset);
    const rAfter = document.createRange();
    rAfter.selectNodeContents(block);
    rAfter.setStart(range.endContainer, range.endOffset);
    return { before: clean(rBefore.toString()), after: clean(rAfter.toString()), hasSelection: !sel.isCollapsed };
  }
  let askPop = null, askSavedRange = null;
  function openAsk(near, opts = {}) {
    closeAsk();
    const filesMode = !!opts.files;
    const c = readContext();
    const range = String(c.pick || "");
    if (app === "docs") {
      const sel = window.getSelection();
      const surface = document.querySelector(".ProseMirror");
      if (sel && sel.rangeCount && surface && sel.anchorNode && surface.contains(sel.anchorNode)) {
        askSavedRange = sel.getRangeAt(0).cloneRange();
      }
    }
    askPop = document.createElement("div");
    askPop.id = "autora-ask-pop";
    askPop.setAttribute("role", "dialog");
    askPop.setAttribute("aria-label", filesMode ? "Reference a file" : "Ask Autora");
    const title = document.createElement("div");
    title.id = "autora-ask-pop-title";
    title.textContent = filesMode ? "Reference a file" : "Ask Autora";
    askPop.appendChild(title);
    if (range) {
      const sub = document.createElement("div");
      sub.id = "autora-ask-pop-sub";
      sub.textContent = range;
      askPop.appendChild(sub);
    }
    const input = document.createElement("input");
    input.type = "text";
    input.id = "autora-ask-input";
    input.placeholder = filesMode ? "Filter files or ask Autora…" : "What would you like to do?";
    input.setAttribute("aria-label", "Instruction");
    askPop.appendChild(input);

    let files = [], matches = [], activeIdx = 0, pickedFile = null;
    const pickedRow = document.createElement("div");
    pickedRow.className = "ask-picked";
    pickedRow.hidden = true;
    const fileBox = document.createElement("div");
    fileBox.className = "ask-files";
    fileBox.setAttribute("role", "listbox");
    fileBox.setAttribute("aria-label", "Session files");
    fileBox.hidden = true;
    if (filesMode) { askPop.appendChild(pickedRow); askPop.appendChild(fileBox); }
    /* Autocomplete while typing (not in the file picker): the top three of the person's earlier requests and the commands that
       match. Nothing is highlighted until ArrowDown, so Enter still sends what was typed; a request picked is put in the box to
       send or edit, and a command picked runs on the words that were picked. */
    let sugs = [], sugIdx = -1, cmdPool = null;
    const sugBox = document.createElement("div");
    sugBox.className = "ask-sugs";
    sugBox.setAttribute("role", "listbox");
    sugBox.setAttribute("aria-label", "Suggestions");
    sugBox.hidden = true;
    if (!filesMode) askPop.appendChild(sugBox);

    const foot = document.createElement("div");
    foot.id = "autora-ask-foot";
    const cancel = document.createElement("button");
    cancel.type = "button"; cancel.className = "ask-cancel"; cancel.textContent = "Cancel";
    cancel.addEventListener("click", closeAsk);
    const send = document.createElement("button");
    send.type = "button"; send.className = "ask-send"; send.textContent = "Send →";
    send.disabled = true;

    const chosenFile = () => (filesMode ? (pickedFile || matches[activeIdx] || null) : null);
    const syncSend = () => { send.disabled = !(chosenFile() || input.value.trim().length > 0); };
    const renderFiles = () => {
      if (!filesMode) return;
      pickedRow.textContent = "";
      pickedRow.hidden = !pickedFile;
      if (pickedFile) {
        const s = document.createElement("span");
        s.textContent = pickedFile.name;
        const rm = document.createElement("button");
        rm.type = "button"; rm.setAttribute("aria-label", "Remove file"); rm.textContent = "×";
        rm.addEventListener("click", () => { pickedFile = null; renderFiles(); input.focus(); });
        pickedRow.append(s, rm);
      }
      matches = pickedFile ? [] : matchArtifacts(input.value, files);
      if (activeIdx >= matches.length) activeIdx = 0;
      fileBox.textContent = "";
      fileBox.hidden = matches.length === 0;
      matches.forEach((f, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `ask-file${i === activeIdx ? " is-active" : ""}`;
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(i === activeIdx));
        b.dataset.artifact = f.id;
        b.innerHTML = `${pmIcon("file-text")}<span></span>`;
        b.querySelector("span").textContent = f.name;
        b.addEventListener("click", () => { pickedFile = f; renderFiles(); input.focus(); });
        fileBox.appendChild(b);
      });
      syncSend();
    };
    if (filesMode) {
      try {
        void window.__autora.host("list-artifacts", {}).then((res) => {
          if (!askPop) return;
          files = Array.isArray(res?.artifacts) ? res.artifacts : Array.isArray(res) ? res : [];
          renderFiles();
        }).catch(() => undefined);
      } catch { /* no host */ }
    }

    const submitAsk = () => {
      const f = chosenFile();
      const inst = input.value.trim();
      if (f) doAsk(inst || f.name, range, [f.id]);
      else if (inst) doAsk(inst, range);
    };
    /* The commands Ask Autora can offer: the person's pins, the defaults and every command the launcher has a word for. Read
       once per popover; anything that fails here only means no command suggestions. */
    const commandPool = () => {
      if (cmdPool) return cmdPool;
      cmdPool = [];
      try {
        const ids = [...pmStore.get("pins", []), ...PIECE_DEFAULT, ...Object.keys(SAYS)];
        const seen = new Set();
        for (const id of ids) {
          if (seen.has(id) || id === "ask") continue;
          seen.add(id);
          const e = pieceEntry(id, c);
          if (e && !e.off) cmdPool.push(e);
        }
      } catch { /* no commands in this app */ }
      return cmdPool;
    };
    const keepInView = () => {
      const r = askPop.getBoundingClientRect();
      if (r.bottom > window.innerHeight - 8) askPop.style.top = `${Math.round(Math.max(8, window.innerHeight - 8 - r.height))}px`;
    };
    const pickSug = (s, el) => {
      if (!s) return;
      if (s.kind === "ask") {
        input.value = s.text;
        input.setSelectionRange(s.text.length, s.text.length);
        input.focus();
        sugIdx = -1;
        renderSugs();
        return;
      }
      const r = el ? el.getBoundingClientRect() : null;
      const spot = r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null;
      closeAsk();
      try { noteUse(s.e.id); } catch { /* use not kept */ }
      s.e.act(spot);
    };
    const renderSugs = () => {
      if (filesMode) return;
      syncSend();
      let past = [], hits = [];
      try { past = pmStore.get("asks", []); } catch { /* none kept */ }
      try { const w = askCommandWord(input.value); hits = w ? pieceTopHits(w, commandPool()) : []; } catch { /* none */ }
      sugs = askSuggest(input.value, past, hits);
      if (sugIdx >= sugs.length) sugIdx = -1;
      sugBox.textContent = "";
      sugBox.hidden = sugs.length === 0;
      sugs.forEach((s, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.tabIndex = -1;
        b.className = `ask-sug${i === sugIdx ? " is-active" : ""}`;
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(i === sugIdx));
        b.dataset.kind = s.kind;
        if (s.kind === "cmd") { b.dataset.entry = s.e.id; b.style.setProperty("--tc", s.e.color || "#98a1b6"); }
        b.innerHTML = `${s.kind === "cmd" ? s.e.icon : pmIcon("history")}<span></span><small></small>`;
        b.querySelector("span").textContent = s.kind === "cmd" ? s.e.label : s.text;
        b.querySelector("small").textContent = s.kind === "cmd" ? "Command" : "Earlier";
        // Pressing a row must not take the caret out of the box before the click lands.
        b.addEventListener("pointerdown", (ev) => ev.preventDefault());
        b.addEventListener("click", () => pickSug(s, b));
        sugBox.appendChild(b);
      });
      keepInView();
    };
    input.addEventListener("input", () => { activeIdx = 0; sugIdx = -1; if (filesMode) renderFiles(); else renderSugs(); });
    input.addEventListener("keydown", (e) => {
      if (filesMode && matches.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        activeIdx = (activeIdx + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
        renderFiles();
        return;
      }
      if (!filesMode && sugs.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        // -1 is the box itself: stepping past either end comes back to what was typed.
        const n = sugs.length + 1;
        sugIdx = ((sugIdx + 1 + (e.key === "ArrowDown" ? 1 : -1) + n) % n) - 1;
        renderSugs();
        return;
      }
      if (!filesMode && e.key === "Enter" && !e.isComposing && sugIdx >= 0 && sugs[sugIdx]) {
        e.preventDefault();
        pickSug(sugs[sugIdx], sugBox.children[sugIdx]);
        return;
      }
      if (!filesMode && e.key === "Escape" && sugIdx >= 0) { e.preventDefault(); sugIdx = -1; renderSugs(); return; }
      if (e.key === "Enter" && !e.isComposing && !send.disabled) { e.preventDefault(); submitAsk(); }
      if (e.key === "Escape") { e.preventDefault(); closeAsk(); }
    });
    send.addEventListener("click", () => { if (!send.disabled) submitAsk(); });
    foot.appendChild(cancel); foot.appendChild(send);
    askPop.appendChild(foot);
    // Position below/above the bar (or what it was asked from: the menu's row).
    if (near || bar) {
      const br = near && typeof near.left === "number" ? near : bar.getBoundingClientRect();
      const popW = Math.min(300, window.innerWidth - 24);
      let popLeft = Math.max(8, Math.min(br.left, window.innerWidth - popW - 8));
      const popBelow = br.bottom + 8;
      const popAbove = br.top - 8 - 170; // estimated height
      const top = popBelow + 170 <= window.innerHeight - 8 ? popBelow : Math.max(8, popAbove);
      askPop.style.left = `${Math.round(popLeft)}px`;
      askPop.style.top = `${Math.round(top)}px`;
    }
    document.body.appendChild(askPop);
    setTimeout(() => input.focus(), 30);
  }
  function closeAsk() {
    const hadFocus = !!(askPop && document.activeElement && askPop.contains(document.activeElement));
    askPop?.remove(); askPop = null;
    const r = askSavedRange; askSavedRange = null;
    if (r) {
      const surface = document.querySelector(".ProseMirror");
      if (hadFocus && surface && typeof surface.focus === "function") surface.focus({ preventScroll: true });
      try {
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(r); }
      } catch { /* range detached */ }
    }
  }
  /** Keep a sent request so Ask Autora can offer it back while typing; on this computer only, like the menu's pins. */
  function rememberAsk(text) {
    try { pmStore.set("asks", rememberAskList(pmStore.get("asks", []), text)); } catch { /* this session only */ }
  }
  /* askPick:begin */
  /** What goes to Autora about a pick in a document: the words whole (the menu's own label for them is cut at 120 letters and
      squashed, which left the agent unable to find a longer pick and rewriting the whole document instead, Brian 2026-12-12),
      and a few words either side so the right one of several alike is changed. */
  function askPick(range, fallback) {
    const none = { text: String(fallback || ""), before: "", after: "" };
    if (!range || range.collapsed) return none;
    const flat = (t) => String(t).replace(/\s+/g, " ").replace(/"/g, "\u201d");
    try {
      const text = range.toString().slice(0, 4000);
      if (!text.trim()) return none;
      /* The block the pick starts and ends in: the child of the editor's surface that holds it. */
      const blockOf = (n) => {
        let el = n && (n.nodeType === 1 ? n : n.parentElement);
        while (el && el.parentElement && !el.parentElement.classList.contains("ProseMirror")) el = el.parentElement;
        return el && el.parentElement ? el : null;
      };
      const a = blockOf(range.startContainer), b = blockOf(range.endContainer);
      let before = "", after = "";
      if (a) { const r = document.createRange(); r.setStart(a, 0); r.setEnd(range.startContainer, range.startOffset); before = flat(r.toString()).slice(-60).trimStart(); }
      if (b) { const r = document.createRange(); r.setStart(range.endContainer, range.endOffset); r.setEnd(b, b.childNodes.length); after = flat(r.toString()).slice(0, 60).trimEnd(); }
      return { text, before, after };
    } catch { return none; }
  }
  /* askPick:end */
  function doAsk(instruction, range, attachments) {
    if (!instruction && !(attachments && attachments.length)) return;
    if (!(attachments && attachments.length)) rememberAsk(instruction);
    const pick = askPick(askSavedRange, range);
    closeAsk();
    try {
      void window.__autora.host("ask-selection", {
        app, range, text: pick.text, before: pick.before, after: pick.after, instruction,
        ...(attachments && attachments.length ? { attachments } : {}),
      }).catch(() => undefined);
    } catch { /* no host */ }
  }


  /* ---------------------------------------------------------------- the context menu (M1, M2) */
  /*
   * Right-click in the work gives one short vertical list of groups, the same shape in every Panacea app (M1): Formatting,
   * Data, Formula, Autora. A group opens beside it to its entries, and only the entries that apply to what is picked are
   * there (the card's own rules); a group with none is not shown. Each entry presses the editor's own command, as the card
   * does, so it is the editor that does the work. It sits at the pointer and goes when anything else happens. The
   * editor's own menu is off (office/patches/0004), so this is the one menu.
   */
  /** Sheets has a right-click menu: since 0.9.465 it is the Documents menu below, with Sheets' own groups. */
  const MENU = app === "sheets";
  /** The names a sheet's menu gives two of its commands, where the ribbon's own differ. */
  const MENU_LABEL = { fill: "Cell colour", sort: "Sort & filter" };
  const MENU_WORK = app === "sheets" ? "#univer-container, .spreadsheet, [data-u-comp]" : ".ProseMirror, [contenteditable='true']";
  let menu = null;
  function closeMenu() { menu?.remove(); menu = null; more?.remove(); more = null; }
  function openMenu(x, y) {
    closeMenu();
    if (!MENU) return;
    // Every way in (a right-click, the keys, a phone's "⋯") opens the Documents menu (S-M2, S-M7).
    closeCard();
    // On a phone the way here is a finger's hold: no field takes the caret, so no keyboard comes up (Brian, 2026-12-12).
    void menuAt(x, y, { finger: phone });
  }
  /* A finger's long press opens the menu (S-M1; it replaced the rule that a hold only selects and a "⋯" opens it), at the
     press, once the finger lifts: the cell under it is picked by the press itself. A mouse's right-click opens it at the
     pointer. */
  const HOLD_MS = 450, HOLD_SLOP = 10;
  let holding = null, held = false, more = null, lastTouch = 0, heldLiftAt = 0;
  const closeMore = () => { more?.remove(); more = null; };
  if (MENU && phone) {
    const fingers = new Set();
    document.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") fingers.add(e.pointerId); }, true);
    for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, (e) => { fingers.delete(e.pointerId); }, true);
    document.addEventListener("pointerdown", (e) => {
      if (!(e.target instanceof Element) || mine(e.target) || !e.target.closest(MENU_WORK)) return;
      if (e.pointerType === "touch") lastTouch = Date.now();
      // A press begins: a hold of it opens the menu when the finger lifts.
      closeMore();
      held = false;
      if (e.pointerType !== "touch") return;
      clearTimeout(holding);
      // A second finger is a pinch, not a hold.
      if (fingers.size > 1) { holding = null; return; }
      const at = { x: e.clientX, y: e.clientY };
      holding = setTimeout(() => {
        holding = null;
        held = true;
        navigator.vibrate?.(10);
      }, HOLD_MS);
      const move = (ev) => {
        if (holding && Math.hypot(ev.clientX - at.x, ev.clientY - at.y) > HOLD_SLOP) { clearTimeout(holding); holding = null; }
      };
      const lift = (ev) => {
        clearTimeout(holding); holding = null;
        document.removeEventListener("pointermove", move, true); document.removeEventListener("pointerup", lift, true); document.removeEventListener("pointercancel", lift, true);
        // The hold ended with a lift, not a scroll or a second finger: the menu, where the finger was.
        if (held && ev.type === "pointerup") { heldLiftAt = Date.now(); openMenu(at.x, at.y); }
      };
      document.addEventListener("pointermove", move, true);
      document.addEventListener("pointerup", lift, true);
      document.addEventListener("pointercancel", lift, true);
    }, true);
    // The browser's own menu is not the one here, on a hold or on the events a touch leaves behind.
    window.addEventListener("contextmenu", (e) => {
      if (!(e.target instanceof Element) || mine(e.target) || !e.target.closest(MENU_WORK)) return;
      if (holding || held || Date.now() - lastTouch < 700) e.preventDefault();
    }, true);
    // The mouse events a browser makes of a hold's lift are not a tap: they would press the menu's entry under the finger.
    for (const type of ["mousedown", "mouseup", "click"]) {
      document.addEventListener(type, (e) => { if (Date.now() - heldLiftAt < 500) { e.preventDefault(); e.stopPropagation(); } }, true);
    }
    // Anything else that happens puts the "⋯" away.
    document.addEventListener("scroll", () => closeMore(), { capture: true, passive: true });
    window.addEventListener("resize", () => closeMore());
  }
  if (MENU && !phone) {
    window.addEventListener("contextmenu", (e) => {
      if (!(e.target instanceof Element) || mine(e.target) || !e.target.closest(MENU_WORK)) return;
      e.preventDefault();
      e.stopPropagation();
      closeCard();
      const { clientX: x, clientY: y } = e;
      // The right press has just moved the pick under the pointer: what applies is read once the name box says so.
      setTimeout(() => openMenu(x, y), 60);
    }, true);
    document.addEventListener("pointerdown", (e) => { if (menu && !(e.target instanceof Element && e.target.closest("#autora-menu"))) closeMenu(); }, true);
    document.addEventListener("keydown", (e) => { if (menu && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); } }, true);
    /* From the keys too (PANACEA-SPEC S-M1, S-Y1): the menu key or Shift+F10 in the sheet opens the same menu, at the cell last
       pointed at, or near the top of the sheet. Not from a field of ours or the name box, whose keys are their own. */
    document.addEventListener("keydown", (e) => {
      if (!(e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) return;
      if (menu || pmenu || !(e.target instanceof Element) || mine(e.target) || e.target.closest("#autora-menu, #autora-pmenu, input, textarea, select")) return;
      e.preventDefault(); e.stopPropagation();
      closeCard();
      const spot = cardSpot() || { left: 40, bottom: 40 };
      openMenu(spot.left, (spot.bottom ?? spot.top ?? 40) + 4);
    }, true);
    document.addEventListener("wheel", () => closeMenu(), { capture: true, passive: true });
    window.addEventListener("resize", (e) => { if (e.isTrusted) closeMenu(); });
    window.addEventListener("blur", () => closeMenu());
    /* Zoom as everywhere else (S-M10). The sheet zooms on Ctrl+wheel and a pinch by itself (GenOffice's own wheel steps);
       Ctrl+= and Ctrl+- press its status bar's zoom buttons, so the sheet zooms and not the whole page. Where those
       buttons are not found the keys are left alone. */
    document.addEventListener("keydown", (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const d = e.key === "=" || e.key === "+" ? 1 : e.key === "-" || e.key === "_" ? -1 : 0;
      if (!d || (e.target instanceof Element && e.target.closest("#autora-menu, #autora-pmenu, input, textarea, select"))) return;
      const btn = document.querySelectorAll("footer.status-bar .zoom-btn")[d > 0 ? 1 : 0];
      if (!btn) return;
      e.preventDefault(); e.stopPropagation();
      closeMenu(); closePieceMenu();
      btn.click();
    }, true);
  }

  /* ------------------------------------------------- the piece menu (Pages; docs/PANACEA-SPEC.md, section 4) */
  /*
   * Pages has no bar and no card: everything it can do is in this menu, opened by a right-click in the document (a long press
   * on a phone, the menu key or Shift+F10 from the keys), and gone the moment anything else happens. At the top, up to six
   * icons chosen for now (S-M2a): what the person pinned, what applies to the words picked, what they use most, Autora's guess
   * at what comes next, what they just used, then the defaults; each says why it is there (S-M2b). Under them the groups of
   * S-K1, each opening beside the menu (on a phone too). Every command of the ribbon is in a group, the
   * curated ones by name and the rest under All commands, so nothing the ribbon had is lost (S-P7). A tool presses the
   * editor's own button (run); the piece's own actions (Save, Rename, Close...) are the host's, asked for as op "piece".
   */
  const PIECE = app === "docs";
  /* Sheets has the same menu (S-M2, S-M7), with its own groups. A sheet on a desktop is a piece with no bar too (answer 9), so
     its File has Rename and Close; the touch words and the page fade below are Pages' own. */
  const SHEET = app === "sheets";
  /* Slides too (SL-1): a right-click on the slide opens it (office/patches/0005 hands it over once the editor has picked what is
     under the pointer); the slide list and a box being typed in keep the editor's own menu. */
  const DECK = app === "slides";
  /** A sheet or a deck shows the editor's own grid or slide in the frame, not a page: what the menu does for one, it does for the other. */
  const FRAMED = SHEET || DECK;
  const PM_ON = PIECE || FRAMED;
  const PM_ICONS = {
    save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4"/><path d="M8 20v-6h8v6"/>',
    "file-plus": '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M12 11v6M9 14h6"/>',
    "folder-open": '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H7l-4 9z"/><path d="M3 19 6.5 11H22l-3.5 8z"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
    "file-text": '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h6M9 16h6"/>',
    hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 11V4.5a1.5 1.5 0 0 1 3 0V12"/><path d="M14 11.5V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L3 14a1.5 1.5 0 0 1 2.4-1.8L8 15"/>',
    maximize: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    pilcrow: '<path d="M13 4v16M17 4v16M19 4H9.5a4.5 4.5 0 0 0 0 9H13"/>',
    styles: '<path d="M4 7V5h16v2"/><path d="M12 5v14"/><path d="M9 19h6"/>',
    page: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    chev: '<path d="m9 6 6 6-6 6"/>', back: '<path d="m15 6-6 6 6 6"/>',
    spark: '<path d="M12 3.5l1.7 4.8 4.8 1.7-4.8 1.7L12 16.5l-1.7-4.8L5.5 10l4.8-1.7z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    pin: '<path d="M12 16v5"/><path d="M8.5 3h7l-1 6 3.5 3.5h-12L9.5 9z"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>', grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  };
  const pmIcon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${PM_ICONS[name] || EXTRA_ICONS[name] || (window.__autoraIcons || {})[name] || PM_ICONS.page}</svg>`;
  /** The piece's own actions: the host (Autora's page) does them, not the editor. */
  const PIECE_ACTS = {
    save: ["Save", "save", "Ctrl+S"], rename: ["Rename", "pencil", "F2"], new: [SHEET ? "New spreadsheet" : DECK ? "New presentation" : "New document", "file-plus", ""], load: ["Open a file…", "folder-open", ""],
    versions: ["History", "history", ""], duplicate: ["Duplicate", "copy", ""], download: [SHEET ? "Download .xlsx" : DECK ? "Download .pptx" : "Download .docx", "download", ""], pdf: ["Save as PDF", "file-text", ""],
    control: ["Take control", "hand", ""], max: ["Maximise", "maximize", ""], close: ["Close", "x", ""],
    linkto: ["Link to…", "link", ""],
    pages: ["Page view", "page", ""],
  };
  /* On a phone the document is a piece with a handle too (DO-7, S-F1): Rename and Close are its own, and Page view goes back to
     the pictures of the pages, which only a phone has. */
  const DESKTOP_LACKS = new Set(["@pages"]);
  const pieceAct = (action) => { try { void window.__autora.host("piece", { action }).catch(() => undefined); } catch { /* no host */ } };
  /** S-K1, as the editor's tools by id; the piece's actions as "@action"; "#tab" pulls in what the ribbon has on that tab. */
  const SHEET_GROUPS = [
    ["Text", "type", ["bold", "italic", "underline", "strike", "fontfamily", "fontsize", "larger", "smaller", "color"]],
    ["Cell", "paint-bucket", ["fill", "borders", "left", "centre", "right", "wrap", "merge", "fmtcells", "styles"]],
    ["Numbers", "hash", ["currency", "percent", "thousands", "moredec", "lessdec"]],
    ["Rows & columns", "rows-3", ["insrow", "inscol", "delrow", "delcol"]],
    ["Data", "funnel", ["sort", "cond", "astable", "#data"]],
    ["Formula", "sigma", ["autosum", "fn", "#formulas"]],
    ["Find & replace", "search", ["replace", "goto"]],
    ["Insert", "plus", ["#insert"]],
    ["Page", "page", ["#page layout", "#view"]],
    ["Review", "eye", ["#review"]],
    ["Edit", "scissors", ["undo", "redo", "cut", "copy", "paste"]],
    // A sheet is a piece with no bar on a desktop (answer 9): Rename and Close are here (a phone's window keeps them on its bar).
    ["File", "folder", ["@save", "@load", "@new", "@close", "undo", "redo", "@versions", "@rename", "@duplicate", "@linkto", "@linkpart", "@max", "@pages", "@download", "@pdf"]],
    ["Autora", "spark", ["ask", "@control"]],
    ["All commands", "grid", ["#*"]],
  ];
  const SLIDE_GROUPS = [
    ["Slide", "layout-template", ["newslide", "dupslide", "delslide", "layoutpick", "section", "notes", "#design"]],
    ["Text", "type", ["bold", "italic", "underline", "strike", "color", "larger", "smaller", "clearfmt", "para"]],
    ["Insert", "plus", ["picture", "shape", "table", "chart", "#insert", "#draw"]],
    ["Arrange", "layout-grid", ["arrange", "formatpane"]],
    ["Motion", "sparkles", ["#transitions", "#animations"]],
    ["Present", "presentation", ["present", "#slide show"]],
    ["Review", "eye", ["#review", "#view"]],
    ["Edit", "scissors", ["undo", "redo", "cut", "copy", "paste"]],
    // As a sheet's: a deck on a desktop is a piece with no bar (answer 10), so Rename and Close are here (S-W3).
    ["File", "folder", ["@save", "@load", "@new", "@close", "undo", "redo", "@versions", "@rename", "@duplicate", "@linkto", "@max", "@pages", "@download", "@pdf", "print", "images"]],
    ["Autora", "spark", ["ask", "@writes", "@control"]],
    ["All commands", "grid", ["#*"]],
  ];
  const DOC_GROUPS = [
    ["Text", "type", ["bold", "italic", "underline", "strike", "fontfamily", "fontsize", "larger", "smaller", "color", "highlight", "clearfmt", "painter"]],
    ["Paragraph", "pilcrow", ["bullets", "numbering", "left", "centre", "right", "justify", "indent", "outdent", "spacing"]],
    ["Styles", "styles", ["h1", "#styles"]],
    ["Find & replace", "search", ["find", "replace", "selectall"]],
    ["Insert", "plus", ["table", "picture", "link", "pagebreak", "header", "footer", "contents", "#insert"]],
    // Not zoom (S-M10): Ctrl+wheel, a pinch, Ctrl+= and Ctrl+- do it, as everywhere else.
    ["Page", "page", ["pagesize", "margins", "orientation", "columns", "printlayout", "weblayout", "outline", "readmode", "goto", "ruler", "#layout", "#design"]],
    ["Review", "eye", ["comment", "track", "words", "spelling", "#review", "#references"]],
    ["Edit", "scissors", ["undo", "redo", "cut", "copy", "paste"]],
    // Undo, Redo and Save are always in File (S-M2b, S-W3); History is who changed what (S-G7).
    ["File", "folder", ["@save", "@load", "@new", "@close", "undo", "redo", "@versions", "@rename", "@duplicate", "@linkto", "@max", "@pages", "@download", "@pdf"]],
    ["Autora", "spark", ["ask", "@writes", "@control"]],
    ["All commands", "grid", ["#*"]],
  ];
  const PIECE_GROUPS = SHEET ? SHEET_GROUPS : DECK ? SLIDE_GROUPS : DOC_GROUPS;
  /* Ten, so a fresh menu is a full grid of real commands and never an empty cell: the ones a person reaches for in a page. */
  /* Save, Undo and Redo are always among them (S-M2b, S-W3). */
  const PIECE_DEFAULT = SHEET ? ["bold", "italic", "underline", "fill", "autosum", "sort", "insrow", "@save", "undo", "redo"]
    /* A deck's text tools are dim with nothing picked on the slide, and a dim entry takes no slot: the ones after the first ten
       fill those slots then, so the row is still ten real commands. */
    : DECK ? ["bold", "italic", "underline", "color", "newslide", "layoutpick", "present", "@save", "undo", "redo", "section", "notes", "formatpane", "@pdf", "@download", "@versions"]
    : ["bold", "italic", "underline", "bullets", "numbering", "h1", "centre", "@save", "undo", "redo"];
  /* What everyone already knows how to do is not put in the menu: zoom is Ctrl+wheel, a trackpad's pinch, Ctrl+= and Ctrl+-
     (wired below), so its entries are left out. */
  const PIECE_WHY = { pinned: "Pinned by you", sel: "Applies to what you picked", used: "You use this often", ai: "Autora thinks you will want this next", recent: "You just used this", default: SHEET ? "A default for spreadsheets" : DECK ? "A default for presentations" : "A default for documents" };
  const pmStore = {
    get(k, d) { try { const v = localStorage.getItem(`autora-piece-${app}-${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(`autora-piece-${app}-${k}`, JSON.stringify(v)); } catch { /* this session only */ } },
  };
  /** The picked cells as a part can name them: "B2:D9" (no whole rows or columns), with the sheet in front when the tab picked
      now is not the first ("Costs!B2:D9"). The tab is read from the sheet bar when it can be. */
  function partPicked(pick) {
    const range = String(pick || "").toUpperCase().replace(/\$/g, "");
    if (!/^[A-Z]{1,3}\d{1,7}:[A-Z]{1,3}\d{1,7}$/.test(range)) return "";
    const tabs = [...document.querySelectorAll("[data-u-comp='slide-tab-item'], [class*='slide-tab-item']")];
    const on = tabs.find((t) => /active/i.test(String(t.className || "")) || t.getAttribute("aria-selected") === "true" || t.hasAttribute("data-active"));
    const name = on ? String(on.textContent || "").trim() : "";
    return on && tabs.indexOf(on) > 0 && /^[^!'[\]*?:/\\]{1,31}$/.test(name) ? `${name}!${range}` : range;
  }
  /** One entry, ready to draw: a tool of the editor's, a piece action, Ask Autora, or a command the ribbon scan found. */
  /** Who writes the words (docs/PANACEA-SPEC.md, S-G1), as the host says: "person" or "agent". */
  let pieceWrites = "agent";
  /** Whether this piece's work can go into another now (told by the host): Link to… is in File only then. */
  let pieceLinks = false;
  /* Maximised on the board: the menu's Maximise reads Restore (the host says so with the links). */
  let pieceMaxed = false;
  function pieceEntry(id, c) {
    if (id === "@writes") return { id, label: "You write", icon: pmIcon("pencil"), key: "", on: pieceWrites === "person", act: () => { pieceWrites = pieceWrites === "person" ? "agent" : "person"; pieceAct("writes"); } };
    /* A part of the sheet (LK-5, S-L1): the cells picked now, linked on their own, following them as rows go in above them.
       Offered only with a range picked and somewhere for it to go. */
    if (id === "@linkpart") {
      const range = SHEET && pieceLinks && c.range ? partPicked(c.pick) : "";
      return range ? { id, label: `Link ${range.replace(/^.*!/, "")} to…`, icon: pmIcon("link"), key: "", act: () => { try { void window.__autora.host("piece", { action: "linkpart", arg: range }).catch(() => undefined); } catch { /* no host */ } } } : null;
    }
    if (id.startsWith("@")) { const a = PIECE_ACTS[id.slice(1)]; if (!a || (!phone && DESKTOP_LACKS.has(id)) || (id === "@linkto" && !pieceLinks)) return null; return { id, label: id === "@max" && pieceMaxed ? "Restore" : a[0], icon: pmIcon(a[1]), key: a[2], act: () => pieceAct(id.slice(1)) }; }
    if (id === "ask") return c.doc ? { id, label: c.pick ? "Ask Autora about this" : "Ask Autora", icon: pmIcon("spark"), key: "", act: (at) => openAsk(at) } : null;
    const tool = id === "fn" ? TOOLS.find((x) => x.tab === "formulas" && /function/i.test(x.label)) : byId.get(id);
    if (!tool) return null;
    const st = state(tool);
    if (!st.found) return null;
    return { id, label: (SHEET && MENU_LABEL[id]) || tool.label, icon: iconOf(tool), color: tool.color, key: st.key || "", on: !!st.on && TOGGLES.has(id), off: !!st.off, sel: !!RULES?.[id] && /selected/.test(String(RULES[id])), act: (at) => void run(tool, at) };
  }
  /* Pages leaves out what the editor has greyed rather than showing it greyed (S-M6, MN-4), and a group left with none goes too.
     Undo and Redo stay in File, greyed when there is nothing to take back, as the quick icons keep them (S-W3, S-M2b). The bar's
     rules (Bold only with words picked) are not used here yet: with nothing picked they would empty the Text group, which is
     the person's call. Sheets and Slides keep theirs for now. */
  const KEEP_GREYED = new Set(["undo", "redo"]);
  const applies = (e) => app !== "docs" || !e.off || KEEP_GREYED.has(e.id);
  function pieceGroups(c) {
    const used = new Set();
    const listed = new Set(PIECE_GROUPS.flatMap(([, , ids]) => ids.filter((x) => !x.startsWith("#"))));
    return PIECE_GROUPS.map(([name, icon, ids]) => {
      const items = [];
      for (const id of ids) {
        if (id.startsWith("#")) {
          const tab = id.slice(1);
          // What the ribbon scan found on that tab (every tab, for All commands), not already in a group.
          const found = TOOLS.filter((x) => x.auto && !used.has(x.id) && (tab === "*" || x.tab === tab || (tab === "styles" && /heading|normal|title|subtitle|style/i.test(x.label))));
          for (const x of found) { const e = pieceEntry(x.id, c); if (e) { used.add(x.id); if (applies(e)) { e.tabName = x.group; items.push(e); } } }
          continue;
        }
        if (used.has(id) && !listed.has(id)) continue;
        const e = pieceEntry(id, c);
        if (e) { used.add(id); if (applies(e)) items.push(e); }
      }
      return { name, icon, items };
    }).filter((g) => g.items.length);
  }
  /* The ten slots, in a fixed order: a person learns where Bold is and it stays there. The person's own pins fill the slots first,
     then the app's ten defaults, so a fresh menu is ten real commands and never a dead box. A pin is the person's: it is only ever
     replaced by them, never by use, so nothing a person has learned to hit moves under their hand. The grid is the whole top of
     the menu: two rows of five and nothing under them (the person's choice, 2026-12-10). */
  const PIN_SLOTS = 10;
  function pieceRow(c, groups) {
    const all = new Map(groups.flatMap((g) => g.items).map((e) => [e.id, e]));
    // A pinned group is an icon that opens the menu at that group.
    for (const g of groups) { const id = `group:${g.name}`; if (!all.has(id)) all.set(id, { id, label: g.name, icon: pmIcon(g.icon), key: "", act: (at) => openPieceGroup(g.name, at) }); }
    // A pin or a default stays where the person learned it, even while its group leaves it out (pieceGroups): only a greyed one goes.
    for (const id of [...pmStore.get("pins", []), ...PIECE_DEFAULT]) if (!all.has(id) && !id.startsWith("group:")) { const e = pieceEntry(id, c); if (e) all.set(id, e); }
    const out = [];
    const add = (id, why) => { const e = all.get(id); if (e && !e.off && out.length < PIN_SLOTS && !out.some((x) => x.e.id === id)) out.push({ e, why }); };
    pmStore.get("pins", []).slice(0, PIN_SLOTS).forEach((id) => add(id, "pinned"));
    PIECE_DEFAULT.forEach((id) => add(id, "default"));
    // Whatever the person has actually used, in case a default is missing from this app's set and a slot would be empty.
    Object.entries(pmStore.get("use", {})).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).forEach(([id]) => add(id, "used"));
    return out;
  }
  const noteUse = (id) => {
    const u = pmStore.get("use", {}); u[id] = (u[id] || 0) + 1; pmStore.set("use", u);
  };
  /* The launcher's own word list: the name and a few ways of typing it, per command. It resolves with no model, so "bold" is
     Bold before a finger leaves the key. A word that is not here goes to Autora on Enter instead. */
  const SAYS = {
    bold: "bold b strong", italic: "italic i ital emph", underline: "underline u", strike: "strike strikethrough strikeout s",
    h1: "h1 heading1 title head1", h2: "h2 heading2 head2", h3: "h3 heading3 head3", quote: "quote blockquote cite",
    bullets: "bullets bullet bul list ul unordered", numbers: "numbers numbered number num ol ordered list",
    indent: "indent ind in", outdent: "outdent out unindent",
    left: "left alignleft l", centre: "centre center aligncenter c", right: "right alignright r", justify: "justify alignjustify j",
    link: "link url href", table: "table tbl grid", image: "image img picture photo",
    comment: "comment note annotate", undo: "undo z back", redo: "redo y forward",
    cut: "cut x", copy: "copy c", paste: "paste v", selectall: "selectall select all a",
    clear: "clearformat clearformatting plain cf", color: "color colour fontcolor", highlight: "highlight hl mark",
    find: "find search f", replace: "replace h",
    "@save": "save", "@pdf": "pdf export", "@writes": "writes who writes",
    addcomment: "comment note annotate",
    fill: "fill fillcolour fillcolor cellcolour cellcolor background shade", autosum: "autosum sum total", sort: "sort filter",
    insrow: "insertrow addrow row", inscol: "insertcolumn addcolumn column col", delrow: "deleterow removerow", delcol: "deletecolumn removecolumn",
    merge: "merge mergecells", wrap: "wrap wraptext", borders: "borders border lines", currency: "currency money dollar",
    percent: "percent percentage", fn: "function fn formula insertfunction",
  };
  /** Commands whose words begin with what has been typed, in the order the grid shows them, so Enter takes the first. */
  /* How well a typed word answers a command, lowest first: the whole word, then a word it starts, then the label it starts,
     then a word it merely appears in. Ties are broken by the command's own name, so a single letter lands on the same command
     every time instead of whichever happens to sit first on the grid. */
  function pieceMatch(q, row, recent) {
    const w = q.trim().toLowerCase();
    if (!w) return [];
    const order = [...row.map((x) => x.e), ...recent];
    const score = (e) => {
      const says = `${e.label.toLowerCase()} ${SAYS[e.id] || ""}`.split(/\s+/).filter(Boolean);
      if (says.some((s) => s === w)) return 0;
      if (says.some((s) => s.startsWith(w))) return 1;
      if (e.label.toLowerCase().startsWith(w)) return 2;
      if (says.some((s) => s.includes(w))) return 3;
      return 9;
    };
    return order.map((e) => ({ e, s: score(e) }))
      .filter((x) => x.s < 9)
      .sort((a, b) => a.s - b.s || a.e.id.localeCompare(b.e.id))
      .map((x) => x.e);
  }
  /* A phone or a touch screen, where the window losing focus (the keyboard, the app switcher) is no reason to put the menu away. */
  const pmTouch = () => phone || window.matchMedia("(pointer: coarse)").matches;
  /* A phone's long-press opens the same floating menu as a desktop's right-click, at the press (S-F2, the person 2026-12-10:
     the sheet from the foot sat under the keyboard). Every panel is kept inside the part of the screen the keyboard leaves. */
  const pmView = () => {
    const v = window.visualViewport;
    return v ? { top: v.offsetTop, left: v.offsetLeft, width: v.width, height: v.height } : { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
  };
  /* pieceTopHits:begin */
  /** Top three matching commands for the launcher suggestions and grid highlight. */
  function pieceTopHits(q, pool, limit = 3) {
    return pieceMatch(q, pool.map((e) => ({ e })), []).slice(0, limit);
  }
  /* pieceTopHits:end */
  /* pieceRootGroups:begin */
  /* A list longer than this is split into sub-menus instead of one long scroll. */
  const PM_FLAT_MAX = 12;
  /** One sub-menu per ribbon tab, named "<Tab> tab", in the order the entries came (the ribbon's own tab order). */
  function pieceTabGroups(items, icon) {
    const byTab = new Map();
    for (const e of items) { const t = e.tabName || "Other"; if (!byTab.has(t)) byTab.set(t, []); byTab.get(t).push(e); }
    return [...byTab].map(([tab, list]) => ({ name: `${tab} tab`, icon, items: list }));
  }
  /** A long group keeps its own named entries and moves what the ribbon scan found into sub-menus by tab. */
  function pieceNest(g) {
    const found = g.items.filter((e) => e.tabName);
    if (g.items.length <= PM_FLAT_MAX || !found.length) return g;
    return { ...g, items: g.items.filter((e) => !e.tabName), groups: pieceTabGroups(found, g.icon) };
  }
  /** Nest command groups under All commands so the root panel only shows All commands and Autora. Nothing under it is a huge
      flat list: a long group splits by ribbon tab, and the leftover ribbon commands come as one sub-menu per tab (a short
      leftover list stays as one More list). */
  function pieceRootGroups(groups) {
    const autora = groups.find((g) => g.name === "Autora") || null;
    const extra = groups.find((g) => g.name === "All commands") || null;
    const nested = groups.filter((g) => g.name !== "Autora" && g.name !== "All commands").map(pieceNest);
    if (extra && extra.items.length) {
      if (extra.items.length <= PM_FLAT_MAX) nested.push({ name: "More", icon: "grid", items: extra.items });
      else nested.push(...pieceTabGroups(extra.items, "grid"));
    }
    const root = [];
    if (nested.length) root.push({ name: "All commands", icon: "grid", groups: nested, items: [] });
    if (autora) root.push(autora);
    return root;
  }
  /* pieceRootGroups:end */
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
  /* pieceDismiss:begin */
  /** Whether a pointerdown target is off the Pages menu (on the editor surface or page body, not a panel, row, launcher or ask row). */
  function pieceDismissTarget(target) {
    if (!target || typeof target.closest !== "function") return true;
    return !target.closest("#autora-pmenu .pm-panel, .pm-panel, .pm-row, .pm-launch, .pm-askrow");
  }
  /* pieceDismiss:end */
  let pmenu = null, pmSavedRange = null, pmUnplace = null;
  /** Whether a finger opened the menu now open: closing it then gives the page no caret, so no keyboard comes up behind it. */
  let pmByFinger = false;
  /* pickPaint:begin */
  /* The words a menu was opened on stay picked to the eye while it is open (the person, 2026-12-12: on a phone the text "doesn't
     stay highlighted purple, so can't see what text is highlighted"). The launcher takes the caret (S-M9) and a page has one
     selection, so the browser stops drawing the words' own; they are painted instead, the purple of a selection
     (`::highlight(autora-pick)`), until the menu goes. A browser that cannot paint a range gets boxes laid over the words. */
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
  /* Values inside the menu (docs/PANACEA-SPEC.md, S-M3; MN-3). An entry that needs a value shows its control right in its
     group: Font as a list, Font size as a stepper, Text colour and Highlight as swatches, Line spacing as a choice. A change goes
     at once, through the editor's own (unseen) control, so the editor's undo, its tracked changes and "You write" see it as any
     other edit; the menu stays open, as S-M3 asks. Offered only where the editor has that control (Pages and Slides' ribbon). */
  /* Sheets has the same values with its own controls (MN-3): Font and Font size are fields with a list, Text colour and Fill
     colour a split button whose caret opens the palette. */
  const VALUE_EL = app === "sheets"
    ? { fontsize: "input[aria-label='Font size']:not(.pm-ctl-in)", fontfamily: "input[aria-label='Font family']:not(.pm-ctl-in)", color: "button.color-tool[aria-label='Font color']", fill: "button.color-tool[aria-label='Fill color']" }
    : { fontsize: ".rb-font-size", fontfamily: ".rb-font-family", color: "[data-tip='Font Color']", highlight: "[data-tip='Text Highlight Color']", spacing: "[data-tip='Line Spacing']" };
  const VALUE_FONTS = ["Calibri", "Aptos", "Arial", "Times New Roman", "Georgia", "Verdana", "Cambria", "Garamond", "Segoe UI", "Courier New"];
  const VALUE_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
  // The editor's own swatches, matched by their colour: Font Color's standard row and the highlighter's Word colours.
  const VALUE_INK = [["Black", "rgb(0, 0, 0)"], ["Dark red", "rgb(192, 0, 0)"], ["Red", "rgb(255, 0, 0)"], ["Orange", "rgb(255, 192, 0)"], ["Green", "rgb(0, 176, 80)"], ["Light blue", "rgb(0, 176, 240)"], ["Blue", "rgb(0, 112, 192)"], ["Purple", "rgb(112, 48, 160)"], ["Automatic", ""]];
  const VALUE_MARK = [["Yellow", "rgb(255, 255, 0)"], ["Bright green", "rgb(0, 255, 0)"], ["Turquoise", "rgb(0, 255, 255)"], ["Pink", "rgb(255, 0, 255)"], ["Blue", "rgb(0, 0, 255)"], ["Red", "rgb(255, 0, 0)"], ["Grey", "rgb(192, 192, 192)"], ["No colour", ""]];
  // A cell's fill: the palette's standard row (the colours Excel offers first) and no fill.
  const VALUE_FILL = [["Yellow", "rgb(255, 255, 0)"], ["Light green", "rgb(146, 208, 80)"], ["Light blue", "rgb(0, 176, 240)"], ["Orange", "rgb(255, 192, 0)"], ["Red", "rgb(255, 0, 0)"], ["Green", "rgb(0, 176, 80)"], ["Blue", "rgb(0, 112, 192)"], ["Purple", "rgb(112, 48, 160)"], ["No fill", ""]];
  const VALUE_SPACING = ["1.0", "1.15", "1.5", "2.0", "2.5", "3.0"];
  const valueEl = (id) => (VALUE_EL[id] ? document.querySelector(VALUE_EL[id]) : null);
  async function soon(find, ms = 1500) {
    for (let t = 0; t < ms; t += 50) { const x = find(); if (x) return x; await wait(50); }
    return null;
  }
  /** Sets one value through the editor's own control. The pop-up it opens is kept out of sight (html.autora-quiet). */
  async function setValue(id, value) {
    const el = valueEl(id);
    if (!el) return false;
    await showTab("home");
    root.classList.add("autora-quiet");
    try {
      if (app === "sheets") return await setSheetValue(id, value, valueEl(id) || el);
      if (id === "fontsize") {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(value));
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        return true;
      }
      if (id === "spacing") {
        press(el);
        const b = await soon(() => [...document.querySelectorAll(".spacing-menu:not(.rb-font-family-menu) button")].find((x) => x.textContent.trim() === value));
        b?.click();
        if (!(await soon(() => !document.querySelector(".spacing-menu"), 300)) && document.querySelector(".spacing-menu")) press(el);
        return !!b;
      }
      const caret = el.parentElement?.querySelector(".rb-caret");
      const pop = id === "fontfamily" ? ".rb-font-family-menu" : id === "color" ? ".gcp-palette" : ".color-palette-highlight";
      press(caret);
      const b = id === "fontfamily"
        ? await soon(() => [...document.querySelectorAll(`${pop} button`)].find((x) => x.textContent.trim() === value))
        : await soon(() => [...document.querySelectorAll(`${pop} button`)]
          .find((x) => (value ? x.style.background === value : /no colou?r|automatic/i.test(x.textContent || x.title || ""))));
      b?.click();
      // The pop-up is closed before it may be seen: a palette that stays open after a pick is put away by its own caret.
      if (!(await soon(() => !document.querySelector(pop), 300)) && document.querySelector(pop)) { press(caret); await soon(() => !document.querySelector(pop), 600); }
      return !!b;
    } finally {
      await wait(60);
      // A frame more, so a pop-up the editor takes away on its next draw is gone before it could be seen.
      await Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), wait(120)]);
      root.classList.remove("autora-quiet");
    }
  }
  /** Sheets' own controls: a field takes the value and Enter (its list is not needed); a colour opens its palette from the
      caret beside it and presses the swatch, or the palette's first button (Automatic, No fill) for none. */
  async function setSheetValue(id, value, el) {
    if (!el) return false;
    if (id === "fontsize" || id === "fontfamily") {
      el.focus({ preventScroll: true });
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(value));
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      /* Its own Enter blurs the field, and the blur is what applies the value. A field that could not take the focus (its
         ribbon is out of sight) is told it lost it, which applies the value all the same; a second telling finds nothing left to apply. */
      if (document.activeElement === el) el.blur();
      else el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      return true;
    }
    const caret = el.parentElement?.querySelector(".color-tool-caret");
    if (!caret) return false;
    press(caret);
    const b = await soon(() => {
      const pop = el.parentElement?.querySelector(".gcp-palette");
      if (!pop) return null;
      return value ? [...pop.querySelectorAll(".gcp-swatch")].find((x) => x.style.background === value) : pop.querySelector(".gcp-auto");
    });
    b?.click();
    /* The palette is put away before the page may be seen again (the quiet class comes off after this): by its own pick,
       else by its caret, else by Escape, which the editor's dropdown listens for. Anywhere in the page, as a palette can be
       drawn outside the button's own box. */
    const open = () => [...document.querySelectorAll(".gcp-palette")].some((p) => p.getBoundingClientRect().width > 0);
    if (!(await soon(() => !open(), 300)) && open()) {
      press(caret);
      if (!(await soon(() => !open(), 300)) && open()) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await soon(() => !open(), 600);
    }
    return !!b;
  }
  /** The control for one entry, or null when the entry takes no value or this editor has no such control. */
  function valueControl(id, label) {
    if (!valueEl(id)) return null;
    const box = document.createElement("div");
    box.className = "pm-ctl"; box.dataset.ctl = id; box.setAttribute("role", "group"); box.setAttribute("aria-label", label);
    const chip = (text, aria) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; if (aria) b.setAttribute("aria-label", aria); swallow(b); return b; };
    const pick = (b) => { box.querySelectorAll("[aria-pressed]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); };
    if (id === "fontsize") {
      const now = () => parseFloat(valueEl("fontsize")?.value) || 11;
      const field = document.createElement("input");
      field.type = "text"; field.inputMode = "decimal"; field.className = "pm-ctl-in"; field.value = String(now()); field.setAttribute("aria-label", "Font size");
      const go = async (v) => { if (!(v >= 1 && v <= 400)) { field.value = String(now()); return; } field.value = String(v); await setValue("fontsize", v); };
      const down = chip("−", "Smaller"), up = chip("+", "Bigger");
      down.addEventListener("click", () => { const v = now(); void go([...VALUE_SIZES].reverse().find((x) => x < v) ?? Math.max(1, v - 1)); });
      up.addEventListener("click", () => { const v = now(); void go(VALUE_SIZES.find((x) => x > v) ?? Math.min(400, v + 1)); });
      field.addEventListener("keydown", (e) => {
        if (e.key === "Escape") return;
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); void go(parseFloat(field.value)); }
      });
      box.classList.add("is-stepper");
      box.append(down, field, up);
      return box;
    }
    if (id === "fontfamily") {
      const cur = valueEl("fontfamily")?.value || "";
      const names = VALUE_FONTS.includes(cur) || !cur ? VALUE_FONTS : [cur, ...VALUE_FONTS];
      box.classList.add("is-list");
      for (const name of names) {
        const b = chip(name); b.style.fontFamily = `"${name}"`; b.setAttribute("aria-pressed", String(name === cur));
        b.addEventListener("click", () => { pick(b); void setValue("fontfamily", name); });
        box.appendChild(b);
      }
      return box;
    }
    if (id === "spacing") {
      box.classList.add("is-choice");
      for (const v of VALUE_SPACING) { const b = chip(v, `Line spacing ${v}`); b.setAttribute("aria-pressed", "false"); b.addEventListener("click", () => { pick(b); void setValue("spacing", v); }); box.appendChild(b); }
      return box;
    }
    box.classList.add("is-swatches");
    for (const [name, rgb] of id === "color" ? VALUE_INK : id === "fill" ? VALUE_FILL : VALUE_MARK) {
      const b = chip("", name); b.className = rgb ? "pm-swatch" : "pm-swatch is-none"; b.title = name; b.setAttribute("aria-pressed", "false");
      if (rgb) b.style.background = rgb;
      b.addEventListener("click", () => { pick(b); void setValue(id, rgb); });
      box.appendChild(b);
    }
    return box;
  }
  function closePieceMenu() {
    const hadFocus = !!(pmenu && document.activeElement && pmenu.contains(document.activeElement));
    unpaintPick();
    pmenu?.remove(); pmenu = null; pmUnplace?.(); pmUnplace = null;
    const range = pmSavedRange; pmSavedRange = null;
    if (range) {
      const surface = document.querySelector(".ProseMirror");
      if (hadFocus && !pmByFinger && surface && typeof surface.focus === "function") surface.focus({ preventScroll: true });
      try {
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(range); }
      } catch { /* range detached */ }
    }
    pmByFinger = false;
  }
  /** The menu, opened straight at one of its groups (a pinned group's icon): the group at the root, or under All commands. */
  function openPieceGroup(name, at) {
    openPieceMenu(at ? at.left : 24, at ? at.bottom : 24);
    if (!pmenu) return;
    const q = (depth, g) => pmenu.querySelector(`.pm-panel[data-depth="${depth}"] .pm-group[data-group="${CSS.escape(g)}"]`);
    const top = q(0, name);
    if (top) { top.click(); return; }
    q(0, "All commands")?.click();
    q(1, name)?.click();
  }
  /** The window asked for the menu (a right-click on the handle, a phone's hold that opened the editor first). That can come late,
      once the editor is up: a menu the person has opened by then is left as it is. */
  const menuAsked = (m) => { if (!pmenu) void menuAt(Number(m?.x) || 24, Number(m?.y) || 24); };
  /** The menu at a spot, once the ribbon is back on Home: that is where most of what it offers is read, and a command chosen
      before, or a table or a picture just picked (the editor opens a tab for it by itself), can have left another tab open. */
  async function menuAt(x, y, opts) {
    const tab = openTab();
    if (tab && tab !== "home") { await putAway(); await showTab("home"); }
    openPieceMenu(x, y, opts);
  }
  /** `finger`: a finger's hold opened it (a phone, a touch screen), so no field takes the caret and no keyboard comes up. */
  function openPieceMenu(x, y, { finger = false } = {}) {
    closePieceMenu(); closeAsk();
    pmByFinger = finger;
    const c = steady(readContext());
    const groups = pieceGroups(c);
    if (!groups.length) return;
    // Remember the picked range before focusing the launcher moves the DOM selection into the input.
    const curSel = window.getSelection();
    const curSurface = document.querySelector(".ProseMirror");
    if (curSel && curSel.rangeCount && curSurface && curSel.anchorNode && curSurface.contains(curSel.anchorNode)) {
      pmSavedRange = curSel.getRangeAt(0).cloneRange();
    }
    pmenu = document.createElement("div");
    pmenu.id = "autora-pmenu";
    const scrim = document.createElement("div");
    scrim.className = "pm-scrim";
    scrim.addEventListener("pointerdown", (e) => { e.preventDefault(); closePieceMenu(); });
    pmenu.appendChild(scrim);
    const panels = [];
    /* One pending hover at a time. While a group is open, another only takes over when the pointer rests on it: on its way across
       to the open group's entries, the pointer crosses other rows, and those must not snatch the group away (menu aim). */
    let hoverT = 0;
    const at = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const fire = (e, el) => {
      noteUse(e.id);
      const spot = at(el);
      const toggle = e.on !== undefined && TOGGLES.has(e.id);
      if (!toggle) closePieceMenu();
      e.act(spot);
      if (toggle) setTimeout(() => { if (pmenu) { const now = pieceEntry(e.id, steady(readContext())); if (now) el.setAttribute("aria-pressed", String(!!now.on)); } }, 120);
    };
    /** The pin toggle on a group row: the way a person fills their ten slots with what they actually use. */
    const pinBtn = (e) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "pm-pin"; b.tabIndex = -1; b.innerHTML = pmIcon("pin");
      const paint = () => { const on = pmStore.get("pins", []).includes(e.id); b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-label", `${on ? "Unpin" : "Pin"} ${e.label}`); b.title = on ? "Unpin" : "Pin to the grid (P)"; };
      paint(); swallow(b);
      b.addEventListener("click", (ev) => { ev.stopPropagation(); const p = pmStore.get("pins", []); pmStore.set("pins", p.includes(e.id) ? p.filter((x) => x !== e.id) : [...p.filter((x) => x !== e.id), e.id].slice(-PIN_SLOTS)); paint(); });
      return b;
    };
    const focusables = (pn) => [...pn.querySelectorAll(":scope > .pm-row > button:first-child, :scope > button.pm-row, :scope > .pm-icons button, :scope > .pm-launch .pm-askrow")].filter((b) => !b.disabled && !b.hidden);
    const panel = (depth, title) => {
      const pn = document.createElement("div");
      pn.className = "pm-panel"; pn.dataset.depth = String(depth);
      pn.setAttribute("role", "menu"); pn.setAttribute("aria-label", title);
      // The words stay picked while the menu is used; Ask Autora's field and the launcher still take the caret.
      pn.addEventListener("pointerdown", (e) => { if (!(e.target instanceof Element && e.target.closest(".autora-menu-ask, .pm-launch-in, .pm-ctl-in"))) e.preventDefault(); });
      pn.addEventListener("keydown", (e) => keys(e, pn, depth));
      return pn;
    };
    const trim = (depth) => { while (panels.length > depth + 1) panels.pop().remove(); panels[depth]?.querySelectorAll(".open").forEach((r) => { r.classList.remove("open"); r.setAttribute("aria-expanded", "false"); }); };
    const appendGroupRow = (parent, g, depth) => {
      /* Every group has a pin as every entry does (S-M5): a pinned group is an icon in the top row that opens it. All commands
         and the sub-menus a long group is split into are not groups of the defined menu, so they have none. */
      const pinnable = g.name !== "All commands" && g.name !== "More" && !/ tab$/.test(g.name);
      const b = document.createElement("button"); b.type = "button"; b.className = pinnable ? "pm-group" : "pm-row pm-group"; b.dataset.group = g.name;
      b.setAttribute("role", "menuitem"); b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false");
      b.innerHTML = `${pmIcon(g.icon)}<span></span>${pmIcon("chev")}`; b.querySelector("span").textContent = g.name;
      swallow(b);
      b.addEventListener("pointerenter", (e) => { if (e.pointerType !== "mouse") return; clearTimeout(hoverT); hoverT = setTimeout(() => openGroup(g, b, depth, false), panels.length > depth + 1 ? 280 : 90); });
      b.addEventListener("pointerleave", () => clearTimeout(hoverT));
      b.addEventListener("click", () => openGroup(g, b, depth, true));
      if (!pinnable) { parent.appendChild(b); return; }
      const r = document.createElement("div"); r.className = "pm-row";
      r.append(b, pinBtn({ id: `group:${g.name}`, label: `${g.name} group` }));
      parent.appendChild(r);
    };
    const openGroup = (g, row, depth, focus) => {
      if (row.classList.contains("open") && panels.length > depth + 1) { if (focus) focusables(panels[depth + 1])[0]?.focus(); return; }
      trim(depth);
      row.classList.add("open"); row.setAttribute("aria-expanded", "true");
      const sub = panel(depth + 1, g.name);
      let lastTab = null;
      for (const e of g.items) {
        if (e.tabName && e.tabName !== lastTab && (g.name === "All commands" || g.name === "More")) { const h = document.createElement("div"); h.className = "pm-hd"; h.textContent = e.tabName; sub.appendChild(h); lastTab = e.tabName; }
        const r = document.createElement("div"); r.className = "pm-row";
        const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", e.on !== undefined && TOGGLES.has(e.id) ? "menuitemcheckbox" : "menuitem");
        b.dataset.entry = e.id; b.disabled = !!e.off;
        if (e.on !== undefined && TOGGLES.has(e.id)) b.setAttribute("aria-pressed", String(!!e.on));
        b.style.setProperty("--tc", e.color || "var(--pm-icon)");
        b.innerHTML = `${e.icon}<span></span>${e.key ? "<kbd></kbd>" : ""}`;
        b.querySelector("span").textContent = e.label; if (e.key) b.querySelector("kbd").textContent = e.key;
        // An entry that takes a value has its control under it (S-M3): its row then points at the control, not a pop-up.
        const ctl = valueControl(e.id, e.label);
        swallow(b); b.addEventListener("click", () => (ctl ? ctl.querySelector("input, button")?.focus() : fire(e, b)));
        r.append(b, pinBtn(e)); sub.appendChild(r);
        if (ctl) sub.appendChild(ctl);
      }
      // A group's own entries first, then its sub-menus (a long group split by ribbon tab, or All commands' groups).
      if (g.items.length && g.groups && g.groups.length) { const sep = document.createElement("div"); sep.className = "pm-sep"; sep.setAttribute("role", "separator"); sub.appendChild(sep); }
      for (const child of g.groups || []) appendGroupRow(sub, child, depth + 1);
      // The person can put the top row back as it came (S-M5): at the foot of All commands, where every group is.
      if (g.name === "All commands") {
        const sep = document.createElement("div"); sep.className = "pm-sep"; sep.setAttribute("role", "separator"); sub.appendChild(sep);
        const rr = document.createElement("div"); rr.className = "pm-row";
        const reset = document.createElement("button"); reset.type = "button"; reset.setAttribute("role", "menuitem"); reset.dataset.entry = "reset-pins";
        reset.innerHTML = `${pmIcon("x")}<span>Reset quick icons</span>`;
        reset.disabled = !pmStore.get("pins", []).length;
        swallow(reset);
        reset.addEventListener("click", () => { const r0 = panels[0].getBoundingClientRect(); pmStore.set("pins", []); closePieceMenu(); openPieceMenu(r0.left, r0.top); });
        rr.appendChild(reset); sub.appendChild(rr);
      }
      sub.addEventListener("pointerenter", () => clearTimeout(hoverT));
      pmenu.appendChild(sub); panels.push(sub);
      {
        const vw = pmView(); sub.style.maxHeight = `${Math.round(vw.height - 16)}px`;
        const rr = row.getBoundingClientRect(), pr = panels[depth].getBoundingClientRect(), w = sub.offsetWidth, h = sub.offsetHeight;
        const right = vw.left + vw.width - 8, bottom = vw.top + vw.height - 8;
        let left = pr.right + 4; if (left + w > right) left = pr.left - w - 4; if (left < vw.left + 8) left = Math.max(vw.left + 8, right - w);
        sub.style.left = `${Math.round(left)}px`; sub.style.top = `${Math.round(Math.max(vw.top + 8, Math.min(rr.top - 6, bottom - h)))}px`;
      }
      if (focus) focusables(sub)[0]?.focus({ preventScroll: true });
    };
    // The root: the launcher, the ten pins, the groups.
    const root0 = panel(0, c.pick ? `Menu for “${c.pick.slice(0, 40)}”` : SHEET ? "Spreadsheet" : DECK ? "Presentation" : "Document");
    const row = pieceRow(c, groups);
    /* The launcher. Typing resolves against the grid and every other command with no model; Enter always presses the highlighted
       match, and a word that matches nothing is sent to Autora with the words that were picked. */
    const launch = document.createElement("div");
    launch.className = "pm-launch";
    const li = document.createElement("input");
    li.type = "text"; li.className = "pm-launch-in"; li.autocomplete = "off"; li.spellcheck = false;
    li.setAttribute("placeholder", "Type a command, or ask Autora…");
    li.setAttribute("aria-label", "Type a command, or ask Autora");
    const hitList = document.createElement("div");
    hitList.className = "pm-hits"; hitList.setAttribute("role", "listbox"); hitList.setAttribute("aria-label", "Matching commands");
    hitList.hidden = true;
    const askRow = document.createElement("button");
    askRow.type = "button"; askRow.className = "pm-askrow"; askRow.hidden = true;
    askRow.innerHTML = `${pmIcon("spark")}<span></span>`;
    launch.append(li, hitList, askRow);
    root0.appendChild(launch);
    let hits = [];
    /* The host already puts the picked words in front of the instruction as a range and again in a <selection> block
       (OfficeWindow.tsx, "ask-selection"), so the instruction is only what was typed. */
    const send = () => {
      const instruction = li.value.trim(); const pick = askPick(pmSavedRange, c.pick); closePieceMenu(); rememberAsk(instruction);
      try { window.__autora.host("ask-selection", { app, range: c.pick || "", text: pick.text, before: pick.before, after: pick.after, instruction }); } catch { /* no host */ }
    };
    const runHit = (t) => {
      const b = root0.querySelector(`.pm-icons [data-entry="${t.id}"]`);
      if (b && !b.disabled) fire(t, b);
      // A match that is not on the grid has no button to press, so it is run from the entry itself.
      else if (!t.off) { const spot = at(li); noteUse(t.id); closePieceMenu(); t.act(spot); }
    };
    const syncHitActive = (idx) => {
      [...hitList.querySelectorAll(".pm-hitrow")].forEach((el, j) => {
        el.setAttribute("aria-selected", String(j === idx));
      });
    };
    root0.addEventListener("focusin", (e) => {
      const rowEl = e.target instanceof Element && e.target.closest(".pm-hitrow");
      if (rowEl) syncHitActive(Number(rowEl.dataset.hitIdx));
      else if (e.target === li) syncHitActive(hits.length ? 0 : -1);
      else syncHitActive(-1);
    });
    const paintHits = () => {
      const q = li.value.trim();
      /* Searched is the grid first, then every other command this app has that SAYS knows a word for:
         the launcher reaches the whole menu, not only the ten slots, so a command a person never pinned is still one word away. */
      const pool = row.map((x) => x.e);
      if (q) {
        const have = new Set(pool.map((e) => e.id));
        for (const id of Object.keys(SAYS)) {
          if (have.has(id)) continue;
          const e = pieceEntry(id, c);
          if (e && !e.off) pool.push(e);
        }
      }
      hits = pieceTopHits(q, pool);
      root0.querySelectorAll("[data-entry]").forEach((b) => { const i = hits.findIndex((e) => e.id === b.dataset.entry); b.toggleAttribute("data-hit", i >= 0); b.dataset.hit = i < 0 ? "" : String(i); });
      hitList.textContent = "";
      hitList.hidden = hits.length === 0;
      hits.forEach((e, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pm-askrow pm-hitrow";
        b.tabIndex = -1;
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(idx === 0));
        b.dataset.hitIdx = String(idx);
        b.style.setProperty("--tc", e.color || "var(--pm-icon)");
        b.innerHTML = `${e.icon}<span></span>${idx === 0 ? "<kbd>↵</kbd>" : ""}`;
        b.querySelector("span").textContent = e.label;
        swallow(b);
        b.addEventListener("click", () => runHit(e));
        hitList.appendChild(b);
      });
      askRow.hidden = !q;
      askRow.querySelector("span").textContent = hits.length ? `Ask Autora: “${q}”` : `Ask Autora “${q}”`;
      askRow.dataset.hit = String(hits.length);
      place();
    };
    li.addEventListener("input", paintHits);
    li.addEventListener("keydown", (e) => {
      /* Bound before the document listener that forwards keys to the menu (keys()), so this runs first: whatever it does with
         the key, the menu must not do it again. Stopping here (not after the branches below) is what keeps ArrowDown on the
         suggestions instead of stepping a second time into the grid. The one exception is an editor shortcut with nothing typed
         (Ctrl+B, Ctrl+Z...): keys() hands that back to the editor, so it is let through to it. */
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !li.value) return;
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        const t = hits[0];
        if (t) runHit(t);
        else if (li.value.trim()) send();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const rows = focusables(root0);
        // The first hit is already marked as what Enter takes from the input, so ArrowDown steps straight to the second.
        const target = e.key === "ArrowDown" && hits.length > 1 ? hitList.querySelectorAll(".pm-hitrow")[1] : rows[0];
        target?.focus({ preventScroll: true });
        return;
      }
      if (e.key === "Escape") { e.preventDefault(); if (li.value) { li.value = ""; paintHits(); } else closePieceMenu(); }
    });
    askRow.addEventListener("click", send);
    swallow(askRow);
    if (row.length) {
      const icons = document.createElement("div"); icons.className = "pm-icons"; icons.setAttribute("role", "group"); icons.setAttribute("aria-label", "Quick tools");
      for (const { e, why } of row) {
        const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "menuitem"); b.dataset.entry = e.id; b.disabled = !!e.off;
        b.style.setProperty("--tc", e.color || "var(--pm-icon)");
        b.innerHTML = `${e.icon}<i class="pm-why ${why}"></i>`;
        b.title = `${e.label}${e.key ? `  ${e.key}` : ""}\n${PIECE_WHY[why]}`; b.setAttribute("aria-label", `${e.label}. ${PIECE_WHY[why]}.`);
        if (e.on !== undefined && TOGGLES.has(e.id)) b.setAttribute("aria-pressed", String(!!e.on));
        swallow(b); b.addEventListener("click", () => fire(e, b));
        icons.appendChild(b);
      }
      root0.appendChild(icons);
    }
    for (const g of pieceRootGroups(groups)) appendGroupRow(root0, g, 0);
    pmenu.appendChild(root0); panels.push(root0);
    document.body.appendChild(pmenu);
    // Before the launcher takes the caret: the words stay purple while the menu is open.
    paintPick(pmSavedRange, pmenu);
    /* At the pointer (or the press), clear of the words that were picked: a menu over the selection hides the thing the person
       is about to work on. Placed again as it grows (the Ask row appears on the first word typed) and when a phone's keyboard
       opens or closes, so it is never under the keyboard. */
    const place = () => {
      if (!pmenu) return;
      const vw = pmView(), right = vw.left + vw.width - 8, bottom = vw.top + vw.height - 8;
      root0.style.maxHeight = `${Math.round(vw.height - 16)}px`;
      const w = root0.offsetWidth, h = root0.offsetHeight;
      const sel = c.selected && window.getSelection();
      const sr = sel && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
      let top = y + 2 + h <= bottom ? y + 2 : y - 2 - h;
      if (sr && sr.height && top < sr.bottom && top + h > sr.top && y > sr.top) top = sr.bottom + 6;
      top = Math.max(vw.top + 8, Math.min(top, bottom - h));
      const left = x + 2 + w <= right ? x + 2 : x - 2 - w;
      root0.style.left = `${Math.round(Math.max(vw.left + 8, Math.min(left, right - w)))}px`;
      root0.style.top = `${Math.round(top)}px`;
    };
    place();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", place); vv?.addEventListener("scroll", place);
    pmUnplace = () => { vv?.removeEventListener("resize", place); vv?.removeEventListener("scroll", place); };
    /* The launcher takes the caret when a mouse or the keys opened the menu, so a person can type at once (S-M9); the editor's
       own shortcuts are forwarded from it (keys() below), so Ctrl+B still bolds with the menu open, and the words picked stay
       picked. A touch laptop's right-click is a mouse's and keeps it. A finger's hold is different (Brian, 2026-12-12: "the
       keyboard and popup menu fight for space even when the keyboard isn't needed"): nothing takes the caret, the page gives
       its up so the keyboard goes down, and the keyboard comes only when the Ask box is tapped. The words stay painted. */
    if (finger) {
      const a = document.activeElement;
      if (a instanceof HTMLElement && a !== document.body && !pmenu.contains(a)) a.blur();
    } else li.focus({ preventScroll: true });
    function keys(e, pn, depth) {
      if (e.target instanceof Element && e.target.closest(".autora-menu-ask")) return;
      /* A shortcut pressed in the launcher belongs to the editor, not to the menu: hand it back, put the menu away, and let it
         through. Only when nothing has been typed -- once there are words, Ctrl+B is the person asking for something else. */
      if (e.target === li && (e.ctrlKey || e.metaKey) && !e.altKey && !li.value) {
        const k = e.key.toLowerCase();
        const named = { b: "bold", i: "italic", u: "underline", z: "undo", y: "redo", a: "selectall", f: "find", x: "cut", c: "copy", v: "paste" }[k];
        const t = named && byId.get(named);
        /* Only a command that is on the tab the bar is showing can be pressed unseen: Cut, Copy and Paste live on another tab,
           and pressing one there would close the menu and do nothing. Those are handed back to the editor as keys instead. */
        const el = t && !t.tab && byCss(t);
        if (el) { e.preventDefault(); e.stopPropagation(); closePieceMenu(); el.click(); return; }
        // A sheet's tools are found by their names, not a selector: the same command is pressed the card's way (S-M8).
        if (FRAMED && t && /^[biuzy]$/.test(k) && state(t).found) { e.preventDefault(); e.stopPropagation(); closePieceMenu(); void run(t); return; }
        if (named) { closePieceMenu(); return; }
      }
      // The rows of the panel that holds the focus: a key pressed there walks that panel, whichever panel heard it.
      const cur = document.activeElement; const home = cur instanceof Element ? cur.closest(".pm-panel") : null;
      const list = focusables(home && pmenu.contains(home) ? home : pn); const i = list.indexOf(cur);
      const inIcons = !!cur?.closest(".pm-icons");
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (depth > 0) { const opener = panels[depth - 1].querySelector(".open"); trim(depth - 1); panels[depth - 1].hidden = false; opener?.focus(); } else closePieceMenu(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); const rows = inIcons && e.key === "ArrowDown" ? list.filter((b) => !b.closest(".pm-icons")) : list;
        const j = rows.indexOf(cur);
        if (depth === 0 && e.key === "ArrowUp" && (inIcons || j === 0)) { li.focus({ preventScroll: true }); return; }
        (inIcons && e.key === "ArrowDown" ? rows[0] : rows[(j + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length])?.focus(); return;
      }
      // Any other printable key pressed on a row goes into the launcher, so the menu can be typed into from anywhere in it.
      if (depth === 0 && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); li.focus({ preventScroll: true }); li.value += e.key; paintHits(); return;
      }
      if (inIcons && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { e.preventDefault(); const ic = [...pn.querySelectorAll(".pm-icons button:not(:disabled)")]; const j = ic.indexOf(cur); ic[(j + (e.key === "ArrowRight" ? 1 : -1) + ic.length) % ic.length]?.focus(); return; }
      if (e.key === "ArrowRight" && cur?.dataset.group) { e.preventDefault(); cur.click(); return; }
      if (e.key === "ArrowLeft" && depth > 0) { e.preventDefault(); const opener = panels[depth - 1].querySelector(".open"); trim(depth - 1); panels[depth - 1].hidden = false; opener?.focus(); return; }
      if ((e.key === "p" || e.key === "P") && !e.ctrlKey && !e.metaKey) { const pin = cur?.closest(".pm-row")?.querySelector(".pm-pin"); if (pin) { e.preventDefault(); e.stopPropagation(); pin.click(); } }
      if (e.key === "Home") { e.preventDefault(); list[0]?.focus(); } if (e.key === "End") { e.preventDefault(); list[list.length - 1]?.focus(); }
      void i;
    }
  }
  if (PM_ON) {
    const PM_CSS = `
      html.autora-piece #autora-rail, html.autora-piece #autora-more, html.autora-piece #autora-ask-btn { display: none !important; }
      /* A deck on a desktop has no floating bar and no All tools grid either (answer 10, S-X3): its tools are in this menu. The bar is
         still worked out underneath, unseen, so what the menu offers first follows what is picked. */
      html.autora-desktop.autora-slides #autora-rail, html.autora-desktop.autora-slides #autora-more, html.autora-desktop.autora-slides #autora-ask-btn { display: none !important; }
      html.autora-piece #root { padding: 0 !important; }
      /* A piece is its work: the page on the canvas, with no room of the editor's own around it and no status bar under it. */
      html.autora-rail-ui.autora-piece, html.autora-rail-ui.autora-piece body, html.autora-rail-ui.autora-piece .editor-scroll, html.autora-rail-ui.autora-piece .workspace { background: transparent !important; }
      html.autora-piece footer.status-bar { display: none !important; }
      html.autora-piece .editor-scroll { scrollbar-width: none; }
      html.autora-piece .editor-scroll::-webkit-scrollbar { display: none; }
      html.autora-piece .editor-scroll.pm-more-down { -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 40px), transparent); mask-image: linear-gradient(to bottom, #000 calc(100% - 40px), transparent); }
      html.autora-piece .editor-scroll.pm-more-up { -webkit-mask-image: linear-gradient(to top, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(to top, #000 calc(100% - 28px), transparent); }
      html.autora-piece .editor-scroll.pm-more-up.pm-more-down { -webkit-mask-image: linear-gradient(to bottom, transparent, #000 28px, #000 calc(100% - 40px), transparent); mask-image: linear-gradient(to bottom, transparent, #000 28px, #000 calc(100% - 40px), transparent); }
      #autora-pmenu { --pm-bg: var(--autora-s2, #151824); --pm-text: var(--autora-text, #edeff5); --pm-text-3: var(--autora-text-3, #7a8297); --pm-line: var(--autora-border-strong, rgba(255,255,255,.12));
        --pm-soft: var(--autora-accent-soft, rgba(110,91,255,.16)); --pm-accent: var(--autora-accent-light, #8b7bff); --pm-icon: var(--autora-text-2, #a3abbf);
        position: fixed; inset: 0; z-index: 96; pointer-events: none; font: 12px/1.35 var(--autora-font, Inter, system-ui, sans-serif); color: var(--pm-text); }
      #autora-pmenu .pm-scrim { position: absolute; inset: 0; pointer-events: none; }
      /* The words the menu is about, painted while the launcher has the caret (paintPick): the purple of a selection. */
      ::highlight(autora-pick) { background-color: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.35); }
      #autora-pmenu .autora-pickboxes > div { position: fixed; pointer-events: none; border-radius: 2px; background: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.35); }
      /* The page is never dimmed under the menu, on any screen: the scrim only catches the press that puts it away, and never
         one aimed at the panel, so it is drawn under the panels and takes no press of its own. */
      /* The ten quick icons are two rows of five on every screen (the person's choice: not one row, not three). The panel
         shrinks to a narrow viewport and the icons scale with it rather than wrapping to a third row. */
      #autora-pmenu .pm-panel { z-index: 1; position: absolute; pointer-events: auto; width: 208px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow: auto; box-sizing: border-box; padding: 4px; border-radius: 12px; background: var(--pm-bg); border: 1px solid var(--pm-line);
        box-shadow: var(--autora-shadow-lg, 0 24px 60px -12px rgba(0,0,0,.6), 0 2px 6px rgba(0,0,0,.35)); animation: pm-pop .2s cubic-bezier(.32,.72,0,1); scrollbar-width: thin; }
      #autora-pmenu .pm-panel[hidden] { display: none; }
      @keyframes pm-pop { from { opacity: 0; transform: translateY(-3px) scale(.985); } }
      @keyframes pm-fade { from { opacity: 0; } }
      #autora-pmenu svg { width: 14px; height: 14px; flex: 0 0 14px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      #autora-pmenu .pm-icons { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); grid-auto-rows: 30px; gap: 2px; padding: 2px 2px 6px; margin-bottom: 2px; }
      /* The launcher sits above the grid: the first thing under the pointer, so typing never needs a reach. */
      #autora-pmenu .pm-launch { display: flex; flex-direction: column; gap: 2px; padding: 2px 2px 4px; margin-bottom: 4px; border-bottom: 1px solid var(--pm-line); }
      #autora-pmenu .pm-launch-in { width: 100%; box-sizing: border-box; height: 30px; padding: 0 8px; border: 1px solid var(--pm-line); border-radius: 8px; background: rgba(var(--autora-line-rgb, 255, 255, 255), .04); color: var(--pm-text); font: inherit; }
      #autora-pmenu .pm-launch-in::placeholder { color: var(--pm-text-3); }
      #autora-pmenu .pm-launch-in:focus { outline: none; border-color: var(--pm-accent); background: rgba(var(--autora-line-rgb, 255, 255, 255), .07); }
      #autora-pmenu .pm-askrow { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 26px; padding: 3px 8px; border: 0; border-radius: 7px; background: transparent; color: var(--pm-accent); font: inherit; text-align: left; cursor: pointer; }
      #autora-pmenu .pm-askrow[hidden] { display: none; }
      #autora-pmenu .pm-askrow:is(:hover, :focus-visible) { background: var(--pm-soft); outline: none; }
      #autora-pmenu .pm-hits { display: flex; flex-direction: column; gap: 1px; }
      #autora-pmenu .pm-hits[hidden] { display: none; }
      #autora-pmenu .pm-hitrow { color: var(--pm-text); }
      #autora-pmenu .pm-hitrow svg:first-child { color: var(--tc, var(--pm-icon)); }
      #autora-pmenu .pm-hitrow[aria-selected="true"] { background: var(--pm-soft); }
      /* A row the typed words match is lit, and the first match is the one Enter takes. */
      #autora-pmenu [data-hit]:not([data-hit=""]) { box-shadow: inset 0 0 0 1px var(--pm-accent); }
      #autora-pmenu .pm-icons button { position: relative; min-width: 0; width: 100%; height: 30px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--tc); display: grid; place-items: center; cursor: pointer; }
      #autora-pmenu .pm-icons button:is(:hover, :focus-visible) { background: var(--pm-soft); outline: none; }
      #autora-pmenu .pm-icons button[aria-pressed="true"] { background: var(--pm-soft); box-shadow: inset 0 0 0 1px var(--pm-accent); }
      #autora-pmenu .pm-icons button:disabled { opacity: .35; cursor: default; }
      #autora-pmenu .pm-why { position: absolute; right: 5px; top: 4px; width: 4px; height: 4px; border-radius: 50%; background: var(--pm-text-3); }
      #autora-pmenu .pm-why.pinned { background: var(--pm-accent); } #autora-pmenu .pm-why.sel { background: #22d3ee; } #autora-pmenu .pm-why.ai { background: #f5b85a; } #autora-pmenu .pm-why.used { background: #34d399; } #autora-pmenu .pm-why.default { opacity: 0; }
      #autora-pmenu .pm-row { display: flex; align-items: center; width: 100%; }
      #autora-pmenu button.pm-row, #autora-pmenu .pm-row > button:first-child { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; min-height: 26px; padding: 4px 8px; border: 0; border-radius: 7px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      #autora-pmenu button.pm-row svg:first-child, #autora-pmenu .pm-row > button:first-child svg { color: var(--tc, var(--pm-icon)); }
      #autora-pmenu .pm-group > svg:last-child { width: 14px; height: 14px; flex-basis: 14px; color: var(--pm-text-3); }
      #autora-pmenu :is(button.pm-row, .pm-row > button:first-child):is(:hover, :focus-visible, .open):not(:disabled) { background: var(--pm-soft); outline: none; }
      #autora-pmenu .pm-row > button:first-child[aria-pressed="true"] { box-shadow: inset 2px 0 0 var(--pm-accent); }
      #autora-pmenu .pm-row > button:first-child:disabled { opacity: .4; cursor: default; }
      #autora-pmenu span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #autora-pmenu kbd { font: inherit; font-size: 11px; color: var(--pm-text-3); }
      #autora-pmenu .pm-pin { flex: 0 0 22px; width: 22px; height: 22px; display: grid; place-items: center; border: 0; border-radius: 6px; background: transparent; color: var(--pm-text-3); cursor: pointer; opacity: 0; }
      #autora-pmenu .pm-pin svg { width: 12px; height: 12px; flex-basis: 12px; }
      #autora-pmenu .pm-row:is(:hover, :focus-within) .pm-pin, #autora-pmenu .pm-pin[aria-pressed="true"] { opacity: 1; }
      #autora-pmenu .pm-pin[aria-pressed="true"] { color: var(--pm-accent); }
      #autora-pmenu .pm-sep { height: 1px; margin: 4px 6px; background: var(--pm-line); }
      /* A value in the menu (S-M3): a stepper, a list, a choice or swatches, under its entry. */
      #autora-pmenu .pm-ctl { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px 8px 6px 32px; }
      #autora-pmenu .pm-ctl button { min-height: 24px; padding: 2px 8px; border: 1px solid var(--pm-line); border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
      #autora-pmenu .pm-ctl button:is(:hover, :focus-visible) { background: var(--pm-soft); outline: none; }
      #autora-pmenu .pm-ctl button[aria-pressed="true"] { border-color: var(--pm-accent); box-shadow: inset 0 0 0 1px var(--pm-accent); }
      #autora-pmenu .pm-ctl.is-stepper button { width: 28px; padding: 0; }
      #autora-pmenu .pm-ctl-in { width: 52px; min-height: 24px; box-sizing: border-box; padding: 2px 6px; border: 1px solid var(--pm-line); border-radius: 6px; background: rgba(var(--autora-line-rgb, 255, 255, 255), .04); color: inherit; font: inherit; text-align: center; }
      #autora-pmenu .pm-ctl-in:focus { outline: none; border-color: var(--pm-accent); }
      #autora-pmenu .pm-ctl.is-list { flex-direction: column; flex-wrap: nowrap; gap: 1px; max-height: 180px; overflow: auto; }
      #autora-pmenu .pm-ctl.is-list button { border: 0; text-align: left; }
      #autora-pmenu .pm-ctl .pm-swatch { width: 22px; height: 22px; min-height: 0; padding: 0; border-radius: 50%; border: 1px solid var(--pm-line); }
      #autora-pmenu .pm-ctl .pm-swatch.is-none { background: linear-gradient(135deg, transparent 45%, #e5484d 45%, #e5484d 55%, transparent 55%); }
      /* The editor's own pop-up a value goes through stays out of sight while the menu drives it. */
      html.autora-quiet :is(.gcp-palette, .color-palette, .spacing-menu, .rb-font-family-menu) { opacity: 0 !important; pointer-events: none !important; }
      /* While the menu is open its own swatches are the colours: an editor palette it drove is never seen, even while it closes. */
      html:has(#autora-pmenu) .gcp-palette { opacity: 0 !important; pointer-events: none !important; }
      #autora-pmenu .pm-hd { padding: 8px 8px 2px; font-size: 10px; color: var(--pm-text-3); text-transform: uppercase; letter-spacing: .08em; }
      /* A finger in the page (S-F4, S-F5): the browser's own long-press bubble stays away, the handles and the loupe are ours. */
      html.autora-piece #root { -webkit-touch-callout: none; }
      #autora-touch { position: fixed; inset: 0; z-index: 97; pointer-events: none; --ps-accent: var(--autora-accent, #6e5bff); }
      #autora-touch .ps-handle { position: fixed; width: 44px; height: 44px; pointer-events: auto; touch-action: none; -webkit-tap-highlight-color: transparent; }
      #autora-touch .ps-handle[hidden], #autora-touch .ps-loupe[hidden] { display: none; }
      #autora-touch .ps-handle::after { content: ""; position: absolute; top: 2px; width: 20px; height: 20px; background: var(--ps-accent); box-shadow: var(--autora-shadow, 0 1px 4px rgba(0,0,0,.35)); }
      #autora-touch .ps-caret::after { left: 12px; top: 6px; border-radius: 0 50% 50% 50%; transform: rotate(45deg); }
      #autora-touch .ps-start::after { right: 22px; border-radius: 50% 0 50% 50%; }
      #autora-touch .ps-end::after { left: 22px; border-radius: 0 50% 50% 50%; }
      #autora-touch .ps-handle.is-dragging::after { opacity: .55; }
      #autora-touch .ps-loupe { position: fixed; max-width: calc(100vw - 12px); box-sizing: border-box; padding: 6px 12px; border-radius: 12px; white-space: pre; overflow: hidden;
        background: var(--autora-s2, #151824); color: var(--autora-text, #edeff5); border: 1px solid var(--autora-border-strong, rgba(255,255,255,.12));
        box-shadow: var(--autora-shadow-lg, 0 12px 30px -8px rgba(0,0,0,.55)); font: 18px/1.3 var(--autora-font, Inter, system-ui, sans-serif); }
      #autora-touch .ps-loupe span { flex: none; }
      #autora-touch .ps-mark { background: var(--autora-accent-soft, rgba(110,91,255,.35)); border-radius: 3px; }
      #autora-touch .ps-bar { display: inline-block; width: 2px; height: 1.15em; margin: 0 1px; vertical-align: -0.2em; background: var(--ps-accent); }
      @media (prefers-reduced-motion: reduce) { #autora-pmenu * { animation: none !important; } }
    `;
    const pmStyle = document.createElement("style");
    pmStyle.textContent = PM_CSS;
    (document.head || document.documentElement).appendChild(pmStyle);
  }
  if (PIECE) {
    root.classList.add("autora-piece");
    const PM_WORK = "#root";
    // A right-click anywhere on the document's page (its words, its margins) opens it; the editor's own menu never shows.
    window.addEventListener("contextmenu", (e) => {
      if (!(e.target instanceof Element) || mine(e.target) || e.target.closest("#autora-pmenu, #autora-ask-pop, input, textarea, select, [role=dialog]")) return;
      if (!e.target.closest(PM_WORK)) return;
      e.preventDefault(); e.stopPropagation();
      // On a phone the finger's own gesture opens the menu (below); the browser's long-press menu that follows it is not a second one.
      if (pmHeld || psTouching()) return;
      void menuAt(e.clientX, e.clientY);
    }, true);
    /* A finger in a document (S-F4, S-F5; the person, 2026-12-11): a press and hold on words picks the word under it, and
       keeping the finger down and sliding it picks a word at a time up to wherever it goes, the page scrolling at its top and
       bottom edges; the lift opens the menu, under what was picked. A hold on the page where there are no words (a margin,
       an empty line, a picture) opens the menu at the press when the finger lifts. A hold inside words already picked keeps
       them. A plain tap puts the caret where it lands, the editor's own way, and a handle then sits under the caret: dragged,
       it moves the caret a letter at a time, held just above the finger so the finger never covers it, with a strip above
       showing the letters around it (the loupe). Picked words get a handle at each end that trims or grows the pick the same
       way. A mouse is untouched: its right-click is the menu, its press and drag the editor's own. */
    let pmHeld = false, pmHeldAt = 0, pmSuppressMouseDown = false;
    /* PS_UNDER: how far under the picked words the menu opens, clear of the handles at their ends. */
    const PS_HOLD_MS = 450, PS_SLOP = 10, PS_FINGER = 14, PS_EDGE = 48, PS_HANDLE_IDLE_MS = 4000, PS_UNDER = 34;
    /** The touch gesture in hand: null when no finger is down on the page. */
    let ps = null;
    /** When a finger last left the page, and when one last left it after a hold: the browser's own long-press menu and the
        mouse events it makes of the lift come after it, and must not undo what the hold picked. */
    let psLiftAt = 0, psHoldLiftAt = 0;
    /** When a finger last tapped the page: the caret it puts can come a moment later (the browser waits to see a double tap). */
    let psTapAt = 0;
    const psTouching = () => !!ps || Date.now() - psLiftAt < 900;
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
      if (pmenu && pmSavedRange) r = pmSavedRange;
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
      if (p && p.collapsed && !pmenu) {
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
        const vv = pmView();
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
    /** The menu once the finger lifts: under the picked words (S-M2: never over them), or at the press. */
    const psMenu = () => {
      const p = psPicked();
      pmHeldAt = Date.now();
      if (p && !p.collapsed && p.rects.length) {
        const first = p.rects[0], last = p.rects[p.rects.length - 1];
        void menuAt(Math.max(8, Math.min(first.left, last.left)), last.bottom + PS_UNDER, { finger: true });
      } else void menuAt(ps ? ps.sx : 24, ps ? ps.sy : 24, { finger: true });
    };

    /* While a finger picks words or drags a handle the page must not scroll under it: its touchmove is the gesture's. */
    document.addEventListener("touchmove", (e) => {
      if ((ps && ps.mode) || psDragging) { if (e.cancelable) e.preventDefault(); }
    }, { capture: true, passive: false });
    // The browser's own way of picking text with a long press is not the one here, while a finger is down on the page.
    document.addEventListener("selectstart", (e) => { if (ps && ps.mode) e.preventDefault(); }, true);

    /** The fingers on the screen now, so a pinch's two are not taken for a hold or a tap. */
    const psFingers = new Set();
    document.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") psFingers.add(e.pointerId); }, true);
    for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, (e) => { psFingers.delete(e.pointerId); }, true);
    const psEnd = (cancelled) => {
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
      return { was, cancelled };
    };
    function psMove(e) {
      if (!ps || e.pointerId !== ps.id) return;
      ps.x = e.clientX; ps.y = e.clientY;
      if (!ps.mode) {
        // Moved before the hold: it is a scroll or a drag of the editor's own, not a hold.
        if (Math.hypot(e.clientX - ps.sx, e.clientY - ps.sy) > PS_SLOP) { clearTimeout(ps.timer); ps.timer = 0; ps.moved = true; }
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
      psEnd(false);
      if (g.mode) {
        ps = g; psMenu(); ps = null;
        if (g.mode !== "blank") setTimeout(psShowHandles, 60);
        return;
      }
      // A tap: the editor puts the caret where it landed, and its handle follows (from selectionchange when the caret comes late).
      if (!g.moved) { psTapAt = Date.now(); setTimeout(() => { if (psPicked()?.collapsed) psShowHandles(); }, 120); }
    }
    function psCancel(e) {
      if (!ps || e.pointerId !== ps.id) return;
      const g = ps;
      psEnd(true);
      // The browser took the finger (a scroll that had already begun): words already picked keep their menu.
      if (g.mode === "words" || g.mode === "keep") { ps = g; psMenu(); ps = null; }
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

    // Keeping the picked words picked on a closing click: Chromium collapses contenteditable selection on mousedown even when pointerdown is prevented.
    document.addEventListener("mousedown", (e) => {
      if (!pmSuppressMouseDown || !e.isTrusted) return;
      pmSuppressMouseDown = false;
      e.preventDefault();
    }, true);
    document.addEventListener("pointerdown", (e) => {
      // A person's press elsewhere puts it away without clearing what they picked; synthetic presses (showTab following the selection) do not.
      if (pmenu && e.isTrusted && pieceDismissTarget(e.target)) {
        e.preventDefault();
        pmSuppressMouseDown = true;
        setTimeout(() => { pmSuppressMouseDown = false; }, 100);
        closePieceMenu();
        if (!(e.target instanceof Element && e.target.closest(".ps-handle"))) return;
      }
      if (e.pointerType !== "touch" || !(e.target instanceof Element) || e.target.closest(".ps-handle")) return;
      if (!e.target.closest(PM_WORK) || mine(e.target) || e.target.closest("#autora-pmenu, #autora-ask-pop, input, textarea, select, [role=dialog]")) return;
      // A second finger is a pinch (docs.js zooms the page): neither finger is a hold or a tap, until both have left.
      if (ps || psFingers.size > 1) { if (ps) { clearTimeout(ps.timer); ps.timer = 0; ps.moved = true; } return; }
      // A new press puts the caret's handle away; the tap that ends it brings it back where the caret lands.
      psHideHandles();
      pmHeld = false;
      ps = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, mode: null, moved: false, anchor: null, timer: 0 };
      ps.timer = setTimeout(psHoldFired, PS_HOLD_MS);
      document.addEventListener("pointermove", psMove, true);
      document.addEventListener("pointerup", psUp, true);
      document.addEventListener("pointercancel", psCancel, true);
    }, true);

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
        psDragging = { id: e.pointerId, kind, dy: e.clientY - lineY, fixed, x: e.clientX, y: e.clientY };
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
        moveTo();
        psAutoScroll(() => (psDragging ? { y: psDragging.y - psDragging.dy } : null), moveTo);
      });
      const done = (e) => {
        if (!psDragging || psDragging.id !== e.pointerId) return;
        psDragging = null;
        cancelAnimationFrame(psScrollRaf);
        h.classList.remove("is-dragging");
        psHideLoupe();
        psShowHandles();
        if (kind !== "caret") { const p = psPicked(); if (p && !p.collapsed && p.rects.length) { const last = p.rects[p.rects.length - 1]; pmHeldAt = Date.now(); void menuAt(Math.max(8, p.rects[0].left), last.bottom + PS_UNDER, { finger: true }); } }
      };
      h.addEventListener("pointerup", done);
      h.addEventListener("pointercancel", done);
    }
    // The mouse events a browser makes of a hold's lift land on the page and would put the caret there: they are not a tap.
    for (const type of ["mousedown", "mouseup", "click", "dblclick"]) {
      document.addEventListener(type, (e) => {
        if (Date.now() - psHoldLiftAt > 500 || !(e.target instanceof Element) || !e.target.closest(PM_WORK) || e.target.closest("#autora-pmenu, #autora-touch")) return;
        e.preventDefault(); e.stopPropagation();
      }, true);
    }
    // Typing, a key, or the picked words going away puts the handles away; a scroll or the keyboard moves them with the words.
    document.addEventListener("beforeinput", (e) => { if (!psDragging && !(e.target instanceof Element && e.target.closest("#autora-pmenu, #autora-ask-pop"))) psHideHandles(); }, true);
    document.addEventListener("keydown", (e) => { if (!psDragging && !e.target?.closest?.("#autora-pmenu, #autora-ask-pop")) psHideHandles(); }, true);
    document.addEventListener("selectionchange", () => {
      if (psDragging || (ps && ps.mode) || pmenu) return;
      if (!psHandlesOn) { if (Date.now() - psTapAt < 700 && psPicked()?.collapsed) psShowHandles(); return; }
      const p = psPicked();
      if (!p) { psHideHandles(); return; }
      psPlaceHandles();
    });
    document.addEventListener("scroll", () => { if (psHandlesOn) psPlaceHandles(); }, { capture: true, passive: true });
    window.visualViewport?.addEventListener("resize", () => { if (psHandlesOn) psPlaceHandles(); });
    window.visualViewport?.addEventListener("scroll", () => { if (psHandlesOn) psPlaceHandles(); });
    /* The host says the person has just gone full screen to write (a phone's Maximise or Edit, S-F6): the page takes the focus
       with the caret where it was, or at the start of the first line, and the caret handle shows where that is. */
    const psFocusPage = () => {
      const s = psSurface();
      if (!s) return;
      if (psPicked()) { psSelect({ node: window.getSelection().anchorNode, offset: window.getSelection().anchorOffset }, { node: window.getSelection().focusNode, offset: window.getSelection().focusOffset }); }
      else {
        const first = s.querySelector(PS_BLOCK) || s;
        const walk = document.createTreeWalker(first, NodeFilter.SHOW_TEXT);
        const t = walk.nextNode();
        psSelect(t ? { node: t, offset: 0 } : { node: first, offset: 0 });
      }
      if (phone) setTimeout(() => { if (psPicked()) psShowHandles(); }, 60);
    };
    try { window.__autora.onPush("focus", () => psFocusPage()); } catch { /* no host */ }
    /* The finger's lift after a long press is not a tap on the menu that opened under it, and nor is what the browser makes of
       the lift a moment later (a whole tap, down, up and click): for a moment after it opens, the menu takes no presses. */
    const justHeld = () => Date.now() - pmHeldAt < 400;
    for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click"]) {
      document.addEventListener(type, (e) => {
        if (!justHeld() || !(e.target instanceof Element) || !e.target.closest("#autora-pmenu")) return;
        e.preventDefault(); e.stopPropagation();
      }, true);
    }
    // From the keys: `#` opens Ask Autora, `/` opens the file picker (when not starting a heading); Menu/Shift+F10 opens the menu.
    /** A `#` or `/` about to go into the page: opens Ask Autora (or the file picker) instead, and says whether it did. */
    const docKey = (key, target) => {
      if (pmenu || askPop || grid || !(target instanceof Element) || mine(target)
          || target.closest("#autora-pmenu, #autora-ask-pop, input, textarea, select, [role=dialog]")) return false;
      const surface = document.querySelector('.ProseMirror[contenteditable="true"]') || document.querySelector(".ProseMirror");
      const split = blockTextSplit(surface, window.getSelection());
      const kind = split && docTrigger(key, split.before, split.after, split.hasSelection);
      if (!kind) return false;
      openAsk(caretSpot(), kind === "file" ? { files: true } : undefined);
      return true;
    };
    /* Ctrl+S (or Cmd+S) is the menu's Save (S-S1, S-S2): the page is written and kept as a version, with the same tick. The
       window's Save then presses the editor's own Ctrl+S, which is not a real key press and goes through to the editor. */
    document.addEventListener("keydown", (e) => {
      if (!e.isTrusted || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.key || "").toLowerCase() !== "s") return;
      e.preventDefault(); e.stopPropagation();
      if (pmenu) closePieceMenu();
      pieceAct("save");
    }, true);
    document.addEventListener("keydown", (e) => {
      if (pmenu && e.key === "Escape" && !e.target?.closest?.("#autora-pmenu")) { e.preventDefault(); closePieceMenu(); return; }
      if (!e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "#" || e.key === "/")) {
        if (docKey(e.key, e.target)) { e.preventDefault(); e.stopPropagation(); return; }
      }
      if (!(e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) return;
      if (e.target?.closest?.("#autora-pmenu, input, textarea, select")) return;
      e.preventDefault(); e.stopPropagation();
      const s = caretSpot() || { left: 40, bottom: 40 };
      void menuAt(s.left, s.bottom + 4);
    }, true);
    /* A phone's keyboard (Android's above all) names no key on keydown ("Unidentified"), and some layouts type `#` with AltGr or
       Option: the character still arrives as text about to be inserted, so the same `#` and `/` open Ask Autora from here too.
       A key the keydown above already took never gets this far, so it never opens twice. */
    document.addEventListener("beforeinput", (e) => {
      if (e.isComposing || e.inputType !== "insertText" || (e.data !== "#" && e.data !== "/")) return;
      if (docKey(e.data, e.target)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    document.addEventListener("wheel", (e) => { if (pmenu && !(e.target instanceof Element && e.target.closest("#autora-pmenu .pm-panel"))) closePieceMenu(); }, { capture: true, passive: true });
    window.addEventListener("resize", (e) => { if (e.isTrusted) closePieceMenu(); });
    window.addEventListener("blur", () => { if (!pmTouch()) closePieceMenu(); });
    // The host opens it too: a right-click on the piece's handle, outside this frame (`at` in this frame's own pixels).
    try { window.__autora.onPush("menu", menuAsked); } catch { /* no host */ }
    try { window.__autora.onPush("writes", (m) => { pieceWrites = m?.writes === "person" ? "person" : "agent"; }); } catch { /* no host */ }
    // Link to… is offered only while the board says this piece's work can go into another (S-L1a, S-M6).
    try { window.__autora.onPush("links", (m) => { pieceLinks = m?.links === true; pieceMaxed = m?.maxed === true; }); } catch { /* no host */ }
    TOGGLES.add("@writes");
    /* Zoom as everywhere else: Ctrl (or Cmd) and the wheel, a trackpad's pinch (the browser sends it as a Ctrl+wheel), and
       Ctrl+= / Ctrl+-. Each presses the editor's own zoom, whose status bar a piece does not show, so its zoom stays the one. */
    if (!phone) {
      const zoomStep = (d) => { const t = byId.get(d > 0 ? "zoomin" : "zoomout"); const el = t && byCss(t); if (el) el.click(); };
      let wheelSum = 0, wheelT = 0;
      window.addEventListener("wheel", (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault(); e.stopPropagation();
        closePieceMenu();
        wheelSum += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        clearTimeout(wheelT); wheelT = setTimeout(() => { wheelSum = 0; }, 250);
        // A mouse notch is about 100; a pinch arrives in many small pieces, so it is summed until it makes one step.
        while (Math.abs(wheelSum) >= 50) { zoomStep(wheelSum < 0 ? 1 : -1); wheelSum -= Math.sign(wheelSum) * 50; }
      }, { capture: true, passive: false });
      document.addEventListener("keydown", (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const d = e.key === "=" || e.key === "+" ? 1 : e.key === "-" || e.key === "_" ? -1 : 0;
        if (!d) return;
        e.preventDefault(); e.stopPropagation(); zoomStep(d);
      }, true);
    }
    /* The page scrolls with no bar beside it. That there is more above or below is shown by the page itself: the edge that has
       more fades out, and the next page's top edge shows under it. */
    let fadeFrame = 0;
    const fade = () => {
      fadeFrame = 0;
      const sc = document.querySelector(".editor-scroll");
      if (!sc) return;
      const up = sc.scrollTop > 2, down = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 2;
      sc.classList.toggle("pm-more-up", up); sc.classList.toggle("pm-more-down", down);
    };
    const fadeSoon = () => { if (!fadeFrame) fadeFrame = requestAnimationFrame(fade); };
    document.addEventListener("scroll", fadeSoon, { capture: true, passive: true });
    window.addEventListener("resize", fadeSoon);
    setInterval(fade, 1000); // pages come and go as the words do
  }

  if (FRAMED) {
    /* It goes as Pages' does: a press off it, Escape, the wheel, a resize, the window losing the focus (not on a touch screen,
       where the keyboard coming and going is no reason). */
    document.addEventListener("pointerdown", (e) => { if (pmenu && e.isTrusted && pieceDismissTarget(e.target)) closePieceMenu(); }, true);
    document.addEventListener("keydown", (e) => {
      if (pmenu && e.key === "Escape" && !e.target?.closest?.("#autora-pmenu")) { e.preventDefault(); e.stopPropagation(); closePieceMenu(); }
    }, true);
    document.addEventListener("wheel", (e) => { if (pmenu && !(e.target instanceof Element && e.target.closest("#autora-pmenu .pm-panel"))) closePieceMenu(); }, { capture: true, passive: true });
    window.addEventListener("resize", (e) => { if (e.isTrusted) closePieceMenu(); });
    window.addEventListener("blur", () => { if (!pmTouch()) closePieceMenu(); });
    /* Ctrl+S (or Cmd+S) is the menu's Save (S-S1, S-S2), as in Pages: the sheet is written and kept as a version. The window's
       Save then presses the editor's own Ctrl+S, which is not a real key press and goes through to the editor. */
    document.addEventListener("keydown", (e) => {
      if (!e.isTrusted || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.key || "").toLowerCase() !== "s") return;
      e.preventDefault(); e.stopPropagation();
      if (pmenu) closePieceMenu();
      pieceAct("save");
    }, true);
    /* A right-click where the editor has nothing of its own to say (the stage beside a slide, the end of a sheet) opens it too:
       anywhere on a piece is the piece (S-M1). A field keeps the browser's menu, which is how words are pasted into it. */
    if (!phone) {
      window.addEventListener("contextmenu", (e) => {
        if (e.defaultPrevented || !(e.target instanceof Element) || mine(e.target) || e.target.closest("#autora-pmenu, input, textarea, select, [contenteditable='true'], [role=dialog]")) return;
        e.preventDefault();
        closeCard();
        void menuAt(e.clientX, e.clientY);
      });
    }
    // The host opens it too, at a spot in this frame's own pixels.
    try { window.__autora.onPush("menu", menuAsked); } catch { /* no host */ }
    try { window.__autora.onPush("links", (m) => { pieceLinks = m?.links === true; pieceMaxed = m?.maxed === true; }); } catch { /* no host */ }
  }
  if (DECK) {
    /* A right-click on the slide: the editor picks what is under the pointer first, then hands the spot over (office/patches/0005).
       What applies is read once the ribbon has caught up with the pick. */
    window.addEventListener("autora:slides-menu", (e) => {
      const x = Number(e.detail?.x) || 24, y = Number(e.detail?.y) || 24;
      closeCard();
      setTimeout(() => void menuAt(x, y), 60);
    });
    /* On a phone, a finger held on the slide opens the same menu (S-M1, SL-7) once it lifts, where it was held: the press has
       already picked what is under it. The browser's long-press menu (and the editor's, which a right-click opens) is not
       the one here, and the mouse events a browser makes of the lift do not press the entry under the finger. No field takes
       the caret, so no keyboard comes up. */
    if (phone) {
      let timer = 0, heldAt = null, liftAt = 0;
      document.addEventListener("pointerdown", (e) => {
        // Any press ends a hold in the making: a second finger is a pinch, not a hold.
        clearTimeout(timer); heldAt = null;
        if (e.pointerType !== "touch" || !e.isPrimary || !(e.target instanceof Element) || mine(e.target) || !e.target.closest(".stage-wrap")
          || e.target.closest("input, textarea, [contenteditable='true']")) return;
        const at = { x: e.clientX, y: e.clientY };
        timer = setTimeout(() => { heldAt = at; navigator.vibrate?.(10); }, HOLD_MS);
        const move = (ev) => { if (!heldAt && Math.hypot(ev.clientX - at.x, ev.clientY - at.y) > HOLD_SLOP) clearTimeout(timer); };
        const lift = (ev) => {
          clearTimeout(timer);
          document.removeEventListener("pointermove", move, true); document.removeEventListener("pointerup", lift, true); document.removeEventListener("pointercancel", lift, true);
          const spot = heldAt;
          heldAt = null;
          if (spot && ev.type === "pointerup") { liftAt = Date.now(); closeCard(); void menuAt(spot.x, spot.y, { finger: true }); }
        };
        document.addEventListener("pointermove", move, true);
        document.addEventListener("pointerup", lift, true);
        document.addEventListener("pointercancel", lift, true);
      }, true);
      window.addEventListener("contextmenu", (e) => {
        if (e.target instanceof Element && e.target.closest(".stage-wrap") && !e.target.closest("input, textarea, [contenteditable='true']")) { e.preventDefault(); e.stopPropagation(); }
      }, true);
      for (const type of ["mousedown", "mouseup", "click"]) {
        document.addEventListener(type, (e) => { if (Date.now() - liftAt < 500) { e.preventDefault(); e.stopPropagation(); } }, true);
      }
    }
    // From the keys too (S-M1, S-Y1): the menu key or Shift+F10 opens it near what is picked, or near the top of the slide.
    document.addEventListener("keydown", (e) => {
      if (!(e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) return;
      if (pmenu || !(e.target instanceof Element) || mine(e.target) || e.target.closest("#autora-pmenu, input, textarea, select, [contenteditable='true']")) return;
      e.preventDefault(); e.stopPropagation();
      closeCard();
      const stage = document.querySelector(".stage-wrap")?.getBoundingClientRect();
      const spot = cardSpot() || (stage ? { left: stage.left + 24, bottom: stage.top + 24 } : { left: 40, bottom: 40 });
      void menuAt(spot.left, (spot.bottom ?? spot.top ?? 40) + 4);
    }, true);
  }

  function build() {
    if (document.getElementById("autora-rail") || !document.body) return;
    bar = document.createElement("nav");
    bar.id = "autora-rail";
    bar.setAttribute("aria-label", "Tools");
    document.body.appendChild(bar);
    drawBar();
    window.addEventListener("resize", refresh);
    setInterval(paint, 400);
    // Once the editor is up, read every command from the ribbon, unseen, so All tools has the lot.
    const ready = setInterval(() => {
      if (!find(["undo"])) return;
      clearInterval(ready);
      // Tell the window the editor is up, so the page skeleton it shows while this starts can go.
      try { void window.__autora.host("ready", {}).catch(() => undefined); } catch { /* no host: nothing is waiting */ }
      setTimeout(() => void scan(), 800);
    }, 500);

    /* Sheets: is a cell being edited? The editor says so in its status bar's mode word (Ready, Enter, Edit), which is still
       written while the bar is hidden; anything but the word it showed when the sheet opened means a cell editor is open.
       Read on a short timer, since the editor redraws the bar and an observer on the old one would go quiet. Kept on the body,
       not the root: a class on the root tells the editor its room changed, and this changes nothing of the sheet's room. */
    // Slides: the notes pane is put away once, when the deck is up (the editor opens with it showing); Notes in the menu brings it back.
    if (app === "slides") {
      let tries = 0;
      const notesOff = setInterval(() => {
        const btn = document.querySelector("footer.status-bar .status-notes-btn");
        if (btn) { if (btn.classList.contains("on")) btn.click(); clearInterval(notesOff); }
        else if ((tries += 1) > 240) clearInterval(notesOff);
      }, 250);
    }
    if (app === "sheets") {
      let readyWord = "";
      setInterval(() => {
        const word = (document.querySelector("footer.status-bar .status-mode")?.textContent || "").trim();
        if (!word) return;
        if (!readyWord) readyWord = word;
        const editing = word !== readyWord || !!document.activeElement?.closest?.("[data-u-comp='formula-bar']");
        if (document.body.classList.contains("autora-cell-edit") !== editing) document.body.classList.toggle("autora-cell-edit", editing);
      }, 150);
    }

    // Sheets card: position the formula bar inside the card when a cell enters edit mode.
    if (card && app === "sheets") {
      /* The bar is laid over its slot in the card, measured every frame while it shows: the card's own rows change as tools
         come and go, and a bar measured once was left behind when they did (R17b). */
      let fxFrame = 0;
      const fxFit = () => {
        fxFrame = 0;
        if (!root.classList.contains("fx-on") || !bar || bar.getAttribute("data-open") !== "1") return;
        const slot = bar.querySelector(".fx-slot");
        if (slot) {
          const sr = slot.getBoundingClientRect(), fbEl = document.querySelector("[data-u-comp='formula-bar']");
          const px = (n) => `${Math.round(n)}px`;
          if (root.style.getPropertyValue("--fx-x") !== px(sr.left)) root.style.setProperty("--fx-x", px(sr.left));
          if (root.style.getPropertyValue("--fx-y") !== px(sr.top)) root.style.setProperty("--fx-y", px(sr.top));
          if (root.style.getPropertyValue("--fx-w") !== px(sr.width)) root.style.setProperty("--fx-w", px(sr.width));
          const h = px(fbEl ? fbEl.offsetHeight : 32);
          if (root.style.getPropertyValue("--fx-h") !== h) root.style.setProperty("--fx-h", h);
        }
        fxFrame = requestAnimationFrame(fxFit);
      };
      document.addEventListener("focusin", (e) => {
        if (!bar || bar.getAttribute("data-open") !== "1") return;
        const fb = e.target && e.target.closest && e.target.closest("[data-u-comp='formula-bar']");
        if (!fb) return;
        root.classList.add("fx-on");
        if (fxFrame) cancelAnimationFrame(fxFrame);
        fxFit();
      }, true);
      document.addEventListener("focusout", (e) => {
        const fb = e.target && e.target.closest && e.target.closest("[data-u-comp='formula-bar']");
        if (!fb) return;
        setTimeout(() => {
          if (!document.activeElement?.closest?.("[data-u-comp='formula-bar']")) root.classList.remove("fx-on");
        }, 100);
      }, true);
    }
  }
  if (document.body) build();
  else document.addEventListener("DOMContentLoaded", build, { once: true });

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
