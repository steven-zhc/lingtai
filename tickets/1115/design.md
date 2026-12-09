# Design note: #1115

## What the worktree says that the ticket does not

- **Four `Context.empty()` runs are left in counted `src/`, not one.** `rg -n "Context.empty()\|Context.make(" apps/cli/src packages/*/src` finds:
  - `packages/daemon/src/guard.ts:153`, which the ticket names;
  - `apps/cli/src/triage.ts:140`, `Effect.runSyncWith(Context.empty())(enqueue(…)).added`;
  - `apps/cli/src/service.ts:110` (`runForkWith`) and `:111` (`runPromiseWith`), inside `keepAsked`. Its comment, `:100-103`, says *"A root fiber with no services … CLI-08b forks `keepAskedLoop` in its own scope and deletes this"*. CLI-08b has not landed.

  With only the guard deleted, the new rule takes `apps/cli` from 1 run to 4, and the baseline cannot be raised. **All three `apps/cli` sites are removed here**, which keeps `apps/cli` at 14 and 1 as *Want* says. Each is a small change, below.
- **`work-loop.ts:387` must stay uncounted.** It reads `let services: Context.Context<never> = Context.empty()`, and `:591` reassigns it from `yield* Effect.context<never>()`. The rule follows a `const` initializer only (*Fix* says `const`), so this `let` is not counted and `packages/daemon` reads 0. Give it a not-counted unit case: a `let` bound to `Context.empty()` and later run.
- **`lockedBy` has no production caller left.** CLI-13 and the rows after it moved every port: `daemon.ts:600`, `:662`, `:729`, `:794` and `run.ts:166` all use `lockedEffect`. Its only callers are three daemon unit tests: `project-lock.test.ts:41`, `:47`; `guard-account.test.ts:88`; `guard-ceiling.test.ts:96`, `:113`. So the *Watch out* about ports does not apply. Delete `lockedBy`.
- **`inSpan` has no caller left.** `rg '\binSpan\b'` outside `spans.ts` finds nothing, so #1080 is done. Delete it.
- **`installTracing` here means the conductor's face.** It is `packages/conductor/src/telemetry.ts:233`, listed in `effect-ratchet.faces.json:326-331`. The board does not call it: `apps/board/src/instrumentation.ts:8` imports the board's own `installTracing` from `apps/board/src/lib/telemetry.ts:175`, a different function. Delete the conductor face and its faces entry. The ratchet reds an entry whose function is gone, so the entry has to go in the same commit. Its two test callers change to `Effect.runPromise(installTracingEffect(…))`:
  - `packages/conductor/unit/trace-an-attempt.test.ts:38`, `:55`;
  - `packages/conductor/unit/status-flows-up-through-bridged-spans.test.ts:22`.

## Order of work

1. Add the rule and run `pnpm test`. Expect red on exactly `packages/daemon` 1 (`guard.ts:153`) and `apps/cli` 4 (`triage.ts:140`, `service.ts:110`, `:111`). Any other hit is a false positive in the rule, or a site this note missed. Do not touch the baseline.
2. Delete the sites until both packages are back at their baseline numbers.

## The rule, in `count()`

- **Where it looks.** Today `visit` drops any `*With` property through `RUN` (`effect-ratchet.test.ts:70`). Keep `RUN` as it is, and add `RUN_WITH = /^run[A-Z]\w*With$/`. When a property access on an `effects` name matches `RUN_WITH`, look at its parent:
  - If the parent is a `CallExpression` with the access as its callee, it is counted when `arguments[0]` is an empty context.
  - The curried form `Effect.runPromiseWith(Context.empty())(e)` is covered, because the inner call is the one inspected.
  - Record the hit at the property access, as today, so `pos`/`line` match the existing hits.

  Also handle bare named imports of `run*With` from `effect/Effect`. `importsOf` (`:105`) only puts names matching `RUN` into `bare`, so keep a second map for the `*With` names.
- **What counts as an empty context.**
  - First unwrap `ParenthesizedExpression`, `AsExpression`, `SatisfiesExpression`, `NonNullExpression` and `TypeAssertion`.
  - It is then a call `X.empty()` or `X.make(…)`, where `X` is `Context` imported from `'effect'` or a namespace or default import of `'effect/Context'`. Extend `importsOf` the same way it already finds `Effect`.
  - Or it is an identifier with a top-level or nested `const` declaration of that name in the same file whose initializer, unwrapped, is such a call. Shadowing is ignored: a false positive there is a rename, not a hidden run.
- **Across files.** `count(name, text)` keeps its signature for the existing tests and takes an optional third argument: the empty-context names exported by every counted file. The test's walk builds it in a first pass, with an exported `const` whose initializer is an empty context, plus `export { x }` of such a `const`. Resolution:
  - A relative specifier is resolved against the importer's directory.
  - An `@lingtai/<pkg>` or `@lingtai/<pkg>/<sub>` specifier matches if *any* counted file under that package's `src/` exports the name as an empty context. This trades exactness for not walking `package.json` `exports` and `index.ts` re-exports.
  - No such export exists today. The unit case builds one: two files, and the third argument.
- **Not counted.** An argument that is an identifier with no `const` initializer: a parameter, `ports.services` (`apps/cli/src/daemon.ts:226`), or a `let`. Also anything bound from `yield* Effect.context()`, directly or under a ternary. `schedule.ts:179` reads `const runtime = options.slots ? yield* Effect.context<Repo | AgentHost>() : undefined`, and `:295` runs `runtime!`. The unit cases are the ticket's list plus the `let` case above.
- **Doc comments.** Rewrite `RUN`'s doc comment (`:63-69`) to say that a `*With` run is counted when its context is empty, and why.

## Each site

**`packages/daemon/src/guard.ts`**
- Delete `run` (`:152-153`) and `lockedBy` (`:170-178`), and the `Context` import if nothing else uses it.
- Reword `:22`, and `lockedEffect`'s doc, which opens *"`lockedBy` as an Effect"* (`:181`). Remove `lockedBy` from `packages/daemon/src/index.ts:129`.
- The three test files call `Effect.runPromise(lockedEffect(guard)(project))`. They keep their expected sentences. `lockedEffect` uses `catchCause` (`:190-194`), so a failed read still answers `lockFailure`.
- `guard-ceiling.test.ts:96`/`:113` and `guard-account.test.ts:88` are the *Done when* unit test through the Effect form. `apps/cli/unit/conduct-locked.test.ts:185` covers it too. No new test file.

**`apps/cli/src/triage.ts:135-141`**
- `enqueueTriage` is called only from unit tests: `triage-catch-up.test.ts:198-204`, `triage.test.ts:1315-1321`, `triage-trigger.test.ts:137-208`.
- Export `enqueue` (`:89`) as `enqueueTriage`, now returning the Effect, and delete the sync face. The tests call `Effect.runSync(enqueueTriage(key, run, log)).added`; tests are not counted.
- `enqueue` already needs no services, as the `Context.empty()` it runs under today shows.

**`apps/cli/src/service.ts:105-112`**
- `keepAsked` takes the caller's services as a parameter and runs `Effect.runForkWith(services)` and `Effect.runPromiseWith(services)`.
- The one call is `:1488`, inside an `Effect.gen`. It binds `const services = yield* Effect.context<never>()` and passes it.
- This is the root fiber it is today, with the same lifetime and interruption. `tickets/1096/design.md:21` leaves making it a child to CLI-08b, and this note does not take that over.
- Reword `:100-103` to say it now carries the caller's services and that CLI-08b still owns the scope.

**`apps/cli/src/tracing.ts`**
- `startTracing(from = process.env): Effect<void>`, and it never fails. Build it as follows:
  - `Effect.suspend`: when `started` is already true, return `Effect.void`. Otherwise set `started` at run time, never when the Effect is built.
  - Load the module with `Effect.tryPromise(() => import('@lingtai/conductor/telemetry'))`. The import stays dynamic: the comment at `:11-13` is the reason it exists.
  - Then `telemetry.installTracingEffect(from)`.
  - Then `Effect.catchCause` to `installed = undefined`. That matches today's rejection handler (`:28-31`), which a defect from `runPromise` also reaches.
- `flushTracing: Effect<void>`, with no parameters, so either a constant or a thunk. With nothing installed it is `Effect.void`. Otherwise it is `Effect.promise(() => installed.flush())`, then the same for `shutdown()`.
  - `Effect.promise` keeps today's behaviour: a rejection reaches the caller as a defect, as `Effect.promise(() => flushTracing())` does now.
  - Do not change `Tracing`'s promise-shaped `flush`/`shutdown` (`telemetry.ts:226-227`). That is CLOSE-790b/c's faces sweep.
- The callers yield these directly: `daemon.ts:398`, `:839` and `run.ts:749`, `:751`.
- Delete the comment at `:17`.

**`packages/actions/src/spans.ts`**
- Delete `inSpan` (`:54-87`), with its `:70-71` comment.
- `sinkOf`, `newSink` and `withSink` may be left without a user. Lint names them, so delete them only if nothing else uses them, `inSpanEffect` included.

**Comments the *Done when* grep finds that are not dodges.** `apps/cli/src/question.ts:52` and `apps/cli/src/approve.ts:76` both say *"the ratchet does not count"* about runs that carry the caller's own services: `question.ts` has `const ctx = yield* Effect.context<R>()`, and `approve.ts:77` the same. Reword both to say *carries the caller's services*. The code does not change.

## Edges this adds to the ticket's

- **`keepAsked` with the caller's services rather than none.** `keepAskedLoop`'s Effects need no services (`tickets/1096/design.md:19`), so behaviour is the same. Spans from the loop now parent under the command's tracer, which is the point of carrying services (#791). No span is added.
- **`startTracing` interrupted mid-import.** `started` is already true, so nothing is installed and nothing retries. Today a dropped promise behaves the same way.
- **What settles it in the log:** nothing is appended differently. `ConductorStarted` and the pass events are untouched, and every claim here is checked by the unit half.

## Checks

- `pnpm typecheck`, `HOME=/nonexistent pnpm test`, `pnpm lint` and `pnpm fmt:check`.
- `effect-ratchet.baseline.json` should not need an edit. If a number comes out *lower*, lower it in this commit. Never raise one.
