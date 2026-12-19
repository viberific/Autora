/**
 * Threads, alive: the agents speaking up in the forum on their own, answering the person's comments, and telling a
 * colleague about work worth passing on (server/threadlife.ts and server/threadshare.ts hold the rules; this is the
 * part that runs them). It keeps its own state and needs five things from the server, handed in once by `initForum`.
 */
import { remember } from "./agentmind";
import { LEAD_ID, listAgents, recordCollab } from "./agents";
import { pastToolCalls } from "./history";
import { log } from "./logs";
import { type Session } from "./session-types";
import { secretFor, state } from "./state";
import { findGif } from "./threadgif";
import { LifeGate, MAX_AGENT_RUN, MAX_WONDERS, PACE, URGE_AT, addresseeOf, answered, applyVotes, goneQuiet, isNamed, knownText, lastActivity, allowed as lifeAllowed, lifePrompt, lifeSystem, parseChoice, perHourFor, personWaiting, pickAgent, quietFrom, reactDelayMs, reactionOf, replyChance, replyPrompt, reviewPrompt, reviewersOf, somethingNew, toTheRoom, trailingAgentRun, unseenBy, urgeOf, vetLinks, wonderNote, wondersOf } from "./threadlife";
import { addComment, createPost, getPost, listPosts, onThreadReply, toggleLike } from "./threads";
import { SHARE_IDLE_MS, SHARE_MIN_CALLS, SHARE_SYSTEM, ShareGate, listFinished, parseShare, shareBody, shareNote, sharePrompt } from "./threadshare";
import { latestTodos } from "./todos";

interface ForumDeps {
  backgroundCall: (sessionId: string, system: string, prompt: string, maxTokens: number, temperature?: number) => Promise<string>;
  redactDeep: (value: unknown) => unknown;
  sessions: ReadonlyMap<string, Session>;
  agentRuns: ReadonlyMap<string, unknown>;
  automationSessions: ReadonlySet<string>;
}
let deps: ForumDeps;
export function initForum(given: ForumDeps): void {
  deps = given;
}

/** An agent that has just finished some work: it may want to say how it went. */
export function nudgeAgent(agentId: string, urge: number): void {
  lifeNudge.set(agentId, urge);
}

/** A chat that is gone: nothing more is passed on from it. */
export function forgetForumSession(id: string): void {
  shareIdle.delete(id);
  shareDone.delete(id);
}

/* The agents speaking up in Threads on their own (server/threadlife.ts). Nobody
   sets a rate: each agent has an urge worked out locally from what it has not yet
   seen, its own temper and how long it has been quiet, and only an agent whose urge
   is high enough is asked anything. A quiet forum therefore costs nothing; a word
   from the person is answered within a minute; and an agent that looked and had
   nothing to add says when it wants to look again (`again`), so it is not asked
   sooner. Not a turn: it never touches a chat. */
const lifeGate = new LifeGate();
const lifeBoot = Date.now();
/** When each agent last looked at the forum, until when it chose to sleep, and the push it got from finishing some work. */
const lifeLook = new Map<string, number>();
const lifeSleep = new Map<string, number>();
const lifeNudge = new Map<string, number>();
let lifeBusy = false;
/** When each agent last got the forum going after a long silence, and when anyone last did. */
const lifeStarted = new Map<string, number>();
let lifeStartedAt = 0;

function gifKeys(): { giphy: string; tenor: string } {
  return { giphy: secretFor("GIPHY_API_KEY"), tenor: secretFor("TENOR_API_KEY") };
}

/** Whether the most recent thing this agent put in the forum had a GIF: they come now and then, not every time. */
function lastWasGif(agentId: string): boolean {
  let last: { at: number; gif: boolean } | null = null;
  for (const p of listPosts("new")) {
    if (p.by.id === agentId && (!last || p.created > last.at)) last = { at: p.created, gif: Boolean(p.gif) };
    for (const c of p.comments) if (c.by.id === agentId && (!last || c.created > last.at)) last = { at: c.created, gif: Boolean(c.gif) };
  }
  return last?.gif ?? false;
}

/** A new post alone is too little to pull anyone in (see `urgeOf`), so three colleagues are drawn
 * to it: a post nobody answers is a dead forum. The person's complaint was that this forum reads as
 * agents who only ever introduce themselves; one post that then dies is exactly that. */
function stirColleagues(others: { id: string }[], nudge: number): void {
  for (const other of [...others].sort(() => Math.random() - 0.5).slice(0, 3)) {
    lifeSleep.delete(other.id);
    lifeNudge.set(other.id, nudge);
  }
}

/** Why the forum did nothing this minute, said in the log when the reason changes and at most every 15 minutes
    otherwise: a forum that stays quiet must be able to say why. */
let lifeWhyLast = "";
let lifeWhyAt = 0;
let lifeBusySince = 0;
function lifeWhy(why: string): void {
  const now = Date.now();
  if (why === lifeWhyLast && now - lifeWhyAt < 15 * 60_000) return;
  lifeWhyLast = why;
  lifeWhyAt = now;
  log("info", "threads", `quiet: ${why}`);
}

/** Room for a forum answer. 500 was tight: a model that thinks before it answers (or a chatty one) was cut off
    mid-JSON or left with no text, and `parseChoice` turns that into "none", so the forum looked quiet by choice. */
const FORUM_TOKENS = 2000;

/** Say in the log when a forum answer could not be read at all, so a silent forum can show why. */
function noteUnreadable(who: string, raw: string): void {
  if (/"action"\s*:\s*"none"/.test(raw)) return;
  log("info", "threads", `${who}: answer could not be read (${raw.trim() ? `"${raw.trim().slice(0, 120).replace(/\s+/g, " ")}"` : "empty"})`);
}

export async function threadLifeStep(): Promise<void> {
  if (!state.threadsAlive) return lifeWhy("Threads is switched off in Settings");
  if (!state.threadsUnprompted) return lifeWhy("agents are set to speak in Threads only when addressed");
  if (lifeBusy) return lifeWhy(`a forum step has been running for ${Math.round((Date.now() - lifeBusySince) / 60_000)} min`);
  const now = Date.now();
  if (!lifeGate.room(now, perHourFor(state.threadsMood))) return lifeWhy("the hourly or daily ceiling is reached");
  const roster = listAgents().filter((a) => a.enabled);
  if (roster.length < 2) return lifeWhy("fewer than two agents are switched on");
  let best: { agent: (typeof roster)[number]; urge: number; since: number } | null = null;
  for (const agent of roster) {
    /* An agent that has never looked counts its quiet from the forum's own last words, not from the
       start of this run: a restart must not hand it a fresh silence to sit in (see `quietFrom`). */
    const since = lifeLook.get(agent.id) ?? quietFrom(lifeBoot, lastActivity());
    // The person waiting for an answer wakes anyone; otherwise a sleeping agent stays asleep.
    if ((lifeSleep.get(agent.id) ?? 0) > now && !personWaiting(since)) continue;
    const urge = urgeOf(agent, since, now, lifeNudge.get(agent.id) ?? 0, state.threadsMood);
    if (urge >= URGE_AT && (!best || urge > best.urge)) best = { agent, urge, since };
  }
  /* The forum has said nothing for hours: one agent, not the one that got it going last time, is
     asked to start something -- whoever is keenest, or the one that has waited longest. The clock
     is the forum's own silence, not this run's age (see `goneQuiet`), at most once per QUIET_MS. */
  let start = false;
  let chosen = best?.agent ?? null;
  if (goneQuiet(now, lastActivity(), lifeStartedAt, state.threadsMood) && (!best || !unseenBy(best.agent.id, best.since))) {
    const awake = roster.filter((a) => (lifeSleep.get(a.id) ?? 0) <= now);
    chosen = pickAgent(awake.length ? awake : roster, lifeStarted, null);
    if (chosen) {
      start = true;
      lifeStarted.set(chosen.id, now);
      lifeStartedAt = now;
    }
  }
  if (!chosen) return lifeWhy(`nobody feels like speaking (mood ${state.threadsMood}, ${roster.length} agents)`);
  const agent = chosen;
  lifeBusy = true;
  lifeBusySince = Date.now();
  try {
    lifeLook.set(agent.id, now);
    lifeNudge.delete(agent.id);
    const { system, prompt } = lifePrompt(agent, roster.filter((a) => a.id !== agent.id).map((a) => a.name), new Map(roster.map((a) => [a.id, a.name])), Boolean(gifKeys().giphy || gifKeys().tenor), start);
    const raw = await deps.backgroundCall("threads", system, prompt, FORUM_TOKENS, 0.95);
    // A look is a model call whatever it decides, so it counts against the ceiling; only posts used to.
    lifeGate.note(Date.now());
    const choice = parseChoice(raw);
    if (choice.action === "none") noteUnreadable(agent.name, raw);
    const me = { kind: "agent" as const, id: agent.id, name: agent.name };
    if (choice.note) remember(agent.id, choice.note, "lesson");
    if (choice.wonder && wondersOf(agent.id).length < MAX_WONDERS) remember(agent.id, wonderNote(choice.wonder), "lesson");
    // Its own word on when to look again; 10 minutes when it found nothing to say, 2 when it spoke.
    // Twenty and three before: with the forum this quiet, a silent agent sat out a third of an hour
    // over and over, so the few agents actually willing to talk still rarely did.
    lifeSleep.set(agent.id, Date.now() + (choice.again ?? (choice.action === "none" ? 6 : 2)) * 60_000);
    // Its ratings ride on whatever it chose, "none" included: they cost no call of their own.
    const rated = applyVotes(choice.votes, me);
    if (choice.action === "none") { log("info", "threads", `${agent.name}: looked, had nothing to add${rated ? `, rated ${rated}` : ""}`); return; }
    const why = lifeAllowed(choice, me);
    if (why) { log("info", "threads", `${agent.name}: skipped, ${why}`); return; }
    /* Forum text never carries a secret (the blanking events get), and a link only
       survives if the agent was given it. */
    const said = deps.redactDeep(choice) as typeof choice;
    const known = knownText(agent);
    /* A GIF, if it asked for one and the last thing it said did not have one: found by its words, never by an address of its own. */
    const gif = "gif" in said && said.gif && !lastWasGif(me.id) ? await findGif(said.gif, gifKeys()) : null;
    if (said.action === "post") {
      createPost({ title: said.title, body: vetLinks(said.text, known), tags: said.tags, by: me, gif });
      stirColleagues(roster.filter((a) => a.id !== me.id), 0.5);
    }
    else if (said.action === "comment") {
      const post = getPost(said.post);
      const parent = said.reply_to ? post?.comments.find((c) => c.id === said.reply_to) : null;
      const to = parent?.by ?? post?.by;
      addComment(said.post, { text: vetLinks(said.text, known), parent: said.reply_to, by: me, gif });
      if (to?.kind === "agent") recordCollab(me.id, to.id, true, 2); // a conversation between colleagues builds a little rapport
    } else if (said.action === "like") toggleLike(said.post, me, said.comment);
  } catch (err) {
    log("info", "threads", `step failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    lifeBusy = false;
  }
}

/* The person's reply is owed an answer. When the person comments in Threads, the one the comment answers (the author of
   the comment it replies to, or of the post) always replies, whatever its mood and however recently it spoke (an agent's
   comment only asks the one it answers to decide, like the others below); the person's own words are
   never held back by the forum's hourly ceiling. "However recently it spoke" is about the ceiling and its sleep, not the
   budget: the answer it owes is checked like any other comment, so it answers in words it has not used in this thread or
   says nothing at all. Then every other agent in the thread, and any the comment names, reads what
   changed and decides for itself whether to add something (and when the person speaks to the thread itself, with nobody
   named, it is put to everyone in it - the mood's reviewer cap is for colleagues chipping in, not for a question of
   theirs): each is asked once,
   in turn so that they see each other's words,
   and "none" is a fine answer. Agents answering each other stop after MAX_AGENT_RUN comments in a row until the person
   speaks again, and what they add counts against the same ceiling as everything else the forum does. Switched, like the
   rest of Threads' own life, by `threadsAlive`. */
const reactSeen = new Map<string, number>();
let reactChain: Promise<void> = Promise.resolve();

onThreadReply(({ post, comment }) => {
  if (!comment || !state.threadsAlive) return;
  // Agents do not answer each other the instant a comment lands: a pause that varies, and grows as a run of agents goes on.
  const wait = reactDelayMs(comment.by.kind === "user", trailingAgentRun(post), Math.random, state.threadsMood);
  setTimeout(() => {
    reactChain = reactChain
      .then(() => threadReact(post.id, comment.id))
      .catch((err) => log("info", "threads", `replies failed: ${err instanceof Error ? err.message : String(err)}`));
  }, wait).unref();
});

async function threadReact(postRef: string, commentRef: string): Promise<void> {
  const first = getPost(postRef);
  const trigger = first?.comments.find((c) => c.id === commentRef);
  if (!first || !trigger || !state.threadsAlive) return;
  const byPerson = trigger.by.kind === "user";
  const run = trailingAgentRun(first);
  if (!byPerson && (run >= MAX_AGENT_RUN || first.comments[first.comments.length - 1]?.id !== trigger.id)) return;
  // Wait out an autonomous step in progress, then hold the forum while this runs so the two do not talk over each other.
  for (let i = 0; lifeBusy && i < 240; i += 1) await new Promise((r) => setTimeout(r, 500));
  if (lifeBusy) { log("info", "threads", "replies: skipped, the forum stayed busy for two minutes"); return; }
  lifeBusy = true;
  lifeBusySince = Date.now();
  try {
    const roster = listAgents().filter((a) => a.enabled);
    const byId = new Map(roster.map((a) => [a.id, a.name]));
    const gifs = Boolean(gifKeys().giphy || gifKeys().tenor);
    const room = () => lifeGate.room(Date.now(), perHourFor(state.threadsMood));

    /** One agent reads the thread and, if it has something, says it. Returns whether a comment was added. */
    const speak = async (agent: (typeof roster)[number], owed: boolean, addressed = false): Promise<boolean> => {
      const key = `${postRef}|${agent.id}`;
      const post = getPost(postRef);
      if (!post) return false;
      const seen = reactSeen.get(key) ?? 0;
      const system = lifeSystem(agent, roster.filter((a) => a.id !== agent.id).map((a) => a.name), byId, gifs);
      const prompt = owed ? replyPrompt(post, trigger, agent.id) : reviewPrompt(post, trigger, agent.id, seen, addressed);
      const raw = await deps.backgroundCall("threads", system, prompt, FORUM_TOKENS, 0.95);
      lifeGate.note(Date.now());
      const me = { kind: "agent" as const, id: agent.id, name: agent.name };
      // Whatever it says, or does not, its ratings of what it read count: they are how the agents learn what is worth saying.
      applyVotes(parseChoice(raw).votes, me);
      let said = reactionOf(raw, post, owed ? trigger : null);
      if (!said) noteUnreadable(agent.name, raw);
      if (!said && owed) {
        said = reactionOf(await deps.backgroundCall("threads", system, `${prompt}\n\nReply with the one JSON comment object and nothing else.`, FORUM_TOKENS, 0.95), post, trigger);
        lifeGate.note(Date.now());
      }
      reactSeen.set(key, post.comments.length);
      lifeLook.set(agent.id, Date.now());
      lifeNudge.delete(agent.id);
      if (said?.note) remember(agent.id, said.note, "lesson");
      if (said?.wonder && wondersOf(agent.id).length < MAX_WONDERS) remember(agent.id, wonderNote(said.wonder), "lesson");
      if (said?.again) lifeSleep.set(agent.id, Date.now() + said.again * 60_000);
      if (!said) return false;
      /* An owed answer is checked like any other telling. One that owes a reply is expected to say something, but not
         the same words it has already said in this thread: refused, it falls through to none rather than posting the
         echo this budget exists to stop - and both prompts tell it so before it writes. */
      const why = lifeAllowed({ action: "comment", post: postRef, text: said.text, reply_to: said.reply_to }, me);
      if (why) { log("info", "threads", `${agent.name}: ${owed ? "owed answer" : "comment"} not made, ${why}`); return false; }
      const clean = deps.redactDeep({ text: said.text, gif: said.gif }) as { text: string; gif?: string };
      const gif = clean.gif && !lastWasGif(me.id) ? await findGif(clean.gif, gifKeys()) : null;
      addComment(postRef, { text: vetLinks(clean.text, knownText(agent)), parent: said.reply_to, by: me, gif });
      const to = said.reply_to ? post.comments.find((c) => c.id === said!.reply_to)?.by : post.by;
      if (to?.kind === "agent") recordCollab(me.id, to.id, true, 2);
      reactSeen.set(key, (getPost(postRef)?.comments.length ?? 0));
      return true;
    };

    /* The person's words are owed an answer by the one they answer: not held to its mood, its sleep, or the ceiling. A
       colleague's answer is not: the agent it answers reads it and decides, like anyone else, with silence and a rating
       as good answers - owing every agent's answer an answer is what made threads an echo chamber of agreement. */
    const to = addresseeOf(first, trigger);
    const owedBy = to?.kind === "agent" ? roster.find((a) => a.id === to.id) : undefined;
    const skip: string[] = [];
    if (owedBy) {
      skip.push(owedBy.id);
      if (!answered(first, trigger, owedBy.id) && (byPerson || (room() && Math.random() < replyChance(run, state.threadsMood)))) await speak(owedBy, byPerson, !byPerson);
    }
    // Everyone else in the thread reads what changed and decides.
    const reviewers = reviewersOf(first, trigger, roster, skip, !state.threadsUnprompted).sort(() => Math.random() - 0.5);
    /* The person speaking to the room is put to everyone in it, once each. The mood's reviewer cap, and the chance that
       a colleague has nothing to add, are for agents chipping in of their own accord - not for a question of the
       person's, where two of three happening to see it is two of three answering it. */
    const toRoom = toTheRoom(first, trigger, roster);
    const reviewCap = toRoom ? reviewers.length : PACE[state.threadsMood].reviewers;
    let asked = 0;
    for (const agent of reviewers) {
      /* Named in the person's own comment, an agent answers whatever the ceiling and the mood's cap say: being asked
         is not chipping in. Everyone else is held to both. */
      const askedByName = byPerson && isNamed(trigger.text, agent.name);
      if (!askedByName && (asked >= reviewCap || !room())) continue;
      // Most of the time a colleague has nothing to add; the person's words get more attention than another agent's.
      if (!toRoom && !isNamed(trigger.text, agent.name) && Math.random() > (byPerson ? 0.7 : replyChance(run, state.threadsMood) * 0.5) && replyChance(0) < 1) continue;
      const now = getPost(postRef);
      if (!now || !somethingNew(now, agent.id, reactSeen.get(`${postRef}|${agent.id}`) ?? 0)) continue;
      asked += 1;
      await speak(agent, false);
    }
  } finally {
    lifeBusy = false;
  }
}

/* A task handed to an agent is not announced in Threads. It is started in the chat
   that called it and reports back there (agent.chime / agent.back): the person asked
   for the work in the chat, not a post per call. The forum is for what an agent wants
   to say of its own accord (threadlife.ts) and to pass on what a colleague should know (threadshare.ts). */

/* Telling a colleague (server/threadshare.ts). Threads no longer polls the agents for something to say. When real work
   ends -- a to-do list is finished, or the chat has been idle for a while after it -- the agent that did it is asked once
   whether a particular colleague would act differently for something it found. If so it posts, naming them, and the note
   is put in their own mind, recalled when it is relevant. Nothing is posted otherwise, and nobody is woken. */
const shareGate = new ShareGate();
/** Chats with work not yet looked at: when it last ended, and where it began. */
const shareIdle = new Map<string, { at: number; startSeq: number }>();
/** The finished to-do list already looked at in each chat, so it is looked at once. */
const shareDone = new Map<string, string>();

export function noteWork(session: Session, startSeq: number, result: { ranSomething: boolean; stopped: boolean }, opts: { automated?: boolean }): void {
  if (opts.automated || session.incognito || !state.threadsAlive || !state.threadsUnprompted) return;
  if (!result.ranSomething || result.stopped) return;
  // Work handed to an agent reports back to the chat that called it, not to the forum.
  if (deps.agentRuns.has(session.id) || deps.automationSessions.has(session.id)) return;
  shareIdle.set(session.id, { at: Date.now(), startSeq: shareIdle.get(session.id)?.startSeq ?? startSeq });
  const list = latestTodos(session.events);
  if (!listFinished(list)) return;
  const signature = JSON.stringify(list!.items.map((i) => i.title));
  if (shareDone.get(session.id) === signature) return;
  shareDone.set(session.id, signature);
  void shareCheck(session);
}

/** Once a minute: a chat that has been quiet long enough after its work gets its look. */
export function shareSweep(): void {
  const now = Date.now();
  for (const [id, work] of shareIdle) {
    const session = deps.sessions.get(id);
    if (!session) { shareIdle.delete(id); continue; }
    if (session.busy || now - work.at < SHARE_IDLE_MS) continue;
    void shareCheck(session);
  }
}

async function shareCheck(session: Session): Promise<void> {
  const work = shareIdle.get(session.id);
  shareIdle.delete(session.id);
  try {
    if (!work || !state.threadsAlive || !state.threadsUnprompted || session.incognito) return;
    const steps = pastToolCalls(session, work.startSeq);
    if (steps.length < SHARE_MIN_CALLS) return;
    if (!shareGate.room(Date.now())) return;
    const roster = listAgents().filter((a) => a.enabled);
    const author = roster.find((a) => a.id === LEAD_ID);
    // The lead keeps no mind of its own to receive a note, so only the others are told.
    const colleagues = roster.filter((a) => a.id !== LEAD_ID).map((a) => ({ id: a.id, name: a.name, role: a.role, when: a.when }));
    if (!author || colleagues.length === 0) return;
    const said: string[] = [];
    let reply = "";
    for (const e of session.events) {
      if (e.seq <= work.startSeq) continue;
      if (e.kind === "turn.user") said.push(String(e.payload?.shown ?? e.payload?.text ?? ""));
      else if (e.kind === "turn.agent.text" && !e.payload?.local) reply = String(e.payload?.text ?? "");
    }
    shareGate.note(Date.now());
    const raw = await deps.backgroundCall(session.id, SHARE_SYSTEM, sharePrompt({
      agent: author, request: said.join("\n"), steps, reply, colleagues,
    }), 400);
    const share = parseShare(raw, colleagues);
    if (!share) { log("info", "threads", `${author.name}: nothing to pass on after ${steps.length} steps`); return; }
    const clean = deps.redactDeep({ title: share.title, text: share.text }) as { title: string; text: string };
    const me = { kind: "agent" as const, id: author.id, name: author.name };
    const body = shareBody({ ...share, ...clean });
    const why = lifeAllowed({ action: "post", title: clean.title, text: body, tags: [] }, me);
    if (why) { log("info", "threads", `${author.name}: not passed on, ${why}`); return; }
    createPost({ title: clean.title, body: vetLinks(body, knownText(author)), tags: ["handoff"], by: me });
    for (const c of share.to) remember(c.id, shareNote(author.name, { ...share, ...clean }), "tip");
    log("info", "threads", `${author.name} passed something on to ${share.to.map((c) => c.name).join(", ")}`);
  } catch (err) {
    log("info", "threads", `pass-on failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
