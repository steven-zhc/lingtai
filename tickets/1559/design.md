## Design note — #1559: refuse team → solo at the mode question

### The one thing the ticket gets wrong: the mode asker never sees `validate`

The ticket says *"a `validate` refusal already re-asks at a terminal (`question.ts:184–188`), so no new prompt behaviour is needed."* That is true of `questionEffect`. It is not true of the mode question, because the entry's `validate` never reaches it today:

- When there is a terminal, the runner gives the asker `validate: (a) => validateAnswer(a)` (`packages/setup/src/setup-list.ts:388`). After the asker returns, it takes the answer without checking it again: `answer = normalized(q, got.answer)` (`setup-list.ts:401`).
- The mode asker drops that `validate`: `mode: (d) => askMode(world, { given: null, kept: d.kept, current: currentOf(d) as Mode | null })` (`apps/cli/src/project-askers.ts:122–125`). The limit askers do pass it on (`keepLimit`, `project-askers.ts:113–119`: `validate: d.question.validate`).
- `askMode` takes no `validate` at all. It hands `questionEffect` only `choices: ['team', 'solo']` (`apps/cli/src/team.ts:35–50`).

So a new `validate` on the `mode` entry would refuse `--mode solo` and the no-terminal default path (`setup-list.ts:342–344`, `:378–380`). **At a terminal it would never run**, and the person would still read the refusal after the Claude token. The change therefore needs two more pieces:

1. `askMode` accepts an optional `validate` and passes it to `questionEffect`. `accept` runs `choices` first and `validate` second (`question.ts:147–153`), and a refusal is logged and asked again (`question.ts:196–198`).
2. `projectAskers(world).mode` passes `validate: d.question.validate`, as `keepLimit` does.

`askPersonal` already has this shape (`team.ts:73–74`: *"More to refuse on, for a caller that can read the repository"*), so follow it.

### The port: raw PRs, not a verdict

Add a **required** port to `ProjectPorts` (`packages/setup/src/project-list.ts:218`), next to `history`, with the same shape:

```ts
/** The project's PRs, for team → solo (0130 §1). Read only when a team recipe is answered solo. */
prs: (project: string) => Effect.Effect<readonly PrState[], unknown>
```

It returns `PrState[]`, not a sentence. The rule (`isOpen` / `draftIn` / `modeSwitchMessage`) is already written twice: `change.ts:179–191` and `first-project.ts:798–803`. A port that returned the verdict would put a third copy in `apps/cli`, where `packages/setup` tests cannot reach it.

- Add a pure helper next to `modeSwitchMessage` in `packages/project/src/change.ts`: `modeSwitchRefusal(personal, prs): string | null`.
- Point `changeRecipe` and `first-project.ts` at that helper. Their checks stay where they are; only the three lines that build the decision move.
- The entry calls the same helper. The rule then lives in one place, and the fake port is `() => Effect.succeed([])`.

**Required, not optional.** If the port were optional and someone forgot to wire it, there would be no early refusal and no test would notice, because the write-time guard would cover for it. Making it required means `tsc` names every place that builds `ProjectPorts`. There are two live sites and two test helpers (`rg ': ProjectPorts ='`):

- `apps/cli/src/add-github.ts:548`: `prs: (p) => defaultStore().pipe(Effect.flatMap((s) => listPrs(p, s)))`. `add-github.ts` has no store of its own.
- `apps/cli/src/first-project.ts:670` (`localPorts`): the same, but over `world.store ?? defaultStore()`, as `first-project.ts:792` does, so a test's store is the one read.
- The `ports()` helpers in `packages/setup/unit/project-list.test.ts:49` and `packages/setup/unit/project-preview.test.ts:31` each get `prs: () => Effect.succeed([])`.

`init` goes through `first-project.ts`, and the board's `add-from-page.ts` builds no `ProjectPorts`. So these two live sites are all of them; check with `rg ProjectPorts` after the change.

### The entry's `validate`

`mode.validate` (`project-list.ts:704`) becomes `(answer, ctx) => …`:

- Run `choice('team', 'solo')` first.
- Then read the PRs **only if** `rerun(ctx) && atStart(ctx, ['mode']) === 'team' && answer === 'solo'`. Use the start recipe, not the answers, because that is what `change.ts:179` compares (`isTeamSource(current)`). Solo → team, team → team and first runs never call the port, and that is what the *never calls the port* test asserts.
- The personal branch is `text(atStart(ctx, ['branch', 'personal'])) ?? 'main'`, the same fallback as `personalOf` (`change.ts:66–76`).
- Wrap the call in `portCause(() => ctx.ports.prs(ctx.ports.project))`. `listPrs` can die where a promise threw (see `port-cause.ts`'s comment), so this is needed. Map a failure to `` `could not read the PRs of ${ctx.ports.project} — ${errorText(error)}. ${ctx.kept}` ``, the same words as `first-project.ts:795`.
- On success, return `modeSwitchRefusal(...)`, plus `. ${ctx.kept}` when it is not null.

Leave `write` (`project-list.ts:705–718`) alone.

The preview fork never walks `mode`: the prefix ends at the `defaults` switch, and the preview list is filtered to entries after it (`project-preview.ts:27–32`). So the PRs are read once per answer, never a second time inside the preview.

### Tests, and where each lives

- **`packages/setup/unit/project-list.test.ts`** (through `walk`): the team start recipe, plus `prs` reporting one PR whose `draft` holds a ticket.
  - `--mode solo` refuses with the `modeSwitchMessage` sentence. `failedId` / the last entry is `mode`, and no later asker in `askers` is called (make them throw).
  - A failing `prs` refuses with *could not read the PRs of acme*.
  - With a `prs` that counts its calls, a solo start answered `team` and a first run answered `solo` both leave the count at 0.
- **`apps/cli/unit`**: the re-ask. This cannot be shown in `packages/setup`, because the fake askers there are where the re-asking happens. Call `projectAskers(world).mode` with a scripted `QuestionWorld` that answers `solo`, then `team`, and a decision whose `question.validate` refuses `solo`. Assert that `ask` was called twice, that the refusal was logged between the two calls, and that the answer is `team`. This test is what stands in for the visual check.
- `first-project.ts` and `changeRecipe` keep their own tests unchanged. Since both now call `modeSwitchRefusal`, those tests also cover the helper.

### Checks

- Nothing here is `async` or `Effect.run*`, so `effect-ratchet.baseline.json` does not move.
- No part of this needs `pnpm test:integration`. `listPrs` against a real store is already covered by `changeRecipe`'s existing tests, and the two new code paths are covered by the unit tests above.
- The *reads the reason right under the question* check is the operator's, at a terminal. The `apps/cli` re-ask test is the unit-level claim that stands in for it.
