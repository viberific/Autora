/**
 * Panacea at rest, in a real browser: the work and what it needs now, nothing else (CLAUDE.md, "controls appear when the
 * work needs them"; docs/archive/TRY-IT-2026-11-11-PANACEA.md). One request for a chart leaves one chart, readable and clear of
 * the conversation; an app's window is its work and its name until the person is in it; the thread speaks in words.
 *
 *   npx tsx tests/ui-panacea-rest.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp, turnStart, type Scripted } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const CSV = "Month,Region,Revenue\n2025-07,EU,120\n2025-07,US,200\n2025-08,EU,150\n2025-08,US,260\n2025-08,APAC,90\n";

async function main() {
  if (!CHROME || !fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  no build (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors: string[] = [];
  try {
    const s = await app.newSession("Rest", "build");
    const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    const doc = async () => (await app.api("GET", `/api/panacea/${s}/doc`)).body.doc;
    const until = async (what: string, fn: () => Promise<boolean> | boolean, ms = 10000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await fn()) return; await sleep(100); }
      throw new Error(`timed out: ${what}`);
    };
    /** One turn of scripted steps: each is the agent's next reply. */
    const turn = async (text: string, steps: Scripted[]) => {
      const queue = [...steps];
      app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
        : req.tools.length > 5 ? (turnStart(req) || queue.length ? queue.shift() ?? { text: "Done." } : { text: "Done." }) : { text: "ok" });
      await app.turn(s, text, 40_000);
      await sleep(900);
    };
    const zoom = () => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector(".pa-world")!).transform).a);

    await test("asking for one chart leaves one chart: the table arrives alone and the chart asked for is the only one", async () => {
      await turn("Chart revenue by region and write a summary", [
        { tools: [{ name: "panacea_surface", args: { csv: CSV, title: "Sales" } }] },
        { tools: [{ name: "panacea_place", args: { recipe: "data.bar", why: "Revenue by region, as you asked." } }] },
        { tools: [{ name: "panacea_surface", args: { document: "# Q3 summary\n\nRevenue grew in the US." } }] },
        { text: "Done." },
      ]);
      const d = await doc();
      const table = d.surfaces.find((x: { kind: string }) => x.kind === "data");
      const mine = d.panels.filter((p: { context: string }) => p.context === table.id);
      assert.deepEqual(mine.map((p: { recipe: string }) => p.recipe), ["data.bar"], "only what was asked for: nothing arrived on its own");
    });

    /* Documents are Pages documents (docs/PANACEA-SPEC.md, S-D2). */
    const pagesName = async () => (((await app.api("GET", `/api/officedesk/${s}`)).body.windows ?? []) as Array<{ kind: string; name: string }>).find((w) => w.kind === "docx")?.name;
    await test("a document with no title is called by its heading, not \"Document\", and it is a Pages document", async () => {
      if (!fs.existsSync("dist/office/cli/genoffice.cjs")) { console.log("       (skipped: the Office editors are not built)"); return; }
      assert.equal(await pagesName(), "Q3 summary.docx");
      assert.equal((await doc()).surfaces.filter((x: { kind: string }) => x.kind === "doc").length, 0, "not a page of the canvas's own");
    });

    await test("Autora's own framing keeps the newest piece readable and clear of the conversation", async () => {
      assert.ok(await zoom() >= 0.6, `the board is at ${await zoom()}`);
      const overlap = () => page.evaluate(() => {
        const chat = document.querySelector(".conversation-flow.is-docked")!.getBoundingClientRect();
        const work = document.querySelector(".pa-surface.is-data")!.getBoundingClientRect();
        const hit = work.left < chat.right && work.right > chat.left && work.top < chat.bottom && work.bottom > chat.top;
        return hit ? `table ${Math.round(work.left)},${Math.round(work.top)}-${Math.round(work.right)},${Math.round(work.bottom)}; conversation ${Math.round(chat.left)},${Math.round(chat.top)}-${Math.round(chat.right)},${Math.round(chat.bottom)}` : "";
      });
      // The camera glides to its frame: read once it has come to rest.
      const end = Date.now() + 4_000;
      while (Date.now() < end && (await overlap())) await sleep(150);
      assert.equal(await overlap(), "", "the table is not under the conversation");
    });

    await test("the thread says what was done in words: no key=value, and no instructions printed on the document", async () => {
      await until("the steps are in the thread", async () => (await page.locator(".steps-top").count()) > 0);
      const lines = await page.locator(".steps-top").allInnerTexts();
      assert.ok(lines.length > 0, await page.evaluate(() => (document.querySelector(".conversation-flow") as HTMLElement).innerText.slice(0, 400) + " || " + [...document.querySelectorAll(".conversation-flow [class]")].map((e) => e.className.toString().split(" ")[0]).filter((c, i, a) => a.indexOf(c) === i).join(",")));
      for (const line of lines) assert.ok(!/\w=\S/.test(line), `plumbing in the thread: "${line}"`);
    });

    await test("a jump to the table shows it with its panels, and its header sorts by a column", async () => {
      await page.getByRole("navigation", { name: "Jump to work", exact: true }).getByRole("button", { name: "Jump to Sales", exact: true }).click();
      await sleep(700);
      const off = await page.evaluate(() => {
        const live = [...document.querySelectorAll<HTMLElement>(".pa-panel")].filter((p) => p.querySelector(".pa-chart, [data-atom='chips']"));
        return live.filter((p) => { const r = p.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight; }).length;
      });
      assert.equal(off, 0, "the table's panels are on screen with it");
      await page.locator(".pa-surface.is-data th button", { hasText: "Revenue" }).click();
      await until("largest first", async () => (await page.locator(".pa-surface.is-data tbody tr").first().innerText()).includes("260"));
      await page.locator(".pa-surface.is-data th button", { hasText: "Revenue" }).click();
      await until("smallest first", async () => (await page.locator(".pa-surface.is-data tbody tr").first().innerText()).includes("90"));
      await until("saved", async () => (await doc()).surfaces.find((x: { kind: string }) => x.kind === "data").params.sort === "Revenue");
    });

    await test("pasted words open in Pages, called by their first line", async () => {
      if (!fs.existsSync("dist/office/cli/genoffice.cjs")) { console.log("       (skipped: the Office editors are not built)"); return; }
      await page.evaluate(() => {
        const dt = new DataTransfer();
        dt.setData("text/plain", "Meeting notes\nWe agreed to ship Friday.\nAna owns QA.");
        document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      });
      // Pages already holds Q3 summary: the canvas has one Documents piece, so it asks Insert or Replace (answer 5, S-C7).
      await page.getByRole("alertdialog").getByRole("button", { name: "Replace", exact: true }).click({ timeout: 30_000 });
      await until("the document is in Pages", async () => (await pagesName()) === "Meeting notes.docx", 60_000);
      assert.equal((await doc()).surfaces.filter((x: { kind: string }) => x.kind === "doc").length, 0, "not a page of the canvas's own");
    });

    await test("the agent held back from the person's words is said in plain words, not as a failure", async () => {
      await turn("Help me brainstorm a story", [
        { tools: [{ name: "panacea_surface", args: { board: "My story" } }] },
        { tools: [{ name: "panacea_board", args: { ops: [{ op: "add", text: "A keeper named Mara", x: 40, y: 40 }] } }] },
        { text: "Who do you see?" },
      ]);
      const last = page.locator(".steps").last();
      assert.match(await last.innerText(), /yours to write/i);
      assert.equal(await last.locator(".cell-chip.is-bad").count(), 0);
      // The board has no bar: who writes is in its menu, and the person still writes (NA-2, NA-4).
      assert.equal((await doc()).surfaces.filter((x: { kind: string }) => x.kind === "board").at(-1)?.board?.mode, "guide");
    });

    await test("a board at rest floats with no frame and no grip; a table keeps a plain sheet (S-W1, S-X12)", async () => {
      // The person works in the table, then points at the bare board: the board is at rest.
      const jump = async (name: string) => { await page.getByRole("navigation", { name: "Jump to work", exact: true }).getByRole("button", { name: `Jump to ${name}`, exact: true }).click(); await sleep(800); };
      await jump("Sales");
      await page.locator(".pa-surface.is-data td").first().click();
      // Showing all the work moves nothing into focus, so the board stays at rest.
      await page.getByRole("button", { name: "Show all work", exact: true }).click();
      await sleep(800);
      await until("the table is the piece being worked on", async () => (await page.locator(".pa-surface.is-data.is-focus").count()) === 1);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const bare = await page.evaluate(() => {
        for (let y = 40; y < innerHeight - 40; y += 40) for (let x = innerWidth - 40; x > 40; x -= 40) {
          const el = document.elementFromPoint(x, y);
          if (el && el.closest(".pa-board") && !el.closest(".pa-surface, .pa-panel, .pw-engine, .pa-chrome, .pa-summon, .conversation-flow, button")) return { x, y };
        }
        return null;
      });
      assert.ok(bare, "some bare board to point at");
      await page.mouse.move(bare.x, bare.y);
      const board = page.locator(".pa-surface.is-board").first();
      const look = (loc: typeof board) => loc.evaluate((e) => {
        const cs = getComputedStyle(e);
        const grip = e.querySelector(":scope > .pa-resize");
        return { border: cs.borderTopColor, shadow: cs.boxShadow, back: cs.backgroundColor, grip: grip ? Number(getComputedStyle(grip).opacity) : -1 };
      });
      await until("the board's grip is hidden at rest", async () => (await look(board)).grip === 0);
      const rest = await look(board);
      assert.equal(rest.shadow, "none", "no shadow round a board");
      assert.match(rest.border, /rgba\(0, 0, 0, 0\)|transparent/, "no edge drawn round a board");
      const table = await look(page.locator(".pa-surface.is-data").first());
      assert.notEqual(table.back, "rgba(0, 0, 0, 0)", "a table sits on a sheet that can be read");
      const box = (await board.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await until("the grip shows when the board is pointed at", async () => (await look(board)).grip > 0.5);
    });

    await test("a table's outline moves it, and a double-click on its name maximises it and gives it back (S-W4)", async () => {
      const table = page.locator(".pa-surface.is-data").first();
      const before = (await doc()).surfaces.find((x: { kind: string }) => x.kind === "data");
      await table.hover();
      const edge = (await table.locator(":scope > .pa-edge.is-s").boundingBox())!;
      assert.ok(edge && edge.height > 2, "a band along the table's foot");
      // A quarter of the way along: the middle of each side is the table's link dot (S-L1), which drags a link, not the table.
      await page.mouse.move(edge.x + edge.width / 4, edge.y + edge.height / 2);
      await page.mouse.down();
      await page.mouse.move(edge.x + edge.width / 4 + 60, edge.y + edge.height / 2 + 40, { steps: 6 });
      await page.mouse.up();
      await until("the table moved", async () => {
        const now = (await doc()).surfaces.find((x: { kind: string }) => x.kind === "data");
        return now.x !== before.x || now.y !== before.y;
      });
      await table.hover();
      const name = table.locator(".pa-surface-handle .pw-handle-name");
      await name.dblclick();
      await until("the table fills the room", async () => (await page.locator(".pa-surface.is-data.is-max").count()) === 1);
      await sleep(400);
      assert.equal(await page.locator(".pw-handle-input").count(), 0, "a double-click renames nothing");
      // It has all the room under the header, so its name stands there meanwhile.
      await page.locator(".top .pw-handle-name").dblclick();
      await until("the table is given back", async () => (await page.locator(".pa-surface.is-data.is-max").count()) === 0);
      await sleep(400);
      assert.equal(await page.locator(".pw-handle-input").count(), 0, "still nothing renamed");
    });

    await test("an app's window at rest is its work and its name; its controls come when the person is in it", async () => {
      assert.equal((await app.api("POST", `/api/studio/${s}/open`)).status, 200);
      const win = page.locator('.pw-engine[data-work="engine:studio"]');
      await win.waitFor();
      await sleep(1200);
      assert.equal(await page.locator(".pw-engine-context").count(), 0, "no sentence about the app on its window");
      assert.ok(!(await win.innerText()).includes("Saved as you go"), "saving is silent");
      await page.getByRole("navigation", { name: "Jump to work", exact: true }).getByRole("button", { name: "Jump to Music", exact: true }).click();
      await sleep(900);
      // Music is a piece (MD-2): no bar at all, and its handle (its name) shows only while the pointer is on it.
      assert.equal(await win.locator(".pdf-bar, .rail-bar").count(), 0, "no window bar and no tool bar");
      const handle = win.locator(".pw-handle").first();
      const opacity = () => handle.evaluate((e) => Number(getComputedStyle(e).opacity));
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.mouse.move(1380, 60);
      await page.mouse.click(1380, 60);
      await until("the handle has gone", async () => (await opacity()) === 0);
      const box = (await win.boundingBox())!;
      await page.mouse.move(box.x + box.width - 200, box.y + 120);
      await until("the handle is back", async () => (await opacity()) === 1);
      assert.ok((await handle.innerText()).trim().length > 0, "it carries the song's name");
    });

    await test("nothing went wrong in the page", async () => { assert.deepEqual(errors, []); });
    console.log(`\n${passed} ui-panacea-rest tests passed`);
  } finally {
    await browser.close();
    await app.stop();
  }
}
main().catch((err) => { console.error(err); process.exit(1); });
