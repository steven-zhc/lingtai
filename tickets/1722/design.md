## Design: #1722 — the ticket folder replaces `file:` and `verify.cases`

### The one rule, in one place

Put a single function in `packages/recipe` that reads the ticket folder out of a recipe's `steps.design` list. It takes a raw object, not a typed `Recipe`, because one caller is a recorded `StepsResolved.recipe` (an untyped record, `packages/domain/src/events.ts:1291`). Two functions sit next to it: one returns `${folder}/design.md` and the other returns `${folder}/cases.md`. Every reader goes through these. It gets the default `tickets/{{issue}}` in each of these cases:
- the design list has no `ticket` key;
- the value is `null` (`ticket:` with nothing after it);
- the value is `{}`;
- the recorded list still says `file:`.

Strip any trailing `/` before joining, so that `tickets/{{issue}}/` gives the same path.

The recorded body does hold the design list. `forHash` drops `design` only when it is empty (`resolve.ts:161`, `:189-191`), and `canonicalRecipe` is `forHash` serialised (`resolve.ts:212`). So `recorded.steps.design` carries the `ticket:` entry the attempt began under.

### The conductor: change the source, delete the guessing

`attemptVerifyOf` (`conduct.ts:2528-2547`) keeps its outline. It reads the earliest `StepsResolved` on the attempt's own stream, falls back to the live recipe when there isn't one (`:2534`, `recorded === undefined ? recipe.verify : recorded.verify`), and returns `null` when there is no block and `'unreadable'` when the stream or block can't be read. Only `cases` changes: it becomes the cases-path function applied to `recorded.steps.design`, or to the live recipe's design list on the same fallback.

Delete the rest of the cases logic, and don't keep any of it next to the new rule:
- `ranUnder`, `fallback`, the `casesPathOfRecorded` call and the "outranks" line (`:2536-2543`);
- the whole of `casesPathAcceptanceRanUnder` (`:2549-2569`), which is the `ls-tree HEAD` probe;
- its call at `:5427`;
- the `casesPath` parameter and spread in `stepsResolved` (`steps-resolved.ts:11`, `:17`);
- in `verify-block.ts`: `casesPathOfRecorded` (`:211`), `RETIRED_DEFAULT_CASES_PATH` (`:202`) and `DEFAULT_CASES` (`:19`).

Leave `StepsResolved.casesPath` in the event schema (`events.ts:1297`), because events already in the log carry it. Reword its comment to say it is no longer written or read.

Keep `null` meaning "no `verify:` block, so no check". The implement check (`:2577`, `if (verify === null) return { _tag: 'Untouched' }`) and the review exclusion (`:2598`) gate on the block exactly as they do today. The folder only decides the path; it does not switch acceptance on (`acceptanceOn` stays `recipe.verify !== undefined`, `settings.ts:200-202`).

### The trap: a recorded block that still says `cases`

`RecordedVerifyBlock` is a `strictObject` (`verify-block.ts:164-170`, `:198`). If you delete `cases` from `blockOf`, any recorded block that has `cases:` (or `scripts:`) stops parsing. `attemptVerifyOf` then returns `'unreadable'` (`conduct.ts:2544-2546`). The implement check would fail closed as `Unreadable` (`:2579`), the review would read the whole diff (`:2598`), and the `verify:` action would answer an environment failure (`verify-action.ts:221-224`). That is the opposite of the ticket's "gets `tickets/<n>/cases.md`, the same as a fresh one".

So drop the `cases` and `scripts` keys from the raw recorded block before it is parsed, without looking at their values. Do it in the function that already strips the retired `seed` for the same reason (`withoutRecordedSeed`, `verify-block.ts:226`, *"the strict schema would refuse it and turn the attempt unreadable mid-flight"*). Rename that function to describe what it now does.

The unit test for "predates `ticket:`" should record a `StepsResolved` whose `recipe.verify` is `{ cases: 'e2e/cases/{{issue}}.md' }`, with a `file:` entry at design and a `casesPath` on the event. It asserts that:
- the implement check guards `tickets/7/cases.md`;
- the review pathspec is `diffPathspec('tickets/7/cases.md')`;
- no `ls-tree` call reaches the fake git.

### The readers

- **Acceptance** (`conduct.ts:4996`, `acceptance-action.ts:336`) reads `verifyOf(recipe).cases` from the live recipe today. Give it the attempt's path the way the `verify:` action gets it (`attemptCases`, `conduct.ts:4899-4902`): an Effect over `attemptVerifyOf`, where `'unreadable'` means the cases are not written. A redone `design` in a continuation then writes to the attempt's folder, not to today's recipe's folder. On a first pass nothing is recorded yet (`StepsResolved` is appended after `design`, see the comment at `:5424-5426`), so it reads the live recipe, which is the same answer.
- **`verify:` action**: drop `deps.cases` (`verify-action.ts:146`) and make `attemptCases` required. Its `null` sentence (`:223`) should stop naming `verify.cases`.
- **`verifyOf`**: remove `cases` from its return value (`settings.ts:216`). The compiler then lists every remaining reader, including `apps/cli/src/verify.ts:170`, `verify-init.ts:650` and `seed-branch-live.ts:118`. Change any that read `.cases` to use the folder from the recipe they hold.

### The `ticket` action keeps its own field, like `file:`

The `ticket` action writes `design.md` from its own field in the live recipe, the way `file:` does (`from-recipe.ts:503-507` → `makeFileAction`). Reuse `makeFileAction` with the path `${folder}/design.md`, under a kind of `'ticket'`. Nothing derives the design note's path afterwards. `file-brief` follows the locator (`recipe.ts:661-666`: *"what this reads is decided by the locator the `design` step produced"*). So if an operator edits the recipe mid-attempt, the attempt's design note and its cases could end up in two folders. That is accepted: 0132 §7's *"a recipe edited mid-attempt does not move them"* is about the cases, and the operator restarts with no attempt in flight.

The kind `'file'` is hard-coded in places that must become `'ticket'`, or the plugin will build but behave differently:
- the design batch, `action.ts:1585`, `:1590`, `:1637`. If this is missed, `ticket:` breaks the parallel design/acceptance run from #1702 and stops being handed its predecessors' answers;
- the kind union, `action.ts:784`;
- the step-legality and first-position rules, `recipe.ts:2198`, `:2478`;
- the deps row, `conduct.ts:4987`.

Keep the first-position refusal from `recipe.ts:2478`: a `ticket:` written first has nothing to keep. A recipe that only wants a folder leaves `ticket:` out and gets the default.

### Resolving

- **Field:** accepts a string, `null` or `{}`. The string runs the same `superRefine` as `file:` (`recipe.ts:603-631`): `whyThePathEscapes`, then refuse any `{{…}}` other than `{{issue}}`. Also refuse a folder that has no `{{issue}}` in it. That carries over `verify.cases`'s rule (`verify-block.ts:187-193`, *"every ticket would share one cases file"*), which now guards the folder. Write a test that `ticket:` with no value resolves; check whether `definePlugin` tells kinds apart by key presence or by a defined value.
- **Two `ticket:` at `design`:** refused inside the step's action loop, next to `recipe.ts:2478`.
- **Retired keys:** add `retiredFileAction` and extend `retiredVerifyCases` (`resolve.ts:622-627`, which today refuses only `scripts`) to refuse `cases` as well, pointing at `ticket:` and its default. Wire them into both lists, `resolve.ts:293-299` and `declared.ts:97-103`. Refusing before the parse is the existing pattern for refusing a key by name (`resolve.ts:352`). Without it the user gets a generic unknown-key error.

### Costs this ticket has to pay that the ticket doesn't mention

- **`init` and `add` write no `file:`.** `presets.ts:64` is `design: []`, and nothing under `apps/cli/src` or `packages/recipe/src` emits `file:`. Nothing there needs to change.
- **One doc file has to change anyway.** `packages/recipe/unit/declared.test.ts:69` resolves `doc/examples/lingtai-recipe.yml`, which says `file: doc/design/{{issue}}.md` at `:82`. Change that line to `ticket: tickets/{{issue}}`, or `pnpm test` goes red. The rest of the public docs remain out of scope.
- **Tests that pin the old paths** move to `tickets/N/…`:
  - `verify-block.test.ts:264-291` (delete the `casesPathOfRecorded` block) and `:74-81`;
  - `plugin.test.ts:1206`, `:1284`;
  - `file-action.test.ts:334`, `:362-369`;
  - `acceptance-action.test.ts:91`, `:167`;
  - `verify-action-declined.test.ts:16`, `:70-78`;
  - `step-matrix.test.ts:226-236`;
  - the `WITH_BLOCK` helpers in `conduct-the-acceptance-cases-are-not-the-implementers.test.ts:26` and `conduct-the-review-leaves-out-the-cases.test.ts:11`, which become `verify: {}`;
  - `a-cases-file-at-build-is-a-verdict.test.ts:115`.

  Tests that only pass a `casesPath` string through (`pr-summary`, `flaky-port`, `implement-outcome-cases`) are not about the default and can stay as they are.
- **CLI help examples** at `apps/cli/src/commands.ts:865-866` name `tickets/1547/cases.md` as an argument. The `Done when` grep doesn't catch them; change them to `tickets/1547/cases.md` anyway.

### ADR 0132

Edit §1 (`:31-38`, *"`verify.cases` is that path … defaults to `e2e/cases/{{issue}}.md`"*) and §7 (`:123`, *"commits it alone at `verify.cases`"*) in place, so they say the cases live at `<ticket folder>/cases.md`. The ADR's status is *proposed* (`:3`), and CLAUDE.md says *"a decision that changes is an edit to its topic's ADR, not a new file beside it"*. It does not need a superseding file.

### What verifies it

Everything above is covered by unit tests on fakes: the memory store, fake git, and resolve over a string. Nothing here depends on `pnpm test:integration`. The only behaviour not checked before the merge is a real redone `design` in a continuation. After a restart, the log would show it: the acceptance `StepEnded` action's `evidence` path should be the recorded folder's, not the live recipe's.
