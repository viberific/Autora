/**
 * The shapes server.ts keeps per chat, in a file of their own so that the route
 * modules in server/routes/ can name them without importing server.ts
 * (docs/REVIEW.md C1). Types only; nothing here runs.
 */

import type fs from "node:fs";
import type { NotebookRef } from "./attach";
import type { LiveBrowser } from "./browser";
import type { Permissions, Phase, WorkMode } from "./modes";
import type { ReviewComment } from "./pick";
import type { Route } from "./router";
import type { AskAnswer } from "./tools";
import type { Device, StaticServer } from "./preview";
import type { SessionCounts } from "./store";
import type { PayloadFor } from "../src/lib/types";

export interface AutoraEvent {
  seq: number;
  ts: number;
  kind: string;
  actor: string;
  span: string | null;
  payload: Record<string, any>;
  blob: string | null;
}

/** `emitEvent` (server.ts), for a module handed it: a kind listed in EventPayloads (src/lib/types.ts) is checked against its
    payload where the event is made, so a module cannot write a shape `derive()` does not read. */
export type EmitEvent = <K extends string>(
  session: Session, kind: K, actor: string, payload: PayloadFor<K>, span?: string | null, blob?: string | null,
) => AutoraEvent;

export type SessionOrigin = "person" | "agent" | "auto";

export interface Session {
  id: string;
  title: string;
  createdAt: number;
  busy: boolean;
  /** Who started this chat. A chat the person opened is "person"; one an agent
      run or an automated job made for itself is "agent" or "auto", and is kept
      out of the person's chat list: an agent must never make the person a chat.
      Absent, in a meta.json written before this existed, reads as "person". */
  origin?: SessionOrigin;
  /** Kept at the top of the session lists. */
  pinned?: boolean;
  /** A chat that is never written down and never listed: incognito. It is in
      this process's memory alone, and closing it closes it for good. */
  incognito?: boolean;
  /** How the agent goes about work in this chat: build, plan or agent (see
      server/modes.ts). Absent reads as agent. */
  mode?: WorkMode;
  /** What may run without a yes, and -- for ask -- when to ask, in the
      person's own words. */
  permissions?: Permissions;
  askWhen?: string;
  /** Learn mode (server/learn.ts): the agent teaches the tools by highlighting instead of driving them. Absent reads as off. */
  learn?: boolean;
  /** How hard the model thinks in this chat: a level, or "off" (Fast: no thinking). Absent: Automatic chooses per turn
      (server/router.ts). */
  effort?: "low" | "medium" | "high" | "off";
  /** The chat's own model, chosen with /model. Absent: the one Settings names, or Automatic's choice. */
  model?: { provider: string; model: string };
  /** What Agent mode is doing right now. Not kept: every turn starts in plan. */
  phase?: Phase;
  events: AutoraEvent[];
  seqCounter: number;
  /** What the log holds, kept current as events are emitted, so neither the
      session list nor the storage sweep has to read the log to say. */
  counts: SessionCounts;
  /** Let go of the parsed log (it is read again from disk on the next use).
      Only a session that came from disk has one. */
  unloadEvents?: () => void;
}

export interface PreviewRun {
  live: LiveBrowser;
  opened: boolean;
  openedAt: number;
  url: string | null;
  title: string | null;
  /** The size chosen for the page, or null while it takes the shape of the window it is shown in. */
  device: Device | null;
  /** How it was started, for saying so and for stopping it. */
  how: "url" | "folder" | "command" | null;
  /** The project it is made from, whose versions are its History; null for an address only. */
  dir: string | null;
  serve: StaticServer | null;
  /** Watching a served folder, so an edit shows without being asked for. */
  watch: fs.FSWatcher | null;
  job: string | null;
  comments: ReviewComment[];
  /** The dev server it started has exited: what it last said, for the window. */
  serverDown: { exit: number | null; last: string } | null;
  /** Pending work to cancel when it closes. */
  timers: { reload: NodeJS.Timeout | null; console: NodeJS.Timeout | null; job: NodeJS.Timeout | null };
}

/** A line in the app's corner that says something happened. */
export interface Notice {
  id: number;
  ts: number;
  tone: "ok" | "error" | "info";
  title: string;
  detail: string;
  session: string | null;
}

/** Whether a string from a URL is shaped like a chat id, before it is used in a file name or a map key. */
export const isSessionId = (id: string): boolean => /^[A-Za-z0-9_-]{1,80}$/.test(id);

/* What server.ts keeps for a turn and for the questions it waits on, named here for server/routes/sessions.ts. */

export type HeldSpoken = {
  id: string;
  /** The log's length when it was sent: its turn.user is the first one after this. */
  since: number;
  open: Promise<boolean>;
  settle: (go: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
};

export type PendingApproval = {
  sessionId: string;
  settle: (decision: { approved: boolean; remember?: boolean; response?: string }) => void;
  timer: NodeJS.Timeout;
};

export type PendingAsk = {
  sessionId: string;
  settle: (answer: AskAnswer) => void;
  timer: NodeJS.Timeout;
};

/**
 * A turn that is running, and how to stop it (server.ts `running`). A turn can take minutes -- a build, a page that will
 * not load, an approval nobody has looked at yet -- so each running tool registers a way to be killed, and Stop calls
 * all of them.
 */
export type RunningTurn = {
  stopped: boolean;
  /** The person is sending a new message: this turn dies, and nothing is
      said about it -- the reply they asked for is the next thing they read. */
  superseded?: boolean;
  cancels: Set<() => void>;
  signal?: AbortSignal;
};

export interface TurnResult {
  ok: boolean;
  /** What the agent said, final reply included. */
  reply: string;
  /** Tools ran. */
  ranSomething: boolean;
  stopped: boolean;
  error: string | null;
  /** The memories it was given. */
  recalled: string[];
  /** The loop watch ended it: the agent was going round in circles. */
  looped?: boolean;
  /** Rounds of tool calls it took. */
  rounds?: number;
}

export interface TurnOptions {
  /** It was said out loud, in live voice. See server/turn/run.ts for what that changes. */
  spoken?: boolean;
  /** Sent while the person may still be talking: nothing is done until they finish (see holdSpoken). */
  provisional?: string;
  /** Nobody typed it: a schedule, a trigger, or the console waking itself.
      Such a turn gets no next-step chips -- nobody is there to tap them --
      and says it finished through its own notice, not the "done" message. */
  automated?: boolean;
  /** What the thread shows for this message, when it is not the words the
      model is given (a review of the app is a long brief for the agent and a
      single line for the person who sent it). */
  shown?: string;
  /** Notebooks the person attached, which the model is told the contents of. */
  notebooks?: NotebookRef[];
  /** The message is small talk (see server/quick.ts): no plan, no thinking. Set by beginTurn; a lead passes it on to the agent it asks. */
  quick?: boolean;
  /** Came from an open document's Ask Autora prompt: answered quickly without thinking so short edits feel immediate. */
  fromDoc?: boolean;
  /** How hard this turn thinks, chosen when it began (server/router.ts). */
  route?: Route;
  /** A background job this turn is: an agent's run, which has no chat of its own open. */
  job?: string;
  /** What the person is told when they open this chat: an agent's run says who it is and what it was given. */
  opened?: string;
}
