import { useCallback, useEffect, useRef, useState } from "react";
import { chime } from "./chrome";
import { flySpark, visible } from "./presence";
import { Kind, type AutoraEvent } from "./types";

/**
 * The agent's presence reacting to what happens: a turn that fails makes it shiver (`failing`, which also turns the tab
 * red), something learned sends a spark to the Mind and lights it (`learned`, `bloom`, `mindGlow`), typing makes it lean
 * in (`attention`, from `noticeTyping`), coming back after a minute away is greeted (`welcome`), and a question waiting
 * while the tab is hidden chimes. Only fresh events count, so opening an old chat is not a replay. Moved out of App
 * (docs/REVIEW-2026-12.md R16).
 */
export function usePresenceMoments(events: readonly AutoraEvent[], page: string, pending: number, sessionId: string | null) {
  /** A turn just failed: the presence shivers and the tab turns red briefly. */
  const [failing, setFailing] = useState(false);
  /** The newest event the presence has already reacted to, so a reload or a
      session switch does not replay old moments. */
  const noticed = useRef(0);
  useEffect(() => { noticed.current = 0; }, [sessionId]);
  const [attention, setAttention] = useState(0);
  const [welcome, setWelcome] = useState(0);
  const [learned, setLearned] = useState(0);
  const [bloom, setBloom] = useState(0);
  /* True only while the Mind is actually being lit up. The count in `bloom`
     stays where it is, so it can key the element; this flag is what the class
     reads, because a count that never goes back to zero keeps the animation
     class on the item for ever -- and a phone's drawer mounts the rail afresh
     every time it opens, which played that ending all over again. */
  const [mindGlow, setMindGlow] = useState(false);

  // Moments in the log, as they arrive: a failure, something learned. Only
  // fresh events count, so opening an old session is not a replay.
  useEffect(() => {
    const now = Date.now() / 1000;
    let newest = noticed.current;
    const timers: number[] = [];
    const calls = new Map<string, string>();
    for (const e of events) {
      if (e.kind === Kind.ToolCall && e.span) calls.set(e.span, String(e.payload.name ?? ""));
      if (e.seq <= noticed.current) continue;
      newest = Math.max(newest, e.seq);
      if (now - e.ts > 10) continue;
      if (e.kind === Kind.Error) {
        setFailing(true);
        timers.push(window.setTimeout(() => setFailing(false), 1600));
      }
      // A new MCP server connected: a new capability, carried to Integrations.
      if (e.kind === Kind.ToolResult && e.payload.ok !== false && e.span
          && calls.get(e.span) === "mcp_offer" && /new tool/.test(String(e.payload.preview ?? ""))) {
        timers.push(window.setTimeout(() => {
          flySpark(
            visible(".ask.is-settled.is-answered", ".composer-send"),
            visible(".rail-slot [data-page=\"mcp\"]", ".menu-btn"),
            undefined,
            "glow",
          );
        }, 200));
      }
      if (e.kind === Kind.MemoryLearned) {
        const count = (Array.isArray(e.payload.items) ? e.payload.items.length : 0);
        if (!count) continue;
        // After the card has painted, so the spark leaves from it.
        timers.push(window.setTimeout(() => {
          flySpark(
            visible(".learned"),
            visible(".rail-slot [data-page=\"mind\"]", ".menu-btn"),
            () => {
              setLearned((n) => n + count);
              setBloom((b) => b + 1);
              setMindGlow(true);
              timers.push(window.setTimeout(() => setMindGlow(false), 1400));
            },
            "glow",
          );
        }, 350));
      }
    }
    noticed.current = newest;
    // Deliberately not cleared on the next run: a later batch of events must
    // not cut short a shiver or a spark that is already under way.
    void timers;
  }, [events]);

  useEffect(() => { if (page === "mind") setLearned(0); }, [page]);

  // Leaning in while you type: brighter the faster you go, settling back a
  // moment after you stop.
  const strokes = useRef<number[]>([]);
  const settleTimer = useRef<number | null>(null);
  const noticeTyping = useCallback(() => {
    const t = performance.now();
    strokes.current = strokes.current.filter((k) => t - k < 1500);
    strokes.current.push(t);
    setAttention(Math.min(1, 0.25 + strokes.current.length / 12));
    if (settleTimer.current) window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => setAttention(0), 1100);
  }, []);

  // Coming back after a while is greeted with a bloom, and nothing ambient
  // keeps animating in a tab nobody is looking at.
  useEffect(() => {
    let awayAt = 0;
    const onVisibility = () => {
      document.documentElement.classList.toggle("is-away", document.hidden);
      if (document.hidden) { awayAt = Date.now(); return; }
      if (awayAt && Date.now() - awayAt > 60_000) setWelcome((n) => n + 1);
      awayAt = 0;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const hadPending = useRef(0);
  useEffect(() => {
    if (pending > hadPending.current && document.hidden) chime();
    hadPending.current = pending;
  }, [pending]);

  const stopAttending = useCallback(() => setAttention(0), []);
  return { failing, attention, welcome, learned, bloom, mindGlow, noticeTyping, stopAttending };
}
