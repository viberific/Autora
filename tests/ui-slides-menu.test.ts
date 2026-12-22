/**
 * Slides' right-click menu (docs/PANACEA-ASSESSMENT.md SL-1, SL-5; office/shim/rail.js, office/patches/0005): in the real
 * editor, a right-click on the slide gives the same menu as Documents and Sheets, and not the slide editor's own: the
 * launcher with the caret in it, ten quick icons in two rows of five (New slide, Layout, Present and Save among them), and
 * All commands holding a deck's own groups, File among them with Rename and Close (a deck has no bar on a desktop). The
 * slide list keeps the editor's own menu. Escape puts it away. Slide's Duplicate and Delete slide, Insert's named entries and
 * File's Print… (SL-2, DO-6) are pressed for real.
 *
 * Needs the app and the Office editors built (npm run build, then node scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-slides-menu.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const guard = (req: { system: string }) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : null);
async function until(what: string, fn: () => Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(200); }
  throw new Error(`timed out waiting for ${what}`);
}
const editorOf = (page: Page): Frame | undefined => page.frames().find((f) => f !== page.mainFrame() && f.url().includes("/office-app/"));
const spec = (title: string) => ({ title, type: "cover", background: "#0E1A2B", elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 120, fill: "#1F3A5F", paragraphs: [{ align: "left", runs: [{ text: title, sizePt: 40, color: "#FFFFFF" }] }] }] });
const DECK = { name: "office_create", args: { type: "pptx", name: "pitch", spec: { pages: [spec("Hello"), spec("Second")] } } };

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/office/web/slides/index.html")) { console.log("  skip  the Office editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const s = await app.newSession("slides", "build");
    let n = 0;
    app.decide = (req) => guard(req) ?? (n++ === 0 ? { tools: [DECK] } : { text: "Done." });
    await app.turn(s, "go", 120_000);
    app.decide = null;
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".office-window");
    await until("the editor's frame", async () => !!editorOf(page), 40_000);
    const frame = editorOf(page)!;
    await frame.waitForSelector("#autora-rail", { state: "attached", timeout: 40_000 });
    await until("the editor to read its ribbon", async () => (await frame.evaluate(() => document.documentElement.getAttribute("data-rail-scanned"))) === "1", 60_000);
    await frame.waitForSelector(".stage-wrap", { timeout: 40_000 });
    // A point on the slide, on the page: the frame sits in a scaled workspace, so a point inside it is scaled to the page's.
    const at = async (fx: number, fy: number) => {
      const f = (await page.locator("iframe").first().boundingBox())!;
      const st = (await frame.evaluate(`(() => { const r = document.querySelector(".stage-wrap").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`)) as { x: number; y: number; w: number; h: number };
      const k = f.width / ((await frame.evaluate("window.innerWidth")) as number);
      return { x: f.x + (st.x + st.w * fx) * k, y: f.y + (st.y + st.h * fy) * k };
    };
    const menuOpen = () => frame.evaluate(() => !!document.querySelector("#autora-pmenu .pm-panel"));
    const groupsAt = (depth: number) => frame.evaluate((d) => [...document.querySelectorAll(`#autora-pmenu .pm-panel[data-depth="${d}"] .pm-group`)].map((b) => (b as HTMLElement).dataset.group), depth);
    const rightClick = async (fx = 0.8, fy = 0.7) => {
      const p = await at(fx, fy);
      await page.mouse.click(p.x, p.y, { button: "right" });
      await until("the menu", menuOpen, 5_000);
    };

    await test("the piece is the slide: no strip down its side and no empty bands, and beside the slide a right-click opens the menu too (S-W1, S-M1)", async () => {
      const box = (sel: string) => frame.evaluate((q) => { const r = document.querySelector(q)!.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);
      const inner = (await frame.evaluate("({ w: innerWidth, h: innerHeight })")) as { w: number; h: number };
      const stage = await box(".stage-wrap"), slide = await box(".stage-wrap canvas");
      assert.ok(inner.w - (stage.x + stage.w) < 4, `the stage reaches the piece's edge (${Math.round(stage.x + stage.w)} of ${inner.w})`);
      assert.ok(slide.h > stage.h * 0.75 && slide.w > stage.w * 0.75, `the slide fills its stage: ${Math.round(slide.w)}x${Math.round(slide.h)} in ${Math.round(stage.w)}x${Math.round(stage.h)}`);
      await rightClick(0.995, 0.5);
      await page.keyboard.press("Escape");
      await until("the menu to go", async () => !(await menuOpen()));
    });

    await test("a right-click on the slide gives the Documents menu, not the slide editor's own", async () => {
      await rightClick();
      assert.equal(await frame.evaluate(() => document.activeElement?.className), "pm-launch-in", "the caret waits in the launcher");
      const shape = await frame.evaluate(() => ({
        slots: document.querySelectorAll("#autora-pmenu .pm-icons button").length,
        cols: getComputedStyle(document.querySelector("#autora-pmenu .pm-icons")!).gridTemplateColumns.split(" ").length,
      }));
      assert.equal(shape.cols, 5, "five across");
      // Nothing is picked here, so the text tools are dim and the later defaults take their slots: still two full rows.
      assert.ok(shape.slots >= 8 && shape.slots <= 10, `two rows of quick icons (${shape.slots})`);
      assert.deepEqual(await groupsAt(0), ["All commands", "Autora"]);
      await page.screenshot({ path: "test-results/slides-menu.png" }).catch(() => undefined);
    });

    await test("the quick icons hold a deck's own: New slide, Layout, Present, and Save", async () => {
      const ids = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-icons button")].map((b) => b.getAttribute("data-entry")));
      for (const id of ["newslide", "layoutpick", "present", "@save"]) assert.ok(ids.includes(id), `${id} is one of them: ${ids.join(", ")}`);
    });

    await test("All commands holds a deck's groups, File among them with Rename and Close (answer 10, SL-3)", async () => {
      await frame.evaluate(() => (document.querySelector('#autora-pmenu .pm-panel[data-depth="0"] .pm-group[data-group="All commands"]') as HTMLElement).click());
      await until("the groups", async () => (await groupsAt(1)).length > 0, 3_000);
      const groups = await groupsAt(1);
      for (const g of ["Slide", "Text", "Present", "Edit", "File"]) assert.ok(groups.includes(g), `${g} is there: ${groups.join(", ")}`);
      await frame.evaluate(() => (document.querySelector('#autora-pmenu .pm-panel[data-depth="1"] .pm-group[data-group="File"]') as HTMLElement).click());
      await until("File's entries", async () => (await frame.locator('#autora-pmenu .pm-panel[data-depth="2"] [data-entry]').count()) > 0, 3_000);
      const file = await frame.evaluate(() => [...document.querySelectorAll('#autora-pmenu .pm-panel[data-depth="2"] [data-entry]')].map((b) => b.getAttribute("data-entry")));
      for (const id of ["@save", "@new", "@load", "@download", "@pdf"]) assert.ok(file.includes(id), `${id} in File: ${file.join(", ")}`);
      assert.ok(file.includes("@rename") && file.includes("@close"), `a deck has no bar on a desktop, so Rename and Close are in File: ${file.join(", ")}`);
      // DO-6: what the editor's hidden File tab held beyond the piece's own (Print, Export as images) is here, not lost.
      for (const id of ["print", "images"]) assert.ok(file.includes(id), `${id} in File: ${file.join(", ")}`);
    });

    const entriesOf = async (group: string) => {
      await frame.evaluate((g) => (document.querySelector(`#autora-pmenu .pm-panel[data-depth="1"] .pm-group[data-group="${g}"]`) as HTMLElement).click(), group);
      await sleep(400);
      return frame.evaluate(() => [...document.querySelectorAll('#autora-pmenu .pm-panel[data-depth="2"] [data-entry]')].map((b) => b.getAttribute("data-entry")));
    };

    await test("Insert names Picture, Shape, Table and Chart, and Slide names Duplicate and Delete slide (SL-2)", async () => {
      const ins = await entriesOf("Insert");
      for (const id of ["picture", "shape", "table", "chart"]) assert.ok(ins.includes(id), `${id} in Insert: ${ins.join(", ")}`);
      const slide = await entriesOf("Slide");
      for (const id of ["newslide", "dupslide", "delslide"]) assert.ok(slide.includes(id), `${id} in Slide: ${slide.join(", ")}`);
    });

    await test("Duplicate slide makes one more slide, pressed in the slide list's own menu, which is never seen", async () => {
      const count = () => frame.evaluate(() => document.querySelectorAll(".thumb").length);
      const before = await count();
      await frame.evaluate(() => (document.querySelector('#autora-pmenu .pm-panel[data-depth="2"] [data-entry="dupslide"]') as HTMLElement).click());
      await until("a slide more", async () => (await count()) === before + 1, 10_000);
      assert.equal(await frame.evaluate(() => !!document.querySelector(".ctx-menu")), false, "the slide list's menu is put away");
    });

    const press = async (group: string, id: string) => {
      if (!(await menuOpen())) await rightClick();
      await frame.evaluate(() => (document.querySelector('#autora-pmenu .pm-panel[data-depth="0"] .pm-group[data-group="All commands"]') as HTMLElement).click());
      await sleep(300);
      await entriesOf(group);
      await frame.evaluate((e) => (document.querySelector(`#autora-pmenu .pm-panel[data-depth="2"] [data-entry="${e}"]`) as HTMLElement).click(), id);
    };

    await test("Delete slide takes the slide away", async () => {
      const count = () => frame.evaluate(() => document.querySelectorAll(".thumb").length);
      const before = await count();
      await press("Slide", "delslide");
      await until("a slide fewer", async () => (await count()) === before - 1, 10_000);
    });

    await test("File's Print… opens the slide editor's own Print dialog, which stays (DO-6)", async () => {
      await press("File", "print");
      await until("the Print dialog", () => frame.evaluate(() => !!document.querySelector(".print-dialog")), 10_000);
      assert.equal(await frame.evaluate(() => !!document.querySelector(".file-menu")), false, "the File tab's list is put away");
      await frame.evaluate(() => (document.querySelector(".modal-backdrop") as HTMLElement).click());
      await until("the dialog to go", async () => !(await frame.evaluate(() => !!document.querySelector(".print-dialog"))), 5_000);
    });

    await test("Escape puts it away", async () => {
      if (!(await menuOpen())) await rightClick();
      await frame.locator(".pm-launch-in").press("Escape");
      await until("the menu to go", async () => !(await menuOpen()), 3_000);
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
