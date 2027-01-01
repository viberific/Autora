/**
 * 3D as a Panacea piece (MD-6, MD-8, docs/PANACEA-SPEC.md): in a real browser with the real modeller.
 *
 * At rest there is the model and nothing else: no window bar, top bar, parts pane, tool rail, All tools, settings cards, view
 * cube or starting text (S-W1, S-P2, S-P4, S-T1, S-T6). A right-click on a shape picks it and opens the shared menu at the
 * pointer, with the icons for what is picked (S-M2, S-X3); a plain click opens nothing (S-T2). A setting is changed inside the
 * menu and the model changes at once (S-M3). Every tool the rail had is reachable from the menu (S-P7, S-T3). A pin survives a
 * reload (S-M5, S-T4); closing the menu leaves nothing behind (S-T5); Ctrl+Z, Ctrl+S and Shift+F10 work (S-S, S-T8). On a
 * phone a finger held still opens it (S-X7, MD-8).
 *
 * Needs the app and the modeller built (npm run build). `CAD_SHOTS=<dir>` also writes screenshots there.
 *
 *   npx tsx tests/ui-cad-piece.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Frame, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { OPEN_PANEL, groupNames, groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

interface Body { id: string; name: string; materialType?: string; surface?: { roughness?: number } }

async function waitFor(what: string, ok: () => Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await ok().catch(() => false)) return;
    await sleep(200);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function modeller(page: Page): Promise<Frame> {
  for (let i = 0; i < 300; i++) {
    const f = page.frames().find((fr) => fr.url().includes("/autora-3d/"));
    if (f) return f;
    await sleep(100);
  }
  throw new Error("the modeller's frame never appeared");
}

const shots = process.env.CAD_SHOTS;
async function shot(page: Page, name: string) {
  if (!shots) return;
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/autora-3d/index.html")) { console.log("  skip  the modeller is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const s = await app.newSession("Shelf", "build");
    const guard = (req: { system: string }) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : null;
    const run = async (said: string, calls: Array<{ name: string; args: Record<string, unknown> }>) => {
      let n = 0;
      app.decide = (req) => guard(req) ?? (n < calls.length && req.tools.includes(calls[n].name) ? { tools: [calls[n++]] } : req.tools.length ? { text: "Done." } : { text: "SKIP" });
      await app.turn(s, said, 240_000);
      app.decide = null;
    };
    const doc = async () => (await app.api("GET", `/api/cad/${s}/doc`)).body.doc as { bodies: Body[] };

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".composer", { timeout: 20_000 });
    await run("a block", [{ name: "cad_batch", args: { commands: [{ tool: "shape_add", args: { kind: "box", width: 80, depth: 80, height: 80, name: "Block" } }] } }]);
    let f = await modeller(page);
    await f.locator("canvas").first().waitFor({ timeout: 30_000 });
    await waitFor("the block in the frame", async () => (await f.evaluate(() => document.querySelectorAll("canvas").length)) > 0);
    await sleep(2500);
    const menu = page.locator(".pa-board-menu");
    const canvasCentre = async (fr: Frame) => {
      const box = (await (await fr.frameElement()).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const shut = async () => {
      for (let i = 0; i < 3 && (await menu.count()); i++) { await page.keyboard.press("Escape"); await sleep(150); }
      // Trying a model starts its physics, and a slow machine answers nothing until that is done.
      await menu.waitFor({ state: "detached", timeout: 30_000 });
    };
    const under = async (group: string): Promise<string[]> => {
      await (await groupRow(menu, new RegExp(`^${group}`))).click();
      await menu.locator(OPEN_PANEL).waitFor({ timeout: 5_000 });
      return menu.locator(`${OPEN_PANEL} [role=menuitem]`).evaluateAll((bs) => bs.map((b) => b.querySelector("span")?.textContent?.trim() ?? ""));
    };
    const rows = async () => groupNames(menu);
    /** The settings a group holds, by the names above them. */
    const sections = async (group: string) => {
      await (await groupRow(menu, new RegExp(`^${group}`))).click();
      const sheet = menu.locator(".pa-board-menu-controls");
      await sheet.waitFor({ timeout: 5_000 });
      return sheet.locator("[data-menu-section]").evaluateAll((els) => els.map((e) => e.getAttribute("data-menu-section") ?? ""));
    };

    await test("at rest it is the model and nothing else: no bar, pane, rail, cube or starting words (S-W1, S-P2, S-P4)", async () => {
      const win = page.locator('.pw-engine[data-engine="cad"] .pdf-window');
      await win.waitFor({ timeout: 10_000 });
      assert.equal(await page.locator('.pw-engine[data-engine="cad"] .pdf-bar').count(), 0, "no window bar");
      assert.equal(await f.locator('aside[aria-label="Parts"]').count(), 0, "no parts pane");
      assert.equal(await f.locator('[aria-label="Tools"]').count(), 0, "no tool rail");
      assert.equal(await f.locator('[aria-label="All tools"]').count(), 0, "no All tools");
      assert.equal(await f.getByText(/Start your first part/).count(), 0, "no starting words");
      assert.equal(await f.getByRole("button", { name: /^Undo/ }).count(), 0, "no top bar");
      assert.equal(await f.evaluate(() => document.documentElement.dataset.piece), "1");
      await shot(page, "1-rest");
    });

    await test("standing still, the picture is made finer and then left alone; turning it is quick again", async () => {
      const box = (await page.locator('.pw-engine[data-engine="cad"] iframe').first().boundingBox())!;
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const clip = { x: middle.x - 150, y: middle.y - 150, width: 300, height: 300 };
      const look = () => page.screenshot({ clip });
      /** Until two pictures in a row, a while apart, are the same. */
      const settled = async () => {
        let last = await look();
        await waitFor("the picture to come to rest", async () => { await page.waitForTimeout(700); const now = await look(); const same = now.equals(last); last = now; return same; });
        return last;
      };
      const still = await settled();
      await page.mouse.move(box.x + 30, box.y + box.height - 30);
      await page.mouse.wheel(0, -60);
      await page.waitForTimeout(120);
      const moving = await look();
      assert.ok(!moving.equals(still), "the view moved");
      assert.ok(!(await settled()).equals(moving), "it is finer once it stands still");
      await page.mouse.wheel(0, 60);
      await settled();
      await shot(page, "1b-finished");
    });

    await test("a plain click opens nothing (S-T2)", async () => {
      const c = await canvasCentre(f);
      await page.mouse.click(c.x + 300, c.y - 200);
      await sleep(400);
      assert.equal(await menu.count(), 0);
    });

    await test("a right-click on the shape picks it and opens the shared menu there, with icons for it (S-M, S-X3)", async () => {
      const c = await canvasCentre(f);
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      const label = await menu.locator(".pa-board-menu-list[role=menu]").first().getAttribute("aria-label");
      assert.match(label ?? "", /Block/, `the menu is about the picked shape: ${label}`);
      const icons = await menu.locator(".pa-board-menu-icons > button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-icon")));
      assert.ok(icons.includes("Move") && icons.includes("Material"), `icons for one shape: ${icons.join(", ")}`);
      assert.ok(icons.length <= 10, "ten at most");
      const r = (await menu.boundingBox())!;
      assert.ok(Math.abs(r.x - c.x) < 260 && Math.abs(r.y - c.y) < 420, "at the pointer");
      assert.ok(await menu.locator(".pa-board-menu-ask input").count(), "Ask Autora at the top");
      await shot(page, "2-menu");
    });

    await test("every tool the rail had is in the menu, and what does not apply is left out (S-P7, S-T3, S-M6)", async () => {
      const top = await rows();
      for (const want of ["Add", "Edit", "Combine", "Shape", "Surface", "Model", "View", "File"]) {
        assert.ok(top.some((t) => t.startsWith(want)), `${want} in ${top.join(" | ")}`);
      }
      // A short menu: the settings are three groups, not a row each.
      assert.ok(top.length <= 10, `ten rows at most: ${top.join(" | ")}`);
      const shape = await sections("Shape");
      for (const want of ["Size & position", "Properties", "Made of"]) assert.ok(shape.includes(want), `Shape has ${want}: ${shape.join(", ")}`);
      assert.ok(shape.includes("Push & pull"), "the right-click picked the face under it, so Push & pull is there");
      assert.ok(!shape.includes("Edges"), "no edge is picked, so no Edges");
      assert.ok(!shape.includes("Sculpt"), "a box is not a mesh, so no Sculpt");
      const surface = await sections("Surface");
      for (const want of ["Material", "Texture", "Hair"]) assert.ok(surface.includes(want), `Surface has ${want}: ${surface.join(", ")}`);
      const model = await sections("Model");
      for (const want of ["Try it", "Strength", "Joints", "Parts", "Library", "Light", "Rig"]) assert.ok(model.includes(want), `Model has ${want}: ${model.join(", ")}`);
      const add = await under("Add");
      for (const want of ["Box", "Sphere", "Cylinder", "Draw a shape"]) assert.ok(add.some((a) => a.startsWith(want)), `Add has ${want}`);
      const edit = await under("Edit");
      for (const want of ["Move", "Duplicate", "Repeat", "Delete"]) assert.ok(edit.includes(want), `Edit has ${want}: ${edit.join(", ")}`);
      assert.ok(!edit.includes("Group"), "one shape cannot be grouped, so Group is left out");
      const combine = await under("Combine");
      for (const want of ["Isolate", "Hide"]) assert.ok(combine.includes(want), `Combine has ${want}`);
      const view = await under("View");
      for (const want of ["Fit everything", "Front", "Top", "See through"]) assert.ok(view.includes(want), `View has ${want}`);
      const file = await under("File");
      for (const want of ["Save", "Rename", "Open a file…", "Export STL (3D printing)", "Clear the model", "Maximise", "Close"]) assert.ok(file.includes(want), `File has ${want}: ${file.join(", ")}`);
    });

    await test("Material's controls are in the menu, and a change there changes the shape at once (S-M3)", async () => {
      // Opened afresh at the shape: the File panel the last test opened can lie over the icon row in a small window.
      for (let i = 0; i < 4 && (await menu.count()); i++) { await page.keyboard.press("Escape"); await sleep(100); }
      const at = await canvasCentre(f);
      await page.mouse.click(at.x, at.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await menu.locator(".pa-board-menu-icons > button[data-icon=Material]").click();
      const panel = menu.locator(".pa-board-menu-controls");
      await panel.waitFor({ timeout: 5_000 });
      assert.ok(await panel.getByRole("radio", { name: "Metal" }).count(), "the finishes");
      await panel.getByRole("radio", { name: "Metal" }).click();
      await waitFor("the metal finish", async () => (await doc()).bodies[0].materialType === "metal");
      const rough = panel.getByRole("slider", { name: "Roughness" });
      await rough.focus();
      await page.keyboard.press("End");
      await waitFor("roughness at its top", async () => (await doc()).bodies[0].surface?.roughness === 1);
      assert.ok(await menu.count(), "the menu stays open while its controls are used");
      await shot(page, "3-material");
      await shut();
    });

    await test("closing the menu leaves nothing behind (S-T5)", async () => {
      assert.equal(await page.locator(".pa-board-menu, .pa-board-menu-controls").count(), 0);
      assert.equal(await f.locator('[aria-label$="options"]').count(), 0, "no card was opened in the frame");
    });

    await test("Add ▸ Box adds a box, and Ctrl+Z takes it back (S-S, S-T8)", async () => {
      const c = await canvasCentre(f);
      await page.mouse.click(c.x + 300, c.y - 200, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await under("Add");
      await menu.locator(`${OPEN_PANEL} [role=menuitem]`, { hasText: /^Box/ }).first().click();
      await waitFor("two shapes", async () => (await doc()).bodies.length === 2);
      await (await f.frameElement()).focus();
      await f.locator("body").press("Control+z");
      await waitFor("one shape again", async () => (await doc()).bodies.length === 1);
    });

    await test("Shift+F10 opens the menu from the keyboard, and Ctrl+S saves without the browser's dialog (S-S1)", async () => {
      await f.locator("body").press("Shift+F10");
      await menu.waitFor({ timeout: 5_000 });
      await shut();
      const before = (await app.api("GET", "/api/artifacts")).body as unknown;
      await f.locator("body").press("Control+s");
      await waitFor("a kept copy", async () => JSON.stringify((await app.api("GET", "/api/artifacts")).body) !== JSON.stringify(before), 30_000);
    });

    await test("an entry pinned to the top is still there after a reload (S-M5, S-T4)", async () => {
      const c = await canvasCentre(f);
      await page.mouse.click(c.x + 300, c.y - 200, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await under("View");
      await menu.locator(`${OPEN_PANEL} [role=menuitem]`, { hasText: "Front" }).focus();
      await page.keyboard.press("p");
      await shut();
      await page.reload();
      await page.waitForSelector(".composer", { timeout: 20_000 });
      f = await modeller(page);
      await f.locator("canvas").first().waitFor({ timeout: 30_000 });
      await sleep(2000);
      const c2 = await canvasCentre(f);
      await page.mouse.click(c2.x + 300, c2.y - 200, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      const pinned = await menu.locator(".pa-board-menu-icons > button").evaluateAll((bs) => bs.map((b) => b.getAttribute("title") ?? ""));
      assert.ok(pinned.some((t) => t.startsWith("Front (Pinned)")), `pinned: ${pinned.join(", ")}`);
      await shut();
    });

    await test("Try it: a quick drag pulls a loose part along the ground, held still it is picked up, the menu is its own, and Stop puts everything back exactly (the CSP holds)", async () => {
      const refused: string[] = [];
      page.on("console", (m) => { if (/Content Security Policy|EvalError/.test(m.text())) refused.push(m.text()); });
      const kept = JSON.stringify((await doc()).bodies);
      const at = async () => f.evaluate(async () => {
        const r = await (window as unknown as { craft3d: { execute: (n: string, a: unknown) => Promise<{ result: { trying: boolean; still?: boolean; parts?: Array<{ name: string; at: number[] }> } }> } }).craft3d.execute("ui_try", {});
        return r.result;
      });
      const c = await canvasCentre(f);
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await menu.locator(".pa-board-menu-icons > button[data-icon='Try it']").click();
      await shut();
      await waitFor("the model to come alive", async () => !!(await at()).parts);
      const from = (await at()).parts![0].at;
      await page.mouse.move(c.x, c.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) { await page.mouse.move(c.x + 12 * i, c.y + 6 * i); await sleep(16); }
      await sleep(600);
      await shot(page, "6-try");
      await page.mouse.up();
      const on = (await at()).parts![0].at;
      assert.ok(Math.hypot(on[0]! - from[0]!, on[1]! - from[1]!) > 5 && Math.abs(on[2]! - from[2]!) < 3, `it went along the ground with the pointer: ${from} to ${on}`);
      // Held still first, a hand takes it, and it goes where the hand does.
      const now = await canvasCentre(f);
      await page.mouse.move(now.x, now.y);
      await page.mouse.down();
      await sleep(900);
      for (let i = 1; i <= 12; i++) { await page.mouse.move(now.x, now.y - 10 * i); await sleep(16); }
      await waitFor("the hand to lift it", async () => (await at()).parts![0]!.at[2]! - from[2]! > 5);
      await shot(page, "6-hand");
      await page.mouse.up();
      await waitFor("it to fall again", async () => (await at()).parts![0]!.at[2]! - from[2]! < 2);
      // While it runs the menu has Stop and Start over, and nothing that would change the shapes.
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      const icons = await menu.locator(".pa-board-menu-icons > button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-icon")));
      assert.ok(icons.includes("Stop") && icons.includes("Start over") && !icons.includes("Move"), icons.join(", "));
      const running = await rows();
      assert.ok(!running.some((t) => /^(Add|Edit|Combine|Send to)/.test(t)), running.join(" | "));
      await menu.locator(".pa-board-menu-icons > button[data-icon=Stop]").click();
      await shut();
      await waitFor("it to stop", async () => !(await at()).parts);
      assert.equal(JSON.stringify((await doc()).bodies), kept, "the model is as it was");
      assert.deepEqual(refused, []);
    });

    await test("Strength: a load is put on from the menu, pulled heavier by its arrow, answered in the menu, and Stop leaves the model alone", async () => {
      const kept = JSON.stringify((await doc()).bodies);
      type Found = { testing: boolean; kg?: number; way?: number[]; holdsKg?: number; label?: string; knob?: { x: number; y: number } };
      const found = async () => f.evaluate(async () => {
        const r = await (window as unknown as { craft3d: { execute: (n: string, a: unknown) => Promise<{ result: Found }> } }).craft3d.execute("ui_strength", {});
        return r.result;
      });
      const c = await canvasCentre(f);
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await sections("Model");
      await menu.locator(".pa-board-menu-controls").getByRole("button", { name: "Test its strength" }).click();
      await shut();
      await waitFor("an answer", async () => (await found()).holdsKg !== undefined);
      const first = await found();
      assert.deepEqual(first.way, [0, 0, -1], "it starts as a weight, pushing down");
      const frame = (await page.locator("iframe").last().boundingBox())!;
      const knob = { x: frame.x + first.knob!.x, y: frame.y + first.knob!.y };
      await page.mouse.move(knob.x, knob.y);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) { await page.mouse.move(knob.x, knob.y - 3 * i); await sleep(16); }
      await page.mouse.up();
      await waitFor("a heavier load", async () => ((await found()).kg ?? 0) > first.kg! * 1.1);
      assert.deepEqual((await found()).way, [0, 0, -1], "pulled straight up, it still pushes straight down");
      await shot(page, "7-strength");
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      const running = await rows();
      assert.ok(!running.some((t) => /^(Add|Edit|Combine|Send to)/.test(t)), running.join(" | "));
      await shot(page, "8-strength-menu");
      await sections("Model");
      await shot(page, "9-strength-settings");
      const panel = menu.locator(".pa-board-menu-controls");
      assert.match(await panel.innerText(), /before .+ gives way|No load this way/);
      for (const want of ["It pushes", "Spread over", "Held by"]) assert.ok((await panel.innerText()).includes(want), want);
      await shut();
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await menu.locator(".pa-board-menu-icons > button[data-icon='Stop testing']").click();
      await shut();
      await waitFor("it to stop", async () => !(await found()).testing);
      assert.equal(JSON.stringify((await doc()).bodies), kept, "the model is as it was");
    });

    await test("Take apart and See through are in View, and Try it is somewhere real; putting it back leaves the model and the view alone", async () => {
      const ask = async (name: string, args: unknown = {}) => f.evaluate(async ([n, a]) => {
        const r = await (window as unknown as { craft3d: { execute: (n: string, a: unknown) => Promise<{ result: Record<string, unknown> }> } }).craft3d.execute(n as string, a);
        return r.result;
      }, [name, args] as const);
      await ask("shape_add", { kind: "box", name: "Second", x: 90, y: 40, width: 40, depth: 40, height: 30 });
      await waitFor("a second shape", async () => (await doc()).bodies.length > 1);
      const kept = JSON.stringify((await doc()).bodies);
      const c = await canvasCentre(f);
      const open = async () => { await page.mouse.click(c.x, c.y, { button: "right" }); await menu.waitFor({ timeout: 5_000 }); };
      await open();
      await under("View");
      const view = await menu.locator(`${OPEN_PANEL} [role=menuitem]`).allTextContents();
      assert.match(view[0]!, /^See through/);
      assert.match(view[1]!, /^Take apart/);
      await menu.locator(`${OPEN_PANEL} [role=menuitem]`).filter({ hasText: "Take apart" }).click();
      await waitFor("it to come apart", async () => (await ask("ui_apart")).apart === true);
      await sleep(900);
      await shot(page, "10-apart");
      await open();
      const running = await rows();
      const icons = await menu.locator(".pa-board-menu-icons > button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-icon")));
      assert.ok(icons.includes("Put back together") && icons.includes("See through") && !icons.includes("Move") && !icons.includes("Try it"), icons.join(", "));
      assert.ok(!running.some((t) => /^(Add|Edit|Combine|Send to)/.test(t)), running.join(" | "));
      await sections("Model");
      const panel = menu.locator(".pa-board-menu-controls");
      for (const want of ["How far", "Into"]) assert.ok((await panel.innerText()).includes(want), want);
      await shot(page, "11-apart-settings");
      await shut();
      await f.locator("canvas").first().focus().catch(() => undefined);
      await page.keyboard.press("Escape");
      await waitFor("it to be whole", async () => (await ask("ui_apart")).apart === false);
      await ask("ui_try", { on: true });
      await waitFor("the surroundings", async () => (await ask("ui_try")).around === "bench");
      await sleep(1500);
      await shot(page, "12-bench");
      await open();
      await sections("Model");
      assert.ok((await panel.innerText()).includes("Around it"));
      await shut();
      await ask("ui_try", { around: "none" });
      await waitFor("nothing round it", async () => (await ask("ui_try")).around === null);
      await ask("ui_try", { on: false, around: "auto" });
      await sleep(700);
      assert.equal(JSON.stringify((await doc()).bodies), kept, "the model is as it was");
      await ask("shape_delete", { ids: [JSON.parse(kept).at(-1).id] });
      await waitFor("one shape again", async () => (await doc()).bodies.length === 1);
    });

    await test("Made of: a kind is chosen, then a grade of it, and only that kind's grades are on show", async () => {
      const panel = menu.locator(".pa-board-menu-controls");
      const c = await canvasCentre(f);
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await sections("Shape");
      const made = async () => ((await doc()).bodies[0] as unknown as { physical?: { madeOf?: string } }).physical?.madeOf;
      await panel.getByRole("radio", { name: "Stainless steel", exact: true }).click();
      await waitFor("a stainless steel", async () => (await made())?.startsWith("stainless") === true);
      assert.equal(await panel.getByRole("radio", { name: /PLA/ }).count(), 0, "no plastics among the steels");
      await panel.getByRole("radio", { name: /316/ }).click();
      await waitFor("316", async () => (await made()) === "stainless-316");
      await shot(page, "13-made-of");
      await shut();
    });

    await test("File, Render a picture: a large PNG is made in the background while the view goes on answering", async () => {
      for (let i = 0; i < 4 && (await menu.count()); i++) { await page.keyboard.press("Escape"); await sleep(100); }
      const c = await canvasCentre(f);
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      const file = await under("File");
      assert.ok(file.includes("Render a picture (PNG)"), `File has it: ${file.join(", ")}`);
      const saved = page.waitForEvent("download", { timeout: 90_000 });
      saved.catch(() => undefined);
      await menu.locator(`${OPEN_PANEL} [role=menuitem]`).filter({ hasText: "Render a picture" }).click();
      // As text: the page has none of the names a compiled function would want.
      const longest = Number(await f.evaluate("new Promise((done) => { let last = performance.now(), most = 0, n = 0; (function tick() { const now = performance.now(); most = Math.max(most, now - last); last = now; if (++n < 60) setTimeout(tick, 5); else done(most); })(); })"));
      assert.ok(longest < 1500, `the window never stopped for long: ${longest} ms`);
      const png = fs.readFileSync((await (await saved).path())!);
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1920, 1440]);
      if (shots) fs.writeFileSync(path.join(shots, "14-render.png"), png);
    });

    await test("Form and Machine: the menu follows the pick, the person can say which, and both sides have something to start from", async () => {
      const ask = async (name: string, args: unknown = {}) => f.evaluate(async ([n, a]) => (window as unknown as { craft3d: { execute: (n: string, a: unknown) => Promise<{ ok: boolean; error?: string }> } }).craft3d.execute(n as string, a), [name, args] as const);
      const bodies = async () => (await doc()).bodies as Array<{ id: string; name: string; mesh?: unknown }>;
      const open = async () => { const c = await canvasCentre(f); await page.mouse.click(c.x, c.y, { button: "right" }); await menu.waitFor({ timeout: 5_000 }); };
      const icons = () => menu.locator(".pa-board-menu-icons > button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-icon")));
      const before = (await bodies()).length;
      await open();
      await sections("Shape");
      const panel = menu.locator(".pa-board-menu-controls");
      await panel.getByRole("button", { name: "Add the gear" }).click();
      await shut();
      await waitFor("the gear", async () => (await bodies()).length === before + 1);
      assert.ok((await ask("ui_view", { view: "fit" })).ok);
      const gear = (await bodies()).at(-1)!;
      await waitFor("the menu to be a machine's", async () => { await open(); const has = await icons(); if (has.includes("Made of") && !has.includes("Hair")) return true; await shut(); return false; });
      await shot(page, "10-machine");
      const model = await sections("Model");
      assert.ok(model.includes("Joints") && !model.includes("Rig"), model.join(", "));
      const clays = (list: string[]) => list.filter((x) => / of clay/.test(x)).length;
      assert.equal(clays(await under("Add")), 0, "no clay among machine parts");
      await under("View");
      await menu.getByRole("menuitem", { name: "Form: clay, hair, skeletons", exact: true }).click();
      await shut();
      await waitFor("the choice to be kept", async () => (await doc() as { way?: string }).way === "form");
      await open();
      await shot(page, "11-form");
      const form = await sections("Model");
      assert.ok(form.includes("Rig") && !form.includes("Strength"), form.join(", "));
      assert.equal(clays(await under("Add")), 4);
      await under("View");
      await menu.getByRole("menuitem", { name: "Follow what I pick", exact: true }).click();
      await shut();
      await waitFor("the choice to be let go", async () => !(await doc() as { way?: string }).way);
      assert.ok((await ask("shape_delete", { ids: [gear.id] })).ok);
      await waitFor("the gear to go", async () => (await bodies()).length === before);
    });

    await test("Checks, Versions, Comments and Drawing work from the menu: a note is left on the shape, and a kept version is gone back to", async () => {
      const panel = menu.locator(".pa-board-menu-controls");
      const c = await canvasCentre(f);
      const model = async () => {
        await page.mouse.click(c.x, c.y, { button: "right" });
        await menu.waitFor({ timeout: 5_000 });
        await sections("Model");
      };
      const files = async () => ((await doc()) as { design?: { files: Record<string, string> } }).design?.files ?? {};
      const height = async () => (await doc()).bodies.map((b) => (b as unknown as { extrusionHeight: number }).extrusionHeight);

      await model();
      assert.equal(await panel.locator('[data-menu-section="Comments"]').count(), 0, "no notes, so no list of them");
      await panel.getByRole("textbox", { name: "Keep it as it is now, called" }).fill("First");
      await page.keyboard.press("Enter");
      await waitFor("the version", async () => Object.keys(await files()).some((k) => k.startsWith("versions/")));
      const first = await height();
      await panel.getByRole("button", { name: "Lay it out on a print bed" }).click();
      await waitFor("the layout", async () => /It fits|Not everything fits/i.test(await panel.innerText()));
      await shot(page, "12-checks");
      await shut();

      // Changed after it was kept, then back.
      await f.evaluate(async () => {
        const app = (window as unknown as { craft3d: { execute: (n: string, a: unknown) => Promise<{ ok: boolean; result: { bodies?: { id: string }[] } }> } }).craft3d;
        const { result } = await app.execute("scene_get", {});
        const id = (result as { shapes?: { id: string }[]; bodies?: { id: string }[] }).shapes?.[0]?.id ?? result.bodies![0].id;
        return app.execute("shape_set", { id, height: 77 });
      });
      await waitFor("the change", async () => (await height()).includes(77));
      await model();
      await panel.getByRole("button", { name: /Go back to this/ }).first().click();
      await waitFor("the first version", async () => JSON.stringify(await height()) === JSON.stringify(first));
      await shut();

      // A note: View, Leave a comment, a press on the shape, the words, Enter.
      const kept = JSON.stringify((await doc()).bodies);
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await under("View");
      await menu.locator(`${OPEN_PANEL} [role=menuitem]`).filter({ hasText: "Leave a comment" }).click();
      await waitFor("the word to press a spot", async () => (await f.getByRole("status").innerText()).includes("Press the spot"));
      await page.mouse.click(c.x, c.y);
      const box = f.locator("textarea");
      await box.waitFor({ timeout: 5_000 });
      await shot(page, "13-comment");
      await box.fill("Round this corner");
      await box.press("Enter");
      await waitFor("the note", async () => ((await files())["comments.json"] ?? "").includes("Round this corner"));
      assert.equal(await box.count(), 0, "and its box is gone");
      assert.equal(JSON.stringify((await doc()).bodies), kept, "the shapes are as they were");
      await model();
      assert.ok((await panel.innerText()).includes("Round this corner"));
      await panel.getByRole("button", { name: /Mark done/ }).click();
      await waitFor("it to be done", async () => /"resolved":\s*true/.test((await files())["comments.json"] ?? ""));

      const shapes = (await doc()).bodies.length;
      await panel.locator('[data-menu-section="Drawing"] input[type=file]').setInputFiles({ name: "plate.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40mm" viewBox="0 0 40 20"><rect width="40" height="20"/></svg>') });
      await waitFor("the drawing", async () => (await doc()).bodies.length === shapes + 1);
      await shut();
      await page.keyboard.press("Control+z");
      await waitFor("Undo to take it out", async () => (await doc()).bodies.length === shapes);
    });

    await test("Delete and Clear the model do it at once, and one Undo brings it back: no question for what can be undone", async () => {
      const before = (await doc()).bodies.length;
      const c = await canvasCentre(f);
      await page.mouse.click(c.x, c.y);
      await sleep(400);
      await page.keyboard.press("Delete");
      await waitFor("the shape to go", async () => (await doc()).bodies.length < before);
      await waitFor("the notice", async () => (await f.getByRole("status").innerText()).includes("Undo brings it back"));
      await page.keyboard.press("Control+z");
      await waitFor("the shape to be back", async () => (await doc()).bodies.length === before);
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await under("File");
      await menu.locator(`${OPEN_PANEL} [role=menuitem]`).filter({ hasText: "Clear the model" }).click();
      await waitFor("the model to be empty", async () => (await doc()).bodies.length === 0);
      await f.locator("canvas").first().focus().catch(() => undefined);
      await page.keyboard.press("Control+z");
      await waitFor("the model to be back", async () => (await doc()).bodies.length === before);
      assert.equal(await f.getByRole("alertdialog").count(), 0);
    });
    await test("Try it: a tap on a part that turns opens its menu, it runs and stops, and somebody stands beside it and lends their eyes", async () => {
      type Tried = { trying: boolean; joints?: Array<{ name: string; speed?: number; at?: number }>; person?: { posture: string; says: string; eyes: boolean } };
      const ask = async (name: string, args: unknown = {}) => f.evaluate(async ([n, a]) => {
        const r = await (window as unknown as { craft3d: { execute: (n: string, a: unknown) => Promise<{ ok: boolean; error?: string; result: unknown }> } }).craft3d.execute(n as string, a);
        return r;
      }, [name, args] as const);
      const tried = async () => (await ask("ui_try")).result as Tried;
      await ask("doc_clear");
      const ids: Record<string, string> = {};
      const made = async (args: { name: string; [more: string]: unknown }) => { const r = await ask("shape_add", args); assert.ok(r.ok, r.error); ids[args.name] = (r.result as { id: string }).id; };
      await made({ kind: "cylinder", name: "post", x: 0, y: 0, width: 40, depth: 40, height: 60 });
      await made({ kind: "cylinder", name: "table", x: 0, y: 0, elevation: 62, width: 300, depth: 300, height: 40 });
      for (const [name, args] of [["physics_set", { ids: [ids.post], fixed: true }], ["joint_set", { a: ids.table, b: ids.post, kind: "hinge", at: { x: 0, y: 0, z: 62 }, axis: "z" }], ["ui_view", { view: "iso" }]] as const) { const r = await ask(name, args); assert.ok(r.ok, `${name}: ${r.error}`); }
      await waitFor("the model to be kept", async () => { const b = (await doc()).bodies; return b.length === 2 && b[0]!.name === "post"; });
      const kept = JSON.stringify((await doc()).bodies);
      assert.ok((await ask("ui_try", { on: true })).ok);
      await waitFor("it to come alive", async () => !!(await tried() as { parts?: unknown }).parts);
      await sleep(900);
      const tap = async () => { const c = await canvasCentre(f); await page.mouse.click(c.x, c.y); await menu.waitFor({ timeout: 5_000 }); };
      const press = async (row: string) => { await menu.locator(`.pa-board-menu-icons > button[data-icon="${row}"]`).click({ timeout: 5_000 }); await shut(); };
      // A part on a joint is still worked by hand: dragged round its middle, it turns.
      const drawn = JSON.stringify((await tried()).joints);
      const grip = await canvasCentre(f);
      await page.mouse.move(grip.x + 40, grip.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) { await page.mouse.move(grip.x + 40, grip.y + 6 * i); await sleep(16); }
      await waitFor("the hand to turn it", async () => JSON.stringify((await tried()).joints) !== drawn);
      await page.mouse.up();
      await tap();
      await press("Turn it over");
      const turned = async () => JSON.stringify((await tried()).joints);
      const before = await turned();
      await waitFor("the table to turn", async () => (await turned()) !== before);
      await tap();
      await press("Stand someone beside it");
      await waitFor("somebody beside it", async () => (await tried()).person?.posture === "stands");
      await shot(page, "7-person");
      // The view has made room for them, so the middle may be bare: the menu has it there too.
      const c = await canvasCentre(f);
      await page.mouse.click(c.x, c.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await press("Look through their eyes");
      await waitFor("their eyes", async () => !!(await tried()).person?.eyes);
      await ask("ui_try", { person: "none", on: false });
      await waitFor("it to stop", async () => !(await tried() as { parts?: unknown }).parts);
      assert.equal(JSON.stringify((await doc()).bodies), kept, "the model is as it was");
      // What the joint carried while it ran is a load to test with.
      const strength = async () => (await ask("ui_strength")).result as { kg?: number; holdsKg?: number };
      assert.ok((await ask("ui_select", { ids: [ids.post] })).ok);
      await ask("ui_strength", { on: true });
      await waitFor("an answer", async () => (await strength()).holdsKg !== undefined);
      // The view had stepped back for the person: it has come in again, so the load on a small model is in the middle of it.
      const tall = await f.evaluate(() => window.innerHeight);
      const seen = ((await ask("ui_strength")).result as { knob: { y: number } }).knob.y / tall;
      assert.ok(seen > 0.25 && seen < 0.65, `the load shows ${seen} of the way down`);
      const first = (await strength()).kg!;
      const mid = await canvasCentre(f);
      await page.mouse.click(mid.x, mid.y, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
      await sections("Model");
      const panel = menu.locator(".pa-board-menu-controls");
      assert.match(await panel.innerText(), /As hard as when it was tried/i);
      await shot(page, "14-carried");
      await panel.locator("select, [role=radio], button").filter({ hasText: /hinge/i }).first().click();
      await waitFor("the joint's load", async () => { const now = (await strength()).kg; return now !== undefined && Math.abs(now - first) > 0.01; });
      await shut();
      await shot(page, "15-carried-on");
      await ask("ui_strength", { on: false });
    });
    await page.close();

    await test("on a phone it is a piece too, and a finger held still on the shape opens its menu (S-X7, MD-8)", async () => {
      const ctx: BrowserContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: shots ? 3 : 1 });
      const phone = await ctx.newPage();
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector('.pw-engine[data-engine="cad"] .pdf-window', { timeout: 20_000 });
      assert.equal(await phone.locator('.pw-engine[data-engine="cad"] .pdf-bar').count(), 0, "no window bar on a phone");
      const pf = await modeller(phone);
      await pf.locator("canvas").first().waitFor({ timeout: 30_000 });
      await sleep(2500);
      assert.equal(await pf.locator('[aria-label="Tools"]').count(), 0, "no tool rail");
      await shot(phone, "4-phone-rest");
      const at = (await (await pf.frameElement()).boundingBox())!;
      const cdp = await ctx.newCDPSession(phone);
      const point = [{ x: at.x + at.width / 2, y: at.y + at.height / 2, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point });
      await sleep(900);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      const pmenu = phone.locator(".pa-board-menu");
      await pmenu.waitFor({ timeout: 5_000 });
      const top = (await groupNames(pmenu)).join(" | ");
      assert.match(top, /Edit/, "the shape under the finger was picked");
      const edit = await (async () => {
        await (await groupRow(pmenu, /^Edit/)).dispatchEvent("click");
        return pmenu.locator(`${OPEN_PANEL} [role=menuitem]`).allTextContents();
      })();
      assert.ok(edit.some((t) => t.startsWith("Pick several")), "a phone picks several from the menu, not by holding");
      await shot(phone, "5-phone-menu");
      // The picked shape has its arrow, dots and ring now: a finger held still on one of those opens the menu as well.
      const away = async () => { for (let i = 0; i < 3 && (await pmenu.count()); i++) { await phone.keyboard.press("Escape"); await sleep(150); } };
      const height = (await doc()).bodies[0];
      for (const up of [0.03, 0.06, 0.09, 0.12]) {
        await away();
        const y = at.y + at.height * (0.5 - up);
        assert.equal(await phone.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.tagName, [point[0]!.x, y]), "IFRAME");
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...point[0]!, y }] });
        // While the finger is still down: a held finger opens it after half a second, and a busy page a little after that.
        await waitFor(`the menu, held ${Math.round(up * 100)}% above the middle`, async () => (await pmenu.count()) === 1, 8_000);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      }
      assert.deepEqual((await doc()).bodies[0], height, "and nothing was pulled by it");
      // While it is tried a finger held still on a loose part takes hold of it instead, and no menu comes.
      await pmenu.getByRole("button", { name: "Close the menu" }).tap();
      await pmenu.waitFor({ state: "detached", timeout: 30_000 });
      const tool = async (name: string, args: unknown = {}) => pf.evaluate(async ([n, a]) => (await (window as unknown as { craft3d: { execute: (n: string, a: unknown) => Promise<{ result: unknown }> } }).craft3d.execute(n as string, a)).result, [name, args] as const);
      const ask = async (args: unknown) => (await tool("ui_try", args)) as { parts?: Array<{ at: number[] }>; held?: string; by?: string };
      await tool("doc_clear");
      await tool("shape_add", { kind: "box", name: "Brick", x: 0, y: 0, width: 80, depth: 80, height: 80 });
      // It is smaller than what was there: brought to the middle, where the finger will be.
      await tool("ui_view", { view: "fit" });
      await sleep(900);
      await ask({ on: true });
      await waitFor("the model to come alive", async () => !!(await ask({})).parts);
      await sleep(600);
      const stood = (await ask({})).parts![0]!.at[2]!;
      assert.equal(await pmenu.count(), 0, "no menu is open before the finger comes down");
      // What the browser made of the finger, in order, for when it is not what is expected.
      await pf.evaluate(() => {
        const [seen, began] = [((window as unknown as { finger: string[] }).finger = []) as string[], performance.now()];
        for (const kind of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture", "contextmenu"]) {
          window.addEventListener(kind, (e) => { const p = e as PointerEvent; seen.push(`${Math.round(performance.now() - began)} ms ${kind} ${p.pointerType} #${p.pointerId}${p.isPrimary ? "" : " (not the first finger)"} on ${(p.target as Element).tagName} at ${Math.round(p.clientX)},${Math.round(p.clientY)} of ${window.innerWidth} x ${window.innerHeight}`); }, { capture: true });
        }
      });
      // Where the middle is now: the chat has made room for a menu and come back since it was first looked up.
      const mid = (await (await pf.frameElement()).boundingBox())!;
      const held = [{ ...point[0]!, x: mid.x + mid.width / 2, y: mid.y + mid.height / 2 }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: held });
      const then: string[] = [];
      for (const began = Date.now(); Date.now() - began < 1000; await sleep(120)) { const now = await ask({}); then.push(`${Date.now() - began} ms ${now.held ? `${now.held} held by ${now.by}` : "nothing held"}${(await pmenu.count()) ? ", a menu" : ""}`); }
      const finger = () => pf.evaluate(() => (window as unknown as { finger: string[] }).finger.join("; "));
      assert.equal(await pmenu.count(), 0, `the finger is holding the part, not asking for a menu. ${then.join("; ")}. ${await finger()}`);
      assert.equal((await ask({})).by, "the hand", `${then.join("; ")}. ${await finger()}`);
      for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...held[0]!, y: held[0]!.y - 8 * i }] }); await sleep(16); }
      await waitFor("the hand to lift it", async () => (await ask({})).parts![0]!.at[2]! - stood > 5);
      await shot(phone, "8-phone-hand");
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await ask({ on: false });
      await ctx.close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
