/**
 * History, from a piece's right-click menu (docs/PANACEA-SPEC.md, S-G7), as a person uses it: who changed what and when, the newest first, one
 * press to go back to before any of it, and the same list for a document as for a song. It goes as a menu does.
 *
 * Needs the app and the Office editors built (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-history.test.ts
 */
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { officeTests, openOffice, PHONE, until } from "./office-piece";

const rows = (page: Page) => page.locator(".history li").evaluateAll((all) => all.map((li) => ({ what: li.querySelector("p")!.textContent!, who: li.querySelector("small")!.textContent!.split(" · ")[0]!, acts: [...li.querySelectorAll(".history-act")].map((a) => a.textContent || a.getAttribute("aria-label")!.split(":")[0]!) })));

void officeTests(async ({ app, browser, test }) => {
  const doc = await openOffice(app, browser, "docx", { markdown: "# Trip\n\nWe leave on Friday.\n\nBring a coat.\n" }, { edits: [{ op: "findReplace", find: "Friday", replace: "Saturday" }] });
  const words = () => doc.frame.evaluate(() => document.querySelector(".ProseMirror")!.textContent ?? "");
  const history = async () => { await doc.choose(await doc.line(0), "File", "@versions"); await doc.page.waitForSelector(".history li"); };

  await test("a document's History says what Autora did and what the person typed, with who and when, the newest first", async () => {
    await doc.press(await doc.line(1));
    await doc.page.keyboard.press("End");
    await doc.page.keyboard.type(" And a map.");
    await history();
    await until("the typing in the list", async () => (await rows(doc.page))[0]?.who === "You", 8_000);
    const got = await rows(doc.page);
    assert.match(got[0]!.what, /And a map/);
    assert.equal(got[1]!.who, "Autora");
    assert.match(got[1]!.what, /Saturday/);
    assert.deepEqual(got.map((r) => r.acts), [["Download it as it was before", "Undo"], ["Download it as it was before", "Go back"], []], "the beginning has nothing before it");
    assert.equal(await doc.page.locator(".history").evaluate((el) => { const r = el.getBoundingClientRect(), p = document.querySelector('.pw-engine[data-engine="pages"]')!.getBoundingClientRect(); return r.right <= p.right && r.top >= p.top; }), true, "it stands over its own piece");
  });

  await test("going back to before Autora's change takes what came after with it, and can itself be taken back; the list stays open", async () => {
    await doc.page.locator(".history li").nth(1).getByRole("button", { name: "Go back" }).click();
    await until("the document as it was", async () => /leave on Friday/.test(await words()) && !/map/.test(await words()));
    await until("the going back in the list", async () => /^Went back to before: /.test((await rows(doc.page))[0]!.what));
    await doc.page.locator(".history li").first().getByRole("button", { name: "Undo" }).click();
    await until("both back", async () => /leave on Saturday/.test(await words()) && /And a map/.test(await words()));
  });

  await test("a press beside it puts it away, and so does Escape", async () => {
    await doc.page.mouse.click(700, 700);
    await until("it to go", async () => (await doc.page.locator(".history-layer").count()) === 0, 3_000);
    await history();
    await doc.page.keyboard.press("Escape");
    await until("it to go", async () => (await doc.page.locator(".history-layer").count()) === 0, 3_000);
  });
  await doc.page.context().close();

  await test("a workbook on a phone: a finger held opens the menu, History says which cell, and going back puts it back where the person is, the editor not opened again", async () => {
    const book = await openOffice(app, browser, "xlsx", { rows: [["Item", "Price"], ["Train", 40], ["Hotel", 120]] }, { look: PHONE });
    const a3 = () => book.sheet<string>('return String(s.getRange("A3").getValue());');
    app.script.push({ tools: [{ name: "office_edit", args: { file: "things.xlsx", cells: [{ cell: "A3", value: "Tent" }] } }] }, { text: "Done." });
    await app.turn(book.session, "a tent instead");
    await until("Autora's change on the sheet", async () => (await a3()) === "Tent", 20_000);
    await book.choose(await book.cell("A2"), "File", "@versions");
    await book.page.waitForSelector(".history li");
    assert.match((await rows(book.page))[0]!.what, /A3 from "Hotel" to "Tent"/);
    await book.page.locator(".history li").first().getByRole("button", { name: "Undo" }).tap();
    await until("the cell as it was", async () => (await a3()) === "Hotel", 20_000);
    await book.page.context().close();
  });

  await test("a long workbook stays where the person is looking, and on the cell they are on, when Autora changes it and when they go back", async () => {
    const book = await openOffice(app, browser, "xlsx", { rows: [["Row", "N"], ...Array.from({ length: 90 }, (_, i) => [`Row ${i + 1}`, i])] });
    await book.sheet("s.getRange('B68').activate(); s.scrollToCell(60, 0);");
    const at = () => book.sheet<string>("const a = b.getActiveRange(); return s.getScrollState().sheetViewStartRow + ' ' + a.getA1Notation() + ' ' + s.getRange('B70').getValue();");
    await until("the place", async () => (await at()) === "60 B68 68");
    app.script.push({ tools: [{ name: "office_edit", args: { file: "things.xlsx", cells: [{ cell: "B70", value: 555 }] } }] }, { text: "Done." });
    await app.turn(book.session, "change B70");
    await until("Autora's change, seen from the same place", async () => (await at()) === "60 B68 555", 15_000).catch(async (e) => { throw new Error(`${String(e)}: ${await at()}`); });
    await book.choose({ x: 260, y: 220 }, "File", "@versions");
    const there = (await at()).split(" ")[1]!;
    await book.page.locator(".history li").first().getByRole("button", { name: "Undo" }).click();
    await until("it gone again, from the same place", async () => (await at()) === `60 ${there} 68`, 15_000).catch(async (e) => { throw new Error(`${String(e)}: ${await at()}`); });
    await book.page.context().close();
  });

  await test("a song on a phone has the same list, as wide as the screen allows, and Undo there takes Autora's drums off again", async () => {
    const s = await app.newSession("Song", "build");
    await app.api("POST", `/api/panacea/${s}/open`);
    await app.api("POST", `/api/studio/${s}/open`);
    app.script.push({ tools: [{ name: "studio_make", args: { kind: "chords", progression: "Am F C G", bars: 4 } }] }, { tools: [{ name: "studio_make", args: { kind: "drums" } }] }, { text: "Done." });
    await app.turn(s, "a song");
    const page = await (await browser.newContext(PHONE)).newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".st-window .st-transport", { timeout: 20_000 });
    const tracks = async () => ((await app.api("GET", `/api/studio/${s}/doc`)).body.doc.tracks as { name: string }[]).map((t) => t.name);
    assert.equal((await tracks()).length, 2);
    await page.locator(".st-window .st-transport").evaluate((el) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.right - 20, clientY: r.y + 10, button: 2 })); });
    await page.locator(".pa-board-menu-bar").getByRole("button", { name: "More" }).click();
    await page.locator(".pa-board-menu-ask input").fill("history");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".history li");
    const got = await rows(page);
    assert.match(got[0]!.what, /^Added the track Drums/, "in plain words, not the agent's own account of it");
    assert.equal(got[0]!.who, "Autora");
    await page.locator(".history").evaluate((el) => Promise.all(el.getAnimations().map((x) => x.finished)).then(() => undefined));
    const box = (await page.locator(".history").boundingBox())!, act = (await page.locator(".history-act").first().boundingBox())!;
    assert.ok(box.x >= 8 && box.x + box.width <= 390 - 8 && act.height >= 44, `inside the screen, with room for a finger: ${JSON.stringify([box, act])}`);
    await page.locator(".history li").first().getByRole("button", { name: "Undo" }).tap();
    await until("the drums off", async () => (await tracks()).length === 1);
    await page.context().close();
  });
});
