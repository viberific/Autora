/**
 * What a person writes in a document, a workbook or a deck is kept (docs/PANACEA-SPEC.md S-W5), in the three real editors: within a moment
 * of their pausing, and without a word about it; by Ctrl+S; in the file a Download hands over; and when they go to another chat with the
 * last word only just typed. The editors' own clock is 30 seconds, and Ctrl+S in Sheets and Slides once wrote nothing.
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-kept.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { officeTests, openOffice, until, type OfficePiece } from "./office-piece";
import { sleep } from "./e2e-harness";

type Kind = "docx" | "xlsx" | "pptx";
const words = (file: Uint8Array) => Object.entries(unzipSync(file)).filter(([n]) => n.endsWith(".xml")).map(([, b]) => strFromU8(b)).join(" ").replace(/<[^>]+>/g, "");

/** One word written, and the place it is in left as a person leaves it: a cell with Enter, a box on a slide with a press beside it. */
const writer = (kind: Kind, piece: OfficePiece) => {
  const { page } = piece;
  let row = 5;
  return async (word: string, leaveIt = true) => {
    if (kind === "xlsx") { await piece.press(await piece.cell(`B${row++}`)); await page.keyboard.type(word); if (leaveIt) await page.keyboard.press("Enter"); return; }
    const at = kind === "docx" ? await piece.line(0) : await piece.slide(380, 160), on = await piece.point(at);
    if (kind === "docx") await piece.press(at);
    // A double click on a slide that is still settling can pick the box without putting the caret in it.
    else await until("the box to take words", async () => { await page.mouse.dblclick(on.x, on.y); await sleep(700); return (await piece.frame.locator("[contenteditable='true']").count()) > 0; });
    await page.keyboard.press("Control+End");
    await page.keyboard.type(` ${word}`);
    if (kind === "pptx" && leaveIt) await piece.press(await piece.slide(1000, 600));
  };
};

await officeTests(async ({ app, browser, test }) => {
  const open: [Kind, string, Record<string, unknown>][] = [
    ["docx", "Documents", { markdown: "Hello team, the launch is on Friday.\n\nBring the boat.\n" }],
    ["xlsx", "Sheets", { rows: [["Town", "Boats"], ["Amble", 12]] }],
    ["pptx", "Slides", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 24, color: "#FFFFFF" }] }] }] }] } }],
  ];
  for (const [kind, name, args] of open) {
    const piece: OfficePiece = await openOffice(app, browser, kind, args), { page, session } = piece;
    const held = async () => words(new Uint8Array(await (await fetch(`${app.base}/api/officedesk/${session}/data?kind=${kind}`)).arrayBuffer()));
    const write = writer(kind, piece);

    await test(`${name}: what is written is kept within a moment of a pause, and nothing is said`, async () => {
      await write("apple");
      await until("the word in the file", async () => (await held()).includes("apple"), 9_000);
      await sleep(300);
      assert.doesNotMatch(await piece.frame.evaluate(() => document.body.innerText), /\bSaved\b/);
    });
    await test(`${name}: Ctrl+S keeps it at once, with the word being written, as a version to go back to`, async () => {
      await write("berry", false);
      await page.keyboard.press("Control+s");
      await until("the word in the file", async () => (await held()).includes("berry"), 1_800);
      const versions = async () => ((await (await fetch(`${app.base}/api/officedesk/${session}`)).json()) as { windows: { versions: { label: string }[] }[] }).windows[0]!.versions.map((v) => v.label);
      await until("the version", async () => (await versions()).includes("Saved by you"), 5_000);
    });
    await test(`${name}: Download is the file as it is on the screen`, async () => {
      await write("cherry");
      const [file] = await Promise.all([page.waitForEvent("download", { timeout: 15_000 }), piece.frame.evaluate(() => (window as unknown as { __autora: { host(op: string, p: unknown): unknown } }).__autora.host("piece", { action: "download" }))]);
      assert.match(file.suggestedFilename(), new RegExp(`^things.*\\.${kind}$`));
      const got = words(new Uint8Array(fs.readFileSync((await file.path())!)));
      for (const word of ["apple", "berry", "cherry"]) assert.ok(got.includes(word), word);
    });
    await test(`${name}: going to another chat keeps the word only just written`, async () => {
      const other = await app.newSession(`beside ${kind}`, "build");
      const there = page.locator(".rail-recent-row:visible", { hasText: `beside ${kind}` }).first();
      await there.waitFor({ timeout: 15_000 });
      await write("damson");
      await there.click();
      await until("the other chat", async () => page.url().includes(other), 4_000);
      await until("the word in the file", async () => (await held()).includes("damson"), 1_500);
    });
    await page.context().close();
    await test(`${name}: closing the piece keeps the word only just written`, async () => {
      const shut = await openOffice(app, browser, kind, args), window = shut.page.locator(".pw-engine");
      await writer(kind, shut)("elder", false);
      await window.locator(".pw-handle-btn.is-close").dispatchEvent("click");
      await shut.page.getByRole("alertdialog").getByRole("button", { name: /^(Save|Close)$/ }).click();
      await window.waitFor({ state: "detached", timeout: 15_000 });
      await sleep(2_500);
      const mine = ((await (await fetch(`${app.base}/api/artifacts`)).json()) as { artifacts: { id: string; session?: string; name: string }[] }).artifacts.filter((f) => f.session === shut.session);
      const kept = await Promise.all(mine.map(async (f) => words(new Uint8Array(await (await fetch(`${app.base}/api/artifacts/${f.id}`)).arrayBuffer()))));
      assert.ok(kept.some((w) => w.includes("elder")), `in Artifacts: ${mine.map((f) => f.name).join(", ")}`);
      await shut.page.context().close();
    });
  }
});
