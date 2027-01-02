/**
 * What the agent does with an animation on the canvas (`panacea_animate`): a list of changes in words, carried out by the same functions
 * the person's own hands use (src/lib/panacea/anim.ts). The stage is drawn, and its files are made, in the page.
 */
import { actorOf, addActor, addMove, changeActor, changeMove, moveOf, removeActor, removeMove, setStage, type AnimState, type Spot } from "../src/lib/panacea/anim";

type Op = Record<string, unknown>;
/** The picture a `file` names, kept as an artifact. */
type Picture = (file: unknown) => { artifact: string; name: string; wide: number };

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Each change in turn; one that cannot be made is said, with its place in the list, and none of them is kept. */
export function animate(start: AnimState, ops: readonly unknown[], picture: Picture): { anim: AnimState; done: string[] } | string {
  let s = start;
  const done: string[] = [];
  for (const [i, raw] of ops.entries()) {
    const op = (raw && typeof raw === "object" ? raw : {}) as Op;
    const kind = String(op.op ?? "");
    const no = (why: string) => `op ${i + 1} (${kind || "?"}): ${why}`;
    const who = () => actorOf(s, op.who);
    const nobody = no(`there is no character "${String(op.who ?? "")}": ${s.actors.map((a) => `${a.id} ${a.name}`).join(", ") || "add one first"}.`);
    const place = op.to as Partial<Spot> | undefined;
    const to = place && typeof place === "object" ? { x: num(place.x), y: num(place.y) } : undefined;
    let made: string | { anim: AnimState };
    let said = "";
    if (kind === "add") {
      const own = op.as === "picture" ? picture(op.file) : null;
      const r = addActor(s, { as: String(op.as ?? ""), name: typeof op.name === "string" ? op.name : own?.name, x: num(op.x), y: num(op.y), size: num(op.size), left: op.left === true, colours: op.colours, ...(own ? { artifact: own.artifact, wide: own.wide } : {}) });
      made = r;
      if (typeof r !== "string") said = `added ${r.actor.id} "${r.actor.name}"`;
    } else if (kind === "do") {
      const a = who();
      if (!a) return nobody;
      // A place may give one of the two: along the ground it stands on, or straight up and down.
      const r = addMove(s, a.id, { do: String(op.what ?? ""), from: num(op.from), for: num(op.for), ...(to ? { to: { x: to.x ?? a.x, y: to.y ?? a.moves.reduce((y, m) => m.to?.y ?? y, a.y) } } : {}) });
      made = r;
      if (typeof r !== "string") said = `${a.name} ${r.move.do} ${r.move.from}-${Math.round((r.move.from + r.move.for) * 100) / 100} s (${r.move.id})`;
    } else if (kind === "change") {
      const found = op.move === undefined ? null : moveOf(s, op.move);
      if (op.move !== undefined && !found) return no(`there is no move "${String(op.move)}".`);
      const a = found ? null : who();
      if (!found && !a) return nobody;
      made = found
        ? changeMove(s, found.move.id, { from: num(op.from), for: num(op.for), ...(op.what === undefined ? {} : { do: String(op.what) }), ...(to ? { to: { x: to.x ?? found.move.to?.x ?? found.actor.x, y: to.y ?? found.move.to?.y ?? found.actor.y } } : {}) })
        : changeActor(s, a!.id, op);
      said = `changed ${found ? found.move.id : a!.name}`;
    } else if (kind === "remove") {
      const found = op.move === undefined ? null : moveOf(s, op.move);
      const a = op.move === undefined ? who() : null;
      if (!found && !a) return op.move === undefined ? nobody : no(`there is no move "${String(op.move)}".`);
      made = { anim: found ? removeMove(s, found.move.id) : removeActor(s, a!.id) };
      said = `took away ${found ? found.move.id : a!.name}`;
    } else if (kind === "stage") {
      made = setStage(s, op);
      said = "set the stage";
    } else return no("op is add, do, change, remove or stage.");
    if (typeof made === "string") return no(made);
    s = made.anim;
    done.push(said);
  }
  // What is picked is the person's.
  return { anim: { ...s, sel: s.actors.some((a) => a.id === start.sel) ? start.sel : undefined, selMove: moveOf(s, start.selMove) ? start.selMove : undefined }, done };
}
