---

# Design note for #1905: chapter 9, rewritten around LocalLibrary

## Where the Express/Django split goes, and why it is narrow

There is one `<!-- site: project -->` block on the page. It sits under *A case, walked through*. Each of its two parts holds two things: the use case as the ticket wrote it, as a short quote, and the cases in a fence. Everything else on the page is shared prose, and it is true for both projects:
- `verify run --env web` is the same command for both.
- The three recipe lines are the same for both.
- `seed write` is the same for both.

So nothing else needs a second copy.

- **The block's syntax** is in `remarkProjectTabs` (`apps/site/src/app/docs/document.tsx:238-311`). The doc comment at `:242-243` reads: *"`<!-- site: project -->`, a `**Express**` part, a `**Django**` part, then `<!-- /site: project -->`"*.
  - The markers must stand at the top level of the page (`:263`).
  - There must be no tabs inside the block (`:284`, `:291`).
  - Both parts must be non-empty (`:300`).
  - A malformed block throws, and that throw fails the build of that page.
  - This is the first page in `doc/` to use the block. `grep -rl "site: project" doc/` finds nothing today.
- **Word count.** `proseOf` (`apps/site/unit/docs.test.ts:122-130`) leaves out fenced code and `<!-- … -->`, and counts everything else. That includes both parts of the block, the `**Express**`/`**Django**` labels, and image alt text.
  - Put the cases and the recipe lines in fences. They cost nothing.
  - Every sentence of prose inside the block is paid for once per part. Keep each part to its label, a one-sentence lead-in, the quoted use case and the fence.
- **The cases, verbatim:**
  - **Express:** `413e4b9:tickets/1/cases.md` UC1, lines 3-9. Read them with `git -C /Volumes/Forge/workspace/express-locallibrary-tutorial show 413e4b9:tickets/1/cases.md`.
  - **Django:** `285a901:tickets/1/cases.md` UC1, from the heading through the `Look at the page …` line. Read them with `git -C /Volumes/Forge/workspace/django-locallibrary show 285a901:tickets/1/cases.md`.
  - The Django use case is quoted at `doc/milestone/0.17.0/acceptance-zh.md:169-170`.
  - Use only the first case from each file. Copy each case unchanged, without its `# Example cases` line.
- **The fixed-dates lesson is shared prose, not part of the Express tab.** The rule — *write a date as a fixed one far from today, never today's or a relative one* — is true for both projects.
  - The Express case shows it: the ticket said *last month* and *next week*, and the case wrote 2020 and 2099.
  - Django's ticket already carried fixed dates, 2027-02-01 (`acceptance-zh.md:173`, `:186`).
  - Say the rule once, outside the block, and name the Express dates as the example. The Django reader's case agrees with it.
- **The SVG sits outside the block, and there is one SVG.** Redraw `doc/img/acceptance-sentence.svg` with the Express sentence, keeping its existing style block and symbols.
  - Its `<title>`/`<desc>` and the page's alt text should name LocalLibrary's copy list.
  - The four kinds it draws are what a sentence is *translated to* (0132 §1-2, `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:46-65`), so the drawing's arrow ends at `cases.steps.json`, not `cases.md`.
  - The current `<desc>` still describes the bookstore, so rewrite it too.

## Sections and the test

Pull the red out of the walked-through paragraph (`doc/acceptance.md:49`) into its own H2, placed between *A case, walked through* and *spec and brief*. Call it **`When a case is red`**. That makes eight sections and a Next.
- Update the `toEqual` list in `docs.test.ts:221-230`.
- Change the `it(...)` title at `:213` from "seven sections" to "eight sections".
- Keep the `// #1764` comment at `:217`, and add `#1905` beside it.
- Keep all six links. `(seeds.md)` stays in *Next*. `(safety.md)` moves into the rewritten sandbox sentence (see below).

## Fitting into 800 words

The page counts 800 today. Here is the count per section, measured with `proseOf`'s rule:

| Section | Words |
|---|---|
| title and opening | 67 |
| *The ticket decides* | 110 |
| *The one setting …* | 88 |
| *Use cases …* | 73 |
| walked-through, including the bookstore | 225 |
| *spec and brief* | 106 |
| *Running it outside a pass* | 78 |
| *Turning it on* | 117 |
| *Next* | 10 |

The space comes from these places:
- **Turning it on.** Moving the three recipe lines and the one-time commands into fences frees most of its 117 words. One sentence of prose stays: setup writes none of the lines.
- **Use cases.** Dropping the inline bookstore sentence from `:25` saves about 30 words. Point at the example below instead.
- **The opening sections.** Trim *The ticket decides* and *The one setting* by about 40 words together, and keep the *exam* opening (`:3-7`) whole.

Aim for 740-780 words, so a later one-word edit does not fail the test. Check the count with the same regex before committing.

## What to write, where the ticket leaves it to you

- **Exit code: write *1 when a case is red*. You do not need to reproduce the red run.**
  - `exitCodeOf` is at `packages/verify/src/run.ts:866-870`, not `:843-847`:
    `return summary.results.every((r) => r.status === 'passed') ? 0 : 1`.
  - The milestone log settles the 12-18 disagreement. At `acceptance-zh.md:543`, the 12-20 Express rerun reads: *"退出码 1（红时是 1，12-18 记的 0 不对）"* — exit 1, "it is 1 when red; the 0 recorded on 12-18 is wrong".
  - `doc/cli.md:461` already says *"Exits 0 when every use case passed, 1 when one failed or was broken, 2 when the run could not start"*.
  - A red run needs the LocalLibrary app, Chromium and its database, which this worktree does not have.
- **`--base` with a `given:` line.** Describe what the code does. The `given:` step fails; nothing refuses the file up front. The message comes from `baseSeed` (`apps/cli/src/verify.ts:228-236`): *"a seed runs inside an environment Lingtai started, and --base is an application you started … use --env <name> to run `given:` seeds, or `lingtai seed run` to run one seed by itself"*. So the page says: under `--base` a `given:` line fails and names `--env`; under `--env` it runs its seed.
- **Do not copy *"`look:` and `check: style` steps are skipped for now"*** from the help text (`apps/cli/src/commands.ts:635`, `doc/cli.md:430`).
  - The runner runs `look:` by hand: `run.ts:352` runs a `look:` step (0132 §10), and `:482` dispatches it.
  - The 12-19 manual run recorded both `look:` answers as YES (`acceptance-zh.md:195`).
  - The help text is stale, and fixing it is not this ticket. Leave the skipped-steps sentence at `doc/acceptance.md:66` out entirely, and say nothing about which steps run by hand.
- **The red section.** Write it from 0108 §25 (`doc/decisions/0108-a-refusal-buys-a-round.md:685-745`), using its cause names exactly. #1894's note asks for the same: `tickets/1894/design.md:38`, *"Use 0108's cause names exactly, so both pages agree whichever lands first."*
  - Give one line per cause, with what the system does:
    - `code` goes to the implementer.
    - `cases` goes to the cases agent.
    - `tooling` goes to no agent: the line is filed as a held bug and the attempt goes on.
    - `flaky` runs once more.
  - With no judge declared, `acceptance-red` is answered as `red` is, and both agents go round. That is one sentence, from `BUILT_IN_FOR` at `packages/domain/src/failure/respond.ts:974-976`: *"A declared judge, line by line (0108 §25); where none is declared, as `red` (#1824)."*
  - Delete *"run once more in a fresh environment"* (`:49`); only `flaky` buys a rerun.
  - The real Express red happened on 12-19 (`acceptance-zh.md:492`): 7 of 8 lines were judged `cases` and 1 was judged `code`. That story belongs to #1908. Link it, and do not narrate it here.
- **The dispute sentence at `:13`** says a `Disputed` step goes to the cases agent. Under 0108 §25 (`:731-745`), the declared judge rules again on the dispute. If you shorten that paragraph, make the shortened text agree with 0108; do not keep the old routing.
- **Sandbox.** Rewrite the sentence as: `verify:` runs outside [the sandbox](safety.md), as every `run:` does, and `sandbox.required: true` does not refuse it, because that setting promises only that no *agent* runs unsandboxed. The source is `packages/recipe/src/recipe.ts:1557-1559`: *"`sandbox.required: true` promises only that no *agent* runs unsandboxed."* The `(safety.md)` link the test needs lives here.
- **Turning it on.**
  - One `yaml` fence holds the three lines from `acceptance-zh.md:424-451`:
    - `acceptance: claude-code` at `implement:`;
    - `verify: web` last at `build:`;
    - `judge: claude-code` with `when: acceptance-red` at `proposed:`.
  - One `sh` fence holds the one-time commands: `lingtai verify install`, `lingtai verify init`, and `lingtai seed write` once per kind of data.
  - Give seeds one sentence and a link to `(seeds.md)`; #1906 owns the rest.
- **The link to #1908.** No one-ticket chapter is in `doc/` yet.
  - If #1908's chapter is on the branch when you work, link its file.
  - If it is not, link the tutorial page the sidebar labels *"One ticket, start to finish"* (`apps/site/src/app/chrome.tsx:31`).
  - Either way the target must resolve: `docs.test.ts:461` (*where a link inside a document goes*) checks it.

## Not touched

- `doc/zh/acceptance.md` and `doc/img/acceptance-sentence-zh.svg` stay as they are, behind the English page.
- `doc/img/acceptance-roles.svg` stays.
- `doc/cli.md` and `commands.ts` stay, despite the stale `look:` line.
- Nothing under `e2e/seeds` changes.

## What `pnpm test` cannot see

`pnpm test` does not draw the tabs in a browser, so it cannot check the drawn tabs against the mock. #1890's note moved that visual comparison to this chapter: *"the answer to attempt 1 moved the visual comparison to the first chapter that uses the block (#1905)"* (`tickets/1890/design.md:71`).

Two unit-level checks stand in for it:
- #1890's test that renders every page in `doc/` throws on a malformed block (`tickets/1890/design.md:31-34`).
- `docs.test.ts:212` checks the word count, the H2 list and the links.

A browser look at `/docs/acceptance`, with each tab chosen, is the operator's to do after the merge. Say so in the PR body.
