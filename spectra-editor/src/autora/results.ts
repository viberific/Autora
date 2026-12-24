/**
 * This window is one document's. What the editor would open beside it (a combined file, a PDF made of pictures, a reply to a form) is kept in
 * Artifacts instead, and the window says so with a way to open it (src/components/SpectraWindow.tsx).
 */
import { useEffect } from "react";
import { namesOnly } from "./names";
import { call } from "./transport";

export async function ownDocument(paths: string[]): Promise<{ open: string[]; kept: string[] }> {
  if (paths.length === 0) return { open: [], kept: [] };
  return call("keep_results", { paths });
}

/** What the engine says of a file it cannot read, in its own terms (a trailer, an xref table, EOF markers). */
const TORN = /trailer|xref|damaged|recover|header|eof|not a pdf|parse|syntax|object/i;

/** The window's own document was opened, or was not: the page around says so and offers another try, since there is no Home behind it here
    (autora.css). With no reason, the person was asked for its password and gave none. */
export function ownOpened(opened: boolean, reason?: string): void {
  if (opened || window.parent === window) return;
  const why = reason === undefined ? "It needs its password." : TORN.test(reason) ? "The file is damaged, or is not a PDF." : namesOnly(reason, {});
  window.parent.postMessage({ type: "autora:spectra:unopened", why }, location.origin);
}

/** In place of Spectra's "No documents open" where the engine took the file and its pages cannot be drawn. */
export function NoPages(): null {
  useEffect(() => ownOpened(false, "damaged"), []);
  return null;
}

/** Open another document: the window's picker, which puts it in this one's place (docs/PANACEA-SPEC.md, S-W3). */
export function askToOpen(): void {
  if (window.parent !== window) window.parent.postMessage({ type: "autora:spectra:piece", action: "load" }, location.origin);
}

/** What a link to another file names: the file, beside this one wherever they are kept, never a folder of the server's. */
export const linkName = (path: string): string => path.split(/[\\/]/).pop() ?? path;
