import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Widget } from "../lib/derive";
import { useFullscreen } from "../lib/fullscreen";
import {
  DEFAULT_PALETTE, usesThree, widgetDocument, WIDGET_MAX_HEIGHT, type WidgetPalette,
} from "../lib/widget";
import { createPortal } from "react-dom";
import { onPieceAction, setPieceStatus } from "../lib/pieceBus";
import { IconAlert, IconMaximize, IconMinimize, IconRotateCcw, IconMark, IconWrench, IconReload } from "./Icons";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import { autoraGroup, fileGroup } from "./panacea/pieceMenu";

/**
 * Three.js as a data: URL, fetched once for every widget in the tab.
 *
 * The frame's opaque origin cannot load it from this server itself (see
 * src/widget/three.ts), so the page does, with its own sign-in, and hands it
 * over inline. Null when the server has none to give: the frame then loads
 * it from the CDN, which is still better than a card that never draws.
 */
let threeBundle: Promise<string | null> | null = null;
function loadThree(): Promise<string | null> {
  threeBundle ??= fetch("/widget/three.js")
    .then(async (res) => {
      if (!res.ok) throw new Error(String(res.status));
      const blob = new Blob([await res.arrayBuffer()], { type: "text/javascript" });
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    })
    .catch(() => {
      threeBundle = null;
      return null;
    });
  return threeBundle;
}

/** The thread's own colours, read off the page so every theme carries over. */
function currentPalette(): WidgetPalette {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    bg: read("--s1", DEFAULT_PALETTE.bg),
    surface: read("--s2", DEFAULT_PALETTE.surface),
    text: read("--text", DEFAULT_PALETTE.text),
    muted: read("--text-2", DEFAULT_PALETTE.muted),
    accent: read("--accent", DEFAULT_PALETTE.accent),
    accent2: read("--accent-2", DEFAULT_PALETTE.accent2),
    border: read("--border-strong", DEFAULT_PALETTE.border),
    font: read("--sans", DEFAULT_PALETTE.font),
  };
}

/** How many times a widget may grow the card. A canvas sized to the frame
    plus a margin would otherwise grow it forever, a few pixels a report. */
const MAX_GROWTHS = 8;

/**
 * An interactive explainer, live in the conversation.
 *
 * The agent's code runs in a frame sandboxed to scripts only: no same
 * origin, so it cannot read this app's storage, call its API or reach the
 * page around it. What it can do is draw, animate and answer the pointer,
 * which is all an explainer needs.
 *
 * Expanding it is CSS, not the Fullscreen API and not a second frame: the
 * frame is never re-parented, so the orbit you set up or the slider you
 * dragged is still there when it comes back down, and it works on phones
 * that have no element fullscreen.
 */
export function WidgetCell({
  widget, sessionId, canFix, pinned = false, fill = false,
}: {
  widget: Widget;
  sessionId: string;
  /** The session is live and the agent is not busy, so it can be asked. */
  canFix: boolean;
  /** In the pinned stage on a phone: its expand is the shared full screen (lib/fullscreen.ts). */
  pinned?: boolean;
  /** In a window of its own beside the chat: it fills the pane, and there is nothing bigger to expand into. */
  fill?: boolean;
}) {
  const needsThree = useMemo(() => usesThree(widget.html), [widget.html]);
  const [bundle, setBundle] = useState<string | null | undefined>(needsThree ? undefined : null);
  const [height, setHeight] = useState(widget.height);
  const [errors, setErrors] = useState<string[]>([]);
  const [localExpanded, setLocalExpanded] = useState(false);
  const [fsOn, setFs] = useFullscreen();
  /* Pinned on a phone, the widget's expand is the shared full screen, so follow carries it to the next tool. */
  const expanded = pinned ? fsOn : localExpanded;
  const setExpanded = useCallback((v: boolean | ((x: boolean) => boolean)) => {
    const next = typeof v === "function" ? v(expanded) : v;
    if (pinned) setFs(next); else setLocalExpanded(next);
  }, [expanded, pinned, setFs]);
  const [run, setRun] = useState(0);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const root = useRef<HTMLElement | null>(null);
  /* On the board (fill) an explainer is a piece like any other (docs/PANACEA-SPEC.md, S-W2, S-M2): no bar of its own, its
     handle above it, and Restart, Fix it, Maximise and Close in its right-click menu. */
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuHost = useCallback((): HTMLElement => root.current?.closest<HTMLElement>(".pa-board") ?? document.body, []);
  const openAt = useCallback((cx: number, cy: number) => {
    const host = menuHost();
    const hr = host === document.body ? { left: 0, top: 0 } : host.getBoundingClientRect();
    setMenu({ x: cx - hr.left, y: cy - hr.top });
  }, [menuHost]);
  const closeMenu = useCallback(() => setMenu(null), []);
  useEffect(() => { if (fill) setPieceStatus("widget", { name: widget.title }); }, [fill, widget.title]);
  useEffect(() => {
    if (!fill) return;
    return onPieceAction("widget", (action, arg) => {
      if (action === "menu") {
        const r = root.current?.getBoundingClientRect();
        if (r) openAt(r.left + Math.min(48, r.width / 3), r.top + Math.min(48, r.height / 3));
        return true;
      }
      // An explainer has no file: the name on its handle is what changes.
      if (action === "rename-to" && typeof arg === "string" && arg.trim()) { setPieceStatus("widget", { name: arg.trim().slice(0, 80) }); return true; }
      return false;
    });
  }, [fill, openAt]);
  const growths = useRef(0);
  const heightRef = useRef(widget.height);
  const frameId = `widget-${widget.seq}-${run}`;

  useEffect(() => {
    if (!needsThree) return;
    let live = true;
    void loadThree().then((url) => { if (live) setBundle(url); });
    return () => { live = false; };
  }, [needsThree]);

  // Messages from this widget's frame only: every other frame on the page
  // can post too, and the id alone is something any of them could send.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      const data = e.data;
      if (!data || data.autoraWidget !== frameId) return;
      if (typeof data.height === "number" && Number.isFinite(data.height)) {
        const next = Math.min(WIDGET_MAX_HEIGHT, Math.max(widget.height, Math.ceil(data.height)));
        const prev = heightRef.current;
        if (next !== prev && (next < prev || growths.current++ < MAX_GROWTHS)) {
          heightRef.current = next;
          setHeight(next);
        }
      }
      if (typeof data.error === "string" && data.error) {
        const error = data.error.slice(0, 400);
        setErrors((prev) => prev.includes(error) || prev.length >= 3 ? prev : [...prev, error]);
        // Told to the agent too, so it knows without being asked; the server
        // keeps each distinct error once.
        if (sessionId) {
          void fetch(`/api/sessions/${sessionId}/widgets/${widget.seq}/error`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ error }),
          }).catch(() => undefined);
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frameId, widget.height, widget.seq, sessionId]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setExpanded(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [expanded, setExpanded]);

  const doc = useMemo(
    () => bundle === undefined ? null : widgetDocument({
      title: widget.title,
      html: widget.html,
      palette: currentPalette(),
      threeBundle: bundle,
      frame: frameId,
    }),
    [bundle, widget.title, widget.html, frameId],
  );

  const [asked, setAsked] = useState(false);
  const askFix = () => {
    setAsked(true);
    void fetch(`/api/sessions/${sessionId}/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `The "${widget.title}" widget is broken: ${errors.join("; ")}. Please fix it.`,
      }),
    }).catch(() => setAsked(false));
  };

  const restart = () => {
    growths.current = 0;
    heightRef.current = widget.height;
    setErrors([]);
    setHeight(widget.height);
    setRun((n) => n + 1);
  };

  /** The menu (S-M2): Restart and, while it has errors, Fix it along the top; File; Autora. */
  const buildMenu = (): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const why = "A default for explainers";
    const icons: BoardMenuIcon[] = [
      { label: "Restart", icon: <IconReload size={16} />, act: restart, why },
      ...(errors.length && canFix && !asked ? [{ label: "Fix it", icon: <IconWrench size={16} />, act: askFix, why }] : []),
    ];
    const items: BoardMenuItem[] = [
      { label: "Explainer", icon: <IconMark size={15} />, items: [
        { label: "Restart", icon: <IconReload size={15} />, act: restart },
        ...(errors.length && canFix ? [{ label: asked ? "Asked to fix it" : "Fix it", icon: <IconWrench size={15} />, act: askFix, off: asked }] : []),
      ] },
      fileGroup({ key: "widget" }),
    ];
    const ag = autoraGroup({});
    if (ag) items.push(ag);
    return { icons, items };
  };
  const askAbout = (text: string) => {
    const words = text.trim().slice(0, 4000);
    if (!words || !sessionId) return;
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `${words}\n\n(About the explainer "${widget.title}".)` }),
    }).catch(() => undefined);
  };

  return (
    <section ref={root} className={`cell widget ${expanded ? "is-expanded" : ""} ${fill ? "is-fill" : ""} ${errors.length ? "is-bad" : ""}`}
      onKeyDown={fill ? (e) => { if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); const r = root.current?.getBoundingClientRect(); if (r) openAt(r.left + 24, r.top + 24); } } : undefined}
      onContextMenu={fill ? (e) => { e.preventDefault(); openAt(e.clientX, e.clientY); } : undefined}>
      {!fill && <header className="cell-top">
        <IconMark size={13} />
        <span className="shot-where">{widget.title}</span>
        {needsThree && <i className="cell-chip">3D</i>}
        <span className="spacer" />
        <button className="btn icon ghost" onClick={restart} title="Restart" aria-label="Restart widget">
          <IconRotateCcw size={14} />
        </button>
        <button
          className="btn icon ghost"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? "Back into the thread (Esc)" : "Expand"}
          aria-label={expanded ? "Collapse widget" : "Expand widget"}
        >
          {expanded ? <IconMinimize size={14} /> : <IconMaximize size={14} />}
        </button>
      </header>}

      {errors.length > 0 && (
        <div className="widget-errors" role="status">
          <IconAlert size={13} />
          <span>{errors.join(" · ")}</span>
          {canFix && (
            <button className="btn widget-fix" onClick={askFix} disabled={asked}>
              {asked ? "Asked" : "Fix it"}
            </button>
          )}
        </div>
      )}

      <div className="widget-body" style={expanded || fill ? undefined : { height }}>
        {doc === null ? (
          <div className="widget-loading">Loading 3D…</div>
        ) : (
          <iframe
            key={run}
            ref={frameRef}
            title={widget.title}
            className="widget-frame"
            sandbox="allow-scripts allow-pointer-lock"
            srcDoc={doc}
          />
        )}
      </div>
      {menu && (() => {
        const { icons, items } = buildMenu();
        return createPortal(<BoardMenu x={menu.x} y={menu.y} at={menu} label={widget.title} icons={icons} items={items} pins="widget" onClose={closeMenu} ask={askAbout} />, menuHost());
      })()}
    </section>
  );
}
