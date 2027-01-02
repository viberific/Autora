import { byReference, picturesOf } from "../lib/cadPictures";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useWindowFull } from "../lib/fullscreen";
import { beforeLeaving } from "../lib/leaving";
import { asPage, madeElsewhere, overtaken } from "../lib/page";
import { AWAY, useAway } from "../lib/away";
import { together } from "../lib/together";
import { useFrameFlush } from "../lib/frameFlush";
import { keptAs, makeCopy, settle } from "./SaveButton";
import { LoadButton } from "./LoadButton";
import { cadStateNow, onCadState, useCadState } from "../lib/caddesk";
import { onPieceAction, setPieceStatus } from "../lib/pieceBus";
import { usePieceName } from "../lib/pieceName";
import { schemeNow } from "../lib/scheme";
import { fileGroup, lastIcons } from "./panacea/pieceMenu";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import { MenuControls, menuControls, type MenuControl } from "./panacea/MenuControls";
import { IconArrowRight, IconArrowUp, IconBrush, IconBulb, IconClock, IconCopyPlus, IconCube, IconDownload, IconEdit, IconEye, IconFolder, IconFrame, IconGrid, IconHand, IconImage, IconLink, IconMaximize, IconMessage, IconMonitor, IconPalette, IconPlay, IconPlus, IconReload, IconRotateCcw, IconRotateCw, IconSend, IconShapes, IconSliders, IconStop, IconTable, IconTrash, IconUser, IconWrench } from "./Icons";
import { IconAtom, IconBone, IconBoxes, IconCheckList, IconCircuit, IconDraft, IconDumbbell, IconGlasses, IconGroup, IconMove, IconGears, IconPuzzle, IconRoller, IconRoundCorner, IconRuler, IconScanEye, IconSlice, IconSubtract, IconShatter, IconEyeClosed, IconSolidBall, IconSolidCylinder, IconSolidHexagon, IconSolidOctagon, IconSolidPentagon, IconSolidRounded, IconSolidStar, IconSolidTriangle, IconSolidWedge, IconThermometer, IconUnite, IconWeight, IconZoomIn } from "./ToolIcons";
import { UNSENT, sendWords } from "../lib/sendWords";
import { showHistory } from "../lib/pieceHistory";

/** One of the frame's entries (autora-3d/src/autora/piece.ts, PieceEntry). */
interface FrameEntry { id: string; label: string; group: string; on?: boolean; keys?: string; heading?: string }
/** One of its settings panels: drawn in the menu by MenuControls. */
interface FramePanel { id: string; label: string; controls: MenuControl[] }
/** An icon of the menu's top row: an entry's id, or `panel:<id>`, with why it is there now (S-M2b). */
interface FrameIcon { id: string; why: string }
interface FrameMenu { entries: FrameEntry[]; panels: FramePanel[]; icons: FrameIcon[] }
/** The model, as the frame and the server send it. */
type Model = Parameters<typeof byReference>[0];

/** What a frame's message holds, kept only where it has the right shape. */
function menuOf(msg: Record<string, unknown>): FrameMenu {
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const entries = list(msg.entries).filter((e): e is FrameEntry => !!e && typeof (e as FrameEntry).id === "string" && typeof (e as FrameEntry).label === "string" && typeof (e as FrameEntry).group === "string").slice(0, 160);
  const panels = list(msg.panels).filter((p): p is FramePanel => !!p && typeof (p as FramePanel).id === "string" && typeof (p as FramePanel).label === "string")
    .slice(0, 20).map((p) => ({ id: p.id, label: p.label, controls: menuControls(p.controls) }));
  const icons = list(msg.icons).filter((i): i is FrameIcon => !!i && typeof (i as FrameIcon).id === "string").slice(0, 12);
  return { entries, panels, icons };
}

/** The menu's groups of entries, in order; the settings panels sit between Combine and View, File is last (docs/MEDIA-MENUS.md,
    3D). */
const GROUPS: Array<[string, ReactNode]> = [
  ["Add", <IconPlus key="a" size={15} />], ["Edit", <IconEdit key="e" size={15} />], ["Combine", <IconUnite key="c" size={15} />],
];
const LATER: Array<[string, ReactNode]> = [["View", <IconEye key="v" size={15} />], ["Send to", <IconSend key="s" size={15} />]];
/** The settings, three groups and not one row each, so the menu stays short (ten rows at most): what the picked shape is, how it
    looks, and the model as a whole (trying it, its joints, its parts). Each group opens its settings beside the list, one under the
    other with its name above it. A panel the frame adds that is in none of these keeps a row of its own. */
const SETTINGS: Array<[string, ReactNode, string[]]> = [
  ["Shape", <IconShapes key="sh" size={15} />, ["size", "props", "ready", "matter", "face", "edges", "sculpt"]],
  ["Surface", <IconRoller key="su" size={15} />, ["material", "texture", "hair"]],
  ["Model", <IconBoxes key="mo" size={15} />, ["parts", "try", "apart", "strength", "heat", "scan", "section", "checks", "make", "joints", "circuit", "versions", "comments", "drawing", "library", "light", "graphics", "rig"]],
];
/** The settings group a panel is in. */
const settingsOf = (panel: string) => SETTINGS.find(([, , ids]) => ids.includes(panel))?.[0];

/** A settings group's panels, one under the other, each under its name; the one an icon asked for is scrolled to. */
function SettingsSections({ panels, focus, set }: { panels: FramePanel[]; focus: string | null; set: (panel: string, id: string, value: unknown) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    box.current?.querySelector<HTMLElement>(`[data-menu-section="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "start" });
  }, [focus]);
  return (
    <div ref={box} className="pa-stack">
      {panels.map((p) => (
        <section key={p.id} className="pa-menu-section" data-menu-section={p.label} aria-label={p.label}>
          {panels.length > 1 && <h6 className="pa-group-title">{p.label}</h6>}
          <MenuControls controls={p.controls} set={(id, value) => set(p.id, id, value)} />
        </section>
      ))}
    </div>
  );
}
const PANEL_ICON: Record<string, ReactNode> = {
  size: <IconRuler size={15} />, props: <IconSliders size={15} />, face: <IconArrowUp size={15} />, edges: <IconRoundCorner size={15} />,
  sculpt: <IconHand size={15} />, material: <IconPalette size={15} />, texture: <IconImage size={15} />, hair: <IconBrush size={15} />,
  try: <IconPlay size={15} />, ready: <IconWrench size={15} />, apart: <IconPuzzle size={15} />, strength: <IconWeight size={15} />, checks: <IconCheckList size={15} />,
  versions: <IconClock size={15} />, comments: <IconMessage size={15} />, drawing: <IconDraft size={15} />, matter: <IconAtom size={15} />, joints: <IconLink size={15} />,
  circuit: <IconCircuit size={15} />, heat: <IconThermometer size={15} />, scan: <IconScanEye size={15} />, section: <IconSlice size={15} />, light: <IconBulb size={15} />,
  graphics: <IconMonitor size={15} />, rig: <IconBone size={15} />, parts: <IconTable size={15} />, library: <IconFolder size={15} />,
};
/** An icon's glyph, by the entry or panel it stands for. On a phone it stands without its name (S-F2b): a picture of the thing itself, and no
    two in one menu alike. */
/** Each solid's own outline: on a phone a picture is all there is of it. */
const SOLID_ICON: Record<string, ReactNode> = {
  box: <IconCube size={16} />, roundedBox: <IconSolidRounded size={16} />, sphere: <IconSolidBall size={16} />, cylinder: <IconSolidCylinder size={16} />, triangle: <IconSolidTriangle size={16} />,
  wedge: <IconSolidWedge size={16} />, pentagon: <IconSolidPentagon size={16} />, hexagon: <IconSolidHexagon size={16} />, octagon: <IconSolidOctagon size={16} />, star: <IconSolidStar size={16} />,
};
/** The picture of a tool, or null when none would say what it is: it stands as its word then (S-F2b). */
const quickIcon = (id: string, on = false): ReactNode => {
  if (id.startsWith("panel:")) return PANEL_ICON[id.slice(6)] ?? <IconSliders size={16} />;
  if (id.startsWith("shape:")) return SOLID_ICON[id.slice(6)] ?? null;
  if (id === "view:fit") return <IconMaximize size={16} />;
  switch (id) {
    case "try": return on ? <IconStop size={16} /> : <IconPlay size={16} />;
    case "strength": return on ? <IconStop size={16} /> : <IconDumbbell size={16} />;
    case "apart": return <IconPuzzle size={16} />;
    // What a tap on a part of a mechanism can do: set it going. Two gears turning each other.
    case "run": return <IconGears size={16} />;
    case "person": return <IconUser size={16} />;
    case "eyes": return <IconGlasses size={16} />;
    case "xray": case "scan:xray": return <IconScanEye size={16} />;
    case "scan:heat": return <IconThermometer size={16} />;
    case "closer": return <IconZoomIn size={16} />;
    case "again": return <IconReload size={16} />;
    case "way:form": case "clay": return <IconHand size={16} />;
    case "way:machine": return <IconWrench size={16} />;
    case "draw": return <IconDraft size={16} />;
    case "move": return <IconMove size={16} />;
    case "repeat": case "duplicate": return <IconCopyPlus size={16} />;
    case "delete": return <IconTrash size={16} />;
    case "group": return <IconGroup size={16} />;
    case "join": return <IconUnite size={16} />;
    case "subtract": return <IconSubtract size={16} />;
    case "enter": return <IconArrowRight size={16} />;
    case "isolate": return <IconFrame size={16} />;
    case "hide": return <IconEyeClosed size={16} />;
    case "unhide": return <IconEye size={16} />;
    case "breakrepeat": return <IconShatter size={16} />;
    case "several": return <IconGrid size={16} />;
    case "section": return <IconSlice size={16} />;
    case "comment": return <IconMessage size={16} />;
    case "undo": return <IconRotateCcw size={16} />;
    case "redo": return <IconRotateCw size={16} />;
    default: return null;
  }
};

/** The colours Autora sends the frame: the custom properties its own pages are drawn from (autora-3d/src/embed.ts maps them),
 *  and whether they are light or dark. */
const THEME_TOKENS = ["--bg", "--s1", "--s2", "--s4", "--text", "--text-2", "--text-3", "--accent", "--accent-deep", "--accent-light", "--danger", "--warn"];

function themeNow(): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  const out: Record<string, string> = { scheme: schemeNow() };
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
 *
 * It is a piece with no title bar (MD-6, docs/PANACEA-SPEC.md S-W1), on a phone too: the model floats on the board, its name is
 * on the handle, and every tool and setting is in its menu, the shared one (BoardMenu), drawn here from what the frame says it
 * holds (autora-3d/src/autora/piece.ts) when a right-click, a held finger or the menu key asks for it inside the frame (which
 * first picks what is under the pointer), or a right-click on the handle outside it. A panel's controls (Material's sliders,
 * Size & position's numbers) are drawn inside the menu by MenuControls and change the model live (S-M3).
 *
 *   frame -> here   menu, menu-update (its entries, panels and icons), status (what is picked, for the menu's label)
 *   here -> frame   tool (an entry picked), set (a control changed), menu-at (open it), menu-closed
 */
/** 3D's ten defaults for the row along its menu's top (S-M2a), in their fixed order: Try it (Stop, what the tapped part can do, somebody in it and Start over while it runs,
    when the rest does not apply; Stop testing and the load's settings while its strength is tested; Put back together while it is taken apart), start a shape, draw, See through, Take apart, then what a picked shape needs. Save, Undo and Redo follow (lastIcons). */
const CAD_DEFAULTS = ["try", "run", "person", "eyes", "closer", "again", "strength", "panel:strength", "panel:scan", "panel:heat", "panel:section", "shape:box", "draw", "xray", "apart", "panel:apart", "move", "panel:size", "panel:material", "group", "delete"];

/** In Form or Machine (the frame says which: its Tools for entry that is on), what a picked shape needs there, and the way to the other. */
const OWN_DEFAULTS: Record<"form" | "machine", string[]> = {
  form: ["move", "panel:sculpt", "panel:size", "panel:material", "way:machine", "panel:hair", "clay", "group", "delete"],
  machine: ["move", "panel:size", "panel:matter", "panel:joints", "way:form", "panel:ready", "panel:material", "group", "delete"],
};
/** On a phone, with a shape picked, its bar is what is done to that shape (S-F2b): for one, and for several. Try it keeps its place whatever was tapped: how the thing works is a tap away. */
const PICKED_BAR = ["move", "panel:size", "panel:material", "duplicate", "delete", "panel:edges", "try", "several"], SEVERAL_BAR = ["move", "join", "subtract", "panel:material", "delete", "several", "group"];
const defaultsFor = (has: (id: string) => boolean, phone: boolean): string[] => {
  const way = has("on:way:form") ? "form" : has("on:way:machine") ? "machine" : null;
  if (phone && has("move") && !["try", "strength", "apart"].some((id) => has(`on:${id}`))) return [...new Set([...(has("join") ? SEVERAL_BAR : PICKED_BAR), ...(way ? OWN_DEFAULTS[way] : []), ...CAD_DEFAULTS])];
  return way ? [...CAD_DEFAULTS.filter((id) => !OWN_DEFAULTS[way].includes(id)), ...OWN_DEFAULTS[way]] : CAD_DEFAULTS;
};

export function CadWindow({ sessionId, phone }: { sessionId: string; phone: boolean }) {
  const cad = useCadState();
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  /** Light or dark as the window opened, in the frame's address for its first paint: a change after goes by message, since a
      new address would load the modeller again. */
  const [scheme] = useState(schemeNow);
  /** The newest revision the frame is known to have: loaded into it, or made in it. */
  const known = useRef(-1);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [full] = useWindowFull();
  const root = useRef<HTMLDivElement>(null);
  /** Where the menu is drawn: on the board, over the pieces; on a phone over the page, since the chat's sheet lies over the
      board there and would cover it. */
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  const menuHost = useCallback((): HTMLElement | null => (phoneRef.current ? document.body : root.current?.closest<HTMLElement>(".pa-board") ?? root.current), []);
  const [menu, setMenu] = useState<({ x: number; y: number; at: { x: number; y: number } } & FrameMenu) | null>(null);
  const menuOpen = useRef(false);
  menuOpen.current = !!menu;
  /** What the frame says is picked and going on ("2 shapes · 1 hidden"): the menu's name for a screen reader. */
  const [status, setStatus] = useState("");
  const [loadNonce, setLoadNonce] = useState(0);
  const [keeping, setKeeping] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [name, rename] = usePieceName("cad", sessionId, cad.name);
  const post = useCallback((msg: Record<string, unknown>) => {
    frame.current?.contentWindow?.postMessage(msg, window.location.origin);
  }, []);
  const { flush, flushed } = useFrameFlush(useCallback(() => { if (ready.current) post({ autora3d: "flush" }); return ready.current; }, [post]));
  /** The model as it was at `known`: what a change made here and one made elsewhere are put together from (lib/together.ts). */
  const agreed = useRef<Model | null>(null);
  /** The model has moved on elsewhere while a change made here was on its way: taken in after it, if that did not. */
  const behind = useRef(false);
  /** The model as the server has it. */
  const read = useCallback(async (by: (send: () => Promise<Response>) => Promise<Response> = (send) => send()): Promise<Model> => {
    const res = await by(() => fetch(`/api/cad/${encodeURIComponent(sessionId)}/doc`));
    const body = (await res.json().catch(() => null)) as { doc?: Model; rev?: number; error?: string } | null;
    if (!res.ok || !body?.doc) throw new Error(body?.error ?? `Autora answered ${res.status}`);
    known.current = Number(body.rev ?? 0);
    agreed.current = body.doc;
    for (const k of picturesOf(body.doc).keys()) serverHas.current.add(k);
    return body.doc;
  }, [sessionId]);
  /** The same, sent to the frame. */
  const load = useCallback(async () => {
    try {
      post({ autora3d: "load", doc: await read() });
      setTrouble(null);
    } catch (err) {
      setTrouble(`The model could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [post, read]);

  /* What the person changed, saved. One request at a time, always the newest: a quick run of edits is one save. */
  const saving = useRef(false);
  const waiting = useRef<unknown>(null);
  /** The surface pictures the server holds: a save sends those by key, not again in full (lib/cadPictures.ts). */
  const serverHas = useRef(new Set<string>());
  const through = useAway((away) => { setUnsaved(away); setTrouble(away ? AWAY : null); });
  const save = useCallback(async (doc: unknown) => {
    waiting.current = doc;
    if (saving.current) return;
    saving.current = true;
    let told = false;
    try {
      while (waiting.current) {
        let next = waiting.current, slim = byReference(next as Model, serverHas.current);
        const res = await through(() => {
          // What is newest by now, when it is sent again.
          if (waiting.current) { next = waiting.current; slim = byReference(next as Model, serverHas.current); }
          waiting.current = null;
          return fetch(`/api/cad/${encodeURIComponent(sessionId)}/doc`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", ...asPage },
            body: JSON.stringify({ doc: slim.doc, rev: known.current }),
          });
        });
        const body = (await res.json().catch(() => null)) as { rev?: number; error?: string; missing?: string[]; why?: string } | null;
        if (res.status === 409 && Array.isArray(body?.missing)) {
          // The server let go of some pictures: send this model again with those whole (unless a newer one is waiting).
          for (const k of body.missing) serverHas.current.delete(k);
          waiting.current ??= next;
          continue;
        }
        if (res.status === 409) {
          // Autora, or the person on another page, changed the model since this page last had it: both changes are kept, and saved as one.
          const began = agreed.current, theirs = await read(through);
          await flush();
          const both = together(began ?? theirs, (waiting.current ?? next) as Model, theirs);
          waiting.current = JSON.stringify(both.doc) === JSON.stringify(theirs) ? null : both.doc;
          behind.current = false;
          post({ autora3d: "load", doc: both.doc });
          if (both.lost.length) setTrouble(`${overtaken(body?.why, "The same thing")}, so your last change to it here was not kept.`);
          told = both.lost.length > 0;
          continue;
        }
        if (!res.ok) throw new Error(body?.error ?? `Autora answered ${res.status}`);
        for (const k of slim.sent) serverHas.current.add(k);
        known.current = Math.max(known.current, Number(body?.rev ?? 0));
        agreed.current = next as Model;
        if (!told) setTrouble(null);
      }
    } catch (err) {
      setTrouble(`Your last change was not saved: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      saving.current = false;
    }
    if (behind.current) { behind.current = false; void load(); }
  }, [flush, load, post, read, sessionId, through]);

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
      } else if (msg.autora3d === "flushed") {
        flushed();
      } else if (msg.autora3d === "save") {
        // Ctrl+S in the model (the frame kept the browser's Save dialog shut): the menu's Save.
        saveRef.current();
      } else if (msg.autora3d === "menu" || (msg.autora3d === "menu-update" && menuOpen.current)) {
        const got = menuOf(msg as Record<string, unknown>);
        if (msg.autora3d === "menu-update") { setMenu((m) => (m ? { ...m, ...got } : m)); return; }
        /* At a point of the frame's own: drawn on the board (or on this window), where that point is. */
        const f = frame.current, host = menuHost();
        if (!f || !host) return;
        const m = msg as { x?: unknown; y?: unknown };
        const fr = f.getBoundingClientRect(), k = f.offsetWidth ? fr.width / f.offsetWidth : 1;
        const hr = host === document.body ? { left: 0, top: 0 } : host.getBoundingClientRect();
        const hk = host === root.current && host.offsetWidth ? host.getBoundingClientRect().width / host.offsetWidth : 1;
        const x = (fr.left + Number(m.x) * k - hr.left) / hk, y = (fr.top + Number(m.y) * k - hr.top) / hk;
        if (Number.isFinite(x) && Number.isFinite(y)) setMenu({ x, y, at: { x, y }, ...got });
      } else if (msg.autora3d === "status") {
        setStatus(String((msg as { text?: unknown }).text ?? "").slice(0, 200));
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
  }, [flushed, load, menuHost, post, save, sessionId]);

  // What the agent did, or the person on another page: the server says the model moved on, and who moved it.
  useEffect(
    () =>
      onCadState(() => {
        const now = cadStateNow();
        if (!now.open || now.rev === undefined || !ready.current) return;
        if (madeElsewhere(now) && now.rev > known.current) {
          // What the frame still holds is sent first: that is refused as made from an older model, and the two are put together.
          void flush().then(() => { if (saving.current) behind.current = true; else void load(); });
        } else known.current = Math.max(known.current, now.rev);
      }),
    [flush, load],
  );

  // Autora's theme, followed as it is changed in Settings.
  useEffect(() => {
    const watch = new MutationObserver(() => {
      if (ready.current) post({ autora3d: "theme", vars: themeNow() });
    });
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-font", "style"] });
    return () => watch.disconnect();
  }, [post]);

  /** The last edit, sent a quarter second after it, is on the server: asked for when the model is saved, and before the window goes. */
  const written = useCallback(async () => {
    await flush();
    for (let waited = 0; (saving.current || waiting.current) && waited < 30_000; waited += 50) await settle(50);
  }, [flush]);
  useEffect(() => beforeLeaving(written, true), [written]);
  /** Save: the last edit is in, then the model is kept in Artifacts. */
  const keep = useCallback(async () => {
    await written();
    return keptAs(await fetch(`/api/cad/${encodeURIComponent(sessionId)}/keep`, { method: "POST" }));
  }, [sessionId, written]);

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
  const saveRef = useRef(saveNow);
  saveRef.current = saveNow;
  useEffect(() => onPieceAction("cad", (action, arg) => {
    switch (action) {
      case "menu": post({ autora3d: "menu-at" }); return true;
      case "save": saveNow(); return true;
      case "load": setLoadNonce((n) => n + 1); return true;
      case "rename-to": rename(arg); return true;
      default: return false;
    }
  }), [post, saveNow, rename]);
  useEffect(() => { setPieceStatus("cad", { saving: keeping, unsaved, name }); }, [keeping, unsaved, name]);

  /** The settings an icon asked for: its group opens scrolled to it. */
  const wantSection = useRef<string | null>(null);
  const closeMenu = useCallback(() => {
    wantSection.current = null;
    setMenu(null);
    post({ autora3d: "menu-closed" });
    frame.current?.focus();
  }, [post]);

  /** The menu, built from what the frame holds now and the window's own entries (S-M6: what does not apply is left out). */
  const buildMenu = (m: FrameMenu): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const tool = (id: string) => () => post({ autora3d: "tool", id });
    const byId = new Map(m.entries.map((e) => [e.id, e]));
    const entry = (e: FrameEntry) => ({ label: e.label, icon: quickIcon(e.id, e.on) ?? undefined, keys: e.keys, heading: e.heading, act: tool(e.id) });
    const run = (fn: () => void) => () => { closeMenu(); fn(); };
    const setIn = (panel: string, id: string, value: unknown) => post({ autora3d: "set", panel, id, value });
    const panelItem = (p: FramePanel): BoardMenuItem => ({
      label: p.label, icon: PANEL_ICON[p.id],
      controls: () => <MenuControls controls={p.controls} set={(id, value) => setIn(p.id, id, value)} />,
    });
    const settingsItems: BoardMenuItem[] = SETTINGS.flatMap(([label, icon, ids]): BoardMenuItem[] => {
      const inIt = ids.flatMap((id) => m.panels.filter((p) => p.id === id));
      return inIt.length ? [{ label, icon, sections: inIt.map((p) => p.label), controls: () => <SettingsSections panels={inIt} focus={wantSection.current} set={setIn} /> }] : [];
    });
    /* The row's ten defaults, always in this order (S-M2a): one the model cannot use now (nothing picked to move) is passed
       over and the rest keep their order; Save, Undo and Redo last, as on every piece (S-M2b). */
    const why = "A default for 3D";
    const icons: BoardMenuIcon[] = defaultsFor((id) => (id.startsWith("on:") ? !!byId.get(id.slice(3))?.on : byId.has(id)), phoneRef.current).flatMap((id): BoardMenuIcon[] => {
      if ((id.endsWith("strength") && !byId.get("strength")?.on) || (id === "panel:apart" && !byId.get("apart")?.on)) return [];
      if (id.startsWith("panel:")) {
        const p = m.panels.find((x) => `panel:${x.id}` === id);
        // It opens the settings group the panel is in, at the panel's own place in it.
        return p ? [{ label: p.label, icon: quickIcon(id), act: () => { wantSection.current = p.label; }, opens: settingsOf(p.id) ?? p.label, why }] : [];
      }
      const e = byId.get(id);
      return e ? [{ label: e.label, icon: quickIcon(id, e.on), on: e.on, act: tool(id), why }] : [];
    });
    icons.push(...lastIcons({ why, save: saveNow, undo: { act: tool("undo"), off: !byId.has("undo") }, redo: { act: tool("redo"), off: !byId.has("redo") } }));
    const group = ([g, icon]: [string, ReactNode]): BoardMenuItem[] => {
      const list = m.entries.filter((e) => e.group === g);
      return list.length ? [{ label: g, icon, items: list.map(entry) }] : [];
    };
    // While the model is being tried or tested: Stop (and Start over), first and in no group.
    const running = ["try", "strength", "apart"].some((id) => byId.get(id)?.on) ? m.entries.filter((e) => e.group === "").map((e) => ({ ...entry(e), icon: quickIcon(e.id, e.on) })) : [];
    const items: BoardMenuItem[] = [...running, ...GROUPS.flatMap(group), ...settingsItems, ...m.panels.filter((p) => !settingsOf(p.id)).map(panelItem), ...LATER.flatMap(group)];
    // The one File group (S-W3). Clear empties the model: it is the piece's, in block ③.
    const clear = byId.get("clear");
    items.push(fileGroup({ key: "cad",
      save: { act: saveNow, off: shapes === 0 }, open: () => setLoadNonce((n) => n + 1),
      ...(shapes > 0 ? { duplicate: () => void makeCopy("cad", sessionId, written).catch((err: unknown) => setTrouble(`No copy was made: ${err instanceof Error ? err.message : String(err)}`)) } : {}),
      undo: { act: tool("undo"), off: !byId.has("undo") }, redo: { act: tool("redo"), off: !byId.has("redo") }, history: () => showHistory({ session: sessionId, mode: "cad" }),
      piece: clear && clear.group === "File" ? [{ ...entry(clear), icon: <IconTrash size={15} /> }] : [],
      out: m.entries.filter((e) => e.group === "File" && e.id.startsWith("export:")).map((e) => ({ ...entry(e), icon: <IconDownload size={15} /> })) }));
    // BoardMenu closes itself before an entry runs: the frame is told so it stops sending updates.
    const told = (it: BoardMenuItem): BoardMenuItem => ("items" in it ? { ...it, items: it.items.map((e) => ({ ...e, act: run(e.act) })) } : "act" in it ? { ...it, act: run(it.act) } : it);
    return { icons: icons.map((i) => (i.opens || phoneRef.current ? i : { ...i, act: run(i.act) })), items: items.map(told) };
  };

  /** Ask Autora, from the menu: a message to this chat about the model (what is picked is already in its briefing). */
  const ask = useCallback((text: string) => {
    closeMenu();
    const words = text.trim().slice(0, 4000);
    if (!words) return;
    void sendWords(sessionId, `[Autora 3D${name ? `: ${name.slice(0, 80)}` : ""}] ${words}`, { words, fromDoc: true })
      .then((ok) => { if (!ok) setTrouble(UNSENT); });
  }, [closeMenu, name, sessionId]);

  return (
    <div ref={root} className={`pdf-window cad-window is-windowless${phone ? " is-phone" : ""}${phone && full ? " is-full" : ""}`}>
      <LoadButton app="cad" session={sessionId} buttonHidden openNonce={loadNonce} />
      {trouble && <div className="pdf-problem" role="status">{trouble}</div>}
      <iframe
        ref={frame}
        className="pdf-frame"
        src={`/autora-3d/index.html?embed=autora&session=${encodeURIComponent(sessionId)}${phone ? "&phone=1" : ""}&piece=1&scheme=${scheme}`}
        title={`${name || "Untitled model"}, in Panacea · 3D${status ? ` (${status})` : ""}`}
        /* No sandbox attribute: this is Autora's own page, served from this origin under its own policy (server/caddesk.ts
           serveCad: scripts from itself only, framed by this app only), and a sandbox that keeps the origin is no sandbox. It
           needs its origin for its saved library, its downloads (STL, GLB) and its dialogs. Nothing the agent wrote runs in it:
           the model is data, and the page draws it with React and three.js. */
        allow="fullscreen"
      />
      {menu && (() => {
        const { icons, items } = buildMenu(menu);
        const host = menuHost();
        const m = <BoardMenu x={menu.x} y={menu.y} at={menu.at} label={status ? `${name || "Untitled model"}: ${status}` : name || "Untitled model"} icons={icons} items={items} pins="cad" live
          onClose={closeMenu} ask={ask} />;
        return host && host !== root.current ? createPortal(m, host) : m;
      })()}
    </div>
  );
}
