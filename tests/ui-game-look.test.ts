/**
 * The game window's pages as the person sees them, in a real browser with the real editor: the rules can be read in the light theme,
 * a tool asked for from the rules opens on the scene, the scene opens with the whole of the game's screen in view, its view in 3D
 * draws, and what the piece's own handle and menu say or hold is not in the editor a second time.
 *
 * Needs the editor built (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-game-look.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
async function waitFor(what: string, ok: () => Promise<boolean>, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await ok().catch(() => false)) return;
  throw new Error(`timed out waiting for ${what}`);
}

const catalog = JSON.parse(fs.readFileSync("server/game-catalog.json", "utf8"));
const ask = (page: Page, id: string) =>
  page.evaluate((id) => document.querySelector<HTMLIFrameElement>(".game-window iframe")!.contentWindow!.postMessage({ autoraGameCmd: "run", id }, location.origin), id);
/** How much of the game's screen is in view: 1 is as wide or as high as the piece. */
const inView = (f: Frame) => f.evaluate(() => {
  const w = window as any;
  const scene = w.__autoraEditor.rail.activeTab().editorRef.editor;
  const zoom = scene.state.instancesEditorSettings.zoomFactor;
  return { zoom, across: (w.__autoraEditor.project.getGameResolutionWidth() * zoom) / innerWidth, down: (w.__autoraEditor.project.getGameResolutionHeight() * zoom) / innerHeight };
});

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/gdevelop-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  try {
    await app.api("PATCH", "/api/settings", { appearance: { mode: "light" } });
    const s = await app.newSession("A game to look at", "build");
    await app.api("POST", `/api/game/${s}/open`, {});
    const { project } = (await app.api("GET", `/api/game/${s}/project`)).body;
    const hello = JSON.parse(JSON.stringify(catalog.templates.objects["TextObject::Text"]));
    hello.name = "Hello";
    project.layouts[0].objects.push(hello);
    const step = (value: string, parameters: string[]) => ({ type: { value }, parameters, subInstructions: [] });
    project.layouts[0].events.push({ type: "BuiltinCommonInstructions::Standard", conditions: [step("KeyFromTextPressed", ["", '"Right"'])], actions: [step("SetX", ["Hello", "+", "5"])] });
    assert.equal((await app.api("PUT", `/api/game/${s}/project`, { project })).status, 200);

    const open = async (phone: boolean, aside = false) => {
      const context = await browser.newContext(phone ? { viewport: aside ? { width: 844, height: 390 } : { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1500, height: 950 } });
      const page = await context.newPage();
      // What the test runner's build wraps named functions in.
      await page.addInitScript("globalThis.__name = globalThis.__name || ((f) => f)");
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      await page.goto(`${app.base}/?session=${s}`);
      let frame: Frame | undefined;
      await waitFor("the scene", async () => {
        frame = page.frames().find((f) => f.url().includes("/gdevelop-editor/"));
        return !!frame && await frame.evaluate(() => !!(window as any).__autoraEditor?.rail?.activeTab()?.editorRef?.editor?.editorDisplay);
      }, 60_000);
      return { context, page, frame: frame!, errors, words: () => frame!.evaluate(() => document.body.innerText) };
    };

    const { context, page, frame, words, errors } = await open(false);

    await test("a scene opens with the whole of the game's screen in view, and the person's own zoom is kept", async () => {
      await waitFor("the scene to fit", async () => { const v = await inView(frame); return v.across <= 0.96 && v.down <= 0.96 && Math.max(v.across, v.down) > 0.9; });
      await ask(page, "zoomIn");
      await sleep(400);
      const own = (await inView(frame)).zoom;
      await page.setViewportSize({ width: 1300, height: 900 });
      await sleep(1500);
      assert.equal((await inView(frame)).zoom, own, "a zoom the person chose stays when the window changes");
    });

    await test("the words of a rule can be read in the light theme", async () => {
      await ask(page, "rules");
      await waitFor("the rule", async () => /key is pressed/.test(await words()));
      const low = await frame.evaluate(() => {
        // The ground of a word is the nearest one painted behind it.
        const nums = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
        const out: string[] = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const el = n.parentElement!;
          if (!/key is pressed|Change the X position|Add condition|Add action|Add a new rule/.test(el.textContent ?? "") || !el.getClientRects().length || !n.textContent!.trim()) continue;
          const ink = nums(getComputedStyle(el).color);
          let ground = [255, 255, 255];
          for (let e: Element | null = el; e; e = e.parentElement) { const b = nums(getComputedStyle(e).backgroundColor); if (b.length === 3 || b[3] > 0.9) { ground = b; break; } }
          const [a, b] = [ink, ground].map(([r, g, bl]) => [r, g, bl].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))).map(([r, g, bl]) => 0.2126 * r + 0.7152 * g + 0.0722 * bl);
          const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          if (contrast < 3) out.push(`"${n.textContent!.trim().slice(0, 30)}" ${ink} on ${ground}: ${contrast.toFixed(1)}`);
        }
        return out;
      });
      assert.deepEqual(low, []);
      assert.doesNotMatch(await words(), /\bevents?\b/i, "a page of rules speaks of rules");
    });

    await test("a tool asked for from the rules opens on the scene", async () => {
      await ask(page, "objects");
      await waitFor("the list of objects on the scene", async () => /Scene Objects/.test(await words()) && /Hello/.test(await words()), 8_000);
      await ask(page, "objects");
    });

    await test("a switch to 3D made just after a zoom stays, and so does the switch back", async () => {
      const mode = () => frame.evaluate(() => (window as any).__autoraEditor.rail.activeTab().editorRef.editor.state.instancesEditorSettings.gameEditorMode);
      for (const want of ["embedded-game", "instances-editor"]) {
        await ask(page, "zoomIn");
        await ask(page, "mode");
        await waitFor(`the scene in ${want}`, async () => (await mode()) === want, 5_000);
        // The editor reports a zoom a second after it: that report used to bring back how the scene was before the switch.
        await sleep(1_400);
        assert.equal(await mode(), want, "the switch was lost to the zoom before it");
      }
    });

    await test("the scene in 3D is drawn, with all of the scene's room", async () => {
      await ask(page, "mode");
      const view = async () => frame.childFrames().find((f) => /preview/.test(f.url()));
      await waitFor("the view in 3D", async () => !!(await view()) && await (await view())!.evaluate(() => !!document.querySelector(".InGameEditor-Toolbar-Container")), 60_000);
      assert.deepEqual(errors.filter((e) => /not defined|Uncaught/.test(e)), [], "it stopped at its first picture: React is not defined");
      const top = await frame.evaluate(() => Math.max(...[...document.querySelectorAll("iframe")].filter((f) => f.getBoundingClientRect().height > 100).map((f) => f.getBoundingClientRect().top)));
      assert.equal(top, 0, "no empty strip above it");
      await ask(page, "mode");
    });

    await test("what the piece's menu holds is not in the editor a second time, and saving is not announced", async () => {
      await page.locator('iframe[src*="gdevelop-editor"]').focus();
      await waitFor("the piece's menu", async () => { if (!(await page.locator(".pa-board-menu").count())) await frame.locator("body").press("Shift+F10"); await sleep(300); return (await page.locator(".pa-board-menu").count()) > 0; });
      await (await groupRow(page, /^Game$/)).click();
      const names = await page.getByRole("menu", { name: "Game" }).locator("[role^=menuitem]").allInnerTexts();
      for (const want of ["Pictures & sounds", "Game settings", "Preferences"]) assert.ok(names.some((n) => n.startsWith(want)), `${want} in ${names.join(", ")}`);
      await page.getByRole("menu", { name: "Game" }).getByRole("menuitem", { name: "Preferences" }).click();
      await waitFor("the preferences", async () => /Playing it/.test(await words()));
      assert.doesNotMatch(await words(), /Updates|UI Theme|GDevelop language|Help translate|crash reports/, "only what does something here");
      await frame.getByRole("button", { name: "Close" }).last().click();
      await ask(page, "project");
      await waitFor("the game's parts", async () => /Shared rules/.test(await words()));
      assert.doesNotMatch(await words(), /\bevents?\b|Resources|External/i, "the engine's names for the game's parts are not the person's");
      assert.equal(await frame.locator("#main-menu-button, [id^=main-menu]").count(), 0);
      assert.doesNotMatch(await words(), /\bFile\b[\s\S]{0,40}\bView\b[\s\S]{0,40}\bHelp\b/, "no File, View and Help of its own");
      await ask(page, "project");
      await frame.evaluate(() => { const w = window as any; w.said = []; new MutationObserver(() => { const t = document.querySelector(".MuiSnackbar-root")?.textContent; if (t) w.said.push(t); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
      const rev = (await app.api("GET", `/api/game/${s}/project`)).body.rev;
      await ask(page, "newScene");
      await waitFor("the new scene to be kept", async () => (await app.api("GET", `/api/game/${s}/project`)).body.rev > rev);
      assert.deepEqual(await frame.evaluate(() => (window as any).said), [], "S-W5: saving is silent");
    });
    await context.close();

    await test("on a phone too: the whole of the game's screen, and a tool asked for from the rules", async () => {
      const phone = await open(true);
      await waitFor("the scene to fit", async () => { const v = await inView(phone.frame); return v.across <= 0.96 && v.across > 0.9; });
      assert.doesNotMatch(await phone.words(), /Shared rules/, "S-A1: a game of two scenes opens as its first scene, not with its drawer over it");
      await ask(phone.page, "rules");
      await waitFor("the rule", async () => /key is pressed/.test(await phone.words()));
      await ask(phone.page, "objects");
      await waitFor("the drawer with the objects", async () => /Scene Objects/.test(await phone.words()), 8_000);
      const above = () => phone.frame.evaluate(() => {
        const scene = document.querySelector("#instances-editor-canvas canvas")!.getBoundingClientRect(), sheet = document.querySelector("#swipeable-drawer-container")!.getBoundingClientRect();
        const w = window as any, zoom = w.__autoraEditor.rail.activeTab().editorRef.editor.state.instancesEditorSettings.zoomFactor;
        return { bottom: scene.bottom, sheet: sheet.top, high: (w.__autoraEditor.project.getGameResolutionHeight() * zoom) / scene.height };
      });
      await waitFor("the scene, whole, above the drawer", async () => { const r = await above(); return Math.abs(r.bottom - r.sheet) <= 2 && r.high <= 0.96; }, 8_000);
      await phone.context.close();
    });

    await test("on a phone turned on its side a panel stands beside the scene, which stays whole in the room that is left", async () => {
      const phone = await open(true, true);
      const room = () => phone.frame.evaluate(() => {
        const scene = document.querySelector("#instances-editor-canvas")!.getBoundingClientRect(), panel = document.querySelector("#swipeable-drawer-container")!.getBoundingClientRect();
        const w = window as any, zoom = w.__autoraEditor.rail.activeTab().editorRef.editor.state.instancesEditorSettings.zoomFactor;
        return { scene: { right: scene.right, width: scene.width }, panel: { left: panel.left, top: panel.top, width: panel.width, height: panel.height }, down: (w.__autoraEditor.project.getGameResolutionHeight() * zoom) / innerHeight, across: (w.__autoraEditor.project.getGameResolutionWidth() * zoom) / scene.width, high: innerHeight, wide: innerWidth };
      });
      await waitFor("the scene to fit", async () => { const v = await inView(phone.frame); return v.across <= 0.96 && v.down <= 0.96 && Math.max(v.across, v.down) > 0.9; });
      await ask(phone.page, "objects");
      await waitFor("the objects", async () => /Scene Objects/.test(await phone.words()), 8_000);
      await waitFor("the scene to fit beside them", async () => { const r = await room(); return r.across <= 0.96 && r.down <= 0.96 && Math.max(r.across, r.down) > 0.85; }, 5_000).catch(() => undefined);
      const r = await room();
      assert.ok(r.panel.top <= 1 && r.panel.height >= r.high - 1, `the panel has the whole height: ${JSON.stringify(r)}`);
      assert.ok(r.panel.width >= 240 && r.panel.width < r.wide / 2, `and less than half of the width: ${JSON.stringify(r)}`);
      assert.ok(Math.abs(r.scene.right - r.panel.left) <= 1, `beside the scene, not over it: ${JSON.stringify(r)}`);
      assert.ok(r.across <= 0.96 && r.down <= 0.96, `the game's screen is whole in what is left: ${JSON.stringify(r)}`);
      const cross = phone.frame.getByRole("button", { name: "Close the panel" });
      await cross.tap();
      await waitFor("the scene to have the room again", async () => { const now = await room(); return now.scene.width >= now.wide - 1; }, 5_000);
      // The dialogs fit the little height there is: what one is for is in view as it opens.
      await ask(phone.page, "export");
      const make = phone.frame.getByRole("button", { name: "Make the .zip" });
      await make.waitFor({ timeout: 10_000 });
      const box = await make.evaluate((b) => { const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, hit: b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)), high: innerHeight }; });
      assert.ok(box.hit && box.bottom <= box.high, `the button that makes it is in view: ${JSON.stringify(box)}`);
      await phone.context.close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
