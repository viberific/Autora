import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SaveButton, settle } from "./SaveButton";
import { LoadButton, loadInto } from "./LoadButton";
import { LibraryPicker } from "./LibraryPicker";
import { loadable } from "../lib/loadable";
import { useWindowFull } from "../lib/fullscreen";
import { holdSurface, useCollab } from "../lib/collab";
import { TakeControl } from "./TakeControl";
import { useDeskState } from "../lib/pdfdesk";
import { useBootWatch } from "../lib/bootWatch";
import { onSpectraEvent } from "../lib/spectra";
import { useFrameTheme } from "../lib/frameTheme";
import { IconDownload, IconFile, IconMaximize, IconMinimize } from "./Icons";
import { onPieceAction, pieceAction, setPieceStatus, type PieceAction } from "../lib/pieceBus";
import { frameSeed, keepFrameItem } from "../lib/frameStore";

/** What the PDF's menu may ask of the window or the board (spectra-editor/src/autora/piece-menu.ts PIECE_ACTS). */
const MENU_ACTIONS = new Set<PieceAction>(["save", "load", "rename", "download", "versions", "duplicate", "control", "linkto", "max", "close"]);

/**
 * The PDF window: the file the agent is working on, in Spectra-PDF's editor.
 *
 * Spectra's own renderer is a build of its own (spectra-editor/), served at
 * /spectra-editor/. It ran as a Tauri desktop app, talking to Rust over IPC;
 * here those commands go to Autora's server, which owns what each one means
 * (server/spectra.ts, server/spectra/commands.ts), and the engine that had been
 * a Rust child process runs beside it.
 *
 * The frame is sandboxed without an origin of its own -- it renders PDFs from
 * anywhere -- so it cannot reach this app or its API. This component is its
 * only way out: it answers the frame's commands over HTTP and relays the
 * events the frame asked for. That is the whole of the wire between them; the
 * editor's own state, its UI and its history are its own.
 *
 * On a desktop it is a piece on the board with no title bar (docs/PANACEA-SPEC.md, section 3): the board draws its handle,
 * and everything this window's bar held (Load, Save, Take control, Download) is in the PDF's menu, inside the frame
 * (spectra-editor/src/autora/piece.tsx). The menu asks for those here, and this window does them or hands them to the board.
 * A phone keeps the bar, and the same menu opens inside the frame on a press and hold on the page, as Pages' does. What it asks
 * comes here too; on a phone there is no handle to rename, link or close, and Maximise is the window's full screen.
 */
export function SpectraWindow({ sessionId, phone }: { sessionId: string; phone: boolean }) {
  const desk = useDeskState();
  const frame = useRef<HTMLIFrameElement>(null);
  /** The event names the frame has asked to be told about. */
  const wanted = useRef(new Set<string>());
  const [trouble, setTrouble] = useState<string | null>(null);
  /** A line that something was done (Duplicate), gone after a few seconds. */
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(t);
  }, [notice]);
  /** History, from the PDF's menu: the versions the server keeps of the file (server/pdfdesk.ts snapshot), newest first (PD-4). */
  const [versionsOpen, setVersionsOpen] = useState(false);
  const versions = desk.versions ?? [];
  const restore = useCallback(async (n: number) => {
    setVersionsOpen(false);
    try {
      const res = await fetch(`/api/pdfdesk/${encodeURIComponent(sessionId)}/restore`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `the server answered ${res.status}`);
      setTrouble(null);
    } catch (err: unknown) {
      setTrouble(`That version could not be restored: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [sessionId]);
  /* Whether this server can run the PDF editor at all (its page and its engine, server/tools.ts installedWindows). When it
     cannot, the window says so in place of the editor: the editor's own page used to open on a full set of tools and a
     "Could Not Open" dialog. Unknown until the server answers, and unknown is not "missing". */
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/settings").then((r) => r.json())
      .then((body: { tools?: { installed?: Record<string, boolean> } }) => { if (live) setMissing(body?.tools?.installed?.pdf === false); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  /* Say the window is really on screen. A tool may not report a PDF open until this has been sent, so a window
     nobody can see is reported as a failure instead of an "it is open" (server/windowseen.ts). */
  useEffect(() => {
    if (!desk.open) return;
    void fetch(`/api/pdfdesk/${encodeURIComponent(sessionId)}/seen`, { method: "POST" }).catch(() => undefined);
  }, [sessionId, desk.open, desk.rev]);

  /* The editor's own Open (its File menu) asks for a file, and this window has no desktop file dialog: Autora's own
     picker is shown instead (server/pdfdesk.ts askOpen). Nothing about the open file changes unless one is chosen. */
  const [asking, setAsking] = useState(false);
  const asked = useRef(0);
  const closeAsk = useCallback(() => {
    setAsking(false);
    void fetch(`/api/pdfdesk/${encodeURIComponent(sessionId)}/ask`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clear: true }),
    }).catch(() => undefined);
  }, [sessionId]);
  useEffect(() => {
    if (!desk.ask || desk.ask === asked.current) return;
    asked.current = desk.ask;
    setAsking(true);
  }, [desk.ask]);

  /** Bumped when the agent changes the document under the editor: the frame is
   *  loaded again, which is the only way it re-reads a file it already has. */
  const [generation, setGeneration] = useState(0);
  // What the editor kept from earlier visits (its menu's pins), handed to each new frame by name.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const seed = useMemo(() => frameSeed(), [generation]);
  /** The frame has said it is up (it is asked again after each reload). */
  const booted = useRef(false);
  useEffect(() => { booted.current = false; }, [generation]);
  /* A right-click on the handle while the editor is still starting: the menu is asked for once it is up, rather than the
     request going to a frame with nothing listening yet and the click doing nothing. */
  const menuWaiting = useRef(false);
  useBootWatch(() => booted.current, generation, "PDF editor", setTrouble);
  /* Whether the person has taken the PDF for themselves: the agent leaves the
     file alone until they hand it back. Autora's own surface, not the editor's
     -- the editor does not know this window exists. */
  const mine = useCollab().held.includes("pdf");
  /** On a phone the pinned view is a third of the screen: editing wants all of it. */
  const [full, setFull] = useWindowFull();
  /** A desktop's PDF is a piece with no title bar: its menu is the bar (see above). */
  const windowless = !phone;
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [loadNonce, setLoadNonce] = useState(0);
  const mineRef = useRef(mine);
  mineRef.current = mine;

  const post = useCallback((msg: Record<string, unknown>) => {
    frame.current?.contentWindow?.postMessage(msg, "*");
  }, []);
  useFrameTheme(frame);

  /** One command from the editor, answered by Autora's server. */
  const invoke = useCallback(
    async (msg: { id?: unknown; command?: unknown; args?: unknown }) => {
      const { id, command } = msg;
      if (typeof id !== "number" || typeof command !== "string") return;
      try {
        const res = await fetch(`/api/spectra/invoke?session=${encodeURIComponent(sessionId)}`, {
          method: "POST",
          /* Not application/json: the app's own JSON parser stops at 5 MB, and a
             command carrying a document's bytes is bigger than that. text/plain
             is read by the route's own parser, which has room for it. */
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ command, args: msg.args ?? {} }),
        });
        const body = (await res.json().catch(() => null)) as { result?: unknown; error?: { message?: string } } | null;
        const failure = body?.error ?? (res.ok ? null : { message: `Autora answered ${res.status}` });
        post({ type: "autora:spectra:result", id, ok: !failure, value: failure ?? body?.result });
        if (!failure) setTrouble(null);
      } catch (err: any) {
        post({ type: "autora:spectra:result", id, ok: false, value: { message: String(err?.message ?? err) } });
      }
    },
    [post, sessionId],
  );

  /** Save: the editor's own Save, pressed now; the file in Artifacts follows it a moment later (server/pdfdesk.ts). */
  const savedNow = useRef<((ok: boolean) => void) | null>(null);
  const keep = useCallback(async () => {
    const ok = await new Promise<boolean>((resolve) => {
      const t = setTimeout(() => done(false), 12_000);
      function done(v: boolean) { clearTimeout(t); savedNow.current = null; resolve(v); }
      savedNow.current = done;
      post({ type: "autora:spectra:save" });
    });
    if (!ok) throw new Error("The editor did not finish saving");
    await settle(800);
    return desk.name ? `Kept in Artifacts as ${desk.name}` : "Saved";
  }, [desk.name, post]);

  /* The menu and the handle ask; this window does what is its own, and the board does the rest (Board.tsx: Maximise, Close,
     Rename's field, Link to…). Only "Saving…" or "Not saved" is ever said on the handle (S-W5). */
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const working = useRef(desk.working);
  working.current = desk.working;
  const fullRef = useRef({ full, setFull });
  fullRef.current = { full, setFull };
  useEffect(() => {
    return onPieceAction("pdf", (action, arg) => {
      switch (action) {
        // A phone's window is not a piece on the board, so its Maximise is its own full screen.
        case "max": if (!windowless) { fullRef.current.setFull(!fullRef.current.full); return true; } return false;
        case "save":
          setSaving(true);
          void keepRef.current().then(() => { setUnsaved(false); setTrouble(null); }, (err: unknown) => { setUnsaved(true); setTrouble(`Not saved: ${err instanceof Error ? err.message : String(err)}`); }).finally(() => setSaving(false));
          return true;
        case "load": setLoadNonce((n) => n + 1); return true;
        case "download":
          if (working.current) { const a = document.createElement("a"); a.href = `/api/artifacts/${working.current}?download`; a.download = ""; document.body.appendChild(a); a.click(); a.remove(); }
          return true;
        case "control": void holdSurface(sessionId, "pdf", !mineRef.current); return true;
        case "versions": setVersionsOpen((v) => !v); return true;
        case "duplicate":
          // Saved first, so the copy has what is on the page; it waits in Artifacts (one PDF per window).
          void keepRef.current().then(() => fetch(`/api/pdfdesk/${encodeURIComponent(sessionId)}/duplicate`, { method: "POST" })).then(async (res) => {
            const got = (await res.json().catch(() => ({}))) as { error?: string; name?: string };
            if (!res.ok) throw new Error(got.error ?? `the server answered ${res.status}`);
            setTrouble(null);
            setNotice(`Made a copy, ${got.name ?? "a copy"}, kept in Artifacts`);
          }).catch((err: unknown) => setTrouble(`No copy was made: ${err instanceof Error ? err.message : String(err)}`));
          return true;
        case "rename-to":
          if (typeof arg === "string" && arg.trim()) {
            void fetch(`/api/pdfdesk/${encodeURIComponent(sessionId)}/rename`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: arg.trim() }) })
              .then(async (res) => { if (!res.ok) setTrouble(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The PDF could not be renamed."); })
              .catch(() => setTrouble("The PDF could not be renamed."));
          }
          return true;
        case "menu":
          // A right-click on the handle: the menu opens inside the editor, at its top-left corner. The frame takes the focus
          // first, so the keys reach the menu and a click outside the editor puts it away.
          frame.current?.focus();
          if (booted.current) post({ type: "autora:spectra:menu", x: 16, y: 16 });
          else menuWaiting.current = true;
          return true;
        default: return false;
      }
    });
  }, [windowless, sessionId, post]);
  useEffect(() => { if (windowless) setPieceStatus("pdf", { saving, unsaved, name: desk.name ?? "" }); }, [windowless, saving, unsaved, desk.name]);
  // The menu says Take control or Hand back.
  useEffect(() => { post({ type: "autora:spectra:held", held: mine }); }, [mine, post]);

  // What the frame says: it is up, it wants an event, or it is closing.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const msg = e.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "autora:spectra:invoke") {
        void invoke(msg);
      } else if (msg.type === "autora:spectra:store") {
        // An item the editor wants back next time (its menu's pins): kept here, since the frame has no storage of its own.
        keepFrameItem(msg.key, msg.value ?? null);
      } else if (msg.type === "autora:spectra:saved") {
        savedNow.current?.(msg.ok !== false);
      } else if (msg.type === "autora:spectra:asset" && typeof msg.id === "number" && typeof msg.path === "string") {
        // pdf.js's data files for the frame, fetched here, where the request carries what a login proxy wants.
        const id = msg.id;
        const path: string = msg.path;
        const answer = (status: number, mime: string | null, body: ArrayBuffer | null) => {
          const target = frame.current?.contentWindow;
          if (!target) return;
          target.postMessage({ type: "autora:spectra:asset-result", id, status, mime, body }, "*", body ? [body] : []);
        };
        if (!/^\/spectra-editor\/pdfjs\/[\w./-]+$/.test(path) || path.includes("..")) { answer(403, null, null); return; }
        void fetch(path)
          .then(async (res) => answer(res.status, res.headers.get("content-type"), res.ok ? await res.arrayBuffer() : null))
          .catch(() => answer(502, null, null));
      } else if (msg.type === "autora:spectra:pick" && typeof msg.text === "string") {
        // The words the person has selected in the page, for the agent's next briefing.
        void fetch(`/api/pdfdesk/${encodeURIComponent(sessionId)}/pick`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: msg.text }) }).catch(() => undefined);
      } else if (msg.type === "autora:spectra:piece" && typeof msg.action === "string") {
        // An entry of the PDF's menu: this window does it, or the board does (see above).
        if (MENU_ACTIONS.has(msg.action as PieceAction)) pieceAction("pdf", msg.action as PieceAction);
      } else if (msg.type === "autora:spectra:ask" && typeof msg.instruction === "string") {
        /* Ask Autora, from the PDF's menu: a message to this session's chat, with the words picked on the page (and their
           page), as Pages sends its own (OfficeWindow.tsx, "ask-selection"). */
        const instruction = msg.instruction.trim().slice(0, 4000);
        const picked = typeof msg.picked === "string" ? msg.picked.trim().slice(0, 400) : "";
        if (instruction) {
          void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: picked ? `[Autora PDF] ${instruction}\n<selection>\n${picked}\n</selection>` : `[Autora PDF] ${instruction}`, fromDoc: true }),
          }).catch(() => undefined);
        }
      } else if (msg.type === "autora:spectra:listen" && typeof msg.event === "string") {
        wanted.current.add(msg.event);
      } else if (msg.type === "autora:spectra:error" && typeof msg.message === "string") {
        // The editor threw on its way up or while running: shown, rather than left as a grey frame.
        setTrouble(`The PDF editor hit an error: ${msg.message.slice(0, 200)}`);
      } else if (msg.type === "autora:spectra:ready") {
        booted.current = true;
        setTrouble(null);
        /* The editor has booted: tell it to take the document, if it did not
           get one already. The frame can be up before the desk has the file
           (the window opens with the desk's own change), and an editor that
           asked once and found nothing would sit on Home for good. */
        frame.current.contentWindow?.postMessage({ type: "autora:spectra:event", event: "app:openFile", payload: {} }, "*");
        frame.current.contentWindow?.postMessage({ type: "autora:spectra:held", held: mineRef.current }, "*");
        if (menuWaiting.current) {
          menuWaiting.current = false;
          frame.current.contentWindow?.postMessage({ type: "autora:spectra:menu", x: 16, y: 16 }, "*");
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [invoke, sessionId]);

  // The server's pushes for this session, on to the frame that asked for them.
  useEffect(
    () =>
      onSpectraEvent(({ event, payload }) => {
        /* The agent edited the document: the editor's own event is no use here
           (a hand-over of a path it already has open only focuses the tab), so
           the frame is reloaded and opens the file as it is now. */
        if (event === "autora:reload") {
          setGeneration((n) => n + 1);
          return;
        }
        if (wanted.current.has(event)) post({ type: "autora:spectra:event", event, payload });
      }),
    [post],
  );

  return (
    <div className={`pdf-window${phone ? " is-phone" : ""}${phone && full ? " is-full" : ""}${windowless ? " is-windowless" : ""}`}>
      {asking && (
        <LibraryPicker
          tabs={["files"]}
          title="Open a PDF"
          action="Open"
          filter={(f) => loadable("pdf", f)}
          single
          onClose={closeAsk}
          onPick={(picked) => {
            const file = picked.files[0];
            closeAsk();
            if (!file) return;
            void loadInto("pdf", sessionId, file).catch((err: unknown) => setTrouble(err instanceof Error ? err.message : String(err)));
          }}
        />
      )}
      {windowless && <LoadButton app="pdf" session={sessionId} buttonHidden openNonce={loadNonce} />}
      {!windowless && <div className="pdf-bar">
        <span className="pdf-bar-ico" aria-hidden="true"><IconFile size={14} /></span>
        <span className="pdf-bar-app">Documents</span>
        <span className="pdf-bar-name" title={desk.name ?? undefined}>{desk.name ?? "PDF"}</span>
        <div className="spacer" />
        <LoadButton app="pdf" session={sessionId} phone={phone} openNonce={loadNonce} />
        <SaveButton onSave={keep} phone={phone} disabled={!desk.name} />
        <TakeControl sessionId={sessionId} surface="pdf" mine={mine} phone={phone} thing="PDF" />
        {desk.working && (
          <a
            className="btn icon ghost"
            href={`/api/artifacts/${desk.working}?download`}
            title="Download the file as it is now"
            aria-label="Download the file as it is now"
          >
            <IconDownload size={14} />
          </a>
        )}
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
      {versionsOpen && (
        <ul className="pdf-versions" aria-label="Versions of this PDF">
          <li className="pdf-versions-head"><b>History</b><button className="pdf-pill" onClick={() => setVersionsOpen(false)}>Close</button></li>
          {versions.length === 0 && <li>There are no earlier versions yet.</li>}
          {[...versions].reverse().map((v) => (
            <li key={v.n}>
              <span className="pdf-version-main">
                <b>v{v.n}</b> {v.label}
                <small>{v.by === "agent" ? "Agent" : "You"} · {new Date(v.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>
              </span>
              <a className="pdf-pill" href={`/api/pdfdesk/${encodeURIComponent(sessionId)}/version/${v.n}`} download>Download</a>
              {v.n !== versions[versions.length - 1].n && <button className="pdf-pill" onClick={() => void restore(v.n)}>Restore</button>}
            </li>
          ))}
        </ul>
      )}
      {trouble && !missing && <div className="pdf-problem" role="status">{trouble}</div>}
      {notice && !trouble && !missing && <div className="office-how pdf-notice" role="status">{notice}</div>}
      {missing ? (
        <div className="pdf-missing" role="status">
          <b>The PDF editor is not installed on this server.</b>
          <span>{desk.name ? `${desk.name} is safe in Artifacts, and can be downloaded from there.` : "PDFs can still be read, made and changed by asking Autora."}</span>
        </div>
      ) : <iframe
        ref={frame}
        key={generation}
        className="pdf-frame"
        src={`/spectra-editor/index.html?session=${encodeURIComponent(sessionId)}${phone ? "&phone=1" : "&piece=1"}`}
        title={`${desk.name ?? "PDF"}, in Panacea · Documents`}
        sandbox="allow-scripts allow-downloads allow-modals allow-popups"
        name={seed}
      />}
    </div>
  );
}
