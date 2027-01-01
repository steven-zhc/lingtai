# Evidence packet

Version 1, 2026-12-30. Revision `c3b2f0d2ba982dd8ddf37812555808a90f241aac`, on `origin/steven-zhc/studio`.
Read the files yourself. This lists where to look and what is known; it proposes nothing.

## Read

- `CLAUDE.md`
- `doc/decisions/0133-a-prompt-is-measured-by-evals.md` (how an eval is run, recorded and paid for)
- `doc/decisions/0134-cases-are-built-from-a-list-of-abilities.md`, above all §2, §7 and *Order of work*
- `packages/verify/src/abilities.ts`, `packages/verify/src/run.ts`, `packages/verify/src/playwright.ts`
- `apps/cli/src/evals/run.ts`, `layout.ts`, `score.ts`
- `evals/layout/` (20 cases, two results, the prompt snapshot)

## Facts from the code

- One eval exists, `EVALS = ['layout']` (`apps/cli/src/evals/run.ts:29`). The real run names layout in its paths and its
  ability lookup (`run.ts:212`, `:268`, `:286`).
- The first word that is not a flag is the eval's name. A second one is dropped without a message (`run.ts:98`).
- A real run takes either the ordinary cases or, with `--held-out`, only the held-out ones. No real run takes both.
  `--dry` takes all (`run.ts:138-139`).
- A real run first proves the labels of its cases with a free dry pass (`run.ts:174-188`).
- `verdictOf` gives `passes`, `fails` or `incomplete` for the set that ran (`score.ts:39-43`). The ordinary run and the
  held-out run each wrote a summary ending in `passes` (`evals/layout/results/2026-12-31-0242.md`, `-0247.md`).
- Every real run that finishes, or stops at its cap, writes a summary under `evals/layout/results/`
  (`run.ts:286-293`). Answers and grades go under `LINGTAI_HOME/evals/layout/<run>/` (`run.ts:212`).
- Each case runs 3 times; a run stops at $5 (`score.ts:12-16`).
- Cases are read from one folder level, `<cases>/<name>/case.json` (`layout.ts:272-280`), and a page is opened at
  `/<name>/page.html` (`layout.ts:62`, `:251`). `heldOut` is a field of `case.json` (`layout.ts:35`).
- A layout step is an `align` or a `same space` check, and any other is refused (`layout.ts:64-67`). Of the 20 cases, 16 are
  `align` (5 held out) and 4 are `same space` (1 held out). Several cross a second theme: near names, one name used twice,
  a hidden element, a missing one, a 1 or 2 px difference.
- `promptIdOf` hashes the prompt and the schema of an entry's asks, built over placeholders such as `<snapshot>`
  (`abilities.ts:70-80`, `:319-323`). `measured` compares that hash and the models with what the entry passed with
  (`abilities.ts:331-339`). Neither reads the cases, the snapshot's format, or the code that decides or acts.
- All ten entries are `off` with `passed: null`. All of act's steps share one prompt, `actPrompt` (`abilities.ts:257-269`).
- `fill` calls Playwright's `locator.fill` (`packages/verify/src/playwright.ts:526`), which fails on a `<select>`. No
  `selectOption` call exists in `packages/verify/src`.

## Eval runs so far (2026-12-30, `claude-haiku-5-5`)

| Eval | Result | Cost |
|---|---|---|
| layout, 14 ordinary cases | all right | $0.021 |
| layout, 6 held-out cases | all right | $0.009 |
| layout trial, 14 cases on real board pages of 125 to 613 lines | all right | $0.058 |
| act trial, 20 cases on real board pages | 19 right in all three runs, 1 wrong in all three | $0.084 |

The two trials are the owner's report and are not in the repository: their pages hold real tickets and spending. Their
files are in a temporary folder on the owner's machine and are not given to you.

The act trial graded only the element and the action the model chose; nothing was executed. It found two things:

1. A drop-down cannot be chosen. The model picked the right element, and the tool's `fill` fails on a `<select>`.
2. "Click the card of PR #1960" did nothing. The model clicked the whole card, and only the title link inside opens.

## Not known

- How long a run takes. No duration was recorded.
- How many cases act will need, and how the model does on pages longer than 613 lines.
- Whether a change of the snapshot's format has ever changed a result.
