/**
 * A right-click on a misspelt word in a document offers what was meant, at the top of the menu (P2-C1; server/spell.ts, office/shim/docs.js),
 * and a choice changes that word alone, with Undo taking it back. A word that is right offers nothing.
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-spelling.test.ts
 */
import assert from "node:assert/strict";
import { officeTests, openOffice, until } from "./office-piece";

await officeTests(async ({ app, browser, test }) => {
  const doc = await openOffice(app, browser, "docx", { markdown: "We will **recieve** the boats on Friday and bring a coat.\n" });
  const text = () => doc.frame.evaluate(() => document.querySelector<HTMLElement>(".ProseMirror")!.innerText.trim());
  /** The middle of a word as it is drawn. */
  const word = (w: string) => doc.frame.evaluate((find) => {
    const walk = document.createTreeWalker(document.querySelector(".ProseMirror")!, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const i = n.textContent!.indexOf(find);
      if (i < 0) continue;
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + find.length);
      const b = r.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }
    throw new Error(`no "${find}"`);
  }, w);
  const fixes = () => doc.frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-fixes button")].map((b) => b.textContent));

  await test("a misspelt word offers what was meant first, over the quick icons; a word that is right offers nothing", async () => {
    await doc.menu(await word("coat"));
    assert.deepEqual(await fixes(), []);
    await doc.closeMenu();
    await doc.menu(await word("recieve"));
    assert.equal((await fixes())[0], "receive");
  });
  await test("choosing it changes that word and keeps its look; Undo brings it back", async () => {
    await doc.click("receive", "#autora-pmenu .pm-fixes button");
    await until("the word", async () => /will receive the boats on Friday and bring a coat/.test(await text()), 4_000);
    assert.equal(await doc.frame.evaluate(() => document.querySelector(".ProseMirror strong, .ProseMirror [style*='bold'], .ProseMirror b")?.textContent?.trim()), "receive");
    await doc.page.keyboard.press("Control+z");
    await until("the word as it was", async () => /will recieve the boats/.test(await text()), 4_000);
  });
});
