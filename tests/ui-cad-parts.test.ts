/**
 * The 3D piece's Parts and Library (a desktop), in its menu since the parts pane went (MD-6): Objects and Shapes by name, the
 * Library beside them, and editing inside a group. A library copy is independent: ordinary shapes that nothing follows.
 *
 * Needs the app and the 3D modeller built (npm run build).
 *
 *   npx tsx tests/ui-cad-parts.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { OPEN_PANEL, groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

interface Body { id: string; name: string; groupId?: string; instanceOf?: string }
interface Group { id: string; name: string; libraryId?: string; place?: unknown; bodyIds: string[] }

async function waitFor(what: string, ok: () => Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await ok().catch(() => false)) return;
    await sleep(200);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/autora-3d/index.html")) { console.log("  skip  the modeller is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const s = await app.newSession("Parts", "build");
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".composer", { timeout: 20_000 });

    const guard = (req: { system: string }) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : null;
    const run = async (said: string, calls: Array<{ name: string; args: Record<string, unknown> }>) => {
      let n = 0;
      app.decide = (req) => guard(req) ?? (n < calls.length && req.tools.includes(calls[n].name) ? { tools: [calls[n++]] } : req.tools.length ? { text: "Done." } : { text: "SKIP" });
      await app.turn(s, said, 240_000);
    };
    const doc = async () => (await app.api("GET", `/api/cad/${s}/doc`)).body.doc as { bodies: Body[]; groups: Group[]; library: Array<{ id: string; name: string }> };

    // One batch, so the window takes the three shapes as one change.
    const add = (name: string, x: number, w: number, h: number) => ({ tool: "shape_add", args: { kind: "box", width: w, depth: w, height: h, x, name } });
    await run("two blocks and a peg", [{ name: "cad_batch", args: { commands: [add("Left", 0, 20, 10), add("Right", 40, 20, 10), add("Peg", 100, 10, 30)] } }]);
    const ids = (await doc()).bodies.filter((b) => b.name !== "Peg").map((b) => b.id);
    await run("group the blocks", [{ name: "cad_group_create", args: { ids, name: "Pair" } }]);
    for (let i = 0; i < 200 && !page.frames().some((f) => f.url().includes("/autora-3d/")); i++) await sleep(100);
    await sleep(4000);
    const f = (): Frame => page.frames().find((fr) => fr.url().includes("/autora-3d/"))!;

    const menu = page.locator(".pa-board-menu");
    /** The menu, opened on empty space in the model (nothing picked by it). */
    const open = async () => {
      if (await menu.count()) return;
      const box = (await (await f().frameElement()).boundingBox())!;
      await page.mouse.click(box.x + box.width - 30, box.y + 30, { button: "right" });
      await menu.waitFor({ timeout: 5_000 });
    };
    /** The menu with `label` among its groups: the frame sends what it holds as the model comes in, so a menu opened before
        then is opened again. */
    const openWith = async (label: string) => {
      let button = menu.locator(".pa-board-menu-main > button", { hasText: new RegExp(`^${label}`) }).first();
      await waitFor(`${label} in the model's menu`, async () => {
        await open();
        await sleep(300);
        button = await groupRow(menu, new RegExp(`^${label}`));
        if (await button.count()) return true;
        await shut();
        return false;
      }, 30_000);
      return button;
    };
    const shut = async () => {
      for (let i = 0; i < 3 && (await menu.count()); i++) { await page.keyboard.press("Escape"); await sleep(150); }
    };
    /** The settings group each panel is in (CadWindow.tsx, SETTINGS). */
    const GROUP_OF: Record<string, string> = { Parts: "Model", Library: "Model", Properties: "Shape" };
    /** One of the menu's settings, opened beside it: its own part of its group's sheet. */
    const panel = async (label: string) => {
      await (await openWith(GROUP_OF[label] ?? label)).click();
      const p = menu.locator(`.pa-board-menu-controls [data-menu-section="${label}"]`);
      await p.waitFor({ timeout: 5_000 });
      return p;
    };
    const list = (p: ReturnType<typeof menu.locator>, label: string) => p.locator(".pa-menu-list").filter({ has: page.locator(".pa-cap", { hasText: new RegExp(`^${label}$`) }) });
    const row = (p: ReturnType<typeof menu.locator>, label: string, name: string) => list(p, label).locator("li").filter({ has: page.locator("span", { hasText: new RegExp(`^${name}$`) }) });

    await test("Parts lists each object and each shape by name", async () => {
      const p = await panel("Parts");
      assert.equal(await list(p, "Objects").locator("li").count(), 1, "one object");
      assert.ok(await row(p, "Objects", "Pair").count());
      assert.ok(await row(p, "Shapes", "Peg").count(), "the loose shape");
    });

    await test("a click picks a part, and the picked shape is named in Properties", async () => {
      const p = await panel("Parts");
      await row(p, "Shapes", "Peg").locator("button").first().click();
      // The menu stays open, and Properties joins it for the picked shape (a right-click on empty space would pick nothing).
      const props = await panel("Properties");
      const name = props.getByLabel("Name", { exact: true });
      await name.fill("Dowel");
      await name.press("Enter");
      await waitFor("the new shape name", async () => (await doc()).bodies.some((b) => b.name === "Dowel"));
      await shut();
    });

    await test("an object is named in Parts once it is picked", async () => {
      const p = await panel("Parts");
      await row(p, "Objects", "Pair").locator("button").first().click();
      const name = p.getByLabel("Object name");
      await name.waitFor({ timeout: 5_000 });
      await name.fill("Twins");
      await name.press("Enter");
      await waitFor("the new object name", async () => (await doc()).groups.some((g) => g.name === "Twins"));
      await shut();
    });

    await test("both can be kept in the library, and a click adds an independent copy", async () => {
      let p = await panel("Parts");
      await row(p, "Objects", "Twins").getByRole("button", { name: "Save to library" }).click();
      await waitFor("one library object", async () => (await doc()).library.length === 1);
      await shut();
      p = await panel("Parts");
      await row(p, "Shapes", "Dowel").getByRole("button", { name: "Save to library" }).click();
      await waitFor("two library objects", async () => (await doc()).library.length === 2);
      assert.equal((await doc()).groups.filter((g) => g.libraryId).length, 0, "saving leaves the shapes as they were");
      await shut();
      const before = await doc();
      const lib = await panel("Library");
      await lib.locator(".pa-menu-list li").filter({ has: page.locator("span", { hasText: /^Twins$/ }) }).locator("button").first().click();
      await waitFor("the copy", async () => (await doc()).bodies.length === before.bodies.length + 2);
      const after = await doc();
      assert.ok(after.bodies.every((b) => !b.instanceOf), "no shape follows the library");
      assert.ok(after.groups.every((g) => !g.libraryId && !g.place), "no group is linked");
      await shut();
    });

    await test("Edit inside a group shows it in the menu, and Exit group comes back", async () => {
      const p = await panel("Parts");
      await row(p, "Objects", "Twins").first().getByRole("button", { name: "Edit inside" }).click();
      // Still the same menu: its Edit group now has Exit group.
      await (await groupRow(menu, /^Edit/)).first().click();
      const exit = menu.locator(`${OPEN_PANEL} [role=menuitem]`, { hasText: "Exit group" });
      await exit.waitFor({ timeout: 5_000 });
      await exit.click();
      await waitFor("the frame to leave the group", async () => !(await f().evaluate(() => document.body.innerText)).includes("Editing inside"), 10_000);
      await open();
      // Out of the group with nothing picked, Edit has nothing to offer and is left out (S-M6).
      const edit = (await groupRow(menu, /^Edit/));
      if (await edit.count()) {
        await edit.first().click();
        await sleep(300);
        assert.equal(await menu.locator(`${OPEN_PANEL} [role=menuitem]`, { hasText: "Exit group" }).count(), 0, "out of the group");
      }
      await shut();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
