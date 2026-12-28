import { faultOf, type Fault } from "./fault";
import type { Attachment } from "./attachments";
import { readLook, type AgentLook } from "./agentlook";
import { Kind, type AutoraEvent, type EventPayloads, type ReactionFace, type TypedEvent } from "./types";

/** A reaction standing on a message: one face, and who put it there (the person on a reply, the agent on what the
    person said). */
export type Reaction = { by: "user" | "agent"; face: ReactionFace };
import { todoItems, type TodoItem } from "./todo";

export type SpanState = {
  id: string;
  name: string;
  args: Record<string, any>;
  status: "running" | "ok" | "error" | "denied";
  /** Not run, and not a failure: the agent was still planning, the words are the person's, or the person is using the thing. */
  held?: "planning" | "theirs" | "busy";
  output: string;
  preview: string;
  durationMs: number | null;
  exitCode: number | null;
  seq: number;
  /** Whose work this is, when it is not the agent's own: a subscription CLI's tool call (`gemini-cli`, `claude-cli`). */
  vendor?: string;
  /** Whose fault the failure was: the harness's (to fix) or the model's (noted for routing). */
  fault?: Fault;
};

export type TranscriptTurn = {
  role: "user" | "agent";
  text: string;
  seq: number;
  /** What came with this message, when it came with files. */
  attachments?: Attachment[];
  thinking?: string;
  /** In a spoken turn, the written answer behind what was said (turn.agent.detail): folded under it, never spoken. */
  detail?: string;
  /** No model was connected: the reply carries a button to Settings. */
  setup?: boolean;
  /** Which model wrote it, as people know it, and where it ran (a provider's name). Set from the model call that ended
      (usage.turn); while a reply is still being written it is the model that answered last. */
  model?: { label: string; via: string };
  /** Written as an agent of the Organization the person is talking to in this chat (chat.agent), not as Autora. */
  as?: ChatAgent;
};

/** The agent a chat talks to instead of Autora, chosen with @Name and kept until the person takes it off. */
export type ChatAgent = { id: string; name: string; role: string; look: AgentLook | null };

export type Approval = {
  requestId: string;
  tool: string;
  rendered: string;
  reason: string;
  /** The card may offer "do not ask again": false on the tier that cannot
      be undone, which is asked about every time. */
  remember?: boolean;
  seq: number;
  settled: boolean;
  approved?: boolean;
};

export type FileChange = {
  path: string;
  diff: string;
  added: number;
  removed: number;
  created: boolean;
  seq: number;
  /** When it was written, in seconds like every event's: a card that has just
      arrived is typed out. */
  ts?: number;
  /** Said instead of lines: a lock file, a removal. */
  note?: string;
  /** Written by the person, in their own editor, not by the agent. */
  by?: "person";
};

export type PermissionPrompt = {
  requestId: string;
  tool: string;
  rendered: string;
  reason: string;
  inputType?: "boolean" | "text" | "choice";
  choices?: string[];
  placeholder?: string;
  settled: boolean;
  approved?: boolean;
  response?: string;
};

/** A question the agent put to the person, and where it stands. */
/** What an MCP offer would set up, as the card shows it. Key names only. */
export type AskOffer = {
  name: string;
  title: string;
  summary: string;
  runs: string;
  kind: string;
  needs: { env: string; label: string; url?: string; hint?: string; optional?: boolean; set: boolean }[];
};

export type Ask = {
  id: string;
  kind: "question" | "browser" | "offer";
  title: string;
  detail: string;
  options: { label: string; detail?: string }[];
  multi: boolean;
  allowText: boolean;
  placeholder: string;
  seq: number;
  /** Unanswered, and the turn is parked on it. */
  open: boolean;
  answer?: { cancelled: boolean; choices: string[]; text: string; who: string };
  offer?: AskOffer;
};

/** A memory, as the ribbon shows it: what it says, and what just happened to it. */
export type MemoryMark = {
  id: string;
  title: string;
  /** The event that last touched it, so the animation can key on something
      that changes exactly once per occurrence rather than on every render. */
  seq: number;
  kind: "written" | "recalled";
};

/** A memory named where the agent reached for it. `kind` is the bucket
    (preference, skill...) when the server said which. */
export type MemoryItem = {
  id: string; title: string; kind: string | null;
  /** Why it was recalled ("matched deploy, docker", "pinned"). */
  reason?: string;
  /** For a write: added, merged, updated, forgotten. */
  action?: string;
};

/** A memory the agent learned after a turn, up for keeping or discarding. */
export type LearnedItem = {
  id: string; title: string; kind: string;
  /** added, proposed (a rewrite of `revises`), merged, reinforced. */
  action: string;
  status: string;
  revises: string | null;
};

/** One reach into memory: what was recalled or written, and when. */
export type MemoryTouch = { seq: number; action: "recalled" | "written"; items: MemoryItem[] };

/** One captured frame, with the click it was showing, if any. */
export type Shot = {
  blob: string;
  seq: number;
  ts: number;
  mark?: { x: number; y: number };
};

/**
 * A picture the agent is showing you.
 *
 * Distinct from a `Shot`, which is a frame of something the agent was looking
 * at: this is the agent handing you an image because the image is the answer.
 * It carries either a blob the server is holding or a plain URL the agent
 * wrote, and both end up in the same card.
 */
export type Picture = {
  seq: number;
  /** One of these two is set. */
  blob: string | null;
  url: string | null;
  alt: string;
  caption: string | null;
  width: number | null;
  height: number | null;
};

/** An interactive explainer the agent wrote (see src/lib/widget.ts). */
export type Widget = {
  seq: number;
  title: string;
  html: string;
  height: number;
};

/**
 * One thing that happened, in the place in the conversation where it happened.
 *
 * The stage used to be a dock under the thread: four tabs, one live pane each,
 * showing only the newest state. You could watch it, but you could not read
 * back through it -- the terminal from three questions ago had scrolled away
 * and the page the agent looked at had been replaced by the next one. So the
 * panes moved into the transcript. A command appears where it was run, with
 * its own output under it; a page appears where it was opened, with every
 * frame it produced; and scrolling up is how you review, which is what a
 * recording was for.
 */
/** The sign-in an event asks for (server.ts, a subscription refused its sign-in), when it asks for one. */
function signinOf(payload: any): { signin?: { provider: string; label: string } } {
  const s = payload?.signin;
  return s && typeof s.provider === "string" ? { signin: { provider: s.provider, label: String(s.label || s.provider) } } : {};
}

export type Cell =
  | {
      kind: "reply"; seq: number; turn: TranscriptTurn;
      /** Memories touched while this reply was being thought, shown beside
          its reasoning rather than as a line of their own. */
      memories: MemoryTouch[];
    }
  | {
      kind: "terminal"; seq: number; span: string; command: string;
      output: string; status: SpanState["status"];
      exitCode: number | null; durationMs: number | null;
    }
  | {
      kind: "screen"; seq: number; source: "browser" | "desktop";
      url: string | null; shots: Shot[]; actions: string[]; live: boolean;
      /** The last event that touched this card: what "following" the agent
          reads to know it is here. Not `seq`, which is where the card began. */
      touched?: number;
      /** What the agent said and did while it worked this page or desktop,
          shown inside the card rather than under it. See gatherScreenWork. */
      log: Cell[];
      /** Came in after the turn had ended: a page that finished loading (or
          failed to) once the agent had stopped, or the person browsing in
          the card. It updates the card, and is not the agent at work. */
      late?: boolean;
    }
  | { kind: "images"; seq: number; pictures: Picture[] }
  /** Files a tool made, to open or download: shown where they were made. */
  | { kind: "files"; seq: number; files: Attachment[] }
  /** A video or a sound handed over, with a player: part of the answer, like a picture, so it never folds into the steps. */
  | { kind: "media"; seq: number; files: Attachment[] }
  | { kind: "widget"; seq: number; widget: Widget }
  | { kind: "file"; seq: number; file: FileChange }
  /** A word from the agent about what the person just did in a shared window. */
  | { kind: "remark"; seq: number; text: string; surface: string }
  /** An agent of the Organization chiming in as it is called; `done` once it
      has reported back. */
  | { kind: "chime"; seq: number; id: string; name: string; role: string; look: AgentLook | null; text: string; done: boolean; report: string; ok: boolean;
      /** The agent's latest word on what it is doing (agent.progress): `at` is when, in ms, `steps` its tool calls so far. */
      progress: { text: string; steps: number; at: number } | null }
  /** A vendor's subscription CLI handed a job: the lead's line saying who and
      where, then the vendor's own words in its own bubble, streamed. */
  | { kind: "vendor"; seq: number; id: string; vendor: string; name: string;
      /** The line saying who it was handed to, and the folder. */
      handoff: string; folder: string;
      /** The vendor's answer, as much as has arrived. */
      text: string;
      /** What it says it is doing now, while it works. */
      doing: string | null;
      /** The tools it has called, in order, one short line each. */
      steps: string[];
      done: boolean; ok: boolean;
      /** Set when it failed: rate_limit, auth, timeout, not_installed, other. */
      reason: string | null;
      /** Why it stopped, in words that say what to do next. */
      message: string;
      durationMs: number | null;
      /** Files it edited, when it did. */
      files: string[] }
  | { kind: "tool"; seq: number; span: SpanState }
  | { kind: "note"; seq: number; tone: "bad" | "warn" | "plain"; text: string;
      /** Whose fault the failure was, when the server sorted it. */
      fault?: Fault;
      /** A subscription whose sign-in its vendor refused: the thread offers the sign-in under the line. */
      signin?: { provider: string; label: string } }
  /** The person's words sent while the agent worked, added to the turn in flight: drawn as their own message. `read`
      once the agent has taken them in (turn.amend.read). */
  | { kind: "said"; seq: number; text: string; read: boolean;
      /** The server's id for it, by which it can be taken back while unread. Absent on a log from before. */
      id?: string }
  /** Agent mode moving between planning and building: said in the thread,
      where it happened, and nowhere else. */
  | { kind: "mode"; seq: number; to: "plan" | "build"; reason: string;
      /** The model taking over: only on switches logged when Settings could name a planner. */
      model?: string }
  /** A long chat was sent something new: the offer to give it a chat of its own (server.ts offerFreshChat). */
  | { kind: "fresh"; seq: number; text: string; tokens: number; first: number }
  /** The app window was opened here: a preview of what is being built. The
      window itself is live state (lib/preview.ts); this marks where. */
  | { kind: "app"; seq: number; url: string }
  /** The PDF window, held in the pinned view on a phone. Never derived from
      the log: the window is live state (lib/pdfdesk.ts), added by the thread. */
  | { kind: "pdf"; seq: number }
  | { kind: "video"; seq: number }
  /** And Autora 3D's window (lib/caddesk.ts), likewise. */
  | { kind: "cad"; seq: number }
  /** And Autora Games' window (lib/gamedesk.ts), likewise. */
  | { kind: "game"; seq: number }
  /** And Autora Photo's window (lib/photodesk.ts), likewise. */
  | { kind: "photo"; seq: number }
  /** Panacea's native canvas, held in the same workspace on a phone. */
  | { kind: "panacea"; seq: number }
  /** And Autora Music's (lib/studio.ts). */
  | { kind: "studio"; seq: number }
  /** And the Word window (lib/officedesk.ts), likewise. */
  | { kind: "docx" | "pptx" | "xlsx"; seq: number }
  | {
      kind: "todo"; seq: number; items: TodoItem[];
      /** The last event that changed the list; `seq` is where it began. */
      updated?: number;
    }
  | { kind: "permission"; seq: number; prompt: PermissionPrompt }
  | { kind: "ask"; seq: number; ask: Ask }
  | {
      kind: "learned"; seq: number; items: LearnedItem[];
      changes: { id: string; title: string; change: string }[];
    }
  | ({ kind: "memory" } & MemoryTouch);

/**
 * One prompt and everything the agent did about it.
 *
 * The log is flat, but the conversation is not: a request, some work, an
 * answer, then the next request. Bucketing restores that shape, and each
 * bucket's cells keep the order the work actually happened in.
 */
export type Bucket = {
  seq: number;
  prompt: string;
  /** The files that rode with the prompt, shown beneath it. */
  attachments: Attachment[];
  /** Notebooks handed over with the prompt. */
  notebooks?: { id: string; title: string }[];
  cells: Cell[];
  replies: TranscriptTurn[];
  /** Still working on this one: the last bucket, while the agent runs. */
  open: boolean;
  /** What to do next, offered once the turn is over: the newest set wins. */
  next?: NextStep[];
};

/** A follow-up the person can send with one tap. */
export type NextStep = { label: string; prompt: string };

export type Derived = {
  transcript: TranscriptTurn[];
  buckets: Bucket[];
  memories: MemoryMark[];
  spansById: Map<string, SpanState>;
  approvals: Approval[];
  files: FileChange[];
  /** The page the browser is on now, for the element picker. */
  url: string | null;
  /** The newest browser cell, which is the only one still pointing at a live
      page -- picking an element in an older one would resolve against
      whatever is on screen now, which is not what it shows. */
  liveBrowserSeq: number | null;
  hasDesktop: boolean;
  busy: boolean;
  /** The question the turn is waiting on, if it is waiting on one. */
  asking: Ask | null;
  tokens: { in: number; out: number; cached: number };
  /** What the person said about each rated reply, by the reply's own seq. A thumb from before replies had their
      own (filed under the whole turn) is on the turn's last reply. Absent means unrated. */
  ratings: Map<number, { up: boolean; reason?: string }>;
  /** Reactions on messages, keyed `turn:reply` (reply 0 for the person's own message): the person's on a reply, the
      agent's on what the person said (server/reactions.ts). */
  reactions: Map<string, Reaction[]>;
  /** How full the model's context is, from the newest reading; null before
      the first model call. */
  context: ContextGauge | null;
  title: string;
  /** How the newest turn thinks, as Automatic chose it (server/router.ts); null before the first. */
  route: TurnRoute | null;
  /** Who answers in this chat now: an agent chosen with @Name, or null for Autora. */
  chatAgent: ChatAgent | null;
};

/** One turn's gear, for the header's thinking pill. */
export type TurnRoute = {
  gear: "fast" | "light" | "standard" | "deep";
  /** "Fast", "Thinking", "Thinking hard"... */
  label: string;
  reason: string;
  pinned: boolean;
  provider: string;
  model: string;
  /** Still the turn in progress: the pill says what it is doing now rather than what it did. */
  live: boolean;
};

/** The prompt against the window it is kept inside (server/context.ts). */
export type ContextGauge = {
  used: number;
  limit: number;
  /** The fraction of `limit` at which older turns start being condensed. */
  compactAt: number;
  /** How many times older turns have been condensed so far. */
  condensed: number;
  /** Who said how big the window is: the model's own entry ("model"), the
      vendor's figure for everything it serves ("vendor"), the person's own
      AUTORA_CONTEXT_TOKENS ("setting"), or nothing and this app's assumption
      ("default"). The card says "assumed" for the last, rather than passing a
      house number off as a fact about the model. */
  windowFrom: "model" | "vendor" | "setting" | "default";
};

/** Terminal tools, whose PTY output belongs in the card their call opened. */
const SHELL_TOOLS = new Set(["bash", "terminal", "shell"]);

/** Tools whose whole story is told by a cell of their own -- the screencast of
    the page or desktop they acted on, or the diff they produced. Matched by
    prefix as well as by name, because the real registry names them for what
    they do (`browser_click`, `computer_type`) and a one-line "tool called
    browser_click" card beside the video of that click is noise. */
/** A page's address, as older builds captioned their browser screenshots.
    Nothing else the agent shows is captioned like one. */
const PAGE_ADDRESS = /^(?:[a-z][a-z0-9+.-]*:\/\/|about:)\S*$/i;

const STAGED_TOOLS = new Set(["browser", "desktop", "computer", "edit", "write", "patch"]);

/** The files a message came with, as the server logged them on the turn.
    Anything that is not a well-formed reference is dropped, so a log written
    by an older version simply shows the message without a file list. */
function filesOf(event: AutoraEvent): Attachment[] {
  const raw = event.payload?.attachments;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((f: any) => f && typeof f.id === "string" && typeof f.name === "string")
    .map((f: any) => ({
      id: f.id as string,
      name: f.name as string,
      mime: typeof f.mime === "string" ? f.mime : "",
      size: Number(f.size) || 0,
    }));
}

const isStaged = (name: string) =>
  STAGED_TOOLS.has(name) || STAGED_TOOLS.has(name.split("_")[0]);

/** The notebooks a message came with, as the server logged them. */
function notebooksOf(event: AutoraEvent): { id: string; title: string }[] {
  const raw = event.payload?.notebooks;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b: any) => b && typeof b.id === "string" && typeof b.title === "string")
    .map((b: any) => ({ id: b.id as string, title: b.title as string }));
}

/**
 * Fold the log into the conversation it records.
 *
 * A pure reduction over the events, so what you read is exactly what the log
 * says and nothing is held anywhere else. It runs from zero on every change,
 * which is O(n) per update -- a few milliseconds at twenty thousand events.
 * Every object it returns is new, so App passes the result through `share`
 * (./share.ts), which hands back the previous object wherever nothing
 * changed; that is what lets the thread redraw only the card that grew. Keep
 * the output plain objects and arrays so that comparison stays meaningful.
 */
export function derive(events: AutoraEvent[]): Derived {
  const spansById = new Map<string, SpanState>();
  const transcript: TranscriptTurn[] = [];
  const buckets: Bucket[] = [];
  // Anything before the first prompt -- the session opening, a recall, a
  // scheduled task's own setup -- belongs to a bucket with no prompt, so it is
  // still reachable rather than silently dropped.
  let bucket: Bucket = { seq: -1, prompt: "", attachments: [], cells: [], replies: [], open: false };
  buckets.push(bucket);

  const memoryById = new Map<string, MemoryMark>();
  /** turn seq -> what the person said about it. */
  const ratings = new Map<number, { up: boolean; reason?: string }>();
  /* Reactions on messages, keyed `turn:reply` (reply 0 for the person's own message): one per side, last word wins. */
  const reactions = new Map<string, Map<"user" | "agent", { by: "user" | "agent"; face: ReactionFace }>>();
  /** Thumbs on a whole turn (written before a thumb named its reply), by the turn's seq: placed on its last reply at the end. */
  const turnRatings = new Map<number, { up: boolean; reason?: string }>();
  let openAgentTurn: TranscriptTurn | null = null;
  /* A model call ended (usage.turn) while a reply was open: what the next call says is a new paragraph of the same reply,
     not more of its last word -- "make slides?" and "Done." used to read "make slides?Done." */
  let stepEnded = false;
  /** The model the last call ran on, and the replies opened since, which the next usage.turn names. */
  let lastModel: { label: string; via: string } | undefined;
  let unnamed: TranscriptTurn[] = [];
  const approvals: Approval[] = [];
  const asks = new Map<string, Ask>();
  const files: FileChange[] = [];
  let url: string | null = null;
  let hasDesktop = false;
  let busy = false;
  let title = "";
  const tokens = { in: 0, out: 0, cached: 0 };
  let context: ContextGauge | null = null;
  let condensed = 0;
  let route: TurnRoute | null = null;
  /** The finish line last said in the thread, so a list update that keeps it says nothing new. */
  let finishLine = "";
  const gauge = (raw: any) => {
    const used = Number(raw?.used);
    const limit = Number(raw?.limit);
    if (!Number.isFinite(used) || !(limit > 0)) return;
    if (raw.condensed) condensed += 1;
    const from = String(raw.window_from ?? "");
    context = {
      used,
      limit,
      compactAt: Number(raw.compact_at) || 0.75,
      condensed,
      windowFrom: from === "model" || from === "vendor" || from === "setting" ? from : "default",
    };
  };

  /** The cell still being added to, so consecutive work of one kind stays one
      card instead of becoming one card per frame. */
  let open: Cell | null = null;
  /** Read through a function: assignments happen inside `push`, which the
      compiler cannot see, so reading the variable directly narrows it to
      whatever was last assigned in plain sight and then disbelieves every
      other kind. */
  const current = (): Cell | null => open;
  /** Terminal cells by span: output can arrive after something else spoke. */
  const shells = new Map<string, Extract<Cell, { kind: "terminal" }>>();
  let pendingMark: { x: number; y: number } | null = null;

  const chimes = new Map<string, Extract<Cell, { kind: "chime" }>>();
  /** The vendor bubbles still being written into, by the id the handoff gave. */
  const vendors = new Map<string, Extract<Cell, { kind: "vendor" }>>();

  const push = (cell: Cell): Cell => {
    bucket.cells.push(cell);
    open = cell;
    return cell;
  };

  /** Fold a memory touch into `into`, merging with the last one when it is
      the same sort, so back-to-back recalls are one pulse naming them all. */
  const touch = (into: MemoryTouch[], next: MemoryTouch) => {
    const last = into[into.length - 1];
    if (last && last.action === next.action) {
      for (const item of next.items) {
        if (!last.items.some((known) => known.id === item.id)) last.items.push(item);
      }
      last.seq = next.seq;
    } else {
      into.push(next);
    }
  };

  /** Start a new reply. A memory pulse sitting just before it moves into it,
      so what the agent recalled shows where its reasoning is. */
  /* Who answers now (chat.agent): a reply opened while an agent holds the chat is that agent's. */
  let chatAgent: ChatAgent | null = null;
  const openReply = (seq: number, text: string): TranscriptTurn => {
    const turn: TranscriptTurn = { role: "agent", text, seq, ...(lastModel ? { model: lastModel } : {}), ...(chatAgent ? { as: chatAgent } : {}) };
    unnamed.push(turn);
    transcript.push(turn);
    bucket.replies.push(turn);
    const memories: MemoryTouch[] = [];
    const before = current();
    if (before && before.kind === "memory" && bucket.cells[bucket.cells.length - 1] === before) {
      bucket.cells.pop();
      memories.push({ seq: before.seq, action: before.action, items: before.items });
    }
    push({ kind: "reply", seq, turn, memories });
    return turn;
  };

  const screenCell = (source: "browser" | "desktop", seq: number) => {
    const cell = screenCellRaw(source, seq);
    cell.touched = seq;
    return cell;
  };
  const screenCellRaw = (source: "browser" | "desktop", seq: number) => {
    const cell = current();
    if (cell && cell.kind === "screen" && cell.source === source) return cell;
    // While the agent waits on a sign-in, what the person does in the page
    // belongs to the page the card points at -- not to a new card below it,
    // which would move the page out from under their finger on first tap.
    if (cell && cell.kind === "ask" && cell.ask.open && source === "browser") {
      for (let i = bucket.cells.length - 1; i >= 0; i--) {
        const prior = bucket.cells[i];
        if (prior.kind === "screen" && prior.source === "browser") return prior;
      }
    }
    return push({
      kind: "screen", seq, source, url: source === "browser" ? url : null,
      shots: [], actions: [], live: false, log: [],
      ...(bucket.open ? {} : { late: true }),
    }) as Extract<Cell, { kind: "screen" }>;
  };

  /* Spoken turns sent while the person may still be talking (server.ts holdSpoken) show from the moment they finish
     (turn.spoken.go), so an answer is never on screen, or read aloud, before the question is over; one they took back by
     carrying on is never shown. Either way the whole turn, from its message to the next, is left out until then. Read
     first, because what settles a turn is logged after it. */
  const withdrawnTurns = new Set<number>();
  const goneAhead = new Set<string>();
  for (const e of events) {
    if (e.kind === Kind.TurnWithdrawn && typeof e.payload?.user === "number") withdrawnTurns.add(e.payload.user);
    if (e.kind === Kind.SpokenGo && typeof e.payload?.id === "string") goneAhead.add(e.payload.id);
  }
  let skipping = false;

  for (const e of events as readonly TypedEvent[]) {
    if (e.kind === Kind.UserMessage) {
      const held = typeof e.payload?.provisional === "string" ? e.payload.provisional : null;
      skipping = withdrawnTurns.has(e.seq) || (held !== null && !goneAhead.has(held));
    }
    if (skipping) continue;
    switch (e.kind) {
      /* The person's thumb on a turn, and the taking back of one: last word
         wins, and a clear leaves nothing -- so a reload shows what the last
         click said, not a history of clicks. */
      case Kind.TurnRating: {
        const turn = Number(e.payload.turn);
        const reply = Number(e.payload.reply);
        if (Number.isInteger(turn) && turn > 0) {
          const reason = typeof e.payload.reason === "string" && e.payload.reason ? e.payload.reason : undefined;
          const rating = reason ? { up: e.payload.up === true, reason } : { up: e.payload.up === true };
          if (Number.isInteger(reply) && reply > 0) ratings.set(reply, rating);
          else turnRatings.set(turn, rating);
        }
        break;
      }

      case Kind.TurnRatingCleared: {
        const turn = Number(e.payload.turn);
        const reply = Number(e.payload.reply);
        if (Number.isInteger(reply) && reply > 0) ratings.delete(reply);
        else if (Number.isInteger(turn)) turnRatings.delete(turn);
        break;
      }

      /* A reaction on a message: the person's on a reply, or the agent's on what the person said. One per side per
         message, last word wins; a clear takes that side's off. */
      case Kind.Reaction: {
        const turn = Number(e.payload.turn);
        const reply = Number(e.payload.reply);
        const by = e.payload.by === "agent" ? "agent" : "user";
        const face = e.payload.face;
        if (Number.isInteger(turn) && turn > 0 && face) {
          const key = `${turn}:${Number.isInteger(reply) && reply > 0 ? reply : 0}`;
          const standing = reactions.get(key) ?? new Map();
          standing.set(by, { by, face });
          reactions.set(key, standing);
        }
        break;
      }

      case Kind.ReactionCleared: {
        const turn = Number(e.payload.turn);
        const reply = Number(e.payload.reply);
        const key = `${turn}:${Number.isInteger(reply) && reply > 0 ? reply : 0}`;
        const standing = reactions.get(key);
        if (standing) {
          if (e.payload.by === "agent" || e.payload.by === "user") standing.delete(e.payload.by);
          else standing.clear();
          if (standing.size === 0) reactions.delete(key);
        }
        break;
      }

      case Kind.SessionStarted:
        title = e.payload.title || "";
        break;

      case Kind.UserMessage: {
        const p = e.payload;
        transcript.push({
          role: "user", text: p.shown ?? p.text ?? "", seq: e.seq, attachments: filesOf(e),
        });
        bucket = {
          seq: e.seq, prompt: p.shown ?? p.text ?? "", attachments: filesOf(e),
          ...(notebooksOf(e).length ? { notebooks: notebooksOf(e) } : {}),
          cells: [], replies: [], open: true,
        };
        buckets.push(bucket);
        openAgentTurn = null;
        open = null;
        busy = true;
        break;
      }

      case Kind.Amend:
        /* Said while the agent worked and added to what it was doing, so it
           sits in the turn it joined rather than starting a new one. */
        push({
          kind: "said", seq: e.seq, text: String(e.payload.text ?? ""), read: false,
          ...(typeof e.payload.id === "string" ? { id: e.payload.id } : {}),
        });
        break;

      case Kind.AmendWithdrawn:
        /* Taken back before the agent read it: gone from the thread, as it never reached the agent. */
        for (const b of buckets) {
          const at = b.cells.findIndex((c) => c.kind === "said" && c.id === e.payload.id);
          if (at >= 0) {
            if (open === b.cells[at]) open = null;
            b.cells.splice(at, 1);
          }
        }
        break;

      case Kind.AmendRead:
        /* The agent took in everything the person had added up to here. */
        for (const b of buckets) {
          for (const c of b.cells) if (c.kind === "said" && c.seq < e.seq) c.read = true;
        }
        break;

      case Kind.MemoryRecall:
      case Kind.MemoryWrite: {
        const p: Partial<EventPayloads["memory.recall"] & EventPayloads["memory.write"]> = e.payload;
        const written = e.kind === Kind.MemoryWrite;
        // A recall names several at once; a write names the one it wrote.
        const ids: string[] = p.ids ?? (p.id ? [p.id] : []);
        const titles: string[] = p.titles ?? (p.title ? [p.title] : []);
        const kinds: (string | undefined)[] = p.kinds ?? (p.kind ? [p.kind] : []);
        const reasons: (string | undefined)[] = Array.isArray(p.reasons) ? p.reasons : [];
        const items: MemoryItem[] = ids.map((id, index) => ({
          id,
          title: titles[index] ?? memoryById.get(id)?.title ?? "a memory",
          kind: kinds[index] ?? null,
          reason: reasons[index],
          action: written ? p.action : undefined,
        }));
        items.forEach((item) => {
          memoryById.set(item.id, {
            id: item.id,
            title: item.title,
            seq: e.seq,
            kind: written ? "written" : "recalled",
          });
        });
        if (items.length === 0) break;
        // Shown in the thread where it happened: beside the reasoning of the
        // reply being written, or on its own line until the next one starts.
        const next: MemoryTouch = { seq: e.seq, action: written ? "written" : "recalled", items };
        const last = current();
        if (last && last.kind === "reply") {
          touch(last.memories, next);
        } else if (last && last.kind === "memory") {
          const merged: MemoryTouch[] = [last];
          touch(merged, next);
          if (merged.length > 1) push({ kind: "memory", ...next });
        } else {
          push({ kind: "memory", ...next });
        }
        break;
      }

      case Kind.SuggestNext: {
        const steps: NextStep[] = (Array.isArray(e.payload.steps) ? e.payload.steps : [])
          .filter((x: any) => typeof x?.label === "string" && typeof x?.prompt === "string")
          .map((x: any) => ({ label: x.label, prompt: x.prompt }));
        if (steps.length > 0) bucket.next = steps;
        break;
      }

      case Kind.MemoryLearned: {
        const items: LearnedItem[] = Array.isArray(e.payload.items) ? e.payload.items : [];
        const changes = Array.isArray(e.payload.changes) ? e.payload.changes : [];
        if (items.length || changes.length) push({ kind: "learned", seq: e.seq, items, changes });
        break;
      }

      case Kind.AgentText: {
        const p = e.payload;
        // Deltas coalesce into the current reply rather than creating a cell
        // each -- otherwise a streamed sentence becomes 40 cards.
        if (openAgentTurn && current()?.kind === "reply") {
          if (stepEnded && openAgentTurn.text.trim()) openAgentTurn.text = `${openAgentTurn.text.trimEnd()}\n\n`;
          openAgentTurn.text += p.text ?? "";
        } else {
          openAgentTurn = openReply(e.seq, p.text ?? "");
        }
        stepEnded = false;
        if (p.setup) openAgentTurn.setup = true;
        break;
      }

      case Kind.AgentDetail: {
        // Under the line just said for it; with no reply open (nothing was said), a reply of its own.
        const text = String(e.payload.text ?? "").trim();
        if (!text) break;
        if (!openAgentTurn || current()?.kind !== "reply") openAgentTurn = openReply(e.seq, "");
        openAgentTurn.detail = openAgentTurn.detail ? `${openAgentTurn.detail}\n\n${text}` : text;
        break;
      }

      case Kind.AgentThinking: {
        // Older servers opened every turn with a canned `Analyzing: "<the
        // request>"`, which drew a "reasoning" toggle over replies that had
        // no reasoning behind them -- a failure message included.
        if (typeof e.payload.text === "string" && e.payload.text.startsWith('Analyzing: "')) break;
        if (!openAgentTurn || current()?.kind !== "reply") {
          openAgentTurn = openReply(e.seq, "");
        }
        openAgentTurn.thinking = (openAgentTurn.thinking ?? "") + (e.payload.text ?? "");
        break;
      }

      case Kind.AgentDone:
        // A finished turn is waiting on nobody.
        for (const ask of asks.values()) ask.open = false;
        openAgentTurn = null;
        open = null;
        bucket.open = false;
        busy = false;
        break;

      case Kind.ToolCall: {
        const p = e.payload;
        openAgentTurn = null;
        const name = p.name ?? "tool";
        const span: SpanState = {
          id: e.span ?? `seq-${e.seq}`,
          name,
          args: p.args ?? {},
          status: "running",
          output: "",
          preview: "",
          durationMs: null,
          exitCode: null,
          seq: e.seq,
        };
        spansById.set(span.id, span);
        // A tool the agent wrote (my_*) is a saved script: shown as the
        // terminal it runs in, headed by the call that ran it.
        const script = name.startsWith("my_");
        if (SHELL_TOOLS.has(name) || script) {
          const shown = Object.entries(span.args).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(" ");
          const cell = push({
            kind: "terminal", seq: e.seq, span: span.id,
            command: script ? `${name}${shown ? ` ${shown}` : ""}` : String(span.args.command ?? ""),
            output: "", status: "running", exitCode: null, durationMs: null,
          }) as Extract<Cell, { kind: "terminal" }>;
          shells.set(span.id, cell);
        } else if (!isStaged(name)) {
          // Everything else gets a quiet one-liner, so nothing the agent did
          // is missing from the transcript -- the screencast and diff cells
          // say more about the staged tools than their arguments would.
          push({ kind: "tool", seq: e.seq, span });
        } else {
          open = null;
        }
        break;
      }

      case Kind.ToolOutput:
        if (e.span && spansById.has(e.span)) {
          const span = spansById.get(e.span)!;
          span.output += e.payload.summary ?? e.payload.data ?? "";
        }
        break;

      case Kind.ToolResult: {
        const p = e.payload;
        if (e.span && spansById.has(e.span)) {
          const span = spansById.get(e.span)!;
          span.status = p.ok === false ? "error" : "ok";
          span.preview = p.preview ?? "";
          span.durationMs = p.duration_ms ?? null;
          if (p.display?.exit_code !== undefined) {
            span.exitCode = p.display.exit_code;
          }
          const shell = shells.get(e.span);
          if (shell) {
            shell.status = span.status;
            shell.durationMs = span.durationMs;
            if (span.exitCode !== null) shell.exitCode = span.exitCode;
            if (span.status === "error" && !shell.output.trim()) shell.output = span.output || span.preview || "The command failed.";
          }
        }
        break;
      }

      case Kind.ToolError: {
        const p = e.payload, fault = faultOf(e.payload);
        const span = e.span ? spansById.get(e.span) : undefined;
        if (span) spanFailed(span, p, fault, shells.get(span.id));
        // A staged tool carries no cell of its own until it produces a frame
        // or a diff, so a browser call that failed outright would otherwise
        // fail silently -- which is the one outcome that must never be quiet.
        // The guard stopping a call is said in words wherever the call was.
        if (p.guarded) {
          push({ kind: "note", seq: e.seq, tone: "warn", text: String(p.error ?? "Held by the guard."), ...(fault ? { fault } : {}) });
        } else if (span && isStaged(span.name) && !shells.has(span.id) && span.fault?.kind === "model") {
          // The model's own slip (a tool that does not exist), which it goes on from by itself: a step among the steps, not an alarm.
          push({ kind: "tool", seq: e.seq, span });
        } else if (!span || (isStaged(span.name) && !shells.has(span.id))) {
          push({
            kind: "note", seq: e.seq,
            tone: p.denied ? "warn" : "bad",
            // Colour codes out: logs from before the server stripped them showed Playwright's call log as "[2m ... [22m".
            text: `${span?.name ?? "tool"}: ${String(p.error ?? p.reason ?? "failed").replace(COLOUR, "")}`,
            ...(fault ? { fault } : {}),
          });
        }
        break;
      }

      case Kind.PtyOutput: {
        const shell = e.span ? shells.get(e.span) : undefined;
        const cell = current();
        if (shell) {
          shell.output += e.payload.data ?? "";
          // Output from a command that is still the newest thing extends it.
          // Output landing late, after the agent has started talking again,
          // goes to its card without taking the reply's place: making the
          // shell "current" there cut the reply in two mid-word, the rest of
          // the sentence starting a second reply underneath.
          if (cell?.kind !== "reply") open = shell;
        } else if (cell && cell.kind === "terminal") {
          cell.output += e.payload.data ?? "";
        } else {
          // Output with no call in front of it (a resumed log, a tool that
          // opened a PTY of its own) still belongs somewhere visible.
          const cell = push({
            kind: "terminal", seq: e.seq, span: e.span ?? `seq-${e.seq}`,
            command: "", output: e.payload.data ?? "", status: "running",
            exitCode: null, durationMs: null,
          }) as Extract<Cell, { kind: "terminal" }>;
          if (e.span) shells.set(e.span, cell);
        }
        break;
      }

      case Kind.PtyExit: {
        const shell = e.span ? shells.get(e.span) : undefined;
        const live = current();
        const target = shell
          ?? (live && live.kind === "terminal" ? live : null);
        if (target) {
          target.exitCode = e.payload.exit_code ?? null;
          target.durationMs = e.payload.duration_ms ?? target.durationMs;
          if (target.status === "running") {
            target.status = (e.payload.exit_code ?? 0) === 0 ? "ok" : "error";
          }
        }
        if (e.span && spansById.has(e.span)) {
          spansById.get(e.span)!.exitCode = e.payload.exit_code ?? null;
        }
        break;
      }

      case Kind.PolicyRequest:
      case Kind.PermissionRequest: {
        const reqId = e.payload.request_id || e.payload.requestId || `perm-${e.seq}`;
        const toolName = e.payload.tool || "action";
        const renderedText = e.payload.rendered ?? e.payload.command ?? "";
        const reasonText = e.payload.reason ?? "Permission required for this action.";
        approvals.push({
          requestId: reqId,
          tool: toolName,
          rendered: renderedText,
          reason: reasonText,
          remember: e.payload.remember === true,
          seq: e.seq,
          settled: false,
        });
        push({
          kind: "permission",
          seq: e.seq,
          prompt: {
            requestId: reqId,
            tool: toolName,
            rendered: renderedText,
            reason: reasonText,
            inputType: e.payload.inputType || "boolean",
            choices: e.payload.choices,
            placeholder: e.payload.placeholder,
            settled: false,
          },
        });
        break;
      }

      case Kind.PolicyDecision:
      case Kind.PermissionDecision: {
        const reqId = e.payload.request_id || e.payload.requestId;
        const match = approvals.find((a) => a.requestId === reqId);
        const approved = e.payload.decision === "allow" || e.payload.approved === true;
        if (match) {
          match.settled = true;
          match.approved = approved;
        }
        for (const b of buckets) {
          for (const cell of b.cells) {
            if (cell.kind === "permission" && cell.prompt.requestId === reqId) {
              cell.prompt.settled = true;
              cell.prompt.approved = approved;
              cell.prompt.response = e.payload.response;
            }
          }
        }
        if (!approved) {
          push({
            kind: "note", seq: e.seq, tone: "warn",
            text: `You declined ${match?.rendered || match?.tool || "an action"}.`,
          });
        }
        break;
      }

      case Kind.AskRequest: {
        const id = String(e.payload.ask_id ?? `ask-${e.seq}`);
        const ask: Ask = {
          id,
          kind: e.payload.kind === "browser" ? "browser" : e.payload.kind === "offer" ? "offer" : "question",
          title: String(e.payload.title ?? ""),
          detail: String(e.payload.detail ?? ""),
          options: Array.isArray(e.payload.options) ? e.payload.options : [],
          multi: Boolean(e.payload.multi),
          allowText: e.payload.allow_text !== false,
          placeholder: String(e.payload.placeholder ?? ""),
          seq: e.seq,
          open: true,
          ...(e.payload.offer && typeof e.payload.offer === "object"
            ? {
                offer: {
                  ...e.payload.offer,
                  needs: Array.isArray(e.payload.offer.needs) ? e.payload.offer.needs : [],
                } as AskOffer,
              }
            : {}),
        };
        asks.set(id, ask);
        push({ kind: "ask", seq: e.seq, ask });
        break;
      }


      case Kind.AskAnswer: {
        const ask = asks.get(String(e.payload.ask_id));
        if (ask) {
          ask.open = false;
          ask.answer = {
            cancelled: Boolean(e.payload.cancelled),
            choices: Array.isArray(e.payload.choices) ? e.payload.choices : [],
            text: String(e.payload.text ?? ""),
            who: String(e.payload.who ?? "user"),
          };
        }
        break;
      }

      /* The whole list arrives on every change, so the card is replaced, not
         patched. A list from before the to-do list existed is a board of
         tasks, and reads as the list it would have been. */
      case Kind.TodoUpdate:
      case Kind.KanbanUpdate: {
        const items = todoItems(e.kind === Kind.TodoUpdate ? e.payload.items : e.payload.tasks);
        const at = bucket.cells.findIndex((c) => c.kind === "todo");
        if (items.length === 0) {
          if (at >= 0) bucket.cells.splice(at, 1);
          break;
        }
        const existing = at >= 0 ? bucket.cells[at] : null;
        if (existing && existing.kind === "todo") {
          existing.items = items;
          existing.updated = e.seq;
        } else {
          push({ kind: "todo", seq: e.seq, items, updated: e.seq });
        }
        break;
      }

      /* Images the agent hands over. Consecutive ones become one card: three
         screenshots in a row is a contact sheet, not three sections of the
         conversation. */
      case Kind.MediaImage: {
        const picture: Picture = {
          seq: e.seq,
          blob: e.blob,
          url: typeof e.payload.url === "string" ? e.payload.url : null,
          alt: String(e.payload.alt ?? "image"),
          caption: e.payload.caption ? String(e.payload.caption) : null,
          width: typeof e.payload.w === "number" ? e.payload.w : null,
          height: typeof e.payload.h === "number" ? e.payload.h : null,
        };
        if (!picture.blob && !picture.url) break;
        // A picture of a screen belongs on that screen's card, never in a
        // second one beside it. Older builds logged the screenshot tools this
        // way: the page's address as the caption (whatever the thread last
        // knew the address to be), or "the relayed desktop" as the alt.
        const screenOf = !picture.blob || e.payload.inline ? null
          : picture.caption && (picture.caption === url || PAGE_ADDRESS.test(picture.caption)) ? "browser"
          : picture.alt === "the page as it looks now" ? "browser"
          : picture.alt === "the relayed desktop" ? "desktop"
          : null;
        if (screenOf && picture.blob) {
          if (screenOf === "browser" && picture.caption && PAGE_ADDRESS.test(picture.caption)) {
            url = picture.caption;
          }
          if (screenOf === "desktop") hasDesktop = true;
          const screen = screenCell(screenOf, e.seq);
          /* The browser's card shows the live page or nothing: no picture of an earlier page is kept to go back to. */
          if (screenOf === "browser") screen.url = url;
          else screen.shots.push({ blob: picture.blob, seq: e.seq, ts: e.ts });
          break;
        }
        const cell = current();
        if (cell && cell.kind === "images") cell.pictures.push(picture);
        else push({ kind: "images", seq: e.seq, pictures: [picture] });
        break;
      }

      case Kind.MediaWidget: {
        const html = typeof e.payload.html === "string" ? e.payload.html : "";
        if (!html) break;
        push({
          kind: "widget", seq: e.seq,
          widget: {
            seq: e.seq,
            title: String(e.payload.title ?? "Explainer"),
            html,
            height: typeof e.payload.height === "number" ? e.payload.height : 440,
          },
        });
        break;
      }

      /* Consecutive files share a card; a file saved again (the same
         artifact, updated) is shown once in it. */
      case Kind.MediaFile: {
        const id = String(e.payload.id ?? "");
        const name = String(e.payload.name ?? "");
        if (!/^file_[0-9a-f]{16}$/.test(id) || !name) break;
        const file: Attachment = { id, name, mime: String(e.payload.mime ?? ""), size: Number(e.payload.size) || 0 };
        const cell = current();
        if (/^(?:audio|video)\//.test(file.mime)) {
          if (cell && cell.kind === "media") {
            const at = cell.files.findIndex((f) => f.id === id);
            if (at >= 0) cell.files[at] = file;
            else cell.files.push(file);
          } else {
            push({ kind: "media", seq: e.seq, files: [file] });
          }
          break;
        }
        if (cell && cell.kind === "files") {
          const at = cell.files.findIndex((f) => f.id === id);
          if (at >= 0) cell.files[at] = file;
          else cell.files.push(file);
        } else {
          push({ kind: "files", seq: e.seq, files: [file] });
        }
        break;
      }

      /* Pictures an older build kept after each browser action. The browser's card is the live page or nothing now,
         so they are not shown: there is no stepping back through earlier pages. */
      case Kind.BrowserFrame:
        if (e.payload.url) url = e.payload.url;
        break;

      case Kind.BrowserNav: {
        url = e.payload.url ?? url;
        const cell = screenCell("browser", e.seq);
        cell.url = url;
        if (e.payload.url) cell.actions.push(`open ${e.payload.url}`);
        break;
      }

      case Kind.BrowserAction: {
        if (e.payload.url) url = e.payload.url;
        const cell = screenCell("browser", e.seq);
        cell.url = url;
        cell.actions.push(
          `${e.payload.action}${e.payload.selector ? ` ${e.payload.selector}` : ""}`.trim(),
        );
        break;
      }

      case Kind.DesktopFrame: {
        hasDesktop = true;
        if (e.blob) {
          const cell = screenCell("desktop", e.seq);
          cell.shots.push({
            blob: e.blob, seq: e.seq, ts: e.ts,
            ...(pendingMark ? { mark: pendingMark } : {}),
          });
          pendingMark = null;
        }
        break;
      }

      case Kind.DesktopAction: {
        hasDesktop = true;
        const cell = screenCell("desktop", e.seq);
        const p = e.payload;
        cell.actions.push(
          `${p.action ?? ""}${p.key ? ` ${p.key}` : ""}${
            p.length ? ` ${p.length} chars` : ""}`.trim(),
        );
        if (p.x != null && p.y != null) pendingMark = { x: p.x, y: p.y };
        break;
      }

      case Kind.FileEdit: {
        const file: FileChange = {
          path: e.payload.path ?? "",
          diff: e.payload.diff ?? "",
          added: e.payload.added ?? 0,
          removed: e.payload.removed ?? 0,
          created: !!e.payload.created,
          seq: e.seq,
          ts: e.ts,
          ...(typeof e.payload.note === "string" ? { note: e.payload.note } : {}),
          ...(e.payload.by === "person" ? { by: "person" as const } : {}),
        };
        files.push(file);
        push({ kind: "file", seq: e.seq, file });
        break;
      }

      case Kind.AgentRemark:
        if (typeof e.payload.text === "string" && e.payload.text) {
          push({ kind: "remark", seq: e.seq, text: e.payload.text, surface: String(e.payload.surface ?? "") });
        }
        break;

      case Kind.ChatAgent: {
        const id = typeof e.payload.agent === "string" ? e.payload.agent : "";
        chatAgent = id ? { id, name: String(e.payload.name ?? "Agent"), role: String(e.payload.role ?? ""), look: readLook(e.payload.look) } : null;
        break;
      }

      case Kind.AgentChime:
        if (typeof e.payload.text === "string" && e.payload.text) {
          const id = String(e.payload.id ?? e.seq);
          const chime = push({
            kind: "chime", seq: e.seq, id, name: String(e.payload.name ?? "Agent"),
            role: String(e.payload.role ?? ""), look: readLook(e.payload.look), text: e.payload.text, done: false, report: "", ok: true, progress: null,
          });
          chimes.set(id, chime as Extract<Cell, { kind: "chime" }>);
        }
        break;

      case Kind.AgentProgress: {
        const chime = chimes.get(String(e.payload.id ?? ""));
        if (chime && !chime.done && typeof e.payload.text === "string" && e.payload.text) {
          chime.progress = { text: e.payload.text, steps: Number(e.payload.steps) || 0, at: e.ts * 1000 };
        }
        break;
      }

      case Kind.AgentBack: {
        const chime = chimes.get(String(e.payload.id ?? ""));
        if (chime) {
          chime.done = true;
          chime.ok = e.payload.ok !== false;
          if (typeof e.payload.reply === "string") chime.report = e.payload.reply;
        }
        break;
      }

      /* A vendor CLI handed a job. The event carries the line the lead said
         when it handed over, so the transcript shows two things in order: what
         was asked of whom, and then the vendor answering for itself. */
      case Kind.VendorHandoff: {
        const id = String(e.payload.id ?? e.seq);
        const cell = push({
          kind: "vendor", seq: e.seq, id,
          vendor: String(e.payload.vendor ?? ""),
          name: String(e.payload.name ?? "Delegate"),
          handoff: typeof e.payload.text === "string" ? e.payload.text : "",
          folder: String(e.payload.cwd ?? ""),
          text: "", doing: null, steps: [], done: false, ok: true,
          reason: null, message: "", durationMs: null, files: [],
        }) as Extract<Cell, { kind: "vendor" }>;
        vendors.set(id, cell);
        break;
      }

      /* Its answer, a piece at a time: appended, never replaced, so what has
         already been read never changes under the reader. */
      case Kind.VendorDelta: {
        const cell = vendors.get(String(e.payload.id ?? ""));
        if (cell && typeof e.payload.text === "string") {
          cell.text += e.payload.text;
          cell.doing = null;
        }
        break;
      }

      /* Each tool it calls: a real tool cell in the transcript, the same
         quiet one-liner the agent's own calls get, so a subscription turn's
         work reads and folds like any other -- and the bubble keeps it as
         its last line, saying where it is now. */
      case Kind.VendorTool: {
        const said = typeof e.payload.text === "string" ? e.payload.text.trim() : "";
        if (said) {
          const name = said.split(/\s+/)[0] || "tool";
          const rest = said.slice(name.length).trim();
          const span: SpanState = {
            id: e.span ?? `vt-${e.seq}`, name, args: rest ? { on: rest } : {},
            status: "ok", output: "", preview: "", durationMs: null, exitCode: null, seq: e.seq,
            ...(typeof e.payload.vendor === "string" ? { vendor: e.payload.vendor } : {}),
          };
          spansById.set(span.id, span);
          push({ kind: "tool", seq: e.seq, span });
        }
        const cell = vendors.get(String(e.payload.id ?? ""));
        if (cell && said && !cell.done && cell.steps.length < 200) {
          cell.steps.push(said);
          cell.doing = said;
        }
        break;
      }

      case Kind.VendorStatus: {
        const cell = vendors.get(String(e.payload.id ?? ""));
        if (cell && !cell.done && typeof e.payload.text === "string") cell.doing = e.payload.text;
        break;
      }

      case Kind.VendorDone: {
        const cell = vendors.get(String(e.payload.id ?? ""));
        if (cell) {
          cell.done = true;
          cell.ok = e.payload.ok !== false;
          cell.reason = typeof e.payload.reason === "string" && e.payload.reason ? e.payload.reason : null;
          cell.message = typeof e.payload.message === "string" ? e.payload.message : "";
          cell.durationMs = Number(e.payload.durationMs) || null;
          cell.files = Array.isArray(e.payload.files) ? e.payload.files.filter((f: unknown) => typeof f === "string") : [];
          cell.doing = null;
          /* A wrapper that cannot stream sends its answer at the end: it lands
             here, with the finish, rather than being lost. */
          if (!cell.text && typeof e.payload.text === "string" && e.payload.text) cell.text = e.payload.text;
        }
        break;
      }

      case Kind.PreviewOpen:
        push({ kind: "app", seq: e.seq, url: typeof e.payload.url === "string" ? e.payload.url : "" });
        break;

      case Kind.TurnRoute: {
        const g = e.payload.gear;
        if (g === "fast" || g === "light" || g === "standard" || g === "deep") {
          route = {
            gear: g,
            label: typeof e.payload.label === "string" ? e.payload.label.slice(0, 40) : "",
            reason: typeof e.payload.reason === "string" ? e.payload.reason.slice(0, 160) : "",
            pinned: e.payload.pinned === true,
            provider: typeof e.payload.provider === "string" ? e.payload.provider.slice(0, 60) : "",
            model: typeof e.payload.model === "string" ? e.payload.model.slice(0, 120) : "",
            live: true,
          };
        }
        break;
      }

      case Kind.ModeSwitch:
        push({
          kind: "mode", seq: e.seq,
          to: e.payload.to === "build" ? "build" : "plan",
          reason: typeof e.payload.reason === "string" ? e.payload.reason.slice(0, 160) : "",
          ...(typeof e.payload.model === "string" && e.payload.model ? { model: e.payload.model.slice(0, 120) } : {}),
        });
        break;

      case "requirements.update": {
        // The finish line, said in the thread when it is set or changed, so the person can correct it.
        const line = typeof e.payload.doneWhen === "string" ? e.payload.doneWhen : "";
        if (line && line !== finishLine) push({ kind: "note", seq: e.seq, tone: "plain", text: `Finished when: ${line}` });
        finishLine = line;
        break;
      }

      case Kind.ChatFresh:
        if (typeof e.payload.text === "string" && e.payload.text) {
          push({ kind: "fresh", seq: e.seq, text: e.payload.text, tokens: Number(e.payload.tokens) || 0, first: Number(e.payload.first) || 0 });
        }
        break;

      case Kind.ContextNote:
        if (e.payload.text) {
          push({ kind: "note", seq: e.seq, tone: "plain", text: e.payload.text });
        }
        break;

      case Kind.Error: {
        const lines = [e.payload.error ?? "Something failed."];
        if (e.payload.endpoint) lines.push(`${e.payload.model ?? "?"} @ ${e.payload.endpoint}`);
        if (e.payload.hint) lines.push(e.payload.hint);
        push({ kind: "note", seq: e.seq, tone: "bad", text: lines.join("\n"), ...signinOf(e.payload) });
        break;
      }

      case Kind.Log:
        // Most log entries are bookkeeping -- token counts, compaction -- and
        // belong in the header, not the conversation. One kind is addressed to
        // the person: anything that arrives with a message, such as a desktop
        // relay connecting, which is otherwise invisible until something uses
        // it.
        /* A quiet one is the console keeping the turn going (finish the list, carry on): it goes to the line under
           the thread (lib/activity.ts) and the Logs page, not into the conversation. */
        if (typeof e.payload.message === "string" && e.payload.message && !e.payload.quiet) {
          push({ kind: "note", seq: e.seq, tone: "plain", text: e.payload.message, ...signinOf(e.payload) });
        }
        if (e.payload.usage) {
          tokens.in += e.payload.usage.in ?? 0;
          tokens.out += e.payload.usage.out ?? 0;
          tokens.cached += e.payload.usage.cached ?? 0;
        }
        if (e.payload.context) gauge(e.payload.context);
        break;

      case Kind.UsageTurn:
        if (e.payload.context) gauge(e.payload.context);
        if (typeof e.payload.model === "string" || typeof e.payload.model_label === "string") {
          const label = String(e.payload.model_label || e.payload.model || "");
          const via = String(e.payload.provider_label || e.payload.provider || "");
          if (label || via) {
            lastModel = { label: label || via, via };
            for (const reply of unnamed) reply.model = lastModel;
          }
          unnamed = [];
        }
        if (openAgentTurn) stepEnded = true;
        break;

      case Kind.SessionEnded:
        bucket.open = false;
        busy = false;
        break;
    }
  }

  gatherScreenWork(buckets);

  // The newest browser cell is the only one whose page is still on screen.
  let liveBrowserSeq: number | null = null;
  for (let b = buckets.length - 1; b >= 0 && liveBrowserSeq === null; b--) {
    for (let c = buckets[b].cells.length - 1; c >= 0; c--) {
      const cell = buckets[b].cells[c];
      if (cell.kind === "screen" && cell.source === "browser") {
        liveBrowserSeq = cell.seq;
        break;
      }
    }
  }

  // Anything still streaming marks itself, so a card can say so without the
  // components having to know what the tail of the log looks like.
  const tail = buckets[buckets.length - 1];
  if (tail?.open) {
    const last = tail.cells[tail.cells.length - 1];
    if (last?.kind === "screen") last.live = true;
    const box = runningBox(tail);
    if (box) box.live = true;
  }

  for (const b of buckets) {
    const old = turnRatings.get(b.seq);
    const last = b.replies[b.replies.length - 1];
    if (old && last && !ratings.has(last.seq)) ratings.set(last.seq, old);
  }

  return {
    transcript,
    ratings,
    reactions: new Map([...reactions].map(([key, who]) => [key, [...who.values()]])),
    // The leading bucket exists only to catch events that precede any prompt;
    // drop it when nothing landed there, which is the usual case.
    buckets: buckets.filter((b, index) => index > 0 || b.cells.length > 0),
    memories: [...memoryById.values()].sort((a, b) => a.seq - b.seq),
    spansById,
    approvals,
    files,
    url,
    liveBrowserSeq,
    hasDesktop,
    busy,
    // Only the tail can still be waiting: a turn that ended released it.
    asking: [...asks.values()].reverse().find((a) => a.open && tail?.open) ?? null,
    tokens,
    context,
    title,
    route: route ? { ...(route as TurnRoute), live: busy } : null,
    chatAgent,
  };
}

/**
 * Is the agent working now?
 *
 * Read from the tail of the log rather than from a flag, so a reload mid-turn
 * comes back knowing a turn is in flight.
 */
export function isRunning(events: AutoraEvent[]): boolean {
  for (let i = events.length - 1; i >= 0; i--) {
    const kind = events[i].kind;
    if (kind === Kind.AgentDone || kind === Kind.SessionEnded) return false;
    if (kind === Kind.UserMessage) return true;
  }
  return false;
}

type ScreenCell = Extract<Cell, { kind: "screen" }>;

/** A terminal colour code. */
const COLOUR = /\u001b\[[0-?]*[ -/]*[@-~]/g;

/** A step that failed, or was held or refused (tool.error): on its span, and on the terminal card that shows it. */
function spanFailed(span: SpanState, p: Partial<EventPayloads["tool.error"]>, fault: Fault | undefined,
  shell: Extract<Cell, { kind: "terminal" }> | undefined): void {
  span.status = p.denied || p.held ? "denied" : "error";
  if (p.held && !p.denied) span.held = p.planning ? "planning" : p.theirs ? "theirs" : "busy";
  span.preview = p.error ?? p.reason ?? "failed";
  span.durationMs = p.duration_ms ?? span.durationMs;
  if (fault) span.fault = fault;
  if (shell) {
    shell.status = span.status;
    if (!shell.output.trim()) shell.output = String(span.preview).replace(COLOUR, "");
  }
}

/** Stay in the conversation even while a page is being worked: things the
    person has to answer or act on, and the pictures, videos and sounds handed over. They sit
    beside the card without ending it -- a sign-in is part of working the
    page. Everything else said or done meanwhile is shown inside the card -- the person's own words added mid-turn
    too: kept out, a message sat under the card while every reply to it streamed in above, inside the card. */
const KEPT_OUT = new Set<Cell["kind"]>(["ask", "permission", "todo", "images", "media", "widget", "app", "mode"]);

/** The screen card a still-running turn is working in, if it is in one. */
const openBoxes = new WeakMap<Bucket, ScreenCell>();
function runningBox(bucket: Bucket): ScreenCell | null {
  return openBoxes.get(bucket) ?? null;
}

/**
 * One card per open browser (and one for the desktop), with what the agent
 * says while it works there shown inside that card.
 *
 * The browser is one window: going to a second page is that window moving
 * on, not a new window. So every stretch of work on the page -- later in the
 * same turn, after a command in between, or several prompts later -- lands in
 * the card that already shows it, and that card moves down to where the work
 * is happening now, carrying its history with it. Only closing the browser
 * ends the card; the next page after that gets a new one.
 *
 * What the agent says while a card is being worked is a side conversation
 * about that page and scrolls inside the card, like a chat thread, so the page
 * you are watching stays put. What it says after its last action on the page
 * is the answer, not narration: once the turn is over it goes back in the
 * conversation. While the turn is still running there is no telling yet, so
 * it stays in the card.
 */
function gatherScreenWork(buckets: Bucket[]) {
  /** The card each screen is shown in, until the browser closes. */
  const boxes: Record<ScreenCell["source"], ScreenCell | null> = { browser: null, desktop: null };
  /** Which bucket each card currently sits in, so it can be moved on. */
  const home = new Map<ScreenCell, Cell[]>();

  for (const bucket of buckets) {
    const out: Cell[] = [];
    const moved = new Set<Cell>();
    /** The card being worked in this bucket. A new prompt starts outside
        any card: what is said before the page is touched again is not about
        the page. */
    let box = null as ScreenCell | null;
    /** Said since the box's last action: in the box if the page is used
        again, in the conversation if it is not. */
    let pending: Cell[] = [];

    for (const cell of bucket.cells) {
      if (cell.kind === "screen") {
        const prior = boxes[cell.source];
        if (prior && cell.late) {
          /* The page moved on after the turn was over -- Chrome's error page
             arriving once a load had failed, say. That used to count as the
             agent working the page again, which pulled the answer it had
             just given, and what it learned, into the card and out of the
             conversation. It updates the card where it stands and nothing
             more. */
          prior.shots.push(...cell.shots);
          prior.actions.push(...cell.actions);
          if (cell.url) prior.url = cell.url;
          if (cell.actions.includes("close")) boxes[cell.source] = null;
          continue;
        }
        if (prior) {
          if (box === prior) {
            for (const c of pending) { prior.log.push(c); moved.add(c); }
          }
          prior.shots.push(...cell.shots);
          prior.actions.push(...cell.actions);
          if (cell.url) prior.url = cell.url;
          const from = home.get(prior);
          if (from !== out) {
            // Worked again in a later turn: bring the card down to here.
            if (from) from.splice(from.indexOf(prior), 1);
            out.push(prior);
            home.set(prior, out);
          }
          box = prior;
        } else {
          box = cell;
          boxes[cell.source] = cell;
          home.set(cell, out);
          out.push(cell);
        }
        pending = [];
        // Closed: the page is gone, and the next one is a new window.
        if (cell.actions.includes("close")) boxes[cell.source] = null;
        continue;
      }
      out.push(cell);
      if (box && !KEPT_OUT.has(cell.kind)) pending.push(cell);
    }

    if (box && bucket.open) {
      for (const c of pending) { box.log.push(c); moved.add(c); }
      openBoxes.set(bucket, box);
    }
    if (moved.size) {
      const kept = out.filter((c) => !moved.has(c));
      out.length = 0;
      out.push(...kept);
    }
    bucket.cells = out;
  }
}

/**
 * The dot beside a chat in every list of them: green while the agent is
 * working in that chat right now, grey for everything else.
 *
 * The rule is the person's, and it replaced two earlier ones that both read
 * wrong. First every chat was green, because "live" was set true when the chat
 * was made and nothing ever cleared it -- so the colour said nothing at all.
 * Then green meant a window had the chat open, which is true of whichever chat
 * you happen to be looking at and says nothing about whether anything is
 * happening in it. What the colour is for is the one question worth answering
 * at a glance in a list of chats: is the agent busy here. One place decides it
 * so the lists cannot drift apart again.
 */
export function sessionDot(row: { busy?: boolean }): { className: string; title: string } {
  return row.busy
    ? { className: "is-busy", title: "Working now" }
    : { className: "is-idle", title: "Nothing running" };
}
