import type { AgentLook } from "./agentlook";

/** The faces a reaction can be: a thumb either way, or a mood. */
export type ReactionFace = "thumbs_up" | "thumbs_down" | "happy" | "sad" | "angry";
/** Every face, in the order a picker shows them. */
export const REACTION_FACES: readonly ReactionFace[] = ["thumbs_up", "thumbs_down", "happy", "sad", "angry"];
/** What each face means, in a word: what the agent is told a reaction says. */
export const REACTION_MEANING: Record<ReactionFace, string> = {
  thumbs_up: "it worked, or was good",
  thumbs_down: "it did not work, or was bad",
  happy: "pleased",
  sad: "disappointed",
  angry: "frustrated",
};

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
  /** The page's own size, which is its window's (lib/pageRoom.ts). */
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
  "system.error": {
    error: string;
    signin?: unknown;
    /* Where a failed model call went, and what to try, as older builds said it. */
    endpoint?: string;
    model?: string;
    hint?: string;
  };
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

  /* -- The rest of what derive() reads, typed in 0.9.509 (docs/REVIEW.md C5). ------------------------------------------ */
  "session.started": { title: string };
  /** Said while the agent worked, added to what it was doing. */
  "turn.amend": { text: string; id: string };
  "turn.amend.withdrawn": { id: string };
  /** A held spoken turn taken back: `user` is its turn.user's seq, `id` the `provisional` it was held under. */
  "turn.withdrawn": { user: number; id: string };
  "turn.spoken.go": { id: string };
  /* Reasoning text, from builds that streamed it as events; still read from old logs. */
  "turn.agent.thinking": { text: string };
  /** The Organization agent this chat now talks to; `agent: null` is back to Autora (`from` names who it was). */
  "chat.agent": { agent: string | null; name?: string; role?: string; look?: AgentLook; from?: string };
  "ask.request": {
    ask_id: string;
    kind: "question" | "browser" | "offer";
    title: string;
    detail: string;
    options: { label: string; detail?: string }[];
    multi: boolean;
    allow_text: boolean;
    placeholder: string;
    /** Only names and labels of keys travel: never a value. */
    offer?: Record<string, unknown> & { needs?: unknown[] };
  };
  "ask.answer": { ask_id: string; cancelled: boolean; choices: string[]; text: string; who: string };
  "permission.request": PermissionRequestPayload;
  /* The names an older build used for the same two events. */
  "policy.request": PermissionRequestPayload;
  "permission.decision": PolicyDecisionPayload;
  "policy.decision": PolicyDecisionPayload;
  /** The running turn took in what the person added: how many messages. */
  "turn.amend.read": { count: number };
  /* Carries nothing: the marker is the news. */
  "session.ended": Record<string, never>;
  /** A log line is free-form on purpose: a message, and whatever its caller adds (usage, a context gauge, quiet). */
  "system.log": Record<string, any>;
  "pty.output": { data: string };
  "pty.exit": { exit_code: number | null; duration_ms: number };
  /* Streamed output of a tool, from older builds. */
  "tool.output": { summary?: string; data?: string };
  "browser.nav": { url: string; title?: string };
  "browser.action": { action: string; url: string; x?: number; y?: number; selector?: string };
  "browser.frame": { url?: string; w?: number; h?: number };
  "desktop.frame": { w?: number | null; h?: number | null };
  /* What the relayed desktop did, from older builds. */
  "desktop.action": { action?: string; key?: string; length?: number; x?: number; y?: number };
  /** A picture with a `blob` beside the event, or a `url`; `inline` when it came from the reply's own text. */
  "media.image": { alt: string; caption: string | null; w?: number; h?: number; inline?: boolean; url?: string };
  "media.widget": { title: string; html: string; height: number; artifact?: string };
  "media.file": { id: string; name: string; mime: string; size: number };
  "media.speech": { text: string };
  "media.mute": { muted: boolean };
  /** Several at once, side by side by index. */
  "memory.recall": { ids: string[]; titles: string[]; kinds: string[]; reasons?: string[] };
  "memory.learned": { items: LearnedItemWire[]; changes: { id: string; title: string; change: string }[] };
  "suggest.next": { steps: { label: string; prompt: string }[] };
  "file.edit": {
    path: string;
    diff: string;
    added: number;
    removed: number;
    created: boolean;
    /** "removed", or why the change is not worth reading (a lockfile, a build). */
    note?: string;
    by?: "person";
  };
  "agent.remark": { text: string; surface: string };
  "agent.chime": { id: string; agent: string; name: string; role: string; look?: AgentLook; text: string };
  "agent.progress": { id: string; text: string; steps: number };
  "agent.back": { id: string; ok: boolean; reply: string };
  "vendor.handoff": { id: string; vendor: string; name: string; text: string; cwd: string };
  "vendor.delta": { id: string; text: string };
  "vendor.status": { id: string; text: string };
  "vendor.tool": { id: string; text: string; vendor?: string; model?: string };
  "vendor.done": {
    id: string;
    ok: boolean;
    reason?: string | null;
    message?: string;
    durationMs: number;
    files: string[];
    /** A wrapper that cannot stream sends its whole answer here. */
    text?: string;
  };
  "todo.update": { items: unknown[] };
  /* The board of tasks the to-do list replaced; still read from old logs. */
  "kanban.update": { tasks: unknown[] };
  "mode.switch": { from: string | null; to: "plan" | "build"; reason: string; model?: string };
  /** How hard the turn thinks and on which provider (server/router.ts). */
  "turn.route": {
    gear: "fast" | "light" | "standard" | "deep";
    thinking: "on" | "off";
    effort: string | null;
    reason: string;
    task_role?: string;
    pinned: boolean;
    label: string;
    provider: string;
    model: string;
    effort_supported: boolean;
    why?: string;
  };
  "requirements.update": { items: unknown[]; doneWhen?: string };
  "chat.fresh": { text: string; tokens: number; first: number };
  "preview.open": { url: string; how?: string };
  /** One model call's tokens and cost, and how full the context now is. */
  "usage.turn": {
    provider: string;
    model: string;
    task_role?: string;
    provider_label: string;
    model_label: string;
    subscription: boolean;
    input_tokens: number;
    output_tokens: number;
    cached_tokens: number;
    cache_write_tokens: number;
    tools_changed: boolean;
    estimated_input: number;
    cost_usd: number;
    priced: boolean;
    estimated: boolean;
    context: ContextGaugeWire;
  };
  /** A thumb on a turn (`turn`, the seq of its turn.user) or on one reply in it (`reply`). */
  "turn.rating": { turn: number; reply?: number; up: boolean; reason?: string };
  "turn.rating.cleared": { turn: number; reply?: number };
  /** A reaction on a message. `by` is who put it there: the person on a reply, or the agent on what the person said.
      `face` is thumbs_up, thumbs_down, happy, sad or angry. `turn` is the turn's own turn.user seq; `reply` the seq
      of the reply when it is on one (otherwise it is on the person's message). */
  "msg.reaction": { turn: number; reply?: number; by: "user" | "agent"; face: ReactionFace };
  "msg.reaction.cleared": { turn: number; reply?: number; by?: "user" | "agent"; face?: ReactionFace };
}

export type PermissionRequestPayload = {
  request_id: string;
  requestId?: string;
  tool: string;
  rendered: string;
  reason: string;
  inputType?: "boolean" | "text" | "choice";
  choices?: string[];
  placeholder?: string;
  /** Whether the card may offer "do not ask again" (false on the irreversible tier). */
  remember?: boolean;
  settled?: boolean;
  /* What older builds showed in place of `rendered`. */
  command?: string;
};

export type PolicyDecisionPayload = {
  request_id: string;
  requestId?: string;
  decision: "allow" | "deny";
  approved: boolean;
  who?: string;
  response?: string;
  remember?: boolean;
  reason?: string;
};

/** How full the context is, as the server says it (derive() turns it into a ContextGauge). */
export type ContextGaugeWire = { used: number; limit: number; compact_at: number; window_from: string; condensed?: boolean };

/** One thing learned after a turn, as the server sends it. */
export type LearnedItemWire = { id: string; title: string; kind: string; action: string; status: string; revises: string | null };

/** What an event of kind K must carry: its EventPayloads entry when it has one, anything otherwise. */
export type PayloadFor<K extends string> = K extends keyof EventPayloads ? EventPayloads[K] : Record<string, any>;

/**
 * An event read as its kind says, for a reader that switches on `kind` (derive()): each case sees its own payload's
 * fields, and a case for a kind EventPayloads does not list does not compile. The fields stay optional, because a log
 * written by an older build can lack one that is written today.
 */
export type TypedEvent = {
  [K in keyof EventPayloads]: Omit<AutoraEvent, "kind" | "payload"> & { kind: K; payload: Partial<EventPayloads[K]> };
}[keyof EventPayloads];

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
  /** A reaction on a message: the person's on a reply, or the agent's on what the person said.
      `turn` is the seq of the turn's own turn.user, `reply` the seq of the reply when it is on one.
      `by` says who put it there; `face` is one of thumbs_up, thumbs_down, happy, sad, angry. */
  Reaction: "msg.reaction",
  /** A reaction taken back. */
  ReactionCleared: "msg.reaction.cleared",
  Error: "system.error",
} as const;
