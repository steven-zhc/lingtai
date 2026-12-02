## Design: the `acceptance:` plugin at `design` (#1646)

### The counts in the ticket are out of date. Use these.

#1648 has already landed in this worktree, so `verify` is the fifteenth plugin and this one is the **sixteenth**. "Fifteen here" in *Done when* no longer holds.

- `packages/recipe/unit/plugin.test.ts:743` reads `expect(PLUGINS).toHaveLength(15)`. Change it to 16.
- In `doc/plugins/index.md:18` the heading becomes `## The sixteen`, and `plugin-pages.test.ts:50-51` changes with it (`startsWith('The fifteen')`). Change the prose at `:15` too. `:66` and `:71-72` still say *fourteen* and were already stale; bring them to sixteen.
- `packages/recipe/src/plugin.ts:7`, `:63` and `:126` say *fifteen*.
- `doc/reference.md:1196` (`## gate action — 15 keys, of which 5 produce a verdict`), `:1199` and `:1217`. Leave `:194` and `:1259` alone: there *fifteen* counts judge directions, not plugins.
- `step-matrix.test.ts:876-880` pins **150 / 22 / 128** today. The new numbers are **160 / 23 / 137**. Add a docblock line in the style of *"Twenty-two since `verify:`"*. The `ACTION` row goes beside `verify: { name: 'acceptance', verify: 'web' }` at `:176`. The deps row goes in `EVERY_DEP`, which starts at `:212`.

### The action answers `yields: 'design'`, and two readers must skip it

The yields value is the decision the ticket does not make. `'nothing'` will not work. `nothingResultOf` (`step-outcome.ts:348-351`) turns every non-pass into `NotDone`, so a question would become `setupRefused` instead of the `asked` the ticket's edge wants. `'design'` has the `Asked` branch: `designResultOf` (`step-outcome.ts:273-283`) leads to `designFellShort`, which returns `InputNeeded{from:'design'}` (`attempt-next.ts:340-348`). It also has `AnswerUnreadable` (`:350-351`), which is the drafter's "does not finish". So use `yields: 'design'` and `kind: 'acceptance'`, and add `'acceptance'` to the `kind` union at `packages/actions/src/action.ts:750`.

That choice is where the ticket's *Watch out* bites a second time, one layer below `designFrom`. A passed design action is recorded as `Drafted{design:{document: outcome.document ?? ''}}` (`step-outcome.ts:257-263`), and two readers take the last or every `Drafted`:

- `designOf` (`packages/domain/src/action.ts:455-462`): *"The design of the step's last `Drafted` — a `file:` after an agent wins"*. With `acceptance:` written after `agent:`, it would answer `''`. Today its only caller is `domain/unit/action.test.ts:448`, but this is exactly the trap the ticket names.
- `stepValues` / `valueOfStep` (`packages/conductor/src/step-value.ts:7-34`) would list the acceptance action as a `document` with value `''` for prompt refs (#928).

Make both skip `plugin === 'acceptance'`. `step-outcome.ts:85` sets `plugin: action.kind`, so the field is already on every recorded action. Add a domain unit test for `designOf` with an agent action followed by an acceptance action, checking that the agent's document wins.

`headOf` (`domain/action.ts:441-453`) already takes a `Drafted`'s `head`. Return the commit's sha as `ActionResult.head` and the step's head becomes the script commit, which is the right answer. Never set `document` or `locator` on the `ActionResult`, so `designFrom` (`run-attempt.ts:3576-3588`) still finds the drafter's result.

### The agent answers text, and the action writes the file

The agent does not write in the worktree. Its reply is the script, and the action parses it and commits it. The prompt says *do not change the worktree*, as `designText` does (`agent-action.ts:1509-1513`). This keeps the tree clean apart from the one path being kept, and the parse happens before anything is on disk.

Read the reply with `parseDraft` (`agent-action.ts:1642`), not a new parser:

| `parseDraft` result | What the action does |
|---|---|
| `document` | This is the candidate script. If the whole answer is one fenced block, unwrap it first; a model often fences, and unwrapping saves a paid redo. |
| `question` | `did-not-finish` with `because: NEEDS_INPUT` and `questions`, exactly as the drafter does. |
| `unreadable` | Same handling as a parse refusal below. |

Then run `parseScript` (`packages/verify/src/script.ts:124`). `@lingtai/actions` already depends on `@lingtai/verify` (`packages/actions/package.json:20`), and `verify-action.ts:26` imports it.

- **The script does not parse.** Run the agent once more from inside the action. Use a new prompt that quotes the refusals, and a distinct session id (`rerunId(`${context.runId}:design:${name}:again`, context)`). `makeDraftAction`'s comment at `:1727-1730` explains why the session id must not be reused.
- **It still does not parse.** Return `failed` with `unreadable: true` and the refusals as evidence. `designResultOf` turns that into `AnswerUnreadable` (`step-outcome.ts:291`), which is the drafter's "does not finish". `design` is not in `REFUSING_STEPS`, so this buys no round (`agent-action.ts:1713-1716`).
- **An empty answer** is a parse refusal like any other. Writing no script is #1658's `brief` case, which is out of scope here.

Record both prompts through `context.prompted`, labelled `acceptance@<len>`, as the drafter does at `:1748-1751`.

**Spend.** One `ActionResult.spent` covers both runs, so the pipeline still appends one `RunSpent` (`action.ts:1286-1289`):
- sum `turns` and `durationMs`;
- concatenate `usage`;
- `costUsd` is `null` if either run reported `null`. A number that leaves out a run would understate the spend, and `spentOf` already refuses to default a cost (`agent-action.ts:90-93`).

**What the prompt gives the agent** (0132 §7, *"the ticket's body, the example (§1), the seed functions' names and the application's routes"*):
- the body, via `designPromptParts`' `TicketBody` ref so the recorded prompt points at it;
- the text of `verifyOf(recipe).example`, read from the worktree. If it is absent, say so in the prompt rather than failing;
- the `seed` path of each `verify.environments` entry.

No code extracts function names or routes. The prompt tells the agent to read the seed entry's exported names and the application's routes from the repository. That is the base, not an implementation, because `design` runs before `implement`. The prompt also says it must not start the app or a browser.

### Only the action's own commits are rewritten

Before dispatching, ask git who last wrote the path: `git log -1 --format=%s -- <path>`.

| What git says | What the action does |
|---|---|
| Nothing (the path has no history) | Run the agent. |
| Subject is exactly `test(acceptance): the script for #<n>` | Our own script from an earlier run, or `design` redone. Run the agent, rewrite the script, and commit only if it changed. |
| Any other subject | A person's script. Kept unchanged, no agent runs, and the action passes with evidence *a script was already written*. A person's script is not parsed; `verify` at `build` reports on it. |
| The read failed | `did-not-finish`, which becomes `NotDone` and then `setupRefused`. Never treat a failed read as "absent": that would overwrite a person's specification. |

I chose the subject over "is it present at the base sha" because a person's edit on top of our commit then counts as theirs, and that is the rule the ticket states.

### The commit goes through a port with a fake-able git

`keep` (`conduct.ts:4637-4680`) hard-codes the subject `docs(design): the shape for #${options.issue}` (`:4670`), and its only test path is real git, which is the integration half. Lift it into its own module, the way `kept-run-port.ts` was lifted, for the reason its header gives: *"a closure inside a two-thousand-line function is a place no test can reach"*.

- Create `packages/conductor/src/keep-port.ts`, taking `GitHere` (`kept-run-port.ts:38`) and a `message` parameter.
- `file:` keeps its old subject.
- `acceptance:` passes `test(acceptance): the script for #<n>` and also gets the `whoWrote(path)` probe above.
- Wire it at `conduct.ts:4896` as a new deps row, `acceptance: { keep, whoWrote, issue, example, seeds, scripts }`.
- Branch on it in `actionPortsFromRecipe` beside `'verify' in action` (`from-recipe.ts:549`), using `dispatchDeps(deps, { agent: action.acceptance, … })` (`:331`) so the action bills under its own runtime.

### Resolve-time rules

- `acceptancePlugin = definePlugin('acceptance', { replay: 'safe', fields: { acceptance: <runtime> }, at: { design: notBuiltYet } })`. Add it to `PLUGINS` and `StepAction` (`recipe.ts:1567-1616`).
- No `verify:` block: refuse in the superRefine beside `'verify' in action` (`recipe.ts:3615`), using `acceptanceOn` (`settings.ts:200`). The sentence names the `verify:` block.
- Add `'acceptance'` to the `named` list at `recipe.ts:3594-3597`, so an implement-only runtime is refused there as it is for `agent:`.
- Add a constant `ONLY_DESIGN_WRITES_THE_SCRIPT` returned from `whyThatPair` beside the `verify` line (`recipe.ts:2163`). Edit the `design` sentence at `:2214-2223`: it says *"the two plugins it carries"*, and that becomes three.
- `runtimesOf` (`runtimes-of.ts:17-20`): add `else if ('acceptance' in action) seen.add(action.acceptance)`. Without it, the account-limit check misses this runtime.

### Edges the ticket leaves to the design

- **Order in the step is free.** The pipeline stops at the first action that does not pass. So if the drafter asks, acceptance is `NotReached`, and if acceptance asks first, the drafter is never run. Both endings are `asked`.
- **`design` redone whole** re-runs and re-pays the drafter too. That is 0108 §12's whole-step redo and nothing this plugin changes.
- **The parse redo inside the action re-runs only this action.**
- **A `file:` at `design`** makes its own commit. Each commit uses `--only` on its own path, so the two stay apart.

### What can be checked before the merge

These are unit-level and are the *Done when*:

1. A fake `GitHere` records argv for the port: `add -f -- <path>`, then `diff --cached --quiet`, then `commit -m "test(acceptance): the script for #<n>" --only -- <path>`. When the diff is quiet there is no `commit`. When the history check shows a person's subject there is no runtime call and no git write.
2. Run the pipeline with `[agent, acceptance]` at `design` and a fake runtime. `designFrom` returns the agent's document, and `designOf` on the recorded `StepOutcome` does the same.
3. With a fake runtime that answers unparsable text twice: two `runtime.run` calls, one `spent`, and `AnswerUnreadable`.

That the real commit touches only that path is a claim about real git, so only `pnpm test:integration` checks it. Nothing runs that before the merge, and the argv in test 1 stands in for it.
