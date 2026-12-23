/**
 * How long ago something was, in one set of words wherever it is said (src/lib/ago.ts): minutes, hours and days, then the day itself,
 * with its year only when it is another one.
 *
 *   npx tsx tests/ago.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ago, day, until } from "../src/lib/ago";

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed += 1; console.log(`  ok  ${name}`); }

const now = Date.now() / 1000;

test("minutes, hours and days, and a clock a little ahead is just now", () => {
  assert.equal(ago(now), "just now");
  assert.equal(ago(now + 30), "just now");
  assert.equal(ago(now - 5 * 60), "5m ago");
  assert.equal(ago(now - 4 * 3600), "4h ago");
  assert.equal(ago(now - 3 * 86400), "3d ago");
  assert.equal(until(now + 4 * 3600), "in 4h");
});

test("two weeks back it is the day, and another year says which", () => {
  const thisYear = new Date(new Date().getFullYear(), 5, 9, 12).getTime() / 1000;
  assert.ok(!day(thisYear).includes(String(new Date().getFullYear())), day(thisYear));
  assert.ok(day(new Date(2021, 5, 9, 12).getTime() / 1000).includes("2021"));
  assert.equal(ago(new Date(2021, 5, 9, 12).getTime() / 1000), day(new Date(2021, 5, 9, 12).getTime() / 1000));
});

test("no page writes a day its own way: a bare toLocaleDateString() reads 12/23/2026 on one page and Dec 23 on the next", () => {
  const bad: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) walk(at);
      else if (/\.tsx?$/.test(e.name) && /toLocaleDateString\(\)/.test(fs.readFileSync(at, "utf8"))) bad.push(at);
    }
  };
  walk("src");
  assert.deepEqual(bad, []);
});

console.log(`\n${passed} passed`);
