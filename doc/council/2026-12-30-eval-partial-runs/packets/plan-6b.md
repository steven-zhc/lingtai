raw: Council evals: draft 6, rulings on your open points

Change `tickets/draft-6/` in place. `results-format.md` (version 2) and `doc-grading-guide.md` (version 3) are corrected; read them again.

1. **`nothing else` is not an item of its own.** You showed that it never fails alone. Act has four items: `answer`, `element`, `action`, `result`.
   `result` passes only where the page shows the labelled effect and no other; its `got` lists everything the page wrote, so a wrong act that did
   something is told from one that did nothing. A unit test with a fake page that writes the effect and one thing more proves it.
2. **No `other` control in `case.json`**, and `--dry` clicks nothing extra. Keep the text of what `result` cannot see.
3. **`prompt`**: `promptIdOf` of the entry; for seed params too. An eval on no list hashes its own wording and schema the same way: one sentence in the #1938 edit.
4. **The glossary**: `doc/glossary.md` has *Words in the evals* since `ddfa1ae1c`. E2b adds *scenario*, *part* and *full run* to that table, in the same diff.
5. Your additions `expect` and `measured`, the split of E2c, and moving "the effect was there before" to the faults: accepted.

Correct E5, E6, `plan.md`, `changes.md` and anything else these touch. Then check that no ticket still says `nothing else` as an item, `summary` for the result, or a second record.
Report the path and anything that still does not fit.
