import { useCallback, useState, type ReactNode } from "react";
import { IconGrid, IconSparkle, IconTerminal } from "../Icons";
import { workIcon } from "../panacea/workIcon";
import { Unread } from "../Unread";
import { readJson, useRead } from "../../lib/poll";

type WindowKey = "widgets" | "browser" | "app" | "pdf" | "video" | "studio" | "panacea" | "pages" | "sheets" | "slides" | "cad" | "game" | "photo" | "terminal";

type ToolsState = {
  config: Record<WindowKey, { enabled: boolean }>;
  /** Which windows have their editor built into this server; a window absent from it is taken as built. */
  installed?: Partial<Record<WindowKey, boolean>>;
  groups: { group: string; available: boolean; enabled: boolean; detail: string }[];
};

/** The icon is the one its pieces have on the canvas. `also`: the editors one switch stands for (a PDF is part of Documents, docs/PANACEA-SPEC.md, S-D4). */
const WINDOWS: { key: WindowKey; name: string; icon: ReactNode; what: string; also?: WindowKey[] }[] = [
  {
    key: "widgets",
    name: "Explainers",
    icon: workIcon("widget", 18),
    what: "Explanations you can play with: a mechanism you turn, a graph you drag.",
  },
  {
    key: "browser",
    name: "Web",
    icon: workIcon("browser", 18),
    what: "A real browser Autora uses for you. Watch it work, or take over.",
  },
  {
    key: "app",
    name: "Apps & code",
    icon: workIcon("app", 18),
    what: "Websites and apps Autora builds, running beside the chat to click through and comment on.",
  },
  {
    key: "video",
    name: "Video",
    icon: workIcon("video", 18),
    what: "A video editor. Autora does the cutting, titles and subtitles while you direct, or cut it yourself.",
  },
  {
    key: "studio",
    name: "Music",
    icon: workIcon("studio", 18),
    what: "Instruments, drums, a piano roll and a mixer. Write the tune, and have Autora fix timing and balance; the music stays yours.",
  },
  {
    key: "panacea",
    name: "Canvas",
    icon: <IconGrid size={18} />,
    what: "Photos, tables, charts, boards and flowcharts on the canvas, with controls that come when the work needs them.",
  },
  {
    key: "pages",
    name: "Documents",
    icon: workIcon("pages", 18),
    what: "Word documents and PDFs: write, edit, fill in, sign, mark up and redact, by hand or by asking.",
    also: ["pdf"],
  },
  {
    key: "sheets",
    name: "Spreadsheets",
    icon: workIcon("sheets", 18),
    what: "Excel workbooks with tables, formulas and charts. Edit the cells yourself, or ask for what you need.",
  },
  {
    key: "slides",
    name: "Presentations",
    icon: workIcon("slides", 18),
    what: "PowerPoint decks. Autora designs and edits the slides; change any of them yourself.",
  },
  {
    key: "terminal",
    name: "Shell commands",
    icon: <IconTerminal size={18} />,
    what: "Commands Autora runs on this server to get things done. Each one is in the chat, with its output.",
  },
  {
    key: "cad",
    name: "3D",
    icon: workIcon("cad", 18),
    what: "3D models, built by asking or by pushing and pulling the same model by hand, and checked for printing.",
  },
  {
    key: "game",
    name: "Games",
    icon: workIcon("game", 18),
    what: "A game editor. Autora does the wiring, physics and events; the idea, the story and the look stay yours.",
  },
  {
    key: "photo",
    name: "Images",
    icon: workIcon("photo", 18),
    what: "A photo editor with layers, masks, brushes and PSD files. Autora does the cut-outs and retouching; the look stays yours.",
  },
];

/**
 * Tools: what can be made on the canvas, each switched on or off. Off takes its tools
 * away from the agent from the next turn and tells it so.
 */
export function ToolsPage() {
  const [state, setState] = useState<ToolsState | null>(null);
  const [busy, setBusy] = useState<WindowKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  const adopt = useCallback((body: any) => {
    if (body?.tools?.config) setState(body.tools as ToolsState);
  }, []);

  const { unread, again } = useRead(useCallback(() => readJson("/api/settings").then(adopt), [adopt]));

  const toggle = async (key: WindowKey, enabled: boolean, also: WindowKey[] = []) => {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tools: Object.fromEntries([key, ...also].map((k) => [k, { enabled }])) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.detail ?? "Could not change that.");
      else adopt(body);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-inner">
        <section className="tw-card on">
          <div className="tw-head"><span className="tw-icon"><IconSparkle size={18} /></span><b>Panacea</b></div>
          <p className="jf-hint">What you and Autora can work with on the canvas. Switch one off and Autora stops using it from your next
            message; work you have already made stays.</p>
        {error && <p className="set-warn">{error}</p>}
        {unread && <Unread what="The tools" again={again} />}
        {state === null && !unread && <p className="jf-hint">Loading…</p>}
        {state && (
          <div className="tw-grid pw-capability-settings">
            {WINDOWS.map((w) => {
              const on = state.config[w.key]?.enabled !== false;
              const group = w.key === "browser" ? state.groups.find((g) => g.group === "browser") : null;
              const missing = state.installed?.[w.key] === false;
              const trouble = on && missing ? "Not installed on this server, so Autora cannot use it." : on && group && !group.available ? group.detail : null;
              return (
                <section key={w.key} className={`pw-capability${on ? " on" : ""}`}>
                  <div className="tw-head">
                    <span className="tw-icon">{w.icon}</span>
                    <b>{w.name}</b>
                    {trouble && <span className="tool-state warn">not usable</span>}
                    <div className="spacer" />
                    <button
                      className={`job-switch ${on ? "on" : ""}`}
                      role="switch"
                      aria-checked={on}
                      aria-label={`${w.name}: ${on ? "on" : "off"}`}
                      disabled={busy !== null}
                      onClick={() => void toggle(w.key, !on, w.also)}
                    >
                      <span className="job-knob" />
                    </button>
                  </div>
                  <p className="jf-hint">{w.what}</p>
                  {trouble && <p className="set-warn">{trouble}</p>}
                </section>
              );
            })}
          </div>
        )}
        </section>
      </div>
    </div>
  );
}
