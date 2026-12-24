/**
 * The Artifacts page in a real browser: a video's card shows a picture of the video, one that cannot be played keeps the tile that
 * names its kind, and on a phone the three filters say their words whole.
 *
 * Skips without a browser.
 *
 *   npx tsx tests/ui-artifacts.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
async function waitFor(what: string, ok: () => Promise<boolean>, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await ok().catch(() => false)) return;
  throw new Error(`timed out waiting for ${what}`);
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  Autora is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    for (const [name, body] of [["steps.mp4", fs.readFileSync("tests/fixtures/steps.mp4")], ["broken.mp4", Buffer.from("this is not a video")]] as const) {
      const up = await fetch(`${app.base}/api/artifacts`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": name, "X-File-Type": "video/mp4" }, body });
      assert.ok(up.ok, `${name}: ${up.status}`);
    }
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto(`${app.base}/?page=artifacts`);
    const card = (name: string) => page.locator(".art-card", { hasText: name });
    await card("steps.mp4").waitFor({ timeout: 15_000 });

    await test("a video's card shows a frame of it, and one that cannot be played keeps its tile", async () => {
      await card("steps.mp4").scrollIntoViewIfNeeded();
      await waitFor("the clip's own picture", async () => await card("steps.mp4").locator("video").evaluate((v: HTMLVideoElement) => v.readyState >= 2 && v.videoWidth > 0 && v.paused && v.muted));
      assert.equal(await card("steps.mp4").locator(".art-badge").innerText(), "MP4", "and still says what it is");
      await card("broken.mp4").scrollIntoViewIfNeeded();
      await waitFor("the tile of the broken one", async () => (await card("broken.mp4").locator("video").count()) === 0 && /MP4/.test(await card("broken.mp4").locator(".art-tile").innerText()));
      assert.equal(await card("broken.mp4").locator(".art-badge").count(), 0, "its kind is said once");
    });

    await test("on a phone each filter's words fit it, whichever is chosen", async () => {
      const cut = await page.evaluate(() => {
        const out: string[] = [], pen = document.createElement("canvas").getContext("2d")!;
        for (const s of document.querySelectorAll<HTMLSelectElement>(".art-select select")) {
          const c = getComputedStyle(s), arrow = 22;
          pen.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
          const room = s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) - arrow;
          for (const o of s.options) if (pen.measureText(o.text).width > room) out.push(`${o.text} needs ${Math.round(pen.measureText(o.text).width)}, has ${Math.round(room)}`);
        }
        return out;
      });
      assert.deepEqual(cut, []);
    });
    await context.close();
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
