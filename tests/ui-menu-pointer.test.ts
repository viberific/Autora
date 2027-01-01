/**
 * How the page's own right-click menu (src/components/panacea/BoardMenu.tsx) answers a hand, in a real browser: it opens over all there
 * is and is whole on the canvas, a pointer at rest where it comes up opens nothing, a group stays open while the pointer crosses other
 * rows on its way to its entries, one row is lit at a time, a group longer than the screen fades at its edge instead of drawing a scroll
 * bar (docs/PANACEA-SPEC.md, S-M11), and on a phone a finger has rows and pins it can hit (S-F2, S-M5).
 *
 *   npx tsx tests/ui-menu-pointer.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Locator, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { pngFixture } from "./png-fixture";
import { workspaceReady } from "./ui-workspace-ready";

let passed = 0, failed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed += 1; console.error(`  FAIL ${name}\n`, err); }
}

const until = async (what: string, fn: () => Promise<boolean>, ms = 6_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(80); }
  throw new Error(`timed out: ${what}`);
};
const middle = async (l: Locator) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

async function dropPhoto(page: Page) {
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "lake.png", { type: "image/png" }));
    const board = document.querySelector(".pa-board")!, r = board.getBoundingClientRect();
    board.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + r.width * 0.5, clientY: r.top + 260 }));
  }, pngFixture(320, 200).toString("base64"));
  await page.waitForSelector(".pa-surface.is-image canvas");
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const s = await app.newSession("Menu pointer", "build");
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    assert.equal((await app.api("POST", `/api/panacea/${s}/open`)).status, 200);
    await page.waitForSelector(".pa-board");
    await workspaceReady(page, { blank: true });
    await dropPhoto(page);
    const root = (p: Page) => p.locator(".pa-board-menu-main > button");
    const panel = (p: Page, depth: number) => p.locator(`.pa-board-menu-sub[data-depth="${depth}"]`);
    const openMenu = async () => {
      const at = await middle(page.locator(".pa-surface.is-image .pa-surface-body"));
      await page.mouse.move(at.x, at.y, { steps: 3 });
      await page.mouse.click(at.x, at.y, { button: "right" });
      await page.locator(".pa-board-menu-icons").waitFor();
    };

    /** Whether the middle of everything pressable in `sel` can be pressed: nothing lies over it. */
    const covered = (sel: string) => page.evaluate((q) => [...document.querySelectorAll<HTMLElement>(q)].flatMap((el) => {
      const r = el.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top && (el.contains(top) || top.contains(el)) ? [] : [`${el.innerText || el.getAttribute("aria-label")} is under ${top?.className ?? "nothing"}`];
    }), sel);

    await test("in the corner beside the conversation the menu, its groups and the picker are whole, with nothing over them", async () => {
      const board = (await page.locator(".pa-board").boundingBox())!;
      const at = { x: board.x + 20, y: board.y + board.height - 40 };
      await page.mouse.click(at.x, at.y, { button: "right" });
      await page.locator(".pa-board-menu").waitFor();
      await sleep(250);
      const menu = (await page.locator(".pa-board-menu-list").first().boundingBox())!;
      assert.ok(Math.abs(menu.x - at.x) < 12, "at the pointer");
      assert.ok(menu.y >= board.y && menu.y + menu.height <= board.y + board.height, "moved up to fit");
      assert.deepEqual(await covered(".pa-board-menu button, .pa-board-menu input"), []);
      await root(page).filter({ hasText: "New" }).click();
      await panel(page, 1).waitFor();
      await sleep(250);
      assert.deepEqual(await covered('.pa-board-menu-sub[data-depth="1"] > button'), []);
      await panel(page, 1).locator(":scope > button").filter({ hasText: "Control…" }).click();
      await page.locator(".pa-summon").waitFor();
      await sleep(300);
      assert.deepEqual(await covered(".pa-summon input, .pa-summon-list > button:nth-child(-n+4)"), []);
      const picker = (await page.locator(".pa-summon").boundingBox())!;
      assert.ok(picker.x >= board.x && picker.y >= board.y && picker.x + picker.width <= board.x + board.width && picker.y + picker.height <= board.y + board.height, "whole, on the canvas");
      await page.keyboard.press("Escape");
    });

    await test("a menu that comes up under a pointer at rest opens no group by itself", async () => {
      // In the canvas's lower right corner the menu is moved up and to the left to fit, so the pointer that asked for it rests on one of its rows.
      const corner = (await page.evaluate(() => {
        const r = document.querySelector(".pa-board")!.getBoundingClientRect();
        for (let y = r.bottom - 24; y > r.bottom - 60; y -= 4) for (let x = r.right - 40; x > r.right - 200; x -= 10) {
          const el = document.elementFromPoint(x, y);
          if (el?.closest(".pa-board") && !el.closest(".pa-surface, .pa-chrome, .pw-engine, .pw-jump-dock, .conversation-flow")) return { x, y };
        }
        return null;
      }))!;
      assert.ok(corner, "an empty spot in the canvas's corner");
      await page.mouse.move(corner.x - 60, corner.y - 60); await page.mouse.move(corner.x, corner.y, { steps: 3 });
      await page.mouse.click(corner.x, corner.y, { button: "right" });
      await page.locator(".pa-board-menu").waitFor();
      await sleep(250);
      const under = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest(".pa-board-menu-main > button")?.textContent ?? "", [corner.x, corner.y]);
      assert.ok(under, "the pointer rests on a row of the menu");
      await sleep(500);
      assert.equal(await panel(page, 1).count(), 0, `${under} opened itself`);
      // The keys walk it while the pointer rests there, and what they open stays.
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowRight");
      await panel(page, 1).waitFor({ timeout: 3_000 });
      await sleep(500);
      assert.equal(await panel(page, 1).count(), 1, "the group opened from the keys is still open");
      const lit = await page.locator(".pa-board-menu-main > button, .pa-board-menu-sub > button").evaluateAll((els) => els.filter((e) => getComputedStyle(e).backgroundColor !== "rgba(0, 0, 0, 0)").map((e) => (e.querySelector("span") as HTMLElement).innerText));
      assert.equal(lit.length, 2, `the open group and the row in the keys are lit, not the one the mouse was left on: ${lit.join(", ")}`);
      await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
      await until("the menu to go", async () => (await page.locator(".pa-board-menu").count()) === 0);
    });

    await test("on its way to an open group's entries the pointer crosses other rows, and the group stays", async () => {
      // Wide enough for three lists side by side: the last entry is a group too, and with no room it opens back over the first list.
      await page.setViewportSize({ width: 1900, height: 900 });
      await sleep(600);
      await openMenu();
      const all = await middle(root(page).filter({ hasText: "All commands" }));
      await page.mouse.move(all.x, all.y, { steps: 6 });
      await panel(page, 1).waitFor({ timeout: 3_000 });
      const name = await panel(page, 1).getAttribute("aria-label");
      assert.equal(name, "All commands", "pointing opens it");
      // The hand goes down and across to a low entry, over the row under All commands.
      const autora = await middle(root(page).filter({ hasText: "Autora" }));
      const last = await middle(panel(page, 1).locator(":scope > button").last());
      // In one go, as a hand does: a script that waits for each move to be answered rests on the row on a busy machine, which does open it.
      const way = [0, 0.25, 0.5, 0.75, 1].map((k) => ({ x: autora.x + 30 + (last.x - autora.x - 30) * k, y: autora.y + (last.y - autora.y) * k }));
      await Promise.all(way.map((at) => page.mouse.move(at.x, at.y)));
      await sleep(400);
      assert.equal(await panel(page, 1).getAttribute("aria-label"), "All commands", "the group it was going to is still the one open");
      // Resting on the other row does change it.
      await page.mouse.move(autora.x, autora.y, { steps: 4 });
      await until("Autora to open once the pointer rests there", async () => (await panel(page, 1).getAttribute("aria-label")) === "Autora", 3_000);
      await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
      if (await page.locator(".pa-board-menu").count()) await page.keyboard.press("Escape");
    });

    await test("a press is the last word: what the mouse was about to open before it does not open after it", async () => {
      await openMenu();
      await root(page).filter({ hasText: "All commands" }).click();
      await panel(page, 1).waitFor({ timeout: 3_000 });
      const autora = root(page).filter({ hasText: "Autora" });
      const at = await middle(autora);
      await page.mouse.move(at.x, at.y, { steps: 3 });
      await autora.click();
      // A press with no mouse behind it, as a screen reader or a switch makes one, straight after.
      await root(page).filter({ hasText: "All commands" }).dispatchEvent("click");
      assert.equal(await panel(page, 1).getAttribute("aria-label"), "All commands");
      await sleep(600);
      assert.equal(await panel(page, 1).getAttribute("aria-label"), "All commands", "it is still the one open");
      await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
      if (await page.locator(".pa-board-menu").count()) await page.keyboard.press("Escape");
    });

    await test("a group longer than the screen draws no scroll bar; the edge with more beyond it fades", async () => {
      await page.setViewportSize({ width: 1440, height: 420 });
      await sleep(600);
      const at = (await page.evaluate(() => {
        const r = document.querySelector(".pa-board")!.getBoundingClientRect();
        for (let y = r.top + 20; y < r.bottom - 60; y += 20) for (let x = r.left + 60; x < r.right - 60; x += 40) {
          const el = document.elementFromPoint(x, y);
          if (el?.closest(".pa-board") && !el.closest(".pa-surface, .pa-chrome, .pw-engine, .pw-jump-dock, .conversation-flow")) return { x, y };
        }
        return null;
      }))!;
      await page.mouse.click(at.x, at.y, { button: "right" });
      await root(page).filter({ hasText: "New" }).click();
      const list = panel(page, 1);
      await list.waitFor();
      const m = await list.evaluate((el) => ({ more: el.scrollHeight - el.clientHeight, bar: (el as HTMLElement).offsetWidth - el.clientWidth - 2, inside: el.getBoundingClientRect().bottom <= innerHeight }));
      assert.ok(m.more > 20, `New is longer than this screen (${m.more})`);
      assert.ok(m.inside, "and ends inside it");
      assert.equal(m.bar, 0, "no scroll bar");
      const faded = () => list.evaluate((el) => ({ up: Number(getComputedStyle(el, "::before").opacity), down: Number(getComputedStyle(el, "::after").opacity) }));
      await until("its foot to fade", async () => { const f = await faded(); return f.down === 1 && f.up === 0; });
      await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await until("then its head", async () => { const f = await faded(); return f.up === 1 && f.down === 0; });
      await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await test("on a phone the rows, the field and the pins are large enough for a finger, and a tap on a pin pins", async () => {
      const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector(".pa-surface.is-image canvas", { timeout: 15_000 });
      await sleep(900);
      const at = await middle(phone.locator(".pa-surface.is-image .pa-surface-body"));
      const cdp = await phone.context().newCDPSession(phone);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] });
      await sleep(900);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await phone.locator(".pa-board-menu-icons").waitFor({ timeout: 5_000 });
      // A bar first: one row, seven tools at most, and the rest under More (S-F2b).
      const bar = await phone.locator(".pa-board-menu-bar button").evaluateAll((els) => els.map((e) => ({ top: Math.round(e.getBoundingClientRect().top), w: (e as HTMLElement).offsetWidth, h: (e as HTMLElement).offsetHeight })));
      assert.equal(new Set(bar.map((b) => b.top)).size, 1, "one row");
      assert.ok(bar.length <= 9 && bar.every((b) => b.h >= 40 && b.w >= 34), `a finger's size each (${JSON.stringify(bar)})`);
      await phone.getByRole("button", { name: "More", exact: true }).last().tap();
      await phone.locator(".pa-board-menu-main").waitFor({ timeout: 5_000 });
      const tall = (sel: string) => phone.locator(sel).first().evaluate((el) => Math.round((el as HTMLElement).offsetHeight));
      assert.ok(await tall(".pa-board-menu-main > button") >= 40, "a row");
      const field = phone.locator(".pa-board-menu-ask input");
      assert.ok(await tall(".pa-board-menu-ask input") >= 38, "the field");
      // Under 16px a phone zooms the whole page in as the field is tapped.
      assert.ok(parseFloat(await field.evaluate((el) => getComputedStyle(el).fontSize)) >= 16, "the field's letters");
      await phone.touchscreen.tap(...Object.values(await middle(root(phone).filter({ hasText: "File" }))) as [number, number]);
      const rename = panel(phone, 1).locator(":scope > button").filter({ hasText: "Rename" });
      await rename.waitFor();
      await sleep(300);
      // No row is wasted on a pin of its own (S-F2b): the one at the top makes a tap on an entry pin it.
      const pin = phone.getByRole("button", { name: "Choose quick icons" });
      const seen = await pin.evaluate((el) => ({ shown: Number(getComputedStyle(el).opacity), w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight }));
      assert.ok(seen.shown > 0.3, "the pin can be seen without a hover");
      assert.ok(seen.w >= 34 && seen.h >= 34, `and hit (${seen.w} by ${seen.h})`);
      await phone.touchscreen.tap(...Object.values(await middle(pin)) as [number, number]);
      await phone.touchscreen.tap(...Object.values(await middle(rename)) as [number, number]);
      // Back to More, and Back to the bar.
      for (let i = 0; i < 2; i++) { await phone.locator(".pa-board-menu").getByRole("button", { name: "Back", exact: true }).tap(); await sleep(200); }
      await until("Rename among the quick icons", async () => (await phone.locator('.pa-board-menu-icons > button[aria-label^="Rename"]').count()) === 1);
      assert.equal(await phone.locator(".pa-board-menu").count(), 1, "the menu is still there");
      await phone.context().close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}`);
}

main().then(() => process.exit(failed ? 1 : 0), (err) => { console.error(err); process.exit(1); });
