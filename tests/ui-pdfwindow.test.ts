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
import { officeMenuPick, sleep, startApp } from "./e2e-harness";
import { CHROME, GPU_ARGS } from "./chrome";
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
/** The PDF's menu, opened at All commands → `group` (a tool's values are under its entry there). */
async function menuAt(frame: Frame, group: string): Promise<void> {
  const has = (q: string) => frame.evaluate((sel: string) => !!document.querySelector(sel), q);
  if (!(await has("#autora-pmenu .pm-panel"))) await frame.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })));
  await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 5_000 });
  for (const step of ["All commands", group]) {
    if (await has(`#autora-pmenu .pm-group[data-group="${step}"].open`)) continue;
    await frame.evaluate((g: string) => ([...document.querySelectorAll("#autora-pmenu .pm-group")].reverse().find((b) => (b as HTMLElement).dataset.group === g) as HTMLElement | undefined)?.click(), step);
    await frame.waitForSelector(`#autora-pmenu .pm-group[data-group="${step}"].open`, { timeout: 5_000 });
  }
}
const menuShut = async (frame: Frame) => {
  await frame.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await frame.waitForSelector("#autora-pmenu", { state: "detached", timeout: 5_000 });
};
/** Sets an input's value as a person does (React reads the input event). */
const setInput = (frame: Frame, selector: string, value: string) => frame.$eval(selector, (el, v) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}, value);

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/spectra-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe, args: GPU_ARGS });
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
      // Panels are offered once the document is the editor's own (a group with nothing usable is left out): the menu fills in as it is.
      await editor.waitForFunction(() => [...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='1'] .pm-group")].some((b) => b.getAttribute("data-group") === "Panels"), null, { timeout: 10_000 }).catch(() => {});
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
      await phone.getByRole("navigation", { name: "Jump to work" }).getByRole("button", { name: "Jump to Documents (PDF)", exact: true }).click();
      // No bar on a phone (PD-7): Maximise is in the PDF's menu, which opens inside its frame.
      assert.equal(await phone.locator(".pdf-window .pdf-bar").count(), 0, "no window bar");
      const frame = await editorIn(phone);
      await officeMenuPick(frame, "@max");
      /* Full screen on a phone is the tool and nothing else: the app's top bar and the conversation are put away (styles.css
         .is-takeover; Autora is a bubble over the tool), and the window has the phone's whole screen. */
      await phone.waitForSelector(".pdf-window.is-full", { timeout: 5_000 });
      await sleep(1200);
      const full = await phone.locator(".pdf-window.is-full").boundingBox();
      assert.ok(full && full.width >= 389 && full.height >= 700, `the real editor has the phone's whole screen: ${JSON.stringify(full)}`);
      const away = await phone.evaluate(`({ conversation: getComputedStyle(document.querySelector(".conversation-flow")).visibility, top: getComputedStyle(document.querySelector("header.top")).visibility })`) as { conversation: string; top: string };
      assert.deepEqual(away, { conversation: "hidden", top: "hidden" }, "the conversation and the top bar are put away");
      await officeMenuPick(frame, "@max");
      await phone.waitForSelector(".pdf-window.is-full", { state: "detached", timeout: 5_000 });
      assert.equal(await phone.evaluate(`getComputedStyle(document.querySelector(".conversation-flow")).visibility`), "visible", "and the conversation is back once it is left");
      // Restored on the canvas too (a maximised window is kept with it), before this page goes.
      for (let i = 0; i < 40; i++) {
        const doc = (await app.api("GET", `/api/panacea/${s}/doc`)).body?.doc as { windows?: { id: string; was?: unknown }[] } | undefined;
        if (!doc?.windows?.some((w) => w.id === "engine:pdf" && w.was)) break;
        await sleep(150);
      }
      await phone.close();
    });

    await test("on a phone the PDF is a piece: no bar, top bar or grid, every tool in its menu, and a tool's values in the menu, never a panel (PD-7, MN-3)", async () => {
      const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector('.pw-engine[data-engine="pdf"] .pdf-window', { timeout: 20_000 });
      // No window bar on a phone (PD-7): Maximise is in the PDF's own menu.
      assert.equal(await phone.locator(".pdf-window .pdf-bar").count(), 0, "no window bar");
      const drawn = await editorIn(phone);
      assert.ok(await waitDrawn(drawn), "the page is drawn");
      await officeMenuPick(drawn, "@max");
      await phone.waitForSelector(".pdf-window.is-full", { timeout: 5_000 }); // the conversation is put away under a full-screen tool
      await sleep(600);
      const frame = await editorIn(phone);
      assert.ok(await waitDrawn(frame), "the page is still drawn");
      await frame.waitForFunction(() => document.documentElement.classList.contains("autora-piece"), null, { timeout: 10_000 });
      const shown = (testid: string) => frame.evaluate((id) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        return !!el && getComputedStyle(el).display !== "none" && el.getClientRects().length > 0;
      }, testid);
      assert.equal(await shown("menubar"), false, "no menu bar");
      assert.equal(await shown("main-toolbar"), false, "no desktop toolbar");
      assert.equal(await shown("tab-strip"), false, "no tab strip");
      // A phone's PDF is a piece as a desktop's is (PD-7, S-X3, S-F2): no bar of tools, no top bar and no grid; every tool is in its menu.
      assert.equal(await shown("phone-bar"), false, "no bar of tools");
      assert.equal(await frame.locator('[data-testid="phone-grid"], .autora-top').count(), 0, "no grid and no top bar");
      const use = (group: string, id: string) => officeMenuPick(frame, id, group);

      // There are no tool panels on the page (MN-3, S-M3): a tool's colours and thickness are under its entry in the menu.
      const noPanel = async () => assert.equal(await frame.locator('[data-testid="phone-tray"], .autora-tray').count(), 0, "no tool panel");
      const box = (await (await frame.frameElement()).boundingBox())!;
      const stroke = async (dy: number) => {
        await phone.mouse.move(box.x + 80, box.y + dy); await phone.mouse.down();
        await phone.mouse.move(box.x + 160, box.y + dy + 40, { steps: 6 }); await phone.mouse.move(box.x + 240, box.y + dy, { steps: 6 }); await phone.mouse.up();
        await sleep(300);
      };
      await menuAt(frame, "Mark up");
      const draw = "#autora-pmenu .pm-ctl[data-ctl='draw']";
      assert.equal(await frame.locator(`${draw} .pm-swatch`).count(), 3, "three colours");
      await tap(frame, `${draw} .pm-swatch >> nth=0`);
      await setInput(frame, `${draw} .pm-ctl-range`, "9");
      await menuShut(frame);
      await sleep(300);
      await noPanel();
      // The strip goes once the editor's mode has been read (rail.tsx useOpen); a slow, software-drawn page can take a moment.
      const strip = async () => frame.locator('[data-testid="secondary-toolbar"]:visible').count();
      for (let i = 0; i < 30 && (await strip()) > 0; i++) await sleep(100);
      const left = await frame.evaluate(() => {
        const el = document.querySelector('[data-testid="secondary-toolbar"]');
        return el && el.getClientRects().length ? `tool=${el.getAttribute("data-tool")} html=${document.documentElement.className}` : "";
      });
      assert.equal(left, "", `Spectra's own strip steps aside: ${left}`);
      await stroke(Math.round(box.height * 0.35));
      const inks = () => frame.evaluate(() => [...document.querySelectorAll("svg polyline")].map((p) => [p.getAttribute("stroke"), Number(p.getAttribute("stroke-width") ?? 0)]).filter(([, w]) => (w as number) > 0));
      const first = await inks();
      assert.ok(first.some(([c, w]) => c === "#e0393e" && (w as number) > 5), `the red, thick stroke: ${JSON.stringify(first)}`);

      // Shapes: each figure is a button under its entry, and any colour colours what is drawn.
      await menuAt(frame, "Mark up");
      const shape = "#autora-pmenu .pm-ctl[data-ctl='shape']";
      await frame.waitForSelector(shape, { timeout: 5_000 });
      assert.equal(await frame.locator(`${shape} .pm-figure`).count(), 7, "seven figures");
      await tap(frame, `${shape} .pm-figure[data-shape="ellipse"]`);
      await frame.waitForFunction(() => document.querySelector('[data-testid="shape-type-ellipse"]')?.getAttribute("aria-pressed") === "true", null, { timeout: 5_000 });
      await frame.waitForSelector(`${shape} .pm-figure[data-shape="ellipse"][aria-pressed="true"]`, { timeout: 5_000 });
      await setInput(frame, `${shape} .pm-wheel input`, "#10b981");
      await menuShut(frame);
      await sleep(200);
      await noPanel();
      // What is armed as the figure is drawn, said if no circle comes.
      const armed = await frame.evaluate(() => {
        const on = [...document.querySelectorAll('[aria-pressed="true"], .secondary-tool.active')].map((e) => e.getAttribute("data-testid") ?? e.getAttribute("aria-label") ?? e.className).slice(0, 8);
        return `${on.join(", ")}; strip ${document.querySelector('[data-testid="secondary-toolbar"]')?.getAttribute("data-tool") ?? "none"}`;
      });
      // What the frame saw of the drag, said if no circle comes.
      await frame.evaluate(() => {
        const w = window as unknown as { __drag?: string[] };
        w.__drag = [];
        for (const k of ["pointerdown", "pointerup", "pointercancel"]) {
          window.addEventListener(k, (e) => w.__drag!.push(`${k}:${(e as PointerEvent).pointerType}:${(e.target as Element)?.tagName}.${String((e.target as Element)?.getAttribute?.("class") ?? "").slice(0, 30)}${e.defaultPrevented ? ":prevented" : ""}`), { capture: true, once: true });
        }
      });
      /* On the page itself (a phone shows the page shorter than its window, and a press below it lands on nothing), and clear
         of the ink above: a press on a mark picks that mark up instead of drawing. */
      const pg = await frame.evaluate(() => {
        const r = document.querySelector("[data-page-id]")!.getBoundingClientRect();
        return { l: r.left, t: Math.max(0, r.top), r: r.right, b: Math.min(r.bottom, innerHeight), w: innerWidth };
      });
      const k = pg.w / box.width;
      const at = (x: number, y: number) => ({ x: box.x + x / k, y: box.y + y / k });
      const inkTop = box.height * 0.35 * k, inkBottom = inkTop + 40 * k;
      let [y0, y1] = [Math.max(inkBottom + 20 * k, pg.t + 10 * k), 0];
      y1 = Math.min(y0 + 90 * k, pg.b - 10 * k);
      if (y1 - y0 < 30 * k) [y0, y1] = [pg.t + 10 * k, inkTop - 15 * k];
      const from = at(pg.l + 30 * k, y0), to = at(Math.min(pg.l + 170 * k, pg.r - 20 * k), y1);
      await phone.mouse.move(from.x, from.y); await phone.mouse.down(); await phone.mouse.move(to.x, to.y, { steps: 6 }); await phone.mouse.up();
      await sleep(500);
      const ellipses = await frame.evaluate(() => [...document.querySelectorAll("ellipse")].map((e) => `ellipse stroke=${e.getAttribute("stroke")}`));
      const drag = await frame.evaluate(() => ((window as unknown as { __drag?: string[] }).__drag ?? []).join(" "));
      assert.ok(ellipses.some((e) => /stroke=#10b981/i.test(e)), `a green circle was drawn (armed: ${armed}; drawn ${Math.round(from.x)},${Math.round(from.y)} to ${Math.round(to.x)},${Math.round(to.y)} on a page at ${JSON.stringify(pg)}; the page saw ${drag || "nothing"}): ${ellipses.join(" | ") || "no ellipse"}`);

      // Redact: what a tap takes is under its entry; a tap on a word marks that word, with handles to change it.
      await menuAt(frame, "Redact");
      const red = "#autora-pmenu .pm-ctl[data-ctl='redact']";
      await frame.waitForSelector(red, { timeout: 5_000 });
      await tap(frame, `${red} [data-detect="word"]`);
      await frame.waitForSelector(`${red} [data-detect="word"][aria-pressed="true"]`, { timeout: 5_000 });
      await menuShut(frame);
      await noPanel();
      /* Where the word is now. The board can still move after the word is brought into view (a phone settles its scroll and
         zoom), so it is found again before every press, and brought back only when it is off the frame. */
      const findWord = () => frame.evaluate(() => {
        const span = [...document.querySelectorAll(".textLayer span")].find((x) => x.textContent?.includes("Lease"))!;
        const node = span.firstChild!;
        const i = node.textContent!.indexOf("agreement");
        // No named function in here: the test runner's build wraps one in a helper the page does not have.
        const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 9);
        let b = r.getBoundingClientRect();
        // Where the person can reach it: a phone shows part of the page, and the word may be off the side of it.
        if (b.top < 40 || b.bottom > innerHeight - 40 || b.left < 0 || b.right > innerWidth) {
          span.scrollIntoView({ block: "center", inline: "center", behavior: "instant" as ScrollBehavior });
          b = r.getBoundingClientRect();
        }
        return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width };
      });
      let word = await findWord();
      await sleep(400);
      /* A press reaches the frame at the page's own pixels from the frame's corner (the frame saw a press made at
         box + word / 2 at box + word / 2), so the word's place is used as it is, as on a desktop. */
      // What the page saw of each press, said if no mark comes.
      await frame.evaluate(() => {
        const w = window as unknown as { __taps?: string[] };
        w.__taps = [];
        window.addEventListener("pointerdown", (e) => {
          const near = [...document.querySelectorAll(".textLayer span")].some((s) => { const b = s.getBoundingClientRect(); return e.clientX >= b.left - 8 && e.clientX <= b.right + 8 && e.clientY >= b.top - 8 && e.clientY <= b.bottom + 8; });
          w.__taps!.push(`${e.pointerType}@${Math.round(e.clientX)},${Math.round(e.clientY)} on ${(e.target as Element)?.tagName}.${String((e.target as Element)?.getAttribute?.("class") ?? "").slice(0, 24)}${near ? " by text" : " away from text"}`);
        }, { capture: true });
      });
      /* A press and lift on the spot, as the circle above was drawn: the page's band gesture is a pointer gesture, and a
         touch tap there can be taken for the start of a scroll or a hold. The page refuses a mark while the bytes it shows
         are older than the file's (the circle above is still being written into it, and a phone draws slowly): the press is
         made again until the page has caught up and takes it. */
      let marked = false;
      for (let i = 0; i < 5 && !marked; i++) {
        word = await findWord();
        await phone.mouse.click(box.x + word.x, box.y + word.y);
        marked = await frame.waitForSelector(".page-redact", { timeout: 3_000 }).then(() => true, () => false);
      }
      if (!marked) {
        const there = await frame.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return el ? `${el.tagName}.${String(el.getAttribute("class") ?? "").slice(0, 40)}` : "nothing"; }, [word.x, word.y]);
        const size = await frame.evaluate(() => `${innerWidth}x${innerHeight}`);
        const state = await frame.evaluate(() => {
          const strip = document.querySelector('[data-testid="secondary-toolbar"]')?.getAttribute("data-tool") ?? "none";
          const said = [...document.querySelectorAll('[role="status"], [role="alert"]')].map((e) => (e.textContent ?? "").trim()).filter(Boolean).join(" / ").slice(0, 160);
          const taps = ((window as unknown as { __taps?: string[] }).__taps ?? []).join(" | ");
          return `tool ${strip}; html ${document.documentElement.className}; said: ${said || "nothing"}; the page saw: ${taps || "no press"}`;
        });
        throw new Error(`no redaction mark after 5 taps on "agreement" at ${Math.round(word.x)},${Math.round(word.y)} in a frame ${size}, drawn at ${JSON.stringify(box)} (under it: ${there}; ${state})`);
      }
      const mark = await frame.evaluate(() => { const m = document.querySelector(".page-redact")!.getBoundingClientRect(); return { w: m.width, handles: document.querySelectorAll(".autora-redact-handle").length }; });
      assert.equal(mark.handles, 4, "a handle on each side");
      assert.ok(mark.w > word.w * 0.8 && mark.w < word.w * 1.6, `the mark is about the word (${mark.w} vs ${word.w})`);
      await use("Edit", "select");

      // Sign: Draw or Type, never an image.
      await use("Sign", "sign");
      await frame.waitForSelector('[data-testid="signature-door-draw"]', { timeout: 10_000 });
      assert.equal(await frame.locator('[data-testid="signature-door-type"]:visible').count(), 1);
      assert.equal(await frame.locator('[data-testid="signature-door-import"]:visible').count(), 0, "no image door on a phone");
      const fits = await frame.evaluate(() => { const d = document.querySelector('[role="dialog"]')!.getBoundingClientRect(); return d.left >= 0 && d.right <= innerWidth; });
      assert.ok(fits, "the dialog fits the screen");
      await phone.keyboard.press("Escape");
      await frame.waitForSelector('[role="dialog"]', { state: "detached", timeout: 10_000 });

      // No grid: what it held is in the menu. A tool from it arms the tool, with no panel.
      await use("Mark up", "note");
      await sleep(300);
      await noPanel();
      await use("Edit", "select");

      // Find is Spectra's own find bar, one row.
      await use("Edit", "cmd:find");
      await frame.waitForSelector('[data-testid="find-bar"]', { timeout: 10_000 });
      assert.equal(await frame.evaluate(() => [...document.querySelectorAll('[data-testid="find-bar"] button')].filter((b) => b.getClientRects().length > 0).length), 1, "only the close button");

      // A press and hold on the page opens the same menu a desktop's right-click does, as Pages' does on a phone. The piece has
      // its handle on a phone too (PD-7), so File has Rename and Close, and its Maximise is the window's full screen.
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
      for (const id of ["@rename", "@close"]) assert.ok(file.some((e) => e.startsWith(`${id}=`)), `${id} on a phone: ${file.join(", ")}`);
      assert.ok(file.some((e) => e.startsWith("@max=")) && file.some((e) => e.startsWith("@save=")) && file.some((e) => e.startsWith("@load=")), file.join(", "));
      await tap(frame, "#autora-pmenu [data-entry='@max']");
      await phone.waitForSelector(".pdf-window.is-full", { state: "detached", timeout: 5_000 });
      await phone.close();
    });

    await test("on a desktop it is a piece with no bar: its menu reaches every tool, the values of the open tool, the pins, Spectra's panels and its menu bar", async () => {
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

      // Redact: a click on a word marks it, as a tap does on a phone; there is no panel for it.
      await pick("Redact", "redact");
      await sleep(300);
      assert.equal(await frame.locator('[data-testid="phone-tray"], .autora-tray').count(), 0, "no tool panel on a desktop either");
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
      await pick("Edit", "select");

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

      /* A marking tool's values are in the menu, under its entry (S-M3, MN-3): its colours and its thickness. A swatch arms the
         tool with that colour at once and the menu stays open; no panel comes up. */
      await frame.evaluate(() => {
        const r = document.querySelector(".app-shell")!.getBoundingClientRect();
        document.querySelector(".app-shell")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 60, clientY: r.top + 60 }));
      });
      await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 5_000 });
      await openPdfGroup(frame, "Mark up");
      const ctl = "#autora-pmenu .pm-ctl[data-ctl='draw']";
      await frame.waitForSelector(ctl, { timeout: 5_000 });
      assert.equal(await frame.locator(`${ctl} .pm-swatch`).count(), 3, "three colours");
      assert.equal(await frame.locator(`${ctl} .pm-ctl-range`).count(), 1, "and a thickness");
      await tap(frame, `${ctl} .pm-swatch >> nth=1`);
      await frame.waitForSelector(`${ctl} .pm-swatch[aria-pressed="true"] >> nth=0`, { timeout: 5_000 });
      assert.equal(await frame.locator("#autora-pmenu .pm-panel").count() > 0, true, "the menu stays open");
      assert.equal(await frame.locator(`${ctl} .pm-swatch[aria-pressed="true"]`).count(), 1, "the colour picked shows as picked");
      assert.equal(await frame.locator(`${ctl} .pm-swatch >> nth=1`).getAttribute("aria-pressed"), "true");
      assert.equal(await frame.locator('[data-testid="phone-tray"], .autora-tray').count(), 0, "and no panel comes up");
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
