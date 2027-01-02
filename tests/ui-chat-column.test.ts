/**
 * The conversation on a desktop, in a real browser (docs/PANACEA-SPEC.md, S-C3d): set into the left of the chat page from the header to
 * the foot, at a width of its own whatever has been said, with only its right edge to pull; and the work, which has everything beside it:
 * a maximised piece fills that, and goes on filling it when the conversation is pulled wider, the window resized or the menu folded.
 * A window taller than it is wide with no room for two columns (a tablet held upright) has the conversation along its foot instead.
 *
 * Needs a build (npm run build) and a browser.
 *
 *   npx tsx tests/ui-chat-column.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { settled, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { groupRow, OPEN_PANEL } from "./ui-menu-groups";

interface Box { x: number; y: number; w: number; h: number; right: number; bottom: number }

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
  const box = (page: Page, selector: string) => page.locator(selector).first().evaluate((el): Box => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
  });
  const flow = (page: Page) => box(page, ".conversation-flow");
  const board = (page: Page) => box(page, ".pa-board");
  const near = (a: number, b: number, by = 1.5) => Math.abs(a - b) <= by;
  const seam = (page: Page) => page.getByRole("separator", { name: "Resize the conversation", exact: true });
  const until = async (what: string, fn: () => Promise<string>, ms = 8_000) => {
    let said = "";
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { said = await fn(); if (!said) return; }
    throw new Error(`${what}: ${said}`);
  };
  const open = async (session: string, size: { width: number; height: number }, more: { stored?: Record<string, string>; hasTouch?: boolean } = {}) => {
    const context = await browser.newContext({ viewport: size, hasTouch: more.hasTouch ?? false });
    if (more.stored) await context.addInitScript((kept) => { for (const [key, value] of Object.entries(kept)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value); }, more.stored);
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${session}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    await settled(page);
    return page;
  };
  /** The conversation from the header to the foot of the window, and the canvas with everything beside it. */
  const setLeft = async (page: Page, width: number) => {
    const chat = await flow(page), canvas = await board(page), view = page.viewportSize()!;
    const header = await box(page, "header.top");
    assert.ok(near(chat.y, header.bottom) && near(chat.bottom, view.height), `from the header (${header.bottom}) to the foot (${view.height}): ${JSON.stringify(chat)}`);
    assert.ok(near(chat.w, width, 2), `${width} wide: ${chat.w}`);
    assert.ok(near(chat.x, header.x), `against the menu (${header.x}): ${chat.x}`);
    assert.ok(near(canvas.x, chat.right, 2) && near(canvas.right, view.width) && near(canvas.y, chat.y) && near(canvas.bottom, view.height), `the canvas has the rest: ${JSON.stringify(canvas)}`);
  };
  try {
    const empty = await app.newSession("Column", "build");
    const page = await open(empty, { width: 1440, height: 900 }, {
      // Where the window used to float, a small block: nobody is left with it.
      stored: { "autora.chat.float": JSON.stringify({ x: 300, y: 200, w: 340, h: 280, snap: null, sized: true }) },
    });

    await test("it stands at the left from the header to the foot, and cannot be moved; with something said and nothing on the canvas it has half the page, until there is work", async () => {
      await setLeft(page, 360);
      app.script.push({ text: "A short reply." });
      await app.turn(empty, "hello", 60_000);
      await page.locator(".conversation-flow .msg.agent", { hasText: "A short reply." }).waitFor();
      const half = (1440 - (await box(page, "header.top")).x) / 2;
      await setLeft(page, Math.min(720, half));
      // What was said is by the message box, at the foot.
      const said = await box(page, ".conversation-flow .msg.agent"), entry = await box(page, ".conversation-flow__entry");
      assert.ok(entry.y - said.bottom < 120, `the reply (${said.bottom}) is by the message box (${entry.y})`);
      assert.equal(await page.getByRole("button", { name: "Move conversation" }).count(), 0, "nothing to move it with");
      assert.equal(await page.locator(".conversation-flow__size").count(), 0, "and no corners to pull it into a block by");
      assert.equal((await app.api("POST", `/api/studio/${empty}/open`)).status, 200);
      await page.waitForSelector('.pw-engine[data-work="engine:studio"] .st-window');
      await setLeft(page, 360);
    });

    await test("only its right edge is pulled: wider and narrower within limits, by keyboard too, back with a double click, and kept", async () => {
      const pull = async (dx: number) => {
        const s = (await seam(page).boundingBox())!, x = s.x + s.width / 2, y = s.y + s.height / 3;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y, { steps: 6 });
        await page.mouse.up();
      };
      await pull(120);
      await setLeft(page, 480);
      await page.reload();
      await page.waitForSelector('textarea[aria-label="Ask Autora"]');
      await settled(page);
      await setLeft(page, 480);
      await pull(2_000);
      const chat = await flow(page), canvas = await board(page);
      assert.ok(chat.w <= canvas.w + 2 && chat.w > 480, `never more than the work beside it: ${chat.w} and ${canvas.w}`);
      await pull(-2_000);
      const least = (await flow(page)).w;
      assert.ok(least >= 320 && least < 360, `never too narrow for its message box: ${least}`);
      await seam(page).focus();
      await page.keyboard.press("ArrowRight");
      await setLeft(page, least + 16);
      await seam(page).dblclick();
      await setLeft(page, 360);
    });

    /** Empty when the piece fills the room beside the conversation, from the header to the foot and edge to edge (tests/ui-maximise.test.ts
        has the rest). */
    const fills = async (selector: string) => {
      const piece = await box(page, selector), canvas = await board(page);
      const gaps = { left: piece.x - canvas.x, top: piece.y - canvas.y, right: canvas.right - piece.right, bottom: canvas.bottom - piece.bottom };
      return Object.values(gaps).every((gap) => Math.abs(gap) <= 1) ? "" : JSON.stringify(gaps);
    };
    /** The room changes in each way it can, and the piece fills it still. */
    const followsTheRoom = async (selector: string) => {
      await until("maximised, it fills the room", () => fills(selector));
      const before = await box(page, selector);
      await seam(page).focus();
      for (let i = 0; i < 2; i += 1) await page.keyboard.press("Shift+ArrowRight");
      await setLeft(page, 360 + 128);
      await until("the conversation pulled wider", () => fills(selector));
      assert.ok(near((await box(page, selector)).w, before.w - 128, 3), "it gave up what the conversation took");
      await page.setViewportSize({ width: 1640, height: 1000 });
      await until("the window made larger", () => fills(selector));
      await page.getByRole("button", { name: "Fold the menu to icons" }).or(page.getByRole("button", { name: "Show the whole menu" })).first().click();
      await settled(page);
      await until("the menu folded or unfolded", () => fills(selector));
      await page.setViewportSize({ width: 1440, height: 900 });
      await until("and smaller again", () => fills(selector));
      await seam(page).dblclick();
      await until("the conversation as it was", () => fills(selector));
    };

    await test("a maximised app fills the room beside it, and goes on filling it as that changes", async () => {
      assert.equal((await app.api("POST", `/api/studio/${empty}/open`)).status, 200);
      const music = '.pw-engine[data-work="engine:studio"]';
      await page.waitForSelector(`${music} .st-window`);
      await sleep(600);
      const own = await box(page, music);
      const pick = async (entry: "Maximise" | "Restore") => {
        await page.locator(`${music} .st-window`).evaluate((el) => {
          const b = el.getBoundingClientRect();
          el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.top + 20 }));
        });
        await (await groupRow(page, "File")).dispatchEvent("click");
        await page.locator(OPEN_PANEL).getByRole("menuitem", { name: entry }).dispatchEvent("click");
        await sleep(600);
      };
      await pick("Maximise");
      await followsTheRoom(music);
      await pick("Restore");
      const back = await box(page, music);
      assert.ok(near(back.w, own.w, 3) && near(back.h, own.h, 3), `given back: ${back.w}x${back.h}, not ${own.w}x${own.h}`);
      assert.equal((await app.api("POST", `/api/studio/${empty}/close`)).status, 200);
      await page.waitForSelector(music, { state: "detached" });
    });

    await test("so does a maximised table", async () => {
      await page.evaluate((text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }, "Region,Revenue\nNorth,120\nSouth,260\nWest,90");
      const table = ".pa-surface.is-data";
      await page.waitForSelector(table);
      await sleep(600);
      const max = async (word: "Maximise" | "Restore") => {
        await page.locator(table).focus();
        await page.keyboard.press("Shift+F10");
        await page.locator(`.pa-board-menu-icons > button[data-icon="${word}"]`).click();
        await sleep(600);
      };
      await max("Maximise");
      await followsTheRoom(table);
      await max("Restore");
      assert.notEqual(await fills(table), "", "its own size again");
    });
    await page.context().close();

    await test("a tablet held upright has it along the foot at the full width, the work above it, and its top edge to pull", async () => {
      const tablet = await open(empty, { width: 820, height: 1180 }, { hasTouch: true });
      const chat = await flow(tablet), canvas = await board(tablet);
      assert.ok(near(chat.x, 0) && near(chat.w, 820) && near(chat.bottom, 1180), `along the foot: ${JSON.stringify(chat)}`);
      assert.ok(near(canvas.w, 820) && near(canvas.bottom, chat.y, 2) && canvas.h > chat.h, `the work above it, with more of the screen: ${JSON.stringify(canvas)}`);
      const s = (await seam(tablet).boundingBox())!;
      await tablet.mouse.move(410, s.y + s.height / 2);
      await tablet.mouse.down();
      await tablet.mouse.move(410, s.y - 100, { steps: 5 });
      await tablet.mouse.up();
      assert.ok(near((await flow(tablet)).h, chat.h + 100, 6), `pulled up by 100: ${chat.h} -> ${(await flow(tablet)).h}`);
      // On its side there is room for two columns: the conversation is at the left again, at the width it has there.
      await tablet.setViewportSize({ width: 1180, height: 820 });
      await settled(tablet);
      await setLeft(tablet, 360);
      await tablet.context().close();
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
