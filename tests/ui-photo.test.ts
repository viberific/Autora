/**
 * The photo window, in a real browser with the real editor: PhotoCraft's own editor (Rust, as WebAssembly, built by
 * scripts/build-photo.mjs), served by Autora and working on the picture the agent's tools make.
 *
 * What this checks is the wire, end to end: the agent makes a canvas and the piece opens beside the chat with the
 * picture in it, with no window bar and no tool bar; a right-click on the picture opens the piece's menu with the editor's
 * tools in it, and what is picked there is done; a stroke painted by hand is saved on the server by itself and marked as the
 * person's; the agent's next edit is done on the server at speed and loaded; and Download in the menu gives a file.
 *
 * Needs PhotoCraft built (node scripts/build-photo.mjs); skips without it or without a browser.
 *
 *   npx tsx tests/ui-photo.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Frame, type Page } from "playwright-core";
import { fontPlace } from "../server/fonts";
import { turnStart, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { focusWork } from "./ui-workspace-ready";
import { groupNames, groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function waitFor(what: string, ok: () => Promise<boolean>, ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await ok().catch(() => false)) return;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** How many pixels of a screenshot are near white: the canvas of a new picture is a white rectangle on a dark editor. */
async function whitePixels(page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<number> {
  const png = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 235 && px[i + 1] > 235 && px[i + 2] > 235) n += 1;
    return n;
  }, png);
}

/** The piece's menu, opened by a right-click on the picture, once the editor says what is in it (its Move icon). */
async function menuAt(page: Page, x: number, y: number) {
  await waitFor("the picture's menu, with its tools", async () => {
    if (await page.locator(".pa-board-menu").count()) await page.keyboard.press("Escape");
    await page.mouse.click(x, y, { button: "right" });
    await sleep(300);
    return (await page.locator('.pa-board-menu-icons button[data-icon="Move"]').count()) > 0;
  }, 60_000);
}
/** The labels of the open menu's icons, in order. */
async function iconsOf(page: Page): Promise<string[]> {
  return page.locator(".pa-board-menu-icons button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-icon") ?? ""));
}
/** The groups of the open menu, in order. */
async function groupsOf(page: Page): Promise<string[]> {
  return groupNames(page.locator(".pa-board-menu"));
}
/** The entries of one group of the open menu. */
async function entriesOf(page: Page, group: string): Promise<string[]> {
  await (await groupRow(page, new RegExp(`^${group}$`))).click();
  return page.getByRole("menu", { name: group }).locator("button > span").allTextContents();
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/photo/web/index.html")) { console.log("  skip  the editor is not built (node scripts/build-photo.mjs)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  try {
    const s = await app.newSession("A photo", "build");
    app.decide = (req) => turnStart(req)
      ? { tools: [{ name: "photo_open", args: { new: { width: 400, height: 300, background: "white" } } }] }
      : { text: "Made a canvas." };
    await app.turn(s, "touch up a photo, start with a blank canvas");
    app.decide = null;

    const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${app.base}/?session=${s}`);
    const pane = page.locator(".app-pane[data-pane=photo]");

    await test("what the agent makes opens beside the chat, with the picture in PhotoCraft's editor and no window bar or tool bar", async () => {
      await page.waitForSelector(".app-pane[data-pane=photo] iframe", { timeout: 20_000 });
      assert.equal(await page.locator("iframe[title$='in Panacea · Images']").count(), 1);
      assert.equal(await page.locator(".photo-window.is-windowless").count(), 1);
      assert.equal(await page.locator(".photo-window .pdf-bar").count(), 0, "no window bar");
      const box = (await pane.boundingBox())!;
      await waitFor("the white canvas to be drawn", async () => (await whitePixels(page, { x: box.x, y: box.y, width: box.width, height: box.height })) > 20_000, 90_000);
    });

    await test("a new Images piece opens on a blank picture, and the editor's own home page is never seen", async () => {
      const own = await app.newSession("A new picture", "build");
      const fresh = await context.newPage();
      // What of the frame can be seen, every 50 ms from its first moment, and whether the editor had its picture by then.
      await fresh.addInitScript(() => {
        const w = window as unknown as { __early: number; __seen: number; __pic: boolean };
        w.__early = 0; w.__seen = 0; w.__pic = false;
        window.addEventListener("message", (e) => { const m = e.data as { autoraPhoto?: string; json?: string } | null; if (m?.autoraPhoto === "menu" && /"picture":true/.test(m.json ?? "")) w.__pic = true; });
        setInterval(() => { const f = document.querySelector("iframe[title$='in Panacea · Images']"); if (!f || getComputedStyle(f).visibility === "hidden") return; if (w.__pic) w.__seen += 1; else w.__early += 1; }, 50);
      });
      await fresh.goto(`${app.base}/?session=${own}`);
      await fresh.waitForSelector(".pa-board");
      assert.equal((await app.api("POST", `/api/photo/${own}/open`)).status, 200);
      await fresh.waitForSelector("iframe[title$='in Panacea · Images']", { state: "attached", timeout: 20_000 });
      await fresh.waitForFunction(() => (window as unknown as { __seen: number }).__seen > 2, null, { timeout: 60_000 });
      assert.equal(await fresh.evaluate(() => (window as unknown as { __early: number }).__early), 0, "nothing of the editor is seen before it has the picture");
      const b = (await fresh.locator(".photo-window").boundingBox())!;
      await waitFor("the blank picture to be drawn", async () => (await whitePixels(fresh, b)) > 20_000, 30_000);
      // Round the picture is Autora's own ground, light or dark, not the editor's black.
      for (const mode of ["Light", "Dark"]) {
        await fresh.locator(`.mode-switch button[aria-label="${mode}"]`).click();
        await waitFor(`Autora's ground round the picture (${mode})`, async () => {
          const png = (await fresh.screenshot({ clip: { x: b.x + b.width / 2, y: b.y + b.height - 14, width: 1, height: 1 } })).toString("base64");
          return fresh.evaluate(async (data) => {
            const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
            const g = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d")!;
            g.drawImage(img, 0, 0); const seen = [...g.getImageData(0, 0, 1, 1).data];
            g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--bg"); g.fillRect(0, 0, 1, 1); const want = [...g.getImageData(0, 0, 1, 1).data];
            return seen.every((v, i) => Math.abs(v - want[i]!) <= 3);
          }, png);
        }, 10_000);
      }
      await fresh.close();
    });

    await test("a right-click on the picture opens its menu: the tools a picture is for, the editor's groups, nothing to take back yet", async () => {
      const box = (await pane.boundingBox())!;
      await menuAt(page, box.x + box.width * 0.5, box.y + box.height * 0.5);
      assert.equal(await page.locator(".pa-board-menu").getByRole("textbox", { name: "Ask Autora" }).count(), 1);
      const icons = await iconsOf(page);
      // The tools a picture is for, in the menu's fixed order (S-M2b), then Layers and Save (Undo and Redo once there is a step).
      assert.deepEqual(icons.slice(0, 7), ["Move", "Select", "Crop", "Brush", "Eraser", "Text", "Layers"], `the icons: ${icons}`);
      assert.ok(icons.includes("Save") && !icons.includes("Undo"), `Save until there is something to take back: ${icons}`);
      const groups = await groupsOf(page);
      for (const g of ["Move and select", "Paint", "Retouch", "Text and shapes", "Image", "Filter", "Layers", "View", "File"]) assert.ok(groups.includes(g), `${g} is a group: ${groups}`);
      assert.ok(groups.length <= 11, `a short menu: ${groups}`);
      assert.equal(groups[0], "Brush settings", "the settings of the tool in hand come first");
      const file = await entriesOf(page, "File");
      for (const e of ["Save", "Rename", "Open a file…", "As a PNG", "Close"]) assert.ok(file.includes(e), `File has ${e}: ${file}`);
      // File keeps Undo in its place in the one File order (S-W3), greyed while there is nothing to take back.
      assert.ok(file.includes("Undo"), `File has Undo: ${file}`);
      assert.equal(await page.getByRole("menu", { name: "File" }).locator("button", { has: page.locator("span", { hasText: /^Undo$/ }) }).first().isDisabled(), true, "nothing to undo yet");
      const paint = await entriesOf(page, "Paint");
      for (const e of ["Brush", "Eraser", "Fill"]) assert.ok(paint.includes(e), `Paint has ${e}: ${paint}`);
      // A group with much in it has lists of its own (S-M2), and none is a dump of a photo program's menu.
      const layers = await entriesOf(page, "Layers");
      for (const e of ["All layers", "Duplicate layer", "New", "New adjustment layer", "Line up"]) assert.ok(layers.includes(e), `Layers has ${e}: ${layers}`);
      assert.ok(layers.length <= 24, `Layers is a list to read, not sixty commands: ${layers}`);
      await page.getByRole("menu", { name: "Layers" }).getByRole("menuitem", { name: /^New adjustment layer/ }).click();
      assert.ok((await page.getByRole("menu", { name: "New adjustment layer" }).locator("button > span").allTextContents()).includes("Colour balance"));
      await page.keyboard.press("Escape");
    });

    await test("what is picked in the menu is done in the editor: Move is the tool in use after it", async () => {
      const box = (await pane.boundingBox())!;
      await menuAt(page, box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.locator('.pa-board-menu-icons button[data-icon="Move"]').click();
      await waitFor("Move to be the tool in use", async () => {
        await menuAt(page, box.x + box.width * 0.5, box.y + box.height * 0.5);
        const on = await page.locator('.pa-board-menu-icons button[data-icon="Move"].is-on').count();
        if (!on) await page.keyboard.press("Escape");
        return on > 0;
      }, 20_000);
      // Back to the Brush for the stroke, through its group this time.
      await (await groupRow(page, new RegExp(`^${"Paint"}$`))).click();
      await page.getByRole("menu", { name: "Paint" }).getByRole("menuitem", { name: /^Brush/ }).first().click();
      assert.equal(await page.locator(".pa-board-menu").count(), 0, "the menu closes on a pick");
    });

    await test("the settings of the tool in hand are set in the menu, and a press beside it puts it away without painting", async () => {
      const box = (await pane.boundingBox())!, x = box.x + box.width * 0.5, y = box.y + box.height * 0.35;
      const rev = (await app.api("GET", `/api/photo/${s}`)).body.rev as number;
      await menuAt(page, x, y);
      await (await groupRow(page, /^Brush settings$/)).click();
      const size = page.locator('.pa-menu-controls [data-control="b:size"] [role=slider]');
      const was = Number(await size.getAttribute("aria-valuenow"));
      await size.focus();
      await size.press("Shift+ArrowRight");
      // What is shown is what the editor says it has, once it has it.
      await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
      await page.locator(".pa-board-menu").waitFor({ state: "detached" });
      await menuAt(page, x, y);
      // The Brush's own icon opens the same settings.
      await page.locator('.pa-board-menu-icons button[data-icon="Brush"]').click();
      assert.equal(Number(await size.getAttribute("aria-valuenow")), was + 10, "the brush is ten larger");
      await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.45);
      await page.locator(".pa-board-menu").waitFor({ state: "detached", timeout: 3_000 });
      await sleep(1500);
      assert.equal((await app.api("GET", `/api/photo/${s}`)).body.rev, rev, "the press that put the menu away is not a dab");
    });

    await test("a stroke painted by hand is saved by itself and is marked as the person's", async () => {
      const box = (await pane.boundingBox())!;
      const cx = box.x + box.width * 0.4;
      const cy = box.y + box.height * 0.5;
      const rev = ((await app.api("GET", `/api/photo/${s}`)).body.rev ?? 0) as number;
      await page.mouse.move(cx - 60, cy);
      await page.mouse.down();
      for (let i = 0; i <= 12; i++) await page.mouse.move(cx - 60 + i * 10, cy + Math.sin(i / 2) * 30, { steps: 2 });
      await page.mouse.up();
      await waitFor("the server to have the stroke", async () => {
        const st = (await app.api("GET", `/api/photo/${s}`)).body;
        return st.by === "person" && (st.rev ?? 0) > rev;
      }, 20_000);
      // There is something to take back now, so Undo is in the menu: in its icons and in File.
      await menuAt(page, box.x + box.width * 0.7, box.y + box.height * 0.3);
      assert.ok((await iconsOf(page)).includes("Undo"), `Undo in the icons: ${await iconsOf(page)}`);
      assert.ok((await entriesOf(page, "File")).includes("Undo") && await page.getByRole("menu", { name: "File" }).getByRole("menuitem", { name: /^Undo/ }).isEnabled(), "and it can be pressed in File");
      await page.keyboard.press("Escape");
    });

    await test("History, in File, says the stroke was the person's; Undo there takes it off the picture", async () => {
      const box = (await pane.boundingBox())!;
      const paths = async () => ((await app.api("GET", `/api/history/${s}/photo`)).body.rows as { who: string; what: string }[]);
      const before = await paths();
      assert.equal(before[0]!.who, "person");
      await menuAt(page, box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.locator(".pa-board-menu-ask input").fill("history");
      await page.keyboard.press("Enter");
      await page.waitForSelector(".history li");
      assert.equal(await page.locator(".history li small").first().textContent().then((t) => t!.split(" · ")[0]), "You");
      const rev = (await app.api("GET", `/api/photo/${s}`)).body.rev as number;
      await page.locator(".history li").first().getByRole("button", { name: "Undo" }).click();
      await waitFor("the picture taken back", async () => ((await app.api("GET", `/api/photo/${s}`)).body.rev as number) > rev, 10_000);
      await waitFor("the list to say so", async () => /^Went back to before: /.test((await page.locator(".history li p").first().textContent()) ?? ""), 10_000);
      await page.keyboard.press("Escape");
      await page.locator(".history-layer").waitFor({ state: "detached", timeout: 3_000 });
    });

    await test("words are written on the picture, and their typeface, size and colour are set in the menu", async () => {
      const face = fs.existsSync("dist/office/web/slides/assets") ? fs.readdirSync("dist/office/web/slides/assets").find((f) => /^Carlito-Regular.*\.ttf$/.test(f)) : undefined;
      // A font fetched before is kept, and is served from here with no connection: put where the server keeps them.
      if (face) {
        fs.mkdirSync(path.join(app.home, "settings", "fonts"), { recursive: true });
        for (const style of ["400", "700", "400i", "700i"]) fs.copyFileSync(path.join("dist/office/web/slides/assets", face), path.join(app.home, "settings", "fonts", path.basename(fontPlace("Carlito", style))));
      }
      const box = (await pane.boundingBox())!, x = box.x + box.width * 0.45, y = box.y + box.height * 0.3;
      const had = Number((await app.api("GET", `/api/photo/${s}`)).body.layers ?? 0);
      await menuAt(page, x, y);
      await page.locator('.pa-board-menu-icons button[data-icon="Text"]').click();
      await page.locator(".pa-board-menu").waitFor({ state: "detached" });
      await sleep(500);
      await page.mouse.click(x, y);
      await sleep(400);
      await page.keyboard.type("Harbour", { delay: 30 });
      await menuAt(page, x, y + 60);
      await page.locator('.pa-board-menu-icons button[data-icon="Text"]').click();
      const words = page.locator(".pa-menu-controls");
      assert.equal(await words.locator(".pa-face-now").getAttribute("title"), "Inter");
      if (face && fs.existsSync("dist/opencut-editor/fonts/font-atlas.json")) {
        await words.locator(".pa-face-now").click();
        await words.getByPlaceholder("Find a typeface").fill("carlito");
        await words.getByRole("option", { name: "Carlito", exact: true }).click();
        await waitFor("the words to be in Carlito", async () => (await words.locator(".pa-face-now").getAttribute("title")) === "Carlito", 15_000);
      }
      await words.locator('[data-control="align"] button', { hasText: "Centre" }).click();
      await waitFor("the words to be centred", async () => (await words.locator('[data-control="align"] button', { hasText: "Centre" }).getAttribute("class"))?.includes("is-on") ?? false, 10_000);
      await words.getByRole("button", { name: "Done writing" }).click();
      // The words are a layer of their own, and the server has it without a Save.
      let layers = 0;
      await waitFor(`the server to have the words (it had ${had} layers)`, async () => {
        layers = Number((await app.api("GET", `/api/photo/${s}`)).body.layers ?? 0);
        return layers > had;
      }, 20_000);
      assert.equal(layers, had + 1);
      // The Text tool is still in hand: a press with it that writes nothing is not a layer, though the picture is kept meanwhile.
      // (The first press only puts the menu away.)
      await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.7);
      await page.locator(".pa-board-menu").waitFor({ state: "detached" });
      await sleep(3500);
      const { rev } = (await app.api("GET", `/api/photo/${s}`)).body;
      await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.7);
      await sleep(4500);
      const now = (await app.api("GET", `/api/photo/${s}`)).body;
      assert.deepEqual({ rev: now.rev, layers: now.layers }, { rev, layers }, "words that have only been begun are not kept");
    });

    await test("the layers are set in the menu: a new one, its name, how it mixes, its place, and away again (S-M3)", async () => {
      const box = (await pane.boundingBox())!;
      await menuAt(page, box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.locator('.pa-board-menu-icons button[data-icon="Layers"]').click();
      const menu = page.locator(".pa-board-menu"), rows = menu.locator('[data-control="l:list"]').getByRole("option");
      const names = async () => (await rows.locator("span").allTextContents());
      const had = await names();
      await menu.getByRole("button", { name: "New layer" }).click();
      await waitFor("one more layer", async () => (await rows.count()) === had.length + 1);
      const name = menu.getByRole("textbox", { name: "Name" });
      await name.fill("Glow");
      await name.press("Enter");
      await waitFor("its name in the list", async () => (await names())[0] === "Glow");
      await menu.getByRole("radio", { name: "Multiply" }).click();
      await waitFor("the blend to be on", async () => (await menu.getByRole("radio", { name: "Multiply" }).getAttribute("aria-checked")) === "true");
      if (had.length > 1) {
        await menu.getByRole("button", { name: "Move down" }).click();
        await waitFor("it under the one it was over", async () => (await names())[1] === "Glow");
      }
      await menu.getByRole("button", { name: "Delete", exact: true }).click();
      await waitFor("the layers as they were", async () => (await names()).join() === had.join());
      // A level of the menu at a time.
      for (let i = 0; i < 5 && await menu.count(); i++) { await page.keyboard.press("Escape"); await sleep(150); }
      assert.equal(await menu.count(), 0, "the menu is away");
    });

    await test("the edit is done on the server at speed and the editor loads it", async () => {
      // One more layer than the picture had: a stroke by hand goes on the layer the person is on, so the count before is read.
      const had = Number((await app.api("GET", `/api/photo/${s}`)).body.layers ?? 0);
      app.script.push({ tools: [{ name: "photo_edit", args: { commands: [{ id: "layer.new.layer", params: { name: "Shade" } }] } }] });
      app.script.push({ text: "Added another." });
      await app.turn(s, "and one for shade");
      const st = (await app.api("GET", `/api/photo/${s}`)).body;
      assert.ok(had >= 1, `the picture had ${had} layers`);
      assert.equal(st.layers, had + 1);
      // What the tool answered.
      const answers = JSON.stringify(app.seen[app.seen.length - 1].messages.filter((m: { role: string }) => m.role === "tool"));
      assert.match(answers, /Applied 1 command/);
      assert.doesNotMatch(answers, /by hand/);
    });

    await test("Ctrl+S in the editor is the piece's Save, not a download; File's As a PNG is a download", async () => {
      const box = (await pane.boundingBox())!;
      let downloads = 0;
      page.on("download", () => { downloads += 1; });
      await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.9);
      await page.keyboard.press("Control+s");
      await sleep(3000);
      assert.equal(downloads, 0, "Ctrl+S keeps the picture in Artifacts and starts no download");
      await menuAt(page, box.x + box.width * 0.5, box.y + box.height * 0.5);
      const download = page.waitForEvent("download", { timeout: 20_000 });
      await (await groupRow(page, new RegExp(`^${"File"}$`))).click();
      await page.getByRole("menu", { name: "File" }).getByRole("menuitem", { name: /^As a PNG/ }).click();
      const got = await download;
      assert.match(got.suggestedFilename(), /\.png$/i);
    });

    await test("on a phone the picture fills the piece with no bar: its menu has the tools, Restore and the layers", async () => {
      /* One CSS pixel to the device: the editor's canvas is sized in device pixels, and a headless browser pretending to
         be a phone at two or three to one reports a canvas the page cannot click, so this is the phone's size and not its density. */
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
      const phone = await ctx.newPage();
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector('.pw-engine[data-engine="photo"] .photo-window', { timeout: 20_000 });
      assert.equal(await phone.locator(".photo-window .pdf-bar").count(), 0, "no window bar");
      const iframe = phone.locator("iframe[title$='in Panacea · Images']");
      assert.match(await iframe.getAttribute("src") ?? "", /phone=1/);
      const frame = (): Frame => phone.frames().find((f) => f.url().includes("/autora-photo/"))!;
      // A long press is the phone's right-click; the keyboard's menu key is the same ask, and steadier in a test.
      const openMenu = async () => waitFor("the picture's menu, with its tools", async () => {
        if (!(await phone.locator(".pa-board-menu").count())) { await iframe.focus(); await frame().locator("body").press("Shift+F10"); }
        await sleep(300);
        if (await phone.locator('.pa-board-menu-icons button[data-icon="Move"]').count()) return true;
        await phone.keyboard.press("Escape");
        return false;
      }, 60_000);
      await openMenu();
      const file = await entriesOf(phone, "File");
      // On a phone the piece in hand is maximised already, so File has the way back, named as on every other piece (S-W3).
      assert.ok(file.includes("Restore"), `File has Restore: ${file}`);
      await phone.getByRole("menu", { name: "File" }).getByRole("menuitem", { name: /^Restore/ }).click();
      await phone.waitForSelector(".photo-window:not(.is-full)");
      await focusWork(phone, "Images");
      await phone.waitForSelector(".photo-window.is-full");
      // It glides to its place: measured once it has stopped, not on the way, nor before a busy page has begun to move it.
      const frameBox = async () => (await iframe.boundingBox())!;
      const rest = async () => {
        let at = await frameBox();
        for (let same = 0, i = 0; same < 6 && i < 60; i += 1) {
          await sleep(200);
          const next = await frameBox();
          same = Math.abs(next.x - at.x) < 1 && Math.abs(next.y - at.y) < 1 && Math.abs(next.width - at.width) < 1 && Math.abs(next.height - at.height) < 1 ? same + 1 : 0;
          at = next;
        }
        return at;
      };
      const box = await rest();
      /** The foot of the picture, and how much of it is not as it was: the ground round a picture is the theme's, not black. */
      const foot = async () => (await phone.screenshot({ clip: { x: 8, y: box.y + box.height - 240, width: 340, height: 220 } })).toString("base64");
      const changed = async (was: string) => phone.evaluate(async (two) => {
        const [a, b] = await Promise.all(two.map(async (data) => {
          const img = new Image();
          img.src = `data:image/png;base64,${data}`;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.width;
          c.height = img.height;
          const g = c.getContext("2d")!;
          g.drawImage(img, 0, 0);
          return g.getImageData(0, 0, c.width, c.height).data;
        }));
        let n = 0;
        for (let i = 0; i < a!.length; i += 4) if (Math.abs(a![i]! - b![i]!) + Math.abs(a![i + 1]! - b![i + 1]!) + Math.abs(a![i + 2]! - b![i + 2]!) > 6) n += 1;
        return n;
      }, [was, await foot()]);
      await sleep(800);
      const before = await foot();
      await openMenu();
      await phone.locator('.pa-board-menu-icons button[data-icon="Layers"]').click();
      // The layers are in the menu itself, and nothing stands over the picture once it is closed (S-M3, S-T5).
      const list = phone.locator('.pa-board-menu [data-control="l:list"]');
      await list.getByRole("option", { selected: true }).waitFor({ timeout: 20_000 });
      await list.getByRole("button", { name: "Hide" }).last().click(); // the ground, under everything
      await list.getByRole("button", { name: "Show" }).waitFor({ timeout: 20_000 });
      await phone.locator(".pa-board-menu").getByRole("button", { name: "Close the menu" }).click();
      await phone.locator(".pa-board-menu").waitFor({ state: "detached", timeout: 3_000 });
      const now = await rest();
      assert.ok(Math.abs(now.y - box.y) < 2 && Math.abs(now.height - box.height) < 2, `the picture is back in its place: ${JSON.stringify(box)}, ${JSON.stringify(now)}`);
      let seen = 0;
      await waitFor("the picture without its layer", async () => { seen = await changed(before); return seen > 3000; }, 20_000)
        .catch((err: Error) => { throw new Error(`${err.message}: ${seen} dots of its foot are not as they were, in ${JSON.stringify(box)}`); });
      await ctx.close();
    });

    await test("with fingers: a hold opens the menu, its × puts it away, two fingers zoom, and only one finger paints", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
      // The conversation folded to its strip, so that the first touch on the picture does not fold it and change the picture's room under the finger.
      await ctx.addInitScript((chat) => localStorage.setItem("autora.chat.folded", chat), s);
      const phone = await ctx.newPage();
      await phone.goto(`${app.base}/?session=${s}`);
      const iframe = phone.locator("iframe[title$='in Panacea · Images']");
      await iframe.waitFor({ timeout: 20_000 });
      const menu = phone.locator(".pa-board-menu"), rev = async () => (await app.api("GET", `/api/photo/${s}`)).body.rev as number;
      const cdp = await ctx.newCDPSession(phone);
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", at: [number, number][]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
      await waitFor("the picture to be up", async () => {
        await phone.evaluate(() => { document.querySelector<HTMLIFrameElement>("iframe[title$='in Panacea · Images']")!.contentWindow!.postMessage({ autoraPhoto: "run", id: "t:Brush" }, "*"); });
        const b = (await iframe.boundingBox())!;
        return (await whitePixels(phone, b)) > 2000;
      });
      await sleep(1500); // the piece has glided to its place
      let box = (await iframe.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
      const was = await rev();
      await touch("touchStart", [[x - 40, y]]);
      await waitFor("the menu, with the finger still down", async () => (await menu.count()) > 0, 4_000);
      await touch("touchEnd", []);
      await sleep(700);
      assert.equal(await menu.count(), 1, "it stays when the finger is lifted");
      // The picture can be worked on with the menu open (S-F2a), so the menu is put away by its own ×.
      await menu.getByRole("button", { name: "Close the menu" }).tap();
      await menu.waitFor({ state: "detached", timeout: 3_000 });
      // Measured once the piece is at rest in the room it has without the menu.
      await sleep(1500);
      box = (await iframe.boundingBox())!; x = box.x + box.width / 2; y = box.y + box.height / 2;
      const small = await whitePixels(phone, box);
      await touch("touchStart", [[x - 30, y]]);
      await sleep(60);
      await touch("touchStart", [[x - 30, y], [x + 30, y]]);
      for (let i = 1; i <= 14; i += 1) { await sleep(30); await touch("touchMove", [[x - 30 - i * 6, y], [x + 30 + i * 6, y]]); }
      await touch("touchEnd", []);
      await sleep(2000);
      const large = await whitePixels(phone, box);
      assert.ok(large > small * 1.5, `the picture is larger: ${small} to ${large} white pixels`);
      assert.equal(await rev(), was, "a hold and two fingers paint nothing");
      await touch("touchStart", [[x - 50, y]]);
      for (let i = 1; i <= 10; i += 1) { await sleep(25); await touch("touchMove", [[x - 50 + i * 10, y + 20]]); }
      await touch("touchEnd", []);
      await waitFor("the server to have one finger's stroke", async () => (await rev()) > was, 15_000);
      // The bar stays while the picture is worked on (S-F2a): a tool picked in it shows as the one in hand, and the next finger paints.
      await sleep(1500);
      const painted = await rev();
      await touch("touchStart", [[x - 40, y]]);
      await waitFor("the bar", async () => (await menu.count()) > 0, 4_000);
      await touch("touchEnd", []);
      for (const name of ["Move", "Brush"]) {
        await menu.locator(`.pa-board-menu-icons button[data-icon="${name}"]`).tap();
        await menu.locator(`.pa-board-menu-icons button[data-icon="${name}"].is-on`).waitFor({ timeout: 10_000 });
      }
      await sleep(1500);
      box = (await iframe.boundingBox())!; x = box.x + box.width / 2; y = box.y + box.height / 2;
      await touch("touchStart", [[x - 50, y]]);
      for (let i = 1; i <= 10; i += 1) { await sleep(25); await touch("touchMove", [[x - 50 + i * 10, y - 20]]); }
      await touch("touchEnd", []);
      await waitFor("the server to have the stroke made with the bar open", async () => (await rev()) > painted, 15_000);
      assert.equal(await menu.count(), 1, "and the bar is still there");
      await ctx.close();
    });

    await test("over a text layer, with the brush in hand: a held finger is the menu and two zoom, and only one that paints is asked about rasterizing", async () => {
      const t = await app.newSession("lettering", "build");
      app.script.push({ tools: [{ name: "photo_open", args: { new: { width: 400, height: 500, background: "white" } } }] });
      app.script.push({ tools: [{ name: "photo_edit", args: { commands: [{ id: "type.create", params: { x: 60, y: 90, text: "Tide", size: 40 } }] } }] });
      app.script.push({ text: "Done." });
      await app.turn(t, "retouch this photo: put the word Tide on it");
      assert.equal((await app.api("GET", `/api/photo/${t}`)).body.layers, 2);
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
      // The conversation folded to its strip, so that the first touch on the picture does not fold it and change the picture's room under the finger.
      await ctx.addInitScript((chat) => localStorage.setItem("autora.chat.folded", chat), t);
      const phone = await ctx.newPage();
      await phone.goto(`${app.base}/?session=${t}`);
      const iframe = phone.locator("iframe[title$='in Panacea · Images']"), menu = phone.locator(".pa-board-menu");
      await iframe.waitFor({ timeout: 20_000 });
      const cdp = await ctx.newCDPSession(phone);
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", at: [number, number][]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
      await waitFor("the picture to be up", async () => {
        await phone.evaluate(() => { document.querySelector<HTMLIFrameElement>("iframe[title$='in Panacea · Images']")!.contentWindow!.postMessage({ autoraPhoto: "run", id: "t:Brush" }, "*"); });
        return (await whitePixels(phone, (await iframe.boundingBox())!)) > 2000;
      });
      await sleep(1500);
      let box = (await iframe.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height * 0.6;
      let clear = await whitePixels(phone, box);
      await touch("touchStart", [[x, y]]);
      await sleep(250);
      assert.ok((await whitePixels(phone, box)) > clear * 0.9, "a finger that has only just come down is asked nothing");
      await waitFor("the menu, with the finger still down", async () => (await menu.count()) > 0, 4_000);
      await touch("touchEnd", []);
      // The picture can be worked on with the menu open (S-F2a), so the menu is put away by its own ×.
      await menu.getByRole("button", { name: "Close the menu" }).tap();
      await menu.waitFor({ state: "detached", timeout: 3_000 });
      // Measured again once the piece is at rest in the room it has without the menu.
      await sleep(1500);
      box = (await iframe.boundingBox())!; x = box.x + box.width / 2; y = box.y + box.height * 0.6;
      const roomy = await whitePixels(phone, box);
      assert.ok(roomy > clear * 0.9, `nothing is left open over the picture: ${clear} to ${roomy} white pixels`);
      clear = roomy;
      await touch("touchStart", [[x - 60, y]]);
      await sleep(60);
      await touch("touchStart", [[x - 60, y], [x + 60, y]]);
      for (let i = 1; i <= 8; i += 1) { await sleep(30); await touch("touchMove", [[x - 60 + i * 2, y], [x + 60 - i * 2, y]]); }
      await touch("touchEnd", []);
      await sleep(800);
      const zoomed = await whitePixels(phone, box);
      assert.ok(zoomed > clear * 0.4, `two fingers only zoom: ${clear} to ${zoomed} white pixels`);
      await touch("touchStart", [[x - 30, y]]);
      for (let i = 1; i <= 8; i += 1) { await sleep(25); await touch("touchMove", [[x - 30 + i * 8, y]]); }
      await touch("touchEnd", []);
      await waitFor("the question, once the finger has painted", async () => (await whitePixels(phone, box)) < zoomed * 0.8, 5_000);
      await ctx.close();
    });

    await test("nothing in the page broke", async () => {
      // The dev server's own socket closing is not the window's.
      assert.deepEqual(errors.filter((e) => !/WebSocket closed without opened|Network Error|Failed to fetch/.test(e)), []);
    });
  } finally {
    await browser.close().catch(() => undefined);
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
