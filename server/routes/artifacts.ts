/**
 * The artifacts routes: what the agent made and what you uploaded, kept on disk
 * -- listing them, opening one, its thumbnail and preview, and deleting it.
 *
 * These were part of server.ts, which held every route in the app alongside the
 * turn loop and the WebSocket stream. Nothing changed in the move: the work was
 * already in server/artifacts.ts, server/thumbs.ts and server/notebooks.ts, and
 * this is only the HTTP in front of it.
 */

import { type Express, type Request, type RequestHandler, type Response } from "express";
import {
  MAX_ARTIFACT_BYTES, deleteArtifact, getArtifact, listArtifacts, moveArtifact, readArtifact, saveArtifact, type Artifact,
} from "../artifacts";
import {
  createFolder, deleteFolder, getFolder, listFolders, renameFolder, setChatFolder,
} from "../folders";
import { forgetThumb, previewOf, thumbOf } from "../thumbs";
import { forgetArtifact } from "../notebooks";
import { errorMessage } from "../../src/lib/errors";

/** A file written again keeps its id, so its address is never kept as if it could not change: the browser asks each time, and is told
    "the same" for nothing when it is. True when that was the answer. */
function unchanged(req: Request, res: Response, meta: Artifact): boolean {
  const tag = `"${meta.ts}-${meta.size}"`;
  res.setHeader("Cache-Control", "private, no-cache");
  res.setHeader("ETag", tag);
  if (req.headers["if-none-match"] !== tag || req.headers.range) return false;
  res.status(304).end();
  return true;
}

export function artifactRoutes(app: Express, deps: {
  /** Accept a file body of any type, up to MAX_ARTIFACT_BYTES. */
  rawBody: RequestHandler;
  /** Record a line in the Logs page. */
  log: (level: "debug" | "info" | "warn" | "error", topic: string, line: string) => void;
}) {
  const { log } = deps;
  app.get("/api/artifacts", (_req: Request, res: Response) => {
    res.json({ artifacts: listArtifacts(), max: MAX_ARTIFACT_BYTES, ...listFolders() });
  });

  /** A new folder, with the files and the chats to put in it. */
  app.post("/api/folders", (req: Request, res: Response) => {
    const name = String(req.body?.name ?? "").trim();
    if (!name) return res.status(400).json({ error: "A folder needs a name." });
    const folder = createFolder(name);
    place(folder.id, req.body);
    res.json({ folder });
  });

  app.patch("/api/folders/:id", (req: Request, res: Response) => {
    const folder = renameFolder(req.params.id, String(req.body?.name ?? ""));
    if (!folder) return res.status(404).json({ error: "No such folder" });
    res.json({ folder });
  });

  /** The folder goes, never a file: they go back to their chats' folders. */
  app.delete("/api/folders/:id", (req: Request, res: Response) => {
    if (!deleteFolder(req.params.id)) return res.status(404).json({ error: "No such folder" });
    res.json({ ok: true });
  });

  /** Move files and chats into a folder, or with folder null back out. */
  app.post("/api/folders/move", (req: Request, res: Response) => {
    const to = req.body?.folder === null ? null : String(req.body?.folder ?? "");
    if (to !== null && !getFolder(to)) return res.status(404).json({ error: "No such folder" });
    place(to, req.body);
    res.json({ ok: true });
  });

  function place(folder: string | null, body: any) {
    const files: unknown[] = Array.isArray(body?.files) ? body.files : [];
    const chats: unknown[] = Array.isArray(body?.chats) ? body.chats : [];
    for (const id of files) if (typeof id === "string") moveArtifact(id, folder);
    for (const chat of chats) {
      if (typeof chat !== "string" || !chat) continue;
      setChatFolder(chat, folder);
      // A chat moved is all of its files, the ones moved by hand included.
      for (const a of listArtifacts()) if (a.session === chat && a.folder) moveArtifact(a.id, null);
    }
  }

  /** The body is the file itself, sent as octet-stream so the JSON parser
      above leaves it alone; its name and type ride in headers, so there is no
      multipart parser to add for the one form that needs one. */
  app.post(
    "/api/artifacts",
    deps.rawBody,
    (req: Request, res: Response) => {
      const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (data.byteLength === 0) return res.status(400).json({ error: "The file is empty." });
      let name = "upload";
      try {
        name = decodeURIComponent(String(req.headers["x-file-name"] || "upload"));
      } catch {
        // A malformed name is not worth refusing the file over.
      }
      try {
        const artifact = saveArtifact({
          origin: "user", name, data, mime: String(req.headers["x-file-type"] || ""),
        });
        log("info", "artifacts", `uploaded ${artifact.name} (${artifact.size} bytes)`);
        res.json({ artifact });
      } catch (err) {
        res.status(400).json({ error: errorMessage(err, "Could not save the file.") });
      }
    },
  );

  app.get("/api/artifacts/:id", (req: Request, res: Response) => {
    const meta = getArtifact(req.params.id);
    const data = meta ? readArtifact(meta.id) : null;
    if (!meta || !data) return res.status(404).json({ error: "No such artifact" });
    if (unchanged(req, res, meta)) return;
    const download = req.query.download !== undefined;
    // Uploaded HTML or SVG opened inline would run with this app's origin;
    // only pictures and PDFs are shown in place, everything else downloads.
    const inline = !download && (
      (meta.mime.startsWith("image/") && meta.mime !== "image/svg+xml") ||
      meta.mime === "application/pdf" || meta.mime === "text/plain" ||
      meta.mime.startsWith("audio/") || meta.mime.startsWith("video/"));
    res.setHeader("Content-Type", inline ? meta.mime : "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader(
      "Content-Disposition",
      `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
    );
    res.setHeader("Accept-Ranges", "bytes");
    /* A video or sound in the chat is played from here: the player asks for pieces to seek, and a file that refused
       them could only be played from the start. One range is enough for every player. */
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? "").trim());
    if (range && (range[1] || range[2])) {
      const size = data.byteLength;
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) {
        res.setHeader("Content-Range", `bytes */${size}`);
        return res.status(416).end();
      }
      res.status(206);
      res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
      res.setHeader("Content-Length", String(end - start + 1));
      return res.end(data.subarray(start, end + 1));
    }
    res.setHeader("Content-Length", String(data.byteLength));
    res.end(data);
  });

  /** The small picture of a file the page shows on its card. Drawn once for
      the file as it is, and again when the file has been written again. */
  app.get("/api/artifacts/:id/thumb", async (req: Request, res: Response) => {
    const meta = getArtifact(req.params.id);
    if (!meta) return res.status(404).json({ error: "No such artifact" });
    let file: string | null = null;
    try {
      file = await thumbOf(meta);
    } catch {
      file = null;
    }
    if (!file) {
      // Not cached: this kind may become drawable (a renderer can come back).
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).json({ error: "There is no picture of this file." });
    }
    if (unchanged(req, res, meta)) return;
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.sendFile(file, { cacheControl: false, etag: false, lastModified: false }, (err?: Error) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  });

  /** The first lines of a document that has no picture to draw, for the
      card to show as text instead of a grey tile. */
  app.get("/api/artifacts/:id/preview", (req: Request, res: Response) => {
    const meta = getArtifact(req.params.id);
    if (!meta) return res.status(404).json({ error: "No such artifact" });
    const preview = previewOf(meta);
    if (!preview) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).json({ error: "There is nothing to read out of this file." });
    }
    if (unchanged(req, res, meta)) return;
    res.json(preview);
  });

  app.delete("/api/artifacts/:id", (req: Request, res: Response) => {
    if (!deleteArtifact(req.params.id)) return res.status(404).json({ error: "No such artifact" });
    forgetArtifact(req.params.id);
    forgetThumb(req.params.id);
    res.json({ ok: true });
  });
}
