import { EngineFrame, useWindowFull } from "../lib/fullscreen";
import { holdSurface, useCollab } from "../lib/collab";
import { usePhone } from "../lib/stage";
import { TakeControl } from "./TakeControl";
import {
  Children, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties, type ReactNode,
} from "react";
import type { Shot } from "../lib/derive";
import { onField, useLiveFrame, useLiveTabs, useOwnsLive } from "../lib/liveFrame";
import { VIEWER_ID, setBrowserView, setMirrorReadout, useBrowserView, useMirrorStatus } from "../lib/liveMirror";
import { NAMED_KEYS, SENTINEL } from "../lib/pageInput";
import { copyText } from "../lib/clipboard";
import { LANDED_MS, ScrollAhead } from "../lib/scrollAhead";
import { BrowserPanel, setBookmark, useBrowserData, type BrowserPanelKind } from "./BrowserPanel";
import { DevtoolsPanel } from "./DevtoolsPanel";
import { Frame } from "./Frame";
import { MirrorView } from "./MirrorView";
import { createPortal } from "react-dom";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import { onPieceAction, pieceAction, setPieceStatus, pieceStatusOf } from "../lib/pieceBus";
import {
  IconArrowLeft, IconArrowRight, IconChevron, IconGlobe, IconMaximize, IconMinimize, IconMonitor, IconMousePointer,
  IconDownload, IconEdit, IconFile, IconHand, IconLink, IconList, IconMenu, IconMinus, IconPlus, IconRotateCcw, IconSearch, IconStar, IconStop, IconX,
} from "./Icons";

/** The viewport the browser harness captures, unless a maximised window has given the page its own shape (then each
    frame says the size: `pageSize`). Frame pixels map 1:1 to page pixels, so a click at 640,400 is the middle of the
    picture. */
const VIEWPORT = { w: 1280, h: 800 };
/** What a press on the page says while the agent has it. */
const TAKE_ASK = "The agent is using the browser. Take control?";
/** How tall a page a maximised window may ask for, at the page's usual width (the server holds it to 240..2560). */
const FILL_H = { min: 480, max: 2560 };

/**
 * A stretch of screen work -- a page, or the relayed desktop -- kept where it
 * happened.
 *
 * The page the agent is on now is also a page you can use: click or tap the
 * picture and the click lands on the page, type and the keys go to whatever
 * you clicked into, scroll and it scrolls. Above it is the browser's own
 * toolbar -- back, reload, and an address you can type into. It is locked while the agent is driving -- two pairs of hands on
 * one page is how a sign-in ends up half typed by each -- and unlocks when the
 * agent finishes, stops, or asks you to take over.
 *
 * A browser card shows the live page or no page: older cards keep what the
 * agent did and said there, never a picture of an earlier page to go back to.
 * A desktop card keeps its newest picture.
 */
export function ScreencastCell({
  sessionId, source, url, shots, actions, live, followsFeed = false, ownsFeed = false, current = false,
  driving: agentDriving = false, waitingOnYou = false, pinned = false, onBoard = false, onStop, children,
}: {
  sessionId: string;
  source: "browser" | "desktop";
  url: string | null;
  shots: Shot[];
  actions: string[];
  live: boolean;
  /** This is the card whose page is still open, so the video is its to show. */
  followsFeed?: boolean;
  /** The live page is shown in its own window beside the chat, and this is it:
      it takes the feed even though the thread's card has stood down. */
  ownsFeed?: boolean;
  /** The newest browser card: the only one looking at a page that exists. */
  current?: boolean;
  /** The agent is at the wheel, so the page is not yours to touch. */
  driving?: boolean;
  /** The agent has handed the page to you and is waiting. */
  waitingOnYou?: boolean;
  /** In the pinned stage on a phone: enlarging is the shared full screen (lib/fullscreen.ts), which follow carries to the next tool. */
  pinned?: boolean;
  /** A window on the Panacea board, not a card in the thread: a finger on the page scrolls the page (and never pans the board). */
  onBoard?: boolean;
  onStop?: () => void;
  /** What the agent said while it worked this screen, shown in the card so
      the page stays put rather than being pushed up by each sentence. */
  children?: ReactNode;
}) {
  const feed = useLiveFrame(followsFeed, ownsFeed);
  /* The mirror view (MirrorView, server/mirror.ts): the page as a copy of its DOM rather than pictures, when the
     person has turned it on. Only the card the live page belongs to shows it, as with the frames. */
  const ownsLive = useOwnsLive(followsFeed, ownsFeed);
  const { view, readout } = useBrowserView();
  const tellsView = source === "browser" && current && ownsLive;
  const wantsMirror = tellsView && view === "mirror";
  const mirror = useMirrorStatus(sessionId, wantsMirror);
  const [mirrorReady, setMirrorReady] = useState(false);
  const tabs = useLiveTabs(source === "browser" && current);
  const [panel, setPanel] = useState<BrowserPanelKind | "devtools" | null>(null);
  const [menu, setMenu] = useState(false);
  const { data: lists, reload: reloadLists } = useBrowserData(source === "browser" && current, url);
  const logRef = useRef<HTMLDivElement>(null);
  const logFollows = useRef(true);
  const logCount = Children.count(children);
  const [showActions, setShowActions] = useState(false);
  /** Big while the agent is driving the page right now, inline otherwise;
      either way the corner button overrides it. */
  const [bigChoice, setBigChoice] = useState<boolean | null>(null);
  const [localMax, setLocalMax] = useState(false);
  const [sharedMax, setSharedMax] = useWindowFull();
  const onPhone = usePhone();
  /** A piece on the canvas (MD-3): no toolbar of its own; its tools are in its right-click menu. */
  const piece = onBoard && source === "browser";
  const max = pinned ? sharedMax : localMax;
  const setMax = useCallback((v: boolean | ((m: boolean) => boolean)) => {
    const next = typeof v === "function" ? v(max) : v;
    if (pinned) setSharedMax(next); else setLocalMax(next);
  }, [max, pinned, setSharedMax]);
  /** How much bigger than the card the picture is drawn. A page of small
      type on a phone is unreadable at fit; this is the magnifier. */
  const [zoom, setZoom] = useState(1);
  /* Full screen on a phone opens magnified: at the page's width a 1280px page is a thumbnail. Leaving puts it back. */
  useEffect(() => { if (onPhone) setZoom(max ? 2 : 1); }, [max, onPhone]);
  /** Dragging the page with a finger rather than scrolling it: what a
      slider, a canvas or a map needs on a touch screen. A mouse drags
      without it -- there is nothing else for a mouse drag here to mean. */
  const [dragMode, setDragMode] = useState(false);
  /** A dropdown's choices, listed by the app because the page's own popup is
      drawn outside the page and never reaches the picture. */
  const [picker, setPicker] = useState<
    { x: number; y: number; options: Array<{ index: number; label: string; selected: boolean; disabled: boolean }> } | null
  >(null);
  /** A word over the page. `ask`: the agent has the page, so the person is asked whether to take it (Take control, Stop it). */
  const [nudge, setNudge] = useState<{ text: string; ask?: boolean } | null>(null);
  /** A tap's ripple, already in the pixels of the box it is drawn in (see `overPage`). */
  const [ripples, setRipples] = useState<Array<{ id: number; left: number; top: number }>>([]);
  const [typing, setTyping] = useState(false);
  /** The address bar's text while you are editing it; the page's address
      otherwise. */
  const [address, setAddress] = useState(url ?? "");
  const [editingAddress, setEditingAddress] = useState(false);
  const addressRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editingAddress) setAddress(url ?? "");
  }, [url, editingAddress]);
  const stageRef = useRef<HTMLDivElement>(null);
  const sinkRef = useRef<HTMLTextAreaElement>(null);
  /** Every input goes out in order, one after another: a click that lands
      after the text meant for the field it focuses is a lost password. */
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  /** What the pointer is doing. A drag of the page and a scroll of it cannot
      both own the same movement, so which one it is is decided when the button
      goes down. */
  const pointer = useRef<{
    x: number; y: number; lastY: number; moved: boolean; type: string;
    drag: boolean; from: { x: number; y: number }; started: boolean; sentAt: number;
    /** The finger's last place across, when it last moved, and how fast (page pixels a millisecond), for the glide. */
    lastX?: number; lastT?: number; vx?: number; vy?: number;
  } | null>(null);
  const scrollAccum = useRef({ timer: 0 });

  useEffect(() => {
    if (!nudge) return;
    // A question stays long enough to be answered.
    const timer = window.setTimeout(() => setNudge(null), nudge.ask ? 7000 : 3200);
    return () => window.clearTimeout(timer);
  }, [nudge]);

  useEffect(() => {
    if (!max) return;
    const onKey = (e: KeyboardEvent) => {
      // Escape inside the page belongs to the page.
      if (e.key === "Escape" && e.target !== sinkRef.current) setMax(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [max, setMax]);

  /* The person can take the page from the agent at any time and hand it
     back; while they hold it the agent does not use the browser. */
  const collab = useCollab();
  const mine = source === "browser" && collab.held.includes("browser");
  const driving = agentDriving && !mine;

  /* The copy is built under the picture and swapped in once it is drawn; when it falls back, it stays until a
     picture newer than the fall-back has arrived (Frame.tsx's rule: never a moment with nothing to show). */
  const mirrorLive = wantsMirror && mirror?.status === "live";
  const [bridgeFrom, setBridgeFrom] = useState<number | null>(null);
  const wasShown = useRef(false);
  useEffect(() => {
    const shownNow = mirrorLive && mirrorReady;
    if (wasShown.current && !shownNow && wantsMirror) setBridgeFrom(Date.now());
    wasShown.current = shownNow;
  }, [mirrorLive, mirrorReady, wantsMirror]);
  useEffect(() => {
    if (bridgeFrom !== null && (!wantsMirror || (feed && feed.ts > bridgeFrom) || Date.now() - bridgeFrom > 4000)) setBridgeFrom(null);
  }, [bridgeFrom, feed, wantsMirror]);
  const mirrorMounted = mirrorLive || bridgeFrom !== null;
  const mirrorShown = mirrorMounted && (mirrorReady || bridgeFrom !== null);

  const watching = !!feed || mirrorShown;
  const canUse = source === "browser" && current && watching && !driving;

  // Losing the page (the agent took it back, or it closed) drops the keyboard;
  // getting it back retires the note saying it was taken.
  useEffect(() => {
    if (canUse) setNudge(null);
    else if (document.activeElement === sinkRef.current) sinkRef.current?.blur();
  }, [canUse]);

  // Handed the page: bring it into view, since the card asking you to use it
  // sits below it and the page may have scrolled off the top.
  const handedOver = waitingOnYou && canUse;
  useEffect(() => {
    if (!handedOver) return;
    // After the thread has finished laying out the card that asked, or its
    // own jump to the bottom lands after this one. The thread only:
    // scrollIntoView also scrolls the document, which on a phone slides the
    // whole app up under the status bar.
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
      const stage = stageRef.current;
      const scroller = stage?.closest(".thread");
      if (!stage || !scroller) return;
      const top = stage.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      scroller.scrollTo({ top: scroller.scrollTop + top - 12 });
    }));
    return () => cancelAnimationFrame(frame);
  }, [handedOver]);

  const send = useCallback((path: string, body: unknown): Promise<any> => {
    // Anything that is not more typing goes out after the typing before it.
    if (path !== "type" && pendingText.current) flushText();
    return enqueue(path, body);
    // enqueue and flushText only read refs and sessionId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Which view this window shows the page in, said to the server when it opens and every 15 seconds: while every
  // window is on a live copy, the server's Chrome stops encoding pictures.
  useEffect(() => {
    if (!tellsView) return;
    const say = (body: Record<string, unknown>) => fetch(`/api/sessions/${sessionId}/browser/view`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ viewer: VIEWER_ID, ...body }),
    }).catch(() => undefined);
    void say({ mode: view });
    const timer = window.setInterval(() => void say({ mode: view }), 15_000);
    return () => { window.clearInterval(timer); void say({ mode: "none" }); };
  }, [tellsView, view, sessionId]);
  const onMirrorReady = useCallback((ready: boolean) => setMirrorReady(ready), []);
  const onMirrorUnhealthy = useCallback((reason: string) => {
    void fetch(`/api/sessions/${sessionId}/browser/view`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ viewer: VIEWER_ID, mode: "picture", fallback: reason }),
    }).then(() => fetch(`/api/sessions/${sessionId}/browser/view`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ viewer: VIEWER_ID, mode: "mirror" }),
    })).catch(() => undefined);
  }, [sessionId]);
  const retryMirror = () => void fetch(`/api/sessions/${sessionId}/browser/view`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ viewer: VIEWER_ID, mode: "mirror", retry: true }),
  }).catch(() => undefined);

  /* A maximised window fills the room there is for work, so the page takes the window's shape: as wide as ever, so it lays
     out as it does on a desktop, and as tall as the window is for that width. A page held at 1280x800 sat letterboxed
     in a maximised window with wide bands around it (the person, 2026-12-14). Given back, the page is 1280x800 again.
     Only the window that shows the live page asks, and not on a phone, whose full screen is a magnifier. */
  const frame = useContext(EngineFrame);
  const fills = tellsView && !onPhone && (piece ? !!frame?.full : max);
  const askedSize = useRef<string | null>(null);
  useEffect(() => {
    const ask = (w: number, h: number) => {
      const key = `${w}x${h}`;
      if (askedSize.current === key) return;
      askedSize.current = key;
      void send("size", { width: w, height: h });
    };
    if (!fills) {
      if (askedSize.current && askedSize.current !== `${VIEWPORT.w}x${VIEWPORT.h}`) ask(VIEWPORT.w, VIEWPORT.h);
      return;
    }
    const stage = stageRef.current;
    if (!stage) return;
    let timer = 0;
    const measure = () => {
      window.clearTimeout(timer);
      // After the window has settled: a resize per frame of the board's move would re-lay the page out each time.
      timer = window.setTimeout(() => {
        const cs = getComputedStyle(stage);
        const w = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const h = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        if (w < 100 || h < 100) return;
        ask(VIEWPORT.w, Math.round(Math.min(FILL_H.max, Math.max(FILL_H.min, (VIEWPORT.w * h) / w))));
      }, 250);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    return () => { window.clearTimeout(timer); ro.disconnect(); };
  }, [fills, send]);
  // The window going away gives the page its usual shape back.
  useEffect(() => () => {
    if (askedSize.current && askedSize.current !== `${VIEWPORT.w}x${VIEWPORT.h}`) {
      void fetch(`/api/sessions/${sessionId}/browser/size`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ width: VIEWPORT.w, height: VIEWPORT.h }),
      }).catch(() => undefined);
    }
  }, [sessionId]);

  /** Keystrokes are gathered for a moment and sent as one: a request per
      character made a fast typist wait on a round trip for every letter. */
  const pendingText = useRef("");
  const textTimer = useRef(0);
  const flushText = () => {
    window.clearTimeout(textTimer.current);
    textTimer.current = 0;
    const text = pendingText.current;
    pendingText.current = "";
    if (text) void enqueue("type", { text });
  };
  const typeText = (text: string) => {
    pendingText.current += text;
    if (!textTimer.current) textTimer.current = window.setTimeout(flushText, 40);
  };

  const enqueue = (path: string, body: unknown): Promise<any> => {
    const next = chain.current.then(async () => {
      const res = await fetch(`/api/sessions/${sessionId}/browser/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) setNudge({ text: TAKE_ASK, ask: true });
      return data;
    }).catch(() => ({}));
    chain.current = next;
    return next;
  };

  /** The page's own size: the copy says it on its box; the pictures say it with each frame (a maximised window gives the
      page its shape, see the effect on `fills`). */
  const feedSize = useRef(VIEWPORT);
  useLayoutEffect(() => { if (feed?.w && feed?.h) feedSize.current = { w: feed.w, h: feed.h }; }, [feed]);
  const pageSize = (page: HTMLElement | null): { w: number; h: number } => {
    const w = Number(page?.dataset.vw), h = Number(page?.dataset.vh);
    return w > 0 && h > 0 ? { w, h } : feedSize.current;
  };

  /** The page as it is drawn: the copy's own box when the live copy is shown (it is fitted inside the picture's box),
      else the picture. */
  const drawnPage = () =>
    stageRef.current?.querySelector(".mirror-wrap:not(.is-hidden) .mirror-layer, img.frame:not(.mirror-spacer)") as HTMLElement | null;

  /** Client pixels to page pixels, against the picture actually drawn. */
  const toPage = (clientX: number, clientY: number) => {
    const img = drawnPage();
    if (!img) return null;
    const b = img.getBoundingClientRect();
    const size = pageSize(img);
    const x = ((clientX - b.left) / b.width) * size.w;
    const y = ((clientY - b.top) / b.height) * size.h;
    if (x < 0 || y < 0 || x > size.w || y > size.h) return null;
    return { x: Math.round(x), y: Math.round(y), scale: size.w / b.width };
  };

  /** A page point in the pixels of the box the overlays are drawn in, measured against the page as it is drawn, the
      same box `toPage` reads a tap from. Placed as a share of the overlays' own box instead, a ripple missed the
      pointer wherever that box and the page differ: the copy sits inset in its wrap when the window is not the page's
      shape, and a picture runs past the height of its wrap in a wide, short pane. The copy's overlays sit in a box laid
      exactly over the copy; a picture's sit in its wrap.
      Measured on the screen, then put back into the box's own pixels: on the canvas the window is drawn at the board's
      zoom, and a ripple placed in screen pixels landed off the pointer by however far the board was zoomed (the person,
      2026-12-14). */
  const overPage = (x: number, y: number) => {
    const page = drawnPage();
    if (!page) return null;
    const p = page.getBoundingClientRect();
    const boxEl = page.classList.contains("mirror-layer") ? page : page.parentElement ?? page;
    const box = boxEl.getBoundingClientRect();
    const k = boxEl.offsetWidth > 0 && box.width > 0 ? box.width / boxEl.offsetWidth : 1;
    const size = pageSize(page);
    return { left: (p.left - box.left + (x / size.w) * p.width) / k, top: (p.top - box.top + (y / size.h) * p.height) / k };
  };
  /** Draw a tap's ripple at a page point. */
  const tapAt = (x: number, y: number) => {
    const at = overPage(x, y);
    if (!at) return;
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev, { id, ...at }]);
    window.setTimeout(() => setRipples((prev) => prev.filter((r) => r.id !== id)), 600);
  };

  /* Scrolling the picture. The page is scrolled on the server and only a new picture shows it, a round trip and a frame
     later; drawn from the pictures alone a finger's drag moved the page a few times a second. So the picture itself is
     moved under the finger at once by what it does not show yet (lib/scrollAhead.ts), and one scroll is on its way at a
     time, carrying everything asked for since the last one, so none waits in a queue behind another. */
  const ahead = useRef(new ScrollAhead());
  const painting = useRef(0);
  const moveFrame = useCallback(() => {
    const img = stageRef.current?.querySelector("img.frame:not(.mirror-spacer)") as HTMLImageElement | null;
    if (!img) return;
    const width = img.offsetWidth;
    const { w: pageW, h: pageH } = feedSize.current;
    const { dx, dy } = ahead.current.offset(pageW, pageH);
    const scale = width > 0 ? pageW / width : 1;
    img.style.transform = dx || dy ? `translate3d(${-dx / scale}px, ${-dy / scale}px, 0)` : "";
  }, []);
  const paintAhead = useCallback(() => {
    if (painting.current) return;
    painting.current = requestAnimationFrame(() => {
      painting.current = 0;
      moveFrame();
    });
  }, [moveFrame]);
  useEffect(() => () => cancelAnimationFrame(painting.current), []);

  const flushScroll = useCallback(() => {
    scrollAccum.current.timer = 0;
    const sending = ahead.current.take();
    if (!sending) return;
    void send("scroll", sending).then((result: any) => {
      ahead.current.landed(typeof result?.at === "number" ? result.at : null);
      paintAhead();
      // No picture comes when the page did not move (past its end): the picture goes back to where the page is.
      window.setTimeout(paintAhead, LANDED_MS + 20);
      // What was asked for while that one was on its way goes now.
      if (ahead.current.waiting()) flushScroll();
    });
  }, [send, paintAhead]);

  /** `follow`: the picture moves ahead with it (a finger); a wheel waits for the page (lib/scrollAhead.ts). */
  const queueScroll = useCallback((dx: number, dy: number, follow = true) => {
    ahead.current.ask(dx, dy, follow);
    paintAhead();
    if (!scrollAccum.current.timer && !ahead.current.flying()) {
      // Often enough that the page follows the finger, and never more than one on its way.
      scrollAccum.current.timer = window.setTimeout(flushScroll, 16);
    }
  }, [flushScroll, paintAhead]);

  // A picture from after a scroll landed shows it: once it is on the screen, the picture stops being moved by that much.
  const frameTimes = useRef(new Map<string, number>());
  const onFrameShown = useCallback((src: string) => {
    const ts = frameTimes.current.get(src);
    if (ts !== undefined && ahead.current.frame(ts)) moveFrame();
  }, [moveFrame]);

  // The wheel has to be a native listener: React's is passive, and a wheel
  // over the page that also scrolls the conversation behind it is useless.
  useEffect(() => {
    const el = stageRef.current;
    if (!el || !canUse) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      /* The page's alone: nothing behind it (the board, the conversation) takes it too. A pinch (Ctrl+wheel) is still the
         board's. The picture is not moved ahead of a wheel (lib/scrollAhead.ts): it waits for the page. */
      if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      else return;
      // A line or a page of wheel is turned into pixels, as the page's own scrolling would.
      const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? feedSize.current.h : 1;
      queueScroll(e.deltaX * unit, e.deltaY * unit, false);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [canUse, queueScroll]);

  /** Whether a drag on the stage scrolls the page. Inline on a phone it
      scrolls the conversation instead -- otherwise a page in the middle of the
      thread is a wall you cannot scroll past -- and the expanded view is where
      you scroll the page itself. */
  const dragScrollsPage = max || onBoard;

  /** A press on the page while the agent has it asks whether to take it, rather than sending the person to the menu. */
  const refuse = () => {
    if (driving) setNudge({ text: TAKE_ASK, ask: true });
  };

  const click = (clientX: number, clientY: number, button: "left" | "right", touch: boolean) => {
    if (!canUse) { refuse(); return; }
    const at = toPage(clientX, clientY);
    if (!at) return;
    const sink = sinkRef.current;
    const focusSink = () => {
      if (!sink) return;
      sink.value = SENTINEL;
      sink.focus({ preventScroll: true });
    };
    // Focus inside the gesture: iOS only raises the keyboard for a focus
    // that descends from a tap. On a touch screen, only for a tap on one of
    // the page's fields -- focusing for every tap flashed the keyboard up
    // and straight back down on every button. A mouse raises no keyboard,
    // so there the keys are always ready.
    if (!touch || onField(at.x, at.y)) focusSink();
    tapAt(at.x, at.y);
    void send("click", { x: at.x, y: at.y, button }).then((result: any) => {
      // The tap landed on a dropdown. Its popup is drawn by the browser
      // outside the page, so nothing would appear on the picture: the choices
      // come back with the click and are shown here instead.
      if (result?.select?.options?.length) {
        setPicker({ x: at.x, y: at.y, options: result.select.options });
        return;
      }
      if (!touch || !result || typeof result.editable !== "boolean") return;
      // Tapped something that is not a field: put the phone's keyboard away.
      if (!result.editable) sink?.blur();
      // A field the map had not caught up with yet. Android still raises the
      // keyboard this soon after the tap; iOS needs a second tap, which the
      // refreshed map then catches.
      else if (document.activeElement !== sink) focusSink();
    });
  };

  /** A drag of the page, in parts, so what is being dragged follows the hand
      rather than jumping into place when it is let go. */
  const dragTo = (p: NonNullable<typeof pointer.current>, clientX: number, clientY: number) => {
    const at = toPage(clientX, clientY);
    if (!at) return;
    if (!p.started) {
      p.started = true;
      p.sentAt = Date.now();
      void send("drag", { phase: "start", x: p.from.x, y: p.from.y });
      return;
    }
    // A move per frame would put a request per pixel of travel in the queue
    // behind it; the page sees one every 60ms, which is what a hand is.
    const now = Date.now();
    if (now - p.sentAt < 60) return;
    p.sentAt = now;
    void send("drag", { phase: "move", x: at.x, y: at.y });
  };

  /** A flick carries on after the finger lets go and slows to a stop, as a phone's own scrolling does. */
  const gliding = useRef(0);
  const glide = (vx: number, vy: number, since: number) => {
    cancelAnimationFrame(gliding.current);
    if (since > 80 || Math.hypot(vx, vy) < 0.3) return;
    let last = performance.now();
    const step = () => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      const decay = Math.pow(0.995, dt);
      vx *= decay;
      vy *= decay;
      if (Math.hypot(vx, vy) < 0.05) return;
      queueScroll(vx * dt, vy * dt);
      gliding.current = requestAnimationFrame(step);
    };
    gliding.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(gliding.current), []);

  /* Fingers on the page now. Two are a pinch, which is the board's (it zooms the canvas): the page's own scroll, drag and
     tap stop at the second finger and wait until every finger is up. Before, each finger scrolled the page from the other's
     place, so a pinch threw the page about (the person, 2026-12-13). */
  const touches = useRef(new Set<number>());
  const pinching = useRef(false);
  const fingerUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size === 0) pinching.current = false;
  };
  const onPointerDown = (e: React.PointerEvent) => {
    // The question's own buttons are not a press on the page.
    if ((e.target as Element).closest?.(".shot-nudge")) { e.stopPropagation(); return; }
    // A new touch stops a glide still going.
    cancelAnimationFrame(gliding.current);
    /* The agent has the page: a click on it asks at once whether to take control. On the canvas the board would otherwise
       take the press as its own and the click never reached the page to ask. A finger still asks on its tap (below), so a
       swipe over the page goes on panning the board. */
    if (driving && watching && e.pointerType === "mouse" && e.button === 0) {
      e.stopPropagation();
      pointer.current = null;
      refuse();
      return;
    }
    if (e.pointerType !== "mouse") {
      touches.current.add(e.pointerId);
      if (touches.current.size > 1) {
        const p = pointer.current;
        pointer.current = null;
        pinching.current = true;
        if (p?.started) void send("drag", { phase: "end", x: p.from.x, y: p.from.y });
        return;
      }
    }
    if (pinching.current) return;
    // On the board the page takes the gesture whole: it is not the board's to pan.
    if (onBoard && canUse) e.stopPropagation();
    // A touch is followed by emulated mouse events, and that mousedown lands
    // on the stage -- which is not focusable -- and blurs the keyboard sink
    // the tap just focused. Cancelling here suppresses them. Scrolling is
    // governed by touch-action, not by this.
    if (canUse) e.preventDefault();
    const at = toPage(e.clientX, e.clientY);
    const drag = canUse && !!at && (e.pointerType === "mouse" || dragMode);
    pointer.current = {
      x: e.clientX, y: e.clientY, lastY: e.clientY, moved: false,
      type: e.pointerType, drag, from: at ?? { x: 0, y: 0 }, started: false, sentAt: 0,
    };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = pointer.current;
    if (!p) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) p.moved = true;
    if (!canUse) return;
    if (p.drag) {
      // Under ten pixels of travel is a shaky tap, not a drag.
      if (p.moved) dragTo(p, e.clientX, e.clientY);
      return;
    }
    if (p.type !== "mouse" && dragScrollsPage && p.moved) {
      // Both ways, as a finger scrolls a page; and how fast, for the glide after it lets go.
      const scale = toPage(e.clientX, e.clientY)?.scale ?? 1;
      const dx = ((p.lastX ?? p.x) - e.clientX) * scale;
      const dy = (p.lastY - e.clientY) * scale;
      queueScroll(dx, dy);
      const now = performance.now();
      const dt = Math.max(1, now - (p.lastT ?? now - 16));
      p.vx = dx / dt;
      p.vy = dy / dt;
      p.lastT = now;
      p.lastX = e.clientX;
      p.lastY = e.clientY;
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    fingerUp(e);
    const p = pointer.current;
    pointer.current = null;
    if (!p) return;
    if (p.started) {
      const at = toPage(e.clientX, e.clientY) ?? p.from;
      void send("drag", { phase: "end", x: at.x, y: at.y });
      return;
    }
    if (p.moved && p.type !== "mouse" && dragScrollsPage && canUse) glide(p.vx ?? 0, p.vy ?? 0, performance.now() - (p.lastT ?? 0));
    if (p.moved || e.button === 2) return;
    click(e.clientX, e.clientY, "left", p.type !== "mouse");
  };

  const copyFromPage = async (k: "c" | "x", sink: HTMLTextAreaElement) => {
    const r = await send("selection", {});
    const text = typeof r?.text === "string" ? r.text : "";
    if (text && await copyText(text) && document.activeElement !== sink) {
      // Plain http copies through a field of its own, which takes the keys away from the page: they come back.
      sink.focus({ preventScroll: true });
    }
    void send("key", { key: `Control+${k}` });
  };

  const onSinkKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!canUse) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.length === 1) {
      const k = e.key.toLowerCase();
      if (k === "v") return; // the paste event carries it
      e.preventDefault();
      /* A copy or a cut: what is picked on the real page is read back and put on the person's own clipboard (the key
         alone would only fill the server's). The key still goes to the page after, so a cut takes the words out. */
      if (k === "c" || k === "x") { void copyFromPage(k, e.currentTarget); return; }
      void send("key", { key: `Control+${k}` });
      return;
    }
    if (NAMED_KEYS.has(e.key)) {
      e.preventDefault();
      if (e.key === "Escape" && max) setMax(false);
      void send("key", { key: e.key });
    }
  };

  const onSinkInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const sink = e.currentTarget;
    const value = sink.value;
    sink.value = SENTINEL;
    if (!canUse) return;
    if (!value.includes(SENTINEL) && value.length === 0) {
      void send("key", { key: "Backspace" });
      return;
    }
    const text = value.split(SENTINEL).join("");
    if (text) typeText(text);
  };

  const onSinkPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text");
    if (canUse && text) typeText(text);
  };

  // The narration follows its newest line, unless the reader scrolled up in it.
  // Above the early return: a hook after it runs on some renders and not
  // others, and React throws when the first screenshot arrives.
  useLayoutEffect(() => {
    const el = logRef.current;
    if (el && logFollows.current) el.scrollTop = el.scrollHeight;
  });

  // The piece menu's hooks sit above the early return too (MD-3; what it shows is further down).
  const [pieceMenu, setPieceMenu] = useState<{ x: number; y: number } | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const menuHost = () => sectionRef.current?.closest<HTMLElement>(".pa-board") ?? sectionRef.current;
  const openMenuAt = useCallback((clientX: number, clientY: number) => {
    const host = sectionRef.current?.closest<HTMLElement>(".pa-board") ?? sectionRef.current;
    if (!host) return;
    const r = host.getBoundingClientRect();
    const k = host === sectionRef.current && host.offsetWidth ? r.width / host.offsetWidth : 1;
    setPieceMenu({ x: (clientX - r.left) / k, y: (clientY - r.top) / k });
  }, []);
  const openMenuAtCorner = useCallback(() => {
    const r = sectionRef.current?.getBoundingClientRect();
    if (r) openMenuAt(r.left + 16, r.top + 16);
  }, [openMenuAt]);
  const holdTimer = useRef<{ x: number; y: number; t: number } | null>(null);
  const holdEnd = () => { if (holdTimer.current) { window.clearTimeout(holdTimer.current.t); holdTimer.current = null; } };
  useEffect(() => holdEnd, []);
  const holdDown = (e: React.PointerEvent) => {
    // A second finger is a pinch, not a hold.
    if (!piece || e.pointerType !== "touch" || touches.current.size > 0) { holdEnd(); return; }
    const { clientX: x, clientY: y } = e;
    holdEnd();
    holdTimer.current = { x, y, t: window.setTimeout(() => {
      holdTimer.current = null;
      // The lift that ends the hold is not a tap on the page.
      pointer.current = null;
      navigator.vibrate?.(10);
      openMenuAt(x, y);
    }, 500) };
  };
  const holdMove = (e: React.PointerEvent) => {
    const h = holdTimer.current;
    if (h && (touches.current.size > 1 || Math.hypot(e.clientX - h.x, e.clientY - h.y) > 10)) holdEnd();
  };
  useEffect(() => {
    if (!piece) return;
    return onPieceAction("browser", (action, arg) => {
      if (action === "menu") { openMenuAtCorner(); return true; }
      // A browser has no file: what changes is the piece's own name, on its handle.
      if (action === "rename-to" && typeof arg === "string" && arg.trim()) { setPieceStatus("browser", { name: arg.trim().slice(0, 80) }); return true; }
      return false;
    });
  }, [piece, openMenuAtCorner]);

  if (shots.length === 0 && actions.length === 0 && !feed && !mirrorMounted) return null;

  const shot = shots.at(-1);
  const Icon = source === "browser" ? IconGlobe : IconMonitor;
  const stageSrc = watching && feed
    ? feedSrc(feed, frameTimes.current)
    : shot
      ? `/api/sessions/${sessionId}/blobs/${shot.blob}`
      : null;
  const latest = actions[actions.length - 1];
  const big = bigChoice ?? (source === "browser" && live && (watching || !stageSrc));
  /** A stage to draw: a picture, or the copy. */
  const staged = !!stageSrc || mirrorMounted;
  const waiting = !stageSrc && !mirrorShown && source === "browser" && live;
  /** The copy takes the pointer itself where the person works the page directly; on a phone in the thread a finger
      scrolls the chat, so there the stage's own handlers have it, as with the picture. */
  const mirrorLocal = canUse && (!onPhone || dragScrollsPage);
  /** The page fell back to pictures while the person wants the copy: said, with a way to try again. */
  const fellBack = wantsMirror && mirror?.status === "fallback";

  /** What sits over the page, the picture or the copy alike: a tap's ripple, where the agent acted, what it says. */
  const overlays = (
    <>
            {ripples.map((r) => (
              <span
                key={r.id}
                className="click-ripple"
                style={{ left: r.left, top: r.top }}
              />
            ))}
            {!watching && shot?.mark && (
              <span
                className="marker"
                style={{ left: `${(shot.mark.x / VIEWPORT.w) * 100}%`, top: `${(shot.mark.y / VIEWPORT.h) * 100}%` }}
              />
            )}
            {watching && driving && latest && <span className="shot-caption">{latest}</span>}
            {canUse && typing && <span className="shot-caption is-typing">typing into the page</span>}
    </>
  );

  /* `short` is what a phone has room for beside the address bar. */
  const state: { label: string; short: string; tone: string } | null =
    waitingOnYou && canUse ? { label: "your turn", short: "your turn", tone: "is-yours" }
      : canUse ? { label: "live · yours to use", short: "yours", tone: "is-open" }
        : watching && driving ? { label: "agent driving", short: "agent", tone: "is-driving" }
          : watching ? { label: "live", short: "live", tone: "is-open" }
            : live ? { label: "live", short: "live", tone: "is-driving" }
              : null;
  /** The browser's own toolbar -- back, reload, the address -- on the page
      that is open now, and usable whenever the page is yours. */
  const toolbar = source === "browser" && current && watching;
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    addressRef.current?.blur();
    goTo(address.trim());
  };
  /** Go to what was typed: an address, a bare host, or words to search for. */
  const goTo = (target: string) => {
    if (!target || !canUse) return;
    const url = /^[a-z][a-z0-9+.-]*:/i.test(target) ? target
      : /^[^\s]+\.[^\s]+$/.test(target) ? `https://${target}`
        : `https://duckduckgo.com/?q=${encodeURIComponent(target)}`;
    void send("navigate", { url });
  };

  // ------------------------------------------------------------ the piece menu --
  /* The browser as a piece on the canvas (MD-3, docs/PANACEA-SPEC.md section 3): no toolbar, tab strip or state chip; its
     name is on the board's handle and everything the toolbar and its menu held is in the shared right-click menu (S-M7,
     S-P7). A right-click on the page opens it; with Alt held the page gets its own right-click (links, copy). A finger held
     still opens it on a phone (S-M1). */
  const askAutora = (text: string) => {
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `${text}\n\n(About the page ${url ?? ""} in the browser.)` }),
    }).then((r) => { if (!r.ok) setNudge({ text: "That did not reach Autora. Try again." }); }).catch(() => setNudge({ text: "That did not reach Autora. Try again." }));
  };
  /** The menu, built as it opens from how the browser is now (S-M6: what does not apply is left out). */
  const buildMenu = (): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const close = () => setPieceMenu(null);
    const run = (fn: () => void) => () => { fn(); close(); };
    const marked = !!url && !!lists?.bookmarks.some((b) => b.url === url);
    const markable = !!url && /^https?:/i.test(url);
    const mark = () => void setBookmark(url ?? "", tabs.find((t) => t.active)?.title ?? "", marked).then(reloadLists);
    const bigger = () => setZoom((z) => Math.min(4, Math.round((z + 0.5) * 10) / 10));
    const smaller = () => setZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10));
    const icons: BoardMenuIcon[] = canUse ? [
      { label: "Back", icon: <IconArrowLeft size={16} />, act: () => void send("back", {}), why: "Always here" },
      { label: "Forward", icon: <IconArrowRight size={16} />, act: () => void send("forward", {}), why: "Always here" },
      { label: "Reload", icon: <IconRotateCcw size={16} />, act: () => void send("reload", {}), why: "Always here" },
      ...(markable ? [{ label: marked ? "Remove bookmark" : "Bookmark this page", icon: <IconStar size={16} />, on: marked, act: mark, why: "For this page" }] : []),
      { label: "Find on page", icon: <IconSearch size={16} />, act: () => setPanel("find"), why: "For this page" },
      { label: "New tab", icon: <IconPlus size={16} />, act: () => void send("tabs", { action: "new" }), why: "Always here" },
    ] : [];
    const items: BoardMenuItem[] = [
      ...(canUse ? [
        { label: "Page", icon: <IconGlobe size={15} />, items: [
          { label: "Back", icon: <IconArrowLeft size={15} />, act: run(() => void send("back", {})) },
          { label: "Forward", icon: <IconArrowRight size={15} />, act: run(() => void send("forward", {})) },
          { label: "Reload", icon: <IconRotateCcw size={15} />, act: run(() => void send("reload", {})) },
          { label: "Find on page", icon: <IconSearch size={15} />, act: run(() => setPanel("find")) },
          ...(markable ? [{ label: marked ? "Remove bookmark" : "Bookmark this page", icon: <IconStar size={15} />, act: run(mark) }] : []),
        ] },
        { label: "Address", icon: <IconGlobe size={15} />, controls: () => (
          <form className="app-menu-address" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); goTo(String(f.get("address") ?? "").trim()); close(); }}>
            <input name="address" defaultValue={url ?? ""} aria-label="Address" inputMode="url" enterKeyHint="go"
              autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} onFocus={(e) => e.currentTarget.select()} />
          </form>
        ) },
        { label: "Tabs", icon: <IconList size={15} />, items: [
          ...tabs.map((tab) => ({
            label: `${tab.title || tab.url.replace(/^https?:\/\//, "") || "New tab"}${tab.active ? ": open" : ""}`,
            act: run(() => { if (!tab.active) void send("tabs", { action: "switch", id: tab.id }); }),
          })),
          { label: "New tab", icon: <IconPlus size={15} />, act: run(() => void send("tabs", { action: "new" })) },
          ...((() => {
            const open = tabs.find((t) => t.active);
            return open && (tabs.length > 1 || open.url !== "about:blank") ? [{ label: "Close this tab", icon: <IconX size={15} />, act: run(() => void send("tabs", { action: "close", id: open.id })) }] : [];
          })()),
        ] },
      ] : []),
      { label: "View", icon: <IconMonitor size={15} />, items: [
        ...(zoom < 4 ? [{ label: "Bigger", icon: <IconPlus size={15} />, act: bigger }] : []),
        ...(zoom > 1 ? [{ label: "Smaller", icon: <IconMinus size={15} />, act: smaller }, { label: "Back to fit", act: run(() => setZoom(1)) }] : []),
        ...(canUse && !mirrorShown ? [{ label: dragMode ? "A finger scrolls the page" : "A finger drags on the page", icon: <IconMousePointer size={15} />, act: run(() => setDragMode((v) => !v)) }] : []),
        { label: view === "mirror" ? "Picture mode" : "Live copy (preview)", icon: <IconGlobe size={15} />, act: run(() => setBrowserView(view === "mirror" ? "picture" : "mirror")) },
        ...(view === "mirror" ? [{ label: readout ? "Hide the copy's readout" : "Show the copy's readout", icon: <IconMonitor size={15} />, act: run(() => setMirrorReadout(!readout)) }] : []),
        ...(fellBack ? [{ label: "Try the live copy again", icon: <IconRotateCcw size={15} />, act: run(retryMirror) }] : []),
      ] },
      ...(toolbar ? [{ label: "Browser", icon: <IconMenu size={15} />, items: [
        { label: "Bookmarks", icon: <IconStar size={15} />, act: run(() => setPanel("bookmarks")) },
        { label: "History", icon: <IconRotateCcw size={15} />, act: run(() => setPanel("history")) },
        { label: "Downloads", icon: <IconDownload size={15} />, act: run(() => setPanel("downloads")) },
        { label: "Developer tools", icon: <IconMonitor size={15} />, act: run(() => setPanel("devtools")) },
        { label: "Extensions", icon: <IconPlus size={15} />, act: run(() => setPanel("extensions")) },
      ] }] : []),
      { label: "File", icon: <IconFile size={15} />, items: [
        ...(current && live && (agentDriving || mine) ? [{ label: mine ? "Hand back" : "Take control", icon: <IconHand size={15} />, act: run(() => void holdSurface(sessionId, "browser", !mine)) }] : []),
        ...(driving && onStop ? [{ label: "Stop the agent", icon: <IconStop size={15} />, act: run(onStop) }] : []),
        { label: "Rename", icon: <IconEdit size={15} />, act: run(() => pieceAction("browser", "rename")) },
        ...(pieceStatusOf("browser").links ? [{ label: "Link to…", icon: <IconLink size={15} />, act: run(() => pieceAction("browser", "linkto")) }] : []),
        { label: pieceStatusOf("browser").maxed ? "Restore" : "Maximise", icon: pieceStatusOf("browser").maxed ? <IconMinimize size={15} /> : <IconMaximize size={15} />, act: run(() => pieceAction("browser", "max")) },
        { label: "Close", icon: <IconX size={15} />, act: run(() => pieceAction("browser", "close")) },
      ] },
    ];
    return { icons, items };
  };
  const onPieceContext = (e: React.MouseEvent) => {
    if (!piece || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.closest("input, textarea, select") && !t.closest(".kbd-sink")) return;
    e.preventDefault();
    e.stopPropagation();
    openMenuAt(e.clientX, e.clientY);
  };

  return (
    <section
      ref={sectionRef}
      className={`cell shot ${live ? "is-live" : ""} ${
        max ? "is-max" : ""} ${waitingOnYou && canUse ? "is-yours" : ""}${piece ? " is-piece" : ""}`}
      onContextMenuCapture={piece ? onPieceContext : undefined}
      onKeyDown={piece ? (e) => { if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); e.stopPropagation(); openMenuAtCorner(); } } : undefined}
      onPointerDownCapture={holdDown} onPointerMoveCapture={holdMove} onPointerUpCapture={holdEnd} onPointerCancelCapture={holdEnd}
    >
      {/* The window's own bar, the one the PDF and Office windows carry: what this window is,
          the page in it, and who is driving. The browser's toolbar sits under it. */}
      {toolbar && !max && !onPhone && !onBoard && (
        <header className="pdf-bar">
          <span className="pdf-bar-ico" aria-hidden="true"><IconGlobe size={14} /></span>
          <span className="pdf-bar-app">Autora Browser</span>
          <span className="pdf-bar-name" title={url ?? undefined}>
            {tabs.find((t) => t.active)?.title || url?.replace(/^https?:\/\//, "") || "New tab"}
          </span>
          <span className="pdf-bar-note">{mine ? "Yours to drive" : driving ? "The agent is driving" : ""}</span>
        </header>
      )}
      {!piece && <header className="cell-top">
        {toolbar ? (
          <>
            <button
              className="shot-tool"
              disabled={!canUse}
              onClick={() => void send("back", {})}
              aria-label="Back"
              title="Back"
            >
              <IconArrowLeft size={15} />
            </button>
            <button
              className="shot-tool"
              disabled={!canUse}
              onClick={() => void send("forward", {})}
              aria-label="Forward"
              title="Forward"
            >
              <IconArrowRight size={15} />
            </button>
            <button
              className="shot-tool"
              disabled={!canUse}
              onClick={() => void send("reload", {})}
              aria-label="Reload"
              title="Reload"
            >
              <IconRotateCcw size={14} />
            </button>
            <form className="shot-address" onSubmit={go}>
              <input
                ref={addressRef}
                className="shot-where"
                value={address}
                readOnly={!canUse}
                onChange={(e) => setAddress(e.target.value)}
                onFocus={(e) => { setEditingAddress(true); if (canUse) e.currentTarget.select(); }}
                onBlur={() => setEditingAddress(false)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") { setAddress(url ?? ""); e.currentTarget.blur(); }
                }}
                title={url ?? undefined}
                aria-label="Address"
                inputMode="url"
                enterKeyHint="go"
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
              />
            </form>
            {(() => {
              const marked = !!url && !!lists?.bookmarks.some((b) => b.url === url);
              return (
                <button
                  className={`shot-tool${marked ? " on" : ""}`}
                  disabled={!url || !/^https?:/i.test(url)}
                  onClick={() => void setBookmark(url ?? "", tabs.find((t) => t.active)?.title ?? "", marked).then(reloadLists)}
                  aria-label={marked ? "Remove bookmark" : "Bookmark this page"}
                  aria-pressed={marked}
                  title={marked ? "Remove bookmark" : "Bookmark this page"}
                >
                  <IconStar size={15} />
                </button>
              );
            })()}
            <span className="shot-menu-wrap">
              <button className="shot-tool" onClick={() => setMenu((v) => !v)} aria-label="Browser menu" aria-expanded={menu} title="Menu">
                <IconMenu size={15} />
              </button>
              {menu && (
                <div className="shot-menu" role="menu" onClick={() => setMenu(false)}>
                  <button role="menuitem" onClick={() => setPanel("find")}><IconSearch size={13} /> Find on page</button>
                  <button role="menuitem" onClick={() => setPanel("bookmarks")}><IconStar size={13} /> Bookmarks</button>
                  <button role="menuitem" onClick={() => setPanel("history")}><IconRotateCcw size={13} /> History</button>
                  <button role="menuitem" onClick={() => setPanel("downloads")}><IconDownload size={13} /> Downloads</button>
                  <button role="menuitem" onClick={() => setPanel("devtools")}><IconMonitor size={13} /> Developer tools</button>
                  <button role="menuitem" onClick={() => setPanel("extensions")}><IconPlus size={13} /> Extensions</button>
                  {/* The live copy is a preview: offered here, on request, until it is the default (docs/MODULES.md). */}
                  <button role="menuitemcheckbox" aria-checked={view === "mirror"} onClick={() => setBrowserView(view === "mirror" ? "picture" : "mirror")}>
                    <IconGlobe size={13} /> {view === "mirror" ? "Picture mode" : "Live copy (preview)"}
                  </button>
                  {view === "mirror" && (
                    <button role="menuitemcheckbox" aria-checked={readout} onClick={() => setMirrorReadout(!readout)}>
                      <IconMonitor size={13} /> {readout ? "Hide the copy's readout" : "Show the copy's readout"}
                    </button>
                  )}
                </div>
              )}
            </span>
          </>
        ) : (
          <>
            <Icon size={13} />
            <span className="shot-where" title={url ?? undefined}>
              {source === "browser" ? (url ?? "about:blank") : "Desktop"}
            </span>
          </>
        )}
        {state && (
          <em className={`cell-chip shot-state ${state.tone}`} title={state.label}>
            <span className="watch-dot" aria-hidden="true" />
            <span className="shot-state-long">{state.label}</span>
            <span className="shot-state-short">{state.short}</span>
          </em>
        )}
        {fellBack && (
          <button className="cell-act shot-fellback" onClick={retryMirror} title={`Shown as pictures: ${mirror?.reason ?? "the copy could not carry this page"}`}>
            Pictures · try the live copy
          </button>
        )}
        {source === "browser" && current && live && (agentDriving || mine) && (onPhone ? (
          <TakeControl sessionId={sessionId} surface="browser" mine={mine} phone thing="browser" variant="shot" />
        ) : (
          <button
            className={`cell-act shot-control${mine ? " on" : ""}`}
            onClick={() => void holdSurface(sessionId, "browser", !mine)}
            title={mine ? "Let the agent use the browser again" : "Use the browser yourself; the agent carries on with other work"}
          >
            {mine ? "Hand back to agent" : "Take control"}
          </button>
        ))}
        {staged && canUse && !mirrorShown && (
          <button
            className={`shot-tool shot-drag ${dragMode ? "on" : ""}`}
            onClick={() => setDragMode((v) => !v)}
            aria-pressed={dragMode}
            aria-label="Drag on the page"
            title={dragMode
              ? "Dragging with a finger — tap to scroll again"
              : "Drag on the page — a slider, a canvas, a map"}
          >
            <IconMousePointer size={15} />
          </button>
        )}
        {staged && max && (onPhone ? (
          /* A page is 1280 wide and a phone's screen 390: the whole page is a thumbnail. One button steps through the
             sizes a thumb reads (the page's width, then 2, 3 and 4 times), and the picture scrolls under a finger. */
          <button
            className="shot-tool shot-zoom-cycle"
            onClick={() => setZoom((z) => (z >= 4 ? 1 : z < 2 ? 2 : z + 1))}
            aria-label={`${zoom === 1 ? "Whole page" : `${zoom} times`} — tap to change the size`}
            title="Change the size of the page"
          >
            {zoom === 1 ? "Fit" : `${zoom}×`}
          </button>
        ) : (
          <span className="shot-zoom">
            <button
              className="shot-tool"
              disabled={zoom <= 1}
              onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10))}
              aria-label="Smaller"
            >
              −
            </button>
            <button
              className="shot-zoom-at"
              onClick={() => setZoom(1)}
              title="Back to fit"
              aria-label={`${Math.round(zoom * 100)} percent — tap to fit`}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              className="shot-tool"
              disabled={zoom >= 4}
              onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.5) * 10) / 10))}
              aria-label="Bigger"
            >
              +
            </button>
          </span>
        ))}
        {staged && (
          <button
            className="shot-corner"
            onClick={() => {
              if (!max && !big && !onPhone) { setBigChoice(true); return; }
              setMax((m) => !m);
            }}
            aria-label={max ? "Leave full screen" : "Enlarge"}
            title={max ? "Leave full screen (Esc)" : "Enlarge"}
          >
            {max ? <IconMinimize size={15} /> : <IconMaximize size={15} />}
          </button>
        )}
      </header>}
      {toolbar && panel === "devtools" && <DevtoolsPanel sessionId={sessionId} onClose={() => setPanel(null)} />}
      {toolbar && panel && panel !== "devtools" && (
        <BrowserPanel
          kind={panel}
          data={lists}
          canUse={canUse}
          onClose={() => setPanel(null)}
          onOpen={(u) => void send("navigate", { url: u })}
          onFind={(text, backwards) => send("find", { text, backwards }).then((r) => !!r?.found)}
          onChanged={reloadLists}
          onNewTab={(u) => void send("tabs", { action: "new", url: u })}
        />
      )}
      {toolbar && !piece && tabs.length > (onPhone ? 1 : 0) && (
        <div className="shot-tabs" role="tablist" aria-label="Tabs">
          {tabs.map((tab) => (
            <div key={tab.id} className={`shot-tab${tab.active ? " on" : ""}`} role="presentation">
              <button
                role="tab"
                aria-selected={tab.active}
                className="shot-tab-main"
                disabled={!canUse}
                onClick={() => { if (!tab.active) void send("tabs", { action: "switch", id: tab.id }); }}
                title={tab.url}
              >
                {tab.title || tab.url.replace(/^https?:\/\//, "") || "New tab"}
              </button>
              {(tabs.length > 1 || tab.url !== "about:blank") && (
                <button
                  className="shot-tab-x"
                  disabled={!canUse}
                  onClick={() => void send("tabs", { action: "close", id: tab.id })}
                  aria-label={`Close ${tab.title || "tab"}`}
                >
                  <IconX size={11} />
                </button>
              )}
            </div>
          ))}
          <button
            className="shot-tool shot-tab-new"
            disabled={!canUse}
            onClick={() => void send("tabs", { action: "new" })}
            aria-label="New tab"
            title="New tab"
          >
            <IconPlus size={14} />
          </button>
        </div>
      )}

      {waiting && (
        <div className="shot-stage is-waiting">
          <span className="watch-dot" aria-hidden="true" />
          <span>{latest ?? "Starting the browser…"}</span>
        </div>
      )}

      {staged && (
        <div
          ref={stageRef}
          className={`shot-stage ${big ? "is-big" : ""} ${watching ? "is-watching" : ""} ${
            canUse ? "is-usable" : ""} ${canUse && (dragScrollsPage || dragMode) ? "is-dragging-page" : ""} ${
            driving && watching ? "is-locked" : ""} ${zoom > 1 ? "is-zoomed" : ""}`}
          style={zoom > 1 ? ({ "--zoom": zoom } as CSSProperties) : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={(e) => {
            fingerUp(e);
            const p = pointer.current;
            pointer.current = null;
            if (p?.started) void send("drag", { phase: "end", x: p.from.x, y: p.from.y });
          }}
          onContextMenu={(e) => {
            if (!canUse) return;
            e.preventDefault();
            click(e.clientX, e.clientY, "right", false);
          }}
        >
          {stageSrc && !mirrorShown && (
          <Frame
            onShown={onFrameShown}
            src={stageSrc}
            alt={watching ? "the page, live" : source === "browser" ? "page the agent saw" : "desktop the agent saw"}
          >
            {overlays}
          </Frame>
          )}
          {mirrorMounted && (
            <MirrorView
              sessionId={sessionId}
              local={mirrorLocal}
              usable={canUse}
              driving={driving && watching}
              readout={readout}
              hidden={!mirrorShown}
              send={send}
              onReady={onMirrorReady}
              onUnhealthy={onMirrorUnhealthy}
              onTap={tapAt}
              onMenu={piece ? openMenuAt : undefined}
            >
              {mirrorShown && overlays}
            </MirrorView>
          )}

          {picker && (
            /* The page's dropdown, listed here: the popup the browser draws
               for a <select> is outside the page and never appears on the
               picture, so a tap on one used to look like a tap on nothing. */
            <>
              <div
                className="shot-picker-scrim"
                onPointerDown={(e) => { e.stopPropagation(); setPicker(null); }}
              />
              <div
                className="shot-picker"
                role="listbox"
                aria-label="Choose from the page's dropdown"
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  left: `${Math.min(58, (picker.x / feedSize.current.w) * 100)}%`,
                  top: `${Math.min(52, (picker.y / feedSize.current.h) * 100)}%`,
                }}
              >
                <div className="shot-picker-head">the page's dropdown</div>
                <div className="shot-picker-list">
                  {picker.options.map((o) => (
                    <button
                      key={o.index}
                      className={`shot-picker-opt ${o.selected ? "on" : ""}`}
                      disabled={o.disabled}
                      onClick={() => {
                        const { x, y } = picker;
                        setPicker(null);
                        void send("choose", { x, y, index: o.index });
                      }}
                    >
                      {o.label || <em>blank</em>}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {nudge && (
            /* A layer to centre in, so the pill's own entrance animation
               cannot move it off centre. */
            <div className="shot-nudge-layer">
              <div className="shot-nudge" role="status" onPointerUp={(e) => e.stopPropagation()}>
                <span>{nudge.text}</span>
                {nudge.ask && (
                  <button className="shot-nudge-stop" onClick={() => { setNudge(null); void holdSurface(sessionId, "browser", true); }}>
                    <IconHand size={12} /> Take control
                  </button>
                )}
                {nudge.ask && onStop && (
                  <button className="shot-nudge-stop" onClick={() => { setNudge(null); onStop(); }}>
                    <IconStop size={12} /> Stop it
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Where keys go. Invisible and under the tap, so the keyboard a
              phone raises for it appears exactly as if the page's own field
              had been tapped. */}
          <textarea
            ref={sinkRef}
            className="kbd-sink"
            aria-label="Type into the page"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            defaultValue={SENTINEL}
            onKeyDown={onSinkKeyDown}
            onInput={onSinkInput}
            onPaste={onSinkPaste}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            tabIndex={canUse ? 0 : -1}
          />
        </div>
      )}

      {/* The same words, under the picture, for a phone: over it, the pill
          hid the part of the page the agent was about to act on. The height
          is held while the page is live, so a line coming and going does not
          move the picture. */}
      {staged && watching && !piece && (
        <div className={`shot-caption-bar${canUse && typing ? " is-typing" : ""}`} aria-live="polite">
          {canUse && typing ? "typing into the page" : driving && latest ? latest : "\u00a0"}
        </div>
      )}

      {logCount > 0 && !max && (
        <div
          ref={logRef}
          className="shot-log"
          aria-label="What the agent said while working here"
          onScroll={(e) => {
            const el = e.currentTarget;
            logFollows.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
        >
          {children}
        </div>
      )}

      {actions.length > 0 && !max && !piece && (
        <div className="shot-acts">
          <button
            className={`shot-acts-toggle ${showActions ? "on" : ""}`}
            onClick={() => setShowActions((v) => !v)}
            aria-expanded={showActions}
          >
            <IconChevron size={11} />
            {actions.length} action{actions.length === 1 ? "" : "s"}
          </button>
          {showActions && (
            <ol className="shot-acts-list">
              {actions.map((a, i) => <li key={i}>{a}</li>)}
            </ol>
          )}
        </div>
      )}

      {pieceMenu && (() => {
        const { icons, items } = buildMenu();
        const host = menuHost();
        const m = <BoardMenu x={pieceMenu.x} y={pieceMenu.y} label="Web" icons={icons} items={items} pins="web"
          onClose={() => setPieceMenu(null)}
          ask={(text) => { setPieceMenu(null); askAutora(text); }} />;
        return host && host !== sectionRef.current ? createPortal(m, host) : m;
      })()}
    </section>
  );
}

/** A live frame's src, remembering when the server sent it, so the picture knows which scrolls it shows. The last few. */
function feedSrc(feed: { mime: string; data: string; ts: number }, times: Map<string, number>): string {
  const src = `data:${feed.mime};base64,${feed.data}`;
  if (!times.has(src)) {
    times.set(src, feed.ts);
    if (times.size > 8) times.delete(times.keys().next().value as string);
  }
  return src;
}
