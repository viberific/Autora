/**
 * One turn of the agent loop, and the state it carries from step to step (runTurn in server.ts; played by
 * server/turn/play.ts). The model answering and how hard it thinks, the voice of a spoken turn, the tools offered, what
 * the loop watch has seen, what has been said: kept here, on one object, instead of in a web of closures, so each part of
 * the turn (askmodel.ts, handle.ts, rounds.ts, ...) is a function of the run it serves.
 *
 * Built inside the turn's try: making it chooses the model and says so (turn.route), as the start of the turn always has.
 */
import { DataUrlSieve } from "../datasieve";
import { fromDataUrl, putBlob } from "../blobs";
import { ErrorBudget } from "../errorbudget";
import { LoopWatch } from "../loopwatch";
import { loadBudget } from "../budgetstore";
import type { ContextEngine } from "../context";
import type { ChatTurn } from "../llm";
import { streamChat } from "../llm";
import type { MemoryGraph, MemoryRecord, Recalled } from "../memory";
import { endpointPinFor, isAutomatic, recordUsage, state, type Resolved } from "../state";
import { contextWindow, isPriced, modelsFor, priceCall, providerSpec, vendorLabel } from "../providers";
import { historyFor } from "../history";
import { smartRecall, type Judge } from "../recall";
import { conversationTargets, mainTarget, taskModelChoice, type Target } from "../roles";
import { coolingFor, coolWords, coolWordsFor, gearLabel, lastTurnOf, routeTurn, type Route } from "../router";
import { takesEffort } from "../modelprofile";
import { getAgent } from "../agents";
import { talkVoice } from "../talkvoice";
import { withoutUnloaded } from "../toolload";
import { availableTools, type ToolContext, type ToolSpec } from "../tools";
import type { Session, TurnOptions, TurnResult } from "../session-types";
import type { PayloadFor } from "../../src/lib/types";
import { errorMessage } from "../../src/lib/errors";
import { CARRY_MS, MAX_OUTPUT_TOKENS, THINK_LONGER } from "./constants";
import { researchFor } from "./research";
import { WorkRecall } from "./recall";
import { TurnCode } from "./code";
import type { TurnHost } from "./host";

type Settled = { recalled: Recalled[]; judged: boolean; problem?: string };
/** What a step offers the model: the tools, and in talk mode until the hand-over, think_longer. */
type Offered = ToolSpec | typeof THINK_LONGER;

export class TurnRun {
  /* A spoken turn answers without thinking first, unless the person has asked
     for the thinking back in Settings -> Voice. Measured against DeepSeek: a
     spoken question answered in about half a second without thinking, and
     after a second or two with it -- and on a question worth answering at any
     length, thinking spent the entire output budget before saying a word, so
     live voice was heard as silence followed by nothing. */
  readonly fast: boolean;
  /** The model that picks this turn's memories, fixed for the turn. */
  readonly judge: Judge | null;
  /** Which memories this turn gets: started at once, awaited just before the instructions are written. */
  private readonly recalling: Promise<Settled>;

  /* Settings' choice, or an Organization agent's own model when one is running (server/roles.ts). Changes when Automatic
     chose it and it fails for a reason a retry will not mend (its limit, its quota, its key): the turn moves to the next
     provider Automatic would choose (see askModel). */
  active: Resolved;
  readonly connected: boolean;
  /* A provider that cannot answer (out of credit, refused, gone, not responding) is set aside and the turn moves to the
     next one that can: on Automatic, and for a provider named in Settings or by /model (state.ts standInFor). Only an
     Organization agent's own model is kept, since that agent was built around it. */
  readonly mayMove: boolean;
  /* How hard the model thinks this turn (server/router.ts): chosen when the turn began, stepped up from the next
     round when the turn goes worse than it read. Said in the log, where the header's thinking pill reads it. */
  route: Route;
  /* The model the task gets (server/roles.ts modelForGear): Automatic's quick-tasks model for Fast and Low thinking, its
     hard-tasks model for High (filled in by itself, or as chosen under Automatic in Settings). Fixed for the turn: a step
     up later in it changes the thinking, not the model, so the turn keeps one prompt cache. A chat's own model (/model)
     and an agent's are used as chosen. */
  taskRole: "quick" | "hard" | null = null;
  /* The model making the calls right now, for the model scores: a tool call it got wrong counts against it alone. */
  speaking: { provider: string; model: string } | null = null;
  /* Why a task's model was not taken (the move would re-read a long chat without its cache): said in the pill. */
  taskHeld = "";
  private readonly before: ReturnType<typeof lastTurnOf>;
  /** Where this turn's struggles start in the log: the step-up counts the failures after it. */
  readonly turnFrom: number;
  nudgedTotal = 0;

  /* Which model answers, this turn and this step.
     A spoken turn is answered by the provider's fast model when one is named
     in Settings -> Model, and hands the turn over the moment it turns out to
     be more than a sentence (see THINK_LONGER). One voice answers either
     way: the fast model's line, then the reasoning model's conclusion. */
  readonly talkFast: string;
  /* The one voice in a spoken turn: the fast model when the provider has one
     named, and the provider's own model otherwise. It does not change for
     the length of the turn, whatever the work turns out to need. */
  readonly voice: string;
  /* Whether the reasoning model has the work. It thinks and uses tools in
     this same turn and this same conversation, but it does not speak: what
     it writes is kept, handed to the voice, and said by the voice. */
  handedOver = false;
  /* A spoken turn on a provider with no fast model for talk mode: its own model answers, and what it writes is said
     only when it is a line or two (server/voiceline.ts). A longer answer has a line or two said for it, and the whole of
     it is folded under that line, shown but never said. */
  readonly writesForVoice: boolean;
  /* The person wrote @Name and the agent has reported in this chat under its own name (agent.back): the lead
     has nothing to add, and the round it would spend retelling the report is the thinking that comes after
     the answer. */
  readonly addressedAgents: boolean;
  agentsSpoke = false;
  /* The task the voice handed over, and what the worker has done since --
     the material the voice reads to keep talking while the work is going. */
  handedTask = "";
  narratedStart = false;
  workerSaid = "";
  readonly work: string[] = [];
  streamed = 0;
  /* Whether any tool actually ran this turn. The two ways a turn ends
     with no words are not the same thing: the provider never answered
     (an error is already in the log), or tools ran and the model simply
     never wrote a closing line. Pointing at work that did not happen is
     its own small lie. */
  ranSomething = false;
  /* Why the loop watch ended the turn, when it did: the next turn is told. */
  loopReason: string | null = null;
  /* Rounds of tool calls, and the skills loaded: a turn far past what its skills usually take is told so, once. */
  rounds = 0;
  readonly skillsFollowed = new Set<string>();
  budgetSaid = false;
  bookkeepingSaid = false;
  /* One per turn, and outside the retry loop on purpose: a retry only
     happens when nothing has been said yet, so the sieve is empty, and
     a fresh one per attempt would be the same object with more steps. */
  readonly sieve = new DataUrlSieve();

  /* ---- From here on, set by connect(): a turn with a model to ask. ---- */

  /* Refreshed when something it depends on changes rather than blindly
     every step: a tool the agent writes with tool_create is still usable
     on the very next step, because writing one bumps the generation that
     the key below is built from. */
  tools: Offered[] = [];
  lastOfferedKey: string | null = null;
  /* The tool list of the last model call: a change in it breaks the
     provider's cache, and the usage record says when that was why. */
  lastToolKey: string | null = null;
  /* The conversation lives in the session's context engine for the
     length of the turn: rebuilt from the log (minus whatever has been
     folded into anchored memory), then grown by each round of tool
     calls. A background compaction may swap part of it out between
     any two steps; nothing here waits for one. */
  context!: ContextEngine;
  /* Carried on from the last turn when it ended moments ago on the same model and the vendor still holds it in
     cache: what it read and ran is then a cheap cache read, not reading done again. */
  carriedThrough: number | null = null;
  canReadVault = false;
  /** Lowered for the rest of the turn if the model refuses the default. */
  outputTokens = MAX_OUTPUT_TOKENS;
  /* The voice of a spoken turn (server/talkvoice.ts): what is said, and the writing folded under it. */
  talk!: ReturnType<typeof talkVoice>;
  private spans = 0;
  /* Once per turn, not per round: the instructions must open every
     round's request identically for the provider's cache to serve
     them, and so must everything the note is attached ahead of.
     Built again when the turn moves to another provider (askModel), since they name the one answering. */
  pinned = "";
  turnNote = "";
  watch!: LoopWatch;
  /* Failures that say the same thing however the arguments were varied,
     which the exact-call counts in the loop watch never add up. */
  errors!: ErrorBudget;
  /* Whether this turn's stop has already been written down as a dead end (by the error budget). */
  deadEndKept = false;
  loopStop: string | null = null;
  /** Steps in a row that came back empty or cut off, each answered by
      telling the model to carry on. Reset by any step that asks for
      a tool. */
  nudges = 0;
  /* Sites this turn was sent to read up on before acting, and how often. */
  readonly groundingTold = new Map<string, number>();
  /* What memory holds about what the agent is doing now and where it goes (server/turn/recall.ts). */
  recall!: WorkRecall;
  /* The project's folder, what is written there and the check that tests it (server/turn/code.ts). */
  code!: TurnCode;

  constructor(
    readonly host: TurnHost,
    readonly session: Session,
    readonly text: string,
    readonly opts: TurnOptions,
    readonly result: TurnResult,
    /** Whose mind this turn reads and writes: Autora's, or the agent's own. */
    readonly mind: MemoryGraph,
  ) {
    const { emitEvent, agentRuns } = host;
    this.fast = opts.spoken === true && !state.speech.liveThinking;
    /* Which memories this turn gets: chosen by a model for what the request means (server/recall.ts), the word ranking
       (server/memory.ts) when it cannot answer in time, pinned ones always. Started now and awaited just before the
       instructions are written, so the setup in between is not spent waiting. Small talk is not worth a call. */
    const conversation = host.conversationSoFar(session);
    this.judge = opts.quick ? null : host.recallJudge(session.id);
    this.recalling = smartRecall(
      mind, { request: text, conversation },
      this.judge,
      () => mind.recallForTurn(text, conversation),
      host.recallBudget(),
    ).catch(() => ({ recalled: mind.recallForTurn(text, conversation), judged: false }));

    this.active = host.providerFor(session).active;
    const { note: ownModelNote } = host.providerFor(session);
    if (ownModelNote) emitEvent(session, "system.log", "system", { message: ownModelNote });
    this.connected = Boolean(this.active.provider) && !this.active.problem;
    this.mayMove = !(agentRuns.get(session.id) && getAgent(agentRuns.get(session.id)!.agent)?.model?.model);
    if (this.active.standIn && this.active.provider) {
      emitEvent(session, "system.log", "system", {
        message: `Answering on ${vendorLabel(this.active.provider)} while ${vendorLabel(this.active.standIn)} ${coolWordsFor(this.active.standIn, coolingFor(this.active.standIn) ?? "silent", Boolean(providerSpec(this.active.standIn)?.cli))}.`,
        quiet: true, activity: `On ${vendorLabel(this.active.provider)} while ${vendorLabel(this.active.standIn)} is out`,
      });
    }
    this.route = opts.route ?? routeTurn({ text, quick: Boolean(opts.quick) });
    this.before = lastTurnOf(session.events);
    this.active = this.byTask(this.active);
    if (this.connected) this.sayRoute();
    this.turnFrom = session.events.length;

    this.talkFast = opts.spoken === true ? this.active.fastModel : "";
    this.voice = this.talkFast || this.active.model;
    this.writesForVoice = opts.spoken === true && !this.talkFast;
    this.addressedAgents = !agentRuns.has(session.id) && host.namedBeyond(session, text).length > 0;
  }

  /* The model that does the work, planning and building alike (server/roles.ts). */
  worker(): Target {
    return mainTarget(this.active);
  }

  /** The turn has been stopped: by the person, or by a newer message. */
  stopped(): boolean {
    return Boolean(this.host.running.get(this.session.id)?.stopped);
  }

  /** What aborts this turn's model calls when it is stopped. */
  signal(): AbortSignal | undefined {
    return this.host.running.get(this.session.id)?.signal;
  }

  /** An event of this chat, through server.ts emitEvent. */
  emit<K extends string>(kind: K, actor: string, payload: PayloadFor<K>, span?: string | null, blob?: string | null) {
    return this.host.emitEvent(this.session, kind, actor, payload, span, blob);
  }

  /** A new span for one step's cells. */
  nextSpan(): string {
    return `span-${this.session.id}-${this.session.seqCounter}-${this.spans++}`;
  }

  /** Await the recall once, and say what came of it. */
  async settleRecall(): Promise<MemoryRecord[]> {
    const { session, result, mind } = this;
    const { recalled, judged, problem } = await this.recalling;
    console.log(`[recall] ${judged ? "chosen by the model" : "by words"}: ${recalled.length} memor${recalled.length === 1 ? "y" : "ies"}${problem ? ` (${problem})` : ""}`);
    const uniqueAccessed = recalled.map((r) => r.record);
    result.recalled = [...new Set([...uniqueAccessed.map((r) => r.id), ...result.recalled])];
    if (uniqueAccessed.length > 0) {
      // How often a memory is used is a write: an incognito chat leaves the
      // graph exactly as it found it.
      if (!session.incognito) mind.touch(uniqueAccessed.map((r) => r.id));
      this.emit("memory.recall", "agent", {
        ids: uniqueAccessed.map((r) => r.id),
        titles: uniqueAccessed.map((r) => r.title),
        kinds: uniqueAccessed.map((r) => r.kind),
        reasons: recalled.map((r) => r.reason),
      });
    }
    return uniqueAccessed;
  }

  /* Automatic picked the provider, so it may pick another; an agent's own model, or one named in Settings, is kept. */
  byTask(r: Resolved): Resolved {
    const { session, route, before } = this;
    if (session.model || !this.mayMove || !r.provider || r.problem || !r.tasks) return r;
    if (!r.tasks.quick && !r.tasks.hard) return r;
    /* The model that answered this chat last, and when: whose prompt cache is warm. */
    const lastCall = [...session.events].reverse().find((e) => e.kind === "usage.turn" && typeof e.payload?.provider === "string");
    const choice = taskModelChoice({
      main: mainTarget(r), gear: route.gear, tasks: r.tasks,
      last: lastCall ? { provider: String(lastCall.payload.provider), model: String(lastCall.payload.model ?? ""), at: lastCall.ts * 1000 } : null,
      chatTokens: before.chatTokens ?? 0, now: Date.now(), cacheMs: CARRY_MS + 45_000,
      gearChanged: Boolean(before.previous) && before.previous !== route.gear,
      windowOf: (m) => contextWindow(m.provider, m.model)?.tokens ?? null,
    });
    this.taskHeld = choice.held ?? "";
    const t = choice.target;
    if (t.provider === r.provider && t.model === r.model) return r;
    const taskRole = t === r.tasks.hard ? "hard" : t === r.tasks.quick ? "quick" : null;
    this.taskRole = taskRole;
    const taskWhy = taskRole ? ` This turn reads as a ${taskRole} task, so it runs on ${modelsFor(t.provider).find((m) => m.id === t.model)?.label ?? t.model} (${vendorLabel(t.provider)}), ${isAutomatic() ? `the model for ${taskRole} tasks under Automatic in Settings` : `${vendorLabel(t.provider)}'s own model for ${taskRole} tasks`}.` : "";
    /* On another provider (a model the person chose for this part of the work): its own key and address; talk mode's
       model belongs to the main provider. */
    return { ...r, provider: t.provider, model: t.model, key: t.key, baseUrl: t.baseUrl, ...(t.provider === r.provider ? {} : { fastModel: "" }), why: `${r.why ?? ""}${taskWhy}`.trim() };
  }

  /* Whether the answering model is sent an effort at all (modelprofile.ts takesEffort): one that is not thinks at its
     own level whatever the gear, and the pill says so rather than claiming a level nobody sent. */
  sayRoute(why?: string): void {
    const { active, route, taskHeld, taskRole } = this;
    const takes = takesEffort(active.provider, active.model, active.baseUrl);
    const levelled = route.gear === "light" || route.gear === "deep" || Boolean(route.pinned && route.effort);
    const onModel = taskHeld ? `; ${taskHeld}`
      : taskRole ? `; on ${modelsFor(active.provider).find((m) => m.id === active.model)?.label ?? active.model}, your model for ${taskRole} tasks` : "";
    this.emit("turn.route", "system", {
      gear: route.gear, thinking: route.thinking, effort: takes ? route.effort ?? null : null,
      reason: (takes || !levelled ? route.reason : `${route.reason}; this model has no effort setting, so it thinks at its own level`) + onModel,
      ...(taskRole ? { task_role: taskRole } : {}),
      pinned: Boolean(route.pinned), label: gearLabel(route.gear), provider: active.provider, model: active.model,
      effort_supported: takes,
      ...(why ? { why } : {}),
    });
  }

  /* The tools of this step. think_longer is offered only while the voice
     still has work left to hand over. */
  async offered(): Promise<Offered[]> {
    const list = withoutUnloaded(await availableTools(), this.host.loadedTools(this.session));
    return this.talkFast && !this.handedOver ? [...list, THINK_LONGER] : list;
  }

  carryKey(): string {
    return `${this.worker().provider}/${this.worker().model}`;
  }

  /**
   * The turn has a model to ask: its tools, its conversation, its instructions and the parts that watch the work. In
   * the order the turn has always set them up, since several of them say something as they start.
   */
  async connect(): Promise<void> {
    const { host, session, text } = this;
    this.tools = await this.offered();
    this.context = host.engineFor(session.id);
    /* How much room this turn's model has, before anything is measured
       against it. The voice is the model that answers out loud, and the
       reasoning model is the one that does the work: both hold this same
       conversation, so the smaller window is the one that binds. */
    host.applyWindow(this.context, conversationTargets(this.active, this.talkFast ? this.voice : undefined));
    /* Not for a local server: it bills nothing for a prompt, cached or not, and its window is usually small.
       Otherwise the history is rebuilt from words (historyFor), as it always was. */
    this.carriedThrough = this.worker().provider === "local" ? null : this.context.canCarry(this.carryKey(), CARRY_MS);
    if (this.carriedThrough !== null) this.context.continueWith(historyFor(session, this.carriedThrough));
    else this.context.load(historyFor(session, this.context.foldedThroughSeq));
    this.canReadVault = this.tools.some((t) => t.name === "vault_read");
    this.talk = this.voiceOf();
    ({ pinned: this.pinned, note: this.turnNote } = await host.systemInstructionFor(session.id, await this.settleRecall(), this.active, text, this.carriedThrough ?? 0));
    this.context.setTurnNote(this.turnNote);
    this.watch = new LoopWatch(state.loop);
    this.errors = new ErrorBudget(3, 6, session.incognito ? {} : loadBudget(session.id));
    this.recall = new WorkRecall(this);
    this.code = new TurnCode(this);
    await this.code.start();
  }

  /** An image inlined into the reply becomes a card where it was
      written, rather than a screenful of base64. */
  show(found: string[]): void {
    for (const raw of found) {
      const decoded = fromDataUrl(raw);
      if (!decoded || !decoded.mime.startsWith("image/")) continue;
      this.emit("media.image", "agent", {
        alt: "image from the reply",
        caption: null,
        inline: true,
      }, null, putBlob(this.session.id, decoded.data, decoded.mime));
    }
  }

  /** What one call to a model cost, written down as it happened. */
  charge(model: string, usage: ChatTurn["usage"], provider = this.active.provider) {
    const priced = isPriced(provider, model);
    const cache = { read: usage.cached ?? 0, write: usage.cacheWrite ?? 0 };
    const { cost, parts } = priceCall(
      provider, model, usage.input, usage.output, cache.read, cache.write,
    );
    recordUsage({
      ts: Math.floor(Date.now() / 1000),
      session: this.session.id,
      provider,
      model,
      input: usage.input,
      output: usage.output,
      cost,
      parts,
      priced,
      estimated: usage.estimated,
      cached: cache.read,
    });
    return { cost, priced, cache };
  }

  /** Everything a tool needs from this session, handed in rather than
      imported, so server/tools.ts knows nothing about sessions. */
  contextFor(span: string): ToolContext {
    const { session, opts, mind, judge, context } = this;
    return this.host.toolContextFor({
      session, opts, mind, judge, context,
      worker: () => this.worker(),
      research: (question) => researchFor(this, question),
    }, span);
  }

  private voiceOf() {
    const { session, result, host } = this;
    return talkVoice({
      request: this.text,
      handedTask: () => this.handedTask,
      work: this.work,
      ask: async (brief, material, maxTokens, piece) => {
        const turn = await streamChat({
          provider: this.active.provider,
          model: this.voice,
          key: this.active.key,
          baseUrl: this.active.baseUrl,
          endpoint: endpointPinFor(this.active.provider, this.voice),
          system: brief,
          messages: [{ role: "user", text: material }],
          temperature: 0.6,
          maxTokens,
          /* Never a thought: this is the model whose job is to talk now. */
          thinking: "off",
          effort: "low",
          signal: this.signal(),
        }, piece);
        this.charge(this.voice, turn.usage);
      },
      stopped: () => this.stopped(),
      stream: (piece) => {
        host.sayText(session, "turn.agent.text", { text: piece });
        result.reply += piece;
        this.streamed += piece.length;
      },
      line: (said) => {
        this.emit("turn.agent.text", "agent", { text: said + " " });
        result.reply += said + " ";
        this.streamed += said.length;
      },
      detail: (written) => {
        this.emit("turn.agent.detail", "agent", { text: written });
        result.reply += `\n\n${written}`;
      },
      log: (message) => this.emit("system.log", "system", { message }),
      warn: (err) => console.warn(`[voice] ${this.active.provider}/${this.voice}: ${errorMessage(err)}`),
    });
  }
}
