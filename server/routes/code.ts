/**
 * The Code page: projects and their files, the site a project makes (sandboxed), where a thing picked on that site is
 * written, and the model's two jobs there (a line over each part, and rewriting a part from its new English). How
 * the code reads as English is the browser's own work (src/lib/code/); this only moves files and asks the model.
 */
import fs from "node:fs";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { log } from "../logs";
import { CodeError, guidePart, rewritePart, SITE_CSP, withHelper, type Ask, type CodeNotes, type CodePage } from "../codepage";
import { languageOf } from "../../src/lib/code/translate";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2",
  ".woff": "font/woff", ".ttf": "font/ttf", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".mp4": "video/mp4", ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8", ".wasm": "application/wasm", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json",
};

export function codeRoutes(app: Express, deps: { code: CodePage; notes: CodeNotes; ask: Ask }) {
  const { code, notes, ask } = deps;

  /** Runs a handler, answering a CodeError with its own status and words, and anything else as a 500. */
  const handle = (fn: (req: Request, res: Response) => unknown | Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      const out = await fn(req, res);
      if (out !== undefined && !res.headersSent) res.json(out);
    } catch (err) {
      if (res.headersSent) return;
      if (err instanceof CodeError) { res.status(err.status).json({ error: err.message, ...("hash" in err ? { hash: (err as CodeError & { hash: string }).hash } : {}) }); return; }
      log("warn", "code", String((err as Error)?.message ?? err));
      res.status(500).json({ error: (err as Error)?.message ?? "Something went wrong." });
    }
  };
  const str = (v: unknown) => (typeof v === "string" ? v : "");

  app.get("/api/code/projects", handle(async () => ({ projects: await code.projects() })));

  app.post("/api/code/projects", handle(async (req) => {
    const p = req.body?.repo !== undefined ? await code.cloneProject(str(req.body.repo), str(req.body?.name))
      : await code.newProject(str(req.body?.name), req.body?.starter === "web" ? "web" : "empty");
    log("info", "code", `project ${p.name} made`);
    return { project: p };
  }));

  app.get("/api/code/tree", handle(async (req) => ({ files: await code.tree(str(req.query.project)) })));

  app.get("/api/code/file", handle((req) => {
    const got = code.read(str(req.query.project), str(req.query.path));
    return req.query.hashOnly ? { hash: got.hash } : got;
  }));

  app.put("/api/code/file", handle((req) => code.write(str(req.body?.project), str(req.body?.path), req.body?.text, str(req.body?.base) || undefined)));

  app.post("/api/code/new", handle((req) => { code.create(str(req.body?.project), str(req.body?.path), req.body?.dir === true); return { ok: true }; }));
  app.post("/api/code/rename", handle((req) => { code.rename(str(req.body?.project), str(req.body?.from), str(req.body?.to)); return { ok: true }; }));
  app.post("/api/code/delete", handle((req) => { code.remove(str(req.body?.project), str(req.body?.path)); return { ok: true }; }));

  app.post("/api/code/find", handle(async (req) => ({
    matches: await code.find(str(req.body?.project), {
      id: str(req.body?.id), classes: Array.isArray(req.body?.classes) ? req.body.classes.map(String) : [], text: str(req.body?.text), tag: str(req.body?.tag),
    }),
  })));

  /* What each part does, in a line. What is already known comes back at once; the rest asks the model. */
  app.post("/api/code/explain", handle(async (req) => {
    const p = str(req.body?.path);
    const sections = Array.isArray(req.body?.sections) ? req.body.sections : [];
    if (req.body?.cachedOnly) return { notes: notes.known(sections.map((s: { hash?: unknown }) => String(s?.hash ?? ""))) };
    return { notes: await notes.explain(ask, p, languageOf(p), sections) };
  }));

  app.post("/api/code/rewrite", handle(async (req) => {
    const b = req.body ?? {};
    const out = await rewritePart(ask, { path: str(b.path), text: str(b.text), from: Number(b.from), to: Number(b.to), before: str(b.before), after: str(b.after) });
    log("info", "code", `rewrote a part of ${str(b.path)} from its English`);
    return { code: out };
  }));

  app.post("/api/code/guide", handle(async (req) => {
    const b = req.body ?? {};
    return guidePart(ask, { path: str(b.path), text: str(b.text), from: Number(b.from), to: Number(b.to), english: str(b.english), question: str(b.question) });
  }));

  /* The site a project makes. Served in a sandbox (no same origin), so its scripts run but never as Autora. */
  app.get(/^\/api\/code\/site\/([^/]+)(?:\/(.*))?$/, (req: Request, res: Response) => {
    const params = req.params as unknown as Record<string, string>;
    let project = "";
    try { project = decodeURIComponent(params[0] ?? ""); } catch { /* bad escape */ }
    // The site's address must end in a slash, so the page's own relative links stay inside it.
    if (params[1] === undefined) { res.redirect(302, `${req.path}/`); return; }
    let file: string | null = null;
    try { file = code.siteFile(project, params[1] ?? ""); } catch { file = null; }
    res.setHeader("Content-Security-Policy", SITE_CSP);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (!file) { res.status(404).type("text/plain").send("Not found"); return; }
    const ext = path.extname(file).toLowerCase();
    res.setHeader("Content-Type", TYPES[ext] ?? "application/octet-stream");
    if (ext === ".html" || ext === ".htm") { res.send(withHelper(fs.readFileSync(file, "utf8"))); return; }
    fs.createReadStream(file).on("error", () => res.end()).pipe(res);
  });
}
