/**
 * Automations (flows): listing, making, changing, running and removing them; the address a webhook flow listens on;
 * and a first draft from a sentence. What a flow is: src/lib/flows/blocks.ts. How it runs: server/flows.ts. Its
 * clock and storage: server/flowservice.ts.
 */

import express, { type Express, type Request, type Response } from "express";
import { log } from "../logs";
import type { FlowService, StoredFlow } from "../flowservice";

/** How long Run waits for a flow to finish before answering that it is still going. */
const RUN_WAIT_MS = 45_000;

export function flowRoutes(app: Express, deps: {
  flows: FlowService;
  /** A flow drafted by a model from what the person wrote. Throws with a reason the person can read. */
  draft: (text: string) => Promise<{ name: string; when: unknown; steps: unknown }>;
  /** An old schedule or trigger made into a flow, and the old one gone. Null when there is no such one. */
  adopt: (kind: "job" | "trigger", id: string) => StoredFlow | null;
}) {
  const { flows } = deps;
  const origin = (req: Request) => `${req.protocol}://${req.get("host") ?? "localhost"}`;
  const view = (req: Request, f: StoredFlow) => flows.view(f, origin(req));

  app.get("/api/flows", (req: Request, res: Response) => {
    res.json({ flows: flows.flows.map((f) => view(req, f)) });
  });

  app.post("/api/flows", (req: Request, res: Response) => {
    const made = flows.create(req.body ?? {}, "person");
    log("info", "flows", `${made.id} made (${made.name})`);
    res.json({ flow: view(req, made), ...(made.token ? { token: made.token } : {}) });
  });

  app.patch("/api/flows/:id", (req: Request, res: Response) => {
    const f = flows.find(req.params.id);
    if (!f) return res.status(404).json({ error: "There is no such automation." });
    const hadToken = Boolean(f.token);
    flows.update(f, req.body ?? {});
    /* Clearing what it remembers: the next "has changed" starts from a fresh first look. */
    if (req.body?.forget === true) f.memory = {};
    res.json({ flow: view(req, f), ...(!hadToken && f.token ? { token: f.token } : {}) });
  });

  app.delete("/api/flows/:id", (req: Request, res: Response) => {
    if (!flows.remove(req.params.id)) return res.status(404).json({ error: "There is no such automation." });
    log("info", "flows", `${req.params.id} deleted`);
    res.json({ ok: true });
  });

  /** Run it now. Answers with the run when it finishes within RUN_WAIT_MS, else says it is still going. */
  app.post("/api/flows/:id/run", async (req: Request, res: Response) => {
    const f = flows.find(req.params.id);
    if (!f) return res.status(404).json({ error: "There is no such automation." });
    if (flows.running(f.id)) return res.status(409).json({ error: "It is running already." });
    const running = flows.run(f, req.body?.test === true ? "test" : "manual", typeof req.body?.body === "string" ? req.body.body : undefined);
    const waited = await Promise.race([running, new Promise<"later">((r) => setTimeout(() => r("later"), RUN_WAIT_MS).unref?.())]);
    if (waited === "later") return res.json({ running: true, flow: view(req, f) });
    res.json({ run: waited, flow: view(req, f) });
  });

  app.post("/api/flows/:id/rotate", (req: Request, res: Response) => {
    const f = flows.find(req.params.id);
    if (!f || f.when.kind !== "webhook") return res.status(404).json({ error: "That automation does not start from a web address." });
    const token = flows.rotate(f);
    res.json({ token, flow: view(req, f) });
  });

  /** The address the rest of the world calls. Plain text is accepted as well as JSON: it is what a script sends. */
  function hook(req: Request, res: Response) {
    const f = flows.find(req.params.id);
    const header = String(req.get("x-autora-token") ?? "");
    const bearer = String(req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const refused = flows.hookRefusal(f, header || bearer || String(req.query.token ?? ""));
    if (refused || !f) {
      if (f) log("info", "flows", `${f.id} refused a call: ${refused?.error}`);
      return res.status(refused?.status ?? 404).json({ error: refused?.error ?? "There is no such automation." });
    }
    if (flows.running(f.id)) return res.status(429).json({ error: "It is still running from the last call." });
    const raw = typeof req.body === "string" ? req.body : req.body && Object.keys(req.body).length ? JSON.stringify(req.body) : "";
    void flows.run(f, "webhook", raw.slice(0, 200_000));
    res.status(202).json({ ok: true });
  }
  app.post("/api/flows/:id/hook", express.text({ type: ["text/*", "application/x-www-form-urlencoded"], limit: "1mb" }), hook);

  /** "Edit as blocks" on an old schedule or trigger. */
  app.post("/api/flows/adopt", (req: Request, res: Response) => {
    const kind = req.body?.kind === "trigger" ? "trigger" : req.body?.kind === "job" ? "job" : null;
    // Pressed in another window already: the automation it became is the one to open.
    const id = String(req.body?.id ?? ""), made = kind ? deps.adopt(kind, id) ?? flows.byLegacy(id) : null;
    if (!made) return res.status(404).json({ error: "That schedule is not here any more. It was deleted, or already made into an automation: the list is up to date now." });
    log("info", "flows", `${req.body.id} became ${made.id}`);
    res.json({ flow: view(req, made) });
  });

  /* A trigger that became a flow keeps its address: whatever calls it was told that address once and should not have to
     change. Anything else falls through to the triggers' own route. */
  app.post(
    "/api/triggers/:id/fire",
    express.text({ type: ["text/*", "application/x-www-form-urlencoded"], limit: "1mb" }),
    (req: Request, res: Response, next: express.NextFunction) => {
      const f = flows.byLegacy(req.params.id);
      if (!f) return next();
      req.params.id = f.id;
      return hook(req, res);
    },
  );

  app.post("/api/flows/draft", async (req: Request, res: Response) => {
    const text = String(req.body?.text ?? "").trim().slice(0, 2000);
    if (!text) return res.status(400).json({ error: "Say what it should do." });
    try {
      res.json({ draft: await deps.draft(text) });
    } catch (err) {
      res.status(502).json({ error: (err as Error)?.message ?? "It could not be drafted." });
    }
  });
}
