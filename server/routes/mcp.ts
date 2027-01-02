/**
 * The MCP (integrations) routes: listing the connected servers and the suggested
 * ones, adding, changing, reconnecting and removing them.
 *
 * These were part of server.ts, which held every route in the app alongside the
 * turn loop and the WebSocket stream. Nothing changed in the move except what it
 * can see: the server list it reads and writes arrives in `deps`, so this file
 * cannot reach back into server.ts unnoticed.
 */

import type { Express, Request, Response } from "express";
import type { McpServerConfig } from "../mcp";
import { completeSignIn, connect as connectMcp, forget as forgetMcp, signOut, startSignIn, statusOf as mcpStatus } from "../mcp";
import { fromAnotherSite } from "../crosssite";
import { CALLBACK_PATH, originOf, serverForState } from "../mcpauth";
import { existing as existingMcp, install as installMcp, planOffer } from "../mcpoffer";
import { catalogForPage, suggested as mcpSuggested } from "../mcpcatalog";
import { errorMessage } from "../../src/lib/errors";

const MASK = "••••••";

export function mcpRoutes(app: Express, deps: {
  /** The configured servers, read and written in place. */
  servers: McpServerConfig[];
  /** Persist the settings after a change. */
  save: () => void;
  /** Record a line in the Logs page. */
  log: (level: "debug" | "info" | "warn" | "error", topic: string, line: string) => void;
  /** Turn a stored secret name into its value, for ${secret:NAME} in configs. */
  secretFor: (name: string) => string | null;
  /** The names in the secret store, which a suggested server can ask for. */
  secretNames: () => string[];
  /** Recent session titles and the standing instruction, which the suggestion
      is read against. */
  suggestionSeed: () => string;
  /** Validate and normalise a posted config. */
  sane: (raw: unknown) => McpServerConfig;
}) {
  const { servers, save, log, secretNames, suggestionSeed, sane: saneMcp } = deps;
  const isSecretRef = (v: string) => /^(Bearer )?\$\{secret:[A-Za-z_][A-Za-z0-9_]*\}$/.test(v);
  const mcpView = () => servers.map((cfg) => ({
    ...cfg,
    // Values of env vars and headers are usually secrets: shown masked, and a
    // masked value sent back means "keep what you have".
    // A reference to the secret store is not itself a secret: shown as written.
    env: cfg.env ? Object.fromEntries(Object.entries(cfg.env).map(([k, v]) => [k, isSecretRef(v) ? v : MASK])) : undefined,
    headers: cfg.headers ? Object.fromEntries(Object.entries(cfg.headers).map(([k, v]) => [k, isSecretRef(v) ? v : MASK])) : undefined,
    ...mcpStatus(cfg.id),
  }));
  const keepMasked = (next: Record<string, string> | undefined, prev: Record<string, string> | undefined) => {
    if (!next) return next;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(next)) out[k] = v === MASK ? (prev?.[k] ?? "") : v;
    return out;
  };

  app.get("/api/mcp", (_req: Request, res: Response) => {
    res.json({ servers: mcpView(), catalog: catalogForPage(secretNames()) });
  });

  /**
   * Servers worth suggesting to this install, from what it already shows
   * about itself: a key in the secret store, or a word in what the person has
   * said. See suggested() in server/mcpcatalog.ts for what it weighs and why
   * an empty list is a fine answer.
   *
   * The text it reads is the standing instructions and the titles of recent
   * chats -- the two things here that are already about what this install is
   * for. It does not read the threads themselves: ranking a suggestion is not
   * worth walking every log on the disk for.
   */
  app.get("/api/mcp/suggested", (_req: Request, res: Response) => {
    const installed = servers.map((s) => s.name);
    const secrets = secretNames();
    const found = mcpSuggested({
      installed,
      secrets,
      text: suggestionSeed(),
      limit: 3,
    });
    res.json({
      suggested: found.map((e) => ({
        id: e.id,
        name: e.name,
        title: e.plain ?? e.title,
        summary: e.summary,
        better: e.better,
        reason: e.reason,
      })),
    });
  });

  /**
   * Set one from the catalog up, from the page rather than from the agent's card.
   *
   * The offer and the install are the same code the agent uses (see
   * server/mcpoffer.ts): planOffer builds it from the catalog id, install
   * writes the config and connects. Nothing here reaches past that, which is
   * why a suggestion cannot install something the offer path could not.
   */
  app.post("/api/mcp/catalog/:id/install", async (req: Request, res: Response) => {
    // The offer path wants the agent's one line on why; pressing the button
    // on the page is the person's own reason, so give it one. Without it every
    // "Set it up" failed with the agent's "say why" message.
    const plan = planOffer({ ...(req.body?.params ?? {}), server: req.params.id, why: "Set up from the Integrations page." });
    if (typeof plan === "string") return res.status(400).json({ error: plan });
    if (existingMcp(plan.name)) {
      return res.status(400).json({ error: `There is already a server called "${plan.name}".` });
    }
    const outcome = await installMcp({ ...plan, build: () => ({ ...plan.build(), origin: "person" }) });
    log("info", "mcp", `server ${plan.name} installed from the Integrations page: ${outcome.ok ? "connected" : "failed"}`);
    if (!outcome.ok) return res.status(400).json({ error: outcome.error ?? "It did not connect.", missing: outcome.missing });
    res.json({ ok: true, name: plan.name, tools: outcome.tools, missing: outcome.missing });
  });

  app.post("/api/mcp", async (req: Request, res: Response) => {
    const cfg = saneMcp({ ...req.body, id: undefined });
    if (!cfg) return res.status(400).json({ error: "A server needs a name." });
    if (servers.some((s) => s.name.toLowerCase() === cfg.name.toLowerCase())) {
      return res.status(400).json({ error: `There is already a server called "${cfg.name}".` });
    }
    servers.push(cfg);
    save();
    await connectMcp(cfg);
    res.json({ servers: mcpView(), catalog: catalogForPage(secretNames()) });
  });

  app.patch("/api/mcp/:id", async (req: Request, res: Response) => {
    const index = servers.findIndex((s) => s.id === req.params.id);
    if (index < 0) return res.status(404).json({ error: "No such server." });
    const prev = servers[index];
    const next = saneMcp({ ...prev, ...req.body, id: prev.id });
    if (!next) return res.status(400).json({ error: "A server needs a name." });
    next.env = keepMasked(next.env, prev.env);
    next.headers = keepMasked(next.headers, prev.headers);
    servers[index] = next;
    save();
    await connectMcp(next);
    res.json({ servers: mcpView(), catalog: catalogForPage(secretNames()) });
  });

  app.post("/api/mcp/:id/reconnect", async (req: Request, res: Response) => {
    const cfg = servers.find((s) => s.id === req.params.id);
    if (!cfg) return res.status(404).json({ error: "No such server." });
    await connectMcp(cfg);
    res.json({ servers: mcpView(), catalog: catalogForPage(secretNames()) });
  });

  /* ------------------------------------------------------------ signing in --
     See server/mcpauth.ts for the whole flow. These two answer the person's
     browser in a tab of its own, so they answer with a small page, not JSON. */
  const page = (res: Response, status: number, title: string, line: string) => {
    const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    res.status(status).type("html").set("Cache-Control", "no-store").send(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<title>${esc(title)}</title><body style="font:16px system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem">` +
      `<h1 style="font-size:1.3rem">${esc(title)}</h1><p>${esc(line)}</p><p><a href="/">Back to Autora</a></p></body>`,
    );
  };

  app.get(CALLBACK_PATH, async (req: Request, res: Response) => {
    const state = String(req.query.state ?? "");
    const id = serverForState(state);
    const cfg = id ? servers.find((s) => s.id === id) : undefined;
    if (!cfg) {
      return page(res, 400, "Sign-in not recognised",
        "This sign-in was not started from this Autora, or it was started more than 15 minutes ago. Press Sign in on the Integrations page again.");
    }
    const refused = String(req.query.error ?? "");
    if (refused) {
      const said = String(req.query.error_description ?? refused).slice(0, 300);
      log("warn", "mcp", `${cfg.name}: sign-in refused (${said})`);
      return page(res, 400, `${cfg.name}: not signed in`, `The sign-in service said: ${said}`);
    }
    const code = String(req.query.code ?? "");
    if (!code) return page(res, 400, `${cfg.name}: not signed in`, "The sign-in service sent no code back. Press Sign in again.");
    try {
      await completeSignIn(cfg, code);
      const status = mcpStatus(cfg.id);
      if (status.status !== "connected") {
        return page(res, 502, `${cfg.name}: signed in, not connected`, status.error ?? "It did not connect after signing in.");
      }
      return page(res, 200, `Signed in to ${cfg.name}`,
        `Its ${status.tools.length} tool${status.tools.length === 1 ? " is" : "s are"} ready for the agent. You can close this tab.`);
    } catch (err) {
      log("error", "mcp", `${cfg.name}: sign-in failed: ${errorMessage(err)}`);
      return page(res, 502, `${cfg.name}: not signed in`, String(errorMessage(err)).slice(0, 300));
    }
  });

  /* A link the page opens in a new tab, so a GET; but it starts a sign-in and can renew a saved token, so a link on
     another website (which crosssite.ts lets through for a GET) must not be able to start one. */
  app.get("/api/mcp/:id/signin", async (req: Request, res: Response) => {
    if (fromAnotherSite(req.headers)) return page(res, 403, "Refused", "A sign-in starts from Autora's own Integrations page.");
    const cfg = servers.find((s) => s.id === req.params.id);
    if (!cfg) return page(res, 404, "No such server", "It may have been removed.");
    const origin = originOf(req.headers, req.protocol);
    if (!origin) return page(res, 400, "Cannot sign in from here", "Autora could not tell which address your browser reached it at.");
    try {
      const to = await startSignIn(cfg, `${origin}${CALLBACK_PATH}`);
      if (!to) return page(res, 200, `Signed in to ${cfg.name}`, "The saved sign-in was renewed, so there was nothing to type. You can close this tab.");
      const target = new URL(to);
      if (target.protocol !== "https:" && target.protocol !== "http:") throw new Error("Its sign-in page is not a web address.");
      log("info", "mcp", `${cfg.name}: sign-in started, sent to ${target.host}`);
      return res.redirect(302, target.toString());
    } catch (err) {
      log("error", "mcp", `${cfg.name}: could not start a sign-in: ${errorMessage(err)}`);
      return page(res, 502, `Cannot sign in to ${cfg.name}`, String(errorMessage(err)).slice(0, 300));
    }
  });

  app.post("/api/mcp/:id/signout", async (req: Request, res: Response) => {
    const cfg = servers.find((s) => s.id === req.params.id);
    if (!cfg) return res.status(404).json({ error: "No such server." });
    await signOut(cfg);
    res.json({ servers: mcpView(), catalog: catalogForPage(secretNames()) });
  });

  app.delete("/api/mcp/:id", async (req: Request, res: Response) => {
    const cfg = servers.find((s) => s.id === req.params.id);
    if (!cfg) return res.status(404).json({ error: "No such server." });
    /* Forget it completely: its process, and the cached tools that would
       otherwise keep it advertised after it is gone. */
    await forgetMcp(cfg.id);
    /* In place, not filter: the caller holds this array as `state.mcpServers`,
       and replacing it here would leave the settings pointing at the old one. */
    servers.splice(0, servers.length, ...servers.filter((s) => s.id !== cfg.id));
    save();
    log("info", "mcp", `${cfg.name}: removed`);
    res.json({ servers: mcpView(), catalog: catalogForPage(secretNames()) });
  });
}
