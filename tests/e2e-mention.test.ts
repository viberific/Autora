/**
 * @Name in a message: it goes straight to that colleague, with no round of the lead's in front of it. The agent is given
 * the message and the chat just before it, reports in the chat under its own name, and the turn ends when it has. A
 * message with no @ goes to the lead as ever, and an address is not a mention.
 *
 *   npx tsx tests/e2e-mention.test.ts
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
    const made = await app.api("POST", "/api/agents", { name: "Bookkeeper", role: "Accountant", when: "tax and ledgers" });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const noteSeen = () => app.seen.some((r) => JSON.stringify(r.messages).includes("addressed Bookkeeper directly with @"));

    await test("a message that names an agent goes straight to it: the lead is never asked, and the agent's report is the answer", async () => {
      app.seen.length = 0;
      let agentTask = "";
      let leadCalls = 0;
      app.decide = (req) => {
        if (req.last.includes("You are Bookkeeper")) {
          agentTask = req.last;
          return { text: "The ledger balances to 412." };
        }
        leadCalls += 1;
        return { text: "I am the lead and should not be here." };
      };
      const s = await app.newSession("mention", "build");
      const ev = await app.turn(s, "@Bookkeeper does the ledger balance?");
      const back = ev.filter((e) => e.kind === "agent.back").at(-1);
      assert.ok(back, "the agent reported before the turn ended");
      assert.match(String(back!.payload.reply), /412/, "in the chat, under its own name");
      assert.equal(leadCalls, 0, "the lead was never asked");
      assert.ok(!noteSeen(), "nor told to hand it on");
      assert.match(agentTask, /does the ledger balance\?/, "the agent got the person's own words");
      assert.ok(ev.some((e) => e.kind === "agent.chime"), "its card says it is on it");
      assert.equal(ev.filter((e) => e.kind === "turn.agent.text").length, 0, "and nobody retells the report");
      assert.equal(ev.filter((e) => e.kind === "turn.agent.done").length, 1, "the turn ends cleanly");
      app.decide = null;
    });

    await test("the agent is told what was said just before, since it has not seen the chat", async () => {
      app.seen.length = 0;
      let agentTask = "";
      app.decide = (req) => {
        if (req.last.includes("You are Bookkeeper")) { agentTask = req.last; return { text: "Done." }; }
        return { text: "The March invoices total 1,904." };
      };
      const s = await app.newSession("mention-context", "build");
      await app.turn(s, "what do the March invoices total?");
      await app.turn(s, "@Bookkeeper put that in the ledger");
      assert.match(agentTask, /put that in the ledger/);
      assert.match(agentTask, /March invoices total 1,904/, "the lead's earlier answer is in its brief");
      app.decide = null;
    });

    await test("when the agent fails, the chat is told why under its name", async () => {
      app.seen.length = 0;
      app.decide = (req) => {
        if (req.last.includes("You are Bookkeeper")) return { status: 400, error: "the ledger is locked" };
        return { text: "lead" };
      };
      const s = await app.newSession("mention-fail", "build");
      const ev = await app.turn(s, "@Bookkeeper check the ledger");
      const back = ev.filter((e) => e.kind === "agent.back").at(-1)!;
      assert.equal(back.payload.ok, false, "the report says it did not finish");
      assert.match(String(back.payload.reply), /the ledger is locked/, "and why");
      app.decide = null;
    });

    await test("an agent whose run went down with a restart does not read as working for good", async () => {
      app.decide = (req) => (req.last.includes("You are Bookkeeper") ? { hang: true } : { text: "lead" });
      const s = await app.newSession("mention-restart", "build");
      await app.say(s, "@Bookkeeper reconcile the whole year");
      await app.until(s, (e) => e.some((x) => x.kind === "agent.chime"), "the agent's card");
      app.decide = null;
      await app.restart();
      // Opening the chat (its socket) closes what nothing is running any more.
      const ws = new WebSocket(`${app.base.replace(/^http/, "ws")}/ws/${s}`);
      try {
        const ev = await app.until(s, (e) => e.some((x) => x.kind === "agent.back"), "the card to be closed");
        const back = ev.filter((e) => e.kind === "agent.back").at(-1)!;
        assert.equal(back.payload.ok, false);
        assert.match(String(back.payload.reply), /restarted/);
      } finally {
        ws.close();
      }
    });

    await test("when the agent cannot be started, the lead goes on and says so", async () => {
      const list = (await app.api("GET", "/api/agents")).body;
      const keeper = (list.agents ?? list).find((a: any) => a.name === "Bookkeeper");
      await app.api("PATCH", `/api/agents/${keeper.id}`, { enabled: false });
      app.seen.length = 0;
      app.decide = (req) => {
        if (req.messages.some((m) => m.role === "tool")) return { text: "Bookkeeper is switched off, so it could not open the ledger." };
        return { tools: [{ name: "agent_run", args: { agent: "Bookkeeper", task: "Check the ledger." } }] };
      };
      const s = await app.newSession("mention-off", "build");
      const ev = await app.turn(s, "@Bookkeeper check the ledger");
      assert.match(ev.filter((e) => e.kind === "turn.agent.text").map((e) => String(e.payload.text)).join(""), /could not open/);
      await app.api("PATCH", `/api/agents/${keeper.id}`, { enabled: true });
      app.decide = null;
    });

    await test("small talk in Agent mode is answered at once: no plan, no switch to build", async () => {
      app.seen.length = 0;
      app.script.push({ text: "Hi! Nothing queued on my side." });
      const s = await app.newSession("hello");
      await app.api("PATCH", `/api/sessions/${s}`, { mode: "agent" });
      const ev = await app.turn(s, "just saying hi");
      assert.equal(app.seen.length, 1, "one model call");
      assert.equal(ev.filter((e) => e.kind === "mode.switch").length, 0, "no plan phase to switch out of");
      assert.match(ev.filter((e) => e.kind === "turn.agent.text").map((e) => String(e.payload.text)).join(""), /Hi!/);
    });

    await test("a real task in Agent mode still starts by planning", async () => {
      app.seen.length = 0;
      app.script.push({ text: "On it." });
      const s = await app.newSession("task");
      await app.api("PATCH", `/api/sessions/${s}`, { mode: "agent" });
      const ev = await app.turn(s, "rename every file in the downloads folder by date");
      assert.equal(ev.filter((e) => e.kind === "mode.switch" && e.payload.to === "plan").length, 1);
    });

    await test("no @, no note; an address is not a mention", async () => {
      for (const text of ["does the ledger balance?", "mail bob@Bookkeeper.com the ledger"]) {
        app.seen.length = 0;
        app.script.push({ text: "ok" });
        const s = await app.newSession("plain", "build");
        await app.turn(s, text);
        assert.ok(!noteSeen(), `"${text}" should not route to the agent`);
      }
    });
  } finally {
    await app.stop();
  }
  console.log(`\n${passed} passed`);
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
