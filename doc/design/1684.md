# #1684: what setup writes for `triage:`, and where it writes it

## Where it goes: two places, not one

The ticket says the block goes in "the one place that builds a new recipe (the same place `DEFAULT_END` is applied)". There is no single place. The `steps.end` seed is written in three separate spots:

- `apps/cli/src/first-project.ts:756-761`: `lingtai init` on a local directory, as `seeds`, used only when `fileText === null`.
- `apps/cli/src/add-github.ts:501-512`: `lingtai add owner/repo`, as `seeds`, used only when `existing === null`.
- `packages/setup/src/setup-answers.ts:197-201`: the board, inside `setupChanges`. This is reached from `packages/conductor/src/add-from-page.ts:228`.

`DEFAULT_END` itself (`propose-setup.ts:95`) is only the proposal's display line. It is never written.

The triage block cannot be a seed. Seeds go into `pending` before any question is asked (`project-list.ts:329`, `const pending: RecipeChange[] = [...at.seeds]`), and the triage agent depends on the writer answer, which comes later. So the block is written at the two places where the writer is already known:

1. **CLI (`init` and `add`):** add a new entry in `packages/setup/src/project-list.ts` called `triage`. It is derived from the writer, not asked, and it follows the same pattern as `findings-judge` (`project-list.ts:1871-1929`: `derive: (ctx) => ctx.answers.writer ?? ''`, no question). Place it right after `findings-judge` in `list`. Give it `applies: (ctx) => !rerun(ctx)`, where `rerun` is `ctx.start.text() !== null` (`project-list.ts:351`). Both `init` and `add` walk this list, so one entry covers both. The sandbox entry is the precedent for "a new recipe only": it only writes the whole block when `!rerun(ctx)` (`project-list.ts:1488-1494`).
2. **Board:** in `setupChanges`, push the block only when `!rewrite`. This follows the sandbox line at `setup-answers.ts:237-238`: *"A recipe already on disk is never given the block (#1160)"*. `rewrite` is `draft.text() !== null` (`add-from-page.ts:228`), so it also covers a board setup over any existing recipe, including a retried registration whose first attempt already wrote its own block.

Both places call one pure function. Put it in `packages/recipe/src/answers.ts`, next to `findingsJudgeChanges` (`answers.ts:83`), which is the same kind of rule (a block whose content follows the writer). It is exported from `@lingtai/recipe`, which setup already imports.

```
triageFor(writer: string, signedIn: readonly string[])
  : { value: { agent: 'claude-code' } | { agent: 'codex'; tools: 'full' } }
  | { none: string }   // the sentence saying why no block was written
```

## How the runtime is chosen

- **writer `claude-code`** → `{ agent: claude-code }`. Write it out even though it matches the schema default (`recipe.ts:3119`, `agent: DiscussAgent.default('claude-code')`), so a person reading the file can see which agent triages.
- **writer `codex`** → `{ agent: codex, tools: full }`. This was settled in the ticket's answer. With the default `tools: none`, codex fails in two ways. It throws `ToolsCannotBeDenied` unless `codex_text` is configured (`packages/agent/src/runtimes.ts:169-180`). And doctor's `triage: <project> codex ready` row fails; its remedy text is *"or set triage.tools: full to run the Codex CLI with tools on its own login, which needs no codex_text"* (`apps/cli/src/doctor.ts:3481-3482`). The schema accepts `tools: full` only with `agent: codex` (`recipe.ts:3147-3150`), so this is the only combination where `tools` appears. The cost: triage runs with tools on every new codex project.
- **any other writer** (`copilot`, or an implement-only agent from `isImplementOnlyAgent`, `recipe.ts:1347`). `DiscussAgent` is `z.enum(['claude-code', 'codex'])` (`recipe.ts:2947`), so these cannot triage. Write `{ agent: claude-code }` if `claude-code` is in `signedIn`. Otherwise write nothing and return the sentence. "Configured" means **signed in, as the writer question reads it**:
  - CLI: `readRuntimes(ctx)` (`project-list.ts:481`), the same read whose `r.signedIn` the writer offers use (`project-list.ts:1145`, `1170`).
  - Board: the proposal's `runtimes` (`propose-setup.ts:52`, `ProposalRuntime extends RuntimeFound`).
  
  Never fall back to `codex`. That would bring the `tools: full` cost to a project whose writer is not codex, which the answer did not agree to.
- **runtimes read failed** (CLI `readRuntimes` refused, or the proposal's `runtimes` line is `known: false`): treat claude-code as not signed in. Write no block and say the read failed. An unknown runtime list is not a list where claude-code is signed in, and the ticket's rule is *"never write a block that fails to resolve"*. This only matters for the fallback branch. A `claude-code` or `codex` writer does not need the read.

## Saying it in the summary

- **CLI:** the entry gets a `presentation` row labelled `triage`, in group `attempt` next to the discuss row (`project-list.ts:1400-1408` is the shape). Its value is `claude-code`, `codex (tools on)`, or `off`. When the value is `off`, `write` pushes the `none` sentence onto `ctx.log`. That way it prints in the walk the same way `SANDBOX_OFF_LINE` does (`project-list.ts:1486`). Suggested wording: *"no triage: copilot cannot triage and claude-code is not signed in — every hold waits for you; add `triage:` once one is"*.
- **Board:** `SetupForm` (`setup-answers.ts:91`) gains `signedIn: string[]`. The page fills it from `proposal.runtimes` where `signedIn` is true. `setupChanges` passes it to `triageFor` along with `form.writer`. That covers a person changing the writer on the page after the proposal was made. The preview (`previewOf`, `add-from-page.ts:212`) already shows the written file, so the block or its absence is visible there. Add `triage` to `SAID` (`setup-answers.ts:47`), e.g. `'who reads a hold no rule answers'`, so the block gets its sentence above it like every other block.

## Not touched

- `recipe.ts`'s `triage: Triage.optional()` stays as it is. Its comment says why: *"A `.default(...)` here would put the key into every parsed recipe whether a file wrote it or not … every project's hash would move the moment a restarted daemon loaded this code"*. That is 0118 §3, and nothing here supersedes it.
- `limits`, `model` and `prompt` are never written. The schema's `.default({ turns: 40, wall: '5m', usd: 0.5 })` (`recipe.ts:3145`) applies.

## Tests (unit, no filesystem)

- `packages/recipe/unit/answers.test.ts` (or wherever `findingsJudgeChanges` is tested), testing `triageFor`:
  - claude-code → `{agent:'claude-code'}`
  - codex → `{agent:'codex', tools:'full'}`
  - copilot with claude-code signed in → claude-code
  - copilot without claude-code → `none` with a sentence
  - an implement-only agent behaves like copilot
  
  Also parse each returned value through `Triage` to pin "never write a block that fails to resolve".
- `packages/setup/unit/setup-answers*.test.ts`: a GitHub form and a local form each carry `['triage']` equal to `triageFor`'s value, and `rewrite = true` carries no `triage` change.
- The CLI walk: the project-list unit tests. Check whether `first-project`/`add-github` have unit coverage of `findings-judge`, and add the triage case next to it. A new recipe gets the block, a rerun (`start.text() !== null`) does not, and the `off` case pushes its line.
- No-schema-default: resolve a recipe text with no `triage:` and assert `recipe.triage === undefined`. This is a pure parse, so it is unit-level.

## Docs

- `doc/when-it-fails.md:27` and `:35`. Line 35 currently says *"Splitting a big ticket needs `triage:` in your recipe, and a judgement on review findings needs `judge:` at `proposed:`. Neither has a default"*. That was already wrong for the judge (setup writes it since #1448, `setup-answers.ts:256-259`), and after this change it is wrong for triage too. Say that setup writes `triage:` into a new recipe where the writer can triage (or claude-code is signed in as the fallback), and otherwise writes none and says so; that `judge:` is written only for a writer that can run at `findings`, and a recipe made earlier has whatever its own setup wrote; and that deleting `triage:` turns triage off.
- `doc/recipe.md`: the `triage:` section gets the same statement.
- The zh copies carry `blob:` set to the English file's blob (`doc/zh/recipe.md:3`), and `apps/site/unit/translation.test.ts` checks it. Restamp each with `git hash-object` of the edited English file after its final edit.
