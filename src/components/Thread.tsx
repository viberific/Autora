import { FaultMark } from "./FaultMark";
import { TurnClock } from "./TurnClock";
import { Suspense, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SubscriptionSignIn } from "./SubscriptionSignIn";
import type { Bucket, Cell, ChatAgent, MemoryTouch, SpanState } from "../lib/derive";
import { turnItems } from "../lib/steps";
import { isPicture, sizeLabel, type Attachment } from "../lib/attachments";
import { IconAlert, IconArrow, IconArrowDown, IconBrain, IconCheck, IconChevron, IconCopy, IconDownload, IconFile, IconMusic, IconNotebook, IconSpeaker, IconSpeakerOff, IconTerminal, IconThumbDown, IconThumbUp, IconTrash, IconUser, IconVideo, IconWrench } from "./Icons";
import { OPEN_NOTEBOOK } from "../lib/notebooks";
import { copyText } from "../lib/clipboard";
import { sameReply } from "../lib/voice";
import { ImmersiveChat } from "./ImmersiveChat";
import { setFollowing, useFollowing, useFollowYielding, yieldFollowing } from "../lib/follow";
import { setFullscreen, useFullscreen } from "../lib/fullscreen";
import { AutoraMark } from "./AutoraMark";
import type { MarkPhase } from "../lib/activity";
import { thoughtForTool } from "../lib/thought";
import { TerminalCell } from "./TerminalCell";
import { FileCell } from "./FileCell";
import { RemarkCell } from "./RemarkCell";
import { ChimeCell } from "./ChimeCell";
import { VendorCell } from "./VendorCell";
import { ToolCell, describeArgs, heldTitle, heldWords, stepWords } from "./ToolCell";
import { TodoCell } from "./TodoCell";
import { usePreviewState } from "../lib/preview";
import { useDeskState } from "../lib/pdfdesk";
import { useVideoState } from "../lib/opencut";
import { useOfficeState, type OfficeKind } from "../lib/officedesk";
import { AppPreview, CadWindow, GameWindow, OfficeWindow, OpenCutWindow, PhotoWindow, ScreencastCell, SpectraWindow, StudioWindow } from "./lazyWindows";
import { useCadState } from "../lib/caddesk";
import { useGameState } from "../lib/gamedesk";
import { usePhotoState } from "../lib/photodesk";
import { usePanaceaState } from "../lib/panacea";
import { lastWorkedPane } from "../lib/followPane";
import { workspaceSurface } from "../lib/workspace";
import { conversationCells, isDetailCell } from "../lib/workspaceThread";
import { ReactionBar, type Standing } from "./ReactionBar";
import { ModeChip } from "./ModeChip";
import type { ReactionFace } from "../lib/types";

const NO_REACTIONS: readonly Standing[] = [];
import { useWorkspaceFocus, workspaceToolKey } from "../lib/workspaceFocus";
import { useStudioState } from "../lib/studio";
import { PermissionCell } from "./PermissionCell";
import { ImageCell } from "./ImageCell";
import { WidgetCell } from "./WidgetCell";
import { AskCell } from "./AskCell";
import { Markdown } from "./Markdown";
import { ReplyMore } from "./ReplyMore";
import { MemoryCell } from "./MemoryCell";
import { LearnedCell } from "./LearnedCell";
import { NAME, Stage, StageStub } from "./Stage";
import { busiestSurface, cellKey, newestSurface, pickSurfaces, type Surface, type SurfaceKind } from "../lib/stage";
import { usePhone } from "../lib/screen";
import { useTapOnBlank, useThreadTouch } from "../lib/threadTouch";
import { useHoldMenu } from "./ChatMenu";

/** How long the content must hold its size before a conversation being opened is shown, and the longest it is hidden. */
const LAND_QUIET_MS = 120;
const LAND_MAX_MS = 900;
/** Within this many pixels of the bottom counts as "watching the live edge". */
const STICK_ZONE = 80;

/** What the working line wears while the agent is busy: a brain while it is
    thinking, a wrench while it is doing. One glyph per phase, so a new phase
    is a new line here and nothing else. */
function phaseGlyph(phase: MarkPhase) {
  return phase === "thinking" ? <IconBrain size={15} /> : <IconWrench size={15} />;
}

/**
 * The conversation, and the work, in one column.
 *
 * There is no stage under this and no scrubber beside it. A command, a page,
 * a desktop and a diff each appear inline at the point the agent reached for
 * them, so reading the thread from the top is reviewing the session -- and
 * reviewing does not mean putting the whole app into the past, which was the
 * old model's real cost: you could not look back at step 12 while the agent
 * carried on at step 300.
 */
/** A window's opening and its revisions by the agent: what the conversation follows of it (see useWorkspaceFocus). */
function byAgent({ open, since, by, rev }: { open: boolean; since?: number; by?: string; rev?: number }) {
  return { open, since, revision: by === "agent" ? rev : undefined };
}

/* Memoised: the app redraws for many reasons that are nothing to the conversation (a menu opening, the clock in a
   status line), and every prop it is handed is stable unless what it means has changed. */
export const Thread = memo(function Thread({
  chatOnly = false,
  workspaceHosted = false,
  buckets,
  busy,
  doing,
  since = null,
  steps = 0,
  phase = "thinking",
  sessionId,
  liveBrowserSeq,
  browserOpen = false,
  live,
  onPermissionDecide,
  onSuggest,
  placeholder,
  dockedPlanKey = "",
  widgetHeld = "",
  onOpenWidget,
  outbox = NO_OUTGOING,
  loading = false,
  ...work
}: {
  /** A desktop has a work area beside the conversation (see WorkFeed), so what the agent looks at and does is shown
      there and the conversation keeps only the talking. A phone has one column and shows both. */
  chatOnly?: boolean;
  /** The app hosts all work in one scene; Thread must not mount a second phone Stage. */
  workspaceHosted?: boolean;
  buckets: Bucket[];
  /** Sends a follow-up chip's words, as though typed. */
  onSuggest?: (text: string, title?: string) => void;
  /** What an empty session shows: the setup card, or tasks to start from. */
  placeholder?: ReactNode;
  /** The key (cellKey) of the to-do list docked above the message box, which
      the thread then shows as a one-line stub. */
  dockedPlanKey?: string;
  /** The widget shown in the window beside the chat: the thread keeps only a card for it, which brings it up. */
  widgetHeld?: string;
  onOpenWidget?: () => void;
  /** Sent from this page and not in the log yet: shown with one tick until it is. */
  outbox?: Outgoing[];
  /** The conversation is still arriving: an empty thread is not yet an empty chat, so the welcome is not shown. */
  loading?: boolean;
  busy: boolean;
  /** What it is on right now, in a few words (see lib/activity.ts). */
  doing?: string | null;
  /** When this turn started (ms since the epoch), null when none is running. The clock under the thread counts up from it
      on its own (TurnClock), so a turn with nothing new to show re-renders the clock, not the thread or the page. */
  since?: number | null;
  /** How many tool calls this turn has made. A long turn with no visible
      progress looks stalled; the count says it is still moving. */
  steps?: number;
  /** Which of the mark's two busy states that is: thinking or building. */
  phase?: MarkPhase;
  sessionId: string;
  liveBrowserSeq: number | null;
  /** A page is open in the session's browser right now. */
  browserOpen?: boolean;
  live: boolean;
  onPermissionDecide?: (requestId: string, approved: boolean, response?: string) => void;
} & WorkState) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(true);
  const [unread, setUnread] = useState(false);
  /* Another conversation opens at its live edge with nothing unread: where
     the last one was left, and what arrived in it, say nothing about this. */
  const [shownSession, setShownSession] = useState(sessionId);
  /* Opening a conversation lands at its end, hidden until the layout has settled. Turns off screen are laid out at a
     guessed height (content-visibility in styles.css) and take their real one as they come near: shown straight away,
     the thread jumped about while those guesses were put right. Kept until the content has held its size a moment. */
  const [landing, setLanding] = useState(true);
  if (shownSession !== sessionId) {
    setShownSession(sessionId);
    setStuck(true);
    setUnread(false);
    setLanding(true);
  }
  // While the page in the thread is yours to use, the thread holds still:
  // following the live edge would slide the page out from under your finger
  // every time it repaints.
  const handsOn = work.browserHandedOver;
  const handsOnRef = useRef(handsOn);
  handsOnRef.current = handsOn;
  useEffect(() => {
    if (handsOn) setStuck(false);
  }, [handsOn]);

  /* The pinned stage (phones only; see lib/stage.ts). Which tab is up, and
     whether it is folded, only mean something for the set of surfaces they
     were chosen from: when a page opens or closes, or a new plan or explainer
     arrives, the choice lapses and the newest one is shown, unfolded. */
  const phone = usePhone();
  /* Only what the conversation reads of each window, so it redraws when a window opens, closes or the agent changes
     it, and not each time the person works in one: a stroke on the canvas is not news to the chat. */
  const appOpen = usePreviewState((s) => s.open);
  const desk = useDeskState(({ open, since, rev }) => ({ open, since, rev }));
  const pdfSince = desk.open ? desk.since ?? 0 : null;
  const video = useVideoState(({ open, since, projectId, name }) => ({ open, since, projectId, name }));
  const videoSince = video.open ? video.since ?? 0 : null;
  const cadOpen = useCadState(byAgent);
  const cadSince = cadOpen.open ? cadOpen.since ?? 0 : null;
  const gameOpen = useGameState(byAgent);
  const gameSince = gameOpen.open ? gameOpen.since ?? 0 : null;
  const photoOpen = usePhotoState(byAgent);
  const photoSince = photoOpen.open ? photoOpen.since ?? 0 : null;
  const panacea = usePanaceaState(byAgent);
  const panaceaSince = panacea.open ? panacea.since ?? 0 : null;
  const studioOpen = useStudioState(byAgent);
  const studioSince = studioOpen.open ? studioOpen.since ?? 0 : null;
  const office = useOfficeState((s) => ({
    windows: s.windows.map(({ kind, since, working, name, open, loadRev }) => ({ kind, since, working, name, open, loadRev })),
  }));
  // One entry per open Office window: "docx:12|xlsx:30". A string, so it is a stable memo key.
  const officeSince = office.windows.map((w) => `${w.kind}:${w.since ?? 0}`).join("|");
  const surfaces = useMemo(
    // Held only while the session is live: a recorded one is read, not watched.
    // The plan is not one of them: it is docked above the message box (see
    // TodoDock), on every screen, so the stage holds only the page, the app
    // and the explainer.
    () => {
      if (workspaceHosted || !phone || !live) return [];
      const held = pickSurfaces(buckets, browserOpen ? liveBrowserSeq : null, appOpen).filter((s) => s.kind !== "plan");
      // The PDF window is live state, not a card in the log: it is added here,
      // after the app (the order the tabs sit in).
      // The Office windows are the same kind of thing and sit beside it, one tab for each app that is open.
      const windows: Surface[] = [
        ...(pdfSince === null ? [] : [{ kind: "pdf" as const, cell: { kind: "pdf" as const, seq: pdfSince }, key: `pdf-${pdfSince}` }]),
        ...(videoSince === null ? [] : [{ kind: "video" as const, cell: { kind: "video" as const, seq: videoSince }, key: `video-${videoSince}` }]),
        ...(cadSince === null ? [] : [{ kind: "cad" as const, cell: { kind: "cad" as const, seq: cadSince }, key: `cad-${cadSince}` }]),
        ...(gameSince === null ? [] : [{ kind: "game" as const, cell: { kind: "game" as const, seq: gameSince }, key: `game-${gameSince}` }]),
        ...(photoSince === null ? [] : [{ kind: "photo" as const, cell: { kind: "photo" as const, seq: photoSince }, key: `photo-${photoSince}` }]),
        ...(panaceaSince === null ? [] : [{ kind: "panacea" as const, cell: { kind: "panacea" as const, seq: panaceaSince }, key: `panacea-${panaceaSince}` }]),
        ...(studioSince === null ? [] : [{ kind: "studio" as const, cell: { kind: "studio" as const, seq: studioSince }, key: `studio-${studioSince}` }]),
        ...(officeSince === "" ? [] : officeSince.split("|").map((w) => {
          const [kind, since] = w.split(":") as [OfficeKind, string];
          return { kind, cell: { kind, seq: Number(since) }, key: `${kind}-${since}` };
        })),
      ];
      if (windows.length === 0) return held;
      const at = held.findIndex((s) => s.kind !== "app");
      return at < 0 ? [...held, ...windows] : [...held.slice(0, at), ...windows, ...held.slice(at)];
    },
    [workspaceHosted, phone, live, buckets, browserOpen, liveBrowserSeq, appOpen, pdfSince, videoSince, cadSince, gameSince, photoSince, panaceaSince, studioSince, officeSince],
  );
  const held = surfaces.map((s) => s.key).join("|");
  /* What the thread shows as a stub rather than the card: whatever the stage
     holds, and the plan docked above the message box. */
  const workspaceHeld = workspaceHosted
    ? buckets.flatMap((bucket) => bucket.cells.filter((cell) =>
      (cell.kind === "screen" && cell.source === "browser" && cell.seq === liveBrowserSeq && browserOpen) ||
      (cell.kind === "app" && appOpen)).map(cellKey)).join("|")
    : "";
  const docked = [held, workspaceHeld, dockedPlanKey, widgetHeld].filter(Boolean).join("|");
  const [stageView, setStageView] = useState<{ held: string; pick: SurfaceKind | null; folded: boolean; expanded: boolean }>(
    { held: "", pick: null, folded: false, expanded: false },
  );
  /* Follow: the tab tracks whatever the agent touched last. Tapping a tab is
     taking the wheel, so it lets go -- the way scrolling up lets go of the
     live edge -- and the button hands it back. */
  const follow = useFollowing();
  /* A tab the person picks holds Follow back for a while rather than turning it off: only the Follow pill does that. */
  const followHeld = useFollowYielding();
  const stageFresh = stageView.held === held;
  const handedPage = work.browserHandedOver && surfaces.some((s) => s.kind === "browser");
  // A page handed to the person is what they are here to use: never folded away.
  const folded = !handedPage && stageFresh && stageView.folded;
  const expanded = stageFresh && stageView.expanded;
  const workedMode = lastWorkedPane(buckets, office.windows.map((w) => ({
    pane: w.kind === "docx" ? "pages" as const : w.kind === "xlsx" ? "sheets" as const : "slides" as const,
    working: w.working, name: w.name,
  })));
  const workedSurface = workedMode ? workspaceSurface(workedMode) as SurfaceKind : null;
  const changedMode = useWorkspaceFocus([
    { mode: "panacea", open: panacea.open, since: panacea.since, revision: panacea.revision },
    { mode: "pdf", open: desk.open, since: desk.since, revision: desk.rev },
    { mode: "video", open: video.open, since: video.since, revision: `${video.projectId ?? ""}:${video.name ?? ""}` },
    { mode: "cad", open: cadOpen.open, since: cadOpen.since, revision: cadOpen.revision },
    { mode: "game", open: gameOpen.open, since: gameOpen.since, revision: gameOpen.revision },
    { mode: "photo", open: photoOpen.open, since: photoOpen.since, revision: photoOpen.revision },
    { mode: "studio", open: studioOpen.open, since: studioOpen.since, revision: studioOpen.revision },
    ...office.windows.map((w) => ({ mode: w.kind === "docx" ? "pages" as const : w.kind === "xlsx" ? "sheets" as const : "slides" as const,
      open: w.open, since: w.since, revision: w.loadRev })),
  ], workspaceToolKey(buckets));
  const changedSurface = changedMode ? workspaceSurface(changedMode) as SurfaceKind : null;
  const activeKind: SurfaceKind | null = handedPage
    ? "browser"
    : follow && !followHeld && surfaces.length > 1
      ? surfaces.find((s) => s.kind === changedSurface)?.kind ?? surfaces.find((s) => s.kind === workedSurface)?.kind ?? busiestSurface(surfaces)?.kind ?? null
      : surfaces.find((s) => s.kind === stageView.pick)?.kind || newestSurface(surfaces)?.kind || null;
  const pickTab = useCallback((kind: SurfaceKind) => {
    yieldFollowing();
    setStageView((v) => ({ held, pick: kind, folded: false, expanded: v.held === held && v.expanded }));
  }, [held]);
  const toggleFollow = useCallback(() => {
    setFollowing(!follow);
    setStageView((v) => ({ held, pick: v.held === held ? v.pick : null, folded: false, expanded: v.held === held && v.expanded }));
  }, [held, follow]);
  const foldStage = useCallback(
    () => {
      setFullscreen(false);
      setStageView((v) => ({ held, pick: v.held === held ? v.pick : null, folded: !(v.held === held && v.folded), expanded: v.held === held && v.expanded }));
    },
    [held],
  );
  const expandStage = useCallback(
    () => {
      setFullscreen(false);
      setStageView((v) => ({ held, pick: v.held === held ? v.pick : null, folded: false, expanded: !(v.held === held && v.expanded) }));
    },
    [held],
  );

  const count = buckets.length;
  const tail = buckets[buckets.length - 1];
  /* Full screen on a phone: follow moves between tools with the screen kept full (the flag is shared, so the
     next tool opens full too), and the agent's words and a small message box are laid over it. */
  const [fullscreen] = useFullscreen();
  const immersive = phone && live && fullscreen && activeKind !== null;
  useEffect(() => {
    if (!workspaceHosted && fullscreen && (!phone || activeKind === null)) setFullscreen(false);
  }, [fullscreen, phone, activeKind, workspaceHosted]);
  /* A tool that opens on a phone opens full screen -- the page, the PDF, the
     document, the app -- whether the agent opened it or the person did from
     the wrench: a strip a third of the screen deep is no way to look at one,
     and the way out is the control in the window's own bar (Back to the
     conversation). Only an opening does it: a reload, or a window already up
     when the screen arrives, leaves the conversation where the person put it. */
  const windowsUp = `${pdfSince ?? ""}|${videoSince ?? ""}|${cadSince ?? ""}|${gameSince ?? ""}|${photoSince ?? ""}|${panaceaSince ?? ""}|${studioSince ?? ""}|${officeSince}|${appOpen ? 1 : 0}`;
  /* What was open when this screen arrived, and the first thing that happens to it.
     The desk, the document and the app a session already had are sent with the
     session, so on a reload or a phone opening the session the window lands a moment
     after the thread: the first change a page sees once it is live is that landing,
     not the agent opening a window, and it leaves the conversation where it is. */
  const windowsSeen = useRef<string | null>(null);
  const settled = useRef(false);
  useEffect(() => {
    const seen = windowsSeen.current;
    windowsSeen.current = windowsUp;
    if (workspaceHosted || !phone || !live) return;
    if (seen === null) return;
    if (!settled.current) { settled.current = true; return; }
    if (seen === windowsUp) return;
    if (pdfSince !== null || videoSince !== null || panaceaSince !== null || officeSince !== "" || appOpen) setFullscreen(true);
  }, [windowsUp, pdfSince, videoSince, panaceaSince, officeSince, appOpen, phone, live, workspaceHosted]);
  useEffect(() => { windowsSeen.current = null; settled.current = false; }, [sessionId]);
  useEffect(() => () => setFullscreen(false), [sessionId]);
  const lastSaid = tail?.replies.length ? tail.replies[tail.replies.length - 1].text : "";
  const tailLength =
    (tail?.replies.reduce((n, r) => n + r.text.length, 0) ?? 0) + (tail?.cells.length ?? 0) +
    // Next-step chips arriving count as the thread growing, so they are scrolled into view.
    (tail?.next?.length ?? 0) + outbox.length;
  const prevCount = useRef(count);
  const prevTail = useRef(tailLength);

  const toBottom = useCallback((behavior: ScrollBehavior) => {
    const el = scrollerRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  /* A message the person has just sent takes the thread to its end, wherever they had scrolled to: they were reading up
     the thread, said something, and the answer then arrived out of sight behind a "New messages" pill. */
  const turnsSeen = useRef(count);
  useEffect(() => {
    const grew = count > turnsSeen.current;
    turnsSeen.current = count;
    if (!grew || !tail?.prompt) return;
    setStuck(true);
    setUnread(false);
    const frame = requestAnimationFrame(() => toBottom("auto"));
    return () => cancelAnimationFrame(frame);
  }, [count, tail, toBottom]);

  /**
   * Where the thread sits, readable from a handler that is not re-rendered.
   */
  const stuckRef = useRef(stuck);
  stuckRef.current = stuck;

  /**
   * A finger on the thread outranks the live edge.
   *
   * Following the bottom during a gesture is what the swipe at the end of a
   * working turn used to do: scroll events that had only gone a few pixels --
   * still inside the stick zone, so still "following" -- kept the thread
   * stuck, and every token, image or resize that landed while the finger was
   * moving scrolled it back to the bottom underneath it. The reader lost the
   * gesture and got a jitter instead, each yank feeding the next.
   *
   * So while a finger is down nothing moves the thread, and a drag that goes
   * up lets go of the live edge at any distance from the bottom, not just past
   * the stick zone. The flag is held a moment past the touch, because on a
   * phone the scroll keeps going after the finger has gone (momentum) and that
   * tail is the reader's too. One catch-up at the end: if the thread is still
   * following, it lands on the live edge where it would have been.
   */
  const { finger, touchStart, touchEnd } = useThreadTouch(stuckRef, toBottom);
  useTapOnBlank(scrollerRef, () => work.onFocusComposer?.(), buckets.length > 0);
  /* A tap on the blank of the chat (the empty glass of a reply, the space between messages) brings the keyboard up. A
     hold on a message opens its menu instead, and never focuses anything: see ChatMenu.tsx. */


  // Layout effect so the jump happens in the same frame the content grows --
  // in a plain effect the reader sees one frame at the old offset.
  useLayoutEffect(() => {
    const isNewTurn = count !== prevCount.current;
    prevCount.current = count;
    const grew = tailLength > prevTail.current;
    prevTail.current = tailLength;
    if (!stuck) {
      /* Only something new: this also runs when the reader lets go of the live edge (`stuck` changes), and a thread whose
         last turn had any reply at all used to show "New messages" the moment it was scrolled up. */
      if (isNewTurn || grew) setUnread(true);
      return;
    }
    // A finger on the thread is in charge of where it sits; the catch-up is
    // in touchEnd, once it has gone. A whole new turn is worth an animated
    // move; a token landing is not, and re-targeting a smooth scroll 40 times
    // a second feels seasick. Nor is a conversation being opened: it is
    // already at its end when it is first seen.
    if (!finger.current) toBottom(isNewTurn && !landing ? "smooth" : "auto");
  }, [count, tailLength, busy, stuck, toBottom, landing, finger]);

  // Shown once the content has kept its size for LAND_QUIET_MS, or at LAND_MAX_MS whatever it is doing.
  const hasContent = count > 0 || outbox.length > 0;
  useEffect(() => {
    if (!landing || !hasContent) return;
    const content = contentRef.current;
    let quiet = 0;
    const done = () => setLanding(false);
    const settle = () => {
      toBottom("auto");
      window.clearTimeout(quiet);
      quiet = window.setTimeout(done, LAND_QUIET_MS);
    };
    const cap = window.setTimeout(done, LAND_MAX_MS);
    settle();
    const observer = content && typeof ResizeObserver !== "undefined" ? new ResizeObserver(settle) : null;
    if (content) observer?.observe(content);
    return () => { observer?.disconnect(); window.clearTimeout(quiet); window.clearTimeout(cap); };
  }, [landing, hasContent, toBottom]);
  // An empty chat, once it is known to be empty, has nothing to land: its first message is shown as it is sent.
  useEffect(() => {
    if (landing && !loading && !hasContent) setLanding(false);
  }, [landing, loading, hasContent]);

  /** Where the scroller was last time, so a scroll that was not the reader's
      doing can be told from one that was. */
  const lastTop = useRef(0);
  /** How far from the bottom it was then. */
  const lastGap = useRef(0);

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = gap <= STICK_ZONE;
    // Up means further from the newest, not only a smaller offset: a pane growing taller (the phone's sheet pulled
    // open) clamps the offset down while the list stays on its last message, and that is not the reader leaving it.
    const wentUp = el.scrollTop < lastTop.current && gap > lastGap.current + 1;
    lastTop.current = el.scrollTop;
    lastGap.current = gap;
    // The reader's own drag lets go of the live edge at any distance, inside
    // the stick zone included: re-sticking on the same gesture is what made a
    // swipe at the bottom jump back under the finger.
    if (wentUp && finger.current) { setStuck(false); setUnread(false); return; }
    if (atBottom && !handsOnRef.current) { setStuck(true); setUnread(false); return; }
    // Only scrolling up lets go of the live edge. A smooth scroll to the
    // bottom reports every frame on the way down as "not at the bottom", and
    // unsticking on those meant the thread stopped following itself halfway
    // through the animation -- then an image decoded, the content grew, and
    // the reader was left a card behind with a New messages pill they never
    // asked for.
    if (wentUp) setStuck(false);
  }, [finger]);

  // Watch the content, not just the viewport: a screenshot decoding a beat
  // after its card renders grows the thread under whoever is reading the live
  // edge, and without this they are quietly left an image behind.
  // `count` is in the deps for a reason that is not obvious: the first render
  // of an empty session returns the placeholder, so there is no scroller to
  // observe yet, and an effect keyed only on `stuck` never runs again to find
  // one. The thread then never followed anything it had not laid out by the
  // time the first event arrived -- which, once cards carried images, was most
  // of it.
  useEffect(() => {
    const el = scrollerRef.current;
    const content = contentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (stuck && !finger.current) toBottom("auto"); });
    observer.observe(el);
    if (content) observer.observe(content);
    return () => observer.disconnect();
  }, [stuck, toBottom, count, finger]);

  if (buckets.length === 0 && !busy && outbox.length === 0) {
    if (loading) return <div className="empty" aria-busy="true" />;
    return (
      <div className="empty">
        {/* Still: the sidebar mark is the one that breathes at rest. */}
        <AutoraMark size={80} state="rest" className="empty-mark" />
        {placeholder ?? (
          <>
            <h3>I'm here.</h3>
            <p>Describe a task below and watch me do it here.</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className={`thread-wrap${immersive ? " is-immersive" : ""}${activeKind && expanded && !folded ? " has-expanded-stage" : ""}`}>
      {immersive && (
        <ImmersiveChat
          say={lastSaid}
          onSend={(text) => onSuggest?.(text)}
          following={follow}
          onFollow={toggleFollow}
        />
      )}
      {activeKind && (
        <Stage
          sessionId={sessionId}
          surfaces={surfaces}
          active={activeKind}
          collapsed={folded}
          expanded={expanded}
          following={follow}
          onPick={pickTab}
          onFollow={toggleFollow}
          onToggle={foldStage}
          onExpand={expandStage}
          render={(surface) => (
            <CellView
              cell={surface.cell}
              stage
              docked=""
              sessionId={sessionId}
              liveBrowserSeq={liveBrowserSeq}
              live={live}
              open={tail?.open ?? false}
              phase={phase}
              active={false}
              turnSeq={-1}
              onPermissionDecide={onPermissionDecide}
              {...work}
            />
          )}
        />
      )}
      <div
        className={`thread${landing ? " is-landing" : ""}`}
        ref={scrollerRef}
        onScroll={onScroll}
        onTouchStart={touchStart}
        onTouchEnd={touchEnd}
        onTouchCancel={touchEnd}
      >
        <div className="thread-content" ref={contentRef}>
        {buckets.map((b) => (
          <TurnBucket
            key={b.seq}
            bucket={b}
            sessionId={sessionId}
            liveBrowserSeq={liveBrowserSeq}
            live={live}
            docked={docked}
            chatOnly={chatOnly}
            onPermissionDecide={onPermissionDecide}
            onOpenWidget={onOpenWidget}
            {...work}
            phase={phase}
          />
        ))}
        {outbox.length > 0 && (
          <article className="turn is-outgoing">
            {outbox.map((m) => <UserMessage key={m.id} text={m.text} receipt="sent" />)}
          </article>
        )}
        {/* What to do next, under the last reply once it is finished. Outside
            the memoised cards: they come and go without redrawing any. */}
        {!busy && onSuggest && tail?.next && tail.next.length > 0 && (
          <div className="next-steps" role="group" aria-label="Suggested next steps">
            {tail.next.map((step, i) => (
              <button
                key={step.label}
                type="button"
                className="next-step"
                style={{ animationDelay: `${i * 60}ms` }}
                title={step.prompt}
                onClick={() => onSuggest(step.prompt)}
              >
                <IconArrow size={12} />
                <span>{step.label}</span>
              </button>
            ))}
          </div>
        )}
        {busy && (
          <WorkingLine
            tail={tail}
            doing={doing ?? null}
            since={since}
            steps={steps}
            phase={phase}
          />
        )}
        </div>
      </div>

      <button
        className={`jump-pill ${unread && !stuck ? "on" : ""}`}
        onClick={() => { setStuck(true); setUnread(false); toBottom("smooth"); }}
        tabIndex={unread && !stuck ? 0 : -1}
        aria-hidden={!(unread && !stuck)}
      >
        <IconArrowDown size={12} />
        New messages
      </button>
    </div>
  );
});

/** What the thread needs to know about who is at the wheel right now. */
type WorkState = {
  /** The agent is working and not waiting on the person. */
  driving: boolean;
  /** The agent handed the browser over and is waiting for them. */
  browserHandedOver: boolean;
  onStop: () => void;
  /** Opens the Mind page, from a memory named in the thread. */
  onOpenMind?: () => void;
  /** Opens Settings on the model, from a reply that needs one connected. */
  onOpenSettings?: () => void;
  /** Reads one reply out loud, in the voice the page already speaks with. */
  onSpeakReply?: (text: string) => void;
  /** Puts the person's thumb on one reply of a turn (up, or null to take it
      back), with the one line they typed when it was a thumb down. */
  onRateReply?: (turn: number, reply: number, up: boolean | null, reason?: string) => void;
  /** What a reply (by its seq) is already rated, so a reload shows the thumb
      that is lit rather than a fresh pair of grey ones. */
  ratingOf?: (reply: number) => { up: boolean; reason?: string } | undefined;
  /** The reactions standing on a message: the person's on a reply (give `reply`), the agent's on the person's own
      message (leave it out). Keyed `turn:reply` in the derived state. */
  reactionsOf?: (turn: number, reply?: number) => readonly Standing[];
  /** Put a reaction on a message, or take one back with null. The person's goes on a reply; the agent's comes from
      the react tool, never from here. */
  onReact?: (turn: number, reply: number | undefined, face: ReactionFace | null) => void;
  /** Which reply the voice is on, and whether it has been silenced -- so the
      speaker under it can be one button rather than a play button with a
      separate way to stop it. */
  speakingReply?: { text: string; muted: boolean } | null;
  /** The conversation is on screen. It stays mounted under the other pages, so
      a card that reads its state from the server is told when it is looked at
      again rather than finding out only on a reload. */
  showing: boolean;
  /** A tap on the blank of the chat brings the keyboard up: the message box takes focus. */
  onFocusComposer?: () => void;
};

/* TurnBucket, CellView and Reply are memoised, and that is what keeps a long
   thread responsive: the cards App hands down are the same objects from one
   update to the next unless they changed (lib/share.ts), so while a reply
   streams only its own card is drawn again -- not every earlier reply's
   Markdown and every terminal above it. It relies on every prop being stable
   too: pass handlers made with useCallback, never an inline arrow. */
/**
 * What a message came with, under the words.
 *
 * The same artifacts the agent was handed, drawn where the person can see that
 * they went with this message rather than the one before it: a picture shows
 * itself, anything else shows its name and opens from there. Small on purpose
 * -- this is a receipt, not a gallery.
 */
const MessageFiles = memo(function MessageFiles({
  files, notebooks = [],
}: { files: Attachment[]; notebooks?: { id: string; title: string }[] }) {
  if (files.length === 0 && notebooks.length === 0) return null;
  return (
    <div className="msg-files">
      {notebooks.map((book) => (
        <a
          className="msg-file is-notebook"
          key={book.id}
          href={`?page=notebooks&notebook=${encodeURIComponent(book.id)}`}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            window.dispatchEvent(new CustomEvent(OPEN_NOTEBOOK, { detail: book.id }));
          }}
          title={`Open the notebook ${book.title}`}
        >
          <IconNotebook size={14} />
          <span className="msg-file-name">{book.title}</span>
        </a>
      ))}
      {files.map((file) => (
        <a
          className="msg-file"
          key={file.id}
          href={`/api/artifacts/${file.id}`}
          target="_blank"
          rel="noreferrer"
          title={`${file.name}, ${sizeLabel(file.size)}`}
        >
          {isPicture(file.mime)
            ? <img src={`/api/artifacts/${file.id}`} alt={file.name} loading="lazy" />
            : <IconFile size={14} />}
          <span className="msg-file-name">{file.name}</span>
        </a>
      ))}
    </div>
  );
});

/**
 * Files a tool made, where it made them -- a filled-in form, a redacted copy:
 * the name opens it (a PDF in the browser's own viewer), the arrow downloads it.
 */
const FilesCell = memo(function FilesCell({ files }: { files: Attachment[] }) {
  return (
    <div className="out-files">
      {files.map((file) => (
        <div className="out-file" key={file.id}>
          <a
            className="out-file-open"
            href={`/api/artifacts/${file.id}`}
            target="_blank"
            rel="noreferrer"
            title={`Open ${file.name}`}
          >
            <IconFile size={15} />
            <span className="out-file-name">{file.name}</span>
            {file.size > 0 && <span className="out-file-size">{sizeLabel(file.size)}</span>}
          </a>
          <a
            className="out-file-save"
            href={`/api/artifacts/${file.id}?download`}
            download={file.name}
            title={`Download ${file.name}`}
            aria-label={`Download ${file.name}`}
          >
            <IconDownload size={14} />
          </a>
        </div>
      ))}
    </div>
  );
});

/**
 * A video or a sound the agent handed over -- one it fetched from the web, or a film or song it made -- with its player
 * right in the reply. Like a picture, it is the answer, not a step: never folded away, never behind a link to click.
 */
const MediaCell = memo(function MediaCell({ files }: { files: Attachment[] }) {
  if (files.length === 0) return null;
  const video = files.every((f) => f.mime.startsWith("video/"));
  return (
    <section className="cell media-card">
      <header className="cell-top">
        {video ? <IconVideo size={13} /> : <IconMusic size={13} />}
        <span className="shot-where">{files.length === 1 ? files[0].name : `${files.length} ${video ? "videos" : "files"}`}</span>
      </header>
      <div className="media-list">
        {files.map((file) => (
          <figure className="media-item" key={file.id}>
            {file.mime.startsWith("video/")
              ? <video src={`/api/artifacts/${file.id}`} controls preload="metadata" playsInline />
              : <audio src={`/api/artifacts/${file.id}`} controls preload="metadata" />}
            <figcaption>
              <span className="out-file-name">{file.name}</span>
              {file.size > 0 && <span className="out-file-size">{sizeLabel(file.size)}</span>}
              <a
                className="media-save"
                href={`/api/artifacts/${file.id}?download`}
                download={file.name}
                title={`Download ${file.name}`}
                aria-label={`Download ${file.name}`}
              >
                <IconDownload size={13} />
              </a>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
});

/**
 * The agent looking at something or doing something: a command, a page, a picture, a file it made, a change to code,
 * a widget, any other tool. On a desktop these are shown in the work area beside the conversation (WorkFeed).
 */
const TurnBucket = memo(function TurnBucket({
  bucket,
  chatOnly = false,
  sessionId,
  liveBrowserSeq,
  live,
  docked,
  onOpenWidget,
  phase,
  onPermissionDecide,
  ...work
}: {
  bucket: Bucket;
  chatOnly?: boolean;
  sessionId: string;
  liveBrowserSeq: number | null;
  live: boolean;
  /** The keys of the cards held in the stage, so the thread leaves them out. */
  docked: string;
  phase: MarkPhase;
  /** The widget shown in its own window, whose card here is only a stand-in. */
  onOpenWidget?: () => void;
  onPermissionDecide?: (requestId: string, approved: boolean, response?: string) => void;
} & WorkState) {
  // The agent's mark animates on its current utterance for as long as the turn
  // runs. Keyed to the last *reply* rather than the last cell: a tool card
  // landing after the reply does not mean the agent has stopped, and anchoring
  // to the last cell made the mark settle the moment one appeared -- a finish
  // in the middle of the work.
  const cells = useMemo(() => (chatOnly ? conversationCells(bucket.cells) : bucket.cells), [chatOnly, bucket.cells]);
  const speaking = cells.map((c) => c.kind).lastIndexOf("reply");

  return (
    <article className="turn">
      {(bucket.prompt || bucket.attachments.length > 0 || (bucket.notebooks?.length ?? 0) > 0) && (
        <UserMessage text={bucket.prompt} receipt={bucket.cells.length > 0 || bucket.replies.length > 0 ? "read" : "received"}>
          <MessageFiles files={bucket.attachments} notebooks={bucket.notebooks} />
          {/* What the agent reacted with to this message, if anything (the react tool). */}
          <ReactionBar reactions={work.reactionsOf?.(bucket.seq) ?? []} by="agent" compact />
        </UserMessage>
      )}

      <div className="work">
        <StepRun
          cells={cells}
          activeKey={bucket.open && speaking >= 0 ? cellKey(cells[speaking]) : null}
          sessionId={sessionId}
          liveBrowserSeq={liveBrowserSeq}
          live={live}
          docked={docked}
          open={bucket.open}
          phase={phase}
          turnSeq={bucket.seq}
          onPermissionDecide={onPermissionDecide}
          onOpenWidget={onOpenWidget}
          {...work}
        />
      </div>
    </article>
  );
});

/** Where a message the person sent has got to: on its way, with the server, or taken in by the agent. */
type Receipt = "sent" | "received" | "read";

const RECEIPT_LABEL: Record<Receipt, string> = { sent: "Sent", received: "Delivered", read: "Read by the agent" };

/** The ticks on a message: one when it has gone, two once the server has it, two in the accent once the agent has
    read it. Ticks only, no words; the words are for a screen reader and a hover. */
const Ticks = memo(function Ticks({ receipt }: { receipt: Receipt }) {
  return (
    <span className={`msg-receipt is-${receipt}`} role="img" aria-label={RECEIPT_LABEL[receipt]} title={RECEIPT_LABEL[receipt]}>
      <svg viewBox="0 0 17 12" width="16" height="11" aria-hidden="true">
        <path d="M1.2 6.6 4.4 9.8 10.4 2.6" />
        {receipt !== "sent" && <path d="M7.6 9.8 13.9 2.6" />}
      </svg>
    </span>
  );
});

/** One thing the person said: at the start of a turn, added while the agent worked, or still on its way. */
const UserMessage = memo(function UserMessage({ text, receipt, children, onDelete, deleting }: {
  text: string;
  receipt: Receipt;
  children?: ReactNode;
  /** Take the message back: offered only while the agent has not read it. */
  onDelete?: () => void;
  deleting?: boolean;
}) {
  return (
    <div className={`msg user is-${receipt}`}>
      <span className="avatar"><IconUser size={14} /></span>
      <div className="msg-body">
        <div className="msg-who">
          You <Ticks receipt={receipt} />
          {onDelete && (
            <button
              type="button"
              className="msg-tool msg-delete"
              onClick={onDelete}
              disabled={deleting}
              title="Delete this message and stop the agent: it has not read it yet"
              aria-label="Delete this message and stop the agent, before it reads it"
            >
              <IconTrash size={13} />
            </button>
          )}
        </div>
        {text && <div className="msg-text">{text}</div>}
        {children}
      </div>
    </div>
  );
});

/**
 * A message sent while the agent worked. Until the agent reads it, it can be deleted: the server takes it out of what is
 * waiting for the agent and the thread drops it (turn.amend.withdrawn). Once read, the delete is refused and the button goes.
 */
function SaidMessage({ sessionId, id, text, read }: { sessionId: string; id?: string; text: string; read: boolean }) {
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const remove = useCallback(() => {
    if (!id) return;
    setDeleting(true);
    setFailed(null);
    // A refused delete (409: the agent read it first) or a lost request used to just re-enable the button.
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/amend/${encodeURIComponent(id)}`, { method: "DELETE" })
      .then((r) => { if (!r.ok) setFailed(r.status === 409 ? "Too late: the agent has already read it." : "That could not be deleted. Try again."); })
      .catch(() => setFailed("That could not be deleted. Try again."))
      .finally(() => setDeleting(false));
  }, [sessionId, id]);
  return (
    <UserMessage
      text={text}
      receipt={read ? "read" : "received"}
      onDelete={!read && id ? remove : undefined}
      deleting={deleting}
    >
      {failed && <p className="set-warn" role="alert">{failed}</p>}
    </UserMessage>
  );
}

/** Messages sent from this page that the log has not shown yet. */
export type Outgoing = { id: number; text: string };

/** Everything a cell needs to draw itself, apart from which cell it is. */
type CellContext = {
  sessionId: string;
  liveBrowserSeq: number | null;
  live: boolean;
  /** The turn this belongs to is still running. */
  open: boolean;
  /** Keys of the cards held in the pinned stage, joined with "|". */
  docked: string;
  /** Brings the widget's own window up, where the card in the thread stands in for it. */
  onOpenWidget?: () => void;
  /** Which of the mark's two busy states suits what it is doing. */
  phase: MarkPhase;
  onPermissionDecide?: (requestId: string, approved: boolean, response?: string) => void;
  /** The turn these cells belong to: the seq of its own `turn.user` event,
      which is what a rating is filed under. -1 before any prompt. */
  turnSeq: number;
} & WorkState;

/* ---------------------------------------------------------------- steps -- */

const stepStatus = (cell: Cell) =>
  cell.kind === "terminal" ? cell.status
    : cell.kind === "tool" ? cell.span.status
    : cell.kind === "screen" ? cell.live ? "running" : "ok"
    : cell.kind === "chime" ? !cell.done ? "running" : cell.ok ? "ok" : "error" : "ok";

/** The line of a step that is worth showing without opening it. */
const stepLine = (cell: Cell) =>
  cell.kind === "terminal" ? cell.command
    : cell.kind === "tool" ? stepWords(cell.span.name, cell.span.args)
    : cell.kind === "screen" ? cell.url ?? `${cell.source} view`
    : cell.kind === "file" ? cell.file.path
    : cell.kind === "files" ? (cell.files.length === 1 ? cell.files[0].name : `${cell.files.length} files`)
    : cell.kind === "images" ? (cell.pictures.length === 1 ? "1 picture" : `${cell.pictures.length} pictures`)
    : cell.kind === "media" ? (cell.files.length === 1 ? cell.files[0].name : `${cell.files.length} files`)
    : cell.kind === "widget" ? cell.widget.title
    : cell.kind === "app" ? "App preview"
    : cell.kind === "chime" ? cell.name : cell.kind;

/** What the steps took, added up. Only counted where it was reported. */
function stepsTook(steps: Cell[]): number | null {
  let sum = 0;
  let any = false;
  for (const step of steps) {
    const ms = step.kind === "terminal" ? step.durationMs
      : step.kind === "tool" ? step.span.durationMs : null;
    if (typeof ms === "number") { sum += ms; any = true; }
  }
  return any ? sum : null;
}

const shortMs = (value: number) =>
  value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}s` : `${Math.round(value)}ms`;

/** One thing the agent did in the turn in flight, as the working line's panel lists it. */
type Peek = { key: string; text: string; detail: string; status: SpanState["status"] };

/** The steps of a turn, newest last, the page cards' own steps included. */
function peekSteps(cells: Cell[], out: Peek[] = []): Peek[] {
  for (const cell of cells) {
    if (cell.kind === "screen") peekSteps(cell.log, out);
    else if (cell.kind === "tool") {
      const { name, args, status } = cell.span;
      out.push({ key: cellKey(cell), text: thoughtForTool(name, args) ?? name.replace(/_/g, " "), detail: describeArgs(args), status });
    } else if (cell.kind === "terminal") {
      const failed = cell.exitCode !== null && cell.exitCode !== 0;
      out.push({ key: cellKey(cell), text: cell.status === "running" ? "Running a command" : "Ran a command", detail: cell.command, status: failed ? "error" : cell.status });
    }
  }
  return out;
}

/** What it is thinking right now: the end of the newest reasoning in the turn. */
function liveThinking(bucket: Bucket | undefined): string {
  if (!bucket) return "";
  for (let i = bucket.replies.length - 1; i >= 0; i--) {
    const text = bucket.replies[i].thinking?.trim();
    if (text) return text.length > 900 ? `\u2026${text.slice(-900)}` : text;
  }
  return "";
}

/**
 * The line under the thread while the agent works: what it is on, in a few words, and how long it has been going.
 * It opens: under it, what the agent is thinking now and the steps it has taken in this turn, newest last, so the
 * person can see inside the work without leaving the conversation.
 */
const WorkingLine = memo(function WorkingLine({ tail, doing, since, steps, phase }: {
  tail: Bucket | undefined;
  doing: string | null;
  since: number | null;
  steps: number;
  phase: MarkPhase;
}) {
  const [open, setOpen] = useState(false);
  const cells = tail?.cells;
  const items = useMemo(() => (cells ? peekSteps(cells).slice(-8) : []), [cells]);
  const thinking = useMemo(() => liveThinking(tail), [tail]);
  const words = doing || "Working";
  return (
    <div className={`working${open ? " is-open" : ""}`} aria-live="polite">
      <button type="button" className="working-top" onClick={() => setOpen(!open)} aria-expanded={open}
        title={open ? "Hide what the agent is doing" : "See what the agent is thinking and doing"}>
        {/* The line under the thread wears a glyph of its own, not the
            mark: the mark is the agent signing its own words, and a second
            one down here turned the brand into a progress spinner.
            Thinking is a brain, doing is a wrench -- see phaseGlyph. */}
        <span className="working-mark" aria-hidden="true">{phaseGlyph(phase)}</span>
        {/* Keyed on the words, so each new step fades in over the last
            rather than snapping -- a train of thought, not a counter. */}
        <span className="working-what" key={words}>{words}</span>
        <TurnClock since={since} steps={steps} />
        <span className="working-chev" aria-hidden="true"><IconChevron size={11} /></span>
      </button>
      {open && (
        /* Not a .flow-detail: those are put away on a half-open phone sheet, and this is only here because it was asked for. */
        <div className="working-peek">
          {thinking && (
            <div className="working-thought">
              <span className="working-peek-label"><IconBrain size={12} /> Thinking</span>
              <p>{thinking}</p>
            </div>
          )}
          {items.length > 0 && (
            <ol className="working-steps">
              {items.map((item) => (
                <li key={item.key} className={`is-${item.status}`}>
                  <i aria-hidden="true" />
                  <b>{item.text}</b>
                  {item.detail && <span title={item.detail}>{item.detail}</span>}
                </li>
              ))}
            </ol>
          )}
          {!thinking && items.length === 0 && <p className="working-empty">Reading your message and working out where to start.</p>}
        </div>
      )}
    </div>
  );
});

/**
 * One turn's commands, folded into a line.
 *
 * Closed by default, and closed again when the turn ends: what is being read
 * is what the agent said, and the commands behind it are one tap away rather
 * than in the way. While one of them is running the line carries it, so a
 * folded turn is still a turn you can watch.
 */
const StepGroup = memo(function StepGroup({ steps, unfolded = false, ...cell }: { steps: Cell[]; unfolded?: boolean } & CellContext) {
  // A memory rewrite waiting on the person's yes or no is a question, and a question is never folded away.
  // A rewrite is what LearnedCell calls one: proposed, or naming the memory it revises.
  const asking = steps.some((s) => s.kind === "learned"
    && s.items.some((i) => (i.action === "proposed" || Boolean(i.revises)) && i.status !== "confirmed"));
  const [open, setOpen] = useState(unfolded || asking);
  const running = cell.open && steps.some((s) => stepStatus(s) === "running");
  // Marked running in a turn that is over: it never reported back. Saying
  // "running" forever would be a lie.
  const orphaned = !cell.open && steps.some((s) => (s.kind === "terminal" || s.kind === "tool") && stepStatus(s) === "running");
  const failed = steps.filter((s) =>
    stepStatus(s) === "error"
    || (s.kind === "terminal" && s.exitCode !== null && s.exitCode !== 0)).length;
  const denied = steps.filter((s) => stepStatus(s) === "denied").length;
  /* Steps the app itself held back (still planning, the person's own words, something the person is using): its rules
     working. Said in plain words and never in the colour of a failure. */
  const heldBack = steps.flatMap((s) => (s.kind === "tool" && s.span.status === "denied" && s.span.held ? [s.span.held] : []));
  const declined = denied - heldBack.length;
  const took = stepsTook(steps);
  const many = steps.length > 1;
  const last = steps[steps.length - 1];
  const doing = running ? steps.find((s) => stepStatus(s) === "running") ?? last : last;
  const title = heldTitle(many ? `${steps.length} steps` : stepLine(steps[0]) || steps[0].kind, heldBack.length, steps.length);
  const tail = many ? stepLine(doing) : "";
  // One of several went wrong and the work went on: the chip says so. In the colour of a failure only when nothing here worked.
  const tone = failed && failed === steps.length ? "is-bad" : declined ? "is-warn" : running ? "is-live" : "";

  return (
    <section className={`steps flow-detail ${tone} ${open ? "is-open" : ""}`.trim()}>
      <button className="steps-top" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="steps-chev"><IconChevron size={11} /></span>
        {steps.some((s) => s.kind === "terminal")
          ? <IconTerminal size={13} />
          : <span className="steps-dot" />}
        <b className="steps-title" title={title}>{title}</b>
        {tail && <span className="steps-doing">{tail}</span>}
        {running && <em className="cell-chip is-running">running</em>}
        {orphaned && <em className="cell-chip">no result</em>}
        {declined > 0 && <em className="cell-chip is-warn">declined</em>}
        {heldBack.length > 0 && <em className="cell-chip">{heldWords(heldBack[0])}</em>}
        {failed > 0 && <em className="cell-chip is-bad">{failed} failed</em>}
        {!running && took !== null && <em className="cell-at">{shortMs(took)}</em>}
      </button>
      {open && (
        <div className="steps-body">
          {steps.map((step) => (
            <CellView key={cellKey(step)} cell={step} active={false} {...cell} />
          ))}
        </div>
      )}
    </section>
  );
});

/** A run of cells: commands folded together, everything else as it was. */
const StepRun = memo(function StepRun({
  cells, activeKey, unfolded = false, ...cell
}: { cells: Cell[]; activeKey: string | null; /** Commands start open: the work area is for looking at them. */ unfolded?: boolean } & CellContext) {
  return (
    <>
      {turnItems(cells).map((item) =>
        item.kind === "steps" ? (
          <StepGroup key={item.key} steps={item.cells} unfolded={unfolded} {...cell} />
        ) : isDetailCell(item.cell) ? (
          // A step behind the conversation: a phone's sheet fades it in as it opens (ConversationFlow.css).
          <div key={item.key} className="flow-detail">
            <CellView cell={item.cell} active={false} {...cell} />
          </div>
        ) : (
          <CellView
            key={item.key}
            cell={item.cell}
            active={activeKey !== null && cellKey(item.cell) === activeKey}
            {...cell}
          />
        ))}
    </>
  );
});

/** The Office window for the phone's pinned view: the one for the app this tab is. */
function OfficeStage({ sessionId, kind }: { sessionId: string; kind: OfficeKind }) {
  return <Suspense fallback={null}><OfficeWindow sessionId={sessionId} kind={kind} phone /></Suspense>;
}

const CellView = memo(function CellView({
  cell,
  sessionId,
  liveBrowserSeq,
  live,
  open,
  docked,
  onOpenWidget,
  stage = false,
  phase,
  active,
  onPermissionDecide,
  driving,
  browserHandedOver,
  onStop,
  onOpenMind,
  onOpenSettings,
  onSpeakReply,
  speakingReply,
  ratingOf,
  onRateReply,
  reactionsOf,
  onReact,
  showing,
  turnSeq,
}: {
  cell: Cell;
  sessionId: string;
  liveBrowserSeq: number | null;
  live: boolean;
  open: boolean;
  docked: string;
  /** Drawn in the pinned stage itself, so it is never left out for it. */
  stage?: boolean;
  phase: MarkPhase;
  active: boolean;
  onPermissionDecide?: (requestId: string, approved: boolean, response?: string) => void;
  /** Which turn this cell belongs to, for the thumb under a reply. */
  turnSeq: number;
  /** Brings the widget's own window up, where the card here stands in for it. */
  onOpenWidget?: () => void;
} & WorkState) {
  const held = !stage && docked !== "" && docked.split("|").includes(cellKey(cell));
  switch (cell.kind) {
    case "reply":
      /* A reply with nothing in it yet (the model has begun and said no word, thought nothing shown, recalled nothing) is not
         a bubble: an empty one with only the name on it stood in the thread while the steps ran. The line under the
         thread already says what the agent is on. */
      if (!cell.turn.text.trim() && !cell.turn.thinking?.trim() && cell.memories.length === 0 && !cell.turn.setup) return null;
      return (
        <Reply
          text={cell.turn.text}
          detail={cell.turn.detail}
          thinking={cell.turn.thinking}
          memories={cell.memories}
          working={active}
          phase={phase}
          onOpenMind={onOpenMind}
          onOpenSettings={cell.turn.setup ? onOpenSettings : undefined}
          model={cell.turn.model?.label}
          via={cell.turn.model?.via}
          as={cell.turn.as}
          onSpeak={onSpeakReply}
          speakingReply={speakingReply}
          turn={turnSeq}
          reply={cell.turn.seq}
          rating={ratingOf?.(cell.turn.seq)}
          onRate={onRateReply}
          reactions={reactionsOf?.(turnSeq, cell.turn.seq) ?? []}
          onReact={onReact}
        />
      );
    case "terminal":
      return (
        <TerminalCell
          command={cell.command}
          output={cell.output}
          status={cell.status}
          exitCode={cell.exitCode}
          durationMs={cell.durationMs}
          live={open && cell.status === "running"}
        />
      );
    case "screen": {
      const current = cell.source === "browser" && cell.seq === liveBrowserSeq;
      const log = cell.log.length > 0 && (
        <StepRun
          cells={cell.log}
          // The newest thing said, while the page is still being worked.
          activeKey={cell.live ? cellKey(cell.log[cell.log.length - 1]) : null}
          sessionId={sessionId}
          liveBrowserSeq={liveBrowserSeq}
          live={live}
          open={open}
          docked={docked}
          showing={showing}
          phase={phase}
          turnSeq={turnSeq}
          onPermissionDecide={onPermissionDecide}
          driving={driving}
          browserHandedOver={browserHandedOver}
          onStop={onStop}
          onOpenMind={onOpenMind}
          onOpenSettings={onOpenSettings}
        />
      );
      /* Held above: the page is in the stage, and what was said while it was
         worked stays here, in the thread, where it scrolls. */
      if (held) {
        return (
          <StageStub kind="browser" title={NAME.browser} note="pinned above">
            {log}
          </StageStub>
        );
      }
      // Lazy (lazyWindows.ts): while its code loads, what was said while the page was worked still shows.
      return (
        <Suspense fallback={stage ? null : log}><ScreencastCell
          sessionId={sessionId}
          source={cell.source}
          url={cell.url}
          shots={cell.shots}
          actions={cell.actions}
          live={cell.live}
          // Only the newest browser card is looking at a page that still
          // exists, so it is the only one the live feed belongs to -- an older
          // card showing the current page would be a lie about what happened.
          followsFeed={current}
          current={live && current}
          driving={driving}
          waitingOnYou={browserHandedOver}
          pinned={stage}
          onStop={onStop}
        >
          {!stage && log}
        </ScreencastCell></Suspense>
      );
    }
    case "memory":
      return <MemoryCell cell={cell} onOpen={onOpenMind} />;
    case "learned":
      return <LearnedCell items={cell.items} changes={cell.changes} onOpen={onOpenMind} showing={showing} />;
    case "ask":
      return <AskCell ask={cell.ask} sessionId={sessionId} readOnly={!live} />;
    case "images":
      return <ImageCell sessionId={sessionId} pictures={cell.pictures} />;
    case "files":
      return <FilesCell files={cell.files} />;
    case "media":
      return <MediaCell files={cell.files} />;
    case "widget":
      if (held) {
        return (
          <StageStub
            kind="widget"
            title={NAME.widget}
            note={stage ? `${cell.widget.title} · pinned above` : `${cell.widget.title} · open beside you`}
            onOpen={stage ? undefined : onOpenWidget}
          />
        );
      }
      return <WidgetCell widget={cell.widget} sessionId={sessionId} canFix={live && !driving} pinned={stage} />;
    case "file":
      return <FileCell file={cell.file} />;
    case "remark":
      return <RemarkCell text={cell.text} />;
    case "chime":
      return <ChimeCell name={cell.name} role={cell.role} look={cell.look} text={cell.text} report={cell.report} ok={cell.ok} working={live && !cell.done} progress={cell.progress} />;
    /* A vendor handed a job: a bubble of its own, in its own name and mark,
       never folded away with the tool calls around it. */
    case "vendor":
      return <VendorCell vendor={cell.vendor} name={cell.name} handoff={cell.handoff} folder={cell.folder} text={cell.text} doing={cell.doing} steps={cell.steps} done={cell.done} ok={cell.ok} reason={cell.reason} message={cell.message} durationMs={cell.durationMs} files={cell.files} working={live} />;
    case "tool":
      return <ToolCell span={cell.span} />;
    case "todo": {
      if (held) {
        const done = cell.items.filter((t) => t.status === "completed").length;
        return (
          <StageStub
            kind="plan"
            title={NAME.plan}
            note={`${done} of ${cell.items.length} done`}
          />
        );
      }
      return <TodoCell items={cell.items} />;
    }
    case "permission":
      return (
        <PermissionCell
          prompt={cell.prompt}
          readOnly={!live}
          onDecide={(reqId, approved, resp) => {
            if (onPermissionDecide) {
              onPermissionDecide(reqId, approved, resp);
            }
          }}
        />
      );
    case "pdf":
      return stage ? <Suspense fallback={null}><SpectraWindow sessionId={sessionId} phone /></Suspense> : null;
    case "video":
      return stage ? <Suspense fallback={null}><OpenCutWindow sessionId={sessionId} phone /></Suspense> : null;
    case "panacea":
      return null; // Native surfaces are rendered once by the shared spatial workspace.
    case "cad":
      return stage ? <Suspense fallback={null}><CadWindow sessionId={sessionId} phone /></Suspense> : null;
    case "game":
      return stage ? <Suspense fallback={null}><GameWindow sessionId={sessionId} phone /></Suspense> : null;
    case "photo":
      return stage ? <Suspense fallback={null}><PhotoWindow sessionId={sessionId} phone /></Suspense> : null;
    case "studio":
      return stage ? <Suspense fallback={null}><StudioWindow sessionId={sessionId} phone /></Suspense> : null;
    case "docx":
    case "pptx":
    case "xlsx":
      return stage ? <OfficeStage sessionId={sessionId} kind={cell.kind} /> : null;
    case "app": {
      if (stage) return <Suspense fallback={null}><AppPreview sessionId={sessionId} phone /></Suspense>;
      if (held) return <StageStub kind="app" title={NAME.app} note="preview · pinned above" />;
      return (
        <div className="app-note-cell">
          <StageStub kind="app" title={NAME.app} note={cell.url ? `opened ${cell.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}` : "opened"} />
        </div>
      );
    }
    case "mode":
      return <ModeChip to={cell.to} model={cell.model} reason={cell.reason} />;
    case "said":
      return <SaidMessage sessionId={sessionId} id={cell.id} text={cell.text} read={cell.read} />;
    case "fresh":
      return <FreshChat sessionId={sessionId} text={cell.text} tokens={cell.tokens} first={cell.first} live={live} />;
    case "note":
      return (
        <>
          <div className={`cell-note tone-${cell.tone}`}>
            {cell.tone !== "plain" && <IconAlert size={13} />}
            <span>{cell.text}</span>
          </div>
          {cell.fault && <div className="cell-line-fault"><FaultMark fault={cell.fault} /></div>}
          {/* Its subscription's sign-in was refused: signed in again right here, not by finding Settings. Shown only while it
              is still signed out, so an old line in the thread does not keep asking. */}
          {cell.signin && <SubscriptionSignIn id={cell.signin.provider} label={cell.signin.label} onlyWhileSignedOut />}
        </>
      );
  }
});

const thousands = (n: number) => `${Math.round(n / 1000)}k`;

/**
 * The offer to move a message that starts something new out of a chat that has grown long: what this chat now sends on
 * every step against what it began with, and one button that starts a chat of its own with the message (same mode,
 * same project and its notes) and opens it. Keep it here just puts the card away.
 */
function FreshChat({ sessionId, text, tokens, first, live }: { sessionId: string; text: string; tokens: number; first: number; live: boolean }) {
  const [state, setState] = useState<"offered" | "moving" | "kept" | "failed">("offered");
  if (state === "kept") return null;
  const move = async () => {
    setState("moving");
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/fresh`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
    }).catch(() => null);
    const id = res?.ok ? ((await res.json().catch(() => null)) as { id?: string } | null)?.id : null;
    if (!id) { setState("failed"); return; }
    window.dispatchEvent(new CustomEvent("autora-open-session", { detail: id }));
  };
  return (
    <div className="fresh-cell" role="note">
      <p>
        <b>This looks like a new task.</b> This chat now sends about {thousands(tokens)} tokens on every step
        {first > 0 ? ` (it began at ${thousands(first)})` : ""}, and a new chat would start small again.
      </p>
      {live && (
        <span className="fresh-acts">
          <button type="button" className="is-accent" disabled={state === "moving"} onClick={() => void move()}>
            {state === "moving" ? "Starting…" : "Start a new chat for this"}
          </button>
          <button type="button" onClick={() => setState("kept")}>Keep it here</button>
          {state === "failed" && <span className="fresh-fail">Could not start one.</span>}
        </span>
      )}
    </div>
  );
}

/**
 * What the agent said, with its reasoning one tap away.
 *
 * Folded by default, live turn included: the reply is what you came for, and
 * reasoning that unfolds itself shoves the reply off the screen as it lands.
 */
const Reply = memo(function Reply({
  text,
  detail,
  thinking,
  memories = NO_MEMORIES,
  working,
  phase = "thinking",
  onOpenMind,
  onOpenSettings,
  onSpeak,
  speakingReply,
  turn,
  reply,
  rating,
  onRate,
  reactions = NO_REACTIONS,
  onReact,
  model,
  via,
  as,
}: {
  text: string;
  /** In a spoken turn, the written answer behind what was said (ReplyMore): never read out. */
  detail?: string;
  thinking?: string;
  /** Written as an agent of the Organization the person chose for this chat: its mark and name, not Autora's. */
  as?: ChatAgent;
  /** Which model wrote this reply, and the provider it ran on: said beside the name, so it is never a guess. */
  model?: string;
  via?: string;
  memories?: MemoryTouch[];
  onOpenMind?: () => void;
  onOpenSettings?: () => void;
  /** Read this one reply out loud. Absent when the page has no voice at all,
      which is what hides the button. */
  onSpeak?: (text: string) => void;
  /** This reply is the one the voice is on, and whether it has been silenced.
      Null while the voice is on some other reply or on none. */
  speakingReply?: { text: string; muted: boolean } | null;
  /** The turn this reply answers, by the seq of its own prompt: what a thumb
      is filed under. */
  turn?: number;
  /** This reply's own seq: a thumb is on this reply, not on every reply of the turn. */
  reply?: number;
  /** The thumb already on this reply, if the person has given one. */
  rating?: { up: boolean; reason?: string };
  /** Give a thumb, replace the one there, or take it back with null. */
  onRate?: (turn: number, reply: number, up: boolean | null, reason?: string) => void;
  /** The reactions standing on this reply: the person's, and the agent's if it ever put one on its own reply. */
  reactions?: readonly Standing[];
  /** Put a reaction on this reply, or take it back with null. */
  onReact?: (turn: number, reply: number, face: ReactionFace | null) => void;
  /** Still being written. The mark animates while this holds and plays its
      own ending when it drops, so the reply visibly lands rather than just
      stopping. */
  working?: boolean;
  /** Whether it is waiting on something (thinking) or a step is in flight
      (building) -- the two busy states of the mark. */
  phase?: MarkPhase;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  /* A thumb down with nowhere to say what was wrong is a number with no
     meaning, so it opens one line for a reason. The box stays open until it
     is sent or dismissed; the vote itself is already recorded either way, so
     closing it loses nothing. */
  const [whyOpen, setWhyOpen] = useState(false);
  const [why, setWhy] = useState("");
  /** A thumb needs somewhere to land: a turn number, and a page that can
      record it. */
  const rateable = Boolean(onRate) && typeof turn === "number" && turn > 0 && typeof reply === "number" && reply > turn;
  /* Whether the voice is on this reply, and whether it has been silenced. */
  const mine = speakingReply && sameReply(speakingReply.text, text) ? speakingReply : null;
  const spokenLabel = mine
    ? mine.muted
      ? "Unmute this reply"
      : "Mute this reply"
    : "Read this reply aloud";
  const copy = useCallback(() => {
    // The whole of it: the line that was said and the writing folded under it.
    void copyText(detail ? `${text.trimEnd()}\n\n${detail}` : text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  }, [detail, text]);
  /* A finger held on the reply opens this menu where it is, without the keyboard (ChatMenu.tsx). */
  const hold = useHoldMenu("This reply", () => [
    ...(text && !working ? [{ label: "Copy", icon: <IconCopy size={15} />, act: copy }] : []),
    ...(text && !working && onSpeak ? [{ label: spokenLabel, icon: mine?.muted ? <IconSpeakerOff size={15} /> : <IconSpeaker size={15} />, act: () => onSpeak(text) }] : []),
    ...(rateable ? [{ label: rating?.up === true ? "Take back the thumbs up" : "This reply worked", icon: <IconThumbUp size={15} />, act: () => onRate!(turn!, reply!, rating?.up === true ? null : true), on: rating?.up === true }] : []),
    ...(rateable ? [{ label: "Something was wrong", icon: <IconThumbDown size={15} />, act: () => { onRate!(turn!, reply!, false); setWhyOpen(true); }, on: rating?.up === false }] : []),
  ]);
  if (!text && !detail && !thinking && memories.length === 0) return null;

  return (
    <div className={`msg agent ${working ? "is-working" : ""}`.trim()} data-seq={reply}
      onPointerDown={hold.onPointerDown} onClickCapture={hold.onClickCapture} onContextMenu={hold.onContextMenu}>
      {/* 27 boxes is a 11.9 x 10.6 triangle: the mark fills 14.04 of its own
          32-unit box, and the man opposite it (IconUser, a 14px glyph) has ink
          9.2 x 10.2 -- so this is a hair the bigger of the two, not the
          tile-filling mark it was. The stylesheet owns the real number, in
          --is so it follows the icon size in Settings; what is here is what a
          page without it gets. See the .msg.agent .avatar .amark rules. */}
      <span className="avatar">
        <AutoraMark size={27} look={as?.look} state={working ? phase : "rest"} />
      </span>
      <div className="msg-body">
        <div className="msg-who">
          {as ? as.name : "autora"}
          {model && (
            /* "(latest)" is said in Settings, where the choice is made; beside every reply it is only width. */
            <span className="msg-model" title={via && via !== model ? `${model}, through ${via}` : model}>{model.replace(/\s*\(latest\)$/, "")}</span>
          )}
        {text && !working && (
          <span className="msg-tools">
            <button
              type="button"
              className={`msg-tool ${copied ? "is-copied" : ""}`.trim()}
              onClick={copy}
              title={copied ? "Copied" : "Copy this reply"}
              aria-label={copied ? "Copied" : "Copy this reply"}
            >
              {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
            </button>
            {/* One button with two faces, saying what the next press will do: the speaker to hear the reply, the slashed
                one once stopped. Only on a reply that has landed, and only the reply the voice is on shows the second
                face, since pressing another reply's speaker stops this one: there is one voice. */}
            {onSpeak && <button
              type="button"
              className={`msg-tool ${mine ? (mine.muted ? "is-muted" : "is-speaking") : ""}`.trim()}
              onClick={() => onSpeak(text)}
              title={spokenLabel}
              aria-label={spokenLabel}
              aria-pressed={Boolean(mine)}
            >
              {mine?.muted ? <IconSpeakerOff size={13} /> : <IconSpeaker size={13} />}
            </button>}
            {/* The person's own word on whether the turn worked, beside Copy
                and Speak. One per turn: the lit thumb pressed again takes it
                back, the other one moves it. Hidden while the reply is still
                being written, and on a turn there is nothing to file it
                under. */}
            {rateable && <button
              type="button"
              className={`msg-tool ${rating?.up === true ? "is-rated-up" : ""}`.trim()}
              onClick={() => onRate!(turn!, reply!, rating?.up === true ? null : true)}
              title={rating?.up === true ? "You said this reply worked (click to take it back)" : "This reply worked"}
              aria-label={rating?.up === true ? "Take back the thumbs up" : "This reply worked"}
              aria-pressed={rating?.up === true}
            >
              <IconThumbUp size={13} />
            </button>}
            {rateable && <button
              type="button"
              className={`msg-tool ${rating?.up === false ? "is-rated-down" : ""}`.trim()}
              onClick={() => {
                if (rating?.up === false) {
                  setWhyOpen(false);
                  onRate!(turn!, reply!, null);
                  return;
                }
                onRate!(turn!, reply!, false);
                setWhyOpen(true);
              }}
              title={rating?.up === false
                ? (rating.reason ? `You said it did not work: ${rating.reason} (click to take it back)` : "You said this did not work (click to take it back)")
                : "Something was wrong with this reply"}
              aria-label={rating?.up === false ? "Take back the thumbs down" : "Something was wrong with this reply"}
              aria-pressed={rating?.up === false}
            >
              <IconThumbDown size={13} />
            </button>}
            {/* The person's reactions on this reply: a face from the picker, or one already given. The thumbs above stay
                the verdict on whether the turn worked; a reaction is the feeling about it, and both steer the chat. */}
            {!working && (onReact || reactions.length > 0) && (
              <ReactionBar reactions={reactions} by="user" onReact={onReact && turn !== undefined && reply !== undefined ? (face) => onReact(turn, reply, face) : undefined} />
            )}
          </span>
        )}
        </div>
        {thinking && (
          <>
            <button
              className={`reason-toggle ${open ? "open" : ""}`}
              onClick={() => setOpen(!open)}
              aria-expanded={open}
            >
              <IconChevron size={11} />
              {open ? "hide reasoning" : "reasoning"}
            </button>
            {open && <pre className="reason-body">{thinking}</pre>}
          </>
        )}
        {memories.map((m, index) => (
          <MemoryCell key={index} cell={m} onOpen={onOpenMind} inline />
        ))}
        {text && <div className="msg-text is-md"><Markdown text={text} streaming={working} /></div>}
        {detail && <ReplyMore detail={detail} alone={!text} />}
        {/* One line, only after a thumb down: what was wrong is the useful
            half of the signal, and a box with no line in it is not worth
            showing under every reply. */}
        {text && !working && rateable && whyOpen && (
          <form
            className="msg-why"
            onSubmit={(e) => {
              e.preventDefault();
              onRate!(turn!, reply!, false, why.trim() || undefined);
              setWhyOpen(false);
            }}
          >
            <input
              className="msg-why-input"
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              placeholder="What was wrong? (optional)"
              aria-label="What was wrong with this reply"
              maxLength={280}
              autoFocus
              onKeyDown={(e) => { if (e.key === "Escape") setWhyOpen(false); }}
            />
            <button type="submit" className="btn msg-why-send">Send</button>
          </form>
        )}
        {onOpenSettings && (
          <button className="btn primary msg-action" onClick={onOpenSettings}>
            Open Settings <IconArrow size={13} />
          </button>
        )}
      </div>
      {hold.node}
    </div>
  );
});

/** One empty list for every reply without memories, so the default does not
    count as a change on each render. */
const NO_MEMORIES: MemoryTouch[] = [];
const NO_OUTGOING: Outgoing[] = [];
