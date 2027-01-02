/**
 * A native piece's right-click menu (src/components/panacea/SurfaceMenu.tsx; docs/PANACEA-SPEC.md sections 4-5, S-K6), in
 * a real browser: a right-click on a photo gives its icons (Auto fix, Before and after, Light, Colour...), its settings groups
 * whose real controls open beside the list and set the picture there, Ask Autora, and Close, which asks first. A table and a
 * board get theirs. The first piece that ever lands says once where its tools are.
 *
 *   npx tsx tests/ui-surface-menu.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { workspaceReady } from "./ui-workspace-ready";
import { CHROME } from "./chrome";
import { groupNames, groupRow, openAll } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

function png(w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (w * 3 + 1) + 1 + x * 3; raw[i] = 40 + (x % 120); raw[i + 1] = 60 + (y % 90); raw[i + 2] = 110; }
  const crc = (b: Buffer) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const CSV = "Month\tRegion\tRevenue\n2024-01\tEU\t120\n2024-01\tUS\t200\n2024-02\tEU\t150\n";

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const s = await app.newSession("Piece menu", "build");
    const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    assert.equal((await app.api("POST", `/api/panacea/${s}/open`)).status, 200);
    await page.waitForSelector(".pa-board");
    await workspaceReady(page, { blank: true });
    const doc = async () => (await app.api("GET", `/api/panacea/${s}/doc`)).body.doc;
    const until = async (what: string, fn: () => Promise<boolean>, ms = 10_000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(120); }
      throw new Error(`timed out: ${what}`);
    };

    const data = png(320, 200).toString("base64");
    await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], "sunset.png", { type: "image/png" }));
      const board = document.querySelector(".pa-board")!;
      const r = board.getBoundingClientRect();
      board.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + r.width * 0.5, clientY: r.top + 260 }));
    }, data);
    await page.waitForSelector(".pa-surface.is-image canvas");
    await until("the server has it", async () => (await doc()).surfaces.length === 1);
    const photo = (await doc()).surfaces[0];
    const menu = page.getByRole("menu", { name: photo.title, exact: true });

    await test("the first piece that ever lands says once where its tools are, and goes on its own (S-A6)", async () => {
      await page.locator(".pa-first-hint", { hasText: "Right-click for tools" }).waitFor({ timeout: 5000 });
      await until("kept with the profile", async () => typeof (await app.api("GET", "/api/panacea/profile")).body.profile.hinted === "number");
      await page.locator(".pa-first-hint").waitFor({ state: "detached", timeout: 8000 });
    });

    await test("a right-click on a photo gives its own menu at the pointer: its icons, its settings, Ask, and the File group", async () => {
      const b = (await page.locator(".pa-surface.is-image .pa-surface-body").boundingBox())!;
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: "right" });
      await menu.waitFor();
      assert.equal(await page.getByRole("menu", { name: "Board", exact: true }).count(), 0, "not the board's menu");
      // Ask Autora is the field at the very top of the menu, with the caret in it, not an entry among the groups.
      assert.equal(await menu.getByRole("textbox", { name: "Ask Autora" }).count(), 1, "Ask Autora's field at the top");
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Ask Autora", "the caret waits in it");
      const icons = await menu.getByRole("group", { name: "Quick icons" }).getByRole("menuitem").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.icon));
      // The kind's defaults, the settings it is mostly opened for among them; Undo and Redo join once there is a step (S-M2a, S-M2b).
      assert.deepEqual(icons, ["Auto fix", "Before and after", "Light", "Colour", "Looks", "Crop & rotate", "Reset", "Export PNG"]);
      const names = await groupNames(menu);
      // The same groups in the same order every time (S-M6), each setting in one of them.
      assert.deepEqual(names.filter((n) => !/Autora|Reset quick/.test(n)), ["Light", "Colour", "Looks", "Detail & effects", "Crop & rotate", "Edit", "Send to", "File"]);
      for (const gone of ["Tone curve", "White balance", "Black & white", "Social crop"]) assert.ok(!names.includes(gone), `${gone} is inside a group`);
      assert.ok(names.length <= 10, `at most 10 rows: ${names.join(", ")}`);
      // The File group in every piece's order (S-W3): Close first, then Undo and Redo (greyed with no step), Rename, Duplicate,
      // Maximise. A canvas piece is kept with the canvas, so no Save or Open of its own; Rename shows its key (S-S4).
      await (await groupRow(menu, "File")).hover();
      const file = page.getByRole("menu", { name: "File", exact: true });
      await file.waitFor();
      const fileNames = (await file.locator("button > span").allInnerTexts()).map((t) => t.trim());
      assert.deepEqual(fileNames.slice(0, 3), ["Close", "Undo", "Redo"], fileNames.join(", "));
      for (const want of ["Rename", "Maximise"]) assert.ok(fileNames.includes(want), `${want} in ${fileNames.join(", ")}`);
      for (const gone of ["Remove", "Save canvas", "Load canvas…"]) assert.ok(!fileNames.includes(gone), `${gone} is not a piece's`);
      assert.equal(await file.locator("button", { hasText: "Undo" }).isDisabled(), true, "Undo stays, greyed, with nothing to take back");
      assert.equal(await file.locator("button", { hasText: "Rename" }).locator("kbd").innerText(), "F2");
      assert.equal(await page.locator(".pa-panel").count(), 0, "nothing was placed on the board");
    });

    await test("Light opens its real controls beside the list; Exposure there sets the picture and the menu stays", async () => {
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/surface-menu.png` });
      await (await groupRow(menu, /^Light/)).hover();
      const light = page.getByRole("dialog", { name: "Light" });
      await light.waitFor();
      const track = light.locator(`[data-bind="@${photo.id}.exposure"] .pa-track`);
      assert.equal(await track.count(), 1, "one Exposure, not one for each panel that has it");
      const tb = (await track.boundingBox())!;
      await page.mouse.move(tb.x + tb.width * 0.85, tb.y + tb.height / 2);
      await page.mouse.down(); await page.mouse.up();
      await until("exposure saved", async () => Number((await doc()).surfaces[0].params.exposure) > 1);
      assert.equal(await menu.count(), 1, "still open");
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/surface-menu-light.png` });
      // More opens the group's advanced controls in the menu itself, and Less closes them.
      const sliders = () => light.locator('[data-atom="slider"]').count();
      const few = await sliders();
      await light.locator('[data-act="more-settings"]').click();
      await until("more controls", async () => (await sliders()) > few, 3000);
      await light.locator('[data-act="less-settings"]').click();
      await until("fewer again", async () => (await sliders()) === few, 3000);
      assert.equal(await page.locator(".pa-panel").count(), 0, "still nothing placed");
      const m = (await (await openAll(menu)).boundingBox())!, l = (await light.boundingBox())!;
      assert.ok(l.x >= m.x + m.width - 2 || l.x + l.width <= m.x + 2, "beside the list");
      // Escape steps back one panel at a time (Light, All commands), then closes the menu.
      for (let i = 0; i < 4 && (await menu.count()); i++) await page.keyboard.press("Escape");
      assert.equal(await menu.count(), 0);
    });

    await test("Ask Autora finds a tool as you type, with Ask and Show me how as the last rows; a question finds none (S-M9)", async () => {
      await page.locator(".pa-surface.is-image").focus();
      await page.keyboard.press("Shift+F10");
      await menu.waitFor();
      const field = menu.getByRole("textbox", { name: "Ask Autora" });
      const found = menu.getByRole("listbox", { name: "Tools, or ask Autora" });
      await field.fill("export p");
      const rows = async () => (await found.getByRole("option").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
      let got = await rows();
      assert.ok(got[0]!.startsWith("Export PNG"), got.join(" | "));
      assert.deepEqual(got.slice(-2), ["Ask Autora: “export p”", "Show me how: “export p”"]);
      assert.equal(await found.getByRole("option", { selected: true }).innerText().then((t) => t.startsWith("Export PNG")), true, "the first find is picked");
      await field.press("ArrowUp");
      assert.match(await found.getByRole("option", { selected: true }).innerText(), /^Show me how/, "up wraps to the last row");
      await field.press("ArrowUp");
      assert.match(await found.getByRole("option", { selected: true }).innerText(), /^Ask Autora/, "and Ask is over it");
      await field.fill("make the sky brighter");
      got = await rows();
      assert.deepEqual(got, ["Ask Autora: “make the sky brighter”", "Show me how: “make the sky brighter”"], "a question finds no tool");
      // A find says its key, as the entry does (S-S4): Duplicate is Ctrl+D on every piece.
      await field.fill("duplic");
      got = await rows();
      assert.ok(got.some((t) => t.startsWith("Duplicate") && t.includes("Ctrl+D")), got.join(" | "));
      await field.fill("");
      assert.equal(await found.count(), 0, "nothing typed, nothing listed");
      assert.deepEqual((await menu.locator(".pa-board-menu-main > button > span").allInnerTexts()).map((t) => t.trim()), ["All commands", "Autora"], "the root is All commands and Autora (S-M2)");
      // A right-click on a quick tool pins it in its place; another unpins it.
      const reset = menu.locator('.pa-board-menu-icons > button[data-icon="Reset"]');
      await reset.click({ button: "right" });
      await until("pinned", async () => (await reset.getAttribute("class"))?.includes("is-pinned") ?? false, 3000);
      assert.match((await reset.getAttribute("title")) ?? "", /Pinned/);
      await reset.click({ button: "right" });
      await until("unpinned", async () => !((await reset.getAttribute("class")) ?? "").includes("is-pinned"), 3000);
      await page.keyboard.press("Escape");
      await until("closed", async () => (await menu.count()) === 0, 3000);
    });

    await test("the piece is the picture: cropped to another shape it takes that shape, with no bare bands beside it (S-W1)", async () => {
      const shape = async () => page.locator(".pa-surface.is-image").evaluate((el) => {
        const piece = el.querySelector(".pa-image")!.getBoundingClientRect(), picture = el.querySelector("canvas")!.getBoundingClientRect();
        return { ratio: picture.width / picture.height, bare: Math.max(piece.width - picture.width, piece.height - picture.height) };
      });
      assert.ok((await shape()).bare <= 4, "as it came");
      await page.locator(".pa-surface.is-image").focus();
      await page.keyboard.press("Shift+F10");
      await (await groupRow(menu, "Crop & rotate")).hover();
      const crop = page.getByRole("dialog", { name: "Crop & rotate" });
      await crop.waitFor();
      // Six shapes in two whole rows: each can be read and pressed.
      const tall = await crop.getByRole("radiogroup", { name: "Aspect" }).getByRole("radio").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      assert.ok(tall.length === 6 && tall.every((h) => h >= 20), `each shape's button is ${tall.join(", ")} high`);
      await crop.getByRole("radio", { name: "9:16" }).click();
      await until("a tall piece, all of it picture", async () => { const s = await shape(); return Math.abs(s.ratio - 9 / 16) < 0.02 && s.bare <= 4; });
      await crop.getByRole("radio", { name: "Original" }).click();
      await until("and back", async () => { const s = await shape(); return Math.abs(s.ratio - 1.6) < 0.02 && s.bare <= 4; });
      for (let i = 0; i < 4 && (await menu.count()); i++) await page.keyboard.press("Escape");
    });

    await test("Before and after from the icons is a toggle on the photo", async () => {
      await page.locator(".pa-surface.is-image").focus();
      await page.keyboard.press("Shift+F10");
      await menu.waitFor();
      await menu.getByRole("menuitem", { name: "Before and after" }).click();
      await until("compare on", async () => (await doc()).surfaces[0].params.compare === true);
    });

    await test("Close asks first; no keeps the photo", async () => {
      const b = (await page.locator(".pa-surface.is-image .pa-surface-body").boundingBox())!;
      await page.mouse.click(b.x + 20, b.y + 20, { button: "right" });
      await (await groupRow(menu, "File")).hover();
      await page.getByRole("menu", { name: "File", exact: true }).getByRole("menuitem", { name: "Close" }).click();
      // Its word is Close, as the entry is (S-W3); a photo is kept only with the canvas, so it says what is lost.
      await page.getByRole("alertdialog", { name: `Close ${photo.title}?` }).waitFor();
      await page.keyboard.press("Escape");
      await sleep(300);
      assert.equal((await doc()).surfaces.length, 1);
    });

    await test("a table's menu has its filters, its order and Export CSV; a board's its cards, their colour and, once it has some, its exports", async () => {
      await page.evaluate((text) => {
        const dt = new DataTransfer();
        dt.setData("text/plain", text);
        document.querySelector(".pa-board")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      }, CSV);
      await page.waitForSelector(".pa-surface.is-data");
      await until("the table saved", async () => (await doc()).surfaces.length === 2);
      await sleep(1500);
      assert.equal(await page.locator(".pa-first-hint").count(), 0, "the hint is never shown again");
      const table = (await doc()).surfaces.find((x: { kind: string }) => x.kind === "data");
      await page.locator(".pa-surface.is-data").focus();
      await page.keyboard.press("Shift+F10");
      const tmenu = page.getByRole("menu", { name: table.title, exact: true });
      await tmenu.waitFor();
      const quick = (m: typeof menu) => m.getByRole("group", { name: "Quick icons" }).getByRole("menuitem").evaluateAll((els) => els.map((e) => e.getAttribute("data-icon")));
      assert.deepEqual(await quick(tmenu), ["Filter", "Sort", "Rename", "Duplicate", "Maximise", "Export CSV"]);
      const names = await groupNames(tmenu);
      // Its filters are one group, Sort another: the menu stays short (no row for each library panel).
      assert.ok(names.includes("Filter") && !names.includes("Category filter") && !names.includes("Range filter"), names.join(", "));
      // Clear filters is there once some rows are held back, and the table says how many are shown.
      assert.equal(await page.locator(".pa-table-foot").count(), 0, "nothing is held back yet");
      await (await groupRow(tmenu, "Filter")).hover();
      await page.getByRole("dialog", { name: "Filter" }).getByRole("button", { name: "US", exact: true }).click();
      await page.locator(".pa-table-foot", { hasText: "1 of 3 rows" }).waitFor();
      await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
      await page.locator(".pa-surface.is-data").focus();
      await page.keyboard.press("Shift+F10");
      await tmenu.waitFor();
      await tmenu.getByRole("menuitem", { name: "Clear filters" }).click();
      await until("every row again", async () => (await page.locator(".pa-surface.is-data tbody tr").count()) === 3);
      // Maximised, a piece is alone on the screen: the photo beside it is not drawn, and is back with the way out (S-W7).
      const picture = () => page.locator(".pa-surface.is-image canvas").evaluate((el) => getComputedStyle(el).visibility);
      const max = async (name: "Maximise" | "Restore") => {
        await page.locator(".pa-surface.is-data").focus();
        await page.keyboard.press("Shift+F10");
        await tmenu.locator(`.pa-board-menu-icons > button[data-icon="${name}"]`).click();
      };
      await max("Maximise");
      await until("the photo is not drawn", async () => (await picture()) === "hidden");
      await max("Restore");
      await until("the photo is back", async () => (await picture()) === "visible");
      await page.evaluate(() => { const r = document.querySelector(".pa-board")!.getBoundingClientRect(); document.querySelector(".pa-board")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.right - 60, clientY: r.bottom - 60 })); });
      const bm = page.getByRole("menu", { name: "Board", exact: true });
      await bm.getByRole("menuitem", { name: /New/ }).hover();
      await page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem", { name: "Board", exact: true }).click();
      await page.waitForSelector(".pa-surface.is-board");
      assert.equal(await page.locator(".pa-panel").count(), 0, "a new board comes alone too");
      await until("the board saved", async () => (await doc()).surfaces.some((x: { kind: string }) => x.kind === "board"));
      await page.locator(".pa-surface.is-board").focus();
      await page.keyboard.press("Shift+F10");
      const board = (await doc()).surfaces.find((x: { kind: string }) => x.kind === "board");
      const bmenu = page.getByRole("menu", { name: board.title, exact: true });
      await bmenu.waitFor();
      // A board has no bar (NA-2, NA-4): its tools along the top, who writes its cards in Autora as a switch (S-G1). An empty one
      // has nothing to tidy or export yet.
      assert.deepEqual(await quick(bmenu), ["Add a card", "Colour", "Duplicate", "Maximise"]);
      for (const text of ["One", "Two"]) {
        await bmenu.getByRole("menuitem", { name: "Add a card" }).click();
        await page.locator(".pa-brd-card textarea").waitFor();
        await page.keyboard.type(text);
        await page.keyboard.press("Enter");
        await until(`card ${text}`, async () => (await doc()).surfaces.find((x: { kind: string }) => x.kind === "board").board.cards.some((c: { text: string }) => c.text === text));
        await page.locator(".pa-surface.is-board").focus();
        await page.keyboard.press("Shift+F10");
        await bmenu.waitFor();
      }
      // Added in the board from its menu, neither lies on the other.
      const [one, two] = await page.locator(".pa-brd-card").evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }));
      assert.ok(one!.x + one!.w <= two!.x || two!.x + two!.w <= one!.x || one!.y + one!.h <= two!.y || two!.y + two!.h <= one!.y, "side by side");
      const later = await quick(bmenu);
      for (const want of ["Tidy", "Export SVG", "Export Markdown"]) assert.ok(later.includes(want), `${want} in ${later.join(", ")}`);
      // A colour is the one it is called: a blue card is blue, in either theme.
      const hue = (name: string) => page.locator(".pa-brd-card").first().evaluate((el, tone) => {
        const probe = document.createElement("i"); probe.style.color = `var(--tone-${tone})`; el.append(probe);
        const [r, g, b] = getComputedStyle(probe).color.match(/\d+/g)!.map(Number) as [number, number, number]; probe.remove();
        return b > r && b > g ? "blue" : g > r && g > b ? "green" : r > g && g > b ? "yellow" : r > b && b > g ? "pink" : "?";
      }, name);
      for (const name of ["blue", "green", "yellow", "pink"]) assert.equal(await hue(name), name);
      await (await groupRow(bmenu, "Autora")).hover();
      const writes = page.getByRole("menu", { name: "Autora", exact: true }).getByRole("menuitemcheckbox", { name: "You write" });
      assert.equal(await writes.getAttribute("aria-checked"), "true", "the person writes a new board's cards");
      await page.keyboard.press("Escape");
    });

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
