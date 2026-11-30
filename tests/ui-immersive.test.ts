/**
 * Full screen on a phone with two tools open: Follow moves between them and the
 * screen stays full, with the agent's line and the message box over whichever
 * is up.
 *
 * Needs the app and the office editors built; skips without a browser.
 *
 *   npx tsx tests/ui-immersive.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { openWorkButtons } from "./ui-workspace-ready";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function lease(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([612, 792]).drawText("Lease agreement", { x: 50, y: 740, size: 22, font });
  return Buffer.from(await doc.save());
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/office/web/docs/index.html")) { console.log("  skip  the editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe });
  try {
    const up = await fetch(`${app.base}/api/artifacts`, {
      method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": "lease.pdf" }, body: new Uint8Array(await lease()),
    });
    const file = (await up.json()).artifact.id;
    const s = await app.newSession("Two tools");
    let step = 0;
    app.decide = (req) => {
      if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
      if (req.tools.length === 0) return { text: "SKIP" };
      step += 1;
      if (step === 1) return { tools: [{ name: "office_create", args: { type: "docx", name: "memo", markdown: "# Memo\n\nHello.\n" } }] };
      if (step === 2) return { text: "Memo made." };
      if (step === 3) return { tools: [{ name: "pdf_look", args: { file } }] };
      return { text: "Looking at the lease. Then I will mark it up." };
    };
    await app.turn(s, "write a memo", 120_000);
    await app.turn(s, "now show me the lease", 120_000);

    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const errors: string[] = [];
    phone.on("pageerror", (e) => errors.push(String(e)));
    await phone.goto(`${app.base}/?session=${s}`);
    await phone.getByRole("navigation", { name: "Jump to work" }).waitFor({ timeout: 20_000 });

    await test("taking the memo's tab and going full screen, Follow carries the screen to the tool the agent used last, still full", async () => {
      await openWorkButtons(phone);
      await phone.getByRole("navigation", { name: "Jump to work" }).getByRole("button", { name: "Jump to Documents", exact: true }).tap();
      await phone.waitForSelector(".office-window", { timeout: 20_000 });
      await phone.getByRole("button", { name: "Edit", exact: true }).tap();
      await phone.waitForSelector(".office-window.is-full");
      assert.equal(await phone.locator('.pw-engine[data-engine="pdf"]').count(), 1, "the other work stays mounted");
      /* Full screen is one piece of work and nothing else: the buttons for moving between pieces are put away with the
         rest (Board.tsx), and come back with the way out of full screen. */
      assert.equal(await phone.getByRole("navigation", { name: "Jump to work" }).count(), 0, "no work buttons over a full-screen window");
      assert.equal(await phone.locator(".office-window").count(), 1, "the document is the one that is full");
      /* A tool that has the phone's whole screen has all of it: the conversation is put away (not drawn, not reachable) and Autora is a
         bubble over the tool (components/ChatBubble.tsx), which brings the same entry back and puts it away again. */
      const entry = phone.getByRole("textbox", { name: "Ask Autora", exact: true });
      assert.equal(await entry.count(), 0, "no conversation over a full-screen tool");
      await phone.getByRole("button", { name: "Open the conversation with Autora", exact: true }).tap();
      await entry.waitFor({ timeout: 10_000 });
      assert.equal(await entry.count(), 1, "the bubble brings the same entry back");
      await phone.getByRole("button", { name: "Close the conversation", exact: true }).tap();
      await phone.waitForTimeout(300);
      assert.equal(await entry.count(), 0, "and puts it away again");
    });

    await test("leaving full screen takes the layer away", async () => {
      await phone.tap('.office-window .pdf-bar button[aria-label="Back to the conversation"]');
      assert.equal(await phone.locator(".immersive").count(), 0);
      await phone.getByRole("button", { name: "Show the work buttons", exact: true }).waitFor();
    });
    assert.deepEqual(errors, [], "the page threw");
    await phone.close();

    // One tool up: Follow is still there (it is a standing order for the next tool), and so is the way out of full screen.
    const one = await app.newSession("One tool");
    let again = 0;
    app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
      : again++ === 0 ? { tools: [{ name: "pdf_look", args: { file } }] } : { text: "Here it is." };
    await app.turn(one, "show me the lease", 120_000);
    const alone = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await alone.goto(`${app.base}/?session=${one}`);
    await alone.waitForSelector('.pw-engine[data-engine="pdf"] .pdf-window', { timeout: 20_000 });
    await test("with one tool up, Follow is still in the pinned view and still on", async () => {
      assert.equal(await alone.locator('.pw-jump-dock [data-jump]').count(), 1);
      const follow = alone.getByRole("button", { name: "Follow", exact: true });
      assert.ok(await follow.isVisible(), "Follow is drawn");
      assert.equal(await follow.getAttribute("aria-pressed"), "true");
      // A phone's conversation is a sheet over the foot of the work (a desktop's is a window that moves): docs/PANACEA.md.
      assert.ok(await alone.locator(".conversation-flow.is-sheet").isVisible(), "the conversation is a sheet over the work");
    });
    await test("the way out of full screen is the first control in the bar, and a full-screen tool is the whole screen: Follow is away until it is left", async () => {
      const toggle = alone.locator('.pw-engine[data-engine="pdf"] .pdf-bar button.pdf-full-btn:visible');
      const bar = await alone.locator('.pw-engine[data-engine="pdf"] .pdf-window .pdf-bar').boundingBox();
      const at = await toggle.boundingBox();
      assert.ok(bar && at && at.x - bar.x < 20, `it is at the bar's left edge (${at?.x} in a bar from ${bar?.x})`);
      await toggle.tap();
      await alone.waitForSelector(".pdf-window.is-full");
      /* The app's top bar, which Follow is in, is put away under a tool that has the phone's whole screen (styles.css .is-takeover):
         Autora is the bubble over it, and Follow is back with the way out. */
      assert.equal(await alone.getByRole("button", { name: "Follow", exact: true }).isVisible(), false, "Follow is away while the tool is full screen");
      await alone.tap('.pdf-bar button[aria-label="Back to the conversation"]');
      assert.equal(await alone.locator(".pdf-window.is-full").count(), 0);
      assert.ok(await alone.getByRole("button", { name: "Follow", exact: true }).isVisible(), "and Follow is back once it is left");
    });
    await alone.close();
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
