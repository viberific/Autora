import { useEffect, useState } from "react";

/**
 * When the agent keeps its own initiative to itself.
 *
 * Everything else on this page is about the agent doing more without being
 * asked: jobs that outlive the turn, schedules that watch things, agreements
 * that stop the same question coming twice. The failure mode of all of it is
 * one arrival at the wrong hour -- a build notice at 03:40, a suggestion
 * nobody asked for over breakfast. This is the two times that bound it.
 *
 * What waits is only what the agent started on its own account: the briefing
 * about a job that finished, a note it wanted to leave, work it decided to
 * begin. A question asked at 03:40 is still answered at 03:40, and a schedule
 * you set still runs at the time you set it -- that was you asking. Nothing
 * inside the window is thrown away either: the next thing you say carries it.
 */
type Proactivity = { quiet: boolean; from: number; to: number; wake?: boolean };

async function load(): Promise<Proactivity | null> {
  try {
    const res = await fetch("/api/settings", { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json())?.proactivity ?? null;
  } catch {
    return null;
  }
}

async function save(patch: Record<string, unknown>): Promise<Proactivity | null> {
  try {
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proactivity: patch }),
    });
    if (!res.ok) return null;
    return (await res.json())?.proactivity ?? null;
  } catch {
    return null;
  }
}

/** Minutes since midnight as "23:00", which is what a time input wants. */
function clock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function QuietCard() {
  const [state, setState] = useState<Proactivity | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void load().then((found) => {
      if (!alive) return;
      setState(found);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const change = (patch: Record<string, unknown>) => {
    setNote(null);
    void save(patch).then((next) => {
      if (next) setState(next);
      else setNote("That could not be saved.");
    });
  };

  if (!loaded) {
    return (
      <section className="set-card">
        <h3>Proactivity</h3>
        <p className="jf-hint">Reading the settings…</p>
      </section>
    );
  }

  const same = state && state.from === state.to;

  return (
    <section className="set-card">
      <h3>Proactivity</h3>
      <p className="jf-hint">
        When Autora may speak up by itself. In quiet hours anything it would say on its own, like a note about finished work, waits for your next message. Your questions are still answered and your automations still run.
      </p>

      <label className="opt-check">
        <input
          type="checkbox"
          checked={state?.quiet === true}
          onChange={(e) => change({ quiet: e.target.checked })}
        />
        <span>
          Quiet hours
          <span className="opt-note">
            Off, it can speak up at any hour.
          </span>
        </span>
      </label>

      {state?.quiet && (
        <>
          <label className="jf-row is-spaced">
            <span>From</span>
            <input
              type="time"
              value={clock(state.from)}
              onChange={(e) => e.target.value && change({ from: e.target.value })}
            />
          </label>
          <label className="jf-row is-spaced">
            <span>To</span>
            <input
              type="time"
              value={clock(state.to)}
              onChange={(e) => e.target.value && change({ to: e.target.value })}
            />
          </label>
          <p className="jf-hint">
            {same
              ? "It starts and ends at the same time, so there are no quiet hours."
              : `Your local clock: ${clock(state.from)} to ${clock(state.to)}${state.from > state.to ? ", over midnight" : ""}.`}
          </p>
        </>
      )}

      {/* The other half of proactivity: not when it stays quiet, but
          whether it speaks at all. A background job outlives the turn that
          started it, so without this its result waits for you to say
          something -- which is the one step of that work nobody takes. */}
      <label className="opt-check is-gap">
        <input
          type="checkbox"
          checked={state?.wake === true}
          onChange={(e) => change({ wake: e.target.checked })}
        />
        <span>
          Report on finished background work by itself
          <span className="opt-note">
            When a long job ends, Autora reads the result and tells you in the chat that started it, without waiting for you to ask. It costs what a message costs, at most three times an hour, never in quiet hours, and within the day's budget for automations.
          </span>
        </span>
      </label>

      {note && (
        <p className="set-warn" role="alert">
          {note}
        </p>
      )}
    </section>
  );
}
