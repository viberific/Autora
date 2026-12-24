/**
 * Leaving a chat, or closing a piece of it. An editor in a frame holds the last moments of the work itself (a word still being typed), and hands it to its window
 * to be saved. The window goes with the chat, so what it holds is asked for before the chat is left, not after. The page put away (another
 * tab, another app on a phone, which may never come back) is the same moment for a window that does not see to it itself: `alsoHidden`.
 */
const windows = new Set<() => Promise<unknown>>();
const whenHidden = new Set<() => Promise<unknown>>();
/** An editor that does not answer does not keep the person here. */
const LONGEST = 1500;

/** `write` keeps what the window's editor still holds. Returns what takes it off again. */
export function beforeLeaving(write: () => Promise<unknown>, alsoHidden = false): () => void {
  windows.add(write);
  if (alsoHidden) whenHidden.add(write);
  return () => { windows.delete(write); whenHidden.delete(write); };
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => { if (document.hidden) for (const write of whenHidden) write().catch(() => undefined); });
}

/** Everything the open windows hold is kept, or a moment has passed. */
export async function leave(longest = LONGEST): Promise<void> {
  if (!windows.size) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled([...windows].map((write) => write())),
    new Promise((done) => { timer = setTimeout(done, longest); }),
  ]);
  clearTimeout(timer);
}
