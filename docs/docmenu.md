# Doc menu and doc-chat fixes (one branch)

Six changes to the Pages menu and the way a document talks to the chat. Read this, then CLAUDE.md.

## 1. A document edit answers without thinking

Typed turns never send a thinking flag, so they fall through to the model default (thinking on). A turn that
comes from a document should be quick.

- `server.ts`: `TurnOpts` already has `quick`. Add `fromDoc?: boolean`. In `beginTurn`, where `quick` is computed
  (~line 4067), make a `fromDoc` turn quick too: `const quick = opts.quick ?? opts.fromDoc ?? (...)`.
- The `/api/sessions/:id/message` handler passes `fromDoc` when the body has `fromDoc: true`.
- `src/components/OfficeWindow.tsx`, the `ask-selection` case: send `fromDoc: true` in the POST body.
- Keep the existing `opts.quick` behaviour exactly: a quick turn already sends `thinking: "off"` and low effort.
  Do not change anything else about quick turns.

## 2. The menu closes when the person clicks off it

Reproduce first: open the Pages menu, click empty space in the page. The scrim is `pointer-events: none` and the
panel's own `pointerdown` is `preventDefault`ed, so nothing closes it.

- In the panel's `pointerdown` handler, close the menu when the press is on the editor surface (`.ProseMirror` or
  the page body), not on a panel, a row, the launcher or the ask row.
- Keep the picked words picked: the editor's selection must not be lost by the closing press.
- Escape, wheel, resize and blur keep working as they do now.

## 3. `#` in a document opens the chat, `/` references a file

Both fire only mid-line or on an empty line, and `#` never when it would start a heading (the person's choice:
mid-line and empty line, except heading).

- In the editor's keydown (capture, before ProseMirror inserts the character), for a plain `#` or `/` with no
  modifier: fire when the caret is mid-line (text after it), or the line is empty. For `#` on an empty line, do
  not fire when the next typed character would make a heading — fire only when the line is empty and the
  person has already typed something after it, or the caret is mid-line. Simplest rule that matches what he
  asked: mid-line always; at the very start of an empty line only after the line has a space or another word.
- `#` → the existing ask popover (`openAsk`), focused, with the picked words as its range.
- `/` → the same popover with a file picker: typing filters the session's artifacts (the host already knows
  them; add a host op `list-artifacts` answered in `OfficeWindow.tsx` from the artifacts the window has, or a
  small fetch to `/api/artifacts` if one exists). The top 3 matches show as rows; Enter attaches the chosen
  artifact id to the instruction sent by `ask-selection`.
- The character that triggered the popover is not left in the document.

## 4. The ten quick icons are two rows of five

The person's choice (2026-12-10): two rows, not one and not three. `#autora-pmenu .pm-icons` is
`repeat(5, minmax(0, 1fr))` on desktop and on a phone, which opens the same floating menu (S-F2), and the panel is 208px.

- The panel shrinks to the viewport (max-width) with the icons scaling rather than wrapping, so the grid never
  becomes a third row.
- On a phone the same five across, in the same floating panel, kept above the keyboard.
- Nothing sits under the grid: the Recent strip is gone (also his choice), so the ten icons are the whole top of the menu.

## 5. The sub-menus nest under All commands

The root panel is twelve rows. It becomes: launcher, the ten icons, then **All commands**
(and the Autora row), with Text, Paragraph, Styles, Find & replace, Insert, Page, Review, Edit and File nested
under it.

- `PIECE_GROUPS` stays the source of the groups; the root only renders `All commands` and `Autora`.
- Opening `All commands` opens a second panel listing the groups, and each group opens its entries as a third
  panel (the existing `openGroup`/`trim` depth machinery already handles three levels).
- Keyboard: ArrowRight on a group opens it, ArrowLeft goes back, Escape steps back one level then closes.
- No list under All commands is one long scroll (0.9.438). A group longer than twelve entries keeps its named entries,
  then a line, then one sub-menu per ribbon tab for what the ribbon scan added (Page: `Layout tab`, `Design tab`).
  The ribbon commands no group names come as one sub-menu per tab (`Home tab`, `Draw tab`, `View tab`) instead of
  one flat `More` list; twelve or fewer stay a single `More`. `pieceNest` and `pieceTabGroups` sit beside
  `pieceRootGroups`, and `openGroup` draws a group's own entries first and its sub-menus after them.

## 6. Typing in the launcher surfaces the top three tools

`pieceMatch` returns every match and the whole grid lights up. Keep the matching, change the presentation:

- The top three matches show as a short list under the launcher input (the existing `.pm-askrow` styling), each
  with its icon and label, the first one marked as what Enter takes.
- ArrowDown walks the three, Enter presses the highlighted one. A word that matches nothing still sends to
  Autora as it does now.
- Only the three are lit in the grid, not every match.

## 7. Ask Autora suggests while typing (0.9.437)

The box `#` opens (`openAsk`, not the `/` file picker) shows up to three suggestions under the input as the person types:

- Earlier requests that start with the text (newest first), then commands that match the word being typed
  (`askCommandWord`: the whole text while it is one word, else the last word of three letters or more, matched with
  `pieceTopHits` over pins, defaults and every `SAYS` command), then earlier requests that only contain the text.
- Nothing is highlighted until ArrowDown, so Enter still sends what was typed. ArrowDown/ArrowUp walk the rows and come
  back to the box; Escape on a row returns to the box.
- A request picked goes into the box to send or edit. A command picked closes the popover, restores the picked words and runs.
- Sent requests (from this box, the menu's ask field and the launcher) are kept newest first, twenty at most, in
  `localStorage` under the piece store's `asks` key, on that browser only.
- Pure helpers are between `askSuggest:begin` and `askSuggest:end`; `tests/ask-autocomplete.test.ts` covers them.


- `node --check office/shim/rail.js`
- `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` and the same for `tsconfig.server.json`
- eslint the changed files one at a time with `--max-old-space-size=3000`
- `node node_modules/.bin/tsx tests/office.test.ts`, `tests/rail-card.test.ts`, `tests/office-shim-boot.test.ts`,
  `tests/loadfile.test.ts`, `tests/officedesk.test.ts` — to a log, echo the real exit
- Add a test for: click-off closes the menu; `#` and `/` fire mid-line and not on a heading; ten icons are two rows of five;
  the root panel has no group rows; three suggestions at most.

Commit on the branch, push it, do not open the PR. Do not bump the version: the manager resolves that.
Say what you did not do.
