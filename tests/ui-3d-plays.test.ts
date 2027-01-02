/**
 * Try it's own choices in the 3D menu: which of the design's scenes plays, and a graph of what a joint does, drawn only once it is
 * asked for; and Make it: the cut list, and the files to cut from.
 *
 * Needs the app and the modeller built (npm run build). `CAD_SHOTS=<dir>` also writes screenshots there.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Frame } from "playwright-core";
import { exampleFiles } from "../autora-3d/src/project/examples.js";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
async function waitFor(what: string, ok: () => Promise<boolean>, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await ok().catch(() => false)) return;
  throw new Error(`timed out waiting for ${what}`);
}

async function main() {
  if (!fs.existsSync(CHROME) || !fs.existsSync("dist/autora-3d/index.html")) { console.log("  skip  no browser, or the modeller is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const s = await app.newSession("Winch", "build");
    const files = exampleFiles("winch");
    const run = files["run.tab.json"] as { scenes: Record<string, unknown>[] };
    files["run.tab.json"] = { ...run, scenes: [...run.scenes, { title: "One turn back", duration: 2, steps: [{ t: 0, for: 2, drive: "crank", to: -360, most: "12 N·m" }] }] };
    assert.equal((await app.api("PUT", `/api/cad/${s}/doc`, { doc: (await app.api("GET", `/api/cad/${s}/doc`)).body.doc })).status, 200);
    let calls = [{ name: "cad_design_set", args: { files } }];
    app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : calls.length && req.tools.includes(calls[0].name) ? { tools: [calls.shift()!] } : req.tools.length ? { text: "Done." } : { text: "SKIP" });
    await app.turn(s, "a winch", 60_000);
    calls = [];
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: process.env.CAD_SHOTS ? 2 : 1, acceptDownloads: true });
    await page.goto(`${app.base}/?session=${s}`);
    let f: Frame | undefined;
    await waitFor("the modeller", async () => !!(f = page.frames().find((fr) => fr.url().includes("/autora-3d/"))), 40_000);
    await f!.locator("canvas").first().waitFor({ timeout: 30_000 });
    const ask = async <T>(name: string, args: unknown = {}) => f!.evaluate(([n, a]) => (window as unknown as { craft3d: { execute: (n: string, a: unknown) => Promise<{ ok: boolean; error?: string; result: unknown }> } }).craft3d.execute(n as string, a), [name, args] as const).then((r) => { assert.ok(r.ok, `${name}: ${r.error}`); return r.result as T; });
    await waitFor("the winch", async () => (await ask<{ shapes: unknown[] }>("scene_get")).shapes.length > 3, 40_000);
    await sleep(1000);
    const shot = async (name: string) => { if (process.env.CAD_SHOTS) await page.screenshot({ path: path.join(process.env.CAD_SHOTS, `${name}.png`) }); };
    const menu = page.locator(".pa-board-menu");
    const panel = menu.locator(".pa-board-menu-controls");
    const open = async () => {
      const box = (await (await f!.frameElement()).boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
      await menu.waitFor({ timeout: 10_000 });
      await (await groupRow(menu, /^Model/)).click();
      await panel.waitFor({ timeout: 10_000 });
    };
    type Tried = { time?: number; joints?: { id: string; value: number }[]; graphs?: { id: string; label: string }[] };
    const crank = async () => { const t = await ask<Tried>("ui_try"); const id = t.graphs?.find((g) => /^Angle of .*crank/i.test(g.label))?.id.slice(3); return t.joints?.find((j) => j.id === id)?.value ?? 0; };

    await test("the scene picked in the menu is the one that plays, and there is no graph until one is asked for", async () => {
      await open();
      await panel.locator('[data-control="scene"]').getByRole("radio", { name: "One turn back" }).click();
      assert.equal(await panel.locator('[data-control="graph"]').count(), 0, "nothing runs, so there is nothing to follow");
      await ask("ui_try", { on: true });
      await waitFor("it to turn back", async () => (await crank()) < -90, 40_000);
      assert.equal(await panel.locator(".pa-menu-graph").count(), 0);
    });

    await test("a graph of the crank's angle goes on as it turns, and says what it reads under the pointer", async () => {
      await panel.locator('[data-control="graph"]').getByText(/^Angle of .*crank/i).click();
      const graph = panel.locator(".pa-menu-graph");
      await graph.locator(".is-line").waitFor({ timeout: 10_000 });
      await graph.scrollIntoViewIfNeeded();
      const line = async () => (await graph.locator(".is-line").getAttribute("d"))!;
      const was = await line();
      assert.ok(was.split("L").length > 5, "what came before it was asked for is there too");
      await panel.locator('[data-control="scene"]').getByRole("radio", { name: "Four turns of the handle" }).click();
      await waitFor("it to go the other way", async () => (await crank()) > 90, 40_000);
      await waitFor("the line to follow", async () => (await line()) !== was);
      assert.match(await graph.innerText(), /°/);
      const box = (await graph.locator("svg").boundingBox())!;
      await page.mouse.move(box.x + 20, box.y + 20);
      await waitFor("what it read then", async () => /s ago/.test(await graph.innerText()));
      await shot("20-graph");
      await ask("ui_try", { on: false });
      await waitFor("it to go", async () => (await graph.count()) === 0);
    });

    await test("Make it says what to cut and how it goes together, and gives the cut files", async () => {
      const make = panel.locator('[data-menu-section="Make it"]');
      await make.getByRole("button", { name: "What to cut, and how it goes together" }).click();
      await waitFor("the list", async () => /Putting it together/i.test(await panel.innerText()));
      await shot("21-make");
      const down = page.waitForEvent("download", { timeout: 10_000 });
      await make.getByRole("button", { name: "Cut list (spreadsheet)" }).click();
      const csv = fs.readFileSync((await (await down).path())!, "utf8");
      assert.match(csv, /^Count,Part,How,Material/);
      assert.match(csv, /drum/i);
    });
    console.log(`\n${passed} passed`);
  } finally {
    await browser.close();
    await app.stop();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
