import { useEffect, useRef, useState } from "react";
import { IconCheck } from "./Icons";
import type { TurnRoute } from "../lib/derive";

/** The person's choice for a chat: a thinking level, or "off" (Fast). Null is Automatic (server/router.ts). */
export type EffortSetting = "low" | "medium" | "high" | "off";

/** The gear in one short word, for a narrow header. */
const SHORT: Record<string, string> = { fast: "Fast", light: "Low", standard: "Think", deep: "Hard" };

const LEVELS: { id: EffortSetting | null; label: string; blurb: string }[] = [
  { id: null, label: "Auto", blurb: "Picks Fast or how hard to think for each message, and thinks harder when the work turns out harder." },
  { id: "off", label: "Fast", blurb: "No thinking. Quickest replies." },
  { id: "low", label: "Low", blurb: "Thinks a little." },
  { id: "medium", label: "Medium", blurb: "Good work without a long wait." },
  { id: "high", label: "High", blurb: "Thinks longest. For hard problems." },
];

/**
 * How hard the model thinks in this chat, in the header beside the chat's other choices. On Auto (the default) it says
 * what Automatic chose for the newest message, and why on hover: "Auto · Fast", "Auto · Thinking hard". A level chosen
 * here holds for every message in the chat until Auto is chosen again. Saying "think hard" or "quickly" in a message
 * steers Auto for that message alone.
 */
export function EffortPill({ effort, route, onChange, compact = false }: {
  effort: EffortSetting | null;
  /** What Automatic chose for the newest turn (derive's `route`). */
  route: TurnRoute | null;
  onChange: (effort: EffortSetting | null) => void;
  /** No room in the header: one short word for what it is doing ("Think"), the rest on hover. It gives way before the
      permissions pill does. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const shown = LEVELS.find((l) => l.id === effort) ?? LEVELS[0];
  const auto = shown.id === null;
  const chose = auto && route && !route.pinned ? route.label : "";
  const full = chose ? `Auto · ${chose}` : shown.label;
  const text = compact ? (chose && route ? SHORT[route.gear] ?? shown.label : shown.label) : full;
  const why = auto
    ? route && !route.pinned ? `Auto chose ${route.label} for the ${route.live ? "message it is working on" : "last message"}: ${route.reason}.` : "Auto: picks Fast or how hard to think for each message."
    : `Thinking: ${shown.label}, for every message in this chat.`;
  return (
    <div className="effort-wrap" ref={wrap}>
      <button
        type="button"
        className={`effort-pill${open ? " open" : ""}${auto && route?.live ? " is-live" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Thinking: ${full}`}
        title={`${why} Press to change.`}
        onClick={() => setOpen((o) => !o)}
      >
        {text}
      </button>
      {open && (
        <div className="effort-menu" role="menu">
          {LEVELS.map((l) => (
            <button
              key={l.id ?? "auto"}
              type="button"
              role="menuitemradio"
              aria-checked={l.id === shown.id}
              className={`effort-option${l.id === shown.id ? " on" : ""}`}
              onClick={() => { onChange(l.id); setOpen(false); }}
            >
              <span className="effort-option-top"><span>{l.label}</span>{l.id === shown.id && <IconCheck size={13} />}</span>
              <span className="effort-option-blurb">{l.id === null && chose ? `${l.blurb} Now: ${chose}, ${route?.reason}.` : l.blurb}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
