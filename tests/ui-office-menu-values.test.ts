/**
 * Values inside the menu (docs/PANACEA-SPEC.md S-M3; office/shim/rail.js), in the three real editors and with a real mouse: Font size is
 * a stepper, Font a list beside its entry, colours are swatches and Line spacing a choice, right in the groups. A change lands in the work at
 * once, through the editor's own control, whose palette is never seen, and the menu stays open for the next; the words that were picked are
 * still picked when it goes. A sheet is its grid to every edge, with no strip left where the editor's own AI panel was (S-W1).
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-menu-values.test.ts
 */
import assert from "node:assert/strict";
import { officeTests, openOffice, until, type OfficePiece } from "./office-piece";

const ctl = (id: string) => `#autora-pmenu .pm-ctl[data-ctl="${id}"]`;
const swatch = (id: string, name: string) => `${ctl(id)} .pm-swatch[aria-label="${name}"]`;
/** Whether the editor's own palette was ever drawn while `fn` ran: looked for at every frame, inside the page. */
async function paletteSeen(piece: OfficePiece, fn: () => Promise<void>): Promise<string[]> {
  await piece.frame.evaluate(() => {
    const w = window as unknown as { __seen: Set<string>; __looking: boolean };
    w.__seen = new Set(); w.__looking = true;
    requestAnimationFrame(function look() {
      for (const p of document.querySelectorAll(".gcp-palette, .color-palette")) if (p.getBoundingClientRect().width > 0 && p.checkVisibility({ visibilityProperty: true, opacityProperty: true })) w.__seen.add(p.className);
      if (w.__looking) requestAnimationFrame(look);
    });
  });
  await fn();
  return piece.frame.evaluate(() => { const w = window as unknown as { __seen: Set<string>; __looking: boolean }; w.__looking = false; return [...w.__seen]; });
}

await officeTests(async ({ app, browser, test }) => {
  const doc = await openOffice(app, browser, "docx", { markdown: "# Memo\n\nHello team, the launch is on Friday.\n" });
  const sheet = await openOffice(app, browser, "xlsx", { rows: [["Item", "Qty"], ["Widget", 3]] });
  const deck = await openOffice(app, browser, "pptx", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 40, color: "#FFFFFF" }] }] }] }] } });

  const documents = async () => {
    const style = () => doc.frame.evaluate(() => (document.querySelector(".ProseMirror") as unknown as { editor: { getAttributes: (name: string) => Record<string, unknown> } }).editor.getAttributes("docTextStyle"));
    const paragraph = () => doc.frame.evaluate(() => (document.querySelector(".ProseMirror") as unknown as { editor: { getAttributes: (name: string) => Record<string, unknown> } }).editor.getAttributes("docParagraph"));
    const words = await doc.line(0);
    // A word, picked with a double press as a hand does.
    const word = { x: words.x + 30, y: words.y }, on = await doc.point(word);
    await doc.page.mouse.dblclick(on.x, on.y);
    const picked = await doc.frame.evaluate(() => String(getSelection()));

    await test("Documents: Font size is a stepper: + makes the picked words bigger at once, a size typed is taken, and the menu stays", async () => {
      assert.match(picked, /^\w+$/, "a word is picked");
      const before = Number((await style()).sizeHalfPoints ?? 22);
      await doc.menu(word);
      await doc.group("Text");
      await doc.click("+", `${ctl("fontsize")} button[aria-label="More"]`);
      await until("a bigger size", async () => Number((await style()).sizeHalfPoints) > before, 5_000);
      await doc.click("the size", `${ctl("fontsize")} .pm-ctl-in`);
      await doc.page.keyboard.press("Control+A");
      await doc.page.keyboard.type("30");
      await doc.page.keyboard.press("Enter");
      await until("30 points", async () => Number((await style()).sizeHalfPoints) === 60, 5_000);
      assert.equal(await doc.menuUp(), true);
    });

    await test("Documents: Text colour and Highlight are swatches, and the editor's own palette is never seen", async () => {
      const seen = await paletteSeen(doc, async () => {
        await doc.click("Red", swatch("color", "Red"));
        await until("red words", async () => /ff0000/i.test(String((await style()).color)), 5_000);
        await doc.click("Yellow", swatch("highlight", "Yellow"));
        await until("a yellow highlight", async () => /yellow|ffff00/i.test(String((await style()).highlight)), 5_000);
      });
      assert.deepEqual(seen, []);
      assert.equal(await doc.menuUp(), true);
    });

    await test("Documents: Font is a list beside its entry, each name in its own letters, and one that is picked is set, and ticked the next time", async () => {
      await doc.click("Font", '#autora-pmenu [data-entry="fontfamily"]');
      const georgia = '#autora-pmenu [data-choice="Georgia"]';
      await doc.frame.waitForSelector(georgia, { timeout: 5_000 });
      assert.match(await doc.frame.evaluate((q) => getComputedStyle(document.querySelector(`${q} span`)!).fontFamily, georgia), /^"?Georgia/);
      await doc.frame.evaluate((q) => document.querySelector(q)!.scrollIntoView({ block: "center" }), georgia);
      await doc.click("Georgia", georgia);
      await until("Georgia", async () => JSON.stringify(await style()).includes("Georgia"), 5_000);
      await doc.menu(word);
      await doc.group("Text");
      await doc.click("Font", '#autora-pmenu [data-entry="fontfamily"]');
      await doc.frame.waitForSelector(`${georgia}[aria-pressed="true"]`, { timeout: 5_000 });
    });

    // The paragraph is drawn anew with its spacing: the word in it was no longer picked after that.
    await test("Documents: Line spacing is a choice under Paragraph, and the word is still picked once the menu is gone", async () => {
      // The list may lie over the groups it came from: Left leaves it (S-M8).
      await doc.page.keyboard.press("ArrowLeft");
      await doc.group("Paragraph");
      await doc.click("2.0", `${ctl("spacing")} button`, "2.0");
      await until("the paragraph to take it", async () => (await paragraph()).lineSpacing === 2, 5_000).catch(async () => { throw new Error(JSON.stringify(await paragraph())); });
      assert.equal(await doc.frame.evaluate((q) => document.querySelector(q)?.textContent, `${ctl("spacing")} button[aria-pressed="true"]`), "2.0");
      await doc.closeMenu();
      assert.equal(await doc.frame.evaluate(() => String(getSelection())), picked);
    });
    await doc.page.close();
  };

  const sheets = async () => {
    // What the editor's own controls say of the picked cell: its size and font, and the colour each split button last put down.
    const field = (name: string) => sheet.frame.evaluate((n) => [...document.querySelectorAll<HTMLInputElement>(`input[aria-label='${n}']`)].find((el) => !el.closest("#autora-pmenu"))!.value, name);
    const put = (name: string) => sheet.frame.evaluate((n) => getComputedStyle(document.querySelector(`button.color-tool[aria-label='${n}'] i`)!).backgroundColor, name);
    const cell = await sheet.cell("B1");

    await test("Sheets: the piece is the grid, to every edge", async () => {
      const off = await sheet.frame.evaluate(() => { const r = document.querySelector("canvas[id^='univer-sheet-main-canvas']")!.getBoundingClientRect(); return { left: r.left, top: r.top, right: innerWidth - r.right }; });
      assert.ok(Object.values(off).every((d) => Math.abs(d) < 2), JSON.stringify(off));
    });

    await test("Sheets: Font size is a stepper and Text colour swatches under Text, Fill colour under Cell; the palette is never seen and the menu stays", async () => {
      await sheet.press(cell);
      await sheet.menu(cell);
      await sheet.group("Text");
      const before = Number(await field("Font size"));
      const seen = await paletteSeen(sheet, async () => {
        await sheet.click("+", `${ctl("fontsize")} button[aria-label="More"]`);
        await until(`a size above ${before}`, async () => Number(await field("Font size")) > before, 5_000);
        await sheet.click("Red", swatch("color", "Red"));
        await until("red text", async () => (await put("Font color")) === "rgb(255, 0, 0)", 5_000);
        await sheet.group("Cell");
        await sheet.click("Yellow", swatch("fill", "Yellow"));
        await until("a yellow fill", async () => (await put("Fill color")) === "rgb(255, 255, 0)", 5_000);
      });
      assert.deepEqual(seen, []);
      assert.equal(await sheet.menuUp(), true);
    });

    await test("Sheets: Font is a list, and a name sets the cell's font", async () => {
      await sheet.group("Text");
      await sheet.click("Font", '#autora-pmenu [data-entry="fontfamily"]');
      const georgia = '#autora-pmenu [data-choice="Georgia"]';
      await sheet.frame.waitForSelector(georgia, { timeout: 5_000 });
      await sheet.frame.evaluate((q) => document.querySelector(q)!.scrollIntoView({ block: "center" }), georgia);
      await sheet.click("Georgia", georgia);
      await until("Georgia", async () => (await field("Font family")) === "Georgia", 5_000);
    });
    await sheet.page.close();
  };

  const slides = async () => {
    await test("Slides: with a box picked, Font size steps the size of its words, and the menu stays", async () => {
      const at = await deck.slide(380, 120), size = () => deck.frame.evaluate(() => Number([...document.querySelectorAll<HTMLInputElement>(".rb-font-size input")].find((el) => !el.closest("#autora-pmenu"))!.value));
      await deck.press(at);
      await deck.menu(at);
      await deck.group("Text");
      const before = await size();
      assert.equal(before, 40, "the size its words have");
      const seen = await paletteSeen(deck, async () => {
        await deck.click("+", `${ctl("fontsize")} button[aria-label="More"]`);
        await until("a bigger size", async () => (await size()) > before, 5_000);
        await deck.click("Orange", swatch("color", "Orange"));
        await deck.frame.waitForSelector(`${swatch("color", "Orange")}[aria-pressed="true"]`, { timeout: 5_000 });
      });
      assert.deepEqual(seen, []);
      assert.equal(await deck.menuUp(), true);
    });
    await deck.page.close();
  };
  await Promise.all([documents(), sheets(), slides()]);
});
