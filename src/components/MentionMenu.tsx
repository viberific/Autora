import { Fragment, useEffect, useRef } from "react";
import type { Mentionable } from "../lib/mentions";

const GROUP = { agent: "Agents", piece: "On the canvas", file: "Files", notebook: "Notebooks" } as const;

/**
 * What an "@" in the box could mean, above it: an agent, a piece on the canvas, a saved file or a notebook. Arrow keys
 * move, Enter or Tab picks, Escape puts it away; the keys are handled by the box, since that is where focus stays. Looks
 * like the slash menu on purpose.
 */
export function MentionMenu({
  offered, active, onPick, onHover,
}: {
  offered: Mentionable[];
  active: number;
  onPick: (picked: Mentionable) => void;
  onHover: (index: number) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, offered.length]);
  if (offered.length === 0) return null;
  const mixed = new Set(offered.map((o) => o.kind)).size > 1;
  return (
    <div ref={menu} className="slash-menu" role="listbox" aria-label={mixed ? "Mentions" : GROUP[offered[0].kind]}>
      {offered.map((o, index) => (
        <Fragment key={`${o.kind}:${o.id}`}>
          {mixed && o.kind !== offered[index - 1]?.kind && <div className="slash-group" role="presentation">{GROUP[o.kind]}</div>}
          <button
            type="button"
            role="option"
            aria-selected={index === active}
            className={`slash-item ${index === active ? "on" : ""}`}
            // Keep focus in the box: a mousedown on a button would take it.
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => onHover(index)}
            onClick={() => onPick(o)}
          >
            <span className="slash-name">{o.kind === "agent" ? "@" : ""}{o.name}</span>
            <span className="slash-hint">{o.role}</span>
          </button>
        </Fragment>
      ))}
    </div>
  );
}
