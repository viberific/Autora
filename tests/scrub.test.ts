/**
 * A number slid with a finger (src/frames/scrub.ts; docs/PANACEA-SPEC.md, S-F2c): how far is how many units.
 *
 *   npx tsx tests/scrub.test.ts
 */
import assert from "node:assert/strict";
import { stepOf, unitsFor } from "../src/frames/scrub";

assert.equal(unitsFor(0), 0);
assert.equal(unitsFor(5), 0, "a finger that only trembles changes nothing");
assert.equal(unitsFor(13), 1, "a unit at a time at first");
assert.equal(unitsFor(20), 2);
assert.equal(unitsFor(-20), -2, "the other way for less");
assert.ok(unitsFor(200) > 80, "and fast further out");
let was = -Infinity;
for (let px = -300; px <= 300; px++) { assert.ok(unitsFor(px) >= was, "never back on itself"); was = unitsFor(px); }

assert.equal(stepOf({ step: 5 }), 5);
assert.equal(stepOf({}), 1, "lengths go by one");
assert.equal(stepOf({ min: 1, max: 2500 }), 1);
assert.equal(stepOf({ min: 0, max: 1 }), 0.01, "a share goes by a hundredth");
console.log("  ok  scrub");
console.log("\n1 passed");
