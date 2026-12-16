/**
 * The memory index: every memory, a line each with what it is about, in front of the answering model, which picks by
 * meaning and reads one whole by its id (memory_search). Recall no longer depends on the request sharing a word with it.
 *
 *   npx tsx tests/e2e-memoryindex.test.ts
 */
import assert from "node:assert/strict";
import { startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const app = await startApp();
  try {
    await test("a memory written with a one-liner is in the next chat's index, and is read whole by its id", async () => {
      const s = await app.newSession("remember", "build");
      app.decide = (req) => req.messages.some((m) => m.role === "tool") ? { text: "Noted." } : {
        tools: [{ name: "memory_write", args: {
          title: "Shop: releasing", kind: "procedure", subject: "shop",
          body: "Run ./release.sh from the repo root after staging passes; it tags and rolls out to the VPS.",
          summary: "When the person says ship it: how the shop goes live",
        } }],
      };
      const ev = await app.turn(s, "remember how we release the shop");
      const id = String(ev.find((e) => e.kind === "memory.write")?.payload.id ?? "");
      assert.match(id, /^mem-/, "written");

      /* A request that shares no word with the memory: the index still shows it, and the model reads it by id. */
      app.seen.length = 0;
      let read = "";
      app.decide = (req) => {
        const back = req.messages.filter((m) => m.role === "tool");
        if (back.length > 0) { read = JSON.stringify(back); return { text: "Going live now." }; }
        return { tools: [{ name: "memory_search", args: { query: id } }] };
      };
      const t = await app.newSession("ship", "build");
      await app.turn(t, "ok push it out");
      const system = app.seen[0]?.system ?? "";
      assert.match(system, /Your memory index/);
      assert.ok(system.includes(id) && system.includes("When the person says ship it"), "the memory's id and one-liner are listed");
      assert.match(read, /release\.sh from the repo root/, "its id brought back the whole memory");
      app.decide = null;
    });
  } finally {
    await app.stop();
  }
  console.log(`\n${passed} passed`);
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
