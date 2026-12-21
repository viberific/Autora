/**
 * Long-running commands: run_background, background_jobs, background_output and background_stop.
 * Part of TOOL_HANDLERS in server/tools.ts, which spreads this list into the one map runTool looks up.
 */
import { describe as describeJob, findJob, listJobs, readTail, startJob, stopJob } from "../background";
import { makesTimerOrWake } from "../guard";
import path from "node:path";
import { TIMER_REFUSAL, terminalDir, type ToolHandler } from "../tools";

/** The skill library (server/skills.ts), as the agent uses it. Any agent may use or write any skill; who wrote what is kept. */
/** The longest background_output waits for a job to end, and how often it looks. */
const MAX_JOB_WAIT_S = 120;

const JOB_POLL_MS = 500;

export const backgroundHandlers: [string[], ToolHandler][] = [
  // --------------------------------------------------- background --
  [["run_background"], async (_spec, args, ctx) => {
    const command = String(args.command ?? "").trim();
    if (!command) return { ok: false, summary: "No command was given." };
    const timer = makesTimerOrWake(command);
    if (timer) return { ok: false, summary: TIMER_REFUSAL(timer) };
    const asked = String(args.cwd ?? "").trim();
    const cwd = asked ? path.resolve(terminalDir(), asked) : terminalDir();
    const started = startJob({ command, cwd, note: String(args.note ?? ""), session: ctx.session });
    if (!started.job) return { ok: false, summary: started.error ?? "It did not start." };
    const job = started.job;
    return {
      ok: true,
      summary:
        `Started ${job.id} in the background, running: ${command}\n` +
        `Working directory: ${cwd}\n` +
        `Its output is going to ${job.log}.\n` +
        "Nothing is waiting for it: this turn is free to carry on, and the " +
        `next turn is told how it ended. Read it with background_output ${job.id}.`,
      preview: `background ${job.id}`,
    };
  }],
  [["background_jobs"], async (_spec, _args, _ctx) => {
    const list = listJobs();
    if (list.length === 0) {
      return {
        ok: true,
        summary: "No background commands. Start one with run_background.",
        preview: "no background jobs",
      };
    }
    const lines = list.map((j) => {
      const tail = j.last.trim();
      return tail ? `- ${describeJob(j)} Last line: ${tail}` : `- ${describeJob(j)}`;
    });
    return {
      ok: true,
      summary: ["Background commands, newest first:", ...lines].join("\n"),
      preview: `${list.length} background job(s)`,
    };
  }],
  [["background_output"], async (_spec, args, ctx) => {
    const id = String(args.id ?? "").trim();
    if (!id) return { ok: false, summary: "No job id was given." };
    let job = findJob(id);
    if (!job) {
      return {
        ok: false,
        summary: `There is no background job ${id}. background_jobs lists the ones there are.`,
      };
    }
    /* Waiting here, not in a loop of calls: the logs had 215 background_output calls repeated exactly and streaks of
       up to seven polls (often with a sleep between), each a model round trip that only learned "still running".
       It returns as soon as the job ends, or when the time is up, or when the turn is stopped. */
    const waitFor = Math.min(Math.max(Number(args.wait ?? 0) || 0, 0), MAX_JOB_WAIT_S);
    let waited = 0;
    if (waitFor > 0 && job.state === "running") {
      const until = Date.now() + waitFor * 1000;
      const started = Date.now();
      while (Date.now() < until && !ctx.cancelled()) {
        await new Promise((r) => setTimeout(r, JOB_POLL_MS));
        job = findJob(id) ?? job;
        if (job.state !== "running") break;
      }
      waited = Math.round((Date.now() - started) / 1000);
    }
    const wanted = Math.min(Math.max(Number(args.lines ?? 40) || 40, 1), 500);
    const text = readTail(job, 200_000).replace(/\s+$/, "");
    const rows = text.split("\n");
    const shown = rows.slice(-wanted).join("\n");
    const omitted = rows.length > wanted ? `\n[${rows.length - wanted} earlier line(s) not shown]\n` : "\n";
    return {
      ok: job.state === "running" || job.exit === 0,
      exitCode: job.exit ?? undefined,
      summary:
        `${describeJob(job)}\n` +
        (job.state === "running"
          ? `(still running${waited ? ` after ${waited}s of waiting` : ""}: this is what it has printed so far${waitFor ? "" : "; pass wait (seconds) to wait for it to end in one call"})\n`
          : waited ? `(ended while waiting, after ${waited}s)\n` : "") +
        omitted + (shown || "(nothing printed)"),
      preview: `${job.id} · ${job.state}${job.exit === null ? "" : ` · exit ${job.exit}`}`,
    };
  }],
  [["background_stop"], async (_spec, args, _ctx) => {
    const id = String(args.id ?? "").trim();
    if (!id) return { ok: false, summary: "No job id was given." };
    const stopped = stopJob(id);
    return { ok: stopped.ok, summary: stopped.message };
  }],
];
