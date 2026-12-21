/**
 * What a turn reaches in server.ts: the event bus, the per-chat maps and the services kept there, handed to the turn
 * (server/turn/run.ts) as one object built once in server.ts (`turnHost`). The turn's modules import nothing from
 * server.ts, which keeps it the one place those maps live and lets them be read on their own.
 *
 * The names are server.ts's own, so a line moved between the two reads the same in both.
 */
import type { ContextEngine } from "../context";
import type { Workspace } from "../codediff";
import type { MemoryGraph, MemoryRecord } from "../memory";
import type { PushKind } from "../push";
import type { Surface } from "../presence";
import type { Judge } from "../recall";
import type { Target } from "../roles";
import type { AutoraEvent, Notice, PreviewRun, RunningTurn, Session, TurnOptions } from "../session-types";
import type { Resolved } from "../state";
import type { ToolContext } from "../tools";
import type { PayloadFor } from "../../src/lib/types";

/** What the tool context reads of the turn it serves. Each is fixed for the whole turn. */
export type TurnScope = {
  session: Session;
  opts: TurnOptions;
  /** This chat's mind: Autora's, or an Organization agent's own (mindForId), not the shared graph. */
  mind: MemoryGraph;
  judge: Judge | null;
  /** The model doing the work. */
  worker: () => Target;
  research: (question: string) => Promise<string>;
  context: ContextEngine;
};

export interface TurnHost {
  /** Every event goes through here: redacted, logged, sent to the chat's sockets. */
  emitEvent<K extends string>(
    session: Session, kind: K, actor: string, payload: PayloadFor<K>, span?: string | null, blob?: string | null,
  ): AutoraEvent;
  /** A reply's words, joined for a moment before they become one event (server/heldtext.ts). */
  sayText(session: Session, kind: "turn.agent.text" | "vendor.delta", payload: { text: string; id?: string }): void;
  /** Turns that are running, and how to stop them: Stop and a newer message set `stopped` here. */
  running: Map<string, RunningTurn>;
  /** The app (Creator) window of each chat. */
  previews: Map<string, PreviewRun>;
  /** Organization agents running in a chat of their own. */
  agentRuns: ReadonlyMap<string, { agent: string }>;
  /** Chats whose turn wrote code, to be saved as a version when it ends. */
  codeTouched: Set<string>;
  /** The address the chat's live browser is on, or "". */
  pageOf(sessionId: string): string;
  /** Where a subscription CLI reaches Autora's tools for one model call (server/clibridge.ts). */
  bridgeAddress(): string;
  /** A scheduled run past its own budget: counted in the automation ledger, and why it stops; null when it may go on. */
  automationOverRun(sessionId: string): string | null;
  providerFor(session: Session): { active: Resolved; note: string | null };
  mindForId(sessionId: string): MemoryGraph;
  conversationSoFar(session: Session): string;
  recallJudge(sessionId: string): Judge | null;
  recallBudget(): number;
  systemInstructionFor(
    sessionId: string, recalled: MemoryRecord[], active?: Resolved | null, said?: string, recapAfter?: number,
  ): Promise<{ pinned: string; note: string }>;
  engineFor(sessionId: string): ContextEngine;
  applyWindow(engine: ContextEngine, models: { provider: string; model: string }[]): void;
  loadedTools(session: Session): Set<string>;
  toolContextFor(turn: TurnScope, span: string): ToolContext;
  namedBeyond(session: Session, text: string): readonly unknown[];
  backgroundCall(
    sessionId: string, system: string, prompt: string, maxTokens: number, temperature?: number, retryEmpty?: boolean,
    signal?: AbortSignal,
  ): Promise<string>;
  askPermission(
    session: Session, what: { tool: string; rendered: string; reason: string; remember?: boolean },
  ): Promise<{ approved: boolean; remember?: boolean; response?: string }>;
  modelGuard(
    session: Session, spec: { name: string }, args: Record<string, any>, request: string, reason: string,
  ): Promise<string | null>;
  askAboutHeld(session: Session, spec: { name: string }, args: Record<string, any>, held: string, said: string): Promise<boolean>;
  heldFor(sessionId: string, name: string, args: Record<string, any> | undefined): string | null;
  untilSpoken(sessionId: string, id: string | undefined): Promise<void>;
  untilStopped<T extends { ok: boolean; summary: string }>(sessionId: string, call: Promise<T>): Promise<T>;
  takeAmendments(sessionId: string): string[];
  noteFlowsOf(sessionId: string, tool: string, args: Record<string, unknown> | undefined): void;
  workspaceFor(sessionId: string): Workspace;
  touchPresence(
    sessionId: string, surface: Surface, subject: string, kind: string, detail: string,
    opts?: { leaseMs?: number; tell?: boolean },
  ): void;
  announcePresence(sessionId: string): void;
  notify(notice: Omit<Notice, "id" | "ts">, phone?: PushKind): void;
  subscriptionLapsed(provider: "claude-cli" | "gemini-cli", session: string | null): void;
}
