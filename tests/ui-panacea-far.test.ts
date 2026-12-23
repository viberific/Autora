/**
 * The canvas seen from far away, in a real browser (docs/PANACEA-SPEC.md, S-W2): every piece shows its name, and only its name, in
 * the gap over it, never lying on the piece above; the one the person points at or taps has its whole handle again. For a mouse and
 * for a finger, whose handles are taller.
 *
 * Needs a build (npm run build) and a browser.
 *
 *   npx tsx tests/ui-panacea-far.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { newCanvas, type Canvas } from "../src/lib/panacea/canvas";
import { settled, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

const failed: string[] = [];
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

/** As far apart as the canvas itself puts pieces, each newer one over the last. */
const GAP = 64, H = 128;
const NAMES = ["Stalls", "Helpers", "Costs", "Takings"];

function fair(): Canvas {
  const canvas = newCanvas("The fair");
  NAMES.forEach((title, i) => canvas.surfaces.push({
    id: `s-${title.toLowerCase()}`, kind: "data", title, name: "", x: 0, y: -i * (H + GAP), w: 576, h: H, params: {},
    table: { columns: [{ name: "Item", type: "text" }, { name: "Cost", type: "number" }], rows: [["Tent", 300], ["Lamps", 40], ["Ropes", 16]] },
  } as unknown as Canvas["surfaces"][number]));
  return canvas;
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const session = await app.newSession("Far", "build");
    await app.api("POST", `/api/panacea/${session}/open`);
    await app.api("PUT", `/api/panacea/${session}/doc`, { doc: fair() });

    const far = async (finger: boolean) => {
      const page = await (await browser.newContext(finger ? { viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })).newPage();
      page.setDefaultTimeout(8_000);
      await page.goto(`${app.base}/?session=${session}`);
      await page.waitForSelector('textarea[aria-label="Ask Autora"]');
      await page.waitForFunction((n) => document.querySelectorAll(".pa-surface.is-data").length === n, NAMES.length);
      await settled(page);
      for (let i = 0; i < 12 && !(await page.locator(".pa-board.is-far").count()); i++) { await page.getByRole("button", { name: "Zoom out" }).click(); await sleep(250); }
      // Nothing pointed at, nothing picked.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      if (!finger) await page.mouse.move(700, 20);
      await sleep(500);
      return page;
    };
    /** Each piece's name as it is drawn: what can be read of its handle, and whether it lies on another piece. */
    const names = (page: Page) => page.evaluate(() => {
      const pieces = [...document.querySelectorAll<HTMLElement>(".pa-surface.is-data")];
      return pieces.map((piece) => {
        const handle = piece.querySelector<HTMLElement>(".pw-handle")!, h = handle.getBoundingClientRect();
        const over = pieces.filter((other) => { const o = other.getBoundingClientRect(); return h.left < o.right - 1 && h.right > o.left + 1 && h.top < o.bottom - 1 && h.bottom > o.top + 1; });
        return {
          reads: handle.innerText.trim().replace(/\s+/g, " "), shown: Number(getComputedStyle(handle).opacity) > 0.3,
          buttons: [...handle.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0).length, over: over.length,
        };
      });
    });

    for (const finger of [false, true]) {
      const page = await far(finger);
      const who = finger ? "a finger" : "a mouse";
      await test(`for ${who}: every piece says its name and nothing else, clear of the piece above`, async () => {
        const said = await names(page);
        assert.deepEqual(said.map((n) => n.reads).sort(), [...NAMES].sort(), "the names, with no rows, no states");
        assert.ok(said.every((n) => n.shown), "each can be seen");
        assert.deepEqual(said.map((n) => n.buttons), NAMES.map(() => 0), "no buttons until a piece is pointed at");
        assert.deepEqual(said.map((n) => n.over), NAMES.map(() => 0), "none lies on another piece");
      });
      await test(`for ${who}: the piece it is on has its whole handle again`, async () => {
        const piece = page.locator(".pa-surface.is-data", { has: page.locator(".pw-handle-name", { hasText: "Helpers" }) });
        const b = (await piece.boundingBox())!;
        if (finger) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); else await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
        const close = piece.getByRole("button", { name: "Close Helpers" });
        await close.waitFor({ state: "visible" });
        await sleep(350);
        assert.ok(Number(await piece.locator(".pw-handle").evaluate((el) => getComputedStyle(el).opacity)) > 0.95, "in full");
        const c = (await close.boundingBox())!;
        assert.ok(c.width >= 24, `its button is a size to press: ${c.width}`);
        // Taller than the gap for a finger, so it lies over the piece above for as long as this one is worked on.
        const covered = await piece.locator(".pw-handle").evaluate((el) => {
          const r = el.getBoundingClientRect();
          return [r.top + 3, r.top + r.height / 2, r.bottom - 3].filter((y) => !el.contains(document.elementFromPoint(r.left + 24, y))).length;
        });
        assert.equal(covered, 0, "nothing lies over it");
      });
      await page.context().close();
    }
  } finally { await browser.close(); await app.stop(); }
  console.log(`${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
  if (failed.length) process.exit(1);
}
main().catch((error) => { console.error(error); process.exit(1); });
