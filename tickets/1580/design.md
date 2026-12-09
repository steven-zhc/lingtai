The shared rows go in `apps/cli/src/setup-card.ts`. `@lingtai/setup` passes the recipe it already resolved to `draw`. Each command reads the ceiling once, before the list, and gives that same read to both drawings.

## Where the rows are built

**One function, in the CLI.** Add something like `derivedRows(facts): Partial<Record<group, Row[]>>` next to `drawGroups` (`setup-card.ts:181`). It takes:

```
{ atOnce?: AtOnce
  labels?: { will: string[] } | { slug, created, missing, existed } }
```

- `atOnce` becomes `['at once', atOnceText(a)]` under *limits*.
- `labels.will` becomes one row, `makes <names> where missing`.
- The outcome form is today's card rows (`setup-card.ts:228–235`). Add one more: `<existed> — already there` when `created` and `missing` are both empty. `ensureLabelsEffect` already returns `existed` (`add-labels.ts:25`).
- A missing fact means no row.

The type should make it impossible for the list to say `made`: the list can only pass `{ will }`.

**The card.** `renderSetupCard`'s `extra(title)` (`setup-card.ts:224`) keeps only `next` (*"`next` … stays card-only"*). It appends `derivedRows(...)[group]`.

**The list.** `previewLines(rows, derived = {})` passes `derived` into `groupsOf` (`setup-card.ts:192`). A group that holds only a derived row is then still drawn. `drawGroups` already sets the column from every row it is handed (`setup-card.ts:182`), so alignment needs no extra work.

Keep this out of `SetupRow` and `@lingtai/setup`. Both facts are CLI facts: the machine's ceiling (`add.ts:73`, *"throws where it does not parse"*) and `labelNames` (`add-labels.ts:33`). Moving them would pull `apps/cli` concerns into the package.

## Handing the draft recipe to `draw`

In `runProjectList` (`project-preview.ts:23`), change the type to `draw: (rows, recipe: Recipe) => readonly string[]`. Call it with `resolution.value.recipe` from the resolution already computed at `:49`. `ResolvedRecipe` carries `.recipe`, which `project-list.ts:1606` already uses as `r.recipe`.

`draw` is called only when `failure === undefined` (`:56–59`). So the edge *"a preview that does not resolve"* stays one failure line without any new code.

TypeScript accepts a one-argument function where a two-argument one is expected. So `packages/setup/unit/project-preview.test.ts` and the two callers keep compiling. Each caller still has to pass the new argument through on purpose.

The recipe handed to `draw` is the fork's draft, not the recipe the run started with. That is what makes *"later run: the draft's value alone, no `old → new`"* true. Derived rows never carry `changed`.

## The ceiling: read it once

Today the card reads `world.configuredCeiling` after the write (`add.ts:312`, `:553`; `init.ts:875`). `config.yml` is read on every call (CLAUDE.md: *"The file is read per call, so what the setup page writes there is seen at once"*). Two reads can therefore disagree.

**Decision:** each command computes `ceilingReadOf(world.configuredCeiling)` once, before the list, and passes the same `CeilingRead` to:
- the list's `draw`, as `cardRecipe`'s rule `attemptsAtOnce(draftRecipe, read)` (`settings.ts:569`);
- the card's `atOnce`.

With no port, both get `undefined` and neither draws the row (`add.ts:553`).

**Plumbing.** Neither `first-project.ts` nor `add-github.ts` reads a ceiling today; grep finds none. Add an optional `ceiling?: CeilingRead` to `FirstProjectWorld` (`first-project.ts:145`), which covers the local path (`add.ts:250`, `init.ts:840`). Add the same input to `githubProjectAnswersEffect` (called at `add.ts:404`; `init.ts:815` already forwards `configuredCeiling`). Each one builds its `draw` as a closure over it, in place of the bare `previewLines` at `add-github.ts:659` and `first-project.ts:764`.

## Which path draws `labels`

Only the GitHub-slug path (`add-github.ts:641`) passes `{ will: labelNames(draft) }`. It does so only when `ticketSourceOf(draft) === 'github'`.

The local path (`first-project.ts:747`) never passes labels, because its card makes none (`add.ts:295–317` has no `ensureLabelsEffect`).

**Decision on a GitHub repo with `--tickets db`.** Today `add.ts:525–528` makes labels whatever the source is. The ticket says the row is *"absent from both"* for `db`. To keep the card from hiding a write, put `ensureLabelsEffect` and the card's `labels` fact under the same check: `ticketSourceOf(read.ok.recipe) === 'github'`. So a `db`-ticket GitHub repo no longer gets labels. Say so in the PR, as a narrowing of #1486.

## Tests

- **`setup-card.test.ts`.** Extend the list-equals-card test (`:121–132`) so both sides get the same derived facts. Keep the exact `toEqual` against the card's lines from *this project* on.
  - Add cases with exact lines: no ceiling, unreadable ceiling, `db` (no labels row), list `makes … where missing` (and `not.toMatch(/made/)`), and card `— already there`.
  - Add a team-mode recipe, so `lingtai:pr-fix` appears in the names.
- **`add.test.ts`.** The labels assertions at `:411–434` stay as they are for a run that made labels. Add an exact case where every label already existed.
- **`init-golden.fixture.json`** is the card of a local `init` (`:6`), with no `at once` and no `labels`. It changes only if the golden world supplies a ceiling. Let the test say whether it moved; do not hand-edit the fixture so that it moves.
- Nothing here crosses a process or the store. `pnpm typecheck` and `HOME=/nonexistent pnpm test` are the whole check, and no part of this depends on `pnpm test:integration`.

This follows 0125 §9 (*"built from the same lists"*). It needs no ADR.
