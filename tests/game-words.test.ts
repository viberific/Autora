/** The game editor speaks of the game's rules, not of the engine's events (gdevelop-editor/overlay/.../Autora/words.js). */
import assert from "node:assert/strict";
import path from "node:path";

type Message = string | ((ask: (name: string) => unknown) => unknown);
const file = path.resolve("gdevelop-editor/overlay/newIDE/app/src/Autora/words.js");
const { rules, inAutorasWords, coreInAutorasWords } = await import(file) as {
  rules: (text: string) => string; inAutorasWords: (m: Record<string, Message>) => Record<string, Message>; coreInAutorasWords: (t: ((s: string) => string) | null) => ((s: string) => string) | null;
};

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed += 1; console.log(`  ok  ${name}`); }

test("events, events sheets and external events are rules, in the sentence they stand in", () => {
  assert.equal(rules("Add an event"), "Add a rule");
  assert.equal(rules("New Event Below"), "New Rule Below");
  assert.equal(rules("Add a sub-event to the selected event"), "Add a sub-rule to the selected rule");
  assert.equal(rules("Open external events..."), "Open shared rules...");
  assert.equal(rules("Run at every frame, after the events from the events sheet of the scene."), "Run at every frame, after the rules of the scene.");
  assert.equal(rules("Create objects from an external layout"), "Create objects from a shared layout");
  assert.equal(rules("Prevent eventual eventfulness"), "Prevent eventual eventfulness");
});

test("what the person wrote is put in as they wrote it", () => {
  const said = inAutorasWords({ "Read events in scene {0}.": (ask) => ["Read events in scene ", ask("0"), "."], "Add an event": "Add an event", Resources: "Resources" });
  assert.deepEqual((said["Read events in scene {0}."] as (ask: () => unknown) => unknown)(() => "Main event"), ["Read rules in scene ", "Main event", "."]);
  assert.equal(said["Add an event"], "Add a rule");
  assert.equal(said.Resources, "Pictures & sounds");
});

test("the engine's core is changed where it speaks of the game's rules; an extension's own events are left", () => {
  const core = coreInAutorasWords((s) => s)!;
  assert.equal(core("Repeat the event while the conditions are true."), "Repeat the rule while the conditions are true.");
  assert.equal(core("Standard event"), "Standard rule");
  assert.equal(core("Trigger event on all connected clients"), "Trigger event on all connected clients");
  assert.equal(core("Triggers an Event/Conversion for the current user on the Analytics."), "Triggers an Event/Conversion for the current user on the Analytics.");
  assert.equal(coreInAutorasWords(null), null);
});

console.log(`\n${passed} passed`);
