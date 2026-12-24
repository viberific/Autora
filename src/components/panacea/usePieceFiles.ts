import { useCallback, type MutableRefObject, type RefObject } from "react";
import type { Canvas } from "../../lib/panacea/canvas";
import { dropBox, dropSplit, dropSpot } from "../../lib/panacea/drop";
import type { SurfaceKind } from "../../lib/panacea/kinds";
import type { SurfaceInput } from "../../lib/panacea/rules";
import { placeWindow } from "../../lib/panacea/windows";
import { sure, sureOfThree, sureOr } from "../../lib/sure";
import { pieceKey, workspaceMode, type WorkspaceMode } from "../../lib/workspace";
import type { BoardHandle } from "./Board";
import type { Editor } from "./useCanvas";

/** What the server made of one file: a window's document, a piece of the canvas's own, a whole canvas, or why not. */
interface Imported {
  kind?: SurfaceKind | "engine" | "canvas"; engine?: string; artifact?: string; name?: string; px?: { w: number; h: number } | null;
  table?: SurfaceInput["table"]; doc?: SurfaceInput["doc"]; error?: string; replaceRequired?: boolean; canInsert?: boolean; canBeside?: boolean; slot?: number;
}

/**
 * Files dropped on the canvas or pasted onto it (docs/PANACEA-SPEC.md, S-C7): each one is made the right piece where it was let
 * go, whole and in view, or named with the reason it was not. A document put into the open one, or opened in its place, leaves
 * that piece where the person has it.
 */
export function usePieceFiles({ base, sessionId, phone, nativeOpen, live, board, edit, addSurface, refresh, onJump, onProblem }: {
  /** The canvas's own routes on the server. */
  base: string;
  sessionId: string;
  phone: boolean;
  nativeOpen: boolean;
  live: MutableRefObject<Canvas>;
  board: RefObject<BoardHandle | null>;
  edit: Editor;
  addSurface: (input: SurfaceInput) => void;
  refresh: () => Promise<unknown>;
  onJump?: (mode: WorkspaceMode) => void;
  onProblem: (text: string) => void;
}) {
  return useCallback((files: File[], at: { x: number; y: number }) => {
    void (async () => {
      const before = new Set(live.current.surfaces.map((x) => x.id));
      const opened: string[] = [];
      /* Every file is opened or named, never dropped without a word: a big drop opens the first few and says which it left. */
      const { take, note } = dropSplit(files);
      const problems: string[] = [];
      for (const [i, f] of take.entries()) {
        const spot = dropSpot(at, i);
        const there = new Set((live.current.windows ?? []).map((w) => w.id));
        // Its window can be on the canvas before the server has answered: it comes where the file was let go from the start.
        board.current?.expect(spot);
        try {
          const request = (how: "" | "replace" | "insert" | "beside" = "") => fetch(`${base}/import?name=${encodeURIComponent(f.name)}${how ? `&${how}=true` : ""}`, { method: "POST", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
          let res = await request();
          let body = await res.json().catch(() => null) as Imported | null;
          /* A document dropped on the open one (answer 5, S-C7): put this one in at its end, open it in a piece of its own beside
             it (CV-16, one window per file), or open it in place of that one. */
          if (res.status === 409 && body?.replaceRequired && body.canInsert && body.canBeside) {
            const how = await sureOfThree(`There is already a document open in Documents. Put ${f.name} in at its end, open it beside that one, or open it in its place (save a copy first if you want to keep it)?`, "Insert", "Open beside", "Replace");
            if (how === "cancel") continue;
            if (how === "yes" || how === "other") {
              res = await request(how === "yes" ? "insert" : "beside");
              body = await res.json().catch(() => null) as Imported | null;
            }
          } else if (res.status === 409 && body?.replaceRequired && body.canInsert) {
            const how = await sureOr(`There is already a document open in Documents. Put ${f.name} in at its end, or open it in place of that one (save a copy first if you want to keep it)?`, "Insert", "Replace");
            if (how === "cancel") continue;
            if (how === "yes") {
              res = await request("insert");
              body = await res.json().catch(() => null) as Imported | null;
            }
          }
          if (res.status === 409 && body?.replaceRequired) {
            if (!body.canInsert && !(await sure(`${body.error ?? "This replaces open work."} Save a copy first if you want to keep it.`, "Replace work"))) continue;
            res = body.artifact
              ? await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/load`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ app: "panacea", artifact: body.artifact, replace: true, ...(body.engine ? { engine: body.engine } : {}) }),
              })
              : await request("replace");
            body = await res.json().catch(() => null) as Imported | null;
          }
          if (!res.ok || !body?.kind) throw new Error(body?.error ?? `Autora answered ${res.status}`);
          if (body.kind === "engine") {
            const mode = workspaceMode(body.engine ?? "");
            if (!mode || mode === "panacea") throw new Error("The imported file did not identify a supported work surface.");
            // A document opened beside another is its own piece (`engine:pages~2`, CV-16). A phone's window is the screen.
            const id = `engine:${pieceKey(mode, body.slot ?? 1)}`;
            const size = board.current?.opens(mode);
            if (phone) board.current?.jump(id);
            else {
              opened.push(id);
              if (size && !there.has(id)) edit((d) => { placeWindow(d.windows ?? (d.windows = []), id, dropBox(d, id, size, spot), { front: true }); }, `Put ${f.name} where it was dropped`);
            }
            onJump?.(mode);
            continue;
          }
          if (body.kind === "canvas") {
            await refresh();
            requestAnimationFrame(() => board.current?.fit());
            continue;
          }
          if (!nativeOpen) {
            const open = await fetch(`${base}/open`, { method: "POST" });
            if (!open.ok) throw new Error("The native surface could not be opened.");
            await refresh();
          }
          addSurface({ kind: body.kind, name: body.name ?? f.name, artifact: body.artifact, px: body.px, table: body.table, doc: body.doc, at: spot });
        } catch (err) {
          problems.push(`${f.name}: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
          board.current?.expect(null);
        }
      }
      if (note) problems.push(note);
      if (problems.length) onProblem(problems.join(" "));
      // The person has just asked for these, so they are brought into view whole; what else is on the canvas stays as it was seen.
      window.setTimeout(() => {
        const made = [...opened, ...live.current.surfaces.filter((x) => !before.has(x.id)).map((x) => x.id)];
        if (made.length) board.current?.bringIn(made);
      }, 60);
    })();
  }, [base, addSurface, refresh, nativeOpen, onJump, sessionId, edit, phone, live, board, onProblem]);
}
