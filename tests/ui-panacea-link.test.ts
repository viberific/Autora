/**
 * Linking two pieces from the node, by the one table of what accepts what (src/lib/panacea/accepts.ts, S-L1, S-L6), in a
 * real browser: a spreadsheet's node is there although a sheet sends no copy, a line dragged from it lights the document
 * (a live pair) and letting go there joins them, so the sheet's table shows in the document and follows it (S-L2); the
 * node's list offers the same as "Show live in".
 *
 * Needs the app and the Office editors built; skips without them.
 *
 *   npx tsx tests/ui-panacea-link.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Locator, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { groupRow } from "./ui-menu-groups";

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

async function main() {
  if (!CHROME || !fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  no build (npm run build)"); return; }
  if (!fs.existsSync("dist/office/web/docs/index.html")) { console.log("  skip  the Office editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const s = await app.newSession("link", "build");
    let n = 0;
    app.decide = (req) => guard(req) ?? (n++ === 0 ? { tools: [
      { name: "office_create", args: { type: "xlsx", name: "budget", csv: "Item,Cost\nPaper,12\nInk,30\n", header: true } },
      { name: "office_create", args: { type: "docx", name: "report", markdown: "# Report\n\nThe costs are below.\n" } },
    ] } : { text: "Done." });
    await app.turn(s, "make a budget and a report", 180_000);
    app.decide = null;

    const page: Page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    await page.goto(`${app.base}/?session=${s}`);
    const sheet = page.locator('.pw-engine[data-work="engine:sheets"]');
    const doc = page.locator('.pw-engine[data-work="engine:pages"]');
    await until("both windows", async () => (await sheet.count()) === 1 && (await doc.count()) === 1, 60_000);
    await sleep(2500);
    // Both in view: the dock's Show all work frames them.
    await page.getByRole("button", { name: "Show all work" }).first().click();
    await sleep(2500);
    const joins = async () => ((await (await fetch(`${app.base}/api/panacea/${s}/doc`)).json()) as { doc: { joins?: Array<{ from: string; to: string }> } }).doc.joins ?? [];

    await test("a sheet has a node although it sends no copy, and dragging it onto the document joins them live (S-L1, S-L2)", async () => {
      await sheet.hover();
      const dot = sheet.locator(".pa-side-dot.is-right");
      await dot.waitFor({ state: "attached", timeout: 5000 });
      assert.match(await dot.getAttribute("aria-label") ?? "", /live in another window/);
      const a = (await dot.boundingBox())!;
      const b = (await doc.boundingBox())!;
      // Up from the piece to its handle, as a hand goes: the handle stays while the pointer crosses the gap to it.
      const sb = (await sheet.boundingBox())!;
      await page.mouse.move(a.x + a.width / 2, sb.y + 30);
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 8 });
      await page.mouse.down();
      await page.mouse.move(a.x + 40, a.y + 40, { steps: 4 });
      // Its top right: the chat may sit over its lower left.
      await page.mouse.move(b.x + b.width * 0.8, b.y + 40, { steps: 12 });
      assert.equal(await doc.getAttribute("data-link"), "over", "the document lights as the line comes over it");
      await page.mouse.up();
      await until("the join", async () => (await joins()).some((j) => j.from === "engine:sheets" && j.to === "engine:pages"), 10_000);
      await until("the line between them", async () => (await page.locator(".pa-joins line, .pa-joins path, .pa-joins polygon").count()) > 0, 10_000);
    });

    /** Where a piece is pressed twice, for what was linked into it: the camera goes to `to`, which then fills more of the room. */
    const goesTo = async (pg: Page, from: Locator, inFrame: string, to: Locator) => {
      const frame = (await (await from.locator("iframe").first().elementHandle())!.contentFrame())!;
      const wide = async () => (await to.boundingBox())!.width;
      const spot = frame.locator(inFrame).first();
      await spot.waitFor({ timeout: 30_000 });
      const before = await wide();
      await spot.dblclick({ position: { x: 12, y: 8 } });
      await until("the camera at the source", async () => (await wide()) > before * 1.3, 8_000);
    };
    await test("a double-click on the linked table goes to the sheet it comes from (S-L3)", async () => {
      await goesTo(page, doc, ".ProseMirror table", sheet);
      await page.getByRole("button", { name: "Show all work" }).first().click();
      await sleep(1500);
    });

    await test("the node's list offers the document under Show live in; picking it again is the same join, not a second (S-L1a)", async () => {
      const dot = sheet.locator(".pa-side-dot.is-right");
      const a = (await dot.boundingBox())!, sb = (await sheet.boundingBox())!;
      await page.mouse.move(a.x + a.width / 2, sb.y + 30);
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 8 });
      await page.mouse.down();
      await page.mouse.up();
      const menu = page.getByRole("menu", { name: "Link to" });
      await menu.waitFor({ timeout: 5000 });
      assert.match(await menu.innerText(), /Show live in/i);
      await menu.getByRole("menuitem").first().click();
      await sleep(800);
      assert.equal((await joins()).length, 1);
    });
    await page.close();

    /* Link to…, from the piece's own menu (S-L1a, LK-2): link mode lights the document, dims nothing else here, names it in a
       row for the keyboard and a phone; Escape leaves; a click on the lit document (its editor's frame included) links. */
    const s2 = await app.newSession("link mode", "build");
    let m = 0;
    app.decide = (req) => guard(req) ?? (m++ === 0 ? { tools: [
      { name: "office_create", args: { type: "xlsx", name: "costs", csv: "Item,Cost\nTape,3\n", header: true } },
      { name: "office_create", args: { type: "docx", name: "notes", markdown: "# Notes\n\nSee the costs.\n" } },
    ] } : { text: "Done." });
    await app.turn(s2, "make costs and notes", 180_000);
    app.decide = null;
    const p2: Page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    await p2.goto(`${app.base}/?session=${s2}`);
    const sheet2 = p2.locator('.pw-engine[data-work="engine:sheets"]');
    const doc2 = p2.locator('.pw-engine[data-work="engine:pages"]');
    await until("both windows", async () => (await sheet2.count()) === 1 && (await doc2.count()) === 1, 60_000);
    await sleep(2500);
    await p2.getByRole("button", { name: "Show all work" }).first().click();
    await sleep(2500);
    const joins2 = async () => ((await (await fetch(`${app.base}/api/panacea/${s2}/doc`)).json()) as { doc: { joins?: Array<{ from: string; to: string }> } }).doc.joins ?? [];
    /** The sheet's menu, opened from its handle, then File, then Link to…. */
    const linkTo = async () => {
      const frame = await (await sheet2.locator("iframe").first().elementHandle())!.contentFrame();
      assert.ok(frame, "the sheet's editor");
      const sb = (await sheet2.boundingBox())!;
      await p2.mouse.move(sb.x + 60, sb.y + 30);
      const name = sheet2.locator(".pw-handle-name");
      const nb = (await name.boundingBox())!;
      await p2.mouse.move(nb.x + nb.width / 2, nb.y + nb.height / 2, { steps: 8 });
      await p2.mouse.click(nb.x + nb.width / 2, nb.y + nb.height / 2, { button: "right" });
      await frame!.waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 10_000 });
      const press = (sel: string) => frame!.locator(sel).first().dispatchEvent("click");
      if (!(await frame!.locator("#autora-pmenu .pm-panel[data-depth='0'] .pm-group[data-group='File']").count())) {
        await press("#autora-pmenu .pm-group[data-group='All commands']");
        await frame!.waitForSelector("#autora-pmenu .pm-panel[data-depth='1']", { timeout: 5_000 });
      }
      await press("#autora-pmenu .pm-group[data-group='File']");
      await frame!.waitForSelector("#autora-pmenu [data-entry='@linkto']", { timeout: 5_000 });
      await sleep(300);
      await press("#autora-pmenu [data-entry='@linkto']");
      await p2.getByRole("toolbar", { name: /^Link .* to$/ }).waitFor({ timeout: 5000 });
    };

    await test("Link to… in the sheet's File menu starts link mode: the document lit, named in a row, and Escape leaves (S-L1a)", async () => {
      await linkTo();
      assert.equal(await doc2.getAttribute("data-link"), "takes", "the document is lit");
      const row = p2.getByRole("toolbar", { name: /^Link .* to$/ });
      assert.match(await row.innerText(), /notes/i, "the document is named in the row");
      await p2.keyboard.press("Escape");
      await until("link mode to end", async () => (await row.count()) === 0, 5000);
      assert.equal(await doc2.getAttribute("data-link"), null);
      assert.equal((await joins2()).length, 0, "nothing was linked");
    });

    await test("in link mode a click on the lit document, over its editor's frame, joins the sheet into it (S-L1a, S-L2)", async () => {
      await linkTo();
      const b = (await doc2.boundingBox())!;
      await p2.mouse.click(b.x + b.width * 0.8, b.y + 60);
      await until("the join", async () => (await joins2()).some((j) => j.from === "engine:sheets" && j.to === "engine:pages"), 10_000);
      assert.equal(await p2.getByRole("toolbar", { name: /^Link .* to$/ }).count(), 0, "link mode ended");
    });
    await p2.close();

    /* A sheet into a presentation (Q13's first pair, now live): its table goes on a slide of its own at the end of the deck,
       and a change to the sheet is on that slide a moment later. */
    const s3 = await app.newSession("link deck", "build");
    let k = 0;
    app.decide = (req) => guard(req) ?? (k++ === 0 ? { tools: [
      { name: "office_create", args: { type: "xlsx", name: "prices", csv: "Fruit,Price\nApple,2\n", header: true } },
      { name: "office_create", args: { type: "pptx", name: "pitch", ops: [] } },
    ] } : { text: "Done." });
    await app.turn(s3, "make prices and a pitch", 180_000);
    app.decide = null;
    const p3: Page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    await p3.goto(`${app.base}/?session=${s3}`);
    const sheet3 = p3.locator('.pw-engine[data-work="engine:sheets"]');
    const deck3 = p3.locator('.pw-engine[data-work="engine:slides"]');
    await until("both windows", async () => (await sheet3.count()) === 1 && (await deck3.count()) === 1, 60_000);
    await sleep(2500);
    await p3.getByRole("button", { name: "Show all work" }).first().click();
    await sleep(2500);
    /** Every word the deck's editor has in its page (the slides themselves are drawn on a canvas; the count is in words). */
    const deckText = async () => {
      const frame = await (await deck3.locator("iframe").first().elementHandle())?.contentFrame();
      return frame ? await frame.evaluate(`[...document.querySelectorAll("*")].filter((e) => e.children.length === 0 && !["SCRIPT", "STYLE"].includes(e.tagName)).map((e) => e.textContent).join("\\n")`) as string : "";
    };
    /** The table on the deck's linked slide, as the file the window holds has it. */
    const slideWords = async () => {
      const bytes = Buffer.from(await (await fetch(`${app.base}/api/officedesk/${s3}/data?kind=pptx`)).arrayBuffer());
      const { unzipSync, strFromU8 } = await import("fflate");
      const files = unzipSync(new Uint8Array(bytes));
      return Object.entries(files).filter(([k]) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).map(([, v]) => strFromU8(v)).filter((x) => /autora-join:/.test(x))
        .map((x) => [...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(" ")).join(" | ");
    };

    await test("a sheet linked into a presentation puts its table on a slide of its own, and the slide follows the sheet (S-L2)", async () => {
      const dot = sheet3.locator(".pa-side-dot.is-right");
      const sb = (await sheet3.boundingBox())!;
      await p3.mouse.move(sb.x + 60, sb.y + 30);
      const a = (await dot.boundingBox())!;
      await p3.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 8 });
      await p3.mouse.down();
      await p3.mouse.move(a.x + 40, a.y + 40, { steps: 4 });
      const b = (await deck3.boundingBox())!;
      await p3.mouse.move(b.x + b.width * 0.8, b.y + 40, { steps: 12 });
      assert.equal(await deck3.getAttribute("data-link"), "over", "the deck lights: the table holds sheet > slides live");
      await p3.mouse.up();
      await until("the table on the deck's new slide", async () => /Apple 2/.test(await slideWords()), 30_000);
      await until("the open deck to show its second slide", async () => /Slide \d+ (\/|of) 2/.test(await deckText()), 30_000);
      // The sheet changes (the agent writes a cell): the slide follows.
      let e = 0;
      app.decide = (req) => guard(req) ?? (e++ === 0 ? { tools: [{ name: "office_edit", args: { file: "prices.xlsx", cells: [{ cell: "B2", value: 3 }] } }] } : { text: "Done." });
      await app.turn(s3, "apples cost 3 now", 120_000);
      app.decide = null;
      await until("the slide to follow the sheet", async () => /Apple 3/.test(await slideWords()), 30_000);
      assert.match(await deckText(), /Slide \d+ (\/|of) 2/, "still two slides: the same one rewritten");
    });
    await p3.close();

    /* A document's words onto a slide (LK-3): the Documents window's dots (there while Presentations is open), dragged onto the
       deck, put its first paragraphs on a slide of their own. */
    const s4 = await app.newSession("link words", "build");
    let w = 0;
    app.decide = (req) => guard(req) ?? (w++ === 0 ? { tools: [
      { name: "office_create", args: { type: "docx", name: "plan", markdown: "# Plan\n\nWe ship on Friday.\n" } },
      { name: "office_create", args: { type: "pptx", name: "talk", ops: [] } },
    ] } : { text: "Done." });
    await app.turn(s4, "make a plan and a talk", 180_000);
    app.decide = null;
    const p4: Page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    await p4.goto(`${app.base}/?session=${s4}`);
    const doc4 = p4.locator('.pw-engine[data-work="engine:pages"]');
    const deck4 = p4.locator('.pw-engine[data-work="engine:slides"]');
    await until("both windows", async () => (await doc4.count()) === 1 && (await deck4.count()) === 1, 60_000);
    await sleep(2500);
    await p4.getByRole("button", { name: "Show all work" }).first().click();
    await sleep(2500);
    const linkedSlide = async () => {
      const bytes = Buffer.from(await (await fetch(`${app.base}/api/officedesk/${s4}/data?kind=pptx`)).arrayBuffer());
      const { unzipSync, strFromU8 } = await import("fflate");
      const files = unzipSync(new Uint8Array(bytes));
      return Object.entries(files).filter(([k]) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).map(([, v]) => strFromU8(v)).filter((x) => /autora-join:engine:pages/.test(x))
        .map((x) => [...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(" ")).join(" | ");
    };

    await test("a document linked into a presentation puts its first paragraphs on a slide of their own (S-L2, LK-3)", async () => {
      const db = (await doc4.boundingBox())!;
      await p4.mouse.move(db.x + 60, db.y + 30);
      const dot = doc4.locator(".pa-side-dot.is-right");
      await dot.waitFor({ state: "attached", timeout: 5000 });
      const a = (await dot.boundingBox())!;
      await p4.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 8 });
      await p4.mouse.down();
      await p4.mouse.move(a.x + 40, a.y + 40, { steps: 4 });
      const b = (await deck4.boundingBox())!;
      await p4.mouse.move(b.x + b.width * 0.8, b.y + 40, { steps: 12 });
      assert.equal(await deck4.getAttribute("data-link"), "over", "the deck lights: the table holds a document > slides live");
      await p4.mouse.up();
      await until("the words on the deck's new slide", async () => /Plan[\s\S]*We ship on Friday\./.test(await linkedSlide()), 30_000);
      assert.match(await linkedSlide(), /^Plan /, "the document's own heading is the slide's");
    });
    await p4.close();

    /* Anything onto a board as a live card (LK-3): Link to… from a table's own menu lights the board; picked in the row, the
       table is a card there that shows its rows, read-only, under a Live badge. */
    const s5 = await app.newSession("live card", "build");
    let c = 0;
    app.decide = (req) => guard(req) ?? (c === 0 ? (c++, { tools: [{ name: "panacea_surface", args: { board: "Ideas" } }, { name: "panacea_surface", args: { csv: "name,n\na,1\nb,2\n", title: "Pairs" } }] }) : { text: "Done." });
    await app.turn(s5, "a board and a small table", 120_000);
    app.decide = null;
    const p5: Page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    await p5.goto(`${app.base}/?session=${s5}`);
    const table5 = p5.locator(".pa-surface.is-data");
    const board5 = p5.locator(".pa-surface.is-board");
    await until("the board and the table", async () => (await table5.count()) === 1 && (await board5.count()) === 1, 60_000);
    await sleep(1500);
    await p5.getByRole("button", { name: "Show all work" }).first().click();
    await sleep(1500);
    const doc5 = async () => ((await (await fetch(`${app.base}/api/panacea/${s5}/doc`)).json()) as { doc: { surfaces: Array<{ id: string; kind: string; board?: { cards: Array<{ live?: string; text: string }> } }> } }).doc;

    await test("Link to… in a table's menu lights the board; picked, the table is a live card on it showing its rows (S-L1a, S-L2, S-L4)", async () => {
      const tb = (await table5.boundingBox())!;
      await p5.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2, { button: "right" });
      await (await groupRow(p5.locator(".pa-board-menu"), "File")).click();
      await p5.getByRole("menuitem", { name: "Link to…" }).first().click();
      const row = p5.getByRole("toolbar", { name: /^Link .* to$/ });
      await row.waitFor({ timeout: 5000 });
      assert.equal(await board5.getAttribute("data-link"), "takes", "the board is lit");
      await row.getByRole("button", { name: "Ideas" }).click();
      await until("the live card on the board", async () => (await board5.locator(".pa-brd-card .pa-brd-tag.is-live").count()) === 1, 10_000);
      // Kept on the board as the table's live card, once the canvas is saved.
      await until("the live card saved", async () => {
        const d = await doc5();
        const tableId = d.surfaces.find((x) => x.kind === "data")?.id;
        return !!tableId && d.surfaces.find((x) => x.kind === "board")?.board?.cards.some((c) => c.live === tableId) === true;
      }, 10_000);
      const cells = await board5.locator(".pa-brd-live-rows td").allInnerTexts();
      for (const v of ["name", "n", "a", "1", "b", "2"]) assert.ok(cells.includes(v), `${v} in ${cells.join(",")}`);
      // Read-only: a double-click goes to the table rather than opening the card's words to type.
      await board5.locator(".pa-brd-card").first().dblclick();
      await sleep(400);
      assert.equal(await board5.locator(".pa-brd-card textarea").count(), 0, "no field to type in");
    });
    await p5.close();
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
