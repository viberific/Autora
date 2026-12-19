# Contributing to Autora

This is the short version for people. [CLAUDE.md](CLAUDE.md) holds every rule for a change, written for the AI agents
that work in this repository as much as for you; where this page and that one differ, that one wins.

## Getting it running

Autora needs Node 22 or later.

```bash
npm ci
npm run dev          # the server and the app from source, on http://127.0.0.1:3000
```

It listens on `127.0.0.1` only and has no login of its own: whoever reaches the port is its operator. Read
[Before you run it](README.md#before-you-run-it) first.

The embedded editors (Pages, Sheets and Slides, PDF, Video, Games, 3D) build separately. Each needs its own
`npm --prefix <editor> ci` once (`spectra-editor`, `opencut-editor`, `gdevelop-editor`, `autora-3d`; see
[docs/MODULES.md](docs/MODULES.md)), and `npm run build` builds them all.

## Finding your way

- [docs/MAP.md](docs/MAP.md): the repository by job, the path of a request, `server.ts` region by region, and recipes
  for common changes. Start here.
- [docs/MODULES.md](docs/MODULES.md): each area in detail, with its traps. Read the part you are changing.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): why it is built this way. The short answer is that the event log is the
  product: every act of the agent is an event, written before anyone sees it, and the screen is a reader of that log.
- [docs/PANACEA-SPEC.md](docs/PANACEA-SPEC.md): what the canvas must be. It is binding: read it before changing the
  canvas, its pieces or what the agent does there, and cite its rule ids.
- [docs/DESIGN.md](docs/DESIGN.md): the interface's tokens (type, radii, motion, colour).

Each file says what it is for, at its top or on its main export. Comments say why the code is the way it is, which is usually
something that went wrong before; keep them true when you change the code under them.

## Making a change

1. **Work on a branch** and open a pull request against `main`. One pull request per piece of work.
2. **Fix a bug with a test first.** Tests are plain `tsx` scripts, one per area, in `tests/*.test.ts`; a new file needs
   no wiring. The browser tests (`tests/ui-*.test.ts`) need Chromium and `npm run build`.
3. **Run the check before you push:**

   ```bash
   npm run check
   ```

   It runs the typechecks, ESLint, knip (unused code), the release check and the tests your change can reach. Every
   step should end `ok`. CI then runs everything, in four shards, on the pull request.
4. **Release it.** A change that reaches the app (`src/`, `server/`, `server.ts`, `package.json`, `public/` and the
   others CLAUDE.md lists) bumps `version` in `package.json` and the top two in `package-lock.json`, and rewrites
   `releaseNotes` in `blofstedt-autora/umbrel-app.yml` to say what changed, in plain words for the person using it.
   Never edit the manifest's own `version` or the image tag in `docker-compose.yml`: the release workflow sets them once
   the image is published. A change with no effect on the app says `[no release]` in its pull request instead.

   ```bash
   git fetch -q origin main && python3 .github/scripts/check_release.py --base origin/main --head HEAD
   ```

5. **Describe it** in the pull request as a reader would see it: what was there before, what is there now, then how.

## The line every feature walks

**If it's a chore, the AI takes it. If it's a choice, it stays with you.** A chore can mean Autora doing it, presenting
it ready, helping with it, or a context-aware insight such as the right menu items at the right moment. A choice (taste,
story, design, direction) stays with the person. Before adding something, ask which it is: Panacea with Autora is a
platform for human creativity, with the utility handled by AI.

## Rules that hold everywhere

- **Every event goes through `emitEvent()`** in `server.ts`, which blanks secrets at any depth. Never write to a socket
  or the log around it. A new secret read from the environment goes in `secretTable()` in `server/state.ts`.
- **Every turn goes through `startTurn()`.** Per-chat state kept in a map in `server.ts` is cleared in `forgetSession`.
- **No side effects on `GET`.** State-changing requests started by another website are refused by
  `server/crosssite.ts`; keep it that way.
- **What the agent or a web page made is shown sandboxed**, never inline on the app's own origin.
- **A saved credential goes only where it belongs:** compare parsed hosts, never substrings of a URL.
- **The editors are Autora's own forks.** Each `*/PIN.json` is one exact commit and is never moved to follow upstream.
  What Autora wants different is an overlay or a patch beside the editor (`*-editor/overlay/`, `office/patches/`).
- **A window's interface and its manual change together.** The agent learns each window from `server/handbook.ts`;
  when you change what a window shows, change its entry and `tests/handbook.test.ts` in the same commit.
- **No literals where a token belongs** in the styles: `tests/tokens.test.ts` fails on them. The stylesheet is
  `src/styles/*.css`, in cascade order; a rule goes in the file of the thing it styles.
- **Props into `Thread` are stable** (`useCallback`, `useMemo`): it is memoised, and an unstable prop redraws the whole
  conversation.
- **A model's quirk** goes in `server/modelprofile.ts`, not as a special case in the request builders. A change to the
  prompt, the tools or the loop is measured with `npm run eval -- code` ([docs/EVAL.md](docs/EVAL.md)).

## Reporting a security problem

Autora runs commands for whoever reaches it, so a security problem matters more than most bugs. Please report it to the
maintainer privately, not in a public issue.
