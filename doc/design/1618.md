## Design note for #1618: rewording the last setup question and the empty `checks` row

This change only replaces text. Nothing in it reads, writes, retries or restarts anything, so none of the edge cases apply. Three decisions are not settled by the ticket. They are below, followed by the tests the change will break.

### 1. The fallback when there is no base branch stays, in the new wording

`askRegister` builds its `lands` clause with `input.base || 'the base branch'` (`apps/cli/src/project-askers.ts:402`). The parameter's doc comment says *"The branch an attempt lands on; empty where the recipe names none."* (`:396`).

Keep the fallback inside the new sentence: `each change lands on ${input.base || 'the base branch'} without anyone approving it`. The joined form is `` `no checks run on a change before review, and ${lands}` ``, and every form ends `` `${asks} — add this project anyway?` ``. Keep the three-way ternary at `:403-408` as it is and change only the literals.

Leave these alone, as the ticket's Edges say: `name: 'registering with these defaults'`, the `flag:` text at `:410-411`, and the function name `askRegister`.

### 2. The card and the board keep two copies of the text; don't share a constant

The phrase appears twice in source today:
- the card: `packages/setup/src/project-list.ts:1498`
- the board: `apps/board/src/app/setup/repository/read/setup-form.tsx:331`

ADR 0125 §2 (*"Two inputs, no copy"*) would suggest exporting one constant from `@lingtai/setup` and importing it in the board. Don't do that in this ticket. `setup-form.tsx` starts with `'use client'` (`:1`) and imports only a **type** from `@lingtai/setup` (`:10`, `import type { SetupForm as Answers }`). A value import would pull that package's module graph into the client bundle. The only check that catches a server-only import reaching a `"use client"` graph is `apps/release/integration/build.test.ts`, which runs after the merge (CLAUDE.md, #230). Nothing in the pass could verify that refactor.

So change both literals to `'none — no checks run on a change before review'`. Tests on each side hold them equal (section 3). This does not contradict 0125: no question is copied, only the display text the board already duplicated. Moving the text into the module is a follow-up, not this ticket.

### 3. Tests

**Unit tests for the prompt (new).** Nothing asserts `askRegister`'s prompt text today. `grep -rn "register anyway"` over the unit tests finds only the regexes in `apps/cli/unit/add.test.ts:170` and `apps/cli/unit/recipe-flow.test.ts:68`, and both only route answers. Add the three cases to `recipe-flow.test.ts`, using the same `terminal((prompt) => …)` harness as `:66-69`, which records each prompt it is asked. Assert the last prompt with `toBe` on the whole sentence, not `toMatch`. The flags that select each case come from `packages/setup/src/project-list.ts:1958`:
- `unseenUnattended` is set when `mode !== 'team'`, the landing is unattended, and no `--land` flag is given.
- `unseenEmptyBuild` is set by an empty build with no `--build`.

`run({ flags: { mode: 'solo', install: 'none' } })` at `:61` already reaches `register`. Vary `buildFlags` and `land` from there to get each single-half case.

**Existing regexes.** Change both regexes to `/add this project anyway\?/`:
- `recipe-flow.test.ts:68`: if left unchanged, the regex stops matching, the stub answers `''`, the fallback takes `yes`, and the test fails on `refused`. That failure is loud, but fix the regex rather than the expectation.
- `add.test.ts:170`.

**Card side.** `apps/cli/unit/init-golden.fixture.json:6` contains `checks                      none — nothing checks a diff before review`. Replace only that phrase. Keep the column padding byte for byte. Its `approve` line, `an attempt lands with no one asking`, stays (`project-list.ts:1716` is out of scope).

**Board side.** `apps/board/unit/setup-form.test.tsx` renders the form, but no test there asserts the empty-checks text (`grep` finds only an `it` title at `:89`). Add one case that renders with no ticked checks and expects exactly `none — no checks run on a change before review`.

**Test titles.** The `it` titles in `packages/setup/unit/project-list.test.ts:1389` and the comment at `:1433` say *nothing checks a diff*. They are outside the Done-when grep (`*/src` only), but rename them so the old words don't come back through copy-paste. Their assertions are about *whether* the question is asked, not its words, so they stay.

### Verification

Every check runs in the unit half:
- `pnpm typecheck`
- `HOME=/nonexistent pnpm test`
- `pnpm fmt:check`
- the Done-when grep

Nothing here relies on `pnpm test:integration`.
