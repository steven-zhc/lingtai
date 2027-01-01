# The result of an eval run is data (version 4, 2026-12-31; owner's decision in chat, not reviewed)

The owner decided: data and display are separate; the data is JSON; a display (Markdown, HTML) is made from it later;
the result carries a hash that says which prompt it is about.

## One file for each run

- A full run: `evals/<ability>/results/<run>.json`, committed. It replaces both the Markdown summary (E2b) and the separate record (E3).
- A part: the same form, in `LINGTAI_HOME/evals/<ability>/<run>/result.json`, never in the repository.
- The raw answers stay in `LINGTAI_HOME`, as today. The two old `.md` summaries stay and are never read as results.
- The terminal prints a few lines made from the same data: the verdict, the count for each item, each wrong case with its reasons, the file's path.
  No Markdown *result* is written; `prompt.md` for a part and `prompt.snapshot.md` for a full run stay, where a first prompt was sent. A display has its own ticket later.

## The form (field names are the planner's to settle; what must be there is not)

```json
{
  "format": 1,
  "run": "2027-01-05-0930",
  "ability": "act",
  "kind": "full",
  "verdict": "fails",
  "why": "1 of 24 cases is not right",
  "commit": "c3b2f0d2b",
  "uncommittedChanges": false,
  "model": "claude-haiku-5-5",
  "prompt": "bdae62c4535a",
  "measured": "never",
  "grader": 1,
  "startedAt": "2027-01-05T09:30:12Z",
  "seconds": 100,
  "cost": { "pricedUsd": 0.02, "unpricedCalls": 0 },
  "snapshotLines": { "min": 6, "max": 412 },
  "notRun": [],
  "cases": [
    {
      "name": "click/pr-card-title",
      "heldOut": false,
      "step": "do: click the title of PR #1960",
      "request": "sha256 of the first request exactly as sent, with the schema",
      "case": "sha256 of the step, expected result, labels and held-out mark",
      "page": "sha256 of the page file; left out where a case has no page",
      "right": false,
      "runs": [
        {
          "right": false,
          "grade": "the grade's word, as E2c names it; left out by an eval that has none, such as act",
          "items": [
            { "item": "answer", "result": "pass", "expected": "an answer", "got": "an answer" },
            { "item": "element", "result": "fail", "expected": "link \"Fix login\"", "got": "article \"PR #1960\"" },
            { "item": "action", "result": "pass", "expected": "click", "got": "click" },
            { "item": "result", "result": "fail", "expected": "[opened PR #1960] and nothing else", "got": "nothing" }
          ],
          "modelReason": "The card says PR #1960",
          "secondCall": null
        }
      ]
    }
  ]
}
```

## The hashes

- `prompt`: the id there is today (`promptIdOf`, `packages/verify/src/abilities.ts:319`): what the ability's entry on the list asks. **Which prompt this result is about.**
  For seed params it also covers the `look:` prompt and has no schema, so it can change when it need not, and stays the same when only that schema changes; `request` is exact.
  An eval whose prompt is on no list (the judge's, the reviewer's) hashes its own wording and schema in the same way.
- `request`, for each case: the exact request, the page included (E3). Whether a new run is needed.
- `page`, for each case: the page file, byte for byte (E3). Whether a new run is needed, and which cases two runs share (E9).
- `commit` is the commit the run started from.
- A hash cannot be turned back into words. A full run writes `prompt.snapshot.md`, which the next one overwrites. It is committed with the result in a later commit, not the one in `commit`: an older result's words are in the git history at the commit that added that result. A part keeps the prompt's text in its own folder.
- `grader` goes up by one when what counts as right changes. Two results with another `grader` are not compared as if alike.
- `uncommittedChanges` says that `commit` alone does not reproduce the run.

## Rules

- Totals for each item or scenario are counted from `cases`, never stored beside them, so that they cannot disagree. The verdict is stored, with its reason.
- A layout case has `expect`, `pass` or `fail`. An act case has none.
- A held-out case has the same data. The terminal shows only its name and failed items; a display must do the same.
- Nothing real in it: pages are made up, and no path under a person's home and no session id is written.
- A reader that meets another `format` says so and does not guess.
