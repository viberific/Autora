/**
 * The way back in for a subscription CLI: Autora's own tools, called by Claude Code or Gemini while it answers a chat.
 *
 * A CLI has its own hands (files, a shell) and none of Autora's: it could not open a document, put a piece on the board or drive
 * the app preview. For the length of one turn, the turn opens a bridge here; the CLI starts server/delegates/autora-mcp.mjs as an
 * MCP server, and that passes the tool list and each call to POST /api/cli-bridge with the turn's token. The turn's own executor
 * runs the call -- the planning refusal, the person's holds, Ask mode, the events, the windows -- so a call made this way is the
 * agent's call in every respect but who chose it.
 *
 * The token is 32 random bytes, good for one turn, checked by its hash, and closed when the turn's model call ends. Requests
 * come from a process on this host with no browser behind it; crosssite.ts already refuses any a web page starts.
 */
import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import { errorMessage } from "../src/lib/errors";

interface BridgeTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

interface BridgeResult {
  ok: boolean;
  text: string;
  images?: { mime: string; data: string }[];
}

interface Bridge {
  list: () => BridgeTool[];
  call: (name: string, args: Record<string, unknown>) => Promise<BridgeResult>;
}

const open = new Map<string, Bridge>();

const keyOf = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

/** Open a bridge for one turn. `close` ends it: a call with its token after that is refused. */
function openBridge(bridge: Bridge): { token: string; close: () => void } {
  const token = crypto.randomBytes(32).toString("base64url");
  const key = keyOf(token);
  open.set(key, bridge);
  return { token, close: () => { open.delete(key); } };
}

/** Autora's tools a subscription CLI is not offered through the bridge: its own file and shell tools do their work, and the
    delegates would be the CLI calling itself. */
const CLI_OWN_TOOLS = new Set([
  "terminal", "run_background", "background_jobs", "background_output", "background_stop",
  "read_file", "edit_file", "code_search", "claude_cli", "gemini_cli", "think_longer",
]);
/** The bridge's way to any of Autora's tools by name, including one whose family is not loaded yet (the turn's executor
    loads it). */
const AUTORA_TOOL: BridgeTool = {
  name: "autora_tool",
  description:
    "Call any of Autora's tools by name, with that tool's own arguments -- including one the instructions describe that is not " +
    "in this list yet (its set is brought in when it is first called).",
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "The tool's name, as the instructions give it." },
      args: { type: "object", description: "The tool's own arguments." },
    },
    required: ["name"],
  },
};

interface TurnBridge {
  /** The tools the turn's tool list has now (it grows as families load); those the CLI does its own way are left out. */
  tools: () => readonly { name: string; description: string; parameters: unknown }[];
  /** The person stopped the turn: no call runs after that. */
  stopped: () => boolean;
  /** Run one call through the turn's executor, as the agent's own would run; `at` counts the bridge's calls from 0. */
  run: (name: string, args: Record<string, unknown>, at: number) => Promise<BridgeResult>;
}

/**
 * Autora's own tools for a subscription CLI, for one model call: every call it makes through them goes to `run`, one at a
 * time and in the order made, exactly as the agent's own would. Its own file and shell tools stand in for Autora's, so those
 * are not offered twice, and the delegates are not offered to themselves. `names` is what the CLI is told it has (its echo
 * of a call to one of them is not a second step); `close` ends the bridge with the model call.
 */
export function bridgeForTurn(turn: TurnBridge): { names: string[]; token: string; close: () => void } {
  const offered = () => turn.tools().filter((t) => !CLI_OWN_TOOLS.has(t.name));
  let queue: Promise<unknown> = Promise.resolve();
  let calls = 0;
  const { token, close } = openBridge({
    list: () => [
      ...offered().map((t) => ({ name: t.name, description: t.description, inputSchema: t.parameters as Record<string, unknown> })),
      AUTORA_TOOL,
    ],
    call: (name, args) => {
      const run = async (): Promise<BridgeResult> => {
        const real = name === AUTORA_TOOL.name ? String(args.name ?? "").trim() : name;
        const given = name === AUTORA_TOOL.name
          ? (args.args && typeof args.args === "object" && !Array.isArray(args.args) ? args.args as Record<string, unknown> : {})
          : args;
        if (!real) return { ok: false, text: "Say which of Autora's tools to call." };
        if (CLI_OWN_TOOLS.has(real)) return { ok: false, text: `${real} is not offered to you here: use your own tools for files and commands.` };
        if (turn.stopped()) return { ok: false, text: "The person stopped the turn." };
        return turn.run(real, given, calls++);
      };
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    },
  });
  return { names: [...offered().map((t) => t.name), AUTORA_TOOL.name], token, close };
}

/** The address a CLI on this host reaches the bridge at: plain HTTP on the app's own port, on loopback where it listens there. */
export function bridgeUrl(port: number, host: string): string {
  const wildcard = !host || host === "0.0.0.0" || host === "::" || host === "localhost";
  const where = wildcard ? "127.0.0.1" : host.includes(":") ? `[${host}]` : host;
  return `http://${where}:${port}/api/cli-bridge`;
}

/** What the CLI is handed for one tool result: the text, and any picture, as MCP content. */
function contentOf(result: BridgeResult): { type: string; text?: string; data?: string; mimeType?: string }[] {
  const out: { type: string; text?: string; data?: string; mimeType?: string }[] = [{ type: "text", text: result.text || (result.ok ? "Done." : "It did not work.") }];
  for (const image of result.images ?? []) out.push({ type: "image", data: image.data, mimeType: image.mime });
  return out;
}

export function bridgeRoutes(app: Express): void {
  app.post("/api/cli-bridge", async (req: Request, res: Response) => {
    const auth = String(req.headers.authorization ?? "");
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    const bridge = token ? open.get(keyOf(token)) : undefined;
    if (!bridge) return res.status(401).json({ detail: "This bridge is closed: its turn has ended." });
    const op = req.body?.op;
    if (op === "list") return res.json({ tools: bridge.list() });
    if (op === "call") {
      const name = typeof req.body?.name === "string" ? req.body.name : "";
      const args = req.body?.arguments && typeof req.body.arguments === "object" && !Array.isArray(req.body.arguments) ? req.body.arguments : {};
      if (!name) return res.status(400).json({ detail: "Say which tool." });
      try {
        const result = await bridge.call(name, args);
        return res.json({ content: contentOf(result), isError: !result.ok });
      } catch (err) {
        return res.json({ content: [{ type: "text", text: String(errorMessage(err)) }], isError: true });
      }
    }
    return res.status(400).json({ detail: "Ask for the list, or make a call." });
  });
}
