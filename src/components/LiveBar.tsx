import type { CSSProperties, Ref } from "react";
import { AutoraMark, type MarkState } from "./AutoraMark";
import { IconCamera, IconX } from "./Icons";
import { LiveWave, type WaveMode } from "./LiveWave";

/**
 * What the live bar shows, from what LiveChat knows. Kept apart from the
 * microphone and the timers so every state can be drawn, tested and pictured
 * without a microphone (tests/livebar.test.ts, the live-states pictures in
 * tests/screenshots.ts).
 *
 * One moment at a time, and each one looks different: whose turn it is is the
 * whole of what the bar is for.
 *
 *   starting   the microphone was asked for and has not answered yet
 *   listening  nobody has the floor: talk (or say the name, where it is needed)
 *   hearing    the person is talking; the words form, and a line under them
 *              runs down to when they go
 *   thinking   it went, and Autora is working on it
 *   speaking   Autora is answering; talking cuts in, and so does a tap on the mark
 *   stalled    the microphone never opened: the line is the button to try again
 *   trouble    something failed, said in its own words
 */
export type LiveMoment = "starting" | "listening" | "hearing" | "thinking" | "speaking" | "stalled" | "trouble";

/** What the bar carries while the microphone is open for its name alone. */
export const WAKE_LINE = "Say 'Autora' to add to the conversation…";

export function liveMoment(s: {
  trouble: string | null;
  stalled: boolean;
  /** The microphone is open. */
  listening: boolean;
  /** The person's words, as they form. */
  heard: string;
  /** The person has the floor (woken), whether or not words have come yet. */
  awake: boolean;
  agentSpeaking: boolean;
  agentWorking: boolean;
}): LiveMoment {
  if (s.trouble) return "trouble";
  /* The person talking wins over everything Autora is doing: interrupting is
     speaking, and the bar has to change hands the moment it happens. */
  if (s.heard) return "hearing";
  if (s.stalled) return "stalled";
  /* Woken and waiting for the first word. "Starting" only here: the browser's
     recogniser closes and reopens between phrases, and a bar that said
     "starting" every time it did would flicker for no reason. */
  if (s.awake) return s.listening ? "listening" : "starting";
  if (s.agentSpeaking) return "speaking";
  if (s.agentWorking) return "thinking";
  return "listening";
}

/** The small word above the line: whose turn it is. */
export const MOMENT_LABEL: Record<LiveMoment, string> = {
  starting: "Starting",
  listening: "Listening",
  hearing: "You",
  thinking: "Thinking",
  speaking: "Speaking",
  stalled: "Microphone",
  trouble: "Problem",
};

/** The line itself: the person's words while they talk, otherwise what this
    moment is and the one thing worth doing in it. */
export function liveLine(moment: LiveMoment, s: { heard: string; trouble: string | null; needName: boolean; awake: boolean }): string {
  switch (moment) {
    case "trouble": return s.trouble ?? "Something went wrong.";
    case "stalled": return "The microphone didn't open. Tap to try again.";
    case "hearing": return s.heard;
    case "starting": return "Starting the microphone…";
    case "thinking": return "Working on it…";
    case "speaking":
      return s.needName
        ? "Say 'Autora' to cut in, or tap the mark to stop."
        : "Talk to cut in, or tap the mark to stop.";
    case "listening":
      if (s.awake) return "Go ahead…";
      return s.needName ? WAKE_LINE : "Just talk.";
  }
}

/** How the wave along the bar's foot moves in each moment (LiveWave). */
export function waveFor(moment: LiveMoment): WaveMode {
  if (moment === "hearing" || moment === "speaking") return "voice";
  if (moment === "thinking") return "thinking";
  if (moment === "listening") return "idle";
  return "flat";
}

/** Which way the mark moves in each moment. */
function markFor(moment: LiveMoment, awake: boolean): MarkState {
  if (moment === "thinking") return "thinking";
  if (moment === "hearing" || moment === "speaking" || awake) return "working";
  return "live";
}

export function LiveBar({
  moment,
  line,
  awake = false,
  level = 0,
  voice = null,
  view = false,
  mirror = false,
  sendMs = 0,
  sendKey = 0,
  early = false,
  attachCamera,
  onFlip,
  onCamera,
  onClose,
  onStop,
  onRetry,
}: {
  moment: LiveMoment;
  line: string;
  /** The person has the floor: the mark comes forward. */
  awake?: boolean;
  /** How loud whoever has the floor is, 0..1, for the mark to move with. */
  level?: number;
  /** Who has the floor, which is the mark's shape. */
  voice?: "you" | "agent" | null;
  /** The camera is on: the picture is the bar. */
  view?: boolean;
  mirror?: boolean;
  /** While the person talks: how long a pause now would wait before sending,
      and a number that changes each time the wait starts again. Zero hides it. */
  sendMs?: number;
  sendKey?: number;
  /** What the person is saying has already gone ahead (the early start): the
      bar shows it being worked on under their voice. */
  early?: boolean;
  attachCamera?: Ref<HTMLVideoElement>;
  onFlip?: () => void;
  onCamera?: () => void;
  onClose?: () => void;
  /** Stop Autora talking: the mark is a button while it speaks. */
  onStop?: () => void;
  /** Try the microphone again, from the stalled line. */
  onRetry?: () => void;
}) {
  const label = MOMENT_LABEL[moment];
  const stoppable = moment === "speaking" && Boolean(onStop);
  const blocked = moment === "stalled" || moment === "trouble";
  const mark = (
    <>
      {/* Rings that leave the mark while someone talks, and a turning arc
          while it thinks: the mark is where the eye goes, so the moment is
          said there first. */}
      <span className="live-bar-ring" aria-hidden="true" />
      <span className="live-bar-ring is-late" aria-hidden="true" />
      <span className="mob-live-glow" aria-hidden="true" />
      {/* 54 was 46: at 46 the triangle inside the 60px disc was about 27px
          across and read as a detail of the disc rather than as the mark. */}
      <AutoraMark state={markFor(moment, awake)} voice={voice} size={54} />
    </>
  );
  const orbClass = `mob-live-btn live-bar-orb is-${moment === "listening" && !awake ? "live" : "working"}${awake ? " is-awake" : ""}`;
  const orbStyle = { "--level": level.toFixed(3) } as CSSProperties;

  return (
    <div
      className={`live-bar${view ? " has-view" : ""}${early && moment === "hearing" ? " is-early" : ""}`}
      data-state={moment}
      role="group"
      aria-label="Live voice chat"
    >
      {!view && <LiveWave mode={waveFor(moment)} level={level} early={early && moment === "hearing"} />}
      {/* A lamp, except while Autora speaks: then it is the way to make it
          stop, the one control the moment needs and the place the eye already
          is. */}
      {stoppable ? (
        <button
          type="button"
          className={`${orbClass} is-stop`}
          style={orbStyle}
          onClick={onStop}
          title="Stop talking (Esc)"
          aria-label="Stop Autora talking"
        >
          {mark}
        </button>
      ) : (
        <span className={orbClass} style={orbStyle} aria-hidden="true">{mark}</span>
      )}
      {view && (
        /* The person's own half of live view: what the camera has, filling the
           bar, drawn here and sent nowhere. Tap it to turn the camera around. */
        <button
          type="button"
          className={`live-bar-peek ${mirror ? "is-mirror" : ""}`}
          onClick={onFlip}
          title="Turn the camera around"
          aria-label="Turn the camera around"
        >
          <video ref={attachCamera} muted playsInline />
        </button>
      )}
      {view && <span className="live-bar-scrim" aria-hidden="true" />}
      <div className="live-bar-text">
        <span className="live-bar-moment" aria-hidden="true">
          <span className="live-bar-dot" />
          {label}
        </span>
        {moment === "stalled" && onRetry ? (
          /* The line is the button for the one thing that helps: the person
             is the only one who can open the microphone. */
          <button type="button" className="live-bar-status is-trouble is-tap" onClick={onRetry}>
            {line}
          </button>
        ) : (
          <span key={moment} className={`live-bar-status${moment === "hearing" ? " is-heard" : ""}${blocked ? " is-trouble" : ""}`}>
            {line}
          </span>
        )}
        {/* Under the words: how long until they go. It runs down and starts
            again every time they carry on, so a pause is something you can
            see, not a guess. */}
        {moment === "hearing" && sendMs > 0 && (
          <span
            key={sendKey}
            className="live-bar-send"
            style={{ "--send-ms": `${Math.round(sendMs)}ms` } as CSSProperties}
            aria-hidden="true"
          />
        )}
      </div>
      {/* For a screen reader: the moment, said once as it changes, not the
          words forming (the person said those) and not the line re-read on
          every syllable. */}
      <span className="sr-only" role="status" aria-live="polite">
        {blocked ? line : moment === "hearing" ? "" : `${label}. ${moment === "listening" ? line : ""}`.trim()}
      </span>
      {onCamera && (
        <button
          type="button"
          className={`btn live-bar-cam${view ? " is-on" : ""}`}
          onClick={onCamera}
          title={view ? "Turn the camera off" : "Show the camera what is in front of you"}
          aria-label={view ? "Turn the camera off" : "Turn the camera on"}
          aria-pressed={view}
        >
          <IconCamera size={15} />
        </button>
      )}
      {onClose && (
        <button
          type="button"
          className="btn live-bar-exit"
          onClick={onClose}
          title="Back to typing"
          aria-label="Leave live voice and go back to typing"
        >
          <IconX size={15} />
        </button>
      )}
    </div>
  );
}
