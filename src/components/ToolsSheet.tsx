/**
 * Panacea's capability chooser: start a work surface without a turn.
 *
 * Capabilities in the workspace or the composer's wrench opens this. Each row
 * works with nothing in it -- a blank PDF, document, workbook or deck -- so a
 * makes a real, empty file inside Panacea. The
 * browser, the app window and a widget are not here: they have nothing to show
 * until the agent puts something in them.
 *
 * Disabled capabilities stay visible so switched off never reads as missing.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { WorkspaceMode } from "../lib/workspace";
import { sure } from "../lib/sure";
import { IconCode, IconCube, IconFile, IconGame, IconGlobe, IconImage, IconMusic, IconNotebook, IconOrg, IconSlides, IconChart, IconSparkle, IconTable, IconVideo, IconWrench, IconX } from "./Icons";

type Kind = "pdf" | "docx" | "xlsx" | "pptx" | "video" | "cad" | "game" | "photo" | "studio" | "panacea" | "flowchart";

type Tool = {
  kind: Kind;
  app: string;
  /** The setting on the Tools page that decides whether this app is on. */
  setting: WorkspaceMode;
  what: string;
  icon: (size: number) => JSX.Element;
};

/** The kinds that are files: the only ones "New" can start over. */
const NEW_FILE = new Set<Kind>(["docx", "xlsx", "pptx", "pdf"]);

const TOOLS: Tool[] = [
  { kind: "panacea", app: "Canvas", setting: "panacea", what: "Adaptive controls, documents, thinking boards, images and data", icon: (s) => <IconSparkle size={s} /> },
  { kind: "flowchart", app: "Flowchart", setting: "panacea", what: "Process, decision, start/end nodes and directed connectors", icon: (s) => <IconOrg size={s} /> },
  { kind: "docx", app: "Documents", setting: "pages", what: "The document you have open, or a blank Word one", icon: (s) => <IconNotebook size={s} /> },
  { kind: "xlsx", app: "Spreadsheets", setting: "sheets", what: "The workbook you have open, or a blank one", icon: (s) => <IconTable size={s} /> },
  { kind: "pptx", app: "Presentations", setting: "slides", what: "The presentation you have open, or a blank slide", icon: (s) => <IconSlides size={s} /> },
  { kind: "pdf", app: "PDF", setting: "pdf", what: "A blank page to edit, fill or sign", icon: (s) => <IconFile size={s} /> },
  { kind: "photo", app: "Images", setting: "photo", what: "Layers, masks and brushes", icon: (s) => <IconImage size={s} /> },
  { kind: "video", app: "Video", setting: "video", what: "A new video project", icon: (s) => <IconVideo size={s} /> },
  { kind: "studio", app: "Music", setting: "studio", what: "A new song", icon: (s) => <IconMusic size={s} /> },
  { kind: "cad", app: "3D", setting: "cad", what: "Shape things; send them to a game", icon: (s) => <IconCube size={s} /> },
  { kind: "game", app: "Games", setting: "game", what: "A new game", icon: (s) => <IconGame size={s} /> },
];

export function ToolsSheet({ session, onClose, onTrouble, onOpened, onAsk, openModes = [], onSelect, onFlowchart }: {
  session: string;
  onClose: () => void;
  /** Put this at the start of the message, for the person to finish (the widget tile). */
  onAsk: (text: string) => void;
  onTrouble: (message: string) => void;
  /** What was opened, so the chat can say so and the window is already up. */
  onOpened: (name: string, app: string, mode?: WorkspaceMode) => void;
  openModes?: readonly WorkspaceMode[];
  onSelect?: (mode: WorkspaceMode) => void;
  onFlowchart?: () => Promise<void>;
}) {
  /* Which apps are on, from the same settings the Tools page writes. Held as
     null while it loads: unknown is not the same as off, and a row that said
     "switched off" for half a second would be wrong. */
  const [on, setOn] = useState<Record<string, { enabled?: boolean } | undefined> | null>(null);
  /* Which windows this server has an editor for. A missing one is said to be missing, up front: clicking it would only fail. */
  const [installed, setInstalled] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<Kind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const modal = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    modal.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);

  useEffect(() => {
    let live = true;
    fetch("/api/settings")
      .then((r) => r.json())
      .then((s) => { if (live) { setOn(s?.tools?.config ?? {}); setInstalled(s?.tools?.installed ?? {}); } })
      .catch(() => { if (live) setError("Could not load capability settings. Close and reopen Capabilities to try again."); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const buttons = [...(modal.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? [])];
        const next = e.shiftKey && document.activeElement === buttons[0] ? buttons.at(-1)
          : !e.shiftKey && document.activeElement === buttons.at(-1) ? buttons[0] : null;
        if (next) { e.preventDefault(); next.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const widgetsOff = on !== null && on.widgets?.enabled === false;

  const open = async (tool: Tool) => {
    if (busy) return;
    setBusy(tool.kind);
    setError(null);
    try {
      if (tool.kind === "flowchart") {
        if (!onFlowchart) throw new Error("Open Capabilities in the workspace to start a flowchart.");
        await onFlowchart();
        onOpened("Flowchart", "Flowchart", "panacea");
        onClose();
        return;
      }
      // The video editor opens on its own project; it makes a blank one itself when there is none.
      if (tool.kind === "video") {
        const res = await fetch(`/api/opencut/open?session=${encodeURIComponent(session)}`, { method: "POST" });
        if (!res.ok) {
          setError(`Autora Video was not opened (${res.status}).`);
          setBusy(null);
          return;
        }
        onOpened("a video project", tool.app, tool.setting);
        onClose();
        return;
      }
      /* Autora 3D has no file to make: the model is the chat's own (server/caddesk.ts), so opening it is its own route. */
      const res = tool.kind === "cad"
        ? await fetch(`/api/cad/${encodeURIComponent(session)}/open`, { method: "POST" })
        : tool.kind === "game"
        ? await fetch(`/api/game/${encodeURIComponent(session)}/open`, { method: "POST" })
        : tool.kind === "studio"
        ? await fetch(`/api/studio/${encodeURIComponent(session)}/open`, { method: "POST" })
        : tool.kind === "photo"
        ? await fetch(`/api/photo/${encodeURIComponent(session)}/open`, { method: "POST" })
        : tool.kind === "panacea"
        ? await fetch(`/api/panacea/${encodeURIComponent(session)}/open`, { method: "POST" })
        : await fetch(`/api/sessions/${session}/new`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ kind: tool.kind }),
          });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(String(body?.error ?? `A new file was not opened (${res.status}).`));
        setBusy(null);
        return;
      }
      onOpened(String(body?.name ?? "Untitled"), tool.app, tool.setting);
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(`A new file was not opened: ${message}`);
      onTrouble(message);
      setBusy(null);
    }
  };

  return createPortal(
    <div className="scrim tools-scrim" onClick={onClose} role="presentation">
      <div
        ref={modal}
        className="modal tools-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Panacea capabilities"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-top">
          <IconWrench size={14} />
          <b>Panacea · Capabilities</b>
          <div className="spacer" />
          <button className="btn icon ghost" onClick={onClose} aria-label="Close">
            <IconX size={14} />
          </button>
        </div>
        <div className="modal-body tools-body">
          {on === null && !error && <p className="jf-hint" role="status">Loading capabilities…</p>}
          {error && <p className="set-warn" role="alert">{error}</p>}
          <div className="tool-tiles">
            {TOOLS.map((tool) => {
              const missing = installed[tool.setting] === false;
              // An app this server has no editor for is not offered: a tile that can only say "not installed" is chrome for nothing.
              if (missing) return null;
              const off = missing || (on !== null && on[tool.setting]?.enabled === false);
              const why = missing ? "Not installed on this server" : "Switched off on the Tools page";
              const opened = tool.kind !== "flowchart" && openModes.includes(tool.setting) && !!onSelect;
              return (
                <div className="tool-choice" key={tool.kind}>
                <button
                  type="button"
                  className={`tool-tile${off ? " is-off" : ""}${busy === tool.kind ? " is-busy" : ""}`}
                  disabled={on === null || off || busy !== null}
                  title={off ? `${tool.app}: ${why}` : opened ? `Return to ${tool.app}` : `Open ${tool.app} in Panacea`}
                  onClick={() => { if (opened) { onSelect?.(tool.setting); onClose(); } else void open(tool); }}
                >
                  <span className="tool-tile-icon">{tool.icon(20)}</span>
                  <span className="tool-tile-main">
                    <b>{tool.app}</b>
                    <em>{off ? why : opened ? "Return to your open work" : tool.what}</em>
                  </span>
                  {busy === tool.kind && <span className="attach-spin" aria-hidden="true" />}
                </button>
                {/* Only a file can be started over (a document, a workbook, a deck, a PDF); a song, a model, a game and the
                    canvas are the chat's own, and "new" there would only reopen them. It replaces what is open, so it asks. */}
                {opened && NEW_FILE.has(tool.kind) && <button type="button" className="btn tiny ghost tool-new" disabled={off || busy !== null}
                  onClick={() => { void sure(`Start a new file in ${tool.app}? The one that is open is closed; it stays in Artifacts if it was saved.`, "Start new").then((yes) => { if (yes) void open(tool); }); }}
                  title={`Start a new file in ${tool.app}, in place of the one that is open`} aria-label={`Start a new file in ${tool.app}`}>
                  New
                </button>}
                </div>
              );
            })}
            {[
              { setting: "browser", name: "Web", text: "Browse a web page: ", what: "A live page you or the agent can use", icon: <IconGlobe size={20} /> },
              { setting: "app", name: "Apps & code", text: "Build an app that ", what: "Code and a live app to design and review", icon: <IconCode size={20} /> },
            ].map((capability) => {
              const off = on !== null && on[capability.setting]?.enabled === false;
              return <button key={capability.setting} type="button" className={`tool-tile${off ? " is-off" : ""}`}
                disabled={on === null || off || busy !== null} onClick={() => {
                  if (openModes.includes(capability.setting as WorkspaceMode) && onSelect) onSelect(capability.setting as WorkspaceMode);
                  else onAsk(capability.text);
                  onClose();
                }}>
                <span className="tool-tile-icon">{capability.icon}</span>
                <span className="tool-tile-main"><b>{capability.name}</b><em>{off ? "switched off on the Tools page" : capability.what}</em></span>
              </button>;
            })}
            <button
              type="button"
              className={`tool-tile${widgetsOff ? " is-off" : ""}`}
              disabled={on === null || widgetsOff || busy !== null}
              title={widgetsOff ? "Explainers are switched off in Panacea's capabilities" : "Ask for an interactive explainer"}
              onClick={() => { if (openModes.includes("widget") && onSelect) onSelect("widget"); else onAsk("Make an interactive widget that shows "); onClose(); }}
            >
              <span className="tool-tile-icon"><IconChart size={20} /></span>
              <span className="tool-tile-main">
                <b>Explainers</b>
                <em>{widgetsOff ? "switched off on the Tools page" : "An interactive explanation in Panacea"}</em>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
