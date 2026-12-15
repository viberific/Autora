/**
 * Automatic's router, end to end: the real server, a scripted model (server/router.ts).
 *
 * Checked: each turn records the gear it chose (Fast for a small edit, Thinking hard when asked), a level the person
 * pins in the chat holds over what the message says, a turn whose tools keep failing thinks harder from the next round,
 * and when the provider Automatic chose is out of quota the turn moves to the next one and says so -- once: a provider named
 * in Settings that runs out or stops answering moves the same way, and the same outage is not said again in another chat.
 *
 *   npx tsx tests/e2e-router.test.ts
 */
import assert from "node:assert/strict";
import { startApp, type App, type Ev, type Seen } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const routes = (events: Ev[]) => events.filter((e) => e.kind === "turn.route").map((e) => e.payload as { gear: string; reason: string; pinned: boolean; why?: string; provider: string });

async function main() {
  /* A model that says nothing for two seconds has gone quiet (server/modelprofile.ts quietLimits). */
  const app: App = await startApp({ env: { DEEPSEEK_API_KEY: "sk-test", AUTORA_MODEL_WAIT_S: "2", AUTORA_MODEL_IDLE_S: "2" } });
  try {
    const s = await app.newSession("Router", "build");

    await test("a small edit is Fast; asked to think, it thinks hard", async () => {
      app.decide = () => ({ text: "Done." });
      const fast = routes(await app.turn(s, "rename the file to notes.md"));
      assert.equal(fast.at(-1)?.gear, "fast");
      assert.equal(fast.at(-1)?.reason, "a small edit");
      const deep = routes(await app.turn(s, "think hard about how we should price the product"));
      assert.equal(deep.at(-1)?.gear, "deep");
    });

    await test("a level pinned in the chat holds over the message", async () => {
      assert.equal((await app.api("PATCH", `/api/sessions/${s}`, { effort: "off" })).status, 200);
      app.decide = () => ({ text: "Done." });
      const r = routes(await app.turn(s, "think hard about the architecture"));
      assert.deepEqual([r.at(-1)?.gear, r.at(-1)?.pinned], ["fast", true]);
      assert.equal((await app.api("PATCH", `/api/sessions/${s}`, { effort: null })).status, 200);
      assert.equal((await app.api("PATCH", `/api/sessions/${s}`, { effort: "max" })).status, 400, "only the known levels");
    });

    await test("tools failing in a turn step it up from the next round, and the step is recorded", async () => {
      let n = 0;
      app.decide = (req: Seen) => {
        if (req.tools.length === 0) return { text: "SKIP" };
        n += 1;
        return n === 1
          ? { tools: [{ name: "read_file", args: { path: "no-such-file-1.txt" } }, { name: "read_file", args: { path: "no-such-file-2.txt" } }] }
          : { text: "Those files are not there." };
      };
      const r = routes(await app.turn(s, "rename the old notes file"));
      assert.equal(r[0]?.gear, "fast", JSON.stringify(r));
      const step = r.find((x) => x.why === "step");
      assert.ok(step, `a step up is recorded: ${JSON.stringify(r)}`);
      assert.notEqual(step.gear, "fast");
      assert.match(step.reason, /^stepped up/);
    });

    await test("Automatic moves to the next provider when the one it chose is out of quota", async () => {
      const set = await app.api("PATCH", "/api/settings", {
        provider: "auto",
        models: { deepseek: "fake-ds", local: "fake-1" },
        base_urls: { deepseek: app.modelUrl },
      });
      assert.equal(set.status, 200, JSON.stringify(set.body));
      const asked: string[] = [];
      app.decide = (req: Seen) => {
        if (req.tools.length === 0) return { text: "SKIP" };
        asked.push(req.model);
        return req.model === "fake-ds" ? { status: 429, error: "You exceeded your current quota, please check your plan and billing details." } : { text: "Answered." };
      };
      const t = await app.newSession("Failover", "build");
      const events = await app.turn(t, "write a short note about cats");
      assert.deepEqual(asked.slice(0, 2), ["fake-ds", "fake-1"], `DeepSeek first, then the next: ${asked.join(", ")}`);
      const moved = events.find((e) => e.kind === "system.log" && /this chat moved to/i.test(String(e.payload.message)));
      assert.ok(moved, "the move is said in the thread");
      assert.match(String(moved.payload.message), /DeepSeek is out of quota or credit/);
      assert.ok(!moved.payload.quiet, "the first time, in the thread itself");
      assert.ok(events.some((e) => e.kind === "turn.agent.text" && /Answered/.test(String(e.payload.text))), "the turn is answered");
      assert.equal(events.filter((e) => e.kind === "system.error").length, 0, "no error reached the thread");
      // The next turn starts on the provider that answered: DeepSeek is set aside for a while.
      asked.length = 0;
      await app.turn(t, "and another about dogs");
      assert.equal(asked[0], "fake-1", asked.join(", "));
    });

    await test("a provider named in Settings that stops responding is stood in for, and an outage already said is not said again", async () => {
      const set = await app.api("PATCH", "/api/settings", { provider: "deepseek" });
      assert.equal(set.status, 200, JSON.stringify(set.body));
      const asked: string[] = [];
      app.decide = (req: Seen) => {
        if (req.tools.length === 0) return { text: "SKIP" };
        asked.push(req.model);
        return req.model === "fake-ds" ? { status: 429, error: "You exceeded your current quota, please check your plan and billing details." } : { text: "Answered." };
      };
      /* Still out from the last test: a new chat goes straight to the stand-in, and the thread is told nothing again. */
      const u = await app.newSession("Named", "build");
      let events = await app.turn(u, "write a line about owls");
      assert.equal(asked[0], "fake-1", asked.join(", "));
      const said = (evs: Ev[]) => evs.filter((e) => (e.kind === "system.log" && !e.payload.quiet && /DeepSeek/.test(String(e.payload.message))) || e.kind === "system.error");
      assert.deepEqual(said(events), [], "said once, in the other chat");
      /* Checked in Settings, it is tried again; it fails the same way: moved again, quietly. */
      assert.equal((await app.api("POST", "/api/providers/deepseek/test")).status, 200);
      asked.length = 0;
      events = await app.turn(u, "and one about larks");
      assert.deepEqual(asked.slice(0, 2), ["fake-ds", "fake-1"], asked.join(", "));
      assert.deepEqual(said(events), [], "the same outage, not said again");
      assert.ok(events.some((e) => e.kind === "system.log" && e.payload.quiet && /this chat moved/.test(String(e.payload.message))), "the line under the thread still says it");
      /* It answers again, then goes quiet: a new outage, said once, and the turn moves on rather than waiting it out. */
      assert.equal((await app.api("POST", "/api/providers/deepseek/test")).status, 200);
      app.decide = (req: Seen) => (req.tools.length === 0 ? { text: "SKIP" } : (asked.push(req.model), { text: "Answered." }));
      await app.turn(u, "one about wrens");
      app.decide = (req: Seen) => {
        if (req.tools.length === 0) return { text: "SKIP" };
        asked.push(req.model);
        return req.model === "fake-ds" ? { hang: true } : { text: "Answered." };
      };
      asked.length = 0;
      const v = await app.newSession("Quiet", "build");
      events = await app.turn(v, "one about finches");
      assert.deepEqual(asked.slice(0, 2), ["fake-ds", "fake-1"], `one stall, then the next: ${asked.join(", ")}`);
      const quiet = said(events);
      assert.equal(quiet.length, 1, JSON.stringify(quiet));
      assert.match(String(quiet[0]!.payload.message), /DeepSeek is not responding, so this chat moved to Local/);
      assert.ok(events.some((e) => e.kind === "turn.agent.text" && /Answered/.test(String(e.payload.text))));
      assert.equal((await app.api("PATCH", "/api/settings", { provider: "auto" })).status, 200);
    });

    await test("Automatic's models by task: a small edit runs on the quick-tasks model, \"think hard\" on the hard-tasks one, within the cost rules", async () => {
      /* A named provider has one model: no roles behind it. */
      const named = await app.api("PATCH", "/api/settings", { provider: "local", models: { local: "fake-1" } });
      assert.equal(named.status, 200, JSON.stringify(named.body));
      assert.equal((named.body as { catalog: Array<Record<string, unknown>> }).catalog.find((c) => c.id === "local")?.quick_model, undefined);
      const set = await app.api("PATCH", "/api/settings", {
        provider: "auto",
        auto_roles: { quick: { provider: "local", model: "fake-quick" }, hard: { provider: "local", model: "fake-hard" } },
      });
      assert.equal(set.status, 200, JSON.stringify(set.body));
      type Role = { provider: string; model: string; chosen: boolean };
      const roles = (set.body as { auto_roles: Record<string, Role> }).auto_roles;
      assert.deepEqual([roles.quick?.model, roles.quick?.chosen, roles.hard?.model, roles.hard?.chosen], ["fake-quick", true, "fake-hard", true], "saved and read back");
      assert.equal(roles.background?.chosen, false, "the rest stay Automatic's");
      const asked: string[] = [];
      app.decide = (req: Seen) => { if (req.tools.length > 0) asked.push(req.model); return req.tools.length === 0 ? { text: "SKIP" } : { text: "Done." }; };
      const t = await app.newSession("By task", "build");
      const quick = routes(await app.turn(t, "rename the file to notes.md"));
      assert.equal(asked.at(-1), "fake-quick", asked.join(", "));
      assert.match(quick.at(-1)?.reason ?? "", /your model for quick tasks/);
      await app.turn(t, "think hard about how we should price the product");
      assert.equal(asked.at(-1), "fake-hard", asked.join(", "));
      /* The harness's chat is already past the router's hold size (its instructions and tools): the cost rules hold. Work
         one gear away keeps the gear, and so the model, rather than re-reading the chat. */
      const third = routes(await app.turn(t, "write a function that parses the config and add unit tests for it"));
      assert.equal(asked.at(-1), "fake-hard", asked.join(", "));
      assert.match(third.at(-1)?.reason ?? "", /kept as before: switching would re-read/);
      /* A small edit now moves the thinking (three gears away), but not down to the cheaper model while this one's cache is
         warm: the re-read, and the one back, would cost more than it saves. The pill says so. */
      const fourth = routes(await app.turn(t, "rename the file to todo.md"));
      assert.equal(fourth.at(-1)?.gear, "fast");
      assert.equal(asked.at(-1), "fake-hard", asked.join(", "));
      assert.match(fourth.at(-1)?.reason ?? "", /kept fake-hard: moving to fake-quick would re-read the \d+k-token chat without its cache/);
      const reset = await app.api("PATCH", "/api/settings", { provider: "auto", auto_roles: { quick: null, hard: { provider: "local", model: "" } } });
      assert.equal(reset.status, 200);
      const back = (reset.body as { auto_roles: Record<string, Role> }).auto_roles;
      assert.deepEqual([back.quick?.chosen, back.hard?.chosen], [false, false], "given back to Automatic");
    });

    await test("/model moves one chat to a model and says so, and /clear starts it over with its settings", async () => {
      const list = await app.api("GET", "/api/models/available");
      const models = (list.body as { models: Array<{ provider: string; model: string }> }).models;
      assert.ok(models.some((m) => m.provider === "local" && m.model === "fake-1"), JSON.stringify(models));
      assert.ok(models.some((m) => m.provider === "deepseek"), "every provider that can answer is listed");
      const w = await app.newSession("Pinned", "build");
      assert.equal((await app.api("PATCH", `/api/sessions/${w}`, { model: { provider: "no-such", model: "x" } })).status, 400);
      const set = await app.api("PATCH", `/api/sessions/${w}`, { model: { provider: "local", model: "fake-1" }, effort: "high" });
      assert.equal(set.status, 200, JSON.stringify(set.body));
      assert.deepEqual((set.body as { model: unknown }).model, { provider: "local", model: "fake-1" });
      const asked: string[] = [];
      app.decide = (req: Seen) => { if (req.tools.length > 0) asked.push(req.model); return req.tools.length === 0 ? { text: "SKIP" } : { text: "Hi." }; };
      const events = await app.turn(w, "hello there");
      assert.equal(asked[0], "fake-1");
      assert.ok(events.some((e) => e.kind === "context.note" && /This chat now uses/.test(String(e.payload.text))), "the switch is said");
      const cleared = await app.api("POST", `/api/sessions/${w}/clear`);
      assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
      const fresh = (cleared.body as { id: string }).id;
      assert.notEqual(fresh, w);
      const listed = ((await app.api("GET", "/api/sessions")).body as Array<{ id: string; model: unknown; effort: unknown }>);
      const row = listed.find((x) => x.id === fresh);
      assert.deepEqual([row?.model, row?.effort], [{ provider: "local", model: "fake-1" }, "high"], "the new chat keeps the model and the level");
      assert.ok(listed.some((x) => x.id === w), "the old chat is kept");
      // Off a model with no per-token charge onto a billed one: asked first, and nothing changes until confirmed.
      const dear = { provider: "deepseek", model: "deepseek-v4-pro" };
      const ask = await app.api("PATCH", `/api/sessions/${w}`, { model: dear });
      assert.equal(ask.status, 409, JSON.stringify(ask.body));
      assert.match(String((ask.body as { warning?: { text?: string } }).warning?.text), /DeepSeek V4 Pro on DeepSeek is billed for every message/);
      const still = ((await app.api("GET", "/api/sessions")).body as Array<{ id: string; model: unknown }>).find((x) => x.id === w);
      assert.deepEqual(still?.model, { provider: "local", model: "fake-1" }, "a refused switch changes nothing");
      const yes = await app.api("PATCH", `/api/sessions/${w}`, { model: dear, confirm: true });
      assert.equal(yes.status, 200, JSON.stringify(yes.body));
      assert.deepEqual((yes.body as { model: unknown }).model, dear);
      assert.equal((await app.api("PATCH", `/api/sessions/${w}`, { model: null })).status, 200);
    });
  } finally {
    await app.stop();
  }
  console.log(`\n${passed} passed, 0 failed`);
}

void main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
