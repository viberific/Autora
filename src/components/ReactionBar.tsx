import { memo, useCallback, useEffect, useRef, useState } from "react";
import { REACTION_FACES, type ReactionFace } from "../lib/types";
import { IconThumbDown, IconThumbUp } from "./Icons";

/** What each face is called, for a screen reader and a hover. */
export const FACE_LABEL: Record<ReactionFace, string> = {
  thumbs_up: "Thumbs up: it worked",
  thumbs_down: "Thumbs down: it did not work",
  happy: "Happy",
  sad: "Sad",
  angry: "Angry",
};

/** The face itself. A thumb is the app's own glyph; a mood is its emoji, which every phone and desktop draws. */
export function Face({ face, size = 13 }: { face: ReactionFace; size?: number }) {
  if (face === "thumbs_up") return <IconThumbUp size={size} />;
  if (face === "thumbs_down") return <IconThumbDown size={size} />;
  const glyph = face === "happy" ? "\u{1F642}" : face === "sad" ? "\u{1F614}" : "\u{1F621}";
  return <span className="react-emoji" aria-hidden="true">{glyph}</span>;
}

/** One reaction standing on a message: the face, and who put it there (the person's or the agent's). */
export type Standing = { by: "user" | "agent"; face: ReactionFace };

/**
 * The reactions on one message, and the way to add or take one back.
 *
 * The person's reaction goes on a reply; the agent's goes on what the person said. `by` says whose picker this is, so a
 * reply shows the person's faces and the person's own message shows the agent's. Existing reactions are drawn whether
 * or not a picker is offered (a reaction from the other side is still worth seeing).
 */
export const ReactionBar = memo(function ReactionBar({
  reactions,
  by,
  onReact,
  compact,
}: {
  reactions: readonly Standing[];
  /** Whose reaction this bar adds: the person's on a reply, the agent's on the person's message. */
  by: "user" | "agent";
  /** Put a face on, or null to take it back. Absent: the bar only shows what is there. */
  onReact?: (face: ReactionFace | null) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  /* A click anywhere else closes the picker: the same rule every other popover here follows. */
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  const mine = reactions.find((r) => r.by === by);
  const theirs = reactions.filter((r) => r.by !== by);
  /* The hook runs before the early return below: a conditional hook breaks the order between renders. */
  const pick = useCallback((face: ReactionFace) => {
    onReact?.(mine?.face === face ? null : face);
    setOpen(false);
  }, [mine?.face, onReact]);
  if (!onReact && reactions.length === 0) return null;
  /* A chip says who put it there: the agent's is `is-agent`, the person's is `is-user` (and `is-mine` when it is the
     one this bar can take back). */
  const chip = (r: Standing, clickable: boolean) => {
    const cls = `react-chip is-${r.by}${r.by === by && onReact ? " is-mine" : ""}${r.by === by && onReact && mine?.face === r.face ? ` is-${r.face}` : ""}`;
    const label = r.by === "agent" ? `Autora reacted: ${FACE_LABEL[r.face]}` : `You reacted: ${FACE_LABEL[r.face]}`;
    return clickable && onReact ? (
      <button
        key={`${r.by}-${r.face}`}
        type="button"
        className={cls}
        onClick={() => onReact(null)}
        title={`${label} (click to take it back)`}
        aria-label={`Take back: ${FACE_LABEL[r.face]}`}
        aria-pressed="true"
      >
        <Face face={r.face} />
      </button>
    ) : (
      <span key={`${r.by}-${r.face}`} className={cls} title={label}>
        <Face face={r.face} />
      </span>
    );
  };
  return (
    <span className={`react-bar ${compact ? "is-compact" : ""}`.trim()} ref={box}>
      {theirs.map((r) => chip(r, false))}
      {mine && chip(mine, true)}
      {onReact && (
        <span className="react-add">
          <button
            type="button"
            className={`msg-tool react-plus ${open ? "is-open" : ""}`.trim()}
            onClick={() => setOpen((v) => !v)}
            title={mine ? "Change your reaction" : "React to this message"}
            aria-label={mine ? "Change your reaction" : "React to this message"}
            aria-expanded={open}
          >
            <span aria-hidden="true">{"\u{1F642}"}</span>
          </button>
          {open && (
            <span className="react-picker" role="group" aria-label="Pick a reaction">
              {REACTION_FACES.map((face) => (
                <button
                  key={face}
                  type="button"
                  className={`react-pick ${mine?.face === face ? "is-on" : ""}`.trim()}
                  onClick={() => pick(face)}
                  title={FACE_LABEL[face]}
                  aria-label={FACE_LABEL[face]}
                  aria-pressed={mine?.face === face}
                >
                  <Face face={face} size={15} />
                </button>
              ))}
            </span>
          )}
        </span>
      )}
    </span>
  );
});
