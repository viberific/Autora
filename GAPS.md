# Autora: Panacea gaps still open

A hand-off for a fresh Claude chat. Read this first, then `docs/PANACEA-SPEC.md` (what the app should do) and
`docs/PANACEA-ASSESSMENT.md` (the full gap list, one row per gap, with file and line references).

**2026-12-21:** the consistency pass (`docs/PANACEA-CONSISTENCY.md`) is built: one header (name, Open a file…, Save, ×) on
every piece, one File order, the Documents menu shape everywhere, You write in every media app, Explainers windowless, Load
canvas… folded into Open a file…, Control… under New. What it leaves open is listed at the end of that report; MD-1, MD-5,
MD-6 and MD-7 below are done.

## Where things stood (2026-12-18, checked against main at 0.9.504; PR 240 at 0.9.505)

Work done since the fourth chat, outside these chats, closed some rows: **MD-6** (3D is a piece, 0.9.489), **MD-8** (a
held finger opens 3D's menu, 0.9.489) and **PC-1** for 3D. **LK-1** for whole pieces changed shape: every piece with
somewhere to send its work has a white dot at the middle of each side (the person, 2026-12-14, S-L1), on a desktop and a
phone. Still open:

- **MD-1** for Games and Images: their drafts in `docs/MEDIA-MENUS.md` wait for Brian's check (answer 14).
- **MD-5** Games: done 0.9.505 (a piece, its tools in its menu). **MD-7** Images: done 0.9.505 (a piece, every tool and command in its right-click menu, PC-1 and PC-10 with it).
- **LK-1 / LK-2** for a selection: done 0.9.505 for a sheet's picked cells (Link B2:D9 to… in its File menu starts link mode
  with that part). Still open: a selection's own drag dot inside the Sheets frame, and parts of other pieces.
- **LK-3** more live pairs: done 0.9.505. A photo into Documents, Presentations or the PDF (a page of its own at the end), a
  document's first paragraphs onto a slide, and any piece onto a plain board as a live card. Canvas picture pieces into those
  apps stay planned: their edits are made in the browser, not on the server.
- **LK-5** parts: done 0.9.505 for a sheet's cells (the workbook keeps a name for the range, so the part follows rows put in
  above it; deleted cells keep the last table; one chip per part on the line). Still open: tinting the part's cells in the
  source (S-L4).
- **MN-3** Sheets: done 0.9.505 (Font, Font size, Text colour and Cell colour inside its menu).

## Where things stand (2026-12-14, fourth chat)

- **0.9.478:** the links work has started, in order: one table of what accepts what (`src/lib/panacea/accepts.ts`) now holds
  the live pairs, Q13's agreed-but-unbuilt pairs (refused with that reason) and the copies each app's Load opens; joins, the
  board's lighting and drops, and the handbook all read it. A sheet's node joins it into a document. Next: LK-2 (Link to…
  everywhere, a link mode, the phone's way), then LK-1, LK-3, LK-5.
- **0.9.479:** LK-2 for whole pieces: Link to… in every piece's File menu (only while its work can go somewhere), starting a
  link mode with the takers lit, a row of their names (keyboard and phone), a click on a lit window to link, Escape to leave.
- **0.9.480:** LK-3 begun: a sheet into a presentation is live (its table on a slide of its own that follows the sheet); the
  node shows on a phone (LK-1). Next live pairs, in Q13's order: a picture into Documents/Slides/PDF, a document's words into
  Slides, anything onto a board as a live card; then parts (LK-5).

- **0.9.476 (branch `claude/amazing-feynman-ykjxzc`):** MD-3 is done: Apps and Web are pieces (below). What is left is
  either Brian's (MD-1: the Games, 3D and Images menus), needs a build this container cannot make (MD-6's 3D patch, MD-7's
  Rust, MN-3's spreadsheet engine), or is the links work (LK-1 to LK-5), which starts with a link mode on the board.

## Where things stood (2026-12-13, third chat)

- **Version:** PR 227 (0.9.473: CV-9, DO-6, SL-2, MD-2 on a desktop) is merged. The third chat's branch
  `claude/cool-ritchie-okuppm` is 0.9.474: CV-16's rest, DO-7 and PD-7 are done (below).
- **What PR 226 holds:** 112 of the 132 gap-list rows fixed or settled. Among them: Brian's 15 decisions (recorded in the spec
  and the gap list), no title bar on Documents, PDF, Sheets and Slides on a desktop, the dock's Pieces list past four pieces,
  several pieces picked at once moving together with one menu, Insert or Replace when a document is dropped on the open one,
  the slim handle on a phone for photos, tables and boards, Sheets' commands all in its menu groups, a draft menu for each
  media app in `docs/MEDIA-MENUS.md`, and about 3,100 lines of old on-screen-hand code removed.
- **Not tried on a real phone.** Every phone change was checked only in the test browser.
- **Failing screen tests on main that predate this work:** `pages-piece-menu` (`ui-pdfwindow` and `ui-immersive` pass again since 0.9.474),
  `ui-photo`, `ui-video` (phone bar), `ui-rail` (menu width), `ui-panes`, and the docmenu `#` / `/` test, which fails now and
  then. Two more fail now and then in CI: `ui-panacea-apps-phone` (Aspect pan) and `ui-panacea-rest` (framing). A failure in
  any other test is new.
- **Version numbers:** each change bumps `package.json` by one patch (0.9.471, 0.9.472, ...) and adds a sentence to that
  version's line in `blofstedt-autora/umbrel-app.yml`. Check it with
  `python3 .github/scripts/check_release.py --base origin/main --head HEAD` (it should say "Good to merge").
- **One PR per chat:** every change asked for in one chat goes into the same PR. Add to the open one, never open a second.
- **Other house rules:** a change to what the person sees also updates `server/handbook.ts` and `tests/handbook.test.ts`.
  Brian merges PRs unless he says otherwise.
- **Testing locally:** the repo has no `node_modules` in a fresh checkout. Single test files run with
  `node --experimental-strip-types tests/<name>.test.ts` once dependencies are installed; the screen tests (`tests/ui-*.test.ts`)
  need the built app and Chrome, which CI has. CI runs them in three parts; the third takes 25 to 40 minutes.

## The open gaps

The ID is the row in `docs/PANACEA-ASSESSMENT.md`; the spec rule it serves is in brackets.

### Need Brian first

**MD-1 Each app's menu written down (S-K5).** Draft menus for Music, Video, Games, 3D, Images, Apps and Web are in
`docs/MEDIA-MENUS.md`, built from each rail's tool groups, with three open questions at the top. Brian checks them one app at a
time (decision 14). Start by asking him about one app's draft, then build that app (the matching MD row below).

### Media and builder apps as pieces (after their menu is checked)

Each one means: no title bar or rail of its own, its commands in the shared piece menu (the Documents menu is the model,
decision 8), a right-click and a long press that open that menu, and the app's own panels as slim widgets (decision 6).

- **MD-2 Music:** done 0.9.473 on a desktop and 0.9.474 on a phone (no rail or bar, transport strip kept, everything in the
  shared menu; right-click and long press open it; `tests/ui-studio.test.ts`).
- **MD-3 Apps and Web:** done 0.9.476 on a desktop and a phone: no title bar, bar, tab strip or Use / Select / Region row;
  everything in the shared menu, opened by a right-click on the page (Alt keeps the page's own right-click, the agent's call
  on the open question in `docs/MEDIA-MENUS.md`: Brian to confirm), the handle, the menu key or a held finger.
  `tests/ui-app.test.ts`, `ui-browser-phone`, `ui-browser-mirror`, `ui-control`. Not built: the app's Download the project
  (no route for it yet).
- **MD-4 Video:** done 0.9.474 on a desktop and a phone: the preview and timeline one piece (Brian), no header, rail or bar,
  everything in the shared menu (listed by the frame, `opencut-editor/src/autora/piece.tsx`, drawn by `OpenCutWindow.tsx`);
  a right-click on a clip picks it; `tests/ui-video.test.ts`, `ui-video-all`.
- **MD-5 Games:** done 0.9.505: no bars, every tool in the piece's right-click menu.
- **MD-6 3D:** TopBar, LeftPane and Rail. Every change also goes into `autora-3d/patches/tool-rail.patch`. Hard.
- **MD-7 Images:** done 0.9.505. No window bar and no tool bar: a right-click on the picture opens the piece's menu, which the editor fills with what can run now (`photo/overlay/autora.rs` `piece_frame`, `PhotoWindow.tsx`).
- **MD-8 A long press opens the menu (S-X7):** done for Music and Video; 3D's still adds to the selection. Comes with MD-6.
- **PC-1 No title bar for any kind (S-W1, S-X8):** done for Documents, PDF, Sheets, Slides, Music, Video, Apps, Web, 3D, Games and Images (0.9.505).

Test for each: a screen test like `tests/ui-panacea-board.test.ts`'s "every kind on the board" check (no `.pa-surface-head`,
one handle that shows on hover, every control named, Ctrl+S kept from the browser), plus right-click and long press opening
the menu.

### Links and parts (decision 15: one "what accepts what" table, a reason when a drop is refused, linked parts read-only)

- **LK-1 Every piece has a link node; a selection has its own (S-L1):** today only image surfaces, Photo, 3D and Games
  (`Board.tsx:1355-1374`), none on a phone, no part nodes. Hard.
- **LK-2 Link to… everywhere, with a link mode and a phone way (S-L1a):** dead in Pages and PDF, hidden on a phone
  (`PHONE_LACKS`). Start with whole pieces on a desktop (medium), then parts (hard).
- **LK-3 Links are live by default (S-L2):** the node copies today; only the sheet-to-document join is live
  (`officejoin.ts`). Hard.
- **LK-5 Whole and part shown apart; a part follows its content (S-L4, S-L4a):** there are no parts yet. Hard.

Approach: write the "what accepts what" table first (a small module both the board and the server read), refuse a drop with
its reason, then nodes, then live updates, then parts. Test with drops between a table, a document and a photo.

### Office and PDF details

- **MN-3 Values inside the menu (S-M3):** done 0.9.474 for Pages (and Slides where its ribbon has the same controls) and
  for the PDF's marking tools (below). Still open: Sheets (Univer's own font, size and colour controls; build it where the
  spreadsheet engine is installed). The PDF's tool trays are gone (Brian's call: consistent with Pages).

### Done in the third chat (0.9.474)

- **CV-16's rest:** several documents open at once. A document past the first has a desk of its own (`<session>-docx~N`,
  slot 2 to 6, `server/officedesk.ts`); every route takes `&slot=`; `OfficeHooks.at(kind, file)` finds the window holding a
  named file, so `office_edit` on a file's name changes only that window. A drop on the open document asks Insert, Open beside
  or Replace; New and a document Autora makes open beside. The board's ids are `engine:pages~N` (`PieceKey`), each with its
  own handle, menu, dock entry and close. Sheets and Slides keep one window each; the join stays on the first document (LK-3).
  `tests/officedesk.test.ts`, `tests/panacea-windows.test.ts`, `tests/ui-office-beside.test.ts`.
- **DO-7:** a phone's document, sheet, deck and song have no window bar (`PHONE_WINDOWLESS` in `Board.tsx`). A tap on a page
  opens the editor; a press and hold points, then opens the menu in the editor; Page view (File, phone only), Rename and Close
  are in the menu. `tests/ui-office-phone.test.ts`, `ui-office-docshell`, `ui-office-docs-fixes`, `ui-immersive`, `ui-studio`.
- **PD-7:** a phone's PDF is a piece: no bar, top bar or grid, every tool in the menu a press and hold opens, and
  (since MN-3) no tool panel: a tool's values are in the menu. `tests/ui-pdfwindow.test.ts` and `ui-immersive` (both failed on main before and pass now).
- **MN-3 (Pages, PDF):** in a document's menu, Font is a list, Font size a stepper, Text colour and Highlight swatches and
  Line spacing a choice, each changing the picked words at once with the menu left open (`valueControl` in `rail.js`, through
  the editor's own controls kept out of sight). In a PDF's menu each marking tool has its colours, any colour and a thickness
  under its entry (`tool-values.ts`). `tests/ui-office-menu-values.test.ts`, `tests/ui-pdfwindow.test.ts`.
- **Still not tried on a real phone.**

### Done in the second chat (0.9.472)

- **DO-6:** read in GenOffice's source rather than a browser. Pages' File tab held only Open, Save and Save as, all in the
  menu already. Slides' also held Print… and Export as images…, which are now in its File group. Sheets has no File tab.
- **SL-2:** Slide has Duplicate slide and Delete slide, and Insert names Picture, Shape, Table and Chart.
  `tests/ui-slides-menu.test.ts` presses Duplicate, Delete and Print in the real editor.
- **CV-9:** every chat's canvas opens with the chat; the wrench and `ToolsSheet.tsx` are gone. An empty canvas adds no turn
  note and loads no tools. On a phone the canvas menu's New list opened off the screen; it opens over the menu now.

## Suggested order

Try DO-7, PD-7 and MD-3 on a real phone, then one media app at a time (MD-1 with Brian: Music's
transport stays on the piece as a small strip, his answer in the second chat; the rest of Music's draft is still to be agreed), then links (LK-1 to LK-5), then MN-3.

## What to try first after PR 226

1. A document, a workbook and a deck on a desktop: no title bar; right-click the handle for Rename, Save, Close.
2. Drop a second `.docx` on the open document: Insert or Replace.
3. Five or more pieces: the dock folds them into the Pieces list; each jumps to its piece.
4. Box-select several pieces: they move together and share one menu.
5. On a phone: press and hold a photo, a table and a board; the menu opens at the press.

## What to try after 0.9.472

1. Open a new chat: the canvas is there at once, and the chat box has no wrench. Right-click the canvas, New, to start work.
2. On a phone, press and hold the empty canvas, then New: the list opens over the menu, all of it on the screen.
3. A deck: right-click a slide, All commands, Slide: Duplicate slide and Delete slide; Insert: Picture, Shape, Table, Chart;
   File: Print… and Export as images….
