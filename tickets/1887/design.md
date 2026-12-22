## Shape

You only need to change how the row is rendered. The data stays as it is. In both places, decide by the step's name and not by whether `translation` is null:

- `packages/conductor/src/tooling-filing.ts:74`: `evidenceRows` already imports `seedOfStep` (`:27`). `l.sentence` is the full step name, because `conduct.ts:4364` passes `sentence: shown.step`. So `seedOfStep(l.sentence) !== null` identifies a `given:` line. That row says the step is not translated and runs its seed, and names the seed from `seedOfStep`. Every other step keeps `l.translation ?? '(the translation could not be read)'` word for word. Since #1883 has landed in this base (`aab0d8bd5`), `evidenceRows` covers all three uses at once: the generic body (`:125`), `seedBody` (`:200`) and the "same failure again" comment (`:323`).
- `packages/conductor/src/judge-agent.ts:316`: apply the same test to `l.step`. Add `seedOfStep` to the existing `@lingtai/domain` import at `:34`. Other steps keep `'(the translation could not be read for this sentence)'`.

Use `seedOfStep` and not `sentenceOfStep`. `sentenceOfStep` always returns an array (`blocked-line.ts:39-42`), so it only gives a yes/no through its length. `seedOfStep` (`blocked-line.ts:46-49`) is documented as *"null for any other step"*, which is the question being asked here.

## The decision the ticket leaves open: a `given:` step that does have a translation

`translationFor` (`judge-agent.ts:539-549`) deliberately matches a `given:` step's bare sentence against `cases.steps.json`: *"the step's name is its sentence (or `given: <seed> <sentence>`, which the runner names a seed's step)"*. So `translation` is not always null for a `given:` line. A leftover entry can exist, because `mergeEntries` without `prune` keeps entries for sentences that no longer appear: *"without it such entries stay, after the rest (a person's file)"* (`packages/verify/src/translation.ts:252-253`). The runner never uses such an entry: `resolve` returns a given step as it is, `if (s.kind === 'given') return [s]` (`translation.ts:224`).

**So a `given:` line says it is not translated even when `translation` is non-null.** Saying "translated to X" for a step that ran its seed would be the same misleading line in another form. Choose the row by the step, never by the null.

**Do not change `translationFor` or `AcceptanceLine.translation`.** #1825 decided that matching. Also leave `SOURCE_OF.translation` (`judge-agent.ts:617-621`) alone. If a judge is shown "not translated" and still blames `translation` on a `given:` line, the existing check handles it. Gating `SOURCE_OF` too would break the fixture at `a-judge-answers-acceptance-red-by-line.test.ts:117-118` (`step: 'given: users exist'`, `translation: 'do: seed users'`) and the assertion at `:186` that relies on it, which is outside this ticket.

## Tests

- `packages/conductor/unit/tooling-filing.test.ts`: its `line()` fixture (`:28-40`) uses a sentence that is not a `given:` step. Add a `given: <seed> <sentence>` line and assert the new row in both the generic body and `seedBody`. Add one case where `translation` is non-null on a `given:` line and check the translation text does not appear. Keep one non-`given:` line with `translation: null` and assert *(the translation could not be read)*.
- `a-judge-answers-acceptance-red-by-line.test.ts:93-94` already pins *could not be read* using a non-`given:` line (`:46-47`), so it stays as it is. Add a `given:` line to the prompt test and assert the new wording.
- Nothing here needs `pnpm test:integration`. `isSameFailure` (`tooling-filing.ts:265-275`) reads only the key marker, the quote and the `Tooling part` row, so matching against older bodies is unaffected.
