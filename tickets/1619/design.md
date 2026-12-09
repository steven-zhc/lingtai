No design note is needed for #1619. The ticket already says everything the change needs, and the worktree matches it:

- `apps/cli/src/pr.ts:222` prints `` `Next PR: ${draft.length} ticket(s) landed on ${recipe.branch.personal ?? recipe.branch.main}` ``.
- `git grep -n "^draft: " doc` finds only the two lines the ticket names: `doc/connect-github.md:74` and `doc/team.md:46`.
- None of the edge cases is left open, so I have no question to ask.
