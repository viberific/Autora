import { addActor, addMove, ARM_MOVES, BODY_MOVES, changeActor, changeMove, FIGURES, GOES, moveOf, MOVES, removeActor, removeMove, standsAt, timeFor, type AnimState, type MoveKind, type Spot } from "../../lib/panacea/anim";
import type { Surface } from "../../lib/panacea/canvas";
import { IconArrowRight, IconCopyPlus, IconPause, IconPlay, IconPlus, IconReload, IconTrash, IconUser } from "../Icons";
import { animHands } from "./AnimView";
import type { BoardMenuEntry, BoardMenuIcon, BoardMenuItem } from "./BoardMenu";
import type { PanaceaApi } from "./context";

/** A picture from the person's computer, kept with the chat's files as a PNG no taller than a character needs. */
async function pictureFile(session: string): Promise<{ artifact: string; name: string; wide: number } | null> {
  const input = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });
  const file = await new Promise<File | null>((resolve) => { input.onchange = () => resolve(input.files?.[0] ?? null); input.oncancel = () => resolve(null); input.click(); });
  if (!file) return null;
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1200 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  const name = file.name.replace(/\.[a-z0-9]+$/i, "");
  const res = blob && await fetch(`/api/panacea/${encodeURIComponent(session)}/deliver?name=${encodeURIComponent(name)}`, { method: "POST", headers: { "Content-Type": "image/png" }, body: blob });
  const body = res && res.ok ? (await res.json()) as { artifact?: string } : null;
  return body?.artifact ? { artifact: body.artifact, name, wide: img.width / img.height } : null;
}

/**
 * What an animation's menu has of its own, for where it was opened: what the picked character can do, and where (the place that was
 * pressed); the move that is picked; and the cast.
 */
export function animDoing(s: Surface, anim: AnimState, api: PanaceaApi): { items: BoardMenuItem[]; icons: BoardMenuIcon[] } {
  const hand = animHands(s.id);
  const spot = hand?.pressed ?? undefined;
  const who = anim.actors.find((a) => a.id === anim.sel);
  const picked = moveOf(anim, anim.selMove);
  // The stage has the keys again once the menu has gone: Space plays what was just asked for, Delete takes it away.
  const back = () => { requestAnimationFrame(() => requestAnimationFrame(() => hand?.focus())); };
  const write = (made: string | { anim: AnimState }, label: string) => { if (typeof made !== "string") api.writeAnim(s.id, made.anim, label); back(); };
  const name = who?.name ?? "";
  // The place pressed is somewhere to go only when it is not where they are.
  const far = who && spot ? Math.hypot(spot.x - standsAt(who, anim.long).x, spot.y - standsAt(who, anim.long).y) > who.size * 0.5 : false;
  const does = (kind: MoveKind, to?: Spot): BoardMenuEntry => ({
    label: to ? `${MOVES[kind]} here` : MOVES[kind], heading: to ? "To the place you pressed" : kind in ARM_MOVES ? "While doing that" : "Next",
    ...(to ? { icon: <IconArrowRight size={15} /> } : {}),
    act: () => write(addMove(anim, who!.id, { do: kind, ...(to ? { to } : {}), ...(kind in ARM_MOVES && hand && hand.at < anim.long ? { from: Math.round(hand.at * 10) / 10 } : {}) }), `${name}: ${MOVES[kind].toLowerCase()}`),
  });
  const add = (as: string, more: { artifact?: string; wide?: number; name?: string } = {}) => write(addActor(anim, { as, ...(spot && !who ? spot : {}), ...more }), `Added ${FIGURES[as as keyof typeof FIGURES].label.toLowerCase()}`);

  const items: BoardMenuItem[] = [
    ...(who ? [{ label: `${name} does`, icon: <IconPlay size={15} />, items: [
      ...(far ? GOES.map((k) => does(k, spot)) : []), ...(Object.keys(BODY_MOVES) as MoveKind[]).map((k) => does(k)), ...(Object.keys(ARM_MOVES) as MoveKind[]).map((k) => does(k)),
    ] }] : []),
    ...(picked ? [{ label: `This ${MOVES[picked.move.do].toLowerCase()}`, icon: <IconReload size={15} />, items: [
      { label: "At its own pace", act: () => write(changeMove(anim, picked.move.id, { for: timeFor(picked.actor, picked.move.do, standsAt(picked.actor, picked.move.from), picked.move.to) }), "Gave a move its own pace") },
      ...(Object.keys(picked.move.do in ARM_MOVES ? ARM_MOVES : BODY_MOVES) as MoveKind[]).map((k): BoardMenuEntry => ({ label: MOVES[k], heading: "Change to", on: k === picked.move.do, act: () => write(changeMove(anim, picked.move.id, { do: k }), `Changed a move to ${MOVES[k].toLowerCase()}`) })),
      { label: "Delete this move", icon: <IconTrash size={15} />, sep: true, keys: "Delete", act: () => write({ anim: removeMove(anim, picked.move.id) }, "Took away a move") },
    ] }] : []),
    { label: "Characters", icon: <IconUser size={15} />, items: [
      ...(Object.keys(FIGURES) as Array<keyof typeof FIGURES>).filter((k) => k !== "picture").map((k): BoardMenuEntry => ({ label: FIGURES[k].label, heading: "Add", icon: <IconPlus size={15} />, act: () => add(k) })),
      { label: "A picture of yours…", heading: "Add", icon: <IconPlus size={15} />, act: () => { void pictureFile(api.sessionId).then((p) => { if (p) add("picture", p); }).catch(() => undefined); } },
      ...(who ? [
        { label: "Turn round", heading: name, icon: <IconReload size={15} />, act: () => write(changeActor(anim, who.id, { left: !who.left }), `Turned ${name} round`) },
        { label: "Another the same", heading: name, icon: <IconCopyPlus size={15} />, act: () => {
          const made = addActor(anim, { ...who, name: undefined, x: who.x + who.size * 0.5, y: who.y, colours: who.colours });
          write(made, `Added another ${name}`);
        } },
        { label: `Delete ${name}`, heading: name, icon: <IconTrash size={15} />, keys: "Delete", act: () => write({ anim: removeActor(anim, who.id) }, `Took away ${name}`) },
      ] : []),
    ] },
  ];
  const icons: BoardMenuIcon[] = [
    ...(anim.actors.length ? [{ label: hand?.playing ? "Stop" : "Play", icon: hand?.playing ? <IconPause size={16} /> : <IconPlay size={16} />, act: () => { hand?.play(); back(); } }] : []),
    { label: "Characters", icon: <IconUser size={16} />, act: () => undefined, opens: "Characters" },
    ...(who ? [{ label: `${name} does`, icon: <IconArrowRight size={16} />, act: () => undefined, opens: `${name} does` }] : []),
  ];
  return { items, icons };
}
