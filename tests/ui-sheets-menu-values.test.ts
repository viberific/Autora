/**
 * Values inside the menu in Sheets (docs/PANACEA-SPEC.md, S-M3; MN-3), with the real editor: Font is a list and Font size a
 * stepper and Text colour swatches under Text, Fill colour swatches under Cell. A change goes through the editor's own control (so its
 * undo sees it) and the menu stays open; the editor's palette is never seen. The piece is the grid to its edges, with no strip
 * of the editor's own AI panel left beside it (S-W1).
 *
 * Needs the app and the Office editors built (npm run build, then node scripts/build-office.mjs); skips without a browser.
 *
 *   npx tsx tests/ui-sheets-menu-values.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
async function until(what: string, ok: () => Promise<boolean>, ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await ok()) return; await sleep(200); }
  throw new Error(`timed out waiting for ${what}`);
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/office/web/sheets/index.html") || !fs.existsSync("dist/index.html")) { console.log("  skip  the app or the Office editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const s = await app.newSession("sheet values", "build");
    let n = 0;
    app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
      : req.tools.length === 0 ? { text: "SKIP" }
      : n++ === 0 ? { tools: [{ name: "office_create", args: { type: "xlsx", name: "budget", rows: [["Item", "Qty"], ["Widget", 3]] } }] } : { text: "Done." };
    await app.turn(s, "go", 120_000);
    app.decide = null;
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(`${app.base}/?session=${s}`);
    let frame: Frame | undefined;
    await until("the editor's frame", async () => !!(frame = page.frames().find((x) => x.url().includes("/office-app/sheets/"))), 60_000);
    const f = frame!;
    await f.waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 120_000 });
    await f.waitForSelector("input[aria-label='Font size']:not(.pm-ctl-in)", { state: "attached", timeout: 60_000 });
    const menuOpen = () => f.evaluate(`!!document.querySelector("#autora-pmenu .pm-panel")`) as Promise<boolean>;
    // What the editor's own Font size field says of the picked cell.
    const size = () => f.evaluate(`Number(document.querySelector("input[aria-label='Font size']:not(.pm-ctl-in)").value)`) as Promise<number>;
    const openGroup = async (group: string) => {
      if (!(await menuOpen())) {
        await f.evaluate(`(() => {
          var c = document.querySelector("#univer-container canvas, [data-u-comp] canvas, #univer-container");
          var r = c.getBoundingClientRect();
          c.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: r.left + 120, clientY: r.top + 40, button: 2 }));
        })()`);
        await until("the menu", menuOpen, 5_000);
      }
      for (const g of ["All commands", group]) {
        await f.evaluate(`([...document.querySelectorAll("#autora-pmenu .pm-group")].reverse().find(function (b) { return b.dataset.group === ${JSON.stringify(g)}; }) || { click: function () {} }).click()`);
        await sleep(250);
      }
    };

    await test("the piece is the grid, to every edge: no strip is left where the editor's own AI panel was (S-W1)", async () => {
      const at = (await f.evaluate(`(() => { const r = document.querySelector("canvas[id^='univer-sheet-main-canvas']").getBoundingClientRect(); return { left: r.left, top: r.top, right: innerWidth - r.right }; })()`)) as { left: number; top: number; right: number };
      assert.ok(Math.abs(at.left) < 2 && Math.abs(at.top) < 2 && Math.abs(at.right) < 2, `the grid stands off the piece's edges: ${JSON.stringify(at)}`);
    });

    await test("Font size is a stepper under Text: + makes the picked cell's text bigger, and the menu stays", async () => {
      await openGroup("Text");
      await until("the Text group's controls", async () => (await f.locator('#autora-pmenu .pm-ctl[data-ctl="fontsize"]').count()) === 1, 5_000);
      assert.equal(await f.locator('#autora-pmenu .pm-ctl[data-ctl="fontfamily"]').count(), 1, "Font is a list there too");
      const before = await size();
      await f.locator('#autora-pmenu .pm-ctl[data-ctl="fontsize"] button[aria-label="Bigger"]').dispatchEvent("click");
      await until(`a size above ${before}`, async () => (await size()) > before, 5_000);
      assert.equal(await menuOpen(), true, "the menu stays open");
    });

    await test("Font is a list, and a name sets the cell's font", async () => {
      await f.locator('#autora-pmenu .pm-ctl[data-ctl="fontfamily"] button', { hasText: "Georgia" }).dispatchEvent("click");
      await until("Georgia", async () => (await f.evaluate(`document.querySelector("input[aria-label='Font family']:not(.pm-ctl-in)").value`)) === "Georgia", 5_000);
      assert.equal(await f.locator('#autora-pmenu .pm-ctl[data-ctl="fontfamily"] button[aria-pressed="true"]').innerText(), "Georgia");
    });

    await test("Text colour (under Text) and Fill colour (under Cell) are swatches, and the editor's palette is never seen", async () => {
      const seen: string[] = [];
      // What a palette that was seen was, so a failure names it.
      const watch = setInterval(() => { void f.evaluate(`[...document.querySelectorAll(".gcp-palette")].filter(function (p) { var r = p.getBoundingClientRect(); return r.width > 0 && getComputedStyle(p).opacity !== "0"; }).map(function (p) { return p.className + " in " + (p.parentElement && p.parentElement.className) + (document.documentElement.classList.contains("autora-quiet") ? " (quiet)" : "") + (document.getElementById("autora-pmenu") ? " (menu open)" : ""); }).join("; ")`).then((v) => { if (v) seen.push(v as string); }).catch(() => undefined); }, 40);
      // The split button's own swatch shows the colour it last put down.
      const shown = (label: string) => f.evaluate(`getComputedStyle(document.querySelector("button.color-tool[aria-label='${label}'] i")).backgroundColor`) as Promise<string>;
      await f.locator('#autora-pmenu .pm-ctl[data-ctl="color"] .pm-swatch[aria-label="Red"]').dispatchEvent("click");
      await until("red text", async () => (await shown("Font color")) === "rgb(255, 0, 0)", 5_000);
      await openGroup("Cell");
      await until("the Cell group's swatches", async () => (await f.locator('#autora-pmenu .pm-ctl[data-ctl="fill"] .pm-swatch').count()) > 3, 5_000);
      await f.locator('#autora-pmenu .pm-ctl[data-ctl="fill"] .pm-swatch[aria-label="Yellow"]').dispatchEvent("click");
      await until("a yellow fill", async () => (await shown("Fill color")) === "rgb(255, 255, 0)", 5_000);
      clearInterval(watch);
      assert.equal(seen.length, 0, `no palette was shown: ${seen[0] ?? ""}`);
      assert.equal(await menuOpen(), true);
      await page.keyboard.press("Escape");
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}
main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
