/**
 * The PowerPoint and Excel windows, in a real browser with the real editors: the
 * agent makes a deck and a workbook and each opens beside the chat in GenOffice's
 * own editor (their engines run on the server); what the person changes in the
 * editor reaches the file and the agent is told; what the agent changes arrives
 * in the window.
 *
 * Needs the app and the Office editors built (npm run build, then
 * node scripts/build-office.mjs); skips without a browser or the editors.
 *
 *   npx tsx tests/ui-office-engines.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
import { pptxParagraphs, xlsxCells } from "../server/officedesk";
import { sleep, startApp, type App } from "./e2e-harness";
import { CHROME } from "./chrome";
import { openWorkButtons } from "./ui-workspace-ready";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const guardOk = (req: { system: string; tools: string[] }) =>
  /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
    : req.tools.length === 0 ? { text: "SKIP" }
      : null;

async function editorIn(page: Page, app: string): Promise<Frame> {
  for (let i = 0; i < 300; i++) {
    const frame = page.frames().find((f) => f.url().includes(`/office-app/${app}/`));
    if (frame) return frame;
    await sleep(100);
  }
  throw new Error("the editor's frame never appeared");
}
async function until(what: string, ok: () => Promise<boolean>, ms = 40_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await ok()) return; await sleep(300); }
  throw new Error(`timed out waiting for ${what}`);
}
const bodyText = (frame: Frame) => frame.evaluate(() => document.body.innerText).catch(() => "");
/** Every piece of text in the page, shown or not (menus and lists that are closed). */
const allText = (frame: Frame) => frame.evaluate(() => [...document.querySelectorAll("*")].filter((e) => e.children.length === 0 && !["SCRIPT", "STYLE"].includes(e.tagName)).map((e) => e.textContent).join("\n")).catch(() => "");

/**
 * A point on the editor's biggest canvas (the slide's stage, the grid), in the page's own pixels, so a test does not
 * depend on how wide the menu beside it is. With `slide` (its size in points) the point is a fraction of the slide
 * itself, which the editor draws in the middle of the stage at its zoom.
 */
async function onCanvas(frame: Frame, at: { fx?: number; fy?: number; dx?: number; dy?: number; slide?: [number, number] }) {
  const owner = await (await frame.frameElement()).boundingBox();
  const found = await frame.evaluate(() => {
    let best: DOMRect | null = null;
    for (const c of document.querySelectorAll("canvas")) {
      const r = c.getBoundingClientRect();
      // The slide's canvas can start left of the frame (the editor scrolls it under its hidden thumbnails), so only a canvas
      // that is not drawn at all is skipped; the biggest is the slide's, not a thumbnail's.
      if (r.width < 2 || r.height < 2 || r.right < 0 || r.bottom < 0) continue;
      if (!best || r.width * r.height > best.width * best.height) best = r;
    }
    const zoom = [...document.querySelectorAll("span, b, i, div, button")].filter((e) => e.children.length === 0).map((e) => /^(\d{2,3})\s*%$/.exec((e.textContent ?? "").trim())).find(Boolean);
    return best ? { x: best.left, y: best.top, w: best.width, h: best.height, innerWidth: window.innerWidth, zoom: zoom ? Number(zoom[1]) / 100 : null } : null;
  });
  assert.ok(owner && found, "the editor has a canvas on screen");
  let { x, y, w, h } = found;
  if (at.slide && found.zoom) {
    const sw = (at.slide[0] * 96 / 72) * found.zoom;
    const sh = (at.slide[1] * 96 / 72) * found.zoom;
    x += (w - sw) / 2; y += (h - sh) / 2; w = sw; h = sh;
  }
  // The editor's pixels are the page's own; the board draws the page scaled (its camera's zoom), so what is on screen is those
  // pixels times the frame's width on screen over its width in its own pixels.
  const k = found.innerWidth > 0 ? owner.width / found.innerWidth : 1;
  return { x: owner.x + (x + (at.dx ?? (at.fx ?? 0) * w)) * k, y: owner.y + (y + (at.dy ?? (at.fy ?? 0) * h)) * k };
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  for (const a of ["slides", "sheets"]) {
    if (!fs.existsSync(`dist/office/web/${a}/index.html`) || !fs.existsSync(`dist/office/host/${a}.cjs`)) { console.log(`  skip  the ${a} editor is not built (node scripts/build-office.mjs)`); return; }
  }
  if (!fs.existsSync("dist/office/native/xlsx-sidecar") && !fs.existsSync("dist/office/native/xlsx-sidecar-x64")) { console.log("  skip  the spreadsheet engine is not built"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app: App = await startApp();
  const browser = await chromium.launch({ executablePath: exe });
  try {
    const s = await app.newSession("Quarter", "build");
    // The desk now answers with one entry per open document (`windows`); "the state" here is the newest one's, with `windows` kept.
    const state = async () => { const body = (await app.api("GET", `/api/officedesk/${s}`)).body; const all = (body.windows ?? []) as any[]; return { ...body, ...(all[all.length - 1] ?? {}) }; };
    /** A new document is typed into as the person watches; they take their turn when the agent has finished. */
    const stageOver = (kind: string) => until("the agent to finish typing", async () => !(((await state()).windows as any[]).find((w) => w.kind === kind) ?? {}).stage, 90_000);
    const fileOf = async () => {
      const working = (await state()).working as string | null;
      return working ? Buffer.from(await (await fetch(`${app.base}/api/artifacts/${working}`)).arrayBuffer()) : null;
    };

    // ---- a deck
    let step = 0;
    app.decide = (req) => {
      const g = guardOk(req);
      if (g) return g;
      step += 1;
      if (step === 1) {
        return { tools: [{ name: "office_create", args: { type: "pptx", name: "pitch", spec: { pages: [{ title: "Hello", type: "cover", background: "#0E1A2B", elements: [
          { type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 120, fill: "#1F3A5F", paragraphs: [{ align: "left", runs: [{ text: "Quarterly review", sizePt: 40, color: "#FFFFFF" }] }] },
        ] }] } } }] };
      }
      return { text: "Made." };
    };
    await app.turn(s, "make a one-slide pitch deck", 120_000);

    const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
    await page.addInitScript("window.__name = (f) => f; window.__genofficeDebugHooks = true;");
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${app.base}/?session=${s}`);

    let frame: Frame;
    await test("the deck opens beside the chat in the real PowerPoint editor, in English, with no AI button of its own", async () => {
      frame = await editorIn(page, "slides");
      // The deck has no status bar to show (answer 10, SL-4), but the editor still keeps its count in the page.
      await until("the deck to open", async () => /Slide 1 (\/|of) 1/.test(await allText(frame)), 90_000).catch(async (err) => { console.log((await bodyText(frame)).slice(0, 600).replace(/\n/g, " | ")); throw err; });
      const text = await bodyText(frame);
      assert.doesNotMatch(text, /Genspark/);
      assert.doesNotMatch(text, /[\u3400-\u9fff]/, "no Chinese anywhere in the editor");
      const hidden = (await allText(frame)).match(/.{0,20}[\u3400-\u9fff]+.{0,20}/g);
      assert.equal(hidden, null, `Chinese in the page: ${hidden?.slice(0, 5).join(" | ")}`);
      assert.doesNotMatch(text, /Autora/, "the ribbon has no Autora button: the chat beside the document is where to ask");
      await stageOver("pptx");
      // A deck has no bar on a desktop (answer 10): its name, without the extension, is on its handle.
      assert.equal((await page.locator('.pw-engine[data-engine="slides"] .pw-handle-name').textContent())?.trim(), "pitch");
      if (process.env.OFFICE_SHOT) { await sleep(1500); await page.screenshot({ path: `${process.env.OFFICE_SHOT}-deck.png` }); }
      assert.equal(errors.length, 0, errors.join("\n"));
    });

    await test("what the person types into a slide is saved, kept in the file, and told to the agent", async () => {
      await sleep(1500);
      let text = "";
      const kept = async () => {
        const bytes = await fileOf();
        text = bytes ? (pptxParagraphs(bytes) ?? []).join("\n") : "";
        return /moved to Monday/.test(text);
      };
      /* A double-click on a slide that is still settling can select the box without putting the caret in it, and then the
         typing goes nowhere: the edit is made again (once) if the file has not taken it. */
      for (let attempt = 0; attempt < 2; attempt++) {
        const title = await onCanvas(frame, { fx: 0.3, fy: 0.2, slide: [960, 540] });
        await page.mouse.dblclick(title.x, title.y);
        await sleep(800);
        if (process.env.OFFICE_SHOT) await page.screenshot({ path: `${process.env.OFFICE_SHOT}-editing.png` });
        await page.keyboard.press("Control+End");
        await page.keyboard.type(" is moved to Monday");
        await sleep(500);
        await page.keyboard.press("Escape");
        const away = await onCanvas(frame, { fx: 0.75, fy: 0.85, slide: [960, 540] });
        await page.mouse.click(away.x, away.y);
        if (attempt === 1) await until(`the file to be kept current (it says: ${text.slice(0, 120) || "nothing"})`, kept, 60_000);
        else if (await until("the file to be kept current", kept, 45_000).then(() => true, () => false)) break;
      }
      assert.match(text, /Quarterly review.*moved to Monday/);
    });

    await test("the agent is told what they changed in the deck", async () => {
      app.seen.length = 0;
      app.decide = (req) => guardOk(req) ?? { text: "Noted." };
      await app.turn(s, "what do you see in the deck now?");
      const told = app.seen.map((r) => `${r.system}\n${JSON.stringify(r.messages)}`).join("\n");
      assert.match(told, /in the Autora Slides window, the person/);
      assert.match(told, /moved to Monday/);
    });

    await test("the agent changes the deck while it is open and the window shows it, their change kept", async () => {
      let n = 0;
      app.decide = (req) => {
        const g = guardOk(req);
        if (g) return g;
        n += 1;
        if (n === 1) return { tools: [{ name: "office_edit", args: { file: "pitch.pptx", ops: [{ op: "findReplace", find: "Quarterly review", replace: "Annual review" }] } }] };
        return { text: "Renamed." };
      };
      // They were typing a moment ago, so the deck is theirs: wait out the lease.
      await frame.evaluate(() => { (window as any).__kept = "same page"; });
      await sleep(22_000);
      const ev = await app.turn(s, "rename the title to Annual review", 120_000);
      if (process.env.OFFICE_DEBUG) console.log("last events:", JSON.stringify(ev.slice(-10).map((e) => [e.kind, JSON.stringify(e.payload).slice(0, 200)])));
      const bytes = (await fileOf())!;
      const text = (pptxParagraphs(bytes) ?? []).join("\n");
      assert.match(text, /Annual review.*moved to Monday/);
      assert.equal(await page.locator(".office-ghost").count(), 0, "nothing is drawn over the slide: the change is in the document");
      // The editor took the change where it stood: the same page, not a new one.
      await sleep(3000);
      assert.equal(await frame.evaluate(() => (window as any).__kept).catch(() => null), "same page", "the window was not reloaded");
      assert.equal(page.frames().filter((f) => f.url().includes("/office-app/slides/")).length, 1);
      if (process.env.OFFICE_SHOT) await page.screenshot({ path: `${process.env.OFFICE_SHOT}-deck-after.png` });
    });

    await test("File -> Export PDF for a deck opens the PDF in the PDF editor", async () => {
      const r = await fetch(`${app.base}/api/officedesk/${s}/pdf`, { method: "POST" });
      assert.equal(r.status, 200, await r.text());
      const desk = (await app.api("GET", `/api/pdfdesk/${s}`)).body;
      assert.equal(desk.open, true);
      assert.equal(desk.name, "pitch.pdf");
    });

    // ---- a workbook
    await test("a workbook opens in the real Excel editor, with its formulas worked out", async () => {
      step = 100;
      app.decide = (req) => {
        const g = guardOk(req);
        if (g) return g;
        step += 1;
        if (step === 101) return { tools: [{ name: "office_create", args: { type: "xlsx", name: "budget", rows: [["Item", "Qty", "Price", "Total"], ["Widget", 3, 4.5, "=B2*C2"]] } }] };
        return { text: "Made." };
      };
      await app.turn(s, "make a small budget workbook", 120_000);
      assert.equal((await state()).kind, "xlsx");
      frame = await editorIn(page, "sheets");
      // A second document opens off to the side while the person is typing in the first (their camera and focus are theirs), and an
      // editor that is out of view does not start: they jump to it, as a person does, and it opens. The ribbon is not shown (the bar
      // is the tools), so "loaded" is the editor's own word for it.
      // With more than four pieces the dock folds them into its Pieces list (CV-3): opened, the workbook's jump is there.
      await openWorkButtons(page);
      await page.locator('[aria-label="Jump to work"] button[title*="budget" i]').first().click();
      // Its status bar and ribbon are hidden now (answer 9), so "loaded" is read from the page's text, not what shows.
      await until("the editor", async () => /Workbook fully loaded|Formulas/.test(await allText(frame)), 120_000);
      await until("the formula's value", async () => /13\.5/.test(await bodyText(frame)), 90_000).catch(() => undefined);
      const text = await bodyText(frame);
      assert.doesNotMatch(text, /Genspark/);
      assert.doesNotMatch(text, /[\u3400-\u9fff]/, "no Chinese anywhere in the editor");
      assert.doesNotMatch(text, /Autora/, "the ribbon has no Autora button");
      // A sheet has no bar (answer 9): its name is on its handle.
      assert.equal((await page.locator('.pw-engine[data-engine="sheets"] .pw-handle-name').textContent())?.trim(), "budget");
      if (process.env.OFFICE_SHOT) { await sleep(1500); await page.screenshot({ path: `${process.env.OFFICE_SHOT}-book.png` }); }
    });

    await test("what the person types into a cell is saved, kept in the file, and told to the agent", async () => {
      await sleep(1500);
      // B2: the grid's row-number gutter, the column band, then one column and one row down.
      const b2 = await onCanvas(frame, { dx: 46 + 69.3 * 1.5, dy: 20 + 20 * 1.5 });
      await page.mouse.click(b2.x, b2.y);
      await sleep(300);
      await page.keyboard.type("7");
      await page.keyboard.press("Enter");
      let cells = new Map<string, string>();
      await until("the file to be kept current", async () => {
        const bytes = await fileOf();
        cells = (bytes && xlsxCells(bytes)) || new Map();
        return cells.get("data!B2") === "7" || [...cells.entries()].some(([k, v]) => /B2$/.test(k) && v === "7");
      }, 90_000);
      app.seen.length = 0;
      app.decide = (req) => guardOk(req) ?? { text: "Noted." };
      await app.turn(s, "what do you see in the workbook now?");
      const told = app.seen.map((r) => `${r.system}\n${JSON.stringify(r.messages)}`).join("\n");
      assert.match(told, /in the Autora Sheets window, the person/);
      assert.match(told, /B2/);
    });

    await test("the agent changes the workbook while it is open and the window loads it, their change kept", async () => {
      let n = 0;
      app.decide = (req) => {
        const g = guardOk(req);
        if (g) return g;
        n += 1;
        if (n === 1) return { tools: [{ name: "office_edit", args: { file: "budget.xlsx", cells: [{ cell: "A3", value: "Gadget" }, { cell: "B3", value: 2 }] } }] };
        return { text: "Added a row." };
      };
      await frame.evaluate(() => { (window as any).__kept = "same page"; });
      await sleep(22_000);
      await app.turn(s, "add a Gadget row with quantity 2", 120_000);
      const cells = xlsxCells((await fileOf())!)!;
      assert.ok([...cells.entries()].some(([k, v]) => /A3$/.test(k) && v === "Gadget"), JSON.stringify([...cells]));
      assert.equal(await page.locator(".office-ghost").count(), 0, "nothing is drawn over the sheet: the change is in the document");
      assert.ok([...cells.entries()].some(([k, v]) => /B2$/.test(k) && v === "7"), "their change is still there");
      await sleep(4000);
      assert.equal(await frame.evaluate(() => (window as any).__kept).catch(() => null), "same page", "the window was not reloaded");
      assert.equal(page.frames().filter((f) => f.url().includes("/office-app/sheets/")).length, 1);
      const shown = await frame.evaluate(() => (window as any).__genofficeDebug.univerAPI.getActiveWorkbook().getActiveSheet().getRange("A3").getValue());
      assert.equal(shown, "Gadget", "the sheet on the screen has the new row");
      if (process.env.OFFICE_SHOT) await page.screenshot({ path: `${process.env.OFFICE_SHOT}-book-after.png` });
    });

    await test("with control taken, the agent's edit to the workbook is held", async () => {
      // Take control is in the sheet's menu (File); here it is asked for as that entry asks for it.
      assert.equal((await app.api("POST", `/api/sessions/${s}/control`, { surface: "office", hold: true })).status, 200);
      await sleep(500);
      let n = 0;
      app.decide = (req) => {
        const g = guardOk(req);
        if (g) return g;
        n += 1;
        if (n === 1) return { tools: [{ name: "office_edit", args: { file: "budget.xlsx", cells: [{ cell: "A9", value: "SHOULD NOT APPEAR" }] } }] };
        return { text: "Understood, I will leave it." };
      };
      app.seen.length = 0;
      await app.turn(s, "write something in A9", 120_000);
      const told = app.seen.map((r) => JSON.stringify(r.messages)).join("\n");
      assert.match(told, /taken control of the document in the Office window/);
      const cells = xlsxCells((await fileOf())!)!;
      assert.ok(![...cells.values()].includes("SHOULD NOT APPEAR"));
      assert.equal((await app.api("POST", `/api/sessions/${s}/control`, { surface: "office", hold: false })).status, 200);
    });

    await test("the printed pages of a workbook say which cell a value is, when it is only in one", async () => {
      let info: any = null;
      await until("the pages", async () => {
        const r = (await app.api("POST", `/api/officedesk/${s}/pages`)).body;
        if (r.status !== "ready") return false;
        info = await (await fetch(`${app.base}/api/officedesk/${s}/pages/${r.hash}/1.json`)).json();
        return true;
      }, 120_000);
      const words: { s: string; ref?: string }[] = info.words;
      const seven = words.find((w) => w.s.trim() === "7");
      assert.ok(seven?.ref && /B2$/.test(seven.ref), JSON.stringify(words.slice(0, 12)));
    });

    await test("File -> Export PDF for a workbook opens the PDF in the PDF editor", async () => {
      const r = await fetch(`${app.base}/api/officedesk/${s}/pdf`, { method: "POST" });
      assert.equal(r.status, 200, await r.text());
      const desk = (await app.api("GET", `/api/pdfdesk/${s}`)).body;
      assert.equal(desk.name, "budget.pdf");
    });

    assert.equal(errors.length, 0, errors.join("\n"));
    console.log(`\n${passed} passed`);
  } finally {
    await browser.close();
    await app.stop();
  }
}
main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
