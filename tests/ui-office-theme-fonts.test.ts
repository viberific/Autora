/**
 * Theme fonts on a document that names its own font, as the ones Autora makes do: the words take the font at once, keep it through a save
 * with what is typed after, and have it when the file is opened again.
 *
 *   npx tsx tests/ui-office-theme-fonts.test.ts
 */
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { officeTests, openOffice, until } from "./office-piece";

await officeTests(async ({ app, browser, test }) => {
  await test("a theme font picked is seen on the page, and is in the file", async () => {
    const piece = await openOffice(app, browser, "docx", { markdown: "# Trip\n\nWe leave on Friday.\n\nAnd back.\n" });
    const font = () => piece.frame.evaluate(() => [...document.querySelectorAll(".ProseMirror h1, .ProseMirror p")].map((el) => getComputedStyle(el).fontFamily.split(",")[0]!.replace(/"/g, "")).join());
    assert.equal(await font(), "Calibri,Calibri,Calibri");
    const at = await piece.line(0);
    await piece.press(at);
    await piece.menu(at);
    await piece.group("Page", "Theme");
    await piece.entry("r:design:change theme fonts");
    await piece.click("Arial", "#autora-pmenu .pm-panel button", "Arial");
    await until("the words in Arial", async () => (await font()) === "Arial,Arial,Arial", 8_000);
    await piece.press(await piece.line(0));
    await piece.page.keyboard.press("End");
    await piece.page.keyboard.type(" Early.");
    const file = async () => unzipSync(new Uint8Array(await (await fetch(`${app.base}/api/officedesk/${piece.session}/data?kind=docx`)).arrayBuffer()));
    await until("both in the file", async () => { const f = await file(); return /Early/.test(strFromU8(f["word/document.xml"]!)) && /<w:rFonts[^>]*w:ascii="Arial"/.test(strFromU8(f["word/styles.xml"]!)); }, 20_000);
    assert.equal(await font(), "Arial,Arial,Arial");
  });
});
