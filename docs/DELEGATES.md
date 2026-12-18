# Delegates: Claude and Gemini

Autora can hand a job to **Claude Code** or to **Gemini** (the `claude` and `gemini` command-line tools) and show what they do
as their own bubble in the conversation. They run on your own subscription, signed in as you: no API key, no per-token bill.
The code is `server/vendor.ts` (the contract) and `server/delegates/` (the two wrappers, copied to `dist/delegates/` by the build).

## What is in the image

The Docker image installs both CLIs (pinned in the `Dockerfile`: `CLAUDE_CODE_VERSION`, `GEMINI_CLI_VERSION`) and carries the
wrappers. The agent is offered `claude_cli` and `gemini_cli` only when the CLI is there, so a box without one never sees a tool
that would fail.

## Sign in once (the part only you can do)

Open Settings, Providers and models, and the **Claude (subscription)** or **Gemini (subscription)** row, and press **Sign in**.
Autora runs the CLI's own sign-in (`server/cli-signin.ts`): open the sign-in page it links to, approve it in your browser, and
paste the code the page shows. The sign-in is kept in `/data/home` (`AUTORA_DELEGATE_HOME`), which survives updates, and it is the
same sign-in the chat providers and the `claude_cli` / `gemini_cli` delegates use.

- Claude runs `claude setup-token` in a terminal of its own (python3's pty), which gives a sign-in that lasts a year instead of one
  that lapses with its refresh. The token it prints is saved with Autora's keys (`state.ts saveClaudeToken`, not the workspace
  secrets, which every terminal gets), blanked from every event and log, and handed to Claude Code alone as
  `CLAUDE_CODE_OAUTH_TOKEN`. Settings says until when it holds; two weeks before the end the app asks for a new one. Without
  python3 it falls back to `claude auth login --claudeai`, which reads the code as it is and keeps its sign-in in `/data/home`.
- Gemini runs the `gemini` CLI in a terminal of its own (python3's pty: it asks for its code only in one), after setting its auth
  type to "Sign in with Google" in `/data/home/.gemini/settings.json`. Where a box has Antigravity's `agy` (on PATH or in
  `/data/bin`, `AUTORA_BIN_DIR`), Gemini runs on that instead, with its own sign-in.

**When a sign-in lapses.** Neither CLI can tell a lapsed sign-in from a good one without spending a call, so the turn the vendor
refuses (a 401 from the wrapper) marks it signed out (`clibin.ts noteSignInLapsed`): Automatic stops choosing it, the app's corner
(and the phone, with notices on) says "needs you to sign in again" once, and the chat's error line carries the sign-in box itself.
A sign-in finished from there or Settings, or any call on the CLI that works, clears it. `watchSignIns` also looks every half
hour (no model call), so a sign-in that ran out is said before a chat fails on it.

The terminal way still works: `docker exec -it <autora-container> sh -c 'HOME=/data/home claude'` (then `/login`), or the same with
`gemini`. Check it worked by chatting on the provider, or by asking the agent to "ask Claude to read README.md".

An API key in the environment (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`) is not passed to the CLIs: with one, they
would answer on the key, billed per token, instead of on the subscription. `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`)
is passed, since it is a subscription sign-in.

## Chatting on a subscription

Choosing Claude (subscription) or Gemini (subscription) as the provider has the CLI answer the chat (`server/llm-cli.ts`). It works
in the chat's own folder (the one the terminal, the code cards and Artifacts use), and each file it writes is shown as a code card,
as the agent's own edits are. Autora's instructions go to Claude Code as its system prompt (`--append-system-prompt-file`), where
they are cached from turn to turn, and its words stream as they are written (`--include-partial-messages`). Claude Code keeps each chat's
conversation between turns (`--session-id`, then `--resume`), and Gemini on Antigravity's `agy` does too (`--conversation` with
the `conversation_id` agy reported), so a later turn sends only the new message. agy takes no system prompt, so its instructions
go in front of a conversation's first message only. Google's `gemini`, or a wrapper you wrote, starts afresh every turn
(`server/llm-cli.ts`, `vendor.ts vendorKeepsConversation`).

It has Autora's own tools as well as its own. For each turn the server opens a bridge (`server/clibridge.ts`): the wrapper registers
`server/delegates/autora-mcp.mjs` as an MCP server called `autora` (Claude Code through `--mcp-config`, every tool allowed; Gemini
through a trusted settings file named by `GEMINI_CLI_SYSTEM_SETTINGS_PATH`), and that script passes the tool list and each call to
`POST /api/cli-bridge` with a token good for that turn only. The turn runs each call through the same executor as the agent's own
(planning refusals, the person's holds, Ask mode, the tool cells, the windows), so the CLI opens documents, puts work on the board
and drives the app preview the way the agent does. Not offered through the bridge: Autora's terminal, file and code-search tools
(the CLI's own do that) and the delegates themselves; `autora_tool` calls any other tool by name, so a family not yet loaded is
brought in when it is first called. The token goes to the bridge script only, not to the CLI or its shell, and the run's config
files are kept under the CLI's home (`/data/home/.autora-run`), never `/tmp`, which Gemini refuses to read settings from.
Antigravity's `agy` reads MCP servers only from fixed files, so `gemini-call.mjs` names the bridge in its global
`~/.gemini/config/mcp_config.json` under the CLI's home (the program only, never a turn's address or token, so runs side by side
never overwrite each other; every other server there is kept), and each run's address and token go in a private file named by
`AUTORA_BRIDGE_FILE` in agy's environment, which the server agy starts inherits. Here alone the token can be seen from the CLI's
shell, for that turn. agy calls the tools through its `call_mcp_tool` (or `mcp_autora_<tool>`), and the wrapper renames those
steps `mcp__autora__<tool>` so the chat shows each call once. Started with no turn behind it, the bridge lists no tools.

Autora's own background work on a subscription (folding old turns, learning, choosing which memories a turn gets) goes to the CLI
too, on its lightest model (Haiku, Flash low). Such a call is marked `background` (`server/llm.ts`): the CLI runs without write
access, and the prompt says it is a request for an answer in text, not a chat message to act on. Framed as a chat, a question about
which memory bears on "deploy the shop" had Claude Code set about deploying it.

Signing in and choosing a model are in Settings: picking a subscription under Which provider answers shows its sign-in there when
it is not signed in, and the model (Claude's Opus, Sonnet or Haiku, which follow the newest of each line) is chosen in the
provider's row or at the top, under Currently using. Every reply in the chat names the model that wrote it.

## Running outside Docker

Install the CLIs (`npm install -g @anthropic-ai/claude-code @google/gemini-cli`), sign in as you normally do, and start Autora
from the repository: the wrappers are found in `server/delegates/` and use your own home folder. Set `AUTORA_DELEGATE_HOME` to keep
their sign-in somewhere else.

## Your own wrapper

Point `AUTORA_CLAUDE_CLI` / `AUTORA_GEMINI_CLI` at a wrapper of your own and it is used instead of the bundled one; it follows the
stream contract at the top of `server/vendor.ts`. A wrapper left at `/data/bin/claude-call.sh` (or `gemini-call.sh`, in
`AUTORA_BIN_DIR`) is used only when the bundled one cannot run, because neither CLI it knows is installed. It used to win, and a
script written before the bundled wrappers answered every subscription chat at the end, with no tools of its own or Autora's,
re-reading the whole chat each turn (`vendor.ts vendorPath`).

## What each can do

- Without `write`, Claude may read (Read, Glob, Grep) and Gemini is not approved to run anything. With `write` (a chat turn, a
  delegate job) each uses all of its own tools without asking, commands included (Claude Code's `bypassPermissions`, Gemini's
  `--approval-mode yolo`, agy's `--dangerously-skip-permissions`): nobody is there to approve one, and with edits alone approved
  every command was refused. A chat in Ask mode (the header's Yolo / Ask) keeps to edits (`AUTORA_ASK_FIRST` in the wrapper's
  environment), since the CLI's own commands would go round the approval Autora asks for; Autora's tools it calls through the
  bridge are asked about as usual. Antigravity's agy has no edits-only mode, so it is not narrowed in Ask. A chat in Plan mode,
  which only looks, runs the CLI without `write` (`call.readOnly`); Agent's own planning step does not, since it hands itself to
  building mid-turn, after the CLI's permissions were fixed for the run.
- Both stream: text as it comes, the tools they call as status lines, then the answer and the tokens used.
- Failures are sorted for you: a lapsed sign-in, a quota that has been reached, a CLI that is missing, or a timeout.
