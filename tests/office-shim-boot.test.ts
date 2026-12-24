/**
 * The office shims go into the head of the editor's page (office/vite/editor.mjs), so they run before there is a body. Anything one of
 * them does to the body as it loads throws, and since each is one function the throw takes the rest of it along: window.desktop is never
 * set, the editor opens as an empty dark screen, and nothing says why. So the document editor's page is put together here the way the
 * build does, and its API has to be there, on a phone (?phone=1) too, which is where it once broke (the zoom pill, 2026-11-30).
 *
 * No build and no app needed: it reads office/shim/ and drives a page with a browser. Skips without a browser.
 *
 *   npx tsx tests/office-shim-boot.test.ts */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { CHROME } from "./chrome";
import { appShim, SHIMS } from "./office-shims";

if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); process.exit(0); }

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** The editor's page as it stands once it has drawn: a sheet of paper, and its (hidden) status bar with the zoom, which it hears on input. */
const PAGE = `<div id="root"><div class="editor-scroll"><div class="pages"><div class="doc-page" style="width:794px;height:1123px;background:#fff">
  <div class="ProseMirror" contenteditable="true"><p>The launch is on Friday.</p></div></div></div></div></div>
  <footer class="status-bar"><input class="zoom-slider" type="range" min="10" max="500" step="10" value="100"></footer>
  <script>window.__zooms = []; document.querySelector(".zoom-slider").addEventListener("input", (e) => window.__zooms.push(Number(e.target.value)));
    window.__menu = []; window.desktop && window.desktop.onMenuCommand && window.desktop.onMenuCommand((c) => window.__menu.push(c));</script>`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shim-boot-"));
const file = path.join(dir, "docs.html");
fs.writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8">${SHIMS}${appShim("docs")}</head><body>${PAGE}</body></html>`);

const browser: Browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const open = async (phone: boolean): Promise<{ page: Page; errors: string[] }> => {
  const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`file://${file}${phone ? "?phone=1" : ""}`);
  await page.waitForTimeout(300);
  return { page, errors };
};
type Win = Window & { desktop?: unknown; projectApi?: unknown; __zooms: number[]; __menu: string[] };
try {
  /* Only the document editor is put together here: Sheets and Slides also need the preload that scripts/build-office.mjs makes over its
     stand-in for electron, which cannot be made from the shims alone. */
  for (const phone of [false, true]) {
    await test(`the shims in the head${phone ? ", on a phone" : ""}: nothing throws, and the editor has its API`, async () => {
      const { page, errors } = await open(phone);
      const state = await page.evaluate(() => ({ desktop: typeof (window as unknown as Win).desktop, projectApi: typeof (window as unknown as Win).projectApi }));
      await page.close();
      assert.deepEqual(errors, []);
      assert.deepEqual(state, { desktop: "object", projectApi: "object" });
    });
  }

  /** A finger moves the page. */
  const move = (page: Page) => page.evaluate(() => { document.querySelector(".editor-scroll")!.dispatchEvent(new Event("touchmove", { bubbles: true })); });

  await test("a phone gets a zoom pill while a finger moves the page, inside the screen and named for a screen reader; a desktop does not", async () => {
    const { page: phone } = await open(true);
    await phone.waitForSelector("#autora-docs-zoom", { state: "attached", timeout: 4000 });
    assert.ok(!(await phone.isVisible("#autora-docs-zoom")), "nothing stands over the words at rest");
    await move(phone);
    await phone.waitForSelector("#autora-docs-zoom", { timeout: 2000 });
    const pill = await phone.evaluate(() => {
      const el = document.getElementById("autora-docs-zoom")!, r = el.getBoundingClientRect();
      return { names: [...el.querySelectorAll("button")].map((b) => b.getAttribute("aria-label")), figure: el.querySelector(".z-fit")?.textContent, inside: r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth };
    });
    await phone.waitForSelector("#autora-docs-zoom", { state: "hidden", timeout: 5000 });
    await phone.close();
    assert.deepEqual(pill, { names: ["Zoom out", "Fit the page to the screen", "Zoom in"], figure: "100%", inside: true });
    const { page: desktop } = await open(false);
    const there = await desktop.evaluate(() => !!document.getElementById("autora-docs-zoom"));
    await desktop.close();
    assert.equal(there, false);
  });

  /* The editor measures its blocks and divides by the zoom it knows: a zoom set behind its back broke the text into pages at random. */
  await test("the pill moves the editor's own zoom, and its figure says what that is; Fit asks the editor to fit the page's width; no CSS zoom is set", async () => {
    const { page } = await open(true);
    await move(page);
    await page.click("#autora-docs-zoom button[aria-label='Zoom in']");
    await page.waitForFunction(() => document.querySelector("#autora-docs-zoom .z-fit")?.textContent === "110%", null, { timeout: 2000 });
    await page.click("#autora-docs-zoom button[aria-label='Zoom out']");
    await page.click("#autora-docs-zoom button[aria-label='Zoom out']");
    await page.click("#autora-docs-zoom .z-fit");
    const after = await page.evaluate(() => ({ heard: (window as unknown as Win).__zooms, asked: (window as unknown as Win).__menu, css: [...document.querySelectorAll<HTMLElement>("*")].filter((el) => el.style.zoom).length }));
    await page.close();
    assert.deepEqual(after, { heard: [110, 100, 90], asked: ["zoom-page-width"], css: 0 });
  });

  console.log(`\n  ${passed} passed`);
} finally {
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
