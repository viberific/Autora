/**
 * A connected MCP server that goes away (server/mcp.ts): a process that dies between calls is started again by the
 * next call instead of every call failing until Reconnect; one that dies during a call says so and is started again
 * for the next; Stop reaches the server; and which failures are the connection's and safe to send again.
 *
 *   npx tsx tests/mcp-reliable.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { McpError, ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import { StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { callMcpTool, connect, connectionGone, disconnect, neverSent, setToolCacheFile, statusOf, toolName } from "../server/mcp";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-reliable-"));
setToolCacheFile(path.join(dir, "mcp-tool-cache.json"));
let passed = 0;
const ok = (what: string) => { passed++; console.log(`  ok  ${what}`); };

const fixture = path.join(import.meta.dirname, "fixtures", "mcp-fragile-server.mjs");
const cfg = { id: "f1", name: "Fragile", transport: "stdio" as const, command: process.execPath, args: [fixture], enabled: true };
const tool = (name: string) => toolName("Fragile", name);

try {
  await connect(cfg);
  assert.equal(statusOf("f1").status, "connected");
  const first = await callMcpTool(tool("pid"), {});
  assert.equal(first.ok, true);
  process.kill(Number(first.text), "SIGKILL");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(statusOf("f1").status, "sleeping", "a process that died between calls puts the server to sleep, not in a broken state");
  const again = await callMcpTool(tool("add"), { a: 2, b: 3 });
  assert.deepEqual(again, { ok: true, text: "5" });
  ok("a server whose process died is started again by its next call");

  const died = await callMcpTool(tool("die"), {});
  assert.equal(died.ok, false);
  assert.match(died.text, /connection dropped while die was running.*not known/);
  assert.deepEqual(await callMcpTool(tool("add"), { a: 1, b: 1 }), { ok: true, text: "2" });
  ok("one that dies during a call says so plainly, and the next call works");

  const abort = new AbortController();
  abort.abort();
  const stopped = await callMcpTool(tool("add"), { a: 1, b: 2 }, { signal: abort.signal });
  assert.equal(stopped.ok, false);
  assert.match(stopped.text, /stopped/);
  ok("Stop reaches the server's call");

  assert.equal(connectionGone(new Error("Not connected")), true);
  assert.equal(neverSent(new Error("Not connected")), true);
  assert.equal(connectionGone(new McpError(ErrorCode.ConnectionClosed, "Connection closed")), true);
  assert.equal(neverSent(new McpError(ErrorCode.ConnectionClosed, "Connection closed")), false, "closed mid-call may have done its work");
  assert.equal(neverSent(new StreamableHTTPError(404, "Session not found")), true);
  assert.equal(connectionGone(new StreamableHTTPError(401, "Unauthorized")), false, "a sign-in is not a dropped connection");
  assert.equal(connectionGone(new McpError(ErrorCode.InvalidParams, "bad a")), false, "the tool's own refusal is not the connection");
  ok("which failures are the connection's, and which can be sent again");
} finally {
  await disconnect("f1");
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${passed} passed`);
