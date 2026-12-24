/**
 * The connection goes for a while as a person works in a piece of the canvas (a phone in a tunnel, Autora being updated): what they made
 * meanwhile is kept by itself once it is back, with nothing more done. While it lasts the piece says "Not saved", and nothing else but why
 * (docs/PANACEA-SPEC.md, S-W5).
 *
 * The canvas, a song, a 3D model and a game are worked on by Autora too, on the server: what it did meanwhile is kept beside it, and shown.
 * And Autora is started again under each open page, as every update does: the next thing made there is kept.
 *
 * Needs the app and the editors built (npm run build); what is not built is skipped.
 *
 *   npx tsx tests/ui-offline.test.ts [canvas|studio|cad|photo|video|game|pdf|docx|xlsx|pptx]
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { PDFDocument } from "@cantoo/pdf-lib";
import { strFromU8, unzipSync } from "fflate";
import { chromium, type Page } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { openOffice, until } from "./office-piece";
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

async function main() {
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  const openPage = async (s: string) => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.addInitScript("window.__name = (f) => f; window.__genofficeDebugHooks = true;");
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".pa-board", { timeout: 20_000 });
    return page;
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

  const saying = async (page: Page) => (await page.locator(".pw-handle-state, .pa-note, .pdf-problem").allInnerTexts()).join(" ").trim();
  interface Piece {
    page: Page;
    /** Something the person makes, and whether the server has it. */
    change: () => Promise<void>;
    kept: () => Promise<boolean>;
    /** Something else, made by Autora meanwhile; whether the server still has it, and whether the page shows it. */
    autora?: { does: () => Promise<void>; kept: () => Promise<boolean>; shown?: () => Promise<boolean> };
  }
  const away = async (kind: string, name: string, open: () => Promise<Piece>) => {
    if (only.length && !only.includes(kind)) return;
    if (!fs.existsSync(built[kind]!)) { console.log(`  skip  ${kind} is not built`); return; }
    const check = async (what: string, fn: () => Promise<void>) => {
      try { await fn(); passed += 1; console.log(`  ok  ${name}: ${what}`); }
      catch (err) { failed.push(`${name}: ${what}`); console.error(`  FAIL ${name}: ${what}\n`, err); }
      for (const c of browser.contexts()) await c.close();
    };
    await check("what is made without a connection is kept once it is back, beside what Autora did", async () => {
      const { page, change, kept, autora } = await open();
      assert.equal(await kept(), false);
      await page.context().setOffline(true);
      await change();
      // The handle over the piece says it, or on the canvas itself, which has no handle, a line.
      await until("it to be said", async () => /not saved/i.test(await saying(page)), 12_000);
      assert.equal(await kept(), false, "nothing got there");
      await autora?.does();
      await page.context().setOffline(false);
      await until("it on the server, with nothing more done", kept, 20_000);
      if (autora) {
        await until("what Autora did, on the server", autora.kept, 8_000);
        if (autora.shown) await until("what Autora did, on the page", autora.shown, 12_000);
        await sleep(1500);
        assert.ok(await kept() && await autora.kept(), "and they stay");
      }
      await until("nothing more to be said", async () => !/not saved|not kept|changed/i.test(await saying(page)), 4_000);
    });
    await check("what is made as Autora starts again is kept, and nobody is said to have changed it", async () => {
      const { page, change, kept } = await open();
      assert.equal(await kept(), false);
      const back = app.restart();
      await sleep(150);
      await change();
      await back;
      await until("it on the server, with nothing more done", kept, 25_000);
      await until("nothing more to be said", async () => !/not saved|not kept|changed/i.test(await saying(page)), 4_000);
    });
    await check("what was made just before Autora is stopped is kept", async () => {
      const { change, kept } = await open();
      assert.equal(await kept(), false);
      await change();
      // At once: before the piece's own pause is over and it saves, which is when an update or a restart takes it.
      await app.restart();
      await until("it on the server, with nothing more done", kept, 25_000);
    });
  };
  const chat = async (kind: string) => { const s = await app.newSession(`Away ${kind}`, "build"); await app.api("POST", `/api/panacea/${s}/open`); return s; };

  try {
    await away("canvas", "The canvas", async () => {
      const s = await chat("canvas"), page = await openPage(s);
      await sleep(800);
      return {
        page,
        change: () => page.evaluate(() => {
          const data = new DataTransfer();
          data.setData("text/plain", "Town\tBoats\nAmble\t12\nBlyth\t7");
          document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
        }),
        kept: async () => JSON.stringify((await app.api("GET", `/api/panacea/${s}/doc`)).body).includes("Amble"),
        autora: {
          does: () => agent(s, { name: "panacea_surface", args: { csv: "Port,Crew\nCraster,4\n", title: "Crews" } }),
          kept: async () => JSON.stringify((await app.api("GET", `/api/panacea/${s}/doc`)).body).includes("Craster"),
          shown: async () => await page.locator(".pa-surface.is-data").count() === 2,
        },
      };
    });

    await away("studio", "Music", async () => {
      const s = await chat("studio");
      await app.api("POST", `/api/studio/${s}/open`);
      const page = await openPage(s);
      await page.waitForSelector(".st-window");
      await sleep(1000);
      return {
        page,
        change: async () => {
          await page.locator(".st-window .st-transport").first().click({ button: "right", position: { x: 4, y: 4 } });
          await (await groupRow(page.locator(".pa-board-menu"), "Song")).click();
          await page.locator('input[aria-label^="Tempo"]').fill("97");
        },
        kept: async () => (await app.api("GET", `/api/studio/${s}/doc`)).body.doc?.bpm === 97,
        autora: {
          does: () => agent(s, { name: "studio_make", args: { kind: "bass", progression: "C G Am F", style: "eighths", bars: 4 } }),
          kept: async () => JSON.stringify((await app.api("GET", `/api/studio/${s}/doc`)).body.doc?.tracks ?? []).includes('"instrument":"bass"'),
          shown: async () => /bass/i.test(await page.locator(".st-window").innerText()),
        },
      };
    });

    await away("cad", "3D", async () => {
      const s = await chat("cad");
      await agent(s, { name: "cad_batch", args: { commands: [{ tool: "shape_add", args: { kind: "box", width: 80, depth: 80, height: 80, name: "Block" } }] } });
      const page = await openPage(s);
      await page.locator('iframe[src*="autora-3d"]').waitFor({ timeout: 20_000 });
      await sleep(3500);
      const model = async () => (await app.api("GET", `/api/cad/${s}/doc`)).body.doc as { bodies?: { name: string }[] } | undefined;
      const shapes = (doc: { bodies?: { name: string }[] } | undefined) => (doc?.bodies ?? []).map((b) => b.name);
      return {
        page,
        change: async () => {
          const at = (await page.locator('iframe[src*="autora-3d"]').boundingBox())!;
          await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
          await sleep(400);
          await page.keyboard.press("Control+d");
        },
        kept: async () => shapes(await model()).filter((n) => /block/i.test(n)).length === 2,
        autora: {
          does: () => agent(s, { name: "cad_batch", args: { commands: [{ tool: "shape_add", args: { kind: "cylinder", radius: 20, height: 60, name: "Mast" } }] } }),
          kept: async () => shapes(await model()).includes("Mast"),
        },
      };
    });

    await away("photo", "Images", async () => {
      const s = await chat("photo");
      await app.api("POST", `/api/photo/${s}/open`);
      const page = await openPage(s);
      await page.waitForSelector('iframe[src*="autora-photo"]', { timeout: 20_000 });
      await sleep(7000);
      const layers = async () => Number((await app.api("GET", `/api/photo/${s}`)).body.layers ?? 0), had = await layers();
      return { page, change: () => tell(page, "autora-photo", { autoraPhoto: "run", id: "c:layer.new.layer" }), kept: async () => (await layers()) === had + 1 };
    });

    await away("game", "Games", async () => {
      const s = await chat("game");
      await app.api("POST", `/api/game/${s}/open`);
      const page = await openPage(s);
      await page.waitForSelector('iframe[src*="gdevelop-editor"]', { timeout: 20_000 });
      const frame = page.frames().find((f) => f.url().includes("gdevelop-editor"))!;
      await until("the scene to be drawn", async () => (await frame.locator("canvas").count().catch(() => 0)) > 0, 60_000);
      await sleep(3000);
      const scenes = async () => Number((await app.api("GET", `/api/game/${s}`)).body.scenes ?? 0), had = await scenes();
      return {
        page,
        change: () => tell(page, "gdevelop-editor", { autoraGameCmd: "run", id: "newScene" }),
        kept: async () => (await scenes()) === had + 1,
        autora: {
          does: () => agent(s, { name: "game_edit", args: { ops: [{ op: "set", path: "properties.description", value: "A cat that jumps." }] } }),
          kept: async () => JSON.stringify((await app.api("GET", `/api/game/${s}/project`)).body).includes("A cat that jumps."),
          shown: async () => await frame.evaluate(() => (window as unknown as { __autoraEditor: { project: { getDescription(): string } } }).__autoraEditor.project.getDescription()) === "A cat that jumps.",
        },
      };
    });

    await away("video", "Video", async () => {
      const s = await chat("video");
      const page = await openPage(s);
      await agent(s, { name: "video_open", args: { new: "Away" } }, { name: "video_edit", args: { action: "add_text", text: "Hello", start: 0, duration: 2 } });
      await page.waitForSelector('iframe[src*="opencut-editor"]', { timeout: 20_000 });
      await sleep(4500);
      const clips = async (): Promise<number> => {
        const all = await (await fetch(`${app.base}/api/opencut/kv`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ op: "all", ns: "video-editor-projects/projects" }) })).json() as { value: unknown[] };
        return (JSON.stringify(all.value).match(/"startTime"/g) ?? []).length;
      };
      const had = await clips();
      return {
        page,
        change: async () => {
          await tell(page, "opencut-editor", { type: "autora:opencut:tool", id: "selectall" });
          await sleep(400);
          await tell(page, "opencut-editor", { type: "autora:opencut:tool", id: "duplicate" });
        },
        kept: async () => (await clips()) === had + 1,
      };
    });

    await away("pdf", "PDF", async () => {
      const paper = await PDFDocument.create();
      paper.addPage([595, 842]).drawText("Harbour", { x: 80, y: 700, size: 24 });
      const s = await chat("pdf");
      await fetch(`${app.base}/api/panacea/${s}/import?name=away.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: new Uint8Array(await paper.save()) });
      const page = await openPage(s);
      await until("the PDF's words", async () => (await pdfEditor(page)).evaluate(() => /Harbour/.test(document.querySelector(".textLayer")?.textContent ?? "")), 40_000);
      await sleep(1000);
      await pdfCommand(page, "shape");
      return {
        page,
        change: async () => {
          const box = (await page.locator('.pw-engine[data-engine="pdf"] iframe').boundingBox())!, x = box.x + box.width * 0.3, y = box.y + box.height * 0.4;
          await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 90, y + 50, { steps: 6 }); await page.mouse.up();
        },
        kept: async () => (await PDFDocument.load(await (await fetch(`${app.base}/api/pdfdesk/${s}/file`)).arrayBuffer())).getPage(0).node.Annots()?.size() === 1,
      };
    });

    const files: Array<["docx" | "xlsx" | "pptx", string, Record<string, unknown>]> = [
      ["docx", "Documents", { markdown: "# Boats\n\nThe tide turns at four.\n\nA last line." }],
      ["xlsx", "Sheets", { rows: [["Town", "Boats"], ["Amble", 12]] }],
      ["pptx", "Slides", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 24, color: "#FFFFFF" }] }] }] }] } }],
    ];
    for (const [kind, name, args] of files) await away(kind, name, async () => {
      const piece = await openOffice(app, browser, kind, args), keys = piece.page.keyboard;
      return {
        page: piece.page,
        change: async () => {
          if (kind === "docx") {
            await piece.frame.locator(".ProseMirror p").last().click();
            await keys.press("End");
            await keys.type(" herring");
          } else if (kind === "xlsx") {
            await piece.press(await piece.cell("B5"));
            await keys.type("herring");
            await keys.press("Enter");
          } else {
            const on = await piece.point(await piece.slide(380, 160));
            await piece.page.mouse.dblclick(on.x, on.y);
            await until("the box to take words", async () => (await piece.frame.locator("[contenteditable='true']").count()) > 0);
            await keys.press("Control+End");
            await keys.type(" herring");
            await piece.press(await piece.slide(1000, 600));
          }
        },
        kept: async () => Object.entries(unzipSync(new Uint8Array(await (await fetch(`${app.base}/api/officedesk/${piece.session}/data?kind=${kind}`)).arrayBuffer())))
          .filter(([n]) => n.endsWith(".xml")).map(([, bytes]) => strFromU8(bytes)).join(" ").replace(/<[^>]+>/g, "").includes("herring"),
      };
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
}

main().then(() => process.exit(failed.length ? 1 : 0), (err) => { console.error(err); process.exit(1); });
