# Panacea: what it must be

**This document is binding.** It is what Panacea is expected to be, decided by the person who owns Autora. Every change to
Panacea, its windows, its controls or the agent's behaviour in it is checked against it. Where another document says
otherwise (`docs/PANACEA.md`, `docs/PANACEA-NEXT.md`, `docs/PANACEA-ENGINE.md`, `docs/TOOL-RAIL.md`, `docs/LEARN.md`, a
comment in the code), this one wins, and the other is corrected when that area is next touched. A rule here changes only
when the person changes it: record the date and what changed in the log at the end.

Every rule has an id (`S-…`) so a change, a test or a review can cite it. "Must" is a requirement; "should" is the default
unless there is a stated reason. Open questions are at the end and are not yet rules.

Decided on 2026-12-01 unless a rule says otherwise.

---

## 1. Principles

- **S-P1. One tool.** Panacea is the single workspace for all creative and productivity work. Documents, spreadsheets,
  slides, PDFs, images, video, music, 3D, games, apps, the web and explainers are capabilities inside it, not separate
  applications.
- **S-P2. The work is what you see.** At rest, the screen shows the work and very little else: the canvas, the pieces of
  work, the conversation and the jump/zoom dock (S-C1). Nothing else stands on the screen.
- **S-P3. Settings come when called.** A piece of work's settings live in its right-click menu (S-M), opened by the person.
  They are not placed beside the work, floated over it, or docked around it.
- **S-P4. Nothing appears on its own.** New work arrives alone. No starter panels, no offered "ghost" panels, no hints and no
  empty-state text (S-A), except the single first-piece hint (S-A6).
- **S-P5. Remove friction, keep creativity** (CLAUDE.md, core principle). The agent does non-creative work completely and
  guides on creative work, and the person's words, story, melody and design stay theirs (S-G).
- **S-P6. Modern and beautiful.** Every control is drawn in Autora's design language (`docs/DESIGN.md`: tokens for type,
  radii, motion and colour). One look across every app; no engine's own chrome showing through.
- **S-P7. Nothing lost.** Removing chrome never removes an ability. Every command a bar, ribbon, panel or grid offered
  today is reachable from the right-click menu or a shortcut.

## 2. The canvas

- **S-C1. Always visible**, and nothing else at rest:
  1. the **conversation** (S-C3d; on a phone, its sheet);
  2. the **dock** at the top right (S-C1a): get to a piece, zoom out, show all work, Follow.

  The canvas has no undo/redo of its own: undo and redo are each window's (S-W2) and the standard keys (S-S).
- **S-C1a. The dock adapts to how much work there is.** With up to four pieces it shows one icon per piece (its kind's
  icon, its name on hover and under the pointer), which jumps the camera to it and picks it. With more it folds them into
  one **Pieces** button that opens a short, searchable list (kind icon, name, a dot when unsaved) grouped by kind; choosing
  one jumps to it and picks it. Always beside them: **Zoom out**, **Show all work**, and the **Follow** toggle (S-C4). Tidy
  is in the canvas menu's View, not the dock (2026-12-21). On a phone's canvas the dock folds into one button until tapped
  (S-F1), and while a piece has the room (S-F1a) it is behind the edge as below.
  While a piece is maximised (S-W4) the dock is tucked behind the right edge, so nothing of it lies on the work: a small tab
  there is all that shows, and it comes out when the pointer rests on the tab, on a tap, or from the keyboard, and goes back
  when the person returns to the work. **Maximise** and **Restore**, for the piece in hand, are in it too. The person,
  2026-12-23: "the toolbar at the top right (max, move to another thing) can tuck behind the right edge maybe."
- **S-C2. Everything else appears only when needed and goes when it is not**: a menu while it is open, a dialog while it
  asks something, a selection's handles while something is selected, a drag's guides while dragging. The "put away" chip,
  the project strip, ghost panels, starter panels and standing instruction text do not exist (see S-A and S-X).
- **S-C3. Right-click on the empty canvas** (long-press on a phone) gives the canvas menu: **New**, **Open a file…** (a
  `.panacea.json` opens as the canvas), **Paste**, **View** (show all, tidy; zoom stays with Ctrl+wheel, a pinch and the
  dock, S-M10), and, only while they apply, **Save canvas**, **Put away** and **Removed**. A control the person wants on
  the canvas (S-A3) is **New › Think & data › Control…**. Double-click on the empty canvas is not a second menu.
- **S-C3a. New is tidy: four groups, each opening a short list.** **Write** (Documents, Spreadsheets, Slides; a PDF opens in Documents, S-D4), **Media**
  (Images, Video, Music), **Build** (3D, Games, Apps), **Think & data** (Board, Flowchart, Table, Web, Control). A group is never
  longer than about five entries; a new kind of work joins the group it belongs to, and a sixth group needs the person's
  say. The same list is what "New" means everywhere (the agent's `panacea_open`, a drop target, the phone's menu).
- **S-C3b. There is no separate capability chooser.** The composer's wrench and the "Capabilities" chooser are removed:
  New (above) is the one way to start blank work by hand, and asking the agent is the other.
- **S-C3c. One canvas per chat.** Each chat has its own canvas, autosaved with it. **Save canvas** and **Open a file…** (a
  `.panacea.json`) are in the canvas right-click menu, not on the screen.
- **S-C3d. On a desktop the conversation is set into the left of the page**: a column from the header to the foot, always
  there, that is not moved, closed or made into a small block. It has a width of its own, and only its right edge is pulled,
  outwards or back, within limits. The canvas is everything to its right, so that is what a maximised piece fills (S-W4). The
  person, 2026-12-22: "just be set into the left on desktop. And yes, expandable from the right side outwards but it should
  have a default … when you maximize a page on the right side it fills up that area". (Until then it was a window that
  floated over the canvas.) **While the canvas is empty** and something has been said, it has half the page, and its own width again
  when the first piece arrives; a width the person pulled it to stays (the person, 2027-01-02).
  On a phone it is a sheet that retracts to its entry strip (S-F1). It does not hide while the
  person works. A tablet held upright has no room for two columns: there it stands along the foot, pulled by its top edge
  (the agent's choice, for the person to confirm).
- **S-C4. The camera is the person's.** Follow is on by default: the camera glides to the agent's work (a new piece, or an
  edit it makes) but never while the person is typing, dragging, has a piece picked and is working in it, or has moved the
  view themselves; the Follow toggle in the dock turns it off and on. When it does not move, a small pulse on the piece's
  dock entry says something arrived. New work lands where it can be seen, clear of the conversation and the dock.
- **S-C5. New pieces never land on others.** A new piece is placed in free space, and nothing the person placed is moved out
  of its way. A piece the person drags onto another stays where they let it go: that is how a join is made (S-L6), so it
  never springs back (the person, 2026-12-12).
- **S-C5a. Several pieces can be selected at once** (drag a box on empty canvas, or Shift-click). The selection moves
  together, and its right-click menu offers Copy, Cut, Close (one confirmation for all), Tidy and Align.
- **S-C7. Dropping a file makes the right piece** where it is let go: .docx to Documents, .xlsx to Spreadsheets, .pptx to
  Slides, .pdf to PDF, images to Images, video and audio to Video or Music, .csv and .tsv to Table, .md and .txt to
  Documents, and the project's other kinds as each is added. The same applies when the agent opens a file from a project.
  A type that cannot be opened is refused with a one-line reason. Dropped onto an existing piece, the piece offers Link,
  Insert or Replace where it accepts the file (S-L6).
- **S-C6. Connections between pieces are links** (section 3b): a line dragged from a piece's node to another piece. "Send
  to…" is also in a piece's right-click menu and makes a one-time copy.

## 3. Every piece (no windows)

**Decided 2026-12-01: there are no windows.** Every piece of work on the canvas, an app's (Documents, Spreadsheets, PDF,
Video…) or a native one (a photo, a table, a board, a flowchart, a 3D scene), is a **piece** with one set of rules and a
right-click menu. Where an older document says "window", it means a piece. There is no second kind of piece with its own
rules, apart from light widgets (S-A3a).

- **S-W1. No title bar, no frame, no chrome at rest.** A piece with natural bounds shows those and nothing more: a
  document is its paper, a spreadsheet its grid, a slide its slide, a photo its edges, a video its frame. A piece with no
  bounds (a 3D object or scene, a board, a flowchart) floats on the canvas with no edge drawn. There is no ribbon, menu bar,
  tool bar, floating tool rail or "All tools" grid; an embedded engine's own title or menu bar is hidden.
- **S-W1a. In the dark theme a page is dark too.** "If it's dark mode, those documents should be dark mode, not blinding
  white" (the person, 2026-12-23). A document's page and a PDF's follow Autora's theme: a dark page with light words, on
  which colours keep their hue and photos stay as they are. Only what is seen changes: the file, a print and every export
  keep their own colours. **Dark pages**, in the menu (a document's Page › View, a PDF's Pages), turns it off or on for all
  of them at once, and is remembered. A slide keeps the colours its deck was designed in.
- **S-W2. The handle (the piece's header) appears when the piece is hovered, focused or picked (tapped, on a phone), and
  goes when it is not.** It is one slim pill that floats just outside the piece's top-left corner (never over the work)
  holding, in this order: the kind's icon; the **name** (click to rename in place, Enter keeps it, Escape leaves it;
  double-click to maximise); a quiet **Saving… / Not saved** state when there is one to say; then, for work kept as a file,
  **Open** (another file into this piece) and **Save** (this file); and last, on every piece, **Close** (×, which asks,
  S-W8). These are the only controls a piece shows: first-click controls, on hover and nowhere else. Save is quiet when
  everything is kept and marked when there is something not saved. A piece kept with the canvas rather than as a file (a
  photo, a table, a board) has no Open or Save in its handle: it is saved with the canvas, silently (S-W5). The node
  (S-L1) is the dots at the piece's sides, not in the handle. Beside it, a picked piece shows a thin outline with size
  handles (the bottom-right corner for bounded work; a scale handle for unbounded work). When the camera is zoomed out far
  enough that the work is no longer readable, every piece shows its name faintly so the pieces can be told apart. A
  maximised piece has no room outside its corner, so its handle stands in the app's header meanwhile, over that corner, with
  **Restore** before Close. The person, 2026-12-21: "No UI (other than first click ui like file names or closing a doc), and saving (file you're working
  on) / opening (a new file) should be in the header of each window."
- **S-W3. Open, Save and Close are in the handle and also first in the piece's File group; Undo, Redo, Rename, Maximise,
  Duplicate, History, Link to… and Export are in the right-click menu** (S-M), and all are shortcuts where there is one
  (S-S). Nothing is only in the handle (S-P7). The **File** group exists on every piece and is in one order everywhere, in
  four blocks: ① **Save, Open a file…, New, Close**; ② **Undo, Redo, History**; ③ **Rename, Duplicate, Link to…,
  Maximise**; ④ **Download, Export…, Save as PDF, Print…**. A kind leaves out what it cannot do, never reorders; Save,
  Undo and Redo are always there, greyed when they cannot run. The words are the same on every piece: Close (never Remove),
  Open a file… (never Load), Maximise (on a phone it fills the screen, S-F7), Download (the file as it is) and Export… (to
  another format). Undo and Redo act on that piece's own history.
- **S-W4. Moving and sizing.** Drag the handle to move a piece; for bounded work its outline also moves it. On a phone a
  tap picks the piece and shows its handle, which is dragged to move; a long press opens the menu (S-M1). Double-clicking
  the name or choosing Maximise fills the visible work area at the piece's real size; again to give it back. The area is all
  of it: from the header to the foot and from the conversation to the right edge, with no strip of the canvas left at the top
  or beside it (a photo keeps its own shape, as large as fits). It goes on filling that area when the conversation is pulled
  wider or the window is resized, and given back it is where it was. The person, 2026-12-23: "Maxed (or focused, wherever you
  want to call it) should fill that whole area", and of the strip above it: "When maxed, it should fill that too". On a phone
  the piece in hand always has all the room between the header and the message box, side to side, with its handle in the
  header (S-F1a), and Maximise gives an app the whole screen (S-F7); what a phone keeps clear for its clock and home bar is the piece's own colour.
  The person, 2026-12-23: "See on mobile how there's a space showing the background workspace grid at the very top even with
  the tool (app in panacea) maxed? That shouldn't be there."
- **S-W5. Saving is silent.** Only "Saving…" and "Not saved" are ever said; never "Saved as you go" or similar.
- **S-W6. Everything else a piece can do is in its right-click menu** (S-M): Export, Send to…, Duplicate, and every
  editing tool. Its **Autora** group holds Ask Autora, who writes (You write, a switch, S-G1) and Take control / Hand back
  (not on a photo, table or board, which the person and the agent can always both change: the person, 2026-12-12).
- **S-W7. A maximised piece hides the others** (they stay loaded) and the dock stays usable over it, from behind the right
  edge (S-C1a).
- **S-W8. Close always asks.** Closing anything (a piece, an empty one) asks first; a widget's × puts it away without
  asking, since Put away in the canvas menu brings it back (2026-12-21). With unsaved work: **Save /
  Don't save / Cancel**. With nothing unsaved: **Close / Cancel**. If other pieces show it through live links (S-L), the
  prompt says how many. There is no canvas undo to fall back on (S-C1), so the prompt is the safeguard. The standard
  shortcut to close asks the same way.
- **S-W9. The look.** The handle, outline and menu are drawn in Autora's design language (S-P6): quiet at rest and sharp on
  hover, icons with tooltips, one style and one motion for every kind of piece. *Modern and polished* is the bar; a screen
  that looks like its engine's own chrome is a defect.

## 3b. Links: combining work

Pieces are combined by **links**, not by copying. A link makes one piece show another's work, live.

- **S-L1. The nodes.** Every picked or hovered piece that has work to link shows a small white dot at the middle of each of
  its four sides (not on its handle). Dragging from one draws a line that follows the pointer; the pieces that can take the
  work light up, show their own side dots, and the others dim; letting go on one (at the middle of its side) puts the work
  into it, and the line runs from the middle of one side to the middle of the facing side of the other. A click on a dot
  lists where the work can go. The person, 2026-12-14: "it should show a little white dot at each of the sides of the square
  window. This can then be dragged to the middle side of any other window and then that puts the content in that file."
  A selection inside a piece (a cell range, a paragraph, a layer, a chart, a frame) has its own node, which links just that
  part.
- **S-L1a. Linking without dragging.** Every piece's menu (and a selection's) has **Link to…** in its File group. It starts
  link mode: the pieces that can take the work light up, the person picks one (by tap, click or keyboard) and, for a part, the
  place in it; Escape leaves. This is the way on a phone (alongside dragging the node, which works there too) and for the
  keyboard, and is available on every device.
- **S-L2. Live by default.** The default result is a **live link**: the receiver shows the source and updates as the source
  changes (a moment after the source's own edit lands, not on every keystroke). The source is the one source of truth.
- **S-L3. Source only.** Linked content is read-only in the receiver. Double-clicking it moves the camera to the source and
  picks the linked piece or part. It is edited there, and only there; no peek and no edit-through.
- **S-L4. A part is never mistaken for a whole.** A link to a **whole** piece ends on the piece's outline. A link to a
  **part** ends on a visible highlighted region of the source (the cells, the paragraph, the layer), tinted with the line's
  colour and named ("B2:D9", "Paragraph", "Layer 2") whenever the line, the part or the receiving object is hovered or
  picked. In the receiver, linked content carries a small link badge, and says "whole" or the part's name on hover. A line
  and a region never exist without each other.
- **S-L4a. A part follows its content.** A linked part tracks the cells, paragraph, layer or object itself, as a formula
  reference or a bookmark does: rows inserted above a linked range, or a paragraph moved, do not break the link. If the
  content is deleted, the link says so, keeps the last snapshot (S-L9) and offers Unlink or Relink.
- **S-L5. Direction.** A line is an arrow from source to receiver. A piece may be both a source and a receiver (chains are
  fine); a **loop** (A shows B, B shows A) is refused at the drop, with a one-line reason.
- **S-L6. What each receiver accepts** is defined per pair of kinds and kept in one table in code (`takersOf` in
  `src/lib/panacea/flows.ts`, to be extended); the spec carries the table once it is agreed (Q13). A receiver that cannot
  take the work does not light up. A drop that cannot work is refused with a one-line reason, never silently.
- **S-L7. Lines are structure, quiet at rest.** Links are drawn between pieces as thin lines, low in emphasis, and at full
  emphasis when either end is hovered or picked, so a busy canvas stays readable (S-C2).
- **S-L8. Break and copy.** A line carries a small grouped-dots icon at its middle, with no words (the person, 2026-12-14);
  a click on it, or right-clicking the line or linked content in a receiver, gives: **Go to source**, **Make a copy**
  (the content becomes the receiver's own, ordinary and editable, and the link ends), **Unlink** (removes the content and
  the line) and **Change to whole / to part**. A one-time copy made with Send to… leaves no line and no trace: it is
  independent.
- **S-L9. When the source goes.** If the source is closed or deleted the receiver keeps the last snapshot, marked "source
  closed"; reopening the source restores the link. Closing a source asks first and says how many pieces show it (S-W8).
- **S-L10. Files.** A file leaving Autora (an exported `.docx`, `.pdf`, `.xlsx`) carries a **snapshot** of linked content as
  it was at export; live links do not leave Autora. The canvas keeps the link graph when saved. Opening a file in Autora
  does not recreate links.
- **S-L11. Ownership does not travel.** A link never changes whose words they are (S-G1): a source that is "You write" stays
  so, and the agent may not write into linked content from the receiver.
- **S-L12. The agent sees and uses the graph.** `panacea_look` reports each piece's links (source, receiver, whole or part).
  When asked to change linked content the agent edits the source and says it did. It makes or removes a link only when
  asked, and may offer one in the chat (S-A4).

## 3a. Standard keys, everywhere

- **S-S1.** The standard shortcuts work all around Panacea, in every window, native or hosted: **Copy** (Ctrl+C / ⌘C),
  **Cut** (Ctrl+X / ⌘X), **Paste** (Ctrl+V / ⌘V), **Undo** (Ctrl+Z / ⌘Z), **Redo** (Ctrl+Y and Ctrl+Shift+Z / ⌘⇧Z) and
  **Save** (Ctrl+S / ⌘S). The browser's own Save dialog never opens.
- **S-S2. They act on what has focus.** Inside a window: that window's selection and that window's undo history, the same
  as its menu's Undo, Redo and Save. Each engine's own shortcuts are passed through, not swallowed by the page.
- **S-S3. On the empty canvas:** **Paste** makes work from what is pasted (a picture becomes an image window, rows a
  spreadsheet, text a Pages document). With a window picked: **Copy** copies it (its file), **Cut** takes it off the canvas
  to be pasted back like moving a file (Cut asks as Close does, S-W8, when it has unsaved work), and **Paste** puts a copy
  on the canvas. Undo and Redo do nothing on the empty canvas (there is no canvas history, S-C1).
- **S-S4.** Every menu entry that has a shortcut shows it, and the agent's manual names them.

## 3c. Keyboard and assistive technology

- **S-Y1. Everything is reachable and operable without a mouse.** Every piece, its handle, its menu entries, the dock,
  links (making one, following one, breaking one), pins, the conversation and every dialog: with Tab and arrow keys to move,
  Enter to act, Escape to leave. Moving and sizing a piece has keys (arrows to move, Shift+arrows to size). The keyboard
  opens a piece's menu (the menu key or Shift+F10, S-M1) and the canvas menu when no piece is picked.
- **S-Y2. Everything has a name.** Every control, piece, handle, link and region has an accessible name and role, and
  changes that matter (a piece arriving, a link updating, a save failing) are announced politely; none steals focus.
- **S-Y3. Focus is always visible**, using the one shared focus rule (`docs/DESIGN.md`), on every piece, menu entry and
  control, in every theme.
- **S-Y4. Motion and contrast follow the person's settings** (reduced motion, high contrast); nothing depends on colour
  alone (a link's whole-or-part state, for one, is also shown by shape and text, S-L4).

## 4. The right-click menu

The one place for settings and tools. It builds on the menu Sheets already has (`docs/TOOL-RAIL.md`, "The right-click
menu"), and replaces every floating bar, "All tools" grid and settings panel.

- **S-M1. Opening.** Right-click on any piece of work opens that work's menu at the pointer, for what is under the pointer
  or selected (a word, a cell, a clip, a photo, a card). On a phone, **long-press opens it** (this replaces the earlier rule
  that a long press only selects and a "⋯" opens the menu). The keyboard's menu key and Shift+F10 open it at the selection.
  A plain click or press never opens it. **It does not lie on the words it is about**: with words picked it opens under them, over
  them or beside them, whichever is nearest and fits, and so do its groups (the person, 2027-01-02).
- **S-M2. Shape.** A small floating menu at the pointer, never a sheet on a desktop and never dimming the page (stated by
  the person on 2026-12-02). At the very top, **Ask Autora** (S-M9); under it **two fixed rows of five icons** (S-M2a,
  decided 2026-12-10), then **All commands**, under which the kind's groups nest (e.g. Text, Paragraph, Insert, Page,
  Review, File), and **Autora**; a group opens beside the menu to its entries (2026-12-12: the spec follows the code). Every
  piece's menu has this shape, the native pieces' and the media apps' included (2026-12-21).
- **S-M2a. The ten icons keep their places.** Its ten slots are filled, in this order, by: (1) what the person has
  **pinned**; (2) the kind's **defaults** (every kind names ten); (3) what the person **uses most** for this kind of work. Nothing moves under the
  person's hand while they work, and an entry that cannot be used now is passed over (2026-12-10, 2026-12-12). Each kind of work starts from sensible defaults
  (S-K). The row only ever holds entries from the kind's defined menu (S-M6), and every entry in it is also in its group.
- **S-M2b. Every icon says why it is there.** A small dot on the icon (pinned, default, used often) and its tooltip and accessible name ("Link. Pinned") give the reason, so
  the row is never a mystery and a wrong guess is easy to correct (pin, or unpin). Undo and Redo are among every kind's
  defaults (Save is in the handle, S-W2, and may be a default too); all three are always in the File group. The row is
  put back as it came by **Reset quick icons**, at the foot of All commands.
- **S-M3. Controls live inside the menu.** An entry that needs a value (font, size, colour, line height, exposure, a
  filter) shows its control right there in the submenu: a slider, a stepper, swatches, a choice. Changing it changes the
  work at once, live.
- **S-M4. It closes and leaves nothing behind.** A click elsewhere, Escape, scrolling or resizing closes it. No panel stays
  on the canvas afterwards.
- **S-M5. Pin to the menu, not to the canvas.** Every entry and every group has a pin. Pinning puts it in the top icon row
  of that kind of work's menu, so what the person uses often is one click away. Pins always take their slots first (S-M2a) and are kept per person and per kind of
  work. The person can unpin, and can reset the row.
- **S-M6. Fixed base, adapting on top.** Each kind of work has a defined menu (section 5), the same every time. On top of
  it: entries that do not apply to the selection are hidden (a group left with none is hidden); and what the person uses
  most fills the ten icons after pins and defaults (S-M2a). It never adds entries that are not in the defined menu.
- **S-M7. One component.** The menu is one Autora component used by every app, native and hosted. An embedded editor tells
  it the selection and runs its own command for each entry (as `office/shim/rail.js` does for Sheets); it does not draw a
  menu of its own.
- **S-M8. Keys.** Up and down move, Right enters a group, Left leaves it, Enter acts, P pins, Escape closes.
- **S-M9. Ask Autora.** Every popup menu has **Ask Autora** at its very top: a field, with the caret in it as the menu opens,
  where the person types. It is also a launcher: Enter runs the best-matching command, and sends the words to the chat as
  their message about what is selected only when nothing matches or from the Ask row (2026-12-02, 2026-12-12). Opened by a finger
  on a phone, the field has no caret until it is tapped, so the keyboard does not come up and crowd the menu; a tap on the
  page still brings the keyboard (the person, 2026-12-12: "Maybe a press and hold doesn't show the keyboard until you tap
  the sent to Autora box on mobile but a tap on the doc does show the keyboard?"). What is asked about is the picked words,
  and the whole document only when nothing is picked (2026-12-12).
- **S-M10. What is already intuitive stays out of menus.** Zoom (Ctrl+wheel, a trackpad's pinch, Ctrl+= and Ctrl+-) and the
  like work as they do everywhere else and are not menu entries, unless the person asks Autora to put one there (2026-12-02).
- **S-M11. Scrolling shows itself without a bar.** A piece that scrolls (a document's pages) draws no scroll bar; that there
  is more is shown by the work itself: the edge with more beyond it fades, and the next page's edge shows (2026-12-02).

## 5. Menus by kind of work

The defined base for each kind (S-M6). Entries are the app's real commands; every command the app had in its bars, ribbon,
grid or panels must be in one of these groups (S-P7). Lists marked *(draft)* still need the person's confirmation.

- **S-K1. Documents** (Pages, `.docx`). Top row to start: Bold, Italic, Underline, Bullets, Numbering. Groups: **Text**
  (font, size, colour, highlight, strikethrough, clear formatting), **Paragraph** (style, alignment, line spacing,
  indent/outdent, lists), **Styles** (heading and named styles), **Find & replace**, **Insert** (table, picture, link, page break, header/footer, contents), **Page** (size, margins,
  orientation, columns; not zoom, S-M10), **Review** (comments, track changes, word count, spelling), **File** (export, Send to…, rename),
  **Autora** (You write / Autora writes; Ask Autora is at the top, S-M9). The person delegated the final grouping to the agent's judgement.
- **S-K2. Spreadsheets** (Sheets, `.xlsx`). As built (`docs/TOOL-RAIL.md`): Formatting, Data, Formula, Autora; top row Bold,
  Italic, Cell colour, AutoSum, plus File. The sheet tabs stay (they are how a person moves between sheets); the status bar
  goes; the formula bar and name box show, slim, over the cell only while it is being edited (the person, 2026-12-12).
- **S-K3. Slides** (`.pptx`). Groups: Slide (new, layout, duplicate, delete), Text, Insert (picture, shape, table, chart),
  Arrange, Format, Present, File, Autora. The person delegated the final grouping to the agent's judgement. The slide list stays as a thin strip of slides; the notes pane and status bar are
  hidden until asked for (the person, 2026-12-12).
- **S-K4. PDF.** Groups: Mark up (text, highlight, draw, shapes, note, stamps), Sign, Fill, Redact, Insert (image, stamp, text box), Pages (organise,
  merge, split, compress), File, Autora. The person delegated the final grouping to the agent's judgement.
- **S-K5. Images, Video, Music, 3D, Games, Web, Apps.** Each app's current tools, grouped the same way. Drafted in
  `docs/MEDIA-MENUS.md` from each app's tool groups and checked with the person one app at a time before that app is
  converted (the person, 2026-12-12, answer 14). *(draft)*
- **S-K6. Native canvas work** (a photo's adjustments, a table's filters, a board's cards and links): each is a piece
  (section 3) whose settings move from panels into this menu in the same way. *(draft)*

## 6. What appears on its own

- **S-A1. Nothing.** New work arrives with no panels, no offers, no hints. The local rules that opened starter panels and
  offered ghosts, and the background suggester that offered panels while the person worked, are switched off.
- **S-A2. The agent changes the work directly.** Asked to make a heading bold, it makes it bold; it does not put a panel on
  the canvas for the person to press.
- **S-A3. A control only when asked.** The agent adds a control to the canvas only when the person asks for one ("give me a
  slider for the budget"). It is a **light widget** (S-A3a), not a window.
- **S-A3a. Light widgets.** A control the person asked for, and a bespoke piece the agent builds, is a small floating widget
  with a name and a Close button only (no Load, Save, Undo or Redo); its × puts it away (S-W8). It moves by its name, is kept with the canvas, has no
  right-click menu of its own beyond Close, Rename and Unpin from the canvas, and is the only exception to S-W (everything
  else on the canvas is a piece).
- **S-A3b. What a widget does.** It is either a **shared value** (a named value the agent and other pieces read and that a
  spreadsheet cell or a link can use) or a **direct control** (a handle on one piece's setting that the person asked to keep
  on screen, the same control the menu has). It is chosen when it is made, says what it is bound to, and is refused if
  there is nothing for it to drive.
- **S-A4. Offering is done in the chat.** When the agent thinks a control would help, it may say so in the chat with one
  **Add** button; nothing reaches the canvas until the person presses it.
- **S-A6. The one exception: a first-piece hint.** The first time a piece ever lands for a person, a tiny transient hint
  near it says "Right-click for tools" and fades on its own within a few seconds. It is shown once per person, never again
  (kept with their profile), never on a phone before a long-press has been tried (there it reads "Press and hold for
  tools"), and never while they are typing or dragging. No other hint, tip or empty-state text exists (S-P4).
- **S-A5. Companion and presence** (watching what the person does) may inform what the agent says in the chat. They never
  put anything on the canvas.

## 7. Documents

- **S-D1. Documents is Pages.** "Documents" in Panacea (the capability chooser, the canvas menu's New, the dock) is the Pages
  editor working on a `.docx`. A written document of any kind goes there.
- **S-D4. PDF is part of Pages** (stated by the person on 2026-12-02). Pages is the parent: there is no separate PDF app in
  New, Capabilities or the Tools settings (one Documents switch turns both on or off), and Pages' Open a file… takes a PDF as
  well as a `.docx`. A PDF opens in the PDF editor with every PDF tool it has (S-K4) while that PDF is the work selected.
- **S-D2. The native canvas document is retired.** No text document is typed straight on the canvas. Pasted or dropped
  text, a Markdown or text file, and every "make a document" open in Pages. The agent's tools for the native document
  (`panacea_doc`, `panacea_look doc:`, `panacea_surface document`) go with it; existing canvases with one are opened as a
  Pages document.
- **S-D3. Pages follows this whole document**: it has no title bar (S-W1), its floating tool card goes, and its tools move into
  its right-click menu (S-K1).

## 8. The agent in Panacea

- **S-G1. Whose words.** Creative work (a story, a poem, an essay, a melody, a design, a world) is the person's: the agent
  structures, asks, critiques and suggests, and does not write it, enforced in the tools, not by prompt (CLAUDE.md).
  Productivity work (a report, a form, minutes, a letter) the agent does in full. The window says which (You write / Autora
  writes, in its right-click menu) and the person can change it. The kinds that have it, enforced in the tools: Documents,
  boards and flowcharts, Slides, Images, Music, Video and Games. Spreadsheets and PDF are productivity work and do not
  (the person, 2026-12-12).
- **S-G2. The agent knows what is selected.** When the person says "this", it means what they have selected, and the agent
  is told what that is.
- **S-G3. Plans live in the chat.** A multi-step piece of work's plan, its steps, its decisions and its Approve live in the
  conversation's to-do card, not on the canvas.
- **S-G4. The agent's manual matches the screen.** Every change to a piece, its handle or its menu changes that piece's
  entry in `server/handbook.ts` in the same commit (CLAUDE.md).
- **S-G5. Learn mode rings what is really there.** A lesson rings the piece, then waits for the person to open its menu
  (right-click, long-press or the keyboard); the agent never opens it for them. Once the menu is open, the lesson rings the
  group and then the entry, and waits until the person has used it. What stays on screen (the handle, the node, the dock) is
  ringed the same way. A hosted editor's menu entries are ringed where the page can find them, otherwise the step is said in
  words (CLAUDE.md). Never a removed bar, and never a step done for the person.
- **S-G8. The agent at work is shown quietly.** While the agent edits a piece, that piece's handle shows a small working
  pulse and the agent's one-line status; it stops when the agent is done. The change glow (S-G7) shows the result. The piece
  is never locked: the person keeps working and the tools resolve a clash by taking the person's last edit as the base.
- **S-G7. Changes are shown where they land.** An edit by the agent (or by a link updating) glows briefly at the place it
  landed in the piece, then settles; nothing stays marked. Each piece's menu has **History** (who changed what and when,
  take one step back) for the full record.
- **S-G6. No agent cursor.** The agent works at its own speed and the window shows the result (CLAUDE.md).

## 9. Phone

- **S-F1.** The same rules, with long-press for right-click (S-M1). The conversation is a sheet over the foot of the canvas;
  the dock folds into one button until tapped; a piece's handle (S-W2) is shown when it is picked.
- **S-F1a. On a phone the piece being worked on has all the room.** It reaches from the header to the message box and from
  side to side, with nothing of the canvas behind or beside it, and its handle stands in the header. The next piece opened,
  made or gone to in the dock has the room in its place, and one that is closed leaves it to the other. **Show all work**
  gives the canvas, with every piece where it stands on a larger screen, and a tap on a piece there goes to it; so does a panel
  put beside a piece, which needs the canvas until it is put away. **While the canvas is empty** there is no work to give the room to:
  the conversation opens at its full height, until the person lowers it or a piece arrives (the person, 2027-01-02). With the keyboard up for the piece it ends above the message
  box; writing to Autora does not change it. The person, 2026-12-23: "Do you see how some of your mobile images have the grid?
  Like the canvas grid? Behind some of the tools, or you could call them apps if you want to. On mobile? So that needs to be
  fixed because otherwise we're not using the real estate as much as we could."
- **S-F2.** A menu on a phone is the desktop's menu (S-M2): opened by the long-press, with the same Ask field, icons, groups and entries,
  all kept inside the part of the screen the keyboard leaves, and the page behind it is not dimmed. The person, 2026-12-10, "On a press
  and hold on mobile, the menu slides up from the bottom and is covered by the keyboard. The menu should show the same way it does on
  desktop." Where it stands was changed by them on 2026-12-31 (S-F2a); that the keyboard never covers it was not.
- **S-F2a. A menu on a phone is in the card of the app being used, along its bottom.** In every app: not at the finger, not a card of its
  own between the app and the chat, and never over the work, which ends where the menu starts. On the canvas, which has no card, it stands
  just over the conversation. An open conversation moves down for it, no more than it
  needs, and comes back up when the menu goes; it is not folded and nothing lies over it. A long hold is felt once, not twice.
  Where the menu follows the pick (3D, Images, Games, Music), the work can be used with it open. The message box stays in sight under
  it; a tap there moves the menu up with the box, above the keyboard. While one of the menu's own fields is typed in, the menu ends at
  the keyboard. On a phone on its side it is in the app's card too. The person, 2027-01-01: "when I said a
  toolbar on a press and hold, I meant IN the card for the app currently being used, at the bottom of the card." Before that, the person, 2026-12-31: "the 3d menu should show over the chat area as a
  hovering modal. If the user taps the Autora chat area, then it moves up so the user can type." Later that day: "the other apps in
  mobile need the same treatment with the menu." And then, of the modal: "it should smush the chat card down a bit, appearing just
  over it, instead of as a modal. Also, please replace the double vibrate with a single vibrate for the long hold".
- **S-F2b. It is a bar.** On a phone a menu's first level is one row: up to seven tools as pictures without words, chosen by what is
  picked and what is being done (a part: Move, Size, Material, Duplicate, Delete; words: Bold, Italic, Colour, Highlight, Link), then
  More, then the way out. Each picture must say plainly what it does; a tool whose picture would not is under More, or stands as its
  word. Undo has the last place while there is a step to take back. A tool with settings opens them in the bar's place, with Back.
  **More** has every group by its name, under a field that finds a tool; the keyboard does not come up until that field is touched.
  There is no Ask Autora in it: the message box is right below. The person, 2026-12-31: "Do you think a simple tool bar overlay that
  appears on a long hold, with contextually available icons depending on what you have selected and what you're doing makes more
  sense? [...] I'm just trying to make it so real estate is used effectively on mobile." And: "Yes, I like the bar idea way more. Put
  it in every tool on mobile Please." Of the pictures: "make sure the icons are super obvious what they mean."
- **S-F2c. A number is changed by sliding.** On a phone, a finger held on a number field and moved right or left makes it more or less;
  the field shows "‹ ›". A tap still types in it. The person, 2026-12-31: "the user should also be able to press and hold and slide
  their finger to increase and decrease units in a field so the mobile keyboard isn't needed by default."
- **S-F3.** On a phone there is no hover: a tap picks a piece and shows its handle and node (S-W2); the node can be dragged to
  link, or **Link to…** (S-L1a) used instead.
- **S-F4.** Picking words with a finger in a document: a press and hold on words picks the word under it, and sliding the
  finger before lifting it picks a word at a time up to wherever it goes, the page scrolling at its top and bottom edges; a
  strip above the finger (the loupe) shows what is picked. The lift opens the menu (S-F2) under what was picked. A hold
  inside words already picked keeps them; a hold where there are no words opens the menu at the press when the finger
  lifts. The person, 2026-12-11: "when I press and hold on a phone, if I'm doing it on text, it highlights that word and then
  I can drag up or down to select more words and on release the menu pops up".
- **S-F5.** Moving the caret with a finger: a tap puts the caret where it lands and a handle under it; dragging the handle
  moves the caret a letter at a time, held just above the finger with the loupe showing the letters around it. Picked words
  have a handle at each end that trims or grows the pick the same way, and letting go of one opens the menu again. The
  person, 2026-12-11: "what if I just want to move the cursor on the page on my phone to edit something", and, asked about
  handles at the ends of a pick, "Add handles".
- **S-F6.** A document full screen on a phone is for writing: its Maximise, like Edit, opens the editor (not the pictures of
  the pages) and gives the page the caret. There is no Autora button or tab over it, since the document's own menu asks
  Autora; what is said shows over the page for a few seconds and fades, Autora's replies at the bottom left and the
  person's asks at the bottom right, and both stay in the conversation. The person, 2026-12-11: "after I tap maximize, on
  mobile the page is already selected and I'm editing it", and "you can remove the floating Autora button. The right click
  kind of replaces that. However, replies should pop up from auturo on the bottom left and when text is entered to Autora in
  the right click menu, it should show on the bottom right."
- **S-F7. The work has the room on a phone.** An app maximised has the whole screen, and Restore gives back the room of S-F1a. With the keyboard up the app, a
  maximised piece and the menu end where the keyboard starts (an iPhone lays it over the page; Android is asked to make the
  page shorter), so nothing being worked on or typed into is under it. Nothing hovers over a maximised piece: Autora is a
  slim tab against the screen's right edge, low, where the thumb is (the person, 2026-12-23: "The Autora tab should be
  reachable on phones. Half way up the screen makes no sense."); a finger slides it along the edge or over to the other one. A tap on it brings in the
  header, with the piece's name, Open a file…, Save, Restore and Close, and the conversation at the foot, and the work is what
  is between them, in sight and in reach, not dimmed under them. The tab is gone while the message box is there (the person, 2026-12-23: "Wait,
  if the message box is there, why is there an Autora tab?"): a grip on the box (a tap, or a pull down) or a touch in the work sends the header
  and the conversation away, and the tab is back. What is said meanwhile passes over the foot of the work as
  over a document (S-F6). The person, 2026-12-23: "That hovering Autora button also needs to be solutioned. The positioning on
  mobile is wrong."
  Reaching for the work (a touch on the board, or into a piece, which is usually a frame) folds the conversation to its
  strip, and over a maximised piece puts it away. The person, 2026-12-15: "the working area when something is maximized
  should be either the full screen, or if you're typing, the area NOT taken up by the keyboard/chat area", and, asked
  which changes, "I trust your judgment so make changes that you feel will polish the mobile experience and make it easier
  to do actual real work."

## 10. What changes from today

The current code does several things these rules remove. Each is a job, done one area at a time:

- **S-X1.** Starter panels and ghost offers (`starters` in `src/lib/panacea/kinds.ts`, `src/lib/panacea/rules.ts`,
  `suggestNow` in `server/panacea.ts`): switched off (S-A1).
- **S-X2.** Floating settings panels on the canvas (`PanelCard.tsx`, the library's panels for native work): their controls
  move into the right-click menu (S-M3, S-K6). A panel exists only when the person asked for one (S-A3).
- **S-X3.** Every app's floating tool rail and All tools grid (`docs/TOOL-RAIL.md`, rules 1–8): replaced by its right-click
  menu (S-M). The right-click menu section of that document is kept and extended to every app.
- **S-X4.** Pages' floating tool card: replaced by S-K1.
- **S-X5.** The project strip (`ProjectStrip.tsx`): moved into the chat's to-do card (S-G3).
- **S-X6.** The "put away" corner chip and panel fading: no longer needed once nothing stands on the canvas.
- **S-X7.** Long-press only selecting (`src/lib/touchSelect.ts`, "Brian's rule"): replaced by long-press opening the menu
  (S-M1).
- **S-X8.** Title bars: every app's removed; its commands go to the right-click menu and shortcuts, its name and state to
  the handle (S-W1 to S-W3).
- **S-X9.** Agent tools that place panels unasked (`panacea_place` with `ghost`, the starter panels it is told are there):
  changed to S-A2–S-A4.
- **S-X10.** The native document (`src/lib/panacea/document.ts`, `DocView.tsx`, its library panels and agent tools): retired,
  its contents opened in Pages (S-D2).
- **S-X11.** The canvas's own history track (Undo/Redo at the bottom, `useCanvas`): removed; undo is per window (S-C1).
- **S-X12.** Native pieces (photo, table, board, flowchart): frames and bars removed; given the handle (S-W2) and a
  right-click menu.
- **S-X14.** "Where work went" flows (`src/lib/panacea/flows.ts`, drag from a node to send): replaced by live links
  (section 3b); a one-time copy leaves no line.
- **S-X13.** Standard keys (S-S) wired in every window, including the embedded editors' frames.

## 11. How a change is checked

A change to Panacea is done when, in a real browser at desktop and phone size:

- **S-T1.** A new document, photo, table or app window arrives with nothing beside it.
- **S-T2.** A plain click or press on any work never opens a menu; right-click (long-press on a phone) always does, at the
  pointer, for what is under it.
- **S-T3.** Every command the app had before the change is in its menu or a shortcut (a list kept per app).
- **S-T4.** Pinning an entry puts it in the menu's top row and it is still there after a reload.
- **S-T5.** Closing the menu leaves nothing on the canvas.
- **S-T6.** No piece has a title bar or a standing frame; the handle appears on hover, focus or pick and goes after.
- **S-T10.** Every flow in S-T1 to S-T9 can be done with the keyboard alone, and a scripted pass over a canvas with one of
  each kind of piece finds no unnamed control and no invisible focus.
- **S-T9.** A link drawn from a piece's node to another shows the source live in the receiver; editing the source updates it;
  the receiver cannot edit it; closing the source keeps a snapshot; a loop is refused with a reason.
- **S-T7.** `server/handbook.ts` and its test describe what the screen shows.
- **S-T8.** Ctrl/⌘ + C, X, V, Z, Y, S do the expected thing in every window, and Ctrl+S never opens the browser's dialog.

## 12. Open questions (not yet rules)

- **Q13.** The pair table (S-L6), first pass decided: the links to get right first are **sheet range or chart → Documents
  or Slides**, **image → Documents, Slides, PDF or Video**, **document text → Slides or Board**, and **anything → Board**
  (a piece or part shown as a live card). Still to agree, receiver by receiver: exactly what is accepted from which source
  and how each is shown (a picture, a table, a chart, a clip, text).
- **Q11.** The agent's judgement on Q7's menus is a first pass: each app's menu is checked with the person when that app is
  converted (section 10).

## 13. Build order

**Visual reference:** `docs/mockups/panacea-piece-menu.html`, the clickable mockup of the handle, the right-click menu (icon
row, groups, controls inside, pins, keyboard, phone sheet), links (whole and part), the Close prompt and the first-piece hint,
in dark and light. It is the look S-W9 asks for; the shipped components match it.


One area at a time, each finished and tested (section 11) before the next:

1. **The shared piece:** the right-click menu component (icons row, groups, controls inside, pins, keys, phone sheet,
   contextual row), the handle, standard shortcuts, the Close prompt and the first-piece hint. The reference for everything
   else.
2. **Documents (Pages)** converted fully as the reference piece: title bar and tool card gone, its tools in S-K1, handbook
   and Learn updated. The native canvas document retired and its content opened in Pages (S-D2).
3. **The clutter removed** (section 10, S-X1, S-X2, S-X5, S-X6, S-X11): starter panels and offers, the project strip, the
   put-away chip, the canvas history.
4. **Spreadsheets, Slides, PDF**, then **native pieces** (images, tables, boards, flowcharts) brought into the same shape.
5. **Links** (section 3b), starting with the four pairings of Q13, once pieces share the handle and node.
6. **Media and builders** (Video, Music, 3D, Games, Apps, Web), each converted as the others were.

Each step updates `server/handbook.ts` and its test (S-G4) and keeps the spec's section 10 list true.

## Log

- 2026-12-01: written from the person's answers: settings in the right-click menu only; nothing appears on its own;
  Pages is Documents; long-press opens the menu on a phone; engines' floating bars replaced by the menu; the agent adds
  controls only when asked and may offer them in the chat; title bar holds name, Load, Save, Undo, Redo, Maximise, Close
  for every app; menu entries pin to the menu's top icon row; menus fixed per kind, adapting on top; plans live in the chat.
- 2026-12-01: the native canvas document is retired (S-D2); no canvas undo, title bars only, and standard shortcuts (copy,
  cut, paste, undo, redo, save) all around Panacea (S-C1, S-S); every native piece is a window like the apps' (section 3);
  click the name to rename (S-W2a). Q1–Q4 closed; Q8–Q9 opened.
- 2026-12-01: Q5–Q9 closed. Asked controls and bespoke pieces are light widgets (S-A3a); the icon row is up to 6 icons and
  contextual (selection, use, agent inference, recency, pins first: S-M2a); Close always asks, save-aware (S-W8); Paste makes
  work and Copy/Cut/Paste move windows on the canvas (S-S3); menu groups for Documents, Slides and PDF left to the agent
  (S-K1, S-K3, S-K4). Q10 (windowless work) opened for discussion.
- 2026-12-01: windowless (section 3 rewritten: no title bar or frame; a handle on hover/pick; commands in the right-click
  menu and shortcuts; Q10 closed). Links (section 3b): drag from a piece's node to another; live by default; edited at the
  source only; whole and part clearly distinguished; snapshot on export; loops refused. Q12–Q14 opened.
- 2026-12-01: Q12 closed (a copy leaves no line); Q14 closed (a part follows its content: S-L4a); a one-time first-piece
  hint is the single exception to "nothing appears on its own" (S-A6); pieces never overlap and can be multi-selected
  (S-C5, S-C5a).
- 2026-12-01: New menu is four tidy groups (S-C3a); the capability chooser and composer wrench are removed (S-C3b); one
  canvas per chat (S-C3c); the conversation window is always there on desktop (S-C3d).
- 2026-12-01: the dock adapts (icons for up to four pieces, a searchable Pieces list beyond; always zoom out, show all,
  Follow: S-C1a); Follow is on by default and yields to the person (S-C4); linking on a phone is by dragging the node or by
  Link to… (S-L1a, S-F3); everything is keyboard-operable and accessible, tested (S-Y, S-T10).
- 2026-12-01: Q13 first pass (sheet to doc or slides, image to doc/slides/PDF/video, doc text to slides or board, anything
  to board); Learn rings the piece, waits for the person to open the menu, then rings group and entry (S-G5); agent changes
  glow where they land, History in the menu (S-G7); build order agreed (section 13).
- 2026-12-01: widgets are shared values or direct controls (S-A3b); a dropped file becomes the right piece (S-C7); the agent
  at work is shown by a quiet pulse on the handle (S-G8); a clickable mockup is the visual reference (section 13).
- 2026-12-11: picking words and moving the caret with a finger in a document (S-F4, S-F5); a document full screen on a phone
  opens ready to type, with no bubble button, and what is said passes over the page (S-F6). From the person's requests of
  2026-12-11.
- 2026-12-12: a menu opened by a finger brings no keyboard until its Ask field is tapped; an ask from the menu is about the
  picked words, the whole document only when nothing is picked (S-M9). From the person's request of 2026-12-12.
- 2026-12-15: the work has the room on a phone: full screen when maximised, above the keyboard and the conversation while
  typing, and reaching into a piece folds the conversation (S-F7). From the person's request of 2026-12-15.
- 2026-12-21: the handle is the piece's header and holds its first-click controls: name, Saving… / Not saved, Open and
  Save for work kept as a file, and Close on every piece (S-W2); one File group in one order and one vocabulary for every
  kind (S-W3); Take control and who writes in the Autora group (S-W6); every piece's menu has the Documents shape with ten
  defaults (S-M2, S-M2a, S-M2b); a widget's × puts it away (S-W8, S-A3a); the canvas menu's Add piece… is New › Think &
  data › Control…, Load canvas… is Open a file… (S-C3, S-C3a); Tidy is not in the dock (S-C1a). From the person's request
  of 2026-12-21 ("I believe you are smarter than me here. Ensure consistency all around"), on `docs/PANACEA-CONSISTENCY.md`.
- 2026-12-22: on a desktop the conversation is a full-height column set into the left of the page, with a width of its own and
  only its right edge to pull, instead of a window floating over the canvas; a maximised piece fills everything beside it
  (S-C1, S-C3d, S-W4). From the person's request of 2026-12-22 (quoted in S-C3d).
- 2026-12-23: a maximised piece has the whole work area, the strip above it included (S-W4), and the dock tucks behind the
  right edge meanwhile (S-C1a, S-W7). From the person's requests of 2026-12-23 (quoted there), who left the way to do it
  open ("Use your best judgement", "Figure out the best way to do that"): the handle in the header with Restore on it (S-W2),
  the tab, and Maximise in the dock are Autora's choice, for the person to change.
- 2026-12-23: in the dark theme documents and PDFs are on dark pages (S-W1a), from the person's words that day (quoted
  there). The switch that turns it off, and leaving slides as designed, are Autora's choice, for the person to change.
- 2026-12-23: on a phone a maximised piece leaves nothing of the canvas in sight (S-W4), and the round Autora button that
  floated over it is a slim tab at the edge that brings in the header and the conversation (S-F7). From the person's words that
  day (quoted there), who left the way open ("I'll leave it to you to make sure it's good"): the tab, and Save, Restore and
  Close in the header it brings, are Autora's choice, for the person to change.
- 2026-12-23: on a phone the piece being worked on has all the room between the header and the message box (S-F1a, S-W4,
  S-C1a). From the person's words that day (quoted there): that no grid shows behind a tool is theirs; the handle in the
  header, the canvas by Show all work, and the tap on a piece there are Autora's choice, for the person to change.
- 2027-01-01: on a phone an app's menu is in its card, along the bottom, and no longer a card of its own over the chat (S-F2a), from the
  person's words that day.
- 2026-12-31: on a phone every menu stands over the conversation and moves up for typing (S-F2a), from the person's words that day
  (quoted there). That the menu stays open while the model is turned, one level at a time with Back, and the model keeping a share of
  the room above the keyboard are Autora's choice, for the person to change. It began with 3D, and the other apps followed the same day; that the
  menu fills its card (S-F2b) is theirs too, and how (how many to a row, the tabs, the pin at the top) is Autora's choice.
- 2026-12-31, later: on a phone the menu is a bar over a chat that moves down for it (S-F2a, S-F2b), and numbers slide (S-F2c), from
  the person's words that day (quoted there). It replaces the card of named icons and groups of that morning. Seven tools and More, which
  seven, the × at the end, and Undo's place are Autora's choice, for the person to change.
- 2027-01-02: the person answered the open questions of the review of January 2027. The conversation has the room while the canvas is
  empty (S-C3d, S-F1a); a menu keeps off the words it is about (S-M1). How much room (half a desktop's page, a phone's full sheet),
  and that it waits until something has been said, are Autora's choice, for the person to change. What P2-E1 to E11 in `Phase2.md` say
  was built suits them as it is.
