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
    low: [...(panels.at(-1)?.querySelectorAll<HTMLElement>(":is(.pm-row > button:not(.pm-pin), .pm-bar button)") ?? [])].filter((b) => b.offsetWidth).map((b) => Math.round(b.getBoundingClientRect().height)).filter((h) => h < 40),
    keyboard: !!document.activeElement?.closest("input, textarea, [contenteditable='true']"),
  };
});

/** Near the foot of the editor's room as it is now, which is shorter than the phone: its card ends above the conversation, or above the open menu. */
const foot = async (piece: OfficePiece, x = 70): Promise<Spot> => ({ x, y: (await piece.frame.evaluate(() => Math.min(innerHeight, ...[...document.querySelectorAll("#autora-pmenu .pm-panel")].map((m) => m.getBoundingClientRect().top)))) - 54 });

/** The dialog that is open: its title, what of it is past the phone's edges, what lies over it, and whether its own buttons can be pressed where they are. */
const dialog = (piece: OfficePiece) => piece.frame.evaluate(() => {
  const top = [...document.querySelectorAll<HTMLElement>(".modal, [role='dialog'], .find-panel")].filter((e) => e.offsetWidth).at(-1);
  if (!top) return null;
  const r = top.getBoundingClientRect(), bad: string[] = [], said = (e: HTMLElement) => (e.innerText || e.getAttribute("aria-label") || e.getAttribute("placeholder") || e.tagName).split("\n")[0]!;
  if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) bad.push(`the dialog: ${[r.left, r.top, r.right, r.bottom].map(Math.round)} of ${innerWidth}x${innerHeight}`);
  for (const e of top.querySelectorAll<HTMLElement>("button, input, select, textarea")) {
    if (!e.offsetWidth || e.closest("table")) continue; // a table of numbers scrolls sideways in its own frame
    const b = e.getBoundingClientRect();
    if (b.left < r.left || b.right > r.right + 1) bad.push(`past its edge: ${said(e)}`);
  }
  for (const e of top.querySelectorAll<HTMLElement>(":is(.modal-actions, .dialog-actions) button")) {
    const b = e.getBoundingClientRect(), hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    if (!hit || !e.contains(hit)) bad.push(`out of reach: ${said(e)}`);
  }
  // Find stands over the page, which goes on being used beside it: only what lies on it is over it.
  const whole = !!top.closest(".modal-backdrop, .dialog-backdrop"), on = (b: DOMRect) => b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
  for (const e of document.querySelectorAll<HTMLElement>("#autora-touch .ps-handle, #autora-docs-zoom")) if (e.checkVisibility() && (whole || on(e.getBoundingClientRect()))) bad.push(`over it: ${e.id || e.className}`);
  return { title: top.innerText.split("\n")[0], bad };
});

await officeTests(async ({ app, browser, test }) => {
  const doc = await openOffice(app, browser, "docx", { markdown: `# Memo\n\nHarbour lights along the quay.\n\n${"Another line of the memo, long enough to fill a phone.\n\n".repeat(140)}` }, { look: PHONE });
  const sheet = await openOffice(app, browser, "xlsx", { rows: [["Town", "Boats"], ["Amble", 12], ["Craster", 4]] }, { look: PHONE });
  const deck = await openOffice(app, browser, "pptx", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 40, color: "#FFFFFF" }] }] }] }] } }, { look: PHONE });

  const same = async (name: string, piece: OfficePiece, at: Spot, beside: () => Promise<Spot>, group: string) => {
    await test(`${name}: a tap opens no menu, a press held does, in reach and with no keyboard`, async () => {
      await piece.tap(at);
      await sleep(500);
      assert.equal(await piece.menuUp(), false);
      await piece.menu(at);
      await sleep(250);
      assert.equal(await piece.menuUp(), true, "it is still there after the finger is lifted");
      assert.deepEqual(await laid(piece), { outside: [], low: [], keyboard: false });
      const icons = (await piece.shown()).icons;
      assert.ok(icons.length > 1 && icons.length <= 7, `a bar of seven tools at most (S-F2b): ${icons.join(", ")}`);
      await piece.click("More", "#autora-pmenu .pm-to-more");
      await sleep(250);
      assert.deepEqual(await laid(piece), { outside: [], low: [], keyboard: false }, "under More");
      const root = (await piece.shown()).groups;
      assert.ok(root.includes(group) && !root.includes("All commands"), `every group is under More (S-F2b): ${root.join(", ")}`);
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
      await piece.tap(await beside());
      await until("the menu to go", async () => !(await piece.menuUp()), 3_000);
    });
  };

  /** Opens each (the way through the groups to its entry) and looks at it, then puts it away as its own Cancel, Close or × does. */
  const fits = (name: string, piece: OfficePiece, at: () => Promise<Spot>, ways: string[][]) => test(`${name}: a dialog is no wider or taller than the phone, with its buttons in reach and nothing over it`, async () => {
    const bad: Record<string, string[]> = {};
    for (const way of ways) {
      await piece.choose(await at(), ...way);
      await until(`the dialog of ${way.at(-1)}`, async () => !!(await dialog(piece)), 6_000);
      await sleep(250);
      const now = (await dialog(piece))!;
      if (now.bad.length) bad[now.title!] = now.bad;
      await piece.frame.evaluate(() => { const all = [...document.querySelectorAll<HTMLElement>(":is(.modal-actions, .dialog-actions) button, .find-panel button")]; (all.find((b) => /^(Cancel|Close)$/.test(b.innerText.trim())) ?? all.find((b) => /close/i.test(b.className + b.getAttribute("aria-label"))))!.click(); });
      await until("the dialog to go", async () => !(await dialog(piece)), 3_000);
    }
    assert.deepEqual(bad, {});
  });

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
      await test("Documents: after a dialog is put away the menu has every command it had", async () => {
        const has = async () => { const all = await doc.frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-panel")].at(-1)!.textContent ?? ""); await doc.closeMenu(); return /Paragraph settings/.test(all); };
        await doc.menu(word); await doc.group("Paragraph");
        assert.equal(await has(), true);
        await doc.choose(word, "Text", "c:font…");
        await until("the dialog", async () => !!(await dialog(doc)), 5_000);
        await doc.click("Cancel", ".modal-actions button", "Cancel");
        await until("the dialog to go", async () => !(await dialog(doc)), 3_000);
        await doc.menu(word); await doc.group("Paragraph");
        assert.equal(await has(), true, "with nothing in the window holding the caret, the document is still asked for its own commands");
      });
      await fits("Documents", doc, async () => word, [["Text", "c:font…"], ["Paragraph", "c:paragraph…"], ["Insert", "r:insert:chart"], ["Find & replace", "replace"], ["File", "print"]]);
      await test("Documents: a finger that moves scrolls the pages and opens nothing", async () => {
        const top = () => doc.frame.evaluate(() => document.querySelectorAll(".ProseMirror p")[0]!.getBoundingClientRect().y);
        const before = await top();
        await doc.tap({ x: 200, y: (await foot(doc)).y - 40 }, 30, { x: 200, y: 200 });
        await sleep(700);
        assert.ok((await top()) < before - 60, `${before} to ${await top()}`);
        assert.equal(await doc.menuUp(), false);
        // Back at the top for what follows, and at rest: a page still gliding from the swipe takes the next press as a stop.
        let still = 0;
        await until("the page at rest at its top", async () => {
          const at = await doc.frame.evaluate(() => { const s = document.querySelector(".editor-scroll")!, was = s.scrollTop; s.scrollTop = 0; return was; });
          still = at === 0 ? still + 1 : 0;
          await sleep(100);
          return still >= 4;
        }, 6_000);
      });
      await test("Documents: a tap on the menu straight after the lift is heard: the field takes the caret, and the words typed find a command", async () => {
        const now = await doc.line(0);
        await doc.menu({ x: now.x - 10, y: now.y });
        await doc.click("More", "#autora-pmenu .pm-to-more");
        await doc.click("the field", ".pm-launch-in");
        await until("the caret in the field", () => doc.frame.evaluate(() => document.activeElement?.className === "pm-launch-in"), 2_000);
        await doc.page.keyboard.type("table");
        await until("Table found", () => doc.frame.evaluate(() => document.querySelector("#autora-pmenu .pm-hitrow")?.getAttribute("data-hit") === "table"), 3_000);
        await doc.closeMenu();
      });
      // Clear of the handles at the ends of the word that is still picked: a tap on one opens the menu again (S-F5).
      await same("Documents", doc, await doc.line(9), () => foot(doc, 330), "Text");
      const caret = () => doc.frame.evaluate(() => {
        const e = (document.querySelector(".ProseMirror") as unknown as { editor: { state: { selection: { from: number; to: number; $from: { parent: { textContent: string } } } } } }).editor.state.selection;
        return { at: e.from, picked: e.to - e.from, words: e.$from.parent.textContent, top: Math.round(document.querySelector(".editor-scroll")!.scrollTop) };
      });
      const handle = () => doc.spot(".ps-handle.ps-caret");
      await test("Documents: a press held on the caret's handle picks the word under the finger and opens the menu; a tap on it puts the caret there (S-F4, S-F5)", async () => {
        await sleep(500);
        const [here, next] = [await doc.line(14), await doc.line(15)];
        await doc.tap(here);
        await until("the caret's handle", async () => !!(await handle()), 3_000);
        const under = (await handle())!;
        assert.ok(Math.abs(under.y - next.y) < 30 && Math.abs(under.x - here.x) < 30, `the handle hangs over the next words (${JSON.stringify({ under, next })})`);
        await doc.menu({ x: under.x, y: next.y });
        assert.ok((await caret()).picked > 2, "the word under the finger is picked");
        await doc.closeMenu();
        await doc.tap(await foot(doc));
        await sleep(500);
        await doc.tap(here);
        await until("the caret's handle again", async () => !!(await handle()), 3_000);
        const before = await caret();
        await doc.tap({ x: (await handle())!.x, y: next.y });
        await until("the caret in the next line", async () => { const now = await caret(); return now.picked === 0 && now.at > before.at + 10; }, 3_000);
        assert.equal(await doc.menuUp(), false, "a tap opens no menu");
      });

      await test("Documents: a tap inside picked words puts the caret there, and a tap that puts the menu away keeps them (S-F5)", async () => {
        const on = await doc.line(15);
        await doc.menu(on);
        const word = (await caret()).picked, panel = await doc.frame.evaluate(() => { const r = document.querySelector("#autora-pmenu .pm-panel")!.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); });
        assert.ok(on.y < panel[1]! || on.y > panel[3]!, `the words are clear of the menu: ${JSON.stringify({ on, panel })}`);
        assert.ok(word > 2, "a word is picked");
        await doc.tap(on, 160); // as long as a tap often is: the browser's mouse press for it comes at the lift
        await until("the menu gone", async () => !(await doc.menuUp()), 3_000);
        await sleep(500);
        assert.equal((await caret()).picked, word, "the tap put the menu away and nothing else");
        await doc.tap(on);
        await until("a caret where the word was picked", async () => (await caret()).picked === 0, 2_000);
        await until("the caret's handle", async () => !!(await handle()), 2_000);
        assert.equal(await doc.menuUp(), false);
      });
      await test("Documents: given the caret as it opens, a document stays at its top, wherever the editor's own caret was left by the loading", async () => {
        await sleep(700);
        await doc.frame.evaluate(() => {
          const e = (document.querySelector(".ProseMirror") as unknown as { editor: { state: { doc: { content: { size: number } } }; commands: { setTextSelection(at: number): void } } }).editor;
          e.commands.setTextSelection(e.state.doc.content.size);
          (document.activeElement as HTMLElement | null)?.blur();
          getSelection()!.removeAllRanges();
          document.querySelector(".editor-scroll")!.scrollTop = 0;
        });
        await sleep(400);
        await doc.page.evaluate(() => { const f = document.querySelector<HTMLIFrameElement>(".office-window iframe")!; f.focus(); f.contentWindow!.postMessage({ type: "autora:office-push", op: "focus", payload: {} }, "*"); });
        // Waited for, not timed: on a busy machine the editor answers later. Then a moment more, for a scroll that would follow.
        await until("the caret at the document's first words", async () => (await caret()).words === "Memo", 8_000);
        await sleep(500);
        const now = await caret();
        assert.deepEqual([now.words, now.top], ["Memo", 0], JSON.stringify(now));
      });
    })(),
    (async () => {
      const b2 = await sheet.cell("B2");
      await same("Sheets", sheet, b2, () => foot(sheet), "Cell");
      await test("Sheets: the press held picks the cell under it, and Bold is about that cell", async () => {
        await sheet.menu(await sheet.cell("A3"));
        await sheet.entry("bold");
        await until("the cell in bold", () => sheet.sheet<boolean>(`return s.getRange("A3").getCellStyleData()?.bl === 1 && s.getRange("B2").getCellStyleData()?.bl !== 1;`), 4_000);
        await sheet.closeMenu();
      });
      await fits("Sheets", sheet, () => sheet.cell("B2"), [["Cell", "fmtcells"], ["Insert", "r:insert:icons"], ["Formula", "Names", "r:formulas:name manager"], ["Data", "Filter", "r:data:advanced"]]);
    })(),
    (async () => {
      const box = await deck.slide(380, 160);
      await same("Slides", deck, box, () => deck.slide(1100, 640), "Slide");
      await test("Slides: the press held picks the box under it, and the menu has the group for it", async () => {
        await deck.menu(box);
        await deck.group();
        assert.equal((await deck.shown()).groups[0], "Shape");
        await deck.closeMenu();
      });
      await fits("Slides", deck, () => deck.slide(1100, 640), [["Insert", "r:insert:equation"], ["File", "print"]]);
    })(),
  ]);
});
