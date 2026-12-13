/**
 * Several documents open at once (CV-16; docs/PANACEA-SPEC.md, S-C7; decision 5, one window per file), in a real browser.
 * A document the agent makes while another is open goes into a Documents piece of its own; a .docx dropped on the canvas
 * asks Insert, Open beside or Replace, and Open beside gives it a third piece; each piece has its own dock entry, its file is
 * changed by office_edit naming it and by nothing else, and closing one leaves the others.
 *
 *   npx tsx tests/ui-office-beside.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp, turnStart, type Scripted } from "./e2e-harness";
import { CHROME } from "./chrome";
import { docxParagraphs } from "../server/officedesk";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!CHROME || !fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  no build (npm run build)"); return; }
  if (!fs.existsSync("dist/office/cli/genoffice.cjs")) { console.log("  skip  the Office editors are not built (node scripts/build-office.mjs)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  try {
    const s = await app.newSession("Beside", "build");
    const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    const until = async (what: string, fn: () => Promise<boolean> | boolean, ms = 30_000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await fn()) return; await sleep(150); }
      throw new Error(`timed out: ${what}`);
    };
    const turn = async (text: string, steps: Scripted[]) => {
      const queue = [...steps];
      app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
        : req.tools.length > 5 ? (turnStart(req) || queue.length ? queue.shift() ?? { text: "Done." } : { text: "Done." }) : { text: "ok" });
      await app.turn(s, text, 120_000);
      await sleep(600);
    };
    type Win = { kind: string; slot?: number; name: string };
    const docs = async () => (((await app.api("GET", `/api/officedesk/${s}`)).body.windows ?? []) as Win[]).filter((w) => w.kind === "docx");
    const words = async (slot: number) => {
      const res = await fetch(`${app.base}/api/officedesk/${s}/data?kind=docx${slot > 1 ? `&slot=${slot}` : ""}`);
      return docxParagraphs(Buffer.from(await res.arrayBuffer()))?.join(" ") ?? "";
    };

    await test("a document the agent makes while another is open gets a piece of its own", async () => {
      await turn("Write a memo and a plan", [
        { tools: [{ name: "office_create", args: { type: "docx", name: "memo", markdown: "# Memo\n\nShip on Friday.\n" } }] },
        { tools: [{ name: "office_create", args: { type: "docx", name: "plan", markdown: "# Plan\n\nThree steps.\n" } }] },
        { text: "Both are open." },
      ]);
      await until("two documents", async () => (await docs()).length === 2);
      assert.deepEqual((await docs()).map((w) => [w.slot ?? 1, w.name]), [[1, "memo.docx"], [2, "plan.docx"]]);
      await until("two Documents pieces on the board", async () => (await page.locator('.pw-engine[data-work="engine:pages"], .pw-engine[data-work="engine:pages~2"]').count()) === 2);
    });

    await test("a .docx dropped on the canvas asks Insert, Open beside or Replace, and Open beside opens a third piece", async () => {
      const bytes = Buffer.from(await (await fetch(`${app.base}/api/officedesk/${s}/data?kind=docx`)).arrayBuffer());
      await page.evaluate(({ b64 }) => {
        const dt = new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "notes.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
        const board = document.querySelector(".pa-board")!;
        const r = board.getBoundingClientRect();
        board.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + r.width * 0.6, clientY: r.top + r.height * 0.4 }));
      }, { b64: bytes.toString("base64") });
      const ask = page.getByRole("alertdialog");
      for (const choice of ["Insert", "Open beside", "Replace", "Cancel"]) await ask.getByRole("button", { name: choice, exact: true }).waitFor({ timeout: 30_000 });
      await ask.getByRole("button", { name: "Open beside", exact: true }).click();
      await until("three documents", async () => (await docs()).length === 3, 60_000);
      assert.equal((await docs()).find((w) => w.name === "notes.docx")?.slot, 3);
      await until("the third piece on the board", async () => (await page.locator('.pw-engine[data-work="engine:pages~3"]').count()) === 1);
    });

    await test("each document has its own entry in the dock", async () => {
      // Up to four pieces each have a button; past that they fold into the Pieces list. Three documents and the canvas's own fit.
      const dock = page.getByRole("navigation", { name: "Jump to work", exact: true });
      const labels = await dock.getByRole("button").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
      for (const name of ["memo", "plan", "notes"]) assert.ok(labels.some((l) => l.includes(name)), `${name} in the dock: ${labels.join(" | ")}`);
    });

    await test("office_edit on one file changes that document only", async () => {
      await turn("Change the plan", [
        { tools: [{ name: "office_edit", args: { file: "plan.docx", track: false, ops: [{ op: "findReplace", find: "Three steps", replace: "Four steps" }] } }] },
        { text: "Done." },
      ]);
      await until("the plan changed", async () => (await words(2)).includes("Four steps"));
      assert.match(await words(1), /Ship on Friday/);
      assert.doesNotMatch(await words(1), /Four steps/);
      assert.doesNotMatch(await words(3), /Four steps/);
    });

    await test("closing one document's piece leaves the others open", async () => {
      assert.equal((await app.api("POST", `/api/officedesk/${s}/close?kind=docx&slot=2`)).status, 200);
      await until("two documents left", async () => (await docs()).length === 2);
      assert.deepEqual((await docs()).map((w) => w.name).sort(), ["memo.docx", "notes.docx"]);
      await until("the piece left the board", async () => (await page.locator('.pw-engine[data-work="engine:pages~2"]').count()) === 0);
      assert.equal(await page.locator('.pw-engine[data-work="engine:pages"]').count(), 1);
    });

    assert.deepEqual(errors, [], `no page errors: ${errors.join(" | ")}`);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`${passed} passed`);
}

await main();
