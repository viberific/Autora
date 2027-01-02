import { useState } from "react";
import { IconX } from "./Icons";
import { sendWords } from "../lib/sendWords";

const TEMPLATES: Array<{ name: string; prompt: string }> = [
  { name: "Landing page", prompt: "Build a clean, responsive landing page: hero with a headline and call to action, three feature blocks, a testimonial, pricing, and a footer. Plain HTML and CSS unless I say otherwise. Ask me for the product's name and what it does if you need it." },
  { name: "Dashboard", prompt: "Build a responsive dashboard: a sidebar, summary cards, two charts and a table with sorting and search, using sample data I can later replace. Make it work on a phone too." },
  { name: "To-do app", prompt: "Build a to-do app: add, check off, edit and delete tasks, filter by all, active and done, kept in the browser's storage so it survives a reload. Make it work well on a phone." },
  { name: "Portfolio", prompt: "Build a personal portfolio site: an intro, a grid of project cards, an about section and a contact form. Light and dark themes. Ask me for my name and projects if you need them." },
  { name: "Blog", prompt: "Build a small blog: an index of posts, a post page, and three sample posts written in Markdown files I can edit. Readable typography, and good on a phone." },
  { name: "Form with validation", prompt: "Build a multi-step sign-up form with live validation, clear error messages, a progress indicator, and a summary page before submitting. Accessible with the keyboard." },
];

/** Starting points: each is a message to the agent, sent as if typed. */
export function TemplatesPanel({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const [sent, setSent] = useState<string | null>(null);
  const start = (t: (typeof TEMPLATES)[number]) => {
    setSent(t.name);
    void sendWords(sessionId, t.prompt).then(onClose);
  };
  return (
    <div className="shot-panel">
      <div className="shot-panel-head">
        <strong>Start from a template</strong>
        <button className="shot-tool" onClick={onClose} aria-label="Close templates"><IconX size={13} /></button>
      </div>
      <div className="shot-panel-list">
        {TEMPLATES.map((t) => (
          <button key={t.name} className="shot-panel-row" disabled={sent !== null} onClick={() => start(t)} title={t.prompt}>
            <span>{t.name}</span><em>{t.prompt.slice(0, 80)}…</em>
          </button>
        ))}
      </div>
    </div>
  );
}
