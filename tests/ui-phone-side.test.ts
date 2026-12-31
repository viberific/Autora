/**
 * A phone held on its side is still a phone (docs/PANACEA-SPEC.md, S-F1a), in a real browser on the built app. It went by its width and got
 * a computer's layout in 390px of height, each tool a small piece on the grid:
 *
 *   - the open conversation is a column at the left, and the work is all the rest, with nothing of the canvas showing;
 *   - its edge folds it to one row along the foot, and the work is as wide as the screen; what was last said there opens it again;
 *   - a touch on the work does not fold it: it is beside the work, not over it;
 *   - with the keyboard up for the work the header and that row step aside; for a message, only the header does;
 *   - turned upright and back, each way has its own layout;
 *   - Video keeps its timeline, beside the picture;
 *   - a tablet whose keyboard leaves it as low as that is still a tablet.
 *
 *   npx tsx tests/ui-phone-side.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME, GPU_ARGS } from "./chrome";
import { CARD_GAP } from "./ui-workspace-ready";

const W = 844, H = 390, KEYS = 205;
const MUSIC = '.pw-engine[data-work="engine:studio"]', VIDEO = ".pw-engine:has(iframe)", TALK = ".conversation-flow", SAY = `${TALK} textarea`;

const failed: string[] = [];
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await ctx.addInitScript("window.__name = (f) => f;");
    const page = await ctx.newPage();
    page.setDefaultTimeout(8_000);
    const box = (selector: string) => page.locator(selector).first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width) };
    });
    const until = async (what: string, fn: () => Promise<string>, ms = 20_000) => {
      let said = "";
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { said = await fn().catch((e: Error) => e.message.split("\n")[0]!); if (!said) return; }
      // Once in CI (2026-12-31) the work kept its upright size after a turn, and 1,400 turns elsewhere did not show why: what to look at if it does again.
      const why = await page.evaluate(async () => {
        const talk = document.querySelector<HTMLElement>(".conversation-flow"), board = document.querySelector(".pa-board")?.getBoundingClientRect();
        const drawn = await Promise.race([new Promise((r) => { requestAnimationFrame(() => r(true)); }), new Promise((r) => { setTimeout(() => r(false), 2_000); })]);
        return { drawn, gliding: talk ? "gliding" in talk.dataset : null, talk: talk?.className, board: board && [board.width, board.height], keyboard: document.documentElement.hasAttribute("data-keyboard") };
      }).catch(String);
      throw new Error(`${what}: ${said} ${JSON.stringify(why)}`);
    };
    /** The conversation at the left, the work in all that is left of the screen under the header. */
    const beside = (piece: string) => until("the work beside the conversation", async () => {
      const t = await box(piece), header = await box("header.top"), talk = await box(TALK);
      return talk.left === 0 && talk.top === header.bottom && talk.bottom === H && talk.w < W * 0.5
        && Math.abs(t.left - talk.right - CARD_GAP) <= 1 && t.right === W - CARD_GAP && t.top === header.bottom + CARD_GAP && t.bottom === H - CARD_GAP ? "" : JSON.stringify({ t, header, talk });
    });
    /** The conversation in one row along the foot, the work as wide as the screen above it. */
    const folded = (piece: string) => until("the work over the folded conversation", async () => {
      const t = await box(piece), header = await box("header.top"), talk = await box(TALK);
      return talk.h <= 68 && talk.top > H - 76 && t.left === CARD_GAP && t.right === W - CARD_GAP && t.top === header.bottom + CARD_GAP && Math.abs(t.bottom + CARD_GAP - talk.top) <= 1 ? "" : JSON.stringify({ t, header, talk });
    });
    const fold = () => page.getByRole("button", { name: "Fold the conversation" }).tap();
    const keyboard = (cover: number) => page.evaluate((c) => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, "height", { configurable: true, get: () => innerHeight - c });
      vv.dispatchEvent(new Event("resize"));
    }, cover);

    const s = await app.newSession("On its side", "build");
    app.script.push({ text: "Hello. What shall we make?" });
    await app.turn(s, "Hello");
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".pa-board");
    await sleep(500);
    assert.equal((await app.api("POST", `/api/studio/${s}/open`)).status, 200);
    await page.waitForSelector(`${MUSIC} .st-window`);

    await test("the open conversation is a column at the left, and the work is all the rest", async () => {
      await beside(MUSIC);
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".pa-board")!).backgroundImage), "none", "no grid behind it");
      assert.ok(await page.getByText("Hello. What shall we make?").first().isVisible());
      const send = await box(`${TALK} .composer-send`), pill = await box(`${TALK} .mode-sel-pill`), wrap = await box(`${TALK} .mode-sel-wrap`), talk = await box(TALK);
      assert.ok(send.right <= talk.right && send.bottom <= H, `the message box fits it: ${JSON.stringify({ send, talk })}`);
      assert.ok(pill.right <= wrap.right + 1, `and none of its tools is cut: ${JSON.stringify({ pill, wrap })}`);
    });

    await test("a touch on the work leaves the conversation where it is", async () => {
      const t = await box(MUSIC);
      await page.touchscreen.tap((t.left + t.right) / 2, t.bottom - 12);
      await sleep(700);
      await beside(MUSIC);
    });

    await test("its edge folds it to one row, and the work is as wide as the screen; what was last said opens it again", async () => {
      await fold();
      await folded(MUSIC);
      const say = await box(SAY), send = await box(`${TALK} .composer-send`);
      assert.ok(say.w >= 130 && send.right <= W && Math.abs((say.top + say.bottom) / 2 - (send.top + send.bottom) / 2) < 12, `the words and Send on one line: ${JSON.stringify({ say, send })}`);
      await page.locator(".conversation-flow__preview").tap();
      await beside(MUSIC);
      await fold();
      await folded(MUSIC);
    });

    await test("with an iPhone's keyboard up for the work it has all that is left; for a message, the message box and the work do", async () => {
      await page.locator(`${MUSIC} button`).first().focus();
      await keyboard(KEYS);
      await until("all that is left", async () => { const t = await box(MUSIC); return t.top === CARD_GAP && Math.abs(t.bottom + CARD_GAP - (H - KEYS)) <= 1 && t.w === W - 2 * CARD_GAP ? "" : JSON.stringify(t); });
      assert.equal(await page.locator(SAY).isVisible(), false, "the message box waits");
      await keyboard(0);
      await folded(MUSIC);
      await page.locator(SAY).tap();
      await keyboard(KEYS);
      await until("the box above the keyboard", async () => { const at = await box(TALK); return at.h > 0 && at.bottom <= H - KEYS && at.bottom > H - KEYS - 12 ? "" : JSON.stringify(at); });
      assert.equal(await page.locator("header.top").isVisible(), false, "the header steps aside");
      await keyboard(0);
      await page.locator(SAY).evaluate((el: HTMLElement) => el.blur());
      await folded(MUSIC);
    });

    await test("and so where the keyboard makes the page shorter, as on Android", async () => {
      await page.locator(`${MUSIC} button`).first().focus();
      await page.setViewportSize({ width: W, height: H - KEYS });
      await until("all that is left", async () => { const t = await box(MUSIC); return t.top === CARD_GAP && Math.abs(t.bottom + CARD_GAP - (H - KEYS)) <= 1 ? "" : JSON.stringify(t); });
      await page.setViewportSize({ width: W, height: H });
      await folded(MUSIC);
    });

    await test("turned upright the conversation is under the work, and back on its side beside it", async () => {
      await page.locator(".conversation-flow__preview").tap();
      await beside(MUSIC);
      await page.setViewportSize({ width: H, height: W });
      await until("a sheet over the foot", async () => {
        const t = await box(MUSIC), talk = await box(TALK);
        return talk.w > H - 20 && talk.top > W * 0.4 && t.left === CARD_GAP && t.right === H - CARD_GAP ? "" : JSON.stringify({ t, talk });
      });
      await page.setViewportSize({ width: W, height: H });
      await beside(MUSIC);
    });

    await test("a room that was another size only between two pictures of the screen does not stay the work's", async () => {
      // Turned and turned back before the page drew anything, as in CI on 2026-12-31: nothing says that it changed, and what was measured in between stayed.
      await page.evaluate(() => {
        const real = window.setTimeout, board = document.querySelector<HTMLElement>(".pa-board")!;
        // The size it has then is only ever asked for: with no picture made of it, no ResizeObserver hears of it.
        const between = (then: () => void) => () => {
          const now = board.getBoundingClientRect();
          board.getBoundingClientRect = () => new DOMRect(now.x, now.y, 300, now.height);
          then();
          real(() => { delete (board as Partial<HTMLElement>).getBoundingClientRect; }, 0);
        };
        window.setTimeout = ((then: () => void, ms?: number) => real(ms === 140 ? between(then) : then, ms)) as typeof window.setTimeout; // 140: the sheet has been still for a moment (usePhoneRoom.ts)
        window.dispatchEvent(new Event("autora:conversation-sheet"));
        window.setTimeout = real;
      });
      await sleep(400);
      await beside(MUSIC);
    });

    await test("Video keeps its timeline: beside the picture over the folded conversation, under it beside the open one", async () => {
      if (!fs.existsSync("dist/opencut-editor")) { console.log("       (skipped: the video editor is not built)"); return; }
      const v = await app.newSession("Video on its side", "build");
      app.script.push({ text: "Hello again." });
      await app.turn(v, "Hello");
      await page.goto(`${app.base}/?session=${v}`);
      await page.waitForSelector(".pa-board");
      await sleep(500);
      assert.equal((await app.api("POST", `/api/opencut/open?session=${v}`)).status, 200);
      const editor = page.frameLocator(`${VIDEO} iframe`);
      await editor.locator("[data-autora-phone]").waitFor({ timeout: 30_000 });
      await beside(VIDEO);
      const share = () => editor.locator("[data-autora-phone]").getAttribute("data-share");
      await until("one under the other", async () => ((await share()) === "stacked" ? "" : String(await share())));
      await fold();
      await until("side by side", async () => ((await share()) === "beside" ? "" : String(await share())));
      // The card glides to its new size, and the editor says how it shares its room on the way: the sizes are read once it is there.
      await until("the timeline beside the picture, each with the card's height", async () => {
        const parts = await editor.locator("[data-autora-phone]").evaluate((el) => [...el.children].filter((c) => !c.hasAttribute("data-autora-export")).map((c) => { const r = c.getBoundingClientRect(); return { left: r.left, right: r.right, h: r.height }; }));
        return parts.length === 2 && parts[1]!.left >= parts[0]!.right && parts.every((p) => p.h > 200) ? "" : JSON.stringify(parts);
      });
    });

    await test("a tablet whose keyboard leaves it as low as a phone is still a tablet", async () => {
      const tablet = await browser.newContext({ viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
      const at = await tablet.newPage();
      await at.goto(`${app.base}/?session=${s}`);
      await at.waitForSelector(".pa-board");
      const cdp = await tablet.newCDPSession(at);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 400, screenWidth: 1024, screenHeight: 768, deviceScaleFactor: 1, mobile: true });
      await sleep(600);
      assert.equal(await at.evaluate(() => innerHeight), 400);
      assert.equal(await at.locator(`${TALK}.is-docked`).count(), 1, "the conversation is a tablet's still");
      await tablet.close();
    });
  } finally { await browser.close(); await app.stop(); }
  if (failed.length) { console.error(`\n${passed} passed, ${failed.length} FAILED: ${failed.join("; ")}`); process.exit(1); }
  console.log(`\n${passed} passed`);
}
await main();
