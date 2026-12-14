/**
 * Automatic never moves a chat on its own to a model that costs much more (server.ts priceHold, server/router.ts
 * switchCost). A cheap provider has been answering; it runs out of quota; the next provider Automatic would use costs
 * about eight times as much per token. The turn does not go there: it says why and how to choose it anyway (/model).
 *
 *   npx tsx tests/e2e-pricehold.test.ts
 */
import assert from "node:assert/strict";
import { startApp, type App, type Seen } from "./e2e-harness";

async function main() {
  const app: App = await startApp({ env: { DEEPSEEK_API_KEY: "sk-test", OPENAI_API_KEY: "sk-test" } });
  try {
    const set = await app.api("PATCH", "/api/settings", {
      provider: "auto",
      models: { deepseek: "deepseek-flash", openai: "gpt-4o" },
      base_urls: { deepseek: app.modelUrl, openai: app.modelUrl },
    });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    const asked: string[] = [];
    let out = false;
    app.decide = (req: Seen) => {
      if (req.tools.length === 0) return { text: "SKIP" };
      asked.push(req.model);
      return req.model === "deepseek-flash" && out
        ? { status: 429, error: "You exceeded your current quota, please check your plan and billing details." }
        : { text: "Answered." };
    };
    const s = await app.newSession("Price hold", "build");
    await app.turn(s, "write a short note about cats");
    assert.equal(asked[0], "deepseek-flash", `the cheaper key answers first: ${asked.join(", ")}`);

    out = true;
    asked.length = 0;
    const events = await app.turn(s, "and another about dogs");
    assert.ok(!asked.includes("gpt-4o"), `the dearer model is never asked on its own: ${asked.join(", ")}`);
    const said = events.find((e) => e.kind === "system.error" && /did not move this chat there on its own/.test(String(e.payload.error)));
    assert.ok(said, "the hold is said in the thread");
    assert.match(String(said.payload.error), /costs 8.3× as much per token/);
    assert.match(String(said.payload.error), /\/model/);
    console.log("  ok  Automatic holds a chat back from a model that costs much more, and says how to choose it");

    // The next turn is held too, with the reason as its reply, until the person chooses.
    asked.length = 0;
    const next = await app.turn(s, "one about birds");
    assert.ok(!asked.includes("gpt-4o"), asked.join(", "));
    assert.ok(next.some((e) => e.kind === "turn.agent.text" && /did not move this chat there on its own/.test(String(e.payload.text))),
      "the held turn's reply says why");
    console.log("  ok  the next turn stays held and says why");

    // Choosing it with /model (confirmed) moves the chat there.
    const pick = await app.api("PATCH", `/api/sessions/${s}`, { model: { provider: "openai", model: "gpt-4o" }, confirm: true });
    assert.equal(pick.status, 200, JSON.stringify(pick.body));
    asked.length = 0;
    await app.turn(s, "one about fish");
    assert.equal(asked[0], "gpt-4o", asked.join(", "));
    console.log("  ok  chosen with /model, the chat moves there");
  } finally {
    await app.stop();
  }
  console.log("\n3 passed, 0 failed");
}

void main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
