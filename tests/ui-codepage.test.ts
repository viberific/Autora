/**
 * The Code page in a browser: a project's code beside the same file in plain English and the app it makes. A number
 * dragged in the English changes the file; a hovered line says what it means; something clicked in the app is found in its code; a line rewritten in
 * English is rewritten in code by the model; a part asked about is answered and its change taken; a change made
 * elsewhere (the agent) shows up; on a phone one pane fills the page.
 *
 *   npm run build && npx tsx tests/ui-codepage.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

if (!fs.existsSync("dist/index.html")) { console.log("  skip  no build (npm run build)"); process.exit(0); }
if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); process.exit(0); }

const app = await startApp();
const browser = await chromium.launch({ executablePath: CHROME });
const file = (p: string) => fs.readFileSync(path.join(app.home, "Bakery", p), "utf8");
const until = async (fn: () => boolean, what: string, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`timed out waiting for ${what}`);
};

try {
  await app.api("POST", "/api/code/projects", { name: "Bakery", starter: "web" });
  app.decide = (req) => {
    if (/You explain code to someone who does not program/.test(req.system)) {
      return { text: /border-radius/.test(req.last) && !/padding/.test(req.last) ? '{"p0": "Rounds the corners of each card."}' : '{"p0": "Sets out the page."}' };
    }
    if (/You change code for someone who does not program/.test(req.system)) return { text: "border-radius: 4px;" };
    if (/You guide someone who does not read code/.test(req.system)) {
      return { text: JSON.stringify({ answer: "Make the corners rounder by raising the corner rounding.", code: "button {\n  border-radius: 30px;\n}" }) };
    }
    return null;
  };
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await test("the rail has Code, and it opens the project's page beside its English and the app", async () => {
    await page.goto(`${app.base}/`);
    await page.click('.rail-nav-item[data-page="code"]');
    await page.waitForSelector(".cp-sec", { timeout: 20000 });
    assert.equal(await page.locator(".cp-file-path").innerText(), "index.html");
    assert.ok(await page.locator(".cp-site-frame").count(), "a web project shows its app");
    assert.match(page.url(), /page=code/);
    assert.match(page.url(), /project=Bakery/);
    assert.ok(await page.frameLocator(".cp-site-frame").locator("h1:has-text('Bakery')").count(), "the starter page is named after the project");
  });

  await test("a number dragged in the English changes exactly that number in the file, and it is saved", async () => {
    await page.click('.cp-tree-row:has-text("style.css")');
    await page.waitForSelector('.cp-file-path:has-text("style.css")');
    const chip = page.locator('.cp-line:has-text("Corners rounded by") .cp-val.is-number').first();
    await chip.waitFor();
    assert.equal(await chip.innerText(), "16");
    const b = (await chip.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 32, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
    await until(() => /border-radius: 24px;/.test(file("style.css")), "the dragged number to be saved");
    assert.match(await page.locator(".cp-code-host").innerText(), /border-radius: 24px/);
    await page.waitForSelector('.cp-save:has-text("Saved")');
  });

  await test("a value typed in the English changes the code live, and Undo takes it back", async () => {
    const chip = page.locator('.cp-line:has-text("Corners rounded by") .cp-val.is-number').first();
    await chip.click();
    const input = page.locator(".cp-val-input");
    await input.fill("12");
    await input.press("Enter");
    await until(() => /border-radius: 12px;/.test(file("style.css")), "the typed number");
    await page.click('button[aria-label="Undo"]');
    await until(() => /border-radius: 24px;/.test(file("style.css")), "the undo to be saved");
  });

  await test("the code's cursor lights its line in the English", async () => {
    await page.click('.cp-code-host .cm-line:has-text("place-items")');
    await page.waitForSelector('.cp-line.is-linked:has-text("Place items")');
  });

  await test("hovering a line says what it means in a strip under the English; ✦ adds the model's sentence and keeps it", async () => {
    await page.click('.cp-tree-row:has-text("style.css")');
    const line = page.locator('.cp-sec:has-text("card") .cp-line:has-text("Corners rounded by")').first();
    await line.hover();
    const strip = page.locator(".cp-meaning");
    await strip.waitFor();
    assert.match(await strip.innerText(), /Corners rounded by/);
    assert.match(await strip.innerText(), /0 is square/);
    assert.match(await strip.innerText(), /Pixels: dots on the screen/);
    const list = (await page.locator(".cp-pane-english .cp-english").boundingBox())!;
    const box = (await strip.boundingBox())!;
    assert.ok(box.y >= list.y + list.height - 1, "the strip sits under the English, never over a line");
    await line.locator(".cp-line-explain").click();
    await page.waitForSelector('.cp-meaning.is-pinned .cp-meaning-said:has-text("Rounds the corners of each card.")');
    await page.locator('.cp-line:has-text("Space inside it")').first().hover();
    await page.waitForTimeout(600);
    assert.match(await strip.innerText(), /Corners rounded by/, "pinned: pointing elsewhere does not replace it");
    await page.click('.cp-meaning button[aria-label="Close"]');
    await line.hover();
    await page.waitForSelector('.cp-meaning:not(.is-pinned) .cp-meaning-said:has-text("Rounds the corners")', { timeout: 3000 });
  });

  await test("something clicked in the app is found where it is written", async () => {
    await page.click(".cp-pick");
    await page.frameLocator(".cp-site-frame").locator("#hello").click();
    await page.waitForSelector('.cp-file-path:has-text("index.html")');
    await page.waitForSelector(".cp-line.is-linked");
    assert.match(await page.locator(".cp-line.is-linked").innerText(), /Say hello/);
  });

  await test("a line rewritten in English is rewritten in code by the model", async () => {
    await page.click('.cp-tree-row:has-text("style.css")');
    const line = page.locator('.cp-sec:has-text("card") .cp-line:has-text("Corners rounded by")').first();
    await line.hover();
    await line.locator(".cp-line-edit").click();
    await page.locator(".cp-rewrite-box").fill("Corners rounded by 4 pixels");
    await page.click('.cp-rewrite button:has-text("Rewrite")');
    await until(() => /\.card \{[^}]*border-radius: 4px;/.test(file("style.css")), "the rewritten line");
  });

  await test("a part asked about is answered in English, and its change is taken on request", async () => {
    const sec = page.locator('.cp-sec:has-text("Buttons")').first();
    await sec.hover();
    await sec.locator('button[aria-label="Ask about this part"]').click();
    await page.locator(".cp-guide-q").fill("How do I make the corners rounder?");
    await page.click('.cp-guide button:has-text("Ask")');
    await page.waitForSelector('.cp-guide-answer:has-text("corner rounding")');
    await page.click('button:has-text("Make this change")');
    await until(() => /border-radius: 30px;/.test(file("style.css")), "the guide's change");
  });

  await test("a change made elsewhere (the agent) shows up in both panes", async () => {
    fs.writeFileSync(path.join(app.home, "Bakery", "style.css"), file("style.css").replace("#f4f1ea", "#ff0000"));
    await page.waitForSelector('.cp-val.is-colour:has-text("#ff0000")', { timeout: 10000 });
    assert.match(await page.locator(".cp-code-host").innerText(), /#ff0000/);
  });

  await test("on a phone one pane fills the page, switched from the bar", async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
    await phone.goto(`${app.base}/?page=code&project=Bakery&file=style.css`);
    await phone.waitForSelector(".cp-sec");
    assert.equal(await phone.locator(".cp-pane:not([hidden])").count(), 1);
    await phone.click('.cp-panes button:has-text("Code")');
    await phone.waitForSelector(".cp-pane-code:not([hidden])");
    assert.equal(await phone.locator(".cp-pane:not([hidden])").count(), 1);
    await phone.close();
  });

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await app.stop();
}

console.log(`\n${passed} passed`);
