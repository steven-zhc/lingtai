| | |
|---|---|
| **Problem** | Layout's 20 cases sit in one flat folder, so a part of the ability has no name a command could take. |
| **Want** | Each case is at `evals/layout/cases/<scenario>/<case>/`, code refuses one in the wrong folder, and `pnpm evals layout`, `--dry` and `--held-out` work as before. |
| **Fix** | Move the cases, read two levels, check each folder against its step, and update paths and tests. |
| **Watch out** | **Reach**: 20 case folders moved with no change inside, `layout.ts`, `run.ts` where it names a case's answers and sessions, three test files, ADR 0133 §1. **Two scenarios may hold one case name**: answers and sessions are named by the name alone today, so one would overwrite the other. The agent never runs `pnpm evals`. |

---

**The evidence.**

- Cases are read one folder deep (`apps/cli/src/evals/layout.ts:272-290`) and opened at `/<name>/page.html` (`:251`).
- A run's answers go to `join(runDir, c.name, n)` and its session is `evals-layout-<run>-<name>-<n>` (`apps/cli/src/evals/run.ts:244`, `:256`).
- The cases' folder is named in `apps/cli/unit/evals-layout-cases.test.ts:15` and `apps/cli/integration/evals-layout.test.ts:17`.

## Folders

A scenario is what the step does: `align` for an `align` step (16 cases, 5 held out), `space` for a `same space` step (4 cases, 1 held out).

In `doc/decisions/0133-…` §1, say the folder form.

## Edges

- **A folder under `cases/` that is not a scenario, or a `case.json` directly under `cases/`**: refused by name, never skipped in silence.
- **A case in the other scenario's folder**: refused by name before anything is spent.
- **One case name in two scenarios**: each keeps its own answers, grade and session.
- **A page's address changes with the move**: every label must still hold under `--dry`; the operator checks it, since an attempt cannot start Chromium (#1995).
- A restart, two runs at once, a pause: as before.

## Out of scope

- Names on the command line, `--full`, `--list`, scoring and where results go: E2b.
- Any change to a case's content, a grade or what a run writes.

## Done when

- [ ] The 20 cases are under `cases/align/` and `cases/space/`, and a unit test holds their form, their counts and that each is in the folder its step says.
- [ ] Unit tests with fakes: each refusal above; two cases of one name keep separate answers and sessions; the plain run, `--dry` and `--held-out` take the same cases as before.
- [ ] The integration test reads the new paths. The agent updates it and does not run it.
- [ ] ADR 0133 §1 says the folder form.
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass; no number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up.

## Related

- #1995 decided the case form and `--dry`; #1997 the 20 cases and which six are held out.
