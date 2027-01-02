/**
 * New on the canvas is a new one (docs/PANACEA-SPEC.md, S-C3a), with the piece there already open in front of the person:
 *
 *   - New > Music over a song shows the empty song, says where the old one is, and Open a file… has it;
 *   - New > Image over a picture somebody worked on shows a blank one in the editor itself, not only on the server;
 *   - a piece renamed on one device is called that on another.
 *
 * Needs a build (npm run build); skips without a browser, and the parts whose editor is not built.
 *
 *   npx tsx tests/ui-piece-new.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  const until = async (what: string, ok: () => Promise<boolean>, ms = 30_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await ok()) return; await sleep(150); }
    assert.fail(what);
  };
  const show = async (s: string): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".pa-board", { timeout: 20_000 });
    return page;
  };
  const chat = async (title: string) => {
    const s = await app.newSession(title, "build");
    await app.api("POST", `/api/panacea/${s}/open`);
    return s;
  };
  const start = async (page: Page, what: RegExp) => {
    const b = (await page.locator(".pa-board").boundingBox())!;
    // The canvas itself: under the header, clear of any piece there is.
    await page.mouse.click(b.x + b.width - 60, b.y + b.height - 14, { button: "right" });
    await page.getByRole("menuitem", { name: /^New/ }).hover();
    await page.locator(".pa-board-menu-sub button").filter({ hasText: what }).first().click();
  };
  try {
    const s = await chat("Harbour songs");
    const page = await show(s);
    await test("New > Music over a song is an empty song, and it says where the old one is", async () => {
      await start(page, /^Music/);
      await page.locator(".st-start", { hasText: "Beat" }).click();
      await page.waitForSelector(".st-row");
      await until("the song is kept", async () => (await app.api("GET", `/api/studio/${s}/doc`)).body.doc.tracks.length === 1);
      await start(page, /^Music/);
      await until("the starters again", async () => (await page.locator(".st-start").count()) === 4);
      await page.getByText(/is in Artifacts as “Untitled song”/).waitFor({ timeout: 5000 });
      await sleep(1500); // longer than the window's pause before it saves: nothing it had puts the old song back
      assert.equal((await app.api("GET", `/api/studio/${s}/doc`)).body.doc.tracks.length, 0);
    });
    await test("the old song opens again from Open a file…", async () => {
      const b = (await page.locator(".pa-board").boundingBox())!;
      await page.mouse.click(b.x + b.width - 60, b.y + b.height - 14, { button: "right" });
      await page.getByRole("menuitem", { name: /^Open a file/ }).click();
      await page.getByRole("radio", { name: /Untitled song\.song\.json/ }).click();
      await page.locator(".lib-foot .btn.primary").click();
      const yes = page.getByRole("button", { name: "Replace work" });
      await yes.waitFor({ timeout: 10_000 });
      await yes.click();
      await page.waitForSelector(".st-row", { timeout: 10_000 });
    });
    await page.close();

    if ((await app.api("GET", `/api/photo/${s}`)).status === 503) console.log("  skip  Images is not built");
    else await test("New > Image over a picture somebody worked on is a blank one in the editor too", async () => {
      const p = await chat("Harbour pictures");
      const at = await show(p);
      await start(at, /^Image/);
      await at.waitForSelector('.pw-engine[data-engine="photo"] iframe', { timeout: 20_000 });
      app.script.push({ tools: [{ name: "photo_edit", args: { commands: [{ id: "layer.new.layer", params: { name: "Glow" } }] } }] }, { text: "Done." });
      await app.turn(p, "touch up this photo: add a layer for a glow");
      const layers = async () => (await app.api("GET", `/api/photo/${p}`)).body.layers as number;
      assert.equal(await layers(), 2);
      await sleep(4000); // the editor takes the agent's picture
      await start(at, /^Image/);
      await until("one layer", async () => (await layers()) === 1);
      await sleep(6000); // longer than the editor waits before it hands its picture over: it has the blank one, not the old
      assert.equal(await layers(), 1);
      await at.close();
    });

    if ((await app.api("GET", `/api/cad/${s}`)).status === 503) console.log("  skip  3D is not built");
    else await test("a piece renamed on one device is called that on another", async () => {
      const c = await chat("Harbour models");
      const one = await show(c), two = await show(c);
      await start(one, /^3D model/);
      const handle = (p: Page) => p.locator('.pw-handle, .pw-bar-name').filter({ hasText: /Lighthouse/ });
      await one.waitForSelector('.pw-engine[data-engine="cad"] iframe', { timeout: 20_000 });
      await one.locator('.pw-engine[data-engine="cad"] .pw-handle-name').first().click();
      // The 3D editor is starting: on a loaded machine with no graphics card that alone kept the page busy for 5 seconds (measured 2026-12-31).
      await one.locator(".pw-handle-input").waitFor({ timeout: 20_000 }); // everything in it is picked
      await one.keyboard.type("Lighthouse");
      await one.keyboard.press("Enter");
      await handle(one).first().waitFor({ state: "attached", timeout: 20_000 });
      await handle(two).first().waitFor({ state: "attached", timeout: 20_000 });
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
