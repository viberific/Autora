/**
 * The page in an app or a web piece takes the shape of the piece (src/lib/pageRoom.ts, LiveBrowser.fitRoom), in a real browser on
 * the built app. A page held at 1280 by 800 was a thumbnail in the middle of a phone, and sat between bands in any other window.
 *
 *   - on a phone the page is laid out at the phone's size and is the whole room, edge to edge, sharp, and a tap reaches it;
 *   - with the keyboard up the page is laid out in what is left, and the field being typed in stays in sight;
 *   - with a computer on the same chat the newest window has it; each one that goes gives it back, the last to its usual size;
 *   - the app's Phone, Tablet and Desktop sizes hold whatever the window is, and Fit the window lets go of them;
 *   - the app's Review bar is there only while something is being picked or a comment waits.
 *
 *   npx tsx tests/ui-page-room.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { roomFor } from "../src/lib/pageRoom";
import { groupRow, OPEN_PANEL } from "./ui-menu-groups";
import { CARD_GAP } from "./ui-workspace-ready";

/** How wide a page is on a phone 390 wide: its card's inside, which has a line a pixel wide on each side. */
const WIDE = 390 - 2 * CARD_GAP - 2;

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const SITE = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0;font:18px sans-serif;background:#fff}#go{position:absolute;left:20px;top:120px;font-size:22px;padding:12px}
#name{position:absolute;left:20px;top:500px;font-size:20px}</style></head><body><h1>Harbour</h1>
<button id="go" onclick="this.textContent='Booked'">Book</button><input id="name" aria-label="Your name"></body></html>`;

async function main() {
  await test("a narrow window's page is the window's own size; a wider one is 1280 across and the window's shape", async () => {
    assert.deepEqual(roomFor(390, 650), { w: 390, h: 650 });
    assert.deepEqual(roomFor(240, 480), { w: 320, h: 640 }, "never narrower than a page can be laid out in");
    assert.deepEqual(roomFor(1000, 900), { w: 1280, h: 1152 });
    assert.equal(roomFor(40, 700), null, "a window still being laid out says nothing");
  });
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built"); return; }
  const site = http.createServer((_req, res) => { res.setHeader("content-type", "text/html"); res.end(SITE); });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  const address = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const phone = async () => (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })).newPage();
  try {
    const s = await app.newSession("Room", "build");
    await app.api("POST", `/api/panacea/${s}/open`);
    assert.equal((await app.api("POST", `/api/sessions/${s}/preview/open`, { url: address })).status, 200);
    /** The page's size, as the server has it. */
    const appSize = async () => { const v = (await app.api("GET", `/api/sessions/${s}/preview`)).body.viewport as { width: number; height: number }; return [v.width, v.height]; };
    const until = async <T>(what: string, read: () => Promise<T>, ok: (v: T) => boolean, ms = 15_000): Promise<T> => {
      const end = Date.now() + ms;
      let v = await read();
      while (!ok(v) && Date.now() < end) { await sleep(150); v = await read(); }
      assert.ok(ok(v), `${what}: ${JSON.stringify(v)}`);
      return v;
    };
    const boxOf = (page: Page, sel: string) => page.evaluate((q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null; }, sel);

    const hand = await phone();
    await hand.goto(`${app.base}/?session=${s}`);
    await hand.waitForSelector(".app-screen .mirror-frame", { timeout: 20_000 });
    let tall = 0;
    await test("an app on a phone is laid out at the phone's size and fills its card, edge to edge, with no Review bar", async () => {
      const piece = await until("the card in the room", async () => (await boxOf(hand, ".pw-engine.is-max"))!, (b) => !!b && b[0] === CARD_GAP && b[2] === 390 - CARD_GAP);
      const [w, h] = await until("the page's size", appSize, (v) => v[0] === WIDE);
      tall = h;
      assert.equal(w, WIDE);
      await until("the page over the whole piece", () => boxOf(hand, ".app-screen"), (b) => !!b && b.every((n, i) => Math.abs(n - piece[i]!) <= 1));
      assert.ok(Math.abs(h - (piece[3]! - piece[1]! - 2)) <= 1, `as tall as the piece: ${h} in ${piece}`);
      assert.equal(await hand.locator(".app-review").count(), 0, "nothing to review, no bar");
    });

    await test("a tap reaches the page where it is seen", async () => {
      const b = (await boxOf(hand, ".app-screen"))!;
      await sleep(600);
      await hand.touchscreen.tap(b[0]! + 50, b[1]! + 145);
      await until("the button pressed", () => hand.locator(".app-screen .mirror-frame").evaluate((f: HTMLIFrameElement) => f.contentDocument?.body?.innerText ?? ""), (t) => t.includes("Booked"));
    });

    await test("a computer on the same chat has the page when it comes, and the phone has it back when the computer goes", async () => {
      const desk = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
      await desk.goto(`${app.base}/?session=${s}`);
      await desk.waitForSelector(".app-screen", { timeout: 20_000 });
      await until("a desktop's page", appSize, (v) => v[0] === 1280);
      await desk.close({ runBeforeUnload: false });
      await until("the phone's page again", appSize, (v) => v[0] === WIDE && v[1] === tall, 20_000);
    });

    await test("a size chosen in the menu holds, and Fit the window lets go of it", async () => {
      const menu = hand.locator(".pa-board-menu");
      const pick = async (entry: RegExp) => {
        await hand.locator(".app-window").focus();
        await hand.keyboard.press("Shift+F10");
        await (await groupRow(menu, /^View$/)).click();
        await menu.locator(OPEN_PANEL).getByRole("menuitem", { name: entry }).or(menu.locator(OPEN_PANEL).getByRole("menuitemcheckbox", { name: entry })).or(menu.locator(OPEN_PANEL).getByRole("menuitemradio", { name: entry })).first().click();
        await menu.waitFor({ state: "detached", timeout: 5_000 });
      };
      await pick(/^Desktop size/);
      await until("a desktop's page on the phone", appSize, (v) => v[0] === 1280 && v[1] === 800);
      await pick(/^Fit the window/);
      await until("the phone's page", appSize, (v) => v[0] === WIDE && v[1] === tall);
      const does = async (entry: RegExp) => {
        await hand.locator(".app-window").focus();
        await hand.keyboard.press("Shift+F10");
        await (await groupRow(menu, /^What a tap does$/)).click();
        await menu.locator(`${OPEN_PANEL} button`, { hasText: entry }).click();
        await menu.waitFor({ state: "detached", timeout: 5_000 });
      };
      await does(/^Select/);
      await hand.waitForSelector(".app-review");
      await sleep(900);
      assert.deepEqual(await appSize(), [WIDE, tall], "the page is not laid out again under what is being picked");
      await does(/^Use/);
      await hand.waitForSelector(".app-review", { state: "detached" });
    });
    await hand.context().close();
    await test("with no window on it the page is its usual size again", async () => { await until("the usual page", appSize, (v) => v[0] === 1280 && v[1] === 800, 20_000); });
    await app.api("POST", `/api/sessions/${s}/preview/close`);

    await test("a web page on a phone is the same: the phone's size, sharp, and a field being typed in stays over the keyboard", async () => {
      const web = await app.newSession("Web", "build");
      await app.api("POST", `/api/panacea/${web}/open`);
      const page = await phone();
      // The size of each picture, read as it comes: twice the page's, since a phone's screen has more dots than that.
      const sizes: Array<{ w: number; h: number; dots: number }> = [];
      page.on("websocket", (ws) => ws.on("framereceived", (f) => {
        const text = typeof f.payload === "string" ? f.payload : "";
        if (!text.startsWith('{"type":"frame"')) return;
        const m = JSON.parse(text) as { data: string; w: number; h: number }, jpg = Buffer.from(m.data, "base64");
        for (let i = 2; i < jpg.length - 9; i += 2 + jpg.readUInt16BE(i + 2)) if (jpg[i + 1]! >= 0xc0 && jpg[i + 1]! <= 0xc2) { sizes.push({ w: m.w, h: m.h, dots: jpg.readUInt16BE(i + 7) }); break; }
      }));
      await page.goto(`${app.base}/?session=${web}`);
      await page.waitForSelector(".pa-board");
      assert.equal((await app.api("POST", `/api/sessions/${web}/browser`, { action: "open", url: address })).status, 200);
      await page.waitForSelector(".pw-engine .shot-stage img.frame", { timeout: 20_000 });
      const last = await until("pictures at the phone's size", async () => sizes.at(-1), (v) => v?.w === WIDE && v.dots === WIDE * 2);
      const piece = (await boxOf(page, ".pw-engine"))!;
      assert.ok(Math.abs(last!.h - (piece[3]! - piece[1]! - 2)) <= 1, `as tall as the piece: ${last!.h} in ${piece}`);
      await until("the picture over the whole piece", () => boxOf(page, ".pw-engine .shot-stage img.frame"), (b) => !!b && b.every((n, i) => Math.abs(n - piece[i]!) <= 1));
      await page.touchscreen.tap(piece[0]! + 60, piece[1]! + 515);
      await sleep(900);
      // The keyboard: Android makes the page shorter (index.html's viewport).
      await page.setViewportSize({ width: 390, height: 520 });
      const short = await until("a shorter page", async () => sizes.at(-1), (v) => v?.w === WIDE && v.h < last!.h - 100);
      const field = await app.api("GET", `/api/sessions/${web}/browser`);
      const rows = (field.body.fields ?? field.body.state?.fields ?? []) as Array<[number, number, number, number]>;
      assert.ok(rows.some(([, y, , h]) => y >= 0 && y + h <= short!.h + 1), `the field is in sight: ${JSON.stringify(rows)} in ${short!.h}`);
      await page.keyboard.type("Sam");
      const words = async () => JSON.stringify((await app.api("POST", `/api/sessions/${web}/browser`, { action: "read" })).body.refs);
      await until("what is typed is in the field", words, (t) => t.includes("Sam"));
      await page.context().close();
    });
  } finally {
    await browser.close().catch(() => undefined);
    site.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
