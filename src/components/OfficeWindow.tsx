import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SaveButton, keptAs, settle } from "./SaveButton";
import { LoadButton } from "./LoadButton";
import { setWritingFull, useWindowFull } from "../lib/fullscreen";
import { useCollab } from "../lib/collab";
import { TakeControl } from "./TakeControl";
import { onOfficePush, useOfficeWindow, type OfficeKind } from "../lib/officedesk";
import { OfficePages } from "./OfficePages";
import { useFrameTheme } from "../lib/frameTheme";
import { IconEdit, IconDownload, IconFile, IconMaximize, IconMinimize, IconPlus } from "./Icons";
import { sure } from "../lib/sure";
import { holdSurface } from "../lib/collab";
import { onPieceAction, pieceAction, setPieceStatus, type PieceAction } from "../lib/pieceBus";
import { workspaceMode, type WorkspaceMode } from "../lib/workspace";
import { frameSeed, keepAndShare } from "../lib/frameStore";

/**
 * The Pages, Slides or Sheets window: the document, presentation or spreadsheet the agent is
 * working on, in GenOffice's own editor for it, beside the conversation
 * (server/officedesk.ts).
 *
 * The editor is its own build (scripts/build-office.mjs), in a frame sandboxed
 * without an origin of its own -- it opens documents from anywhere -- so it
 * cannot reach this app or its API, and cannot even fetch its own files (a
 * login proxy in front of Autora turns those requests away). This component is
 * its only way out: it answers what the editor asks the host for (office/shim),
 * hands it the document, and passes on what the person changed.
 */
/** The editor each kind of document opens in (dist/office/web/<app>), and what a person calls the document. */
const APP: Record<OfficeKind, string> = { docx: "docs", pptx: "slides", xlsx: "sheets" };
const THING: Record<OfficeKind, string> = { docx: "document", pptx: "presentation", xlsx: "spreadsheet" };
/** The app each kind opens in, by its name. */
const NAME: Record<OfficeKind, string> = { docx: "Autora Pages", pptx: "Autora Slides", xlsx: "Autora Sheets" };
/** The document's name, a field in the window's bar: edit it and press Enter (or leave it) to rename; Escape puts it back. */
function DocTitle({ name, onRename }: { name: string; onRename: (name: string) => Promise<void> }) {
  const stem = name.replace(/\.(docx|pptx|xlsx)$/i, "");
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? stem;
  const commit = () => {
    const next = (draft ?? stem).trim();
    setDraft(null);
    if (next && next !== stem) void onRename(next);
  };
  return (
    <input
      className="st-song-name office-title"
      value={shown}
      size={Math.max(8, Math.min(40, shown.length + 1))}
      maxLength={100}
      aria-label="Document name"
      title={name}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
        if (e.key === "Escape") { setDraft(null); e.currentTarget.blur(); }
      }}
    />
  );
}

export function OfficeWindow({ sessionId, kind, phone }: { sessionId: string; kind: OfficeKind; phone: boolean }) {
  // The window for this app: Autora Pages, Autora Sheets and Autora Slides each have their own, all open at once.
  const word = useOfficeWindow(kind) ?? { open: false, kind };
  /** Slides and Sheets keep their document in an engine on the server, which the frame reaches through here. */
  const engine = kind !== "docx";
  const frame = useRef<HTMLIFrameElement>(null);
  /** The version of the document the editor was last given. */
  const shown = useRef(0);
  const wordRef = useRef(word);
  wordRef.current = word;
  const [trouble, setTrouble] = useState<string | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  /** How many times the editor has answered a save: Save waits for the next one rather than for a guessed time. */
  const saveAcks = useRef(0);
  /** Whether the editor in the frame is up and showing the document (it says so, `ready`); until then a page skeleton is shown. */
  const [booted, setBooted] = useState(false);
  /** What opening this window did, in words: it reopened a file, or it started a new one. */
  const [how, setHow] = useState<string | null>(null);
  const howSaid = useRef<string | null>(null);
  /** On a phone the pinned view is a third of the screen: editing wants all of it. */
  const [full, setFull] = useWindowFull();
  /* A phone starts with the pages as pictures (fast, kept, readable); the full editor is a tap away. */
  const [editing, setEditing] = useState(false);
  const pages = phone && !editing;
  /* On a phone, full screen is for writing (docs/PANACEA-SPEC.md, S-F6; the person, 2026-12-11): the board's Maximise, like the
     Edit button, opens the editor rather than the pictures of the pages, and once it is up the page has the caret. */
  const wantsCaret = useRef(false);
  /* Only a press does it: a window that was already full screen when this phone opened it (a desktop maximised it) still
     starts on the pictures, which are quick. */
  const wasFull = useRef(full);
  useEffect(() => {
    const pressed = full && !wasFull.current;
    wasFull.current = full;
    if (!phone || !pressed) return;
    wantsCaret.current = true;
    setEditing(true);
  }, [phone, full]);
  const collab = useCollab();
  const mine = collab.held.includes("office");
  /** A document or a sheet on a desktop is a piece with no title bar (docs/PANACEA-SPEC.md, section 3; a sheet since answer 9):
      its name and state are on the board's handle, its actions in its right-click menu (office/shim/rail.js), which reach this
      window by the piece bus. A deck keeps its window until Slides is converted. */
  const windowless = (kind === "docx" || kind === "xlsx") && !phone;
  const mode = workspaceMode(kind) as WorkspaceMode;
  const [loadNonce, setLoadNonce] = useState(0);
  const [saving, setSaving] = useState(false);
  /** Every call says which window it is about, since each app's document is open beside the chat at the same time. */
  const api = useCallback((path: string) => {
    const at = `/api/officedesk/${encodeURIComponent(sessionId)}${path}`;
    return `${at}${at.includes("?") ? "&" : "?"}kind=${kind}`;
  }, [sessionId, kind]);

  /* Say the window is really on screen. A tool may not report a document open until this has been sent, so which
     page is looking and which window it has is answered here rather than assumed (server/windowseen.ts). Sent again
     whenever the window changes, so it answers the open that has just happened. */
  useEffect(() => {
    if (!word.open || !sessionId) return;
    void fetch(`/api/officedesk/${encodeURIComponent(sessionId)}/seen`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }),
    }).catch(() => undefined);
  }, [sessionId, kind, word.open, word.rev]);

  const post = useCallback((msg: Record<string, unknown>, transfer?: Transferable[]) => {
    frame.current?.contentWindow?.postMessage(msg, "*", transfer ?? []);
  }, []);

  /** The document as the server has it now. */
  const fetchDocument = useCallback(async () => {
    const res = await fetch(api("/data"), { cache: "no-store" });
    if (!res.ok) throw new Error(`the server answered ${res.status}`);
    return await res.arrayBuffer();
  }, [api]);

  // What the editor asks of its host.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = e.data;
      if (!m || typeof m !== "object" || m.type !== "autora:office" || typeof m.id !== "number") return;
      const reply = (ok: boolean, value?: unknown, error?: string, transfer?: Transferable[]) =>
        post({ type: "autora:office-result", id: m.id, ok, value, error }, transfer);
      const payload = (m.payload && typeof m.payload === "object" ? m.payload : {}) as Record<string, any>;
      void (async () => {
        try {
          switch (m.op) {
            case "asset": {
              // Its fonts: only from the editor's own folder.
              const name = String(payload.name ?? "");
              if (!/^(docs|slides|sheets)\/assets\/[\w.-]+$/.test(name)) throw new Error("not one of the editor's files");
              const res = await fetch(`/office-app/${name}`);
              if (!res.ok) throw new Error(`the server answered ${res.status}`);
              const bytes = await res.arrayBuffer();
              reply(true, { bytes }, undefined, [bytes]);
              break;
            }
            case "open": {
              if (wordRef.current.kind && wordRef.current.kind !== "docx") {
                // A deck or a workbook is opened by its engine, from the file it has: this page is made known to it.
                const res = await fetch(api(`/page?rev=${wordRef.current.loadRev ?? 0}`), { method: "POST" });
                const body = (await res.json().catch(() => ({}))) as { path?: string; name?: string; error?: string };
                if (!res.ok) throw new Error(body.error ?? `the server answered ${res.status}`);
                reply(true, { path: body.path, name: body.name });
                break;
              }
              // The document the person is to see; later versions are pushed.
              shown.current = wordRef.current.loadRev ?? 0;
              const bytes = await fetchDocument();
              reply(true, { bytes, name: wordRef.current.name ?? "document.docx" }, undefined, [bytes]);
              break;
            }
            case "ipc":
            case "ipc-send": {
              // The editor's ipc, for the engine behind a deck or a workbook.
              const res = await fetch(api(`/${m.op}?rev=${wordRef.current.loadRev ?? 0}`), {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ channel: payload.channel, args: payload.args }),
              });
              const body = (await res.json().catch(() => ({}))) as { value?: unknown; error?: string };
              if (!res.ok) throw new Error(body.error ?? `the server answered ${res.status}`);
              reply(true, body.value ?? null);
              break;
            }
            case "store": {
              // An item the editor wrote that it wants back next time (its pins, what is used most): kept here, since the
              // frame has no storage of its own (src/lib/frameStore.ts).
              reply(keepAndShare(payload.key, payload.value ?? null));
              break;
            }
            case "save": {
              // Saved as they type: the server keeps the artifact current and tells the agent what changed.
              const res = await fetch(api("/save"), { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: payload.bytes as ArrayBuffer });
              if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `the server answered ${res.status}`);
              setTrouble(null);
              saveAcks.current += 1;
              reply(true, { ok: true });
              break;
            }
            case "ready": {
              // The editor has drawn the document: the skeleton in front of the frame goes.
              setBooted(true);
              reply(true, {});
              break;
            }
            case "presence": {
              void fetch(api("/presence"), { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => undefined);
              reply(true, {});
              break;
            }
            case "pick": {
              // What the person has picked in the editor, for the agent's next briefing.
              void fetch(api("/pick"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: String(payload.text ?? "") }) }).catch(() => undefined);
              reply(true, {});
              break;
            }
            case "ask": {
              // The editor's AI slot is Autora's chat: put the cursor there.
              document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Task"]')?.focus();
              reply(true, {});
              break;
            }
            case "list-artifacts": {
              // Session artifacts for the document's "/" file picker (same store as ArtifactsPage / notebooks).
              const res = await fetch("/api/artifacts", { cache: "no-store" });
              const data = (res.ok ? await res.json().catch(() => ({})) : {}) as {
                artifacts?: { id: string; name: string; mime?: string; session?: string; folder?: string }[];
                chats?: Record<string, string>;
              };
              const all = Array.isArray(data.artifacts) ? data.artifacts : [];
              const chats = data.chats ?? {};
              const chatFolder = chats[sessionId];
              const list = all
                .filter((a) => {
                  if (a.session === sessionId) return true;
                  const af = a.folder ?? (a.session ? chats[a.session] : undefined);
                  return Boolean(chatFolder && af === chatFolder);
                })
                .map((a) => ({ id: a.id, name: a.name, mime: a.mime ?? "" }));
              reply(true, { artifacts: list });
              break;
            }
            case "ask-selection": {
              // "Ask Autora" with a selection from the editor (Ask Autora contract in office/shim/rail.js).
              // Sends a prefixed user message to this session's chat, starting a new turn.
              const instruction = String(payload.instruction ?? "").trim();
              const range = String(payload.range ?? "");
              const attachments = Array.isArray(payload.attachments)
                ? payload.attachments.filter((x): x is string => typeof x === "string" && x.length > 0)
                : [];
              if (!instruction && attachments.length === 0) { reply(true, {}); break; }
              const appName = kind === "docx" ? "Pages" : kind === "xlsx" ? "Sheets" : "Slides";
              const prefix = range ? `[Autora ${appName}: ${range}] ` : `[Autora ${appName}] `;
              const selectedText = String(payload.text ?? "");
              /* A few words either side of the pick, so the agent changes the right one of several alike (server/docask.ts reads
                 them back). Kept to one line with no straight quote, as an attribute. */
              const near = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").replace(/"/g, "\u201d").slice(0, 80);
              const around = (["before", "after"] as const)
                .map((k) => (near(payload[k]) ? ` ${k}="${near(payload[k])}"` : ""))
                .join("");
              const body = selectedText
                ? `${prefix}${instruction}\n<selection${around}>\n${selectedText}\n</selection>`
                : `${prefix}${instruction}`;
              void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                // Tell the server this came from the document so it skips thinking and answers right away.
                body: JSON.stringify({ text: body, fromDoc: true, ...(attachments.length ? { attachments } : {}) }),
              }).catch(() => undefined);
              reply(true, {});
              break;
            }
            case "piece": {
              // An entry of the piece's menu in the frame: its owner does it (this window, or the board).
              pieceAction(mode, String(payload.action ?? "") as PieceAction);
              reply(true, {});
              break;
            }
            case "export-pdf": {
              const res = await fetch(api("/pdf"), { method: "POST" });
              if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `the server answered ${res.status}`);
              reply(true, {});
              break;
            }
            default:
              reply(true, {});
          }
        } catch (err: any) {
          if (m.op === "save") setTrouble(`That change was not saved: ${err?.message ?? err}`);
          reply(false, undefined, String(err?.message ?? err));
        }
      })();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [api, fetchDocument, post, kind, sessionId, mode]);

  // What the engine sends its editor page (webContents.send), passed on to the frame.
  useEffect(() => onOfficePush((msg) => {
    if (msg.rev !== wordRef.current.loadRev) return;
    post({ type: "autora:office-push", op: "ipc", payload: { channel: msg.channel, args: msg.args } });
  }), [post]);

  // The agent changed the document, or an earlier version came back: the editor opens it. (A deck or a
  // workbook is loaded again by the frame itself: its key follows loadRev.)
  useEffect(() => {
    if (engine || word.loadRev === undefined || shown.current === 0 || word.loadRev === shown.current) return;
    shown.current = word.loadRev;
    void fetchDocument()
      .then((bytes) => {
        post({ type: "autora:office-push", op: "load", payload: { bytes, name: wordRef.current.name ?? "document.docx" } }, [bytes]);
      })
      .catch((err: any) => setTrouble(`The document could not be loaded: ${err?.message ?? err}`));
  }, [engine, word.loadRev, fetchDocument, post]);

  const restore = useCallback(async (n: number) => {
    setVersionsOpen(false);
    try {
      const res = await fetch(api("/restore"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `the server answered ${res.status}`);
      setTrouble(null);
    } catch (err: any) {
      setTrouble(`That version could not be restored: ${err?.message ?? err}`);
    }
  }, [api]);

  /**
   * Whether the pane has a real box on screen yet. The window beside the chat keeps every open window mounted and
   * shows the chosen one, so a window that opens behind the one already showing is made while it has no box at all.
   * An editor started then sizes itself to nothing: the frame comes up with its ribbon over an empty grey page and
   * never draws the document, however long you wait -- seen in the running app, where the same frame that had been
   * grey drew its document the moment it was loaded at full size. So the heavy part is mounted once there is room.
   * Nothing is lost by waiting: the document is the server's, and the editor reads it as it starts.
   */
  const pane = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(false);
  /* The frame carries the page's theme, not Autora Violet, whichever theme is on. */
  useFrameTheme(frame);
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    // Once started, the engine must survive a hidden workspace mode with its unsaved document intact.
    const look = () => { if (el.clientWidth > 40 && el.clientHeight > 40) setRoom(true); };
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const versions = word.versions ?? [];
  const problem = trouble ?? word.problem ?? null;

  /** Save: the editor's own Ctrl+S (the picture of the pages on a phone has nothing unsaved), a moment for it to land,
      then the file in Artifacts written now and kept as a version. */
  const keep = useCallback(async () => {
    if (!pages) {
      // Wait for the editor's own acknowledgement of the save (it answers once the bytes have been written); if it has
      // nothing to save it sends none, so the wait ends after a moment either way and never hangs.
      const before = saveAcks.current;
      post({ type: "autora:office-save" });
      for (let waited = 0; waited < 1500 && saveAcks.current === before; waited += 50) await settle(50);
    }
    // A write that cannot finish is a failure the button can say, not a button left on "Saving…".
    let res: Response;
    try {
      res = await fetch(`/api/officedesk/${encodeURIComponent(sessionId)}/keep?kind=${kind}`, { method: "POST", signal: AbortSignal.timeout(20000) });
    } catch (err) {
      if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) throw new Error("Saving took too long. Try again.");
      throw err;
    }
    return keptAs(res);
  }, [kind, pages, post, sessionId]);

  /** New: a blank document, spreadsheet or presentation with a fresh name, in place of the one that is open (which is
      already saved as it was typed, and stays in Artifacts). */
  const [starting, setStarting] = useState(false);
  const startNew = useCallback(async () => {
    if (word.name && !(await sure(`Start a new ${THING[kind]}? ${word.name} is closed; it stays in Artifacts.`, "Start new"))) return;
    setStarting(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/new`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind }),
      });
      const body = (await res.json().catch(() => ({}))) as { name?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? `Autora answered ${res.status}`);
      const stem = String(body.name ?? "").replace(/\.(docx|pptx|xlsx)$/i, "");
      howSaid.current = body.name ?? "";
      setHow(`Started a new ${THING[kind]}${stem ? `: ${stem}` : ""}`);
      setTrouble(null);
    } catch (err) {
      setTrouble(`A new ${THING[kind]} could not be started: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setStarting(false);
    }
  }, [kind, sessionId, word.name]);

  /* The first document this window shows says how it came to be there: started new, or reopened from where it was left. */
  const stemOfName = (word.name ?? "").replace(/\.(docx|pptx|xlsx)$/i, "");
  useEffect(() => {
    if (!word.name || howSaid.current !== null) return;
    howSaid.current = word.name;
    // A piece says nothing on its own when it opens (docs/PANACEA-SPEC.md, S-P4): only what answers something the person did.
    if (windowless) return;
    const was = word.versions ?? [];
    const justNow = typeof word.since === "number" && Date.now() - word.since < 10000;
    setHow(was.length <= 1 && was[0]?.label === "Started by you" ? `Started a new ${THING[kind]}: ${stemOfName}`
      : justNow ? `Opened ${stemOfName}` : `Reopened ${stemOfName}`);
  }, [word.name, word.versions, word.since, kind, stemOfName, windowless]);
  // The line goes after a few seconds: it says what happened, it is not a standing label.
  useEffect(() => {
    if (!how) return;
    const t = window.setTimeout(() => setHow(null), 9000);
    return () => window.clearTimeout(t);
  }, [how]);

  /* The skeleton is up from the moment a frame starts until the editor says it has the document (or a while passes). */
  const frameKey = engine ? `${kind}-${word.loadRev ?? 0}` : kind;
  // What the editor kept from earlier visits (its pins, what is used most), read as each frame is drawn (src/lib/frameStore.ts).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const seed = useMemo(() => frameSeed(), [frameKey]);
  useEffect(() => {
    setBooted(false);
    const t = window.setTimeout(() => setBooted(true), 20000);
    return () => window.clearTimeout(t);
  }, [frameKey, editing]);

  /** The title was edited: the document is called that from now on (the server keeps the extension and tells the agent). */
  const rename = useCallback(async (name: string) => {
    try {
      const res = await fetch(api("/rename"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      if (!res.ok) setTrouble(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The name could not be changed.");
      else setTrouble(null);
    } catch { setTrouble("The name could not be changed."); }
  }, [api]);

  /* The piece's menu and handle ask; this window does what is its own. */
  const keepRef = useRef(keep); keepRef.current = keep;
  const startNewRef = useRef(startNew); startNewRef.current = startNew;
  const renameRef = useRef(rename); renameRef.current = rename;
  const fullRef = useRef({ full, setFull }); fullRef.current = { full, setFull };
  useEffect(() => onPieceAction(mode, (action, arg) => {
    const w = wordRef.current;
    switch (action) {
      // A phone's window is not a piece on the board, so its Maximise (the menu's Full screen) is its own full screen.
      case "max": if (!windowless) { fullRef.current.setFull(!fullRef.current.full); return true; } return false;
      case "save":
        setSaving(true);
        void keepRef.current().then(() => setTrouble(null), (err: unknown) => setTrouble(`Not saved: ${err instanceof Error ? err.message : String(err)}`)).finally(() => setSaving(false));
        return true;
      case "new": void startNewRef.current(); return true;
      case "load": setLoadNonce((n) => n + 1); return true;
      case "versions": setVersionsOpen((v) => !v); return true;
      case "download":
        if (w.working) { const a = document.createElement("a"); a.href = `/api/artifacts/${w.working}?download`; a.download = ""; document.body.appendChild(a); a.click(); a.remove(); }
        return true;
      case "pdf":
        void fetch(api("/pdf"), { method: "POST" }).then(async (res) => {
          const got = (await res.json().catch(() => ({}))) as { error?: string; opened?: boolean };
          if (!res.ok) throw new Error(got.error ?? `the server answered ${res.status}`);
          setHow(got.opened ? "Made a PDF of it, open in the PDF window and kept in Artifacts" : "Made a PDF of it in Artifacts");
        }).catch((err: unknown) => setTrouble(`No PDF was made: ${err instanceof Error ? err.message : String(err)}`));
        return true;
      case "duplicate":
        // Saved first, so the copy has what is on screen; the copy waits in Artifacts (one document per window).
        void keepRef.current().then(() => fetch(api("/duplicate"), { method: "POST" })).then(async (res) => {
          const got = (await res.json().catch(() => ({}))) as { error?: string; name?: string };
          if (!res.ok) throw new Error(got.error ?? `the server answered ${res.status}`);
          setHow(`Made a copy, ${got.name ?? "a copy"}, kept in Artifacts`);
        }).catch((err: unknown) => setTrouble(`No copy was made: ${err instanceof Error ? err.message : String(err)}`));
        return true;
      case "control": void holdSurface(sessionId, "office", !collab.held.includes("office")); return true;
      case "writes": {
        // You write / Autora writes, from the menu: the server holds it, and the agent is told when it changes.
        const next = wordRef.current.writes === "person" ? "agent" : "person";
        void fetch(api("/writes"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ writes: next }) })
          .then(async (res) => { if (!res.ok) setTrouble(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "That could not be changed."); })
          .catch(() => setTrouble("That could not be changed."));
        return true;
      }
      case "rename-to": if (typeof arg === "string" && arg.trim()) void renameRef.current(arg.trim()); return true;
      case "menu": {
        // A right-click on the handle: the menu opens inside the editor, at its top-left corner. The frame takes the focus
        // first, so the keys reach the menu and a click anywhere outside the editor (the board, another piece) closes it:
        // the editor puts its menu away when its frame loses the focus, and a frame that never had it is never told.
        frame.current?.focus();
        post({ type: "autora:office-push", op: "menu", payload: { x: 16, y: 16 } });
        return true;
      }
      default: return false;
    }
  }), [mode, api, post, sessionId, collab.held, windowless]);
  // A document being written in, full screen on a phone: the conversation shows as passing bubbles, not a button (S-F6).
  useEffect(() => {
    if (!(phone && full && kind === "docx" && !pages)) return;
    setWritingFull(true);
    return () => setWritingFull(false);
  }, [phone, full, kind, pages]);
  // The editor is up after Maximise or Edit: the frame takes the focus and the page its caret, ready to type.
  useEffect(() => {
    if (!phone || pages || !booted || !wantsCaret.current) return;
    wantsCaret.current = false;
    frame.current?.focus();
    post({ type: "autora:office-push", op: "focus", payload: {} });
  }, [phone, pages, booted, full, post]);
  // The menu in the frame shows who writes: told whenever it changes, and once the editor is up.
  useEffect(() => {
    if (kind !== "xlsx" && booted) post({ type: "autora:office-push", op: "writes", payload: { writes: word.writes === "person" ? "person" : "agent" } });
  }, [kind, booted, word.writes, post]);
  useEffect(() => { if (windowless) setPieceStatus(mode, { saving, unsaved: !!problem && /not saved|could not/i.test(problem), name: word.name ?? "" }); }, [windowless, mode, saving, problem, word.name]);

  return (
    <div ref={pane} className={`pdf-window office-window${phone ? " is-phone" : ""}${phone && full ? " is-full" : ""}${pages ? " is-pages" : ""}${windowless ? " is-windowless" : ""}`}>
      {windowless && <LoadButton app={kind === "docx" ? "pages" : "sheets"} session={sessionId} buttonHidden openNonce={loadNonce} />}
      {!windowless && <div className="pdf-bar">
        <span className="pdf-bar-ico" aria-hidden="true"><IconFile size={14} /></span>
        <span className="pdf-bar-app">{NAME[kind]}</span>
        {word.name
          ? <DocTitle name={word.name} onRename={rename} />
          : <span className="pdf-bar-name">{THING[kind]}</span>}
        <div className="spacer" />
        {/* On a phone the bar scrolls sideways, so the one control that starts editing comes first, where it cannot fall off the end. */}
        {pages && (
          <button className="btn icon ghost" onClick={() => { wantsCaret.current = true; setEditing(true); setFull(true); }} title="Edit by hand, full screen" aria-label="Edit"><IconEdit size={15} /></button>
        )}
        {versions.length > 0 && !phone && (
          <button
            className="pdf-pill"
            onClick={() => setVersionsOpen((v) => !v)}
            aria-expanded={versionsOpen}
            title="Earlier versions of this document"
          >
            Versions · {versions.length}
          </button>
        )}
        <button
          className={phone ? "btn icon ghost" : "pdf-pill"}
          onClick={() => void startNew()}
          disabled={starting}
          title={`Start a new, blank ${THING[kind]}`}
          aria-label={`New ${THING[kind]}`}
        >
          {phone ? <IconPlus size={15} /> : (starting ? "Starting…" : "New")}
        </button>
        <LoadButton app={kind === "docx" ? "pages" : kind === "xlsx" ? "sheets" : "slides"} session={sessionId} phone={phone} />
        <SaveButton onSave={keep} phone={phone} disabled={!word.name} />
        <TakeControl sessionId={sessionId} surface="office" mine={mine} phone={phone} thing="document" />
        {word.working && (
          <a
            className="btn icon ghost"
            href={`/api/artifacts/${word.working}?download`}
            title="Download the document as it is now"
            aria-label="Download the document as it is now"
          >
            <IconDownload size={14} />
          </a>
        )}
        {phone && editing && (
          <button className="btn icon ghost" onClick={() => setEditing(false)} title="Back to the pictures of the pages" aria-label="Page view"><IconFile size={15} /></button>
        )}
        {phone && !pages && (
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
      {versionsOpen && versions.length === 0 && windowless && <div className="office-how" role="status">There are no earlier versions yet.</div>}
      {versionsOpen && versions.length > 0 && (
        <ul className="pdf-versions" aria-label="Versions of this document">
          {windowless && <li className="pdf-versions-head"><b>Versions</b><button className="pdf-pill" onClick={() => setVersionsOpen(false)}>Close</button></li>}
          {[...versions].reverse().map((v) => (
            <li key={v.n}>
              <span className="pdf-version-main">
                <b>v{v.n}</b> {v.label}
                <small>{v.by === "agent" ? "Agent" : "You"} · {new Date(v.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>
              </span>
              <a className="pdf-pill" href={api(`/version/${v.n}`)} download>Download</a>
              {v.n !== versions[versions.length - 1].n && <button className="pdf-pill" onClick={() => void restore(v.n)}>Restore</button>}
            </li>
          ))}
        </ul>
      )}
      {problem && <div className="pdf-problem" role="status">{problem}</div>}
      {how && !problem && <div className="office-how" role="status">{how}</div>}
      {pages ? (
        room ? <OfficePages sessionId={sessionId} kind={kind} name={word.name ?? THING[kind]} rev={word.rev ?? 0} onEdit={() => { wantsCaret.current = true; setEditing(true); setFull(true); }} /> : null
      ) : (
        <div className="office-stage">
          {room && (
          <iframe
            key={frameKey}
            ref={frame}
            className="pdf-frame"
            src={`/office-app/${APP[kind]}/index.html${phone ? "?phone=1" : ""}`}
            title={`${word.name ?? THING[kind]}, in ${NAME[kind]}`}
            sandbox="allow-scripts allow-downloads allow-modals allow-popups"
            name={seed}
          />
          )}
          {/* While the editor starts: a page and a line of progress, never a bare black frame with one word on it. */}
          {!booted && (
            <div className="office-boot" role="status" aria-live="polite">
              <div className="office-boot-page" aria-hidden="true">
                <i style={{ width: "46%" }} /><i /><i /><i style={{ width: "82%" }} /><i /><i style={{ width: "64%" }} />
              </div>
              <span className="office-boot-line"><span className="attach-spin" aria-hidden="true" />Opening {word.name ? stemOfName : `your ${THING[kind]}`}…</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
