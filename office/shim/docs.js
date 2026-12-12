/*
 * GenOffice Docs' preload API (apps/docs/src/shared/ipc.ts), answered by Autora.
 * Everything the editor calls that is not listed here gets a harmless answer:
 * subscriptions return an unsubscribe that does nothing, everything else
 * resolves to null. The ones that matter are below.
 */
(() => {
  "use strict";
  const { host, onPush, framed, headless } = window.__autora;
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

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
    // Every Autora theme is dark; the editor has a dark theme of its own.
    // The document is a sheet of white paper, always: the editor's dark theme paints a dark page, so the window asks for the
    // light one and re-skins its own chrome dark below (one paper metaphor on desktop and phone, test drive 2026-11-29 finding 3).
    // A dark page is then Word's own View ▸ Dark Mode, off unless the person turns it on.
    getTheme: async () => "light",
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
    openDocx: async () => null,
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

    // ---- pictures the person brings in: chosen here, in the frame, where the click is
    pickImage: () => new Promise((resolve) => {
      if (!framed) { resolve(null); return; }
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/png,image/jpeg,image/gif";
      input.onchange = async () => {
        const file = input.files && input.files[0];
        if (!file) { resolve(null); return; }
        const mime = file.type === "image/jpeg" || file.type === "image/gif" ? file.type : "image/png";
        resolve({ base64: window.__autora.b64(await file.arrayBuffer()), mime, name: file.name });
      };
      input.addEventListener("cancel", () => resolve(null));
      input.click();
    }),

    // ---- pages out: PDF is printed by Chromium, by the host
    print: async () => ({ ok: false }),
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
  // markup, which stays the same whatever the interface does.
  window.__autora.addStyle("autora-docs", `
:root, :root[data-theme='light'], :root[data-theme='dark'] {
  /* Word's blue is Autora's violet, in the ribbon and everywhere it leads */
  --word-blue: var(--autora-accent, #6e5bff) !important;
  --word-blue-dark: var(--autora-accent-deep, #5a48e8) !important;
  --word-heading: #a99cff !important;
  --docs-heading-3: #a99cff !important;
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
  --docs-copilot-bg-a: #221d3a !important;
  --docs-copilot-bg-b: #1a1d33 !important;
  --docs-swatch-outline: rgba(255, 255, 255, 0.25) !important;
  --docs-swatch-outline-strong: rgba(255, 255, 255, 0.35) !important;
  --docs-swatch-border: var(--autora-s4, #252a3b) !important;
  --docs-scroll-thumb: var(--autora-s4, #252a3b) !important;
  --docs-tooltip-bg: var(--autora-s4, #252a3b) !important;
  --docs-tooltip-ink: var(--autora-text, #edeff5) !important;
  --docs-shimmer-base: var(--autora-text-3, #7a8297) !important;
  --docs-shimmer-hi: var(--autora-text, #edeff5) !important;
  --docs-statusbar-bg: var(--autora-s1, #0e1016) !important;
  --docs-statusbar-border: var(--autora-s3, #1d2130) !important;
  --docs-statusbar-hover: rgba(255, 255, 255, 0.05) !important;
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
  --docs-ruler-zone: rgba(255, 255, 255, 0.10) !important;
  --docs-tstyle-border: var(--autora-s4, #252a3b) !important;
  --docs-tstyle-header: var(--autora-text-2, #98a1b6) !important;
  --docs-tstyle-row: var(--autora-s3, #1d2130) !important;
  --docs-gap-cut: var(--autora-text-3, #7a8297) !important;
  --docs-pv-canvas: var(--autora-bg, #08090d) !important;
  --docs-overlay: rgba(6, 7, 10, 0.66) !important;
  /* one shadow scale and one easing, the same as the rest of Autora */
  --docs-page-shadow: 0 1px 3px rgba(0, 0, 0, 0.6), 0 4px 16px rgba(0, 0, 0, 0.4) !important;
  --docs-gap-inset: inset 0 8px 8px -8px rgba(0, 0, 0, 0.65), inset 0 -3px 3px -3px rgba(0, 0, 0, 0.4) !important;
  --docs-shadow-menu: 0 20px 48px -12px rgba(0, 0, 0, 0.7), 0 2px 8px rgba(0, 0, 0, 0.4) !important;
  --docs-shadow-ctx: 0 20px 48px -12px rgba(0, 0, 0, 0.7), 0 2px 8px rgba(0, 0, 0, 0.4) !important;
  --docs-shadow-modal: 0 20px 48px -12px rgba(0, 0, 0, 0.7) !important;
  --docs-shadow-modal-gs: 0 20px 48px -12px rgba(0, 0, 0, 0.7) !important;
  --docs-shadow-chip: 0 4px 16px -4px rgba(0, 0, 0, 0.5) !important;
  --docs-shadow-badge: 0 4px 16px -4px rgba(0, 0, 0, 0.5) !important;
  --docs-shadow-badge-strong: 0 20px 48px -12px rgba(0, 0, 0, 0.7) !important;
  --docs-shadow-tooltip: 0 4px 16px -4px rgba(0, 0, 0, 0.5) !important;
  --docs-shadow-composer: 0 20px 48px -12px rgba(0, 0, 0, 0.7) !important;
  --docs-shadow-toast: 0 20px 48px -12px rgba(0, 0, 0, 0.7) !important;
  --shadow-modal: 0 20px 48px -12px rgba(0, 0, 0, 0.7) !important;
}
  /* ONE PAPER METAPHOR. The page is a sheet of paper in an Autora-dark room, on every screen and in every theme: the editor's
     light theme supplies the white sheet and its margins, and what is left light on it (the room around the page) is pulled back
     to Autora's own dark, so the sheet has an edge you can see and the words on it are the size they print at. */
  html.autora-rail-ui, html.autora-rail-ui body { --canvas: var(--autora-bg, #08090d) !important; background: var(--autora-bg, #08090d) !important; }
  html.autora-rail-ui .editor-scroll { background: var(--autora-bg, #08090d) !important; }
  html.autora-rail-ui .doc-page {
    background: #fff !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.55), 0 10px 30px -8px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(0, 0, 0, 0.12) !important;
  }
  /* The phone's zoom. The editor's own zoom lives in the status bar, which these windows hide at phone width, so a phone had none at
     all and the page sat at about 40% (test drive 2026-11-29). Small, at the foot, over the bar -- never over the words. */
  #autora-docs-zoom { position: fixed; right: 8px; bottom: 72px; z-index: 60; display: flex; align-items: center; gap: 2px; padding: 3px;
    border-radius: 999px; background: rgba(14,16,22,.92); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 10px 24px -10px #000;
    font-family: inherit; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
  /* A fingertip, even after the board has scaled this window down to fit (it is drawn at about 0.85): 44 by 40 here is about 37 by 34 on the screen. It used to be 28 by 26. */
  #autora-docs-zoom button { min-width: 44px; height: 40px; padding: 0 8px; border: 0; border-radius: 999px; background: none; color: #edeff5;
    font: inherit; font-size: 13px; line-height: 1; cursor: pointer; touch-action: manipulation; }
  #autora-docs-zoom button:hover, #autora-docs-zoom button:focus-visible { background: rgba(255,255,255,.1); outline: none; }
  #autora-docs-zoom .z-fit { min-width: 56px; color: #98a1b6; font-variant-numeric: tabular-nums; }
  /* ---- the Autora look ends here ---- */
`);

  /* ---- Zoom. At phone width the editor's own zoom sits in a status bar these windows hide, so a phone had no zoom at all. This
     drives that same zoom from a pill and a pinch, through the hidden bar's slider. It used to set CSS zoom on the room the page
     sits in, behind the editor's back: the editor lays its pages out by measuring each block and dividing by the zoom it knows,
     so at any zoom but 100% it measured every block too tall or too short and broke the text into pages at random (Brian,
     2026-12-12). Desktop keeps the editor's own control in its status bar and gets no second one. */
  (() => {
    /* The slider moves in whole tens (step 10), so every zoom here is one. */
    const STEPS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5, 1.8, 2, 2.5, 3];
    const KEY = "autora-docs-zoom";
    let phone = false;
    try { phone = new URLSearchParams(location.search).get("phone") === "1"; } catch { /* the desktop editor */ }
    if (!phone) return;
    /** A zoom as the slider can hold it: a whole ten per cent, inside the steps. */
    const tenth = (z) => Math.round(Math.max(STEPS[0], Math.min(STEPS[STEPS.length - 1], z)) * 10) / 10;
    /* The zoom the person last chose on this device is kept. Until they choose one, the page is fitted to the width of the screen:
       on first paint and whenever the window is resized. */
    const remembered = (() => { try { const v = Number(localStorage.getItem(KEY)); return v >= STEPS[0] && v <= STEPS[STEPS.length - 1] ? tenth(v) : null; } catch { return null; } })();
    let auto = remembered === null;
    let zoom = remembered ?? 1;
    let pill = null, label = null;

    /** The editor's own zoom control: the slider in its (hidden) status bar. */
    const slider = () => document.querySelector("footer.status-bar input.zoom-slider");
    /** The zoom the editor is at now, as a fraction; null before it has drawn its bar. */
    const editorZoom = () => { const el = slider(); const v = el ? Number(el.value) : NaN; return v > 0 ? v / 100 : null; };
    /** Hands a zoom to the editor the way its own slider does, so it lays the pages out knowing it. */
    const tell = (z) => {
      const el = slider();
      if (!el) return false;
      const want = String(Math.round(z * 100));
      if (el.value === want) return true;
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (set) set.call(el, want); else el.value = want;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    };
    const save = () => { try { localStorage.setItem(KEY, String(zoom)); } catch { /* this session only */ } };
    const apply = () => {
      if (auto) fit();
      tell(zoom);
      if (label) label.textContent = `${Math.round(zoom * 100)}%`;
    };
    const step = (d) => {
      // The next step beyond the current zoom (the fitted zoom need not be one of the steps).
      const next = d > 0 ? STEPS.find((s) => s > zoom + 1e-6) : [...STEPS].reverse().find((s) => s < zoom - 1e-6);
      if (next === undefined) return;
      zoom = next;
      auto = false;
      save(); apply();
    };
    /** As wide as the page can be shown, the whole width: the largest whole ten per cent that fits. */
    const fit = () => {
      const scroll = document.querySelector(".editor-scroll");
      const page = scroll && scroll.querySelector(".doc-page");
      const now = editorZoom() ?? 1;
      if (!page || !scroll) return;
      const plain = page.getBoundingClientRect().width / now;
      const roomFor = scroll.clientWidth - 24;
      if (!plain || !roomFor) return;
      zoom = Math.max(0.2, Math.floor(Math.min(3, roomFor / plain) * 10) / 10);
    };
    const mk = (text, ariaLabel, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.setAttribute("aria-label", ariaLabel);
      b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
      return b;
    };
    const make = () => {
      if (pill) return;
      pill = document.createElement("div");
      pill.id = "autora-docs-zoom";
      pill.setAttribute("role", "group");
      pill.setAttribute("aria-label", "Page zoom");
      pill.appendChild(mk("\u2212", "Zoom out", () => step(-1)));
      // Fit is the home: pressing it hands the zoom back to the fitting, which follows the window until the next + or −.
      label = mk("100%", "Fit the page to the screen", () => { auto = true; try { localStorage.removeItem(KEY); } catch { /* this session only */ } apply(); });
      label.className = "z-fit";
      pill.appendChild(label);
      pill.appendChild(mk("+", "Zoom in", () => step(1)));
      document.body.appendChild(pill);
    };
    // The editor draws its pages after it opens, and redraws them on load: follow the scroll area, never the whole document.
    const watch = () => {
      const scroll = document.querySelector(".editor-scroll");
      if (!scroll) return false;
      new MutationObserver(() => apply()).observe(scroll, { childList: true });
      return true;
    };
    /* Two fingers pinch the page bigger or smaller, as any page on a phone (Brian, 2026-12-11), with the point between them kept
       under them. The browser's own pinch would zoom the whole app around the window, so it is this zoom's alone here. */
    const pinch = () => {
      let start = null;
      const scroll = () => document.querySelector(".editor-scroll");
      const two = (el, t) => {
        const r = el.getBoundingClientRect();
        const k = el.offsetWidth ? r.width / el.offsetWidth : 1;
        return {
          d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY),
          mx: ((t[0].clientX + t[1].clientX) / 2 - r.left) / k, my: ((t[0].clientY + t[1].clientY) / 2 - r.top) / k,
        };
      };
      document.addEventListener("touchstart", (e) => {
        const el = scroll();
        if (e.touches.length !== 2 || !el || !(e.target instanceof Element) || !el.contains(e.target)) return;
        const p = two(el, e.touches);
        start = { el, d: p.d || 1, z: zoom, cx: (el.scrollLeft + p.mx) / zoom, cy: (el.scrollTop + p.my) / zoom };
      }, { capture: true, passive: true });
      document.addEventListener("touchmove", (e) => {
        if (!start || e.touches.length !== 2) return;
        e.preventDefault();
        const p = two(start.el, e.touches);
        const next = tenth(start.z * (p.d / start.d));
        if (next === zoom) return;
        zoom = next;
        auto = false;
        apply();
        // The editor lays the pages out again for the new zoom on its next frame; the point between the fingers stays under them.
        const { el, cx, cy } = start;
        requestAnimationFrame(() => { el.scrollLeft = cx * zoom - p.mx; el.scrollTop = cy * zoom - p.my; });
      }, { capture: true, passive: false });
      const end = (e) => { if (start && e.touches.length < 2) { start = null; save(); } };
      document.addEventListener("touchend", end, true);
      document.addEventListener("touchcancel", end, true);
      const css = document.createElement("style");
      css.textContent = ".editor-scroll { touch-action: pan-x pan-y; }";
      document.head.appendChild(css);
    };
    /* This shim runs in the page's <head>, before <body> exists, so nothing here may touch the body at load. This block used to
       build its pill there: on a phone (?phone=1) that threw on a null body, which took the whole preload API down with it
       (window.desktop was never set), and the editor opened as a black screen with no page and no caret (test drive 2026-11-30).
       The pill is now built once the document has a body, and the whole of it is tried: a zoom control is a nicety that must
       never be able to cost the person their document. */
    const boot = () => {
      try {
        make();
        pinch();
        if (watch()) apply();
        else {
          const t = setInterval(() => { if (watch()) { clearInterval(t); apply(); } }, 400);
          setTimeout(() => clearInterval(t), 30000);
        }
        window.addEventListener("resize", apply);
      } catch { /* no zoom, and the editor still works */ }
    };
    if (document.body) boot();
    else document.addEventListener("DOMContentLoaded", boot, { once: true });
  })();

  // The person is in the document: said to the host every few seconds while they type, so the agent leaves it alone.
  if (framed && !headless) {
    let last = 0;
    const typing = () => {
      const now = Date.now();
      if (now - last < 4000) return;
      last = now;
      void host("presence", {}).catch(() => undefined);
    };
    document.addEventListener("input", (e) => { if (e.isTrusted) typing(); }, true);
    document.addEventListener("keydown", (e) => { if (e.isTrusted) typing(); }, true);
  }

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
