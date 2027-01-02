/**
 * On a phone the piece being worked on has all the room there is (docs/PANACEA-SPEC.md, S-F1a), in a real browser on the built app:
 *
 *   - a tool that opens reaches from the header to the message box and from side to side, nothing of the canvas behind or beside it, and its
 *     name can be read in the header;
 *   - the next one to open, or one gone to in the dock, has the room in its place; one that is closed leaves it to the other;
 *   - Show all work gives the canvas, with every piece on it, and the header its chat; a piece gone to from there has the room again;
 *   - Maximise is still the whole screen, and Restore gives the room back;
 *   - with the keyboard up for the piece it ends above the message box; writing to Autora does not change it.
 *
 *   npx tsx tests/ui-phone-fill.test.ts      (PHONE_SHOTS=<dir> keeps pictures)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

const W = 390, H = 844, KEYS = 336;
const MUSIC = '.pw-engine[data-work="engine:studio"]', TABLE = ".pa-surface.is-data", BAR = ".top .pw-handle";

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
    /** Where the message box starts, once the conversation is folded to it. */
    const fills = (piece: string) => until(`${piece} has the room`, async () => {
      if (!(await page.locator(piece).first().isVisible())) return "it is not there";
      const t = await box(piece), header = await box("header.top"), say = await box(".conversation-flow");
      return t.left === 8 && t.right === W - 8 && t.top === header.bottom + 8 && Math.abs(t.bottom - (say.top - 8)) <= 1 ? "" : JSON.stringify({ t, header, say });
    });
    const keyboard = (cover: number) => page.evaluate((c) => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, "height", { configurable: true, get: () => innerHeight - c });
      vv.dispatchEvent(new Event("resize"));
    }, cover);
    /** A phone's way to the board or another piece: the "..." at the top right of the header (PhoneWorkMenu). */
    const dock = async (name: string | RegExp) => {
      await page.locator(".phone-work-btn").tap();
      await sleep(400);
      await page.locator(".phone-work-list").getByRole("menuitem", { name }).first().tap();
      await sleep(300);
    };

    const s = await app.newSession("Phone room", "build");
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".pa-board");
    await sleep(600);

    await test("a tool that opens has all the room: from the header to the message box, from side to side, nothing of the canvas around it", async () => {
      assert.equal((await app.api("POST", `/api/studio/${s}/open`)).status, 200);
      await page.waitForSelector(`${MUSIC} .st-window`);
      await fills(MUSIC);
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".pa-board")!).backgroundImage), "none", "no grid behind it either");
      await shot(page, "1-opens");
    });

    await test("its name can be read in the header, with Restore and Close beside it", async () => {
      // On a phone the piece with the room IS the card: its header says Restore (give the room back), not Maximise.
      const name = await box(`${BAR} .pw-handle-name`);
      assert.equal(await page.locator(`${BAR} .pw-handle-name`).innerText(), "Untitled song");
      assert.ok(await page.locator(`${BAR} .pw-handle-name`).evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `whole: ${JSON.stringify(name)}`);
      for (const word of ["Restore", "Close"]) {
        const b = await page.locator(`${BAR} button[aria-label^="${word}"]`).boundingBox();
        assert.ok(b && b.width >= 36 && b.height >= 36, `${word}: ${JSON.stringify(b)}`);
      }
    });

    await test("a table pasted beside it has the room in its place, and the dock goes back to the first", async () => {
      await page.evaluate((text) => {
        const d = new DataTransfer();
        d.setData("text/plain", text);
        document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
      }, "Region,Revenue\nNorth,120\nSouth,260\nWest,90");
      await fills(TABLE);
      await shot(page, "2-table");
      await dock("Music");
      await fills(MUSIC);
    });

    await test("Show all work gives the canvas with both on it and the header its chat; a piece gone to from there has the room again", async () => {
      await dock("The board");
      await until("both are in sight, in the canvas", async () => {
        const [a, b, header, say] = await Promise.all([box(MUSIC), box(TABLE), box("header.top"), box(".conversation-flow")]);
        return [a, b].every((r) => r.left >= 0 && r.right <= W && r.top >= header.bottom && r.bottom <= say.top) ? "" : JSON.stringify({ a, b, header, say });
      });
      assert.equal(await page.locator(BAR).count(), 0);
      assert.ok(await page.locator(".session-btn").isVisible(), "the chat's name is back");
      const [song, table] = [await box(MUSIC), await box(TABLE)];
      assert.ok(song.right - song.left >= 130, `as wide beside the others as on a computer: ${JSON.stringify(song)}`);
      await shot(page, "3-all");
      // Too small to work in from here: a tap anywhere on one goes to it, and presses nothing of the tool's.
      await page.touchscreen.tap((table.left + table.right) / 2, (table.top + table.bottom) / 2);
      await fills(TABLE);
      await dock("The board");
      await until("the canvas again", async () => ((await box(MUSIC)).right < W && (await page.locator(BAR).count()) === 0 ? "" : "not yet"));
      await sleep(500);
      await page.touchscreen.tap((song.left + song.right) / 2, (song.top + song.bottom) / 2);
      await fills(MUSIC);
      assert.equal(await page.locator(".is-takeover").count(), 0, "in the room, not on the whole screen");
      await dock("The board");
      await until("and again", async () => ((await box(MUSIC)).right < W && (await page.locator(BAR).count()) === 0 ? "" : "not yet"));
      await dock("Region, Revenue");
      await fills(TABLE);
    });

    await test("Restore on a table, which has no larger size, gives the canvas", async () => {
      await page.locator(`${BAR} button[aria-label^="Restore"]`).tap();
      await until("on the canvas", async () => ((await page.locator(BAR).count()) === 0 && (await box(TABLE)).right < W ? "" : "not yet"));
      await sleep(700);
      assert.equal(await page.locator(BAR).count(), 0, "and it stays there");
    });

    await test("the card is in the room, not the whole screen: Restore gives the board, and going to it again slots it back", async () => {
      await dock("Music");
      await fills(MUSIC);
      await until("the card in the room", async () => { const t = await box(`${MUSIC}.is-max`), h = await box("header.top"), s = await box(".conversation-flow"); return t.left === 8 && t.right === W - 8 && t.top === h.bottom + 8 && Math.abs(t.bottom - (s.top - 8)) <= 1 ? "" : JSON.stringify({ t, h, s }); });
      await page.locator(`${BAR} button[aria-label^="Restore"]`).tap();
      await until("not maximised", async () => ((await page.locator(".is-max").count()) ? "still" : ""));
      await dock("Music");
      await fills(MUSIC);
    });

    await test("with the keyboard up for the piece it ends above the message box; writing to Autora leaves it as it is", async () => {
      const rest = await box(MUSIC);
      await page.locator(`${MUSIC} button`).first().focus();
      await keyboard(KEYS);
      await until("it ends above the message box", async () => {
        const t = await box(MUSIC), say = await box(".conversation-flow");
        return t.bottom < H - KEYS && Math.abs(t.bottom - (say.top - 8)) <= 1 ? "" : JSON.stringify({ t, say });
      });
      await shot(page, "4-keyboard");
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await keyboard(0);
      await until("the room again", async () => ((await box(MUSIC)).bottom === rest.bottom ? "" : JSON.stringify(await box(MUSIC))));
      await page.locator('textarea[aria-label="Ask Autora"]').tap();
      await keyboard(KEYS);
      await sleep(700);
      // The keyboard is up for the chat, not for the work: the card keeps the room it had above the sheet.
      const writing = await box(MUSIC);
      assert.ok(writing.bottom <= rest.bottom + 1 && writing.bottom > H - KEYS, `the same size while the person writes to Autora: ${JSON.stringify({ writing, rest })}`);
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await keyboard(0);
      await sleep(500);
    });

    await test("the conversation spread over the work has the header to itself, and its words the bubble's whole width", async () => {
      app.script.push({ text: "Six evenings at the hall, from October to March, each with a person who opens the door and puts the chairs away again." });
      await app.turn(s, "What is planned for the hall?", 30_000);
      const size = page.getByRole("slider", { name: "Conversation size" });
      await size.press("End");
      await until("the chat's name is in the header, not the piece's", async () => {
        if (!(await page.locator(".conversation-flow.is-full").count())) return "not spread out";
        if (!(await page.locator(".conversation-flow .msg.agent").count())) return "the reply has not come";
        if (await page.locator(BAR).first().isVisible()) return "the piece's name is still there";
        return (await page.locator(".conversation-flow.is-full").count()) ? "" : "not spread out";
      });
      await shot(page, "5-conversation");
      const gaps = await page.locator(".conversation-flow .msg").evaluateAll((all) => all.map((m) => {
        const text = m.querySelector(".msg-text")!.getBoundingClientRect(), bubble = m.getBoundingClientRect(), mark = m.querySelector(".avatar")!.getBoundingClientRect();
        const who = m.querySelector(".msg-who")!.getBoundingClientRect();
        return { before: Math.round(text.left - bubble.left), over: Math.round(text.top - mark.bottom), line: Math.round(Math.abs(mark.top + mark.height / 2 - who.top - who.height / 2)) };
      }));
      assert.ok(gaps.length >= 2 && gaps.every((g) => g.before <= 14 && g.over >= 0 && g.line <= 2), `the mark stands beside the name, the words under both: ${JSON.stringify(gaps)}`);
      await size.press("Home");
      await until("the piece's name again, with the work in sight", async () => ((await page.locator(BAR).first().isVisible()) && !(await page.locator(".session-btn").isVisible()) ? "" : "not yet"));
      await sleep(600);
    });

    await test("opened again the chat shows a piece with all the room, the conversation folded as it was left; closed, it leaves it to the other", async () => {
      await page.reload();
      await page.waitForSelector(".conversation-flow .msg.agent", { state: "attached" });
      assert.equal(await page.locator(".conversation-flow.is-full").count(), 0, "the conversation is not spread over the work again");
      await until("one of them has it", async () => ((await page.locator(".is-max").count()) === 1 ? "" : "none"), 15_000);
      await page.locator(".pa-board").evaluate(() => undefined);
      await dock("Music");
      await fills(MUSIC);
      const close = async () => {
        await page.locator(`${BAR} button[aria-label^="Close"]`).tap();
        // It asks first (S-W8).
        await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Close", exact: true }).tap();
      };
      await close();
      await until("gone", async () => ((await page.locator(MUSIC).count()) ? "still there" : ""));
      await fills(TABLE);
      await close();
      await until("an empty canvas", async () => ((await page.locator(".is-max, .pa-surface").count()) || (await page.locator(BAR).count()) ? "not yet" : ""));
      assert.ok(await page.locator(".session-btn").isVisible(), "the header is the chat's again");
    });
    await ctx.close();
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed${failed.length ? `, ${failed.length} failed: ${failed.join("; ")}` : ""}`);
  if (failed.length) process.exit(1);
}

await main();
