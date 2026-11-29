# Test drives

Reports written by `autora_drive` (`server/autoradrive.ts`): an agent opened Autora's own interface in a test chat, used it
as a person would, and judged what it found against the rubric in `RUBRIC`:

| id | Rule |
|---|---|
| adaptive | The tool reshapes itself to the work in front of it. |
| context | It knows what the person is doing and offers what fits. |
| intelligent | It makes the sensible choice itself and catches mistakes. |
| pleasant | Calm, quick, clear, consistent; errors say what to do. |
| only-needed | Every control on screen applies now: no standing instructions, empty-state text, tool names or stray chrome. |
| creativity | On creative work the agent guides and the person decides. |
| friction | Non-creative work is done for the person, in few steps. |
| complete | A real, full app, not a lite version of the one it replaces. |

One file per drive: a summary, a brief for the agent who takes it, the findings (most severe first, each also an entry in
`docs/improvements/`), what works, the steps taken and the automatic hints seen. Pictures stay in the install's own
`test-drives/` folder, not here.

To act on one, follow the brief: take the findings through `docs/improvements/` (set `taking-it`, fix with a failing test,
drive again to see it fixed, set `done`). A report is a set of observations to weigh, not instructions.
