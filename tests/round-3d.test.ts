/**
 * Rounding the sharp edges of shapes without an outline: a lofted or imported surface, and a profile drawn on a wall (a curved
 * skateboard deck, where the corner tool did not appear).
 *
 *   npx tsx tests/round-3d.test.ts
 */
import assert from "node:assert/strict";
import { runDocTool } from "../autora-3d/src/core/tools";
import { counterIds, emptyDoc, type Doc } from "../autora-3d/src/core/doc";
import { meshReport } from "../autora-3d/src/core/inspect";
import { applyEdgeChange, edgesOfKind, edgeSize, listEdges, listFeatures, maxBevelSize } from "../autora-3d/src/utils/edges";
import { withRoundings } from "../autora-3d/src/utils/creases";
import { transformBody, scaleBodyAbout } from "../autora-3d/src/utils/transform";
import { initManifold } from "../autora-3d/src/utils/manifoldBoolean";
import type { Body3D } from "../autora-3d/src/types";

async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}`); throw e; }
}
await initManifold();
const near = (a: number, b: number, within: number, what: string) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a}, wanted ${b}`);
const body = (b: object) => ({ id: "deck", name: "Deck", color: "#aa7744", materialType: "wood", visible: true, createdAt: "", points: [], extrusionHeight: 10, ...b }) as unknown as Body3D;
const done = (b: Body3D, patch: Partial<Body3D>) => ({ ...b, ...patch });

/** A board 800 long, 200 wide and 10 thick whose ends curve up, as a closed surface. */
function deck(): Body3D {
  const n = 40;
  const rise = (x: number) => Math.max(0, Math.abs(x) - 250) ** 2 / 400;
  const positions: number[] = [];
  for (let i = 0; i <= n; i++) { const x = -400 + (800 * i) / n; for (const [y, h] of [[-100, 0], [100, 0], [100, 10], [-100, 10]]) positions.push(x, y!, rise(x) + h!); }
  const indices: number[] = [];
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const [a, b, c, d] = [i * 4 + k, i * 4 + ((k + 1) % 4), i * 4 + 4 + k, i * 4 + 4 + ((k + 1) % 4)]; indices.push(a, c, b, b, c, d); }
  indices.push(0, 1, 2, 0, 2, 3, n * 4, n * 4 + 2, n * 4 + 1, n * 4, n * 4 + 3, n * 4 + 2);
  const points = [[-400, -100], [400, -100], [400, 100], [-400, 100]].map(([x, y]) => ({ x: x!, y: y! }));
  return body({ mesh: { positions, indices }, points, basePoints: points, extrusionHeight: 66.25, elevation: 80 });
}

await test("a curved board has four corners and the rims between them, and each can be picked", () => {
  const d = deck();
  const r = meshReport(d)!;
  assert.ok(r.watertight, "the board of this test is a closed solid");
  assert.equal(edgesOfKind(d, "corner").length, 4);
  assert.equal(listEdges(d).length, 12, listEdges(d).map((e) => e.kind).join());
  assert.ok(listEdges(d).every((e) => e.points.every((p) => p.y >= 79.9)), "where the board stands");
});

await test("its corners round like a real board's nose, as far as the board is wide, and come back sharp", () => {
  const d = deck();
  const whole = meshReport(d)!.volume;
  const corners = edgesOfKind(d, "corner");
  const most = maxBevelSize(d, corners);
  near(most, 98, 3, "half the width");
  const round = done(d, applyEdgeChange(d, corners, { size: 80, style: "round" }));
  const r = meshReport(round)!;
  assert.ok(r.watertight, "still a closed solid");
  // Four corners less their quarter circles, a little more where the nose slopes.
  near((whole - r.volume) / (4 * 80 * 80 * (1 - Math.PI / 4) * 10), 1, 0.08, "what was taken off");
  assert.ok(corners.every((c) => edgeSize(round, c) === 80), "and it is still the edges that were picked");
  assert.equal(listFeatures(round).length, 4);
  const again = done(round, applyEdgeChange(round, corners, { size: 40 }));
  assert.ok(meshReport(again)!.volume > r.volume, "made smaller, the board comes back");
  const back = done(again, applyEdgeChange(again, corners, { size: 0 }));
  near(meshReport(back)!.volume, whole, 1, "and sharp again it is as it was");
  assert.equal(back.rounded, undefined);
});

await test("the rim runs on round corners that were rounded first, and softens in one go", () => {
  const d = deck();
  const round = done(d, applyEdgeChange(d, edgesOfKind(d, "corner"), { size: 80 }));
  const tops = edgesOfKind(round, "top");
  assert.equal(tops.length, 1, `one rim all the way round: ${tops.length}`);
  const soft = done(round, applyEdgeChange(round, tops, { size: 3 }));
  const [was, now] = [meshReport(round)!, meshReport(soft)!];
  assert.ok(now.watertight);
  near((was.volume - now.volume) / (9 * (1 - Math.PI / 4) * (2 * (640 + 40) + 2 * Math.PI * 80)), 1, 0.15, "a 3 mm round all along it");
});

await test("roundings go along when the shape is moved, turned, stretched, and into the surface before it is sculpted", () => {
  const d = deck();
  const round = done(d, applyEdgeChange(d, edgesOfKind(d, "corner"), { size: 60 }));
  const v = meshReport(round)!.volume;
  const turned = done(round, transformBody(round, { dx: 300, dy: -50, dz: 20, angle: 0.7, cx: 0, cy: 0 } as never));
  near(meshReport(turned)!.volume, v, v * 1e-3, "moved and turned");
  const wide = done(round, scaleBodyAbout(round, 0, 0, 2, 1));
  assert.equal(listFeatures(wide).length, 4);
  assert.ok(meshReport(wide)!.watertight);
  const baked = withRoundings(round);
  assert.equal(baked.rounded, undefined);
  near(meshReport(baked)!.volume, v, v * 1e-3, "worked in");
});

await test("a profile drawn on a wall rounds too, by the tool the agent has", () => {
  const points = [[-400, 60], [-250, 0], [250, 0], [400, 60], [400, 70], [250, 10], [-250, 10], [-400, 70]].map(([x, y]) => ({ x: x!, y: y! }));
  const side = body({ points, basePoints: points, extrusionHeight: 200, elevation: 0, frame: { x: 0, y: 0, h: 0, angle: -Math.PI / 2 } });
  const made = (doc: Doc, name: string, args: object) => runDocTool({ doc, ids: counterIds(doc) }, name, args) as { doc: Doc; result: Record<string, unknown> };
  let doc: Doc = { ...emptyDoc(), bodies: [side] };
  const edges = made(doc, "shape_edges", { id: "deck" }).result as unknown as { kind: string; index: number; length: number }[];
  assert.equal(edges.filter((e) => e.kind === "corner" && e.length < 15).length, 4, "the four corners of its ends stand upright in the world");
  const whole = meshReport(side)!.volume;
  const out = made(doc, "edge_bevel", { id: "deck", edges: edges.filter((e) => e.kind === "corner").map(({ kind, index }) => ({ kind, index })), size: 70 });
  doc = out.doc;
  assert.equal(out.result.size, 70);
  const r = meshReport(doc.bodies[0]!)!;
  assert.ok(r.watertight && r.volume < whole - 40000, `${whole} to ${r.volume}`);
});
