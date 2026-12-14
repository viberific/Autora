/**
 * The 3D model as a piece on the canvas (docs/PANACEA-SPEC.md S-W1, S-M7; docs/MEDIA-MENUS.md, 3D): on a desktop it has
 * no bar of any kind, not the window's, not the modeller's top bar and not its tool rail, and every tool is in Autora's
 * right-click menu, filled by the modeller (autora-3d/src/embed.ts, Rail.tsx) and drawn by CadWindow. A right-click that
 * drags pans the view and opens nothing. On a phone the same, with a finger held still in place of the right-click.
 *
 * Needs the app and the 3D modeller built (npm run build).
 *
 *   npx tsx tests/ui-cad-menu.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function waitFor(what: string, ok: () => Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await ok().catch(() => false)) return;
    await sleep(200);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/autora-3d/index.html")) { console.log("  skip  the modeller is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const s = await app.newSession("Model", "build");
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".composer", { timeout: 20_000 });
    let sent = false;
    app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
      : !sent && req.tools.includes("cad_shape_add") ? ((sent = true), { tools: [{ name: "cad_shape_add", args: { kind: "box", width: 30, depth: 30, height: 20, name: "Block" } }] })
      : req.tools.length ? { text: "Done." } : { text: "SKIP" };
    await app.turn(s, "make a block", 240_000);
    await waitFor("the modeller's frame", async () => page.frames().some((fr) => fr.url().includes("/autora-3d/")));
    const f = (): Frame => page.frames().find((fr) => fr.url().includes("/autora-3d/"))!;
    await waitFor("the model in the frame", async () => (await f().locator("canvas").count()) > 0, 30_000);
    await sleep(1500);
    const shapes = async () => ((await app.api("GET", `/api/cad/${s}/doc`)).body as { doc: { bodies: unknown[] } }).doc.bodies.length;

    await test("on a desktop the model has no bar: no window bar, no top bar, no tool rail", async () => {
      assert.match(f().url(), /[?&]piece=1/);
      assert.equal(await page.locator('[data-engine="cad"] .pdf-bar').count(), 0, "no window bar");
      assert.equal(await page.locator('[data-engine="cad"].is-windowless').count(), 1, "a windowless piece");
      assert.equal(await f().locator('nav[aria-label="Tools"]').count(), 0, "no tool rail");
      assert.equal(await f().locator('button[aria-label="All tools"]').count(), 0, "no All tools");
      assert.equal(await f().locator("header").count(), 0, "no top bar");
    });

    const box = (await page.locator('[data-engine="cad"] iframe').boundingBox())!;
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

    await test("a right-click that drags pans the view and opens no menu", async () => {
      await page.mouse.move(mid.x, mid.y);
      await page.mouse.down({ button: "right" });
      await page.mouse.move(mid.x + 60, mid.y + 20, { steps: 6 });
      await page.mouse.up({ button: "right" });
      await sleep(400);
      assert.equal(await page.locator(".pa-board-menu").count(), 0);
    });

    await test("a right-click opens the shared menu with the modeller's tools, grouped", async () => {
      await page.mouse.click(mid.x, mid.y, { button: "right" });
      await page.waitForSelector(".pa-board-menu", { timeout: 5000 });
      const menu = page.locator(".pa-board-menu");
      assert.equal(await menu.locator('input[aria-label="Ask Autora"]').count(), 1, "Ask Autora at the top");
      for (const group of ["Build", "View", "File"]) assert.equal(await menu.locator(`.pa-board-menu-main button:has-text("${group}")`).count(), 1, `the ${group} group`);
      assert.equal(await menu.locator('.pa-board-menu-main button:has-text("Combine")').count(), 0, "Combine does not apply with nothing picked");
      assert.ok(await menu.locator('.pa-board-menu-icons button[aria-label^="Shape"]').count() > 0, "Shape among the icons");
    });

    await test("Build -> Shape opens the shapes card in the piece, and a shape picked there is added", async () => {
      await page.locator('.pa-board-menu-main button:has-text("Build")').click();
      await page.locator('.pa-board-menu-sub button:has-text("Shape")').first().click();
      await waitFor("the shapes card", async () => (await f().locator('section[aria-label="Shape options"]').count()) === 1, 5000);
      assert.equal(await page.locator(".pa-board-menu").count(), 0, "the menu closed");
      const before = await shapes();
      await f().locator('section[aria-label="Shape options"] button:has-text("Cylinder")').click();
      await waitFor("the new shape saved", async () => (await shapes()) === before + 1, 10_000);
    });

    await test("File has Undo, and it takes the shape back", async () => {
      const before = await shapes();
      await page.mouse.click(box.x + 40, box.y + box.height - 40, { button: "right" });
      await page.waitForSelector(".pa-board-menu", { timeout: 5000 });
      await page.locator('.pa-board-menu-main button:has-text("File")').click();
      const file = page.locator('.pa-board-menu-sub');
      for (const name of ["Undo", "Redo", "Rename", "Open a file…", "Close"]) assert.equal(await file.locator(`button:has-text("${name}")`).count() > 0, true, `File has ${name}`);
      await file.locator('button:has-text("Undo")').click();
      await waitFor("the undo saved", async () => (await shapes()) === before - 1, 10_000);
    });

    await test("View -> Parts list shows the parts down the left, and hides them again", async () => {
      const open = async () => {
        await page.mouse.click(mid.x, mid.y, { button: "right" });
        await page.waitForSelector(".pa-board-menu", { timeout: 5000 });
        await page.locator('.pa-board-menu-main button:has-text("View")').click();
        await page.locator('.pa-board-menu-sub button:has-text("Parts list")').click();
      };
      const pane = () => f().locator('[aria-label="Parts"], aside').count();
      const was = await pane();
      await open();
      await waitFor("the parts list", async () => (await pane()) > was, 5000);
      await open();
      await waitFor("the parts list hidden", async () => (await pane()) === was, 5000);
    });

    /* A phone: the same piece, no bars there either, and a finger held still on the model opens the menu (S-M1). */
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const pp = await phone.newPage();
    await pp.goto(`${app.base}/?session=${s}`);
    await waitFor("the modeller's frame on the phone", async () => pp.frames().some((fr) => fr.url().includes("/autora-3d/")), 30_000);
    const pf = (): Frame => pp.frames().find((fr) => fr.url().includes("/autora-3d/"))!;
    await waitFor("the model on the phone", async () => (await pf().locator("canvas").count()) > 0, 30_000);
    await sleep(1500);

    await test("on a phone the model has no bar either: no window bar, no top bar, no tool rail along the bottom", async () => {
      assert.match(pf().url(), /[?&]piece=1/);
      assert.match(pf().url(), /[?&]phone=1/);
      assert.equal(await pp.locator(".pdf-bar").count(), 0, "no window bar");
      assert.equal(await pf().locator('nav[aria-label="Tools"]').count(), 0, "no tool rail");
      assert.equal(await pf().locator("header").count(), 0, "no top bar");
    });

    await test("on a phone a finger held still on the model opens the menu; a quick tap does not", async () => {
      const r = (await pp.locator('iframe[src*="/autora-3d/"]').boundingBox())!;
      const at = { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 3) };
      const cdp = await phone.newCDPSession(pp);
      const touch = (type: "touchStart" | "touchEnd") => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: at.x, y: at.y }] });
      await touch("touchStart"); await sleep(120); await touch("touchEnd");
      await sleep(900);
      assert.equal(await pp.locator(".pa-board-menu").count(), 0, "a tap opens nothing");
      await touch("touchStart"); await sleep(900); await touch("touchEnd");
      await pp.waitForSelector(".pa-board-menu", { timeout: 5000 });
      for (const group of ["Build", "File"]) assert.equal(await pp.locator(`.pa-board-menu-main button:has-text("${group}")`).count(), 1, `the ${group} group`);
      assert.equal(await pp.locator('.pa-board-menu-main button:has-text("View")').count(), 0, "no parts list on a phone");
      const sheet = await pp.locator(".conversation-flow.is-sheet").boundingBox();
      const menu = (await pp.locator(".pa-board-menu-list").first().boundingBox())!;
      if (sheet && sheet.y > 160) assert.ok(menu.y + menu.height <= sheet.y, `the menu (to ${Math.round(menu.y + menu.height)}) stays above the chat sheet (at ${Math.round(sheet.y)})`);
      const build = pp.locator('.pa-board-menu-main button:has-text("Build")');
      if ((await build.getAttribute("aria-expanded")) !== "true") await build.click();
      const sub = (await pp.locator(".pa-board-menu-sub").boundingBox())!;
      if (sheet && sheet.y > 160) assert.ok(sub.y + sub.height <= sheet.y, "and so does the group it opens");
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed, 0 failed`);
}

void main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
