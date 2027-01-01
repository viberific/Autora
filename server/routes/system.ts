/**
 * The server's own routes: its version and how to reach it, the certificate
 * authority behind its https listener, the host report for the System and Status pages, and its log.
 *
 * These were part of server.ts, which held every route in the app alongside the
 * turn loop and the WebSocket stream. Nothing changed in the move. The values
 * that belong to the listener arrive in `deps`, since they are made at startup
 * and change while it runs.
 */

import type { Express, Request, Response } from "express";
import os from "node:os";
import { errorMessage } from "../../src/lib/errors";
import { exportOf, readLogs, writeExport, type LogLevel } from "../logs";

export function systemRoutes(app: Express, deps: {
  /** The app's version, reported to the page. */
  version: string;
  /** The https listener's settings, and whether it is up. */
  secure: { enabled: boolean; port: number; listening: boolean };
  /** The authority behind its certificates, when Autora issues its own. */
  caPem: () => string | null;
  /** The chats held in memory, for the host report's counts. */
  sessions: () => ReadonlyMap<string, { busy?: boolean }>;
  /** How many browsers are open. */
  browsers: () => number;
  /** Where the settings are saved. */
  stateFile: () => string;
}) {
  const { version, secure } = deps;

  app.get("/api/logs", async (req: Request, res: Response) => {
    const level = ["debug", "info", "warn", "error"].includes(String(req.query.level))
      ? (String(req.query.level) as LogLevel) : undefined;
    const number = (v: unknown) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : undefined);
    try {
      res.json(await readLogs({
        level,
        component: req.query.component ? String(req.query.component) : undefined,
        q: req.query.q ? String(req.query.q) : undefined,
        after: number(req.query.after),
        before: number(req.query.before),
        version: req.query.version ? String(req.query.version) : undefined,
        run: req.query.run === "1",
        limit: number(req.query.limit),
      }));
    } catch (err) {
      res.status(500).json({ error: errorMessage(err) });
    }
  });

  /** The saved logs of the versions ticked, as a download: ?version=0.9.553&version=0.9.554 (none: all of them). */
  app.get("/api/logs/export", async (req: Request, res: Response) => {
    const asked = [req.query.version ?? []].flat().map(String);
    const found = exportOf(asked);
    if (!found) return res.status(404).json({ error: "There is no saved log of that version." });
    res.setHeader("Content-Type", found.versions.length === 1 ? "text/plain; charset=utf-8" : "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${found.name}"`);
    res.setHeader("Cache-Control", "no-store");
    try {
      await writeExport(found.versions, res, req.query.tz ? String(req.query.tz) : undefined);
      res.end();
    } catch {
      // Part of it has gone out already: a download cut short says so itself.
      res.destroy();
    }
  });

  // 1. Origin & Runtime Info
  app.get("/api/origin", (req: Request, res: Response) => {
    res.json({
      secure_port: secure.enabled ? secure.port : null,
      secure_listening: secure.listening,
      // Whether /autora-ca.crt has an authority to hand out: only when the
      // certificates are Autora's own rather than a real one from files.
      certificate: Boolean(deps.caPem()),
      version,
    });
  });

  /** The authority behind the https listener's certificates, to install on a
      device so they are trusted there (Settings -> Trust this server). */
  app.get("/autora-ca.crt", (_req: Request, res: Response) => {
    const pem = deps.caPem();
    if (!pem) return res.status(404).type("text/plain").send("This server is not issuing its own certificates.");
    res.setHeader("Content-Type", "application/x-x509-ca-cert");
    res.setHeader("Content-Disposition", 'attachment; filename="autora-ca.crt"');
    res.setHeader("Cache-Control", "no-store");
    res.send(deps.caPem() ?? "");
  });

  /** The host, for the System and Status pages. */
  app.get("/api/system", (_req: Request, res: Response) => {
    const mem = process.memoryUsage();
    res.json({
      version,
      node: process.version,
      platform: `${os.type()} ${os.release()} (${os.arch()})`,
      hostname: os.hostname(),
      uptime_s: Math.round(process.uptime()),
      host_uptime_s: Math.round(os.uptime()),
      cpus: os.cpus().length,
      load: os.loadavg(),
      memory: { rss: mem.rss, heap: mem.heapUsed, total: os.totalmem(), free: os.freemem() },
      sessions: deps.sessions().size,
      busy: Array.from(deps.sessions().values()).filter((s) => s.busy).length,
      browsers: deps.browsers(),
      state_file: deps.stateFile(),
      cwd: process.cwd(),
    });
  });
}
