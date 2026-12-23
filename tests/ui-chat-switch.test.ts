/**
 * Going from one chat to another, in a real browser: each chat's canvas is its own. It opens on its own work, not through the last
 * chat's camera; what was on the last chat's canvas is not offered back in this one; and nothing of the last canvas can be written
 * into this chat, not even by an edit made before this one has been read.
 *
 * Needs a build (npm run build) and a browser.
 *
 *   npx tsx tests/ui-chat-switch.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { newCanvas, type Canvas } from "../src/lib/panacea/canvas";
import { settled, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

const failed: string[] = [];
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

/** A canvas with one table on it, as another day's work would have left it. */
function canvasOf(title: string, x: number, y: number): Canvas {
  const canvas = newCanvas(title);
  canvas.surfaces.push({
    id: `s-${title.toLowerCase().replace(/\W+/g, "-")}`, kind: "data", title, name: "", x, y, w: 480, h: 160, params: {},
    table: { columns: [{ name: "Item", type: "text" }, { name: "Cost", type: "number" }], rows: [["Tent", 300], ["Lamps", 40]] },
  } as unknown as Canvas["surfaces"][number]);
  return canvas;
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  try {
    const chat = async (title: string, x: number, y: number) => {
      const id = await app.newSession(title, "build");
      await app.api("POST", `/api/panacea/${id}/open`);
      await app.api("PUT", `/api/panacea/${id}/doc`, { doc: canvasOf(title, x, y) });
      return id;
    };
    const older = await chat("Harvest supper", 5200, -3600);
    const newer = await chat("Village fair", 0, 0);
    const saved = async (id: string) => (await app.api("GET", `/api/panacea/${id}/doc`)).body.doc as Canvas;

    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.setDefaultTimeout(8_000);
    page.on("pageerror", (e) => errors.push(e.message));
    const go = (title: string) => page.locator(".rail-recent-row", { hasText: title }).click();
    /** The tables to be seen on the canvas: their names, each whole within it or not. */
    const seen = () => page.evaluate(() => {
      const board = document.querySelector(".pa-board")!.getBoundingClientRect();
      return [...document.querySelectorAll(".pa-surface")].map((el) => {
        const r = el.getBoundingClientRect();
        return { name: el.getAttribute("aria-label") ?? "", whole: r.left >= board.left && r.top >= board.top && r.right <= board.right && r.bottom <= board.bottom, w: Math.round(r.width) };
      });
    });
    const shows = async (title: string) => {
      let now: Awaited<ReturnType<typeof seen>> = [];
      for (const end = Date.now() + 6_000; Date.now() < end; await sleep(100)) {
        now = await seen();
        if (now.length === 1 && now[0]!.name.includes(title) && now[0]!.whole) return now[0]!;
      }
      throw new Error(`${title} is not what the canvas shows: ${JSON.stringify(now)}`);
    };
    const boardMenu = async () => {
      await page.locator(".pa-board").evaluate((el) => {
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.bottom - 60 }));
      });
      const menu = page.locator(".pa-board-menu-main");
      await menu.waitFor();
      const said = await menu.innerText();
      await page.keyboard.press("Escape");
      return said;
    };

    await page.goto(`${app.base}/?session=${newer}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    await settled(page);

    await test("a chat opens on its own work, however the last one was looked at", async () => {
      const first = await shows("Village fair");
      // Looked at from far away and off to one side, by hand.
      const board = (await page.locator(".pa-board").boundingBox())!;
      await page.mouse.move(board.x + board.width / 2, board.y + board.height - 80);
      await page.keyboard.down("Control");
      for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 240); await sleep(30); }
      await page.keyboard.up("Control");
      await sleep(200);
      assert.ok((await seen())[0]!.w < first.w / 2, "the wheel zoomed out");
      await go("Harvest supper");
      const there = await shows("Harvest supper");
      assert.ok(there.w > 330, `its table is at a size to read: ${there.w}px`);
      await go("Village fair");
      assert.ok((await shows("Village fair")).w > 330, "and so is the first one's when it is gone back to");
    });

    await test("what another chat's canvas holds is not offered back in this one", async () => {
      await go("Harvest supper");
      await shows("Harvest supper");
      const said = await boardMenu();
      assert.match(said, /Paste/, "the canvas's commands are listed");
      assert.doesNotMatch(said, /Removed|Bring back|Village fair/);
    });

    await test("nothing of one chat's canvas can be written into another before that one has been read", async () => {
      await go("Village fair");
      await shows("Village fair");
      let read = () => undefined as void;
      const held = new Promise<void>((resolve) => { read = resolve; });
      await page.route(`**/api/panacea/${older}/doc`, async (route) => {
        if (route.request().method() === "GET") await held;
        await route.continue();
      });
      const wrote: string[] = [];
      page.on("request", (r) => { if (r.method() === "PUT" && r.url().includes(`/api/panacea/${older}/doc`)) wrote.push(r.postData() ?? ""); });
      await go("Harvest supper");
      await sleep(500);
      assert.deepEqual(await seen(), [], "the last chat's pieces are not shown as this one's");
      // A press on what would have been the last chat's table, and Delete: nothing is there to take off.
      await page.mouse.click(970, 470);
      await page.keyboard.press("Delete");
      await sleep(700);
      read();
      await shows("Harvest supper");
      await sleep(600);
      assert.ok(!wrote.some((body) => body.includes("Village fair")), "the last chat's canvas was never sent as this one's");
      assert.deepEqual((await saved(older)).surfaces.map((s) => s.title), ["Harvest supper"]);
      assert.deepEqual((await saved(newer)).surfaces.map((s) => s.title), ["Village fair"]);
    });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await app.stop(); }
  console.log(`${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
  if (failed.length) process.exit(1);
}
main().catch((error) => { console.error(error); process.exit(1); });
