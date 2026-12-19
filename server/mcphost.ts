/**
 * Autora as an MCP server for other apps: Claude Desktop, Cursor, another agent on the network.
 *
 * Off until the person turns it on, on the Integrations page. When it is on, POST /api/mcp-server speaks MCP over streamable
 * HTTP, stateless (one request, one answer, no session to keep), and every request needs the bearer token the person was shown
 * when they turned it on. The token is 32 random bytes; only its hash is kept, so a lost token is replaced, never read back.
 *
 * What it offers is read-only on purpose: the person's files (artifacts), listed and read. Nothing here edits, sends, runs a
 * command or starts a turn, so a leaked token can read files and do nothing else, and turning it off or making a new token
 * shuts that door at once.
 *
 * The settings live at /api/mcp-host, behind Umbrel's own sign-in like every other page. Only /api/mcp-server itself is let
 * past that sign-in (PROXY_AUTH_WHITELIST in the app's docker-compose.yml), because an outside app has no Umbrel session; the
 * token is its sign-in instead, and while the server is off that path answers 404 to everyone.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { getArtifact, isText, listArtifacts, readArtifact, type Artifact } from "./artifacts";
import { stateDir } from "./state";
import { errorMessage } from "../src/lib/errors";

export const HOST_PATH = "/api/mcp-server";
const SETTINGS_PATH = "/api/mcp-host";

interface HostState {
  enabled: boolean;
  tokenHash?: string;
  tokenMadeAt?: number;
}

let filePath: string | null = null;

/** For the tests: keep the settings somewhere else. */
export function setHostFile(file: string): void {
  filePath = file;
}

function storeFile(): string {
  if (!filePath) filePath = path.join(stateDir(), "mcp-host.json");
  return filePath;
}

export function hostState(): HostState {
  try {
    const raw = JSON.parse(fs.readFileSync(storeFile(), "utf8"));
    return {
      enabled: raw?.enabled === true,
      ...(typeof raw?.tokenHash === "string" ? { tokenHash: raw.tokenHash } : {}),
      ...(typeof raw?.tokenMadeAt === "number" ? { tokenMadeAt: raw.tokenMadeAt } : {}),
    };
  } catch {
    return { enabled: false };
  }
}

function saveState(state: HostState): void {
  const file = storeFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const aside = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(aside, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(aside, file);
}

const hashOf = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

/** A new token: the old one stops working. Returned once, never stored. */
function newToken(): string {
  const token = crypto.randomBytes(32).toString("base64url");
  saveState({ ...hostState(), tokenHash: hashOf(token), tokenMadeAt: Date.now() });
  return token;
}

/** Turn it on or off. Turning it on with no token makes one, and hands it back. */
function setEnabled(enabled: boolean): { token?: string } {
  const state = hostState();
  saveState({ ...state, enabled });
  if (enabled && !state.tokenHash) return { token: newToken() };
  return {};
}

/** Whether this Authorization header carries the current token. */
export function tokenOk(header: unknown): boolean {
  const state = hostState();
  if (!state.enabled || !state.tokenHash) return false;
  const auth = String(header ?? "");
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return false;
  const given = Buffer.from(hashOf(token), "hex");
  const kept = Buffer.from(state.tokenHash, "hex");
  return given.length === kept.length && crypto.timingSafeEqual(given, kept);
}

/** The most text one read hands back, and the largest picture. */
const MAX_TEXT = 200_000;
const MAX_IMAGE = 5 * 1024 * 1024;
const PICTURES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

const HOST_TOOLS = [
  {
    name: "list_files",
    description:
      "List the files in Autora (uploads and what its agents made), newest first. Each line gives the id to pass to read_file, " +
      "the name, the type, the size and the date. `query` keeps only names that contain it.",
    inputSchema: {
      type: "object" as const,
      properties: {
        query: { type: "string", description: "Only names containing this (any case)." },
        limit: { type: "number", description: "How many to list, 1 to 200. 50 if left out." },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "read_file",
    description:
      "Read one Autora file by the id list_files gave. Text comes back as text (the first 200,000 characters); a PNG, JPEG, " +
      "WebP or GIF picture comes back as a picture. Other kinds are named but not read.",
    inputSchema: {
      type: "object" as const,
      properties: { id: { type: "string", description: "The file's id, like file_0123456789abcdef." } },
      required: ["id"],
    },
    annotations: { readOnlyHint: true },
  },
];

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

function line(a: Artifact): string {
  return `${a.id}  ${a.name}  (${a.mime}, ${a.size} bytes, ${new Date(a.ts).toISOString().slice(0, 10)})`;
}

/** One call, with no Express in sight, so the tests can make it directly. */
export function callHostTool(name: string, args: Record<string, unknown>): { content: Content[]; isError?: boolean } {
  const fail = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });
  if (name === "list_files") {
    const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
    const asked = Number(args.limit);
    const limit = Number.isFinite(asked) ? Math.min(200, Math.max(1, Math.floor(asked))) : 50;
    const all = listArtifacts().filter((a) => !query || a.name.toLowerCase().includes(query));
    if (!all.length) return { content: [{ type: "text", text: query ? `No file's name contains "${query}".` : "There are no files yet." }] };
    const shown = all.slice(0, limit);
    const more = all.length > shown.length ? `\n…and ${all.length - shown.length} more; ask with a query or a higher limit.` : "";
    return { content: [{ type: "text", text: shown.map(line).join("\n") + more }] };
  }
  if (name === "read_file") {
    const id = typeof args.id === "string" ? args.id.trim() : "";
    if (!id) return fail("Say which file: its id from list_files.");
    const meta = getArtifact(id);
    const data = meta ? readArtifact(id) : null;
    if (!meta || !data) return fail(`There is no file "${id}". list_files gives the ids.`);
    if (PICTURES.has(meta.mime)) {
      if (data.length > MAX_IMAGE) return fail(`${meta.name} is a picture too large to send (${data.length} bytes; the most is ${MAX_IMAGE}).`);
      return { content: [{ type: "text", text: `${meta.name}:` }, { type: "image", data: data.toString("base64"), mimeType: meta.mime }] };
    }
    if (!isText(meta.mime)) return fail(`${meta.name} is ${meta.mime}, which is not read here: only text and pictures are.`);
    const text = data.toString("utf8");
    const cut = text.length > MAX_TEXT ? `\n\n[cut at ${MAX_TEXT} of ${text.length} characters]` : "";
    return { content: [{ type: "text", text: text.slice(0, MAX_TEXT) + cut }] };
  }
  return fail(`There is no tool "${name}". The tools are list_files and read_file.`);
}

function makeServer(version: string): Server {
  const server = new Server({ name: "autora", version }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: HOST_TOOLS }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const args = req.params.arguments && typeof req.params.arguments === "object" ? (req.params.arguments as Record<string, unknown>) : {};
    return callHostTool(req.params.name, args);
  });
  return server;
}

export function hostRoutes(app: Express, version: string): void {
  app.get(SETTINGS_PATH, (_req: Request, res: Response) => {
    const state = hostState();
    res.json({ enabled: state.enabled, has_token: Boolean(state.tokenHash), token_made_at: state.tokenMadeAt ?? null, path: HOST_PATH, tools: HOST_TOOLS.map((t) => t.name) });
  });
  app.post(SETTINGS_PATH, (req: Request, res: Response) => {
    if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ detail: "Say whether it is on: enabled true or false." });
    res.json({ enabled: req.body.enabled, ...setEnabled(req.body.enabled) });
  });
  app.post(`${SETTINGS_PATH}/token`, (_req: Request, res: Response) => {
    res.json({ token: newToken() });
  });

  app.all(HOST_PATH, async (req: Request, res: Response) => {
    if (!hostState().enabled) return res.status(404).json({ detail: "Not found." });
    if (!tokenOk(req.headers.authorization)) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="autora"');
      return res.status(401).json({ detail: "This needs the token shown on Autora's Integrations page, as a Bearer token." });
    }
    /* Stateless: there is no session to stream to or close, so only POST means anything. */
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Only POST: this server keeps no sessions." }, id: null });
    }
    const server = makeServer(version);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: String(errorMessage(err)) }, id: null });
    }
  });
}
