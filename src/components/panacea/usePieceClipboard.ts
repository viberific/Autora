import { useCallback, useRef, type MutableRefObject } from "react";
import { copyText } from "../../lib/clipboard";
import { removeSurface, type Canvas, type Surface } from "../../lib/panacea/canvas";
import { copySurfaceTo, type SurfaceInput } from "../../lib/panacea/rules";
import { looksTabular, splitDelimited, tableFrom, tableName } from "../../lib/panacea/surfaces";
import type { Editor } from "./useCanvas";

type Point = { x: number; y: number };

/** What Copy puts on the clipboard: a mark naming the pieces, which a paste on the canvas reads back. */
const copyMark = (pieces: readonly Surface[]) => `autora-piece:${pieces.map((s) => s.id).join(",")}`;
const named = (pieces: readonly Surface[]) => (pieces.length > 1 ? `${pieces.length} pieces` : pieces[0]!.title);

/**
 * Copy, Cut, Duplicate and Paste on the canvas (docs/PANACEA-SPEC.md, S-S1, S-S3, S-C5a). Pieces copied or cut, one or several,
 * are kept here with a mark on the clipboard that says which, so Ctrl+V or the canvas menu's Paste puts them where they are
 * pasted: copies, or the pieces themselves the first time after a cut. Rows pasted are a table, and words are a document.
 */
export function usePieceClipboard({ live, edit, tell, say, onProblem, addSurface, onFiles }: {
  live: MutableRefObject<Canvas>;
  edit: Editor;
  /** Lets the agent know, with its next turn. */
  tell: (text: string) => Promise<void>;
  /** A line the person sees for a moment. */
  say: (text: string) => void;
  onProblem: (text: string) => void;
  addSurface: (input: SurfaceInput) => void;
  onFiles: (files: File[], at: Point) => void;
}) {
  const copied = useRef<{ pieces: Surface[]; cut: boolean } | null>(null);
  const duplicateSurface = useCallback((s: Surface, at?: Point) => {
    let err: string | null = null;
    edit((d) => { const made = copySurfaceTo(d, s, at); if ("error" in made) err = made.error; }, `Copied ${s.title}`);
    if (err) onProblem(err);
    else void tell(`made a copy of ${s.title}`);
  }, [edit, tell, onProblem]);

  const copyPieces = useCallback((ids: readonly string[], cut: boolean) => {
    const pieces = live.current.surfaces.filter((x) => ids.includes(x.id));
    if (!pieces.length) return false;
    copied.current = { pieces: JSON.parse(JSON.stringify(pieces)) as Surface[], cut };
    void copyText(copyMark(pieces));
    const what = named(pieces);
    if (cut) {
      edit((d) => { for (const s of pieces) removeSurface(d, s.id); }, `Cut ${what}`);
      void tell(`cut ${what} from the canvas`);
    }
    say(`${cut ? "Cut" : "Copied"} ${what}. Paste puts ${pieces.length > 1 ? "them" : "it"} where you point.`);
    return true;
  }, [edit, tell, live, say]);

  const pastePieces = useCallback((at: Point) => {
    const held = copied.current;
    if (!held) return;
    const { pieces, cut } = held;
    held.cut = false;
    const left = Math.min(...pieces.map((s) => s.x)), right = Math.max(...pieces.map((s) => s.x + s.w));
    const top = Math.min(...pieces.map((s) => s.y)), bottom = Math.max(...pieces.map((s) => s.y + s.h));
    const what = named(pieces);
    let err: string | null = null;
    edit((d) => {
      for (const s of pieces) {
        // Several keep their places beside each other, about the point.
        const made = copySurfaceTo(d, s, { x: at.x + s.x + s.w / 2 - (left + right) / 2, y: at.y + s.y + s.h / 2 - (top + bottom) / 2 }, cut);
        if ("error" in made) { err = made.error; return; }
      }
    }, `${cut ? "Moved" : "Copied"} ${what}`);
    if (err) onProblem(err);
    else void tell(cut ? `put ${what} back on the canvas` : `made a copy of ${what}`);
  }, [edit, tell, onProblem]);

  const onPaste = useCallback((text: string, at: Point) => {
    if (copied.current && text.trim() === copyMark(copied.current.pieces)) { pastePieces(at); return; }
    // Rows (most lines split the same way by tabs, commas or semicolons) are a table; anything else is words, and
    // lands as a page that is the person's to write on.
    const table = looksTabular(text) ? tableFrom(splitDelimited(text)) : null;
    if (table) { const name = tableName(table); addSurface({ kind: "data", name, title: name, table, at }); return; }
    /* Plain words keep their lines: a document reads its text as Markdown, where a single line break is only a space, so
       pasted notes ran together as one paragraph. Text that is Markdown already (headings, lists, code) is left as it is.
       The page is called by its first line, as a person would call it. */
    const plain = text.trim().replace(/\r\n?/g, "\n");
    const marked = /^(\s*([-*+]|\d+[.)])\s+|#{1,6}\s+|```|>\s)/m.test(plain);
    const first = plain.split("\n")[0]!.replace(/^#{1,6}\s+/, "").trim();
    const title = (first && first.length <= 48 ? first : "Pasted text").replace(/[\\/:*?"<>|]+/g, "-");
    // Words are a document, and documents are Pages (S-S3): they go in as Markdown and open there.
    onFiles([new File([marked ? plain : plain.replace(/\n+/g, "\n\n")], `${title}.md`, { type: "text/markdown" })], at);
  }, [addSurface, onFiles, pastePieces]);

  /** The canvas menu's Paste: what the clipboard holds, put where the menu was opened, as Ctrl+V would. */
  const pasteHere = useCallback(async (at: Point) => {
    try {
      const files: File[] = [];
      for (const item of navigator.clipboard.read ? await navigator.clipboard.read() : []) {
        for (const type of item.types) {
          if (!type.startsWith("text/")) files.push(new File([await item.getType(type)], `pasted.${type.split("/")[1] ?? "bin"}`, { type }));
        }
      }
      if (files.length) { onFiles(files, at); return; }
      const text = await navigator.clipboard.readText();
      if (text.trim().length > 1) onPaste(text, at);
      else say("There is nothing to paste.");
    } catch {
      // The page may not read the clipboard: the person said no, or Autora is at a plain http address, where no page may. The pieces
      // copied here are known all the same; anything else only a paste of the person's own can give.
      if (copied.current) pastePieces(at);
      else say(`The browser did not let the menu read what was copied: ${matchMedia("(pointer: coarse)").matches ? "paste it in the message box" : "press Ctrl+V on the canvas"} instead.`);
    }
  }, [onFiles, onPaste, pastePieces, say]);

  return { duplicateSurface, copyPieces, onPaste, pasteHere };
}
