import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SessionRow } from "../components/Sessions";
import { readJson } from "./poll";

/** A chat deleted a moment ago, still recoverable. */
type Trashed = {
  id: string;
  title: string;
  wasOpen: boolean;
  /** The empty chat opened because the one deleted was the last. */
  stand?: Promise<string>;
};

/** How long a deleted chat can be brought back before it is removed on the server. */
const UNDO_MS = 6000;

/**
 * Deleting a chat with an Undo. Nothing is removed on the server until the Undo window passes -- a two-tap confirm
 * guarded the same mistake, but slower, and still with no way back. One Undo at a time: a second delete settles the
 * first, and leaving the page settles a pending one rather than forgetting it.
 */
export function useSessionTrash(opts: {
  sessionId: string | null;
  sessions: SessionRow[];
  pickSession: (id: string) => void;
  newSession: () => Promise<string>;
  refreshSessions: () => void;
}) {
  const { sessionId, sessions, pickSession, newSession, refreshSessions } = opts;
  const [trash, setTrash] = useState<Trashed | null>(null);
  const [trashError, setTrashError] = useState<string | null>(null);
  const trashTimer = useRef<number | null>(null);
  const trashRef = useRef(trash);
  trashRef.current = trash;

  const commitDelete = useCallback(async (id: string) => {
    const res = await fetch(`/api/sessions/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      // In the toast, not the composer's notice: the composer is hidden on the Sessions page, where most deletes are made.
      setTrashError(body?.error ?? "Could not delete that session.");
    }
    refreshSessions();
  }, [refreshSessions]);

  const deleteSession = useCallback((row: { id: string; title?: string }) => {
    const earlier = trashRef.current;
    if (earlier) {
      if (trashTimer.current) window.clearTimeout(trashTimer.current);
      void commitDelete(earlier.id);
    }
    const wasOpen = row.id === sessionId;
    let stand: Promise<string> | undefined;
    if (wasOpen) {
      const next = sessions.find((s) => s.id !== row.id && s.id !== earlier?.id);
      if (next) pickSession(next.id);
      else stand = newSession();
    }
    setTrash({ id: row.id, title: row.title?.trim() || "Untitled session", wasOpen, stand });
    trashTimer.current = window.setTimeout(() => {
      trashTimer.current = null;
      setTrash(null);
      void commitDelete(row.id);
    }, UNDO_MS);
  }, [commitDelete, sessionId, sessions, pickSession, newSession]);

  const undoDelete = useCallback(() => {
    const held = trashRef.current;
    if (!held) return;
    if (trashTimer.current) window.clearTimeout(trashTimer.current);
    trashTimer.current = null;
    setTrash(null);
    if (held.wasOpen) pickSession(held.id);
    // The stand-in opened in its place goes again, if nothing was said in it.
    void held.stand?.then(async (id) => {
      const rows: SessionRow[] = await readJson<any>("/api/sessions").catch(() => []);
      const row = rows.find((r) => r.id === id);
      if (row && !row.turns) await fetch(`/api/sessions/${id}`, { method: "DELETE" }).catch(() => undefined);
      refreshSessions();
    });
  }, [pickSession, refreshSessions]);

  // Leaving the page settles a pending delete rather than forgetting it; `keepalive` lets the request outlive the page.
  useEffect(() => {
    const flush = () => {
      const held = trashRef.current;
      if (held) void fetch(`/api/sessions/${held.id}`, { method: "DELETE", keepalive: true }).catch(() => undefined);
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  /** The chats to list: all but the one waiting out its Undo. */
  const listed = useMemo(() => (trash ? sessions.filter((s) => s.id !== trash.id) : sessions), [sessions, trash]);

  return { trash, trashError, clearTrashError: () => setTrashError(null), deleteSession, undoDelete, listed };
}
