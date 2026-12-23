/**
 * One chat can be open on several pages at once: a phone and a computer, two tabs. Each page holds the whole canvas, song, model,
 * picture or video and saves it whole, so a page must follow what another one saved before its own next change, and an old copy must
 * never be written over a newer one. For that a page signs what it saves with an id of its own (src/lib/page.ts, the header below):
 *
 *   - the window's state says which page made its latest change (`from`), and every other page then reads the document again;
 *   - a save made from an older revision is refused (409) when what came since was not that page's own.
 */
import type { Request } from "express";

/** What a window's entry remembers of its latest change, beside the revision and who made it. */
export interface Signed {
  rev: number;
  by: "agent" | "person";
  /** The page that made a revision by hand. Of the latest change only while `rev` is still that one. */
  signed?: { page: string; rev: number };
}

/** The id of the page a request came from, or null (a script, a page from before this was sent). */
export function pageOf(req: Request): string | null {
  const id = req.get("x-autora-page") ?? (typeof req.query.page === "string" ? req.query.page : "");
  return /^[a-z0-9]{8,40}$/.test(id) ? id : null;
}

/** The change about to be put down (it makes the next revision) is this page's. Called just before it is. */
export function sign(e: Signed, page: string | null): void {
  e.signed = page ? { page, rev: e.rev + 1 } : undefined;
}

/** For the window's state: the page that made the latest change, when a page did. */
export const signedBy = (e: Signed): { from?: string } => (e.by === "person" && e.signed?.rev === e.rev ? { from: e.signed.page } : {});

/** Why a save from revision `based` cannot be taken: what is here now was made since, by Autora or on another page. Null when it can. */
export function stale(e: Signed, based: number | null, page: string | null): "agent" | "page" | null {
  if (based === null || based >= e.rev) return null;
  if (e.by === "agent") return "agent";
  const { from } = signedBy(e);
  return from !== undefined && from !== page ? "page" : null;
}

/** What a refused save answers: whose work it would have undone, and where the document is now. */
export const refused = (why: "agent" | "page", what: string, rev: number) => ({
  error: why === "agent" ? `Autora changed ${what} while you were working.` : `${what.replace(/^./, (c) => c.toUpperCase())} was changed on another page.`,
  why, rev,
});
