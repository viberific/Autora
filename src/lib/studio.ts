import { channel, useStore, windowStore } from "./store";

/**
 * Autora Music's window on this page (server/studio.ts): whether it is open beside the conversation, what changed
 * last, and the commands the agent sends it (play, stop, bounce). The song itself is not here: the window fetches it
 * when `rev` moves on and the change was the agent's.
 */
type StudioState = {
  open: boolean;
  /** When the window was opened, which orders it among the others. */
  since?: number;
  /** Goes up on every change to the song, by anyone. */
  rev?: number;
  /** Who made the latest change. */
  by?: "agent" | "person";
  name?: string;
  bpm?: number;
  tracks?: number;
  /** This revision was made by the agent's hand in the window, which has it already: take it without lighting it up. */
  quiet?: number;
  /** The page this revision was made on by hand (lib/page.ts): any other page with the chat open reads the work again. */
  from?: string;
};

/** One thing the agent asked the window to do. */
type StudioCommand = { id: string; name: string; args: Record<string, unknown> };

const store = windowStore<StudioState>({ open: false });

export const setStudioState = store.set;
export const resetStudio = store.reset;

/** The state, or with `pick` only the part a component reads, so it redraws only when that part changes (see lib/store.ts). */
export function useStudioState<T = StudioState>(pick?: (state: StudioState) => T): T {
  return useStore(store.on, store.now, store.closed, pick);
}

/** The state as it is now, for code that is not a component (the window's message handlers). */
export const studioStateNow = store.now;

/** Be told whenever the state changes. */
export const onStudioState = store.on;

const commands = channel<StudioCommand>("studio");

/** The window listens for what the agent asks of it. */
export const onStudioCommand = commands.on;

/** One command off the session stream (called from App, where the stream lives). */
export const emitStudioCommand = commands.emit;
