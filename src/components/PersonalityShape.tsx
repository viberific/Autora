import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { TRAITS, type Agent, type TraitName } from "../lib/organization";
import { asPoints, corner, shapeCorners, valueAt } from "../lib/personalityshape";

const SIZE = 220;
const MID = SIZE / 2;
/** Room either side for the labels at the left and right corners, which would otherwise be cut off. */
const PAD = 34;
const RADIUS = 62;
const KEYS = TRAITS.map((t) => t.key);
/** A trait is never quite none or quite all (server/agentcharacter.ts). */
const LOW = 8;
const HIGH = 94;
const KEY_STEP = 4;
const keep = (n: number) => Math.max(LOW, Math.min(HIGH, Math.round(n)));

/**
 * An agent's personality as a five-point shape: it begins as the same rounded
 * default for every agent and stretches toward the points it grows into as it
 * talks in Threads. Given `onChange`, any point can be selected and pulled out or
 * in (dragged, or with the arrow keys); the agent grows on from where it is left.
 */
export function PersonalityShape({
  traits, name, onChange,
}: { traits: Agent["traits"]; name: string; onChange?: (key: TraitName, value: number) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [picked, setPicked] = useState<TraitName | null>(null);
  const [drag, setDrag] = useState<{ key: TraitName; value: number } | null>(null);
  const shown = drag ? { ...traits, [drag.key]: drag.value } : traits;
  const ring = (share: number) => asPoints(KEYS.map((_, i) => corner(i, KEYS.length, RADIUS * share, MID, MID)));
  const mine = shapeCorners(shown, KEYS, RADIUS, MID, MID);
  const said = TRAITS.map((t) => `${t.label} ${Math.round(shown?.[t.key] ?? 50)}`).join(", ");

  /** Where the pointer is, in the drawing's own units. */
  const valueFor = (i: number, e: PointerEvent) => {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return keep(valueAt(i, KEYS.length, p, RADIUS, MID, MID));
  };
  const press = (i: number, e: PointerEvent<SVGCircleElement>) => {
    const key = KEYS[i];
    setPicked(key);
    e.currentTarget.setPointerCapture(e.pointerId);
    const v = valueFor(i, e);
    if (v !== null) setDrag({ key, value: v });
  };
  const move = (i: number, e: PointerEvent<SVGCircleElement>) => {
    if (!drag || drag.key !== KEYS[i]) return;
    const v = valueFor(i, e);
    if (v !== null) setDrag({ key: drag.key, value: v });
  };
  const release = () => {
    if (drag) onChange?.(drag.key, drag.value);
    setDrag(null);
  };
  const pressKey = (i: number, e: KeyboardEvent) => {
    const key = KEYS[i];
    const now = shown?.[key] ?? 50;
    const next = e.key === "ArrowUp" || e.key === "ArrowRight" ? now + KEY_STEP
      : e.key === "ArrowDown" || e.key === "ArrowLeft" ? now - KEY_STEP
      : e.key === "Home" ? LOW : e.key === "End" ? HIGH : null;
    if (next === null) return;
    e.preventDefault();
    onChange?.(key, keep(next));
  };

  return (
    <svg
      ref={svg} className={`agent-shape${onChange ? " editable" : ""}`} viewBox={`${-PAD} 0 ${SIZE + 2 * PAD} ${SIZE}`}
      role={onChange ? "group" : "img"} aria-label={`${name}'s personality: ${said}`}
    >
      <title>{said}</title>
      <polygon className="agent-shape-ring" points={ring(1)} />
      <polygon className="agent-shape-ring" points={ring(0.55)} />
      {KEYS.map((key, i) => {
        const end = corner(i, KEYS.length, RADIUS, MID, MID);
        return <line key={key} className="agent-shape-axis" x1={MID} y1={MID} x2={end.x} y2={end.y} />;
      })}
      <polygon className="agent-shape-self" points={asPoints(mine)} />
      {mine.map((p, i) => (
        <circle key={KEYS[i]} className={`agent-shape-dot${picked === KEYS[i] ? " picked" : ""}`} cx={p.x} cy={p.y} r={picked === KEYS[i] ? 3.6 : 2.6} />
      ))}
      {onChange && mine.map((p, i) => (
        <circle
          key={`grab-${KEYS[i]}`} className="agent-shape-grab" cx={p.x} cy={p.y} r={11}
          tabIndex={0} role="slider" aria-label={TRAITS[i].label}
          aria-valuemin={LOW} aria-valuemax={HIGH} aria-valuenow={Math.round(shown?.[KEYS[i]] ?? 50)}
          onFocus={() => setPicked(KEYS[i])}
          onPointerDown={(e) => press(i, e)} onPointerMove={(e) => move(i, e)}
          onPointerUp={release} onPointerCancel={() => setDrag(null)}
          onKeyDown={(e) => pressKey(i, e)}
        />
      ))}
      {TRAITS.map((t, i) => {
        const at = corner(i, KEYS.length, RADIUS + 15, MID, MID + 3);
        const anchor = Math.abs(at.x - MID) < 4 ? "middle" : at.x < MID ? "end" : "start";
        const on = onChange && picked === t.key;
        return (
          <text key={t.key} className={`agent-shape-label${on ? " picked" : ""}`} x={at.x} y={at.y} textAnchor={anchor}>
            {on ? `${t.label} ${Math.round(shown?.[t.key] ?? 50)}` : t.label}
          </text>
        );
      })}
    </svg>
  );
}
