/**
 * Autora's tab over a tool that has a phone's whole screen (src/lib/edgeTab.ts, components/AutoraTab.tsx): which edge it stands against and how
 * far down, wherever a finger slides it.
 *
 *   npx tsx tests/edge-tab.test.ts
 */
import assert from "node:assert/strict";
import { DEFAULT_SPOT, TAB_H, spotAt } from "../src/lib/edgeTab";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const room = { left: 0, top: 59, width: 390, height: 751 };
const along = room.height - TAB_H;

test("it starts low on the right, where the thumb of the hand holding the phone is, clear of the tools' own controls at the foot", () => {
  assert.equal(DEFAULT_SPOT.side, "right");
  const up = along * (1 - DEFAULT_SPOT.at); // from the home bar to the tab's foot
  assert.ok(up >= 80 && up <= 180, `${Math.round(up)}px above the home bar`);
});

test("slid along, it stays at the height it is held at, against the nearer edge", () => {
  assert.deepEqual(spotAt(380, room.top + along / 2, room), { side: "right", at: 0.5 });
  assert.deepEqual(spotAt(20, room.top + along / 4, room), { side: "left", at: 0.25 });
  assert.equal(spotAt(194, 300, room).side, "left");
  assert.equal(spotAt(196, 300, room).side, "right");
});

test("slid past the clock or the home bar, it stops at them", () => {
  assert.equal(spotAt(380, -200, room).at, 0);
  assert.equal(spotAt(380, 5000, room).at, 1);
});

test("in a room no taller than itself it stands at the top", () => {
  assert.equal(spotAt(380, 90, { ...room, height: 40 }).at, 0);
});

console.log(`\n${passed} passed`);
