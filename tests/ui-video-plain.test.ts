/**
 * The video editor where Autora usually is at home: a plain http address (http://umbrel.local). A browser gives a page no
 * video decoder and no encoder there, and every clip was a black square with no sound that could not be exported. The
 * pictures now come from an ordinary <video>, the sound is decoded whole, and an export is recorded (opencut-editor/src/autora/plain/).
 *
 * tests/fixtures/steps.mp4 says which picture it is showing: the left half is lighter with every picture (3 s, 24 a second), the right
 * half is another grey each second, and its sound is off for the second second.
 *
 * Needs the editor built (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-video-plain.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { build } from "esbuild";
import { chromium, type Page } from "playwright-core";
import { CHROME, chromeWithFilm, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { placed } from "../opencut-editor/src/autora/plain/placed";

const HOST = "umbrel.local";
let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** The greys of the two halves of a picture, read by the browser. */
const halves = (page: Page, url: string) => page.evaluate(async (src) => {
  const img = await createImageBitmap(await (await fetch(src)).blob());
  const g = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
  g.drawImage(img, 0, 0);
  return [0.25, 0.75].map((x) => g.getImageData(Math.round(img.width * x), Math.round(img.height / 2), 1, 1).data[1]!) as [number, number];
}, url);
/** What a grey written in a video looks like on a screen: a video's black is 16 and its white 235. */
const shown = (grey: number) => ((grey - 16) * 255) / 219;
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;

async function main() {
  await test("a recording that left pictures out still puts each one where it belongs", () => {
    assert.deepEqual(placed([0, 40, 80], [0, 41, 83]), [0, 1, 2]);
    assert.deepEqual(placed([0, 82, 121], [0, 40, 80, 120]), [0, 2, 3], "the second picture was never recorded");
    assert.deepEqual(placed([0, 1, 2], [0, 40]), [0, 1], "never more pictures than were drawn");
  });

  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/opencut-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: await chromeWithFilm(), args: [...GPU_ARGS, `--host-resolver-rules=MAP ${HOST} 127.0.0.1`, "--no-proxy-server"] });
  try {
    const s = await app.newSession("Home", "build");
    await app.api("POST", `/api/panacea/${s}/open`);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const wrong: string[] = [];
    page.on("pageerror", (e) => wrong.push(String(e)));
    await page.goto(`${app.base.replace("127.0.0.1", HOST)}/?session=${s}`);
    await page.waitForSelector(".pa-board", { timeout: 20_000 });
    // A second page where the browser has everything, to look at what came out.
    const eye = await browser.newPage();
    await eye.goto(`${app.base}/api/artifacts`); // not the app: every page of it holds the last chat's editor, which would take half the commands

    let told = ""; // what the last tool answered
    const agent = async (steps: { name: string; args: Record<string, unknown> }[], ms = 60_000) => {
      let n = 0;
      app.decide = (req) => {
        if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
        if (n > 0) told = req.last;
        return n < steps.length && req.tools.includes(steps[n]!.name) ? { tools: [steps[n++]!] } : { text: "Done." };
      };
      const events = await app.turn(s, "work on the video", ms);
      assert.deepEqual(events.filter((e) => e.kind === "tool.error").map((e) => e.payload.error), []);
      assert.equal(n, steps.length, "every step was taken");
      return events;
    };
    await test("a clip shows its pictures, not a black square", async () => {
      assert.equal(await page.evaluate(() => typeof VideoDecoder), "undefined", "this address has no decoder: what the test is about");
      const up = await fetch(`${app.base}/api/panacea/${s}/import?name=steps.mp4`, { method: "POST", headers: { "Content-Type": "video/mp4" }, body: fs.readFileSync("tests/fixtures/steps.mp4") });
      assert.equal(up.status, 200, await up.clone().text());
      for (const [time, left, right] of [[0, 40, 60], [1.5, 130, 120], [2.5, 190, 200]] as const) {
        const shot = (await agent([{ name: "video_frame", args: { time } }])).filter((e) => e.kind === "media.image").at(-1);
        assert.ok(shot, "a picture of the frame");
        const [l, r] = await halves(eye, `/api/sessions/${s}/blobs/${(shot as unknown as { blob: string }).blob}`);
        assert.ok(near(l, shown(left), 4) && near(r, shown(right), 4), `at ${time} s it shows ${l}/${r}, not ${shown(left)}/${shown(right)}`);
      }
      assert.deepEqual(wrong, []);
    });

    await test("a picture that is slow to come is waited for, not the one before it drawn in its place", async () => {
      const code = await build({ entryPoints: ["opencut-editor/src/autora/plain/frames.ts"], bundle: true, format: "iife", globalName: "Film", write: false });
      const bare = await browser.newPage();
      await bare.goto(`${app.base}/api/artifacts`);
      await bare.evaluate(`${code.outputFiles[0]!.text}; globalThis.Film = Film;`);
      const told = await bare.evaluate(async (b64) => {
        // The browser says a picture is there 0.7 s late, as beside other work on a small computer.
        const real = HTMLVideoElement.prototype.requestVideoFrameCallback; let says = 0;
        HTMLVideoElement.prototype.requestVideoFrameCallback = function (then) { return real.call(this, (...all) => { setTimeout(() => { says += 1; then(...all); }, 700); }); };
        const { clipFrames } = (window as unknown as { Film: { clipFrames: { frameAt: (what: { mediaId: string; file: Blob; time: number }) => Promise<unknown> } } }).Film;
        const file = await (await fetch(`data:video/mp4;base64,${b64}`)).blob();
        await clipFrames.frameAt({ mediaId: "steps", file, time: 2.5 });
        const before = says;
        await clipFrames.frameAt({ mediaId: "steps", file, time: 0 });
        return [before, says];
      }, fs.readFileSync("tests/fixtures/steps.mp4").toString("base64"));
      assert.deepEqual(told, [1, 2], "each was drawn once the browser had said it was there");
      await bare.close();
    });

    const editor = page.frameLocator('iframe[src*="opencut-editor"]');
    const picture = editor.locator("canvas").first();
    const onScreen = async () => halves(eye, `data:image/png;base64,${(await picture.screenshot()).toString("base64")}`);

    await test("a look at another moment leaves the person's own picture on the screen", async () => {
      await agent([{ name: "video_edit", args: { action: "seek", time: 0.5 } }]);
      await sleep(400);
      const mine = await onScreen();
      assert.ok(near(mine[0], shown(70), 6), `the picture at half a second is on the screen: ${mine.join("/")}`);
      await agent([{ name: "video_frame", args: { time: 2.5 } }]);
      await sleep(400);
      const still = await onScreen();
      assert.ok(near(still[0], mine[0], 4) && near(still[1], mine[1], 4), `it was ${mine.join("/")} and is ${still.join("/")}`);
    });

    /** The greys of the left half as the screen shows them, from before the clip plays until its last picture is there. What the screen
        shows, as it is shown: the clip is three seconds, and a slow machine takes most of them to say the agent is done, or to make a
        picture when it is asked for one. */
    const played = async () => {
      await agent([{ name: "video_edit", args: { action: "seek", time: 0 } }]);
      for (let i = 0; i < 40 && !near((await onScreen())[0], shown(40), 6); i++) await sleep(150);
      const box = (await picture.boundingBox())!, room = page.viewportSize()!;
      const cdp = await page.context().newCDPSession(page), shots: { data: string; at: number }[] = [];
      cdp.on("Page.screencastFrame", (f) => { shots.push({ data: f.data, at: f.metadata.timestamp ?? shots.at(-1)?.at ?? 0 }); void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined); });
      const greyOf = (shot: { data: string } | undefined) => (shot ? eye.evaluate(async ([data, x, y]) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const g = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
        g.drawImage(img, 0, 0);
        return g.getImageData(Math.round(img.width * x), Math.round(img.height * y), 1, 1).data[1]!;
      }, [shot.data, (box.x + box.width / 4) / room.width, (box.y + box.height / 2) / room.height] as const) : Promise.resolve(0));
      await cdp.send("Page.startScreencast", { format: "png" });
      // The browser's first shot can be of the page before the editor is drawn into it (always the same grey, 51), so the film begins
      // at the shot that has the first picture, and only then is the clip played. A look at the page makes the browser send another.
      for (let i = 0; i < 40 && !near(await greyOf(shots.at(-1)), shown(40), 6); i++) { await onScreen(); await sleep(100); }
      shots.splice(0, shots.length - 1);
      await agent([{ name: "video_edit", args: { action: "play" } }]);
      const end = Date.now() + 15_000;
      while (Date.now() < end && !near(await greyOf(shots.at(-1)), shown(217.5), 4)) await sleep(250);
      await cdp.send("Page.stopScreencast");
      await cdp.detach();
      const seen: number[] = [];
      for (const shot of shots.sort((a, b) => a.at - b.at)) seen.push(await greyOf(shot)); // they are made side by side, and can come out of order
      await agent([{ name: "video_edit", args: { action: "pause" } }]);
      return seen;
    };
    const goesOn = (seen: number[]) => {
      const first = seen[0]!, last = seen.at(-1)!;
      assert.ok(near(first, shown(40), 6) && near(last, shown(217.5), 4), `from the first picture to the very last, which stays: ${seen.join(" ")}`);
      assert.ok(seen.every((l, k) => k === 0 || l >= seen[k - 1]! - 3), `lighter all the way: ${seen.join(" ")}`);
    };

    await test("it plays: the pictures go on as the time does", async () => {
      const seen = await played();
      goesOn(seen);
      assert.ok(seen.some((l) => l > seen[0]! + 3 && l < seen.at(-1)! - 3), `picture by picture, not in one jump: ${seen.join(" ")}`);
      assert.deepEqual(wrong, []);
    });

    await test("a clip that was sped up or slowed down does not run away from the editor, and never goes back", async () => {
      const frame = page.frames().find((f) => f.url().includes("/opencut-editor/"))!;
      await agent([{ name: "video_look", args: {} }]);
      const elementId = /\b([0-9a-f-]{36})\s+video "steps\.mp4" of /.exec(told)?.[1];
      assert.ok(elementId, told);
      for (const rate of [2, 0.5, 0.02]) {
        await agent([{ name: "video_style", args: { action: "retime", elementId, rate } }, { name: "video_edit", args: { action: "seek", time: 0 } }]);
        await sleep(300);
        // Where the clip is, and what the editor's own clock says, again and again while it plays.
        await frame.evaluate(() => {
          const video = document.querySelector<HTMLVideoElement>("body > video")!, at: [number, number][] = [];
          const clock = [...document.querySelectorAll("*")].find((el) => el.childElementCount === 0 && /^\d\d:\d\d:\d\d:\d\d$/.test(el.textContent ?? ""))!;
          const noting = window.setInterval(() => {
            const [, , s, f] = clock.textContent!.split(":").map(Number);
            if (s || f) at.push([s! + f! / 24, video.currentTime]);
          }, 15);
          Object.assign(window, { at, noting });
        });
        await agent([{ name: "video_edit", args: { action: "play" } }]);
        await frame.waitForFunction(() => (window as unknown as { at: unknown[] }).at.length > 0, undefined, { timeout: 20_000 });
        await sleep(rate === 2 ? 1500 : rate === 0.5 ? 3000 : 6000); // the slowest is slower than a <video> can go, and was further ahead every second
        const at = await frame.evaluate(() => {
          const kept = window as unknown as { at: [number, number][]; noting: number };
          window.clearInterval(kept.noting);
          return kept.at;
        });
        await agent([{ name: "video_edit", args: { action: "pause" } }]);
        // While it plays: at its end the editor settles on its own last picture, which can be one the clip had just passed.
        const there = at.filter(([now, c]) => c < 2.9 && now * rate < 2.9);
        // Behind is a busy machine, which leaves pictures out; ahead is a clip that goes at the wrong speed.
        const off = there.slice(Math.floor(there.length * 0.75)).map(([now, c]) => c - now * rate).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a), Infinity);
        assert.ok(off < 0.45, `at ${rate} times its speed it is ${off.toFixed(2)} s ahead of the editor`);
        assert.ok(there.every(([, c], k) => k === 0 || c >= there[k - 1]![1] - 0.02), `at ${rate} times its speed it goes back: ${there.map(([, c]) => c.toFixed(2)).join(" ")}`);
      }
      await agent([{ name: "video_style", args: { action: "retime", elementId, rate: 1 } }]);
      assert.deepEqual(wrong, []);
    });

    await test("on a busy machine it leaves pictures out, and never goes back to one that was shown", async () => {
      const frame = page.frames().find((f) => f.url().includes("/opencut-editor/"))!;
      // Held up again and again, for longer at times, as beside other work on a small computer.
      await frame.evaluate(() => {
        let n = 0;
        (window as unknown as { busy: number }).busy = window.setInterval(() => { const until = performance.now() + [60, 240, 90, 160, 30][n++ % 5]!; while (performance.now() < until); }, 200);
      });
      try { for (let time = 0; time < 3; time++) goesOn(await played()); } finally { await frame.evaluate(() => window.clearInterval((window as unknown as { busy: number }).busy)); }
      assert.deepEqual(wrong, []);
    });

    await test("it is exported: every picture in its place, and the sound with it", async () => {
      const done = (await agent([{ name: "video_export", args: { maxHeight: 360 } }], 90_000)).filter((e) => e.kind === "media.file").at(-1);
      assert.ok(done, "the file is in the thread");
      const got = await eye.evaluate(async (src) => {
        const bytes = await (await fetch(src)).arrayBuffer();
        const video = document.createElement("video");
        video.muted = true;
        video.src = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
        await new Promise((r, no) => { video.onloadeddata = r; video.onerror = () => no(new Error("the exported file does not play")); });
        const g = new OffscreenCanvas(320, 180).getContext("2d", { willReadFrequently: true })!;
        const pictures: number[][] = [];
        for (let i = 2; i < 70; i += 6) {
          const there = new Promise((r) => { video.onseeked = r; });
          const ready = new Promise((r) => { video.requestVideoFrameCallback(r); }); // "seeked" can come before the picture does
          video.currentTime = (i + 0.5) / 24;
          await Promise.all([there, ready]);
          g.drawImage(video, 0, 0, 320, 180);
          pictures.push([i, g.getImageData(80, 90, 1, 1).data[1]!]);
        }
        const sound = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(bytes);
        const d = sound.getChannelData(0);
        const loud = [0.5, 1.5, 2.5].map((t) => Math.sqrt(d.slice(t * 44_100 - 8000, t * 44_100 + 8000).reduce((n, v) => n + v * v, 0) / 16_000));
        return { size: [video.videoWidth, video.videoHeight], length: video.duration, pictures, loud };
      }, `/api/artifacts/${(done.payload as { id: string }).id}`);
      assert.deepEqual(got.size, [160, 90], "the size of the project, which took the clip's");
      assert.ok(near(got.length, 3, 0.1), `${got.length} s long`);
      // Each picture is 2.5 lighter than the last (in the clip's own scale), so one out of place shows.
      const first = got.pictures[0]!, last = got.pictures.at(-1)!;
      const step = (last[1]! - first[1]!) / (last[0]! - first[0]!);
      assert.ok(step > 2, `it goes on: ${JSON.stringify(got.pictures)}`);
      for (const [i, l] of got.pictures) assert.ok(near(l!, first[1]! + (i! - first[0]!) * step, 1.6 * step), `picture ${i} is ${l}: ${JSON.stringify(got.pictures)}`);
      assert.ok(got.loud[0]! > 0.1 && got.loud[1]! < 0.02 && got.loud[2]! > 0.1, `sound, silence, sound: ${got.loud.join(" ")}`);
      assert.deepEqual(wrong, []);
    });
  } finally {
    await browser.close();
    await app.stop();
  }
}

main().then(() => console.log(`\n${passed} passed`), (err) => { console.error(err); process.exit(1); });
