/*
 * GenOffice's Excel editor, on top of its real preload (bundled in front of this
 * file, talking to the engine through common.js's ipc). What is set here is only
 * where Autora is the host rather than Electron: the theme, the AI panel, where
 * an exported PDF goes.
 */
(() => {
  "use strict";
  const { host, framed } = window.__autora;
  const api = window.desktopApi;
  if (!api) { console.error("autora: the Excel preload did not run"); return; }

  // Printing to PDF takes the cells as the grid shows them, and the grid's formulas settle a moment after the
  // workbook opens (Electron is slow enough that nobody notices). The export is held until the engine has been
  // quiet for a while after the workbook opened.
  let lastIpc = Date.now();
  let opened = false;
  let openedAt = 0;
  const invoke = window.__autora.ipc.invoke;
  window.__autora.ipc.invoke = (channel, ...args) => {
    lastIpc = Date.now();
    if (channel === "workbook:select") { opened = true; openedAt = Date.now(); }
    return invoke(channel, ...args).finally(() => { lastIpc = Date.now(); });
  };
  const consumeHeadlessExport = api.consumeHeadlessExport;

  // What is typed into a cell goes through a hidden, empty field. A browser that lays the page out while it is out of sight (the workbook
  // is off to the side of the canvas) gives that field no height, and a field with no height gets no caret: every key was lost.
  const field = document.createElement("style");
  field.textContent = '[data-u-comp="editor"] { min-height: 1.25em; }';
  document.head.append(field);

  const over = {
    consumeHeadlessExport: async () => {
      const out = await consumeHeadlessExport();
      if (!out) return out;
      const started = Date.now();
      while ((!opened || Date.now() - lastIpc < 1000 || Date.now() - openedAt < 1700) && Date.now() - started < 120000) await new Promise((r) => setTimeout(r, 250));
      return out;
    },
    // The grid is painted from the editor's own light or dark, not from a token: it follows Autora's, live (common.js).
    getTheme: () => window.__autora.scheme(),
    onThemeChanged: (fn) => window.__autora.onScheme(fn),
    getLanguage: async () => "en",
    getAutoSaveDefault: async () => ({ on: true, updatedAt: 1 }),
    // The assistant is Autora's agent: the editor's own AI panel stays shut.
    getAiPanelPrefs: async () => ({ side: "right", fontSize: "medium", customFontSize: 14, spellcheck: true, openInNewDocs: false }),
    setAiPanelPrefs: async (patch) => ({ side: "right", fontSize: "medium", customFontSize: 14, spellcheck: true, openInNewDocs: false, ...(patch || {}) }),
    getPathForFile: () => "",
    getAiSettings: async () => ({ provider: "genspark", providers: {}, gskToolsEnabled: false }),
    aiGskStatus: async () => ({ loggedIn: false }),
    headlessExportDone: (result) => {
      window.__autoraDone = result;
      void host("done", result).catch(() => undefined);
      api.__headlessExportDone(result);
    },
  };
  api.__headlessExportDone = api.headlessExportDone;
  // In the window, Export PDF is the same as the agent's: the server draws the workbook and the PDF editor opens it.
  if (framed) {
    over.exportPdf = async () => {
      try { await host("export-pdf", {}); return { canceled: false, path: "/autora/workbook.pdf" }; }
      catch (e) { throw new Error(String((e && e.message) || e)); }
    };
  }
  // What the editor asks of a desktop: printing (the sheet laid out as pages already), a file out, a cell's link.
  const hands = window.__autoraHands;
  if (hands) {
    // The commands of a desktop's menu bar: the editor listens for them, and the right-click menu gives them (rail.js).
    const menu = new Set(), engineSays = api.onMenuAction;
    // The engine speaks to them too: a workbook changed by Autora, or on another page, is opened again by its "open".
    over.onMenuAction = (fn) => { const off = engineSays(fn); menu.add(fn); return () => { off(); menu.delete(fn); }; };
    window.__autoraMenu = (action) => { for (const fn of menu) fn(action); };
    over.printWorkbook = async (job) => {
      // Tabloid is the one size CSS has no name for.
      const paper = job.pageSize === "Tabloid" ? (job.landscape ? "17in 11in" : "11in 17in")
        : typeof job.pageSize === "string" ? `${job.pageSize} ${job.landscape ? "landscape" : "portrait"}`
        : (job.landscape ? [job.pageSize.height, job.pageSize.width] : [job.pageSize.width, job.pageSize.height]).map((n) => `${n}in`).join(" ");
      const m = job.margins;
      await hands.print(job.html, `@page { size: ${paper}; margin: ${m.top}in ${m.right}in ${m.bottom}in ${m.left}in; } body { zoom: ${job.scale}; print-color-adjust: exact; -webkit-print-color-adjust: exact; }`);
      return { ok: true };
    };
    over.exportCsv = async (job) => {
      // With the mark that has Excel read it as what it is, accents and all. One sheet of several goes by its own name too.
      await hands.give([{ name: `{name}${job.activeSheetName ? ` - ${job.activeSheetName}` : ""}.csv`, blob: new Blob(["\ufeff", job.content], { type: "text/csv" }) }]);
      return { canceled: false, path: job.fileName };
    };
    over.openExternal = async (url) => { await host("link", { url }); };
    if (hands.canRead) {
      /* Rows copied from another program come as plain text. Ctrl+V reads them as cells and the editor's other ways of pasting as the
         words of one cell, so they are given the table that Ctrl+V makes of them. */
      const clip = navigator.clipboard, read = clip.read;
      const plain = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const asCells = async (item) => {
        if (item.types.includes("text/html") || !item.types.includes("text/plain")) return item;
        const text = (await (await item.getType("text/plain")).text()).replace(/\r?\n$/, "");
        if (!/[\n\t]/.test(text)) return item;
        const table = `<table>${text.split(/\r?\n/).map((row) => `<tr>${row.split("\t").map((cell) => `<td>${plain(cell)}</td>`).join("")}</tr>`).join("")}</table>`;
        return { types: ["text/html", ...item.types], getType: async (type) => (type === "text/html" ? new Blob([table], { type }) : item.getType(type)) };
      };
      clip.read = async () => Promise.all((await read()).map(asCells));
      /* Paste in the menu is Ctrl+V: the clipboard is handed to the grid as that key hands it. The editor's own command put a picture
         where the workbook does not save it. */
      window.__autoraPaste = async () => {
        const data = new DataTransfer();
        try {
          for (const item of await clip.read()) for (const type of item.types) {
            const blob = await item.getType(type);
            if (type.startsWith("image/")) data.items.add(new File([blob], `picture.${type.slice(6)}`, { type }));
            else data.setData(type, await blob.text());
          }
        } catch { return; /* the person has been told (hands.js) */ }
        // The grid types and pastes through an editor of its own that nobody sees; the formula bar has one too.
        const at = document.activeElement;
        const grid = at && at.matches("[data-u-comp='editor']") ? at : document.getElementById("__editor___INTERNAL_EDITOR__DOCS_NORMAL");
        if (!grid) return;
        grid.focus({ preventScroll: true }); // the menu had it, and the grid takes a paste only while it has the keys
        grid.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      };
    }
  }
  for (const [k, v] of Object.entries(over)) api[k] = v;

  // ---- the Autora look: this app's own shades -----------------------------------------
  // The chrome tokens every editor shares are re-pointed once, in common.js; what is here is
  // what only the workbook editor has -- the --sheets-* chrome shades and shadows its
  // statusbar, menus, toasts and focus rings are drawn from. The tokens the grid itself is
  // painted with (--sheets-paper, --excel-green, --sheets-chart-*, --sheets-shape-*) are left
  // alone: they sit on the paper-like grid and are the workbook's own colours, not the
  // interface's.
  window.__autora.addStyle("autora-sheets", `
:root, :root[data-theme='light'], :root[data-theme='dark'] {
  /* Autora's accent in place of Excel's green, and Autora's steps for the greys */
  --surface-hover: var(--autora-s2, #151824) !important;
  --ribbon-hover: var(--autora-s2, #151824) !important;
  --ribbon-active: var(--autora-s4, #252a3b) !important;
  --focus: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.35) !important;
  --shadow-panel: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7), 0 2px 8px rgba(0, 0, 0, 0.4)) !important;
  --shadow-modal: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --sheets-error: var(--autora-danger, #fb7185) !important;
  --sheets-ai-error: var(--autora-danger, #fb7185) !important;
  --sheets-ai-error-border: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.45) !important;
  --sheets-ai-error-bg: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.12) !important;
  --sheets-notice-border: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.35) !important;
  --sheets-statusbar-bg: var(--autora-s1, #0e1016) !important;
  --sheets-statusbar-border: var(--autora-s3, #1d2130) !important;
  --sheets-statusbar-hover: rgba(var(--autora-line-rgb, 255, 255, 255), 0.05) !important;
  --sheets-zoom-slider: var(--autora-s4, #252a3b) !important;
  --sheets-focus-ring: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.45) !important;
  --sheets-shimmer-base: var(--autora-text-3, #7a8297) !important;
  --sheets-shimmer-hi: var(--autora-text, #edeff5) !important;
  --sheets-scroll-thumb: var(--autora-s4, #252a3b) !important;
  --sheets-chip-bg: var(--autora-s3, #1d2130) !important;
  --sheets-member-bg: var(--autora-s3, #1d2130) !important;
  --sheets-member-ink: var(--autora-text-2, #98a1b6) !important;
  /* the data-validation prompt is chrome, not paper: Autora's surface, not Office's olive */
  --sheets-validation-prompt-bg: var(--autora-s2, #221d3a) !important;
  --sheets-validation-prompt-border: var(--autora-s4, #3b3560) !important;
  --sheets-validation-prompt-ink: var(--autora-text, #edeff5) !important;
  --sheets-validation-prompt-shadow: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --sheets-toast-bg: var(--autora-s3, rgba(37, 42, 59, 0.96)) !important;
  --sheets-toast-error-bg: rgba(180, 60, 85, 0.96) !important;
  --sheets-toast-ink: var(--autora-text, #edeff5) !important;
  --sheets-toast-ok: var(--autora-live, #34d399) !important;
  --sheets-shadow-drop: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7), 0 2px 8px rgba(0, 0, 0, 0.4)) !important;
  --sheets-shadow-menu: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7), 0 2px 8px rgba(0, 0, 0, 0.4)) !important;
  --sheets-shadow-pane: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --sheets-shadow-card: var(--autora-shadow, 0 1px 3px rgba(0, 0, 0, 0.5)) !important;
  --sheets-shadow-chart: var(--autora-shadow, 0 4px 16px -4px rgba(0, 0, 0, 0.5)) !important;
  --sheets-shadow-copilot: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --sheets-shadow-badge: var(--autora-shadow, 0 4px 16px -4px rgba(0, 0, 0, 0.5)) !important;
  --sheets-shadow-slicer: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --sheets-shadow-toast: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --sheets-shadow-composer: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
}
/* The pencil on every chart and the × under what is picked: both are in the menu (menu-map.js, Chart, Picture and Shape), whose Delete
   presses this ×, so it is out of sight and still there. A double click opens the chart's editor as before. */
.chart-edit-button { display: none !important; }
.shape-delete-button { visibility: hidden !important; }
/* The pivot table's dialog was a tall stack of boxes: each field on a line with what is done to it beside it, and the order's controls only
   once there is an order. */
.pivot-dialog fieldset { border-width: 1px 0 0 !important; border-color: var(--autora-s3, #1d2130) !important; padding: 8px 0 4px !important; }
.pivot-dialog fieldset > legend { padding: 0 8px 0 0; }
.pivot-dialog fieldset > div > .gs-dd { flex: 1 1 110px; width: auto; }
.pivot-dialog fieldset > div > .gs-dd.pivot-dd-grow { flex: 1 1 34%; }
.pivot-dialog fieldset > div > span:not(.gs-dd) { white-space: nowrap; width: auto !important; }
.pivot-dialog fieldset > div:only-of-type > span:first-child:not(.gs-dd), .pivot-dialog fieldset > div:only-of-type > button[disabled] { display: none; }
/* On a phone a pane is the whole width: a strip of the grid beside it was no use and was pressed by mistake. */
@media (max-width: 560px) { [data-u-comp='sidebar'] { width: 100vw !important; max-width: 100vw !important; } }
`);

  window.__autora.atWork("input", "keydown", "pointerdown");
})();
