/**
 * A chat turn answered by a subscription CLI instead of an API.
 *
 * The person's Google and Claude subscriptions are signed in on this host already, and the CLIs (Antigravity's `agy`, Claude
 * Code) are what those subscriptions cover. This runs one of them with the conversation as the prompt and streams back what it
 * says, so a chat can be had with a subscription -- no key, no per-token bill -- in place of an API that would be paid for.
 *
 * It is not the API and does not pretend to be one:
 *
 * - The history goes in as text (who said what), not as the vendor's own message objects. The CLI keeps no state between
 *   calls, so every turn is the whole conversation again.
 * - The tools are the CLI's own, not this app's. It reads, writes and runs things on this host with the same hands a delegate
 *   has, and each call is shown in the chat as it happens (the `tool` lines of the contract), so the person watches it work.
 *   Autora's own tool set is not handed over: the CLI cannot drive the windows, the browser or the Organization.
 * - Nothing is billed. Usage is counted, with `estimated` set, so the ledger shows the tokens and prices none of them.
 *
 * The wrapper is the one the delegates use (server/delegates/, its stream contract in server/vendor.ts), so a failure arrives
 * with the same reasons a delegate's does and is raised as a ProviderError with the status that tells the caller whether
 * trying again is worth it.
 */

import path from "node:path";
import { cliPath } from "./clibin";
import { ProviderError, type ChatCall, type ChatTurn } from "./llm";
import { stateDir } from "./state";
import { runVendor, vendorReady } from "./vendor";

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
    name them as Autora calls them. Antigravity's agy is given no bridge, so it is told nothing. */
function bridgeNote(id: "claude" | "gemini", tools: string[]): string {
  const named = id === "claude" ? "mcp__autora__<name>" : "the autora server's <name>";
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
  /* Antigravity's agy, where it answers for Gemini, has no way to be handed an MCP server here: it keeps to its own tools. */
  const bridged = Boolean(call.bridge) && !(id === "gemini" && cliPath("agy"));
  const noThinking = id === "claude" && call.thinking === "off";
  /* A turn is one answer, not a job: no file is edited under the person's feet by a chat message. The wrapper's own timeout
     is the backstop; the signal is the person pressing Stop. */
  const seconds = Math.round(Math.max(30_000, Number(process.env.AUTORA_CLI_TIMEOUT_MS) || 600_000) / 1000);
  const out = await runVendor({
    id,
    prompt: call.background ? backgroundPromptOf(call) : promptOf(call),
    system: bridged && call.bridge?.tools.length ? `${call.system}\n\n${bridgeNote(id, call.bridge.tools)}` : call.system,
    ...((bridged && call.bridge) || noThinking ? {
      env: {
        ...(bridged && call.bridge ? { AUTORA_BRIDGE_URL: call.bridge.url, AUTORA_BRIDGE_TOKEN: call.bridge.token } : {}),
        /* Claude Code's own switch for thinking: none at all on a turn that wants none (a model that cannot stop thinking
           keeps its least effort, below). */
        ...(noThinking ? { MAX_THINKING_TOKENS: "0" } : {}),
      },
    } : {}),
    /* The chat's own folder, the one its windows, code cards and Artifacts read: a CLI working in a scratch folder built
       things nobody could see. A scratch folder only when no chat names one (/data/work/agy-scratch in the container). */
    cwd: call.cwd || process.env.AUTORA_CLI_CWD || path.join(process.env.AUTORA_HOME || stateDir(), "work", "agy-scratch"),
    /* It works: a chat turn may read, write and run things, the same hands a delegate has. Autora's own background work
       only reads: it is a question, and the wrapper then allows nothing that changes anything. */
    write: !call.background,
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
  });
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
