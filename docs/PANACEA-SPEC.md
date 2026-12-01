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
- **S-P2. The work is what you see.** At rest, the screen shows the work and very little else: the canvas, the windows of
  work with their title bars, the conversation and the jump/zoom dock (S-C1). Nothing else stands on the screen.
- **S-P3. Settings come when called.** A piece of work's settings live in its right-click menu (S-M), opened by the person.
  They are not placed beside the work, floated over it, or docked around it.
- **S-P4. Nothing appears on its own.** New work arrives alone. No starter panels, no offered "ghost" panels, no hints and no
  empty-state text (S-A).
- **S-P5. Remove friction, keep creativity** (CLAUDE.md, core principle). The agent does non-creative work completely and
  guides on creative work, and the person's words, story, melody and design stay theirs (S-G).
- **S-P6. Modern and beautiful.** Every control is drawn in Autora's design language (`docs/DESIGN.md`: tokens for type,
  radii, motion and colour). One look across every app; no engine's own chrome showing through.
- **S-P7. Nothing lost.** Removing chrome never removes an ability. Every command a bar, ribbon, panel or grid offered
  today is reachable from the right-click menu or the title bar.

## 2. The canvas

- **S-C1. Always visible**, and nothing else at rest:
  1. the **conversation window** (on a phone, its sheet);
  2. the **jump/zoom dock** at the top right: jump to a piece of work, zoom out, show all work.

  The canvas has no undo/redo of its own: undo and redo are each window's (S-W2) and the standard keys (S-S).
- **S-C2. Everything else appears only when needed and goes when it is not**: a menu while it is open, a dialog while it
  asks something, a selection's handles while something is selected, a drag's guides while dragging. The "put away" chip,
  the project strip, ghost panels, starter panels and standing instruction text do not exist (see S-A and S-X).
- **S-C3. Right-click on the empty canvas** (long-press on a phone) gives the canvas menu: **New** (Document, Spreadsheet,
  Slides, PDF, Board, Flowchart, and every other kind of work Panacea makes), **Open file…**, **Paste**, **View** (zoom,
  show all, tidy).
  Double-click on the empty canvas is not a second menu.
- **S-C4. The camera is the person's.** Autora may move the view to new work only while the person has not moved it, is not
  typing and is not dragging (Follow). New work lands where it can be seen, clear of the conversation and the dock.
- **S-C5. Work never lands on other work.** A new window is placed in free space; nothing is moved out of its way that the
  person placed.
- **S-C6. Connections between pieces** (dragging work from one window to another, the dashed line showing where work went)
  stay. The drag starts from the window's title bar; "Send to…" is also in the window's right-click menu.

## 3. Every window

Every piece of work on the canvas is a window, with the same title bar and a right-click menu: an app's (Documents,
Spreadsheets, PDF, Video…) and a native one (a photo, a table, a board, a flowchart) alike. There is no second kind of
piece on the canvas with its own rules.

- **S-W1. The title bar is the window's header bar.** There is no second bar under it: no ribbon, no menu bar, no tool bar,
  no floating tool rail, no "All tools" grid.
- **S-W2. Every title bar holds, for every app, in this order:** the **file name** (left); then **Load**, **Save**, **Undo**,
  **Redo**; then **Maximise** and **Close** (right). Nothing else is required there. Undo and Redo in a title bar act on that
  window's work.
- **S-W2a. Click the name to rename.** Clicking the file name edits it in place; Enter or a click away keeps it, Escape
  leaves it as it was. Dragging from the name still moves the window.
- **S-W3. Modern and beautiful.** One height and one style for every app; icons, not words, with a tooltip naming each;
  quiet (muted) at rest and full strength on hover or focus; the file name in the title type; drawn with the design tokens
  (S-P6). Any engine's own title or menu bar is hidden.
- **S-W4. The title bar moves the window**; the bottom-right corner sizes it. Maximise fills the visible work area; pressed
  again it gives the window back.
- **S-W5. Saving is silent.** Only "Saving…" and "Not saved" are ever said; never "Saved as you go" or similar.
- **S-W6. Everything else a window can do is in its right-click menu** (S-M): Export, Send to…, Rename, Duplicate, who writes
  (You write / Autora writes), Take control, and every editing tool.
- **S-W7. A maximised window hides the others** (they stay loaded) and the dock and undo/redo stay usable over it.
- **S-W8. Close always asks.** Closing anything (a window, a widget, an empty one) asks first. With unsaved work: **Save /
  Don't save / Cancel**. With nothing unsaved: **Close / Cancel**. There is no canvas undo to fall back on (S-C1), so the
  prompt is the safeguard. The standard shortcut to close asks the same way.

## 3a. Standard keys, everywhere

- **S-S1.** The standard shortcuts work all around Panacea, in every window, native or hosted: **Copy** (Ctrl+C / ⌘C),
  **Cut** (Ctrl+X / ⌘X), **Paste** (Ctrl+V / ⌘V), **Undo** (Ctrl+Z / ⌘Z), **Redo** (Ctrl+Y and Ctrl+Shift+Z / ⌘⇧Z) and
  **Save** (Ctrl+S / ⌘S). The browser's own Save dialog never opens.
- **S-S2. They act on what has focus.** Inside a window: that window's selection and that window's undo history, the same
  as its title bar's Undo, Redo and Save. Each engine's own shortcuts are passed through, not swallowed by the page.
- **S-S3. On the empty canvas:** **Paste** makes work from what is pasted (a picture becomes an image window, rows a
  spreadsheet, text a Pages document). With a window picked: **Copy** copies it (its file), **Cut** takes it off the canvas
  to be pasted back like moving a file (Cut asks as Close does, S-W8, when it has unsaved work), and **Paste** puts a copy
  on the canvas. Undo and Redo do nothing on the empty canvas (there is no canvas history, S-C1).
- **S-S4.** Every menu entry that has a shortcut shows it, and the agent's manual names them.

## 4. The right-click menu

The one place for settings and tools. It builds on the menu Sheets already has (`docs/TOOL-RAIL.md`, "The right-click
menu"), and replaces every floating bar, "All tools" grid and settings panel.

- **S-M1. Opening.** Right-click on any piece of work opens that work's menu at the pointer, for what is under the pointer
  or selected (a word, a cell, a clip, a photo, a card). On a phone, **long-press opens it** (this replaces the earlier rule
  that a long press only selects and a "⋯" opens the menu). The keyboard's menu key and Shift+F10 open it at the selection.
  A plain click or press never opens it.
- **S-M2. Shape.** At the top, a **row of up to 6 icons** (S-M2a), then a short list of **groups** (e.g. Text, Paragraph,
  Insert, Page, Review, File, Autora); a group opens beside the menu to its entries.
- **S-M2a. The icon row is contextual and intelligent, never a static list.** Its slots are filled, in this order, by:
  (1) what the person has **pinned** that applies to the selection; (2) what **applies to what is selected right now** (a word,
  a paragraph, a table, a picture, a clip); (3) what the person **uses most** for this kind of work (learned, per person);
  (4) what the **agent infers** the work needs next from its situation (a letter, a budget, a story draft); (5) what the
  person **just used or just undid**, kept close for a moment, then let go. Each kind of work starts from sensible defaults
  (S-K). The row only ever holds entries from the kind's defined menu (S-M6), and every entry in it is also in its group.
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
  most rises to the top row after pins. It never adds entries that are not in the defined menu.
- **S-M7. One component.** The menu is one Autora component used by every app, native and hosted. An embedded editor tells
  it the selection and runs its own command for each entry (as `office/shim/rail.js` does for Sheets); it does not draw a
  menu of its own.
- **S-M8. Keys.** Up and down move, Right enters a group, Left leaves it, Enter acts, P pins, Escape closes.
- **S-M9. Ask Autora.** Every menu has **Ask Autora** (in its Autora group): it starts a message about what is selected.

## 5. Menus by kind of work

The defined base for each kind (S-M6). Entries are the app's real commands; every command the app had in its bars, ribbon,
grid or panels must be in one of these groups (S-P7). Lists marked *(draft)* still need the person's confirmation.

- **S-K1. Documents** (Pages, `.docx`). Top row to start: Bold, Italic, Underline, Bullets, Numbering. Groups: **Text**
  (font, size, colour, highlight, strikethrough, clear formatting), **Paragraph** (style, alignment, line spacing,
  indent/outdent, lists), **Styles** (heading and named styles), **Find & replace**, **Insert** (table, picture, link, page break, header/footer, contents), **Page** (size, margins,
  orientation, columns), **Review** (comments, track changes, word count, spelling), **File** (export, Send to…, rename),
  **Autora** (Ask Autora, You write / Autora writes). The person delegated the final grouping to the agent's judgement.
- **S-K2. Spreadsheets** (Sheets, `.xlsx`). As built (`docs/TOOL-RAIL.md`): Formatting, Data, Formula, Autora; top row Bold,
  Italic, Cell colour, AutoSum, plus File.
- **S-K3. Slides** (`.pptx`). Groups: Slide (new, layout, duplicate, delete), Text, Insert (picture, shape, table, chart),
  Arrange, Format, Present, File, Autora. The person delegated the final grouping to the agent's judgement.
- **S-K4. PDF.** Groups: Mark up (text, highlight, draw, shapes, note, stamps), Sign, Fill, Redact, Insert (image, stamp, text box), Pages (organise,
  merge, split, compress), File, Autora. The person delegated the final grouping to the agent's judgement.
- **S-K5. Images, Video, Music, 3D, Games, Web, Apps.** Each app's current tools, grouped the same way; written here as each
  app is converted. *(draft)*
- **S-K6. Native canvas work** (a photo's adjustments, a table's filters, a board's cards and links): each is a window
  (section 3) whose settings move from panels into this menu in the same way. *(draft)*

## 6. What appears on its own

- **S-A1. Nothing.** New work arrives with no panels, no offers, no hints. The local rules that opened starter panels and
  offered ghosts, and the background suggester that offered panels while the person worked, are switched off.
- **S-A2. The agent changes the work directly.** Asked to make a heading bold, it makes it bold; it does not put a panel on
  the canvas for the person to press.
- **S-A3. A control only when asked.** The agent adds a control to the canvas only when the person asks for one ("give me a
  slider for the budget"). It is a **light widget** (S-A3a), not a window.
- **S-A3a. Light widgets.** A control the person asked for, and a bespoke piece the agent builds, is a small floating widget
  with a name and a Close button only (no Load, Save, Undo or Redo). It moves by its name, is kept with the canvas, has no
  right-click menu of its own beyond Close, Rename and Unpin from the canvas, and is the only exception to S-W (everything
  else on the canvas is a window).
- **S-A4. Offering is done in the chat.** When the agent thinks a control would help, it may say so in the chat with one
  **Add** button; nothing reaches the canvas until the person presses it.
- **S-A5. Companion and presence** (watching what the person does) may inform what the agent says in the chat. They never
  put anything on the canvas.

## 7. Documents

- **S-D1. Documents is Pages.** "Documents" in Panacea (the capability chooser, the canvas menu's New, the dock) is the Pages
  editor working on a `.docx`. A written document of any kind goes there.
- **S-D2. The native canvas document is retired.** No text document is typed straight on the canvas. Pasted or dropped
  text, a Markdown or text file, and every "make a document" open in Pages. The agent's tools for the native document
  (`panacea_doc`, `panacea_look doc:`, `panacea_surface document`) go with it; existing canvases with one are opened as a
  Pages document.
- **S-D3. Pages follows this whole document**: its title bar is S-W2, its floating tool card goes, and its tools move into
  its right-click menu (S-K1).

## 8. The agent in Panacea

- **S-G1. Whose words.** Creative work (a story, a poem, an essay, a melody, a design, a world) is the person's: the agent
  structures, asks, critiques and suggests, and does not write it, enforced in the tools, not by prompt (CLAUDE.md).
  Productivity work (a report, a form, minutes, a letter) the agent does in full. The window says which (You write / Autora
  writes, in its right-click menu) and the person can change it.
- **S-G2. The agent knows what is selected.** When the person says "this", it means what they have selected, and the agent
  is told what that is.
- **S-G3. Plans live in the chat.** A multi-step piece of work's plan, its steps, its decisions and its Approve live in the
  conversation's to-do card, not on the canvas.
- **S-G4. The agent's manual matches the screen.** Every change to a window, its title bar or its menu changes that window's
  entry in `server/handbook.ts` in the same commit (CLAUDE.md).
- **S-G5. Learn mode points at real controls.** A lesson's steps name the menu entries and title-bar buttons that are really
  there (open the right-click menu, then the entry), never a removed bar.
- **S-G6. No agent cursor.** The agent works at its own speed and the window shows the result (CLAUDE.md).

## 9. Phone

- **S-F1.** The same rules, with long-press for right-click (S-M1). The conversation is a sheet over the foot of the canvas;
  the dock folds into one button until tapped; a window's title bar keeps S-W2, shrinking the name first.
- **S-F2.** A menu on a phone opens as a sheet from the bottom, with the same top icon row and groups, sized for a finger.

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
- **S-X8.** Title bars: every app's brought to S-W2 and S-W3.
- **S-X9.** Agent tools that place panels unasked (`panacea_place` with `ghost`, the starter panels it is told are there):
  changed to S-A2–S-A4.
- **S-X10.** The native document (`src/lib/panacea/document.ts`, `DocView.tsx`, its library panels and agent tools): retired,
  its contents opened in Pages (S-D2).
- **S-X11.** The canvas's own history track (Undo/Redo at the bottom, `useCanvas`): removed; undo is per window (S-C1).
- **S-X12.** Native pieces (photo, table, board, flowchart): given the window title bar of S-W2 and a right-click menu.
- **S-X13.** Standard keys (S-S) wired in every window, including the embedded editors' frames.

## 11. How a change is checked

A change to Panacea is done when, in a real browser at desktop and phone size:

- **S-T1.** A new document, photo, table or app window arrives with nothing beside it.
- **S-T2.** A plain click or press on any work never opens a menu; right-click (long-press on a phone) always does, at the
  pointer, for what is under it.
- **S-T3.** Every command the app had before the change is in its menu or title bar (a list kept per app).
- **S-T4.** Pinning an entry puts it in the menu's top row and it is still there after a reload.
- **S-T5.** Closing the menu leaves nothing on the canvas.
- **S-T6.** The title bar shows exactly S-W2 in every app.
- **S-T7.** `server/handbook.ts` and its test describe what the screen shows.
- **S-T8.** Ctrl/⌘ + C, X, V, Z, Y, S do the expected thing in every window, and Ctrl+S never opens the browser's dialog.

## 12. Open questions (not yet rules)

- **Q10.** *Should "windows" be a thing at all?* The person asked: bounded work (a page, a sheet, a photo) keeps its natural
  edges; unbounded work (a 3D object, a scene) floats on the canvas with no frame; Close, Save, Rename, Undo, Redo then live
  in the right-click menu and the shortcuts, not in a title bar. To be discussed before section 3 is built; it would replace
  S-W1 to S-W3 for unbounded pieces and change S-W8 (where Close lives) and S-C6 (where a drag starts).
- **Q11.** The agent's judgement on Q7's menus is a first pass: each app's menu is checked with the person when that app is
  converted (section 10).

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
