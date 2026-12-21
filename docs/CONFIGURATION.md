# Configuration

Autora reads these from the environment when it starts. Provider keys and most choices can also be made in the app
(Settings); where both are set, the line says which one is used.

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Google Gemini key — or add one in Settings instead |
| `OPENAI_API_KEY` | OpenAI key |
| `ANTHROPIC_API_KEY` | Anthropic Claude key |
| `DEEPSEEK_API_KEY` | DeepSeek key |
| `OPENROUTER_API_KEY` | OpenRouter key |
| `GEMINI_MODEL` | Starting model for Gemini (default `gemini-flash-latest`, the rolling free-Flash alias); a model chosen in Settings wins |
| `GEMINI_THINKING_BUDGET` | Thinking tokens (default `0` for a responsive console; `-1` lets the model decide) |
| `AUTORA_STATE_DIR` | Where settings, keys and the spend ledger are written (default: `$AUTORA_HOME/settings`, else `.autora/` beside the app) |
| `AUTORA_PORT` / `AUTORA_HOST` | Where to listen (default `3000` on `127.0.0.1`, this machine only; set `AUTORA_HOST=0.0.0.0` to reach it from other devices. The container uses `8817` on `0.0.0.0`) |
| `AUTORA_ALLOWED_HOSTS` | Names Autora may be addressed by beyond addresses, `localhost`, single-label names, `.local`/`.lan`/`.internal`/`.home.arpa` and Tailscale's `.ts.net`, comma separated (`.example.com` allows a domain and everything under it; `*` turns the check off). A request under any other name is refused, which stops a DNS-rebinding page from talking to Autora. Set it when Autora is behind your own domain, or add the names in Settings, System, Addresses, which keeps them across an update. A name only this variable gives is saved there the first time a request comes in under it |
| `AUTORA_DEV_HOSTS` | The name dev mode's live copy is opened at (docs/DEVMODE.md); also in Settings, System, Addresses |
| `AUTORA_LAN_URL` / `AUTORA_LAN_HOST` | This box's address (`http://192.168.1.10:8817`) and name (`umbrel.local`) on the home network, for the desktop relay and the Home page's house links; also in Settings, System, Addresses, which wins |
| `AUTORA_TRUSTED_PEERS` | Hostnames or addresses, comma separated, that alone may connect to HTTP and HTTPS, including WebSockets (loopback always may). The Umbrel app sets its own proxy; a direct authenticated tunnel also needs its connector listed. Unresolved names fail closed, are logged and retried |
| `AUTORA_WORKDIR` | Where the agent's commands run when Settings names no directory (the Umbrel app sets `/host`, the host's filesystem) |
| `AUTORA_TLS` | `1` also serves https on the next port up, with a certificate Autora issues from its own authority (download it at `/autora-ca.crt`) |
| `AUTORA_TLS_PORT` | Where the https listener goes (default: `AUTORA_PORT` + 1) |
| `AUTORA_TLS_CERT` / `AUTORA_TLS_KEY` | A real certificate and key (PEM files) to use instead of Autora's own |
| `AUTORA_TLS_NAMES` | Extra names or addresses, comma separated, for the certificate shown to a browser that connects by bare IP |
| `AUTORA_LLM_BASE_URL` | Local OpenAI-compatible endpoint |
| `AUTORA_BROWSER_PATH` | The Chromium to drive (default: the usual system paths; `/usr/bin/chromium-browser` in the container) |
| `AUTORA_CONTEXT_TOKENS` | The context window the prompt is kept inside (default `100000`; set it to your model's window for small local models) |
| `AUTORA_COMPACT_AT` | Fraction of that window at which older turns are folded into working memory in the background (default `0.75`) |
| `AUTORA_PROTECTED_TURNS` | Most recent messages that are never summarised (default `6`) |
| `AUTORA_MAX_TOOL_TOKENS` | Tool output longer than this is kept in the session vault, with its start and end left in the prompt (default `3000`) |
| `AUTORA_COMPACTION_MODEL` | A cheaper model of the same provider to write the working memory with (default: Settings' Background model, then the talk-mode model, then the chat model) |
| `AUTORA_MAX_OUTPUT_TOKENS` | Output tokens the model may write per step of a task (default: 8192) |
| `DEEPGRAM_API_KEY` | Speak through Deepgram's hosted Aura voices; a key saved in Settings -> Secrets wins |
| `AUTORA_DEEPGRAM_VOICE` | The Deepgram voice to start with (default `aura-2-thalia-en`); a voice picked in Settings wins |
| `AUTORA_BROWSER_HEADED` | `1` shows a real browser window instead of running headless |
| `AUTORA_BROWSER_FPS` / `AUTORA_BROWSER_QUALITY` / `AUTORA_BROWSER_STREAM_WIDTH` | How much live video to send (default `24` fps, at most `30`; quality `72`; the page's own `1280` wide) |
| `AUTORA_BROWSER_TZ` / `AUTORA_BROWSER_LOCALE` | The time zone and language the browser reports to sites (default: looked up from this machine's public address, kept a week) |
| `AUTORA_SHELL` | The shell commands run in when Settings names none (then `$SHELL`, then bash, ash, sh) |
| `AUTORA_DEEPGRAM_STT_MODEL` / `AUTORA_DEEPGRAM_STT_LANG` | What talk mode listens with through Deepgram (default `nova-2`, `en-US`) |
| `AUTORA_DEEPGRAM_STT_URL` | A Deepgram-compatible listening server to use instead of Deepgram's (the key is sent there) |
| `AUTORA_MCP_BIN_DIR` | Where downloaded MCP server binaries go (default `$AUTORA_HOME/bin`) |
| `AUTORA_PUSH_SUBJECT` | The contact sent to push services with phone notifications (default `mailto:autora@localhost.invalid`) |
| `AUTORA_HOME` | State directory (default `~/.autora`; `/data` in the container) — the one place that survives an update |

