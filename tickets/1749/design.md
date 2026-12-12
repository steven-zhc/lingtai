# #1749 design: renaming the seed commands in the documents

## Where this starts

#1748 is on this branch, so the ticket's *stop* condition does not apply. `HEAD` is `397cabc78 Merge branch 'agent/1748'`, and the regenerated `doc/cli.md:430` reads `### lingtai seed`. Its index row is at `doc/cli.md:24`: *"run, write, merge, drop and list seeds | [lingtai seed](#lingtai-seed)"*.

## Work from the grep, not from the ticket's line numbers

Some of the ticket's line numbers are out of date:

- **`doc/milestone/0.17.0/acceptance-zh.md`**: today's hits are `:34`, `:39`, `:50`, `:74`, `:83`, `:84`, `:203` and `:218`. The ticket's `:131 … :265` match nothing.
- **Bare `seed new`**: the "Done when" grep for `verify seed` misses lines that say `seed new` without `verify` in front. These are `doc/design/zh/acceptance-guide.md:34`, `:51`, `:239` and `:405`.

So use two greps over the in-scope set, and both must come back empty:

    git grep -n "verify seed\|seed new" -- doc/ ':!doc/decisions-archive' ':!doc/design/1726.md' ':!doc/cli.md' ':!doc/cli.json'

`acceptance-zh.md:218` is a row in the 记录 table, a record of what the operator saw during acceptance. Rename it anyway. The ticket's first edge already decides this case: *"A reader copies the command, not the date"*. The "Done when" grep would find it otherwise.

Keep every flag when you rename a command. `--name`, `--env`, `--project` and `--keep` all exist under `seed run` (`doc/cli.md:438`, *"lingtai seed run "<sentence>" [--name <seed>] [--env <name>] [--keep]"*). So `verify seed --name <名字> "<一句话>"` (`e2e-acceptance.md:546`) becomes `seed run --name <名字> "<一句话>"`. Bare mentions of the old run command, such as *"用 `verify seed` 试到它造成为止"* (`acceptance-guide.md:239`) and *"tries it with `verify seed` until it takes"* (ADR 0132 §13, `:239`), become `seed run`.

Do not change source file paths given beside the commands. `apps/cli/src/verify-seed.ts` and `seed-branch.ts` still exist under those names, and the ticket says *"No other wording changes"*.

## The `reference.md` link splits in two

`doc/reference.md:488` puts four seed commands and `verify init` under a single link to `cli.md#lingtai-verify`. `verify init` has not moved: it stays under `### lingtai verify` (`doc/cli.md:370`). So moving the whole link to `#lingtai-seed` would point `verify init` at the wrong section. Make it two links:

- `lingtai seed run`, `write`, `merge`, `drop` and `list` → `cli.md#lingtai-seed`
- `lingtai verify init` → `cli.md#lingtai-verify`

The sentence after the links, naming `verify-seed.ts`, `seed-branch.ts` and `verify-init.ts`, stays as it is.

`doc/design/zh/acceptance-guide.md:3` also links `cli.md#lingtai-verify`, for *"命令的每个参数"*. That anchor still exists, so leave the link alone. Only the command names on that line's neighbours change.

## Where the `seed list` sentence goes

It goes only where the commands appear together as a set:

1. **ADR 0132 §13**: a new bullet after the `seed write` / `merge` bullet.
2. **The README's 0132 row** (`doc/README.md:118`): rename `verify seed` / `verify seed new` to `seed run` / `seed write`, and add `seed list`, `seed merge` and `seed drop` so the row names all five, which "Done when" requires.
3. **`reference.md:488`**: add `list` to the link text, as above.
4. **`acceptance-guide.md:51`**: the status table's row becomes `lingtai seed run`、`write` / `merge` / `drop` / `list`.

Take the wording from `doc/cli.md:471`: *"Prints the seeds this checkout has … each name and description, its params under it, and each directory that was refused with the reason."* Write the Chinese rows in Chinese.

Do not add it anywhere else. A walkthrough that only uses `seed write` and then `seed merge` (`plugins/acceptance.md:90`, `acceptance-zh.md:74–84`) is not a list of the commands.

## ADR 0132 is edited in place, and that is not a superseding case

The project rule *"decisions are append-only"* covers `doc/decisions-archive/`. For `doc/decisions/`, CLAUDE.md says: *"one ADR per topic, in `doc/decisions/` from 0100, each stating the current decision and nothing about how it got there. A decision that changes is an edit to its topic's ADR, not a new file beside it."* 0132 is in `doc/decisions/`, so the in-place edit with no history note is correct. Do not write a superseding file.

## Checks

- **The anchor**: `apps/site/unit/docs.test.ts:562`, *"puts every anchor written in doc/ on a heading that exists"*, runs in `pnpm test`. It is what proves the new `#lingtai-seed` link and the remaining `#lingtai-verify` link both resolve.
- **Lint**: `pnpm lint` is `oxlint --type-aware --deny-warnings` (`package.json`). It is cheap to run but proves little about markdown, so do not count it as the anchor check.
- **Formatting**: run `pnpm fmt:check` as well, because the build runs it.
- **Integration tests**: nothing here needs `pnpm test:integration`.
