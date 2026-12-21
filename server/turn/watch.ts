/**
 * What a step's result meets before the model reads it (server/turn/handle.ts): whose fault a failure was, the loop
 * watch and the error budget, a scheduled run's own budget, and what memory holds about where the step went.
 */
import { keepBudget } from "../budgetstore";
import { dayKey } from "../billing";
import { stripAnsi } from "../context";
import { classifyFailure, recordHarnessIssue } from "../harnesslog";
import { describe as describeCall } from "../loopwatch";
import { recordModelSignal, type Signal } from "../modelscore";
import { looksOnly } from "../modes";
import { recordToolFeed } from "../state";
import { recordOutcome, targetOf } from "../toolhealth";
import type { TurnRun } from "./run";

/* Which fields a refused call arrived with -- names only, never values -- and which model wrote it, so a refusal
   like "needs a title" with a title supplied (docs/improvements/memory-write-named-fields-stripped.md) says
   whether the field was lost before the tool or by it. */
export function receivedOf(run: TurnRun, args: Record<string, unknown> | undefined) {
  const { speaking } = run;
  return {
    received: Object.keys(args ?? {}),
    ...(speaking ? { model: `${speaking.provider}/${speaking.model}` } : {}),
  };
}

/**
 * Whose fault a failed step was, said on the step and written down where it belongs (server/harnesslog.ts): the
 * model's own mistake counts against the model that made it (server/modelscore.ts) and is marked "learned" in the
 * chat; a harness failure goes to the harness log, never to the model's score, and is marked to be fixed; an unclear
 * one is neither. `mistake` names the model's mistake when the step itself already knows it.
 */
export function faultOf(
  run: TurnRun, tool: string, text: string, mistake?: { signal: Signal; reason: string },
): { fault?: { kind: "harness" | "model"; reason: string; issue?: string } } {
  const { session, speaking, route } = run;
  if (session.incognito) return {};
  if (mistake) {
    recordModelSignal(speaking?.provider, speaking?.model, mistake.signal, { gear: route.gear });
    return { fault: { kind: "model", reason: mistake.reason } };
  }
  const sorted = classifyFailure(tool, text);
  if (sorted.fault === "harness") {
    const issue = recordHarnessIssue(tool, sorted.reason, stripAnsi(text));
    return { fault: { kind: "harness", reason: sorted.reason, issue: issue.id } };
  }
  if (sorted.fault === "model") {
    recordModelSignal(speaking?.provider, speaking?.model, "bad_args", { gear: route.gear });
    return { fault: { kind: "model", reason: sorted.reason } };
  }
  return {};
}

/** Run a call's result past the loop watch before the model reads it. */
export function watched(run: TurnRun, name: string, args: unknown, ok: boolean, raw: string, shown: string): string {
  const { session, mind, watch, errors } = run;
  // What this tool costs in the prompt, for the Billing page's tally.
  recordToolFeed(name, Math.ceil(shown.length / 4), dayKey(Math.floor(Date.now() / 1000)).slice(0, 7));
  /* Where the call was aimed: one site that refuses the browser is
     not the browser failing, and one command that fails is not the
     terminal. The page the browser is on is what a click or a read
     with no URL of its own was acting on. */
  recordOutcome(name, ok, stripAnsi(raw), {
    target: targetOf(name, (args ?? {}) as Record<string, any>, run.host.pageOf(session.id)),
  });
  const verdict = watch.record(name, args, ok, raw);
  /* Something moved: a change was made, or the plan or the notes were
     rewritten. Rounds without one are what the stall note counts. */
  if (ok && (!looksOnly(name, (args ?? {}) as Record<string, any>) || name === "todo" || name === "ledger" || name === "requirements")) watch.advance();
  if (verdict.log) run.emit("system.log", "system", { message: verdict.log });
  if (verdict.stop) run.loopStop = verdict.stop;
  const budget = errors.record(
    name, describeCall(name, args), ok, stripAnsi(raw),
  );
  if (budget.stop && !run.loopStop) run.loopStop = budget.stop;
  /* What the stop taught outlasts the chat: written down as a provisional
     memory, so the next one does not walk the same dead end. It is
     confirmed or dropped by the same use-and-doubt the others are. */
  if (budget.stop && !session.incognito) {
    const lesson = errors.deadEnd(name, stripAnsi(raw));
    run.deadEndKept = lesson !== null;
    if (lesson) {
      const { record, action } = mind.write({
        ...lesson, kind: "fact", status: "provisional",
        source_session: session.id, source_seq: session.seqCounter,
      });
      run.emit("memory.write", "agent", { id: record.id, title: record.title, kind: record.kind, action });
    }
  }
  // Kept, so "try again" after a stop does not start from nothing.
  if (!session.incognito) keepBudget(session.id, errors.snapshot());
  /* A scheduled run has a budget of its own, so one job that has begun
     to chew through a session is stopped here rather than left to
     finish. A turn the person is having is never stopped this way. */
  if (!run.loopStop) run.loopStop = run.host.automationOverRun(session.id);
  const known = run.recall.site(name, args);
  const working = run.recall.work(name, args);
  return [shown, verdict.note, budget.note, known, working].filter(Boolean).join("\n\n");
}
