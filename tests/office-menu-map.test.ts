/**
 * What is in the right-click menu of Documents, Sheets and Slides (office/shim/menu-map.js; docs/PANACEA-SPEC.md S-M2, S-M10, S-K1 to
 * S-K3, S-P7), read from the map itself: every command the tool bars and cards had is still somewhere in it, each command is in one place,
 * under words that are not used twice in a group, with a picture that exists; the ten that come first are real entries; and zoom is
 * nowhere. (That no command of the real editors is missing from the map is tests/ui-office-menu-map.test.ts.)
 *
 *   npx tsx tests/office-menu-map.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { findCommands } from "../src/frames/menu";
import { choiceInWords, entriesIn, MENU_MAP, type MapGroup } from "./office-shims";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
/** Where a person looks for a command: a deck's words and a document's are under Text, whatever tab the editor keeps them on. */
const HAD: Record<keyof typeof MENU_MAP, Record<string, string>> = {
  docs: {
    Text: "bold italic underline strike fontfamily fontsize larger smaller color highlight clearfmt painter", Paragraph: "bullets numbering left centre right justify indent outdent spacing",
    "Find & replace": "find replace goto", Insert: "table picture link pagebreak header footer contents", Page: "pagesize margins orientation columns printlayout weblayout outline readmode ruler",
    Review: "comment track words spelling", Edit: "cut copy paste selectall", File: "undo redo print",
  },
  sheets: {
    Text: "bold italic underline strike fontfamily fontsize larger smaller color painter", Cell: "fill borders left centre right wrap merge fmtcells styles", Numbers: "currency percent thousands moredec lessdec",
    "Rows & columns": "insrow inscol delrow delcol", Data: "sort cond astable", Formula: "autosum", "Find & replace": "replace goto", Edit: "cut copy paste", File: "undo redo print",
  },
  slides: {
    Slide: "newslide dupslide delslide layoutpick section notes", Text: "bold italic underline strike color larger smaller clearfmt para painter", Insert: "picture shape table chart", Arrange: "arrange",
    // What is picked has a group of its own, there while it is picked (S-M6).
    Table: "formatpane", Picture: "formatpane", Shape: "formatpane", Chart: "formatpane",
    Present: "present", Edit: "cut copy paste", File: "undo redo print images",
  },
};

/** What people type, and what it must find first (S-M9). With one of them missed, Enter sent the word to the chat as a message. */
const TYPED: Record<keyof typeof MENU_MAP, Record<string, string>> = {
  docs: {
    hyperlink: "Link", image: "Picture", "add a table": "Table", "cross out": "Strikethrough", "numbered list": "Numbering", "double space": "Line spacing", "new page": "Page break", "two columns": "Columns",
    "page numbers": "Page number", "page color": "Page colour", background: "Page colour", "spell check": "Spelling", "count words": "Word count", search: "Find", "remove formatting": "Clear formatting",
    "capital letters": "Change case", password: "Protect…", landscape: "Orientation", toc: "Table of contents",
  },
  sheets: {
    hyperlink: "Link…", image: "Picture", vlookup: "Insert a function…", euro: "Currency", "cell color": "Cell colour", "sort a to z": "Sort & filter", "text to columns": "Split text into columns",
    "drop down list": "Rules for a cell…", "colour scale": "Conditional formatting", "add row": "Insert row", "named range": "Name these cells…", sum: "AutoSum",
  },
  slides: { image: "Picture", music: "Sound…", arrow: "Shape", "add slide": "New slide", "page number": "Slide number", animate: "All animations", png: "Export as images…", "16:9": "Slide size" },
};

test("a list's choices are in the menu's spelling, and what the person named is left as it is", () => {
  const said: [string, string, string][] = [
    ["r:home:orientation", "Angle counterclockwise", "Angle anticlockwise"], ["r:insert:page number", "Bottom center", "Bottom centre"], ["r:page layout:colors", "Grayscale", "Greyscale"],
    ["r:design:watermark", "CONFIDENTIAL", "CONFIDENTIAL"], ["r:formulas:use in formula", "Color_total", "Color_total"],
  ];
  assert.deepEqual(said.map(([id, label]) => choiceInWords(id, label)), said.map(([, , shown]) => shown));
  // The lists told apart by name are lists the maps have.
  const ids = new Set(Object.values(MENU_MAP).flatMap((map) => map.groups.flatMap((g) => entriesIn(g))).map((e) => e.id));
  for (const id of ["fontfamily", "r:formulas:use in formula", "r:references:insert citation"]) assert.ok(ids.has(id), id);
});

for (const [app, map] of Object.entries(MENU_MAP) as [keyof typeof MENU_MAP, (typeof MENU_MAP)["docs"]][]) {
  const all = map.groups.flatMap((g) => entriesIn(g));

  test(`${app}: every command the released bar and card had is in its group (S-P7)`, () => {
    for (const [group, ids] of Object.entries(HAD[app])) {
      const has = new Set(all.filter((e) => e.path.split(" > ")[0] === group).map((e) => e.id));
      assert.deepEqual(ids.split(" ").filter((id) => !has.has(id)), [], `not under ${group}`);
    }
  });

  test(`${app}: a command is in one place, and no two in a group go by the same words`, () => {
    // Only one of the groups about what is picked is there at a time.
    const seen = new Map<string, string>();
    for (const e of map.groups.filter((g) => !g.tab).flatMap((g) => entriesIn(g))) {
      assert.ok(!seen.has(e.id), `${e.id} is under ${seen.get(e.id)} and under ${e.path}`);
      seen.set(e.id, e.path);
    }
    const said = new Set<string>();
    for (const e of all) { const words = `${e.path} > ${e.label}`; assert.ok(!said.has(words), `twice: ${words}`); said.add(words); }
  });

  test(`${app}: the words people type find it, also when the menu calls it something else (S-M9)`, () => {
    // With nothing picked: the groups about what is picked are not there.
    const pool = map.groups.filter((g) => !g.tab).flatMap((g) => entriesIn(g)).map((e) => ({ label: e.label, says: e.says, was: e.was, group: e.path.split(" > ").at(-1)! }));
    for (const [typed, label] of Object.entries(TYPED[app])) assert.equal(findCommands(typed, pool)[0]?.label, label, `“${typed}”`);
    // New style… is only on a style itself: without one, the pane that has the button for it.
    if (app === "docs") assert.equal(findCommands("new style", pool.filter((e) => e.label !== "New style…"))[0]?.label, "All styles");
    assert.deepEqual(findCommands("make this shorter and friendlier", pool), [], "a sentence is for Autora");
  });

  test(`${app}: a command is found by what Word, Excel or PowerPoint calls it too, and never sent to the chat (S-M9)`, () => {
    const pool = all.map((e) => ({ label: e.label, says: e.says, was: e.was, group: e.path.split(" > ").at(-1)! }));
    const lost = pool.filter((e) => e.was && e.was.length > 2 && !findCommands(e.was, pool).length).map((e) => `${e.was} (${e.label})`);
    assert.deepEqual(lost, []);
    const known: Record<string, [string, string][]> = {
      docs: [["distribute rows", "Make rows even"], ["navigation pane", "Headings"], ["insert footnote", "Footnote…"], ["multilevel list", "Outline list"], ["protect document", "Protect…"]],
      sheets: [["name manager", "All names…"], ["advanced filter", "Filter by conditions…"], ["goal seek", "What if"], ["switch row/column", "Swap rows and columns"], ["error checking", "Find errors"], ["recommended charts", "Suggested charts…"]],
      slides: [["animation pane", "All animations"], ["format background", "Background"], ["flip horizontal", "Flip across"], ["edit points", "Move its points"], ["from beginning", "Present from the start"]],
    };
    for (const [typed, label] of known[app]!) assert.equal(findCommands(typed, pool)[0]?.label, label, `“${typed}”`);
  });

  test(`${app}: every group and entry has a picture the frame carries`, () => {
    const icons = fs.readFileSync(path.join(import.meta.dirname, "../office/shim/rail-icons.js"), "utf8");
    const named = new Set<string>();
    const walk = (g: MapGroup) => { named.add(g.icon); for (const it of g.items) { if (typeof it === "string") continue; if (it.items) walk(it as MapGroup); else named.add(it.icon); } };
    map.groups.forEach(walk);
    assert.deepEqual([...named].filter((n) => !new RegExp(`(["']?)${n}\\1:`).test(icons)), []);
  });

  test(`${app}: the ten that come first are entries of the menu, Save, Undo and Redo last (S-M2b)`, () => {
    const ids = new Set(all.map((e) => e.id));
    assert.ok(map.defaults.length >= 10, `${map.defaults.length}`);
    // Heading 1 is one of the document's own styles, which are read from it and not listed here.
    assert.deepEqual(map.defaults.filter((id) => !ids.has(id) && id !== "r:home:heading 1"), []);
    for (const id of ["@save", "undo", "redo"]) assert.ok(map.defaults.slice(0, 10).includes(id), `${id} is one of the ten`);
  });

  test(`${app}: what is picked has quick icons of its own, each an entry of its group or of the text in it, seven at most (S-M2a)`, () => {
    for (const [tab, icons] of Object.entries(map.first)) {
      const there = (g: MapGroup) => ![g.hush ?? []].flat().some((away) => away === tab || away === "on a thing");
      const own = map.groups.filter((g) => (g.tab ? g.tab === tab : there(g))).flatMap((g) => entriesIn(g)).map((e) => e.id);
      assert.ok(map.groups.some((g) => g.tab === tab), `no group for ${tab}`);
      assert.deepEqual(icons.filter((id) => !own.includes(id)), [], tab);
      assert.ok(icons.length > 0 && icons.length <= 7 && new Set(icons).size === icons.length, tab);
    }
    // Every group about something picked has them, but for the ones that are words still, or are not drawn on the work.
    const without = map.groups.filter((g) => g.tab && !map.first[g.tab]).map((g) => g.name).join();
    assert.equal(without, { docs: "Table,Shape,Header & footer", sheets: "", slides: "" }[app]);
  });

  test(`${app}: zoom is not in the menu (S-M10)`, () => {
    // A slide's own zooms are something else: a picture of another slide that opens it, a way to come and go.
    const looks = all.filter((e) => !/^(Insert|Motion)/.test(e.path));
    assert.deepEqual(looks.filter((e) => /\bzoom\b|\d ?%|^fit to/i.test(`${e.id} ${e.label}`)).map((e) => e.id), []);
  });
}

console.log(`\n${passed} passed`);
