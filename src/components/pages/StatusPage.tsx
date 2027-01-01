import { useCallback, useEffect, useState } from "react";
import type { SessionRow } from "../Sessions";
import { sessionDot } from "../../lib/derive";
import type { PageId } from "../Rail";
import { duration } from "../Settings";
import type { SystemTab } from "../../lib/systemTabs";
import { ago } from "../../lib/ago";
import { sure } from "../../lib/sure";
import { creditLeft, type VendorLine } from "../../lib/spend";
import { IconAlert } from "../Icons";
import { usd } from "../../lib/num";
import { Unread } from "../Unread";
import { readJson, useRead } from "../../lib/poll";

type Snapshot = {
  system: { version: string; uptime_s: number; sessions: number; busy: number; browsers: number } | null;
  settings: {
    active: { model: string | null; provider: string | null; hint: string | null };
    tools: { groups: { group: string; label: string; enabled: boolean; available: boolean; detail: string }[] };
  } | null;
  usage: {
    month: { cost: number; turns: number };
    today: { cost: number; turns: number };
    /** Each provider's own till, for what is left of its top-up. */
    vendors?: readonly VendorLine[] | null;
  } | null;
  mcp: { servers: { name: string; status: string; tools: unknown[] }[] } | null;
  errors: number;
  health: {
    /** The tool, and the site or command it was aimed at. */
    tool: string; target: string; label: string;
    calls: number; failures: number; lastError: string | null; lastTs: number;
  }[];
  custom: { name: string; description: string; runs: number; failures: number; updated: number }[];
  /** What broke on Autora's own side (server/harnesslog.ts). */
  harness: HarnessIssue[];
  /** How each model has been doing here (server/modelscore.ts). */
  scores: ModelScore[];
  signals: { id: string; label: string; good: boolean }[];
};

type HarnessIssue = { id: string; tool: string; kind: string; error: string; count: number; firstSeen: number; lastSeen: number; fixedAt?: number };
type ModelScore = { provider: string; model: string; score: number; evidence: number; confident: boolean; counts: Record<string, number>; areas?: { area: string; score: number; evidence: number; confident: boolean; thumbsUp: number; thumbsDown: number }[]; lastTs: number };

type Storage = {
  sessions: { count: number; bytes: number };
  artifacts: { count: number; bytes: number };
  settings: { count: number; bytes: number };
  total: number;
  policy: { sessionDays: number; keepSessions: number; artifactDays: number; keepArtifacts: number };
};


/** Bytes as something readable. Megabytes are what this page is about, so
    kilobytes only matter on a fresh install. */
function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const NOTHING: Snapshot = { system: null, settings: null, usage: null, mcp: null, errors: 0, health: [], custom: [], harness: [], scores: [], signals: [] };

/**
 * Status: the installation at a glance. Everything on it is live data from
 * the server, refreshed every few seconds; each card links to the page where
 * that thing is managed.
 */
export function StatusPage({
  sessions, onOpenSession, onNavigate, onTab,
}: {
  sessions: SessionRow[];
  onOpenSession: (id: string) => void;
  onNavigate: (page: PageId) => void;
  /** Another section of the System page. */
  onTab: (tab: SystemTab) => void;
}) {
  const [got, setGot] = useState<Snapshot | null>(null);
  const snap = got ?? NOTHING;
  const [storage, setStorage] = useState<Storage | null>(null);
  const [pruning, setPruning] = useState(false);

  const { unread, again } = useRead(useCallback(async () => {
    const get = (url: string) => readJson<any>(url).catch(() => null);
    const answers = await Promise.all([
      "/api/system", "/api/settings", "/api/usage", "/api/mcp", "/api/logs?level=error&limit=200&run=1", "/api/tools/health",
      "/api/custom-tools", "/api/storage", "/api/harness-issues", "/api/model-scores",
    ].map(get));
    if (answers.every((a) => a === null)) throw new Error("Autora did not answer");
    const [system, settings, usage, mcp, logs, health, custom, disk, harness, scores] = answers;
    // What did not come this time stays as it was: a missed answer is not "nothing has broken".
    setGot((was) => ({
      system: system ?? was?.system ?? null, settings: settings ?? was?.settings ?? null, usage: usage ?? was?.usage ?? null, mcp: mcp ?? was?.mcp ?? null,
      errors: logs?.lines?.length ?? was?.errors ?? 0, health: health?.health ?? was?.health ?? [], custom: custom?.tools ?? was?.custom ?? [],
      harness: harness?.issues ?? was?.harness ?? [], scores: scores?.scores ?? was?.scores ?? [], signals: scores?.signals ?? was?.signals ?? [],
    }));
    if (disk?.storage) setStorage(disk.storage as Storage);
  }, []), 5000);

  /* Opened from a harness mark in the chat: that entry, once it has loaded. */
  const [hash, setHash] = useState(() => location.hash.slice(1));
  useEffect(() => {
    const read = () => setHash(location.hash.slice(1));
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    if (!hash.startsWith("harness-")) return;
    document.getElementById(hash)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [hash, snap.harness.length]);
  const fixed = async (id: string) => {
    const res = await fetch(`/api/harness-issues/${encodeURIComponent(id)}/fixed`, { method: "POST" }).catch(() => null);
    if (res?.ok) setGot((s) => s && ({ ...s, harness: s.harness.map((i) => (i.id === id ? { ...i, fixedAt: Math.floor(Date.now() / 1000) } : i)) }));
  };
  const openHarness = snap.harness.filter((i) => !i.fixedAt);
  // Only what went wrong is a row, the most troubled first: twenty full bars say nothing.
  const failing = snap.health.filter((h) => h.failures > 0).sort((a, b) => b.failures / b.calls - a.failures / a.calls || b.failures - a.failures);
  const fine = snap.health.length - failing.length;
  const signalLabel = (id: string) => snap.signals.find((x) => x.id === id)?.label ?? id;
  const goodSignal = (id: string) => Boolean(snap.signals.find((x) => x.id === id)?.good);

  const groups = snap.settings?.tools.groups ?? [];
  const ready = groups.filter((g) => g.available).length;
  /* What is left of the provider top-up, on the card that used to report the
     month. The bar over the composer drains, and this is the same figure: the
     money is bought in as credit and spent down. */
  const credit = snap.usage ? creditLeft(snap.usage.vendors) : null;
  const servers = snap.mcp?.servers ?? [];
  /* A sleeping server is ready all the same: its tools are offered and its
     process starts on the first call. Counting only the awake ones would read
     as if half the integrations had broken. */
  const connected = servers.filter((s) => s.status === "connected" || s.status === "sleeping");
  const asleep = servers.filter((s) => s.status === "sleeping").length;
  const broken = servers.filter((s) => s.status === "error" || s.status === "off").length;
  const mcpTools = connected.reduce((n, s) => n + s.tools.length, 0);

  if (!got) return <div className="page-scroll"><div className="page-inner">{unread && <Unread what="How Autora is doing" again={again} />}</div></div>;
  return (
    <div className="page-scroll">
      <div className="page-inner">
        <div className="stat-grid">
          <button className="stat-card" onClick={() => onTab("host")}>
            <span className="stat-label">Autora</span>
            <b className="stat-value">{snap.system ? `v${snap.system.version}` : "…"}</b>
            <span className="stat-sub">{snap.system ? `up ${duration(snap.system.uptime_s)}` : ""}</span>
          </button>
          <button className="stat-card" onClick={() => onNavigate("config")}>
            <span className="stat-label">Model</span>
            <b className="stat-value">{snap.settings?.active.model ?? "not connected"}</b>
            <span className={`stat-sub ${snap.settings?.active.model ? "" : "is-warn"}`}>
              {snap.settings?.active.model
                ? snap.settings?.active.provider ?? ""
                : "Connect one in Settings"}
            </span>
          </button>
          <button className="stat-card" onClick={() => onNavigate("sessions")}>
            <span className="stat-label">Sessions</span>
            <b className="stat-value">{snap.system?.sessions ?? "…"}</b>
            <span className={`stat-sub ${snap.system?.busy ? "is-live" : ""}`}>
              {snap.system ? `${snap.system.busy} working · ${snap.system.browsers} browser${snap.system.browsers === 1 ? "" : "s"} open` : ""}
            </span>
          </button>
          <button className="stat-card" onClick={() => onNavigate("analytics")}>
            <span className="stat-label">Credit left</span>
            <b className="stat-value">
              {snap.usage ? (credit ? usd(credit.left) : "—") : "…"}
            </b>
            <span className="stat-sub">
              {credit
                ? `${usd(credit.spent)} spent of ${usd(credit.paid)} topped up`
                : snap.usage
                  ? "no balance to read at the provider"
                  : ""}
            </span>
          </button>
          <button className="stat-card" onClick={() => onNavigate("config")}>
            <span className="stat-label">What it can use</span>
            <b className="stat-value">{groups.length ? `${ready} of ${groups.length} ready` : "…"}</b>
            <span className="stat-sub">
              {groups.filter((g) => g.available).map((g) => g.label).join(" · ") || "none ready"}
              {groups.some((g) => !g.available)
                ? `. Not yet: ${groups.filter((g) => !g.available).map((g) => g.label).join(", ")}`
                : ""}
            </span>
          </button>
          <button className="stat-card" onClick={() => onNavigate("mcp")}>
            <span className="stat-label">Integrations</span>
            <b className="stat-value">{servers.length ? `${connected.length} of ${servers.length} ready` : "none"}</b>
            <span className={`stat-sub ${broken ? "is-warn" : ""}`}>
              {servers.length ? `${mcpTools} tool${mcpTools === 1 ? "" : "s"} offered${asleep ? ` · ${asleep} asleep` : ""}` : "no servers added"}
            </span>
          </button>
          <button className="stat-card" onClick={() => onTab("logs")}>
            <span className="stat-label">Errors</span>
            <b className={`stat-value ${snap.errors ? "is-bad" : ""}`}>{snap.errors}</b>
            <span className="stat-sub">in the log since start</span>
          </button>
        </div>

        <section className="set-card">
          <h3>How the tools have been going</h3>
          <p className="jf-hint">
            What went wrong in the last week. A tool that fails often is pointed out to Autora, so it tries another way.
          </p>
          {snap.health.length === 0 && <p className="jf-hint">Nothing used yet.</p>}
          <div className="health-rows">
            {failing.map((h) => {
              const share = h.failures / h.calls;
              return (
                <div key={h.label ?? h.tool} className={`health-row ${share >= 0.4 && h.calls >= 3 ? "is-bad" : "is-warn"}`}>
                  <code>{h.label ?? h.tool}</code>
                  <span className="health-bar" aria-hidden="true"><i style={{ width: `${Math.round((1 - share) * 100)}%` }} /></span>
                  <span className="health-count">{h.calls - h.failures} of {h.calls} worked</span>
                  {h.lastError && <em title={h.lastError}>{h.lastError}</em>}
                </div>
              );
            })}
          </div>
          {fine > 0 && <p className="jf-hint">{failing.length ? `The other ${fine === 1 ? "one" : fine} used worked every time.` : fine === 1 ? "The one used worked every time." : `All ${fine} used worked every time.`}</p>}
        </section>

        <section className="set-card" id="harness-log">
          <h3>Faults in Autora itself</h3>
          <p className="jf-hint">
            A tool that would not start, a timeout, a crash, the network. They need fixing in Autora and never count against a
            model. <a href="/api/harness-issues?format=md" target="_blank" rel="noreferrer">Open the list as a page</a> to pass it on.
          </p>
          {snap.harness.length === 0 && <p className="jf-hint">Nothing has broken.</p>}
          <div className="health-rows">
            {snap.harness.map((i) => (
              <div
                key={i.id}
                id={`harness-${i.id}`}
                className={`health-row harness-row ${i.fixedAt ? "" : "is-bad"} ${hash === `harness-${i.id}` ? "is-picked" : ""}`.trim()}
              >
                <IconAlert size={13} />
                <code>{i.tool}</code>
                <span className="health-count">{i.kind}</span>
                <span className="health-count">{i.count}x, {ago(i.lastSeen)}</span>
                {i.error && <em title={i.error}>{i.error}</em>}
                {i.fixedAt
                  ? <span className="health-count">fixed</span>
                  : <button type="button" className="btn tiny ghost" onClick={() => { void fixed(i.id); }}>Mark fixed</button>}
              </div>
            ))}
          </div>
          {openHarness.length > 0 && <p className="jf-hint">{openHarness.length} open.</p>}
        </section>

        <section className="set-card">
          <h3>How each model is doing</h3>
          <p className="jf-hint">
            Scored on what actually happened, not thumbs alone: tool calls that worked, replies that finished, thumbs,
            and the model's own mistakes (a wrong tool, bad arguments, going round in circles, a reply you stopped or
            asked again). Recent turns count most, and a few turns cannot swing it. Automatic leans on a score once
            enough stands behind it. Faults in Autora itself are left out.
          </p>
          {snap.scores.length === 0 && <p className="jf-hint">No turns scored yet.</p>}
          <div className="health-rows">
            {snap.scores.map((m) => {
              const top = Object.entries(m.counts).sort((a, b) => b[1] - a[1]).slice(0, 3);
              const areas = m.areas ?? [];
              return (
                <div key={`${m.provider}/${m.model}`} className={`health-row ${m.confident && m.score < 0.5 ? "is-bad" : m.confident && m.score < 0.65 ? "is-warn" : ""}`}>
                  <code>{m.model || m.provider}</code>
                  <span className="health-bar" aria-hidden="true"><i style={{ width: `${Math.round(m.score * 100)}%` }} /></span>
                  <span className="health-count">{Math.round(m.score * 100)}{m.confident ? "" : " (early)"}</span>
                  <em title={top.map(([k, n]) => `${n} ${signalLabel(k)}`).join(", ")}>
                    {top.map(([k, n]) => `${goodSignal(k) ? "+" : "-"}${n} ${signalLabel(k)}`).join(" · ")}
                  </em>
                  {/* What this model is good at: the areas of work it has been given, each scored the same way, with
                      the thumbs either way. A thumb on a reply (or a reaction) is filed under the area the turn was
                      about, so this is where "good at 3D, weaker at code" shows up. */}
                  {areas.length > 0 && (
                    <div className="model-areas">
                      {areas.map((a) => (
                        <span key={a.area} className={`model-area ${a.confident && a.score < 0.5 ? "is-bad" : a.confident && a.score < 0.65 ? "is-warn" : ""}`} title={`${a.area}: ${Math.round(a.score * 100)}${a.confident ? "" : " (early)"}, ${a.thumbsUp} thumbs up, ${a.thumbsDown} down`}>
                          <b>{a.area}</b>
                          <span>{Math.round(a.score * 100)}{a.confident ? "" : "?"}</span>
                          {(a.thumbsUp > 0 || a.thumbsDown > 0) && (
                            <em>{a.thumbsUp > 0 ? `👍 ${a.thumbsUp}` : ""}{a.thumbsUp > 0 && a.thumbsDown > 0 ? " " : ""}{a.thumbsDown > 0 ? `👎 ${a.thumbsDown}` : ""}</em>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="set-card">
          <h3>Tools Autora wrote</h3>
          <p className="jf-hint">
            Small scripts the agent saved for jobs it does repeatedly, so next time it runs the
            script instead of working it out again.
          </p>
          {snap.custom.length === 0 && <p className="jf-hint">None yet.</p>}
          {snap.custom.map((t) => (
            <div key={t.name} className="health-row">
              <code>my_{t.name}</code>
              <span className="custom-desc">{t.description}</span>
              <span className="health-count">{t.runs} run{t.runs === 1 ? "" : "s"}{t.failures ? `, ${t.failures} failed` : ""}</span>
              <button
                type="button"
                className="btn tiny ghost"
                onClick={async () => {
                  if (!(await sure(`Delete my_${t.name}?`))) return;
                  void fetch(`/api/custom-tools/${encodeURIComponent(t.name)}`, { method: "DELETE" })
                    .then((r) => { if (r.ok) setGot((s) => s && ({ ...s, custom: s.custom.filter((c) => c.name !== t.name) })); })
                    .catch(() => undefined);
                }}
              >
                Delete
              </button>
            </div>
          ))}
        </section>

        <section className="set-card">
          <h3>Stored on disk</h3>
          <p className="jf-hint">
            Sessions and their logs, the Artifacts page, and the settings file, in the directory
            Umbrel keeps across an update. Housekeeping runs on every start and twice a day:
            {" "}
            {storage
              ? `sessions older than ${storage.policy.sessionDays || "no"} ${storage.policy.sessionDays ? "days" : "age limit"}, ` +
                `artifacts older than ${storage.policy.artifactDays || "no"} ${storage.policy.artifactDays ? "days" : "age limit"}, ` +
                `always keeping the newest ${storage.policy.keepSessions} and ${storage.policy.keepArtifacts}.`
              : "reading the policy…"}
          </p>
          {storage && (
            <div className="health-rows">
              <div className="health-row">
                <code>sessions</code>
                <span className="health-count">{storage.sessions.count} kept</span>
                <span className="health-count">{size(storage.sessions.bytes)}</span>
              </div>
              <div className="health-row">
                <code>artifacts</code>
                <span className="health-count">{storage.artifacts.count} files</span>
                <span className="health-count">{size(storage.artifacts.bytes)}</span>
              </div>
              <div className="health-row">
                <code>settings &amp; memory</code>
                <span className="health-count">{size(storage.settings.bytes)}</span>
              </div>
              <div className="health-row">
                <code>total</code>
                <span className="health-count">{size(storage.total)}</span>
              </div>
            </div>
          )}
          <div className="row-actions">
            <button
              type="button"
              className="btn tiny"
              disabled={pruning}
              onClick={async () => {
                if (!(await sure(
                  "Delete every session and artifact past the limits above? Pinned sessions are kept.",
                ))) return;
                setPruning(true);
                void fetch("/api/storage/prune", { method: "POST" })
                  .then((r) => r.json())
                  .then((body) => {
                    if (body?.storage) setStorage(body.storage as Storage);
                  })
                  .catch(() => undefined)
                  .finally(() => setPruning(false));
              }}
            >
              {pruning ? "Cleaning up…" : "Clean up old sessions now"}
            </button>
            <span className="set-note">
              Only what is past the limits above. The newest, anything pinned, and anything running are kept.
            </span>
          </div>
        </section>

        <section className="set-card">
          <h3>Recent sessions</h3>
          {sessions.length === 0 && <p className="jf-hint">No sessions yet.</p>}
          <div className="status-sessions">
            {sessions.slice(0, 6).map((s) => (
              <button key={s.id} className="ses-row" onClick={() => onOpenSession(s.id)}>
                {/* Green only while the agent is working in this chat. */}
                <span className={`ses-dot ${sessionDot(s).className}`} title={sessionDot(s).title} />
                <span className="ses-main">
                  <b>{s.title || "Untitled session"}</b>
                  <em>{s.events ?? 0} events</em>
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
