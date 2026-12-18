/**
 * Autora as an MCP server for other apps (server/mcphost.ts): off until turned on, then only to its token, and read-only.
 * A real MCP client talks to it over HTTP.
 *
 *   npx tsx tests/mcphost.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import express from "express";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-mcphost-"));
process.env.AUTORA_STATE_DIR = dir;

const { hostRoutes, hostState, setHostFile, tokenOk, callHostTool, HOST_PATH } = await import("../server/mcphost");
const { saveArtifact } = await import("../server/artifacts");
setHostFile(path.join(dir, "mcp-host.json"));

let passed = 0;
const ok = (what: string) => { passed++; console.log(`ok - ${what}`); };

const notes = saveArtifact({ origin: "user", name: "trip notes.md", data: Buffer.from("# Lisbon\nflights under 400") });
const pic = saveArtifact({ origin: "user", name: "dot.png", data: Buffer.from("89504e470d0a1a0a", "hex"), mime: "image/png" });
saveArtifact({ origin: "user", name: "song.mp3", data: Buffer.from([1, 2, 3]), mime: "audio/mpeg" });

const app = express();
app.use(express.json());
hostRoutes(app, "0.0.0-test");
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

try {
  // Off by default: the endpoint is not there at all.
  assert.equal(hostState().enabled, false);
  let res = await fetch(base + HOST_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(res.status, 404);
  ok("off until turned on: 404 to everyone");

  // Turning it on hands the token back once; the settings never show it again.
  res = await fetch(base + "/api/mcp-host", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true }) });
  const { token } = await res.json();
  assert.ok(typeof token === "string" && token.length >= 40);
  const settings = await (await fetch(base + "/api/mcp-host")).json();
  assert.equal(settings.enabled, true);
  assert.equal(settings.has_token, true);
  assert.ok(!JSON.stringify(settings).includes(token));
  assert.ok(!fs.readFileSync(path.join(dir, "mcp-host.json"), "utf8").includes(token));
  ok("turning it on makes a token, shown once and kept only as a hash");

  // No token, or the wrong one: 401.
  res = await fetch(base + HOST_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(res.status, 401);
  assert.equal(tokenOk("Bearer nope"), false);
  assert.equal(tokenOk(`Bearer ${token}`), true);
  ok("refused without the token");

  // A real MCP client, with the token.
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(base + HOST_PATH), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(tools, ["list_files", "read_file"]);
  const listed = await client.callTool({ name: "list_files", arguments: { query: "trip" } });
  const listedText = (listed.content as any[])[0].text as string;
  assert.ok(listedText.includes(notes.id) && !listedText.includes(pic.id));
  const read = await client.callTool({ name: "read_file", arguments: { id: notes.id } });
  assert.ok(((read.content as any[])[0].text as string).includes("flights under 400"));
  const picture = await client.callTool({ name: "read_file", arguments: { id: pic.id } });
  assert.equal((picture.content as any[])[1].type, "image");
  await client.close();
  ok("an MCP client lists and reads files, pictures as pictures");

  // Read-only: there is nothing else to call, and other kinds are named, not read.
  assert.equal(callHostTool("artifact_save", { name: "x" }).isError, true);
  const song = callHostTool("list_files", { query: "song" });
  const songId = song.content[0].type === "text" ? song.content[0].text.split(" ")[0] : "";
  assert.equal(callHostTool("read_file", { id: songId }).isError, true);
  assert.equal(callHostTool("read_file", { id: "file_0000000000000000" }).isError, true);
  ok("read-only: no other tool, other file kinds named but not read");

  // A new token replaces the old one; turning it off shuts it again.
  const second = (await (await fetch(base + "/api/mcp-host/token", { method: "POST" })).json()).token;
  assert.notEqual(second, token);
  assert.equal(tokenOk(`Bearer ${token}`), false);
  assert.equal(tokenOk(`Bearer ${second}`), true);
  await fetch(base + "/api/mcp-host", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: false }) });
  res = await fetch(base + HOST_PATH, { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${second}` }, body: "{}" });
  assert.equal(res.status, 404);
  ok("a new token retires the old one, and off is off");
} finally {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${passed} passed`);
