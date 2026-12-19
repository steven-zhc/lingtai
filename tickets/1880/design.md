The two-thing check is one ADR, two rules. 0132 §2 says *one check, one thing: no and*. §7 (#1834), and `RULES` at `translation.ts:489-493`, split an "and" sentence into one step per part. I'll keep the split and say why in the note. The design note follows.

# #1880 — design note

No seed changes.

## Where it goes

1. **The rules, written once, in `@lingtai/verify`.** Put them in one exported constant, `CASE_WRITING_RULES`, in `packages/verify/src/translation.ts`, next to `RULES` (`translation.ts:475`). Three readers use it:
   - the cases prompt, `acceptanceText`'s *What to write* (`acceptance-action.ts:283-292`);
   - the two prompts where the cases agent rewrites lines: `casesReviewText` (`acceptance-action.ts:452`) and `casesAnsweredText`. Their `change` edits are new sentences and the same check judges them (`acceptance-action.ts:1180`, `:1256`).

   The rules are for **sentences**. 0132 §2 says *"a person or the cases agent writes sentences, never these forms"* (`0132:55-56`). So the paragraph speaks of what a sentence names and quotes, never of `check:` syntax. It carries §2's six bullets (`0132:74-93`), adapted to sentences:
   - name the thing being read;
   - a group of things is counted;
   - *the page* only ever contains or does not contain;
   - prefer a positive sentence, and say "there are none" as a count of 0;
   - a negative needs a positive sentence before it, after the case's last *open*;
   - one thing per sentence.

   It also carries the #1861 lesson, which §2's *"the page's own words"* cannot carry by itself: the cases agent never sees the page. So an expected value is copied word for word from the ticket's own quoted text or use-case wording, keeping its case and punctuation. Where the ticket gives no exact words, the case checks a fragment the ticket does quote, a count, or a `look`. It never paraphrases ("waiting on a person" for "waiting on you").

2. **The form check's prompt.** Add three refusals to `RULES` (`translation.ts:475-500`). `RULES` is also what `lingtai verify run` asks (`translateMissing`, `translation.ts:554`). Each refusal's `why` must say what to write instead. The fix-round agent reads it as its note through `refusalsText` (`acceptance-action.ts:1084`, `:1200`).
   - **Vague subject.** Refuse a description that names nothing a reader could point at: *the screen*, *it*, *the result*, *the text*, *the section* with no label. The `why` is *"name the element by its label or heading, quoted"*.
     - `the page` with `contains` / `does not contain` is not vague; §2 allows it (`0132:79-80`).
     - `the page` with `=`, `matches` or `count =` is already refused at `translation.ts:485-486`.
   - **One thing.** Keep the split. ADR 0132 §7 says *"One sentence may become several steps, run in order (#1834)"* (`0132:202-203`). The split gives the two checks §2 asks for (*"two things are two checks"*), and `translation.test.ts:567-573` pins it. What is refused:
     - a single step that would carry two subjects or two expected values;
     - a part the sentence gives no value or subject for. "The title and date are right" cannot be split without inventing.

     The `why` is *"write each as its own sentence, with its own quoted value"*. Do not turn every "and" into a refusal. That would revert #1834, and the ADR does not support it.
   - **Unanchored negative.** State it in the prompt so the model can refuse it. Code enforces it (point 3), because the model cannot see it reliably.
   - **Do not refuse:**
     - `count = 0` (`0132:85-86`; the Watch out row);
     - a negative on a named thing (`the line of "X" does not contain "Overdue"`) that has an anchor. `RULES` teaches it at `translation.ts:483` and `:490`. The ticket's three refusals do not include it, so §2's *"a negative is written only on the whole page"* stays prompt guidance here, not a refusal.

3. **The anchor is code, not the model.** The form check translates only the lines it is asked about (`requested`, `acceptance-action.ts:817`). In a fix round that is just the changed lines, and *"an unchanged one keeps its entry"* (`0132:258`). So if a round deletes the anchor line, the negative under it is never asked about again, and a model-only rule never sees it.

   Add a pure function to `translation.ts`, e.g. `unanchoredNegatives(useCases: UseCase[]): {line, why}[]`. It runs over `resolve(...)` (`translation.ts:218`) of the entries the check is about to commit. Its rules:
   - Walk each use case in order. Start unanchored at the case's start and after every `open` step.
   - A `check` with op `=`, `contains`, `matches`, or `count =` with a non-`0` expected value anchors the page. So does a positive `style` check (`style opacity of the "Saved" badge = 1`): 0132 §2 allows it as a check.
   - A `check` with `does not contain` or `!=` that comes before any anchor is refused.
   - `count = 0`, `look`, `do`, a negative `style` (`!=`) and `given` neither anchor nor need an anchor.
   - An `untranslated` step (a line the model refused in this same check) counts as an anchor. Otherwise the refusal would blame a negative for an anchor that is being rewritten anyway.
   - The `why` names the line of the open it follows, and says to add a sentence before it that quotes what the page shows (its heading, say), or to say it as a count of 0.

   Call it inside `checkCases` (`acceptance-action.ts:792`). Give `checkCases` the existing entries each call site already merges (sites at `:1075`, `:1180`, `:1256`, `:1341`, `:1395`). Then the merge, the resolve and the anchor refusals all happen in one place, and the refusals join the model's `Refusal[]` (`:861-868`). Do not add it to `translateMissing`: `verify run` is a person running a file, and 0132 §7 puts the refusal on the cases check at `implement`.

4. **The examples.**
   - `apps/cli/assets/e2e/example.md:11` (the generic one; `EXAMPLE_TEMPLATE`, `packages/recipe/src/example-template.ts:7`) teaches the exact form being refused: *"or that it does not say "<a word>""*, a negative with nothing before it.
   - This repository's own `e2e/example.md:11` is the same. It is Lingtai's `verify.example`, which is what the ticket means by *"`verify.example`'s guidance"*.

   Replace that line in both with four example lines:
   - a named-thing check with a quoted value;
   - a sentence saying a list has no rows (`count = 0`);
   - a positive sentence about the page's heading;
   - right after it, *the page does not say "<words>"*.

   Then add the rules as bullets under the existing list. Use `/path` in the generic example and `/p/demo/pr` in Lingtai's. No other project's `verify.example` is touched; `verify init` already leaves one that exists alone (`verify-init.test.ts:326-329`).

## Unit tests

- `packages/verify/unit/translation.test.ts`:
  - `RULES` names each of the three refusals and says `count = 0` is allowed;
  - `unanchoredNegatives` on these cases:
    - a negative first in a case;
    - a negative after a positive check;
    - a negative after a positive check *and* an `open` after it (refused);
    - an anchor in the previous case (refused; the ticket's edge);
    - `count = 0` alone (passes);
    - an `untranslated` line before a negative (passes).
- `packages/actions/unit/acceptance-action.test.ts`:
  - with a fake check model, a model refusal reaches the agent's second prompt with its `why` word for word;
  - a fix round whose edit deletes the anchor line is refused, naming the unchanged negative's line, though that line was not in `requested`;
  - `acceptanceText` and `casesReviewText` contain `CASE_WRITING_RULES`.
- `apps/cli/unit/example-template.test.ts`: the generic example has a `count`-of-none line, and a page negative comes after a positive line. Nothing has an unanchored "does not say".

## Cost and restart

- `packages/verify/**` and `packages/actions/src/acceptance-action.ts` are on `VERIFICATION_PATH` (`verification-path.ts:21`, `:35`). So this ticket's own `verify:` passes as *acceptance skipped*, the unit tests above are the check, and a restart is owed after the merge (0132 §8, #1858). The prompt constants are loaded when the module is imported, so a running daemon keeps asking the old rules until it restarts.
- **Every later change:** the anchor check runs over the whole merged file. So an attempt in flight across the restart, whose cases were committed before this and are edited in a fix round, can be refused for an old unanchored negative it did not touch. A second refusal goes to a person (`acceptance-action.ts:1225-1238`). That is accepted rather than giving old lines a grandfather exception. `build` never re-checks committed cases (`0132:224-225`), so nothing already committed turns red.
