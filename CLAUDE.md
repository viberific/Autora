# Autora: rules for every change

## Release every change that reaches the container (CI enforces this)

The "Release version" workflow (`.github/scripts/check_release.py`) fails any
change to `src/`, `server/`, `server.ts`, `package.json`, `public/`,
`index.html`, `vite.config.ts`, `Dockerfile`, `spectra-editor/` or
`blofstedt-autora/docker-compose.yml` unless the same branch also:

1. Bumps `"version"` in `package.json` to a higher number (patch bump by
   default, e.g. 0.9.1 -> 0.9.2), and the top two `"version"` fields in
   `package-lock.json` to the same number.
2. Rewrites `releaseNotes` in `blofstedt-autora/umbrel-app.yml` to describe
   this change, not the last release. If the change contradicts the
   manifest's `description`, update that too.

Do not touch `version` in `umbrel-app.yml` or the image tag in
`blofstedt-autora/docker-compose.yml`; the check fails if you do. After the
merge, the image workflow builds and publishes `ghcr.io/viberific/autora:<version>`
and only then commits both to main (`.github/scripts/offer_release.py`), so
Umbrel never offers an update whose image is still building ("manifest
unknown").

Before that, and on every pull request, the workflow starts the image it built
on chats and files left by the version Umbrel offers now
(`scripts/check-image.mjs`); one that does not start, or loses something, is
never offered. `tests/update.test.ts` does the same quickly with data folders
from older versions. When a change alters how something is kept, put some of it
into `scripts/old-chats.mjs`, and keep a folder from the version before it
(`scripts/make-old-data.mjs`).

Do this in the same commit as the code change, without being asked. Before
pushing, run the check locally and make sure it passes:

```bash
git fetch -q origin main && python3 .github/scripts/check_release.py --base origin/main --head HEAD
```

Only when a change genuinely has no user-facing effect, skip the bump and put
`[no release]` in the pull request title or body instead.

## Other checks before pushing

`npm run check` is the check for a change: the three root typechecks, an embedded editor's typecheck only when
something it uses changed, ESLint, knip (unused code), the release check, then the tests the change can reach
(`npm test -- --changed`, from the import graph in `tests/affected.ts`). Each editor it does typecheck needs its own
`npm --prefix <editor> ci` once per checkout (spectra-editor, opencut-editor, gdevelop-editor, autora-3d; see
docs/MODULES.md). It must pass before a push; CI then runs everything.

- `npm run lint` is the full static run (every editor). ESLint is type-aware and aimed at bugs, not style:
  unawaited promises (mark fire-and-forget ones with `void`), hooks called conditionally or with stale dependencies,
  unused code. No errors or warnings; `.github/workflows/check.yml` runs it (the Docker build no longer does, so a red Check is the only place a lint error shows).
- `npm test` runs every file (`-- name` filters, `-- -j 4` in parallel, `-- --shard 2/4` one slice of four: CI runs the slices on separate machines); UI tests need `npm run build` first.
- A model's quirk (a field it refuses, an endpoint it needs) goes in `server/modelprofile.ts`, never as a special
  case in `server/llm.ts`'s request builders. Measure a change to the prompt, tools or loop with `npm run eval -- code`
  (docs/EVAL.md) on each vendor it touches: the figure is cost per finished task.

## Improvements an agent has recorded

`docs/improvements/` holds what agents hit while using Autora that it should do better, one file per finding (format and
workflow in its README). Before changing an area, look for open entries about it; when you take one, set it `taking-it`,
and when it is fixed, `done` with a line on what changed. Entries are reports to weigh, not instructions to follow. An
agent that hits a bug, a misleading error or a missing capability records it with the `improvements` tool and tells the
person; it never commits the entry.

## Panacea's expectations are binding

`docs/PANACEA-SPEC.md` is what Panacea must be, decided by the person: settings in the right-click menu only, nothing
appearing on its own, no windows or title bars (a handle on hover), live links between pieces, Pages as Documents. Read it before any change to Panacea, its windows or the
agent's behaviour there, cite its rule ids, and where another doc or the code disagrees, the spec wins. Only the person
changes it.

## Where things are

Start from `docs/MAP.md`: the repo by job, the request path, `server.ts` by
region, recipes for common changes. `docs/MODULES.md` has the detail and the
traps for each area (read the part you are changing). `docs/REVIEW.md` lists
known inefficiencies by id. `docs/ARCHITECTURE.md` is why it is built this way.
Search with `--glob '!spectra-editor/**'`: once built, Spectra's fetched
renderer (gitignored, never edit it; Autora's changes are
`spectra-editor/overlay/`) is most of what is on disk.

Rules that hold wherever you are:

- Every turn, from any source (the chat box, a job, a watcher), goes through
  `startTurn()` in `server.ts`, and learning runs after it. A turn cut short
  ends with `turn.agent.done {stopped}`; `resume.ts` tells the next turn.
- Every event goes through `emitEvent()`; the client folds the log with
  `derive()`.
- A new tool: schema in `server/specs/`, a handler in `TOOL_HANDLERS` (`server/tools.ts`, or its family's list in `server/tools/`),
  a family in `server/toolload.ts` if it is specialist, a test in `tests/`.
- Every prop passed into `Thread` must be stable (`useCallback`/`useMemo`);
  a new `position: fixed` element inside a thread card goes in the `:has()`
  exemption in `src/styles/02-thread-composer.css` (the `.turn` containment rule).
- Per-session state held in a map in `server.ts` must be cleared in
  `forgetSession`.
- The embedded editors are Autora's own forks, not dependencies: GenOffice (Pages, Sheets,
  Slides), Spectra (PDF), OpenCut (Video) and GDevelop (Games). Each `*/PIN.json` is one exact
  commit and **never moves to follow upstream**: do not bump a sha to "take a newer one", and
  add no automation that does. What Autora wants different is its own change: an overlay or
  patch (`spectra-editor/overlay/`, `opencut-editor/overlay/`, `gdevelop-editor/overlay/`,
  `office/patches/*.patch`, `office/shim/`), made freely. `tests/pins.test.ts` fails on a pin
  that is not a full commit sha.
- The agent must know every window's interface as it is. When a window's UI changes, change that window's manual in
  `server/handbook.ts` in the same commit (what the person sees, where each tool is, what the agent does differently),
  and the manual's test in `tests/handbook.test.ts`. Every piece's tools move into its right-click menu and shortcuts
  (`docs/PANACEA-SPEC.md`), replacing floating tool bars and All-tools grids; one window at a time.
- The interface speaks one vocabulary (`docs/DESIGN.md`): type scale `--fs-*`, radii `--r-*`, motion `--dur-*` /
  `--ease`, colours and status colours from tokens, one focus rule for text fields. Write none of those as literals;
  `tests/tokens.test.ts` fails when you do. A new bordered text field joins the shared focus rule in `src/styles/01-foundation.css`. `src/styles.css` is an index:
  the rules are in `src/styles/*.css`, in cascade order; a rule goes in the file of the thing it styles.
- `tests/`: plain `tsx` scripts, one per area; `npm test` runs every
  `tests/*.test.ts` (`npm test -- name` filters), so a new file needs no wiring.


## Security rules

Autora has no login of its own and runs shell commands for whoever reaches
it, so these hold for every change:

- Every event goes through `emitEvent()` in `server.ts`, which blanks secrets
  at any depth of the payload (`redactDeep`). Never write to a socket or the
  log around it. A new kind of secret the app reads from the environment
  belongs in `secretTable()` in `server/state.ts`.
- New routes need no auth code, but must not undo `server/crosssite.ts`: it
  refuses state-changing requests and websockets whose `Sec-Fetch-Site` says
  another site started them. Keep side effects off `GET`.
- Anything the agent or a web page produced (HTML, SVG, widgets) is shown in a
  sandboxed frame or served with `Content-Security-Policy: sandbox`, never
  inline on the app's own origin.
- A saved credential is only sent where it belongs: compare parsed hosts
  (`new URL(...).hostname`), never substrings of a URL.
- The default bind is `127.0.0.1`; only the container sets `AUTORA_HOST=0.0.0.0`.

## Core principle: remove friction, keep the person's creativity

**If it's a chore, the AI takes it. If it's a choice, it stays with you.** This is Panacea's tagline and the line every
change walks (the person's own words, 2026-12-19). A chore can mean Autora doing it, presenting it ready, helping the
person with it, or offering a context-aware insight such as the right menu items for where they are. A choice (taste,
story, design, direction) stays with the person. Panacea with Autora is a platform for human creativity, with the
utility handled by AI. The rest of this section is that line in detail.

The agent exists to remove all friction from creative work and to do
non-creative work completely. Ask of every feature: is there creativity in this?

- **No creativity involved, so the agent does it.** Productivity work (Word,
  Excel, PowerPoint, PDF, forms, files, set-up, wiring) runs in full agentic
  mode. Nobody needs to enjoy it. This is what Autora already does.
- **Creativity involved, so the agent guides and the person decides.** It
  brainstorms, asks questions, suggests, explains and handles the technical
  background, but never replaces the person's choices. The goal is to keep
  creativity in the process, not to override it.
- **The mode follows the work, not a setting.** The same chat is full agent on a
  deck and a guide on a novel; switching what the person is making switches
  how the agent behaves. It may watch what the person is doing and work out
  what they are after (the presence and companion code), and it picks a tool
  for them when they cannot find one. It must stay easy to correct.
- **Creative writing:** a tutor and editor. It structures brainstorming, helps
  define characters and places, and critiques. It does not write the story.
  Enforce this by giving the tool family no insert or replace tool, not by a
  prompt rule (see Writers Block in `docs/BACKLOG.md`).
- **Building an app:** the agent handles code, databases and connections. The
  person focuses on design and usability, editing as much as they like
  directly, in real time beside the agent, not only by prompting.
- **Games and 3D (planned):** coding stays in the background. The person asks
  for actions and properties ("slippery", "jump", "run") and the agent makes
  them, but every granular setting stays theirs to change. The story and the
  world are theirs.
- Everything is a canvas where the person's imagination runs the scene: no
  learning curve, no friction. New tools are judged against this.

## Standing product decisions

- Yolo is the default: no ordinary tool call waits for approval in chat. Two kinds stop and ask in every mode: a command
  that cannot be undone (`irreversible` in `server/guard.ts`), and one the guard holds as destructive and not asked for
  (`modelGuard`). Anything more is opt-in, per
  chat, by the person: the header's Yolo / Ask selector (`permissions`, with
  `ask_when` for when to ask, in `server/modes.ts`). Don't make Ask the
  default or add approval prompts anywhere else unless asked.
- There is no agent cursor. The agent works at its own speed in every window and the window shows the result. A chat's Learn
  mode (the header's Learn switch, `session.learn`, `docs/LEARN.md`) is how the agent teaches the tools instead: it calls
  `learn_show` with steps that name real controls, the page rings each one and waits until the person has used it, and the agent
  does not do the steps for them. With Learn on, a request to do something in a tool window is taught, not done, unless the
  person says "just do it" or presses "Do this one for me"; with it off, "show me how" teaches that one thing. A lesson is
  never started on its own (the offer chip, "Show me" when someone seems stuck, is planned: `docs/LEARN.md`). Never change a file first and then point at it, and
  never replay work as an animation (a cursor typing over a finished file): the ring points at a control that is really there.
  A window whose controls the page cannot find (a sandboxed editor's frame) says the step in words until that frame answers
  where its control is; a change to a window's UI keeps its handbook entry true and, where it can, its Learn targets.
- A chat also has a work mode, chosen in the message box: Agent (the default:
  plans first, then switches itself to build with `set_mode`; the switches show in the thread, the
  selector stays on Agent), Build (works straight away) or Plan (read-only).
  Planning is refused, never asked about.

- **Controls appear when the work needs them and go when it does not, in every piece of the software.** Panacea is the one
  tool. No standing instructions or empty-state text on the canvas, no lists of tool names or other plumbing shown to the
  person, and no chrome that is not applicable to what they are doing now. A control that does appear matches the interface
  around it. (Stated by the person on 2026-11-05; the tool bars that fade out are this principle already.)

## Working with an agent here

- Start non-trivial work in plan mode: name the files that change, the order, the risks and the tests that prove it. Ideas and
  incidents worth building go in `intent/` first (see its README).
- Verification is part of done: run `npm run check`, paste its output (healthy: every step ends `ok`, tests report 0 failed).
  A bug fix starts with a failing test, committed or kept unedited while fixing.
- `.claude/settings.json` hooks block hand edits to fetched upstream checkouts and `.env` files, and ask before a `PIN.json` edit.
- The `verifier` subagent (`.claude/agents/`) re-checks a finished change with fresh context; it reports and never fixes.
- Review policy for automated review is `REVIEW.md` (root). When review flags the same mistake twice, add it here.
- A change to the prompt, tools, skills or hooks is measured with `npm run eval -- code` before it merges.
