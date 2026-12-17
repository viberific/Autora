# Automations

The Automations page (the looped arrows in the menu) is everything that runs without anyone typing. It replaced the
Schedules and Triggers pages and Settings' Automation tab (0.9.498).

## The idea

Most automated work does not need a model: fetch a page, pull a number out, compare it with last time, tell the person,
write a line to a file. Running that through an agent turn costs money every time and can come out differently. A
**flow** does it with blocks that run the same way every time and cost nothing. A model is woken only by the two blocks
that say so (Ask AI, Have the agent), and only where the work needs judgement.

The language is plain English and nothing else. Each block is a sentence with blanks in it. What a block makes gets a
name, and a later blank uses it by writing the name in braces: `{page text}`.

## Where it lives

| What | Where |
|---|---|
| The blocks, their sentences, templates, cleaning, the text a model is told | `src/lib/flows/blocks.ts` (shared by the page and the server) |
| Running the blocks (no model; the world comes in through `FlowIO`) | `server/flows.ts` |
| The list, its clock, webhook secrets, the conversion of old jobs and triggers | `server/flowservice.ts` |
| Routes: `/api/flows*`, `/api/flows/:id/hook`, `/api/flows/draft`, `/api/flows/adopt` | `server/routes/flows.ts` |
| The real world for a run (fetch, files, shell, notices, the budget, the model calls) | `flowService` in `server.ts` |
| The page | `src/components/pages/AutomationsPage.tsx`, `src/components/flows/` |
| The agent's tool | `automation` in `server/specs/schedule.ts`, its case in `server/tools.ts` |
| Tests | `tests/flows.test.ts` |

## Rules

- **When**: on a schedule (cron underneath, shown in words), when its web address is called (a secret is made when the
  flow is saved and shown once; `{webhook body}` holds what was sent), or by hand.
- **Deterministic by default.** Only `ask_ai` (one model call, no tools) and `ask_agent` (a whole turn in a chat of its
  own) wake a model. Both are refused when the day's automation budget is spent, and what they cost goes on the same
  ledger as a scheduled prompt (`server/automation.ts`).
- **Limits**: 5,000 blocks a run, 1,000 times round a loop, a 10-minute wait at most, 500,000 characters a value, three
  automations deep. Sums are read by hand (`workOut`); nothing a person or a model writes is evaluated as code.
- **Has changed** compares a value with what the same block saw last run. The first run only remembers it. The
  memory is the flow's own (`memory`, keys `seen:<block id>`), alongside what Remember keeps; Forget clears it.
- **Failure** is told once when a flow that was working stops working, not on every failed run.
- **Files**: a flow may not write inside Autora's own data folder.
- **The agent** may build, change, run and delete flows. It asks before making a new one (`approved: true`) and cannot
  add a block that wakes a model; it can keep the ones the person put there.
- **Older automations**: scheduled tasks (`/api/jobs`) and triggers (`/api/triggers`) still run as they did and are
  listed with the flows. **Edit as blocks** makes one a flow (a watcher becomes a get block plus "if it has changed",
  carrying over what it last saw) and removes the old one. A trigger keeps its secret, and its old address starts the
  flow.
