/**
 * One turn of the agent, start to end (runTurn in server.ts; every turn reaches it through startTurn): the model and
 * how hard it thinks are chosen (server/turn/run.ts), the rounds run (rounds.ts), and the turn is closed with
 * turn.agent.done, stopped or not, whatever went wrong on the way.
 */
import { cliSignedIn } from "../clibin";
import { signInCliOf } from "../cli-signin";
import type { MemoryGraph } from "../memory";
import { vendorLabel } from "../providers";
import type { Session, TurnOptions, TurnResult } from "../session-types";
import { errorMessage } from "../../src/lib/errors";
import type { TurnHost } from "./host";
import { playRounds } from "./rounds";
import { TurnRun } from "./run";

export async function playTurn(host: TurnHost, session: Session, text: string, opts: TurnOptions): Promise<TurnResult> {
  const result: TurnResult = { ok: false, reply: "", ranSomething: false, stopped: false, error: null, recalled: [] };
  /** Whose mind this turn reads and writes: Autora's, or the agent's own. */
  const mind: MemoryGraph = host.mindForId(session.id);
  /** Whether turn.agent.done has been said, so a late failure says it once. */
  let closed = false;
  try {
    const run = new TurnRun(host, session, text, opts, result, mind);
    if (run.connected) {
      await run.connect();
      await playRounds(run);
    }
    sayWhenSilent(run);

    /* Marked when the turn was cut short, so the next one can tell it was
       left unfinished (see server/resume.ts). */
    run.emit(
      "turn.agent.done", "agent",
      run.stopped() ? { stopped: true }
        : run.loopReason ? { stopped: true, reason: run.loopReason } : {},
    );
    closed = true;
    result.looped = run.loopReason !== null;
    result.rounds = run.rounds;
    result.ranSomething = run.ranSomething;
    result.stopped = run.stopped();
    result.ok = run.connected && !result.error && !result.stopped;
  } catch (err) {
    result.error = errorMessage(err, "") || "Execution error";
    host.emitEvent(session, "system.error", "system", { error: result.error });
    /* The thread reads a turn as running until it sees this, so a turn that
       threw without it showed "working" and a Stop button until the next
       message was sent. */
    if (!closed) host.emitEvent(session, "turn.agent.done", "agent", { failed: true });
  }
  return result;
}

/* Nothing came back -- no provider configured, or the call failed. Say
   something useful rather than leaving the turn blank. */
function sayWhenSilent(run: TurnRun): void {
  const { active, connected, result } = run;
  if (!connected) result.error = active.problem ?? "No model is connected.";
  if (run.streamed !== 0 || run.agentsSpoke) return;
  let reply: string | null;
  let failed = false;
  const signedOut = !connected && signInCliOf(active.provider) ? signInCliOf(active.provider) : null;
  if (!connected && active.held && active.problem) {
    reply = active.problem;
  } else if (signedOut && !cliSignedIn(signedOut)) {
    /* A subscription named for this chat (or in Settings) whose sign-in is gone: said with the sign-in itself under it,
       and it is not tried until the person signs in (clibin.ts noteSignInLapsed). */
    run.emit("system.log", "system", {
      message: active.problem ?? `${vendorLabel(active.provider)} is not signed in.`,
      signin: { provider: active.provider, label: vendorLabel(active.provider) },
    });
    reply = null;
  } else if (!connected) {
    reply =
      "I don't have a model to think with yet, so I can't answer this. Add a " +
      "key for a provider in Settings, then send it again.";
  } else if (run.stopped()) {
    /* A message that arrived while this turn ran has already started the
       next turn: the person is about to read the answer to what they
       typed, and a "Stopped." beside it is the console talking about
       itself. Only a turn the person stopped says so. */
    reply = run.host.running.get(run.session.id)?.superseded ? null : "Stopped.";
  } else if (run.ranSomething) {
    /* Tools ran and the model never wrote a closing word. The work is
       in the transcript above, so point at it rather than inventing a
       summary of it. */
    reply =
      "I finished without writing a summary. What I ran is above, " +
      "with its output.";
  } else {
    /* Nothing ran and nothing was said, which means the model call
       itself failed -- and that failure is already in the log as a
       system error naming the vendor and the reason. Repeating it here
       in vaguer words would only bury it. */
    reply = "I couldn't get an answer from the model that turn. The error above says why.";
    failed = true;
  }
  if (reply !== null) {
    /* `local` keeps this out of the history the model is shown next
       turn -- see historyFor. */
    // `setup` puts an Open Settings button under the reply; `failed` is said by the error's own card in the thread, with Try again.
    run.emit("turn.agent.text", "agent", {
      text: reply, local: true, ...(connected ? {} : { setup: true }), ...(failed ? { failed: true } : {}),
    });
  }
}
