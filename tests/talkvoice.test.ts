/**
 * The voice of a spoken turn (server/talkvoice.ts), with a scripted voice model: what reaches the thread as a line said,
 * and what is folded under it. The whole turn through the real server is tests/e2e-talk-detail.test.ts.
 *
 *   npx tsx tests/talkvoice.test.ts
 */
import assert from "node:assert/strict";
import { talkVoice } from "../server/talkvoice";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** A turn whose voice answers from `script` in order (a string, or an Error to throw), and a record of the thread. */
function turn(script: Array<string | Error>, work: string[] = []) {
  const thread: string[] = [];
  const asked: string[] = [];
  const voice = talkVoice({
    request: "where does it listen",
    handedTask: () => "",
    work,
    ask: async (brief, _material, _max, piece) => {
      asked.push(brief);
      const next = script.shift() ?? "";
      if (next instanceof Error) throw next;
      for (const word of next.match(/\S+\s*/g) ?? []) piece(word);
    },
    stopped: () => false,
    stream: (piece) => {
      if (thread.length > 0 && thread[thread.length - 1].startsWith("said: ")) thread[thread.length - 1] += piece;
      else thread.push(`said: ${piece}`);
    },
    line: (text) => thread.push(`said: ${text}`),
    detail: (text) => thread.push(`more: ${text}`),
    log: () => undefined,
    warn: () => undefined,
  });
  return { voice, thread, asked };
}

const LONG = "Here it is:\n\n- port 8817\n- host 127.0.0.1";

await test("a line the voice declines (NOTHING) is never shown or said, and its writing waits for the next line", async () => {
  const { voice, thread } = turn(["NOTHING", "I'm reading the settings."]);
  voice.owe("Step one.");
  assert.equal(await voice.narrate("progress"), false);
  assert.deepEqual(thread, []);
  voice.owe("Step two.");
  assert.equal(await voice.narrate("progress"), true);
  voice.giveDetail();
  assert.deepEqual(thread, ["said: I'm reading the settings.", "more: Step one.\n\nStep two."]);
});

await test("the answer is a line or two from the voice, with the written answer folded under it", async () => {
  const { voice, thread, asked } = turn(["It listens on 8817."]);
  await voice.answer(LONG);
  assert.deepEqual(thread.map((l) => l.trim()), ["said: It listens on 8817.", `more: ${LONG}`]);
  assert.match(asked[0], /ONE or TWO short sentences/);
  assert.match(asked[0], /shown to them in full under what you say/);
});

await test("with nothing written, the voice is not told there is a written answer, and nothing is folded", async () => {
  const { voice, thread, asked } = turn(["All done."], ["terminal ran and returned: ok"]);
  await voice.answer("");
  assert.deepEqual(thread.map((l) => l.trim()), ["said: All done."]);
  assert.doesNotMatch(asked[0], /shown to them in full/);
});

await test("a voice that fails says the start of the written answer, and folds the whole of it", async () => {
  const { voice, thread } = turn([new Error("503")]);
  await voice.answer(LONG);
  assert.deepEqual(thread, ["said: Here it is: port 8817. host 127.0.0.1.", `more: ${LONG}`]);
});

await test("a step's own words: short is said as it is, long mid-work is its start with the rest folded, long at the end is the voice's", async () => {
  const short = turn([]);
  await short.voice.step("It is ten past four.", true);
  assert.deepEqual(short.thread, ["said: It is ten past four."]);
  assert.equal(short.asked.length, 0, "no call for something already short");

  const midWork = turn([]);
  await midWork.voice.step(LONG, false);
  assert.deepEqual(midWork.thread, ["said: Here it is: port 8817. host 127.0.0.1.", `more: ${LONG}`]);
  assert.equal(midWork.asked.length, 0, "no call mid-work");

  const answer = turn(["Port 8817."]);
  await answer.voice.step(LONG, true);
  assert.deepEqual(answer.thread.map((l) => l.trim()), ["said: Port 8817.", `more: ${LONG}`]);
});

console.log(`talkvoice: ${passed} passed`);
