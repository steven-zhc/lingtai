# `acceptance:`

| | |
|---|---|
| **Does** | Has an agent write the ticket's acceptance cases as `<ticket folder>/cases.md` and their translation `cases.steps.json`, and commits both alone once the implementer has passed. |
| **Write it at** | `implement` — beside the `agent:` that writes the change. |
| **Needs** | `acceptance: <runtime>`, the agent that writes the cases, and a `verify:` block in the recipe. |
| **Refuses** | A recipe with no `verify:` block, any step but `implement`, and `verify.cases`, which is refused by name (`packages/recipe/src/resolve.ts:622-626`). |
| **Watch out** | The check that translates the cases is not optional: if its call cannot run, the step does not finish. Cases a person already wrote at the path are kept and no agent runs. |

Reads the ticket's body, the recipe's `verify.example` and the frontmatter of every `SEED.md` under `verify.seeds`, and
asks the runtime for the cases as its reply. It is shown the design note and never an implementation or a browser. The
agent writes nothing in the worktree: only cases that pass the check are written and committed, as
`test(acceptance): the cases for #<n>` (`packages/conductor/src/keep-port.ts:68`).

## What it does

- **The file** is at the folder the `ticket:` action names at `design` (`resolve.ts:623`). One `## ` heading per use
  case, each line a plain sentence. Only `given: <seed> —— <sentence>` keeps its word: it chooses a
  seed by name, and its `needs` chain runs first ([reference](../reference.md#how-a-given-line-runs)). A case that
  needs no state has no `given:`. A heading's example title is stripped (`withoutExampleTitle`,
  `packages/actions/src/acceptance-action.ts:1606`).
- **The translation** `cases.steps.json` sits beside the cases (`packages/verify/src/translation.ts:15-21`), one entry
  per sentence keyed by its hash. A sentence that says several things gets several steps (`translation.ts:23-28`). The
  PR's body shows each sentence beside its steps, which is where a person catches a mistranslation
  (`packages/domain/src/pr-description.ts:29-33`). The implementer may not touch either file.
- **One small-model call** (`verify.checkModel`) translates every sentence and refuses any that cannot become steps the
  runner can do, with the sentences named; a sentence that can be split is split, never refused for its "and". What a
  `do:` may do is `RULES` in `translation.ts`: one action on one element per step, with uploads refused (`UPLOAD_REFUSAL`). The refusal goes back to the agent once. A failure of the call is
  not a skip: the step does not finish (`acceptance-action.ts:927-930`, `:1632`).
- **Cases that do not parse, steps the runner cannot do, or a check call that could not run** end the step as the
  environment's: twice means it does not finish and no round is bought. What happened is in the log, on the
  `implement` step's `StepEnded`: *the acceptance agent twice wrote cases …* (`acceptance-action.ts:1698-1724`).
- **Coverage** runs only when the ticket's body has a `## Use cases` section (`useCasesOf`, `acceptance-action.ts:1036`),
  whatever its label. Once the form check passes, a second call lists the use-case claims no step checks; they go back
  to the agent once. The second answer is committed once it passes the form check, whatever its coverage; the first is not kept. It never fails the cases: the evidence
  says `use case "<title>": "<claim>" has no step`, or `the coverage check could not run: <why>`
  (`coverageNote`, `:548-552`).
- **A case's own rows.** The agent finds a case's rows by a value its `given:` lines chose and compares them with
  each other; it never counts the whole list or picks a row by position unless the ticket asks (`CASE_WRITING_RULES`,
  `translation.ts:479-491`), because the application may already hold demo data.
- **The design's `seeds:` list.** A seed named in the frontmatter `seeds:` of the ticket's design note, as committed,
  is one the implementer may change; any other seed stays refused (`packages/conductor/src/designed-seeds.ts:7-11`).
- **Cases already at the path** are read from git. A last commit subject of `test(acceptance): the cases for #<n>` is
  this action's own and is rewritten and committed only if it changed; any other is a person's, and the action passes
  running no agent (`whoWrote`, `:1756`). A history that cannot be read does not finish.
- **A question** instead of cases ends the step `asked`; spend is one `RunSpent`. `do: open /path at <W>×<H>` sets the
  window first, default 1280×720 (`packages/verify/src/window.ts:1`).
- **After a red `verify:`** the cases agent is given the cases with numbered lines, their translations, what
  `verify:` printed and the fixer's objection (`casesReviewText`, `:578-640`). It answers `stand`; `change`, as edits
  by line number, each with a `quote` copied word for word from the ticket (one quote not in the ticket refuses every
  edit); or `retranslate`. An edit may not drop the only step for a claim, it replaces it. Only lines whose
  translation is missing are checked again. The change is committed as
  `test(acceptance): the cases for #<n>, round <k>` (`packages/actions/src/case-review.ts:60-61`); a round where
  nothing changed reaches a person.

## Where it may be declared

`implement` only, beside the `agent:`. Anywhere else the recipe is refused by name (`recipe.ts:1833-1836`).

## Parameters

| field | type | required | what it means |
|---|---|---|---|
| `name` | string | yes | How every verdict and reading addresses this action. |
| `acceptance` | string | yes | The runtime that writes the cases, the same names as `agent:`. |

## Examples

The Express LocalLibrary's recipe (`doc/milestone/0.17.0/acceptance-zh.md:461-466`):

```yaml
implement:
  - name: write the change
    agent: claude-code
    prompt: ""
  - name: cases
    acceptance: claude-code
```

Its ticket's first use case, *An overdue copy is first, red, and says Overdue*
(`acceptance-zh.md:506-507`), became these lines of `cases.md`, under a heading of the same title. The row is picked by position only because the use
case says *first*:

```markdown
- given: bookinstance —— a copy of the book Foundation by Isaac Asimov with imprint Upcoming Copy, status Loaned, due back 2099-12-31, which is far in the future.
- given: bookinstance —— a copy of the book Foundation by Isaac Asimov with imprint Overdue Copy, status Loaned, due back 2020-01-15, which is long past.
- Open /catalog/bookinstances.
- Check that the first line of the copy list contains "Overdue Copy".
- Check that the first line of the copy list says "Overdue".
```

## What it refuses

A step but `implement` (a `build:` entry, say) is refused when the recipe resolves, before a worktree or any money:

> the ticket's acceptance cases are written by an agent that starts beside the implementer and never sees its code, so
> that what they check is what the ticket asked for rather than what was built — `acceptance:` moved from `design` to
> `implement:`, where it is declared beside the `agent:` and both start together

A `verify.cases:` key is refused the same way:

> verify.cases: the cases are `cases.md` in the ticket's folder, which a `ticket:` action at `design` names
> (`ticket: tickets/{{issue}}`, and that is the default where none is written) — remove `verify.cases`

### When no seed fits, and on a `brief` ticket

A case whose state no seed makes is answered with a ```` ```missing-seed ```` fence holding that state (`acceptance-action.ts:204-220`). On a `spec` ticket `implement` stops for a person, who adds a seed
(`lingtai seed write "<the state>"`, then `lingtai seed merge <name>`) and runs `lingtai requeue #<n>`.

A `brief` ticket may get no cases: the agent answers with a ```` ```no-cases ```` fence holding the reason, and the
action passes committing nothing. `verify` reads the reason only where no cases file exists and puts it on the PR as
*Acceptance not passed* (`packages/actions/src/verify-action.ts:247-263`). Cases in the ticket folder always win. On a
`spec` ticket the same answer is refused like cases that do not parse; an empty reason is refused everywhere.

## Related

- [`verify`](verify.md) — runs the cases this one writes, at `build`.
- [`agent`](agent.md) — the drafter whose document `implement` is briefed with.
- [`plugins/index.md`](index.md) — the sixteen, and which step each serves.
