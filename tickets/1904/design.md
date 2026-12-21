# #1904: the shape

## What this change is

One file changes: `doc/plugins/acceptance.md`, rewritten section by section against `doc/plugins/_template.md`. No code changes. No seed changes either, so this note has no frontmatter.

The limit that matters is the line count, not the word count. `packages/recipe/unit/plugin-pages.test.ts:149-161` reads the budget from the template's *"no page over 120 lines"* and fails any page that goes over it. The same file checks two more things:
- the template's `##` sections appear in order (`:135`);
- a `| **Does** |` row comes before the first `##` (`:163`).

Today's page is already 119 lines. Every fact this ticket adds has to come out of lines that are cut, so start from an empty file, not from the old page. The cutting rule is the template's *"say it once"*.

Cite `file.ts:line` and do not cite ADRs. The template says *"No ADR numbers, no ticket numbers, no history"*, and today's page breaks that rule (`0132 §7`, `0132 §8`). Dropping the ADR citations also keeps the page clear of the check at `:195`, *"names the superseding decision in the same block, wherever it cites one"*. The page contradicts no ADR; it only stops citing them.

## Two claims in today's page that the ticket's table misses

Both are false, and both must go.

1. **"A small model checks the cases … as a best effort … a check that times out, errors or answers unreadably does not block … `check skipped: <why>`" (today `:33-38`), and the round bullet's "does not carry `check skipped`" (`:47-49`).**
   - The check now also does the translation. A failure no longer skips it: `acceptance-action.ts:927-930` says *"Any other failure is `ok: false` and no longer a skip: cases committed with no translation would fail every step at `build`, a fix round that cannot fix anything."*
   - The caller ends the step with `if (!c.ok) return notFinished(c.why, spent)` (`:1632`, and `:1421` in a round).
   - Write: one small-model call (`verify.checkModel`) translates every sentence and refuses any that cannot become steps the runner can do; a sentence that can be split is split, never refused for its "and". If that call cannot run, the step does not finish.
2. **"each line a step that begins `do:` …" and the `do:` refusal list.** Take what a `do:` may do from `RULES` in `packages/verify/src/translation.ts`: one action on one element per step (`actionList()`), with uploads refused (`UPLOAD_REFUSAL`). Do not retype the list from the ADR; quote the code's list.

## "Unparsable twice" is still true, and it now covers more cases

`acceptance-action.ts:1698-1724`: a second answer that does not parse, or that the check refuses again, is `verdict: 'failed', unreadable: true`, and nothing is committed. The test at `packages/actions/unit/pipeline-implement-beside.test.ts:128` is titled *"a cases agent that did not finish stops the step for a person, as the environment, and buys no round"*, and it asserts exactly that. Keep the sentence. Make it name all three causes in one line:
- cases that do not parse, twice;
- steps the runner cannot do, twice;
- a check call that could not run.

If a reader asks what happened on a real run, the answer is in the log: the `implement` step's `StepEnded`, which ends did-not-finish with the cases action's evidence, *"the acceptance agent twice wrote cases …"*.

## Where each new fact goes

**TL;DR table**
- **Does**: writes `<ticket folder>/cases.md` and its translation `cases.steps.json`, and commits them alone once the implementer has passed.
- **Refuses**: any step but `implement`, and `verify.cases`, which is refused by name (`resolve.ts:622-626`).
- **Watch out**: the check that translates is not optional; if it cannot run, the step does not finish.

**What it does.** One or two sentences each:
- **The file.** Plain sentences under `## ` headings. Only `given: <seed> —— <sentence>` keeps its word.
  - The path is the folder the `ticket:` action names at `design` (`resolve.ts:623`).
  - Example-title stripping is `withoutExampleTitle` (`:1606`).
- **The translation.** `cases.steps.json` sits beside the cases (`translation.ts:15-21`), one entry per sentence, keyed by the sentence's hash.
  - A sentence that says several things gets several steps (`translation.ts:23-28`).
  - The PR body shows each sentence beside its steps (`pr-description.ts:29-33`). That is where a person catches a mistranslation.
  - The implementer may not touch either file (commit `7de1bb635`: *"the cases and their translation stay untouchable"*).
- **Coverage.** This runs only when the ticket body has a `## Use cases` section. It goes by `useCasesOf(issue.body)`, not by the `brief` label (`:1035`). Describe exactly what `:1639-1675` and `:1483-1484` do:
  - After the form check passes, a second small-model call lists the use-case claims that no step checks.
  - Those claims go back to the agent once.
  - The second answer is committed once it passes the form check, whatever its coverage; the first is not kept (`:1734-1747`).
  - The coverage check never fails the cases.
  - The evidence says `use case "<title>": "<claim>" has no step`, or `the coverage check could not run: <why>` (`coverageNote`, `:548-552`).
- **The case's own rows.** This is the rule the agent writes by (`CASE_WRITING_RULES`, `translation.ts:479-491`):
  - find the case's rows by a value its `given:` lines chose, and compare them with each other;
  - never count the whole list, and never pick a row by its position in the list, unless the ticket asks for that.

  The application may already hold demo data. That is the failure this rule prevents, and the LocalLibrary's first red was exactly that (`acceptance-zh.md:492`). One sentence is enough. Do not paste the rules: the skill text is out of scope.
- **The design's `seeds:` list.** One sentence: a seed that the ticket's design note names in its frontmatter `seeds:` is one the implementer may change; any other seed stays refused (`packages/conductor/src/designed-seeds.ts:7-11`, `:27-37`). The list is read from the design as committed, not from the worktree. This tells a person why a `given:` seed can change in the same PR.
- **After a red.** The cases agent is given the cases with numbered lines, their translations, what `verify:` printed and the fixer's objection (`casesReviewText`, `acceptance-action.ts:578-640`). It answers one of:
  - `stand`;
  - `change`, as edits by line number, each with a `quote` copied word for word from the ticket — one quote that is not in the ticket refuses every edit;
  - `retranslate`.

  An edit may not drop the only step for a claim; it replaces it, using the case's own rows or a `look:` (`:608-611`). Only lines whose translation is missing are sent to the check again (`untranslatedOf`, `:1417`). The change is committed as `test(acceptance): the cases for #<n>, round <k>` (`case-review.ts:60-61`).
- **Kept as they are, shortened:**
  - a person's cases (`whoWrote` → `a-person`, `:1756`);
  - the question / `missing-seed` / `no-cases` answers;
  - one `RunSpent`;
  - `do: open … at <W>×<H>`.
  - The *"Cases at `verify.cases` always win"* clause becomes *"cases at the ticket folder always win"*.

**Where it may be declared.** `implement` only. Quote `ONLY_IMPLEMENT_WRITES_THE_SCRIPT` (`recipe.ts:1833-1836`), because that is the sentence the refusal prints.

**Examples.**
1. The LocalLibrary's `implement:` block, from `acceptance-zh.md:461-466`.
2. Its `cases.md` lines 3-8 as the ticket gives them, in a `markdown` fence, with one line under it naming the source and its use case.
   - The ticket points at `acceptance-zh.md:475` for the use case. It is actually at `:506-507` in this worktree; cite that.
   - The case's `first line of the copy list` checks a row by its position. That is allowed only because the use case says *"first"*. Add half a sentence saying so, or a reader will think the rows rule above contradicts the example.

**What it refuses.** Keep the refusal for the wrong step, quoted from the code. Add the `verify.cases` refusal, copied from what `retiredVerifyCases` prints (`resolve.ts:626` onward). Read the exact string there; do not paraphrase it.

## Checks

`pnpm lint` scans `doc/`. `pnpm test` covers the page through `plugin-pages.test.ts`: the line budget, section order, the TL;DR row and the index link. Both run inside a pass. Nothing about this change needs `pnpm test:integration`.
