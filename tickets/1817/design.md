# #1817: design note — the `verify init` step in `add`'s closing block

## Where it goes

All of the logic goes in `apps/cli/src/next-steps.ts`. `add.ts` builds the argument at its two places. `init.ts` should need no edit of its own.

**Put the new fact on the argument `addSteps` already takes, not in a second parameter.** Today `addSteps(source: TicketSource & { tickets: 'db' | 'github' })` (`next-steps.ts:87`). The two values that reach it are typed as that argument:

- `GithubProjectDone.closing?: Parameters<typeof addSteps>[0]` (`add.ts:353`)
- `let githubClosing: Parameters<typeof addSteps>[0] | undefined` in `init.ts:731`, filled from `done.closing` at `init.ts:847` and rendered at `init.ts:1033`

If the new field lives on that intersection, `init`'s GitHub path carries it without a line in `init.ts`. A second parameter would need its own plumbing through `GithubProjectDone` and `init.ts`.

Make the field **required**, so every caller has to say which case it is in. A missing field must not quietly print today's block:

```ts
/** Where `lingtai verify init` would be run, or that the recipe already declares an environment. */
verify: { declared: true } | { declared: false; checkout: string } | { declared: false; slug: string | null }
```

Add it to `addSteps`' parameter type only, **not** to `TicketSource`. `Here`'s `registered` arm extends `TicketSource` (`next-steps.ts:104`). That is `init` run inside a registered checkout, which the ticket does not cover (`hereSteps`, `next-steps.ts:106-120`).

## The step

`addSteps` puts the step after `lingtai board` on the `db` path, and first on the `github` path, which has no board step (`next-steps.ts:96-97`). In both cases it comes before the ticket step.

- **`{ checkout }`**
  - command: `cd ${shellWord(checkout)} && lingtai verify init --project ${shellWord(project)}`
  - `for`: something like `the environment acceptance runs the app in, in another terminal — asks before it writes`
  - Two reasons for that wording:
    - The board step before it says *leave it running*.
    - `verify init` asks yes/no (`verify-init.ts:513` `parts.confirm(\`Write verify.environments.${name} to …?\`)`), and the ticket's Watch out asks that the step not read as something to run unattended.
- **`{ slug }`**
  - command: `lingtai verify init --project ${shellWord(project)}`
  - `for`: `in a checkout of ${slug} — …`
  - With `slug: null`, say `in the project's checkout`. Never write a path.
- Leave the ticket step's own `for` text alone, including `in another terminal`. Then `add.test.ts:208` (`'[next] 1 lingtai board'`) and `init.test.ts:315` still match.

`--project` is always passed. `verify init`'s `facts` calls `chooseProject(project ?? undefined, …)` (`verify-init.ts:675`), so naming it skips the picker. It still reads the root from the current directory: `root: execFileSync('git', ['rev-parse', '--show-toplevel'], …)` (`verify-init.ts:684`). That is why the local form needs the `cd`.

## How the callers fill it

**"Declared"** means `Object.keys(recipe.verify?.environments ?? {}).length > 0`. This is the same test the recipe's own refusal uses (`packages/recipe/src/recipe.ts:3692`: `const declared = Object.keys(recipe.verify?.environments ?? {})`). So `environments: {}` counts as not declared. Do **not** key on whether a `verify:` action sits under `build:`. The ticket says `verify.environments`, and `verify init` itself tells the person that declaring one "turns nothing on by itself" (`verify-init.ts:510`).

- **Local, `add.ts:305-332`**
  - The recipe is `result.recipe` (`first-project.ts:806`).
  - The checkout is `result.remote` (`first-project.ts:542`, `// The checkout itself is the remote (0104 §15)` / `const remote = toplevel`). That is exactly the `--show-toplevel` value `verify init` will compute in that directory.
  - Use it rather than reading `recipe.repo.remote` back. `repo.remote` is optional in the schema (`recipe.ts:3263`). An older recipe may also hold the checkout's `origin` URL (`first-project.ts:555-560`, the `moving` case), and `cd`-ing to a URL is wrong.
  - The re-run branches (`updated`, `unchanged: true`, `first-project.ts:810-811`) return the same `common` object, so the re-run rule in the ticket's Edges holds with no extra code.
- **GitHub, `add.ts:566-573`**
  - Add `verify` to `closing` from `read.ok.recipe`, with `slug: \`${owner}/${repo}\``.
  - A recipe that cannot be read returns `{ exit: 1 }` at `add.ts:553` before `closing` exists. So the Edges line *recipe cannot be read → no step guessed* is already true by construction. Nothing new should be written for it.

## Decided here, not in the ticket

- **The setup card's `next` row stays the ticket command.** `nextRow(firstTicketStep(...))` (`add.ts:320`, `add.ts:591`) is unchanged. The ticket's Want and Done-when name only the closing block, and `setup-card.test.ts:86,98` pin the row as the ticket line. If the row should point at `verify init` too, that is another ticket.
- **A failed doctor is unchanged.** `closeOn` returns before `addSteps` when `fix !== undefined` (`add.ts:693-696`).

## Tests

The existing `addSteps` cases at `apps/cli/unit/next-steps.test.ts:30-46` gain `verify: { declared: true }` and keep their expected lists. That covers the *declared → today's block* check. Add three cases:

1. `db` with `{ declared: false, checkout: '/abs/my app' }`: four commands, and the second is `cd '/abs/my app' && lingtai verify init --project p`. The space in the path exercises `shellWord`.
2. `github` with `{ declared: false, slug: 'acme/w' }`: the verify step comes first, its `for` contains `acme/w`, and the command has no `cd`.
3. `github` with `slug: null`: no path invented.

The flow tests are worth one look:

- `add.test.ts`'s local-add tests, through `rows.find(... '[next] 1 lingtai board')` at `add.test.ts:208`.
- The `init` tests that end on `addSteps`.

Their fixture recipes have no `verify:`, so they will now print one more line. Any assertion on the whole block's lines or count goes red, and that red is the intended change: update the expectation, not the rule. `init-golden.fixture.json` is a local `init` on `/repo`, which closes on `localInitSteps`/`hereSteps` and not on `addSteps` (`init.ts:1029-1034`), so it should not move.

Everything here is pure, so `pnpm test` is the whole check. Nothing depends on `pnpm test:integration`.
