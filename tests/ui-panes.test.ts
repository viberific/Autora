/**
 * The desktop's three panes can be dragged to the width the person wants, the menu on
 * the left can be folded away to the far left (and brought back), and it is all
 * remembered. A phone is left alone.
 *
 *   npx tsx tests/ui-panes.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { settled, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe });
  try {
    const s = await app.newSession("Panes", "build");
    // A document beside the conversation: PDF is the cheapest window to open.
    app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : req.tools.length === 0 ? { text: "SKIP" } : { text: "Hello." });
    await app.turn(s, "hi");
    await app.api("POST", `/api/pdfdesk/${s}/blank`).catch(() => undefined);

    const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
    await page.goto(`${app.base}/?session=${s}`);
    const width = (sel: string) => page.locator(sel).first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
    await page.waitForSelector(".rail-slot");
    await settled(page);

    await test("dragging the seam by the menu changes its width, and it is remembered", async () => {
      const before = await width(".rail-slot");
      const h = (await page.locator(".pane-handle.is-rail").boundingBox())!;
      await page.mouse.move(h.x + h.width / 2, h.y + 200);
      await page.mouse.down();
      await page.mouse.move(h.x + h.width / 2 + 80, h.y + 200, { steps: 6 });
      await page.mouse.up();
      await settled(page); // read once it has stopped moving, as the reload below does
      const after = await width(".rail-slot");
      assert.ok(after >= before + 70 && after <= before + 90, `${before} -> ${after}`);
      const said = () => page.evaluate(() => {
        const el = document.querySelector(".rail-slot") as HTMLElement | null;
        return `kept ${localStorage.getItem("autora.panes")}; basis ${el ? getComputedStyle(el).flexBasis : "?"}; content ${el?.scrollWidth ?? "?"}; icons ${document.querySelector(".app")?.classList.contains("rail-icons")}`;
      });
      const was = await said();
      await page.reload();
      await page.waitForSelector(".rail-slot");
      await settled(page);
      assert.equal(await width(".rail-slot"), after, `the width came back (before the reload: ${was}; after: ${await said()})`);
    });

    await test("it keeps to its limits, and a double click puts it back", async () => {
      const h = (await page.locator(".pane-handle.is-rail").boundingBox())!;
      await page.mouse.move(h.x + 3, h.y + 200);
      await page.mouse.down();
      await page.mouse.move(h.x + 900, h.y + 200, { steps: 4 });
      await page.mouse.up();
      assert.ok((await width(".rail-slot")) <= 520);
      await page.locator(".pane-handle.is-rail").dblclick();
      // The menu slides back (a short transition on its width): read it once it has stopped moving.
      let back = await width(".rail-slot");
      for (let i = 0; i < 20; i++) { await sleep(60); const now = await width(".rail-slot"); if (now === back) break; back = now; }
      // 0.9.289: the reset width is no longer a constant. The menu is put back as the WHOLE menu -- wide enough for its
      // words, measured from the labels themselves -- so the old 150-180 expectation asserted a number the app stopped
      // using when it began measuring what the words need (R13). What matters is that it comes back as words and not as
      // the strip of icons, and that it is a width a whole menu can be.
      // 0.9.371: narrower again -- rows with less side padding and no slack beyond the words (the person asked for no dead
      // space after them), so a whole menu is now about 140px.
      assert.ok(back >= 120 && back <= 280, `put back to ${back}px, which is not a whole menu`);
      assert.equal(await page.locator(".app").evaluate((el) => el.classList.contains("rail-icons")), false, "the reset puts the words back, not the icons");
    });

    await test("dragging the menu's seam across the fold and back never makes the menu jump", async () => {
      /* The bump the person saw: while the seam was dragged, the rows shrank and grew back (their padding animated as the
         menu unfolded), the Recent chats were counted a frame late (a row cut in half, or a gap under the last title) and
         slid in again on each unfold. Every frame of the drag is sampled here, not only where it settles. */
      await page.locator(".pane-handle.is-rail").dblclick();
      await settled(page);
      // Each row's height in the whole menu, settled: a row with a tag beside its word may differ from one without.
      const rowH = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>(".rail-slot .rail-nav .rail-nav-item")]
        .map((el) => [el.dataset.page ?? "", el.getBoundingClientRect().height])));
      // tsx keeps function names with an `__name` helper the page does not have; the sampler below names its functions.
      await page.evaluate("window.__name = (f) => f");
      await page.evaluate((whole: Record<string, number>) => {
        const w = window as unknown as { __railFrames: string[]; __railStop: boolean };
        w.__railFrames = [];
        w.__railStop = false;
        const look = () => {
          const rail = document.querySelector(".rail-slot .rail");
          if (rail && !rail.classList.contains("is-mini")) {
            for (const item of rail.querySelectorAll<HTMLElement>(".rail-nav .rail-nav-item")) {
              const h = item.getBoundingClientRect().height;
              const want = whole[item.dataset.page ?? ""] ?? h;
              if (Math.abs(h - want) > 1) w.__railFrames.push(`row ${item.dataset.page} ${h.toFixed(1)}px, not ${want.toFixed(1)}`);
            }
            const recent = rail.querySelector<HTMLElement>(".rail-recent:not(.is-unfit)");
            if (recent) {
              const box = recent.getBoundingClientRect();
              const shown = [...recent.querySelectorAll<HTMLElement>(".rail-recent-row:not([hidden])")];
              const last = shown[shown.length - 1]?.getBoundingClientRect();
              if (last && last.bottom > box.bottom + 0.5) w.__railFrames.push(`a Recent row cut at the foot (${last.bottom} > ${box.bottom})`);
              // A gap of a whole row or more is only wrong while there are chats left to show in it.
              const more = recent.querySelector(".rail-recent-row[hidden]") !== null;
              if (last && more && box.bottom - last.bottom >= last.height) w.__railFrames.push(`a gap of ${(box.bottom - last.bottom).toFixed(1)}px under the last Recent row`);
              if (recent.getAnimations().length) w.__railFrames.push("the Recent list animating under the drag");
            }
          }
          if (!w.__railStop) requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }, rowH);
      const h = (await page.locator(".pane-handle.is-rail").boundingBox())!;
      const x0 = h.x + h.width / 2;
      await page.mouse.move(x0, h.y + 200);
      await page.mouse.down();
      // In to a strip of icons, out past the words, and back in, a few pixels a frame as a hand moves.
      for (const dx of [-12, -24, -36, -48, -60, -72, -84, -96, -84, -72, -60, -48, -36, -24, -12, 0, 12, 24, 36, 24, 12, 0, -12, -24]) {
        await page.mouse.move(x0 + dx, h.y + 200);
        await page.waitForTimeout(34);
      }
      await page.mouse.up();
      await sleep(400);
      const seen = await page.evaluate(() => {
        const w = window as unknown as { __railFrames: string[]; __railStop: boolean };
        w.__railStop = true;
        return [...new Set(w.__railFrames)];
      });
      assert.deepEqual(seen, [], `the menu moved under the drag:\n${seen.slice(0, 12).join("\n")}`);
      await page.locator(".pane-handle.is-rail").dblclick();
      await settled(page);
    });

    await test("a desktop has no way to fold the menu away: it is whole or icons, and no menu button", async () => {
      assert.equal(await page.getByRole("button", { name: "Fold the menu away" }).count(), 0);
      assert.equal(await page.locator(".menu-btn").isVisible(), false);
      // Folded away by an older version: still shown.
      await page.evaluate(() => localStorage.setItem("autora.panes", JSON.stringify({ ...JSON.parse(localStorage.getItem("autora.panes") ?? "{}"), collapsed: true })));
      await page.reload();
      await page.waitForSelector(".rail-slot .rail-nav");
      assert.notEqual(await page.locator(".rail-slot").evaluate((el) => getComputedStyle(el).display), "none");
    });

    await test("the workspace fills the area, ignores old chat widths, and receives room from the navigation rail", async () => {
      const d = await app.newSession("Panes with a document", "build");
      let n = 0;
      app.decide = (req) => {
        if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
        if (req.tools.length === 0) return { text: "SKIP" };
        n += 1;
        return n === 1 ? { tools: [{ name: "panacea_surface", args: { csv: "Memo,Hello\n1,2\n", title: "Memo" } }] } : { text: "Made." };
      };
      await app.turn(d, "make a memo", 120_000);
      const p2 = await browser.newPage({ viewport: { width: 1500, height: 900 } });
      await p2.goto(`${app.base}/?session=${d}`);
      await p2.waitForSelector(".pa-surface.is-data", { timeout: 30_000 });
      assert.match(await p2.locator(".pa-surface.is-data").innerText(), /Memo[\s\S]*Hello/, "a real piece of work is present");
      const w = (sel: string) => p2.locator(sel).first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
      /** A width once the panes have stopped moving: after a load the menu eases to its kept width. */
      const still = async (sel: string) => {
        let last = await w(sel);
        for (let i = 0; i < 20; i += 1) {
          await sleep(250);
          const next = await w(sel);
          if (next === last) return next;
          last = next;
        }
        return last;
      };
      /* This window has never been sized, so its menu opens as the strip of
         icons (RAIL.fallback). The whole menu is asked for first, because what
         follows is about folding it away and giving its room to the window. */
      const whole = p2.getByRole("button", { name: "Show the whole menu" });
      if (await whole.count()) { await whole.click(); await sleep(300); }
      assert.equal(await p2.getByRole("separator", { name: "Resize the conversation" }).count(), 0);
      const sceneBefore = await still(".panacea-workspace");
      const entryBefore = await still(".conversation-flow__entry");
      await p2.evaluate(() => localStorage.setItem("autora.panes", JSON.stringify({ ...JSON.parse(localStorage.getItem("autora.panes") ?? "{}"), chat: 900 })));
      await p2.reload();
      await p2.waitForSelector(".conversation-flow__entry");
      assert.equal(await still(".panacea-workspace"), sceneBefore, "obsolete chat allocation cannot reduce workspace room");
      assert.equal(await still(".conversation-flow__entry"), entryBefore, "the floating entry keeps its usable width");
      await p2.getByRole("button", { name: "Fold the menu to icons" }).click();
      await sleep(400);
      assert.equal(await w(".conversation-flow__entry"), entryBefore, "rail folding cannot resize the main entry");
      assert.ok((await w(".panacea-workspace")) > sceneBefore + 80, "rail room goes to the scene, not a chat column");
      assert.match(await p2.locator(".pa-surface.is-data").innerText(), /Memo[\s\S]*Hello/, "the rail resize preserves the work");
      const scene = (await p2.locator(".panacea-workspace").boundingBox())!;
      const entry = (await p2.locator(".conversation-flow__entry").boundingBox())!;
      // The conversation floats over the work on a desktop, at its bottom left, a gap in from its edges.
      assert.ok(entry.x >= scene.x + 8 && entry.x + entry.width <= scene.x + scene.width / 2, "the floating entry stands at the left of the work");
      assert.ok(entry.y + entry.height <= scene.y + scene.height - 8, "and a gap above its foot");
      await p2.getByRole("button", { name: "Show the whole menu" }).click();
    });

    await test("with a window open beside the chat, the header's name and permissions pill are not under it", async () => {
      /* The window beside the chat starts above the header and covers its right part, so what the header holds has to fit
         in the chat column: the name gives way with an ellipsis, and the pill (Yolo / Ask) stays where it can be clicked.
         A fresh browser, so no pane has been dragged to a width that hides the overlap. */
      const t = await app.newSession("A fairly long session title to see how it truncates in the header", "build");
      app.decide = (req) => {
        if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
        if (req.tools.length === 0) return { text: "SKIP" };
        return req.messages.some((m) => m.role === "tool") ? { text: "Done." } : { tools: [{ name: "terminal", args: { command: "echo hi" } }] };
      };
      await app.turn(t, "run it", 120_000);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const p3 = await ctx.newPage();
      await p3.goto(`${app.base}/?session=${t}`);
      await p3.waitForSelector(".pw-full-workspace > .pw-scene-stack", { timeout: 30_000 });
      for (const sel of [".top .session-btn", ".top .badge.mode-pill"]) {
        const reached = await p3.locator(sel).first().evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return hit === el || el.contains(hit);
        });
        assert.ok(reached, `${sel} is under the window beside the chat`);
      }
      // A fresh browser on a narrow window has not chosen yet: the menu starts as icons, and a wide one starts whole.
      assert.equal(await p3.locator(".app.rail-mini").count(), 1, "icons below 1366 px until chosen");
      const wide = await (await browser.newContext({ viewport: { width: 1500, height: 900 } })).newPage();
      await wide.goto(`${app.base}/?session=${t}`);
      await wide.waitForSelector(".pw-full-workspace > .pw-scene-stack", { timeout: 30_000 });
      assert.equal(await wide.locator(".app.rail-mini").count(), 0, "whole at 1500 px");
      await ctx.close();
    });

    await test("the menu folds to icons, with the context as one bar under the last icon, and comes back whole", async () => {
      /* The tests before this share this browser's storage with other tabs and reload it, so the menu can be here as
         icons already: it is made whole first, the same way the workspace test does, because this is about the fold. */
      await page.bringToFront();
      const whole = page.getByRole("button", { name: "Show the whole menu" });
      if (await whole.count()) { await whole.first().click(); await sleep(300); }
      await page.getByRole("button", { name: "Fold the menu to icons" }).click();
      await sleep(300);
      assert.ok((await width(".rail-slot")) <= 80, "a strip of icons");
      assert.equal(await page.locator(".rail-nav-item > span:visible").count(), 0, "no words beside the icons");
      const last = (await page.locator('.rail-nav-item[data-page="system"]').boundingBox())!;
      const bar = (await page.locator(".rail-ctxbar-track").boundingBox())!;
      const rail = (await page.locator(".rail-slot").boundingBox())!;
      assert.ok(bar.y > last.y + last.height - 1, "the bar starts under the last icon");
      assert.ok(bar.y + bar.height <= rail.y + rail.height && bar.y + bar.height > rail.y + rail.height - 40, "and runs to the foot of the strip");
      // A short screen squeezes the icons rather than growing a scroll bar down the strip.
      await page.setViewportSize({ width: 1280, height: 520 });
      await sleep(300);
      const squeezed = await page.locator(".rail.is-mini .rail-scroll").evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
      assert.ok(squeezed, "the folded menu never scrolls");
      await page.setViewportSize({ width: 1280, height: 800 });
      await sleep(300);
      // The way back and New session are in the header, just right of the strip, left of the chat's name.
      const back = (await page.getByRole("button", { name: "Show the whole menu" }).boundingBox())!;
      const plus = (await page.locator(".top-rail-acts").getByRole("button", { name: "New session" }).boundingBox())!;
      const name = (await page.locator(".session-btn").boundingBox())!;
      assert.ok(back.x >= rail.x + rail.width && back.x < rail.x + rail.width + 40 && back.y < 60, `the way back sits beside the strip (${back.x}, ${back.y})`);
      assert.ok(plus.x > back.x && plus.x + plus.width <= name.x && Math.abs(plus.y - back.y) < 4, "New session beside it, before the name, on one row");
      await page.reload();
      await page.waitForSelector(".rail-ctxbar");
      await page.getByRole("button", { name: "Show the whole menu" }).click();
      await sleep(300);
      assert.ok((await width(".rail-slot")) > 140, "the whole menu is back");
      assert.equal(await page.locator(".rail-ctxbar").count(), 0);
    });

    await test("on a phone nothing of this appears", async () => {
      const phone = await browser.newPage({ viewport: { width: 390, height: 800 } });
      await phone.goto(`${app.base}/?session=${s}`);
      await sleep(1500);
      assert.equal(await phone.locator(".pane-handle.is-rail").evaluate((el) => getComputedStyle(el).display), "none");
      assert.ok(await phone.locator(".menu-btn").isVisible());
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}
main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
