# Phase 2: what remains of making Autora a solid product

Written 2026-12-24, at the end of phase 1 (0.9.513). This is the whole list of what is left: a new session can start from this file alone.

The task, as the person gave it: **"Your job is to turn Autora into a solid product. Polish every inch of the software, especially Panacea."**

## How to read it

Each item has an id (`P2-…`) and one mark. The mark says how much is known, so nothing that is only suspected passes for a fact:

| Mark | Means | First step |
|---|---|---|
| **BUILD** | Known and agreed or plainly wanted; not made yet | Build it |
| **FIX** | Seen, and it is wrong | Write the failing test, then fix it |
| **CHECK** | Seen once, or suspected; not confirmed | Reproduce it. Then it becomes FIX, or is struck off with a line on why |
| **UNKNOWN** | Never looked at. It may be fine or broken | Look at it in the running app and write down what was found |
| **DECIDE** | The person's to answer | Ask once, with a recommendation; do not build past it |

Working through it:

- When an item is done, change its mark to **DONE** with the commit's short id. When looking turns up something new, add it here with an id of
  its own. Never delete an item without saying why.
- `docs/PANACEA-SPEC.md` is binding (only the person changes it) and `CLAUDE.md` holds the rules for every change: release bump and
  notes, handbook and its test in the same commit, `npm run check` before a push.
- See it in the running app before and after, on a computer and a phone, light and dark. Most of phase 1's findings came from looking, not
  from reading code.

## Order

1. **Part A**, what decides whether 0.9.513 is sound where people really use it.
2. **Part B**, work already known, Panacea first.
3. **Part C**, tool by tool: the FIX and CHECK items, then the UNKNOWN ones.
4. **Part D**, the rest of the app.
5. **Part E** whenever the person has a moment. None of it blocks the rest.

---

## Part A. Is 0.9.513 sound where people use it?

Phase 1 was tested in Chromium in a container, with a scripted model. Everything here is outside that.

| Id | Mark | What | How to settle it |
|---|---|---|---|
| P2-A1 | **UNKNOWN** | **Safari and Firefox.** Everything was looked at in Chromium only. Every browser on an iPhone or iPad is Safari underneath, and phase 1 changed a great deal of phone work: the popover layer menus use, `:has()`, held fingers inside frames, the keyboard's room, full-screen edges, video export | Try each tool in Safari's engine and in Firefox. This container has Chromium only, so it needs another machine or the person's device |
| P2-A2 | **UNKNOWN** | **A real phone and tablet** (PH-4 in `docs/PANACEA-CONSISTENCY.md`). Phones were emulated. Not tried: a real keyboard coming up, the clock and home bar when opened from the home screen, a tablet with a cut-out, how a held finger feels | One pass on a real iPhone, an Android phone and an iPad, with the person or their device |
| P2-A3 | **UNKNOWN** | **The container image** has not run anywhere with this version in it. It gains Ghostscript and Tesseract (about 110 MB). The pull request builds it for both processor types without publishing it, and that passes now (its first build failed on a file missing from `Dockerfile.base`; `tests/dockerfiles.test.ts` holds the three Dockerfiles and the prebuilt base together) | See that the build passes again after the merge. Then, in the running container: compress a PDF, read a scan, open Images |
| P2-A4 | **UNKNOWN** | **An existing install updating to 0.9.513.** Tests start from empty or fresh data. Old chats, canvases, songs, videos, saved windows and settings were not opened after an update | Take a copy of a 0.9.512 data folder with work in every tool, start 0.9.513 on it, open everything |
| P2-A5 | **UNKNOWN** | **Whether the agent works as well as before.** Its manual (`server/handbook.ts`), some tool descriptions (`server/specs/video.ts`) and `server/tools.ts` changed. `CLAUDE.md` asks for `npm run eval -- code` before such a change merges. **It was not run**: it needs a model key and costs money | Run it on the version before and after (`docs/EVAL.md`, `--compare`), for each vendor in use |
| P2-A6 | **UNKNOWN** | **Real services** never reached from the container: sound search (Openverse, Freesound: this address was throttled), captions (Deepgram: no key), typefaces from Google at first pick on a slow line, WebM export over https | Try each once on a real install |
| P2-A7 | **UNKNOWN** | **Speed.** No figures were taken for time to open, typing in a long document, a canvas with many pieces open, a chat with thousands of messages, or memory after an hour | Measure on a computer and a mid-range phone; write the figures here; then decide what to fix |
| P2-A8 | **CHECK** | `tests/ui-offline.test.ts`, "Games: what is made without a connection is kept", failed once in a full run: the scene was not drawn within 60 seconds. Not reproduced since: 94 openings, up to seven at a time, each drew within 6.3 seconds and none had its frame replaced. Later, with eight browsers at once, `ui-two-pages` met what is probably the same (once in about 50): the game was drawn on the screen, its frame was not replaced, and the frame never answered the test's question. So for a person nothing was wrong that time; why the frame does not answer is **unknown** | If it is seen again: log whether the frame held was detached, what the frame says and a screenshot, before the test gives up. A blank Games window for a person would be the same fault |
| P2-A9 | **UNKNOWN** | **Screen readers.** Work without a mouse was done; what a screen reader says was not looked at in any tool | One pass with VoiceOver or NVDA over the conversation, a menu, the canvas and a document |
| P2-A10 | **DONE** (0.9.559: a file that tries Images too goes to the group that builds it) | **What GitHub's tests leave out.** Only one of the four groups builds Images, so the Images parts of `ui-offline`, `ui-two-pages`, `ui-kept`, `ui-caret`, `ui-piece-new` and `piece-new` are skipped there without a word. They passed here | Build it in the groups that need it, or give those parts a file of their own that `tests/affected.ts` sends to the group with Images |

## Part B. Known work, Panacea first

| Id | Mark | What | Where |
|---|---|---|---|
| P2-B1 | **DONE** (0.9.559) | **Duplicate** in Music, Video, Images, Games and 3D (FG-5, S-W3). Documents, Sheets, Slides and PDF have it: a copy named "… copy" in Artifacts, and a line that says so | `fileGroup` in `src/components/panacea/pieceMenu.tsx` already takes `duplicate`. Server: one route beside `savePiece` in `server/piecefile.ts`, each desk giving its own file as `keepBefore` gets it (`songFile`, `gameFile`, `modelFile`, the layered `.pcraft` for Images). Video: OpenCut's own `duplicateProjects`, the copy listed under Projects |
| P2-B2 | **DONE** (0.9.559: in the menu of any picked panel) | The floating "N picked · Group · Put away" bar over several panels goes into the selection's right-click menu (CH-3, S-C5a) | `src/components/PanaceaWindow.tsx`, near `putAwaySelected` |
| P2-B3 | **DONE** (0.9.559: a held finger opens the menu of a card or a panel; the ⋯ is gone) | The "⋯" on a picked panel or board card goes; a held finger opens the menu there, as on every piece (CH-4, PH-1, S-X7) | `PanelCard.tsx`, `BoardView.tsx`, `src/lib/touchSelect.ts` |
| P2-B4 | **DONE** (0.9.559: the shared list, of the app's own project, so it also works where the work folder is a whole machine) | An app's saved versions are the one tool with a list of its own (**History (Saved versions…)** opens a side panel). Give it the shared History list | `AppVersions.tsx`, `AppPreview.tsx`, `server/piecehistory.ts` |
| P2-B5 | **BUILD** | One shape for a question asked from a piece's menu (MS-10), and one shared description of the menu for the two implementations (MS-1) | `src/lib/panacea/`, `src/frames/menu.ts`, `BoardMenu.tsx` |
| P2-B6 | **DONE** (0.9.559: New scene in the Video menu) | A person cannot make a new scene in a video: only Autora can. The menu lists the scenes once there are two | `opencut-editor/src/autora/piece.tsx` |
| P2-B7 | **DONE** (0.9.559: `server/gamelog.ts`) | Games keeps no log, so it is the one tool without History | `server/gamedesk.ts`; register with `keepsHistory` |

**Live links**

| Id | Mark | What |
|---|---|---|
| P2-B10 | **DONE** (0.9.559: the page is drawn again instead of made again, so its notes, size and links stay) | A PDF's linked page is made afresh when its photo changes, and notes put on that page are lost |
| P2-B11 | **DONE** (0.9.559: a caption follows a rename until the person writes their own) | A linked thing's caption does not follow a later rename of its source |
| P2-B12 | **DONE** (0.9.559: a line goes over or under a piece in its way (src/lib/panacea/linkLine.ts)) | A link's line passes behind a third piece standing between the two |
| P2-B13 | **DONE** (0.9.559: in a document, for a table and a picture; a slide is one drawing the click cannot be told apart on, so there it stays the line's Go to) | Double-click on linked content in a document or a deck goes to its source (LK-4) |
| P2-B14 | **BUILD** (read against the app in 0.9.559: every piece has its node and Link to…, a part is named on its line and has a chip of its own, so it is not taken for the whole; not there: a node on the picked cells themselves, and the linked cells tinted in their sheet) | LK-1, LK-2 and S-L4 (a link to a part is never taken for a link to the whole): read each against the app as it is now |

**The canvas, Maximise and the phone**

| Id | Mark | What |
|---|---|---|
| P2-B20 | **CHECK** | On a tablet on its side, a song opened while a document was still opening was left out of view. Seen once |
| P2-B21 | **UNKNOWN** | The conversation's drag edge right beside a maximised editor: does the drag survive passing over its frame? |
| P2-B22 | **UNKNOWN** | Dragging a piece out of the header with a finger |
| P2-B23 | **UNKNOWN** | Autora's tab, the canvas buttons' tab and the message box's grip on a phone in the dark theme |
| P2-B24 | **UNKNOWN** | The phone-device piece (an Android phone on the canvas): its tool is not installed in the container, so it was never seen |
| P2-B25 | **UNKNOWN** | How large a piece's menu is when the canvas is zoomed far out, in Documents, Sheets, Slides and PDF |
| P2-B26 | **DONE** (0.9.559) | A panel's grip on its right edge (a chart, for one) wears the diagonal stripes meant for a corner grip, two grey marks half outside the card; and a table's corner grip is drawn over the last number. Both show in `docs/screenshots/canvas.png`. `.pa-panel > .pa-resize` in `src/styles/18-panacea.css` never takes the corner's background off |

## Part C. Tool by tool

### Documents, Sheets and Slides

| Id | Mark | What |
|---|---|---|
| P2-C1 | **DONE** (0.9.559: English words, up to three at the top of the menu, server/spell.ts) | No spelling suggestions on right-click in Documents |
| P2-C2 | **DONE** (0.9.559: given Word's usual few as it opens, server/docxstyles.ts) | A document file without `styles.xml` offers no Heading 1 |
| P2-C3 | **DONE** (0.9.559: said only when the chat is open somewhere, Word, Excel, PowerPoint and PDF) | Autora tells itself a file "is open in the Documents window" even when no browser has the chat open (`server/office.ts`, two places) |
| P2-C4 | **DONE** (earlier, seen again 2027-01-02: a column widens for a number or date typed or formatted in it; one narrowed by hand shows it, as in Excel) | Sheets: a column narrower than its date shows `########` |
| P2-C5 | **DONE** (looked at 2027-01-02, kept: making the rule by itself would put one on the cell before the person chose what it says) | Sheets: the rules pane opens with nothing but "Add a rule" on a cell without one |
| P2-C6 | **DONE** (0.9.559: the dialog has a line per field; on a phone a pane is the whole width; no tip on a named equation) | The Pivot table dialog is dense; on a phone the Rules pane leaves a strip of grid beside it; the equation gallery's tip repeats its caption |
| P2-C7 | **DONE** (0.9.559: a chart follows deleted and added rows and columns; "Count: 9" was right, it counts the cells picked that hold something) | Sheets: deleting a chart's rows keeps the old bars, and the foot said "Count: 9" |
| P2-C45 | **FIX** | Documents: a section break still clears what Undo had, two seconds later (the editor learns of a section from the file only; `hasNewSection` in `office/patches/0026`), and so does a change Autora makes to the document while it is open |
| P2-C46 | **DONE** (0.9.559: looked at on the screen: what is changed is kept through a save. A theme font did nothing in a document that names its own font, as the ones Autora makes do; it does now: `office/patches/0029`, `tests/ui-office-theme-fonts.test.ts`) | Documents: a style or theme changed by hand, then saved. Since patch 0026 its look is read back from the file without the rest; looked at in the code, not on the screen |
| P2-C47 | **DONE** (0.9.559: tests go past a save and then Undo in 3D, PDF, Images and Video; Music keeps its steps in the page and a save does not touch them, read in `useSong.ts`; Games not tried) | Undo after a save in Music, Video, Images, Games, 3D and PDF. It was broken in Documents and Slides and nobody had noticed (`tests/ui-undo-saved.test.ts` covers the three Office editors). The PDF editor is known to forget its steps at Save |
| P2-C48 | **DONE** (0.9.559: it aims at where the editor will be once the move is done) | Video at a plain http address, on a machine so busy that moving the clip takes longer than an eighth of a second: a clip at double speed is moved on again and again and its pictures stay up to a second behind while it plays (paused and exported it is exact). `opencut-editor/src/autora/plain/frames.ts` could aim at where the editor will be, by how long the last move took |
| P2-C8 | **DONE** (0.9.559: looked at again: Equation and Split the page open what they say, Page number and Date open their lists, Compare asks for a file) | Documents: Equation, Compare, Page number and Date, run by typing their names, showed nothing in one sweep |
| P2-C9 | **DONE** (0.9.559: looked at again: Split the page works from inside a table) | Documents: "Split the page" in a table worked 0 times in 4; in Outline view a double click picked the whole window |
| P2-C10 | **DONE** (0.9.559: a filter that is on is ticked; the formula bar is meant to show only while a cell is typed in (S-K2), on a phone too) | Sheets: whether pivot and filter show as pressed; the formula bar on a phone |
| P2-C11 | **UNKNOWN** | Dark theme: Compare and the versions view in Documents; white-filled text boxes and shapes on a dark sheet |
| P2-C12 | **UNKNOWN** | Slides: video, 3D model, fonts, background picture, picture fill, lists as sub-menus, Merge cells, the slide sorter |
| P2-C13 | **UNKNOWN** | Sheets: Checkbox, Suggested charts, a Column chart from one cell, "Side by side or stacked", the sheet tab's menu, hiding and showing sheets, whether a pasted picture survives a save |
| P2-C14 | **UNKNOWN** | All three: cancelling a file picker, a zip of images, keys on a Mac, a document with comments and a sideways section, shortcuts pressed while the menu is open, the menu from the piece's handle |

### PDF

| Id | Mark | What |
|---|---|---|
| P2-C20 | **DONE** (0.9.559) | A new blank PDF closed with nothing in it leaves its file (Documents, Sheets and Slides no longer do) |
| P2-C21 | **DONE** (0.9.559: a click puts a box of an ordinary size there; a shape and a callout too) | Add text, then one click on the page, places nothing. Seen in a test script; try it by hand |
| P2-C22 | **DONE** (0.9.559: Spelling, a repair, portfolios and the folder lists reach them; all are answered, and the background health sweep is refused) | Commands the editor can send that Autora's server does not answer: `create_batch_scratch`, `delete_batch_scratch`, `restore_snapshot`, `portfolio_member_dir`, `stage_send_copy`, `web_origins_for`, `request_quit`, `prune_batch_logs`, `discard_web_capture`, and the shape of `list_pdfs_recursive`. Can a person reach any of them? Answer it or take its entry out |
| P2-C23 | **DONE** (0.9.559: the three counts to act on, in words; what does not apply is not listed) | The Accessibility pane's summary line is dense |
| P2-C24 | **UNKNOWN** | Presenting a PDF full screen |

### Images

| Id | Mark | What |
|---|---|---|
| P2-C30 | **DONE** (0.9.559: each has a small picture beside its name) | Shapes and patterns are listed by name only; show them |
| P2-C31 | **DONE 0.9.559** (decided 2027-01-02: it keeps off them; `src/frames/clear.ts`) | The menu can cover the very words being styled |
| P2-C32 | **DONE** (0.9.559: blend, name, lock, order and what is in a group had been lost; all are in Layers, All layers) | Layers shows names, show and hide, opacity, New layer and Delete. Has anything the old panel could do been lost (S-P7)? |
| P2-C33 | **DONE** (0.9.559: the editor draws no sheets; the layers are in the menu) | The editor draws its own sheets and their titles and Close: do they look like the rest (CH-7, S-W9)? |
| P2-C34 | **DONE** (0.9.559: removed, with the agent's hand that Visible work left behind) | Dead code for a bar that no longer shows, in `photo/overlay/` |

### Video, Games, Music and 3D

| Id | Mark | What |
|---|---|---|
| P2-C40 | **DONE** (0.9.559: it was not; the scene one is in is ticked) | Video: whether the scene one is in is marked in the menu's Scenes |
| P2-C41 | **DONE** (0.9.559: a tab has the quiet ring of everything else, inside it) | Video: the focus ring on "Presets" in the ease panel is too strong |
| P2-C42 | **UNKNOWN** | Games: "Run a preview" in the variables dialog, and the drawer's "Gameplay tests": do they work here at all? If not, take them out |
| P2-C43 | **DONE** (0.9.559) | Music: Cut in the Clip menu has no icon |
| P2-C44 | **DONE** (0.9.559: the model as it was opened is where Undo begins; a heading among a section's controls is quieter than the section's name) | 3D: on a new model Undo is offered and takes the starter block away; headings are doubled in some panels |

## Part D. The rest of the app

| Id | Mark | What |
|---|---|---|
| P2-D1 | **DONE** (0.9.559) | Small changes still fail without a word when the server refuses: browser bookmarks, the list of an app's versions, a reply's thumbs up or down |
| P2-D2 | **DONE** (0.9.559: the wording) | Settings: secrets from the environment are called "Container Env" (`src/components/SecretStore.tsx`); Settings › Keys is long |
| P2-D3 | **DONE** (0.9.559: said shorter) | Usage and System: dense wording in places (the billing note, "Tool output sent to the model", "How each model is doing", "in the directory Umbrel keeps") |
| P2-D4 | **UNKNOWN** | Pages looked at only as they stand, not used end to end: Automations, Notebooks, Organization, Threads, Skills (making, running and editing one of each), Code with a real repository |
| P2-D5 | **UNKNOWN** | Talk mode and dictation: no microphone in the container |
| P2-D6 | **UNKNOWN** | Notifications to a phone, and Autora installed as an app from the browser |
| P2-D7 | **UNKNOWN** | Text at 200% and the system's larger text size |
| P2-D8 | **CHECK** | `docs/improvements/memory-write-named-fields-stripped.md` is `taking-it`: named fields reported as lost on the way to a tool. Not reproduced. The log now says which fields arrived; look at the next sighting |
| P2-D9 | **DONE** (0.9.559) | Stale documentation: `docs/PANACEA.md` ("started from Capabilities → Flowchart"), `docs/MEDIA-MENUS.md` (Video's "Today: OpenCut's header…"), the comment on `setWritingFull` in `src/lib/fullscreen.ts`, R21 of `docs/REVIEW-2026-12.md` |
| P2-D10 | **CHECK** | A chat on a subscription (Claude Code, Gemini): the folder is looked through when the program says it is about to write, which may be before it has. The card for that file would then come only with the next write or at the end of the reply (`cliWrote` in `server/turn/askmodel.ts`). Seen in the code, not on the screen |

## Part E. The person's to decide or confirm

Built in phase 1 on my judgement, because nobody had said. Each stays as it is unless the person says otherwise.

| Id | Mark | Question | As it is now |
|---|---|---|---|
| P2-E1 | **DECIDED 2027-01-02: as it is** | Maximise on a phone | The work fills the screen; Autora is a small tab low on the right edge |
| P2-E2 | **DECIDED 2027-01-02: as it is** | A phone on its side | The work has the full width, the message box is one row along the foot, the open conversation is a column beside it |
| P2-E3 | **DECIDED 2027-01-02: as it is** | A tablet held upright | The conversation stands along the foot |
| P2-E4 | **DECIDED 2027-01-02: as it is** | A new Autora on a phone, with no model yet | The conversation opens by itself until it is folded |
| P2-E5 | **DECIDED 2027-01-02: as it is** | New over work that is there | Nothing is asked; the old work is kept in Artifacts and a short line says where |
| P2-E6 | **DECIDED 2027-01-02: as it is** | Leaving a document or sheet without a mouse | Escape twice, then Tab |
| P2-E7 | **DECIDED 2027-01-02: as it is** | The widgets in the corner (Settings › Appearance) | Removed: picking one squeezed the conversation to nothing |
| P2-E8 | **DECIDED 2027-01-02: as it is** | The Games and Images menus, as built | Waiting for the person's look (D-6 in `docs/PANACEA-CONSISTENCY.md`) |
| P2-E9 | **DECIDED 2027-01-02: as it is** | Word files out of a PDF | Not offered: it needs LibreOffice, 560 MB more in the image |
| P2-E10 | **DECIDED 2027-01-02: as it is** | Press colour profiles (CMYK, PDF/X) in the PDF editor | Off: a person has to accept their licence |
| P2-E11 | **DECIDED 2027-01-02: as it is** | An app from the first idea to something running, all in Panacea | Planned in `docs/PANACEA-NEXT.md`, not started, and not part of this polish unless the person wants it |

---

## What not to undo

Phase 1 settled these with the person; the spec's lines at the foot of `docs/PANACEA-SPEC.md` have their words.

- The conversation stands along the left on a computer. Maximise fills everything beside it, to the top.
- On a phone a tool has all the room; no canvas grid shows behind or around it. No Autora tab while the message box is there.
- Documents are dark in the dark theme, on screen only.
- Nothing appears on the canvas by itself; settings are in the right-click menu; saving is silent; Close asks.
- The ten quick icons keep their places on every screen.

## How to test

- `npm run check` for a change; `npm test` for everything (`-- -j 4`, or `-- --shard 1/4` for a slice). UI tests need `npm run build` first.
- To look at the app, start it as the tests do (`tests/e2e-harness.ts`: a scripted model, its own data folder). **Do not start a bare server on
  a machine where a vendor's program (`claude`, `gemini`) is signed in**: Autora finds it and a message typed there spends the person's account.
- Frames of the editors on an emulated phone must be looked at with `deviceScaleFactor: 1`.
- The agent's briefing has a budget (`tests/toolbudget.test.ts`, 39,500 characters) and is about 120 characters under it. A longer line in the
  canvas overview needs another one shortened.
- File and function sizes only go down (`tests/sizes.test.ts`). `App.tsx`, `derive.ts`, `officedesk.ts` and `ConversationFlow` are at or near
  their ceilings.
