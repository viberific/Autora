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
  /** Read back at this start, and not changed since (`nextRev`). */
  resumed?: boolean;
}

/** What is kept on disk of it, with the document: a page open across a restart (every update is one) goes on from where it was. It used to
    find a number from the clock and Autora's name on it, and its next change was refused as made from an old copy. */
export type KeptRev = Pick<Signed, "rev" | "by" | "signed">;
export const revToKeep = (e: Signed): KeptRev => ({ rev: e.rev, by: e.by, ...(e.signed ? { signed: e.signed } : {}) });

/** The same, read back. A document kept before its revision was gets one from the clock, newer than any a page has; one that is not there
    yet is nobody's, so the first page to make something makes it. */
export function keptRev(saved: Partial<KeptRev> | null | undefined): Pick<Signed, "rev" | "by" | "signed" | "resumed"> {
  if (!saved) return { rev: Date.now(), by: "person" };
  if (typeof saved.rev !== "number") return { rev: Date.now(), by: "agent" };
  return { rev: saved.rev, by: saved.by === "person" ? "person" : "agent", ...(saved.signed ? { signed: saved.signed } : {}), resumed: true };
}

/** The number the next change makes. The first after a start skips some: the last moment before a crash may not have been written, and a
    page that has it must not take the next change for one it knows. */
export const nextRev = (e: Signed): number => e.rev + (e.resumed ? 1000 : 1);
export function moveOn(e: Signed): void {
  e.rev = nextRev(e);
  e.resumed = false;
}

/** The id of the page a request came from, or null (a script, a page from before this was sent). */
export function pageOf(req: Request): string | null {
  const id = req.get("x-autora-page") ?? (typeof req.query.page === "string" ? req.query.page : "");
  return /^[a-z0-9]{8,40}$/.test(id) ? id : null;
}

/** The change about to be put down (it makes the next revision) is this page's. Called just before it is. */
export function sign(e: Signed, page: string | null): void {
  e.signed = page ? { page, rev: nextRev(e) } : undefined;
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
