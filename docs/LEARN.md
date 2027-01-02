# Learn mode: the agent teaches, or works at speed

There is no agent cursor. With Learn **off** (the default) the agent works at its own speed in every window: it changes the file
or the tool's state directly and the window shows the result. With Learn **on** it teaches the tools instead of driving them:
it leads the person through a task by ringing the real control for each step, and waits until the person has used it.

The switch is per chat (`session.learn`, the header's Learn button beside the permissions pill, saved with the chat). The person
can also ask "show me how" with Learn off, and the agent teaches that one thing the same way.

## What the person sees

- A ring round the control the step names, and a small card beside it: the lesson's title, "2 of 5", one or two sentences saying
  what to do and why.
- The step is done when the person uses that control (a click, or typing in it); the ring moves to the next. **Skip** moves on
  without it; the cross leaves the lesson; **Do this one for me** sends the agent a message to do that one step directly.
- A control inside an editor (Pages, Sheets, Slides, PDF, Video, Images, 3D, Games) is ringed where it is, whatever the
  canvas's zoom, and using it there is the step done.
- A step whose control is not on screen (a tool in a closed menu or panel) gets no ring until it is: the card says it in words and **Next** moves on. Nothing is ever pointed at on a guess.
- Switching Learn off ends the lesson.

- **Show me how.** What is typed in any piece's menu can be sent two ways: Ask Autora, or **Show me how**, which asks for a lesson.
  Someone who opens a piece's menu again and again within a short while and uses nothing finds "Show me how…" on its own line
  there the next time, once: ignored, it is gone. It is inside what they opened, so nothing appears on its own (S-P4).

## How it is built

| Piece | Where |
| --- | --- |
| Lesson shape, cleaning, and the fold of the log into "the lesson now" | `src/lib/learn.ts` (shared by page and server) |
| The tool `learn_show` (title, steps of `{say, target: {label, text, selector}}`, at most 12) | `server/specs/learn.ts`, `server/learn.ts` `runLearnShow`, `ToolContext.teach` in `server.ts` |
| What the agent is told each turn (Learn on; the lesson under way) | `learnBriefing` in `server/learn.ts`; the manual is the "Learn mode" entry in `server/handbook.ts` |
| The step route the page reports on | `POST /api/sessions/:id/learn` (`learnRoutes`): `{lesson, index, how}` or `{lesson, end: true}` |
| Finding the control | `src/lib/learnTarget.ts`: selector, then accessible label / title, then the words on it; only visible, pressable elements |
| Finding it in an editor, and hearing that it was used | `src/lib/learnFrames.ts` in the page: an editor on Autora's own origin (3D, Games, Images) is searched and watched directly; a closed-off one is asked (`autora:learn-find`) and answers (`autora:learn-at`, `autora:learn-used`) from `src/frames/learn.ts`, which the PDF and video editors bundle and `office/shims.mjs` makes into `learn.js` for the Office ones |
| When the menu offers to show | `src/frames/hunt.ts`, used by `BoardMenu.tsx` and `src/frames/menu.ts` |
| The ring and the card | `src/components/LearnGuide.tsx`, styles `.learn-*` in `src/styles.css` |
| The switch | `src/components/LearnToggle.tsx`; `learn` in `PATCH /api/sessions/:id` |

Events (all in the log, so a reload or a second device picks the lesson up where it was): `learn.lesson`, `learn.step`
(`how`: done, skipped, agent), `learn.end`. The `learn` tool family is loaded when Learn is on or the person asks to be shown
(`server/toolload.ts`); `learn_show` is allowed in Plan mode, since it changes nothing.

Tests: `tests/learn.test.ts` (the fold, the tool, the route, the briefing, the switch) and `tests/ui-learn.test.ts` (the ring on a
real control, a step advancing when the control is used, Next when there is nothing to ring, Do this one for me, leaving, switching off). `tests/ui-learn-frames.test.ts` has the rings inside a document and a game and "Show me how" in both kinds of menu; `tests/hunt.test.ts` when it is offered.
