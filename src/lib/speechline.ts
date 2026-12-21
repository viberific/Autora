/**
 * The line Autora's voice speaks in, and how one rendering keeps its place on it.
 *
 * Kept apart from the voices themselves (src/lib/voice.ts, which needs a browser) so the rules can be tested without
 * one: tests/voice.test.ts.
 */

/**
 * The line one voice speaks in.
 *
 * Renderings join it and come out one at a time, in the order they joined: a
 * sentence still being heard is never talked over by the next thing the page
 * has to say. Every way this file makes a sound -- a streamed rendering from
 * the console, a clip, the browser's own voice -- goes through the same line,
 * because two of them playing at once is heard as two people talking.
 *
 * It is a function rather than a ref inside the hook so the rule can be tested
 * without a browser.
 */
export type SpeechLine = {
  /** Add a rendering. `run` is called when everything before it has finished;
      the returned promise settles with it, so a failure reaches its caller --
      without wedging the line, which the next rendering still gets its turn
      in. */
  join: (run: () => void | Promise<void>) => Promise<void>;
  /** Renderings in the line, the one in flight included. */
  waiting: () => number;
  /** Everyone gives up their place, for a barge-in: what was waiting is
      dropped, and what is in flight is left to notice the cancellation. */
  reset: () => void;
  /** The line's generation: the same number while it is the same line, a new
      one after a reset. A caller part way through a rendering compares it to
      see whether it is still its turn. */
  stamp: () => number;
};

export function newSpeechLine(): SpeechLine {
  let tail: Promise<void> = Promise.resolve();
  let queued = 0;
  let generation = 0;
  return {
    join(run) {
      const mine = generation;
      queued += 1;
      const call = () => { if (mine === generation) return run(); };
      const step = tail.then(call, call).then(() => undefined);
      /* The line itself never rejects: one rendering that threw must not stop
         the ones behind it. */
      tail = step.then(() => undefined, () => undefined);
      void tail.then(() => { if (mine === generation) queued -= 1; });
      return step;
    },
    waiting: () => queued,
    stamp: () => generation,
    reset() {
      generation += 1;
      queued = 0;
      tail = Promise.resolve();
    },
  };
}

/**
 * One rendering's parts, said back to back in the one place it holds on the line.
 *
 * Each part of a reply too long for one request used to join the line on its
 * own, once the part before it had been made, so whatever joined in between
 * -- the next reply's first sentence, a line said with the speak tool -- was
 * heard in the middle of it: the voice broke off what it was saying, said the
 * other thing, and came back. Handed to the line as one `run`, nothing can get
 * between the parts.
 *
 * `say` plays one part. When one fails, `rescue` gets it and every part after
 * it, inside the same place on the line: said another way, but said, and before
 * anything that joined meanwhile. `current` is false once the rendering has
 * been cut off (a barge-in), and then nothing more of it is said.
 */
export function partsInTurn(
  parts: string[],
  say: (part: string) => Promise<void>,
  rescue: (rest: string[]) => Promise<void>,
  current: () => boolean,
): () => Promise<void> {
  return async () => {
    for (let i = 0; i < parts.length; i += 1) {
      if (!current()) return;
      try {
        await say(parts[i]);
      } catch {
        if (!current()) return;
        await rescue(parts.slice(i));
        return;
      }
    }
  };
}
