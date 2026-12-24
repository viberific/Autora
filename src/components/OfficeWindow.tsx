import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keptAs, settle } from "./SaveButton";
import { LoadButton } from "./LoadButton";
import { setWritingFull, useWindowFull } from "../lib/fullscreen";
import { useCollab } from "../lib/collab";
import { onOfficePush, useOfficeWindow, type OfficeKind } from "../lib/officedesk";
import { OfficePages } from "./OfficePages";
import { useFrameTheme } from "../lib/frameTheme";
import { sure } from "../lib/sure";
import { holdSurface } from "../lib/collab";
import { onPieceAction, pieceAction, setPieceStatus, usePieceStatus, type PieceAction } from "../lib/pieceBus";
import { pieceKey, workspaceMode, type WorkspaceMode } from "../lib/workspace";
import { frameSeed, keepAndShare } from "../lib/frameStore";
import { askFromDocument, chatFiles } from "../lib/officeAsk";
import { isSave, useOfficeSaves } from "../lib/officeSaves";
import { giveFiles, openLink, readClipboard, sendFiles, writeClipboard } from "../lib/officeHands";
import { errorMessage } from "../lib/errors";
import { beforeLeaving } from "../lib/leaving";
import { useOfficeFollow } from "../lib/officeFollow";
import { asPage, overtaken, pageId } from "../lib/page";
import { UNSENT } from "../lib/sendWords";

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
export function OfficeWindow({ sessionId, kind, slot = 1, phone }: { sessionId: string; kind: OfficeKind; slot?: number; phone: boolean }) {
  // The window for this app: Autora Pages, Autora Sheets and Autora Slides each have their own, all open at once, and Pages can
  // have several documents open, each in a window of its own (`slot`, CV-16).
  const word = useOfficeWindow(kind, slot) ?? { open: false, kind };
  /** Slides and Sheets keep their document in an engine on the server, which the frame reaches through here. */
  const engine = kind !== "docx";
  const frame = useRef<HTMLIFrameElement>(null);
  /** The version of the document the editor was last given. */
  const shown = useRef(0);
  /** The revision of the document the editor here has (server/frompage.ts). */
  const held = useRef(0);
  const wordRef = useRef(word);
  wordRef.current = word;
  const [trouble, setTrouble] = useState<string | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  /** How many times the editor has answered a save: Save waits for the next one rather than for a guessed time. */
  const saveAcks = useRef(0);
  /** Whether the editor in the frame is up and showing the document (it says so, `ready`); until then a page skeleton is shown. */
  const [booted, setBooted] = useState(false);
  /** The editor never said it was up, a while after the frame started: a line says so, with a way to start it again. */
  const [slow, setSlow] = useState(false);
  /** The timer that waits for the editor to say it has the document; its answer stops it. */
  const waiting = useRef(0);
  /** Bumped by that line's Reload: the frame is drawn again from the start. */
  const [retry, setRetry] = useState(0);
  /** When the editor last failed and was started again. */
  const broke = useRef(0);
  /** What opening this window did, in words: it reopened a file, or it started a new one. */
  const [how, setHow] = useState<string | null>(null);
  const howSaid = useRef<string | null>(null);
  /** On a phone the pinned view is a third of the screen: editing wants all of it. */
  const [full, setFull] = useWindowFull();
  /* A phone starts with the pages as pictures (fast, kept, readable), the editor a tap away; a new file has nothing to read yet. */
  const [editing, setEditing] = useState(word.begun === true);
  const pages = phone && !editing;
  /* On a phone, full screen is for writing (docs/PANACEA-SPEC.md, S-F6): the board's Maximise, like the
     Edit button, opens the editor rather than the pictures of the pages, and once it is up the page has the caret. */
  const wantsCaret = useRef(false);
  /* Only a press does it: a window that is full screen as it opens (it took the place of one that was) still starts on the
     pictures, which are quick. */
  const wasFull = useRef(full);
  useEffect(() => {
    const pressed = full && !wasFull.current;
    wasFull.current = full;
    if (!phone || !pressed) return;
    wantsCaret.current = true;
    setEditing(true);
  }, [phone, full]);
  const collab = useCollab();
  /** A document, a sheet or a deck is a piece with no title bar (docs/PANACEA-SPEC.md, section 3; answers 9 and 10), on a phone
      too (DO-7, S-D3, S-F1): its name and state are on the board's handle, shown when the piece is picked, and its actions in its
      right-click menu (office/shim/rail.js), which reach this window by the piece bus. */
  const windowless = true;
  const mode = pieceKey(workspaceMode(kind) as WorkspaceMode, slot);
  /** Which window a call is about, after the kind: nothing for the first, `&slot=2` for a second document. */
  const slotArg = slot > 1 ? `&slot=${slot}` : "";
  const [loadNonce, setLoadNonce] = useState(0);
  const [saving, setSaving] = useState(false);
  /** Every call says which window it is about, since each app's document is open beside the chat at the same time. */
  const api = useCallback((path: string) => {
    const at = `/api/officedesk/${encodeURIComponent(sessionId)}${path}`;
    return `${at}${at.includes("?") ? "&" : "?"}kind=${kind}${slotArg}`;
  }, [sessionId, kind, slotArg]);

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
    const bytes = await res.arrayBuffer();
    held.current = Number(res.headers.get("X-Office-Body")) || 0;
    return bytes;
  }, [api]);

  // What the editor asks of its host.
  const saves = useOfficeSaves(setTrouble);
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
                const res = await fetch(api(`/page?rev=${wordRef.current.loadRev ?? 0}`), { method: "POST", headers: asPage });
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
              // The editor's ipc, for the engine behind a deck or a workbook. Files the person chose for the command go first.
              const files = await sendFiles(payload.files, (name) => api(`/file?name=${encodeURIComponent(name)}`));
              const said = JSON.stringify({ channel: payload.channel, args: payload.args, ...(files.length ? { files } : {}) });
              const send = (named: Record<string, string> = {}) => fetch(api(`/${m.op}?rev=${wordRef.current.loadRev ?? 0}&body=${held.current}`), {
                method: "POST", headers: { "Content-Type": "application/json", ...asPage, ...named }, body: said,
              });
              const res = await (m.op === "ipc" ? saves.through(send) : send());
              const body = (await res.json().catch(() => ({}))) as { value?: unknown; error?: string; why?: string; body?: number };
              if (res.status === 409) setHow(overtaken(body.why, `The ${THING[kind]}`));
              if (!res.ok) throw new Error(body.error ?? `the server answered ${res.status}`);
              held.current = body.body ?? held.current;
              if (isSave(m.op, payload.channel)) saves.kept();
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
              const res = await saves.through(() => fetch(api(`/save?body=${held.current}`), { method: "POST", headers: { "Content-Type": "application/octet-stream", ...asPage }, body: payload.bytes as ArrayBuffer }));
              const answer = (await res.json().catch(() => ({}))) as { error?: string; why?: string; body?: number };
              // Made from an older copy than what another page, or Autora, has put there: the newer one is on its way to the editor.
              if (res.status === 409) { setHow(overtaken(answer.why, `The ${THING[kind]}`)); reply(true, { ok: true }); break; }
              if (!res.ok) throw new Error(answer.error ?? `the server answered ${res.status}`);
              held.current = answer.body ?? held.current;
              saves.kept();
              reply(true, { ok: true });
              break;
            }
            // The Save this window asked for is done: written, or there was nothing to write.
            case "saved": saveAcks.current += 1; reply(true, {}); break;
            case "ready": {
              // The editor has drawn the document: the skeleton in front of the frame goes.
              window.clearTimeout(waiting.current);
              setBooted(true);
              setSlow(false);
              reply(true, {});
              break;
            }
            case "broke": {
              // The editor failed and left its frame blank: it starts again, on the file as it was last saved. Twice in a minute is said.
              const again = Date.now() - broke.current < 60_000;
              broke.current = Date.now();
              if (again) { setBooted(true); setSlow(true); } else { setRetry((n) => n + 1); setHow(`${NAME[kind]} stopped and was opened again, as it was last saved`); }
              break;
            }
            case "zoom": {
              // How large the canvas draws this window now: the editor's menu keeps the size every other menu has on the screen.
              const el = frame.current;
              reply(true, { zoom: el?.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1 });
              break;
            }
            // What the frame has no way to do itself (src/lib/officeHands.ts).
            case "clipboard": {
              if (payload.act === "write") { await writeClipboard(payload.items); reply(true, {}); } else reply(true, { items: await readClipboard() });
              break;
            }
            case "give": await giveFiles(payload.files, payload.as, (wordRef.current.name ?? "document").replace(/\.(docx|pptx|xlsx)$/i, "")); reply(true, {}); break;
            case "link": openLink(payload.url); reply(true, {}); break;
            case "say": setHow(String(payload.text ?? "").slice(0, 200)); reply(true, {}); break;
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
            // For "/" in the document: the files it can name.
            case "list-artifacts": reply(true, { artifacts: await chatFiles(sessionId) }); break;
            case "ask-selection": {
              // Not waited for: the box in the document closes at once, and only a failure is said.
              void askFromDocument(sessionId, kind, payload).then((ok) => { if (!ok) setTrouble(UNSENT); });
              reply(true, {});
              break;
            }
            case "piece": {
              // An entry of the piece's menu in the frame: its owner does it (this window, or the board).
              pieceAction(mode, String(payload.action ?? "") as PieceAction, typeof payload.arg === "string" ? payload.arg.slice(0, 80) : undefined);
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
        } catch (err) {
          if (isSave(m.op, payload.channel)) saves.failed(err);
          else if (Array.isArray(payload.files)) setHow(String(errorMessage(err)));
          reply(false, undefined, String(errorMessage(err)));
        }
      })();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [api, fetchDocument, post, kind, sessionId, mode, saves]);

  // What the engine sends its editor page (webContents.send), passed on to the frame.
  useEffect(() => onOfficePush((msg) => {
    if (msg.rev !== wordRef.current.loadRev || (msg.page && msg.page !== pageId)) return;
    post({ type: "autora:office-push", op: "ipc", payload: { channel: msg.channel, args: msg.args } });
  }), [post]);

  /** The editor takes the document as it is now, where it is: a Document is handed it, a deck or a workbook by its engine. */
  const take = useCallback(async () => {
    if (!engine) {
      const bytes = await fetchDocument();
      return post({ type: "autora:office-push", op: "load", payload: { bytes, name: wordRef.current.name ?? "document.docx" } }, [bytes]);
    }
    const res = await fetch(api(`/follow?rev=${wordRef.current.loadRev ?? 0}&body=${held.current}`), { method: "POST", headers: asPage });
    const answer = (await res.json().catch(() => ({}))) as { body?: number; error?: string };
    if (!res.ok) throw new Error(answer.error ?? `the server answered ${res.status}`);
    held.current = answer.body ?? held.current;
  }, [api, engine, fetchDocument, post]);

  // The agent changed the document, or an earlier version came back: the editor opens it. (A deck or a
  // workbook is loaded again by the frame itself: its key follows loadRev.)
  useEffect(() => {
    if (engine || word.loadRev === undefined || shown.current === 0 || word.loadRev === shown.current) return;
    shown.current = word.loadRev;
    void take().catch((err: unknown) => setTrouble(`The document could not be loaded: ${errorMessage(err)}`));
  }, [engine, word.loadRev, take]);

  const restore = useCallback(async (n: number) => {
    setVersionsOpen(false);
    try {
      const res = await fetch(api("/restore"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `the server answered ${res.status}`);
      setTrouble(null);
    } catch (err) {
      setTrouble(`That version could not be restored: ${errorMessage(err)}`);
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

  /** What is on the page is written, so a file taken from here has it (the picture of the pages on a phone has nothing unsaved). The
      editor answers once it is, or there was nothing to write; one that never answers (stopped, not up yet) is not waited for long. */
  const bootedRef = useRef(booted); bootedRef.current = booted;
  const written = useCallback(async () => {
    if (pages) return;
    const before = saveAcks.current;
    post({ type: "autora:office-save" });
    for (let waited = 0; waited < (bootedRef.current ? 8000 : 500) && saveAcks.current === before; waited += 50) await settle(50);
  }, [pages, post]);

  useOfficeFollow({ now: word, held, up: booted && !pages, shared: kind === "pptx", written, take, trouble: setTrouble });

  /** Save: written, then the file in Artifacts written now and kept as a version. */
  const keep = useCallback(async () => {
    await written();
    // A write that cannot finish is a failure the button can say, not a button left on "Saving…".
    let res: Response;
    try {
      res = await fetch(api("/keep"), { method: "POST", signal: AbortSignal.timeout(20000) });
    } catch (err) {
      if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) throw new Error("Saving took too long. Try again.");
      throw err;
    }
    return keptAs(res);
  }, [api, written]);

  /** New: a blank document, spreadsheet or presentation with a fresh name, in place of the one that is open (which is
      already saved as it was typed, and stays in Artifacts). */
  const startNew = useCallback(async () => {
    if (word.name && !word.begun && !(await sure(`Start a new ${THING[kind]}? ${word.name} is closed; it stays in Artifacts.`, "Start new"))) return;
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/new`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, slot }),
      });
      const body = (await res.json().catch(() => ({}))) as { name?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? `Autora answered ${res.status}`);
      const stem = String(body.name ?? "").replace(/\.(docx|pptx|xlsx)$/i, "");
      howSaid.current = body.name ?? "";
      setHow(`Started a new ${THING[kind]}${stem ? `: ${stem}` : ""}`);
      setTrouble(null);
    } catch (err) {
      setTrouble(`A new ${THING[kind]} could not be started: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [kind, slot, sessionId, word.name, word.begun]);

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
  const frameKey = `${engine ? `${kind}-${word.loadRev ?? 0}` : kind}-${retry}`;
  // What the editor kept from earlier visits (its pins, what is used most), read as each frame is drawn (src/lib/frameStore.ts).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const seed = useMemo(() => frameSeed(), [frameKey]);
  useEffect(() => {
    setBooted(false);
    setSlow(false);
    held.current = 0;
    if (pages) return;
    waiting.current = window.setTimeout(() => { setBooted(true); setSlow(true); }, 20000);
    return () => window.clearTimeout(waiting.current);
  }, [frameKey, pages]);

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
  const writtenRef = useRef(written); writtenRef.current = written;
  useEffect(() => beforeLeaving(() => writtenRef.current()), []);
  const startNewRef = useRef(startNew); startNewRef.current = startNew;
  const renameRef = useRef(rename); renameRef.current = rename;
  const fullRef = useRef({ full, setFull }); fullRef.current = { full, setFull };
  const pagesRef = useRef(pages); pagesRef.current = pages;
  /** The menu was asked for while the pictures were shown: it opens once the editor is up. */
  const menuWanted = useRef(false);
  useEffect(() => {
    if (pages || !booted || !menuWanted.current) return;
    menuWanted.current = false;
    frame.current?.focus();
    post({ type: "autora:office-push", op: "menu", payload: { x: 16, y: 16 } });
  }, [pages, booted, post]);
  useEffect(() => onPieceAction(mode, (action, arg) => {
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
        void writtenRef.current().then(() => { const a = document.createElement("a"); a.href = `${api("/data")}&download`; a.download = ""; document.body.appendChild(a); a.click(); a.remove(); });
        return true;
      case "pdf":
        void writtenRef.current().then(() => fetch(api("/pdf"), { method: "POST" })).then(async (res) => {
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
        // A phone showing the pictures of the pages has no editor yet: it is opened, and its menu once it is up (DO-7).
        if (pagesRef.current) { menuWanted.current = true; setEditing(true); return true; }
        frame.current?.focus();
        post({ type: "autora:office-push", op: "menu", payload: { x: 16, y: 16 } });
        return true;
      }
      // Page view, a phone's: back to the pictures of the pages, which are quick to read and scroll.
      case "pages": setEditing(false); fullRef.current.setFull(false); return true;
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
  // The menu in the frame offers Link to… only while the board says this piece's work can go somewhere (S-M6).
  const links = usePieceStatus(mode).links === true;
  const maxed = usePieceStatus(mode).maxed === true;
  useEffect(() => { if (booted) post({ type: "autora:office-push", op: "links", payload: { links, maxed } }); }, [booted, links, maxed, post]);
  /* A press anywhere else on the page puts the editor's menu away (S-M4). A frame is told it lost the focus only when it had it, which a
     finger's press on the canvas never takes from it. */
  useEffect(() => {
    if (!booted) return;
    const away = () => post({ type: "autora:office-push", op: "away", payload: {} });
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [booted, post]);
  useEffect(() => { if (windowless) setPieceStatus(mode, { saving, unsaved: !!problem && /not saved|could not/i.test(problem), name: word.name ?? "" }); }, [windowless, mode, saving, problem, word.name]);

  return (
    <div ref={pane} className={`pdf-window office-window${phone ? " is-phone" : ""}${phone && full ? " is-full" : ""}${pages ? " is-pages" : ""}${windowless ? " is-windowless" : ""}`}>
      {windowless && <LoadButton app={kind === "docx" ? "pages" : kind === "xlsx" ? "sheets" : "slides"} session={sessionId} buttonHidden openNonce={loadNonce} />}
      {versionsOpen && versions.length === 0 && windowless && <div className="office-how" role="status">There are no earlier versions yet.</div>}
      {versionsOpen && versions.length > 0 && (
        <ul className="pdf-versions" aria-label="Versions of this document">
          {windowless && <li className="pdf-versions-head"><b>History</b><button className="pdf-pill" onClick={() => setVersionsOpen(false)}>Close</button></li>}
          {[...versions].reverse().map((v) => (
            <li key={v.n}>
              <span className="pdf-version-main">
                <b>v{v.n}</b> {v.label}
                <small>{v.by === "agent" ? "Autora" : "You"} · {new Date(v.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>
              </span>
              <a className="pdf-pill" href={api(`/version/${v.n}`)} download>Download</a>
              {v.n !== versions[versions.length - 1].n && <button className="pdf-pill" onClick={() => void restore(v.n)}>Restore</button>}
            </li>
          ))}
        </ul>
      )}
      {problem && <div className="pdf-problem" role="status">{problem}</div>}
      {how && !problem && !slow && <div className="office-how" role="status">{how}</div>}
      {slow && !problem && !pages && (
        <div className="pdf-problem" role="alert">
          {word.name ? stemOfName : `The ${THING[kind]}`} did not open.{" "}
          <button type="button" className="pdf-pill" onClick={() => { setSlow(false); setRetry((n) => n + 1); }}>Reload</button>
        </div>
      )}
      {pages ? (
        room ? <OfficePages sessionId={sessionId} kind={kind} slot={slot} name={word.name ?? THING[kind]} rev={word.rev ?? 0} onEdit={() => { wantsCaret.current = true; setEditing(true); setFull(true); }} onMenu={() => pieceAction(mode, "menu")} /> : null
      ) : (
        <div className="office-stage">
          {room && (
          <iframe
            key={frameKey}
            ref={frame}
            className="pdf-frame"
            data-themed="no"
            src={`/office-app/${APP[kind]}/index.html${phone ? "?phone=1" : ""}`}
            title={`${word.name ?? THING[kind]}, in ${NAME[kind]}`} aria-description="Press Escape twice, then Tab, to leave it."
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
