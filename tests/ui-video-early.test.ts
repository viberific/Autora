/**
 * A file brought into a video the moment it opens stays in it. The editor reads a project's files as it opens it, and what arrived
 * meanwhile was wiped by the list it had asked for before: a clip dropped on an empty canvas could answer "No media with id".
 *
 * Needs the editor built (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-video-early.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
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
  try {
    for (const [name, first] of [["the very first video", "drop"], ["a new video, with others there", "agent"]] as const) {
      await test(`${name}: a clip that comes while it is still being read is on its timeline`, async () => {
        const s = await app.newSession(name, "build");
        await app.api("POST", `/api/panacea/${s}/open`);
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        // The list of a project's files answers late, as it does on a small machine: as it was when it was asked for.
        await page.route("**/api/opencut/kv", async (route) => {
          const asked = route.request().postData() ?? "";
          const answer = await route.fetch();
          if (/"op":"list"/.test(asked)) await sleep(1200);
          await route.fulfill({ response: answer });
        });
        await page.goto(`${app.base}/?session=${s}`);
        await page.waitForSelector(".pa-board", { timeout: 20_000 });
        if (first === "agent") {
          let at = 0;
          app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
            : at++ === 0 ? { tools: [{ name: "video_open", args: { new: "Another" } }] } : { text: "Done." });
          await app.turn(s, "a new video", 60_000);
        }
        const up = await fetch(`${app.base}/api/panacea/${s}/import?name=steps.mp4`, { method: "POST", headers: { "Content-Type": "video/mp4" }, body: fs.readFileSync("tests/fixtures/steps.mp4") });
        assert.equal(up.status, 200, await up.clone().text());
        assert.match(((await up.json()) as { said: string }).said, /on the timeline/);
        await sleep(1500); // whatever was still being read has been
        // What the editor has, as it says itself: the clip, and the file the clip is of.
        const look = async () => {
          let at = 0;
          app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
            : at++ === 0 ? { tools: [{ name: "video_look", args: {} }] } : { text: "Done." });
          app.seen.length = 0;
          await app.turn(s, "look", 60_000);
          return app.seen.at(-1)!.messages.filter((m) => m.role === "tool").map((m) => String(m.content)).join("\n");
        };
        const seen = await look();
        assert.match(seen, /video "steps\.mp4"/, "it is on the timeline");
        assert.match(seen, /Media[^\n]*\n[^\n]*steps\.mp4/, `and its file is in the project: ${seen}`);
        await page.close();
      });
    }
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
