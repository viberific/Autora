/**
 * Saved files (artifacts): artifact_save, artifact_list and artifact_read.
 * Part of TOOL_HANDLERS in server/tools.ts, which spreads this list into the one map runTool looks up.
 */
import { MAX_ARTIFACT_BYTES, artifactPath, formatSize, getArtifact, isText, listArtifacts, readArtifact, sameArtifact, saveArtifact } from "../artifacts";
import { CONTEXT_CONFIG } from "../context";
import { folderOfFile, getFolder } from "../folders";
import { addEntries } from "../notebooks";
import fs from "node:fs";
import path from "node:path";
import { notebookFor, terminalDir, type ToolHandler } from "../tools";

function artifactLine(a: { id: string; origin: string; name: string; mime: string; size: number; ts: number; note?: string; session?: string; folder?: string }) {
  const who = a.origin === "user" ? "uploaded by the person" : "made by you";
  const when = new Date(a.ts).toISOString().slice(0, 16).replace("T", " ");
  const folder = folderOfFile(a);
  const where = folder ? `, in the folder "${getFolder(folder)?.name ?? folder}"` : "";
  return `- ${a.id}  ${a.name}  (${a.mime}, ${formatSize(a.size)}, ${who}, ${when}${where})${
    a.note ? ` -- ${a.note.replace(/\s+/g, " ").slice(0, 120)}` : ""}`;
}

export const artifactsHandlers: [string[], ToolHandler][] = [
  // ------------------------------------------------------ artifacts --
  [["artifact_save"], async (_spec, args, ctx) => {
    const name = String(args.name ?? "").trim();
    if (!name) return { ok: false, summary: "An artifact needs a file name." };
    const given = String(args.path ?? "").trim();
    // Relative to where the terminal runs, which is where the agent just
    // made the file -- not to wherever the server was started from.
    const from = given ? path.resolve(terminalDir(), given) : "";
    let data: Buffer;
    if (from) {
      if (!fs.existsSync(from)) return { ok: false, summary: `There is no file at ${from}.` };
      const stat = fs.statSync(from);
      if (!stat.isFile()) return { ok: false, summary: `${from} is not a file.` };
      if (stat.size > MAX_ARTIFACT_BYTES) {
        return { ok: false, summary: `${from} is ${formatSize(stat.size)}; artifacts are capped at ${formatSize(MAX_ARTIFACT_BYTES)}.` };
      }
      data = fs.readFileSync(from);
    } else if (typeof args.content === "string") {
      data = Buffer.from(args.content, "utf8");
    } else {
      return { ok: false, summary: "Give either the file's content or a path to it." };
    }
    // Saving a name that is already up there rewrites that artifact, so
    // say which happened: "saved" reads as a new card beside the old one.
    const had = sameArtifact(name, ctx.session);
    const art = saveArtifact({
      origin: "agent", name, data, session: ctx.session,
      note: String(args.note ?? "").trim() || undefined,
    });
    const filedIn = String(args.notebook ?? "").trim();
    let filed = "";
    if (filedIn) {
      const { book, made } = notebookFor(filedIn);
      addEntries(book.id, [{ artifact: art.id, text: args.note }], "agent");
      filed = made ? ` Filed in a new notebook ${book.id}, "${book.title}".` : ` Filed in "${book.title}" (${book.id}).`;
    }
    return {
      ok: true,
      summary: (had
        ? `Updated the artifact ${art.id} (${art.name}, ${formatSize(art.size)}); there is one copy of it on the Artifacts page, now holding this version.`
        : `Saved as artifact ${art.id} (${art.name}, ${formatSize(art.size)}). The person can open and download it from the Artifacts page.`) + filed,
      preview: `${art.name} · ${formatSize(art.size)}`,
    };
  }],
  [["artifact_list"], async (_spec, args, _ctx) => {
    const origin = String(args.origin ?? "all");
    const all = listArtifacts().filter((a) => origin === "all" || a.origin === origin);
    if (all.length === 0) {
      return { ok: true, summary: "There are no artifacts yet.", preview: "0 artifacts" };
    }
    return {
      ok: true,
      summary: all.slice(0, 200).map(artifactLine).join("\n"),
      preview: `${all.length} artifact${all.length === 1 ? "" : "s"}`,
    };
  }],
  [["artifact_read"], async (_spec, args, ctx) => {
    const id = String(args.id ?? "").trim();
    const meta = getArtifact(id);
    const data = meta ? readArtifact(id) : null;
    if (!meta || !data) return { ok: false, summary: `There is no artifact "${id}". Use artifact_list to see what there is.` };
    if (meta.mime.startsWith("image/") && meta.mime !== "image/svg+xml") {
      const blob = ctx.putBlob(data, meta.mime);
      ctx.showImage(blob, meta.name, meta.name);
      return {
        ok: true,
        summary: `${artifactLine(meta)}\nThe image is now shown in the conversation.`,
        preview: meta.name,
      };
    }
    if (!isText(meta.mime)) {
      if (meta.mime === "application/pdf") {
        return {
          ok: true,
          summary: `${artifactLine(meta)}\nA PDF: read it with pdf_read (text, form fields, attachments) and see its pages with pdf_look.`,
          preview: meta.name,
        };
      }
      return {
        ok: true,
        summary: `${artifactLine(meta)}\nNot a text file. It is on this host at ${
              artifactPath(meta.id)} if the terminal can read it (pdftotext, unzip, python...).`,
        preview: meta.name,
      };
    }
    const text = data.toString("utf8");
    const room = CONTEXT_CONFIG.maxToolTokens * 4 - 200;
    const offset = Math.max(0, Number(args.offset) || 0);
    const length = Math.min(room, Math.max(1, Number(args.length) || room));
    const part = text.slice(offset, offset + length);
    const rest = text.length - (offset + part.length);
    return {
      ok: true,
      summary: `${meta.name} (${text.length} characters${offset ? `, from ${offset}` : ""}):\n\n${part}${
            rest > 0 ? `\n\n[${rest} more characters -- read on with offset ${offset + part.length}]` : ""}`,
      preview: meta.name,
    };
  }],
];
