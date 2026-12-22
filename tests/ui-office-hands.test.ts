/**
 * What an Office editor cannot do from inside its frame, done with the page's help (docs/PANACEA-SPEC.md S-P7; office/shim/hands.js,
 * src/lib/officeHands.ts, server/officefiles.ts), in the three real editors with a real mouse: Copy and Paste from the menu, the same words,
 * cells or picture on the person's own clipboard; a clipboard the browser keeps to itself, said in words; a picture chosen from the device;
 * a sheet handed over as .csv under the name the person gave it; Print; and a link opened in a tab of its own.
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-hands.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { officeTests, openOffice, until, type OfficePiece } from "./office-piece";
import { pngFixture } from "./png-fixture";

const PICTURE = { name: "harbour.png", mimeType: "image/png", buffer: pngFixture(320, 180) };
const mine = (page: OfficePiece["page"]) => page.evaluate(() => navigator.clipboard.readText());
/** Puts words, or a picture, on the person's clipboard as another program would, and gives the editor the keys again. */
async function fromElsewhere(piece: OfficePiece, what: string | Buffer): Promise<void> {
  await piece.page.evaluate(async (v) => {
    if (typeof v === "string") return navigator.clipboard.writeText(v);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([Uint8Array.from(atob(v.b64), (c) => c.charCodeAt(0))], { type: "image/png" }) })]);
  }, typeof what === "string" ? what : { b64: what.toString("base64") });
  await piece.page.locator(".office-window iframe").first().focus();
}
const note = (piece: OfficePiece) => piece.page.evaluate(() => document.querySelector(".office-how")?.textContent ?? "");

await officeTests(async ({ app, browser, test }) => {
  const open = { look: { viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] } };
  const doc = await openOffice(app, browser, "docx", { markdown: "Hello team, the launch is on Friday.\n\nThe [timetable](https://example.com/times) is there.\n" }, open);
  const sheet = await openOffice(app, browser, "xlsx", { rows: [["Town", "Boats"], ["Amble", 12], ["Craster", 4]] }, open);
  const deck = await openOffice(app, browser, "pptx", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 40, color: "#FFFFFF" }] }] }] }] } }, open);
  const shut = await openOffice(app, browser, "docx", { markdown: "Hello team.\n" });

  /* The clipboard is the machine's, one for all of them: one editor after another. */
  const text = (piece: OfficePiece, i = 0) => piece.frame.evaluate((n) => document.querySelectorAll(".ProseMirror p")[n]?.textContent ?? "", i);
  await test("Documents: Copy puts the picked word on the clipboard, and Paste puts words from elsewhere where the caret is", async () => {
    const at = { x: (await doc.line(0)).x - 15, y: (await doc.line(0)).y }, on = await doc.point(at);
    await doc.page.mouse.dblclick(on.x, on.y);
    await doc.choose(at, "Edit", "copy");
    await until("the word on the clipboard", async () => (await mine(doc.page)).trim() === "Hello", 4_000);
    await fromElsewhere(doc, "Dear ");
    await doc.press(at);
    await doc.page.keyboard.press("Home");
    // About where the caret is: from the keys, which move nothing.
    await doc.page.keyboard.press("Shift+F10");
    await until("the menu", doc.menuUp, 3_000);
    await doc.group("Edit");
    await doc.entry("paste");
    await until("the words in the document", async () => (await text(doc)).startsWith("Dear Hello team"), 4_000);
  });
  await test("Sheets: Copy puts cells on the clipboard as rows, and Paste puts rows from elsewhere into cells of their own", async () => {
    const a2 = await sheet.cell("A2");
    await sheet.press(a2);
    await sheet.press(await sheet.cell("B3"), "left", { shift: true });
    await sheet.choose(a2, "Edit", "copy");
    await until("the cells on the clipboard", async () => (await mine(sheet.page)).replace(/\r/g, "").trim() === "Amble\t12\nCraster\t4", 4_000).catch(async () => { throw new Error(JSON.stringify(await mine(sheet.page))); });
    await fromElsewhere(sheet, "one\ttwo\nthree\tfour");
    const c5 = await sheet.cell("C5");
    await sheet.press(c5);
    await sheet.choose(c5, "Edit", "paste");
    await until("four cells", () => sheet.sheet<boolean>(`return ["C5", "D5", "C6", "D6"].map((c) => s.getRange(c).getDisplayValue()).join() === "one,two,three,four";`), 5_000);
  });
  /** Whether there is a picture in the middle of the slide, where a new one goes: the menu there has the group for it, first. */
  const pictured = async () => { await deck.menu(await deck.slide(640, 360)); await deck.group(); const has = (await deck.shown()).groups[0] === "Picture"; await deck.closeMenu(); return has; };
  await test("Slides: a picture on the clipboard is pasted on the slide", async () => {
    assert.equal(await pictured(), false);
    await fromElsewhere(deck, PICTURE.buffer);
    const empty = await deck.slide(1000, 660);
    await deck.press(empty);
    await deck.choose(empty, "Edit", "paste");
    await until("the picture on the slide", pictured, 8_000);
  });
  await test("a clipboard the browser keeps to itself: Paste says to press Ctrl+V", async () => {
    await shut.choose(await shut.line(0), "Edit", "paste");
    await until("the line that says it", async () => /^Press (Ctrl\+V|⌘V) to paste/.test(await note(shut)), 4_000);
    await shut.page.close();
  });

  await Promise.all([
    (async () => {
      await test("Documents: a link opens in a tab of its own", async () => {
        await doc.page.context().route("https://example.com/**", (r) => r.fulfill({ contentType: "text/html", body: "the times" }));
        const link = await doc.frame.evaluate(() => { const r = document.createRange(), p = document.querySelectorAll(".ProseMirror p")[1]!, w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (w.currentNode.nodeValue === "timetable") r.selectNode(w.currentNode); const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
        const [tab] = await Promise.all([doc.page.context().waitForEvent("page", { timeout: 8_000 }), doc.choose(link, "Link", "c:open hyperlink")]);
        await tab.waitForLoadState();
        assert.equal(tab.url(), "https://example.com/times");
        assert.equal(await tab.evaluate(() => window.opener), null, "a page it opens has no hold on the app");
        await tab.close();
      });
      await test("Documents: Picture asks for a file and puts it in the document", async () => {
        const [chooser] = await Promise.all([doc.page.waitForEvent("filechooser", { timeout: 8_000 }), doc.choose(await doc.line(0), "Insert", "picture")]);
        await chooser.setFiles(PICTURE);
        await until("the picture in the document", () => doc.frame.evaluate(() => (document.querySelector<HTMLImageElement>(".ProseMirror img")?.naturalWidth ?? 0) > 0), 8_000);
      });
      await test("Documents: Print prints its pages, on its own size of paper", async () => {
        await doc.frame.evaluate(() => { window.print = () => { document.documentElement.dataset.printed = [...document.querySelectorAll("style")].map((s) => /@page\s*\{[^}]*\}/.exec(s.textContent ?? "")?.[0] ?? "").join(" ").trim(); window.dispatchEvent(new Event("afterprint")); }; });
        await doc.choose(await doc.line(1), "File", "print");
        // The editor shows its pages first, and prints from there.
        const go = '.modal button, .print-dialog button, [class*="print"] button';
        await until("the paper printed", async () => {
          if (await doc.frame.evaluate(() => "printed" in document.documentElement.dataset)) return true;
          await doc.frame.evaluate((q) => [...document.querySelectorAll<HTMLButtonElement>(q)].find((b) => /^print$/i.test(b.textContent?.trim() ?? "") && b.checkVisibility())?.click(), go);
          return false;
        }, 12_000);
        assert.match(await doc.frame.evaluate(() => document.documentElement.dataset.printed!), /size:\s*[\d.]+(in|px|pt|mm)/);
      });
    })(),
    test("Sheets: Download this sheet as .csv hands over the sheet, under the workbook's own name", async () => {
      const [file] = await Promise.all([sheet.page.waitForEvent("download", { timeout: 10_000 }), sheet.choose(await sheet.cell("A1"), "File", "csv")]);
      assert.match(file.suggestedFilename(), /^things\b.*\.csv$/);
      assert.match(fs.readFileSync(await file.path(), "utf8").replace(/\r/g, ""), /^\ufeff?Town,Boats/);
    }),
    test("Slides: Picture asks for a file and puts it on the slide", async () => {
      // The one pasted before goes first: it lies where this one will.
      await deck.press(await deck.slide(640, 360));
      await deck.page.keyboard.press("Delete");
      await until("no picture", async () => !(await pictured()), 5_000);
      const [chooser] = await Promise.all([deck.page.waitForEvent("filechooser", { timeout: 8_000 }), deck.choose(await deck.slide(1000, 660), "Insert", "picture")]);
      await chooser.setFiles(PICTURE);
      await until("the picture on the slide", pictured, 10_000);
    }),
  ]);
});
