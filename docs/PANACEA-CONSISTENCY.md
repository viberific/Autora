# Panacea: usability and consistency pass

Written 2026-12-21 against main at `f7e8808` (0.9.509). It checks every kind of piece against `docs/PANACEA-SPEC.md`, using
**Documents** as the reference, because the person named it as the example to follow: a right-click menu that is
contextual, short and able to show more, and no other UI on the piece.

The person also gave a new rule for this pass, which the spec does not yet say (section 1):

> No UI on a piece except first-click UI: the file's name, **Close**, and in the header of every tool window **Save** (the
> file being worked on) and **Open** (another file). Close is buried in the menu today and has to be added.

This report is a companion to `docs/PANACEA-ASSESSMENT.md` (2026-12-12). That file checked the spec rule by rule and most of
its rows are now fixed. This pass asks a different question: **does every piece look and behave like Documents?** For the
most part the answer is no, even where the spec's letter is met. Every piece now has a menu, but there are three menu
implementations with two different shapes. Every piece has a File group, but there are ten hand-written copies of it, in
different orders, with different names and different entries.

## Status after 0.9.511

The person's answer (2026-12-21) was to write the header rule into the spec and build the changes. What was built:

| Done | What changed |
|---|---|
| D-1 to D-7 | In `docs/PANACEA-SPEC.md` (S-W2, S-W3, S-W8, S-M2, S-C1a, S-C3, and the log line of 2026-12-21). D-6 (the person checks the Games and Images menus as built) is still theirs. |
| HD-1 to HD-6, HA-1 to HA-4 | One handle (`PieceHandle.tsx`): name, Saving… / Not saved, the working pulse, **Open a file…** and **Save** for work kept as a file (`keptAsFile`, `src/lib/panacea/fileOrder.ts`), and **×** on every piece, asking first. The canvas pieces use the same handle with name and × only. 44px buttons on a touch screen. |
| FG-1 to FG-4, FG-6 to FG-9 | One File order (`FILE_ORDER`): Save, Open, New, Close · Undo, Redo, History · Rename, Duplicate, Link, Maximise · Export. Built by `fileGroup()` (`pieceMenu.tsx`) in every `BoardMenu` kind, and the same order in the frames' lists (`office/shim/rail.js`, `spectra-editor/src/autora/piece-menu.ts`). Undo and Redo grey instead of vanishing. Save canvas and Load canvas… left the pieces' File. Keys come from `shortcut()`. |
| MS-2 to MS-9, MS-11 | `BoardMenu` has the Documents shape: Ask, quick icons in a fixed order from per-kind defaults with Save, Undo and Redo last (`lastIcons`), a reason in each icon's tooltip, **All commands** (every group, nested) and **Autora** (Ask, You write, Take control). |
| WR-1, WR-2 | **You write** is one toggle in the Autora group of Music, Video, Images, Games and the board (`useWrites`, the per-chat switch the tools read). |
| CH-1, CH-2 | Explainers are windowless: no `cell-top`, no engine header; their Restart and Fix it are in their right-click menu. The old `pw-engine-head`, its pins and the `.pdf-bar` move handlers are deleted. |
| CH-9, CH-10, CH-11, CH-12 | Canvas menu: New (with **Control…** under Think & data), Open a file…, Paste, Save canvas, Put away, Removed, View; Load canvas… folded into Open a file…. Tidy is in View only. "Opening the canvas…". A widget's × puts it away (spec S-W8). |
| PH-2, PH-3 | Touch sizes for the header; `BoardMenu` does not close on blur on a touch screen. |
| DR-1 to DR-7 | `MEDIA-MENUS.md`, `GAPS.md` and the stale comments. |
| Section 9 | `tests/piece-menu-shape.test.ts` holds the File order and the Autora group for every kind; the UI tests drive the new shape through `tests/ui-menu-groups.ts`. |

Still open:

- **FG-5:** Duplicate for the media apps (Music, Video, Images, Games, 3D) needs a server route to copy each. Their File groups
  leave it out until then. (New is there since 0.9.513; History is one list for every piece that keeps a log, CH-8. A game keeps
  none, so it has no History.)
- **CH-3:** the "N picked · Group · Put away" bar for several panels is gone since 0.9.559: its entries are in the menu of any of the picked panels.
- **CH-4 and PH-1:** the "⋯" on a picked panel or board card is still a finger's way into the menu; long press there is
  not built.
- **CH-7 and PH-4:** not looked at in a browser by a person or on a real phone. (CH-6 was, 2026-12-23: nothing of GDevelop's own
  toolbar or tabs shows on a game, on a computer or a phone.)

## How it was checked

- The code itself, at the file and line given in each row. Where a comment disagrees with the code, the code was believed.
- Every kind: Documents, Sheets, Slides (`office/shim/rail.js`), PDF (`spectra-editor/src/autora/piece*.ts*`), Music, Video,
  Games, 3D, Images, Phone, Apps, Web (each `src/components/*Window.tsx`, `AppPreview.tsx`, `ScreencastCell.tsx`), Explainers
  (`WidgetCell.tsx`), the canvas's own pieces (photo, table, board, flowchart: `SurfaceMenu.tsx`, `BoardView.tsx`), widgets
  (`PanelCard.tsx`), the handle (`PieceHandle.tsx`), the canvas menu and the dock (`Board.tsx`).
- **Not seen in a browser or on a phone.** The embedded editors are fetched at build time and are not in a checkout, so
  anything that depends on what an engine draws by itself is marked *verify*.

Sizes: **S** is an hour or two, **M** about a day, **L** several days. **Decision** marks a row that needs the person's word.

---

## Summary

| Area | Findings | What it comes to |
|---|---|---|
| 1. The header: name, Save, Open, Close | 6 | No piece has Close, Save or Open in its header. The spec puts them in the menu, so the spec changes first (decision). Cheap to build: every piece already answers `save`, `load` and `close`. |
| 2. One menu, one shape | 11 | Documents and PDF show Ask, ten fixed icons, **All commands ›** and **Autora ›**. Every other kind (nine apps and the canvas's pieces) uses `BoardMenu`, which lists every group at the root, shows 4 to 6 icons that change places, and has no Autora group, no group pins and no reason dots. |
| 3. The File group | 9 | Ten hand-written copies, in at least six orders. Names differ (Close / Remove, Open a file… / Load canvas…, Maximise / Full screen). Save, Undo and Redo vanish in some kinds instead of greying. Duplicate, History and New are missing from every media app. In Documents, Close is the 15th of 15 entries. |
| 4. Chrome still on the canvas | 12 | Explainers still have **two** title bars. Panels and board cards keep "⋯" buttons. A panel selection gets a floating toolbar. Video's timeline row and Office's History list are their own chrome. The canvas menu has entries the spec does not list. |
| 5. The handle itself | 4 | Two copies of the handle. The canvas pieces' copy lacks the menu key, Saving… / Not saved and the working pulse. |
| 6. Who writes (S-G1) | 2 | Music, Video, Images and Games enforce You write in the tools, but none of their menus offers the switch, so the person can only set it by asking in the chat. |
| 7. Phone | 4 | Panels and cards still use "⋯" instead of a long press. Header buttons need touch sizes. Nothing has been tried on a real phone. |
| 8. Docs and comments that have drifted | 7 | `MEDIA-MENUS.md`, `GAPS.md`, stale comments in `BoardMenu.tsx`, `Summon.tsx` and `Board.tsx`. |

**The short version:** making every piece like Documents takes four pieces of shared code, not changes to each window one by one:

1. **One header** (`PieceHandle`) with name, state, Open, Save and Close, used by every kind.
2. **One File group**, built in one place and in one order (`fileGroup()`), which every menu uses.
3. **`BoardMenu` given the Documents shape:** groups nested under All commands, ten fixed icons from per-kind defaults,
   reason dots, group pins and an Autora group.
4. **Explainers made a piece**, after which the old title-bar code can be deleted.

---

## 1. The header: name, Save, Open, Close (the person's new rule)

### What the spec says now, and what changes

- **S-W2** (the handle) holds the name, Saving… / Not saved and the node. **S-W3** puts Load, Save and Close in the menu
  (Save in the icon row; Load and Close in File). The person's rule moves **Open, Save and Close into the header** as well.
- Only the person changes the spec (CLAUDE.md). **Decision D-1** below is the proposed wording. Nothing in this section
  should be built before the person approves it.

### Findings

| # | Rule | Today | Change | Size |
|---|---|---|---|---|
| HD-1 | new rule, S-W8 | No piece has a Close in its header. In Documents, Close is the **last of 15 entries** in File (`rail.js:1880`: Save, Undo, Redo, Rename, New, Duplicate, Link to…, Open a file…, History, Download .docx, Save as PDF, Take control, Maximise, Page view, Close). That makes it two levels deep (All commands › File › Close) and at the bottom. Only Explainers have an × in a header, and that is the old title bar (§4, CH-1). | A **×** at the right end of the header on every piece. It runs `pieceAction(key, "close")`, which `Board.tsx:1707` already handles with the save-aware question (`closeAsking`, S-W8). | S |
| HD-2 | new rule, S-W3 | Save is in the menu only: in the icon row (Documents, PDF, Sheets, Slides) or in File. For Video it appears only once the project has a name (`OpenCutWindow.tsx:350`), for 3D only once there is a shape (`CadWindow.tsx:361`), and for Images only with a picture (`PhotoWindow.tsx:380`). | A **Save** icon in the header of every piece that has a file: Documents, Sheets, Slides, PDF, Music, Video, Games, 3D, Images. It calls `pieceAction(key, "save")`, which every one of them already handles (`OfficeWindow`, `SpectraWindow`, `StudioWindow`, `OpenCutWindow`, `GameWindow`, `CadWindow`, `PhotoWindow`). It is quiet when everything is saved and accented when there is something unsaved, with the existing "Not saved" beside it. | S |
| HD-3 | new rule | Open is "Open a file…" in File (rail.js; all media) and "Load canvas…" for the canvas's pieces. | An **Open** icon (folder) in the same header, calling `pieceAction(key, "load")`. Every app that has Save already handles it. In Documents it opens the existing chooser, which takes a PDF too (S-D4). | S |
| HD-4 | S-W2 | Pieces that have no file still need a consistent header: Phone, Apps, Web, Explainers and widgets. The canvas's own pieces (photo, table, board) are kept with the canvas, so "Save" for them today means **Save canvas** (`SurfaceMenu.tsx:179`). | Header = name + **×** only for Phone, Apps, Web and Explainers. **Decision D-2:** for photo, table and board, either name + × only (they save silently with the canvas, S-W5), or Save/Open meaning Export/replace the picture or rows. Recommended: name + × only, because a Save that saves the whole canvas would mislead. | S |
| HD-5 | S-W2, S-Y1 | The handle shows only on hover, focus or pick. That is the right rule for "nothing at rest", but `intent/2026-11-22-one-header-one-menu.md` (finding 5) already found hover-only controls hard to find. | Keep hover/focus/pick. Once the header has buttons in it, it **stays while the piece is picked** (as it does now) and on a phone **shows on a tap** (S-F3). Each button needs a name and tooltip with its shortcut ("Save · Ctrl+S", "Close"), focus with Tab, and at least 32px (44px on touch). | S |
| HD-6 | S-G4, S-G5, S-T7 | `server/handbook.ts` describes the handle as "its name" in each window's entry (`:104`, `:150`, `:192`, `:196`, `:255`, `:304`, `:369`, `:399`). | Every one of those lines, `tests/handbook.test.ts`, and Learn targets for the three buttons (the agent can then teach "press Save in the header"). | S |

### How to build it (one change, every kind)

- `PieceHandle` (`src/components/panacea/PieceHandle.tsx:30`) gets three optional buttons. Which ones show comes from the
  piece's status (`setPieceStatus(key, { canSave, canOpen })`, set by each window next to the `name`/`saving`/`unsaved` it
  already publishes). This needs no new routes. Every window already listens for `save` and `load` through
  `onPieceAction`, and the board handles `close`.
- `SurfaceHandle` (same file, `:118`) is merged into `PieceHandle` (see §5, HA-1), so the canvas's own pieces get the same
  header, with only × by D-2.
- The ×'s look is the shared round close (`.btn-x`, commit `b1f88b2`), so it matches the rest of the app.
- Close and Save **stay in the menu too** (S-P7: nothing lost; the keyboard and Learn reach them there). Close moves up in
  File (§3, FG-2).
- Tests: extend `tests/ui-panacea-board.test.ts`'s "every kind on the board" walk. For each kind: hover shows the header,
  the × asks before closing, Save runs the window's save, Open opens the chooser, and every control is named.

---

## 2. One menu, one shape

Documents is the reference. Its menu (`office/shim/rail.js` `openPieceMenu`, `:2310`) opens with:

1. **Ask Autora**, a launcher field with the caret in it;
2. **ten icons in two fixed rows of five**: pins, then the kind's ten defaults (`PIECE_DEFAULT`, `:1889`), then what is
   used often. Each has a reason dot (`pm-why`, `:2535`), and a greyed one is passed over;
3. **All commands ›**, under which every group nests (`pieceRootGroups`, `:2055`), with a long group split by tab and
   **Reset quick icons** at its foot;
4. **Autora ›**.

The PDF menu copies that shape (since 0.9.513 it is the same menu, `src/frames/menu.ts`). **Everything else uses
`src/components/panacea/BoardMenu.tsx`**, which does not: Music, Video, Games, 3D, Images, Phone, Apps, Web, photo, table,
board and flowchart, about two-thirds of Panacea.

| # | Rule | Today | Change | Size |
|---|---|---|---|---|
| MS-1 | S-M7 | Two menu implementations (three until 0.9.513): `src/frames/menu.ts` (Documents, Sheets, Slides, PDF) and `BoardMenu.tsx` (the rest), plus the canvas menu. Their code is not shared. | Keep three where frames force it (a sandboxed frame cannot render a React component from the page), but give them **one spec in code**: a shared module, `src/lib/panacea/pieceMenu.ts`, holding the root shape, the slot rule, the File order and the labels. `rail.js` and `piece-menu.ts` mirror it, and a test compares them (§9). | M |
| MS-2 | S-M2 | `BoardMenu` shows an **"All commands" heading and every group straight under it at the root** (`BoardMenu.tsx:331-351`). Music's root, for example, lists Track, Clip, Notes, Song, Playback, View and File one after another. The Documents root is Ask + icons + two rows. | `BoardMenu` nests the groups under one **All commands ›** row and adds **Autora ›** beside it, as `pieceRootGroups` does. The canvas menu (which has no icons) keeps its flat list. | S |
| MS-3 | S-M2, S-M2a | Ten fixed slots in Documents, PDF, Sheets and Slides. Elsewhere: Games and Images cut the row to **6** (`GameWindow.tsx:315`, `PhotoWindow.tsx:393`), 3D to **4 chosen by the frame + Save + Undo** (`CadWindow.tsx:351-353`), Phone 4, and the canvas's pieces up to 6 with Maximise always last (`SurfaceMenu.tsx:149`). | Every kind declares **ten defaults**, like `PIECE_DEFAULT`, and `BoardMenu` fills pins → defaults → used often, up to ten, the same as `pieceRow` (`rail.js:1966`). | M |
| MS-4 | S-M2a ("nothing moves under the person's hand") | Several rows are built from what is picked, so icons change places: in Images, Crop becomes Deselect when there is a selection, and Save becomes Undo once there is a step (`PhotoWindow.tsx:345-353`); 3D's first four are "the frame's choice for what is picked" (`CadWindow.tsx:340-351`); Music adds Duplicate for a picked clip (`StudioWindow.tsx:420`). | Fixed defaults hold their slots. A default that cannot be used now is passed over without moving the others, as in Documents. Context only fills **empty** slots after the defaults. | M |
| MS-5 | S-M2b | Office and PDF draw a reason dot on each icon (pinned / used / default). `BoardMenu` puts the reason only in the tooltip text and has no dot (`BoardMenu.tsx:313`). The Office dot colours are literal hex (`rail.js:2670`: `#22d3ee`, `#f5b85a`, `#34d399`). | Same dot in `BoardMenu`. Dot colours from tokens (`--accent`, status colours), passed into frames like the other `--autora-*` values. | S |
| MS-6 | S-M5 | Office and PDF groups have pins (a pinned group is an icon that opens the menu at it: `rail.js:1968, 2374`). `BoardMenu` pins entries only, not groups. | Group pins in `BoardMenu`. | S |
| MS-7 | S-M5 | The reset is **"Reset quick icons"** at the foot of All commands in Office (`rail.js:2406`), and **"Reset pins"** added as a root entry in `BoardMenu` (`:264`). | One name ("Reset quick icons"), one place (foot of All commands). | S |
| MS-8 | S-M2, S-K1 | The **Autora** group: Documents has *You write* (`:1881`); Sheets has *Ask* (`:1854`); Slides has *Ask, You write* (`:1868`); PDF has *Ask*; no `BoardMenu` kind has an Autora group (a board's who-writes is an icon, `SurfaceMenu.tsx:140`). | One Autora group everywhere: **Ask Autora about this** (puts the caret in the field), **You write / Autora writes** where S-G1 applies (§6), **Take control / Hand back** where the kind has it (moved out of File, FG-6), and **History** (S-G7) once each kind has one. | S |
| MS-9 | S-M6 | Documents leaves out greyed entries except Undo and Redo, which stay greyed in File (`KEEP_GREYED`, `:1937`). Sheets and Slides keep greyed entries (`applies`, `:1938`, is Documents-only). The media apps drop Undo and Redo altogether when there is nothing to undo. | One rule for every kind: hide what does not apply, **except Save, Undo and Redo**, which always show in File, greyed when unusable. | S |
| MS-10 | S-M9 | Ask is consistent (the same placeholder, Enter runs the best match, the last row asks). But each window sends the ask its own way: Video posts `[Autora Video: name] …` with `fromDoc` (`OpenCutWindow.tsx:362-371`); the canvas's pieces use `api.ask` with a fake panel (`SurfaceMenu.tsx:187`). | One `askAbout(pieceKey, text, selection)` helper that every menu calls, so the agent gets the same shape of message from every piece (S-G2). | S |
| MS-11 | S-M7 | Stale comments in `BoardMenu.tsx`: "the oldest pin goes past **six**" (`:107`, the code keeps ten) and "a finger gets it from the **"⋯"**" (`:83`; a long press opens it now). | Fix with MS-2. | S |

---

## 3. The File group: same entries, same order, same names

What each kind's File group holds today, in order. `*` = only shown sometimes.

| Kind | File group today | Source |
|---|---|---|
| Documents | Save, Undo, Redo, Rename, New document, Duplicate, Link to…\*, Open a file…, History, Download .docx, Save as PDF, Take control, Maximise, Page view\* (phone), Close | `rail.js:1880` |
| Sheets | as Documents, + Link B2:D9 to…\* | `rail.js:1853` |
| Slides | as Documents, + Print…, Export as images… | `rail.js:1867` |
| PDF | Save, Save as, Open, Rename, Download, Duplicate, History, Export, Undo, Redo, Take control, Maximise, Close | `piece-menu.ts:72` |
| Music | Save, Undo\*, Redo\*, Rename, Link to…\*, Open a file…, Export audio (.wav)\*, Maximise, Close | `StudioWindow.tsx:502` |
| Video | Save\* (once named), Undo, Redo, Rename, Link to…\*, Open a file…, Settings, Export, Shortcuts, Take control, Maximise, Close | `OpenCutWindow.tsx:349` |
| Games | Save\*, Undo\*, Redo\*, Rename, Link to…\*, Open a file…, Export web game\*, Maximise / **Full screen** (phone), Close | `GameWindow.tsx:301` |
| 3D | Save\* (once there is a shape), Undo, Redo, Rename, Link to…\*, Open a file…, Export…, Clear, Maximise, Close | `CadWindow.tsx:360` |
| Images | Save\*, Undo\*, Redo\*, Rename, Link to…\*, Open a file…, Downloads…, Maximise / **Full screen**, Close | `PhotoWindow.tsx:379` |
| Phone | Take control, Link to…\*, Maximise / Full screen, Close (**no Rename**) | `PhoneWindow.tsx:163` |
| Apps | Take control, Rename, Link to…\*, Maximise, Close (History is a separate **Versions** group) | `AppPreview.tsx:681-691` |
| Web | Take control\*, Stop the agent\*, Rename, Link to…\*, Maximise, Close | `ScreencastCell.tsx:869` |
| Photo, table, board | Undo *step*\*, Redo *step*\*, **Save canvas**, **Load canvas…**, Link to…\*, Rename, Duplicate, Maximise, **Remove** (and Send to as a separate group) | `SurfaceMenu.tsx:175-186` |

| # | Rule | Problem | Change | Size |
|---|---|---|---|---|
| FG-1 | S-M7, S-W3 | Ten hand-written copies (the eight windows above, `SurfaceMenu`, and the three frame lists), each with its own conditions and icons. A change to one never reaches the rest. That is how Phone lost Rename and the media apps lost Duplicate. | One builder, `fileGroup(key, caps)` in `src/lib/panacea/fileMenu.ts`, takes what the piece can do (`save`, `open`, `new`, `duplicate`, `history`, `exports[]`, `link`, `control`) and returns the entries in the canonical order. Every `BoardMenu` window calls it. `rail.js` and `piece-menu.ts` keep the same order as a constant, checked by a test. | M |
| FG-2 | S-W3, the person's rule | The order differs from kind to kind. In Documents, Close comes 15th of 15. | **One order everywhere, in four short blocks with separators:** ① *Save · Open a file… · New · Close* (the file blocks, mirroring the header) ② *Undo · Redo · History* ③ *Rename · Duplicate · Link to… · Maximise* ④ *Download / Export… · Save as PDF · Print…*. Take control moves to Autora (FG-6); Page view (phone) goes to ③. | S |
| FG-3 | S-W3, S-M2b | Save, Undo and Redo should always be in File. Today they are hidden in Video (until named), 3D (until a shape), Images, Games and Music (when there is nothing to undo). | Always present; greyed when they cannot run (MS-9). A Save that cannot run yet ("name the project first") says why on hover. | S |
| FG-4 | S-W8, one vocabulary | **Close** everywhere except the canvas's pieces, which say **Remove** (`SurfaceMenu.tsx:185`). **Open a file…** in apps, **Load canvas…** on canvas pieces, **Open file…** in the canvas menu (`Board.tsx:2055`). **Maximise** vs **Full screen** on a phone (Games, Images, Phone, but not Documents, Video or Music). **Download** vs **Export** vs **Downloads…**. | One word for each: **Close**, **Open a file…**, **Maximise** (a phone's Maximise *is* full screen, S-F7), **Download** for a copy of the file as it is and **Export…** for a different format. | S |
| FG-5 | S-W6, `docs/MEDIA-MENUS.md` (frame of every menu) | Every media app lacks **Duplicate**, **History** and **New**. MEDIA-MENUS.md's own frame says File holds "Save, Undo, Redo, Rename, Duplicate, History, Download or Export, Maximise, Close". Phone lacks **Rename**. Apps has History, but under "Versions". | Duplicate and New for Music, Video, Games, 3D and Images (each desk needs a copy route: M). History (S-G7): reuse the Office/PDF versions list (CH-8) where a desk keeps versions, otherwise leave it out until one does. Rename for Phone. Apps' Versions moves into File as History. | M–L |
| FG-6 | S-W6 | **Take control** sits in File in Documents, PDF, Video, Apps, Web and Phone, and is also an icon in Phone. It is about who is working, not about the file. | Move it to the **Autora** group (MS-8), beside You write. | S |
| FG-7 | S-W3 | For the canvas's own pieces, **Save canvas** saves every piece, not this one, and **Load canvas…** replaces the whole canvas. Both are canvas actions that look like piece actions. | Take them out of a piece's File. They are in the canvas menu already (S-C3c). Follows D-2. | S |
| FG-8 | S-S4 | Shortcuts are missing or differ: Rename shows `F2` in most kinds, `shortcut("rename")` in Music and the canvas pieces, and none in Apps and Web. Redo in Images is a literal `"Ctrl+Shift+Z"` (`PhotoWindow.tsx:382`); elsewhere it is `shortcut("redo")`. | The builder sets the keys from `shortcut()` for every entry. | S |
| FG-9 | S-M2 | The File group's icon is `IconFolder` everywhere except Apps and Web (`IconFile`). | Builder (FG-1). | S |

---

## 4. Chrome still standing on the canvas (S-W1, S-P2, S-P3)

| # | Rule | Today | Change | Size |
|---|---|---|---|---|
| CH-1 | S-W1, S-X8 | **Explainers still have two title bars.** `widget` is not in `WINDOWLESS` (`Board.tsx:102, 105`), so the board draws its old `pw-engine-head` (icon, title, Maximise, a **"Pin"/"Unpin" word button**, ×: `Board.tsx:1913-1925`). Inside it, `WidgetCell` draws its own `cell-top` (mark, title, 3D chip, Restart: `WidgetCell.tsx:184-201`). This is the only kind left with a title bar. | Add `widget` to both sets. `WidgetCell` with `fill` draws no `cell-top`. Restart, Fix it (when it has errors), Maximise and Close go into a `BoardMenu` (right-click or long press on the explainer, its header, Shift+F10). The errors line stays as a transient status. Handbook entry for Explainers. | M |
| CH-2 | S-X8 | Once CH-1 is done no kind uses the old header, but its code is live: the `pw-engine-head` branch and the Pin/Unpin state (`Board.tsx:1913-1925`, `enginePins`), the `.pdf-bar`/`.app-bar` move handlers (`:1454-1463`, `:1903`) and the name read from `.pdf-bar` (`:2233-2235`). | Delete them, and the `.pdf-bar` rules in `src/styles/15-app-window.css`, `16-pdf-window.css`, `18-panacea.css`, `19-phone-tools.css` and `21-touch.css` that only served it (check each for a remaining user first). | S |
| CH-3 | S-C5a, S-P3 | Picking several panels brings up a floating toolbar, "N picked · Group · Put away" (`PanaceaWindow.tsx:896-902`). Pieces picked together already use a right-click menu (CV-13). | Same for panels: those entries go into the selection's right-click menu, and the bar goes. | S |
| CH-4 | S-M1, S-X7 | **"⋯" buttons** still appear on a picked panel (`PanelCard.tsx:86`) and a picked board card (`BoardView.tsx:350`), as a second, visible way into the menu. Documents has none. | Long press opens the menu on panels and cards (as on pieces), and the "⋯" go. The panel's comment "A finger held picks it, and the ⋯ on it offers the menu" (`:63`) is the retired rule S-X7 replaced. | M |
| CH-5 | S-W1, S-W9 | Video: the OpenCut timeline's own tool row (curves, scenes, zoom slider) still stands on the piece (assessment MD-4: "Still there"). *Verify* in a browser. | Its commands go into the Video menu's View / Timeline group; the zoom slider gives way to Ctrl+wheel (S-M10). **Done 0.9.513:** the row is gone; Scenes and Ease between keyframes… are in the menu, Ctrl+= and Ctrl+- zoom (`opencut-editor/src/autora/piece.tsx`; `tests/ui-video-parts.test.ts`). | M |
| CH-6 | S-W1 | Games: GDevelop's own menus on its lists and rules sheet stay (MD-5). *Verify* that nothing else of GDevelop's chrome (its toolbar, its scene tabs) shows on the piece. | Record in the handbook what is GDevelop's and kept. | S |
| CH-7 | S-W1 | Images: the editor's sheets (Layers and others) open over the picture with their own Close (MD-7). That is chrome on request, which is allowed, but each sheet's Close and title are drawn by egui. *Verify* they match S-W9. | Check the look; otherwise none. | S |
| CH-8 | S-W9, one vocabulary | History in Documents and PDF is a list across the top of the piece, with its own **"Close" pill** (`OfficeWindow.tsx:503-516`, and a copy in `SpectraWindow.tsx:330-345`). Two copies, one look of their own, and none for the other kinds. | One `HistoryPopover` component (opened from the menu entry, closing like a menu, S-M4), used by every kind that keeps versions (FG-5). | M |
| CH-9 | S-C3 | The canvas menu has **New, Open file…, Paste, Load canvas…, Save canvas, Put away (n), Removed (n), Add piece…, View** (`Board.tsx:2043-2070`). The spec lists New, Open file…, Paste, View. **"Add piece…"** actually opens the panel library (the "summon" picker, `Summon.tsx`), which makes a control, not a piece. "Piece" means a piece of work everywhere else. | **Decision D-3:** (a) rename it "Add a control…" (S-A3: a control when asked) and put it under New › Think & data; (b) fold Load canvas… into Open file… (it already opens a `.panacea.json`); (c) keep Save canvas, Put away and Removed only while they apply, as now. | S |
| CH-10 | S-C1a | The dock has **Tidy** as well as the pieces, Zoom out, Show all work and Follow (`Board.tsx:2174`), and the canvas menu's View also has Tidy. The spec's dock does not list Tidy. | **Decision D-4:** keep Tidy in View only (it is a choice, not navigation), or add it to S-C1a. Recommended: View only. | S |
| CH-11 | the "no plumbing" rule (CLAUDE.md) | The canvas header says **"Loading native work…"** (`PanaceaWindow.tsx:843`). The kinds' descriptions in `WORKSPACE_MODES` still talk about retired things: "native documents", "Panels adapt to the canvas selection", "use the canvas for adaptive image controls" (`src/lib/workspace.ts:6, 12`). | "Opening the canvas…". Rewrite the descriptions to match the pieces as they are (and check where they are shown). | S |
| CH-12 | S-W8 | A widget's × "puts away" without asking (`PanelCard.tsx:88`). The 2026-12-12 assessment accepted this because Put away can be undone. The spec says Close always asks, widgets included. | **Decision D-5:** either the spec says "a widget's × puts it away (Put away in the canvas menu brings it back)", or the × asks. Recommended: amend the spec, since asking for something recoverable is friction. | S |

---

## 5. The handle itself (S-W2)

| # | Rule | Today | Change | Size |
|---|---|---|---|---|
| HA-1 | S-W9 (one style for every kind) | Two components: `PieceHandle` (apps) and `SurfaceHandle` (photo, table, board) (`PieceHandle.tsx:30, 118`). They have drifted apart. | One `PieceHandle`, with a `meta` slot for the canvas pieces' size or rows. | S |
| HA-2 | S-M1, S-Y1 | The menu key and Shift+F10 on the name open the menu in `PieceHandle` (`:94`) but not in `SurfaceHandle` (`:160`). | Comes with HA-1. | S |
| HA-3 | S-G8, S-W5 | `SurfaceHandle` has no "Saving…" / "Not saved" and no working pulse, so the agent editing a board shows no pulse on it (PC-3 is wired for app pieces only). | Comes with HA-1. The canvas pieces' save state is the canvas's, so it is shown when the canvas save fails. | S |
| HA-4 | S-W2 | The node (side dots) is outside the handle (correct, S-L1). But `PieceHandle` is still given `node={null}` (`Board.tsx:1904`), a leftover prop. | Remove the prop. | S |

---

## 6. Who writes (S-G1)

| # | Rule | Today | Change | Size |
|---|---|---|---|---|
| WR-1 | S-G1, S-W6 | Music, Video, Images and Games enforce You write in the tools (`server/writes.ts`, set with `writes` on `studio_song`, `video_edit`, `photo_edit`, `game_edit`), but **none of their menus offers the switch**. The only way to set it is to say so in the chat. No `*Window.tsx` mentions "You write". | **You write / Autora writes** in each one's Autora group (MS-8). The window sends it to the same per-chat switch the tools read. Handbook entries say where it is. | M |
| WR-2 | S-G1 | Where it does exist, it looks different: an icon whose label is a sentence ("Autora writes: press to write them yourself", `SurfaceMenu.tsx:140`) on a board; a toggle entry "You write" in Documents and Slides. | One toggle entry, **You write** (on/off), in the Autora group, the same everywhere. | S |

---

## 7. Phone

| # | Rule | Today | Change | Size |
|---|---|---|---|---|
| PH-1 | S-M1, S-X7 | Panels and board cards still use "⋯" rather than a long press (CH-4). | As CH-4. | M |
| PH-2 | the person's rule, S-F3 | The new header buttons need touch sizes (44px) and must show when a piece is tapped. On a phone, a maximised piece has the whole screen (S-F7), so the header must not cover its first line. | Layout and test at 390px. | S |
| PH-3 | S-F2 | `BoardMenu` closes on `window.blur` (`BoardMenu.tsx:183`). Office's menu deliberately does not on touch screens (`pmTouch`, `rail.js:2025`), because the keyboard or the app switcher takes focus. *Verify* that `BoardMenu` does not close itself when the Ask field brings up the keyboard on some phones. | Skip the blur close on a coarse pointer, as Office does. | S |
| PH-4 | section 11 | **None of the phone work has been tried on a real phone** (GAPS.md, every chat). | One pass on a real iPhone and Android with the list in `GAPS.md` ("Suggested order"). | M |

---

## 8. Docs and comments that have drifted

| # | Where | Says | The code / the fix |
|---|---|---|---|
| DR-1 | `docs/MEDIA-MENUS.md:5-7` | Games and Images "keep [their] rail and bars until [their] menu is agreed"; each app's menu is "checked with Brian one app at a time". | Both were converted in 0.9.505. **Decision D-6:** the person checks the Games and Images menus as built (answer 14 asked for that check before conversion). |
| DR-2 | `docs/MEDIA-MENUS.md:13-17` | Every menu has Send to…, File with Duplicate and History, Autora (who makes it), All commands. | None of the converted apps has all of them (§2, §3, §6). Either the code catches up (recommended) or the doc changes. |
| DR-3 | `GAPS.md` | Lists MD-6 3D as "Hard" and open under "Media and builder apps as pieces". | It was done in 0.9.489. Point GAPS.md at this report for what is open. |
| DR-4 | `BoardMenu.tsx:83, 107` | "a finger gets it from the "⋯""; "the oldest pin goes past six". | MS-11. |
| DR-5 | `Summon.tsx:33` | The picker is "what the person gets by double-clicking the grid". | A double-click does nothing now (CV-6). |
| DR-6 | `Board.tsx:112-113` | "Panels move by their title bars". | Panels move by their name line. (`/` still summons the picker, `PanaceaWindow.tsx:780`; it goes with D-3 if the picker moves into New.) |
| DR-7 | `PanelCard.tsx:63` | "A finger held picks it, and the "⋯" on it offers the menu (lib/touchSelect.ts)". | The retired rule (S-X7). |

---

## 9. Tests that keep it consistent

Consistency drifts back unless a test holds it. Add:

- **`tests/piece-menu-shape.test.ts`** (unit, no browser): for every kind, build its menu with representative state (`fileGroup`
  for the BoardMenu kinds; the exported `DOC_GROUPS`/`SHEET_GROUPS`/`SLIDE_GROUPS` order from `rail.js` and `PDF_GROUPS` from
  `piece-menu.ts`) and assert: File's entries are in the canonical order; Save, Undo, Redo and Close are present; labels come
  from the shared vocabulary (no "Remove", no "Load canvas…" on a piece, no "Full screen"); an Autora group exists; there
  are ten defaults.
- **Extend `tests/ui-panacea-board.test.ts`'s "every kind" walk**: the menu root is Ask + icons + All commands + Autora; the
  icon row has ten slots; the header shows name, Open, Save, × for file kinds and name + × for the rest; × asks; no
  `.pw-engine-head` anywhere (this catches CH-1).
- `tests/handbook.test.ts` for each handbook line touched (HD-6, CH-1, WR-1).

---

## 10. Decisions for the person

1. **D-1, the header (S-W2, S-W3).** Proposed spec wording:
   > **S-W2.** The handle appears when the piece is hovered, focused or picked (tapped on a phone) and goes when it is not.
   > It is one slim pill just outside the piece's top-left corner holding the **name** (click to rename; double-click to
   > maximise), a quiet **Saving… / Not saved** when there is one to say, and, for work kept as a file, **Open** and
   > **Save**; and **Close** (×) on every piece. These are the only controls a piece shows at rest or on hover.
   > **S-W3.** Undo, Redo, Rename, Maximise, Duplicate, History, Link to… and Export are in the piece's right-click menu and
   > are shortcuts. Save, Open and Close are in the header and also in the menu's File group, first, so nothing is lost
   > (S-P7).

   *Suggested: yes.*
2. **D-2, canvas pieces' header.** Photo, table and board get name + × only (they are kept with the canvas), and Save
   canvas / Load canvas… leave their File groups. *Suggested: yes.*
3. **D-3, canvas menu.** Rename "Add piece…" to "Add a control…" under New › Think & data, and fold Load canvas… into
   Open file…. *Suggested: yes.*
4. **D-4, Tidy.** In the canvas menu's View only, not the dock. *Suggested: yes.*
5. **D-5, a widget's ×.** It puts the widget away without asking (it can be brought back), and the spec says so.
   *Suggested: yes.*
6. **D-6, Games and Images menus.** Check them as built (`docs/MEDIA-MENUS.md`), as answer 14 asked.
7. **D-7, one File order.** The four blocks in FG-2. *Suggested: yes.*

---

## 11. Order of work

Each step is one area, finished and tested before the next. Every step that touches the container bumps the version and
rewrites `releaseNotes` (CLAUDE.md), and changes the handbook with the screen.

1. **The person's decisions** D-1 to D-7, and the spec log line for each.
2. **The header** (HD-1 to HD-6, HA-1 to HA-4): one `PieceHandle` with Open, Save, ×, for every kind at once. *S–M.*
3. **One File group** (FG-1 to FG-4, FG-6 to FG-9): `fileGroup()`, the canonical order and vocabulary, the frames' lists
   aligned, and the shape test. *M.*
4. **BoardMenu gets the Documents shape** (MS-2 to MS-9, MS-11): nested groups, ten fixed slots with per-kind defaults,
   reason dots, group pins, an Autora group, the greyed-entry rule. *M.*
5. **Who writes** in Music, Video, Images and Games (WR-1, WR-2). *M.*
6. **Explainers become a piece** and the old title-bar code goes (CH-1, CH-2). *M.*
7. **Clutter**: the panel selection bar, "⋯" buttons and long press (CH-3, CH-4, PH-1), the canvas menu and dock
   (CH-9, CH-10), the wording (CH-11), stale comments (DR-4 to DR-7). *S–M.*
8. **The missing File entries** for media apps: Duplicate, New, History (FG-5, CH-8). *M–L.*
9. **In a browser and on a real phone**: Video's timeline row, GDevelop's and egui's chrome (CH-5 to CH-7), and the phone
   checks (PH-2 to PH-4).
10. **Docs**: MEDIA-MENUS.md and GAPS.md brought up to date (DR-1 to DR-3).
