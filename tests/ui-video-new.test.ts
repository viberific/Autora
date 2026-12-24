/**
 * New means new (docs/PANACEA-SPEC.md S-C3): a chat's video is its own. The video editor used to open on whichever project was touched
 * last anywhere, so New > Video in a fresh chat showed another chat's film, and a clip dropped there was cut into it.
 *
 *   - a chat's first video is a blank one, however it comes: New, a clip dropped on the canvas, Autora's own hand;
 *   - the piece put away and opened again has its own project, also after Autora was restarted;
 *   - New once more starts another, and the earlier ones are in the piece's Projects, but not blank ones nobody used.
 *
 * Needs the editor built (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-video-new.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { groupRow, OPEN_PANEL } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/opencut-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  const until = async <T>(what: string, read: () => Promise<T>, ok: (v: T) => boolean, ms = 45_000): Promise<T> => {
    const end = Date.now() + ms;
    let v = await read();
    while (!ok(v) && Date.now() < end) { await sleep(200); v = await read(); }
    assert.ok(ok(v), `${what}: ${JSON.stringify(v)}`);
    return v;
  };
  /** The project a chat's video window is on, as Autora keeps it. */
  const projectIn = async (s: string): Promise<string | null> => {
    const file = path.join(app.home, "settings", "opencut", "windows.json");
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, { projectId: string | null }>)[s]?.projectId ?? null : null;
  };
  const open = async (title: string): Promise<{ s: string; page: Page }> => {
    const s = await app.newSession(title, "build");
    await app.api("POST", `/api/panacea/${s}/open`);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".pa-board", { timeout: 20_000 });
    return { s, page };
  };
  const newVideo = async (page: Page) => {
    const b = (await page.locator(".pa-board").boundingBox())!;
    // The canvas itself: under the header, over any piece there is.
    await page.mouse.click(b.x + b.width - 60, b.y + b.height - 14, { button: "right" });
    await page.getByRole("menuitem", { name: /^New/ }).hover();
    await page.locator(".pa-board-menu-sub button").filter({ hasText: /^Video/ }).first().click();
    await page.waitForSelector('.pw-engine[data-engine="video"] iframe', { timeout: 20_000 });
  };
  const drop = async (s: string) => {
    const up = await fetch(`${app.base}/api/panacea/${s}/import?name=steps.mp4`, { method: "POST", headers: { "Content-Type": "video/mp4" }, body: fs.readFileSync("tests/fixtures/steps.mp4") });
    assert.match(await up.text(), /on the timeline/);
  };
  /** The timeline in the piece, as it is on the screen. */
  const clips = (page: Page) => page.frameLocator('.pw-engine[data-engine="video"] iframe').locator("[data-element-id]").count();
  try {
    const a = await open("Harbour film");
    await newVideo(a.page);
    const harbour = (await until("the first chat's project", () => projectIn(a.s), (id) => !!id))!;
    await drop(a.s);
    await until("its clip", () => clips(a.page), (n) => n === 1);
    await a.page.close();

    const b = await open("Another film");
    let second = "";
    await test("New > Video in another chat is a blank video, not the one touched last", async () => {
      await newVideo(b.page);
      second = (await until("a project", () => projectIn(b.s), (id) => !!id))!;
      assert.notEqual(second, harbour);
      await sleep(1500);
      assert.equal(await clips(b.page), 0);
    });

    await test("a clip dropped into a fresh chat goes on a video of its own", async () => {
      const c = await open("Dropped");
      await drop(c.s);
      const own = await until("a project", () => projectIn(c.s), (id) => !!id);
      assert.ok(own !== harbour && own !== second, "none of the others' projects");
      await until("its clip", () => clips(c.page), (n) => n === 1);
      await c.page.close();
      assert.equal(await clips(b.page), 0, "the blank one is still blank");
    });

    await test("put away and opened again, the piece has its own project", async () => {
      await drop(b.s);
      await until("a clip", () => clips(b.page), (n) => n === 1);
      await sleep(1500);
      await app.api("POST", `/api/opencut/close?session=${b.s}`);
      await b.page.waitForSelector('.pw-engine[data-engine="video"]', { state: "detached", timeout: 10_000 });
      await app.api("POST", `/api/opencut/open?session=${b.s}`);
      await until("its clip again", () => clips(b.page), (n) => n === 1);
      assert.equal(await projectIn(b.s), second);
    });

    await test("New > Video once more starts another; the earlier ones are in its Projects, blank ones are not", async () => {
      await newVideo(b.page);
      await until("a third project", () => projectIn(b.s), (id) => !!id && id !== second);
      await until("a blank timeline", () => clips(b.page), (n) => n === 0);
      await newVideo(b.page);
      await sleep(2500);
      const { projects } = (await app.api("GET", "/api/opencut/projects")).body as { projects: unknown[] };
      assert.equal(projects.length, 4, "a blank video is not started over by another blank one");
      const box = (await b.page.locator('.pw-engine[data-engine="video"] iframe').boundingBox())!;
      await b.page.mouse.click(box.x + box.width / 2, box.y + box.height - 40, { button: "right" });
      const menu = b.page.locator(".pa-board-menu");
      await (await groupRow(menu, /^Projects$/)).click();
      const names = await menu.locator(OPEN_PANEL).getByRole("menuitem").allInnerTexts();
      const others = names.map((n) => n.trim()).filter((n) => /^Open/.test(n));
      assert.equal(others.length, 3, names.join(" | "));
      // All three were never given a name: each still says which one it is.
      for (const n of others) assert.match(n, /^Open “Untitled video”, .*\d/);
      assert.equal(new Set(others).size, 3, others.join(" | "));
      await (await groupRow(menu, /^File$/)).click();
      const file = (await menu.locator(OPEN_PANEL).getByRole("menuitem").allInnerTexts()).filter((n) => /“/.test(n));
      assert.deepEqual(file, [], "and none of them is left standing in the next group opened");
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
