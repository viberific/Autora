/**
 * Lazy MCP servers: a sleeping server keeps its tools, and a call wakes it.
 *
 *   npx tsx tests/mcp-lazy.test.ts
 *
 * The rule this file exists to protect: a server whose process is not running
 * must still be in the model's tool schema, or the capability disappears
 * silently. So the assertions are about mcpTools() (the schema) as much as
 * about the call.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  MCP_IDLE_DROP_MS, callMcpTool, connect, disconnect, dropIdle, mcpTools,
  resume, setToolCacheFile, statusOf, toolName, type McpServerConfig,
} from "../server/mcp";
import { availableTools, findTool } from "../server/tools";

const fixture = path.join(import.meta.dirname, "fixtures", "mcp-echo-server.mjs");
const cfg: McpServerConfig = {
  id: "lz1", name: "Lazy Echo", transport: "stdio",
  command: process.execPath, args: [fixture], enabled: true,
};
const names = () => mcpTools().map((t) => t.name).sort();
const ADD = toolName("Lazy Echo", "add");

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-lazy-"));
  const cacheFile = path.join(dir, "mcp-tool-cache.json");
  setToolCacheFile(cacheFile);

  // ---------------------------------------------------------------- awake --
  await connect(cfg);
  assert.equal(statusOf("lz1").status, "connected", statusOf("lz1").error ?? "");
  assert.deepEqual(names(), [ADD, toolName("Lazy Echo", "shout")]);
  assert.ok(fs.existsSync(cacheFile), "its tools are written to the cache as soon as they are listed");
  const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
  assert.equal(cached.lz1.tools.length, 2);
  assert.equal(cached.lz1.tools[0].parameters.type, "object");
  console.log("  ok  a connected server's tools are cached to disk");

  // -------------------------------------------------------------- asleep --
  const slept = await dropIdle(Date.now() + MCP_IDLE_DROP_MS + 1000);
  assert.deepEqual(slept, ["lz1"], "idle drop closes the process");
  const asleep = statusOf("lz1");
  assert.equal(asleep.status, "sleeping");
  assert.equal(asleep.connected_at, null);
  assert.deepEqual(asleep.tools.map((t) => t.name).sort(), ["add", "shout"], "status still lists them");
  assert.deepEqual(names(), [ADD, toolName("Lazy Echo", "shout")], "tools stay in the schema while asleep");
  const spec = mcpTools().find((t) => t.name === ADD);
  assert.equal(spec?.parameters.type, "object");
  assert.ok(spec?.parameters.properties?.a, "with their real parameters, or the model cannot call them");
  const offered = (await availableTools()).map((t) => t.name);
  assert.ok(offered.includes(ADD), "and are offered to the model with the built-in tools");
  assert.ok(findTool(ADD), "the dispatcher can still resolve them");
  console.log("  ok  a sleeping server is still advertised, with its schema, and runs no process");

  // ---------------------------------------------------------------- wake --
  const woke = await callMcpTool(ADD, { a: 2, b: 40 });
  assert.deepEqual(woke, { ok: true, text: "42" });
  assert.equal(statusOf("lz1").status, "connected", "the call started it");
  assert.deepEqual(await callMcpTool(toolName("Lazy Echo", "shout"), { text: "hi" }), { ok: true, text: "HI" });
  console.log("  ok  a call on a sleeping server wakes it and succeeds");

  // ------------------------------------------------- a fresh start, asleep --
  await disconnect("lz1");
  resume([{ ...cfg, name: "Lazy Echo" }]);
  const restored = statusOf("lz1");
  assert.equal(restored.status, "sleeping", "a known server comes up asleep, not started");
  assert.equal(restored.version, "1.2.3");
  assert.deepEqual(restored.tools.map((t) => t.name).sort(), ["add", "shout"]);
  assert.deepEqual(names(), [ADD, toolName("Lazy Echo", "shout")]);
  assert.deepEqual(await callMcpTool(ADD, { a: 20, b: 22 }), { ok: true, text: "42" });
  console.log("  ok  after a restart the cached tools are offered at once, and the first call still works");

  // ------------------------------------------------------- a failed wake --
  await disconnect("lz1");
  const dead: McpServerConfig = { ...cfg, id: "lz2", name: "Dead Echo", command: "/nonexistent/binary" };
  /* The cache is what a server that worked yesterday looks like; this one is
     gone today. The tools must survive the failure. */
  // The cache a server that worked yesterday looks like: real tool names, for
  // this server. This one's command is gone today, so the wake must fail.
  fs.writeFileSync(cacheFile, JSON.stringify({
    lz2: {
      tools: cached.lz1.tools.map((t: any) => ({
        ...t, server: "lz2", name: toolName("Dead Echo", t.remote),
        description: t.description.replace("Lazy Echo", "Dead Echo"),
      })),
      savedAt: Date.now(),
    },
  }));
  resume([dead]);
  assert.equal(statusOf("lz2").status, "sleeping");
  const failed = await callMcpTool(toolName("Dead Echo", "add"), { a: 1, b: 1 });
  assert.equal(failed.ok, false);
  assert.match(failed.text, /Starting Dead Echo failed/);
  assert.match(failed.text, /Reconnect/);
  assert.equal(statusOf("lz2").status, "sleeping", "a failed wake does not drop the server's tools");
  assert.ok(statusOf("lz2").error, "and says why on the Integrations page");
  assert.ok(names().includes(toolName("Dead Echo", "add")), "the schema keeps it");
  console.log("  ok  a failed wake returns a clear error and takes no capability away");

  // ------------------------------------------------------------- switched --
  await connect({ ...dead, id: "lz3", name: "Off Echo", enabled: false });
  assert.equal(statusOf("lz3").status, "off");
  resume([{ ...cfg, id: "lz3", name: "Off Echo", enabled: false }]);
  assert.equal(statusOf("lz3").status, "off");
  assert.equal(statusOf("lz3").tools.length, 0);
  assert.ok(!names().includes(toolName("Off Echo", "add")), "off means off: nothing cached, nothing offered");
  const stillCached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
  assert.ok(!("lz3" in stillCached), "and nothing left in the cache");
  console.log("  ok  a server switched off is off: no cache, not advertised");

  // -------------------------------------------------------------- cleanup --
  await disconnect("lz2");
  await disconnect("lz3");
  fs.rmSync(dir, { recursive: true, force: true });
  console.log("\n7 passed");
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
