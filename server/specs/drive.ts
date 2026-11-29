/**
 * Test drive: using Autora's own interface as a person would, to judge its tools and report what to fix (server/autoradrive.ts).
 */

import type { ToolSpec } from "../tools";

const target = {
  description:
    "The control: its ref from the last look (\"e12\", \"f1e3\" in an editor's frame), or { label } (its name as listed), " +
    "{ text } (words on it), { selector } (CSS, last resort) or { at: [x, y] } (a point on the screen, for a canvas or a grid).",
  anyOf: [
    { type: "string" },
    {
      type: "object",
      properties: {
        ref: { type: "string" },
        label: { type: "string" },
        text: { type: "string" },
        selector: { type: "string" },
        at: { type: "array", items: { type: "number" }, description: "[x, y] in pixels." },
      },
    },
  ],
};

export const driveSPECS: ToolSpec[] = [
  {
    name: "autora_drive",
    group: "browser",
    description:
      "Test-drive Autora itself: open its real interface in a browser of its own, in a test chat, at a phone, tablet or desktop " +
      "size, and use it as a person would (look, click or tap, type, press keys, drag, scroll, talk to the test chat's agent) to " +
      "judge Panacea's tools against the rubric: adaptable, context aware, intelligent, pleasant, only the controls needed now, " +
      "creativity left with the person, no software friction, and a real full app rather than a lite one. Every look returns a " +
      "picture, the controls on screen with refs, the words shown, and hints where the screen breaks a rule. Do real tasks end to " +
      "end, the way a person would, and try the features a professional would expect of the app each tool replaces. End with " +
      "report: each finding goes into the improvements log and the whole drive into a report with a brief another AI can work " +
      "from. It is the real install: change no settings and delete nothing unless the test is about that and the person agreed. " +
      "Actions: open, look, click, tap, double_click, right_click, hover, type, press, scroll, drag, wait, back, reload, chat, report, close.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["open", "look", "click", "tap", "double_click", "right_click", "hover", "type", "press", "scroll", "drag", "wait", "back", "reload", "chat", "report", "close"],
        },
        device: { type: "string", enum: ["desktop", "tablet", "phone"], description: "open: the screen to test on (default desktop). Phone and tablet tap." },
        path: { type: "string", description: "open: where on Autora to start, a path (default \"/\", the workspace)." },
        goal: { type: "string", description: "open: what this drive tests, a few words; names the test chat and the report." },
        target,
        to: { ...target, description: "drag: where to drop. Same forms as target." },
        text: { type: "string", description: "type: the words to type (into target if given, else where the focus is). chat: what the person says to the test chat." },
        clear: { type: "boolean", description: "type: empty the field first." },
        submit: { type: "boolean", description: "type: press Enter after." },
        key: { type: "string", description: "press: a key or chord (Enter, Escape, ArrowDown, Control+z, ControlOrMeta+s)." },
        dy: { type: "number", description: "scroll: pixels down (negative for up); default 400." },
        dx: { type: "number", description: "scroll: pixels right." },
        ms: { type: "number", description: "wait: how long, at most 10000 (or how long to wait for `for`)." },
        for: { type: "string", description: "wait: words to wait for on screen." },
        wait_s: { type: "number", description: "chat: seconds to wait for the agent's reply (default 120, at most 300)." },
        look: { type: "boolean", description: "An action: false to skip the picture and the list after it." },
        keep: { type: "boolean", description: "close: keep the test chat for the person to look at (default: deleted)." },
        title: { type: "string", description: "report: what was tested." },
        summary: { type: "string", description: "report: a short verdict: how the tools did against the rubric, and the worst problems." },
        audience: { type: "string", enum: ["ai", "self", "person"], description: "report: who fixes it: another AI (default), this agent later, or a person (no brief)." },
        repo: { type: "string", description: "report: the path of an Autora checkout to write into, when it is not found by itself." },
        strengths: { type: "array", items: { type: "string" }, description: "report: what works well and should be kept." },
        findings: {
          type: "array",
          description: "report: one per problem, each a thing a person would notice. May be empty.",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "Short: what is wrong." },
              principle: { type: "string", enum: ["adaptive", "context", "intelligent", "pleasant", "only-needed", "creativity", "friction", "complete"] },
              severity: { type: "string", enum: ["low", "medium", "high"] },
              where: { type: "string", description: "The window, tool and control (\"Sheets window, Data menu, Sort & filter\")." },
              happened: { type: "string", description: "What you did and what happened, step by step, so it can be reproduced." },
              evidence: { type: "string", description: "What you saw: refs, words on screen, errors, the hint." },
              suggestion: { type: "string", description: "What it should do instead." },
              area: { type: "string", enum: ["tools", "prompt", "ui", "server", "agents", "browser", "files", "models", "docs", "other"] },
            },
            required: ["title", "principle", "happened", "suggestion"],
          },
        },
      },
      required: ["action"],
    },
  },
];
