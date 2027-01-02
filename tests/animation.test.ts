/**
 * Animations on the canvas (src/lib/panacea/anim.ts, figures.ts, server/panaceaanim.ts): what characters do and when, feet that do not
 * slide, the agent's changes in words, and an animation kept with its canvas.
 *
 *   npx tsx tests/animation.test.ts
 */
import assert from "node:assert/strict";
import { addActor, addMove, changeMove, createAnim, FIGURES, GOES, MOVES, readAnim, removeMove, setStage, standsAt, type Actor, type AnimState, type MoveKind } from "../src/lib/panacea/anim";
import { boxOf, drawActor, feetAt, moveFrames, placeAt } from "../src/lib/panacea/figures";
import { normalizeCanvas, newCanvas } from "../src/lib/panacea/canvas";
import { addSurfaceTo } from "../src/lib/panacea/rules";
import { setValue } from "../src/lib/panacea/canvas";
import { NEW_GROUPS } from "../src/lib/panacea/newWork";
import { animate } from "../server/panaceaanim";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const made = <T extends object>(r: string | T): T => { assert.notEqual(typeof r, "string", String(r)); return r as T; };
const cast = (as: string, more = {}): { anim: AnimState; id: string } => { const r = made(addActor(createAnim(), { as, x: 200, y: 600, ...more })); return { anim: r.anim, id: r.actor.id }; };
const no = () => { throw new Error("no picture was asked for"); };

/** While a foot is down it stays where it is: the furthest any of them moves between two moments it is on the ground at. */
function slid(a: Actor, from: number, to: number): { slid: number; stood: number } {
  let worst = 0, stood = 0;
  const dt = 1 / 120;
  for (let t = from; t < to - dt; t += dt) {
    const [was, is] = [feetAt(a, t), feetAt(a, t + dt)], ground = placeAt(a, t).y;
    was.forEach((f, i) => { if (Math.abs(f.y - ground) < 0.01 && Math.abs(is[i]!.y - ground) < 0.01) { stood += 1; worst = Math.max(worst, Math.abs(is[i]!.x - f.x)); } });
  }
  return { slid: worst, stood };
}

for (const as of ["woman", "man", "child", "robot", "dog", "cat"]) {
  test(`a ${as} walks and runs there with no foot sliding, and arrives`, () => {
    for (const go of ["walk", "run"]) {
      const { anim, id } = cast(as);
      const { anim: s, move } = made(addMove(anim, id, { do: go, to: { x: 1000, y: 600 } }));
      const a = s.actors[0]!, got = slid(a, move.from, move.from + move.for);
      assert.ok(got.stood > 60, `${go}: its feet are on the ground some of the time (${got.stood})`);
      assert.ok(got.slid < 0.02, `${go}: a foot that is down slid ${got.slid.toFixed(3)} px in a 120th of a second`);
      assert.deepEqual(placeAt(a, move.from + move.for + 0.01), { x: 1000, y: 600 });
      assert.ok(Math.abs(placeAt(a, move.for / 2).x - 600) < 2, "half way at half the time");
    }
  });
}

test("slowed down or hurried, it still does not slide: it takes its steps slower or faster", () => {
  const { anim, id } = cast("woman");
  const walk = made(addMove(anim, id, { do: "walk", to: { x: 900, y: 600 } }));
  for (const long of [1.2, 9]) assert.ok(slid(made(changeMove(walk.anim, walk.move.id, { for: long })).anim.actors[0]!, 0, long).slid < 0.02);
});

test("further takes longer, running takes less, and moves wait for one another", () => {
  const { anim, id } = cast("man");
  const near = made(addMove(anim, id, { do: "walk", to: { x: 400, y: 600 } })), far = made(addMove(anim, id, { do: "walk", to: { x: 1100, y: 600 } })), run = made(addMove(anim, id, { do: "run", to: { x: 1100, y: 600 } }));
  assert.ok(near.move.for < far.move.for && run.move.for < far.move.for);
  let s = far.anim;
  s = made(addMove(s, id, { do: "sit" })).anim;
  s = made(addMove(s, id, { do: "wave", from: 0.5 })).anim;
  const [walk, sit] = [s.actors[0]!.moves.find((m) => m.do === "walk")!, s.actors[0]!.moves.find((m) => m.do === "sit")!];
  assert.equal(sit.from, Math.round((walk.from + walk.for) * 100) / 100, "it sits down when it has arrived");
  assert.equal(s.actors[0]!.moves.find((m) => m.do === "wave")!.from, 0.5, "and waves while it walks");
  assert.ok(s.long >= sit.from + sit.for, "the film is as long as they need");
  // Pulled over the walk, the sitting waits for it.
  assert.equal(made(changeMove(s, sit.id, { from: 1 })).anim.actors[0]!.moves.find((m) => m.do === "sit")!.from, sit.from);
});

test("a walk sent somewhere else takes the time that place asks, and one the person slowed stays slow", () => {
  const { anim, id } = cast("man");
  const walk = made(addMove(anim, id, { do: "walk", to: { x: 600, y: 600 } }));
  const there = made(changeMove(walk.anim, walk.move.id, { to: { x: 1000, y: 600 } })).anim.actors[0]!.moves[0]!;
  assert.ok(there.for > walk.move.for * 1.7);
  const slow = made(changeMove(walk.anim, walk.move.id, { for: walk.move.for * 2 })).anim;
  assert.ok(Math.abs(made(changeMove(slow, walk.move.id, { to: { x: 1000, y: 600 } })).anim.actors[0]!.moves[0]!.for - there.for * 2) < 0.1);
});

test("everyone can do everything, and every frame of it can be drawn", () => {
  for (const as of Object.keys(FIGURES)) for (const kind of [...Object.keys(MOVES), "idle"] as Array<MoveKind | "idle">) {
    const { anim } = cast(as, as === "picture" ? { artifact: "pic1", wide: 0.5 } : {});
    const a = anim.actors[0]!, { shapes, seconds } = moveFrames(a, kind, 8);
    assert.equal(shapes.length, 8);
    assert.ok(seconds > 0);
    for (const one of shapes) {
      assert.ok(one.length > 0 && !JSON.stringify(one).match(/NaN|null|Infinity/), `${as} ${kind} is drawn`);
      const box = boxOf(one)!;
      // Nobody sinks into the ground or comes apart.
      assert.ok(box.y + box.h < a.size * 0.06 && box.h < a.size * 1.9 && box.w < a.size * 2.2, `${as} ${kind}: ${JSON.stringify(box)}`);
    }
  }
});

test("a walk for a game comes round to where it began", () => {
  const a = cast("woman").anim.actors[0]!;
  const { shapes, seconds } = moveFrames(a, "walk", 12);
  const once = drawActor({ ...a, x: 0, y: 0, moves: [{ id: "m1", do: "walk", from: 0, for: 1000 }] }, Math.ceil(10 / seconds) * seconds + seconds);
  const nums = (s: typeof once) => s.flatMap((d) => ("d" in d ? d.d.match(/-?\d+\.\d/g)!.map(Number) : []));
  const [first, round] = [nums(shapes[0]!), nums(once)];
  // All but the blink and the breathing of the idle body are the same picture.
  assert.ok(first.slice(0, 60).every((v, i) => Math.abs(v - round[i]!) < 1.5));
});

test("the agent's list of changes is done in order, all or none", () => {
  const r = made(animate(createAnim(), [
    { op: "add", as: "man", name: "Tom", x: 150, y: 620, colours: { top: "#224488" } }, { op: "add", as: "dog", x: 60, y: 640 },
    { op: "do", who: "Tom", what: "walk", to: { x: 900 } }, { op: "do", who: "dog", what: "run", to: { x: 800, y: 640 }, from: 1 }, { op: "do", who: "Tom", what: "wave" },
    { op: "stage", back: "#cceeff" },
  ], no));
  const [tom, dog] = r.anim.actors;
  assert.equal(tom!.colours.top, "#224488");
  assert.deepEqual(standsAt(tom!, 99), { x: 900, y: 620 }, "one number of a place keeps the other");
  assert.equal(dog!.moves[0]!.from, 1);
  assert.equal(r.anim.sel, undefined, "what is picked stays the person's");
  assert.match(String(animate(r.anim, [{ op: "do", who: "Tom", what: "sit" }, { op: "do", who: "Ann", what: "walk" }], no)), /op 2 \(do\).*"Ann".*Tom/);
  assert.match(String(animate(r.anim, [{ op: "do", who: "Tom", what: "sit", to: { x: 1 } }], no)), /goes nowhere/);
  assert.match(String(animate(r.anim, [{ op: "do", who: "Tom", what: "fly" }], no)), /walk, run/);
});

test("another shape of stage keeps everyone's place on it, and what goes nowhere has no place", () => {
  const { anim, id } = cast("woman", { x: 640, y: 720 });
  const s = made(setStage(made(addMove(anim, id, { do: "walk", to: { x: 1280, y: 720 } })).anim, { w: 720, h: 1280 })).anim;
  assert.deepEqual([s.actors[0]!.x, s.actors[0]!.y, s.actors[0]!.moves[0]!.to], [360, 1280, { x: 720, y: 1280 }]);
  const jump = made(changeMove(s, s.actors[0]!.moves[0]!.id, { do: "dance" })).anim;
  assert.equal(jump.actors[0]!.moves[0]!.to, undefined);
  assert.equal(removeMove(jump, jump.actors[0]!.moves[0]!.id).actors[0]!.moves.length, 0);
  assert.ok(GOES.includes("jump"));
});

test("an animation is kept with its canvas, its menu's settings set it, and what is broken in a file is left out", () => {
  const canvas = newCanvas();
  const r = made(animate(createAnim(), [{ op: "add", as: "cat" }, { op: "do", who: "cat", what: "jump", to: { x: 700 } }], no));
  const added = addSurfaceTo(canvas, { kind: "animation", name: "Cat", anim: { ...r.anim, sel: r.anim.actors[0]!.id } });
  assert.ok("surface" in added);
  const { surface } = added;
  setValue(canvas, `@${surface.id}.size`, 200);
  setValue(canvas, `@${surface.id}.skin`, "#ff8800");
  setValue(canvas, `@${surface.id}.shape`, "square");
  const back = normalizeCanvas(JSON.parse(JSON.stringify(canvas)))!.surfaces[0]!;
  assert.deepEqual(back.anim, JSON.parse(JSON.stringify(canvas.surfaces[0]!.anim)));
  assert.equal(back.anim!.actors[0]!.colours.skin, "#ff8800");
  assert.ok(Math.abs(back.w / back.h - 1) < 0.02, "the piece takes the stage's shape");
  const odd = readAnim({ w: 1e9, actors: [{ as: "ghost", x: 1, y: 1 }, { as: "man", x: 1, y: 2, moves: [{ do: "walk", from: -4, for: 1e9, to: { x: "a" } }, null] }, { as: "picture", x: 1, y: 1 }] })!;
  assert.equal(odd.actors.length, 1);
  assert.ok(odd.w <= 3840 && odd.long <= 120 && odd.actors[0]!.moves[0]!.for <= 120);
  assert.equal(readAnim({ cards: [] }), null);
});

test("New has it under Media", () => assert.ok(NEW_GROUPS.find((g) => g.name === "Media")!.entries.some((e) => e.kind === "animation")));

console.log(`${passed} passed`);
