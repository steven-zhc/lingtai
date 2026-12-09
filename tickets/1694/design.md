# #1694 design note: rename `scripts` to `cases`

Almost all of this is a mechanical rename, and the ticket's own Evidence list says where each piece is. The one part that is not mechanical is how two old shapes are read: the attempt already in the log, and the recipe a person wrote. Done naively, that part breaks the #1647 guard instead of keeping it.

## The trap: the guard parses the old event with the new schema

The guard reads the attempt's first `StepsResolved` and runs it through the live recipe schema:

```ts
// packages/conductor/src/conduct.ts:2529-2532
const parsed = VerifyBlock.safeParse(raw)
return (attemptVerify = parsed.success
  ? { scripts: parsed.data.scripts ?? DEFAULT_SCRIPTS }
  : ('unreadable' as const))
```

`VerifyBlock` is a `z.strictObject` (`packages/recipe/src/verify-block.ts:81-86`). Suppose `scripts` is removed from it, or refused inside its `superRefine`. Then every `StepsResolved` recorded before this lands stops parsing. The guard answers `'unreadable'` (`conduct.ts:2543`), and `withScriptCheck` turns that into `AgentFailed` with *"could not list the changed files, so the acceptance script was not checked"* (`packages/domain/src/implement-outcome.ts:314-315`). So the attempt does keep a guard, but the guard fails every `implement` it runs for a reason that is not true.

The ticket says `cases ?? scripts ?? DEFAULT_CASES`. That is only true if the old event never goes through the new schema. So:

- **Pull the attempt's reader out into a pure function in `packages/recipe`**, for example `casesOfRecordedVerify(raw: unknown)`. It reads `cases`, then `scripts`, from the raw recorded object and puts whichever it finds through the same path and `{{issue}}` checks `VerifyBlock` uses (`verify-block.ts:88-99`). It answers `{ cases }`, `null` (no block), or `'unreadable'`.
- `conduct.ts` calls that function where it now calls `VerifyBlock.safeParse`.
- This is the only code that knows the word `scripts` as a key, as the ticket's first edge asks. Its doc comment says why: the log is append-only, and #1647's attempts recorded `scripts`.
- `environments`/`example` in the recorded block are not the guard's business. It only ever used `scripts` (`conduct.ts:2531`). So a recorded block whose environments would fail today's schema should not make the guard unreadable either. Today it does; after this change it won't. That is a small side effect worth knowing about.

Which key an attempt actually recorded is settled by the log, not by this note: look at `StepsResolved.data.recipe.verify` on the attempt's stream. The reader has to handle `scripts`, `cases`, both, and neither.

**Unit-level check, since the conductor path is integration:** unit tests on the extracted function.
- `{ scripts: 'e2e/tickets/{{issue}}.md' }` → that path
- `{ cases: … }` → that path
- `{ cases, scripts }` → `cases` wins
- `{}` → `DEFAULT_CASES`
- `{ scripts: '../x' }` → `'unreadable'`
- `{ scripts: 'x', environments: <anything> }` → `'x'`, not `'unreadable'`

## The refusal goes before the parse, in both resolvers

Two things go wrong if the refusal of `verify.scripts` is left to the schema:

- **Removing `scripts` from `VerifyBlock` alone:** zod's strict parse refuses it as an unrecognized key, which does not name `cases`.
- **Keeping it in the schema and refusing it in `superRefine`:** the old name stays in the `Recipe` type, which `retiredLimits` was written to avoid: *"Checked on the raw file rather than in the schema so the old names never appear in the `Recipe` type: a reader still writing `limits.rounds` fails typecheck instead of compiling against `undefined`"* (`packages/recipe/src/resolve.ts:617-621`).

So:

- `VerifyBlock` declares `cases` and not `scripts`. The two `superRefine` messages say `cases:`, and *"every ticket would share one cases file"*.
- Add a `retiredVerifyScripts(raw)` beside `retiredTier`/`retiredLimits` (`resolve.ts:597`, `:625`). It returns one sentence: `verify.scripts: write \`verify.cases\` …`. If the path is not the old default, include it, so the person can copy it across. Lingtai does not rewrite the file (`resolve.ts:594-595`).
- Add it to **both** lists that build `retired`: `resolve.ts:293` and `packages/recipe/src/declared.ts:95`. The second is easy to miss, and without it `declared.ts` would fall through to the generic strict-object message at `:98-104`.
- A recipe with both `scripts:` and `cases:` is still refused. It still names `scripts`.

**Unit check:** with `verify: { scripts: 'e2e/tickets/{{issue}}.md' }`, both resolvers throw `RecipeInvalidError`, and the message contains `verify.cases`.

## The rest is the rename, with one boundary

- `DEFAULT_SCRIPTS` → `DEFAULT_CASES = 'e2e/cases/{{issue}}.md'`.
- `verifyOf` returns `cases` (`packages/recipe/src/settings.ts:208-218`).
- `AcceptancePortDeps.scripts` → `cases`.
- The `no-cases` fence, the commit subject, and the CLI's `verify run <cases>`.

Let the compiler find the callers once the type changes, rather than working from the ticket's line list.

The boundary is the ticket's own: **anything typed by an event schema keeps its name**. That covers `why: 'no-script'` and `scriptPath` (`packages/domain/src/action.ts:39-40`), and any type that only mirrors them. Internal names that are not event-facing move with the rename, so the word stays in one place. That includes `ScriptCheck`, `withScriptCheck`, `acceptanceScriptCheck` and `attemptVerify`'s field.

Two messages are not in the ticket's list but are seen by an agent, so they move too:
- the `Unreadable` sentence at `implement-outcome.ts:315` (*"…so the acceptance cases were not checked"*)
- `withScriptCheck`'s doc comment (`:300-303`)

On the acceptance side, `declinedReasonOfAnswer` only recognizes the `no-cases` fence. A `no-script` fence then falls through to the existing parse failure (`acceptance-action.ts:344-359`), so nothing new is written for it. Give it one unit test: an answer that is only a `no-script` fence is a parse failure, not a decline.

Moving `e2e/tickets/1547.md` to `tickets/1547/cases.md` is a `git mv` and nothing else. Its contents already use `given:`/`do:`/`check:` and do not name the folder.

## ADR

There is no conflict. 0132 §1, §7 and §8 already say *cases*, and §7's *"a recipe edited mid-attempt does not move them"* is what the legacy reader above keeps true. Nothing here needs a superseding file.
