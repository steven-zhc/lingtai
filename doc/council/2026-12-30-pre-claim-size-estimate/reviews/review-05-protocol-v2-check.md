# Check of #938 protocol version 2

**Verdict: ready with named small edits.** Make edits 1 to 3 before asking for approval. I did not recompute the digest.

## 1. Earlier findings

- **Closed:** B1, B2, B4, and the source and file-ranking leaks.
- **B3:** closed as a rule, but see edit 1.
- **B5:** partly. The pre-check is right; the sheet is too heavy (edit 3).
- **Other leaks:** partly. Unmarked split children, `PR N`, priming and unconscious memory remain.

## 2. Defects in the free stage

None is blocking once edited.

**Edit 1. The paid stage is nearly out of reach, and the owner is not told.** Six exhausted YES plus 24 NO needs 30 usable labels from 36 items, so remembering seven rules it out. Add to step 1:

> A paid proposal needs at least 30 untainted items. If fewer survive, tell the owner that no paid stage can follow from this sample and ask whether to continue anyway.

**Edit 2. The halfway stop cuts off a finding the owner wants.** It fires when early cases are not YES, which is itself an answer. Delete that test and the script's access to sheets. Replace "Partial labels cannot estimate completed-sample proportions" with:

> Order is shuffled, so labels finished before a time stop are reported as counts with denominators, marked as uncertain.

**Edit 3. Ten hours will probably not cover the sheets.** That is under 17 minutes an item. Reading takes about five (my assumption: 250 words a minute), and the sheet then wants every requirement located, even for NO. Replace the requirements and "Freeze coverage" lines with:

> YES only: list requirements R1, R2, ... and assign each to a stage. NO and UNCERTAIN: one or two sentences. Criteria for alternative cuts are written only if a paid stage is proposed, before any call.

## 3. Can the Chair run it without guessing?

Nearly. Selection is scripted and frozen, so knowing outcomes gives the Chair little influence. **Edit 4** fills the gaps:

> The export is one read-only log query made before the script runs, and the only step that may use a network. If fewer than 18 pairs form, continue with ten or more. Also mask `PR N`. The owner runs the script, which shows one item at a time and saves answers. Any script change after display voids the run. The Chair's time limit never stops labelling.

"No network" could otherwise forbid reading a remote log. The listed masks left `PR N` in 43 of 876 public issues.

## 4. Will the owner understand it?

Not from this text; it is written for an operator. **Edit 5**, put first:

> You will read up to 36 old tickets; about half later ran out of attempts or fix rounds. First mark the ones you remember. For the rest, say whether you would have insisted on splitting them before work began. This takes up to ten hours and no model spend. You will learn how often you would have split the tickets that ran out, compared with similar ones that did not. You will not learn whether an agent can do this, or what splitting would save.

## 5. Score

Architecture 5, reliability 4, requirements 4, maintainability 4, cost and feasibility 3, testability 4. **Weighted: 4.15/5**, assuming the edits.

## Where I may be too kind

- Text-only packets, the pre-check, the 24 NO minimum, the halfway stop and the ten hours were mine. The last three caused edits 1 to 3.
- I have no evidence that text alone is enough.
- One person's hindsight is the only reference. Ten hours may be poor value for that; declining is still reasonable.
