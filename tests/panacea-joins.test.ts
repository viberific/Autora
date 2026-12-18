/**
 * Joins (src/lib/panacea/joins.ts, server/officejoin.ts): the person drags the Sheets window onto the Pages window and
 * the sheet's table shows in the document and follows the sheet (docs/PANACEA-SPEC.md S-L, S-T9).
 *
 *   npx tsx tests/panacea-joins.test.ts
 */
import assert from "node:assert/strict";
import { addJoin, canJoin, joinLoops, joinMark, joinMayWrite, joinRefusal, readJoins, removeJoin } from "../src/lib/panacea/joins";

const { describeFlows, describeJoins } = await import("../src/lib/panacea/canvas");
const { accepts, pairRows, pairsFrom, sendAccepts } = await import("../src/lib/panacea/accepts");

function test(name: string, fn: () => void) {
  try { fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const SHEETS = "engine:sheets", PAGES = "engine:pages";

test("only a sheet goes into a document, and never a window into itself", () => {
  assert.equal(canJoin(SHEETS, PAGES), true);
  assert.equal(canJoin(PAGES, SHEETS), false, "not the other way, yet");
  assert.equal(canJoin(SHEETS, SHEETS), false);
  assert.equal(canJoin("engine:slides", PAGES), false);
});

test("a join that would go round in a loop is refused with a reason (S-L5)", () => {
  const A = "engine:sheets", B = "engine:pages";
  assert.equal(joinLoops([{ from: B, to: A, at: 1 }], A, B), true, "B already goes into A");
  assert.equal(joinLoops([{ from: "x", to: "y", at: 1 }, { from: "y", to: A, at: 1 }, { from: B, to: "x", at: 1 }], A, B), true, "a longer chain back");
  assert.equal(joinLoops([], A, B), false);
  assert.equal(joinLoops([{ from: A, to: B, at: 1 }], A, B), false, "the same join again is no loop");
  assert.match(joinRefusal([{ from: B, to: A, at: 1 }], A, B, (id) => id === A ? "Sheets" : "Pages") ?? "", /Pages already goes into Sheets/);
  assert.equal(joinRefusal([], A, B), null);
  assert.match(joinRefusal([], B, A) ?? "", /can't go into/);
  assert.deepEqual(addJoin([{ from: B, to: A, at: 1 }], { from: A, to: B, at: 2 }), [{ from: B, to: A, at: 1 }]);
});

test("a canvas's joins are read back as they were, without repeats or what cannot be joined", () => {
  const raw = [{ from: SHEETS, to: PAGES, at: 5 }, { from: SHEETS, to: PAGES, at: 9 }, { from: PAGES, to: SHEETS, at: 1 }, "x", { from: SHEETS, to: PAGES }];
  assert.deepEqual(readJoins(raw), [{ from: SHEETS, to: PAGES, at: 5 }]);
  assert.deepEqual(readJoins("nope"), []);
});

test("joining the same two windows again is the same join, and unjoining takes it away", () => {
  const one = addJoin([], { from: SHEETS, to: PAGES, at: 1 });
  const again = addJoin(one, { from: SHEETS, to: PAGES, at: 2 });
  assert.equal(again.length, 1);
  assert.equal(again[0]!.at, 2);
  assert.deepEqual(addJoin(one, { from: PAGES, to: SHEETS, at: 3 }), one, "a pair that cannot be joined is not added");
  assert.deepEqual(removeJoin(again, SHEETS, PAGES), []);
});

test("the joined table is found again by the mark it carries", () => {
  assert.equal(joinMark(SHEETS), "autora-join:engine:sheets");
});

test("a join keeps to the file it was made with: another file opened in the window is not written into (S-L10, LK-11)", () => {
  assert.equal(joinMayWrite(undefined, "a:Report.docx", false), true, "the first time, the table goes in");
  assert.equal(joinMayWrite("a:Report.docx", "a:Report.docx", true), true, "the same file is kept up to date");
  assert.equal(joinMayWrite("a:Report.docx", "b:Other.docx", false), false, "another file is left alone");
  assert.equal(joinMayWrite("a:Report.docx", "b:Report copy.docx", true), true, "a copy that has the joined table follows too");
});

test("the agent is told the links: what the person joined, and where work went between the apps (S-L12, LK-13)", () => {
  assert.equal(describeJoins([{ from: SHEETS, to: PAGES, at: 1 }]), "Joined by the person (the first window's work shows in the second and follows it): Spreadsheets into Documents.");
  const flows = describeFlows([{ from: "sheets", to: "pages", what: "Budget.xlsx", at: 1 }]);
  assert.match(flows, /Budget\.xlsx from Spreadsheets to Documents/);
});

test("one table says what a node let go on a window does, and an impossible drop says why (S-L6, LK-7)", () => {
  const sent = sendAccepts({ mode: "panacea", file: { name: "Sunset.png", mime: "image/png" } }, { mode: "photo" });
  assert.equal(sent.how, "copy", "a picture is sent to Photo as a copy: what Photo's own Load opens");
  const no = sendAccepts({ mode: "studio", file: { name: "Song.song.json", mime: "application/json" } }, { mode: "photo" });
  assert.equal(no.how, "none");
  assert.match((no as { why: string }).why, /can't take Song\.song\.json/);
  assert.equal(sendAccepts({ mode: "pdf", file: null }, { mode: "pages" }).how, "none");
});

test("the table's live pairs are the joins: a sheet into a document, and nothing the table does not hold (S-L2, S-L6)", () => {
  const sheet = accepts({ kind: "sheets", file: null }, { kind: "pages" });
  assert.equal(sheet.how, "live", "a sheet let go on a document is a live link, not a copy");
  assert.equal((sheet as { shown: string }).shown, "table");
  assert.deepEqual(pairsFrom("sheets"), ["pages", "slides", "board"]);
  for (const row of pairRows()) {
    const id = (k: string) => `engine:${k}`;
    if (row.from in { sheets: 1, pages: 1, slides: 1, pdf: 1, photo: 1 } && row.to in { pages: 1, slides: 1, pdf: 1 }) {
      assert.equal(canJoin(id(row.from), id(row.to)), row.state === "live", `${row.from} > ${row.to}`);
    }
  }
  assert.equal(canJoin("engine:sheets~2", PAGES), false, "a second window is not joined until the server keeps it live");
});

test("a pair Q13 agreed but not built is refused saying so, never silently, and a held window does not join it (S-L6)", () => {
  const pdf = accepts({ kind: "photo", file: null }, { kind: "pdf" });
  assert.equal(pdf.how, "none");
  assert.match((pdf as { why: string }).why, /isn't built yet/);
  // Any piece onto a board is a live card now (LK-3).
  for (const kind of ["sheets", "data", "image", "photo", "pages", "doc"] as const) assert.equal(accepts({ kind, file: null }, { kind: "board" }).how, "live", `${kind} onto a board`);
  assert.match(joinRefusal([], "engine:photo", "engine:pdf") ?? "", /isn't built yet/);
  // Built since (LK-3): a photo into a document or a deck, and a document's words onto a slide, are live links.
  for (const [a, b] of [["photo", "pages"], ["photo", "slides"], ["pages", "slides"]]) assert.equal(joinRefusal([], `engine:${a}`, `engine:${b}`), null, `${a} > ${b}`);
  const pic = accepts({ kind: "image", file: { name: "Sunset.png", mime: "image/png" } }, { kind: "pages" });
  assert.match((pic as { why: string }).why, /linked picture in a document/);
  const nothing = accepts({ kind: "browser", file: null }, { kind: "pages" });
  assert.match((nothing as { why: string }).why, /has nothing it can send yet/);
  assert.match((accepts({ kind: "photo", file: null }, { kind: "photo" }) as { why: string }).why, /already/);
});

test("every row of the table is a known kind and says what it does in words (S-L6)", () => {
  const kinds = new Set(["image", "data", "doc", "board", "panacea", "pages", "sheets", "slides", "pdf", "photo", "video", "studio", "cad", "game", "app", "browser"]);
  for (const row of pairRows()) {
    assert.ok(kinds.has(row.from) && kinds.has(row.to), `${row.from} > ${row.to}`);
    assert.ok(row.from !== row.to, "nothing goes into itself");
    assert.ok(row.offer.length > 10 && !/[_<>]/.test(row.offer), `${row.from} > ${row.to} says it plainly`);
  }
});
