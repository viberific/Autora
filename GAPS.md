# Autora: Panacea gaps still open

A hand-off for a fresh Claude chat. Read this first, then `docs/PANACEA-SPEC.md` (what the app should do) and
`docs/PANACEA-ASSESSMENT.md` (the full gap list, one row per gap, with file and line references).

## Where things stand (2026-12-12)

- **Version:** main is 0.9.470. PR 226 (branch `claude/panacea-easy-gaps`) is 0.9.471. Once it is merged, main is 0.9.471.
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

## The 20 open gaps

The ID is the row in `docs/PANACEA-ASSESSMENT.md`; the spec rule it serves is in brackets.

### Need Brian first

**MD-1 Each app's menu written down (S-K5).** Draft menus for Music, Video, Games, 3D, Images, Apps and Web are in
`docs/MEDIA-MENUS.md`, built from each rail's tool groups, with three open questions at the top. Brian checks them one app at a
time (decision 14). Start by asking him about one app's draft, then build that app (the matching MD row below).

**CV-16, the rest: several documents open at once (S-C7).** Decision 5 says one window per file, Documents first. Insert or
Replace is done (`server/docinsert.ts`). Still open: the Office desk keeps one window per kind (`engine:<mode>`), so a second
`.docx` replaces the first. Approach: key the desk's windows by file (server Office desk state plus `OfficeWindow.tsx` and the
board's hosted work list in `src/components/panacea/Board.tsx`), keep one editor frame per open file, and give each its own
dock entry. Test: open two documents, type in each, check both save to their own files and both show in the dock.

### Media and builder apps as pieces (after their menu is checked)

Each one means: no title bar or rail of its own, its commands in the shared piece menu (the Documents menu is the model,
decision 8), a right-click and a long press that open that menu, and the app's own panels as slim widgets (decision 6).

- **MD-2 Music (S-W1, S-X3, S-X8, S-M1, S-M9):** rail, bar and transport row today; a right-click in the piano roll deletes a
  note with no menu (`PianoRoll.tsx:283-287`). Medium to hard.
- **MD-3 Apps and Web:** `app-bar` and the Use/Select/Region row (`AppPreview.tsx:640-728`); the browser toolbar and tabs
  (`ScreencastCell.tsx:654-857`); right-click goes to the page. Medium.
- **MD-4 Video:** OpenCut's header, rail and its own clip menus (`timeline-element.tsx:377-470`). Drive it from inside the
  frame, the way Pages is (`office/shim/rail.js`). Hard.
- **MD-5 Games:** GameRail and GDevelop's own menus. Hard.
- **MD-6 3D:** TopBar, LeftPane and Rail. Every change also goes into `docs/autora-3d-tool-rail.patch`. Hard.
- **MD-7 Images:** the egui rail and All tools are Rust (`autora.rs:247-307`); needs a Rust build to change and check. Hard.
- **MD-8 A long press opens the menu (S-X7):** Video's hold only selects (`opencut-editor/src/autora/hold.ts`); 3D's adds to
  the selection. Comes with MD-4 and MD-6.
- **PC-1 No title bar for any kind (S-W1, S-X8):** done for Documents, PDF, Sheets and Slides; the rest come with MD-2 to MD-7.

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
- **DO-7 On a phone, no window bar for Office (S-D3, S-F1):** the phone keeps the `pdf-bar` row (`OfficeWindow.tsx:517-550`),
  folded to one row. Move its buttons into the piece menu on a phone. Medium. Needs a real phone check.
- **PD-7 On a phone, no bar, top bar, sheet or grid for PDF (S-X3, S-F2):** the phone PDF keeps them (`rail.tsx:700-712`)
  beside the long-press menu. Medium. Needs a real phone check.
- **DO-6 Nothing lost from the editor's File tab (S-P7):** the ribbon's File tab is hidden (`rail.js:51`) and not scanned. Open
  the Pages editor in a browser, look at what File held (Print, other exports), and add anything missing to the menu. Easy
  once the editor runs in a browser.
- **SL-2 Name Duplicate slide, Delete slide, Insert picture/shape/table/chart in the Slides menu (S-K3):** they are only in All
  commands today (`rail.js:242-246, 329-345`). Needs the slide editor's own button names, read in a browser. Medium.

### Last

- **CV-9 Remove the composer's wrench and capability sheet (S-C3b):** its Canvas tile is still the only way to open the canvas in
  a chat before any work is on it (`App.tsx:2876-2889`, `ToolsSheet.tsx`). Make the canvas present from a chat's start (S-C1),
  then remove the wrench. Easy after that.

## Suggested order

DO-6 and SL-2 (quick, need a browser), then CV-16's rest, then DO-7 and PD-7 with a real phone, then one media app at a time
(MD-1 with Brian, then MD-2 to MD-8), then links (LK-1 to LK-5), then MN-3, then CV-9.

## What to try first after PR 226

1. A document, a workbook and a deck on a desktop: no title bar; right-click the handle for Rename, Save, Close.
2. Drop a second `.docx` on the open document: Insert or Replace.
3. Five or more pieces: the dock folds them into the Pieces list; each jumps to its piece.
4. Box-select several pieces: they move together and share one menu.
5. On a phone: press and hold a photo, a table and a board; the menu opens at the press.
