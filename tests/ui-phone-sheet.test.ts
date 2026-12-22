/**
 * The phone's conversation sheet and menu drawer, moving, in a real browser on the built app:
 *
 *   - pulling the sheet open to full and back down keeps the messages on the newest one, every frame of the move and at
 *     rest (it used to slide the list to the oldest message as it opened to full), and the move does not let go of the
 *     live edge: a message that lands afterwards is followed;
 *   - held mid-drag, the sheet opens no gap between the newest message and the message box (an invisible preview kept
 *     its 44px there until the finger let go);
 *   - closing the menu drawer slides the same drawer out: it is never taken off the page and put back in the middle of
 *     closing (it used to vanish for a frame, then a new one slid out).
 *
 *   npx tsx tests/ui-phone-sheet.test.ts      (needs npm run build)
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
const LONG = Array.from({ length: 12 }, (_, i) => `Line ${i + 1} of a reply long enough to need scrolling in the sheet.`).join("\n\n");

/** Records, every frame, how far the message list is from its newest message, until stopped. */
async function watchGap(page: Page) {
  // A string, not a function: tsx would wrap the named function inside in a helper the page does not have.
  await page.evaluate(`(() => {
    window.gaps = []; window.gapStop = false;
    const tick = () => {
      const list = document.querySelector(".conversation-flow .thread");
      if (list) window.gaps.push(Math.round(list.scrollHeight - list.scrollTop - list.clientHeight));
      if (!window.gapStop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  })()`);
  return async () => page.evaluate(() => {
    const w = window as unknown as { gaps: number[]; gapStop: boolean };
    w.gapStop = true;
    return w.gaps;
  });
}

/** A finger on the sheet's left half, pulled from one height to another in small steps. */
async function pull(cdp: CDPSession, x: number, from: number, to: number) {
  const steps = 16;
  const at = (y: number) => [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + ((to - from) * i) / steps) });
    await sleep(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  try {
    const s = await app.newSession("Sheet", "build");
    for (let i = 0; i < 4; i++) {
      app.script.push({ text: LONG });
      await app.turn(s, `Question ${i + 1}`, 30_000);
    }
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    // Half open to start with, so there is a sheet to pull.
    await ctx.addInitScript(() => { try { localStorage.setItem("autora.chat.sheet", "half"); } catch { /* none */ } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    const cdp = await ctx.newCDPSession(page);
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".conversation-flow.is-sheet .thread .msg", { timeout: 20_000 });
    await sleep(1500);

    const sheet = async () => (await page.locator(".conversation-flow.is-sheet").boundingBox())!;
    const gapNow = () => page.evaluate(() => {
      const list = document.querySelector<HTMLElement>(".conversation-flow .thread")!;
      return Math.round(list.scrollHeight - list.scrollTop - list.clientHeight);
    });

    await test("the conversation is long enough to scroll, and starts on its newest message", async () => {
      const room = await page.evaluate(() => {
        const list = document.querySelector<HTMLElement>(".conversation-flow .thread")!;
        return list.scrollHeight - list.clientHeight;
      });
      assert.ok(room > 200, `the list scrolls (${room}px of it)`);
      assert.ok((await gapNow()) <= 2, "on the newest");
    });

    await test("pulled open to full, the list stays on the newest message the whole way, and at rest", async () => {
      const box = await sheet();
      const stop = await watchGap(page);
      await pull(cdp, box.x + 40, box.y + 30, 40);
      await sleep(900);
      const gaps = await stop();
      assert.ok(await page.locator(".conversation-flow.is-full").count() === 1, "the sheet settled at full");
      const worst = Math.max(...gaps);
      assert.ok(worst <= 4, `never more than a few pixels off the newest (worst ${worst}px over ${gaps.length} frames)`);
      assert.ok((await gapNow()) <= 2, "on the newest at rest");
    });

    await test("pushed back down to half, the same", async () => {
      const box = await sheet();
      const stop = await watchGap(page);
      await pull(cdp, box.x + 40, box.y + 30, H * 0.5);
      await sleep(900);
      const gaps = await stop();
      assert.equal(await page.locator(".conversation-flow.is-full").count(), 0, "no longer full");
      const worst = Math.max(...gaps);
      assert.ok(worst <= 4, `never more than a few pixels off the newest (worst ${worst}px over ${gaps.length} frames)`);
    });

    await test("held mid-drag, nothing opens up between the newest message and the message box (Brian, 2026-12-21)", async () => {
      // The room under the list's foot, from the list's bottom edge to the message box's top edge.
      const under = () => page.evaluate(() => {
        const list = document.querySelector<HTMLElement>(".conversation-flow .thread")!.getBoundingClientRect();
        const entry = document.querySelector<HTMLElement>(".conversation-flow__entry")!.getBoundingClientRect();
        return Math.round(entry.top - list.bottom);
      });
      const atRest = await under();
      const box = await sheet();
      const x = box.x + 40, from = box.y + 60;
      const at = (y: number) => [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
      const held: number[] = [];
      for (const dy of [-20, -60, -100, 40]) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + dy) });
        await sleep(120);
        assert.ok(await page.locator(".conversation-flow[data-gliding]").count() === 1, "the sheet is being dragged");
        held.push(await under());
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(900);
      for (const h of held) assert.ok(h <= atRest + 2, `no gap while the finger is down (${held.join(", ")}px; ${atRest}px at rest)`);
    });

    await test("after the moves the thread still follows: a new reply lands in view", async () => {
      await sleep(700); // past the thread's touch tail
      app.script.push({ text: `${LONG}\n\nThe very last line.` });
      await app.turn(s, "One more", 30_000);
      await page.waitForFunction(() => document.querySelector(".conversation-flow .thread")?.textContent?.includes("The very last line."));
      await sleep(600);
      assert.ok((await gapNow()) <= 2, "followed to the newest");
    });

    await test("closing the menu slides the same drawer out, never taken off the page halfway", async () => {
      await page.getByRole("button", { name: "Open the menu" }).click();
      await page.waitForSelector(".drawer-scrim .rail.is-drawer");
      await sleep(400);
      await page.evaluate(`(() => {
        window.drawerLog = [];
        const rail = document.querySelector(".drawer-scrim .rail.is-drawer");
        new MutationObserver(() => {
          const now = document.querySelector(".drawer-scrim .rail.is-drawer");
          window.drawerLog.push(!now ? "gone" : now === rail ? (now.closest(".is-leaving") ? "leaving" : "open") : "new");
        }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
      })()`);
      await page.mouse.click(W - 10, H / 2);
      await page.waitForSelector(".drawer-scrim", { state: "detached", timeout: 3000 });
      const log = await page.evaluate(() => (window as unknown as { drawerLog: string[] }).drawerLog);
      const steps = log.filter((x, i) => x !== log[i - 1]);
      assert.ok(!steps.includes("new"), `the drawer that slides out is the one that was open (${steps.join(" → ")})`);
      assert.equal(steps.indexOf("gone"), steps.length - 1, `it goes only at the end (${steps.join(" → ")})`);
      assert.equal(steps[0], "leaving", `it starts leaving at once (${steps.join(" → ")})`);
    });

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
