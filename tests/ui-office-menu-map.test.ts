/**
 * No command of the real editors is missing from the right-click menu (docs/PANACEA-SPEC.md S-P7, S-X3, S-X4; office/shim/menu-map.js),
 * with nothing picked and with each kind of thing picked: the editor's own ribbon and menus are read as they are now, and one the map
 * has no place for lands in a last group, More, which has to be empty. What is picked has a group of its own, first, there only while it
 * is picked (S-M6). And there is no ribbon, tool bar or status bar left on the work (S-W1).
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-menu-map.test.ts
 */
import assert from "node:assert/strict";
import { officeTests, openOffice, type OfficePiece, type Spot } from "./office-piece";
import { pngFixture } from "./png-fixture";

const PICTURE = `data:image/png;base64,${pngFixture(320, 180).toString("base64")}`;
/** The groups a right-click there offers, and what is in More. */
async function groupsAt(piece: OfficePiece, at: Spot): Promise<{ groups: string[]; more: string[] }> {
  await piece.menu(at);
  await piece.group();
  const { groups } = await piece.shown();
  let more: string[] = [];
  if (groups.includes("More")) { await piece.group("More"); more = (await piece.shown()).entries; }
  await piece.closeMenu();
  return { groups, more };
}
/** Chrome of the editor's own that can be seen, by what it is. */
const chrome = (piece: OfficePiece) => piece.frame.evaluate(() => ["header.excel-header", ".ribbon", ".ribbon-tabs", ".title-row", "footer.status-bar", "#autora-rail"].filter((q) => {
  const el = document.querySelector(q);
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2 && r.right > 0 && r.bottom > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
}));

await officeTests(async ({ app, browser, test }) => {
  const doc = await openOffice(app, browser, "docx", { markdown: "# Memo\n\nHello team, the launch is on Friday.\n\n| Town | Boats |\n| --- | --- |\n| Amble | 12 |\n\nBring a coat.\n" }, { edits: [{ op: "insert_image", url: PICTURE, afterBlockIndex: 1 }] });
  const emu = (n: number) => Math.round(n * 9525), box = (x: number, y: number, w: number, h: number) => ({ x: emu(x), y: emu(y), cx: emu(w), cy: emu(h) });
  const deck = await openOffice(app, browser, "pptx", { spec: { pages: [{ elements: [
    { type: "shape", shape: "rect", x: 60, y: 60, w: 400, h: 200, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Harbour", sizePt: 32, color: "#FFFFFF" }] }] }, { type: "image", url: PICTURE, x: 660, y: 60, w: 400, h: 225 }] }] } },
  { edits: [{ op: "addTable", target: { slide: 0 }, rows: 3, cols: 3, offset: box(60, 340, 480, 240) }, { op: "addChart", target: { slide: 0 }, kind: "bar", categories: ["Amble", "Seahouses"], series: [{ name: "Boats", values: [12, 9] }], offset: box(660, 340, 480, 300) }] });
  const sheet = await openOffice(app, browser, "xlsx", { rows: [["Town", "Boats"], ["Amble", 12], ["Craster", 4]] });

  /** One place of a piece: the group about what is there comes first, the others about picked things are not there, and nothing is left over. */
  const at = (name: string, piece: OfficePiece, spot: () => Promise<Spot>, first: string, never: string[]) => test(`${name}: ${never.length ? `${first} comes first, and nothing is left over` : "nothing is left over"}`, async () => {
    const { groups, more } = await groupsAt(piece, await spot());
    assert.deepEqual(more, [], "these have no place in office/shim/menu-map.js");
    assert.equal(groups[0], first, groups.join(", "));
    assert.deepEqual(groups.filter((g) => never.includes(g)), []);
    assert.equal(groups.at(-1), "File", groups.join(", "));
  });
  const middle = (piece: OfficePiece, sel: string) => async (): Promise<Spot> => piece.frame.evaluate((q) => { const r = document.querySelector(q)!.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);

  await Promise.all([
    (async () => {
      await at("Documents, in words", doc, () => doc.line(0), "Text", ["Table", "Picture", "Shape", "Link", "Header & footer"]);
      await at("Documents, on a picture", doc, middle(doc, ".ProseMirror img"), "Picture", ["Table", "Text", "Paragraph"]);
      await at("Documents, in a table", doc, middle(doc, ".ProseMirror table tr:nth-child(2) td"), "Table", ["Picture", "Shape"]);
    })(),
    (async () => {
      const OBJECTS = ["Table", "Picture", "Shape", "Chart"];
      await at("Slides, beside everything", deck, () => deck.slide(590, 690), "Slide", OBJECTS);
      for (const [first, x, y] of [["Shape", 400, 230], ["Picture", 860, 170], ["Table", 300, 460], ["Chart", 1000, 560]] as const) {
        await at(`Slides, on a ${first.toLowerCase()}`, deck, () => deck.slide(x, y), first, OBJECTS.filter((o) => o !== first));
      }
    })(),
    at("Sheets, on a cell", sheet, () => sheet.cell("B2"), "Text", ["Chart"]),
  ]);
  await test("no ribbon, tool bar or status bar is on any of them", async () => {
    for (const piece of [doc, deck, sheet]) assert.deepEqual(await chrome(piece), []);
  });
});
