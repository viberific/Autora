import { useState } from "react";

/** A line over time in a frame's settings: what one thing reads, as a try goes on (3D's Try it). One line, so its name is its heading. */
export interface GraphControl { kind: "graph"; id: string; label: string; unit: string; points: [number, number][] }

/** With its unit: a degree sign stands against its figure. */
const withUnit = (text: string, unit: string) => `${text}${unit === "°" ? "" : " "}${unit}`;
const WIDE = 240, HIGH = 72, EDGE = 4;
const plain = (v: number) => {
  const size = Math.abs(v), r = size >= 100 ? Math.round(v) : Number(v.toPrecision(3));
  return (Math.abs(r) < 1e-6 ? 0 : r).toLocaleString();
};

export function MenuGraph({ c }: { c: GraphControl }) {
  const [over, setOver] = useState<number | null>(null);
  const points = (Array.isArray(c.points) ? c.points : []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).slice(-800);
  const last = points[points.length - 1];
  const values = points.map((p) => p[1]);
  const [least, most] = [Math.min(...values), Math.max(...values)];
  // What hardly changes is drawn as a level line, not as its own noise blown up.
  const room = Math.max(most - least, Math.abs(most) * 0.02, 1e-6);
  const mid = (most + least) / 2;
  const from = points[0]?.[0] ?? 0, long = Math.max(0.5, (last?.[0] ?? 0) - from);
  const x = (t: number) => ((t - from) / long) * WIDE;
  const y = (v: number) => HIGH / 2 - ((v - mid) / room) * (HIGH - 2 * EDGE);
  const at = over === null ? null : points.reduce<[number, number] | null>((best, p) => (!best || Math.abs(x(p[0]) - over) < Math.abs(x(best[0]) - over) ? p : best), null);
  const shown = at ?? last;
  const zero = y(0);
  const says = shown ? withUnit(plain(shown[1]), c.unit) : "";
  return (
    <figure className="pa-field pa-menu-graph" data-control={c.id}>
      <figcaption className="pa-row-between"><span className="pa-cap">{c.label}</span>
        <span className="pa-val">{says}{at && last && <small> {(last[0] - at[0]).toFixed(1)} s ago</small>}</span></figcaption>
      {points.length > 1 ? (
        <>
          <svg viewBox={`0 0 ${WIDE} ${HIGH}`} preserveAspectRatio="none" role="img" aria-label={`${c.label} over ${long.toFixed(0)} s: now ${says}, between ${plain(least)} and ${withUnit(plain(most), c.unit)}`}
            onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setOver(((e.clientX - r.left) / (r.width || 1)) * WIDE); }} onPointerLeave={() => setOver(null)}>
            {zero > 0 && zero < HIGH && <path className="is-zero" d={`M0 ${zero}H${WIDE}`} />}
            <path className="is-line" d={`M${points.map((p) => `${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join("L")}`} />
            {at && <path className="is-at" d={`M${x(at[0])} 0V${HIGH}`} />}
          </svg>
          <span className="pa-row-between pa-note"><span>{plain(least)} to {withUnit(plain(most), c.unit)}</span><span>last {long.toFixed(long < 10 ? 1 : 0)} s</span></span>
        </>
      ) : <p className="pa-note">Nothing has moved yet.</p>}
    </figure>
  );
}
