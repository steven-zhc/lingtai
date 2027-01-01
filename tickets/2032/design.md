I've written no design note for #2032, because the ticket already settles its shape.

I checked its pointers against the worktree:
- **Where it goes:** the ticket places `--list` right after `parsed.refused` at `run.ts:593`, and the code there matches.
- **The pick of the last full run:** the rule `--adopt` uses at `run.ts:964-969` is the one to pull out into a shared function.
- **The words for the run in use:** the ones to keep are `inUse` at `terminal.ts:42-55`.
- **The prompt hash:** `promptHashOf` at `evals/adopt.ts:309`.
- **What `--list` can read:** the facts it needs come through `deps.list`, `deps.load`, `deps.read` and the `RealDeps` fields `liveAtHead` and `fs.results` (`run.ts:145-165`, `:240-258`).

Every edge on the checklist is either answered under *Edges* or listed as out of scope, so I have no question to ask. What's left is ordinary implementation choice, such as the input type of the new function in `list.ts`, and the implementing agent can make that from the ticket.
