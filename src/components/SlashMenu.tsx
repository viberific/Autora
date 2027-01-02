import { Fragment, useEffect, useRef } from "react";
import type { Choice, Command } from "../lib/commands";
import type { Referable } from "../lib/filerefs";
import { sizeLabel } from "../lib/attachments";
import { IconFile } from "./Icons";

/** One row of the menu: a slash command, or a saved file to reference. */
export type SlashItem =
  | { kind: "command"; command: Command }
  | { kind: "file"; file: Referable }
  /** One of a command's choices: a model after /model, a level after /thinking. */
  | { kind: "choice"; command: Command; choice: Choice };

/**
 * What a "/" in the box could mean, above it: the commands a draft starting with "/" could be, then the saved files
 * whose names fit the word after the slash (lib/filerefs.ts).
 *
 * Arrow keys move, Enter or Tab picks, Escape puts it away; the keys are
 * handled by the box, since that is where focus stays.
 */
export function SlashMenu({
  items, active, onPick, onHover,
}: {
  items: SlashItem[];
  active: number;
  onPick: (item: SlashItem) => void;
  onHover: (index: number) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  // The list can be taller than the menu (every command, then files): keep the highlighted row in view as the arrows move it.
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, items.length]);
  if (items.length === 0) return null;
  const firstFile = items.findIndex((i) => i.kind === "file");
  const choosing = items[0]?.kind === "choice" ? items[0].command : null;
  const label = choosing ? (choosing.choices === "models" ? "Models" : "Thinking") : firstFile < 0 ? "Commands" : firstFile === 0 ? "Files" : "Commands and files";
  return (
    <div ref={menu} className="slash-menu" role="listbox" aria-label={label}>
      {items.map((item, index) => (
        <Fragment key={item.kind === "command" ? `c:${item.command.id}` : item.kind === "choice" ? `o:${item.choice.value}` : `f:${item.file.id}`}>
          {/* Only between commands and files: a menu of files alone needs no heading. */}
          {index === firstFile && index > 0 && <div className="slash-group" role="presentation">Files</div>}
          <button
            type="button"
            role="option"
            aria-selected={index === active}
            className={`slash-item${item.kind === "choice" ? " is-choice" : ""} ${index === active ? "on" : ""}`}
            // Keep focus in the box: a mousedown on a button would take it.
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => onHover(index)}
            onClick={() => onPick(item)}
          >
            {item.kind === "command" ? (
              <>
                <span className="slash-name">/{item.command.name}{item.command.arg && <em> {item.command.arg}</em>}</span>
                <span className="slash-hint">{item.command.hint}</span>
              </>
            ) : item.kind === "choice" ? (
              <>
                <span className="slash-name">{item.choice.label}</span>
                <span className="slash-hint">{item.choice.hint}</span>
              </>
            ) : (
              <>
                <span className="slash-file"><IconFile size={14} /><span>{item.file.name}</span></span>
                <span className="slash-hint">{sizeLabel(item.file.size)}</span>
              </>
            )}
          </button>
        </Fragment>
      ))}
    </div>
  );
}
