# Named fields stripped from memory_write / improvements / skill calls

Severity: high. Area: tools/server.

## Happened
2026-10-28, MiCasa/Cloudflare session: named parameters (subject, kind, facet,
source, title beyond the first, skill name) intermittently fail to reach
tools — the call arrives with only the first string argument. Effects:
- memory_write: "needs a subject/title" / "a reference needs its source" errors
  even when every named field was supplied; 9 consecutive stripped calls across
  3 tools at end of session; one succeeded on retry with body-only, proving the
  fields were present in the request.
- improvements action=record: "Give the finding a short title" with title supplied.
- skill action=use: "use needs the skill's name" with name supplied.

## Evidence
Example refusal: `Not written down. A reference needs its source` — retried 4x
with source present; succeeded only after moving source into the body text.

## Suggestion
Investigate the tool-call serialization for multi-param tools (named fields
dropped under some condition — long context, background jobs, or streaming
truncation). Log the received parameter object server-side on validation
failure so the mismatch is visible.

Workaround that works: embed critical named-field content inside `body`/`text`
(first positional), keep bodies under the length cap, or write via terminal.
