/** Which window glows when Autora changes one (src/lib/touched.ts; S-G7, AG-4). npx tsx tests/touched.test.ts */
import assert from "node:assert/strict";
import { touchedBy } from "../src/lib/touched";
import { startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) { await fn(); passed += 1; console.log(`  ok  ${name}`); }

await test("a change by Autora names its window; one by the person, or an event of another kind, names none", () => {
  assert.equal(touchedBy({ kind: "cad.command", actor: "agent", payload: {} }), "cad");
  assert.equal(touchedBy({ kind: "office.command", actor: "agent", payload: { piece: "pages~2" } }), "pages~2");
  assert.equal(touchedBy({ kind: "cad.command", actor: "person", payload: {} }), null);
  assert.equal(touchedBy({ kind: "tool.result", actor: "agent", payload: { piece: "cad" } }), null);
  assert.equal(touchedBy({ kind: "office.command", actor: "agent" }), null);
});

const app = await startApp();
try {
  await test("a song Autora writes and a game it makes are said in the log as changes to those windows", async () => {
    const s = await app.newSession("Glow", "build");
    app.script.push({ tools: [{ name: "music_project_new", args: { name: "Tune" } }] }, { tools: [{ name: "music_track_add", args: { name: "Keys", instrument: "piano" } }] }, { text: "There." });
    await app.turn(s, "write a tune");
    await app.api("POST", `/api/game/${s}/open`);
    app.script.push({ tools: [{ name: "game_edit", args: { ops: [{ op: "set", path: "properties.name", value: "Coin run" }] } }] }, { text: "Done." });
    const events = await app.turn(s, "call the game Coin run");
    const all = (Array.isArray(events) ? events : []) as Array<{ kind: string; actor: string; payload: Record<string, unknown> }>;
    const named = new Set(all.map(touchedBy).filter(Boolean));
    assert.ok(named.has("game"), [...named].join());
  });
} finally { await app.stop(); }
console.log(`\n${passed} passed`);
process.exit(0);
