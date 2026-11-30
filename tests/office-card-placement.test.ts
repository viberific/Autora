/**
 * Pages' tool card (office/shim/rail.js) never sits over the work: it goes beside the page, then above, then below, and only
 * over it when the page fills the window. Two halves: cardRect() on its own (a grid of windows, carets and pages), and the real
 * shim run in Chromium against a stand-in page, measuring the card against the page's own rectangle.
 *
 *   npx tsx tests/office-card-placement.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { CHROME } from "./chrome";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const shim = fs.readFileSync(path.join(here, "../office/shim/rail.js"), "utf8");
const icons = fs.readFileSync(path.join(here, "../office/shim/rail-icons.js"), "utf8");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

type R = { left: number; top: number; right: number; bottom: number };
type Placed = "right" | "left" | "above" | "below" | "fallback";
const m = /\/\* cardRect:begin \*\/([\s\S]*?)\/\* cardRect:end \*\//.exec(shim);
assert.ok(m, "rail.js marks cardRect between cardRect:begin and cardRect:end");
const cardRect = new Function(`${m[1]}; return cardRect;`)() as (a: { caret: R; surface: R; viewport: { width: number; height: number }; cardW: number; cardH: number; margin: number; statusTop?: number }) => { left: number; top: number; placed: Placed | "gutter"; width?: number };
// Half-open: a rect that only touches an edge does not intersect.
const hits = (a: R, b: R) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const cardW = 436, cardH = 80, margin = 8;
for (const [vw, vh] of [[1280, 800], [1024, 700], [800, 600]]) {
  const surfaces: Record<string, R> = {
    "narrow page": { left: Math.round(vw / 2 - 300), top: 40, right: Math.round(vw / 2 + 300), bottom: vh - 40 },
    "wide page": { left: 80, top: 40, right: vw - 80, bottom: vh - 40 },
    "page fills the window": { left: 0, top: 0, right: vw, bottom: vh },
    "short page, room above and below": { left: 100, top: 200, right: vw - 100, bottom: 400 },
  };
  for (const [sname, surface] of Object.entries(surfaces)) {
    const spots: Record<string, [number, number]> = {
      "top-left": [surface.left + 10, surface.top + 10], "top-right": [surface.right - 60, surface.top + 10],
      middle: [(surface.left + surface.right) / 2, (surface.top + surface.bottom) / 2],
      "bottom-left": [surface.left + 10, surface.bottom - 30], "bottom-right": [surface.right - 60, surface.bottom - 30],
    };
    for (const [cname, [x, y]] of Object.entries(spots)) {
      await test(`${vw}x${vh}, ${sname}, caret ${cname}`, () => {
        const caret = { left: x, top: y, right: x + 40, bottom: y + 20 };
        const at = cardRect({ caret, surface, viewport: { width: vw, height: vh }, cardW, cardH, margin });
        const w = at.width ?? cardW;
        const rect = { left: at.left, top: at.top, right: at.left + w, bottom: at.top + cardH };
        if (at.placed !== "fallback") assert.ok(!hits(rect, surface), `${at.placed} card ${JSON.stringify(rect)} is over the page`);
        assert.ok(rect.left >= margin - 0.01 && rect.top >= margin - 0.01 && rect.right <= vw - margin + 0.01 && rect.bottom <= vh - margin + 0.01 || at.placed === "fallback", `${at.placed} card is out of the window`);
        if (at.placed === "fallback") assert.equal(at.top, vh - margin - cardH);
        const roomRight = vw - margin - (surface.right + 8) >= cardW;
        const roomLeft = surface.left - 8 - margin >= cardW;
        if (roomRight) assert.equal(at.placed, "right");
        else if (roomLeft) assert.equal(at.placed, "left");
        else assert.notEqual(at.placed, "right");
        if (sname === "page fills the window") assert.equal(at.placed, "fallback");
      });
    }
  }
}

await test("the status bar is a floor: nothing is placed below its top edge", () => {
  for (const [vw, vh] of [[1280, 800], [1024, 700]]) {
    const surface = { left: 100, top: 40, right: vw - 100, bottom: vh - 60 };
    const statusTop = vh - 24;
    for (const y of [surface.top + 10, (surface.top + surface.bottom) / 2, surface.bottom - 20]) {
      const caret = { left: surface.left + 200, top: y, right: surface.left + 240, bottom: y + 20 };
      const at = cardRect({ caret, surface, viewport: { width: vw, height: vh }, cardW, cardH, margin, statusTop });
      assert.ok(at.top + cardH <= statusTop - margin + 0.01, `${at.placed} puts the card at ${at.top}+${cardH} on the status bar at ${statusTop}`);
    }
  }
});

await test("no gutter holds the natural width: it shrinks into the wider one instead of covering the line", () => {
  // The real geometry from the drive: 1280 window, page 158..1104, card 519 wide, and no room below (the page runs to the status bar).
  const surface = { left: 158, top: 60, right: 1104, bottom: 700 };
  const statusTop = 776;
  const caret = { left: 400, top: 680, right: 440, bottom: 700 };
  const at = cardRect({ caret, surface, viewport: { width: 1280, height: 800 }, cardW: 519, cardH: 80, margin, statusTop });
  assert.equal(at.placed, "gutter", JSON.stringify(at));
  assert.ok(at.width! <= 160, `width ${at.width} is wider than the right gutter 160`);
  const rect = { left: at.left, top: at.top, right: at.left + at.width!, bottom: at.top + 80 };
  assert.ok(!hits(rect, surface), `gutter card ${JSON.stringify(rect)} is over the page`);
  assert.ok(rect.top + 80 <= statusTop - margin, "gutter card is on the status bar");
});

await test("a gutter too narrow to be usable falls back, but still above the status bar", () => {
  const surface = { left: 60, top: 0, right: 640, bottom: 600 };
  const statusTop = 576;
  const caret = { left: 300, top: 560, right: 340, bottom: 580 };
  const at = cardRect({ caret, surface, viewport: { width: 700, height: 600 }, cardW: 519, cardH: 80, margin, statusTop });
  assert.equal(at.placed, "fallback");
  assert.ok(at.top + 80 <= statusTop - margin, `fallback at ${at.top} is on the status bar at ${statusTop}`);
});

await test("above and below stay inside the page's own width", () => {
  const surface = { left: 100, top: 200, right: 700, bottom: 400 };
  const vp = { width: 700 + 20, height: 600 };
  const caret = { left: 680, top: 250, right: 690, bottom: 270 };
  const above = cardRect({ caret, surface, viewport: vp, cardW: 300, cardH: 60, margin });
  assert.equal(above.placed, "above");
  assert.ok(above.left >= surface.left && above.left + 300 <= surface.right, `x ${above.left}`);
  const below = cardRect({ caret, surface: { ...surface, top: 20 }, viewport: { width: 720, height: 600 }, cardW: 300, cardH: 60, margin });
  assert.equal(below.placed, "below");
});

if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here (the on-screen half)"); console.log(`\n${passed} passed`); process.exit(0); }

const text = Array.from({ length: 30 }, (_, i) => `<p>Line ${i + 1}: the quick brown fox jumps over the lazy dog, again and again.</p>`).join("");
const editor = `<!doctype html><html><body style="margin:0;background:#222">
  <div style="width:640px;margin:20px auto"><div class="ProseMirror" contenteditable="true" style="background:#fff;color:#000;padding:40px;min-height:300px">${text}</div></div>
  <script>${icons}</script><script>${shim}</script></body></html>`;

const browser = await chromium.launch({ executablePath: CHROME });
try {
  for (const [width, height] of [[1280, 800], [1024, 700]]) {
    await test(`on screen at ${width}x${height}: the card is clear of the page, opaque, balanced and inside the window`, async () => {
      const page = await browser.newPage({ viewport: { width, height } });
      await page.addInitScript("window.__name = (f) => f;"); // tsx's esbuild wraps named functions in __name()
      await page.route("http://autora.test/**", (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === "/top.html") return route.fulfill({ contentType: "text/html", body: `<body style="margin:0"><iframe src="/office-app/docs/index.html" style="width:${width}px;height:${height}px;border:0;display:block"></iframe></body>` });
        return route.fulfill({ contentType: "text/html", body: editor });
      });
      await page.goto("http://autora.test/top.html");
      const frame = page.frames().find((f) => f.url().includes("/docs/"))!;
      await frame.waitForSelector("#autora-rail", { state: "attached" });
      const out = await frame.evaluate(async () => {
        const surface = document.querySelector(".ProseMirror")!;
        const p = surface.querySelectorAll("p")[7]!;
        const node = p.firstChild as Text;
        const range = document.createRange();
        range.setStart(node, 20); range.setEnd(node, 25);
        const sel = window.getSelection()!;
        sel.removeAllRanges(); sel.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
        await new Promise((r) => setTimeout(r, 700));
        const bar = document.getElementById("autora-rail")!;
        const box = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width }; };
        const visible = [...bar.children].filter((c) => (c as HTMLElement).offsetWidth > 0 && c.tagName === "BUTTON");
        const rows = new Map<number, number>();
        for (const c of visible) { const r = c.getBoundingClientRect(), t = Math.round((r.top + r.bottom) / 2 / 8); rows.set(t, (rows.get(t) || 0) + 1); }
        const cs = getComputedStyle(bar);
        return { dbg: [bar.style.width, [...bar.children].map((c) => Math.round(c.getBoundingClientRect().width) + c.tagName[0] + getComputedStyle(c).display[0] + Math.round(c.getBoundingClientRect().top))].join(" "), open: bar.getAttribute("data-open"), placed: bar.getAttribute("data-placed"), card: box(bar), surface: box(surface), bg: cs.backgroundColor, blur: cs.backdropFilter,
          rows: [...rows.values()], scrolls: bar.scrollWidth > bar.clientWidth, vw: window.innerWidth, shown: visible.length };
      });
      await page.close();
      assert.equal(out.open, "1", "the card is open");
      const c = out.card, s = out.surface;
      assert.ok(!(c.left < s.right && s.left < c.right && c.top < s.bottom && s.top < c.bottom), `card ${JSON.stringify(c)} intersects the page ${JSON.stringify(s)} (${out.placed})`);
      assert.ok(c.left >= 8 - 0.5 && c.right <= out.vw - 8 + 0.5, `card ${c.left}..${c.right} is outside the window`);
      assert.equal(out.bg, "rgb(21, 24, 36)");
      assert.equal(out.blur, "none");
      assert.equal(out.scrolls, false);
      if (out.shown >= 6 && out.placed !== "gutter") assert.ok(out.rows.every((n) => n >= 3), `${out.dbg} rows of ${out.rows.join(", ")} leave an orphan band`);
    });
  }

  // The geometry from the drive: the page nearly fills the window and a status bar sits at the foot, so the card has no gutter wide
  // enough for its natural width and no room below. It must shrink into the gutter, never cover the line, never cover the status bar.
  for (const [width, height] of [[1280, 800], [1024, 700]]) {
    await test(`on screen at ${width}x${height}: no gutter fits, so the card shrinks into one and leaves the line and status bar alone`, async () => {
      const pageW = width - 158 - 176;
      const narrow = `<!doctype html><html><body style="margin:0;background:#222">
  <div style="margin-left:158px;width:${pageW}px"><div class="ProseMirror" contenteditable="true" style="background:#fff;color:#000;padding:40px;min-height:${height - 60}px">${text}</div></div>
  <footer class="status-bar" style="position:fixed;left:0;right:0;bottom:0;height:24px;background:#111"></footer>
  <script>${icons}</script><script>${shim}</script></body></html>`;
      const page = await browser.newPage({ viewport: { width, height } });
      await page.addInitScript("window.__name = (f) => f;");
      await page.route("http://autora.test/**", (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === "/top.html") return route.fulfill({ contentType: "text/html", body: `<body style="margin:0"><iframe src="/office-app/docs/index.html" style="width:${width}px;height:${height}px;border:0;display:block"></iframe></body>` });
        return route.fulfill({ contentType: "text/html", body: narrow });
      });
      await page.goto("http://autora.test/top.html");
      const frame = page.frames().find((f) => f.url().includes("/docs/"))!;
      await frame.waitForSelector("#autora-rail", { state: "attached" });
      const out = await frame.evaluate(async () => {
        const surface = document.querySelector(".ProseMirror")!;
        const ps = surface.querySelectorAll("p");
        const p = ps[ps.length - 2]!;
        const node = p.firstChild as Text;
        const range = document.createRange();
        range.setStart(node, 12); range.setEnd(node, 17);
        const sel = window.getSelection()!;
        sel.removeAllRanges(); sel.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
        await new Promise((r) => setTimeout(r, 700));
        const bar = document.getElementById("autora-rail")!;
        const box = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width }; };
        const sb = document.querySelector(".status-bar")!;
        return { placed: bar.getAttribute("data-placed"), card: box(bar), surface: box(surface), status: box(sb), vw: window.innerWidth, open: bar.getAttribute("data-open") };
      });
      await page.close();
      const { card: c, surface: s, status: st } = out;
      assert.equal(out.open, "1", "the card is open");
      assert.equal(out.placed, "gutter", `placed with ${JSON.stringify(out.card)}`);
      assert.ok(!(c.left < s.right && s.left < c.right && c.top < s.bottom && s.top < c.bottom), `card ${JSON.stringify(c)} is over the page ${JSON.stringify(s)}`);
      assert.ok(c.bottom <= st.top + 0.5, `card bottom ${c.bottom} is on the status bar at ${st.top}`);
      assert.ok(c.left >= 8 - 0.5 && c.right <= out.vw - 8 + 0.5, `card ${c.left}..${c.right} is outside the window`);
      assert.ok(c.width <= 176, `card is ${c.width} wide, wider than the gutter`);
    });
  }
} finally {
  await browser.close();
}
console.log(`\n${passed} passed`);
