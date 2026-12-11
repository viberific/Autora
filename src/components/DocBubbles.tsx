import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { askLine, replyLine } from "../lib/docBubbles";

/**
 * The conversation while a document has the whole of a phone's screen (docs/PANACEA-SPEC.md, S-F6; the person,
 * 2026-12-11). There is no button over the page: the document's own menu (a press and hold) asks Autora. What is said
 * shows over the page for a few seconds and fades, Autora's replies at the bottom left and the person's asks at the bottom
 * right, as in a conversation; both stay in the conversation, where they are when the document leaves full screen. The
 * bubbles take no touches, so the page under them is never covered for a finger.
 */
const SHOWN_MS = 5200;

function usePassing(text: string, line: (t: string) => string, settleMs: number) {
  const [shown, setShown] = useState<{ text: string; on: boolean }>({ text: "", on: false });
  // What was said before the document went full screen is not news.
  const seen = useRef(line(text));
  useEffect(() => {
    const next = line(text);
    if (!next || next === seen.current) return;
    let hide = 0;
    // A reply being streamed would otherwise flash half a word: it waits for the words to settle.
    const settle = window.setTimeout(() => {
      seen.current = next;
      setShown({ text: next, on: true });
      hide = window.setTimeout(() => setShown((was) => ({ ...was, on: false })), SHOWN_MS);
    }, settleMs);
    return () => { window.clearTimeout(settle); window.clearTimeout(hide); };
  }, [text, line, settleMs]);
  return shown;
}

/** How far the bottom of what can be seen is above the bottom of the page: the keyboard, when it is up. */
function useKeyboardLift() {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const measure = () => setLift(Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height))));
    measure();
    vv.addEventListener("resize", measure);
    vv.addEventListener("scroll", measure);
    return () => { vv.removeEventListener("resize", measure); vv.removeEventListener("scroll", measure); };
  }, []);
  return lift;
}

export function DocBubbles({ say, ask }: {
  /** What Autora last said, as written. */
  say: string;
  /** What the person last asked, as sent. */
  ask: string;
}) {
  const reply = usePassing(say, replyLine, 450);
  const mine = usePassing(ask, askLine, 0);
  const lift = useKeyboardLift();
  return createPortal(
    <div className="doc-bubbles" style={{ bottom: lift }} aria-live="polite">
      {/* The ask over the reply, as they came: the newest is the lowest. */}
      {mine.text && <p className={`doc-bubble is-you${mine.on ? " is-on" : ""}`} aria-hidden={!mine.on || undefined}>{mine.text}</p>}
      {reply.text && <p className={`doc-bubble is-autora${reply.on ? " is-on" : ""}`} aria-hidden={!reply.on || undefined}>{reply.text}</p>}
    </div>,
    document.body,
  );
}
