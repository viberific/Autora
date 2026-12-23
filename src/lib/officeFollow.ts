import { useEffect, useRef, type MutableRefObject } from "react";
import { errorMessage } from "./errors";
import { onOfficeBack, type useOfficeWindow } from "./officedesk";
import { madeElsewhere } from "./page";

/**
 * A document, workbook or deck changed on another page the chat is open on (a phone and a computer): this page's editor takes it as it
 * is now, where it is. What was being written here goes out first; it was made from the older copy, so the server refuses it and the
 * window says so (server/frompage.ts), rather than it being dropped without a word.
 *
 * A deck is `shared`: its pages work on one deck in the engine and are told of each other's changes as they are made, so only a page
 * that lost its connection has anything to catch up with.
 *
 * `held` is the revision of the document this page's editor has; `up` is whether that editor is showing one.
 */
export function useOfficeFollow({ now, held, up, shared, written, take, trouble }: {
  now: Pick<NonNullable<ReturnType<typeof useOfficeWindow>>, "body" | "from">;
  held: MutableRefObject<number>;
  up: boolean;
  shared: boolean;
  written: () => Promise<void>;
  /** Hand the editor the document as the server has it; it moves `held` on. */
  take: () => Promise<void>;
  trouble: (words: string) => void;
}) {
  const busy = useRef(false);
  const latest = useRef(now); latest.current = now;
  const { body, from } = now;
  useEffect(() => {
    if (shared || !up || busy.current || body === undefined) return;
    const behind = () => held.current > 0 && (latest.current.body ?? 0) > held.current && madeElsewhere(latest.current);
    if (!behind()) return;
    busy.current = true;
    void (async () => {
      try {
        // Another change can come while one is taken.
        for (let n = 0; n < 5 && behind(); n++) { await written(); if (behind()) await take(); }
      } catch (err) {
        trouble(`What was changed on another page could not be loaded: ${errorMessage(err)}`);
      } finally {
        busy.current = false;
      }
    })();
  }, [body, from, up, shared, held, written, take, trouble]);
  // Not said when it fails: the next change on either page brings this one up to date.
  useEffect(() => (shared && up ? onOfficeBack(() => { void take().catch(() => undefined); }) : undefined), [shared, up, take]);
}
