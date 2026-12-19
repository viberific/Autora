import { useEffect, useState } from "react";

const MOODS = [
  { id: "quiet", label: "Quiet" },
  { id: "normal", label: "Normal" },
  { id: "lively", label: "Lively" },
] as const;

/**
 * Working together: the two switches for how alive the shared windows feel.
 * Both are presentation -- the work is the same either way -- and apply at once.
 */
export function CollabSettings() {
  const [remarks, setRemarks] = useState<boolean | null>(null);
  const [threads, setThreads] = useState<boolean | null>(null);
  const [mood, setMood] = useState<string | null>(null);
  const [unprompted, setUnprompted] = useState<boolean | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    fetch("/api/collaboration")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { remarks?: boolean; threads?: boolean; mood?: string; unprompted?: boolean } | null) => {
        if (!live || !j) return;
        if (typeof j.remarks === "boolean") setRemarks(j.remarks);
        if (typeof j.threads === "boolean") setThreads(j.threads);
        if (typeof j.mood === "string") setMood(j.mood);
        if (typeof j.unprompted === "boolean") setUnprompted(j.unprompted);
      })
      // The switches stay greyed out until they have a value; without a word, that looked like a card that was broken.
      .catch(() => { if (live) setError("These settings could not be read."); });
    return () => { live = false; };
  }, [attempt]);

  /** Shown at once, put back if the server refuses it: a switch that looked saved and was not is worse than one that says so. */
  const save = (patch: Record<string, unknown>, undo: () => void) => {
    setError(null);
    void fetch("/api/collaboration", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); })
      .catch(() => { undo(); setError("That could not be saved. Try again."); });
  };

  const toggleRemarks = (next: boolean) => { setRemarks(next); save({ remarks: next }, () => setRemarks(!next)); };
  const toggleThreads = (next: boolean) => { setThreads(next); save({ threads: next }, () => setThreads(!next)); };
  const toggleUnprompted = (next: boolean) => { setUnprompted(next); save({ unprompted: next }, () => setUnprompted(!next)); };
  const changeMood = (next: string) => {
    const was = mood;
    setMood(next);
    save({ mood: next }, () => setMood(was));
  };

  return (
    <section className="set-card">
      <h3>Working together</h3>
      <p className="jf-hint">
        You and the agent can work in the same PDF, app, browser and code at once. What you touch is yours: the agent
        works elsewhere, and "Take control" holds a window until you hand it back.
      </p>
      {error && (
        <p className="set-warn" role="alert">
          {error}{" "}
          {remarks === null && <button type="button" className="btn tiny ghost" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}
        </p>
      )}
      <label className="set-switch">
        <input type="checkbox" checked={remarks ?? true} disabled={remarks === null} onChange={(e) => toggleRemarks(e.target.checked)} />
        <span>
          <b>Let the agent say a word about what I do</b>
          <small>A short remark between turns when you move or change something in a shared window. Uses a small model call each time.</small>
        </span>
      </label>
      <label className="set-switch">
        <input type="checkbox" checked={threads ?? true} disabled={threads === null} onChange={(e) => toggleThreads(e.target.checked)} />
        <span>
          <b>Let the agents talk in Threads</b>
          <small>With two or more agents on, one now and then posts, answers another or you, or likes something. Uses a small model call each time. Agents also post their own work and how it went.</small>
        </span>
      </label>
      <label className="set-switch">
        <input type="checkbox" checked={unprompted ?? true} disabled={unprompted === null || !(threads ?? true)} onChange={(e) => toggleUnprompted(e.target.checked)} />
        <span>
          <b>Let the agents speak up without being asked</b>
          <small>
            On: they start posts and chime in on a thread you or a colleague has opened. Off: they only answer when
            someone replies to them or names them, and never start anything on their own.
          </small>
        </span>
      </label>
      <div className="set-switch set-choice">
        <span>
          <b>How chatty the agents are</b>
          <small>
            Quiet: they answer when spoken to and seldom chip in; a conversation between agents is short and slow. Normal: a
            conversation runs a few turns and an idle agent drops in now and then. Lively: they answer each other quickly, more of
            them join in, and an idle agent drops in within a few hours. Each look is a small model call; Quiet allows ten an hour, the others thirty.
          </small>
          <span className="seg" role="radiogroup" aria-label="How chatty the agents are">
            {MOODS.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={(mood ?? "normal") === m.id}
                className={(mood ?? "normal") === m.id ? "on" : ""}
                disabled={mood === null || !(threads ?? true)}
                onClick={() => changeMood(m.id)}
              >
                {m.label}
              </button>
            ))}
          </span>
        </span>
      </div>
    </section>
  );
}
