/**
 * A chat's own routes: the list of chats, one chat's settings, its events and pictures, a message, an interrupt, a
 * question answered, a command approved. Moved out of server.ts's startServer (docs/REVIEW-2026-12.md R17.4); nothing
 * changed in the move. What the routes need from the rest of the server arrives in `deps`.
 */

import { errorMessage } from "../../src/lib/errors";
import { lessonFrom } from "../../src/lib/learn";
import { LEAD_ID, findAgent } from "../agents";
import { attachmentRefs, folderFiles, notebookRefs } from "../attach";
import { getBlob } from "../blobs";
import type { PageRead } from "../browser";
import { probeBrowser } from "../chromium";
import { signInCliOf } from "../cli-signin";
import { cliSignedIn } from "../clibin";
import { folderOfChat, setChatFolder } from "../folders";
import { endLink, linkCard } from "../linkedwork";
import { MAX_FRAME_BYTES, clearFrame, putFrame } from "../liveview";
import { log } from "../logs";
import { PERMISSION_INFO, WORK_MODES, cleanAskWhen, isPermissions, isWorkMode, permissionsOf, type Permissions, type WorkMode, workMode } from "../modes";
import { endJoin } from "../officejoin";
import { presenceFor, type Surface } from "../presence";
import { projectNotebookRefs } from "../projectbook";
import { modelsFor, providerSpec } from "../providers";
import { isEffortSetting, isModelPin, lastTurnOf, switchCost } from "../router";
import type { EmitEvent, HeldSpoken, PendingApproval, PendingAsk, Session, SessionOrigin, TurnOptions, TurnResult } from "../session-types";
import type { AttachmentRef } from "../attach";
import type { LiveBrowser } from "../browser";
import type { Resolved } from "../state";
import type { WebSocket } from "ws";
import type { AskAnswer } from "../tools";
import { isAutomatic, spendByChat } from "../state";
import { untouchedChat } from "../untouched";
import { deleteSession, saveMeta } from "../store";
import { joinProjects } from "../tools";
import { buildTrace, traceText } from "../trace";
import express, { type Express, type Request, type Response } from "express";

interface SessionRouteDeps {
  agentRuns: Map<string, { agent: string; depth: number; chain: string[]; }>;
  amendments: Map<string, { id: string; text: string; }[]>;
  announcePresence: (sessionId: string) => void;
  awaitingApproval: Map<string, PendingApproval>;
  awaitingAsk: Map<string, PendingAsk>;
  broadcastBrowserState: (session: Session) => void;
  broadcastLiveStatus: (session: Session) => void;
  browserFor: (session: Session) => LiveBrowser;
  browsers: Map<string, LiveBrowser>;
  canAmend: (session: Session) => boolean;
  emitEvent: EmitEvent;
  forgetSession: (id: string) => void;
  heldSpoken: Map<string, HeldSpoken>;
  holdSpoken: (session: Session, id: string) => void;
  isDefaultTitle: (title: string) => boolean;
  metaOf: (session: Session) => { id: string; title: string; createdAt: number; pinned: boolean | undefined; origin: SessionOrigin | undefined; mode: WorkMode | undefined; permissions: Permissions | undefined; askWhen: string | undefined; learn: boolean | undefined; effort: "low" | "medium" | "high" | "off" | undefined; model: { provider: string; model: string; } | undefined; };
  newSession: (title: string, incognito?: boolean, origin?: SessionOrigin) => Session;
  noteAsks: (session: Session, text: string, duringWork: boolean) => void;
  previewStop: (session: Session, say?: boolean, keep?: boolean) => Promise<boolean>;
  pricedModel: (r: { provider: string; model: string; }) => { label: string; price: { input: number; output: number; } | null; };
  providerFor: (session: Session) => { active: Resolved; note: string | null; };
  releaseSpoken: (session: Session, id: string, go: boolean) => boolean;
  sessions: Map<string, Session>;
  sessionSockets: Map<string, Set<WebSocket>>;
  setChatAgent: (session: Session, agentId: string | null) => void;
  settleApproval: (requestId: string, decision: { approved: boolean; remember?: boolean; response?: string; }) => boolean;
  settleAsk: (askId: string, answer: AskAnswer) => boolean;
  startTurn: (session: Session, text: string, attachments?: AttachmentRef[], opts?: TurnOptions) => Promise<TurnResult>;
  stopTurn: (sessionId: string, why?: "person" | "superseded") => void;
  vendorLabel: (id: string) => string;
  withdrawAmendment: (session: Session, id: string) => boolean;
}

export function sessionRoutes(app: Express, deps: SessionRouteDeps) {
  chatRoutes(app, deps);
  turnRoutes(app, deps);
}

/** The chats themselves: listed, made, changed, removed, and what each holds (its events, pictures, trace, browser). */
function chatRoutes(app: Express, deps: SessionRouteDeps) {
  const { announcePresence, broadcastBrowserState, browserFor, browsers, emitEvent, forgetSession, isDefaultTitle, metaOf, newSession, previewStop, pricedModel, providerFor, sessionSockets, sessions, stopTurn, vendorLabel } = deps;


  // 2. Sessions List & Creation
  app.get("/api/sessions", (req: Request, res: Response) => {
    const spend = spendByChat();
    /* Incognito chats are not in it: there is nobody to come back to them,
       and the tab that opened one is the only thing holding its id. Nor are the
       sessions an agent run or an automated job made for itself: an agent must
       never make the person a chat, so they are not in their list. They are
       still there to be asked for with ?all=1, which is what the Chats page
       uses when the runs are wanted. */
    const showAll = req.query.all === "1" || req.query.all === "true";
    const list = Array.from(sessions.values())
      .filter((s) => !s.incognito && (showAll || (s.origin ?? "person") === "person"))
      .map((s) => {
      /* From the tallies kept alongside the events rather than by walking the
         log: this route is called whenever the rail is drawn, and for a
         session nobody has opened yet that would mean parsing a thread of
         68,000 lines to count three things. */
      const { turns, tools, errors } = s.counts;
      const cost = spend.get(s.id);
      return {
        id: s.id,
        title: s.title || `Session ${s.id.slice(-6)}`,
        /* Whether a window has this chat open right now, asked of the
           connections rather than remembered: the old flag was set true when
           the chat was made and never cleared, so every dot in the list was
           green and the colour said nothing. A chat with nobody in it is over,
           however recently it was used; one with a turn running is active
           whatever else is true, and the dot shows that with its halo. */
        live: (sessionSockets.get(s.id)?.size ?? 0) > 0,
        busy: s.busy,
        pinned: !!s.pinned,
        /* "person" for a chat the person opened, "agent"/"auto" for one made
           on its own behalf. Only the default list has to care. */
        origin: s.origin ?? "person",
        mode: workMode(s.mode),
        permissions: permissionsOf(s.permissions),
        ask_when: s.askWhen ?? "",
        learn: s.learn === true,
        effort: s.effort ?? null,
        model: s.model ?? null,
        created_at: s.createdAt,
        updated_at: Math.max(s.counts.lastTs, s.createdAt),
        events: s.counts.events,
        turns, tools, errors,
        cost: cost?.cost ?? 0,
        tokens: cost?.tokens ?? 0,
      };
    });
    /* Pinned first, then the ones in use: order by last activity, not by
       when the chat was first opened. A conversation started this morning and
       still going is the one to hand, and sorting by creation sank it below
       every throwaway chat opened after it. */
    list.sort((a, b) =>
      Number(b.pinned) - Number(a.pinned) ||
      (b.updated_at || b.created_at) - (a.updated_at || a.created_at));
    res.json(list);
  });


  app.patch("/api/sessions/:id", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    const { title: rawTitle, pinned, mode: rawMode, permissions: rawPerms, ask_when: rawWhen, learn: rawLearn, effort: rawEffort, model: rawModel } = req.body ?? {};
    if (rawTitle === undefined && typeof pinned !== "boolean" && rawMode === undefined &&
        rawPerms === undefined && rawWhen === undefined && typeof rawLearn !== "boolean" && rawEffort === undefined && rawModel === undefined) {
      return res.status(400).json({ error: "Nothing to change." });
    }
    if (rawMode !== undefined && !isWorkMode(rawMode)) {
      return res.status(400).json({ error: "A mode is one of: " + Object.keys(WORK_MODES).join(", ") + "." });
    }
    if (rawPerms !== undefined && !isPermissions(rawPerms)) {
      return res.status(400).json({ error: "Permissions are one of: " + Object.keys(PERMISSION_INFO).join(", ") + "." });
    }
    if (rawEffort !== undefined && rawEffort !== null && !isEffortSetting(rawEffort)) {
      return res.status(400).json({ error: "Effort is one of: off, low, medium, high (or null for Automatic)." });
    }
    if (rawModel !== undefined && rawModel !== null && !(isModelPin(rawModel) && providerSpec(rawModel.provider))) {
      return res.status(400).json({ error: "A model is { provider, model } naming a provider Autora knows (or null for the default)." });
    }
    if (rawWhen !== undefined && typeof rawWhen !== "string") {
      return res.status(400).json({ error: "ask_when is text: when you want to be asked." });
    }
    const title = typeof rawTitle === "string" ? rawTitle.trim().slice(0, 120) : "";
    if (rawTitle !== undefined && !title) return res.status(400).json({ error: "A title is required." });
    /* A switch to a model that costs much more per token (or off a subscription onto a bill) is asked about first: the
       reply is 409 with the price in words, nothing is changed, and the same request with `confirm: true` goes ahead. */
    if (rawModel !== undefined && req.body?.confirm !== true) {
      const was = session.model;
      const from = providerFor(session).active;
      session.model = isModelPin(rawModel) ? { provider: rawModel.provider, model: rawModel.model } : undefined;
      const resolved = providerFor(session).active;
      session.model = was;
      /* The model asked for is what is priced, even while another stands in for it (out of credit, not answering). */
      const to = resolved.standIn && isModelPin(rawModel) ? { provider: rawModel.provider, model: rawModel.model || resolved.model } : resolved;
      if (from.provider !== to.provider || from.model !== to.model) {
        const price = switchCost(pricedModel(from), pricedModel(to), lastTurnOf(session.events).chatTokens ?? 0);
        if (price.warn) return res.status(409).json({ error: "This switch costs more; confirm it to go ahead.", warning: { text: price.text, severe: price.severe } });
      }
    }
    /* Set for this conversation, and saved with it: the chat you are in is
       the one whose mode you are choosing, and it should still be in it when
       you come back to it. */
    if (rawMode !== undefined && rawMode !== workMode(session.mode)) {
      const mode = rawMode as WorkMode;
      session.mode = mode;
      /* A person choosing Build or Plan settles it; Agent starts over. */
      session.phase = mode === "agent" ? "plan" : undefined;
      emitEvent(session, "context.note", "system", {
        text: `Switched to ${WORK_MODES[mode].label}. ${WORK_MODES[mode].blurb}`,
        mode,
      });
      log("info", "sessions", `"${session.title}" is in ${mode} mode`);
    }
    if (rawPerms !== undefined && rawPerms !== permissionsOf(session.permissions)) {
      const perms = rawPerms as Permissions;
      session.permissions = perms;
      emitEvent(session, "context.note", "system", {
        text: `Permissions are now ${PERMISSION_INFO[perms].label}. ${PERMISSION_INFO[perms].blurb}`,
        permissions: perms,
      });
      log("info", "sessions", `"${session.title}" permissions: ${perms}`);
    }
    if (rawWhen !== undefined) session.askWhen = cleanAskWhen(rawWhen);
    if (rawEffort !== undefined && (rawEffort ?? undefined) !== session.effort) {
      session.effort = isEffortSetting(rawEffort) ? rawEffort : undefined;
      emitEvent(session, "context.note", "system", {
        text: session.effort === "off" ? "Thinking is now off in this chat (Fast)."
          : session.effort ? `Thinking effort is now ${session.effort}.` : "Thinking is back on Automatic: each message picks Fast or how hard to think.",
        effort: session.effort ?? null,
      });
      log("info", "sessions", `"${session.title}" effort: ${session.effort ?? "default"}`);
    }
    const modelKey = (m?: { provider: string; model: string } | null) => (m ? `${m.provider}/${m.model}` : "");
    if (rawModel !== undefined && modelKey(rawModel) !== modelKey(session.model)) {
      const before = providerFor(session).active;
      session.model = isModelPin(rawModel) ? { provider: rawModel.provider, model: rawModel.model } : undefined;
      const after = providerFor(session).active;
      const name = (r: { provider: string; model: string }) =>
        `${modelsFor(r.provider).find((m) => m.id === r.model)?.label ?? (r.model || "its own default model")} on ${vendorLabel(r.provider)}`;
      /* Moving a chat to another model mid-way is not free: the new model has no cache of it, so the next message
         re-reads the whole chat at the full input price, and its replies may read differently from here on. Said once,
         here, with the size, so the switch is a choice made knowing that. */
      const size = lastTurnOf(session.events).chatTokens ?? 0;
      const moved = before.provider !== after.provider || before.model !== after.model;
      const cost = moved && size >= 8_000
        ? ` The next message re-reads this chat (about ${Math.round(size / 1000)}k tokens) on the new model without a cache, so it costs more than usual, and replies may read differently from here on. For a different job, /clear starts clean.`
        : "";
      emitEvent(session, "context.note", "system", {
        text: (session.model ? `This chat now uses ${name(after)}.` : `This chat is back on ${isAutomatic() ? "Automatic" : "the model Settings names"}${after.provider ? ` (${name(after)})` : ""}.`) + cost,
        model: session.model ?? null,
      });
      /* Chosen here and not signed in: its sign-in, right under the line, rather than a failed message first. */
      const pinned = session.model ? signInCliOf(session.model.provider) : null;
      if (pinned && !cliSignedIn(pinned)) {
        emitEvent(session, "system.log", "system", {
          message: `${vendorLabel(session.model!.provider)} is not signed in, so this chat cannot use it yet. Sign in below; until then it is not used.`,
          signin: { provider: session.model!.provider, label: vendorLabel(session.model!.provider) },
        });
      }
      log("info", "sessions", `"${session.title}" model: ${modelKey(session.model) || "default"}`);
    }
    if (typeof rawLearn === "boolean" && rawLearn !== (session.learn === true)) {
      session.learn = rawLearn || undefined;
      const open = lessonFrom(session.events);
      /* Switched off in the middle of a lesson: it ends with the mode, so nothing stays highlighted. */
      if (!rawLearn && open) emitEvent(session, "learn.end", "person", { lesson: open.lesson.id, how: "left" });
      emitEvent(session, "context.note", "system", {
        text: rawLearn
          ? "Learn is on. Autora will show you how to use the tools, one highlighted step at a time, instead of doing the work for you."
          : "Learn is off. Autora works at its own speed.",
        learn: rawLearn,
      });
      log("info", "sessions", `"${session.title}" learn: ${rawLearn ? "on" : "off"}`);
    }
    if (title) session.title = title;
    if (typeof pinned === "boolean") session.pinned = pinned;
    saveMeta(metaOf(session));
    res.json({
      ok: true, title: session.title, pinned: !!session.pinned, mode: workMode(session.mode),
      permissions: permissionsOf(session.permissions), ask_when: session.askWhen ?? "", learn: session.learn === true,
      effort: session.effort ?? null, model: session.model ?? null,
    });
  });


  app.delete("/api/sessions/:id", async (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    /* An incognito chat is closed rather than deleted -- there is nothing on
       disk to remove -- and closing it is the point, so a turn still running
       in it is stopped instead of the request being refused. */
    const incognito = Boolean(session.incognito);
    if (session.busy) {
      if (!incognito) return res.status(409).json({ error: "Stop the session before deleting it." });
      stopTurn(session.id);
      session.busy = false;
    }
    // The browser and the app window are closed and waited for first, so the browser's sign-ins are saved before it goes.
    await browsers.get(session.id)?.close().catch(() => undefined);
    browsers.delete(session.id);
    await previewStop(session, false).catch(() => undefined);
    // A turn that began while they closed (a message sent, a schedule) is stopped: nothing is left to work in.
    if (session.busy) { stopTurn(session.id); session.busy = false; }
    forgetSession(session.id);
    if (!incognito) deleteSession(session.id);
    // No title of an incognito chat is in a log line: it may be a first message.
    log("info", "sessions", incognito ? "an incognito chat was closed" : `deleted "${session.title}"`);
    res.json({ ok: true });
  });



  app.post("/api/sessions", (req: Request, res: Response) => {
    /* An incognito chat is created like any other and kept differently: the
       flag is what makes the store refuse to write it and the listing leave
       it out. */
    const incognito = req.body?.incognito === true;
    /* New chat goes back to a chat nobody has used yet, if there is one, as if it had just been made. */
    if (req.body?.reuse === true && !incognito && !String(req.body?.title ?? "").trim()) {
      const held: unknown[] = Array.isArray(req.body?.held) ? req.body.held : [];
      const old = untouchedChat(sessions.values(), isDefaultTitle, held.map(String));
      if (old) {
        old.createdAt = Date.now();
        saveMeta(metaOf(old));
        return res.json({ id: old.id, incognito: false });
      }
    }
    const session = newSession(
      (req.body?.title || "").trim() || (incognito ? "Incognito" : "New chat"),
      incognito,
    );
    res.json({ id: session.id, incognito });
  });


  // 3. Session Events & Replay
  app.get("/api/sessions/:id/events", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }
    // A malformed number reads as the default, not as NaN, which matches
    // nothing and returned an empty thread.
    const fromSeq = parseInt((req.query.from_seq as string) || "0", 10) || 0;
    const limit = parseInt((req.query.limit as string) || "5000", 10) || 5000;
    // Events are in seq order: find where to start rather than test every one.
    const log = session.events;
    let lo = 0, hi = log.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (log[mid].seq < fromSeq) lo = mid + 1; else hi = mid;
    }
    res.json(log.slice(lo, lo + limit));
  });


  /**
   * 3b. The bytes behind a picture.
   *
   * Events carry an id; this hands over what it stands for. Ids are minted
   * once and never reused, so the answer for a given one can never change and
   * the response says so -- a session with four hundred frames in it is then
   * four hundred requests once, and none of them ever again.
   */
  app.get("/api/sessions/:id/blobs/:blob", (req: Request, res: Response) => {
    const blob = getBlob(req.params.blob);
    if (!blob || blob.session !== req.params.id) {
      return res.status(404).json({ error: "No such image" });
    }
    res.setHeader("Content-Type", blob.mime);
    // An SVG a model wrote into its reply is a blob too. Shown in an <img> it
    // is only a picture; opened on its own it would be a page on this origin,
    // running whatever script it carried. Sandboxed, it runs none.
    res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.setHeader("Content-Length", String(blob.data.byteLength));
    res.end(blob.data);
  });



  // 3c. The browser: what it is doing, and telling it to do something.

  /** Whether there is a browser at all, and whether a page is open in it. */
  /* Taking a surface from the agent, and handing it back. While the person
     holds one the agent does not use it, and goes on to other work. */
  /* Where a chat's time and tokens went, read back out of its log (see trace.ts). */
  app.get("/api/sessions/:id/trace", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "No such session." });
    const trace = buildTrace(session.events);
    res.json({ ...trace, text: traceText(trace) });
  });


  app.get("/api/sessions/:id/presence", (req: Request, res: Response) => {
    if (!sessions.get(req.params.id)) return res.status(404).json({ error: "Session not found" });
    res.json(presenceFor(req.params.id).view());
  });

  app.post("/api/sessions/:id/control", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    const surface = String(req.body?.surface ?? "");
    if (!["pdf", "office", "app", "browser", "code", "video"].includes(surface)) return res.status(400).json({ error: "surface is pdf, office, app, browser, code or video." });
    presenceFor(session.id).hold(surface as Surface, req.body?.hold === true);
    announcePresence(session.id);
    res.json(presenceFor(session.id).view());
  });


  app.get("/api/sessions/:id/browser", async (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    await probeBrowser();
    res.json(browserFor(session).status());
  });


  /**
   * Drive the page.
   *
   * The same calls the agent makes, exposed so a person can make them too --
   * which is what turns the browser card from a recording into something you
   * can take over. Every one of them emits its own events, so whatever drove
   * it, the transcript reads the same afterwards.
   */
  app.post("/api/sessions/:id/browser", async (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });

    const { ok, detail } = await probeBrowser();
    if (!ok) return res.status(503).json({ error: detail });

    const live = browserFor(session);
    const action = String(req.body?.action ?? "read");

    try {
      let read: PageRead | null = null;
      switch (action) {
        case "open":
          if (!req.body?.url) return res.status(400).json({ error: "Nowhere to go." });
          read = await live.goto(String(req.body.url));
          break;
        case "click":
          read = await live.click(Number(req.body?.ref));
          break;
        case "fill":
          read = await live.fill(
            Array.isArray(req.body?.values) ? req.body.values : [],
            Boolean(req.body?.submit),
          );
          break;
        case "scroll":
          read = await live.scroll({ dy: Number(req.body?.dy ?? 600) });
          break;
        case "back":
          read = await live.back();
          break;
        case "close":
          await live.close();
          browsers.delete(session.id);
          emitEvent(session, "browser.action", "agent", { action: "close", url: "" });
          broadcastBrowserState(session);
          return res.json({ ok: true, closed: true });
        default:
          read = await live.snapshot();
      }
      broadcastBrowserState(session);
      res.json({ ok: true, ...read });
    } catch (err) {
      const message = errorMessage(err);
      emitEvent(session, "system.error", "system", { error: `Browser: ${message}` });
      res.status(400).json({ error: message });
    }
  });
}

/** A chat's turns: a message, what is said while it works, an interrupt, a fresh start, a question or a command answered. */
function turnRoutes(app: Express, deps: SessionRouteDeps) {
  const { agentRuns, amendments, awaitingApproval, awaitingAsk, broadcastLiveStatus, canAmend, emitEvent, heldSpoken, holdSpoken, isDefaultTitle, metaOf, newSession, noteAsks, releaseSpoken, sessions, setChatAgent, settleApproval, settleAsk, startTurn, stopTurn, withdrawAmendment } = deps;

  // 4. Send Message / Agent Turn
  app.post("/api/sessions/:id/message", async (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }

    const text = (req.body?.text || "").trim();
    /* Files picked in the composer are uploaded before the message goes, so
       what arrives here are artifact ids. A message can be nothing but a
       picture: "look at this" is a complete request. */
    const asFiles = attachmentRefs(req.body?.attachments);
    /* A project folder picked in the composer comes as the files in it, newest first, as many as fit; a message that is
       nothing but a folder is a whole request, as a message of nothing but a file is. */
    const fromFolders = folderFiles(req.body?.folders, asFiles);
    const attachments = [...asFiles, ...fromFolders.files];
    /* A project folder comes with its notebook: what the chats in it did and decided, so this one carries on from there. */
    const notebooks = [...notebookRefs(req.body?.notebooks), ...(session.incognito ? [] : projectNotebookRefs(fromFolders.folders))]
      .filter((b, i, all) => all.findIndex((x) => x.id === b.id) === i);
    if (!text && attachments.length === 0 && notebooks.length === 0) {
      return res.status(400).json({ error: fromFolders.folders.length ? "That folder has nothing in it." : "Empty message" });
    }
    // The chat works in the project it was handed, even before a file in it is touched.
    if (!session.incognito) for (const folder of fromFolders.folders) if (!folderOfChat(session.id)) setChatFolder(session.id, folder);
    // A file given to this chat is this chat's work: an upload becomes its,
    // and one from another project brings this chat into that project's folder.
    if (!session.incognito && attachments.length) joinProjects(session.id, attachments.map((a) => a.id));

    /* Sent while the agent is working: unless the person asked to interrupt
       (or it carries files, is dictated, or is a command), it is added to the
       work in hand, not a reason to drop it. The running turn is told at its
       next step; it was not stopped, so nothing it has done is thrown away. */
    if (text && attachments.length === 0 && notebooks.length === 0 && req.body?.spoken !== true &&
        req.body?.mode !== "interrupt" && !text.startsWith("/") && canAmend(session)) {
      const waiting = amendments.get(session.id) ?? [];
      const id = `amend-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      waiting.push({ id, text });
      amendments.set(session.id, waiting);
      emitEvent(session, "turn.amend", "user", { text, id });
      noteAsks(session, text, true);
      return res.json({ ok: true, queued: true });
    }

    // The first message names the thread -- unless it was already given a
    // name, which renaming a fresh session before typing used to lose. The
    // tally is read rather than the log, which would load the whole thread.
    /* An incognito chat keeps the name it was given: naming a thread after
       its first message is a small record of that message, and this one is
       not written down anywhere. */
    if (!session.incognito && session.counts.turns === 0 && isDefaultTitle(session.title)) {
      /* A suggestion tapped says what it is in a few words, and those make a
         better name than the start of the instruction it sends. */
      const given = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const named = given || text || [...notebooks.map((b) => b.title), ...attachments.map((a) => a.name)].join(", ");
      const oneLine = named.replace(/\s+/g, " ");
      session.title = oneLine.length > 40 ? `${oneLine.slice(0, 37)}...` : oneLine;
      saveMeta(metaOf(session));
    }

    /* A turn that came in through the microphone, rather than through the
       keyboard. It is the same turn otherwise, and only the wait changes. */
    const spoken = req.body?.spoken === true;
    const fromDoc = req.body?.fromDoc === true;
    /* Said and maybe not finished (holdSpoken). Any newer message withdraws a spoken one still held. */
    const raw = req.body?.provisional;
    const provisional = spoken && typeof raw === "string" && /^[\w-]{1,64}$/.test(raw) ? raw : undefined;
    const held = heldSpoken.get(session.id);
    if (held) releaseSpoken(session, held.id, false);
    if (provisional) holdSpoken(session, provisional);

    res.json({ ok: true, queued: false, ...(fromFolders.left.length ? { left: fromFolders.left } : {}) });
    void startTurn(session, text, attachments, {
      spoken, ...(provisional ? { provisional } : {}), ...(fromDoc ? { fromDoc } : {}), ...(notebooks.length ? { notebooks } : {}),
    });
  });


  /* The person finished saying what a provisional spoken turn answers (go), or carried on talking (not go): see
     holdSpoken. Unknown or already settled is not an error -- the page asks once and moves on. */
  app.post("/api/sessions/:id/spoken", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    const id = typeof req.body?.id === "string" ? req.body.id : "";
    const go = req.body?.go === true;
    res.json({ ok: true, held: releaseSpoken(session, id, go) });
  });


  /* Live view: one frame, from the device, to the conversation being talked
     in. A raw body rather than base64 in JSON, because it is a picture at
     about a frame a second and base64 would be a third more bytes for nothing.
     The response says nothing about the picture: there is nowhere for it to go
     except the next turn, and nothing to name. */
  app.post(
    "/api/sessions/:id/frame",
    express.raw({ type: () => true, limit: MAX_FRAME_BYTES }),
    (req: Request, res: Response) => {
      const session = sessions.get(req.params.id);
      if (!session) return res.status(404).json({ error: "Session not found" });
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const mime = String(req.headers["x-frame-type"] ?? "image/jpeg").split(";")[0].trim();
      if (!putFrame(session.id, body, mime)) {
        return res.status(400).json({ error: "That is not a frame worth keeping." });
      }
      res.json({ ok: true });
    },
  );


  /* The camera went off, or the person left talk mode. Said out loud rather
     than left to go stale, so the next thing the agent is told is not "live
     view is on" for up to the length of the grace window. */
  app.delete("/api/sessions/:id/frame", (req: Request, res: Response) => {
    if (!sessions.get(req.params.id)) return res.status(404).json({ error: "Session not found" });
    clearFrame(req.params.id);
    res.json({ ok: true });
  });


  // 5. Interrupt current turn
  /* A message sent while the agent worked, taken back before the agent read it. */
  app.delete("/api/sessions/:id/amend/:amendId", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "No such session" });
    if (!withdrawAmendment(session, String(req.params.amendId))) {
      return res.status(409).json({ error: "The agent has already read that message." });
    }
    /* Deleting a message is also a hard stop: the person has changed their mind about what the agent is doing, so the turn
       is stopped the way Stop stops it (a running command killed, the loop ended before any further step), and nothing
       they deleted is waiting to restart it. */
    const wasBusy = session.busy;
    stopTurn(session.id);
    session.busy = false;
    broadcastLiveStatus(session);
    if (wasBusy) emitEvent(session, "system.log", "system", { message: "Turn stopped: a message was deleted before the agent read it" });
    res.json({ ok: true, stopped: wasBusy });
  });


  /* A join's line, Make a copy or Unlink (docs/PANACEA-SPEC.md, S-L8): the document's joined table becomes its own, or
     is taken out. The board takes the join off its canvas itself. */
  app.post("/api/sessions/:id/endjoin", async (req: Request, res: Response) => {
    if (!sessions.has(req.params.id)) return res.status(404).json({ error: "Session not found" });
    const { from, to, how, part } = (req.body ?? {}) as { from?: unknown; to?: unknown; how?: unknown; part?: unknown };
    if (typeof from !== "string" || typeof to !== "string" || (how !== "copy" && how !== "unlink")
      || (part !== undefined && (typeof part !== "string" || !/^[a-z0-9]{4,16}$/.test(part)))) {
      return res.status(400).json({ error: "Say which join, and copy or unlink." });
    }
    // A part (LK-5) is only ever a sheet's, kept by officejoin.
    res.json({ changed: part ? endJoin(req.params.id, from, to, how, part) : endJoin(req.params.id, from, to, how) || await endLink(req.params.id, from, to, how) });
  });


  /* A board's live card (S-L2): what an app's window shows now, a few lines, rows or a small picture (server/linkedwork.ts). */
  app.get("/api/sessions/:id/livecard", async (req: Request, res: Response) => {
    if (!sessions.has(req.params.id)) return res.status(404).json({ error: "Session not found" });
    const from = typeof req.query.from === "string" ? req.query.from : "";
    if (!/^engine:[a-z]{1,20}$/.test(from)) return res.status(400).json({ error: "Say which window." });
    res.json({ card: await linkCard(req.params.id, from) });
  });


  /** Who the chat talks to: { agent: "<id or name>" } hands it to that agent of the Organization, { agent: null } back to
      Autora. Takes effect from the next message; a turn already running finishes as it began. */
  app.post("/api/sessions/:id/agent", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    if (agentRuns.has(session.id)) return res.status(409).json({ detail: "This chat is an agent's task; it cannot be handed to another." });
    const ref = req.body?.agent;
    if (ref === null || ref === undefined || ref === "") {
      setChatAgent(session, null);
      return res.json({ agent: null });
    }
    const agent = findAgent(ref);
    if (!agent || agent.id === LEAD_ID) return res.status(404).json({ detail: `There is no agent "${String(ref)}".` });
    if (!agent.enabled) return res.status(409).json({ detail: `${agent.name} is switched off on the Organization page.` });
    setChatAgent(session, agent.id);
    res.json({ agent: { id: agent.id, name: agent.name } });
  });


  app.post("/api/sessions/:id/interrupt", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }
    const wasBusy = session.busy;
    /* Stop now reaches the work rather than just the flag: a running command
       is killed, an approval nobody answered is settled as declined, and the
       agent loop checks before every further step. Clearing `busy` alone left
       a `npm install` running to completion behind a UI that said it had
       stopped. */
    stopTurn(session.id);
    session.busy = false;
    broadcastLiveStatus(session);
    emitEvent(session, "system.log", "system", { message: "Turn interrupted by user" });
    res.json({ interrupted: wasBusy });
  });


  /** A new, empty chat with another's settings: mode, permissions, thinking, model and project folder. */
  function chatLike(from: Session): Session {
    const to = newSession("New chat", false);
    to.mode = from.mode;
    to.permissions = from.permissions;
    if (from.askWhen) to.askWhen = from.askWhen;
    to.effort = from.effort;
    if (from.model) to.model = from.model;
    to.learn = from.learn;
    if (to.mode === "agent") to.phase = "plan";
    saveMeta(metaOf(to));
    const folder = folderOfChat(from.id);
    if (folder) setChatFolder(to.id, folder);
    return to;
  }


  /**
   * /clear: the conversation starts over in a new chat with this one's settings, so the model reads nothing of the old
   * one (and pays for none of it). The old chat stays in the list, whole: nothing is deleted.
   */
  app.post("/api/sessions/:id/clear", (req: Request, res: Response) => {
    const from = sessions.get(req.params.id);
    if (!from) return res.status(404).json({ error: "Session not found" });
    if (from.busy) return res.status(409).json({ error: "Stop the agent first: it is still working in this chat." });
    const to = chatLike(from);
    res.json({ id: to.id });
  });


  /**
   * The message a "Start a new chat for this" card offered, moved to a chat of its own: the same mode, permissions and
   * project folder (with its notebook, so what was decided carries over), the long chat's turn stopped, and a line left
   * there saying where it went.
   */
  app.post("/api/sessions/:id/fresh", (req: Request, res: Response) => {
    const from = sessions.get(req.params.id);
    if (!from) return res.status(404).json({ error: "Session not found" });
    const text = String(req.body?.text ?? "").trim();
    if (!text) return res.status(400).json({ error: "Say what to start the new chat with." });
    if (from.busy) {
      stopTurn(from.id);
      from.busy = false;
      broadcastLiveStatus(from);
    }
    const to = chatLike(from);
    const folder = folderOfChat(from.id);
    const notebooks = folder ? projectNotebookRefs([folder]) : [];
    emitEvent(from, "system.log", "system", { message: "Moved to a new chat, to keep this one from growing: the message went with it." });
    const oneLine = text.replace(/\s+/g, " ");
    to.title = oneLine.length > 40 ? `${oneLine.slice(0, 37)}...` : oneLine;
    saveMeta(metaOf(to));
    res.json({ id: to.id });
    void startTurn(to, text, [], notebooks.length ? { notebooks } : {});
  });


  /** An answer to a question the agent asked. */
  app.post("/api/sessions/:id/ask/:askId", (req: Request, res: Response) => {
    const pending = awaitingAsk.get(req.params.askId);
    if (!pending || pending.sessionId !== req.params.id) {
      return res.status(404).json({ error: "That question is no longer waiting." });
    }
    const choices = Array.isArray(req.body?.choices)
      ? req.body.choices.map((c: unknown) => String(c)).slice(0, 20)
      : [];
    const text = typeof req.body?.text === "string" ? req.body.text.slice(0, 4000) : "";
    settleAsk(req.params.askId, {
      cancelled: Boolean(req.body?.cancelled),
      choices,
      text,
      who: "user",
    });
    res.json({ ok: true });
  });


  /**
   * Yes or no to a waiting tool call.
   *
   * The decision is emitted into the one session that asked, and the call that
   * is parked on it is released. It used to be broadcast to every session --
   * which put an answer to somebody else's question into your transcript --
   * and released nothing, because nothing was waiting.
   */
  app.post("/api/policy/:requestId", (req: Request, res: Response) => {
    const requestId = req.params.requestId;
    const approved = Boolean(req.body?.approved);
    const who = req.body?.who || "user";
    const response = typeof req.body?.response === "string" ? req.body.response : undefined;
    const remember = Boolean(req.body?.remember);

    const pending = awaitingApproval.get(requestId);
    const session = pending ? sessions.get(pending.sessionId) : null;

    if (session) {
      emitEvent(session, "policy.decision", "user", {
        request_id: requestId,
        requestId,
        decision: approved ? "allow" : "deny",
        approved,
        who,
        response,
        remember,
      });
    }

    const released = settleApproval(requestId, { approved, remember, response });

    /* An id nothing is waiting on is not an error: the card is still in the
       transcript after a restart, or after the prompt timed out, and clicking
       it then should say so rather than appear to work. */
    if (!released) {
      return res.json({
        ok: false,
        approved,
        who,
        detail: "Nothing is waiting on that request any more.",
      });
    }

    res.json({ ok: true, approved, who });
  });
}
