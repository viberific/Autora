/**
 * Streamed words, held for a moment and sent as one event.
 *
 * A model's reply arrives a few characters at a time, and each piece used to be an event of its own: a line in
 * events.jsonl, a frame on every socket and a step `derive()` folds on every load, hundreds for one reply. Pieces of the
 * same run (the same kind, actor and, for a delegate, the same id) are joined here and go out together after `HOLD_MS`
 * or `HOLD_CHARS`, whichever comes first. Anything else said in the chat releases what is held first (`release`), so
 * the order the person reads never changes: a tool cell never lands in the middle of the sentence before it.
 */

/** Short enough that a reply still reads as it is written, long enough to join a dozen pieces. */
const HOLD_MS = 60;
/** A long run goes out before the timer: the screen never waits behind a paragraph. */
const HOLD_CHARS = 2_000;

type Emit = (kind: string, actor: string, payload: Record<string, unknown>) => void;

interface Run {
  kind: string;
  actor: string;
  id: string | undefined;
  text: string;
  emit: Emit;
  timer: NodeJS.Timeout;
}

export class HeldText {
  private readonly runs = new Map<string, Run>();

  constructor(private readonly holdMs = HOLD_MS, private readonly holdChars = HOLD_CHARS) {}

  /** Add a piece of `kind` to the chat's run; a piece of another run sends the held one first. */
  hold(chat: string, kind: string, actor: string, payload: { text: string; id?: string }, emit: Emit) {
    if (!payload.text) return;
    const run = this.runs.get(chat);
    if (run && (run.kind !== kind || run.actor !== actor || run.id !== payload.id)) this.release(chat);
    const same = this.runs.get(chat);
    if (same) {
      same.text += payload.text;
      if (same.text.length >= this.holdChars) this.release(chat);
      return;
    }
    const timer = setTimeout(() => this.release(chat), this.holdMs);
    timer.unref?.();
    this.runs.set(chat, { kind, actor, id: payload.id, text: payload.text, emit, timer });
    if (payload.text.length >= this.holdChars) this.release(chat);
  }

  /** Send what the chat holds, now. Called before every other event of the chat. */
  release(chat: string) {
    const run = this.runs.get(chat);
    if (!run) return;
    this.runs.delete(chat);
    clearTimeout(run.timer);
    run.emit(run.kind, run.actor, run.id === undefined ? { text: run.text } : { id: run.id, text: run.text });
  }

  /** A chat that is gone: what it held is not written into a log that no longer exists. */
  drop(chat: string) {
    const run = this.runs.get(chat);
    if (!run) return;
    this.runs.delete(chat);
    clearTimeout(run.timer);
  }

  /** Every chat's held words, before the process exits. */
  releaseAll() {
    for (const chat of [...this.runs.keys()]) this.release(chat);
  }
}
