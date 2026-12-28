/**
 * Screen work folded into one card per open browser (or the desktop), with what the agent says while it works there shown
 * inside that card. Split out of src/lib/derive.ts so that file stays under its line ceiling.
 */
import type { Bucket, Cell } from "./derive";

type ScreenCell = Extract<Cell, { kind: "screen" }>;

/** Stay in the conversation even while a page is being worked: things the
    person has to answer or act on, and the pictures, videos and sounds handed over. They sit
    beside the card without ending it -- a sign-in is part of working the
    page. Everything else said or done meanwhile is shown inside the card -- the person's own words added mid-turn
    too: kept out, a message sat under the card while every reply to it streamed in above, inside the card. */
const KEPT_OUT = new Set<Cell["kind"]>(["ask", "permission", "todo", "images", "media", "widget", "app", "mode"]);

/** The screen card a still-running turn is working in, if it is in one. */
const openBoxes = new WeakMap<Bucket, ScreenCell>();
export function runningBox(bucket: Bucket): ScreenCell | null {
  return openBoxes.get(bucket) ?? null;
}

/**
 * One card per open browser (and one for the desktop), with what the agent
 * says while it works there shown inside that card.
 *
 * The browser is one window: going to a second page is that window moving
 * on, not a new window. So every stretch of work on the page -- later in the
 * same turn, after a command in between, or several prompts later -- lands in
 * the card that already shows it, and that card moves down to where the work
 * is happening now, carrying its history with it. Only closing the browser
 * ends the card; the next page after that gets a new one.
 *
 * What the agent says while a card is being worked is a side conversation
 * about that page and scrolls inside the card, like a chat thread, so the page
 * you are watching stays put. What it says after its last action on the page
 * is the answer, not narration: once the turn is over it goes back in the
 * conversation. While the turn is still running there is no telling yet, so
 * it stays in the card.
 */
export function gatherScreenWork(buckets: Bucket[]) {
  /** The card each screen is shown in, until the browser closes. */
  const boxes: Record<ScreenCell["source"], ScreenCell | null> = { browser: null, desktop: null };
  /** Which bucket each card currently sits in, so it can be moved on. */
  const home = new Map<ScreenCell, Cell[]>();

  for (const bucket of buckets) {
    const out: Cell[] = [];
    const moved = new Set<Cell>();
    /** The card being worked in this bucket. A new prompt starts outside
        any card: what is said before the page is touched again is not about
        the page. */
    let box = null as ScreenCell | null;
    /** Said since the box's last action: in the box if the page is used
        again, in the conversation if it is not. */
    let pending: Cell[] = [];

    for (const cell of bucket.cells) {
      if (cell.kind === "screen") {
        const prior = boxes[cell.source];
        if (prior && cell.late) {
          /* The page moved on after the turn was over -- Chrome's error page
             arriving once a load had failed, say. That used to count as the
             agent working the page again, which pulled the answer it had
             just given, and what it learned, into the card and out of the
             conversation. It updates the card where it stands and nothing
             more. */
          prior.shots.push(...cell.shots);
          prior.actions.push(...cell.actions);
          if (cell.url) prior.url = cell.url;
          if (cell.actions.includes("close")) boxes[cell.source] = null;
          continue;
        }
        if (prior) {
          if (box === prior) {
            for (const c of pending) { prior.log.push(c); moved.add(c); }
          }
          prior.shots.push(...cell.shots);
          prior.actions.push(...cell.actions);
          if (cell.url) prior.url = cell.url;
          const from = home.get(prior);
          if (from !== out) {
            // Worked again in a later turn: bring the card down to here.
            if (from) from.splice(from.indexOf(prior), 1);
            out.push(prior);
            home.set(prior, out);
          }
          box = prior;
        } else {
          box = cell;
          boxes[cell.source] = cell;
          home.set(cell, out);
          out.push(cell);
        }
        pending = [];
        // Closed: the page is gone, and the next one is a new window.
        if (cell.actions.includes("close")) boxes[cell.source] = null;
        continue;
      }
      out.push(cell);
      if (box && !KEPT_OUT.has(cell.kind)) pending.push(cell);
    }

    if (box && bucket.open) {
      for (const c of pending) { box.log.push(c); moved.add(c); }
      openBoxes.set(bucket, box);
    }
    if (moved.size) {
      const kept = out.filter((c) => !moved.has(c));
      out.length = 0;
      out.push(...kept);
    }
    bucket.cells = out;
  }
}
