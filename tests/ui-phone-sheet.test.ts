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
    // Work on the canvas: with none the sheet opens at full (the last test).
    await app.api("POST", `/api/studio/${s}/open`);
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

    await test("a flick from half to full glides, it does not snap (Brian, 2026-12-28)", async () => {
      /* A half sheet is inset 8px and a full one 6px (ConversationFlow.css), so opening to full changes the width as well
         as the height. The glide used to bail on any width change, so half to full snapped while a little to half slid. */
      assert.ok(await page.locator(".conversation-flow.is-full").count() === 1, "starting at full");
      /* Back down to half first, so the move under test is half to full. */
      const down = await sheet();
      await pull(cdp, down.x + 40, down.y + 30, H * 0.5);
      await sleep(900);
      assert.equal(await page.locator(".conversation-flow.is-full").count(), 0, "back at half");
      /* Sample the sheet's height every frame while it goes to full: a glide shows in-between heights, a snap does not. */
      await page.evaluate(`(() => {
        window.heights = []; window.sampleStop = false;
        const tick = () => {
          const el = document.querySelector(".conversation-flow.is-sheet");
          if (el) window.heights.push(Math.round(el.getBoundingClientRect().height));
          if (!window.sampleStop) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })()`);
      const up = await sheet();
      await pull(cdp, up.x + 40, up.y + 30, 40);
      await sleep(900);
      const heights = await page.evaluate(() => {
        const w = window as unknown as { heights: number[]; sampleStop: boolean };
        w.sampleStop = true;
        return w.heights;
      });
      const lo = Math.min(...heights), hi = Math.max(...heights);
      const between = heights.filter((h) => h > lo + 8 && h < hi - 8).length;
      assert.ok(between >= 3, `in-between heights seen on the way (${between} of ${heights.length} frames; ${lo}..${hi})`);
      assert.ok(await page.locator(".conversation-flow.is-full").count() === 1, "settled at full");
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

    /** Records the sheet on every frame of a move and at rest around it, until stopped. */
    const watchSheet = async () => {
      await page.evaluate(`(() => {
        window.seen = []; window.seenStop = false;
        const q = (s) => document.querySelector(".conversation-flow" + s);
        const tick = () => {
          const box = (el) => el.getBoundingClientRect();
          const sheet = box(q("")), list = box(q("__conversation")), entry = box(q("__entry"));
          const bubbles = [...document.querySelectorAll(".conversation-flow .msg")], last = bubbles[bubbles.length - 1];
          window.seen.push({
            gliding: q("").hasAttribute("data-gliding"), collapsed: q("").classList.contains("is-collapsed"),
            h: sheet.height, top: sheet.top, foot: sheet.bottom, listTop: list.top, listFoot: list.bottom, entryTop: entry.top, last: box(last).bottom,
            shadows: [q(""), q(" .composer-box"), last].map((el) => getComputedStyle(el).boxShadow).join("|"),
            cut: [q(""), q("__column"), q("__entry-area"), q("__entry"), last].some((el) => { const c = getComputedStyle(el); return c.overflow !== "visible" || c.clipPath !== "none" || c.maskImage !== "none"; }),
            words: Number(getComputedStyle(q("__conversation")).opacity),
          });
          if (!window.seenStop) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })()`);
      return () => page.evaluate("window.seenStop = true, window.seen") as Promise<{
        gliding: boolean; collapsed: boolean; h: number; top: number; foot: number; listTop: number; listFoot: number; entryTop: number; last: number;
        shadows: string; cut: boolean; words: number;
      }[]>;
    };
    const press = async (key: string) => {
      await page.evaluate(() => document.querySelector<HTMLElement>(".conversation-flow__handle")!.focus({ preventScroll: true }));
      await page.keyboard.press(key);
    };

    await test("through every height and back, nothing pops: shadows, message box, messages and the last frame (2026-12-30)", async () => {
      /* The top bubble was masked at rest and not while the sheet moved, and the column was clipped only while it moved: a mask and
         a clip each take a shadow with them, so shadows came and went with every pull. Folding ran past the strip and sprang back,
         as the strip was measured without its preview. */
      for (const move of ["End", "ArrowDown", "Home", "tap", "End", "Home", "ArrowUp"]) {
        const stop = await watchSheet();
        if (move === "tap") await page.locator(".conversation-flow__preview").tap(); else await press(move);
        await sleep(1000);
        const seen = await stop(), moving = seen.filter((f) => f.gliding), rest = seen[seen.length - 1];
        assert.ok(moving.length > 5 && !rest.gliding, `${move}: it moved, and settled (${moving.length} frames)`);
        for (const f of moving) {
          assert.equal(f.shadows, rest.shadows, `${move}: the shadows are the resting ones`);
          assert.ok(!f.cut, `${move}: nothing clips or masks what casts them`);
          assert.ok(Math.abs(f.foot - rest.foot) < 1 && Math.abs(f.entryTop - rest.entryTop) < 1, `${move}: the foot and the message box hold still (${f.entryTop} / ${rest.entryTop})`);
          assert.ok(f.listTop >= f.top && f.listFoot <= f.entryTop + 1, `${move}: the messages are inside the sheet (${JSON.stringify(f)})`);
          if (f.words > 0.05) assert.ok(f.last <= f.entryTop && f.entryTop - f.last < 40, `${move}: the newest stands on the message box (${f.last} / ${f.entryTop})`);
        }
        const heights = seen.map((f) => f.h), low = Math.min(heights[0], rest.h), high = Math.max(heights[0], rest.h);
        assert.ok(heights.every((h) => h >= low - 1 && h <= high + 1), `${move}: never past where it is going (${low}-${high}: ${Math.min(...heights)}-${Math.max(...heights)})`);
        assert.ok(Math.abs(moving[moving.length - 1].h - rest.h) < 8, `${move}: it lands where it rests (${moving[moving.length - 1].h} / ${rest.h})`);
      }
    });

    await test("a glide cut short goes on from where it is", async () => {
      const stop = await watchSheet();
      await press("End");
      await sleep(200);
      await press("Home");
      await sleep(1000);
      const seen = await stop();
      await press("ArrowUp");
      await sleep(900);
      assert.ok(seen[seen.length - 1].collapsed, "folded");
      const steps = seen.slice(1).map((f, i) => Math.abs(f.h - seen[i].h));
      assert.ok(Math.max(...steps) < 260, `no jump between two frames (${Math.round(Math.max(...steps))}px)`);
    });

    await test("on a slow phone a glide is seen to move, not only to arrive", async () => {
      /* Every message was styled again three times a move, which held a glide to 2 frames under this throttle. */
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      try {
        for (const key of ["End", "ArrowDown"]) {
          const stop = await watchSheet();
          await press(key);
          await sleep(1500);
          const heights = new Set((await stop()).map((f) => Math.round(f.h)));
          assert.ok(heights.size >= 6, `${key}: ${heights.size} heights on the way`);
        }
      } finally { await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }); }
    });

    await test("held mid-drag, the messages stay on screen and the message box does not move (Brian, 2026-12-27)", async () => {
      /* The pin that stops the list being laid out every frame was measured after data-gliding was set, when the rule
         that pins it had already collapsed it: the list was pinned at 0px and every message vanished until the finger
         let go, leaving only the message box. The entry box was squeezed out the same way as the sheet closed. */
      const state = () => page.evaluate(`(() => {
        const q = (s) => document.querySelector(s);
        const list = q(".conversation-flow__conversation").getBoundingClientRect();
        const entry = q(".conversation-flow__entry").getBoundingClientRect();
        const sheet = q(".conversation-flow.is-sheet").getBoundingClientRect();
        const msgs = [...document.querySelectorAll(".conversation-flow .msg")];
        const shown = msgs.filter((m) => { const b = m.getBoundingClientRect(); return b.height > 4 && b.bottom > sheet.top + 2 && b.top < sheet.bottom - 2 && b.bottom > list.top + 2 && b.top < list.bottom - 2; }).length;
        return { listH: Math.round(list.height), entryTop: Math.round(entry.top), entryH: Math.round(entry.height), shown, gliding: q(".conversation-flow.is-sheet").hasAttribute("data-gliding") };
      })()`) as Promise<{ listH: number; entryTop: number; entryH: number; shown: number; gliding: boolean }>;
      const atRest = await state();
      assert.ok(atRest.shown > 0, "a message is on screen at rest");
      const box = await sheet();
      const x = box.x + 40, from = box.y + 30;
      const at = (y: number) => [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
      const held: Array<{ listH: number; entryTop: number; entryH: number; shown: number; gliding: boolean }> = [];
      for (const dy of [-40, -120, 40, 120]) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + dy) });
        await sleep(140);
        held.push(await state());
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(900);
      for (const h of held) {
        assert.ok(h.gliding, "the sheet is being dragged");
        assert.ok(h.listH > 100, `the message list keeps its height mid-drag (${h.listH}px, was ${atRest.listH}px)`);
        assert.ok(h.shown > 0, `messages stay on screen mid-drag (${h.shown} shown)`);
        assert.ok(Math.abs(h.entryTop - atRest.entryTop) <= 2, `the message box stays put mid-drag (${h.entryTop}px, was ${atRest.entryTop}px)`);
        assert.ok(h.entryH >= atRest.entryH - 2, `the message box keeps its height mid-drag (${h.entryH}px, was ${atRest.entryH}px)`);
      }
    });

    await test("a descendant animation (the working mark breathing) does not stop the sheet settling after a drag", async () => {
      await page.evaluate(`(() => {
        const st = document.createElement("style");
        st.textContent = "@keyframes spinX { to { transform: rotate(360deg); } } .spin-x { display:inline-block; width:4px; height:4px; animation: spinX 2s linear infinite; }";
        document.head.appendChild(st);
        const d = document.createElement("span"); d.className = "spin-x"; d.textContent = ".";
        document.querySelector(".conversation-flow.is-sheet .conversation-flow__entry").appendChild(d);
      })()`);
      try {
        const box = await sheet();
        await pull(cdp, box.x + 40, box.y + 20, box.y + 300);
        await sleep(1200);
        const gliding = await page.locator(".conversation-flow.is-sheet[data-gliding]").count();
        const inline = await page.evaluate(() => (document.querySelector<HTMLElement>(".conversation-flow.is-sheet")!).style.height);
        assert.equal(gliding, 0, "settled: data-gliding is gone");
        assert.equal(inline, "", "and the inline height from the drag is cleared");
      } finally {
        await page.evaluate(`document.querySelector(".spin-x")?.remove()`);
      }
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

    await test("the sheet has three heights only: canvas only, half and full (Brian, 2026-12-28)", async () => {
      /* "A little" (a third of the screen) was the stop the sheet got caught at between retracted and half. */
      const levels = await page.evaluate(() => {
        const handle = document.querySelector(".conversation-flow__handle")!;
        return { min: handle.getAttribute("aria-valuemin"), max: handle.getAttribute("aria-valuemax") };
      });
      assert.equal(levels.min, "0");
      assert.equal(levels.max, "2", "three heights: 0 canvas only, 1 half, 2 full");
      await page.evaluate(() => { try { localStorage.setItem("autora.chat.sheet", "half"); localStorage.removeItem("autora.chat.folded"); } catch { /* none */ } });
      await page.reload();
      await page.waitForSelector(".conversation-flow.is-sheet .thread .msg", { timeout: 20_000 });
      await sleep(1200);
      const cls = await page.locator(".conversation-flow.is-sheet").getAttribute("class");
      assert.match(cls ?? "", /is-half/, "a remembered height opens at half");
      assert.doesNotMatch(cls ?? "", /is-low/);
    });

    await test("a drag from half to full and back drops no more than a couple of frames over 25ms", async () => {
      /* The sheet used to re-lay out the whole conversation on every frame of a move: the per-frame --flow-p and --flow-q
         were written on the sheet's root, which invalidated style for everything inside it, and the board re-rendered
         mid-glide. Measured on a 4x-throttled phone: 19 frames over 25ms on the way down to half, 21 down to the strip. */
      const box = await sheet();
      const frames = () => page.evaluate(`(() => new Promise((res) => {
        const out = []; let last = performance.now(); const end = last + 1400;
        const tick = (t) => { out.push(Math.round(t - last)); last = t; if (t < end) requestAnimationFrame(tick); else res(out); };
        requestAnimationFrame(tick);
      }))()`) as Promise<number[]>;
      const up = frames();
      await pull(cdp, box.x + 40, box.y + 30, 40);
      const long = (await up).filter((n) => n > 25);
      assert.ok(long.length <= 4, `a drag from half to full drops at most 4 frames over 25ms (${long.length}: ${long.join(", ")}ms)`);
    });

    await test("expanding, the messages fill the new room as it opens, not only once it has settled (R15, 2026-12-29)", async () => {
      /* The message list used to be pinned to the height it had when the move began, so the sheet opened into empty
         glass and the bubbles only appeared when the glide ended. It is pinned to the tallest height now. */
      const box = await sheet();
      const up = pull(cdp, box.x + 40, box.y + 30, 40);
      const seen = page.evaluate(`(() => new Promise((res) => {
        const out = []; let n = 0;
        const tick = () => {
          const list = document.querySelector(".conversation-flow.is-sheet .conversation-flow__conversation");
          const flow = document.querySelector(".conversation-flow.is-sheet");
          if (list && flow && flow.dataset.gliding !== undefined) {
            const lr = list.getBoundingClientRect();
            const fr = flow.getBoundingClientRect();
            const entry = flow.querySelector(".conversation-flow__entry-area").getBoundingClientRect().height;
            /* How much of the sheet's visible height the message list actually covers, mid-move: the sheet less the
               message box it never gives way to (and 26px of padding, gap and hairline, as at rest). */
            out.push({ sheet: Math.round(fr.height), list: Math.round(lr.height), room: Math.round(fr.height - entry) });
          }
          if (n++ < 90) requestAnimationFrame(tick); else res(out);
        };
        requestAnimationFrame(tick);
      }))()`) as Promise<{ sheet: number; list: number; room: number }[]>;
      await up;
      const frames = await seen;
      const sliding = frames.filter((s) => s.sheet > 0);
      assert.ok(sliding.length >= 3, `sampled while it moved (${sliding.length} frames)`);
      /* The list must fill the room the sheet has above its message box at every frame: no empty glass above the bubbles. */
      const short = sliding.filter((s) => s.list < s.room - 34);
      assert.equal(short.length, 0, `the list fills the sheet while it opens (${short.length} frames short: ${JSON.stringify(short.slice(0, 3))})`);
    });

    await test("dragged down to the strip, it collapses cleanly with no flash at an in-between height (R16, 2026-12-29)", async () => {
      /* endSheetGesture() measured the box while the drag's clip was still on -- a clip does not change the box, so it
         read the TALL height the drag held the sheet at, and the sheet flashed open to full before collapsing. */
      /* Start from half, so the baseline is the height it is collapsing from, then pull it all the way down: the drag
         clamps at the strip, so it must be long enough to reach it from half. */
      await page.evaluate(() => { try { localStorage.setItem("autora.chat.sheet", "half"); } catch { /* none */ } });
      await page.reload();
      await page.waitForSelector(".conversation-flow.is-sheet .thread .msg", { timeout: 20_000 });
      await sleep(1200);
      const box = await sheet();
      const seen = page.evaluate(`(() => new Promise((res) => {
        const out = []; let n = 0;
        const tick = () => {
          const flow = document.querySelector(".conversation-flow.is-sheet");
          if (flow) {
            const rect = flow.getBoundingClientRect();
            /* While it moves the box is deliberately tall and clipped, so the height the person actually sees is the box
               less the clip's top inset. */
            const clip = getComputedStyle(flow).clipPath || "";
            const inset = parseFloat(clip.replace("inset(", "")) || 0;
            out.push({ h: Math.round(rect.height - inset), cls: flow.className, gliding: flow.dataset.gliding !== undefined });
          }
          if (n++ < 200) requestAnimationFrame(tick); else res(out);
        };
        requestAnimationFrame(tick);
      }))()`) as Promise<{ h: number; cls: string; gliding: boolean }[]>;
      await pull(cdp, box.x + 40, box.y + 30, box.y + 900);
      await sleep(700);
      const frames = await seen;
      const strip = frames[frames.length - 1];
      assert.match(strip.cls, /is-collapsed/, "it ends collapsed to the strip");
      /* On the way down the sheet must never be taller than where it started: no flash back up to full. */
      const startH = box.height;
      const taller = frames.filter((f) => f.h > startH + 8);
      /* Put it back open for the tests after this one: the fold is remembered per chat id, so the key must be cleared
         AFTER the sheet has settled (it writes the key on settle). Done before asserting so a failure here cannot leave
         the sheet folded for the rest of the file. */
      await sleep(400);
      await page.evaluate(() => { try { localStorage.removeItem("autora.chat.folded"); } catch { /* none */ } });
      assert.equal(taller.length, 0, `never taller than it started while collapsing (${taller.length} frames: ${JSON.stringify(taller.slice(0, 3))})`);
    });

    await test("closing to the strip, the messages fade out as the preview fades in (Brian, 2026-12-29)", async () => {
      /* The bubbles used to be cut off by the sheet's top edge as it closed: nothing faded them, so the conversation
         vanished in one frame at the end. They now fade over the last stretch, on the same --flow-p the preview uses. */
      await page.evaluate(() => { try { localStorage.setItem("autora.chat.sheet", "half"); localStorage.removeItem("autora.chat.folded"); } catch { /* none */ } });
      await page.reload();
      await page.waitForSelector(".conversation-flow.is-sheet .thread .msg", { timeout: 20_000 });
      await sleep(1200);
      const box = await sheet();
      const seen = page.evaluate(`(() => new Promise((res) => {
        const out = []; let n = 0;
        const tick = () => {
          const flow = document.querySelector(".conversation-flow.is-sheet");
          const list = flow && flow.querySelector(".conversation-flow__conversation");
          const prev = flow && flow.querySelector(".conversation-flow__preview");
          if (flow && list && flow.dataset.gliding !== undefined) {
            out.push({ list: Number(getComputedStyle(list).opacity), prev: prev ? Number(getComputedStyle(prev).opacity) : -1 });
          }
          if (n++ < 200) requestAnimationFrame(tick); else res(out);
        };
        requestAnimationFrame(tick);
      }))()`) as Promise<{ list: number; prev: number }[]>;
      await pull(cdp, box.x + 40, box.y + 30, box.y + 900);
      await sleep(700);
      const frames = await seen;
      const partial = frames.filter((f) => f.list > 0.05 && f.list < 0.95);
      assert.ok(partial.length >= 2, `the messages fade through partial opacity while closing (${partial.length} frames: ${JSON.stringify(frames.slice(0, 12))})`);
      const last = frames[frames.length - 1];
      assert.ok(last.list < 0.05, `the messages are gone by the time it is the strip (opacity ${last.list})`);
      await sleep(400);
      await page.evaluate(() => { try { localStorage.removeItem("autora.chat.folded"); } catch { /* none */ } });
    });

    await test("while the sheet moves, nothing clips its shadow (Brian, 2026-12-29)", async () => {
      /* `clip-path` on the sheet during a glide clipped its own box-shadow, so the shadow vanished for the whole move
         and came back at the end. `overflow: hidden` does NOT clip an element's own box-shadow (only its descendants),
         so the sheet may clip again — what must never be on it is a clip-path. */
      const box = await sheet();
      await page.evaluate(`(() => {
        window.shadowFrames = [];
        const tick = () => {
          const el = document.querySelector(".conversation-flow.is-sheet");
          if (el && el.hasAttribute("data-gliding")) {
            const cs = getComputedStyle(el);
            window.shadowFrames.push({ overflow: cs.overflow, clip: cs.clipPath, shadow: cs.boxShadow.slice(0, 12) });
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })()`);
      await pull(cdp, box.x + 40, box.y + 30, 40);
      await sleep(900);
      const frames = await page.evaluate(`window.shadowFrames`) as { overflow: string; clip: string; shadow: string }[];
      assert.ok(frames.length >= 2, `the sheet glided (${frames.length} frames)`);
      for (const f of frames) {
        assert.equal(f.clip, "none", "nothing clips the sheet's own shadow while it moves");
        assert.ok(f.shadow.includes("rgba"), `the shadow is still drawn (${f.shadow})`);
      }
    });

    await test("collapsed to the strip, the preview is really there: never faded to nothing (Brian, 2026-12-29)", async () => {
      /* paint() wrote --flow-p on the preview element itself while paintDone() wrote it on the root, so a value left on
         the preview from the last frame of a move outranked the root's. The collapsed strip's opacity is
         1 - --flow-p * 1.8, so a stale 1 faded the whole preview to nothing and the strip showed empty glass. */
      const box = await sheet();
      await pull(cdp, box.x + 40, box.y + 30, box.y + 900);
      await sleep(900);
      assert.match(await page.locator(".conversation-flow.is-sheet").getAttribute("class") ?? "", /is-collapsed/);
      const strip = await page.evaluate(`(() => {
        const p = document.querySelector(".conversation-flow__preview");
        if (!p) return { present: false };
        const cs = getComputedStyle(p);
        return { present: true, opacity: Number(cs.opacity), h: Math.round(p.getBoundingClientRect().height), text: (p.textContent || "").trim().length };
      })()`) as { present: boolean; opacity?: number; h?: number; text?: number };
      assert.ok(strip.present, "the strip has a preview");
      assert.ok((strip.opacity ?? 0) > 0.9, `the preview is fully visible, not faded away (opacity ${strip.opacity})`);
      assert.ok((strip.h ?? 0) > 20, `the preview has height (${strip.h}px)`);
      assert.ok((strip.text ?? 0) > 0, "the preview says something");
      await sleep(400);
      await page.evaluate(() => { try { localStorage.removeItem("autora.chat.folded"); } catch { /* none */ } });
    });

    await test("with nothing on the canvas the conversation has the whole sheet, until it is lowered or work arrives (S-F1a)", async () => {
      const bare = await app.newSession("Nothing made yet", "build");
      app.script.push({ text: LONG });
      await app.turn(bare, "What can you do?", 30_000);
      await page.evaluate(() => { localStorage.setItem("autora.chat.sheet", "half"); });
      await page.goto(`${app.base}/?session=${bare}`);
      await page.locator(".conversation-flow.is-sheet.is-full .thread .msg").first().waitFor({ timeout: 20_000 });
      await sleep(600);
      const size = page.getByRole("slider", { name: "Conversation size" }), level = () => size.getAttribute("aria-valuetext");
      await size.press("ArrowDown");
      await sleep(700);
      assert.equal(await level(), "Half", "lowered by hand, it stays there");
      await size.press("ArrowUp");
      await sleep(700);
      assert.equal(await level(), "Full");
      await app.api("POST", `/api/studio/${bare}/open`);
      await page.waitForSelector(".st-window");
      await sleep(900);
      assert.notEqual(await level(), "Full", "the work has the room, and the height kept for it is as it was");
      assert.equal(await page.evaluate(() => localStorage.getItem("autora.chat.sheet")), "half");
    });

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
