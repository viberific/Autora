# What a document asks Autora, and what the person chose for its menu

The menu itself is docs/PANACEA-SPEC.md, sections 4 and 5; how it is built is docs/MODULES.md, "The office editors' menu". This page keeps the
choices the person made about it and how words get from a document, a sheet or a deck to the chat (`office/shim/ask.js`, `src/lib/officeAsk.ts`).

## 1. A question from the document is answered quickly

What is typed at `#`, in Ask Autora or in the menu goes to the chat as the person's message, with what they had picked. It is sent with
`fromDoc: true`, and such a turn is a quick one (`beginTurn` in `server.ts`): no thinking, low effort.

## 2. A press elsewhere only puts the menu away

In a document that press does nothing else: the picked words stay picked. On a sheet or a slide it is a press like any other. Escape, a scroll
and a resize close it too.

## 3. `#` opens Ask Autora, `/` names a file

**The person's choice: mid-line and on an empty line, except where `#` starts a heading.** The rule is `docTrigger` in `office/shim/ask.js`:

- A plain `#` in the middle of a line, or over picked words, opens the small Ask Autora box at the caret, with the caret in its field. At the
  start of an empty line (`#`, `##`...) it types, for a heading.
- A plain `/` opens the same box to pick a file: typing filters the chat's artifacts (and its folder's), the best three show, and Enter puts one
  with the question.
- The character that opened the box is not left in the document. Escape gives the caret back where it was.

## 4. The ten quick icons are two rows of five

**The person's choice (2026-12-10): two rows, not one and not three, on every screen.** The icons keep their size and their places; a finger gets
taller rows under them, not bigger icons. Nothing sits under the grid: the Recent strip is gone (also their choice).

## 5. The groups nest under All commands

The menu's first panel is the Ask Autora field, the ten icons, **All commands** and **Autora**. The groups are inside All commands, by what they are
about: what is under the pointer first, then the ones that are always there. A long group has groups of its own; none is named for an old ribbon tab.

## 6. Typing in the field finds a command

The best three show under the field, the first one chosen, and Enter runs it; the arrows walk them. The last row sends the words to Autora, and so
does Enter when nothing is called that. How well a command answers is `commandScore` in `office/shim/rail.js`: its name, the other words it goes by
(`says` in the map), then its group.

## 7. Ask Autora suggests while typing

The box `#` opens shows up to three suggestions: earlier requests that start with the text (newest first), then commands that match the word being
typed, then earlier requests that contain it. Nothing is chosen until ArrowDown, so Enter still sends what was typed. A request picked goes into the box
to send or change; a command picked closes the box and runs on the picked words. Twenty requests are kept, for that browser and that kind of file.

Tests: `tests/docmenu.test.ts`, `tests/ask-autocomplete.test.ts`, `tests/menu-clickoff.test.ts`, `tests/ui-office-launcher.test.ts`.
