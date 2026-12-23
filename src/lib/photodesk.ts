import { useStore, windowStore } from "./store";

/**
 * Autora Photo's window on this page (server/photodesk.ts): whether it is open beside the conversation, and what changed
 * last. The picture itself is not here: the window fetches it when `rev` moves on and the change was the agent's.
 */
type PhotoState = {
  open: boolean;
  /** When the window was opened, which orders it among the others. */
  since?: number;
  /** Goes up on every change to the picture, by anyone. */
  rev?: number;
  /** Who made the latest change. */
  by?: "agent" | "person";
  /** The picture's size in pixels, once there is one. */
  size?: { w: number; h: number };
  /** Layers in the picture. */
  layers?: number;
  /** The page this revision was made on by hand (lib/page.ts): any other page with the chat open reads the work again. */
  from?: string;
  /** What the person called it (lib/pieceName.ts). */
  name?: string;
};

const store = windowStore<PhotoState>({ open: false });

export const setPhotoState = store.set;
export const resetPhoto = store.reset;

/** The state, or with `pick` only the part a component reads, so it redraws only when that part changes (see lib/store.ts). */
export function usePhotoState<T = PhotoState>(pick?: (state: PhotoState) => T): T {
  return useStore(store.on, store.now, store.closed, pick);
}

/** The state as it is now, for code that is not a component (the window's message handler). */
export const photoStateNow = store.now;

/** Be told whenever the state changes. */
export const onPhotoState = store.on;
