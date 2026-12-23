import { channel, useStore, windowStore } from "./store";

/**
 * Autora Games's window on this page (server/gamedesk.ts): whether it is open beside the conversation, and what changed
 * last. The game itself is not here: the window tells the editor to fetch it when `rev` moves on and the change was the agent's.
 */
type GameState = {
  open: boolean;
  /** When the window was opened, which orders it among the others. */
  since?: number;
  /** Goes up on every change to the game, by anyone. */
  rev?: number;
  /** Who made the latest change. */
  by?: "agent" | "person";
  /** The game's name, and how many scenes it has. */
  name?: string;
  scenes?: number;
  /** This revision came from a Panacea panel, which the window has already: it takes it without moving the camera. */
  quiet?: number;
  /** The page this revision was made on by hand (lib/page.ts): any other page with the chat open reads the work again. */
  from?: string;
};

const store = windowStore<GameState>({ open: false });

export const setGameState = store.set;
export const resetGame = store.reset;

/** The state, or with `pick` only the part a component reads, so it redraws only when that part changes (see lib/store.ts). */
export function useGameState<T = GameState>(pick?: (state: GameState) => T): T {
  return useStore(store.on, store.now, store.closed, pick);
}

/** The state as it is now, for code that is not a component (the window's message handler). */
export const gameStateNow = store.now;

/** Be told whenever the state changes. */
export const onGameState = store.on;

const play = channel();

/** The window listens for the agent asking for the game to be started (game_play). */
export const onGamePlay = play.on;

/** The agent's request, off the session stream (called from App, where the stream lives). */
export const emitGamePlay = play.emit;
