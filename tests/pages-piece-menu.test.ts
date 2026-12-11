/**
 * Pages' piece menu (office/shim/rail.js; docs/PANACEA-SPEC.md, section 4), the real shim run in Chromium against a stand-in
 * page: Pages has no bar and no card; a right-click in the document opens the menu at the pointer and inside the window; at its
 * top are the launcher and up to ten quick icons, each saying why it is there, which stay put when words are picked; S-K1's
 * groups sit under All commands, and a group opens beside it; a pin puts an entry in the row; the keys work it; the piece's own actions (Save, Close)
 * go to the host; Escape, a click elsewhere or a wheel put it away; and on a touch screen a long press opens the same floating menu at the press.
 *
 *   npx tsx tests/pages-piece-menu.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Frame, type Page } from "playwright-core";
import { CHROME } from "./chrome";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const common = fs.readFileSync(path.join(here, "../office/shim/common.js"), "utf8");
const shim = fs.readFileSync(path.join(here, "../office/shim/rail.js"), "utf8");
const icons = fs.readFileSync(path.join(here, "../office/shim/rail-icons.js"), "utf8");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); process.exit(0); }

const text = Array.from({ length: 12 }, (_, i) => `<p>Line ${i + 1}: the quick brown fox jumps over the lazy dog.</p>`).join("");
/* The editor's own buttons the menu presses, named as GenOffice names them (the shim finds them by the start of the name). */
const ribbon = ["Bold (Ctrl+B)", "Italic (Ctrl+I)", "Underline (Ctrl+U)", "Bullets", "Undo (Ctrl+Z)", "Redo (Ctrl+Y)", "Font color", "Text highlight color", "Add a comment on the selection"]
  .map((n) => `<button title="${n}" onclick="window.__pressed=(window.__pressed||[]).concat('${n.split(" (")[0]}')">${n}</button>`).join("");
const editor = `<!doctype html><html><body style="margin:0;background:#222">
  <div class="ribbon">${ribbon}</div>
  <div id="root"><div style="width:640px;margin:20px auto"><div class="ProseMirror" contenteditable="true" style="background:#fff;color:#000;padding:40px">${text}</div></div></div>
  <footer class="status-bar">status</footer>
  <script>${common}</script><script>${icons}</script><script>${shim}</script></body></html>`;

const browser = await chromium.launch({ executablePath: CHROME });
/** The stand-in editor in a frame, as Autora frames it; `asked` collects what it asked of the host. */
async function open(width: number, height: number, touch = false): Promise<{ page: Page; frame: Frame; asked: () => Promise<Array<{ op: string; payload: unknown }>> }> {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  await page.addInitScript("window.__name = (f) => f;");
  await page.route("http://autora.test/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/top.html") return route.fulfill({ contentType: "text/html", body: `<body style="margin:0"><iframe src="/office-app/docs/index.html${touch ? "?phone=1" : ""}" style="width:${width}px;height:${height}px;border:0;display:block"></iframe>
      <script>window.__asked=[];addEventListener("message",(e)=>{const m=e.data;if(m&&m.type==="autora:office"){window.__asked.push({op:m.op,payload:m.payload});e.source.postMessage({type:"autora:office-result",id:m.id,ok:true,value:{}},"*");}});</script></body>` });
    return route.fulfill({ contentType: "text/html", body: editor });
  });
  await page.goto("http://autora.test/top.html");
  const frame = page.frames().find((f) => f.url().includes("/docs/"))!;
  await frame.waitForSelector(".ProseMirror");
  await frame.waitForTimeout(300);
  return { page, frame, asked: () => page.evaluate(() => (window as unknown as { __asked: Array<{ op: string; payload: unknown }> }).__asked) };
}
const menuState = (frame: Frame) => frame.evaluate(() => {
  const m = document.getElementById("autora-pmenu");
  const root = m?.querySelector<HTMLElement>(".pm-panel[data-depth='0']");
  const r = root?.getBoundingClientRect();
  return {
    open: !!m, sheet: !!m?.classList.contains("is-sheet"),
    box: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null, vw: innerWidth, vh: innerHeight,
    icons: [...(root?.querySelectorAll(".pm-icons button") ?? [])].map((b) => b.getAttribute("aria-label") ?? ""),
    groups: [...(root?.querySelectorAll(".pm-group") ?? [])].map((b) => b.getAttribute("data-group") ?? ""),
    panels: m?.querySelectorAll(".pm-panel:not([hidden])").length ?? 0,
  };
});

try {
  await test("Pages has no bar and no card: nothing of the tools is on the page until it is asked for", async () => {
    const { page, frame } = await open(1280, 800);
    const shown = await frame.evaluate(() => {
      const bar = document.getElementById("autora-rail");
      return { bar: bar ? getComputedStyle(bar).display : "none", status: getComputedStyle(document.querySelector("footer.status-bar")!).display, piece: document.documentElement.classList.contains("autora-piece") };
    });
    assert.equal(shown.piece, true);
    assert.equal(shown.bar, "none", "no tool bar");
    assert.equal(shown.status, "none", "no status bar: a piece is its work");
    assert.equal((await menuState(frame)).open, false);
    await page.close();
  });

  await test("a right-click in the words opens the menu at the pointer, inside the window: the launcher, the quick icons that say why, then All commands and Autora", async () => {
    const { page, frame } = await open(1280, 800);
    await frame.click(".ProseMirror p >> nth=3", { button: "right" });
    const m = await menuState(frame);
    assert.equal(m.open, true);
    assert.equal(m.sheet, false, "a popover on a desktop, not a sheet");
    assert.ok(m.box!.left >= 0 && m.box!.right <= m.vw && m.box!.top >= 0 && m.box!.bottom <= m.vh, `on screen: ${JSON.stringify(m.box)}`);
    assert.equal(await frame.evaluate(() => document.activeElement?.classList.contains("pm-launch-in")), true, "the caret waits in the launcher");
    // S-K1's groups are nested under All commands, so the root is short: All commands and Autora.
    assert.deepEqual(m.groups, ["All commands", "Autora"]);
    await frame.click("#autora-pmenu .pm-group[data-group='All commands']");
    await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1']");
    const nested = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='1'] .pm-group")].map((b) => b.getAttribute("data-group") ?? ""));
    for (const g of ["Text", "Paragraph", "Review", "File"]) assert.ok(nested.includes(g), `group ${g} in ${nested.join(", ")}`);
    // The quick icons are a fixed grid (up to ten): the person's pins, then the defaults the editor has.
    assert.ok(m.icons.length >= 1 && m.icons.length <= 10, `${m.icons.length} icons`);
    assert.ok(m.icons.every((l) => /\. (Pinned by you|You use this often|A default for documents)\.$/.test(l)), m.icons.join(" | "));
    await page.close();
  });

  await test("words picked: the quick icons stay where they were, and Bold from them presses the editor's own Bold", async () => {
    const { page, frame } = await open(1280, 800);
    const before = (await (async () => { await frame.click(".ProseMirror p >> nth=1", { button: "right" }); return (await menuState(frame)).icons; })());
    await page.keyboard.press("Escape");
    const at = await frame.evaluate(() => {
      const t = document.querySelectorAll(".ProseMirror p")[2]!.firstChild as Text;
      const r = document.createRange(); r.setStart(t, 8); r.setEnd(t, 17);
      getSelection()!.removeAllRanges(); getSelection()!.addRange(r);
      const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    });
    await frame.evaluate(() => new Promise((r) => setTimeout(r, 450)));
    const fr = (await page.locator("iframe").boundingBox())!;
    await page.mouse.click(fr.x + at.x, fr.y + at.y, { button: "right" });
    const m = await menuState(frame);
    assert.deepEqual(m.icons, before, "nothing a person has learned to hit moves under their hand");
    await frame.click("#autora-pmenu .pm-icons button[data-entry=bold]");
    await frame.waitForTimeout(400);
    assert.ok((await frame.evaluate(() => (window as unknown as { __pressed?: string[] }).__pressed ?? [])).includes("Bold"), "the editor's Bold was pressed");
    await page.close();
  });

  await test("a group opens beside the menu; P pins an entry into the row; the keys walk it and Escape steps back, then out", async () => {
    const { page, frame } = await open(1280, 800);
    await frame.click(".ProseMirror p >> nth=1", { button: "right" });
    await frame.hover("#autora-pmenu .pm-group[data-group='All commands']");
    await frame.waitForTimeout(250);
    assert.equal((await menuState(frame)).panels, 2, "All commands opened beside");
    await frame.focus("#autora-pmenu .pm-group[data-group='All commands']");
    await page.keyboard.press("ArrowRight");
    await frame.waitForTimeout(150);
    assert.equal(await frame.evaluate(() => document.activeElement?.closest(".pm-panel")?.getAttribute("data-depth")), "1", "ArrowRight went into All commands");
    await frame.focus("#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group=Text]");
    await page.keyboard.press("ArrowRight");
    await frame.waitForTimeout(150);
    assert.equal(await frame.evaluate(() => document.activeElement?.closest(".pm-panel")?.getAttribute("data-depth")), "2", "and into Text");
    await page.keyboard.press("ArrowDown"); // Italic
    await page.keyboard.press("ArrowDown"); // Underline
    await page.keyboard.press("p");
    await page.keyboard.press("ArrowLeft");
    assert.equal((await menuState(frame)).panels, 2, "ArrowLeft stepped back out");
    await page.keyboard.press("Escape");
    assert.equal((await menuState(frame)).panels, 1, "Escape stepped back to the root");
    await frame.focus("#autora-pmenu .pm-group[data-group='All commands']");
    await page.keyboard.press("Escape");
    assert.equal((await menuState(frame)).open, false, "Escape closed it");
    await frame.click(".ProseMirror p >> nth=1", { button: "right" });
    const m = await menuState(frame);
    assert.ok(/^Underline\. Pinned by you/.test(m.icons[0] ?? ""), `the pinned entry leads the row: ${m.icons.join(" | ")}`);
    await page.close();
  });

  await test("the shim's own synthetic presses (a ribbon tab following the selection) do not put the menu away; Escape does", async () => {
    const { page, frame } = await open(1280, 800);
    await frame.click(".ProseMirror p >> nth=1", { button: "right" });
    await frame.waitForSelector("#autora-pmenu");
    await frame.evaluate(() => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    assert.equal(await frame.locator("#autora-pmenu").count(), 1, "still open");
    await page.keyboard.press("Escape");
    await frame.waitForSelector("#autora-pmenu", { state: "detached" });
    await page.close();
  });

  await test("the piece's own actions go to the host: File, Save and File, Close", async () => {
    const { page, frame, asked } = await open(1280, 800);
    for (const entry of ["@save", "@close"]) {
      await frame.click(".ProseMirror p >> nth=1", { button: "right" });
      await frame.click("#autora-pmenu .pm-group[data-group='All commands']");
      await frame.click("#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group=File]");
      await frame.waitForTimeout(300); // the group's panel eases in
      await frame.click(`#autora-pmenu [data-entry='${entry}']`);
      await frame.waitForTimeout(150);
    }
    const pieces = (await asked()).filter((a) => a.op === "piece").map((a) => (a.payload as { action: string }).action);
    assert.deepEqual(pieces, ["save", "close"]);
    await page.close();
  });

  await test("Autora, You write: shows who writes, as the host says, and pressing it asks the host to switch", async () => {
    const { page, frame, asked } = await open(1280, 800);
    const pressed = async () => {
      await frame.click(".ProseMirror p >> nth=1", { button: "right" });
      await frame.click("#autora-pmenu .pm-group[data-group=Autora]");
      await frame.waitForTimeout(300);
      const v = await frame.getAttribute("#autora-pmenu [data-entry='@writes']", "aria-pressed");
      return v;
    };
    assert.equal(await pressed(), "false", "Autora writes, to start");
    await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
    await frame.evaluate(() => (window as unknown as { __autoraPush: (op: string, m: unknown) => void }).__autoraPush("writes", { writes: "person" }));
    assert.equal(await pressed(), "true", "the host said the person writes");
    await frame.click("#autora-pmenu [data-entry='@writes']");
    await frame.waitForTimeout(150);
    assert.ok((await asked()).some((a) => a.op === "piece" && (a.payload as { action: string }).action === "writes"));
    await page.close();
  });

  await test("a click elsewhere or a wheel puts it away; the editor's own menu never shows", async () => {
    const { page, frame } = await open(1280, 800);
    await frame.click(".ProseMirror p >> nth=1", { button: "right" });
    await page.mouse.click(10, 790);
    assert.equal((await menuState(frame)).open, false, "a click elsewhere");
    await frame.click(".ProseMirror p >> nth=1", { button: "right" });
    await page.mouse.move(400, 400);
    await page.mouse.wheel(0, 200);
    await frame.waitForTimeout(100);
    assert.equal((await menuState(frame)).open, false, "a wheel");
    await page.close();
  });

  await test("on a touch screen a long press opens the same floating menu at the press, a group opens beside it, and the lift does not tap it", async () => {
    const { page, frame } = await open(390, 800, true);
    const p = (await frame.locator(".ProseMirror p >> nth=2").boundingBox())!;
    const fr = (await page.locator("iframe").boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const pt = { x: fr.x + p.x + 30, y: fr.y + p.y + 8 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pt] });
    await page.waitForTimeout(650);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(300);
    const m = await menuState(frame);
    await page.waitForTimeout(300); // a person's next tap comes after the lift has settled
    assert.equal(m.open, true, "the long press opened it");
    assert.equal(m.sheet, false, "not a sheet from the bottom (S-F2, 2026-12-10)");
    assert.equal(m.panels, 1, "and the lift did not open a group");
    const box = m.box!;
    assert.ok(box.right - box.left < m.vw - 20, `a floating panel, not the full width: ${JSON.stringify(box)}`);
    assert.ok(box.top >= 0 && box.bottom <= m.vh + 0.5 && box.left >= 0 && box.right <= m.vw + 0.5, `inside the screen: ${JSON.stringify(box)}`);
    assert.ok(m.vh - box.bottom > 2, `not pinned to the foot: ${JSON.stringify(box)}`);
    await frame.tap("#autora-pmenu .pm-group[data-group='All commands']");
    await frame.waitForTimeout(250);
    const after = await menuState(frame);
    assert.equal(after.panels, 2, "the group opens beside the menu, as on a desktop");
    assert.equal(await frame.locator("#autora-pmenu .pm-back").count(), 0, "no sheet's back button");
    await page.close();
  });

  await test("on a phone the menu stays in the part of the screen the keyboard leaves", async () => {
    const { page, frame } = await open(390, 800, true);
    const p = (await frame.locator(".ProseMirror p >> nth=2").boundingBox())!;
    // A keyboard taking the lower 340px: the visual viewport shrinks, the layout one does not.
    await frame.evaluate(() => {
      const vv = window.visualViewport!;
      const target = new EventTarget();
      Object.defineProperty(window, "visualViewport", { configurable: true, value: Object.assign(target, {
        offsetTop: 0, offsetLeft: 0, width: vv.width, height: Math.max(200, innerHeight - 340), scale: 1, pageTop: 0, pageLeft: 0,
      }) });
    });
    await frame.dispatchEvent(".ProseMirror p >> nth=2", "contextmenu", { clientX: p.x + 30, clientY: p.y + 8, bubbles: true, cancelable: true });
    await page.waitForTimeout(300);
    const m = await menuState(frame);
    const visible = await frame.evaluate(() => window.visualViewport!.height);
    assert.equal(m.open, true, "the menu opened");
    assert.ok(m.box!.bottom <= visible + 0.5, `above the keyboard: bottom ${m.box!.bottom}, visible ${visible}`);
    await page.close();
  });
} finally {
  await browser.close();
}
console.log(`\n${passed} passed`);
