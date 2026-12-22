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
    // The document is a sheet of white paper, always: the editor's dark theme paints a dark page, so the window asks for the
    // light one in both of Autora's themes and draws its own chrome from Autora's tokens below (one paper metaphor on desktop
    // and phone, test drive 2026-11-29 finding 3).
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
  /* ONE PAPER METAPHOR. The page is a sheet of paper in Autora's own room, dark or light as Autora is, on every screen: the
     editor's light theme supplies the white sheet and its margins, and the room around it is Autora's background, so the sheet
     has an edge you can see and the words on it are the size they print at. */
  html.autora-rail-ui, html.autora-rail-ui body { --canvas: var(--autora-bg, #08090d) !important; background: var(--autora-bg, #08090d) !important; }
  html.autora-rail-ui .editor-scroll { background: var(--autora-bg, #08090d) !important; }
  html.autora-rail-ui .doc-page {
    background: #fff !important;
    box-shadow: var(--autora-shadow, 0 1px 3px rgba(0, 0, 0, 0.55), 0 10px 30px -8px rgba(0, 0, 0, 0.5)), 0 0 0 1px rgba(0, 0, 0, 0.12) !important;
  }
  /* The phone's zoom. The editor's own zoom lives in the status bar, which these windows hide at phone width, so a phone had none at
     all and the page sat at about 40% (test drive 2026-11-29). Small, at the foot, over the bar -- never over the words. */
  #autora-docs-zoom { position: fixed; right: 8px; bottom: 72px; z-index: 60; display: flex; align-items: center; gap: 2px; padding: 3px;
    border-radius: 999px; background: var(--autora-s1, rgba(14,16,22,.92)); border: 1px solid rgba(var(--autora-line-rgb, 255, 255, 255), .14); box-shadow: var(--autora-shadow-lg, 0 10px 24px -10px #000);
    font-family: inherit; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
  /* A fingertip, even after the board has scaled this window down to fit (it is drawn at about 0.85): 44 by 40 here is about 37 by 34 on the screen. It used to be 28 by 26. */
  #autora-docs-zoom button { min-width: 44px; height: 40px; padding: 0 8px; border: 0; border-radius: 999px; background: none; color: var(--autora-text, #edeff5);
    font: inherit; font-size: 13px; line-height: 1; cursor: pointer; touch-action: manipulation; }
  #autora-docs-zoom button:hover, #autora-docs-zoom button:focus-visible { background: rgba(var(--autora-line-rgb, 255, 255, 255), .1); outline: none; }
  #autora-docs-zoom .z-fit { min-width: 56px; color: var(--autora-text-2, #98a1b6); font-variant-numeric: tabular-nums; }
  /* ---- the Autora look ends here ---- */
`);

  /* ---- Zoom. At phone width the editor's own zoom sits in a status bar these windows hide, so a phone had no zoom at all. This
     drives that same zoom from a pill and a pinch, through the hidden bar's slider. It used to set CSS zoom on the room the page
     sits in, behind the editor's back: the editor lays its pages out by measuring each block and dividing by the zoom it knows,
     so at any zoom but 100% it measured every block too tall or too short and broke the text into pages at random (Brian,
     2026-12-12). Desktop keeps the editor's own control in its status bar and gets no second one.

     A pinch (two fingers, or a trackpad's, or Ctrl with the wheel) is smooth on a phone and a desktop alike (Brian, 2026-12-14:
     "it does it in 10% increments"): while the fingers move, the page is only scaled as a picture (a transform, no layout), so
     it follows them every frame at any size; when they lift, the editor is handed that exact zoom once and lays the pages out
     for it, and the point that was under the fingers is put back under them. Laying the pages out on every step of a pinch,
     in tens, was what made it jump. */
  (() => {
    /* The pill's + and − move through these; a pinch may land anywhere between them. */
    const STEPS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5, 1.8, 2, 2.5, 3];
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

    // ---- the phone's own zoom: the pill, the fitting, and what it remembers
    const remembered = (() => { try { const v = Number(localStorage.getItem(KEY)); return v >= MIN && v <= MAX ? v : null; } catch { return null; } })();
    /* Until the person chooses a zoom, the page is fitted to the width of the screen: on first paint and on a resize. */
    let auto = remembered === null;
    let zoom = remembered ?? 1;
    let pill = null, label = null;
    const save = () => { try { localStorage.setItem(KEY, String(zoom)); } catch { /* this session only */ } };
    const show = (z) => { if (label) label.textContent = `${Math.round(z * 100)}%`; };
    /** As wide as the page can be shown, the whole width: the largest whole ten per cent that fits. */
    const fit = () => {
      const scroll = scrollEl();
      const page = scroll && scroll.querySelector(".doc-page");
      const now = editorZoom() ?? 1;
      if (!page || !scroll) return;
      const plain = page.getBoundingClientRect().width / now;
      const roomFor = scroll.clientWidth - 24;
      if (!plain || !roomFor) return;
      zoom = Math.max(0.2, Math.floor(Math.min(3, roomFor / plain) * 10) / 10);
    };
    const apply = (force = false) => {
      if (!phone) return;
      if (auto) fit();
      tell(zoom, force);
      show(zoom);
    };
    const step = (d) => {
      // The next step beyond the current zoom (a pinched or fitted zoom need not be one of the steps).
      const next = d > 0 ? STEPS.find((s) => s > zoom + 1e-6) : [...STEPS].reverse().find((s) => s < zoom - 1e-6);
      if (next === undefined) return;
      zoom = next;
      auto = false;
      save(); apply();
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
      pill.appendChild(mk("−", "Zoom out", () => step(-1)));
      // Fit is the home: pressing it hands the zoom back to the fitting, which follows the window until the next + or −.
      label = mk("100%", "Fit the page to the screen", () => { auto = true; try { localStorage.removeItem(KEY); } catch { /* this session only */ } apply(); });
      label.className = "z-fit";
      pill.appendChild(label);
      pill.appendChild(mk("+", "Zoom in", () => step(1)));
      document.body.appendChild(pill);
    };
    // The editor draws its pages after it opens, and redraws them on load: follow the scroll area, never the whole document.
    const watch = () => {
      const scroll = scrollEl();
      if (!scroll) return false;
      new MutationObserver(() => { if (!gesture) apply(); }).observe(scroll, { childList: true });
      return true;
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
        tell(z, true);
        if (phone) { zoom = z; auto = false; save(); show(z); }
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

    /* When Autora changes the document, the editor opens it again, and on opening it fits any zoom wider than the page back
       to the page's width: the zoom the person chose was lost after every change (Brian, 2026-12-14). Their zoom, and where
       they were in the document, are put back once the editor has opened it, and again while it settles. */
    onPush("load", () => {
      const el0 = scrollEl();
      const want = phone ? null : editorZoom();
      const at = el0 ? { left: el0.scrollLeft, top: el0.scrollTop } : null;
      const waits = [60, 150, 300, 600, 1000, 1600, 2500];
      let i = 0;
      const again = () => {
        if (!gesture) {
          const z = phone ? (auto ? null : zoom) : want;
          const now = editorZoom();
          if (z && now && Math.abs(now - z) > 0.004) {
            tell(z, true);
            if (at) requestAnimationFrame(() => { const el = scrollEl(); if (el) { el.scrollLeft = at.left; el.scrollTop = at.top; } });
          } else if (phone && auto) apply();
        }
        if (i < waits.length) window.setTimeout(again, waits[i++]);
      };
      again();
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
        if (watch()) apply();
        else {
          const t = setInterval(() => { if (watch()) { clearInterval(t); apply(); } }, 400);
          setTimeout(() => clearInterval(t), 30000);
        }
        window.addEventListener("resize", () => { if (!gesture) apply(); });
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
