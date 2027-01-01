import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { appendTail, exportUrl, logBreak, logSize, TAIL_KEEP, type LogVersion } from "../../lib/logTail";
import { every, readJson } from "../../lib/poll";

type Line = { id: number; ts: number; level: "debug" | "info" | "warn" | "error"; component: string; message: string; session?: string; v: string };
type Level = "" | Line["level"];

const LEVELS: { id: Level; label: string }[] = [
  { id: "", label: "All" },
  { id: "info", label: "Info+" },
  { id: "warn", label: "Warnings+" },
  { id: "error", label: "Errors" },
];

const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour12: false });
const day = (ts: number) => new Date(ts).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const moment = (ts: number) => new Date(ts).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const PAGE = 1000;

/**
 * What the server has been doing: agent turns and tool calls, provider and
 * MCP errors, failed requests, and anything it printed. Filter by level,
 * version, component or text; live tail follows new lines as they arrive.
 * It is saved, one log for each version of Autora, so what an update mended
 * or broke can be seen, and any of them can be downloaded.
 */
export function LogsPage() {
  const [lines, setLines] = useState<Line[]>([]);
  const [components, setComponents] = useState<string[]>([]);
  const [level, setLevel] = useState<Level>("");
  const [component, setComponent] = useState("");
  const [q, setQ] = useState("");
  const [live, setLive] = useState(true);
  const [debug, setDebug] = useState(false);
  const [versions, setVersions] = useState<LogVersion[]>([]);
  const [version, setVersion] = useState("");
  const [more, setMore] = useState(false);
  const [earlier, setEarlier] = useState(false);
  const [exporting, setExporting] = useState(false);
  const latest = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  /** How tall the lines were before earlier ones went in above them, so what is being read stays where it is. */
  const was = useRef<number | null>(null);
  const keep = useRef(TAIL_KEEP);
  // A version that is not running any more has nothing new to follow.
  const past = version !== "" && !versions.some((v) => v.version === version && v.current);

  const query = useCallback((after?: number, before?: number) => {
    const p = new URLSearchParams({ limit: String(PAGE) });
    if (level) p.set("level", level);
    else if (!debug) p.set("level", "info");
    if (component) p.set("component", component);
    if (q.trim()) p.set("q", q.trim());
    if (version) p.set("version", version);
    if (after !== undefined) p.set("after", String(after));
    if (before !== undefined) p.set("before", String(before));
    return `/api/logs?${p}`;
  }, [level, component, q, debug, version]);

  // A new filter is a fresh read; live tail then asks only for what is newer.
  useEffect(() => {
    let alive = true;
    readJson<any>(query()).then((d) => {
      if (!alive) return;
      setLines(d.lines); setComponents(d.components); latest.current = d.latest;
      setMore(Boolean(d.more)); setVersions(d.versions ?? []);
      keep.current = TAIL_KEEP;
      atBottom.current = true;
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [query]);

  const showEarlier = async () => {
    setEarlier(true);
    try {
      const d = await readJson<any>(query(undefined, lines[0]?.id));
      was.current = box.current?.scrollHeight ?? null;
      atBottom.current = false;
      keep.current += d.lines.length;
      setLines((now) => [...(d.lines as Line[]).filter((l) => !now.length || l.id < now[0].id), ...now]);
      setMore(Boolean(d.more));
    } catch {
      /* The button is still there to press again. */
    } finally {
      setEarlier(false);
    }
  };

  /* One request at a time, and only while the tab is visible (every); an answer to a filter that has since changed is
     dropped, and lines already shown are not added again (appendTail). */
  useEffect(() => {
    if (!live || past) return;
    let alive = true;
    let asking = false;
    const tail = async () => {
      if (asking) return;
      asking = true;
      try {
        const d = await readJson<any>(query(latest.current));
        if (!alive) return;
        latest.current = Math.max(latest.current, d.latest);
        setComponents(d.components);
        setLines((prev) => appendTail(prev, d.lines as Line[], keep.current));
      } catch {
        /* the next poll will pick it up */
      } finally {
        asking = false;
      }
    };
    const stop = every(tail, 2000);
    return () => { alive = false; stop(); };
  }, [live, past, query]);

  useLayoutEffect(() => {
    const el = box.current;
    if (el && was.current !== null) { el.scrollTop += el.scrollHeight - was.current; was.current = null; }
    else if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <div className="logs-page">
      <div className="page-toolbar logs-toolbar">
        <div className="seg" role="radiogroup" aria-label="Level">
          {LEVELS.map((l) => (
            <button key={l.id || "all"} className={level === l.id ? "on" : ""} onClick={() => setLevel(l.id)} aria-pressed={level === l.id}>
              {l.label}
            </button>
          ))}
        </div>
        <select className="page-select" value={version} onChange={(e) => setVersion(e.target.value)} aria-label="Version of Autora">
          <option value="">Every version</option>
          {versions.map((v) => <option key={v.version} value={v.version}>{v.version}{v.current ? " (running)" : ""}</option>)}
        </select>
        <select className="page-select" value={component} onChange={(e) => setComponent(e.target.value)} aria-label="Component">
          <option value="">All components</option>
          {components.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input className="page-search" placeholder="Filter text…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter" />
        <label className="page-check">
          <input type="checkbox" checked={debug} onChange={(e) => setDebug(e.target.checked)} /> debug
        </label>
        <button className={`btn ${live && !past ? "primary" : ""}`} onClick={() => setLive((v) => !v)} aria-pressed={live && !past} disabled={past} title={past ? "That version is not running any more" : undefined}>
          {live && !past ? "● Live" : "Paused"}
        </button>
        <button className="btn" onClick={() => setExporting((v) => !v)} aria-expanded={exporting}>Export</button>
      </div>
      {exporting && <ExportLogs versions={versions} />}
      <div
        className="logs-box"
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {more && (
          <button className="btn ghost logs-earlier" onClick={() => void showEarlier()} disabled={earlier}>
            {earlier ? "Reading…" : lines.length ? "Show earlier" : "Look further back"}
          </button>
        )}
        {lines.length === 0 && <p className="jf-hint">Nothing logged that matches.</p>}
        {lines.map((l, i) => {
          const said = logBreak(lines[i - 1], l, day);
          return (
            <Fragment key={l.id}>
              {said && <div className="log-break">{said}</div>}
              <div className={`log-line is-${l.level}`}>
                <span className="log-time">{time(l.ts)}</span>
                <span className="log-level">{l.level}</span>
                <button className="log-comp" onClick={() => setComponent(l.component)} title={`Only ${l.component}`}>{l.component}</button>
                <span className="log-msg">{l.message}</span>
              </div>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

/** Which versions' logs to download: one comes as a text file, several as one zip with a file for each. */
export function ExportLogs({ versions }: { versions: LogVersion[] }) {
  const [ticked, setTicked] = useState<string[]>(() => versions.filter((v) => v.current).map((v) => v.version));
  const all = ticked.length === versions.length;
  const chosen = versions.filter((v) => ticked.includes(v.version));
  const flip = (v: string) => setTicked((now) => (now.includes(v) ? now.filter((x) => x !== v) : [...now, v]));
  if (!versions.length) return <div className="logs-export"><p className="jf-hint">No log is saved yet.</p></div>;
  return (
    <div className="logs-export" role="group" aria-label="Export logs">
      <div className="logs-export-list">
        {versions.map((v) => (
          <label key={v.version} className="page-check">
            <input type="checkbox" checked={ticked.includes(v.version)} onChange={() => flip(v.version)} />
            <b>{v.version}</b>
            <span className="jf-hint">{v.current ? "running, since " : ""}{moment(v.from)}{v.current ? "" : ` to ${moment(v.to)}`} · {logSize(v.bytes)}</span>
          </label>
        ))}
      </div>
      <div className="logs-export-acts">
        {versions.length > 1 && <button className="btn ghost" onClick={() => setTicked(all ? [] : versions.map((v) => v.version))}>{all ? "Untick all" : "Tick all"}</button>}
        {chosen.length > 0
          ? <a className="btn primary" href={exportUrl(chosen.map((v) => v.version), Intl.DateTimeFormat().resolvedOptions().timeZone)} download>{chosen.length === 1 ? "Download log" : `Download ${chosen.length} logs (.zip)`}</a>
          : <button className="btn primary" disabled>Download</button>}
      </div>
    </div>
  );
}
