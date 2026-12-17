import { useEffect, useRef, useState } from "react";
import { colourHex, shownValue, type Value } from "../../lib/code/model";

/**
 * A value in the English: a number, colour, word, switch or choice that is really in the code. Changing it changes
 * exactly those characters (setValue), live, as the person types or drags; the code pane and the app follow.
 *
 * A number can be dragged sideways to change it (the way a design tool does), typed, or stepped with the arrow keys
 * (Shift for ten steps). A colour opens the system's picker. A switch flips on a click. A secret stays hidden until
 * asked for.
 */
export function ValueChip({ v, onSet }: {
  v: Value;
  /** Write a new value; false when it cannot be written (not a number, the code moved under it). */
  onSet: (v: Value, input: string) => boolean;
}) {
  const title = v.label ? `${v.label[0].toUpperCase()}${v.label.slice(1)}` : undefined;
  switch (v.kind) {
    case "number": return <NumberChip v={v} onSet={onSet} title={title} />;
    case "colour": return <ColourChip v={v} onSet={onSet} title={title} />;
    case "bool": return <BoolChip v={v} onSet={onSet} title={title} />;
    case "choice": return <ChoiceChip v={v} onSet={onSet} title={title} />;
    default: return <TextChip v={v} onSet={onSet} title={title} />;
  }
}

type ChipProps = { v: Value; onSet: (v: Value, input: string) => boolean; title?: string };

/** How much one step is: a tenth for "0.3", one for "16", a hundredth for "1.25". */
function stepOf(raw: string): number {
  const d = /\.(\d+)/.exec(raw)?.[1].length ?? 0;
  return d ? 10 ** -Math.min(d, 3) : 1;
}
const round = (n: number, step: number) => Number((Math.round(n / step) * step).toFixed(Math.max(0, -Math.floor(Math.log10(step)))));

function NumberChip({ v, onSet, title }: ChipProps) {
  const [typing, setTyping] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const drag = useRef<{ x: number; start: number; moved: boolean; id: number } | null>(null);
  const latest = useRef(v);
  latest.current = v;
  const step = stepOf(v.raw);

  const set = (n: number) => onSet(latest.current, String(round(n, step)));

  if (typing !== null) {
    return (
      <span className={`cp-val is-number is-typing${bad ? " is-bad" : ""}`} title={title}>
        <input
          className="cp-val-input"
          autoFocus
          inputMode="decimal"
          value={typing}
          size={Math.max(2, typing.length)}
          aria-label={title}
          onChange={(e) => { setTyping(e.target.value); setBad(!onSet(latest.current, e.target.value)); }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); setTyping(null); setBad(false); return; }
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const n = Number(latest.current.raw) + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
              if (set(n)) setTyping(String(round(n, step)));
            }
          }}
          onBlur={() => { setTyping(null); setBad(false); }}
        />
      </span>
    );
  }
  return (
    <button
      type="button"
      className="cp-val is-number"
      title={title ? `${title}: drag sideways or click to type` : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const start = Number(v.raw);
        if (!Number.isFinite(start)) return;
        drag.current = { x: e.clientX, start, moved: false, id: e.pointerId };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x;
        if (!d.moved && Math.abs(dx) < 4) return;
        d.moved = true;
        set(d.start + Math.round(dx / 4) * step * (e.shiftKey ? 10 : 1));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved && d.id === e.pointerId) setTyping(latest.current.raw);
      }}
      onPointerCancel={() => { drag.current = null; }}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowRight") { e.preventDefault(); set(Number(v.raw) + step * (e.shiftKey ? 10 : 1)); }
        if (e.key === "ArrowDown" || e.key === "ArrowLeft") { e.preventDefault(); set(Number(v.raw) - step * (e.shiftKey ? 10 : 1)); }
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTyping(v.raw); }
      }}
    >
      <span className="cp-val-num">{v.raw}</span>
    </button>
  );
}

function ColourChip({ v, onSet, title }: ChipProps) {
  const picker = useRef<HTMLInputElement>(null);
  const c = colourHex(v.raw);
  return (
    <span className="cp-val is-colour" title={title}>
      <button type="button" className="cp-swatch-btn" aria-label={title ? `Change the ${v.label}` : "Change the colour"} onClick={() => picker.current?.click()}>
        {/* Drawn from the parsed colour, never the raw text: the code is not trusted to put anything else in a style. */}
        <span className="cp-swatch" style={{ background: c?.hex ?? "transparent", opacity: c ? Math.max(0.2, c.alpha) : 1 }} />
        <span className="cp-val-text">{v.raw}</span>
      </button>
      <input
        ref={picker}
        className="cp-colour-input"
        type="color"
        tabIndex={-1}
        aria-hidden="true"
        value={c?.hex ?? "#000000"}
        onChange={(e) => { onSet(v, e.target.value); }}
      />
    </span>
  );
}

function BoolChip({ v, onSet, title }: ChipProps) {
  const [t] = v.bools ?? ["true", "false"];
  const on = v.raw === t || /^(true|yes|on|1)$/i.test(v.raw);
  return (
    <button type="button" role="switch" aria-checked={on} className={`cp-val is-bool${on ? " is-on" : ""}`} title={title} onClick={() => onSet(v, on ? "false" : "true")}>
      <span className="cp-switch" aria-hidden="true" />
      {on ? "yes" : "no"}
    </button>
  );
}

function ChoiceChip({ v, onSet, title }: ChipProps) {
  const choices = v.choices ?? [];
  const known = choices.some((c) => c.value === v.raw);
  return (
    <span className="cp-val is-choice" title={title}>
      <select aria-label={title} value={v.raw} onChange={(e) => onSet(v, e.target.value)}>
        {!known && <option value={v.raw}>{v.raw}</option>}
        {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
    </span>
  );
}

function TextChip({ v, onSet, title }: ChipProps) {
  const shown = shownValue(v);
  const [typing, setTyping] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(v);
  latest.current = v;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [typing]);

  if (typing !== null) {
    return (
      <textarea
        ref={box}
        className="cp-val-text-input"
        autoFocus
        rows={1}
        value={typing}
        aria-label={title}
        spellCheck
        onChange={(e) => { setTyping(e.target.value); onSet(latest.current, e.target.value); }}
        onKeyDown={(e) => { if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey && !shown.includes("\n"))) { e.preventDefault(); setTyping(null); } }}
        onBlur={() => setTyping(null)}
      />
    );
  }
  if (v.secret && !reveal) {
    return (
      <button type="button" className="cp-val is-text is-secret" title="Hidden because it looks like a password or key. Click to show it." onClick={() => setReveal(true)}>
        ••••••••
      </button>
    );
  }
  return (
    <button type="button" className={`cp-val is-text${shown ? "" : " is-empty"}`} title={title} onClick={() => setTyping(shown)}>
      {shown || "nothing"}
    </button>
  );
}
