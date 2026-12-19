/**
 * MCP servers: other programs' tools, offered to the agent as its own.
 *
 * Each configured server is a Model Context Protocol endpoint -- a command
 * Autora starts and talks to over stdio, or a URL it reaches over HTTP. Once
 * connected, the server's tools are listed and offered to the model beside
 * the built-in ones, named `mcp__<server>__<tool>` so the transcript says
 * where a call went. A server that fails to connect says why on the MCP page
 * and contributes nothing; the rest of the agent is unaffected.
 */

import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { auth as oauth, UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { finishSignIn, forgetSignIn, hasSignIn, pendingSignIn, prepareSignIn, providerFor, signedIn } from "./mcpauth";
import { log } from "./logs";
import { CATALOG, fillParams } from "./mcpcatalog";
import { launchHint, prepareStdioEnv } from "./mcplaunch";
import { stateDir } from "./state";
import { withTimeout } from "./timing";
import { errorField, errorMessage } from "../src/lib/errors";

export interface McpServerConfig {
  id: string;
  name: string;
  transport: "stdio" | "http";
  /** stdio: the program and its arguments. */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** http: the endpoint, and any headers (an Authorization, usually). */
  url?: string;
  headers?: Record<string, string>;
  enabled: boolean;
  /** "agent" when Autora offered it in a conversation and the person said yes. */
  origin?: "agent" | "person";
  /** One line on what it is for, shown on the Integrations page. */
  note?: string;
}

/* Values may say ${secret:NAME}: the key stays in the secret store and is
   put in only here, on the way to the process. The store lives with the
   rest of the state, so the server hands over a lookup at startup. */
let secretLookup: (name: string) => string | null = () => null;
export function setSecretLookup(lookup: (name: string) => string | null) {
  secretLookup = lookup;
}
/* ${secret:NAME} is required: without it the server is started wrong, so the
   connection stops and says which key is missing. ${secret:NAME?} is optional
   -- a key that unlocks one tool of a server that works without any (Brave's
   search backend, say) -- and simply goes in empty when it is not saved. */
const SECRET_REF = /\$\{secret:([A-Za-z_][A-Za-z0-9_]*)(\?)?\}/g;
/** Put the secrets in; names the ones that are missing and are needed. */
function resolveSecrets(value: string, missing: Set<string>): string {
  return value.replace(SECRET_REF, (_m, name: string, optional: string | undefined) => {
    const found = secretLookup(name);
    if (found === null || found === "") {
      if (!optional) missing.add(name);
      return "";
    }
    return found;
  });
}
function resolveRecord(values: Record<string, string> | undefined, missing: Set<string>) {
  if (!values) return values;
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, resolveSecrets(v, missing)]));
}

interface McpTool {
  /** The name the agent sees. */
  name: string;
  /** The name the server knows it by. */
  remote: string;
  server: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, any>; required?: string[] };
}

type McpStatus = "off" | "connecting" | "connected" | "sleeping" | "error";

interface Live {
  status: McpStatus;
  error?: string;
  client?: Client;
  tools: McpTool[];
  connectedAt?: number;
  version?: string;
  /** The config its process is started from, kept so a call can wake it. */
  cfg?: McpServerConfig;
  /** Last list change, call or connect: what the idle clock counts from. */
  lastUsed?: number;
  /** Calls running right now, so an idle drop cannot pull the client away. */
  busy?: number;
  /** It answered 401: the person has to sign in to it (see mcpauth.ts). */
  needsSignin?: boolean;
}

const CONNECT_TIMEOUT_MS = 30_000;
/** How long a call may go without a word from its server: reset each time the server reports progress. */
const CALL_TIMEOUT_MS = 120_000;
/** The most a call may take in all, however much progress it reports: under the executor's own cap for a server's tool
    (CAP_LONG_MS in tools.ts), so the call ends here, with a reason, before that cap has to cut it off. */
const CALL_MAX_MS = 14 * 60_000;
/** How long an unused process is kept before it is closed and its server goes
    back to sleep. Ten minutes: long enough that a server used twice in one
    piece of work is not restarted between the two, short enough that a box
    left alone all evening is not holding half a gigabyte for nothing. A wake
    costs the cold start measured per server (7 ms to 2.4 s), once. */
export const MCP_IDLE_DROP_MS = 10 * 60_000;
/** How often the idle clock is looked at. */
const IDLE_SWEEP_MS = 60_000;

const live = new Map<string, Live>();

/** Tool names must fit every vendor: letters, digits, _ and -, at most 64. */
function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "server";
}

export function toolName(serverName: string, tool: string): string {
  return `mcp__${slug(serverName)}__${tool.replace(/[^A-Za-z0-9_-]/g, "_")}`.slice(0, 64);
}

/** JSON Schema as MCP servers write it, trimmed to what every vendor accepts
    at the top level of a tool's parameters. */
function cleanSchema(schema: any): McpTool["parameters"] {
  const out: any = { type: "object", properties: {} };
  if (schema && typeof schema === "object") {
    if (schema.properties && typeof schema.properties === "object") out.properties = schema.properties;
    if (Array.isArray(schema.required) && schema.required.length) out.required = schema.required;
  }
  return out;
}

export async function disconnect(id: string) {
  const entry = live.get(id);
  live.delete(id);
  generation += 1;
  try { await entry?.client?.close(); } catch { /* already gone */ }
}

/** Remove a server for good: its process, its entry, its cached tools and its sign-in. */
export async function forget(id: string) {
  await disconnect(id);
  forgetCached(id);
  forgetSignIn(id);
}

/* ------------------------------------------------------------ signing in --
   The protocol is the SDK's; where its state is kept, and how the person's
   browser gets to the sign-in page and back, is mcpauth.ts. */

function hasAuthHeader(cfg: McpServerConfig): boolean {
  return Object.keys(cfg.headers ?? {}).some((k) => k.toLowerCase() === "authorization");
}

/** A hosted server that is signed in to with OAuth rather than a key typed into a header. */
function usesOAuth(cfg: McpServerConfig): boolean {
  return cfg.transport === "http" && !hasAuthHeader(cfg) && hasSignIn(cfg.id);
}

/** Whether a failed connect means "sign in first", however the transport put it. */
export function wantsSignIn(err: unknown): boolean {
  if (err instanceof UnauthorizedError) return true;
  const text = String((err as any)?.message ?? err ?? "");
  return /\b401\b|unauthori[sz]ed|invalid_token|authentication required/i.test(text);
}

/** The server's address with its secrets put in, for the sign-in service. */
function endpointOf(cfg: McpServerConfig): URL {
  const missing = new Set<string>();
  const url = cfg.url ? resolveSecrets(cfg.url, missing).trim() : "";
  if (missing.size) throw new Error(`Missing secret ${[...missing].join(", ")}.`);
  if (!url) throw new Error("It has no address.");
  return new URL(url);
}

/**
 * Start a sign-in. Returns the service's sign-in page to send the browser
 * to, or null when a saved sign-in could simply be renewed (then it is
 * connected and there is nothing for the person to do).
 */
export async function startSignIn(cfg: McpServerConfig, redirect: string): Promise<string | null> {
  if (cfg.transport !== "http") throw new Error("Only a server reached over HTTP can be signed in to.");
  if (hasAuthHeader(cfg)) throw new Error("It already sends an Authorization header. Remove that header to sign in instead.");
  prepareSignIn(cfg.id, redirect);
  const outcome = await withTimeout(oauth(providerFor(cfg.id), { serverUrl: endpointOf(cfg) }), CONNECT_TIMEOUT_MS, `Reaching its sign-in service timed out after ${CONNECT_TIMEOUT_MS / 1000}s`);
  if (outcome === "AUTHORIZED") {
    finishSignIn(cfg.id);
    await connect(cfg);
    return null;
  }
  const page = pendingSignIn(cfg.id);
  if (!page) throw new Error("Its sign-in service gave no page to sign in on.");
  return page;
}

/** The browser came back with a code: trade it for tokens and connect. */
export async function completeSignIn(cfg: McpServerConfig, code: string): Promise<void> {
  try {
    const outcome = await withTimeout(
      oauth(providerFor(cfg.id), { serverUrl: endpointOf(cfg), authorizationCode: code }),
      CONNECT_TIMEOUT_MS, `Finishing the sign-in timed out after ${CONNECT_TIMEOUT_MS / 1000}s`,
    );
    if (outcome !== "AUTHORIZED") throw new Error("The sign-in service did not accept the code.");
  } finally {
    finishSignIn(cfg.id);
  }
  log("info", "mcp", `${cfg.name}: signed in`);
  await connect(cfg);
}

/** Sign out: drop the tokens and the registration, and reconnect (which will ask again). */
export async function signOut(cfg: McpServerConfig): Promise<void> {
  forgetSignIn(cfg.id);
  log("info", "mcp", `${cfg.name}: signed out`);
  await connect(cfg);
}

/* ------------------------------------------------------------ the tool cache --
   A sleeping server's process is gone but its tools must not be: they are what
   the model's schema is built from, and a tool that is not in that schema can
   never be called, so the capability would vanish silently. Each server's
   tools are written here when it lists them, and read back at startup. Names,
   descriptions and JSON schemas only -- nothing secret. */
interface CachedServer {
  tools: McpTool[];
  version?: string;
  savedAt: number;
}
type ToolCache = Record<string, CachedServer>;

/** Beside the settings, which is the one directory an update leaves alone. */
let cachePath = "";
function toolCacheFile(): string {
  if (!cachePath) cachePath = path.join(stateDir(), "mcp-tool-cache.json");
  return cachePath;
}
/** Point the cache somewhere else -- a test's temporary directory, mostly. */
export function setToolCacheFile(file: string) {
  cachePath = file;
}

function readToolCache(): ToolCache {
  const out: ToolCache = {};
  let raw: any;
  try {
    raw = JSON.parse(fs.readFileSync(toolCacheFile(), "utf8"));
  } catch {
    return out; // absent, or half-written by a process that died: start over
  }
  if (!raw || typeof raw !== "object") return out;
  for (const [id, entry] of Object.entries<any>(raw)) {
    if (!Array.isArray(entry?.tools)) continue;
    const tools = entry.tools.filter((t: any) => t && typeof t.name === "string" && typeof t.remote === "string" && typeof t.parameters === "object");
    if (!tools.length) continue;
    out[id] = {
      tools: tools.map((t: any) => ({ ...t, server: id })),
      ...(typeof entry.version === "string" ? { version: entry.version } : {}),
      savedAt: Number(entry.savedAt) || 0,
    };
  }
  return out;
}

function writeToolCache(cache: ToolCache) {
  try {
    const file = toolCacheFile();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    /* Written aside and renamed, like the settings: a process that dies
       mid-write must leave the old file, not half of one. */
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (err) {
    log("warn", "mcp", `could not save the tool cache: ${errorMessage(err)}`);
  }
}

/** Remember one server's tools, so its schemas outlive its process. */
function remember(id: string, tools: McpTool[], version?: string) {
  if (!tools.length) return;
  const cache = readToolCache();
  cache[id] = { tools, ...(version ? { version } : {}), savedAt: Date.now() };
  writeToolCache(cache);
}

function forgetCached(id: string) {
  const cache = readToolCache();
  if (!(id in cache)) return;
  delete cache[id];
  writeToolCache(cache);
}

/** Whether this server's tools go to the model. A sleeping one's do: they are
    cached, and a call starts the process. Tools also stay offered while a
    sleeping server is starting, so the schema does not blink out for the
    length of a cold start. */
function advertised(entry: Live | undefined): entry is Live {
  if (!entry) return false;
  if (entry.status === "connected" || entry.status === "sleeping") return true;
  return entry.status === "connecting" && entry.tools.length > 0;
}

/** Starts in flight, by server id: parallel calls on a sleeping server share
    one process rather than racing to spawn two. */
const waking = new Map<string, Promise<Client | null>>();

/** Connect (or reconnect) one server and list its tools. Never throws: the
    outcome is recorded as the server's status. */
export async function connect(cfg: McpServerConfig): Promise<void> {
  /* The tools already known for it, kept across the reconnect: a server woken
     from sleep goes on advertising them while it starts, and a start that
     fails takes nothing away. */
  const cached = live.get(cfg.id)?.tools ?? [];
  await disconnect(cfg.id);
  if (!cfg.enabled) {
    live.set(cfg.id, { status: "off", tools: [], cfg });
    forgetCached(cfg.id);
    return;
  }
  const entry: Live = { status: "connecting", tools: cached, cfg, lastUsed: Date.now() };
  live.set(cfg.id, entry);

  const client = new Client({ name: "autora", version: "1" });
  try {
    const missing = new Set<string>();
    const env = resolveRecord(cfg.env, missing);
    const args = (cfg.args ?? []).map((a) => resolveSecrets(a, missing));
    const headers = resolveRecord(cfg.headers, missing);
    const url = cfg.url ? resolveSecrets(cfg.url, missing) : cfg.url;
    if (missing.size) {
      throw new Error(`Missing secret${missing.size === 1 ? "" : "s"} ${[...missing].join(", ")} -- add ${missing.size === 1 ? "it" : "them"} under Settings > API Keys > Secrets.`);
    }
    if (cfg.transport === "stdio") {
      if (!cfg.command?.trim()) throw new Error("No command to run.");
      /* A launcher that downloads a binary for the platform can pick the
         wrong one (see mcplaunch.ts); whatever has to be ready before it
         starts is made ready here, and comes in through its environment. */
      const ready = await prepareStdioEnv(cfg);
      const transport = new StdioClientTransport({
        command: cfg.command.trim(),
        args,
        env: { ...(process.env as Record<string, string>), ...(env ?? {}), ...ready },
        stderr: "pipe",
      });
      transport.stderr?.on("data", (chunk: Buffer) => {
        const text = chunk.toString().trim();
        if (text) log("debug", `mcp:${cfg.name}`, text);
      });
      await withTimeout(client.connect(transport), CONNECT_TIMEOUT_MS, `Connecting timed out after ${CONNECT_TIMEOUT_MS / 1000}s`);
    } else {
      if (!url?.trim()) throw new Error("No URL to connect to.");
      const endpoint = new URL(url.trim());
      const requestInit = { headers: headers ?? {} };
      /* A server signed in to with OAuth gets the provider that holds its
         tokens and refreshes them. Only once a sign-in has been started for
         it, and only when no Authorization header is set by hand. */
      const authProvider = usesOAuth(cfg) ? providerFor(cfg.id) : undefined;
      try {
        await withTimeout(
          client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit, ...(authProvider ? { authProvider } : {}) })),
          CONNECT_TIMEOUT_MS, `Connecting timed out after ${CONNECT_TIMEOUT_MS / 1000}s`,
        );
      } catch (streamErr) {
        // Older servers speak only the SSE transport.
        const fallback = new Client({ name: "autora", version: "1" });
        try {
          await withTimeout(
            fallback.connect(new SSEClientTransport(endpoint, { requestInit, ...(authProvider ? { authProvider } : {}) })),
            CONNECT_TIMEOUT_MS, `Connecting timed out after ${CONNECT_TIMEOUT_MS / 1000}s`,
          );
        } catch {
          throw streamErr;
        }
        entry.client = fallback;
      }
    }
    entry.client ??= client;
    /* A process that dies, or a connection that drops, between calls: let the entry go back to sleep, so the next call
       starts it again instead of failing with "Not connected" until somebody presses Reconnect. */
    const held = entry.client;
    held.onclose = () => {
      if (entry.client !== held) return;
      entry.client = undefined;
      if (entry.status === "connected") {
        entry.status = "sleeping";
        entry.connectedAt = undefined;
        log("warn", "mcp", `${cfg.name}: the connection closed; it starts again on its next call`);
      }
    };

    const tools: McpTool[] = [];
    let cursor: string | undefined;
    do {
      const page = await withTimeout(entry.client.listTools(cursor ? { cursor } : {}), CONNECT_TIMEOUT_MS, `Listing tools timed out after ${CONNECT_TIMEOUT_MS / 1000}s`);
      for (const t of page.tools) {
        tools.push({
          name: toolName(cfg.name, t.name),
          remote: t.name,
          server: cfg.id,
          description: `[MCP: ${cfg.name}] ${t.description ?? t.name}`.slice(0, 1024),
          parameters: cleanSchema(t.inputSchema),
        });
      }
      cursor = page.nextCursor;
    } while (cursor);

    if (live.get(cfg.id) !== entry) { await entry.client.close().catch(() => undefined); return; }
    entry.tools = tools;
    entry.status = "connected";
    entry.needsSignin = false;
    generation += 1;
    entry.connectedAt = Date.now();
    entry.lastUsed = entry.connectedAt;
    entry.version = entry.client.getServerVersion()?.version;
    remember(cfg.id, tools, entry.version);
    log("info", "mcp", `${cfg.name}: connected, ${tools.length} tool${tools.length === 1 ? "" : "s"}`);
  } catch (err) {
    entry.status = "error";
    // Node reports every network failure as "fetch failed"; the cause says which.
    const cause = errorField(errorField(err, "cause"), "code") ?? errorField(errorField(err, "cause"), "message");
    const plain = errorField(err, "message") === "fetch failed" && cause
      ? `Could not reach ${cfg.url} (${cause}).`
      : errorMessage(err);
    const hint = launchHint(cfg, plain);
    entry.error = hint ? `${plain} ${hint}` : plain;
    if (cfg.transport === "http" && wantsSignIn(err)) {
      entry.needsSignin = true;
      entry.error = signedIn(cfg.id)
        ? "Its sign-in has run out or was taken back. Press Sign in on the Integrations page to sign in again."
        : "It asks you to sign in. Press Sign in on the Integrations page; it opens the service's own sign-in page.";
    }
    /* A server that was only asleep keeps its tools: one failed wake takes no
       capability away, and the next call tries again. Its status says asleep
       with the reason, rather than error with nothing offered. */
    entry.tools = cached;
    entry.status = cached.length ? "sleeping" : "error";
    log("error", "mcp", `${cfg.name}: ${entry.error}`);
    try { await (entry.client ?? client).close(); } catch { /* nothing to close */ }
    entry.client = undefined;
  }
}

export function statusOf(id: string) {
  const entry = live.get(id);
  return {
    status: entry?.status ?? ("off" as McpStatus),
    error: entry?.error ?? null,
    /** It answered 401 and has no good sign-in: the card offers Sign in. */
    needs_signin: Boolean(entry?.needsSignin),
    /** Autora holds a sign-in for it: the card offers Sign out. */
    signed_in: signedIn(id),
    tools: (entry?.tools ?? []).map((t) => ({ name: t.remote, description: t.description.replace(/^\[MCP: [^\]]*\] /, "") })),
    connected_at: entry?.connectedAt ?? null,
    version: entry?.version ?? null,
  };
}

/** Every tool from every connected server, for the model's schema. */
/* Bumped whenever a server connects, disconnects or changes its tools, so a
   caller caching its tool list knows to rebuild. */
let generation = 0;
export function mcpToolsGeneration(): number {
  return generation;
}

export function mcpTools(): McpTool[] {
  const out: McpTool[] = [];
  for (const entry of live.values()) if (advertised(entry)) out.push(...entry.tools);
  return out;
}

/**
 * Come up without starting anything.
 *
 * Every enabled server whose tools were listed on an earlier run is put to
 * sleep: its schemas are offered to the model, its process is not running,
 * and a call starts it. Only a server the cache has never seen is connected
 * now, because there is no other way to learn what it offers -- and what it
 * learns is written to the cache, so from the next start it sleeps too.
 *
 * A server that is off keeps nothing and is advertised to nobody.
 */
export function resume(cfgs: McpServerConfig[]) {
  const cache = readToolCache();
  const known = new Set<string>();
  let asleep = 0;
  let starting = 0;
  for (const cfg of cfgs) {
    known.add(cfg.id);
    if (!cfg.enabled) {
      live.set(cfg.id, { status: "off", tools: [], cfg });
      continue;
    }
    const saved = cache[cfg.id];
    if (saved?.tools?.length) {
      live.set(cfg.id, {
        status: "sleeping",
        tools: saved.tools.map((t) => ({ ...t, server: cfg.id })),
        cfg,
        ...(saved.version ? { version: saved.version } : {}),
        lastUsed: Date.now(),
      });
      asleep += 1;
      continue;
    }
    starting += 1;
    void connect(cfg);
  }
  // A server that was removed, or turned off, leaves nothing behind.
  let pruned = false;
  for (const id of Object.keys(cache)) {
    if (known.has(id)) continue;
    delete cache[id];
    pruned = true;
  }
  if (pruned) writeToolCache(cache);
  generation += 1;
  if (cfgs.length) {
    log("info", "mcp", `resumed: ${asleep} asleep (tools cached), ${starting} starting for the first time`);
  }
}

/**
 * Put to sleep every server whose process has gone unused: close it, keep its
 * tools, leave its status saying asleep. Returns their ids.
 *
 * The tools stay on the model's list, which is the whole point -- a server
 * that vanishes from the schema can no longer be called, so dropping the
 * process must not drop the capability.
 */
export async function dropIdle(now = Date.now()): Promise<string[]> {
  const slept: string[] = [];
  for (const [id, entry] of live) {
    if (entry.status !== "connected" || !entry.client) continue;
    if (entry.busy) continue; // a call is running through it
    if (waking.has(id)) continue;
    const quiet = now - (entry.lastUsed ?? entry.connectedAt ?? now);
    if (quiet < MCP_IDLE_DROP_MS) continue;
    const client = entry.client;
    entry.client = undefined;
    entry.status = "sleeping";
    entry.connectedAt = undefined;
    slept.push(id);
    try { await client.close(); } catch { /* already gone */ }
    log("info", "mcp", `${entry.cfg?.name ?? id}: asleep after ${Math.round(quiet / 60_000)} min unused`);
  }
  return slept;
}

/** Look at the idle clock once a minute. `unref` so a timer never holds the
    process open at shutdown. */
export function startIdleSweep(): () => void {
  const timer = setInterval(() => { void dropIdle(); }, IDLE_SWEEP_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}

function findMcpTool(name: string): McpTool | undefined {
  return mcpTools().find((t) => t.name === name);
}

/** Start a sleeping server for a call, sharing one start between parallel
    calls on it. Returns its client, or null with the entry's error set. */
async function wake(entry: Live): Promise<Client | null> {
  const cfg = entry.cfg;
  if (!cfg) return null;
  const started = waking.get(cfg.id);
  if (started) return started;
  const start = (async () => {
    const at = Date.now();
    await connect(cfg);
    const after = live.get(cfg.id);
    if (after?.status !== "connected" || !after.client) return null;
    log("info", "mcp", `${cfg.name}: woke in ${Date.now() - at} ms`);
    return after.client;
  })();
  waking.set(cfg.id, start);
  try {
    return await start;
  } finally {
    waking.delete(cfg.id);
  }
}

/** A picture a server sent back, handed to the model as a picture. */
interface McpImage {
  mime: string;
  data: string;
}

/* What the model can be shown: the formats every vendor here takes, and no
   bigger than one vendor's limit for one image (5 MB, as base64 is about a
   third larger). More than four in one answer is a gallery, not a look. */
const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_IMAGE_B64 = Math.floor((5 * 1024 * 1024 * 4) / 3);
const MAX_IMAGES = 4;

/**
 * An MCP result, as the agent reads it. Text comes back joined. A picture --
 * an image part, or a resource whose blob is an image -- goes to the model as
 * a picture, which is what a screenshot tool is for; it used to be replaced
 * by "[image omitted]", so the agent was told a screenshot existed and never
 * saw it. Whatever cannot be shown (audio, a picture too big or in a format a
 * vendor refuses, a fifth picture) is named, so the agent knows it was there.
 */
export function readMcpResult(result: any): { ok: boolean; text: string; images: McpImage[] } {
  const parts: string[] = [];
  const images: McpImage[] = [];
  const picture = (mime: unknown, data: unknown, what: string) => {
    const type = String(mime ?? "").toLowerCase();
    if (typeof data !== "string" || !data) return false;
    if (!IMAGE_MIMES.has(type)) { parts.push(`[${what} ${type || "of unknown type"}: not a format the model can be shown]`); return true; }
    if (data.length > MAX_IMAGE_B64) { parts.push(`[${what} ${type}: too large to show (${Math.round((data.length * 3) / 4 / 1024 / 1024)} MB)]`); return true; }
    if (images.length >= MAX_IMAGES) { parts.push(`[${what} ${type}: not shown, only the first ${MAX_IMAGES} pictures are]`); return true; }
    images.push({ mime: type, data });
    parts.push(`[picture ${images.length}: ${type}, shown to you]`);
    return true;
  };
  for (const c of result?.content ?? []) {
    if (c?.type === "text") parts.push(c.text);
    else if (c?.type === "image") picture(c.mimeType, c.data, "image");
    else if (c?.type === "resource" && typeof c.resource?.text === "string") parts.push(c.resource.text);
    else if (c?.type === "resource" && String(c.resource?.mimeType ?? "").startsWith("image/")) picture(c.resource.mimeType, c.resource.blob, `resource ${c.resource.uri ?? ""}`.trim());
    else if (c?.type === "resource_link") parts.push(`[link to ${c.uri}${c.name ? ` (${c.name})` : ""}]`);
    else parts.push(`[${c?.type ?? "part"}${c?.mimeType ? ` ${c.mimeType}` : ""} omitted]`);
  }
  if (result?.structuredContent && parts.length === 0) parts.push(JSON.stringify(result.structuredContent));
  return { ok: !result?.isError, text: parts.join("\n") || "(no output)", images };
}

const errText = (err: unknown) => String((err as any)?.message ?? err).slice(0, 300);

/** The connection, not the tool, failed: the process is gone, the stream closed, or the server forgot the session. */
export function connectionGone(err: unknown): boolean {
  const code = (err as any)?.code;
  if (code === ErrorCode.ConnectionClosed) return true;
  if (err instanceof StreamableHTTPError && code === 404) return true;
  return /not connected|connection closed|session not found|EPIPE|ECONNRESET|socket hang up|write after end|channel closed/i.test(errText(err));
}

/** Whether a call that failed this way can never have reached the server: then sending it again cannot do it twice. */
export function neverSent(err: unknown): boolean {
  if (err instanceof StreamableHTTPError && (err as any).code === 404) return true;
  return /not connected|session not found/i.test(errText(err));
}

function isTimeout(err: unknown): boolean {
  return (err as any)?.code === ErrorCode.RequestTimeout || /timed? ?out/i.test(errText(err));
}

/** Run a tool on its server: its text joined, its pictures as pictures (see
    readMcpResult). A sleeping server is started first. */
export async function callMcpTool(
  name: string, args: Record<string, any>, opts: { signal?: AbortSignal } = {},
): Promise<{ ok: boolean; text: string; images?: McpImage[] }> {
  const tool = findMcpTool(name);
  if (!tool) return { ok: false, text: `The MCP tool "${name}" is not offered any more.` };
  const entry = live.get(tool.server);
  if (!entry) return { ok: false, text: "Its server is no longer set up." };
  let client = entry.client;
  if (!client) {
    const why = entry.status === "off" ? "it is switched off" : null;
    client = why ? undefined : (await wake(entry)) ?? undefined;
    if (!client) {
      const label = entry.cfg?.name ?? tool.server;
      return {
        ok: false,
        text: `Starting ${label} failed: ${entry.error ?? why ?? "it did not come up"}. ` +
          "Its tools stay offered, so the next call tries again; the Integrations page has a Reconnect button if it keeps failing.",
      };
    }
  }
  const label = entry.cfg?.name ?? tool.server;
  const send = (c: Client) => c.callTool({ name: tool.remote, arguments: args }, undefined, {
    timeout: CALL_TIMEOUT_MS,
    /* A server that says it is still working (progress) is not cut off at the quiet limit; the SDK only asks for
       progress when there is somebody listening for it. */
    onprogress: () => undefined,
    resetTimeoutOnProgress: true,
    maxTotalTimeout: CALL_MAX_MS,
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  entry.busy = (entry.busy ?? 0) + 1;
  let result: any;
  try {
    try {
      result = await send(client);
    } catch (err) {
      if (!connectionGone(err) || opts.signal?.aborted) throw err;
      /* The connection was gone (the process died, the server dropped its session). Start it again, and send the
         call once more only when it never reached the server, so a second try cannot be a second effect. */
      if (entry.client === client) { entry.client = undefined; entry.status = "sleeping"; entry.connectedAt = undefined; }
      try { await client.close(); } catch { /* already gone */ }
      if (!neverSent(err)) {
        return {
          ok: false,
          text: `${label}'s connection dropped while ${tool.remote} was running (${errText(err)}). It starts again on the ` +
            "next call. Whether this call did anything before it dropped is not known: look before making it again.",
        };
      }
      const fresh = await wake(entry);
      if (!fresh) return { ok: false, text: `${label} had stopped, and starting it again failed: ${entry.error ?? "it did not come up"}.` };
      log("info", "mcp", `${label}: started again after its connection was gone; ${tool.remote} sent once more`);
      result = await send(fresh);
    }
  } catch (err) {
    /* A sign-in that ran out mid-session and could not be renewed: say so in
       words the agent can pass on, and put Sign in on the server's card. */
    if (entry.cfg?.transport === "http" && wantsSignIn(err)) {
      entry.needsSignin = true;
      entry.error = "Its sign-in has run out or was taken back. Press Sign in on the Integrations page to sign in again.";
      return { ok: false, text: `${entry.cfg.name} needs the person to sign in again: ${entry.error}` };
    }
    if (opts.signal?.aborted) return { ok: false, text: `${tool.remote} was stopped before ${label} answered.` };
    if (isTimeout(err)) {
      return {
        ok: false,
        text: `${label} did not answer ${tool.remote} in time (${errText(err)}). Whether it did anything is not known: ` +
          "look before making the call again, or do it another way.",
      };
    }
    throw err;
  } finally {
    entry.busy = Math.max(0, (entry.busy ?? 1) - 1);
    entry.lastUsed = Date.now();
  }
  const read = readMcpResult(result);
  return read.images.length ? read : { ok: read.ok, text: read.text };
}

/** Servers worth offering one click away on the Integrations page. Each only
    pre-fills the form; the same list is what the agent offers in a
    conversation (see mcpcatalog.ts). */
interface McpCatalogEntry {
  name: string;
  transport: "stdio";
  command: string;
  args: string[];
  env?: Record<string, string>;
  note: string;
}

export const MCP_CATALOG: McpCatalogEntry[] = CATALOG.map((entry) => ({
  name: entry.name,
  transport: "stdio",
  command: entry.command,
  args: fillParams(entry, {}),
  ...(entry.env ? { env: entry.env } : {}),
  note: entry.summary + (entry.needs?.length
    ? ` Needs ${entry.needs.map((n) => n.label).join(" and ")}, kept in Secrets.`
    : ""),
}));
