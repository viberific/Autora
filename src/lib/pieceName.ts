import { useCallback, useEffect, useState } from "react";

/**
 * What the person called a piece (Images, 3D, Games), kept on the server with it (server/piecefile.ts): Save uses it, and
 * their other devices show it. `said` is the name in the window's state; the one just typed shows before the server's answer.
 */
export function usePieceName(app: "photo" | "cad" | "game", sessionId: string, said: string | undefined): [string, (next: unknown) => void] {
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => setTyped(null), [said, sessionId]);
  const rename = useCallback((next: unknown) => {
    const name = typeof next === "string" ? next.trim().slice(0, 80) : "";
    if (!name) return;
    setTyped(name);
    void fetch(`/api/pieces/${encodeURIComponent(sessionId)}/name`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ app, name }),
    }).then((r) => { if (!r.ok) setTyped(null); }, () => setTyped(null));
  }, [app, sessionId]);
  /* A name given before the server kept them is only in this browser: handed over once. */
  useEffect(() => {
    try {
      const old = localStorage.getItem(`autora-${app}-name:${sessionId}`);
      if (old === null) return;
      localStorage.removeItem(`autora-${app}-name:${sessionId}`);
      rename(old);
    } catch { /* private browsing: there is none */ }
  }, [app, sessionId, rename]);
  return [typed ?? said ?? "", rename];
}
