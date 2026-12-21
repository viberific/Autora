import { useCallback, useEffect, useState } from "react";

/** The creative apps whose switch is kept per chat on the server (server/writes.ts). */
type Maker = "music" | "video" | "images" | "games";

/**
 * Who writes this chat's work in a creative app (docs/PANACEA-SPEC.md, S-G1): You write in its menu's Autora group. Read
 * when the window opens and again each time `fresh` changes (the menu opening: the agent may have switched it with
 * `writes`); set by the person from the menu (POST /api/writes/:session/:app), and the tools then refuse the creative steps.
 */
export function useWrites(sessionId: string, app: Maker, fresh: unknown): { person: boolean; set: (person: boolean) => void } {
  const [person, setPerson] = useState(false);
  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    fetch(`/api/writes/${encodeURIComponent(sessionId)}`)
      .then((r) => (r.ok ? r.json() as Promise<Partial<Record<Maker, string>>> : null))
      .then((got) => { if (live && got) setPerson(got[app] === "person"); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [sessionId, app, fresh]);
  const set = useCallback((next: boolean) => {
    setPerson(next);
    void fetch(`/api/writes/${encodeURIComponent(sessionId)}/${app}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ writes: next ? "person" : "agent" }),
    }).then((r) => (r.ok ? r.json() as Promise<Partial<Record<Maker, string>>> : null))
      .then((got) => { if (got) setPerson(got[app] === "person"); })
      .catch(() => setPerson(!next));
  }, [sessionId, app]);
  return { person, set };
}
