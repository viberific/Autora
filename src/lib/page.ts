/**
 * This page of Autora, told apart from another one the same chat is open on (a phone and a computer, two tabs). It signs what it saves
 * with `asPage`, so the server can say which page a change came from (server/frompage.ts) and every other page follows it.
 */
export const pageId = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

/** The headers of a request that changes a document, or claims a command for this page. */
export const asPage = { "X-Autora-Page": pageId };

/** Whether a window's latest change was made somewhere else: by Autora, or by the person on another page. */
export const madeElsewhere = (now: { by?: "agent" | "person"; from?: string }): boolean => now.by === "agent" || (now.from !== undefined && now.from !== pageId);

/** What is said when this page's last change could not be kept, because `what` had moved on: whose change is there instead. */
export const overtaken = (why: string | undefined, what: string): string => (why === "page" ? `${what} was changed on another page` : `Autora changed ${what.replace(/^T/, "t")}`);
