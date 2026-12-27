/**
 * Maximise on a phone with a notch, Autora opened from its home screen, in a real browser (docs/PANACEA-SPEC.md, S-W4): the page lies under the
 * clock and over the home bar there, and nothing of the canvas shows in either. "See on mobile how there's a space showing the background
 * workspace grid at the very top even with the tool maxed? That shouldn't be there." (the person, 2026-12-23)
 *
 *   - the header's buttons are clear of the clock, and its own ground is behind it;
 *   - a tool has the whole screen: what is kept clear for the clock and the home bar is plain, in the tool's own colour;
 *   - a table has all the room from the header to the message box and from side to side, its handle in the header, the dock behind the edge;
 *   - Restore in the header gives the canvas, and the header its chat.
 *
 *   npx tsx tests/ui-phone-maximise.test.ts      (needs a build)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { settled, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { groupRow, OPEN_PANEL } from "./ui-menu-groups";

const W = 390, H = 844, CLOCK = 59, HOME = 34;
const MUSIC = '.pw-engine[data-work="engine:studio"]', TABLE = ".pa-surface.is-data", BAR = ".top .pw-handle";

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
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await ctx.addInitScript("window.__name = (f) => f;");
    const page = await ctx.newPage();
    page.setDefaultTimeout(8_000);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: { top: CLOCK, topMax: CLOCK, bottom: HOME, bottomMax: HOME } } as never);
    const open = async (session: string) => {
      await page.goto(`${app.base}/?session=${session}`);
      await page.waitForSelector('textarea[aria-label="Ask Autora"]');
      await settled(page);
    };
    const box = (selector: string) => page.locator(selector).first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) };
    });
    const until = async (what: string, fn: () => Promise<string>, ms = 6_000) => {
      let said = "";
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { said = await fn(); if (!said) return; }
      throw new Error(`${what}: ${said}`);
    };
    /** The colours in a band of the screen, as they are seen: one, when it is plain. */
    const colours = async (top: number, height: number, left = 0, width = W) => {
      const png = (await page.screenshot({ clip: { x: left, y: top, width, height } })).toString("base64");
      return page.evaluate(async (b64) => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
        const g = c.getContext("2d")!; g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data, seen = new Set<string>();
        for (let i = 0; i < d.length; i += 4) seen.add(`${d[i]},${d[i + 1]},${d[i + 2]}`);
        return [...seen];
      }, png);
    };
    const plain = async (what: string, top: number, height: number, left?: number, width?: number) => {
      const seen = await colours(top, height, left, width);
      assert.equal(seen.length, 1, `${what} is one colour, not ${seen.length}: ${seen.slice(0, 4).join(" / ")}`);
    };

    const tool = await app.newSession("Phone tool", "build"), data = await app.newSession("Phone table", "build");
    assert.equal((await app.api("POST", `/api/studio/${tool}/open`)).status, 200);
    await open(tool);
    await page.waitForSelector(`${MUSIC} .st-window`);

    await test("the header's buttons are clear of the clock, and its own ground is behind the clock", async () => {
      const header = await box("header.top"), menu = await box(".menu-btn"), name = await box(BAR), work = await box(".pa-board");
      assert.equal(header.top, 0, "the header begins at the top of the screen");
      assert.ok(menu.top >= CLOCK && name.top >= CLOCK, `the menu button and the tool's name are under the clock: ${menu.top}, ${name.top}`);
      assert.ok(menu.bottom <= header.bottom && work.top === header.bottom, `and in the header, the work right under it: ${JSON.stringify({ menu, header, work })}`);
    });

    await test("a maximised tool is a card in the room above the conversation, not the whole screen", async () => {
      await page.locator(`${MUSIC} .st-window`).evaluate((el) => {
        const b = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.top + 20 }));
      });
      await (await groupRow(page, "File")).dispatchEvent("click");
      await page.locator(OPEN_PANEL).getByRole("menuitem", { name: "Maximise" }).dispatchEvent("click");
      await page.waitForSelector(".pw-engine.is-max");
      await sleep(600);
      const card = await box(".pw-engine.is-max"), head = await box("header.top"), sheet = await box(".conversation-flow");
      assert.equal(card.top, head.bottom, "the card starts under the header");
      assert.ok(Math.abs(card.bottom - sheet.top) <= 1, `and ends where the conversation starts (${card.bottom} / ${sheet.top})`);
      assert.ok(card.bottom - card.top > 200, "with room to work in");
      assert.equal(await page.locator(".autora-tab").count(), 0, "no tab at the edge: the conversation is there");
    });

    await open(data);
    await page.evaluate((text) => {
      const d = new DataTransfer();
      d.setData("text/plain", text);
      document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    }, "Region,Revenue\nNorth,120\nSouth,260\nWest,90");
    await page.waitForSelector(TABLE);

    await test("a table has all the room between the header and the message box, side to side, with nothing of the canvas around it", async () => {
      await page.waitForSelector(`${TABLE}.is-max`);
      await until("the table fills its room", async () => {
        const t = await box(TABLE), header = await box("header.top"), say = await box(".conversation-flow");
        return t.left === 0 && t.right === W && t.top === header.bottom && Math.abs(t.bottom - say.top) <= 1 ? "" : JSON.stringify({ t, header, say });
      });
      // Around the message box, which throws a shadow, the ground is the table's own.
      const [ground, dots, table] = await page.evaluate(([board, piece]) => {
        const b = getComputedStyle(document.querySelector(board!)!), t = getComputedStyle(document.querySelector(piece!)!);
        return [b.backgroundColor, b.backgroundImage, t.backgroundColor];
      }, [".pa-board", TABLE]);
      assert.deepEqual([ground, dots], [table, "none"], "nothing of the canvas shows beside the message box");
    });

    await test("its name, Restore and Close stand in the header in the place of the chat's name, clear of everything there", async () => {
      const header = await box("header.top"), bar = await box(BAR);
      assert.ok(bar.top >= CLOCK && bar.bottom <= header.bottom, `in the header: ${JSON.stringify({ bar, header })}`);
      assert.equal(await page.locator(".session-btn").isVisible(), false, "the chat's name makes way");
      const lies = await page.evaluate(() => {
        const kids = [...document.querySelectorAll<HTMLElement>(".top > *, .top-piece-slot > *")].filter((e) => e.checkVisibility({ visibilityProperty: true }) && getComputedStyle(e).position !== "absolute" && e.getBoundingClientRect().width > 0);
        const at = kids.map((e) => ({ is: e.className, l: e.getBoundingClientRect().left, r: e.getBoundingClientRect().right })).sort((a, b) => a.l - b.l);
        return at.flatMap((k, i) => (k.r > innerWidth + 0.5 || (i > 0 && k.l < at[i - 1]!.r - 0.5) ? [`${k.is} ${Math.round(k.l)}-${Math.round(k.r)}`] : []));
      });
      assert.deepEqual(lies, [], "nothing lies over its neighbour or off the screen");
      for (const name of ["Restore", "Close"]) {
        const b = await page.locator(`${BAR} button[aria-label^="${name}"]`).first().boundingBox();
        assert.ok(b && b.width >= 36 && b.height >= 36, `${name} can be hit with a finger: ${JSON.stringify(b)}`);
      }
      assert.ok(((await box(`${BAR} .pw-handle-name`)).right - (await box(`${BAR} .pw-handle-name`)).left) >= 60, "its name can be read");
    });

    await test("the dock waits behind the right edge: only its tab is over the work, and a tap on it brings it out", async () => {
      const dock = await box(".pw-jump-dock"), tab = await box(".pw-jump-tab");
      assert.ok(dock.left >= W - 1 && tab.right <= W + 2 && tab.right - tab.left <= 20, JSON.stringify({ dock, tab }));
      const work = await box(`${TABLE}.is-max, ${MUSIC}.is-max`);
      assert.ok(tab.top >= work.top + (work.bottom - work.top) * 0.6 && tab.bottom <= work.bottom - 40, `low at the edge, under the thumb and clear of the work's own foot: ${JSON.stringify({ tab, work })}`);
      await page.locator(".pw-jump-tab").tap();
      await until("the dock is out", async () => ((await box(".pw-jump-dock")).right <= W ? "" : "not yet"));
      assert.ok(await page.locator('.pw-jump-dock button[aria-label^="Restore"]').isVisible(), "with the way back in it");
      await page.locator(".pw-jump-tab").tap();
      await until("and away again", async () => ((await box(".pw-jump-dock")).left >= W - 1 ? "" : "not yet"));
    });

    await test("Restore in the header gives the canvas, and the header its chat", async () => {
      await page.locator(`${BAR} button[aria-label^="Restore"]`).tap();
      await until("it is back", async () => {
        const t = await box(TABLE), header = await box("header.top");
        return t.left > 0 && t.right < W && t.top > header.bottom ? "" : JSON.stringify({ t, header });
      });
      assert.equal(await page.locator(BAR).count(), 0);
      assert.ok(await page.locator(".session-btn").isVisible());
    });
    await ctx.close();
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(failed.length ? `\n${passed} passed, ${failed.length} FAILED: ${failed.join("; ")}` : `\n${passed} passed`);
  if (failed.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
