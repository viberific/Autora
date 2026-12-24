/**
 * A call made again because its answer was lost is not done twice (server/once.ts).
 *
 *     npx tsx tests/once.test.ts
 */
import assert from "node:assert/strict";
import { Once } from "../server/once";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) { await fn(); passed += 1; console.log(`  ok  ${name}`); }

async function main() {
  await test("made again, it gets the answer of the first, also while that one is still at work", async () => {
    const once = new Once();
    let done = 0;
    const work = async () => { done += 1; await new Promise((r) => setTimeout(r, 20)); return done; };
    const both = await Promise.all([once.answer("deck", "page.1.1", work), once.answer("deck", "page.1.1", work)]);
    assert.deepEqual([both, await once.answer("deck", "page.1.1", work), done], [[1, 1], 1, 1]);
  });
  await test("a failure is given again too: the page decides what follows, not a second try", async () => {
    const once = new Once();
    let done = 0;
    const fails = async () => { done += 1; throw new Error("no"); };
    await assert.rejects(once.answer("deck", "page.1.1", fails));
    await assert.rejects(once.answer("deck", "page.1.1", fails));
    assert.equal(done, 1);
  });
  await test("other calls, other pages, other documents and calls with no name are done each time", async () => {
    const once = new Once();
    let done = 0;
    const work = async () => ++done;
    for (const [of, call] of [["deck", "page.1.1"], ["deck", "page.2.1"], ["deck", "other.1.1"], ["book", "page.1.1"], ["deck", undefined], ["deck", undefined], ["deck", "nonsense"]] as const) await once.answer(of, call, work);
    assert.equal(done, 7);
  });
  await test("what the page has its answer to is let go", async () => {
    const once = new Once();
    for (let n = 1; n <= 500; n++) await once.answer("deck", `page.${n}.${n}`, async () => "x".repeat(1000));
    const kept = (once as unknown as { pages: Map<string, { calls: Map<number, unknown> }> }).pages.get("deck page")!;
    assert.equal(kept.calls.size, 1);
  });
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
