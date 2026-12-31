/**
 * 3D's menu on a phone (docs/PANACEA-SPEC.md, S-F2a), in a real browser with the real modeller: it stands over the conversation and
 * never over the model, one level at a time; the model can be turned and another part tapped with it open; a tap in the message box
 * moves it up with the box, over nothing being typed; one of its own fields has the keyboard's edge as its foot.
 *
 * Needs the app and the modeller built (npm run build). `CAD_SHOTS=<dir>` also writes screenshots there.
 *
 *   npx tsx tests/ui-phone-3d-menu.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME, GPU_ARGS } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const shots = process.env.CAD_SHOTS;
const PIECE = '.pw-engine[data-engine="cad"]';
const TALL = { width: 390, height: 844 }, KEYBOARD = 336;

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/autora-3d/index.html")) { console.log("  skip  the modeller is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  try {
    const s = await app.newSession("Shelf", "build");
    const box = (name: string, x: number) => ({ tool: "shape_add", args: { kind: "box", width: 60, depth: 60, height: 60, name, x, y: 0 } });
    let asked = false;
    app.decide = (req) => {
      if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
      if (!asked && req.tools.includes("cad_batch")) { asked = true; return { tools: [{ name: "cad_batch", args: { commands: [box("Left", -50), box("Right", 50)] } }] }; }
      return { text: req.tools.length ? "Two blocks, side by side." : "SKIP" };
    };
    await app.turn(s, "Two blocks", 120_000);
    app.decide = null;

    const ctx = await browser.newContext({ viewport: TALL, isMobile: true, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 });
    const page = await ctx.newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(`${PIECE} .pdf-window`, { timeout: 20_000 });
    const frame = page.frameLocator(`${PIECE} iframe`);
    await frame.locator("canvas").first().waitFor({ timeout: 30_000 });
    await sleep(2500);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
    const menu = page.locator(".pa-board-menu");
    const rect = async (sel: string) => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, `${sel} is on the screen`); return { ...b, bottom: b.y + b.height, right: b.x + b.width }; };
    const hold = async (fx: number, fy = 0.5) => {
      const w = await rect(`${PIECE} iframe`);
      await touch("touchStart", w.x + w.width * fx, w.y + w.height * fy);
      await sleep(900);
      await touch("touchEnd");
      await menu.waitFor({ timeout: 5_000 });
      await sleep(700);
    };
    const title = () => menu.locator("[data-root]").getAttribute("aria-label");
    const close = async () => { await menu.getByRole("button", { name: "Close the menu" }).tap(); await menu.waitFor({ state: "detached", timeout: 5_000 }); await sleep(500); };
    const shot = async (name: string) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };
    /** Once what moves has stopped: a busy machine takes longer over a glide than any fixed wait allows. */
    const rest = async () => {
      let was = "";
      for (let same = 0, i = 0; same < 3 && i < 50; i++) {
        const now = JSON.stringify([await rect(".pa-board-menu"), await rect(`${PIECE} iframe`), await rect(".conversation-flow__entry")]);
        same = now === was ? same + 1 : 0;
        was = now;
        await sleep(100);
      }
    };
    /** Clear of the model above it and of the message box under it, and on the screen. */
    const clear = async (what: string) => {
      await rest();
      const m = await rect(".pa-board-menu"), work = await rect(`${PIECE} iframe`), entry = await rect(".conversation-flow__entry");
      assert.ok(m.y >= work.bottom - 1, `${what}: the menu (from ${m.y}) is under the model (to ${work.bottom})`);
      assert.ok(m.bottom <= entry.y + 1, `${what}: the menu (to ${m.bottom}) is above the message box (from ${entry.y})`);
      assert.ok(work.height >= 100, `${what}: the model has room (${work.height})`);
      return { m, work, entry };
    };

    await test("it opens over the conversation, not over the model, and changes nothing about the model's room", async () => {
      const before = await rect(`${PIECE} iframe`);
      await shot("1-rest");
      await hold(0.3);
      await shot("2-menu");
      const { work, m } = await clear("open");
      assert.ok(Math.abs(work.height - before.height) < 2, `the model keeps its size (${before.height}, ${work.height})`);
      assert.ok(m.width > 340, "as wide as the conversation");
      await shot("2-menu");
    });

    await test("one level shows at a time, with Back", async () => {
      const at = await rect(".pa-board-menu");
      await menu.locator('[data-icon^="Size"]').tap();
      await sleep(400);
      assert.equal(await menu.locator(".pa-board-menu-list:visible").count(), 1);
      assert.deepEqual(await rect(".pa-board-menu"), at, "a level is the same card");
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), "DIV", "no field takes the caret, so no keyboard comes up");
      await shot("3-size");
      await menu.getByRole("button", { name: "Back" }).tap();
      await sleep(200);
      assert.ok(await menu.getByRole("group", { name: "Quick icons" }).isVisible());
    });

    await test("with it open the model turns under a finger, and another part tapped is what it is about", async () => {
      const w = await rect(`${PIECE} iframe`), clip = { x: w.x, y: w.y, width: w.width, height: w.height };
      const name = await title();
      await touch("touchStart", w.x + w.width * 0.72, w.y + w.height * 0.5);
      await sleep(60);
      await touch("touchEnd");
      await sleep(900);
      assert.equal(await menu.count(), 1, "a tap on the model leaves it open");
      assert.notEqual(await title(), name, "it is about the part tapped now");
      const still = await page.screenshot({ clip });
      await touch("touchStart", w.x + 24, w.y + w.height - 24);
      for (let i = 1; i <= 6; i++) { await touch("touchMove", w.x + 24 + i * 15, w.y + w.height - 24); await sleep(30); }
      await touch("touchEnd");
      await sleep(600);
      assert.ok(!(await page.screenshot({ clip })).equals(still), "the view turned");
      assert.equal(await menu.count(), 1);
    });

    await test("a tap in the message box moves it up with the box, and typing goes to the chat", async () => {
      const before = await rect(".pa-board-menu");
      await page.locator(".conversation-flow__entry textarea").tap();
      await page.setViewportSize({ width: TALL.width, height: TALL.height - KEYBOARD });
      await sleep(900);
      const { m } = await clear("writing");
      assert.ok(m.y < before.y && m.bottom < before.bottom - 200, `it went up (${before.y} to ${m.y})`);
      await page.keyboard.type("Make this one taller");
      assert.equal(await page.locator(".conversation-flow__entry textarea").inputValue(), "Make this one taller");
      await shot("4-writing");
      await page.locator(".conversation-flow__entry textarea").fill("");
    });

    await test("typing in one of its own fields, it ends at the keyboard and the field is in sight", async () => {
      await menu.locator('[data-icon^="Size"]').tap();
      await sleep(300);
      const field = menu.getByRole("textbox", { name: "Height", exact: true }).first();
      await field.tap();
      await sleep(900);
      const m = await rect(".pa-board-menu"), work = await rect(`${PIECE} iframe`), f = (await field.boundingBox())!;
      assert.ok(Math.abs(m.bottom - (TALL.height - KEYBOARD - 8)) < 2, `it ends at the keyboard (${m.bottom})`);
      assert.ok(m.y >= work.bottom - 1 && work.height >= 100, "and the model is above it");
      assert.ok(f.y >= m.y + 40 && f.y + f.height <= m.bottom, "the field is in sight");
      await shot("5-field");
      await page.setViewportSize(TALL);
      await sleep(700);
      await clear("the keyboard gone");
    });

    await test("the same where the keyboard lies over the page, as on an iPhone", async () => {
      const cover = (px: number) => page.evaluate(`(() => {
        const vv = window.visualViewport;
        Object.defineProperty(vv, "height", { configurable: true, get: () => innerHeight - ${px} });
        vv.dispatchEvent(new Event("resize"));
      })()`);
      await page.locator(".conversation-flow__entry textarea").tap();
      await cover(KEYBOARD);
      await sleep(900);
      const { entry } = await clear("an iPhone's keyboard");
      assert.ok(entry.bottom <= TALL.height - KEYBOARD, "the message box is above the keyboard");
      await cover(0);
      await sleep(700);
      await clear("an iPhone's keyboard gone");
    });

    await test("closed, it gives everything back; with the conversation folded, the model ends where it starts", async () => {
      await close();
      await page.getByRole("slider", { name: "Conversation size" }).press("Home");
      await sleep(1200);
      const folded = await rect(`${PIECE} iframe`);
      const under = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.tagName, [folded.x + 24, folded.bottom - 24]);
      assert.equal(under, "IFRAME", "the folded conversation takes no touch meant for the model above it");
      await hold(0.5);
      const { work } = await clear("folded");
      assert.ok(work.height < folded.height - 100, "the model made room");
      await shot("6-folded");
      const head = await rect(".pa-board-menu-head");
      await touch("touchStart", head.x + 120, head.y + 20);
      await touch("touchMove", head.x + 120, head.y + 60);
      await touch("touchMove", head.x + 120, head.y + 100);
      await touch("touchEnd");
      await menu.waitFor({ state: "detached", timeout: 5_000 });
      await sleep(700);
      assert.ok(Math.abs((await rect(`${PIECE} iframe`)).height - folded.height) < 2, "pulled down, it gives the room back");
    });

    await test("on its side it stands at the left, inside the screen, over neither the message box nor the header", async () => {
      await page.setViewportSize({ width: 844, height: 390 });
      await sleep(1200);
      await hold(0.6);
      const m = await rect(".pa-board-menu"), entry = await rect(".conversation-flow__entry"), head = await rect(".top");
      await shot("7-side");
      assert.ok(m.x >= 0 && m.right < 844 * 0.5, `at the left (${m.x} to ${m.right})`);
      assert.ok(m.y >= head.bottom - 1 && m.bottom <= entry.y + 1, `between the header and the message box (${m.y} to ${m.bottom}, box ${entry.y})`);
      assert.ok(m.height >= 150, `tall enough to use (${m.height})`);
      await close();
    });
    await ctx.close();
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
