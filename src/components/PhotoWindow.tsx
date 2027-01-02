import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useWindowFull } from "../lib/fullscreen";
import { onThemeChange, plainColours } from "../lib/frameTheme";
import { onPhotoState, photoStateNow, usePhotoState } from "../lib/photodesk";
import { onPieceAction, pieceAction, pieceStatusOf, setPieceStatus } from "../lib/pieceBus";
import { usePieceName } from "../lib/pieceName";
import { autoraGroup, fileGroup, lastIcons } from "./panacea/pieceMenu";
import { schemeNow } from "../lib/scheme";
import { useWrites } from "../lib/useWrites";
import { photoGroups, type GroupName, type PhotoEntry, type PhotoRow } from "../lib/photoMenu";
import { layerChange, layerControls, toolChange, toolPanels, type PhotoTools } from "../lib/photoTools";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import { MenuControls } from "./panacea/MenuControls";
import { IconDownload, IconEye, IconImage, IconMousePointer, IconShapes, IconSliders, IconTitle, IconBrush, IconCrop, IconEraser, IconLayers, IconSelect, IconLooks } from "./Icons";
import { IconMove, IconWand } from "./ToolIcons";
import { beforeLeaving } from "../lib/leaving";
import { asPage, madeElsewhere, overtaken } from "../lib/page";
import { AWAY, useAway } from "../lib/away";
import { useFrameFlush } from "../lib/frameFlush";
import { keptAs, makeCopy, settle } from "./SaveButton";
import { LoadButton } from "./LoadButton";
import { UNSENT, sendWords } from "../lib/sendWords";
import { showHistory } from "../lib/pieceHistory";

/** What the editor says its menu has now (photo/overlay/autora.rs, `piece_frame`). */
type PhotoMenu = {
  /** Where a right-click on the picture was, in the frame's CSS pixels; null when the page asked. */
  at: { x: number; y: number } | null;
  /** The tool in use ("t:Brush"). */
  tool: string;
  picture: boolean;
  canUndo: boolean;
  canRedo: boolean;
  selection: boolean;
  /** Every tool and live command, with the section the editor files it under ("Paint", "Image › Adjustments"). */
  items: PhotoEntry[];
  /** The settings of the tool in hand (photo/overlay/tools.rs). */
  tools?: PhotoTools;
};

/** Where a chat's picture keeps the name the person gave it on its handle, when they gave it one. */

/** The layers themselves, in the group of what is done with them. */
const ALL_LAYERS = "All layers";

/** The piece's groups (src/lib/photoMenu.ts says what is in each). */
const GROUP_ICON: Record<GroupName, ReactNode> = {
  "Move and select": <IconMousePointer size={15} />,
  Paint: <IconBrush size={15} />,
  Retouch: <IconWand size={15} />,
  "Text and shapes": <IconShapes size={15} />,
  Image: <IconImage size={15} />,
  Filter: <IconLooks size={15} />,
  Layers: <IconLayers size={15} />,
  View: <IconEye size={15} />,
};
/** The download formats the File group offers: the editor saves them as a file, which the window offers as a download. */
const DOWNLOADS: Record<string, string> = {
  "c:file.export.quickExportAsPng": "As a PNG",
  "c:file.export.exportAs": "Export as…",
  "c:file.saveAs": "As a PSD or another format…",
};

/**
 * Autora Images: the photo editor, as a piece of work (docs/PANACEA-SPEC.md).
 *
 * The editor is PhotoCraft's (Rust, running as WebAssembly), built into /autora-photo/ and shown in a frame of this
 * origin, so the person has all of it: layers, masks, brushes, filters, type. The picture is not in the frame's hands:
 * it lives on the server (server/photodesk.ts), where the agent's photo_* tools work on it too. This component is the
 * wire between them, and the only one (the overlay in photo/overlay/autora.rs is the other end):
 *
 *   - the frame says it is up -> the picture is fetched and sent down;
 *   - the person changes it (the frame says so, after a pause in their edits) -> it is saved on the server;
 *   - the agent changes it (the server says so) -> the picture is fetched again and sent down;
 *   - the person saves or exports a file in the editor -> it is offered as a download here, since a frame cannot start one;
 *
 * It is a piece with no title bar and no tool bar (S-W1, MD-7), on a phone too: the picture floats on the board, its name is
 * on the handle, and every tool, panel and command is in its menu, the shared one (BoardMenu), opened by a right-click on the
 * picture or the menu key inside the frame, or from the handle outside it. The editor says what the menu has now (`menu`);
 * what has nothing to act on is left out (S-M6). The settings of the tool in hand and the look of the words are set in the menu
 * itself (S-M3), and so are the layers.
 */
export function PhotoWindow({ sessionId, phone }: { sessionId: string; phone: boolean }) {
  const photo = usePhotoState();
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  /** The newest revision the frame is known to have: loaded into it, or made in it. */
  const known = useRef(-1);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [full, setFull] = useWindowFull();
  const root = useRef<HTMLDivElement>(null);
  /** What the editor last said its menu has; null until it has said (the editor is a few megabytes). */
  const [data, setData] = useState<PhotoMenu | null>(null);
  /** Whether the editor has had a picture yet: until then it is not shown, as all it has is a home page of its own. */
  const [shows, setShows] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; at: { x: number; y: number } } | null>(null);
  const writes = useWrites(sessionId, "images", menu);
  const [loadNonce, setLoadNonce] = useState(0);
  const [keeping, setKeeping] = useState(false);
  const [name, rename] = usePieceName("photo", sessionId, photo.name);
  /* The frame's address is fixed for as long as the piece is up: changing it reloads the editor. */
  const [src] = useState(() => `/autora-photo/index.html?embed=autora&session=${encodeURIComponent(sessionId)}${phone ? "&phone=1" : ""}`);
  /** Where the menu is drawn: on the board, over the pieces; on a phone over the page, since the chat's sheet lies over the
      board there and would cover it. */
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  /** A phone's bar is up: it stays while the picture is worked on (S-F2a), so it is told what changed under it. */
  const barUp = useRef(false);
  barUp.current = phone && menu !== null;
  const menuHost = useCallback((): HTMLElement | null => (phoneRef.current ? document.body : root.current?.closest<HTMLElement>(".pa-board") ?? root.current), []);
  /** Open the menu at a point of the page (client pixels), drawn where its host is. */
  const openAt = useCallback((cx: number, cy: number) => {
    const host = menuHost();
    if (!host) return;
    const hr = host === document.body ? { left: 0, top: 0 } : host.getBoundingClientRect();
    const hk = host === root.current && host.offsetWidth ? host.getBoundingClientRect().width / host.offsetWidth : 1;
    const x = (cx - hr.left) / hk, y = (cy - hr.top) / hk;
    if (Number.isFinite(x) && Number.isFinite(y)) setMenu({ x, y, at: { x, y } });
  }, [menuHost]);
  const post = useCallback((msg: Record<string, unknown>, transfer: Transferable[] = []) => {
    frame.current?.contentWindow?.postMessage(msg, window.location.origin, transfer);
  }, []);

  const { flush, flushed } = useFrameFlush(useCallback(() => { if (ready.current) post({ autoraPhoto: "flush" }); return ready.current; }, [post]));

  /** Autora's light or dark and its colours, for what the editor draws: the ground round the picture and its dialogs. */
  const look = useCallback(() => {
    if (ready.current) post({ autoraPhoto: "look", light: schemeNow() === "light", ...plainColours({ ground: "--bg" }) });
  }, [post]);
  useEffect(() => onThemeChange(look), [look]);

  /** The picture as the server has it, sent to the frame; a chat that has none is given a blank one first. */
  const load = useCallback(async () => {
    const at = `/api/photo/${encodeURIComponent(sessionId)}`;
    try {
      let res = await fetch(`${at}/doc`, { cache: "no-store" });
      if (res.status === 404 && (await fetch(`${at}/open`, { method: "POST" })).ok) res = await fetch(`${at}/doc`, { cache: "no-store" });
      if (!res.ok) throw new Error(res.status === 404 ? "there is none yet" : `Autora answered ${res.status}`);
      const bytes = await res.arrayBuffer();
      known.current = Number(res.headers.get("X-Photo-Rev") ?? 0);
      post({ autoraPhoto: "load", name: "work.pcraft", bytes }, [bytes]);
      setTrouble(null);
    } catch (err) {
      setTrouble(`The picture could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [post, sessionId]);

  /* What the person changed, saved. One request at a time, always the newest: a quick run of edits is one save. */
  const saving = useRef(false);
  const waiting = useRef<ArrayBuffer | null>(null);
  const through = useAway((away) => { setPieceStatus("photo", { unsaved: away }); setTrouble(away ? AWAY : null); });
  const save = useCallback(async (bytes: ArrayBuffer) => {
    waiting.current = bytes;
    if (saving.current) return;
    saving.current = true;
    try {
      while (waiting.current) {
        let next = waiting.current;
        const res = await through(() => {
          next = waiting.current ?? next; // What is newest by now, when it is sent again.
          waiting.current = null;
          return fetch(`/api/photo/${encodeURIComponent(sessionId)}/doc`, {
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream", "X-Photo-Rev": String(known.current), ...asPage },
            body: next,
          });
        });
        const body = (await res.json().catch(() => null)) as { rev?: number; error?: string; why?: string } | null;
        if (res.status === 409) {
          // What is there now was made since this window last read it: that is taken, rather than undone unseen.
          waiting.current = null;
          await load();
          setTrouble(`${overtaken(body?.why, "The picture")}, so your last change here was not kept.`);
          break;
        }
        if (!res.ok) throw new Error(body?.error ?? `Autora answered ${res.status}`);
        known.current = Math.max(known.current, Number(body?.rev ?? 0));
        setTrouble(null);
      }
    } catch (err) {
      setTrouble(`Your last change was not saved: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      saving.current = false;
    }
  }, [load, sessionId, through]);

  /** A file the person saved or exported in the editor, as a download. */
  const offer = useCallback((name: string, bytes: ArrayBuffer) => {
    const url = URL.createObjectURL(new Blob([bytes]));
    const a = document.createElement("a");
    a.href = url;
    a.download = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").slice(0, 120) || "picture";
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }, []);

  // What the frame says.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.origin !== window.location.origin) return;
      const msg = e.data as { autoraPhoto?: string; name?: unknown; bytes?: unknown; json?: unknown } | null;
      if (!msg || typeof msg !== "object") return;
      if (msg.autoraPhoto === "ready") {
        ready.current = true;
        look();
        void load();
      } else if (msg.autoraPhoto === "changed" && msg.bytes instanceof ArrayBuffer) {
        void save(msg.bytes);
        // Worked on with a phone's bar open: there is a step to take back now.
        if (barUp.current) post({ autoraPhoto: "menu" });
      } else if (msg.autoraPhoto === "flushed") {
        flushed();
      } else if (msg.autoraPhoto === "file" && msg.bytes instanceof ArrayBuffer && typeof msg.name === "string") {
        offer(msg.name, msg.bytes);
      } else if (msg.autoraPhoto === "menu" && typeof msg.json === "string") {
        // What the menu has now; with a point, a right-click on the picture there (frame pixels) opened it.
        let got: PhotoMenu | null = null;
        try { got = JSON.parse(msg.json) as PhotoMenu; } catch { /* not ours */ }
        if (!got || !Array.isArray(got.items)) return;
        setData(got);
        if (got.picture) setShows(true);
        if (got.at && Number.isFinite(got.at.x) && Number.isFinite(got.at.y)) {
          const f = frame.current;
          const fr = f.getBoundingClientRect(), k = f.offsetWidth ? fr.width / f.offsetWidth : 1;
          openAt(fr.left + got.at.x * k, fr.top + got.at.y * k);
        }
      } else if (msg.autoraPhoto === "tools" && typeof msg.json === "string") {
        // A setting changed while the menu is open, or a typeface arrived: the controls show it.
        try { const tools = JSON.parse(msg.json) as PhotoTools; setData((d) => (d ? { ...d, tools } : d)); } catch { /* not ours */ }
      } else if (msg.autoraPhoto === "pick" && typeof msg.json === "string") {
        // The layer the person is on, for the agent's next briefing.
        let text = "";
        try { text = String((JSON.parse(msg.json) as { text?: unknown }).text ?? ""); } catch { /* not ours */ }
        void fetch(`/api/photo/${encodeURIComponent(sessionId)}/pick`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => undefined);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [flushed, load, look, offer, openAt, post, save, sessionId]);

  // Until the editor says it has the picture it was sent, it is asked again.
  useEffect(() => {
    if (shows) return;
    const t = window.setInterval(() => { if (ready.current && known.current >= 0) post({ autoraPhoto: "menu" }); }, 150);
    return () => window.clearInterval(t);
  }, [post, shows]);

  // What the agent did, or the person on another page: the server says the picture moved on, and who moved it.
  useEffect(
    () =>
      onPhotoState(() => {
        const now = photoStateNow();
        if (!now.open || now.rev === undefined || !ready.current) return;
        if (madeElsewhere(now) && now.rev > known.current) void load();
        else known.current = Math.max(known.current, now.rev);
      }),
    [load],
  );

  /** The editor's last edit, sent a short pause after it, is on the server: asked for when the picture is saved, and before the window goes. */
  const written = useCallback(async () => {
    await flush();
    for (let waited = 0; (saving.current || waiting.current) && waited < 30_000; waited += 50) await settle(50);
  }, [flush]);
  useEffect(() => beforeLeaving(written, true), [written]);
  /** Save: the last edit is in, then a PNG is kept in Artifacts. */
  const keep = useCallback(async () => {
    await written();
    return keptAs(await fetch(`/api/photo/${encodeURIComponent(sessionId)}/keep`, { method: "POST" }));
  }, [sessionId, written]);

  const keepRef = useRef(keep);
  keepRef.current = keep;
  const saveNow = useCallback(() => {
    if (!photoStateNow().size) return;
    setKeeping(true);
    // The handle says "Not saved" until a save goes through (S-W5).
    void keepRef.current().then(
      () => { setTrouble(null); setPieceStatus("photo", { unsaved: false }); },
      (err: unknown) => { setTrouble(`Not kept in Artifacts: ${err instanceof Error ? err.message : String(err)}`); setPieceStatus("photo", { unsaved: true }); },
    ).finally(() => setKeeping(false));
  }, []);

  /** Ask the editor what the menu has now, and open it at a point of the page: at once with what was said last, then as it says. */
  const ask = useCallback((cx: number, cy: number) => {
    post({ autoraPhoto: "menu" });
    openAt(cx, cy);
  }, [openAt, post]);

  /* Keys inside the frame, which is this origin's, that are the piece's and not the editor's: the menu key (or Shift+F10)
     opens the menu, and Ctrl+S (⌘S) is the piece's Save, as in every piece (S-S1), not the editor's download of a file. */
  const keyed = useRef<Window | null>(null);
  const saveRef = useRef(saveNow);
  saveRef.current = saveNow;
  const onFrameLoad = useCallback(() => {
    const win = frame.current?.contentWindow;
    if (!win || keyed.current === win) return;
    keyed.current = win;
    win.addEventListener("keydown", (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        saveRef.current();
        return;
      }
      if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
      e.preventDefault();
      e.stopPropagation();
      const r = frame.current?.getBoundingClientRect();
      if (r) ask(r.left + r.width / 3, r.top + r.height / 3);
    }, true);
  }, [ask]);

  /** An entry of the menu, picked: the editor runs it (a tool or one of its commands). */
  const run = useCallback((id: string) => {
    post({ autoraPhoto: "run", id });
    // The bar stays up after a pick: asked again, it shows the tool now in hand.
    if (barUp.current) post({ autoraPhoto: "menu" });
  }, [post]);
  const closeMenu = useCallback(() => {
    setMenu(null);
    frame.current?.focus();
  }, []);
  /** Something the menu cannot do, asked of the agent in this chat. */
  const askAutora = useCallback((text: string) => {
    closeMenu();
    const words = text.trim().slice(0, 4000);
    if (!words) return;
    void sendWords(sessionId, `[Autora Images${name ? `: ${name.slice(0, 80)}` : ""}] ${words}`, { words, fromDoc: true })
      .then((ok) => { if (!ok) setTrouble(UNSENT); });
  }, [closeMenu, name, sessionId]);

  const size = photo.size;
  const layers = photo.layers ?? 0;
  const shown = name || (size ? "Untitled picture" : "Images");
  useEffect(() => {
    setPieceStatus("photo", { saving: keeping, name: shown, working: undefined });
  }, [keeping, shown, size]);

  // The board's handle asks for what is this piece's own; the board does Maximise, Close and Rename's field.
  useEffect(() => onPieceAction("photo", (action, arg) => {
    switch (action) {
      case "menu": {
        const r = root.current?.getBoundingClientRect();
        if (r) ask(r.left + Math.min(48, r.width / 3), r.top + Math.min(48, r.height / 3));
        return true;
      }
      case "save": saveNow(); return true;
      case "load": setLoadNonce((n) => n + 1); return true;
      case "rename-to": rename(arg); return true;
      default: return false;
    }
  }), [ask, saveNow, rename]);

  /** The menu, built from what the editor says now (S-M6: what does not apply is left out). */
  const buildMenu = (d: PhotoMenu | null): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const go = (id: string) => () => run(id);
    const icons: BoardMenuIcon[] = [];
    const items: BoardMenuItem[] = [];
    const live = new Map((d?.items ?? []).filter((it) => it.enabled).map((it) => [it.id, it]));
    const picture = Boolean(d?.picture ?? size);
    if (d && picture) {
      // The row's defaults, always in this order (S-M2a): one that cannot be used now is passed over and the rest keep their
      // order; Save, Undo and Redo last, as on every piece (S-M2b).
      const why = "A default for images";
      const tool = (id: string, label: string, icon: ReactNode) => {
        // The one in hand opens its settings; any other is taken up.
        const mine = d.tool === id && d.tools ? toolPanels(d.tools).find((p) => p.id === (id === "t:Type" ? "words" : "tool"))?.label : undefined;
        if (live.has(id)) icons.push({ label, icon, on: d.tool === id, act: mine ? () => undefined : go(id), why, ...(mine ? { opens: mine } : {}) });
      };
      tool("t:Move", "Move", <IconMove size={16} />);
      tool("t:RectMarquee", "Select", <IconSelect size={16} />);
      tool("t:Crop", "Crop", <IconCrop size={16} />);
      tool("t:Brush", "Brush", <IconBrush size={16} />);
      tool("t:Eraser", "Eraser", <IconEraser size={16} />);
      tool("t:Type", "Text", <IconTitle size={16} />);
      const layers = d.tools ? layerControls(d.tools) : null;
      if (layers) icons.push({ label: "Layers", icon: <IconLayers size={16} />, act: () => undefined, opens: ALL_LAYERS, why });
      icons.push(...lastIcons({ why, save: saveNow, undo: { act: go("c:edit.undo"), off: !d.canUndo }, redo: { act: go("c:edit.redo"), off: !d.canRedo } }));

      // What the tool in hand is set to, and the words' look, first: set in the menu itself, on the picture as it changes (S-M3).
      const t = d.tools;
      if (t) for (const p of toolPanels(t)) {
        items.push({ label: p.label, icon: p.id === "words" ? <IconTitle size={15} /> : <IconSliders size={15} />,
          controls: () => <MenuControls controls={p.controls} set={(id, value) => {
            const change = toolChange(t, p.id, id, value, d.at);
            if (change) post({ autoraPhoto: "set", json: JSON.stringify(change) });
            if (id.startsWith("do:")) closeMenu();
          }} /> });
      }
      const row = (r: PhotoRow) => ({ label: r.label, act: go(r.id), ...(r.heading ? { heading: r.heading } : {}) });
      const list: BoardMenuItem[] = layers ? [{ label: ALL_LAYERS, controls: () => <MenuControls controls={layers} set={(id, value) => post({ autoraPhoto: "set", json: JSON.stringify(layerChange(id, value)) })} /> }] : [];
      for (const g of photoGroups(d.items)) {
        items.push({ label: g.label, icon: GROUP_ICON[g.label], folder: [...(g.label === "Layers" ? list : []), ...g.rows.map(row), ...g.subs.map((sub) => ({ label: sub.label, items: sub.rows.map(row) }))] });
      }
    }
    const maxed = pieceStatusOf("photo").maxed;
    const downloads = picture ? Object.entries(DOWNLOADS).filter(([id]) => live.has(id)).map(([id, label]) => ({ label, icon: <IconDownload size={15} />, act: go(id), heading: "Download" })) : [];
    // The one File group (S-W3); who makes the picture (S-G1) in Autora.
    items.push(fileGroup({ key: "photo",
      save: { act: saveNow, off: !picture }, open: () => setLoadNonce((n) => n + 1),
      ...(picture ? { duplicate: () => void makeCopy("photo", sessionId, written).catch((err: unknown) => setTrouble(`No copy was made: ${err instanceof Error ? err.message : String(err)}`)) } : {}),
      undo: { act: go("c:edit.undo"), off: !d?.canUndo }, redo: { act: go("c:edit.redo"), off: !d?.canRedo }, history: () => showHistory({ session: sessionId, mode: "photo" }),
      max: { act: () => { if (!pieceAction("photo", "max")) setFull(!full); }, maxed: !!maxed || (phone && full) },
      out: downloads }));
    const ag = autoraGroup({ writes });
    if (ag) items.push(ag);
    // BoardMenu closes itself before an entry runs: put the keys back in the editor too.
    const told = (it: BoardMenuItem): BoardMenuItem => ("folder" in it ? { ...it, folder: it.folder.map(told) } : "items" in it ? { ...it, items: it.items.map((e) => ({ ...e, act: () => { closeMenu(); e.act(); } })) } : "act" in it ? { ...it, act: () => { closeMenu(); it.act(); } } : it);
    return { icons: icons.map((i) => (i.opens || phone ? i : { ...i, act: () => { closeMenu(); i.act(); } })), items: items.map(told) };
  };

  /* With the menu open the picture is behind glass: a press there puts the menu away and is not a dab of the brush, a right-click
     opens it in the new place. The glass goes a moment after the menu, once the press that closed it is over. None on a phone: there
     the menu is not over the picture, and the tool picked in its bar works with it open (S-F2a). */
  const open = menu !== null;
  const [glass, setGlass] = useState(false);
  useEffect(() => {
    if (open) { setGlass(true); return; }
    const t = window.setTimeout(() => setGlass(false), 350);
    return () => window.clearTimeout(t);
  }, [open]);

  return (
    <div ref={root} className={`pdf-window photo-window is-windowless ${phone ? "is-phone" : "is-desk"}${phone && full ? " is-full" : ""}`}>
      <LoadButton app="photo" session={sessionId} buttonHidden openNonce={loadNonce} />
      {trouble && <div className="pdf-problem" role="status">{trouble}</div>}
      <iframe
        ref={frame}
        className="pdf-frame"
        style={shows ? undefined : { visibility: "hidden" }}
        src={src}
        onLoad={onFrameLoad}
        title={`${shown}${size ? `, ${layers === 1 ? "1 layer" : `${layers} layers`}` : ""}, in Panacea · Images`}
        /* No sandbox attribute: this is PhotoCraft's page with Autora's overlay, served from this origin under its own
           policy (server/photodesk.ts servePhoto: scripts and WebAssembly from itself only, framed by this app only), and
           a sandbox that keeps the origin is no sandbox. It needs its origin for its saved preferences and its WebGL. Nothing
           the agent wrote runs in it: the picture is data, and the editor draws it. */
        allow="fullscreen; clipboard-read; clipboard-write"
      />
      {glass && !phone && <div className="photo-glass" aria-hidden="true" onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const f = frame.current;
        if (!f) return;
        const r = f.getBoundingClientRect(), k = r.width / f.offsetWidth || 1;
        post({ autoraPhoto: "menu", x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k });
      }} />}
      {menu && (() => {
        const { icons, items } = buildMenu(data);
        const host = menuHost();
        const m = <BoardMenu x={menu.x} y={menu.y} at={menu.at} label={shown} icons={icons} items={items} pins="images" live
          onClose={closeMenu} ask={askAutora} />;
        return host && host !== root.current ? createPortal(m, host) : m;
      })()}
    </div>
  );
}
