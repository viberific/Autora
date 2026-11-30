# Brief: two bounded Pages (Documents) repairs — Autora

You are working in a clean git worktree of viberific/Autora at `/data/work/a2-pages`, branch `pages-zoom-and-bar`, cut from origin/main 0.9.409. The running app is 0.9.409.

These are two defects found by driving the real app as a new user (desktop 1280x800 and phone 390x844). They are repairs, not features. Keep them small. Do not redesign anything else.

The product principles the owner judges this tool against: proactive; intelligent; present when needed and gone when not; adaptive; intuitive; and fully-fledged, professional-grade software (a Word replacement, not a toy). Pages is Panacea's documents engine. Its tools are meant to live in the window's own chrome, never drawn over the words being written.

## Fix 1 (worse of the two): the docked tool row silently drops pinned tools

Where: `office/shim/rail.js`.

- `const docked = !phone && app === "docs";` (~line 30) docks the row for Pages on desktop.
- `room()` computes how many buttons fit. `applyNeed()` (~line 636) then marks a button `data-need="0"` when it is not needed OR when there is no room left.
- The CSS rules hide `[data-need="0"]` completely: line 83 (`html.autora-dock ... display: none`), line 89 (`html.autora-card`), lines 114-115 (desktop/phone height or width collapse).
- The toast at ~line 801 says: `Pin the tools you use most to your bar. It has room for ${room()} at this window size (${ids.length} pinned).`

Observed on the real build at 1280x800: the row showed Undo, Bullets, Numbering, Align, All tools — five buttons. The hint claimed "room for 10 (11 pinned)". Bold, Italic, Underline, Highlight and Text colour were pinned and entirely absent, with nothing on screen saying they had been dropped or where to find them. Undo is the only one that appears under a rule. So a person pins Bold, never sees it, and concludes the app is broken.

What it must do: a pinned tool never vanishes without a visible way to reach it from the row.
- Add an overflow affordance at the end of the dock: a button that opens the pinned tools that did not fit, in the same small popover/menu idiom already used in this file. It should appear only when something actually did not fit.
- The count in the hint must not promise more than is shown. Reword it so it is true at that window size (for example: how many fit, and that the rest are under the overflow or in All tools).
- Keep the existing "needs the work" behaviour (`RULES`/`needed`): a tool irrelevant to the current context may still be hidden. What must not happen is a *needed, pinned* tool disappearing with no route to it.

Do not add a dependency. Use what is already in the file.

## Fix 2: no zoom at all on a phone, and no zoom control anywhere

Where: `office/shim/docs.js` and, if the page scale is set by CSS there, its style block.

Observed on the real build at 390x844: the page renders white and correct, but at roughly 40%. Body text is a few pixels high. There is no zoom control, pinch-to-zoom does not work on the page, and the phone's tool row is five unlabeled glyphs. The document is unreadable and unwritable except by tapping into a specific paragraph.

`office/shim/docs.js` line 165 already carries `--docs-zoom-slider: var(--autora-s4, #252a3b) !important;` — so find out whether GenOffice exposes a real zoom (an API, a CSS variable, a command) and use that. Only if it does not, scale the page container with a CSS transform and fix the scroll region so the page stays reachable and centred.

What it must do: a person on a phone can make the page legible and navigate it.
- A zoom control reachable from the tool row on a phone (and available on desktop too if it costs nothing extra), with a sensible range (roughly 50%-200%) and a one-tap way back to fit-width.
- Zooming must not push the page out of reach: the page must still scroll to every part of it, and the docked row / bottom bar must stay put.
- Never draw the zoom control over the text being written.

The editor is GenOffice (genspark-ai/genoffice) — see `office/PIN.json`. The bundle under `office/vite` and `office/host` is built, not edited: change the shim, not the vendored bundle.

## Hard constraints

- Only these two fixes. Do not touch the app's version numbers (`package.json`, `package-lock.json` version fields) or `blofstedt-autora/umbrel-app.yml` — the release is the manager's job.
- Do not push, do not open a PR, do not run a release. Commit on `pages-zoom-and-bar` with a message that says what each fix does. You may run builds/tests.
- Do not reformat or refactor code you are not fixing.
- Verify before you commit:
  - `npx tsc -p tsconfig.json --noEmit` and `npx tsc -p tsconfig.server.json --noEmit` if present; report exit codes.
  - `node --check office/shim/rail.js` and `node --check office/shim/docs.js`.
  - If there is a browser test harness for the shim (see `tests/` for anything about docs or the rail), run it. If a full build is needed for it, say so rather than starting a 20-minute build.
- Report back, in plain English a non-programmer can follow: what you changed and why; the exact verification commands and their results; how the owner can see each fix on a 1280 desktop and a 390 phone; anything you deliberately left alone; and anything you found broken that is outside this brief (do not fix it).
