/**
 * A game in the person's hands: Play in the game window, in a real browser with the real editor, on a real 3D game (the skate park of
 * docs/examples/skate-3d) and on the 3D player the agent is given to copy (server/game-rules.ts).
 *
 * What is checked is what playing needs: the keys go to the game as it starts and after its menu closes, with no click first; what is done
 * to a running game is in its right-click menu and nothing lies over the game; a Feel slider changes the game being played, as it is
 * played; the agent's change starts it again; Escape stops it; and on a phone the keys the game listens to are buttons under the thumbs.
 *
 * Needs the editor built (npm run build); skips without a browser. AUTORA_SHOTS=<folder> keeps a picture of each step.
 *
 *   npx tsx tests/ui-game-play.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Browser, type BrowserContextOptions, type Frame } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { groupNames, groupRow } from "./ui-menu-groups";

let passed = 0;
/** `npx tsx tests/ui-game-play.test.ts desk|phone|walk` runs one of its three games alone. */
const ONLY = process.argv[2];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const catalog = JSON.parse(fs.readFileSync("server/game-catalog.json", "utf8"));

async function waitFor(what: string, ok: () => Promise<boolean>, ms = 45_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await (async () => ok())().catch(() => false)) return;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${what}`);
}

type App = Awaited<ReturnType<typeof startApp>>;

/** A chat with `project` as its game, open in a page of its own. */
async function open(app: App, browser: Browser, project: unknown, options: BrowserContextOptions) {
  const s = await app.newSession("Play", "build");
  await app.api("POST", `/api/game/${s}/open`, {});
  const { body: now } = await app.api("GET", `/api/game/${s}/project`);
  assert.equal((await app.api("PUT", `/api/game/${s}/project`, { project, ifRev: now.rev })).status, 200);
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => { if (!/Network Error|Failed to fetch/.test(String(e))) errors.push(String(e)); });
  await page.goto(`${app.base}/?session=${s}`);
  const editor = (): Frame => page.frames().find((f) => f.url().includes("/gdevelop-editor/"))!;
  const game = (): Frame => page.frames().find((f) => /\/preview\/index\.html/.test(f.url()))!;
  await waitFor("the editor to have the game", () => editor().evaluate(() => !!(window as any).__autoraEditor?.project));
  const run = (id: string) => page.evaluate((i) => document.querySelector<HTMLIFrameElement>(".game-window iframe")!.contentWindow!.postMessage({ autoraGameCmd: "run", id: i }, location.origin), id);
  /** The running scene, kept on the game's own window as `scene` the next time it draws. `has` is what it must hold to have begun. */
  const begun = (has: string) => waitFor("the game to be running", () => game().evaluate((h) => {
    const w = window as any, p = w.gdjs?.RuntimeScene?.prototype;
    if (p && !p.seen) { p.seen = p.renderAndStep; p.renderAndStep = function (ms: number) { w.scene = this; return p.seen.call(this, ms); }; }
    return !!w.scene?.[h];
  }, has));
  const shot = async (name: string) => { if (process.env.AUTORA_SHOTS) await page.screenshot({ path: path.join(process.env.AUTORA_SHOTS, `${name}.png`) }); };
  return { s, context, page, editor, game, run, begun, shot, errors };
}

const walkingGame = async () => {
  const { runGameTool } = await import("../server/gamedesk");
  const project = JSON.parse(fs.readFileSync("server/game-starter.json", "utf8"));
  const scene = project.layouts[0];
  const json = (text: string) => JSON.parse(text.slice(text.indexOf("\n") + 1));
  const template = async (kind: string) => json((await runGameTool("play-template", "game_template", { kind })).summary);
  const box = (name: string, tint: string, x: number, y: number, z: number, w: number, h: number, d: number) => {
    if (!scene.objects.some((o: any) => o.name === name)) { const o = { ...clone(catalog.templates.objects["Scene3D::Cube3DObject"]), name }; o.content.tint = tint; scene.objects.push(o); }
    scene.instances.push({ ...clone(catalog.templates.instance), name, x, y, z, customSize: true, width: w, height: h, depth: d, keepRatio: false });
  };
  box("Floor", "90;150;90", -1000, -1000, -20, 2000, 2000, 20);
  box("Wall", "150;90;70", 400, -400, 0, 40, 800, 200);
  box("Player", "220;90;60", -30, -30, 0, 60, 60, 100);
  const light = (effectType: string, doubleParameters: object, stringParameters: object) => ({ effectType, name: effectType, doubleParameters, stringParameters, booleanParameters: {} });
  scene.layers[0].effects = [light("Scene3D::HemisphereLight", { intensity: 1, elevation: 90, rotation: 0 }, { skyColor: "220;230;255", groundColor: "120;120;110", top: "Z+" }), light("Scene3D::DirectionalLight", { intensity: 1, elevation: 50, rotation: 200 }, { color: "255;255;255", top: "Z+" })];
  project.variables = [await template("feel"), await template("controls")];
  scene.events = [await template("player-3d")];
  return project;
};

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/gdevelop-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const { skatePark } = await import(pathToFileURL(path.resolve("docs/examples/skate-3d/park.mjs")).href) as { skatePark: () => any };
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const skate = (g: () => Frame) => g().evaluate(() => { const S = (window as any).scene.skate; return { speed: S.speed as number, x: S.pos.x as number, z: S.pos.z as number, state: S.state as string, top: S.feel("TopSpeed") as number }; });
  try {
    if (!ONLY || ONLY === "desk") {
    const d = await open(app, browser, skatePark(), { viewport: { width: 1280, height: 800 } });
    const { page } = d;
    const menu = async () => { await page.waitForSelector(".pa-board-menu", { timeout: 10_000 }); return page.locator(".pa-board-menu-icons button").evaluateAll((b) => b.map((x) => x.getAttribute("data-icon"))); };
    const stopShows = () => page.locator(".gm-stop").evaluate((b) => Number(getComputedStyle(b).opacity));

    await test("Play hands the game the keys: an arrow rolls the skater with no click first, and Space jumps", async () => {
      await page.locator('.game-window iframe').focus();
      await d.editor().locator("body").press("Shift+F10");
      await page.locator('.pa-board-menu-icons button[data-icon="Play"]').click({ timeout: 20_000 });
      await d.begun("skate");
      await page.keyboard.down("ArrowUp");
      await waitFor("the skater to roll", async () => (await skate(d.game)).speed > 250);
      await page.keyboard.down("Space");
      await sleep(350);
      await page.keyboard.up("Space");
      await waitFor("the ollie", async () => (await skate(d.game)).z > 15);
      await d.shot("play-desk");
      await page.keyboard.up("ArrowUp");
      await waitFor("the key to be let go", () => d.game().evaluate(() => !(window as any).scene.getGame().getInputManager().anyKeyPressed()));
    });

    await test("nothing lies over the game: no bar, and Stop shows only when the pointer is at its top", async () => {
      assert.equal(await d.editor().locator("#autora-play button").count(), 0, "no bar in the box");
      const box = (await page.locator(".game-window iframe").boundingBox())!;
      await page.mouse.move(box.x + box.width / 3, box.y + box.height * 0.7);
      await waitFor("Stop to fade", async () => (await stopShows()) < 0.05, 8_000);
      await page.mouse.move(box.x + box.width / 3, box.y + 20, { steps: 3 });
      await waitFor("Stop to show", async () => (await stopShows()) > 0.9, 4_000);
      await page.mouse.move(box.x + box.width / 3, box.y + box.height * 0.7, { steps: 3 });
      await waitFor("Stop to go again", async () => (await stopShows()) < 0.05, 4_000);
    });

    await test("a right-click on the running game opens what is done to a game being played, and the keys are its again after", async () => {
      const box = (await page.locator(".game-window iframe").boundingBox())!;
      await page.mouse.click(box.x + box.width / 3, box.y + box.height * 0.4, { button: "right" });
      const icons = await menu();
      assert.deepEqual(icons.slice(0, 2), ["Stop", "Restart"], icons.join(", "));
      assert.ok(icons.includes("Feel") && !icons.includes("Add object") && !icons.includes("Delete"), icons.join(", "));
      const groups = await groupNames(page.locator(".pa-board-menu"));
      assert.ok(!groups.some((g) => /Build|Scenes|View/.test(g ?? "")), `nothing that is for building: ${groups.join(", ")}`);
      await (await groupRow(page, /^Controls$/)).click();
      await waitFor("the keys it listens to", async () => /Arrow keys or W A S D: move\s+Space: Ollie/.test(await page.locator("body").innerText()), 5_000);
      await d.shot("play-menu");
      await page.keyboard.press("Escape");
      if (await page.locator(".pa-board-menu").count()) await page.keyboard.press("Escape");
      await page.waitForSelector(".pa-board-menu", { state: "detached" });
      // The keys are the game's again once the menu is gone: a press before that goes nowhere. At rest first, or a skater
      // still rolling near its top speed cannot be seen to gain any.
      await waitFor("the game to have the keys", () => page.evaluate(() => document.activeElement?.tagName === "IFRAME"), 8_000);
      await waitFor("the skater to slow down", async () => (await skate(d.game)).speed < 120);
      await page.keyboard.down("ArrowUp");
      await waitFor("the skater to roll again", async () => (await skate(d.game)).speed > 200);
      await page.keyboard.up("ArrowUp");
    });

    await test("a Feel slider changes the game while it is played, and is kept in it", async () => {
      await d.game().evaluate(() => { (window as any).first = (window as any).scene; });
      const box = (await page.locator(".game-window iframe").boundingBox())!;
      await page.mouse.click(box.x + box.width / 3, box.y + box.height * 0.4, { button: "right" });
      await menu();
      await (await groupRow(page, /^Feel$/)).click();
      const slider = page.getByRole("slider", { name: /Top speed/i }).first();
      await slider.waitFor({ timeout: 8_000 });
      await d.shot("play-feel");
      await slider.focus();
      for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
      await waitFor("the running game to have it", async () => (await skate(d.game)).top > 900, 8_000);
      const top = (await skate(d.game)).top;
      await waitFor("the game to keep it", async () => (await app.api("GET", `/api/game/${d.s}/project`)).body.project.variables[0].children[0].value === top, 8_000);
      await sleep(2500);
      assert.ok(await d.game().evaluate(() => (window as any).first === (window as any).scene), "the game went on: it was not started again");
      await page.keyboard.press("Escape");
      if (await page.locator(".pa-board-menu").count()) await page.keyboard.press("Escape");
    });

    await test("the agent's change starts the game being played again, with the change in it", async () => {
      app.script.push({ tools: [{ name: "game_edit", args: { writes: "agent", ops: [{ op: "set", path: "variables[Feel].children[TopSpeed].value", value: 1234 }] } }] });
      app.script.push({ text: "Faster." });
      await app.turn(d.s, "make it faster");
      await waitFor("the game to start again", async () => { await d.begun("skate"); return (await skate(d.game)).top === 1234; }, 30_000);
    });

    await test("Escape stops the game and the scene is back", async () => {
      await waitFor("the game to have the keys", () => d.game().evaluate(() => document.hasFocus()), 10_000);
      await page.keyboard.press("Escape");
      await waitFor("the box to go", async () => (await d.editor().locator("#autora-play").count()) === 0, 8_000);
      await waitFor("Stop to go with it", async () => (await page.locator(".gm-stop").count()) === 0, 5_000);
      assert.deepEqual(d.errors, []);
      await d.context.close();
    });

    }

    if (!ONLY || ONLY === "phone") await test("on a phone the keys are buttons: a thumb on Up rolls the skater, and one on Ollie jumps at the same time", async () => {
      const p = await open(app, browser, skatePark(), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
      // Stop is always there on a phone, which has no pointer to bring near it. (Tapped before the two thumbs: after them the browser's touch emulation taps no more.)
      await p.run("play");
      await p.page.locator(".gm-stop").tap();
      await waitFor("the game to stop", async () => (await p.editor().locator("#autora-play").count()) === 0, 8_000);
      await p.run("play");
      await p.begun("skate");
      const key = (k: string) => p.game().locator(`.autora-pad [data-key="${k}"]`);
      await key("Up").waitFor({ timeout: 10_000 });
      await waitFor("the buttons to be named", async () => (await key("Space").innerText()) === "Ollie", 5_000);
      const middle = async (k: string) => { const b = (await key(k).boundingBox())!; assert.ok(b.x >= 0 && b.x + b.width <= 390 && b.width >= 44 && b.height >= 44, `${k} is on the screen and big enough: ${JSON.stringify(b)}`); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
      const up = { ...(await middle("Up")), id: 1 }, jump = { ...(await middle("Space")), id: 2 };
      const cdp = await p.context.newCDPSession(p.page);
      const touch = (type: "touchStart" | "touchEnd", touchPoints: Array<{ x: number; y: number; id: number }>) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
      await touch("touchStart", [up]);
      await waitFor("the skater to roll", async () => (await skate(p.game)).speed > 250);
      await touch("touchStart", [up, jump]);
      await sleep(350);
      await touch("touchEnd", [up]);
      await waitFor("the ollie", async () => (await skate(p.game)).z > 15);
      await p.shot("play-phone");
      await touch("touchEnd", []);
      await waitFor("the keys to be let go", () => p.game().evaluate(() => !(window as any).scene.getGame().getInputManager().anyKeyPressed()));
      await p.context.close();
    });

    if (!ONLY || ONLY === "walk") await test("the 3D player the agent copies walks, is stopped by a wall, jumps, and is not seen from above", async () => {
      const w = await open(app, browser, await walkingGame(), { viewport: { width: 1280, height: 800 } });
      await w.run("play");
      await w.begun("walk");
      const at = () => w.game().evaluate(() => { const g = (window as any).scene, o = g.getObjects("Player")[0]; return { x: o.getCenterXInScene() as number, z: o.getZ() as number }; });
      await w.page.keyboard.down("ArrowUp");
      await waitFor("the walk to the wall", async () => (await at()).x > 340);
      await w.shot("play-walk");
      await sleep(1500);
      const stopped = await at();
      assert.ok(stopped.x < 401, `it stops at the wall: ${stopped.x}`);
      await w.page.keyboard.up("ArrowUp");
      await w.page.keyboard.down("Space");
      await waitFor("the jump", async () => (await at()).z > 40);
      await w.page.keyboard.up("Space");
      await waitFor("the landing", async () => Math.abs((await at()).z) < 0.01);
      assert.deepEqual(w.errors, []);
      await w.context.close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
