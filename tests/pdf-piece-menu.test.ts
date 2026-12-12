/**
 * What the PDF piece's menu holds (docs/PANACEA-SPEC.md, sections 4 and 5, S-K4): the PDF's groups under All commands, Save,
 * Undo and Redo in File and among the ten icons, ten quick icons that keep their places, pins, and the launcher's matching.
 *
 *   npx tsx tests/pdf-piece-menu.test.ts
 */
import assert from "node:assert/strict";
import { TOOLS, ICONS } from "../spectra-editor/src/autora/rail-tools";
import { COMMAND_ENTRIES, PDF_DEFAULT, PDF_GROUPS, PHONE_LABELS, PIECE_ACTS, PIN_SLOTS, allIds, describe, matchIds, onScreen, quickRow, togglePin } from "../spectra-editor/src/autora/piece-menu";

function test(name: string, fn: () => void) {
  try { fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

test("the groups are the PDF's (S-K4): Mark up, Sign, Fill, Redact, Insert, Pages and File", () => {
  const names = PDF_GROUPS.map((g) => g.name);
  for (const name of ["Mark up", "Sign", "Fill", "Redact", "Insert", "Pages", "File"]) assert.ok(names.includes(name), `${name} is a group`);
  const ids = (name: string) => PDF_GROUPS.find((g) => g.name === name)!.ids;
  for (const id of ["highlight", "text", "draw", "shape", "note", "stamp"]) assert.ok(ids("Mark up").includes(id), `Mark up has ${id}`);
  assert.ok(ids("Insert").includes("stamp") && ids("Insert").includes("addimage") && ids("Insert").includes("addtext"), "Insert has image, stamp and text box");
  for (const id of ["organize", "cmd:merge", "cmd:split", "optimize"]) assert.ok(ids("Pages").includes(id), `Pages has ${id}`);
});

test("File holds Load, Save, Undo, Redo, Rename, Maximise and Close (S-W3, S-M2b), and nothing about the piece is lost", () => {
  const file = PDF_GROUPS.find((g) => g.name === "File")!.ids;
  for (const id of ["@load", "@save", "cmd:undo", "cmd:redo", "@rename", "@max", "@close", "@download", "@versions", "@control"]) assert.ok(file.includes(id), `File has ${id}`);
  // Link to… is not offered until a document can be linked (S-L1a): an entry that does nothing is worse than none.
  assert.ok(!file.includes("@linkto") && !("linkto" in PIECE_ACTS), "no Link to… yet");
  for (const action of Object.keys(PIECE_ACTS)) assert.ok(file.includes(`@${action}`), `the ${action} action is in File`);
});

test("on a phone, File leaves out what only a board's piece does (Rename, Close), and Maximise is Full screen", () => {
  const file = PDF_GROUPS.find((g) => g.name === "File")!.ids;
  const phone = file.filter((id) => onScreen(id, true));
  for (const id of ["@rename", "@close"]) assert.ok(!phone.includes(id), `a phone has no ${id}`);
  for (const id of ["@save", "@load", "@download", "@control", "@max", "cmd:undo", "cmd:redo"]) assert.ok(phone.includes(id), `a phone keeps ${id}`);
  assert.equal(PHONE_LABELS["@max"], "Full screen");
  assert.deepEqual(file.filter((id) => onScreen(id, false)), file, "a desktop keeps them all");
  for (const id of PDF_DEFAULT) assert.ok(onScreen(id, true), `the default quick icon ${id} is on a phone too`);
});

test("every tool the bar and its grid had is somewhere in the menu (S-P7)", () => {
  const ids = new Set(allIds());
  for (const id of Object.keys(TOOLS)) assert.ok(ids.has(id), `${id} is in the menu`);
  for (const key of Object.keys(COMMAND_ENTRIES)) assert.ok(ids.has(`cmd:${key}`), `cmd:${key} is in the menu`);
});

test("every entry has a label and a glyph that exists", () => {
  for (const id of allIds()) {
    const d = describe(id);
    assert.ok(d, `${id} is described`);
    assert.ok(d!.label.trim(), `${id} has a label`);
    assert.ok(ICONS[d!.icon], `${id}'s glyph ${d!.icon} exists`);
  }
  for (const g of PDF_GROUPS) assert.ok(ICONS[g.icon], `${g.name}'s glyph ${g.icon} exists`);
  assert.equal(describe("nothing"), null);
  assert.equal(describe("@nothing"), null);
  assert.equal(describe("cmd:nothing"), null);
});

test("ten quick icons to start with: what a PDF is for, then Save, Undo and Redo (S-W3)", () => {
  assert.equal(PDF_DEFAULT.length, PIN_SLOTS);
  assert.equal(PIN_SLOTS, 10, "two rows of five");
  const row = quickRow([]);
  assert.deepEqual(row.map((x) => x.id), PDF_DEFAULT);
  assert.ok(row.every((x) => x.why === "default"));
  for (const id of ["@save", "cmd:undo", "cmd:redo"]) assert.ok(row.some((x) => x.id === id), `${id} is a default icon`);
});

test("pins come first and keep their order; the defaults fill the rest; ten at most", () => {
  const row = quickRow(["measure", "cmd:merge"]);
  assert.deepEqual(row.slice(0, 2).map((x) => [x.id, x.why]), [["measure", "pinned"], ["cmd:merge", "pinned"]]);
  assert.equal(row.length, 10);
  assert.deepEqual(row.slice(2).map((x) => x.id), PDF_DEFAULT.slice(0, 8));
  assert.equal(quickRow(["highlight"]).filter((x) => x.id === "highlight").length, 1, "a pinned default is not shown twice");
  assert.ok(!quickRow(["nothing", "group:Nowhere"]).some((x) => x.id === "nothing" || x.id === "group:Nowhere"), "an id that is not in the menu is passed over");
  assert.ok(!quickRow(["menu:edit.undo"], (id) => !id.startsWith("menu:")).some((x) => x.id.startsWith("menu:")), "a menu bar entry the editor does not have now is passed over");
  assert.ok(!quickRow([], (id) => id !== "sign").some((x) => x.id === "sign"), "one that cannot be used now is passed over");
});

test("a group and an entry of the editor's own menus pin too (S-M5, PD-5)", () => {
  const row = quickRow(["group:Mark up", "menu:edit.undo"]);
  assert.deepEqual(row.slice(0, 2).map((x) => [x.id, x.why]), [["group:Mark up", "pinned"], ["menu:edit.undo", "pinned"]]);
  assert.equal(row.length, PIN_SLOTS);
});

test("a pin toggles, and the eleventh lets the oldest go", () => {
  assert.deepEqual(togglePin([], "measure"), ["measure"]);
  assert.deepEqual(togglePin(["measure"], "measure"), []);
  const full = Object.keys(TOOLS).slice(0, 10);
  const next = togglePin(full, "cmd:merge");
  assert.equal(next.length, 10);
  assert.equal(next[9], "cmd:merge");
  assert.ok(!next.includes(full[0]!));
});

test("the launcher: a whole word first, then a word it starts, ties by id; nothing for nothing", () => {
  const pool = allIds().map((id) => ({ id, label: describe(id)!.label }));
  assert.deepEqual(matchIds("", pool), []);
  assert.equal(matchIds("sign", pool)[0], "sign");
  assert.equal(matchIds("undo", pool)[0], "cmd:undo");
  assert.equal(matchIds("merge", pool)[0], "cmd:merge");
  assert.equal(matchIds("compress", pool)[0], "optimize", "Compress is the word a person uses");
  assert.ok(matchIds("sa", pool).includes("@save"));
  assert.ok(matchIds("s", pool).length <= 3);
  assert.deepEqual(matchIds("zzqx", pool), []);
});
