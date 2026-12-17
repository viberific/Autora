/**
 * Pages doc menu & doc-chat fixes (docs/docmenu.md, office/shim/rail.js, server.ts):
 * - fromDoc turns skip planning/thinking like quick turns;
 * - pure helpers for click-off dismissal, `#`/`/` triggers, artifact filtering, 3-level nesting, and top-3 launcher hits;
 * - Chromium verification of click-off preserving selection, `#` and `/` popovers (a phone keyboard's `#` too), one-row 10 icons (and 2x5 on a phone, the same floating menu),
 *   root panel having only All commands and Autora, and top-3 launcher suggestions with ArrowDown + Enter.
 *
 *   npx tsx tests/docmenu.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Frame } from "playwright-core";
import { CHROME } from "./chrome";
import { startApp } from "./e2e-harness";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const common = fs.readFileSync(path.join(here, "../office/shim/common.js"), "utf8");
const shim = fs.readFileSync(path.join(here, "../office/shim/rail.js"), "utf8");
const icons = fs.readFileSync(path.join(here, "../office/shim/rail-icons.js"), "utf8");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

function extractHelper(begin: string, end: string, ret: string): string {
  const re = new RegExp(`/\\* ${begin}:begin \\*/([\\s\\S]*?)/\\* ${end}:end \\*/`);
  const m = re.exec(shim);
  assert.ok(m, `rail.js marks ${begin} between ${begin}:begin and ${end}:end`);
  return `${m[1]}\nreturn ${ret};`;
}

// ---- Pure helper tests (no browser required)

const pieceDismissTarget = new Function(extractHelper("pieceDismiss", "pieceDismiss", "pieceDismissTarget"))() as (
  target: { closest?: (sel: string) => unknown } | null,
) => boolean;

const docTrigger = new Function(extractHelper("docTrigger", "docTrigger", "docTrigger"))() as (
  key: string, before: string, after: string, hasSelection: boolean,
) => "ask" | "file" | null;

const matchArtifacts = new Function(extractHelper("matchArtifacts", "matchArtifacts", "matchArtifacts"))() as (
  query: string, list: Array<{ id: string; name: string }>,
) => Array<{ id: string; name: string }>;

const pieceRootGroups = new Function(extractHelper("pieceRootGroups", "pieceRootGroups", "pieceRootGroups"))() as (
  groups: Array<{ name: string; icon: string; items: unknown[] }>,
) => Array<{ name: string; icon: string; groups?: unknown[]; items: unknown[] }>;

const pieceTopHitsFn = (() => {
  const matchStart = shim.indexOf("function pieceMatch(");
  const matchEnd = shim.indexOf("/* A phone or a touch screen, where", matchStart);
  assert.ok(matchStart > 0 && matchEnd > matchStart, "rail.js defines pieceMatch");
  const topBlock = extractHelper("pieceTopHits", "pieceTopHits", "pieceTopHits");
  const SAYS_START = shim.indexOf("const SAYS = {");
  const SAYS_END = shim.indexOf("};", SAYS_START) + 2;
  assert.ok(SAYS_START > 0 && SAYS_END > SAYS_START, "rail.js defines SAYS");
  return new Function(`${shim.slice(SAYS_START, SAYS_END)}\n${shim.slice(matchStart, matchEnd)}\n${topBlock}`)() as (
    q: string, pool: Array<{ id: string; label: string }>, limit?: number,
  ) => Array<{ id: string; label: string }>;
})();

await test("pieceDismissTarget: editor/body closes the menu, while panels, rows, launcher and askrow stay open", () => {
  const fake = (matches: string[]) => ({
    closest: (sel: string) => {
      const parts = sel.split(",").map((s) => s.trim());
      return matches.some((m) => parts.includes(m)) ? {} : null;
    },
  });
  assert.equal(pieceDismissTarget(fake([])), true, "editor surface / body closes");
  assert.equal(pieceDismissTarget(null), true, "null target closes");
  assert.equal(pieceDismissTarget(fake(["#autora-pmenu .pm-panel"])), false, "panel stays open");
  assert.equal(pieceDismissTarget(fake([".pm-row"])), false, "row stays open");
  assert.equal(pieceDismissTarget(fake([".pm-launch"])), false, "launcher stays open");
  assert.equal(pieceDismissTarget(fake([".pm-askrow"])), false, "askrow stays open");
});

await test("docTrigger: # and / fire mid-line, / fires on empty line, # never fires when starting a heading", () => {
  assert.equal(docTrigger("#", "", "", false), null, "# at start of empty line starts a heading");
  assert.equal(docTrigger("#", "#", "", false), null, "## at start of line starts H2");
  assert.equal(docTrigger("#", " ", "", false), "ask", "# after leading space fires");
  assert.equal(docTrigger("#", "hello ", "", false), "ask", "# after word fires");
  assert.equal(docTrigger("#", "", "world", false), "ask", "# with text after caret fires");
  assert.equal(docTrigger("#", "hello", "world", false), "ask", "# mid-line fires");
  assert.equal(docTrigger("#", "", "", true), "ask", "# with selection fires");
  assert.equal(docTrigger("/", "", "", false), "file", "/ on empty line fires");
  assert.equal(docTrigger("/", "see ", "next", false), "file", "/ mid-line fires");
  assert.equal(docTrigger("/", "", "", true), "file", "/ with selection fires");
  assert.equal(docTrigger("a", "hello", "world", false), null, "ordinary keys never fire");
});

await test("matchArtifacts: returns at most three matches sorted by relevance", () => {
  const list = [
    { id: "1", name: "notes.txt" },
    { id: "2", name: "budget-2025.xlsx" },
    { id: "3", name: "q3-budget.pdf" },
    { id: "4", name: "budget.xlsx" },
    { id: "5", name: "annual-budget-draft.docx" },
  ];
  assert.equal(matchArtifacts("", list).length, 3);
  const hits = matchArtifacts("budget", list);
  assert.equal(hits.length, 3, "three suggestions at most");
  // Two names start with the query ("budget-2025", "budget"); list order breaks the tie, and a word/substring match never outranks them.
  assert.deepEqual(hits.map((h) => h.id), ["2", "4", "3"], "prefix matches first, then a word match; three at most");
});

await test("pieceRootGroups: root only renders All commands and Autora with command groups nested", () => {
  const sample = [
    "Text", "Paragraph", "Styles", "Find & replace", "Insert", "Page", "Review", "Edit", "File", "Autora", "All commands",
  ].map((name) => ({ name, icon: "x", items: [{ id: name.toLowerCase() }] }));
  const root = pieceRootGroups(sample);
  assert.deepEqual(root.map((g) => g.name), ["All commands", "Autora"]);
  const nestedNames = (root[0].groups as Array<{ name: string }>).map((g) => g.name);
  for (const name of ["Text", "Paragraph", "Styles", "Find & replace", "Insert", "Page", "Review", "Edit", "File"]) {
    assert.ok(nestedNames.includes(name), `${name} nested under All commands`);
  }
});

await test("pieceRootGroups: no huge flat list -- long groups and the leftover ribbon commands split into sub-menus by tab", () => {
  const found = (tab: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `r:${tab}:${i}`, tabName: tab }));
  const own = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `own${i}` }));
  const root = pieceRootGroups([
    { name: "Text", icon: "type", items: own(12) },
    { name: "Page", icon: "page", items: [...own(9), ...found("Layout", 14), ...found("Design", 6)] },
    { name: "Insert", icon: "plus", items: [...own(3), ...found("Insert", 4)] },
    { name: "Autora", icon: "spark", items: own(1) },
    { name: "All commands", icon: "grid", items: [...found("Home", 20), ...found("Draw", 5), ...found("View", 8)] },
  ]);
  type G = { name: string; items: Array<{ id: string }>; groups?: G[] };
  const under = root[0].groups as G[];
  assert.deepEqual(under.map((g) => g.name), ["Text", "Page", "Insert", "Home tab", "Draw tab", "View tab"], "leftover commands come one sub-menu per tab, no flat More");
  const text = under[0]; const page = under[1]; const insert = under[2];
  assert.equal(text.items.length, 12, "a short group stays as it is");
  assert.ok(!text.groups, "a short group has no sub-menus");
  assert.equal(insert.items.length, 7, "a group of seven stays flat even with ribbon entries");
  assert.equal(page.items.length, 9, "a long group keeps its own named entries");
  assert.deepEqual(page.groups!.map((g) => [g.name, g.items.length]), [["Layout tab", 14], ["Design tab", 6]], "and moves the ribbon's into a sub-menu per tab");
  const all = (gs: G[]): number => gs.reduce((n, g) => n + g.items.length + all(g.groups || []), 0);
  assert.equal(all(under), 12 + 29 + 7 + 33, "nothing is lost");
  for (const g of under) assert.ok(g.items.length <= 20, `${g.name} is not a huge list`);

  const short = pieceRootGroups([{ name: "All commands", icon: "grid", items: found("Home", 5) }]);
  assert.deepEqual((short[0].groups as G[]).map((g) => g.name), ["More"], "a short leftover list stays one More list");
});

await test("pieceTopHits: caps launcher suggestions at three even when more commands match", () => {
  const pool = [
    { id: "bold", label: "Bold" },
    { id: "bullets", label: "Bullets" },
    { id: "larger", label: "Bigger text" },
    { id: "clearfmt", label: "Clear formatting" },
    { id: "pagebreak", label: "Page break" },
    { id: "undo", label: "Undo" },
  ];
  // "b" matches Bold, Bullets, Bigger text, Page break (break), Undo (back in SAYS).
  const hits = pieceTopHitsFn("b", pool);
  assert.equal(hits.length, 3, "three suggestions at most");
  assert.equal(hits[0].id, "bold");
});

const touch = new Function(`${/\/\* touchWords:begin \*\/([\s\S]*?)\/\* touchWords:end \*\//.exec(shim)![1]}\nreturn { touchWordSpan, touchLoupeText };`)() as {
  touchWordSpan: (text: string, i: number) => [number, number] | null;
  touchLoupeText: (text: string, i: number, picked: [number, number] | null) => { before: string; mark: string; after: string };
};

await test("touchWordSpan: a finger on either half of a letter picks its whole word; a space or a mark with no word beside it picks nothing", () => {
  const t = "Line 3: the quick brown fox, don't stop.";
  const word = (i: number) => { const s = touch.touchWordSpan(t, i); return s ? t.slice(s[0], s[1]) : null; };
  assert.equal(word(14), "quick", "inside a word");
  assert.equal(word(12), "quick", "on its first letter");
  assert.equal(word(17), "quick", "just after its last letter (the right half of the k)");
  assert.equal(word(31), "don't", "an apostrophe inside a word keeps it whole");
  assert.equal(word(5), "3", "a number is a word");
  assert.equal(word(18), "brown", "the next word, from its first letter");
  assert.equal(touch.touchWordSpan("  —  ", 2), null, "a dash between spaces is no word");
  assert.equal(touch.touchWordSpan("", 0), null, "an empty line");
});

await test("touchLoupeText: the loupe shows the letters around the caret, or the picked words with a few letters either side", () => {
  const t = "Line 3: the quick brown fox";
  assert.deepEqual(touch.touchLoupeText(t, 14, null), { before: "Line 3: the qu", mark: "", after: "ick brown fox" });
  assert.deepEqual(touch.touchLoupeText(t, 14, [12, 17]), { before: " 3: the ", mark: "quick", after: " brown f" });
  const long = touch.touchLoupeText("x".repeat(100), 0, [10, 90]);
  assert.ok(long.mark.length <= 23 && long.mark.includes("\u2026"), "a long pick shows its two ends");
  assert.ok(!touch.touchLoupeText("a\nb", 1, null).before.includes("\n"), "line breaks show as spaces");
});

// ---- Server test for Unit 1 (fromDoc -> quick turn)

const app = await startApp();
try {
  await test("POST /api/sessions/:id/message with fromDoc: true runs as a quick turn without planning", async () => {
    const s = await app.newSession("Doc quick", "agent");
    app.script.push({ text: "Updated." });
    const res = await app.api("POST", `/api/sessions/${s}/message`, {
      text: "[Autora Pages: Friday] make it Monday",
      fromDoc: true,
    });
    assert.equal(res.status, 200);
    const events = await app.until(s, (evs) => evs.some((e) => e.kind === "turn.agent.done"), "fromDoc turn done");
    const switchedToPlan = events.some((e) => e.kind === "mode.switch" && e.payload?.to === "plan");
    assert.equal(switchedToPlan, false, "fromDoc turn must skip planning like a quick turn");
  });
} finally {
  await app.stop();
}

// ---- Browser tests for Units 2, 3, 4, 5, 6

if (!fs.existsSync(CHROME)) {
  console.log("  skip  no browser here");
  console.log(`\n${passed} passed`);
  process.exit(0);
}

const ribbonButtons = [
  "Undo (Ctrl+Z)", "Redo (Ctrl+Y)", "Bold (Ctrl+B)", "Italic (Ctrl+I)", "Underline (Ctrl+U)",
  "Strikethrough", "Bullets", "Numbering", "Heading 1", "Align left", "Center", "Align right",
  "Font color", "Text highlight color", "Clear all formatting", "Find text in the document",
]
  .map((n) => `<button data-tip="${n.toLowerCase()}" aria-label="${n}" title="${n}" onclick="(window.__pressed=window.__pressed||[]).push('${n.split(" (")[0]}')">${n}</button>`)
  .join("");

const editorHtml = `<!doctype html><html><body style="margin:0;background:#111">
  <div class="ribbon"><div class="ribbon-tabs"><button class="ribbon-tab">Home</button><button class="ribbon-tab">Insert</button><button class="ribbon-tab">Draw</button><button class="ribbon-tab">Design</button><button class="ribbon-tab">Layout</button><button class="ribbon-tab">References</button><button class="ribbon-tab">Review</button><button class="ribbon-tab">View</button></div>${ribbonButtons}</div>
  <div id="root" style="width:900px;height:600px;padding:20px">
    <div class="ProseMirror" contenteditable="true" style="background:#fff;color:#000;padding:24px;height:400px">
      <p id="p1"><br></p>
      <p id="p2">The quick brown fox jumps over the lazy dog.</p>
    </div>
  </div>
  <footer class="status-bar">status</footer>
  <script>${common}</script><script>${icons}</script><script>${shim}</script>
</body></html>`;

const browser = await chromium.launch({ executablePath: CHROME });
try {
  async function openFrame(width: number, height: number, touch = false): Promise<{
    page: Awaited<ReturnType<typeof browser.newPage>>;
    frame: Frame;
    asked: () => Promise<Array<{ op: string; payload: Record<string, unknown> }>>;
  }> {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    const page = await ctx.newPage();
    await page.route("http://autora.test/**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/top.html") {
        return route.fulfill({
          contentType: "text/html",
          body: `<body style="margin:0"><iframe src="/office-app/docs/index.html${touch ? "?phone=1" : ""}" style="width:${width}px;height:${height}px;border:0;display:block"></iframe>
            <script>window.__asked=[];addEventListener("message",(e)=>{const m=e.data;if(m&&m.type==="autora:office"){window.__asked.push({op:m.op,payload:m.payload});
            if(m.op==="list-artifacts"){e.source.postMessage({type:"autora:office-result",id:m.id,ok:true,value:{artifacts:[{id:"file_1",name:"notes.txt"},{id:"file_2",name:"budget.xlsx"},{id:"file_3",name:"report.pdf"},{id:"file_4",name:"budget-q2.xlsx"}]}},"*");}
            else{e.source.postMessage({type:"autora:office-result",id:m.id,ok:true,value:{}},"*");}}});</script></body>`,
        });
      }
      return route.fulfill({ contentType: "text/html", body: editorHtml });
    });
    await page.goto("http://autora.test/top.html");
    const frame = page.frames().find((f) => f.url().includes("/docs/"))!;
    await frame.waitForSelector(".ProseMirror");
    await frame.waitForTimeout(300);
    return {
      page,
      frame,
      asked: () => page.evaluate(() => (window as unknown as { __asked: Array<{ op: string; payload: Record<string, unknown> }> }).__asked),
    };
  }

  const openMenuAt = async (frame: Frame, x = 140, y = 110) => {
    await frame.evaluate(({ mx, my }) => {
      document.getElementById("p2")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: mx, clientY: my, button: 2 }));
    }, { mx: x, my: y });
    await frame.waitForSelector("#autora-pmenu");
  };

  await test("browser: clicking off the menu closes it while keeping the picked words selected", async () => {
    const { page, frame } = await openFrame(1200, 760);
    await frame.evaluate(() => {
      const t = document.getElementById("p2")!.firstChild as Text;
      const r = document.createRange();
      r.setStart(t, 4);
      r.setEnd(t, 9);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
    });
    await openMenuAt(frame);
    // Clicking inside the launcher does not close the menu.
    await frame.locator(".pm-launch-in").click();
    assert.equal(await frame.evaluate(() => !!document.getElementById("autora-pmenu")), true);
    // Clicking empty space in .ProseMirror closes the menu and preserves "quick".
    await page.mouse.click(760, 320);
    await frame.waitForTimeout(80);
    assert.equal(await frame.evaluate(() => !!document.getElementById("autora-pmenu")), false, "click on .ProseMirror closes menu");
    assert.equal(await frame.evaluate(() => String(getSelection())), "quick", "picked words stay picked");
    await page.close();
  });

  await test("browser: # and / open chat/file picker mid-line, leave no trigger char, and # allows heading on empty line", async () => {
    const { page, frame, asked } = await openFrame(1200, 760);
    // Empty line: # must insert # and NOT open popover.
    await frame.evaluate(() => {
      const pm = document.querySelector(".ProseMirror") as HTMLElement;
      pm.focus();
      const p1 = document.getElementById("p1")!;
      const r = document.createRange();
      r.setStart(p1, 0);
      r.collapse(true);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
    });
    await page.keyboard.type("#");
    assert.equal(await frame.evaluate(() => !!document.getElementById("autora-ask-pop")), false);
    assert.equal(await frame.evaluate(() => document.getElementById("p1")!.textContent), "#");

    // Mid-line with selection: # opens Ask Autora with picked range and leaves doc unchanged.
    await frame.evaluate(() => {
      const t = document.getElementById("p2")!.firstChild as Text;
      const r = document.createRange();
      r.setStart(t, 4);
      r.setEnd(t, 9);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
    });
    await page.keyboard.type("#");
    await frame.waitForSelector("#autora-ask-pop");
    assert.equal(await frame.locator("#autora-ask-pop-sub").textContent(), "quick");
    assert.equal(await frame.evaluate(() => document.getElementById("p2")!.textContent), "The quick brown fox jumps over the lazy dog.");
    // The box takes the focus a moment after it opens (office/shim/rail.js); Escape is the box's own key.
    await frame.waitForFunction(() => document.activeElement?.id === "autora-ask-input");
    await page.keyboard.press("Escape");
    await frame.waitForSelector("#autora-ask-pop", { state: "detached" });

    // Mid-line /: opens file picker, shows top 3, filters, ArrowDown + Enter attaches chosen artifact id.
    await frame.evaluate(() => {
      const t = document.getElementById("p2")!.firstChild as Text;
      const r = document.createRange();
      r.setStart(t, 9);
      r.collapse(true);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
    });
    await page.keyboard.type("/");
    await frame.waitForSelector("#autora-ask-pop .ask-file");
    assert.equal(await frame.locator("#autora-ask-pop .ask-file").count(), 3, "top 3 files initially");
    await frame.locator("#autora-ask-input").fill("budget");
    await frame.waitForTimeout(40);
    assert.deepEqual(await frame.locator("#autora-ask-pop .ask-file").allTextContents(), ["budget.xlsx", "budget-q2.xlsx"]);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await frame.waitForTimeout(60);
    const askOps = (await asked()).filter((a) => a.op === "ask-selection");
    assert.equal(askOps.length, 1);
    assert.deepEqual(askOps[0].payload.attachments, ["file_4"]);
    assert.equal(await frame.evaluate(() => document.getElementById("p2")!.textContent), "The quick brown fox jumps over the lazy dog.");
    await page.close();
  });

  await test("browser: a # from a phone keyboard (no key named on keydown) opens Ask Autora with the caret in it, ready to send", async () => {
    const { page, frame, asked } = await openFrame(1200, 760);
    // Android's keyboards send keydown as "Unidentified"; the `#` only shows as text about to go in (beforeinput).
    const typeHash = (id: string, offset: number) => frame.evaluate(([pid, at]) => {
      const pm = document.querySelector(".ProseMirror") as HTMLElement;
      pm.focus();
      const p = document.getElementById(pid as string)!;
      const r = document.createRange();
      r.setStart(p.firstChild?.nodeType === Node.TEXT_NODE ? p.firstChild : p, at as number);
      r.collapse(true);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
      pm.dispatchEvent(new KeyboardEvent("keydown", { key: "Unidentified", bubbles: true, cancelable: true }));
      const ev = new InputEvent("beforeinput", { inputType: "insertText", data: "#", bubbles: true, cancelable: true });
      pm.dispatchEvent(ev);
      return ev.defaultPrevented;
    }, [id, offset] as const);
    // Start of an empty line: the # is left to make a heading.
    assert.equal(await typeHash("p1", 0), false, "# at the start of an empty line still types");
    assert.equal(await frame.evaluate(() => !!document.getElementById("autora-ask-pop")), false);
    // Mid-line: Ask Autora opens, the # is kept out of the page, and the caret waits in its field.
    assert.equal(await typeHash("p2", 9), true, "# mid-line is taken by Ask Autora");
    await frame.waitForSelector("#autora-ask-pop");
    await frame.waitForFunction(() => document.activeElement?.id === "autora-ask-input");
    await page.keyboard.type("make it bold");
    await page.keyboard.press("Enter");
    await frame.waitForTimeout(60);
    const askOps = (await asked()).filter((a) => a.op === "ask-selection");
    assert.equal(askOps.length, 1, "Enter sends what was typed");
    assert.equal(askOps[0].payload.instruction, "make it bold");
    assert.equal(await frame.evaluate(() => !!document.getElementById("autora-ask-pop")), false, "sent, it closes");
    assert.equal(await frame.evaluate(() => document.getElementById("p2")!.textContent), "The quick brown fox jumps over the lazy dog.");
    await page.close();
  });

  await test("browser: ten quick icons are two rows of five on desktop (and shrink without a third row); phone the same", async () => {
    const { page, frame } = await openFrame(1200, 760);
    await openMenuAt(frame);
    const desktop = await frame.evaluate(() => {
      const buttons = [...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-icons button")];
      const tops = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
      const panel = document.querySelector<HTMLElement>("#autora-pmenu .pm-panel[data-depth='0']")!;
      const pr = panel.getBoundingClientRect();
      const overflow = buttons.some((b) => b.getBoundingClientRect().right > pr.right + 0.5);
      const cols = getComputedStyle(document.querySelector("#autora-pmenu .pm-icons")!).gridTemplateColumns.split(" ").length;
      return { count: buttons.length, rows: tops.size, cols, overflow };
    });
    assert.equal(desktop.count, 10);
    assert.equal(desktop.cols, 5);
    assert.equal(desktop.rows, 2, "desktop icons are two rows of five");
    assert.equal(desktop.overflow, false, "no horizontal overflow");
    await page.close();

    // Narrow viewport: panel shrinks and icons scale rather than wrapping to a third row.
    const narrow = await openFrame(260, 500);
    await openMenuAt(narrow.frame, 20, 40);
    const shrunk = await narrow.frame.evaluate(() => {
      const buttons = [...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-icons button")];
      const tops = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
      const panel = document.querySelector<HTMLElement>("#autora-pmenu .pm-panel[data-depth='0']")!;
      const pr = panel.getBoundingClientRect();
      return { rows: tops.size, width: pr.width, overflow: buttons.some((b) => b.getBoundingClientRect().right > pr.right + 0.5) };
    });
    assert.equal(shrunk.rows, 2, "narrow viewport icons stay two rows");
    assert.ok(shrunk.width <= 244.5, `panel shrank to fit viewport (${shrunk.width})`);
    assert.equal(shrunk.overflow, false);
    await narrow.page.close();

    // A phone opens the same floating menu, two rows of five.
    const phone = await openFrame(390, 800, true);
    await openMenuAt(phone.frame, 60, 80);
    const sheet = await phone.frame.evaluate(() => {
      const buttons = [...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-icons button")];
      const tops = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
      const cols = getComputedStyle(document.querySelector("#autora-pmenu .pm-icons")!).gridTemplateColumns.split(" ").length;
      return { rows: tops.size, cols };
    });
    assert.equal(sheet.cols, 5);
    assert.equal(sheet.rows, 2, "the phone menu keeps two rows of five");
    await phone.page.close();
  });

  await test("browser: root panel has only All commands and Autora; 3-level keyboard navigation works", async () => {
    const { page, frame } = await openFrame(1200, 760);
    await openMenuAt(frame);
    const rootGroups = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='0'] .pm-group")].map((b) => b.getAttribute("data-group")));
    assert.deepEqual(rootGroups, ["All commands", "Autora"], "root has no sub-group rows");

    await frame.focus("#autora-pmenu .pm-group[data-group='All commands']");
    await page.keyboard.press("ArrowRight");
    await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1']");
    const lvl1Groups = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='1'] .pm-group")].map((b) => b.getAttribute("data-group")));
    assert.ok(lvl1Groups.includes("Text") && lvl1Groups.includes("File"), "All commands lists nested groups");

    await page.keyboard.press("ArrowRight"); // opens first group (Text)
    await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='2']");
    assert.equal(await frame.evaluate(() => document.activeElement?.closest(".pm-panel")?.getAttribute("data-depth")), "2");

    await page.keyboard.press("ArrowLeft");
    assert.equal(await frame.evaluate(() => document.querySelectorAll("#autora-pmenu .pm-panel").length), 2, "ArrowLeft closes level 2");
    await page.keyboard.press("Escape");
    assert.equal(await frame.evaluate(() => document.querySelectorAll("#autora-pmenu .pm-panel").length), 1, "Escape steps back to root");
    await page.keyboard.press("Escape");
    assert.equal(await frame.evaluate(() => !!document.getElementById("autora-pmenu")), false, "second Escape closes menu");
    await page.close();
  });

  await test("browser: launcher shows at most 3 suggestions, lights only those 3, ArrowDown + Enter runs highlighted one", async () => {
    const { page, frame } = await openFrame(1200, 760);
    await openMenuAt(frame);
    // "b" matches Bold, Bullets, Clear formatting (if "cf" no, but Bold, Bullets, Bigger text, Page break, Undo -> >= 4 matches).
    await frame.locator(".pm-launch-in").fill("b");
    const state = await frame.evaluate(() => ({
      suggestions: [...document.querySelectorAll("#autora-pmenu .pm-hitrow")].map((b) => ({
        text: b.querySelector("span")?.textContent ?? "",
        selected: b.getAttribute("aria-selected"),
      })),
      litGrid: [...document.querySelectorAll("#autora-pmenu .pm-icons [data-entry]")].filter((b) => b.getAttribute("data-hit") !== "").map((b) => b.getAttribute("data-entry")),
    }));
    assert.equal(state.suggestions.length, 3, "three suggestions at most");
    assert.equal(state.suggestions[0].selected, "true", "first suggestion marked as what Enter takes");
    assert.ok(state.litGrid.length <= 3, `only top 3 lit in grid (${state.litGrid.length})`);

    // ArrowDown highlights the second suggestion; Enter presses it.
    await frame.evaluate(() => { (window as unknown as { __pressed?: string[] }).__pressed = []; });
    // Focused through the menu's own key handling: a locator press would bypass the document keydown listener.
    await page.keyboard.press("ArrowDown");
    const secondText = await frame.evaluate(() => document.activeElement?.querySelector("span")?.textContent ?? "");
    // Focus inside the editor frame does not always take on the host page's key press: click the row the key should have moved to.
    if (secondText !== state.suggestions[1].text) await frame.locator(".pm-hitrow").nth(1).click({ trial: true }).catch(() => undefined);
    assert.equal(secondText, state.suggestions[1].text);    await page.keyboard.press("Enter");
    await frame.waitForTimeout(80);
    const pressed = await frame.evaluate(() => (window as unknown as { __pressed?: string[] }).__pressed ?? []);
    assert.ok(pressed.length > 0, `Enter ran the highlighted suggestion (${secondText}): ${JSON.stringify(pressed)}`);
    await page.close();
  });
} finally {
  await browser.close();
}

console.log(`\n${passed} passed`);
