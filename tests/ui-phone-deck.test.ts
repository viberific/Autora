/** A deck in its editor on a phone: the slide has all the width, with the slides in a row along the foot, or beside it when the
    phone is on its side; a deck of one slide has no row (docs/PANACEA-SPEC.md, S-F1a, S-C1). */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame } from "playwright-core";
import { CHROME } from "./chrome";
import { sleep, startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.log(`  FAIL ${name}`); throw err; }
}

/** Where things are: the slide itself (the editor's canvas goes on past its edges), the stage it is on, and the row. */
const look = (frame: Frame) => frame.evaluate(() => {
  const [box, stage, list, thumb, picture] = [".stage-zoom-box", ".stage-wrap", ".slide-list", ".slide-list .thumb", ".slide-list .thumb canvas"]
    .map((q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r ? { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } : null; });
  return { box: box!, stage: stage!, list: list!, thumb: thumb!, picture, w: innerWidth, h: innerHeight, active: [...document.querySelectorAll(".thumb")].findIndex((e) => e.classList.contains("active")) };
});
type Seen = Awaited<ReturnType<typeof look>>;
async function until(what: string, frame: Frame, ok: (s: Seen) => boolean): Promise<Seen> {
  let s = await look(frame);
  for (const end = Date.now() + 10_000; Date.now() < end; await sleep(150)) { s = await look(frame); if (ok(s)) return s; }
  throw new Error(`timed out waiting for ${what}: ${JSON.stringify(s)}`);
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html") || !fs.existsSync("dist/office/web/slides/index.html")) { console.log("  skip  the deck editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const deck = async (slides: number) => {
    const s = await app.newSession(`Deck of ${slides}`, "build");
    const pages = Array.from({ length: slides }, (_, i) => ({ title: `Slide ${i + 1}`, elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 120, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: `Slide ${i + 1}`, sizePt: 40 }] }] }] }));
    let made = false;
    app.decide = (req) => {
      if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
      if (req.tools.length === 0) return { text: "SKIP" };
      if (made) return { text: "Done." };
      made = true;
      return { tools: [{ name: "office_create", args: { type: "pptx", name: "trip", spec: { pages } } }] };
    };
    await app.turn(s, "make a deck", 120_000);
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.tap(".office-window .office-page", { timeout: 60_000 });
    const frame = (await (await page.waitForSelector(".office-window iframe.pdf-frame", { timeout: 10_000 })).contentFrame())!;
    await frame.waitForSelector(".thumb.active", { state: "attached", timeout: 60_000 });
    return { page, frame };
  };
  try {
    await test("held upright, the slide goes from side to side and the slides are a row along the foot", async () => {
      const { page, frame } = await deck(4);
      const s = await until("the slide to have the width", frame, (x) => x.box.w >= x.w - 24);
      assert.ok(Math.abs(s.box.l - (s.w - s.box.r)) <= 2, `in the middle: ${JSON.stringify(s.box)}`);
      assert.ok(s.list.l === 0 && s.list.r === s.w && s.list.b === s.h && s.list.h <= 80, `along the foot: ${JSON.stringify(s.list)}`);
      assert.ok(s.stage.b <= s.list.t + 1, "and not over the slide's room");
      await frame.locator(".thumb").nth(1).tap();
      await until("a tap in the row to go to that slide", frame, (x) => x.active === 1);

      await page.setViewportSize({ width: 390, height: 380 });
      await until("the row to make way for the keyboard", frame, (x) => x.list.h === 0 && x.stage.b >= x.h - 8);

      await page.setViewportSize({ width: 844, height: 390 });
      const side = await until("the slides beside it, and the slide as high as the phone", frame, (x) => x.list.h === x.h && x.box.h >= x.h - 30 && !!x.picture);
      assert.ok(side.picture && side.picture.r <= side.thumb.r + 1, `a slide in the list is whole, not cut off: ${JSON.stringify({ thumb: side.thumb, picture: side.picture })}`);
      await page.context().close();
    });

    await test("with one slide there is no row: nothing to choose from", async () => {
      const { page, frame } = await deck(1);
      // Down to the foot, but for the edge the notes are pulled up by.
      const s = await until("the slide to have the width, and its stage the height", frame, (x) => x.box.w >= x.w - 24 && x.stage.b >= x.h - 8);
      assert.equal(s.list.h, 0);
      await page.context().close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
