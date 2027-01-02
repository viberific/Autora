/**
 * A finger on the chat on a phone, in a real browser on the built app:
 *
 *   - a long hold on a reply opens its menu card, and does NOT focus the message box (so the keyboard stays down);
 *   - a plain tap on the blank of the chat (the glass around a reply) focuses the message box, which is what brings the
 *     keyboard up;
 *   - the menu card is raised into the browser's top layer (popover), so it stands over the conversation's sheet rather
 *     than behind it, and a tap anywhere else puts it away.
 *
 *   npx tsx tests/ui-phone-longpress.test.ts      (needs npm run build)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type CDPSession, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const W = 390;
const H = 844;
const REPLY = "Here is a reply, long enough to have a blank around it.\n\nAnd a second paragraph.";

/** A finger held at a point for `ms`, then lifted. */
async function hold(cdp: CDPSession, x: number, y: number, ms: number) {
  const at = [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at });
  await sleep(ms);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** A quick tap at a point. */
async function tap(cdp: CDPSession, x: number, y: number) {
  const at = [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at });
  await sleep(50);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

const state = (page: Page) => page.evaluate(() => {
  const menu = document.querySelector<HTMLElement>(".chat-menu");
  const active = document.activeElement as HTMLElement | null;
  return {
    focused: active?.tagName === "TEXTAREA" ? "composer" : active && active.tagName !== "BODY" ? active.tagName : "none",
    menu: menu ? { popover: menu.hasAttribute("popover"), rows: [...menu.querySelectorAll(".chat-menu-row")].map((b) => (b as HTMLElement).innerText.trim()) } : null,
  };
});

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  try {
    const s = await app.newSession("Long press", "build");
    app.script.push({ text: REPLY });
    await app.turn(s, "Hello", 30_000);
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => { try { localStorage.setItem("autora.chat.sheet", "half"); } catch { /* none */ } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    const cdp = await ctx.newCDPSession(page);
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".conversation-flow.is-sheet .thread .msg.agent", { timeout: 20_000 });
    await sleep(1200);
    const reply = (await page.locator(".msg.agent .msg-body").first().boundingBox())!;

    await test("a long hold on a reply opens its menu card and does not focus the message box", async () => {
      assert.equal((await state(page)).focused, "none", "nothing focused before the hold");
      await hold(cdp, reply.x + reply.width / 2, reply.y + reply.height - 4, 650);
      await sleep(300);
      const after = await state(page);
      assert.ok(after.menu, "the menu card opened");
      assert.ok(after.menu!.rows.includes("Copy"), `the menu offers Copy (${after.menu!.rows.join(", ")})`);
      assert.equal(after.focused, "none", "the hold did not focus the composer, so the keyboard stays down");
    });

    await test("the menu card stands over the conversation's sheet, and a tap away puts it away", async () => {
      const over = await page.evaluate(() => {
        const menu = document.querySelector<HTMLElement>(".chat-menu")!;
        const sheet = document.querySelector<HTMLElement>(".conversation-flow.is-sheet")!;
        const r = menu.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { popover: menu.hasAttribute("popover"), inside: menu.contains(hit), overSheet: r.bottom > sheet.getBoundingClientRect().top };
      });
      assert.ok(over.popover, "raised into the browser's top layer, so no stacking order of the sheet can cover it");
      assert.ok(over.inside, "the menu is what is under the finger where it is drawn");
      assert.ok(over.overSheet, "it is drawn over the sheet, not behind it");
      const thread = (await page.locator(".thread").boundingBox())!;
      await tap(cdp, thread.x + 12, thread.y + thread.height - 10);
      await sleep(300);
      assert.equal((await state(page)).menu, null, "a tap elsewhere puts it away");
    });

    await test("the menu's rows do what they say", async () => {
      await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: app.base });
      await hold(cdp, reply.x + reply.width / 2, reply.y + reply.height - 4, 650);
      await sleep(300);
      const copy = (await page.locator(".chat-menu-row", { hasText: "Copy" }).first().boundingBox())!;
      await tap(cdp, copy.x + copy.width / 2, copy.y + copy.height / 2);
      await sleep(300);
      assert.equal((await state(page)).menu, null, "the menu is put away");
      assert.ok((await page.evaluate(() => navigator.clipboard.readText())).length > 5, "the reply is on the clipboard");
    });

    await test("a plain tap on the blank of the chat focuses the message box (the keyboard comes up)", async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      assert.equal((await state(page)).focused, "none", "nothing focused before the tap");
      const thread = (await page.locator(".thread").boundingBox())!;
      // The blank of the reply: the glass below its words, inside the bubble, not the words themselves.
      await tap(cdp, thread.x + 12, thread.y + thread.height - 10);
      await sleep(400);
      assert.equal((await state(page)).focused, "composer", "the tap on the blank focused the composer");
    });

    await test("a tap on the words of a reply does not raise the keyboard", async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const words = (await page.locator(".msg.agent .msg-text").first().boundingBox())!;
      await tap(cdp, words.x + 20, words.y + 10);
      await sleep(300);
      assert.equal((await state(page)).focused, "none", "the words are for reading, not for the keyboard");
    });

    assert.deepEqual(errors, [], `page errors: ${errors.join("; ")}`);
    console.log(`  ok  no page errors`);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`phone long press ok (${passed} passed)`);
}

await main();
