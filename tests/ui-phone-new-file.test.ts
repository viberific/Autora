/** A new document, sheet or deck on a phone opens ready to work in: a picture of an empty page is nothing to read. Once
    there is something in it, it opens as pictures of its pages again, which are quick (docs/PANACEA-SPEC.md, S-F6). */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { CHROME } from "./chrome";
import { CARD_GAP } from "./ui-workspace-ready";
import { sleep, startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.log(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html") || !fs.existsSync("dist/office")) { console.log("  skip  the editors are not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const phone = async (s: string) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".office-window", { timeout: 30_000 });
    return page;
  };
  const fresh = async (kind: string) => {
    const s = await app.newSession(`New ${kind}`, "build");
    assert.equal((await app.api("POST", `/api/sessions/${s}/new`, { kind })).status, 200);
    return s;
  };
  type Window = { begun?: boolean };
  const state = async (s: string) => ((await app.api("GET", `/api/officedesk/${s}`)).body as { windows: Window[] }).windows[0]!;
  try {
    for (const [kind, name, ready] of [["xlsx", "sheet", "canvas"], ["pptx", "deck", "html[data-rail-scanned]"]] as const) {
      await test(`a new ${name} is there to work in, with all the room between the header and the message box`, async () => {
        const s = await fresh(kind), page = await phone(s);
        const frame = (await (await page.waitForSelector(".office-window iframe.pdf-frame", { timeout: 10_000 })).contentFrame())!;
        await frame.waitForSelector(ready, { state: "attached", timeout: 40_000 });
        assert.equal(await page.locator(".office-pages").count(), 0, "no pictures of an empty page");
        const at = await page.evaluate(() => { const [f, top, say] = ["iframe.pdf-frame", ".top", ".conversation-flow"].map((q) => document.querySelector(q)!.getBoundingClientRect()); return { f: f!, top: top!.bottom, say: say!.top, w: innerWidth }; });
        // In its card, whose own line is a pixel wide.
        assert.deepEqual([at.f.left, at.w - at.f.right, at.f.top - at.top, at.say - at.f.bottom].map((gap) => Math.abs(gap - CARD_GAP - 1) <= 1), [true, true, true, true], JSON.stringify(at));
        await page.context().close();
      });
    }

    await test("a new document takes what is typed, and with words in it opens as its pages from then on", async () => {
      const s = await fresh("docx"), page = await phone(s);
      assert.equal((await state(s)).begun, true);
      const frame = (await (await page.waitForSelector(".office-window iframe.pdf-frame", { timeout: 10_000 })).contentFrame())!;
      await frame.waitForSelector(".ProseMirror", { timeout: 40_000 });
      await frame.waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 40_000 });
      assert.notEqual(await page.evaluate(() => document.activeElement?.tagName), "IFRAME", "it does not take the keys by itself");
      await frame.locator(".ProseMirror").first().tap();
      await page.keyboard.type("Packing list");
      for (let i = 0; i < 80 && (await state(s)).begun; i += 1) await sleep(250);
      assert.ok(!(await state(s)).begun, "it is no longer a new one");
      assert.equal(await page.locator(".office-pages").count(), 0, "and stays the editor while it is being written in");
      await page.reload();
      await page.waitForSelector(".office-window .office-page", { timeout: 40_000 });
      await page.context().close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
