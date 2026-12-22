/**
 * Every piece's header and menu have one shape (docs/PANACEA-SPEC.md, S-W2, S-W3, S-M2): the handle holds the name,
 * Open a file… and Save for work kept as a file, and Close on every piece; File is in one order everywhere (the page's
 * fileGroup, the Documents, Sheets and Slides menus in office/shim/rail.js, the PDF's in spectra-editor); Take control is
 * Autora's, not File's.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FILE_ORDER, FILE_WORDS, keptAsFile } from "../src/lib/panacea/fileOrder";
import { autoraGroup, fileGroup, lastIcons } from "../src/components/panacea/pieceMenu";
import { PieceHandle, SurfaceHandle } from "../src/components/panacea/PieceHandle";
import { PDF_AUTORA, PDF_DEFAULT, PDF_GROUPS } from "../spectra-editor/src/autora/piece-menu";

let passed = 0;
function test(name: string, run: () => void) {
  run(); passed += 1; console.log(`  ok  ${name}`);
}
const root = path.resolve(import.meta.dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const noop = () => undefined;

/** Each id's place in the one order; an id the order does not name fails the test. */
function inOrder(where: string, ids: readonly string[]) {
  const at = ids.map((id) => {
    const i = FILE_ORDER.indexOf(id);
    assert.ok(i >= 0, `${where}: "${id}" is not in the File order (src/lib/panacea/fileOrder.ts)`);
    return i;
  });
  for (let k = 1; k < at.length; k += 1) assert.ok(at[k]! > at[k - 1]!, `${where}: "${ids[k]}" comes before "${ids[k - 1]}" in the one File order`);
}

/** The File and Autora arrays of one of rail.js's group lists ("DOC_GROUPS"). */
function railGroups(name: string): { file: string[]; autora: string[] } {
  const rail = read("office/shim/rail.js");
  const start = rail.indexOf(`const ${name} = [`);
  assert.ok(start >= 0, `rail.js has ${name}`);
  const block = rail.slice(start, rail.indexOf("];\n", start));
  const list = (group: string) => {
    const m = new RegExp(`\\["${group}", "[^"]+", \\[([^\\]]*)\\]\\]`).exec(block);
    assert.ok(m, `${name} has a ${group} group`);
    return [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!);
  };
  return { file: list("File"), autora: list("Autora") };
}
const railId = (id: string) => id.replace(/^@/, "");
const pdfId = (id: string) => id.replace(/^@|^cmd:/, "");

test("the File order starts with the header's three (Save, Open a file…, Close) and New, in four blocks", () => {
  assert.deepEqual(FILE_ORDER.slice(0, 4), ["save", "load", "new", "close"]);
  assert.equal(FILE_WORDS.load, "Open a file…");
  assert.equal(FILE_WORDS.close, "Close");
  assert.equal(FILE_WORDS.max, "Maximise");
  const spec = read("docs/PANACEA-SPEC.md");
  assert.ok(spec.includes("**S-W3."), "the spec has S-W3");
});

for (const name of ["DOC_GROUPS", "SHEET_GROUPS", "SLIDE_GROUPS"]) {
  test(`${name}: File is in the one order, has Save, Open a file… and Close, and Take control is Autora's`, () => {
    const { file, autora } = railGroups(name);
    inOrder(name, file.map(railId));
    for (const must of ["@save", "@load", "@close", "undo", "redo"]) assert.ok(file.includes(must), `${name} File has ${must}`);
    assert.ok(!file.includes("@control"), `${name} File has no Take control`);
    assert.ok(autora.includes("@control") && autora.includes("ask"), `${name} Autora has Ask Autora and Take control`);
  });
}

test("the PDF's File is in the one order, keeps Undo and Redo, and Take control is Autora's", () => {
  const file = PDF_GROUPS.find((g) => g.name === "File");
  assert.ok(file);
  inOrder("PDF_GROUPS", file.ids.map(pdfId));
  for (const must of ["@save", "@load", "@close", "cmd:undo", "cmd:redo"]) assert.ok(file.ids.includes(must), `the PDF's File has ${must}`);
  assert.ok(!file.ids.includes("@control"));
  assert.ok(PDF_AUTORA.includes("@control"));
  assert.deepEqual(PDF_DEFAULT.slice(-3), ["@save", "cmd:undo", "cmd:redo"], "the PDF's ten end Save, Undo, Redo (S-M2b)");
});

test("fileGroup puts every entry in the one order, with a line at each block and Save, Undo and Redo kept greyed", () => {
  const g = fileGroup({
    save: { act: noop, off: true }, open: noop, newWork: { label: "New song", act: noop }, close: noop,
    undo: { act: noop, off: true }, redo: { act: noop, off: true }, history: noop,
    rename: noop, duplicate: noop, link: noop, max: { act: noop, maxed: false },
    out: [{ label: "Export…", act: noop }],
  });
  assert.ok("items" in g);
  const labels = g.items.map((e) => ("label" in e ? e.label : ""));
  assert.deepEqual(labels, ["Save", "Open a file…", "New song", "Close", "Undo", "Redo", "History", "Rename", "Duplicate", "Link to…", "Maximise", "Export…"]);
  const seps = g.items.flatMap((e, i) => ("sep" in e && e.sep ? [i] : []));
  assert.deepEqual(seps, [4, 7, 11], "a line before Undo, Rename and Export…");
  const off = g.items.filter((e) => "off" in e && e.off).map((e) => ("label" in e ? e.label : ""));
  assert.deepEqual(off, ["Save", "Undo", "Redo"]);
  // The least a piece has: Close, Rename and Maximise.
  const least = fileGroup({ close: noop, rename: noop, max: { act: noop, maxed: true } });
  assert.ok("items" in least);
  assert.deepEqual(least.items.map((e) => ("label" in e ? e.label : "")), ["Close", "Rename", "Restore"]);
});

test("autoraGroup holds You write as a switch and Take control; lastIcons ends the row Save, Undo, Redo", () => {
  const a = autoraGroup({ writes: { person: true, set: noop }, control: { mine: false, act: noop } });
  assert.ok(a && "items" in a);
  assert.equal(a.label, "Autora");
  assert.deepEqual(a.items.map((e) => ("label" in e ? e.label : "")), ["You write", "Take control"]);
  assert.equal("on" in a.items[0]! && a.items[0]!.on, true);
  assert.equal(autoraGroup({}), null);
  const icons = lastIcons({ why: "A default", save: noop, undo: { act: noop }, redo: { act: noop, off: true } });
  assert.deepEqual(icons.map((i) => i.label), ["Save", "Undo"], "a default that cannot be used now is passed over");
});

test("every piece the page draws a menu for builds File with fileGroup: no File group written out by hand", () => {
  const files = ["StudioWindow", "OpenCutWindow", "GameWindow", "CadWindow", "PhotoWindow", "PhoneWindow", "AppPreview", "ScreencastCell", "WidgetCell", "panacea/SurfaceMenu"];
  for (const f of files) {
    const src = read(`src/components/${f}.tsx`);
    assert.ok(src.includes("fileGroup("), `${f} builds its File with fileGroup`);
    assert.ok(!/label: "File", icon/.test(src), `${f} writes no File group by hand`);
    assert.ok(!/label: "(Load canvas…|Remove|Full screen)"/.test(src), `${f} uses the File words (S-W3)`);
  }
});

test("the handle is the header: Open a file… and Save for a file kind, Close on every piece", () => {
  const doc = renderToStaticMarkup(h(PieceHandle, { mode: "pages", title: "Report.docx", icon: null, zoom: 1, room: 600, onGrab: noop }));
  for (const label of ["Open a file…", "Save", "Close Report"]) assert.ok(doc.includes(`aria-label="${label}`), `a document's handle has ${label}`);
  assert.ok(doc.includes(">Report<"), "the name without its extension");
  const phone = renderToStaticMarkup(h(PieceHandle, { mode: "phone", title: "Phone", icon: null, zoom: 1, room: 600, onGrab: noop }));
  assert.ok(!phone.includes('aria-label="Save"') && !phone.includes('aria-label="Open a file…"'), "a phone is not a file");
  assert.ok(phone.includes('aria-label="Close Phone"'));
  const second = renderToStaticMarkup(h(PieceHandle, { mode: "pages~2", title: "Documents 2", icon: null, zoom: 1, room: 600, onGrab: noop }));
  assert.ok(second.includes('aria-label="Save"'), "a second document is a file too");
  const photo = renderToStaticMarkup(h(SurfaceHandle, { name: "Beach", meta: "1200 × 800", icon: null, zoom: 1, room: 600, renaming: false, onRenamed: noop, onGrab: noop, onMenu: noop, onClose: noop }));
  assert.ok(photo.includes('aria-label="Close Beach"') && !photo.includes('aria-label="Save"'), "a canvas piece is kept with the canvas: only Close");
  for (const mode of ["pages", "sheets", "slides", "pdf", "studio", "video", "game", "cad", "photo"] as const) assert.ok(keptAsFile(mode), mode);
  for (const mode of ["phone", "app", "browser", "widget", "panacea"] as const) assert.ok(!keptAsFile(mode), mode);
});

test("no piece has a title bar: every hosted kind is windowless, Explainers too", () => {
  const board = read("src/components/panacea/Board.tsx");
  for (const set of ["WINDOWLESS", "PHONE_WINDOWLESS"]) {
    const m = new RegExp(`const ${set} = new Set<string>\\(\\[([^\\]]*)\\]\\)`).exec(board);
    assert.ok(m, set);
    for (const mode of ["pages", "pdf", "sheets", "slides", "studio", "video", "app", "browser", "cad", "game", "photo", "phone", "widget"]) {
      assert.ok(m[1]!.includes(`"${mode}"`), `${set} has ${mode}`);
    }
  }
  assert.ok(!board.includes("pw-engine-head"), "the old title bar is gone");
});

test("the canvas menu: New (with Control… under Think & data), Open a file…, Paste, View; no Load canvas… or Add piece…", () => {
  const board = read("src/components/panacea/Board.tsx");
  assert.ok(board.includes('label: "Open a file…"'));
  assert.ok(board.includes('label: "Control…"') && board.includes('g.name === "Think & data"'));
  for (const gone of ['"Load canvas…"', '"Add piece…"', 'aria-label="Tidy the layout"']) assert.ok(!board.includes(gone), `${gone} is gone`);
});

console.log(`${passed} passed`);
