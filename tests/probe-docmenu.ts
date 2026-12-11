/**
 * Reggie's on-screen probe of the docmenu branch (not part of the suite): drives the real office shim in Chromium
 * and prints what it sees, with a screenshot on every failure. Run: npx tsx tests/probe-docmenu.ts
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Frame } from "playwright-core";
import { CHROME } from "./chrome";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const common = fs.readFileSync(path.join(here, "../office/shim/common.js"), "utf8");
const shim = fs.readFileSync(path.join(here, "../office/shim/rail.js"), "utf8");
const icons = fs.readFileSync(path.join(here, "../office/shim/rail-icons.js"), "utf8");
const OUT = "/tmp/probe";
fs.mkdirSync(OUT, { recursive: true });

const ribbonButtons = [
  "Undo (Ctrl+Z)", "Redo (Ctrl+Y)", "Bold (Ctrl+B)", "Italic (Ctrl+I)", "Underline (Ctrl+U)",
  "Strikethrough", "Bullets", "Numbering", "Heading 1", "Align left", "Center", "Align right",
  "Font color", "Text highlight color", "Clear all formatting", "Find text in the document",
].map((n) => `<button data-tip="${n.toLowerCase()}" aria-label="${n}" title="${n}" onclick="(window.__pressed=window.__pressed||[]).push('${n.split(" (")[0]}')">${n}</button>`).join("");

const editorHtml = `<!doctype html><html><body style="margin:0;background:#111">
  <div class="ribbon"><div class="ribbon-tabs"><button class="ribbon-tab">Home</button><button class="ribbon-tab">Insert</button></div>${ribbonButtons}</div>
  <div id="root" style="width:900px;height:600px;padding:20px">
    <div class="ProseMirror" contenteditable="true" style="background:#fff;color:#000;padding:24px;height:400px">
      <p id="p1"><br></p>
      <p id="p2">The quick brown fox jumps over the lazy dog.</p>
      <p id="p3">Second paragraph here.</p>
    </div>
  </div>
  <footer class="status-bar">status</footer>
  <script>${common}</script><script>${icons}</script><script>${shim}</script>
</body></html>`;

const results: Array<{ n: string; ok: boolean; note: string }> = [];
const say = (n: string, ok: boolean, note: string) => { results.push({ n, ok, note }); console.log(`${ok ? "PASS" : "FAIL"} ${n}: ${note}`); };

const browser = await chromium.launch({ executablePath: CHROME });
const shot = async (page: any, name: string) => { await page.screenshot({ path: `${OUT}/${name}.png` }); return `${OUT}/${name}.png`; };

async function openFrame(width: number, height: number, touch = false) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  await page.route("http://autora.test/**", (route: any) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/top.html") {
      return route.fulfill({
        contentType: "text/html",
        body: `<body style="margin:0"><iframe src="/office-app/docs/index.html${touch ? "?phone=1" : ""}" style="width:${width}px;height:${height}px;border:0;display:block"></iframe>
          <script>window.__asked=[];addEventListener("message",(e)=>{const m=e.data;if(m&&m.type==="autora:office"){window.__asked.push({op:m.op,payload:m.payload});
          if(m.op==="list-artifacts"){e.source.postMessage({type:"autora:office-result",id:m.id,ok:true,value:{artifacts:[{id:"file_1",name:"notes.txt"},{id:"file_2",name:"budget.xlsx"},{id:"file_3",name:"report.pdf"},{id:"file_4",name:"budget-q2.xlsx"}]}},"*");}
          else{e.source.postMessage({type:"autora:office-result",id:m.id,ok:true,value:{}},"*");}}});</script></body>`,
      });
    }
    return route.fulfill({ contentType: "text/html", body: editorHtml });
  });
  await page.goto("http://autora.test/top.html");
  const frame = page.frames().find((f) => f.url().includes("/docs/"))!;
  await frame.waitForSelector(".ProseMirror");
  await frame.waitForTimeout(300);
  return { page, frame, asked: () => page.evaluate(() => (window as any).__asked) };
}

const menuOpen = (frame: Frame) => frame.evaluate(() => !!document.getElementById("autora-pmenu"));
const openMenuAt = async (frame: Frame, x = 140, y = 110) => {
  await frame.evaluate(({ mx, my }) => {
    document.getElementById("p2")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: mx, clientY: my, button: 2 }));
  }, { mx: x, my: y });
  await frame.waitForSelector("#autora-pmenu");
};
const select = (frame: Frame, id: string, a: number, b: number) => frame.evaluate(({ id, a, b }) => {
  const t = document.getElementById(id)!.firstChild as Text;
  const r = document.createRange();
  r.setStart(t, a); r.setEnd(t, b);
  getSelection()!.removeAllRanges(); getSelection()!.addRange(r);
}, { id, a, b });

// ---------------------------------------------------------------- 2. click-off
{
  const { page, frame } = await openFrame(1200, 760);
  await select(frame, "p2", 4, 9);
  await openMenuAt(frame);
  await page.mouse.click(760, 320);
  await frame.waitForTimeout(120);
  const closed = !(await menuOpen(frame));
  const picked = await frame.evaluate(() => String(getSelection()));
  say("2 click-off closes", closed, closed ? "menu gone" : `still open; shot ${await shot(page, "2-clickoff")}`);
  say("2 selection kept", picked === "quick", `selection is "${picked}"`);
  await page.close();
}

// ---------------------------------------------------------------- 3. # and /
{
  const { page, frame } = await openFrame(1200, 760);
  // a) # at the very start of an empty line -> heading, no popover
  await frame.evaluate(() => {
    const p1 = document.getElementById("p1")!; const r = document.createRange();
    r.setStart(p1, 0); r.collapse(true);
    getSelection()!.removeAllRanges(); getSelection()!.addRange(r);
    (document.querySelector(".ProseMirror") as HTMLElement).focus();
  });
  await page.keyboard.type("#");
  await frame.waitForTimeout(120);
  const emptyHash = { pop: await frame.evaluate(() => !!document.getElementById("autora-ask-pop")), text: await frame.evaluate(() => document.getElementById("p1")!.textContent) };
  say("3 # on empty line starts a heading", !emptyHash.pop && emptyHash.text === "#", `popover=${emptyHash.pop} text="${emptyHash.text}"`);

  // b) # mid-line with a selection -> Ask Autora, doc unchanged
  await select(frame, "p2", 4, 9);
  await page.keyboard.type("#");
  await frame.waitForTimeout(150);
  const midHash = { pop: await frame.evaluate(() => !!document.getElementById("autora-ask-pop")), text: await frame.evaluate(() => document.getElementById("p2")!.textContent) };
  say("3 # mid-line opens Ask Autora", midHash.pop && midHash.text === "The quick brown fox jumps over the lazy dog.", `popover=${midHash.pop} text="${midHash.text}"${midHash.pop ? "" : " shot " + await shot(page, "3-midline-hash")}`);
  await page.keyboard.press("Escape");

  // c) # mid-line, caret only (no selection)
  await frame.evaluate(() => {
    const t = document.getElementById("p2")!.firstChild as Text; const r = document.createRange();
    r.setStart(t, 9); r.collapse(true);
    getSelection()!.removeAllRanges(); getSelection()!.addRange(r);
  });
  await page.keyboard.type("#");
  await frame.waitForTimeout(150);
  const caretHash = await frame.evaluate(() => !!document.getElementById("autora-ask-pop"));
  say("3 # with a bare caret mid-line opens the chat", caretHash, `popover=${caretHash}`);
  await page.keyboard.press("Escape");

  // d) / on an empty line -> file picker
  await frame.evaluate(() => {
    const p1 = document.getElementById("p1")!; const r = document.createRange();
    r.setStart(p1, 0); r.collapse(true);
    getSelection()!.removeAllRanges(); getSelection()!.addRange(r);
  });
  await page.keyboard.type("/");
  await frame.waitForTimeout(200);
  const slash = await frame.evaluate(() => ({ pop: !!document.getElementById("autora-ask-pop"), files: document.querySelectorAll("#autora-ask-pop .ask-file").length }));
  say("3 / on an empty line opens the file picker", slash.pop, `popover=${slash.pop} files=${slash.files}`);
  await page.keyboard.press("Escape");
  await page.close();
}

// ---------------------------------------------------------------- 4. icons two rows of five
{
  const { page, frame } = await openFrame(1200, 760);
  await openMenuAt(frame);
  const d = await frame.evaluate(() => {
    const bs = [...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-icons button")];
    const panel = document.querySelector<HTMLElement>("#autora-pmenu .pm-panel[data-depth='0']")!;
    const pr = panel.getBoundingClientRect();
    return {
      count: bs.length, rows: new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top))).size,
      overflow: bs.some((b) => b.getBoundingClientRect().right > pr.right + 0.5),
      panelRight: Math.round(pr.right), vw: innerWidth,
      panelOverflowsViewport: pr.right > innerWidth || pr.left < 0,
      panelScrolls: panel.scrollHeight > panel.clientHeight + 1,
    };
  });
  say("4 ten icons two rows of five at 1200", d.rows === 2 && d.count === 10 && !d.overflow, JSON.stringify(d));
  say("4 panel fits the viewport", !d.panelOverflowsViewport, `panel right ${d.panelRight} of ${d.vw}${d.panelOverflowsViewport ? " shot " + await shot(page, "4-overflow") : ""}`);
  await page.close();

  // Narrow desktop window: shrink, no third row
  const narrow = await openFrame(300, 600);
  await openMenuAt(narrow.frame, 20, 40);
  const n = await narrow.frame.evaluate(() => {
    const bs = [...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-icons button")];
    const panel = document.querySelector<HTMLElement>("#autora-pmenu .pm-panel[data-depth='0']")!;
    const pr = panel.getBoundingClientRect();
    return { rows: new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top))).size, w: Math.round(pr.width), overflow: bs.some((b) => b.getBoundingClientRect().right > pr.right + 0.5) };
  });
  say("4 narrow window shrinks, still two rows", n.rows === 2 && !n.overflow, JSON.stringify(n));
  await narrow.page.close();

  // A short desktop window: the panel must not hide its own rows behind a scroll
  const short = await openFrame(1200, 420);
  await openMenuAt(short.frame, 100, 60);
  const s = await short.frame.evaluate(() => {
    const panel = document.querySelector<HTMLElement>("#autora-pmenu .pm-panel[data-depth='0']")!;
    const pr = panel.getBoundingClientRect();
    const groups = [...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-panel[data-depth='0'] .pm-group")];
    return { panelBottom: Math.round(pr.bottom), vh: innerHeight, scrolls: panel.scrollHeight > panel.clientHeight + 1, groups: groups.length, lastGroupBottom: groups.length ? Math.round(groups[groups.length - 1].getBoundingClientRect().bottom) : 0 };
  });
  say("4 short window: panel reachable", s.panelBottom <= s.vh + 1, JSON.stringify(s) + (s.scrolls ? " (scrolls)" : ""));
  await short.page.close();

  // Phone: the same floating menu, two rows of five
  const phone = await openFrame(390, 800, true);
  await openMenuAt(phone.frame, 60, 80);
  const p = await phone.frame.evaluate(() => {
    const bs = [...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-icons button")];
    return { rows: new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top))).size, cols: getComputedStyle(document.querySelector("#autora-pmenu .pm-icons")!).gridTemplateColumns.split(" ").length, sheet: !!document.querySelector("#autora-pmenu.is-sheet") };
  });
  say("4 phone keeps two rows of five, floating", p.rows === 2 && p.cols === 5 && !p.sheet, JSON.stringify(p) + (!p.sheet ? "" : " shot " + await shot(phone.page, "4-phone-sheet")));
  await phone.page.close();
}

// ---------------------------------------------------------------- 5. root groups + 3 levels
{
  const { page, frame } = await openFrame(1200, 760);
  await openMenuAt(frame);
  const root = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='0'] .pm-group")].map((b) => b.getAttribute("data-group")));
  say("5 root holds only All commands and Autora", JSON.stringify(root) === '["All commands","Autora"]', JSON.stringify(root) + (JSON.stringify(root) === '["All commands","Autora"]' ? "" : " shot " + await shot(page, "5-root")));
  await frame.focus("#autora-pmenu .pm-group[data-group='All commands']");
  await page.keyboard.press("ArrowRight");
  await frame.waitForTimeout(120);
  const l1 = await frame.evaluate(() => ({ depth: document.querySelectorAll("#autora-pmenu .pm-panel").length, focusDepth: document.activeElement?.closest(".pm-panel")?.getAttribute("data-depth") }));
  say("5 ArrowRight opens All commands", l1.depth === 2 && l1.focusDepth === "1", JSON.stringify(l1));
  await page.keyboard.press("ArrowRight");
  await frame.waitForTimeout(120);
  const l2 = await frame.evaluate(() => ({ depth: document.querySelectorAll("#autora-pmenu .pm-panel").length, focusDepth: document.activeElement?.closest(".pm-panel")?.getAttribute("data-depth") }));
  say("5 ArrowRight opens a group at level 3", l2.depth === 3 && l2.focusDepth === "2", JSON.stringify(l2) + (l2.depth === 3 ? "" : " shot " + await shot(page, "5-level3")));
  await page.keyboard.press("ArrowLeft");
  await frame.waitForTimeout(80);
  const back1 = await frame.evaluate(() => document.querySelectorAll("#autora-pmenu .pm-panel").length);
  say("5 ArrowLeft steps back one level", back1 === 2, `panels=${back1}`);
  await page.keyboard.press("Escape");
  await frame.waitForTimeout(80);
  const back2 = await frame.evaluate(() => document.querySelectorAll("#autora-pmenu .pm-panel").length);
  say("5 Escape steps back, not out", back2 === 1, `panels=${back2}`);
  await page.keyboard.press("Escape");
  await frame.waitForTimeout(80);
  say("5 second Escape closes", !(await menuOpen(frame)), "");
  await page.close();
}

// ---------------------------------------------------------------- 6. top three, ArrowDown + Enter
{
  const { page, frame } = await openFrame(1200, 760);
  await openMenuAt(frame);
  await frame.locator(".pm-launch-in").fill("b");
  await frame.waitForTimeout(80);
  const st = await frame.evaluate(() => ({
    rows: [...document.querySelectorAll("#autora-pmenu .pm-hitrow")].map((b) => ({ t: b.querySelector("span")?.textContent ?? "", sel: b.getAttribute("aria-selected") })),
    lit: [...document.querySelectorAll("#autora-pmenu .pm-icons [data-entry]")].filter((b) => (b.getAttribute("data-hit") ?? "") !== "").length,
    litAll: [...document.querySelectorAll("#autora-pmenu [data-entry]")].filter((b) => (b.getAttribute("data-hit") ?? "") !== "").length,
  }));
  say("6 at most three suggestions", st.rows.length <= 3 && st.rows.length > 0, JSON.stringify(st.rows));
  say("6 only those are lit", st.litAll <= 3, `lit=${st.litAll} (grid ${st.lit})`);
  await frame.evaluate(() => { (window as any).__pressed = []; });
  await page.keyboard.press("ArrowDown");
  await frame.waitForTimeout(120);
  const after = await frame.evaluate(() => ({
    focusRow: document.activeElement?.className ?? "",
    focusText: document.activeElement?.querySelector?.("span")?.textContent ?? "",
    activeSel: [...document.querySelectorAll("#autora-pmenu .pm-hitrow")].findIndex((b) => b.getAttribute("aria-selected") === "true"),
  }));
  say("6 one ArrowDown steps exactly one row", after.focusRow.includes("pm-hitrow") && after.focusText === st.rows[1]?.t && after.activeSel === 1, JSON.stringify(after) + (after.focusText === st.rows[1]?.t ? "" : " shot " + await shot(page, "6-arrowdown")));
  await page.keyboard.press("Enter");
  await frame.waitForTimeout(150);
  const pressed = await frame.evaluate(() => (window as any).__pressed ?? []);
  say("6 Enter runs the highlighted one", pressed.length === 1 && pressed[0] === st.rows[1]?.t, `pressed=${JSON.stringify(pressed)} expected=${st.rows[1]?.t}`);
  await page.close();

  // A word that matches nothing still goes to Autora
  const { page: p2, frame: f2, asked } = await openFrame(1200, 760);
  await openMenuAt(f2);
  await f2.locator(".pm-launch-in").fill("zzzz");
  await p2.keyboard.press("Enter");
  await f2.waitForTimeout(150);
  const ask = (await asked()).filter((a: any) => a.op === "ask-selection");
  say("6 unmatched word still asks Autora", ask.length === 1 && ask[0].payload.instruction === "zzzz", JSON.stringify(ask));
  await p2.close();
}

await browser.close();
const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length}/${results.length} passed`);
if (bad.length) console.log(`FAILURES: ${bad.map((b) => b.n).join("; ")}`);
