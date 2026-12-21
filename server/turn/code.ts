/**
 * The turn's project folder (server/turn/run.ts `code`): the code each command writes, shown as cards; edits the
 * person made between the agent's commands, shown as theirs; and the project's check, worked out once the agent has
 * changed something and run as a visible terminal call.
 */
import path from "node:path";
import { listJobs } from "../background";
import type { DiffLine, FileChange as CodeChange, Workspace } from "../codediff";
import { endCheckState } from "../endchecks";
import { log } from "../logs";
import { latestRequirements } from "../requirements";
import { state } from "../state";
import { noteCheck } from "../taskledger";
import { latestTodos } from "../todos";
import { findTool, runTool, terminalDir } from "../tools";
import { projectCheck, type CheckResult, type ProjectCheck } from "../verify";
import type { TurnRun } from "./run";

/** At most this many files of one command get a card; the rest are counted. */
const MAX_CHANGE_CARDS = 12;

/** A change as the thread's diff card reads it: one text, +/-/space lines. */
function diffText(lines: DiffLine[], truncated: boolean): string {
  const out = lines.map((l) => (l.t === "~" ? "@@ ... @@" : `${l.t}${l.s}`));
  if (truncated) out.push("@@ ... more lines left out @@");
  return out.join("\n");
}

export class TurnCode {
  /* The folder's state before this turn's first command, so what each
     command writes can be shown. A folder with too many files is said
     once and left alone. */
  readonly workspace: Workspace;
  private workspaceWarned = false;
  private readonly canSeeCode: boolean;
  /** Checks run because an item was finished, a turn at most this many: a slow
      check after every small item would cost more than it finds. */
  itemChecks = 0;
  /* What the end-of-turn checks remember across rounds: whether something changed since the project check
     last ran, what it last printed, when the app window's code last changed (server/endchecks.ts). */
  readonly checks = endCheckState();
  /* The files this turn wrote, newest last: where a check is looked for when the person set none. */
  readonly changedFiles: string[] = [];
  /* The check for this turn, worked out once the agent has changed something (server/verify.ts projectCheck). */
  private check: ProjectCheck | null | undefined;

  constructor(private readonly run: TurnRun) {
    this.workspace = run.host.workspaceFor(run.session.id);
    this.canSeeCode = run.tools.some((t) => t.name === "terminal");
  }

  /** A folder watched before: whatever changed since the last turn is somebody else's work. */
  async start(): Promise<void> {
    if (!this.canSeeCode) return;
    if (this.workspace.hasBaseline) await this.personEdits(null);
    else await this.workspace.prime();
  }

  checkNow(): ProjectCheck | null {
    if (this.check === undefined || (this.check === null && this.changedFiles.length > 0)) {
      this.check = projectCheck(state.verify, terminalDir(), this.changedFiles);
    }
    return this.check;
  }

  /** Items finished so far: to-dos completed and asks marked done. */
  doneCount(): number {
    const { events } = this.run.session;
    return (latestTodos(events)?.items.filter((i) => i.status === "completed").length ?? 0) +
      latestRequirements(events).items.filter((r) => r.status === "done").length;
  }

  /* Edits to the project that the agent did not make -- the person's, in
     their own editor -- noticed between its commands, shown as cards of
     their own, and told to the agent so it works around them. Not when a
     background command is running, which writes files too: whose they are
     cannot be told. */
  async personEdits(span: string | null): Promise<void> {
    if (!this.canSeeCode) return;
    const { run } = this;
    const { session } = run;
    const files = await this.workspace.scan();
    if (files.length === 0 || listJobs().some((j) => j.session === session.id && j.state === "running")) return;
    for (const f of files.slice(0, MAX_CHANGE_CARDS)) {
      run.emit("file.edit", "user", {
        path: f.path, diff: diffText(f.lines, f.truncated), added: f.added, removed: f.removed,
        created: f.kind === "added", by: "person",
        ...(f.kind === "removed" ? { note: "removed" } : f.quiet ? { note: f.quiet } : {}),
      }, span);
      run.host.touchPresence(session.id, "code", f.path, "edit",
        `${f.kind === "added" ? "created" : f.kind === "removed" ? "deleted" : "edited"} ${f.path}${f.added || f.removed ? ` (+${f.added} -${f.removed})` : ""}`);
    }
  }

  /** After a command that changes things: the code it wrote, as cards. */
  async announceCode(span: string): Promise<void> {
    const { run, workspace } = this;
    const { session, host } = run;
    const files: CodeChange[] = await workspace.scan();
    if (workspace.tooMany && !this.workspaceWarned) {
      this.workspaceWarned = true;
      /* Not said in the chat: it is a limit of the code cards, not something the person can act on, and a broad
         folder like /host trips it every turn. */
      log("debug", "codediff", `${workspace.root} has too many files to follow; code written there is not shown as diff cards.`);
    }
    if (files.length > 0) host.codeTouched.add(session.id);
    for (const f of files) if (f.kind !== "removed") this.changedFiles.push(path.join(workspace.root, f.path));
    for (const f of files.slice(0, MAX_CHANGE_CARDS)) {
      run.emit("file.edit", "agent", {
        path: f.path,
        diff: diffText(f.lines, f.truncated),
        added: f.added,
        removed: f.removed,
        created: f.kind === "added",
        ...(f.kind === "removed" ? { note: "removed" } : f.quiet ? { note: f.quiet } : {}),
      }, span);
    }
    if (files.length > MAX_CHANGE_CARDS) {
      run.emit("system.log", "system", { message: `${files.length - MAX_CHANGE_CARDS} more files changed in that command.` });
    }
    /* A dev server updates the page by itself. A served folder is reloaded
       by a file watcher, which misses a file replaced in one go (sed -i,
       most editors) -- so the loop, which knows code just changed, does it
       too. Then find what that changed. */
    if (files.length > 0) {
      const preview = host.previews.get(session.id);
      if (preview?.opened && preview.how === "folder") {
        preview.live.clearConsole();
        void preview.live.reload().catch(() => undefined);
      }
    }
  }

  /** Run the person's project check as a visible terminal call and read what it printed. */
  async execCheck(check: ProjectCheck): Promise<CheckResult> {
    const { run } = this;
    const { command } = check;
    const span = run.nextSpan();
    run.emit("system.log", "system", {
      message: `Running the project's ${check.auto ? "own check (found in it; Settings can turn this off)" : "check"}: ${command}`,
    });
    const args = check.cwd === terminalDir() ? { command } : { command, cwd: check.cwd };
    run.emit("tool.call", "agent", { name: "terminal", args }, span);
    const started = Date.now();
    const outcome = await runTool(findTool("terminal")!, args, run.contextFor(span));
    const durationMs = Date.now() - started;
    if (outcome.exitCode !== undefined) {
      run.emit("pty.exit", "agent", { exit_code: outcome.exitCode ?? null, duration_ms: durationMs }, span);
    }
    run.emit("tool.result", "agent", {
      ok: outcome.ok,
      preview: outcome.preview ?? "",
      duration_ms: durationMs,
      ...(outcome.exitCode !== undefined ? { display: { exit_code: outcome.exitCode } } : {}),
    }, span);
    const checked: CheckResult = {
      command, auto: check.auto, exitCode: outcome.exitCode ?? null, ok: outcome.ok,
      output: run.context.ingest("terminal", outcome.summary, run.canReadVault),
    };
    noteCheck(checked.ok);
    return checked;
  }
}
