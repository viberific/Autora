/**
 * Where the camera puts the work (docs/PANACEA-SPEC.md, S-C4, S-W2, S-F1, S-F7), in a real browser on the built app:
 *
 *   - a new piece opens whole: its handle under the header and not behind it, its work clear of the conversation and the dock,
 *     and at a size its words can be read, on a laptop's screen as on a large one;
 *   - it is where it was when the chat is opened again, and Show all work and its dock icon bring the handle with it;
 *   - a file let go at the edge of the canvas is brought into view whole, because the person has just asked for it;
 *   - a document let go on the canvas lands there and nowhere else first, whole; a second one never lands on it, and one put
 *     in at its end leaves it where it was (S-C5, S-C7);
 *   - on a phone a piece has the screen's width, its handle shows when it is tapped, and one made on a larger screen is framed
 *     as the phone draws it.
 *
 *   npx tsx tests/ui-panacea-view.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { strToU8, zipSync } from "fflate";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { CARD_GAP } from "./ui-workspace-ready";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const LAPTOP: BrowserContextOptions = { viewport: { width: 1280, height: 720 } };
const DESKTOP: BrowserContextOptions = { viewport: { width: 1440, height: 900 } };
const LARGE: BrowserContextOptions = { viewport: { width: 1920, height: 1080 } };
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

type Box = { left: number; top: number; right: number; bottom: number };
type View = { zoom: number; piece: Box; handle: Box; board: Box; chat: Box; dock: Box; opacity: number };

/** The piece on the canvas as it is on screen, once the camera has stopped moving. */
async function view(page: Page, sel: string): Promise<View> {
  const read = () => page.evaluate((q) => {
    const el = document.querySelector<HTMLElement>(q);
    if (!el) return null;
    const handle = el.querySelector<HTMLElement>(".pw-handle") ?? document.querySelector<HTMLElement>(".top .pw-handle");
    const [piece, name, board, chat, dock] = [el, handle, ".pa-board", ".conversation-flow", ".pw-jump-dock"].map((x) => {
      const r = (typeof x === "string" ? document.querySelector(x) : x)?.getBoundingClientRect();
      return r ? { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) } : { left: 0, top: 0, right: 0, bottom: 0 };
    }) as [Box, Box, Box, Box, Box];
    return { zoom: piece.right > piece.left ? el.getBoundingClientRect().width / el.offsetWidth : 0, piece, handle: name, board, chat, dock,
      opacity: handle ? Number(getComputedStyle(handle).opacity) : 0 };
  }, sel);
  await page.waitForSelector(sel, { state: "attached", timeout: 20_000 });
  let last = "";
  for (let i = 0; i < 60; i += 1) {
    const now = await read();
    const said = JSON.stringify(now?.piece);
    if (now && said === last) return now;
    last = said;
    await sleep(250);
  }
  throw new Error(`the camera never settled on ${sel}`);
}

const over = (a: Box, b: Box) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
/** Whole, with its handle, clear of everything that stands on the canvas, and large enough to read. */
function whole(v: View, what: string, least = 0.95) {
  const said = `${what}: ${JSON.stringify(v)}`;
  assert.ok(v.handle.top >= v.board.top, `the handle is behind the header. ${said}`);
  assert.ok(v.piece.left >= v.board.left && v.piece.right <= v.board.right && v.piece.bottom <= v.board.bottom, `it runs off the screen. ${said}`);
  assert.ok(!over(v.piece, v.chat), `it is under the conversation. ${said}`);
  assert.ok(!over(v.piece, v.dock) && !over(v.handle, v.dock), `it is under the dock. ${said}`);
  assert.ok(v.zoom >= least, `it is too small to read (${v.zoom.toFixed(2)}). ${said}`);
}

/** On a phone it is a card in all the room between the header and the message box, side to side, and its handle is in the header (S-F1a). */
function hasTheRoom(v: View, what: string) {
  const said = `${what}: ${JSON.stringify(v)}`;
  assert.deepEqual([v.piece.left, v.piece.top, v.piece.right], [v.board.left + CARD_GAP, v.board.top + CARD_GAP, v.board.right - CARD_GAP], `it does not fill the room. ${said}`);
  assert.ok(Math.abs(v.piece.bottom + CARD_GAP - v.chat.top) <= 1, `it does not end where the message box starts. ${said}`);
  assert.equal(v.zoom, 1, said);
  assert.ok(v.opacity === 1 && v.handle.right > v.handle.left && v.handle.bottom <= v.board.top, `its handle is not in the header. ${said}`);
}

/** A small Word file, as another program would have saved it. */
const word = (text: string) => Buffer.from(zipSync({
  "[Content_Types].xml": strToU8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
  "_rels/.rels": strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
  "word/document.xml": strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`),
})).toString("base64");

const SHEET = '.pw-engine[data-work="engine:sheets"]';
const DOC = '.pw-engine[data-work="engine:pages"]';

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser: Browser = await chromium.launch({ executablePath: CHROME });
  const open = async (screen: BrowserContextOptions, chat: string) => {
    const page = await (await browser.newContext(screen)).newPage();
    await page.goto(`${app.base}/?session=${chat}`);
    await page.waitForSelector(".pa-board", { timeout: 20_000 });
    await sleep(600);
    return page;
  };
  /** Let a file go on the canvas, `x` and `y` of the way across and down it. */
  const drop = (page: Page, name: string, type: string, data: string, x: number, y: number) => page.evaluate(([n, t, d, fx, fy]) => {
    const bytes = Uint8Array.from(atob(d as string), (c) => c.charCodeAt(0));
    const files = new DataTransfer();
    files.items.add(new File([bytes], n as string, { type: t as string }));
    const board = document.querySelector(".pa-board")!;
    const r = board.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, dataTransfer: files, clientX: r.left + r.width * (fx as number), clientY: r.top + r.height * (fy as number) };
    for (const e of ["dragenter", "dragover", "drop"]) board.dispatchEvent(new DragEvent(e, at));
  }, [name, type, data, x, y] as const);
  try {
    const made = new Map<string, string>();
    for (const [name, screen] of [["laptop", LAPTOP], ["desktop", DESKTOP], ["large", LARGE]] as const) {
      await test(`on a ${name} screen a new piece opens whole, with its handle, at a size it can be read`, async () => {
        for (const [kind, sel] of [["xlsx", SHEET], ["docx", DOC]] as const) {
          const chat = await app.newSession(`View ${name} ${kind}`, "build");
          const page = await open(screen, chat);
          await app.api("POST", `/api/sessions/${chat}/new`, { kind });
          whole(await view(page, sel), `a new ${kind}`);
          await page.close();
          made.set(`${name} ${kind}`, chat);
        }
      });
    }

    await test("opened again it is the same, and Show all work and its dock icon bring its handle with it", async () => {
      const page = await open(DESKTOP, made.get("desktop xlsx")!);
      const was = await view(page, SHEET);
      whole(was, "opened again");
      await page.mouse.move(700, 400);
      await page.mouse.wheel(300, 700);
      await sleep(300);
      await page.getByRole("button", { name: "Show all work", exact: true }).click();
      whole(await view(page, SHEET), "Show all work");
      await page.mouse.move(700, 400);
      await page.mouse.wheel(-500, -900);
      await sleep(300);
      await page.locator('.pw-jump-dock [data-jump="engine:sheets"]').click();
      whole(await view(page, SHEET), "its icon in the dock");
      await page.close();
    });

    await test("a piece made on a large screen is whole on a laptop's, and one made on a laptop's is on a large one", async () => {
      const small = await open(LAPTOP, made.get("large xlsx")!);
      whole(await view(small, SHEET), "large, on a laptop", 0.6);
      await small.close();
      const big = await open(LARGE, made.get("laptop xlsx")!);
      whole(await view(big, SHEET), "a laptop's, on a large screen", 1);
      await big.close();
    });

    await test("a file let go at the canvas's edge is brought into view whole", async () => {
      const chat = await app.newSession("View drop", "build");
      const page = await open(DESKTOP, chat);
      // The person has the camera: they have moved it themselves.
      await page.mouse.move(700, 400);
      await page.mouse.wheel(240, 160);
      const csv = Buffer.from(["name,cups,price", ...Array.from({ length: 30 }, (_, i) => `cafe ${i},${i * 3},${i}`)].join("\n")).toString("base64");
      await drop(page, "cups.csv", "text/csv", csv, 0.97, 0.9);
      await page.waitForSelector(".pa-surface.is-data", { timeout: 15_000 });
      await sleep(1500);
      whole(await view(page, ".pa-surface.is-data"), "a table dropped at the edge", 0.6);

      // Over the table a wheel scrolls its rows; with Ctrl it zooms the canvas, not the browser's page (S-M10).
      const at = (await page.locator(".pa-surface.is-data").boundingBox())!, was = (await view(page, ".pa-surface.is-data")).zoom;
      await page.evaluate(() => { window.addEventListener("wheel", (e) => { (window as unknown as { __kept: boolean }).__kept = e.defaultPrevented; }); });
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, 160);
      await page.keyboard.up("Control");
      const now = (await view(page, ".pa-surface.is-data")).zoom;
      assert.ok(now < was * 0.8, `the canvas zoomed out: ${was} -> ${now}`);
      assert.equal(await page.evaluate(() => (window as unknown as { __kept: boolean }).__kept), true, "the browser did not");
      await page.close();
    });

    await test("a document let go on the canvas lands there, whole; a second one never lands on it, and one put in it leaves it still", async () => {
      const page = await open(DESKTOP, await app.newSession("View document drop", "build"));
      // Every place the first piece is drawn at, from the moment it is on the canvas.
      await page.evaluate((q) => {
        const seen: number[][] = [];
        Object.assign(window, { seen });
        setInterval(() => { const r = document.querySelector(q)?.getBoundingClientRect(); if (r) seen.push([Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]); }, 16);
      }, DOC);
      const type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      await drop(page, "walk.docx", type, word("The boats came in."), 0.55, 0.5);
      const first = await view(page, DOC);
      whole(first, "a document let go in the middle");
      const board = first.board, letGo = [board.left + (board.right - board.left) * 0.55, board.top + (board.bottom - board.top) * 0.5] as const;
      const seen = await page.evaluate(() => (window as unknown as { seen: [number, number][] }).seen);
      const furthest = Math.max(...seen.map(([x, y]) => Math.hypot(x - letGo[0], y - letGo[1])));
      assert.ok(furthest < 120, `it was drawn ${Math.round(furthest)}px from where it was let go: ${JSON.stringify([...new Set(seen.map(String))])}`);

      const ask = async (name: string, answer: string) => {
        await drop(page, name, type, word(name), 0.55, 0.5);
        await page.getByRole("button", { name: answer, exact: true }).click();
        await sleep(1500);
        return view(page, DOC);
      };
      const still = await ask("more.docx", "Insert");
      assert.deepEqual(still.piece, first.piece, "a document something was put into moved");
      await ask("other.docx", "Open beside");
      const second = await view(page, '.pw-engine[data-work="engine:pages~2"]');
      whole(second, "a document opened beside another", 0.6);
      assert.ok(!over(second.piece, (await view(page, DOC)).piece), "the second document lies on the first");
      await page.close();
    });

    await test("on a phone a piece has all the room there is, with its handle in the header, wherever it was made", async () => {
      for (const [chat, what] of [[await app.newSession("View phone", "build"), "a new one"], [made.get("desktop docx")!, "one made on a desktop"]] as const) {
        const page = await open(PHONE, chat);
        if (what === "a new one") await app.api("POST", `/api/sessions/${chat}/new`, { kind: "docx" });
        hasTheRoom(await view(page, DOC), `${what}, on a phone`);
        await page.reload();
        hasTheRoom(await view(page, DOC), `${what}, opened again on a phone`);
        await page.close();
      }
    });
    console.log(`ui-panacea-view: ${passed} passed`);
  } finally {
    await browser.close().catch(() => undefined);
    await app.stop();
  }
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
