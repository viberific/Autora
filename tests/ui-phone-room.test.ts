/**
 * The room for the work on a phone (docs/PANACEA-SPEC.md, S-F7), in a real browser on the built app:
 *
 *   - reaching into a piece (a frame, so the touch never reaches the page) folds the conversation to its strip, as a touch on
 *     the board does, and a frame that takes focus by itself does not;
 *   - a piece maximised has the whole screen, and with the keyboard up (an iPhone lays it over the page) it ends where the
 *     keyboard starts, and so does the app;
 *   - the conversation asked for with Autora's tab over a maximised piece takes the foot of the screen and the work moves up above
 *     it, still in sight and in reach, instead of being dimmed under it; a touch in the piece puts the conversation away.
 *
 *   npx tsx tests/ui-phone-room.test.ts      (PHONE_SHOTS=<dir> keeps pictures)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type CDPSession, type Frame, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { CARD_GAP } from "./ui-workspace-ready";
import { OPEN_PANEL, groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function waitFor(what: string, ok: () => Promise<boolean>, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await ok().catch(() => false)) return;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function modeller(page: Page): Promise<Frame> {
  for (let i = 0; i < 300; i++) {
    const f = page.frames().find((fr) => fr.url().includes("/autora-3d/"));
    if (f) return f;
    await sleep(100);
  }
  throw new Error("the modeller's frame never appeared");
}

const shots = process.env.PHONE_SHOTS;
async function shot(page: Page, name: string) {
  if (!shots) return;
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
}

const W = 390;
const H = 844;

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/autora-3d/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const s = await app.newSession("Room", "build");
    let n = 0;
    const calls = [{ name: "cad_batch", args: { commands: [{ tool: "shape_add", args: { kind: "box", width: 80, depth: 80, height: 80, name: "Block" } }] } }];
    app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
      : n < calls.length && req.tools.includes(calls[n].name) ? { tools: [calls[n++]] } : req.tools.length ? { text: "Made a block." } : { text: "SKIP" };
    await app.turn(s, "a block", 240_000);
    app.decide = null;

    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: shots ? 3 : 1, colorScheme: "dark" });
    const page = await ctx.newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('.pw-engine[data-engine="cad"] .pdf-window', { timeout: 20_000 });
    const f = await modeller(page);
    await f.locator("canvas").first().waitFor({ timeout: 30_000 });
    await sleep(2500);
    const cdp: CDPSession = await ctx.newCDPSession(page);
    const frameBox = async () => (await (await f.frameElement()).boundingBox())!;
    const touch = async (x: number, y: number, hold = 0) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }] });
      await sleep(hold || 60);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const sheetShut = () => page.locator(".conversation-flow.is-collapsed").count();
    const takeover = () => page.evaluate("(() => { const r = document.querySelector('.pw-engine.is-max')?.getBoundingClientRect(); return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom) } : null; })()") as Promise<{ top: number; bottom: number } | null>;
    const keyboard = (cover: number) => page.evaluate(`(() => {
      const vv = window.visualViewport;
      Object.defineProperty(vv, "height", { configurable: true, get: () => innerHeight - ${cover} });
      vv.dispatchEvent(new Event("resize"));
    })()`);

    await test("reaching into a piece folds the conversation to its strip (a touch inside a frame never reaches the page)", async () => {
      assert.equal(await sheetShut(), 0, "the conversation is open to start with");
      // A frame that takes focus by itself (as one does when it loads) is not the person reaching for the work.
      // (Playwright's evaluate counts as a gesture, so the focus comes once that has worn off, as a frame's own script's would.)
      await page.evaluate("setTimeout(() => document.querySelector('.pw-engine[data-engine=\"cad\"] iframe').focus(), 6000)");
      await sleep(6600);
      assert.equal(await page.evaluate("document.activeElement?.tagName"), "IFRAME", "the frame has focus");
      assert.equal(await sheetShut(), 0, "focus moved by script leaves the conversation open");
      await page.evaluate("document.activeElement.blur()");
      await shot(page, "1-open");
      const at = await frameBox();
      // Above the sheet, inside the modeller's frame.
      await touch(at.x + at.width / 2, Math.max(at.y + 20, Math.min(at.y + at.height / 2, 160)));
      await waitFor("the conversation folded", async () => (await sheetShut()) === 1, 5_000);
      await shot(page, "2-reached");
    });

    /** The card's own gap from the header and from the conversation under it. */
    const inRoom = async (what: string) => {
      const work = (await takeover())!;
      const [header, sheet] = await page.evaluate("[document.querySelector('header.top').getBoundingClientRect().bottom, document.querySelector('.conversation-flow').getBoundingClientRect().top]") as [number, number];
      assert.ok(Math.abs(work.top - header - CARD_GAP) <= 1 && Math.abs(work.bottom + CARD_GAP - sheet) <= 1, `${what}: ${JSON.stringify({ work, header, sheet })}`);
      return work;
    };

    await test("Restore and Maximise in its menu give the board, and the piece its card between the header and the conversation again", async () => {
      for (const [entry, state] of [[/^Restore/, "detached"], [/^Maximise/, "visible"]] as const) {
        const at = await frameBox();
        await touch(at.x + at.width / 2, at.y + at.height / 2, 900);
        const menu = page.locator(".pa-board-menu");
        await menu.waitFor({ timeout: 5_000 });
        await (await groupRow(menu, /^File/)).dispatchEvent("click");
        await menu.locator(`${OPEN_PANEL} [role=menuitem]`, { hasText: entry }).dispatchEvent("click");
        await page.waitForSelector(".pw-engine.is-max", { timeout: 5_000, state });
        await sleep(900);
      }
      await inRoom("the card");
      await shot(page, "3-max");
    });

    await test("with the keyboard over the page, the piece and the app end where the keyboard starts", async () => {
      await keyboard(336);
      await waitFor("the keyboard noticed", async () => (await page.evaluate("document.documentElement.hasAttribute('data-keyboard')")) === true, 3_000);
      await sleep(400);
      assert.ok((await inRoom("above the keyboard")).bottom < H - 336, "the piece stops above the keyboard");
      assert.equal(await page.evaluate("Math.round(document.getElementById('root').getBoundingClientRect().height)"), H - 336, "the app is the height above the keyboard");
      await shot(page, "3b-keyboard");
      await keyboard(0);
      await waitFor("the keyboard gone", async () => (await page.evaluate("document.documentElement.hasAttribute('data-keyboard')")) === false, 3_000);
      await sleep(200);
      await inRoom("the keyboard gone");
    });

    await test("the open conversation takes the foot of the screen, and the card moves up above it, not dimmed", async () => {
      if (await sheetShut()) { await page.locator(".conversation-flow__preview").tap(); await sleep(900); }
      assert.equal(await sheetShut(), 0, "the conversation is open");
      const work = await inRoom("the work over the open conversation");
      assert.ok(work.bottom - work.top > 150, "and is still big enough to use");
      const dim = await page.evaluate("getComputedStyle(document.querySelector('.pw-engine.is-max'), '::after').backgroundColor") as string;
      assert.ok(/rgba\(0, 0, 0, 0\)|transparent/.test(dim), `nothing dims it (${dim})`);
      await shot(page, "4-asked");
    });

    await test("a touch in the piece puts the conversation away again", async () => {
      const at = await frameBox(), was = (await takeover())!.bottom;
      await touch(at.x + at.width / 2, at.y + Math.min(at.height / 2, 120));
      await waitFor("the conversation folded", async () => (await sheetShut()) === 1, 5_000);
      await sleep(500);
      assert.ok((await inRoom("the conversation folded")).bottom > was + 100, "and the card has the room it left");
    });
    await ctx.close();
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
