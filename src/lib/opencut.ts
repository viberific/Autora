import { channel, useStore, windowStore } from "./store";

/**
 * The video window on this page (server/opencut.ts): whether OpenCut's editor
 * is open beside the conversation and which project is in it, and the
 * commands the agent sends it. The project itself lives in the editor's frame
 * and on the server; nothing of it is kept here.
 */
type VideoState = { open: boolean; projectId?: string | null; name?: string | null; since?: number };

/** One thing the agent asked the editor to do. */
export type VideoCommand = { id: string; name: string; args: Record<string, unknown> };

const store = windowStore<VideoState>({ open: false });

export const setVideoState = store.set;
export const resetVideo = store.reset;

/** The state, or with `pick` only the part a component reads, so it redraws only when that part changes (see lib/store.ts). */
export function useVideoState<T = VideoState>(pick?: (state: VideoState) => T): T {
  return useStore(store.on, store.now, store.closed, pick);
}

const commands = channel<VideoCommand>("video");

/** The window listens for what the agent asks of the editor. */
export const onVideoCommand = commands.on;

/** One command off the session stream (called from App, where the stream lives). */
export const emitVideoCommand = commands.emit;
