/**
 * What an Office window says of its editor's own saves (docs/PANACEA-SPEC.md, S-W5: "Saving…" and "Not saved", nothing else). One that the
 * server refuses is made again by the editor within seconds (office/shim/common.js, `saveAgain`), so it is said from the second in a row.
 * Calls for the engine go through `through`, held while there is no connection (away.ts): every change of a deck is one, and the editor
 * shows it as made whether it was or not.
 */
import { useMemo } from "react";
import { AWAY, useAway } from "./away";
import { errorMessage } from "./errors";

/** Whether the frame is asking to write the document: Documents hands over its bytes, Sheets and Slides tell their engine to. */
export const isSave = (op: string, channel: unknown): boolean => op === "save" || (op === "ipc" && /:save$/.test(String(channel)));

/** `say` shows the words, or takes them away; it must be stable (a state's setter). */
export function useOfficeSaves(say: (words: string | null) => void) {
  const through = useAway((away) => say(away ? AWAY : null));
  return useMemo(() => {
    let inARow = 0;
    return {
      through,
      kept(): void { inARow = 0; say(null); },
      failed(err: unknown): void { if (++inARow > 1) say(`Not saved yet: ${errorMessage(err).replace(/\.$/, "")}. It is tried again by itself.`); },
    };
  }, [say, through]);
}
