/**
 * A phone with two tools open: one is the card between the header and the conversation, the header's list goes from one
 * to the other and to the board, and Follow is in it.
 *
 * Needs the app and the office editors built; skips without a browser.
 *
 *   npx tsx tests/ui-immersive.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { officeMenuPick, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { focusWork, openWorkMenu } from "./ui-workspace-ready";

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
    await phone.waitForSelector(".pw-engine.is-max", { timeout: 20_000 });

    await test("going to the memo makes it the card, with the other tool still mounted and the conversation at the foot", async () => {
      await focusWork(phone, "Documents");
      await phone.waitForSelector('.pw-engine.is-max[data-engine="pages"]', { timeout: 20_000 });
      // No bar on a phone (DO-7): a tap on a page opens the editor.
      await phone.waitForSelector(".office-window .office-page img", { timeout: 40_000 });
      await phone.tap(".office-window .office-page");
      await phone.waitForSelector(".office-window.is-full iframe.pdf-frame");
      assert.equal(await phone.locator('.pw-engine[data-engine="pdf"]').count(), 1, "the other work stays mounted");
      assert.equal(await phone.locator(".pw-engine.is-max").count(), 1, "and one tool has the room");
      assert.equal(await phone.getByRole("textbox", { name: "Ask Autora", exact: true }).isVisible(), true, "the message box is there");
      assert.equal(await phone.getByRole("button", { name: "Open the conversation with Autora", exact: true }).count(), 0, "so there is no bubble for it");
    });

    await test("Restore in its menu gives the board, and the header's list says so", async () => {
      // The document's menu is the way back (DO-7: there is no bar to hold a button for it).
      const frame = await (async () => {
        for (let i = 0; i < 200; i++) { const f = phone.frames().find((x) => x.url().includes("/office-app/") && !x.isDetached()); if (f) return f; await sleep(100); }
        throw new Error(`the document's frame never appeared: ${phone.frames().map((f) => f.url()).join(", ")}`);
      })();
      await frame.waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 30_000 });
      await officeMenuPick(frame, "@max");
      await phone.waitForSelector(".pw-engine.is-max", { state: "detached", timeout: 5_000 });
      assert.equal(await phone.locator(".immersive").count(), 0);
      const list = await openWorkMenu(phone);
      assert.match((await list.getByRole("menuitem", { name: "The board", exact: true }).getAttribute("class"))!, /is-on/);
      assert.equal(await list.locator("[data-go]").count(), 2, "both tools are in it");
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
    await test("with one tool up, Follow is on in the header's list, over the card and over the board alike (S-C1a, S-F1)", async () => {
      const follow = async () => {
        const list = await openWorkMenu(alone);
        assert.equal(await list.locator("[data-go]").count(), 1);
        const row = list.getByRole("menuitemcheckbox", { name: /^Follow Autora/ });
        assert.ok(await row.isVisible(), "Follow is drawn");
        assert.equal(await row.getAttribute("aria-checked"), "true");
        await alone.keyboard.press("Escape");
        await list.waitFor({ state: "detached" });
      };
      await alone.waitForSelector(".pw-engine.is-max[data-engine='pdf']");
      await follow();
      // A phone's conversation is a sheet over the foot of the work (a desktop's is a window that moves): docs/PANACEA.md.
      assert.ok(await alone.locator(".conversation-flow.is-sheet").isVisible(), "the conversation is a sheet over the work");
      assert.equal(await alone.locator('.pw-engine[data-engine="pdf"] .pdf-bar').count(), 0, "no bar");
      const frame = await (async () => {
        for (let i = 0; i < 150; i++) { const f = alone.frames().find((x) => x.url().includes("/spectra-editor/")); if (f) return f; await sleep(100); }
        throw new Error("the PDF's frame never appeared");
      })();
      await frame.waitForFunction(() => document.documentElement.classList.contains("autora-piece"), null, { timeout: 20_000 });
      // Restore and Maximise are one entry of the PDF's menu (PD-7).
      await officeMenuPick(frame, "@max");
      await alone.waitForSelector(".pw-engine.is-max", { state: "detached", timeout: 5_000 });
      await follow();
      await officeMenuPick(frame, "@max");
      await alone.waitForSelector(".pw-engine.is-max[data-engine='pdf']", { timeout: 5_000 });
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
