import { useCallback, useEffect, useMemo, useState } from "react";
import { AgentDot } from "./pages/OrganizationPage";
import { PersonalityShape } from "./PersonalityShape";
import { IconX } from "./Icons";
import { MindViewButton } from "./MindViewButton";
import { fetchMind, forgetMemory, updateAgent, type Agent, type AgentMemory, type TraitName } from "../lib/organization";

/** The five-point shape and what it means, centred on the card: shared by Autora's Mind and every agent's. Any point can
    be pulled out or in; the agent grows on from where it is left. */
export function PersonalityCard({ agent }: { agent: Agent }) {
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
      <p className="jf-hint">
        Every agent starts out genial: a friendly teammate who talks like a regular person. From there its personality
        grows by itself, from how it actually talks in Threads. Select a point and pull it out or in to shape it
        yourself; it keeps growing from where you leave it. It only changes how the agent sounds in Threads, never
        how well it works or how it works with the others.
      </p>
    </div>
  );
}

/**
 * One agent's mind, in the Mind: its personality as a shape that grows and that
 * the person can reshape, and what it has learned (searchable), which it alone
 * reads. Autora's own mind is the rest of the page.
 */
export function AgentProfile({ agent, onMap }: { agent: Agent; onMap?: () => void }) {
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
  const done = agent.tasks?.done ?? 0;
  const failed = agent.tasks?.failed ?? 0;

  return (
    <div className="agent-profile">
      <section className="set-card">
        <div className="agent-profile-head">
          <AgentDot id={agent.id} name={agent.name} size={40} />
          <div>
            <h3>{agent.name}{agent.role ? <span>, {agent.role}</span> : null}</h3>
            <p className="jf-hint">
              {done + failed > 0 ? `${done} task${done === 1 ? "" : "s"} finished${failed ? `, ${failed} not` : ""}. ` : "No tasks yet. "}
            </p>
          </div>
          <div className="spacer" />
          {onMap && <MindViewButton to="map" onClick={onMap} />}
        </div>
        <PersonalityCard agent={agent} />
      </section>

      <section className="set-card org-mind" aria-label={`${agent.name}'s memories`}>
        <h3>What {agent.name} has learned</h3>
        <p className="jf-hint">Its own, apart from Autora's: what it learns on its jobs and what Autora hands it. It reads only this.</p>
        {memories !== null && memories.length > 0 && (
          <input
            className="page-search"
            placeholder="Search the mind…"
            aria-label="Search the mind"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {shown === null ? null : memories?.length === 0 ? (
          <p className="jf-hint">Nothing yet.</p>
        ) : shown.length === 0 ? (
          <p className="jf-hint">Nothing matches.</p>
        ) : (
          <ul>
            {shown.map((m) => (
              <li key={m.id}>
                <span>{m.text}{m.from ? <small> — {m.from}</small> : null}</span>
                <button
                  type="button" className="btn ghost"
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
