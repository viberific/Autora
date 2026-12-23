import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  TEMPLATES, blockDef, cleanSteps, cronWords, eachStep, usesAi, whenSentence, type FlowStep, type FlowView, type Template,
} from "../../lib/flows/blocks";
import { flowApi, type FlowDraft, type Job, type TriggerRow } from "../../lib/flows/api";
import { ago, until } from "../../lib/ago";
import { every } from "../../lib/poll";
import { usePhone } from "../../lib/screen";
import { sure } from "../../lib/sure";
import { FlowEditor, blankDraft } from "../flows/FlowEditor";
import { BlockIcon } from "../flows/FlowBlocks";
import { AutomationCard } from "../AutomationCard";
import { TimeZoneCard } from "../TimeZoneCard";
import { IconPlay, IconPlus, IconRepeat, IconSparkle, IconTrash, IconX } from "../Icons";

type Tab = "list" | "limits";

/** Where the page is: the list, or one automation open (an id, or "new" with what it starts as). */
/** key stays the same while one editor is open, even when a new flow is saved and gets its id. */
type Open = { id: string; start?: FlowDraft; key: number } | null;
let opened = 0;
const opening = (id: string, start?: FlowDraft): Open => ({ id, start, key: ++opened });

/**
 * Automations: everything that runs without anyone typing. Flows built from blocks (src/lib/flows/blocks.ts) are the
 * way to make one; the scheduled agent tasks and triggers made before flows existed are listed with them, keep
 * working as they are, and become a flow with "Edit as blocks".
 */
export function AutomationsPage({
  topSlot, onOpenSession, initialFlow,
}: {
  topSlot?: HTMLElement | null;
  onOpenSession: (id: string) => void;
  /** A flow to open at once (?flow= in the address). */
  initialFlow?: string | null;
}) {
  const [tab, setTab] = useState<Tab>("list");
  const [flows, setFlows] = useState<FlowView[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [triggers, setTriggers] = useState<TriggerRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Open>(initialFlow ? opening(initialFlow) : null);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const [f, j, t] = await Promise.all([
      flowApi.list().catch(() => null), flowApi.jobs().catch(() => null), flowApi.triggers().catch(() => null),
    ]);
    if (f) setFlows(f);
    if (j) setJobs(j);
    if (t) setTriggers(t);
    // Nothing came back at all: that is not "you have no automations", so the starters must not say it is.
    setFailed(!f && !j && !t);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
    return every(load, 15_000);
  }, [load]);

  /* The open automation is kept in the address, so a reload comes back to it. */
  useEffect(() => {
    const url = new URL(location.href);
    if (open && open.id !== "new") url.searchParams.set("flow", open.id);
    else url.searchParams.delete("flow");
    history.replaceState(null, "", url.toString());
  }, [open]);

  const start = (draft: FlowDraft) => { setChoosing(false); setOpen(opening("new", draft)); };

  const runNow = async (f: FlowView) => {
    setRunningIds((s) => new Set(s).add(f.id));
    try {
      const out = await flowApi.run(f.id);
      setFlows((all) => all.map((x) => (x.id === f.id ? out.flow : x)));
      if (out.run && !out.run.ok) setError(`${f.name}: ${out.run.error}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunningIds((s) => { const n = new Set(s); n.delete(f.id); return n; });
    }
  };

  const toggle = async (f: FlowView) => {
    const out = await flowApi.update(f.id, { enabled: !f.enabled }).catch((err: Error) => { setError(err.message); return null; });
    if (out) setFlows((all) => all.map((x) => (x.id === f.id ? out.flow : x)));
  };

  const removeFlow = async (f: FlowView) => {
    if (!(await sure(`Delete the automation “${f.name}”? Its runs go with it.`))) return;
    await flowApi.remove(f.id).catch((err: Error) => setError(`“${f.name}” was not deleted: ${err.message}`));
    await load();
  };

  const adopt = async (kind: "job" | "trigger", id: string) => {
    try {
      const out = await flowApi.adopt(kind, id);
      await load();
      setOpen(opening(out.flow.id));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const onSaved = useCallback((f: FlowView) => {
    setFlows((all) => (all.some((x) => x.id === f.id) ? all.map((x) => (x.id === f.id ? f : x)) : [...all, f]));
    setOpen((o) => (o?.id === "new" ? { ...o, id: f.id } : o));
  }, []);
  const onDeleted = useCallback((id: string) => {
    setFlows((all) => all.filter((x) => x.id !== id));
    setOpen(null);
  }, []);
  const onClose = useCallback(() => { setOpen(null); void load(); }, [load]);

  const openFlow = open && open.id !== "new" ? flows.find((f) => f.id === open.id) ?? null : null;
  /* An address naming an automation that is gone lands on the list. */
  useEffect(() => {
    if (loaded && open && open.id !== "new" && !flows.some((f) => f.id === open.id)) setOpen(null);
  }, [loaded, open, flows]);

  if (open && (open.id === "new" || openFlow)) {
    return (
      <div className="sched is-embedded flows-page is-editing">
        <FlowEditor
          key={open.key}
          initial={openFlow}
          start={open.start ?? blankDraft()}
          flows={flows}
          onClose={onClose}
          onSaved={onSaved}
          onDeleted={onDeleted}
          onOpenSession={onOpenSession}
        />
      </div>
    );
  }

  const nothing = loaded && !failed && !flows.length && !jobs.length && !triggers.length;

  return (
    <div className="sched is-embedded flows-page">
      {topSlot && createPortal(
        <button className="btn primary top-action" onClick={() => setChoosing(true)}>
          <IconPlus size={13} /> <span className="top-action-word">New automation</span>
        </button>,
        topSlot,
      )}
      <div className="sched-top">
        <div className="seg" role="tablist" aria-label="Automations">
          <button role="tab" aria-selected={tab === "list"} className={tab === "list" ? "on" : ""} onClick={() => setTab("list")}>Automations</button>
          <button role="tab" aria-selected={tab === "limits"} className={tab === "limits" ? "on" : ""} onClick={() => setTab("limits")}>Budget & time</button>
        </div>
      </div>
      {error && (
        <div className="sched-error flow-error-row">
          <span>{error}</span>
          <button className="btn icon ghost" aria-label="Dismiss" onClick={() => setError(null)}><IconX size={12} /></button>
        </div>
      )}
      <div className="sched-body">
        {tab === "limits" && (
          <>
            <AutomationCard />
            <TimeZoneCard />
          </>
        )}
        {tab === "list" && (
          <>
            {!loaded && <p className="jf-hint">Loading your automations…</p>}
            {loaded && failed && !flows.length && !jobs.length && !triggers.length && (
              <div className="sched-error flow-error-row" role="alert">
                <span>Your automations could not be loaded.</span>
                <button className="btn ghost" onClick={() => void load()}>Try again</button>
              </div>
            )}
            {nothing && <Starters onStart={start} />}
            {flows.map((f) => (
              <FlowCard
                key={f.id}
                flow={f}
                running={f.running || runningIds.has(f.id)}
                onOpen={() => setOpen(opening(f.id))}
                onRun={() => void runNow(f)}
                onToggle={() => void toggle(f)}
                onDelete={() => void removeFlow(f)}
              />
            ))}
            {jobs.map((j) => (
              <LegacyCard
                key={j.id}
                kind="job"
                name={j.name}
                enabled={j.enabled}
                tag={j.command ? "Script" : j.watch ? "Watcher" : "Agent task"}
                when={`${cronWords(j.cron)}${j.next_run && j.enabled ? ` · next ${until(j.next_run)}` : ""}`}
                what={j.command ? j.command : `${j.watch ? `Watches ${j.watch.target}. ` : ""}${j.prompt}`}
                problem={j.cron_error ?? j.last_error}
                last={j.last_run}
                session={j.last_session}
                running={Boolean(j.running)}
                onToggle={() => void flowApi.patchJob(j.id, { enabled: !j.enabled }).then(load).catch((e: Error) => setError(e.message))}
                onRun={() => void flowApi.runJob(j.id).then(load).catch((e: Error) => setError(e.message))}
                onAdopt={() => void adopt("job", j.id)}
                onDelete={() => void (async () => {
                  if (!(await sure(`Delete “${j.name}”? It stops running.`))) return;
                  await flowApi.removeJob(j.id).catch((err: Error) => setError(`“${j.name}” was not deleted: ${err.message}`));
                  await load();
                })()}
                onOpenSession={onOpenSession}
              />
            ))}
            {triggers.map((t) => (
              <LegacyCard
                key={t.id}
                kind="trigger"
                name={t.name}
                enabled={t.enabled}
                tag="Trigger"
                when={`when ${t.url.replace(/^https?:\/\/[^/]+/, "")} is called · secret ${t.token_hint}`}
                what={t.prompt}
                problem={t.last_error}
                last={t.last_fired}
                session={t.last_session}
                running={false}
                onToggle={() => void flowApi.patchTrigger(t.id, { enabled: !t.enabled }).then(load).catch((e: Error) => setError(e.message))}
                onAdopt={() => void adopt("trigger", t.id)}
                onDelete={() => void (async () => {
                  if (!(await sure(`Delete the trigger “${t.name}”? Anything calling its address stops working.`))) return;
                  await flowApi.removeTrigger(t.id).catch((err: Error) => setError(`“${t.name}” was not deleted: ${err.message}`));
                  await load();
                })()}
                onOpenSession={onOpenSession}
              />
            ))}
          </>
        )}
      </div>
      {choosing && <NewSheet onStart={start} onClose={() => setChoosing(false)} />}
    </div>
  );
}

/** The blocks of a flow as a row of coloured marks: its shape at a glance. */
function Chain({ steps }: { steps: FlowStep[] }) {
  const kinds: FlowStep[] = [];
  eachStep(steps, (s) => { if (kinds.length < 12) kinds.push(s); });
  let total = 0;
  eachStep(steps, () => { total += 1; });
  return (
    <span className="flow-chain" aria-hidden="true">
      {kinds.map((s) => (
        <span key={s.id} className={`flow-chain-dot cat-${blockDef(s.kind)?.category ?? "do"}${s.off ? " is-off" : ""}`} title={blockDef(s.kind)?.title}>
          <BlockIcon kind={s.kind} size={11} />
        </span>
      ))}
      {total > kinds.length && <span className="flow-chain-more">+{total - kinds.length}</span>}
    </span>
  );
}

function FlowCard({ flow, running, onOpen, onRun, onToggle, onDelete }: {
  flow: FlowView; running: boolean; onOpen: () => void; onRun: () => void; onToggle: () => void; onDelete: () => void;
}) {
  const last = flow.runs.at(-1);
  const ai = usesAi(flow.steps);
  return (
    <article className={`job flow-card${flow.enabled ? "" : " is-off"}`}>
      <div className="job-top">
        <button
          className={`job-switch ${flow.enabled ? "on" : ""}`}
          role="switch"
          aria-checked={flow.enabled}
          aria-label={`${flow.name}: ${flow.enabled ? "on" : "off"}`}
          onClick={onToggle}
        >
          <span className="job-knob" />
        </button>
        <button className="flow-card-name" onClick={onOpen}>{flow.name}</button>
        {ai && <span className="flow-ai-tag" title="Has a block that wakes a model">AI</span>}
        {flow.by === "agent" && <span className="kchip">made by the agent</span>}
        <span className="spacer" />
        <button className="btn ghost" disabled={running} onClick={onRun} title="Run it now">
          <IconPlay size={12} /> {running ? "Running…" : "Run"}
        </button>
        <button className="btn icon ghost" onClick={onDelete} title="Delete" aria-label={`Delete ${flow.name}`}><IconTrash size={13} /></button>
      </div>
      <button className="flow-card-body" onClick={onOpen}>
        <span className="flow-card-when">
          {whenSentence(flow.when)}
          {flow.enabled && flow.next_run ? ` · next ${until(flow.next_run)}` : ""}
        </span>
        <Chain steps={flow.steps} />
      </button>
      <div className="job-foot">
        {flow.cron_error && <span className="job-bad">{flow.cron_error}</span>}
        {last ? (
          <span className={last.ok ? "muted" : "job-bad"}>
            {last.ok ? `Worked ${ago(last.at)}` : `Failed ${ago(last.at)}: ${last.error}`}
          </span>
        ) : <span className="muted">Not run yet</span>}
      </div>
    </article>
  );
}

function LegacyCard(props: {
  kind: "job" | "trigger"; name: string; enabled: boolean; tag: string; when: string; what: string; problem: string | null;
  last: number | null; session: string | null; running: boolean;
  onToggle: () => void; onRun?: () => void; onAdopt: () => void; onDelete: () => void; onOpenSession: (id: string) => void;
}) {
  return (
    <article className={`job flow-card is-legacy${props.enabled ? "" : " is-off"}`}>
      <div className="job-top">
        <button className={`job-switch ${props.enabled ? "on" : ""}`} role="switch" aria-checked={props.enabled}
          aria-label={`${props.name}: ${props.enabled ? "on" : "off"}`} onClick={props.onToggle}>
          <span className="job-knob" />
        </button>
        <b className="job-name">{props.name}</b>
        <span className="kchip">{props.tag}</span>
        <span className="spacer" />
        <button className="btn ghost" onClick={props.onAdopt} title="Turn it into blocks you can read and change; it keeps working the same way">
          Edit as blocks
        </button>
        {props.onRun && (
          <button className="btn icon ghost" disabled={props.running} onClick={props.onRun} title="Run it now" aria-label={`Run ${props.name}`}>
            <IconPlay size={12} />
          </button>
        )}
        <button className="btn icon ghost" onClick={props.onDelete} title="Delete" aria-label={`Delete ${props.name}`}><IconTrash size={13} /></button>
      </div>
      <div className="flow-card-body is-static">
        <span className="flow-card-when">{props.when}</span>
        <p className="job-prompt">{props.what}</p>
      </div>
      <div className="job-foot">
        {props.running && <span className="job-live">running now</span>}
        {props.problem ? <span className="job-bad">{props.problem}</span> : <span className="muted">{props.last ? `Last ran ${ago(props.last)}` : "Not run yet"}</span>}
        {props.session && <button className="job-link" onClick={() => props.onOpenSession(props.session as string)}>Read the last one</button>}
      </div>
    </article>
  );
}

/** Ways to begin: say it in a sentence, or start from one of the common shapes. */
function Starters({ onStart }: { onStart: (d: FlowDraft) => void }) {
  const phone = usePhone();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = async () => {
    setBusy(true);
    setError(null);
    try {
      const { draft: d } = await flowApi.draft(text);
      onStart({ name: d.name, enabled: true, when: d.when, steps: cleanSteps(d.steps) });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const fromTemplate = (t: Template) => onStart({ name: t.title, enabled: true, when: t.when, steps: t.steps() });
  const shown = useMemo(() => TEMPLATES, []);
  return (
    <div className="flow-starters">
      <form className="flow-describe" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) void draft(); }}>
        <IconSparkle size={15} />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={phone ? "Say what should happen" : "Say what should happen: every morning, check example.com and tell me if it changed"}
          aria-label="Describe an automation"
        />
        <button className="btn primary" type="submit" disabled={!text.trim() || busy}>{busy ? "Drafting…" : "Draft it"}</button>
      </form>
      {error && <p className="flow-starters-error">{error}</p>}
      <div className="flow-templates">
        {shown.map((t) => (
          <button key={t.id} className="flow-template" onClick={() => fromTemplate(t)}>
            <span className="flow-template-top">
              <IconRepeat size={13} />
              <b>{t.title}</b>
              {usesAi(t.steps()) && <span className="flow-ai-tag">AI</span>}
            </span>
            <span className="flow-template-hint">{t.hint}</span>
            <Chain steps={t.steps()} />
          </button>
        ))}
        <button className="flow-template is-blank" onClick={() => onStart(blankDraft())}>
          <span className="flow-template-top"><IconPlus size={13} /><b>Start from nothing</b></span>
          <span className="flow-template-hint">A schedule and an empty canvas.</span>
        </button>
      </div>
    </div>
  );
}

function NewSheet({ onStart, onClose }: { onStart: (d: FlowDraft) => void; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="scrim" onClick={onClose} role="presentation">
      <div className="modal flow-new" role="dialog" aria-modal="true" aria-label="New automation" onClick={(e) => e.stopPropagation()}>
        <div className="modal-top">
          <b>New automation</b>
          <span className="spacer" />
          <button className="btn icon ghost" onClick={onClose} aria-label="Close"><IconX size={14} /></button>
        </div>
        <div className="modal-body">
          <Starters onStart={onStart} />
        </div>
      </div>
    </div>
  );
}
