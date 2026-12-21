/**
 * The fixed numbers and the one extra tool of a turn (server/turn/*): limits read once from the environment at start,
 * and talk mode's think_longer.
 */
import { effortFromEnv } from "../modelcall";

/** Thinking costs tokens and seconds before a single word appears. This is a
    console you watch, so the default is off; set GEMINI_THINKING_BUDGET to a
    token count (or -1 for "let the model decide") to trade speed for depth. */
export const THINKING_BUDGET = (() => {
  const raw = (process.env.GEMINI_THINKING_BUDGET || "").trim();
  if (!raw) return 0;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : 0;
})();

/** Output tokens per step of the agent loop. 2048 was too few: a tool call
    that writes a file carries the whole file in its arguments, and one cut off
    at the limit either ran with no arguments or ended the turn. A model that
    refuses this much is retried at FALLBACK_OUTPUT_TOKENS. */
export const MAX_OUTPUT_TOKENS = (() => {
  const n = Number.parseInt((process.env.AUTORA_MAX_OUTPUT_TOKENS || "").trim(), 10);
  return Number.isFinite(n) && n >= 256 ? n : 8192;
})();
/* How long after a turn the next may carry its tool work on: inside the vendor's prompt-cache lifetime (five minutes,
   or the hour with AUTORA_CACHE_TTL=1h), with a margin so the first request still lands while the cache holds. */
export const CARRY_MS = ((process.env.AUTORA_CACHE_TTL || "").trim() === "1h" ? 60 : 5) * 60_000 - 45_000;
/** Tools that keep the work's records rather than do the work: a round of only these is told so (see the loop). */
export const BOOKKEEPING = new Set(["todo", "requirements", "ledger", "set_mode"]);
/* How hard the main model thinks (server/modelcall.ts effortFromEnv): AUTORA_EFFORT, read once. */
export const MAIN_EFFORT = effortFromEnv();

/** How many times in a row a turn is told to carry on after a step came back
    empty or cut off, before it is allowed to end there. */
export const MAX_NUDGES = 3;

/** A subscription CLI's tool step that may have changed files (Claude Code's Write/Edit/Bash, Gemini's write_file/replace/
    run_shell_command, agy's own names): after one, the chat's folder is looked at for what it wrote. */
export const CLI_WRITES = /^(?:Write|Edit|MultiEdit|NotebookEdit|Bash|write_file|replace|edit|run_shell_command|write_to_file|replace_file_content|run_command)\b/i;

/** Steps between two looks at memory for what the agent is doing (see WorkRecall in server/turn/recall.ts), and how long one may take. */
export const WORK_RECALL_EVERY = 4;
export const WORK_RECALL_MS = 30_000;

/**
 * The one tool talk mode's fast model has that nothing else does: handing the
 * turn to the model that can think.
 *
 * A spoken question wants its first word now, and a reasoning model spends the
 * whole of that wait thinking -- measured against DeepSeek, roughly half a
 * second against a second or two, and on anything worth a sentence the
 * thinking ate the entire output budget before a word was said. So live voice
 * answers with the fast model, and the fast model is the wrong one for
 * anything that takes more than a breath: a file to read, a command to run, a
 * fact to check, several steps to join up.
 *
 * Rather than have it guess, it calls this. The turn carries straight on in
 * the same conversation with the provider's main model doing the work, and the
 * fast model keeps talking throughout: everything the reasoning model says and
 * does is read to the fast model, which says it in its own words, so the person
 * hears progress instead of silence, and hears the answer in the same voice it
 * has been hearing all along.
 */
export const THINK_LONGER = {
  name: "think_longer",
  description:
    "Hand this to the slower reasoning model, which can think, use tools and take several " +
    "steps. Call it whenever the answer is not something you are sure of in one breath: it " +
    "needs a file, a command, a search, a calculation, something checked, or more than a " +
    "couple of sentences. Say one short line first about what you are looking into -- that " +
    "line is the first thing the person hears -- then call it and stop: you will be given " +
    "everything the reasoning model says and does, and you are the one who says the answer " +
    "once it is finished. Call it instead of answering; never answer and then call it.",
  parameters: {
    type: "object" as const,
    properties: {
      task: {
        type: "string",
        description: "What needs working out or looking up, in one line.",
      },
    },
    required: [] as string[],
  },
};
