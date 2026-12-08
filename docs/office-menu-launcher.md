# Office context menu: pinned grid + local command launcher

## Why

The right-click menu in the office editors is a nested list of groups. Brian's verdict: too many entries, most of them rarely used, and the ones that are there often do nothing. The menu must become a short, fast surface: a fixed grid of the things you use, a box that runs a typed command instantly, and nothing else. Rare tools surface through the box, not as rows.

## Where

`office/shim/rail.js`. The current menu is `MENU` / `menuEntry` / `openMenu` / `showGroup` / `askField` (around lines 1271-1494). `MENU` is `sheets` only, so Pages and Slides have no menu at all. Styles are in this file's stylesheet; the menu classes are `am-*`.

## Shape, top to bottom

1. **Autora box**, at the very top. Typing runs a LOCAL prefix match against the per-app command table. No model call, no network, no debounce.
2. **Suggestion list** under the box, showing matches as you type. The active match is highlighted. Enter runs the active match.
3. **"Ask Autora: <text>"** as the last row of the suggestion list. Reachable with ArrowDown, and by Shift+Enter from the box. Sends the typed text plus the current selection through the existing `doAsk` / `ask-selection` host op. This is the only route to the model: an unmatched word on plain Enter must NOT go to chat.
4. **Pin grid**: 10 slots, 5 columns by 2 rows, icon buttons, one press each. Slots are fixed per app and never reorder. Per-app defaults below. Every pin carries `title` and `aria-label` with its name and its keyboard shortcut.
5. **Recent strip**: 3 slots beside the grid, most recent first, the only part that changes with use. A command run from the box lands here. It never displaces a pin.

## Command table

One table per app, each entry `{ id, label, aliases, key, icon, run }`. Only entries that actually fire may be listed. Drop the placeholder ids that resolve to nothing rather than drawing dead rows. If a group's commands have no working target, the group goes.

Defaults, in slot order:
- pages: bold, italic, bullets, numbered, heading, quote, table, link, undo, clear-format
- sheets: bold, italic, underline, fill, autosum, sort, insert-row, insert-col, undo, clear-format
- slides: bold, italic, bullets, numbered, heading, link, duplicate, delete, undo, clear-format

## Matching

Strict order: exact label or alias, then word prefix, then substring. `bold` must beat `border` at every step. A tie needs arrow selection, never a guess. Empty box shows no suggestions.

## Keys

- Printable key while focus is on the menu container moves focus into the box and types.
- **Do not focus the box on open.** Focus stays on the menu container, so the editor keeps its shortcuts.
- Ctrl/Cmd combinations are forwarded to the editor and close the menu: Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Z, Ctrl+Y, Ctrl+A, Ctrl+C, Ctrl+V, Ctrl+X. Forwarded whether the box is empty or not.
- ArrowDown/ArrowUp walk the suggestions. Tab leaves the box for the pins. Escape closes and restores the exact selection range.
- Long-press still opens the menu on touch.

## Position

Anchor below the selection's bounding rect, flip above when there is no room, clamp to the viewport. It must never cover the selection.

## Accessibility

`role="dialog"` on the menu, `aria-label` on every icon, `aria-activedescendant` on the suggestion list, `aria-expanded` where a row opens something.

## Tests

Extend `tests/ui-office-menu.test.ts`. Required cases: a typed letter reaches the box; `bol` + Enter applies bold; an unmatched word on Enter does not call the chat; the Ask Autora row does; Ctrl+B passes through while the menu is open; Escape restores the selection; the grid is identical after ten uses; the recent strip reorders without moving a pin; the menu opens in pages and slides.

Run the focused test, the other office tests, and the typecheck. All must pass.

## Gate

```
node --check office/shim/rail.js
node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit
node node_modules/.bin/tsx tests/ui-office-menu.test.ts
for t in office rail-card office-shim-boot officedesk; do node node_modules/.bin/tsx tests/$t.test.ts; done
```

## Commit

Commit honestly on branch `office-menu-launcher`, push it. Do not open the PR and do not touch the version number. Report the branch, the test output, and every command you dropped and why.
