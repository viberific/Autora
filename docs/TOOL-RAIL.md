# The tool rail: one interface for every Autora app

**On the canvas this is history.** A piece of Panacea has no rail and no All tools grid: every tool is in its right-click menu
(docs/PANACEA-SPEC.md, S-X3), and that spec wins wherever this page says otherwise. The rail below is what an editor wears where it still
runs outside a piece (Spectra without `piece=1`, OpenCut without `piece=1`, Autora 3D's own build).

Reference: `docs/mockups/pdf-tool-rail.html` (open it in a browser; it works at desktop and phone width).
Live copy of the first version: https://claude.ai/artifact/A5vaGaNwJ8EFLA35jv3gDL

## The rules

1. **One floating rail.** Desktop: vertical pill on the right, centred. Phone: the dock along the bottom.
   The old menu bar, toolbar, tabs, side rail and tool dock are folded away, not deleted.
2. **Tool colours are SecurePDF's, per tool.** Round buttons; inactive = tinted background (16%) with the
   coloured icon, active = solid colour with a white icon and a glow. Select blue, Text emerald, Highlight
   amber, Draw purple, Shapes indigo, Note sky, Stamps gold (amber-600), Redact rose, Sign cyan. Icons are
   lucide's (MousePointer, Type, Highlighter, PenTool, Square, MessageSquare, Award, Eraser, Signature).
   Surfaces, type and motion stay Autora's (`src/styles.css`: violet accent, blue-black ladder, one easing).
   A new app picks a colour for each of its tools in the same family.
3. **The bar never scrolls, in either direction.** It shows only as many tools as fit the space the page
   has (measure with a `ResizeObserver`) and the grid button is always last, after a divider.
4. **The grid button opens "All tools"**: every tool the app has, grouped, each tile in its tool's colour.
   A modal in the centre of the screen on desktop and phone alike, over a dimmed backdrop.
5. **The bar follows the work** (`needed` on `RailTool`, `useFading` in `src/lib/toolrail.ts`): a window says when each tool is useful (nothing picked, no
   track, nothing placed yet) and the bar shows only those; the rest fade out of the bar, fade back in when the work needs them, and are
   always in All tools with what they need said.
5. **Desktop: pin and unpin.** Each tile has a pin; pinned tools are what the bar shows, in pin order.
   Pinning beyond what fits is refused ("The bar is full"). "Reset bar" restores the defaults. Pins are kept
   per app (per person); the mockup uses `localStorage`.
6. **Phone: no pinning.** The bar is the app's default tools, as many as fit; the person taps the grid
   button, then the tool they want. The default tools are the same on desktop until the person pins others.
7. **Options tray, compact on a phone**: no field labels or long hints; the tool's icon and name, its
   controls and the close button share one wrapped row (title and controls first, close pinned top right),
   with one short hint line only where the tool needs it (Redact, Note). A tray is 46px (Highlight) to about
   150px (Sign), never a stack of labelled rows. Only the open tool's settings (colour, size, hints), beside the rail on desktop and
   above the dock on a phone, in the tool's colour. Tools with no settings still show a one-line tray.
8. **Colour and thickness trays share one shape**: Highlight, Draw, Text and Shapes show the tool's icon, three
   colour swatches, a colour wheel (opens the system picker; shows the picked colour) and one slider (thickness,
   or size for Text). Draw, Shapes and Text use red, blue and black; Highlight uses yellow, green and pink
   (black would hide the text; that is Redact). Shapes adds the shape type (Box, Circle, Line, Arrow) before the
   colours: a pill on desktop, and on a phone a round shape button at the left of the row, with a small rotate
   badge in its corner, that steps through the shapes on each tap (Box first). On a phone the tool name is
   dropped and every one of these trays, Shapes included, is a single ~50px row.
9. **Top bar stays slim**: menu (what the menu bar held), pages/outline toggle, title, undo/redo, find, export.
10. **Phone bar defaults leave out Note and Stamps** (they stay in the grid) so the icons can be bigger:
   Select, Text, Highlight, Draw, Shapes, Redact, Sign. Desktop defaults keep all nine.
11. **Redact is tap-to-redact.** Tap text and the tool detects what is there (a word, or a line: a setting in
    the tray) and covers it; the new redaction is selected with handles on its four sides so the person can
    change its dimensions. Dragging over an area still draws a box, for anything that is not text. The text is
    removed from the file, not covered. In the real editor this means hit-testing pdf.js text items at the tap.
12. **Signatures are Sign (draw) or Type only. No image.** Then tap the page to place it.
13. Keep the editor's own commands underneath (as `spectra-editor/src/autora/rail.tsx` does with
   `invokeCommand`): restyle and re-arrange, do not re-implement.

## The right-click menu

What replaced the rail on the canvas: docs/PANACEA-SPEC.md, sections 4 and 5. Documents, Sheets and Slides: docs/MODULES.md, "The office
editors' menu". Music, Video, Images, 3D, Games, Apps, Web and Phone: docs/MEDIA-MENUS.md.

## Sizes (every app's bar, the same numbers)

The desktop bar is the size of the rest of Autora's chrome, not bigger: **34px round buttons with 18px icons, 3px apart, 5px of
padding (46px across with its border), 10px from the window's right edge**, a 20px divider before the grid button. The window
keeps 60px clear on its right for it, and a tool's card sits 64px from the edge. A phone's dock stays 40px buttons, 2px apart.
The numbers are written in each implementation: `src/components/ToolRail.tsx` + `src/rail.css` (Music, Video), `spectra-editor/src/autora/rail.tsx` +
`spectra-editor/overlay/renderer/autora.css` (PDF), `autora-3d/src/components/Rail.tsx` (3D; also
make the change in `autora-3d/patches/tool-rail.patch` before the next sync), `photo/overlay/autora.rs` (Photo). Change one, change all.

## Retrofit order

PDF first, then Music (done, 0.9.196: the first user of the shared host-side component below), 3D (0.9.199), Pages, Sheets and
Slides (0.9.200 to 0.9.512; since then pieces with no rail, every tool in their right-click menu), Video (0.9.201: `opencut-editor/src/autora/rail.tsx`, which builds the app's own `ToolRail` into the
editor; the tab strip and
the timeline's toolbar are gone from the page, a phone's timeline gives its track switches 38px instead of 112),
Photo (0.9.202: `photo/overlay/autora.rs`, in Rust/egui: the same bar, the same grid built from the editor's own
tools and menu catalogue, the editor's menu bar, toolbox, options bar, status bar and dock away), Games (0.9.254 to
0.9.504; since 0.9.505 a piece with no rail, every tool in its right-click menu, `GameWindow.tsx` driving the editor through
`gdevelop-editor/overlay/.../Autora/rail.js`; the tab strip, toolbar, Share and Home are hidden, Play runs in the
window). Autora 3D (done, 0.9.199) wears the rail
in its own build (`autora-3d/src/components/Rail.tsx`, Tailwind, same colours and
rules): its bottom bar of text pills and the menus of its top bar are gone, the top bar is undo, redo and what is selected, and
every tool is on the bar or in All tools. It is a copy of the standalone 3D-Modeling app, and the change was made in the copy
(`autora-3d/patches/tool-rail.patch` is the same change; apply it upstream with `git apply -p2` before the next
`scripts/sync-autora-3d.mjs`, which would otherwise undo it). Browser is a navigation bar, not a palette. Panacea has no rail by design: its controls are the panels the work
brings (`docs/PANACEA.md`).

**No repeats.** When an app takes the rail, everything the rail now does is removed from the old chrome in the same change:
a tool that is on the bar is not also a button in a toolbar, a tab, a row of chips or a form. Music dropped its tempo/key row,
the Editor/Mixer tabs, the Split/Duplicate/Delete buttons in the dock, the "Add a track" row, and the phone's ask box and chips
(the chat is the chat; the suggestions are under Ask Autora in All tools). **Space.** An empty panel collapses to a line
(Music's piano roll with no clip open) so the canvas gets the room.

## Where it is built

- PDF, phone and desktop: done (0.9.187). `spectra-editor/src/autora/rail.tsx` and `rail-tools.ts`; see docs/MODULES.md, "Paired-down tools on a phone".
  What differs from the mockup: Text has colours only (Spectra's text boxes have one fixed size); the slider on Highlight is on
  "Pen highlight" (the freehand one) because Highlight follows the text; Redact marks are Spectra's pending redactions
  (applied with its "Redact N regions" button, not blacked out at once); Sign is Spectra's stamp mode showing saved signatures.
- Desktop is the same bar down the right side, with room for more tools (13 at a 900px window, pinned from the grid), a card beside
  the bar for the open tool with labels and hints, every figure of Shapes as a button, click-to-redact, and the menu (Spectra's
  menu tree) behind the button at the top left. Panes (Protect...) open as a window in the middle. The left side is the
  file menu (nine tiles), a row of buttons that switch Spectra's own panels, and the page thumbnails (SecurePDF's "Page Thumbnails"
  panel and header menu, in Autora's look); Spectra's icon strip is put away. A phone has no left panel.

## One component for apps whose editor lives in the host page

`src/components/ToolRail.tsx` (`ToolRail`: the bar, the All tools grid with pins, "Reset bar"; `RailTray`: the open tool's
options) and `src/lib/toolrail.ts` (`RailTool`, `VERB` colours, `usePins`). An app hands over a list of tools, each with a
colour (by verb, the same in every app), a grid group, `phone` (in the phone's bar) or `desktop` (pinned to start with),
and `run`. The window is `has-rail` plus `is-desk` or `is-phone` (a piece on the canvas has no bar, so no `has-rail`: that class
keeps the bar's room beside the work); the rail measures its window (`ResizeObserver`) and shows only what fits. Pins are per app in `localStorage` (`autora-rail-pins-<app>`). Spectra's rail (inside its frame) is the same
design and is not yet this component.

## The agent has to know (it replaces the old window)

This interface replaces each window's old toolbar entirely; it is not a second mode. The agent reads a window's manual
(`server/handbook.ts`, delivered with its first tool call or by `tool_manual`) to know what the person sees, so every retrofit
changes that manual in the same commit, with an assertion in `tests/handbook.test.ts`. The PDF manual now describes the bar, the
grid, the trays, tap-to-redact (pending until "Redact N regions"), Sign (Draw or Type, never an image), and tells the agent not to
describe the old toolbar and to name the button and "open All tools" when pointing the person at a tool.
