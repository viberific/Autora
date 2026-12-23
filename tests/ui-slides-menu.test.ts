/**
 * What the menu does in a real deck (docs/PANACEA-SPEC.md S-K3, S-W1, S-M7; office/shim/rail.js, office/patches/0005 and 0008): the piece is
 * its slide and a thin list of slides, with the notes and the status bar put away; a right-click beside the slide opens the menu too; a slide
 * is copied, taken away and put in a section from the menu; the list of slides has the same menu, about the slide it was opened on; words
 * being typed in a box stay open for typing while the menu is used on them; the notes come when they are asked for; and File's Print opens
 * the editor's own Print dialog, which stays.
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-slides-menu.test.ts
 */
import assert from "node:assert/strict";
import { sleep } from "./e2e-harness";
import { officeTests, openOffice, until, type Spot } from "./office-piece";

const page = (title: string) => ({ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: title, sizePt: 40, color: "#FFFFFF" }] }] }] });

await officeTests(async ({ app, browser, test }) => {
  const deck = await openOffice(app, browser, "pptx", { spec: { pages: [page("Hello"), page("Second")] } });
  const words = await openOffice(app, browser, "pptx", { spec: { pages: [page("Hello harbour")] } });
  const box = (sel: string) => deck.frame.evaluate((q) => { const el = document.querySelector(q), r = el?.getBoundingClientRect(); return el && r && el.checkVisibility() ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; }, sel);
  const slides = () => deck.frame.evaluate(() => document.querySelectorAll(".thumb").length);
  const thumb = (i: number): Promise<Spot> => deck.frame.evaluate((n) => { const r = document.querySelectorAll(".thumb")[n]!.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
  /** Beside everything on the slide. */
  const empty = await deck.slide(1000, 560);

  const deckTests = async () => {
    await test("the piece is the slide and its list: no notes, no status bar, no empty bands; beside the slide a right-click opens the menu too", async () => {
      const room = await deck.frame.evaluate(() => ({ w: innerWidth, h: innerHeight }));
      const stage = (await box(".stage-wrap"))!, slide = (await box(".stage-wrap canvas"))!;
      assert.ok(room.w - (stage.x + stage.w) < 4, `the stage reaches the piece's edge (${Math.round(stage.x + stage.w)} of ${room.w})`);
      assert.ok(slide.h > stage.h * 0.75 && slide.w > stage.w * 0.75, `the slide fills its stage: ${Math.round(slide.w)}x${Math.round(slide.h)} in ${Math.round(stage.w)}x${Math.round(stage.h)}`);
      assert.equal(await box("footer.status-bar"), null);
      await deck.menu({ x: room.w - 5, y: room.h / 2 });
      await deck.closeMenu();
    });

    await test("Duplicate slide makes one more, Ctrl+Z takes it back, and Delete slide takes one away", async () => {
      await deck.choose(empty, "Slide", "dupslide");
      await until("a slide more", async () => (await slides()) === 3, 8_000);
      assert.equal(await deck.frame.evaluate(() => [...document.querySelectorAll(".ctx-menu")].some((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))), false, "the slide list's own menu is never seen");
      await deck.page.keyboard.press("Control+z");
      await until("the slide gone again", async () => (await slides()) === 2, 8_000);
      await deck.choose(empty, "Slide", "dupslide");
      await until("a slide more", async () => (await slides()) === 3, 8_000);
      await deck.choose(empty, "Slide", "delslide");
      await until("a slide fewer", async () => (await slides()) === 2, 8_000);
    });

    await test("in the list of slides it is the same menu, about the slide it was opened on: the second one is taken away, not the one that shows", async () => {
      await deck.press(await thumb(0));
      await sleep(200);
      await deck.menu(await thumb(1));
      assert.deepEqual((await deck.shown()).groups, ["All commands", "Autora"]);
      await deck.group("Slide");
      await deck.entry("delslide");
      await until("one slide left", async () => (await slides()) === 1, 8_000);
      await deck.page.keyboard.press("Control+z");
      await until("both back", async () => (await slides()) === 2, 8_000);
    });

    await test("Start a section puts one in the list, and a right-click on its name has a Section group", async () => {
      await deck.choose(await thumb(1), "Slide", "section");
      const name = () => deck.frame.evaluate(() => { const r = document.querySelector("[class*='section-header'], .thumb-section, [class*='section-row']")?.getBoundingClientRect(); return r && r.width > 4 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; });
      await until("the section's name in the list", async () => !!(await name()), 5_000);
      // A new section may ask for its name first: Escape keeps the one it has.
      await deck.page.keyboard.press("Escape");
      await sleep(200);
      await deck.menu((await name())!);
      await deck.group();
      assert.ok((await deck.shown()).groups.includes("Section"), (await deck.shown()).groups.join(", "));
      await deck.closeMenu();
    });

    await test("Notes shows the notes under the slide, and puts them away again", async () => {
      const notes = () => box("[class*='notes-pane'], .notes-area, .slide-notes");
      assert.equal(await notes(), null);
      await deck.choose(empty, "Slide", "notes");
      await until("the notes", async () => !!(await notes()), 5_000);
      await deck.choose(empty, "Slide", "notes");
      await until("the notes away", async () => !(await notes()), 5_000);
    });

    await test("File's Print… opens the editor's own Print dialog, which stays until it is put away", async () => {
      await deck.choose(empty, "File", "print");
      const dialog = () => deck.frame.evaluate(() => !!document.querySelector(".print-dialog")?.checkVisibility());
      await until("the Print dialog", dialog, 8_000);
      await sleep(500);
      assert.equal(await dialog(), true);
      assert.equal(await deck.frame.evaluate(() => !!document.querySelector(".file-menu")?.checkVisibility()), false, "the File tab's list is not left open");
      await deck.frame.evaluate(() => (document.querySelector(".modal-backdrop") as HTMLElement).click());
      await until("the dialog to go", async () => !(await dialog()), 5_000);
    });
    await deck.page.close();
  };

  const typing = async () => {
    const at = await words.slide(380, 160), text = () => words.frame.evaluate(() => document.querySelector(".slide-text-editor")?.textContent ?? null);
    await test("words being typed in a box stay open while the menu works on the ones that are picked", async () => {
      const on = await words.point(at);
      await words.page.mouse.dblclick(on.x, on.y);
      await until("the words open for typing", async () => (await text()) !== null, 4_000);
      await words.page.keyboard.press("Control+Home");
      for (let i = 0; i < 5; i++) await words.page.keyboard.press("Shift+ArrowRight");
      assert.equal(await words.frame.evaluate(() => String(getSelection())), "Hello");
      await words.page.keyboard.press("Shift+F10");
      await until("the menu", words.menuUp, 3_000);
      await words.entry("italic");
      const slanted = () => words.frame.evaluate(() => { let said = ""; const w = document.createTreeWalker(document.querySelector(".slide-text-editor")!, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (getComputedStyle(w.currentNode.parentElement!).fontStyle === "italic") said += w.currentNode.nodeValue; return said; });
      await until("Hello in italics", async () => (await slanted()) === "Hello", 4_000);
      await words.closeMenu();
      assert.equal(await text(), "Hello harbour", "still open for typing");
      assert.equal(await words.frame.evaluate(() => String(getSelection())), "Hello", "and the word still picked");
      // An Escape on the heels of a command, while the editor is still at work on the word: it is the new word that stays picked.
      await words.page.keyboard.press("Shift+F10");
      await until("the menu again", words.menuUp, 3_000);
      await Promise.all([
        words.frame.evaluate(() => document.querySelector<HTMLElement>("#autora-pmenu .pm-icons [data-entry='bold']")!.click()),
        words.page.keyboard.press("Escape"),
      ]);
      await words.closeMenu();
      await sleep(400);
      assert.equal(await words.frame.evaluate(() => String(getSelection())), "Hello", "and after an Escape at once");
      await words.page.keyboard.type("Good");
      await until("the word typed over", async () => (await text()) === "Good harbour", 3_000);
    });
    await words.page.close();
  };
  await Promise.all([deckTests(), typing()]);
});
