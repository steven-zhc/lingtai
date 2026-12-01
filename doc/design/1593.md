## Design: #1593 — setup writes `mode: solo`, and the page stops dating the recipe

### The CLI writer: the change is in `write`, not `inForce`

`inForce` already tells a first run apart from a re-run, so it stays as it is:

```ts
inForce: (ctx) => inForceOf(rerun(ctx) ? (atStart(ctx, ['mode']) === 'team' ? 'team' : 'solo') : null),
```

That is `packages/setup/src/project-list.ts:772`, and `rerun` is `ctx.start.text() !== null` (`project-list.ts:342`). On a re-run, a recipe with no `mode:` already comes back as `'solo'` in force. Only a first run comes back as `null`.

The bug is the fallback in `write`:

```ts
// The schema's mode is solo: a first run that answers solo has nothing to write.
const before = valueOf(inForce) ?? 'solo'
```

At `project-list.ts:794-795`, that `?? 'solo'` turns "nothing is in force" into "solo is in force". The fix:

- Drop the fallback so that `before` is `valueOf(inForce)`, which can be `null`.
- `before === next` is then false on every first run, so solo is written the same way team is.
- Delete the comment above it, because it stops being true.
- The team → solo cleanup keeps working unchanged, because it is guarded on `before === 'team'`.

This brings the mode entry in line with the module's own rule, which it was the one exception to: *"On a first run nothing is in force, every system default is written"* (`project-list.ts:14-16`).

**Do not touch `inForce`.** If `inForce` started reporting an unnamed recipe as `null` on a re-run, every re-run of an old project would write `mode: solo`. The ticket's *Watch out* rules that out.

### The board writer

In `setupChanges`, take `{ path: ['mode'], value: 'solo' }` out of the `else if (rewrite)` block and push it whenever `form.mode !== 'team'` (`packages/setup/src/setup-answers.ts:212-219`). The removal of `branch.personal` and the `take: 'all'` assignee changes stay under `rewrite`.

`add-from-page-equals-add.test.ts` compares `recipeFacts(written)` with `recipeFacts(expected)` (`apps/cli/unit/add-from-page-equals-add.test.ts:202`, `:234`), and its forms are already solo (`:196`, `:229`). So that test is the check that the two writers agree. If it fails on key order rather than on which keys are present, read what `recipeFacts` compares before reordering anything.

### The tests: one trap

*"appends nothing on a solo recipe either"* (`packages/setup/unit/project-list.test.ts:257-263`) builds its start from `firstRunText({}, { mode: 'solo' })` and asserts `keyIn(start, ['mode'])` is null.

After the fix, that start contains `mode: solo`. If you only flip the assertion, the test is left covering *"a re-run on `mode: solo` writes nothing"*. The case the ticket's *Watch out* is about, a re-run on a recipe with **no** `mode:` key, would then have no test.

Keep both cases:

- **Keep the existing test** with the assertion flipped to `'solo'`. It covers the re-run on a recipe that already says `mode: solo`.
- **Add a test whose start has the `mode` key removed.** Produce it with the same draft/`RecipeChange` machinery the file already uses, setting `{ path: ['mode'], value: undefined }`. Do not hand-write a YAML fixture. Then assert that `pending` is `[]` and the mode entry has `wrote: false`.

At `project-list.test.ts:290-296`, the expectations become `wrote: true` and `view.get(['mode']) === 'solo'`.

Any other test that snapshots a whole fresh solo recipe gains one line. Update it.

### The page

Replace the sentence at `apps/board/src/app/p/[project]/recipe/page.tsx:122` with the ticket's wording, and keep `mode:` as code.

`apps/board/unit/recipe-mode-card.test.tsx` renders `ModeCard`, but today nothing in it reads this sentence (none of its `it(` names mention it, lines 8–56). Add a case there with a recipe that has no `mode`. It should assert the new sentence and assert that the text has no `0.16`.

### ADR

This is consistent with ADR 0130 §1 (`doc/decisions/0130-a-project-is-solo-or-team.md:35-37`). An unnamed recipe still runs as solo. The ticket only stops setup from producing unnamed recipes, so no superseding file is needed.

### Checks

Everything here can be checked with unit tests (`pnpm test`, `pnpm typecheck`). Nothing depends on `pnpm test:integration`.
