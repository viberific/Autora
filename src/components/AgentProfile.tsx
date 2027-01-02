import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentDot } from "./pages/OrganizationPage";
import { PersonalityShape } from "./PersonalityShape";
import { AutoraMark } from "./AutoraMark";
import { IconCheck, IconChevron, IconX } from "./Icons";
import { MindViewButton } from "./MindViewButton";
import { usePhone } from "../lib/screen";
import { TRAITS, fetchMind, forgetMemory, updateAgent, type Agent, type AgentMemory, type TraitName } from "../lib/organization";

/** The five-point shape, which any point of can be pulled out or in; the agent grows on from where it is left. */
function PersonalityCard({ agent }: { agent: Agent }) {
  const [traits, setTraits] = useState(agent.traits);
  const served = JSON.stringify(agent.traits);
  /* The server's shape wins whenever it changes: growth in Threads, or a save that did not land. */
  const fromServer = useCallback((): Agent["traits"] => (served ? JSON.parse(served) as Agent["traits"] : undefined), [served]);
  useEffect(() => { setTraits(fromServer()); }, [agent.id, fromServer]);
  const move = useCallback((key: TraitName, value: number) => {
    setTraits((t) => (t ? { ...t, [key]: value } : t));
    void updateAgent(agent.id, { traits: { [key]: value } }).catch(() => setTraits(fromServer()));
  }, [agent.id, fromServer]);
  return (
    <div className="agent-shape-wrap">
      <PersonalityShape traits={traits} name={agent.name} onChange={move} />
    </div>
  );
}

/** A trait's 0..100 as a word: what the shape says, for someone not reading the shape. */
export function traitWord(value: number): string {
  if (value >= 75) return "strong";
  if (value >= 55) return "high";
  if (value >= 35) return "middling";
  if (value >= 15) return "low";
  return "very low";
}

/** One of the minds the page can show: null is Autora's own. */
export type MindChoice = { id: string | null; name: string };

/**
 * Whose mind is shown, as the big box's title: the name, pressed for a list of the others. It replaces the row of names
 * that stood above the box.
 */
function MindPicker({ name, current, choices, onPick }: {
  name: string;
  current: string | null;
  choices: MindChoice[];
  onPick: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  if (choices.length < 2) return <h3 className="mind-pick-name">{name}</h3>;
  return (
    <div className="mind-pick" ref={wrap}>
      <button
        type="button"
        className="mind-pick-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Whose mind: ${name}. Show another`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="mind-pick-name">{name}</span>
        <IconChevron size={12} />
      </button>
      {open && (
        <div className="mind-pick-menu" role="menu" aria-label="Whose mind">
          {choices.map((c) => (
            <button
              key={c.id ?? "autora"}
              type="button"
              role="menuitemradio"
              aria-checked={c.id === current}
              className={`mind-pick-option${c.id === current ? " on" : ""}`}
              onClick={() => { onPick(c.id); setOpen(false); }}
            >
              <span>{c.name}</span>
              {c.id === current && <IconCheck size={13} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The Mind's big box, for Autora or any agent: whose mind it is (a list to switch), and side by side what this agent is
 * like now (its job, its score, its personality in words, what it learned last) and the shape to reshape it.
 */
export function MindHero({ agent, lead, current, choices, onPick, recent }: {
  agent: Agent | null;
  /** Autora's own mind is shown. */
  lead: boolean;
  current: string | null;
  choices: MindChoice[];
  onPick: (id: string | null) => void;
  /** What it learned last, newest first. */
  recent: string[];
}) {
  const name = lead ? "Autora" : agent?.name ?? "";
  const role = lead ? "The lead agent: it talks with you and hands work to the others." : agent?.role || "No job written down yet.";
  const done = agent?.tasks?.done ?? 0;
  const failed = agent?.tasks?.failed ?? 0;
  const score = done + failed > 0
    ? `${done} of ${done + failed} task${done + failed === 1 ? "" : "s"} finished`
    : "No tasks finished yet";
  const traits = agent?.traits;
  const phone = usePhone();
  return (
    <section className="set-card mind-hero" aria-label={`${name}'s mind`}>
      <div className="mind-hero-body">
        <div className="mind-hero-about">
          <div className="agent-profile-head">
            {lead ? (
              <span className="agent-mark" style={{ width: 40, height: 40 }} aria-hidden="true">
                <AutoraMark size={46} state="rest" />
              </span>
            ) : agent ? <AgentDot id={agent.id} name={agent.name} size={40} /> : null}
            <MindPicker name={name} current={current} choices={choices} onPick={onPick} />
          </div>
          <p className="mind-hero-role">{role}</p>
          <p className="mind-hero-score">{score}</p>
          {traits && (
            <dl className="mind-hero-traits">
              {TRAITS.map((t) => (
                <div key={t.key}><dt>{t.label}</dt><dd>{traitWord(traits[t.key] ?? 50)}</dd></div>
              ))}
            </dl>
          )}
          {recent.length > 0 && (
            <div className="mind-hero-recent">
              <h4>Learned lately</h4>
              <ul>{recent.slice(0, 3).map((r, i) => <li key={i}>{r}</li>)}</ul>
            </div>
          )}
        </div>
        {agent?.traits && (phone ? (
          <details className="mind-shape"><summary>Change its personality</summary><PersonalityCard agent={agent} /></details>
        ) : <PersonalityCard agent={agent} />)}
      </div>
    </section>
  );
}

/**
 * One agent's mind, in the Mind: the big box (above), then what it has learned (searchable, with the map), which it
 * alone reads. Autora's own mind is the rest of the page.
 */
export function AgentProfile({ agent, choices, onPick, onMap }: {
  agent: Agent;
  choices: MindChoice[];
  onPick: (id: string | null) => void;
  onMap?: () => void;
}) {
  const [memories, setMemories] = useState<AgentMemory[] | null>(null);

  useEffect(() => {
    let live = true;
    setMemories(null);
    fetchMind(agent.id).then((d) => { if (live) setMemories(d.memories); }).catch(() => { if (live) setMemories([]); });
    return () => { live = false; };
  }, [agent.id, agent.updated]);

  const [query, setQuery] = useState("");
  useEffect(() => { setQuery(""); }, [agent.id]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return !memories || !q ? memories : memories.filter((m) => `${m.text} ${m.from} ${m.kind}`.toLowerCase().includes(q));
  }, [memories, query]);
  const recent = useMemo(() => [...(memories ?? [])].sort((a, b) => b.at - a.at).map((m) => m.text), [memories]);

  return (
    <div className="agent-profile">
      <MindHero agent={agent} lead={false} current={agent.id} choices={choices} onPick={onPick} recent={recent} />

      <section className="set-card org-mind" aria-label={`${agent.name}'s memories`}>
        <div className="mind-list-head">
          <h3>What {agent.name} has learned</h3>
          {memories !== null && memories.length > 0 && (
            <input
              className="page-search"
              placeholder="Search the mind…"
              aria-label="Search the mind"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          {onMap && <MindViewButton to="map" onClick={onMap} />}
        </div>
        {shown === null ? null : memories?.length === 0 ? (
          <p className="jf-hint">Nothing yet.</p>
        ) : shown.length === 0 ? (
          <p className="jf-hint">Nothing matches.</p>
        ) : (
          <ul>
            {shown.map((m) => (
              <li key={m.id}>
                <span>{m.text}{m.from ? <small> · {m.from}</small> : null}</span>
                <button
                  type="button" className="btn-x"
                  onClick={() => { setMemories((l) => (l ? l.filter((x) => x.id !== m.id) : l)); void forgetMemory(agent.id, m.id).catch(() => undefined); }}
                  aria-label={`Forget: ${m.text.slice(0, 40)}`}
                ><IconX size={11} /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
