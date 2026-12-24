# Design vocabulary

What `src/styles/` speaks, so a change looks like it belongs. `tests/tokens.test.ts`
fails when the stylesheet stops speaking it. The values are defined once, in the first
`:root` block of `src/styles/01-foundation.css`.

## Type: `font-size: var(--fs-*)`

Each token already carries the person's text-size setting (`--ts`), so never write
`calc(Npx * var(--ts))` yourself.

| Token | px | For |
|---|---|---|
| `--fs-2xs` | 10 | tiny caps labels, badges |
| `--fs-xs` | 11 | hints, timestamps, captions |
| `--fs-sm` | 12 | secondary text, dense controls |
| `--fs-base` | 13 | body text in panels and forms |
| `--fs-md` | 14 | list titles, inputs on a phone |
| `--fs-lg` | 15 | the conversation, page titles |
| `--fs-xl` | 16 | emphasis |
| `--fs-2xl` / `3xl` / `4xl` | 18 / 20 / 24 | headings, big numbers |

Two exceptions are deliberate: `font-size: 16px` on a phone's inputs (below 16px, iOS zooms
the page when one is focused), and the Studio's fixed-geometry controls.

## Corners: `border-radius: var(--r-*)`

`--r-2xs` 4 (a chip, a scrollbar thumb), `--r-xs` 6, `--r-sm` 8 (fields and buttons), `--r-md` 10,
`--r` 12 (cards), `--r-lg` 16 (panels, sheets), `--r-xl` 22 (the big sheet), `--r-pill`, and `50%`
for circles. 1px and 2px hairlines and a device bezel are the only literals.

## Motion

`--dur-1` 0.15s (a hover, a press, a colour), `--dur-2` 0.25s (something small arriving or leaving),
`--dur-3` 0.4s (a panel or a sheet); `--ease` to settle, `--ease-spring` for a little overshoot.
Ambient loops (breathing, shimmer, halos) and spinners keep their own tempo, and are `infinite` or
`linear`. If JavaScript waits for a CSS animation (the drawer's `260`, the to-do dock's `ROTATE_MS`),
it waits a little longer than the duration it is waiting for.

## Colour

Everything comes from a token, so every theme can change it.

- Surfaces `--bg --s1 --s2 --s3 --s4 --sink`, lines `--border --border-strong`, text `--text --text-2 --text-3`.
- Accent: `--accent --accent-light --accent-deep --on-accent --accent-soft --accent-line`; translucency is
  `rgba(var(--accent-rgb), a)`.
- Status: `--live` (good, running), `--warn`, `--danger`, each with an `-rgb` twin; `--live-light`,
  `--danger-light`, and `--on-live` / `--on-warn` for text on them.
- Colours a person picks for their own work (a card, a node): `--tone-yellow --tone-green --tone-blue --tone-pink --tone-violet`,
  each the hue its name says in both themes. They are never used for interface or status, and the accent never stands in for one.
- Behind a dialog or drawer: `--scrim` and `--scrim-blur`. Elevation: `--shadow-sm`, `--shadow`, `--shadow-lg`.
- Glass: the app is frosted glass over a slow wash of the theme's light (`body::before`). The glass is smoked: `--glass-dark` (0 clear, 1 black) is the one value that darkens every pane, card, menu and dialog at once. Every surface is see-through: from `body` down `--s1`…`--s4` are translucent (they stay solid on `:root`, where the embedded editors and drawn widgets read real colours), so use them as always and a pane builds up on the pane under it. What floats over work or words adds `backdrop-filter: var(--glass-blur)` (the frosted list in the "Glass" section); what must hide what scrolls under it uses `--solid-1` / `--solid-2`. `--glass` (a pane floating over
  moving work), `--glass-strong` (a pane text is read on), `--glass-soft` (standing chrome: the menu, the header, a page), `--glass-thin` under `--glass-veil` (a phone's conversation sheet: thin, frosted, pale),
  with `--glass-sheen` layered over each, `--glass-line` / `--glass-line-strong` for their edges, `--glass-shine` (the lit
  top edge, an inset shadow), `--glass-blur`, `--glass-shadow` and `--glass-shadow-lift` (while it is being moved). Blur is
  spent only where something passes behind a pane. A pane holding `position: fixed` content (the thread, a surface) never
  takes `backdrop-filter` itself, since that would pin the content inside it: frost it with a `::before` instead, as the
  phone's conversation sheet does (the "Glass" section at the end of `styles.css`).
- The frame of the page, from the outside in: the menu and the header are `--chrome`; a page's own side menu and a desktop's conversation
  are one step up, `--tier-2`, lit along their top (`--shine`), with a hairline and a soft shadow on the side the work is; the canvas
  and a page's body are what they stand beside.
- Literals that stay literal: `#fff` on photos and video, the file-type tints of the Artifacts page, the
  Studio's piano keys, a phone's bezel. These are not interface.

## Fields and focus

A text field with its own border takes the accent and a soft halo on `:focus-visible`: add its selector to
the shared rule ("Text fields: one focus language") rather than writing another. Everything else gets the
global `:focus-visible` ring. A bare input inside a pill is lit by its wrapper's `:focus-within`.

## Widths

A phone is one question, asked in one place: `SCREENS` in `src/lib/screen.ts`. A stylesheet asks it as `@media (--phone)` (and
`(--not-phone)` for the rest), which the build writes out (`vite.config.ts`); a component asks `usePhone()`. It is a window up to
680px wide, or a touch screen the size of a phone's whichever way it is held; `(--sideways)` and `useSideways()` are that phone on
its side. A rule written "on a phone" uses that, never a width of its own (639px and 700px once made the page disagree with itself
between them, and 680px alone gave a phone on its side the computer's layout; `tests/tokens.test.ts` fails on a width between 600
and 720). The wide desktop is `min-width: 1180px`
(the rail beside the conversation). Other widths (440, 520, 560, 760, 860, 980) are where one layout runs out of
room, a grid dropping a column, say: they belong to that piece and stay as they are, written out.

## Buttons

`.btn` is the button (`primary`, `ghost`, `icon`, `danger`, `allow` / `deny`; variants set `--btn-bg` and `--btn-fg`
rather than `background`, so hover never outscores them). A window's or a panel's own close is `btn icon ghost`.

The X that closes or dismisses something small (a tab, a chip, a note, a card's corner, a search field) is `.btn-x`:
round, borderless, `--text-3` until pointed at, 22px. It is written in `:where()`, so the place it sits sets its size
(`--x: 18px`), its colour or its margin with one plain class and nothing to outscore (`.badge-x` keeps the badge's
colour, `.st-x` the problem note's). `tests/tokens.test.ts` fails on a button that is only an X and is neither, unless
it is listed there with the reason it differs (a red badge on an attachment, a tool among a bar's tools).

## Dialogs

`.scrim` + `.modal` (`.modal-top`, `.modal-body`, `.modal-foot`) is the dialog; `sure()` (`src/lib/sure.ts`)
is the confirmation. Ask before something that cannot be undone, say what goes with it, and name the verb:
**Delete** for what the person or the agent made (tasks, triggers, memories, files, notebooks), **Remove**
for something detached (a saved sign-in, a secret, an MCP server, an agent from the map). Sessions are the
exception: they delete at once and offer Undo.

## The windows that are not this page

Frames that cannot read this page's custom properties are sent them: `src/lib/frameTheme.ts` posts
`--autora-*` tokens to the PDF and Office frames (`useFrameTheme`), which read them with Autora Violet as the
fallback. `--autora-scheme` is `light` or `dark`: a frame's own `color-scheme` must be the page's, or the browser paints an
opaque backdrop behind it. A frame asks for them as its script starts (`autora:theme?`) and is not shown until it has them,
so there is no dark flash in a light window. A document's and a PDF's page follows too (S-W1a): dark paper
is one colour everywhere, `--dark-paper` (`src/lib/darkPaper.ts`), and `--autora-pages` says whether pages are dark, which the
person's Dark pages switch can set apart from the theme (`src/lib/darkPages.ts`).
The video editor has its own, older channel (`autora:opencut:theme`), the 3D window is sent its colours and the scheme by
`CadWindow` (`autora3d:theme`), and GDevelop observes the page's `data-theme`. A new frame needs one of these: do not write a
palette into it. Test: `tests/ui-editor-theme.test.ts`.
