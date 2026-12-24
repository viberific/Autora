/**
 * What a command chosen from the right-click menu opens stays open until the person is done with it (office/shim/ribbon.js, rail.js;
 * docs/PANACEA-SPEC.md S-M3, S-M7, S-P7), in the three real editors and with a real mouse. A command on another tab of the unseen
 * ribbon used to close what it had just opened: a dialog (Link) went in a fifth of a second, a grid of sizes (Table) in less than half.
 * So each one is chosen, left alone for longer than that, and then used. A drop-down of plain choices opens as part of the menu.
 *
 * And the menu is the whole menu every time: a command on another tab, or a table just picked (the editor opens a tab for it by itself),
 * leaves the ribbon away from Home, where Bold, AutoSum and the alignments are read from.
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-menu-opens.test.ts
 */
import assert from "node:assert/strict";
import { sleep } from "./e2e-harness";
import { officeTests, openOffice, until, type OfficePiece, type Spot } from "./office-piece";

/** Longer than anything the menu used to wait before it put things back. */
const LEFT_ALONE = 1_300;
const choice = (words: string) => `#autora-pmenu .pm-panel [data-choice^="${words}"]`;
/** What a right-click there offers: the quick icons, and what is in the groups named. The menu is closed again. */
async function offered(piece: OfficePiece, at: Spot, groups: string[]): Promise<{ icons: string[]; root: string[]; has: Record<string, string[]> }> {
  await piece.menu(at);
  await piece.group();
  const { icons, groups: root } = await piece.shown(), has: Record<string, string[]> = {};
  for (const g of groups) { await piece.group(g); has[g] = (await piece.shown()).entries; }
  await piece.closeMenu();
  return { icons, root, has };
}
const documentText = (doc: OfficePiece) => doc.frame.evaluate(() => {
  const nodes: string[] = [];
  (document.querySelector(".ProseMirror") as unknown as { editor: { state: { doc: { descendants: (f: (n: unknown) => void) => void } } } }).editor.state.doc.descendants((n) => { nodes.push(JSON.stringify(n)); });
  return nodes.join("\n");
});

await officeTests(async ({ app, browser, test }) => {
  const slide = (title: string) => ({ title, type: "cover", background: "#0E1A2B", elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 120, fill: "#1F3A5F", paragraphs: [{ align: "left", runs: [{ text: title, sizePt: 40, color: "#FFFFFF" }] }] }] });
  // Made one after another (one scripted model), then worked side by side: each is a page of its own.
  const doc = await openOffice(app, browser, "docx", { markdown: "# Memo\n\nHello team, the launch is on Friday.\n\nBring a coat.\n" });
  const deck = await openOffice(app, browser, "pptx", { spec: { pages: [slide("Hello"), slide("Second")] } });
  const sheet = await openOffice(app, browser, "xlsx", { rows: [["Town", "Boats"], ["Amble", 12], ["Craster", 4]] });

  const documents = async () => {
    await test("Documents: Link's dialog stays, takes an address, and puts the link in", async () => {
      await doc.choose(await doc.line(0), "Insert", "link");
      const field = ".modal input";
      await until("the Link dialog", async () => !!(await doc.spot(field)), 5_000);
      await sleep(LEFT_ALONE);
      await doc.click("its first field", field);
      await sleep(LEFT_ALONE);
      assert.ok(await doc.spot(field), "it is still there after a press in it");
      await doc.page.keyboard.type("the boats");
      await doc.click("its address", ".modal input[placeholder^='https']");
      await doc.page.keyboard.type("https://example.org/boats");
      await doc.click("its Insert button", ".modal button", "Insert");
      await until("a link in the document", async () => (await documentText(doc)).includes("example.org/boats"), 5_000);
    });

    await test("Documents: Table's grid of sizes stays until one is picked, and the table goes in", async () => {
      await doc.choose(await doc.line(1), "Insert", "table");
      const size = ".table-picker button, .table-picker [role=gridcell]";
      await until("the sizes", async () => !!(await doc.spot(size)), 5_000);
      await sleep(LEFT_ALONE);
      await doc.click("a size", size);
      await until("a table in the document", async () => doc.frame.evaluate(() => !!document.querySelector(".ProseMirror table")), 5_000);
    });

    await test("Documents: Margins' choices open beside the entry, stay, and one that is picked is done; a press on the page puts the menu away", async () => {
      const text = () => doc.frame.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".doc-page")!).paddingLeft));
      const before = await text();
      await doc.choose(await doc.line(0), "Page", "margins");
      await until("Margins' choices", async () => !!(await doc.spot(choice("Narrow"))), 5_000);
      await sleep(LEFT_ALONE);
      await doc.click("Narrow", choice("Narrow"));
      await until("a narrower margin", async () => (await text()) < before - 10, 5_000);
      assert.equal(await doc.menuUp(), false, "a choice is the last of it: the menu goes");
      await doc.choose(await doc.line(0), "Page", "margins");
      await until("Margins' choices", async () => !!(await doc.spot(choice("Normal"))), 5_000);
      const page = await doc.line(0);
      await doc.press({ x: page.x, y: page.y + 120 });
      await until("the menu to go", async () => !(await doc.menuUp()), 3_000);
      assert.ok((await text()) < before - 10, "and nothing was chosen by that press");
    });

    await test("Documents: with the caret in a table there is a Table group, first, and the menu still has the tools for words", async () => {
      const cell = await doc.frame.evaluate(() => { const r = document.querySelector(".ProseMirror table td, .ProseMirror table th")!.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await doc.press(cell);
      await until("the editor's own tab for a table", async () => doc.frame.evaluate(() => [...document.querySelectorAll(".ribbon-tabs button")].some((b) => /table design/i.test(b.textContent || ""))), 5_000);
      const { icons, root, has } = await offered(doc, cell, ["Text", "Paragraph", "Table"]);
      // Redo is passed over: there is nothing to redo (S-M2a).
      assert.deepEqual(icons, ["bold", "italic", "underline", "bullets", "numbering", "r:home:heading 1", "centre", "@save", "undo"]);
      assert.equal(root[0], "Table", root.join(", "));
      for (const id of ["bold", "color"]) assert.ok(has.Text!.includes(id), `Text has ${id}: ${has.Text!.join(", ")}`);
      assert.ok(has.Paragraph!.includes("centre"), `Paragraph has Centre: ${has.Paragraph!.join(", ")}`);
      assert.ok(has.Table!.includes("r:table layout:above"), `Table has Insert row above: ${has.Table!.join(", ")}`);
    });
    await doc.page.close();
  };

  const slides = async () => {
    await test("Slides: Layout's list stays until one is picked", async () => {
      await deck.choose(await deck.slide(1000, 560), "Slide", "layoutpick");
      await until("the layouts", async () => !!(await deck.spot("button", "Reset Layout")), 5_000);
      await sleep(LEFT_ALONE);
      await deck.click("a layout", "button", "Reset Layout");
    });

    await test("Slides: Table's grid of sizes stays until one is picked, and the slide gets a table, with a Table group in the menu while it is picked", async () => {
      await deck.choose(await deck.slide(1000, 560), "Insert", "table");
      const size = ".rb-table-picker button, .rb-table-picker [role=gridcell], .rb-table-picker .cell, .rb-table-picker div[class*=cell]";
      await until("the sizes", async () => !!(await deck.spot(size)), 5_000);
      await sleep(LEFT_ALONE);
      await deck.click("a size", size);
      // A table that has just gone in is picked, and the editor opens its own tab for it.
      await until("a picked table", async () => deck.frame.evaluate(() => [...document.querySelectorAll(".ribbon-tabs button")].some((b) => /table design/i.test(b.textContent || ""))), 5_000);
    });

    await test("Slides: after a table went in, the menu still has the tools for words and for placing things", async () => {
      const { icons, root, has } = await offered(deck, await deck.slide(380, 140), ["Text", "Arrange"]);
      // A shape is picked: its own icons after the ones for its words, in the place of the slide's (S-M2a; menu-map.js, `first`).
      assert.deepEqual(icons.slice(0, 7), ["bold", "italic", "underline", "color", "r:shape tools:fill", "r:shape tools:outline", "r:shape tools:change shape"]);
      assert.equal(root[0], "Shape", `the shape under the pointer is what the menu is about: ${root.join(", ")}`);
      for (const id of ["bold", "color"]) assert.ok(has.Text!.includes(id), `Text has ${id}: ${has.Text!.join(", ")}`);
      assert.ok(has.Arrange!.includes("arrange"), `Arrange has Align & distribute: ${has.Arrange!.join(", ")}`);
    });
    await deck.page.close();
  };

  const sheets = async () => {
    const at = await sheet.cell("C2");
    await test("Sheets: Margins' choices open beside the entry and stay until one is picked", async () => {
      await sheet.choose(at, "Page", "r:page layout:margins");
      await until("the choices", async () => !!(await sheet.spot(choice("Narrow"))), 5_000);
      await sleep(LEFT_ALONE);
      await sheet.click("a choice", choice("Narrow"));
      await until("the menu to go", async () => !(await sheet.menuUp()), 3_000);
      await sheet.choose(at, "Page", "r:page layout:margins");
      await until("the choices, Narrow the one it has", async () => sheet.frame.evaluate((q) => document.querySelector(q)?.getAttribute("aria-pressed") === "true", choice("Narrow")), 5_000);
      await sheet.closeMenu();
    });

    await test("Sheets: after Margins, the menu still has the tools for cells and sums", async () => {
      const { icons, has } = await offered(sheet, at, ["Cell", "Formula", "Numbers"]);
      assert.deepEqual(icons.slice(0, 8), ["bold", "italic", "underline", "fill", "autosum", "sort", "insrow", "@save"]);
      for (const [group, id] of [["Cell", "fill"], ["Formula", "autosum"], ["Numbers", "percent"]] as const) assert.ok(has[group]!.includes(id), `${group} has ${id}: ${has[group]!.join(", ")}`);
    });
    await sheet.page.close();
  };
  await Promise.all([documents(), slides(), sheets()]);
});
