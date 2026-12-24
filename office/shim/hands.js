/*
 * What an editor written for a desktop app leaves to the app around it, done with what a browser has: choosing a file, handing
 * one back, printing, the clipboard, a link. The person has just asked for each of them, with a click or a key, and that is what
 * lets a browser do it.
 *
 * The frame has no origin of its own, so it has no clipboard and a link it opens lands in a window that cannot work. The page
 * around it does those (the "clipboard", "give" and "link" ops, src/lib/officeHands.ts). A file is chosen here, where the click is.
 *
 * window.__autoraHands = { choose, give, print, say, asked, canRead }
 */
(() => {
  "use strict";
  const A = window.__autora;
  if (!A || !A.framed) return;
  const { host } = A;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || "");

  /** A line that passes, on the window: why what was asked for did not happen. */
  const say = (text) => { void host("say", { text: String(text).slice(0, 200) }).catch(() => undefined); };

  // ---- a file the person chooses -------------------------------------------------------
  let chooser = null;
  /** The files picked, none when the picker is closed without one. */
  const choose = ({ accept = "", many = false } = {}) => new Promise((resolve) => {
    chooser?.remove();
    const input = document.createElement("input");
    chooser = input;
    input.type = "file";
    input.accept = accept;
    input.multiple = many;
    input.hidden = true;
    const done = () => { input.remove(); resolve([...(input.files || [])]); };
    input.addEventListener("change", done);
    input.addEventListener("cancel", done);
    document.documentElement.append(input);
    input.click();
  });

  /* The engine behind a deck or a workbook opens a file dialog of its own for these. It has none here: the files are chosen first,
     sent with the call, and its dialog answers with them (office/host/electron-main.cjs). Closing the picker sends none, which the
     engine takes as Cancel. */
  const PICTURES = "image/png,image/jpeg,image/gif,image/webp,image/bmp,image/tiff";
  const NEEDS = {
    "slides:insert-image": () => ({ accept: PICTURES }),
    "slides:pick-picture-file": () => ({ accept: PICTURES }),
    "slides:edit-background": (op) => op && op.kind === "image" && op.pick !== false && { accept: PICTURES },
    "slides:edit-image-fill": (op) => op && !op.source && { accept: PICTURES },
    "slides:insert-media": (_slide, kind) => ({ accept: kind === "video" ? "video/*" : "audio/*" }),
    "slides:insert-model3d": () => ({ accept: ".glb,.gltf" }),
    "slides:font-install-local": () => ({ accept: ".ttf,.otf,.ttc,.otc", many: true }),
    "workbook:select-for-merge": () => ({ accept: ".xlsx,.xlsm,.xls,.csv,.tsv", many: true }),
  };
  const invoke = A.ipc.invoke;
  A.ipc.invoke = async (channel, ...args) => {
    const want = NEEDS[channel] && NEEDS[channel](...args);
    if (!want) return invoke(channel, ...args);
    const files = await choose(want);
    return A.dec(await host("ipc", { channel, args: A.enc(args), files }));
  };

  // ---- a file for the person -----------------------------------------------------------
  /** Hand files over, `[{ name, blob }]`: one as it is, several in one archive called `as`. `{name}` in a name is the document's. */
  const give = (files, as) => host("give", { files, as });

  // ---- printing ------------------------------------------------------------------------
  let sheet = null;
  /** Print a document of its own, leaving the editor's on the screen. The frame it is drawn in stays until the next one: some
   *  browsers are still reading it when their dialog has gone. */
  const print = (html, page = "") => new Promise((resolve) => {
    sheet?.remove();
    const frame = document.createElement("iframe");
    sheet = frame;
    frame.setAttribute("sandbox", "allow-scripts allow-modals");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position: fixed; right: 0; bottom: 0; width: 1px; height: 1px; border: 0; opacity: 0; pointer-events: none;";
    const heard = (e) => {
      if (e.source !== frame.contentWindow || e.data !== "autora:printed") return;
      window.removeEventListener("message", heard);
      resolve(true);
    };
    window.addEventListener("message", heard);
    // Its own tags are put together here: this file is itself inside the editor's page, whose builder looks for them.
    const tag = (name, inner) => `<${name}>${inner}</${name}>`;
    const go = "addEventListener('load', () => { Promise.all([...document.images].map((i) => i.decode().catch(() => 0))).then(() => { print(); parent.postMessage('autora:printed', '*'); }); });";
    frame.srcdoc = `<!doctype html>${tag("script", go)}${tag("style", page)}${String(html).replace(/^\s*<!doctype html>/i, "")}`;
    document.body.append(frame);
  });

  // ---- a link --------------------------------------------------------------------------
  const open = window.open;
  window.open = function (url, ...rest) {
    if (typeof url === "string" && /^(https?|mailto|tel):/i.test(url)) { void host("link", { url }).catch(() => undefined); return null; }
    return open.call(window, url, ...rest);
  };

  // ---- the clipboard -------------------------------------------------------------------
  /* A browser gives a page the clipboard only over https (or on the machine itself). Elsewhere it is left out, as the browser does, and
     the editors fall back on ways of their own: a deck and a sheet paste what was copied in them, and copying is the browser's older
     way. A document has none for a paste, so it is told that the keyboard is how. */
  const canRead = window.isSecureContext;
  const keyboard = () => say(`Press ${mac ? "\u2318V" : "Ctrl+V"} to paste: your browser does not let a menu read the clipboard.`);
  const refused = (e) => { keyboard(); return new DOMException(String((e && e.message) || e), "NotAllowedError"); };
  const read = async () => {
    try { return (await host("clipboard", { act: "read" })).items; } catch (e) { throw refused(e); }
  };
  const asItem = (kinds) => ({
    types: Object.keys(kinds), presentationStyle: "unspecified",
    getType: async (type) => { if (!kinds[type]) throw new DOMException(`no ${type}`, "NotFoundError"); return kinds[type]; },
  });
  const clipboard = {
    read: async () => (await read()).map(asItem),
    readText: async () => { const one = (await read()).find((k) => k["text/plain"]); return one ? await one["text/plain"].text() : ""; },
    writeText: async (text) => { await host("clipboard", { act: "write", items: [{ "text/plain": new Blob([String(text)], { type: "text/plain" }) }] }); },
    write: async (items) => {
      const out = [];
      for (const item of items) out.push(Object.fromEntries(await Promise.all(item.types.map(async (type) => [type, await item.getType(type)]))));
      await host("clipboard", { act: "write", items: out });
    },
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
  };
  if (!canRead && /\/docs\//.test(location.pathname)) {
    clipboard.read = clipboard.readText = async () => { throw refused("no clipboard"); };
    clipboard.write = clipboard.writeText = async () => { throw new DOMException("no clipboard", "NotAllowedError"); };
  }
  if (canRead || /\/docs\//.test(location.pathname)) { try { Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard }); } catch { /* the browser's own, which the frame may not use */ } }

  // ---- why a command did nothing --------------------------------------------------------
  /* The editors say it in a status bar, and Panacea shows none (docs/PANACEA-SPEC.md, S-K2 and S-K3): a command that refused, or found
     nothing to do, looked broken. That much of the bar is told at the foot of the window. What worked can be seen, so it is not. */
  /* refuses:begin */
  const REFUSES = [
    /\b(cannot|could not|unable|failed|unavailable|unsupported|not (yet )?(supported|available)|no longer|is not (editable|loaded|allowed|a )|not found|too (large|many)|was cancelled|still (streaming|loading)|try again|protected)\b/i,
    /\b(do|does) not support\b|\b(must|needs?) (be |remain|the |an? |at |data |this )|\bhas no\b|\bcontains no\b|: no\b|\bnothing was\b|are available once/i,
    /\b(select|open|save|fill in|structure|loaded|one|remove it)\b[^.]*\bfirst\b/i,
    /^(select|place|no|nothing|already|keep|enter|only|workbook statistics)\b/i,
  ];
  // Nor is a save with nothing new in it: saving is silent (S-W5).
  const NEWS = /^(sorted|first|format|(pivot ?)?chart inserted|pivot ?table created|sheet added|no edits to save)\b/i;
  const refuses = (text) => !NEWS.test(text) && REFUSES.some((re) => re.test(text));
  /* refuses:end */
  let foot = null;
  const bar = () => {
    if (!foot?.isConnected) foot = document.querySelector("footer.status-bar");
    return (foot?.querySelector(".status-msg")?.textContent || "").replace(/^[\s—–-]+/, "").trim();
  };
  let pressed = 0, told = "", chosen = { id: "", text: "" };
  const tell = (text) => { chosen.text = text; say(mac ? text : text.replace(/⌘/g, "Ctrl+")); };
  // Only in the minute after the person did something here: an answer to them, never a message out of nowhere.
  for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, (e) => { if (e.isTrusted) pressed = Date.now(); }, true);
  new MutationObserver(() => {
    const now = bar();
    if (now === told) return;
    told = now;
    if (now && Date.now() - pressed < 60000 && refuses(now)) tell(now);
  }).observe(document, { subtree: true, childList: true, characterData: true });
  /** A command was chosen in the menu (rail.js). The same one refused the same way again leaves the bar as it was, and is told again. */
  const asked = (id) => {
    const again = id === chosen.id && chosen.text;
    chosen = { id, text: "" };
    if (again) setTimeout(() => { if (chosen.id === id && !chosen.text && bar() === again) tell(again); }, 900);
  };

  window.__autoraHands = { choose, give, print, say, asked, canRead };
})();
