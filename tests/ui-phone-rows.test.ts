/**
 * Rows that are too full for a phone, in a real browser: the question on screen, the chat's name in the header, the message
 * box's buttons at 320 pixels, a new board's first card (docs/REVIEW-2027-01.md, J-P1, J-P3 to J-P6, J-P11, J-P14).
 *
 * Needs a build (npm run build) and a browser.
 *
 *   npx tsx tests/ui-phone-rows.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

const failed: string[] = [];
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  const open = async (path: string, width = 390): Promise<Page> => {
    const context = await browser.newContext({ viewport: { width, height: width === 320 ? 640 : 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(app.base + path);
    return page;
  };
  try {
    const chat = await app.newSession("Harvest supper in the long barn", "build");
    const board = await app.newSession("Seating", "build");

    await test("the header is the chat's name; Ask and Learn are behind the ⋯, and Ask shows once it is on", async () => {
      const page = await open(`/?session=${chat}`);
      await page.locator(".phone-work-btn").tap();
      assert.equal(await page.locator(".top .mode-pill").count(), 0, "no Yolo in the header");
      assert.ok((await page.locator(".top .session-btn").boundingBox())!.width > 200, "the name has the room");
      await page.getByRole("menuitemcheckbox", { name: "Ask before changes" }).tap();
      await page.locator(".top .mode-pill.m-ask").waitFor();
      await page.locator(".phone-work-btn").tap();
      assert.equal(await page.getByRole("menuitemcheckbox", { name: "Ask before changes" }).getAttribute("aria-checked"), "true");
      await page.getByRole("menuitemcheckbox", { name: "Ask before changes" }).tap();
      await page.locator(".top .mode-pill").waitFor({ state: "detached" });
      await page.context().close();
    });

    await test("nothing in the message box is cut off or under its neighbour at 320 pixels", async () => {
      const page = await open(`/?session=${board}`, 320);
      await page.locator(".composer-send").waitFor();
      const row = await page.evaluate(() => [...document.querySelectorAll(".composer-strip > *, .composer-send")]
        .map((e) => ({ name: e.getAttribute("aria-label") ?? e.className, r: e.getBoundingClientRect(), cut: e.scrollWidth > e.clientWidth + 1 }))
        .filter((e) => e.r.width > 0).map((e) => ({ name: e.name, left: e.r.left, right: e.r.right, cut: e.cut })));
      row.forEach((e, i) => {
        assert.ok(!e.cut, `${e.name} is cut off`);
        if (i) assert.ok(e.left >= row[i - 1]!.right - 1, `${e.name} is over ${row[i - 1]!.name}`);
      });
      await page.getByLabel("Add a saved file or a project folder from Artifacts").tap();
      await page.getByRole("tab", { name: /notebooks/i }).waitFor();
      await page.context().close();
    });

    await test("on a new board the first touch is its first card", async () => {
      await fetch(`${app.base}/api/panacea/${board}/open`, { method: "POST" });
      const doc = (await (await fetch(`${app.base}/api/panacea/${board}/doc`)).json() as any).doc;
      doc.surfaces.push({ id: "s-board", kind: "board", title: "Board", name: "", x: 0, y: 0, w: 640, h: 420, params: {}, board: { cards: [], links: [] } });
      const put = await fetch(`${app.base}/api/panacea/${board}/doc`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doc }) });
      assert.equal(put.status, 200);
      const page = await open(`/?session=${board}`);
      const sheet = page.locator(".pa-brd").first();
      await sheet.waitFor();
      await sleep(600);
      const r = (await sheet.boundingBox())!;
      await page.touchscreen.tap(r.x + r.width / 2, r.y + Math.min(r.height / 2, 160));
      await page.locator(".pa-brd-card textarea, .pa-brd-card input").first().waitFor();
      await page.context().close();
    });

    await test("an automation's words have the width of their block", async () => {
      const made = await (await fetch(`${app.base}/api/flows`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        name: "Morning brief", when: { kind: "schedule", cron: "0 8 * * *" },
        steps: [{ kind: "ask_agent", args: { task: "Read the three newest posts about cedar prices and tell me what changed since yesterday, in two short sentences, then name the cheapest yard." } }] }) })).json() as any;
      const page = await open(`/?page=automations&flow=${made.flow.id}`);
      const words = page.locator(".flow-step textarea").first();
      await words.waitFor();
      assert.ok((await words.boundingBox())!.width > 300, "as wide as the block");
      assert.ok(await words.evaluate((e) => e.scrollHeight <= e.clientHeight + 2), "every line of it shows");
      assert.equal(await page.locator('.flow-step [aria-label="Delete block"]').first().evaluate((e) => getComputedStyle(e).opacity), "1", "a finger can see what it can touch");
      await page.context().close();
    });

    await test("a chat's buttons on Sessions are behind its ⋯, and rename works from there", async () => {
      const page = await open("/?page=sessions");
      await page.getByLabel("More for Seating").tap();
      await page.getByRole("menuitemcheckbox", { name: "Rename" }).tap();
      await page.locator(".ses-rename").fill("Who sits where");
      await page.keyboard.press("Enter");
      await page.locator(".ses-item", { hasText: "Who sits where" }).waitFor();
      await page.context().close();
    });
    // Last: a question waiting brings the app to its chat from any page.
    app.script.push({ tools: [{ name: "ask_user", args: { question: "Which tents should I order?", options: ["White canvas", "Green canvas", "Two small ones", "None"].map((label) => ({ label, detail: "Delivered on Friday, and taken back on Monday." })) } }] });
    await fetch(`${app.base}/api/sessions/${chat}/message`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "Order the tents" }) });
    await test("a question is shown from its first words", async () => {
      const page = await open(`/?session=${chat}`);
      const ask = page.locator(".ask", { hasText: "Which tents should I order?" }).last();
      await ask.waitFor();
      await sleep(900);
      const at = await page.evaluate(() => {
        const list = document.querySelector(".thread")!.getBoundingClientRect(), ask = document.querySelector(".ask:not(.is-settled)")!.getBoundingClientRect();
        return { top: ask.top - list.top, room: list.height };
      });
      assert.ok(at.top >= -1 && at.top < at.room / 2, `the card starts ${at.top}px into a list ${at.room}px tall`);
      await page.context().close();
    });
    assert.deepEqual(errors, [], "no page errors");
  } finally {
    await browser.close();
    await app.stop();
  }
}

void main().catch((err) => { failed.push("setup"); console.error(err); }).finally(() => {
  console.log(`\n${passed} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
});
