# The Code page

`<>` Code in the left rail is an IDE for people who think technically but do not read code. A file's code sits beside
the same file in plain English, linked line for line, with the project's own app running beside them:

| Pane | What it is |
| --- | --- |
| Files | The project's files (`components/code/FileTree.tsx`). Right-click to rename or delete; the plus makes one. |
| Code | CodeMirror 6 in the app's colours (`components/code/CodeEditor.tsx`). Its cursor lights the English line it is on. |
| In plain English | Each part of the file as a heading over lines of English (`components/code/EnglishPane.tsx`). |
| App | The project's site in a sandboxed frame (`components/code/SitePane.tsx`); it reloads on every save. |

A project is a folder of the work folder (`terminalDir()`), never Autora's own data (`stateDir()`). The page autosaves
half a second after the last change, refuses a save when the file changed under it (409, "Take that version" or "Keep
mine"), and takes in a change made elsewhere (the agent) on its own when nothing here is waiting to be saved.

## How code becomes English

`src/lib/code/` reads a file with the Lezer parsers, in the browser, with no model: the same file always reads the same
way, at once and for free. `translate(path, text)` picks the reader by extension (`languageOf`) and never throws: a file
it cannot read becomes its lines, with their numbers and strings still changeable.

| File | Reads |
| --- | --- |
| `css.ts` | Rules as what they style ("Everything marked “card”"), properties as sentences, `@media` and keyframes |
| `js.ts` | JS, TS, JSX, TSX: what it uses, its starting values, functions as "How to…", components as parts of the screen, steps |
| `html.ts` | The page's details, each part of the body, and the `<style>` and `<script>` inside it (by the readers above) |
| `python.ts` | The same shape as JS; Flask/FastAPI routes as "When someone visits “/x”" |
| `config.ts` | JSON (package.json in its own words), YAML, TOML/INI, .env (secrets marked and hidden) |
| `lines.ts` | GDScript (callbacks as "Every physics step", input as "the “jump” control is pressed"), and anything else |

A translation (`model.ts`) is sections of lines of parts: words, a value, or a bit of code with no plainer reading. A
value (number, colour, text, switch, choice) carries the exact characters it came from, so `setValue` changes those and
nothing else: written the way the code wrote it (".3" stays without its zero, a short hex stays short, a see-through
colour keeps its alpha, a quote typed in a string is escaped for that language, a bare CSS `0` gets `px` when it grows).

## What a line means

Pointing at a line of English shows what it means in a strip along the bottom of the English pane, part of the layout
and never over the lines (`lib/code/hints.ts`, by hand, no model): the line, the idea
behind its words ("If", "Repeat … times", "When", "the element #score", "Pop up a message") and, for each value, what it
controls, how it is measured ("Pixels: dots on the screen…") and the code's own name for it, so the person learns the
words they will meet elsewhere. The ✦ at the end of a line keeps that line in the strip (× lets it go) and asks the model
for one sentence on what it does (the same cached call as the headings, keyed by the line's code); a line asked about
once shows that sentence whenever it is pointed at after.

## What the model does

Only three things, all in `server/codepage.ts`, none of them reading the code for the page:

- **Headings.** One sentence over each part on what it does for the person, cached by the part's `hashCode` (the
  `codenotes` doc), asked for once the file has been still for a moment, and only for code (not settings or prose).
  The same call explains one line when its ✦ is pressed.
- **Rewrite.** The person rewrites a line or a part in English; the model rewrites that code. Refused (422) when the
  file would read as worse code than before (`problemsIn`), so the file is never left broken by it.
- **Ask.** A question about a part is answered in plain English, pointing at the values the person can change; a change
  is offered only when they asked for one, shown before it is taken, and dropped when it would not parse.

Files that hold secrets (`.env`, keys, credentials) are never sent to a model.

## The app pane

`/api/code/site/:project/…` serves the project's site folder (its own `index.html`, else `dist`, `build`, `public`,
`out`, `www` or `site`) with `Content-Security-Policy: sandbox …` (no `allow-same-origin`), and the frame is sandboxed
too. Every HTML page gets `SITE_HELPER` before `</body>`: "Point at something" posts what was clicked to the parent,
`/api/code/find` scores where it is written (its words, id, classes), and the code and English jump there. The page's
own errors show along the bottom of the pane. The parent checks `e.source` is the frame before believing a message.

## Tests

`tests/codeenglish.test.ts` (the readers and value edits), `tests/e2e-codepage.test.ts` (the routes, confinement, the
sandbox, the model's three jobs with a scripted model), `tests/ui-codepage.test.ts` (the page in a browser).
