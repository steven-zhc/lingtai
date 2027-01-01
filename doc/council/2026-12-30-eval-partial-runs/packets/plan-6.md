raw: Council evals: ticket plan, draft 6

You are the Ticket Planner. Work only on files. No code, no commit, no GitHub change, no `pnpm evals`.

Folder: `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/`
Read: `tickets/draft-5/` (all), `results-format.md`, `doc-grading-guide.md`, `solution.md`; the repository's `CLAUDE.md` and
`.claude/skills/write-ticket` if it is there; and the code each changed ticket cites, at `c3b2f0d2b`.

The owner has decided three things since draft 5:
1. Grading is by item, and every item has a reason (`doc-grading-guide.md`). All items must pass. No total score.
2. A run's result is one JSON file (`results-format.md`). It replaces the Markdown summary and E3's separate record. A display comes later.
3. The result carries the prompt's hash.

Write `tickets/draft-6/`: a full copy of draft 5, with only what these decisions change.
- **E2b**: the JSON result for full runs and parts, its form, the few terminal lines made from it, layout's grading by item. Say how
  layout's items give today's grades (*miss*, *false alarm*, *not found*, *wrong element*, *no answer*), so that **what passes layout does not change**.
- **E3**: its hashes are fields of that file, not a second record. Keep every rule on which run decides.
- **E5**: act's five items, `nothing else` among them: how a page shows that something other than the labelled effect happened, and how `--dry` proves it. Write what it cannot see.
- **E6, E7, E8, the four edits, `plan.md`**: only where a sentence is no longer true. #1942 links to `evals/grading.md`.
- ADR text in the tickets: 0133 §4 (items, reasons), §7 (JSON, hash) and wherever *summary* now means the JSON.

`evals/grading.md` is put in the repository directly, by the Chair, with no ticket: tickets cite it and do not create it.
If E2b becomes too much for one sitting, split it and say why. Do not add a ticket for the display: list it in `plan.md` as later work.
No model grader is built by any of these tickets.

If a decision above cannot work with the code, or `results-format.md` is wrong or missing a field, say so with the line. Do not work round it.
At the end write `tickets/draft-6/changes.md`: each changed file, what changed, why. Report the path and any open question.
