/**
 * Explainer widgets' two routes: the Three.js runtime they load (server/widgets.ts), and the report of an error one
 * threw in the person's browser, which becomes an event the agent reads. Moved out of server.ts as it was.
 */

import type { Express, Request, Response } from "express";
import type { Session } from "../session-types";
import { threeRuntime } from "../widgets";

export function widgetRoutes(app: Express, deps: {
  sessions: ReadonlyMap<string, Session>;
  emitEvent: (session: Session, kind: string, actor: "system", payload: Record<string, unknown>) => unknown;
}) {
  const { sessions, emitEvent } = deps;

  /* Three.js for explainer widgets, as the one file src/widget/three.ts
     bundles it into (see there for why). */
  app.get("/widget/three.js", (_req: Request, res: Response) => {
    threeRuntime().then(
      (code) => {
        res.setHeader("Content-Type", "text/javascript; charset=utf-8");
        res.setHeader("Cache-Control", `private, max-age=${process.env.NODE_ENV === "production" ? 86400 : 0}`);
        res.send(code);
      },
      (err: any) => {
        res.status(500).type("text/plain").send(`The widget runtime is not available: ${err?.message ?? err}`);
      },
    );
  });

  /* An explainer widget threw in the person's browser. Logged as an event
     so the agent reads it with the conversation (see historyFor) and can
     fix what it made; each distinct error once per widget. */
  app.post("/api/sessions/:id/widgets/:seq/error", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    const seq = Number(req.params.seq);
    const shown = session.events.find((e) => e.seq === seq && e.kind === "media.widget");
    const error = String(req.body?.error ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
    if (!shown || !error) return res.status(400).json({ error: "No such widget, or no error" });
    const already = session.events.some((e) =>
      e.kind === "media.widget.error" && e.payload?.widget === seq && e.payload?.error === error);
    if (!already) {
      emitEvent(session, "media.widget.error", "system", {
        widget: seq, title: shown.payload?.title ?? "", artifact: shown.payload?.artifact ?? null, error,
      });
    }
    res.json({ ok: true });
  });
}
