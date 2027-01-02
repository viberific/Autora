/**
 * A turn whose model goes quiet ends, or carries on, instead of spinning for ever.
 *
 * The real server and the scripted model (tests/e2e-harness.ts), with the stall guard's limits cut to a second
 * (AUTORA_MODEL_WAIT_S / AUTORA_MODEL_IDLE_S). A model that sends only keep-alives is given up on and asked again, the
 * line under the thread says so, and a model that never comes back ends the turn with an error the person can read.
 * The guard itself is tested in tests/model-stall.test.ts.
 *
 *   npx tsx tests/e2e-stall.test.ts
 */
import assert from "node:assert/strict";
import { startApp, type App, type Ev } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const texts = (ev: Ev[]) => ev.filter((e) => e.kind === "turn.agent.text").map((e) => e.payload.text).join("");

async function main() {
  const app: App = await startApp({ env: { AUTORA_MODEL_WAIT_S: "1", AUTORA_MODEL_IDLE_S: "1" } });
  try {
    await test("a model that goes quiet once is asked again, and the turn finishes", async () => {
      app.script.push({ hang: true }, { text: "Back again." });
      const s = await app.newSession();
      const ev = await app.turn(s, "hi", 30_000);
      assert.equal(texts(ev), "Back again.");
      assert.ok(ev.some((e) => e.kind === "system.log" && /went quiet/.test(String(e.payload.message))), "the retry is said");
      assert.ok(!ev.some((e) => e.kind === "system.error"));
      assert.equal(ev.at(-1)?.kind, "turn.agent.done");
    });

    await test("a model that is down for a moment: who is not answering is said while it is asked again", async () => {
      app.script.push({ status: 503, error: "overloaded" }, { text: "Up again." });
      const s = await app.newSession();
      const ev = await app.turn(s, "hi", 30_000);
      assert.equal(texts(ev), "Up again.");
      const said = ev.find((e) => e.kind === "system.log" && /did not answer/.test(String(e.payload.message)));
      assert.ok(said, "the retry is said");
      assert.match(String(said.payload.activity), /is not answering; asking again$/);
    });

    await test("a model that stays quiet ends the turn with a readable error, after a few tries", async () => {
      app.seen.length = 0;
      app.script.push({ hang: true }, { hang: true }, { hang: true }, { hang: true }, { text: "never reached" });
      const s = await app.newSession();
      const ev = await app.turn(s, "hi", 60_000);
      const error = ev.find((e) => e.kind === "system.error");
      assert.ok(error, "the turn says why it ended");
      assert.match(String(error.payload.error), /sent nothing back/);
      assert.equal(ev.at(-1)?.kind, "turn.agent.done");
      assert.doesNotMatch(texts(ev), /never reached/);
      /* One try and two retries: the rest of the script is still there. */
      assert.equal(app.script.length, 2);
      app.script.length = 0;
    });
  } finally {
    await app.stop();
  }
  console.log(`e2e-stall: ${passed} passed`);
}

await main();
