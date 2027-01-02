import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LessonState, LessonStep } from "../lib/learn";
import { FrameFinder } from "../lib/learnFrames";
import { findTarget } from "../lib/learnTarget";
import { raise } from "../lib/topLayer";
import { IconX } from "./Icons";

/**
 * Learn mode's guide (docs/LEARN.md): the control the current step names is ringed, with a card saying what to do and why,
 * and it waits until the person has used that control before moving on. Nothing here presses anything: the person does the
 * work and the agent coaches.
 *
 * A control inside an editor's frame is ringed the same way (src/lib/learnFrames.ts). Where it cannot be found (a tool in a
 * closed panel), there is no ring -- the card says it in words and moves on with Next, rather than pointing at a guess. "Do this
 * one for me" asks the agent to do that one step at speed.
 */
const LOOK_MS = 250;
const USES = ["click", "input", "change", "contextmenu"] as const;
const SETTLE_MS = 180;
const CARD = { width: 300, gap: 12, edge: 12 };

interface Box { left: number; top: number; width: number; height: number }

export function LearnGuide({
  state, sessionId, onDoForMe,
}: {
  state: LessonState | null;
  sessionId: string | null;
  /** Ask the agent to do one step for the person (a message in the chat). */
  onDoForMe: (text: string) => void;
}) {
  const [box, setBox] = useState<Box | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const done = useRef<(e?: Event) => void>(() => undefined);
  const reported = useRef("");
  const lessonId = state?.lesson.id ?? null;
  const index = state?.index ?? 0;
  /* The lesson is read off the log again with every event, so its step is a new object each time. The same step has to stay the same one:
     a step done while Autora was still writing was dropped with the wait it was in (below), and the lesson stood still. */
  const words = JSON.stringify(state?.lesson.steps[index] ?? null);
  const step = useMemo(() => JSON.parse(words) as LessonStep | null, [words]);

  const report = useCallback((how: "done" | "skipped" | "agent") => {
    if (!sessionId || !lessonId) return;
    const key = `${lessonId}:${index}`;
    if (reported.current === key) return;
    reported.current = key;
    void fetch(`/api/sessions/${sessionId}/learn`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lesson: lessonId, index, how }),
    }).catch(() => { reported.current = ""; });
  }, [sessionId, lessonId, index]);

  const leave = useCallback(() => {
    if (!sessionId || !lessonId) return;
    void fetch(`/api/sessions/${sessionId}/learn`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lesson: lessonId, end: true }),
    }).catch(() => undefined);
  }, [sessionId, lessonId]);

  // Where the control is now: asked again as the page changes, since a panel opens and a window moves.
  useEffect(() => {
    target.current = null;
    setBox(null);
    if (!step?.target) return;
    const inFrames = step.target.piece ? null : new FrameFinder(step.target, () => done.current());
    let watched: Document | null = null;
    const used = (e: Event) => done.current(e);
    const watch = (doc: Document | null) => {
      if (doc === watched) return;
      for (const name of USES) { watched?.removeEventListener(name, used, true); doc?.addEventListener(name, used, true); }
      watched = doc;
    };
    const look = () => {
      const el = findTarget(step.target), framed = el ? null : inFrames?.look() ?? null;
      target.current = el ?? framed?.el ?? null;
      watch(framed?.el?.ownerDocument ?? null);
      if (!el && !framed) { setBox((b) => (b ? null : b)); return; }
      const r = framed?.box ?? el!.getBoundingClientRect();
      setBox((b) => (b && b.left === r.left && b.top === r.top && b.width === r.width && b.height === r.height
        ? b : { left: r.left, top: r.top, width: r.width, height: r.height }));
    };
    look();
    const timer = window.setInterval(look, LOOK_MS);
    return () => { window.clearInterval(timer); watch(null); inFrames?.stop(); };
  }, [step]);

  /* A control in an open menu: the menu is above everything on the page, so the ring goes above the menu. */
  const guide = useRef<HTMLDivElement>(null);
  const over = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const menu = box ? target.current?.closest("[popover]") ?? null : null;
    if (menu && menu !== over.current && guide.current) raise(guide.current);
    over.current = menu;
  }, [box]);

  // The person uses the control: the step is done once what they pressed has had a moment to open what it opens.
  useEffect(() => {
    if (!step?.target) return;
    let wait = 0;
    const finish = () => {
      window.clearTimeout(wait);
      wait = window.setTimeout(() => report("done"), SETTLE_MS);
    };
    /** With an event, whether it was on the control; without one, a closed-off editor has said the person used it. */
    const used = (e?: Event) => {
      if (!e) { finish(); return; }
      const el = target.current;
      if (!el || !e.target || !el.contains(e.target as Node)) return;
      // A piece is done when its menu opens on it, not on any click inside it: a right-click, or its "⋯".
      if (step.target?.piece && (e.type === "input" || e.type === "change" || (e.type === "click" && !(e.target instanceof Element && e.target.closest("[aria-haspopup]"))))) return;
      finish();
    };
    done.current = used;
    // A right-click counts as using it too: a step that says "open its menu" is done when the menu opens (S-G5, AG-3).
    for (const name of USES) document.addEventListener(name, used, true);
    return () => {
      window.clearTimeout(wait);
      done.current = () => undefined;
      for (const name of USES) document.removeEventListener(name, used, true);
    };
  }, [step, report]);

  if (!state || !step) return null;
  const total = state.lesson.steps.length;
  const found = box !== null;

  // The card sits beside the ring, inside the window; with no ring it rests at the foot of the page.
  const card: { left: number; top: number } | null = (() => {
    if (!box) return null;
    const room = { w: window.innerWidth, h: window.innerHeight };
    const left = Math.min(Math.max(CARD.edge, box.left + box.width / 2 - CARD.width / 2), room.w - CARD.width - CARD.edge);
    const below = box.top + box.height + CARD.gap;
    const top = below + 150 < room.h ? below : Math.max(CARD.edge, box.top - CARD.gap - 150);
    return { left, top };
  })();

  return createPortal(
    <div ref={guide} className="learn-guide" data-learn-guide="" role="region" aria-label="Lesson">
      {box && <i className="learn-ring" style={{ left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8 }} aria-hidden="true" />}
      <div className={`learn-card${card ? "" : " is-docked"}`} style={card ? { left: card.left, top: card.top, width: CARD.width } : undefined}>
        <div className="learn-card-head">
          <b>{state.lesson.title}</b>
          <span className="learn-count">{index + 1} of {total}</span>
          <button type="button" className="btn-x learn-x" aria-label="End the lesson" onClick={leave}><IconX size={13} /></button>
        </div>
        <p className="learn-say">{step.say}</p>
        <div className="learn-actions">
          {!found && <button type="button" className="learn-next" onClick={() => report("done")}>{index + 1 < total ? "Next" : "Done"}</button>}
          {found && <button type="button" className="learn-skip" onClick={() => report("skipped")}>Skip</button>}
          <button type="button" className="learn-skip" onClick={() => { report("agent"); onDoForMe(`Do this step for me: ${step.say}`); }}>Do this one for me</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
