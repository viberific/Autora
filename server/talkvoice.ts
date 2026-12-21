/**
 * The voice of a spoken turn: what is said out loud while the work goes on and when it is done, and the written answer
 * folded under each line said (turn.agent.detail, shown and never spoken). One per turn, made by the turn
 * (server/turn/run.ts), which owns the model call and the thread; this owns what is said and what is only shown.
 *
 * The voice is talk mode's fast model, or with none the provider's own model, not thinking. It reads what was written
 * and done and says it as itself, which is how the person hears progress instead of waiting in silence.
 */
import { leadOf, sayableAsIs } from "./voiceline";

/** What the voice needs from the turn it speaks in. */
interface VoiceTurn {
  /** What the person said. */
  request: string;
  /** The task handed to the reasoning model, once it has been (think_longer). */
  handedTask: () => string;
  /** What the reasoning model has said and done so far, a line a step. */
  work: readonly string[];
  /** One call to the voice's model, never thinking: each piece as it is written. Throws when the call fails. */
  ask: (brief: string, material: string, maxTokens: number, piece: (text: string) => void) => Promise<void>;
  /** The turn was stopped: nothing more is said into it. */
  stopped: () => boolean;
  /** A piece of a line, into the thread as it is written. */
  stream: (piece: string) => void;
  /** A whole line, into the thread at once. */
  line: (text: string) => void;
  /** The writing behind the line just said, folded under it. */
  detail: (text: string) => void;
  log: (message: string) => void;
  warn: (err: unknown) => void;
}

const STARTED =
  "You are the voice in a live spoken conversation and the only one talking. " +
  "You have just handed the question to the reasoning model, which thinks, uses " +
  "tools and takes several steps; it cannot speak, so you do. The person is " +
  "waiting in silence right now. Say ONE short sentence out loud about what you " +
  "are doing. Say it as yourself, never mention that there are two models, and " +
  "use no lists, no headings and nothing you have not been told.";

const PROGRESS =
  "You are the voice in a live spoken conversation and the only one talking. The " +
  "reasoning model is working on the person's question and cannot speak. Below " +
  "is what it has said and done since you last spoke. Say ONE or TWO short " +
  "sentences out loud, in the present tense, about what it is finding or doing " +
  "-- something the person is glad to hear while they wait. Use only what is " +
  "written: never guess a result, never state a fact it has not established, " +
  "and do not read tool output back to them. If there is genuinely nothing " +
  "worth saying, reply with exactly NOTHING and nothing else.";

/** The answer, said in a line or two: the written answer, when there is one, is shown in full under it. */
const answerBrief = (written: boolean) =>
  "You are the agent these people are talking to, in a live spoken conversation, and " +
  "the only one who speaks. The work on their question is finished. Everything " +
  "below is what was actually established -- nothing else is known. Answer them " +
  "now, out loud, in your own words and as one voice, in ONE or TWO short sentences: " +
  "the answer itself, or what was done and how it turned out. " +
  (written
    ? "The written answer is shown to them in full under what you say, so do not read it " +
      "out: leave the lists, code, paths, links and all but the one figure that matters to it. "
    : "") +
  "Do not mention two models or being handed anything, do not repeat what you said " +
  "while it was working, and use plain spoken sentences -- no lists, no headings, no code.";

const NOTHING = /^nothing[.!]?$/i;

export function talkVoice(t: VoiceTurn) {
  /* Written but not yet under a line: a line the voice chose not to say (NOTHING) leaves it waiting for the next line
     that is said. */
  let unsaid = "";
  const owe = (written: string) => {
    const text = written.trim();
    if (text) unsaid = unsaid ? `${unsaid}\n\n${text}` : text;
  };
  const giveDetail = () => {
    const text = unsaid;
    unsaid = "";
    if (text) t.detail(text);
  };

  /**
   * One thing said by the voice. `material` is all it may go on. `stream` decides whether the words reach the thread as
   * they are written (the answer) or only once complete (a line that is allowed to be nothing): one that `keep` refuses
   * is dropped before anyone sees or hears it.
   */
  const callVoice = async (
    brief: string, material: string, maxTokens: number, stream: boolean,
    keep: (words: string) => boolean = () => true,
  ): Promise<string> => {
    let said = "";
    try {
      await t.ask(brief, material, maxTokens, (piece) => {
        if (t.stopped()) return;
        said += piece;
        if (stream) t.stream(piece);
      });
    } catch (err) {
      t.warn(err);
      return "";
    }
    const words = said.trim();
    /* Checked before the line goes out: "NOTHING" from the voice was shown and said aloud when the check came after. */
    if (!words || !keep(words)) return "";
    if (!stream) t.line(words);
    return words;
  };

  /**
   * A line about work in progress. Filler that invents is worse than silence, so it is told to use only what is written
   * down for it and may answer NOTHING, which is dropped. True when a line was said.
   */
  const narrate = async (kind: "started" | "progress"): Promise<boolean> => {
    if (t.stopped()) return false;
    const material = kind === "started"
      ? `Handed to the reasoning model: ${t.handedTask() || t.request}`
      : t.work.join("\n\n").slice(-4000) || "(nothing yet)";
    const said = await callVoice(kind === "started" ? STARTED : PROGRESS, material, 90, false, (words) => !NOTHING.test(words));
    return Boolean(said);
  };

  /** The answer once the work is done, in a line or two, as the one voice that has been talking all along; what was
      written for it goes under that line. */
  const answer = async (conclusion: string): Promise<void> => {
    const written = conclusion.trim();
    const material = [
      `What the person asked: ${t.request}`,
      written ? `What was worked out: ${written}` : "",
      t.work.length > 0 ? `What was done along the way:\n${t.work.join("\n\n")}` : "",
    ].filter(Boolean).join("\n\n").slice(-8000);
    if (await callVoice(answerBrief(Boolean(written)), material, 200, true)) {
      owe(written);
      giveDetail();
      return;
    }
    /* The voice said nothing at all, which is a failure and rare. The person is owed the answer: the start of what was
       written is said, and the whole of it is shown under that. */
    if (written) {
      t.log("The voice did not answer; the start of the written answer is said, and all of it is shown.");
      const lead = leadOf(written);
      if (lead) t.line(lead);
      if (lead !== written) owe(written);
    }
    giveDetail();
  };

  /**
   * One step's writing in a spoken turn with no fast model, which was held until the step ended. One or two plain
   * sentences are said as they are. More than that has a line or two said for it -- the voice's own for an answer, the
   * start of the writing for a step mid-work, which costs no second call -- and the whole of it goes under that line.
   */
  const step = async (written: string, isAnswer: boolean): Promise<void> => {
    const text = written.trim();
    if (!text) return;
    if (sayableAsIs(text)) {
      t.line(text);
      return;
    }
    if (isAnswer) {
      await answer(text);
      return;
    }
    const lead = leadOf(text);
    if (lead) t.line(lead);
    owe(text);
    giveDetail();
  };

  return { owe, giveDetail, narrate, answer, step };
}
