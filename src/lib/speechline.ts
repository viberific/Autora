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

/** What a drain plays: the queue of sentences waiting to be said, and how each becomes sound. */
type DrainDeps<C> = {
  queue: { current: string[] };
  /** Bumped by a barge-in: a drain waking from an await knows the queue it was working on is gone. */
  generation: { current: number };
  /** Waits until streamed audio already handed to the speaker has been heard. */
  heardOut: () => Promise<void>;
  /** One sentence made into a clip; rejects when the voice service cannot make it. */
  clip: (text: string) => Promise<C>;
  /** Plays a clip to its end, or until a barge-in settles it. */
  play: (clip: C) => Promise<void>;
  /** Starts the next few clips rendering while this one plays. */
  renderAhead: () => void;
  /** The service stopped answering: what is still queued, said another way while `current()`. */
  lost: (rest: string[], current: () => boolean) => Promise<void>;
};

/**
 * Says the queue a clip at a time until it is empty, and resolves when it has been said.
 *
 * One drain per generation. A second call while one is working on the same queue waits for that one. A call after a
 * barge-in gets a drain of its own, even while the old one is still waking from the clip it was playing: the old one
 * stops at its next look, and never says what was queued since. With one flag for both, the new call returned at once
 * (its turn left the line before a word was said) and the old loop played the new turn's sentences outside the line.
 */
export function newDrain<C>(d: DrainDeps<C>): () => Promise<void> {
  let running: { gen: number; done: Promise<void> } | null = null;
  return () => {
    const gen = d.generation.current;
    if (running && running.gen === gen) return running.done;
    const current = () => gen === d.generation.current;
    const done: Promise<void> = (async () => {
      await d.heardOut();
      while (current() && d.queue.current.length > 0) {
        const text = d.queue.current[0];
        let made: C;
        try {
          made = await d.clip(text);
        } catch {
          if (!current()) return;
          await d.lost(d.queue.current.splice(0, d.queue.current.length), current);
          return;
        }
        // Cut off while it was on its way: it belongs to the old queue.
        if (!current()) return;
        d.queue.current.shift();
        d.renderAhead();
        await d.play(made);
      }
    })().finally(() => {
      if (running?.done === done) running = null;
    });
    running = { gen, done };
    return done;
  };
}

/** The slowest a voice is taken to speak, characters a second, until a whole part has been timed: an average voice says
    about fifteen, and the slowest speed the console takes is 0.7 of that. */
const SLOWEST_CPS = 8;
/** The quiet before a rendering's first word, which says nothing. */
const LEAD_SECONDS = 0.5;

/**
 * What is left to say of a part whose stream failed after `seconds` of its audio had arrived, in the pieces it is now
 * said in, one clip each.
 *
 * Audio that arrived is heard whatever happens to the stream, so the pieces it certainly covered are not said again:
 * what fits in it at the slowest pace this voice has been timed at (`measured`, characters a second, or SLOWEST_CPS
 * before any part was timed) was said. The piece being said when the stream failed is said again from its start: a
 * few words twice beat a hole in the answer. A part is up to 1,200 characters, so starting it over was up to a minute
 * said twice.
 */
export function leftToSay(pieces: string[], seconds: number, measured: number | null): string[] {
  let room = Math.max(0, seconds - LEAD_SECONDS) * (measured ?? SLOWEST_CPS);
  let said = 0;
  while (said < pieces.length && pieces[said].length + 1 <= room) {
    room -= pieces[said].length + 1;
    said += 1;
  }
  return pieces.slice(said);
}
