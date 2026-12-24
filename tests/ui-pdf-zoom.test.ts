/**
 * A PDF's page fits its piece and is zoomed where it is looked at, as a document's is (docs/PANACEA-SPEC.md, S-W1, S-M10): the whole
 * width of the page is in view, on a phone too, with nothing beside it, and it follows the piece until the person zooms. Ctrl with the
 * wheel, a trackpad's pinch, Ctrl+= and Ctrl+-, and two fingers keep what is under them where it is. In a real browser, with the real
 * editor and its engine (skipped where they are not built).
 *
 *   npx tsx tests/ui-pdf-zoom.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { PHONE, until } from "./office-piece";
import { openPdfGroup, pdfEditor, pressIn } from "./ui-pdf-menu";

if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html") || !fs.existsSync("dist/spectra-editor/index.html")) { console.log("  skip  no browser, or the app or the PDF editor is not built"); process.exit(0); }
let passed = 0;
const failed: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

/** Three A4 pages, every line with a word of its own: "p2l07" is line 7 of page 2. */
async function walk(): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  for (let p = 1; p <= 3; p++) {
    const page = doc.addPage([595, 842]);
    for (let l = 1; l <= 30; l++) page.drawText(`p${p}l${String(l).padStart(2, "0")}`, { x: 60 + (l % 5) * 95, y: 800 - l * 25, size: 12, font });
  }
  return doc.save();
}

/** Two A4 pages with one on its side between them. */
async function mixed(): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  for (const [i, size] of ([[595, 842], [842, 595], [595, 842]] as [number, number][]).entries()) doc.addPage(size).drawText(`p${i + 1}l03`, { x: 200, y: 400, size: 12, font });
  return doc.save();
}

const app = await startApp();
const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
const PIECE = '.pw-engine[data-engine="pdf"]';
async function open(name: string, look: Parameters<typeof browser.newContext>[0], pdf = walk): Promise<{ page: Page; session: string }> {
  const session = await app.newSession(name, "build");
  const res = await fetch(`${app.base}/api/panacea/${session}/import?name=walk.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: new Uint8Array(await pdf()) });
  assert.ok(res.ok, await res.text());
  const page = await (await browser.newContext(look)).newPage();
  await page.addInitScript("window.__name = (f) => f;");
  await page.goto(`${app.base}/?session=${session}`);
  await page.waitForSelector(`${PIECE} iframe`, { timeout: 40_000 });
  await until("the first page's words", async () => (await word(page, "p1l03")) !== null, 40_000);
  await sleep(500);
  return { page, session };
}

interface Seen { x: number; y: number; w: number }
/** Where a word of the PDF is on the screen, and how wide it is there; null when it is not drawn. */
async function word(page: Page, text: string): Promise<Seen | null> {
  const frame = await pdfEditor(page);
  const at = await frame.evaluate((want) => {
    for (const el of document.querySelectorAll<HTMLElement>(".textLayer span")) if (el.textContent?.trim() === want) { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, inner: innerWidth }; }
    return null;
  }, text);
  if (!at) return null;
  const f = (await page.locator(`${PIECE} iframe`).boundingBox())!, k = f.width / at.inner;
  return { x: f.x + at.x * k, y: f.y + at.y * k, w: at.w * k };
}
/** The first page against its frame, in the frame's pixels, and whether anything is painted behind it. */
const fit = async (page: Page) => (await pdfEditor(page)).evaluate(() => {
  const el = document.querySelector<HTMLElement>("[data-page-id]")!, r = el.getBoundingClientRect(), painted: string[] = [];
  for (let up = el.parentElement!.parentElement; up; up = up.parentElement) { const bg = getComputedStyle(up).backgroundColor; if (bg !== "rgba(0, 0, 0, 0)") painted.push(`${up.className || up.tagName}: ${bg}`); }
  return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: r.width, room: innerWidth, painted };
});
const fits = (f: Awaited<ReturnType<typeof fit>>) => Math.abs(f.left) <= 1 && Math.abs(f.right - f.room) <= 1;
/** The pointer over a word: what it is over must still be there after a zoom. */
async function over(page: Page, text: string): Promise<Seen> {
  const at = (await word(page, text))!;
  await page.mouse.move(at.x, at.y, { steps: 3 });
  return at;
}
/** Its words are laid over a page again a moment after its size changed (the editor's own ZOOM_SETTLE_MS). */
const settled = () => sleep(700);
/** The sharp picture laid over the first page, in shares of that page, and the part of it that is seen; null where there is none. */
const sharp = async (page: Page) => (await pdfEditor(page)).evaluate(() => {
  const p = document.querySelector<HTMLElement>("[data-page-id]")!.getBoundingClientRect(), d = document.querySelector<HTMLElement>("[data-page-id] .pageview-detail")!;
  if (getComputedStyle(d).display === "none") return null;
  const t = d.getBoundingClientRect(), share = (v: number) => Math.round(((v - p.top) / p.height) * 1000) / 1000;
  return { wide: Math.round((t.width / p.width) * 1000) / 1000, top: share(t.top), bottom: share(t.bottom), seenTop: Math.max(0, share(0)), seenBottom: Math.min(1, share(innerHeight)) };
});
const stayed = (was: Seen, now: Seen | null, by: number) => { assert.ok(now, "the word is still drawn"); const off = Math.hypot(now.x - was.x, now.y - was.y); assert.ok(off <= by, `it moved ${off.toFixed(1)}px: ${JSON.stringify([was, now])}`); };

try {
  const { page } = await open("A PDF on a desktop", { viewport: { width: 1440, height: 900 } });

  await test("a page is as wide as its piece, from its top, with nothing painted beside it, and follows the piece", async () => {
    const f = await fit(page);
    assert.ok(fits(f), `the page is ${f.left}..${f.right} of ${f.room}`);
    assert.equal(f.top, 0);
    assert.deepEqual(f.painted, [], "the canvas is behind the page, not a ground of the editor's");
    await page.locator(".pw-jump-dock [data-max]").click();
    await until("the piece to fill the room", async () => (await fit(page)).room !== f.room, 8_000);
    await sleep(500);
    const full = await fit(page);
    // Wider than the piece was: the page grows with it, to 125% of its real size and no further, in the middle.
    assert.ok(full.width > f.width + 20, `it grew: ${f.width} to ${full.width}`);
    assert.ok(full.width <= 595 * (96 / 72) * 1.25 + 1);
    assert.ok(Math.abs(full.left - (full.room - full.right)) <= 1, `in the middle: ${JSON.stringify(full)}`);
  });

  await test("a press on the page being read draws no line round it; pages picked together have one", async () => {
    const frame = await pdfEditor(page), pages = frame.locator(".docview-row .page");
    const lines = () => frame.evaluate(() => [...document.querySelectorAll<HTMLElement>(".page.selected")].map((e) => getComputedStyle(e).outlineStyle));
    // The screen can be behind on a busy machine: until the page is seen where it now is, a press goes where it was.
    await until("the page to be under the mouse", async () => { await pages.first().hover({ position: { x: 30 + (Date.now() % 9), y: 20 } }); return frame.evaluate(() => !!document.querySelector(".page:hover")); });
    await pages.first().click({ position: { x: 30, y: 20 } });
    await until("the first is picked", async () => (await lines()).length === 1);
    assert.deepEqual(await lines(), ["none"]);
    await pages.nth(1).click({ position: { x: 30, y: 20 }, modifiers: ["Shift"] });
    await until("two are picked", async () => (await lines()).length === 2);
    assert.deepEqual(await lines(), ["solid", "solid"]);
    await pages.first().click({ position: { x: 30, y: 20 } });
    await until("one again", async () => (await lines()).length === 1);
  });

  await test("Ctrl with the wheel zooms about the word under the pointer, and back to the fit", async () => {
    const was = await over(page, "p1l12"), before = await fit(page);
    await page.keyboard.down("Control");
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -100); await sleep(60); }
    // The sharp picture is laid out in shares of its page: at the old size it lay over the larger page, and every word was there twice.
    const during = await sharp(page);
    if (during) assert.equal(during.wide, 1, "the sharp picture grows with its page");
    await until("the page to be larger", async () => Math.abs((await fit(page)).width / before.width - 1.1 ** 4) < 0.02, 5_000);
    await settled();
    stayed(was, await word(page, "p1l12"), 3);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 100); await sleep(60); }
    await page.keyboard.up("Control");
    await until("the page to be as it was", async () => Math.abs((await fit(page)).width - before.width) < 1.5, 5_000);
  });

  await test("a computer that draws slowly zooms as far as it was asked to, too", async () => {
    const frame = await pdfEditor(page), before = await fit(page);
    // Three pictures a second. The wheel's zoom glides, and was cut off where it stood when the wheel had been still for a moment.
    await frame.evaluate(() => {
      const w = window as unknown as { quick?: () => void }, { requestAnimationFrame: ask, cancelAnimationFrame: cancel } = window;
      w.quick = () => Object.assign(window, { requestAnimationFrame: ask, cancelAnimationFrame: cancel });
      Object.assign(window, { requestAnimationFrame: (f: FrameRequestCallback) => window.setTimeout(() => f(performance.now()), 330), cancelAnimationFrame: (id: number) => window.clearTimeout(id) });
    });
    for (const [by, size] of [[-100, 1.1 ** 4], [100, 1]] as const) {
      await page.keyboard.down("Control");
      for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, by); await sleep(40); }
      await page.keyboard.up("Control");
      await until(`the page to be ${size.toFixed(2)} times its size`, async () => Math.abs((await fit(page)).width / before.width - size) < 0.005, 4_000);
    }
    await frame.evaluate(() => (window as unknown as { quick: () => void }).quick());
    await settled();
  });

  await test("a trackpad's pinch follows the fingers, with no steps", async () => {
    const was = await over(page, "p1l14"), before = await fit(page), widths = new Set<number>();
    await page.keyboard.down("Control");
    for (let i = 0; i < 20; i++) { await page.mouse.wheel(0, -3); await sleep(25); widths.add(Math.round((await fit(page)).width)); }
    await page.keyboard.up("Control");
    await settled();
    const by = (await fit(page)).width / before.width;
    assert.ok(Math.abs(by - Math.exp(0.6)) < 0.03, `it grew ${by.toFixed(3)} times: ${before.width} to ${[...widths].join(", ")}`);
    assert.ok(widths.size > 8, `it grew little by little: ${[...widths].join(", ")}`);
    stayed(was, await word(page, "p1l14"), 3);
  });

  await test("what a scroll comes to rest on is as sharp as what was there before", async () => {
    const frame = await pdfEditor(page);
    await frame.locator("[data-testid='document-view']").focus();
    await page.keyboard.press("Control+0");
    await until("the page to be drawn sharp", async () => (await sharp(page)) !== null, 5_000);
    await frame.evaluate(() => { const s = document.querySelector<HTMLElement>("[data-testid='document-view']")!; s.scrollTop = 520; });
    await until("the part now seen to be sharp", async () => { const s = await sharp(page); return !!s && s.top <= s.seenTop + 0.002 && s.bottom >= s.seenBottom - 0.002; }, 5_000);
  });

  await test("Ctrl+= and Ctrl+- zoom about the middle, so the place is kept far into a PDF", async () => {
    const frame = await pdfEditor(page);
    await frame.locator("[data-testid='document-view']").focus();
    await page.keyboard.press("Control+0");
    await until("the fit again", async () => Math.abs((await fit(page)).width - 595 * (96 / 72) * 1.25) < 60, 5_000);
    await frame.evaluate(() => { const s = document.querySelector<HTMLElement>("[data-testid='document-view']")!; s.scrollTop = s.scrollHeight * 0.5 - s.clientHeight / 2; });
    await until("page 2's words", async () => (await word(page, "p2l15")) !== null, 8_000);
    await sleep(400);
    const f = (await page.locator(`${PIECE} iframe`).boundingBox())!, middle = f.y + f.height / 2;
    const near = await frame.evaluate(() => { const at = innerHeight / 2; return [...document.querySelectorAll<HTMLElement>(".textLayer span")].map((e) => ({ t: e.textContent!.trim(), d: Math.abs(e.getBoundingClientRect().y + 6 - at) })).filter((e) => /^p\dl\d\d$/.test(e.t)).sort((a, b) => a.d - b.d)[0]!.t; });
    await page.keyboard.press("Control+=");
    await page.keyboard.press("Control+=");
    await sleep(700);
    const now = await word(page, near);
    assert.ok(now && Math.abs(now.y - middle) < 60, `${near} is still in the middle: ${JSON.stringify(now)} of ${middle}`);
  });

  await test("Autora's change to a PDF keeps the zoom and the place the person has", async () => {
    const session = new URL(page.url()).searchParams.get("session")!;
    const before = await fit(page), scrolled = async () => (await pdfEditor(page)).evaluate(() => document.querySelector("[data-testid='document-view']")!.scrollTop);
    const top = await scrolled();
    const list = (await (await fetch(`${app.base}/api/artifacts`)).json()) as { artifacts: { id: string; name: string }[] };
    const file = list.artifacts.find((a) => a.name === "walk.pdf")!.id;
    let n = 0;
    app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
      : req.tools.length === 0 ? { text: "SKIP" } : n++ === 0 ? { tools: [{ name: "pdf_edit", args: { file, add: [{ type: "text", text: "Added", page: 2, x: 60, y: 60, size: 16 }] } }] } : { text: "Added." };
    await app.turn(session, "add a word to page 2", 60_000);
    app.decide = null;
    await until("the changed PDF in the window", async () => (await word(page, "Added")) !== null, 20_000);
    await sleep(800);
    const after = await fit(page);
    assert.ok(Math.abs(after.width - before.width) < 2, `the zoom: ${before.width} and ${after.width}`);
    assert.ok(Math.abs((await scrolled()) - top) < 40, `the place: ${top} and ${await scrolled()}`);
  });
  await page.context().close();

  await test("a page on its side is as wide as the others, not twice as wide", async () => {
    const { page: side } = await open("A page on its side", { viewport: { width: 1440, height: 900 } }, mixed);
    const pages = await (await pdfEditor(side)).evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-page-id]")].map((e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left) }; }));
    assert.ok(pages.length >= 2, `both are drawn: ${JSON.stringify(pages)}`);
    assert.ok(Math.abs(pages[1]!.w - pages[0]!.w) <= 1 && Math.abs(pages[1]!.left - pages[0]!.left) <= 1, JSON.stringify(pages));
    assert.ok(Math.abs(pages[1]!.h / pages[1]!.w - 595 / 842) < 0.01, "and keeps its own shape");
    assert.ok(fits(await fit(side)));
    await side.context().close();
  });

  /* ---- a phone */
  const { page: phone } = await open("A PDF on a phone", PHONE);
  const cdp = await phone.context().newCDPSession(phone);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...points: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, id) => ({ x: Math.round(p.x), y: Math.round(p.y), id, radiusX: 4, radiusY: 4, force: 1 })) });
  /** Two fingers put down either side of `mid`, `from` apart, moved until they are `to` apart, and lifted. */
  const pinch = async (mid: { x: number; y: number }, from: number, to: number) => {
    const at = (d: number) => [{ x: mid.x - d / 2, y: mid.y }, { x: mid.x + d / 2, y: mid.y }];
    await touch("touchStart", at(from)[0]!); await sleep(30);
    await touch("touchStart", ...at(from)); await sleep(30);
    for (let i = 1; i <= 12; i++) { await touch("touchMove", ...at(from + ((to - from) * i) / 12)); await sleep(20); }
    await touch("touchEnd", at(to)[0]!); await sleep(10);
    await touch("touchEnd");
    await sleep(500);
  };

  await test("on a phone the whole width of the page is on the screen", async () => {
    const f = await fit(phone);
    assert.ok(fits(f), `the page is ${f.left}..${f.right} of ${f.room}`);
  });

  await test("two fingers make it larger about what is between them, and smaller again, never smaller than the screen", async () => {
    const was = (await word(phone, "p1l12"))!, before = await fit(phone);
    await pinch(was, 60, 150);
    const large = await fit(phone);
    assert.ok(Math.abs(large.width / before.width - 2.5) < 0.12, `${(large.width / before.width).toFixed(2)} times as large, not 2.5`);
    stayed(was, await word(phone, "p1l12"), 6);
    await pinch(was, 200, 40);
    const small = await fit(phone);
    assert.ok(fits(small), `back to the width of the screen: ${small.left}..${small.right} of ${small.room}`);
  });

  /** A tool of Mark up, taken from the PDF's menu; the menu closes with it. */
  const take = async (tool: string) => {
    const frame = await pdfEditor(phone);
    await phone.locator(`${PIECE} iframe`).evaluate((el: HTMLIFrameElement) => el.contentWindow!.postMessage({ type: "autora:spectra:menu", x: 60, y: 60 }, "*"));
    await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 8_000 });
    await openPdfGroup(frame, "Mark up");
    await pressIn(frame, `#autora-pmenu .pm-panel[data-depth='2'] [data-entry='${tool}']`);
    await until("the menu to go", async () => (await frame.locator("#autora-pmenu").count()) === 0, 5_000);
    await sleep(300);
  };
  const marks = async () => (await pdfEditor(phone)).evaluate(() => document.querySelectorAll("[data-annot-id]").length);
  const scrolled = async () => (await pdfEditor(phone)).evaluate(() => document.querySelector("[data-testid='document-view']")!.scrollTop);
  /** One finger from `at`, up and to the right. */
  const stroke = async (at: { x: number; y: number }) => {
    await touch("touchStart", at); await sleep(30);
    for (let i = 1; i <= 10; i++) { await touch("touchMove", { x: at.x + i * 8, y: at.y - i * 14 }); await sleep(20); }
    await touch("touchEnd"); await sleep(600);
  };

  await test("with Draw in hand one finger draws, and the page keeps still", async () => {
    await take("draw");
    const before = await marks(), top = await scrolled(), at = (await word(phone, "p1l12"))!;
    await stroke(at);
    assert.equal(await marks(), before + 1, "a line");
    assert.equal(await scrolled(), top, "the page did not scroll");
  });

  await test("two fingers still zoom then, and leave no line", async () => {
    const before = await marks(), was = (await word(phone, "p1l12"))!, w = (await fit(phone)).width;
    await pinch(was, 60, 130);
    assert.ok((await fit(phone)).width > w * 1.7, "it is larger");
    assert.equal(await marks(), before, "nothing was drawn");
    await pinch(was, 200, 40);
  });

  await test("a finger held still opens the menu, and what it had begun to draw is let go", async () => {
    const frame = await pdfEditor(phone), before = await marks(), at = (await word(phone, "p1l12"))!;
    await touch("touchStart", at); await sleep(700);
    assert.equal(await frame.locator("#autora-pmenu .pm-panel[data-depth='0']").count(), 1, "the menu");
    await touch("touchEnd"); await sleep(500);
    assert.equal(await frame.locator("#autora-pmenu .pm-panel[data-depth='0']").count(), 1, "it stays when the finger is lifted");
    assert.equal(await marks(), before, "no dot was left");
    await frame.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await until("the menu to go", async () => (await frame.locator("#autora-pmenu").count()) === 0, 5_000);
  });

  await test("with Note in hand a finger that scrolls leaves nothing, and a tap puts a note down", async () => {
    await take("note");
    const before = await marks(), top = await scrolled();
    await stroke((await word(phone, "p1l14"))!);
    assert.equal(await marks(), before, "no note where the scroll began");
    assert.ok((await scrolled()) > top + 40, "the page scrolled");
    const at = (await word(phone, "p1l17"))!;
    await touch("touchStart", at); await sleep(60); await touch("touchEnd"); await sleep(600);
    assert.equal(await marks(), before + 1, "a note");
  });
  await phone.context().close();
} finally {
  await browser.close();
  await app.stop();
}
console.log(`\n${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
