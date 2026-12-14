import { byReference, picturesOf } from "../lib/cadPictures";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useWindowFull } from "../lib/fullscreen";
import { SaveButton, keptAs, settle } from "./SaveButton";
import { LoadButton } from "./LoadButton";
import { cadStateNow, onCadState, useCadState } from "../lib/caddesk";
import { onPieceAction, pieceAction, pieceStatusOf, setPieceStatus } from "../lib/pieceBus";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import {
  IconCube, IconDownload, IconEdit, IconEye, IconFolder, IconGrid, IconLink, IconMaximize, IconMinimize, IconMousePointer, IconPalette, IconRepeat, IconSliders,
  IconPlus, IconRotateCcw, IconRotateCw, IconSave, IconTrash, IconX } from "./Icons";

/** One of the frame's entries (autora-3d/src/embed.ts, MenuEntry). */
interface FrameEntry { id: string; label: string; group: string; on?: boolean; keys?: string }
/** The menu's groups, in order (docs/MEDIA-MENUS.md, 3D); File is last and adds the window's own entries. */
const GROUPS: Array<[string, ReactNode]> = [
  ["Build", <IconPlus key="b" size={15} />], ["Edit", <IconMousePointer key="e" size={15} />], ["Combine", <IconGrid key="c" size={15} />],
  ["Shape", <IconSliders key="s" size={15} />], ["Surface", <IconPalette key="u" size={15} />], ["Library", <IconFolder key="l" size={15} />],
  ["View", <IconEye key="v" size={15} />],
];
/** The icons along the menu's top while the work needs them (S-M2; docs/MEDIA-MENUS.md, 3D's quick icons). */
const QUICK: Array<[string, string]> = [
  ["shapes", "Always here"], ["draw", "Always here"], ["move", "For the picked shape"], ["group", "For the picked shapes"],
  ["repeat", "For the picked shape"], ["join", "For the picked shapes"], ["subtract", "For the picked shapes"],
  ["size", "For the picked shape"], ["material", "For the picked shape"], ["delete", "For the picked shape"],
];
const quickIcon = (id: string): ReactNode => {
  switch (id) {
    case "shapes": return <IconCube size={16} />;
    case "draw": return <IconEdit size={16} />;
    case "move": case "size": return <IconMousePointer size={16} />;
    case "group": case "join": case "subtract": return <IconGrid size={16} />;
    case "repeat": return <IconRepeat size={16} />;
    case "material": return <IconPalette size={16} />;
    default: return <IconTrash size={16} />;
  }
};

/** The colours Autora sends the frame: the custom properties its own pages are drawn from (autora-3d/src/embed.ts maps them). */
const THEME_TOKENS = ["--bg", "--s1", "--s2", "--s4", "--text", "--text-2", "--text-3", "--accent", "--accent-deep", "--accent-light"];

function themeNow(): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  const out: Record<string, string> = {};
  for (const token of THEME_TOKENS) {
    const value = style.getPropertyValue(token).trim();
    if (value) out[token] = value;
  }
  return out;
}

/**
 * Autora 3D: the 3D modelling window, beside the conversation.
 *
 * The modeller (autora-3d/, built into /autora-3d/) is a page of this origin in a frame, so the person has the whole
 * app: tap a face to pull it, drag to move, press and hold to add to a selection. The model is not in the frame's
 * hands: it lives on the server (server/caddesk.ts), where the agent's cad_* tools work on it too. This component is
 * the wire between them, and the only one:
 *
 *   - the frame says it is up -> the model is fetched and sent down, with Autora's current theme;
 *   - the person changes it (the frame says so, after a pause in their edits) -> it is saved on the server;
 *   - the agent changes it (the server says so) -> the model is fetched again and sent down.
 */
export function CadWindow({ sessionId, phone }: { sessionId: string; phone: boolean }) {
  const cad = useCadState();
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  /** The newest revision the frame is known to have: loaded into it, or made in it. */
  const known = useRef(-1);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [full, setFull] = useWindowFull();
  /** On a desktop the model is a piece on the canvas with no bar (S-W1): its tools, Save and Load are in its menu (S-M7). */
  const windowless = !phone;
  const root = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; entries: FrameEntry[] } | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);
  const [keeping, setKeeping] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const post = useCallback((msg: Record<string, unknown>) => {
    frame.current?.contentWindow?.postMessage(msg, window.location.origin);
  }, []);
  /** The model as the server has it, sent to the frame. */
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/cad/${encodeURIComponent(sessionId)}/doc`);
      const body = (await res.json().catch(() => null)) as { doc?: unknown; rev?: number; error?: string } | null;
      if (!res.ok || !body?.doc) throw new Error(body?.error ?? `Autora answered ${res.status}`);
      known.current = Number(body.rev ?? 0);
      for (const k of picturesOf(body.doc as Parameters<typeof picturesOf>[0]).keys()) serverHas.current.add(k);
      post({ autora3d: "load", doc: body.doc });
      setTrouble(null);
    } catch (err) {
      setTrouble(`The model could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [post, sessionId]);

  /* What the person changed, saved. One request at a time, always the newest: a quick run of edits is one save. */
  const saving = useRef(false);
  const waiting = useRef<unknown>(null);
  /** The surface pictures the server holds: a save sends those by key, not again in full (lib/cadPictures.ts). */
  const serverHas = useRef(new Set<string>());
  const save = useCallback(async (doc: unknown) => {
    waiting.current = doc;
    if (saving.current) return;
    saving.current = true;
    try {
      while (waiting.current) {
        const next = waiting.current;
        waiting.current = null;
        const slim = byReference(next as Parameters<typeof byReference>[0], serverHas.current);
        const res = await fetch(`/api/cad/${encodeURIComponent(sessionId)}/doc`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ doc: slim.doc }),
        });
        const body = (await res.json().catch(() => null)) as { rev?: number; error?: string; missing?: string[] } | null;
        if (res.status === 409 && Array.isArray(body?.missing)) {
          // The server let go of some pictures: send this model again with those whole (unless a newer one is waiting).
          for (const k of body.missing) serverHas.current.delete(k);
          waiting.current ??= next;
          continue;
        }
        if (!res.ok) throw new Error(body?.error ?? `Autora answered ${res.status}`);
        for (const k of slim.sent) serverHas.current.add(k);
        known.current = Math.max(known.current, Number(body?.rev ?? 0));
        setTrouble(null);
      }
    } catch (err) {
      setTrouble(`Your last change was not saved: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      saving.current = false;
    }
  }, [sessionId]);

  // What the frame says.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.origin !== window.location.origin) return;
      const msg = e.data as { autora3d?: string; doc?: unknown } | null;
      if (!msg || typeof msg !== "object") return;
      if (msg.autora3d === "ready") {
        ready.current = true;
        post({ autora3d: "theme", vars: themeNow() });
        void load();
      } else if (msg.autora3d === "changed" && msg.doc) {
        void save(msg.doc);
      } else if (msg.autora3d === "save") {
        // Ctrl+S in the model (the frame kept the browser's Save dialog shut): the bar's Save, pressed, with its own state.
        frame.current?.closest(".pdf-window")?.querySelector<HTMLButtonElement>(".win-save:not(:disabled)")?.click();
      } else if (msg.autora3d === "menu") {
        /* The frame asked for its menu at a point of its own: drawn on the board (or on this window), where that point is. */
        const m = msg as { x?: unknown; y?: unknown; entries?: unknown };
        const f = frame.current, host = root.current?.closest<HTMLElement>(".pa-board") ?? root.current;
        if (!f || !host || !Array.isArray(m.entries)) return;
        const fr = f.getBoundingClientRect(), k = f.offsetWidth ? fr.width / f.offsetWidth : 1;
        const hr = host.getBoundingClientRect(), hk = host === root.current && host.offsetWidth ? hr.width / host.offsetWidth : 1;
        const x = (fr.left + Number(m.x) * k - hr.left) / hk, y = (fr.top + Number(m.y) * k - hr.top) / hk;
        const entries = (m.entries as unknown[]).filter((e): e is FrameEntry => !!e && typeof (e as FrameEntry).id === "string" && typeof (e as FrameEntry).label === "string" && typeof (e as FrameEntry).group === "string").slice(0, 80);
        setMenu({ x, y, entries });
      } else if (msg.autora3d === "picked") {
        // What the person picked, for the agent's next turn ("make this taller"): not a change to the model.
        const text = String((msg as { text?: unknown }).text ?? "").slice(0, 400);
        void fetch(`/api/cad/${encodeURIComponent(sessionId)}/pick`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => undefined);
      } else if (msg.autora3d === "toGame") {
        // The person sent shapes to the game: Autora Games makes them an object (and opens beside this window).
        const m = msg as { shapes?: unknown; physics?: unknown };
        void fetch(`/api/game/${encodeURIComponent(sessionId)}/from-model`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shapes: m.shapes, physics: m.physics }) })
          .then(async (res) => {
            const body = (await res.json().catch(() => null)) as { did?: string; error?: string } | null;
            post({ autora3d: "toGameDone", ok: res.ok, text: res.ok ? "In the game. It follows this model as you change it." : body?.error ?? `Autora answered ${res.status}` });
          })
          .catch(() => post({ autora3d: "toGameDone", ok: false, text: "Could not reach Autora Games." }));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [load, post, save, sessionId]);

  // What the agent did: the server says the model moved on, and who moved it.
  useEffect(
    () =>
      onCadState(() => {
        const now = cadStateNow();
        if (!now.open || now.rev === undefined || !ready.current) return;
        if (now.by === "agent" && now.rev > known.current) void load();
        else known.current = Math.max(known.current, now.rev);
      }),
    [load],
  );

  // Autora's theme, followed as it is changed in Settings.
  useEffect(() => {
    const watch = new MutationObserver(() => {
      if (ready.current) post({ autora3d: "theme", vars: themeNow() });
    });
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-font", "style"] });
    return () => watch.disconnect();
  }, [post]);

  /** Save: the last edit (sent a quarter second after it) is in, then the model is kept in Artifacts. */
  const keep = useCallback(async () => {
    await settle(400);
    for (let waited = 0; (saving.current || waiting.current) && waited < 30_000; waited += 100) await settle(100);
    return keptAs(await fetch(`/api/cad/${encodeURIComponent(sessionId)}/keep`, { method: "POST" }));
  }, [sessionId]);

  const shapes = cad.shapes ?? 0;

  /* The board's handle and the menu ask; this window does what is its own (Board.tsx does Maximise, Close, Rename's field). */
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const saveNow = useCallback(() => {
    setKeeping(true);
    void keepRef.current().then(
      () => { setUnsaved(false); setTrouble(null); },
      (err: unknown) => { setUnsaved(true); setTrouble(`Not saved: ${err instanceof Error ? err.message : String(err)}`); },
    ).finally(() => setKeeping(false));
  }, []);
  useEffect(() => {
    if (!windowless) return;
    return onPieceAction("cad", (action) => {
      switch (action) {
        case "menu": post({ autora3d: "menu-at", x: 16, y: 16 }); return true;
        case "save": saveNow(); return true;
        case "load": setLoadNonce((n) => n + 1); return true;
        default: return false;
      }
    });
  }, [post, saveNow, windowless]);
  useEffect(() => { if (windowless) setPieceStatus("cad", { saving: keeping, unsaved, name: shapes === 1 ? "1 shape" : `${shapes} shapes` }); }, [windowless, keeping, unsaved, shapes]);

  /** The menu, built from what the frame holds now and the window's own entries (S-M6: what does not apply is left out). */
  const buildMenu = (entries: FrameEntry[]): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const close = () => setMenu(null);
    const tool = (id: string) => () => { close(); post({ autora3d: "tool", id }); };
    const entry = (e: FrameEntry) => ({ label: e.on ? `${e.label}: on` : e.label, keys: e.keys, act: tool(e.id) });
    const byId = new Map(entries.map((e) => [e.id, e]));
    const icons: BoardMenuIcon[] = QUICK.flatMap(([id, why]) => {
      const e = byId.get(id);
      return e ? [{ label: e.label, icon: quickIcon(id), on: e.on, act: tool(id), why }] : [];
    });
    const items: BoardMenuItem[] = GROUPS.flatMap(([group, icon]) => {
      const list = entries.filter((e) => e.group === group);
      return list.length ? [{ label: group, icon, items: list.map(entry) }] : [];
    });
    const run = (fn: () => void) => () => { close(); fn(); };
    const maxed = pieceStatusOf("cad").maxed;
    items.push({ label: "File", icon: <IconFolder size={15} />, items: [
      ...(shapes > 0 ? [{ label: "Save", icon: <IconSave size={15} />, act: run(saveNow), keys: "Ctrl+S" }] : []),
      ...(byId.has("undo") ? [{ label: "Undo", icon: <IconRotateCcw size={15} />, keys: "Ctrl+Z", act: tool("undo") }] : []),
      ...(byId.has("redo") ? [{ label: "Redo", icon: <IconRotateCw size={15} />, keys: "Ctrl+Shift+Z", act: tool("redo") }] : []),
      { label: "Rename", icon: <IconEdit size={15} />, act: run(() => pieceAction("cad", "rename")), keys: "F2" },
      ...(pieceStatusOf("cad").links ? [{ label: "Link to…", icon: <IconLink size={15} />, act: run(() => pieceAction("cad", "linkto")) }] : []),
      { label: "Open a file…", icon: <IconFolder size={15} />, act: run(() => setLoadNonce((n) => n + 1)) },
      ...(byId.has("file") ? [{ label: "Export & file", icon: <IconDownload size={15} />, act: tool("file") }] : []),
      { label: maxed ? "Restore" : "Maximise", icon: maxed ? <IconMinimize size={15} /> : <IconMaximize size={15} />, act: run(() => pieceAction("cad", "max")) },
      { label: "Close", icon: <IconX size={15} />, act: run(() => pieceAction("cad", "close")) },
    ] });
    return { icons, items };
  };

  /** Ask Autora, from the menu: a message to this chat about the model (what is picked is already in its briefing). */
  const ask = useCallback((text: string) => {
    setMenu(null);
    const words = text.trim().slice(0, 4000);
    if (!words) return;
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `[Autora 3D] ${words}`, fromDoc: true }),
    }).catch(() => undefined);
  }, [sessionId]);

  return (
    <div ref={root} className={`pdf-window${phone ? " is-phone" : ""}${phone && full ? " is-full" : ""}${windowless ? " is-windowless" : ""}`}>
      {windowless && <LoadButton app="cad" session={sessionId} buttonHidden openNonce={loadNonce} />}
      {/* A phone keeps the bar every window wears there (Autora 3D, what is in it, Load, Save, full screen). */}
      {!windowless && <div className="pdf-bar">
        <span className="pdf-bar-ico" aria-hidden="true"><IconCube size={14} /></span>
        <span className="pdf-bar-app">3D</span>
        <span className="pdf-bar-name">{shapes === 1 ? "1 shape" : `${shapes} shapes`}</span>
        <div className="spacer" />
        <LoadButton app="cad" session={sessionId} phone={phone} />
        <SaveButton onSave={keep} phone={phone} disabled={shapes === 0} />
        {phone && (
          <button
            className="btn icon ghost pdf-full-btn"
            onClick={() => setFull(!full)}
            title={full ? "Back to the conversation" : "Full screen"}
            aria-label={full ? "Back to the conversation" : "Full screen"}
            aria-pressed={full}
          >
            {full ? <IconMinimize size={14} /> : <IconMaximize size={14} />}
          </button>
        )}
      </div>}
      {trouble && <div className="pdf-problem" role="status">{trouble}</div>}
      <iframe
        ref={frame}
        className="pdf-frame"
        src={`/autora-3d/index.html?embed=autora&session=${encodeURIComponent(sessionId)}${phone ? "&phone=1" : ""}${windowless ? "&piece=1" : ""}`}
        title="Panacea · 3D"
        /* No sandbox attribute: this is Autora's own page, served from this origin under its own policy (server/caddesk.ts
           serveCad: scripts from itself only, framed by this app only), and a sandbox that keeps the origin is no sandbox. It
           needs its origin for its saved library, its downloads (STL, GLB) and its dialogs. Nothing the agent wrote runs in it:
           the model is data, and the page draws it with React and three.js. */
        allow="fullscreen"
      />
      {menu && (() => {
        const { icons, items } = buildMenu(menu.entries);
        const host = root.current?.closest<HTMLElement>(".pa-board") ?? root.current;
        const m = <BoardMenu x={menu.x} y={menu.y} at={{ x: menu.x, y: menu.y }} label="3D" icons={icons} items={items} pins="cad"
          onClose={() => { setMenu(null); frame.current?.focus(); }} ask={ask} />;
        return host && host !== root.current ? createPortal(m, host) : m;
      })()}
    </div>
  );
}
