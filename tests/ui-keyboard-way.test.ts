/**
 * Every tool without a mouse (docs/PANACEA-SPEC.md, S-Y1), in a real browser with the real editors: the keyboard gets into a piece,
 * opens its menu, and gets out again. In Documents and Sheets Tab is the editor's (an indent, the next cell), so Escape twice and then
 * Tab is the way out; a game's scene is a stop of its own, where the editor had only an empty preview behind it.
 *
 * Needs the editors built (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-keyboard-way.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
async function waitFor(what: string, ok: () => Promise<boolean>, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await ok().catch(() => false)) return;
  throw new Error(`timed out waiting for ${what}`);
}
const inFrame = (page: Page) => page.evaluate(() => document.activeElement?.tagName === "IFRAME");
/** Tab from the canvas until the piece's frame has the keys. */
async function into(page: Page) {
  // The browser hands the keys to a frame a moment after the press, and a busy machine is slower at it than twelve presses are.
  await waitFor("Tab to reach the editor", async () => {
    await page.evaluate(() => document.querySelector<HTMLElement>(".pa-window")!.focus());
    for (let i = 0; i < 12; i += 1) { await page.keyboard.press("Tab"); await sleep(60); if (await inFrame(page)) return true; }
    return false;
  });
}
const ring = (page: Page) => page.evaluate(() => { const c = getComputedStyle(document.querySelector(".pa-window")!, "::after"); return c.content === "none" ? "" : c.borderTopWidth; });
/** Tab until the frame lets go; how many presses that took. */
async function out(page: Page, max: number) {
  for (let i = 1; i <= max; i += 1) { await page.keyboard.press("Tab"); await sleep(60); if (!(await inFrame(page))) return i; }
  return 0;
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html") || !fs.existsSync("dist/office") || !fs.existsSync("dist/gdevelop-editor/index.html")) { console.log("  skip  the editors are not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const open = async (s: string) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".pw-engine iframe.pdf-frame", { timeout: 30_000 });
    return { page, frame: (await (await page.$("iframe.pdf-frame"))!.contentFrame())! };
  };
  try {
    await test("Documents: Tab indents, and Escape twice then Tab goes on to what is next", async () => {
      const s = await app.newSession("Words", "build");
      await app.api("POST", `/api/sessions/${s}/new`, { kind: "docx" });
      const { page, frame } = await open(s);
      await frame.waitForSelector(".tiptap p", { timeout: 40_000 });
      await sleep(1500);
      await into(page);
      await page.keyboard.type("one");
      await page.keyboard.press("Tab");
      await page.keyboard.type("two");
      await waitFor("the words with a tab between them", async () => /one\s+two/.test(await frame.locator(".tiptap").innerText()));
      await page.keyboard.press("Escape");
      await page.keyboard.press("Tab");
      await page.keyboard.type("three");
      assert.match(await frame.locator(".tiptap").innerText(), /two\s+three/, "one Escape changes nothing: a menu is put away with it all the time");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      assert.ok(await out(page, 8), "the keys are out of the document");
      assert.doesNotMatch(await frame.locator(".tiptap").innerText(), /three\s*\t/, "and no tab was typed on the way");
      await page.close();
    });

    await test("the canvas shows that the keys are on it when Tab brought them, not when a menu opened with the mouse gives them back", async () => {
      const s = await app.newSession("Canvas", "build");
      await app.api("POST", `/api/sessions/${s}/new`, { kind: "pptx" });
      const { page } = await open(s);
      const board = (await page.locator(".pa-window").boundingBox())!;
      await page.mouse.click(board.x + board.width / 2, board.y + board.height - 12, { button: "right" });
      await page.waitForSelector(".pa-board-menu", { timeout: 5_000 });
      await page.keyboard.press("Escape");
      await waitFor("the menu to go", async () => (await page.locator(".pa-board-menu").count()) === 0);
      assert.equal(await ring(page), "");
      await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".pw-jump-dock button")].at(-1)!.focus());
      for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement?.classList.contains("pa-window"))); i += 1) await page.keyboard.press("Tab");
      assert.equal(await ring(page), "2px", "it is a stop after the dock, and says so");
      await page.keyboard.press("Tab");
      assert.equal(await ring(page), "", "and stops saying so when they go on");
      await page.close();
    });

    await test("Sheets: Escape and Tab go to the next cell, Escape twice then Tab goes out", async () => {
      const s = await app.newSession("Cells", "build");
      await app.api("POST", `/api/sessions/${s}/new`, { kind: "xlsx" });
      const { page, frame } = await open(s);
      await frame.waitForSelector("canvas", { timeout: 40_000 });
      const ref = () => frame.evaluate(() => [...document.querySelectorAll<HTMLInputElement>("input")].map((i) => i.value).find((v) => /^[A-Z]+\d+$/.test(v)) ?? "");
      await waitFor("the first cell", async () => (await ref()) === "A1", 40_000);
      // The name box says A1 a moment before there is anything to type in, which on a busy machine is long enough to Tab past it.
      await frame.waitForSelector('[contenteditable="true"][id^="__editor_"]', { state: "attached", timeout: 40_000 });
      await into(page);
      await waitFor("the sheet to have the keys", () => frame.evaluate(() => document.activeElement!.id.startsWith("__editor_")));
      await sleep(500);
      // On a busy machine the Tab that came in may have been followed by one more before the frame was seen to have the keys.
      const from = await ref(), next = `${String.fromCharCode(from.charCodeAt(0) + 1)}1`;
      await page.keyboard.press("Escape");
      await page.keyboard.press("Tab");
      await waitFor(`the next cell after ${from}`, async () => (await ref()) === next, 5_000);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      assert.ok(await out(page, 14), "the keys are out of the sheet");
      assert.equal(await ref(), next, "and the cell stayed the one it was");
      await page.close();
    });

    await test("Games: the scene is the stop inside the editor, its menu opens from it, and Tab goes on", async () => {
      const s = await app.newSession("Play", "build");
      await app.api("POST", `/api/game/${s}/open`, {});
      const { page, frame } = await open(s);
      await frame.waitForSelector("#instances-editor-canvas canvas", { timeout: 60_000 });
      await sleep(1500);
      await into(page);
      const at = await frame.evaluate(() => ({ tag: document.activeElement?.tagName, name: document.activeElement?.getAttribute("aria-label"), ring: getComputedStyle(document.activeElement!).outlineStyle }));
      assert.deepEqual(at, { tag: "CANVAS", name: "Scene", ring: "solid" }, "the scene has the keys, says so and shows it");
      await page.keyboard.press("Shift+F10");
      await page.waitForSelector(".pa-board-menu", { timeout: 5_000 });
      await page.keyboard.press("Escape");
      await waitFor("the menu to go", async () => (await page.locator(".pa-board-menu").count()) === 0);
      assert.ok(await out(page, 4), "Tab goes on past the scene");
      await page.close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
