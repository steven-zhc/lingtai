raw: Write one more ticket draft: large pages for the `layout` eval.

Context: L1-L8 are published as #2010-#2017 and #1942 was edited; all are held, under epic #2018. The published bodies are in `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/published/`. The owner agreed to one more ticket for this epic and wants to read it before it is published.

Decided (do not reopen): ADR 0133 order of work, step 7 (`doc/decisions/0133-a-prompt-is-measured-by-evals.md:268`), and `solution.md` lines 264 and 766 in the meeting directory. Pages are made by a script and copied into the case folder when a case is written.

Scope
- A script in the repository makes a few large, made-up pages. Same input gives the same bytes; no network, no model call. No real tickets, spending, names or paths: this repository is public.
- Harder `layout` cases on those pages, in the case form of #2011, including at least one held out.
- `layout` only. `act` is named in the ADR step but is outside this epic; say so in the ticket.
- Comes after #2017 (blocked by it).

Work out from the current code and the published tickets, and cite file:line
- What "large" has to mean here: what the layout prompt actually receives from a page, any cut-off or size limit on it, and which difficulties a large page adds. Give measurable sizes, with a reason.
- How many pages and cases, kept as small as is useful, and what each case tests that the existing ones do not.
- Who settles the expected results. The agent proposes; the owner settles them. Say how that happens in the PR.
- The effect of adding cases on the comparison with the version in use (the shared-cases rule), and on the cost of a full run. Mark estimates as estimates.
- What tests prove without a model. The working agent runs no eval that costs money.

Rules: same ticket rules and shape as L2-L8 (CLAUDE.md, the write-ticket skill, four-row table, labels `feature`, `lingtai:hold`, `lingtai:brief`, size stated). Keep the body short. If it is too big for one ticket, say so and propose the split instead of squeezing it in.

Write only `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/large-pages/L9.md`, and `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/large-pages/notes.md` with evidence, assumptions and any question only the owner can decide. Change no code, Git state, GitHub or other file. Run no paid eval. Finish with worker_done naming both files.
