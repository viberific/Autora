/**
 * A chat turn answered by a subscription CLI instead of an API.
 *
 * The person's Google and Claude subscriptions are signed in on this host already, and the CLIs (Antigravity's `agy`, Claude
 * Code) are what those subscriptions cover. This runs one of them with the conversation as the prompt and streams back what it
 * says, so a chat can be had with a subscription -- no key, no per-token bill -- in place of an API that would be paid for.
 *
 * It is not the API and does not pretend to be one:
 *
 * - The history goes in as text (who said what), not as the vendor's own message objects. Where the CLI can keep the
 *   conversation (Claude Code, and agy for Gemini: below), later turns send only what is new; otherwise every turn is the
 *   whole conversation again.
 * - The tools are the CLI's own, not this app's. It reads, writes and runs things on this host with the same hands a delegate
 *   has, and each call is shown in the chat as it happens (the `tool` lines of the contract), so the person watches it work.
 *   Autora's own tool set is not handed over: the CLI cannot drive the windows, the browser or the Organization.
 * - Nothing is billed. Usage is counted, with `estimated` set, so the ledger shows the tokens and prices none of them.
 *
 * The wrapper is the one the delegates use (server/delegates/, its stream contract in server/vendor.ts), so a failure arrives
 * with the same reasons a delegate's does and is raised as a ProviderError with the status that tells the caller whether
 * trying again is worth it.
 */

import { randomUUID } from "node:crypto";
import path from "node:path";
import { cliPath } from "./clibin";
import { ProviderError, type ChatCall, type ChatTurn } from "./llm";
import { stateDir } from "./state";
import { runVendor, vendorKeepsConversation, vendorReady } from "./vendor";
import { stopWarm, warmReady, warmTurn } from "./llm-warm";

/** One exchange as the CLI reads it. */
function line(message: ChatCall["messages"][number]): string {
  const who = message.role === "user" ? "Person" : message.role === "assistant" ? "Autora" : "Tool";
  return `${who}: ${message.text ?? ""}`.trim();
}

/** The whole conversation as one prompt: the CLI has no memory of the last call. The system prompt goes separately (runVendor's
    `system`), so the part that stays the same turn after turn is cached by the vendor rather than sent fresh at the head of a
    new message every time. */
function promptOf(call: ChatCall): string {
  const said = call.messages.filter((m) => (m.text ?? "").trim()).map(line);
  return [
    said.length ? `The conversation so far:\n\n${said.join("\n\n")}` : "",
    "Answer the person's last message. You are the one writing in their chat now: reply with the answer only, in their " +
      "language, and do not restate the conversation or introduce yourself.",
  ]
    .filter(Boolean)
    .join("\n\n---\n\n");
}

/* ---- the conversation Claude Code keeps --------------------------------------------------------------------------------

   Every turn used to start Claude Code afresh with the whole chat as one prompt, so a long chat was re-read in full before
   the first word of every answer (the person, 2026-12-16: "very slow to respond"). Claude Code keeps a conversation on disk
   under an id, and carries one on with --resume, so a chat now has one: the first turn starts it under an id Autora chooses,
   and each later turn resumes it and sends only what is new -- the person's message, with this turn's note on it.

   The standing instructions (the memory index, what was recalled, the tools) still go with every turn as the system prompt,
   and Autora's tools are still bridged in every run: nothing the CLI could do before is lost.

   It only carries on when it is safe to: the history up to the last turn must be exactly what was sent before (a chat that
   was folded, cleared or edited starts a new conversation), in the same folder (Claude Code files its conversations by
   folder) and with the same bridge state. A resume that fails is run once more from scratch, the old way. Held in memory:
   after a restart, a chat's first turn starts a new conversation.

   Gemini on Antigravity's agy keeps one the same way (`agy -p --conversation <id>`), but names it itself: the first turn
   starts without an id and agy's conversation_id comes back as the run's session. Its instructions go in front of the first
   message only (agy takes no system prompt), so a carried-on turn is the new message alone rather than some 20,000 tokens of
   instructions and chat (the person, 2026-12-16: "Gemini takes forever"). Google's gemini, or a wrapper the person wrote, starts
   afresh every turn as before (vendor.ts vendorKeepsConversation). */

interface Thread {
  /** The CLI's id for the conversation (Claude Code's, or agy's for Gemini). */
  id: string;
  /** Which CLI holds it: a chat moved to the other subscription starts a conversation there. */
  cli: "claude" | "gemini";
  /** Each message sent so far, as compared: who said it and what, without its turn note. */
  sent: string[];
  cwd: string;
  bridged: boolean;
  at: number;
}
const threads = new Map<string, Thread>();
/** A chat left alone this long starts a new conversation: Claude Code's copy may have been tidied away by then. */
const THREAD_IDLE_MS = 7 * 24 * 3600_000;
const NOTE_MARK = "\n\n[Console note for this turn";

/** A message as compared between turns: the note a turn adds to the person's latest message is not part of it. */
function keyOf(message: ChatCall["messages"][number]): string {
  const text = message.text ?? "";
  const at = text.indexOf(NOTE_MARK);
  return `${message.role}:${(at >= 0 ? text.slice(0, at) : text).trim()}`;
}

/** Forget a chat's conversation (the chat was deleted). */
export function forgetCliThread(chat: string): void {
  threads.delete(chat);
  stopWarm(chat);
}

/** What is new since the conversation was last carried on, or null when it cannot be carried on. Leading replies and tool
    lines are the CLI's own from the last turn -- it already has them -- so what is sent starts at the person's next word. */
function continuation(t: Thread | undefined, cli: Thread["cli"], messages: ChatCall["messages"], cwd: string, bridged: boolean, now = Date.now()): ChatCall["messages"] | null {
  if (!t || t.cli !== cli || t.cwd !== cwd || t.bridged !== bridged || now - t.at > THREAD_IDLE_MS) return null;
  const said = messages.filter((m) => (m.text ?? "").trim());
  if (said.length <= t.sent.length) return null;
  for (let i = 0; i < t.sent.length; i++) if (keyOf(said[i]) !== t.sent[i]) return null;
  const rest = said.slice(t.sent.length);
  const from = rest.findIndex((m) => m.role === "user");
  return from >= 0 ? rest.slice(from) : null;
}

/** The new part of a conversation the CLI already holds. */
function continuePromptOf(rest: ChatCall["messages"]): string {
  return [
    `Since your last answer:\n\n${rest.map(line).join("\n\n")}`,
    "Answer the person's last message, carrying on this conversation: reply with the answer only, in their language.",
  ].join("\n\n---\n\n");
}

/** What stands in for Autora's tool briefing where the CLI is handed none of the tools it describes (a turn with no bridge). */
const NO_BRIDGE = "In this run you have your own tools for files and commands, and none of Autora's (its windows, browser, " +
  "memory tools, agents). The memories and notes above and below are yours to use; when something needs one of Autora's " +
  "windows, say so plainly rather than pretending to have done it.";

/** The instructions without the tool briefing (server.ts systemInstructionFor puts it in <tools_briefing> tags): about
    8,000 tokens describing tools a CLI given no bridge cannot call, read before every Gemini answer on agy. The memory
    index, what was recalled and the rules are outside the tags and stay. */
function withoutBriefing(system: string): string {
  return system.replace(/<tools_briefing>[\s\S]*?<\/tools_briefing>/, NO_BRIDGE);
}

/** Autora's own question to the CLI (call.background): put as a task to answer in words. A chat prompt made the CLI act on
    what the question was about -- asked which memory bears on "deploy the shop", Claude Code set about deploying it. */
function backgroundPromptOf(call: ChatCall): string {
  const said = call.messages.filter((m) => (m.text ?? "").trim()).map((m) => m.text).join("\n\n");
  return [
    "This is not a chat message and nobody is waiting on an action. It is a request from the Autora program for an answer in " +
      "text. Do not use any tools, do not run or change anything, and do not act on what the text below describes: answer " +
      "exactly as the instructions say, and nothing else.",
    said,
  ].join("\n\n---\n\n");
}

/** What the CLI is told about Autora's tools, which reach it under its own names for an MCP server's: the instructions above
    name them as Autora calls them. */
function bridgeNote(id: "claude" | "gemini", tools: string[]): string {
  const named = id === "claude" ? "mcp__autora__<name>"
    /* agy calls an MCP server's tools through its call_mcp_tool, by server and tool name. */
    : cliPath("agy") ? `call_mcp_tool with ServerName "autora" and ToolName <name>` : "the autora server's <name>";
  return [
    "## Autora's own tools, in this chat",
    `You are answering in Autora, and its own tools are yours as an MCP server named "autora" (called as ${named}): ${tools.join(", ")}.`,
    "Use them for anything the person should see in Autora -- a document, a sheet, a deck, a PDF, a picture, music, a 3D model, a " +
      "game, the board, the browser, the app preview -- exactly as the instructions above describe each tool. Your own tools " +
      "(files, shell) are for the folder you are in. A tool these instructions name that is not in the list above is called " +
      "through autora_tool, by its name, with its arguments.",
  ].join("\n");
}

/** The status a CLI failure is raised with. The turn retries a null status (a network blip) and the transient ones, so a
    failure that would only fail again gets a status that is neither: a lapsed sign-in is 401, a missing CLI 501. Each retry
    is a whole CLI run, and five of them made a signed-out chat wait a minute to say so. A timeout is already ten minutes of
    waiting, and a CLI that failed some other way (it crashed, it said why) fails the same way again: retried five times,
    one stuck answer kept the chat silent for most of an hour (the person, 2026-12-13: "subscription AIs are extremely slow
    to respond, if they do at all"), so both are said at once instead. Only a vendor's rate limit is worth waiting out. */
export function statusOf(reason: string): number {
  if (reason === "rate_limit") return 429;
  if (reason === "timeout") return 408;
  if (reason === "auth") return 401;
  if (reason === "not_installed") return 501;
  return 422;
}

export async function streamCli(call: ChatCall, onDelta: (text: string) => void): Promise<ChatTurn> {
  /* The wrapper is the way to the CLI, not the CLI: with none behind it every turn would fail, so it is refused here rather
     than four times over by the retry. The same check the wrapper itself makes (vendorReady): Gemini runs on agy where the box
     has it and on the image's gemini otherwise, and asking for agy alone refused every Gemini turn on a box without it. */
  const id = call.provider === "claude-cli" ? "claude" : "gemini";
  const ready = vendorReady(id);
  if (!ready.ok) throw new ProviderError(ready.detail, statusOf("not_installed"));
  /* Every CLI is handed Autora's tools when the turn offers them: Claude Code and gemini in a config of their own for the run,
     Antigravity's agy through its global MCP file and a private file for the run (server/delegates/gemini-call.mjs). agy
     used to be given none, and Gemini told the person it had no tools for a document, the browser or the board. */
  const bridged = Boolean(call.bridge);
  const noThinking = id === "claude" && call.thinking === "off";
  /* A turn is one answer, not a job: no file is edited under the person's feet by a chat message. The wrapper's own timeout
     is the backstop; the signal is the person pressing Stop. */
  const seconds = Math.round(Math.max(30_000, Number(process.env.AUTORA_CLI_TIMEOUT_MS) || 600_000) / 1000);
  const cwd = call.cwd || process.env.AUTORA_CLI_CWD || path.join(process.env.AUTORA_HOME || stateDir(), "work", "agy-scratch");
  /* Claude Code, and Gemini on agy, keep the chat's conversation between turns (above); background questions and other
     wrappers start afresh. */
  const keeps = vendorKeepsConversation(id) && !call.background && Boolean(call.thread);
  const held = keeps ? threads.get(call.thread!) : undefined;
  const rest = keeps ? continuation(held, id, call.messages, cwd, bridged) : null;
  /* Gemini on Antigravity's agy: one long-lived process per chat instead of a fresh CLI every message (server/llm-warm.ts).
     The process keeps the conversation itself, so a carried-on turn sends only what is new, and the vendor's prompt cache
     warms on the next turn. It needs nothing from the wrapper (it runs agy itself), so it is gated on agy being installed
     rather than on vendorKeepsConversation, which is false where AUTORA_GEMINI_CLI names a wrapper of the box's own.
     Anything the warm process cannot do (a wrapper the person pointed at something else, Google's gemini, a background
     question) falls through to the wrapper below. */
  const warm = id === "gemini" && !call.background && Boolean(call.thread) && warmReady() && !(process.env.AUTORA_GEMINI_CLI ?? "").trim();
  if (warm) {
    /* The warm process keeps its own conversation, so the thread map is only needed to know what is new: it is looked up
       here rather than through keeps, which is false when the wrapper is one the box wrote. */
    const warmHeld = threads.get(call.thread!);
    const warmRest = continuation(warmHeld, id, call.messages, cwd, bridged);
    const system = bridged && call.bridge?.tools.length ? `${call.system}\n\n${bridgeNote(id, call.bridge.tools)}`
      : !bridged ? withoutBriefing(call.system) : call.system;
    const turn = await warmTurn({
      key: call.thread!,
      prompt: warmRest ? continuePromptOf(warmRest) : promptOf(call),
      fullPrompt: promptOf(call),
      cwd,
      model: call.model || undefined,
      write: !call.readOnly,
      system,
      ...(bridged && call.bridge ? { bridge: { url: call.bridge.url, token: call.bridge.token } } : {}),
      onDelta,
      onStep: (text) => call.onStep?.(text),
      signal: call.signal,
      timeoutMs: seconds * 1000 + 15_000,
    });
    if (turn.ok && turn.text.trim()) {
      threads.set(call.thread!, {
        id: turn.session || held?.id || "",
        cli: id,
        sent: call.messages.filter((m) => (m.text ?? "").trim()).map(keyOf),
        cwd, bridged, at: Date.now(),
      });
      return {
        text: turn.text.trim(),
        calls: [],
        usage: { input: turn.usage?.input_tokens ?? 0, output: turn.usage?.output_tokens ?? 0, estimated: true },
      };
    }
    /* The process could not answer (it died, it was stopped, it hit a limit): the wrapper below is asked once, from
       scratch, rather than the chat getting nothing. */
    if (call.signal?.aborted) throw new ProviderError(turn.message || "stopped", statusOf(turn.reason ?? "other"));
  }
  /* "resume": carry the conversation on; "start": a new one under a new id; "plain": no kept conversation, the old way. */
  const run = (how: "resume" | "start" | "plain") => {
    /* agy names a new conversation itself (its conversation_id, handed back as the run's session): only Claude Code is
       given one. */
    const session = how === "resume" ? held!.id : how === "start" && id === "claude" ? randomUUID() : "";
    const fresh = how !== "resume";
    return { session, out: runVendor({
    id,
    ...(how === "resume" ? { resume: session } : session ? { session } : {}),
    prompt: call.background ? backgroundPromptOf(call) : fresh ? promptOf(call) : continuePromptOf(rest!),
    system: bridged && call.bridge?.tools.length ? `${call.system}\n\n${bridgeNote(id, call.bridge.tools)}`
      : !bridged && !call.background ? withoutBriefing(call.system) : call.system,
    ...((bridged && call.bridge) || noThinking || call.askFirst ? {
      env: {
        ...(bridged && call.bridge ? { AUTORA_BRIDGE_URL: call.bridge.url, AUTORA_BRIDGE_TOKEN: call.bridge.token } : {}),
        /* A chat in Ask mode: the wrapper lets the CLI edit but not run its own commands (claude-call.mjs, gemini-call.mjs). */
        ...(call.askFirst ? { AUTORA_ASK_FIRST: "1" } : {}),
        /* Claude Code's own switch for thinking: none at all on a turn that wants none (a model that cannot stop thinking
           keeps its least effort, below). */
        ...(noThinking ? { MAX_THINKING_TOKENS: "0" } : {}),
      },
    } : {}),
    /* The chat's own folder, the one its windows, code cards and Artifacts read: a CLI working in a scratch folder built
       things nobody could see. A scratch folder only when no chat names one (/data/work/agy-scratch in the container). */
    cwd,
    /* It works: a chat turn may read, write and run things, the same hands a delegate has. Autora's own background work
       only reads: it is a question, and the wrapper then allows nothing that changes anything. */
    write: !call.background && !call.readOnly,
    timeoutArg: `${seconds}s`,
    hardTimeoutMs: seconds * 1000 + 15_000,
    model: call.model || undefined,
    /* A turn Autora answers without thinking (small talk, the voice) is asked for the least effort: the CLI thinks by default,
       and that wait is most of what a short answer costs. */
    effort: call.effort || (call.thinking === "off" ? "low" : undefined),
    // The wrapper's own streaming contract is what makes the answer arrive as it is written.
    onDelta,
    /* One step per tool call: the wrapper says each call twice (a status line and a tool line), and runVendor already turns
       the tool line into a finished step, so the status is not repeated into the chat. */
    onStep: (text) => call.onStep?.(text),
    signal: call.signal,
  }) };
  };
  let how: "resume" | "start" | "plain" = !keeps ? "plain" : rest ? "resume" : "start";
  /* A warm turn that fell through already sent its words to the chat: the wrapper's own answer would be a second one. */
  let attempt = run(how);
  let out = await attempt.out;
  /* A conversation that could not be carried on (Claude Code no longer has it), or a Claude Code too old to keep one, is asked
     again the step before: a resume as a new conversation with the whole chat, a new one as the plain run every turn used
     to be. Never a failed turn for want of a resume -- and only for a failure about the conversation itself: a crash, a
     stop, a sign-in, a limit or a timeout would only happen again, and each run is a whole CLI start. */
  const aboutSession = (o: typeof out) => !o.ok && !o.text.trim() && !call.signal?.aborted &&
    (o.reason === "other" || o.reason === null) && /session|conversation|resume|unknown option|no such option/i.test(o.message);
  while (how !== "plain" && aboutSession(out)) {
    threads.delete(call.thread!);
    how = how === "resume" ? "start" : "plain";
    attempt = run(how);
    out = await attempt.out;
  }
  if (keeps) {
    const kept = out.session || attempt.session;
    if (out.ok && out.text.trim() && how !== "plain" && kept) {
      threads.set(call.thread!, {
        id: kept, cli: id,
        sent: call.messages.filter((m) => (m.text ?? "").trim()).map(keyOf),
        cwd, bridged, at: Date.now(),
      });
    } else {
      /* Whatever half-happened in it, the next turn starts clean. */
      threads.delete(call.thread!);
    }
  }
  if (!out.ok || !out.text.trim()) {
    throw new ProviderError(out.message || `${call.provider} stopped without an answer.`, statusOf(out.reason ?? "other"));
  }
  return {
    text: out.text.trim(),
    calls: [],
    // The CLI reports no token counts we can trust, and nothing here is billed: the turn is marked estimated.
    usage: { input: out.usage?.input_tokens ?? 0, output: out.usage?.output_tokens ?? 0, estimated: true },
  };
}
