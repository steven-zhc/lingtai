## Design: `lingtai:hold` is skipped in code, not only by the recipe (#1683)

### Where it goes

`considerIssue` already checks three labels Lingtai owns before it reads the recipe's list. `packages/conductor/src/discover.ts:248` says *"The system's own label, not the recipe's: checked before `exclude` so no recipe can lift it."* (`publishing`), and `landed` and `pr-fix` follow at `:251-259`. Add the hold check right after those three and before `queue.exclude.find(...)` at `:272`, written the same way:

```ts
if (labels.includes(HOLD_LABEL)) return { issue, skip: 'excluded-label', label: HOLD_LABEL }
```

`labels` is already lower-cased at `:246` (`issue.labels.map((l) => l.name.toLowerCase())`). That is the matching `queue.exclude` uses, and the ticket asks for it. Do **not** use `normaliseLabel` (`labels.ts:90`), because it also turns whitespace into `-`, and `exclude` does not do that.

### Use the existing constant, don't add one

The constant the ticket asks for already exists. `packages/conductor/src/labels.ts:33` has `export const HOLD_LABEL = \`${LINGTAI_LABEL_PREFIX}hold\`` with the comment *"The label a person sets to keep agents off a ticket — also what Lingtai writes on an accepted finding."* `discover.ts:38` already imports from `./labels.ts`. These all use it today:

- `apps/cli/src/backlog.ts:349` (`decision.unheld ? [] : [HOLD_LABEL]`)
- `apps/board/src/app/actions.ts:591`
- `apps/cli/src/add-labels.ts:1`
- `db-tickets.ts:123`

Add `HOLD_LABEL` to that import. Don't create a second constant, and don't export the private `HOLD` in `packages/domain/src/pr-fix.ts:59`. Changing that one is out of scope.

### The check has to be a whole-name match

`LINGTAI_LABEL_PREFIX` sits right next to the constant, so reaching for `startsWith(LINGTAI_LABEL_PREFIX)` is the easy mistake. The check is `includes(HOLD_LABEL)` on whole names. The test must prove that `lingtai:followup` is still taken when `exclude: []`.

### The ADR already supports this

`doc/decisions/0109-the-core-takes-a-ticket.md:83-84` says: *"Kind, priority, blockers, holds and backoff are the core's. `lingtai:hold` is the core's idea, written in the source's vocabulary."* So the change doesn't contradict an accepted ADR. It makes the code do what 0109 §3 already says. No ADR changes.

### Comments that become false

- **`discover.ts:261-270`** starts *"Every reason an issue is not this agent's comes from the recipe."* That is false after this change. Keep the reasoning against a namespace rule. Reword it to say that one named label, Lingtai's own hold, is the exception, and cite 0109 §3.
- **`discover.ts:227-228`** (`Considered.label`) and **`discover.ts:349`** (`skipped[].label`) both say the label is *"the `source.exclude` entry … as the recipe spells it."* For the built-in it is `HOLD_LABEL` as Lingtai spells it, even if the recipe lists `Lingtai:Hold`, because the built-in check runs first. Change both comments to match.
- **`packages/recipe/src/recipe.ts:990-1008`** (`EXCLUDE`). Three parts need changing:
  - *"**This is the only reason an issue is passed over for its labels.**"* is now false; name the built-in.
  - The paragraph about declaring `EXCLUDE` without a default (`:1004-1007`) argues that dropping the hold list means *"a `lingtai:hold` ticket claimed."* That is no longer the consequence. Keep the rule, since a repository's own holds are still dropped, but change the example.
  - The schema itself stays as it is, so `configHash` doesn't move.
- **`packages/setup/src/propose-setup.ts:92`** (`DEFAULT_HELD_BY`), and the `because:` string at `:365` (`'a new recipe excludes no label'`), should say the hold is built in and that `source.exclude` is for the repository's own labels. The value stays `null`.

### Remove `doctor`'s hold-label warning

The ticket doesn't mention this. `apps/cli/src/doctor.ts:2873-2894` (`holdLabelRow`) warns a project whose `exclude` lists `agent:hold` but not `lingtai:hold`. Its detail says *"a ticket held with the new label is taken on the next pass. Add `lingtai:hold` … in `source.exclude`."* After this change that is false, and it tells a person to make an edit that does nothing.

Delete these:

- the function and `OLD_HOLD_LABEL` (`:2870-2871`)
- its call at `doctor.ts:2830-2834` (the `flatMap` then returns `[recipe]`)
- `describe('holdLabelRow')` at `apps/cli/unit/doctor.test.ts:295-309` and its import at `:37`
- the `holdLabelRow` row and import at `apps/cli/unit/doctor-scope.test.ts:10,34`

Leave the `LABEL_RENAMES` migration in `db-tickets.ts:121-135` alone. It concerns the old `agent:hold` name, which still depends on the recipe.

### Docs

- **`doc/tickets.md:45`**: drop *"A hold works only because the recipe's `exclude` list names it. A label you have not put there excludes nothing."*, or rewrite it to say the hold is built in and `exclude` adds your own labels.
- **`doc/zh/tickets.md:50`**: make the matching change. Then set the front matter's `blob:` (`:3`) to `git hash-object doc/tickets.md` of the edited English file. `pnpm docs:zh` (`scripts/zh-status.ts`) reports *current* or *behind* from that value.
- **The write-ticket skill** is at `.claude/skills/write-ticket/SKILL.md`, not `doc/skills/…`. It contains no sentence about the hold or `exclude` (a grep for `hold`, `recipe` and `exclude` finds only an unrelated *"holds both"* at `:36`). There is nothing to drop. Don't invent an edit there just to tick the box; say so in the PR instead.
- `apps/cli/src/commands.ts:210` (*"so the next turn may take it"*) becomes true and needs no change.

### Tests

Add these to `packages/conductor/unit/discover.test.ts`, next to the `excluded-label` cases at `:121-145`, using `considerIssue` directly. The `queue` fixture at `:41` doesn't list `lingtai:hold`, so spread it with `exclude: []` for the main case:

- `['bug', 'lingtai:hold']` gives `{ skip: 'excluded-label', label: 'lingtai:hold' }`.
- `['bug', 'Lingtai:Hold']` gives the same result.
- `['bug', 'lingtai:followup']` gives `skip: null`.
- With `exclude: ['Lingtai:Hold']`, a `lingtai:hold` issue gets the same result, with `label: 'lingtai:hold'` (the built-in's spelling, because it runs first).

Everything here is pure, so `HOME=/nonexistent pnpm test` and `pnpm typecheck` cover all of it. No part of this needs `pnpm test:integration`.
