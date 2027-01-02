import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ARM_MOVES, changeActor, changeMove, FPS, MOVES, removeActor, removeMove, type Actor, type AnimState, type Move, type Spot } from "../../lib/panacea/anim";
import { paint, picturesOf } from "../../lib/panacea/animFilm";
import type { Surface } from "../../lib/panacea/canvas";
import { boxOf, drawActor, inOrder, placeAt } from "../../lib/panacea/figures";
import { followPointer } from "../../lib/pointer";
import { IconPause, IconPlay } from "../Icons";
import { usePanacea } from "./context";
import "./AnimView.css";

/** What an animation on the canvas answers to its menu and to an export: the moment on show, playing, and where on the stage was pressed last. */
interface Hands { at: number; playing: boolean; play: () => void; /** Gives it the keys. */ focus: () => void; pressed: Spot | null }
const hands = new Map<string, Hands>();
export const animHands = (surface: string): Hands | undefined => hands.get(surface);

const round = (v: number, to: number) => Math.round(v / to) * to;

/** The last place a character was sent to by `t`, or the one it is on its way to: what dragging it then moves. */
const sentBy = (a: Actor, t: number): Move | undefined => a.moves.filter((m) => m.to && m.from <= t).at(-1);

/**
 * An animation: its stage, and under it, while it is the piece being worked on, its timeline. A character is dragged to where it should
 * stand or arrive, and a move is dragged along the timeline or longer by its end. Everything else is in the piece's menu (animMenu.tsx).
 */
export function AnimView({ surface }: { surface: Surface }) {
  const api = usePanacea();
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [draft, setDraft] = useState<AnimState | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [pictures, setPictures] = useState<ReadonlyMap<string, HTMLImageElement>>(new Map());
  const kept = surface.anim;
  const anim = draft ?? kept;
  const long = anim?.long ?? 0;
  const now = Math.min(t, long);

  const mine = useMemo<Hands>(() => ({ at: 0, playing: false, play: () => {}, focus: () => root.current?.focus({ preventScroll: true }), pressed: null }), []);
  mine.at = now;
  mine.playing = playing;
  const play = useCallback(() => {
    if (!playing) setT((was) => (was >= long - 0.01 ? 0 : was));
    setPlaying(!playing);
  }, [playing, long]);
  mine.play = play;
  useEffect(() => {
    hands.set(surface.id, mine);
    return () => { hands.delete(surface.id); };
  }, [surface.id, mine]);

  // Playing: the moment it is now, drawn once a frame, until the end.
  useEffect(() => {
    if (!playing) return;
    let last = performance.now(), frame = requestAnimationFrame(function next(at) {
      const went = Math.min(0.25, (at - last) / 1000);
      last = at;
      setT((was) => Math.min(long, was + went));
      frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, long]);
  useEffect(() => { if (playing && t >= long) setPlaying(false); }, [playing, t, long]);

  const wanted = anim?.actors.map((a) => a.artifact ?? "").filter(Boolean).join(" ") ?? "";
  useEffect(() => {
    if (!wanted) return;
    let on = true;
    void picturesOf(wanted.split(" ").map((artifact) => ({ artifact }) as Actor)).then((got) => { if (on) setPictures(got); });
    return () => { on = false; };
  }, [wanted]);

  // As big as the stage's own shape goes in the room there is.
  const open = api.canvas.focus === surface.id;
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = anim && room.w ? Math.min(room.w / anim.w, room.h / anim.h) : 0;
  useEffect(() => {
    const el = canvas.current;
    if (!el || !anim || !fit) return;
    const sharp = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    const w = Math.max(1, Math.min(anim.w * 2, Math.round(anim.w * fit * sharp))), h = Math.max(1, Math.round((w * anim.h) / anim.w));
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
    const ctx = el.getContext("2d");
    if (ctx) paint(ctx, anim, now, pictures);
  }, [anim, fit, now, pictures]);

  if (!anim || !kept) return <></>;
  const write = (next: AnimState, label: string | null) => api.writeAnim(surface.id, next, label);
  const pick = (sel?: string, selMove?: string) => {
    if (kept.sel !== sel || kept.selMove !== selMove) write({ ...kept, sel, selMove }, null);
  };
  const spotOf = (e: { clientX: number; clientY: number }): Spot => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * anim.w, y: ((e.clientY - r.top) / r.height) * anim.h };
  };
  /** Who is at a place on the stage: the one in front. */
  const whoAt = (p: Spot): Actor | undefined => inOrder(anim).reverse().find((a) => {
    const b = boxOf(drawActor(a, now));
    return b && p.x > b.x - 8 && p.x < b.x + b.w + 8 && p.y > b.y - 8 && p.y < b.y + b.h + 8;
  });

  /** Follows a drag from a press: `make` says what the work is when it has gone that far, and the last of them is kept. */
  const follow = (e: ReactPointerEvent<HTMLElement>, make: (dx: number, dy: number) => AnimState | null, label: string) => {
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    const start = { x: e.clientX, y: e.clientY };
    let next: AnimState | null = null;
    api.hold(true);
    followPointer(el, (ev) => {
      const [dx, dy] = [ev.clientX - start.x, ev.clientY - start.y];
      if (!next && Math.abs(dx) + Math.abs(dy) < 4) return;
      next = make(dx, dy) ?? next;
      if (next) setDraft(next);
    }, () => {
      api.hold(false);
      setDraft(null);
      if (next) write(next, label);
    });
  };

  const pressStage = (e: ReactPointerEvent<HTMLElement>) => {
    const p = spotOf(e), dot = (e.target as HTMLElement).closest<SVGElement>("[data-goes]")?.dataset.goes;
    mine.pressed = p;
    const move = dot ? anim.actors.flatMap((a) => a.moves).find((m) => m.id === dot) : undefined;
    const who = move ? anim.actors.find((a) => a.moves.includes(move)) : whoAt(p);
    // A right click on the stage itself is for the one who is picked: "walk here".
    if (!who && e.button !== 0) return;
    root.current?.focus({ preventScroll: true });
    const sent = move ?? (who && sentBy(who, now));
    pick(who?.id, move?.id ?? (who && who.id === kept.sel ? kept.selMove : undefined));
    if (!who || e.button !== 0) return;
    setPlaying(false);
    const k = anim.w / canvas.current!.getBoundingClientRect().width;
    const picked = { ...kept, sel: who.id, selMove: move?.id };
    follow(e, (dx, dy) => {
      const by = { x: dx * k, y: dy * k };
      const r = sent?.to ? changeMove(picked, sent.id, { to: { x: sent.to.x + by.x, y: sent.to.y + by.y } }) : changeActor(picked, who.id, { x: who.x + by.x, y: who.y + by.y });
      return typeof r === "string" ? null : r.anim;
    }, sent ? `Moved where ${who.name} goes` : `Moved ${who.name}`);
  };

  const pressMove = (e: ReactPointerEvent<HTMLElement>, a: Actor, m: Move) => {
    const whole = e.currentTarget.parentElement!.getBoundingClientRect().width;
    const end = (e.target as HTMLElement).classList.contains("pa-anim-end");
    root.current?.focus({ preventScroll: true });
    pick(a.id, m.id);
    if (e.button !== 0) return;
    const picked = { ...kept, sel: a.id, selMove: m.id };
    follow(e, (dx) => {
      const by = (dx / whole) * kept.long;
      const r = changeMove(picked, m.id, end ? { for: round(m.for + by, 0.1) } : { from: round(m.from + by, 0.1) });
      return typeof r === "string" ? null : r.anim;
    }, end ? `Changed how long ${a.name} takes` : `Moved ${a.name}'s ${MOVES[m.do].toLowerCase()}`);
  };

  const seek = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const el = e.currentTarget, r = el.getBoundingClientRect();
    const to = (x: number) => setT(Math.min(1, Math.max(0, (x - r.left) / r.width)) * long);
    setPlaying(false);
    el.setPointerCapture?.(e.pointerId);
    to(e.clientX);
    followPointer(el, (ev) => to(ev.clientX));
  };

  const key = (e: ReactKeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input, textarea, select")) return;
    if (e.key === " " && !(e.target as HTMLElement).closest("button")) play();
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { setPlaying(false); setT(Math.min(long, Math.max(0, now + (e.key === "ArrowLeft" ? -1 : 1) / FPS))); }
    else if (e.key === "Home") setT(0);
    else if ((e.key === "Delete" || e.key === "Backspace") && kept.selMove) write(removeMove(kept, kept.selMove), "Took away a move");
    else if ((e.key === "Delete" || e.key === "Backspace") && kept.sel) write(removeActor(kept, kept.sel), "Took away a character");
    else return;
    // What was taken away had the keys; the stage has them next, for Undo.
    if (e.key === "Delete" || e.key === "Backspace") root.current?.focus({ preventScroll: true });
    e.preventDefault();
    e.stopPropagation();
  };

  const chosen = anim.actors.find((a) => a.id === anim.sel);
  const places = chosen ? [{ x: chosen.x, y: chosen.y }, ...chosen.moves.flatMap((m) => (m.to ? [m.to] : []))] : [];
  const here = chosen && placeAt(chosen, now);
  const gap = long > 60 ? 10 : long > 20 ? 5 : long > 8 ? 2 : 1;
  const pct = (v: number) => `${(v / long) * 100}%`;
  return (
    <div ref={root} className="pa-anim" tabIndex={0} role="application" aria-label={`${surface.title}: an animation of ${anim.actors.length} ${anim.actors.length === 1 ? "character" : "characters"}, ${long} seconds`} onKeyDown={key}>
      <div ref={stage} className={`pa-anim-stage${anim.back ? "" : " is-clear"}`} onPointerDown={pressStage}>
        <div className="pa-anim-frame" style={{ width: anim.w * fit, height: anim.h * fit }}>
          <canvas ref={canvas} role="img" aria-label={anim.actors.map((a) => a.name).join(", ") || "An empty stage"} />
          {open && !playing && chosen && here && (
            <svg viewBox={`0 0 ${anim.w} ${anim.h}`} aria-hidden="true">
              <ellipse className="pa-anim-picked" cx={here.x} cy={here.y} rx={chosen.size * 0.24} ry={chosen.size * 0.05} />
              {places.length > 1 && <polyline points={places.map((p) => `${p.x},${p.y}`).join(" ")} />}
              {chosen.moves.map((m) => m.to && <circle key={m.id} data-goes={m.id} className={anim.selMove === m.id ? "is-on" : ""} cx={m.to.x} cy={m.to.y} r={9 / fit} />)}
            </svg>
          )}
        </div>
      </div>
      {open && (
        <div className="pa-anim-time" onPointerDown={(e) => { if (e.button === 0) e.stopPropagation(); }}>
          <div className="pa-anim-row">
            <button type="button" className="pa-anim-play" aria-label={playing ? "Stop" : "Play"} onClick={play}>{playing ? <IconPause size={15} /> : <IconPlay size={15} />}</button>
            <div className="pa-anim-rule" role="slider" aria-label="The moment on show" aria-valuemin={0} aria-valuemax={long} aria-valuenow={Math.round(now * 100) / 100} aria-valuetext={`${now.toFixed(1)} seconds`} tabIndex={0} onPointerDown={seek}>
              {Array.from({ length: Math.floor(long / gap) + 1 }, (_, i) => <span key={i} style={{ left: pct(i * gap) }}>{i * gap}</span>)}
              <i className="pa-anim-head" style={{ left: pct(now) }} />
            </div>
          </div>
          {anim.actors.map((a) => {
            const two = a.moves.some((m) => m.do in ARM_MOVES);
            return (
              <div key={a.id} className={`pa-anim-row${anim.sel === a.id ? " is-on" : ""}`}>
                <button type="button" className="pa-anim-name" onClick={() => pick(a.id)}>{a.name}</button>
                <div className={`pa-anim-track${two ? " is-two" : ""}`}>
                  {a.moves.map((m) => (
                    <div key={m.id} role="button" tabIndex={0} className={`pa-anim-move${m.do in ARM_MOVES ? " is-arms" : ""}${anim.selMove === m.id ? " is-on" : ""}`} style={{ left: pct(m.from), width: pct(m.for) }}
                      aria-label={`${a.name}: ${MOVES[m.do]}, from ${m.from} to ${Math.round((m.from + m.for) * 100) / 100} seconds`} onPointerDown={(e) => pressMove(e, a, m)} onFocus={() => { if (kept.selMove !== m.id) pick(a.id, m.id); }}>
                      <span>{MOVES[m.do]}</span><i className="pa-anim-end" />
                    </div>
                  ))}
                  <i className="pa-anim-head" style={{ left: pct(now) }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
