/**
 * A live video frame, straight off the browser.
 *
 * Not an event: it carries no seq, is never replayed, and is gone the moment
 * the next one arrives. The log is the record of what happened; this is what
 * is happening, which is a different thing and is kept on a different channel
 * for that reason.
 */
export type LiveFrame = {
  source: "browser" | "desktop" | "preview";
  /** The window's size, sent with app-preview frames (it changes by device). */
  w?: number;
  h?: number;
  /** base64, no data: prefix -- the mime is alongside. */
  data: string;
  mime: string;
  ts: number;
};

/** What the session's browser is doing, if it has one. */
export type BrowserState = {
  available: boolean;
  open: boolean;
  url: string | null;
  title: string | null;
  detail: string | null;
  fps: number;
  viewport: { width: number; height: number };
  /** The page's typeable fields, [x, y, w, h] in page pixels. */
  fields?: Array<[number, number, number, number]>;
  /** The tabs open in the session's browser. */
  tabs?: Array<{ id: number; url: string; title: string; active: boolean }>;
};

export type AutoraEvent = {
  seq: number;
  ts: number;
  kind: string;
  actor: string;
  span: string | null;
  payload: Record<string, any>;
  blob: string | null;
};

/**
 * The payloads of the event kinds typed so far (docs/REVIEW-2026-12.md R18), one at a time. `emitEvent` (server.ts) checks
 * a listed kind's payload against its entry, so a missing field or a wrong type fails the typecheck where the event is
 * made; `payloadOf` gives `derive()` the same shape. A kind not listed here stays `Record<string, any>` until it is added.
 * Old logs can lack a field written today: a reader still guards (`?? ""`).
 */
export interface EventPayloads {
  "turn.user": {
    text: string;
    /** What the thread shows when it differs from what the model was sent (a slash command expanded, say). */
    shown?: string;
    /** A spoken turn held until the person stops talking: turn.spoken.go names it. */
    provisional?: string;
    attachments?: unknown[];
    notebooks?: unknown[];
  };
  "turn.agent.text": {
    text: string;
    /** Said by Autora itself (a setup step, a notice), not by the model: not part of the reply the model is told about. */
    local?: boolean;
    setup?: boolean;
  };
  /** In a spoken turn, the written answer behind the line that was said: shown folded under that reply, never spoken. */
  "turn.agent.detail": { text: string };
  /* stopped: cut short (server/resume.ts tells the next turn), with the loop guard's reason when it was that. */
  "turn.agent.done": { stopped?: boolean; reason?: string; interrupted?: boolean; failed?: boolean };
  "tool.call": { name: string; args: Record<string, unknown> };
  "tool.result": { ok: boolean; preview: string; duration_ms: number; display?: { exit_code: number | null } };
  "tool.error": {
    error?: string;
    duration_ms?: number;
    /** Not a failure: the person's own work or a rule held it back (styled as held, not as an error). */
    held?: boolean;
    theirs?: boolean;
    guarded?: boolean;
    denied?: boolean;
    planning?: boolean;
    grounding?: boolean;
    repeat?: boolean;
    mode?: string;
    reason?: string;
    /** Names (never values) of the fields a refused call arrived with, and the model that wrote it. */
    received?: string[];
    model?: string;
    fault?: { kind: "harness" | "model"; reason: string; issue?: string };
  };
  "system.error": { error: string; signin?: unknown };
  "memory.write": { id: string; title: string; kind: string; action: string };
  /* A setting of the chat changed, with its new value: null is back to the default. */
  "context.note": {
    text: string;
    mode?: string;
    permissions?: string;
    effort?: string | null;
    model?: { provider: string; model: string } | null;
    learn?: boolean;
  };
}

/** What an event of kind K must carry: its EventPayloads entry when it has one, anything otherwise. */
export type PayloadFor<K extends string> = K extends keyof EventPayloads ? EventPayloads[K] : Record<string, any>;

/** A typed event's payload, for a reader that has checked its kind. */
export function payloadOf<K extends keyof EventPayloads>(e: { kind: string; payload: unknown }, _kind: K): Partial<EventPayloads[K]> {
  return (e.payload ?? {}) as Partial<EventPayloads[K]>;
}

export const Kind = {
  SessionStarted: "session.started",
  SessionEnded: "session.ended",
  UserMessage: "turn.user",
  Amend: "turn.amend",
  /** The running turn took in what the person added (every turn.amend before this one). */
  AmendRead: "turn.amend.read",
  /** A message sent during the turn, taken back by the person before the agent read it: { id }. */
  AmendWithdrawn: "turn.amend.withdrawn",
  /** A spoken turn sent while the person was still talking, taken back when they carried on: gone from the thread. */
  TurnWithdrawn: "turn.withdrawn",
  /** The person finished saying what a held spoken turn answers ({ id }, the turn.user's `provisional`): it shows now. */
  SpokenGo: "turn.spoken.go",
  AgentText: "turn.agent.text",
  /** A spoken turn's written answer, folded under the line said for it and never spoken: { text }. */
  AgentDetail: "turn.agent.detail",
  /** The Organization agent this chat now talks to, chosen with @Name; { agent: null } goes back to Autora. */
  ChatAgent: "chat.agent",
  AgentThinking: "turn.agent.thinking",
  AgentDone: "turn.agent.done",
  ToolCall: "tool.call",
  ToolOutput: "tool.output",
  ToolResult: "tool.result",
  ToolError: "tool.error",
  PolicyRequest: "policy.request",
  PolicyDecision: "policy.decision",
  PtyOutput: "pty.output",
  PtyExit: "pty.exit",
  BrowserFrame: "browser.frame",
  BrowserNav: "browser.nav",
  BrowserAction: "browser.action",
  /** A picture the agent is showing you, as opposed to a frame of something
      it was looking at. Screenshots it was asked for, images it produced,
      images it inlined into a reply. */
  MediaImage: "media.image",
  /** An interactive explainer the agent wrote, run in a sandboxed frame. */
  MediaWidget: "media.widget",
  /** A file a tool made (an artifact): a filled-in form, a redacted copy. */
  MediaFile: "media.file",
  /** Words the agent chose to say aloud (the speak tool): played, not shown. */
  MediaSpeech: "media.speech",
  /** The voice muted or unmuted from the thread (the voice_mute tool): the
      page goes quiet at once, and the setting behind it is saved. */
  MediaMute: "media.mute",
  DesktopFrame: "desktop.frame",
  DesktopAction: "desktop.action",
  ContextNote: "context.note",
  MemoryRecall: "memory.recall",
  MemoryWrite: "memory.write",
  /** What the agent took away from a turn, after it ended. */
  MemoryLearned: "memory.learned",
  /** One-tap follow-ups offered under a finished reply. */
  SuggestNext: "suggest.next",
  FileEdit: "file.edit",
  /** A short word from the agent about what the person just did, said between turns. */
  AgentRemark: "agent.remark",
  /** An agent of the Organization speaking up as the chat calls it, and
      (AgentBack) reporting that it has finished. */
  AgentChime: "agent.chime",
  /** What that agent is doing now, said into the chat that called it while it works (so a quiet one is visibly quiet). */
  AgentProgress: "agent.progress",
  AgentBack: "agent.back",
  /** A job handed to a vendor's subscription CLI (Claude Code, Gemini): the
      line saying who it was handed to and the folder, then the vendor's own
      bubble, streaming. */
  VendorHandoff: "vendor.handoff",
  /** A piece of the vendor's answer, as it arrives. */
  VendorDelta: "vendor.delta",
  /** What the vendor says it is doing right now, while it works. */
  VendorStatus: "vendor.status",
  /** A tool the vendor called, as one short line: "Read src/a.ts". Kept as a
      list in its bubble, so the work is visible, not just the answer. */
  VendorTool: "vendor.tool",
  /** It finished: how long it took, what it edited, or why it stopped. */
  VendorDone: "vendor.done",
  TodoUpdate: "todo.update",
  ModeSwitch: "mode.switch",
  /** How hard the turn thinks and on which provider (server/router.ts): when the turn begins, steps up, or moves. */
  TurnRoute: "turn.route",
  ChatFresh: "chat.fresh",
  PreviewOpen: "preview.open",
  /** Recorded before the to-do list; still read. */
  KanbanUpdate: "kanban.update",
  PermissionRequest: "permission.request",
  PermissionDecision: "permission.decision",
  /** The agent stopped to ask the person something; and the answer. */
  AskRequest: "ask.request",
  AskAnswer: "ask.answer",
  Log: "system.log",
  /** One model call's tokens and cost, and how full the context now is. */
  UsageTurn: "usage.turn",
  /** The person's thumb on a turn: { turn, up, reason? }. A second one for
      the same turn replaces the first. */
  TurnRating: "turn.rating",
  /** A thumb taken back -- not a down-vote, and counted as nothing. */
  TurnRatingCleared: "turn.rating.cleared",
  Error: "system.error",
} as const;
