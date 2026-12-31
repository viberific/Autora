/*
 * What GenOffice's editors expect from the Electron app around them, supplied
 * by Autora instead. Runs first, as a plain script, in the editor's page.
 *
 * The page runs in one of two places and this file hides which:
 *   - in a sandboxed frame inside Autora (no origin of its own, so no network
 *     for its own files, no storage): the host is the page around the frame,
 *     reached by postMessage;
 *   - in headless Chromium on the server, which renders it to pictures and PDF:
 *     the host is a function the server exposes (window.__autoraHost).
 * Either way the editor sees one thing: `window.__autora.host(op, payload)`.
 */
(() => {
  "use strict";

  // ---- storage: a frame with no origin has none, and throws when asked ----
  for (const name of ["localStorage", "sessionStorage"]) {
    let works = true;
    try { void window[name].length; } catch { works = false; }
    if (works) continue;
    const data = new Map();
    /* What the page around the frame kept from earlier visits (src/lib/frameStore.ts): pins, what is used most and earlier
       asks, given as this frame's name. Each `autora-` item written here is handed back to the page to keep, so the next
       visit starts with it (docs/PANACEA-SPEC.md, S-M5, S-T4). */
    const local = name === "localStorage";
    if (local) {
      try {
        const seed = typeof window.name === "string" && window.name.startsWith("autora-store:") ? JSON.parse(window.name.slice(13)) : null;
        if (seed && typeof seed === "object") for (const [k, v] of Object.entries(seed)) if (/^autora-/.test(k) && typeof v === "string") data.set(k, v);
      } catch { /* nothing kept */ }
    }
    const keep = (k, v) => {
      if (!local || !/^autora-[\w.-]{1,80}$/.test(k) || window.parent === window) return;
      try { void window.__autora?.host("store", { key: k, value: v }).catch(() => undefined); } catch { /* no host: this visit only */ }
    };
    const store = {
      get length() { return data.size; },
      key: (i) => [...data.keys()][i] ?? null,
      getItem: (k) => (data.has(String(k)) ? data.get(String(k)) : null),
      setItem: (k, v) => { data.set(String(k), String(v)); keep(String(k), String(v)); },
      removeItem: (k) => { data.delete(String(k)); keep(String(k), null); },
      clear: () => { data.clear(); },
    };
    try { Object.defineProperty(window, name, { value: store, configurable: true }); } catch { /* nothing more to do */ }
  }

  /* A browser leaves this out over plain http (Autora on a home server), and the editors name what is copied, inserted and saved by it:
     without it a shape could not be copied nor a chart put in. */
  if (typeof crypto.randomUUID !== "function") {
    crypto.randomUUID = () => "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));
  }

  // Some of the editors' libraries ask for Node's `process`.
  if (typeof window.process === "undefined") window.process = { env: {}, platform: "linux", versions: {}, browser: true, nextTick: (f, ...a) => queueMicrotask(() => f(...a)) };

  // ---- the host ----
  const headless = typeof window.__autoraHeadless !== "undefined" || typeof window.__autoraHost === "function";
  const framed = !headless && window.parent !== window;
  const waiting = new Map();
  const pushes = new Map();
  let nextId = 1;

  function b64(buf) {
    const bytes = new Uint8Array(buf);
    let out = "";
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(out);
  }
  function unb64(text) {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }

  /** Ask the host for something. `bytes` in the payload is an ArrayBuffer; a reply's `bytes` is one too. */
  async function host(op, payload) {
    if (op !== "save" && !(op === "ipc" && /:save$/.test(payload?.channel ?? ""))) {
      const from = performance.now(), reply = await ask(op, payload);
      // A change the engine was slow to make: the pause after it has been and gone, and found nothing to write.
      if (op === "ipc" && lastAct && performance.now() - from > 1500) { missed = 0; saveAgain(); }
      return reply;
    }
    try {
      const reply = await ask(op, payload);
      missed = 0;
      return reply;
    } catch (e) {
      saveAgain();
      throw e;
    }
  }
  async function ask(op, payload) {
    const body = { ...(payload || {}) };
    if (headless) {
      if (body.bytes instanceof ArrayBuffer) { body.bytes64 = b64(body.bytes); delete body.bytes; }
      const reply = await window.__autoraHost(op, body);
      if (reply && typeof reply.bytes64 === "string") { reply.bytes = unb64(reply.bytes64); delete reply.bytes64; }
      return reply;
    }
    if (!framed) throw new Error("no host to ask");
    return await new Promise((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      const transfer = body.bytes instanceof ArrayBuffer ? [body.bytes] : [];
      // To Autora only: the window that holds this frame is at the address this page came from (the server lets no other
      // site frame it), and a reply must never go to a page that is not Autora.
      window.parent.postMessage({ type: "autora:office", id, op, payload: body }, location.origin, transfer);
    });
  }

  // ---- the editor's ipc, carried to the engine that holds its document ----
  // Arguments and answers hold buffers (pictures, workbooks); they travel as JSON with the bytes tagged.
  const TYPED = { Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array, Uint8ClampedArray };
  function enc(v) {
    if (v instanceof ArrayBuffer) return { $b: b64(v), t: "ArrayBuffer" };
    if (ArrayBuffer.isView(v)) return { $b: b64(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)), t: v.constructor.name };
    if (Array.isArray(v)) return v.map(enc);
    if (v && typeof v === "object") {
      const out = {};
      for (const k of Object.keys(v)) out[k] = enc(v[k]);
      return out;
    }
    return v;
  }
  function dec(v) {
    if (Array.isArray(v)) return v.map(dec);
    if (v && typeof v === "object") {
      if (typeof v.$b === "string") {
        const buf = unb64(v.$b);
        const T = TYPED[v.t];
        return T ? new T(buf) : buf;
      }
      const out = {};
      for (const k of Object.keys(v)) out[k] = dec(v[k]);
      return out;
    }
    return v;
  }
  const ipc = {
    invoke: async (channel, ...args) => dec(await host("ipc", { channel, args: enc(args) })),
    send: (channel, ...args) => { void host("ipc-send", { channel, args: enc(args) }).catch(() => undefined); },
    /** Pushes from the engine (webContents.send) arrive as host pushes named "ipc". */
    on: (channel, fn) => onPush("ipc", (m) => { if (m && m.channel === channel) fn({}, ...dec(m.args)); }),
  };

  /** Be told when the host pushes something (a new version of the document, the person's choice...). */
  function onPush(op, fn) {
    let set = pushes.get(op);
    if (!set) pushes.set(op, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  // The headless host has no postMessage: the server calls this to push.
  window.__autoraPush = (op, payload) => { for (const fn of pushes.get(op) ?? []) { try { fn(payload); } catch (e) { console.error(e); } } };

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.origin !== location.origin) return;
    const m = event.data;
    if (!m || typeof m !== "object") return;
    if (m.type === "autora:office-result") {
      const w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      if (m.ok) w.resolve(m.value); else w.reject(new Error(String(m.error ?? "the host refused")));
    } else if (m.type === "autora:office-push") {
      for (const fn of pushes.get(m.op) ?? []) { try { fn(m.payload); } catch (e) { console.error(e); } }
    } else if (m.type === "autora:theme" && m.vars && typeof m.vars === "object") {
      // The page's theme tokens (src/lib/frameTheme.ts): the Autora look below reads them as --autora-*, with dark fallbacks.
      for (const [name, value] of Object.entries(m.vars)) {
        if (/^--autora-[a-z0-9-]+$/.test(name) && typeof value === "string" && /^[#\w(),.%\s-]{1,120}$/.test(value)) {
          document.documentElement.style.setProperty(name, value);
        }
      }
      takePages(m.vars["--autora-pages"]);
      takeScheme(m.vars["--autora-scheme"]);
    }
  });

  /* ---- light or dark. Colours come by token; the editors also paint from a light or dark of their own (a sheet's grid, a deck's
     stage), so they are told which. The page is asked now, as this script starts, and answers before the editor has drawn
     anything (it waits for that answer, and not for long). A headless render keeps the dark it has always been drawn with, so
     nothing an export makes moves. */
  let scheme = "dark";
  const schemeFns = new Set();
  let schemeSaid;
  const schemeKnown = new Promise((resolve) => { schemeSaid = resolve; if (framed) setTimeout(resolve, 1500); else resolve(); });
  function takeScheme(next) {
    if (next !== "light" && next !== "dark") return;
    const changed = next !== scheme;
    scheme = next;
    schemeSaid();
    if (changed) for (const fn of schemeFns) { try { fn(scheme); } catch (e) { console.error(e); } }
  }
  /** Autora's light or dark, once it is known. */
  const schemeNow = () => schemeKnown.then(() => (schemeAnswered = scheme));
  /** Be told when Autora goes light or dark; the answer stops it. An editor asks for the theme, loads its fonts and only then listens:
     a change in between is told as it starts to listen, or it would stay in the old one. */
  let schemeAnswered;
  function onScheme(fn) {
    schemeFns.add(fn);
    if (schemeAnswered && schemeAnswered !== scheme) { try { fn(scheme); } catch (e) { console.error(e); } }
    return () => schemeFns.delete(fn);
  }

  /* ---- dark pages. Whether a document's pages are dark is Autora's to say too: with its theme, until the person chooses Dark pages in the
     menu (src/lib/darkPages.ts, which keeps the choice). Never in a headless render: that is what the file prints as. */
  let pagesDark = false;
  const pagesFns = new Set();
  function takePages(next) {
    if (next !== "light" && next !== "dark") return;
    const changed = (next === "dark") !== pagesDark;
    pagesDark = next === "dark";
    if (changed) for (const fn of pagesFns) { try { fn(pagesDark); } catch (e) { console.error(e); } }
  }
  const pages = {
    dark: () => pagesDark,
    known: () => schemeKnown.then(() => pagesDark),
    onChange(fn) { pagesFns.add(fn); return () => pagesFns.delete(fn); },
    choose(on) { if (framed) window.parent.postMessage({ type: "autora:dark-pages", on: !!on }, location.origin); },
  };
  if (framed) window.parent.postMessage({ type: "autora:theme?" }, location.origin);

  // ---- fonts: the page cannot fetch its own files, so the host sends them ----
  async function loadFonts() {
    const node = document.getElementById("autora-fonts");
    if (!node) return;
    let faces = [];
    try { faces = JSON.parse(node.textContent || "[]"); } catch { return; }
    // Many families name the same file (Arial, Helvetica and Liberation Sans): fetched once.
    const files = new Map();
    const bytesOf = (file) => {
      if (!files.has(file)) files.set(file, host("asset", { name: file }).then((r) => (r && r.bytes) || null).catch(() => null));
      return files.get(file);
    };
    await Promise.all(faces.map(async (f) => {
      try {
        const bytes = await bytesOf(f.file);
        if (!bytes) return;
        const face = new FontFace(f.family, bytes.slice(0), {
          weight: f.weight, style: f.style, ...(f.range ? { unicodeRange: f.range } : {}),
        });
        await face.load();
        document.fonts.add(face);
      } catch (e) { console.warn("font", f.file, String(e)); }
    }));
  }

  // Autora's agent is the assistant: the editor's own AI panel, its one-click AI actions and the AI
  // group on the Home tab are left out. The chat beside the document is where to ask.
  const style = document.createElement("style");
  // The panel, its edge button, and the bar over a slide; the Home tab's AI group goes with them. In Sheets the panel folded
  // is a column of its own beside the grid: the grid takes its place.
  style.textContent = ".ai-dock, .ai-rail, .stage-ai-bar, .expand-copilot, .copilot { display: none !important; } .app-shell .sheet-body { grid-template-columns: minmax(0, 1fr) !important; } .ai-entry { display: none !important; } .ai-ask-trigger, .ai-ask-pop { display: none !important; } [data-autora-hidden] { display: none !important; }";
  document.head.appendChild(style);
  // The ribbon's other AI buttons (Editor, Translate, Spelling, Resolve Comments, Revision Summary, the AI
  // panel's toggle) all send their prompt to the panel hidden above, so they would do nothing: they go too,
  // and a group left with nothing in it goes with them (and the divider before it). Matched by the tip each
  // one carries. The pinned GenOffice never changes (office/PIN.json), so these strings are stable.
  const DEAD_AI = '[data-tip*="Uses AI and consumes credits"], [data-tip^="AI "], [data-tip="Show/hide the AI panel"], [data-tip*="with AI"], .ai-entry, .ai-ask-trigger';
  const dropDeadAi = () => {
    const dead = new Set();
    for (const el of document.querySelectorAll(DEAD_AI)) dead.add(el.closest(".rb-split-wrap") || el);
    for (const group of document.querySelectorAll(".ribbon-group")) {
      const controls = [...group.querySelectorAll("button, select, input, [role=button]")];
      if (!controls.length || !controls.every((c) => [...dead].some((d) => d.contains(c)))) continue;
      dead.add(group);
      const before = group.previousElementSibling;
      if (before && before.classList.contains("ribbon-sep")) dead.add(before);
    }
    /* Worked out afresh each time, never only added to: opening another tab keeps the group's element and gives it that tab's
       controls, so a mark left from Home's AI group hid the first group of every other tab, and all it opened (in Sheets:
       Themes, Margins, Freeze panes). */
    for (const el of document.querySelectorAll("[data-autora-hidden]")) if (!dead.has(el)) el.removeAttribute("data-autora-hidden");
    for (const el of dead) if (!el.hasAttribute("data-autora-hidden")) el.setAttribute("data-autora-hidden", "");
  };
  /* The ribbon's own AI group (Word's, Excel's and PowerPoint's first group on Home) is gone altogether: Autora is the
     chat beside the document, not a button in the ribbon, and a document tool does not begin with an assistant's name.
     Looked at again when anything but the work itself changes: typing in a page is not a new button. */
  const inWork = (m) => m.target instanceof Element && !!m.target.closest(".ProseMirror");
  new MutationObserver((changes) => { if (!changes.every(inWork)) dropDeadAi(); }).observe(document.documentElement, { childList: true, subtree: true });

  // ---- the Autora look ------------------------------------------------------------------
  // The interface the person works in should be Autora's, not GenOffice's. Each editor keeps
  // its whole chrome in tokens -- packages/ui/src/tokens.css (surface / text / border / …),
  // the per-app --accent, and the app's own --docs-* / --sheets-* / --slides-* shades -- so
  // the chrome is re-pointed here, once, for all three editors, instead of restyled selector
  // by selector. The values are Autora's own (src/styles.css: --s1…--s4, --sink, --text /
  // --text-2 / --text-3, --accent, --live, --warn, --danger, the shadows and --ease), and
  // the radii need no changing: 6 / 8 / 12 / 16 are already both suites'.
  //
  // Nothing of the document moves: the page, the grid, the slide and any export draw from
  // their own paper colours, and a headless render keeps the editor's plain chrome, so what is
  // exported is unchanged. Each app's shim adds its own --<app>-* shades through addStyle().
  const AUTORA_TOKENS = `
:root, :root[data-theme='light'], :root[data-theme='dark'] {
  /* surfaces: Autora --s1 --s2 --s3 --s4, --bg, --sink */
  --surface: var(--autora-s1, #0e1016) !important;
  --surface-subtle: var(--autora-s2, #151824) !important;
  --chrome-bg: var(--autora-s1, #0e1016) !important;
  --canvas: var(--autora-bg, #08090d) !important;
  --bg-content: var(--autora-bg, #08090d) !important;
  --color-bg-page: var(--autora-s1, #0e1016) !important;
  --color-bg-subtle: var(--autora-s2, #151824) !important;
  /* lines */
  --border: var(--autora-s3, #1d2130) !important;
  --border-subtle: var(--autora-s2, #151824) !important;
  --border-strong: var(--autora-s4, #252a3b) !important;
  --border-hover: var(--autora-s4, #252a3b) !important;
  --color-border-default: var(--autora-s3, #1d2130) !important;
  --color-border-strong: var(--autora-s4, #252a3b) !important;
  /* text: --text --text-2 --text-3 */
  --text: var(--autora-text, #edeff5) !important;
  --text-primary: var(--autora-text, #edeff5) !important;
  --text-secondary: var(--autora-text-2, #98a1b6) !important;
  --text-tertiary: var(--autora-text-3, #7a8297) !important;
  --text-muted: var(--autora-text-3, #7a8297) !important;
  --text-dim: var(--autora-text-2, #98a1b6) !important;
  --icon-muted: var(--autora-text-3, #7a8297) !important;
  --color-text-primary: var(--autora-text, #edeff5) !important;
  --color-text-secondary: var(--autora-text-2, #98a1b6) !important;
  --color-text-tertiary: var(--autora-text-3, #7a8297) !important;
  /* states */
  --hover: var(--autora-s2, #151824) !important;
  --pressed: var(--autora-s3, #1d2130) !important;
  --active-bg: var(--autora-s4, #252a3b) !important;
  --bg-hover: var(--autora-s2, #151824) !important;
  --bg-hover-subtle: var(--autora-s2, #151824) !important;
  --bg-hover-strong: var(--autora-s3, #1d2130) !important;
  --bg-hover-accent: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.14) !important;
  /* accent: Autora's, in place of Word's blue / Excel's green / PowerPoint's orange */
  --accent: var(--autora-accent, #6e5bff) !important;
  --accent-dark: var(--autora-accent-deep, #5a48e8) !important;
  --accent-soft: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.14) !important;
  --color-ai-action: var(--autora-accent, #6e5bff) !important;
  --color-ai-action-hover: var(--autora-accent-light, #7d6bff) !important;
  --color-ai-action-text: #ffffff !important;
  --color-btn-primary: var(--autora-accent, #6e5bff) !important;
  --color-btn-primary-hover: var(--autora-accent-deep, #5a48e8) !important;
  --color-btn-primary-text: #ffffff !important;
  --color-border-brand: var(--autora-accent, #6e5bff) !important;
  --color-brand-secondary: var(--autora-accent-2, #22d3ee) !important;
  /* semantic: --danger --live --warn */
  --danger: var(--autora-danger, #fb7185) !important;
  --danger-bg: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.12) !important;
  --danger-border: rgba(var(--autora-danger-rgb, 251, 113, 133), 0.35) !important;
  --color-error: var(--autora-danger, #fb7185) !important;
  --color-error-hover: var(--autora-danger, #f43f5e) !important;
  --success: var(--autora-live, #34d399) !important;
  --success-bg: rgba(var(--autora-live-rgb, 52, 211, 153), 0.12) !important;
  --success-border: rgba(var(--autora-live-rgb, 52, 211, 153), 0.3) !important;
  /* shadows and motion: --shadow --shadow-lg and --ease */
  --shadow-menu: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7), 0 2px 8px rgba(0, 0, 0, 0.4)) !important;
  --shadow-modal-strong: var(--autora-shadow-lg, 0 20px 48px -12px rgba(0, 0, 0, 0.7)) !important;
  --shadow-btn-hover: var(--autora-shadow, 0 4px 16px -4px rgba(0, 0, 0, 0.5)) !important;
  --color-bg-overlay: var(--autora-scrim, rgba(6, 7, 10, 0.66)) !important;
  --transition-fast: 150ms cubic-bezier(0.32, 0.72, 0, 1) !important;
  --transition-medium: 240ms cubic-bezier(0.32, 0.72, 0, 1) !important;
  color-scheme: var(--autora-scheme, dark) !important;
}
/* Autora's type, everywhere in the chrome; the document is drawn with its own fonts. */
body, #root, .app { font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif !important; }
::selection { background: rgba(var(--autora-accent-rgb, 110, 91, 255), 0.35); }
`;

  /** Add (or replace) a stylesheet in the editor's page. A headless render gets none, so an
   *  export is drawn with the editor's plain chrome. */
  function addStyle(id, css) {
    if (headless) return;
    const have = document.getElementById(id);
    if (have) { have.textContent = css; return; }
    const node = document.createElement("style");
    node.id = id;
    node.textContent = css;
    document.head.appendChild(node);
  }
  addStyle("autora-tokens", AUTORA_TOKENS);

  // ---- the person at work: the agent is told, and what they do is kept (S-W5: without a word) ----
  /* The editors save every 30 seconds, and when the window loses the keys: a tab closed or a phone put away in between lost the last
     words. So they are also asked to at each pause in the work, and when the page is put away (office/patches/0015). `now` is the
     window's own Save: what is being typed this moment is kept too. */
  let took = 0, lastAct = 0, soon = 0, lastSaid = 0;
  const save = async (now) => {
    clearTimeout(soon);
    let work = null;
    const from = performance.now();
    window.dispatchEvent(new CustomEvent("autora:save", { detail: { now, until: (w) => { work = w; } } }));
    if (work) { await work; took = performance.now() - from; }
    // Nothing to write, or in the middle of something (a box of words the engine is slow to take): looked at a few times more.
    else if (!now && missed < 5) saveAgain();
  };
  /** What could not be written (the engine went with it, the server was away) is written again without the person doing a thing: after two
      seconds, then later each time up to half a minute, until it is or they go on. */
  let missed = 0;
  const saveAgain = () => { clearTimeout(soon); soon = setTimeout(() => void save(false).catch(() => undefined), Math.min(30_000, 2000 * 2 ** missed++)); };
  /** A pause is two seconds, and longer where a save itself takes long (a document of hundreds of pages). */
  const pause = () => { lastAct = Date.now(); missed = 0; clearTimeout(soon); soon = setTimeout(() => void save(false).catch(() => undefined), Math.max(2000, took * 6)); };
  const atWork = (...presence) => {
    if (!framed) return;
    const act = (e) => {
      if (!e.isTrusted) return;
      pause();
      // Said to the host every few seconds while they work, so the agent leaves the document alone.
      if (!presence.includes(e.type) || lastAct - lastSaid < 4000) return;
      lastSaid = lastAct;
      void host("presence", {}).catch(() => undefined);
    };
    for (const type of ["input", "keydown", "pointerdown", "pointerup", "drop"]) document.addEventListener(type, act, true);
    document.addEventListener("visibilitychange", () => { if (document.hidden && lastAct) void save(false).catch(() => undefined); });
    window.addEventListener("message", (event) => {
      if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== "autora:office-save") return;
      void save(true).catch(() => undefined).then(() => host("saved", {})).catch(() => undefined);
    });
  };

  window.__autora = { host, onPush, headless, framed, b64, unb64, ipc, enc, dec, addStyle, scheme: schemeNow, onScheme, pages, atWork, busy: () => Date.now() - lastAct < 2000 };
  // The editor's own script waits for this before it starts (see office/vite).
  window.__autoraReady = (async () => { try { await loadFonts(); } catch (e) { console.warn(String(e)); } })();
})();
