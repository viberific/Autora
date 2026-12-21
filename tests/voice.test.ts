/**
 * Dictation hands each spoken word over once, however the engine reports it.
 *
 *   npx tsx tests/voice.test.ts
 */
import assert from "node:assert/strict";
import {
  afterName, chooseVoice, commit, fetchSpeechStatus, FINISHED_PAUSE_MS, isEcho, meaningful,
  newLedger, sentences, streamParts, turnPause, withoutName,
} from "../src/lib/voice";
import { leftToSay, newDrain, newSpeechLine, partsInTurn } from "../src/lib/speechline";

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

/** Feed finals through one ledger, `gap` ms apart, and join what went out. */
function run(finals: string[], gap = 300): string {
  const ledger = newLedger();
  let now = 1_000_000;
  const out: string[] = [];
  for (const text of finals) {
    now += gap;
    const fresh = commit(ledger, text, now);
    if (fresh) out.push(fresh);
  }
  return out.join(" ");
}

test("Android staircase: each step holds the whole utterance so far", () => {
  assert.equal(
    run(["this", "this is", "this is", "this is a", "this is a test",
      "this is a test to see", "this is a test to see what you can do"]),
    "this is a test to see what you can do",
  );
});

test("a final that re-punctuates what went out adds only the new words", () => {
  assert.equal(run(["this is just", "This is just a test."]), "this is just a test.");
});

test("a word walked back and restated is not said twice", () => {
  assert.equal(run(["testing 1 2", "testing 1", "testing 1 2 3"]), "testing 1 2 3");
});

test("a restart replaying the utterance from the top adds nothing", () => {
  assert.equal(run(["open the file", "open the file"]), "open the file");
});

test("two requests that start alike both go out whole", () => {
  assert.equal(run(["Open the file", "Open the folder"], 2500), "Open the file Open the folder");
});

test("separate phrases are kept", () => {
  assert.equal(run(["hello there", "how are you"], 2000), "hello there how are you");
});

test("the same word said again later is not swallowed", () => {
  assert.equal(run(["yes", "yes"], 6000), "yes yes");
});

test("live chat waits through a normal breath before sending", () => {
  assert.ok(turnPause("open my email", true) >= 2000);
  assert.ok(turnPause("open my email", false) > turnPause("open my email", true));
});

test("a reply that fits is one request, so one rendering holds the voice", () => {
  assert.deepEqual(streamParts("One sentence. And another, shorter one."), [
    "One sentence. And another, shorter one.",
  ]);
  assert.deepEqual(streamParts("   "), []);
});

test("only what one request cannot carry is split, and on sentence ends", () => {
  const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} says something brief.`).join(" ");
  const parts = streamParts(long);
  assert.ok(parts.length > 1);
  assert.equal(parts.join(" "), long);
  for (const part of parts) {
    assert.ok(part.length <= 1200, `${part.length} characters in one request`);
    assert.match(part, /\.$/, "the break falls where a sentence ends");
  }
});

test("a sentence the engine heard finish goes in under a second", () => {
  assert.equal(turnPause("What's on my calendar today?", true), FINISHED_PAUSE_MS);
  assert.equal(turnPause("Open the budget sheet.", true), FINISHED_PAUSE_MS);
  assert.ok(FINISHED_PAUSE_MS < 1000);
  // Unsettled, the full stop is the engine guessing: the long wait stands.
  assert.ok(turnPause("Open the budget sheet.", false) >= 2000);
  // A full stop after a word nobody ends on is still a thought trailing off.
  assert.ok(turnPause("open the budget and.", true) > 2000);
});

test("talking without the name: Autora's own words coming back are not the person", () => {
  const said = "Your next meeting is at three with the design team, in the small room.";
  assert.equal(isEcho("your next meeting is at three", said), true);
  // A rough transcript of a voice through a speaker is still an echo.
  assert.equal(isEcho("you're meeting is it three with the design team", said), true);
  assert.equal(isEcho("wait, cancel that meeting please", said), false);
  assert.equal(isEcho("what about tomorrow", said), false);
  // Nothing being said: nothing to be an echo of.
  assert.equal(isEcho("your next meeting", ""), false);
});

test("a cough or an um is not somebody talking", () => {
  assert.equal(meaningful("um"), false);
  assert.equal(meaningful("uh, hmm"), false);
  assert.equal(meaningful("um what time is it"), true);
  assert.equal(meaningful("yes"), true);
});

test("a sentence left hanging waits longer", () => {
  assert.ok(turnPause("open my email and", true) > turnPause("open my email", true));
  assert.ok(turnPause("find the", false) > turnPause("find it", false));
  assert.ok(turnPause("so first, um", true) > turnPause("so first done", true));
  assert.ok(turnPause("check the calendar,", true) > turnPause("check the calendar", true));
});

/**
 * The line every rendering speaks in.
 *
 * This is where the chopping and the two voices at once came from. The
 * streamed rendering is handed to one audio timeline, and a second rendering
 * started before the first had finished put its own words into the same
 * timeline in whatever order its chunks came back -- and the fallbacks (a clip
 * through the element, the browser's own voice) played on a timeline of their
 * own, on top of it. The line is the rule that only one of them is ever being
 * heard: whatever joins waits for what joined before it.
 *
 * Awaited here and the assertions handed to test() as plain values, because
 * test() is synchronous on purpose (see the top of this file).
 */
async function lineChecks() {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  // One at a time, in the order they joined.
  const order: string[] = [];
  const line = newSpeechLine();
  const first = line.join(async () => {
    order.push("first:start");
    await sleep(40);
    order.push("first:end");
  });
  const second = line.join(() => { order.push("second"); });
  const early = order.includes("second");
  await Promise.all([first, second]);
  const leftWaiting = line.waiting();

  // A rendering that fails is reported to its caller, and the line stays open.
  const afterFailure: string[] = [];
  const failing = newSpeechLine();
  const failure = await failing
    .join(() => { throw new Error("speech 500"); })
    .then(() => "said nothing about it", (err: Error) => err.message);
  await failing.join(() => { afterFailure.push("next"); });

  // A barge-in drops what was waiting, and does not hold the next rendering
  // behind words that are no longer wanted.
  const said: string[] = [];
  const hushed = newSpeechLine();
  let release = () => {};
  const inFlight = hushed.join(() => new Promise<void>((resolve) => {
    release = resolve;
    said.push("in flight");
  }));
  const dropped = hushed.join(() => { said.push("dropped"); });
  // Let the first one actually start: a barge-in drops what was waiting, and
  // a rendering that had not begun is waiting like any other.
  await sleep(10);
  hushed.reset();
  const next = await Promise.race([
    hushed.join(() => { said.push("new"); }).then(() => "ran"),
    sleep(60).then(() => "waited"),
  ]);
  release();
  await Promise.all([inFlight, dropped]);
  // The tally is written a microtask after the rendering finishes.
  await sleep(10);

  return {
    order: order.join(","), early, leftWaiting, failure,
    afterFailure: afterFailure.join(","), said: said.join(","), next,
    waitingAfterReset: hushed.waiting(),
    startedBeforeReset: said.includes("in flight"),
  };
}

const lineHop = await lineChecks();

/**
 * One rendering is said whole before the next one starts.
 *
 * A reply too long for one request is rendered in parts, and each part used to
 * take its own place on the line, asked for only once the part before it had
 * been made. Anything that joined in between -- the next reply's first sentence,
 * a line the agent said with its speak tool -- was heard in the middle of it:
 * the voice stopped partway through what it was saying, said the other thing,
 * and came back. The parts of one rendering now hold a single place, and a part
 * that fails is said another way inside that same place, with every part after
 * it, rather than at the back of the line or not at all.
 */
async function wholeChecks() {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const heard: string[] = [];
  const playing = (part: string) => async () => {
    heard.push(`${part}:start`);
    await sleep(15);
    heard.push(`${part}:end`);
  };

  // The second rendering joins while the first is on its first part.
  const line = newSpeechLine();
  const say = (part: string) => playing(part)();
  const first = line.join(partsInTurn(["a1", "a2", "a3"], say, async () => { heard.push("rescued"); }, () => true));
  await sleep(5);
  const second = line.join(partsInTurn(["b1"], say, async () => { heard.push("rescued"); }, () => true));
  await Promise.all([first, second]);
  const whole = heard.splice(0).join(",");

  // A part that fails: it and the parts after it are said another way, before
  // anything that joined meanwhile.
  const failing = newSpeechLine();
  const sayOrFail = async (part: string) => {
    if (part === "c2") throw new Error("speech stream 502");
    await playing(part)();
  };
  const rescue = async (rest: string[]) => { heard.push(`rescue[${rest.join("+")}]`); await sleep(10); };
  const broken = failing.join(partsInTurn(["c1", "c2", "c3"], sayOrFail, rescue, () => true));
  await sleep(5);
  const after = failing.join(partsInTurn(["d1"], say, rescue, () => true));
  await Promise.all([broken, after]);
  const rescued = heard.splice(0).join(",");

  // Cut off by a barge-in between parts: nothing more of it, and no rescue.
  let current = true;
  const stopped = newSpeechLine().join(partsInTurn(
    ["e1", "e2"],
    async (part) => { await playing(part)(); current = false; },
    async () => { heard.push("rescued"); },
    () => current,
  ));
  await stopped;
  const hushed = heard.splice(0).join(",");

  return { whole, rescued, hushed };
}

const whole = await wholeChecks();

/**
 * A barge-in while the clip queue is draining, and the next turn's sentence queued before the old drain has woken from
 * the clip it was playing. The old drain must stop at its next look and the new turn's drain must say its sentence
 * itself: with one `draining` flag the new call returned at once, the new turn left the line before a word was said,
 * and the old loop went on to play the new turn's sentence outside the line, where the next rendering could start on
 * top of it.
 */
async function drainChecks() {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const queue = { current: [] as string[] };
  const generation = { current: 0 };
  const heard: string[] = [];
  const settle: Array<() => void> = [];
  const drain = newDrain<string>({
    queue, generation,
    heardOut: async () => undefined,
    clip: async (text) => text,
    play: (made) => new Promise<void>((resolve) => {
      heard.push(`${made}:start`);
      settle.push(() => { heard.push(`${made}:end`); resolve(); });
    }),
    renderAhead: () => undefined,
    lost: async () => undefined,
  });

  queue.current.push("a1", "a2");
  const old = drain();
  await tick();
  // The barge-in (voice.ts cancel): the queue is dropped, the generation moves on, the clip in flight is settled.
  queue.current = [];
  generation.current += 1;
  settle.shift()!();
  // The next turn queues its sentence and drains, before the old drain wakes.
  queue.current.push("b1");
  let returned = false;
  const next = drain().then(() => { returned = true; });
  await tick();
  await tick();
  const returnedEarly = returned;
  settle.shift()?.();
  await Promise.all([old, next]);
  const order = heard.splice(0).join(",");

  // A second call while the drain is working on the same queue waits for it: what was added is said before it returns.
  queue.current.push("c1");
  const first = drain();
  await tick();
  queue.current.push("c2");
  let joinedReturned = false;
  const joined = drain().then(() => { joinedReturned = true; });
  settle.shift()!();
  await tick();
  await tick();
  const joinedEarly = joinedReturned;
  settle.shift()?.();
  await Promise.all([first, joined]);
  return { order, returnedEarly, playedAfter: settle.length, joinedEarly, joinedOrder: heard.join(",") };
}

const drained = await drainChecks();

test("a rendering in parts is said whole before the next one starts", () => {
  assert.equal(whole.whole, "a1:start,a1:end,a2:start,a2:end,a3:start,a3:end,b1:start,b1:end");
});

test("a part that fails is said another way, with the rest, before anything after it", () => {
  assert.equal(whole.rescued, "c1:start,c1:end,rescue[c2+c3],d1:start,d1:end");
});

test("a barge-in between parts stops the rendering and rescues nothing", () => {
  assert.equal(whole.hushed, "e1:start,e1:end");
});

test("after a barge-in, the next turn's drain says its own sentence and waits for it", () => {
  assert.equal(drained.returnedEarly, false, "the new turn's drain returned before its sentence was said");
  assert.equal(drained.order, "a1:start,a1:end,b1:start,b1:end");
  assert.equal(drained.playedAfter, 0, "a clip started after the turn's drain had returned");
});

/* A part streamed whole can be up to 1,200 characters, over a minute of speech: when its stream failed partway, the
   rescue said all of it again from its start. What arrived was heard anyway, so it goes on from the sentence that was
   being said. */
const PART = ["One two three.", "Four five six.", "Seven eight."];

test("a stream that fails partway goes on from the sentence it was saying", () => {
  // 4 s of audio at a measured 10 characters a second: the first two sentences were certainly said.
  assert.deepEqual(leftToSay(PART, 4, 10), ["Seven eight."]);
});

test("a stream that fails before any audio says the whole part", () => {
  assert.deepEqual(leftToSay(PART, 0, 10), PART);
  assert.deepEqual(leftToSay(PART, 0.2, null), PART);
});

test("unmeasured, only what the slowest voice would have said is skipped", () => {
  assert.deepEqual(leftToSay(PART, 4, null), ["Four five six.", "Seven eight."]);
});

test("a part whose audio all arrived is not said again", () => {
  assert.deepEqual(leftToSay(PART, 30, 10), []);
});

test("a second drain of the same queue waits until what was added is said", () => {
  assert.equal(drained.joinedEarly, false);
  assert.equal(drained.joinedOrder, "c1:start,c1:end,c2:start,c2:end");
});

test("renderings come out one at a time, in the order they joined", () => {
  assert.equal(lineHop.order, "first:start,first:end,second");
  assert.equal(lineHop.early, false);
  assert.equal(lineHop.leftWaiting, 0);
});

test("a rendering that fails reaches its caller and leaves the line open", () => {
  assert.equal(lineHop.failure, "speech 500");
  assert.equal(lineHop.afterFailure, "next");
});

test("a barge-in drops what was waiting and does not wait on the old words", () => {
  assert.equal(lineHop.said, "in flight,new");
  assert.equal(lineHop.next, "ran");
  assert.equal(lineHop.startedBeforeReset, true);
  assert.equal(lineHop.waitingAfterReset, 0);
});

/**
 * The panel's two calls into the console: which voice is there, and choosing
 * one. Both are answered by a stub -- the point is what the page does with a
 * refusal, which is the case that would otherwise be silent. The calls are
 * awaited here and the assertions handed to test() as plain values, because
 * test() is synchronous on purpose (see the top of this file).
 */
const realFetch = globalThis.fetch;

test("the service is handed a sentence at a time, not the whole reply", () => {
  assert.deepEqual(
    sentences("I opened the page. It has three results! Want the first one?"),
    ["I opened the page.", "It has three results!", "Want the first one?"],
  );
});

test("decimals, abbreviations and initials do not end a sentence", () => {
  assert.deepEqual(
    sentences("Version 3.5 is out, e.g. on the site. Ask J. Smith about it."),
    ["Version 3.5 is out, e.g. on the site.", "Ask J. Smith about it."],
  );
});

test("a word on its own rides along rather than costing a clip", () => {
  assert.deepEqual(sentences("Done. The file is saved in your notes."), ["Done. The file is saved in your notes."]);
  assert.deepEqual(sentences("The file is saved in your notes. Done."), ["The file is saved in your notes. Done."]);
  assert.deepEqual(sentences("OK."), ["OK."]);
});

test("a sentence that runs on is broken at a comma, not left to render whole", () => {
  const long = `${"word ".repeat(30).trim()}, ${"more ".repeat(30).trim()}, and the end.`;
  const pieces = sentences(long);
  assert.ok(pieces.length >= 2);
  assert.equal(pieces.join(" "), long);
});

test("line breaks end a piece, and nothing is lost or said twice", () => {
  const text = "First line with no stop\nSecond line here. Third one comes last";
  assert.deepEqual(sentences(text), ["First line with no stop", "Second line here.", "Third one comes last"]);
  assert.deepEqual(sentences("   "), []);
});

/* The name live mode listens for while Autora has the floor. It is what lets
   the microphone stay open during an answer without the answer coming back as
   a question -- so what matters is that a call is recognised, a sentence that
   merely mentions the name is not, and the name does not go out as a request. */
test("the name at the front of a phrase is a call, and what follows it is the request", () => {
  assert.equal(afterName("Autora, what's the weather"), "what's the weather");
  assert.equal(afterName("Hey Autora turn the light off"), "turn the light off");
  assert.equal(afterName("Aurora, stop"), "stop");     // what a phone often writes
  assert.equal(afterName("autora"), "");               // called, nothing asked yet
});

test("the name is heard however the phone spells it", () => {
  // Every spelling of it seen on a phone -- the engine picks one and is not
  // going to be told which, so the name is matched by how it sounds.
  for (const said of ["Atora", "Otora", "Autura", "Autara", "Outora", "Tora", "Taura"]) {
    assert.equal(afterName(`${said}, what's the weather`), "what's the weather", said);
  }
  assert.equal(afterName("A tora, stop"), "stop");       // heard as two words
  assert.equal(afterName("Aurora what time is it"), "what time is it");
});

test("noise in front of the name is still the start of the phrase", () => {
  assert.equal(afterName("Um, Autora, what's the weather"), "what's the weather");
  assert.equal(afterName("okay aurora stop"), "stop");
  assert.equal(afterName("and outora turn it down"), "turn it down");
});

test("a word that merely sounds a bit like the name is not a call", () => {
  // "auto" and "aura" are as close to it as "atora" is: what keeps them out is
  // being shorter than the name, not being further from it.
  assert.equal(afterName("auto repair on the corner"), null);
  assert.equal(afterName("aura reading this morning"), null);
  assert.equal(afterName("the aurora was lovely last night"), null);
  assert.equal(afterName("dora the explorer"), null);
});

test("the name anywhere but the start is not a call", () => {
  // Autora says its own name out loud, and the microphone is listening to that.
  assert.equal(afterName("I'm Autora and I can hear you"), null);
  assert.equal(afterName("the aurora was lovely last night"), null);
});

test("what goes out has the name taken off the front", () => {
  assert.equal(withoutName("Autora, what's the weather"), "what's the weather");
  assert.equal(withoutName("what's the weather"), "what's the weather");
  assert.equal(withoutName("Autora"), null);           // a hand raised, not a question
  assert.equal(withoutName("Hey Autora."), null);
});

async function consoleCalls() {
  const paths: { url: string; body: any }[] = [];
  const reply = (status: number, body: any) => (async (input: any, init: any) => {
    paths.push({ url: String(input), body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;

  globalThis.fetch = reply(200, {
    available: true, voice: "af_heart", voices: [{ id: "af_heart", label: "af_heart — A" }],
    provider: "deepgram" as const, reason: null, url: "https://api.deepgram.com",
  });
  const status = await fetchSpeechStatus();
  const asked = paths[0];

  globalThis.fetch = reply(200, {});
  const saved = await chooseVoice("am_michael");
  const chosen = paths.at(-1);

  globalThis.fetch = reply(400, { detail: 'The service has no voice called "nope".' });
  const refused = await chooseVoice("nope");

  globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
  const offlineStatus = await fetchSpeechStatus();
  const offlineChoice = await chooseVoice("af_heart");

  test("the console is asked which voice it has", () => {
    assert.equal(status?.available, true);
    assert.equal(status?.voice, "af_heart");
    assert.equal(asked?.url, "/api/speech");
  });

  test("a voice is saved where every device can see it", () => {
    assert.equal(saved.ok, true);
    assert.equal(chosen?.url, "/api/settings");
    assert.deepEqual(chosen?.body, { speech: { voice: "am_michael" } });
  });

  test("a voice the console refuses comes back with the reason, not as a shrug", () => {
    assert.equal(refused.ok, false);
    assert.match(String(refused.detail), /no voice called/);
  });

  test("a console that cannot be reached answers nothing, without throwing", () => {
    assert.equal(offlineStatus, null);
    assert.equal(offlineChoice.ok, false);
  });

  console.log(`voice: ${passed} passed`);
}

void (async () => {
  await consoleCalls();
})().finally(() => { globalThis.fetch = realFetch; });
