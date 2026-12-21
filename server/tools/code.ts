/**
 * The shell and the code tools: terminal, research (the sub-agent), edit_file, code_search and read_file.
 * Part of TOOL_HANDLERS in server/tools.ts, which spreads this list into the one map runTool looks up.
 */
import { searchCode } from "../codesearch";
import { makesTimerOrWake, waitsInside } from "../guard";
import { readFile } from "../readfile";
import path from "node:path";
import { TIMER_REFUSAL, runCommand, terminalDir, toolSettings, type ToolHandler } from "../tools";

/** Why a command that only waits is refused, and what to do instead. */
const WAIT_REFUSAL = (seconds: number) =>
  `That command only waits ${seconds} seconds. A long wait is killed in this terminal -- the shell is OOM-killed before it ends -- ` +
  "and until then it holds the turn open and prints nothing. Start the slow work with run_background: it keeps going after the " +
  "turn ends and you read it with background_output on your next turn. For something that has to happen at a time, make a " +
  "schedule. A wait of 10 seconds or less is fine, and so is a sleep inside a longer command.";

/** Places read_file reads in one call (files). */
const MAX_READS = 8;

export const codeHandlers: [string[], ToolHandler][] = [
  // ------------------------------------------------------- terminal --
  [["terminal"], async (_spec, args, ctx) => {
    const settings = toolSettings().terminal;
    const command = String(args.command ?? "").trim();
    if (!command) return { ok: false, summary: "No command was given." };
    const timer = makesTimerOrWake(command);
    if (timer) return { ok: false, summary: TIMER_REFUSAL(timer) };
    const waited = waitsInside(command);
    if (waited) return { ok: false, summary: WAIT_REFUSAL(waited) };
    const asked = String(args.cwd ?? "").trim();
    const base = terminalDir();
    const cwd = asked ? path.resolve(base, asked) : base;
    return await runCommand(command, cwd, settings.timeout, ctx);
  }],
  [["research"], async (_spec, args, ctx) => {
    if (!ctx.research) return { ok: false, summary: "A research worker cannot start another one. Answer from what you can look at yourself." };
    const many = (Array.isArray(args.questions) ? args.questions : []).map((q: unknown) => String(q ?? "").trim()).filter(Boolean).slice(0, 3);
    const one = String(args.question ?? "").trim();
    if (one && !many.includes(one)) many.unshift(one);
    const questions = many.slice(0, 3);
    if (questions.length === 0) return { ok: false, summary: "Say what to find out: question, or questions for several at once." };
    if (questions.length === 1) {
      return { ok: true, summary: await ctx.research(questions[0]), preview: "research report" };
    }
    /* Separate workers, at the same time: each has a clean context, so they
       cannot step on one another, and the wait is the slowest one, not the sum. */
    const reports = await Promise.all(questions.map((q: string) => ctx.research!(q).catch((err: Error) => `The worker failed: ${String(err.message).split("\n")[0]}`)));
    return {
      ok: true,
      summary: reports.map((r, i) => `Question ${i + 1}: ${questions[i]}\n${r}`).join("\n\n---\n\n"),
      preview: `${questions.length} research reports`,
    };
  }],
  [["edit_file"], async (_spec, args, ctx) => {
    if (!ctx.code) return { ok: false, summary: "There is no folder to edit files in, in this chat." };
    const r = await ctx.code.edit({
      path: String(args.path ?? ""),
      edits: Array.isArray(args.edits) ? args.edits.map((e: any) => ({ old: String(e?.old ?? ""), new: String(e?.new ?? ""), all: e?.all === true })) : undefined,
      content: typeof args.content === "string" ? args.content : undefined,
      overwrite: args.overwrite === true,
    });
    return { ok: r.ok, summary: r.summary, preview: r.ok ? (r.wrote?.created ? "created a file" : "edited a file") : "not written" };
  }],
  [["code_search"], async (_spec, args, _ctx) => {
    const where = String(args.path ?? "").trim();
    const found = searchCode({
      root: where ? path.resolve(terminalDir(), where) : terminalDir(),
      query: String(args.query ?? ""),
      mode: args.mode === "exact" || args.mode === "regex" ? args.mode : "ranked",
      glob: typeof args.glob === "string" ? args.glob : undefined,
      caseSensitive: args.case_sensitive === true,
      max: typeof args.max === "number" ? args.max : undefined,
    });
    return { ok: found.ok, summary: found.text, preview: found.ok ? `${found.files} files searched` : "no search" };
  }],
  [["read_file"], async (_spec, args, ctx) => {
    const one = (a: Record<string, any>) => readFile(
      { path: String(a?.path ?? ""), start: a?.start, end: a?.end, outline: a?.outline === true, symbol: typeof a?.symbol === "string" ? a.symbol : undefined },
      { root: terminalDir(), protect: ctx.protectedPaths ?? [] },
    );
    /* Several places in one call: one round instead of one per file. Each says its own failure; at most eight. */
    if (Array.isArray(args.files) && args.files.length > 0) {
      const asked = args.files.slice(0, MAX_READS);
      const read = asked.map(one);
      const left = args.files.length - asked.length;
      return {
        ok: read.some((r) => r.ok),
        summary: read.map((r) => r.text).join("\n\n") + (left > 0 ? `\n\n(${left} more not read: at most ${MAX_READS} in one call.)` : ""),
        preview: `${read.filter((r) => r.ok).length} of ${asked.length} read`,
      };
    }
    const r = one(args);
    return { ok: r.ok, summary: r.text, preview: r.ok ? String(args.path ?? "") : "not read" };
  }],
];
