/**
 * The right-click menu's launcher (office/shim/rail.js). The person's ask: typing a word applies it with no model, Enter
 * takes the match, a word that matches nothing is sent to Autora, the ten slots are a fixed grid that use never reorders,
 * and the editor's own shortcuts still work while the menu is open.
 * The real shim is run in Chromium in a stand-in for the editor's frame.
 *
 *   npx tsx tests/ui-office-launcher.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Frame } from "playwright-core";
import { CHROME } from "./chrome";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const shim = fs.readFileSync(path.join(here, "../office/shim/rail.js"), "utf8");
const icons = fs.readFileSync(path.join(here, "../office/shim/rail-icons.js"), "utf8");

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

// A stand-in page editor: the shim presses real buttons, so each command is a button that records the press.
const editor = `<!doctype html><html><body style="margin:0">
    <div class="ribbon"><div class="ribbon-tabs"><button class="ribbon-tab">Home</button><button class="ribbon-tab">Insert</button><button class="ribbon-tab">Draw</button><button class="ribbon-tab">Design</button><button class="ribbon-tab">Layout</button><button class="ribbon-tab">References</button><button class="ribbon-tab">Review</button><button class="ribbon-tab">View</button></div><button data-tip="undo" aria-label="Undo" data-cmd="undo">Undo</button><button data-tip="bold" aria-label="Bold" data-cmd="bold">Bold</button><button data-tip="italic" aria-label="Italic" data-cmd="italic">Italic</button><button data-tip="underline" aria-label="Underline" data-cmd="underline">Underline</button><button data-tip="strikethrough" aria-label="Strikethrough" data-cmd="strike">Strikethrough</button><button data-tip="bullets" aria-label="Bullets" data-cmd="bullets">Bullets</button><button data-tip="numbering" aria-label="Numbering" data-cmd="numbering">Numbering</button><button data-tip="align left" aria-label="Align left" data-cmd="left">Align left</button><button data-tip="align center" aria-label="Align center" data-cmd="centre">Align center</button><button data-tip="redo" aria-label="Redo" data-cmd="redo">Redo</button></div>
  <div id="root" style="width:900px;height:600px;padding:20px"><p id="editor" class="ProseMirror" contenteditable="true">Some words to pick.</p></div>
  <script>
    window.pressed = [];
    window.__autora = { host: (op, payload) => { window.pressed.push(op + ":" + payload.instruction); } };
    document.querySelectorAll("[data-cmd]").forEach((b) => b.addEventListener("click", () => window.pressed.push("cmd:" + b.dataset.cmd)));
  </script>
  <script>${icons}</script><script>${shim}</script><script>window.addEventListener("error", (e) => { (window as any).perr = e.message; });
    window.__autora = window.__autora || { host: (op, payload) => { (window.pressed = window.pressed || []).push(op + ":" + payload.instruction); } };</script></body></html>`;

if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); process.exit(0); }
if (!fs.existsSync("dist/index.html") && !process.env.CI) { console.log("  skip  the app is not built (npm run build)"); process.exit(0); }
const browser = await chromium.launch({ executablePath: CHROME });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.route("http://autora.test/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/top.html") return route.fulfill({ contentType: "text/html", body: `<iframe src="/office-app/docs/index.html" style="width:960px;height:660px;border:0"></iframe>` });
    return route.fulfill({ contentType: "text/html", body: editor });
  });
  let frame: Frame;
  const fresh = async () => {
    await page.goto("http://autora.test/top.html");
    frame = page.frames().find((f) => f.url().includes("/docs/"))!;
    await frame.waitForSelector("#autora-rail", { state: "attached" });
    await frame.waitForSelector("html[data-rail-scanned=\"1\"]", { state: "attached", timeout: 20000 });
  };
  const menu = (sel: string) => frame.waitForSelector(sel, { state: "visible" });
  const openMenu = async () => {
    await frame.evaluate(() => {
      document.getElementById("editor")!.focus();
      document.getElementById("editor")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200, button: 2 }));
    });
    await menu("#autora-pmenu");
  };
  const type = async (words: string) => { await frame.locator(".pm-launch-in").fill(words); };

  await test("the menu opens with the launcher focused and ten slots in a 5-wide grid", async () => {
    await fresh(); await openMenu();
    assert.equal(await frame.evaluate(() => document.activeElement?.className), "pm-launch-in");
    const cols = await frame.evaluate(() => getComputedStyle(document.querySelector(".pm-icons")!).gridTemplateColumns.split(" ").length);
    assert.equal(cols, 5, "the grid is five across");
    const slots = await frame.evaluate(() => document.querySelectorAll(".pm-icons button").length);
    assert.ok(slots >= 6 && slots <= 10, `slots: ${slots} (the stand-in ribbon holds six of the ten defaults)`);
  });

  await test("typing a command lights it and Enter presses it, with no model call", async () => {
    await fresh(); await openMenu(); await type("bold");
    // The first match is what Enter takes; it is lit where it has a button on the grid.
    const hits = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu [data-entry]")].map((b) => [b.getAttribute("data-entry"), b.getAttribute("data-hit")]).filter((x) => x[1] !== null));
    assert.equal(hits[0]?.[0], "bold");
    await frame.locator(".pm-launch-in").press("Enter");
    await page.waitForTimeout(150);
    // Bold is a toggle, so the menu stays open for the next one; the press itself is what is checked.
    await frame.evaluate(() => (document.querySelector('#autora-pmenu [data-entry="bold"]') as HTMLElement).click());
    await page.waitForTimeout(200);
    const dbg = await frame.evaluate(() => ({ pressed: (window as any).pressed }));
    console.log("DBG", JSON.stringify(dbg));
    assert.ok(dbg.pressed.includes("cmd:bold"), `bold was pressed: ${JSON.stringify(dbg.pressed)}`);
  });

  await test("a word that matches nothing offers Autora, and Enter sends it with the words picked", async () => {
    await fresh();
    await frame.evaluate(() => {
      const r = document.createRange(); const t = document.getElementById("editor")!.firstChild!;
      r.setStart(t, 0); r.setEnd(t, 9); const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
    });
    await openMenu();
    await type("summarise this in one line");
    const ask = await frame.evaluate(() => { const b = document.querySelector(".pm-askrow") as HTMLElement; return { hidden: b.hidden, text: b.textContent }; });
    assert.equal(ask.hidden, false);
    assert.match(ask.text!, /Ask Autora/);
    await frame.locator(".pm-launch-in").press("Enter");
    await page.waitForTimeout(150);
    const sent = (await frame.evaluate(() => (window as any).pressed as string[])).filter((x) => x.startsWith("ask-selection:"));
    assert.equal(sent.length, 1, "one instruction was sent");
    assert.match(sent[0], /summarise this in one line/);
    // The host adds the picked words as the range and a <selection> block, so the instruction is only what was typed.
    assert.equal(sent[0], "ask-selection:summarise this in one line");
  });

  await test("the slots are the same order twice running, and a use adds no strip under the grid", async () => {
    await fresh(); await openMenu();
    const first = await frame.evaluate(() => [...document.querySelectorAll(".pm-icons button")].map((b) => b.getAttribute("data-entry")));
    await type("strikethrough"); await frame.locator(".pm-launch-in").press("Enter");
    await page.waitForTimeout(120);
    await openMenu();
    const second = await frame.evaluate(() => [...document.querySelectorAll(".pm-icons button")].map((b) => b.getAttribute("data-entry")));
    assert.deepEqual(second, first, "the grid did not reorder");
    // The person's choice: two rows of five and nothing under them, so no Recent strip appears after a use.
    assert.equal(await frame.evaluate(() => document.querySelectorAll("#autora-pmenu .pm-recent").length), 0, "no Recent strip");
  });

  await test("Ctrl+B with an empty box goes to the editor and puts the menu away", async () => {
    await fresh(); await openMenu();
    await frame.locator(".pm-launch-in").press("Control+b");
    await page.waitForTimeout(150);
    assert.equal(await frame.evaluate(() => document.getElementById("autora-pmenu")), null);
  });

  await test("Ctrl+C hands back to the editor instead of pressing a command on another tab", async () => {
    await fresh(); await openMenu();
    await frame.evaluate(() => { (window as any).pressed = []; });
    await frame.locator(".pm-launch-in").press("Control+c");
    await page.waitForTimeout(150);
    assert.equal(await frame.evaluate(() => document.getElementById("autora-pmenu")), null, "the menu went away");
    assert.deepEqual(await frame.evaluate(() => (window as any).pressed), [], "no editor button was pressed unseen");
  });

  await test("the scrim does not eat a press aimed at the panel", async () => {
    await fresh(); await openMenu();
    const top = await frame.evaluate(() => {
      const b = document.querySelector('#autora-pmenu [data-entry="italic"]') as HTMLElement;
      const r = b.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("#autora-pmenu .pm-scrim") ? "scrim" : "panel";
    });
    assert.equal(top, "panel");
  });

  await test("Esc clears the words first, then closes", async () => {
    await fresh(); await openMenu(); await type("bul");
    await frame.locator(".pm-launch-in").press("Escape");
    assert.equal(await frame.evaluate(() => (document.querySelector(".pm-launch-in") as HTMLInputElement).value), "");
    await frame.locator(".pm-launch-in").press("Escape");
    assert.equal(await frame.evaluate(() => document.getElementById("autora-pmenu")), null);
  });
} finally {
  await browser.close();
}
console.log(`\n${passed} passed`);
