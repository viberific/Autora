/**
 * The PDF window, in a real browser with the real editor: Spectra-PDF's own
 * renderer (spectra-editor/), served by Autora and driven by Spectra's own
 * Python engine through the server.
 *
 * What this checks is the wire, end to end: the agent signs a file and the
 * window opens beside the chat with the document drawn from the file on disk;
 * the editor runs sandboxed with no origin of its own, so every command it makes
 * is relayed through the window that holds it; the agent's next edit lands in
 * the editor without the person doing anything; put away, it stays away; and on
 * a phone it is a tab in the pinned view that can go full screen.
 *
 * Needs the editor and the engine built (npm run build, node
 * scripts/build-spectra.mjs); skips without a browser.
 *
 *   npx tsx tests/ui-pdfwindow.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { openWorkButtons } from "./ui-workspace-ready";
import { openPdfGroup, pdfMenuEntry, pressIn } from "./ui-pdf-menu";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function lease(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([612, 792]);
  p.drawText("Lease agreement", { x: 50, y: 740, size: 22, font });
  p.drawText("Tenant signature: ____________________", { x: 50, y: 200, size: 12, font });
  // Two more pages, for an edit that goes on several.
  for (const word of ["Schedule A", "Schedule B"]) doc.addPage([612, 792]).drawText(word, { x: 50, y: 740, size: 22, font });
  return Buffer.from(await doc.save());
}

/** The editor's frame: the only one served from the editor's own directory. */
async function editorIn(page: Page): Promise<Frame> {
  for (let i = 0; i < 150; i++) {
    const frame = page.frames().find((f) => f.url().includes("/spectra-editor/"));
    if (frame) return frame;
    await sleep(100);
  }
  throw new Error("the editor's frame never appeared");
}

/** Whether a page has been drawn: dark pixels on a canvas the size of a page. */
async function drawn(frame: Frame): Promise<boolean> {
  return frame.evaluate(() => [...document.querySelectorAll("canvas")].some((c) => {
    if (c.width < 100) return false;
    const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    for (let i = 0; i < data.length; i += 4 * 13) if (data[i] < 120) ink++;
    return ink > 20;
  }));
}

/* The window hands the editor its file once it is up, and that can be a reload of the frame (the same thing the test below counts):
   a frame that was evaluated while it went is detached for good, so each look is at the editor's frame as it is now. */
async function waitDrawn(frame: Frame): Promise<boolean> {
  for (let i = 0; i < 60; i++) {
    const page = frame.page();
    const now = page.frames().find((f) => f.url().includes("/spectra-editor/") && !f.isDetached()) ?? frame;
    if (await drawn(now).catch(() => false)) return true;
    await sleep(250);
  }
  return false;
}

/** A press on one of the editor's own controls, made in its page. Playwright's hit test through the board's scaled frame reports a
    control "intercepted" that a person can press (ui-office-needs does the same), so the press is delivered to the control itself. */
const tap = (frame: Frame, selector: string) => frame.locator(selector).first().dispatchEvent("click");

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/spectra-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe });
  try {
    const up = await fetch(`${app.base}/api/artifacts`, {
      method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": "lease.pdf" }, body: new Uint8Array(await lease()),
    });
    const file = (await up.json()).artifact.id;
    const s = await app.newSession("Lease");
    let n = 0;
    app.decide = () => n++ === 0
      ? { tools: [{ name: "pdf_edit", args: { file, add: [
        { type: "text", text: "Jane Tenant", page: 1, x: 170, y: 520, size: 16 },
        { type: "signature", text: "Jane Tenant", page: 1, x: 160, y: 560 },
        { type: "stamp", stamp: "approved", page: 1, x: 420, y: 120 },
      ] } }] }
      : { text: "Signed and stamped." };
    await app.turn(s, "sign the lease as Jane Tenant");

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error" && !/WebSocket|ws:\/\//.test(m.text())) errors.push(m.text()); });
    /* Every load of the editor's frame, counted from the page's own event:
       the window reloads it onto the file the agent has just written, and that
       reload is how the edit is seen to arrive. */
    let editorLoads = 0;
    page.on("framenavigated", (f) => { if (f.url().includes("/spectra-editor/")) editorLoads += 1; });
    await page.goto(`${app.base}/?session=${s}`);
    let editor!: Frame;

    await test("what the agent signs opens beside the chat, drawn by the engine", async () => {
      await page.waitForSelector(".app-pane .pdf-window", { timeout: 20_000 });
      assert.equal(await page.getByRole("region", { name: "Panacea workspace", exact: true }).count(), 1);
      // On a desktop the PDF is a piece (docs/PANACEA-SPEC.md S-X3): its handle on the board, and no title bar or tool rail.
      await page.waitForSelector('.pw-engine[data-engine="pdf"] .pw-handle', { timeout: 10_000 });
      assert.equal(await page.locator('[data-engine="pdf"] .pw-engine-head').count(), 0, "no title bar");
      assert.equal(await page.locator(".pdf-window .pdf-bar").count(), 0, "no bar of window buttons");
      editor = await editorIn(page);
      if (!(await waitDrawn(editor))) {
        /* Why it did not draw: what the frame has, and what the server said
           while it was starting. A frame that is up but empty is a bridge
           problem, and this is the line that says which one. */
        const inside = await editor.evaluate(() => ({
          href: location.href,
          ready: document.readyState,
          html: document.documentElement.outerHTML.slice(0, 200),
          text: document.body?.innerText.replace(/\s+/g, " ").slice(0, 200) ?? "",
          tabs: [...document.querySelectorAll("[data-tab-path]")].length,
          canvases: [...document.querySelectorAll("canvas")].map((c) => `${c.width}x${c.height}`),
          resources: performance.getEntriesByType("resource").map((r) => r.name.split("/").pop()),
        }));
        const direct = await page.evaluate(async (u) => {
          const r = await fetch(u);
          return { status: r.status, type: r.headers.get("content-type"), length: (await r.text()).length };
        }, new URL(editor.url()).pathname);
        throw new Error(`the page was not drawn: ${JSON.stringify(inside)} served: ${JSON.stringify(direct)}\nerrors: ${errors.join("\n")}\n${app.log().slice(-600)}`);
      }
      const tabs = await editor.evaluate(() => [...document.querySelectorAll("[data-tab-path]")].map((t) => t.getAttribute("data-tab-path")));
      assert.equal(tabs.length, 1, "one document is open");
      assert.match(String(tabs[0]), /lease/i);
    });

    await test("the editor runs without an origin of its own, on Autora's side of the wire", async () => {
      assert.equal(await editor.evaluate(() => String(origin)), "null", "the frame has no origin to reach the app with");
      // The page counter is the engine's own answer (get_page_count) relayed in:
      // nothing would be open at all if the commands were not arriving.
      const counter = editor.locator('input[aria-label="Current page"]').first();
      assert.equal(await counter.inputValue(), "1", "the engine's page count reached the editor");
    });

    await test("a right-click in the document opens the piece's menu: the launcher, up to ten quick icons that say why, and every group under All commands", async () => {
      // No bar of tools down the side: the menu is the way to every tool (S-M2).
      assert.equal(await editor.evaluate(() => document.documentElement.classList.contains("autora-piece")), true);
      assert.equal(await editor.locator('[data-testid="phone-bar"]').count(), 0, "no tool rail");
      await editor.evaluate(() => {
        const at = document.querySelector(".textLayer span") ?? document.querySelector(".app-shell canvas")!;
        const r = at.getBoundingClientRect();
        at.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 }));
      });
      await editor.waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 5_000 });
      const m = await editor.evaluate(() => ({
        caret: document.activeElement?.classList.contains("pm-launch-in") ?? false,
        icons: [...document.querySelectorAll("#autora-pmenu .pm-icons [data-entry]")].map((b) => b.getAttribute("aria-label") ?? ""),
        groups: [...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='0'] .pm-group")].map((b) => b.getAttribute("data-group")),
      }));
      assert.equal(m.caret, true, "the caret waits in the launcher");
      assert.ok(m.icons.length >= 1 && m.icons.length <= 10, `${m.icons.length} icons`);
      assert.ok(m.icons.every((l) => /\. (Pinned by you|A default for PDFs)\.$/.test(l)), m.icons.join(" | "));
      assert.deepEqual(m.groups, ["All commands", "Autora"]);
      await pressIn(editor, "#autora-pmenu .pm-group[data-group='All commands']");
      await editor.waitForSelector("#autora-pmenu .pm-panel[data-depth='1']");
      const nested = await editor.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='1'] .pm-group")].map((b) => b.getAttribute("data-group") ?? ""));
      for (const g of ["Mark up", "Sign", "Fill", "Redact", "Insert", "Pages", "Edit", "Panels", "Tools", "File", "Menu bar"]) assert.ok(nested.includes(g), `group ${g} in ${nested.join(", ")}`);
      // Words typed find the tool, whichever group it is in.
      await editor.locator("#autora-pmenu .pm-launch-in").fill("stamp");
      await editor.waitForSelector("#autora-pmenu .pm-hitrow", { timeout: 5_000 });
      assert.match((await editor.locator("#autora-pmenu .pm-hitrow").first().textContent()) ?? "", /Stamp/);
      await editor.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
      await editor.waitForSelector("#autora-pmenu", { state: "detached", timeout: 5_000 });
    });

    await test("with Visible work off, the edit is done on the server and the editor loads it", async () => {
      const before = editorLoads;
      let k = 0;
      app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : k++ === 0
        ? { tools: [{ name: "pdf_edit", args: { file, add: [{ type: "text", text: "Second witness", page: 1, x: 60, y: 700, size: 13 }] } }] }
        : { text: "Added." };
      await app.turn(s, "add a second witness");
      for (let i = 0; i < 100 && editorLoads === before; i++) await sleep(200);
      assert.ok(editorLoads > before, "the window took the editor back to the file as it is now");
      const done = (await app.events(s)).filter((e) => e.kind === "tool.result" || e.kind === "tool.error").slice(-1)[0];
      assert.doesNotMatch(String((done?.payload as { preview?: string } | undefined)?.preview ?? ""), /by hand/i);
      const again = await editorIn(page);
      assert.ok(await waitDrawn(again), "and draws it");
    });

    await test("Save in the menu presses the editor's own Save; the handle says only Saving… while it goes, and no agent wakes", async () => {
      const asked = app.seen.length;
      const state = page.locator('.pw-engine[data-engine="pdf"] .pw-handle-state');
      await pdfMenuEntry(page, "@save");
      // S-W5: "Saving…" or "Not saved", and nothing once it is saved.
      for (let i = 0; i < 10 && !(await state.count()); i++) await sleep(100);
      const says = async () => ((await state.count()) ? ((await state.first().textContent()) ?? "") : "");
      for (let i = 0; i < 100 && /Saving/.test(await says()); i++) await sleep(200);
      assert.equal(await page.locator('.pw-engine[data-engine="pdf"] .pw-handle-state.is-warn').count(), 0, "it was saved");
      assert.equal(await state.count(), 0, "and the handle says nothing more");
      assert.equal(app.seen.length, asked, "saving asked the model nothing");
    });

    await test("put away, it stays away until the agent works on a PDF again", async () => {
      await pdfMenuEntry(page, "@close");
      // Closing a window asks first (it can lose the person's place); the answer is theirs.
      await page.getByRole("alertdialog").getByRole("button", { name: "Close", exact: true }).click();
      await page.waitForSelector(".pdf-window", { state: "detached", timeout: 5_000 });
      assert.equal((await app.api("GET", `/api/pdfdesk/${s}`)).body.open, false);
    });
    /* The 400s are the port's own refusals: the renderer asks on the way up for
       desktop things Autora has no answer for (the Windows ICC assent, the
       startup notice), and each is refused by name rather than faked -- the
       server's answer says which, and `That is not available in Autora's PDF
       window.` is what the editor shows. Anything else on the page is a bug. */
    const unexpected = errors.filter((e) => !/status of 400/.test(e));
    assert.deepEqual(unexpected, [], "the page threw");
    await page.close();

    await test("on a phone it is a tab in the pinned view, and goes full screen", async () => {
      let k = 0;
      app.decide = () => k++ === 0 ? { tools: [{ name: "pdf_look", args: { file } }] } : { text: "Here it is." };
      await app.turn(s, "show me the lease");
      const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector('.pw-engine[data-engine="pdf"] .pdf-window', { timeout: 20_000 });
      await openWorkButtons(phone);
      await phone.getByRole("navigation", { name: "Jump to work" }).getByRole("button", { name: "Jump to PDF", exact: true }).click();
      await phone.tap('.pdf-bar button[aria-label="Full screen"]');
      /* Full screen on a phone is the tool and nothing else: the app's top bar and the conversation are put away (styles.css
         .is-takeover; Autora is a bubble over the tool), and the window has the phone's whole screen. */
      await phone.waitForSelector(".pdf-window.is-full", { timeout: 5_000 });
      await sleep(1200);
      const full = await phone.locator(".pdf-window.is-full").boundingBox();
      assert.ok(full && full.width >= 389 && full.height >= 700, `the real editor has the phone's whole screen: ${JSON.stringify(full)}`);
      const away = await phone.evaluate(`({ conversation: getComputedStyle(document.querySelector(".conversation-flow")).visibility, top: getComputedStyle(document.querySelector("header.top")).visibility })`) as { conversation: string; top: string };
      assert.deepEqual(away, { conversation: "hidden", top: "hidden" }, "the conversation and the top bar are put away");
      await phone.tap('.pdf-bar button[aria-label="Back to the conversation"]');
      assert.equal(await phone.locator(".pdf-window.is-full").count(), 0);
      assert.equal(await phone.evaluate(`getComputedStyle(document.querySelector(".conversation-flow")).visibility`), "visible", "and the conversation is back once it is left");
      // Restored on the canvas too (a maximised window is kept with it), before this page goes.
      for (let i = 0; i < 40; i++) {
        const doc = (await app.api("GET", `/api/panacea/${s}/doc`)).body?.doc as { windows?: { id: string; was?: unknown }[] } | undefined;
        if (!doc?.windows?.some((w) => w.id === "engine:pdf" && w.was)) break;
        await sleep(150);
      }
      await phone.close();
    });

    await test("on a phone the editor is the paired-down one: a bar of coloured tools that fits without scrolling, the desktop chrome put away", async () => {
      const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector('.pw-engine[data-engine="pdf"] .pdf-window', { timeout: 20_000 });
      // The board is still gliding to the window as the page opens, so a tap that waits for the button to hold still never gets its turn: the press is
      // delivered to the button itself (the same as the editor's own controls, above).
      await phone.locator('.pdf-bar button[aria-label="Full screen"]').dispatchEvent("click");
      // Maximised at the board's real size once the sheet has dropped and the view has glided there.
      await phone.waitForSelector(".pdf-window.is-full", { timeout: 5_000 }); // the conversation is put away under a full-screen tool
      await phone.waitForFunction(() => Math.round(document.querySelector(".pdf-bar")?.getBoundingClientRect().height ?? 0) === 48, null, { timeout: 5_000 }).catch(() => undefined);
      // The window's own bar: the name and round buttons, not a row of text pills.
      assert.equal(await phone.locator(".pdf-bar .pdf-pill").count(), 0);
      // One set of measurements for every window's bar (styles.css, "Tool windows on a phone"): 48px tall, 40px soft-square buttons.
      const sizes = await phone.evaluate(() => ({
        bar: Math.round(document.querySelector(".pdf-bar")!.getBoundingClientRect().height),
        buttons: [...document.querySelectorAll(".pdf-bar button")].map((b) => { const r = b.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)} ${getComputedStyle(b).borderRadius}`; }),
      }));
      assert.equal(sizes.bar, 48, JSON.stringify(sizes));
      assert.ok(sizes.buttons.length >= 2 && sizes.buttons.every((b) => b === "40x40 12px"), `bar buttons: ${sizes.buttons.join(", ")}`);
      assert.equal(await phone.locator('.pdf-bar button[aria-label="Take control"]').count(), 1);
      const frame = await editorIn(phone);
      assert.ok(await waitDrawn(frame), "the page is still drawn");
      await frame.waitForSelector('[data-testid="phone-bar"]', { timeout: 10_000 });
      const shown = (testid: string) => frame.evaluate((id) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        return !!el && getComputedStyle(el).display !== "none";
      }, testid);
      assert.equal(await shown("menubar"), false, "no menu bar");
      assert.equal(await shown("main-toolbar"), false, "no desktop toolbar");
      assert.equal(await shown("tab-strip"), false, "no tab strip");
      assert.equal(await shown("phone-bar"), true);

      // The bar: the default tools that fit, then the grid button, in round buttons that all sit on screen and never scroll.
      const bar = await frame.evaluate(() => {
        const nav = document.querySelector('[data-testid="phone-bar"]') as HTMLElement;
        const buttons = [...nav.querySelectorAll("button")];
        return {
          ids: buttons.map((b) => b.getAttribute("data-phone")),
          scrolls: nav.scrollWidth > nav.clientWidth,
          onScreen: buttons.every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width === r.height && r.width >= 40; }),
          round: buttons.every((b) => getComputedStyle(b).borderRadius === "50%"),
          colours: new Set(buttons.map((b) => getComputedStyle(b).getPropertyValue("--tc").trim())).size,
        };
      });
      // As many of the defaults as the window's width holds, in order (full screen on a 390px phone, all seven), and the
      // grid last, where the rest are.
      const defaults = ["select", "text", "highlight", "draw", "shape", "redact", "sign"];
      assert.equal(bar.ids[bar.ids.length - 1], "grid", `the grid last: ${bar.ids.join(", ")}`);
      assert.ok(bar.ids.length >= 6, `most of the defaults fit: ${bar.ids.join(", ")}`);
      assert.deepEqual(bar.ids.slice(0, -1), defaults.slice(0, bar.ids.length - 1), "the defaults, in order");
      assert.equal(bar.scrolls, false, "it never scrolls");
      assert.ok(bar.onScreen && bar.round, "round, thumb-sized, all on screen");
      assert.ok(bar.colours >= 7, "each tool wears its own colour");
      // A narrower phone shows fewer, not a scrolling bar.
      await phone.setViewportSize({ width: 320, height: 700 });
      await sleep(300);
      const narrow = await frame.evaluate(() => { const nav = document.querySelector('[data-testid="phone-bar"]') as HTMLElement; return { n: nav.querySelectorAll("button").length, scrolls: nav.scrollWidth > nav.clientWidth, last: nav.querySelector("button:last-child")?.getAttribute("data-phone") }; });
      assert.ok(narrow.n < 8 && !narrow.scrolls && narrow.last === "grid", JSON.stringify(narrow));
      await phone.setViewportSize({ width: 390, height: 844 });
      await sleep(300);

      // Draw: one 46px row of three colours, a wheel and a thickness slider; the choices reach the mark.
      await tap(frame, '[data-phone="draw"]');
      await frame.waitForSelector('[data-testid="phone-tray"][data-mode="ink"]', { timeout: 10_000 });
      assert.equal(await frame.locator('[data-testid="secondary-toolbar"]:visible').count(), 0, "Spectra's own strip steps aside");
      const tray = await frame.evaluate(() => {
        const t = document.querySelector('[data-testid="phone-tray"]') as HTMLElement;
        return { h: Math.round(t.getBoundingClientRect().height), swatches: t.querySelectorAll(".autora-swatch").length, wheel: !!t.querySelector('[data-testid="phone-wheel"]'), slider: !!t.querySelector('[data-testid="phone-width"]') };
      });
      assert.ok(tray.h <= 52 && tray.swatches === 3 && tray.wheel && tray.slider, JSON.stringify(tray));
      const box = (await (await frame.frameElement()).boundingBox())!;
      const stroke = async (dy: number) => {
        await phone.mouse.move(box.x + 80, box.y + dy); await phone.mouse.down();
        await phone.mouse.move(box.x + 160, box.y + dy + 40, { steps: 6 }); await phone.mouse.move(box.x + 240, box.y + dy, { steps: 6 }); await phone.mouse.up();
        await sleep(300);
      };
      await tap(frame, '.autora-tray .autora-swatch >> nth=0');
      await frame.$eval('[data-testid="phone-width"]', (el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; set.call(el, "9"); el.dispatchEvent(new Event("input", { bubbles: true })); });
      // On the page, above the tray and the bar along the frame's foot, whatever the frame's height.
      await stroke(Math.round(box.height * 0.35));
      const inks = () => frame.evaluate(() => [...document.querySelectorAll("svg polyline")].map((p) => [p.getAttribute("stroke"), Number(p.getAttribute("stroke-width") ?? 0)]).filter(([, w]) => (w as number) > 0));
      const first = await inks();
      assert.ok(first.some(([c, w]) => c === "#e0393e" && (w as number) > 5), `the red, thick stroke: ${JSON.stringify(first)}`);

      // Shapes: the left button steps through the figures, and the wheel colours what is drawn.
      await tap(frame, '[data-phone="shape"]');
      await frame.waitForSelector('[data-testid="phone-shape"]', { timeout: 10_000 });
      const figure = () => frame.evaluate(() => document.querySelector('[data-testid="phone-shape"]')!.getAttribute("aria-label"));
      assert.match((await figure())!, /Box/);
      await tap(frame, '[data-testid="phone-shape"]');
      assert.match((await figure())!, /Circle/);
      await tap(frame, '[data-testid="phone-shape"]');
      await tap(frame, '[data-testid="phone-shape"]');
      await tap(frame, '[data-testid="phone-shape"]');
      await tap(frame, '[data-testid="phone-shape"]');
      await tap(frame, '[data-testid="phone-shape"]');
      await tap(frame, '[data-testid="phone-shape"]');
      assert.match((await figure())!, /Box/, "seven figures, then round to the first");
      await frame.$eval('[data-testid="phone-wheel"]', (el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; set.call(el, "#10b981"); el.dispatchEvent(new Event("input", { bubbles: true })); });
      await sleep(200);
      await phone.mouse.move(box.x + 80, box.y + box.height * 0.45); await phone.mouse.down(); await phone.mouse.move(box.x + 220, box.y + box.height * 0.6, { steps: 6 }); await phone.mouse.up();
      await sleep(500);
      assert.ok(await frame.evaluate(() => [...document.querySelectorAll("rect,ellipse")].some((e) => e.getAttribute("stroke") === "#10b981")), "a green box was drawn");
      await tap(frame, '.autora-tray-x');
      await frame.waitForSelector('[data-testid="phone-tray"]', { state: "detached", timeout: 10_000 });

      // Redact: a tap on a word marks that word, with handles to change it.
      await tap(frame, '[data-phone="redact"]');
      await frame.waitForSelector('[data-testid="phone-tray"][data-mode="redact"]', { timeout: 10_000 });
      const word = await frame.evaluate(() => {
        const span = [...document.querySelectorAll(".textLayer span")].find((x) => x.textContent?.includes("Lease"));
        const node = span!.firstChild!;
        const at = node.textContent!.indexOf("agreement");
        const r = document.createRange(); r.setStart(node, at); r.setEnd(node, at + 9);
        const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width };
      });
      await phone.touchscreen.tap(box.x + word.x, box.y + word.y);
      await frame.waitForSelector(".page-redact", { timeout: 10_000 });
      const mark = await frame.evaluate(() => { const m = document.querySelector(".page-redact")!.getBoundingClientRect(); return { w: m.width, handles: document.querySelectorAll(".autora-redact-handle").length }; });
      assert.equal(mark.handles, 4, "a handle on each side");
      assert.ok(mark.w > word.w * 0.8 && mark.w < word.w * 1.6, `the mark is about the word (${mark.w} vs ${word.w})`);
      await tap(frame, '.autora-tray-x');

      // Sign: Draw or Type, never an image.
      await tap(frame, '[data-phone="sign"]');
      await frame.waitForSelector('[data-testid="signature-door-draw"]', { timeout: 10_000 });
      assert.equal(await frame.locator('[data-testid="signature-door-type"]:visible').count(), 1);
      assert.equal(await frame.locator('[data-testid="signature-door-import"]:visible').count(), 0, "no image door on a phone");
      const fits = await frame.evaluate(() => { const d = document.querySelector('[role="dialog"]')!.getBoundingClientRect(); return d.left >= 0 && d.right <= innerWidth; });
      assert.ok(fits, "the dialog fits the screen");
      await phone.keyboard.press("Escape");
      await frame.waitForSelector('[role="dialog"]', { state: "detached", timeout: 10_000 });

      // The grid: every tool, in the middle of the screen, with a close button.
      await tap(frame, '[data-phone="grid"]');
      await frame.waitForSelector('[data-testid="phone-grid"]', { timeout: 10_000 });
      const grid = await frame.evaluate(() => {
        const g = document.querySelector('[data-testid="phone-grid"]')!.getBoundingClientRect();
        const x = document.querySelector('[data-testid="phone-grid-close"]')!.getBoundingClientRect();
        return { centred: Math.abs(g.left + g.width / 2 - innerWidth / 2) < 2, closeAtRight: x.right > g.right - 40 && x.top < g.top + 50, tiles: document.querySelectorAll("[data-tile]").length };
      });
      assert.ok(grid.centred, "centred");
      assert.ok(grid.closeAtRight, "a close button at the top right");
      assert.ok(grid.tiles >= 40, `every tool is in it (${grid.tiles})`);
      for (const id of ["note", "stamp", "callout", "organize", "protect", "measure"]) assert.equal(await frame.locator(`[data-tile="${id}"]`).count(), 1, id);
      await tap(frame, '[data-testid="phone-grid-close"]');
      await frame.waitForSelector('[data-testid="phone-grid"]', { state: "detached", timeout: 10_000 });
      // A tile from the grid arms the tool: Note brings its own tray.
      await tap(frame, '[data-phone="grid"]');
      await tap(frame, '[data-tile="note"]');
      await frame.waitForSelector('[data-testid="phone-tray"][data-mode="note"]', { timeout: 10_000 });
      await tap(frame, '.autora-tray-x');

      // Find is Spectra's own find bar, one row.
      await tap(frame, '[data-phone="find"]');
      await frame.waitForSelector('[data-testid="find-bar"]', { timeout: 10_000 });
      assert.equal(await frame.evaluate(() => [...document.querySelectorAll('[data-testid="find-bar"] button')].filter((b) => b.getClientRects().length > 0).length), 1, "only the close button");

      // A press and hold on the page opens the same menu a desktop's right-click does, as Pages' does on a phone. A phone's
      // window has no handle, so File has no Rename or Close, and its Maximise is the window's Full screen.
      await frame.evaluate(() => {
        const at = document.querySelector(".textLayer span") ?? document.querySelector(".app-shell canvas")!;
        const r = at.getBoundingClientRect();
        at.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch", isPrimary: true, clientX: r.left + 4, clientY: r.top + 4 }));
      });
      await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 5_000 });
      await frame.evaluate(() => document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" })));
      await sleep(500);
      await tap(frame, "#autora-pmenu .pm-group[data-group='All commands']");
      await tap(frame, "#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group='File']");
      await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='2']", { timeout: 5_000 });
      const file = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='2'] [data-entry]")].map((b) => `${b.getAttribute("data-entry")}=${b.textContent?.trim()}`));
      for (const gone of ["@rename", "@linkto", "@close"]) assert.ok(!file.some((e) => e.startsWith(`${gone}=`)), `no ${gone} on a phone: ${file.join(", ")}`);
      assert.ok(file.includes("@max=Full screen") && file.some((e) => e.startsWith("@save=")) && file.some((e) => e.startsWith("@load=")), file.join(", "));
      await tap(frame, "#autora-pmenu [data-entry='@max']");
      await phone.waitForSelector(".pdf-window.is-full", { state: "detached", timeout: 5_000 });
      await phone.close();
    });

    await test("on a desktop it is a piece with no bar: its menu reaches every tool, the cards for the open tool, the pins, Spectra's panels and its menu bar", async () => {
      const wide = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await wide.goto(`${app.base}/?session=${s}`);
      await wide.waitForSelector('.pw-engine[data-engine="pdf"] .pw-handle', { timeout: 20_000 });
      let frame = await editorIn(wide);
      assert.ok(await waitDrawn(frame), "the page is drawn");
      frame = await editorIn(wide);
      await frame.waitForFunction(() => document.documentElement.classList.contains("autora-piece"), null, { timeout: 10_000 });
      assert.equal(await frame.evaluate(() => document.documentElement.classList.contains("autora-desktop")), true);
      assert.equal(await frame.evaluate(() => document.documentElement.classList.contains("autora-phone")), false);
      const visible = (id: string) => frame.evaluate((t) => { const el = document.querySelector(`[data-testid="${t}"]`); return !!el && getComputedStyle(el).display !== "none" && el.getClientRects().length > 0; }, id);
      assert.equal(await visible("menubar"), false, "Spectra's menu bar is put away");
      assert.equal(await visible("main-toolbar"), false, "and its toolbar");
      assert.equal(await visible("tab-strip"), false, "and its tab strip");
      assert.equal(await visible("phone-bar"), false, "and there is no rail of tools (S-X3)");

      // Maximised from its menu (File, Maximise), to work in it at the board's real size: a frame drawn smaller on a zoomed-out
      // board is one Playwright cannot press inside. The phone above may have left it maximised already.
      const maxed = async () => ((await app.api("GET", `/api/panacea/${s}/doc`)).body?.doc as { windows?: { id: string; was?: unknown }[] } | undefined)?.windows?.some((w) => w.id === "engine:pdf" && w.was) ?? false;
      if (!(await maxed())) {
        await pdfMenuEntry(wide, "@max");
        for (let i = 0; i < 30 && !(await maxed()); i++) await sleep(150);
      }
      await sleep(800);
      frame = await editorIn(wide);

      /** All commands, then `group`, then the entry `id`, from a right-click in the document. */
      const pick = async (group: string, id: string) => {
        await frame.evaluate(() => {
          const r = document.querySelector(".app-shell")!.getBoundingClientRect();
          document.querySelector(".app-shell")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 60, clientY: r.top + 60 }));
        });
        await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 5_000 });
        await openPdfGroup(frame, group);
        await tap(frame, `#autora-pmenu .pm-panel[data-depth='2'] [data-entry='${id}']`);
      };

      // The open tool's settings are a card, with labels (there is room for them).
      await pick("Mark up", "draw");
      await frame.waitForSelector('[data-testid="phone-tray"][data-mode="ink"]', { timeout: 10_000 });
      await sleep(450); // it slides in
      const card = await frame.evaluate(() => { const t = document.querySelector('[data-testid="phone-tray"]') as HTMLElement; return { labels: t.innerText.includes("Colour") && t.innerText.includes("Thickness"), swatches: t.querySelectorAll(".autora-swatch").length }; });
      assert.ok(card.labels && card.swatches === 3, JSON.stringify(card));
      await tap(frame, ".autora-tray-x");

      // Shapes: every figure is a button on a desktop.
      await pick("Mark up", "shape");
      await frame.waitForSelector(".autora-shapes", { timeout: 10_000 });
      assert.equal(await frame.locator(".autora-shapes button").count(), 7);
      await tap(frame, '.autora-shapes [data-shape="arrow"]');
      assert.equal(await frame.getAttribute('[data-testid="shape-type-arrow"]', "aria-pressed"), "true");
      await tap(frame, ".autora-tray-x");

      // Redact: a click on a word marks it, as a tap does on a phone.
      await pick("Redact", "redact");
      await frame.waitForSelector('[data-testid="phone-tray"][data-mode="redact"]', { timeout: 10_000 });
      const at = await frame.evaluate(() => {
        const span = [...document.querySelectorAll(".textLayer span")].find((x) => x.textContent?.includes("Lease"))!;
        const node = span.firstChild!; const i = node.textContent!.indexOf("agreement");
        const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 9);
        const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      });
      const wbox = (await (await frame.frameElement()).boundingBox())!;
      await wide.mouse.click(wbox.x + at.x, wbox.y + at.y);
      await frame.waitForSelector(".page-redact", { timeout: 10_000 });
      assert.equal(await frame.locator(".autora-redact-handle").count(), 4);
      await tap(frame, ".autora-tray-x");

      // Pins: a pin in a group puts the entry first in the quick icons; Reset quick icons puts them back as they were.
      const icons = async () => {
        await frame.evaluate(() => document.querySelector(".app-shell")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 80 })));
        await frame.waitForSelector("#autora-pmenu .pm-icons", { timeout: 5_000 });
        return frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-icons [data-entry]")].map((b) => b.getAttribute("data-entry")));
      };
      const shut = async () => { await frame.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))); await frame.waitForSelector("#autora-pmenu", { state: "detached", timeout: 5_000 }); };
      const before = await icons();
      await openPdfGroup(frame, "Pages");
      await tap(frame, "#autora-pmenu .pm-panel[data-depth='2'] .pm-row:has([data-entry='compare']) .pm-pin");
      await shut();
      const pinned = await icons();
      assert.equal(pinned[0], "compare", `Compare is pinned first: ${pinned.join(",")}`);
      assert.ok(pinned.length <= 10);
      await pressIn(frame, "#autora-pmenu .pm-group[data-group='All commands']");
      await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1'] [data-entry='reset-pins']", { timeout: 5_000 });
      await tap(frame, "#autora-pmenu .pm-panel[data-depth='1'] [data-entry='reset-pins']");
      await shut();
      assert.deepEqual(await icons(), before, "Reset puts the quick icons back as they were");
      await shut();

      // A tool with a pane (Protect) opens it; a tool with no tray keeps Spectra's own options, as a card.
      await pick("Redact", "protect");
      await frame.waitForSelector(".tool-dock", { timeout: 10_000 });
      await tap(frame, '[data-testid="tool-dock-close"]');
      await pick("Tools", "measure");
      await frame.waitForSelector('[data-testid="secondary-toolbar"]', { timeout: 10_000 });
      await tap(frame, '[data-testid="secondary-action-tools.close"]');

      // Spectra's panels are in the menu too.
      await pick("Panels", "panel:bookmarks");
      await frame.waitForFunction(() => /bookmarks/i.test(document.querySelector('[data-testid="nav-panel-title"]')?.textContent ?? ""), null, { timeout: 10_000 });
      await pick("Panels", "panel:pages");
      await frame.waitForFunction(() => /pages/i.test(document.querySelector('[data-testid="nav-panel-title"]')?.textContent ?? ""), null, { timeout: 10_000 });

      // What the menu bar did is under Menu bar, a group for each of its menus.
      await frame.evaluate(() => document.querySelector(".app-shell")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 80 })));
      await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 5_000 });
      await tap(frame, "#autora-pmenu .pm-group[data-group='All commands']");
      await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1']", { timeout: 5_000 });
      await tap(frame, "#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group='Menu bar']");
      await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='2'] .pm-group", { timeout: 5_000 });
      const menus = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='2'] .pm-group")].map((b) => b.getAttribute("data-group") ?? ""));
      for (const name of ["File", "Edit", "View", "Document", "Tools"]) assert.ok(menus.includes(`${name} menu`), `the menu has ${name}: ${menus.join(", ")}`);
      await shut();
      await wide.close();
    });

  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
