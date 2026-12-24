/**
 * What the PDF piece's menu holds (docs/PANACEA-SPEC.md, sections 4 and 5, S-K4): the PDF's groups under All commands, every command
 * one Spectra really has, Save, Undo and Redo in File and among the ten icons, and the words people type for them. How the menu
 * looks and moves is src/frames/menu.ts, which Documents, Sheets and Slides use too (tests/docmenu.test.ts).
 *
 *   npx tsx tests/pdf-piece-menu.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { findCommands, quickRow } from "../src/frames/menu";
import { ICONS } from "../spectra-editor/src/autora/icons";
import { namesOnly } from "../spectra-editor/src/autora/names";
import { COMMANDS, KEPT_GREYED, MEASURES, OWN, PANELS, PDF_AUTORA, PDF_DEFAULT, PDF_GROUPS, PIECE_ACTS, TOOLS, WAS, allIds, commandOf, describe, type PdfGroup } from "../spectra-editor/src/autora/piece-menu";

let passed = 0;
function test(name: string, fn: () => void) {
  fn(); passed += 1; console.log(`  ok  ${name}`);
}
const flat = (g: PdfGroup): string[] => g.items.flatMap((it) => (typeof it === "string" ? [it] : flat(it)));
const held = (name: string) => flat(PDF_GROUPS.find((g) => g.name === name)!);

test("the groups are the PDF's (S-K4): Mark up, Sign, Fill, Redact, Insert, Pages and File", () => {
  const names = PDF_GROUPS.map((g) => g.name);
  assert.deepEqual(names.slice(0, 6), ["Mark up", "Sign", "Fill", "Redact", "Insert", "Pages"]);
  assert.equal(names.at(-1), "File");
  for (const id of ["highlight", "text", "draw", "shape", "note", "stamp"]) assert.ok(held("Mark up").includes(id), `Mark up has ${id}`);
  for (const id of ["stamp", "addimage", "addtext"]) assert.ok(held("Insert").includes(id), `Insert has ${id}`);
  for (const id of ["organize", "cmd:merge", "cmd:split", "optimize"]) assert.ok(held("Pages").includes(id), `Pages has ${id}`);
  assert.ok(!names.includes("Menu bar"), "the editor's own menu bar is not a group: what it held is where it belongs");
});

test("File holds Save, Open a file…, Undo, Redo, Rename, Maximise and Close (S-W3, S-M2b), on a phone too (PD-7)", () => {
  for (const id of ["@load", "@save", "cmd:undo", "cmd:redo", "@rename", "@max", "@close", "@download", "@versions", "@print"]) assert.ok(held("File").includes(id), `File has ${id}`);
  assert.deepEqual([...KEPT_GREYED], ["cmd:undo", "cmd:redo"], "greyed while there is nothing to take back, not gone");
  assert.ok(!held("File").includes("@control") && PDF_AUTORA.includes("@control"), "Take control is Autora's (S-W6)");
  // Link to… is not offered until a document can be linked (S-L1a): an entry that does nothing is worse than none.
  assert.ok(!("linkto" in PIECE_ACTS), "no Link to… yet");
});

test("everything the menu knows of is in one of its groups (S-P7)", () => {
  const ids = new Set(allIds());
  for (const [kind, table] of [["", TOOLS], ["cmd:", COMMANDS], ["panel:", PANELS], ["own:", OWN], ["@", PIECE_ACTS]] as const) {
    for (const name of Object.keys(table)) assert.ok(ids.has(kind + name), `${kind}${name} is in the menu`);
  }
});

test("every entry has a label of its own and a glyph that exists", () => {
  for (const id of allIds()) {
    const d = describe(id);
    assert.ok(d, `${id} is described`);
    assert.ok(d.label.trim(), `${id} has a label`);
    assert.ok(ICONS[d.icon], `${id}'s glyph ${d.icon} exists`);
  }
  const groups = (gs: PdfGroup[]): PdfGroup[] => gs.flatMap((g) => [g, ...groups(g.items.filter((it): it is PdfGroup => typeof it !== "string"))]);
  for (const g of groups(PDF_GROUPS)) {
    assert.ok(ICONS[g.icon], `${g.name}'s glyph ${g.icon} exists`);
    const labels = g.items.map((it) => (typeof it === "string" ? describe(it)!.label : it.name));
    assert.equal(new Set(labels).size, labels.length, `${g.name} says each thing once: ${labels.join(", ")}`);
  }
  for (const id of ["nothing", "@nothing", "cmd:nothing"]) assert.equal(describe(id), null);
});

test("every command is one the pinned editor has: a menu never asks for what is not there", () => {
  const renderer = path.join(import.meta.dirname, "../spectra-editor/src/renderer/commands");
  if (!fs.existsSync(renderer)) { console.log("        (the editor is not fetched here)"); return; }
  const src = fs.readdirSync(renderer).filter((f) => f.endsWith(".ts")).map((f) => fs.readFileSync(path.join(renderer, f), "utf8")).join("\n");
  for (const [name, c] of Object.entries(COMMANDS)) if (!c.command.startsWith("tools.")) assert.ok(src.includes(`'${c.command}'`), `cmd:${name} runs ${c.command}`);
  for (const t of [...Object.values(TOOLS), ...MEASURES]) if (t.mode) assert.ok(new RegExp(`'${t.mode}'`).test(src), `there is a tool mode ${t.mode}`);
  for (const t of Object.values(TOOLS)) if (t.opens ?? t.pane) assert.ok(new RegExp(`'${t.opens ?? t.pane}'`).test(src), `there is a pane ${t.opens ?? t.pane}`);
});

test("ten quick icons to start with: what a PDF is for, then Save, Undo and Redo, and two more for when one does not apply (S-M2a)", () => {
  const all = new Map(allIds().map((id) => [id, { off: false }]));
  assert.deepEqual(quickRow(all, [], PDF_DEFAULT).map((x) => x.id), PDF_DEFAULT.slice(0, 10));
  assert.deepEqual(PDF_DEFAULT.slice(7, 10), ["@save", "cmd:undo", "cmd:redo"]);
  const untouched = new Map([...all, ["cmd:undo", { off: true }], ["cmd:redo", { off: true }]]);
  assert.equal(quickRow(untouched, [], PDF_DEFAULT).length, 10, "two full rows with nothing to undo");
});

test("a pin from before this menu still finds its entry", () => {
  const now = (id: string) => WAS[id] ?? id;
  assert.equal(now("menu:edit.undo"), "cmd:undo");
  assert.equal(now("ocr"), "own:searchable");
  assert.equal(now(`menu:${commandOf(TOOLS.highlight)}`), "highlight");
  for (const to of Object.values(WAS)) if (!to.startsWith("group:")) assert.ok(describe(to), `${to} is an entry`);
});

test("the words a person types find the entry", () => {
  const pool = allIds().map((id) => ({ id, ...describe(id)! }));
  const first = (typed: string) => findCommands(typed, pool)[0]?.id;
  for (const [typed, id] of [["sign", "sign"], ["undo", "cmd:undo"], ["merge", "cmd:merge"], ["compress", "optimize"], ["ocr", "own:searchable"], ["rotate", "own:turnleft"], ["rename", "@rename"]]) assert.equal(first(typed), id, typed);
  assert.deepEqual(findCommands("", pool), []);
  assert.deepEqual(findCommands("zzqx", pool), []);
});

test("a file is called by its name, never by where it lies on the server", () => {
  const at = "/root/.autora/spectra/s_1/output/ab12cd34/talk.pptx";
  assert.equal(namesOnly(`Wrote 4 slides to ${at}`, { count: 4, path: at }), "Wrote 4 slides to talk.pptx");
  assert.equal(namesOnly("Could not read /a/b/One two.pdf, /a/b/three.pdf", { paths: "/a/b/One two.pdf, /a/b/three.pdf" }), "Could not read One two.pdf, three.pdf");
  assert.equal(namesOnly("Page 3 of /", { page: 3, sign: "/" }), "Page 3 of /");
  assert.equal(namesOnly("Goes to https://example.org/a/b", { url: "https://example.org/a/b" }), "Goes to https://example.org/a/b");
});

console.log(`\n${passed} passed`);
