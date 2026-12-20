/**
 * Every moment of the live bar, one under another, for tests/screenshots.ts to picture on a desktop and a phone. It is
 * bundled there and run in a page that has the built app's stylesheet; it draws LiveBar itself, so no microphone, no
 * voice and no conversation are needed for the pictures. `?theme=sandstone` draws the light theme.
 */
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { LiveBar, liveLine, type LiveMoment } from "../src/components/LiveBar";

type Case = {
  title: string; moment: LiveMoment; heard?: string; needName?: boolean; awake?: boolean; level?: number;
  voice?: "you" | "agent" | null; early?: boolean;
};

const CASES: Case[] = [
  { title: "Listening: just talk", moment: "listening" },
  { title: "Listening, when the name is needed (Settings > Voice)", moment: "listening", needName: true },
  { title: "Hearing you: the line under the words runs down to when they go", moment: "hearing", heard: "What's on my calendar tomorrow afternoon?", awake: true, level: 0.55, voice: "you" },
  { title: "Still talking, and it has already started on it (early start)", moment: "hearing", heard: "What's on my calendar tomorrow afternoon?", awake: true, level: 0.45, voice: "you", early: true },
  { title: "Thinking: it went, and Autora is working on it", moment: "thinking" },
  { title: "Speaking: talk to cut in, or tap the mark", moment: "speaking", level: 0.6, voice: "agent" },
  { title: "The microphone never opened: the line is the button", moment: "stalled" },
];

const theme = new URLSearchParams(location.search).get("theme") ?? "charcoal";
document.documentElement.dataset.theme = theme;

const style = document.createElement("style");
/* Pictures, so nothing may be caught half way through coming in, and the countdown is held a third of the way down. */
style.textContent = `
  html, body, #root { height: auto !important; min-height: 0 !important; overflow: visible !important; position: static !important; }
  body { margin: 0; padding: 24px; }
  .ls-case { max-width: 760px; margin: 0 auto 22px; }
  .ls-title { display: block !important; font-size: var(--fs-sm); color: var(--text-2) !important; margin: 0 0 8px 4px; opacity: 1 !important; }
  .live-bar, .live-bar-status { animation: none !important; }
  .live-bar-send { animation-delay: -330ms !important; animation-play-state: paused !important; }
  .live-bar-ring { animation-delay: -700ms !important; animation-play-state: paused !important; }
  .live-bar-ring.is-late { animation-delay: -1500ms !important; }
  .live-bar.is-early::after { animation-delay: -700ms !important; animation-play-state: paused !important; }
  @media (max-width: 680px) { body { padding: 16px 10px; } }
`;
document.head.append(style);

const root = document.getElementById("root") ?? document.body.appendChild(document.createElement("div"));
const noop = () => undefined;
createRoot(root).render(
  h("div", { className: "ls-done" }, CASES.map((c) =>
    h("section", { key: c.title, className: "ls-case" },
      h("div", { className: "ls-title", style: { font: "500 13px system-ui, sans-serif", color: "var(--text-2)", margin: "0 0 8px 4px" } }, c.title),
      h(LiveBar, {
        moment: c.moment,
        line: liveLine(c.moment, { heard: c.heard ?? "", trouble: null, needName: Boolean(c.needName), awake: Boolean(c.awake) }),
        awake: c.awake,
        level: c.level,
        voice: c.voice ?? null,
        sendMs: c.moment === "hearing" ? 900 : 0,
        sendKey: 1,
        early: c.early,
        onCamera: noop,
        onClose: noop,
        onStop: noop,
        onRetry: noop,
      }),
    ))),
);
