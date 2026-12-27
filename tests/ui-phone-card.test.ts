/**
 * A phone's work is a card in the room above the conversation, in a real browser on the built app:
 *
 *   - the "..." at the top right of the header lists the board and every app open, and Follow (on by default);
 *   - tapping an app there flies the camera to it and slots its card into the room above the sheet, under the header;
 *   - the card is not the whole screen: the conversation is there at the foot, and there is no tab at the edge;
 *   - as the sheet is pulled up or down the card follows it, never hidden under it;
 *   - a full conversation gives half of the screen back when an app is focused.
 *
 *   npx tsx tests/ui-phone-card.test.ts      (PHONE_SHOTS=<dir> keeps pictures)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

const W = 390, H = 844, MUSIC = '.pw-engine[data-work="engine:studio"]';
const failed: string[] = [];
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}
const shots = process.env.PHONE_SHOTS;
async function shot(page: Page, name: string) {
  if (!shots) return;
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, colorScheme: "dark" });
    await ctx.addInitScript("window.__name = (f) => f;");
    // The conversation opens at half (a chat with words in it), so the sheet has a height to be pulled from.
    await ctx.addInitScript("try { localStorage.setItem('autora.chat.sheet', 'half'); } catch {}");
    const page = await ctx.newPage();
    page.setDefaultTimeout(8_000);
    const box = (selector: string) => page.locator(selector).first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) };
    });
    const until = async (what: string, fn: () => Promise<string>, ms = 8_000) => {
      let said = "";
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { said = await fn().catch((e: Error) => e.message.split("\n")[0]!); if (!said) return; }
      throw new Error(`${what}: ${said}`);
    };
    /** The card sits under the header and ends where the conversation starts. */
    const cardInRoom = (piece: string) => until(`${piece} is the card in the room`, async () => {
      const c = await box(piece), h = await box("header.top"), s = await box(".conversation-flow");
      return c.left === 8 && c.right === W - 8 && c.top === h.bottom + 8 && Math.abs(c.bottom - (s.top - 8)) <= 2 && c.right - c.left > 200 ? "" : JSON.stringify({ c, h, s });
    });

    const s = await app.newSession("Phone card", "build");
    // Something said, so the conversation is a sheet with a height to pull rather than only its message box.
    app.script.push({ text: "Here is a reply, long enough to fill a little of the sheet." });
    await app.turn(s, "Hello", 30_000);
    assert.equal((await app.api("POST", `/api/studio/${s}/open`)).status, 200);
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".conversation-flow.is-sheet .thread .msg", { timeout: 20_000 });
    await page.waitForSelector(".pa-board");
    await sleep(900);

    await test("the ... at the top right lists the board and every app open, and Follow is on by default", async () => {
      const menu = page.locator(".phone-work-btn");
      assert.equal(await menu.count(), 1, "one work menu in the header");
      const at = await box(".phone-work-btn"), head = await box("header.top");
      assert.ok(at.right > W - 60 && at.top >= head.top && at.bottom <= head.bottom, `top right of the header: ${JSON.stringify(at)}`);
      await menu.tap();
      await sleep(400);
      const rows = await page.locator(".phone-work-row").allInnerTexts();
      assert.ok(rows.some((r) => /The board/.test(r)), `the board is listed: ${JSON.stringify(rows)}`);
      assert.ok(rows.some((r) => /Music/.test(r)), `the open app is listed: ${JSON.stringify(rows)}`);
      const follow = page.locator(".phone-work-follow");
      assert.equal(await follow.getAttribute("aria-checked"), "true", "Follow is on to begin with");
      await shot(page, "1-menu");
    });

    await test("tapping an app flies the camera to it and slots its card into the room above the sheet", async () => {
      await page.locator('.phone-work-row[data-go="engine:studio"]').tap();
      await cardInRoom(MUSIC);
      assert.equal(await page.locator(".is-takeover").count(), 0, "no takeover");
      assert.equal(await page.locator(".autora-tab").count(), 0, "no tab at the edge");
      assert.ok(await page.locator(".conversation-flow").isVisible(), "the conversation is there at the foot");
      await shot(page, "2-card");
    });

    await test("the card follows the sheet as it is pulled: it never ends up under it", async () => {
      // The conversation is at half (remembered from the last visit), so there is a sheet to pull down.
      await sleep(600);
      const before = await box(MUSIC), sheetBefore = await box(".conversation-flow");
      assert.ok(sheetBefore.top > 150 && sheetBefore.top < H - 200, `the conversation is open at half (top ${sheetBefore.top})`);
      assert.ok(Math.abs(before.bottom - (sheetBefore.top - 8)) <= 2, `the card ends 8px above the sheet (${before.bottom} / ${sheetBefore.top})`);
      // Pull the sheet down by its handle: the card takes the room the sheet gives back.
      const handle = await box(".conversation-flow__handle");
      const x = (handle.left + handle.right) / 2, y = (handle.top + handle.bottom) / 2;
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i += 1) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + i * 24 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(900);
      const after = await box(MUSIC), sheet = await box(".conversation-flow");
      assert.ok(after.bottom > before.bottom + 20, `the card grew as the sheet went down (${before.bottom} -> ${after.bottom})`);
      assert.ok(Math.abs(after.bottom - (sheet.top - 8)) <= 2, `and ends 8px above the sheet (${after.bottom} / ${sheet.top})`);
      await shot(page, "2b-follow");
    });

    await test("a full conversation gives half the screen back when an app is focused", async () => {
      // The board first, nothing focused; then the sheet pulled to full.
      await page.locator(".phone-work-btn").tap();
      await sleep(300);
      await page.locator(".phone-work-row", { hasText: "The board" }).tap();
      await sleep(700);
      assert.equal(await page.locator(".is-max").count(), 0, "the board is shown, nothing focused");
      const handleEl = page.locator(".conversation-flow__handle");
      await handleEl.focus();
      for (let i = 0; i < 3; i += 1) { await page.keyboard.press("ArrowUp"); await sleep(600); }
      const full = await box(".conversation-flow");
      assert.ok(full.top <= 70, `the conversation is full (top ${full.top})`);
      // Focus the app from the ... menu: the sheet gives half the screen back and the card slots in above it.
      await page.locator(".phone-work-btn").tap();
      await sleep(300);
      await page.locator('.phone-work-row[data-go="engine:studio"]').tap();
      await cardInRoom(MUSIC);
      const sheet = await box(".conversation-flow");
      assert.ok(sheet.top > H * 0.3, `the sheet gave half the screen back (top ${sheet.top})`);
      await shot(page, "3-half");
    });

    await test("the ... is not squashed when the chat is full, and its list floats above the page with a shadow", async () => {
      // The chat pulled to full: the header is at its most crowded.
      const handleEl = page.locator(".conversation-flow__handle");
      await handleEl.focus();
      for (let i = 0; i < 3; i += 1) { await page.keyboard.press("ArrowUp"); await sleep(500); }
      const btn = await box(".phone-work-btn");
      assert.ok(btn.right - btn.left >= 34 && btn.bottom - btn.top >= 34, `the button keeps its size (${JSON.stringify(btn)})`);
      assert.ok(btn.right <= W && btn.left >= 0, "and is inside the screen");
      await page.locator(".phone-work-btn").tap();
      await sleep(400);
      const list = await box(".phone-work-list");
      assert.ok(list.right <= W && list.left >= 0, `the list is inside the screen (${JSON.stringify(list)})`);
      const shadow = await page.locator(".phone-work-list").evaluate((el) => getComputedStyle(el).boxShadow);
      assert.ok(shadow && shadow !== "none", `it casts a shadow so it reads as on top (${shadow})`);
      const z = await page.locator(".phone-work-list").evaluate((el) => Number(getComputedStyle(el).zIndex) || 0);
      assert.ok(z >= 100, `and stands above the header and the sheet (z ${z})`);
      await shot(page, "4-menu-full");
    });

    await test("each app's handle on the board has a Maximise button that slots its card into the focused view", async () => {
      // Back to the board, nothing focused: the app stands on the canvas with its handle.
      await page.keyboard.press("Escape");
      await sleep(300);
      await page.locator(".phone-work-btn").tap();
      await sleep(300);
      await page.locator(".phone-work-row", { hasText: "The board" }).tap();
      await until("the board again", async () => ((await page.locator(".is-max").count()) === 0 ? "" : "still focused"));
      // The chat is still full from the test before: fold it back down so the board is on screen to tap.
      await page.locator(".conversation-flow__handle").focus();
      for (let i = 0; i < 3; i += 1) { await page.keyboard.press("ArrowDown"); await sleep(500); }
      await sleep(700);
      // A tap on the piece picks it, which shows its handle.
      const piece = await box(MUSIC);
      await page.touchscreen.tap((piece.left + piece.right) / 2, (piece.top + piece.bottom) / 2);
      await sleep(500);
      const max = page.locator(`${MUSIC} .pw-handle button[aria-label^="Maximise"]`);
      assert.equal(await max.count(), 1, "the app's handle has a Maximise button");
      await max.tap();
      await cardInRoom(MUSIC);
      assert.equal(await page.locator(".is-takeover").count(), 0, "the same focused card, not a takeover");
      await shot(page, "5-handle-max");
    });

    await ctx.close();
  } finally {
    await browser.close();
    await app.stop();
  }
  if (failed.length) { console.error(`\n${failed.length} failed: ${failed.join(", ")}`); process.exit(1); }
  console.log(`\n${passed} passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
