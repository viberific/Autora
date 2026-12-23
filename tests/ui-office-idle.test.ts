/**
 * A workbook or a deck left open and alone: its engine is stopped after a while (server/officeengine.ts, IDLE_MS), and the page does
 * not know. Coming back and typing used to look right and keep nothing, until the page was loaded again.
 *
 *     npm run build && npx tsx tests/ui-office-idle.test.ts [xlsx|pptx]
 */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { strFromU8, unzipSync } from "fflate";
import { CHROME } from "./chrome";
import { startApp } from "./e2e-harness";
import { openOffice, until, type OfficePiece } from "./office-piece";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let passed = 0;

async function main() {
  const app = await startApp({ env: { AUTORA_OFFICE_IDLE_MS: "4000" } });
  const browser = await chromium.launch({ executablePath: CHROME });
  const files: Array<["xlsx" | "pptx", string, Record<string, unknown>]> = [
    ["xlsx", "Sheets", { rows: [["Town", "Boats"], ["Amble", 12]] }],
    ["pptx", "Slides", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 24, color: "#FFFFFF" }] }] }] }] } }],
  ];
  try {
    const open: Array<{ kind: "xlsx" | "pptx"; name: string; piece: OfficePiece }> = [];
    for (const [kind, name, args] of files) if (!process.argv[2] || process.argv[2] === kind) open.push({ kind, name, piece: await openOffice(app, browser, kind, args) });
    await Promise.all(open.map(async ({ kind, name, piece }) => {
      const keys = piece.page.keyboard;
      const held = async () => Object.entries(unzipSync(new Uint8Array(await (await fetch(`${app.base}/api/officedesk/${piece.session}/data?kind=${kind}`)).arrayBuffer())))
        .filter(([n]) => n.endsWith(".xml")).map(([, bytes]) => strFromU8(bytes)).join(" ").replace(/<[^>]+>/g, "");
      let row = 5;
      const write = async (word: string) => {
        if (kind === "xlsx") { await piece.press(await piece.cell(`B${row++}`)); await keys.type(word); await keys.press("Enter"); return; }
        const on = await piece.point(await piece.slide(380, 160));
        await piece.page.mouse.dblclick(on.x, on.y);
        await until("the box to take words", async () => (await piece.frame.locator("[contenteditable='true']").count()) > 0);
        await keys.press("Control+End");
        await keys.type(` ${word}`);
        await piece.press(await piece.slide(1000, 600));
      };
      const paper = () => piece.frame.evaluate(() => { const r = document.querySelector(".stage-wrap canvas")?.getBoundingClientRect(); return r ? Math.round(r.width) : 0; });
      await write("apple");
      await until("the word in the file", async () => (await held()).includes("apple"), 9_000);
      const wide = await paper();
      // Two of the engine's own looks at the clock past the time it is given.
      await sleep(7_000);
      for (const word of ["berry", "cherry"]) {
        await write(word);
        await until(`"${word}", typed after the engine was stopped, in the file`, async () => (await held()).includes(word), 12_000);
      }
      const got = await held();
      assert.ok(["apple", "berry", "cherry"].every((w) => got.includes(w)), "all of it is there");
      assert.equal(await paper(), wide, "and the slide is as large as it was");
      passed++;
      console.log(`  ok  ${name}: what is typed after a long pause is kept`);
    }));
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
