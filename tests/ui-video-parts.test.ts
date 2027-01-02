/**
 * What the video editor's own parts do for a person, in the piece on the canvas:
 *
 *   - Add > Text puts a title at the playhead with the caret in it, so what is typed is the title, and one left empty is not kept;
 *   - Stickers shows the flags, not their names, and one put on the video is drawn there;
 *   - Sounds searches Autora's library and puts a sound on the timeline, with its maker's name kept where that is asked for;
 *   - Add > Blur puts one on the video, picked, with its strength at hand; Captions offers to listen only where Autora can;
 *   - a file of the project can be put on the timeline and taken out again from its own right-click;
 *   - no strip of controls stands over the timeline: its scenes, once there are two, and the ease between two keyframes are in the menu, and
 *     Ctrl+= and Ctrl+- zoom it; Export shows every choice it makes;
 *   - Delete project leaves a blank video to work in, not an empty piece;
 *   - on a phone a panel has the whole width and reaches the foot.
 *
 * Needs the editor built (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-video-parts.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, devices, type Frame, type Page } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/opencut-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  const until = async <T>(what: string, read: () => Promise<T>, ok: (v: T) => boolean, ms = 30_000): Promise<T> => {
    const end = Date.now() + ms;
    let v = await read();
    while (!ok(v) && Date.now() < end) { await sleep(150); v = await read(); }
    assert.ok(ok(v), `${what}: ${JSON.stringify(v)}`);
    return v;
  };
  /** The library, as this test has it: the real one is asked by server/sounds.ts, which has a test of its own. */
  const sounds = async (page: Page) => page.route("**/autora-sounds/**", (r) => {
    const headers = { "Access-Control-Allow-Origin": "*" };
    if (!r.request().url().includes("/search?")) return r.fulfill({ headers, contentType: "audio/mpeg", body: fs.readFileSync("tests/fixtures/tone.mp3") });
    const row = (n: number, name: string, by: string, credit: string | null) => ({ id: `0f7c1b1e-0000-4000-8000-00000000000${n}`, name, by, credit, seconds: 1 });
    return r.fulfill({ headers, json: { more: false, sounds: [row(1, "Old door", "Ada", null), row(2, "Doorbell ring", "Jane", "“Doorbell ring” by Jane (CC BY 4.0)")] } });
  });
  const open = async (title: string, more: Parameters<typeof browser.newPage>[0] = { viewport: { width: 1440, height: 900 } }) => {
    const s = await app.newSession(title, "build");
    await app.api("POST", `/api/panacea/${s}/open`);
    await app.api("POST", `/api/opencut/open?session=${s}`);
    const page = await browser.newPage(more);
    await sounds(page);
    await page.goto(`${app.base}/?session=${s}`);
    const el = await page.waitForSelector('.pw-engine[data-engine="video"] iframe', { timeout: 20_000 });
    const frame = (await el.contentFrame())!;
    await frame.waitForSelector("canvas", { timeout: 45_000 });
    await sleep(800);
    return { s, page, frame };
  };
  const clips = (f: Frame) => f.locator("[data-element-id]").count();
  /** The menu on `where`, and the command found by its words, as a person types them. */
  const menu = async (page: Page, frame: Frame, words: string, where = "canvas") => {
    await frame.evaluate((sel) => {
      const el = document.querySelector(sel)!, r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.x + r.width / 3, clientY: r.y + r.height / 3, button: 2 }));
    }, where);
    await page.waitForSelector(".pa-board-menu", { timeout: 8_000 });
    // The piece whose menu is open looks picked, though the press was inside its frame.
    await page.waitForSelector('.pw-engine[data-engine="video"].is-active', { timeout: 2_000 });
    // On a phone the field is under the bar's More (S-F2b).
    const more = page.locator(".pa-board-menu-bar").getByRole("button", { name: "More" });
    if (await more.count()) await more.click();
    await page.locator(".pa-board-menu-ask input").fill(words);
    await sleep(200);
    const found = await page.locator(".pa-board-menu-hits [role=option]").allInnerTexts();
    assert.equal(new Set(found).size, found.length, `each command found once: ${found.join(" | ")}`);
    await page.keyboard.press("Enter");
    await page.waitForSelector(".pa-board-menu", { state: "detached", timeout: 8_000 });
  };
  /** One step of the agent's, and what it was told. */
  let video = "";
  const agent = async (step: { name: string; args: Record<string, unknown> }): Promise<string> => {
    let asked = 0, said = "";
    app.decide = (req) => {
      if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
      if (req.tools.length === 0) return { text: "SKIP" };
      if (asked++) { said = req.last; return { text: "Done." }; }
      return { tools: [step] };
    };
    await app.turn(video, "go on", 60_000);
    app.decide = null;
    return said;
  };
  /** A button of the editor. The canvas shows the piece at a scale, which Playwright's own click does not reckon with. */
  const press = (frame: Frame, name: { name: string; exact?: boolean }) => frame.getByRole("button", name).dispatchEvent("click");
  /** The words of the titles on the timeline, as Autora reads them. */
  const titles = async (s: string): Promise<string[]> => {
    const { body } = await app.api("GET", `/api/opencut/${s}/project`);
    return [...JSON.stringify(body).matchAll(/"text":"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string);
  };
  try {
    const { s, page, frame } = await open("Parts");
    video = s;
    /** What the renderer said as it broke. */
    const broken: string[] = [];
    page.on("console", (m) => { if (/panicked|tainted|Failed to render effect/.test(m.text())) broken.push(m.text().slice(0, 200)); });

    await test("Add > Text is a title with the caret in it: what is typed is the title", async () => {
      await menu(page, frame, "text");
      await until("a title on the timeline", () => clips(frame), (n) => n === 1, 6_000);
      await sleep(300);
      await page.keyboard.type("Harbour at dawn");
      await page.keyboard.press("Escape");
      await until("its words", () => titles(s), (t) => t.includes("Harbour at dawn"), 8_000);
    });

    await test("a title left without words is not kept", async () => {
      // "text" alone is the look of the title that is picked now.
      await menu(page, frame, "add text");
      await until("a second title", () => clips(frame), (n) => n === 2, 6_000);
      await sleep(300);
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Escape");
      await until("only the first", () => clips(frame), (n) => n === 1, 6_000);
    });

    await test("Stickers shows the flags", async () => {
      await menu(page, frame, "stickers");
      await until("flags drawn", () => frame.evaluate(() => [...document.querySelectorAll<HTMLImageElement>("img[src*=flags]")].filter((i) => i.naturalWidth > 0).length), (n) => n >= 3);
      await frame.evaluate(() => { (document.querySelector("img[src*=flags]")!.closest(".group")!.querySelector("button") as HTMLElement).click(); });
      await until("the flag on the timeline", () => clips(frame), (n) => n === 2, 6_000);
      /* Drawn, not only listed: a picture from beside the page was read back as another site's, which stopped the renderer for good. */
      await until("its colours in the picture", async () => {
        const box = (await page.locator('.pw-engine[data-engine="video"] iframe').boundingBox())!;
        const shot = (await page.screenshot({ clip: { ...box, height: box.height / 2 } })).toString("base64");
        return page.evaluate(async (png) => {
          const img = new Image();
          img.src = `data:image/png;base64,${png}`;
          await img.decode();
          const c = document.createElement("canvas"), g = c.getContext("2d")!;
          c.width = img.width; c.height = img.height;
          g.drawImage(img, 0, 0);
          const { data } = g.getImageData(0, 0, c.width, c.height);
          let yellow = 0;
          for (let i = 0; i < data.length; i += 4) if (data[i]! > 220 && data[i + 1]! > 190 && data[i + 2]! < 60) yellow += 1;
          return yellow / (c.width * c.height);
        }, shot);
      }, (share) => share > 0.03, 10_000);
    });

    await test("Add > Blur is a blur on the video, with its strength at hand", async () => {
      await menu(page, frame, "blur");
      await until("a blur on the timeline", () => clips(frame), (n) => n === 3, 6_000);
      await until("its strength", () => frame.getByText("Intensity").count(), (n) => n === 1);
      assert.deepEqual(broken, [], "the renderer is still going");
      await menu(page, frame, "undo");
      await until("taken back", () => clips(frame), (n) => n === 2, 6_000);
    });

    await test("Captions offers to listen only where Autora can, and puts what was said on the timeline", async () => {
      await menu(page, frame, "captions");
      await until("the panel", () => frame.getByText("Open a subtitle file").count(), (n) => n === 1);
      assert.equal(await frame.getByText("Make captions from the sound").count(), 0, "there is no listening service here");
      await page.route("**/api/opencut/captions*", (r) => r.fulfill({ json: r.request().method() === "POST" ? { captions: [{ text: "The harbour wakes,", start: 0.2, end: 1.4 }, { text: "slowly.", start: 2, end: 2.6 }] } : { available: true } }));
      await menu(page, frame, "stickers");
      await menu(page, frame, "captions");
      await until("the button", () => frame.getByText("Make captions from the sound").count(), (n) => n === 1);
      await press(frame, { name: "Make captions from the sound" });
      await until("said", () => frame.getByRole("status").allInnerTexts(), (t) => t.join(" ").includes("2 captions on the timeline."), 15_000);
      assert.deepEqual((await titles(s)).filter((t) => /wakes|slowly/.test(t)), ["The harbour wakes,", "slowly."]);
      await menu(page, frame, "undo");
      await until("taken back in one step", () => clips(frame), (n) => n === 2, 6_000);
    });

    await test("Sounds: found by a word, put at the playhead, its maker's name kept with it", async () => {
      await menu(page, frame, "sounds");
      await press(frame, { name: "Door", exact: true });
      await press(frame, { name: "Add Doorbell ring" });
      await until("the sound on the timeline", () => clips(frame), (n) => n === 3, 10_000);
      assert.match((await frame.locator("[data-element-id]").allInnerTexts()).join(" "), /by Jane \(CC BY 4\.0\)/);
    });

    await test("a file of the project: onto the timeline and out of the project, from its own right-click", async () => {
      await menu(page, frame, "media");
      await frame.waitForSelector("[data-media-id]", { timeout: 6_000 });
      await menu(page, frame, "add to the timeline", "[data-media-id]");
      await until("once more on the timeline", () => clips(frame), (n) => n === 4, 6_000);
      await menu(page, frame, "remove from the project", "[data-media-id]");
      await until("no file left", () => frame.locator("[data-media-id]").count(), (n) => n === 0, 6_000);
      assert.equal(await clips(frame), 2, "and nothing of it on the timeline");
    });

    await test("a file it cannot use, and one the server did not keep, are said, in the theme's colours", async () => {
      const drop = (name: string, type: string) => frame.evaluate(([name, type]) => {
        const input = document.querySelector<HTMLInputElement>("input[type=file]")!, dt = new DataTransfer();
        dt.items.add(new File(["not a film"], name!, { type: type! }));
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, [name, type]);
      const said = () => frame.locator("[data-sonner-toast]").allInnerTexts();
      await drop("notes.txt", "text/plain");
      await until("why not", said, (all) => all.some((t) => t.includes("notes.txt is not a video, a picture or a sound")), 6_000);
      const [notice, panel] = await frame.evaluate(() => [getComputedStyle(document.querySelector("[data-sonner-toast]")!).backgroundColor, getComputedStyle(document.documentElement).getPropertyValue("--a-s1").trim()]);
      const rgb = /^#(..)(..)(..)$/.exec(panel!);
      if (rgb) assert.equal(notice, `rgb(${rgb.slice(1).map((h) => parseInt(h, 16)).join(", ")})`);
      await page.route("**/api/opencut/file**", (r) => r.fulfill({ status: 507, json: { error: { message: "The disk is full." } } }));
      const png = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 8; return c.toDataURL("image/png"); });
      await frame.evaluate(async (url) => {
        const input = document.querySelector<HTMLInputElement>("input[type=file]")!, dt = new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(url.split(",")[1]!), (c) => c.charCodeAt(0))], "dot.png", { type: "image/png" }));
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, png);
      await until("that it was not kept", said, (all) => all.some((t) => t.includes("dot.png was not kept") && t.includes("The disk is full.")), 8_000);
      await page.unroute("**/api/opencut/file**");
    });

    await test("no strip over the timeline: scenes are in the menu once there are two, and keys zoom it", async () => {
      assert.equal(await frame.locator("section[aria-label=Timeline] [role=slider], section[aria-label=Timeline] >> text=Main scene").count(), 0);
      const found = async (words: string) => {
        await frame.evaluate(() => document.querySelector("canvas")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 100, button: 2 })));
        await page.locator(".pa-board-menu-ask input").fill(words);
        await sleep(250);
        const hits = await page.locator(".pa-board-menu-hits [role=option]").allInnerTexts();
        await page.keyboard.press("Escape");
        await page.waitForSelector(".pa-board-menu", { state: "detached" });
        return hits.join(" | ");
      };
      assert.doesNotMatch(await found("main scene"), /Main scene/, "one scene is nothing to choose from");
      await agent({ name: "video_project", args: { action: "scene_create", name: "Outro" } });
      assert.match(await found("main scene"), /Main scene/);
      await menu(page, frame, "outro");
      await until("the other scene, empty", () => clips(frame), (n) => n === 0);
      await menu(page, frame, "delete outro");
      await until("the first one again, with its clips", () => clips(frame), (n) => n > 0);

      const wide = () => frame.evaluate(() => Math.round(document.querySelector("[data-element-id]")!.getBoundingClientRect().width));
      const before = await wide();
      await frame.locator("section[aria-label=Timeline]").focus().catch(() => undefined);
      await frame.evaluate(() => document.body.focus());
      const key = (k: string) => frame.evaluate((k) => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, ctrlKey: true, bubbles: true, cancelable: true })), k);
      await key("=");
      await until("longer", wide, (w) => w > before);
      await key("-");
      await until("as it was", wide, (w) => Math.abs(w - before) <= 2);
    });

    await test("the ease between two keyframes: from a right-click on one of them", async () => {
      const seen = await agent({ name: "video_look", args: {} });
      const id = /\b([0-9a-f-]{36})\s+text /.exec(seen)?.[1];
      assert.ok(id, seen.slice(0, 600));
      for (const [at, value] of [[0, 0], [1, 1]]) await agent({ name: "video_style", args: { action: "keyframe_set", elementId: id, property: "opacity", at, value } });
      await frame.locator(`[data-element-id="${id}"]`).dispatchEvent("click");
      await menu(page, frame, "ease", '[aria-label="Select keyframe"]');
      const box = frame.locator("[data-radix-popper-content-wrapper]");
      await until("the curve", () => box.innerText().catch(() => ""), (t) => /Presets/.test(t));
      const r = await box.evaluate((el) => { const b = el.getBoundingClientRect(); return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; });
      assert.ok(r, "all of it in the piece");
      await page.keyboard.press("Escape");
    });

    await test("Export shows every choice it makes, and the file it will be", async () => {
      await menu(page, frame, "export");
      const box = frame.locator("[data-radix-popper-content-wrapper]");
      const picked = () => box.locator("[role=radio][aria-checked=true]").allInnerTexts();
      await until("what is picked, in sight", picked, (t) => t.join() === "MP4,High");
      assert.equal(await box.locator("[role=radio]").count(), 6);
      assert.equal(await box.getByRole("switch", { name: "Sound" }).getAttribute("aria-checked"), "true");
      await box.getByRole("radio", { name: "Low" }).dispatchEvent("click");
      await until("the other quality", picked, (t) => t.join() === "MP4,Low");
      await page.keyboard.press("Escape");
    });

    await test("Delete project leaves a blank video to work in", async () => {
      await menu(page, frame, "delete project");
      await press(frame, { name: "Delete", exact: true });
      await sleep(500);
      await until("the editor again, with nothing in it", async () => (await frame.locator("canvas").count()) && (await clips(frame)) === 0, Boolean, 20_000);
      const { projects } = (await app.api("GET", "/api/opencut/projects")).body as { projects: unknown[] };
      assert.equal(projects.length, 1, "the deleted one is gone, the blank one is there");
    });
    await page.close();

    await test("on a phone a panel has the whole width and reaches the foot", async () => {
      const phone = await open("Phone", { ...devices["iPhone 13"] });
      await menu(phone.page, phone.frame, "stickers");
      const [panel, inside, view] = await phone.frame.evaluate(() => [
        ...["[data-phone-panel]", "[data-phone-panel] .panel"].map((sel) => document.querySelector(sel)!.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right, bottom: r.bottom })),
        { left: 0, right: innerWidth, bottom: innerHeight },
      ]);
      for (const [what, r] of Object.entries({ panel, inside })) {
        assert.ok(r.left <= 1 && r.right >= view.right - 1, `${what} across: ${JSON.stringify({ r, view })}`);
        assert.ok(r.bottom >= view.bottom - 1, `${what} to the foot: ${JSON.stringify({ r, view })}`);
      }
      await phone.page.close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
