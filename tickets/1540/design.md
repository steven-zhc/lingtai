Copilot and antigravity are left out of both questions by one filter, and the ticket already decides most of the fix. This note covers the four places where the code does not line up with how the ticket describes it: the terminal's offer, the `runtime.agent` write condition, the copilot-only refusal, and the leftover check.

# Design — #1540, two lists in `@lingtai/setup`

## 1. One function returns both lists and their reasons, and the terminal calls it too

Today `offeredRuntimes` is called in five places, each passing the raw probe and nothing else:
- the writer entry (`packages/setup/src/project-list.ts:942`, `:951`, `:959`);
- the reviewer entry (`:1035`, `:1044`, `:1055`);
- the terminal's offers (`apps/cli/src/project-askers.ts:181`, `:198`).

Its comment gives the reason for having one function: *"The one filter, so what a question shows and what its check accepts cannot drift"* (`propose-setup.ts:102-103`).

The writer list needs one more input, the recipe in force's `sandbox.required`. Only `project-list.ts` can read it: `startResolved` is module-private (`project-list.ts:287`). If the terminal asker computed its own list, it would offer antigravity under `required: true` while `validate` refused it. That is exactly the drift the comment warns against.

Shape:
- **In `propose-setup.ts`, one pure function** taking `(runtimes, { sandboxRequired })` and returning three things:
  - `writer` — the writer list;
  - `reviewer` — today's `offeredRuntimes`;
  - `notOffered` — the reason for each signed-in runtime missing from either list, keyed by id.
  
  Build the one log line, the refusal in `runtimeRefusal` and the copilot-only refusal from `notOffered`, so the three sentences cannot disagree.
- **In `project-list.ts`, one exported reader** taking `ProjectContext` that:
  - calls `readRuntimes(ctx)`;
  - reads `startResolved(ctx)?.recipe.sandbox?.required === true` (the same test as `:1181`);
  - returns the function's result, or the probe's `refused`.
- **Every caller uses that reader**: the writer and reviewer entries, and `project-askers.ts:177-205` through `d.ctx`. `offered:` at `:181` becomes `.writer` and at `:198` becomes `.reviewer`. Nothing in `apps/cli` reads `sandbox` itself.
- **Antigravity uses the unsandboxable test, not the implement-only one.** Exclude it with `isUnsandboxableRuntime` (`packages/domain/src/events.ts:152`). That is the predicate the resolve uses (`packages/recipe/src/recipe.ts:3595-3601`, *"Per agent, not per host … Unrequired, it runs unsandboxed"*).

## 2. The `runtime.agent` write: compare against a target, not the answer

Today the field is written when `answer !== before || atStart(ctx, ['runtime','agent']) === null`, and the value written is `answer` (`project-list.ts:968-970`). With a copilot answer:

1. Work out `target`: the first runtime of the reviewer list when `isImplementOnlyAgent(answer)`, otherwise `answer`.
2. Write `target` when any of these holds:
   - the writer changed and the existing `runtime.agent` differs from `target`;
   - `runtime.agent` is absent;
   - **the existing `runtime.agent` is itself implement-only** — this is the ticket's repair edge, which today's condition misses when the writer is kept.

In the common cases:
- **claude-code → copilot:** nothing is written, because `runtime.agent` already reads `claude-code`.
- **A kept copilot beside a valid `runtime.agent`:** nothing is written, as the comment at `:966-967` asks (*"A hand-set one beside an unchanged writer is kept"*).

The rest of `write` already keys on `answer`, and that is correct for copilot:
- the turns check (`:973-980`), because it describes the runtime that runs at `implement`;
- the `steps.implement` edit (`:982-991`);
- the `discuss.agent` fallback (`:994-1001`).

Leave them alone.

## 3. Copilot alone: a second refusal after the existing one

`inForce` refuses when `offeredRuntimes(runtimes).length === 0` (`:942-944`), with `noRuntimesSignedInRefusal`. That sentence begins *"no agent runtime is signed in on this machine"* (`project-checks.ts:37`), which is false when copilot is signed in. Make it two checks, in this order:

1. **Writer list empty:** today's refusal, unchanged.
2. **Writer list not empty but reviewer list empty:** the ticket's sentence (*copilot runs only at `implement`; a project also needs `claude-code` or `codex` signed in …*), `fatal: true`, before the writer question.

The second check also applies to a rerun whose kept writer is copilot. The kept rule (#1473) lets copilot through the writer's `validate`, but no `runtime.agent` could still be written that resolves.

The one log line goes after the `whyMissing` loop at `:941` and before these checks, and only when `notOffered` is non-empty. If the run is refused, the person still reads which runtimes were left out and why.

## 4. `runtimeRefusal` takes the reasons and checks them before `whyMissing`

Add an optional `notOffered` to its argument and check it between `kept` and `found` (`project-checks.ts:60-67`). A signed-in runtime missing from the list then gets its reason plus the choice list, and never `whyMissing`. That fixes `--agent antigravity` under a required sandbox, and `--reviewer copilot`, which today prints *"installed but does not start"* (`runtimes.ts:61`).

`kept` stays ahead of the reasons, as #1473 has it. The ticket's Edges do not cover a rerun that keeps antigravity under `required: true`: that recipe is already refused by every resolve (`recipe.ts:3597`), and setup does not try to repair it.

## 5. The reviewer default, and `leftoverRefusal`

**The default.** `systemDefault` at `:1036` falls back to `ctx.answers.writer`. Make it, in order: the first of the reviewer list other than the writer, else the first of the reviewer list, else `'none'`. The second option only matters for a copilot writer. With a claude-code writer and nothing else signed in it gives `claude-code`, as today.

**The leftover check.** `leftoverRefusal` keeps the reviewer list as its `signedIn` (`:1084`), as the ticket says. The paths the ticket covers do not reach it with copilot:
- Writer changed to copilot: the first `agent:` at `implement` is `editedInPlace` (`:1067`), and the followed judge is excluded (`:1074-1078`).
- Writer kept as copilot: copilot is in `keptRuntimes` (`:1080`).

A second, hand-written `agent: copilot` at `implement` with copilot signed in would get the leftover log line *"which is not signed in here — it is the recipe's own, kept as written"* (`project-checks.ts:115-117`). That is wrong, but it is cosmetic and nothing is refused. Leave it, and do not widen `signedIn` to fix it: a copilot `agent:` at any other step, or a copilot `judge:`, must still be refused (`recipe.ts:3589-3594`).

## 6. The findings row

The `diff` callback (`project-list.ts:1557-1562`) returns `` `${before.judge ?? 'none'} → no agent judge` `` when `value.judge === null`. Otherwise it is unchanged. The `null → runtime` direction (copilot back to claude-code) keeps *"go back to the writer (none → claude-code) …"*, which is true from then on. The first-run text (`:1553`) already reads *no agent judge*.

## Tests

Everything below runs in the unit half; nothing here needs `pnpm test:integration`.

**`packages/setup/unit/project-list.test.ts`** covers every Done-when line, including that *the written recipe resolves*: resolve the written text with `resolveRecipe` in the test itself. That is the unit-level claim standing in for a pass refusing the recipe at `stage: "recipe"`.

**The pure function**, with no context, covers:
- each sandbox state;
- copilot alone;
- an empty probe;
- the line's wording.

**The terminal asker** gets one test that the writer prompt's `offered` equals the entry's list under `required: true`. This is the drift §1 exists to prevent.

**`apps/cli/unit/init-golden.test.ts`**: add a copilot-signed-in fixture. Today's fixtures should not change text unless one already has copilot or antigravity signed in. Any change in another fixture is a regression, not something to re-pin.
