---

# #2002: shape

## Where each piece goes

**1. The question says it, and only two callers set it.** Add an optional field to the question in `Model.ask` (`packages/verify/src/ports.ts:52-61`). For example `misfit?: 'end'`; absent means today's behaviour. Two places set it:
- the runner's `call` (`packages/verify/src/run.ts:390`). Every step's `ask` (`:413`) and both `shoot` calls go through it, so `do:`/`check:`/`align:`/`space:`, `look:` and `taken-when:` are all covered from this one line;
- the seed's params call (`packages/verify/src/seed-loop.ts:313`).

Leave it off three calls, which keep the command's own retry:
- `translateMissing` (`translation.ts:624`);
- `seed run`'s chooser (`apps/cli/src/verify-seed.ts:552`);
- the machine's probe (`apps/cli/src/verify-machine.ts:218`).

The ticket names none of these three. The probe asks for `{ok: true}` before anything runs, so ending it early saves nothing.

**2. `runtimeModel` maps the field to `onMisfit`** (`apps/cli/src/verify.ts:133`, the `run` request). The rule is: `q.misfit === 'end' ? (q.read !== undefined ? 'end' : 'repair') : undefined`.

The `read` half is required because of the refusal check at `:157`: *"A refused Read leaves an answer that is not about the file: it is no answer at all."* That check reads `o.deniedTools`, and a repaired answer comes from `kill({ ...stoppedWith(null), structured: fixed.value })` (`packages/agent/src/claude-code.ts:701`). That is a stop, so the receipt's `permission_denials` (`:769`) is never parsed. A repair on a read call would therefore skip the refusal check.

`runtimeModel` never loops. Three wrappers pass `q` through unchanged: `verify.ts:638`, `verify-machine.ts:420` and `verify-seed.ts:675`. So the field reaches `runtimeModel` with no further edits. Confirm each one still spreads `q` after your change.

**3. `ModelAnswer.misfit`.** Make it an optional `misfit?: boolean` on `ModelAnswer` (`ports.ts:44`). Optional means every fake `ModelAnswer` in `run.test.ts`, `seed-loop.test.ts`, `translation.test.ts`, `verify-machine.test.ts` and `verify-seed.test.ts` keeps compiling, and absent reads as "not a misfit".

`runtimeModel` sets it from `o.failure?.kind === 'no-structured-answer'`, a structured kind. It must not split the `failure` string the way `unavailableOf` does (`verify-machine.ts:103`). Set it whatever the question asked. `no-structured-answer` also comes from `error_max_structured_output_retries` (`claude-code.ts:401-405`) on calls that did not ask to end, but only the two callers below read the field.

Three cases are not misfits:
- the answers `verify-machine.ts` makes up when the project is locked or a call is unavailable (`:409`, `:417`). These carry no `misfit`, so a lock never buys a second call;
- the refused-path answer at `verify.ts:123`;
- the refused-Read answer at `verify.ts:157`. It has `failure: permission-denied…` and `o.failure === null`, so `misfit` is false. This is the ticket's "any other failure is not asked again".

**4. The retry for `look:` and `taken-when:` lives in `shoot`, not in its two callers.** `shoot` (`run.ts:419`) owns the screenshot. Taking it once and asking twice means `look`'s `screenshotPath`/`screenshotSource` (`:480`) still names the one file both calls read. A second screenshot would be a second observation and a second stash, and the step's evidence would have to choose between them.

`shoot` gains a parameter `again: () => boolean`, checked only after a misfit:
- `lookStep` passes `() => !deps.signal.aborted`;
- the `taken-when:` branch also passes `takenWhen.now() < takenWhen.deadline` and `takenWhen.usd + spentSoFar < takenWhen.maxUsd`. The seed's deadline and dollars already bind this check (`run.ts:504`: *"The check is the seed's own: its deadline and dollars bind it"*).

Call tags:
- The first call keeps its tag (`${line}:look`, `${line}:taken`), so every existing callId and test assertion stands.
- The second call appends `:2`. It cannot collide with `ask`'s `${line}:${tries}` (`:413`), because those never contain `look`/`taken`.

`shoot` returns the last `got` plus the sum of the priced costs. `run.ts:533` (`takenWhen.usd + (asked.got.costUsd ?? 0)`) reads that sum instead of the last call's cost. A call ended by a misfit costs null (`runtime.ts:150`: *"An ended call has no receipt, so its `costUsd` is null"*), so the sum usually equals the second call's cost. It differs only when the first call is a runtime-exhausted `no-structured-answer` that did carry a cost, and that money must count against the seed's `maxUsd`.

Two misfits fall through to the existing `answer === null` text at `:472` and `:528`. That gives INVALID for a `look:` and `broken` for a `taken-when:`, as today.

**5. The seed's params extend the loop that is already there** (`seed-loop.ts:311-348`). It already gives each attempt its own callId (`:318`, `` `${attempt === 1 ? '' : `:${attempt}`}` ``), calls `spent` once per call (`:320`) and checks the abort before reading the answer (`:331`).

Add one branch at `:332`: `chosen.answer === null && chosen.misfit === true && attempt < 2 && now() < deadline` → `continue`, leaving `refused` as it is. Either a conflict or a misfit at attempt 2 ends the loop, which is the ticket's "two attempts in all".

The comment at `:307-308` says the model's *"own schema retry never sees it"*. It is now false for this call, since `repair` replaces that retry. Rewrite it to say what the loop retries: a conflict, told which one, or a misfit, asked again unchanged.

**6. Nothing changes in `doInstruction`, `checkValue` or `placeValue`.** A misfit reaches them as `answer: null`, and they already ask again once on that: `run.ts:604-607` (*"Only an answer that never came is asked again"*), `:649` (`tries <= 2`) and `:801`. The only change is that their first call now ends at the misfit, or comes back repaired, instead of retrying inside the command. The "two calls at most" check in `Done when` holds them to exactly that.

## Tests

| Claim | Where |
|---|---|
| The `run` request gets `onMisfit` `'end'` with `read`, `'repair'` without it, and nothing when the question does not ask. `misfit` comes from the kind | `apps/cli/unit/verify-look.test.ts`, which already builds `runtimeModel` over a fake `Runtime` |
| Steps, `look`, `taken-when` say `misfit: 'end'`. Misfit then answer, two misfits, `permission-denied` not retried, two `spent` records under two callIds | `packages/verify/unit/run.test.ts` |
| The `taken-when:` second call is skipped past `deadline` | `packages/verify/unit/run.test.ts` |
| The params say `misfit: 'end'`. Misfit then conflict, and conflict then misfit, are two calls in all. Abort between calls means no second call | `packages/verify/unit/seed-loop.test.ts` |
| The translation's question carries no `misfit` | `packages/verify/unit/translation.test.ts` |

All of these are unit tests. Nothing here needs `pnpm test:integration`. The adapter's real stream-kill was #1994's, and its tests stay as they are.

## What would settle it in the field

Whether a call ended or was repaired shows in the run's trace as a `misfit` note: `…: repaired` (`claude-code.ts:700`), or the misfit detail (`:703`). Whether the second call was made shows as a second `spent` for the same line, under the `:2` callId. Look in the verify tally's `unpriced` count (`verify.ts:624`) and in the `[params] model call: unpriced` line in `seeds.log` (`seed-loop.ts:328`).

## ADRs

This implements ADR 0134 §7 (*"ends the call at once … Otherwise the call is made once more, from the start"*) and contradicts no accepted ADR. §7's $0.10 for an ended call is the eval runner's alone. Acceptance's `tally` keeps counting it as unpriced, as the ticket says.
