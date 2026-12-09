# #1700: the shape of the change

## Where the ticket's citations differ from this worktree

The ticket's evidence describes a tree that this worktree does not have. Work from the code below, not from the ticket's line numbers.

- **No seed list is in the prompt today.** `acceptanceText(issue, example, path, brief)` takes no `seeds` argument (`packages/actions/src/acceptance-action.ts:93`). It always says *"The recipe declares no seed. Use no `given:` lines."* (`:117`). Nothing reads `SEED.md` paths anywhere in the prompt.
- **`conduct.ts` hands the action no seeds at all.** Its `acceptance:` deps are `keep`, `whoWrote`, `brief`, `cases` and `example` (`packages/conductor/src/conduct.ts:4972-4980`). The `Object.entries(verifyOf(recipe).environments)…` line the ticket quotes is not there. So the Done-when line *"hands the action the seed list instead of environments' `seed` paths"* means **adding** a seeds dep. Nothing needs replacing.
- **The retry, the decline and the question are at different lines.** The retry is `acceptance-action.ts:320-356`. The twice-unparseable stop is `:342-353`. The decline is `:146-160` and `:303-317`. The question is `:162-182`, and `draftAnswer` turns it into `NEEDS_INPUT` at `agent-action.ts:1846-1878`. `step-outcome.ts:273-283` maps that to `_tag: 'Asked'`.
- **This worktree's ADR 0132 is older than the text the ticket quotes.** `doc/decisions/0132-a-ticket-is-accepted-by-a-script-written-from-it.md:78` still says *"the seed functions' names and the application's routes"*, and `:40` still says `given: <name> <json>`. The §7/§12 text the ticket quotes was written on other branches (`948a45072`, *"0132: a seed says how it is checked with taken-if: or taken-when:"*). Leave the ADR alone: the documentation ticket owns it (see the ticket's *Docs* edge). If a reviewer cites the stale §7 against this change, the answer is that ticket. Do not edit the ADR here.
- **The commands the stop names do not exist here.** `lingtai verify seed new` and `… merge` are not in `apps/cli/src/verify*.ts`. The ticket fixes the stop's wording, so write it as given and do not test the commands.

## The seeds are read inside the action

#1697's reader is `readSeeds(root)` in `packages/verify/src/seeds.ts`. It needs a `SeedFiles` service (`list`, `read`). The header explains why: *"`readSeeds` lists the directory behind the `SeedFiles` port, so its tests need no filesystem (0060 §1). A refused seed is reported with its reason and left out of `seeds`; the list is never taken as empty because one read failed."*

`@lingtai/actions` already depends on `@lingtai/verify` (`packages/actions/package.json:20`). `@lingtai/conductor` does not (`packages/conductor/package.json:59-79`). So:

- **The action calls `readSeeds` itself.** Add two deps to both `AcceptancePortDeps` and `AcceptanceActionDeps`:
  - `seeds: string`, the recipe's `verifyOf(recipe).seeds` (`packages/recipe/src/settings.ts:218`, default `e2e/seeds`).
  - `seedFiles: SeedFiles`'s shape.

  The action runs `readSeeds(deps.seeds).pipe(Effect.provideService(SeedFiles, deps.seedFiles))`. In unit tests this is a fake `SeedFiles` with no filesystem. That is how the claims *"refused seeds are not listed"* and *"a read that fails is not no seeds"* get tested at unit level.
- **The conductor gets its own worktree-relative `SeedFiles`.** Write `seedFilesIn(worktree)` beside `readExampleIn` in `packages/conductor/src/verify-script.ts`, which already does `node:fs` reads of the worktree.
  - It joins `worktree` for the IO.
  - It returns subdirectories as `join(dir, name)` in the same relative form it was asked with, so `Seed.dir` comes back repo-relative (e.g. `e2e/seeds/one-project`). That is the path the prompt prints, and the action needs no `node:path`.
  - `ENOENT` → `null`; any other error → `SeedFilesError`. This matches `diskSeedFiles` (`apps/cli/src/seed-shell.ts:98-115`).
  - Do not import that one: it lives in `apps/cli` and returns absolute paths.
- **`SeedFilesError` and the `Seed` type reach the conductor through `@lingtai/actions`.** Re-export them from its index, so the conductor needs no new workspace dependency and no lockfile change.
- **It is an Effect throughout** (CLAUDE.md, 0101 §6). It must not add an `async` function to `effect-ratchet.baseline.json`'s count.

**When the read happens:** after `whoWrote` answers `nobody`/`ours` (`acceptance-action.ts:226-235`), and before the agent is paid for. A person's script still runs no agent and reads no seeds.

**A failed read** is `verdict: 'did-not-finish'` with evidence along the lines of *"the seeds under \`e2e/seeds\` could not be read (…), so no agent ran"*. This is the same shape as the unreadable-history branch at `:227-233`, and it maps to `NotDone` (`step-outcome.ts:286`). Read the list once and use it for the first prompt, the retry prompt and both checks of `given:`.

## The prompt

Replace `:117` in `acceptanceText` with a section built from `seeds: readonly Seed[]`:

- **Each seed:** its name, its `description`, each `params` entry as `name — what it is`, and `` `${dir}/SEED.md` ``.
- **The line format:** `given: <seed> <sentence>`, where the sentence says what this case needs from that seed. Also say: *"you may read a seed's `SEED.md` to write the sentence; you do not have to."*
- **A case that needs no prior state has no `given:`.**
- **No seeds:** say so, and say that a case that needs prior state is a `missing-seed`.
- **Leave out:** the body, `taken`, and the refused seeds.

Add a `MISSING_SEED_NOTE` beside `DECLINE_NOTE` (`:146-154`). It is offered on **both** modes, because the action decides what it becomes. It describes a whole-answer ```` ```missing-seed ```` fence whose body describes the missing state. Leave the route line (`:119`) and the question note as they are.

`acceptanceText` is not exported today, and `partsOf` splices the body. The unit test for the first Done-when item can go one of two ways:

- export `acceptanceText`; or
- assert on the prompt a fake runtime receives, the way `acceptance-action.test.ts:212` (*"the prompt documents the question fence…"*) already does.

Prefer the second: it needs no new export.

## Checking `given:` without touching `parseScript`

`parseScript` (`packages/verify/src/script.ts:127`) is the format's parser, and the verify lane calls it too. Keep it ignorant of the list. In `acceptance-action.ts`, wrap it as `parseAgainst(script, names): ParseResult`:

- run `parseScript`;
- if that passes, walk `useCases[].steps` for `kind: 'given'` whose `seed` is not in `names`;
- each such step becomes a `Refusal`:
  - `line`: the step's line
  - `text`: `given: <seed> <sentence>`
  - `reason`: *`no seed is named "<seed>"; the seeds are: a, b, c`* (or *`there are no seeds`*)
- any refusal makes the result `{ ok: false, refusals }`.

Put this in place of both `parseScript(script)` calls (`:323`, `:345`). Then the existing retry quotes the refusal with the list, through `refusalsText` (`:163-170`), and the second failure is the existing `unreadable: true` stop (`:346-353`). The retry and the stop need no new branches.

## `missing-seed`: what it becomes, and where it is read

**Detecting it:**

- Add `missingSeedOfAnswer(document)`. It works like `declinedReasonOfAnswer` (`:157-160`): a whole-answer fence, its body trimmed, and a body that contains another fence is not one.
- Read it where `declinedFrom` is read, on **both** answers (`:315` and `:340`). It must come before `scriptTextOf`/`parseScript`, for the reason given at `:303`. `scriptTextOf`'s `[A-Za-z]*` would not strip a `missing-seed` fence anyway (the hyphen), but order it first regardless.
- `draftAnswer` reads it as a plain document (`parseDraft` opens only on ```` ```question ````, `agent-action.ts:1666`). So `one.answer.verdict` is `passed` and the action's code after `:300` sees it.

**What it becomes:**

- **On `spec`:** `{ verdict: 'did-not-finish', because: NEEDS_INPUT, evidence: boundedEvidence(text), findings: [], spent }`. `text` is the ticket's sentence verbatim, with the description and `#${issue.ref}` filled in. `"…"` and `<name>` stay as literal placeholders, so a test can assert the whole string.
  - **No `questions` field.** This is the decision the ticket does not spell out. `Asked.questions` is optional (`packages/domain/src/action.ts:248-253`), and `step-outcome.ts:282` spreads it only when present. The board then has no answers to draw as choices, which is right, since answering does not help (the ticket's *Watch out*).
  - The text still lands as `Asked.question`, so a person who answers anyway gets the redo the ticket describes.
- **On `brief`:** `declinedResult(description, spent)` (`:309-315`). This is the same `declined: { reason }` that `step-outcome.ts:269` carries and `declinedReasonIn` reads from the last `design` `StepEnded` (`packages/domain/src/events.ts:1544-1553`). The `why: 'no-script'` word (`action.ts:39`) comes from that path unchanged; this change does not touch it.
- **An empty body:** a refusal on the first answer, like `noDecline` (`:162`): *"a `missing-seed` answer needs the state it is missing"*. Sent back once.
- **Mixed with cases:** the whole-answer regex will not match, so the text falls through to `parseScript`. **`parseScript` silently skips any line that is not a heading or a step word** (`script.ts:148-150`, `if (!w) return`), so a cases body with a ```` ```missing-seed ```` block under it would parse and be committed. `parseAgainst` must therefore also refuse any line that opens a ```` ```missing-seed ```` fence, with the reason *"a `missing-seed` answer is the whole reply: write the cases or the fence, not both"*. This is the ticket's *both in one answer* edge, and without this check nothing enforces it.

The question path (`:300`) and the twice-unparseable stop keep their order. `spent` is summed as today (`sumSpent`).

## What settles it after the merge

**Requeue gets a worktree with the new seed.** This is ticket text, not code here. The log settles it: the requeued attempt's worktree cut, and its base commit, must contain the merged seed. Then the second attempt's `design` `StepEnded` should carry a result other than `Asked`.

**A person answering instead of requeueing stops again.** The settling event is a second `design` `StepEnded` with `outcome.result._tag === 'Asked'` and the same `question` text, after the redo.

**Unit tests that stand in** (all in `packages/actions/unit/acceptance-action.test.ts`, with a fake `SeedFiles`):

- the prompt lists the seeds' frontmatter and paths, and leaves a refused one out;
- *no seeds* is said in words;
- a `list` that fails gives `did-not-finish`, with no runtime call;
- an unknown seed is sent back once, naming the seed and the list, and stopped the second time;
- `missing-seed` on `spec` gives `NEEDS_INPUT`, the exact text, and no `questions`;
- `missing-seed` on `brief` gives `declined.reason`;
- an empty `missing-seed` is sent back;
- cases plus a `missing-seed` fence are sent back.

**The conductor's adapter needs no unit test.** `seedFilesIn` is filesystem IO, so it is integration by 0060 §1, and `pnpm typecheck` covers the wiring in `conduct.ts`. The only end-to-end check is the integration half, after the merge.

The existing `build()` helper (`acceptance-action.test.ts:61-80`) gains `seeds` and `seedFiles`. With an empty fake (`list` → `null`), every current test keeps passing, because a script with no `given:` checks nothing new.
