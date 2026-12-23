/**
 * What a person changes in a video, a model, a picture or a song is kept when they go to another chat the moment after, or put the page
 * away; and what the agent did to a video is on the server when it says so (src/lib/leaving.ts, S-W5). Each editor holds a change for a
 * short pause, so a drag is one save, and the window that would have carried it is gone by then.
 *
 * Needs the app and the editors built (npm run build); what is not built is skipped.
 *
 *   npx tsx tests/ui-kept.test.ts [video|cad|photo|studio|canvas]
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { until } from "./office-piece";
import { groupRow } from "./ui-menu-groups";

const only = process.argv.slice(2);
const built: Record<string, string> = { video: "dist/opencut-editor/index.html", cad: "dist/autora-3d/index.html", photo: "dist/photo/web/index.html", studio: "dist/index.html", canvas: "dist/index.html" };
if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html")) { console.log("  skip  no browser here, or the app is not built"); process.exit(0); }

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  const wanted = (kind: string) => {
    if (only.length && !only.includes(kind)) return false;
    if (!fs.existsSync(built[kind]!)) { console.log(`  skip  ${kind} is not built`); return false; }
    return true;
  };
  /** A chat with its page open, and another one beside it to go to. */
  const chat = async (kind: string) => {
    const s = await app.newSession(`Kept ${kind}`, "build"), other = await app.newSession(`Beside ${kind}`, "build");
    await app.api("POST", `/api/panacea/${s}/open`);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${app.base}/?session=${s}`);
    const there = page.locator(".rail-recent-row:visible", { hasText: `Beside ${kind}` }).first();
    await there.waitFor({ timeout: 20_000 });
    return { s, page, go: async () => { await there.evaluate((b) => (b as HTMLElement).click()); await until("the other chat", async () => page.url().includes(other), 4_000); } };
  };
  const tell = (page: Page, frame: string, msg: Record<string, unknown>) =>
    page.evaluate(([src, m]) => document.querySelector<HTMLIFrameElement>(`iframe[src*="${src}"]`)!.contentWindow!.postMessage(m, "*"), [frame, msg] as const);

  try {
    if (wanted("video")) {
      const { s, page, go } = await chat("video");
      const clips = async (): Promise<number> => {
        const all = await (await fetch(`${app.base}/api/opencut/kv`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ op: "all", ns: "video-editor-projects/projects" }) })).json() as { value: unknown[] };
        return (JSON.stringify(all.value).match(/"startTime"/g) ?? []).length;
      };
      await test("Video: what the agent put on the timeline is on the server when it says it is done", async () => {
        const steps = [{ name: "video_open", args: { new: "Kept" } }, { name: "video_edit", args: { action: "add_text", text: "Hello", start: 0, duration: 2 } }];
        let n = 0, then = -1;
        app.decide = (req) => {
          if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
          return n < steps.length && req.tools.includes(steps[n]!.name) ? { tools: [steps[n++]!] } : { text: "Done." };
        };
        const events = await app.turn(s, "a title", 120_000);
        then = await clips();
        app.decide = null;
        assert.deepEqual(events.filter((e) => e.kind === "tool.error").map((e) => e.payload.error), []);
        assert.equal(then, 1);
      });
      await test("Video: a clip copied the moment before going to another chat is kept", async () => {
        await tell(page, "opencut-editor", { type: "autora:opencut:tool", id: "selectall" });
        await sleep(1500);
        await tell(page, "opencut-editor", { type: "autora:opencut:tool", id: "duplicate" });
        await sleep(100);
        await go();
        await until("the second clip", async () => (await clips()) === 2, 1_500);
      });
      await page.close();
    }

    if (wanted("cad")) {
      const { s, page, go } = await chat("cad");
      const bodies = async () => ((await app.api("GET", `/api/cad/${s}/doc`)).body.doc?.bodies ?? []).length as number;
      await test("3D: a shape copied the moment before going to another chat is kept", async () => {
        let n = 0;
        app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : !n++ ? { tools: [{ name: "cad_batch", args: { commands: [{ tool: "shape_add", args: { kind: "box", width: 80, depth: 80, height: 80, name: "Block" } }] } }] } : { text: "Done." });
        await app.turn(s, "a block", 120_000);
        app.decide = null;
        const frame = page.locator('iframe[src*="autora-3d"]');
        await frame.waitFor({ timeout: 20_000 });
        await sleep(3000);
        const at = (await frame.boundingBox())!;
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        await sleep(600);
        assert.equal(await bodies(), 1);
        await page.keyboard.press("Control+d");
        await go();
        await until("the second shape", async () => (await bodies()) === 2, 1_500);
      });
      await page.close();
    }

    if (wanted("photo")) {
      const { s, page, go } = await chat("photo");
      await test("Images: a layer made the moment before going to another chat is kept", async () => {
        await app.api("POST", `/api/photo/${s}/open`);
        await page.waitForSelector('iframe[src*="autora-photo"]', { timeout: 20_000 });
        const rev = async () => Number((await app.api("GET", `/api/photo/${s}`)).body.rev ?? 0);
        const layers = async () => Number((await app.api("GET", `/api/photo/${s}`)).body.layers ?? 0);
        await sleep(6000);
        const had = await layers(), was = await rev();
        await tell(page, "autora-photo", { autoraPhoto: "run", id: "c:layer.new.layer" });
        await sleep(250);
        assert.equal(await rev(), was, "still in the editor's hands");
        await go();
        await until("the new layer", async () => (await layers()) === had + 1, 1_500);
      });
      await page.close();
    }

    for (const [kind, url] of [["studio", "studio"], ["canvas", "panacea"]] as const) {
      if (!wanted(kind)) continue;
      const { s, page } = await chat(kind);
      await test(`${kind === "studio" ? "Music" : "The canvas"}: what was changed the moment before the page is put away is kept, without waiting`, async () => {
        const doc = async () => JSON.stringify((await app.api("GET", `/api/${url}/${s}/doc`)).body.doc);
        if (kind === "studio") { await app.api("POST", `/api/studio/${s}/open`); await page.waitForSelector(".st-window"); }
        else await page.waitForSelector(".pa-board");
        await sleep(1500);
        const before = await doc();
        if (kind === "studio") {
          await page.locator(".st-window .st-transport").first().click({ button: "right", position: { x: 4, y: 4 } });
          await (await groupRow(page.locator(".pa-board-menu"), "Song")).click();
          await page.locator('input[aria-label^="Tempo"]').fill("97");
        } else {
          await page.evaluate(() => {
            const data = new DataTransfer();
            data.setData("text/plain", "Town\tBoats\nAmble\t12\nBlyth\t7");
            document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
          });
          await page.waitForSelector(".pa-surface.is-data");
        }
        await sleep(20);
        await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
        await until("the change on the server", async () => (await doc()) !== before, 1_000);
      });
      await page.close();
    }
    console.log(`\n${passed} passed`);
  } finally {
    await browser.close();
    await app.stop();
  }
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
