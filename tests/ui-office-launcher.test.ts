/**
 * Typing in the right-click menu (office/shim/rail.js; docs/PANACEA-SPEC.md S-M2a, S-M9): the caret waits in the field, words that match
 * no command go to Autora with what was picked, the quick icons do not move under the hand when a command is used, the editor's own
 * shortcuts still work with the menu open, Escape clears the words before it closes, and in a short window all of it can be reached.
 * (Which commands a word finds is in tests/docmenu.test.ts.) The real shims run in Chromium in a stand-in for the editor's page.
 *
 *   npx tsx tests/ui-office-launcher.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame } from "playwright-core";
import { CHROME } from "./chrome";
import { standIn } from "./office-shims";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const editor = standIn(`<div style="width:900px;height:600px;padding:20px;box-sizing:border-box"><div class="ProseMirror" contenteditable="true"><p id="editor">Some words to pick.</p></div></div>`);

if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); process.exit(0); }
const browser = await chromium.launch({ executablePath: CHROME });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.route("http://autora.test/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/top.html") return route.fulfill({ contentType: "text/html", body: `<body style="margin:0"><iframe src="/office-app/docs/index.html" style="width:960px;height:660px;border:0"></iframe>
      <script>window.__asked = []; addEventListener("message", (e) => { const m = e.data; if (m && m.type === "autora:office") { window.__asked.push({ op: m.op, payload: m.payload }); e.source.postMessage({ type: "autora:office-result", id: m.id, ok: true, value: {} }, "*"); } });</script></body>` });
    return route.fulfill({ contentType: "text/html", body: editor });
  });
  let frame: Frame;
  const fresh = async (height = 660) => {
    await page.goto("http://autora.test/top.html");
    if (height !== 660) await page.evaluate((h) => { document.querySelector("iframe")!.style.height = `${h}px`; }, height);
    frame = page.frames().find((f) => f.url().includes("/docs/"))!;
    await frame.waitForSelector("html[data-rail-scanned='1']", { state: "attached", timeout: 20_000 });
  };
  const openMenu = async () => {
    await frame.evaluate(() => {
      const p = document.getElementById("editor")!;
      p.parentElement!.focus();
      p.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 60, button: 2 }));
    });
    await frame.waitForSelector("#autora-pmenu", { state: "visible" });
  };
  const field = () => frame.locator(".pm-launch-in");
  const isOpen = () => frame.evaluate(() => !!document.getElementById("autora-pmenu"));
  const pressed = () => frame.evaluate(() => (window as unknown as { __pressed: string[] }).__pressed);
  const icons = () => frame.evaluate(() => [...document.querySelectorAll<HTMLElement>(".pm-icons button")].map((b) => b.dataset.entry));

  await test("the menu opens with the caret in its field", async () => {
    await fresh(); await openMenu();
    assert.equal(await frame.evaluate(() => document.activeElement?.className), "pm-launch-in");
  });

  await test("words that match no command are offered to Autora, and Enter sends them with what was picked", async () => {
    await fresh();
    await frame.evaluate(() => { const t = document.getElementById("editor")!.firstChild!, r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 9); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); });
    await openMenu();
    await field().fill("summarise this in one line");
    const row = await frame.evaluate(() => { const b = document.querySelector<HTMLElement>(".pm-askrow:not(.pm-hitrow)")!; return { hidden: b.hidden, text: b.textContent, chosen: b.getAttribute("aria-selected"), hits: document.querySelectorAll(".pm-hitrow").length }; });
    assert.deepEqual(row, { hidden: false, text: "Ask Autora: “summarise this in one line”", chosen: "true", hits: 0 });
    await field().press("Enter");
    await page.waitForTimeout(150);
    const sent = (await page.evaluate(() => (window as unknown as { __asked: { op: string; payload: Record<string, unknown> }[] }).__asked)).filter((a) => a.op === "ask-selection");
    assert.equal(sent.length, 1, "sent once");
    // The host adds the picked words to the message itself, so the instruction is only what was typed.
    assert.equal(sent[0]!.payload.instruction, "summarise this in one line");
    assert.equal((sent[0]!.payload.range as { text?: string } | undefined)?.text ?? sent[0]!.payload.text, "Some word", JSON.stringify(sent[0]!.payload));
    assert.equal(await isOpen(), false, "and the menu goes");
  });

  await test("using a command moves nothing in the quick icons, and adds nothing under them", async () => {
    await fresh(); await openMenu();
    const first = await icons();
    assert.equal(first.length, 10);
    for (let i = 0; i < 4; i++) { await field().fill("strikethrough"); await field().press("Enter"); await page.waitForTimeout(120); if (!(await isOpen())) await openMenu(); }
    assert.equal((await pressed()).filter((p) => p === "Strikethrough").length, 4, "it was used four times");
    await frame.locator(".pm-launch-in").press("Escape");
    if (!(await isOpen())) await openMenu();
    assert.deepEqual(await icons(), first);
  });

  await test("one of the editor's shortcuts with nothing typed is the editor's: the menu goes and the command is done", async () => {
    await fresh(); await openMenu();
    await field().press("Control+b");
    await page.waitForTimeout(150);
    assert.equal(await isOpen(), false);
    assert.deepEqual(await pressed(), ["Bold"]);
  });

  await test("Ctrl+C is the browser's own copy: the menu goes, and no command is pressed for it", async () => {
    await fresh(); await openMenu();
    await field().press("Control+c");
    await page.waitForTimeout(150);
    assert.equal(await isOpen(), false);
    assert.deepEqual(await pressed(), []);
  });

  await test("Escape clears the words first, then closes", async () => {
    await fresh(); await openMenu(); await field().fill("bul");
    await field().press("Escape");
    assert.equal(await field().inputValue(), "");
    await field().press("Escape");
    assert.equal(await isOpen(), false);
  });

  await test("in a window too short for it the menu stays inside, and its last group can be scrolled to and opened", async () => {
    await fresh(230); await openMenu();
    const box = await frame.evaluate(() => { const r = document.querySelector(".pm-panel")!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, room: innerHeight }; });
    assert.ok(box.top >= 0 && box.bottom <= box.room, JSON.stringify(box));
    await frame.locator(".pm-group[data-group='Autora']").scrollIntoViewIfNeeded();
    await frame.click(".pm-group[data-group='Autora']");
    await frame.waitForSelector(".pm-panel[data-depth='1'] [data-entry]");
  });
} finally {
  await browser.close();
}
console.log(`\n${passed} passed`);
