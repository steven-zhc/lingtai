# #1592: design note for the setup end's readiness scope

## Where the scope is applied

Apply the scope once, in `liveSetupDoctorEffect`, by narrowing the report. Do not filter in each consumer.

`setup-end.ts` builds three things from the whole report:

```ts
return { report, toFix: toFixSummary(report), blocks: formatReport(report), next: nextOf(report.results) }
```

That is `apps/cli/src/setup-end.ts:34`. The ticket's Fix names only `toFixSummary` and `nextOf`. But `blocks` is `formatReport(report)` = `renderDoctor(report, { next: false })` (`doctor.ts:4742-4744`). It draws every `fail`/`warn` block, and its header line counts them itself (`doctor.ts:4601-4614`). If only the summary and `nextOf` are scoped, the card would say `✓ ready` and then print comic-acp's problem block and `1 to fix` under it. The Edges forbid exactly that ("Never their blocks").

So:

- **Add one predicate in `doctor.ts`**, e.g. `inScope(row, project)`. A row is out of scope only when:
  - `row.project` is set and `!== project`, or
  - `row.projects` is set and does not include `project`.
  
  With `project === undefined`, every row is in scope.
- **`toFixSummary(report, project?)` and `nextOf(results, project?)`** filter through it. This meets the Done-when wording.
- **`formatReport(report, project?)`** filters through the same predicate.
- **`liveSetupDoctorEffect(project?: string)`** splits `report.results` into `mine` and `others`. It returns:
  - `report`: the tally of `mine`, via `tally(mine)` (`doctor.ts:4510`). The `✓ ready — doctor: all N passed` line (`setup-card.ts:303`) then counts the same rows the decision was made on.
  - `toFix`, `blocks`, `next`: computed over `mine`.
  - a new `SetupDoctor.elsewhere: number`: `toFixSummary` over `others`, problems only. Warnings are not counted (Edges).
- **The filter keeps row objects; it does not copy them.** `shareFixes` (`doctor.ts:3256`) has already run at `doctor.ts:4442` by then. `timed` copies with `{ ...row, ms }` (`doctor.ts:3243`), so the new fields survive it with no change.
- **`printSetupEndEffect` calls `world.doctor(facts.project)`.** `setup-end.ts` must keep importing `doctor.ts` only dynamically ("Imports nothing from `doctor.ts` by value — `init.ts` reaches this", `setup-end.ts:5-6`). That is why the scope goes into the `doctor` callback and is not applied in `printSetupEndEffect`.
- **Widen `world.doctor`'s type** to `(project?: string) => …` at `add.ts:90` and `init.ts:288`. Existing fakes that take no argument still typecheck.
- **Leave `init.ts:951`'s card-less path unchanged.** It calls `world.doctor()` with no project, which is the "machine-only init: nothing is left out" edge.
- **Print the "other projects" line in `printSetupEndEffect`,** right after `renderReadyLine` (`setup-end.ts:75`) and before `blocks`, only when `elsewhere > 0`. Use the form `2 problems in other projects — lingtai doctor`, with singular "problem" for one. It never sets `fix`.

The project key matches on both sides: `facts.project` is `repo` (`add.ts:564`) or `result.name` (`add.ts:309`). That is the same name the recipe is keyed by (`recipePath(repo)`, `add.ts:524`), and the doctor rows build their names from that store name (`f.project`, `state.project`, `project.project`).

## Rows that need `project`

The ticket's list is incomplete. These are every per-project row I found in `doctor.ts`. The agent should still grep for any others.

| Row name | Line |
|---|---|
| `recipe: ${f.project} spelling` | 2573 |
| `hold label: ${f.project}` | 2820 |
| `recipe: ${f.project}` (three branches) | 2843, 2854, 2871 |
| `runtime: … unpriced` / `unsandboxed` / `limits` | 2946, 2962, 2976 |
| `env: ${project} extensions` | 3163 |
| `${label}: ${project} signed in` | 3336 |
| `${role}: ${project} codex ready` | 3381 |
| `discuss: ${project} codex_text` | 3437 |
| `steps: … signed in` (rename path) | 3687 |
| `triage: ${project.project} limits` | 3729 |
| `sandbox: ${project}` | 3947 |
| `sandbox: ${state.project}` (recipe does not resolve) | 4005 |

The `env: (unnamed)` row at `doctor.ts:3596` is `skip`, so `toFix` never counts it (`doctor.ts:4720` keeps only `fail`/`warn`). Leave it without a `project`.

Aggregate rows stay machine rows (no `project`). These include `recipe: resolves for every project`, `env: declared names, and which layer`, the sandbox canary, and every `recovering(load(), () => null)` skip.

**Set `project` where the row is built, inside each builder.** Every builder above already takes the project name. Do not stamp it on afterwards in `runDoctor`'s `pushAll`, because builders called outside `runDoctor` would then miss it.

**Do not add `project`/`projects` to `doctorJson`** (`doctor.ts:4754`). The ticket says `--json` is unchanged.

## Token rows

- **`sandboxedProjectNames`** (`doctor.ts:4402-4423`) today returns `Effect<boolean>` through `named.some(Boolean)`. Change it to return the names, `Effect<readonly string[]>`. Keep the rule that a recipe that does not resolve counts as no, and that a failed load gives `[]`.
- **`claudeTokenRow` / `copilotTokenRow`** (`doctor.ts:3474`, `3516`) take that list instead of a boolean. A non-empty list means `fail` with `projects: names`. Update `doctor-claude-token.test.ts` and `doctor-copilot-token.test.ts`, which pass boolean fakes.
- **These failures stay plain machine rows, with no `projects`:**
  - the **classic `ghp_` Copilot token** (`doctor.ts:3524-3531`): it fails whoever needs it, and the code never asks about any project;
  - the **reader-threw** branches (`doctor.ts:3490`, `3550`): the token could not be read, and a failed read is never *no problems*.
  
  The ticket's rule covers only the rows that "fail *because of* a project", and these two do not.
- **A token row left out by `projects` counts toward `elsewhere`.** Another project's need is what made it fail.

## Tests (all unit; no integration needed)

- **Builders carry their project.** Reuse the fixtures in `doctor-titles-projects.test.ts`, `doctor-ownerless.test.ts`, `doctor-sandbox.test.ts` and `doctor-spellings.test.ts`, which already drive `recipeRow`, `limitsRow`, `codexRoleRow`, `declaredEnvironment`, `sandboxRows` and `recipeSpellings`. Assert that every row for named project `p` has `project === 'p'`, and that the aggregate rows have none.
- **Setup end, extending `setup-end-next.test.ts`.** Pass a fake `doctor(project)` that returns a `SetupDoctor` with zero problems and `elsewhere: 1`. Assert:
  - `✓ ready`;
  - the other-projects line;
  - no `fix`, so `add` keeps its first-ticket `NEXT`;
  - and the reverse case: the setup's own project's failure gives `✗ not ready` and its fix.
  
  The real split belongs in `doctor.ts`'s exported helpers, so the "B's `limitsRow` leaves A at zero problems and `nextOf` undefined" test runs over plain rows. It needs no fake doctor and no filesystem.
- **The rest of the gate** is `pnpm typecheck`, `HOME=/nonexistent pnpm test`, `pnpm lint` and `pnpm fmt:check`. Nothing here needs `pnpm test:integration`.
- **The human check, "`lingtai add` beside a failing project shows `✓ ready`",** is visible only in the terminal output. It writes nothing to `events`.
