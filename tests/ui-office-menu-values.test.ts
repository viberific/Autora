/**
 * Values inside the menu (docs/PANACEA-SPEC.md, S-M3; MN-3), in Pages with the real editor: Font size is a stepper, Font a list,
 * Text colour and Highlight swatches and Line spacing a choice, right in the Text and Paragraph groups. A change lands in the
 * document at once and the menu stays open; the editor's own pop-up it goes through is never seen.
 *
 * Needs the app and the Office editors built (npm run build, then node scripts/build-office.mjs); skips without a browser.
 *
 *   npx tsx tests/ui-office-menu-values.test.ts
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
  if (!fs.existsSync("dist/office/web/docs/index.html") || !fs.existsSync("dist/index.html")) { console.log("  skip  the app or the Office editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const s = await app.newSession("values", "build");
    let n = 0;
    app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
      : req.tools.length === 0 ? { text: "SKIP" }
      : n++ === 0 ? { tools: [{ name: "office_create", args: { type: "docx", name: "memo", markdown: "# Memo\n\nHello team, the launch is on Friday.\n" } }] } : { text: "Done." };
    await app.turn(s, "go", 120_000);
    app.decide = null;
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(`${app.base}/?session=${s}`);
    let frame: Frame | undefined;
    await until("the editor's frame", async () => !!(frame = page.frames().find((f) => f.url().includes("/office-app/docs/"))), 60_000);
    await frame!.waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 60_000 });
    const f = frame!;
    const style = () => f.evaluate(`JSON.stringify(document.querySelector(".ProseMirror").editor.getAttributes("docTextStyle"))`).then((t) => JSON.parse(t as string) as Record<string, unknown>);
    const menuOpen = () => f.evaluate(`!!document.querySelector("#autora-pmenu .pm-panel")`) as Promise<boolean>;
    const openText = async () => {
      // The words picked, then the menu from a right-click on them, then All commands and Text.
      await f.click(".ProseMirror p");
      await page.keyboard.press("Control+A");
      await sleep(300);
      const at = await f.evaluate(`(() => { var r = document.querySelector(".ProseMirror p").getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; })()`) as number[];
      await f.evaluate(`document.querySelector(".ProseMirror p").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: ${at[0]}, clientY: ${at[1]}, button: 2 }))`);
      await until("the menu", menuOpen, 5_000);
      for (const g of ["All commands", "Text"]) {
        await f.evaluate(`([...document.querySelectorAll("#autora-pmenu .pm-group")].reverse().find(function (b) { return b.dataset.group === ${JSON.stringify(g)}; }) || { click: function () {} }).click()`);
        await sleep(250);
      }
      await until("the Text group's controls", async () => (await f.locator('#autora-pmenu .pm-ctl[data-ctl="fontsize"]').count()) === 1, 5_000);
    };

    await test("Font size is a stepper in the menu: + makes the picked words bigger at once, and the menu stays", async () => {
      await openText();
      const before = Number((await style()).sizeHalfPoints ?? 22);
      await f.locator('#autora-pmenu .pm-ctl[data-ctl="fontsize"] button[aria-label="Bigger"]').dispatchEvent("click");
      await until("a bigger size", async () => Number((await style()).sizeHalfPoints ?? 0) > before, 5_000);
      assert.equal(await menuOpen(), true, "the menu stays open");
      // Typing a size and Enter sets it.
      const field = f.locator('#autora-pmenu .pm-ctl-in[aria-label="Font size"]');
      await field.fill("30");
      await field.press("Enter");
      await until("30pt", async () => Number((await style()).sizeHalfPoints) === 60, 5_000);
      assert.equal(await menuOpen(), true, "still open after typing a size");
    });

    await test("Font is a list in the menu, and a name picks that font", async () => {
      await f.locator('#autora-pmenu .pm-ctl[data-ctl="fontfamily"] button', { hasText: "Georgia" }).dispatchEvent("click");
      await until("Georgia", async () => JSON.stringify(await style()).includes("Georgia"), 5_000);
      assert.equal(await f.locator('#autora-pmenu .pm-ctl[data-ctl="fontfamily"] button[aria-pressed="true"]').innerText(), "Georgia");
    });

    await test("Text colour and Highlight are swatches, and the editor's own palette is never seen", async () => {
      const seen: boolean[] = [];
      const watch = setInterval(() => { void f.evaluate(`[...document.querySelectorAll(".gcp-palette, .color-palette")].some(function (p) { var r = p.getBoundingClientRect(); return r.width > 0 && getComputedStyle(p).opacity !== "0"; })`).then((v) => seen.push(v as boolean)).catch(() => undefined); }, 40);
      await f.locator('#autora-pmenu .pm-ctl[data-ctl="color"] .pm-swatch[aria-label="Red"]').dispatchEvent("click");
      await until("red words", async () => /ff0000/i.test(String((await style()).color ?? "")), 5_000);
      await f.locator('#autora-pmenu .pm-ctl[data-ctl="highlight"] .pm-swatch[aria-label="Yellow"]').dispatchEvent("click");
      await until("a yellow highlight", async () => /yellow|ffff00/i.test(String((await style()).highlight ?? "")), 5_000);
      clearInterval(watch);
      assert.ok(!seen.includes(true), "no palette was shown");
      assert.equal(await menuOpen(), true);
    });

    await test("Line spacing is a choice in Paragraph", async () => {
      await f.evaluate(`([...document.querySelectorAll("#autora-pmenu .pm-group")].reverse().find(function (b) { return b.dataset.group === "Paragraph"; }) || { click: function () {} }).click()`);
      await until("the spacing choice", async () => (await f.locator('#autora-pmenu .pm-ctl[data-ctl="spacing"] button').count()) === 6, 5_000);
      await f.locator('#autora-pmenu .pm-ctl[data-ctl="spacing"] button', { hasText: "2.0" }).dispatchEvent("click");
      await until("the choice to show", async () => (await f.locator('#autora-pmenu .pm-ctl[data-ctl="spacing"] button[aria-pressed="true"]').innerText().catch(() => "")) === "2.0", 5_000);
      const para = () => f.evaluate(`(() => { var out = []; document.querySelector(".ProseMirror").editor.state.doc.descendants(function (n) { if (n.type.name === "docParagraph") out.push(n.attrs); }); return JSON.stringify(out); })()`) as Promise<string>;
      await until("the paragraph to take the spacing", async () => /"lineSpacing":2\b/.test(await para()), 5_000).catch(async () => { throw new Error(`the paragraph's attributes: ${(await para()).slice(0, 400)}`); });
      await page.keyboard.press("Escape");
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}
main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
