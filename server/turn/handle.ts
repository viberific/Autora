/**
 * One tool call, run the whole way -- refusals, holds, approval, the events, the windows -- with its answer put in its
 * slot (server/turn/rounds.ts runs a response's calls through here, several at once where they cannot break one
 * another). A subscription CLI's calls through the bridge come here too (server/clibridge.ts, server/turn/askmodel.ts),
 * so they are the agent's calls in every respect but who chose them.
 */
import path from "node:path";
import { checkArgs } from "../argcheck";
import { addRule, matchText } from "../autonomy";
import { capabilityOf } from "../capabilities";
import { stripAnsi } from "../context";
import { FAILED_NOTE, holdsBack, repeatRefusal, standingFailure } from "../failedcalls";
import { irreversible, matchesAskRule } from "../guard";
import { MANUAL_IDS, manualId, manualText, type ManualId } from "../handbook";
import { missingPathIn, pathHint } from "../hints";
import type { ToolReply, ToolUse } from "../llm";
import { nearestTools } from "../loopwatch";
import { siteOf } from "../memory";
import { actsOnSite, groundingRefusal } from "../mindrules";
import { recordModelSignal } from "../modelscore";
import { askAbout, askReason, cleanAskWhen, permissionsOf, planRefusal, readOnlyCommand, PERMISSION_INFO, workMode } from "../modes";
import { state } from "../state";
import { noteCall } from "../taskledger";
import { targetOf } from "../toolhealth";
import { FAMILIES, personOnlyFamilyOf, signatureOf } from "../toolload";
import { findTool, installedWindows, needsApproval, renderCall, runTool, terminalDir, type ToolSpec } from "../tools";
import { THINK_LONGER } from "./constants";
import type { TurnRun } from "./run";
import { faultOf, receivedOf, watched } from "./watch";

/** Puts the call's answer in its slot. */
type Reply = (ok: boolean, result: string, images?: ToolReply["images"]) => void;

/** A tool's refusal because what it would write is the person's own words. */
const THEIRS_REFUSAL = /the person's words|is theirs to write|are the person's to write/;

/** Whether this chat has been given a window's manual already (a `tool.manual` event is in its log). */
const manualGiven = (events: readonly { kind: string; payload?: Record<string, any> }[], id: string) =>
  events.some((e) => e.kind === "tool.manual" && e.payload?.id === id);

/* `said` is what the model wrote in the step that made the call (the approval card and the guard read it). */
export async function handleCall(
  run: TurnRun, use: ToolUse, at: number, slots: Array<ToolReply | undefined>, said: string,
): Promise<void> {
  const span = run.nextSpan();
  const reply: Reply = (ok, result, images) => {
    slots[at] = { id: use.id, name: use.name, ok, result, images };
  };

  if (run.stopped()) {
    reply(false, "The person stopped the turn before this ran.");
    return;
  }

  /* Cut off before its arguments were complete. Run with `{}` it
     fails in a confusing way or, worse, does something; either
     way the model repeats it at the same length and hits the
     same wall. Saying why lets it split the work instead. */
  if (use.incomplete) {
    run.emit("tool.call", "agent", { name: use.name, args: {} }, span);
    const said =
      `Not run: the arguments of this ${use.name} call were not valid JSON ` +
      "(cut off at the output limit, or garbled on the way). Make the call again, " +
      "with the arguments as one plain JSON object; if it was long, " +
      "split it into several smaller parts.";
    run.emit("tool.error", "agent", { error: said, ...faultOf(run, use.name, said, { signal: "bad_call", reason: "the call came out garbled" }) }, span);
    reply(false, said);
    return;
  }

  /* Talk mode's hand-over, handled here rather than in the registry:
     it is not a tool that does anything, it is the work changing
     hands. The voice keeps the turn and keeps talking; the reasoning
     model takes the work, and everything it says and does is read to
     the voice rather than to the person. */
  if (use.name === THINK_LONGER.name && run.talkFast && !run.handedOver) {
    run.emit("tool.call", "agent", { name: use.name, args: use.args }, span);
    run.handedOver = true;
    run.handedTask =
      String((use.args as Record<string, unknown> | undefined)?.task ?? "").trim();
    run.emit("system.log", "system", {
      message:
        `${run.worker().model} has the work now; ${run.voice} keeps talking and will say what it finds.`,
    });
    reply(
      true,
      "You have the work now. Think it through and use your tools, and write what you " +
        "find as you would for the person to read: it is shown to them in full, and the " +
        "model that is speaking to them says the gist of it out loud, in its own voice. " +
        "Do not ask them anything.",
    );
    return;
  }

  const spec = await offeredTool(run, use, span, reply);
  if (!spec) return;

  run.emit("tool.call", "agent", {
    name: spec.name, args: use.args,
  }, span);

  if (heldBack(run, spec, use, span, reply)) return;
  if (!(await allowed(run, spec, use, span, reply, said))) return;

  /* The same call, failed, with nothing changed since that could make it pass: not made again, and the agent
     is told why and what would (server/failedcalls.ts). `retry` with a reason lets it through; it is the
     loop's, so it is taken off before the tool (or a connected server) sees the arguments. */
  const retryWhy = String(use.args?.retry ?? "").trim();
  if (use.args && "retry" in use.args && spec.name !== "terminal") {
    const { retry: _retry, ...rest } = use.args;
    use.args = rest;
  }
  if (!retryWhy) {
    const standing = standingFailure(run.session.events, spec.name, use.args ?? {});
    if (standing) {
      run.emit("tool.error", "agent", { repeat: true, error: "Not done again: it failed, and nothing has changed since.", ...faultOf(run, spec.name, "", { signal: "repeat", reason: "the same failed call again" }) }, span);
      reply(false, repeatRefusal(standing));
      return;
    }
  }

  await runCall(run, spec, use, span, reply);
}

/**
 * The tool the call names, once it is on this step's list: a set it belongs to is brought in when the model called it
 * by name. Null when there is no such tool to run here, with the call answered.
 */
async function offeredTool(run: TurnRun, use: ToolUse, span: string, reply: Reply): Promise<ToolSpec | null> {
  const { session } = run;
  const spec = findTool(use.name);
  /* A tool from a set that is not in the list yet, called by name: the
     model knew it was there (the console note says so, and earlier
     turns used it). Bring the set in and run the call, rather than
     make it ask first. */
  /* A connected server's tool that is not loaded yet, called by the name in the console note. If its
     arguments already fit the real schema the call runs (the model knew them); otherwise it is told how
     the tool is called and the tool is loaded, which is cheaper than guessing at arguments blind. */
  if (spec && spec.group === "mcp" && !run.tools.some((t) => t.name === use.name)) {
    run.emit("tools.enable", "system", { tools: [use.name], why: "called" }, span);
    run.tools = await run.offered();
    const bad = checkArgs(spec.name, spec.parameters, use.args ?? {});
    if (bad) {
      run.emit("tool.call", "agent", { name: use.name, args: use.args }, span);
      const said = `Not run: ${use.name} was not loaded; it is now. How it is called (* = required):\n${signatureOf(spec)}\n${bad}`;
      run.emit("tool.error", "agent", { error: said }, span);
      reply(false, watched(run, use.name, use.args, false, said, said));
      return null;
    }
  }
  if (spec && !run.tools.some((t) => t.name === use.name)) {
    const family = FAMILIES.find((f) => f.match(use.name));
    if (family && !family.personOnly && !run.host.loadedTools(session).has(family.id)) {
      run.emit("tools.enable", "system", { family: family.id, why: "called" }, span);
      /* The list is read from the log, which this event just grew:
         without rebuilding it here the call below would still not find
         the tool it was asking for. */
      run.tools = await run.offered();
    }
  }
  /* Offered tools are the available ones, so an unknown name here
     means the model invented it -- or asked for something from a
     group that is switched off. Naming what it does have is more
     use to it than "unknown tool". */
  if (!spec || !run.tools.some((t) => t.name === use.name)) {
    run.emit("tool.call", "agent", {
      name: use.name, args: use.args,
    }, span);
    const known = run.tools.map((t) => t.name).join(", ") || "none";
    /* Why a tool that exists is not offered, in words the agent can pass on: an editor this server was built
       without ("not installed") is not the same as one the person switched off on the Tools page. */
    const editor = spec ? capabilityOf(use.name) : undefined;
    const missing = editor ? editor.windows.some((w) => installedWindows()[w] === false) : false;
    const why = !spec ? `There is no tool called "${use.name}".`
      : personOnlyFamilyOf(use.name) ? `"${use.name}" makes a whole model, which you do only when the person asks you to generate one. They have not, so build with the other cad tools or ask them whether they want it made for them.`
      : editor && missing ? `${editor.name} is not installed on this server, so "${use.name}" cannot be used. Tell the person that plainly (it is not switched off, it was never built here), and offer what can be done without it.`
      : editor ? `${editor.name} is switched off on the Tools page, so "${use.name}" is not available. Tell the person; they can switch it on there.`
      : `"${use.name}" exists but its group is not available right now.`;
    run.emit("tool.error", "agent", {
      error: editor ? (missing ? `${editor.name} is not installed on this server.` : `${editor.name} is switched off on the Tools page.`) : why,
      ...(spec ? {} : faultOf(run, use.name, why, { signal: "wrong_tool", reason: "it named a tool that does not exist" })),
    }, span);
    /* The nearest names first: a model that misnames a tool is usually one word off, and a list of a hundred
       names buries the one it meant. */
    const near = spec ? [] : nearestTools(use.name, run.tools.map((t) => t.name));
    const said = `${why}${near.length ? ` Did you mean ${near.map((n) => `"${n}"`).join(" or ")}?` : ""} The tools you have are: ${known}.`;
    reply(false, watched(run, use.name, use.args, false, said, said));
    return null;
  }
  return spec;
}

/**
 * Refusals that ask nobody: arguments that do not fit, planning, the person using it, a call the loop watch has
 * stopped, a site to read up on first. True when the call was answered with one.
 */
function heldBack(run: TurnRun, spec: ToolSpec, use: ToolUse, span: string, reply: Reply): boolean {
  const { session, mind } = run;
  /* The tool's own schema, enforced before anything else looks at the
     call: the handlers coerce whatever arrives, so a missing or
     mistyped argument would otherwise reach the guard, the approval
     card and the tool. MCP tools keep their servers' own checking. */
  const badArgs = spec.group === "mcp" ? null : checkArgs(spec.name, spec.parameters, use.args ?? {});
  if (badArgs) {
    run.emit("tool.error", "agent", { error: badArgs, ...receivedOf(run, use.args), ...faultOf(run, spec.name, badArgs, { signal: "bad_args", reason: "arguments that did not fit the tool" }) }, span);
    reply(false, watched(run, spec.name, use.args, false, badArgs, badArgs));
    return true;
  }

  /* Planning first, and it is a refusal rather than a card: planning
     is the agent's own state (chosen by the person in Plan, by the
     agent in Agent), so nobody is being asked -- the call is not run
     and the agent is told what to do instead. */
  const work = workMode(session.mode);
  const refusal = planRefusal(work, session.phase, spec.name, use.args);
  if (refusal) {
    run.emit("tool.error", "agent", {
      held: true, planning: true, error: "Not run: planning changes nothing.",
    }, span);
    reply(false, refusal);
    return true;
  }

  /* The person is using it, or has taken it: not done, said plainly,
     and the turn goes on. It is not an error, so it is not counted
     against the loop watch or the error budget. */
  const heldNow = run.host.heldFor(session.id, spec.name, use.args);
  if (heldNow) {
    run.emit("tool.error", "agent", { held: true, error: "Not done: the person is working on this." }, span);
    reply(false, heldNow);
    return true;
  }

  /* An exact call that was repeated after the loop watch said not to:
     refused in a line, without running, and without the tool list
     changing under the provider's cache. */
  const gated = run.watch.gate(spec.name, use.args);
  if (gated.stop) {
    run.loopStop = gated.stop;
    reply(false, "Not run: the turn was stopped.");
    return true;
  }
  if (gated.refuse) {
    run.emit("tool.error", "agent", { held: true, error: gated.refuse, ...faultOf(run, spec.name, gated.refuse, { signal: "repeat", reason: "the same call again after being told not to" }) }, span);
    reply(false, gated.refuse);
    return true;
  }

  /* Acting on a site nothing current is stored about: find out from its own
     documentation first (see mindrules.groundingRefusal). Reading the
     page is never held, and a few refusals on one site let it through so
     a docs site that is down cannot wedge the turn. */
  if (state.groundFirst && actsOnSite(spec.name, (use.args ?? {}) as Record<string, any>)) {
    const page = spec.name.startsWith("browser_") ? run.host.pageOf(session.id) : "";
    const site = siteOf(targetOf(spec.name, (use.args ?? {}) as Record<string, any>, page));
    if (site) {
      const grounding = mind.groundingOf(site);
      const told = run.groundingTold.get(site) ?? 0;
      const why = groundingRefusal({
        enabled: true, site, fresh: grounding === "fresh", stale: grounding === "stale", refused: told,
      });
      if (why) {
        run.groundingTold.set(site, told + 1);
        run.emit("tool.error", "agent", { held: true, grounding: true, error: `Not done yet: reading ${site}'s own documentation first.` }, span);
        if (told === 0) {
          run.emit("system.log", "system", {
            message: `Nothing current is stored about ${site}; the agent was sent to read its official documentation before acting on it.`,
          });
        }
        reply(false, why);
        return true;
      }
    }
  }
  return false;
}

/**
 * The person's answers: Ask's card, the approval tier, the commands nothing can undo, the guard's hold. False when the
 * call was answered with a no.
 */
async function allowed(run: TurnRun, spec: ToolSpec, use: ToolUse, span: string, reply: Reply, said: string): Promise<boolean> {
  const { session, host } = run;
  /* Then the person's permissions: with Ask on, a call that changes
     something waits for a yes on a card -- every one, or the ones
     that fall under what they wrote for when to ask. Yolo adds
     nothing here, and the guard and the irrecoverable tier further
     down are untouched by it. */
  const perms = permissionsOf(session.permissions);
  const ruling = askAbout(perms, session.askWhen ?? "", spec.name, use.args);
  const rendered = ruling === "skip" ? "" : renderCall(spec, use.args);
  const askHeld = ruling === "hold" ||
    (ruling === "judge" && await matchesAskRule(
      (system, prompt) => host.backgroundCall(session.id, system, prompt, 120),
      { rules: cleanAskWhen(session.askWhen), tool: spec.name, rendered },
    ));
  if (askHeld) {
    const decision = await host.askPermission(session, {
      tool: spec.name,
      rendered,
      /* Never saved as a standing agreement: a rule is about a class
         of work and outlives the chat, and this card is about this
         conversation's permissions, which end with it. */
      remember: false,
      reason: askReason(session.askWhen ?? ""),
    });
    if (!decision.approved) {
      run.emit("tool.error", "agent", {
        held: true, denied: true, mode: "ask",
        error: `Held: this chat is set to ${PERMISSION_INFO.ask.label}.`,
      }, span);
      reply(
        false,
        "Not run: this chat is set to Ask and the person said no to this call. " +
          "Do not retry it. Either carry on without it or say what you needed it " +
          "for and why.",
      );
      return false;
    }
  }

  if (needsApproval(spec)) {
    const decision = await host.askPermission(session, {
      tool: spec.name,
      rendered: renderCall(spec, use.args),
      remember: true,
      reason: said.trim()
        // The model's own words for why, when it gave any: far more
        // use on the card than a fixed sentence about elevation.
        ? said.trim().slice(0, 300)
        : `${spec.name} needs your approval before it runs.`,
    });
    if (!decision.approved) {
      run.emit("tool.error", "agent", {
        denied: true, reason: "The person declined this.",
      }, span);
      reply(
        false,
        "The person declined this. Do not retry it. Either find " +
          "another way, or tell them what you needed it for and why.",
      );
      return false;
    }
    if (decision.response) {
      run.emit("context.note", "user", {
        text: `You answered the approval with: ${decision.response}`,
      });
    }

    /* The person said "do not ask again". Written down as their own
       standing agreement, so the next call of this shape goes straight
       through -- and listed in Scheduled tasks, where it can be taken
       back. Only ever offered on this tier. */
    if (decision.remember) {
      const made = addRule({
        tool: spec.name,
        match: matchText(spec.name, use.args) ?? "",
        note: `allowed on the card: ${renderCall(spec, use.args).slice(0, 140)}`,
        by: "person",
      });
      run.emit("context.note", "system", {
        text: made.rule
          ? `Standing agreement saved: ${spec.name} calls like "${made.rule.match}" now run without asking. It is listed under Standing agreements in Settings, where it can be revoked.`
          : `That could not be saved as a standing agreement (${made.error ?? "unknown reason"}). This call still ran.`,
      });
    }
  }

  /* The one tier that needs no key, no model and no network. The
     model's check below judges a much wider set of calls and says
     something only when it is sure -- which, unreachable, is never.
     This asks about the handful of commands nothing can undo,
     whatever else is configured. */
  const danger = irreversible(spec.name, use.args);
  if (danger) {
    const decision = await host.askPermission(session, {
      tool: spec.name,
      rendered: renderCall(spec, use.args),
      /* Never remembered: nothing that cannot be undone is covered
         by a standing agreement. */
      remember: false,
      reason:
        `This cannot be undone: it would ${danger.what}` +
        `${danger.match && danger.match !== String(use.args?.command ?? "")
          ? ` (${danger.match})` : ""}. ` +
        "Nothing else in this console waits for an answer; this does.",
    });
    if (!decision.approved) {
      const said =
        "The person declined this. Do not retry it. Nothing that cannot be " +
        "undone runs here without their answer, so find another way, or say " +
        "what you needed it for and why.";
      run.emit("tool.error", "agent", {
        guarded: true, denied: true, error: "Held: the person declined an irreversible command.",
      }, span);
      reply(false, said);
      return false;
    }
  }

  const held = await host.modelGuard(session, spec, use.args, run.text, said.trim());
  if (held && !(await host.askAboutHeld(session, spec, use.args, held, said.trim()))) {
    run.emit("tool.error", "agent", {
      guarded: true, denied: true, error: `Held by the guard, and the person said no: ${held}`,
      ...faultOf(run, spec.name, "", { signal: "guarded", reason: "a risky step you did not ask for" }),
    }, span);
    reply(
      false,
      "Not run: the guard stopped this as destructive, and the person was asked on the approval card and did " +
        "not allow it. Do not make this call again, or another call that does the same thing. Carry on with the " +
        "rest of the work without it, and say in your answer what you left out and why.",
    );
    return false;
  }
  return true;
}

/** The call itself, its cells, the code it wrote, and what the model reads of it. */
async function runCall(run: TurnRun, spec: ToolSpec, use: ToolUse, span: string, reply: Reply): Promise<void> {
  const { session, host, context, code } = run;
  const started = Date.now();
  run.ranSomething = true;
  const willWrite = (spec.name === "terminal" && !readOnlyCommand(String(use.args?.command ?? ""))) || spec.name === "edit_file";
  // What the person changed before this runs is theirs, not this command's.
  if (willWrite) await code.personEdits(null);
  const outcome = await host.untilStopped(session.id, runTool(spec, use.args, run.contextFor(span)));
  noteCall(spec.name, use.args);
  if (outcome.ok) host.noteFlowsOf(session.id, spec.name, use.args);
  /* A command that failed because a path was not there: say what is near
     it, so the next call is right instead of another guess. */
  if (spec.name === "terminal" && !outcome.ok && !outcome.held) {
    const gone = missingPathIn(outcome.summary);
    const near = gone ? pathHint(terminalDir(), gone) : "";
    if (near) outcome.summary += `\n[Autora:${near}]`;
  }
  // Learned on the first failure: the same call will not be made again unchanged (server/failedcalls.ts).
  /* Not for a refusal that is the person's own words being theirs: that is the rule working, and the agent is told what to do
     instead, not that its call "failed" and will be barred. */
  if (!outcome.ok && !outcome.held && holdsBack(spec.name) && !THEIRS_REFUSAL.test(outcome.summary)) outcome.summary += `\n${FAILED_NOTE}`;
  const durationMs = Date.now() - started;
  const wrote = willWrite;
  if (spec.name === "edit_file" && outcome.ok) code.changedFiles.push(path.resolve(terminalDir(), String(use.args?.path ?? "")));
  if (wrote) {
    code.checks.changedSinceCheck = true;
    if (host.previews.get(session.id)?.opened) code.checks.previewSince = Date.now();
  }

  if (spec.group === "terminal" && outcome.exitCode !== undefined) {
    // The terminal cell reads its exit code from here, and the
    // pipes are closed by the time this lands.
    run.emit("pty.exit", "agent", {
      exit_code: outcome.exitCode ?? null,
      duration_ms: durationMs,
    }, span);
  }

  if (outcome.ok) {
    if (!session.incognito) recordModelSignal(run.speaking?.provider, run.speaking?.model, "tool_ok", { gear: run.route.gear });
    run.emit("tool.result", "agent", {
      ok: true,
      preview: outcome.preview ?? "",
      duration_ms: durationMs,
      ...(outcome.exitCode !== undefined
        ? { display: { exit_code: outcome.exitCode } }
        : {}),
    }, span);
  } else {
    /* A command that exits non-zero is a result, not a broken
       tool: the model needs to read it and decide. Only a tool
       that could not run at all is an error. */
    if (outcome.held) {
      run.emit("tool.error", "agent", { held: true, error: outcome.summary.startsWith("Stopped by the person") ? "Stopped." : "Not done: the person is working on this." }, span);
    } else if (outcome.exitCode !== undefined) {
      run.emit("tool.result", "agent", {
        ok: false,
        preview: outcome.preview ?? "",
        duration_ms: durationMs,
        display: { exit_code: outcome.exitCode },
      }, span);
    } else {
      /* The agent held back from the person's own words (a story's cards, a document that is theirs to write): the
         rule working, not a tool that broke. The thread says so plainly instead of showing a failure. */
      const theirs = THEIRS_REFUSAL.test(outcome.summary);
      run.emit("tool.error", "agent", {
        // Playwright colours its call log; the thread is not a terminal.
        error: stripAnsi(outcome.summary),
        duration_ms: durationMs,
        ...(theirs ? { held: true, theirs: true } : { ...receivedOf(run, use.args), ...faultOf(run, spec.name, outcome.summary) }),
      }, span);
    }
  }

  // The code the command wrote, as cards after the command's own result.
  if (wrote) await code.announceCode(span);

  /* Ingestion filter: control codes and repeated lines out, and
     anything still too long kept whole in the vault with its head
     and tail left in the prompt. The thread already showed it
     all, live; this is only what the model reads. */
  // Not done because the person is using it: said, not counted as a failure.
  if (outcome.held) reply(false, outcome.summary);
  else {
    const fitted = context.ingest(spec.name, outcome.summary, run.canReadVault);
    /* Where a long result went, in the log: the next turn's recap names
       the artifact, so it reads that part back instead of running the
       call again. */
    const stored = context.takeStored();
    if (stored) run.emit("tool.stored", "agent", stored, span);
    /* The window's manual, once per chat, with the result of the first call into it (server/handbook.ts): the agent
       reads how the window works at the moment it starts to use it, not on every turn. Reading it with
       tool_manual counts. */
    const manual = spec.name === "tool_manual" ? (String(use.args?.window ?? "").trim().toLowerCase() as ManualId) : manualId(spec.name);
    let shown = fitted;
    if (manual && MANUAL_IDS.includes(manual) && !manualGiven(session.events, manual)) {
      run.emit("tool.manual", "system", { id: manual }, span);
      if (spec.name !== "tool_manual") shown = `${fitted}\n\n[Autora: the manual for this window, once -- read it before the next step]\n${manualText(manual)}`;
    }
    reply(outcome.ok, watched(run, spec.name, use.args, outcome.ok, outcome.summary, shown), outcome.images);
    if (outcome.ok && spec.name === "skill" && use.args?.action === "use") run.skillsFollowed.add(String(use.args?.name ?? "").trim());
  }
}
