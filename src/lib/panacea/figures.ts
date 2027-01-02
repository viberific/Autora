/**
 * How an animation's characters look and move at a moment (anim.ts is who they are and what they do). Everything is worked out from the
 * time alone, so any frame can be drawn by itself: in the piece on the canvas, in the film, or as a game's pictures.
 *
 * A step is planned before it is taken: each footfall has its place on the ground, and the leg is bent to reach it from wherever the
 * body has got to, so a foot that is down stays where it is. Lengths are in the figure's own heights, x the way it faces and y down.
 *
 * Shared by the server and the page, so written without DOM or Node types: a frame is a list of paths (SVG's own writing).
 */
import { ARM_MOVES, FIGURES, standsAt, type Actor, type AnimState, type FigureName, type Move, type MoveKind, type Part, type Spot } from "./anim";

export type Shape =
  | { d: string; fill?: string; line?: string; wide?: number }
  | { picture: string; /** SVG's matrix(a b c d e f) */ at: [number, number, number, number, number, number]; w: number; h: number };

interface Foot extends Spot { /** Toes down, in radians. */ pitch: number }
/** An arm: how far forward of hanging down it is, and how far the elbow is bent. */
interface Arm { at: number; bend: number }
interface Pose { /** How far the hips are from where they are when standing. */ x: number; y: number; lean: number; feet: Foot[]; arms: [Arm, Arm]; nod: number; wag: number; squash: number }

const TAU = Math.PI * 2;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => { const k = clamp01(v); return k * k * (3 - 2 * k); };

// ------------------------------------------------------------- the moves --

/** A step's length at each pace. */
const STEP = { two: { walk: 0.33, run: 0.74 }, four: { walk: 0.4, run: 1 } };
/** How far in front a foot comes down, in steps: as far as it will be behind when it leaves, so the body is over it half way. */
const AHEAD = { walk: 0.57, run: 0.3 };
const APART = 0.035;
/** Where a leg stands from the middle of the figure: a little apart on two legs, front and back on four. Legs go in two sets that take
    turns; on four legs each set is a front leg and the back leg across from it. */
const LEGS = {
  two: [{ at: APART, set: 0 }, { at: -APART, set: 1 }],
  four: [{ at: 0.34, set: 0 }, { at: 0.28, set: 1 }, { at: -0.36, set: 1 }, { at: -0.42, set: 0 }],
};
const kindOf = (as: FigureName): "two" | "four" => (FIGURES[as].legs === 4 ? "four" : "two");

/**
 * The feet `u` steps into a walk of `n` steps (or one with no end, on the spot), from the body: `fall(j)` is where step j comes down.
 * Walking, a foot leaves a little after the other is down; running, before it, so there is a moment with neither.
 */
function stepping(legs: ReadonlyArray<{ at: number; set: number }>, u: number, body: number, fall: (j: number) => number, run: boolean, lift: number, last: number): Foot[] {
  const lead = run ? -0.4 : 0.14;
  return legs.map(({ at, set }) => {
    // This leg's step that is under way or was the last: it takes the odd ones or the even ones.
    let j = Math.ceil(u - lead);
    if ((j + set) % 2 === 0) j -= 1;
    // The first is from standing: it does not begin before the walk does.
    const begins = Math.max(0, j - 1 + lead), go = j > last ? 0 : clamp01((u - begins) / (j - begins));
    const up = Math.sin(Math.PI * go) * (go > 0 && go < 1 ? 1 : 0);
    const from = fall(j - 2), to = j > last ? from : fall(j);
    // Running, the heel comes up behind before the leg goes through.
    const high = run ? lift * (1 + 1.1 * Math.sin(Math.PI * Math.min(1, go * 1.6)) * (go < 0.62 ? 1 : 0)) : lift;
    return { x: at + mix(from, to, ease(go)) - body, y: -high * up, pitch: up > 0 ? mix(run ? 1.3 : 0.9, -0.35, go) * up : 0 };
  });
}

const resting = (as: FigureName, t: number): Pose => ({
  x: 0, y: 0.004 * Math.sin(t * 2.1), lean: 0, feet: LEGS[kindOf(as)].map((l) => ({ x: l.at, y: 0, pitch: 0 })),
  arms: [{ at: 0.06 + 0.02 * Math.sin(t * 2.1), bend: 0.16 }, { at: -0.05 - 0.02 * Math.sin(t * 2.1), bend: 0.16 }], nod: 0.02 * Math.sin(t * 1.3), wag: 0.25 * Math.sin(t * 3), squash: 0,
});

/** What walking does to the rest of the body: `much` is 0 as it sets off and arrives. */
function striding(p: Pose, as: FigureName, u: number, run: boolean, much: number): Pose {
  const beat = Math.cos(u * TAU);
  const four = kindOf(as) === "four";
  p.y = (run ? -0.035 - 0.035 * beat : 0.008 + 0.01 * beat) * much * (four ? 0.7 : 1);
  p.lean = (run ? 0.2 : 0.045) * much * (four ? 0.1 : 1) + (four && run ? 0.07 * Math.sin(u * Math.PI) * much : 0);
  const swing = (f: Foot, at: number) => Math.max(-1, Math.min(1, (f.x - at) / (run ? 0.5 : 0.34)));
  const [a, b] = [swing(p.feet[0]!, LEGS[kindOf(as)][0]!.at), swing(p.feet[1]!, LEGS[kindOf(as)][1]!.at)];
  const wide = run ? 0.95 : 0.5;
  p.arms = [a, b].map((s): Arm => ({ at: mix(0.02, -s * wide, much), bend: mix(0.16, run ? 1.6 : 0.3 - s * 0.16, much) })) as [Arm, Arm];
  p.nod = 0.02 * beat * much - p.lean * 0.4;
  p.wag = Math.sin(u * Math.PI) * 0.3;
  return p;
}

/** How far along a way the body is after `t` of `long` seconds: it picks up speed and slows down, unless it comes straight from another or goes into one. */
function along(t: number, long: number, into: boolean, out: boolean): number {
  const ramp = Math.min(0.25, long * 0.3), a = into ? ramp : 0, b = out ? ramp : 0;
  const v = 1 / (long - a / 2 - b / 2);
  if (t < a) return (v * t * t) / (2 * a);
  if (t > long - b) { const r = Math.max(0, long - t); return 1 - (v * r * r) / (2 * b); }
  return v * (t - a / 2);
}

interface Stood { pose: Pose; at: Spot; left: boolean }

function walking(a: Actor, m: Move, from: Spot, t: number, into: boolean, out: boolean, left: boolean): Stood {
  const four = kindOf(a.as) === "four", run = m.do === "run";
  const [dx, dy] = m.to ? [(m.to.x - from.x) / a.size, (m.to.y - from.y) / a.size] : [0, 0];
  const far = Math.hypot(dx, dy);
  const p = resting(a.as, 0);
  const legs = LEGS[four ? "four" : "two"];
  // Going up or down the stage is going away or nearer, which takes smaller steps to the eye.
  const natural = STEP[four ? "four" : "two"][run ? "run" : "walk"] * (far > 0 ? 1 - 0.45 * Math.abs(dy / far) : 1);
  const lift = (run ? 0.13 : 0.05) * (four ? 1.1 : 1);
  const ahead = AHEAD[run ? "run" : "walk"];
  if (far < 0.02) {
    const u = (t * FIGURES[a.as][run ? "run" : "walk"]) / natural;
    const much = Math.min(ease(t / 0.2), ease((m.for - t) / 0.2));
    p.feet = stepping(legs, u, u * natural, (j) => (j + ahead) * natural, run, lift, Infinity).map((f, i) => ({ x: mix(legs[i]!.at, f.x, much), y: f.y * much, pitch: f.pitch * much }));
    return { pose: striding(p, a.as, u, run, much), at: from, left };
  }
  const n = Math.max(1, Math.round(far / natural)), step = far / n;
  const s = along(t, m.for, into, out), u = s * (n + 1), body = s * far;
  const fall = (j: number) => (j <= 0 ? 0 : Math.min(far, (j + ahead) * step));
  p.feet = stepping(legs, u, body, fall, run, lift, n + 1);
  const much = Math.min(into ? ease(t / 0.25) : 1, out ? ease((m.for - t) / 0.25) : 1);
  striding(p, a.as, u, run, much);
  // A foot's place is on the way: across it takes the slope's share, up the stage the rest.
  const [cx, cy] = [Math.abs(dx) / far, dy / far];
  p.feet = p.feet.map((f, i) => { const on = f.x - legs[i]!.at; return { x: legs[i]!.at + on * cx, y: f.y + on * cy, pitch: f.pitch }; });
  return { pose: p, at: { x: from.x + (m.to!.x - from.x) * s, y: from.y + (m.to!.y - from.y) * s }, left: Math.abs(dx) > 0.02 ? dx < 0 : left };
}

function jumping(a: Actor, m: Move, from: Spot, t: number, left: boolean): Stood {
  const q = t / m.for, p = resting(a.as, 0), to = m.to ?? from;
  const [off, down] = [0.24, 0.74];
  const fly = clamp01((q - off) / (down - off)), air = 4 * fly * (1 - fly);
  const crouch = q < off ? Math.sin((q / off) * Math.PI * 0.85) : q > down ? Math.sin(((1 - q) / (1 - down)) * Math.PI) : 0;
  const far = Math.abs(to.x - from.x) / a.size;
  const high = 0.34 + Math.min(0.2, far * 0.08);
  p.y = 0.13 * crouch;
  p.lean = 0.28 * crouch + 0.1 * air * Math.min(1, far);
  p.feet = p.feet.map((f, i) => ({ x: f.x + 0.05 * air * (i % 2 ? -1 : 1), y: -0.07 * air, pitch: 0.7 * air * (1 - fly) }));
  const up = Math.max(air, 0);
  p.arms = [{ at: -0.9 * crouch + 2.3 * up, bend: 0.2 + 0.3 * up }, { at: -0.8 * crouch + 2.1 * up, bend: 0.2 + 0.4 * up }];
  p.squash = 0.12 * crouch - 0.05 * up;
  p.wag = up;
  return { pose: p, at: { x: mix(from.x, to.x, fly), y: mix(from.y, to.y, fly) - high * air * a.size }, left: Math.abs(to.x - from.x) > 1 ? to.x < from.x : left };
}

/** The moves that stay where they are. */
function staying(a: Actor, m: Move, t: number): Pose {
  const p = resting(a.as, t), four = kindOf(a.as) === "four";
  const much = Math.min(ease(t / Math.min(0.6, m.for / 3)), ease((m.for - t) / Math.min(0.6, m.for / 3)));
  if (m.do === "sit" && !four) {
    p.y = mix(p.y, 0.405, much); p.x = -0.1 * much; p.lean = -0.14 * much + 0.5 * Math.sin(Math.PI * much);
    p.feet = [{ x: mix(APART, 0.3, much), y: 0, pitch: -0.2 * much }, { x: mix(-APART, 0.24, much), y: 0, pitch: -0.2 * much }];
    p.arms = [{ at: mix(0.06, 0.95, much), bend: mix(0.16, 0.25, much) }, { at: mix(-0.05, -0.5, much), bend: 0.1 }];
  } else if (m.do === "sit") {
    p.lean = -0.62 * much; p.y = 0.16 * much; p.x = -0.05 * much;
    p.feet = p.feet.map((f, i) => (i < 2 ? { ...f, x: f.x - 0.05 * much } : { ...f, x: f.x + 0.2 * much }));
  } else if (m.do === "bow") {
    p.lean = (four ? 0.42 : 1.05) * much; p.nod = (four ? -0.4 : 0.25) * much; p.x = (four ? -0.05 : -0.07) * much; p.y += (four ? 0.1 : 0.01) * much; p.wag = four ? Math.sin(t * 22) * much : p.wag;
    if (four) p.feet = p.feet.map((f, i) => (i < 2 ? { ...f, x: f.x + 0.14 * much } : f));
    p.arms = [{ at: mix(0.06, 1.15, much), bend: mix(0.16, 1.5, much) }, { at: mix(-0.05, -0.15, much), bend: 0.16 }];
  } else {
    // Dance: two beats a second, the weight going from foot to foot.
    const b = t * Math.PI * 2, side = Math.sin(b), bounce = Math.abs(Math.cos(b));
    p.x = 0.05 * side * much; p.y = 0.035 * bounce * much; p.lean = (four ? 0.12 : -0.1) * side * much; p.nod = 0.12 * side * much; p.wag = side;
    p.feet = p.feet.map((f, i) => ({ ...f, y: -0.06 * Math.max(0, i % 2 ? side : -side) * much, pitch: 0.5 * Math.max(0, i % 2 ? side : -side) * much }));
    p.arms = [{ at: mix(0.06, 1.7 + 0.9 * side, much), bend: mix(0.16, 1.1 - 0.5 * side, much) }, { at: mix(-0.05, 1.7 - 0.9 * side, much), bend: mix(0.16, 1.1 + 0.5 * side, much) }];
  }
  return p;
}

/** The arms do something of their own, whatever the body does. */
function withArms(p: Pose, as: FigureName, m: Move, t: number): void {
  const much = Math.min(ease(t / 0.25), ease((m.for - t) / 0.25)), fast = Math.sin(t * TAU * 2);
  if (kindOf(as) === "four") {
    // A paw is what there is to wave; clapping and cheering are its tail and a bounce.
    if (m.do === "wave" || m.do === "point") {
      const paw = p.feet[0]!;
      p.feet[0] = { x: mix(paw.x, 0.5, much), y: mix(paw.y, -0.26 - (m.do === "wave" ? 0.08 * fast : 0), much), pitch: 0.5 * much };
    } else { p.wag = fast * 1.4 * much; p.y -= 0.03 * Math.abs(fast) * much; p.nod -= 0.2 * much; }
    return;
  }
  const to: [Arm, Arm] = m.do === "wave" ? [{ at: 2.05, bend: 0.7 + 0.42 * fast }, p.arms[1]]
    : m.do === "point" ? [{ at: 1.5, bend: 0.04 }, p.arms[1]]
      : m.do === "clap" ? [{ at: 0.95 + 0.16 * fast, bend: 1.05 }, { at: 0.95 - 0.16 * fast, bend: 1.05 }]
        : [{ at: 2.75 + 0.14 * fast, bend: 0.25 }, { at: 2.5 - 0.14 * fast, bend: 0.25 }];
  p.arms = p.arms.map((arm, i) => ({ at: mix(arm.at, to[i]!.at, much), bend: mix(arm.bend, to[i]!.bend, much) })) as [Arm, Arm];
  if (m.do === "cheer") p.y -= 0.02 * Math.abs(fast) * much;
}

/** Where a character is and how it stands at `t`. */
function stood(a: Actor, t: number): Stood {
  const body = a.moves.filter((m) => !(m.do in ARM_MOVES));
  const now = body.find((m) => t >= m.from && t < m.from + m.for);
  let left = a.left ?? false;
  // It goes on looking the way it last went.
  for (const m of body) if (m.to && m.from + m.for <= t) { const was = standsAt(a, m.from); if (Math.abs(m.to.x - was.x) > 1) left = m.to.x < was.x; }
  let out: Stood = { pose: resting(a.as, t), at: standsAt(a, t), left };
  if (now) {
    const from = standsAt(a, now.from), into = t - now.from;
    const goesOn = (o: Move | undefined) => !!o?.to && o.do === now.do;
    if (now.do === "walk" || now.do === "run") {
      const before = body.find((m) => Math.abs(m.from + m.for - now.from) < 0.02), after = body.find((m) => Math.abs(now.from + now.for - m.from) < 0.02);
      out = walking(a, now, from, into, !goesOn(before), !goesOn(after), left);
    } else if (now.do === "jump") out = jumping(a, now, from, into, left);
    else out.pose = staying(a, now, into);
  }
  for (const m of a.moves) if (m.do in ARM_MOVES && t >= m.from && t < m.from + m.for) withArms(out.pose, a.as, m, t - m.from);
  return out;
}

// ----------------------------------------------------------- the drawing --

const shade = (hex: string, k: number): string => `#${[1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("")}`;
type Pt = [number, number];
const turned = ([x, y]: Pt, by: number): Pt => [x * Math.cos(by) - y * Math.sin(by), x * Math.sin(by) + y * Math.cos(by)];

/** A pen that draws in the figure's own lengths, where it stands and the way it faces. */
function pen(at: Spot, size: number, left: boolean) {
  const out: Shape[] = [];
  const f = left ? -1 : 1;
  const p = ([x, y]: Pt) => `${(at.x + f * x * size).toFixed(1)} ${(at.y + y * size).toFixed(1)}`;
  return {
    out,
    line(points: Pt[], wide: number, colour: string) { out.push({ d: `M${points.map(p).join("L")}`, line: colour, wide: Math.round(wide * size * 10) / 10 }); },
    /** A bend through the points, closed and filled. */
    blob(points: Pt[], fill: string) {
      const n = points.length, at2 = (i: number) => points[(i + n) % n]!;
      let d = `M${p(points[0]!)}`;
      for (let i = 0; i < n; i++) {
        const [a, b, c, e] = [at2(i - 1), at2(i), at2(i + 1), at2(i + 2)];
        d += `C${p([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6])} ${p([c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6])} ${p(c)}`;
      }
      out.push({ d: `${d}Z`, fill });
    },
    shape(points: Pt[], fill: string, round = 0) { out.push({ d: `M${points.map(p).join("L")}Z`, fill, ...(round ? { line: fill, wide: Math.round(round * size * 10) / 10 } : {}) }); },
    dot([x, y]: Pt, r: number, fill: string) {
      const c = r * 0.5523;
      out.push({ d: `M${p([x + r, y])}C${p([x + r, y + c])} ${p([x + c, y + r])} ${p([x, y + r])}C${p([x - c, y + r])} ${p([x - r, y + c])} ${p([x - r, y])}C${p([x - r, y - c])} ${p([x - c, y - r])} ${p([x, y - r])}C${p([x + c, y - r])} ${p([x + r, y - c])} ${p([x + r, y])}Z`, fill });
    },
  };
}
type Pen = ReturnType<typeof pen>;

/** Where the joint between two bones is, to reach from `a` to `b`; `side` is which way it bends. The end is brought in when it is too far. */
function bend(a: Pt, b: Pt, up: number, low: number, side: 1 | -1): { joint: Pt; end: Pt } {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]], far = Math.hypot(dx, dy) || 1e-6;
  const d = Math.min(far, (up + low) * 0.999), k = d / far, end: Pt = [a[0] + dx * k, a[1] + dy * k];
  const along2 = (up * up - low * low + d * d) / (2 * d), off = Math.sqrt(Math.max(0, up * up - along2 * along2)) * side;
  const [nx, ny] = [dx / far, dy / far];
  return { joint: [a[0] + nx * along2 + ny * off, a[1] + ny * along2 - nx * off], end };
}

/**
 * How far the body has to come down for a leg of this length to reach a foot that is on the ground; one in the air is not reached for.
 * It is what makes a walk rise and fall.
 */
function sink(from: Pt, foot: Pt, long: number, off: number): number {
  const dx = foot[0] - from[0], high = Math.sqrt(Math.max(0.01, long * long - dx * dx));
  return Math.max(0, foot[1] - from[1] - high) * clamp01(1 - off / 0.05);
}

interface Body { hip: number; chest: number; head: number; wide: number; leg: number; arm: number; thick: number }
const BODIES: Record<"woman" | "man" | "child" | "robot", Body> = {
  woman: { hip: 0.475, chest: 0.285, head: 0.088, wide: 0.062, leg: 0.224, arm: 0.145, thick: 0.068 },
  man: { hip: 0.48, chest: 0.295, head: 0.084, wide: 0.076, leg: 0.226, arm: 0.155, thick: 0.078 },
  child: { hip: 0.39, chest: 0.27, head: 0.135, wide: 0.08, leg: 0.181, arm: 0.125, thick: 0.084 },
  robot: { hip: 0.44, chest: 0.3, head: 0.095, wide: 0.105, leg: 0.206, arm: 0.15, thick: 0.062 },
};

function person(g: Pen, a: Actor, p: Pose, c: Record<Part, string>, blink: boolean): void {
  const b = BODIES[a.as as keyof typeof BODIES], robot = a.as === "robot";
  // Sitting is on the ground, not in it, however short the legs are.
  const stands: Pt = [p.x, Math.min(-0.07, -b.hip + p.y)];
  const hip: Pt = [p.x, stands[1] + Math.max(...p.feet.map((f) => sink(stands, [f.x - 0.012, f.y - 0.032], 2 * b.leg * 0.999, -f.y)))];
  const on = ([x, y]: Pt): Pt => { const [u, v] = turned([x, y], p.lean); return [hip[0] + u, hip[1] + v]; };
  const shoulder = on([0, -b.chest + 0.03]), neck = on([0.004, -b.chest]);
  const headTurn = p.lean * 0.55 + p.nod;
  const middle: Pt = (() => { const [u, v] = turned([0.012, -b.head - 0.028], headTurn); return [neck[0] + u, neck[1] + v]; })();
  const inHead = ([x, y]: Pt): Pt => { const [u, v] = turned([x * b.head, y * b.head], headTurn); return [middle[0] + u, middle[1] + v]; };
  const FAR = 0.8;

  const leg = (foot: Foot, near: boolean) => {
    const k = near ? 1 : FAR, ankle: Pt = [foot.x - 0.012, foot.y - 0.032];
    const { joint, end } = bend([hip[0] + (near ? 0.006 : -0.006), hip[1]], ankle, b.leg, b.leg, 1);
    const shoe = (q: Pt): Pt => { const [u, v] = turned(q, foot.pitch); return [end[0] + u, end[1] + v]; };
    const w = b.thick * (near ? 1 : 0.96), top: Pt = [hip[0] + (near ? 0.006 : -0.006), hip[1]];
    g.line([top, joint], w, shade(c.legs, k));
    g.line([joint, end], w * 0.84, shade(c.legs, k));
    g.blob([shoe([-0.046, -0.012]), shoe([0.0, -0.034]), shoe([0.056, -0.008]), shoe([0.104, 0.014]), shoe([0.098, 0.032]), shoe([-0.042, 0.032])], shade(c.shoes, k));
    if (robot) g.dot(joint, b.thick * 0.66, shade(c.top, k));
  };
  const arm = (m: Arm, near: boolean) => {
    const k = near ? 1 : FAR, s: Pt = [shoulder[0] + (near ? -0.004 : 0.01), shoulder[1]];
    // Bones hang down: an arm's angle is from there, forward, and leans with the body.
    const first = m.at - p.lean, second = first + m.bend;
    const elbow: Pt = [s[0] + Math.sin(first) * b.arm, s[1] + Math.cos(first) * b.arm];
    const hand: Pt = [elbow[0] + Math.sin(second) * b.arm * 0.95, elbow[1] + Math.cos(second) * b.arm * 0.95];
    const w = b.thick * 0.74;
    g.line([elbow, hand], w * 0.82, shade(robot ? c.legs : c.skin, k));
    g.dot(hand, w * 0.56, shade(robot ? c.shoes : c.skin, k));
    g.line([s, elbow], w, shade(robot ? c.legs : c.top, k * (near ? 0.93 : 1)));
    if (robot) g.dot(elbow, w * 0.68, shade(c.top, k));
  };

  arm(p.arms[1], false);
  leg(p.feet[1]!, false);
  leg(p.feet[0]!, true);
  if (robot) {
    g.shape([on([-b.wide, 0.03]), on([b.wide, 0.03]), on([b.wide * 1.08, -b.chest + 0.02]), on([-b.wide * 1.08, -b.chest + 0.02])], c.top, 0.035);
    g.shape([on([-0.03, -0.2]), on([0.07, -0.2]), on([0.07, -0.13]), on([-0.03, -0.13])], shade(c.top, 0.72), 0.014);
    g.dot(on([0, -0.165]), 0.014, c.hair);
    g.line([neck, middle], 0.04, shade(c.legs, 0.8));
  } else {
    const w = b.wide, h = b.chest;
    g.line([on([0.002, -h + 0.02]), middle], b.head * 0.72, shade(c.skin, 0.9));
    g.blob([on([-w * 0.86, 0.02]), on([-w * 0.9, -h * 0.35]), on([-w * 1.02, -h * 0.82]), on([-w * 0.45, -h - 0.004]), on([w * 0.5, -h - 0.002]), on([w * 1.02, -h * 0.76]), on([w * 0.92, -h * 0.35]), on([w * 0.9, 0.02]), on([0, 0.045])], c.top);
  }
  face(g, a.as, c, inHead, b.head, blink);
  arm(p.arms[0], true);
}

const INK = "#2b2624";

/** The head, in lengths of its own (a head is 1 from its middle to its edge). */
function face(g: Pen, as: FigureName, c: Record<Part, string>, on: (p: Pt) => Pt, r: number, blink: boolean): void {
  if (as === "robot") {
    g.line([on([-0.1, -0.9]), on([-0.1, -1.45])], r * 0.14, shade(c.legs, 0.9));
    g.dot(on([-0.1, -1.55]), r * 0.2, c.hair);
    g.shape([on([-0.9, -0.72]), on([0.95, -0.72]), on([0.95, 0.68]), on([-0.9, 0.68])], c.skin, r * 0.42);
    g.shape([on([0.0, -0.42]), on([0.98, -0.42]), on([0.98, 0.14]), on([0.0, 0.14])], "#26313a", r * 0.2);
    for (const x of [0.25, 0.75]) { if (blink) g.line([on([x - 0.1, -0.14]), on([x + 0.1, -0.14])], r * 0.08, "#8fe3ff"); else g.dot(on([x, -0.14]), r * 0.14, "#8fe3ff"); }
    return;
  }
  const back = shade(c.hair, 0.86);
  if (as === "woman") g.blob([on([-0.35, -1.05]), on([-1.12, -0.5]), on([-1.25, 0.45]), on([-1.0, 1.25]), on([-0.5, 1.12]), on([-0.1, 0.3])], back);
  // The face: a little fuller at the back, the chin forward.
  g.blob([on([-0.95, -0.25]), on([-0.5, -0.92]), on([0.3, -0.98]), on([0.86, -0.5]), on([0.93, 0.05]), on([0.8, 0.62]), on([0.38, 0.98]), on([-0.2, 0.86]), on([-0.78, 0.42])], c.skin);
  g.blob([on([0.86, -0.02]), on([1.06, 0.2]), on([0.99, 0.32]), on([0.82, 0.3])], shade(c.skin, 0.95));
  g.dot(on([-0.28, 0.14]), r * 0.19, shade(c.skin, 0.88));
  if (blink) g.line([on([0.42, 0.02]), on([0.66, 0.02])], r * 0.09, INK); else g.blob([on([0.45, 0]), on([0.55, -0.16]), on([0.65, 0]), on([0.55, 0.16])], INK);
  g.line([on([0.4, -0.32]), on([0.56, -0.4]), on([0.72, -0.34])], r * 0.08, shade(c.hair, 0.9));
  g.line([on([0.48, 0.52]), on([0.6, 0.58]), on([0.74, 0.52])], r * 0.08, shade(c.skin, 0.62));
  if (as === "woman") g.blob([on([0.62, -0.72]), on([0.2, -1.16]), on([-0.55, -1.12]), on([-1.1, -0.55]), on([-1.14, 0.3]), on([-0.72, 0.62]), on([-0.52, 0.1]), on([-0.28, -0.3]), on([0.3, -0.5])], c.hair);
  else if (as === "child") g.blob([on([0.78, -0.5]), on([0.62, -0.98]), on([0.2, -1.1]), on([0.0, -1.28]), on([-0.25, -1.12]), on([-0.8, -0.9]), on([-1.1, -0.3]), on([-0.96, 0.2]), on([-0.62, 0.02]), on([-0.4, -0.34]), on([0.2, -0.46])], c.hair);
  else g.blob([on([0.84, -0.48]), on([0.72, -1.0]), on([0.1, -1.18]), on([-0.62, -1.02]), on([-1.04, -0.42]), on([-0.96, 0.3]), on([-0.66, 0.4]), on([-0.54, -0.1]), on([-0.34, -0.38]), on([0.3, -0.58])], c.hair);
}

function beast(g: Pen, a: Actor, p: Pose, c: Record<Part, string>, blink: boolean): void {
  const cat = a.as === "cat", FAR = 0.78;
  // The back leans about its middle; the shoulders and the hips are at its ends.
  const mid: Pt = [-0.03 + p.x, -(cat ? 0.52 : 0.55) + p.y];
  const on = ([x, y]: Pt): Pt => { const [u, v] = turned([x, y], p.lean); return [mid[0] + u, mid[1] + v]; };
  const BONE = cat ? 0.226 : 0.24;
  mid[1] += Math.max(...p.feet.map((f, i) => sink(on(i < 2 ? [0.31, 0.04] : [-0.34, 0.04]), [f.x - 0.015, f.y - 0.045], 2 * BONE * 0.999, -f.y)));
  const front = on([0.31, 0.04]), rear = on([-0.34, 0.04]);
  const leg = (i: number, near: boolean) => {
    const f = p.feet[i]!, k = near ? 1 : FAR, from = i < 2 ? front : rear, w = cat ? 0.085 : 0.1;
    const { joint, end } = bend(from, [f.x - 0.015, f.y - 0.045], BONE, BONE, i < 2 ? 1 : -1);
    // Sitting, the leg is folded on the ground, not into it.
    joint[1] = Math.min(joint[1], -0.07);
    g.line([from, joint], w * (i < 2 ? 1.25 : 1.6), shade(c.skin, k));
    g.line([joint, end], w, shade(c.skin, k));
    g.blob([[end[0] - 0.045, end[1] - 0.01], [end[0] + 0.02, end[1] - 0.045], [end[0] + 0.1, end[1] + 0.012], [end[0] + 0.085, end[1] + 0.045], [end[0] - 0.04, end[1] + 0.045]], shade(c.skin, k * 1.06));
  };
  leg(1, false); leg(2, false);
  const root = on([-0.42, -0.08]), w = p.wag;
  if (cat) { g.line(curve(root, [root[0] - 0.2, root[1] + 0.02], [root[0] - 0.34 + 0.05 * w, root[1] - 0.16], [root[0] - 0.26 + 0.16 * w, root[1] - 0.42]), 0.065, c.hair); }
  else g.line(curve(root, [root[0] - 0.12, root[1] - 0.04], [root[0] - 0.24 + 0.05 * w, root[1] - 0.14], [root[0] - 0.24 + 0.14 * w, root[1] - 0.32]), 0.07, c.hair);
  g.blob([on([-0.44, -0.1]), on([-0.2, -0.17]), on([0.16, -0.17]), on([0.38, -0.2]), on([0.46, -0.02]), on([0.34, 0.15]), on([0.02, cat ? 0.13 : 0.11]), on([-0.28, 0.1]), on([-0.47, 0.06])], c.skin);
  leg(3, true); leg(0, true);
  const neck = on([0.36, -0.1]), turn = p.lean * 0.3 + p.nod, r = cat ? 0.155 : 0.15;
  const middle: Pt = [neck[0] + (cat ? 0.1 : 0.12) + 0.1 * Math.max(0, p.lean), neck[1] - (cat ? 0.16 : 0.19) + 0.34 * Math.max(0, p.lean)];
  const head = ([x, y]: Pt): Pt => { const [u, v] = turned([x * r, y * r], turn); return [middle[0] + u, middle[1] + v]; };
  g.line([neck, middle], cat ? 0.15 : 0.17, c.skin);
  g.line([[neck[0] - 0.045, neck[1] - 0.1], [neck[0] + 0.105, neck[1] - 0.005]], 0.045, c.top);
  if (cat) {
    g.blob([head([-0.15, -0.55]), head([0.1, -1.55]), head([0.55, -0.72])], shade(c.hair, 0.9));
    g.dot(middle, r, c.skin);
    g.blob([head([-0.85, -0.45]), head([-0.62, -1.5]), head([-0.05, -0.85])], c.hair);
    g.blob([head([0.45, 0.05]), head([0.98, 0.05]), head([1.12, 0.35]), head([0.85, 0.62]), head([0.4, 0.55])], shade(c.skin, 1.16));
    g.blob([head([0.95, 0.08]), head([1.14, 0.06]), head([1.06, 0.24])], "#d98b8b");
    for (const y of [0.32, 0.48]) g.line([head([0.8, y]), head([0.1, y + 0.06 * (y > 0.4 ? 2.5 : -1)])], r * 0.035, shade(c.hair, 0.8));
  } else {
    g.blob([head([-0.95, -0.1]), head([-0.55, -0.85]), head([0.2, -0.95]), head([0.72, -0.45]), head([1.5, -0.12]), head([1.72, 0.18]), head([1.5, 0.5]), head([0.6, 0.72]), head([-0.3, 0.85])], c.skin);
    g.blob([head([1.42, -0.18]), head([1.74, -0.16]), head([1.78, 0.1]), head([1.5, 0.12])], INK);
    g.line([head([0.85, 0.42]), head([1.2, 0.46]), head([1.5, 0.34])], r * 0.07, shade(c.skin, 0.55));
    g.blob([head([-0.15, -0.82]), head([-0.75, -0.7]), head([-1.0, 0.15]), head([-0.75, 0.72]), head([-0.3, 0.45]), head([-0.12, -0.2])], c.hair);
  }
  if (blink) g.line([head([0.36, -0.14]), head([0.66, -0.14])], r * 0.09, INK); else g.dot(head([0.5, -0.14]), r * 0.13, INK);
}

/** Points along a bend from `a` to `d`. */
function curve(a: Pt, b: Pt, c: Pt, d: Pt): Pt[] {
  return Array.from({ length: 11 }, (_, i) => { const t = i / 10, u = 1 - t; return [0, 1].map((k) => u * u * u * a[k]! + 3 * u * u * t * b[k]! + 3 * u * t * t * c[k]! + t * t * t * d[k]!) as Pt; });
}

/** A picture of the person's own, moved as a paper puppet is: it hops along, leans, and is squashed as it lands. */
function puppet(a: Actor, s: Stood, t: number): Shape {
  const p = s.pose, now = a.moves.find((m) => t >= m.from && t < m.from + m.for);
  const going = now?.do === "walk" || now?.do === "run";
  const hop = going ? -p.feet[0]!.y - p.feet[1]!.y : 0;
  const waving = a.moves.find((m) => m.do in ARM_MOVES && t >= m.from && t < m.from + m.for);
  const lean = p.lean * 0.6 + (going ? (p.feet[0]!.x - p.feet[1]!.x) * 0.12 : 0) + (waving ? 0.14 * Math.sin((t - waving.from) * TAU * 2) * Math.min(1, (t - waving.from) * 4, (waving.from + waving.for - t) * 4) : 0);
  const h = a.size * (1 - p.squash - (now?.do === "sit" ? p.y * 0.5 : 0)), w = a.size * (a.wide ?? 1) * (1 + p.squash), f = s.left ? -1 : 1;
  const [cos, sin] = [Math.cos(f * lean), Math.sin(f * lean)];
  // Its feet are the middle of its lower edge, which is what it turns about, raised so that the lower corner stays out of the ground.
  const at: [number, number, number, number, number, number] = [f * cos, f * sin, -sin, cos, s.at.x + f * p.x * a.size - (f * cos * w) / 2 + sin * h, s.at.y - (hop - Math.min(0, p.y)) * a.size - Math.abs(sin * w) / 2 - (f * sin * w) / 2 - cos * h];
  return { picture: a.artifact ?? "", at, w, h };
}

function drawn(a: Actor, s: Stood, t: number): Shape[] {
  if (a.as === "picture") return [puppet(a, s, t)];
  const c: Record<Part, string> = { ...FIGURES.robot.colours, ...FIGURES[a.as].colours, ...a.colours };
  const g = pen(s.at, a.size, s.left);
  // Everyone blinks in their own time.
  const own = a.id.charCodeAt(a.id.length - 1) * 0.37, blink = (t + own) % 3.1 < 0.12;
  (FIGURES[a.as].legs === 4 ? beast : person)(g, a, s.pose, c, blink);
  return g.out;
}

/** One character at a moment. */
export const drawActor = (a: Actor, t: number): Shape[] => drawn(a, stood(a, t), t);
/** Where it is at a moment: in the air, when it jumps. */
export const placeAt = (a: Actor, t: number): Spot => stood(a, t).at;
/** Where a character's feet are on the stage at a moment, for a check that they stay put. */
export function feetAt(a: Actor, t: number): Spot[] {
  const s = stood(a, t);
  return s.pose.feet.map((f) => ({ x: s.at.x + (s.left ? -1 : 1) * f.x * a.size, y: s.at.y + f.y * a.size }));
}

/** Who is in front of whom: the further down the stage, the nearer. */
export const inOrder = (s: AnimState): Actor[] => [...s.actors].sort((a, b) => a.y - b.y);

/** A move on its own for a game: pictures of it on the spot, looking right, that play round and round where the move does. */
export function moveFrames(a: Actor, kind: MoveKind | "idle", count = 12): { shapes: Shape[][]; seconds: number } {
  const pace = kind === "walk" || kind === "run" ? kind : null;
  const long = pace ? (2 * STEP[kindOf(a.as)][pace]) / FIGURES[a.as][pace] : kind === "idle" ? 3 : kind === "jump" ? 1 : kind === "dance" || kind === "wave" || kind === "clap" || kind === "cheer" ? 1 : 2;
  const round = pace !== null || kind === "idle" || kind === "dance" || kind in ARM_MOVES;
  // Those that go round are taken from the middle of a long one, where it neither begins nor ends.
  const move: Move | null = kind === "idle" ? null : { id: "m1", do: kind, from: 0, for: round ? 1000 : long };
  const alone: Actor = { ...a, x: 0, y: 0, left: false, moves: move ? [move] : [] };
  const first = round ? Math.ceil(10 / long) * long : 0;
  return { shapes: Array.from({ length: count }, (_, i) => drawActor(alone, first + (long * i) / (round ? count : count - 1) * (round ? 1 : 0.999))), seconds: long };
}

/** The box a list of shapes needs, with its lines' thickness; a bend's own handles are near enough. */
export function boxOf(shapes: readonly Shape[]): { x: number; y: number; w: number; h: number } | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const take = (x: number, y: number, m = 0) => { x0 = Math.min(x0, x - m); y0 = Math.min(y0, y - m); x1 = Math.max(x1, x + m); y1 = Math.max(y1, y + m); };
  for (const s of shapes) {
    if ("picture" in s) { const [a, b, c, d, e, f] = s.at; for (const [x, y] of [[0, 0], [s.w, 0], [0, s.h], [s.w, s.h]] as Pt[]) take(a * x + c * y + e, b * x + d * y + f); continue; }
    const n = s.d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    for (let i = 0; i + 1 < n.length; i += 2) take(n[i]!, n[i + 1]!, (s.wide ?? 0) / 2);
  }
  return x0 <= x1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
