/** One real spatial scene on desktop and phone; root Music/native engines need no embedded editor build. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { emptySpot, focusWork, openWorkButtons, openWorkMenu, showBoard } from "./ui-workspace-ready";

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no configured browser here"); return; }
  if (!fs.existsSync(path.join("dist", "index.html"))) { console.log("  skip  no app build here"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe });
  const page = await browser.newPage();
  let passed = 0;
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      // A phone's sheet retracts by its handle, a slider that drag or arrow keys move. A desktop's conversation is a column beside
      // the canvas: it never retracts, and never lies over the work.
      const phone = viewport.width < 680;
      const sheet = page.getByRole("slider", { name: "Conversation size", exact: true });
      const retract = async () => { if (phone) await sheet.press("Home"); };
      const show = async () => { if (phone) await sheet.press("ArrowUp"); };
      const session = await app.newSession("Spatial workspace", "build");
      await page.goto(`${app.base}/?session=${session}`);
      // The canvas is there from the chat's start (S-C1, CV-9): nothing is pressed to open it, and the composer has no wrench.
      assert.equal(await page.getByRole("button", { name: "Panacea capabilities", exact: true }).count(), 0, "no capability chooser (S-C3b)");
      await page.waitForFunction(async (sid) => (await (await fetch(`/api/panacea/${sid}`)).json()).open === true, session, { timeout: 15_000 });
      const workspace = page.getByRole("region", { name: "Panacea workspace", exact: true });
      await workspace.waitFor();
      const dock = page.getByRole("navigation", { name: "Jump to work" });
      const jumpTo = (name: string) => focusWork(page, name), showAll = async () => {
        if (phone) return showBoard(page);
        await openWorkButtons(page);
        await dock.getByRole("button", { name: "Show all work", exact: true }).click();
      };
      // The dock is always there (S-C1, CV-1), as a phone's list in the header is; a blank canvas has no piece in either to go to.
      if (phone) {
        const list = await openWorkMenu(page);
        assert.equal(await list.locator("[data-go]").count(), 0, "a blank canvas has nothing to go to");
        await page.keyboard.press("Escape");
        await list.waitFor({ state: "detached" });
      } else {
        await dock.waitFor();
        assert.equal(await dock.locator("[data-jump]").count(), 0, "a blank canvas has nothing to jump to");
      }
      assert.equal(await workspace.getByRole("combobox").count(), 0, "no replacement tab/mode selector");
      await app.api("POST", `/api/studio/${session}/open`);
      const music = workspace.locator('[data-engine="studio"]');
      await music.waitFor();
      await page.waitForTimeout(500); // it has just arrived with the work, and settles in
      if (phone) assert.equal(await dock.count(), 0, "no dock over a phone's work: the header's list has its place");
      else {
        await dock.waitFor();
        assert.equal(await dock.count(), 1, "the jump dock is outside the transformed world, not copied into each surface");
        await openWorkButtons(page);
        const jump = dock.getByRole("button", { name: "Jump to Music", exact: true });
        const first = await jump.boundingBox();
        await page.waitForTimeout(250);
        const last = await jump.boundingBox();
        assert.ok(first && last && Math.abs(first.x - last.x) < 1 && Math.abs(first.y - last.y) < 1, "jump controls do not move with the camera");
      }
      await jumpTo("Music");
      // Music is a piece with no bar on a phone too (MD-2, DO-7): its handle carries the song's name, and F2 renames.
      const handle = phone ? page.locator(".top .pw-handle") : music.locator(".pw-handle");
      const name = handle.locator(".pw-handle-name");
      await name.focus();
      await name.press("F2");
      await handle.locator(".pw-handle-input").fill("My work remains in the scene");
      await handle.locator(".pw-handle-input").press("Enter");
      const nameNow = () => name.innerText();
      await music.evaluate((node) => node.setAttribute("data-kept-work", "yes"));
      app.script.push({ tools: [
        { name: "panacea_surface", args: { board: "Project notes" } },
      ] });
      app.script.push({ text: "The notes are ready." });
      // Visible work: the document and the three panels that come with it are made by hand, at a person's pace.
      await app.turn(session, "open my project notes", 90_000);
      const thread = page.locator(".conversation-flow .thread");
      await thread.evaluate((node) => node.setAttribute("data-history-kept", "yes"));
      // The plan is at the message box while the agent works by it, and only then.
      const todo = page.locator(".conversation-flow__todos .todo-dock");
      app.script.push({ tools: [{ name: "todo", args: { todos: ["Review the notes", "Arrange the music"] } }] }, { hang: true });
      await app.say(session, "what is left?");
      await todo.waitFor();
      await retract();
      assert.equal(await thread.getAttribute("data-history-kept"), "yes", "retracting keeps the original history viewport mounted");
      assert.equal(await todo.isVisible(), true, "TODO stays attached to the entry when chat retracts");
      await app.api("POST", `/api/sessions/${session}/interrupt`);
      await todo.waitFor({ state: "detached" });
      if (phone) await page.waitForTimeout(700); // at rest: what follows is one glide, from its first frame
      await page.evaluate(`(() => { const seen = window.__covered = []; const end = performance.now() + 900; const box = (s) => document.querySelector(s).getBoundingClientRect();
        // After each frame has been painted, so what is read is what was seen.
        const tick = () => setTimeout(() => { seen.push(Math.round(box("${phone ? ".is-max" : ".pw-dock"}").bottom - box(".conversation-flow").top)); if (performance.now() < end) requestAnimationFrame(tick); }); tick(); })()`);
      await show();
      if (phone) {
        await page.waitForTimeout(1_000);
        const covered = await page.evaluate("window.__covered") as number[];
        assert.ok(Math.max(...covered) <= 0, `the piece in hand ends above the conversation all the way up, which never covers it (${covered.join(" ")})`);
      }
      if (!phone) await page.evaluate(`document.querySelector(".pw-jump-dock [aria-label='Show all work']").scrollIntoView({ block: "center", inline: "center" })`);
      assert.equal(await page.evaluate(`document.querySelector(".chat-view").scrollLeft`), 0, "buttons waiting behind the edge never pull the chat aside");
      assert.equal(await page.getByRole("textbox", { name: "Ask Autora", exact: true }).count(), 1, "there is only one main entry");
      assert.equal(await page.getByRole("separator", { name: "Resize the conversation" }).count(), phone ? 0 : 1, "a desktop's conversation is a column with one edge to pull; a phone's is a sheet");
      assert.equal(await workspace.locator('[data-engine="work"]').count(), 0, "activity is contracted in conversation, not a world card");
      for (const header of await page.locator(".conversation-flow .steps-top").all()) assert.equal(await header.getAttribute("aria-expanded"), "false");
      // The canvas has no document of its own (docs/PANACEA-SPEC.md, S-D2): a board stands in as native work.
      const documentCard = workspace.locator(".pa-surface.is-board");
      await documentCard.waitFor();
      await showAll();
      await page.waitForTimeout(500); // from the piece that had a phone's room, the camera glides out
      const allVisible = await workspace.locator(".pa-board").evaluate((node) => {
        const view = node.getBoundingClientRect();
        return Array.from(node.querySelectorAll(".pa-surface,.pw-engine")).every((work) => {
          const rect = work.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && rect.left >= view.left - 1 && rect.right <= view.right + 1 &&
            rect.top >= view.top - 1 && rect.bottom <= view.bottom - 75;
        });
      });
      assert.ok(allVisible, "Show all fits native work and hosted engines in one camera");
      await jumpTo("Project notes");
      await retract();
      assert.equal(await music.getAttribute("data-kept-work"), "yes", "jumping did not reconstruct the engine");
      assert.equal(await music.getAttribute("hidden"), null, "work is never hidden by a jump");
      const editor = documentCard.locator(".pa-brd");
      // The camera glides there: where the board is, once it has stopped (on a busy machine the press went where it had been).
      let area = (await editor.boundingBox())!;
      for (let i = 0, still = 0; i < 60 && still < 3; i += 1) {
        await page.waitForTimeout(80);
        const next = (await editor.boundingBox())!;
        still = Math.abs(next.x - area.x) + Math.abs(next.y - area.y) + Math.abs(next.width - area.width) < 0.5 ? still + 1 : 0;
        area = next;
      }
      const camera = await workspace.locator(".pa-world").getAttribute("style");
      await page.mouse.dblclick(area.x + 120, area.y + 80);
      await documentCard.locator(".pa-brd-card textarea").waitFor({ timeout: 10_000 }).catch(async (err: Error) => {
        // Say what took the double-click, so a failure names it.
        const under = await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x!, y!); return el ? `${el.tagName}.${String(el.className)}` : "nothing"; }, [area.x + 120, area.y + 80]);
        throw new Error(`${err.message} (under the double-click: ${under})`);
      });
      await page.keyboard.type("My own creative decision.");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(600);
      assert.equal(await workspace.locator(".pa-world").getAttribute("style"), camera, "typing cannot shift the camera");
      const words = await editor.innerText();
      await jumpTo("Music");
      for (let i = 0; i < 40 && (await nameNow()) !== "My work remains in the scene"; i++) await page.waitForTimeout(100);
      assert.equal(await nameNow(), "My work remains in the scene", "the name is kept");
      await jumpTo("Project notes");
      assert.equal(await editor.innerText(), words, "the native board stayed mounted");
      const ask = page.getByRole("textbox", { name: "Ask Autora", exact: true });
      await ask.fill("Suggest two ways to organize these notes");
      assert.equal(await ask.inputValue(), "Suggest two ways to organize these notes");
      if (!phone) {
        await openWorkButtons(page);
        await dock.getByRole("button", { name: "Zoom out", exact: true }).click();
      }
      await showAll();
      assert.equal(await music.getAttribute("data-kept-work"), "yes");
      // A phone's Load is the composer's Artifacts sheet, which also opens a file there. On a desktop Open a file… (which opens a
      // saved canvas as the canvas) is in the canvas's right-click menu, not on the screen (S-C3, S-C3c, CV-10).
      const load = page.getByRole("button", { name: "Add a saved file or a project folder from Artifacts", exact: true });
      if (phone) await load.click();
      else {
        assert.equal(await page.locator(".top .pa-canvas-bar").getByRole("button", { name: "Load", exact: true }).count(), 0, "no Load on the screen");
        const empty = await emptySpot(page);
        await page.mouse.click(empty.x, empty.y, { button: "right" });
        await page.getByRole("menu", { name: "Board", exact: true }).getByRole("menuitem", { name: "Open a file…" }).click();
      }
      const fileDialog = page.getByRole("dialog");
      await fileDialog.waitFor();
      assert.ok(await fileDialog.evaluate((node) => !node.closest(".pa-world")), "Load opens a viewport portal, not a scaled scene modal");
      await page.keyboard.press("Escape");
      await fileDialog.waitFor({ state: "hidden" });
      if (phone) assert.ok(await load.evaluate((node) => document.activeElement === node), "Escape restores the Load trigger");
      // A flowchart by hand: the canvas menu's New, Think & data (S-C3a), the one way to start blank work now (S-C3b).
      const spot = await emptySpot(page);
      await page.evaluate(({ x, y }) => { document.elementFromPoint(x, y)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 })); }, spot);
      const boardMenu = page.getByRole("menu", { name: "Board", exact: true });
      // On a phone what New holds is under More at once (S-F2b).
      if (phone) await boardMenu.getByRole("button", { name: "More", exact: true }).click();
      else await boardMenu.getByRole("menuitem", { name: /New/ }).click();
      const flowchart = (phone ? boardMenu : page.getByRole("menu", { name: "New", exact: true })).getByRole("menuitem", { name: "Flowchart", exact: true });
      await flowchart.scrollIntoViewIfNeeded();
      const flowBox = (await flowchart.boundingBox())!;
      assert.ok(flowBox.x >= 0 && flowBox.x + flowBox.width <= viewport.width, `New's list is on the screen (${flowBox.x})`);
      await flowchart.click();
      type Native = { doc: { surfaces: Array<{ kind: string; board?: { diagram?: string; mode?: string } }> } };
      let native = (await app.api("GET", `/api/panacea/${session}/doc`)).body as Native;
      // The canvas is saved a moment after the edit.
      for (let i = 0; i < 40 && !native.doc.surfaces.some((x) => x.board?.diagram === "flowchart"); i++) {
        await page.waitForTimeout(250);
        native = (await app.api("GET", `/api/panacea/${session}/doc`)).body as Native;
      }
      assert.ok(native.doc.surfaces.some((surface) => surface.kind === "board" && surface.board?.diagram === "flowchart" && surface.board.mode === "guide"), "person entry creates a real native flowchart in guide mode without a model call");
      passed += 1;
    }
    console.log(`\n${passed} passed`);
  } finally {
    await browser.close();
    await app.stop();
  }
}
main().catch((err) => { console.error(err); process.exit(1); });
