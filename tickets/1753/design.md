# #1753: shape of the change

## Read ADR 0132 from `main`, not from this worktree

PR #1750 is not in this worktree. `git merge-base --is-ancestor 071542a25 HEAD` fails, and the worktree's copy of `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md` still has the old title ("…written from it at `design`…"). The version to write from is:

    git show main:doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md

Use §2's table for the `do: open /path at <W>×<H>` row, and §7 for "two agents start together", the small-model check and "Red: both agents run again". Do not merge or copy the ADR into this branch, because ADRs are out of scope.

The code here already does what the main ADR says, so the documents can cite it:
- `packages/recipe/src/recipe.ts:1585`: `at: { implement: … }` for `acceptancePlugin`.
- `recipe.ts:1823-1829`: "moved from `design` to `implement:`, where it is declared beside the `agent:` and both start together".
- `packages/actions/src/acceptance-action.ts:105`: `checkModel`, "the small model that checks the cases name only steps the runner can do (#1713)".
- `packages/verify/src/window.ts:1`: `DEFAULT_VIEWPORT = { width: 1280, height: 720 }`, "`do: open /path at <W>` keeps this height".

Where a document cites `file:line` for the old behaviour (for example `acceptance-action.ts:512-515` in `doc/plugins/acceptance.md:38`), cite the current line again. Do not leave the old citation in place.

## The drawing: the ticket names the wrong script

`scripts/the-pass.py` does not exist. Commit `e409ca810` renamed it to `scripts/the-attempt.py`, and `doc/the-pass.html` is now a 175-byte redirect to `the-attempt.html`. Leave the redirect alone.

The text to change is in two places:
- `scripts/the-attempt.py:323`: `("design", "a document, or none; the acceptance cases beside it", …)`
- `scripts/the-attempt.py:505`: `"一份文档，或者没有；验收用例与它并行写成"`

Move the cases half of each label to the `implement` row (`:324` and its zh twin). Keep each label about as long as the ones next to it, because the SVG geometry is fixed. Then run `python3 scripts/the-attempt.py`, which writes both `doc/the-attempt.html` and `doc/the-attempt.zh.html`, and commit the script and both HTML files together. Read "`the-pass.html` regenerated" in Done when as this.

## What to rewrite

These are the hits from the ticket's `rg`, sorted.

**Rewrite these.** They state the current flow:
- `doc/plugins/acceptance.md`: the Needs row, the "runs beside the other agents at `design`" bullet (`:36-39`), the "`design` redone" spend line (`:35`) and the recipe examples (`:64`, `:72`), which must now show it under `implement:`.
- `doc/plugins/verify.md:11`, `:16` (the `Disputed` sentence: it now goes to the cases agent, not to a person), `:40` and `:118`.
- `doc/plugins/ticket.md:5` and `:27`, and `doc/plugins/index.md:30`, wherever they say `design` writes the cases.
- `doc/reference.md:1377` (the `acceptance:` row), `:430` ("`design`; `implement` may not change it" is now "written at `implement` by the cases agent") and `:436`. Add `at <W>×<H>` to `:436` and say what `at <W>` alone means.
- `doc/README.md:118`, the 0132 index row. It is an index line, not an ADR, and it still says "at `design`" on `main` too.
- `CLAUDE.md:146`, "writes those into the script file at `design` (0132 §1, §7)". `rg` does not search the root, but every ticket writer reads this line.
- `doc/design/zh/acceptance-guide.md:48`, `:297`, `:358-371`, and its step table if it has one, for the window. At `:58`, do not claim the conducting recipe has been changed: nothing in this repository can show that. Say instead that `acceptance:` is declared under `implement:` and that a recipe still declaring it under `design:` is refused (`recipe.ts:1829`).
- `doc/design/zh/e2e-acceptance.md`: this is the discussion draft, and it is kept as a record. Add a dated note at the top in the existing style (`*12-12：用例改在 implement 由验收 agent 与实现者并行写；小模型检查；红了两个 agent 都再跑。见 0132 §7。*`). Rewrite only the §十三 walkthrough: the 3b table at about `:704-710` and the diagram at `:836`. Do not rewrite the earlier sections, which record how the decision was reached.

**Leave these alone:**
- `doc/experiments/**`: dated records of what was measured.
- `doc/design/<number>.md`: other tickets' notes.
- `doc/design/failure-handling.md`: its `Disputed` is a review-finding dispute (`fixer-disagrees`), not acceptance.
- `doc/decisions/**`, including `0105:54`, `0120` and `zh/0133`: these are ADRs.
- `doc/cli.md` and `doc/cli.json`: `tickets/1547/cases.md` is only a path there.
- `apps/site`: it has no hits.

## Checking it

Not every line the ticket's `rg` still finds is a failure, because the excluded files above keep their matches. Done means none of the files in the rewrite list still says the cases are written at `design` or that a disputed case goes straight to a person.

`pnpm lint` (`oxlint --type-aware --deny-warnings`) and `pnpm fmt:check` are the only build checks this change affects. Nothing reaches `pnpm test`, and nothing needs `pnpm test:integration`.

## Edges

The ticket names no edge this change does not settle: there is no runtime behaviour, so failed reads, restarts, concurrent runs and retries do not apply. Later changes pay nothing extra.
