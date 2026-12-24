# Autora

<p align="center">
  <img src="public/icons/icon-192-stone.png" alt="Autora" width="96"><br>
  <b>A self-hosted AI agent you can watch, and one canvas for everything it makes.</b>
</p>

<p align="center">
  <a href="https://github.com/viberific/Autora/actions/workflows/check.yml"><img src="https://github.com/viberific/Autora/actions/workflows/check.yml/badge.svg" alt="Check"></a>
  <a href="https://github.com/viberific/Autora/actions/workflows/docker.yml"><img src="https://github.com/viberific/Autora/actions/workflows/docker.yml/badge.svg" alt="Build and publish container image"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT">
  <img src="https://img.shields.io/badge/umbrel-community%20store-5a5a5a.svg" alt="Umbrel community store">
</p>

Autora is an agent that runs on your own machine or home server. You give it a task in plain words; it runs commands,
drives a real browser, edits files and works in documents, spreadsheets, slides, PDFs, images, video, music, 3D models
and games, and everything it does appears as it happens, on a canvas you share with it.

<p align="center">
  <img src="docs/screenshots/canvas.png" alt="Autora on a desktop: the chat beside a canvas holding a table of Q3 sales, a bar chart of revenue by region and a short written summary" width="74%">
  <img src="docs/screenshots/phone.png" alt="The same canvas on a phone" width="21%">
  <br><sub>A fresh install with made-up demo data. <code>tests/screenshots.ts</code> takes these pictures.</sub>
</p>

It is built on one idea: **the event log is the product.** Every act of the agent is a typed event, written to an
append-only log before anyone sees it. The live screen is a reader of that log, and a recorded session is the same log
read back, so what you watched and what was recorded can never disagree.

- [Before you run it](#before-you-run-it)
- [What it does](#what-it-does)
- [Install](#install)
- [How it is built](#how-it-is-built)
- [Development](#development)
- [Releases](#releases)
- [Documentation](#documentation)

## Before you run it

Autora has the reach of the machine it runs on, and it is meant to use it.

- **It has no login of its own.** Run from source it listens on `127.0.0.1` only; whoever can reach its port is its
  operator. On Umbrel it sits behind the dashboard's login. Never expose it to the internet or forward a port to it.
- **The agent does not stop to ask.** Tool calls run when the agent decides to run them, and you watch them happen.
  Asking first is a per-chat choice (the chat header's Yolo / Ask switch), off by default.
- **The Umbrel app is privileged on purpose.** It mounts the host's filesystem read-write at `/host` and works there.
  Run it on a machine you own, on a network you trust, and treat that machine as expendable.
- **Keys stay on the server.** Provider keys are used by the server and never sent to the browser; secrets are blanked
  from every event before it is stored or shown.

Requests and websockets started by other websites are refused, and anything the agent or a web page produced is shown
in a sandboxed frame, never on Autora's own origin. The full list is under *Security rules* in [CLAUDE.md](CLAUDE.md).

## What it does

> **If it's a chore, the AI takes it. If it's a choice, it stays with you.**

That is the line Panacea and Autora walk. A chore can mean Autora doing it outright, putting it in front of you ready to
use, helping you through it, or a context-aware insight at the right moment, such as the right menu items for what you
are pointing at. A choice (taste, story, design, direction) stays yours. Panacea with Autora is a platform for human
creativity, with the utility handled by AI.

**One canvas.** Panacea is the single workspace. A chat opens on it; documents, spreadsheets, presentations, PDFs,
pictures, boards, video, music, 3D, games, apps and web pages are pieces in the same scene, not separate windows. Every
piece's tools are in its right-click menu (Ask Autora, up to ten quick tools, then All commands), so there are no tool
bars or title bars to work around. Pieces can be linked live: a chart into a slide, a range of cells into a document, a
photo into a PDF. The conversation stands at the left of the canvas (on a phone, in a sheet over it), and **Follow** takes the camera to wherever the agent is
working. The rules for all of this are in [docs/PANACEA-SPEC.md](docs/PANACEA-SPEC.md).

**An agent that does the work, and guides the creative parts.** Productivity work (files, forms, set-up, documents)
runs in full agent mode. Where there is creativity involved (writing, music, games), the agent brainstorms, explains and
handles the technical side, and the choices stay yours. Each chat has a work mode (Agent, Build or Plan) and an optional
**Learn** mode, in which the agent teaches a tool by pointing at its real controls instead of using them for you.

**Built-in editors.** Pages, Sheets and Slides (GenOffice), PDF (Spectra), Video (OpenCut), Games (GDevelop), 3D,
Photo, Music and a live app preview. Each editor is Autora's own pinned fork, changed through overlays and patches
in this repository.

**Around the chat**, in the menu on the left:

| Page | What it is |
|---|---|
| Sessions, Artifacts, Notebooks | Every chat and its recording; the files it made; notebooks of sources to hand a chat |
| Automations | Scheduled tasks, triggers, watchers, and flows built from plain-English blocks that run without a model |
| Code | A code editor for people who do not read code: the file beside the same file in plain English, editable either way |
| Mind, Skills | What the agent remembers (with where it learned it) and the procedures it has been taught |
| Organization, Threads | Named agents with their own minds, and the forum where they post about their work |
| Tools, Integrations | Which capabilities are on; MCP servers to add (and Autora as an MCP server for other apps) |
| Settings, Usage, System | Models and keys, spend and budgets, the health of the box and the harness log |

**Models.** OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter and other OpenAI-compatible providers by API key;
your Claude or Gemini subscription through their command-line tools; or a model you run yourself. **Automatic** picks
the model and how hard it thinks for each message, from a score each model earns from what actually happened in this
install. A model's quirks live in `server/modelprofile.ts`, not as special cases in the request code.

**Also:** a phone layout for every piece (and an installable web app), spoken replies and dictation, a desktop relay
that lets the agent use another computer's screen, phone notifications, and a spend ledger with budgets.

## Install

### Umbrel

In umbrelOS open **App Store**, choose **Community App Stores** from the **⋯** menu, add
`https://github.com/viberific/Autora`, open that store and install **Autora**. Updates are offered in the app store as
each release's image is published.

The store and app ids (`blofstedt`, `blofstedt-autora`) keep their original spelling so that existing installs keep
updating.

### Docker (Linux, macOS, Windows)

With [Docker](https://docs.docker.com/get-docker/) installed and running:

```bash
mkdir -p ~/autora-files
docker run -d --name autora --restart unless-stopped \
  -p 127.0.0.1:8817:8817 \
  -v autora-data:/data -v ~/autora-files:/workspace -e AUTORA_WORKDIR=/workspace \
  ghcr.io/viberific/autora:latest
```

Open <http://localhost:8817> and connect a model: pick a provider on the first card and paste its key (Autora checks
it before saving). The agent works in `~/autora-files`; its settings and history are in the `autora-data` volume.

To update: `docker pull ghcr.io/viberific/autora:latest`, then `docker rm -f autora` and the same `docker run`.
Windows (PowerShell) commands, troubleshooting, reaching Autora from a phone over HTTPS and the desktop relay are in
[docs/GUIDE.md](docs/GUIDE.md). Every environment variable is in [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

### From source

Node.js 22 and git.

```bash
git clone https://github.com/viberific/Autora && cd Autora
npm ci
npm run dev          # http://localhost:3000, this machine only
```

`AUTORA_HOST=0.0.0.0 npm run dev` listens on the network, for a phone on a network you trust. For production,
`npm run build` and then `npm start`. The built-in editors are built by `npm run build` (each needs
`npm --prefix <editor> ci` once; see [docs/MODULES.md](docs/MODULES.md)); the container image builds everything.
On Windows, develop inside WSL.

## How it is built

```
  browser (React)  <── websocket: events, frames ──  server (Node, Express)  ──>  model providers
        │                                                  │
   derive(events)                                    emitEvent()  ──>  ~/.autora/sessions/<id>/events.jsonl
   one fold, live or replay                          the only way out      + content-addressed blobs/
```

- **One way out.** Everything the agent does goes through `emitEvent()` in `server.ts`: secrets are blanked at any
  depth of the payload, the event is written to disk, and only then is it sent. A client that reconnects says the last
  sequence number it saw and is brought back exactly.
- **One fold.** The page builds what it shows with `derive(events)` (`src/lib/derive.ts`), a pure function of the log,
  so a recording replays through the same code as the live view. `tail -f` on a session's `events.jsonl` is a supported
  way to debug.
- **One way in.** Every turn, from the message box, a schedule, a trigger or a watcher, starts in `startTurn()`; the
  agent loop is `runTurn()`, played by `server/turn/` (`play.ts`, the state in `run.ts`). A tool is a schema in `server/specs/` and a handler in `TOOL_HANDLERS` (`server/tools.ts`, or its family's list in `server/tools/`).

| Path | What is there |
|---|---|
| `server.ts` | The server: sessions, the event bus, the agent loop, websockets and the routes not yet in `server/routes/` |
| `server/` | Everything the server does, one module per job: models (`llm.ts`, `providers.ts`, `router.ts`), the browser, the editors' hosts (`*desk.ts`), memory, automation, MCP, security (`crosssite.ts`, `redactdeep.ts`, `credentials.ts`) |
| `server/routes/` | Route groups, each given what it needs from `server.ts` in a typed `deps` object |
| `src/` | The React app: `App.tsx`, `components/` (the canvas is `components/panacea/`), `lib/` (state, hooks and pure logic), `styles/` (the stylesheet, in cascade order) |
| `spectra-editor/`, `opencut-editor/`, `gdevelop-editor/`, `autora-3d/`, `office/`, `photo/` | The embedded editors: each pinned to one upstream commit (`PIN.json`), with Autora's changes as overlays and patches |
| `tests/` | Plain `tsx` scripts, one per area; `ui-*` files drive the built app in Chromium |
| `evals/` | Measured agent tasks: cost per finished task, per vendor |
| `blofstedt-autora/` | The Umbrel app: manifest, compose file, icon |
| `docs/`, `intent/` | Design records, specs, the module map, and ideas before they are built |

The reasons behind these choices are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); where to start for a given change
is [docs/MAP.md](docs/MAP.md).

## Development

| Command | What it does |
|---|---|
| `npm run dev` | The server and the app, from source, with the page rebuilt as you edit |
| `npm run check` | What a change must pass before it is pushed: the typechecks, ESLint, knip, the release check and the tests the change can reach |
| `npm run lint` | Every typecheck (the app, the server, the tests and each editor), then type-aware ESLint |
| `npm run unused` | knip: unused files, exports and dependencies |
| `npm test` | Every `tests/*.test.ts` (`-- name` filters, `-- -j 4` runs four at once, `-- --no-ui` leaves out the browser tests, `-- --changed` only what a change can reach) |
| `npm run eval -- code` | The agent evals ([docs/EVAL.md](docs/EVAL.md)); any change to the prompt, tools or loop is measured with it |
| `npm run build` / `npm start` | A production build, and running it |

The browser tests need Chromium (`AUTORA_BROWSER_PATH`, or a Playwright download) and a build (`npm run build`); without
them they skip. CI runs everything on each pull request, in four shards. ESLint is aimed at bugs rather than style:
unawaited promises, conditional hooks, stale dependencies and unused code are errors.

The interface speaks one vocabulary of tokens (type scale, radii, motion, colours; [docs/DESIGN.md](docs/DESIGN.md)), and
`tests/tokens.test.ts` fails on a literal where a token belongs. When a window's interface changes, its manual for the
agent in `server/handbook.ts` changes in the same commit. [CONTRIBUTING.md](CONTRIBUTING.md) is the short guide to making a change, and
[CLAUDE.md](CLAUDE.md) holds every rule, for people and agents alike.

## Releases

Umbrel offers an update when `version` in `blofstedt-autora/umbrel-app.yml` changes. A change that reaches the
container therefore bumps `version` in `package.json` (and `package-lock.json`) and rewrites `releaseNotes` in that
manifest, in the same pull request; CI enforces it. After the merge, the image workflow builds and publishes
`ghcr.io/viberific/autora:<version>` and only then commits the manifest's version, so Umbrel never offers an image that
is still building. A change with no effect on the app says `[no release]` in its pull request instead.

```bash
python3 .github/scripts/check_release.py --base origin/main   # the same check, locally
```

## Documentation

| | |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to make a change: running it, the check, releases, and the rules that hold everywhere |
| [docs/GUIDE.md](docs/GUIDE.md) | The long-form guide: install on each system, models, phones, voice, the desktop relay |
| [docs/CONFIGURATION.md](docs/CONFIGURATION.md) | Every environment variable |
| [docs/PANACEA.md](docs/PANACEA.md), [docs/PANACEA-SPEC.md](docs/PANACEA-SPEC.md) | The canvas, and the rules it is held to |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/MAP.md](docs/MAP.md), [docs/MODULES.md](docs/MODULES.md) | Why it is built this way, where things are, and each area's traps |
| [docs/AUTOMATIONS.md](docs/AUTOMATIONS.md), [docs/LEARN.md](docs/LEARN.md), [docs/CODE.md](docs/CODE.md) | Automations and flows, Learn mode, the Code page |
| [GAPS.md](GAPS.md) | What the canvas does not do yet |

## How this was built

Every line of this repository was written by an agent. The direction, the decisions and the rejections were the
author's; the typing was Claude Code's, session after session, and the history says so. A harness for watching agents
work is best evidenced by having been built with one.

## License

[MIT](LICENSE)
