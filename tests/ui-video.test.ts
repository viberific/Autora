/**
 * The video window, in a real browser with the real editor: OpenCut's own
 * (opencut-editor/), served by Autora, driven by the agent's video_* tools
 * through the window that holds it.
 *
 * What this checks is the wire, end to end: the agent opens a project, brings a
 * picture in, puts it on the timeline and types a title, and the editor really
 * has them (read back through the editor, not the tool's say-so); the editor
 * runs sandboxed with no origin, keeps its project on the server, and takes
 * Autora's theme; no agent cursor is drawn; a reload finds the work again; and
 * put away, it stays away.
 *
 * Needs the editor built (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-video.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { chromium, type Frame, type Page } from "playwright-core";
import { fontPlace } from "../server/fonts";
import { sleep, startApp, turnStart } from "./e2e-harness";
import { CHROME, GPU_ARGS } from "./chrome";
import { focusWork } from "./ui-workspace-ready";
import { OPEN_PANEL, groupNames, groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** A 64x36 PNG, solid violet, made here so there is no file to carry. */
function png(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([head, body, crc]);
  };
  const w = 64;
  const h = 36;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: w }, () => Buffer.from([110, 91, 255])))]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

async function editorIn(page: Page): Promise<Frame> {
  for (let i = 0; i < 200; i++) {
    const frame = page.frames().find((f) => f.url().includes("/opencut-editor/"));
    if (frame) return frame;
    await sleep(100);
  }
  throw new Error("the editor's frame never appeared");
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/opencut-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe, args: GPU_ARGS });
  try {
    const up = await fetch(`${app.base}/api/artifacts`, {
      method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": "violet.png" }, body: new Uint8Array(png()),
    });
    const picture = (await up.json()).artifact.id as string;
    const s = await app.newSession("Cut");

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => { if (m.text().startsWith("[video hand]")) console.log(`    ${m.text()}`); });
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".composer", { timeout: 20_000 });

    const sawCursor: string[] = [];
    const watch = setInterval(() => {
      void page.locator(".agent-pointer-layer.is-on").count().then((n) => { if (n) sawCursor.push("seen"); }).catch(() => undefined); // the board's one cursor
    }, 120);

    const said = () => app.seen.map((r) => JSON.stringify(r.messages.filter((m) => m.role === "tool"))).join("\n").replace(/\\"/g, '"').replace(/\\n/g, "\n");
    const steps = [
      { name: "video_open", args: { new: "Test cut" } },
      { name: "video_import", args: { file: picture } },
      { name: "video_edit", args: { action: "add_clip", mediaId: "@media" } },
      { name: "video_edit", args: { action: "add_text", text: "Hello from Autora", start: 1, duration: 2 } },
      { name: "video_look", args: {} },
    ];
    let n = 0;
    let mediaId: string | undefined;
    /** The scripted agent of the first test, which the later ones take up again (their n says which step). */
    let stepper: typeof app.decide = null;

    await test("the agent opens a project, imports a picture, places it and types a title", async () => {
      app.decide = stepper = (req) => {
        if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
        if (n >= steps.length) return { text: "The cut is ready." };
        const step = steps[n++];
        if (step.args.mediaId === "@media") {
          const id = /\b([0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f-]{36})\s+image "violet/.exec(req.last)?.[1] ?? /imported image "violet.png" as ([0-9a-f-]+)/i.exec(said())?.[1];
          mediaId = id;
          return { tools: [{ name: step.name, args: { ...step.args, mediaId: id } }] };
        }
        return { tools: [{ name: step.name, args: step.args }] };
      };
      const events = await app.turn(s, "make a short cut from the picture with a title", 120_000);
      const errs = events.filter((e) => e.kind === "tool.error");
      assert.deepEqual(errs.map((e) => e.payload.error), [], "no tool failed");
      const text = said();
      assert.match(text, /Project "Test cut"/);
      assert.match(text, /Imported image "violet.png"/);
      assert.match(text, /image "violet.png"/, "the picture is on the timeline");
      assert.match(text, /text "Hello from Autora" {2}1\.00s to 3\.00s/, "and so is the title, in full, as long as asked");
    });

    await test("it is a piece named on its handle, and no agent cursor is drawn over it", async () => {
      // A piece with no title bar (MD-4): its name is on the board's handle, and there is no window bar.
      assert.equal(await page.locator('[data-engine="video"] .pw-engine-head').count(), 0, "no title bar");
      assert.equal(await page.locator(".app-pane[data-pane=video] .pdf-bar").count(), 0, "no window bar");
      await page.waitForFunction(() => /Test cut/.test(document.querySelector('.pw-engine[data-engine="video"] .pw-handle')?.textContent ?? ""), null, { timeout: 10_000 });
      // Autora has no agent cursor (CLAUDE.md, standing product decisions): the agent works at its own speed and the window shows the result.
      assert.equal(sawCursor.length, 0, "no agent cursor is drawn");
    });

    const editor = await editorIn(page);
    await test("the piece is the picture and the timeline, to its edges: no strip is left where a tool bar would be (S-W1)", async () => {
      const at = await editor.evaluate(() => {
        const work = [...document.querySelectorAll("[data-panel]")].filter((p) => p.id === "preview" || !p.querySelector("[data-panel]")).map((p) => p.firstElementChild!.getBoundingClientRect());
        return { left: Math.min(...work.map((r) => r.left)), right: innerWidth - Math.max(...work.map((r) => r.right)), bottom: innerHeight - Math.max(...work.map((r) => r.bottom)), timeline: innerWidth - work.at(-1)!.width };
      });
      assert.ok(Object.values(at).every((n) => Math.abs(n) < 2), `the editor stands off the piece's edges: ${JSON.stringify(at)}`);
    });

    await test("the editor has no origin of its own, and keeps its project on the server", async () => {
      assert.equal(await editor.evaluate(() => String(origin)), "null");
      const projects = (await app.api("GET", "/api/opencut/projects")).body.projects as { name: string }[];
      assert.ok(projects.some((p) => p.name === "Test cut"), "the project is on the server");
    });

    await test("the editor wears Autora's theme", async () => {
      const [mine, theirs] = await Promise.all([
        page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()),
        editor.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--a-accent").trim()),
      ]);
      assert.ok(mine.length > 0);
      assert.equal(theirs, mine, "the accent is Autora's");
      const font = await editor.evaluate(() => getComputedStyle(document.body).fontFamily);
      assert.match(font, /Inter/);
    });

    /* A piece (MD-4): no header and no tool bar; every tool is in its menu, the shared one, opened by a right-click anywhere in
       the editor. What the work does not need is left out of it (S-M6). */
    const menu = page.locator(".pa-board-menu");
    /** A right-click on `sel` inside the editor, and the board's menu it opens. */
    const rightClick = async (sel: string) => {
      await editor.evaluate((q: string) => {
        const el = document.querySelector(q)!;
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.left + Math.min(20, r.width / 2), clientY: r.top + r.height / 2 }));
      }, sel);
      await menu.waitFor({ timeout: 5_000 });
    };
    /** Escape steps back out of an open group first, then closes the menu. */
    const shut = async () => {
      for (let i = 0; i < 3 && (await menu.count()); i++) { await page.keyboard.press("Escape"); await sleep(150); }
      await menu.waitFor({ state: "detached", timeout: 5_000 });
    };
    /** The entries under a group of the open menu, each by its label (without its shortcut). */
    const under = async (group: string): Promise<string[]> => {
      await (await groupRow(menu, group)).click();
      await menu.locator(OPEN_PANEL).waitFor({ timeout: 5_000 });
      return menu.locator(`${OPEN_PANEL} [role^=menuitem]`).evaluateAll((bs) => bs.map((b) => b.querySelector("span")?.textContent?.trim() ?? ""));
    };
    const has = (list: string[], label: string) => list.some((l) => l.startsWith(label));

    await test("it is a piece: no header and no tool bar, and its menu is the shared one, with the window's File", async () => {
      await editor.waitForSelector(".is-desk", { timeout: 30_000 });
      assert.equal(await editor.locator("header").count(), 0, "no header");
      assert.equal(await editor.locator(".rail-bar, .has-rail").count(), 0, "no tool bar, and no room kept for one");
      await rightClick("canvas");
      const groups = await groupNames(menu);
      for (const g of ["Add", "Clip", "Timeline", "Playback", "Projects", "File"]) assert.ok(groups.some((x) => x.includes(g)), `${g} in the menu: ${groups.join(", ")}`);
      const file = await under("File");
      for (const l of ["Save", "Open a file", "Close", "Undo", "Redo", "Rename", "Maximise", "Export…"]) assert.ok(has(file, l), `${l} in File: ${file.join(", ")}`);
      // One order for every piece's File (S-W3): Save, Open a file…, Close first.
      assert.deepEqual(file.slice(0, 3), ["Save", "Open a file…", "Close"], `File's order: ${file.join(", ")}`);
      const autora = await under("Autora");
      for (const l of ["You write", "Take control"]) assert.ok(has(autora, l), `${l} in Autora: ${autora.join(", ")}`);
      const add = await under("Add");
      for (const l of ["Media", "Text"]) assert.ok(has(add, l), `${l} in Add: ${add.join(", ")}`);
      for (const l of ["Transitions", "Adjustment"]) assert.ok(!has(add, l), `${l} has nothing in it yet, so it is left out: ${add.join(", ")}`);
      await shut();
    });

    await test("on a desktop its side panels show only when asked for, and the same entry puts them away (S-X2)", async () => {
      assert.equal(await editor.locator("[data-autora-side]").count(), 0, "no side panel until asked for");
      await rightClick("canvas");
      await (await groupRow(menu, "Add")).click();
      await menu.locator(OPEN_PANEL).getByRole("menuitem", { name: /^Media/ }).click();
      await editor.waitForSelector('[data-autora-side="media"]', { timeout: 5_000 });
      await menu.waitFor({ state: "detached", timeout: 5_000 });
      await rightClick("canvas");
      await (await groupRow(menu, "Add")).click();
      await menu.locator(OPEN_PANEL).getByRole("menuitem", { name: /^Hide media/ }).click();
      await editor.waitForSelector("[data-autora-side]", { state: "detached", timeout: 5_000 });
      await menu.waitFor({ state: "detached", timeout: 5_000 });
    });

    await test("the menu follows the work: a clip's entries only while clips are picked, and a right-click on a clip picks it", async () => {
      const key = (init: { key: string; ctrlKey?: boolean }): Promise<boolean> => editor.evaluate((i: { key: string; ctrlKey?: boolean }) => document.dispatchEvent(new KeyboardEvent("keydown", { key: i.key, ctrlKey: !!i.ctrlKey, bubbles: true })), init);
      await key({ key: "Escape" });
      await sleep(300);
      await rightClick("canvas");
      let clip = await under("Clip");
      assert.ok(has(clip, "Split"), `Split is there with clips on the timeline: ${clip.join(", ")}`);
      assert.ok(!has(clip, "Delete") && !has(clip, "Duplicate"), `nothing picked, so no Delete or Duplicate: ${clip.join(", ")}`);
      await shut();
      // A right-click on a clip picks it, and the editor's own clip menu does not open.
      const clips = await editor.locator("[data-element-id]").count();
      await rightClick("[data-element-id]");
      assert.equal(await editor.locator("[role=menu]").count(), 0, "not the editor's own clip menu");
      clip = await under("Clip");
      for (const l of ["Delete", "Duplicate", "Mute"]) assert.ok(has(clip, l), `${l} for the picked clip: ${clip.join(", ")}`);
      // An entry runs in the editor: Duplicate makes one more clip.
      await menu.locator(`${OPEN_PANEL} [role=menuitem]`, { hasText: "Duplicate" }).click();
      await menu.waitFor({ state: "detached", timeout: 5_000 });
      for (let i = 0; i < 30 && (await editor.locator("[data-element-id]").count()) <= clips; i++) await sleep(150);
      assert.equal(await editor.locator("[data-element-id]").count(), clips + 1, "Duplicate made a copy of the clip");
      // It saves itself at a pause, and Undo goes on past that.
      await sleep(4000);
      await editor.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })));
      for (let i = 0; i < 30 && (await editor.locator("[data-element-id]").count()) > clips; i++) await sleep(150);
      assert.equal(await editor.locator("[data-element-id]").count(), clips, "Undo takes the copy away after it was saved");
      await sleep(400);
    });

    await test("a picked title's look is in the menu: its typeface, drawn in itself, and its setting, each one step to undo (S-M3)", async () => {
      // A font fetched before is kept and served from here with no connection: one is put where the server keeps them.
      const assets = "dist/office/web/slides/assets";
      const face = fs.existsSync(assets) ? fs.readdirSync(assets).find((f) => /^Carlito-Regular.*\.ttf$/.test(f)) : undefined;
      if (face) {
        fs.mkdirSync(path.join(app.home, "settings", "fonts"), { recursive: true });
        for (const style of ["400", "700", "400i", "700i"]) fs.copyFileSync(path.join(assets, face), path.join(app.home, "settings", "fonts", path.basename(fontPlace("Carlito", style))));
      }
      const id = await editor.locator("[data-element-id]").evaluateAll((els) => els.find((e) => e.textContent?.includes("Hello from Autora"))?.getAttribute("data-element-id") ?? "");
      assert.ok(id, "the title is on the timeline");
      const look = menu.locator(".pa-menu-controls");
      const open = async () => { await rightClick(`[data-element-id="${id}"]`); await (await groupRow(menu, /^Text$/)).click(); await look.waitFor({ timeout: 5_000 }); };
      await open();
      const typeface = () => look.locator(".pa-face-now").getAttribute("title"), first = await typeface();
      const left = look.locator('[data-control="textAlign"] button', { hasText: "Left" });
      if (face) {
        await look.locator(".pa-face-now").click();
        await look.getByPlaceholder("Find a typeface").fill("carlito");
        await look.getByRole("option", { name: "Carlito", exact: true }).click();
        for (let i = 0; i < 60 && (await typeface()) !== "Carlito"; i++) await sleep(150);
        assert.equal(await typeface(), "Carlito", "the title is in the typeface picked");
      }
      await left.click();
      for (let i = 0; i < 30 && !/is-on/.test(await left.getAttribute("class") ?? ""); i++) await sleep(100);
      assert.match(await left.getAttribute("class") ?? "", /is-on/, "set to the left");
      await shut();
      for (let i = 0; i < (face ? 2 : 1); i++) { await editor.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }))); await sleep(300); }
      await open();
      assert.equal(await typeface(), first, "undo gives the typeface back");
      assert.doesNotMatch(await left.getAttribute("class") ?? "", /is-on/, "and the setting");
      await shut();
    });

    await test("a person's edits are the editor's own, and the agent reads them back", async () => {
      // Undo is the editor's: the title the agent made goes, and video_look shows it gone. Made by hand, it was made
      // in a person's steps (added, typed, its end dragged), and each is a step of undo.
      await page.locator(".app-pane[data-pane=video] iframe").focus();
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press("Control+z");
        await sleep(400);
      }
      n = steps.length - 1; // only video_look again
      app.seen.length = 0;
      await app.turn(s, "what is on the timeline now?", 60_000);
      assert.doesNotMatch(said(), /text "Hello from Autora"/);
    });

    /* The phone's bar below is about a project with a clip on its timeline. The undos above take back the person's steps, and
       how many of them were the title's is the editor's business, so the picture is put on the timeline again here: the
       phone then opens a project that plainly has a clip, whatever the undos took. */
    app.decide = (req) => {
      if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
      return turnStart(req) ? { tools: [{ name: "video_edit", args: { action: "add_clip", mediaId } }] } : { text: "It is back." };
    };
    const putBack = await app.turn(s, "put the picture back on the timeline", 120_000);
    assert.deepEqual(putBack.filter((e) => e.kind === "tool.error").map((e) => e.payload.error), [], "the clip went back on");
    app.decide = null;

    clearInterval(watch);
    await page.close();

    await test("on a phone it is a piece too: the picture and the timeline, no bar, and a press and hold opens its menu, whose Media is a sheet", async () => {
      // One pixel to a point: this browser draws an editor's own-process frame at half its size when a denser screen is only emulated.
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
      const phone = await ctx.newPage();
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector('.pw-engine[data-engine="video"] .pdf-window', { timeout: 20_000 });
      assert.equal(await phone.locator('.pw-engine[data-engine="video"] .pdf-bar').count(), 0, "no window bar on a phone");
      const frame = await editorIn(phone);
      await frame.waitForSelector("[data-autora-phone]", { timeout: 30_000 });
      assert.equal(await frame.locator(".rail-bar").count(), 0, "no tool bar");
      assert.equal(await frame.locator("header").count(), 0, "no header");
      assert.equal(await frame.locator("[data-phone-panel]").count(), 0, "no sheet until asked for");
      const menu = phone.locator(".pa-board-menu");
      /** A finger held still on the picture, as a person's. */
      const hold = async () => {
        const at = (await (await frame.frameElement()).boundingBox())!;
        const cdp = await ctx.newCDPSession(phone);
        // On the picture, clear of the piece's handle along the top edge.
        const point = [{ x: at.x + at.width / 2, y: at.y + Math.max(80, at.height * 0.3), radiusX: 4, radiusY: 4, force: 1, id: 1 }];
        const under = await phone.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${String(e.className).slice(0, 60)}` : "nothing"; }, point[0]);
        // What the editor's frame saw of the finger, said if no menu comes.
        await frame.evaluate(() => {
          const w = window as unknown as { __seen?: string[] };
          w.__seen = [];
          for (const k of ["pointerdown", "pointermove", "pointerup", "pointercancel", "touchstart", "touchend", "contextmenu"]) {
            window.addEventListener(k, (e) => w.__seen!.push(`${k}:${(e as PointerEvent).pointerType ?? ""}:${(e.target as Element)?.tagName ?? "?"}`), { capture: true, once: k !== "pointermove" });
          }
        });
        /* The editor's frame has no origin of its own, so Chrome may run it in a process of its own: a finger sent to the
           page then never reaches it. Sent to the frame's own session where it has one, at the point in its own pixels. */
        let finger = cdp;
        let touch = point;
        const own = await ctx.newCDPSession(frame).catch(() => null);
        if (own) {
          const inner = await frame.evaluate(() => window.innerWidth);
          const k = inner / at.width;
          finger = own;
          touch = [{ ...point[0], x: (point[0].x - at.x) * k, y: (point[0].y - at.y) * k }];
        }
        await finger.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: touch });
        await sleep(800);
        await finger.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await menu.waitFor({ timeout: 5_000 }).catch(async (err: Error) => {
          const seen = await frame.evaluate(() => ((window as unknown as { __seen?: string[] }).__seen ?? []).slice(0, 12).join(" ")).catch(() => "?");
          throw new Error(`no menu after a hold on ${under} (the editor saw: ${seen || "nothing"}): ${err.message.split("\n")[0]}`);
        });
      };
      const pick = async (group: string, entry: RegExp) => {
        await (await groupRow(menu, group)).dispatchEvent("click");
        await menu.locator(OPEN_PANEL).getByRole("menuitem", { name: entry }).dispatchEvent("click");
        await menu.waitFor({ state: "detached", timeout: 5_000 });
      };
      await hold();
      // A tap in the editor puts it away: the frame would have kept that tap, and the menu stood there until something was picked.
      const work = (await (await frame.frameElement()).boundingBox())!;
      await phone.touchscreen.tap(work.x + 12, work.y + work.height - 12);
      await menu.waitFor({ state: "detached", timeout: 3_000 });
      await hold();
      await pick("Add", /^Media/);
      await frame.waitForSelector('[data-phone-panel="media"]', { timeout: 5_000 }).catch(async (err: Error) => {
        const tall = await frame.evaluate(() => window.innerHeight).catch(() => -1);
        throw new Error(`no media sheet (the editor is ${tall}px tall): ${err.message.split("\n")[0]}`);
      });
      await hold();
      await pick("Add", /^Hide media/);
      await frame.waitForSelector("[data-phone-panel]", { state: "detached", timeout: 5_000 });
      // Restore, in File, gives the board, and going back to it makes it the card again.
      await hold();
      await pick("File", /^Restore/);
      await phone.waitForSelector('.pw-engine[data-engine="video"].is-max', { state: "detached", timeout: 5_000 });
      await focusWork(phone, "Video");
      await phone.waitForSelector('.pw-engine[data-engine="video"] .pdf-window.is-full, .pw-engine[data-engine="video"].is-max', { timeout: 5_000 });
      assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, "no sideways scroll");
      // Two fingers on the timeline zoom it, and the menu has no entry for that (S-M10).
      await hold();
      await (await groupRow(menu, "Timeline")).dispatchEvent("click");
      assert.equal(await menu.locator(OPEN_PANEL).getByRole("menuitem", { name: /^Zoom/ }).count(), 0, "no zoom in the menu");
      for (let i = 0; i < 4 && (await menu.count()); i++) { await phone.keyboard.press("Escape"); await sleep(150); }
      assert.equal(await menu.count(), 0);
      const clip = () => frame.evaluate(() => { const r = document.querySelector("[data-element-id]")!.getBoundingClientRect(); return { width: r.width, y: r.top + r.height / 2 }; });
      // The chat comes back up as the menu goes, and the editor gives it the room: fingers put down before that has come to rest miss the timeline.
      const where = async () => ({ clip: await clip(), at: (await (await frame.frameElement()).boundingBox())! });
      let seen = await where();
      for (let same = 0, i = 0; same < 3 && i < 50; i++) { await sleep(100); const now = await where(); same = JSON.stringify(now) === JSON.stringify(seen) ? same + 1 : 0; seen = now; }
      const { clip: before, at } = seen;
      const own = await ctx.newCDPSession(frame).catch(() => null), hand = own ?? await ctx.newCDPSession(phone);
      const two = (gap: number) => [-1, 1].map((side, id) => ({ x: (own ? 0 : at.x) + 200 + side * gap, y: (own ? 0 : at.y) + before.y, radiusX: 4, radiusY: 4, force: 1, id }));
      await hand.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: two(30) });
      for (let gap = 34; gap <= 60; gap += 2) await hand.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: two(gap) });
      await hand.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      for (let i = 0; i < 30 && (await clip()).width <= before.width * 1.7; i++) await sleep(100);
      const after = (await clip()).width;
      assert.ok(after > before.width * 1.7, `the clip went from ${before.width} to ${after}`);
      await ctx.close();
    });

    await test("after the server restarts (an update), the open window is the agent's again, without a reload", async () => {
      const open = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await open.goto(`${app.base}/?session=${s}`);
      await open.waitForSelector(".app-pane[data-pane=video]", { timeout: 20_000 });
      const frame = await editorIn(open);
      await frame.waitForSelector(".is-desk, .is-phone", { timeout: 60_000 });
      await sleep(3000);
      await app.restart();
      await sleep(4000);
      app.decide = stepper;
      n = steps.length - 1;
      app.seen.length = 0;
      const started = Date.now();
      const events = await app.turn(s, "look at the timeline", 150_000);
      assert.deepEqual(events.filter((e) => e.kind === "tool.error").map((e) => e.payload.error), [], "the editor answered");
      assert.match(said(), /image "violet.png"/);
      assert.ok(Date.now() - started < 60_000, `it answered in ${Math.round((Date.now() - started) / 1000)}s`);
      await open.close();
    });

    await test("a browser whose GPU never answers still gets an editor with its picture, the next time too, and the agent can use it", async () => {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      // A request for a GPU adapter made to never answer (written into the editor's script on the way in: a sandboxed frame takes
      // no init script). This is the call that hangs on the machines where it does.
      await ctx.route(/\/opencut-editor\/assets\/index-.*\.js$/, async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, body: `GPU.prototype.requestAdapter = () => { self.asked = (self.asked ?? 0) + 1; return new Promise(() => {}); };\n${await res.text()}` });
      });
      const eye = await ctx.newPage();
      await eye.goto(`${app.base}/api/artifacts`);
      /** The colour in the middle of the video's picture, as it is on the screen. */
      const colour = async (page: Page) => {
        const picture = (await editorIn(page)).locator("canvas").first();
        await picture.waitFor({ timeout: 30_000 });
        const shot = (await picture.screenshot()).toString("base64");
        return eye.evaluate(async (data) => {
          const img = new Image();
          img.src = `data:image/png;base64,${data}`;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.width; c.height = img.height;
          const g = c.getContext("2d")!;
          g.drawImage(img, 0, 0);
          return [...g.getImageData(Math.floor(img.width / 2), Math.floor(img.height / 4), 1, 1).data.slice(0, 3)];
        }, shot);
      };
      for (const time of ["the first time", "the next time"]) {
        const hung = await ctx.newPage();
        await hung.goto(`${app.base}/?session=${s}`);
        await hung.waitForSelector(".app-pane[data-pane=video]", { timeout: 20_000 });
        n = steps.length - 1;
        app.seen.length = 0;
        const started = Date.now();
        const events = await app.turn(s, `look at it, ${time}`, 150_000);
        assert.deepEqual(events.filter((e) => e.kind === "tool.error").map((e) => e.payload.error), [], "the editor answered");
        assert.match(said(), /image "violet.png"/);
        assert.ok(Date.now() - started < 45_000, `it answered in ${Math.round((Date.now() - started) / 1000)}s`);
        assert.ok(await (await editorIn(hung)).evaluate(() => (self as unknown as { asked?: number }).asked), "it asked, and was not answered");
        const seen = await colour(hung);
        assert.ok(seen[2] > 200 && seen[1] < 140, `${time} the violet picture is on the screen, not ${seen.join(" ")}`);
        await hung.close();
      }
      await ctx.close();
    });

    await test("a reload finds the project again", async () => {
      const again = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await again.goto(`${app.base}/?session=${s}`);
      await again.waitForSelector(".app-pane[data-pane=video]", { timeout: 20_000 });
      n = steps.length - 1;
      app.seen.length = 0;
      await app.turn(s, "look at the timeline again", 90_000);
      assert.match(said(), /image "violet.png"/, "the picture is still on the timeline");

      // Close is in its menu's File (a piece has no title bar).
      const ed = await editorIn(again);
      await ed.waitForSelector("canvas", { timeout: 30_000 });
      await ed.evaluate(() => { const r = document.querySelector("canvas")!.getBoundingClientRect(); document.querySelector("canvas")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.left + 20, clientY: r.top + 20 })); });
      const m = again.locator(".pa-board-menu");
      await (await groupRow(m, "File")).click();
      await m.locator(OPEN_PANEL).getByRole("menuitem", { name: /^Close/ }).click();
      // Closing a window asks first (it can lose the person's place); the answer is theirs.
      await again.getByRole("alertdialog").getByRole("button", { name: "Close", exact: true }).click();
      await again.waitForSelector(".app-pane[data-pane=video]", { state: "detached", timeout: 5_000 });
      await again.close();
    });

    const unexpected = errors.filter((e) => !/WebSocket|wasm|unreachable|GPU|WebGPU/i.test(e));
    assert.deepEqual(unexpected, [], "the page threw");
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
