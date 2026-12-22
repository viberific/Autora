/*
 * GenOffice's PowerPoint editor, on top of its real preload (bundled in front of
 * this file, talking to the engine through common.js's ipc). What is set here is
 * only where Autora is the host rather than Electron: which document is open,
 * the theme, where an exported PDF goes.
 */
(() => {
  "use strict";
  const { host, framed } = window.__autora;
  const api = window.slidesApi;
  if (!api) { console.error("autora: the PowerPoint preload did not run"); return; }

  const over = {
    // The stage and the thumbnails' rail are painted from the editor's own light or dark: it follows Autora's, live (common.js).
    getTheme: () => window.__autora.scheme(),
    onThemeChanged: (fn) => window.__autora.onScheme(fn),
    getLanguage: async () => "en",
    getAutoSaveDefault: async () => ({ on: true, updatedAt: 1 }),
    // The assistant is Autora's agent: the editor's own AI panel stays shut.
    getAiPanelPrefs: async () => ({ side: "right", fontSize: "medium", customFontSize: 14, spellcheck: true, openInNewDocs: false }),
    setAiPanelPrefs: async (patch) => ({ side: "right", fontSize: "medium", customFontSize: 14, spellcheck: true, openInNewDocs: false, ...(patch || {}) }),
    // The deck the person is to see: the host names the file the engine has open (it is on the server's disk).
    consumePendingOpen: async (fit) => {
      const m = await host("open", {});
      return m && m.path ? api.openPptxPath(m.path, fit) : null;
    },
    consumeHeadlessExport: async () => (window.__autoraHeadless && window.__autoraHeadless.outPath) || null,
    headlessExportDone: (result) => { window.__autoraDone = result; void host("done", result).catch(() => undefined); },
    getPathForFile: () => "",
  };
  // In the window, Export PDF is the same as the agent's: the server draws the deck and the PDF editor opens it.
  if (framed) {
    over.exportPdf = async () => {
      try { await host("export-pdf", {}); return { ok: true, path: "/autora/deck.pdf" }; }
      catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    };
  }
  const hands = window.__autoraHands;
  if (hands) Object.assign(over, outside(hands));
  for (const [k, v] of Object.entries(over)) api[k] = v;

  /** What the editor asks of a desktop: pictures out, printing, and the clipboard it shares with everything else. */
  function outside({ give, print, say, canRead }) {
    const png = (base64) => new Blob([window.__autora.unb64(base64)], { type: "image/png" });
    /* The engine keeps what was copied in the deck, slide or shapes, and cannot see the clipboard. So a copy also leaves a mark
       there (with the picture of the shapes, for any other app): a paste that finds the mark takes the engine's own, and one that
       finds anything else takes that, since it was copied later. */
    const MARK = "autora-deck-";
    let mark = "";
    const leave = (picture) => {
      const html = `<span data-from="${mark}"></span>`;
      if (canRead) {
        const kinds = { "text/html": new Blob([html], { type: "text/html" }), ...(picture ? { "image/png": picture } : {}) };
        void navigator.clipboard.write([new ClipboardItem(kinds)]).catch(() => undefined);
        return;
      }
      const put = (e) => { e.preventDefault(); e.stopImmediatePropagation(); e.clipboardData.setData("text/html", html); };
      window.addEventListener("copy", put, { capture: true, once: true });
      document.execCommand("copy");
      window.removeEventListener("copy", put, true);
    };
    const copied = (done) => { if (done) { mark = MARK + Math.random().toString(36).slice(2); leave(); } return done; };
    const { copyElements, copySlides, copyElementsImage, clipboardExternal } = api;

    /** What Ctrl+V brought, held for the paste it starts. */
    let brought = null;
    const typing = (el) => Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
    /* The editor answers Ctrl+V itself and asks the engine, so the browser never hands the clipboard over. The key is let through to
       the browser first, which gives it without asking anyone, and pressed again for the editor once it is here. */
    window.addEventListener("keydown", (e) => {
      if (!e.isTrusted || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "v" || typing(document.activeElement)) return;
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener("paste", (e) => {
      if (!e.isTrusted || !e.clipboardData || typing(document.activeElement)) return;
      e.preventDefault();
      brought = { html: e.clipboardData.getData("text/html"), text: e.clipboardData.getData("text/plain"), picture: [...e.clipboardData.files].find((f) => f.type.startsWith("image/")) };
      const at = document.activeElement || document.body;
      at.dispatchEvent(new KeyboardEvent("keydown", { key: "v", code: "KeyV", ctrlKey: true, metaKey: false, bubbles: true, cancelable: true }));
    }, true);
    const read = async () => {
      const item = (await navigator.clipboard.read())[0];
      const text = async (type) => (item && item.types.includes(type) ? (await item.getType(type)).text() : "");
      const picture = item && item.types.find((t) => t.startsWith("image/"));
      return { html: await text("text/html"), text: await text("text/plain"), picture: picture && (await item.getType(picture)) };
    };

    return {
      savePicture: async (op) => { const name = `${op.defaultName}.png`; await give([{ name, blob: png(op.pngBase64) }]); return { ok: true, path: name }; },
      pickExportDir: async () => "/autora",
      exportImages: async (op) => {
        const files = op.pngsBase64.map((b, i) => ({ name: `{name}-${String(i + 1).padStart(op.pngsBase64.length > 99 ? 3 : 2, "0")}.png`, blob: png(b) }));
        await give(files, "{name}");
        return { ok: true, paths: files.map((f) => f.name) };
      },
      printSlides: async (op) => { await print(op.html); return { ok: true }; },
      copyElements: async (op) => copied(await copyElements(op)),
      copySlides: async (op) => copied(await copySlides(op)),
      copyElementsImage: async (token, base64) => { const kept = await copyElementsImage(token, base64); leave(png(base64)); return kept; },
      // Something may always be waiting on the clipboard: a browser does not say until it is read.
      clipboardProbe: async () => true,
      clipboardExternal: async () => {
        let got = brought;
        brought = null;
        if (!got && canRead) got = await read().catch(() => null);
        if (!got || (mark && got.html.includes(mark))) return clipboardExternal();
        if (got.picture) return { kind: "image", base64: window.__autora.b64(await got.picture.arrayBuffer()), ext: got.picture.type.split("/")[1].replace("jpeg", "jpg") };
        if (got.text.trim()) return { kind: "text", text: got.text };
        say("There is nothing to paste.");
        return { kind: "none" };
      },
      // Cut, copy and paste while text is being typed: the browser's own, on the words that are picked.
      nativeClipboard: async (op) => {
        if (op !== "paste") { document.execCommand(op); return; }
        const text = canRead ? await navigator.clipboard.readText().catch(() => "") : "";
        if (text) document.execCommand("insertText", false, text);
      },
    };
  }

  // ---- the Autora look: this app's own shades -----------------------------------------
  // The chrome tokens every editor shares are re-pointed once, in common.js; what is left
  // here is what only the deck editor has -- the --slides-* shades its stage, rail,
  // statusbar, selection and animation colours are drawn from.
  window.__autora.addStyle("autora-slides", `
:root, :root[data-theme='light'], :root[data-theme='dark'] {
  --slides-statusbar-border: var(--autora-s3, #1d2130) !important;
  --slides-ctl-border: var(--autora-s4, #252a3b) !important;
  --slides-att-border: var(--autora-s4, #252a3b) !important;
  --slides-stagebar-ink: var(--autora-text-2, #98a1b6) !important;
  --slides-text-disabled: var(--autora-text-3, #5a6072) !important;
  --slides-statusbar-bg: var(--autora-s1, #0e1016) !important;
  --slides-rail-bg: var(--autora-s1, #0e1016) !important;
  --slides-statusbar-hover: rgba(var(--autora-line-rgb, 255, 255, 255), 0.05) !important;
  --slides-statusbar-active: rgba(var(--autora-line-rgb, 255, 255, 255), 0.08) !important;
  --slides-chip-bg: var(--autora-s3, #1d2130) !important;
  --slides-comment-bg: var(--autora-s2, #151824) !important;
  --slides-att-bg: var(--autora-s2, #151824) !important;
  --slides-hover-wash: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.15) !important;
  --slides-hover-wash-soft: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.12) !important;
  --slides-select-border: var(--autora-accent, #6e5bff) !important;
  --slides-select-hover-bg: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.14) !important;
  --slides-select-active-bg: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.18) !important;
  --slides-cell-focus-bg: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.16) !important;
  --slides-focus-ring: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.45) !important;
  --slides-focus-ring-soft: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.35) !important;
  --slides-focus-ring-strong: rgba(var(--autora-accent-rgb, 124, 107, 255), 0.7) !important;
  --slides-focus-ring-blue: rgba(var(--autora-accent-2-rgb, 34, 211, 238), 0.45) !important;
  --slides-guide: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.75) !important;
  --slides-error: var(--autora-danger, #fb7185) !important;
  --slides-error-bg: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.12) !important;
  --slides-danger-bg: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.14) !important;
  --slides-ai-error: var(--autora-danger, #fb7185) !important;
  --slides-ai-error-border: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.45) !important;
  --slides-ai-error-bg: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.12) !important;
  --slides-ai-step-error: var(--autora-danger, #fb7185) !important;
  --slides-ok: var(--autora-live, #34d399) !important;
  --slides-anim-entr: var(--autora-live, #34d399) !important;
  --slides-anim-emph: var(--autora-warn, #fbbf24) !important;
  --slides-anim-exit: var(--autora-danger, #fb7185) !important;
  --slides-anim-path: var(--autora-accent-2, #22d3ee) !important;
  --slides-anim-media: #a78bfa !important;
  --slides-thumb-shadow: var(--autora-shadow, 0 4px 16px -4px rgba(0, 0, 0, 0.5), 0 1px 3px rgba(0, 0, 0, 0.3)) !important;
  --slides-scroll-thumb: var(--autora-s4, #252a3b) !important;
  --slides-shimmer-base: var(--autora-text-3, #7a8297) !important;
  --slides-shimmer-hi: var(--autora-text, #edeff5) !important;
  --slides-swatch-ring: rgba(var(--autora-line-rgb, 255, 255, 255), 0.25) !important;
  --slides-swatch-ring-strong: rgba(var(--autora-line-rgb, 255, 255, 255), 0.35) !important;
}
`);
  /* The slide's drawing library counts two presses of any button as a double click: a box pressed and then right-pressed at once opened its
     words for typing, and took the keys from the menu. A right press is never half of one, so the drawing does not hear it end. */
  window.addEventListener("mouseup", (e) => { if (e.button === 2 && e.target instanceof Element && e.target.closest(".konvajs-content")) e.stopPropagation(); }, true);
  // The person is in the deck: said to the host every few seconds while they work, so the agent leaves it alone.
  if (framed) {
    let last = 0;
    const touch = () => {
      const now = Date.now();
      if (now - last < 4000) return;
      last = now;
      void host("presence", {}).catch(() => undefined);
    };
    document.addEventListener("input", (e) => { if (e.isTrusted) touch(); }, true);
    document.addEventListener("keydown", (e) => { if (e.isTrusted) touch(); }, true);
    document.addEventListener("pointerdown", (e) => { if (e.isTrusted) touch(); }, true);
  }
})();
