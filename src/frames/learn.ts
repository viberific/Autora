import type { LessonTarget } from "../lib/learn";
import { findTarget } from "../lib/learnTarget";

/**
 * A lesson's control inside a closed-off editor (docs/LEARN.md): the page asks where the control a step names is, and is told
 * when the person uses it. Nothing here presses or changes anything. Only the window that holds this frame is answered.
 *
 * The PDF and video editors bundle it; for the Office editors it is made into a script at the top of their page (office/shims.mjs).
 */
export function answerLessons(): void {
  if (window.parent === window) return;
  let asked: { id: number; el: HTMLElement | null; at: number } | null = null;
  const say = (msg: Record<string, unknown>) => window.parent.postMessage(msg, location.origin);
  window.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== window.parent || e.origin !== location.origin) return;
    const m = e.data as { type?: unknown; id?: unknown; target?: LessonTarget } | null;
    if (!m || typeof m !== "object" || m.type !== "autora:learn-find" || typeof m.id !== "number" || !m.target || typeof m.target !== "object") return;
    const el = findTarget(m.target);
    asked = { id: m.id, el, at: Date.now() };
    const r = el?.getBoundingClientRect();
    say({ type: "autora:learn-at", id: m.id, box: r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null });
  });
  const used = (e: Event) => {
    // The page asks as long as the step lasts: nothing asked for a while is a lesson that has ended.
    if (!asked?.el || Date.now() - asked.at > 2000 || !(e.target instanceof Node) || !asked.el.contains(e.target)) return;
    say({ type: "autora:learn-used", id: asked.id });
  };
  for (const name of ["click", "input", "change", "contextmenu"] as const) document.addEventListener(name, used, true);
}
