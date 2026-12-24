/**
 * The connection goes for a while as a person writes in Documents, Sheets or Slides (a phone in a tunnel, the server updating): what they
 * wrote is written by itself once it is back, with nothing more typed. Meanwhile the window says "Not saved", and why, in plain words
 * (docs/PANACEA-SPEC.md, S-W5); the editors tried again only half a minute later, or at the next change.
 *
 *     npm run build && npx tsx tests/ui-office-offline.test.ts [docx|xlsx|pptx]
 */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { strFromU8, unzipSync } from "fflate";
import { CHROME } from "./chrome";
import { startApp } from "./e2e-harness";
import { openOffice, until } from "./office-piece";

const KINDS: Array<["docx" | "xlsx" | "pptx", string, Record<string, unknown>]> = [
  ["docx", "Documents", { markdown: "# Boats\n\nThe tide turns at four.\n\nA last line." }],
  ["xlsx", "Sheets", { rows: [["Town", "Boats"], ["Amble", 12]] }],
  ["pptx", "Slides", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 24, color: "#FFFFFF" }] }] }] }] } }],
];

async function main() {
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  let passed = 0;
  try {
    for (const [kind, name, args] of KINDS) {
      if (process.argv[2] && process.argv[2] !== kind) continue;
      const piece = await openOffice(app, browser, kind, args), keys = piece.page.keyboard;
      const held = async () => Object.entries(unzipSync(new Uint8Array(await (await fetch(`${app.base}/api/officedesk/${piece.session}/data?kind=${kind}`)).arrayBuffer())))
        .filter(([n]) => n.endsWith(".xml")).map(([, bytes]) => strFromU8(bytes)).join(" ").replace(/<[^>]+>/g, "");
      const said = piece.page.locator(".pdf-problem"), state = piece.page.locator(".pw-handle-state");
      if (kind === "docx") {
        await piece.frame.locator(".ProseMirror p").last().click();
        await keys.press("End");
        await piece.page.context().setOffline(true);
        await keys.type(" herring");
      } else if (kind === "xlsx") {
        await piece.press(await piece.cell("B5"));
        await piece.page.context().setOffline(true);
        await keys.type("herring");
        await keys.press("Enter");
      } else {
        const on = await piece.point(await piece.slide(380, 160));
        await piece.page.mouse.dblclick(on.x, on.y);
        await until("the box to take words", async () => (await piece.frame.locator("[contenteditable='true']").count()) > 0);
        await keys.press("Control+End");
        await piece.page.context().setOffline(true);
        await keys.type(" herring");
        await piece.press(await piece.slide(1000, 600));
      }
      await until("the window to say so", async () => (await said.count()) > 0, 12_000);
      assert.equal((await said.innerText()).replace(/\s+/g, " ").trim(), "Not saved yet: Autora cannot be reached. It is tried again by itself.");
      assert.equal(await state.innerText(), "Not saved");
      await piece.page.context().setOffline(false);
      await until("it in the file, with nothing more done", async () => (await held()).includes("herring"), 20_000);
      await until("the window to say no more of it", async () => (await said.count()) === 0 && (await state.count()) === 0, 3_000);
      passed += 1;
      console.log(`  ok  ${name}: what was written without a connection is kept once it is back`);
      await piece.page.context().close();
    }
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
