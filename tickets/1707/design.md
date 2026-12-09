# Design: #1707 — the acceptance pages describe cases, seeds and the commands that landed

## Step 0: this worktree does not have the ADR, the guide or the design note that the ticket cites

HEAD (`6612ff092`, `steven-zhc/studio`) is missing three things the ticket relies on. All three are on local `main` (`93433af5b`):

- `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md`. HEAD still has `0132-a-ticket-is-accepted-by-a-script-written-from-it.md`.
- `doc/design/zh/acceptance-guide.md`. `git ls-tree HEAD doc/design/zh/` lists only three files, and this is not one of them.
- §十二 and §十三 of `doc/design/zh/e2e-acceptance.md`. `git diff --stat HEAD...main` shows 15 files, +1248.

The operator has already merged `main` into a PR branch: commit **`a000812b4`** (*"Merge main at 93433af into steven-zhc/studio-pr-4296f40"*). That merge resolved the one conflict: old 0132 was modified on studio by `acbbf7a02` (the `review` bullet) and deleted on main. The resolution drops the old file and carries the `review` bullet into the new one (`git diff main a000812b4 -- doc/decisions/0132-…cases…` shows it added at `:135`).

**So the first commit is `git merge a000812b4`, by sha.** `git merge-tree --write-tree HEAD a000812b4` reports no conflict.

- Do not merge `main` directly. It conflicts on the old 0132 (modify/delete), and you would be redoing the operator's resolution.
- Do not merge the PR branch's current tip `f7e8bc66d` either. It also carries `agent/1717`.

Say in the PR body that the diff includes main's 29 documentation commits through that merge. Then the reviewer reads them as inherited, not as this ticket's work.

## Where each page actually is

| Ticket says | What is there | What to do |
|---|---|---|
| `doc/the-pass.html` via `scripts/the-pass.py` | `scripts/the-pass.py` does not exist. `doc/the-pass.html` is a one-line redirect to `the-attempt.html` (`03fda042e`, `e409ca810`). | Edit `scripts/the-attempt.py`, then run `python3 scripts/the-attempt.py` and commit both `doc/the-attempt.html` and `doc/the-attempt.zh.html`. The `design` row's label is at `:323` (EN) and `:505` (ZH): *"a document, or none — either is an answer"*. Add that the acceptance agent writes the cases beside it at the same step (0132's "the design agent and the acceptance agent run side by side", `9fa420356`). It is a drawing for someone about to adopt Lingtai, so one clause in each language and no history. The ticket's grep on `the-pass.html` passes as it stands; also run it on `doc/the-attempt*.html`. |
| `doc/cli.md:408-409`, `e2e/tickets/…` | Already says `tickets/1547/cases.md` (`:455-456`) and already covers `verify seed`, `seed new`/`merge`/`drop` and `verify init` (`:380-454`). It is **generated**: `scripts/cli-doc.ts:1-4` (*"`apps/cli/unit/cli-doc.test.ts` fails when what is committed differs"*). | Probably nothing to do. If a word is wrong, fix it in the command definitions under `apps/cli/src/` and run `pnpm docs:cli`. Never edit `cli.md` by hand. |
| `doc/design/zh/acceptance-guide.md` | Exists only after Step 0. | Rewrite it in Chinese. It has an appendix script that one command extracts (`82a4ce5ce`). Keep that command working against the new appendix. |
| `doc/reference.md:327-375`, `:1262` | As the ticket describes. | See below. |
| `doc/plugins/acceptance.md`, `doc/plugins/verify.md` | As the ticket describes, plus the index rows `doc/plugins/index.md:38-39` (*"acceptance script"*). | Fix the two index rows too. They are the same claim. |

## The code wins over the ADR, and this is the first place it already did

`doc/plugins/acceptance.md:72` shows a `no-script` fence. The code reads `no-cases` (`packages/actions/src/acceptance-action.ts:195`, `:202`), and its refusals say *"a `no-cases` answer needs a reason…"* (`:299-300`).

Expect more like this. One known example: `clean` runs **once per environment instance, not once per run** (`tickets/1696/design.md:63-67`, *"`clean` belongs to the instance's scope"*), whatever 0132's "once" reads as.

For each claim, read the module and cite it:

| Topic | Module |
|---|---|
| The block's keys, defaults and refusals | `packages/recipe/src/verify-block.ts` (`DEFAULT_CASES` at `:19`, `DEFAULT_SEEDS` at `:22`, `verify.seedModel` at `:24-33`, path refusals at `:163-190`) |
| The placeholder grammar and its refusal sentences | `packages/verify/src/placeholders.ts` |
| Start, ports, `ready`/`open`/`reset`/`clean` | `packages/verify/src/environment.ts` |
| Seeds, `SEED.md`, the runner and its sandbox | `packages/verify/src/seeds.ts`, `seed-loop.ts`, `seed-name.ts`; `apps/cli/src/seed-shell.ts`, `seed-port.ts` |
| The commands | `apps/cli/src/verify-seed.ts`, `seed-branch.ts`, `verify-init.ts` |
| The two plugins | `packages/actions/src/acceptance-action.ts`, `verify-action.ts` |

Where the ADR and the code differ, the page says what the code does. Do not edit the ADR: it is out of scope.

## How the content splits, so the pages agree without repeating each other

- **`reference.md` holds the full tables.** That means the `verify:` keys (`cases`, `example`, `seeds`, `seedModel`, `environments`) and an environment's keys (`ports`, `env`, `setup`, `start`, `ready` as a list, `open`, `reset`, `clean`, `workdir`, `timeout`). It also holds the placeholder rules (`{run:dir}`, `{port:<name>}`, which texts are expanded and which `{…}` stays shell text) and what each refusal names.
  - Rename the heading *"where a script runs"*. No file links to that anchor (`grep -rn where-a-script-runs` finds nothing).
  - Update the `:1262` `acceptance:` row as well.
- **The plugin pages say what the step does** (`acceptance` writes the cases at `verify.cases` during `design`; `verify` runs them during `build`, with `given: <seed> <sentence>`, `taken-if:`/`taken-when:`, and reset between cases). They link to the reference for the keys instead of copying the table.
- **The guide is the walkthrough**: init, seed, seed new/merge, a ticket with use cases, turning acceptance on. Cite code in the same `file:line` style, even in Chinese.

## Our own recipe's block

The ticket says to copy it from `~/.lingtai/lingtai/recipe.yml`. In this pass that file was unreadable: `ls ~/.lingtai/lingtai/` answers *Operation not permitted* inside the sandbox, and `gh` returned nothing.

- **If you can read it,** copy its `verify:` block verbatim.
- **If you cannot,** do not reconstruct it as "this repository's own". The pieces are known (`pnpm e2e:init`, `pnpm e2e:reset` at `package.json:24-25`, a free board port, `LINGTAI_HOME` under `{run:dir}`, no `seed:`), but the port's name is not. Relabel the block *an example*, built from those pieces, and write in the PR body that the copy of the conducting recipe's block is still owed, for the operator to paste.

## Checks

- `pnpm fmt:check` and `pnpm lint` cover no markdown and no Python: `fmt:check` globs only `.ts`/`.tsx` and `doc/events.json` (`package.json:17`). They stay green as long as no `.js`/`.ts` goes under `doc/`.
- **The check that matters is `pnpm test`.** Three unit tests read `doc/reference.md`:
  - `packages/domain/unit/retired-names.test.ts:319-352` (the `## retired name` section)
  - `packages/conductor/unit/step-matrix.test.ts:1284-1308`
  - `packages/conductor/unit/prompt-placeholders.test.ts:20-22`

  `cli-doc.test.ts` also holds `cli.md`.
- **Do not add `verify.scripts → verify.cases` to the retired-name glossary.** That test holds the source tree to the list, and `casesPathOfRecorded` still reads the old key on purpose (`verify-block.ts:205-216`, *"the only place the old key is read"*).
- No site build runs for docs. `reference.md` is not served (`apps/site/unit/docs.test.ts:468`).
- The historical `doc/design/16xx.md` and `17xx.md` notes keep their links to the old ADR filename, as the ticket says.
