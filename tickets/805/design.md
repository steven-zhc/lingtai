Only `config.example.yml:86-93` needs to change. Grepping for *NOT counted*, *never priced* and *reported no cost* outside `doc/decisions-archive/` finds the old claim in one live document, and that is this one. The other hits are listed below so nobody edits them.

## What the comment must say, and the line that proves it

- **What counts.** The ceiling is reached when `day.reportedCents + day.estimatedCents >= Math.round(ceilingUsd * 100)` (`packages/conductor/src/day-ceiling.ts:128`). Reported cost and the rate-card estimate both count. The header puts it this way: a null-`costUsd` row *"carries the estimate the `spend` fold stored … and is counted as an *estimate*; one nothing could price is *unknown*, and the ceiling cannot see it"* (`day-ceiling.ts:5-9`).
- **Keep the examples and attach them to the right clause.** *"every Codex run, and a Claude Code run that was killed"* (`day-ceiling.ts:6`) describes a run that **reported** no cost, which is the case that gets priced. It does not describe the unknown case. The old comment used those examples for "not counted", so carrying them over word for word keeps the error.
- **Two more facts from the header that fit in one clause:** *"A reported figure is never repriced"*, and *"A process that died before it appended `RunSpent` leaves no row at all, and is not counted either"* (`day-ceiling.ts:9-14`). Include the second one. It is the other way a run stays outside the figure.
- **Stopping.** Keep *pauses … finishing every pass in flight* and *until local midnight or `lingtai resume`* from the current lines 87-88. The ticket does not change this, and 0122 §5 is the ADR the comment already cites.
- **Concurrency.** The words matter here: without a ceiling it is **one pass in all, across the whole installation**, not one per project. The code is `const limit = slots && !slots.ceilingSet ? 1 : wanted` (`apps/cli/src/conduct.ts:329`), and the `PassSlots` doc says *"while none is, the installation runs one pass in all"* (`conduct.ts:139-140`). A `runtime.concurrency` above 1 is not refused. It is ignored, and the conductor says so: *"runtime.concurrency N is ignored — no daily ceiling is set, so one pass runs in all"* (`conduct.ts:330-331`). The comment should say "ignored", not "refused" or "an error". `ceilingSet` is `machineDayCeiling() !== undefined` (`conduct.ts:583`), so the env override `LINGTAI_LIMITS_DAY_USD` also counts as setting it.

Keep `LINGTAI_LIMITS_DAY_USD overrides.` and the commented `# day_usd: 50` exactly as they are.

## Hits to leave alone

- `tickets/637/design.md:35,57,60` and `tickets/645/design.md:43` still carry the old wording. They are the design notes for those tickets, and 645.md quotes the old text so it can say what to rewrite. They are history, the same way an archived ADR is, and rewriting them would make them say something they never said.
- `apps/cli/src/doctor.ts:1767,1781`, `tickets/721/design.md:95` and `apps/cli/unit/doctor-titles.test.ts:131` say *"reported no cost"* about the doctor's **unknown** warning. That is a separate claim, and the ticket rules out behaviour changes. A test also pins the title.
- No other hit is about the ceiling.

## Checks

The diff only touches a YAML comment, so `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test` should be unaffected. Run them anyway, since the build step does.
