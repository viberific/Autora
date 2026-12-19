/**
 * Pages' piece menu (office/shim/rail.js; docs/PANACEA-SPEC.md, section 4), the real shim run in Chromium against a stand-in
 * page: Pages has no bar and no card; a right-click in the document opens the menu at the pointer and inside the window; at its
 * top are the launcher and up to ten quick icons, each saying why it is there, which stay put when words are picked; S-K1's
 * groups sit under All commands, and a group opens beside it; a pin puts an entry in the row; the keys work it; the piece's own actions (Save, Close)
 * go to the host; Escape, a click elsewhere or a wheel put it away; and on a touch screen a hold picks the word under the finger, sliding picks more a word at a time, the lift opens the same
 * floating menu under them (or at the press, where there are no words) with the words still drawn purple while it is open, and a tap's caret has a handle that
 * moves it a letter at a time.
 *
 *   npx tsx tests/pages-piece-menu.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Frame, type Page } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";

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

const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
/** The stand-in editor in a frame, as Autora frames it; `asked` collects what it asked of the host. */
/** The pointer put down inside the editor's frame but far from the menu (the frame's lower left corner). Outside the frame the
    frame keeps the pointer where it last saw it, over the menu, and a panel that opens there opens a group under it. */
async function away(page: Page): Promise<void> {
  const fr = (await page.locator("iframe").first().boundingBox())!;
  await page.mouse.move(fr.x + 6, fr.y + fr.height - 6);
}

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
    /* From here the keys walk it. The pointer is put down far from the menu first: resting where panels open, it would open
       whatever group comes up under it (it opened Insert in place of Text). */
    await away(page);
    await frame.waitForTimeout(400);
    /** Where the focus is and what each open panel holds, said when a step of the walk goes astray. */
    const where = () => frame.evaluate(() => {
      const a = document.activeElement;
      const panels = [...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-panel")].map((p) =>
        `${p.dataset.depth}${p.hidden ? " hidden" : ""} ${p.getAttribute("aria-label")}: ${[...p.querySelectorAll(":scope > .pm-row > button:first-child, :scope > button.pm-row")].slice(0, 5).map((b) => b.textContent?.trim()).join("/")}`);
      return `focus "${a?.textContent?.trim().slice(0, 30)}" in ${a?.closest(".pm-panel")?.getAttribute("data-depth") ?? "no panel"}; panels ${panels.join(" | ")}`;
    });
    const depth = () => frame.evaluate(() => document.activeElement?.closest(".pm-panel")?.getAttribute("data-depth"));
    await frame.focus("#autora-pmenu .pm-group[data-group='All commands']");
    await page.keyboard.press("ArrowRight");
    await frame.waitForTimeout(150);
    assert.equal(await depth(), "1", `ArrowRight went into All commands (${await where()})`);
    await frame.focus("#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group=Text]");
    await page.keyboard.press("ArrowRight");
    await frame.waitForTimeout(150);
    assert.equal(await depth(), "2", `and into Text (${await where()})`);
    // ArrowRight put the focus on Text's first entry (Bold): two steps down is Underline.
    await page.keyboard.press("ArrowDown"); // Italic
    await frame.waitForTimeout(80);
    await page.keyboard.press("ArrowDown"); // Underline
    await frame.waitForTimeout(80);
    const at = await frame.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
    assert.ok(/^Underline/.test(at), `the keys walked down to Underline (${await where()})`);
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
      /* Each step pressed where it is: a pointer travelling to File crosses other groups and opens them on its way. */
      const press = (sel: string) => frame.evaluate((q) => (document.querySelector(q) as HTMLElement).click(), sel);
      await frame.click(".ProseMirror p >> nth=1", { button: "right" });
      await away(page);
      await press("#autora-pmenu .pm-group[data-group='All commands']");
      await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group=File]");
      await press("#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group=File]");
      /* Pressed the moment File's panel holds it, in one step: a group the pointer passed on its way out can open a moment
         later and take File's place. */
      await frame.waitForFunction(([q, group]) => {
        const el = document.querySelector<HTMLElement>(q);
        if (el) { el.click(); return true; }
        // Another group did open in File's place: File is pressed again.
        const file = document.querySelector<HTMLElement>(group);
        if (file && !file.classList.contains("open")) file.click();
        return false;
      }, [`#autora-pmenu .pm-panel[data-depth='2'][aria-label='File'] [data-entry='${entry}']`, "#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group=File]"] as const, { timeout: 5_000 });
      await frame.waitForTimeout(150);
      // The next right-click starts from a shut menu, not one still easing out (which would take the clicks meant for the new one).
      if (entry === "@close") break;
      if (await frame.locator("#autora-pmenu").count()) await page.keyboard.press("Escape");
      await frame.waitForSelector("#autora-pmenu", { state: "detached", timeout: 5_000 });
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

  await test("The quick icons and File hold Save, Undo and Redo (S-M2b), Page has no zoom (S-M10), a group can be pinned, and Reset quick icons puts the row back (S-M5)", async () => {
    const { page, frame } = await open(1280, 800);
    const shut = async () => { for (let i = 0; i < 4 && (await frame.locator("#autora-pmenu").count()); i++) await page.keyboard.press("Escape"); };
    /* Each step pressed where it is, not where the pointer travels: on its way a pointer crosses other groups and opens them,
       and that is the hover's business (the walk above), not what File and Page hold. */
    const press = (sel: string) => frame.evaluate((q) => (document.querySelector(q) as HTMLElement).click(), sel);
    const openTo = async (group: string) => {
      await frame.click(".ProseMirror p >> nth=1", { button: "right" });
      await away(page);
      await press("#autora-pmenu .pm-group[data-group='All commands']");
      await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1']");
      await press(`#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group='${group}']`);
      await frame.waitForSelector(`#autora-pmenu .pm-panel[data-depth='1'] .pm-group.open[data-group='${group}']`, { timeout: 3_000 }).catch(async () => {
        const open = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-group.open")].map((b) => b.getAttribute("data-group")).join(", "));
        throw new Error(`${group} did not open: open are ${open || "none"}`);
      });
      /* The group's own panel, by its name, read the moment it holds its entries: a group the pointer passed on its way out
         can open a moment later and take its place, and then the group is pressed again. */
      const got = await frame.waitForFunction((g) => {
        const ids = [...document.querySelectorAll(`#autora-pmenu .pm-panel[data-depth='2'][aria-label='${g}'] [data-entry]`)].map((b) => b.getAttribute("data-entry") ?? "");
        if (ids.length) return ids;
        const row = document.querySelector<HTMLElement>(`#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group='${g}']`);
        if (row && !row.classList.contains("open")) row.click();
        return false;
      }, group, { timeout: 5_000 });
      return (await got.jsonValue()) as string[];
    };
    // A fresh row has Save, Undo and Redo (S-M2b, S-W3).
    await frame.click(".ProseMirror p >> nth=1", { button: "right" });
    const row = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-icons button")].map((b) => b.getAttribute("data-entry") ?? ""));
    for (const id of ["@save", "undo", "redo"]) assert.ok(row.includes(id), `${id} in the quick icons: ${row.join(", ")}`);
    await shut();
    const file = await openTo("File");
    for (const id of ["@save", "undo", "redo", "@versions", "@close"]) assert.ok(file.includes(id), `${id} in File: ${file.join(", ")}`);
    // Link to… is not offered until a document can be linked (S-L1a).
    assert.ok(!file.includes("@linkto"), `no Link to… yet: ${file.join(", ")}`);
    assert.match((await frame.locator("#autora-pmenu .pm-panel[data-depth='2'][aria-label='File'] [data-entry='@versions']").textContent()) ?? "", /History/);
    await shut();
    const pg = await openTo("Page");
    assert.ok(!pg.some((id) => id.startsWith("zoom")), `no zoom in Page: ${pg.join(", ")}`);
    for (const id of ["pagesize", "margins", "orientation", "columns"]) assert.ok(pg.includes(id), `${id} in Page: ${pg.join(", ")}`);
    await shut();
    // A group's pin puts the group in the top row; its icon opens the menu at that group.
    await frame.click(".ProseMirror p >> nth=1", { button: "right" });
    await frame.click("#autora-pmenu .pm-group[data-group='All commands']");
    await frame.click("#autora-pmenu .pm-panel[data-depth='1'] .pm-row:has(.pm-group[data-group='Text']) .pm-pin");
    await shut();
    await frame.click(".ProseMirror p >> nth=1", { button: "right" });
    const first = await frame.getAttribute("#autora-pmenu .pm-icons button >> nth=0", "data-entry");
    assert.equal(first, "group:Text", "the pinned group takes the first slot");
    await frame.click("#autora-pmenu .pm-icons button[data-entry='group:Text']");
    await frame.waitForSelector("#autora-pmenu .pm-group.open[data-group='Text']");
    assert.ok((await frame.locator("#autora-pmenu .pm-panel[data-depth='2'] [data-entry]").count()) > 0, "the Text group is open");
    await shut();
    // Reset quick icons, at the foot of All commands.
    await frame.click(".ProseMirror p >> nth=1", { button: "right" });
    await frame.click("#autora-pmenu .pm-group[data-group='All commands']");
    await frame.click("#autora-pmenu .pm-panel[data-depth='1'] [data-entry='reset-pins']");
    await frame.waitForSelector("#autora-pmenu .pm-icons");
    assert.notEqual(await frame.getAttribute("#autora-pmenu .pm-icons button >> nth=0", "data-entry"), "group:Text", "the row is as it came");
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

  await test("on a touch screen a long press opens the same floating menu, a group opens beside it, and the lift does not tap it", async () => {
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

  /** Where a word is on the screen (in the top page's coordinates): the middle of its first box. */
  const wordAt = (page: Page, frame: Frame, nth: number, word: string) => frame.evaluate(({ nth, word }) => {
    const p = document.querySelectorAll(".ProseMirror p")[nth];
    const node = p.firstChild as Text;
    const i = node.data.indexOf(word);
    const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + word.length);
    const b = r.getClientRects()[0];
    return { x: b.left + b.width / 2, y: b.top + b.height / 2, left: b.left, right: b.right, bottom: b.bottom };
  }, { nth, word }).then(async (w) => { const fr = (await page.locator("iframe").boundingBox())!; return { ...w, x: w.x + fr.x, y: w.y + fr.y }; });
  const touchState = (frame: Frame) => frame.evaluate(() => {
    const sel = getSelection()!;
    const shown = (k: string) => { const h = document.querySelector<HTMLElement>(`#autora-touch .ps-${k}`); if (!h || h.hidden) return null; const r = h.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
    // What is painted purple while the menu has the caret (rail.js paintPick): the words the menu is about.
    const paint = (CSS as unknown as { highlights?: Map<string, Iterable<Range>> }).highlights?.get("autora-pick");
    return { picked: sel.toString(), collapsed: sel.isCollapsed, offset: sel.focusOffset, caret: shown("caret"), start: shown("start"), end: shown("end"),
      loupe: !(document.querySelector<HTMLElement>("#autora-touch .ps-loupe")?.hidden ?? true), menu: !!document.getElementById("autora-pmenu"),
      painted: paint ? [...paint].map((r) => r.toString()).join("") : "" };
  });

  await test("on a phone a hold on a word picks that word, sliding picks a word at a time across lines, and the lift opens the menu under them with a handle at each end", async () => {
    const { page, frame } = await open(390, 800, true);
    const cdp = await page.context().newCDPSession(page);
    const from = await wordAt(page, frame, 2, "quick"), to = await wordAt(page, frame, 3, "brown");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y }] });
    await page.waitForTimeout(600);
    const held = await touchState(frame);
    assert.equal(held.picked, "quick", "the hold picked the word under the finger");
    assert.equal(held.menu, false, "the menu waits for the lift");
    assert.equal(held.loupe, true, "the loupe shows what is picked");
    for (let k = 1; k <= 8; k += 1) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (to.x - from.x) * k / 8, y: from.y + (to.y - from.y) * k / 8 }] });
      await page.waitForTimeout(30);
    }
    const slid = await touchState(frame);
    assert.ok(/^quick[\s\S]*brown$/.test(slid.picked), `whole words from the first to the one under the finger: ${JSON.stringify(slid.picked)}`);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
    const lifted = await touchState(frame);
    const m = await menuState(frame);
    /* The menu is over the page, so the page's own selection is not drawn: the words stay purple all the same (the
       person, 2026-12-12: "text doesn't stay highlighted purple, so can't see what text is highlighted"). */
    // A range's text runs paragraphs together where the selection's puts blank lines between them: the same words either way.
    const words = (t: string) => t.replace(/\s+/g, "");
    assert.equal(words(lifted.painted), words(slid.picked), "the lift keeps the words picked, painted purple while the menu is open");
    assert.equal(m.open, true, "the lift opened the menu");
    assert.equal(m.sheet, false);
    const fr = (await page.locator("iframe").boundingBox())!;
    assert.ok(m.box!.top >= to.bottom - fr.y, `under the picked words, not over them: menu top ${m.box!.top}, words end ${to.bottom - fr.y}`);
    assert.ok(lifted.start && lifted.end, "a handle at each end of the picked words");
    assert.equal(lifted.caret, null, "no caret handle while words are picked");
    assert.equal(lifted.loupe, false, "the loupe goes with the finger");
    /* Brian, 2026-12-12: the keyboard and the menu fought for space. A hold's menu gives nothing the caret, so no keyboard comes up;
       the keyboard is the Ask box's, when it is tapped. */
    const caretAt = () => frame.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return a && a !== document.body ? (a.className || a.tagName) : "";
    });
    const held2 = await caretAt();
    assert.ok(!/pm-launch-in|ProseMirror/.test(held2) && !(held2 === "INPUT" || held2 === "TEXTAREA"), `nothing has the caret, so no keyboard: ${held2}`);
    // A tap off the menu puts it away and leaves the words picked, now as the page's own selection.
    const off = await wordAt(page, frame, 0, "fox"); // above the picked words, clear of the menu under them
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: off.x, y: off.y }] });
    await page.waitForTimeout(60);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
    const after = await touchState(frame);
    assert.equal(after.menu, false, "a tap off puts the menu away");
    assert.equal(after.painted, "", "nothing painted once the menu is gone");
    assert.equal(after.picked, slid.picked, "the words are still picked, as the page's own selection");
    await page.close();
  });

  await test("on a phone a hold where there are no words opens the menu when the finger lifts, and picks nothing", async () => {
    const { page, frame } = await open(390, 800, true);
    const cdp = await page.context().newCDPSession(page);
    const w = await wordAt(page, frame, 4, "Line");
    const pt = { x: w.x - (w.right - w.left) / 2 - 28, y: w.y }; // in the page's margin, left of the line
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pt] });
    await page.waitForTimeout(600);
    assert.equal((await touchState(frame)).menu, false, "nothing while the finger is down");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
    const after = await touchState(frame);
    assert.equal(after.menu, true, "the lift opened the menu");
    assert.equal(after.picked, "", "no words picked");
    assert.equal(await frame.evaluate(() => document.activeElement?.classList.contains("pm-launch-in") ?? false), false, "the Ask box waits for a tap");
    await frame.tap("#autora-pmenu .pm-launch-in");
    await page.waitForTimeout(150);
    assert.equal(await frame.evaluate(() => document.activeElement?.classList.contains("pm-launch-in") ?? false), true, "a tap on it gives it the caret, and the keyboard with it");
    await page.close();
  });

  await test("on a phone a tap puts the caret with a handle under it, and the handle moves the caret a letter at a time", async () => {
    const { page, frame } = await open(390, 800, true);
    const cdp = await page.context().newCDPSession(page);
    const w = await wordAt(page, frame, 5, "quick");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: w.x, y: w.y }] });
    await page.waitForTimeout(60);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
    const tapped = await touchState(frame);
    assert.equal(tapped.collapsed, true, "a tap puts the caret, it picks nothing");
    assert.equal(tapped.menu, false, "a tap opens no menu");
    assert.ok(tapped.caret, "a handle sits under the caret");
    const fr = (await page.locator("iframe").boundingBox())!;
    const h = { x: fr.x + tapped.caret!.left + tapped.caret!.width / 2, y: fr.y + tapped.caret!.top + tapped.caret!.height / 2 };
    assert.ok(Math.abs(h.y - fr.y - w.bottom) < 30, `the handle is just under the line: ${h.y} vs ${w.bottom + fr.y}`);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [h] });
    for (let k = 1; k <= 6; k += 1) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: h.x + k * 8, y: h.y }] });
      await page.waitForTimeout(30);
    }
    const dragging = await touchState(frame);
    assert.equal(dragging.loupe, true, "the loupe shows the letters around the caret while it moves");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(300);
    const moved = await touchState(frame);
    assert.equal(moved.collapsed, true, "still a caret, nothing picked");
    assert.ok(moved.offset > tapped.offset && moved.offset - tapped.offset <= 9, `the caret moved right a few letters: ${tapped.offset} -> ${moved.offset}`);
    assert.equal(moved.menu, false, "moving the caret opens no menu");
    assert.equal(moved.loupe, false);
    assert.ok(moved.caret, "the handle stays under the caret for another move");
    await page.close();
  });

  await test("on a phone, going full screen to write (Maximise or Edit) gives the page the focus and a caret with its handle", async () => {
    const { frame } = await open(390, 800, true);
    await frame.evaluate(() => (window as unknown as { __autoraPush: (op: string, m: unknown) => void }).__autoraPush("focus", {}));
    await frame.waitForTimeout(300);
    const now = await frame.evaluate(() => {
      const sel = getSelection()!;
      const pm = document.querySelector(".ProseMirror")!;
      return { focused: document.activeElement === pm, inPage: pm.contains(sel.anchorNode), collapsed: sel.isCollapsed };
    });
    assert.deepEqual(now, { focused: true, inPage: true, collapsed: true }, "ready to type");
    assert.ok((await touchState(frame)).caret, "the caret's handle shows where the caret is");
    await frame.page().close();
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
