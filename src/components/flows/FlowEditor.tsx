import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BUILT_INS, blockDef, flowText, newStep, problems, usesAi, valuesBefore, type FlowRun, type FlowStep, type FlowView, type TraceLine,
} from "../../lib/flows/blocks";
import { copyStep, findStep, insertStep, moveStep, placeOf, removeStep, updateStep, ROOT, type Lane } from "../../lib/flows/edit";
import { flowApi, type FlowDraft } from "../../lib/flows/api";
import { ago, until } from "../../lib/ago";
import { every } from "../../lib/poll";
import { sure } from "../../lib/sure";
import { FlowEditContext, Palette, StepList, type FlowEditing } from "./FlowBlocks";
import { WhenBlock } from "./WhenBlock";
import { IconArrowLeft, IconCheck, IconList, IconPlay, IconRotateCcw, IconSave, IconTrash, IconX } from "../Icons";

const snapshot = (d: FlowDraft) => JSON.stringify(d);
const BUILT_IN_NAMES = new Set([...BUILT_INS.map((b) => b.name), "webhook body"]);

/** The last line each block wrote in a run: what the canvas shows under it. */
function resultsOf(run: FlowRun | null): Map<string, TraceLine> {
  const out = new Map<string, TraceLine>();
  for (const line of run?.trace ?? []) out.set(line.step, line);
  return out;
}

const REASONS: Record<FlowRun["reason"], string> = {
  schedule: "on time", manual: "by hand", webhook: "by its address", test: "test", flow: "by another automation", agent: "by the agent",
};

/**
 * One automation, open for editing: the "when" at the top, its blocks hanging below, the blocks to add down the side,
 * and what its runs did down the other. Nothing is saved until Save (or Run, which saves first).
 */
export function FlowEditor({
  initial, start, flows, onClose, onSaved, onDeleted, onOpenSession,
}: {
  /** The flow as saved; null for a new one. */
  initial: FlowView | null;
  /** What a new one starts as (a template, a draft from a sentence, or nothing). */
  start: FlowDraft;
  flows: FlowView[];
  onClose: () => void;
  onSaved: (flow: FlowView) => void;
  onDeleted: (id: string) => void;
  onOpenSession: (id: string) => void;
}) {
  const [view, setView] = useState<FlowView | null>(initial);
  const [hist, setHist] = useState<{ d: FlowDraft; past: FlowDraft[]; future: FlowDraft[] }>(() => ({
    d: initial ? { name: initial.name, enabled: initial.enabled, when: initial.when, steps: initial.steps } : start,
    past: [],
    future: [],
  }));
  const draft = hist.d;
  const [saved, setSaved] = useState(() => (initial ? snapshot(hist.d) : ""));
  const lastPush = useRef(0);
  const [picking, setPicking] = useState<{ lane: Lane; index: number } | null>(null);
  const [busy, setBusy] = useState<"save" | "run" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  /* Open beside the canvas when there is room and something to show; on a phone it would cover the blocks. */
  const [runsOpen, setRunsOpen] = useState(() => (initial?.runs.length ?? 0) > 0 && matchMedia("(min-width: 861px)").matches);
  const [shownRun, setShownRun] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  const dirty = snapshot(draft) !== saved;

  /** Every change goes through here, so it can be undone. Quick changes in a row (typing) are one step back. */
  const setDraft = useCallback((fn: (d: FlowDraft) => FlowDraft) => {
    const now = Date.now();
    const push = now - lastPush.current > 700;
    lastPush.current = now;
    setHist((h) => {
      const next = fn(h.d);
      if (next === h.d) return h;
      return { d: next, past: push ? [...h.past.slice(-99), h.d] : h.past, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    lastPush.current = 0;
    setHist((h) => (h.past.length ? { d: h.past[h.past.length - 1], past: h.past.slice(0, -1), future: [h.d, ...h.future] } : h));
  }, []);
  const redo = useCallback(() => {
    lastPush.current = 0;
    setHist((h) => (h.future.length ? { d: h.future[0], past: [...h.past, h.d], future: h.future.slice(1) } : h));
  }, []);

  const save = useCallback(async (): Promise<FlowView | null> => {
    setBusy("save");
    setError(null);
    try {
      const out = view ? await flowApi.update(view.id, draft) : await flowApi.create(draft);
      setView(out.flow);
      setSaved(snapshot(draft));
      if (out.token) setSecret(out.token);
      onSaved(out.flow);
      return out.flow;
    } catch (err) {
      setError((err as Error).message);
      return null;
    } finally {
      setBusy(null);
    }
  }, [draft, view, onSaved]);

  const run = useCallback(async () => {
    const current = dirty || !view ? await save() : view;
    if (!current) return;
    setBusy("run");
    setError(null);
    try {
      const out = await flowApi.run(current.id, true);
      setView(out.flow);
      setRunsOpen(true);
      if (out.run) setShownRun(out.run.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }, [dirty, view, save]);

  /* While it runs (on its own, or a test that outlasted the wait), its runs are read again until it stops. */
  useEffect(() => {
    if (!view?.running) return;
    return every(async () => {
      const all = await flowApi.list().catch(() => null);
      const now = all?.find((f) => f.id === view.id);
      if (now) {
        setView(now);
        if (!now.running && now.runs.length) setShownRun(now.runs[now.runs.length - 1].id);
      }
    }, 2000);
  }, [view?.running, view?.id]);

  const close = useCallback(async () => {
    if (dirty && !(await sure("Leave without saving? The changes to this automation are lost.", "Leave"))) return;
    onClose();
  }, [dirty, onClose]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); void save(); return; }
      const typing = (e.target as HTMLElement | null)?.closest?.("input, textarea, select");
      if (typing) return;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [save, undo, redo]);

  const remembered = useMemo(() => Object.keys(view?.memory ?? {}).filter((k) => !k.startsWith("seen:")), [view?.memory]);
  const runShown = useMemo(() => view?.runs.find((r) => r.id === shownRun) ?? null, [view?.runs, shownRun]);
  const results = useMemo(() => resultsOf(runShown), [runShown]);

  const editing: FlowEditing = useMemo(() => ({
    valuesFor: (id) => valuesBefore(draft.when, draft.steps, id, remembered),
    change: (id, fn) => setDraft((d) => ({ ...d, steps: updateStep(d.steps, id, fn) })),
    insert: (lane, index, what) => {
      setPicking(null);
      setDraft((d) => {
        if ("move" in what) return { ...d, steps: moveStep(d.steps, what.move, lane, index) };
        const made = newStep(what.kind);
        let steps = insertStep(d.steps, lane, index, made);
        /* A new block that reads a value starts with the nearest one made before it, so it works without a second thought. */
        const nearest = valuesBefore(d.when, steps, made.id).find((n) => !BUILT_IN_NAMES.has(n));
        const def = blockDef(made.kind);
        if (nearest && def) {
          const reads = def.parts.filter((p) => typeof p !== "string" && p.kind === "value").map((p) => (p as { key: string }).key);
          if (reads.length) steps = updateStep(steps, made.id, (s) => ({ ...s, args: { ...s.args, ...Object.fromEntries(reads.map((k) => [k, `{${nearest}}`])) } }));
        }
        return { ...d, steps };
      });
    },
    remove: (id) => setDraft((d) => ({ ...d, steps: removeStep(d.steps, id) })),
    duplicate: (id) => setDraft((d) => {
      const s = findStep(d.steps, id);
      const at = placeOf(d.steps, id);
      return s && at ? { ...d, steps: insertStep(d.steps, at.lane, at.index + 1, copyStep(s)) } : d;
    }),
    pick: (lane, index) => setPicking({ lane, index }),
    picking,
    closePick: () => setPicking(null),
    results,
    focus,
    flows,
    selfId: view?.id ?? null,
  }), [draft.when, draft.steps, remembered, setDraft, picking, results, focus, flows, view?.id]);

  const missing = problems(draft.steps);
  const ai = usesAi(draft.steps);
  const text = reading ? flowText(draft.when, draft.steps, (id) => flows.find((f) => f.id === id)?.name) : "";

  return (
    <div className="flow-editor">
      <div className="flow-bar">
        <button type="button" className="btn icon ghost" onClick={() => void close()} title="Back to the automations" aria-label="Back">
          <IconArrowLeft size={15} />
        </button>
        <input
          className="flow-title"
          value={draft.name}
          maxLength={80}
          aria-label="Name"
          placeholder="Name this automation"
          onChange={(e) => { const name = e.target.value; setDraft((d) => ({ ...d, name })); }}
        />
        <button
          type="button"
          className={`job-switch ${draft.enabled ? "on" : ""}`}
          role="switch"
          aria-checked={draft.enabled}
          aria-label={`Runs on its own: ${draft.enabled ? "on" : "off"}`}
          title={draft.enabled ? "On: it runs by itself" : "Off: it runs only when you press Run"}
          onClick={() => setDraft((d) => ({ ...d, enabled: !d.enabled }))}
        >
          <span className="job-knob" />
        </button>
        {ai && <span className="flow-ai-tag" title="It has a block that wakes a model: each run costs a little">uses AI</span>}
        <span className="spacer" />
        {missing.length > 0 && <span className="flow-bar-note is-warn">{missing.length} blank{missing.length === 1 ? "" : "s"} to fill</span>}
        {dirty && !missing.length && <span className="flow-bar-note">Not saved</span>}
        <span className="flow-bar-acts">
          <button type="button" className="btn icon ghost" disabled={!hist.past.length} onClick={undo} title="Undo" aria-label="Undo">
            <IconRotateCcw size={13} />
          </button>
          <button type="button" className={`btn ghost${reading ? " on" : ""}`} onClick={() => setReading((r) => !r)} aria-pressed={reading}
            title="The whole automation in sentences">
            Read it
          </button>
          <button type="button" className={`btn ghost${runsOpen ? " on" : ""}`} onClick={() => setRunsOpen((o) => !o)} aria-pressed={runsOpen}>
            <IconList size={13} /> <span className="flow-hide-narrow">Runs</span>
          </button>
          <button type="button" className="btn ghost" disabled={busy !== null || view?.running} onClick={() => void run()}>
            <IconPlay size={12} /> {busy === "run" || view?.running ? "Running…" : "Run"}
          </button>
          <button type="button" className="btn primary" disabled={busy !== null || (!dirty && Boolean(view))} onClick={() => void save()}>
            <IconSave size={12} /> {busy === "save" ? "Saving…" : "Save"}
          </button>
        </span>
      </div>
      {error && <div className="sched-error">{error}</div>}

      <div className="flow-work">
        <Palette onAdd={(kind) => editing.insert(ROOT, draft.steps.length, { kind })} />
        <FlowEditContext.Provider value={editing}>
          <div className="flow-canvas" onDragOver={(e) => e.preventDefault()}>
            {reading ? (
              <pre className="flow-read">{text}</pre>
            ) : (
              <div className="flow-column">
                <WhenBlock
                  when={draft.when}
                  onChange={(when) => setDraft((d) => ({ ...d, when }))}
                  hook={view?.hook}
                  saved={Boolean(view) && !dirty}
                  secret={secret}
                  onRotate={() => void (async () => {
                    if (!view || !(await sure("Make a new secret? Whatever calls the old one stops working.", "Make a new one"))) return;
                    const out = await flowApi.rotate(view.id).catch((err: Error) => { setError(err.message); return null; });
                    if (out) { setSecret(out.token); setView(out.flow); }
                  })()}
                  nextRun={view?.enabled && view.next_run && !dirty ? `${until(view.next_run)}` : null}
                  cronError={dirty ? null : view?.cron_error ?? null}
                />
                <StepList steps={draft.steps} lane={ROOT} />
              </div>
            )}
          </div>
        </FlowEditContext.Provider>
        {runsOpen && (
          <aside className="flow-runs" aria-label="Runs">
            <div className="flow-runs-head">
              <b>Runs</b>
              <span className="spacer" />
              <button type="button" className="btn icon ghost" onClick={() => setRunsOpen(false)} aria-label="Close the runs"><IconX size={13} /></button>
            </div>
            {!view?.runs.length && <p className="flow-runs-none">Not run yet.</p>}
            {[...(view?.runs ?? [])].reverse().map((r) => (
              <div key={r.id} className={`flow-run${r.id === shownRun ? " on" : ""}`}>
                <button type="button" className="flow-run-head" onClick={() => setShownRun(r.id === shownRun ? null : r.id)}>
                  <span className={`flow-run-dot ${r.ok ? "is-ok" : "is-bad"}`} aria-hidden="true">{r.ok ? <IconCheck size={10} /> : <IconX size={10} />}</span>
                  <span className="flow-run-when">{ago(r.at)}</span>
                  <span className="flow-run-why">{REASONS[r.reason]}{r.spent > 0 ? ` · $${r.spent.toFixed(3)}` : ""}</span>
                </button>
                {r.id === shownRun && (
                  <div className="flow-run-trace">
                    {r.error && <p className="flow-run-error">{r.error}</p>}
                    {r.trace.map((t, i) => (
                      <button type="button" key={i} className={`flow-trace ${t.ok ? "" : "is-bad"}`} onClick={() => { setReading(false); setFocus(t.step); }}>
                        <span>{t.text}</span>
                        {t.value && <code>{t.value}</code>}
                      </button>
                    ))}
                    {r.session && (
                      <button type="button" className="btn ghost" onClick={() => onOpenSession(r.session as string)}>Read the agent's chat</button>
                    )}
                  </div>
                )}
              </div>
            ))}
            {remembered.length > 0 && view && (
              <div className="flow-memory">
                <b>It remembers</b>
                {remembered.map((k) => (
                  <div key={k} className="flow-memory-row"><code>{`{${k}}`}</code><span>{view.memory[k].slice(0, 120)}</span></div>
                ))}
              </div>
            )}
            {view && Object.keys(view.memory).length > 0 && (
              <button type="button" className="btn ghost" onClick={() => void (async () => {
                if (!(await sure("Forget what it remembers? The next \"has changed\" starts from a fresh first look.", "Forget"))) return;
                const out = await flowApi.update(view.id, { forget: true }).catch((err: Error) => { setError(err.message); return null; });
                if (out) setView(out.flow);
              })()}>
                Forget what it remembers
              </button>
            )}
            {view && (
              <button type="button" className="btn ghost flow-delete" onClick={() => void (async () => {
                if (!(await sure(`Delete the automation “${view.name}”? Its runs go with it.`))) return;
                // Closed only once it is gone: a failed delete used to close the editor and hide the flow until the next poll.
                const gone = await flowApi.remove(view.id).then(() => true, (err: Error) => { setError(`It was not deleted: ${err.message}`); return false; });
                if (gone) onDeleted(view.id);
              })()}>
                <IconTrash size={12} /> Delete this automation
              </button>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

/** A blank flow, as New starts one. */
export const blankDraft = (): FlowDraft => ({ name: "", enabled: true, when: { kind: "schedule", cron: "0 8 * * *" }, steps: [] as FlowStep[] });
