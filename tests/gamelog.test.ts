/**
 * Games' History: what two versions of a game say changed (server/gamelog.ts), and the log and the way back over the routes.
 *
 *   npx tsx tests/gamelog.test.ts
 */
import assert from "node:assert/strict";
import { describeGameChange } from "../server/gamelog";
import { startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const hero = (name = "Hero", more = {}) => ({ name, type: "Sprite", variables: [], effects: [], behaviors: [], animations: [], ...more });
const game = (layouts: any[] = [{ name: "Scene", objects: [hero()], instances: [{ name: "Hero", persistentUuid: "a", x: 1, y: 2 }], events: [], variables: [], layers: [{ name: "" }] }], more = {}) =>
  ({ properties: { name: "Game", width: 800 }, layouts, objects: [], variables: [], resources: { resources: [] }, ...more });
const but = (fn: (g: any) => void) => { const g = structuredClone(game()); fn(g); return g; };

async function main() {
  await test("each kind of change is said in a colleague's words, and no change is nothing", () => {
    const said = (fn: (g: any) => void) => describeGameChange(game(), but(fn));
    assert.deepEqual(said(() => undefined), []);
    assert.deepEqual(said((g) => { g.layouts[0].objects.push(hero("Coin")); }), ["added the object Coin"]);
    assert.deepEqual(said((g) => { g.layouts[0].objects[0].name = "Knight"; }), ["renamed the object Hero to Knight"]);
    assert.deepEqual(said((g) => { g.layouts[0].objects[0].behaviors.push({ name: "Jump", type: "x" }); }), ["added the ability Jump of Hero"]);
    assert.deepEqual(said((g) => { g.layouts[0].instances[0].x = 50; }), ["moved or resized Hero"]);
    assert.deepEqual(said((g) => { g.layouts[0].instances = []; }), ["took 1 thing off"]);
    assert.deepEqual(said((g) => { g.layouts[0].events.push({ type: "x" }); }), ["changed the rules"]);
    assert.deepEqual(said((g) => { g.properties.width = 1; }), ["changed the game's settings"]);
    assert.deepEqual(said((g) => { g.extra = 1; }), ["changed the game"]);
  });
  await test("with more than one scene it says which, and a long list is counted", () => {
    const two = game([...game().layouts, { ...game().layouts[0], name: "Cave" }]);
    const after = structuredClone(two);
    after.layouts[1]!.events = [{ type: "x" }];
    assert.deepEqual(describeGameChange(two, after), ["changed the rules in Cave"]);
    const many = structuredClone(two);
    for (let i = 0; i < 9; i += 1) many.layouts[0]!.objects.push(hero(`O${i}`));
    assert.deepEqual(describeGameChange(two, many), ["added 9 objects in Scene"]);
  });

  const app = await startApp();
  try {
    const s = await app.newSession("History", "build");
    if ((await app.api("GET", `/api/game/${s}`)).status === 503) { console.log("  skip  Games is not built"); return; }
    const doc = async () => (await app.api("GET", `/api/game/${s}/project`)).body;
    const rows = async () => (await app.api("GET", `/api/history/${s}/game`)).body.rows;
    const put = async (fn: (g: any) => void) => {
      const { project, rev } = await doc();
      fn(project);
      const r = await app.api("PUT", `/api/game/${s}/project`, { project, ifRev: rev });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    };
    await app.api("POST", `/api/game/${s}/open`);
    await test("what the person does in a row is one change in History, and what Autora does is its own", async () => {
      await put((g) => { g.layouts[0].objects.push(hero()); });
      await put((g) => { g.layouts[0].objects.push(hero("Coin")); });
      app.script.push({ tools: [{ name: "game_edit", args: { ops: [{ op: "set", path: "properties.name", value: "Coin run" }] } }] }, { text: "Done." });
      await app.turn(s, "call the game Coin run");
      const r = await rows();
      assert.deepEqual(r.map((x: any) => [x.who, x.what, x.back]), [["agent", "Renamed the game to \"Coin run\"", true], ["person", "Added the objects Hero, Coin", true]]);
    });
    await test("what is picked in the window is told to Autora on its next turn while the window is open (AG-2, S-G2)", async () => {
      const told = async () => { let all = ""; app.decide = (req) => { all += JSON.stringify(req); return null; }; app.script.push({ text: "Sure." }); await app.turn(s, "make it bigger"); app.decide = null; return all; };
      await app.api("POST", `/api/game/${s}/pick`, { text: 'the object "Coin" in the scene "Scene"' });
      assert.match(await told(), /picked in the Games window: the object .{0,4}Coin/);
      await app.api("POST", `/api/game/${s}/pick`, { text: "" });
      assert.doesNotMatch(await told(), /picked in the Games window: the object .{0,4}Coin/);
    });
    await test("going back is a new change on top, loads in the window, and can itself be taken back", async () => {
      const r = await rows();
      assert.equal((await app.api("POST", `/api/history/${s}/game`, { n: r[1].n })).status, 200);
      let now = await doc();
      assert.equal(now.project.layouts[0].objects.length, 0);
      assert.equal((await app.api("GET", `/api/game/${s}`)).body.by, "agent", "the person's own window loads it");
      const top = (await rows())[0];
      assert.deepEqual([top.who, top.what], ["person", "Went back to before: Added the objects Hero, Coin"]);
      await app.api("POST", `/api/history/${s}/game`, { n: top.n });
      now = await doc();
      assert.deepEqual([now.project.properties.name, now.project.layouts[0].objects.length], ["Coin run", 2]);
      assert.equal((await app.api("POST", `/api/history/${s}/game`, { n: 999 })).status, 404);
    });
  } finally { await app.stop(); }
}
main().then(() => { console.log(`\n${passed} passed`); process.exit(0); }, (err) => { console.error(err); process.exit(1); });
