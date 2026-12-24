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

    const agent = async (steps: { name: string; args: Record<string, unknown> }[], ms = 60_000) => {
      let n = 0;
      app.decide = (req) => {
        if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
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

    await test("it plays: the pictures go on as the time does", async () => {
      await agent([{ name: "video_edit", args: { action: "seek", time: 0 } }]);
      await sleep(400);
      const box = (await picture.boundingBox())!, room = page.viewportSize()!;
      /* What the screen shows, as it is shown, from before it plays: the clip is three seconds, and a slow machine takes most of them to say
         the agent is done and to make a picture when it is asked for one. */
      const cdp = await page.context().newCDPSession(page), shots: { data: string; at: number }[] = [];
      cdp.on("Page.screencastFrame", (f) => { shots.push({ data: f.data, at: f.metadata.timestamp ?? 0 }); void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined); });
      await cdp.send("Page.startScreencast", { format: "png" });
      await agent([{ name: "video_edit", args: { action: "play" } }]);
      await sleep(3500);
      await cdp.send("Page.stopScreencast");
      const seen: number[] = [];
      for (const shot of shots.sort((a, b) => a.at - b.at)) { // they are made side by side, and can come out of order
        seen.push(await eye.evaluate(async ([data, x, y]) => {
          const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
          const g = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
          g.drawImage(img, 0, 0);
          return g.getImageData(Math.round(img.width * x), Math.round(img.height * y), 1, 1).data[1]!;
        }, [shot.data, (box.x + box.width / 4) / room.width, (box.y + box.height / 2) / room.height] as const));
      }
      const first = seen[0]!, last = seen.at(-1)!, on = new Set(seen.filter((l) => l > first + 3 && l < last - 3));
      // A slow machine's last picture is one of the last ten: it leaves out what it has no time for.
      assert.ok(near(first, shown(40), 6) && last > shown(190), `from the first picture to the last: ${seen.join(" ")}`);
      assert.ok(seen.every((l, k) => k === 0 || l >= seen[k - 1]! - 3), `lighter all the way: ${seen.join(" ")}`);
      assert.ok(on.size >= 3, `picture by picture, not in one jump: ${seen.join(" ")}`);
      await agent([{ name: "video_edit", args: { action: "pause" } }]);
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
