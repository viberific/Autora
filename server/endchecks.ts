/**
 * The checks a turn passes before it may end (docs/REVIEW-2026-12.md R17.3: the first piece out of runTurn; the loop that asks is server/turn/rounds.ts).
 *
 * When the agent stops calling tools and says it is finished, four things can send it back, in this order, each at
 * most as often as noted:
 *   1. its to-do list still has open items (once a turn);
 *   2. something the person asked is not accounted for (once a turn);
 *   3. it changed files and the person named a check for their project: the check runs here, in plain code, and a
 *      failure goes back to it ("done" is not the model's word to give), up to the runs the person allowed;
 *   4. it changed code the app window shows, and the page's console has errors since (twice a turn).
 * None of them runs for a turn that was stopped or that only talked, and only while building, not planning.
 */
import { finishAudit, latestRequirements } from "./requirements";
import type { AutoraEvent } from "./session-types";
import { latestTodos, unfinishedTodos } from "./todos";
import { checkLine, failedNote, previewNote, previewProblems, type CheckResult, type ProjectCheck } from "./verify";

/** How many times the app window's console is looked at in one turn. */
const PREVIEW_LOOKS = 2;
/** Time for the page to run the change before its console is read. */
const PREVIEW_SETTLE_MS = 900;

/** What the checks remember across the rounds of one turn. A tool call that writes marks `changedSinceCheck` and
    `previewSince` (server/turn/handle.ts); the project check after a finished to-do item reads and updates the same
    fields. */
interface EndCheckState {
  todoAsked: boolean;
  requirementsAsked: boolean;
  /** Files changed since the project check last ran. */
  changedSinceCheck: boolean;
  /** How many times the project check has run at the end of this turn. */
  checkRuns: number;
  /** What the last failed check printed, so a repeat of the same failure is said as one. */
  lastCheckOutput?: string;
  /** When the agent last changed something the app window shows (ms), or 0. */
  previewSince: number;
  previewLooks: number;
}

export function endCheckState(): EndCheckState {
  return { todoAsked: false, requirementsAsked: false, changedSinceCheck: false, checkRuns: 0, previewSince: 0, previewLooks: 0 };
}

export interface EndCheckDeps {
  /** The chat's log: the to-do list and the asks are read from it. */
  events: readonly AutoraEvent[];
  /** The work mode is building (not planning). */
  building: boolean;
  /** A tool ran this turn. */
  ranSomething: boolean;
  /** Said out loud in live voice: no project check or console look, which would hold the conversation. */
  spoken: boolean;
  /** The terminal is among this turn's tools (the project check is a command). */
  hasTerminal: boolean;
  stopped: () => boolean;
  /** The project check for this turn, if the person named one. */
  checkNow: () => ProjectCheck | null;
  execCheck: (check: ProjectCheck) => Promise<CheckResult>;
  /** The app window's console and server, while the window is open. */
  preview: () => { console: readonly { kind: "error" | "warn"; text: string; ts: number }[]; serverDown: { exit?: number | null; last?: string } | null } | null;
  /** A line for the Logs page (and, unless quiet, the thread's status). */
  log: (line: { message: string; quiet?: boolean; activity?: string }) => void;
  wait?: (ms: number) => Promise<void>;
}

/**
 * What to send the agent back with before the turn may end, or null when it may end. Called when the agent's reply had
 * no tool calls and was not cut off; changes `state` as each check is used.
 */
export async function sendBackFor(state: EndCheckState, d: EndCheckDeps): Promise<string | null> {
  const wait = d.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  /* The work ran, but the list still says it has not. Never while planning, where every item is still to do on
     purpose. A turn that only talked is not asked. */
  if (!state.todoAsked && d.ranSomething && !d.stopped() && d.building) {
    const open = unfinishedTodos(latestTodos(d.events));
    if (open) {
      state.todoAsked = true;
      /* In the background: the Logs page has it, the thread does not, and the line under the thread says what is
         happening. Nobody has to answer it, so it is not a bubble. */
      d.log({
        message: "The to-do list still had open items as the turn ended; asked the agent to bring it up to date.",
        quiet: true, activity: "Finishing the to-do list",
      });
      return open;
    }
  }
  /* The asks the person made, and whether each was met: finish it, or say it is done and how it was checked, or drop
     it with the reason. The audit is what stops an ask the plan never mentioned from being quietly skipped. */
  if (!state.requirementsAsked && d.ranSomething && !d.stopped() && d.building) {
    const audit = finishAudit(latestRequirements(d.events));
    if (audit) {
      state.requirementsAsked = true;
      d.log({
        message: "Some of what was asked was not marked done as the turn ended; asked the agent to account for it.",
        quiet: true, activity: "Checking every ask is done",
      });
      return audit;
    }
  }
  /* The person's own check for their project, run when the agent has changed things. A failure sends it back to fix
     it, up to the number of runs the person allowed. */
  const check = state.changedSinceCheck ? d.checkNow() : null;
  if (check && state.checkRuns < check.tries && !d.stopped() && !d.spoken && d.building && d.hasTerminal) {
    state.changedSinceCheck = false;
    state.checkRuns += 1;
    const checked = await d.execCheck(check);
    d.log({ message: checkLine(checked, state.checkRuns, check.tries) });
    if (!checked.ok && !d.stopped()) {
      const note = failedNote(checked, state.checkRuns, check.tries, state.lastCheckOutput);
      state.lastCheckOutput = checked.output;
      return note;
    }
  }
  /* With no setting: the agent changed code the app window is showing. The page's own console is the check -- an
     exception or a failed request since the change is something the agent has not seen. */
  if (state.previewSince > 0 && d.preview() && state.previewLooks < PREVIEW_LOOKS && !d.stopped() && !d.spoken && d.building) {
    const since = state.previewSince;
    state.previewSince = 0;
    state.previewLooks += 1;
    await wait(PREVIEW_SETTLE_MS);
    const shown = d.preview();
    if (!shown) return null; // closed while the page settled: nothing to read
    const problems = previewProblems(shown.console, since, shown.serverDown);
    if (problems.length === 0) {
      d.log({ message: "Looked at the app window after the change: the page's console is clean." });
    } else if (!d.stopped()) {
      d.log({
        message: `The app window reports ${problems.length} error${problems.length === 1 ? "" : "s"} after the change; the agent was sent back to fix ${problems.length === 1 ? "it" : "them"}.`,
      });
      return previewNote(problems, state.previewLooks, PREVIEW_LOOKS);
    }
  }
  return null;
}
