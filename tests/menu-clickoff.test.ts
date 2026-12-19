/**
 * A right-click menu inside an editor's frame goes when the person clicks outside the frame (the board, another piece),
 * not only when they click inside the editor (office/shim/rail.js, src/components/OfficeWindow.tsx).
 *
 * The frame never sees a press on the page around it: it only learns of one as its window losing the focus. So the menu
 * that the host opens from the piece's handle (OfficeWindow's "menu" action) has to give the frame the focus first, or a
 * click elsewhere leaves the menu standing over the document.
 *
 *   npx tsx tests/menu-clickoff.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Frame, type Page } from "playwright-core";
import { CHROME } from "./chrome";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const read = (rel: string) => fs.readFileSync(path.join(here, rel), "utf8");
const common = read("../office/shim/common.js");
const shim = read("../office/shim/rail.js");
const icons = read("../office/shim/rail-icons.js");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

// ---- No browser needed: the host focuses the frame before it asks for the menu.

await test("OfficeWindow focuses the editor's frame before it opens the menu from the handle", () => {
  const src = read("../src/components/OfficeWindow.tsx");
  const at = src.indexOf('case "menu":');
  assert.ok(at > 0, 'OfficeWindow has a "menu" action');
  // Up to the next action: a phone showing the pictures of the pages returns early, before the frame exists.
  const body = src.slice(at, src.indexOf("case ", at + 12));
  const focus = body.indexOf("frame.current?.focus()");
  const push = body.indexOf('op: "menu"');
  assert.ok(focus > 0, "the frame is focused");
  assert.ok(push > focus, "before the menu is pushed");
});

await test("the PDF editor's menu closes when its window loses the focus", () => {
  const src = read("../spectra-editor/src/autora/edittext.ts");
  const start = src.indexOf("function openMenu(");
  const body = src.slice(start, src.indexOf("\n}\n", start));
  assert.match(body, /window\.addEventListener\("blur", closeUi\)/);
  assert.match(body, /window\.removeEventListener\("blur", closeUi\)/);
});

if (!fs.existsSync(CHROME)) {
  console.log("  skip  no browser here");
  console.log(`\n${passed} passed`);
  process.exit(0);
}

// ---- In Chromium: Pages in a frame beside a strip of host page, as on the board.

const FRAME_W = 900, VIEW_W = 1200, VIEW_H = 700;
const ribbon = ["Undo (Ctrl+Z)", "Bold (Ctrl+B)", "Italic (Ctrl+I)", "Bullets", "Heading 1", "Find text in the document"]
  .map((n) => `<button data-tip="${n.toLowerCase()}" aria-label="${n}" title="${n}">${n}</button>`).join("");
const editorHtml = `<!doctype html><html><body style="margin:0;background:#111">
  <div class="ribbon"><div class="ribbon-tabs"><button class="ribbon-tab">Home</button><button class="ribbon-tab">Insert</button></div>${ribbon}</div>
  <div id="root" style="width:820px;height:560px;padding:20px">
    <div class="ProseMirror" contenteditable="true" style="background:#fff;color:#000;padding:24px;height:400px">
      <p id="p1">The quick brown fox jumps over the lazy dog.</p>
    </div>
  </div>
  <script>${common}</script><script>${icons}</script><script>${shim}</script>
</body></html>`;
const hostHtml = `<body style="margin:0;display:flex;background:#222">
  <iframe src="/office-app/docs/index.html" sandbox="allow-scripts allow-modals" style="width:${FRAME_W}px;height:${VIEW_H}px;border:0;display:block"></iframe>
  <div id="board" style="flex:1;height:${VIEW_H}px"></div>
  <script>addEventListener("message",(e)=>{const m=e.data;if(m&&m.type==="autora:office"){e.source.postMessage({type:"autora:office-result",id:m.id,ok:true,value:{}},"*");}});</script>
</body>`;

const browser = await chromium.launch({ executablePath: CHROME });
try {
  async function open(): Promise<{ page: Page; frame: Frame }> {
    const ctx = await browser.newContext({ viewport: { width: VIEW_W, height: VIEW_H } });
    const page = await ctx.newPage();
    await page.route("http://autora.test/**", (route) => {
      const url = new URL(route.request().url());
      return route.fulfill({ contentType: "text/html", body: url.pathname === "/top.html" ? hostHtml : editorHtml });
    });
    await page.goto("http://autora.test/top.html");
    const frame = page.frames().find((f) => f.url().includes("/docs/"))!;
    await frame.waitForSelector(".ProseMirror");
    await frame.waitForTimeout(300);
    return { page, frame };
  }
  const menuOpen = (frame: Frame) => frame.evaluate(() => !!document.getElementById("autora-pmenu"));
  // A press on the board beside the frame: the host page, outside the editor.
  const clickBoard = (page: Page) => page.mouse.click(FRAME_W + (VIEW_W - FRAME_W) / 2, VIEW_H / 2);

  await test("browser: a right-click menu in Pages goes on a click outside the editor", async () => {
    const { page, frame } = await open();
    const box = (await frame.locator("#p1").boundingBox())!;
    await page.mouse.click(box.x + 40, box.y + box.height / 2, { button: "right" });
    await frame.waitForSelector("#autora-pmenu");
    await clickBoard(page);
    await frame.waitForTimeout(80);
    assert.equal(await menuOpen(frame), false, "a click on the board closes the menu");
    await page.context().close();
  });

  await test("browser: the menu opened from the piece's handle goes on a click outside the editor", async () => {
    const { page, frame } = await open();
    // What OfficeWindow's "menu" action does: focus the frame, then push the menu to it.
    await page.evaluate(() => {
      const f = document.querySelector("iframe")!;
      f.focus();
      f.contentWindow!.postMessage({ type: "autora:office-push", op: "menu", payload: { x: 16, y: 16 } }, "*");
    });
    await frame.waitForSelector("#autora-pmenu");
    assert.equal(await frame.evaluate(() => !!document.activeElement?.closest("#autora-pmenu")), true, "the keys reach the menu");
    await clickBoard(page);
    await frame.waitForTimeout(80);
    assert.equal(await menuOpen(frame), false, "a click on the board closes the menu");
    await page.context().close();
  });
} finally {
  await browser.close();
}

console.log(`\n${passed} passed`);
