/**
 * One chat open in two places, a phone and a computer say: what is changed in one shows in the other, and the other's next change is
 * made to that, not to the copy it had (src/lib/page.ts, server/frompage.ts). Each page holds the whole canvas, song, model, picture,
 * video or document and saves it whole, so a page that did not follow wrote its old copy over the new one.
 *
 * Needs the app and the editors built (npm run build); what is not built is skipped.
 *
 *   npx tsx tests/ui-two-pages.test.ts [canvas|studio|cad|photo|video|game|docx|xlsx|pptx]
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { chromium, type Page } from "playwright-core";
import { PDFDocument } from "@cantoo/pdf-lib";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { OfficePiece, openOffice, until } from "./office-piece";
import { groupRow } from "./ui-menu-groups";
import { pdfCommand, pdfEditor } from "./ui-pdf-menu";

const only = process.argv.slice(2);
const built: Record<string, string> = {
  canvas: "dist/index.html", studio: "dist/index.html", cad: "dist/autora-3d/index.html", photo: "dist/photo/web/index.html", game: "dist/gdevelop-editor/index.html", video: "dist/opencut-editor/index.html",
  docx: "dist/office/web/docs/index.html", xlsx: "dist/office/web/sheets/index.html", pptx: "dist/office/web/slides/index.html", pdf: "dist/spectra-editor/index.html",
};
if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html")) { console.log("  skip  no browser here, or the app is not built"); process.exit(0); }

let passed = 0;
const failed: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

async function main() {
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  const wanted = (kind: string) => {
    if (only.length && !only.includes(kind)) return false;
    if (!fs.existsSync(built[kind]!)) { console.log(`  skip  ${kind} is not built`); return false; }
    return true;
  };
  const openPage = async (s: string) => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.addInitScript("window.__name = (f) => f; window.__genofficeDebugHooks = true;");
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".pa-board", { timeout: 20_000 });
    return page;
  };
  /** A chat open on two pages. `first` is run once there is one of them, before the other opens. */
  const pair = async (kind: string, first?: (s: string, page: Page) => Promise<void>) => {
    const s = await app.newSession(`Two ${kind}`, "build");
    await app.api("POST", `/api/panacea/${s}/open`);
    const a = await openPage(s);
    await first?.(s, a);
    const b = await openPage(s);
    return { s, a, b, close: async () => { await a.context().close(); await b.context().close(); } };
  };
  const agent = async (s: string, ...steps: { name: string; args: Record<string, unknown> }[]) => {
    let n = 0;
    app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : n < steps.length ? { tools: [steps[n++]!] } : { text: "Done." });
    const events = await app.turn(s, "do it", 120_000);
    app.decide = null;
    assert.deepEqual(events.filter((e) => e.kind === "tool.error").map((e) => e.payload.error), []);
  };
  const tell = (page: Page, frame: string, msg: Record<string, unknown>) =>
    page.evaluate(([src, m]) => document.querySelector<HTMLIFrameElement>(`iframe[src*="${src}"]`)!.contentWindow!.postMessage(m, "*"), [frame, msg] as const);

  try {
    if (wanted("canvas")) await test("the canvas: a table put on one page is on the other, and neither page's table is lost", async () => {
      const { s, a, b, close } = await pair("canvas");
      const paste = (page: Page, town: string) => page.evaluate((t) => {
        const data = new DataTransfer();
        data.setData("text/plain", `Town\tBoats\n${t}\t12\nBlyth\t7`);
        document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
      }, town);
      const tables = (page: Page) => page.locator(".pa-surface.is-data").count();
      const doc = async () => (await app.api("GET", `/api/panacea/${s}/doc`)).body as { rev: number; doc: unknown };
      await sleep(1000);
      await paste(a, "Amble");
      await until("it is on the other page", async () => (await tables(b)) === 1, 4_000);
      await paste(b, "Craster");
      await until("both are on the first page", async () => (await tables(a)) === 2, 4_000);
      await sleep(1000);
      const now = await doc();
      assert.ok(JSON.stringify(now.doc).includes("Amble") && JSON.stringify(now.doc).includes("Craster"));
      // Each page keeps house by itself (the room it has, a piece's first place): they must not go on answering each other.
      await a.setViewportSize({ width: 1100, height: 700 });
      await sleep(2500);
      const { rev } = await doc();
      await sleep(2000);
      assert.equal((await doc()).rev, rev, "nobody did anything, and nothing is written");
      await close();
    });

    if (wanted("studio")) await test("Music: the tempo set on one page stays when the other changes something else", async () => {
      const { s, a, b, close } = await pair("studio", async (id, page) => { await app.api("POST", `/api/studio/${id}/open`); await page.waitForSelector(".st-window"); });
      await b.waitForSelector(".st-window");
      await sleep(1000);
      const song = async (page: Page) => {
        await page.locator(".st-window .st-transport").first().click({ button: "right", position: { x: 4, y: 4 } });
        await (await groupRow(page.locator(".pa-board-menu"), "Song")).click();
      };
      await song(a);
      await a.locator('input[aria-label^="Tempo"]').fill("97");
      await sleep(1200);
      await song(b);
      assert.equal(await b.locator('input[aria-label^="Tempo"]').inputValue(), "97", "the other page has it");
      await b.locator('input[aria-label="Bars"]').fill("24");
      await sleep(1200);
      const doc = (await app.api("GET", `/api/studio/${s}/doc`)).body.doc as { bpm: number; bars: number };
      assert.deepEqual([doc.bpm, doc.bars], [97, 24]);
      await close();
    });

    if (wanted("cad")) await test("3D: a shape copied on one page is there when the other page copies one too", async () => {
      const { s, a, b, close } = await pair("cad", (id) => agent(id, { name: "cad_batch", args: { commands: [{ tool: "shape_add", args: { kind: "box", width: 80, depth: 80, height: 80, name: "Block" } }] } }));
      const bodies = async () => ((await app.api("GET", `/api/cad/${s}/doc`)).body.doc?.bodies ?? []).length as number;
      for (const page of [a, b]) await page.locator('iframe[src*="autora-3d"]').waitFor({ timeout: 20_000 });
      await sleep(3500);
      const copy = async (page: Page) => {
        const at = (await page.locator('iframe[src*="autora-3d"]').boundingBox())!;
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        await sleep(400);
        await page.keyboard.press("Control+d");
      };
      await copy(a);
      await until("the copy is on the server", async () => (await bodies()) === 2, 4_000);
      await sleep(1500);
      await copy(b);
      await sleep(1500);
      assert.equal(await bodies(), 3, "both copies are kept");
      await close();
    });

    if (wanted("photo")) await test("Images: a layer made on one page is there when the other page makes one too", async () => {
      const { s, a, b, close } = await pair("photo", async (id) => { await app.api("POST", `/api/photo/${id}/open`); });
      const layers = async () => Number((await app.api("GET", `/api/photo/${s}`)).body.layers ?? 0);
      for (const page of [a, b]) await page.waitForSelector('iframe[src*="autora-photo"]', { timeout: 20_000 });
      await sleep(7000);
      const had = await layers();
      await tell(a, "autora-photo", { autoraPhoto: "run", id: "c:layer.new.layer" });
      await until("the layer is on the server", async () => (await layers()) === had + 1, 5_000);
      await sleep(2000);
      await tell(b, "autora-photo", { autoraPhoto: "run", id: "c:layer.new.layer" });
      await sleep(2500);
      assert.equal(await layers(), had + 2, "both layers are kept");
      await close();
    });

    if (wanted("game")) await test("Games: a scene made on one page is there when the other page makes one too", async () => {
      const { s, a, b, close } = await pair("game", async (id) => { await app.api("POST", `/api/game/${id}/open`); });
      const scenes = async () => Number((await app.api("GET", `/api/game/${s}`)).body.scenes ?? 0);
      for (const page of [a, b]) {
        await page.waitForSelector('iframe[src*="gdevelop-editor"]', { timeout: 20_000 });
        // Each look has its time and is made anew: on a crowded machine a frame's answer can stay away for good, though the game is on the screen.
        const drawn = () => page.frames().find((f) => f.url().includes("gdevelop-editor"))?.locator("#scene-editor-canvas canvas, canvas").count().catch(() => 0) ?? 0;
        await until("the scene to be drawn", async () => (await Promise.race([drawn(), sleep(5000).then(() => 0)])) > 0, 60_000);
      }
      await sleep(2500);
      const had = await scenes();
      await tell(a, "gdevelop-editor", { autoraGameCmd: "run", id: "newScene" });
      await until("the new scene is on the server", async () => (await scenes()) === had + 1, 10_000);
      await sleep(3000);
      await tell(b, "gdevelop-editor", { autoraGameCmd: "run", id: "newScene" });
      await until("both scenes are on the server", async () => (await scenes()) === had + 2, 30_000); // seen after 6 s on a busy machine
      await sleep(3000);
      assert.equal(await scenes(), had + 2, "both scenes are kept");
      await close();
    });

    if (wanted("video")) await test("Video: a clip copied on one page is there when the other copies too, and what the agent adds is kept whichever page adds it", async () => {
      const { s, a, b, close } = await pair("video", (id) => agent(id, { name: "video_open", args: { new: "Two" } }, { name: "video_edit", args: { action: "add_text", text: "Hello", start: 0, duration: 2 } }));
      const clips = async (): Promise<number> => {
        const all = await (await fetch(`${app.base}/api/opencut/kv`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ op: "all", ns: "video-editor-projects/projects" }) })).json() as { value: unknown[] };
        return (JSON.stringify(all.value).match(/"startTime"/g) ?? []).length;
      };
      /** A page's own timeline shows so many clips: its editor is up, and has what the other page did. */
      const shows = (page: Page, n: number) => until(`${n} on that page's timeline`, async () => (await Promise.race([page.frames().find((f) => f.url().includes("opencut-editor"))?.locator("[data-element-id]").count().catch(() => 0) ?? 0, sleep(5000).then(() => 0)])) === n, 60_000);
      for (const page of [a, b]) await shows(page, 1);
      await sleep(1000);
      const copy = async (page: Page) => {
        await tell(page, "opencut-editor", { type: "autora:opencut:tool", id: "selectall" });
        await sleep(400);
        await tell(page, "opencut-editor", { type: "autora:opencut:tool", id: "duplicate" });
      };
      assert.equal(await clips(), 1);
      await copy(a);
      await until("two clips", async () => (await clips()) === 2, 10_000);
      await shows(b, 2);
      await copy(b);
      await until("the other page copied both", async () => (await clips()) === 4, 10_000);
      // Whichever page does what the agent asks, the other follows.
      for (let i = 0; i < 4; i++) await agent(s, { name: "video_edit", args: { action: "add_text", text: `Line ${i}`, start: 10 + i, duration: 1 } });
      await until("every line is kept", async () => (await clips()) === 8, 10_000);
      await close();
    });

    if (wanted("pdf")) await test("PDF: a shape drawn on one page is there when the other page draws one too", async () => {
      const paper = await PDFDocument.create();
      paper.addPage([595, 842]).drawText("Harbour", { x: 80, y: 700, size: 24 });
      const bytes = new Uint8Array(await paper.save());
      const { s, a, b, close } = await pair("pdf", async (id) => { await fetch(`${app.base}/api/panacea/${id}/import?name=two.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: bytes }); });
      const marks = async () => (await PDFDocument.load(await (await fetch(`${app.base}/api/pdfdesk/${s}/file`)).arrayBuffer())).getPage(0).node.Annots()?.size() ?? 0;
      const shown = async (page: Page) => (await pdfEditor(page)).evaluate(() => /Harbour/.test(document.querySelector(".textLayer")?.textContent ?? "")).catch(() => false);
      for (const page of [a, b]) await until("the PDF's words", () => shown(page), 40_000);
      await sleep(1000);
      const draw = async (page: Page, down: number) => {
        await pdfCommand(page, "shape");
        const box = (await page.locator('.pw-engine[data-engine="pdf"] iframe').boundingBox())!, x = box.x + box.width * 0.3, y = box.y + box.height * down;
        await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 90, y + 50, { steps: 6 }); await page.mouse.up();
      };
      await draw(a, 0.4);
      await until("the first shape in the file", async () => await marks() === 1, 15_000);
      await sleep(3000);
      await until("the other page's PDF, as it is now", () => shown(b), 20_000);
      await draw(b, 0.6);
      await sleep(6000);
      assert.equal(await marks(), 2, "both shapes are kept");
      await close();
    });

    const files: ["docx" | "xlsx" | "pptx", string, Record<string, unknown>][] = [
      ["docx", "Documents", { markdown: "Hello team, the launch is on Friday.\n\nBring the boat.\n" }],
      ["xlsx", "Sheets", { rows: [["Town", "Boats"], ["Amble", 12]] }],
      ["pptx", "Slides", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 24, color: "#FFFFFF" }] }] }] }] } }],
    ];
    for (const [kind, name, args] of files) {
      if (!wanted(kind)) continue;
      await test(`${name}: what is written on one page is on the other, and stays when the other writes too`, async () => {
        const one = await openOffice(app, browser, kind, args), s = one.session;
        const page = await openPage(s);
        let frame = page.frames()[0]!;
        await until("the other page's editor", async () => { const f = page.frames().find((x) => x.url().includes("/office-app/")); if (f) frame = f; return !!f; }, 40_000);
        await frame.waitForSelector(kind === "docx" ? ".ProseMirror p" : kind === "pptx" ? ".stage-wrap canvas" : "canvas[id^='univer-sheet-main-canvas']", { timeout: 40_000, state: "attached" });
        if (kind === "xlsx") await until("the workbook", () => frame.evaluate(() => !!(window as unknown as { __genofficeDebug?: unknown }).__genofficeDebug), 20_000);
        await sleep(2000);
        const two = new OfficePiece(s, page, frame);
        const held = async () => Object.entries(unzipSync(new Uint8Array(await (await fetch(`${app.base}/api/officedesk/${s}/data?kind=${kind}`)).arrayBuffer())))
          .filter(([n]) => n.endsWith(".xml")).map(([, bytes]) => strFromU8(bytes)).join(" ").replace(/<[^>]+>/g, "");
        let row = 5;
        const write = async (piece: OfficePiece, word: string) => {
          if (kind === "xlsx") { await piece.press(await piece.cell(`B${row++}`)); await piece.page.keyboard.type(word); await piece.page.keyboard.press("Enter"); return; }
          const at = kind === "docx" ? await piece.line(0) : await piece.slide(380, 160), on = await piece.point(at);
          if (kind === "docx") await piece.press(at);
          else await until("the box to take words", async () => { await piece.page.mouse.dblclick(on.x, on.y); await sleep(700); return (await piece.frame.locator("[contenteditable='true']").count()) > 0; });
          await piece.page.keyboard.press("Control+End");
          await piece.page.keyboard.type(` ${word}`);
          if (kind === "pptx") await piece.press(await piece.slide(1000, 600));
        };
        await write(one, "apple");
        await until("the word in the file", async () => (await held()).includes("apple"), 9_000);
        await sleep(2500);
        // The other page has the document as it is now, in the frame it has at this moment.
        two.page.frames().forEach((f) => { if (f.url().includes("/office-app/")) (two as { frame: typeof f }).frame = f; });
        await write(two, "berry");
        await until("the other word in the file", async () => (await held()).includes("berry"), 9_000);
        const got = await held();
        assert.ok(got.includes("apple"), "what the first page wrote is still there");
        await one.page.context().close();
        await page.context().close();
      });
    }
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed${failed.length ? `, ${failed.length} failed` : ""}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
