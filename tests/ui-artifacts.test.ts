/**
 * The Artifacts page in a real browser: a document's card shows its first words and a sheet's its first cells, a video's a picture of the video, one that cannot be played keeps the tile that
 * names its kind, and on a phone the three filters say their words whole.
 *
 * Skips without a browser.
 *
 *   npx tsx tests/ui-artifacts.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { strToU8, zipSync } from "fflate";
import { chromium } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME, chromeWithFilm } from "./chrome";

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
  const browser = await chromium.launch({ executablePath: await chromeWithFilm() });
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

    await test("a document's card shows its first words, and a sheet's its first cells as the sheet shows them", async () => {
      const zip = (files: Record<string, string>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([n, x]) => [n, strToU8(x)]))));
      const say = (runs: string[]) => `<w:p>${runs.map((t) => `<w:r><w:t>${t}</w:t></w:r>`).join("")}</w:p>`;
      const files = {
        "walk.docx": zip({ "word/document.xml": `<w:document><w:body><w:p><w:r><w:instrText> TOC \\o </w:instrText></w:r></w:p>${say(["Harb", "our walk"])}${say(["Bring a coat"])}</w:body></w:document>` }),
        "trips.xlsx": zip({
          "xl/workbook.xml": '<workbook><sheets><sheet name="Trips" sheetId="1"/></sheets></workbook>',
          "xl/styles.xml": '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="15"/><xf numFmtId="9"/></cellXfs></styleSheet>',
          "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Day</t></is></c><c r="B1" t="inlineStr"><is><t>Full</t></is></c></row><row r="2"><c r="A2" s="1"><v>46143</v></c><c r="B2" s="2"><v>0.5</v></c></row></sheetData></worksheet>',
        }),
        "towns.csv": Buffer.from('Town,Boats\n"Amble, north",12\n'),
      };
      for (const [name, body] of Object.entries(files)) assert.ok((await fetch(`${app.base}/api/artifacts`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": name }, body: new Uint8Array(body) })).ok, name);
      await page.reload();
      const inside = async (name: string, sel: string) => { const at = card(name).locator(sel); await card(name).scrollIntoViewIfNeeded({ timeout: 15_000 }); await at.first().waitFor({ timeout: 10_000 }); return at.allInnerTexts(); };
      assert.deepEqual(await inside("walk.docx", ".art-paper-text i"), ["Harbour walk", "Bring a coat"]);
      assert.deepEqual(await inside("trips.xlsx", ".art-cells i"), ["Day", "Full", "1-May-26", "50%"]);
      assert.deepEqual(await inside("towns.csv", ".art-cells i"), ["Town", "Boats", "Amble, north", "12"]);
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
