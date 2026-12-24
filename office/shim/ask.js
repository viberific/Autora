/*
 * Ask Autora over the work (Documents, Sheets and Slides; docs/docmenu.md): the small box the menu's Ask Autora opens, and in a
 * document `#` too; `/` there opens it to pick a file that goes with the question. What is typed goes to the chat with what was picked.
 * rail.js makes it and says what is picked, which commands the menu has, and how a command runs.
 *
 * What reaches the host (op "ask-selection", answered in src/components/OfficeWindow.tsx):
 *   { app: "docs"|"sheets"|"slides", range, text, before, after, instruction, attachments? }
 * and it becomes a message in the chat: "[Autora App: range] instruction\n<selection>text</selection>".
 */
(() => {
"use strict";
window.__autoraAsk = ({ app, store, icon, tell, pick, caret, pool, find, run, busy, mine }) => {
  const style = document.createElement("style");
  style.textContent = `
    #autora-ask-pop { position: fixed; z-index: 20002; box-sizing: border-box; width: min(300px, calc((100vw - 16px) / var(--pm-scale, 1))); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; scale: var(--pm-scale, 1); transform-origin: 0 0;
      border: 1px solid var(--autora-border-strong, rgba(255, 255, 255, .16)); border-radius: 12px; background: var(--autora-s2, #151824); box-shadow: var(--autora-shadow-lg, 0 24px 56px -14px rgba(0, 0, 0, .85)); color: var(--autora-text, #edeff5);
      font: calc(12px * var(--autora-ts, 1))/1.35 var(--autora-font, Inter, system-ui, sans-serif); }
    #autora-ask-pop [hidden] { display: none !important; }
    #autora-ask-pop-title { font-weight: 600; }
    #autora-ask-pop-sub { font-size: .92em; color: var(--autora-text-3, #8b93a3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #autora-ask-input { width: 100%; height: 30px; box-sizing: border-box; padding: 0 8px; border: 1px solid var(--autora-border-strong, rgba(255, 255, 255, .16)); border-radius: 8px; background: rgba(var(--autora-line-rgb, 255, 255, 255), .04); color: inherit; font: inherit; outline: none; }
    #autora-ask-input::placeholder { color: var(--autora-text-3, #8b93a3); }
    #autora-ask-input:focus { border-color: var(--autora-accent-light, #a7c3d6); }
    #autora-ask-pop :is(.ask-files, .ask-sugs) { display: flex; flex-direction: column; gap: 1px; }
    #autora-ask-pop :is(.ask-file, .ask-sug) { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 30px; padding: 4px 8px; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    #autora-ask-pop :is(.ask-file, .ask-sug):is(:hover, :focus-visible, .is-active) { background: var(--autora-accent-soft, rgba(127, 163, 184, .14)); color: var(--autora-accent-light, #a7c3d6); outline: none; }
    #autora-ask-pop :is(.ask-file, .ask-sug, .ask-picked) span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #autora-ask-pop svg { width: 15px; height: 15px; flex: none; color: var(--autora-text-3, #8b93a3); fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
    #autora-ask-pop .ask-sug small { flex: none; font-size: .86em; color: var(--autora-text-3, #8b93a3); }
    #autora-ask-pop .ask-picked { display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; background: var(--autora-accent-soft, rgba(127, 163, 184, .14)); }
    #autora-ask-pop .ask-picked button { border: 0; background: transparent; color: var(--autora-text-2, #a8b0bf); cursor: pointer; font: inherit; padding: 0 4px; }
    #autora-ask-foot { display: flex; gap: 6px; justify-content: flex-end; }
    #autora-ask-foot button { min-height: 28px; padding: 4px 12px; border: 0; border-radius: 8px; font: inherit; cursor: pointer; }
    #autora-ask-foot .ask-cancel { background: transparent; color: var(--autora-text-2, #a8b0bf); }
    #autora-ask-foot .ask-cancel:is(:hover, :focus-visible) { background: rgba(var(--autora-line-rgb, 255, 255, 255), .08); outline: none; }
    #autora-ask-foot .ask-send { background: var(--autora-accent, #7fa3b8); color: var(--autora-on-accent, #0e1016); font-weight: 600; }
    #autora-ask-foot .ask-send:disabled { opacity: .4; cursor: default; }
  `;
  (document.head || document.documentElement).appendChild(style);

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

  /** Says it in the chat, with what was picked: `picked` in a few words for the person, `range` the words themselves. */
  function send(instruction, picked, range, attachments = []) {
    if (!instruction && !attachments.length) return;
    // Kept so it can be offered again while typing; on this computer only, like the menu's pins. Not a question with a file.
    if (!attachments.length) store.set("asks", rememberAskList(store.get("asks", []), instruction));
    const { text, before, after } = askPick(range, picked);
    tell("ask-selection", { app, range: picked, text, before, after, instruction, ...(attachments.length ? { attachments } : {}) });
  }

  let pop = null, saved = null;
  /** Opens the box by `near` (a rectangle: the menu's row, the caret). `files`: to pick a file for the question. */
  function open(near, { files: filesMode = false } = {}) {
    close();
    const picked = pick();
    if (app === "docs") {
      const sel = window.getSelection();
      const surface = document.querySelector(".ProseMirror");
      if (sel && sel.rangeCount && surface && sel.anchorNode && surface.contains(sel.anchorNode)) saved = sel.getRangeAt(0).cloneRange();
    }
    const make = (tag, props = {}, ...kids) => { const el = document.createElement(tag); Object.assign(el, props); el.append(...kids); return el; };
    pop = make("div", { id: "autora-ask-pop" });
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", filesMode ? "Reference a file" : "Ask Autora");
    pop.append(make("div", { id: "autora-ask-pop-title", textContent: filesMode ? "Reference a file" : "Ask Autora" }));
    if (picked) pop.append(make("div", { id: "autora-ask-pop-sub", textContent: picked }));
    const input = make("input", { type: "text", id: "autora-ask-input", autocomplete: "off", placeholder: filesMode ? "Filter files or ask Autora…" : "What would you like to do?" });
    input.setAttribute("aria-label", "Instruction");
    pop.append(input);

    let files = [], matches = [], active = 0, chosen = null;
    const chosenRow = make("div", { className: "ask-picked", hidden: true });
    const fileBox = make("div", { className: "ask-files", hidden: true });
    fileBox.setAttribute("role", "listbox"); fileBox.setAttribute("aria-label", "Session files");
    /* While typing (not in the file picker): the top three of the person's earlier requests and the commands that match. Nothing is
       highlighted until ArrowDown, so Enter still sends what was typed; a request picked is put in the box to send or edit, and a
       command picked runs on the words that were picked. */
    let sugs = [], sugIdx = -1, commands = null;
    const sugBox = make("div", { className: "ask-sugs", hidden: true });
    sugBox.setAttribute("role", "listbox"); sugBox.setAttribute("aria-label", "Suggestions");
    pop.append(...(filesMode ? [chosenRow, fileBox] : [sugBox]));

    const cancel = make("button", { type: "button", className: "ask-cancel", textContent: "Cancel", onclick: close });
    const go = make("button", { type: "button", className: "ask-send", textContent: "Send", disabled: true });
    pop.append(make("div", { id: "autora-ask-foot" }, cancel, go));

    const fileNow = () => (filesMode ? (chosen || matches[active] || null) : null);
    const submit = () => {
      const f = fileNow(), said = input.value.trim(), range = saved;
      if (!f && !said) return;
      close();
      send(said || f.name, picked, range, f ? [f.id] : []);
    };
    const sync = () => { go.disabled = !(fileNow() || input.value.trim()); };
    const paintFiles = () => {
      chosenRow.textContent = ""; chosenRow.hidden = !chosen;
      if (chosen) {
        const rm = make("button", { type: "button", textContent: "×", onclick: () => { chosen = null; paintFiles(); input.focus(); } });
        rm.setAttribute("aria-label", "Remove file");
        chosenRow.append(make("span", { textContent: chosen.name }), rm);
      }
      matches = chosen ? [] : matchArtifacts(input.value, files);
      if (active >= matches.length) active = 0;
      fileBox.textContent = ""; fileBox.hidden = !matches.length;
      matches.forEach((f, i) => {
        const b = make("button", { type: "button", className: `ask-file${i === active ? " is-active" : ""}`, innerHTML: `${icon("file-text")}<span></span>` });
        b.setAttribute("role", "option"); b.setAttribute("aria-selected", String(i === active));
        b.dataset.artifact = f.id;
        b.querySelector("span").textContent = f.name;
        b.addEventListener("click", () => { chosen = f; paintFiles(); input.focus(); });
        fileBox.append(b);
      });
      sync();
    };
    const take = (s, el) => {
      if (!s) return;
      if (s.kind === "ask") {
        input.value = s.text;
        input.setSelectionRange(s.text.length, s.text.length);
        input.focus();
        sugIdx = -1;
        paintSugs();
        return;
      }
      const at = (el || input).getBoundingClientRect();
      close();
      run(s.e, at);
    };
    function paintSugs() {
      sync();
      const word = askCommandWord(input.value);
      if (word && !commands) commands = pool();
      sugs = askSuggest(input.value, store.get("asks", []), word ? find(word, commands) : []);
      if (sugIdx >= sugs.length) sugIdx = -1;
      sugBox.textContent = ""; sugBox.hidden = !sugs.length;
      sugs.forEach((s, i) => {
        const b = make("button", { type: "button", tabIndex: -1, className: `ask-sug${i === sugIdx ? " is-active" : ""}`, innerHTML: `${s.kind === "cmd" ? s.e.icon : icon("history")}<span></span><small></small>` });
        b.setAttribute("role", "option"); b.setAttribute("aria-selected", String(i === sugIdx));
        b.dataset.kind = s.kind;
        if (s.kind === "cmd") b.dataset.entry = s.e.id;
        b.querySelector("span").textContent = s.kind === "cmd" ? s.e.label : s.text;
        b.querySelector("small").textContent = s.kind === "cmd" ? "Command" : "Earlier";
        // Pressing a row must not take the caret out of the box before the click lands.
        b.addEventListener("pointerdown", (ev) => ev.preventDefault());
        b.addEventListener("click", () => take(s, b));
        sugBox.append(b);
      });
      place();
    }
    /** Under what it was asked from, or over it when there is no room; moved up as it grows. */
    const r = near || { left: 24, top: 24, bottom: 24 };
    const above = () => window.innerHeight - 8 - pop.getBoundingClientRect().height;
    function place() {
      const box = pop.getBoundingClientRect();
      const under = r.bottom + 8;
      pop.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - box.width - 8)))}px`;
      pop.style.top = `${Math.round(Math.max(8, under <= above() ? under : Math.min(above(), r.top - 8 - box.height)))}px`;
    }
    input.addEventListener("input", () => { active = 0; sugIdx = -1; if (filesMode) paintFiles(); else paintSugs(); });
    input.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (step && filesMode && matches.length) { e.preventDefault(); active = (active + step + matches.length) % matches.length; paintFiles(); return; }
      // -1 is the box itself: stepping past either end comes back to what was typed.
      if (step && !filesMode && sugs.length) { e.preventDefault(); const n = sugs.length + 1; sugIdx = ((sugIdx + 1 + step + n) % n) - 1; paintSugs(); return; }
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (sugs[sugIdx]) take(sugs[sugIdx], sugBox.children[sugIdx]); else submit(); }
      if (e.key === "Escape") { e.preventDefault(); if (sugIdx >= 0) { sugIdx = -1; paintSugs(); } else close(); }
    });
    go.addEventListener("click", submit);
    document.body.append(pop);
    place();
    if (filesMode) void tell("list-artifacts", {}).then((res) => {
      if (!pop || !pop.contains(input)) return;
      files = Array.isArray(res?.artifacts) ? res.artifacts : Array.isArray(res) ? res : [];
      paintFiles();
      place();
    });
    setTimeout(() => input.focus(), 30);
  }
  function close() {
    const hadFocus = !!(pop && document.activeElement && pop.contains(document.activeElement));
    pop?.remove(); pop = null;
    const r = saved; saved = null;
    if (!r) return;
    const surface = document.querySelector(".ProseMirror");
    if (hadFocus && surface && typeof surface.focus === "function") surface.focus({ preventScroll: true });
    try { const sel = window.getSelection(); if (sel) { sel.removeAllRanges(); sel.addRange(r); } } catch { /* the words went */ }
  }

  if (app === "docs") {
    /** A `#` or `/` about to go into the page: opens Ask Autora (or the file picker) instead, and says whether it did. */
    const typed = (key, target) => {
      if (busy() || pop || !(target instanceof Element) || mine(target) || target.closest("input, textarea, select, [role=dialog]")) return false;
      const surface = document.querySelector('.ProseMirror[contenteditable="true"]') || document.querySelector(".ProseMirror");
      const split = blockTextSplit(surface, window.getSelection());
      const kind = split && docTrigger(key, split.before, split.after, split.hasSelection);
      if (!kind) return false;
      open(caret(), { files: kind === "file" });
      return true;
    };
    document.addEventListener("keydown", (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || (e.key !== "#" && e.key !== "/")) return;
      if (typed(e.key, e.target)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    /* A phone's keyboard (Android's above all) names no key on keydown ("Unidentified"), and some layouts type `#` with AltGr or
       Option: the character still arrives as text about to be inserted, so the same `#` and `/` open it from here too. A key the
       keydown above already took never gets this far, so it never opens twice. */
    document.addEventListener("beforeinput", (e) => {
      if (e.isComposing || e.inputType !== "insertText" || (e.data !== "#" && e.data !== "/")) return;
      if (typed(e.data, e.target)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }

  return { open, close, send, isOpen: () => !!pop };
};
})();
