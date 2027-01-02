/**
 * Panacea as a person uses it, in a real browser: a blank canvas beside the chat; a table pasted and a photo dropped
 * arrive alone; their controls are in their right-click menus (a filter chip filters the table, Exposure moves the
 * picture); the picker summons a piece; a panel put away comes back; the history undoes; and the agent's panels arrive.
 *
 *   npx tsx tests/ui-panacea.test.ts          (PANACEA_SHOTS=<dir> keeps screenshots)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { emptySpot, workspaceReady } from "./ui-workspace-ready";
import { CHROME } from "./chrome";
import { groupRow, pickControl } from "./ui-menu-groups";

let passed = 0;
let onFail: () => Promise<void> = async () => undefined;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); await onFail().catch(() => undefined); throw err; }
}

/** A PNG of a soft gradient with a bright patch, made here so the test needs no file. */
function png(w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const i = y * (w * 3 + 1) + 1 + x * 3;
      const sun = Math.hypot(x - w * 0.7, y - h * 0.3) < h * 0.15;
      raw[i] = sun ? 250 : 40 + Math.round((x / w) * 120);
      raw[i + 1] = sun ? 230 : 60 + Math.round((y / h) * 90);
      raw[i + 2] = sun ? 180 : 110;
    }
  }
  const crc = (b: Buffer) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const CSV = "Month\tRegion\tRevenue\tUnits\n2024-01\tEU\t120\t5\n2024-01\tUS\t200\t8\n2024-02\tEU\t150\t6\n2024-02\tUS\t180\t7\n2024-03\tEU\t170\t6\n2024-03\tUS\t260\t9\n2024-03\tAPAC\t90\t3\n";

async function main() {
  const exe = CHROME;
  if (!exe || !fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  no build (npm run build)"); return; }
  const shots = process.env.PANACEA_SHOTS || "";
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  const page: Page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const shot = async (name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
  onFail = () => shot("failed");
  try {
    const s = await app.newSession("Canvas", "build");
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    const doc = async () => (await app.api("GET", `/api/panacea/${s}/doc`)).body.doc;
    /** What the tools answered the model, from what it was sent. */
    const toolResults = () => app.seen.flatMap((req) => req.messages.filter((m) => m.role === "tool").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))));
    const until = async (what: string, fn: () => Promise<boolean> | boolean, ms = 8000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await fn()) return; await sleep(100); }
      throw new Error(`timed out: ${what}`);
    };

    await test("opening it puts a blank dotted canvas beside the chat with nothing on it: no instructions, no controls", async () => {
      assert.equal((await app.api("POST", `/api/panacea/${s}/open`)).status, 200);
      await page.waitForSelector('.panacea-workspace .pa-window');
      await page.waitForSelector(".pa-board");
      await workspaceReady(page, { blank: true });
      assert.equal(await page.locator(".pa-panel").count(), 0, "nothing on it until the work needs it");
      assert.equal(await page.locator(".pa-window").getByText("What do you want to do").count(), 0, "and no standing instructions");
      await shot("1-empty");
    });

    /** A piece's right-click menu, and one of its settings groups opened beside it (SurfaceMenu.tsx). */
    const pieceGroup = async (kind: "data" | "image", group: string) => {
      const b = (await page.locator(`.pa-surface.is-${kind} .pa-surface-body`).boundingBox())!;
      await page.mouse.click(b.x + Math.min(40, b.width / 2), b.y + Math.min(40, b.height / 2), { button: "right" });
      await (await groupRow(page, group)).first().hover();
      const box = page.getByRole("dialog", { name: group });
      await box.waitFor();
      return box;
    };
    const closeMenu = async () => { while (await page.locator(".pa-board-menu").count()) { await page.keyboard.press("Escape"); await sleep(80); } };

    await test("a pasted table becomes a surface, alone: no chart, no filter, no offer (S-A1)", async () => {
      await page.locator(".pa-board").click({ position: { x: 300, y: 200 } });
      await page.evaluate((text) => {
        const dt = new DataTransfer();
        dt.setData("text/plain", text);
        document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      }, CSV);
      await page.waitForSelector(".pa-surface.is-data");
      await until("the server has it", async () => (await doc()).surfaces.length === 1);
      const d = await doc();
      assert.deepEqual(d.surfaces[0].table.columns.map((c: { type: string }) => c.type), ["date", "text", "number", "number"]);
      assert.equal(d.panels.length, 0, "nothing came with it");
      assert.equal(await page.locator(".pa-panel").count(), 0);
      await shot("2-table");
    });

    await test("the table's menu filters it by each column: a chip under Region does it live, and is saved", async () => {
      const rowsBefore = await page.locator(".pa-surface.is-data tbody tr").count();
      const filter = (await pieceGroup("data", "Filter")).locator('[data-bind$=".filter.Region"]');
      await filter.locator('button[data-value="EU"]').click();
      await until("fewer rows", async () => (await page.locator(".pa-surface.is-data tbody tr").count()) < rowsBefore);
      assert.equal(await page.locator(".pa-surface.is-data tbody tr").count(), 3);
      await until("the server has the filter", async () => JSON.stringify((await doc()).surfaces[0].params["filter.Region"]) === '["EU"]');
      assert.equal(await page.locator(".pa-panel").count(), 0, "used in the menu, nothing was placed");
      await closeMenu();
    });

    await test("a chart asked for with the picker lands where asked and charts the filtered rows; nothing else is offered", async () => {
      await page.locator(".pa-board").press("/");
      await page.fill(".pa-summon-q", "explore");
      await page.click('.pa-summon [data-recipe="data.explore"]');
      await page.waitForSelector(".pa-panel:has(.pa-title:text-is('Explore'))");
      // Explore charts Revenue by Region: the measure, not a count of rows.
      assert.equal(await page.locator(".pa-panel:has(.pa-title:text-is('Explore')) rect.pa-bar").count(), 1, "one bar: EU, as filtered");
      const filter = (await pieceGroup("data", "Filter")).locator('[data-bind$=".filter.Region"]');
      await filter.locator('button[data-value="US"]').click();
      await sleep(300);
      await filter.locator('button[data-value="EU"]').click();
      await closeMenu();
      await sleep(2500);
      const d = await doc();
      assert.equal(d.panels.length, 1, `only Explore: ${JSON.stringify(d.panels.map((p: { title: string }) => p.title))}`);
      assert.ok(!d.panels.some((p: { state: string }) => p.state === "ghost"));
    });

    await test("right-click the grid, Add piece, type, pick: a piece lands there, and its slider sets a value of its own", async () => {
      // With room for the piece that lands there (its top at the point), so its slider is on the screen.
      const free = await emptySpot(page, { w: 300, h: 180 });
      await page.mouse.click(free.x, free.y, { button: "right" });
      // The empty canvas's one menu (S-C3): a double-click there is not a second one (CV-6).
      await pickControl(page);
      await page.waitForSelector(".pa-summon-q");
      await page.fill(".pa-summon-q", "slider");
      // The blank slider by name: what ranks first for "slider" depends on what earlier tests used, so Enter was a coin toss.
      await page.click('.pa-summon [data-recipe="blank.slider"]');
      await page.waitForSelector('.pa-panel [data-atom="slider"][data-bind="value"]');
      const track = page.locator('.pa-panel [data-bind="value"] .pa-track');
      // Measured once the piece has finished arriving: a panel still sliding in moves the track between the measure and the
      // press, and under a loaded machine the press then landed on another value (seen once in a four-lane run).
      await until("the slider has settled", () => track.evaluate((el) => new Promise<boolean>((done) => {
        const a = el.getBoundingClientRect();
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const b = el.getBoundingClientRect();
          done(a.width > 0 && a.left === b.left && a.top === b.top && a.width === b.width);
        }));
      })));
      // Pressed at a point of its track that nothing else covers (the conversation or the rail can float over part of it),
      // and the value expected is the one for that point.
      const spot = await track.evaluate((el) => {
        const b = el.getBoundingClientRect();
        for (const t of [0.75, 0.65, 0.55, 0.85, 0.45, 0.35]) {
          const x = b.left + b.width * t, y = b.top + b.height / 2;
          if (x > 0 && x < innerWidth && y > 0 && y < innerHeight && el.contains(document.elementFromPoint(x, y))) return { x, y, t };
        }
        return null;
      });
      assert.ok(spot, "some of the slider's track is in the clear");
      await page.mouse.click(spot.x, spot.y);
      await until("the value is set", async () => Math.abs(Number((await doc()).values.value) - spot.t * 100) <= 3);
    });

    let photoId = "";
    await test("a dropped photo becomes a surface, alone, and the work moves to it", async () => {
      const data = png(320, 200).toString("base64");
      await page.evaluate(async (b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], "sunset.png", { type: "image/png" }));
        const board = document.querySelector(".pa-board")!;
        const r = board.getBoundingClientRect();
        board.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + r.width * 0.6, clientY: r.top + 240 }));
      }, data);
      await page.waitForSelector(".pa-surface.is-image canvas");
      await until("the server has two surfaces", async () => (await doc()).surfaces.length === 2);
      const d = await doc();
      photoId = d.surfaces.find((x: { kind: string }) => x.kind === "image").id;
      assert.ok(!d.panels.some((p: { context: string }) => p.context === photoId), "no panels came with it");
      assert.equal(d.focus, photoId, "the work is on the photo now");
      assert.ok(!d.panels.some((p: { state: string }) => p.state === "dim"), "the table's panels stay as they were when the work moved on (S-X6)");
      await page.waitForSelector(".pa-surface-meta:has-text('320 × 200')");
      await shot("3-photo");
    });

    await test("Exposure moves the picture, live on the GPU, and the histogram follows", async () => {
      const pixel = () => page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>(".pa-surface.is-image canvas")!;
        const tmp = document.createElement("canvas");
        tmp.width = c.width; tmp.height = c.height;
        const g = tmp.getContext("2d")!;
        g.drawImage(c, 0, 0);
        const d = g.getImageData(Math.floor(c.width * 0.2), Math.floor(c.height * 0.8), 1, 1).data;
        return d[0]! + d[1]! + d[2]!;
      });
      await until("drawn", async () => (await pixel()) > 0, 6000);
      const before = await pixel();
      const light = await pieceGroup("image", "Light");
      const track = light.locator(`[data-bind="@${photoId}.exposure"] .pa-track`);
      const tb = (await track.boundingBox())!;
      await page.mouse.click(tb.x + tb.width * 0.85, tb.y + tb.height / 2);
      await until("the server has it", async () => Number((await doc()).surfaces.find((x: { id: string }) => x.id === photoId).params.exposure) > 1);
      await until("brighter", async () => (await pixel()) > before + 30, 4000);
      await closeMenu();
      await page.locator(".pa-board").press("/");
      await page.fill(".pa-summon-q", "histogram");
      await page.click('.pa-summon [data-recipe="photo.histogram"]');
      await page.waitForFunction(() => document.querySelector(".pa-panel .pa-hist svg path") !== null);
      await page.waitForSelector(".pa-hist-warn:has-text('Highlights clipping')");
    });

    await test("a panel put away waits in the board's right-click menu and comes back with a click (no corner chip: S-X6)", async () => {
      const light = page.locator(".pa-panel:has(.pa-title:text-is('Histogram'))");
      await light.hover();
      await light.locator('[data-act="close"]').click();
      await until("put away", async () => (await light.count()) === 0);
      assert.equal(await page.locator(".pa-gone-btn").count(), 0, "no chip in the corner");
      const at = await emptySpot(page);
      await page.mouse.click(at.x, at.y, { button: "right" });
      await page.getByRole("menu", { name: "Board", exact: true }).getByRole("menuitem", { name: /^Put away/ }).hover();
      await page.getByRole("menu", { name: "Put away (1)", exact: true }).getByRole("menuitem", { name: "Histogram" }).click();
      await page.waitForSelector(".pa-panel:has(.pa-title:text-is('Histogram'))");
      assert.equal(await page.evaluate(() => document.querySelector(".pa-board")!.scrollTop), 0, "the canvas never scrolls out from under its chrome");
    });

    await test("several panels picked with Shift share one menu, with no bar over the canvas: group them, put them all away (CH-3, S-C5a)", async () => {
      await page.locator(".pa-board").press("/");
      await page.fill(".pa-summon-q", "slider");
      await page.locator(".pa-summon [data-recipe]").first().click();
      await until("a second panel", async () => (await page.locator(".pa-panel").count()) >= 2);
      await page.getByRole("button", { name: "Show all work" }).first().click();
      await sleep(600);
      const panels = page.locator(".pa-panel"), first = panels.nth(0), second = panels.nth(1);
      for (const p of [first, second]) { await p.hover(); await p.locator(".pa-title").click({ modifiers: ["Shift"] }); }
      assert.equal(await page.getByRole("toolbar", { name: "Picked panels" }).count(), 0);
      const ids = [await first.getAttribute("data-panel"), await second.getAttribute("data-panel")];
      const menu = page.getByRole("menu", { name: "2 panels" });
      await second.locator(".pa-title").click({ button: "right" });
      await menu.getByRole("menuitem", { name: "Group", exact: true }).click();
      await until("grouped", async () => { const g = (await doc()).panels.filter((p: any) => ids.includes(p.id)).map((p: any) => p.group); return g.length === 2 && !!g[0] && g[0] === g[1]; });
      await first.locator(".pa-title").click({ button: "right" });
      await menu.getByRole("menuitem", { name: "Put away 2 panels" }).click();
      await until("both away", async () => (await doc()).panels.filter((p: any) => ids.includes(p.id)).length === 0);
      for (let i = 0; i < 2; i += 1) {
        const at = await emptySpot(page);
        await page.mouse.click(at.x, at.y, { button: "right" });
        await page.getByRole("menu", { name: "Board", exact: true }).getByRole("menuitem", { name: /^Put away/ }).hover();
        await page.getByRole("menu", { name: /^Put away/ }).getByRole("menuitem").first().click();
      }
    });

    await test("a photo's own menu undoes its step and redoes it, naming it; the board's menu has no Undo (decision 3)", async () => {
      assert.equal(await page.locator(".pa-history").count(), 0, "no bar of its own");
      const exp = async () => Number((await doc()).surfaces.find((x: { id: string }) => x.id === photoId).params.exposure);
      const spot = () => emptySpot(page);
      const at = await spot();
      await page.mouse.click(at.x, at.y, { button: "right" });
      const board = page.getByRole("menu", { name: "Board", exact: true });
      await board.waitFor();
      assert.equal(await board.getByRole("menuitem", { name: /^(Undo|Redo) / }).count(), 0, "the canvas has no undo of its own");
      await closeMenu();
      const step = async (word: "Undo" | "Redo") => {
        const b = (await page.locator(".pa-surface.is-image .pa-surface-body").boundingBox())!;
        await page.mouse.click(b.x + Math.min(40, b.width / 2), b.y + Math.min(40, b.height / 2), { button: "right" });
        await (await groupRow(page, "File")).first().hover();
        const item = page.getByRole("menuitem", { name: new RegExp(`^${word} `) });
        await item.waitFor({ timeout: 3000 });
        await item.click();
        await closeMenu();
        await sleep(450);
      };
      const was = await exp();
      for (let i = 0; i < 10 && (await exp()) === was; i++) await step("Undo");
      await until("exposure undone", async () => (await exp()) !== was);
      for (let i = 0; i < 10 && (await exp()) !== was; i++) await step("Redo");
      await until("redone", async () => (await exp()) === was);
    });

    await test("the agent's panels arrive live; a tree outside the rulebook is refused with the reason", async () => {
      app.script = [
        { tools: [{ name: "panacea_place", args: { title: "Mood", why: "To see how it feels.", tree: { atom: "stack", children: [{ atom: "wobble", bind: "x" }] } } }] },
        { tools: [{ name: "panacea_place", args: { title: "Plan", why: "To plan the shoot.", tree: { atom: "stack", children: [{ atom: "segmented", bind: "shoot.when", props: { label: "When", options: ["Dawn", "Noon", "Dusk"] } }, { atom: "toggle", bind: "shoot.tripod", props: { label: "Tripod" } }] } } }] },
        { text: "Done." },
      ];
      await app.turn(s, "Help me plan the shoot on the canvas.");
      const results = toolResults();
      assert.ok(results.some((r) => /"wobble" is not an atom/.test(r)), results.join(" | "));
      await page.waitForSelector('.pa-panel [data-bind="shoot.when"]');
      await page.click('.pa-panel [data-bind="shoot.when"] button[data-value="Dusk"]');
      await until("set", async () => (await doc()).values["shoot.when"] === "Dusk");
      await shot("4-agent");
    });


    /* Documents are Pages documents (docs/PANACEA-SPEC.md, S-D2): the agent's document is made in Pages and opens as the canvas's
       Documents piece, never as a page of the canvas's own. Needs the Office editors (node scripts/build-office.mjs). */
    await test("a document the agent makes opens in Pages, not as a page of the canvas's own", async () => {
      if (!fs.existsSync("dist/office/cli/genoffice.cjs")) { console.log("       (skipped: the Office editors are not built)"); return; }
      app.script = [{ tools: [{ name: "panacea_surface", args: { document: "# Plan\n\nFirst line.\n\n- one\n- two", title: "Plan" } }] }, { text: "Added." }];
      await app.turn(s, "Open a plan document.");
      await page.waitForSelector('.pw-engine[data-engine="pages"]', { state: "attached", timeout: 60_000 });
      assert.equal(await page.locator(".pa-surface.is-doc").count(), 0, "no canvas document");
      assert.ok(toolResults().some((r) => /Pages documents: made Plan\.docx/.test(r)), "the agent is told it is a Pages document");
    });

    await test("nothing went wrong in the page", async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
