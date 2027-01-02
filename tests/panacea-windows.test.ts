/**
 * App windows on the canvas (docs/archive/PANACEA-GAPS.md, G2): where each is, kept with the canvas, and laid out by the agent
 * as a person lays them out by hand. The pure layout (places, raising, maximising, tidying), the canvas keeping them,
 * and the agent's panacea_arrange on windows and surfaces.
 *
 *   npx tsx tests/panacea-windows.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autora-panacea-windows-"));

const win = await import("../src/lib/panacea/windows");
const { linkLine } = await import("../src/lib/panacea/linkLine");
const { newCanvas, normalizeCanvas, describeCanvas, fillRoom } = await import("../src/lib/panacea/canvas");
const panacea = await import("../server/panacea");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

await test("a second document is a window of its own: engine:pages~2, named Documents 2 (CV-16)", async () => {
  const { pieceKey, pieceMode, pieceSlot } = await import("../src/lib/workspace");
  assert.equal(pieceKey("pages", 2), "pages~2");
  assert.equal(pieceKey("pages", 1), "pages");
  assert.equal(pieceMode("pages~2"), "pages");
  assert.equal(pieceSlot("pages~2"), 2);
  assert.equal(pieceSlot("studio"), 1);
  assert.equal(win.windowNamed("Documents 2"), "engine:pages~2");
  assert.equal(win.windowNamed("pages~3"), "engine:pages~3");
  assert.equal(win.windowNamed("Music 2"), null, "only Documents has more than one");
  assert.equal(win.windowTitle("engine:pages~2"), "Documents 2");
  const kept = win.readWindows([{ id: "engine:pages", x: 0, y: 0, w: 800, h: 600 }, { id: "engine:pages~2", x: 900, y: 0, w: 800, h: 600 }, { id: "engine:studio~2", x: 0, y: 0, w: 800, h: 600 }]);
  assert.deepEqual(kept.map((w) => w.id), ["engine:pages", "engine:pages~2"], "a second Music window is not one");
  const list: Parameters<typeof win.placeWindow>[0] = [];
  assert.ok(win.placeWindow(list, "engine:pages~2", { x: 10, y: 20 }));
});

await test("a piece opens at the room there is for it: a document no wider than its page grows, a slide in its own shape", async () => {
  const { openingSize, USUAL } = await import("../src/lib/panacea/openingSize");
  assert.deepEqual(openingSize("sheets", null), USUAL, "nothing known of the screen: the usual size");
  assert.deepEqual(openingSize("sheets", { width: 900, height: 700 }), { w: 868, h: 668 }, "the room, less a margin");
  assert.deepEqual(openingSize("sheets", { width: 3000, height: 2000 }), { w: 1152, h: 840 }, "no larger than new pieces are laid out for");
  assert.equal(openingSize("pages", { width: 3000, height: 2000 }).w, 992, "a wider document would show the room beside its paper (S-W1)");
  assert.equal(openingSize("pages", { width: 900, height: 700 }).w, 868);
  assert.equal(openingSize("pdf", { width: 3000, height: 2000 }).w, 992, "nor a PDF, whose pages grow as far");
  assert.deepEqual(openingSize("game", { width: 700, height: 400 }), { w: 1056, h: 700 }, "never smaller than its panes can be worked in");
  const slide = openingSize("slides", { width: 1200, height: 1000 });
  assert.ok(Math.abs((slide.w - 166) / (slide.h - 56) - 16 / 9) < 0.01, `the slide itself is 16 by 9 in ${slide.w}x${slide.h}`);
});

await test("a window is named the way a person names it: its app, its title, or its id", () => {
  assert.equal(win.windowNamed("Music"), "engine:studio");
  assert.equal(win.windowNamed("studio"), "engine:studio");
  assert.equal(win.windowNamed("3D"), "engine:cad");
  assert.equal(win.windowNamed("engine:video"), "engine:video");
  assert.equal(win.windowNamed("Canvas"), null, "the canvas is not a window on itself");
  assert.equal(win.windowNamed("nothing"), null);
  assert.equal(win.windowTitle("engine:game"), "Games");
});

await test("a place is set, held to a size a window can be, and raised over the rest", () => {
  const wins: import("../src/lib/panacea/windows").WinBox[] = [];
  const a = win.placeWindow(wins, "engine:studio", { x: 10, y: 20, w: 900, h: 600 })!;
  const b = win.placeWindow(wins, "engine:cad", { x: 0, y: 0 })!;
  assert.deepEqual([a.x, a.y, a.w, a.h], [10, 20, 900, 600]);
  assert.equal(b.w, 1056, "a new window takes the usual size");
  assert.ok(b.z > a.z, "the newer is in front");
  assert.equal(win.placeWindow(wins, "engine:studio", { w: 5, h: 5 })!.w, win.WIN_MIN.w, "never smaller than an app can show itself");
  assert.equal(win.placeWindow(wins, "engine:panacea", { x: 1 }), null, "not a window");
  assert.equal(win.raise(wins, "engine:studio"), true);
  assert.ok(a.z > b.z);
  assert.equal(win.raise(wins, "engine:studio"), false, "already in front: nothing to write");
});

await test("a new window lands clear of every piece: beside the work while Autora frames it, in view once the camera is the person's", () => {
  const size = { w: 1056, h: 740 };
  const overlaps = (a: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }) =>
    a.x < b.x + b.w && a.x + size.w > b.x && a.y < b.y + b.h && a.y + size.h > b.y;
  assert.deepEqual(win.freePlace([], size, 0, null), { x: -1200, y: 0 }, "an empty canvas: the windows' first place");
  const work = [{ x: -1100, y: 0, w: 800, h: 500 }, { x: -260, y: 0, w: 320, h: 240 }];
  const placed = win.freePlace(work, size, 0, null);
  assert.ok(!work.some((b) => overlaps(placed, b)), "on nothing");
  assert.ok(Math.abs(placed.x - -1100) < 1300 && Math.abs(placed.y) < 1300, `beside the work, not far off: ${JSON.stringify(placed)}`);
  const panels = [{ x: 100, y: 100, w: 320, h: 240 }, { x: 500, y: 100, w: 320, h: 240 }];
  const view = { x: 0, y: 0, w: 1600, h: 1000 };
  const held = win.freePlace(panels, size, 0, view);
  assert.ok(!panels.some((b) => overlaps(held, b)), "on none of the person's panels");
  assert.ok(held.x >= view.x && held.y >= view.y && held.x < view.x + view.w && held.y < view.y + view.h, `in their view: ${JSON.stringify(held)}`);
  // One over the other, there is room for the lower one's handle (S-W2), which is outside its top edge.
  const wide = [{ x: 0, y: 0, w: 2400, h: 500 }];
  const stacked = win.freePlace(wide, size, 0, { x: 0, y: -100, w: 2400, h: 1500 });
  const between = stacked.y < 0 ? 0 - (stacked.y + size.h) : stacked.y - 500;
  assert.ok(between >= 54 || stacked.x + size.w <= 0 || stacked.x >= 2400, `${between} between them: ${JSON.stringify(stacked)}`);
});

await test("maximising names the piece that fills the room: its own place and size are not touched, and it is one at a time", () => {
  const c = newCanvas("Full");
  const wins = c.windows = [] as import("../src/lib/panacea/windows").WinBox[];
  win.placeWindow(wins, "engine:studio", { x: 100, y: 50, w: 700, h: 500 });
  win.placeWindow(wins, "engine:cad", { x: 900, y: 50, w: 640, h: 480 });
  fillRoom(c, "engine:studio");
  assert.equal(c.full, "engine:studio");
  assert.deepEqual([wins[0]!.x, wins[0]!.y, wins[0]!.w, wins[0]!.h], [100, 50, 700, 500]);
  assert.ok(wins[0]!.z > wins[1]!.z, "in front of the other");
  fillRoom(c, "engine:cad");
  assert.equal(c.full, "engine:cad");
  fillRoom(c, null);
  assert.equal("full" in c, false, "given back, there is nothing left of it to keep");
});

await test("tidy lays boxes in rows with a gap, none over another, and keeps their sizes and order", () => {
  const items = [
    { id: "a", x: 0, y: 0, w: 1056, h: 740 }, { id: "b", x: 200, y: 100, w: 1056, h: 740 }, { id: "c", x: 300, y: 150, w: 640, h: 480 },
    { id: "d", x: -1200, y: 920, w: 1056, h: 740 }, { id: "e", x: 20, y: 40, w: 280, h: 180 },
  ];
  const spots = win.tidy(items, { width: 2400 });
  assert.equal(spots.size, items.length);
  const placed = items.map((i) => ({ ...i, ...spots.get(i.id)! }));
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) assert.equal(overlap(placed[i]!, placed[j]!), false, `${placed[i]!.id} over ${placed[j]!.id}`);
  assert.ok(placed.every((p) => p.x + p.w <= Math.min(...items.map((i) => i.x), 0) + 2400 || p.x === Math.min(...placed.map((q) => q.x))), "a row ends before it is wider than asked");
  for (const a of placed) for (const b of placed) if (b.y >= a.y + a.h && b.x < a.x + a.w && b.x + b.w > a.x) assert.ok(b.y - (a.y + a.h) >= 54, `room for ${b.id}'s handle under ${a.id}`);
  assert.deepEqual(win.tidy([], {}).size, 0);
});

await test("the canvas keeps its windows and the room, and reads back only what is sound", () => {
  const c = newCanvas("Layout");
  c.windows = [{ id: "engine:studio", x: 10, y: 20, w: 900, h: 600, z: 2 }, { id: "engine:cad", x: -1200, y: 0, w: 640, h: 480, z: 1 }];
  c.full = "engine:studio";
  c.room = { w: 1200, h: 700 };
  const back = normalizeCanvas(JSON.parse(JSON.stringify(c)))!;
  assert.deepEqual(back.windows, c.windows);
  assert.equal(back.full, "engine:studio");
  assert.deepEqual(back.room, c.room);
  const bad = normalizeCanvas({ ...JSON.parse(JSON.stringify(c)), windows: [{ id: "engine:nope", x: 1, y: 1, w: 500, h: 400 }, { id: "engine:studio", x: "a", y: 3, w: 9e9, h: 10 }, { id: "engine:studio", x: 1, y: 1, w: 500, h: 400 }, "x"], room: { w: 5, h: 5 } })!;
  assert.equal(bad.windows!.length, 1, "an unknown window, a repeat and a non-window are dropped");
  assert.deepEqual([bad.windows![0]!.x, bad.windows![0]!.w, bad.windows![0]!.h], [0, 8000, 120], "and the numbers are held to what is possible");
  assert.equal(bad.room, undefined, "a room too small to be one is not kept");
  assert.equal(normalizeCanvas({ ...JSON.parse(JSON.stringify(c)), full: "engine:video" })!.full, undefined, "a piece that is not on the canvas fills nothing");
  assert.match(describeCanvas(c), /Windows \(front first\): Music 900x600 at 10,20 \(maximised\); 3D 640x480 at -1200,0\./);
});

await test("a canvas kept before 0.9.513 is read as it was meant: the maximised window has its own box back, and fills the room still", () => {
  const old = { ...JSON.parse(JSON.stringify(newCanvas("Old"))), windows: [
    { id: "engine:cad", x: 900, y: 0, w: 1168, h: 668, z: 1, was: { x: 900, y: 0, w: 640, h: 480 } },
    { id: "engine:studio", x: 10, y: 20, w: 1168, h: 668, z: 2, was: { x: 10, y: 20, w: 500, h: 400 } }] };
  const now = normalizeCanvas(old)!;
  assert.deepEqual(now.windows, [{ id: "engine:cad", x: 900, y: 0, w: 640, h: 480, z: 1 }, { id: "engine:studio", x: 10, y: 20, w: 500, h: 400, z: 2 }]);
  assert.equal(now.full, "engine:studio", "the one that was in front");
});

const express = (await import("express")).default;
const S = "winlayout1";
const app = express();
panacea.panaceaRoutes(app, { exists: (id) => id === S, incognito: () => false, off: () => false, push: () => undefined });
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const call = async (method: string, url: string, body?: unknown) => {
  const res = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};
const canvas = async () => (await call("GET", `/api/panacea/${S}/doc`)).body.doc as import("../src/lib/panacea/canvas").Canvas;
const hooks = {} as never;
const arrange = (args: Record<string, unknown>) => panacea.runPanaceaTool(S, "panacea_arrange", args, hooks);
const box = (c: import("../src/lib/panacea/canvas").Canvas, id: string) => c.windows!.find((w) => w.id === id)!;

await test("the page's layout is kept with the canvas (and a window with no place is refused, not guessed)", async () => {
  const c = newCanvas("Layout");
  c.windows = [{ id: "engine:studio", x: 0, y: 0, w: 800, h: 600, z: 1 }, { id: "engine:cad", x: -1200, y: 0, w: 640, h: 480, z: 2 }];
  c.room = { w: 1000, h: 700 };
  assert.equal((await call("PUT", `/api/panacea/${S}/doc`, { doc: c })).status, 200);
  assert.deepEqual((await canvas()).windows, c.windows, "what the page wrote is what a reload reads");
  const none = await arrange({ windows: [{ window: "Video", do: "front" }] });
  assert.equal(none.ok, false);
  assert.match(none.summary, /Video window is not open on this canvas yet/);
  assert.equal((await arrange({ windows: [{ window: "Toaster", x: 1, y: 1 }] })).ok, false);
  assert.equal((await arrange({ windows: [{ window: "Music", do: "sideways" }] })).ok, false);
});

await test("the agent moves and sizes a window, and it comes to the front", async () => {
  const out = await arrange({ windows: [{ window: "3D", x: 400, y: 100, w: 700, h: 500 }] });
  assert.ok(out.ok, out.summary);
  const c = await canvas();
  assert.deepEqual([box(c, "engine:cad").x, box(c, "engine:cad").y, box(c, "engine:cad").w, box(c, "engine:cad").h], [400, 96, 704, 496], "on the grid, as a person's drag lands");
  assert.deepEqual([box(c, "engine:studio").x, box(c, "engine:studio").w], [0, 800], "the other window is untouched");
  const front = await arrange({ windows: [{ window: "Music", do: "front" }] });
  assert.ok(front.ok, front.summary);
  assert.match(front.summary, /brought the Music window to the front/);
  const c2 = await canvas();
  assert.ok(box(c2, "engine:studio").z > box(c2, "engine:cad").z);
});

await test("the agent gives the room to a window, and gives it back; a size of its own, or a tidy canvas, takes it out of it", async () => {
  const before = box(await canvas(), "engine:studio");
  const max = await arrange({ windows: [{ window: "Music", do: "maximise" }] });
  assert.ok(max.ok, max.summary);
  assert.match(max.summary, /maximised the Music window/);
  const c = await canvas();
  assert.equal(c.full, "engine:studio");
  assert.deepEqual({ ...box(c, "engine:studio"), z: 0 }, { ...before, z: 0 }, "its own place and size are as they were: the page draws it as large as the room");
  const back = await arrange({ windows: [{ window: "Music", do: "restore" }] });
  assert.match(back.summary, /restored the Music window/);
  assert.equal((await canvas()).full, undefined);
  assert.match((await arrange({ windows: [{ window: "Music", do: "restore" }] })).summary, /was not maximised/);
  assert.equal((await arrange({ windows: [{ window: "Video", do: "maximise" }] })).ok, false, "a window that is not on the canvas is refused");
  await arrange({ windows: [{ window: "Music", do: "maximise" }] });
  await arrange({ windows: [{ window: "Music", w: 720, h: 512 }] });
  assert.equal((await canvas()).full, undefined, "sized by hand");
  await arrange({ windows: [{ window: "Music", w: before.w, h: before.h }] });
  await arrange({ windows: [{ window: "Music", do: "maximise" }] });
});

await test("the agent moves and sizes a surface, and tidies the lot into rows with none over another", async () => {
  const c = await canvas();
  const surface = await panacea.runPanaceaTool(S, "panacea_surface", { board: "Ideas" }, hooks);
  assert.ok(surface.ok, surface.summary);
  const id = (await canvas()).surfaces[0]!.id;
  const moved = await arrange({ surfaces: [{ id, x: 64, y: 32, w: 400, h: 300 }] });
  assert.ok(moved.ok, moved.summary);
  const s = (await canvas()).surfaces[0]!;
  assert.deepEqual([s.x, s.y, s.w, s.h], [64, 32, 400, 304]);
  assert.equal((await arrange({ surfaces: [{ id: "nope", x: 1 }] })).ok, false);
  const tidy = await arrange({ tidy: "all" });
  assert.ok(tidy.ok, tidy.summary);
  const t = await canvas();
  const items = [...t.windows!.map((w) => ({ id: w.id, x: w.x, y: w.y, w: w.w, h: w.h })), ...t.surfaces.map((x) => ({ id: x.id, x: x.x, y: x.y, w: x.w, h: x.h }))];
  assert.equal(items.length, 3);
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) assert.equal(overlap(items[i]!, items[j]!), false, `${items[i]!.id} over ${items[j]!.id}`);
  assert.equal(t.full, undefined, "a tidied canvas is seen whole: nothing fills the room");
  assert.equal((await arrange({ tidy: "windows" })).ok, true);
  void c;
});

await test("what the agent reads says where the windows are", async () => {
  const look = await panacea.runPanaceaTool(S, "panacea_look", {}, hooks);
  assert.match(look.summary, /Windows \(front first\): /);
  assert.match(look.summary, /Music \d+x\d+ at -?\d+,-?\d+/);
});

await test("a link's line runs between the middles of the two sides that face each other (S-L1)", () => {
  const a = { x: 0, y: 0, w: 400, h: 300 };
  const right = win.sideLink(a, { x: 600, y: 20, w: 400, h: 300 });
  assert.deepEqual([right.from, right.to], ["right", "left"]);
  assert.deepEqual(right.p, { x: 400, y: 150 });
  assert.deepEqual(right.q, { x: 600, y: 170 });
  const below = win.sideLink(a, { x: 50, y: 500, w: 300, h: 200 });
  assert.deepEqual([below.from, below.to], ["bottom", "top"]);
  assert.deepEqual(below.q, { x: 200, y: 500 });
  const left = win.sideLink({ x: 900, y: 0, w: 200, h: 200 }, a);
  assert.deepEqual([left.from, left.to], ["left", "right"]);
  assert.deepEqual(win.SIDES.map((side) => win.sideMiddle(a, side)), [{ x: 200, y: 0 }, { x: 400, y: 150 }, { x: 200, y: 300 }, { x: 0, y: 150 }]);
});

await test("a link's line, its arrow and its icon stay in the gap between the two pieces, at any zoom", () => {
  const a = { x: 0, y: 0, w: 900, h: 830 }, b = { x: 950, y: 0, w: 900, h: 460 };
  for (const z of [0.3, 0.5, 1, 2]) {
    const l = linkLine(a, b, z), gap = 50 * z;
    const xs = [...l.d.matchAll(/-?[\d.]+/g)].map(Number).filter((_, i) => i % 2 === 0);
    assert.ok(xs.every((x) => x >= 900 && x <= 950), `the curve is between them at ${z}: ${l.d}`);
    const arrow = l.arrow.split(" ").map((c) => c.split(",").map(Number) as [number, number]);
    assert.deepEqual(arrow[0], [950, 230], "it points at the middle of the receiver's side");
    assert.ok(arrow.every(([x]) => x >= 900 && x <= 950), `the arrow is not under a piece at ${z}`);
    assert.equal(arrow[1]![0], arrow[2]![0], "and is square to the side it arrives at");
    assert.ok(24 * l.icon <= Math.max(gap, 12.01), `the icon fits the gap at ${z}: ${24 * l.icon} in ${gap}`);
  }
  const wide = linkLine(a, { ...b, x: 1200 }, 1);
  assert.deepEqual([wide.icon, wide.end], [1, 6], "with room, the usual sizes");
  assert.deepEqual(wide.at, { x: 1050, y: 322.5 }, "the icon is halfway");
  // A third piece between the two is gone round, over or under, never behind (P2-B12).
  const between = { x: 1000, y: a.y - 40, w: 100, h: a.h + 400 };
  const round = linkLine(a, { ...b, x: 1200 }, 1, 0, [between]);
  assert.ok(round.at.y < between.y, `over it, the shorter way: ${round.at.y}`);
  assert.equal(round.from.y, wide.from.y, "it still leaves by the middle of the side");
  for (const m of round.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) {
    const [x, y] = [Number(m[1]), Number(m[2])];
    assert.ok(!(x > between.x && x < between.x + between.w && y > between.y && y < between.y + between.h), `${x},${y} is clear of it`);
  }
  assert.equal(linkLine(a, { ...b, x: 1200 }, 1, 0, [{ ...between, y: a.y + 5000 }]).d, wide.d, "one that is not in the way changes nothing");
  const second = linkLine(a, { ...b, x: 1200 }, 1, 1);
  assert.ok(Math.hypot(second.at.x - wide.at.x, second.at.y - wide.at.y) >= 20, "a second part's icon stands beside the first");
});

server.close();
console.log(`\n${passed} panacea-windows tests passed`);
process.exit(0);
