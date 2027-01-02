/**
 * An animation on the canvas in a real browser (src/components/panacea/AnimView.tsx, animMenu.tsx, src/lib/panacea/animFilm.ts): made from
 * New, somebody put on it and sent somewhere from the right-click menu, dragged about, played, timed on its timeline; then saved as a
 * video that is see-through, and as a game's pictures by Autora.
 *
 * Needs a build (npm run build).
 *
 *   npx tsx tests/ui-animation.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import type { AnimState } from "../src/lib/panacea/anim";
import { sleep, startApp } from "./e2e-harness";
import { CHROME, GPU_ARGS } from "./chrome";
import { emptySpot, workspaceReady } from "./ui-workspace-ready";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  try {
    const s = await app.newSession("Animation", "build");
    const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    assert.equal((await app.api("POST", `/api/panacea/${s}/open`)).status, 200);
    await page.waitForSelector(".pa-board");
    await workspaceReady(page, { blank: true });
    const surface = async () => (await app.api("GET", `/api/panacea/${s}/doc`)).body.doc.surfaces.find((x: { kind: string }) => x.kind === "animation") as { id: string; anim: AnimState };
    const until = async <T>(what: string, fn: () => Promise<T | null | undefined | false>, ms = 10_000): Promise<T> => {
      const end = Date.now() + ms;
      while (Date.now() < end) { const got = await fn().catch(() => null); if (got) return got; await sleep(100); }
      throw new Error(`timed out: ${what}`);
    };
    /** A place on the stage, in the stage's own pixels, on the screen. */
    const at = async (x: number, y: number) => { const r = (await page.locator(".pa-anim-frame canvas").boundingBox())!, a = (await surface()).anim; return { x: r.x + (x / a.w) * r.width, y: r.y + (y / a.h) * r.height }; };
    const menu = async (where: { x: number; y: number }, group: RegExp, entry: string) => {
      await page.mouse.click(where.x, where.y, { button: "right" });
      await page.getByRole("menuitem", { name: "All commands" }).click();
      await page.getByRole("menuitem", { name: group }).last().click();
      await page.getByRole("menuitem", { name: entry, exact: true }).last().click();
    };
    const drag = async (from: { x: number; y: number }, dx: number, dy = 0) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 3 }); await page.mouse.move(from.x + dx, from.y + dy, { steps: 3 }); await page.mouse.up(); };

    await test("New, Media, Animation puts a stage on the canvas, with nobody on it and no words", async () => {
      const spot = await emptySpot(page);
      await page.mouse.click(spot.x, spot.y, { button: "right" });
      await page.getByRole("menuitem", { name: /^New/ }).hover();
      await page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem", { name: "Animation" }).click();
      await page.waitForSelector(".pa-anim-frame canvas");
      await until("it is kept", surface);
      assert.equal((await page.locator(".pa-anim-stage").innerText()).trim(), "");
    });

    await test("somebody is added where the stage was pressed, and walks to the next place pressed", async () => {
      await menu(await at(250, 600), /^Characters/, "Woman");
      const a = await until("the woman", async () => (await surface()).anim.actors[0]);
      assert.ok(Math.abs(a.x - 250) < 4 && Math.abs(a.y - 600) < 4, JSON.stringify(a));
      await menu(await at(1000, 600), /^Woman does/, "Walk here");
      const walk = await until("the walk", async () => (await surface()).anim.actors[0]!.moves[0]);
      assert.ok(Math.abs(walk.to!.x - 1000) < 4, JSON.stringify(walk));
      assert.equal(await page.locator(".pa-anim-move").innerText(), "Walk");
    });

    await test("Space plays it, straight from the menu; it stops at its end", async () => {
      const head = () => page.locator(".pa-anim-rule").getAttribute("aria-valuenow").then(Number);
      await page.keyboard.press("Space");
      await until("it goes on", async () => (await head()) > 0.4);
      await page.keyboard.press("Space");
      await page.getByRole("button", { name: "Play" }).waitFor();
      const held = await head();
      await sleep(300);
      assert.equal(await head(), held, "and Space stops it");
      await page.keyboard.press("Space");
      await until("it ends", async () => (await page.getByRole("button", { name: "Play" }).count()) && (await head()) === (await surface()).anim.long);
    });

    await test("dragging her where she has arrived moves the place she walks to", async () => {
      const was = (await surface()).anim.actors[0]!.moves[0]!;
      await drag(await at(1000, 500), 60);
      const now = await until("the other place", async () => { const m = (await surface()).anim.actors[0]!.moves[0]!; return m.to!.x !== was.to!.x && m; });
      assert.ok(now.to!.x > was.to!.x + 50 && now.for > was.for, JSON.stringify([was, now]));
    });

    await test("on the timeline a move is dragged later, and longer by its end; Delete takes it away and Undo brings it back", async () => {
      const bar = page.locator(".pa-anim-move");
      const box = (await bar.boundingBox())!;
      await drag({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, 40);
      const late = await until("later", async () => { const m = (await surface()).anim.actors[0]!.moves[0]!; return m.from > 0 && m; });
      const moved = (await bar.boundingBox())!;
      await drag({ x: moved.x + moved.width - 3, y: moved.y + moved.height / 2 }, 50);
      await until("longer", async () => (await surface()).anim.actors[0]!.moves[0]!.for > late.for);
      await page.keyboard.press("Delete");
      await until("gone", async () => (await surface()).anim.actors[0]!.moves.length === 0);
      await page.keyboard.press("Control+z");
      await until("back", async () => (await surface()).anim.actors[0]!.moves.length === 1);
    });

    await test("Autora adds to it with the same list, and the window shows it", async () => {
      app.script = [{ tools: [{ name: "panacea_animate", args: { ops: [{ op: "add", as: "dog", x: 120, y: 640 }, { op: "do", who: "dog", what: "run", to: { x: 820 } }, { op: "stage", long: 2 }] } }] }, { text: "The dog runs after her." }];
      await app.turn(s, "Make a dog run after her on the animation canvas.");
      await page.getByRole("button", { name: "Dog", exact: true }).waitFor();
      assert.equal((await surface()).anim.actors[1]!.moves[0]!.do, "run");
    });

    /** What the page makes of a file: how big and how long it is, and how see-through it is in a corner and anywhere. */
    const look = (id: string, film: boolean) => page.evaluate(async ({ id, film }) => {
      const src = `/api/artifacts/${id}`;
      const el = film ? document.createElement("video") : new Image();
      if (el instanceof HTMLVideoElement) { el.muted = true; el.src = src; await new Promise((ok, no) => { el.onloadeddata = ok; el.onerror = () => no(new Error("cannot be played")); }); const there = new Promise((ok) => { el.onseeked = ok; }); el.currentTime = 1; await there; } else { el.src = src; await el.decode(); }
      const [w, h] = el instanceof HTMLVideoElement ? [el.videoWidth, el.videoHeight] : [el.naturalWidth, el.naturalHeight];
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const ctx = c.getContext("2d")!; ctx.drawImage(el, 0, 0);
      const px = ctx.getImageData(0, 0, w, h).data; let solid = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]! > 200) solid += 1;
      return { w, h, long: el instanceof HTMLVideoElement ? el.duration : 0, corner: px[3]!, solid };
    }, { id, film });

    await test("Export video is a film as long as it lasts, see-through round them", async () => {
      const a = (await surface()).anim;
      const spot = await at(640, 100);
      await page.mouse.click(spot.x, spot.y, { button: "right" });
      await page.getByRole("menuitem", { name: "Export video" }).first().click();
      const film = await until("the film", async () => ((await app.api("GET", "/api/artifacts")).body.artifacts ?? []).find((x: { mime: string }) => /^video\//.test(x.mime)) as { id: string; name: string } | undefined, 40_000);
      const got = await look(film.id, true);
      assert.deepEqual([got.w, got.h], [a.w, a.h]);
      assert.ok(Math.abs(got.long - a.long) < 0.1, `${got.long} s for ${a.long}`);
      assert.equal(got.corner, 0, "nothing in the corner");
      assert.ok(got.solid > 5000, `somebody in it (${got.solid})`);
    });

    await test("Autora saves a walk as a game's pictures, one size with the feet in one place", async () => {
      app.script = [{ tools: [{ name: "panacea_export", args: { surface: (await surface()).id, format: "frames", who: "Woman", move: "walk", count: 6 } }] }, { text: "Six pictures." }];
      await app.turn(s, "Export her walk on the canvas for my game.");
      const all = ((await app.api("GET", "/api/artifacts")).body.artifacts as Array<{ id: string; name: string }>).filter((x) => /^Woman walk \d\d\.png$/.test(x.name));
      assert.equal(all.length, 6);
      const seen = await Promise.all(all.map((x) => look(x.id, false)));
      assert.equal(new Set(seen.map((x) => `${x.w}x${x.h}`)).size, 1);
      assert.ok(seen.every((x) => x.corner === 0 && x.solid > 2000));
    });

    await test("in the video editor the film is still see-through: the colour behind it shows round her", async () => {
      if (!fs.existsSync("dist/opencut-editor/index.html")) { console.log("  skip  the video editor is not built"); return; }
      const film = ((await app.api("GET", "/api/artifacts")).body.artifacts as Array<{ id: string; mime: string }>).find((x) => /^video\//.test(x.mime))!;
      const chat = await app.newSession("Film", "build");
      const other = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
      await other.goto(`${app.base}/?session=${chat}`);
      await other.waitForSelector(".composer");
      const steps: Array<(last: string) => { name: string; args: Record<string, unknown> }> = [
        () => ({ name: "video_open", args: { new: "Film" } }),
        () => ({ name: "video_import", args: { file: film.id } }),
        (last) => ({ name: "video_edit", args: { action: "add_clip", mediaId: /as ([0-9a-f-]{36})/.exec(last)?.[1] } }),
        () => ({ name: "video_project", args: { action: "settings", background: { type: "color", color: "#00aa44" } } }),
        () => ({ name: "video_frame", args: { time: 1, width: 640 } }),
      ];
      let n = 0;
      app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : n < steps.length ? { tools: [steps[n++]!(req.last)] } : { text: "Done." };
      const events = await app.turn(chat, "Put my film in a video with a green background.", 90_000);
      app.decide = null;
      const shot = events.filter((e) => e.kind === "media.image").at(-1);
      assert.ok(shot, events.filter((e) => e.kind === "tool.error").map((e) => JSON.stringify(e.payload)).join("\n"));
      const px = await other.evaluate(async (src) => {
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext("2d")!; ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data; let green = 0, other = 0;
        for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]!) < 30 && Math.abs(d[i + 1]! - 170) < 30 && Math.abs(d[i + 2]! - 68) < 30) green += 1; else other += 1;
        return { green, other };
      }, `/api/sessions/${chat}/blobs/${(shot as unknown as { blob: string }).blob}`);
      assert.ok(px.green > (px.green + px.other) * 0.8 && px.other > 800, JSON.stringify(px));
      await other.close();
    });

    await test("maximised, the timeline is the foot of it and the stage has the rest", async () => {
      await page.getByRole("button", { name: "Maximise Animation" }).or(page.locator(".pa-surface.is-animation .pw-handle").getByRole("button", { name: /Maximise/ })).first().click();
      await page.waitForSelector(".pa-surface.is-animation.is-max");
      await sleep(500);
      const [piece, time, stage] = [(await page.locator(".pa-surface.is-animation").boundingBox())!, (await page.locator(".pa-anim-time").boundingBox())!, (await page.locator(".pa-anim-frame canvas").boundingBox())!];
      assert.ok(time.y + time.height <= piece.y + piece.height + 1 && stage.y + stage.height <= time.y + 1, JSON.stringify({ piece, time, stage }));
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/max.png` });
    });

    await test("on a phone a finger drags somebody, and a held finger opens the piece's menu", async () => {
      const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })).newPage();
      phone.on("pageerror", (e) => errors.push(e.message));
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector(".pa-anim-frame canvas", { timeout: 20_000 });
      await sleep(1500);
      if (process.env.SHOT) await phone.screenshot({ path: `${process.env.SHOT}/phone.png` });
      const a = (await surface()).anim, woman = a.actors[0]!, r = (await phone.locator(".pa-anim-frame canvas").boundingBox())!;
      const p = { x: r.x + (woman.x / a.w) * r.width, y: r.y + ((woman.y - woman.size / 2) / a.h) * r.height };
      const touch = await phone.context().newCDPSession(phone);
      const send = (type: string, points: Array<{ x: number; y: number }>) => touch.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
      await send("touchStart", [p]);
      for (let i = 1; i <= 6; i++) { await send("touchMove", [{ x: p.x + i * 6, y: p.y - i * 2 }]); await sleep(30); }
      await send("touchEnd", []);
      await until("she has moved", async () => (await surface()).anim.actors[0]!.x > woman.x + 20);
      await send("touchStart", [{ x: r.x + r.width * 0.5, y: r.y + r.height * 0.2 }]);
      await sleep(900);
      await send("touchEnd", []);
      await phone.locator(".pa-board-menu").first().waitFor({ timeout: 5000 });
      if (process.env.SHOT) await phone.screenshot({ path: `${process.env.SHOT}/phone2.png` });
    });

    assert.deepEqual(errors, []);
    console.log(`${passed} passed`);
  } finally {
    await browser.close();
    await app.stop();
  }
}
void main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
