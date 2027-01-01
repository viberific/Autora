# Repo map

Where to look for what, so a change can start from two or three files instead
of the whole tree. Line numbers drift; search for the **symbol** named, not the
number. Sizes are left out on purpose: they drifted. `tests/sizes.test.ts` holds the current ceilings.

## Skip these unless the task is about them

| Path | Lines | What it is |
|---|---|---|
| `spectra-editor/src/renderer/` | ~340k | **Not in the repo.** Spectra-PDF's renderer, fetched from the commit in `spectra/PIN.json` and patched by `scripts/prepare-spectra-editor.mjs` (run by `npm run build` and `npm run lint`). It is gitignored; if it is on disk, do not edit it. |
| `opencut-editor/src/web/` | ~90k | **Not in the repo.** OpenCut's editor, fetched from the commit in `opencut/PIN.json` by `scripts/prepare-opencut-editor.mjs` (run by `npm run build` and `npm run lint`) and overlaid by `opencut-editor/overlay/web/`. Gitignored; never edit it. |
| `gdevelop-editor/work/` | ~300k | **Not in the repo.** GDevelop's editor (`newIDE/app`), runtime and extensions, fetched from the commit in `gdevelop/PIN.json` by `scripts/prepare-gdevelop-editor.mjs` and made Autora's by `gdevelop-editor/overlay/` and `patches.mjs`. Gitignored; never edit it. |
| `spectra-editor/` (the rest) | small | Autora's own: `src/autora/` (the Tauri shim), `overlay/renderer.patch` (edits to Spectra's `App.tsx`, `i18n.ts`, `index.tsx`), `overlay/renderer/` (`autora.css`, `locale-loaders.ts`), `vite.config.ts`, `tsconfig.json`. |
| `package-lock.json`, `*/package-lock.json` | | Lockfiles. |
| `dist/`, `.cache/`, `node_modules/` | | Build output, the GenOffice/Spectra checkouts, deps. |
| `docs/screenshots/`, `public/icons/` | | Images. |

After a build, `spectra-editor/src/renderer/` exists on disk (gitignored) and
dwarfs everything else: search with `--glob '!spectra-editor/**'` unless the
task is about the PDF editor's shim or overlay.

## The request path, end to end

1. **Client** sends a message: `src/App.tsx` `send` -> `POST /api/sessions/:id/message`.
2. **Server** `server.ts`: the route calls `startTurn()` -> `beginTurn()` -> `runTurn()`.
3. **`runTurn()`** (`server.ts`) hands the turn to **`server/turn/`**, with what it reaches in
   `server.ts` as one object (`turnHost`, typed in `turn/host.ts`):
   - `play.ts` `playTurn`: start to `turn.agent.done`, and the words when nothing came back;
   - `run.ts` `TurnRun`: the turn's state in one place (model and route, `byTask`/`sayRoute`,
     the voice, tools offered, the loop watch) and `connect` (conversation, instructions);
   - `rounds.ts` `playRounds`: the round loop -- model call, the calls, notes on the last
     result, the finish audit (`server/endchecks.ts`);
   - `askmodel.ts` (one model call + retries and provider moves), `handle.ts` (one tool call:
     refusals, approvals, `runTool()` in `server/tools.ts`), `watch.ts` (fault, loop watch,
     error budget), `recall.ts` (memory during the work, site notes), `code.ts` (code cards,
     the person's edits, the project check), `research.ts` (the read-only worker).
4. Every observable act goes through **`emitEvent()`** (`server.ts`): redacts (`redactDeep`),
   appends to `events.jsonl` (`server/store.ts` `appendEvent`, batched), sends to sockets.
5. **Client** receives on `/ws/:session` (`src/lib/stream.ts` `SessionStream`), batches
   (`lib/eventBatch.ts`, used by `App.tsx`), folds the whole log with `derive()` (`src/lib/derive.ts`),
   keeps unchanged cards' identity with `share()` (`src/lib/share.ts`), renders `Thread`.

## `server.ts`, by region

| Region (search for) | What |
|---|---|
| top -> `createInitialSession` | imports, module-level maps (one per concern, keyed by session id), loading sessions lazily (`events` getter) |
| `sweep`, `forgetSession` | retention, and the list of every per-session map to clear |
| `redactDeep`, `emitEvent`, `logEvent` | the event bus |
| `touchPresence`, `scheduleRemark`, `remarkOn` | presence + companion remarks |
| `browserFor`, `captchaVision` | the session's live browser |
| `previewRunFor` ... `previewStart` | the app (Creator) window |
| `stopTurn`, `askPermission`, `askPerson`, `settleAsk` | approvals and questions |
| `modelGuard`, `heldFor`, `targetBrowser` | guards before a tool runs |
| `engineFor`, `applyWindow` | the context engine per chat and its window (the history itself: `server/history.ts`) |
| `systemInstructionFor` | the system prompt: `pinned` (cached) + `note` (per turn) |
| `notify`, `sendPush`, `flushHeldPushes` | phone notifications |
| `proactiveSweep`, `createJob`, `noticeTick`, `reflect` | jobs, watchers, proactive turns, learning |
| `startTurn`, `beginTurn`, `loadedTools`, `autoLoadTools` | turn entry points |
| `turnHost`, `runTurn` | the agent loop, played in `server/turn/` (above) |
| `startServer` | Express app + all routes (list below), websockets, static files, shutdown |

### Routes in `startServer` (search for the path string)

- Sessions: `/api/sessions`, `/api/sessions/:id` (patch/delete), `/events`, `/blobs/:blob`, `/trace`, `/presence`, `/control`, `/message`, `/interrupt`, `/ask/:askId`, `/frame` (`server/routes/sessions.ts`: `chatRoutes` for the chats, `turnRoutes` for a turn's messages, stops and answers)
- Browser: `/api/sessions/:id/browser/*` (scroll, click, type, key, navigate, tabs, find, devtools...), `/api/browser/*`, `/api/extensions/*`
- App window: `/api/sessions/:id/preview/*`, `/api/versions`, `/api/versions/restore`
- Mind: `/api/memory*`, `/api/collaboration`, `/api/memory-settings`
- Skills: `/api/skills*`, `/api/skills-check`, `/api/skills-import` (`server/routes/skills.ts`)
- Automation: `/api/flows*` (`server/routes/flows.ts`), `/api/jobs*`, `/api/triggers*`, `/api/automation`, `/api/autonomy*`, `/api/policy/:requestId`, `/api/proactive*`
- Settings: `/api/settings`, `/api/secrets*`, `/api/credentials*`, `/api/providers/:id/*`, `/api/usage*`, `/api/speech*`
- System: `/api/system`, `/api/host`, `/api/storage*`, `/api/notices`, `/api/tools/health`, `/api/custom-tools*`, `/api/relay`, `/relay.py`, `/api/push/*`
- Elsewhere:
  `server/routes/{system,artifacts,mcp,notebooks,memory,keys,settings,health,preview,browser,jobs,triggers,proactive}.ts`
  (memory graph and the small Mind switches; secrets, credentials, provider models, billing and usage; the Settings
  API and speech; tool health, host, storage, custom tools; the app window; the live browser's clicks, tabs,
  devtools, extensions and the app's versions; scheduled jobs; triggers; suggestions, notices and push). What each
  needs from `server.ts` arrives in a typed `deps` object; the shapes `Session`, `PreviewRun`, `Notice` and
  `AutoraEvent` are in `server/session-types.ts`. Still in `startServer`:
  `/browser` state, policy approvals, autonomy, relay and the widget routes;
  `officeRoutes` (`server/officedesk.ts`); `deskRoutes` (`server/pdfdesk.ts`); `spectraRoutes`
  (`server/spectra.ts`); `server/newfile.ts`

## `server/`, by job

| Job | Files |
|---|---|
| The agent loop | `turn/` (`play.ts`, `run.ts`, `rounds.ts`, `askmodel.ts`, `handle.ts`, `watch.ts`, `recall.ts`, `code.ts`, `research.ts`, `constants.ts`, `host.ts`: one turn; the request path above) |
| Model calls | `llm.ts` (one call, any vendor), `modelcall.ts` (what the turn's call asks for and what a failure leads to: `afterFailure`, `thinkingFor`; `turn/askmodel.ts` acts on them), `clibridge.ts` (`bridgeForTurn`: Autora's tools for a subscription CLI, for one call), `router.ts` (Automatic: which provider, Fast or how hard to think), `modelprofile.ts` (per-model fields: effort, temperature, learned refusals), `providers.ts` (vendors, prices), `roles.ts` (which model does which job), `billing.ts`, `vendor-money.ts` |
| The prompt | `prompt.ts`, `guides.ts` (the `*_GUIDE` texts), `tools.ts` `capabilityBriefing`, `server.ts` `systemInstructionFor`, `COLLABORATION` |
| Tool schemas | `specs/{browser,computer,files,memory,person,schedule,skills,studio,terminal,video,voice}.ts` (`pdf_*` and `office_*` live in `specs/files.ts`) |
| Tool execution | `tools.ts` `runTool` (`TOOL_HANDLERS`: a handler per tool name, the larger families' lists in `tools/{code,background,schedule,browser,computer,artifacts,memory}.ts`; `otherTool` for cad_*, custom and MCP tools), `argcheck.ts`, `guard.ts`, `modes.ts`, `toolload.ts` (which families are shown) |
| Context | `context.ts` (compaction, vault, cache carry-over), `history.ts` (`historyFor`, `pastToolCalls`: the log as the model sees it), `datasieve.ts` (images lifted out of a streaming reply), `pages.ts` (page re-reads), `readfile.ts`, `hints.ts` |
| Loop safety | `loopwatch.ts`, `errorbudget.ts`, `budgetstore.ts`, `toolhealth.ts`, `resume.ts`, `verify.ts` (the project check, found or set), `endchecks.ts` (what can send a finished turn back: the to-do list, the asks, the project check, the app window's console) |
| Quick turns | `quick.ts` (`isSmallTalk`: a hello or thanks skips the plan and the thinking; `startTurn` sets `opts.quick`), `fastpath.ts` (a few exact questions, time, date and which model, answered with no model call; fails open, logged) |
| Working notes | `todos.ts`, `ledger.ts`, `requirements.ts` |
| Sub-agent | `subagent.ts` (+ `turn/research.ts` `researchFor`) |
| Memory | `memory.ts` (the graph, word ranking), `recall.ts` (a model picks what bears on the request and the work in progress; words are the fallback), `mindrules.ts`, `site.ts`, `learning.ts` |
| Learn mode (the agent teaches by ringing controls; no agent cursor) | `server/learn.ts`, `server/specs/learn.ts`, `src/lib/learn.ts`, `src/lib/learnTarget.ts`, `components/LearnGuide.tsx`, `components/LearnToggle.tsx`; `docs/LEARN.md` |
| Skills | `skills.ts` (SKILL.md folders, the catalogue in the briefing, drafts and versions), `specs/skills.ts` (the `skill` tool), `routes/skills.ts` |
| Test drive (the agent uses Autora as a person would, judges Panacea's tools against the rubric, reports) | `autoradrive.ts` (the drive, the look and its hints, `RUBRIC`, `writeReport`), `specs/drive.ts` (the `autora_drive` tool; the `drive` set in `toolload.ts`), `pdfrender.ts` `holdBrowserContext`; reports in `docs/test-drives/` |
| Dev mode (Autora edits its own source live in a copy opened in another tab; revert; a pull request on the person's OK) | `devmode.ts` (checkout, the copy, snapshots, shipping, the proxy for `AUTORA_DEV_HOSTS`), `specs/dev.ts` (the `autora_dev` tool; the `dev` set in `toolload.ts`); `docs/DEVMODE.md` |
| Improvements log | `improvements.ts` (`docs/improvements/`: what agents hit that Autora should do better; the `improvements` tool in `specs/memory.ts`) |
| Cost per task | `taskledger.ts` (a record per turn: kind of work, cost of every call it made, how it went; `routes/tasks.ts`; the Usage page's `TaskCosts.tsx`) |
| Browser | `browser.ts` (`LiveBrowser`), `chromium.ts` (launching and sharing Chrome), `pagescripts.ts` (scripts run in the page), `mirror.ts` + `mirror-script.ts` (the live copy: DOM instead of pictures), `human.ts`, `captcha*.ts`, `pagedescribe.ts`, `browsedata.ts`, `extensions.ts`, `cookies.ts`, `signins.ts`, `liveview.ts` |
| App window | `preview.ts`, `pick.ts`, `snapshots.ts` |
| Code | `codediff.ts` (`Workspace`), `codesearch.ts`, `editfile.ts`, `syntaxcheck.ts` (does it still parse), `merge3.ts`, `background.ts` (long jobs) |
| Video | `opencut.ts` (the project store, the window's state, commands to the editor, the `video_*` tools), `specs/video.ts` |
| PDF | `pdf.ts` (3k: every `pdf_*` tool), `pdftext.ts`, `pdfrender.ts`, `compose.ts`, `pdfdesk.ts` (window state), `spectra.ts` + `spectra/{engine,commands}.ts` (the window's editor and its Python engine) |
| Music | `studio.ts` (the song per chat, routes, commands to the window, `runStudioTool`), `specs/studio.ts`, `src/lib/studio/model.ts` (the song and the theory: shared with the page) |
| Panacea | `panacea.ts` (the canvas per chat, the learned library and the profile, routes, `runPanaceaTool`), `specs/panacea.ts`, `src/lib/panacea/` (atoms, the rulebook, surfaces, the canvas, the library, the rules, the profile: shared with the page), `projectbook.ts` (each project folder's notebook); `docs/PANACEA.md` |
| Games | `gamedesk.ts` (the game per chat, routes, previews, files, `runGameTool`), `specs/game.ts`, `game-catalog.json` (GENERATED by `scripts/make-game-catalog.mjs`), `game-starter.json`, `gdevelop-editor/` (GDevelop's editor: overlay + patches) |
| Typefaces | `fonts.ts` (Google Fonts fetched once and kept, for Video and Images) |
| Free sound effects | `sounds.ts` (Openverse and Freesound, for Video's Sounds) |
| Photo | `photodesk.ts` (the picture per chat, routes, the command-line runner, `runPhotoTool`, `servePhoto`), `specs/photo.ts`; the editor is built by `scripts/build-photo.mjs` from `photo/` (pin + Rust overlay) |
| Autora 3D | `caddesk.ts` (the model per chat, routes, `runCadTool`), `specs/cad.ts`, `specs/cadphysics.ts` and `specs/caddesign.ts` (GENERATED tool lists), `autora-3d/` (the modeller's source: a copy, see below; `autora-3d/src/physics/` is Try it, the strength test, joints and materials, for the window and the agent) |
| A piece's History | `piecehistory.ts` (the one route, the words), `commandlog.ts` (what each desk logs); page: `lib/pieceHistory.ts`, `components/HistoryList.tsx` |
| Office | `office.ts` (CLI tools), `officedesk.ts` (window), `officeengine.ts` (the engines behind Slides and Sheets, a view for each page), `officehost.ts` (Electron stand-in engine), `officerender.ts` (headless PDF), `officepages.ts` (phone pictures) |
| Static files | `staticfiles.ts` (compressed, cached `express.static`) |
| Persistence | `store.ts` (sessions, events, vault), `state.ts` (settings, secrets, usage, redactor), `blobs.ts`, `artifacts.ts`, `folders.ts` (the Artifacts page's project folders), `notebooks.ts`, `retention.ts`, `credentials.ts` |
| Automations (flows) | `flows.ts` (runs the blocks, no model), `flowservice.ts` (the list, its clock, webhook secrets, old jobs/triggers made into flows), `routes/flows.ts`; the block language shared with the page: `src/lib/flows/blocks.ts`; the agent's `automation` tool (`specs/schedule.ts`) |
| Code page | `codepage.ts` (projects in the work folder, files kept inside them and out of Autora's data, the site served sandboxed with its picking helper, finding a picked thing in its code, the model's headings, rewrites and answers), `routes/code.ts`; the code-to-English readers are the browser's: `src/lib/code/` (docs/CODE.md) |
| Scheduling | `scheduler.ts`, `triggers.ts`, `automation.ts`, `autonomy.ts`, `proactive.ts`, `quiet.ts`, `noticer.ts`, `suggest.ts` |
| Collaboration | `presence.ts`, `companion.ts` |
| Agents and Threads | `agents.ts` (the roster and the org map), `threads.ts` (the forum), `routes/organization.ts`; `runAgentTask` in `server.ts`; tools `agents` and `thread` (`specs/files.ts`) |
| MCP | `mcp.ts`, `mcpcatalog.ts`, `mcpoffer.ts`, `mcpscript.ts`, `mcplaunch.ts`, `customtools.ts` |
| Voice | `speech.ts` (TTS), `dictation.ts` (STT), `talkvoice.ts` + `voiceline.ts` (what a spoken turn says, and the written answer folded under it) |
| Network/security | `crosssite.ts`, `tls.ts`, `hosts.ts`, `push.ts`, `webpush.ts` |
| Desktop relay | `desktop.ts` |
| Misc | `logs.ts`, `logstore.ts` (the log on disk, by version), `scrub.ts` (secrets by their shape), `trace.ts`, `replay.ts`, `inventory.ts`, `host.ts`, `thumbs.ts` (what a file's card in Artifacts shows: its first page, words or cells), `keeplook.ts` (linked content written again in the look the person gave it), `cellformat.ts` (a cell's value as its sheet writes it, for linked tables, the canvas and the cards), `widgets.ts`, `attach.ts`, `fileref.ts`, `newfile.ts`, `loadfile.ts`, `piecefile.ts` (a piece's name and its own file in Artifacts), `ephemeral.ts` |

## `src/` (client)

| Job | Files |
|---|---|
| Shell | `App.tsx` (session, stream, panes, composer, routing between pages), `main.tsx`; App's own hooks: `lib/useSideWindow.ts` (which window beside the chat is shown, Follow and the person's pick; the rule itself in `lib/sideWindow.ts`), `lib/useComposerMenus.ts`, `lib/usePresenceMoments.ts`, `lib/eventBatch.ts` |
| Event log -> UI | `lib/stream.ts`, `lib/derive.ts`, `lib/share.ts`, `lib/steps.ts`, `lib/types.ts` |
| Thread | `components/Thread.tsx` (`TurnBucket`, `CellView`, `Reply`), cells: `ToolCell`, `TerminalCell`, `FileCell`, `ImageCell`, `AskCell`, `PermissionCell`, `TodoCell`, `MemoryCell`, `LearnedCell`, `RemarkCell`, `WidgetCell`, `ScreencastCell`, `Markdown` |
| Phone stage | `lib/stage.ts`, `components/Stage.tsx`, `ImmersiveChat.tsx`, `lib/fullscreen.ts`, `lib/cursorPos.ts` |
| Unified workspace | `components/PanaceaWorkspace.tsx`, `lib/workspace.ts` (modes and contextual guidance), `components/ToolsSheet.tsx` (capability chooser); shared by desktop and phone Stage. Engine components below are integrated surfaces, not standalone applications. `lib/workspaceThread.ts` keeps collapsible command cards in chat rather than the Activity surface. |
| Windows | Video: `OpenCutWindow`, `lib/opencut.ts`. Games: `GameWindow`, `lib/gamedesk.ts`. 3D: `CadWindow`, `lib/caddesk.ts`. Photo: `PhotoWindow`, `lib/photodesk.ts`, `lib/photoMenu.ts` and `lib/photoTools.ts` (its menu). Music: `StudioWindow` + `studio/{Arrangement,PianoRoll,Mixer,useSong}`, `lib/studio.ts`, `lib/studio/{model,engine}.ts`. Panacea: `PanaceaWindow` + `panacea/{Board,PanelCard,Atoms,Surfaces,Chart,Summon,History,Bespoke,useCanvas,hand,imagegl}`, `lib/panacea.ts`. Browser: `ScreencastCell`, `MirrorView` (the live copy), `lib/liveFrame.ts`, `lib/liveMirror.ts`, `lib/mirrorDom.ts`, `lib/pageInput.ts`. App: `AppPreview`, `AppInspector`, `AppReview`, `AppVersions`, `DevtoolsPanel`, `lib/preview.ts`, `lib/appApi.ts`. PDF: `SpectraWindow`, `lib/spectra.ts`, `lib/pdfdesk.ts`. Office: `OfficeWindow`, `OfficePages`, `lib/officedesk.ts`, `lib/officeSelection.ts` |
| Pages (menu) | `components/Rail.tsx`; lazy: `components/pages/*` (Organization and Threads: `OrganizationPage`, `ThreadsPage`, `lib/organization.ts`; Automations: `AutomationsPage`, the flow editor in `components/flows/`, `lib/flows/{blocks,edit,api,activity}.ts`; Code: `CodePage`, its panes in `components/code/`, `lib/code/`) ; eager: `Settings.tsx`, `Sessions.tsx` |
| Settings cards | `Settings.tsx`, `SecretStore`, `Credentials`, `RelaySetup` (its status hook, which the header uses too, is `lib/relay.ts`), `AddressesCard`, `VoiceCard`, `NotifyCard`, `QuietCard`, `CaptchaCard`, `AutomationCard`, `CollabSettings`, `TimeZoneCard`, `ModelPicker`, `SetupCard` |
| Composer | `DictateButton`, `AttachButton`, `SlashMenu` + `lib/commands.ts`, `ModeSelect`, `PermissionsPill`, `SpendBar`/`SpendPeek` + `lib/spend.ts`, `LiveChat` + `lib/voice.ts` (its speech line, `lib/speechline.ts`), `lib/streamDictation.ts`, `lib/liveview.ts` |
| Shared hooks | `components/SaveButton.tsx` (`keptAs` and `settle`, what every piece's Save shares), `lib/poll.ts` (`every`, `usePoll`: polling that pauses while the tab is hidden), `lib/sure.ts` + `components/SureHost.tsx` (the "are you sure?" dialog; never `confirm()`), `lib/ago.ts`, `lib/systemTabs.ts` |
| Tool rail | `components/ToolRail.tsx` (bar, All tools grid, tray), `lib/toolrail.ts` (tool list type, verb colours, pins); `docs/TOOL-RAIL.md` is the spec |
| Look | `styles.css` (an index of `styles/*.css` in cascade order; a lazy page's own part, such as `22-code-page.css`, is imported by the page: `tests/stylesheet.ts` `PAGE_PARTS`), `fonts.css`, `lib/theme.ts`, `lib/mark.ts` + `AutoraMark.tsx`, `Icons.tsx` |

`styles/*.css` are ordered roughly by feature (the file names say which); search for the component's root
class (`.pdf-window`, `.app-window`, `.composer`, `.rail`, `.turn`, `.cell`...).

## Other places

| Path | What |
|---|---|
| `office/` | GenOffice build glue: `PIN.json`, `shim/` (page side), `host/` (Electron stand-in), `vite/` |
| `gdevelop/PIN.json`, `scripts/{gdevelop-checkout,prepare-gdevelop-editor,build-gdevelop-editor,make-game-catalog}.mjs`, `gdevelop-editor/` | GDevelop's editor (the game window): pin, fetch + overlay + patches, build, the engine's catalog for the agent |
| `opencut/PIN.json`, `scripts/{opencut-checkout,prepare-opencut-editor,typecheck-opencut-editor}.mjs`, `opencut-editor/` | OpenCut's editor (the video window): pin, fetch + overlay, Autora's shims and bridge |
| `photo/PIN.json`, `photo/overlay/autora.rs`, `scripts/build-photo.mjs` | PhotoCraft (the photo window): pin, the Rust overlay that wires its web build to the window, build of the editor (wasm) and the command line |
| `spectra/PIN.json`, `scripts/build-spectra.mjs` | Spectra's Python engine, fetched and built |
| `scripts/` | `build-office.mjs`, `build-spectra.mjs`, `replay.ts`, `spectra-look.ts` |
| `tests/` | one `*.test.ts` per area; `npm test -- <name>` filters, `-- -j 4` runs four at once, `-- --shard 2/4` runs one slice of four (CI runs the four on separate machines, the fourth the photo files; `tests/run.ts`); `ui-*` and `e2e-*` drive Chromium |
| `.github/` | `workflows/check.yml` (lint/build/test), image + release workflows, `scripts/check_release.py`, `scripts/offer_release.py` |
| `blofstedt-autora/` | Autora's only Umbrel store entry: manifest, compose file, icon; legacy folder and install IDs kept for compatibility (README's Umbrel section) |
| `docs/` | `ARCHITECTURE.md` (why), `archive/HARNESS_AUDIT.md`, `BACKLOG.md`, `GEMINI.md`, `REVIEW.md` (the October 2026 review), this file |

## Recipes

- **New tool**: schema in `server/specs/<group>.ts`, a handler in its family's list (`server/tools/<family>.ts`) or in `TOOL_HANDLERS` (`server/tools.ts`), if specialist add to a family in `server/toolload.ts`, a test in `tests/`.
- **New route**: in a `server/routes/*.ts` module (what it needs from server.ts goes in a typed `deps` object, as
  `settingsRoutes` does), or inside `startServer` for the browser/preview/session routes that are still there; side
  effects never on `GET`.
- **Something that polls**: `every()` / `usePoll()` from `lib/poll.ts`, never a bare `setInterval`.
- **Something a page reads**: `readJson()` from `lib/poll.ts`, which throws when the server refuses (`tests/reads.test.ts` refuses the bare
  form); a page's own list through `useRead()`, with `<Unread what="…">` while nothing has come: never "none yet" for what is not known.
- **Words for Autora from outside the message box**: `sendWords()` (`lib/sendWords.ts`); what does not arrive comes back to the box.
- **Asking before a delete**: `await sure("...")`, never `confirm()`.
- **New event kind**: emit via `emitEvent`; fold it in `derive()`; render in `CellView` (`Thread.tsx`).
- **New per-session state on the server**: a map in `server.ts` *and* a line in `forgetSession`.
- **New setting**: `server/state.ts` (type, default, `PATCH /api/settings`), UI in `Settings.tsx`.
