import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { clamp, roundTo } from "../../lib/num";
import { useScrub } from "../../lib/useScrub";
import { MenuGraph, type GraphControl } from "./MenuGraph";
import { Typefaces } from "./Typefaces";

/**
 * A frame's settings, drawn inside the shared menu (docs/PANACEA-SPEC.md S-M3, S-P6): the frame says what its controls are
 * as data (autora-3d/src/autora/piece.ts, `Control`), and this draws them with Autora's own atoms (the `.pa-*` classes the
 * Panacea panels use), live. Each change goes back through `set(id, value)`; nothing here knows what the values mean.
 * Written for any frame that describes its settings this way (3D, Video's titles, Images' tools).
 */
export type MenuControl =
  | { kind: "slider"; id: string; label: string; value: number; min: number; max: number; step: number; unit?: string; percent?: boolean;
      /** Small values get most of the travel: a size that goes from 1 to 2,500. */ log?: boolean }
  | { kind: "number"; id: string; label: string; value: number; min?: number; max?: number; unit?: string }
  | { kind: "choice"; id: string; label: string; value: string; options: { value: string; label: string; hint?: string }[] }
  | { kind: "swatches"; id: string; label: string; value: string; options: { value: string; name: string }[] }
  | { kind: "colour"; id: string; label: string; value: string }
  | { kind: "toggle"; id: string; label: string; value: boolean; hint?: string }
  | { kind: "button"; id: string; label: string; danger?: boolean; hint?: string }
  | { kind: "text"; id: string; label: string; value: string }
  | { kind: "typeface"; id: string; label: string; value: string }
  | { kind: "file"; id: string; label: string; accept: string }
  | { kind: "list"; id: string; label: string; items: MenuListItem[] }
  | GraphControl
  | { kind: "note"; text: string }
  | { kind: "heading"; text: string };
export interface MenuListItem { value: string; label: string; detail?: string; thumb?: string;
  /** A run of colours drawn before the name: a gradient. */ colours?: string[];
  on?: boolean; depth?: number; actions?: { id: string; label: string; on?: boolean; danger?: boolean }[] }

const KINDS = new Set(["slider", "number", "choice", "swatches", "colour", "toggle", "button", "text", "typeface", "file", "list", "graph", "note", "heading"]);
/** What a frame sent, kept only where it has the shape this draws (a frame's message is data from another document). */
export function menuControls(raw: unknown): MenuControl[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((c): c is MenuControl => !!c && typeof c === "object" && KINDS.has(String((c as { kind?: unknown }).kind))).slice(0, 80);
}

const decimals = (step: number) => (step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step))));
const shown = (c: Extract<MenuControl, { kind: "slider" }>, v: number) => (c.percent ? `${Math.round(v * 100)}%` : `${v.toFixed(decimals(c.step))}${c.unit ? ` ${c.unit}` : ""}`);
/** Only a colour a picker can hold, so a frame's odd value never reaches an input. */
const hex = (v: string) => (/^#[0-9a-f]{6}$/i.test(v) ? v : "#888888");
/** A thumbnail only as a picture's own data, never an address another site serves. */
const picture = (v: string | undefined) => (v && /^data:image\/(png|jpeg|webp);base64,/.test(v) ? v : undefined);

function Slider({ c, set }: { c: Extract<MenuControl, { kind: "slider" }>; set: (v: number) => void }) {
  // Shown at once while dragging, sent as it goes: the frame's answer (a menu-update) catches up behind it.
  const [value, setValue] = useState(c.value);
  const dragging = useRef(false);
  useEffect(() => { if (!dragging.current) setValue(c.value); }, [c.value]);
  const lo = c.min, hi = Math.max(c.max, c.min + c.step);
  // Where a value is along the track, and back.
  const log = !!c.log && hi > lo, up1 = 1 - lo;
  const along = (v: number) => clamp(log ? Math.log(v + up1) / Math.log(hi + up1) : (v - lo) / (hi - lo || 1), 0, 1);
  const from = (f: number) => (log ? Math.exp(f * Math.log(hi + up1)) - up1 : lo + f * (hi - lo));
  const put = (v: number) => { const next = clamp(roundTo(v, c.step), lo, hi); setValue(next); set(next); };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    dragging.current = true;
    const at = (x: number) => { const r = el.getBoundingClientRect(); put(from(clamp((x - r.left) / (r.width || 1), 0, 1))); };
    at(e.clientX);
    const move = (ev: PointerEvent) => at(ev.clientX);
    const up = () => { dragging.current = false; el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const key = (e: ReactKeyboardEvent) => {
    const big = e.shiftKey ? 10 : 1;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); put(value + c.step * big); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); put(value - c.step * big); }
    else if (e.key === "Home") { e.preventDefault(); put(lo); }
    else if (e.key === "End") { e.preventDefault(); put(hi); }
  };
  return (
    <div className="pa-field pa-slider" data-control={c.id}>
      <div className="pa-row-between"><span className="pa-cap">{c.label}</span><span className="pa-val">{shown(c, value)}</span></div>
      <div className="pa-track" role="slider" tabIndex={0} aria-label={c.label} aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={value} aria-valuetext={shown(c, value)}
        onPointerDown={down} onKeyDown={key} style={{ ["--f" as string]: along(value) }}>
        <i className="pa-fill" /><b className="pa-thumb" />
      </div>
    </div>
  );
}

function NumberField({ c, set }: { c: Extract<MenuControl, { kind: "number" }>; set: (v: number) => void }) {
  const [text, setText] = useState(String(c.value));
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setText(String(c.value)); }, [c.value]);
  const commit = () => {
    const n = Number(text);
    if (!Number.isFinite(n)) { setText(String(c.value)); return; }
    const v = clamp(n, c.min ?? -Infinity, c.max ?? Infinity);
    if (v !== c.value) set(v);
  };
  const field = useScrub({ now: () => (text.trim() && Number.isFinite(Number(text)) ? Number(text) : null), min: c.min, max: c.max, show: (v) => { typing.current = true; setText(String(v)); }, give: set, done: () => { typing.current = false; } });
  return (
    <label className="pa-field pa-stepper" data-control={c.id}>
      <span className="pa-cap">{c.label}{c.unit ? ` (${c.unit})` : ""}</span>
      <input ref={field} className="pa-input pa-menu-num" inputMode="decimal" value={text} aria-label={c.label}
        onFocus={() => { typing.current = true; }}
        onBlur={() => { typing.current = false; commit(); }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
    </label>
  );
}

function TextField({ c, set }: { c: Extract<MenuControl, { kind: "text" }>; set: (v: string) => void }) {
  const [text, setText] = useState(c.value);
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setText(c.value); }, [c.value]);
  const commit = () => { if (text.trim() && text !== c.value) set(text); };
  return (
    <label className="pa-field" data-control={c.id}>
      <span className="pa-cap">{c.label}</span>
      <input className="pa-input" value={text} aria-label={c.label} maxLength={80}
        onFocus={() => { typing.current = true; }}
        onBlur={() => { typing.current = false; commit(); }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
    </label>
  );
}

function Colour({ c, set }: { c: Extract<MenuControl, { kind: "colour" }>; set: (v: string) => void }) {
  const value = hex(c.value);
  return (
    <div className="pa-field pa-color" data-control={c.id}>
      <span className="pa-cap">{c.label}</span>
      <span className="pa-color-row">
        <label className="pa-color-chip" style={{ background: value }}><input type="color" value={value} aria-label={c.label} onChange={(e) => set(e.target.value)} /></label>
        <span className="pa-val">{value}</span>
      </span>
    </div>
  );
}

/** A file the person picks: its bytes go to the frame, which decides what they are (a picture, here). */
function FilePick({ c, set }: { c: Extract<MenuControl, { kind: "file" }>; set: (v: Uint8Array) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="pa-field" data-control={c.id}>
      <button type="button" className="pa-btn pa-menu-btn" onClick={() => input.current?.click()}>{c.label}</button>
      <input ref={input} type="file" accept={c.accept} hidden onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f && f.size <= 16 * 1024 * 1024) void f.arrayBuffer().then((b) => set(new Uint8Array(b)));
      }} />
    </div>
  );
}

function List({ c, set }: { c: Extract<MenuControl, { kind: "list" }>; set: (v: { value: string; action?: string; extend?: boolean }) => void }) {
  return (
    <div className="pa-field pa-menu-list" data-control={c.id}>
      <span className="pa-cap">{c.label}</span>
      <ul role="listbox" aria-label={c.label} aria-multiselectable="true">
        {c.items.slice(0, 200).map((it) => (
          <li key={it.value} className={it.on ? "is-on" : undefined} style={it.depth ? { paddingLeft: 4 + it.depth * 10 } : undefined}>
            <button type="button" role="option" aria-selected={!!it.on} title="Shift adds to what is picked"
              onClick={(e) => set({ value: it.value, extend: e.shiftKey || e.ctrlKey || e.metaKey })}>
              {picture(it.thumb) && <img src={picture(it.thumb)} alt="" />}
              {it.colours && it.colours.length > 1 && <i aria-hidden="true" style={{ backgroundImage: `linear-gradient(90deg, ${it.colours.map(hex).join(", ")})` }} />}
              <span>{it.label}</span>{it.detail && <small>{it.detail}</small>}
            </button>
            {it.actions?.map((a) => (
              <button key={a.id} type="button" className={`pa-menu-list-act${a.danger ? " is-danger" : ""}${a.on ? " is-on" : ""}`} aria-pressed={a.on}
                onClick={() => set({ value: it.value, action: a.id })}>{a.label}</button>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MenuControls({ controls, set }: { controls: MenuControl[]; set: (id: string, value: unknown) => void }) {
  return (
    <div className="pa-stack pa-menu-controls">
      {controls.map((c, i) => {
        switch (c.kind) {
          case "heading": return <h6 key={`h${i}`} className="pa-group-title">{c.text}</h6>;
          case "note": return <p key={`n${i}`} className="pa-note">{c.text}</p>;
          case "slider": return <Slider key={c.id} c={c} set={(v) => set(c.id, v)} />;
          case "number": return <NumberField key={c.id} c={c} set={(v) => set(c.id, v)} />;
          case "text": return <TextField key={c.id} c={c} set={(v) => set(c.id, v)} />;
          case "typeface": return <Typefaces key={c.id} label={c.label} value={c.value} set={(v) => set(c.id, v)} />;
          case "colour": return <Colour key={c.id} c={c} set={(v) => set(c.id, v)} />;
          case "file": return <FilePick key={c.id} c={c} set={(v) => set(c.id, v)} />;
          case "list": return <List key={c.id} c={c} set={(v) => set(c.id, v)} />;
          case "graph": return <MenuGraph key={c.id} c={c} />;
          case "toggle": return (
            <div key={c.id} className="pa-field pa-toggle-row" data-control={c.id} title={c.hint}>
              <span className="pa-cap">{c.label}</span>
              <button type="button" role="switch" aria-checked={c.value} aria-label={c.label} className={`pa-switch${c.value ? " is-on" : ""}`} onClick={() => set(c.id, !c.value)}><i /></button>
            </div>
          );
          case "button": return (
            <button key={c.id} type="button" data-control={c.id} title={c.hint} className={`pa-btn pa-menu-btn${c.danger ? " is-danger" : ""}`} onClick={() => set(c.id, true)}>{c.label}</button>
          );
          case "choice": return (
            <div key={c.id} className="pa-field" data-control={c.id}>
              <span className="pa-cap">{c.label}</span>
              <div className="pa-chips" role="radiogroup" aria-label={c.label}>
                {c.options.map((o) => (
                  <button key={o.value} type="button" role="radio" aria-checked={c.value === o.value} title={o.hint} className={c.value === o.value ? "is-on" : undefined} onClick={() => set(c.id, o.value)}>{o.label}</button>
                ))}
              </div>
            </div>
          );
          case "swatches": return (
            <div key={c.id} className="pa-field" data-control={c.id}>
              <span className="pa-cap">{c.label}</span>
              <div className="pa-swatches pa-menu-swatches" role="radiogroup" aria-label={c.label}>
                {c.options.map((o) => (
                  <button key={o.value} type="button" role="radio" aria-checked={c.value.toLowerCase() === o.value.toLowerCase()} aria-label={o.name} title={o.name}
                    className={`pa-swatch${c.value.toLowerCase() === o.value.toLowerCase() ? " is-on" : ""}`} onClick={() => set(c.id, o.value)}>
                    <i style={{ background: hex(o.value) }} />
                  </button>
                ))}
              </div>
            </div>
          );
          default: return null;
        }
      })}
    </div>
  );
}
