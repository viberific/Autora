/**
 * Follow yields while the person works (src/lib/follow.ts; docs/PANACEA-SPEC.md, S-C4): a press on what it shows holds it
 * back for a while, each new one holds it longer, then it carries on by itself; it stays on throughout, and turning it off
 * ends the wait.
 *
 *   npx tsx tests/follow-yield.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { followYielding, setFollowing, yieldFollowing } from "../src/lib/follow";

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

await test("a press holds Follow back, and it carries on by itself", async () => {
  setFollowing(true);
  yieldFollowing(40);
  assert.equal(followYielding(), true);
  await wait(70);
  assert.equal(followYielding(), false);
});

await test("each new press holds it longer", async () => {
  yieldFollowing(60);
  await wait(40);
  yieldFollowing(60);
  await wait(40);
  assert.equal(followYielding(), true, "still waiting: the second press moved the end");
  await wait(50);
  assert.equal(followYielding(), false);
});

await test("with Follow off nothing waits, and turning Follow off ends a wait", () => {
  yieldFollowing(1000);
  setFollowing(false);
  assert.equal(followYielding(), false);
  yieldFollowing(1000);
  assert.equal(followYielding(), false);
  setFollowing(true);
});

await test("only the Follow switch turns Follow off: picking a window or a tab holds it back instead (S-C1a)", () => {
  // App's tabs and windows pick through the side-window hook.
  const side = fs.readFileSync(new URL("../src/lib/useSideWindow.ts", import.meta.url), "utf8");
  const thread = fs.readFileSync(new URL("../src/components/Thread.tsx", import.meta.url), "utf8");
  const pick = side.slice(side.indexOf("const pickWindow = useCallback"), side.indexOf("const shown = choosePane"));
  assert.match(pick, /const workIn = useCallback/);
  assert.match(pick, /yieldFollowing\(\)/);
  assert.doesNotMatch(pick, /setFollow(ing)?\(false\)/);
  const tab = thread.slice(thread.indexOf("const pickTab = useCallback"), thread.indexOf("const toggleFollow"));
  assert.match(tab, /yieldFollowing\(\)/);
  assert.doesNotMatch(tab, /setFollowing\(false\)/);
  // A fresh key, so an "off" that an old tab pick saved does not keep Follow off.
  assert.match(fs.readFileSync(new URL("../src/lib/follow.ts", import.meta.url), "utf8"), /const KEY = "autora\.follow\.choice"/);
});

console.log(`follow-yield: ${passed} passed`);
