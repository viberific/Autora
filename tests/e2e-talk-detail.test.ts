/**
 * Talk mode answers in two layers: a line or two that is said out loud, and under it, folded, the whole written answer,
 * which is shown and never said. The real server and a scripted model; what is checked is the log (the spoken line is
 * turn.agent.text, the written answer turn.agent.detail), what derive() makes of it for the thread, and what the model is
 * shown of it the next turn.
 *
 * Both ways a spoken turn is answered: by the provider's own model, when it has no fast model for talk mode, and by the
 * fast model handing the work to the reasoning model (think_longer) and saying what it found.
 *
 *   npx tsx tests/e2e-talk-detail.test.ts
 */
import assert from "node:assert/strict";
import { startApp, turnStart, type App, type Ev, type Seen } from "./e2e-harness";
import { derive } from "../src/lib/derive";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** A written answer: a list, code and a path, nothing to read out word for word. */
const LONG =
  "Here is what I found in the settings:\n\n" +
  "- The port is set in `server/state.ts` as 8817.\n" +
  "- The address it listens on is 127.0.0.1 unless AUTORA_HOST says otherwise.\n\n" +
  "I changed nothing; say the word and I will move it.";
const SPOKEN = "It listens on port 8817, and I changed nothing.";

/** The voice is asked for a line about finished work: that request, not the answer itself. */
const voiceAnswer = (req: Seen) => /The work on their question is finished/.test(req.system);
const voiceStarted = (req: Seen) => /You have just handed the question to the reasoning model/.test(req.system);
const voiceProgress = (req: Seen) => /The reasoning model is working on the person's question/.test(req.system);
const guardOk = (req: Seen) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : null);

const spoken = (app: App, s: string, text: string) => app.api("POST", `/api/sessions/${s}/message`, { text, spoken: true });
const finished = (app: App, s: string, n: number) =>
  app.until(s, (e) => e.filter((x) => x.kind === "turn.agent.done").length >= n, `turn ${n} to end`);
const after = (ev: Ev[], seq: number) => ev.filter((e) => e.seq > seq);
const said = (ev: Ev[]) => ev.filter((e) => e.kind === "turn.agent.text").map((e) => String(e.payload.text)).join("");
const details = (ev: Ev[]) => ev.filter((e) => e.kind === "turn.agent.detail").map((e) => String(e.payload.text));
const replies = (ev: Ev[]) => derive(ev as any).buckets.flatMap((b) => b.cells).filter((c: any) => c.kind === "reply").map((c: any) => c.turn);
const lastSeq = (ev: Ev[]) => ev[ev.length - 1]?.seq ?? 0;

async function ownModel() {
  /* The harness's provider is the local server with one model and no fast model named: the provider's own model answers. */
  const app = await startApp();
  try {
    app.decide = (req) => {
      const g = guardOk(req);
      if (g) return g;
      if (voiceAnswer(req)) return { text: SPOKEN };
      if (/marker-short/.test(req.last)) return { text: "It is ten past four." };
      if (/marker-long/.test(req.last)) return { text: LONG };
      if (/marker-next/.test(req.last)) return { text: "Noted." };
      return { text: "ok" };
    };

    await test("a short answer is said as it is, with nothing folded under it", async () => {
      const s = await app.newSession("short", "build");
      await spoken(app, s, "what time is it marker-short");
      const ev = await finished(app, s, 1);
      assert.equal(said(ev).trim(), "It is ten past four.");
      assert.deepEqual(details(ev), [], "nothing more to show");
      assert.equal(app.seen.filter(voiceAnswer).length, 0, "and no second call to say it");
    });

    await test("a long answer is said in a line or two; the whole of it is folded under that line", async () => {
      const s = await app.newSession("long", "build");
      await spoken(app, s, "where does it listen marker-long");
      const ev = await finished(app, s, 1);
      assert.equal(said(ev).trim(), SPOKEN, "what is said is the short line");
      assert.ok(!said(ev).includes("server/state.ts"), "the written answer is never said");
      assert.deepEqual(details(ev), [LONG], "the written answer is there, whole");
      const [reply] = replies(ev);
      assert.equal(reply.text.trim(), SPOKEN);
      assert.equal(reply.detail, LONG, "the thread folds it under the spoken line");

      app.seen.length = 0;
      const before = lastSeq(ev);
      await app.say(s, "thanks marker-next");
      const next = await app.until(s, (e) => after(e, before).some((x) => x.kind === "turn.agent.done"), "the next turn");
      assert.equal(said(after(next, before)).trim(), "Noted.");
      const asked = app.seen.find((r) => /marker-next/.test(r.last))!;
      const history = asked.messages.filter((m) => m.role === "assistant").map((m) => JSON.stringify(m.content)).join("\n");
      assert.ok(history.includes("server/state.ts"), "the next turn's model is shown the written answer too");
    });

    await test("a typed turn is unchanged: the answer is the reply, with nothing folded", async () => {
      const s = await app.newSession("typed", "build");
      const ev = await app.turn(s, "where does it listen marker-long");
      assert.equal(said(ev), LONG);
      assert.deepEqual(details(ev), []);
    });
  } finally {
    await app.stop();
  }
}

async function handedOver() {
  const FAST = "talk-fast";
  const MAIN = "main-x";
  const app = await startApp({ env: { DEEPSEEK_API_KEY: "sk-test" } });
  try {
    const set = await app.api("PATCH", "/api/settings", {
      provider: "auto",
      models: { deepseek: MAIN },
      base_urls: { deepseek: app.modelUrl },
      auto_roles: { talk: { provider: "deepseek", model: FAST } },
    });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    let workerSteps = 0;
    let progress = 0;
    app.decide = (req) => {
      const g = guardOk(req);
      if (g) return g;
      if (voiceAnswer(req)) return { text: SPOKEN };
      if (voiceStarted(req)) return { text: "Let me look into that." };
      /* A line about the first step, and nothing worth saying about the second. */
      if (voiceProgress(req)) return { text: (progress += 1) === 1 ? "I'm reading the settings now." : "NOTHING" };
      if (req.tools.includes("think_longer") && turnStart(req)) {
        return { text: "One moment.", tools: [{ name: "think_longer", args: { task: "find the port" } }] };
      }
      if (req.model === MAIN && req.tools.length > 0) {
        workerSteps += 1;
        if (workerSteps === 1) return { text: "I'll read the settings.", tools: [{ name: "terminal", args: { command: "echo one" } }] };
        if (workerSteps === 2) return { text: "Now the address.", tools: [{ name: "terminal", args: { command: "echo two" } }] };
        return { text: LONG };
      }
      return { text: "ok" };
    };

    await test("handed over: what the reasoning model wrote is folded under the line said about it, never said", async () => {
      const s = await app.newSession("handed", "build");
      await spoken(app, s, "where does it listen");
      const ev = await finished(app, s, 1);
      assert.equal(workerSteps, 3, "the reasoning model did the work");
      const out = said(ev);
      for (const line of ["One moment.", "Let me look into that.", "I'm reading the settings now.", SPOKEN]) {
        assert.ok(out.includes(line), `${line} in ${out}`);
      }
      assert.ok(!/server\/state\.ts|read the settings\.|Now the address/.test(out), "what the reasoning model wrote is never said");
      assert.ok(!/NOTHING/.test(out), "a voice with nothing to say says nothing, not the word");
      /* The second step's writing had no line of its own, so it waits for the next line that is said. */
      assert.deepEqual(details(ev), ["I'll read the settings.", `Now the address.\n\n${LONG}`]);
      const shown = replies(ev).filter((r) => r.detail);
      assert.deepEqual(shown.map((r) => r.text.trim()), ["I'm reading the settings now.", SPOKEN]);
    });
  } finally {
    await app.stop();
  }
}

async function main() {
  await ownModel();
  await handedOver();
  console.log(`e2e-talk-detail: ${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
