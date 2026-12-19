/**
 * The part of a window store a component picks (lib/store.ts): two picks are the same when they hold the same plain
 * data, so the component is not redrawn for a change it does not read, and is redrawn for every change it does.
 *
 *   npx tsx tests/store.test.ts
 */
import assert from "node:assert/strict";
import { sameData } from "../src/lib/store";

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

test("the same fields with the same values are the same part", () => {
  assert.ok(sameData({ open: true, since: 4, revision: undefined }, { open: true, since: 4, revision: undefined }));
  assert.ok(sameData(
    { windows: [{ kind: "docx", since: 2, working: false }] },
    { windows: [{ kind: "docx", since: 2, working: false }] },
  ));
  assert.ok(sameData(NaN, NaN));
});

test("any field that changed, appeared or went is a different part", () => {
  assert.ok(!sameData({ open: true, since: 4 }, { open: false, since: 4 }));
  assert.ok(!sameData({ open: true, revision: 3 }, { open: true, revision: 4 }));
  assert.ok(!sameData({ open: true }, { open: true, since: 1 }));
  assert.ok(!sameData({ open: true, since: undefined }, { open: true, other: undefined }));
  assert.ok(!sameData({ windows: [{ kind: "docx" }] }, { windows: [{ kind: "docx" }, { kind: "xlsx" }] }));
  assert.ok(!sameData({ windows: [{ kind: "docx", working: false }] }, { windows: [{ kind: "docx", working: true }] }));
});

test("an array is not an object with the same keys, and null is not an empty object", () => {
  assert.ok(!sameData([1, 2], { 0: 1, 1: 2 }));
  assert.ok(!sameData(null, {}));
  assert.ok(!sameData(undefined, null));
});

console.log(`${passed} passed`);
