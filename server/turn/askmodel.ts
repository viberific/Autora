/**
 * One call to the model in a turn (server/turn/rounds.ts), retried while nothing has reached the thread: what it said
 * and what it wants run, or null once the failure has been reported and there is no point going again. What a failure
 * leads to is decided in server/modelcall.ts (afterFailure); this acts on it.
 */
import { bridgeForTurn } from "../clibridge";
import { calibrate as calibrateTokens } from "../context";
import { noteSignInWorked } from "../clibin";
import { signInCliOf } from "../cli-signin";
import { ProviderError, StallError, retryDelay, streamChat, type ChatTurn, type ToolReply } from "../llm";
import { log } from "../logs";
import { afterFailure, saidEchoOf, thinkingFor, FALLBACK_OUTPUT_TOKENS, MODEL_RETRIES } from "../modelcall";
import { autoEffort, takesEffort } from "../modelprofile";
import { permissionsOf, workMode } from "../modes";
import { modelsFor, providerSpec, vendorLabel } from "../providers";
import { mainTarget, type Target } from "../roles";
import { coolDown, coolSentence, coolWordsFor, coolingReset, firstToSay, providerBack } from "../router";
import { endpointPinFor } from "../state";
import { sleep } from "../timing";
import { terminalDir } from "../tools";
import { errorMessage } from "../../src/lib/errors";
import { CLI_WRITES, MAIN_EFFORT, THINKING_BUDGET } from "./constants";
import { handleCall } from "./handle";
import type { TurnRun } from "./run";

export async function askModel(run: TurnRun): Promise<ChatTurn | null> {
  const { session, result, host, sieve } = run;
  // Across attempts, not within one: a second attempt after half a
  // sentence has been delivered would say that half twice.
  let delivered = 0;
  // Retrying on a transient error spends an attempt; retrying at a
  // lower output limit does not, since that one is our mistake.
  let limitRetried = false;
  /* Attempts that ended because the model went quiet: each is retried like a 503, up to STALL_RETRIES. */
  let stalls = 0;

  for (let attempt = 0; attempt <= MODEL_RETRIES; attempt += 1) {
    /* The voice until a spoken turn hands over; otherwise whichever role
       the phase calls for. */
    const answering: Target = run.talkFast && !run.handedOver ? { ...mainTarget(run.active), model: run.voice } : run.worker();
    run.speaking = { provider: answering.provider, model: answering.model };
    /* What this attempt said into the thread, so it can be taken back if it turns out to be the vendor's own failure
       line streamed as the answer (saidEchoOf). */
    let saidHere = "";
    try {
      const { context } = run;
      /* Frame 0 (the pinned instructions) with Frame 1 (anchored
         memory) under it, and a fresh copy of the history: taken
         per attempt, so a retry picks up a compaction that landed in
         the meantime, and a copy, so one landing mid-request cannot
         touch the request. */
      /* The pinned instructions go as the system text, unchanged all session; anchored memory (Frame 1) rides at
         the head of the history, so a fold leaves the system prompt and the tools in the vendor's cache. The size
         of both together is what messagesFor keeps inside the window. */
      const system = context.systemFor(run.pinned);
      const sentTools = run.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
      /* Counted with the request, and corrected by what this model reports it as (server/context.ts calibrate). */
      context.useRequest(answering.model, sentTools);
      const sent = context.messagesFor(system, { anchorInMessages: true });
      const sentEstimate = context.estimateSent(run.pinned, sent);
      /* A subscription CLI writes with its own tools, in the chat's folder: the folder is primed first so what it
         writes can be told from what was there, and each write becomes the same code card the agent's own edits do. */
      const cliTurn = providerSpec(answering.provider)?.kind === "cli";
      const cliSpan = `chat-${session.id}-${run.rounds}`;
      let cliWrites: Promise<void> = Promise.resolve();
      /* A large folder takes a moment to look through. What is said meanwhile waits for the card, which would else land in the
         middle of a sentence and cut it in two. */
      let looks = 0, waiting = "";
      const cliWrote = () => {
        looks += 1;
        cliWrites = cliWrites.then(() => run.code.announceCode(cliSpan)).catch(() => undefined).then(() => { looks -= 1; if (!looks) sayWaiting(); });
      };
      const sayWaiting = () => { const words = waiting; waiting = ""; if (words) say(words); };
      const say = (piece: string) => {
        // Nothing more is said into a turn that has been stopped.
        if (run.stopped()) return;
        const { text: clean, images } = sieve.feed(piece);
        if (clean) {
          /* While the reasoning model has the work, what it writes is
             material for the voice, not words for the person: it is
             kept, and said in the voice's own words a moment later.
             Nothing reaches the thread except through the one model
             whose job is to speak -- the writing itself is shown folded
             under what the voice says (turn.agent.detail). A spoken turn
             with no fast model keeps its model's words the same way, until
             the step is done and it is known whether they are short enough
             to say as they are. */
          if (run.handedOver || run.writesForVoice) {
            run.workerSaid += clean;
          } else {
            host.sayText(session, "turn.agent.text", { text: clean });
            result.reply += clean;
            saidHere += clean;
          }
          delivered += clean.length;
          run.streamed += clean.length;
        }
        run.show(images);
      };
      /* Whatever waits or the sieve still holds, said now. */
      const sayHeld = () => {
        sayWaiting();
        const tail = sieve.flush();
        if (tail.text) {
          if (run.handedOver || run.writesForVoice) {
            run.workerSaid += tail.text;
          } else {
            run.emit("turn.agent.text", "agent", { text: tail.text });
            result.reply += tail.text;
            saidHere += tail.text;
          }
          delivered += tail.text.length;
          run.streamed += tail.text.length;
        }
        run.show(tail.images);
      };
      if (cliTurn && !run.code.workspace.hasBaseline) await run.code.workspace.prime();
      /* Autora's own tools for the CLI, for this model call only (server/clibridge.ts bridgeForTurn): every call it
         makes through them runs through `handleCall`, exactly as the agent's own would. */
      const bridgeSlots: Array<ToolReply | undefined> = [];
      /* The CLI prints a call before it makes it, but its output and its calls come by different ways, and on a busy machine
         the call can be here first: it waits a moment for its line, or the step would stand before the sentence that leads to
         it. A CLI that does not print its calls is waited for once. */
      let printed = 0, prints = true, onPrinted = () => {};
      const afterItsLine = async (at: number) => {
        if (!prints || printed > at) return;
        await new Promise<void>((done) => {
          const limit = setTimeout(() => { prints = false; done(); }, 500);
          onPrinted = () => { if (printed > at) { clearTimeout(limit); done(); } };
        });
        onPrinted = () => {};
      };
      const bridge = cliTurn
        ? bridgeForTurn({
          tools: () => run.tools,
          stopped: () => run.stopped(),
          run: async (name, args, at) => {
            // What it said before the call goes out before the call's own cells.
            await afterItsLine(at);
            sayHeld();
            await handleCall(run, { id: `bridge-${session.id}-${run.rounds}-${at}`, name, args }, at, bridgeSlots, result.reply.slice(-1500));
            const done = bridgeSlots[at];
            return done ? { ok: done.ok, text: done.result, images: done.images } : { ok: false, text: "It did not run." };
          },
        })
        : null;
      const bridgeNames = bridge?.names ?? [];
      const turn = await streamChat({
        provider: answering.provider,
        model: answering.model,
        key: answering.key,
        baseUrl: answering.baseUrl,
        endpoint: endpointPinFor(answering.provider, answering.model),
        system: run.pinned,
        messages: sent,
        temperature: 0.7,
        maxTokens: run.outputTokens,
        thinkingBudget: THINKING_BUDGET,
        /* How hard it thinks: the turn's route, AUTORA_EFFORT, the model's own level; none while the voice or a
           Fast turn holds it (server/modelcall.ts thinkingFor). */
        ...thinkingFor({
          takes: takesEffort(answering.provider, answering.model, answering.baseUrl),
          route: run.route,
          fromEnv: MAIN_EFFORT,
          auto: () => autoEffort(answering.provider, answering.model, "work", answering.baseUrl),
          quiet: Boolean((run.fast || run.talkFast) && !run.handedOver),
        }),
        signal: run.signal(),
        tools: sentTools,
        /* The chat's own conversation in the CLI, carried on from turn to turn (server/llm-cli.ts). Not for a talk-mode
           voice line, which is its own short exchange. */
        ...(cliTurn ? { cwd: terminalDir(), ...(!(run.fast || run.talkFast) || run.handedOver ? { thread: session.id } : {}) } : {}),
        ...(bridge ? { bridge: { url: host.bridgeAddress(), token: bridge.token, tools: bridgeNames } } : {}),
        /* Yolo (the default) lets the CLI run its own commands; Ask keeps it to edits, since its shell does not come
           through the approval Autora asks for. */
        ...(cliTurn && permissionsOf(session.permissions) !== "yolo" ? { askFirst: true } : {}),
        /* Plan, chosen by the person, only looks: the CLI gets its reading tools alone. Not Agent's own planning step,
           which hands itself to building mid-turn, after the CLI's tools were fixed for the run. */
        ...(cliTurn && workMode(session.mode) === "plan" ? { readOnly: true } : {}),
        /* A subscription CLI runs its own tools: each call is shown in
           its bubble as it happens, the way an API vendor's tool cells
           are, so the person watches the work rather than the wait. */
        onStep: (text: string) => {
          if (run.stopped()) return;
          /* The words written before this step go out before it: the sieve holds the last few characters back (an
             image address may be starting), and a step sent past them split a word between two replies. */
          sayHeld();
          /* A call to one of Autora's own tools: its own cells are already in the thread (handleCall drew them), so the
             CLI's echo of it is not a second step. Claude names them mcp__autora__<tool>, Gemini by the tool's name. */
          const called = text.split(/\s+/)[0] ?? "";
          const bare = called.replace(/^mcp__autora__/, "").replace(/^autora__/, "");
          if (cliTurn && (called !== bare || bridgeNames.includes(bare))) { printed += 1; onPrinted(); return; }
          // The CLI looking its tools up is its own plumbing, not work the person needs to watch.
          if (cliTurn && called === "ToolSearch") return;
          /* The model goes with the step so the chat can mark whose work it is: a subscription CLI's calls show under
             its own name and mark, not as the agent's, and the person can tell Gemini from Claude at a glance. */
          run.emit("vendor.tool", "agent", {
            id: `chat-${session.id}-${run.rounds}`,
            text,
            ...(cliTurn ? { vendor: answering.provider, model: answering.model } : {}),
          });
          if (cliTurn && CLI_WRITES.test(text)) cliWrote();
        },
      }, (piece) => {
        // The client coalesces these deltas into one reply (see
        // derive.ts), so a chunk per emit is a sentence appearing,
        // not forty cards.
        if (looks) waiting += piece;
        else say(piece);
      }).finally(() => bridge?.close());

      await cliWrites;
      sayHeld();
      // What a subscription CLI wrote since its last write was looked at.
      if (cliTurn) await run.code.announceCode(cliSpan);
      noteAnswered(run, answering, turn, sentEstimate);
      return turn;
    } catch (err) {
      // Stopped mid-stream: the abort is ours, not the vendor failing.
      if (run.stopped()) return null;
      const detail = errorMessage(err);
      const status = err instanceof ProviderError ? err.status : null;
      console.warn(
        `[model] ${answering.provider}/${answering.model} attempt ${attempt + 1}: ${detail}`,
      );

      const stalled = err instanceof StallError;
      if (stalled) stalls += 1;
      /* A subscription CLI streams its own limit line as the answer and then reports the failure. Taken back, so the
         provider can be set aside and the message goes on to the next model instead of ending on that line. */
      const echoed = saidHere.trim() !== "" && saidEchoOf(saidHere, detail);
      if (echoed) {
        run.emit("turn.agent.text", "agent", { text: saidHere, retract: true });
        result.reply = result.reply.slice(0, result.reply.length - saidHere.length);
        run.streamed = Math.max(0, run.streamed - saidHere.length);
        delivered = 0;
        saidHere = "";
      }
      /* What the failure leads to (server/modelcall.ts afterFailure): a lower output limit, the next provider, the
         same one again, or the error said. */
      const verdict = afterFailure({ status, detail, stalled, stalls, delivered, attempt, limitRetried, outputTokens: run.outputTokens, mayMove: run.mayMove, talkFast: Boolean(run.talkFast) });
      if (verdict.shrink) {
        run.outputTokens = FALLBACK_OUTPUT_TOKENS;
        limitRetried = true;
        attempt -= 1;
        continue;
      }
      const { retryable, cool } = verdict;
      /* Its failure line was the only thing it said: asking the same one again would only say it again. */
      const again = echoed ? false : retryable;
      /* A subscription whose sign-in the vendor refused: it counts as signed out until the person signs in again
         (Automatic passes over it), they are told once wherever they are, and what this turn says carries the
         sign-in itself (`signin`: the thread draws it under the line). */
      const refusedCli = status === 401 ? signInCliOf(answering.provider) : null;
      const signin = refusedCli ? { provider: answering.provider, label: vendorLabel(answering.provider) } : null;
      if (refusedCli) host.subscriptionLapsed(answering.provider as "claude-cli" | "gemini-cli", session.id);
      if (cool) {
        const moved = await moveOn(run, answering, cool, signin, detail);
        if (moved === "held") return null;
        if (moved === "moved") {
          attempt -= 1;
          continue;
        }
      }

      if (again) {
        /* The wait before it is asked again can be most of a minute: the line under the thread says who is not answering,
           and the Logs page keeps it. */
        const who = vendorLabel(answering.provider);
        run.emit("system.log", "system", {
          message: `${who} (${answering.model}) ${stalled ? "went quiet" : "did not answer"}: ${detail}. Asked again.`,
          quiet: true, activity: stalled ? `${who} went quiet; asking again` : `${who} is not answering; asking again`,
        });
        await sleep(retryDelay(attempt, err instanceof ProviderError ? err.retryAfterMs : null));
        continue;
      }

      // Said out loud rather than swallowed: a canned reply in place
      // of a real one is indistinguishable from the model working,
      // and what people need to know is whether their key is wrong or
      // the vendor is simply busy.
      const vendor = vendorLabel(answering.provider);
      result.error =
        `${vendor} (${answering.model}) did not answer: ${detail}` +
        (stalled ? `. It may be busy; try again in a minute, or pick another model.` : "");
      run.emit("system.error", "system", { error: result.error, ...(signin ? { signin } : {}) });
      return null;
    }
  }
  return null;
}

/**
 * What the turn cost, written down at the moment it happened. Prices move, so re-pricing an old turn later from
 * today's table would quietly rewrite history; the ledger keeps the figure that was in force when the call was made.
 * One entry per model call, so a turn that used six tools is billed as the six calls it actually was.
 */
function noteAnswered(run: TurnRun, answering: Target, turn: ChatTurn, sentEstimate: number): void {
  const { context, active, tools } = run;
  if (!turn.usage.estimated) calibrateTokens(answering.model, sentEstimate, turn.usage.input);
  const { cost, priced, cache } = run.charge(answering.model, turn.usage, answering.provider);
  run.emit("usage.turn", "system", {
    provider: answering.provider,
    model: answering.model,
    /* Answered by Automatic's model for quick or hard tasks: not the chat's main model (router.ts answeredBy). */
    ...(run.taskRole && answering.model === active.model && answering.provider === active.provider ? { task_role: run.taskRole } : {}),
    /* As people know them, for the line under each reply that says which model wrote it. */
    provider_label: vendorLabel(answering.provider),
    model_label: modelsFor(answering.provider).find((m) => m.id === answering.model)?.label ?? answering.model,
    subscription: Boolean(providerSpec(answering.provider)?.cli),
    input_tokens: turn.usage.input,
    output_tokens: turn.usage.output,
    cached_tokens: cache.read,
    cache_write_tokens: cache.write,
    tools_changed: run.lastToolKey !== null && run.lastToolKey !== tools.map((t) => t.name).join(","),
    /* Our estimate of the request beside the vendor's count: how far apart they are is what calibrate learns. */
    estimated_input: sentEstimate,
    cost_usd: cost,
    priced,
    estimated: turn.usage.estimated,
    context: context.gauge(run.pinned),
  });

  run.lastToolKey = tools.map((t) => t.name).join(",");
  /* A subscription that answered is signed in, whatever a refused turn said of it before. */
  const answeredCli = signInCliOf(answering.provider);
  if (answeredCli) noteSignInWorked(answeredCli);
  /* And a provider said to be out is back: the next outage is news again. */
  if (providerBack(answering.provider)) log("info", "router", `${answering.provider} answers again`);
}

/**
 * A provider set aside after a failure a retry will not mend: "moved" when the turn goes on with the next one (asked
 * again on it), "held" when the next is the person's choice to make (said, and the call ends), "stay" when there is
 * nowhere to move to.
 */
async function moveOn(
  run: TurnRun, answering: Target, cool: Parameters<typeof coolDown>[1],
  signin: { provider: string; label: string } | null,
  detail = "",
): Promise<"moved" | "held" | "stay"> {
  const { session, host, result } = run;
  /* Set aside until the vendor's own reset time when it gives one (router.ts resetAfterMs), else the default wait. */
  coolDown(answering.provider, cool, Date.now(), detail);
  const next = host.providerFor(session).active;
  if (next.held && next.problem) {
    /* Not retried: the provider is set aside, and the one after it is the person's choice to make. */
    result.error = next.problem;
    run.emit("system.error", "system", { error: next.problem, ...(signin ? { signin } : {}) });
    return "held";
  } else if (next.provider && !next.problem && (next.provider !== answering.provider || next.model !== answering.model)) {
    /* Said once, not on every round and not again in the next chat: the same outage is news only the first
       time (router.ts firstToSay), until that provider answers again. After that the move is quiet: the line
       under the thread and the header's pill say where the chat is. */
    const news = firstToSay(answering.provider, cool);
    const where = `${vendorLabel(next.provider)} (${next.model || "its default model"})`;
    const sameVendor = next.provider === answering.provider;
    const subscription = Boolean(providerSpec(answering.provider)?.cli);
    const until = coolingReset(answering.provider);
    const said = coolSentence(answering.provider, vendorLabel(answering.provider), cool, subscription, until);
    const message = signin
      ? `${signin.label}'s sign-in has expired, so this chat moved to ${where} for now. Sign in again to go back to the subscription.`
      : sameVendor
        ? `${said} on ${answering.model}, so this chat moved to its ${next.model} instead.`
        : `${said}, so this chat moved to ${where}. Chats use it until ${vendorLabel(answering.provider)} answers again.`;
    /* The one it moved to costs much more than the one that went out: said here, not only in the model's own note, so
       the person is not surprised by the bill. The message still goes -- it is never held back for the cost. */
    const messageWithCost = next.dearer ? `${message} ${next.dearer}` : message;
    run.emit("system.log", "system", {
      message: messageWithCost, activity: `Moved to ${vendorLabel(next.provider)}`,
      ...(news ? {} : { quiet: true }),
      ...(signin && news ? { signin } : {}),
    });
    if (news && !signin) {
      host.notify({ tone: "info", title: `${vendorLabel(answering.provider)} ${coolWordsFor(answering.provider, cool, subscription)}`, detail: message, session: session.id }, "notices");
    }
    run.taskRole = null;
    run.taskHeld = "";
    run.active = run.byTask(next);
    /* The instructions say which provider answers ("This turn is being generated by ..."): built for the one
       that failed, they would have the stand-in call itself by that name. A new provider has no cache to keep warm, so they
       are built again for it, and the rounds after this one keep them. */
    ({ pinned: run.pinned, note: run.turnNote } = await host.systemInstructionFor(session.id, await run.settleRecall(), run.active, run.text, run.carriedThrough ?? 0));
    run.context.setTurnNote(run.turnNote);
    run.sayRoute("provider");
    return "moved";
  }
  return "stay";
}
