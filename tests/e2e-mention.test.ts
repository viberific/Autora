/**
 * @Name in a message hands the chat to that colleague: it answers as the chat's own turn, in its own name, and keeps the
 * chat until the person takes it off or names another (chat.agent). Several named at once are each given the task in a chat
 * of their own, reporting here. A message with no @ goes to whoever holds the chat, and an address is not a mention.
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

    const made2 = await app.api("POST", "/api/agents", { name: "Archivist", role: "Records", when: "files and records" });
    assert.equal(made2.status, 200, JSON.stringify(made2.body));
    const as = (req: { system: string }) => /In this chat you are (\w+)/.exec(req.system)?.[1] ?? "Autora";
    const holder = (ev: { kind: string; payload: any }[]) => {
      const last = ev.filter((e) => e.kind === "chat.agent").at(-1);
      return last ? (last.payload.agent ? String(last.payload.name) : "Autora") : "Autora";
    };

    await test("@Name hands the chat to that agent: it answers this message itself, as the chat's own reply, in its own name", async () => {
      app.seen.length = 0;
      const who: string[] = [];
      app.decide = (req) => { who.push(as(req)); return { text: "The ledger balances to 412." }; };
      const s = await app.newSession("mention", "build");
      const ev = await app.turn(s, "@Bookkeeper does the ledger balance?");
      assert.equal(holder(ev), "Bookkeeper", "the chat now talks to Bookkeeper");
      const chat = ev.filter((e) => e.kind === "chat.agent").at(-1)!;
      assert.equal(chat.payload.role, "Accountant");
      assert.ok(chat.payload.look, "with its mark, for the pill and the reply");
      assert.deepEqual([...new Set(who)], ["Bookkeeper"], "every model call of the turn was the agent's");
      assert.match(ev.filter((e) => e.kind === "turn.agent.text").map((e) => String(e.payload.text)).join(""), /412/, "its answer is the reply, streamed");
      assert.equal(ev.filter((e) => e.kind === "agent.chime").length, 0, "no task card off to the side");
      assert.ok(!noteSeen(), "and nobody is told to hand it on");
      assert.equal(ev.filter((e) => e.kind === "turn.agent.done").length, 1, "the turn ends cleanly");
      app.decide = null;
    });

    await test("it sticks: the next messages are the agent's too, with the chat so far, until it is taken off", async () => {
      const who: string[] = [];
      app.decide = (req) => {
        who.push(as(req));
        return { text: req.last.includes("March") ? "The March invoices total 1,904." : "Noted." };
      };
      const s = await app.newSession("mention-sticks", "build");
      await app.turn(s, "what do the March invoices total?");
      await app.turn(s, "@Bookkeeper put that in the ledger");
      app.seen.length = 0;
      await app.turn(s, "and April?");
      assert.equal(as(app.seen[0]!), "Bookkeeper", "a message with no @ still goes to the agent holding the chat");
      assert.match(JSON.stringify(app.seen[0]!.messages), /March invoices total 1,904/, "which sees what Autora said before it");
      const off = await app.api("POST", `/api/sessions/${s}/agent`, { agent: null });
      assert.equal(off.status, 200);
      app.seen.length = 0;
      const ev = await app.turn(s, "thanks, anything else?");
      assert.equal(as(app.seen[0]!), "Autora", "taken off, the chat is Autora's again");
      assert.equal(holder(ev), "Autora");
      assert.equal(who[0], "Autora", "and the first message, before any @, was Autora's");
      app.decide = null;
    });

    await test("@ another agent swaps it; the same @ again changes nothing", async () => {
      app.decide = () => ({ text: "ok" });
      const s = await app.newSession("mention-swap", "build");
      await app.turn(s, "@Bookkeeper hello");
      await app.turn(s, "@Bookkeeper again");
      app.seen.length = 0;
      const ev = await app.turn(s, "@Archivist where are the 2025 records?");
      assert.equal(holder(ev), "Archivist");
      assert.equal(as(app.seen[0]!), "Archivist");
      assert.equal(ev.filter((e) => e.kind === "chat.agent").length, 2, "one change to Bookkeeper, one to Archivist");
      app.decide = null;
    });

    await test("an agent switched off lets go of the chat: Autora answers", async () => {
      const list = (await app.api("GET", "/api/agents")).body;
      const archivist = (list.agents ?? list).find((a: any) => a.name === "Archivist");
      app.decide = () => ({ text: "ok" });
      const s = await app.newSession("mention-off-holder", "build");
      await app.turn(s, "@Archivist hi");
      await app.api("PATCH", `/api/agents/${archivist.id}`, { enabled: false });
      app.seen.length = 0;
      await app.turn(s, "still there?");
      assert.equal(as(app.seen[0]!), "Autora");
      await app.api("PATCH", `/api/agents/${archivist.id}`, { enabled: true });
      app.decide = null;
    });

    await test("two agents named at once is a task for each, reported in the chat under their names", async () => {
      let tasks = 0;
      app.decide = (req) => {
        if (/You are (Bookkeeper|Archivist)/.test(req.last)) { tasks += 1; return { text: "Done my part." }; }
        return { text: "lead" };
      };
      const s = await app.newSession("mention-two", "build");
      const ev = await app.turn(s, "@Bookkeeper and @Archivist file the 2025 ledger");
      assert.equal(ev.filter((e) => e.kind === "agent.back").length, 2);
      assert.equal(tasks, 2);
      assert.equal(holder(ev), "Autora", "and neither takes the chat");
      app.decide = null;
    });

    await test("an agent whose run went down with a restart does not read as working for good", async () => {
      app.decide = (req) => (/You are (Bookkeeper|Archivist)/.test(req.last) ? { hang: true } : { text: "lead" });
      const s = await app.newSession("mention-restart", "build");
      await app.say(s, "@Bookkeeper and @Archivist reconcile the whole year");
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
