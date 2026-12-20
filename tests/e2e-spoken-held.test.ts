/**
 * Live mode starts the work before the person has finished talking: a finished sentence is sent at once, marked
 * provisional, and the turn runs, but nothing it would do happens, and the thread does not show it, until the page says
 * the person finished. If they carry on, it is withdrawn: stopped, out of the thread and out of what the model is shown
 * next. A scripted model; what is checked is the log and what the model was told.
 *
 *   npx tsx tests/e2e-spoken-held.test.ts
 */
import assert from "node:assert/strict";
import { startApp, sleep, turnStart, type App, type Ev } from "./e2e-harness";
import { derive } from "../src/lib/derive";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const guardOk = (req: { system: string }) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : null);
const ran = (ev: Ev[], marker: string) => ev.some((e) => e.kind === "tool.call" && String(e.payload.args?.command ?? "").includes(marker));
const done = (ev: Ev[]) => ev.filter((e) => e.kind === "turn.agent.done").length;
const prompts = (ev: Ev[]) => derive(ev as any).buckets.map((b) => b.prompt).filter(Boolean);

async function main() {
  const app: App = await startApp();
  try {
    /* Every turn: run a command named after what was asked, then say so. */
    app.decide = (req) => {
      const g = guardOk(req);
      if (g) return g;
      if (turnStart(req)) {
        const marker = /marker-(\w+)/.exec(req.last)?.[1] ?? "none";
        return { text: "Checking.", tools: [{ name: "terminal", args: { command: `echo ran-${marker}` } }] };
      }
      return { text: " Done." };
    };
    const send = (s: string, text: string, provisional?: string) =>
      app.api("POST", `/api/sessions/${s}/message`, { text, spoken: true, ...(provisional ? { provisional } : {}) });
    const settle = (s: string, id: string, go: boolean) => app.api("POST", `/api/sessions/${s}/spoken`, { id, go });

    await test("a sentence sent early is worked on, but nothing runs and nothing shows until the person finishes", async () => {
      const s = await app.newSession("held", "build");
      await send(s, "please check marker-alpha", "say-alpha");
      /* The model has answered with a call; the call waits. */
      let ev = await app.until(s, (e) => e.some((x) => x.kind === "turn.agent.text"), "the answer to start");
      await sleep(700);
      ev = await app.events(s);
      assert.ok(!ran(ev, "ran-alpha"), "no tool runs while the person may still be talking");
      assert.deepEqual(prompts(ev), [], "the thread does not show it yet");
      const r = await settle(s, "say-alpha", true);
      assert.equal(r.body.held, true);
      ev = await app.until(s, (e) => done(e) >= 1, "the turn to finish");
      assert.ok(ran(ev, "ran-alpha"), "the call runs once they have finished");
      assert.ok(ev.some((e) => e.kind === "turn.spoken.go" && e.payload.id === "say-alpha"));
      assert.deepEqual(prompts(ev), ["please check marker-alpha"], "and the thread shows it");
    });

    await test("carrying on talking withdraws it: stopped, nothing run, gone from the thread and from the model's history", async () => {
      const s = await app.newSession("withdrawn", "build");
      await send(s, "the first half marker-beta", "say-beta");
      await app.until(s, (e) => e.some((x) => x.kind === "turn.agent.text"), "the answer to start");
      await settle(s, "say-beta", false);
      let ev = await app.until(s, (e) => done(e) >= 1, "the withdrawn turn to end");
      assert.ok(!ran(ev, "ran-beta"), "nothing it would have done ran");
      assert.ok(ev.some((e) => e.kind === "turn.withdrawn"), "the log says it was taken back");
      assert.ok(!ev.some((e) => e.kind === "turn.agent.text" && /Stopped\./.test(String(e.payload.text))), "and says nothing about being stopped");

      app.seen.length = 0;
      await send(s, "the first half and the rest marker-gamma");
      ev = await app.until(s, (e) => done(e) >= 2, "the whole of it to be answered");
      assert.ok(ran(ev, "ran-gamma"));
      assert.deepEqual(prompts(ev), ["the first half and the rest marker-gamma"], "only the whole of it is in the thread");
      const asked = app.seen.find((r) => turnStart(r) && /marker-gamma/.test(r.last))!;
      const users = asked.messages.filter((m) => m.role === "user").map((m) => JSON.stringify(m.content));
      assert.ok(!users.some((u) => /marker-beta/.test(u)), "the half that was taken back is not in what the model is shown");
    });

    await test("a newer message withdraws one still held, so only the whole of it is answered", async () => {
      const s = await app.newSession("newer", "build");
      await send(s, "open the marker-delta", "say-delta");
      await app.until(s, (e) => e.some((x) => x.kind === "turn.user"), "the first message");
      await send(s, "open the file in full please marker-epsilon", "say-epsilon");
      await sleep(400);
      await settle(s, "say-epsilon", true);
      const ev = await app.until(s, (e) => ran(e, "ran-epsilon") && done(e) >= 2, "the whole of it to be answered");
      assert.ok(!ran(ev, "ran-delta"), "the first half never ran");
      assert.deepEqual(prompts(ev), ["open the file in full please marker-epsilon"]);
    });

    await test("taken back at once, only the whole of it is answered", async () => {
      const s = await app.newSession("early", "build");
      await send(s, "slow one marker-zeta", "say-zeta");
      await settle(s, "say-zeta", false);
      await send(s, "slow one and more marker-eta");
      await app.until(s, (e) => ran(e, "ran-eta") && e.some((x) => x.kind === "turn.agent.done" && x.seq > e.find((y) => /marker-eta/.test(String(y.payload.text ?? "")))!.seq), "the whole of it to be answered");
      await sleep(300);
      const after = await app.events(s);
      assert.ok(!ran(after, "ran-zeta"));
      assert.deepEqual(prompts(after), ["slow one and more marker-eta"]);
    });

    await test("a page that never says is taken to have finished, after a while", async () => {
      // Not waited out here (twelve seconds): the settle route answers for an id it does not hold, without failing.
      const s = await app.newSession("unknown", "build");
      const r = await settle(s, "say-nobody", true);
      assert.equal(r.status, 200);
      assert.equal(r.body.held, false);
    });
  } finally {
    await app.stop();
  }
  console.log(`e2e-spoken-held: ${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
