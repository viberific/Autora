/**
 * Maximise on a desktop, in a real browser (docs/PANACEA-SPEC.md, S-W4, S-W7): the piece has the whole area beside the conversation,
 * edge to edge, with nothing of the canvas in sight; its handle stands in the app's header over its corner, and the dock waits behind the
 * right edge until its tab is pointed at, tapped or pressed. The dock goes from one piece to another in that area, Show all work and Restore
 * give the canvas back as it was seen, and it is kept with the chat.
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

const MUSIC = '.pw-engine[data-work="engine:studio"]', TABLE = ".pa-surface.is-data", BOARD = ".pa-board", DOCK = ".pw-jump-dock", TAB = ".pw-jump-tab", BAR = ".top .pw-handle";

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
    /** Empty when the piece is all there is to see: it has the canvas's whole area, edge to edge. */
    const fills = async (selector: string) => {
      const piece = await box(selector), canvas = await box(BOARD);
      const gaps = { left: piece.x - canvas.x, top: piece.y - canvas.y, right: canvas.right - piece.right, bottom: canvas.bottom - piece.bottom };
      return piece.shown && Object.values(gaps).every((gap) => Math.abs(gap) <= 1) ? "" : JSON.stringify({ ...gaps, shown: piece.shown });
    };
    /** Empty when nothing of the dock but its tab is over the work. */
    const tucked = async () => {
      const dock = await box(DOCK), tab = await box(TAB), canvas = await box(BOARD);
      return dock.x >= canvas.right - 1 && tab.x < canvas.right - 8 && tab.right <= canvas.right + 2 && tab.w <= 20 ? "" : JSON.stringify({ dock, tab, right: canvas.right });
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
    /** A button of the dock, which is brought out from behind the edge first when it is there. */
    const dock = async (name: string) => {
      if (await page.locator(TAB).count()) {
        await page.mouse.move(700, 500);
        await until("the dock is away", tucked);
        await page.locator(TAB).hover();
        await until("the dock is out", async () => { const at = await box(DOCK), canvas = await box(BOARD); return at.right <= canvas.right ? "" : JSON.stringify(at); });
      }
      await page.locator(DOCK).getByRole("button", { name, exact: true }).click();
    };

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

    await test("a maximised piece has the whole area, edge to edge, and the rest is away: the dock too, but for its tab", async () => {
      await music("Maximise");
      await until("Music fills the room", () => fills(MUSIC));
      assert.equal((await box(TABLE)).shown, false, "the table is away");
      await until("the dock is behind the edge", tucked);
    });

    await test("its name, Save, Restore and Close stand in the header, over its corner and clear of the header's own things", async () => {
      const bar = await box(BAR), canvas = await box(BOARD), header = await box("header.top");
      assert.ok(bar.shown && bar.y >= header.y && bar.bottom <= header.bottom, `in the header: ${JSON.stringify({ bar, header })}`);
      assert.ok(Math.abs(bar.x - canvas.x) <= 24, `where the piece begins: ${bar.x}, the piece at ${canvas.x}`);
      assert.deepEqual(await page.locator(`${BAR} button`).evaluateAll((all) => all.map((b) => (b.getAttribute("aria-label") ?? "").split(" ")[0])), ["Open", "Save", "Restore", "Close"]);
      const over = await page.evaluate((sel) => {
        const at = document.querySelector(sel)!.getBoundingClientRect();
        return [...document.querySelectorAll("header.top > *, header.top .top-mode, header.top .badge")].filter((el) => {
          const r = el.getBoundingClientRect();
          return !el.querySelector(sel.split(" ")[1]!) && !el.matches(".pw-handle") && r.width > 0 && r.right > at.left + 1 && r.left < at.right - 1;
        }).map((el) => el.className);
      }, BAR);
      assert.deepEqual(over, [], "nothing else of the header is under it");
    });

    await test("in a header too full for all of it things give way in turn, nothing lies over its neighbour, and all of it comes back", async () => {
      /** What stands in the header, from left to right: what is in a slot stands there too. */
      const row = () => page.evaluate(`(() => {
        const standing = (at) => [...at.children].flatMap((k) => {
          const css = getComputedStyle(k), r = k.getBoundingClientRect();
          if (css.display === "contents") return standing(k);
          return css.display === "none" || css.visibility === "hidden" || css.position === "absolute" || !r.width ? [] : [{ what: k.className, left: r.left, right: Math.max(r.right, ...[...k.querySelectorAll("button")].map((b) => b.getBoundingClientRect().right)) }];
        });
        return standing(document.querySelector("header.top"));
      })()`) as Promise<{ what: string; left: number; right: number }[]>;
      const whole = await row(), has = (kids: typeof whole, what: string) => kids.some((k) => k.what.includes(what));
      assert.ok(has(whole, "top-mode"), "with room for it the theme switch is there");
      for (const [width, height] of [[1000, 700], [860, 700], [700, 900], [860, 700], [1000, 700]] as const) {
        await page.setViewportSize({ width, height });
        await until(`the header at ${width}`, async () => {
          const kids = await row();
          return kids.every((k, i) => k.right <= (kids[i + 1]?.left ?? width) + 0.5) ? "" : JSON.stringify(kids);
        });
        const name = await page.locator(`${BAR} .pw-handle-name`).evaluate((el) => ({ shown: el.clientWidth, whole: el.scrollWidth }));
        assert.ok(name.shown >= Math.min(96, name.whole) - 1, `the piece's name can be read at ${width}: ${JSON.stringify(name)}`);
        if (width === 700) assert.ok(!has(await row(), "top-mode"), "the theme switch has given way");
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await until("all of it is back", async () => { const kids = await row(); return JSON.stringify(kids.map((k) => [k.what, Math.round(k.left)])) === JSON.stringify(whole.map((k) => [k.what, Math.round(k.left)])) ? "" : JSON.stringify(kids); });
      await until("Music fills the room still", () => fills(MUSIC));
    });

    await test("the dock comes out for the keys as well, and Escape puts it back", async () => {
      await page.mouse.move(700, 500);
      await until("the dock is away", tucked);
      await page.locator(TAB).focus();
      await page.keyboard.press("Enter");
      await until("its first button has the keys", async () => page.evaluate((sel) => (document.activeElement?.closest(sel) ? "" : document.activeElement?.className ?? "nothing"), DOCK));
      await page.keyboard.press("Escape");
      await until("the dock is away again", tucked);
      assert.equal(await page.evaluate((sel) => document.activeElement?.matches(sel), TAB), true, "and its tab has the keys");
    });

    await test("a press on its tab brings it out and keeps it, and one while it says Hide puts it away", async () => {
      const out = async () => { const at = await box(DOCK), canvas = await box(BOARD); return at.right <= canvas.right ? "" : JSON.stringify(at); };
      await page.mouse.move(700, 500);
      await until("the dock is away", tucked);
      const at = (await page.locator(TAB).boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await sleep(150); // it is on its way out as the button goes down
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      await until("the dock is out", out);
      await sleep(900);
      assert.equal(await out(), "", "the press that came as it opened did not put it away");
      assert.equal(await page.locator(TAB).getAttribute("title"), "Hide");
      await page.locator(TAB).click();
      await until("the dock is away again", tucked);
    });

    await test("the dock goes from one piece to another in that room", async () => {
      await dock(`Jump to ${title}`);
      await until("the table fills it in its place", () => fills(TABLE));
      assert.equal((await box(MUSIC)).shown, false, "and Music is away");
      await dock("Jump to Music");
      await until("and Music again", () => fills(MUSIC));
    });

    await test("nothing but the person's Restore moves it: the wheel at its edges does nothing", async () => {
      const before = await own(MUSIC), canvas = await box(BOARD);
      for (const [x, y] of [[canvas.x + 2, canvas.y + 2], [canvas.x + canvas.w / 2, canvas.bottom - 3], [canvas.x + canvas.w / 2, canvas.y + 4]] as const) {
        await page.mouse.move(x, y);
        await page.mouse.wheel(0, 300);
        await page.mouse.wheel(200, 0);
      }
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

    await test("the dock's Maximise is for the piece worked on last, and gives it back", async () => {
      await page.locator(TABLE).click({ position: { x: 40, y: 60 } });
      const name = await page.locator(`${DOCK} [data-max]`).getAttribute("aria-label");
      assert.equal(name, `Maximise ${title}`);
      await dock(name!);
      await until("the table fills the room", () => fills(TABLE));
      await dock(`Restore ${title}`);
      await until("and is given back", async () => ((await box(MUSIC)).shown && (await box(TABLE)).shown ? "" : "still away"));
      assert.equal(await page.locator(TAB).count(), 0, "with the dock in its place on the canvas");
    });

    await test("Restore in the header gives it back too, and so does a double-click on the name there", async () => {
      for (const back of [() => page.locator(BAR).getByRole("button", { name: "Restore" }).click(), () => page.locator(`${BAR} .pw-handle-name`).dblclick()]) {
        await table("Maximise");
        await until("the table fills the room", () => fills(TABLE));
        await back();
        await until("it is given back", async () => ((await box(MUSIC)).shown && !(await page.locator(BAR).count()) ? "" : "still away"));
      }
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
      const grip = (await page.locator(`${BAR} .pw-handle-ico`).boundingBox())!, full = await own(TABLE);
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
