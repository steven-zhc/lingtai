## Design note for #1834: split sentences, `!=` in checks, and per-line refusals

### Shape

**1. The model's answer format stays the same. A split is several `steps` items with the same `line`.**

The model already answers `steps: [{ line, step }]`, and `TRANSLATION_SCHEMA` puts no limit on how many items it may have (`translation.ts:289-297`). The only thing that rejects a repeated line today is the reader: `if (refusedOut.has(line) || stepsOut.has(line)) return null` (`translation.ts:340`).

- Leave `TRANSLATION_SCHEMA` alone. Leave `ANSWER_SCHEMAS.casesCheck()` (`packages/domain/src/answer-schemas.ts:28-49`) alone too.
- In `readTranslation`, change `stepsOut` to a `Map<number, string[]>` and append to it in answer order.
- `Translation.steps` stays flat as `{ line, step }[]`. Items for one line stay next to each other and in order.

Two places build entries from it with `read.steps.map(... step: t.step)`, one entry per item:

- `checkCases` (`acceptance-action.ts:850-854`)
- `translateMissing` (`translation.ts:486-490`)

Both must group by line. Give them one shared helper in `translation.ts`, for example `entriesOf(read, sentenceAt)`, so the two copies cannot drift apart.

**2. `StepEntry` becomes a union, and one-step entries are always written in the old shape.**

```ts
type StepEntry =
  | { hash; sentence; step: string }
  | { hash; sentence; steps: readonly string[] }
```

Add one accessor, `stepsOf(e): string[]`. Every reader goes through it: `entryStep`/`resolve`, `sameEntry`, `translatedOf` (`acceptance-action.ts:544-545`) and `casesReviewText`.

Rules for the shapes:

- **Writing:** only a translation with at least two parts is written as `steps`. One part is written as `step`, so existing files stay byte for byte.
- **Reading:** `readSteps` accepts either shape. It refuses an entry that has both, an empty `steps`, or a `steps` holding something that isn't a string. A hand-written `steps: [x]` is read as one step, and `sameEntry` compares `stepsOf` lists, so it counts as equal to `step: x`.
- **Old readers:** the old-reader test is a fixture with a `steps` array and no `step`, checked against today's rule at `translation.ts:154-156`. A split entry fails that rule, which is what we want.

**3. If any part of a line is bad, the whole line is refused.**

`badTranslation` (`translation.ts:386-399`) runs on every part. If any part fails, the line is refused with `part k of n: <reason>`, and no entry is written for it.

The same goes for `resolve`: if one part of an entry fails to parse, the whole sentence becomes one `untranslated` step, with a `why` that names the part.

Why: running the parts that do parse would turn a sentence green for something nobody checked. The cases writer gets one refusal per line and fixes the sentence, which is what `acceptance-action.ts:1346-1361` already does with refusals.

**4. How `readTranslation` handles each kind of bad answer.**

Return `null` (whole answer) only when the answer isn't the schema's shape. That means: the answer isn't an object, there's an extra key, `refused` or `steps` isn't an array, an item isn't an object, an item has an extra key, or `line` isn't a number.

Everything else is handled per line:

- **A line given both a step and a refusal** is refused, keeping the model's `why`.
- **An empty or non-string `step`** refuses its line (`an empty translation`).
- **An item for a line outside `stepLines` or outside `requested`** is ignored. It isn't a line anyone asked about. Today it returns `null` (`translation.ts:330, 338`).

When the result is `null`:

- `checkCases` (`acceptance-action.ts:846-848`) builds its `why` from the requested lines, as `line N: <text>` with the text from `text.split(/\r?\n/)`. `notFinished` (`:904-909`) then prints it unchanged.
- `translateMissing` already refuses each missing sentence by line (`translation.ts:477-484`). Nothing changes there.

**5. Each runnable step carries which part it is.**

Extend `From` in `cases.ts:12-13` (`/** The sentence a translated step came from … */ type From = { sentence?: string }`) with `part?: { index: number; of: number; text: string }`. `entryStep` sets it only when an entry has two or more parts.

`stepName` (`run.ts:137-141`) returns the sentence alone when there is no `part`, and `${sentence} — part ${index} of ${of}: ${text}` when there is. The Allure step name comes from `stepName` (`run.ts:566`, `:651`, `:725`), so it follows without further changes.

`resolve` changes from `uc.steps.map` to `flatMap`. Code that indexes into `uc.steps` keeps working, because each expanded step is its own object:

- `uc.steps.indexOf(step)` at `run.ts:379`
- `uc.steps.slice(done.length)` at `run.ts:723`

**6. `!=`**

`findOperator`'s regex (`cases.ts:44`) gets `!=` as its own alternative, placed ahead of `=`. The style check's rule `a style check takes "=" only` (`cases.ts:79-81`) becomes `=` or `!=`. Add `case '!=': return a !== norm(expected)` to `compare` (`run.ts:120-134`), and add `!=` to the op list in `RULES` (`translation.ts:403`). The style step is still skipped at `run.ts:433-434`.

**7. `RULES` wording: split the sentence, never the `look:` question.**

The ticket's own example, "is not red and does not say Overdue", splits into a `look:` ("is the line not red?" is a colour, which is a `look:` under `translation.ts:413`) and a `check: … does not contain "Overdue"`.

So the rule must say:

- Split a sentence on "and" into one step per assertion, and each part may be any form.
- A `look:` question is never split. "Out of scope" excludes splitting a yes/no question, not a sentence that mixes forms.

Replace the closing line *"Translate nothing but the lines you are asked for. Do not rewrite a sentence."* with: one sentence may give several `steps` items with the same `line`, in the order the sentence says them. Write a negation as `does not contain` or `!=`.

The test asserts these strings are in `RULES`: "and", the repeated line, `!=`, and `does not contain`.

### Checks

Everything here is unit-level, under `packages/verify/unit` and `packages/actions/unit`. Nothing depends on `pnpm test:integration`.

- **The evidence case:** a test answer with two items for line N must come back with both, in order, and not `null`. That is the claim that stands in for the 12:04:44 `did-not-finish`.
- **The live run:** what would confirm it there is a `TranslatedStep` list in the `implement:cases` result event, with two entries carrying the same `sentence`. That run needs a daemon restarted onto this code, and it is out of reach in this pass.

The effect ratchet isn't touched: every change above is synchronous and pure.
