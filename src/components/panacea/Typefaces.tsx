import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { IconChevron, IconSearch } from "../Icons";

/**
 * A typeface, chosen in a piece's menu (docs/PANACEA-SPEC.md S-M3): the one in use, drawn in itself; pressed, every one there is,
 * each drawn in itself, with a box to find one by name. The names and their pictures are Video's (opencut-editor's font atlas: one
 * file of places, and sheets of names); the faces themselves are fetched by the editor that draws the words (server/fonts.ts).
 * Picking one leaves the list open, so a few can be tried on the words while looking at them.
 */
const AT = "/opencut-editor/fonts/";
const ROW = 32, SHOWN = 7, SCALE = 0.72;
/** Good ones to start from, before the alphabet. */
const FIRST = ["Inter", "Montserrat", "Oswald", "Bebas Neue", "Playfair Display", "Lora", "Abril Fatface", "Roboto Slab", "Caveat", "Pacifico", "Great Vibes", "Space Mono"];

interface Place { x: number; y: number; w: number; ch: number }
let atlas: Promise<Record<string, Place>> | null = null;
const loadAtlas = () => (atlas ??= fetch(`${AT}font-atlas.json`).then((r) => (r.ok ? r.json() as Promise<{ fonts: Record<string, Place> }> : { fonts: {} })).then((j) => j.fonts ?? {})
  .catch(() => { atlas = null; return {}; }));

function Name({ name, at }: { name: string; at?: Place }) {
  if (!at) return <span className="pa-face-name">{name}</span>;
  const sheet = `url(${AT}font-chunk-${Number(at.ch)}.avif)`, place = `-${Number(at.x)}px -${Number(at.y)}px`;
  const style: CSSProperties = { width: Number(at.w), transform: `scale(${SCALE})`, maskImage: sheet, WebkitMaskImage: sheet, maskPosition: place, WebkitMaskPosition: place };
  return <i className="pa-face-picture" style={style} aria-hidden="true" />;
}

export function Typefaces({ label, value, set }: { label: string; value: string; set: (family: string) => void }) {
  const [open, setOpen] = useState(false);
  const [places, setPlaces] = useState<Record<string, Place>>({});
  const [find, setFind] = useState("");
  const [top, setTop] = useState(0);
  const [at, setAt] = useState(-1);
  /** The one picked, until the words have it: it may be on its way here. */
  const [coming, setComing] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { let here = true; void loadAtlas().then((f) => { if (here) setPlaces(f); }); return () => { here = false; }; }, []);
  useEffect(() => {
    if (!coming) return;
    if (coming === value) { setComing(null); return; }
    const t = window.setTimeout(() => setComing(null), 12_000);
    return () => window.clearTimeout(t);
  }, [coming, value]);
  const names = useMemo(() => {
    const all = Object.keys(places), words = find.trim().toLowerCase();
    if (words) return all.filter((n) => n.toLowerCase().includes(words)).sort((a, b) => Number(b.toLowerCase().startsWith(words)) - Number(a.toLowerCase().startsWith(words)));
    const first = [...(value in places ? [] : [value]), ...FIRST.filter((n) => n in places)];
    return [...first, ...all.filter((n) => !first.includes(n))];
  }, [places, find, value]);
  const go = (i: number) => {
    const next = Math.max(0, Math.min(i, names.length - 1)), el = list.current;
    setAt(next);
    if (el && (next * ROW < el.scrollTop || (next + 1) * ROW > el.scrollTop + SHOWN * ROW)) el.scrollTop = Math.max(0, (next - SHOWN + 2) * ROW);
  };
  const pick = (name: string) => { if (name === value) return; setComing(name); set(name); };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); go(at + (e.key === "ArrowDown" ? 1 : -1)); }
    else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); const n = names[Math.max(0, at)]; if (n) pick(n); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  };
  const from = Math.max(0, Math.floor(top / ROW) - 2);
  return (
    <div className="pa-field pa-face" data-control="typeface">
      <span className="pa-cap">{label}</span>
      <button type="button" className="pa-btn pa-menu-btn pa-face-now" aria-expanded={open} aria-label={`${label}: ${value}`} title={value} onClick={() => { setOpen(!open); setFind(""); setAt(-1); setTop(0); }}>
        <Name name={value} at={places[value]} /><IconChevron size={14} />
      </button>
      {open && (
        <div className="pa-face-all">
          <label className="pa-face-find"><IconSearch size={14} />
            <input className="pa-input" autoFocus value={find} placeholder="Find a typeface" aria-label="Find a typeface" onKeyDown={keys}
              onChange={(e) => { setFind(e.target.value); setAt(-1); setTop(0); if (list.current) list.current.scrollTop = 0; }} />
          </label>
          <div ref={list} className="pa-face-list" role="listbox" aria-label={label} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
            {names.length === 0 && <p className="pa-note">{Object.keys(places).length ? "None by that name." : "The typefaces are not here."}</p>}
            <div style={{ height: names.length * ROW }}>
              {names.slice(from, from + SHOWN + 5).map((n, i) => (
                <button key={n} type="button" role="option" tabIndex={-1} aria-selected={n === value} aria-label={n} title={n} aria-busy={n === coming || undefined}
                  className={`${n === value ? "is-on" : ""}${from + i === at ? " is-at" : ""}`.trim() || undefined} style={{ top: (from + i) * ROW }} onClick={() => pick(n)}>
                  <Name name={n} at={places[n]} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
