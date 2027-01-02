/*
 * GenOffice Docs' preload API (apps/docs/src/shared/ipc.ts), answered by Autora.
 * Everything the editor calls that is not listed here gets a harmless answer:
 * subscriptions return an unsubscribe that does nothing, everything else
 * resolves to null. The ones that matter are below.
 */
(() => {
  "use strict";
  const { host, onPush, framed } = window.__autora;
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  // Choosing files, handing them over, printing, the clipboard: none in a headless render.
  const hands = window.__autoraHands;
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  /** A picture out of the address that holds it, or null. */
  const blobOf = (src) => { const m = /^data:(image\/[\w.+-]+);base64,(.+)$/.exec(String(src)); return m ? new Blob([window.__autora.unb64(m[2])], { type: m[1] }) : null; };
  /** The same picture as PNG, the one kind every clipboard takes. */
  const pngOf = async (blob) => {
    if (blob.type === "image/png") return blob;
    const from = await createImageBitmap(blob);
    const to = Object.assign(document.createElement("canvas"), { width: from.width, height: from.height });
    to.getContext("2d").drawImage(from, 0, 0);
    return new Promise((resolve, reject) => to.toBlob((png) => (png ? resolve(png) : reject(new Error("not a picture"))), "image/png"));
  };

  /** The document the host has for this window, as the editor's "opened" result. */
  const opened = (m) => {
    const blob = new Blob([m.bytes], { type: DOCX });
    return { path: m.path || `/autora/${m.name}`, name: m.name, dataUrl: URL.createObjectURL(blob), hash: m.hash || "autora" };
  };

  const openHandlers = new Set();
  onPush("load", (m) => {
    if (!m || !m.bytes) return;
    const result = opened(m);
    for (const fn of openHandlers) fn(result);
  });

  const saved = async (name, data) => {
    try {
      await host("save", { name, bytes: data });
      return { ok: true, path: `/autora/${name}` };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  };

  const explicit = {
    // ---- how it looks and speaks
    getLanguage: async () => "en",
    getSystemLocale: async () => "en-US",
    // The editor's theme is its paper and nothing else here: everything around the page is drawn from Autora's tokens below, and its dark
    // theme paints a dark page, with the colours in the document turned round so they still read (its own Dark Mode; the file keeps them).
    // So it is told whether pages are dark (common.js), live: they are while Autora is, unless the person says otherwise with Dark pages.
    getTheme: () => window.__autora.pages.known().then((dark) => (dark ? "dark" : "light")),
    onThemeChanged: (fn) => window.__autora.pages.onChange((dark) => fn(dark ? "dark" : "light")),
    getAutoSaveDefault: async () => ({ on: true, updatedAt: 1 }),
    // Autora's agent is the assistant: the editor's own AI panel stays shut.
    getAiPanelPrefs: async () => ({ side: "right", fontSize: "medium", customFontSize: 14, spellcheck: true, openInNewDocs: false }),
    setAiPanelPrefs: async (patch) => ({ side: "right", fontSize: "medium", customFontSize: 14, spellcheck: true, openInNewDocs: false, ...(patch || {}) }),
    getAiSettings: async () => ({ providers: [], active: null }),

    // ---- the document
    consumePendingOpenDocx: async () => {
      const m = window.__autoraDoc || (await host("open", {}));
      return m && m.bytes ? opened(m) : null;
    },
    consumeNewBlankDoc: async () => false,
    consumeAiDocContent: async () => null,
    consumeHeadlessExport: async () => window.__autoraHeadless ?? null,
    headlessExportDone: (result) => { window.__autoraDone = result; void host("done", result).catch(() => undefined); },
    // Compare with a file…: the other document, chosen on the person's device.
    openDocx: async () => {
      const file = hands && (await hands.choose({ accept: ".docx" }))[0];
      return file ? opened({ bytes: await file.arrayBuffer(), name: file.name }) : null;
    },
    openDocxPath: async () => null,
    confirmDocumentReplace: async () => true,
    onOpenDocx: (fn) => { openHandlers.add(fn); return () => openHandlers.delete(fn); },
    saveDocx: (path, data) => saved(String(path || "").split("/").pop() || "document.docx", data),
    saveDocxAs: (name, data) => saved(name, data),
    saveDocxNew: (name, data) => saved(name, data),
    saveDocxTo: async (path, data) => ({ ...(await saved(String(path).split("/").pop() || "document.docx", data)), path }),
    writeRecoveryCopy: async () => ({ ok: true }),
    setDocPassword: async () => ({ ok: true }),
    docPasswordIntentRevision: async () => 0,
    discardDocPasswordIntents: async () => ({ ok: true }),
    getRecentFiles: async () => [],
    listDocsTabs: async () => [],
    fontMetrics: async () => null,
    getPathForFile: () => "",

    // ---- pictures the person brings in, takes out, copies
    pickImage: async () => {
      const file = hands && (await hands.choose({ accept: "image/png,image/jpeg,image/gif" }))[0];
      if (!file) return null;
      const mime = file.type === "image/jpeg" || file.type === "image/gif" ? file.type : "image/png";
      return { base64: window.__autora.b64(await file.arrayBuffer()), mime, name: file.name };
    },
    saveImageAs: async (src) => {
      const blob = hands && blobOf(src);
      if (!blob) return { ok: false };
      await hands.give([{ name: `picture.${blob.type.split("/")[1].replace("jpeg", "jpg").replace("svg+xml", "svg")}`, blob }]);
      return { ok: true };
    },
    /* A picture copied goes out as a picture (a clipboard takes PNG only) and as the HTML the editor's own paste reads its size
       and place from. Where a page has no clipboard, this answers nothing at once and the editor copies its own way. */
    copyImageToClipboard: (src, meta) => {
      const blob = hands && hands.canRead && blobOf(src);
      if (!blob) return undefined;
      const at = (() => { try { return JSON.parse(meta); } catch { return {}; } })();
      const size = ["width", "height"].map((k) => (Number(at[k]) > 0 ? ` ${k}="${Math.round(at[k])}"` : "")).join("");
      const html = `<img src="${src}"${size}${typeof meta === "string" && meta.length <= 2048 ? ` data-image-meta="${esc(meta)}"` : ""}>`;
      return pngOf(blob).then((png) => navigator.clipboard.write([new ClipboardItem({ "image/png": png, "text/html": new Blob([html], { type: "text/html" }) })]))
        .then(() => true, () => false);
    },

    // ---- pages out. Printing is the browser's: the sheets of the page preview, each a page of paper their own size.
    print: async () => {
      const sheet = hands && document.querySelector(".pv-page:not(.pv-print-skip)");
      if (!sheet) return { ok: false };
      const paper = document.createElement("style");
      const side = (name, or) => (parseFloat(getComputedStyle(sheet).getPropertyValue(name)) || or) / 96;
      paper.textContent = `@page { size: ${side("--pv-page-w", sheet.offsetWidth)}in ${side("--pv-page-h", sheet.offsetHeight)}in; margin: 0; }`;
      document.head.append(paper);
      document.querySelector(".pagination-preview")?.style.setProperty("--pv-print-zoom", "1");
      const over = new Promise((resolve) => { window.addEventListener("afterprint", resolve, { once: true }); setTimeout(resolve, 1500); });
      window.print();
      await over;
      paper.remove();
      return { ok: true };
    },
    exportPdf: async (name, w, h, outPath, scale) => {
      try {
        // In the window the server draws it, the same pages office_pdf makes, and opens it in the PDF editor.
        if (framed) { await host("export-pdf", {}); return { ok: true, path: `/autora/${String(name || "document").replace(/\.docx$/i, "")}.pdf` }; }
        await host("pdf", { w, h, scale });
        return { ok: true, path: outPath || `/autora/${String(name || "document").replace(/\.docx$/i, "")}.pdf` };
      } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    },
    printPdfBuffer: async (w, h, scale) => {
      try { const r = await host("pdf-part", { w, h, scale }); return { ok: true, base64: r.base64 }; }
      catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    },
    saveMergedPdf: async (name, parts, outPath) => {
      try { await host("pdf-merge", { parts }); return { ok: true, path: outPath || `/autora/${name}` }; }
      catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    },
    pickExportImagesTarget: async () => null,
    exportHtml: async (name, html) => {
      try { await host("html", { name, html }); return { ok: true, path: `/autora/${name}` }; }
      catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    },
  };

  // ---- the Autora look: this app's own shades -----------------------------------------
  // The chrome tokens every editor shares are re-pointed once, in common.js; what is here is
  // what only the Word editor has -- the --docs-* shades its ribbon, ruler, statusbar, print
  // view and menus are drawn from, and the Word-blue family the ribbon accents it with. The
  // --docs-paper-* family is deliberately untouched: that is the document's own paper, ink and
  // markup, which only Dark pages changes (S-W1a; office/patches/0014).
  window.__autora.addStyle("autora-docs", `
:root, :root[data-theme='light'], :root[data-theme='dark'] {
  /* Word's blue is Autora's accent, in the ribbon and everywhere it leads */
  --word-blue: var(--autora-accent, #6e5bff) !important;
  --word-blue-dark: var(--autora-accent-deep, #5a48e8) !important;
  --word-heading: var(--autora-accent-light, #a99cff) !important;
  --docs-heading-3: var(--autora-accent-light, #a99cff) !important;
  --docs-accent-ghost: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.18) !important;
  --docs-brand-ghost: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.14) !important;
  --docs-brand-ghost-weak: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.10) !important;
  --docs-brand-ring: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.45) !important;
  --docs-input-focus: var(--autora-accent, #6e5bff) !important;
  --docs-input-ring: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.20) !important;
  --docs-focus-ring: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.45) !important;
  --docs-focus-ring-blue: rgba(var(--autora-accent-2-rgb, 34, 211, 238), 0.40) !important;
  --docs-error-ring: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.20) !important;
  /* Autora's semantic colours, so an error or a saved badge reads the same here as anywhere */
  --docs-ins-ink: var(--autora-live, #34d399) !important;
  --docs-ins-bg: rgba(var(--autora-live-rgb, 52, 211, 153), 0.10) !important;
  --docs-del-ink: var(--autora-danger, #fb7185) !important;
  --docs-del-bg: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.10) !important;
  --docs-ai-error: var(--autora-danger, #fb7185) !important;
  --docs-ai-error-border: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.45) !important;
  --docs-ai-error-bg: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.12) !important;
  --docs-ok-ink: var(--autora-live, #34d399) !important;
  --docs-ok-bg: rgba(var(--autora-live-rgb, 52, 211, 153), 0.12) !important;
  --docs-ok-border: rgba(var(--autora-live-rgb, 52, 211, 153), 0.30) !important;
  --docs-ok-dot: var(--autora-live, #34d399) !important;
  /* surfaces and lines, in Autora's steps */
  --docs-chip-bg: var(--autora-s3, #1d2130) !important;
  --docs-copilot-bg-a: var(--autora-s2, #221d3a) !important;
  --docs-copilot-bg-b: var(--autora-s1, #1a1d33) !important;
  --docs-swatch-outline: rgba(var(--autora-line-rgb, 255, 255, 255), 0.25) !important;
  --docs-swatch-outline-strong: rgba(var(--autora-line-rgb, 255, 255, 255), 0.35) !important;
  --docs-swatch-border: var(--autora-s4, #252a3b) !important;
  --docs-scroll-thumb: var(--autora-s4, #252a3b) !important;
  --docs-tooltip-bg: var(--autora-s4, #252a3b) !important;
  --docs-tooltip-ink: var(--autora-text, #edeff5) !important;
  --docs-shimmer-base: var(--autora-text-3, #7a8297) !important;
  --docs-shimmer-hi: var(--autora-text, #edeff5) !important;
  --docs-statusbar-bg: var(--autora-s1, #0e1016) !important;
  --docs-statusbar-border: var(--autora-s3, #1d2130) !important;
  --docs-statusbar-hover: rgba(var(--autora-line-rgb, 255, 255, 255), 0.05) !important;
  --docs-zoom-slider: var(--autora-s4, #252a3b) !important;
  --docs-ruler-bg: var(--autora-s2, #151824) !important;
  --docs-ruler-tick: var(--autora-text-3, #7a8297) !important;
  --docs-ruler-border: var(--autora-s3, #1d2130) !important;
  --docs-ruler-ink: var(--autora-text-2, #98a1b6) !important;
  --docs-ruler-btn-bg: var(--autora-s3, #1d2130) !important;
  --docs-ruler-btn-hover: var(--autora-s4, #252a3b) !important;
  --docs-ruler-btn-border: var(--autora-s4, #252a3b) !important;
  --docs-ruler-btn-ink: var(--autora-text, #edeff5) !important;
  --docs-ruler-tab-guide: var(--autora-text-3, #7a8297) !important;
  --docs-ruler-zone: rgba(var(--autora-line-rgb, 255, 255, 255), 0.10) !important;
  --docs-tstyle-border: var(--autora-s4, #252a3b) !important;
  --docs-tstyle-header: var(--autora-text-2, #98a1b6) !important;
  --docs-tstyle-row: var(--autora-s3, #1d2130) !important;
  --docs-gap-cut: var(--autora-text-3, #7a8297) !important;
  --docs-pv-canvas: var(--autora-bg, #08090d) !important;
  --docs-overlay: var(--autora-scrim, rgba(6, 7, 10, 0.66)) !important;
  /* one shadow scale and one easing, the same as the rest of Autora */
  --docs-page-shadow: var(--autora-shadow, 0 1px 3px rgba(0, 0, 0, 0.6), 0 4px 16px rgba(0, 0, 0, 0.4)) !important;
  --docs-gap-inset: inset 0 8px 8px -8px rgba(0, 0, 0, 0.65), inset 0 -3px 3px -3px rgba(0, 0, 0, 0.4) !important;
  --docs-shadow-menu: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7), 0 2px 8px rgba(0, 0, 0, 0.4)) !important;
  --docs-shadow-ctx: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7), 0 2px 8px rgba(0, 0, 0, 0.4)) !important;
  --docs-shadow-modal: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --docs-shadow-modal-gs: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --docs-shadow-chip: var(--autora-shadow, 0 4px 16px -4px rgba(0, 0, 0, 0.5)) !important;
  --docs-shadow-badge: var(--autora-shadow, 0 4px 16px -4px rgba(0, 0, 0, 0.5)) !important;
  --docs-shadow-badge-strong: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --docs-shadow-tooltip: var(--autora-shadow, 0 4px 16px -4px rgba(0, 0, 0, 0.5)) !important;
  --docs-shadow-composer: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --docs-shadow-toast: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --shadow-modal: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
}
  /* The page is a sheet in Autora's own room, white or dark as Autora is (S-W1a), on every screen: the editor supplies the sheet
     and its margins, and the room around it is Autora's background, so the sheet has an edge you can see. */
  html.autora-rail-ui, html.autora-rail-ui body { --canvas: var(--autora-bg, #08090d) !important; background: var(--autora-bg, #08090d) !important; }
  html.autora-rail-ui .editor-scroll { background: var(--autora-bg, #08090d) !important; }
  html.autora-rail-ui .doc-page {
    background: var(--page-bg, var(--docs-paper, #fff)) !important; /* the page's own colour, or paper, or Dark pages' */
    box-shadow: var(--autora-shadow, 0 1px 3px rgba(0, 0, 0, 0.55), 0 10px 30px -8px rgba(0, 0, 0, 0.5)), 0 0 0 1px rgba(0, 0, 0, 0.12) !important;
  }
  /* The phone's zoom. The editor's own zoom lives in the status bar, which these windows hide at phone width, so a phone had none at
     all and the page sat at about 40% (test drive 2026-11-29). Small, and at the foot, out of the way of the words. */
  #autora-docs-zoom { position: fixed; right: 8px; bottom: 12px; z-index: 60; display: flex; align-items: center; gap: 2px; padding: 3px;
    border-radius: 999px; background: var(--autora-s1, rgba(14,16,22,.92)); border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .14); box-shadow: var(--autora-shadow-lg, 0 10px 24px -10px #000);
    font-family: inherit; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); transition: opacity .16s ease, visibility .16s; }
  /* There while a finger moves the page or zooms it, and for a moment after: at rest nothing stands over the words. */
  #autora-docs-zoom:not(.is-near, :has(:focus-visible)) { opacity: 0; visibility: hidden; }
  /* A fingertip, even after the board has scaled this window down to fit (it is drawn at about 0.85): 44 by 40 here is about 37 by 34 on the screen. It used to be 28 by 26. */
  #autora-docs-zoom button { min-width: 44px; height: 40px; padding: 0 8px; border: 0; border-radius: 999px; background: none; color: var(--autora-text, #edeff5);
    font: inherit; font-size: 13px; line-height: 1; cursor: pointer; touch-action: manipulation; }
  #autora-docs-zoom button:hover, #autora-docs-zoom button:focus-visible { background: rgba(var(--autora-line-rgb, 255, 255, 255), .1); outline: none; }
  #autora-docs-zoom .z-fit { min-width: 56px; color: var(--autora-text-2, #98a1b6); font-variant-numeric: tabular-nums; }
  /* ---- the Autora look ends here ---- */
`);

  /* ---- Zoom. The editor's own, everywhere: it opens a document with its page as wide as the piece and keeps it so until the person
     zooms (office/patches/0007). Ctrl with the wheel and a pinch are taken here, Ctrl+=, Ctrl+- and Ctrl+0 come from rail.js, and a
     phone also has a small pill. All of them move the editor's zoom, through the slider in its hidden status bar. CSS zoom is never
     set on the page behind the editor's back: it lays its pages out by measuring each block and dividing by the zoom it knows, so at
     a zoom it did not know it broke the text into pages at random (Brian, 2026-12-12).

     A pinch (two fingers, or a trackpad's, or Ctrl with the wheel) is smooth on a phone and a desktop alike (Brian, 2026-12-14:
     "it does it in 10% increments"): while the fingers move, the page is only scaled as a picture (a transform, no layout), so
     it follows them every frame at any size; when they lift, the editor is handed that exact zoom once and lays the pages out
     for it, and the point that was under the fingers is put back under them. Laying the pages out on every step of a pinch,
     in tens, was what made it jump. */
  (() => {
    /* + and − move through these; a pinch, or the fit, may land anywhere between them. */
    const STEPS = [0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5, 1.8, 2, 2.5, 3];
    const MIN = 0.25, MAX = 3;
    const KEY = "autora-docs-zoom";
    let phone = false;
    try { phone = new URLSearchParams(location.search).get("phone") === "1"; } catch { /* the desktop editor */ }
    const clampZ = (z) => Math.max(MIN, Math.min(MAX, z));

    /** The editor's own zoom control: the slider in its (hidden) status bar. */
    const slider = () => document.querySelector("footer.status-bar input.zoom-slider");
    const scrollEl = () => document.querySelector(".editor-scroll");
    /** The zoom the editor is at now, as a fraction; null before it has drawn its bar. */
    const editorZoom = () => { const el = slider(); const v = el ? Number(el.value) : NaN; return v > 0 ? v / 100 : null; };
    /** Hands a zoom to the editor the way its own slider does, so it lays the pages out knowing it. The slider moves in tens
        (step 10) and would round a pinch's 137% to 140%: its step is opened up first, which React leaves alone after (it only
        writes a prop that changed), so any zoom goes through. */
    const tell = (z, force = false) => {
      const el = slider();
      if (!el) return false;
      if (el.step !== "any") el.step = "any";
      const want = String(Math.round(z * 1000) / 10);
      if (el.value === want && !force) return true;
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (set) set.call(el, want); else el.value = want;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    };
    /** Fitted to the piece, until the person zooms; the editor does the fitting, at its own menu's "page width". */
    let auto = true;
    let command = () => undefined;
    explicit.onMenuCommand = (fn) => { command = fn; return () => { if (command === fn) command = () => undefined; }; };
    /** A phone remembers the zoom the person chose, for the next document too, until they press Fit. */
    const keep = (z) => { if (!phone) return; try { if (z) localStorage.setItem(KEY, String(z)); else localStorage.removeItem(KEY); } catch { /* this visit only */ } };
    const fit = () => { auto = true; keep(null); command("zoom-page-width"); };
    /** One step in or out from where it is now (a pinched or fitted zoom need not be one of the steps). */
    const step = (d) => {
      const now = editorZoom() ?? 1;
      const next = d > 0 ? STEPS.find((s) => s > now + 0.004) : [...STEPS].reverse().find((s) => s < now - 0.004);
      if (next === undefined) return;
      auto = false; keep(next);
      tell(next);
    };
    /** The person's zoom, and where they were, put back after the editor opened a document: on opening it fits any zoom wider than the
        page back to the page's width, and it goes on settling for a moment. */
    const hold = (want, at) => {
      const waits = [60, 150, 300, 600, 1000, 1600, 2500];
      let i = 0;
      const again = () => {
        const now = editorZoom();
        if (!gesture && !auto && now && Math.abs(now - want) > 0.004) {
          tell(want, true);
          if (at) requestAnimationFrame(() => { const el = scrollEl(); if (el) { el.scrollLeft = at.left; el.scrollTop = at.top; } });
        }
        if (i < waits.length) window.setTimeout(again, waits[i++]);
      };
      again();
    };
    window.__autoraZoom = { step, fit };
    window.__autoraMenu = (cmd) => command(cmd);
    window.__autoraSpell = spelling;

    // ---- the phone's pill
    let label = null, near = 0;
    const wake = () => {
      const pill = label?.parentElement;
      if (!pill) return;
      pill.classList.add("is-near");
      window.clearTimeout(near);
      near = window.setTimeout(() => pill.classList.remove("is-near"), 2500);
    };
    document.addEventListener("touchmove", (e) => { if (e.target instanceof Element && e.target.closest(".editor-scroll, #autora-docs-zoom")) wake(); }, { capture: true, passive: true });
    const show = (z) => { if (label && z) label.textContent = `${Math.round(z * 100)}%`; };
    const make = () => {
      const mk = (text, ariaLabel, fn) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = text;
        b.setAttribute("aria-label", ariaLabel);
        b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); fn(); wake(); });
        return b;
      };
      const pill = document.createElement("div");
      pill.id = "autora-docs-zoom";
      pill.setAttribute("role", "group");
      pill.setAttribute("aria-label", "Page zoom");
      label = mk("100%", "Fit the page to the screen", fit);
      label.className = "z-fit";
      pill.append(mk("−", "Zoom out", () => step(-1)), label, mk("+", "Zoom in", () => step(1)));
      document.body.appendChild(pill);
      // It says the editor's zoom, whatever moved it: the fit following a turned phone, a pinch, or a step.
      setInterval(() => { if (!gesture) show(editorZoom()); }, 200);
    };

    // ---- a smooth pinch: scaled as a picture while it moves, laid out once at the end
    /** The gesture under way: where it started (client pixels), the zoom then, and the scale and offset drawn now. */
    let gesture = null;
    /** The board may draw this window scaled down: client pixels over the scroll area's own. */
    const scaleOf = (el) => { const r = el.getBoundingClientRect(); return el.offsetWidth ? r.width / el.offsetWidth : 1; };
    const begin = (cx, cy) => {
      const el = scrollEl();
      const page = el && el.querySelector(".doc-zoom, .doc-page");
      const z0 = editorZoom();
      if (!el || !page || !z0) return null;
      const k = scaleOf(el) || 1;
      const er = el.getBoundingClientRect(), pr = page.getBoundingClientRect();
      gesture = {
        el, k, z0, r: 1, sx: cx, sy: cy, nx: cx, ny: cy,
        // The point of the document under the fingers, in the document's own pixels (zoom 1).
        docX: (cx - pr.left) / (k * z0), docY: (cy - pr.top) / (k * z0),
        // Where the scaling turns, in the scroll area's own box (a transform turns about the box, not what is scrolled in it).
        ox: (cx - er.left) / k, oy: (cy - er.top) / k,
        timer: 0,
      };
      el.style.transformOrigin = `${gesture.ox}px ${gesture.oy}px`;
      el.style.willChange = "transform";
      return gesture;
    };
    /** Draw the gesture as it is now: scaled about where it started, and moved with the fingers. */
    const draw = (animate) => {
      const g = gesture;
      if (!g) return;
      const dx = (g.nx - g.sx) / g.k, dy = (g.ny - g.sy) / g.k;
      g.el.style.transition = animate ? "transform 90ms ease-out" : "none";
      g.el.style.transform = `translate(${dx}px, ${dy}px) scale(${g.r})`;
      show(g.z0 * g.r);
    };
    /** The fingers lifted: the editor takes the zoom drawn, and the point under them is put back under them. */
    const finish = () => {
      const g = gesture;
      if (!g) return;
      window.clearTimeout(g.timer);
      const z = clampZ(g.z0 * g.r);
      requestAnimationFrame(() => {
        auto = false; keep(z);
        tell(z, true);
        // React draws the new zoom in a microtask of that event; this runs after it, before the screen is painted.
        queueMicrotask(() => queueMicrotask(() => {
          const { el } = g;
          el.style.transition = "none";
          el.style.transform = "";
          el.style.transformOrigin = "";
          el.style.willChange = "";
          const page = el.querySelector(".doc-zoom, .doc-page");
          const zNow = editorZoom() ?? z;
          if (page) {
            const pr = page.getBoundingClientRect();
            el.scrollLeft += (pr.left + g.docX * g.k * zNow - g.nx) / g.k;
            el.scrollTop += (pr.top + g.docY * g.k * zNow - g.ny) / g.k;
          }
          gesture = null;
        }));
      });
    };

    // Two fingers on a touch screen.
    const fingers = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1 });
    let pinchFrom = 0;
    document.addEventListener("touchstart", (e) => {
      const el = scrollEl();
      if (e.touches.length !== 2 || !el || !(e.target instanceof Element) || !el.contains(e.target)) return;
      const f = fingers(e.touches);
      if (gesture) { window.clearTimeout(gesture.timer); gesture = null; }
      if (begin(f.x, f.y)) pinchFrom = f.d;
    }, { capture: true, passive: true });
    document.addEventListener("touchmove", (e) => {
      if (!gesture || !pinchFrom || e.touches.length !== 2) return;
      e.preventDefault();
      const f = fingers(e.touches);
      gesture.r = clampZ(gesture.z0 * (f.d / pinchFrom)) / gesture.z0;
      gesture.nx = f.x; gesture.ny = f.y;
      draw(false);
    }, { capture: true, passive: false });
    const lift = (e) => { if (pinchFrom && gesture && e.touches.length < 2) { pinchFrom = 0; finish(); } };
    document.addEventListener("touchend", lift, true);
    document.addEventListener("touchcancel", lift, true);

    /* Ctrl (or ⌘) with the wheel, and a trackpad's pinch, which the browser sends as the same: taken before the editor's own
       handler, which laid the pages out again on every event and stepped a mouse's notch in tens with nothing in between. A
       trackpad's pinch follows the fingers; a mouse's notch glides by a tenth. The editor takes the zoom when the wheel rests. */
    window.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      if (!(e.target instanceof Element) || !e.target.closest(".editor-scroll")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.deltaY) return;
      if (!gesture && !begin(e.clientX, e.clientY)) return;
      const g = gesture;
      const smooth = e.deltaMode === 0 && Math.abs(e.deltaY) < 50;
      const factor = smooth ? Math.exp(-e.deltaY * 0.01) : (e.deltaY > 0 ? 1 / 1.1 : 1.1);
      g.r = clampZ(g.z0 * g.r * factor) / g.z0;
      draw(!smooth);
      window.clearTimeout(g.timer);
      g.timer = window.setTimeout(finish, 220);
    }, { capture: true, passive: false });

    /* When Autora changes the document, the editor opens it again: the zoom the person chose was lost after every change (Brian,
       2026-12-14). One still fitted is fitted again by the editor itself, since the new page may be another size. */
    onPush("load", () => {
      const el = scrollEl(), want = editorZoom();
      if (!auto && want) hold(want, el ? { left: el.scrollLeft, top: el.scrollTop } : null);
    });

    /* This shim runs in the page's <head>, before <body> exists, so nothing here may touch the body at load. This block used to
       build its pill there: on a phone (?phone=1) that threw on a null body, which took the whole preload API down with it
       (window.desktop was never set), and the editor opened as a black screen with no page and no caret (test drive 2026-11-30).
       The pill is now built once the document has a body, and the whole of it is tried: a zoom control is a nicety that must
       never be able to cost the person their document. */
    const boot = () => {
      try {
        const css = document.createElement("style");
        css.textContent = ".editor-scroll { touch-action: pan-x pan-y; }";
        document.head.appendChild(css);
        if (!phone) return;
        make();
        const kept = Number(localStorage.getItem(KEY));
        if (!(kept >= MIN && kept <= MAX)) return;
        const t = setInterval(() => { if (!scrollEl()?.querySelector(".doc-page") || !slider()) return; clearInterval(t); auto = false; hold(kept, null); }, 200);
        setTimeout(() => clearInterval(t), 30000);
      } catch { /* no zoom, and the editor still works */ }
    };
    if (document.body) boot();
    else document.addEventListener("DOMContentLoaded", boot, { once: true });
  })();

  /* What a misspelt word was meant to be, for the top of the menu (rail.js). The browser underlines it and keeps its own suggestions to
     the menu this one takes the place of, so Autora is asked (server/spell.ts). `spot` is where the press was; without one, the caret.
     The word is changed through the editor, so its look, Undo and tracked changes are as for a word typed. */
  async function spelling(spot) {
    const view = document.querySelector(".ProseMirror[contenteditable='true']")?.editor?.view;
    if (!view) return [];
    const at = spot ? view.posAtCoords({ left: spot.x, top: spot.y })?.pos : view.state.selection.from;
    const $at = at === undefined ? null : view.state.doc.resolve(at);
    if (!$at || !$at.parent.isTextblock) return [];
    const text = $at.parent.textBetween(0, $at.parent.content.size, undefined, "\ufffc"), i = at - $at.start();
    const a = /[\p{L}'’-]*$/u.exec(text.slice(0, i))[0].length, b = /^[\p{L}'’-]*/u.exec(text.slice(i))[0].length;
    const word = text.slice(i - a, i + b), from = at - a, to = at + b;
    // Words picked on purpose are about more than the one under the pointer.
    const { from: f, to: t } = view.state.selection;
    if (word.length < 3 || (t > f && (f < from || t > to))) return [];
    const said = await host("spell", { word, near: text.slice(Math.max(0, i - 300), i + 300) }).catch(() => null);
    return (said?.suggestions || []).map((right) => ({ word, right, act: () => {
      const now = view.state.doc.textBetween(from, Math.min(to, view.state.doc.content.size), undefined, "\ufffc");
      if (now === word) view.dispatch(view.state.tr.insertText(right, from, to));
    } }));
  }

  // The name of each equation in the gallery is written on it: the same words again in a tip over its neighbour say nothing.
  document.addEventListener("pointerover", (e) => { if (e.target instanceof Element) e.target.closest(".equation-gallery-item[data-tip]")?.removeAttribute("data-tip"); }, true);

  window.__autora.atWork("input", "keydown"); // a press alone is reading, not writing

  const answer = {
    get(target, prop) {
      if (typeof prop !== "string") return undefined;
      if (prop in target) return target[prop];
      if (/^on[A-Z]/.test(prop)) return () => () => undefined;
      return async () => null;
    },
  };
  window.desktop = new Proxy(explicit, answer);
  window.projectApi = new Proxy({}, { get: () => async () => null });
})();
