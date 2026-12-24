/**
 * Writes made a moment later, so that a run of changes is written once. What still waits when Autora is stopped (an update, a restart) is
 * written then: it was taken from the page, which believes it kept.
 */
const every = new Set<Later<any>>();

export class Later<K> {
  private timers = new Map<K, NodeJS.Timeout>();

  /** `afresh`: each new ask begins the wait again. Without it the first one's wait stands. */
  constructor(private ms: number, private work: (key: K) => unknown, private afresh = false) { every.add(this); }

  soon(key: K): void {
    if (this.timers.has(key)) {
      if (!this.afresh) return;
      this.drop(key);
    }
    this.timers.set(key, setTimeout(() => void this.now(key), this.ms));
  }

  /** What waits for this key is not to be written. */
  drop(key: K): void {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
  }

  /** Do what waits for this key at once. Nothing when nothing does. */
  async now(key: K): Promise<void> {
    if (!this.timers.has(key)) return;
    this.drop(key);
    await this.work(key);
  }

  get waiting(): K[] { return [...this.timers.keys()]; }
}

/** Everything that waits, everywhere, and what writing it asks to be written in turn. */
export async function writeWaiting(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    const now = [...every].flatMap((l) => l.waiting.map((key) => l.now(key)));
    if (!now.length) return;
    await Promise.allSettled(now);
  }
}
