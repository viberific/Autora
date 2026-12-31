/**
 * App windows on the board in a real browser (docs/archive/PANACEA-GAPS.md, G2): they are kept with the canvas (a drag survives a
 * reload), a click raises one over the rest, the agent lays them out with panacea_arrange, Tidy puts them in rows with none
 * over another, and on a phone a maximised window stays clear of the board's own bottom row.
 *
 * Needs a build (npm run build, with autora-3d) and a browser (AUTORA_BROWSER_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome).
 *
 *   npx tsx tests/ui-panacea-windows.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright-core";
import type { Canvas } from "../src/lib/panacea/canvas";
import { sleep, startApp } from "./e2e-harness";
import { CHROME, GPU_ARGS } from "./chrome";
import { groupRow, OPEN_PANEL, tidyCanvas } from "./ui-menu-groups";
import { CARD_GAP, focusWork } from "./ui-workspace-ready";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const exe = CHROME;
  if (!exe || !fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html") || !fs.existsSync("dist/autora-3d-engine/engine.mjs")) { console.log("  skip  the page or the 3D modeller is not built (npm run build)"); return; }
  const app = await startApp();
  const browser: Browser = await chromium.launch({ executablePath: exe, args: GPU_ARGS });
  const errors: string[] = [];
  try {
    const until = async (what: string, fn: () => Promise<boolean> | boolean, ms = 15_000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await fn()) return; await sleep(100); }
      throw new Error(`timed out: ${what}`);
    };
    const doc = async (s: string) => ((await app.api("GET", `/api/panacea/${s}/doc`)).body as { doc: Canvas }).doc;
    const wins = async (s: string) => (await doc(s)).windows ?? [];
    const rects = (page: Page) => page.evaluate(`(() => Object.fromEntries(Array.from(document.querySelectorAll(".pw-engine")).map((e) => { const r = e.getBoundingClientRect(); return [e.getAttribute("data-work"), { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), left: e.style.left, top: e.style.top, width: e.style.width, z: e.style.zIndex }]; })))()`) as Promise<Record<string, { x: number; y: number; w: number; h: number; left: string; top: string; width: string; z: string }>>;

    const s = await app.newSession("Windows", "build");
    for (const a of ["studio", "cad"]) assert.equal((await app.api("POST", `/api/${a}/${s}/open`)).status, 200);
    const page: Page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('.pw-engine[data-work="engine:studio"]');
    await page.waitForSelector('.pw-engine[data-work="engine:cad"]');

    await test("each window's place is written to the canvas when it opens, and the room the page has for work with it", async () => {
      await until("both windows are in the canvas", async () => (await wins(s)).length === 2);
      const c = await doc(s);
      assert.deepEqual(c.windows!.map((w) => w.id).sort(), ["engine:cad", "engine:studio"]);
      assert.ok(c.room && c.room.w > 400 && c.room.h > 300, `the room is measured: ${JSON.stringify(c.room)}`);
    });

    await test("a window dragged by its title bar stays where it was put, through a reload", async () => {
      // Which windows a page frames depends on where they were left: the person brings this one into view (its jump button) to move it,
      // since the part of its bar that is on screen otherwise holds only its name field, and a press in a field edits it.
      await page.locator('[aria-label="Jump to work"] button[aria-label="Jump to Music"]').click();
      await sleep(1200);
      const before = (await rects(page))["engine:studio"]!;
      // Music is a piece with no title bar (MD-2): it moves by its handle, which shows while the pointer is on the piece.
      const win = (await page.locator('.pw-engine[data-work="engine:studio"]').boundingBox())!;
      await page.mouse.move(win.x + win.width / 2, win.y + 60);
      const handle = page.locator('.pw-engine[data-work="engine:studio"] .pw-handle').first();
      await until("the handle shows", async () => Number(await handle.evaluate((e) => getComputedStyle(e).opacity)) > 0.9);
      const box = (await handle.boundingBox())!;
      const grabX = box.x + 10, grabY = box.y + box.height / 2;
      await page.mouse.move(grabX, grabY);
      await page.mouse.down();
      await page.mouse.move(grabX + 160, grabY + 96, { steps: 10 });
      await page.mouse.up();
      // The board may be zoomed out, so how far it went in the world is what the drag was divided by the zoom: only that it went right and down.
      await until("the canvas has the new place", async () => { const w = (await wins(s)).find((x) => x.id === "engine:studio")!; return w.x > Number.parseFloat(before.left) + 50 && w.y > Number.parseFloat(before.top) + 30; });
      const moved = (await rects(page))["engine:studio"]!;
      assert.notEqual(moved.left, before.left);
      await page.reload();
      await page.waitForSelector('.pw-engine[data-work="engine:studio"]');
      await sleep(800);
      const after = (await rects(page))["engine:studio"]!;
      assert.deepEqual([after.left, after.top, after.width], [moved.left, moved.top, moved.width], "the same place, after a reload");
    });

    await test("a click on a window raises it over the other", async () => {
      const z = async (id: string) => (await wins(s)).find((w) => w.id === id)!.z;
      const cadFront = (await z("engine:cad")) > (await z("engine:studio"));
      const target = cadFront ? "engine:studio" : "engine:cad";
      // Which windows a page frames depends on where they were left: the person brings this one into view (its jump button) to click it.
      await page.locator(`[aria-label="Jump to work"] button[aria-label="Jump to ${target === "engine:cad" ? "3D" : "Music"}"]`).click();
      await sleep(900);
      // Music has no bar (MD-2): a click on its transport strip's empty stretch; 3D has none either (MD-6): a click on its handle's icon.
      if (target === "engine:cad") {
        await page.locator(`.pw-engine[data-work="${target}"]`).hover();
        await page.locator(`.pw-engine[data-work="${target}"] .pw-handle-ico`).click();
      } else await page.locator(`.pw-engine[data-work="${target}"] .st-clock`).click();
      await until("the clicked window is in front in the canvas", async () => (await z(target)) > (await z(target === "engine:cad" ? "engine:studio" : "engine:cad")));
      const r = await rects(page);
      assert.ok(Number(r[target]!.z) > Number(r[target === "engine:cad" ? "engine:studio" : "engine:cad"]!.z), "and on the page");
    });

    await test("the agent moves a window with panacea_arrange, and the page follows", async () => {
      let done = false;
      app.decide = (req) => {
        if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
        if (done) return { text: "Moved." };
        done = true;
        return { tools: [{ name: "panacea_arrange", args: { windows: [{ window: "3D", x: 2400, y: 160, w: 640, h: 480 }] } }] };
      };
      const events = await app.turn(s, "put the 3D window to the right", 90_000);
      assert.deepEqual(events.filter((e) => e.kind === "tool.error").map((e) => e.payload.error), [], "no tool failed");
      await until("the 3D window is where it was told", async () => { const r = (await rects(page))["engine:cad"]!; return r.left === "2400px" && r.top === "160px" && r.width === "640px"; });
    });

    await test("Tidy puts the windows in rows with none over another, and the canvas keeps it", async () => {
      const before = JSON.stringify(await wins(s));
      await tidyCanvas(page);
      await until("the canvas has their new places", async () => JSON.stringify(await wins(s)) !== before);
      const [a, b] = await wins(s);
      assert.ok(!(a!.x < b!.x + b!.w && b!.x < a!.x + a!.w && a!.y < b!.y + b!.h && b!.y < a!.y + a!.h), "none over another");
      const shown = await rects(page);
      for (const w of [a!, b!]) assert.deepEqual([shown[w.id]!.left, shown[w.id]!.top], [`${w.x}px`, `${w.y}px`], `${w.id} is drawn where the canvas has it`);
    });

    await test("maximise fills the room, is kept through a reload, and restore gives the window back", async () => {
      const box = async () => { const w = (await wins(s)).find((x) => x.id === "engine:studio")!; return [w.x, w.y, w.w, w.h]; };
      const was = await box();
      const drawn = () => page.locator('.pw-engine[data-work="engine:studio"]').evaluate((e) => (e as HTMLElement).offsetWidth);
      // Music is a piece (MD-2): Maximise is in its right-click menu, under File; once maximised that entry reads Restore.
      const maximise = async (entry: "Maximise" | "Restore" = "Maximise") => {
        await page.locator('.pw-engine[data-work="engine:studio"] .st-window').evaluate((el) => {
          const b = el.getBoundingClientRect();
          el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.top + 20 }));
        });
        await (await groupRow(page, "File")).dispatchEvent("click");
        await page.locator(OPEN_PANEL).getByRole("menuitem", { name: entry }).dispatchEvent("click");
      };
      await page.locator('[aria-label="Jump to work"] button[aria-label="Jump to Music"]').click();
      await sleep(900);
      await maximise();
      await until("the canvas says it is maximised", async () => (await doc(s)).full === "engine:studio");
      const wide = await page.locator(".pa-board").evaluate((e) => e.clientWidth);
      await until("it is as wide as the canvas", async () => wide - (await drawn()) <= 20);
      assert.deepEqual(await box(), was, "its own place and size are kept beside it");
      await page.reload();
      await page.waitForSelector('.pw-engine[data-work="engine:studio"] .st-window');
      await sleep(800);
      assert.ok(wide - (await drawn()) <= 20, "still maximised after a reload");
      await maximise("Restore");
      await until("the window is as it was", async () => (await doc(s)).full === undefined && (await drawn()) === was[2]);
      assert.deepEqual(await box(), was);
    });
    await page.context().close();

    await test("on a phone Restore gives the board as it was, and Maximise makes the tool the card above the conversation again", async () => {
      // On a phone a maximised tool is a card between the header and the conversation (useFilled.ts), which both stay.
      const p = await app.newSession("Windows phone", "build");
      for (const a of ["studio", "cad"]) assert.equal((await app.api("POST", `/api/${a}/${p}/open`)).status, 200);
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const phone = await ctx.newPage();
      phone.on("pageerror", (e) => errors.push(e.message));
      await phone.goto(`${app.base}/?session=${p}`);
      await phone.waitForSelector('.pw-engine[data-work="engine:studio"]', { state: "attached" });
      await until("the window's place is written", async () => (await wins(p)).length === 2);
      // No bar on a piece (MD-3): Maximise and Restore are in its menu, under File, on a phone as on a desktop.
      await focusWork(phone, "Music");
      await phone.waitForSelector('.pw-engine.is-max[data-work="engine:studio"]');
      const entry = async (name: "Maximise" | "Restore") => {
        await phone.locator('.pw-engine[data-work="engine:studio"] .st-window').evaluate((el) => {
          const b = el.getBoundingClientRect();
          el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.top + 60 }));
        });
        await (await groupRow(phone, "File")).dispatchEvent("click");
        await phone.locator(OPEN_PANEL).getByRole("menuitem", { name }).dispatchEvent("click");
      };
      await entry("Restore");
      await phone.waitForSelector('.pw-engine.is-max', { state: "detached", timeout: 10_000 });
      await sleep(900);
      await entry("Maximise");
      await phone.waitForSelector('.pw-engine.is-max[data-work="engine:studio"]', { timeout: 10_000 });
      await sleep(900);
      const at = async (q: string) => (await phone.locator(q).boundingBox())!;
      const card = await at('.pw-engine.is-max[data-work="engine:studio"]'), header = await at("header.top"), talk = await at(".conversation-flow");
      const said = JSON.stringify({ card, header, talk });
      assert.ok(card.x === CARD_GAP && card.width === 390 - 2 * CARD_GAP, `side to side: ${said}`);
      assert.ok(Math.abs(card.y - header.y - header.height - CARD_GAP) <= 1 && Math.abs(card.y + card.height + CARD_GAP - talk.y) <= 1, `from the header to the conversation: ${said}`);
      assert.ok(card.height > 300, `with room to work in: ${said}`);
      await ctx.close();
    });
    assert.deepEqual(errors, [], "no page errors");
  } finally { await browser.close(); await app.stop(); }
  console.log(`\n${passed} ui-panacea-windows tests passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
