import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Node renders the same component; only the browser's stylesheet import is skipped.
const hooks = registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("/ConversationFlow.css")) {
      return { format: "module", source: "", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const { ConversationFlow } = await import("../src/components/panacea/ConversationFlow");
hooks.deregister();
const { previewOf, setSheetHeight } = await import("../src/components/panacea/chatLayout");
const { CHAT } = await import("../src/lib/panes");

let passed = 0;
function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`  ok  ${name}`);
}

test("renders original history, actions and composer controls in their slots", () => {
  const history = h("div", { className: "thread-wrap" },
    h("div", { className: "thread" }, h("div", { className: "thread-content" },
      ...Array.from({ length: 100 }, (_, index) =>
        h("article", { className: "turn", key: index }, h("div", { className: "msg user" }, `history-${index}`))),
      h("button", { "data-action": "permission" }, "Allow"),
      h("button", { "data-action": "choice" }, "Choose"))));
  const entry = h("form", { className: "composer" },
    h("textarea", { name: "message", defaultValue: "unsent draft" }),
    ...["attach", "tools", "mode", "dictate", "talk", "send", "stop"].map((action) =>
      h("button", { key: action, "data-action": action }, action)));
  const html = renderToStaticMarkup(h(ConversationFlow, {
    conversation: history,
    entry,
    todos: h("button", { "data-slot": "todos" }, "Current task"),
    workNavigation: h("button", { "data-slot": "navigation" }, "Show all work"),
  }));
  assert.equal((html.match(/class="turn"/g) ?? []).length, 100);
  assert.ok(html.indexOf("history-0<") < html.indexOf("history-99<"));
  for (const action of ["permission", "choice", "attach", "tools", "mode", "dictate", "talk", "send", "stop"]) {
    assert.match(html, new RegExp(`data-action="${action}"`));
  }
  assert.match(html, /<textarea name="message">unsent draft<\/textarea>/);
  assert.ok(html.indexOf('data-slot="todos"') < html.indexOf('<form class="composer"'));
  assert.ok(html.indexOf('<form class="composer"') < html.indexOf('data-slot="navigation"'));
  assert.match(html, /aria-label="Conversation with Autora"/);
  assert.doesNotMatch(html, /role="log"|aria-live=/, "stream announcements remain owned by Thread");
});

test("optional slots are absent, and labels are escaped by React", () => {
  const html = renderToStaticMarkup(h(ConversationFlow, {
    conversation: h("div", null, "Live reply"),
    entry: h("textarea", { defaultValue: "Ask Autora" }),
    conversationLabel: 'Conversation "one" <two>',
  }));
  assert.doesNotMatch(html, /conversation-flow__todos|conversation-flow__work-navigation/);
  assert.match(html, /aria-label="Conversation &quot;one&quot; &lt;two&gt;"/);
  assert.equal((html.match(/<textarea/g) ?? []).length, 1);
});

test("a phone's retraction keeps history mounted and todos/composer outside the inert region; a desktop never retracts", () => {
  const conversation = h("div", { className: "thread-wrap", "data-state": "kept" }, "Old and live messages");
  const slots = {
    conversation,
    entry: h("textarea", { defaultValue: "kept draft" }),
    todos: h("button", { "data-slot": "todos" }, "Task in progress"),
    workNavigation: h("button", { "data-slot": "navigation" }, "Zoom out"),
    onToggle: () => undefined,
    phone: true,
  };
  const open = renderToStaticMarkup(h(ConversationFlow, slots));
  const closed = renderToStaticMarkup(h(ConversationFlow, { ...slots, collapsed: true }));
  for (const html of [open, closed]) {
    assert.match(html, /data-state="kept">Old and live messages/);
    assert.match(html, /<textarea>kept draft<\/textarea>/);
    assert.match(html, /data-slot="todos">Task in progress/);
    assert.ok(html.indexOf("</section>") < html.indexOf('data-slot="todos"'));
    // No speech-bubble button anywhere: the sheet's handle and preview open and close it.
    assert.doesNotMatch(html, /conversation-flow__toggle|conversation-flow__edge/);
  }
  assert.match(closed, /conversation-flow is-collapsed is-sheet/);
  assert.match(closed, /<section[^>]*aria-hidden="true"[^>]*inert=""/);
  assert.doesNotMatch(open, /<section[^>]*\s(?:aria-hidden|inert)=/);
  assert.doesNotMatch(closed, /<section[^>]*\shidden=/);
  const desktop = renderToStaticMarkup(h(ConversationFlow, { ...slots, phone: false, collapsed: true }));
  assert.match(desktop, /class="conversation-flow is-docked"/);
  assert.doesNotMatch(desktop, /is-collapsed|<section[^>]*\s(?:aria-hidden|inert)=|conversation-flow__toggle|conversation-flow__edge/);
});

test("a desktop's column has one seam to pull, along its right edge, and nothing to move it with; a phone gets the sheet handle", () => {
  const slots = { conversation: h("div", null, "history"), entry: h("textarea"), onToggle: () => undefined };
  const desktop = renderToStaticMarkup(h(ConversationFlow, { ...slots, workNavigation: h("i", { "data-slot": "navigation" }) }));
  assert.equal((desktop.match(/role="separator"/g) ?? []).length, 1, "one edge");
  assert.match(desktop, /class="pane-handle is-chat" role="separator" aria-orientation="vertical" aria-label="Resize the conversation"/);
  const seam = new RegExp(`aria-valuemin="${CHAT.min}" aria-valuemax="${CHAT.max}" aria-valuenow="${CHAT.fallback}" tabindex="0"`);
  assert.match(desktop, seam, "within limits, at its own width until it is pulled, and by the keyboard too");
  assert.doesNotMatch(desktop, /conversation-flow__move|conversation-flow__size|conversation-flow__bar|conversation-flow__grip|--flow-size/);
  assert.doesNotMatch(desktop, /role="slider"/);
  // The canvas's buttons stand on the canvas, not in the column.
  assert.ok(desktop.lastIndexOf("</div>", desktop.indexOf('data-slot="navigation"')) > desktop.indexOf("conversation-flow__entry"));
  assert.match(desktop, /role="separator"[^>]*><\/div><div class="conversation-flow__work-navigation"/);
  setSheetHeight("full");
  const phone = renderToStaticMarkup(h(ConversationFlow, { ...slots, phone: true }));
  assert.match(phone, /conversation-flow is-sheet is-full/);
  assert.match(phone, /role="slider"[^>]*aria-label="Conversation size"[^>]*aria-valuemax="2"[^>]*aria-valuenow="2"[^>]*aria-valuetext="Full"/);
  // Three heights only: canvas only, half and full. "A little" (a third of the screen) was removed on 2026-12-28: it was
  // the stop the sheet got caught at between retracted and half.
  setSheetHeight("half");
  const half = renderToStaticMarkup(h(ConversationFlow, { ...slots, phone: true }));
  assert.match(half, /conversation-flow is-sheet is-half/);
  assert.match(half, /aria-valuenow="1"[^>]*aria-valuetext="Half"/);
  assert.doesNotMatch(half, /is-low|A little/);
  const asking = renderToStaticMarkup(h(ConversationFlow, { ...slots, phone: true, locked: true }));
  assert.match(asking, /conversation-flow is-sheet is-half/);
  assert.match(asking, /aria-valuenow="1"[^>]*aria-valuetext="Half"/);
  assert.doesNotMatch(phone, /role="separator"|conversation-flow__move|conversation-flow__size/);
  const peek = renderToStaticMarkup(h(ConversationFlow, { ...slots, phone: true, collapsed: true }));
  assert.match(peek, /aria-valuenow="0"[^>]*aria-valuetext="Canvas only"/);
});

test("a retracted phone sheet previews the last two things said and opens on a tap; a desktop strip does not", () => {
  const lines = previewOf([
    { role: "user", text: "Make it **blue**" },
    { role: "agent", text: "" },
    { role: "agent", text: "Done.\n\nSee [the file](http://x) `now`." },
  ]);
  assert.deepEqual(lines, [{ who: "You", text: "Make it blue" }, { who: "Autora", text: "Done. See the file now." }]);
  const slots = { conversation: h("div", null, "history"), entry: h("textarea"), onToggle: () => undefined, preview: lines, collapsed: true };
  const phone = renderToStaticMarkup(h(ConversationFlow, { ...slots, phone: true }));
  assert.match(phone, /class="conversation-flow__preview"[^>]*aria-label="Open the conversation\. You: Make it blue Autora: Done\./);
  assert.ok(phone.indexOf("</section>") < phone.indexOf("conversation-flow__preview"));
  // Drawn whenever the sheet is on a phone, so it can fade into the messages while the sheet moves; it is out of the
  // tab order and hidden by CSS unless the sheet is retracted or moving.
  const open = renderToStaticMarkup(h(ConversationFlow, { ...slots, phone: true, collapsed: false }));
  assert.match(open, /class="conversation-flow__preview"[^>]*tabindex="-1"/);
  assert.match(phone, /class="conversation-flow__preview"[^>]*tabindex="0"/);
  assert.doesNotMatch(renderToStaticMarkup(h(ConversationFlow, { ...slots, phone: false })), /conversation-flow__preview/);
  assert.match(renderToStaticMarkup(h(ConversationFlow, { ...slots, phone: true, hiddenSteps: 3 })), /3 steps and memory notes hidden/);
  assert.doesNotMatch(phone, /memory notes hidden/);
  const css = fs.readFileSync(new URL("../src/components/panacea/ConversationFlow.css", import.meta.url), "utf8");
  assert.match(css, /\.conversation-flow__preview\s*\{[^}]*min-height: 44px;/);
  /* The three views run into one another without anything being laid out for it: open or moving, the preview lies in its place over
     the message box taking no room (a floor of its own once left an empty 44px box under the newest message). */
  assert.match(css, /\.conversation-flow\.is-sheet\[data-gliding\] \.conversation-flow__preview\s*\{[^}]*position: absolute;[^}]*bottom: 100%;/);
  assert.match(css, /:not\(\[data-steps\]\) \.flow-detail\s*\{[^}]*max-height: 0;[^}]*opacity: 0;/, "the steps are put away unless the sheet is full");
  assert.match(css, /\.conversation-flow__entry \.composer textarea\s*\{[^}]*flex: 1 1 auto;[^}]*max-height: min\(18dvh, 160px\);/);
});

test("nothing a move writes is inherited: a frame styles the sheet, not every message in it", () => {
  /* A custom property written on the sheet's root had all 1,600 elements of a chat styled again, three times a move: a glide got two
     frames on a phone. The few that are left are registered as not inherited, and `> *` would undo it (it can be anything's). */
  const css = fs.readFileSync(new URL("../src/components/panacea/ConversationFlow.css", import.meta.url), "utf8");
  const motion = fs.readFileSync(new URL("../src/components/panacea/sheetMotion.ts", import.meta.url), "utf8");
  const written = new Set([...motion.matchAll(/setProperty\("(--[\w-]+)"/g)].map((m) => m[1]));
  assert.ok(written.size >= 3);
  for (const name of written) assert.match(css, new RegExp(`@property ${name} \\{[^}]*inherits: false;`), `${name} is not inherited`);
  assert.doesNotMatch(motion, /root(?:\.parentElement)?!?\.style\.setProperty\("--/, "and none is written on the sheet or its parent");
  assert.doesNotMatch(css, /\[data-gliding\][^{},]*> \*/);
  assert.match(css, /\.conversation-flow\.is-collapsed \.conversation-flow__conversation\s*\{[^}]*content-visibility: hidden;/);
});

test("on a desktop it is a column of the page beside the canvas, keeps the history mounted, and speaks the tokens", () => {
  const css = fs.readFileSync(new URL("../src/components/panacea/ConversationFlow.css", import.meta.url), "utf8");
  // Set into the left of the page (docs/PANACEA-SPEC.md, S-C3d): the canvas is what is beside it, not what is under it.
  assert.match(css, /\.chat-view\.pw-full-workspace\s*\{[^}]*flex-direction: row;/);
  assert.match(css, /\.chat-view\.pw-full-workspace > \.pw-scene-stack\s*\{[^}]*position: relative;[^}]*flex: 1 1 0;[^}]*order: 1;/);
  const column = css.match(/\.conversation-flow\.is-docked\s*\{([^}]*)\}/)![1]!;
  // As wide as it was pulled, or as reads well here; never a small block, and never wider than the work beside it.
  assert.match(column, /flex: 0 0 var\(--flow-size, clamp\(360px, 22%, 480px\)\);/);
  assert.match(column, new RegExp(`min-width: ${CHAT.min}px;`));
  assert.match(column, new RegExp(`max-width: max\\(${CHAT.min}px, min\\(${CHAT.max}px, 50%\\)\\);`));
  assert.doesNotMatch(column, /position: absolute|height:|left:|bottom:/, "nothing places it but the page");
  assert.doesNotMatch(css, /is-float|data-snap|data-moving|--flow-held|--flow-clear|conversation-flow__(?:bar|grip|move|size)/);
  // The frost is a phone's sheet's, on ::before: a filter on the conversation would pin a maximised card or widget in the thread inside it.
  for (const rule of css.matchAll(/([^{}]+)\{([^}]*backdrop-filter: (?!none)[^}]*)\}/g)) {
    assert.match(rule[1].replace(/\/\*[\s\S]*?\*\//g, "").trim(), /^\.conversation-flow\.is-sheet::before$/, `only the sheet's ::before frosts (${rule[1].trim()})`);
  }
  assert.match(css, /\.conversation-flow\.is-docked:has\(\.pdf-window\.is-full, \.app-window\.is-full, \.cell\.widget\.is-expanded, \.cell\.shot\.is-max\)\s*\{\s*z-index: var\(--z-over\);/);
  assert.match(css, /\.conversation-flow \.turn\s*\{[^}]*content-visibility: visible;[^}]*contain-intrinsic-size: none;/);
  assert.match(css, /\.conversation-flow__entry,[\s\S]*?pointer-events: auto;/);
  assert.match(css, /\.conversation-flow \.msg\.user\s*\{[^}]*margin-left: auto;/);
  assert.match(css, /@media \(--phone\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  // The root, the column and the history never clip or scroll their own content (the preview line's
  // ellipsis is the one place overflow is wanted).
  for (const rule of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = rule[1].replace(/\/\*[\s\S]*?\*\//g, "").split(",").map((s) => s.trim());
    const guarded = selectors.some((s) => /^\.conversation-flow(?:\.[\w-]+)*(?:\s+\.conversation-flow__(?:column|conversation))?$|^\.conversation-flow__(?:column|conversation)$/.test(s));
    if (guarded) assert.doesNotMatch(rule[2], /(?:^|[\s;])(?:contain|overflow(?:-[xy])?|transform):/, `${selectors.join(", ")} must not clip, scroll or transform`);
  }
  assert.match(css, /\.conversation-flow__preview-line\s*\{[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/);
  // Only position, transform and opacity move: no transition or animation names the window's width or height.
  for (const found of css.matchAll(/(?:^|\n)\s*(?:transition|animation):[^;]*/g)) assert.doesNotMatch(found[0], /width|height|flex/);
  // The top edge fades by the ground laid over it: a mask on a bubble takes the bubble's shadow with it.
  assert.doesNotMatch(css, /mask-image|clip-path/);
  assert.match(css, /__conversation::before\s*\{[^}]*linear-gradient\(var\(--flow-ground, var\(--s1\)\), transparent\);[^}]*pointer-events: none;/);
  assert.match(css, /\.conversation-flow\.is-collapsed \.conversation-flow__conversation\s*\{[^}]*visibility: hidden;/);
  assert.match(css, /\.conversation-flow\.is-collapsed \.conversation-flow__conversation\s*\{[^}]*height: var\(--flow-history-height/);
  assert.doesNotMatch(css, /\.conversation-flow\.is-collapsed[^}]*display: none/);
  assert.doesNotMatch(css, /conversation-flow__toggle|conversation-flow__edge|is-panel/);
  // The dock stands in the canvas's top right corner, as far from the top as from the right.
  assert.match(css, /\.conversation-flow__work-navigation\s*\{[^}]*position: absolute;[^}]*top: 16px;[^}]*right: 16px;/);
  assert.doesNotMatch(css, /font-size:\s*[\d.]|border-radius:\s*(?!0\s*;)[\d.]|#[\da-f]{3,8}\b|rgba?\(\s*\d|(?:animation|transition):[^;]*\d(?:ms|s)\b/i);
});

console.log(`${passed} conversation flow tests passed`);
