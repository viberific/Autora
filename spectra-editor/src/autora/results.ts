/**
 * This window is one document's. What the editor would open beside it (a combined file, a PDF made of pictures, a reply to a form) is kept in
 * Artifacts instead, and the window says so with a way to open it (src/components/SpectraWindow.tsx).
 */
import { call } from "./transport";

export async function ownDocument(paths: string[]): Promise<{ open: string[]; kept: string[] }> {
  if (paths.length === 0) return { open: [], kept: [] };
  return call("keep_results", { paths });
}

/** Open another document: the window's picker, which puts it in this one's place (docs/PANACEA-SPEC.md, S-W3). */
export function askToOpen(): void {
  if (window.parent !== window) window.parent.postMessage({ type: "autora:spectra:piece", action: "load" }, location.origin);
}

/** What a link to another file names: the file, beside this one wherever they are kept, never a folder of the server's. */
export const linkName = (path: string): string => path.split(/[\\/]/).pop() ?? path;
