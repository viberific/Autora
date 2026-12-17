import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { lineText, type Line, type Section, type Translation, type Value } from "../../lib/code/model";
import { ValueChip } from "./ValueChip";
import { hintsFor } from "../../lib/code/hints";
import { IconEdit, IconSparkle, IconX } from "../Icons";

export type Range = { from: number; to: number };

export interface EnglishActions {
  /** Light the code a line came from (null: nothing). */
  onHover: (r: Range | null) => void;
  /** Show that code: light it and bring it into view. */
  onPick: (r: Range) => void;
  onSet: (v: Value, input: string) => boolean;
  /** The person rewrote some English: the model rewrites that code. An error to show, or null when it was done. */
  onRewrite: (r: Range, before: string, after: string) => Promise<string | null>;
  /** A question about a part, answered in plain English, with a change when one was asked for. */
  onGuide: (r: Range, english: string, question: string) => Promise<{ answer: string; code: string | null }>;
  /** Put a change the guide offered into the code. An error to show, or null. */
  onApply: (r: Range, code: string) => string | null;
  /** The model's sentence on what a line does, when it has been asked before. */
  known: (r: Range) => string | null;
  /** Ask the model what a line does (kept, so it is asked once). */
  onExplain: (r: Range, english: string) => Promise<string>;
}

const sectionEnglish = (t: Translation, s: Section) =>
  s.lines.map((l) => `${"  ".repeat(l.depth)}${lineText(t, l.parts)}`).join("\n");

/**
 * The English side: each part of the file as a heading (the model's line on what it does, when there is one, else
 * the parser's name for it) over lines of plain English whose values can be changed in place. A line or a heading can
 * be rewritten in English, and the model rewrites the code to match; any part can be asked about.
 */
export const EnglishPane = memo(function EnglishPane({ t, notes, hashes, linked, find, actions }: {
  t: Translation;
  notes: Record<string, string>;
  /** Each section's fingerprint, to find its note. */
  hashes: Record<string, string>;
  /** The line the code's cursor is in. */
  linked: string | null;
  /** Words to find: only the parts that have them are shown, the lines that do are lit. */
  find: string;
  actions: EnglishActions;
}) {
  const host = useRef<HTMLDivElement>(null);
  const needle = find.trim().toLowerCase();

  /* The line whose meaning shows in the strip under the English: the one pointed at (after a moment, so moving across
     the English does not flicker it), or the one ✦ pinned there. */
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [pinId, setPinId] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const hoverNow = useRef<string | null>(null);
  hoverNow.current = hoverId;
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const onLine = useCallback((id: string | null, pin = false) => {
    if (pin) { setPinId((p) => (p === id ? null : id)); return; }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHoverId(id), id === null ? 400 : hoverNow.current ? 120 : 350);
  }, []);
  const meaningOf = (id: string | null) => {
    if (!id) return null;
    for (const s of t.sections) for (const l of s.lines) if (l.id === id) return l;
    return null;
  };
  const pinned = meaningOf(pinId);
  const meaning = pinned ?? meaningOf(hoverId);

  const shown = useMemo(() => {
    if (!needle) return t.sections.map((s) => ({ s, hits: null as Set<string> | null }));
    return t.sections.flatMap((s) => {
      const hits = new Set(s.lines.filter((l) => lineText(t, l.parts).toLowerCase().includes(needle)).map((l) => l.id));
      const head = `${s.title} ${notes[hashes[s.id]] ?? ""}`.toLowerCase().includes(needle);
      return hits.size || head ? [{ s, hits }] : [];
    });
  }, [t, needle, notes, hashes]);

  /* The line the code's cursor is in comes into view, without stealing the page's scroll when it already is. */
  useEffect(() => {
    if (!linked) return;
    host.current?.querySelector(`[data-line="${CSS.escape(linked)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [linked]);

  if (!t.sections.length) return <div className="cp-english" ref={host}><p className="cp-quiet">Empty file.</p></div>;
  return (
    <div className="cp-english-wrap">
      <div className="cp-english" ref={host} onMouseLeave={() => { actions.onHover(null); onLine(null); }}>
        {shown.map(({ s, hits }) => (
          <SectionView key={s.id} t={t} s={s} note={notes[hashes[s.id]] ?? null} linked={linked} hits={hits}
            meaning={meaning?.id ?? null} onLine={onLine} actions={actions} />
        ))}
        {needle && !shown.length && <p className="cp-quiet">Nothing here says “{find.trim()}”.</p>}
      </div>
      {meaning && (
        <Meaning key={`${meaning.id}:${pinned ? "pin" : "hover"}`} t={t} l={meaning} pinned={Boolean(pinned)} actions={actions} onClose={() => setPinId(null)} />
      )}
    </div>
  );
});

function SectionView({ t, s, note, linked, hits, meaning, onLine, actions }: {
  t: Translation; s: Section; note: string | null; linked: string | null; hits: Set<string> | null;
  meaning: string | null; onLine: (id: string | null, pin?: boolean) => void; actions: EnglishActions;
}) {
  const [mode, setMode] = useState<"read" | "rewrite" | "ask">("read");
  const range = { from: s.from, to: s.to };
  return (
    <section className={`cp-sec kind-${s.kind}`} data-sec={s.id}>
      <header className="cp-sec-head" onMouseEnter={() => actions.onHover(range)} onClick={() => actions.onPick(range)}>
        <span className="cp-sec-dot" aria-hidden="true" />
        <div className="cp-sec-titles">
          <h3 className="cp-sec-title">{note ?? s.title}</h3>
          {note && <span className="cp-sec-sub">{s.title}</span>}
        </div>
        <span className="cp-sec-acts" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="btn icon ghost" title="Ask about this part" aria-label="Ask about this part"
            aria-pressed={mode === "ask"} onClick={() => setMode(mode === "ask" ? "read" : "ask")}>
            <IconSparkle size={13} />
          </button>
          <button type="button" className="btn icon ghost" title="Say what this whole part should do instead" aria-label="Rewrite this part in English"
            aria-pressed={mode === "rewrite"} onClick={() => setMode(mode === "rewrite" ? "read" : "rewrite")}>
            <IconEdit size={13} />
          </button>
        </span>
      </header>
      {mode === "ask" && <Guide range={range} english={sectionEnglish(t, s)} actions={actions} onClose={() => setMode("read")} />}
      {mode === "rewrite" ? (
        <Rewrite range={range} before={sectionEnglish(t, s)} actions={actions} onDone={() => setMode("read")} />
      ) : (
        <div className="cp-lines">
          {s.lines.map((l) => (
            <LineView key={l.id} t={t} l={l} linked={linked === l.id} hit={hits?.has(l.id) ?? false} explained={meaning === l.id} onLine={onLine} actions={actions} />
          ))}
        </div>
      )}
    </section>
  );
}

function LineView({ t, l, linked, hit, explained, onLine, actions }: {
  t: Translation; l: Line; linked: boolean; hit: boolean; explained: boolean;
  onLine: (id: string | null, pin?: boolean) => void; actions: EnglishActions;
}) {
  const [editing, setEditing] = useState(false);
  const range = { from: l.from, to: l.to };
  if (editing) {
    return (
      <div className="cp-line is-editing" style={{ "--depth": l.depth } as React.CSSProperties}>
        <Rewrite range={range} before={lineText(t, l.parts)} actions={actions} onDone={() => setEditing(false)} />
      </div>
    );
  }
  return (
    <div
      className={`cp-line kind-${l.kind ?? "say"}${linked ? " is-linked" : ""}${hit ? " is-hit" : ""}${explained ? " is-explained" : ""}`}
      data-line={l.id}
      style={{ "--depth": l.depth } as React.CSSProperties}
      onMouseEnter={() => { actions.onHover(range); onLine(l.id); }}
      onClick={(e) => { if (!(e.target as HTMLElement).closest(".cp-val, .cp-val-text-input, button, select, input")) actions.onPick(range); }}
    >
      <span className="cp-line-words">
        {l.parts.map((p, i) => {
          if (typeof p === "string") return <span key={i}>{p}</span>;
          if ("v" in p) {
            const v = t.values[p.v];
            return v ? <ValueChip key={p.v} v={v} onSet={actions.onSet} /> : null;
          }
          return <code key={i} className="cp-bit" title="This bit has no plainer reading">{p.code}</code>;
        })}
      </span>
      <button type="button" className="btn icon ghost cp-line-explain" title="What does this do?" aria-label="Explain this line"
        onClick={(e) => { e.stopPropagation(); onLine(l.id, true); }}>
        <IconSparkle size={12} />
      </button>
      {l.kind !== "note" && (
        <button type="button" className="btn icon ghost cp-line-edit" title="Say what this line should do instead" aria-label="Rewrite this line in English"
          onClick={(e) => { e.stopPropagation(); setEditing(true); }}>
          <IconEdit size={12} />
        </button>
      )}
    </div>
  );
}

/**
 * What a line means, in a strip of its own under the English (never over it): the line, the ideas in its words and
 * what each value controls, at once; pinned with ✦, the model's sentence on it too.
 */
function Meaning({ t, l, pinned, actions, onClose }: { t: Translation; l: Line; pinned: boolean; actions: EnglishActions; onClose: () => void }) {
  const range = { from: l.from, to: l.to };
  const hints = useMemo(() => hintsFor(t, l), [t, l]);
  const english = lineText(t, l.parts);
  const [said, setSaid] = useState<string | null>(() => actions.known(range));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (!pinned || said || asked.current) return;
    asked.current = true;
    setBusy(true);
    actions.onExplain(range, english).then(setSaid, (err: Error) => setError(err.message)).finally(() => setBusy(false));
    // Asked once, when ✦ pins the line here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinned]);
  if (!pinned && !said && !hints.length) return null;
  return (
    <aside className={`cp-meaning${pinned ? " is-pinned" : ""}`} aria-live="polite" aria-label="What this line means">
      <div className="cp-meaning-head">
        <span className="cp-meaning-line">{english.replace(/\[([^\]]*)\]/g, "$1").replace(/`/g, "").replace(/\s+/g, " ").trim()}</span>
        {pinned && <button type="button" className="btn icon ghost" aria-label="Close" onClick={onClose}><IconX size={11} /></button>}
      </div>
      {said && <p className="cp-meaning-said"><IconSparkle size={12} /> <span>{said}</span></p>}
      {busy && <p className="cp-meaning-said is-busy"><IconSparkle size={12} /> <span>Working out what it does…</span></p>}
      {error && <p className="cp-meaning-error">{error}</p>}
      {hints.length > 0 && (
        <dl className="cp-meaning-list">
          {hints.map((h) => (
            <div key={h.term} className="cp-meaning-row"><dt>{h.term}</dt><dd>{h.text}</dd></div>
          ))}
        </dl>
      )}
    </aside>
  );
}

/** English the person rewrites; the model rewrites the code under it to match. */
function Rewrite({ range, before, actions, onDone }: { range: Range; before: string; actions: EnglishActions; onDone: () => void }) {
  const [text, setText] = useState(before);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [text]);
  useEffect(() => { box.current?.focus(); box.current?.select(); }, []);

  const go = async () => {
    if (busy || text.trim() === before.trim()) { if (!busy) onDone(); return; }
    setBusy(true);
    setError(null);
    const err = await actions.onRewrite(range, before, text);
    setBusy(false);
    if (err) setError(err);
    else onDone();
  };
  return (
    <div className={`cp-rewrite${busy ? " is-busy" : ""}`}>
      <textarea
        ref={box}
        className="cp-rewrite-box"
        value={text}
        disabled={busy}
        aria-label="What it should do"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); onDone(); }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey || (!e.shiftKey && !before.includes("\n")))) { e.preventDefault(); void go(); }
        }}
      />
      <div className="cp-rewrite-row">
        {error && <span className="cp-rewrite-error">{error}</span>}
        <span className="cp-rewrite-hint">{busy ? "Rewriting the code…" : "Change the words; the code is rewritten to match."}</span>
        <button type="button" className="btn ghost" disabled={busy} onClick={onDone}>Cancel</button>
        <button type="button" className="btn primary" disabled={busy || !text.trim()} onClick={() => void go()}>Rewrite</button>
      </div>
    </div>
  );
}

/** Ask about a part: an answer in plain English, and a change to look at and take when one was asked for. */
function Guide({ range, english, actions, onClose }: { range: Range; english: string; actions: EnglishActions; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState<{ answer: string; code: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);

  const ask = async () => {
    if (!q.trim() || busy) return;
    setBusy(true);
    setError(null);
    setGot(null);
    setApplied(false);
    try { setGot(await actions.onGuide(range, english, q)); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  return (
    <div className="cp-guide">
      <div className="cp-guide-row">
        <input
          className="cp-guide-q"
          autoFocus
          value={q}
          placeholder="Ask about this part, or how to change it"
          aria-label="Ask about this part"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void ask(); if (e.key === "Escape") onClose(); }}
        />
        <button type="button" className="btn primary" disabled={busy || !q.trim()} onClick={() => void ask()}>{busy ? "Thinking…" : "Ask"}</button>
        <button type="button" className="btn icon ghost" aria-label="Close" onClick={onClose}><IconX size={12} /></button>
      </div>
      {error && <p className="cp-guide-error">{error}</p>}
      {got && (
        <div className="cp-guide-answer">
          <p>{got.answer}</p>
          {got.code !== null && !applied && (
            <div className="cp-guide-change">
              <details>
                <summary>See the change</summary>
                <pre className="cp-guide-code">{got.code}</pre>
              </details>
              <button type="button" className="btn primary" onClick={() => {
                const err = actions.onApply(range, got.code ?? "");
                if (err) setError(err); else setApplied(true);
              }}>Make this change</button>
            </div>
          )}
          {applied && <p className="cp-quiet">Changed. Undo with Ctrl+Z in the code.</p>}
        </div>
      )}
    </div>
  );
}
