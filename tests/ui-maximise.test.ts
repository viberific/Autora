/**
 * Maximise on a desktop, in a real browser (docs/PANACEA-SPEC.md, S-W4, S-W7): the piece fills the room beside the conversation up to
 * the window's edges with its handle and the dock over it, the dock goes from one piece to another in that room, Show all work and
 * Restore give the canvas back as it was seen, and it is kept with the chat.
 *
 * Needs a build (npm run build) and a browser.
 *
 *   npx tsx tests/ui-maximise.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { settled, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { groupRow, OPEN_PANEL } from "./ui-menu-groups";

interface Box { x: number; y: number; w: number; h: number; right: number; bottom: number; shown: boolean }

const MUSIC = '.pw-engine[data-work="engine:studio"]', TABLE = ".pa-surface.is-data", BOARD = ".pa-board", DOCK = ".pw-jump-dock";

const failed: string[] = [];
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  try {
    const session = await app.newSession("Maximise", "build");
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.setDefaultTimeout(8_000);
    page.on("pageerror", (e) => errors.push(e.message));
    const open = async () => {
      await page.goto(`${app.base}/?session=${session}`);
      await page.waitForSelector('textarea[aria-label="Ask Autora"]');
      await settled(page);
    };
    const box = (selector: string) => page.locator(selector).first().evaluate((el): Box => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom, shown: getComputedStyle(el).visibility === "visible" };
    });
    const until = async (what: string, fn: () => Promise<string>, ms = 6_000) => {
      let said = "";
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { said = await fn(); if (!said) return; }
      throw new Error(`${what}: ${said}`);
    };
    /** Empty when the piece is what there is to see: it fills the canvas to its edges, clear of the dock. */
    const fills = async (selector: string) => {
      const piece = await box(selector), canvas = await box(BOARD), dock = await box(DOCK);
      const gaps = { left: piece.x - canvas.x, top: piece.y - canvas.y, right: canvas.right - piece.right, bottom: canvas.bottom - piece.bottom };
      const edge = (gap: number) => gap >= 0 && gap <= 17;
      const under = dock.right > piece.x && dock.x < piece.right && dock.bottom > piece.y && dock.y < piece.bottom;
      return piece.shown && edge(gaps.left) && edge(gaps.right) && edge(gaps.bottom) && gaps.top >= 36 && gaps.top <= 64 && !under ? "" : JSON.stringify({ ...gaps, shown: piece.shown, under });
    };
    const own = async (selector: string) => { const { x, y, w, h, shown } = await box(selector); return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), shown }; };
    const same = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => (["x", "y", "w", "h"] as const).every((k) => Math.abs(a[k] - b[k]) <= 3);
    /** Maximise, or Restore, in Music's own menu and in the table's. */
    const music = async (entry: "Maximise" | "Restore") => {
      await page.locator(`${MUSIC} .st-window`).evaluate((el) => {
        const b = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.top + 20 }));
      });
      await (await groupRow(page, "File")).dispatchEvent("click");
      await page.locator(OPEN_PANEL).getByRole("menuitem", { name: entry }).dispatchEvent("click");
    };
    const table = async (entry: "Maximise" | "Restore") => {
      await page.locator(TABLE).focus();
      await page.keyboard.press("Shift+F10");
      await page.locator(`.pa-board-menu-icons > button[data-icon="${entry}"]`).click();
    };
    const dock = (name: string) => page.locator(DOCK).getByRole("button", { name, exact: true }).click();

    assert.equal((await app.api("POST", `/api/studio/${session}/open`)).status, 200);
    await open();
    await page.waitForSelector(`${MUSIC} .st-window`);
    await page.evaluate((text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, "Region,Revenue\nNorth,120\nSouth,260\nWest,90");
    await page.waitForSelector(TABLE);
    const title = (await page.locator(TABLE).getAttribute("data-piece-title"))!;
    await dock("Show all work");
    await sleep(700);
    const was = { music: await own(MUSIC), table: await own(TABLE) };

    await test("a maximised piece fills the canvas to its edges with the dock over it, and the rest is away", async () => {
      await music("Maximise");
      await until("Music fills the room", () => fills(MUSIC));
      assert.equal((await box(TABLE)).shown, false, "the table is away");
    });

    await test("the dock goes from one piece to another in that room", async () => {
      await dock(`Jump to ${title}`);
      await until("the table fills it in its place", () => fills(TABLE));
      assert.equal((await box(MUSIC)).shown, false, "and Music is away");
      await dock("Jump to Music");
      await until("and Music again", () => fills(MUSIC));
    });

    await test("nothing but the person's Restore moves it: the wheel and a pull on the canvas beside it do nothing", async () => {
      const before = await own(MUSIC), canvas = await box(BOARD);
      await page.mouse.move(canvas.x + canvas.w / 2, canvas.y + 4);
      await page.mouse.wheel(0, 300);
      await page.mouse.wheel(200, 0);
      await page.mouse.down();
      await page.mouse.move(canvas.x + canvas.w / 2 + 120, canvas.y + 90, { steps: 4 });
      await page.mouse.up();
      await sleep(300);
      assert.ok(same(await own(MUSIC), before), JSON.stringify(await own(MUSIC)));
    });

    await test("Restore gives every piece its place and size back, as the canvas was last seen", async () => {
      await music("Restore");
      await until("the canvas as it was", async () => {
        const now = { music: await own(MUSIC), table: await own(TABLE) };
        return same(now.music, was.music) && same(now.table, was.table) && now.music.shown && now.table.shown ? "" : `${JSON.stringify(now)}, not ${JSON.stringify(was)}`;
      });
    });

    await test("Show all work gives it back too", async () => {
      await table("Maximise");
      await until("the table fills the room", () => fills(TABLE));
      await dock("Show all work");
      await until("all of it is seen", async () => {
        const [a, b, canvas] = [await box(MUSIC), await box(TABLE), await box(BOARD)];
        const inside = (p: Box) => p.shown && p.x >= canvas.x - 1 && p.right <= canvas.right + 1 && p.y >= canvas.y - 1 && p.bottom <= canvas.bottom + 1;
        return inside(a) && inside(b) ? "" : JSON.stringify({ a, b });
      });
    });

    await test("it is kept with the chat: opened again, it fills the room still, and is given back at its own size", async () => {
      await table("Maximise");
      await until("the table fills the room", () => fills(TABLE));
      await sleep(1_200);
      await open();
      await page.waitForSelector(TABLE);
      await until("and does after a reload", () => fills(TABLE));
      await table("Restore");
      await until("its own size", async () => { const now = await own(TABLE); return Math.abs(now.w / now.h - was.table.w / was.table.h) < 0.05 && now.w < 900 ? "" : JSON.stringify(now); });
    });

    await test("taken by its handle it comes out of the room at its own size, under the pointer", async () => {
      await table("Maximise");
      await until("the table fills the room", () => fills(TABLE));
      const grip = (await page.locator(`${TABLE} > .pw-handle .pw-handle-ico`).boundingBox())!, full = await own(TABLE);
      const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 160, from.y + 128, { steps: 8 });
      await page.mouse.up();
      await sleep(500);
      const now = await own(TABLE);
      assert.ok(now.w < full.w - 100 && now.h < full.h - 100, `its own size: ${JSON.stringify(now)}`);
      assert.ok(Math.abs(now.x - full.x - 160) <= 17 && Math.abs(now.y - full.y - 128) <= 17, `where it was put: ${JSON.stringify(now)} from ${JSON.stringify(full)}`);
      assert.equal((await box(MUSIC)).shown, true, "and the rest is there again");
    });

    await test("closed while it fills the room, it leaves the canvas as it was, and opened again it is a piece like the others", async () => {
      await music("Maximise");
      await until("Music fills the room", () => fills(MUSIC));
      assert.equal((await app.api("POST", `/api/studio/${session}/close`)).status, 200);
      await page.waitForSelector(MUSIC, { state: "detached" });
      await until("the table is there", async () => ((await box(TABLE)).shown ? "" : "not shown"));
      await sleep(900);
      assert.equal((await app.api("POST", `/api/studio/${session}/open`)).status, 200);
      await page.waitForSelector(`${MUSIC} .st-window`);
      await sleep(900);
      assert.notEqual(await fills(MUSIC), "", "not over everything unasked");
      assert.equal((await box(TABLE)).shown, true, "the table is still there");
    });

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(failed.length ? `${passed} passed, ${failed.length} FAILED: ${failed.join("; ")}` : `${passed} passed`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => { console.error(err); process.exit(1); });
