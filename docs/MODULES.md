# Modules, in detail

The long form of `docs/MAP.md`: what each piece of the server and client does and
why, with the decisions and traps that came with it. Read the part for the area
you are changing, not the whole file. (Moved out of `CLAUDE.md`, which is read
in full every session.)

Start from `docs/MAP.md` (the repo by job, the request path, `server.ts` by
region, recipes for common changes); `docs/REVIEW.md` lists known
inefficiencies by id. Search with `--glob '!spectra-editor/**'`: once built,
Spectra's fetched renderer is most of what is on disk.

Two rules that hold across the code (docs/REVIEW-2026-12.md R12, R15, R19):

- **Blocking calls.** Anything that walks a folder, reads a file the person owns or runs a child process inside a
  request or a turn is async (`codepage.ts`, `syntaxcheck.ts` and the event log's meta write are the worked
  examples). Small JSON state under the data directory, read once and cached, may stay sync. Writing it goes through
  `writeAtomic` in `server/fsx.ts` (a random temp name, mode 0600), never a hand-rolled temp-and-rename:
  `tests/atomicwrites.test.ts` fails on a new one outside its short list of files that need their own.
- **A window's stylesheet.** `src/styles.css` loads every rule up front. When a lazily loaded page's CSS is
  self-contained, import it from that page instead, so Vite puts it in the page's own chunk (the Code page's,
  `styles/22-code-page.css`, is the worked example). The browser puts such a part after the whole index, so list it in
  `tests/stylesheet.ts` `PAGE_PARTS` with its class scope and the part it followed: `tests/stylesplit.test.ts` then
  fails if a rule in it reaches past the page, or if anything after its old place, or loaded on demand, styles its
  classes. Take parts from the end of the index (a later part's plain `.btn` or `input` rule would otherwise flip), and
  do it when you touch a page, not as a sweep. The windows beside the chat are not lazy, so their CSS stays put.

- `server.ts`: the Express app, every `/api/*` route, the `/ws/:session`
  event stream and the agent turn loop.
- `server/`: the pieces it uses. `tools.ts` (the agent's tools), `llm.ts` and
  `providers.ts` (model calls), `chromium.ts` (finds, launches and shares the one Chrome: profile, GPU and WebGL flags,
  user agent, cookies kept across restarts), `pagescripts.ts` (the scripts sent into a page: pointer, finder, scan,
  stealth), `browser.ts` (`LiveBrowser`, Playwright; the session's browser has tabs --
  `tabPages`, `newTab/switchTab/closeTab`, a link to a new tab opens and shows one, the
  sign-in popup returns to its opener when it closes -- and an adaptive stream: `TIERS`
  step down when `hooks.backlog` says a viewer is behind, the rate rises while
  `touched()`, and one sharp screenshot follows when the page has been still), `desktop.ts` (the
  relay), `store.ts` / `state.ts` (what is kept on disk under `AUTORA_HOME`),
  `LiveBrowser.devtools()` (every console line and request of every tab, 400 kept; the menu's
  Developer tools panel polls `GET /browser/devtools`, the agent has `browser_devtools`),
  `snapshots.ts` (version history of the project an app is made from, `projectOf`, or else of the working folder; never of Autora's own folder, and not of one with more than 5,000 files: a git directory of its own under the state
  dir with the project as work tree, so the project's `.git` is never touched; a version is saved
  at the end of a turn that wrote code (`codeTouched` in `server.ts`), `restore` saves the present
  first and uses `read-tree --reset -u`; its list and going back are the shared History, `keepsHistory("app")` in `routes/browser.ts`; the app
  window's Templates and Console panels are `AppTemplates.tsx` and `DevtoolsPanel.tsx`),
  `extensions.ts` (Chrome extensions, unpacked under `AUTORA_HOME/extensions/<name>/pkg`; `launchArgs()`
  adds `--load-extension` and `--headless=new` when any is enabled, `chromium.ts` then drops Playwright's
  `--disable-extensions`; the id is Chrome's, from the folder's path; the popup opens as a tab),
  `browsedata.ts` (the browser's history, bookmarks and downloads, one list for the install in
  `browser-data.json`; a download becomes an artifact via `hooks.onDownload`; `LiveBrowser.find`
  walks text nodes itself because headless `window.find` finds nothing), `credentials.ts`, `mcp.ts` (plus `mcpcatalog.ts`, `mcpoffer.ts` and
  `mcpscript.ts`: the servers the agent offers, sets up or writes itself),
  `preview.ts` and `pick.ts` (the app window: a second browser per session
  showing what the agent is building, the static server and dev-server
  address finding, and the page-side script that reads what a person
  selected; comments are kept in `server.ts` until sent as one review),
  `pdf.ts` and `pdfrender.ts` (the PDF tools: pdf-lib -- the `@cantoo` fork,
  for encrypted files -- changes the file; pdf.js in a headless Chromium reads
  text and draws pages. Positions are top-left points of the page as shown;
  every result is a new artifact, and dropped or redacted content is removed
  from the bytes, not covered), `pdftext.ts` (`pdf_replace_text`: reads a page's content stream and the fonts
  it names, finds the words, and rewrites their bytes in place where the font
  holds the letters -- a cut-down font is trusted only with letters the file
  shows it drawing -- or removes the old glyphs and returns where to draw the new
  ones. Edits run one at a time on the stream as the last left it, matches last
  first; the page stays vector, nothing is rasterised. The agent works on the file at speed and the window shows the result;
  the way to see how a tool is used is Learn mode, docs/LEARN.md), `pdfdesk.ts` (the PDF window: the file the
  agent works on, open beside the chat in Spectra-PDF's editor (`spectra.ts`, `spectra/`, `spectra-editor/`). What `pdf_edit`
  places becomes the editor's own movable objects, each keeping the item it
  came from so the file shows exactly what was drawn until the person changes
  it; the file is the base pages with every object flattened on, rewritten
  on every change; the person's changes are told to the agent once),
  `officedesk.ts` + `src/components/OfficeWindow.tsx` (the Office window -- Autora Pages (.docx), Sheets (.xlsx) and Slides (.pptx), each its own switch on the Tools page,
  `pages`/`sheets`/`slides` in `ToolSettings`, an old `office` in a settings file turns all three; the PDF window is "Autora PDF". One window per app: a Pages, a Sheets and a Slides
  document can be open beside the conversation at once, each with its own document, versions and engine (`deskAt` in
  `officeRoutes`, keyed by a `DeskKey` -- session and kind together -- so a call cannot reach the wrong app's
  document), each with a tab on the desktop (`App.tsx`: `OFFICE_PANES`, every open window kept mounted and only the
  chosen one shown, the strip run to the top of the screen) named for the app rather than the file. `office_edit` changes the file and `showInWindow`
  puts it in; there is no cursor and no in-between-files replay. Briefing text: `OFFICE_GUIDE`/`WINDOWS_GUIDE` in `guides.ts`. The
  document the agent works on, open beside the chat in
  GenOffice's own editor for it, built by `scripts/build-office.mjs` into
  `dist/office/web/{docs,slides,sheets}` and served at `/office-app` with a sandbox
  CSP. The editor runs in an origin-less frame, so it cannot fetch anything:
  `OfficeWindow` answers its `autora:office` requests (fonts, the document, saves,
  Export PDF -> the PDF window, presence) and passes on the agent's edits;
  `office/shim` is the Electron stand-in, it hides the editor's own AI panel and
  turns its AI group into an "Autora" button that focuses the chat box, and uses
  the editor's dark theme. **Word** keeps the document in the page: the page sends
  the bytes on every save and the agent's edit is pushed in. **PowerPoint and Excel**
  keep it in an engine (`officehost.ts`, one child process per window, started on the
  first ipc): the frame's ipc goes `POST /api/officedesk/:session/ipc?rev=N`, `rev`
  being the window's `loadRev` so a replaced page cannot reach the new one; the
  engine saves to `<session>.work.<ext>`, which is polled every 800 ms
  (`checkEngineFile`) and becomes the document (`personSaved`); the agent's edit is
  written there and handed to the open editor where it stands (`reloadLive`: a deck is read
  again and the page told `slides:deck-changed`, which keeps the slide it was on; a
  workbook is queued again and nudged to open it, on the sheet, cell and scroll it was on: `viewNow`,
  `office/patches/0025-sheets-autora-stay-in-place.patch`), and only if that fails is the frame
  remounted (its key follows `loadRev`). Going back in History and a live link's update go the same way. `settle()` runs before every Office tool so the person's last edit has
  reached the file. The person's changes are told to the agent once in words made by
  comparing text (`describeChange` for paragraphs and, with `"deck"`, slide text, told by its slide; `describeCells` for
  cells). The same words are its **History** (S-G7), one list for every piece: each desk keeps its own log
  (`commandlog.ts`) and hands it, with its way back, to `server/piecehistory.ts` (`keepsHistory`), which has the one address
  (`GET`/`POST /api/history/:session/:piece?slot=`) and puts a command into words for a person (`plainly`: a command's own `plain`,
  else its summary without the agent's asides). `src/lib/pieceHistory.ts` `showHistory` opens it from a File menu and
  `components/HistoryList.tsx` (mounted once in `App.tsx`) draws it. A new kind with a log registers there and gives `fileGroup` a
  `history`; a game keeps no log and has none. Trap: a desk without a page at work on it (Video) must say when a change came to rest
  (`autora:opencut:changed` to `POST /api/opencut/changed`), or the list is behind. One surface, `"office"`, for presence and Take control (`touched`, held), as
  for the PDF. **On a phone** the window is not the editor but `components/OfficePages.tsx`:
  pictures of the pages (`officepages.ts`: the editor's PDF, drawn by pdf.js, kept per
  session by a hash of the file's bytes -- the last two -- with each run of text and
  where it sits; `POST /api/officedesk/:session/pages` until `ready`, the previous
  pictures shown dimmed meanwhile). Tapping words points at them (`lib/officeSelection.ts`):
  a chip beside the message box, and `send` in `App.tsx` puts "(Pointing at ... on slide 2
  of pitch.pptx.)" in front of what they type, which is how a phone edits; "Full editor"
  is one button away. `renderToPdf` also keeps the last six PDFs by hash, so the agent
  and the phone share one layout. A tap names what it landed on: a deck's element by the
  id `office_edit` takes (`slideElements` in `office.ts` reads their boxes; shapes and
  pictures with no words are pointed at by their box), a workbook's cell when the value
  is in only one; `locatorFor` in `officedesk.ts`), `officerender.ts` (the same editors headless, for `office_look`
  pictures and `office_pdf`; PDFs always go to Autora's own PDF window),
  `notebooks.ts` (artifacts grouped by purpose with notes between them,
  stored as `notebooks.json`; retention keeps whatever a notebook holds or
  cites), `folders.ts` (the Artifacts page's folders, one per project, in
  `artifacts/folders.json`: a chat's files are in its own folder with nothing written; when a tool call names
  another chat's file by id (`joinProjects` in `tools.ts`, also for a message's attachments) `joinWork` makes one
  folder, named after the first chat, for both chats; a chat already in a folder stays; an upload a chat works on
  becomes that chat's (`claimArtifact`); the agent's same-name rewrite in `saveArtifact` is per folder (`placeKey`),
  so two projects keep two report.pdf; the person moves files and chats and renames or removes folders,
  `/api/folders*` in `routes/artifacts.ts`), every window's Save (in each piece's menu, with `keptAs` from `SaveButton.tsx`; Photo, 3D,
  Games and Music `POST /api/<window>/:session/keep` write the piece's own file in Artifacts (`savePiece` in `piecefile.ts`: called what
  the person renamed the piece to, else after the chat; the next Save writes it again, and it never writes over another piece's file);
  New for those four is `open?new=1`, which keeps the work there in Artifacts first (`keepBefore`, a picture with its layers as
  `.pcraft`) and then starts blank (`startOver`); `POST /api/pieces/:session/name` is Rename, kept on the server (`lib/pieceName.ts`); Pages/Sheets/Slides send the editor its own Ctrl+S, then `/api/officedesk/:session/keep`
  writes the artifact now and keeps a "Saved by you" version; PDF presses Spectra's Save (`autora:spectra:save` in
  `spectra-editor/src/autora/host.ts`); Video runs the editor's `save` command; none of them starts a turn), `agents.ts` (the Organization page's roster: each agent's task, when to call it,
  who it reports to and which agents follow it, stored as `agents.json`; the lead,
  `agent_autora`, is always there; `orgBriefing` is what the lead is told, `agentBrief` what
  a started agent is told), `threads.ts` (Threads, the agents' forum: posts, nested
  comments and up/downvotes (`scoreOf`; the other way swaps a vote), the `hot` order, `tag`/`q`/`saved` filters,
  `pinnedFirst` for what people and agents browse (the forum's own reads leave it off), the person's marks
  `pinned`/`locked`/`saved` (`setMarks`; a locked post refuses `addComment`) and `editWords` (own words only, marked
  `edited`), stored as `threads.json`), `routes/organization.ts` (both pages'
  routes; the person posts as `user`), `threadgif.ts` (agents may add a GIF to a Threads post or comment: they ask
  for one by a few words, `findGif` looks it up on GIPHY or Tenor with a key from Settings -> secrets -- no key, no
  GIFs, and agents are not told of them -- and only an https address on those services' own hosts is kept,
  `cleanGifUrl`; never one more than every other thing an agent says), `agentcharacter.ts` (shown and edited in
  Mind, `AgentProfile.tsx`, one agent at a time -- not on the Organization page; who an agent is: a human first name
  plus a job title as role, a `personality` and `traits` -- warmth, candor, rigor, curiosity, humor, initiative,
  teamwork, 0..100 -- drawn from its expertise by `draftCharacter` unless the hirer or the person set them;
  `characterLine` puts them and its closest `bonds` in `agentBrief` and the Threads prompts; they evolve:
  `recordCollab` (agents.ts) raises both agents' bond and teamwork, with diminishing returns, when a handoff (`go`,
  weight 6) or a Threads reply (weight 2) goes well, and lowers them a little when it does not; `recordWork` counts
  tasks; the lead keeps none; a bond also scales `urgeOf`), the person's reply is owed an answer (`threadReact` in
  `server.ts`, from `onThreadReply` in `threads.ts`; pure parts at the end of `threadlife.ts`): whoever the person's
  comment answers -- the author of the comment it replies to, or of the post -- always replies, ignoring mood and
  sleep and the hourly ceiling; an agent's comment is not owed one: the agent it answers is asked like a reviewer
  (`reviewPrompt(..., addressed)`), with silence and a rating as good answers; every forum answer may carry `votes`
  (`{"th_/cm_id": "up"|"down"}`, `applyVotes`: never its own, never twice), the agents read scores in the thread,
  and `ratingsOf` puts each agent's own best- and worst-rated recent words in its forum prompt, which is how they
  learn what is worth posting; a post opening with `@names` (`handedTo`, e.g. a `threadshare` post) is a handoff and
  `allowed` refuses other agents' comments on it unless answering one that names them; then each other agent that
  has taken part or is named reads what changed and decides, in turn, `none` being a fine answer (`reviewPrompt`, at
  most `MAX_REVIEWERS`, skipped when nothing is new to it); an agent answering another agent is paced: a varying
  delay (`reactDelayMs`) and a chance that falls with the run (`replyChance`), both scaled by the chattiness setting
  (`PACE`, from `threadsMood`), while the person is always answered; the `threadsUnprompted` switch (Settings,
  Working together) off stops the forum starting anything (own posts) and lets only the one answered or the agents
  named in a comment reply (`reviewersOf(..., namedOnly)`); agents answering each other stop after `MAX_AGENT_RUN`
  (4) comments in a row until the person speaks, enforced in `allowed` so the forum's own step and the `thread` tool
  hit it too; a templated status comment passes `react: false`; off with `threadsAlive`,
  `GET /api/threads/unread?since=` counts what agents said since then, for the N-new tag on Threads in the menu
  (`lib/threadsUnread.ts`, the last-looked time is per browser); a called agent's chime in the chat carries its own
  report (`agent.back` has `reply`), `threadshare.ts` (telling a colleague: when real work ends -- the chat's to-do
  list is finished, or the chat has been idle `SHARE_IDLE_MS` after at least `SHARE_MIN_CALLS` tool calls --
  `shareCheck` in `server.ts` makes ONE small model call asking whether a named colleague would act differently for
  something found; the answer is JSON and a share is only valid if it names a real colleague; it is posted as the
  lead with `@names` in front, and put in each named colleague's own mind (`remember`, kind tip), which is recalled
  when relevant -- nobody is woken; `ShareGate` allows 12 checks a day, 10 minutes apart; nothing is asked on a
  timer, and a chat that is incognito, automated, or doing handed-down work is skipped; Quiet mood and
  `threadsUnprompted` off: the latter also stops this; there is no news feature -- agents check changeable facts
  against official sources as part of their normal work, `MEMORY_GUIDE`), `threadlife.ts` (Threads alive: each
  agent's local `urgeOf` -- no model call until it passes
  `URGE_AT` -- what it is asked, how its answer is read and vetted (`vetLinks` drops links it was not given),
  the 30/hour, 200/day `LifeGate`; after `QUIET_MS` (40 min) of silence one agent is asked to start a thread; an
  agent may keep up to `MAX_WONDERS` "Wondering: ..." notes, which show in its forum prompt; the model call and a
  one-minute timer are `threadLifeStep` in
  `server.ts`, switched by `threadsAlive`; the agent's own `again` is its sleep), `agentmind.ts` (each agent other than Autora has a `MemoryGraph` of its own,
  `agentmind-<id>.json`: the same engine as the main Mind, kept apart; `mindForId` in `server.ts` makes a chat
  that is an agent at work recall from and write to it instead of the main Mind. Autora, the base agent, keeps
  the main Mind. `teach`/`clusters` split the main Mind up: the `agents` tool's `domains`, `teach` and a hire's
  `knowledge` move a subject's memories into a specialist, never preferences. It follows a merge, goes with a
  removal, and is listed and correctable on the agent's card via `/api/agents/:id/mind`). Each agent has a `look` (corners, hue)
  drawn at random and never repeated (`pickLook`); the client draws it with `AutoraMark look=`
  (`lib/agentlook.ts`; `lib/mark.ts` takes `sides`). The `agents` tool (`list`, `run`, and the
  lead's `hire`, `edit`, `merge`, `remove`, `move`) starts an agent in
  a chat of its own through `runAgentTask` in `server.ts`, which waits for the report (saying what the agent is doing into the calling chat as it works:
  `agent.progress`, read from the agent's own log by `readActivity`, shown on its `ChimeCell`) and
  then runs the agent's `next` list in order; it stops at a depth of three and never starts
  an agent twice in one chain (`agentRuns` is per chat, cleared in `forgetSession`). The
  `thread` tool posts as the agent whose chat it is (or `as` another). Both belong to the
  `organization` family in `toolload.ts`. `guard.ts` (what stops and asks before a risky call), `crosssite.ts` (refuses requests and websockets
  started by other websites), `peers.ts` (the same connection gate on HTTP and
  HTTPS, including upgrades: configured names fail closed until resolved,
  loopback remains allowed; direct authenticated tunnel connectors must be
  explicitly trusted), `tls.ts` (the optional https listener and the
  certificates it issues), `logs.ts` (the log: the newest
  5000 lines in memory for the Logs page, every line on disk, and the download), `logstore.ts` (the saved log: one file of JSON
  lines for each version of Autora in `$AUTORA_HOME/logs`, 20 MB each and 100 MB in all, the oldest version cleared first;
  incognito chats never written, a deleted chat's lines taken out), `scrub.ts` (blanks what has the shape of a secret).
  A window Autora has just changed glows for a moment (`src/lib/touched.ts`, off the `*.command` events as they arrive).
- How it learns and runs on its own:
  - `memory.ts`: the memory graph (ranked recall, merging near-copies,
    provisional to confirmed).
  - `learning.ts`: looking back at a finished turn and deciding what to keep.
  - `scheduler.ts`: cron jobs and watchers. A job is one of two kinds: a **script** (`command`: a shell command the clock runs
    itself via `runScript`, no model, no chat, so free; a failure is notified, a success is only in the run list) or a task that
    **wakes a model** (`prompt`, with or without a `watch`). An agent may only make and change scripts (the `schedule` tool in
    `tools.ts`; `jobs` in the agent's `ToolContext` in `server.ts` forces prompt "" and no watcher): tokens spent on a timer
    nobody asked for are the thing this prevents. A task that wakes a model is the person's (an automation's "Ask the agent" block),
    and an agent may only pause one. `makesTimerOrWake` in `guard.ts` also stops the terminal tools making a timer of their own
    (`crontab`, `at`, `systemd-run`) and a scheduled script from calling Autora's own API or a model's; it reads the command's
    text, so it is a check on mistakes and the easy way round, not a lock.
  - `loadfile.ts`: Load, the other half of Save. `POST /api/sessions/:session/load {app, artifact}` puts a saved file in an app's
    window (PDF and Pages/Sheets/Slides through their desk hooks; Photo and Video through the agent's own tools; Music, 3D and
    Games through `loadSong`, `loadModel` and `loadGame`). What each app takes is `src/lib/loadable.ts`, shared with the picker
    (`LoadButton`, in every window's bar beside Save). 3D's Save now also keeps `<name>.model.json` for Load to take back.
    Panacea's raw `/api/panacea/:session/import?name=...` and saved Load share `loadPanaceaFile` for engine/project routes;
    `src/lib/panacea/file-formats.ts` is the browser-safe authority (the server module re-exports it). Native photo/table/text
    uploads keep their surface replies; engine replies are `{kind:"engine", engine, artifact, name}` and create no native
    surface. XLSX defaults to the full Sheets engine, preserving workbook structure and formulas; an unavailable/off engine
    is an explicit refusal, never a flattened-table fallback. Raw query `native=true` or saved body `native:true` deliberately
    opts into a flat native table. Do not combine `native` and `engine` options. CSV/TSV remain native by default.
    Generic JSON must validate as a GDevelop project.
    Replacing existing engine work or a saved canvas returns `409 replaceRequired`; only a confirmed retry with `replace:true`
    (raw query `replace=true`) replaces it. Settled Office bytes and the displaced canvas are preserved in Artifacts.
    Off/unavailable engines and incognito chats are refused; no person load calls a model. Test: `workspace-files.test.ts`.
    The composer's Artifacts button (beside the notebook) is the same picker (`LibraryPicker` with a Folders tab): a picked
    folder goes as `folders` in the message and `folderFiles` in `attach.ts` turns it into its files (20 at most, newest first).
    A `/` at the start of a word in the box (`lib/filerefs.ts`, shown in `SlashMenu.tsx` under any slash commands) offers
    saved files by name, newest first; a pick is added to `attached` like a picked file and its name replaces the `/word`.
    Only Enter, Tab or a click picks a file: Send and Ctrl/Cmd+Enter send the text as typed. A second `/` (a path) or a
    slash inside a word ends the match. Test: `filerefs.test.ts`, `ui-flows.test.ts`.
  - `customtools.ts`: scripts the agent saved as its own tools.
  - `toolhealth.ts`: recent failures per tool, told to the agent.
  - `loopwatch.ts` (the same call repeating) and `errorbudget.ts` (the same
    error across *different* attempts; kept per chat by `budgetstore.ts`, eased
    by a success, forgotten after hours): notes in the result the model reads,
    then a stop that is told to the next turn (`resume.ts`).
    `loopwatch.gate` refuses (in a line, tool list unchanged, so the provider's
    cache holds) an exact call repeated after its warning; rounds that change
    nothing earn a `[Stall]` note; an error-budget stop is kept as a provisional
    "dead end" memory. `server/replay.ts` + `npm run replay -- events.json
    [warnAt=3 ...]` replays a recorded chat against these rules, to compare
    settings on the same chat. `context.supersedeReads` stubs old reads in one
    batch (a mid-history edit breaks the provider's cache, so never one by one).
  - `requirements.ts` (`requirements` tool, `requirements.update` in the log):
    what the person asked for, verbatim, with a status. A message that lists its
    asks is split into items; one sent while work is open is kept whole
    (`noteAsks` in `server.ts`); the agent merges, edits, drops. Told every turn
    from the log (so compaction cannot paraphrase it), and `finishAudit` sends
    the agent back once per turn if an ask is neither done nor dropped.
    A message typed while a turn runs is an *amendment* (`turn.amend`), not an
    interrupt: queued in `amendments`, told to the turn at its next round
    boundary (end of the last tool result) or when it is about to finish, and
    answered by a fresh turn if it lands after the last look. Only
    `{mode: "interrupt"}` (Alt/Ctrl/Cmd+Enter), files, voice and `/commands`
    stop the turn first. The project check also runs when a to-do or ask is
    marked done mid-turn (`itemCheckNote`, capped per turn).
    `todo` takes `done`/`start` positions to tick items off without the whole
    list again (`patchTodos`). A round of nothing but bookkeeping (`BOOKKEEPING`
    in `server/turn/constants.ts`: todo, requirements, ledger, set_mode) is told once a turn to
    ride along with the next real call instead.
  - `office.ts` (`office_guide|read|edit|check|create|convert`, family `office` in
    `toolload.ts`): Word, Excel and PowerPoint files, read and edited without a
    window by running GenOffice's command line (Apache-2.0, github.com/genspark-ai/genoffice)
    as a child process. Nothing of it is copied into this repo:
    `scripts/build-office.mjs` fetches the commit in `office/PIN.json`, bundles its
    CLI and builds its Rust spreadsheet engine into `dist/office/` in GenOffice's
    own "packaged" layout (`cli/`, `wasm/`, `native/`; `office/NOTICE.md`). The pin
    never follows upstream (it is Autora's fork; change it with `office/patches/*.patch`). `npm run build:office` runs it; the Dockerfile builds
    the engine in its own stage with `cargo zigbuild` for musl amd64+arm64 (it has a
    C dependency, so plain `rust-lld` cross-linking does not work) and the CLI in
    the builder; CI runs it before the tests. Without the build the tools are not
    offered (`officeDir()`), without the engine only the Excel ones say so, and
    `tests/office.test.ts` / `e2e-office.test.ts` skip. Results are artifacts like the
    PDF tools' (an edit works on a copy; the agent's own file is updated in place);
    after an Excel edit `refreshFormulas` rewrites every formula so stored results
    of dependents are current (the engine only sets fullCalcOnLoad). **Pictures and
    PDF come from the editors themselves**: laying a page out is GenOffice's *editor's*
    job, not the engines'. Each editor is built (`office/vite/editor.mjs`, run with the
    checkout's own Vite by `build-office.mjs`) as one page for a sandboxed frame --
    `dist/office/web/{docs,slides,sheets}/index.html`: script, styles and worker
    inline, fonts listed in a manifest and supplied by the host, PDF import stubbed
    (the PDF editor does that) -- with `office/shim/` standing in for Electron
    (`common.js` is the host bridge: `postMessage` in a frame, to and from Autora's origin only, `window.__autoraHost`
    in headless Chromium; `docs.js` answers Word's `window.desktop` itself).
    **PowerPoint and Excel keep their document in Electron's main process**, so that
    code runs too, as a child process (`server/officehost.ts`, built per app into
    `dist/office/host/<app>.cjs` by `office/host/build.mjs`): GenOffice's real
    `slides-main` / `sheets-main` bundled over `office/host/electron-main.cjs`, a
    stand-in for the `electron` module (ipcMain registry, web contents whose
    `send` is a push to the parent, a `BrowserWindow` that is a page in the server's
    Chromium via rpc -- how it prints, nativeImage sizes read from the file header;
    menus, dialogs and the dock do nothing). The page side is the app's *real*
    preload, bundled by `office/host/preload.mjs` over `office/shim/electron-renderer.js`
    (ipcRenderer -> the host's `ipc`, JSON with tagged buffers: `common.js` `enc/dec`,
    `wire` in `officehost.ts`), so every one of the 160-odd channels works without
    being listed; `slides.js` / `sheets.js` only override where Autora is the host
    (theme, which file is open, Export PDF). `autora:<name>` invokes are Autora's
    own requests to the app's main code (`extra` in `office/host/build.mjs`: Excel
    makes the editor's window and queues the workbook itself). `server/officerender.ts`
    opens the editor page in the shared Chromium (`withBrowserContext` in
    `pdfrender.ts`), serves it from memory over a made-up origin and refuses
    everything else, lets the editor's own headless-export path run, and returns the
    PDF; `office_look` draws pages from it (`lookAtPdf` in `pdf.ts`, shared with
    `pdf_look`) and `office_pdf` / `office_convert to pdf` save it as an artifact and
    open it in the **PDF editor window** (PDFs go to our editor, never GenOffice's).
    A deck takes ~10 s, a workbook ~11 s (Excel's export waits until the engine has
    been quiet after the workbook opened: its formulas settle a moment late).
    `AUTORA_OFFICE_DEBUG=1` prints the page's console, the ipc channels and where the time goes.
    The engine is forked with `execArgv: []` (under tsx it would start the loader too: 5 s),
    Excel's export waits for the engine to be quiet 1 s and the workbook to have been open
    1.7 s (formulas settle late), and `serveOfficeEditors` sends pages and fonts compressed
    (brotli, kept after the first time; the Excel page is 14 MB, 3 MB sent).
  - `mindrules.ts` (+ `site.ts`): the rules the mind is kept by. Every
    `memory_write` / `memory_update` goes through `checkEntry` / `checkText`: a
    title that starts with its subject, one topic per record (length limit by
    kind), nothing about the moment, no secrets, and a `reference` (what a
    product's *official* docs say: kind `reference`, with `subject`, `facet`
    interface|api|docs|workflow|quirk, `source` URL, `fetched`) that names its
    source -- one not recognisably the subject's own site is kept `provisional`.
    Interface references go stale in 21 days, docs in 90 (`REFERENCE_FRESH_DAYS`);
    `MemoryGraph.groundingOf(site)` says none/stale/fresh. **Ground first**
    (`state.groundFirst`, Mind page): `actsOnSite` calls (browser click/fill/
    press/upload, non-GET `http_request`) on a site with nothing fresh stored are
    refused up to three times a turn with "read the official docs and write a
    reference", then let through so a missing docs site cannot wedge a turn;
    `groundingNote` names such sites from the request, `WorkRecall.site`
    (`server/turn/recall.ts`) says it on the first visit, and `MEMORY_GUIDE` (tools.ts) tells the agent to do it for any
    product, API or app interface before working or answering "where is X in Y".
    `POST /api/memory/tidy {dry?}` files old records under a subject and lists
    what needs a rewrite (the Mind page's Tidy up button). The reflection prompt
    (`learning.ts`) asks for subject-first titles and drops lessons that break
    the same rules.
  - `argcheck.ts`: every call is checked against its tool's own schema before
    anything else sees it.
  - `verify.ts`: the project check, run by the loop when the agent says it is
    finished after changing something (and when it finishes a to-do item); a
    failure goes back to the agent with the raw output, up to `tries` runs a
    turn. The person's command (Settings) wins; with none, `projectCheck` /
    `detectCheck` find the project's own (package.json scripts once
    `node_modules` exists, tsconfig, cargo, go, pytest), searched from the
    folders the turn changed files in. A found check runs only when the agent says it is done (never after a to-do item), at most twice, and
    tells the agent pre-existing failures are not its to chase. `verify.auto`
    turns the looking off.
  - `failedcalls.ts`: an action that failed (any tool: a command, a click, an edit, a request) is not done again
    unchanged (`standingFailure`, checked in the loop just before a call runs; a refused call logs
    `tool.error {repeat}`) while nothing has changed since: a file edit or card (not one the failing command wrote
    itself), another call that does not only look (`looksOnly` in `modes.ts`; a command that never started, exit
    126/127, does not count), for browser failures any browser call that worked or `BROWSER_FORGET_MS`, else
    `FORGET_AFTER_MS`. The same tool with other arguments is another call. A failure that often passes (timeout,
    network, rate limit) gets one more try; `retry: "<why>"` on any call lets one through and is taken off the
    arguments before the tool sees them. Waiting and bookkeeping tools are never held (`NEVER_HELD`). Read from the
    log, so it holds across turns and restarts; a failed result says so at once (`FAILED_NOTE`) and the turn note
    lists what still fails (`failuresBriefing`).
  - Quiet nudges: the console's "keep going" messages (open to-dos, unmet asks, a cut-off or empty reply) are
    `system.log {quiet, activity}`: on the Logs page and the line under the thread (`lib/activity.ts`), never a note
    in the thread (`derive`).
  - `syntaxcheck.ts`: whether a file still parses, answered by `edit_file` in
    the same result (`syntaxNote`), only for a break the edit made. Best parser
    on the machine: TypeScript's (the project's or Autora's; not in the
    container), else Node's type stripper / `node --check`, python3's `ast`,
    `JSON.parse`. No model, no setting.
  - `overlap.ts`: which calls may run at the same time. `footprint` (reads/writes per tool call; unknown means
    "changes everything"), `plan` (ordered batches), `planTasks` (agents started together: same file or same agent
    waits). Used by the tool loop in `server/turn/rounds.ts` (`handleCall` per call, one `Promise.all` per batch, replies kept
    in call order) and by `agents run` with `tasks`. A new tool is alone until it is given a footprint here.
  - `subagent.ts` (`research`): a worker with a fresh context and read-only
    tools (`looksOnly` judges every call), its own loop watch and schema check,
    a step limit; only its short report reaches the main thread. It is given
    the model and tools by `researchFor` in `server/turn/research.ts`, so it is tested with a
    script. Its model is `workerTarget` (`roles.ts`): `AUTORA_WORKER_MODEL`
    (`main` keeps the main model), else the provider's cheaper sibling, else
    the main model; a failure falls back to the main model. It shares no cache
    with the chat, so a cheaper model costs nothing there.
  - `router.ts`: Automatic's router, rules only (no model call decides). `routeTurn`
    gives each turn a gear: `fast` (thinking off), `light` (low effort), `standard`
    (the model's own default via `autoEffort`) or `deep` (high), from what the
    message says outright ("think hard", "quickly"), its shape (debugging, design,
    a stack trace, several asks against a small named edit or a lookup), a
    go-ahead keeping the last turn's gear, and a failed last turn. The chat's pill
    (`EffortPill`, `session.effort`: `off|low|medium|high`, unset = Auto) pins it.
    `stepUp` raises it from the next round when tools fail or the turn stalls;
    never down. The turn (`sayRoute` in `server/turn/run.ts`) records each choice as `turn.route` (derive's `route`,
    which the pill shows). `rankProviders` orders Automatic's providers: a signed-in
    subscription, then keys by cost, then the local server; `coolDown` sets one
    aside after a rate limit, quota, refused key or missing model, or when it does
    not answer at all (`silent`: a stall moves at once, a vendor-side failure once
    its retries are spent; `modelcall.ts` `afterFailure` decides which), and `askModel` (`server/turn/askmodel.ts`) moves the turn to the next before
    anything was said. A provider named in Settings or by /model moves the same
    way: `resolveProvider` (state.ts `standInFor`) answers with Automatic's next
    choice while the named one is set aside (`Resolved.standIn`), under the same
    price guard; only an Organization agent's own model is kept. The move is said
    once per outage, across chats and restarts (`firstToSay`, kept in
    `provider-outages.json`); after that it is a quiet line under the thread.
    `providerBack` (a call that answered, or Check in Settings via `clearCooling`)
    ends the outage. `AUTORA_AUTO_SUBSCRIPTIONS=0` keeps
    Automatic off subscriptions (the test harness sets it). `switchCost` weighs a
    model switch (price per token from `perTokenPrice` in `providers.ts`, and the
    uncached re-read of the chat): a PATCH of a chat's `model` that costs much
    more answers 409 with `warning.text` until sent again with `confirm: true`
    (App's `changeSession` asks with `sure()`), and `priceHold` in `server.ts`
    stops Automatic's failover from moving a chat onto a severely dearer model,
    saying so instead (`Resolved.held`). The test corpus in
    `tests/router.test.ts` is the accuracy check: change a rule, keep the corpus.
  - `modelprofile.ts`: what one model takes beyond the common fields. Callers
    say `effort` (`low` for unwatched work; for the main loop the turn's route
    (`router.ts`) and `autoEffort` pick it, `AUTORA_EFFORT` overrides);
    Claude gets `output_config.effort`, OpenAI's reasoning models
    `reasoning_effort`, Gemini 2.5+ on Google's API a thinking budget
    (`geminiThinkingBudget`), OpenRouter `reasoning.effort` for the models behind
    it that reason, others nothing. `takesEffort` is the one answer to "is this
    model sent an effort?": the turn asks it, and `turn.route` carries it as
    `effort_supported` (the pill's reason says when the model has no effort
    setting). The newest Claude models are sent no
    temperature. A 400 that names one of these fields is learned
    (`learnRefusal`): asked again without it, never sent it again, and kept
    across restarts (`model-learned.json` in the state folder, `restoreLearned`). Add a
    model's quirk here, not in `llm.ts`'s request builders.
    `usesResponsesApi` sends OpenAI's GPT-6 and later (and any OpenAI model
    whose chat-completions refusal says to, learned by `learnResponsesApi`)
    through `/v1/responses` (`streamResponses` in `llm.ts`): those models take
    function tools with reasoning on only there. `responsesInput` builds the
    input from `openAiMessages`, so call/result pairing lives in one place;
    reasoning comes back encrypted (`store: false`) and rides on the assistant
    message as `carry`, sent back to the same model only.
    A subscription CLI turn (`server/llm-cli.ts` `streamCli`): Claude Code keeps each chat's conversation (`call.thread`
    = the chat id; `--session-id` on the first turn, `--resume` after), and a later turn is sent only what follows the
    history it was last sent (`continuation`, compared without turn notes); a history that no longer matches starts a new
    one, and a refused resume falls back to a new conversation, then to the plain whole-chat run. The system prompt and
    the tool bridge go with every run. A chat turn with no bridge gets the instructions without the `<tools_briefing>`
    section (`withoutBriefing`). Threads are in memory, cleared in `forgetSession`. The wrapper is the bundled one whenever
    its CLI is installed (`vendor.ts vendorPath`; a `/data/bin/*-call.sh` only when it is not, `AUTORA_*_CLI` always), and
    a write turn lets the CLI run its own commands unless the chat is in Ask mode (`call.askFirst`, `AUTORA_ASK_FIRST`).
    `quietLimits` is how long a model may say nothing: `streamChat` runs every API
    call (not a subscription CLI) under `stallGuard`, which aborts with a
    `StallError` when the first event takes longer than `firstMs` or two events
    are `idleMs` apart (2 min / 90 s; 10 min for OpenAI reasoning and local
    servers; `AUTORA_MODEL_WAIT_S` / `AUTORA_MODEL_IDLE_S` override). SSE comment
    lines (DeepSeek's queue keep-alives) do not count; streamed thinking does.
    `askModel` retries a stall at most `STALL_RETRIES` times (`modelcall.ts`). DeepSeek's
    `insufficient_system_resource` finish is a 503 before a word, `interrupted`
    after; a stream closing with no finish reason and nothing in it is retried.
  - `codediff.ts`: the working folder, watched. After a command that changes
    things the loop scans it (stat first, read what changed, small source
    files kept to compare) and emits `file.edit` cards -- lines added, removed
    and a little context; lock files, environment files, build output and
    Autora's own state dir are never shown; a folder over `MAX_TRACKED` files
    is not followed. `FileCell` shows the diff whole (no typing replay).
  - `presence.ts`: working side by side. One record per chat of what the person
    touches (`touchPresence` in `server.ts`, from the input routes), leases that
    run out a few seconds after their last touch, and explicit control they take
    and hand back (`POST /api/sessions/:id/control`). `heldFor` refuses an agent
    call that would use a held surface -- not an error, so it never feeds the loop
    watch or error budget -- and `note()` says what they did, once, at the next
    round (or the next turn's note). `COLLABORATION` tells the agent how to behave.
    Client: `lib/collab.ts` and the Take control / Hand back buttons. In the PDF
    the editor tells the server what is selected or dragged (`autora:presence`,
    every few seconds while held) and `personChanges` touches each object the
    person changed; `pdf_edit` skips objects they hold, does the rest of the call
    and says what it left (`PdfOutcome.held` when nothing could be done).
  - A served folder is reloaded by the loop on a code change as well as by its file watcher, which misses files replaced whole.
    `app_preview` click/hover/type/press/scroll use the page as a person would,
    in the window the person is watching, and are refused while planning.
    The agent's pointer is not drawn: it works at speed.
  - The browser's pointer (`CURSOR_SCRIPT` in `pagescripts.ts`) wears the Office cursor's arrow and name and is driven by the
    real input events (move, press, keys, wheel), not by announcements; the stream runs at its faster rate while the
    agent moves it (`touched()`). `tests/browser-cursor.test.ts`.
  - `companion.ts`: when no turn is running and nobody is mid-task, the agent
    says one short line about what the person just did in a shared window
    (`agent.remark`, shown in the thread and kept in its history as its own words).
    A small unwatched model call, so: only for touches worth a word, after they
    pause, 25s apart and at most 12 an hour, never over a running turn or with
    nobody looking, the model may answer SKIP, and `collabRemarks` switches it
    off (Settings -> Working together). A running turn answers in its own words
    instead, from the presence note.
  - `merge3.ts` + `editfile.ts` (`edit_file`): the careful way to change a file
    the person may also edit. The loop scans the folder before each changing
    call and at the end of each round, and what changed that the agent did not
    do is the person's: shown as a card tagged "you", told to the agent, leased
    to them for a while. `edit_file` applies exact replacements, keeps their
    changes beside the agent's when the two touched different lines, and writes
    nothing (naming what they did) when they clashed. Not while a background
    command runs, which also writes files.
  - `codesearch.ts` (`code_search`): exact, regex and BM25-ranked search over a
    folder in plain code; walks afresh each time, caches only per-file indexes.
    The three best ranked places (and every place, when six lines or fewer
    match) come with the whole function around them when it is at most 60
    lines (`bodyAround` in `readfile.ts`, 160 lines a search), so finding and
    reading are one call. `rankFiles` / `projectFiles` feed the project map.
  - `projectmap.ts`: the "Project map" in a turn's note (`systemInstructionFor`)
    when the working folder is a project (it has a manifest) and a file ranks
    for the message's words: scripts, folders, and the outlines of the five
    files most about the message. Saves the opening rounds of looking.
  - `context.ts` and the prompt cache (not for the `local` provider): the turn note stays on the message it was
    first sent with (`noteOn`), so a user message the loop adds mid-turn (a
    failed check, the finish audit) does not change an earlier one. At the end of
    a turn `endTurn` writes the note into that message; the next turn on the same
    model within `CARRY_MS` (`server/turn/constants.ts`: the cache lifetime, less a margin), when no picture is in it, carries the last
    turn's calls and results on (`canCarry` / `continueWith`) instead of
    rebuilding from words, and its recap skips them. The anchored record goes at
    the head of the history (`messagesFor(..., { anchorInMessages })`), not in
    the system text, so a fold keeps the system prompt and tools cached.
    How big a request is (the gauge, when to fold, the overflow backstop, `supersedeReads`) counts the turn note and the
    tool definitions as well as the history (`useRequest`), and is corrected per model by `calibrate` /
    `predictTokens`: a line fitted through that model's last 40 requests, estimate against the vendor's own count
    (`estimated_input` beside `input_tokens` in `usage.turn`). Old reads are stubbed only when that saves a third of what
    the cache break re-bills, or the window is half-way to the fold.
  - `ledger.ts` (`ledger` tool): the agent's working notes (goal, decisions,
    facts, next) in the log as `ledger.update`, plus what it touched, read off
    its calls; said every turn so interrupts and restarts lose nothing.
  - `readfile.ts` (`read_file`: range / outline / symbol, or several of them in
    `files`, at most eight a call) and `hints.ts` (the
    nearest paths and page text said inside a failure). A long result's vault
    id is logged as `tool.stored` and named in the recap.
  - `toolload.ts` (`tools_enable`): specialist tool sets (pdf, widgets, mcp,
    schedule, notebooks, organization) are out of the model's list until a message, a PDF, a
    call or a request brings them in (`tools.enable` in the log).
    The short list is the default and grows as tools are wanted; `AUTORA_ALL_TOOLS=1` shows every set from the start (the e2e harness does, the eval does not). A new tool in one of those families is
    covered by its `match`; a new family goes in `FAMILIES`.
    **Connected MCP servers are separate and always lazy** (`AUTORA_ALL_MCP=1` undoes it): their tools are loaded
    one at a time, as `mcpt:<name>` in the log. A message preloads the best matches (`preloadMcp`: name hits count
    over description hits, an action word like "create" alone counts for nothing; a small server named outright comes
    in whole), the console note lists the rest by short name, `tools_enable` takes `query` / `tools` / `family`, and
    calling an unloaded one by name runs it if its arguments fit the schema, else loads it and replies with its
    signature. A server's tool count is not a cost until its tools are loaded.
  - `@Name` in a message (`mentionedAgents` in `agents.ts`; the menu is `MentionMenu.tsx` over `lib/mentions.ts`, in
    the message box beside the slash menu): one agent named in a typed message takes the chat (`setChatAgent`, a
    `chat.agent` event; `chatAgentOf` reads it back from the log) and answers it as the chat's own turn, and every turn
    after, until the person takes its pill off (`ChatAgentPill.tsx`, `POST /api/sessions/:id/agent` with `agent: null`) or
    names another. While it holds the chat its model is used (`providerFor`), its identity and instructions go in the
    pinned instructions (`systemInstructionFor`, "Who you are in this chat"), the agents tool takes it as `self` (so it
    cannot start itself), and `derive` stamps each reply with it (`TranscriptTurn.as`: its mark and name on the bubble).
    It falls back to Autora when the agent is switched off or deleted. Several agents named at once each get the task in
    a chat of their own (`beginTurn` -> `handToAgents`, `directTask`) and report under their names. Only a spoken turn
    still goes through the lead (`systemInstructionFor`'s note, then `agent_run`). A card left "working" by a run that died with the process is closed when the chat is opened
    (`closeOrphanAgents`). The lead itself, a
    switched-off agent, a longer word and an address (`bob@Tom.com`) are not mentions; a chat that is itself an
    agent's task is not re-routed.
  - `trace.ts`: `GET /api/sessions/:id/trace`, read from the log.
  - `suggest.ts`: what to suggest, from what is actually on the install --
    one-tap tasks for a new chat, a schedule offered once, next-step chips
    after a reply. Pure, no model call.
  - `noticer.ts`: cheap checks (disk, Docker over its socket, failed
    schedules) said once and dismissable until they clear.
  - `push.ts` and `webpush.ts`: the installed app is the phone interface, so
    notifications go through it (Web Push, encrypted to the device), held
    during quiet hours. There is deliberately no chat-app or third-party
    channel (Telegram, WhatsApp, ntfy): don't add one.
- Every turn, from any source (the chat box, a job, a watcher), goes through
  `startTurn()` in `server.ts`, and learning runs after it. A turn cut short
  (Stop, a message sent while it works, a restart) ends with
  `turn.agent.done {stopped}`; `resume.ts` reads that from the log and the next
  turn is told what was cut off, so it carries on rather than treating the new
  message as the whole job (and an Agent-mode build stays a build).
- `server/handbook.ts` (`tests/handbook.test.ts`, `tests/e2e-manuals.test.ts`): how every window and tool works. The
  everyday tools are in the list on every call and the specialist sets are loaded on demand (`allToolsOn` in
  `server.ts`, `server/toolload.ts`; 0.9.278 moved the rarely used ones off the default list). The briefing carries
  only `windowsOverview()`; each window's manual is attached to the result of the first tool call into it in a chat
  (`manualId`, then a `tool.manual` event in the log so it is not repeated), and `tool_manual` reads one sooner. A
  new window or tool gets a manual here as well as its schema.
- **Shell commands**, not a standalone terminal. The `terminal` tool in `server/tools.ts` uses `runCommand` for a
  non-interactive process at its configured folder or explicit `cwd`, with streamed output, timeout and cancellation.
  There is no PTY window, terminal websocket, shared interactive shell or persisted `cd`/environment state between calls.
  The independent `tools.terminal.enabled` switch is shown as Shell commands inside Panacea's capability configuration.
  `src/components/TerminalCell.tsx` renders every command in the conversation on desktop and phone, even when a desktop
  has Panacea open. The header retains command, status, exit code, duration and copy; Show output/Hide output collapses
  any run, while earlier lines/Show last 24 lines independently folds a long output's history. Running/error runs start
  expanded, successful completed runs start collapsed, and an arriving failure opens the output. ANSI spans, streaming
  tail following and no-result status for interrupted calls remain. `src/lib/workspaceThread.ts` separates conversation
  commands from Activity, including commands nested inside browser work. Tests: `tests/workspace.test.ts`,
  `tests/ui-terminal.test.ts`.
- **Does it work, and somebody who finds out how** (`autora-3d/patches/works.patch`). `physics/workings.ts`: `faultsOf(doc)` reads what cannot work
  (wheels, doors, propellers welded on, loose or off their axle; a vehicle bolted down; a missing axle; parts in the air) from names and geometry, each with
  the call that puts it right and, where there is one answer, a `repair`. It is cheap, so `core/agent.ts` adds it (`cannotWorkYet`) to a batch, a picture and
  what reads the model; `checkWorks` (the tool `physics_check`, async like `physics_try`, so not in a batch) also turns every joint and puts somebody on.
  `physics/use.ts` `useOf(plan, about, who)` is what a person does with a thing, worked out from its parts and never from what it is called as a whole:
  add a way of moving there, not a rule for one vehicle. `physics/water.ts` floats a hull by the water it pushes away. A world somebody uses must be kept
  awake (`wake` each step) or it falls asleep as it slows. In the window a quick drag pulls a loose thing along (`World.grabAlong`), held first it is picked up.
- **Cloth, rope and springs** (`autora-3d/src/physics/soft.ts`, `coils.ts`, the flex in `world.ts`, `components/softSkin.ts`; `tests/soft-3d.test.ts`,
  `tests/ui-3d-soft.test.ts`). A shape with `physical.soft` becomes a net of at most about 120 points or a line of 40, a MuJoCo flex; its own faces are tied
  to those points and redrawn. Only plans made with `planOf(doc, { bends: true })` bend: strength, checks and export take it stiff. What it is drawn into holds
  it. Traps: light points under a heavy load shake apart, so a loaded rope gets extra inertia, a tendon over its whole length and a shorter step (`loadOn`, `stepOf`);
  a closed loop is refused with a reason.
- **Which scene plays, and the graph** (`project/live.ts`, `components/tryTrail.ts`; `tests/ui-3d-plays.test.ts`). `scenesOf` lists those the window can play;
  the choice is a try option, never saved in the model. Everything that can be followed is noted 30 times a second for 12 s, so a graph has its past when it is asked for.
  The menu's `graph` control is `src/components/panacea/MenuGraph.tsx`.
- **Making it** (`project/making.ts`; `tests/making-3d.test.ts`). Worked out from the solid, not from how it was drawn: a shape is a sheet, board or bar when one
  outline pushed straight through fills it, whichever way it lies. The cut files are R12 DXF and millimetre SVG, one a sheet, a zip when there are several.
  `parseDXF` reads them back (and other programs' old polylines, which it used to skip).
- **When it goes wrong** (`autora-3d/src/core/sound.ts`, `server/cadworker.ts`; `tests/robust-3d.test.ts`, `tests/ui-3d-graphics.test.ts`).
  `soundArgs` holds every call to its own schema before the tool sees it: what is plainly meant is taken (a number as text, one for a list),
  the rest refused in words. `soundChange` refuses a change that leaves a shape undrawable or over a kilometre away. `parseDoc` mends or
  drops the damaged parts of a file, `lostIn` counts the shapes dropped, and `engineOf` puts the file as it was in Artifacts before
  anything is saved over it. **The server never works a call out on its own thread**: `Engine.elsewhere` sends it, model and all, to one of two
  worker threads (`doJob`), one call at a time for each model; only reading, history and the person's own controls (`here`) stay. A change
  the person made meanwhile wins: the call is worked out again on the new model, three times at most. Stop, 15 minutes or running out of
  memory ends the thread, not the server, and the model is as it was. Traps: what goes across must be plain data, so state a call needs beside
  the model (the files of a design that did not compile, `waiting`) goes along in the `Job`; a new tool over in a moment need not be in `HERE`.
  In the page, `Stopped.tsx` stands where the modeller was if it cannot go on, and light and shadows are made again when the system gives
  the graphics back.
- **Organic forms, with nothing kept ready.** No figures are in the repo, on purpose (the person, 2026-12-31): the agent works each one out.
  `form/style.ts` has the styles and skins (`sculpt_style`, `sculpt_detail`), `form/mesh.ts` what they stand on (decimate, refine, a solid grid).
  `utils/creases.ts` finds the sharp edges of any surface, so the corner tool is there on joined, cut and wall shapes too (`Body3D.rounded`).
- `autora-3d/` and `server/caddesk.ts`: **Autora 3D**, the 3D modelling window (a sketch-and-extrude CAD modeller) and the agent's
  `cad_*` tools. `autora-3d/` is a **copy** of the standalone 3D-Modeling app: never
  edit it here (the tool rail and the agent's hand are the exceptions so far: `autora-3d/patches/tool-rail.patch`,
  `autora-3d/patches/hand.patch` and `autora-3d/patches/parts.patch`, in that order, are to be applied upstream), change
  it there and run `node scripts/sync-autora-3d.mjs [checkout]` (it also regenerates `server/specs/cad.ts`, one `cad_*` tool for
  each call the modeller declares, so the two cannot drift). `npm run build` builds it into `dist/autora-3d/` (the window's page) and
  `dist/autora-3d-engine/` (`engine.mjs` + `manifold.wasm`: the headless model, loaded by the server at run time, so the server is
  typechecked without it and a server built without it simply does not offer the tools: `cadAvailable`). One model per chat lives
  in `caddesk.ts` (kept as `cad-<session>.json` in the state directory, removed with the chat); the agent's tools run on it
  (`runCadTool`, called from `runTool`), and the window is a frame of this origin (`CadWindow.tsx`) that only talks to the page by
  `postMessage`: `ready` -> the model is fetched and sent down with Autora's theme (`THEME_TOKENS`, applied by `autora-3d/src/embed.ts`,
  colours only); `changed` -> `PUT /api/cad/:session/doc`; an agent change -> `caddesk` over the socket -> the frame is sent the new
  model. Each change carries `by` (agent or person) so the window reloads only for the agent's: a drag in progress is never
  answered with an echo; and a model that came down is not sent back up, even as a new object (`embed.ts` compares content), or
  a late echo would undo the agent's next change. `cad_export` is saved as an artifact (the STL never goes through the conversation). Traps: the window opens
  on the agent's first call; an incognito chat has none; tool names in the engine's messages are prefixed on the way out
  (`asAgentSees`). The phone shows it as a tab in the pinned view like the other windows (`Thread.tsx`, `lib/stage.ts` kind `cad`).
  **Meshes** (`autora-3d/src/utils/meshImport.ts`, `autora-3d/patches/mesh.patch`): a shape can be a triangle mesh brought in from a file
  (`Body3D.mesh`, `[x, y, height]` triples in mm), the one way to get organic forms the extruded outlines cannot make. `readMesh` reads
  GLB/glTF (node transforms, base colour; no Draco/meshopt, no external .bin), OBJ and STL without a DOM, so the engine and the page share
  it; `joinSeams` welds duplicate vertices; `simplify` clusters anything over 60000 triangles; `placeMesh` sets units (GLB metres, else mm; a
  speck or a building is fitted to 100 mm), the up axis (GLB/OBJ y, STL z; `up` overrides), `size`, and stands it on the ground beside the
  rest. `points` of a mesh shape is just the box it fills, so selection, bounds, move, turn and resize work through the outline code
  (`transformBody` and `scaleBodyAbout` carry the mesh; `scaleMeshHeight` scales its heights); `buildBodyGeometry` returns the mesh
  (smooth, creased at 55 degrees) and ignores bevels. What needs an outline (`ops.solid`: faces, bevels, cuts, repeats; `noWall`: join and
  subtract) refuses a mesh with the reason. The agent's `cad_mesh_import` names a file (`file`: artifact id or path); `runCadTool` reads it
  (`readFileRef`) and hands the engine the bytes, so they never go through the conversation. The window's Load (`loadModel(session, data,
  name)`) adds a `.glb/.gltf/.obj/.stl` to the model instead of replacing it (`loadable("cad")`). Traps: not read, and said so: textures, skins,
  animation, sparse accessors; Panacea's `file-formats.ts` still routes no mesh (a `.glb` there is also a game resource), so Panacea's file
  route does not take one yet; `autora-3d/patches/mesh.patch` is to be applied to the 3D-Modeling repository, or the next
  `sync-autora-3d.mjs` loses it. Test: `tests/mesh-import.test.ts`.
  **Organic forms** (`autora-3d/src/utils/organic.ts`, `autora-3d/patches/organic.patch`): `sculpt_blend` (spheres, tapered capsules, ellipsoids melted by a smooth union and meshed with surface nets, optional mirror), `sculpt_loft` (a tube through sections on a Catmull-Rom path) and `sculpt_smooth` (optional 4-way subdivision, then Taubin smoothing) each make or change a mesh shape (`ops.ts` `addSurface` goes through `placeMesh`, so a form is an ordinary mesh). No window controls yet, so they are "Not by hand" (`NO_CONTROL`). Test: `tests/sculpt.test.ts`. `autora-3d/patches/organic.patch` is to be applied to the 3D-Modeling repository, or the next sync loses it.
  **Mesh tools** (`autora-3d/patches/meshtools.patch`, applied after the surfaces patch): `sculpt_blend` parts can also be rounded
  `box`es, an ellipsoid or box can be `turn`ed, a part with `carve` is taken out (parts apply in order, so a part after a carve
  fills back in), a part's `color` paints the surface where it is the nearest part, and a part's own `smooth` overrides the
  blend's. Detail goes to 256, lowered to keep a call to a few seconds (`BUDGET` in `organic.ts`; the reply says so). Paint is
  `MeshData.colors` (sRGB, `-1` = the shape's own colour, so recolouring still works): `meshGeometry` turns it into a vertex
  colour attribute, `surfaceMaterial` draws it white-based, `bodySignature` rebuilds on a recolour, `glb.ts` writes `COLOR_0`,
  and subdivide/simplify carry it. `mesh_build` makes a shape from written-out vertices and triangles (optional uvs and
  colors; inside-out winding is turned round; open edges are reported). `shapes_join` / `shapes_subtract` with a mesh among
  the shapes combine them as solids in Manifold (`combineSolids` in `manifoldBoolean.ts`) into one mesh shape, each input's
  colour carried as paint; a shape that is not closed is refused naming it. Tests: `tests/sculpt.test.ts`. The patch is to be
  applied to the 3D-Modeling repository, or the next sync loses it.
  **Sphere** (`autora-3d/patches/sphere.patch`, after the mesh tools patch): `ShapeKind` has `sphere`; `addShape` makes it as a one-part blend (`width` is the diameter; it stands on `elevation` or `onTopOf` like any shape), the Shapes menu has it (`CircleDot`), and `shape_add`'s enum lists it. Test: `tests/sculpt.test.ts`.
  **As a piece** (`autora-3d/src/autora/piece.ts`, `embed.ts` `usePieceBridge`, `src/components/CadWindow.tsx`,
  `src/components/panacea/MenuControls.tsx`, `autora-3d/patches/piece.patch`, applied after the others; MD-6, MD-8): the window
  opens the frame with `?piece=1`, and then the app draws no TopBar, LeftPane, Rail (All tools, its cards), ViewCube, empty
  state, hint or status chips; the page and the renderer are see-through, so the model floats on the board. `describePiece`
  builds the menu from the rail's own props (one list, so they cannot drift) plus what the top bar, parts pane, cube and export
  card held: `entries` (id, label, group), `panels` (settings as data: slider, number, choice, swatches, colour, toggle,
  button, text, file, list, note, heading) and `icons` (an entry id or `panel:<id>`, with why). A right-click, a held finger
  (`MENU_HOLD_MS`), Shift+F10 or the menu key picks what is under the pointer (`menuAt` in ModelViewer3D) and, after React has
  drawn that pick, posts `menu`; while it is open each change posts `menu-update`. `CadWindow` draws it with `BoardMenu`
  (`pins="cad"`; an icon with `opens` opens a panel), its panels with `MenuControls` (which posts `set`, a file as its bytes),
  and adds File's own entries (Save, Rename, Link to…, Open a file…, Maximise, Close). The handle's name is kept by
  `server/piecefile.ts` (the model has none). On a phone the menu, like every `BoardMenu`, is docked in the app's card, along its bottom (on the canvas, just over the chat); the chat makes way for it (S-F2a; placed by `panacea/menuDock.ts`; `leaveSheet` in `chatLayout.ts` tells the sheet how much), and its first level is a bar (S-F2b): seven tools (`barOf` in `src/frames/bar.ts`, shared with the editors' menu) out of the piece's `icons`, in their order, so what is picked must come first in that list (`PICKED_BAR` in `CadWindow.tsx`), then More. A number in it slides (S-F2c, `src/frames/scrub.ts`, `lib/useScrub.ts`): not in the top layer, so what the app opens over everything is over it too, and the piece ends at its top (`phoneRoom`, and `sheetMotion.ts` while the sheet glides). It stays through touches in the frame (`live`) and in the message box; any other press outside puts it away. Test: `tests/ui-phone-3d-menu.test.ts`. A long hold buzzes once, by the browser (`autora-3d/patches/one-buzz.patch`, applied last; `tests/one-buzz.test.ts`).
  Modes that outlast the menu (Sculpting, a Groom brush, Show the bones) are switches in their panels. Tests:
  `tests/ui-cad-piece.test.ts`, `tests/ui-cad-parts.test.ts`. The patch is to be applied to the 3D-Modeling repository, or the
  next sync loses it.
  **What is picked** (`autora-3d/src/embed.ts`, `App.tsx`, `autora-3d/patches/pick.patch`, applied after the others): the shapes, face or edges picked are sent up in words (`picked`), `CadWindow` posts them to `/api/cad/:session/pick`, and `cadPickNote` tells the agent on its next turn while the pick is fresh (S-G2, AG-2). The patch is to be applied to the 3D-Modeling repository, or the next sync loses it.

  **Theme** (`autora-3d/src/embed.ts` `wearTheme`, `index.css`, `main.tsx`, `components/ModelViewer3D.tsx`,
  `autora-3d/patches/theme.patch`, applied after the others): the modeller is light when Autora is and dark when it is, live.
  `CadWindow` sends its colours with `scheme` (and puts the scheme in the frame's address, for the first paint only); every
  colour step the interface uses is mapped in `THEME_MAP`, so a new class with an unmapped step needs an entry there. In the
  scene the outlines, handles, floor grid and fog read the same custom properties as they are drawn (`accent()`,
  `backdropColor()`), and `restyle` draws them again when the theme changes. The patch is to be applied to the 3D-Modeling
  repository, or the next sync loses it. Test: `tests/ui-editor-theme.test.ts`.
  **Ctrl+S** (`autora-3d/src/App.tsx`, `embed.ts`, `autora-3d/patches/save-key.patch`, applied after the others): Ctrl+S never opens the browser's Save dialog; inside Autora it posts `save` and `CadWindow` presses its bar's Save (S-S1, PC-10). The patch is to be applied to the 3D-Modeling repository, or the next sync loses it.
  **Kept on leaving** (`autora-3d/src/embed.ts`, `autora-3d/patches/flush.patch`, applied after the others): a change waits out a quarter second before it is sent; asked with `flush` it is sent at once and answered with `flushed`, for a Save and for `beforeLeaving` (`src/lib/frameFlush.ts`, Images answers the same). The patch is to be applied to the 3D-Modeling repository, or the next sync loses it.
  **Nothing asks first that Undo brings back** (`autora-3d/src/App.tsx`, `autora/piece.ts`, `components/ModelViewer3D.tsx`, `index.css`, `autora-3d/patches/undo.patch`, applied after the flush patch): Delete, Cut and Clear the model do it at once and the notice says Undo brings it back (S-W8 is about Close only); notices are in plain words and wrap on a phone. A finger held still on a handle (arrow, dot, ring) lets the drag go and opens the menu, as on the shape (`GIZMO_HOLD_SLOP_PX`: past 3 px it is a drag). Tests: `tests/ui-cad-piece.test.ts`.
  **Sight and generation mode** (`autora-3d/src/utils/look.ts`, `utils/figures.ts`, `autora-3d/patches/sight.patch`, applied after the sphere patch): `scene_view` (`lookAt`) draws the model as text for a model that cannot see pictures (DeepSeek takes no images): orthographic views (front, back, left, right, top) at ONE scale (the longest side fills `width` columns, 24 to 160, square cells: a column and a row cover the same millimetres), z-buffered, each cell shaded by depth (`@ # + -`) or lettered by shape, heights down the left, centred so the middle column is the model's middle; `from`/`to` draw only a slice of heights. `region` (a box: min/max, center/size, or per-axis [min,max]) clips the triangles to the box and frames the asked-for views on it at full resolution, for a wingtip or an eye; `mmPerCell` is the simple zoom, capped to `width` columns and said so. The reply ends with Islands: the separate pieces of the visible surface (welded where triangles share a corner, across shapes too) with each one's triangles, size and bounds, and per view how many separate silhouette islands the drawn cells form. (`autora-3d/patches/view.patch` is the change to look.ts and tools.ts, after sight.patch.) It also writes out what a glance would catch (`findings`): a shape whose surface came apart into islands (welded connected components), a piece that touches nothing (box contact from the ground up, generous, so a reported float is real), a model off the ground, and how mirror-alike the front view is. `server/caddesk.ts` sends it as plain text (`lookText`), not JSON, so the lines arrive as lines. **`cad_render`** (`autora-3d/src/project/png.ts`, `autora-3d/patches/render.patch`, after view.patch): a software rasteriser (z-buffer, flat shading, no GL) writes a shaded PNG of the model; `views` (front, back, left, right, top, corner) gives one picture per angle in the same reply. `server/cadpicture.ts` re-deflates the PNG (the engine writes stored blocks: 1.5 MB -> about 40 KB) and box-averages it down to 1024 px on the long side, then `runCadTool` saves each as an artifact for the person and returns them in the reply`s `images` array, so the agent sees the model itself; `server/llm.ts` sends them to the vendor after the tool result. `cad_scene_view` stays for exact measurements and islands. `sculpt_figure` (`figure()`) blocks out a biped (in head heights: realistic 7.5, stylized 5.5, chibi 3), quadruped, bird or fish from a size and proportion multipliers as named blend parts (both sides written out, not `mirror`, which would copy the centre parts too) and makes it with `sculptBlend`; the reply lists the parts and landmarks to change. `sculpt_blend` `replace: id` makes a mesh shape again in place (`remadeSurface`: id, name, colour, finish, group kept), the refinement loop's step. **The gate**: `cad_sculpt_figure` is in the person-only `generate3d` set (`server/toolload.ts` `personOnly`: brought in only by the person's words, `GENERATE_3D_WORDS` minus `unless` for "help me make..."; not by `tools_enable`, a call, the index or AUTORA_ALL_TOOLS) and `runCadTool` refuses it, in a `cad_batch` too, unless `mayGenerate` (the chat has that set). The 3D manual's "Generating a model" is the procedure (block out, look, fix in rounds, detail, finish). Test: `tests/sight-3d.test.ts`. The patch is to be applied to the 3D-Modeling repository, or the next sync loses it.
  **Sculpting by hand** (`autora-3d/src/utils/sculpt.ts`, `autora-3d/patches/sculpt.patch`, applied after the organic patch): the Sculpt tool (`SculptPanel` in `TopBar.tsx`, `sculpt` prop of `ModelViewer3D`) is the *person's* brush on a mesh shape: Grab, Build/Carve, Smooth, Flatten, size, strength, mirror, Finer surface. `SculptMesh` welds vertices that share a place, so seams do not tear; a stroke edits a plain preview geometry live and the viewer hands back ONE `onUpdateBody` on release (one undo step, via `onDragStateChange`). `bodySignature` includes the mesh object so the shape is rebuilt. The agent deliberately has no brush tool (the shaping is the person's; see the Core principle in CLAUDE.md). The person's stroke is a command (`sculpt_apply`, authority `person`: `ToolSpec.authority`, refused to the agent in `execute` and not in `cadSPECS`). **The command layer** (`autora-3d/src/core/commands.ts`, `engine.ts`, `autora-3d/patches/commands.patch`): `Engine.execute` logs every non-read call as a `CommandRecord` (name, who, ok, changed, revision, a short summary, and the model before and after, which is its inverse); a change the window sends (`setDoc(doc, "person")`) is logged as `person_edit`, described from the difference (`describeEdit`); `revertTo(n)` puts the model back as a new change; `onCommand` feeds `server/caddesk.ts`, which emits each as a `cad.command` event through `emitEvent()`, serves `GET /api/cad/:session/commands` and `POST /api/cad/:session/revert`, and the agent reads it with `cad_history_log`. Tests: `tests/commands-3d.test.ts` and the e2e case in `tests/e2e-cad.test.ts`. Test: `tests/sculpt-brush.test.ts`; verified in a real browser by a scratch Playwright run (stroke changes the mesh, one undo restores it).
  **Surfaces, hair and light** (`autora-3d/src/utils/surface.ts`, `utils/hair.ts`, `components/surfaceLook.ts`, `components/SurfacePanels.tsx`,
  `autora-3d/patches/surfaces.patch`, applied after the sculpt patch): a shape's `surface` overrides its preset's numbers (`resolveSurface`: roughness,
  metalness, opacity, transmission/ior/thickness, clearcoat, sheen, subsurface, glow; nine presets in `MATERIAL_PRESETS`, a preset chosen again clears
  them), a `pattern` the modeller draws itself (`patternPixels`: seeded, seamless tiles of wood, marble, speckle, fabric, scales, brushed, checker,
  dots, with relief) and pictures in three slots (`PICTURE_SLOTS`: `image` for colour, `reliefImage` as a bump map with a `strength`, `roughnessImage`
  as a roughness map; each a PNG/JPEG data URL, read from a named file by `runCadTool`'s `readPicture` so it never goes through the
  conversation; relief and roughness lie like the colour picture unless they have a `scale` of their own). Every geometry `buildBodyGeometry` makes is non-indexed with box-projected UVs (`addBoxUVs`, 100 mm a unit); a mesh whose GLB had a
  layout keeps `mesh.uvs` (welded per UV seam, dropped once the vertex count changes) and its base colour picture. `hair` is numbers plus the person's
  grooming `strokes` (a stroke with `mirror` is kept with its reflection, `mirrorStroke`, as one command); strands are grown from them, seeded, whenever the shape is drawn or exported (`growStrands`: area-weighted roots, capped at
  `MAX_STRANDS` and widened past it, falling down and away and kept outside the shape's box ellipsoid and the other shapes they reach (`Obstacle`s: an outline shape's
  box, a mesh shape's ellipsoid; the viewer's `growHair` regrows hair when one under it moves, and GLB export does the same), curl, frizz, locks), drawn as ribbons with a
  tangent for an anisotropic highlight, fur as alpha-tested shells (`furShell`). The viewer rebuilds only a material when only the surface changed; hair is grown by `growHair` once the model has
  been still for `HAIR_SETTLE_MS` (a slider moves freely, the old hair stays until then), only where its numbers or its surface changed,
  sharing `SCENE_STRANDS` between the shapes with strands, and fur keeps its layers under `FUR_VERTICES`; hair is never picked (`raycast` off) and hides in See through. `doc.look`
  (`scene_look`) picks the environment (`lighting`: the RoomEnvironment studio, or a sky dome for daylight, sunset, night, which is also the backdrop),
  exposure and the key light. GLB export writes the surface as glTF PBR with KHR transmission, ior, volume, clearcoat, sheen, diffuse transmission and
  emissive strength, the pattern as an embedded PNG (`encodePng`, stored deflate, no zlib) or the picture, a roughness picture as the
  metallic-roughness texture on a non-metal only (glTF reads metal from its blue; its own repeat as `KHR_texture_transform`), no relief (glTF has
  only normal maps), UVs with the repeat baked in, and hair as a
  `<name>_hair` node under its shape with `COLOR_0`, capped (`EXPORT_STRANDS` a shape, `EXPORT_STRANDS_TOTAL` a file; `hair: false` leaves it out); STL and OBJ carry the shape only. Pictures travel once (`src/lib/cadPictures.ts`): `CadWindow`'s save
  sends a picture the server holds as its key (`byReference`), the PUT route puts it back from the chat's `entry.pictures`
  (`restorePictures`; 409 with `missing` makes the window send those whole), and `settle` points every copy of a picture at one kept
  string (`sharePictures`), so the command log's before/after models and the window's undo stack share it. The window's cards (Material,
  Texture, Hair with the Groom brush, Light) show what the work needs and keep the rest behind More; Texture and Hair stand on the bar
  only once the shape has a pattern, a picture or hair (Material's foot opens them before that), and a card closes when its shape is
  no longer picked; the groom brush is a person-only command (`hair_groom`, authority `person`). Panacea's
  3D panels read and set the same numbers through `model.*` binds (`src/lib/panacea/apps/model.ts`: `FINISH_OF` mirrors the presets, held equal by
  `tests/surface-3d.test.ts`); a 3D panel moved somewhere telling offers the next one beside it (`suggestForApp` in `rules.ts`: glass offers
  Glass, a pattern Texture, hair Hair), through the same activity route as the canvas's own offers. Thumbnails show glass see-through, a
  pattern's colours and hair as a soft edge (`thumbnail.ts` `looks`). `node scripts/sync-autora-3d.mjs --specs` rewrites `server/specs/cad.ts` from the copy here while a patch is not
  upstream yet. Traps: a pattern's colour, size and relief need a pattern first, and the hair's numbers need hair on; clear glass is kept slightly
  tinted on screen (transmission at most 0.94, opacity 0.92) so it reads against the dark studio. Tests: `tests/surface-3d.test.ts`, `tests/cad-pictures.test.ts`.
  **Trying it: physics** (`autora-3d/src/physics/`, `core/physicsOps.ts`, `components/tryView.ts`, `components/jointMarks.ts`,
  `autora-3d/patches/physics.patch`, applied after the undo patch; why it is so: `intent/2026-12-25-3d-builds.md`): `Body3D.physical`
  is what a shape is really made of (`matter.ts`, the first 18 materials, and `materials.ts`, the grades, 95 in all: density, grip, bounce, or figures of its own, `fixed`), `doc.joints`
  what holds shapes together (`joints.ts`: hinge, slider, ball, fixed; stops, motor, spring, `follows`; `followShapes`, run by
  `settle`, moves a joint with its shape and drops it with it). `solidOf` gives any shape, exact or sculpted, as one closed solid
  with its volume, and as convex pieces only when asked (slow); `planOf` says which shapes are one moving part (a group, unless a
  joint works inside it; what overlaps); `World` writes that as a MuJoCo model (`@mujoco/mujoco`, Apache-2.0, its 6 MB wasm loaded
  only when something is tried) and steps it at 1 ms. The window (`createTryView`, driven by `ModelViewer3D`'s `animate`) and the
  agent (`physics_try` in `tryout.ts`, on the server) run the same `World`, so they cannot disagree. Trying changes nothing in the
  document: shapes are moved by their scene roots alone, and `leave()` puts the drawn matrices back exactly. A hand (`grab(part, at)`) works a part that hangs on a joint (`pulls`), and on a mechanism that stands loose the pull is answered on
  the part the rest hangs from, so it never drags the whole along; what is loose, or what a loose machine stands on, it picks up, held
  the way round it is. `grab(part, at, true)` carries a part off stood up, for a scene's `carry` step. While a hand is on a mechanism
  `yieldTo(part)` has all that drives it let go and stops it; `yieldTo(null)` gives it back. A change to the model goes on in the new world when
  the parts and joints are the same (`adopt`), and ends the try when they are not. Traps: MuJoCo's glue makes functions from text,
  which the frame's Content-Security-Policy refuses: `autora-3d/scripts/mujoco-glue.mjs` writes them out when it is built (and
  fails the build if that code changes), so the policy stays as it is; model numbers are z up and mm, the scene y up, the engine
  metres; `selectedBodyIds` may name a shape that has just gone (an undo), so a menu panel asks about `selected`. The engine is an
  estimate for stiff solids: it never says a thing is strong (that is the strength test, below). Tests: `tests/physics-3d.test.ts`, `tests/cad.test.ts`,
  `tests/ui-cad-piece.test.ts`.
  **Playing with it** (`physics/runs.ts`, `person.ts`, `body.ts`, `components/figure.ts`, in `tryView.ts`): a tap on a part `whatRuns`
  finds a drive for opens the ordinary right-click menu (nothing else appears); `World.spin` turns a joint that has no motor. `personFor`
  finds a seat, holds and pedals by name (`SEATS`, `HOLDS`, `STEPS`; a valve seat is no chair), `poseOf` works out the pose each frame, and
  `body.ts` bends the body, one skin in `bodyMesh.ts` ("Human Figure T-Pose" from mint.gg, CC0, chosen by the person; 19,192
  triangles). With no seat but a deck or a board (`DECKS`) they stand on it. Their fingers close round what they hold (`gripping` in
  `body.ts`). `worker` (`physics/worked.ts`) has them do the work: legs press the pedals round, arms work a bar that rocks, as hard and as fast as people do, unless the
  design's own scene says who pushes what. The agent sees the same person with `render {person}`.
  **Taking hold** (`physics/hand.ts`, `handMesh.ts`, `components/handView.ts`): a press held still (`TAP_MS`) on anything not bolted down takes hold of it, by mouse or
  finger (`TryView.takes`, so the phone's hold opens no menu there; a tap still does), and a grey hand closes round it: `takeHold` finds a bar or a flat in the triangles near the
  press, lets the palm down on it and closes each finger until it meets something. The hand is the WebXR Input Profiles' generic hand (Amazon, MIT: `autora-3d/scripts/hand-mesh-license.txt`),
  turned into `handMesh.ts` by `autora-3d/scripts/hand-mesh.mjs`. The hand and the figure look alike, grey and a little clear: both are drawn by `components/greyBody.ts`, and in a picture by
  `GREY` (`physics/body.ts`). `render {hand: "crank"}` draws it. A quick drag still works a joint at once, and on a loose thing turns the view.
  **Its own scene** (`project/live.ts`): what is tried in the window runs by the design's first scene (fire, forces, program, drives), on the `Player` that checks it, for as long as it is tried;
  with no scene, by its motors. After a hand has held it the scene begins again from where it stands. `ridden` puts somebody in from the start where the scene has them. Tests: `tests/hold-3d.test.ts`,
  which drives `createTryView` itself with no browser. On a mechanism of over 2,000 pieces the window's `World` is `light`:
  pairs in a closed ring of joints, or that follow one another (`guided`), are not tested for contact, which is most of the work (the
  radial engine: 230 ms to 66 ms for 10 ms of motion, the same angle to every digit). `physics_try` never is. Tests: `tests/play-3d.test.ts`.
  **Tyres** (`physics/tyre.ts`): `drumsOf` turns a round lined up with x, y or z into stacked cylinders, so a wheel rolls on its true round
  (MuJoCo cuts a hull to 64 corners, which sank it by millimetres). `physical.pressure` (bar) makes its contact as soft as
  `tyreStiffness` says, by its share of the model's weight; somebody in the seat is drawn, not weighed. Overlays on the ground in
  `places.ts` keep a `polygonOffset` factor of 1.5 at most: more paints the road over what stands on it. The sum: `design_calculate tyre`.
  **Looking inside, and where it is tried** (`autora-3d/patches/apart.patch`, applied after the strength patch): `aboutOf`
  (`physics/about.ts`) tells from the plan what the wheels are, which way they roll, whether it needs balancing, which part a rider
  would hold (`body`; never a wheel, which would then not turn) and where it would be at home; `createPlace` (`components/places.ts`)
  draws that place with pictures it paints itself (no files, so the frame's policy holds), at true size and picked by nothing.
  `ModelViewer3D`'s `sizeTo` makes haze, light, shadows, floor squares and how far one sees grow with the model from about 40 cm up:
  a thing smaller than that looks as it always did. The view goes down (`stoop`) so the sky shows, along with what rolls away
  (`onFollow`), and back on Stop unless the person turned it. `keepPace` draws coarser on a computer that cannot keep up.
  `apartOf` (`physics/apart.ts`) says how far each part goes: the part the others hang from stays, each comes off along its joint
  or the shortest way until its box is clear of all before it; `createApartView` answers the same calls as `createTryView`.
  A shape drawn on a wall can be cut and joined in the wall's own flat space (`onItsWall` in `core/ops.ts`). Tests: `tests/apart-3d.test.ts`.
  **The finish** (`autora-3d/patches/finish.patch`, applied after the apart patch): when nothing has moved for a moment, `createFinish`
  (`components/finish.ts`) draws the view up to 64 times (for about a second at most, so around a dozen without a graphics chip), each with the lamp elsewhere on a disc, a
  second shadowed light (`dome`) somewhere over the model, the eye less than a dot aside and, in a place, elsewhere on a lens, and
  shows the average: soft shadows, shade where parts meet, smooth edges, scenery out of focus. Anything that calls for a new
  picture calls `reset`, so moving costs nothing more; a picture that is kept (`ui_screenshot`) is finished too, for 1.5 s at most.
  `dome` is only visible in those drawings, so the quick view does not pay for it, and nothing is finished while a finger is down.
  `softSolid`
  (`utils/softEdges.ts`) shades a drawn solid's edges as a little rounded, for the view alone (`buildBodyGeometry`'s `soft`): never
  for what is measured, cut or exported, nor with a skeleton, which holds the plain solid's points. Tests: `tests/finish-3d.test.ts`.
  **How a material looks** (`autora-3d/src/utils/made.ts`): the finish `made` ("As made") reads the look from `physical.madeOf`: a row for each
  material (colour, roughness, metal, grain), a strong colour on a metal, wood or stone is paint, near black is a coat. `physics_set` puts a
  shape in it unless a finish was chosen; `wearMatter` does so for older models as they open, and Matte chosen by hand is therefore kept in
  numbers (`setSurface`). Metal is only as good as what it mirrors, so the studio's boards are in `utils/studio.ts`, read by the window
  (`surfaceLook.ts`) and by the pictures: change them there, for both. Costs held down for computers with no graphics chip: no clearcoat or
  transmission in any row (transmission draws the scene twice), one shared 256-dot grain picture, and `keepPace` in `ModelViewer3D` draws
  coarser while the view turns when a frame takes over 45 ms (490 shapes on a processor alone: 67 ms a frame, 133 before).
  **Pictures without a browser** (`autora-3d/src/project/picture.ts`, `png.ts`): the agent's `render`, and File, Render a picture
  (`utils/renderPicture.ts`: `fine`, 1920 x 1440, in 24 ms turns of the page's own thread through `renderSteps`). A dot whose four spots see the
  same triangle is lit once; shade comes from 32 small shadow pictures (128 when fine). Named sides are square on, so they can be measured by;
  other angles have a vanishing point. Pictures laid on a shape, hair, a pose and Take apart are not in it. Tests: `tests/looks-3d.test.ts`.
  **Testing strength** (`autora-3d/src/physics/strength.ts` and the files it stands on, `loadtest.ts`, `components/strengthView.ts`,
  `autora-3d/patches/strength.patch`, applied after the physics patch): our own small finite element solver, for one glued piece
  under a steady load. `cutUp` (`blocks.ts`) fills any closed solid, exact or sculpted, with blocks whose cuts follow its flat faces,
  each as full as the solid fills it; `elementOf` (`element.ts`) is one block as springs, with bending shapes (Wilson and Taylor) so
  one block through a plate is enough; `Springs` (`springs.ts`) joins them and solves by conjugate gradients with lumps of corners
  solved outright first. `StrengthTest.solve` puts the load on, finds what it stands on (the ground or the shapes under it), says
  when it would tip (by balance, before anything is solved), lets go of feet that would pull on the ground, and lets feet slide
  past what friction holds; it keeps the answer for one newton and for its own weight, so `at(newtons)` and `field(newtons)` are
  instant and the slider and arrow are live. The window solves with about 3,000 blocks, the agent (`physics_load`) with 5,000.
  `createStrengthView` answers the same calls as `createTryView` (`ModelViewer3D`'s `tryRef` holds either), hides the tested roots
  and draws its own bent, coloured surface; `leave()` shows them again, so nothing of the model is touched. Traps: how far the forces
  are from balancing says nothing about a long thin part, so `moves` stops on work done (it once stopped at half the bend); corners
  under the load and where it is held are left out when looking for the weakest, since stress there only measures the block size; a
  new solve bumps `turn`, and the old one throws `Dropped` at its next pause. Checked against beam theory in
  `tests/strength-3d.test.ts`: keep it within those bounds. **Buckling** (`buckling.ts`, `foldsAt`): the least load at which the
  solved part would bow sideways and fold, found from the stress the load leaves in it; `limitOf` is the lower of that and the
  material, and `holdsUpToKg`, the window's verdict and a saved stress test all use it. A thin round rod reads up to about a
  quarter high, since its section is cut into blocks.
  **A model as a design** (`autora-3d/src/project/`, `core/designTools.ts`, `core/designRun.ts`, `autora/useDesk.ts`): `doc.design.files`
  is the model written as files, and `desk.ts` is the one place that runs, keeps, compares, notes and draws from them, for the
  agent's `design_*` tools and the menu's Checks, Versions, Comments and Drawing (`deskPanels` in `autora/piece.ts`). `asDesign`
  gives a model that was only modelled its files without touching a shape, group or joint id. `checks.ts` is async: a wall is
  measured through the part (`physics/wall.ts`), a sweep moves the joints (`sweep.ts`: worked out for a tree of joints, MuJoCo with
  contacts off for a closed loop), and what cannot be worked out **fails** and says so; keep it that way, a pass must have been
  worked out. A version leaves out comments and results, so going back keeps the notes. The frame sends the model up when only its
  files changed too (`embed.ts`). `design_*` tools take time, so `core/agent.ts` refuses the result if the model changed meanwhile,
  and they are refused inside a batch. `drawing.ts` reads DXF and SVG: an outline inside another is a hole, SVG is turned over.
  These changes, like the air and temperature ones before them, have no file in `autora-3d/patches/`: a sync from upstream would lose them.
  Tests: `tests/design-3d.test.ts`, `tests/cad.test.ts`, `tests/ui-cad-piece.test.ts`.
- **Machines that work** (`autora-3d/examples/engine`, a four-stroke engine that runs on its own, is the test for it and what `design_get {example}`
  gives an agent; `project/examples.ts` names it). `autora-3d/src/calc/`: the engineering sums behind `design_calculate`, one `Calc` each (its needs
  with units, what it gives, checks, what it assumes); a new one goes in the file of its kind and is listed by itself. `project/makers.ts`: ready-made shapes
  (`make` in a part file), each worked out flat and set down along any axis; a slanting or turned one is a mesh, and the physics
  fills in a slanting one's holes. `physics/gas.ts`: one cylinder of burning gas, shared by `engine_cycle` and by scenes, where
  `project/machine.ts` pushes the pistons with it before every step (`World.before`, `effortOn`) and keeps the books of heat and work: they must add up.
  `project/clearance.ts` is "no overlaps": the physics never lets jointed parts or meshing gears touch, so only this sees them clash.
  `project/review.ts` is what `design_run` says was forgotten. The step is worked out from the design (`stepOf`: down to 0.25 ms for a light part
  on a strong spring, or an engine), so a scene with those takes several times as long. A cam or gear with a bore is cut into wedges
  for touching and pushes unevenly: leave the bore out when the shaft is the same part. What is still missing: `docs/GAPS-3D-MACHINES-2026-12-30.md`.
  Tests: `tests/machines-3d.test.ts`, `tests/calc-3d.test.ts`.
- **Any other machine** (`autora-3d/src/calc/`, `physics/chamber.ts`, `project/acting.ts`; what it closed and what is open: `docs/GAPS-3D-ENGINEERING-2026-12-31.md`).
  No machine is built in: only what never changes, in pieces. `calc/laws/` holds the laws as text (`"stress = force / area"`), each name with its unit and where the
  law holds; to add one, write it there, with a published answer in `tests/engineering-3d.test.ts`: units are checked when it is read, and it can be turned round, found, listed and asked for by itself.
  `project/formula.ts` reads formulas (units in five kinds, compiled to plain functions), `calc/solver.ts` picks which equation gives which name and solves the rings,
  `calc/sheet.ts`, `workout.ts`, `overtime.ts` and `best.ts` are `design_calculate {what: "work_out"}`, `calc/guides.ts` is `{what: "guide"}`: by what a machine does, never by its name. `physics/nature.ts` has air, gases, liquids, planets, threads.
  In a scene, `chambers` and `forces` are `project/acting.ts`: a chamber is its volume as a formula of the joints, and its push on each joint is pressure times how that volume grows with it. Liquids are
  solved together in one step (`LiquidChamber.together`); what is too light for the step is made as heavy as it can follow (`World.brace`). `physics/tied.ts` says which parts do not push each other by touching, since a joint already holds
  them: "no overlaps" still looks at their true shapes. `project/curves.ts` turns `{x, y, t}` into points. `design_get {example: "rotary"}` is all of it in five files.
  No propellants, explosives, weapons or guidance go in here. Tests: `tests/engineering-3d.test.ts`, `tests/any-machine-3d.test.ts`.
- **Whole machines, and new ones** (`autora-3d/src/calc/needs.ts`, `mechanisms.ts`, `plans.ts`, `project/plan.ts`, `closed.ts`): `plan.json` says what a thing is, what it must reach, and for each job its kinds bring which
  parts do it. `design_check` holds the design to it: a job nothing does is MISSING, a sum that fails or gas that nothing shuts in is WRONG, and for a real thing its figures are held against what was looked up. Jobs and mechanisms are
  elements by what they do; no machine is in there by name, and none is to be added. `project/forgive.ts` reads near misses in the files the way they can only be meant, and says so. Tests: `tests/works-3d.test.ts`,
  `tests/new-machines-3d.test.ts` (a petrol skateboard and an arm-and-leg bike, which are fixtures of the tests and nowhere in the app).
- **Electronics** (`autora-3d/src/project/electronics.ts`, `boards.ts`, `program.ts`, `brain.ts`, `sketch.ts`): `electronics.json` says what is sensed, moved and told by hand, and the program's lines; pins, volts, fuse, wires and the
  shopping list are worked out, `brain.ts` runs the program with the moving machine, and `sketch.ts` writes the same program for the real board. `boards.ts` holds parts sold by name, with their datasheets' figures; any other can be given in the
  file. Worked out truly: the circuit, the battery's sag, a sensor's fineness and lateness. Simplified: a brushless motor is a plain one, a servo or stepper holds its place, radio is a delay and a loss, and there is no electrical noise. Test: `tests/electronics-3d.test.ts`.
- **What joints carry, and wear** (`physics/world.ts` `feel`, `physics/bearing.ts`, `calc/wear.ts`): after every step the world reads what each joint holds (`bears(id)`: now, mean, the most, and which way
  on its first part as it was drawn). Scenes expect it (`load of <joint>`), `physics_load` (`from_joint`) and a saved test (`from: {scene, joint}`) take it as their load, and the window's Strength offers it after a try. The pin a load comes through
  does not hold the part as well. A joint's `bearing` sets how it rubs from that load and its speed (Stribeck); a joint that closes a loop has none of it. A rider is a weight welded to the seat's piece (`WorldOptions.riders`). `wearOf` is the one fatigue sum, for `design_calculate` and for strength. Test: `tests/forces-3d.test.ts`.
- **Form and Machine** (`autora-3d/src/autora/way.ts`, `core/starts.ts`): one tool, two ways in. `wayOf` works out which from the pick, then the model, unless `doc.way` holds the person's word; `piece.ts` leaves out the other way's entries
  (never what the model already has), and `CadWindow.tsx` `OWN_DEFAULTS` orders the icon row. A new tool belongs to one way or to both: say so there. `starts.ts` has the clay, `toClay`, and the ready-made parts a person can add, made by `project/makers.ts`. Test: `tests/way-3d.test.ts`.
- **The solid core** (`autora-3d/src/utils/manifoldBoolean.ts`, `utils/outline.ts`, `utils/fine.ts`, `utils/bodyGeometry.ts`): sizes are kept to 0.0001 mm (`fine`, never a rounding of your own). A round is a true arc with as many
  pieces as its size needs (`arcSegments`); files from before are mended on opening (`withTrueRounds`). Every exported solid function runs inside `tidy`, which frees the solids it made: they live in WebAssembly memory, which nothing else frees, so a
  new one must do so too, and `keep` what outlives it. A lid the quick way leaves open is made again by the solid engine (`extrudeSolid`). A cut that meets nothing fails and says so. Test: `tests/solid-3d.test.ts`, random models against
  their exact volume (`SEEDS=1000` for a long run) and a memory limit.
- **Heat, X-ray, section, circuits, filling, graphics.** `autora/section.ts` cuts the model open as each frame is drawn (`createCutter`), so it holds when a material changes; never set clipping planes elsewhere. `physics/warm.ts` cuts the model into blocks (`blocks.ts`) and works out how hot each gets; `physics/seeThrough.ts` and `components/scanView.ts` are the X-ray, `project/xrayPicture.ts` the agent's
  own picture of it; `autora/scanMenu.ts` is their menu. `physics/circuit.ts` works the circuit out as circuit programs do (`Doc.circuit`; `core/circuitOps.ts` changes it), and drives joints through `World.wind`. `core/fillOps.ts` puts a liquid in a vessel:
  it is weight grouped with the vessel, and nothing flows. `components/quality.ts` holds the ten graphics steps and the pacer that goes up and down them; a step may make a shape plainer, never leave it out. Flames, sparks and
  moving liquids were tried and taken out on purpose (2026-12-31): they cost speed and answer nothing an engineer asks. Test: `tests/works-3d.test.ts`.
- **Small mechanical work** (`autora-3d/examples/watch`, a geared pocket watch, is the test for it): sizes given as numbers go to 0.1 mm
  (`MIN_GIVEN_*`), drawing by hand keeps 2 mm. A train of joints that only follow each other is swept exactly until its slowest wheel has gone
  round (`geared` in `sweep.ts`). A round shape with a hole on a hinge rolls as a plain disc in the physics, unless it is a housing (`holds` in
  `physics/plan.ts`): a disc there fills the inside and jams what is in it. A motor's `strength` also sets its rotor's weight, so size it to the work.
- `server/studio.ts`, `server/specs/studio.ts`, `src/lib/studio/`, `src/components/StudioWindow.tsx` + `src/components/studio/`:
  **Autora Music**, the music window, and the agent's `studio_*` tools. A song is tracks of clips of notes, in beats
  (`src/lib/studio/model.ts`: plain JSON, no DOM/React/Node, imported by the server *and* the page, so there is one idea of a valid
  song; `normalizeProject` repairs anything that arrives, the generators `chordNotes`/`bassNotes`/`drumNotes` and the chord reader
  `detectChord` are pure and seeded). One song per chat lives in `studio.ts` (kept as `studio-<session>.json`, removed with the
  chat). The **sound is made in the browser** (`lib/studio/engine.ts`, Web Audio: oscillator and noise instruments, a mixer, a
  `Transport` that schedules ahead of the clock, `bounce()` to a 16-bit WAV with an `OfflineAudioContext`), so the server cannot
  play or render: the three things that need a browser (`play`/`stop`/`seek`, `export`) are *commands* to the open window
  (`command()` -> `studio.command` over the socket -> the window claims it (`/claim`, first tab wins) -> `/reply`; export puts the WAV
  to `/deliver`, which saves the artifact). The window says it can take commands with `/ready`; a command to a window that never
  does fails after 20 s with a message rather than hanging. Editing: the agent's tools change a copy of the song and `commit()` it
  (`by: "agent"`, `rev++`); the person's edits are saved by `useSong.ts` (`PUT /doc` with the `rev` they last saw: **409 when the
  agent has changed the song since**, so a save never undoes the agent's work unseen; the window then puts the two changes together).
  The window loads the agent's change, lights the clips it touched (`touched()`), and puts the old song on its own undo stack, so
  Ctrl+Z takes any agent change back. While a note is being dragged
  (`hold`) an agent change waits for the pointer. `focus` (the clip
  open in the editor) is posted to the server so "this clip" means something to the agent (`studio_look`, the turn note). The
  agent cannot hear: `studio_look` adds `review()` observations (empty clips, notes outside the key, no bass, volumes far apart).
  Per the core principle the agent writes *scaffolding* (`studio_make`: chords, a bass that follows them, drums) and fixes technique
  (quantize, levels, transpose); a melody is written only when asked (then `studio_make kind: melody`, `melodyNotes`
  in `model.ts`: a seeded, in-key draft, so the same seed is the same tune and another seed another draft; the
  person edits it), and `studio_open new` refuses to throw away a song with notes
  without `replace: true`. Traps: the playhead (`--ph`) and the meter (`--lvl`) are painted straight onto the window from a
  `requestAnimationFrame` loop, so nothing re-renders for them; never animate a clip's `background` (Chromium interpolates
  `color-mix` against a translucent token through colours off the palette: the flash is an overlay); a browser holds sound back
  until a tap, so `studio_play` reports `blocked` rather than pretending; the phone shows it as the `studio` kind in the pinned view
  (`stage.ts`), and `.stage-body[data-active="studio"]` is not height-limited. Tests: `tests/studio.test.ts` (theory, tools, wire),
  `tests/e2e-studio.test.ts` (a real turn), `tests/ui-studio.test.ts` (a real browser: draws, plays, bounces a WAV and checks it has
  sound, an agent change lights up and undoes).
- `server/panacea.ts`, `server/specs/panacea.ts`, `src/lib/panacea/`, `src/components/PanaceaWindow.tsx` + `src/components/panacea/`,
  `server/projectbook.ts`: **Panacea**, the single workspace (design and plan: `docs/PANACEA.md`).
  `src/components/PanaceaWorkspace.tsx` hosts the scene and has no bar of its own in the app: Follow and the Learn switch sit in `App.tsx`'s header (`.top-work`), and blank work starts from New in the canvas's right-click menu. It draws one `PanaceaWindow` per chat (`key={sessionId}`): a canvas, its camera and what was put away belong to one chat, and kept across two they showed the next chat's work off screen and saved the last one's as its own (`tests/ui-chat-switch.test.ts`).
  There is no mode selector or exclusive pane: `panacea/Board.tsx` renders every native surface and hosted engine card under
  one world transform. `workspaceScene.ts` gives hosted contents stable identities even when other work is inserted.
  The viewport-level right icon dock jumps the camera, Zoom out is anchored, and Show all work fits native/engine bounds together.
  All engine surfaces stay mounted and no jump hides one. The whole scene comes up when the chat is first shown, or when a turn runs (`canvasUp` in `App.tsx`), so a page opened by its address does not load the last chat's editors. `panacea/workspace-camera.ts` owns the checked camera math;
  `frameCoordinates.ts` applies the camera scale to engine cursor reports and prevents off-camera hand consumers claiming work.
  `src/lib/workspace.ts` maps capability ids to their context and phone file-kind aliases. Retained Office, PDF, video, music,
  3D, game, photo, app and browser engines run inside that shell alongside the native Canvas; their models, APIs, hand-work
  handlers and sandboxing are not replaced. `panacea/ConversationFlow.tsx` hosts the original Thread and composer beside the scene
  (on a desktop a column of the page, `.is-docked`, set into its left from the header to the foot (S-C3d): `flex-basis` `--flow-size`, the width the person pulled its seam to (`ResizeHandle`, `CHAT` in `lib/panes.ts`, kept per browser) or 22% of the page between 360 and 480 px; with no room for two
  columns, a window under 1180 px that is taller than wide (`useAtFoot`), it stands along the foot, `.is-at-foot`, and its height is pulled. Nothing on it may filter, transform, contain or clip: a maximised card in the thread is `position: fixed`; a glass sheet floating over the foot of the canvas on a
  phone at three heights (its strip; half; full: `sheetHeights`), moved by swipes on its left half only, which never scroll (every move there is claimed from the first), the right half only scrolling the list; it always lies over a canvas that keeps its size (`data-gliding` while it moves; when it settles it sends
  `SHEET_MOVED` and tells the dock `--flow-sheet-h`, and the board frames the work again in the room above it).
  **Its movement is all `sheetMotion.ts`** (the finger, the glide, the settling; React renders nothing in a move). Traps, each once a bug: a custom property written on the sheet or its parent
  is inherited, so every message is styled again (a glide got 2 frames on a phone): write on the element that reads it and register it `inherits: false`; a rule under `[data-gliding]`, `.is-collapsed` or `.is-full` that ends in `> *` does the same,
  as do `visibility` and `inert` on the history (it is folded by `content-visibility`); a mask or a clip on the sheet, its column or a bubble takes its shadow away, so only the list's own box clips; the list is laid out once a move at its tallest
  (`--flow-glide-h`), the steps once (`data-steps`) and then slid by transform; and every resting height is worked out before the move, so a change to the sheet's padding or to what stands in its foot goes in `measure()` too. `tests/ui-phone-sheet.test.ts` looks at every frame.
  It keeps complete history mounted when a phone's sheet is retracted (canvas only; a desktop's column never retracts) and
  attaches TODO above the entry. `lib/frameCoordinates.ts` `workViewport()` is the room work is framed and opened in: the board less the strip a piece's handle stands in and, while the dock stands at the side, less the dock's band.
  **A maximised piece** (S-W4, `Canvas.full`, set with `fillRoom` in `canvas.ts`; one at a time) keeps its own place and size: `useFilled.ts` draws it over the whole board, edge to edge (a photo in its own shape, as large as fits), measured with a `ResizeObserver`, so it goes on filling it as the conversation is
  pulled, the menu folds or the window is resized, and forgetting `full` is all that Restore does. A jump, a piece the person opens and Autora's own new piece take that room instead (`bringIn` in `Board.tsx`), and Show all work gives it back; Follow never takes away a piece the person maximised (`theirs`).
  Nothing of the canvas stands over it: its handle is drawn in the app's header (`headerSlot.ts` finds the slot, `PIECE_BAR_SLOT` in `lib/workspace.ts`, and keeps the chat's name clear of the piece's corner; `PieceHandle.tsx` `bar`; a drag from there still takes the piece out, which is why
  `followPointer.ts` follows a press whose element leaves the page), and the dock (`WorkDock.tsx`) is tucked behind the right edge with a tab. An editor's frame hears the pointer instead of the page, so a clear pane (`.pw-dock-away`) catches its first move over the work and puts the dock back.
  **The header gives way in steps** (`lib/rowfit.ts` `useRowFit`): it holds more than a narrow window has room for, so what matters least goes first, one step at a time (`data-gives-way="n"`; the theme switch and the cost, then the pills' words, then the model's name), worked out from the real widths, never from fixed breakpoints. Two separate measurements that each switch
  something in one row can trade places for ever (React stops the page at its update limit): keep it one ladder. `lib/lasting.ts` says "Saving…" only for a save that lasts, as each small change saves and the word would push the row about.
  A canvas from before 0.9.513 kept the size it filled and the box it had (`was`): `readWindows` and `filledBefore` read it as it was meant. On a phone the piece in hand fills the room between the header and the message box without being asked (S-F1a, `tests/ui-phone-fill.test.ts`): that is `filledHere`, this page's alone, so a computer with the same chat open does not follow it, and Maximise and Restore are about the same card.
  What a phone is, is one question in `src/lib/screen.ts` (`SCREENS`; `@media (--phone)` is written out by the `autora-screens` step in `vite.config.ts`, so a stylesheet read without the build has no phone in it). A phone held on its side is still one (`--sideways`, `useSideways()`, `tests/ui-phone-side.test.ts`): the open conversation is a column at the left (`.is-beside`, its width told to the board as `--flow-side-w`) and covers nothing, folded it is one row, and while the keyboard is up for the work the header and that row step aside (`19-phone-tools.css`). It goes by the screen's size, not the page's, so a tablet with its keyboard up stays a tablet.
  `phoneRoom` (`lib/frameCoordinates.ts`) measures the room with the sheet folded and the keyboard down and keeps it, so a conversation opened over the work or a keyboard up for the message box resizes no editor. A live or pinned panel needs the canvas beside its piece, so `alone()` is false until it is put away. On the canvas several pieces are drawn at the size kept with them, one alone at the phone's. Tests: `tests/ui-maximise.test.ts` (the header at every width too), `tests/ui-chat-column.test.ts`.
  **Where a piece goes and how large.** `openingSize.ts` is the size an app's piece opens at (whole, with its handle, in the room there is; a page no wider than it grows, a deck in its slide's shape); `placeFor`, `nearestFree` (`canvas.ts`), `freePlace`, `tidy` (`windows.ts`) and `dropBox` (`drop.ts`) keep `HANDLE_ROOM` (`grid.ts`) free over a piece for its
  handle, so nothing lands on its neighbour's. Zoomed far out (`.pa-board.is-far`) a piece at rest is just its name, and the one pointed at or worked on comes over the one above it (`tests/ui-panacea-far.test.ts`).
  **Animations** (kind `animation`, `tests/animation.test.ts`, `tests/ui-animation.test.ts`): `src/lib/panacea/anim.ts` is the model (actors,
  their moves, every change a function that gives a new state or says why not; the page and `panacea_animate`, `server/panaceaanim.ts`, use the
  same ones), `figures.ts` poses and draws a figure at a moment as plain shapes, `animFilm.ts` paints them on a canvas and records the film. A
  foot that is down is worked out from where it landed, never from the body, so it cannot slide whatever the move's length; the hips are lowered
  until it is reached. What the page draws is shapes on a canvas, never markup from the file. The window is `AnimView.tsx`, its menu
  `animMenu.tsx`, its files `animFiles.ts`. OpenCut reads clips with `alpha: true` (`opencut-editor/overlay/web/services/video-cache/service.ts`), without which a see-through clip is black.
  **Live links.** `src/lib/panacea/joins.ts` names a link and `accepts.ts` says which pairs there are; the server writes the receiver's file:
  `server/officejoin.ts` (a sheet's table into a document or deck), `joinedslide.ts`, `linkedwork.ts` (a photo, a document's words), `linkedpdf.ts`. The
  words are the source's and are put back when changed; how they look, their size and their place are the person's, so a new version is written into
  the table, box or picture that is there (`keeplook.ts`), and afresh only when that cannot be done. Values read as the sheet shows them
  (`cellformat.ts`). A file is rewritten only when the words differ, or an editor's own save would start the next one. The line between two pieces is
  drawn by `src/lib/panacea/linkLine.ts`, sized to the gap it is in.
  `src/lib/steps.ts` contracts all tool/output/file activity in chat and lifts nested browser questions/permissions out of folds;
  there is no Activity work card. The native canvas model is pure and shared
  (`src/lib/panacea/`: no DOM or Node types, imported by the server and the page): `atoms.ts` (the pieces), `recipe.ts` (the
  rulebook `checkTree`, `fingerprint`, `generalize`), `kinds.ts` (the registry of surface kinds: each kind's parameters,
  actions, size, shape (`box`) and words; **a new kind is a new entry there**, and `Record<SurfaceKind, ...>` in the window
  and server names what else must learn of it; plan: `docs/PANACEA-ENGINE.md`), `surfaces.ts` (what the image and data each
  publish, tables: `tableFrom`, `filteredRows`, `aggregate`; a cell keeps what was written, `cellWriter`: 007, 12%, $900, a word among numbers; `tableName` calls a pasted one by its columns), `canvas.ts` (the document, `normalizeCanvas`, placement `placeFor` / `nearestFree`, `refocus` /
  `fade` / `restore`, values), `library.ts` (180 built-in recipes, `instantiate`, `searchLibrary`), `oldDoc.ts` (reads a native document left on an older canvas, to turn it into Markdown for Pages; the document engine was removed on 2026-12-12), `board.ts` (the board: cards, links, Autora's questions, who writes, tidy and the Markdown outline; pure; drawn by `components/panacea/BoardView.tsx`; `tests/panacea-board.test.ts`), `rules.ts` (
  `addSurfaceTo` (a surface arrives alone, S-A1), `placeRecipe` / `placeComposed`), `profile.ts` (what is learned; the project strip and its phases were removed on 2026-12-12, S-X5: plans live in the chat's to-do list). One canvas
  per chat lives in `panacea.ts` (`panacea-<session>.json`, removed with the chat; `forgetSession` calls `dropPanacea`); the library
  of learned recipes (`panacea-library.json`) and the profile (`panacea-profile.json`) are one per install. The wire is Music's:
  `PUT /doc` with the rev seen (409 when the agent changed it since), `panaceadesk` state and `panacea.command` over the socket
  (`hand`, `render`, `chart`), `/claim`, `/reply`, `/ready`; plus `/activity` (what the person did: the turn note, presence, the
  profile; nothing is offered back, S-A1), `/use` (a panel's first use: a composed one joins the library), `/import` (a dropped
  file kept as an artifact and read), `/deliver` (PNG, JPEG, SVG or CSV from the window), `/keep` (Save), and the library and
  profile routes. Traps: the image is drawn by WebGL in the page (`imagegl.ts`), so only the window can render an export; a
  chart's SVG is written with its colours inlined (`standaloneSvg`); a native piece's controls are in its right-click menu
  (`SurfaceMenu.tsx`), whose groups come from `pieceControls.ts` (`controlGroups`, each parameter in one place) and are drawn with a transient panel (marked touched, so no /use learning);
  **the page's menus** (`BoardMenu.tsx`, and the picker `Summon.tsx`) stand in the browser's top layer (`topLayer.ts`: `popover="manual"`, so no `z-index` or clipping of a piece, the header or the conversation is over them; a raised element's containing block is the window, `Floating.tsx` places it over its host). `menuPointer.ts` tells a pointer the person moved from
  one the menu came up under: only a moved one lights a row, and a group opens after a rest of 90 ms, or 280 ms while another is open, so crossing rows on the way to a group's entries does not close it. The keys that work in it are `data-keys`; a quick icon is found by `data-icon` (its accessible name also says why it is there, S-M2b) (`tests/ui-menu-pointer.test.ts`);
  the dock's Pieces list (`DockPieces.tsx`, over four pieces) and anything else that opens out of the dock is drawn on the page itself, since the dock scrolls and would cut it off; the board never scrolls (it pans by its view;
  `onScroll` resets), or a `scrollIntoView` would shift its chrome; a panel's height is estimated before it is drawn
  (`estimateHeight`), and the board pans to show a new panel measured as drawn. `projectbook.ts` keeps each project folder's
  notebook (a note per chat, written at the end of a turn in `server.ts`; attached with the folder in the message route).
  **The capability table** (`server/capabilities.ts`, `tests/capabilities.test.ts`): the seven hosted editors as data. Add an editor by adding a row, and the test names every other table that is not yet in step (the family in `toolload.ts`, the manual in `handbook.ts`, `loadable()`, the workspace mode, the desk).
  **The window handshake** (`server/handshake.ts`, `tests/handshake.test.ts`): `createHandshake()` is what every editor uses to hand a call to its window: `offer` (push with an id, again every `resendMs` until claimed; `claimMs` for "nobody took it", `replyMs` from the claim, `totalMs` from the offer; a timeout is a made-up reply, `UNTAKEN` or an error), `claim` (the first to ask wins once; `info` goes back with it), `reply` / `fail` (the window's answer; Music, Panacea and Video accept one that was not claimed first, `unclaimed: true`), `cancelAll` (the window or chat closed). Used by `caddesk.ts`, `photodesk.ts`, `pdfhand.ts`, `officehand.ts` (the `*/hand/claim` and `*/hand/reply` routes) and `studio.ts`, `panacea.ts`, `opencut.ts` (`command()`). A new editor's server half is `createHandshake()` plus its two routes.
  **When no window came up** (`server/windowseen.ts`, `tests/windowseen.test.ts`): Music, Video and the canvas do some steps in the person's browser and wait with `waitStarted`. It tells a page whose editor did not start (a fault, logged) from a chat open in no browser, as in a scheduled task: not waited out, not logged, and the agent is told to do the rest and leave that part for them.
  With the chat open on several pages `claim` takes the asking page's id: the page that did the last call, or that the person worked on last (`prefer`), has 900 ms before another may take one, so a run of steps is done in one editor and not half in each.
  **One chat on several pages** (a phone and a computer, two tabs: `src/lib/page.ts`, `server/frompage.ts`, `tests/frompage.test.ts`, `tests/ui-two-pages.test.ts`, one case for each kind of piece): every page holds the whole canvas, song, model, picture, game, video or document and saves it whole, so a page that did not follow wrote its old copy over the other's work. A page has an id (`pageId`), sent with every save and claim (`asPage`, or `?page=` in a frame's address). The server signs the change with it (`sign`, just before the commit), the window's state carries it (`from`), and every other page reads the document again (`madeElsewhere`). A save says which revision it was made from; one that would undo another page's work, or Autora's, is refused (`stale`, 409 with `why`) and the window says whose change is there instead (`overtaken`). A page sends what it was in the middle of before it follows, so that is refused and said and not dropped in silence. Revisions of the canvas, Music, 3D, Images and Games are kept on disk with the document (`revToKeep`, `keptRev`), so a page open across a restart (every update is one) goes on from where it was; the first change after a start skips a thousand (`nextRev`, `moveOn`), because a page may hold one the server had not written when it fell. Video's and Office's start at the clock. What each does of its own: Video compares projects without what only the view changes (`src/lib/opencutWork.ts`) and follows in place (`opencut-editor/src/autora/follow.ts`); a deck is shared live in its engine, a workbook is not (`server/officeengine.ts`); each page's PDF editor has its own working copy and hears only the answers to its own requests, which every page numbers from 1 (`server/spectra.ts`), and is opened again once the other page pauses (`src/lib/pause.ts`). A new piece that saves whole needs all of it, and a case in `ui-two-pages` and in `ui-offline`.
  **Two changes made at once are both kept** (`src/lib/together.ts`, `tests/together.test.ts`) for the canvas, a song, a 3D model and a game: a page keeps the document as it was at the revision it knows (`agreed`; in Games `baseline`), and when its save is refused, or the document moves on while something here is not sent yet, it reads theirs, puts both changes on what both began with and saves that. Things in a list are told apart by id (a game's by uuid or name). Only where both changed the same value does the other's stand, and only then is it said. A game is opened again only once the hands have been still for a moment (`HANDS_MS` in `bridge.js`), and theirs is first written as the editor writes a game (`asWrittenHere`), or every default it fills in would look like a change. Pictures and videos cannot be put together like this: theirs is taken, and it is said.
  **No connection** (`src/lib/away.ts`, `tests/ui-offline.test.ts`, one case for each kind of piece): a window's saves go through `useAway`, which sends each again until Autora answers, always with what is newest by then, and says "Not saved yet" on the handle after 2.5 s; an answer that is not Autora's (a proxy's 502 while it restarts) counts as none. Games does the same inside its frame (`through` in `AutoraStorageProvider`). A call that must not be done twice goes with a name, and is answered once (`server/once.ts`: Office and the PDF). In a test, a bare helper page is `/api/artifacts`: any address Autora does not know is the app, with the last chat's editors open behind it.
  **Autora is stopped** (every update; `server/stopping.ts`, `server/later.ts`, `tests/later.test.ts`): from the first moment a change is answered 503 in plain words, which a page takes for "nobody there" and sends again to the Autora that comes up; before, one taken in the seconds of closing down was answered as kept and went with the process. What had arrived is finished, each deck with changes its file has not is saved (`saveOfficeEngines`), and every write that waits a moment is made (`writeWaiting`). A new delayed write goes in a `Later`, not a bare `setTimeout`, or a restart loses it.
  **The caret is the person's** (`src/frames/caret.js`, `tests/ui-caret.test.ts`, one case for each kind of piece): a frame takes it only while it has it, or as the person presses in it. Games and Images focused their page as they opened and the PDF as it was drawn anew, which took it out of the message box in the middle of a sentence. The script runs before those three editors' own; what an editor asked for meanwhile gets the focus when the window gives the frame its own (`frame.focus()`, as a menu closes). So a window that wants the caret inside its frame says so with `frame.focus()` and does not count on the editor. Documents, Sheets, Slides, 3D and Video never take it by themselves; the test says if a change makes one do so.
  **Old native documents** (`src/lib/panacea/oldDoc.ts`): the native document is gone (S-X10, decision 2 of 2026-12-12). A canvas saved with one still holds its ProseMirror tree; `retireDocuments` in `server/panacea.ts` turns it into Markdown with `toMarkdown` the first time the canvas is read, keeps it in Artifacts and opens it in Pages. Test: the retire case in `tests/panacea.test.ts`.
- `spectra-editor/`: Spectra-PDF's renderer (github.com/jasonulbright/Spectra-PDF), the PDF window's
  editor, built by `spectra-editor/vite.config.ts` into `dist/spectra-editor/`. **Its source is not in
  this repository**: `scripts/prepare-spectra-editor.mjs` (run by `npm run build` and `npm run lint`)
  copies the upstream renderer sources from the commit in `spectra/PIN.json` -- the same pin as the engine -- into
  `spectra-editor/src/renderer/` (gitignored) and applies Autora's changes: `overlay/renderer.patch`
  (three of Spectra's files: `App.tsx` brings the opened document to the front, `i18n.ts` loads other
  languages on demand, `index.tsx` installs the shim and `autora.css`) and the files in
  `overlay/renderer/`. Edit the overlay, never the fetched copy; a different Spectra commit is a deliberate act, not an update: a new sha in the
  pin and a patch that still applies. It is a Tauri app, so its six `@tauri-apps/*` imports are aliased
  (vite and `tsconfig.json`) to `spectra-editor/src/autora/` (Autora's own shim, answered over
  `server/spectra.ts` and `server/spectra/commands.ts`). Its Python engine is `spectra/PIN.json` ->
  `scripts/build-spectra.mjs` -> `server/spectra/engine.ts`. It runs in a frame sandboxed without an
  origin (`components/SpectraWindow.tsx`) and talks to the page by `postMessage`, to and from Autora's origin only
  (`location.origin`, never `"*"`); the page is served with `frame-ancestors 'self'`, since another site framing it would set
  no sandbox and be the parent it obeys (`tests/editorframes.test.ts`, the same for the video and Office editors). Only English is in the
  page; the other locales are files fetched on demand (`locale-loaders.ts`), and the metadata worker is
  built without them. `npm run typecheck` checks the renderer and the shim together.
  The pages' size (`DocumentView.tsx` in the overlay, on `src/autora/column.ts` and `zoom.ts`): every row is as wide as the column, a page on its
  side too, and the column as wide as its piece until the person zooms (wheel, trackpad, two fingers, keys). `zoom.ts` lays out with `flushSync` and
  sets the scroll in the same frame, so what is under the pointer stays. It says the place to the page (`autora:spectra:view`), and `SpectraWindow`
  gives it to the next frame when a reload is of the same document (`Desk.doc` in `server/pdfdesk.ts`: a changed file has another name). The sharp
  picture over a page is laid out in shares of the page, half a window more than is seen, and drawn again when a scroll comes to rest outside it
  (`onRest`). `fingers.ts`: one finger scrolls unless the tool in hand is drawn by dragging (`data-finger`, `touch-action` in `autora.css`), a tool
  put down by a press waits for the tap, a second finger or an opening menu lets go of what the first began. Tests: `pdf-column`, `ui-pdf-zoom`.
  Dark pages (S-W1a): `src/lib/scheme.ts` says the theme, `src/lib/darkPages.ts` whether pages are dark (the theme, until the person's switch),
  sent to the frames as `--autora-pages`. `src/lib/darkPaper.ts` is what dark paper is: one colour (`--dark-paper`), a change of colours that keeps the
  hue, photos drawn back as they are, a page dark of its own left alone. It is used by the PDF editor (`spectra-editor/src/autora/paper.ts`, hooked in
  `raster.ts`; marks laid over a page go through the same change as an SVG filter, `#autora-dark-ink`) and by the server for a phone's pictures of
  pages (`server/pdfrender.ts` `{dark}`, kept as `<n>.dark.jpg` by `officepages.ts`, asked for with `?paper=dark`; not for a deck). It must stay
  self-contained: the server runs it as text in its own page. Tests: `dark-paper`, `ui-dark-pages`.
  Saving, as the port answers it (`server/spectra/commands.ts`): `save_as` is Save (the working copy over the document);
  `publish_page_commit` / `abort_page_commit` / `acknowledge_page_commit` are Spectra's page-commit transaction
  (`src-tauri/src/page_commit.rs`: stage over working copy with a snapshot, all or none; "Apply changes" and "Fill N fields"
  stop dead without a `committed` reply), and a commit of the document's working copy is reported to the desk, so it follows
  the editor as the person works. Only writes to the document itself count as a save (`isShown`): the editor writes scratch
  files too. `documentPath()` is the file the desk last handed over (`entry.file`), not the first PDF in the folder.
  An applied change goes into the document's own file too, not only to the desk, or the window opened again showed the older one.
  **Saved as you go** is `spectra-editor/src/autora/keep.ts`: marks, notes and page changes live in the renderer's memory until its
  Save, and that Save drops its undo steps, so it is never pressed for the person. A second after the last change `keep.ts` builds
  the document as it stands (`planCommit`, `buildCommitBytes`) and writes it, leaving the renderer's state alone. A signed PDF or
  one opened with a password is not written that way (`autora:spectra:kept {ok: false}`: "Not saved", and Save asks). Once the agent
  has changed the PDF, a window that has not opened it again may not write (`superseded` in `server/spectra.ts`).
  **Files in and out** (`server/spectra/handover.ts`): Spectra asks a desktop's file dialogs for a place to write. The answer is a
  fresh folder under the window's own (`promiseFile`, `promiseFolder`), and what a command leaves there once it has worked is kept
  in Artifacts (`step`, `ctx.keep`; several files as one zip) and named to the window (`autora:kept`). A window is one document's:
  what Spectra would open as a second tab goes the same way (`keep_results`, `src/autora/results.ts`), and its start page (Home) and
  "No documents open" are never drawn in a piece (`overlay/renderer/autora.css`, `NoPages`): a file that does not open is said by the
  window around it, with why and another try (`ownOpened`, `.pdf-missing.is-over`; `tests/ui-pdf-open.test.ts`). Its "choose a file" commands
  are answered by the page, not the server: `src/lib/pdfPicks.ts` is the table, `usePdfPicks.tsx` the picker, and
  `POST /api/spectra/pick` lends the editor the file, from Artifacts or the device (`picked/`, cleared with the window); a Word file,
  sheet or deck picked for its pages (`pages` in the table, `&as=pages`) is laid out by `officerender.ts` first. **What it says**: every string of
  its catalogue goes through `src/autora/in-words.ts` (sentence case, one spelling, panes called as their menu entry, `OURS` for the
  rest), with `wording.ts` over it for what was about a desktop; `tests/pdf-words.test.ts` holds both to the catalogue. **Preferences** is
  Autora's own page (`src/autora/preferences.tsx`) of the settings that do something here. Its log of
  operations is replaced by one line for slow or failed work (`src/autora/operations.tsx`). Ghostscript and Tesseract are in the
  image for its engine; LibreOffice (560 MB) is not.
  Search with `--glob '!spectra-editor/**'` unless the task is about it.
- `opencut-editor/` + `server/opencut.ts`: **Autora Video**, OpenCut's editor (github.com/opencut-app/opencut-classic, MIT) in
  a window beside the chat. The linked `opencut-app/OpenCut` is mid-rewrite and has no editor yet, so the pin
  (`opencut/PIN.json`) is the classic repo, which does. Built like Spectra's: `scripts/prepare-opencut-editor.mjs`
  (run by `npm run build` and `npm run lint`) copies `apps/web/src` from the pin into `opencut-editor/src/web/`
  (gitignored; less the site, blog, sign-in, API routes, its own tests and the transcription worker) and lays
  `opencut-editor/overlay/web/` over it -- **whole files that replace OpenCut's own at the same path**, not a patch
  (storage adapters, the header, the transcription service, a few stubs). Edit the overlay, never the fetched copy.
  It is Next.js there, built with Vite here: `next/link|image|navigation|script|font` are aliased to
  `opencut-editor/src/autora/shims/`, `opencut-wasm` (npm) loads through `vite-plugin-wasm`, and absolute public
  paths (`/fonts/...`) are made relative to the page (`publicBeside` in `vite.config.ts`). `src/autora/` is Autora's
  half: `bridge.ts` (the postMessage wire), `commands.ts` (what the agent can do, written against OpenCut's own
  `EditorCore`, so every step goes through the editor's command history and can be undone), `storage-shim.ts`
  (`localStorage` and the storage manager for a frame with no origin), `autora.css` (OpenCut's tokens pointed at
  Autora's, `--a-*`), `main.tsx`.
  The frame is sandboxed without an origin (`components/OpenCutWindow.tsx`; only Autora may frame the page, and the bridge
  talks to Autora's origin only, as the PDF editor's does), so it has no IndexedDB or OPFS: both
  adapters are replaced (`overlay/web/services/storage/`) and its projects and media are kept by the server, through
  the window, under `stateDir()/opencut/` (`server/opencut.ts`). Projects belong to the person, not to a chat.
  **Traps:** (1) the iframe `src` must never change while it is mounted (it reloads, and loses a command in flight);
  (2) `ready` is said once a *project* is loaded, not when the page is up; a window that mounts sets the server's
  flag false first, and an up window says it again every 5 s (`readyAt`, good for 15 s), so a server that restarted
  knows at once; which chats have the window open, and the project each chat is on (also with the window put away), is kept in
  `opencut/windows.json` for the same reason (forgetting it took the editor down and opened a new empty project). **A chat's video is
  its own** (S-C3): the frame asks which project it is to open (the `mine` op, `chatProject`) and starts a blank one when there is none
  yet, never the one touched last in another chat; the first page to ask makes it and any other page of the chat waits for that one;
  `open?new=1` (New > Video) starts afresh, and a blank project nobody used is not started over (`src/autora/blank.ts`); a start that fails says why
  (`trouble` in `bridge.ts`, from the overlay's `editor-provider.tsx` and `start()`), the window shows it and a command
  fails at once with it; a frame not up after 30 s is loaded once more; a command waits up to 90 s for a start, and the
  `video_*` tools are capped at 150 s; the adapter request is waited on 6 s at most (overlay `services/renderer/gpu-renderer.ts`:
  on some machines, a mini PC with no graphics card for one, it never answers): then `navigator.gpu` is taken away and the wasm engine
  starts on WebGL; such a machine is remembered in the editor's preferences, `autora-no-gpu`, and starts on WebGL at once. **The engine
  itself is always waited for**: a preview that asks for its canvas before it is up throws, and React drops the whole editor (it was a
  blank window for everybody on such a machine, and for anybody whose engine lost that race). With neither, the preview says so in its
  place. The "open OpenCut in Chrome" banner is gone from the overlay `page.tsx`; `PUT /api/opencut/file` streams the clip to disk (it used `express.raw`, which held
  the whole file in RAM and took small servers down); an unanswered
  question about the chat's project is asked again rather than read as "none"; (3) a command can arrive in two tabs: `/api/opencut/claim` makes one of them do it (the one worked on last), and the
  server sends an unclaimed one again every 1.5 s; (4) theme: the window reads Autora's tokens off its own page and
  posts them (`--a-*`), so a different theme here is a different one there; (5) OpenCut's own automatic captions are replaced
  (they download a model from Hugging Face; see Captions below); (6) saved exports are capped at the artifact limit (50 MB), the editor's own
  Export button downloads without one.
  **The agent can use every part of the editor, two ways.** Typed commands, against `EditorCore` (`commands.ts` for the
  cut, `features.ts` for the rest: stickers, shapes, effect layers, subtitles, effects, masks, keyframes, speed, tracks,
  scenes, bookmarks, project settings, the editor's own actions and panels, a picture of a frame, and the catalogs that
  say what exists). And a screen driver (`ui.ts`) for anything those do not reach: it reads the controls on the page
  (each with a `[ref]`), and clicks, types, presses and drags with *real* pointer, mouse, keyboard and input events, so
  Radix menus, selects, dialogs and the timeline answer as they do to a hand. Tools (`server/specs/video.ts`):
  `video_open`, `video_look`, `video_import`, `video_edit`, `video_style`, `video_project`, `video_ui`,
  `video_catalog`, `video_frame`, `video_export`. A new typed command: a case in `features.ts`, its name in the right
  action list in `server/opencut.ts` and the enum in the spec; the cursor needs nothing (see below).
  **The cursor and typing are the other windows'** (`lib/humanPath.ts`), for every command: `whereFor` in
  `OpenCutWindow.tsx` says what a command is about (a clip, a track, a time, a panel, a control), the frame's `locate`
  finds it on the screen (moving its playhead or scrolling first), the cursor goes there and presses, then the command
  runs. Words are typed a few letters at a time: a title (`add_text`, then `set_params {history: false}` for the rest),
  a clip's content, a project name, and any field via `ui_type`. Commands that change nothing on screen (`SILENT`) go
  without the cursor. The editor's tools are brought in by the person's words (`toolload.ts`), the surface `video` can
  be taken (`presence.ts`), and Plan mode allows only looking (`video_look`, `video_catalog`, `video_frame`, `video_ui
  read`). Patches to OpenCut's own files, made as they are read (`markSources` in `vite.config.ts`, which fails the
  build if a line has moved; targeted sources are normalized from CRLF to LF before matching the pinned snippets,
  so Windows checkouts preserve the same exact patch contract): `data-element-id` and `data-track-id` on the timeline so a clip can be found on screen,
  and the wasm renderer's `effect_pass_groups` (an effect layer failed every frame without it). One whole-file overlay
  fixes a bug at the pin: stickers registered with the wrong call and every one failed (`overlay/web/stickers/`).
  **Text and Blur** (`src/autora/title.ts`) have no panel: `addTitle` and `addBlur` put one at the playhead and pick it, and a title opens
  its words to be typed over (`Typing`; OpenCut's own inline editing, reached through the `MARKS` on `preview-interaction-controller.ts`); one
  left without words is taken away. **Anything drawn on the picture must be read back**, and the frame has no origin, so a picture of the
  editor's own is loaded with `crossOrigin="anonymous"` (`sticker-node.ts` in `MARKS`; the server allows it): without that a flag on the
  timeline stopped the wasm renderer for good. With no WebGPU everything drawn by that renderer shares one canvas, the video's preview, so
  nothing else on the page may use it (the background's blur tiles are plain CSS now; OpenCut's drew their stock photo over the video).
  **Transitions, light and colour.** The wasm compositor draws layers, moves, fades, masks and blurs them, and knows no other shader, so what
  Autora adds is made between the scene and it (`src/autora/plain/dress.ts`, called in the overlay's `canvas-renderer.ts` for the preview, a
  frame and an export alike). A transition is kept in the clip's own params (`transition.in`, `.from`, `.seconds`, and `out`;
  `transitions.ts` is the arithmetic): the scene is built with the clip before made longer by that much, and the two layers are moved, faded,
  masked or blurred. Light and colour is an effect (`adjust.ts`) whose pass names no shader of the engine's: it is drawn on the layer's picture
  first by a small WebGL 2 program (`plain/grade.ts`), and for a layer over everything the engine draws up to there, its canvas is graded and
  goes back in under the rest. An effect at rest must leave no pass group behind: the engine throws on an empty one. Two moments of one file in
  one picture have a reader each (`plain/lanes.ts`). The menu's controls are `looks.ts`.
  A file of the project has its own entries (`media:add`, `media:remove` in `piece.tsx`), asked for on its tile (`data-media-id`).
  Delete project (`deleteProject` in the overlay's `editor-header.tsx`) leaves the open project first: with it gone from under them the parts crashed.
  **Sounds** (`server/sounds.ts`): searched on Openverse (Freesound's effects, CC0, public domain or credit only), each file fetched from
  Freesound's own host by the server, checked to be an MP3 and kept (`sounds/` beside the settings, 200 MB, the oldest go).
  **Captions**: the frame mixes the timeline's sound and hands it to the window, which posts it to `/api/opencut/captions`; `captionsFrom` in
  `server/dictation.ts` has Deepgram write it down (the microphone's key) and cuts it into lines. Without a key the panel offers only a subtitle file.
  **Typefaces** (`server/fonts.ts`, for Video and Images): the 1,900 names and their pictures are the editor's own (`font-atlas.json` and
  `font-chunk-N.avif`, built into `dist/opencut-editor/fonts`, a name cut out of a sheet as a mask); a face is fetched from Google Fonts by the
  server the first time it is picked, by its name alone, checked to be a font and kept in `settings/fonts` (`/autora-fonts/<family>/<style>.ttf`,
  the only address the frames may ask, as both have a policy of their own origin). `components/panacea/Typefaces.tsx` is the list in both menus
  (a control's kind `typeface`). A title's look is `src/autora/title.ts`: its controls go with the menu, a change comes back as
  `autora:opencut:title`. In a frame with no origin a sheet's address must be relative (`./fonts/`), or its rows are blank.
  **Without WebCodecs** (`http://umbrel.local`, and any page that is not a secure context, has no `VideoDecoder`, `VideoEncoder`,
  `AudioDecoder` or `AudioEncoder`, so every clip was black and no export was made). `import ... from "mediabunny"` is
  `src/autora/shims/mediabunny.ts`, the library with its two readers swapped where the browser lacks the decoder; the library itself
  is `mediabunny-itself`. What stands in is in `src/autora/plain/`: `frames.ts` (pictures from a hidden `<video>`, which plays beside the editor and is kept there by its speed: it is moved on when far behind, waits when far ahead, and never goes back unless the editor did; once the editor stands still the preview draws the exact picture, `owes()`; "seeked" comes before
  the picture can be drawn, so it waits for `requestVideoFrameCallback`), `sound.ts` (`decodeAudioData` over the clip's sound copied
  out whole), `record.ts` (the export through `MediaRecorder`, no faster than it plays, then written again with every picture at its
  exact time). AAC is encoded by `@mediabunny/aac-encoder` wherever the browser cannot (its version is the library's, exactly).
  `tests/ui-video-plain.test.ts` opens the editor at `http://umbrel.local` and checks an export picture by picture.
  **One canvas is the preview and every picture taken** (the wasm compositor's): `overlay/web/services/renderer/canvas-renderer.ts`
  draws in turn, a taker copies its picture inside its turn (`read`), and what the person had on the screen is drawn again after.
  **A new project is made, opened, then loaded again**, which empties its files and reads them back: `ready` and every command
  wait for `whenArrived` (`shims/navigation.ts`), or a clip brought in meanwhile lost its file (`tests/ui-video-early.test.ts`).
  `npm run typecheck` checks only Autora's files in it (`scripts/typecheck-opencut-editor.mjs`): at the pin a few
  of OpenCut's own do not typecheck. Search with `--glob '!opencut-editor/**'` unless the task is about it.
- `gdevelop-editor/` + `server/gamedesk.ts`: **Autora Games**, GDevelop's editor (github.com/4ian/GDevelop, MIT; its name and
  logo are its author's) in a window beside the chat, and the agent's `game_*` tools. Built like OpenCut's:
  `scripts/prepare-gdevelop-editor.mjs` (run by `npm run build` and `npm run lint`) fetches `newIDE/app`, `GDJS` and `Extensions` from the
  commit in `gdevelop/PIN.json` into `gdevelop-editor/work/` (gitignored; never edit it), then makes it Autora's in this order:
  `overlay/` (whole files over GDevelop's, or new: the storage provider, the start page, the AI stubs, the theme, the bridge),
  `patches.mjs` (small `find`/`replace` edits to files too big to replace; the build **fails** if a `find` is not in the file exactly
  once, which is how a newer GDevelop that moved a line is found), and what GDevelop generates before it builds (its themes, the
  runtime, Monaco, `libGD.js` + `libGD.wasm`: GDevelop's C++ core as WebAssembly, downloaded from `engine` in the pin, the same
  commit's build). English only (the other 118 languages were 100 MB). `gdevelop-editor/package.json` and its lockfile are a *copy*
  of GDevelop's (with `patches/`, its fixes to its dependencies, applied by `postinstall`); the prepare script says when the pin
  moves and they no longer agree. `npm run typecheck` there is only the prepare step: GDevelop is Flow, which is not run.
  **What was taken out:** the AI (`overlay/.../AiGeneration/` are stubs with the names the rest still imports; `patches.mjs` hides every
  entry point: the title bar button, the menu item, the preferences section, the new-project box, the two "Edit with AI" buttons),
  the account, cloud storage, the shop, courses and tutorials (the start page is Autora's own: the game's name and its scenes),
  telemetry (`posthog.init` is skipped) and the service worker (`registerServiceWorker` returns). Autora's page also allows the editor
  to connect to its own origin and nowhere else (`serveGame` in `server/gamedesk.ts`), so a call GDevelop still makes to its servers (the
  asset store, examples) fails at once rather than leaving the machine: **the asset store is empty by design**; pictures come from
  `game_import`, the person's own files (the "File(s) from your device" chooser uploads to `/api/game/:s/assets`) or a URL.
  **The game** is one project file per chat (`game-<session>.json` in the state directory, `Saved`): GDevelop's own JSON, so
  everything the editor can do is in it. `GET/PUT /api/game/:session/project`; every change bumps `rev` and records `by`; a `PUT`
  carries `ifRev` and a stale one is refused with 409 (the editor then puts its own change and the newer game together, see
  `Autora/bridge.js`). The editor saves by itself ~1.2 s after a change (`bridge.js` watches `hasUnsavedChanges`
  that a patch exposes as `window.__autoraEditor`) and reloads the game the agent changed without reloading the page
  (`openFromFileMetadataWithStorageProvider`). The window (`GameWindow.tsx`, `lib/gamedesk.ts`) is a frame of this origin: its address
  carries the chat and Autora's colours (`?autora=&theme=`, mapped onto the Deep Blue theme in `overlay/.../DeepBlueTheme/index.js`),
  and must never change while it is up (a new theme is the frame's own `location.replace`).
  **The agent works on the JSON** (`game_look`, `game_edit`: set/insert/remove/merge at a path such as `layouts[Scene].objects[Player]`,
  atomic, `game_check`, `game_template`, `game_catalog`, `game_import`, `game_open`; `server/specs/game.ts`). It cannot ask the engine,
  which is WebAssembly in the page, so `scripts/make-game-catalog.mjs` runs the same engine in node once and writes
  `server/game-catalog.json` (every action, condition and expression with its parameters, the objects and behaviors, and the shape
  of a new scene, object, behavior, instance and resource as the editor saves it): `game_catalog`/`game_template` read it and
  `game_edit` checks what was written against it (unknown instruction, wrong parameter count, instance of a missing object, a picture
  not in the resources, duplicate names), saving anyway and returning the warnings with the paths. **Run it when the pin moves** and
  commit the result. `game-starter.json` is an empty game as GDevelop makes it (one scene), made the same way.
  **Previews** run in a box of their own: GDevelop's launcher writes the page, the data and the generated code to a service worker's
  IndexedDB; here `overlay/.../BrowserSWPreviewIndexedDB.js` sends them to the server (`PUT /api/game/:s/preview/<instance>/...`, in memory,
  192 MB, oldest first) and the popup opens `.../preview/<instance>/preview/index.html` served with `Content-Security-Policy: sandbox
  allow-scripts ...` (no `allow-same-origin`: a game is code the agent or the person wrote, so it has no origin of Autora's and cannot
  reach its API). The runtime it is made of is `dist/gdevelop-editor/GDJS/Runtime` (copied by `build-gdevelop-editor.mjs`, less maps and
  other platforms) with `Access-Control-Allow-Origin: *`, because a game with no origin reads its files across origins; so are the
  game's assets (`/api/game/:s/assets/`, also `Content-Security-Policy: sandbox`, only ever data). **Traps:** (1) the sandboxed game is
  not the editor's origin, so the editor's debugger and hot reload do not reach it (a preview is a fresh run); (2) a patch whose `find`
  moved breaks the build on purpose; (3) incognito chats have no game window (it keeps its game on disk); (4) the window opens on the
  agent's first edit, not on a read; (5) the Docker build needs the network for `libGD`, the checkout and `GDJS`'s own install.
  **A piece with a menu (0.9.505, MD-5).** No window bar and no tool bar (`game` in Board's `WINDOWLESS`):
  every tool is in the shared `BoardMenu`, built in `GameWindow.tsx` (`buildMenu`) from the editor's state. A right-click on
  the scene's canvas or the menu key in the frame (the canvas is a keyboard stop, `patches.mjs`) sends `{autoraGame:true, menu:{x,y}}` (rail.js; the editor's own menus on its
  lists and the rules sheet stay); the handle's menu is `pieceAction("game","menu")`.
  Each entry is a command id sent as `{autoraGameCmd:'run', id}` and run by `overlay/.../Autora/rail.js` with the
  editor's own members (`__autoraEditor.rail`, patched in by `patches.mjs`); state comes back as
  `{autoraGame:true, rail}` every 400 ms when changed (`covered` says a dialog or the drawer is open: "Back to the scene" waits). A
  finger held on the scene opens the same menu (`sceneMenu`, called by the scene editor's own long touch), and lifting it presses nothing.
  The scene opens fitted, and again on a change of its own size (a panel, Maximise, a phone turned) until the person zooms or moves it (`fitScene`).
  On a phone a list is a sheet and the scene has the room above it; where there is no height for one (a phone on its side) it stands beside the scene (`widthBeside`, patched into `SwipeableDrawerEditorsDisplay`). A game of several scenes opens as its first, not with GDevelop's drawer over it (S-A1). **Traps:** `hands()` is handed over anew at
  every render: ask it again after a wait, a kept one still says the old page is up; the engine's `.tsx` files need GDevelop's root
  `tsconfig.json` (the preparation copies it and fails without it: the scene in 3D and its debugger make their elements with `h`, not
  React); the theme's colours are written for a dark ground, so `DeepBlueTheme` turns every near-white one into Autora's text colour in
  the light theme. Preferences shows only the settings in `WORKS_HERE` (`patches.mjs`), and saving says nothing (S-W5).
  **Words:** the engine's events are *rules* to the person, external events and layouts *Shared rules* and *Shared layouts*, resources
  *Pictures & sounds*. `overlay/.../Autora/words.js` puts every English message of the editor and of the engine's core through that on its way in
  (`GDI18nProvider`, wired by `patches.mjs`), so a sentence is never edited where it stands; `tests/game-words.test.ts` reads all of them.
  GDevelop's tab strip, toolbar and project button are hidden
  by `autora.css` under `html.autora-rail-ui`. Play runs in the window: the overlay `BrowserPreviewWindow.js`
  returns an iframe's window as the preview window.
  **A game being played is the person's.** The box holds the game and nothing else; Stop, Restart, Full screen, Feel and Controls are in the piece's
  menu (`buildMenu` while `rail.playing`), and a Stop chip (`.gm-stop`) shows when the pointer nears the top. `overlay/GDJS/Runtime/autora-play.js`
  is written into the game's own page by `patches.mjs` (so an exported game has it): it notes which keys the game asks the engine about, draws
  them as buttons on a touch screen (named by the game's `Controls` variable), and says `{autoraPlay:{menu|stop|near|keys}}` to the editor's page, which
  checks it and passes it to Autora as `{autoraGame:true, ...}`. **Feel** (`feelOf`/`writeFeel`/`liveChange` in `src/lib/panacea/apps/game.ts`): every number of a
  structure variable called `Feel`, bound as `feel.<Name>`, and the movers' and bodies' settings; `POST /panel` keeps one and returns `live`, which goes to the
  running game as `autoraGameCmd:"live"` so it need not start again. Any other change made elsewhere restarts a playing game 1.5 s after the last one
  (`playAsChanged` in `rail.js`). `game_check` adds `playability()` in `server/game-playable.ts` (nothing answers the person, no light or camera in 3D, code with no Feel);
  `server/game-rules.ts` is the 3D player the agent copies (`game_template player-3d`). Example: `docs/examples/skate-3d/`. Test: `tests/ui-game-play.test.ts`.
  **Trap:** `focus()` on a frame that is already its page's active element does nothing, even when the page itself has lost the keys (GDevelop's preview dialog
  holds them and lets go of them as it closes), so a game started that heard no key: `giveKeysToGame` waits for the dialog, then focuses the window first. It
  does nothing while the person is writing in the chat. The Asset Store is gone from the Add object dialog, the effects
  dialog and the resource picker (patches), since it cannot load offline.
  **From Autora 3D, with physics** (`src/lib/gamephysics.ts`, pure; `modelToGame` in `server/gamedesk.ts`; `modelForGame` in
  `server/caddesk.ts`): `game_from_model` (and the 3D window's Export & file → Send to the game, `POST /api/game/:s/from-model`, which the
  frame asks for with `{autora3d:'toGame'}` through `CadWindow.tsx`) exports the picked shapes (or everything visible) as a GLB centred on its
  footprint on the ground, keeps it as a `model3D` resource, and makes or updates a `Scene3D::Model3DObject` (size = mm × `scale` px;
  `rotationX` 90 stands a y-up GLB in GDevelop's z-up world; `originLocation` BottomCenterZ so an instance's z is where it stands, and
  `centerLocation` ObjectCenter because Physics3D centres its body on the object's centre: with the model's origin it rests half its
  height above the floor). Physics is GDevelop's `Physics3D::Physics3DBehavior` (Jolt), named `Physics3D` with `object3D: "Object3D"` (the
  3D capability every 3D object has by default), from the person's words (`FEELS`) and numbers (`physicsOf`, which refuses a moving mesh
  body: Jolt's mesh shapes are static only); the scene gets the shared world once (`{name, type, gravityX/Y/Z, worldScale}` as
  GDevelop's Layout serialises it), `ground: true` a static Cube3D floor. A made object is a link in the game's saved `models` (shapes,
  resource, scale): `followModel` watches the 3D engine (`onModelChange`) and `refreshFromModel` makes linked objects again 1.5 s after the
  model is still, keeping physics and placements; a link whose shapes are gone stops. Panacea's "3D physics" Game panel binds
  `game.body/weight/bounce/grip/fall/upright` on the picked body (`src/lib/panacea/apps/game.ts`). **Trap, fixed in `patches.mjs`:**
  GDevelop's in-browser preview copier tracks only full URLs, so any file Autora keeps (`/api/game/<chat>/assets/...`: pictures, sounds,
  models) was left out of a preview ("Copy not done") and failed to load; `copyFile` now fetches it and stores it with the preview.
  Tests: `tests/game-physics.test.ts`; `tests/ui-game-physics.test.ts` plays it in GDevelop's engine and reads the body's height off the
  page title as it falls, bounces and comes to rest.
- `photo/` + `server/photodesk.ts`: **Autora Photo**, PhotoCraft (github.com/storytold/photocraft, MIT OR Apache-2.0; ArtCraft's name and
  logo are its authors') in a window beside the chat, and the agent's `photo_*` tools. PhotoCraft is a Rust image editor (layers, masks,
  adjustment layers, layer styles, type, brushes, real PSD files) with 500+ commands in one registry that its UI, its command line and its
  MCP server all call. **Two programs, built from the commit in `photo/PIN.json` by `scripts/build-photo.mjs`** (not by `npm run build`,
  which empties `dist/`; run `npm run build:photo` after it, as with the Office tools; CI and the Docker stage `photo` do): the editor,
  `apps/photocraft-web` as WebAssembly (`trunk build`, into `dist/photo/web/`, served at `/autora-photo` by `servePhoto` under a CSP that
  allows its own scripts and `wasm-unsafe-eval` and is framed by this app only), and the headless `photocraft-cli` (into
  `dist/photo/native/`, one per CPU in the image, musl-static through `cargo zigbuild`). Both are optional: a build that fails leaves the
  tools off (`photoAvailable`, `windowOff`), and tests that need them skip. **The overlay** `photo/overlay/autora.rs` is copied into the
  web app and hooked in by three checked string patches in `build-photo.mjs` (`patch()` fails the build when a pin has moved the text);
  it is the editor's end of a postMessage wire (`autoraPhoto`: `ready`, `load` in; `changed`, `file` out) and does nothing when the page
  is not framed. **The picture** is one file per chat, `work.pcraft` (PhotoCraft's layered format) in `stateDir()/photo/<session>/`,
  with `state.json` (open, size, layers). The agent's tools open it in `photocraft-cli serve` over stdio, whose only file access is that
  folder (`serve()`), one process per call (`inLine` keeps one at a time per chat): `doc.open`, `batch` (the commands, one history step each,
  stopping at the first failure; what ran is kept), `doc.save`, `doc.inspect`, `doc.render` (the picture the model is shown), `engine.commands`.
  `photo_open` converts anything PhotoCraft reads (PSD, PNG, JPEG, TIFF, WebP, camera raw...) into `work.pcraft`. **The window**
  (`PhotoWindow.tsx`, `lib/photodesk.ts`) is a frame of this origin: `ready` -> `GET /api/photo/:s/doc` -> `load` (the bytes transferred);
  the agent's change (`rev` up, `by: "agent"`) reloads it; the person's edits come back as `changed` ~0.7 s after they stop (the overlay
  watches the active document's revision, exports it to `.pcraft` and sends it) -> `PUT` (checked by opening it in the command line, so a
  malformed file is refused) and marked `by: "person"`. A file saved or exported in the editor (`write` in `web.rs`) is sent as `file` and
  offered as a download by the window, since a frame cannot start one. **In Panacea (0.9.505)** the window is a windowless piece: the overlay draws nothing of its own (`piece_frame`); a right-click on the picture, outside a transform, Pen or polygon gesture, quiets the editor's own canvas menus and sends `menu` (the tool in use, Undo and Redo, the selection, and every tool and command that can run now), which `PhotoWindow.tsx` groups into the shared `BoardMenu`; a pick goes back as `run` with the id. The menu comes with the settings of the tool in hand (`photo/overlay/tools.rs` `look`, built into the editor's UI crate as `type_tool::autora`); `lib/photoTools.ts` says which each tool has and in which words, a change goes back as `set`, and the frame says them again (`tools`) while the menu is open. `lib/photoMenu.ts` puts every tool and command in its group. The layers come with the tool's settings (`layers` in `tools.rs`, `layerControls`) and are set in the menu: All layers. Shapes and patterns come with a small PNG made once each (`thumb`). **Fingers** (`fingers` in `autora.rs`): one is the tool's until it rests 450 ms (the menu) or a second joins it (move and zoom); then `tools::aside()` keeps the canvas from the tool until all are lifted, and what the tool had begun is dropped. A press on a text, shape or fill layer asks "Turn into pixels" (`rasterize_prompt.rs`, in our words): for a finger only once it has painted (`tools::ask_later`), or the question would lie under every hold. A press reaches the editor as `pointerdown` before `touchstart` says it is a finger, so `landing` is kept too; a finger that rests sends nothing, so `piece_frame` asks for the frame its hold is due in (what is asked in the raw input hook is dropped as the frame begins). **Dialogs** larger than the piece are drawn smaller, whole (`tools::dialog_fit`, a layer transform): on a phone their Cancel was past the edge. A press with Text gives a caret and writes nothing (PhotoCraft's "Lorem Ipsum" is patched to nothing), and words only begun (`tools::begun`) are left out of what is kept. While the menu is open a glass (`.photo-glass`) lies over the frame, and for a moment after, so the press that puts the menu away is not a dab of the brush. In every editor, a frame takes no finger while a menu is open (`18-panacea.css`): the page would never hear of the tap. Ctrl+S in the frame is the piece's Save (caught on the frame's window before the editor sees it, PC-10); downloads are in File › Download. **Traps:** (1) the synced picture is the *active* document, and a
  load replaces every open document, so the agent's edit closes anything else the person had open in the editor; (2) an agent edit while
  the person is mid-stroke reloads over it, so the manual says to leave the editor alone while they hold it; (3) the editor's own
  preferences use the frame's `localStorage`, shared by all chats; (4) incognito chats have no photo window (it keeps its picture on disk);
  (5) a first `trunk build` of the editor is a long Rust build (~15 min cold; CI caches `target/`); (6) the CLI's `serve` would write
  anywhere in its roots, so the roots are the chat's folder and nothing else, and `HOME` is pointed there too. Search with
  `--glob '!.cache/**'`.
- Follow (`lib/follow.ts`): one switch, on by default and kept per browser, in Panacea's shared workspace shell on desktop
  and phone. On, `lib/followPane.ts` (`lastWorkedPane`: the engine of the newest tool call, an Office one found by its file)
  identifies the work the camera may follow; the phone falls back to `busiestSurface` for a live page. A manual icon jump stops Follow and
  holds the camera while other surfaces open. Jumping to work keeps every engine mounted in the same spatial scene;
  it never changes exclusive visibility. Typing, dragging and pins block automatic camera movement.
- Learn mode (docs/LEARN.md): `lib/learn.ts` reads the lesson off the log (shared with the server), `lib/learnTarget.ts` finds the
  control a step names, `components/LearnGuide.tsx` rings it and waits for the person, `components/LearnToggle.tsx` is the header switch,
  and `server/learn.ts` has the tool, the briefing and the step route. There is no agent cursor: the agent works at speed. The PDF
  editor is opened on `deskDocument` (the pages with the agent's objects drawn in), not on `deskBase`.

- The PDF editor is one page (`singlePage` in `spectra-editor/vite.config.ts`: script, styles and workers inline,
  `inlineDynamicImports`, English only), because a frame with no origin fetches without cookies and a login proxy
  refuses it (`tests/ui-pdfwindow-proxy.test.ts`). pdf.js's data (`dist/spectra-editor/pdfjs/`, shipped by
  `shipPdfjsAssets`) is asked for through the window (`autora:spectra:asset`). Its CSP allows `blob:` scripts for
  that. `followAutoraDark` in `autora/host.ts` keeps it dark.
- A frame that does not start: `lib/bootWatch.ts` says so after 25 s (PDF and video windows), and the PDF frame forwards
  its uncaught errors (`autora:spectra:error`). Its build puts a `Map.getOrInsert*` polyfill in front of every chunk,
  workers included (`polyfillFirst` in `spectra-editor/vite.config.ts`): pdf.js needs it and older browsers lack it.
- **The office editors' menu.** Documents, Sheets and Slides have no bar of any kind, on a desktop or a phone: everything GenOffice can do is in
  one right-click menu, drawn in the frame in the look of the page's own (`BoardMenu`; docs/PANACEA-SPEC.md, sections 4 and 5). The scripts are in
  `office/shim/`, put into each editor's page in the order of `shims.json` (`office/vite/editor.mjs`):
  - `menu-map.js` is the data: which group each of GenOffice's commands is in, under plain words, with the default icons. `at` is a command's
    ribbon tab and its name there, `own` an entry of the editor's own right-click menu. A command the map does not know lands in a last group,
    More, and `tests/ui-office-menu-map.test.ts` opens the real editors and fails while anything is in it. After the pin or a patch changes the
    ribbon, that test says what to add. `tab` and `hush` say what a group is there for: something picked, or anything but it. A sheet has a tab
    for a chart only, so `rail.js` answers `on a picture`, `on a shape` and `on a thing` for what stands on it. `first` is the quick icons of
    what is picked, before Save, Undo and Redo. The editor's own pencil and × on a sheet's things are hidden (`sheets.js`); Delete presses the ×.
  - `ribbon.js` works the editor unseen. Each time the menu opens it opens every ribbon tab once and reads its controls (`read`), and asks the
    editor for its own right-click menu at the spot (`readOwn`), so an entry is there when the editor offers it and not otherwise. A command
    presses the editor's own button (`press`: some act on the mousedown). What it opens (a grid of sizes, a dialog) is shown where the entry
    was: the ribbon is laid out there, unseen, and what appears in it is seen (`watch`, `data-autora-open`). Its drop-downs are read and drawn
    as the menu's own choices (`listOf`, `choose`). Which tab is open is always read, never remembered. All of it goes through one queue (`turn`).
  - Under what is typed, after Ask Autora, is Show me how (a lesson: docs/LEARN.md); `src/frames/hunt.ts` offers it alone to someone who
    keeps opening a menu and using nothing. `src/frames/learn.ts` tells the page where a lesson's control is in a closed-off editor.
  - The menu itself, its panels, field, icons, pins, keys and values, is `src/frames/menu.ts` and `menu.css`: one for Documents,
    Sheets, Slides and the PDF editor. Office's pages take it as a script that `office/shims.mjs` makes of it (`window.__autoraPieceMenu`);
    the PDF editor imports it. On a phone it is docked at the foot of its frame (`docked`, S-F2a): it cannot be drawn outside the frame, so the page is told (`menuInFrame`,
    `panacea/menuDock.ts`), moves the chat down by the menu's height (`tall`) and lets the frame end where the chat starts (`phoneRoom`); `--pm-dock` ends the work where the menu starts. Its bar is the host's `bar()`: `bar` in `office/shim/menu-map.js` by what is picked, `PDF_WORDS_BAR` in the PDF's `piece-menu.ts`. **Trap:** a finger in a frame is not seen by the page, so the frame says when one is down (`finger`, `iframe[data-finger]`); without it the page took a hold for reaching into the work and folded the chat under it (`lib/reach.ts`). Change it there and both change; tests drive it through `office/shim/rail.js` (`docmenu`) and the PDF (`ui-pdfwindow`).
    Its search tries the words as typed first; when they name nothing, `src/frames/words.ts` says what else they may be called (image is Picture, a
    plural, color), for this menu and the canvas's (`src/lib/panacea/menuSearch.ts`). A word only one entry goes by is its `says`, or `ALSO` in `menu-map.js`.
  - `rail.js` says what is in the menu and when it opens, keeps the piece bare (the ribbon out of sight, no status bar, side panes floating over the
    work; Find stands beside one), lets the keyboard out (Escape twice, then Tab: Tab alone is the document's) and does the piece's own actions (Save, Close...) by asking the page (op `piece`). Sheets' formula bar follows the cell being edited.
  - `touch.js` is a finger: a hold on what is drawn (a sheet, a slide), and picking words in a document. How long a finger was held is read off
    the events, since a busy editor hears the press and the lift together. A finger that did not move on the caret's handle (a box as wide as a
    finger, over the words below) is passed through to those words. Giving the page the caret sets the editor's own caret first: loading leaves it
    at the end, and ProseMirror takes a caret that turns up at the very start for the browser's slip and scrolls back to its own. `ask.js` is the box `#` and `/` open. `hands.js` is what a desktop app leaves to its host: choosing a file, handing one back,
    printing, the clipboard, a link; the page's half is `src/lib/officeHands.ts` and, for files a command needs (Picture…, Merge workbooks…),
    `POST /api/officedesk/:session/file` and `server/officefiles.ts`. A browser that refuses the clipboard is said so, with Ctrl+V. `docs.js`, `sheets.js` and `slides.js` are each editor's stand-in for Electron.
  - Patches (`office/patches/`): 0004 and 0005 (Autora's menu in place of the editors'), 0006 (the commands that were only in Univer's menus, and what is picked:
    `window.__autoraSheet`), 0007 (a page fits its piece), 0008 (a deck prints in a browser), 0009 (Paste in the menu goes the way of Ctrl+V), 0010 (a row or
    column command acts on every one picked), 0011 (colours the person chose stay theirs in the dark), 0012 (decimals step from what is shown, a column widens
    for a number, the pressed state of buttons), 0013 (a list's bullets where the Symbol font is missing), 0014 (a dark page is the one dark paper),
    0015 (an editor saves when `autora:save` asks it to: GenOffice's own clock is half a minute),
    0016 (no balloons beside the page while the comments pane, which stands there, is open), 0017 (a chart drawn on white goes dark with
    the sheet, on the screen only: each colour is written `light-dark(the file's, the dark one)`, so what is printed keeps the file's; and
    no tip on a picked chart), 0018 (the engine tells a chart's axes apart by how they cross, since openpyxl says "left" of both; its test
    runs with `cargo test --release visuals` in the crate, not with ours). A CSS rule that reaches a chart must not hold a comma inside
    `:is()`: the print page takes rules apart at their commas (tests/ui-office-chart.test.ts). 0019 (the grid's selection and Univer's own
    panes in Autora's accent, which light and dark have one each of; they were a green of their own), 0020 (every word the editors and
    the grid's panes say: `packages/i18n/src/in-words.ts` puts labels in sentence case, names dialogs as the menu entry that opens them and
    says refusals plainly, by the string's name; `apps/sheets/.../autora-words.ts` does the same for Univer's packs. The tool bars keep their
    makers' spelling, "color" and "center", because `ribbon.js` makes a command's id from it; `__autoraMenuSay` spells a list's choices).
    A command also answers to that id's words in the menu's search (`was`), which is its name in Word, Excel and PowerPoint.
    0021 (the lists of styles show a style's ink turned as the dark page turns it),
    0022 (a PDF is printed from the page preview's sheets, the pages the window shows: the direct print left the parting to the browser, which
    lost breaks inside a paragraph and had no margins between pages; the sheets hold only the blocks near them from 3,000 on, not 150,000),
    0023 (a new document takes the caret only where the keys already are in it: it asked for it on every frame for ten seconds),
    0024 (a slide is fitted inside the margins the stage has, which `rail.js` sets, not inside ones written down).
  - A dialog of the editors is drawn by rules in `rail.js`: what they left to the browser has a plain look of no weight (`:where`), so any rule of
    theirs wins; on a phone each is as wide as the screen at most, scrolls inside and keeps its buttons at its foot; Escape presses the Cancel of
    one that never listened for it. `ink.js` turns a logo or an icon in dark ink on a clear ground light on a dark page or sheet, on the
    screen only (`tests/office-ink.test.ts` has which pictures count).
  - Trap: an editor may take the caret a frame after a right-click, or late from its opening (a frame that was not drawn hears of it at the
    first press): the menu gives it back for its first moments (`show` in `src/frames/menu.ts`), or what is typed goes into the page.
  - Saving as you go (S-W5): `common.js` `atWork` asks for a save when the work has rested about two seconds (longer where a save takes
    long), when the page is hidden and for the window's Save. What takes the work out of the window (Download, Save as PDF, another chat, Close: `closeWork.ts`) waits for the
    last of it: `written()` in `OfficeWindow.tsx`, and `src/lib/leaving.ts`, which every window that holds work uses
    (3D and Images ask their frame with `flush`, `src/lib/frameFlush.ts`; Video runs its `keep` command, and each agent command there is written before it is
    answered; Music, the canvas, Video, 3D and Images also write when the page is hidden, `alsoHidden`). Test: `tests/ui-kept.test.ts`. A download is
    the file as it is now (`/api/officedesk/:session/data`, `/api/pdfdesk/:session/file`), never a kept copy of an artifact.
  - One file until it changes (`tests/officedesk.test.ts`, `tests/office-rename.test.ts`): a file opened from Artifacts or put on the canvas gets no
    second artifact until its bytes differ (`untouched` in `officedesk.ts`; `working` is null and `source` names it); a rename names that file. A blank
    file closed with nothing in it and no name takes its artifact with it (`dropBlank`).
  - A document has one zoom, GenOffice's own, worked through its slider by `docs.js`: the page fits its piece until the person zooms.
  - An editor that breaks (a throw while drawing empties the page) tells the page (`broke`), which starts it again on the file as last saved, once a minute at most.
  - The engines behind Slides and Sheets are `server/officeengine.ts`: one process per open file, a view in it for each page of Autora that has it on screen, and a file of its own that is watched
    and becomes the window's document. One that falls over is started again by the next thing done, the file as last kept; twice within a minute it says so (`falls`).
    What was asked of it as it went is asked of the next one (`reached`, `EngineGone`), and a page's older workbook sessions are answered by the new one's (`sessionHere`). A write to a program that has
    just gone fails with EPIPE, which ends the whole server when nobody listens: every `child.send` has a callback and every child's `stdin` an `error` listener (`tests/engine-falls.test.ts`). While the page has
    no connection its calls are held and sent again under the same name (`src/lib/away.ts`), and answered once (`server/once.ts`; `tests/ui-offline.test.ts`). An engine nobody asks anything of for 15 minutes is stopped (`AUTORA_OFFICE_IDLE_MS` in a test) while its pages stay open; every call says which revision the page
    holds (`body`), and a page that comes back has the file opened again in the new engine before its call is done (`wake`; a workbook's calls still name the session of the old one, and are given the
    new). Before, everything typed after such a pause was lost without a word: `tests/ui-office-idle.test.ts`. The engine tells a workbook's page to open it again through the editor's own menu channel,
    so `sheets.js` must pass `onMenuAction` on as well as answer it, or a change Autora makes is in the file and not on the screen (`tests/ui-office-engines.test.ts` reads the grid).
    A deck lives in its engine, seconds ahead of its file: bringing a page up to date hands it the live deck (`reload(…, live)`), and only when someone else changed it (`missed`). Reading the file there undid the last seconds at every connection that went and came back (`tests/deck-catches-up.test.ts`). The document's revision is kept through a restart (`keptRev`), so a page open across one is not "behind".
    **A save leaves Undo alone** (`tests/ui-undo-saved.test.ts`): Documents used to read each saved file back in place of the document, which cleared Undo at every pause; while there is something to undo it now only writes, and what is unsaved is what is not as last written (`keptAsWritten`, patch 0026). In Slides what Undo or Redo brings back counts as unsaved (0027).
  - Traps. A shim is inlined in a page, so it must not hold a literal page tag (`</script>`, `<head>`): `hands.js` puts its tags together. After a change to a shim alone
    a full `npm run build:office` is still what builds it. Konva (the slide) takes two presses of any button within 400 ms for a double click; ProseMirror hears of a new pick
    a moment late, so the menu tells it to look. The document autosaves on `blur`: never send one to close something.
  - Tests: `tests/office-piece.ts` opens a real document, sheet or deck and works its menu with a mouse or a finger (`ui-office-*`, `ui-slides-menu`); `tests/office-shims.ts`
    runs the shims in a stand-in page (`pages-piece-menu`, `docmenu`, `office-menu-map`). A phone is tested at one pixel to a pixel: a sandboxed frame is not told of any other.
- The rest of the phone's tools: Pages/Sheets/Slides on a phone are two views. Pinned, the pictures of the pages (`OfficePages`:
  tap text to point at it, the message to the agent carries it); a tap opens the phone's editor (`?phone=1`), full
  screen, and Page view in its menu goes back. A new file with nothing in it (`begun` in the window's state, `windowOf` in
  `officedesk.ts`) opens in the editor at once. Slides' list is a row along the foot of an upright phone (`rail.js`). The browser's toolbar on a phone is back, reload, the address, hand-over, drag and
  enlarge (CSS in `styles.css`). Autora Photo wears the tool bar (docs/TOOL-RAIL.md) in Rust, in
  `photo/overlay/autora.rs` (the `rail_*` functions): on a desktop and on a phone (`?phone=1`) the editor shows the
  picture alone (`screen_mode = "fullScreen"`, forced each frame in `rail_pump`: no menu bar, toolbox, options bar,
  status bar or dock) and draws round coloured tools (down the right, or along the bottom) over it, with Layers,
  Brush settings and Colour as sheets and an All tools grid built from the editor itself: `Tool::ALL` in groups, and
  every live command of `menus::menu_items` under its menu's name (Window's panels excepted: the dock is away),
  searchable, each pinnable on a desktop (pins last the session; the frame has no storage). The editor's keyboard
  shortcuts are its own and still work. The bar's taps are queued in `tick` (which only sees the app) and done in
  the next frame's `pump`, through the editor's own commands (`menus::invoke`). Sizes are asked for in CSS pixels
  (`per_css_px`), because a headless browser at a
  device ratio above 1 reports an editor canvas half the page's resolution and a pointer the editor mis-maps: test the phone at
  1:1 (`tests/ui-photo.test.ts`). `build-photo.mjs` adds `serde_json` to the web app for it. No GPU:
  `build-photo.mjs` patches out PhotoCraft's "Switched to CPU rendering" window (`gpu_status::show_fallback`) and
  skips the GPU canvas on a software adapter. The pin never moves. The All tools catalogue (`menus::menu_items`,
  ~800 commands each checked for live/enabled/ticked) is costly: it is kept in `Rail::catalogue` and made again only
  when All tools opens or after a command ran, never per frame (it made every scroll and pan stutter); the bar asks
  its own few items' enabled state live. `photo_edit` runs on the server's copy at speed and the window loads the result. Test: `tests/photo-hand.test.ts`.
- Second pass on a phone: the pages (Sessions, Artifacts, Tools, Settings, Mind...), the drawer, the composer and the thread were already
  one column and needed only a thumb's size on their controls (`styles.css`, "Everything else on a phone": 36-40px pills, filters and
  selects, switches and check boxes with an invisible margin, 16px fields so the browser does not zoom). The terminal's bar names it and
  its key row sits above the full-screen strip; widgets' headers are window bars; the app window's bar fits its close button and Music's
  settings sit tempo and bars side by side with the key under them. Games and the browser got their own pass (next
  item). Method: open every surface at 390px, screenshot it, and list the controls under 38px.
- Games and the browser on a phone. Games: `gdevelop-editor/overlay/.../Autora/session.js` puts `autora-phone` on the editor's `<html>`
  when the window adds `?phone=1`, and `autora.css` hides what a phone does not do with a game (Home, the Events tabs, Share, history,
  the 2D/3D switch, the project manager, the preview menu), leaving the scene, what is in it, undo, save and Play, with GDevelop's own
  bottom tab bar; people do not build whole games on a phone, and the agent has the rest. The editor is rebuilt (`npm run build`) for it.
  Browser (`ScreencastCell.tsx`, `usePhone`): no window bar, tabs only when there is more than one, Enlarge goes straight to full
  screen (not the taller inline step), full screen from the chat opens magnified (a page 1280px wide is a thumbnail there; on the canvas the
  page has the phone's own width) with one button that steps Fit, 2, 3 and 4 times, and `.cell.shot.is-max` is raised above the app's header like the other full-screen windows
  (the toolbar had been underneath it). Tests: `ui-game`, `ui-browser-phone`.
- One look across the windows on a phone (`styles.css`, "Tool windows on a phone"): `--pt-bar` 48px, `--pt-hit` 40px, `--pt-r` 12px.
  Every window's bar (`.pdf-bar`, `.app-bar`, the browser's) is the name and 40px soft-square buttons; text pills are for
  desktop; `TakeControl` is the hand-over switch in all of them (PDF, Video, Pages/Sheets/Slides, the app window). The editors
  in frames use the same numbers in their own overlays (Spectra `autora.css`, OpenCut's overlay pages, 3D's `index.css` under
  `html[data-phone]`). Full screen keeps a 64px strip at the bottom for the chat button and Follow, so they never cover an
  editor's own bottom bar. The app window drops Back, Console (unless there are errors), Versions, Templates and the cursor
  switch on a phone; Music drops skip-back, loop and the click track. New phone chrome takes these numbers; a new button is 40px
  and 12px, not a pill or a circle. Test: `ui-pdfwindow` measures the bar.
- Paired-down tools on a phone: a phone gets the same files in an editor arranged for a thumb, never a second
  implementation, and the desktop is untouched. The window adds `&phone=1` to the editor frame's URL (`SpectraWindow`,
  `OpenCutWindow`). PDF: the right-click menu is the whole interface, on a phone
  and on a desktop (docs/PANACEA-SPEC.md, S-K4). `piece-menu.ts` is the data (every tool, command, panel and group once, with its
  words, its glyph and the Spectra command it runs; `icons.ts` has the glyphs, Lucide's), `piece.ts` says when the menu opens and
  what an entry is now (left out while Spectra's own `isCommandEnabled` says no), and the menu itself is the one every framed
  editor has, `src/frames/menu.ts` (below). A tool's colours, thickness, figure and Redact's A word / A line are under its entry;
  `tool-values.ts` keeps them and gives a tool what it last had when it is armed, through
  `spectra-editor/overlay/renderer/autora-style.ts`, which the canvas view and `PageCell` read. Spectra's menu bar, tool bar, tab
  strip and status bar are put away (`html.autora-piece`, `autora.css`); a tool's pane (Password, Compress...) stands beside the
  pages, on a phone over their lower part, and what is left of its strip and its "Redact N regions" float over the page.
  `autora-tap.ts` answers a Redact tap or click from the page's text layer, and `PageCell` turns it into Spectra's own redaction
  mark with a handle on each side. Sign is Spectra's stamp mode with only the signatures showing (`html.autora-signing`): it starts
  with one in hand, a signature just saved is in hand at once, and they are kept in this browser only (`SpectraWindow.tsx`,
  `signatures`). The three hands of a typed one are fetched by `scripts/build-spectra.mjs`, as Spectra's own script pins them, and
  read through `ownFont` in `server/spectra/commands.ts`. A form's boxes are live with nothing in hand (`FORM_WIDGET_MODES`), and
  their answers are put in the file by `keep.ts` (`overlay/renderer/autora-forms.ts` hands them over), and the page is then drawn from the new file: `samebox.ts` gives the new box the caret and what was typed meanwhile (with a finger nothing is put in before the person is out of the box: the keyboard would go down with it). The edits to Spectra's files
  are in `overlay/renderer.patch`. The agent has every tool regardless of what is shown, and its manual (`server/handbook.ts`) describes this window. Pinned (a frame under 520px tall) it is
  for looking only. Video is a piece (MD-4; the window adds `&piece=1`): no header and no tool bar on a desktop or a phone, its
  preview and timeline one piece. `opencut-editor/src/autora/piece.tsx` (`VideoPiece`) lists the menu's entries from the same
  tools the bar had (`useVideoTools` in rail.tsx, plus the header's projects menu and Export) and sends them out with
  `autora:opencut:menu` when a right-click (capture phase, before the editor's own clip and preview menus; a clip is picked
  first), a held finger (`HOLD_MS`; the press is cancelled for the editor so its own long-press menus stay shut, and the lift's
  mouse events are swallowed) or Shift+F10 asks; `OpenCutWindow.tsx` draws them in the shared `BoardMenu` with its own File
  entries and sends the pick back as `autora:opencut:tool`. The agent's `video_ui` presses an entry by its label (`menu.ts`;
  a read lists them under `menu`). Without `piece=1` the editor still wears the tool bar (docs/TOOL-RAIL.md): `opencut-editor/src/autora/rail.tsx` (`VideoRail`)
  builds `src/components/ToolRail.tsx` (only OpenCut imports it and `src/lib/toolrail.ts` now, so `knip.json` lists both as entries;
  and `src/rail.css`, with `--s1`... named from the editor's `--a-*` tokens in
  `autora.css`) into the editor; a tool runs one of OpenCut's own actions (`invokeAction`, the keyboard shortcuts'
  registry), opens an assets-panel tab (`useAssetsPanelStore`) or flips a timeline switch; the overlay of
  `panels/assets/index.tsx` has no tab strip and the timeline no tool bar (its scenes and the ease between keyframes are
  entries of the menu, `src/autora/piece.tsx`; its zoom is the wheel's, two fingers' and Ctrl+= and Ctrl+-'s); the overlay of `timeline/components/layout.ts` makes the
  track-switch column 38px on a phone, and the overlay of `timeline/components/index.tsx` gives each track on a
  phone one button (its type icon) that a tap steps through on, muted and hidden (`PhoneTrackMenu`), in place of
  three icons. Video, before that: `opencut-editor/overlay/web/app/editor/[project_id]/page.tsx` is a whole-file
  copy of OpenCut's
  page with a `PhoneLayout` (preview, timeline, Media and Edit sheets over the timeline slot, Export beside them, no header row;
  `useShare` stacks the two, stands them side by side on a phone held on its side, and leaves the timeline out only where there is no room for it); keep it in step with the
  pin's page, which never moves. Pages, Sheets and Slides were already pictures of the pages with tap-to-point
  (`OfficePages`), and Autora 3D was already built for touch (its own bottom bar). The bar at the top of every window on
  a phone is the name and round icon buttons (`TakeControl`, download, full screen), not text pills. Games are not
  done yet. Music wears the shared rail (`src/components/ToolRail.tsx`, `src/lib/toolrail.ts`; docs/TOOL-RAIL.md):
  one slim transport row, the arrangement, a piano roll or mixer that opens with a clip or the Mixer tool and is one
  line when idle, trays for Song (tempo, key, bars), Add track and Zoom, and Ask Autora in the grid. Tests:
  `ui-pdfwindow`, `ui-video`, `ui-studio`.
- Full screen on a phone (`lib/fullscreen.ts`): one shared flag for every pinned tool (browser, app window, PDF,
  Pages/Sheets/Slides, widget), so Follow (`busiestSurface` in `Thread`) moves the stage to the next tool with the
  screen still full. While it is up, `components/ImmersiveChat.tsx` is laid over it: the agent's last reply as a
  `glance` (first sentence, fades after ~5 s) at the top; a translucent chat button and a one-line box that sends
  through `onSuggest`; and a Follow toggle. (One window per app: a Pages, a Sheets and a Slides document each have
  their own window and their own tab, all open at once.) The agent's hand that once drove the editors' controls is
  gone (AG-6, 0.9.471): no cursor is drawn in or over an editor.
- The room for the work on a phone (S-F7, 0.9.489). The keyboard: `index.html`'s viewport asks Android to make the page
  shorter (`interactive-widget=resizes-content`); an iPhone lays it over the page, so `lib/keyboard.ts` (started in
  `main.tsx`) measures it from `visualViewport` and sets `--kb` and `html[data-keyboard]`, which size `#root` to what is left. Since 0.9.521 there is no
  takeover and no Autora tab: a maximised piece (`.is-max`) is a card 8px in from the header, the screen's sides and the sheet (`useFilled.ts`, `phoneRoom`),
  and `PhoneWorkMenu.tsx`, the header's "...", stands in for the dock. The folded sheet's messages stay laid out, unseen, over the card (`.is-collapsed
  .conversation-flow__conversation`), so they must take no pointer: they once had every touch on the lower half of the work. On its side the open
  conversation is beside the board and takes none of its height. **The clock and the home bar** (opened from a home screen the page lies under them):
  `--notch` is in `--top-h`, so the header is that much taller. An editor must not keep them clear again: GDevelop's is told 0 (`Autora/autora.css`).
  Reaching for the work folds the sheet (`App.tsx`), once the finger is up and not when its hold opened a menu, since the card grows as the sheet
  folds and would lose the gesture (`onReached`). `lib/reach.ts` counts a touch inside a piece's frame too: such a touch never reaches
  the page, which sees only its window's `blur` with the frame as `document.activeElement`. It counts only with the page's user
  activation live (a tap in a frame activates its ancestors), so a frame that focuses itself as it loads folds nothing. Test: `tests/ui-phone-room.test.ts`.
- `src/`: the React client. `App.tsx` holds the session and stream; on a desktop the
  menu, the conversation and the canvas are three panes, the first two sized by their seams
  (`components/ResizeHandle.tsx`; widths and "menu folded to icons" kept per browser by
  `lib/panes.ts`, applied as `--rail-w` / `--flow-size`; read one with `usePane(name)`, never the whole
  set, or every pixel of a pull draws the app again);
  `lib/derive.ts` folds the event log into what the thread shows;
  `components/` renders it.
- Keeping long threads fast (measured: a 150-turn thread went from 100% CPU
  and 7 fps while a reply streamed to about what a 3-turn one costs):
  - The server holds a reply's streamed words for up to 60 ms and sends them
    as one `turn.agent.text` event (`server/heldtext.ts`, `sayText` in
    `server.ts`); any other event in the chat sends the held words first, so
    nothing is reordered.
  - `App.tsx` adds streamed events in batches (`lib/eventBatch.ts`,
    `EVENT_BATCH_MS`), not one render per event, and holds a reconnect's
    backlog until it is all in.
  - `derive()` output goes through `share()` (`lib/share.ts`), so unchanged
    cards keep their identity; `TurnBucket`, `CellView`, `Reply` and
    `Markdown` are `memo`ised on it. Every prop passed into `Thread` must be
    stable: handlers from `useCallback`, never inline arrows.
  - `.turn` has `content-visibility: auto` in `styles.css`, so off-screen
    turns cost nothing per frame. A new `position: fixed` element inside a
    thread card must be added to the `:has()` exemption there.
- `tests/`: plain `tsx` scripts, one per area. `npm test` runs every
  `tests/*.test.ts` it finds (`tests/run.ts`), so a new file needs no wiring.
  Updates have two: `update.test.ts` starts the server on data folders that older versions wrote (`fixtures/old-data`, made by
  `scripts/make-old-data.mjs`), and `scripts/check-image.mjs` starts the built image on what the version Umbrel offers now left,
  in the image workflow. `scripts/old-chats.mjs` is what both put in, look for and go on with, all of it made up.
- `docs/ARCHITECTURE.md`: why it is built this way.

## Smaller files that stand on their own (0.9.559)

- `server/find.ts` and `src/components/FindBox.tsx`: Find (Ctrl+K), over chats and what was said in them, files, notebooks, memories,
  skills and the app's own pages. No index: logs are read newest first for a second at most, and what was not reached is said.
- `server/untouched.ts`: New chat goes back to an empty chat nobody used. A new per-chat file counts as work there by its name alone.
- `server/spell.ts`: what a misspelt word was meant to be, for the top of a document's menu. English only.
- `server/docxstyles.ts`: gives a Word file with no styles Word's usual few as it is opened.
- `server/gamelog.ts`: what changed between two versions of a game, in words, for its History. `server/placeholder.ts`: plain pictures
  for game objects with no art yet.
- `src/lib/panacea/tableEdit.ts` and `src/components/panacea/DataView.tsx`: typing and pasting in a table on the canvas.
- `src/components/panacea/PanelMenu.tsx`: a panel's menu, and that of several picked ones. `src/lib/panacea/linkLine.ts`: how a link is drawn.

## The agent loop (`server/turn/`)

- **Shape.** `runTurn` in `server.ts` calls `playTurn(turnHost, ...)` (`play.ts`) and keeps only the clean-up (`session.busy`,
  `running`, the desktop relay). `TurnRun` (`run.ts`) is the turn's state: what runTurn's closures used to share
  (`handedOver`, `ranSomething`, `loopStop`, `tools`, `route`, `pinned`, ...), as fields, with `byTask`, `sayRoute`, `charge`
  and `connect` (the conversation, the instructions, the loop watch). Each part is a function of the run: `askmodel.ts` (one
  model call, its retries and provider moves), `handle.ts` (`handleCall`: `offeredTool`, `heldBack`, `allowed`, then
  `runCall`), `rounds.ts` (`playRounds`: `step`, `finished`, `runCalls`, `afterRound`), `watch.ts` (`faultOf`, `watched`),
  `research.ts`; two parts keep state of their own, `WorkRecall` (`recall.ts`: memory during the work, site notes) and
  `TurnCode` (`code.ts`: code cards, the person's edits, the project check). `constants.ts` holds the limits read once from
  the environment and talk mode's `think_longer`.
- **The host.** What the turn reaches in `server.ts` (the event bus, `running`, `previews`, approvals, presence, the prompt,
  the automation budget) is `TurnHost` (`host.ts`), built once as `turnHost`. The turn's modules import nothing from
  `server.ts`.
- **Traps.** Read `run.tools`, `run.active`, `run.pinned`, `run.route` from the run when they are needed, never from a copy
  taken earlier: a tool call, a provider move, a hand-over or a step up changes them mid-turn. Making a `TurnRun` says the
  turn's first events (the model's note, `turn.route`), so it is made inside `playTurn`'s try. Something new that lasts a
  turn goes on the run (or on the part it belongs to), never in a module-level variable; a new server service the turn needs
  goes on `TurnHost`. Events go through `run.emit` (server.ts `emitEvent`), so redaction holds. The end-to-end tests
  (`tests/e2e-*.test.ts`) are the net for a change here: they drive the real server through whole turns.

## Roles: which model does which part

- **Roles** (`server/roles.ts`; `state.autoRoles` in `state.ts`). A named provider has one model (`models`) for everything; the roles
  (talk mode, quick tasks, hard tasks, background) are Automatic's alone, shown under Automatic in Settings ("Which provider answers",
  `AutoRoles` in `Settings.tsx`, read from `auto_roles` on `/api/settings`). Automatic fills each in itself (`autoRoleModel` in
  `providers.ts`, from the `tier` tags on the static model lists: quick and background take the cheaper `quick` model, background
  falling back to `cheaperSibling`, hard takes the `hard` model unless it costs `AUTO_DEARER` times the main one or more; a provider with
  no such model leaves the role on the main model). A choice the person makes is `{provider, model}` and may be on another vendor
  (`autoRoleTarget` builds the `Target`: provider, model, key, address, priced there); talk mode's only applies while Automatic is on
  its provider; one whose vendor has no key now falls back to Automatic's with a sentence in `roleProblems` (shown under Currently using).
  `AUTORA_COMPACTION_MODEL` still overrides background. Settings from before (`fastModels`, `backgroundModels`,
  `backgroundProviders` per provider) are read once into these (`migrateRoles`).
  **By task**: the router's gear for a turn picks the model (`modelForGear`: Fast and Low thinking the quick model, High the hard
  one, standard work the main model), chosen once at the start of the turn (`byTask` in `server/turn/run.ts`, on `Resolved.tasks`; a step up
  changes the thinking, not the model). Weighed by `taskModelChoice` against what the move costs, since a model's prompt cache is its
  own: taken freely on a chat under `HOLD_AT`, or when the last answer's cache has gone cold anyway, or up (quick to main to hard)
  when the router changed this long chat's gear; otherwise the model that answered last keeps it, never one the chat would not fit
  in, and the pill's reason says which and why (`turn.route` `task_role`). A chat's /model and an agent's own model are used as chosen.
  **There is no planner role, on purpose.** A planner on another model meant the conversation changed hands at every `set_mode`, and each
  hand-over cost one uncached read of the whole history by the model taking over (a model's prompt cache is its own); two models also read
  one history a little differently. Planning, building and every tool call run on the main model, in one conversation. A planner saved by
  an older version is ignored on load and dropped on the next save; `tasks.json` entries that recorded `planner`/`built` are still read
  (`workedBy` in `taskledger.ts`) so old tasks keep the pair they were priced as, and an old `mode.switch` event's `model` still shows on its
  chip. The stuck signals (loop watch, error budget, `[Stall]`, a failing project check) no longer hand the work to another model; the stops
  behind them are unchanged. Another vendor reading the history (background calls, an agent's own model) is safe because it is kept as
  `ChatMessage` and rebuilt per vendor on every call; `anthropicMessages` rewrites tool ids into ones Anthropic takes (Gemini's repeat each
  round, some gateways' carry a colon), unique and paired with their results. The context window is the smallest of `conversationTargets`
  (the main model and talk mode's voice). Traps: a new model call in the turn (`server/turn/`) takes its provider, key and address from the `Target` it
  calls, never assuming the main model's. `tests/e2e-roles.test.ts` drives it through the real server.
- **Talk mode's two layers** (`server/talkvoice.ts`, made per turn by `TurnRun` in `server/turn/run.ts`; `server/voiceline.ts`). A spoken
  turn's reply is a line or two said out loud (`turn.agent.text`, read by the speaker) and, folded under it, the written answer
  (`turn.agent.detail`; derive's `detail` on the reply, `ReplyMore` in the thread, shown and never spoken). Who writes the line: with a
  fast model for talk mode it answers itself, or hands the work over (`think_longer`) and says a line about each step (`narrate`)
  and the answer (`answer`), with what the reasoning model wrote in that step folded under it; with none (`writesForVoice` in
  `server/turn/run.ts`), the provider's own model's words are held until the step ends and go to `step`: said as they are when `sayableAsIs`
  (one or two plain sentences), otherwise given a line -- the voice's, without thinking, for an answer; `leadOf` the writing
  mid-work, with no second call. Writing whose line was NOTHING waits for the next line said (`owe`/`giveDetail`), and is shown at
  the end of the turn unless the person took the turn back. `server/history.ts` shows the next turn's model both. Traps: a line
  the voice may decline is dropped in `callVoice` (`keep`) before it is emitted; on the page, `partsInTurn`
  (`src/lib/speechline.ts`) keeps a rendering's parts in one place on the speech line, so nothing is heard in the middle of one.
  `newDrain` (the clips, a sentence at a time) runs one drain per generation, so a barge-in's old drain cannot play the next
  turn's sentences outside the line; `leftToSay` carries a stream that failed partway on from the sentence it was saying,
  by the audio that arrived and the pace `pour` timed.
  `tests/talkvoice.test.ts` and `tests/voiceline.test.ts` are the rules; `tests/e2e-talk-detail.test.ts` drives both paths through
  the real server, `tests/ui-talk-detail.test.ts` the thread.
- **The fast path** (`server/fastpath.ts`; called from `beginTurn` in `server.ts`, after `turn.user` is logged). A few exact questions the
  console can answer from its own clock and settings ("what time is it", "what's the date", "which model are you") are answered with no model
  call: `matchFastPath` is anchored on the whole message like `isSmallTalk`, so anything more ("what time is it in Tokyo") goes to the model as
  before. Safe by construction: it only reads; `runFastPath` answers under a 3 s timeout and a timeout, an error or an empty answer falls
  through to the normal turn (fail open); every decision is a `system.log` event `{ event: "fastpath", action, outcome, ms }` through
  `emitEvent` (no `message`, so it stays out of the thread), which is the audit trail for tightening the patterns. A fast turn is not an agent
  turn: no task record, no learning, no next-step chips. To add an action, add it to `FastAction`, `PATTERNS` and `answerFor`, with a case in
  `tests/fastpath.test.ts` for what must match and what must not. A local model (Ollama/llama.cpp) deciding the route was considered and
  rejected: a 1.5B model's confidence is not a measure of being right, it adds latency to every message, and a wrong catch answers the person
  with something false.
- **An agent's own model** (`model` on an agent in `agents.ts`, `{ provider, model }`; chosen on the Organization page's editor
  from `GET /api/agents-models`; `agentModelFor` in `roles.ts`; `providerFor(session)` in `server.ts`, used by `beginTurn` for the
  task ledger and by the turn, `server/turn/run.ts`). It replaces the main model for that agent's chat only: an agent runs in a chat of its own, so its
  model never shares the lead's conversation or prompt cache. The background model stays Settings' own. It holds
  its provider and is reached with that provider's own key (`reachFor`); the editor offers every provider with a key. When that
  key is gone the agent runs on the main model and a log line in its chat says why. Only the person sets it (the `agents` tool cannot), never on the lead, and `agentLine` tells the
  lead "Builds on X" so it can send work where it is cheapest or strongest.

## Cost per task, the improvements log, hand-offs and personality

- **Cost per task** (`server/taskledger.ts`, `routes/tasks.ts`, `src/components/TaskCosts.tsx` on the Usage page). One record per
  turn in `tasks.json`: the model, the build (`VERSION`), the kind of work, the cost of every model call it made, and how it ended.
  *Cost* is the spend ledger's own rows: `AsyncLocalStorage` carries the task through the turn's awaits and `recordUsage` tells
  `onUsage` listeners, so the rounds, the voice, compaction, a sub-agent and the look back after the turn are billed to it and a
  remark or a Threads post that merely overlaps is not. `tests/e2e-tasks.test.ts` checks the task's cost equals what the ledger
  gained, on a priced model. *Kind* comes from the tools called (`kindOfCall`), never from a model. *Good or poor* is only the
  person's mark, the project check (`noteCheck`, from `execCheck` in `server/turn/code.ts`) or an error ending the turn (`verdictOf`); a stopped turn or one
  nothing speaks for is *unjudged* and left out of the price. The price of a good result is everything the judged tasks cost over
  how many were good, shown from `MIN_JUDGED` (5) judged tasks. A task on an unpriced model is counted, never priced. An incognito
  chat leaves no record. Traps: the hook is in `beginTurn` (`withTask` around both `runTurn` and the learning that follows it; a
  `.then` registered outside it loses the task); a new place that calls a model needs nothing, it goes through `recordUsage`.
- **Improvements** (`server/improvements.ts`, the `improvements` tool in `specs/memory.ts`, `docs/improvements/README.md`). An agent
  records what Autora should do better as one file in `docs/improvements/` of a checkout (a git tree whose package.json is
  Autora's: named by `repo`, `AUTORA_REPO`, the terminal's folder, or where the server started), or in the install's own
  `improvements/` inbox when there is none; `file` moves the inbox into a checkout. It writes and never commits. A repeat of an open
  finding adds a line to it (and its model and build) instead of a second file. Every field is scrubbed with `redactSecrets`. The
  briefing (`MEMORY_GUIDE`) says when, and the error budget's note reminds an agent whose tool keeps failing.
- **Hand-offs** (`handoffTargets`, `producedWork`, `withoutHandover` in `agents.ts`, used by `runAgentTask`). An agent's `next` list
  is who *may* follow it. The agent says who does, on the last line of its report ("Hand over to: Reggie" or "nobody"); with no such
  line the followers start only if the task made or changed something. A test ping, a question or a plan starts no QA pass.
- **Personality** (`server/agentcharacter.ts`, `PersonalityShape.tsx`). Grows by itself, and the person may select a point on
  the shape and pull it out or in (drag or arrow keys; `PATCH /api/agents/:id` with `traits`, `withTraits`); it grows on from
  there. Neither the lead nor the agent's own words set it directly. Five points (warmth, humor, curiosity,
  candor, boldness) start genial and move a little with every message the agent writes in Threads (`developed`, driven from the
  `onThreadActivity` listener in `server.ts` through `developFromTalk`). It is told to the agent only when it speaks in Threads
  (`threadsVoice`), never in a task's brief, so it cannot touch the work or cooperation (`tests/organization.test.ts` checks the
  brief). Agents saved with the old personalities begin again once (`character: 2`), keeping their bonds and record. The lead
  has a shape too, grown the same way from what it posts, and shown on Autora's own Mind.
- **Tokens and rounds per task.** `closeTask` takes the turn's rounds of tool calls; `taskSummary` gives each cell's average
  tokens and rounds, and `builds` (each build's average over the person's own tasks, schedules left out) so an update can be seen
  to have made the work cheaper. Shown on the Usage page above the per-model figures.

## Skills: a library of SKILL.md folders, outside the Mind

- **What a skill is** (`server/skills.ts`). A folder `<state>/skills/<name>/` with a `SKILL.md` in the open Agent Skills format:
  YAML front matter (`name` = the folder's name, lowercase and hyphens, at most 64; `description`, what it does and when to use it,
  20 to 1024 characters; optional `license`, `compatibility`, `metadata`, `allowed-tools`) and the instructions under it, with
  scripts, references and assets beside it. `parseSkillMd` holds a text to that and says what to change; the front matter reader
  is deliberately small (scalars, quoted values, `|`/`>` blocks, one nested mapping or list) and refuses anything richer rather
  than reading it wrong. Autora's bookkeeping -- status, author, uses, worked/failed, the steps good turns took, the last five
  texts an edit replaced -- is `.autora.json` beside SKILL.md, so the skill itself stays plain and exports as it is.
- **How the agent uses them.** `catalogue()` puts every usable skill's name and description in the briefing (`SKILLS_GUIDE`,
  about 8k characters at most, the rest by name); the `skill` tool (`specs/skills.ts`, `runSkill` in `tools.ts`) loads one
  (`use`), reads a file of it (`read`), searches (`list`) and writes or improves one (`write`). Its folder is on disk for the
  terminal to run its scripts. One library is shared by Autora and every agent; there is no per-agent assignment, since the
  descriptions are what picks one. What the Mind holds about a skill is a note on when to reach for it (a procedure).
- **Trust.** The person's skills are live. An agent's new skill is a draft (offered, marked as such) until the person approves it
  on the Skills page or it has worked `LIVE_AFTER` (3) times: `noteSkillsUsed` in `server.ts` counts each turn that loaded a skill
  by how it ended. An edit keeps the text it replaced (`revertSkill`). Secrets are refused in SKILL.md and in text files.
- **Pace.** Good turns record how many rounds they took; `skillForUse` tells the agent the usual, and `overBudget` adds one
  `[Step budget]` note to a turn running past twice it (never under eight rounds).
- **Out of the Mind.** `memory_write`/`memory_update` refuse kind `skill` (`SKILL_NOT_MEMORY`); on start `moveSkillsOutOf` turns any
  skill memory, Autora's or an agent's, into a skill (live if it was confirmed, else a draft) and forgets the memory.
- **The page** (`src/components/pages/SkillsPage.tsx`, `src/lib/skills.ts`, `server/routes/skills.ts`): drafts to approve, the
  library, an editor that checks SKILL.md as it is typed (`/api/skills-check`), files, versions, export (`.zip` of the folder)
  and import (a `.zip` of one or more skill folders).

## Memory that earns its place

- **Dead ends.** A turn the error budget stops writes `ErrorBudget.deadEnd`; one the loop watch stops (a repeated call, a stall)
  writes `LoopWatch.deadEnd`: what was asked, why it stopped and the calls that went round, as a provisional fact.
- **Riding along.** The look back counts every recalled memory that neither helped nor misled (`MemoryGraph.missed`). From
  `DIM_AFTER` (5) it ranks lower, from `QUIET_AFTER` (15) it is not recalled by itself (search still finds it); helping once, the
  person's "Still true" or an edit sets it back to nought, and pinned ones are never counted. The Mind flags both.
- **Background model.** With no Background role or fast model named, unwatched work runs on `cheaperSibling` (the provider's
  priced default, when it costs at most half the main model); a call that fails on it is made again on the main model.

## Learn mode, and no agent cursor

The agent has no cursor. It works at its own speed, in every window, and the window shows the result. How it teaches instead
is Learn mode (docs/LEARN.md). What remains of the old pointer machinery: `server/human.ts` (the browser's page, with a person's
pointer and typing rhythm only where a CAPTCHA asks for the hand), and `CURSOR_SCRIPT` in `pagescripts.ts`, which draws the *person's*
own tap in the live copy. `lib/thought.ts` keeps `thoughtForTool`, the few words a tool card shows for a call. Shell commands have
no terminal window: their streamed output is a collapsible card in the conversation. Tests: `thought.test.ts`, `learn.test.ts`,
`ui-learn.test.ts`.

## The mirror view (the browser's live copy)

Intent: `intent/2026-11-19-new-web-browser-architecture.md`. Chromium stays on the server and is the only browser; the mirror
changes only how the person sees and touches it. Behind the browser menu's **Live copy (preview)** (`lib/liveMirror.ts`, kept per
browser, pictures by default until R7 is measured on an Umbrel box and a phone).

- **Recorder** (`server/mirror-script.ts`): plain JS run by CDP in an isolated world (`MIRROR_WORLD`) of the top frame, so the
  page's script cannot see, call or fingerprint it; output goes through a binding that exists only in that world. One snapshot
  (`ser`: ids per node, absolute addresses, form values, scroll offsets, open shadow roots and adopted sheets, `<style>` text read
  from `cssRules` so `insertRule` sheets come too), then batches once a frame: `kids` (a node's whole child list, known children
  as `{r: id}`, so ordering can never go wrong), `attr`, `text`, `css`, `val`, `scroll`, `focus`, `ptr` (trusted mouse events:
  the agent's hand), `vp`, `rect` (picture regions, document coordinates). A poll (250 ms) catches values set by script, grown
  sheets and moved regions. A password is its length only, from here on.
- **Server** (`server/mirror.ts`, `MirrorRecorder` on the tab's CDP session; `LiveBrowser.setView`): `cleanNode`/`cleanOp`
  drop scripts, `on*`, `javascript:`, frames, meta/base, forms' actions, `srcdoc`, `integrity`; links become `#`; every
  sub-resource (img, srcset, stylesheet `<link>`, CSS `url()`/`@import`, SVG `use`) becomes a `ResourceTokens` token, redeemed by
  `GET /api/sessions/:id/browser/mirror/r/:token` through the browser context's own request session (its cookies), cached in
  memory (`ResourceCache`, 48 MB), CSS rewritten again, served with `Content-Security-Policy: sandbox`, `nosniff`, and never as
  HTML (`servedType`). Messages go out through `hooks.onMirror` -> `sendEphemeralRaw` in `server.ts`, redacted as JSON text
  (`redactForPerson`; a DOM is deeper than `redactDeep` walks), never written to the log. Health: snapshot over
  `MIRROR_LIMITS.snapshotBytes` (6 MB), more than 4000 changes a second for 3 s, or picture regions over half the viewport ->
  `fallback` for that page (it tries again on the next page, or on **Pictures · try the live copy**).
- **Pictures only when needed**: each window says its view (`POST /browser/view`, every 15 s, lease 40 s). While every viewer is
  on a live copy `LiveBrowser.syncPictures` stops Chrome's screencast (no encoding at all); a Picture viewer, a fallback or a
  lapsed lease starts it again with a `nudge`. Canvas, video, iframes, embeds and closed-shadow custom elements are **picture
  regions**: `captureRegions` clips them with `Page.captureScreenshot` (document coordinates), video 4/s, others 2/s, only on
  change, at most four per tick, and the client paints them into a canvas in their place.
- **Client** (`components/MirrorView.tsx`, `lib/mirrorDom.ts`): an iframe with `sandbox="allow-same-origin"` (never
  `allow-scripts`) whose first document carries a CSP that loads nothing but Autora (`'self'`, `data:`); `MirrorDom` re-checks
  every tag, attribute and address before it builds. The copy is laid over a spacer `<img class="frame">` of the page's size, so
  the stage's picture rules size it, and fitted inside it like `object-fit: contain`. It is built under the picture and swapped
  in once its style sheets are in; when it falls back it stays until a newer picture arrives. A copy whose document comes out
  more than 35% longer or shorter than the real one reports itself unhealthy (pictures for that page).
- **Input**: where the person works the page directly (desktop, the board, full screen) the copy takes it (`local`): scrolling
  is the copy's own and is sent as an offset (`POST /browser/mirror/scroll`, `__autoraMirror.scroll`); a wheel the copy cannot
  absorb goes to the real page as a wheel; clicks carry the node id and the place within it (`LiveBrowser.mirrorPoint`, falling
  back to the coordinates); typing echoes in the copy's own field at once and goes out batched (`type`, `key`), the page's value
  waiting 1.5 s behind the person's typing; hover rests send `POST /browser/hover` (the copy's own `:hover` needs nothing). Every
  input uses the existing routes, so `agentDriving` and Take control hold unchanged. On a phone in the thread the copy takes no
  pointer and the stage's handlers act as on the picture (a finger scrolls the chat).
- **Scrolling the picture** (`lib/scrollAhead.ts`, `ScreencastCell`): a finger or wheel moves the picture on the screen at
  once by what the server has not shown yet, one `POST /browser/scroll` is on its way at a time (carrying everything asked for
  meanwhile), and the server answers when the scroll is painted (`PAINTED_SCRIPT`, with `at` on the frames' clock), mapping the
  page's fields once scrolling stops. A part is taken back when a picture sent after it is on the screen (`Frame` `onShown`), or
  after `LANDED_MS` when none comes (past the page's end). It used to wait 150 ms for the page to go quiet on every step and queue
  each step behind the last: 210-310 ms a step, a few moves a second. Test: `scrollahead.test.ts`, `ui-browser-phone.test.ts`.
- **The page takes the shape of its window** (R1.5; `lib/pageRoom.ts`, `server/pageviews.ts`, `LiveBrowser.fitRoom`), the browser's and the app window's
  alike: each window says its room with its view (`room: {w, h}` in the same lease), worked out by `roomFor`: under 800 wide the
  window's own width, else 1280, and as tall as the window's shape makes it. The server lays the page out at the newest room among the live
  leases, and at the usual 1280x800 when there is none, so a phone gets the page's phone layout and the agent works on that same page
  (a read of it says when it is narrow). A page narrower than 800 is drawn at two dots to a pixel: Chrome's screencast always comes at one, so
  the sharp still sent once the page settles carries it (`still`), and the frames that still causes are held and dropped when nothing
  changed. With the keyboard up the room is shorter and the field being typed in is scrolled into it. The app's View menu has Fit
  the window (default) and the fixed Phone, Tablet and Desktop sizes. Tests: `ui-page-room.test.ts`, `ui-app.test.ts`.
- **Not yet** (each is a phase in the intent): every iframe is a picture region (R5.1, R5.2); R7's figures are not measured yet,
  the readout (Show the copy's readout) is there to measure them; the copy is not the default (phase 5).
- Tests: `mirror.test.ts` (cleaning, tokens, masking, and a real Chromium: snapshot, change, rect, scroll, canvas region,
  fallback, a `__pwned` probe in the sandboxed frame, no request from the viewer to the site); `ui-browser-mirror.test.ts` (the
  built app: the copy is drawn, scrolling asks for no pictures and moves the real page, a click and typing reach the real page,
  a canvas is a live picture, Picture mode brings pictures back).

- **The app window (the Creator) uses the same copy** (`AppPreview.tsx`, `MirrorView` `channel="preview"`). Its own Chromium
  (`previewRunFor`) streamed 12 fps JPEGs, so every scroll, hover and tap waited on a round trip and then on the next frame; touch
  was worst, since a finger drag was batched into wheel events sent to the server. It now tells the server it shows the copy
  (`POST /browser/view?target=preview`, the same lease) and draws it in place of the picture: Use works the copy itself
  (scrolling and touch are local), Select and Region leave the pointer to the window's own handlers, which draw over the copy in
  page pixels as they did over the picture. Pictures are the automatic fallback (the page is drawn as a picture until the copy is
  ready, and again when the server falls back); there is no switch for the person. Messages carry `source: "preview"` and
  `lib/liveMirror.ts` keeps one channel per page, so a Creator window beside a live browser card never shows the other's page;
  resources come from `/api/sessions/:id/preview/mirror/r/:token`; view, resync, scroll and hover take `?target=preview`. A
  `<select>` answers its click with the choices, which the window lists itself (`mirrorSend`). Tests: `ui-app-mirror.test.ts`
  (no pictures once the copy is shown, wheel and finger swipe scroll the copy and the real page follows, a click reaches the
  page), `livemirror.test.ts` (channels), `ui-app.test.ts`.

- **Usability-trial fixes (2026-11-19, `docs/archive/TRY-IT-2026-11-19-GAME.md`)**: `server/overlap.ts` gives `game_from_model` a footprint that reads `window:cad_` (it exports the 3D model), so it never
  runs beside the `cad_*` call that makes the model; `heldTitle` (`ToolCell.tsx`) says "Not run: ..." for steps the app held back; `lightScene` (`src/lib/gamephysics.ts`) gives the base layer an
  ambient light and a sun when a model is placed and the layer has none (unlit 3D is black); `checkInstruction` (`server/gamedesk.ts`) also flags an unquoted `keyboardKey` / `mouseButton`
  and a value in an internal slot (a parameter list that starts at 1 has `""` at 0); `game_template camera-3d` is the every-frame camera event; `placeholderPng` makes rounded, triangle, ring,
  arrow, shaded ball and button pictures; in `App.tsx` the shortcuts for Mind and voice are Alt+K and Alt+V and a bare letter with nothing focused goes to the message box
  (`tests/ui-typing.test.ts`), and with no model connected the composer shows a "Connect a model" button.

- **The browser on the graphics chip** (`server/browsergpu.ts`, `launchShared` in `server/chromium.ts`, `tests/gpu.test.ts`): a headless Chromium in a container draws WebGL on the CPU (SwiftShader /
  llvmpipe) unless given the chip, so a 3D page or game ran at about a frame a second on a machine whose own Chrome ran it perfectly. Three parts: the compose file passes `/dev/dri`, the
  Dockerfile installs Mesa (`mesa-dri-gallium`, `mesa-egl`, `mesa-gbm`, `mesa-gles`, and `mesa-vulkan-intel` where it exists), and `gpuCandidates` lists routes (ANGLE over EGL, over Vulkan
  pointed at the chip's own ICD, over GLES) that `pickGpu` tries in turn. Each is **verified**: the browser is asked for its WebGL `UNMASKED_RENDERER` (`webglRenderer`), and one that is
  SwiftShader / llvmpipe is closed and the next tried; if none gets the chip the browser starts as it always did. With no render node nothing is tried. The outcome is remembered for the life of
  the server (`gpuChoice`) and logged (`[browser] graphics chip in use (OpenGL (EGL)): ANGLE (Intel, ...)`, or `drawing on the CPU`). `AUTORA_BROWSER_GPU=off` turns it off; `AUTORA_BROWSER_GPU_ARGS`
  replaces the routes with the person's own flags. The picture stream to the window is unchanged (JPEG from the screencast); only the drawing moved. **Not verified on a real chip in the
  sandbox it was written in**: the selection and fallback are tested, a faked render node proved the fallback end to end, but which route an N95 accepts is learned from its log line.
