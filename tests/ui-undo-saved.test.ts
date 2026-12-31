/**
 * The Office editors save at every pause, and Undo goes on past it. In Documents a new line, a table, bold or new margins could not be
 * taken back two seconds after they were made, for the editor read the file it had just written and began again from there
 * (office/patches/0026). In Slides what Undo brought back stood on the slide and never got into the file (0027). What Undo and Redo bring
 * back is what the file then says, and a document that is saved is not saved again.
 *
 * Needs the app and the Office editors built; skipped without them.
 *
 *   npx tsx tests/ui-undo-saved.test.ts
 */
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { sleep } from "./e2e-harness";
import { officeTests, openOffice, until, type OfficePiece } from "./office-piece";

const choice = (words: string) => `#autora-pmenu .pm-panel [data-choice^="${words}"]`;
const MEMO = "# Memo\n\nHello team, the launch is on Friday.\n\nBring a coat.\n\nAnd tea.\n";

await officeTests(async ({ app, browser, test }) => {
  const page = async () => {
    const doc = await openOffice(app, browser, "docx", { markdown: MEMO });
    let saves = 0;
    doc.page.on("response", (r) => { if (/\/save\?/.test(r.url()) && r.ok()) saves += 1; });
    const kept = () => doc.frame.evaluate(() => document.querySelector<HTMLButtonElement>(".qa-btn")!.disabled);
    const lines = () => doc.frame.evaluate(() => [...document.querySelectorAll(".ProseMirror > :is(p, h1, table)")].map((el) => (el.textContent ?? "").replace(/\u200b/g, "").trim()).filter(Boolean));
    const xml = async () => strFromU8(unzipSync(new Uint8Array(await (await fetch(`${app.base}/api/officedesk/${doc.session}/data?kind=docx`)).arrayBuffer()))["word/document.xml"]!);
    const filed = async () => [...(await xml()).matchAll(/<w:p[ >].*?<\/w:p>/gs)].map((p) => [...p[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)/g)].map((t) => t[1]).join("").trim()).filter(Boolean);
    return {
      doc, lines, filed, xml, saves: () => saves,
      /** Does it, and waits for the save the pause after it brings, to be over. A slow machine can pause in the middle of a line being typed, and
          save the half of it: it is over once the editor has nothing left to save. */
      saved: async (what: string, act: () => Promise<unknown>) => { const was = saves; await act(); await until(`${what} to be saved`, async () => saves > was && await kept(), 15_000); await sleep(700); },
    };
  };
  type Page = Awaited<ReturnType<typeof page>>;
  const key = (p: Page, k: string) => p.doc.page.keyboard.press(k);
  /* A script presses the next key sooner than a hand, before the editor has heard of the caret or the words picked by the one before. */
  interface Caret { empty: boolean; $head: { parentOffset: number; parent: { content: { size: number }; textContent: string } } }
  const caret = (doc: OfficePiece) => doc.frame.evaluate(() => {
    const { empty, $head } = (document.querySelector(".ProseMirror") as unknown as { editor: { state: { selection: Caret } } }).editor.state.selection;
    return { empty, atEnd: $head.parentOffset === $head.parent.content.size, line: $head.parent.textContent };
  });
  const caretIn = async (doc: OfficePiece, line: number) => {
    const words = await doc.frame.evaluate((n) => document.querySelectorAll(".ProseMirror p")[n]!.textContent, line);
    await doc.press(await doc.line(line));
    await until("the caret in the line", async () => (await caret(doc)).line === words, 5_000);
    await sleep(150);
    await doc.page.keyboard.press("End");
    await until("the caret at its end", async () => (await caret(doc)).atEnd, 5_000);
  };
  const pickLine = async (p: Page) => { await key(p, "Shift+Home"); await until("the line to be picked", async () => !(await caret(p.doc)).empty, 5_000); };
  /** A choice of a list the menu opens beside its entry. */
  const pick = async (doc: OfficePiece, entry: string, words: string) => {
    await doc.choose(await doc.line(0), "Page", entry);
    await until(`the choice ${words}`, async () => !!(await doc.spot(choice(words))), 5_000);
    await doc.click(words, choice(words));
  };
  // Opened one after another (one scripted model), then worked side by side.
  const [line, gone, look, section] = [await page(), await page(), await page(), await page()];
  const deck = await openOffice(app, browser, "pptx", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Herring" }] }] }] }] } });
  const sheet = await openOffice(app, browser, "xlsx", { rows: [["Town", "Boats"], ["Amble", 12], ["Craster", 4]] });
  const says = async (piece: OfficePiece, kind: string, word: string) =>
    Object.values(unzipSync(new Uint8Array(await (await fetch(`${app.base}/api/officedesk/${piece.session}/data?kind=${kind}`)).arrayBuffer()))).some((part) => strFromU8(part).includes(word));

  await Promise.all([
    test("a new line is taken back after it was saved, brought again by Redo, and the file says the same each time", async () => {
      const first = await line.lines();
      await line.saved("a new line", async () => { await caretIn(line.doc, 0); await key(line, "Enter"); await line.doc.page.keyboard.type("A new line.", { delay: 15 }); });
      assert.deepEqual(await line.filed(), ["Memo", "Hello team, the launch is on Friday.", "A new line.", "Bring a coat.", "And tea."]);
      await line.saved("what Undo did", async () => { for (let i = 0; i < 4 && (await line.lines()).length > first.length; i++) await key(line, "Control+z"); });
      assert.deepEqual(await line.lines(), first);
      assert.deepEqual(await line.filed(), first);
      await line.saved("what Redo did", async () => { for (let i = 0; i < 4; i++) await key(line, "Control+y"); });
      assert.deepEqual(await line.filed(), ["Memo", "Hello team, the launch is on Friday.", "A new line.", "Bring a coat.", "And tea."]);
    }),

    test("a line taken out comes back as it was, in its place, in the file too, however many saves are between", async () => {
      await gone.saved("a line taken out", async () => { await caretIn(gone.doc, 1); await pickLine(gone); await key(gone, "Backspace"); await key(gone, "Backspace"); });
      assert.deepEqual(await gone.filed(), ["Memo", "Hello team, the launch is on Friday.", "And tea."]);
      await gone.saved("words after it", async () => { await caretIn(gone.doc, 1); await gone.doc.page.keyboard.type(" Or not.", { delay: 15 }); });
      assert.deepEqual(await gone.filed(), ["Memo", "Hello team, the launch is on Friday.", "And tea. Or not."]);
      await gone.saved("what Undo did", async () => { for (let i = 0; i < 6 && (await gone.lines()).join() !== "Memo,Hello team, the launch is on Friday.,Bring a coat.,And tea."; i++) { await key(gone, "Control+z"); await sleep(60); } });
      assert.deepEqual(await gone.filed(), ["Memo", "Hello team, the launch is on Friday.", "Bring a coat.", "And tea."]);
    }),

    test("bold and new margins leave Undo what it had, the file has both, and what is saved is not saved again", async () => {
      await look.saved("bold", async () => { await caretIn(look.doc, 0); await pickLine(look); await key(look, "Control+b"); });
      assert.match(await look.xml(), /<w:b\/>[^]*Hello team/);
      const before = /<w:pgMar [^>]*w:left="(\d+)"/.exec(await look.xml())![1];
      await look.saved("narrow margins", () => pick(look.doc, "margins", "Narrow"));
      assert.notEqual(/<w:pgMar [^>]*w:left="(\d+)"/.exec(await look.xml())![1], before);
      const saves = look.saves();
      assert.equal(await look.doc.frame.evaluate(() => document.querySelector<HTMLButtonElement>(".qa-btn")!.disabled), true, "nothing is left to save");
      await key(look, "Shift"); // At work, and nothing changed: the pause after it has nothing to write.
      await sleep(4000);
      assert.equal(look.saves(), saves);
      await look.saved("what Undo did", async () => { await look.doc.press(await look.doc.line(0)); await key(look, "Control+z"); });
      assert.doesNotMatch(await look.xml(), /<w:b\/>/);
      assert.notEqual(/<w:pgMar [^>]*w:left="(\d+)"/.exec(await look.xml())![1], before, "the margins are not what was taken back");
    }),

    test("a section break still makes a section the page setup knows of", async () => {
      await section.saved("a section break", async () => { await caretIn(section.doc, 0); await pick(section.doc, "r:layout:breaks", "Next"); });
      assert.equal((await section.xml()).match(/<w:sectPr/g)?.length, 2);
      assert.deepEqual((await section.filed()).slice(-2), ["Bring a coat.", "And tea."]);
    }),

    test("Slides: a box taken off, saved, and brought back by Undo is in the file again; Redo takes it out of it again", async () => {
      await deck.press(await deck.slide(300, 160));
      await sleep(300);
      await deck.page.keyboard.press("Delete");
      await until("the slide without it in the file", async () => !(await says(deck, "pptx", "Herring")), 15_000);
      await sleep(1000);
      await deck.page.keyboard.press("Control+z");
      await until("it in the file again", () => says(deck, "pptx", "Herring"), 15_000);
      await sleep(1000);
      await deck.page.keyboard.press("Control+y");
      await until("the file without it again", async () => !(await says(deck, "pptx", "Herring")), 15_000);
    }),

    test("Sheets: what a cell held comes back after a save, in the file too", async () => {
      await sheet.press(await sheet.cell("A3"));
      await sheet.page.keyboard.type("Blyth", { delay: 20 });
      await sheet.page.keyboard.press("Enter");
      await until("the new word in the file", () => says(sheet, "xlsx", "Blyth"), 15_000);
      await sleep(1000);
      await sheet.press(await sheet.cell("B3"));
      await sheet.page.keyboard.press("Control+z");
      await until("the old one in the file again", async () => (await says(sheet, "xlsx", "Craster")) && !(await says(sheet, "xlsx", "Blyth")), 15_000);
    }),
  ]);
});
