/**
 * Signing in to a hosted MCP server (server/mcpauth.ts, server/mcp.ts): a
 * local server that answers 401 until it gets an OAuth token, with its own
 * small sign-in service. The browser's part (following the sign-in page back
 * to Autora) is played by fetch.
 *
 *   npx tsx tests/mcpauth.test.ts
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { completeSignIn, connect, forget, setToolCacheFile, signOut, startSignIn, statusOf, wantsSignIn } from "../server/mcp";
import { originOf, prepareSignIn, providerFor, serverForState, setAuthStoreFile, signedIn, STATE_TTL_MS } from "../server/mcpauth";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcpauth-"));
setAuthStoreFile(path.join(dir, "mcp-oauth.json"));
setToolCacheFile(path.join(dir, "mcp-tool-cache.json"));

/** A resource server and its sign-in service, on one port. */
async function fakeService() {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  const codes = new Map<string, { challenge: string; redirect: string }>();
  const tokens = new Set<string>();
  const clients = new Map<string, string[]>();
  let base = "";
  app.get("/.well-known/oauth-protected-resource/mcp", (_req, res) => res.json({ resource: `${base}/mcp`, authorization_servers: [base] }));
  app.get("/.well-known/oauth-protected-resource", (_req, res) => res.json({ resource: `${base}/mcp`, authorization_servers: [base] }));
  app.get("/.well-known/oauth-authorization-server", (_req, res) => res.json({
    issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`,
    registration_endpoint: `${base}/register`, response_types_supported: ["code"],
    code_challenge_methods_supported: ["S256"], grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
  }));
  app.post("/register", (req, res) => {
    const id = `client-${clients.size + 1}`;
    clients.set(id, req.body.redirect_uris);
    res.status(201).json({ ...req.body, client_id: id });
  });
  app.get("/authorize", (req, res) => {
    const redirect = String(req.query.redirect_uri);
    assert.ok(clients.get(String(req.query.client_id))?.includes(redirect), "the way back was registered");
    const code = crypto.randomBytes(8).toString("hex");
    codes.set(code, { challenge: String(req.query.code_challenge), redirect });
    res.redirect(`${redirect}?code=${code}&state=${encodeURIComponent(String(req.query.state))}`);
  });
  app.post("/token", (req, res) => {
    const saved = codes.get(req.body.code);
    const challenge = crypto.createHash("sha256").update(String(req.body.code_verifier)).digest("base64url");
    if (!saved || saved.challenge !== challenge || saved.redirect !== req.body.redirect_uri) return res.status(400).json({ error: "invalid_grant" });
    codes.delete(req.body.code);
    const token = crypto.randomBytes(12).toString("hex");
    tokens.add(token);
    res.json({ access_token: token, token_type: "Bearer", expires_in: 3600 });
  });
  app.post("/mcp", async (req, res) => {
    const bearer = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ""))?.[1];
    if (!bearer || !tokens.has(bearer)) {
      return res.status(401).set("WWW-Authenticate", `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`).json({ error: "invalid_token" });
    }
    const server = new McpServer({ name: "fake", version: "9.9.9" });
    server.tool("whoami", "Who is signed in.", async () => ({ content: [{ type: "text", text: "brian" }] }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  const listener = await new Promise<import("node:http").Server>((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  base = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
  return { base, close: () => listener.close(), revoke: () => tokens.clear() };
}

async function main() {
  assert.equal(originOf({ host: "umbrel.local:3000" }, "http"), "http://umbrel.local:3000");
  assert.equal(originOf({ host: "10.0.0.2", "x-forwarded-host": "autora.example.com", "x-forwarded-proto": "https" }, "http"), "https://autora.example.com");
  assert.equal(originOf({ host: "evil.com/path" }, "http"), null);
  assert.equal(originOf({ host: "a.b", "x-forwarded-proto": "javascript" }, "http"), null);
  console.log("  ok  the way back is built from the address the browser used, and nothing odd");

  assert.ok(wantsSignIn(new Error("Error POSTing to endpoint (HTTP 401): invalid_token")));
  assert.ok(!wantsSignIn(new Error("connect ECONNREFUSED")));
  console.log("  ok  a 401 reads as 'sign in', a network error does not");

  const svc = await fakeService();
  const cfg = { id: "h1", name: "Hosted", transport: "http" as const, url: `${svc.base}/mcp`, enabled: true };
  try {
    await connect(cfg);
    let status = statusOf("h1");
    assert.equal(status.status, "error");
    assert.equal(status.needs_signin, true);
    assert.match(status.error ?? "", /sign in/i);
    console.log("  ok  a server that answers 401 asks for a sign-in");

    const back = "http://autora.test/api/mcp/oauth/callback";
    const signInPage = await startSignIn(cfg, back);
    assert.ok(signInPage?.startsWith(`${svc.base}/authorize?`), String(signInPage));
    const hop = await fetch(signInPage!, { redirect: "manual" });
    const returned = new URL(hop.headers.get("location")!);
    assert.equal(`${returned.origin}${returned.pathname}`, back);
    const state = returned.searchParams.get("state")!;
    assert.equal(serverForState(state), "h1");
    assert.equal(serverForState("not-ours"), null);
    console.log("  ok  Sign in registers Autora, sends the browser to the service, and the way back names the server");

    await completeSignIn(cfg, returned.searchParams.get("code")!);
    status = statusOf("h1");
    assert.equal(status.status, "connected", status.error ?? "");
    assert.equal(status.needs_signin, false);
    assert.equal(status.signed_in, true);
    assert.deepEqual(status.tools.map((t) => t.name), ["whoami"]);
    assert.equal(serverForState(state), null, "a state is good for one use");
    console.log("  ok  the code is traded for a token, and the server connects with its tools");

    await connect(cfg);
    assert.equal(statusOf("h1").status, "connected", "a reconnect uses the saved token");
    console.log("  ok  the sign-in is kept for the next connect");

    const stored = fs.readFileSync(path.join(dir, "mcp-oauth.json"), "utf8");
    assert.equal(fs.statSync(path.join(dir, "mcp-oauth.json")).mode & 0o077, 0, "readable only by Autora");
    assert.match(stored, /access_token/);
    console.log("  ok  tokens are kept in their own file, readable only by Autora");

    svc.revoke();
    await connect(cfg);
    status = statusOf("h1");
    assert.equal(status.needs_signin, true);
    assert.match(status.error ?? "", /sign in again|asks you to sign in/i);
    console.log("  ok  a token the service took back asks for a sign-in again");

    await signOut(cfg);
    assert.equal(signedIn("h1"), false);
    console.log("  ok  Sign out forgets the tokens");

    prepareSignIn("h2", back);
    const provider = providerFor("h2");
    await provider.saveClientInformation!({ client_id: "c", redirect_uris: [back] } as any);
    prepareSignIn("h2", "https://other.example/api/mcp/oauth/callback");
    assert.equal(await provider.clientInformation(), undefined, "a new way back registers again");
    const s2 = await provider.state!();
    assert.equal(serverForState(s2), "h2");
    assert.equal(serverForState(s2, Date.now() + STATE_TTL_MS + 1000), null, "an old sign-in is refused");
    console.log("  ok  a new address registers again, and a sign-in left too long is refused");
  } finally {
    await forget("h1");
    svc.close();
  }
  assert.equal(signedIn("h1"), false);
  console.log("\n10 passed");
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
