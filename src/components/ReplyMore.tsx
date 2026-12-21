import { useState } from "react";
import { Markdown } from "./Markdown";
import { IconChevron } from "./Icons";

/**
 * Talk mode's second layer under a reply: what was written, under the line that was said (turn.agent.detail).
 *
 * Folded behind "more", like the reasoning above it, because the line said is the answer and this is for whoever wants
 * the rest; it is never read out (the speaker under the reply reads the line alone). With no line said for it, it is
 * the reply, and shows open as one.
 */
export function ReplyMore({ detail, alone }: { detail: string; alone: boolean }) {
  const [open, setOpen] = useState(false);
  if (alone) return <div className="msg-text is-md"><Markdown text={detail} /></div>;
  return (
    <>
      <button
        type="button"
        className={`reason-toggle msg-more ${open ? "open" : ""}`.trim()}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <IconChevron size={11} />
        {open ? "less" : "more"}
      </button>
      {open && <div className="msg-text is-md msg-detail"><Markdown text={detail} /></div>}
    </>
  );
}
