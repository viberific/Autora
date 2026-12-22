# Panacea: where it stands against the spec

A full check of Panacea against `docs/PANACEA-SPEC.md` (the binding spec), rule by rule, written 2026-12-12 against main at
`c9c31a4` (0.9.445). It lists every gap found, what the spec says, what the app does now and where, and a rough size. The
fixes are then made one at a time, easiest first, in the same pull request as this file; each fixed row is marked
**fixed** with the version that fixed it.

It replaces nothing: `docs/archive/PANACEA-GAPS.md` (2026-11-02) is older and mostly about the panels and engines; where the two
differ, this one was read from the code more recently.

## How it was checked

- Every rule in the spec, read against the code itself (not its comments or other docs, several of which are stale; see
  [Handbook and docs](#handbook-and-docs)). Each finding below names the file and line it was read from.
- Every kind of piece separately: Documents (Pages), PDF, Sheets, Slides, the native pieces (photo, table, board,
  flowchart) and the media and builder kinds (Images editor, Video, Music, 3D, Games, Apps, Web).
- What could not be read: the engines' own sources are fetched at build time and are not in a checkout (GenOffice for
  Pages, Sheets and Slides; Spectra's renderer; OpenCut; GDevelop; PhotoCraft). Anything that depends on what those
  engines do by themselves (their own shortcuts, their own right-click menus, what a ribbon scan brings in) is marked
  **unclear** and needs a check in a real browser.
- Nothing here was tried on a real phone.

Sizes: **easy** is an hour or two in one area; **medium** is about a day across a few files; **hard** is several days or
needs design or server work first. **Decision** marks a gap that needs Brian's word before it can be built.

## Summary

| Area | Gaps | Easy | Medium | Hard | Needs a decision |
|---|---|---|---|---|---|
| Canvas and what appears on its own | 22 | 10 | 7 | 5 | 5 |
| Every piece: handle, File, close, keys, keyboard | 18 | 8 | 9 | 1 | 0 |
| The right-click menu, all kinds | 11 | 7 | 2 | 2 | 1 |
| Documents (Pages) | 7 | 4 | 3 | 0 | 0 |
| PDF | 7 | 4 | 3 | 0 | 0 |
| Sheets | 10 | 5 | 4 | 1 | 3 |
| Slides | 7 | 1 | 5 | 1 | 2 |
| Native pieces (photo, table, board, flowchart) | 11 | 6 | 5 | 0 | 2 |
| Media and builders (Images, Video, Music, 3D, Games, Apps, Web) | 10 | 2 | 3 | 5 | 1 |
| Links between pieces | 15 | 4 | 7 | 4 | 1 |
| The agent | 5 | 1 | 3 | 1 | 1 |
| Handbook and docs | 6 | 6 | 0 | 0 | 0 |
| **Total** | **129** | **58** | **51** | **20** | **16** |

**Where it stands at 0.9.471 (2026-12-12):** 112 of the 132 rows are fixed or settled. Twenty are open, each with why in its
row: the media and builder kinds as pieces (MD-1 to MD-8, and PC-1 for them), which wait on Brian checking each app's drafted
menu one at a time (answer 14); links and parts (LK-1, LK-2, LK-3, LK-5); values inside the menu (MN-3); the phone pass for
Office and PDF bars (DO-7, PD-7); two checks that need the editor in a browser (DO-6, SL-2); several documents open at once
(CV-16's rest); and the wrench, which goes once the canvas is there from a chat's start (CV-9).

The shape of it:

- **Only Documents and PDF, on a desktop, are pieces.** One constant decides it: `WINDOWLESS = new Set(["pages", "pdf"])`
  (`src/components/panacea/Board.tsx:88`), and `isWindowless` is false on every phone (`:145`). Every other kind still has a
  title bar on the board (`Board.tsx:1588-1601`) and its own bar (`.pdf-bar`, `.app-bar`).
- **The polish done to the Documents menu has not reached anything else.** The Pages piece menu (Ask/launcher, two rows of
  five icons, All commands, File with Undo/Redo, Shift+F10, long-press on a phone, pinch) is all behind
  `const PIECE = app === "docs"` (`office/shim/rail.js:1888`). Sheets keeps an older menu; Slides has none; the PDF has a
  look-alike copy (`spectra-editor/src/autora/piece.tsx`); the native pieces have a fourth (`BoardMenu.tsx`).
- **Links (section 3b) are not built.** The node makes a one-time copy and leaves a line; the one live connection is a
  Sheets-into-Pages "join" made by holding one window over another.
- **Some of the clutter is still there**: the project strip, the canvas's own undo, the capability chooser, double-click
  on the grid opening a panel picker, and panels fading.

## Spec drift: rules the code has moved past on Brian's word

These are not code gaps. The code follows a later decision of Brian's. **Settled 2026-12-12:** Brian said to update the spec
to match, and it now does (S-M2, S-M2a, S-M2b, S-M6, S-M9; S-C3 follows S-M10 and S-C3a follows S-D4).

1. **S-M2, S-M2a: the icon row.** Decided 2026-12-10: two fixed rows of five (ten icons), filled by pins, then defaults,
   then what is used most; not "up to 6 contextual icons" (`rail.js:1979` `PIN_SLOTS = 10`; `piece-menu.ts`). The "your
   selection", "Autora's guess" and "just used" sources of S-M2a are not built, and S-M2b's dot reasons and S-M6's "what is
   used most rises" follow the same change.
2. **S-M2: groups nest under All commands.** The menu's root is the icons, then All commands and Autora (docmenu.md §5,
   Brian's ask; `pieceRootGroups`, `rail.js:2066`; `piece.tsx:218`). S-M2 still puts the groups at the root.
3. **S-M9: the Ask field is a launcher.** Enter runs the best-matching command, and goes to the chat only when nothing
   matches or from the Ask row (`rail.js:2338-2345`, `piece.tsx:337`; archive/office-menu-launcher.md). S-M9 says Enter sends to the
   chat.

Two places where the spec disagrees with itself, also for Brian:

4. **S-C3 vs S-M10**: the canvas menu's View lists zoom; S-M10 says zoom is never a menu entry.
5. **S-C3a vs S-D4**: New › Write lists PDF; S-D4 says there is no separate PDF in New. The code follows S-D4.

---

## Canvas and what appears on its own

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| CV-1 | S-C1 | The dock is always visible | Not drawn on an empty canvas (`Board.tsx:1748-1749`, returns null with no pieces) | easy, **fixed 0.9.471:** the dock is there on a blank canvas too (Zoom out, Show all work, Follow); its jump buttons come with the pieces |
| CV-2 | S-C1, S-C1a | Follow lives in the dock | Follow is a pill in the app header, hidden until the agent has worked (`App.tsx:2329-2341`) | easy, **fixed 0.9.471:** on a desktop Follow is in the dock, always there; a phone keeps it in the header for now (its dock folds, S-C1a), and a pinned window keeps its own |
| CV-3 | S-C1a | Up to four pieces one icon each; more fold into a searchable **Pieces** list grouped by kind, with an unsaved dot | One button per piece with no limit, no list, no grouping, no unsaved dot (`Board.tsx:1757-1762`); an extra Tidy button (`:1765`) | medium, **fixed 0.9.471:** up to four pieces each have a button; more fold into one Pieces button with a count, which opens a list grouped by kind with a Find field, and a dot marks work not saved (`DockPieces.tsx`). Tidy stays beside them |
| CV-4 | S-C1, S-X11, S-S3 | No canvas undo; undo is each piece's | The canvas history is still there (`useCanvas.ts:38-41, 209-226`); Undo/Redo in the canvas menu (`Board.tsx:1709-1710`); Ctrl+Z/Y on the board run it (`PanaceaWindow.tsx:716-717`). Tied to conflict handling (`useCanvas.ts:84-92`) | hard, decision (what native pieces undo instead); **fixed 0.9.471 (answer 3):** the canvas history is gone (`useCanvas.ts`); each photo, table and board keeps its own steps, yours and the agent's, with Undo and Redo in its menu's File group and on Ctrl+Z while it is the piece in focus. A piece removed in this sitting comes back from the board menu's Removed group. The conflict notice now points to the piece's own Undo |
| CV-5 | S-C3 | Canvas menu: New, Open file…, Paste, View | No Paste entry (Ctrl+V works, `Board.tsx:1006-1020`); extra Put away, Undo/Redo, Add piece… (`:1690-1719`); View only once there is work | medium, **fixed 0.9.471:** Paste is in the canvas's menu (under Open file…), doing what Ctrl+V does there. Put away and Undo/Redo stay, shown only when there is something to take back (S-X11), and View only once there is work, as the CLAUDE.md rule on controls says |
| CV-6 | S-C3 | Double-click on the empty canvas is not a second menu | Double-click opens the panel picker (`Board.tsx:925-930`), and so does `/` (`PanaceaWindow.tsx:719`) | easy (tests and handbook change with it), **fixed 0.9.471:** a double-click on the empty canvas does nothing of its own; the picker is the menu's Add piece… or `/` (tests and handbook changed with it) |
| CV-7 | S-C3, S-X7 | Long-press on the empty canvas opens the canvas menu on a phone | A hold only picks panels; the menu is behind a "⋯" (`Board.tsx:880-894`) | medium, **fixed 0.9.471:** on a phone a finger held on the empty canvas opens the canvas menu at the press; held on panels it still picks them |
| CV-8 | S-C3a | New is four groups (Write, Media, Build, Think & data), the same list everywhere | One flat list: Document, Spreadsheet, Slides, Board, Flowchart, Project (`Board.tsx:1695-1705`). No way to start Images, Video, Music, 3D, Games, Apps, Table or Web by hand from it; `panacea_open` uses a different list | medium to hard (blank pieces need server work), **fixed 0.9.471:** the canvas's New is four short groups with headings, Write (Document, Spreadsheet, Slides), Media (Image, Video, Music), Build (3D model, Game, App…) and Think & data (Board, Flowchart, Table…, Web page…), from one list (`lib/panacea/newWork.ts`) the handbook teaches the agent. The apps open on blank work with no turn; App…, Table… and Web page… start the sentence to Autora in the chat box, since they have nothing to show until something is put in them. An app this server lacks or has switched off is left out |
| CV-9 | S-C3b | No capability chooser; no composer wrench | The wrench and "Panacea · Capabilities" sheet remain (`App.tsx:2876-2889`, `ToolsSheet.tsx`). Removing it before CV-8 would lose the only way to start most kinds (S-P7) | easy, after CV-8; **not done:** still waits on CV-8. **Still open after CV-8:** the wrench's Canvas tile is the person's only way to open the canvas in a chat before any work is on it, so the wrench can go once the canvas is there from a chat's start (S-C1) **Fixed 0.9.472:** every chat's canvas is opened with the chat (once, no turn: `App.tsx`), the wrench and `ToolsSheet.tsx` are gone, and New in the canvas menu is the way to start blank work by hand. An empty canvas adds no turn note and does not load the panacea tool family (`panaceaTurnNote`, `server.ts`), so it costs nothing per turn. Found on the way: on a 390px screen the canvas menu's New list opened off the left edge; it opens over the menu when there is no room beside it (`BoardMenu.tsx`, `ui-workspace`). |
| CV-10 | S-C3c | Save canvas and Load canvas in the canvas menu, not on screen | Save and Load are in a header bar (`PanaceaWindow.tsx:790-800`); Open file… loads a `.panacea.json` but there is no Save canvas entry | easy, **fixed 0.9.471:** Save canvas (Ctrl+S) and Load canvas… are in the canvas's right-click menu and in a piece's File group; the header keeps only the canvas name and Saving…/Not saved |
| CV-11 | S-C4 | Follow yields while the person works, then carries on; a pulse on the dock entry when it does not move; glides | The first press or wheel on the board turns Follow off for good (`Board.tsx:694, 797, 1582-1584, 1624` → `App.tsx:1747-1750`); no pulse; jumps do not glide (`Board.tsx:582`); two paths still move the person's view (`:612-624`, `:657-676`) | medium; **partly fixed 0.9.471:** a press or wheel in the window Follow shows makes it wait 8 seconds (each new one longer) and then carry on, with Follow still on and its dock button pulsing; picking another window or the switch still turns it off (`lib/follow.ts`). Not done: the camera's jumps still do not glide. **0.9.471:** Follow's moves to the agent's work now glide (the board's own transition); a jump the person asks for is still made at once. Its framing when work first arrives does not glide yet |
| CV-12 | S-C5 | Pieces never overlap; a drag onto another springs back | Placement avoids overlap for surfaces and panels (`canvas.ts:254-262, 360-373`), but app windows open on a fixed grid (`Board.tsx:284-301`), Pages is enlarged over its neighbours (`:1196-1210`), and no drag is refused (`:917-968, 1053-1067, 1453-1513`). The Sheets-into-Pages join relies on overlapping (see LK-14) | medium to hard, decision; **fixed 0.9.471 (Brian's answer 4):** a new app window takes the next place on its grid that is clear of every window, piece and panel, as surfaces and panels already did. A drag onto another piece stays where it is let go, since joins work by dropping one piece on another, and Maximise stays the person's own choice |
| CV-13 | S-C5a | Several pieces selected at once, with a menu: Copy, Cut, Close, Tidy, Align | Shift+drag and Shift+click pick panels only (`Board.tsx:700-716, 938-943`); a Group / Put away toolbar (`PanaceaWindow.tsx:841-846`) | hard, **fixed 0.9.471:** Shift+drag on the empty grid picks the pieces of work in the box as well as the panels, and Shift+click adds or takes out one piece. Picked pieces move together, and a right-click on one opens one menu for all of them: Duplicate each, Line up (left edges, top edges, in a row) and Remove, asked once for all. Escape lets go. Copy and Cut of several pieces wait on copying a piece to the clipboard, which no piece has yet |
| CV-14 | S-C7 | A dropped file makes its piece where it is let go | Native pieces land at the drop point; app windows go to their own place (`PanaceaWindow.tsx:518-523`) | easy (**fixed** in 0.9.449) |
| CV-15 | S-C7 | Every dropped file is handled or refused with a reason | Only the first four files are taken; the rest are dropped without a word (`PanaceaWindow.tsx:501`) | easy (**fixed** in 0.9.449) |
| CV-16 | S-C7 | Dropped on a piece: Link, Insert or Replace where it accepts it; several documents can be open | A second `.docx` asks to replace the open document (one window per kind, id `engine:<mode>`); no Link/Insert | hard, decision (one window per kind); **partly fixed 0.9.471 (answer 5):** a document dropped on the open Documents piece asks Insert or Replace; Insert puts it in at the end, with its words and run formatting (`server/docinsert.ts`). Still open: one window per file (several documents open at once), which needs the Office desk keyed by file rather than by kind across the server, the window and the tools **Looked at again 0.9.472, not done:** one window per file is a larger change than a desk key: `DeskKey` is `session-kind` by design and typed so no call reaches another app's document; `OfficeHooks.at(kind)`/`current()` are how office_* tools find "the document in the window"; the sheet-to-document join names `engine:pages`; and the client's windows are the finite `WorkspaceMode` set (`engine:<mode>`). The plan is in GAPS.md. **Fixed 0.9.474:** one window per file for Documents. A Pages document past the first has a desk of its own (`server/officedesk.ts`, slot 2 and up, keyed `<session>-docx~N`, `MAX_SLOTS` 6); every route takes `&slot=`; `OfficeHooks.at(kind, file)` finds the window holding a named file and `open({beside})` gives a document no window holds a free one; the board names a second piece `engine:pages~2` (`PieceKey` in `src/lib/workspace.ts`), with its own handle, menu, dock entry and close; a drop asks Insert, Open beside or Replace. Sheets and Slides keep one window each, and the sheet-to-document join stays on the first document until links are reworked (LK-3). Tests: `tests/officedesk.test.ts`, `tests/panacea-windows.test.ts`, `tests/ui-office-beside.test.ts`. |
| CV-17 | S-A3, S-A3a, S-A3b, S-X2 | An asked-for control is a light widget: a name and Close only; it says what it drives | Panels (`PanelCard.tsx`) have a title bar, ⓘ, Pin, You write, ×, a resize edge; × puts away without asking (`PanaceaWindow.tsx:370-373`) | hard, decision (look); **fixed 0.9.471 (answer 6):** a panel is a slim line with its name and Close, then its controls. Why it's here, Pin, who writes its words, Not this and Put away are in its own menu (a right-click on its name, the menu key or Shift+F10 there, or the ⋯ on a picked one); "Autora writes" shows beside the name only when it is so. Put away stays without a question, since it waits in Put away in the board's menu |
| CV-18 | S-A4 | An offer is made in the chat with one Add button | The agent is told to offer in words (`server/panacea.ts:701`); there is no Add card | medium, **fixed 0.9.471:** panacea_place with `offer: true` asks in the chat with one Add button (and Not now); the panel lands only on Add |
| CV-19 | S-A6 | The first-piece hint also shows on a phone, as "Press and hold for tools", once a long-press has been tried | Never shown on a phone (`Board.tsx:215`) | easy, **fixed 0.9.471:** on a phone it reads "Press and hold for tools", once a finger has been held on the canvas on that device. Not seen on a phone |
| CV-20 | S-X5, S-G3, S-P4 | The project strip goes; plans live in the chat's to-do card | `ProjectStrip` stands on the canvas (`PanaceaWindow.tsx:840`); New › Project makes one (`Board.tsx:1704`); the agent writes it with `panacea_project` (`server/panacea.ts:621-695`) | hard, decision (what happens to phases and regions); **fixed 0.9.471 (answer 7):** the strip, New › Project, the picker's Project, `panacea_project`, `project.ts` and the phases and their regions are gone; an older canvas's plan is not read, and the handbook tells the agent to plan in the chat's to-do list. There were no named areas outside projects, so none are left to keep |
| CV-21 | S-X6 | No panel fading | `refocus` still dims old panels and later puts them away (`canvas.ts:382-398`) | easy, **fixed 0.9.461**: it only records the focus |
| CV-22 | S-X1, S-X10 | Starters, ghosts and the native document are gone | Gone in behaviour; dead code remains: ghost state and actions (`PanelCard.tsx:96-104`, `PanaceaWindow.tsx:50-51, 378-385, 642-650`), `suggested`/`suggestTimer` (`server/panacea.ts:92-94, 212`), `document.ts` and the `DOC` kind, the `@doc.*` panels (`library.ts:191-212`) | easy, **partly fixed 0.9.471:** the ghost state (its Add and Not now, its drift timer, its framing) and the server's `suggested`/`suggestTimer` are gone; an offer left on an old canvas is still dropped when it loads. The 14 Documents panels that did nothing are gone (MD-10). **Fixed 0.9.471 (Brian's answer 2):** `document.ts`, `doclog.ts`, the `DOC` panels and actions, the server's document logs and the ProseMirror packages are gone. An old canvas's document is read by `oldDoc.ts`, turned into Markdown and opened in Pages the first time it loads |

Met: S-P1, S-P5, S-C3d, S-A1, S-A2, S-A5, S-X9; S-X1 and S-X10 in behaviour.

## Every piece: handle, File, close, keys, keyboard

Per kind, on a desktop (M met, P partly, N not met, U unclear):

| Kind | W1 no chrome | W2 handle | W3 File in menu | W5 silent save | W6 rest in menu | W8 close asks right | S1 keys |
|---|---|---|---|---|---|---|---|
| Documents (Pages) | M | P | P | M | P | P | P |
| PDF | M | P | M | M | P | P | P/U |
| Sheets | N | N | N | N | N | P | U |
| Slides | N | N | N | N | N | P | U |
| Photo, table (native) | P | P | P | M | P | P | P |
| Board, flowchart (native) | N | P | P | M | P | P | P |
| Images editor, Video, Music, 3D, Games, Apps, Web | N | N | N | N | N | P | P/U/N |
| Any kind on a phone | N | N | per kind | per kind | per kind | P | per kind |

S-W7 (maximise hides the rest, dock usable) is met for every kind.

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| PC-1 | S-W1, S-X8 | No title bar for any kind | Only Pages and PDF on a desktop (`Board.tsx:88, 145`); each other kind is converted with its menu (SH, SL, MD) | hard overall; **Sheets and Slides added 0.9.471** (SH-4, SL-3), so Documents, PDF, Sheets and Slides have no title bar on a desktop; **Music added 0.9.473** (MD-2); **Video added 0.9.474** (MD-4); **Apps and Web added 0.9.476** (MD-3); **3D added 0.9.489** (MD-6); **Games and Images added 0.9.505** (MD-5, MD-7) |
| PC-2 | S-W2 | Far zoomed out, every piece shows its name faintly | Not built (nothing reacts to zoom) | easy, **fixed 0.9.471:** zoomed out to 55% or less, every piece's name shows faintly over it |
| PC-3 | S-W2, S-G8 | The handle shows a working pulse and the agent's one-line status while it edits | The handle can draw it (`PieceHandle.tsx:89`, `pieceBus.ts:39`) but nothing sets `working` | medium (server tool events mapped to a piece); **fixed 0.9.471:** while a tool call runs in a piece, its handle shows the pulse and the line under the thread (`followPane.ts` `runningPanes`, set in `App.tsx`) |
| PC-4 | S-W4 | The outline also moves a bounded piece | The outline has `pointer-events: none` (`styles.css:6646`) | easy (**fixed** in 0.9.455) |
| PC-5 | S-W4 | Double-clicking the name maximises | A single click starts a rename (`PieceHandle.tsx:54`); no double-click | easy (**fixed** in 0.9.455) |
| PC-6 | S-W5 | Only "Saving…" and "Not saved" are said | `SaveButton.tsx:53` says "Saved" and `:66` "Kept in Artifacts as…"; "Saved the project" (`OpenCutWindow.tsx:247`); "Saved as a PDF in Artifacts" (`OfficeWindow.tsx:443`); "Saved X to the project." (`PanaceaWindow.tsx:241`) | easy (**fixed** in 0.9.451) |
| PC-7 | S-W6 | Duplicate in every piece's menu | Nowhere | medium (a server copy per desk); **partly fixed 0.9.471:** a photo, table or board has Duplicate in its File group (a copy beside it). The hosted apps (Pages, Sheets, Slides, PDF, media) still need a server copy per desk (DO-2, PD-2); **more 0.9.471:** Documents, Sheets and Slides have Duplicate in File too (DO-2) |
| PC-8 | S-W8 | Unsaved: Save / Don't save / Cancel; says how many pieces show it; the close shortcut asks too | Always a two-button "Close X?" (`src/lib/sure.ts:20`, `Board.tsx:1387, 1597`); PDF tracks unsaved (`SpectraWindow.tsx:99`) but does not use it; no link count; no close shortcut; widgets close without asking | medium; **fixed 0.9.471:** a piece with work that is not saved asks Save, Don't save or Cancel, and Save closes only once the save went through; the question says how many other pieces show it (`closeWork.ts`, `sure.ts` `sureOr`). No close shortcut: the browser keeps Ctrl+W for itself |
| PC-9 | S-S1, S-S2 | Ctrl+S is the same as the menu's Save | In Pages, Ctrl+S runs the editor's save; the menu's Save also records a version and shows "Saving…" (`OfficeWindow.tsx:184-191, 340-357`) | easy, **fixed 0.9.462**: a real Ctrl+S runs the menu's Save |
| PC-10 | S-S1 | Ctrl+S never opens the browser's Save dialog | 3D has no Ctrl+S handler (`autora-3d/src/App.tsx:852-866`); the Images editor's Ctrl+S offers a download (`tests/ui-photo.test.ts:132-138`) | medium (3D needs the sync patch), **partly fixed 0.9.471:** 3D: Ctrl+S, even in a field, never opens the browser's dialog and presses the window's Save (`autora-3d/patches/save-key.patch`). **Images fixed 0.9.505:** Ctrl+S in the editor is the piece's Save (it keeps the picture in Artifacts); downloads are in File › Download |
| PC-11 | S-S1, S-S3 | Copy and Cut work on a picked piece; Paste puts a copy | Only Paste is listened for (`Board.tsx:1005-1020`) | medium; **fixed 0.9.471:** Ctrl+C and Ctrl+X on the picked photo, table or board keep it, and Ctrl+V or the canvas menu's Paste puts a copy where it is pasted (`PanaceaWindow.tsx`, `rules.ts` `copySurfaceTo`). Pages, Sheets, Slides and PDF use their own editors' copy |
| PC-12 | S-S1 | Copy, Cut and Paste in Music and 3D | Music: no C/X/V for clips or notes (`StudioWindow.tsx:224-245`); 3D: none (`autora-3d/src/App.tsx:854-868`) | medium; **partly fixed 0.9.471:** Music: Ctrl+C and Ctrl+X copy or cut the picked clip, Ctrl+V puts it into the picked track at the playhead (`StudioWindow.tsx`). Not done: notes in the piano roll, and 3D (a separate repo) |
| PC-13 | S-S4 | Every entry with a shortcut shows it | Native menus show none (`SurfaceMenu.tsx`, `BoardMenu.tsx`) | easy (**fixed** in 0.9.456) |
| PC-14 | S-Y1 | Arrows move a piece, Shift+arrows size it; the menu key opens the canvas menu | Neither (no arrow handling in `Board.tsx`; the only Shift+F10 handlers are for pieces) | medium, **fixed 0.9.471:** a photo, table, board or page with the focus moves a grid step with the arrows and sizes with Shift+arrows (one undo step a press); the menu key or Shift+F10 on the canvas opens its menu. App windows and panels do not move by keys yet |
| PC-15 | S-Y2 | Arrivals, link updates and a failed save are announced politely | No live regions; "Not saved" (`PieceHandle.tsx:88`) is not announced | easy (**fixed** in 0.9.456) |
| PC-16 | S-Y3 | Focus is always visible on every piece | Tabbing into a Pages or PDF frame shows the handle but no outline (`.is-active` is set on pointer-down only, `Board.tsx:1585`) | easy (**fixed** in 0.9.456) |
| PC-17 | S-Y4 | High contrast is followed | No `prefers-contrast` or `forced-colors` rules anywhere | medium, **fixed 0.9.471:** with the system's more-contrast setting, every theme's lines and quieter text are raised; with forced colours, what is picked keeps an outline and the join arrows are drawn in the system's text colour |
| PC-18 | S-T6, S-T8, S-T10 | Checks that walk every kind: no title bar, the six keys, keyboard-only and unnamed controls | None exist; only Pages (`pages-piece-menu.test.ts:70`) and the PDF handle (`ui-pdfwindow.test.ts:118`) are checked | medium, **fixed 0.9.471:** `ui-panacea-board.test.ts` walks a board, a table and a photo for no title bar, the handle on hover, Ctrl+S kept from the browser and a name on every control; Pages and PDF keep their own checks, and Sheets and Slides are checked for their handle name in `ui-office-engines` |

## The right-click menu, all kinds

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| MN-1 | S-M7 | One menu component for every app | Five: the Pages piece menu (`rail.js` `openPieceMenu`), the PDF copy (`piece.tsx`), Sheets' older menu (`rail.js:1605-1790`), the native `BoardMenu.tsx`, and the board card menu (`BoardView.tsx:333-351`) | hard, decision (which becomes the shared one); **partly fixed 0.9.471 (answer 8):** the board card menu is now the shared `BoardMenu` (Ask Autora at its top, the same keys, closes the same way), so native pieces have one menu and Documents, Sheets and Slides share `rail.js` `openPieceMenu`. Still two: the PDF window's React copy in `spectra-editor` follows the Documents menu's shape but is its own code, since that window is a separate app |
| MN-2 | S-M5, S-T4 | Pins are kept per person and survive a reload | Every frame stores pins in `localStorage`, but the frames are sandboxed without `allow-same-origin` (`OfficeWindow.tsx:576`, `SpectraWindow.tsx:334`), so storage falls back to memory (`office/shim/common.js:16-30`, `spectra-editor/src/autora/storage.ts`). **Pins, use counts and earlier asks are lost on every reload.** | medium (a host op and server prefs). **Partly fixed in 0.9.463:** both frames hand their `autora-` items to the page, which keeps them in its own storage (`src/lib/frameStore.ts`) and gives them back as the next frame's name, so a reload in the same browser keeps them. Keeping them per person across devices (server prefs) is still open. Not seen running. **Fixed 0.9.471:** each item is also kept on the server (`server/framestore.ts`, `/api/frame-store`), and a browser that has not seen them takes them as the page starts (`pullFrameStore`), so the person's pins follow them to another browser or device; a browser's own items stay as they are. The canvas's own menus (a photo's, a table's, a board's, the canvas's) keep theirs the same way |
| MN-3 | S-M3 | Values (font, size, colour, spacing, tool settings) are controls inside the menu | Pages and Sheets close the menu and open the engine's own drop-down (`rail.js:452-480, 2169`); PDF tool settings are floating trays (`rail.tsx:286-445, 693`); native pieces are met | hard **Fixed 0.9.474 for Pages, Slides' ribbon and PDF:** in the Office menu (`office/shim/rail.js` `valueControl`) Font is a list, Font size a stepper with a field, Text colour and Highlight swatches, Line spacing a choice; each change goes through the editor's own control, kept out of sight (`html.autora-quiet`), and the menu stays open. In the PDF menu (`spectra-editor/src/autora/piece.tsx` `valueRow`, values in `tool-values.ts`) each marking tool has its colours, any colour and a thickness under its entry; a pick arms the tool. The PDF trays are gone (Brian, 0.9.474): a piece draws no `Tray`/`RedactTray` (`rail.tsx`), Shapes' figures and Redact's A word / A line are rows under their entries too, and arming a tool applies the values it last had (`armValues`). Test: `tests/ui-office-menu-values.test.ts`, `tests/ui-pdfwindow.test.ts`. Still open: Sheets (Univer's own controls; no spreadsheet engine here to build against),. **Fixed 0.9.505 for Sheets:** its menu's Text group has Font (a list), Font size (a stepper), Text colour and Cell colour (swatches) under their entries, each going through Univer's own control (`office/shim/rail.js` `setSheetValue`). Test: `tests/ui-sheets-menu-values.test.ts`. |
| MN-4 | S-M6 | Entries that do not apply are hidden | Pages never consults `needed()`/`RULES` (`pieceEntry`, `rail.js:1944-1954`); PDF disables rather than hides (`piece.tsx:200, 212`) | easy to medium, **partly fixed 0.9.471:** Pages leaves out what the editor has greyed (Undo and Redo stay in File). Using the bar's rules too (Bold only with words picked) would empty the Text group whenever nothing is picked, which is a call for Brian **0.9.513, Documents, Sheets and Slides:** the menu is read afresh from the editor each time it opens, so an entry is there only while the editor offers it |
| MN-5 | S-M10 | Zoom is not offered in a menu | Typing "zoom" in Pages' launcher offers Zoom in, Zoom out and Zoom… (`SAYS`, `rail.js:2011`); the View-tab scan and the PDF's "Menu bar" group may also bring zoom in (unclear) | easy (**fixed** in 0.9.448) |
| MN-6 | S-M11 | Scrolling shows itself without a bar | Met for Pages; PDF only recolours its scroll bars (`autora.css:125-129`); Sheets and Slides unclear | easy to medium, **fixed 0.9.471** for the PDF on the canvas: no scroll bar, and the edge with more beyond it fades, as in Pages (`edgefade.ts`). Not seen in a browser |
| MN-7 | S-M4 | The native menu closes on a resize | `BoardMenu.tsx:61-79` and the card menu (`BoardView.tsx:50-61`) ignore resize | easy (**fixed** in 0.9.450) |
| MN-8 | S-M1 | A right-click on a board card opens a menu for the card | **Fixed 0.9.471**: a right-click or the menu key on a card opens the card's own menu at the pointer, which now has an Ask Autora field (`BoardView.tsx`) | medium |
| MN-9 | S-M2b | Save, Undo and Redo fill the default row | Pages' ten defaults leave out Save (`PIECE_DEFAULT`, `rail.js:1933`); Sheets and native leave out all three | easy (Pages) (**fixed** in 0.9.448) |
| MN-10 | S-T3 | A kept list of every command each app had, checked | Only PDF has one (`pdf-piece-menu.test.ts:40`) | easy for Pages, **fixed 0.9.462** for Pages (`tests/pages-kept-list.test.ts`); Sheets and Slides wait on SH-3 and SL-1 **0.9.513:** all three have one, read from the running editors (`tests/ui-office-menu-map.test.ts`), in place of the Pages list |
| MN-11 | S-F2 | The menu stays inside what the keyboard leaves | Pages and PDF use the visual viewport; Sheets (`rail.js:1785-1806`) and native (`BoardMenu.tsx:42-60`) do not, so the keyboard can cover them | easy, **fixed:** Sheets and Slides use the Documents menu since 0.9.465 and 0.9.466, which keeps above the keyboard; the board's and a piece's own menu (`BoardMenu.tsx`) is placed in what the keyboard leaves and moves when it comes up in 0.9.467 (`roomLeft`, `menuResize.ts`). Not seen on a phone |

Met: S-M1 for Pages, PDF and native on a desktop; S-M2's floating, undimmed shape; S-M4 for Pages, PDF, Sheets; S-M8 for
Pages, PDF, Sheets; S-M9's field at the top with the caret; S-T5.

## Documents (Pages)

S-K1's groups are all present (Text, Paragraph, Styles, Find & replace, Insert, Page without zoom, Review, File, Autora),
with Edit and All commands besides (`rail.js:1917-1931`). S-D1, S-D2, S-D3 on a desktop, S-D4, S-F4, S-F5 and S-F6 are met.

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| DO-1 | S-K1, S-W6 | File has Send to… | Missing (`rail.js:1928`) | medium (Pages has no export to send yet, `flows.ts:118-119`), **fixed 0.9.471 (as far as it can go):** no other app opens a .docx, .xlsx or .pptx, so Send to has nowhere to list; Save as PDF in File sends it to the PDF piece, and Duplicate keeps a copy to load elsewhere |
| DO-2 | S-W6 | File has Duplicate | Missing (see PC-7) | medium; **fixed 0.9.471 (Duplicate):** Documents, Sheets and Slides have Duplicate in File, which keeps a copy of the file in Artifacts; Send to is still open |
| DO-3 | S-L1a | Link to… works | It is in File but does nothing: the board looks for a `.pa-link-dot` that Pages never has, and returns without a word (`Board.tsx:1389-1393`) | easy (stop offering a dead entry until links exist) (**fixed** in 0.9.448) |
| DO-4 | S-M2b, S-W3 | Save in the default row | See MN-9 | easy (**fixed** in 0.9.448) |
| DO-5 | S-M10 | Zoom out of the launcher | See MN-5 | easy (**fixed** in 0.9.448) |
| DO-6 | S-P7 | Nothing lost: the engine's File tab | The ribbon's File tab is hidden (`rail.js:51`) and not scanned (`TABS`, `:408`); whether it held anything else (Print, other exports) is unclear | easy to check in a browser; **not done:** needs the editor in a browser to see what the File tab held **Fixed 0.9.472:** read in GenOffice's source (`apps/docs/.../Ribbon.tsx`, `apps/slides/.../Ribbon.tsx`): Pages' File tab holds only Open, Save and Save as, all in the menu (Open a file…, Save, Duplicate and Download). Slides' also held Print… and Export as images…: they are in its File group now, pressed in the hidden tab's own list (`file` tools in `rail.js`), and Print opens the slide editor's own Print dialog (`ui-slides-menu`). Sheets has no File tab. |
| DO-7 | S-D3, S-F1 | On a phone, no window bar | The phone keeps the `pdf-bar` row with Edit, New, Load, Save, Take control, Download, Full screen (`OfficeWindow.tsx:517-550`); PR 222 folds it to one row | medium, after PR 222 **Looked at 0.9.472, not done:** on a phone the window shows pictures of the pages (`OfficePages`), not the editor, so there is no piece menu to move the bar's buttons into until the editor is open; the bar also carries Rename. Needs: the phone handle (S-F1) for Office, a handle menu that opens the editor first, and a real phone check. **Fixed 0.9.474:** a phone's document, sheet and deck are windowless like a desktop's (`PHONE_WINDOWLESS` in `Board.tsx`; `OfficeWindow.tsx` draws no `pdf-bar`); a tap on a page opens the editor full screen, a press and hold points and then opens the piece's menu in the editor (`OfficePages.tsx` `onMenu`), Rename and Close are back in the phone's File group, and Page view is a File entry on a phone (`office/shim/rail.js` `DESKTOP_LACKS`). Tests: `tests/ui-office-phone.test.ts`, `ui-office-docshell`, `ui-office-docs-fixes`, `ui-immersive`. Not yet tried on a real phone. |
| DO-8 | S-W3 | File › Save as PDF makes a PDF of the document | The window asks the server for `/api/officedesk/<session>/pdf` (`OfficeWindow.tsx`, case "pdf"), but no such route was ever added, so the entry always said "No PDF was made" (found while porting the menu to Sheets) | easy (**fixed** in 0.9.464: the route lays the document out with its editor and keeps the PDF in Artifacts; since 0.9.469 it also opens it in the PDF window, unless another PDF there has work not yet kept, as `ui-office.test.ts` expects; not seen running) |

## PDF

S-K4's Mark up, Sign, Fill, Redact, Insert, Pages and File groups are all present (`piece-menu.ts:59-72`), and every
command the bar, grid and menu bar had is in the menu (`pdf-piece-menu.test.ts:40`).

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| PD-1 | S-K4 | An Autora group | Missing; only the Ask field | easy for the group; who writes needs AG-1. **Group fixed in 0.9.468:** Autora sits beside All commands, and its Ask Autora puts the caret in the menu's field. Who writes still waits on AG-1. Not seen running |
| PD-2 | S-W6 | Send to… and Duplicate | Missing | medium; **partly fixed 0.9.471:** File has Duplicate, a copy of the PDF as it is now kept in Artifacts; Send to… is still open (LK-14); **fixed 0.9.471:** no other app opens a PDF, so Duplicate is its way to a copy; a PDF has no Send to list |
| PD-3 | S-L1a | Link to… works | Dead, as DO-3 | easy (**fixed** in 0.9.448) |
| PD-4 | S-G7 | History in the menu | **Fixed 0.9.471**: File has History, a list of the kept versions with Download and Restore (`SpectraWindow.tsx`) | medium |
| PD-5 | S-M5 | Groups have pins; Menu bar entries pin | Group rows have no pin (`piece.tsx:365-370`); Menu bar entries cannot be pinned (`:86, 88`) | easy, **fixed 0.9.471:** the PDF's own groups have pins (a pinned group is an icon that opens the menu at it), and so does every Menu bar entry |
| PD-6 | S-M6 | Entries that do not apply are hidden | Disabled instead (MN-4) | easy, **fixed 0.9.460** in the groups; the menu bar mirror keeps the old menu's greyed entries |
| PD-7 | S-X3, S-F2 | On a phone, no bar, top bar, sheet or grid | The phone PDF keeps its Bar, Top bar, menu sheet and grid (`rail.tsx:700-712`) beside the long-press menu | medium **Fixed 0.9.474:** a phone's PDF opens as a piece (`piece=1` with `phone=1`; `PIECE` in `spectra-editor/src/autora/rail.tsx` no longer excludes a phone): no bar, top bar or grid, every tool through the menu a press and hold opens, its File with Rename and Close, and no tool panel (MN-3). `SpectraWindow.tsx` has no `pdf-bar`. Tests: `tests/ui-pdfwindow.test.ts`, `tests/ui-immersive.test.ts`. Not yet tried on a real phone. |

## Sheets

The host is ready: `OfficeWindow.tsx`'s piece actions (save, load, versions, download, control, rename, menu) already work
for any kind (`:430-466`); the frame just never calls them for Sheets.

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| SH-1 | S-M2, S-M7 | The same menu as Documents | The older `am-*` menu (`rail.js:1605-1790`): a plain Ask field, one row of four pins, four groups at the root. No launcher, two rows of five, All commands, ask suggestions, Reset or group pins | medium (port the piece menu with Sheets groups), **fixed 0.9.465:** a right-click in a cell opens the Documents menu with Sheets' own groups and quick icons; the old menu is gone. Not seen running **0.9.513:** one menu for the three, seen running with a mouse and with a finger (`tests/ui-office-menu.test.ts`, `tests/ui-office-finger.test.ts`) |
| SH-2 | S-K2, S-W3 | A File group with Save, Undo, Redo, Load, Rename, Maximise, Close, Export | No File group at all | easy once SH-1, **fixed 0.9.465:** File has Save, Undo, Redo, New, Load, Versions, Download .xlsx, Save as PDF, Control and Maximise. Rename and Close stay on the window's own bar, as on the phone. Not seen running |
| SH-3 | S-K2, S-P7 | Every ribbon command in a group | Borders, alignment, wrap, merge, number formats, cell styles, Format cells, Replace, Go to, Undo/Redo, Cut/Copy/Paste are only in Autora › All tools, the grid S-W1 removes (`rail.js:305-327, 1617`) | medium, **fixed by the menu (S-M7, checked 0.9.471):** each of these is named in a group of the sheet's right-click menu (Cell: Borders, the alignments, Wrap text, Merge, Format cells, Cell styles; Numbers; Find & replace: Replace, Go to; Edit: Undo, Redo, Cut, Copy, Paste), and All commands holds every ribbon tab, so nothing is only in the removed grid **0.9.513:** every command of the editor, in all three, is in a group named for what it is about, none under an old ribbon tab's name (`office/shim/menu-map.js`); `tests/ui-office-menu-map.test.ts` opens the real editors and fails when one has no group |
| SH-4 | S-W1 | No title bar | Two bars: the board's head and OfficeWindow's `pdf-bar` (`Board.tsx:1588-1603`, `OfficeWindow.tsx:489-541`); status bar and sheet tabs shown | easy for the bars; decision for the sheet tabs and status bar; **not done:** taking the window's bar away also takes Rename and Close from a sheet until its menu has them, and the tabs and status bar need Brian's call; **status bar and tabs settled 0.9.471 (answer 9):** the tabs stay and the status bar is gone on every screen (its zoom buttons still answer Ctrl+= and Ctrl+-). Not seen running; **fixed 0.9.471:** on a desktop a sheet is a piece with no bar, like a document: its name is on the board's handle (click to rename, drag to move), and its menu's File has Rename and Close as well as Save, New, Open, History, Download, Save as PDF, Take control and Maximise. A phone's sheet keeps its window bar until the phone pass (DO-7). Not seen running |
| SH-5 | S-P7 | The formula bar and name box stay reachable | Parked off-screen on a desktop (`rail.js:81`); you can still type a formula into a cell | medium, decision (where they go); **fixed 0.9.471 (answer 9):** the formula bar with its name box shows only while a cell is being edited, read from the editor's own Ready/Enter/Edit word, slim at the foot of the window (the top on a phone). Not seen running **0.9.513:** over the cell being edited, as S-K2 says (at the top of a phone's window) |
| SH-6 | S-M1, S-Y1 | Shift+F10 and the menu key open the menu | Only wired for Pages (`rail.js:2944`) | easy, **fixed 0.9.458** |
| SH-7 | S-M1, S-X7 | A long press opens the menu on a phone | A hold selects and a "⋯" opens it (`rail.js:1794-1860`) | medium, **fixed 0.9.471:** a finger held in the sheet opens the menu where it was held, once it lifts, with no keyboard; the "⋯" is gone. Not tried on a real phone. |
| SH-8 | S-M8, S-S2 | Ctrl+B/I/U/Z/Y reach the sheet with the menu open | The Ask field swallows them (`rail.js:1573, 1577`); Pages hands them on (`:2400-2411`) | easy, **fixed 0.9.458** |
| SH-9 | S-M10 | Ctrl+wheel and Ctrl+= zoom the sheet | The zoom wiring is Pages-only (`rail.js:2966-2983`). GenOffice's Sheets zooms on Ctrl+wheel and a pinch itself (`apps/sheets/src/renderer/wheel-zoom.ts`); Ctrl+= and Ctrl+- went to the browser | easy, **fixed 0.9.459** (Ctrl+= and Ctrl+- press the status bar's zoom buttons; not yet seen running) |
| SH-10 | S-W6, S-G1 | Who writes in the menu | The server refuses it for a spreadsheet (`server/officedesk.ts:1198`) | hard, decision (does a sheet get it?); **settled 0.9.471 (answer 11):** a sheet does not get it, and the server still refuses it with that reason |

`#` and `/` from the Documents menu do not carry over to a grid as they are: both are ordinary cell content. That is a
decision too.

## Slides

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| SL-1 | S-K3, S-M1 | A right-click menu: Slide, Text, Insert, Arrange, Format, Present, File, Autora | No Autora menu at all; right-click shows the engine's or the browser's (unclear which; patch 0004 turns the engine menu off for Sheets only) | medium to hard. **Fixed on the slide in 0.9.466:** the editor picks what is under the pointer, then hands the spot to the shim (`office/patches/0005`), which opens the Documents menu with a deck's groups (Slide, Text, Insert, Arrange, Motion, Present, Review, Edit, File, Autora); the menu key and Shift+F10 open it too. The slide list and a box being typed in keep the editor's own menu. Not seen running **0.9.513:** the slide list and a box being typed in have the same menu too; the editor's own is never seen |
| SL-2 | S-K3 | Duplicate slide, delete slide, Insert picture/shape/table/chart named | Only from the ribbon scan in All tools, not curated (`rail.js:242-246, 329-345`) | medium; **not done:** the slide editor's own names for these buttons are needed to name them in the menu, and the editor cannot be run here; they are in All commands meanwhile **Fixed 0.9.472:** Slide has Duplicate slide and Delete slide (the editor has them only on the slide list's menu: pressed there, unseen, `thumb` tools), and Insert names Picture, Shape, Table and Chart by their Insert-tab tips (`rail.js`); `ui-slides-menu` presses Duplicate and Delete and counts the slides. |
| SL-3 | S-W1, S-X3 | No bars, no floating rail, no All tools grid | Two title bars plus the floating rail and grid on a desktop (`rail.js:23-27, 58, 89`) | medium, **fixed 0.9.471 on a desktop (answer 10):** a deck is a piece with no bar, its name on the board's handle and Rename and Close in its menu's File; the floating tool bar, the All tools grid and its Ask button are gone (the bar is still worked out unseen, so the menu's first icons follow what is picked). A phone's deck keeps its window bar and its bottom tool bar until the phone pass (SL-7, DO-7). Not seen running |
| SL-4 | S-W1 | The slide list, notes pane and status bar | Shown on a desktop; only shrunk on a phone (`rail.js:56, 60-61`) | medium, decision (the slide list is how you move between slides); **fixed 0.9.471 (answer 10):** the slide list opens as a thin strip (the person's own width is kept), the status bar is gone and the notes pane is put away when a deck opens, with Notes in the menu to bring it back. Not seen running |
| SL-5 | S-W3, S-W6 | File and the rest in the menu | On the bars; no File | easy once SL-1, **fixed 0.9.466** (as a sheet's File, with New presentation and Download .pptx). Not seen running |
| SL-6 | S-G1, S-W6 | Who writes, since a deck can be creative work | Refused for `.pptx` (`server/officedesk.ts:1198`) | hard, decision; **fixed 0.9.471 (answer 11):** a deck has Autora, You write in its menu; while the person writes it, office_edit refuses ops that write, change or remove words, and the agent styles, lays out and suggests wording |
| SL-7 | S-F1, S-F2 | On a phone, long-press opens the same menu; no bottom bar | No menu; the bottom rail dock stays (`rail.js:91`; `ui-office-phone.test.ts:96`) | medium, **partly fixed 0.9.471:** a finger held on the slide opens the same menu where it was held, once it lifts, with no keyboard. Left: the bottom tool bar still shows on a phone (goes with SL-3). Not tried on a real phone. **Fixed 0.9.513:** no bar on a phone either; the hold is tried in the real editors (`tests/ui-office-finger.test.ts`) |

## Native pieces (photo, table, board, flowchart)

Met on a desktop: the handle, the right-click menu with Ask at the top and live controls inside (S-M3, S-K6 for photo
adjustments), S-M10, Shift+F10 (`Board.tsx:1631-1643`, `SurfaceMenu.tsx`; `ui-surface-menu.test.ts`).

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| NA-1 | S-W1, S-X12 | No frame: a photo shows its own edges; a board or flowchart has no edge | `.pa-surface` draws a border, background, radius, shadow and glass (`styles.css:8131-8135, 9508-9514`), and the resize grip stands at rest (`:8164-8167`) | easy (**fixed** in 0.9.454) |
| NA-2 | S-P3, S-W1 | The board's settings are in its menu | Two standing bars: You write / Autora writes and Add node (`BoardView.tsx:218-229`), Shape, Direction, Label, Connect to (`:230-239`) | medium; **fixed 0.9.471:** the board has no bars. Who writes (answer 11) and a flowchart's Add node are icons along the board's own menu; a node's Shape and Connect to are in its card menu; a connector opens its own menu on a click or right-click, with Direction, Label and Remove connector |
| NA-3 | S-W3 | A File group: Save, Undo, Redo, Load, Rename, Maximise, Close | Maximise, Rename, Remove only (`SurfaceMenu.tsx:84-112`); undo is the canvas's (CV-4) | easy for the group; hard for per-piece undo, **fixed 0.9.471** for the group: File holds Save canvas, Load canvas…, Rename, Maximise and Remove. Undo stays the canvas's (decision 5); **then fixed in full (answer 3):** File starts with the piece's own Undo and Redo, each naming its step |
| NA-4 | S-W6, S-L1a | Link to…, Duplicate, who writes, Take control in the menu | Send to on a desktop only (`Board.tsx:1726`); no Link to…, Duplicate or who writes (on the board's bar); Take control unclear for a native piece | easy (Link to, who writes); decision (Take control); **not done:** Link to… waits on links (DO-3), who writes on a board is AG-1's decision, and Take control is decision 5. **Settled 2026-12-12 (answer 12):** no Take control on photos, tables or boards, and none is offered there; **fixed 0.9.471:** Duplicate is in File (PC-7) and who writes is the first icon of the board's menu (NA-2); Link to… is still open with DO-3 |
| NA-5 | S-M5, S-M8 | Pins, P to pin, Reset | No pins in `BoardMenu.tsx` | medium; **fixed 0.9.471:** every entry of the shared menu (`BoardMenu.tsx`) has a pin, and P on the keys; pins go first in the row of icons, six at most, kept per kind of menu in this browser; Reset pins empties them |
| NA-6 | S-M2, S-M2b | The same shape as Documents | A static row of 3 to 5 icons with no reasons (`SurfaceMenu.tsx:76-89`, `BoardMenu.tsx:133-139`) | medium; **partly fixed 0.9.471:** pins come first, then the piece's own icons, six at most, and each says on hover why it is there (Pinned, For a photo, Always here). Not done: ordering by what is used most and Autora's guess at what comes next |
| NA-7 | S-M3 | The flowchart's shape, direction and label in the menu | On a bar (NA-2) | medium; **fixed 0.9.471:** with NA-2, shape in the node's menu, direction and label in the connector's |
| NA-8 | S-M1, S-F2 | On a phone the menu opens at the press | Opens below the piece (`openMenuAt`, `Board.tsx:853-866`) | easy, **fixed 0.9.467:** a finger held on a photo, a table or a board opens its menu at the press; the ⋯ on its bar still opens it below the piece. Not seen on a phone |
| NA-9 | S-F1, S-W2 | On a phone, the handle, not a header | `pa-surface-head` with name, ⋯, Maximise, × (`Board.tsx:1652-1662`) | medium, after PR 222, **fixed 0.9.471:** a photo, table or board on a phone has the desktop's handle, not a header: it shows once a tap picks the piece (or it is focused), with its name, its size or rows and its node, and drags the piece; the menu is the long press, so the ⋯, Maximise and × buttons are gone (all three are in the menu). Not tried on a real phone |
| NA-10 | S-K6, S-W6 | The flowchart's Export SVG and Markdown are direct | They are "ask Autora" buttons in a panel (`library.ts:186`) | easy (**fixed** in 0.9.450) |
| NA-11 | S-A3 | "More panels…" places a panel only when asked | It does (allowed), but it is a second home for settings (`SurfaceMenu.tsx:105`) | easy, decision; **fixed 0.9.471 (Brian's answer 13):** More panels… is gone and every settings group of a piece is in its menu |

## Media and builders (Images editor, Video, Music, 3D, Games, Apps, Web)

Build-order step 6 has not started for any of them. Each keeps the board's title strip and its own bar; Music
(`StudioWindow.tsx:462`), Video (`opencut-editor/src/autora/rail.tsx:124`), Games (`GameRail.tsx:117`), 3D
(`autora-3d/src/components/Rail.tsx:405`) and the Images editor (`photo/overlay/autora.rs:616`) keep floating rails.
None has an Autora right-click menu. Dropping their files works (S-C7 met for video, audio, pictures, `.song.json`, a
GDevelop project).

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| MD-1 | S-K5 | Each app's menu written down | Not written (the spec marks it draft; each is checked with Brian when converted, Q11). The rails' `group:` fields are a ready inventory | medium per kind, decision; **drafted 0.9.471 (answer 14):** `docs/MEDIA-MENUS.md` has a draft menu for Music, Video, Games, 3D, Images, Apps and Web, from their tool groups, with three questions; each is checked with Brian before its app is converted |
| MD-2 | S-W1, S-X3, S-X8, S-M1, S-M9 | Music as a piece with a menu | Rail, bar and transport row; a right-click in the piano roll deletes a note with no menu (`PianoRoll.tsx:283-287`) | medium to hard; **fixed 0.9.473** on a desktop: no rail, bar or desktop title bar (`studio` in `WINDOWLESS`), the transport strip stays (Brian, 2026-12-12), everything in the shared `BoardMenu` (`StudioWindow.tsx` `buildMenu`), a right-click in the piano roll picks the note and opens the menu, a long press opens it. On a phone too since 0.9.474 (with DO-7): no bar, a press and hold opens the menu, Maximise in File is full screen |
| MD-3 | same | Apps and Web as pieces | `app-bar` and the Use/Select/Region row (`AppPreview.tsx:640-728`); the browser toolbar and tabs (`ScreencastCell.tsx:654-857`); right-click goes to the page | medium; **fixed 0.9.476:** on the canvas, desktop and phone, the app and the browser have no title bar, bar, tab strip or tap row (`app` and `browser` in `WINDOWLESS` and `PHONE_WINDOWLESS`); everything is in the shared `BoardMenu`, opened by a right-click on the page (also inside the live copy, `MirrorView` `onMenu`), the handle, the menu key or a held finger; Alt with a right-click is the page's own (agent's call on the open question, `docs/MEDIA-MENUS.md`). `tests/ui-app.test.ts`, `ui-browser-phone`, `ui-browser-mirror`, `ui-control`. The browser's card in the chat and the app in the phone's pinned view keep their bars |
| MD-4 | same | Video as a piece | OpenCut's header, rail and its own clip menus (`timeline-element.tsx:377-470`); driven from inside the frame like Pages | hard; **fixed 0.9.474:** the preview and timeline are one piece (Brian, 2026-12-13); no header, rail or window bar on a desktop or a phone (`video` in `WINDOWLESS` and `PHONE_WINDOWLESS`); every tool, the projects menu and Export in the shared `BoardMenu` (`OpenCutWindow.tsx` `buildMenu`), listed by the frame (`opencut-editor/src/autora/piece.tsx`); a right-click on a clip picks it and replaces the editor's own clip menu; `video_ui` presses an entry by name. Test: `tests/ui-video.test.ts`, `tests/ui-video-all.test.ts`. Still there: the timeline's small row (curves, scenes, zoom slider) and the assets and properties panels as parts of the piece |
| MD-5 | same | Games as a piece | GameRail and GDevelop's menus | hard; **fixed 0.9.505:** no window bar or tool bar on a desktop or a phone (`game` in `WINDOWLESS` and `PHONE_WINDOWLESS`); every tool in the shared `BoardMenu` (`GameWindow.tsx` `buildMenu`, as `docs/MEDIA-MENUS.md` drafts it), opened by a right-click on the scene or the menu key inside the editor (`rail.js`), or the handle; GDevelop's own menus on its lists and rules sheet stay. `tests/ui-game.test.ts` |
| MD-6 | same | 3D as a piece | TopBar, LeftPane and Rail; changes must also go into `autora-3d/patches/tool-rail.patch` | hard; **done 0.9.489**: no bar, pane, rail, cards or cube; the frame lists its menu and settings (`autora-3d/src/autora/piece.ts`), `CadWindow.tsx` draws them with `BoardMenu` and `MenuControls`; `autora-3d/patches/piece.patch`; `tests/ui-cad-piece.test.ts` |
| MD-7 | same | The Images editor as a piece | egui rail and All tools in Rust (`autora.rs:247-307`); cannot be built or checked here | hard; **fixed 0.9.505:** a windowless piece; a right-click on the picture opens the shared menu, filled by the editor (`piece_frame` in `photo/overlay/autora.rs`) with the tools and the commands that can run now; sheets open over the picture with their own Close |
| MD-8 | S-X7 | A long press opens the menu | Video's hold only selects (`opencut-editor/src/autora/hold.ts`); 3D's adds to the selection | hard (comes with MD-4, MD-6); **Music done 0.9.473; Video 0.9.474** (a held finger picks the clip under it and opens the menu, `piece.tsx`); **3D 0.9.489** (a held finger picks the shape under it and opens the menu; Pick several replaces adding by holding) |
| MD-9 | S-C7 | A dropped mesh (.glb, .gltf, .obj, .stl) opens in 3D | Refused as "export-only" (`file-formats.ts:35`; `panacea-formats.test.ts:98-104`), though 3D's own Load takes them (`loadable.ts:50`, `server/caddesk.ts:306-314`) | easy (check why it was refused first), **fixed 0.9.471:** it was refused only because meshes were listed as export-only; 3D's Load adds a mesh to the model as one more shape, so a drop now opens it there, with nothing to replace |
| MD-10 | (PANACEA-GAPS A) | Panels that do nothing are gone | Music, Video, 3D and Games panels are now all wired. The 20 Design and 14 Documents panels still set values nothing reads, but are hidden and refused (`server/panacea.ts:262`; `panacea.test.ts:562-579`) | easy (delete or keep hidden), **fixed 0.9.471:** deleted; the library has only panels that act on something, and one already on an older canvas still says it is not connected |

## Links between pieces

None of section 3b is built as the spec describes. Today there are two older mechanisms: the **node**, which sends a
one-time copy through Load and draws a dashed "flow" line (`flows.ts`, `PanaceaWindow.tsx:253-280`), on image surfaces and
the Photo, 3D and Games windows only; and the **join**, a live Sheets-into-Pages table made by holding the Sheets window
over the Pages window (`joins.ts`, `server/officejoin.ts`, `Board.tsx:1433-1507`), which has no tests.

Q13's four first pairings today:

| Pairing | Today |
|---|---|
| Sheet range or chart → Documents | Whole first sheet only, as plain values (at most 60×16), by the join; no ranges, no charts |
| Sheet → Slides | Nothing |
| Image → Documents, Slides, PDF | Nothing (`loadable.ts:46-47`) |
| Image → Video | A one-time copy by the node |
| Document text → Slides or Board | Nothing (Pages has no node) |
| Anything → Board | Nothing (`takersOf` removes it, `flows.ts:140`) |

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| LK-1 | S-L1 | Every piece has a node; a selection has its own | Image surfaces, Photo, 3D, Games only (`Board.tsx:1355-1374`); none on a phone; no part nodes | hard **0.9.478:** the Spreadsheets piece has a node (its live pair); a handle is reachable by pointer (the gap under it is bridged while the piece is pointed at). **0.9.480:** the node is drawn on a phone too. **0.9.505:** a part has its own way in: a sheet's picked cells (LK-5) start link mode from its File menu. Not done: a drag dot on a selection inside the Sheets frame. |
| LK-2 | S-L1a | Link to… everywhere, starting a link mode; the phone's way | Dead in Pages and PDF (DO-3, PD-3), hidden on a phone (`PHONE_LACKS`), missing elsewhere; no link mode | medium (desktop, whole pieces) to hard **0.9.479 (whole pieces):** Link to… is in the File menu of Documents, Sheets, Slides, Music, Video, Apps, Web and every canvas piece, shown only while the piece's work has somewhere to go (the board tells each piece); it starts link mode: takers lit, the rest dimmed, a row naming them at the top (the keyboard's and the phone's way), a click on a lit window (over its frame too) links it, Escape leaves. `tests/ui-panacea-link.test.ts`. Still open: a selection's Link to… (parts, LK-5). **0.9.505:** a selection's Link to… for a sheet: Link B2:D9 to… (the cells picked) in its File menu starts link mode with that part, lighting only the windows a live part can go into. |
| LK-3 | S-L2 | Live by default | The node copies; live only for the join | hard **0.9.480:** a sheet into a deck is live too (Q13's first pair): its table on a slide of its own, rewritten when the sheet changes, read-only to office_edit, Make a copy / Unlink on its line (`server/joinedslide.ts`); the node joins wherever the table has a live pair. Still copies: pictures, documents' words, anything onto a board (planned rows). **Fixed 0.9.505:** Autora Photo into Documents (an inline picture), Presentations (a slide of its own) and the PDF (a page of its own at the end, not put back once removed) (`server/linkedwork.ts`, `server/linkedpdf.ts`); a Documents window's first paragraphs onto a slide; any piece onto a plain board as a live card (`addLiveCard` in `board.ts`, `LiveBody` in `BoardView.tsx`). Tests: `tests/linkedwork.test.ts`, `tests/linkedpdf.test.ts`, `tests/panacea-board.test.ts`, `tests/ui-panacea-link.test.ts`. Still planned: canvas picture pieces into those apps (their edits are made in the browser). |
| LK-4 | S-L3 | Linked content is read-only; double-click goes to the source | The joined table is an ordinary table; the person can edit it and the next sheet change overwrites it (`officejoin.ts:12-13`) | hard; **fixed 0.9.471 (answer 15):** the joined table is read-only: a change the person makes to it is put back from the sheet once they stop typing (`server/officejoin.ts`), and office_edit refuses an edit that changes it (`server/joinedtable.ts`). Double-click to go to the source is still open. |
| LK-5 | S-L4, S-L4a | Whole and part shown apart; a part follows its content | No parts | hard **Fixed 0.9.505 for a sheet:** a join may hold a part (`Join.part`, `joins.ts`), a cell range with an id; the workbook keeps a defined name for it (`server/sheetpart.ts`), so the part follows rows put in above it; deleted cells keep the last table (S-L9); each part has its own chip on the line and its own Make a copy / Unlink. Test: `tests/sheetpart.test.ts`. Not done: tinting the part's cells in the source (S-L4). |
| LK-6 | S-L5 | An arrow from source to receiver; loops refused with a reason | The join line has no arrow (`Board.tsx:1553-1555`); no loop check | medium, **fixed 0.9.471:** a join is an arrow into the window it goes into, and a drop that would close a loop is refused with a one-line reason (`joinRefusal`) |
| LK-7 | S-L6 | One pair table; an impossible drop refused with a reason | Two tables (`takersOf`, `JOINABLE`); a drop on a non-taker does nothing silently (`Board.tsx:1349-1350`) | medium, decision (Q13); **fixed 0.9.471 (answer 15):** `src/lib/panacea/accepts.ts` is the one place that says what accepts what (joins and sends); a line dropped on a window that can't take it says why in one line. **0.9.478:** `accepts.ts` is now the pair table itself: live pairs (a sheet into a document), Q13's agreed-but-unbuilt pairs (refused saying so), and copies read from each app's Load; `joins.ts` asks it instead of its own list, the board lights and drops by it, the handbook says it from it. |
| LK-8 | S-L7 | Lines quiet at rest, full when an end is hovered or picked | The join line is 5px at 0.9 always (`styles.css:8259`); flow lines 2px dashed at 0.75 (`:8253`) | easy (**fixed** in 0.9.453) |
| LK-9 | S-L8 | Right-click a line: Go to source, Make a copy, Unlink, Change to whole/part; a copy leaves no line | Lines ignore the pointer (`styles.css:8258`); one "Unjoin" chip with no confirmation; a Send-to copy **does** leave a line (`PanaceaWindow.tsx:271`, `server/loadfile.ts:289-290`) | medium; **partly fixed 0.9.471:** a join's chip (now "Joined") opens its menu on a click, a right-click or the keys: Go to the sheet, Make a copy (the table stays in the document as its own and editable, the join ends) and Unlink (asks, then takes the table out and ends the join) (`Board.tsx`, `server/joinedtable.ts` `withoutJoinedTable`). Not done: Change to whole/part (there are no parts yet, LK-5), and the line a node leaves after sending (that is the node's link, LK-3). **0.9.471 (LK-14):** a Send to copy no longer leaves a line |
| LK-10 | S-L9 | The receiver marks "source closed"; Close says how many show it | Not marked; no count | medium; **fixed 0.9.471:** a join whose source window is closed shows "Spreadsheets closed" on the receiver's top edge, the table stays as it was, and opening Sheets again draws the line; Close says how many pieces show it (PC-8) |
| LK-11 | S-L10 | Opening a file does not recreate or rewrite links | While a join stands, a different `.docx` loaded into Pages gets the sheet's table written into it at the next sheet change (`officejoin.ts:178`) | easy (**fixed** in 0.9.452) |
| LK-12 | S-L11 | The agent may not write into linked content; ownership does not travel | Nothing guards the joined table; the join writes regardless of You write and is recorded as the person's change (`server/officedesk.ts:1141-1160`) | medium; **fixed 0.9.471 (answer 15):** office_edit refuses an edit that changes or removes a table linked from Sheets, with the reason; the sheet is where its words change. |
| LK-13 | S-L12 | `panacea_look` reports each piece's links | `describeCanvas` lists neither joins nor flows (`canvas.ts:537-556`) | easy (**fixed** in 0.9.452) |
| LK-14 | S-X14, S-C6 | The flows go; Send to… is in every piece's menu | Flows are live code (`server.ts:1546-1563`, `server/panacea.ts:1434-1442`); Send to only in native menus, desktop only | medium, **fixed 0.9.471:** the board no longer draws a line for work sent between apps; a send is a one-time copy (where work went is still listed for the agent in panacea_look). Send to is in every native piece's menu, on a phone too, and on every app window's node. Documents, Sheets, Slides and PDF have no Send to entry because no other app opens their files; their File menu's Save as PDF is how a document goes to the PDF piece |
| LK-15 | S-T9 | A link test | None; the join has no unit or UI test | easy for join unit tests now (**fixed** in 0.9.452: join unit tests; a UI test is still to come) **0.9.478:** `tests/ui-panacea-link.test.ts` drags a sheet's node onto a document and checks the live join. |

## The agent

| # | Rule | What the spec asks | What the app does now | Size |
|---|---|---|---|---|
| AG-1 | S-G1 | Creative work is the person's, enforced in the tools; You write / Autora writes in every piece's menu | Enforced for Pages (`server/office.ts:601-640`) and boards (`server/panacea.ts:880-881`); prompt only for Music (`server/studio.ts:312`) and Games (`server/gamedesk.ts:1572`); nothing for Slides, Video, Images, 3D. The toggle is in a menu only for Pages | hard, decision (which kinds are creative); **fixed 0.9.471 (answer 11), in the tools:** Slides joins Pages and boards with its own You write; Music, Video, Images and Games have a per-chat switch (`server/writes.ts`) set with `writes` on studio_song, video_edit, photo_edit and game_edit, said in every turn's note, and while the person has it the tools refuse the creative steps (a melody and writing notes; the cut and words on screen; painting, drawing and type; level layout and animations) with the reason. Sheets and PDF have none. Left: the You write entry in those four apps' menus comes with each app's menu (MD-2, MD-4, MD-5, MD-7), which Brian checks one app at a time (answer 14); until then the person says so in the chat |
| AG-2 | S-G2 | The agent is told what is selected | Told for Pages, Sheets, Slides, PDF, Images, Video and the canvas; not for 3D or Games | medium; **partly fixed 0.9.471:** 3D sends what is picked (shapes, a face, edges) and the agent is told it on its next turn (`autora-3d/patches/pick.patch` to apply upstream). Games still waits: GDevelop's editor would need a patch of its own to say what is picked |
| AG-3 | S-G5 | Learn rings the piece and waits for the person to open its menu | A right-click never advances a step (`LearnGuide.tsx:74-84`); no "piece" target | medium; **fixed 0.9.471:** a lesson step can name a piece or window by its title (`target.piece`); it is ringed, and only opening its menu on it (a right-click or its ⋯) finishes the step. A right-click on any ringed control now counts as using it |
| AG-4 | S-G7 | The agent's edit glows where it lands | Only Music lights the clips it touched (`StudioWindow.tsx:40`) | medium to hard; **partly fixed 0.9.471:** a photo, table or board whose work the agent changed (not only moved) glows twice where it is; Music still lights its clips. Not done: the Office windows, PDF, Video, 3D and Games, whose editors are frames this page cannot mark inside |
| AG-5 | S-G8 | See PC-3 (counted there) | **fixed 0.9.471** with PC-3 | |
| AG-6 | S-G6 | No agent cursor | Met; dead cursor code remains (`office/shim/hand.js:47`, `spectra-editor/src/autora/hand.ts:58`, `autora-3d/src/agentCursor.ts`) | easy (cleanup), **fixed 0.9.471:** nothing in the app sent the hand work any more, so the whole agent hand is gone from Office (`hand.js`), PDF (`hand.ts`) and 3D (`agentHand.ts`, `agentCursor.ts`), about 3,100 lines; the one live piece, the window's Save in Office, moved to `office/shim/common.js` |
| AG-7 | S-G3 | See CV-20 (counted there) | **fixed 0.9.471** with CV-20 | |

## Handbook and docs

`server/handbook.ts` must say what the screen shows (S-G4, S-T7). These lines do not:

| # | Where | Says | The screen |
|---|---|---|---|
| HB-1 | `handbook.ts:637-638` | Every window, a photo, a table, a board, moves by its title bar | Native pieces and Pages/PDF move by the handle (`:612` says so; the two contradict)  (**fixed** in 0.9.457) |
| HB-2 | `handbook.ts:29` | The node is in the title bar, and sends to another window | Pages and PDF have no node  (**fixed** in 0.9.457) |
| HB-3 | `handbook.ts:324` | Pages' handle has the node that links it | It has none  (**fixed** in 0.9.457) |
| HB-4 | `handbook.ts:29, 609` | The dock is "on the right edge" and "bottom-left" | Top right (`ConversationFlow.css:560-573`)  (**fixed** in 0.9.457) |
| HB-5 | `handbook.ts:612` | A long press on a phone opens a native piece's menu | On a phone the piece's header "⋯" also does; the hold opens it below the piece (NA-8)  (**fixed** in 0.9.457) |
| HB-6 | stale comments | `rules.ts:1-12` (ghost offers), `server/panacea.ts:1163` (starter panels), `toolload.ts:82`, `touchSelect.ts:3-6` (Brian's old rule) | All retired  (**fixed** in 0.9.457) |

---

## Decisions for Brian

Each is a question with the answer Claude suggested. **Brian answered on 2026-12-12: all 15 as suggested** (on 4, no: a dragged piece does not jump back). The spec now says so (S-C3, S-C3a, S-C5, S-M2, S-M2a, S-M2b, S-M6, S-M9, S-W6, S-G1, S-K2, S-K3).

1. **Spec drift.** Update the spec to match the code for S-M2, S-M2a, S-M2b, S-M6 and S-M9, and settle S-C3 vs S-M10 and S-C3a vs S-D4? *Suggested: yes, the spec follows the code.*
2. **Old native documents (CV-22).** When an old chat opens a native document piece, convert it to a Pages document and then delete the native document code? *Suggested: yes.*
3. **Canvas undo (CV-4, NA-3).** Drop the canvas history so Ctrl+Z always goes to the piece in focus, and give photos, tables and boards their own undo? *Suggested: yes; Close already asks before losing work.*
4. **No overlap (CV-12).** Should a drag onto another piece spring back? *Suggested: no. Keep new pieces from opening on top of others, but let a person put one over another, since joins work by dropping one piece on another.*
5. **Several documents at once (CV-16).** Allow one window per file instead of one per kind, with Replace or Insert offered when a file is dropped on an open one? *Suggested: yes, starting with Documents.*
6. **Panel look (CV-17).** Make an asked-for panel a slim widget with its name and Close, with Info, Pin and You write moved into its menu? *Suggested: yes.*
7. **Project strip (CV-20).** Remove the strip from the canvas and keep plans in the chat's to-do card? *Suggested: yes; phases go, and regions stay only as named areas on the canvas.*
8. **One shared menu (MN-1).** Make the Documents piece menu the shared one for every app? *Suggested: yes, since Sheets, Slides and PDF already copy it.*
9. **Sheets (SH-4, SH-5).** Keep the sheet tabs, hide the status bar, and show a slim formula bar only while a cell is being edited? *Suggested: yes.*
10. **Slides (SL-4).** Keep the slide list as a thin strip, and hide the notes pane and status bar until asked for? *Suggested: yes.*
11. **Who writes (SH-10, SL-6, PD-1, AG-1).** Which kinds get You write / Autora writes? *Suggested: Documents, boards, Slides, Images, Music, Video and Games get it, enforced in the tools; Sheets and PDF don't.*
12. **Take control on native pieces (NA-4).** Leave Take control off photos, tables and boards? *Suggested: yes, both you and Autora can always change them.*
13. **More panels… (NA-11).** Remove it, so a piece's settings live only in its menu? *Suggested: yes.*
14. **Each media app's menu (MD-1).** Draft each app's menu from its current tool groups and check it with Brian one app at a time? *Suggested: yes.*
15. **Links (LK-7, Q13).** Merge the two "what accepts what" tables into one, refuse an impossible drop with a reason, and show a linked part as read-only in the receiver? *Suggested: yes.*

## Order of fixes

Easiest first, each one small and tested, in this pull request:

1. Stop offering Link to… where it does nothing (DO-3, PD-3), until links exist. **Fixed in 0.9.448.**
2. Take zoom out of the Documents launcher (MN-5, DO-5). **Fixed in 0.9.448.**
3. Save in the Documents default row (MN-9, DO-4). **Fixed in 0.9.448.**
4. Say which dropped files were not opened, and land app windows at the drop point (CV-15, CV-14). **Fixed in 0.9.449.**
5. The native menu closes on a resize (MN-7); the flowchart's exports run directly (NA-10). **Fixed in 0.9.450.**
6. "Saving…" and "Not saved" only (PC-6). **Fixed in 0.9.451.**
7. `panacea_look` reports links and flows (LK-13); a join stops when another file is loaded (LK-11); join unit tests (LK-15). **Fixed in 0.9.452.**
8. Lines quiet at rest (LK-8). **Fixed in 0.9.453.**
9. Native pieces lose their frame and standing grip (NA-1). **Fixed in 0.9.454.**
10. Double-click the name to maximise; the outline moves a piece (PC-5, PC-4). **Fixed in 0.9.455.** A maximised Pages, PDF or native piece now also leaves room for its name above it, which the board's edge used to cut off.
11. Focus outline when tabbing into a frame, polite announcements (PC-16, PC-15); shortcuts shown in native menus (PC-13). **Fixed in 0.9.456.**
12. Handbook lines and dead code (HB-1 to HB-6, CV-22, AG-6). **Handbook lines and stale comments fixed in 0.9.457.** The dead agent hand (AG-6) and the ghost offers (CV-22) were taken out in 0.9.471; the native document kind is left until Brian decides what happens to old ones.
13. Then the medium work, starting with what Brian asked for: Sheets and Slides brought to the Documents menu (SH-1
    and SH-2 fixed in 0.9.465, SL-1 and SL-5 in 0.9.466, then SL-2 onward; SH-6 and SH-8 fixed in 0.9.458, SH-9 in 0.9.459), and pins that survive a reload (MN-2, same browser in 0.9.463; across devices still open).
14. The rest of the easy gaps, in 0.9.471: the dock always there with Follow in it (CV-1, CV-2), no picker on a double-click (CV-6), Save and Load canvas in the menus (CV-10, NA-3), the hint on a phone (CV-19), names when zoomed far out (PC-2), dropped meshes open in 3D (MD-9), the dead panels deleted (MD-10), pins for the PDF's groups and menu bar (PD-5), the PDF's faded edges (MN-6) and Pages leaving greyed entries out (MN-4, in part). Then the dead agent hand (AG-6) and the ghost offers (CV-22). Left: CV-9 (waits on CV-8), the native document (CV-22, Brian's call), DO-6 (needs a browser), SH-4, NA-4 and NA-11 (Brian's calls).

Phone items in `Board.tsx`'s phone header (DO-7, NA-9) wait until PR 222 is merged.
