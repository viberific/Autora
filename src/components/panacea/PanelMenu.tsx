import { holdsWords, type Panel } from "../../lib/panacea/canvas";
import { IconEdit, IconGrid, IconInfo, IconPin, IconThumbDown, IconX } from "../Icons";
import { BoardMenu, type BoardMenuItem } from "./BoardMenu";
import { PANEL_WHO, type PanelActions } from "./PanelCard";

/** What is done to several picked panels at once. */
export interface PanelsTogether { grouped: boolean; group: () => void; putAway: () => void }

/** A panel's menu; on one of `several` picked panels it is for all of them, as it is for pieces (S-C5a). */
export function PanelMenu({ panel: p, x, y, actions, several, group, onClose }: {
  panel: Panel; x: number; y: number; actions: PanelActions; several: number; group?: PanelsTogether; onClose: () => void;
}) {
  const items: BoardMenuItem[] = group && several ? [
    { label: group.grouped ? "Ungroup" : "Group", icon: <IconGrid size={15} />, act: group.group },
    { label: `Put away ${several} panels`, icon: <IconX size={15} />, act: group.putAway },
  ] : [
    { label: "Why it's here", icon: <IconInfo size={15} />, controls: () => (
      <div className="pa-why">
        <p>{p.why || "No reason was given."}</p>
        <span className="pa-why-foot"><span>{PANEL_WHO[p.by]}</span></span>
      </div>
    ) },
    ...(p.state !== "draft" ? [{ label: p.pinned ? "Unpin" : "Pin: keep it", icon: <IconPin size={15} />, act: () => actions.pin(p) }] : []),
    ...(holdsWords(p.tree) ? [{ label: p.writes === "agent" ? "You write its words" : "Let Autora write its words", icon: <IconEdit size={15} />, act: () => actions.writes(p) }] : []),
    ...(!p.pinned ? [{ label: "Not this", icon: <IconThumbDown size={15} />, act: () => actions.notThis(p) }] : []),
    { label: "Put away", icon: <IconX size={15} />, act: () => actions.close(p) },
  ];
  return <BoardMenu x={x} y={y} items={items} label={group && several ? `${several} panels` : p.title} onClose={onClose} />;
}
