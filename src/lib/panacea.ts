import { channel, useStore, windowStore } from "./store";

/**
 * Panacea's window on this page (server/panacea.ts): whether it is open beside the conversation, what changed last,
 * and the commands the agent sends it (do steps by hand, render a picture, draw a chart to a file). The canvas itself
 * is not here: the window fetches it when `rev` moves on and the change was the agent's.
 */
type PanaceaState = {
  open: boolean;
  since?: number;
  rev?: number;
  by?: "agent" | "person";
  name?: string;
  panels?: number;
  surfaces?: number;
  /** This revision was made by the agent's hand in the window, which has it already: take it without lighting it up. */
  quiet?: number;
  /** The page this revision was made on by hand (lib/page.ts): any other page with the chat open reads the work again. */
  from?: string;
};

type PanaceaCommand = { id: string; name: string; args: Record<string, unknown> };

const store = windowStore<PanaceaState>({ open: false });

export const setPanaceaState = store.set;
export const resetPanacea = store.reset;

/** The state, or with `pick` only the part a component reads, so it redraws only when that part changes (see lib/store.ts). */
export function usePanaceaState<T = PanaceaState>(pick?: (state: PanaceaState) => T): T {
  return useStore(store.on, store.now, store.closed, pick);
}

/** The state as it is now, for code that is not a component (the window's message handler). */
export const panaceaStateNow = store.now;

/** Be told whenever the state changes. */
export const onPanaceaState = store.on;

const commands = channel<PanaceaCommand>("panacea");

/** The window listens for what the agent asks of it. */
export const onPanaceaCommand = commands.on;

/** One command off the session stream (called from App, where the stream lives). */
export const emitPanaceaCommand = commands.emit;
