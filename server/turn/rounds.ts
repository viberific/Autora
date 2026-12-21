/**
 * The agent loop of one turn (server/turn/play.ts).
 *
 * Ask, run whatever came back, tell the model what happened, ask
 * again -- until it stops asking for tools, or you press Stop. There
 * is no cap on the number of rounds: a turn that stopped halfway to
 * ask whether to carry on was the wrong default for a long task.
 * What there is instead is a loop watch: repeats get called out in
 * the results the model reads, and a turn that keeps repeating
 * after being told is stopped.
 */
import type { CompactionReport } from "../context";
import { customToolsGeneration } from "../customtools";
import { sendBackFor } from "../endchecks";
import type { ChatTurn, ToolReply } from "../llm";
import { mcpToolsGeneration } from "../mcp";
import { permissionsOf, phaseFor, workMode } from "../modes";
import { planCalls } from "../overlap";
import { presenceFor } from "../presence";
import { amendmentNote } from "../requirements";
import { stepUp } from "../router";
import { overBudget } from "../skills";
import { itemCheckNote } from "../verify";
import { askModel } from "./askmodel";
import { BOOKKEEPING, MAX_NUDGES } from "./constants";
import { handleCall } from "./handle";
import type { TurnRun } from "./run";

export async function playRounds(run: TurnRun): Promise<void> {
  const { session, context, talk } = run;
  /**
   * The background summariser behind compaction: the same provider,
   * no tools, a low temperature, nothing streamed to the thread.
   * AUTORA_COMPACTION_MODEL names a cheaper model of that provider to
   * use for it instead. Its cost goes in the ledger like any call.
   */
  const summarize = (prompt: string): Promise<string> =>
    run.host.backgroundCall(
      session.id,
      "You compress an AI agent's working context into a structured " +
        "record of task state. Output only that record.",
      prompt,
      2048,
      0.2,
      true,
    );
  const compacted = (report: CompactionReport) => {
    if (!report.ok) {
      // Nothing was lost -- the turns stay raw -- so this is for the
      // server log, not the thread.
      console.warn(`[context] ${session.id}: compaction failed: ${report.error}`);
      return;
    }
    console.log(
      `[context] ${session.id}: folded ${report.folded} messages ` +
        `(~${report.tokensBefore} -> ~${report.tokensAfter} tokens)`,
    );
    // No message: it happens in the background, and only the header's gauge shows it.
    run.emit("system.log", "system", {
      context: { ...context.gauge("", report.tokensAfter), condensed: true },
    });
  };

  for (;;) {
    if (run.stopped()) break;

    /* Past the high-water mark this starts a background fold of the
       older turns and returns at once. It is never awaited: this
       step's call goes out now, on the history as it stands. */
    context.maybeCompact(run.pinned, summarize, compacted);

    const turn = await step(run);
    if (!turn) break;
    if (turn.calls.length === 0) {
      if (await finished(run, turn)) break;
      continue;
    }
    run.nudges = 0;

    const { replies, finishedBefore } = await runCalls(run, turn);
    if (await afterRound(run, turn, replies, finishedBefore)) break;
  }

  /* The work went to the reasoning model and it never reached a closing
     line -- stopped, or nudged out. Whatever it did reach is still worth
     saying, in the voice that was talking all along. */
  if (
    run.handedOver && !run.stopped() &&
    !run.result.reply.trim() && (run.workerSaid.trim() || run.work.length > 0)
  ) {
    context.beginWriting();
    try {
      await talk.answer(run.workerSaid.trim());
    } finally {
      context.endWriting();
    }
  }
  /* Writing still waiting for a line said for it (the voice chose to say nothing, or the turn stopped before it
     spoke) is shown all the same; it is not, for a turn taken back because the person carried on talking. */
  if (!run.host.running.get(session.id)?.superseded) talk.giveDetail();
  /* What this turn did stays with the engine, so a next turn soon after on the same model carries it on (see the
     turn's start); the note is written into the message it went with. */
  context.endTurn(run.carryKey());
}

/** One step: the tools brought up to date, the model asked, and in a spoken turn with no fast model, its words said. */
async function step(run: TurnRun): Promise<ChatTurn | null> {
  const { session, context } = run;
  /* Rebuilt when something it depends on may have changed: a tool the
     agent wrote with tool_create, a family brought in, the hand-over
     that adds think_longer. The event count is in the key, so in
     practice that is every round, on purpose: what is offered also
     follows windows opening and Settings, which no generation counts.
     The list comes out in the registry's order, so an unchanged list is
     byte-identical and the provider's cache holds (lastToolKey in
     askmodel.ts records the rounds where it did not). */
  const offeredKey = [
    session.events.length,
    customToolsGeneration(),
    mcpToolsGeneration(),
    run.handedOver,
  ].join("|");
  if (offeredKey !== run.lastOfferedKey) {
    run.tools = await run.offered();
    run.lastOfferedKey = offeredKey;
  }
  /* What the model says in this step, read before this step's work is
     put in its own words. */
  run.workerSaid = "";
  /* While a model call is in flight the agent is mid-sentence, and a
     background fold must not land under it. Everything this call
     streams to the thread is written before the fold goes in. */
  context.beginWriting();
  let turn: ChatTurn | null;
  try {
    turn = await askModel(run);
  } finally {
    context.endWriting();
  }
  if (!turn) return null;
  /* A spoken turn on a provider with no fast model: what its model wrote in this step has not been said yet
     (talk.step says it, or a line for it with the writing folded under). */
  if (run.writesForVoice && run.workerSaid.trim() && !run.stopped()) {
    context.beginWriting();
    try {
      await run.talk.step(run.workerSaid, turn.calls.length === 0);
    } finally {
      context.endWriting();
    }
  }
  return turn;
}

/**
 * A step with no tool calls: true when that is the end of the turn, false when the model is asked again (the person
 * added something, an end check sends it back, or the reply was cut off or empty).
 */
async function finished(run: TurnRun, turn: ChatTurn): Promise<boolean> {
  const { session, context, opts } = run;
  /* Handed over, and the reasoning model has stopped calling tools:
     the work is done, and it still does not speak. Its answer is
     material -- the voice says it, in the voice's own words, and that
     is the end of the turn. */
  if (run.handedOver && !turn.cutOff && (turn.text.trim() || run.work.length > 0)) {
    context.append(
      { role: "assistant", text: turn.text, reasoning: turn.reasoning },
      session.seqCounter,
    );
    run.emit("system.log", "system", {
      message: `The reasoning model finished; ${run.voice} is saying what it found.`,
    });
    context.beginWriting();
    try {
      await run.talk.answer(turn.text.trim());
    } finally {
      context.endWriting();
    }
    return true;
  }

  /* A step with no tool calls normally means the model is done.
     Two cases where it is not, and where ending the turn left the
     person to type "continue": the reply hit the output limit
     mid-sentence, or it came back empty partway through the work.
     Either way the model is told so and asked again. */
  const empty = !turn.text.trim();
  const stalled = turn.cutOff || turn.interrupted || (empty && run.ranSomething);
  /* The person added something just as the agent was finishing: it is
     not finished. Told now, and the turn goes on with it. */
  if (!run.stopped()) {
    const late = run.host.takeAmendments(session.id);
    if (late.length > 0) {
      if (!empty) {
        context.append({ role: "assistant", text: turn.text, reasoning: turn.reasoning }, session.seqCounter);
      }
      context.append({ role: "user", text: amendmentNote(late) }, session.seqCounter);
      return false;
    }
  }
  /* Finished by its own account: the to-do list, the asks, the person's project check and the app window's
     console can each send it back first (server/endchecks.ts). */
  const back = stalled ? null : await sendBackFor(run.code.checks, {
    events: session.events,
    building: phaseFor(workMode(session.mode), session.phase) === "build",
    ranSomething: run.ranSomething,
    spoken: opts.spoken === true,
    hasTerminal: run.tools.some((t) => t.name === "terminal"),
    stopped: () => run.host.running.get(session.id)?.stopped === true,
    checkNow: () => run.code.checkNow(),
    execCheck: (check) => run.code.execCheck(check),
    preview: () => {
      const shown = run.host.previews.get(session.id);
      return shown?.opened ? { console: shown.live.consoleTail(30), serverDown: shown.serverDown } : null;
    },
    log: (line) => run.emit("system.log", "system", line),
  });
  if (back) {
    if (!empty) context.append({ role: "assistant", text: turn.text, reasoning: turn.reasoning }, session.seqCounter);
    context.append({ role: "user", text: back }, session.seqCounter);
    return false;
  }
  if (!stalled || run.nudges >= MAX_NUDGES || run.stopped()) return true;
  run.nudges += 1;
  run.nudgedTotal += 1;
  if (!empty) {
    context.append(
      { role: "assistant", text: turn.text, reasoning: turn.reasoning },
      session.seqCounter,
    );
  }
  const why = turn.cutOff
    ? "Your last reply was cut off at the output limit."
    : turn.interrupted
      ? "Your last reply was cut off by the vendor partway through."
      : "Your last reply was empty.";
  context.append({
    role: "user",
    text:
      `(Autora: ${why} The task is not finished unless you say it is. ` +
      "Carry on from exactly where you stopped, using tools as needed. " +
      "Keep each tool call small -- write a long file in several parts. " +
      "If everything is done, say briefly what was done.)",
  }, session.seqCounter);
  run.emit("system.log", "system", {
    message: turn.cutOff
      ? "The model's reply hit the output limit; asked it to carry on."
      : turn.interrupted
        ? "The vendor stopped the model's reply partway; asked it to carry on."
        : "The model returned an empty reply mid-task; asked it to carry on.",
    quiet: true, activity: "Carrying on where it stopped",
  });
  return false;
}

/** The calls of one response, each answered, in the order they were made. */
async function runCalls(run: TurnRun, turn: ChatTurn): Promise<{ replies: ToolReply[]; finishedBefore: number }> {
  const { session, context } = run;
  context.append(
    { role: "assistant", text: turn.text, calls: turn.calls, reasoning: turn.reasoning, ...(turn.carry ? { carry: turn.carry } : {}) },
    session.seqCounter,
  );
  const replies: ToolReply[] = [];
  const finishedBefore = run.code.doneCount();

  /* The calls of this response, each answered in its slot so the answers come back in the order they were made
     however they finished. Calls that cannot break one another run together (server/overlap.ts, worked out
     from what each reads and changes, in the background); anything else waits for the calls before it. */
  const slots: Array<ToolReply | undefined> = [];
  /* Not with Ask on: its cards are answered one at a time, in the order the calls were made. */
  const batches = turn.calls.length > 1 && permissionsOf(session.permissions) === "yolo"
    ? planCalls(turn.calls.map((c) => ({ name: c.name, args: c.args as Record<string, any> })))
    : turn.calls.map((_, i) => [i]);
  /* Spoken and maybe not finished: the answer may be written, but nothing is done until the person has finished
     saying it (holdSpoken). Withdrawn meanwhile, the turn has been stopped and every call below says so. */
  await run.host.untilSpoken(session.id, run.opts.provisional);
  for (const batch of batches) {
    if (run.loopStop) break;
    if (batch.length > 1) {
      run.emit("system.log", "system", {
        quiet: true,
        message: `${batch.length} calls checked for overlap and run at the same time: ${batch.map((i) => turn.calls[i].name).join(", ")}.`,
      });
    }
    await Promise.all(batch.map((i) => handleCall(run, turn.calls[i], i, slots, turn.text)));
  }
  replies.push(...slots.filter((r): r is ToolReply => r !== undefined));

  /* The loop watch stopped the turn partway through the calls: the
     ones it never reached still need an answer, or the provider
     rejects the history. */
  if (run.loopStop) {
    for (const use of turn.calls) {
      if (replies.some((r) => r.id === use.id)) continue;
      replies.push({ id: use.id, name: use.name, ok: false, result: "Not run: the turn was stopped." });
    }
  }
  return { replies, finishedBefore };
}

/**
 * After a round of calls: how the round went, the notes on its last result, the results into the conversation, and
 * the voice's line about them. True when that is the end of the turn.
 */
async function afterRound(run: TurnRun, turn: ChatTurn, replies: ToolReply[], finishedBefore: number): Promise<boolean> {
  const { session, context, text, mind } = run;
  const checkpoint = run.watch.endRound();
  run.rounds += 1;
  /* Harder than it read: think harder from the next round on (server/router.ts stepUp). Counted from the log, so a
     failure held for the person (they are working on it) is not counted against the work. */
  {
    let errors = 0, repeats = 0;
    for (let i = run.turnFrom; i < session.events.length; i += 1) {
      const e = session.events[i]!;
      if (e.kind !== "tool.error" || e.payload?.held) continue;
      if (e.payload?.repeat) repeats += 1; else errors += 1;
    }
    const up = stepUp(run.route, { rounds: run.rounds, errors, repeats, nudges: run.nudgedTotal });
    if (up) { run.route = up; run.sayRoute("step"); }
  }
  if (!run.loopStop) run.loopStop = run.watch.stallStop();
  const last = replies[replies.length - 1];
  if (checkpoint && last) last.result += `\n\n${checkpoint}`;
  await notesOnLast(run, turn, last, finishedBefore);
  context.append({ role: "tool", replies }, session.seqCounter);
  context.supersedePages(run.canReadVault);
  context.supersedePictures();
  context.supersedeReads(run.canReadVault);

  /* Asked for by name, and every one of them answered: that is the end of the turn. A failed one is not:
     the lead goes on, and says so or does the work itself. */
  if (run.addressedAgents && !run.loopStop && !run.stopped() &&
      replies.length > 0 && replies.every((r) => r.name === "agent_run" && r.ok)) {
    run.agentsSpoke = true;
    return true;
  }

  /* The person has heard nothing from the reasoning model -- it does not
     speak. So the voice reads what was just said and done and says it,
     before the worker's next step leaves another silence. */
  if (run.handedOver && !run.stopped()) {
    run.work.push(
      ...(run.workerSaid.trim()
        ? [`Said in that step: ${run.workerSaid.trim()}`]
        : []),
      ...replies.map((r) =>
        (r.ok ? `${r.name} ran and returned: ` : `${r.name} failed: `) +
        r.result.slice(0, 700),
      ),
    );
    /* What it wrote in that step goes under the line said about it. */
    run.talk.owe(run.workerSaid);
    if (await run.talk.narrate(run.narratedStart ? "progress" : "started")) run.talk.giveDetail();
    run.narratedStart = true;
  }

  if (run.loopStop) {
    run.emit("system.log", "system", { message: run.loopStop });
    run.loopReason = run.loopStop;
    /* A stop the loop watch made teaches as much as one the error budget made: kept as a provisional memory,
       so the next chat on the same work is warned off the path that went round in circles. */
    const lesson = !run.deadEndKept && !session.incognito ? run.watch.deadEnd(text, run.loopStop) : null;
    if (lesson) {
      const { record, action } = mind.write({
        ...lesson, kind: "fact", status: "provisional", source_session: session.id, source_seq: session.seqCounter,
      });
      run.emit("memory.write", "agent", { id: record.id, title: record.title, kind: record.kind, action });
    }
    return true;
  }
  return false;
}

/** What rides on the round's last result, where the model reliably reads: pace, the check, what the person did. */
async function notesOnLast(run: TurnRun, turn: ChatTurn, last: ToolReply | undefined, finishedBefore: number): Promise<void> {
  const { session, code, opts } = run;
  /* A round of nothing but bookkeeping (the to-do list, the asks, notes, the mode) is the whole prompt again for no
     work. Said once a turn, plainly, where the model reads it. */
  if (!run.bookkeepingSaid && last && turn.calls.length > 0 && turn.calls.every((c) => BOOKKEEPING.has(c.name))) {
    run.bookkeepingSaid = true;
    last.result += "\n\n(Autora: that response was only bookkeeping, and each response costs a whole round. " +
      "From here, send updates to the list, the asks, your notes or the mode in the same response as your next real call.)";
  }
  const pace = !run.budgetSaid && run.skillsFollowed.size ? overBudget(run.skillsFollowed, run.rounds) : null;
  if (pace && last) { run.budgetSaid = true; last.result += `\n\n${pace}`; }
  /* An item was finished this round and code changed since the check last
     ran: the check runs now, while the change is fresh, instead of at the
     end when a failure has to be traced back through everything. */
  /* The person's own check only: a detected one runs when the agent says it is done, at most twice a turn. */
  const itemCheck = last && code.doneCount() > finishedBefore && code.checks.changedSinceCheck ? code.checkNow() : null;
  if (last && itemCheck && !itemCheck.auto && code.itemChecks < Math.max(3, itemCheck.tries * 2) && !run.loopStop && !opts.spoken &&
      !run.stopped() &&
      phaseFor(workMode(session.mode), session.phase) === "build" && run.tools.some((t) => t.name === "terminal")) {
    code.itemChecks += 1;
    code.checks.changedSinceCheck = false;
    const checked = await code.execCheck(itemCheck);
    run.emit("system.log", "system", {
      message: checked.ok
        ? `The project's check passed after an item was finished (${checked.command}).`
        : `The project's check failed after an item was finished; the agent was told (${checked.command}).`,
    });
    last.result += `\n\n${itemCheckNote(checked, code.checks.lastCheckOutput)}`;
    if (!checked.ok) code.checks.lastCheckOutput = checked.output;
  }
  /* What the person added while this round ran, said where the model
     reliably reads: at the end of what came back. */
  const added = run.host.takeAmendments(session.id);
  if (added.length > 0 && last) last.result += `\n\n${amendmentNote(added)}`;
  // What the person did while this round ran, said as it is read.
  await code.personEdits(null);
  const heard = presenceFor(session.id).note();
  if (heard && last) {
    last.result += `\n\n${heard}`;
    run.host.announcePresence(session.id);
  }
}
