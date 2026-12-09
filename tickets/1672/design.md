# #1672: design note

## Where it goes

The change touches three files and their tests. No other file changes.

1. **`packages/domain/src/wait.ts`, beside `JUDGE_ANSWER_JSON_SCHEMA` (`wait.ts:1270-1279`).**
   - Add `judgeRouteFor(offering)` and `judgeRouteJsonSchemaFor(offering)`. Build the schema the way #1671 built its own: `z.toJSONSchema(...)`, then `delete schema.$schema`.
   - `Destination` is the conductor's type (`packages/conductor/src/run-attempt.ts:501`, `export type Destination = Step | 'waiting'`), and domain must not import it. So make the function generic over `D extends string` and take `readonly D[]`.
   - The offer is never empty when a judge is asked. `replyFor` returns `NotAsked` first: `if (offer.available.length < 2) return { _tag: 'NotAsked' as const }` (`proposed-route.ts:146`). Cast to zod's non-empty tuple at that single point. Do not add a guard for an empty offer.
2. **`packages/conductor/src/conduct.ts`, in `askTheAgentBody`.**
   - #1671's conditional spread is at `conduct.ts:3846-3848`. Make it two arms:
     - `findings` → `JUDGE_ANSWER_JSON_SCHEMA`
     - any other `when` → `judgeRouteJsonSchemaFor(on.offering)`
   - Both arms apply only when `dispatched.capabilities.acceptsOutputSchema === true`.
   - `on.offering` is `Judging.offering: readonly Destination[]` (`attempt-steps.ts:358`). This is the same list the prompt prints (`judge-agent.ts:236-238`, `272`), so the schema and the prose cannot disagree.
   - At `conduct.ts:3947`, call `chosenIn(outcome.text, on.offering, outcome.structured)`.
3. **`packages/conductor/src/judge-agent.ts`: `chosenIn` (`judge-agent.ts:306-332`).** `isDestination` (`judge-agent.ts:279-281`) stays, but only to classify a refusal (see below).

The prompt does not change for any runtime. The ACP and `codex_text` paths depend on it, and #1671 made the same call ("Leave it, for every runtime", `tickets/1671/design.md`). The `judge@${length}` prompt version therefore does not move either.

## The decision: an off-offer `next` is refused by `chosenIn` and still named on the card

The ticket says three things about a `next` outside the offer:
- *"`chosenIn` refuses a `next` outside the offer"*
- *"the text path refuses it at the parse"*
- *"`structured` naming a destination outside the offer … refused **as today**"*

Today's refusal is not a null. The doc comment on `chosenIn` says:

> "**A destination it was not offered is returned, not dropped** … The refusal a person reads names what the judge asked for and which entry of the recipe to edit … and a null here would lose that, leaving *the judge said nothing* on the card for a judge that said `implement` with every round spent." (`judge-agent.ts:297-303`)

The returned destination goes through `toReply` (`proposed-route.ts:124-130`). That produces one of two named reasons:
- `CandidateUnavailable`, with the ceiling that took it (`proposed-route.ts:327-333`)
- `UnknownCandidate`, saying *"the judge named "X", which was not offered"* (`proposed-route.ts:334-342`)

A plain `null` would turn both into `UnreadableReply` (*"the judge's answer could not be read"*, `proposed-route.ts:326`). That is a different card, and it is the regression the comment warns about.

So `chosenIn` gets three outcomes:

```
chosenIn(text, offering, structured?) →
  { next: D; why: string }          // parsed through judgeRouteFor(offering)
  | { refused: Destination; why: string }  // failed the parse only because `next` is a Destination not in `offering`
  | null                            // nothing readable
```

The caller maps `{ refused }` to `{ next: refused, named, why }`, the same `Judged` it returns today. `toReply` and `decideRoute` then refuse it by name, exactly as before.

Two things must change with it:
- The comment at `conduct.ts:3962-3964` (*"Held to the offer by `judged` … and never here"*) and the `chosenIn` doc comment must now say that `chosenIn` classifies the answer and `decideRoute` still says why it was refused.
- The existing test *"returns a destination that was not on offer, so the refusal can name it"* (`packages/conductor/unit/judge-agent.test.ts:139-144`) becomes the `{ refused: 'merge', … }` case. Keep its doc comment's reasoning.

## How a candidate is read

Write one function, `readRoute(raw, offering)`, and use it on both paths, as #1671 did with `readCandidate` (`judge-agent.ts:400-417`). It runs these steps in order:

1. `cutProse(raw)`. `why` is in `PROSE_KEYS` (`packages/domain/src/triage.ts:230`), so an over-long `why` is cut rather than failing `.max(TRIAGE_TEXT_MAX)`. This is what happens today (`judge-agent.ts:318`).
2. **The absent-`why` allowance.** If `why` is not a string with something in it after trimming, set it to `'it gave no reason'` before parsing. That covers absent, null, non-string or blank, the same set `judge-agent.ts:329` replaces today.
   - Apply it on both paths. Strict mode cannot produce an absent `why` on the structured path, but it can produce `""`. `waiting` displays `why` (0043), so an empty string must not reach it.
3. `judgeRouteFor(offering).safeParse(...)`. On success, return `{ next, why: why.trim() }`.
4. If the parse fails and `isDestination(raw.next)` is true but `next` is not in `offering`, return `refused`.
5. Anything else is `skip`.

**Path rules:**
- **`structured !== undefined`:** it is the only candidate, and the text is not read. This is #1671's rule (`judge-agent.ts:355-361`), for #1671's reason: Claude Code returns `structured` and `text` separately (`packages/agent/src/claude-code.ts:751`). `skip` → `null`. There is no fallback to the text.
- **Otherwise:** use today's candidate order (`judge-agent.ts:309-313`: fences, then every suffix from the last `{` backwards, then the whole text). The first candidate that reads or refuses decides. `skip` moves on to the next candidate, which matches today's `continue` at `judge-agent.ts:323`.

**One behaviour change to know about.** `JudgeRoute` is `strictObject`, so a text answer with an extra key, such as `{"next":"implement","why":"…","confidence":"high"}`, now fails the parse. Today it is read. The ticket asks for strict, and its out-of-scope list exempts only `why`, so this is intended. The `skip` it produces means a later candidate can still be read. Pin it with one test so nobody "fixes" it with `.passthrough()`.

**The unreadable message.** `conduct.ts:3959` quotes `outcome.text`. Copy #1671's line at `conduct.ts:3943`: when `outcome.structured !== undefined`, quote `JSON.stringify(outcome.structured)`, because that is what `chosenIn` actually read.

## Strict-mode shape

`z.toJSONSchema(z.strictObject({ next: z.enum([...]), why: z.string().max(N) }))` should produce:
- a root `type: "object"`
- `additionalProperties: false`
- `required: ["next","why"]`
- `next` as a string `enum`, with no `oneOf` anywhere

That is the one construct #1671 left to #1673. Pin it in a unit test in `packages/domain/unit/` beside `judge-answer-schema.test.ts`, using a sample offer:
- no `$schema`
- the property keys equal `required`
- `next.enum` equals the offer, in order

#1673's sample-offer check then extends this test rather than writing a new one.

## Tests

All tests are unit tests. None needs `pnpm test:integration`.

- **Dispatch:** in `packages/conductor/unit/conduct-a-whole-attempt.test.ts`, beside #1671's `it.each` at `:2016-2060`.
  - Use the same fake-runtime toggle with a recipe whose judge is at a non-`findings` `when`.
  - Assert the schema sent `toEqual(judgeRouteJsonSchemaFor(<that pass's offering>))`. It is built per call, so `toBe` cannot work.
  - Assert nothing is sent when `acceptsOutputSchema` is false.
  - `JUDGED_BY_AN_AGENT` declares only `when: findings`, so #1671's assertion stays valid. The new case needs its own fixture.
- **`chosenIn`:** in `packages/conductor/unit/judge-agent.test.ts`. Update the existing calls to pass an offering. Then add or adjust these cases:
  - (a) `structured` in the offer, with broken text, is read.
  - (b) `structured` with an off-offer `next` returns `{ refused }`.
  - (c) a `structured` value that fails the parse returns `null` even when the text holds a valid answer (no fallback).
  - (d) text with an off-offer `next` returns `{ refused }`. This replaces `:139-144`.
  - (e) `{"next":"waiting"}` and a blank `why` still give `'it gave no reason'`. These are the existing cases at `:164-165`, now with an offer that contains `waiting`.
  - (f) the extra-key case above.

## Not touched

The findings judge and `causeIn` (#1671), asking again (#1674), the unreadable wording (#1675), `MEANS`, the offer, `toReply`/`decideRoute`. This shape contradicts no accepted ADR.
