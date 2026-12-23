# Panacea

**Panacea is the single workspace for all creative and productivity work.** Documents, spreadsheets, presentations,
PDFs, images, video, music, 3D, games, apps, browsing and interactive explainers are integrated capabilities inside it,
not standalone applications. The existing engines remain: removing their separate application chrome must not remove
their editing, import, export, agent or live-hand abilities.

**New** in the canvas's right-click menu starts blank work without a message. **All work lives in one spatial scene**: native images, data,
documents and boards, plus every retained engine's real work card, inside the same Board and camera. There are no
Panacea/Music tabs, no work-mode combobox and no nested canvas application. The **icon dock at the canvas's top right** jumps the
camera to actual existing work; **Zoom out** reduces magnification; **Show all work [ ]** fits every native and hosted
surface without hiding any of them; **Maximise** (or **Restore**) is for the piece in hand. While a piece is maximised the dock is
tucked behind the right edge. Hosted card headers can be dragged and pinned. **Follow** may move the camera to
the agent's work, but never while the person is typing, dragging, pinned or holding a manual camera position.
Every opened engine stays mounted when the camera changes, so a jump is not a reload and cannot discard unsaved
editor state. Web remains a real work surface; Activity is not a separate card. The Tools page
presents Panacea with capability configuration, not separate applications.

On a desktop the conversation is set into the left of the page (S-C3d, the person's decision of 2026-12-22): a column from the header
to the foot, as wide as reads well (360 px on a laptop, up to 480 on a large screen) until its right edge is pulled (**Resize the
conversation**, 340 to 720 px and never more than half of the page; a double click puts it back). The canvas has everything beside it and
nothing of it is under the conversation, so a maximised piece fills that area whatever has been said or pulled. A tablet held upright has
no room for two columns: there it stands along the foot and its top edge is pulled.
On a phone it is a glass sheet floating over the foot of the canvas, which runs on under it and is never resized by it. The original composer, **Ask Autora**, is at its foot, retaining work mode, speech, attachments, notebooks, artifacts
and Send/Stop; Enter sends and Shift+Enter writes a line (on a phone's keyboard Enter is a new line and the arrow sends).
The **TODO list is attached above the entry**. Messages are individual bubbles above it, and older bubbles fade at the top edge.
A desktop's conversation is never retracted; a phone's sheet retracts to its entry strip and keeps the mounted complete history. Questions and permissions
remain immediately actionable. All tool/output/file activity is in the bubbles, **contracted by default** until
expanded, including live and failed console work. Activity is not a second world surface.

Canvas fitting waits until the surface is actually visible (hidden engines have no usable viewport), observes phone /
desktop resizing, and calculates reveals from model coordinates rather than animated rectangles. **Show all work**
frames every native surface, its controls and hosted engine cards without relocating any of them. On a phone the jump, zoom-out and show-all buttons are folded into one small button until tapped. The to-do card is the top of the message box, edge to edge; its tick, strike-through and self-opening are drawn only for someone watching (on the chat page, in the app, after the chat has finished loading), and otherwise a finished task is simply ticked. Automatic pan and control revelation pause while
the person is typing or dragging; pinned panels are not auto-revealed or shifted to make room for suggestions.

There is no terminal window or interactive shared shell. Commands run non-interactively and stay in the conversation
as per-call collapsible cards, with streaming output, failure status, duration and copy. Short and empty runs collapse
too; long output can separately fold its earlier lines. **Shell commands** is still a configurable ability.

The native canvas is a blank dotted canvas where the controls come to the work. The person says what they want to do
in the message box, or drops a photo or a table on the scene, and the controls for that work appear around it, built
from a library of small, calm pieces. They are there while the work needs them and go when it moves on. The agent and the
person use the same controls, at the same time.

This page is the design and the plan. The code's map is in `docs/MODULES.md` (Panacea) and `docs/MAP.md`; the agent's
manual for the workspace is `PANACEA` in `server/handbook.ts`. The workspace shell is
`src/components/PanaceaWorkspace.tsx`, with capability metadata in `src/lib/workspace.ts`. `workspaceScene.ts` preserves
engine identities; `workspace-camera.ts` supplies the checked fit/jump/anchored-zoom math. The Board renders both native
surfaces and engine cards under one world transform. Engine hand/cursor reports map local coordinates through that
transform (`frameCoordinates.ts`); off-camera hand consumers leave calls to their existing safe fallback.

**Implemented versus planned:** the unified scene, retained engine surfaces, the conversation as a column (a phone's sheet),
attached TODO, contracted activity, right icon dock, one shared camera,
show-all fitting and follow/manual camera protection are implemented. Canvas adaptation continues to use its existing
rules, selection-driven panels and learned profile. This does **not** imply a common operation log across engines,
native replacements for every editor, or new adaptive controls for every engine selection. Each integrated engine
still supplies its own live controls, model, save/export and history. See `docs/PANACEA-ENGINE.md` for that future work.

**Windows on the board.** Every tile (an app's work card, a photo, a table, a document, a board) moves by its title bar and
is sized by its bottom-right corner, with a mouse or a finger (`Board.tsx` `gesture`); a piece's new place and size are kept
with the canvas. Maximise (`Canvas.full`, one piece at a time) draws the tile over all of the room beside the conversation, from the header to the
foot, as it is at the moment (`useFilled.ts`), so it goes on filling it when the conversation is pulled wider or the window resized; its own place and size
stay as they are, so Restore, or Show all work, gives the canvas back as it was. Its handle stands in the app's header meanwhile, over its corner
(`headerSlot.ts`), and the dock is tucked behind the right edge with a small tab to bring it out (`WorkDock.tsx`); its icons put another piece in that room. On a phone the piece in hand always has the room between the header and the message box (S-F1a: `filledHere` in `Board.tsx`, the page's own, not kept with the canvas; `usePhoneRoom.ts` measures it), its name in the header until the conversation is spread over it, when the chat's stands there; the chat whose conversation was last folded opens folded (`useSheetFolded`). Held on its side, the phone has the open conversation as a column at the left and the piece in all the rest; folded, it is one row along the foot (`useSideways`, `lib/screen.ts`). Show all work is the canvas, where `FarCovers.tsx` takes a tap to the piece, and Maximise gives an app the whole screen, with Autora as a slim tab at its edge that brings in the header and the conversation (`AutoraTab.tsx`, S-F7). There an app's card opens at the size of the visible work area, and fitting is tight, so
its controls are a usable size. **Where work went** between apps (`lib/panacea/flows.ts`) is drawn as a dashed line between
the two windows with an arrow halfway along: noted when a tool of one app reads another app's file (`noteFlowsOf` in
`server.ts`) or a file is loaded into an app (`server/loadfile.ts`), and saved with the canvas.

**A window at rest is its work and its name** (2026-11-11, after `docs/archive/TRY-IT-2026-11-11-PANACEA.md`). An app's window has
one strip, the app's own bar with the file's name: no sentence about the app, no "Saved as you go" (saving is silent; only
"Saving…" and "Not saved" are said). Load, Save, Take control, Export, the Send dot, Maximise, Pin and Close are in place but
unseen until the person is in that window (pointer over it, focus inside it, the last window touched, or maximised), and fade
when the work moves on (`.pw-engine:is(:hover, :focus-within, .is-active, .is-max)` in `styles.css`; `activeWin` in
`Board.tsx`). On a desktop the board's own strip is laid over the right end of the app's bar, so there is one row and the
bar drags the window (`moveWindow`). A maximised piece hides the others (still mounted). Native surfaces' Maximise and Send
come with the pointer or the focus too; a document's and a board's bar hold only the You write switch. **Autora's own framing
stays readable**: everything is shown while the zoom stays at or above `READABLE` (0.7); below that the newest piece is
framed with its panels (`autoFit`), and Show all work is the person's to press. A piece opens at a size that is whole, with its
handle, in the room there is for work on that screen (`lib/panacea/openingSize.ts`; a deck is shaped like its slide, `SHAPED`, and a document is no wider than its page grows, `WIDEST`); on a phone it has all the room (S-F1a, `phoneRoom`). A jump frames the piece with its panels
(`groupOf`). A new surface that lands under the conversation is not "in view" (the room starts at `insetOf`). When the agent
places a chart on a table of a canvas from before S-A1, an untouched starter chart there gives way to it (`server/panacea.ts`).
A table's header sorts by its column (`DataView`, `setParams`). The ⓘ reason is drawn at screen size however far out the
board is. Steps the app held back (planning, the person's words, something they are using) are shown as plain chips, never
as failures (`held` on a span, `lib/derive.ts`); a folded step reads as what it did, not its arguments (`stepWords`).

## What it is made of

- **Atoms** (`src/lib/panacea/atoms.ts`): the smallest pieces. Layout (stack, row, group, divider), display (label, note,
  stat, meter, badge), controls (slider, knob, stepper, toggle, segmented, select, chips, swatches, color, text, range, xy,
  curve, button, list, pads, lanes), views of a surface (histogram, chart, table), and `bespoke` (below). Each is drawn
  natively by the window (`src/components/panacea/Atoms.tsx`) in Autora's tokens, so anything composed looks like Autora.
- **Recipes**: a panel is a tree of atoms. The **rulebook** (`checkTree` in `src/lib/panacea/recipe.ts`) is what the agent
  cannot step outside: only known atoms and props, binds to what a surface declares (with a control of the right kind),
  depth and size limits, and **at most 8 controls in view** (the rest are `advanced` and wait behind More). It repairs what it
  can (numbers clamped, words trimmed) and says exactly why it refuses the rest.
- **The library** (`src/lib/panacea/library.ts`): twenty ready-made panels for each kind of work: photo, data, general,
  documents, music, video, 3D, games, web and app design (180). Photo and data panels bind to the surface near them
  (`@image.exposure`, `@data.filter.$text`, resolved by `instantiate`); the others bind to shared values the agent reads.
  What the agent composes and the person then **uses** joins the library (`learn` in `server/panacea.ts`), deduplicated by
  shape (`fingerprint`: the same panel worded differently is one entry), with use counts that decide what is reached for
  first. A composed recipe nobody used is forgotten in a week.
- **Bespoke pieces**: when atoms cannot do it, the agent drafts a piece with the person (`panacea_bespoke`): HTML/JS in a
  sandboxed frame (`sandbox="allow-scripts"`, no same origin), shown as a dashed draft, revised with them until they press
  **Keep in library** (or say so). It talks to the canvas only by messages, and only about its declared binds.
- **Surfaces** (`src/lib/panacea/surfaces.ts`): the work. Each publishes a manifest: `params` (kind, range, options,
  default, advanced) and `actions`. A control binds to a parameter by name; nothing else is reachable. Version 1 has an
  **image** (exposure, contrast, highlights, shadows, whites, blacks, temperature, tint, vibrance, saturation, clarity, fade,
  vignette, grain, a tone curve, looks with a strength, aspect, straighten, a quarter turn, flips, zoom, before/after; reset,
  auto, export: all live on the GPU, `src/components/panacea/imagegl.ts`) and   **data** (a table from CSV, TSV, a paste, or an explicitly requested flat XLSX copy:
  a filter per column, sort, search; charts and tables of the rows as filtered; clear, export CSV).
- **Shared values**: a bind without `@` is a value of the canvas. Every control bound to the same name shows and sets the
  same value, so panels link by sharing a name (a Region chip filters the chart and the table at once, on the person's machine,
  with no model call).

## How it behaves

- **Nothing arrives on its own** (docs/PANACEA-SPEC.md, S-A1): a photo, a table or a board lands alone, with no panels and no
  offers. Its controls are in its **right-click menu** (`components/panacea/SurfaceMenu.tsx`, drawn by `BoardMenu.tsx`; a long
  press on a phone, Shift+F10 or the menu key): a row of icons for what is most wanted on that kind of piece, its settings
  groups, Send to and File (Close asks, S-W8), with Ask Autora's field at the top. The groups are the kind's own
  (`controlGroups` in `src/lib/panacea/pieceControls.ts`): the same ones in the same order every time (S-M6), each of the piece's
  parameters in one of them and only there, a control with nothing to do yet left out. They are made of the panels' atoms, so
  one used in the menu does what it does on a panel. A panel the person made for that kind follows as a group of its own
  (`rankRecipes` orders those). **A new parameter needs a place in `controlGroups`**; `tests/panacea-piece-controls.test.ts`
  fails for one that has none. The starter panels, the ghosts and the background suggester are gone; `/activity` returns no offer, and a ghost left on
  an old canvas is dropped when it is read (`normalizeCanvas`).
- **The agent, on each message**: `panacea_*` tools place recipes or composed trees (`why` required: it is shown under the
  panel's ⓘ), set values, arrange, bring surfaces in, draft bespoke pieces, export. It places a panel only when the person
  asks for a control, and says in the chat when it thinks one would help (`panacea_place` refuses `ghost`, S-A4).
- **Where things surface**: what can be seen of the board is the room clear of the conversation and the work buttons, with a strip kept at its top for a piece's handle (`workViewport`: beside a tall conversation window, above a short one, whichever leaves more). A file dropped at an edge, pasted work and a piece opened again are brought into it whole (`bringIn`). Dropped and pasted files are `usePieceFiles.ts`: the board is told where one was let go before the server is asked (`expect`), so its window appears there and nowhere else first, or on the free spot nearest it (`dropBox` in `lib/panacea/drop.ts`); a document put into an open one, or opened in its place, leaves that piece where it is. New work, new panels and offers are placed and revealed in that room; an offer is framed with the rest while the camera is still Autora's own, and never takes the view from someone who has moved it. The board is told when the conversation window moves, is sized or grows (`SHEET_MOVED`).
- **Connecting pieces** (`src/lib/panacea/flows.ts`, `Board.tsx`): a piece of work that can be sent somewhere has a node in its title bar. Dragging from it draws a line to the pointer, the windows that can take it light and the others dim, and letting go on one sends it; a click on the node lists the apps instead (open ones first, then installed ones it would open). A native surface is sent as the file Export keeps (`surfaceSends`: a picture as edited is a PNG), an app's window as what its own Save keeps (`engineSends`, `keepRoute`: Images, 3D, Music, Games); `takersOf` is who can open it, by the same rule as Load. The file is opened by the ordinary load route with no turn, and the arrowed line that stays is a flow (`POST /api/panacea/:session/flow` for a native source; the load route notes app-to-app ones). Not sent this way yet: PDF, Video, Web, an app being built and the Office editors as sources, and tables or pages as files (nothing opens CSV or Markdown).
- **Several pieces at once** (S-C5a, `Board.tsx`): Shift+click (an app's window by its handle) or a box drawn on the empty grid picks them, canvas pieces and app windows alike. `moveTogether` drags them, `arranged` (`lib/panacea/several.ts`) tidies or aligns them without laying one on another, `SeveralMenu.tsx` is the menu they share, and `closeManyAsking` (`lib/panacea/closeWork.ts`) asks once, naming what is not saved. Each is one step to undo. Copy, Cut, Duplicate and Paste, for one piece or several, are `usePieceClipboard.ts`.
- **A photo is its picture**: its box is always the picture's own shape as cropped and turned (`photoBox` in `kinds.ts`, by way of `surfaceBox` in `canvas.ts`), so there are no bare bands beside it, whoever sizes it. A new kind whose shape its work decides gives its own `box`.
- **Keeping itself in order**: new work is never placed on an app's window (`taken` counts windows); once panels are drawn, any the person has not placed that lies on something is moved down clear of it; Tidy moves each surface with its panels as one block; plain words pasted open in Pages and rows become a table (`looksTabular`).
- **Fading follows the work, not a timer**: when the focus moves to another surface its panels dim; when the work moves on
  again they go to the corner chip ("2 put away"), from which one click brings one back. Pinned panels stay.
- **Why is this here?** Every panel's ⓘ says why and who placed it; **Not this** puts it away and counts as a dismissal.
- **Adapting** (`src/lib/panacea/profile.ts`, one profile per install): controls used three times come out from behind
  More; panels go on the side the person puts them; waved-away recipes go quiet; someone at home in the advanced settings
  gets denser panels (`data-density`). The turn note tells the agent what has been learned.
- **Native history**: steps on native surfaces share the track along the bottom right: Undo and Redo (no slider through time: it cost the browser too much).
  Hosted engines retain their own operation/undo logs, save/export and file-fidelity paths. A shared spatial camera is
  **not** a common cross-engine operation log.
- **Visible work**: with it on, `panacea_place`, `panacea_set` and `panacea_arrange` are done in the window by the agent's
  hand (`src/lib/panacea/handsteps.ts` plans, `src/components/panacea/hand.ts` does): a library panel summoned with the grid
  double-clicked, its name typed in the picker and the result clicked; values set by dragging that slider, knob or range,
  pressing that switch, clicking that segment, swatch or chip, choosing in that menu, typing in that field; panels dragged by
  their title bars and put away with ×. What has no control on screen goes in with the finished canvas, and the result says so.
- **Creative work stays theirs** (CLAUDE.md, the core principle): for a photo's look, a story, a melody or a design, the agent
  places controls and suggests; it does not set the creative values unless asked. Words are enforced in the tool: a panel with
  text or list fields bound to shared values shows **You write** (the default) or **Autora writes** by its title, and while it
  says You write, `panacea_set` and `panacea_place` refuse those fields (`wordsOwner` in `src/lib/panacea/canvas.ts`). The
  agent switches it (`panacea_arrange` `writes`, or `writes: "agent"` on placing) only when asked or for productivity work, and
  says so; the person switches it back with one click. Not covered: a bespoke piece setting its binds from inside its frame.
- **The home for the unplanned.** Work no other window was made for (a brainstorm, a map of ideas, a planner) comes here: the
  words that bring the Panacea tools in (`server/toolload.ts`) include brainstorms, mind maps, boards of ideas and organising
  thoughts, and the tool index and the prompt's line both say so.
- **Native canvas controls.** The Canvas mode has no floating tool bar, on purpose: there is no fixed set of tools to put
  on it. Its chrome is the name, Load, Save, ask box, history and put-away chip. Other integrated modes retain their engine's
  floating tool bars and All tools grids (`docs/TOOL-RAIL.md`) within Panacea's shared workspace chrome.

## Documents

**Retired as a canvas surface (0.9.419; docs/PANACEA-SPEC.md, S-D1, S-D2).** A document in Panacea is a Pages document (a .docx)
on the canvas as the Documents piece: no window, a handle, and everything in its right-click menu (`office/shim/rail.js`,
`openPieceMenu`). The agent's `panacea_surface document`, a Markdown or plain-text file, pasted words and the picker's Document all
make or open a Pages document (`documentInPages` in `server/tools.ts`; the import route in `server/panacea.ts` hands text to Pages
as Markdown). `panacea_doc` and `panacea_look doc:` are gone; the agent reads and changes a document with `office_read` and
`office_edit`. Who writes the words (S-G1, 0.9.420): Autora, You write in the menu (or `office_edit writes:"person"`) hands them
to the person; then `office_edit` refuses new words and answers to tracked changes, and rewording goes in only as tracked changes
(`wordsRefused` in `server/office.ts`; the state is `writes` on the Pages window, `server/officedesk.ts`). A canvas saved with one of the old documents keeps each in Artifacts as Markdown and opens the first in Pages
(`retireDocuments`, the first time the window reads the canvas). `src/lib/panacea/oldDoc.ts` stays only to read those and turn them into Markdown.

## Boards

**Flowcharts are explicit native work**, started from Capabilities → Flowchart or the native picker, not just a renamed
mind map. The board's diagram mode supplies process, decision and start/end shapes, directed connectors and editable
connector labels, with selection controls and SVG export. Existing idea boards remain compatible and word ownership
still applies. A person can start an empty diagram in guide mode without a model turn; agent mode is explicit productivity work.

A fourth kind of surface (`src/lib/panacea/board.ts`, drawn by `src/components/panacea/BoardView.tsx`) for thinking in space:
**cards** anywhere on it (a few words each, a colour), **links** between them, and Autora's **questions** as dashed cards for the
person to answer. It is the place for work that is not yet a document: a brainstorm, a mind map, a story's who / what / where /
when, a plan laid out. The person double-clicks the space for a card, double-clicks a card to change it, drags cards, drags from
a card's dot onto another to link them, and deletes what is selected; the picker (right-click the grid, Add piece…) offers Board. Its menu's
Board group (`general.board`) follows the selection: the selected card's colour, the counts, Tidy and Ask me questions.

**Whose words**, as for documents: a board is *You write* (`guide`, the default) or *Autora writes* (`agent`), on its bar. In
`guide`, `panacea_board` lets the agent move, colour, link, unlink and tidy cards and **ask** (a card that must be a question,
removable by the agent or waved away by the person), and refuses adding, rewriting or removing the person's cards and labelling
links. That is the tutor's part of the core principle in the tool itself: it structures the brainstorm and asks, the ideas are
the person's. `panacea_look board:` reads it; `panacea_export` saves it as a Markdown outline (each cluster of linked cards a
heading, then the open questions).

Not yet: by hand with Visible work on (`docs/VISIBLE-WORK.md`), frames or groups drawn round cards, images on cards, arrows with
a direction, and a board's history being lighter than whole snapshots.

## Projects

Exports go to the chat's project folder in Artifacts. Every project folder has a notebook (`server/projectbook.ts`,
"<folder>: project notes"): each chat in it leaves one note with a line per turn (what was asked, what came of it, the files
it made). Attaching the folder to any chat (the composer's Artifacts button) brings its files and its notebook, so the work
carries on from what was decided. No model call is made for it.

## Engines: what comes next

The engine's plan (native engines, documents and code first, a work graph and operation log, selection-following binds,
authority in the schema) is `docs/PANACEA-ENGINE.md`. What follows is the earlier note on the same direction.

The direction (decided with the person who asked for Panacea): **Panacea becomes Autora's main workspace**, and the editors
Autora already runs become surfaces on it, rather than Panacea growing its own engines.

1. **The contract stays the one above.** A new surface kind adds a manifest (`paramsOf` / `actionsOf` in `surfaces.ts`),
   a view on the canvas, and an adapter that applies values through the tools the agent already uses for that editor:
   - documents (`office_*`, GenOffice), PDF (`pdf_*`, Spectra), video (`video_*`, OpenCut), 3D (`cad_*`), games (`game_*`,
     GDevelop), photo layers (`photo_*`, PhotoCraft), music (`studio_*`).
   The library's recipes for those kinds already exist and bind to shared values (`doc.font`, `music.bpm`, `video.speed`,
   `model.x`, `game.gravity`, `ui.radius`): once a kind has a surface, its recipes' binds move from `doc.font` to
   `@doc.font` and the panels start driving the editor.
   **Not every engine is equal yet.** Music, 3D and games are early: good starting points, nowhere near a Blender, and
   they will be refined over time. A surface's manifest declares only what its engine really does well today, and grows
   as the engine does; a panel never promises a control the engine behind it cannot honour. Expect these surfaces to
   change more often than Office's or the PDF's, and keep their recipes' binds easy to move.
2. **A surface can embed its editor's view** (a frame, as the windows do now) while the panels around it are Panacea's own.
   The editor's own chrome is hidden, as the tool rail did for the windows.
3. **Web and app design** gets a surface over the app window (`server/preview.ts`): the page, its components as parameters.
4. **Phone** (out of scope for v1): the canvas becomes one column, panels a sheet that rises from the bottom.

Open questions for v2: how a surface's parameters are discovered from an editor rather than written by hand; whether the
library's use counts should be per person when Autora has more than one; how bespoke pieces are reviewed before they are
shared (the Autora Store, `docs/BACKLOG.md`).
