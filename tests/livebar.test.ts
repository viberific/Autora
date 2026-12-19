/**
 * The live bar: one moment at a time, each one said and drawn differently, and
 * the controls each moment needs and no others.
 *
 *   npx tsx tests/livebar.test.ts
 */
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LiveBar, liveLine, liveMoment, MOMENT_LABEL, WAKE_LINE, type LiveMoment } from "../src/components/LiveBar";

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

const quiet = {
  trouble: null, stalled: false, listening: true, heard: "", awake: false,
  agentSpeaking: false, agentWorking: false,
};
const line = (m: LiveMoment, extra: Partial<{ heard: string; trouble: string | null; needName: boolean; awake: boolean }> = {}) =>
  liveLine(m, { heard: "", trouble: null, needName: false, awake: false, ...extra });
const draw = (props: Parameters<typeof LiveBar>[0]) => renderToStaticMarkup(createElement(LiveBar, props));

test("whose turn it is: each moment from what live chat knows", () => {
  assert.equal(liveMoment(quiet), "listening");
  assert.equal(liveMoment({ ...quiet, agentWorking: true }), "thinking");
  assert.equal(liveMoment({ ...quiet, agentWorking: true, agentSpeaking: true }), "speaking");
  assert.equal(liveMoment({ ...quiet, awake: true, listening: false }), "starting");
  assert.equal(liveMoment({ ...quiet, awake: true }), "listening");
  assert.equal(liveMoment({ ...quiet, stalled: true, listening: false }), "stalled");
  assert.equal(liveMoment({ ...quiet, trouble: "Could not open the microphone." }), "trouble");
});

test("the person talking takes the bar from Autora at once", () => {
  assert.equal(liveMoment({ ...quiet, agentSpeaking: true, heard: "wait, actually" }), "hearing");
  assert.equal(liveMoment({ ...quiet, agentWorking: true, heard: "and also" }), "hearing");
});

test("a recogniser closing between phrases does not flash 'starting'", () => {
  assert.equal(liveMoment({ ...quiet, listening: false }), "listening");
  assert.equal(liveMoment({ ...quiet, listening: false, agentSpeaking: true }), "speaking");
});

test("the line says the moment, and the name only where it is needed", () => {
  assert.equal(line("listening"), "Just talk.");
  assert.equal(line("listening", { needName: true }), WAKE_LINE);
  assert.equal(line("listening", { awake: true }), "Go ahead…");
  assert.equal(line("hearing", { heard: "what's on today" }), "what's on today");
  assert.match(line("speaking"), /Talk to cut in/);
  assert.match(line("speaking", { needName: true }), /Say 'Autora' to cut in/);
  assert.equal(line("trouble", { trouble: "The listening service stopped." }), "The listening service stopped.");
  for (const m of Object.keys(MOMENT_LABEL) as LiveMoment[]) assert.ok(MOMENT_LABEL[m].length > 0);
});

test("each moment is drawn as itself", () => {
  for (const m of Object.keys(MOMENT_LABEL) as LiveMoment[]) {
    const html = draw({ moment: m, line: "x" });
    assert.match(html, new RegExp(`data-state="${m}"`));
    assert.ok(html.includes(MOMENT_LABEL[m]), `${m} carries its label`);
  }
});

test("while Autora speaks, the mark is the button that stops it", () => {
  let stopped = 0;
  const speaking = draw({ moment: "speaking", line: line("speaking"), onStop: () => { stopped += 1; } });
  assert.match(speaking, /<button[^>]*aria-label="Stop Autora talking"/);
  // At any other moment it is a lamp: nothing to press.
  for (const m of ["listening", "hearing", "thinking"] as LiveMoment[]) {
    assert.doesNotMatch(draw({ moment: m, line: "x", onStop: () => undefined }), /Stop Autora talking/);
  }
  assert.equal(stopped, 0);
});

test("the countdown under the words shows only while the person talks", () => {
  assert.match(draw({ moment: "hearing", line: "open the", sendMs: 900, sendKey: 3 }), /class="live-bar-send"[^>]*--send-ms:900ms/);
  assert.doesNotMatch(draw({ moment: "hearing", line: "open the" }), /live-bar-send/);
  assert.doesNotMatch(draw({ moment: "speaking", line: "x", sendMs: 900 }), /live-bar-send/);
});

test("a microphone that never opened is a line to tap, and is said aloud", () => {
  const html = draw({ moment: "stalled", line: line("stalled"), onRetry: () => undefined });
  assert.match(html, /<button[^>]*class="live-bar-status is-trouble is-tap"/);
  assert.match(html, /role="status"[^>]*>The microphone didn(?:'|&#x27;)t open/);
});

test("a screen reader hears the moment change, not every word forming", () => {
  assert.match(draw({ moment: "thinking", line: "Working on it…" }), /role="status"[^>]*>Thinking\.</);
  assert.match(draw({ moment: "hearing", line: "what is the" }), /role="status"[^>]*><\/span>/);
});

test("the way out and the camera are there when asked for", () => {
  const html = draw({ moment: "listening", line: "Just talk.", onClose: () => undefined, onCamera: () => undefined });
  assert.match(html, /aria-label="Leave live voice and go back to typing"/);
  assert.match(html, /aria-label="Turn the camera on"/);
  assert.doesNotMatch(draw({ moment: "listening", line: "Just talk." }), /live-bar-exit|live-bar-cam/);
});

console.log(`livebar: ${passed} passed`);
