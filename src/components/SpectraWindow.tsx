import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { settle } from "./SaveButton";
import { LoadButton, loadInto } from "./LoadButton";
import { usePdfPicks } from "./usePdfPicks";
import { holdSurface, useCollab } from "../lib/collab";
import { useDeskState } from "../lib/pdfdesk";
import { asPage, overtaken, pageId } from "../lib/page";
import { AWAY, useAway } from "../lib/away";
import { pauseThen } from "../lib/pause";
import { useBootWatch } from "../lib/bootWatch";
import { onSpectraEvent } from "../lib/spectra";
import { useFrameTheme } from "../lib/frameTheme";
import { onPieceAction, pieceAction, setPieceStatus, usePieceStatus, type PieceAction } from "../lib/pieceBus";
import { frameSeed, keepAndShare } from "../lib/frameStore";
import { errorMessage } from "../lib/errors";
import { beforeLeaving } from "../lib/leaving";
import { printPdf } from "../lib/printPdf";
import { IconX } from "./Icons";

/** What the PDF's menu may ask of the window or the board (spectra-editor/src/autora/piece-menu.ts PIECE_ACTS). */
const MENU_ACTIONS = new Set<PieceAction>(["save", "load", "rename", "download", "print", "versions", "duplicate", "control", "linkto", "max", "close"]);

/* Signatures the person saved in the editor. A signature is not a setting: it stays in this browser, as its dialog says, and only this
   editor is given it (the other things a frame keeps go to the server, for the person's other browsers: lib/frameStore.ts). */
const SIGNATURES = "spectra-signatures", SIGNATURES_AT = "autora-pdf-signatures", MOST = 1_000_000;
function signatures(): Record<string, string> {
  try { const kept = localStorage.getItem(SIGNATURES_AT); return kept ? { [SIGNATURES]: kept } : {}; } catch { return {}; }
}
function keepSignatures(value: unknown): void {
  try { if (typeof value === "string" && value.length < MOST) localStorage.setItem(SIGNATURES_AT, value); else if (value === null) localStorage.removeItem(SIGNATURES_AT); } catch { /* this visit only */ }
}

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
 * and what is done with the file (Save, Open a file, Download, Print, Take control) is in the PDF's menu, inside the frame
 * (spectra-editor/src/autora/piece.ts). The menu asks for those here, and this window does them or hands them to the board.
 * On a phone the same menu opens on a press and hold on the page (PD-7).
 */
export function SpectraWindow({ sessionId, phone }: { sessionId: string; phone: boolean }) {
  const desk = useDeskState();
  const frame = useRef<HTMLIFrameElement>(null);
  /** The event names the frame has asked to be told about. */
  const wanted = useRef(new Set<string>());
  const [trouble, setTrouble] = useState<string | null>(null);
  /** Why the file did not open, in a sentence; null while it is on its way and once it is there. */
  const [unopened, setUnopened] = useState<string | null>(null);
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

  /** The files the editor asks for while it works (a picture to stamp, pages from another PDF, a certificate). */
  const picks = usePdfPicks(sessionId, setTrouble);
  const { answer: pickFor, cancel: cancelPick } = picks;
  /** What the editor made for the person (an export, a combined file), kept in Artifacts: said for a while, with the way to it. */
  const [kept, setKept] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!kept) return;
    const t = window.setTimeout(() => setKept(null), 20_000);
    return () => window.clearTimeout(t);
  }, [kept]);

  /** Changed when the agent changes the document under the editor: the frame is
   *  loaded again, which is the only way it re-reads a file it already has. It is
   *  given the place and the zoom the person had (`view`, as the editor last said
   *  them: spectra-editor/src/autora/zoom.ts), so the change does not lose either. */
  const [generation, setGeneration] = useState({ n: 0, view: "" });
  const view = useRef("");
  // What the editor kept from earlier visits (its menu's pins), handed to each new frame by name.
  const seed = useMemo(() => frameSeed(undefined, { ...signatures(), ...(generation.view ? { "autora-pdf-view": generation.view } : {}) }), [generation]);
  /** The frame has said it is up (it is asked again after each reload). */
  const booted = useRef(false);
  useEffect(() => { booted.current = false; cancelPick(); }, [generation, cancelPick]);
  /* A right-click on the handle while the editor is still starting: the menu is asked for once it is up, rather than the
     request going to a frame with nothing listening yet and the click doing nothing. */
  const menuWaiting = useRef(false);
  useBootWatch(() => booted.current, generation.n, "PDF editor", setTrouble);
  /* Whether the person has taken the PDF for themselves: the agent leaves the
     file alone until they hand it back. Autora's own surface, not the editor's
     -- the editor does not know this window exists. */
  const mine = useCollab().held.includes("pdf");
  const { maxed = false } = usePieceStatus("pdf");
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
  const through = useAway((away) => { setUnsaved(away); setTrouble(away ? AWAY : null); });
  const invoke = useCallback(
    async (msg: { id?: unknown; command?: unknown; args?: unknown }) => {
      const { id, command } = msg;
      if (typeof id !== "number" || typeof command !== "string") return;
      try {
        const picked = pickFor(command, msg.args);
        if (picked) { post({ type: "autora:spectra:result", id, ok: true, value: await picked }); return; }
        const res = await through((named) => fetch(`/api/spectra/invoke?session=${encodeURIComponent(sessionId)}`, {
          method: "POST",
          /* Not application/json: the app's own JSON parser stops at 5 MB, and a
             command carrying a document's bytes is bigger than that. text/plain
             is read by the route's own parser, which has room for it. */
          headers: { "Content-Type": "text/plain", ...asPage, ...named },
          body: JSON.stringify({ command, args: msg.args ?? {} }),
        }));
        const body = (await res.json().catch(() => null)) as { result?: unknown; error?: { message?: string } } | null;
        const failure = body?.error ?? (res.ok ? null : { message: `Autora answered ${res.status}` });
        post({ type: "autora:spectra:result", id, ok: !failure, value: failure ?? body?.result });
        if (!failure) setTrouble(null);
      } catch (err) {
        post({ type: "autora:spectra:result", id, ok: false, value: { message: String(errorMessage(err)) } });
      }
    },
    [post, sessionId, pickFor, through],
  );

  /** Save: the editor's own Save, pressed now; the file in Artifacts follows it a moment later (server/pdfdesk.ts). */
  const savedNow = useRef<((ok: boolean) => void) | null>(null);
  const saves = useCallback((type: "save" | "keep") => new Promise<boolean>((resolve) => {
    const t = setTimeout(() => done(false), 12_000);
    function done(v: boolean) { clearTimeout(t); savedNow.current = null; resolve(v); }
    savedNow.current = done;
    post({ type: `autora:spectra:${type}` });
  }), [post]);
  const keep = useCallback(async () => {
    if (!await saves("save")) throw new Error("The editor did not finish saving");
    await settle(800);
  }, [saves]);
  /** The file as the page is now, for a copy, a download or a print of it. Written without Save, which takes the steps Undo goes back over
      with it; a file that cannot be (one that is signed) is saved, since the person asked for it. */
  const written = useCallback(async () => { if (await saves("keep")) await settle(800); else await keep(); }, [saves, keep]);

  /* The menu and the handle ask; this window does what is its own, and the board does the rest (Board.tsx: Maximise, Close,
     Rename's field, Link to…). Only "Saving…" or "Not saved" is ever said on the handle (S-W5). */
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const writtenRef = useRef(written);
  writtenRef.current = written;
  useEffect(() => beforeLeaving(() => saves("keep")), [saves]);
  useEffect(() => {
    /* The PDF as it is now, from the moment it is opened (server/pdfdesk.ts). */
    const file = `/api/pdfdesk/${encodeURIComponent(sessionId)}/file`;
    return onPieceAction("pdf", (action, arg) => {
      switch (action) {
        case "save":
          setSaving(true);
          void keepRef.current().then(() => { setUnsaved(false); setTrouble(null); }, (err: unknown) => { setUnsaved(true); setTrouble(`Not saved: ${err instanceof Error ? err.message : String(err)}`); }).finally(() => setSaving(false));
          return true;
        case "load": setLoadNonce((n) => n + 1); return true;
        case "download":
          void writtenRef.current().catch(() => undefined).then(() => { const a = document.createElement("a"); a.href = file; a.download = ""; document.body.appendChild(a); a.click(); a.remove(); });
          return true;
        case "print":
          void writtenRef.current().catch(() => undefined).then(() => printPdf(file)).then(() => setTrouble(null), (err: unknown) => setTrouble(`Not printed: ${errorMessage(err)}`));
          return true;
        case "control": void holdSurface(sessionId, "pdf", !mineRef.current); return true;
        case "versions": setVersionsOpen((v) => !v); return true;
        case "duplicate":
          // Written first, so the copy has what is on the page; it waits in Artifacts (one PDF per window).
          void writtenRef.current().then(() => fetch(`/api/pdfdesk/${encodeURIComponent(sessionId)}/duplicate`, { method: "POST" })).then(async (res) => {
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
  }, [sessionId, post]);
  useEffect(() => { setPieceStatus("pdf", { saving, unsaved, name: desk.name ?? "" }); }, [saving, unsaved, desk.name]);
  // The menu says Take control or Hand back, Maximise or Restore.
  const nowRef = useRef({ held: mine, maxed });
  nowRef.current = { held: mine, maxed };
  useEffect(() => { post({ type: "autora:spectra:now", held: mine, maxed }); }, [mine, maxed, post]);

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
        if (msg.key === SIGNATURES) keepSignatures(msg.value); else keepAndShare(msg.key, msg.value ?? null);
      } else if (msg.type === "autora:spectra:view" && typeof msg.view === "string" && msg.view.length < 600) {
        view.current = msg.view;
      } else if (msg.type === "autora:spectra:kept") {
        // What the person does is kept as they do it (spectra-editor/src/autora/keep.ts); a file that cannot be says Not saved, and Save asks.
        setUnsaved(msg.ok === false);
      } else if (msg.type === "autora:spectra:unopened" && typeof msg.why === "string") {
        setUnopened(msg.why.slice(0, 300) || null);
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
          }).then((r) => { if (!r.ok) setTrouble("That did not reach Autora. Try again."); }).catch(() => setTrouble("That did not reach Autora. Try again."));
        }
      } else if (msg.type === "autora:spectra:zoom?") {
        // How large the canvas draws this window now: the editor's menu keeps the size every other menu has on the screen.
        const el = frame.current;
        post({ type: "autora:spectra:now", zoom: el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1 });
      } else if (msg.type === "autora:spectra:say" && typeof msg.text === "string") {
        setNotice(msg.text.slice(0, 200));
      } else if (msg.type === "autora:spectra:listen" && typeof msg.event === "string") {
        wanted.current.add(msg.event);
      } else if (msg.type === "autora:spectra:error" && typeof msg.message === "string") {
        // The editor threw on its way up or while running: shown, rather than left as a grey frame.
        setTrouble(`The PDF editor hit an error: ${msg.message.slice(0, 200)}`);
      } else if (msg.type === "autora:spectra:ready") {
        booted.current = true;
        setTrouble(null);
        setUnopened(null);
        /* The editor has booted: tell it to take the document, if it did not
           get one already. The frame can be up before the desk has the file
           (the window opens with the desk's own change), and an editor that
           asked once and found nothing would sit on Home for good. */
        frame.current.contentWindow?.postMessage({ type: "autora:spectra:event", event: "app:openFile", payload: {} }, "*");
        frame.current.contentWindow?.postMessage({ type: "autora:spectra:now", ...nowRef.current }, "*");
        if (menuWaiting.current) {
          menuWaiting.current = false;
          frame.current.contentWindow?.postMessage({ type: "autora:spectra:menu", x: 16, y: 16 }, "*");
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [invoke, sessionId, post]);

  /* Another page of this chat keeps changing the PDF: this one opens it again when they pause, and is on the screen. What was being done
     here goes out first; it was made from the older copy, so it is refused and said, not dropped without a word. */
  const afterThem = useMemo(() => pauseThen(1200, async (go: () => void) => { if (booted.current) await saves("keep"); go(); }), [saves]);
  useEffect(() => () => afterThem.next(null), [afterThem]);
  // The server's pushes for this session, on to the frame that asked for them.
  useEffect(
    () =>
      onSpectraEvent(({ event, payload }) => {
        /* The agent edited the document: the editor's own event is no use here
           (a hand-over of a path it already has open only focuses the tab), so
           the frame is reloaded and opens the file as it is now. */
        if (event === "autora:reload") {
          const { same, from } = (payload ?? {}) as { same?: boolean; from?: string };
          const again = () => setGeneration((g) => ({ n: g.n + 1, view: same ? view.current : "" }));
          if (!from) { afterThem.next(null); again(); } else if (from !== pageId) afterThem.next(again);
          return;
        }
        if (event === "autora:overtaken") { setNotice(overtaken((payload as { why?: string } | null)?.why, "The PDF")); return; }
        if (event === "autora:kept") {
          const got = payload as { id?: string; name?: string; error?: string };
          if (got.id && got.name) { setNotice(null); setKept({ id: got.id, name: got.name }); }
          else setTrouble(`${got.name ?? "The file"} was made and not kept: ${got.error ?? "it could not be saved"}`);
          return;
        }
        if (wanted.current.has(event)) post({ type: "autora:spectra:event", event, payload });
      }),
    [post, afterThem],
  );

  return (
    <div className={`pdf-window is-windowless${phone ? " is-phone" : ""}`}>
      {picks.picker}
      <LoadButton app="pdf" session={sessionId} buttonHidden openNonce={loadNonce} />
      {versionsOpen && (
        <ul className="pdf-versions" aria-label="Versions of this PDF">
          <li className="pdf-versions-head"><b>History</b><button className="pdf-pill" onClick={() => setVersionsOpen(false)}>Close</button></li>
          {versions.length === 0 && <li>There are no earlier versions yet.</li>}
          {[...versions].reverse().map((v) => (
            <li key={v.n}>
              <span className="pdf-version-main">
                <b>v{v.n}</b> {v.label}
                <small>{v.by === "agent" ? "Autora" : "You"} · {new Date(v.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>
              </span>
              <a className="pdf-pill" href={`/api/pdfdesk/${encodeURIComponent(sessionId)}/version/${v.n}`} download>Download</a>
              {v.n !== versions[versions.length - 1].n && <button className="pdf-pill" onClick={() => void restore(v.n)}>Restore</button>}
            </li>
          ))}
        </ul>
      )}
      {trouble && !missing && <div className="pdf-problem" role="status">{trouble}</div>}
      {unopened && !missing && (
        <div className="pdf-missing is-over" role="alert">
          <b>{desk.name?.replace(/\.pdf$/i, "") || "The PDF"} did not open.</b>
          <span>{unopened}</span>
          <button type="button" className="btn" onClick={() => { setUnopened(null); setGeneration((g) => ({ n: g.n + 1, view: "" })); }}>Try again</button>
        </div>
      )}
      {(picks.busy || notice) && !trouble && !missing && <div className="office-how pdf-notice" role="status">{picks.busy || notice}</div>}
      {kept && !notice && !picks.busy && !trouble && !missing && (
        <div className="office-how pdf-notice pdf-kept" role="status">
          <span>Kept in Artifacts: <b>{kept.name}</b></span>
          <a className="pdf-pill" href={`/api/artifacts/${kept.id}?download`} download>Download</a>
          {/\.pdf$/i.test(kept.name) && <button className="pdf-pill" onClick={() => { setKept(null); void loadInto("pdf", sessionId, kept).catch((err: unknown) => setTrouble(errorMessage(err))); }}>Open</button>}
          <button className="btn-x" aria-label="Put this away" onClick={() => setKept(null)}><IconX size={12} /></button>
        </div>
      )}
      {missing ? (
        <div className="pdf-missing" role="status">
          <b>The PDF editor is not installed on this server.</b>
          <span>{desk.name ? `${desk.name} is safe in Artifacts, and can be downloaded from there.` : "PDFs can still be read, made and changed by asking Autora."}</span>
        </div>
      ) : <iframe
        ref={frame}
        key={generation.n}
        className="pdf-frame"
        data-themed="no"
        src={`/spectra-editor/index.html?session=${encodeURIComponent(sessionId)}${phone ? "&phone=1" : ""}`}
        title={`${desk.name ?? "PDF"}, in Panacea · Documents`}
        sandbox="allow-scripts allow-downloads allow-modals allow-popups"
        allow="fullscreen"
        name={seed}
      />}
    </div>
  );
}
