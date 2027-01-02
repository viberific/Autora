/**
 * Panacea: the atoms and the rulebook a panel must pass, the library and its placeholders, the canvas (placement, focus
 * and fading, values), the local rules, what is learned about the person, the agent's panacea_* tools, and the routes
 * between the server and the window.
 *
 *   npx tsx tests/panacea.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Surface } from "../src/lib/panacea/canvas";
import type { Node } from "../src/lib/panacea/recipe";
import { pngFixture } from "./png-fixture";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-panacea-"));
process.env.AUTORA_STATE_DIR = dir;

const express = (await import("express")).default;
const { checkTree, fingerprint, generalize, treeWords } = await import("../src/lib/panacea/recipe");
const { BUILTINS, DOMAINS, instantiate, searchLibrary } = await import("../src/lib/panacea/library");
const { treeLive } = await import("../src/lib/panacea/wiring");
const canvasLib = await import("../src/lib/panacea/canvas");
const { contextOf, newCanvas, normalizeCanvas, placeFor, refocus, setValue, surfaceParams, valueAt, valueProblem, describeCanvas } = canvasLib;
const { addSurfaceTo, placeRecipe } = await import("../src/lib/panacea/rules");
const { createBoard } = await import("../src/lib/panacea/board");
const { KINDS } = await import("../src/lib/panacea/kinds");
const { filteredRows, aggregate, splitDelimited, tableFrom, tableCsv, tableName, cellWriter, normalizeTable, looksTabular } = await import("../src/lib/panacea/surfaces");
const profileLib = await import("../src/lib/panacea/profile");
const panacea = await import("../server/panacea");
const { panaceaSPECS } = await import("../server/specs/panacea");
const { windowOff, toolSettings } = await import("../server/tools");
const { loadedFamilies } = await import("../server/toolload");
const { looksOnly } = await import("../server/modes");
const { manualId, manualText } = await import("../server/handbook");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const CSV = "Month,Region,Revenue,Units\n2024-01,EU,120,5\n2024-01,US,200,8\n2024-02,EU,150,6\n2024-02,US,\"1,180\",7\n2024-03,APAC,90,3\n";
const table = tableFrom(splitDelimited(CSV))!;
const find = (id: string) => BUILTINS.find((r) => r.id === id);

function withSurfaces() {
  const c = newCanvas("Test");
  c.surfaces.push({ id: "img1", kind: "image", title: "Photo", x: 0, y: 0, w: 512, h: 320, name: "p.jpg", params: surfaceParams("image", null) });
  c.surfaces.push({ id: "dat1", kind: "data", title: "Sales", x: 0, y: 600, w: 576, h: 352, name: "s.csv", params: surfaceParams("data", table), table });
  const board: Surface = { id: "brd1", kind: "board", title: "Ideas", x: 0, y: 2100, w: 832, h: 560, name: "Ideas", params: surfaceParams("board", null), board: createBoard() };
  KINDS.board.settle?.(board);
  c.surfaces.push(board);
  return c;
}

// ------------------------------------------------------------- the tables --

await test("tables read as typed columns: dates, words, numbers with thousands separators", () => {
  assert.deepEqual(table.columns.map((c) => `${c.name}:${c.type}`), ["Month:date", "Region:text", "Revenue:number", "Units:number"]);
  assert.equal(table.rows[3]![2], 1180);
  assert.equal(tableFrom(splitDelimited("a\tb\n1\t2\n"))!.columns.length, 2, "tabs too");
  assert.equal(tableFrom([["only a header"]]), null);
});

await test("a pasted table keeps what was written: years, codes, percentages, money, and the odd word among numbers", () => {
  const t = tableFrom(splitDelimited("Boat,Built,Berth,Share,Fee,Crew\nTern,1998,007,12%,\"$1,200\",4\nGannet,2004,012,8.5%,$900,6\nFulmar,2011,101,30%,$75.50,n/a\n".concat(...Array.from({ length: 9 }, (_, i) => `B${i},2012,2${i}0,1%,$1,${i}\n`))))!;
  const shown = (row: number) => t.columns.map((_, i) => cellWriter(t, i)(t.rows[row]![i]!));
  assert.deepEqual(t.columns.map((c) => c.type), ["text", "number", "text", "number", "number", "number"]);
  assert.deepEqual(shown(0), ["Tern", "1998", "007", "12%", "$1,200.00", "4"], "a year has no comma, a berth keeps its zeros");
  assert.deepEqual(shown(2), ["Fulmar", "2011", "101", "30%", "$75.50", "n/a"], "a word among numbers is not dropped");
  assert.equal(filteredRows(t, { sort: "Crew", descending: true }).at(-1)![5], "n/a", "and sorts after them");
  assert.equal(tableCsv(t.columns, t.rows).split("\n")[1], "Tern,1998,007,12%,$1200,4");
  assert.deepEqual(normalizeTable(JSON.parse(JSON.stringify(t))), t, "kept with the canvas");
  // A phone number or a card's is not a quantity.
  assert.deepEqual(tableFrom([["Phone", "Card"], ["+447911123456", "4929123412341234"]])!.rows[0], ["+447911123456", "4929123412341234"]);
  const sizes = tableFrom([["Weight"], ["1500"], ["12000"]])!;
  assert.equal(cellWriter(sizes, 0)(12000), (12000).toLocaleString(), "a quantity is still grouped");
});

await test("a comma inside quotes does not hide that pasted text is a table", () => {
  assert.equal(looksTabular("Boat,Fee\nTern,\"$1,200\"\nGannet,\"$1,900\"\nFulmar,$75"), true);
  assert.equal(looksTabular("She said, \"no, not now\", and left.\nThen, nothing.\nIt was over"), false, "prose is not");
});

await test("a pasted table is called by its first columns, so two can be told apart", () => {
  const named = (head: string) => tableName(tableFrom([head.split(","), head.split(",").map((_, i) => String(i))])!);
  assert.equal(named("Region,Revenue"), "Region, Revenue");
  assert.equal(named("Boat,Crew,Built,Berth"), "Boat, Crew, Built");
  assert.equal(named("What the person said about it at the time,Date"), "What the person said about it a…");
  assert.equal(named("1,2,3"), "Pasted table");
});

await test("filters, search and sort decide the rows; charts aggregate them", () => {
  const params = { ...surfaceParams("data", table), "filter.Region": ["EU"] };
  assert.equal(filteredRows(table, params).length, 2);
  assert.equal(filteredRows(table, { ...surfaceParams("data", table), "filter.Revenue": [100, 160] }).length, 2);
  assert.equal(filteredRows(table, { ...surfaceParams("data", table), search: "apac" }).length, 1);
  const sorted = filteredRows(table, { ...surfaceParams("data", table), sort: "Revenue", descending: true });
  assert.equal(sorted[0]![2], 1180);
  const agg = aggregate(table, table.rows, "Region", ["Revenue"], "sum");
  assert.deepEqual(agg.labels, ["EU", "US", "APAC"]);
  assert.deepEqual(agg.series[0]!.values, [270, 1380, 90]);
  assert.deepEqual(aggregate(table, table.rows, "Month", [], "count").series[0]!.values, [2, 2, 1]);
  assert.match(tableCsv(table.columns, table.rows.slice(0, 1)), /^Month,Region,Revenue,Units\n2024-01,EU,120,5$/);
});

// ------------------------------------------------------------ the rulebook --

await test("the rulebook takes a calm panel of real atoms bound to what a surface declares", () => {
  const c = withSurfaces();
  const out = checkTree({ atom: "group", props: { label: "Light" }, children: [
    { atom: "slider", bind: "@image.exposure", props: { label: "Exposure", min: -99 } },
    { atom: "toggle", bind: "@img1.compare" },
    { atom: "segmented", bind: "mood", props: { options: ["Calm", { value: "wild", label: "Wild", color: "#ff0000" }] } },
  ] }, contextOf(c));
  assert.deepEqual(out.errors, []);
  assert.equal(out.tree!.children![0]!.bind, "@img1.exposure", "@image resolved to the photo");
  assert.equal(out.controls, 3);
});

await test("the rulebook refuses what is outside it, and says why", () => {
  const c = withSurfaces();
  const ctx = contextOf(c);
  assert.match(checkTree({ atom: "wobble" }, ctx).errors.join(), /"wobble" is not an atom/);
  assert.match(checkTree({ atom: "slider", bind: "@img1.sparkle" }, ctx).errors.join(), /no parameter "sparkle". It has: exposure/);
  assert.match(checkTree({ atom: "toggle", bind: "@img1.exposure" }, ctx).errors.join(), /is number, and this atom holds bool/);
  assert.match(checkTree({ atom: "slider" }, ctx).errors.join(), /needs a bind/);
  assert.match(checkTree({ atom: "slider", bind: "9lives" }, ctx).errors.join(), /not a value name/);
  assert.match(checkTree({ atom: "chart", props: { x: "Nope", y: ["Revenue"] } }, ctx).errors.join(), /no column "Nope"/);
  assert.match(checkTree({ atom: "button", props: { action: "@img1.explode" } }, ctx).errors.join(), /not a surface's action/);
  const loud = { atom: "stack", children: Array.from({ length: 9 }, (_, i) => ({ atom: "slider", bind: `v${i}` })) };
  assert.match(checkTree(loud, ctx).errors.join(), /9 controls in view: a panel shows at most 8. Mark the rarer ones "advanced"/);
  const calm = { atom: "stack", children: Array.from({ length: 9 }, (_, i) => ({ atom: "slider", bind: `v${i}`, ...(i > 5 ? { advanced: true } : {}) })) };
  assert.deepEqual(checkTree(calm, ctx).errors, [], "the rest behind More is fine");
  let deep: unknown = { atom: "label", props: { text: "x" } };
  for (let i = 0; i < 6; i++) deep = { atom: "stack", children: [deep] };
  assert.match(checkTree(deep, ctx).errors.join(), /nested deeper than 5/);
});

await test("a panel's shape is its fingerprint: other words and values, same shape; another bind, another shape", () => {
  const a: Node = { atom: "stack", children: [{ atom: "slider", bind: "@img1.exposure", props: { label: "Exposure" } }] };
  const b: Node = { atom: "stack", children: [{ atom: "slider", bind: "@img7.exposure", props: { label: "Brightness" } }] };
  const c2: Node = { atom: "stack", children: [{ atom: "slider", bind: "@img1.contrast", props: { label: "Exposure" } }] };
  assert.equal(fingerprint(a), fingerprint(b));
  assert.notEqual(fingerprint(a), fingerprint(c2));
  assert.equal(generalize(a, { img1: "image" }).children![0]!.bind, "@image.exposure");
  assert.equal(treeWords(a), 'stack[slider "Exposure" =@img1.exposure]');
});

// ------------------------------------------------------------- the library --

await test("the library has twenty pieces per domain plus native Flowchart (Music, 3D, Video and Games have only what their engines can do, and no Documents panels (a document is Pages, decision 2) or Design panels: MD-10); every recipe passes the rulebook", () => {
  for (const d of DOMAINS) assert.equal(BUILTINS.filter((r) => r.domain === d).length, d === "general" ? 21 : d === "music" ? 13 : d === "3d" ? 12 : d === "video" ? 9 : d === "game" ? 10 : d === "document" || d === "design" ? 0 : 20, d);
  // No built-in panel has a control nothing acts on (wiring.ts).
  assert.deepEqual(BUILTINS.filter((r) => !treeLive(r.tree)).map((r) => r.id), []);
  assert.equal(new Set(BUILTINS.map((r) => r.id)).size, BUILTINS.length, "ids are unique");
  const c = withSurfaces();
  for (const r of BUILTINS) {
    const made = instantiate(r, contextOf(c));
    assert.ok(!("error" in made), `${r.id}: ${"error" in made ? made.error : ""}`);
    assert.ok(checkTree(r.tree, { ...contextOf(c), lenient: true }).controls <= 8, `${r.id} is calm`);
  }
});

await test("data recipes take the table's own columns; one that needs what the table lacks says so", () => {
  const c = withSurfaces();
  const bar = instantiate(find("data.bar")!, contextOf(c));
  assert.ok(!("error" in bar));
  if (!("error" in bar)) assert.deepEqual([bar.tree.children![0]!.props!.x, bar.tree.children![0]!.props!.y], ["Region", ["Revenue"]]);
  const words = tableFrom([["A", "B"], ["x", "y"]])!;
  const plain = newCanvas();
  plain.surfaces.push({ id: "d", kind: "data", title: "W", x: 0, y: 0, w: 400, h: 300, name: "w.csv", params: surfaceParams("data", words), table: words });
  const scatter = instantiate(find("data.scatter")!, contextOf(plain));
  assert.ok("error" in scatter && /numeric column/.test(scatter.error));
});

await test("searching the library finds by name and tags, best first", () => {
  assert.equal(searchLibrary(BUILTINS, "crop")[0]!.id, "photo.crop");
  assert.ok(searchLibrary(BUILTINS, "drum beat").some((r) => r.id === "music.drums"));
  assert.ok(searchLibrary(BUILTINS, "slippery").some((r) => r.id === "game.physics"));
  assert.ok(searchLibrary(BUILTINS, "chart", "data").every((r) => r.domain === "data"));
});

// -------------------------------------------------------------- the canvas --

await test("a surface arrives alone, the focus, never on top of anything (S-A1: its controls are in its menu)", () => {
  const c = newCanvas();
  const made = addSurfaceTo(c, { kind: "image", name: "sunset.jpg", artifact: "file_0000000000000000", px: { w: 1600, h: 1000 } });
  assert.ok(!("error" in made));
  if ("error" in made) return;
  assert.equal(made.surface.h, 320, "as tall as the picture's shape");
  assert.equal(c.panels.length, 0, "no panels, no offers");
  assert.equal(c.focus, made.surface.id);
  const t = addSurfaceTo(c, { kind: "data", name: "sales.csv", table });
  assert.ok(!("error" in t));
  if ("error" in t) return;
  const [a, b] = [made.surface, t.surface];
  assert.ok(!(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y), "the second is beside the first, not over it");
  assert.equal(c.panels.length, 0);
});

await test("moving to other work changes only the focus: no panel dims or is put away (S-X6)", () => {
  const c = withSurfaces();
  c.focus = "img1";
  const light = placeRecipe(c, find("photo.light")!, { near: "img1", why: "x", by: "agent" });
  assert.ok(!("error" in light));
  if ("error" in light) return;
  refocus(c, "dat1");
  assert.equal(c.focus, "dat1");
  refocus(c, null);
  assert.equal(c.focus, null);
  assert.equal(c.panels.find((p) => p.id === light.id)!.state, "live", "it stays as it was");
  assert.ok(!c.gone.some((p) => p.id === light.id));
});

await test("values are checked against what they are, and clamped to a parameter's range", () => {
  const c = withSurfaces();
  assert.equal(valueProblem(c, "@img1.exposure", "bright"), "@img1.exposure is number");
  assert.match(valueProblem(c, "@img1.look", "sepia")!, /one of none, warm/);
  assert.equal(valueProblem(c, "@img1.exposure", 1), null);
  setValue(c, "@img1.exposure", 9);
  assert.equal(valueAt(c, "@img1.exposure"), 3);
  setValue(c, "budget", 1200);
  assert.equal(valueAt(c, "budget"), 1200);
  placeRecipe(c, find("general.budget")!, { why: "x", by: "agent" });
  assert.match(valueProblem(c, "budget", "lots")!, /holds number/);
});

await test("the canvas reads back repaired: broken panels dropped, numbers snapped, unknown surfaces refused", () => {
  const c = withSurfaces();
  const p = placeRecipe(c, find("photo.light")!, { why: "x", by: "agent" });
  assert.ok(!("error" in p));
  const raw = JSON.parse(JSON.stringify(c));
  raw.panels.push({ id: "bad", tree: { atom: "wobble" } }, { id: "p" + "x", tree: { atom: "label", props: { text: "hi" } }, x: 13, y: 7, w: 5 });
  raw.surfaces.push({ id: "z", kind: "video" });
  const back = normalizeCanvas(raw)!;
  assert.equal(back.surfaces.length, c.surfaces.length, "every real surface kept, the unknown kind refused");
  assert.ok(!back.panels.some((x) => x.id === "bad"));
  const label = back.panels.find((x) => x.id === "px")!;
  assert.deepEqual([label.x, label.y, label.w], [16, 0, 176]);
  assert.match(describeCanvas(back), /surface img1: image "Photo"/);
});

await test("placement finds free room beside the anchor, and falls back to the middle of the view", () => {
  const c = withSurfaces();
  const a = placeFor(c, 288, 200, "img1");
  assert.equal(a.x, 512 + 32);
  c.panels.push({ id: "blk", title: "", tree: { atom: "stack", children: [] }, x: a.x, y: a.y, w: 288, h: 320, state: "live", context: "img1", why: "", by: "agent", at: 0 });
  const b = placeFor(c, 288, 200, "img1");
  assert.notDeepEqual(b, a);
  const empty = newCanvas();
  assert.deepEqual(placeFor(empty, 200, 100, null, "right", { x: 0, y: 0, w: 1000, h: 600 }), { x: 400, y: 144 });
});

// ------------------------------------------------------------ local rules --

// ------------------------------------------------------------ the profile --

await test("Panacea learns: controls come out from behind More, waved panels go quiet, density follows skill", () => {
  const p = profileLib.newProfile();
  assert.equal(profileLib.revealed(p, "@img9.clarity"), false);
  for (let i = 0; i < 3; i++) profileLib.noteUse(p, profileLib.usageKey("@img1.clarity"));
  assert.equal(profileLib.revealed(p, "@img9.clarity"), true, "learned by name, on any photo");
  profileLib.noteDismiss(p, "photo.looks");
  assert.equal(profileLib.quieted(p, "photo.looks"), false);
  profileLib.noteDismiss(p, "photo.looks");
  assert.equal(profileLib.quieted(p, "photo.looks"), true);
  assert.equal(profileLib.densityOf(p), "calm");
  for (const a of ["whites", "blacks", "clarity", "fade", "vignette", "grain", "zoom"]) for (let i = 0; i < 3; i++) profileLib.noteUse(p, `param:${a}`);
  assert.equal(profileLib.densityOf(p), "dense");
  for (let i = 0; i < 3; i++) profileLib.noteSide(p, "below");
  assert.equal(profileLib.preferredSide(p), "below");
  assert.equal(profileLib.sideOf({ x: 600, y: 0, w: 100 }, { x: 0, y: 0, w: 500, h: 300 }), "right");
  assert.match(profileLib.profileWords(p)!, /has waved away photo.looks/);
  assert.deepEqual(profileLib.normalizeProfile({ uses: { a: -1, b: 2, c: "x" } }).uses, { b: 2 });
});

// --------------------------------------------------------------- the tools --

const S = "panaceatest";
const run = (name: string, args: Record<string, unknown>) => panacea.runPanaceaTool(S, name, args, { cwd: dir });
const art = path.join(dir, "sales.csv");
fs.writeFileSync(art, CSV);

const app = express();
const sent: Array<Record<string, unknown>> = [];
panacea.panaceaRoutes(app, { exists: (id) => id === S || id === "panaceainc" || id === "panaceaproj", incognito: (id) => id === "panaceainc", off: () => false, push: (_id, m) => { sent.push(m); } });
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const call = async (method: string, url: string, body?: unknown, raw?: Buffer, type = "application/json"): Promise<{ status: number; body: any }> => {
  const res = await fetch(base + url, { method, headers: { "content-type": raw ? type : "application/json" }, body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};

await test("the tools are a family of their own, read-only where they only look, and switch off with the window", () => {
  assert.deepEqual(panaceaSPECS.map((s) => s.name), ["panacea_open", "panacea_look", "panacea_surface", "panacea_place", "panacea_set", "panacea_arrange", "panacea_bespoke", "panacea_board", "panacea_animate", "panacea_export"]);
  assert.ok(loadedFamilies({ events: [], said: "open the panacea canvas", hasPdf: false, lazy: true }).has("panacea"));
  assert.equal(looksOnly("panacea_look", {}), true);
  assert.equal(looksOnly("panacea_open", {}), true);
  assert.equal(looksOnly("panacea_open", { new: "x" }), false);
  assert.equal(looksOnly("panacea_place", {}), false);
  assert.equal(windowOff("panacea_look", { ...toolSettings(), panacea: { enabled: false } }), true);
  assert.equal(windowOff("panacea_look"), false);
  assert.equal(manualId("panacea_place"), "panacea");
  assert.match(manualText("panacea"), /panacea_bespoke/);
});

await test("opening it from a tool opens the window, and shows the library's index", async () => {
  const out = await run("panacea_open", {});
  assert.ok(out.ok);
  assert.equal(panacea.panaceaState(S).open, true);
  assert.match(out.summary, /general.budget/);
});

await test("panacea_surface adds a table from a file, alone, and says its controls are in its menu", async () => {
  const out = await run("panacea_surface", { file: art });
  assert.ok(out.ok, out.summary);
  assert.match(out.summary, /Added data surface dat\w+ \(5 rows; Month date, Region text, Revenue number, Units number\)/);
  assert.match(out.summary, /Nothing was placed beside it: its controls are in its right-click menu/);
  const bad = await run("panacea_surface", { csv: "just words" });
  assert.equal(bad.ok, false);
});

await test("an offer is one Add button in the chat: nothing lands until the person presses it (S-A4)", async () => {
  const asked: { title: string; options: { label: string }[] }[] = [];
  const offer = (choice: string) => panacea.runPanaceaTool(S, "panacea_place", { recipe: "general.focus", why: "A focus session for the talk.", offer: true },
    { cwd: dir, ask: async (q) => { asked.push(q); return { cancelled: false, choices: [choice], text: "", who: "user" }; } });
  const before = (await run("panacea_look", {})).summary;
  const no = await offer("Not now");
  assert.equal(no.ok, true);
  assert.match(no.summary, /did not add/);
  assert.equal((await run("panacea_look", {})).summary, before, "nothing reached the canvas");
  assert.deepEqual(asked[0]!.options.map((o) => o.label), ["Add", "Not now"]);
  assert.match(asked[0]!.title, /^Add /);
  const yes = await offer("Add");
  assert.ok(yes.ok, yes.summary);
  assert.notEqual((await run("panacea_look", {})).summary, before, "pressed Add: it is placed");
  const noChat = await panacea.runPanaceaTool(S, "panacea_place", { recipe: "general.focus", why: "x", offer: true }, { cwd: dir });
  assert.equal(noChat.ok, false);
});

await test("panacea_place: a recipe, a composed tree (kept for the hand), a refusal with the reason, and a why is required", async () => {
  const noWhy = await run("panacea_place", { recipe: "general.budget" });
  assert.equal(noWhy.ok, false);
  assert.match(noWhy.summary, /Say `why`/);
  const offered = await run("panacea_place", { recipe: "general.budget", why: "It may help.", ghost: true });
  assert.equal(offered.ok, false, "nothing is offered on the canvas (S-A4)");
  assert.match(offered.summary, /offer it in the chat with `offer: true`/);
  const r = await run("panacea_place", { recipe: "general.budget", why: "To set the budget.", values: { budget: 900 } });
  assert.ok(r.ok, r.summary);
  const look = await run("panacea_look", {});
  assert.match(look.summary, /budget=900/);
  const composed = await run("panacea_place", { title: "Shoot", why: "Plan it.", tree: { atom: "stack", children: [{ atom: "segmented", bind: "shoot", props: { options: ["Dawn", "Dusk"] } }] } });
  assert.ok(composed.ok, composed.summary);
  const lib = await call("GET", "/api/panacea/library");
  assert.ok(!lib.body.recipes.some((x: { name: string }) => x.name === "Shoot"), "not in the library until the person uses it");
  const refused = await run("panacea_place", { title: "X", why: "y", tree: { atom: "slider", bind: "@nowhere.zoom" } });
  assert.equal(refused.ok, false);
  assert.match(refused.summary, /no surface "nowhere"/);
});

await test("panacea_set checks each value; panacea_arrange moves, puts away (not pinned ones), restores, groups and refocuses", async () => {
  const c = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  const dat = c.surfaces[0].id;
  const set = await run("panacea_set", { values: { [`@${dat}.filter.Region`]: ["EU"], budget: "lots" } });
  assert.ok(set.ok);
  assert.match(set.summary, /Not set: budget: budget is shown by a control that holds number/);
  // A typo of a control is refused with the control it was probably meant for; a key of the same family that is no control's near miss is kept.
  const typo = await run("panacea_set", { values: { "music.bpmm": 100 } });
  assert.equal(typo.ok, false);
  assert.match(typo.summary, /Did you mean music\.bpm\?/);
  assert.ok((await run("panacea_set", { values: { "game.level": "a long hall" } })).ok, "a mark of the person's own in an app's family is the canvas's");
  const ids: string[] = c.panels.filter((p: { state: string }) => p.state === "live").map((p: { id: string }) => p.id);
  const moved = await run("panacea_arrange", { move: [{ id: ids[0], x: 1000, y: 1000 }], group: ids.slice(0, 2), remove: [ids[1]] });
  assert.ok(moved.ok, moved.summary);
  const after = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  const first = after.panels.find((p: { id: string }) => p.id === ids[0]);
  assert.deepEqual([first.x, first.y], [1008, 1008], "snapped to the grid");
  assert.ok(first.group && after.panels.find((p: { id: string }) => p.id === ids[0]).group === first.group);
  assert.ok(after.gone.some((p: { id: string }) => p.id === ids[1]));
  const back = await run("panacea_arrange", { restore: [ids[1]] });
  assert.match(back.summary, /brought back/);
  const unknown = await run("panacea_arrange", { remove: ["nope"] });
  assert.equal(unknown.ok, false);
});

await test("panacea_place assembles nested library parts through the real placement, learning and authority path", async () => {
  const before = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  const placed = await run("panacea_place", {
    title: "Reusable inspector", why: "The pieces you chose, together.",
    parts: { atom: "group", props: { label: "My controls" }, children: [
      { recipe: "general.budget" },
      { atom: "row", children: [{ recipe: "general.budget" }, { recipe: "general.notes", advanced: true }] },
    ] },
    values: { notes: "The agent must not write this." },
  });
  assert.ok(placed.ok, placed.summary);
  assert.match(placed.summary, /Values not set: notes: the words .*person's to write/);
  const after = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  const panel = after.panels.find((p: { title: string }) => p.title === "Reusable inspector");
  assert.ok(panel && panel.recipe, "the assembly is learned by the existing composed-recipe path");
  assert.equal(panel.tree.atom, "group");
  assert.equal(panel.tree.children[1].atom, "row");
  assert.equal(panel.tree.children[1].children[1].advanced, true);
  assert.equal(panel.tree.children[0].children[0].bind, panel.tree.children[1].children[0].children[0].bind, "repeated references reuse the same bind");
  assert.equal(panel.writes, undefined);
  assert.notEqual(after.values.notes, "The agent must not write this.");
  for (const old of before.panels) {
    const current = after.panels.find((p: { id: string }) => p.id === old.id);
    assert.deepEqual([current.x, current.y, current.pinned, current.touched], [old.x, old.y, old.pinned, old.touched]);
  }
  assert.equal((await run("panacea_set", { values: { notes: "Still forbidden." } })).ok, false);
  assert.ok((await run("panacea_arrange", { writes: { [panel.id]: "agent" } })).ok);
  assert.ok((await run("panacea_set", { values: { notes: "Explicitly allowed." } })).ok);
  assert.ok((await run("panacea_arrange", { writes: { [panel.id]: "person" } })).ok);
  const learnedRef = await run("panacea_place", { title: "Learned pieces", why: "Reuse my own library entry.", parts: { recipe: panel.recipe } });
  assert.ok(learnedRef.ok, learnedRef.summary);
  const data = after.surfaces.find((s: { kind: string }) => s.kind === "data");
  const native = await run("panacea_place", {
    title: "Native rows", near: data.id, why: "A reusable filter and its rows.",
    parts: { atom: "row", children: [{ recipe: "data.filter-category" }, { recipe: "data.table" }] },
  });
  assert.ok(native.ok, native.summary);
  assert.match(native.summary, new RegExp(`=@${data.id}\\.filter\\.Region`), "recipe placeholders resolve beside the requested native surface");

  const snapshot = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  const cycle: { atom: string; children: unknown[] } = { atom: "stack", children: [] };
  cycle.children.push(cycle);
  const shared = { recipe: "general.notes" };
  const reused = await run("panacea_place", { title: "Reused reference", why: "Shared pieces are not cycles.", parts: { atom: "row", children: [shared, shared] } });
  assert.ok(reused.ok, reused.summary);
  for (const [parts, pattern] of [
    [{ recipe: "missing.recipe" }, /Unknown recipe/],
    [cycle, /cyclic recipe parts/],
    [{ atom: "stack", children: Array.from({ length: 33 }, () => ({ recipe: "general.notes" })) }, /at most 32 children/],
    [{ atom: "stack", children: [{ recipe: "general.budget" }, { recipe: "general.budget" }, { recipe: "general.budget" }] }, /at most 8/],
    [{ atom: "group", props: { onclick: "not executable" }, children: [{ recipe: "general.notes" }] }, /no prop "onclick"/],
    [{ recipe: "general.notes", children: [{ recipe: "general.budget" }] }, /unknown field "children"/],
  ] as Array<[unknown, RegExp]>) {
    const refused = await run("panacea_place", { title: "Refused", why: "Invalid composition.", parts });
    assert.equal(refused.ok, false);
    assert.match(refused.summary, pattern);
  }
  const mixed = await run("panacea_place", { title: "Mixed", why: "Invalid sources.", recipe: "general.notes", parts: { recipe: "general.notes" } });
  assert.equal(mixed.ok, false);
  assert.match(mixed.summary, /exactly one/);
  const back = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  assert.equal(back.panels.length, snapshot.panels.length + 1, "only the valid repeated-reference panel changed the canvas");
  assert.ok(!back.panels.some((p: { title: string }) => p.title === "Refused" || p.title === "Mixed"));
});

await test("a panel's words are the person's: set and place refuse them until it says Autora writes, and the person can take it back", async () => {
  const map = { atom: "row", children: ["who", "what", "where", "when"].map((k) => ({ atom: "list", bind: `map.${k}`, props: { label: k } })) };
  const placed = await run("panacea_place", { title: "Story map", why: "To gather who, what, where and when.", tree: map, values: { "map.who": ["Mara"] } });
  assert.ok(placed.ok, placed.summary);
  assert.match(placed.summary, /Values not set: map\.who: the words in "Story map" \(\w+\) are the person's to write/);
  const id = /panel (\w+) "Story map"/.exec(placed.summary)![1]!;
  const refused = await run("panacea_set", { values: { "map.what": ["A heist"] } });
  assert.equal(refused.ok, false);
  assert.match(refused.summary, /person's to write.*panacea_arrange writes/);
  assert.match((await run("panacea_look", {})).summary, /"Story map".*its words are the person's/);
  assert.ok((await run("panacea_set", { values: { budget: 800 } })).ok, "other values are still the agent's to set");

  const let_ = await run("panacea_arrange", { writes: { [id]: "agent" } });
  assert.ok(let_.ok, let_.summary);
  assert.ok((await run("panacea_set", { values: { "map.what": ["A heist"] } })).ok);
  assert.match((await run("panacea_look", {})).summary, /"Story map".*you may write in it/);
  assert.ok((await run("panacea_arrange", { writes: { [id]: "person" } })).ok);
  assert.equal((await run("panacea_set", { values: { "map.when": ["1920"] } })).ok, false, "given back, refused again");

  const todo = await run("panacea_place", { recipe: "general.todo", why: "The packing list you asked for.", writes: "agent", values: { todo: ["Passport"] } });
  assert.ok(todo.ok && !/Values not set/.test(todo.summary), todo.summary);
  assert.equal((await run("panacea_arrange", { writes: { [id]: "maybe" } })).ok, false);
  const doc = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  assert.equal(doc.panels.find((p: { title: string }) => p.title === "To do").writes, "agent", "kept on the canvas");
});

await test("a person's save is refused when the agent changed the canvas since; a fresh one is taken", async () => {
  const got = (await call("GET", `/api/panacea/${S}/doc`)).body;
  await run("panacea_set", { values: { budget: 1000 } });
  const stale = await call("PUT", `/api/panacea/${S}/doc`, { doc: got.doc, rev: got.rev });
  assert.equal(stale.status, 409);
  const fresh = (await call("GET", `/api/panacea/${S}/doc`)).body;
  fresh.doc.name = "Renamed";
  assert.equal((await call("PUT", `/api/panacea/${S}/doc`, { doc: fresh.doc, rev: fresh.rev })).status, 200);
  assert.equal(panacea.panaceaState(S).name, "Renamed");
  assert.equal((await call("PUT", `/api/panacea/${S}/doc`, { doc: { nope: 1 }, rev: Date.now() * 2 })).status, 400);
});

await test("a composed panel joins the library when the person uses it, deduped by shape; a builtin's use is counted", async () => {
  const doc = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  const shoot = doc.panels.find((p: { title: string }) => p.title === "Shoot");
  const used = await call("POST", `/api/panacea/${S}/use`, { panel: shoot });
  assert.match(used.body.recipe, /^made\./);
  const again = await call("POST", `/api/panacea/${S}/use`, { panel: { ...shoot, id: "other", title: "Shoot two" } });
  assert.equal(again.body.recipe, used.body.recipe, "same shape, same recipe");
  const lib = (await call("GET", "/api/panacea/library")).body.recipes;
  const made = lib.find((r: { id: string }) => r.id === used.body.recipe);
  assert.equal(made.uses, 2);
  const budget = doc.panels.find((p: { recipe: string }) => p.recipe === "general.budget");
  assert.equal((await call("POST", `/api/panacea/${S}/use`, { panel: budget })).body.recipe, "general.budget");
  assert.equal((await call("GET", "/api/panacea/profile")).body.profile.uses["recipe:general.budget"], 1);
  assert.equal((await call("PATCH", `/api/panacea/library/${used.body.recipe}`, { name: "Shoot plan" })).body.recipe.name, "Shoot plan");
  assert.equal((await call("DELETE", "/api/panacea/library/photo.light")).status, 404, "the built-ins stay");
});

await test("activity is told to the next turn and teaches the profile; nothing comes back to put on the canvas (S-A1)", async () => {
  const doc = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  const dat = doc.surfaces[0].id;
  await run("panacea_set", { values: { [`@${dat}.filter.Region`]: ["US"] } });
  const offered = await call("POST", `/api/panacea/${S}/activity`, { text: "set Region", bind: `@${dat}.filter.Region`, value: ["US"] });
  assert.equal(offered.body.offer, undefined);
  await call("POST", `/api/panacea/${S}/activity`, { kind: "dismiss", recipe: "data.top", text: "waved away Top rows" });
  assert.equal((await call("GET", "/api/panacea/profile")).body.profile.dismissed["data.top"], 1);
  assert.match(panacea.panaceaTurnNote(S)!, /What the person did on it lately: .*waved away Top rows/);
  assert.match(panacea.panaceaTurnNote(S)!, /The Panacea window is open/);
});

await test("bespoke pieces: drafted dashed, revised, kept into the library; refused when not a page", async () => {
  const bad = await run("panacea_bespoke", { action: "draft", title: "Wheel", why: "Brand wheel.", html: "" });
  assert.equal(bad.ok, false);
  const d = await run("panacea_bespoke", { action: "draft", title: "Wheel", why: "Their brand colours on a wheel.", html: "<div id=w></div><script>parent.postMessage({type:'panacea:set',key:'hue',value:'#ff0000'},'*')</script>", binds: ["hue"], height: 200 });
  assert.ok(d.ok, d.summary);
  const doc = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  const draft = doc.panels.find((p: { state: string }) => p.state === "draft");
  assert.equal(draft.tree.atom, "bespoke");
  assert.ok((await run("panacea_bespoke", { action: "revise", id: draft.id, height: 260 })).ok);
  const kept = await run("panacea_bespoke", { action: "keep", id: draft.id });
  assert.match(kept.summary, /in the library as bespoke\./);
  const lib = (await call("GET", "/api/panacea/library")).body.recipes;
  assert.ok(lib.some((r: { origin: string; name: string }) => r.origin === "bespoke" && r.name === "Wheel"));
});

await test("export: a table's filtered rows as CSV in the project; a dropped file is read and kept", async () => {
  const doc = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  const out = await run("panacea_export", { surface: doc.surfaces[0].id });
  assert.ok(out.ok, out.summary);
  assert.match(out.summary, /\(2 rows, as filtered\)/);
  const imp = await call("POST", `/api/panacea/${S}/import?name=more.csv`, undefined, Buffer.from(CSV), "text/csv");
  assert.equal(imp.status, 200, JSON.stringify(imp.body));
  assert.equal(imp.body.kind, "data");
  assert.equal(imp.body.table.rows.length, 5);
  const img = await call("POST", `/api/panacea/${S}/import?name=p.png`, undefined, pngFixture(640, 480), "image/png");
  assert.equal(img.status, 200, JSON.stringify(img.body));
  assert.equal(img.body.kind, "image");
  assert.ok(img.body.artifact);
  assert.equal(img.body.name, "p.png");
  assert.deepEqual(img.body.px, { w: 640, h: 480 });
  assert.equal((await call("POST", `/api/panacea/${S}/import?name=x.exe`, undefined, Buffer.from("MZ"), "application/octet-stream")).status, 415);
  const csv = await call("POST", `/api/panacea/${S}/deliver?name=rows`, undefined, Buffer.from("a,b\n1,2\n"), "text/csv");
  assert.equal(csv.body.name, "rows.csv");
});

await test("every chat's canvas is open from its start, and an empty one adds no note to a turn (S-C1, CV-9)", async () => {
  assert.equal((await call("POST", "/api/panacea/panaceaproj/open")).status, 200);
  assert.equal(panacea.panaceaState("panaceaproj").open, true);
  assert.equal(panacea.panaceaTurnNote("panaceaproj"), null, "an empty canvas costs a turn nothing");
});

await test("an incognito chat has no canvas; a chat closed lets go of its canvas", async () => {
  assert.equal((await call("POST", "/api/panacea/panaceainc/open")).status, 409);
  panacea.dropPanacea(S);
  assert.equal(fs.existsSync(path.join(dir, `panacea-${S}.json`)), false);
});

await test("a workbook's dates come into a canvas table as dates, its other numbers as they are", async () => {
  const { zipSync, strToU8 } = await import("fflate");
  const xlsx = Buffer.from(zipSync({
    "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="A" sheetId="1"/></sheets></workbook>'),
    "xl/styles.xml": strToU8('<styleSheet><numFmts><numFmt numFmtId="164" formatCode="d mmm yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="3"/></cellXfs></styleSheet>'),
    "xl/worksheets/sheet1.xml": strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Day</t></is></c><c r="B1" t="inlineStr"><is><t>Boats</t></is></c></row>'
      + '<row r="2"><c r="A2" s="1"><v>46143</v></c><c r="B2" s="2"><v>1234.5</v></c></row></sheetData></worksheet>'),
  }));
  const rows = panacea.readTable("s.xlsx", xlsx)!.rows;
  assert.deepEqual(rows, [["1 May 2026", 1234.5]]);
});

await test("an xlsx's first sheet reads as a table", async () => {
  const { zipSync, strToU8 } = await import("fflate");
  const xlsx = Buffer.from(zipSync({
    "xl/sharedStrings.xml": strToU8('<sst><si><t>Name</t></si><si><t>Score</t></si><si><t>Ada</t></si></sst>'),
    "xl/worksheets/sheet1.xml": strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>9.5</v></c></row></sheetData></worksheet>'),
  }));
  const t = panacea.readTable("s.xlsx", xlsx)!;
  assert.deepEqual(t.columns, [{ name: "Name", type: "text" }, { name: "Score", type: "number" }]);
  assert.deepEqual(t.rows, [["Ada", 9.5]]);
});

// ---------------------------------------------------------------- documents --
/* The canvas's own documents are retired (docs/PANACEA-SPEC.md, S-D2): documents are Pages documents. The agent's
   panacea_surface document is made in Pages by the tool dispatcher (server/tools.ts); the canvas itself refuses one. */

await test("the canvas makes no document of its own: it points to Pages", async () => {
  panacea.dropPanacea(S);
  const out = await run("panacea_surface", { document: "# Minutes\n\nWe met." });
  assert.equal(out.ok, false);
  assert.match(out.summary, /Pages documents/);
  assert.match(out.summary, /office_create/);
  assert.equal(((await call("GET", `/api/panacea/${S}/doc`)).body.doc.surfaces as unknown[]).length, 0);
});

await test("a canvas saved with an old document keeps it in Artifacts as Markdown and takes it off the canvas", async () => {
  const saved = newCanvas("Old");
  saved.surfaces.push({ id: "doc1", kind: "doc", title: "Minutes", x: 0, y: 0, w: 480, h: 600, name: "Minutes.md", params: {}, doc: { json: { type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Minutes" }] }, { type: "paragraph", content: [{ type: "text", text: "We met " }, { type: "text", text: "today", marks: [{ type: "strong" }] }, { type: "text", text: "." }] }] }, mode: "guide" } } as unknown as Surface);
  const put = await call("PUT", `/api/panacea/${S}/doc`, { doc: saved, base: (await call("GET", `/api/panacea/${S}/doc`)).body.rev });
  assert.ok(put.status === 200 || put.status === 204, `saved: ${put.status} ${JSON.stringify(put.body)}`);
  const after = (await call("GET", `/api/panacea/${S}/doc`)).body.doc;
  assert.equal((after.surfaces as Array<{ kind: string }>).filter((x) => x.kind === "doc").length, 0, "the document is off the canvas");
  const { listArtifacts, readArtifact } = await import("../server/artifacts");
  const kept = listArtifacts().find((x) => x.name === "Minutes.md");
  assert.ok(kept, "kept in Artifacts as Markdown");
  assert.match(readArtifact(kept!.id)!.toString("utf8"), /# Minutes[\s\S]*We met \*\*today\*\*/);
});

// --------------------------------------------------------------- wiring --

await test("no panel is offered whose controls change nothing: the library, the agent and an old panel all say so", async () => {
  const { unwiredBinds } = await import("../src/lib/panacea/wiring");
  // Everything the picker and the agent are offered: every control acts on something.
  const offered = (await call("GET", "/api/panacea/library")).body.recipes as Array<{ id: string; tree: Node }>;
  assert.ok(offered.length > 40, "the library still offers plenty");
  for (const r of offered) assert.deepEqual(unwiredBinds(r.tree), [], `${r.id} offers a control nothing acts on`);
  // A panel tied to an app that nothing connects yet is refused, with why.
  const dead = BUILTINS.find((r) => !treeLive(r.tree));
  if (dead) {
    const refused = await run("panacea_place", { recipe: dead.id, why: "x" });
    assert.equal(refused.ok, false);
    assert.match(refused.summary, /not connected to its app yet/);
    // One already on a canvas (from before) is said to be so.
    const c = newCanvas();
    c.panels.push({ id: "pold", title: dead.name, tree: dead.tree, x: 0, y: 0, w: 288, h: 0, state: "live", context: "general", why: "x", by: "agent", at: 1 });
    assert.match(describeCanvas(c), /not connected to its app/);
  }
});

// ---------------------------------------------------------------- flows --

await test("a file records the app that made it, and a picture the person dropped in is no app's work", async () => {
  const flowsLib = await import("../src/lib/panacea/flows");
  const { saveArtifact, getArtifact, keepCopy } = await import("../server/artifacts");
  const made = saveArtifact({ origin: "agent", name: "robot.glb", data: Buffer.from("x"), session: "flowsession", app: "cad" });
  assert.equal(getArtifact(made.id)!.app, "cad");
  assert.equal(flowsLib.appOfArtifact(getArtifact(made.id)!), "cad");
  const kept = keepCopy({ session: "flowsession", title: "Song", fallback: "Song", ext: "song.json", data: Buffer.from("{}"), note: "kept", app: "studio" });
  assert.equal(getArtifact(kept.id)!.app, "studio");
  const dropped = saveArtifact({ origin: "user", name: "cover.png", data: Buffer.from("y"), session: "flowsession", note: "Dropped on Panacea" });
  assert.equal(getArtifact(dropped.id)!.app, undefined);
  assert.equal(flowsLib.appOfFile("cover.png"), "photo", "by its name it would have been Photo's");
  assert.equal(flowsLib.appOfArtifact(getArtifact(dropped.id)!), null, "but the person's own upload is not any app's work");
  assert.equal(flowsLib.appOfArtifact({ name: "old.glb", origin: "agent" }), "cad", "a file made before apps were recorded falls back to its name");
  assert.equal(flowsLib.appOfArtifact({ name: "x.png", origin: "agent", app: "nope" }), null, "an app the board does not have is none");
  const again = saveArtifact({ origin: "agent", name: "robot.glb", data: Buffer.from("z"), session: "flowsession", app: "cad" });
  assert.equal(again.id, made.id, "saving the same name again keeps the file, and its app");
  assert.equal(getArtifact(again.id)!.app, "cad");
});

await test("work going between apps: which app a file and a tool are, a flow kept once, and the canvas keeps them", async () => {
  const flowsLib = await import("../src/lib/panacea/flows");
  assert.equal(flowsLib.appOfFile("robot.glb"), "cad");
  assert.equal(flowsLib.appOfFile("hero.model.json"), "cad");
  assert.equal(flowsLib.appOfFile("theme.mid"), "studio");
  assert.equal(flowsLib.appOfFile("cover.png"), "photo");
  assert.equal(flowsLib.appOfFile("report.docx"), "pages");
  assert.equal(flowsLib.appOfFile("notes.txt"), null);
  assert.equal(flowsLib.appOfTool("game_add_object", {}), "game");
  assert.equal(flowsLib.appOfTool("office_edit", { file: "plan.xlsx" }), "sheets");
  assert.equal(flowsLib.appOfTool("terminal", {}), null);
  const one = flowsLib.addFlow([], { from: "cad", to: "game", what: "robot.glb", at: 1 });
  const again = flowsLib.addFlow(one, { from: "cad", to: "game", what: "robot.glb", at: 2 });
  assert.equal(again.length, 1, "the same file between the same apps is one flow");
  assert.equal(again[0]!.at, 2);
  const back = normalizeCanvas({ ...newCanvas(), flows: [...again, { from: "cad", to: "cad", what: "x", at: 0 }, { from: "nope", to: "game", what: "y", at: 0 }] })!;
  assert.deepEqual(back.flows, again, "a flow from an app to itself, or from no app, is dropped");
});

// ------------------------------------------------------------- projects --

await test("an older canvas's project plan and phases are not read: plans live in the chat's to-do list (S-X5)", () => {
  const old = normalizeCanvas({ ...newCanvas(), project: { title: "X", phases: [{ label: "A" }], phase: "a", approved: true },
    surfaces: [{ id: "img1", kind: "image", title: "Photo", x: 0, y: 0, w: 512, h: 320, name: "p.jpg", params: {}, phase: "a" }] })!;
  assert.equal((old as unknown as { project?: unknown }).project, undefined);
  assert.equal((old.surfaces[0] as unknown as { phase?: unknown }).phase, undefined);
  assert.doesNotMatch(describeCanvas(old), /Project "/);
});

server.close();
console.log(`\n${passed} passed`);
process.exit(0);
