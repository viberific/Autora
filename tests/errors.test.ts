/**
 * Reading what a `catch` caught (src/lib/errors.ts): an Error's message, and something sensible for a thrown string,
 * object or nothing at all, the way `err?.message ?? err` read it before.
 *
 *   npx tsx tests/errors.test.ts
 */
import assert from "node:assert/strict";
import { errorField, errorMessage } from "../src/lib/errors";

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

test("an Error gives its message, and its fields", () => {
  const err = Object.assign(new Error("disk full"), { code: "ENOSPC" });
  assert.equal(errorMessage(err), "disk full");
  assert.equal(errorField(err, "code"), "ENOSPC");
  assert.equal(errorField(err, "status"), undefined);
});

test("a thrown string or number is its own message, with no fields", () => {
  assert.equal(errorMessage("nope"), "nope");
  assert.equal(errorMessage(404), "404");
  assert.equal(errorField("nope", "message"), undefined);
});

test("nothing thrown at all still reads as words", () => {
  assert.equal(errorMessage(undefined), "undefined");
  assert.equal(errorMessage(null), "null");
  assert.equal(errorField(null, "code"), undefined);
});

test("a fallback is used only when there is no message, and an empty message is kept", () => {
  assert.equal(errorMessage({}, "It did not work."), "It did not work.");
  assert.equal(errorMessage("text", "It did not work."), "It did not work.");
  assert.equal(errorMessage(new Error(""), "It did not work."), "");
  assert.equal(errorMessage({ message: 7 }), "7");
});

console.log(`${passed} passed`);
