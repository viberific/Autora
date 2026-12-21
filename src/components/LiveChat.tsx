import { useCallback, useEffect, useRef, useState } from "react";
import {
  afterName, chooseTalk, fetchSpeechStatus, FINISHED_PAUSE_MS, isEcho, meaningful, turnPause, useDictation,
  withoutName,
} from "../lib/voice";
import { useStreamDictation } from "../lib/streamDictation";
import { useLiveView } from "../lib/liveview";
import { LiveBar, liveLine, liveMoment } from "./LiveBar";

/** Single stray syllables are usually the room, not a request. */
const MIN_CHARS = 2;


/** Said the name and then nothing: how long the microphone waits before it
    gives the bar back. Long enough to think of the sentence, short enough that
    an open microphone is never a mystery. */
const NAME_ONLY_IDLE_MS = 6000;
/** How long to wait, after live mode opens, before believing the microphone
    did not open. Long enough to cover the engine warming up, short enough that
    a person who has said the name twice is told what is wrong. */
const MIC_CHECK_MS = 2500;

/**
 * Live voice, in place of the composer.
 *
 * The screen above does not change: the same thread, the same stage, the same
 * steps scrolling past. Only the strip you would normally type into becomes the
 * conversation -- which is the whole point, because the reason to talk to this
 * thing is to watch it work while your hands are somewhere else.
 *
 * It is a conversation. The microphone opens with talk mode and stays open
 * for as long as it lasts, and whatever the person says to it is a request:
 * no name first, the way you would not start every sentence to a person with
 * theirs. What it hears while Autora is talking is the hard part -- the person
 * cutting in, or Autora's own answer coming back through the speaker. The
 * browser's echo cancelling takes most of the second; what is left is told
 * apart by its words (`isEcho` in lib/voice), and anything else stops the
 * answer mid-sentence and the words are the person's. The name still works
 * the whole time, and always cuts in.
 *
 * Settings -> Voice can make it wait for the name instead ("only answer when
 * I say Autora"), for a room with other people or a TV in it: then only the
 * name at the start of what was heard is a request, and everything else is
 * dropped where it stands.
 *
 * What follows the name in the same breath -- "Autora, what's the weather" --
 * is the request, and so is whatever you say next if you said the name alone.
 * It goes out on a pause, the wait tuned in lib/voice: a sentence that trails
 * off mid-thought waits longer than one that has finished. The microphone is
 * never closed to send, which is what makes talking over an answer work.
 *
 * The other thing here is the camera, behind the button at the top of the bar.
 * On, it is two things -- a small live picture in the bar for the person, and a
 * stream at about a frame a second for the agent, so "look at this" arrives
 * with the thing being shown. Both are switched off together the moment talk
 * mode ends. Whether talk mode opens with it on is remembered, and Settings
 * carries the same switch for setting it without coming in here.
 */
export function LiveChat({
  onUtterance,
  onSettle,
  onInterrupt,
  sessionId,
  heardBack,
  agentSpeaking,
  agentWorking,
  speechLevel = 0,
  disabled,
  onClose,
}: {
  /** Send what was said. With `provisional`, the person may still be talking:
      the work starts now and is held until onSettle says whether they finished. */
  onUtterance: (text: string, provisional?: string) => Promise<void> | void;
  /** The person finished saying what a provisional send answers (go), or carried on talking (not go). */
  onSettle?: (id: string, go: boolean) => void;
  /* `onExit` was here, for the End button at the end of the bar. That button
     is gone (see the note in the bar's markup) and live mode ends by closing
     the chat or pressing v, which is what App.tsx already does. It may still
     pass onExit and it is simply ignored. */
  /** Stop the agent talking, for barge-in. */
  onInterrupt?: () => void;
  /* `onStop` used to be here, for the Stop badge in the bar. The badge is
     gone (see the note in the bar's markup), so the bar no longer asks for
     it; App.tsx may still pass it and it is simply ignored. */
  /** The conversation this is happening in: where the frames go. */
  sessionId: string | null;
  /** What Autora is saying, or has just said, so its own voice coming back
      through the microphone is not taken for the person cutting in. */
  heardBack?: () => string;
  agentSpeaking: boolean;
  agentWorking?: boolean;
  /** How loud the console's own voice is right now, 0..1, so the mark can move
      with it rather than only with the fact that it is talking. */
  speechLevel?: number;
  /* `agentDoing` was here, to say what the agent was on while it worked. The
     bar has one line now and it is the instruction to say the name: the thread
     above already says what is being done, and a second copy of it on the strip
     competed with the one thing the strip is for. */
  disabled?: boolean;
  /** Back to typing: the X at the end of the bar. */
  onClose?: () => void;
}) {
  /** Phrases the engine has committed to. */
  const pending = useRef("");
  /** The phrase still forming, which may never be committed to at all. */
  const live = useRef("");
  const graceTimer = useRef(0);
  const utteranceRef = useRef(onUtterance);
  utteranceRef.current = onUtterance;
  const settleRef = useRef(onSettle);
  settleRef.current = onSettle;
  /** What has gone ahead early (see `arm`), and the send itself,
      so the word that settles it never overtakes the message it settles. */
  const held = useRef<{ id: string; text: string; sent: Promise<void> } | null>(null);
  /** Whether anything has gone ahead early, for the bar to show it being worked on. */
  const [early, setEarly] = useState(false);
  /** Settle what went ahead early: they finished (go), or carried on. */
  const settleHeld = useCallback((go: boolean) => {
    const was = held.current;
    if (!was) return;
    held.current = null;
    setEarly(false);
    void was.sent.then(() => settleRef.current?.(was.id, go), () => undefined);
  }, []);

  /** Set once the hook below exists; sending unsettled words is only half the
      job without it -- see `accept` in lib/voice. */
  const acceptRef = useRef<() => void>(() => {});
  /** What will go out when you pause, shown so you can see it forming. */
  const [heard, setHeard] = useState("");
  /** How long the pause now running waits before it sends, for the line under
      the words; the key restarts it each time the person carries on. */
  const [sending, setSending] = useState({ ms: 0, key: 0 });
  /** Woken: the name was heard, and the microphone is the person's until what
      they said has gone out. */
  const [awake, setAwake] = useState(false);
  /** The microphone was asked for and did not open. See MIC_CHECK_MS. */
  const [stalled, setStalled] = useState(false);
  /** The same, for the engine's callbacks, which close over older renders. */
  const awakeRef = useRef(false);
  awakeRef.current = awake;
  /** See NAME_ONLY_IDLE_MS. */
  const wokeTimer = useRef(0);
  /** Whether a request has to start with the name (Settings -> Voice). Off:
      talk mode is a conversation. */
  const [needName, setNeedName] = useState(false);
  const needNameRef = useRef(false);
  needNameRef.current = needName;
  const heardBackRef = useRef(heardBack);
  heardBackRef.current = heardBack;
  /** The words in flight when this turn began were taken from an unsettled
      phrase that the listening service will send again, whole and with any
      name still on the front: the next one it settles replaces them rather
      than adding to them. */
  const inFlight = useRef(false);

  /** Live view: the camera, and the frames the agent is shown. Switched here
      and remembered between devices -- Settings carries the same switch, for
      setting it before talk mode rather than during it. */
  const [view, setView] = useState(false);

  const camera = useLiveView(sessionId, view);

  /* Whether talk mode opens with the camera on. */
  useEffect(() => {
    let alive = true;
    void fetchSpeechStatus().then((status) => {
      if (!alive || !status) return;
      setView(status.liveView === true);
      setNeedName(status.liveNeedsName === true);
      /* One microphone, one cue, for as long as talk mode lasts -- when the
         console has a listening service to send the audio to. */
      setStreaming(status.dictation?.available === true);
    });
    return () => { alive = false; };
  }, []);

  /** Send what we have. */
  const flush = useCallback(() => {
    window.clearTimeout(graceTimer.current);
    window.clearTimeout(wokeTimer.current);
    const text = `${pending.current} ${live.current}`.trim();
    pending.current = "";
    live.current = "";
    inFlight.current = false;
    setHeard("");
    // These words are spent. Without this the engine's eventual final still
    // carries the ones just sent, and they go out again.
    acceptRef.current();
    /* The microphone stays open and goes straight back to listening for the
       name: there is nothing to close and nothing to reopen. */
    setAwake(false);
    awakeRef.current = false;
    /* "Autora, what's the weather" is a question about the weather; a bare
       "Autora" is not a question at all, it is somebody taking the microphone,
       which they already have. */
    const said = withoutName(text);
    /* Already on its way, word for word: the person has finished, so it goes
       ahead -- its answer is usually written by now, and is spoken at once. */
    if (held.current && said !== null && said === held.current.text) {
      settleHeld(true);
      return;
    }
    /* Anything else that went ahead is out of date: a newer message withdraws
       it on the server anyway, and saying so stops it paying for itself. */
    settleHeld(false);
    if (said !== null && said.length >= MIN_CHARS) {
      void utteranceRef.current(said);
    }
  }, [settleHeld]);

  /** It goes out on a pause, not on a press: the wait is tuned in lib/voice,
      where a sentence that trails off mid-thought waits longer than one that
      has finished. */
  const arm = useCallback((settled: boolean) => {
    window.clearTimeout(graceTimer.current);
    const text = `${pending.current} ${live.current}`.trim();
    if (text.length < MIN_CHARS) return;
    const wait = turnPause(text, settled);
    graceTimer.current = window.setTimeout(flush, wait);
    /* A sentence the engine heard finish (settled, ending in a full stop or a
       question mark): send it now rather than after the pause, so the model is
       already working while the pause runs out. Held on the server until flush
       says the person finished; withdrawn if they carry on. Only a finished
       sentence: each one withdrawn still costs the model call it started, and
       a phrase that stops without one is usually a breath mid-thought. */
    if (settled && wait === FINISHED_PAUSE_MS && settleRef.current) {
      const said = withoutName(text);
      if (said !== null && said.length >= MIN_CHARS && meaningful(said) && said !== held.current?.text) {
        settleHeld(false);
        const id = `say-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        const sent = Promise.resolve(utteranceRef.current(said, id)).catch(() => undefined);
        held.current = { id, text: said, sent };
        setEarly(true);
      }
    }
    /* The bar draws the wait as a line running down under the words. */
    setSending((was) => ({ ms: wait, key: was.key + 1 }));
  }, [flush, settleHeld]);

  /** The name was heard: stop the answer, and take what followed it. */
  const wakeUp = useCallback((tail: string, settled: boolean) => {
    awakeRef.current = true;
    setAwake(true);
    // First, before anything else: the microphone is the person's now.
    onInterrupt?.();
    /* Woken by a phrase still forming on the listening service: it keeps
       sending that phrase whole, so it is the words in flight rather than
       words kept. The browser's recogniser is told below that they are spent
       and sends only what is new. */
    inFlight.current = !settled && streamingRef.current;
    pending.current = inFlight.current ? "" : tail;
    live.current = inFlight.current ? tail : "";
    setHeard(tail);
    /* Everything heard up to here is spent, so the engine's eventual final --
       which still carries the name -- does not hand it over twice. */
    acceptRef.current();
    arm(settled);
    /* Named and then nothing: the microphone does not stay open on a hope. This
       is the one way out of being awake, and it is the same flush that sends. */
    window.clearTimeout(wokeTimer.current);
    wokeTimer.current = window.setTimeout(() => {
      if (!pending.current && !live.current) flush();
    }, NAME_ONLY_IDLE_MS);
  }, [arm, onInterrupt, flush]);

  /** Whether something heard while nobody has the floor is the person talking
      to Autora, rather than the room or Autora itself. The name always is. */
  const forAutora = useCallback((text: string, settled: boolean): boolean => {
    if (needNameRef.current) return false;
    if (text.trim().length < MIN_CHARS || !meaningful(text)) return false;
    const echo = heardBackRef.current?.() ?? "";
    if (!echo) return true;
    /* Autora is talking, or has just stopped. One unsettled word is too little
       to tell a person from the speaker by. */
    if (!settled && text.trim().split(/\s+/).length < 2) return false;
    return !isEcho(text, echo);
  }, []);

  const onPhrase = useCallback((phrase: string) => {
    /* Nobody has the floor, so what the engine heard is the person, the room,
       or Autora's own answer coming back through the microphone. The name is
       always a request; without it, it is one when it is the person talking. */
    if (!awakeRef.current) {
      const tail = afterName(phrase);
      if (tail !== null) { wakeUp(tail, true); return; }
      if (forAutora(phrase, true)) wakeUp(phrase.trim(), true);
      return;
    }
    // Talking again, so the wait for a word that never came is off.
    window.clearTimeout(wokeTimer.current);
    /* And what went ahead early is no longer the whole of it. */
    if (meaningful(phrase)) settleHeld(false);
    /* The settled version of the words that were in flight: it replaces them,
       name and all. */
    const said = inFlight.current ? (afterName(phrase) ?? phrase) : phrase;
    inFlight.current = false;
    pending.current = `${pending.current} ${said}`.trim();
    // Settled, so it is no longer in flight -- keeping both would say it twice.
    live.current = "";
    setHeard(pending.current);
    arm(true);
  }, [arm, wakeUp, forAutora, settleHeld]);

  /* Which way the microphone is opened is decided once, at the top of talk
     mode, from what the console says it has. With a listening service the
     microphone opens once and stays open for the whole conversation; without
     one, the browser's own recogniser, which re-arms -- and beeps -- on every
     phrase. The choice is made here rather than inside a hook because the
     two are different objects and only one of them may be running. */
  const [streaming, setStreaming] = useState(false);
  const streamingRef = useRef(false);
  streamingRef.current = streaming;
  const browserDictation = useDictation({ onPhrase, continuous: true });
  const streamDictation = useStreamDictation({ onPhrase });
  const dictation = streaming
    ? streamDictation
    : browserDictation;
  const { start, stop, interim, supported, listening, error } = dictation;
  acceptRef.current = dictation.accept;
  /* Whether the engine actually opened is checked rather than assumed. A
     microphone that never started looks exactly like a quiet room -- the bar
     says the same words either way -- and a phone will refuse one without
     saying why. Tap-to-open then starts a fresh one, which is also the gesture
     the browser was waiting for. */
  const listeningRef = useRef(false);
  listeningRef.current = listening;
  /* Words count as opened whatever the engine says about itself: on Android
     start-up is sometimes never announced, and a bar that admitted a dead
     microphone over words that plainly arrived would be worse than the wait. */
  const heardRef = useRef("");
  heardRef.current = heard;
  useEffect(() => {
    if (!supported || disabled) return;
    let timer = 0;
    const look = () => {
      if (listeningRef.current || heardRef.current) { setStalled(false); return; }
      setStalled(true);
      timer = window.setTimeout(look, MIC_CHECK_MS);
    };
    timer = window.setTimeout(look, MIC_CHECK_MS);
    return () => window.clearTimeout(timer);
  }, [supported, disabled]);

  /* Stop then start: the hook ignores a start while one is already wanted, and
     a tap has to mean "open a new one" rather than "keep trying". */
  const openAgain = useCallback(() => {
    setStalled(false);
    stop();
    start();
  }, [start, stop]);


  /* The microphone opens with talk mode and closes with it -- nothing else in
     here starts or stops it. It used to follow the mark, held or tapped, and
     that is gone: the name is what decides whether what is heard is a request,
     so there is nothing left for a press to mean. */
  useEffect(() => {
    if (!supported || disabled) return;
    start();
    return () => stop();
  }, [supported, disabled, start, stop]);

  // Show the words forming as interim results stream in. What is heard before
  // the name is not shown and not kept: captioning the room, or Autora's own
  // answer, as if it were the person speaking is worse than silence.
  useEffect(() => {
    if (!interim) return;
    if (!awakeRef.current) {
      /* The name is worth acting on at once -- and on a phone it is often the
         one word the engine never settles on. Without the name, the person
         talking is too: that is what stops an answer the moment they cut in. */
      const tail = afterName(interim);
      if (tail !== null) wakeUp(tail, false);
      else if (forAutora(interim, false)) wakeUp(interim.trim(), false);
      return;
    }
    live.current = inFlight.current ? (afterName(interim) ?? interim) : interim;
    /* Carrying on: what went ahead early was half of it. */
    if (meaningful(interim)) settleHeld(false);
    setHeard(`${pending.current} ${interim}`.trim());
    arm(false);
  }, [interim, arm, wakeUp, forAutora, settleHeld]);

  useEffect(() => () => {
    window.clearTimeout(graceTimer.current);
    window.clearTimeout(wokeTimer.current);
    /* Talk mode closed in the pause after a phrase that went ahead: it was
       said, and nothing more is coming, so it stands. */
    settleHeld(true);
  }, [settleHeld]);

  /* Esc stops Autora talking, the same as a tap on the mark. Only while it
     talks: at any other moment Esc is left to whatever else wants it. */
  const speakingRef = useRef(agentSpeaking);
  speakingRef.current = agentSpeaking;
  const interruptRef = useRef(onInterrupt);
  interruptRef.current = onInterrupt;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !speakingRef.current || !interruptRef.current) return;
      e.preventDefault();
      interruptRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const trouble = error || camera.error;
  const moment = liveMoment({
    trouble, stalled, listening, heard, awake,
    agentSpeaking, agentWorking: Boolean(agentWorking),
  });
  const line = liveLine(moment, { heard, trouble, needName, awake });
  /* Who has the floor, which is the mark's shape. The microphone wins while it
     is carrying words: interrupting is speaking, and the mark has to change
     hands the moment it does. */
  const voice: "you" | "agent" | null = heard ? "you" : agentSpeaking ? "agent" : null;
  const level = voice === "you" ? dictation.level : voice === "agent" ? speechLevel : 0;

  /* The strip you would type into becomes the live bar: the mark, whose turn
     it is, the words as they form, and the way back out -- and with live view
     on, the picture the agent is being shown, running the whole width of it.
     How it looks is LiveBar's; what it knows is here. */
  return (
    <LiveBar
      moment={moment}
      line={line}
      awake={awake}
      level={level}
      voice={voice}
      view={view}
      mirror={camera.facing === "user"}
      sendMs={sending.ms}
      sendKey={sending.key}
      early={early}
      attachCamera={camera.attach}
      onFlip={camera.flip}
      onCamera={() => {
        const next = !view;
        setView(next);
        // Remembered, so the next conversation opens the way this one ended.
        void chooseTalk({ liveView: next });
      }}
      onClose={onClose}
      onStop={onInterrupt}
      onRetry={openAgain}
    />
  );
}
