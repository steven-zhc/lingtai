# Design: #1552 — the pr-fix form carries the queue's assignee, and the stub's title loses its `: `

## 1. The helper takes two parts, because `assigneeSkip` has no recipe

The ticket says the helper reads `assigneeOf(recipe)` and `selectionOf(recipe)`, and that `assigneeSkip` calls it. These two requirements conflict, because `assigneeSkip` is never handed a recipe. Its signature is `(issue, rule: AssigneeRule | undefined, selection: Selection)` (`packages/conductor/src/discover.ts:320-323`). The `rule` it gets is `queue.assignee`, and that comes from a declared `queue:` action's own block. `queueOf`'s comment says why it must stay that way: *"a caller that is running a declared action already has the block and must **not** ask, so that the ticket a pass takes is the one the reading of the recipe says it took"* (`packages/recipe/src/settings.ts:463-466`). So `assigneeSkip` cannot call a `(recipe) => string | null` function without breaking that rule.

A login-or-null answer is also not enough for the queue. `assigneeSkip` branches on `unassigned` as well as `mine` (`discover.ts:333-336`). So the shared statement has to be the **effective take**, not the login.

Split it into two functions, both in `packages/recipe/src/settings.ts` next to `assigneeOf`. That file is already re-exported through `packages/recipe/src/index.ts:10`.

- **`effectiveTakeOf(rule: AssigneeRule | undefined, selection: Selection): 'all' | 'mine' | 'unassigned'`**
  - This is the body of `discover.ts:324-325`, moved here: `tickets === 'db'` gives `'all'`, team mode gives `'mine'`, and otherwise it is `rule?.take ?? 'all'`.
  - `assigneeSkip` replaces its two lines with `const take = effectiveTakeOf(rule, selection); if (take === 'all') return null`.
  - The db case now returns null one line later instead of first. It is the same answer, because `'all'` returns null before the issue is read.
  - Move the paragraph of the doc comment that explains the rule (*"On the local store every ticket is the person's… In team mode the rule is `mine`…"*, `discover.ts:312-315`) to the new function. Leave a pointer to it in `assigneeSkip`'s comment.
- **`assigneeTakenFor(recipe: Recipe): string | null`** (the name is the implementer's choice)
  - It returns `assigneeOf(recipe)?.login ?? null` when `effectiveTakeOf(assigneeOf(recipe), selectionOf(recipe)) === 'mine'`, and null otherwise.
  - It reads `assigneeOf`, so a `queue:` declared at `claim` wins (`settings.ts:452-454`). It never reads `recipe.source.assignee` directly.
  - It does not use `queueOf`: that fills in `EVERYONE` (`settings.ts:477`), which comes to the same answer but is a second spelling of "absent".

This is the only part that is not mechanical. The rest follows the ticket.

## 2. Both new inputs are required, not optional

- Give `prFixTicketLink` the new input `readonly assignee: string | null`, not `assignee?:`.
- Give `whereOnBranch` (`apps/board/src/lib/task.ts:1018`) the same required field, passed through to `changeOf` (`:1082-1083`).

`pnpm typecheck` then lists every call site, including the unit tests that build these inputs by hand. An optional field would let a caller left out by mistake compile, and that caller would quietly bring this bug back.

What each caller passes:

| Call site | Passes |
|---|---|
| `pr-page.ts:765` | `assigneeTakenFor(recipe)` |
| `prs.ts:371` (`fixHref`) | `assigneeTakenFor(recipe)` |
| `apps/board/src/app/on-your-branch.tsx:91` | `assigneeTakenFor(read.recipe)` into `whereOnBranch` |

Inside `urlOf` (`pr-page.ts:212-214`), add `&assignees=${encodeURIComponent(input.assignee)}` when it is non-null. Every tier candidate and the bare fallback (`:226`) go through `urlOf`, so all of them are measured with it.

## 3. The title and the Evidence line

**Title.** Build the suffix first, and join it with `': '` only when it is non-empty:
- `title = suffix === '' ? \`pr-fix for ${name}\` : \`pr-fix for ${name}: ${suffix}\``.
- The suffix is today's `CI red in …`, or `words`, set inside `if (wait !== null)` (`:149-161`).
- The bare fallback, `prFixDraft(…, null, TIERS[2])` (`:225`), loses its colon the same way. The four tests the ticket names change once.

**Evidence line.** Add the state to `facts` (`:164-170`) as its second item:
- The `facts` line then reads `PR #8, in review, branch \`…\`, head \`…\`.`
- Take the word from the PR page's own vocabulary, `POSTER[pr.status]` (`pr-page.ts:434-442`), lower-cased: `in review`, `waiting on you`, `in progress`, `submitted`.
- When `pr` is null or `pr.status` is not in `POSTER` (`draft`, or a null status, `packages/domain/src/pr.ts:26`), leave the state out. Never write a guessed state.
- Do not copy `stateOf` from `task.ts:1068-1080`. It is a closure, and its words come from the on-branch panel (`open on GitHub`). The form should name the state the PR page shows, because that page opens it.

## 4. The two doc sentences

Two places quote the same sentence:
- `doc/decisions/0131-a-pr-goes-from-draft-to-merged.md:233`: *"Opened from the PR's page the label is put on for the person"*.
- The comment at `pr-page.ts:63`, which cites it as `0130 §5`.

Change both to *the label and the assignee the queue takes for*. This is an edit to the topic's ADR, which is what CLAUDE.md prescribes (*"A decision that changes is an edit to its topic's ADR"*). It is not a superseding file. `tickets/1504/design.md:50` records what #1504 decided, so leave it as it is.

## 5. What checks it

Everything here is unit-level: building a URL and two pure functions in the recipe package. Nothing depends on `pnpm test:integration`, and there is no log event to read, because nothing is appended.

- **Every case keeps its old answer.** `discover.ts`'s existing `assigneeSkip` tests are the evidence, unchanged.
- **The new function.** Add a small table test for `effectiveTakeOf` in the recipe package's `unit/` over `{solo, team} × {db, github} × {absent, all, mine, unassigned}`. Write it from the old inline expression rather than from the new code.
- **The URL tests.** Read the URL through `new URL(href).searchParams`. No test pins the whole string.
- **The "forty failing checks plus an assignee" test** needs a login long enough to matter. A 39-character GitHub-maximum login is enough to show the parameter is inside the budget.
