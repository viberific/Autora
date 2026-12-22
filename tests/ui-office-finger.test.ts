/**
 * The right-click menu on a phone, with a finger, in the three real editors (docs/PANACEA-SPEC.md S-M1, S-M9, S-F1, S-F2, S-F4;
 * office/shim/touch.js, office/shim/rail.js): a press held opens it, a tap does not; it is all inside what can be seen, its rows wide enough for
 * a fingertip, a group over the menu where there is no room beside it; the keyboard stays away; a press held on a word picks that word, and
 * an entry works on it; a tap elsewhere puts it away; and a finger that moves scrolls the page and opens nothing.
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-finger.test.ts
 */
import assert from "node:assert/strict";
import { sleep } from "./e2e-harness";
import { officeTests, openOffice, PHONE, until, type OfficePiece, type Spot } from "./office-piece";

/** The open menu as it is on the screen: its panels, and rows a finger cannot hit well or that are cut off. */
const laid = (piece: OfficePiece) => piece.frame.evaluate(() => {
  const v = { w: innerWidth, h: innerHeight }, panels = [...document.querySelectorAll("#autora-pmenu .pm-panel")];
  return {
    outside: panels.map((p) => p.getBoundingClientRect()).filter((r) => r.x < 0 || r.y < 0 || r.right > v.w + 1 || r.bottom > v.h + 1).map((r) => [r.x, r.y, r.right, r.bottom].map(Math.round)),
    low: [...(panels.at(-1)?.querySelectorAll(".pm-row > button:not(.pm-pin)") ?? [])].map((b) => Math.round(b.getBoundingClientRect().height)).filter((h) => h < 40),
    keyboard: !!document.activeElement?.closest("input, textarea, [contenteditable='true']"),
  };
});

await officeTests(async ({ app, browser, test }) => {
  const doc = await openOffice(app, browser, "docx", { markdown: `# Memo\n\nHarbour lights along the quay.\n\n${"Another line of the memo, long enough to fill a phone.\n\n".repeat(140)}` }, { look: PHONE });
  const sheet = await openOffice(app, browser, "xlsx", { rows: [["Town", "Boats"], ["Amble", 12], ["Craster", 4]] }, { look: PHONE });
  const deck = await openOffice(app, browser, "pptx", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 40, color: "#FFFFFF" }] }] }] }] } }, { look: PHONE });

  const same = async (name: string, piece: OfficePiece, at: Spot, beside: Spot, group: string) => {
    await test(`${name}: a tap opens no menu, a press held does, in reach and with no keyboard`, async () => {
      await piece.tap(at);
      await sleep(500);
      assert.equal(await piece.menuUp(), false);
      await piece.menu(at);
      await sleep(250);
      assert.equal(await piece.menuUp(), true, "it is still there after the finger is lifted");
      assert.deepEqual(await laid(piece), { outside: [], low: [], keyboard: false });
      assert.deepEqual((await piece.shown()).groups, ["All commands", "Autora"]);
    });
    await test(`${name}: a press held while the editor is busy is a press held, once it hears of it`, async () => {
      await piece.closeMenu();
      await piece.frame.evaluate(() => document.addEventListener("pointerdown", () => { const end = performance.now() + 1_300; while (performance.now() < end); }, { capture: true, once: true }));
      await piece.menu(at);
    });
    await test(`${name}: a group opens in reach, a tap elsewhere puts the menu away`, async () => {
      await piece.group(group);
      await sleep(250);
      const now = await laid(piece);
      assert.deepEqual([now.outside, now.low], [[], []]);
      await piece.tap(beside);
      await until("the menu to go", async () => !(await piece.menuUp()), 3_000);
    });
  };

  await Promise.all([
    (async () => {
      const line = await doc.line(0), word = { x: line.x - 10, y: line.y };
      await test("Documents: a press held on a word picks the word, and Bold is about it", async () => {
        await doc.menu(word);
        const picked = () => doc.frame.evaluate(() => { const v = (document.querySelector(".ProseMirror") as unknown as { editor: { state: { selection: { from: number; to: number }; doc: { textBetween(a: number, b: number): string } } } }).editor.state; return v.doc.textBetween(v.selection.from, v.selection.to); });
        assert.equal(await picked(), "Harbour");
        await doc.entry("bold");
        const bold = () => doc.frame.evaluate(() => [...document.querySelectorAll(".ProseMirror p")[0]!.querySelectorAll("*")].filter((el) => !el.children.length && Number(getComputedStyle(el).fontWeight) >= 600).map((el) => el.textContent).join(""));
        await until("the word in bold", async () => (await bold()) === "Harbour", 4_000);
        await doc.closeMenu();
      });
      await test("Documents: a finger that moves scrolls the pages and opens nothing", async () => {
        const top = () => doc.frame.evaluate(() => document.querySelectorAll(".ProseMirror p")[0]!.getBoundingClientRect().y);
        const before = await top();
        await doc.tap({ x: 200, y: 600 }, 30, { x: 200, y: 300 });
        await sleep(700);
        assert.ok((await top()) < before - 60, `${before} to ${await top()}`);
        assert.equal(await doc.menuUp(), false);
        await doc.tap({ x: 200, y: 300 }, 30, { x: 200, y: 700 });
        await sleep(700);
      });
      await test("Documents: a tap on the menu straight after the lift is heard: the field takes the caret, and the words typed find a command", async () => {
        const now = await doc.line(0);
        await doc.menu({ x: now.x - 10, y: now.y });
        await doc.click("the field", ".pm-launch-in");
        await until("the caret in the field", () => doc.frame.evaluate(() => document.activeElement?.className === "pm-launch-in"), 2_000);
        await doc.page.keyboard.type("table");
        await until("Table found", () => doc.frame.evaluate(() => document.querySelector("#autora-pmenu .pm-hitrow")?.getAttribute("data-hit") === "table"), 3_000);
        await doc.closeMenu();
      });
      // Clear of the handles at the ends of the word that is still picked: a tap on one opens the menu again (S-F5).
      await same("Documents", doc, await doc.line(9), { x: 60, y: 790 }, "Text");
    })(),
    (async () => {
      const b2 = await sheet.cell("B2");
      await same("Sheets", sheet, b2, { x: 80, y: 760 }, "Cell");
      await test("Sheets: the press held picks the cell under it, and Bold is about that cell", async () => {
        await sheet.menu(await sheet.cell("A3"));
        await sheet.entry("bold");
        await until("the cell in bold", () => sheet.sheet<boolean>(`return s.getRange("A3").getCellStyleData()?.bl === 1 && s.getRange("B2").getCellStyleData()?.bl !== 1;`), 4_000);
        await sheet.closeMenu();
      });
    })(),
    (async () => {
      const box = await deck.slide(380, 160);
      await same("Slides", deck, box, await deck.slide(1100, 640), "Slide");
      await test("Slides: the press held picks the box under it, and the menu has the group for it", async () => {
        await deck.menu(box);
        await deck.group();
        assert.equal((await deck.shown()).groups[0], "Shape");
        await deck.closeMenu();
      });
    })(),
  ]);
});
