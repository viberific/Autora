/**
 * Learn mode inside the editors (docs/LEARN.md): a lesson rings a control of a document's own menu, in a frame the page cannot look
 * into, and moves on when the person has pressed it; the same in Games, whose editor the page can reach. And the menu's own way to
 * be shown: "Show me how" under what is typed, and, for someone who keeps opening the menu and using nothing, on its own line.
 *
 * Needs the app and the Office editors built; skips without them.
 *
 *   npx tsx tests/ui-learn-frames.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { Locator, Page } from "playwright-core";
import { sleep } from "./e2e-harness";
import { emptySpot as spotOn, workspaceReady } from "./ui-workspace-ready";
import { officeTests, openOffice, until } from "./office-piece";

await officeTests(async ({ app, browser, test }) => {
  const teach = async (s: string, title: string, steps: unknown[]) => {
    app.script.push({ tools: [{ name: "learn_show", args: { title, steps } }] }, { text: "Over to you." });
    await app.turn(s, "show me how");
  };
  const count = (page: Page) => page.locator(".learn-count").innerText().catch(() => "gone");
  /** The ring is round the control, whatever the canvas's zoom. */
  const ringed = async (page: Page, control: Locator) => {
    await until("the ring to be on the control", async () => {
      const ring = await page.locator(".learn-ring").boundingBox(), at = await control.boundingBox();
      return !!ring && !!at && Math.abs(ring.x + 4 - at.x) < 3 && Math.abs(ring.y + 4 - at.y) < 3 && Math.abs(ring.width - 8 - at.width) < 4;
    });
  };

  const doc = await openOffice(app, browser, "docx", { markdown: "# Memo\n\nHello team, the launch is on Friday.\n\nBring a coat.\n" });
  const inDoc = (sel: string) => doc.page.frameLocator(".office-window iframe").locator(sel);

  await test("a control in a document's menu is ringed once the menu is open, and using it moves the lesson on", async () => {
    await teach(doc.session, "Bold words", [{ say: "Right-click the words and press Bold.", target: { label: "Bold" } }, { say: "Then look at All commands.", target: { text: "All commands" } }, { say: "That is it." }]);
    await until("the lesson", async () => (await count(doc.page)) === "1 of 3");
    await sleep(700);
    assert.equal(await doc.page.locator(".learn-ring").count(), 0, "nothing is ringed while the menu is closed");
    await doc.menu(await doc.line(0));
    await ringed(doc.page, inDoc('#autora-pmenu .pm-icons [aria-label="Bold"]'));
    assert.equal(await count(doc.page), "1 of 3", "opening the menu is not using the control");
    await inDoc('#autora-pmenu .pm-icons [aria-label="Bold"]').click();
    await until("the next step", async () => (await count(doc.page)) === "2 of 3");
    await doc.closeMenu();
    await doc.menu(await doc.line(0));
    await ringed(doc.page, inDoc('#autora-pmenu [data-group="All commands"]'));
    await doc.page.click(".learn-x");
    await doc.closeMenu();
  });

  const asked = (what: RegExp) => app.until(doc.session, (e) => e.some((x) => x.kind === "turn.user" && what.test(x.payload.text ?? "")), "the words reached Autora");
  await test("what is typed in the menu can be asked to be shown, after asking for it to be done", async () => {
    let taught = false;
    app.decide = (req) => { if (req.tools.length) taught = req.tools.includes("learn_show"); return { text: "Here is how." }; };
    await doc.menu(await doc.line(0));
    await inDoc("#autora-pmenu .pm-launch-in").fill("two columns here please now");
    assert.deepEqual(await inDoc("#autora-pmenu .pm-askrow:visible").allInnerTexts(), ["Ask Autora: “two columns here please now”", "Show me how: “two columns here please now”"]);
    await doc.page.keyboard.press("ArrowDown");
    await doc.page.keyboard.press("Enter");
    await asked(/Show me how: two columns here please now$/);
    await until("the answer", async () => taught);
    app.decide = null;
  });
  await test("opened three times with nothing used, the menu offers to show; used or ignored, it does not", async () => {
    const offered = async () => { await doc.menu(await doc.line(0)); const yes = await inDoc("#pm-hit-show").isVisible(); await doc.closeMenu(); return yes; };
    assert.deepEqual([await offered(), await offered(), await offered(), await offered(), await offered()], [false, false, false, true, false]);
  });
  await doc.page.close();

  await test("the canvas's own menus have both too", async () => {
    const s = await app.newSession("Board", "build");
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(`${app.base}/?session=${s}`);
    await app.api("POST", `/api/panacea/${s}/open`);
    await page.waitForSelector(".pa-board");
    await workspaceReady(page, { blank: true });
    const spot = await spotOn(page);
    await page.mouse.click(spot.x, spot.y, { button: "right" });
    await page.getByRole("menu", { name: "Board", exact: true }).getByRole("menuitem", { name: /^New/ }).hover();
    await page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem", { name: "Table", exact: true }).click();
    const piece = page.locator(".pa-surface.is-data");
    await piece.locator(".pa-cell").waitFor();
    await page.keyboard.press("Escape");
    const open = async () => { await piece.locator("td").nth(1).click({ button: "right" }); await page.waitForSelector(".pa-board-menu"); };
    const shut = async () => { await page.keyboard.press("Escape"); await page.waitForSelector(".pa-board-menu", { state: "detached" }); };
    for (let i = 0; i < 3; i += 1) { await open(); assert.equal(await page.getByRole("button", { name: "Show me how…" }).count(), 0); await shut(); }
    await open();
    await page.getByRole("button", { name: "Show me how…" }).waitFor();
    await page.locator(".pa-board-menu-ask input").fill("sort by cost");
    await page.getByRole("option", { name: "Show me how: “sort by cost”" }).waitFor();
    await shut().catch(() => undefined);
    await page.close();
  });

  if (!fs.existsSync("dist/gdevelop-editor/index.html")) { console.log("  skip  Games is not built"); return; }
  await test("a control inside Games' editor is ringed and watched directly", async () => {
    const s = await app.newSession("Game", "build");
    await app.api("POST", `/api/game/${s}/open`);
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(`${app.base}/?session=${s}`);
    const frame = "iframe[src^='/gdevelop-editor/']", editor = page.frameLocator(frame);
    await until("the editor", async () => (await editor.locator("button").count()) > 10, 60_000);
    // The Objects panel, as the window's menu opens it.
    await page.locator(frame).evaluate((f: HTMLIFrameElement) => f.contentWindow!.postMessage({ autoraGameCmd: "run", id: "objects" }, location.origin));
    const control = editor.getByRole("button", { name: /Add object/i }).filter({ visible: true }).first();
    await control.waitFor({ timeout: 20_000 });
    const name = (await control.innerText()).trim();
    await teach(s, "In the game", [{ say: "Press it.", target: { label: name } }, { say: "Done." }]);
    await ringed(page, control);
    await control.click();
    await until("the next step", async () => (await count(page)) === "2 of 2");
    await page.close();
  });
});
