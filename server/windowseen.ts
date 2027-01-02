/**
 * Whether the page has a window on screen.
 *
 * A tool may not say a window is open until the page that mounts it has answered. On 2026-11-20 office_open reported
 * "Parenting-Proposal.docx is open in the Autora Pages window" six times while the person's canvas was blank, and
 * nothing he or the agent tried brought a window up: the server had opened the document, and no page had ever put it
 * on screen. So the page says which windows it has (src/components/OfficeWindow.tsx, SpectraWindow.tsx), a tool that
 * opens one waits for that answer, and a window nobody confirmed is reported as a failure the agent can act on.
 *
 * Nothing here is kept: it is about this page, now, so it lives in memory and is forgotten with the process.
 */
const seenAt = new Map<string, number>();

/** How long a tool waits for the page to confirm a window before it says it could not. */
const WINDOW_WAIT_MS = 2500;

/** A window's name on the page: its app and the chat it is beside. */
const windowKey = (kind: string, session: string) => `${kind}|${session}`;

/** The page has this window up, as of now. */
export function markSeen(kind: string, session: string): void {
  seenAt.set(windowKey(kind, session), Date.now());
}

/**
 * Wait for the page to say it has the window, and answer whether it did. `since` is when the tool asked for it: a
 * report from before that proves nothing about the window the tool has just opened.
 */
export async function waitSeen(kind: string, session: string, since = Date.now(), ms = WINDOW_WAIT_MS): Promise<boolean> {
  for (;;) {
    if ((seenAt.get(windowKey(kind, session)) ?? 0) >= since) return true;
    if (Date.now() - since >= ms) return false;
    await new Promise((r) => setTimeout(r, 60));
  }
}

/** Whether a chat is open in any browser now. Until the server has said how to tell (server.ts), one is taken to be. */
let someoneThere: (session: string) => boolean = () => true;
export function onSomeoneThere(fn: (session: string) => boolean): void { someoneThere = fn; }
export const someoneAt = (session: string): boolean => someoneThere(session);

/** Where the person finds what was just made or changed: in front of them (`there`, what to say then), or, with the chat open nowhere, when they come back. */
export const whereNow = (session: string, window: string, there = `It is open in ${window}.`): string => someoneThere(session) ? there
  : `Nobody has this chat open now, so nobody has seen it: it will be in ${window} when the person opens the chat.`;

/** How long a chat must have been open nowhere before a tool stops waiting for its page: a phone that woke, or a reload, is back sooner. */
const ALONE_MS = 10_000;

/**
 * Wait for a window whose editor runs in the person's browser (Music, Video, the canvas) to say it is up. When it never does, the error
 * says which of the two it was: the page is there and its editor did not start (a fault, kept in server/harnesslog.ts), or the chat
 * is open nowhere, as when a job runs at night. That is nobody's fault, and there is no point in waiting it out or trying again.
 */
export async function waitStarted(session: string, what: string, ready: () => boolean, ms: number, aloneMs = ALONE_MS): Promise<void> {
  // A window that was up when its page was closed has nobody behind it now.
  const up = () => ready() && someoneThere(session);
  let alone = 0;
  for (const start = Date.now(); !up() && Date.now() - start < ms && alone < aloneMs;) {
    await new Promise((r) => setTimeout(r, 150));
    alone = someoneThere(session) ? 0 : alone + 150;
  }
  if (up()) return;
  throw new Error(someoneThere(session)
    ? `${what} did not start in the page that has this chat open. Ask the person to reload that page, then try again.`
    : `${what} works in the person's browser, and this chat is open in none now. Do what can be done without it, say which part waits for them, and do that part once they have the chat open.`);
}

/** What to tell the agent when a window it opened never appeared, and what to do instead of pretending. */
export function notShownLine(session: string, what: string, where: string, ms = WINDOW_WAIT_MS): string {
  if (!someoneThere(session)) return `${what} is loaded in ${where} and is there when the person opens this chat; it is open in no browser now, so do not say they can see it.`;
  return `${what} is loaded and ready in ${where}, but this chat's page never put the window on screen, so the person cannot see it` +
    ` (waited ${Math.round(ms / 100) / 10}s for the page to say it had it). The usual cause is a browser tab running an older` +
    ` build of Autora, which needs reloading once; the other is the window having been shut in the canvas. Do not tell the` +
    ` person it is open: say the file is loaded but its window did not appear, ask them to reload the page, and then open it again.`;
}
