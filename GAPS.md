# Autora: Panacea gaps still open

A hand-off for a fresh Claude chat. Read this first, then `docs/PANACEA-SPEC.md` (what the app should do) and
`docs/PANACEA-ASSESSMENT.md` (the full gap list, one row per gap, with file and line references).

## Where things stand (2026-12-12, second chat)

- **Version:** PR 226 (0.9.471) is merged. The second chat's branch `claude/epic-goodall-kqmx6q` is 0.9.472: CV-9, DO-6 and
  SL-2 are done (below), and CV-16 and DO-7 were looked into and planned, not built.
- **What PR 226 holds:** 112 of the 132 gap-list rows fixed or settled. Among them: Brian's 15 decisions (recorded in the spec
  and the gap list), no title bar on Documents, PDF, Sheets and Slides on a desktop, the dock's Pieces list past four pieces,
  several pieces picked at once moving together with one menu, Insert or Replace when a document is dropped on the open one,
  the slim handle on a phone for photos, tables and boards, Sheets' commands all in its menu groups, a draft menu for each
  media app in `docs/MEDIA-MENUS.md`, and about 3,100 lines of old on-screen-hand code removed.
- **Not tried on a real phone.** Every phone change was checked only in the test browser.
- **Failing screen tests on main that predate this work:** `pages-piece-menu`, `ui-pdfwindow` (phone), `ui-immersive`,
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

## The 16 open gaps

The ID is the row in `docs/PANACEA-ASSESSMENT.md`; the spec rule it serves is in brackets.

### Need Brian first

**MD-1 Each app's menu written down (S-K5).** Draft menus for Music, Video, Games, 3D, Images, Apps and Web are in
`docs/MEDIA-MENUS.md`, built from each rail's tool groups, with three open questions at the top. Brian checks them one app at a
time (decision 14). Start by asking him about one app's draft, then build that app (the matching MD row below).

**CV-16, the rest: several documents open at once (S-C7).** Decision 5 says one window per file, Documents first. Insert or
Replace is done (`server/docinsert.ts`). Still open: the Office desk keeps one window per kind, so a second `.docx` replaces
the first. Looked into in the second chat: it is not just a key. What is built on "one per kind":

- `server/officedesk.ts`: `DeskKey` is `session-kind`, typed so nothing reaches another app's document; the files on disk
  are named by it; every route takes `?kind=`; `officehost.ts` runs one engine per key.
- The agent's side: `OfficeHooks.at(kind)` and `current()` are how `office_edit`, `office_look` and the rest find "the
  document in the window", and `open()` puts a file in "the window for its kind".
- The client: windows are the finite `WorkspaceMode` set (`engine:pages`), in `App.tsx` (`OFFICE_PANES`), `Board.tsx`
  (`WINDOWLESS`, the dock, closing), `lib/panacea/windows.ts` and `joins.ts` (`engine:sheets` -> `engine:pages`).

Plan, Documents only first: (1) a second desk key form `session-docx~N` (N >= 2; `kindOfKey`/`sessionOf` read it, files
`session-docx~2.docx`), `desksOf` listing them; (2) `officeState` returns each with its `slot`, and every route takes
`&slot=`; (3) `OfficeHooks.open()` puts a file whose name, source or artifact matches an open desk there, and otherwise
the person's choice from the drop (Insert, Replace, or a new "Open beside" that takes the next slot); `at(kind, file?)`
finds the desk holding a named file, and `current()` the newest; (4) the client: board ids `engine:pages~N`, a
`slot` prop on `OfficeWindow` passed into every `api()` call, `OFFICE_PANES` one entry per open desk, one dock entry each;
(5) the join stays on slot 1 until links are reworked (LK-3). Test: drop two `.docx`, choose "Open beside", type in each,
both save to their own files, both are in the dock, and `office_edit` on each file's name changes only that window.

### Media and builder apps as pieces (after their menu is checked)

Each one means: no title bar or rail of its own, its commands in the shared piece menu (the Documents menu is the model,
decision 8), a right-click and a long press that open that menu, and the app's own panels as slim widgets (decision 6).

- **MD-2 Music:** done 0.9.473 on a desktop (no rail or bar, transport strip kept, everything in the shared menu; right-click
  and long press open it; `tests/ui-studio.test.ts`). A phone keeps its bar until DO-7.
- **MD-3 Apps and Web:** `app-bar` and the Use/Select/Region row (`AppPreview.tsx:640-728`); the browser toolbar and tabs
  (`ScreencastCell.tsx:654-857`); right-click goes to the page. Medium.
- **MD-4 Video:** OpenCut's header, rail and its own clip menus (`timeline-element.tsx:377-470`). Drive it from inside the
  frame, the way Pages is (`office/shim/rail.js`). Hard.
- **MD-5 Games:** GameRail and GDevelop's own menus. Hard.
- **MD-6 3D:** TopBar, LeftPane and Rail. Every change also goes into `docs/autora-3d-tool-rail.patch`. Hard.
- **MD-7 Images:** the egui rail and All tools are Rust (`autora.rs:247-307`); needs a Rust build to change and check. Hard.
- **MD-8 A long press opens the menu (S-X7):** Video's hold only selects (`opencut-editor/src/autora/hold.ts`); 3D's adds to
  the selection. Comes with MD-4 and MD-6.
- **PC-1 No title bar for any kind (S-W1, S-X8):** done for Documents, PDF, Sheets, Slides and Music; the rest come with MD-2 to MD-7.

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

- **MN-3 Values inside the menu (S-M3):** font, size, colour, spacing and tool settings should be controls in the menu. Pages and
  Sheets close the menu and open the engine's own drop-down (`office/shim/rail.js:452-480, 2169`); PDF tool settings are
  floating trays (`rail.tsx:286-445, 693`). Hard.
- **DO-7 On a phone, no window bar for Office (S-D3, S-F1):** the phone keeps the `pdf-bar` row (`OfficeWindow.tsx:515-570`),
  folded to one row. Looked into in the second chat: the phone shows pictures of the pages (`OfficePages`), not the editor,
  and the piece menu lives in the editor's frame, so there is nowhere to move the buttons until the editor is open; the bar
  also holds Rename (`PHONE_LACKS` in `rail.js` leaves Rename and Close off the phone's menu for that reason). Needs: Office
  windowless on a phone too (`isWindowless` in `Board.tsx` is desktop-only), the phone's handle shown when the window is
  picked (S-F1), the handle's menu opening the editor first and then its menu, Rename and Close back in the phone's menu,
  and Page view as a menu entry. Medium to hard. Needs a real phone check.
- **PD-7 On a phone, no bar, top bar, sheet or grid for PDF (S-X3, S-F2):** the phone PDF keeps them (`rail.tsx:700-712`)
  beside the long-press menu. Medium. Needs a real phone check.
### Done in the second chat (0.9.472)

- **DO-6:** read in GenOffice's source rather than a browser. Pages' File tab held only Open, Save and Save as, all in the
  menu already. Slides' also held Print… and Export as images…, which are now in its File group. Sheets has no File tab.
- **SL-2:** Slide has Duplicate slide and Delete slide, and Insert names Picture, Shape, Table and Chart.
  `tests/ui-slides-menu.test.ts` presses Duplicate, Delete and Print in the real editor.
- **CV-9:** every chat's canvas opens with the chat; the wrench and `ToolsSheet.tsx` are gone. An empty canvas adds no turn
  note and loads no tools. On a phone the canvas menu's New list opened off the screen; it opens over the menu now.

## Suggested order

CV-16's rest (plan above), then DO-7 and PD-7 with a real phone, then one media app at a time (MD-1 with Brian: Music's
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
