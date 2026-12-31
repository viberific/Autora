/**
 * Autora Music as a person uses it, in a real browser: the window opens beside the chat, a first part is one click,
 * notes are drawn on the roll, the song plays and bounces to a real WAV, and what the agent does shows up live.
 *
 *   npx tsx tests/ui-studio.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { focusWork } from "./ui-workspace-ready";
import { CHROME } from "./chrome";
import { OPEN_PANEL, groupNames, groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html") && !process.env.CI) { console.log("  skip  the app is not built (npm run build)"); return; }
  const shots = process.env.STUDIO_SHOTS || "";
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe, args: ["--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 }, acceptDownloads: true });
  const errors: string[] = [];
  const page: Page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const shot = async (name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
  try {
    const s = await app.newSession("Music", "build");
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    const doc = async () => (await app.api("GET", `/api/studio/${s}/doc`)).body.doc;
    const until = async (what: string, fn: () => Promise<boolean> | boolean, ms = 8000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await fn()) return; await sleep(100); }
      throw new Error(`timed out: ${what}`);
    };

    await test("opening it from the server puts the window beside the chat, on an empty song with four ways to start", async () => {
      assert.equal((await app.api("POST", `/api/studio/${s}/open`)).status, 200);
      await page.waitForSelector('[data-pane="studio"] .st-window');
      await focusWork(page, "Music");
      assert.equal(await page.locator(".st-start").count(), 4);
      const ground = await page.locator(".st-window").evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.doesNotMatch(ground, /rgba\(.*, 0\)|transparent/, "a ground of its own: the canvas's grid does not show through the song");
      await shot("1-empty");
    });

    // Music is a piece with no tool bar (MD-2): its tools are in its right-click menu, built from what is picked.
    const menu = page.locator(".pa-board-menu");
    // Escape steps back out of an open group first, then puts the menu away.
    const closeMenu = async () => { for (let i = 0; i < 3 && await menu.count(); i++) { await page.keyboard.press("Escape"); await sleep(120); } assert.equal(await menu.count(), 0, "the menu is put away"); };
    const openMenu = async () => {
      await closeMenu();
      const box = (await page.locator(".st-window .st-transport").boundingBox())!;
      await page.mouse.click(box.x + box.width - 80, box.y + box.height / 2, { button: "right" });
      await menu.waitFor();
    };
    const rows = () => groupNames(menu);
    const icons = async () => (await menu.locator(".pa-board-menu-icons > button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-icon")))) as string[];
    const into = async (group: string) => { await (await groupRow(menu, group)).click(); return menu.locator(OPEN_PANEL); };

    await test("there is no tool bar; the right-click menu holds only what the song needs: an empty song has the way to start", async () => {
      assert.equal(await page.locator(".st-window .rail-bar, .st-window .pdf-bar").count(), 0, "no tool bar and no window bar on a desktop");
      await openMenu();
      assert.deepEqual(await rows(), ["Add track", "Song", "Playback", "File", "Autora"], "an empty song's menu");
      assert.deepEqual(await icons(), ["Play", "Save"], "Play, then Save: Undo and Redo come once there is a step (S-M2b)");
      await closeMenu();
    });

    await test("one click makes a drum part you can hear straight away, and it is saved", async () => {
      await page.click(".st-start:has-text('Beat')");
      await page.waitForSelector(".st-clip");
      await until("the server has the track", async () => (await doc()).tracks.length === 1);
      const d = await doc();
      assert.equal(d.tracks[0].instrument, "kit");
      assert.ok(d.tracks[0].clips[0].notes.length > 20);
      assert.ok(await page.locator(".st-step.is-on").count() > 5, "the drum grid shows the hits");
    });

    await test("with a clip picked the menu grows (Track, Clip, Notes, View, and the clip's own tools on top), and they leave once a new track is picked", async () => {
      await openMenu();
      const labels = await rows();
      for (const l of ["Add track", "Track", "Clip", "Notes", "Song", "Playback", "View", "File"]) assert.ok(labels.includes(l), `${l} is in the menu: ${labels}`);
      for (const l of ["Play", "Split", "Duplicate", "Delete clip", "Mixer"]) assert.ok((await icons()).includes(l), `${l} is on top`);
      await shot("1b-clip-tools");
      await closeMenu();
    });

    await test("a clip is renamed in place from the menu, and no track or clip carries a ⋯ menu or name bar of its own (S-M1, S-X2)", async () => {
      assert.equal(await page.locator(".st-more, .st-menu-wrap, .st-dock-bar, .st-clip-name-input").count(), 0, "no per-track menu or clip bar");
      await openMenu();
      const labels = await rows();
      assert.ok(!labels.includes("Instrument"), "drums with notes can only be drums: no panel with one choice in it (S-M6)");
      assert.ok(labels.includes("Step length"), `a drum clip's steps are named for what they set: ${labels}`);
      const clip = await into("Clip");
      assert.equal(await clip.getByRole("menuitem", { name: "Split in half", exact: true }).count(), 1, "the playhead is not in the clip, so the entry says where it splits");
      await clip.getByRole("menuitem", { name: "Rename", exact: true }).click();
      const field = page.getByRole("textbox", { name: "Clip name" });
      await field.waitFor({ timeout: 5000 });
      await field.fill("Verse beat");
      await field.press("Enter");
      await until("renamed", async () => (await page.locator(".st-clip-name", { hasText: "Verse beat" }).count()) === 1, 5000);
    });

    await test("chords come in the song's key; the piano roll shows them and a click draws a note", async () => {
      await openMenu();
      // Delivered to the chip: the canvas can still be easing toward the new track, so the panel is not yet still.
      await (await into("Add track")).locator(".st-add-chip", { hasText: "Keys" }).dispatchEvent("click");
      await page.waitForSelector(".st-row:nth-child(3)");
      await closeMenu();
      // The new track is what is picked and it has no clip yet, so the clip's own tools are left out of the menu.
      await openMenu();
      assert.ok(!(await icons()).includes("Split"), "the clip tools are gone");
      assert.ok(!(await rows()).includes("Clip"));
      assert.ok((await rows()).includes("Instrument"), "a track that can change has its instruments in the menu");
      assert.ok((await icons()).includes("Mixer"), "the song's own tools stay");
      await closeMenu();
      // Make a clip on the new track by dragging across its lane.
      const lane = page.locator(".st-lane").nth(1);
      const box = (await lane.boundingBox())!;
      const scale = await lane.evaluate((element) => element.getBoundingClientRect().width / (element as HTMLElement).offsetWidth);
      await page.mouse.move(box.x + 8 * scale, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + (8 + 28 * 8) * scale, box.y + box.height / 2, { steps: 6 });
      await page.mouse.up();
      await page.waitForSelector(".st-roll .st-grid");
      const view = (await page.locator(".st-roll-scroll").boundingBox())!;
      await page.mouse.click(view.x + (52 + 120) * scale, view.y + 80 * scale);
      await until("a note is saved", async () => (await doc()).tracks[1]?.clips[0]?.notes.length === 1);
      assert.ok(await page.locator(".st-note").count() >= 1);
      await shot("2-roll");
    });

    await test("with Visible work off, the agent's change appears, lights the clip it touched, and one Ctrl+Z takes it back", async () => {
      const before = (await doc()).tracks.length;
      app.script.push({ tools: [{ name: "studio_make", args: { kind: "bass", progression: "C G Am F", style: "eighths", bars: 4 } }] });
      app.script.push({ text: "Bass line in." });
      await app.turn(s, "add a bass line to my song");
      await until("the bass track shows", async () => (await page.locator(".st-row").count()) === before + 1 + 1 - 0 || (await page.locator(".st-name:has-text('Bass')").count()) > 0);
      await page.waitForSelector(".st-clip.is-flash", { timeout: 4000 });
      await shot("3-agent");
      await page.locator(".st-window").focus();
      await page.keyboard.press("Control+z");
      await until("the bass is gone again", async () => (await page.locator(".st-name:has-text('Bass')").count()) === 0);
      await until("and the server agrees", async () => (await doc()).tracks.length === before);
    });


    await test("play moves the playhead and makes sound; stop brings it back", async () => {
      await page.click(".st-play");
      const head = () => page.evaluate(() => Number(document.querySelector<HTMLElement>(".st-window")!.style.getPropertyValue("--ph") || 0));
      await sleep(900);
      const first = await head();
      await sleep(600);
      const second = await head();
      assert.ok(second > first && first > 0, `the playhead moves (${first} -> ${second})`);
      const clock = await page.textContent(".st-clock");
      assert.notEqual(clock?.trim(), "1.1.1  ·  0:00.0");
      await shot("4-playing");
      await page.click(".st-play");
      await page.click('button[aria-label="Back to the start"]');
      await sleep(200);
      assert.equal(await head(), 0);
    });

    await test("export renders a real WAV with sound in it", async () => {
      await openMenu();
      const file_ = await into("File");
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), file_.getByRole("menuitem", { name: "Export audio (.wav)" }).click()]);
      const file = await download.path();
      const bytes = fs.readFileSync(file!);
      assert.equal(bytes.subarray(0, 4).toString(), "RIFF");
      assert.equal(bytes.subarray(8, 12).toString(), "WAVE");
      assert.ok(bytes.length > 400_000, `${bytes.length} bytes`);
      let peak = 0;
      for (let i = 44; i < bytes.length - 1; i += 2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(i)));
      assert.ok(peak > 2000, `there is sound in it (peak ${peak})`);
      assert.ok(peak < 32767, "and it does not clip");
    });

    await test("the agent can ask the window to bounce the song, and it lands in the thread", async () => {
      app.script.push({ tools: [{ name: "studio_export", args: { name: "demo" } }] });
      app.script.push({ text: "Exported." });
      await app.turn(s, "export the song as a wav", 90_000);
      const arts = JSON.stringify((await app.api("GET", "/api/artifacts")).body);
      assert.ok(arts.includes("demo.wav"));
    });

    await test("the mixer sets levels the agent sees", async () => {
      await openMenu();
      await menu.locator('.pa-board-menu-icons > button[data-icon="Mixer"]').click();
      await page.waitForSelector(".st-strip");
      const fader = page.locator(".st-strip:not(.st-master) .st-fader").first();
      await fader.focus();
      for (let i = 0; i < 25; i++) await page.keyboard.press("ArrowDown");
      await until("volume saved", async () => (await doc()).tracks[0].volume < 0.7);
      await shot("5-mixer");
    });

    await test("a right-click on a note picks it and opens the menu with what notes can do; a held finger opens the same menu; the handle carries the song's name", async () => {
      await closeMenu();
      const lane = page.locator(".st-lane").nth(1);
      await lane.locator(".st-clip").first().click();
      // The mixer is open from the test before: the clip's menu opens it in the piano roll.
      await openMenu();
      await (await into("Clip")).getByRole("menuitem", { name: "Open in the piano roll" }).click();
      const note = page.locator(".st-roll .st-note").first();
      await note.waitFor();
      await note.click({ button: "right" });
      await menu.waitFor();
      const notes = await into("Notes");
      for (const l of ["Humanize", "Delete the picked notes"]) assert.ok(await notes.getByRole("menuitem", { name: l }).count() === 1, `${l} is under Notes`);
      await closeMenu();
      // A finger held still on the transport strip (no tool bar to reach for on a touch screen either).
      const box = (await page.locator(".st-window .st-transport").boundingBox())!;
      await page.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y)!;
        el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", clientX: x, clientY: y, pointerId: 7 }));
      }, [box.x + box.width - 80, box.y + box.height / 2]);
      await menu.waitFor({ timeout: 2000 });
      await page.evaluate(() => document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch", pointerId: 7 })));
      await closeMenu();
      const handle = page.locator('.pw-engine[data-engine="studio"] .pw-handle');
      assert.equal(await handle.count(), 1, "Music has the board's handle");
      assert.match((await handle.innerText()) || "", /\S/, "and it names the song");
    });

    await test("the song zooms in time about the pointer with Ctrl+wheel and by keys, the page and the canvas do not, and no menu entry says it (S-M10)", async () => {
      const lane = (await page.locator(".st-lane").first().boundingBox())!, at = { x: lane.x + 180, y: lane.y + 20 };
      const now = () => page.evaluate((x) => {
        const lane = document.querySelector(".st-lane")!, r = lane.getBoundingClientRect();
        return { beat: parseFloat(getComputedStyle(lane).getPropertyValue("--beat")), under: (x - r.left) / r.width, whole: devicePixelRatio, world: document.querySelector<HTMLElement>(".pa-world")!.style.transform };
      }, at.x);
      const before = await now();
      await page.mouse.move(at.x, at.y);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -200);
      await page.keyboard.up("Control");
      await until("a wider beat", async () => (await now()).beat > before.beat * 1.4);
      const after = await now();
      assert.ok(Math.abs(after.under - before.under) < 0.01, `what was under the pointer is still there: ${before.under} -> ${after.under}`);
      assert.equal(after.whole, before.whole, "the page is not zoomed");
      assert.equal(after.world, before.world, "nor the canvas");
      await page.locator(".st-window").focus();
      await page.keyboard.press("Control+-");
      await until("a step back", async () => (await now()).beat < after.beat);
      await openMenu();
      await into("View");
      assert.doesNotMatch(await menu.innerText(), /zoom/i);
      await closeMenu();
    });

    await test("on a phone it sits in the pinned view without spilling sideways", async () => {
      const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const p2 = await phone.newPage();
      p2.on("pageerror", (e) => errors.push(e.message));
      await p2.goto(`${app.base}/?session=${s}`);
      await p2.waitForSelector(".st-window", { timeout: 15_000 });
      await focusWork(p2, "Music");
      const wide = await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(wide, false, "no sideways page scroll");
      if (shots) await p2.screenshot({ path: `${shots}/6-phone.png` });
      /* No bar on a phone either (DO-7, S-F1): a press and hold on the song opens its menu (S-M1), and Maximise in File is
         the card it is made. */
      assert.equal(await p2.locator(".st-window .pdf-bar, .st-window .pdf-full-btn").count(), 0, "no window bar on a phone");
      const at = (await p2.locator(".st-window .st-transport").boundingBox())!;
      const cdp = await phone.newCDPSession(p2);
      const point = [{ x: at.x + at.width - 80, y: at.y + at.height / 2, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point });
      await sleep(800);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      const phoneMenu = p2.locator(".pa-board-menu");
      await phoneMenu.waitFor({ timeout: 5_000 });
      await (await groupRow(phoneMenu, "File")).dispatchEvent("click");
      await phoneMenu.locator(OPEN_PANEL).getByRole("menuitem", { name: /^Restore/ }).dispatchEvent("click");
      await p2.waitForSelector(".st-window:not(.is-full)");
      await focusWork(p2, "Music");
      await p2.waitForSelector(".st-window.is-full");
      assert.equal(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false);
      await sleep(500);
      if (shots) await p2.screenshot({ path: `${shots}/7-phone-full.png` });
      // Two fingers zoom the song while it fills the screen, and leave no clip behind them.
      const beat = () => p2.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".st-lane")!).getPropertyValue("--beat")));
      const was = await beat(), clips = await p2.locator(".st-clip").count(), arr = (await p2.locator(".st-arr-scroll").boundingBox())!;
      const two = (gap: number) => [-1, 1].map((side, id) => ({ x: arr.x + arr.width * 0.65 + side * gap, y: arr.y + 60, radiusX: 4, radiusY: 4, force: 1, id }));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: two(24) });
      for (let gap = 28; gap <= 60; gap += 4) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: two(gap) });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(300);
      assert.ok(await beat() > was * 1.8, `${was} -> ${await beat()}`);
      assert.equal(await p2.locator(".st-clip").count(), clips);
      assert.equal(await p2.evaluate(() => visualViewport!.scale), 1, "the page is not zoomed");
      await phone.close();
    });

    assert.deepEqual(errors.filter((e) => !/favicon|manifest|Failed to load resource/.test(e)), [], "no errors in the page");
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
