/**
 * A chart, a picture and a shape on a sheet, in the real editor. A chart drawn on white is not a white block on a dark sheet: its ground, words
 * and lines go dark on the screen, a black series can still be seen, and in the light, and printed, it has the file's own colours
 * (office/patches/0017). What is picked has its own entries and quick icons in the right-click menu, and nothing of the editor's own stands
 * on it (docs/PANACEA-SPEC.md S-M2a, S-M6, S-P7; office/shim/menu-map.js). The workbook is openpyxl's, which says of both axes that they
 * are at the left: each has its own title all the same (office/patches/0018).
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-chart.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Frame } from "playwright-core";
import { sleep } from "./e2e-harness";
import { officeTests, OfficePiece, until } from "./office-piece";

const PAPER = "rgb(27, 28, 31)", WHITE = "rgb(255, 255, 255)";

await officeTests(async ({ app, browser, test }) => {
  const session = await app.newSession("Charts", "build");
  assert.equal((await app.api("PATCH", "/api/settings", { appearance: { mode: "dark" } })).status, 200);
  const res = await fetch(`${app.base}/api/panacea/${session}/import?name=sales.xlsx`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, "fixtures/chart.xlsx"))) });
  assert.ok(res.ok, await res.text());
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  await page.addInitScript("window.__name = (f) => f; window.__genofficeDebugHooks = true;");
  await page.goto(`${app.base}/?session=${session}`);
  let frame: Frame | undefined;
  await until("the editor's frame", async () => !!(frame = page.frames().find((f) => f.url().includes("/office-app/"))), 40_000);
  await frame!.waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 60_000 });
  await frame!.waitForSelector(".xlsx-chart .chart-svg", { timeout: 40_000 });
  await sleep(600);
  const sheet = new OfficePiece(session, page, frame!), f = frame!;
  /** The chart as it is drawn: its ground, its title's ink, and the colour of each line. */
  const drawn = () => f.evaluate(() => {
    const chart = document.querySelector(".xlsx-chart")!;
    return { ground: getComputedStyle(chart).backgroundColor, title: getComputedStyle(chart.querySelector("figcaption")!).color,
      lines: [...chart.querySelectorAll(".chart-svg [stroke-width='2.5'], .chart-svg path[fill='none'], .chart-svg polyline")].map((el) => getComputedStyle(el).stroke) };
  });
  const bright = (rgb: string) => (/(\d+), (\d+), (\d+)/.exec(rgb) ?? []).slice(1).reduce((n, v) => n + Number(v), 0) / 765;
  const middle = (sel: string) => f.evaluate((q) => { const r = document.querySelector(q)!.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 14 }; }, sel);

  await test("in the dark a chart drawn on white stands on the sheet's own ground, its words and a black line readable there", async () => {
    await until("the dark", async () => (await drawn()).ground === PAPER);
    const now = await drawn();
    assert.ok(bright(now.title) > 0.6, now.title);
    assert.ok(now.lines.length >= 2 && now.lines.every((c) => bright(c) > 0.3), now.lines.join(" "));
  });

  await test("an icon in black ink on a clear ground is light on a dark sheet; a photo there looks as it does", async () => {
    await sheet.choose(await sheet.cell("A8"), "Insert", "r:insert:icons");
    await until("the icons", async () => !!(await sheet.spot(".icons-grid button")), 5_000);
    await sheet.click("an icon", ".icons-grid button");
    const filters = () => f.evaluate(() => [...document.querySelectorAll<HTMLElement>(".xlsx-image")].map((el) => getComputedStyle(el).filter));
    await until("both pictures", async () => (await filters()).length === 2, 8_000);
    await until("the icon to be turned light", async () => (await filters()).join(" / ") === "none / invert(1) hue-rotate(180deg)", 4_000).catch(async () => assert.equal((await filters()).join(" / "), "none / invert(1) hue-rotate(180deg)"));
    const at = await f.evaluate(() => { const r = [...document.querySelectorAll(".xlsx-image")].at(-1)!.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await sheet.press(at);
    await sheet.menu(at);
    await sheet.entry("thing:delete");
    await until("it is gone", async () => (await filters()).length === 1);
  });

  await test("every rule a chart is drawn by can be printed: the print page takes them apart at their commas, and half of an :is(a, b) loses all after it", async () => {
    assert.deepEqual(await f.evaluate(() => {
      const things = [...document.querySelectorAll("[data-print-visual]")], bad: string[] = [];
      const kept = (part: string) => { try { return things.some((el) => el.matches(part) || el.querySelector(part)); } catch { return false; } };
      const walk = (rules: CSSRuleList) => {
        for (const rule of rules) {
          if (rule instanceof CSSStyleRule) bad.push(...rule.selectorText.split(",").map((part) => part.trim()).filter((part) => part.split("(").length !== part.split(")").length && kept(part.replace(/::?(before|after)\b/g, ""))));
          else if (rule instanceof CSSGroupingRule) walk(rule.cssRules);
        }
      };
      for (const sheet of document.styleSheets) walk(sheet.cssRules);
      return bad;
    }), []);
  });

  await test("each axis has its own title, though the file says of both that they are at the left", async () => {
    const titles = await f.evaluate(() => [...document.querySelectorAll<SVGElement>(".xlsx-chart .axis-title")].map((el) => { const r = el.getBoundingClientRect(); return { words: el.textContent, upright: r.height > r.width }; }));
    assert.deepEqual(titles.sort((a, b) => a.words!.localeCompare(b.words!)), [{ words: "Month", upright: false }, { words: "Units", upright: true }]);
  });

  await test("a chart that is picked has its own tools at hand, nothing about cells, and no button or tip of the editor's on it", async () => {
    const at = await middle(".xlsx-chart");
    await sheet.press(at);
    await until("it is picked", () => f.evaluate(() => !!document.querySelector(".shape-editable.selected .xlsx-chart")));
    await sleep(900);
    assert.deepEqual(await f.evaluate(() => [...document.querySelectorAll(".chart-edit-button, .shape-delete-button, .shape-editable[data-tip]")].filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => el.className)), []);
    await sheet.menu(at);
    const { icons } = await sheet.shown();
    assert.equal(icons[0], "r:chart design:select data", icons.join());
    assert.deepEqual(icons.filter((id) => ["bold", "fill", "autosum", "sort", "insrow"].includes(id)), []);
    await sheet.group("Chart");
    await sheet.closeMenu();
    await sheet.menu(at);
    await sheet.click("All commands", '#autora-pmenu [data-group="All commands"]');
    await until("the groups", async () => (await sheet.shown()).groups.length > 3);
    const { groups } = await sheet.shown();
    assert.equal(groups[0], "Chart");
    assert.deepEqual(groups.filter((g) => ["Text", "Cell", "Numbers", "Rows & columns", "Data", "Formula"].includes(g)), []);
    await sheet.closeMenu();
  });

  await test("a picture on the sheet is deleted from the menu, and a cell has the cell's tools again", async () => {
    const at = await middle(".xlsx-image");
    await sheet.press(at);
    await until("it is picked", () => f.evaluate(() => !!document.querySelector(".shape-editable.selected .xlsx-image")));
    await sheet.menu(at);
    assert.equal((await sheet.shown()).icons[0], "thing:delete");
    await sheet.entry("thing:delete");
    await until("it is gone", () => f.evaluate(() => !document.querySelector(".xlsx-image")));
    const b2 = await sheet.cell("B2");
    await sheet.press(b2);
    await sheet.menu(b2);
    assert.equal((await sheet.shown()).icons[0], "bold");
    await sheet.closeMenu();
  });

  await test("the grid's selection and its panes have the page's accent, not a green of their own, and take the light's when that is chosen", async () => {
    const colours = () => f.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      return { grid: css.getPropertyValue("--univer-primary-600").trim(), page: `#${css.getPropertyValue("--autora-accent-rgb").split(",").map((v) => Number(v).toString(16).padStart(2, "0")).join("")}` };
    });
    const dark = await colours();
    assert.equal(dark.grid, dark.page);
    await page.locator(".mode-switch [role=radio]").nth(1).click();
    await until("the light", async () => (await colours()).page !== dark.page);
    await until("the grid's accent with it", async () => { const now = await colours(); return now.grid === now.page; });
  });

  await test("in the light it has the file's own colours", async () => {
    assert.equal((await app.api("PATCH", "/api/settings", { appearance: { mode: "light" } })).status, 200);
    await page.reload();
    await until("the frame again", async () => !!(frame = page.frames().find((x) => x.url().includes("/office-app/"))), 40_000);
    await frame!.waitForSelector(".xlsx-chart .chart-svg", { timeout: 40_000 });
    const { ground, lines } = await frame!.evaluate(() => { const c = document.querySelector(".xlsx-chart")!; return { ground: getComputedStyle(c).backgroundColor, lines: [...c.querySelectorAll(".chart-svg path[fill='none'], .chart-svg polyline")].map((el) => getComputedStyle(el).stroke) }; });
    assert.equal(ground, WHITE);
    assert.ok(lines.includes("rgb(0, 0, 0)"), lines.join(" "));
  });
});
