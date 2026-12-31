/**
 * Pages, the things a test drive found broken (2026-11-30), in a real browser with the real editor: the editor's own floating "Ask AI" is
 * not on the page when words are picked (Ask Autora, in the menu, is the one way); Bullets and Numbering are shown pressed only in a list of
 * that kind; a document opens at its top; the ruler comes and goes from the menu; on a phone there is no bar, the zoom pill's buttons are fingertip-sized even scaled down
 * by the board, and Rename in its menu brings the document's name in to be changed (DO-7). And a Word
 * document's bullets are drawn whatever font stands in for Word's Symbol (2026-12-23, office/patches/0013).
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-docs-fixes.test.ts
 */
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import type { Frame } from "playwright-core";
import { officeMenuPick, sleep } from "./e2e-harness";
import { officeTests, openOffice, PHONE, until } from "./office-piece";

const MEMO = { markdown: "# Memo\n\nHello team.\n\nBring a coat.\n" };

/** A list as Word writes one: its bullet is the character F0B7 of the font Symbol, which only Windows and macOS have. */
function wordsBullets(): Uint8Array {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const item = (words: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${words}</w:t></w:r></w:p>`;
  return zipSync(Object.fromEntries(Object.entries({
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${TYPE}.document.main+xml"/><Override PartName="/word/numbering.xml" ContentType="${TYPE}.numbering+xml"/></Types>`,
    "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/numbering" Target="numbering.xml"/></Relationships>`,
    "word/numbering.xml": `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="\uF0B7"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    "word/document.xml": `<w:document ${W}><w:body><w:p><w:r><w:t>What to bring</w:t></w:r></w:p>${item("A coat")}${item("A torch")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`,
  }).map(([name, xml]) => [name, strToU8(head + xml)])));
}

await officeTests(async ({ app, browser, test }) => {
  const doc = await openOffice(app, browser, "docx", MEMO);
  const phone = await openOffice(app, browser, "docx", MEMO, { look: PHONE });
  const { frame, page } = doc;

  const desktop = async () => {
    await test("a document opens at its top: fitting the page to its piece does not scroll it", async () => {
      assert.equal(await frame.evaluate(() => document.querySelector(".editor-scroll")!.scrollTop), 0);
    });

    const at = await doc.line(0);
    await test("the editor's own floating Ask AI is never drawn when words are picked", async () => {
      await doc.press(at);
      await page.keyboard.press("Control+A");
      await sleep(800);
      assert.equal(await frame.evaluate(() => [...document.querySelectorAll(".ai-ask-trigger, .ai-ask-pop")].filter((el) => getComputedStyle(el).display !== "none" && el.getBoundingClientRect().width > 0).length), 0);
    });

    await test("plain text has neither Bullets nor Numbering pressed; each is once it is used, and only that one", async () => {
      await doc.press(at);
      await doc.menu(at);
      const pressed = async () => (await doc.shown()).pressed.filter((id) => ["bullets", "numbering"].includes(id)).join();
      assert.equal(await pressed(), "");
      for (const [id, then] of [["bullets", "bullets"], ["numbering", "numbering"], ["numbering", ""]] as const) {
        await doc.entry(id);
        await until(`${then || "neither"} pressed`, async () => (await pressed()) === then, 4_000);
      }
      assert.equal(await doc.menuUp(), true, "the menu is there all the while");
      await doc.closeMenu();
    });

    await test("Ruler, in Page's View, shows the ruler and puts it away again", async () => {
      const rulers = () => frame.evaluate(() => [...document.querySelectorAll(".ruler")].filter((el) => el.checkVisibility()).length);
      const before = await rulers();
      await doc.choose(at, "Page", "View", "ruler");
      await until("the ruler to change", async () => (await rulers()) !== before, 5_000);
      await doc.closeMenu();
      await doc.choose(at, "Page", "View", "ruler");
      await until("the ruler to change back", async () => (await rulers()) === before, 5_000);
      await doc.closeMenu();
    });
    await test("the comments pane stands beside the page: nothing of it is covered, and adding a comment moves nothing", async () => {
      await page.locator('.pw-handle button[aria-label^="Maximise"], .pw-jump-dock button[aria-label^="Maximise"]').first().click();
      await until("a window wide enough for both", async () => (await frame.evaluate(() => window.innerWidth)) >= 800);
      await sleep(500);
      const words = await frame.evaluate(() => { const r = document.createRange(), p = [...document.querySelectorAll(".ProseMirror p")].find((n) => /coat/.test(n.textContent!))!; r.selectNodeContents(p); const b = r.getBoundingClientRect(); return { x: b.right - 12, y: b.y + b.height / 2 }; });
      const on = await doc.point(words);
      await page.mouse.dblclick(on.x, on.y);
      await doc.choose(words, "Review", "comment");
      const places = () => frame.evaluate(() => {
        const side = document.querySelector("aside.comments-pane")!.getBoundingClientRect(), paper = document.querySelector(".doc-page")!.getBoundingClientRect();
        return { pane: Math.round(side.left), right: Math.round(paper.right), width: Math.round(paper.width), balloons: document.querySelectorAll(".page-margin-annotations .comment-bubble, .has-markup-area").length };
      });
      await until("the page beside the pane", async () => { const p = await places(); return p.right <= p.pane && p.width > 300; });
      await sleep(600);
      const before = await places();
      await page.keyboard.type("Which coat?");
      await page.keyboard.press("Control+Enter");
      await until("the comment", async () => frame.evaluate(() => /Which coat\?/.test(document.querySelector("aside.comments-pane")!.textContent!) && !document.querySelector(".comment-compose")));
      await sleep(1200);
      assert.deepEqual(await places(), before, "the page is where it was, and the comment is said once");
      // Find has the same corner of the window, so it stands beside the pane too.
      await page.mouse.click(on.x, on.y);
      await page.keyboard.press("Control+f");
      await until("Find beside the pane", async () => frame.evaluate(() => {
        const find = document.querySelector(".find-panel")?.getBoundingClientRect(), side = document.querySelector("aside.comments-pane")!.getBoundingClientRect();
        return !!find && find.width > 100 && find.right <= side.left;
      }));
      await page.keyboard.press("Escape");
      await frame.locator(".comments-pane-close").click();
      await until("the page has the room again", async () => frame.evaluate(() => document.querySelectorAll(".has-markup-area").length === 1));
      await page.locator('.pw-handle button[aria-label^="Restore"]').first().click();
      await sleep(500);
    });

    await test("a Word document's bullets are drawn, whatever font stands in for Word's Symbol", async () => {
      const session = await app.newSession("Bullets", "build");
      const res = await fetch(`${app.base}/api/panacea/${session}/import?name=bring.docx`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: new Uint8Array(wordsBullets()) });
      assert.ok(res.ok, await res.text());
      await page.goto(`${app.base}/?session=${session}`);
      const editor = (): Frame | undefined => page.frames().find((f) => f.url().includes("/office-app/"));
      await until("the list", async () => (await editor()!.locator(".ProseMirror .doc-li").count()) === 2, 40_000);
      const [shown, ink] = await editor()!.evaluate(() => {
        const mark = getComputedStyle(document.querySelector(".ProseMirror .doc-li")!, "::before"), text = mark.content.replace(/^"|"$/g, "");
        const c = document.createElement("canvas"); c.width = c.height = 80;
        const g = c.getContext("2d")!; g.font = `40px ${mark.fontFamily}`; g.fillText(text, 20, 60);
        return [`${[...text].map((ch) => ch.codePointAt(0)!.toString(16)).join(" ")} in ${mark.fontFamily}`, g.getImageData(0, 0, 80, 80).data.filter((v, i) => i % 4 === 3 && v > 100).length] as const;
      });
      assert.ok(ink > 20, `the bullet leaves ink: ${ink} dots, ${shown}`);
    });
    await page.close();
  };

  const onPhone = async () => {
    await test("on a phone nothing stands over the page but the zoom pill: the menu is a long press away (docs/PANACEA-SPEC.md, S-M1)", async () => {
      const over = await phone.frame.evaluate(() => [".ribbon", ".title-row", "footer.status-bar", "#autora-pmenu", ".rail"].filter((q) => { const el = document.querySelector(q), r = el?.getBoundingClientRect(); return !!r && r.width > 2 && r.height > 2 && el!.checkVisibility({ visibilityProperty: true, opacityProperty: true }); }));
      assert.deepEqual(over, []);
    });

    await test("on a phone the zoom pill's buttons are fingertip-sized, even scaled down by the board", async () => {
      const sizes = await phone.frame.evaluate(() => [...document.querySelectorAll("#autora-docs-zoom button")].map((b) => { const r = b.getBoundingClientRect(); return [r.width, r.height] as const; }));
      assert.equal(sizes.length, 3);
      /* In the editor's own page the pill is drawn at its CSS size; the board then scales the whole window (about 0.85), so these must be
         big enough that what is on the screen is still over a fingertip's 32px. */
      for (const [w, h] of sizes) assert.ok(w >= 40 && h >= 40, `${Math.round(w)}x${Math.round(h)} is a fingertip even at 0.85 scale`);
    });

    await test("on a phone there is no window bar: Rename in the menu makes the document's name in the header a field, and Enter puts the new name there (DO-7, S-F6)", async () => {
      const p = phone.page;
      assert.equal(await p.locator(".office-window .pdf-bar, .office-window .office-title").count(), 0, "no bar and no name field");
      const name = p.locator("header.top .pw-handle-name"), input = p.locator("header.top .pw-handle-input");
      assert.equal((await name.textContent())?.trim(), "things");
      assert.equal(await name.isVisible(), true, "its name is in the header, over its card");
      await officeMenuPick(phone.frame, "@rename");
      await until("the field, in view and typed into", async () => input.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return document.activeElement === el && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }), 5_000);
      await input.fill("Launch plan");
      await input.press("Enter");
      await until("the window to carry the new name", async () => {
        const wins = (await app.api("GET", `/api/officedesk/${phone.session}`)).body.windows as { kind: string; name: string }[];
        return wins.find((w) => w.kind === "docx")?.name === "Launch plan.docx";
      }, 20_000);
      await until("the handle to take it", async () => (await name.textContent())?.trim() === "Launch plan");
      assert.equal(await input.count(), 0, "a name again, not a field");
    });
    await phone.page.close();
  };
  await Promise.all([desktop(), onPhone()]);
});
