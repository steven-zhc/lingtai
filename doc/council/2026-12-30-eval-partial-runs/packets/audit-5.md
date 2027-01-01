raw: Council ticket audit, draft 7: your four findings

All four blocking findings and your notes were accepted. Below is the full text of every file that changed since the draft 6 you read; every other draft is byte for byte the same.
Files changed: E2b.md, E2c.md, E5.md, changes.md, edit-1938.md, plan.md, and the two documents.

Check only: that each finding is settled by the text as it stands, against the code; that the new text (the script marker on act's pages, the run folder taken before the dry pass among it)
brings no new fault; and that the whole plan can be published. The marker cannot see a script that fails after the last read of the text: say whether that matters.
Same rules as before: read only, no eval, no model call, nothing on GitHub.
Return at most 350 words, starting with `raw:`, as `worker_done`: a verdict for each finding, whether the whole plan is ready, exact replacement text for anything blocking.


===== FILE tickets/draft-7/E2b.md =====

| | |
|---|---|
| **Problem** | `pnpm evals layout click` drops the second name without a word and pays for every ordinary case, and the ordinary run and the held-out run each end in `passes`, each with its own false alarm, so layout has no pass at all. |
| **Want** | `pnpm evals layout/align` runs a part, for a quick answer, and is never a pass. `pnpm evals layout --full` runs the whole ability, held-out cases included, and only that can pass. |
| **Fix** | The command takes names; `--full` and `--list` are added and `--held-out` is removed; a run's result is one JSON file, written in place of the Markdown summary, and only a full run's is written into the repository. |
| **Watch out** | **A part writes nothing in the repository, the prompt snapshot included.** The two saved `.md` summaries end in `passes` and are half runs: they stay, and are never read as results. **The committed file holds no path under a person's home and no session id.** A wrong name is refused before anything is spent. The agent never runs `pnpm evals`. |

---

**The evidence.**

- The first word that is not a flag is the eval's name and a later one is dropped: `apps/cli/src/evals/run.ts:98`.
- A paid run takes the ordinary cases, or with `--held-out` only the held-out ones: `run.ts:139`.
- Each set gets its own `passes`, `fails` or `incomplete`: `apps/cli/src/evals/score.ts:39-43`. `evals/layout/results/2026-12-31-0242.md` (14 ordinary) and `-0247.md` (6 held out) each end in `passes`.
- ADR 0134 §7 says the held-out cases have to pass too.
- The one eval is named in `run.ts:29`, and the paid run names layout in its paths and ability lookup (`:212`, `:254`, `:268`, `:286`).
- A second run in one minute is refused only by a folder under this `LINGTAI_HOME` (`run.ts:213-219`), while the Markdown summary is written to `results/<run>.md` in the repository (`:286`).
- The first paid call writes `prompt.snapshot.md` (`score.ts:93-97`, `run.ts:254`), and a test requires it (`apps/cli/unit/evals-layout.test.ts:418-420`).
- Today's summary is Markdown with counts and the names of wrong cases (`score.ts:152-205`): no reason, no duration, and nothing a program can read back.

## Names

A name is an ability (`layout`), a scenario (`layout/align`) or one case (`layout/align/off-left-2px`). A case named twice runs once.

Scenarios, held-out cases and `--full` are for what is on the list of abilities and actions (ADR 0134 §2): layout now; act, seed params (#1940) and style (#1642) when their evals are built. They do not decide the judge's eval (#1938) or the reviewer's (#1941).

## Commands

| Command | Does | Writes |
|---|---|---|
| `pnpm evals --list` | abilities, scenarios, counts (ordinary and held out), the last full result | nothing |
| `pnpm evals --dry [names]` | proves the labels, held-out cases included; the names may be of several abilities; with none, all | nothing |
| `pnpm evals layout/align layout/space` | the ordinary cases of those parts; ends `part: 14 of 14 right; 6 held out, not run` | `LINGTAI_HOME` |
| `pnpm evals layout` | the same, for every ordinary case | `LINGTAI_HOME` |
| `pnpm evals layout --full` | every case; ends `passes`, `fails` or `incomplete` | `LINGTAI_HOME` and the repository |

- A paid run takes one ability and any number of its parts. It never takes a held-out case: naming one is refused. `--dry` accepts it.
- A part exits 1 where any case is wrong, a single false alarm included.
- `--model` works on a part and is refused with `--full`.
- `--full` is refused with a part's name, and while any scenario of the ability has no ordinary case or no held-out one.
- A wrong name, an empty choice, or two abilities in a paid run: refused before anything is spent, and the message lists what exists.
- Exit codes: 0 right or passed, 1 wrong or incomplete, 2 refused, 130 Ctrl+C.
- A paid run still proves the labels with a free dry pass before its first call (`run.ts:174-188`). Where that pass fails in an accepted part or full run, the run saves an *incomplete* result (*Edges*).

## A full run

- The ordinary cases run first. Where they fail, it stops and ends `fails`, and no held-out case is sent to the model. That run is finished.
- **A pass** is a finished full run on the production model, every case run three times, the false alarms of ordinary and held-out cases counted together against one limit, no other wrong grade, and its result saved.
- **Incomplete** is a run that hit the $5 cap or met a fault that is not the model's (a failed measurement among them). It writes its result, with its cost and its reason.
- A model call that fails or times out is *no answer*, as today, not a fault.
- Every full run that ends puts its result in the repository, failed and incomplete ones too. Only a full run writes `prompt.snapshot.md`.
- Where a result of that name is already in the repository, the run is refused before anything is spent, whatever `LINGTAI_HOME` it is run from.

## Where results go

One file for each run, in one form:

- **A full run**: `evals/<ability>/results/<run>.json`, committed.
- **A part**: `LINGTAI_HOME/evals/<ability>/<run>/result.json`, never in the repository.

The raw answers and each run's `grade.json` stay in `LINGTAI_HOME`, as today. No Markdown *result* is written. The prompt's text is still saved where a first prompt was sent: `prompt.md` beside a part's result, and `evals/<ability>/prompt.snapshot.md` for a full run. A run that sent none writes neither. The two `.md` summaries under `evals/layout/results/` stay and are never read as results.

## The form

```json
{
  "format": 1,
  "run": "2027-01-05-0930",
  "ability": "layout",
  "kind": "full",
  "verdict": "fails",
  "why": "1 of 22 cases is not right: align/off-left-2px (miss)",
  "commit": "c3b2f0d2b",
  "uncommittedChanges": false,
  "model": "claude-haiku-5-5",
  "measured": "never",
  "prompt": "<promptIdOf>",
  "grader": 1,
  "startedAt": "2027-01-05T09:30:12Z",
  "seconds": 100,
  "cost": { "pricedUsd": 0.03, "unpricedCalls": 0 },
  "snapshotLines": { "min": 2, "max": 412 },
  "notRun": [{ "name": "align/x", "heldOut": true, "why": "the ordinary cases fail" }],
  "cases": [
    {
      "name": "align/off-left-2px",
      "heldOut": false,
      "step": "check: …",
      "expect": "fail",
      "right": false,
      "runs": [
        {
          "right": false,
          "items": [
            { "item": "answer", "result": "pass", "expected": "…", "got": "…" },
            { "item": "element", "result": "pass", "expected": "…", "got": "…" },
            { "item": "result", "result": "fail", "expected": "failed", "got": "passed" }
          ],
          "modelReason": "…",
          "secondCall": null
        }
      ]
    }
  ]
}
```

- `kind` is `full` or `part`. A full run's `verdict` is `passes`, `fails` or `incomplete`; a part's is `right`, `wrong` or `incomplete`, never `passes`. `why` is one sentence.
- `prompt` is `promptIdOf` of the ability's entry (`packages/verify/src/abilities.ts:319-323`); an eval on no list hashes its own wording and schema the same way. `measured` is what `measured(entry, [model])` answers, as the summary's line does today (`score.ts:174`, ADR 0134 §2).
- `grader` is a number in the eval's code, 1 now. It goes up by one when what counts as right changes, and two results with another `grader` are not compared as if alike.
- `commit` is the commit the run started from. A full run's result and snapshot are committed afterwards, in a later commit, so the words a result is about are in that one and not at `commit`.
- `commit` and `uncommittedChanges` are read before the run writes anything. A change under `evals/*/results/` or to a `prompt.snapshot.md` does not count. Where git cannot be asked, the commit is `unknown` and `uncommittedChanges` is true.
- `cases` holds each case whose three runs finished; `notRun` each other case the run was to cover, with why (held out, the ordinary cases fail, the run stopped). `snapshotLines` is null where no call was made.
- `items`, `modelReason` and their words are the grading ticket's (E2c). `secondCall` is null, or `{ "recovered": true }` or `false`.
- Totals for an item, a grade or a scenario are counted from `cases` and never stored. The verdict is stored.
- A held-out case has the same data as any other.
- **No field holds a path under a person's home or a session id**: `why`, `step`, `expected`, `got`, `modelReason`, each `notRun` reason and every other string is cleaned before it is written. A file of the run is named from the run's folder or the repository.
- A reader that meets another `format` says so and does not guess.

E3 adds `request` and `case` to each case and each `notRun` entry; this ticket writes neither.

## What the screen says

Made from the same data, after the run's own progress lines:

- the verdict and `why`; a part says `part: 14 of 14 right; 6 held out, not run`;
- for each item, the cases that passed it in every run, of those where it was judged;
- each wrong case with its failed items and their `expected` and `got`; a held-out case by name and failed items only;
- the result file's path.

**A held-out case's values never reach the screen**: not its step, its labels, `expected`, `got` or the model's reason, in a progress line, a refusal, a stop or `why`. A line or a `why` about one, the run's or a `notRun` entry's, gives its name and its failed items or the kind of failure (label, fault, wrong grade), and quotes nothing of it; `--dry` does the same. Its entry in `cases` keeps the values. Today a refused label is quoted in its message (`layout.ts:98-103`, `:115`) and the progress line prints a stop's words (`run.ts:51-53`, `:177`).

## ADR changes, in the same diff

- `doc/decisions/0133-…`, its title: *a committed result* where it says *a committed summary*. §1: `results/<run>.json`, the result of one full run; a full run writes the snapshot. §7: a run's result is one JSON file, a part's in `LINGTAI_HOME` and a full run's committed; it holds the verdict and its reason, the commit the run started from, the model, the prompt's hash, the grader's number and every case's items; whatever a person reads is made from it. §8: a run takes one ability; one stopped by the cap or a fault is *incomplete* and says so in its result. §9: the command line above. *Consequences*: a change is argued with the results before and after.
- `doc/decisions/0134-…` §2: where it says the eval's summary says an entry is not measured, the eval's result. §7: a pass is one full run; a part is never a pass; the false-alarm limit is counted over both sets; a held-out case that failed and is then studied becomes an ordinary one, and a new one is written in its place.
- `doc/README.md`, the 0133 row: one committed JSON result for each full run, where it says a committed summary per run.
- `doc/glossary.md`, the table *Words in the evals* (there since `ddfa1ae1c`), three rows:
  - **Scenario**: a group of one ability's cases, named by what their step does; a folder under `cases/`.
  - **Part**: a paid run of some of an ability's ordinary cases. It is never a pass.
  - **Full run**: a run of every case of an ability, held-out ones included. Only it can pass, and only its result is committed.

## Edges

- **Ctrl+C or a crash**: no result is written, as today (#1996), and an older result stays the last one. Answers already saved stay in `LINGTAI_HOME`.
- **A fault, a label that finds no element or a wrong grade in the dry pass of an accepted part or full run** (not refused with exit 2): it stops before any paid call, exits 1 and saves an *incomplete* result in that run's usual place (a part's in `LINGTAI_HOME`, a full run's in the repository), with the case and the reason in `why`, no case graded and zero cost. Today both leave before the paid run starts (`layout.ts:155-159`, `:222-224`; `run.ts:174-189`), which would leave an old pass as the last thing seen. `--dry` alone says *broken* and writes nothing.
- **So the run's name is taken before the dry pass**: the run folder is made, and for a full run the repository is looked at, so a failed dry pass never writes over another run's result. Today the folder is made after it (`run.ts:215`).
- **Two runs in one minute**: refused by name before the first call, for parts and full runs alike.
- **A full run's result that cannot be written into the repository**: it is saved as `result.json` in the run folder with the verdict *incomplete* and the file in `why`, the screen says so, and it exits 1. Where that write fails too, the screen says both.
- **A `prompt.md`, `prompt.snapshot.md`, answer or `grade.json` that cannot be written**: *incomplete*, as today (`score.ts:39-43`), with the file in `why`.
- **A run that stops partway through a case**: the case is in `notRun`; its answers stay in `LINGTAI_HOME`.
- **The cap or a call over $0.30** in the held-out half: `incomplete`, never `passes` on the ordinary half alone.
- **A scenario with no case**: listed by `--list` as empty; naming it is refused as an empty choice.
- **`--list` with a missing or unreadable result, or one of another `format`**: says which of these, and does not fail.
- A daemon restart, a pause, a drain: not applicable.

## Out of scope

- Saying whether a new full run is needed: E3.
- The act eval (E5) and large pages (E8, E7).
- Turning `layout` on, and any paid run.
- `evals/README.md` (#1942).

## Done when

- [ ] `apps/cli/unit/` proves with fakes: a part writes nothing under the repository and says how many it left out; a part with one false alarm exits 1; a held-out case named in a paid run is refused and accepted by `--dry`; `--full` runs ordinary first and stops when they fail; one false alarm in each half fails a full run; each refusal in *Commands* exits 2 before any model call.
- [ ] And: a fault, an unresolved label and a wrong grade in the dry pass of a part and of a full run each write an `incomplete` result in that run's usual place, with the case, the reason, zero cost and no case graded, and `--dry` alone writes nothing; a failed write to the repository leaves an `incomplete` result in the run folder; a failed write of the prompt is `incomplete`; a full run that hits the cap or a fault writes one with cost and reason; an interrupted one writes none; a failed model call is *no answer*; a result already in the repository under the run's name, with an empty `LINGTAI_HOME`, refuses before any model call.
- [ ] And: a full run's file and a part's have every field of *The form*; the screen's lines are made from that data alone; a held-out case that is wrong, whose label does not resolve or that stops puts none of its values on the screen or in a `why`; no field holds a home path or session id where a failure's words and a model's reason had both; no Markdown result is written, `prompt.md` (part) or `prompt.snapshot.md` (full run) is where a first prompt was sent, and neither where none was; `--list` writes nothing and does not count the two old summaries.
- [ ] `--held-out` is gone.
- [ ] The ADR changes above are made, and *Words in the evals* has *Scenario*, *Part* and *Full run*.
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass; no number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up. Nothing reachable from `apps/cli/src/entry.ts` imports `apps/cli/src/evals/`.

## Related

- #1995 decided the grades and `--dry`; #1996 the paid run, the caps, `--held-out`, the summary, and none on Ctrl+C. This replaces its two half runs and its summary.
- The grading ticket (E2c) set the items and their words.
- The folders ticket (E2a) set `cases/<scenario>/<case>/`.
- ADR 0133, ADR 0134 §7.


===== FILE tickets/draft-7/E2c.md =====

| | |
|---|---|
| **Problem** | A wrong layout case is reported by one word, such as `miss` or `wrong element`: nothing says what was expected and what came, so a person opens raw answers to learn what to change. |
| **Want** | Each run of a layout case is graded on three items, `answer`, `element` and `result`, each judged one with what was expected and what came, and what passes layout is what passes today. |
| **Fix** | `gradeCalls` answers the items; today's grade is derived from them and the case's expected result; the screen and `grade.json` show the reasons. |
| **Watch out** | **No verdict may change**: all items must pass for a run to be right, there is no total, and the one false alarm layout is allowed stays. **A held-out case shows its name, grade and failed items only**, never expected and got. The agent never runs `pnpm evals`. |

---

**The evidence.**

- A run's grade is one of six words and `recovered` (`apps/cli/src/evals/layout.ts:183-188`), decided by `gradeCalls` (`:201-217`) over `namedLabelled` (`:192-198`).
- The screen prints the word (`apps/cli/src/evals/run.ts:51-56`) and `grade.json` holds the word (`run.ts:262`). What the model named, and why, stays in the raw answer.

`evals/grading.md` is the guide to graders. It is in the repository already and is not this ticket's to write.

## The items

In this order. Each is `pass`, `fail` or `not judged`.

| Item | Passes when | Not judged when |
|---|---|---|
| `answer` | the first call did not fail, `asPlace` reads its answer and its labels resolved | never |
| `element` | `namedLabelled` (`layout.ts:192-198`), used unchanged, is true of the first call | `answer` failed |
| `result` | the step ended as the case expects: `passed` for `pass`, `failed` for `fail` | `answer` or `element` failed |

`namedLabelled` compares A always, and B only where the label has a B: a null label is matched by naming none, and one ref for both is refused. So in a window case a right A with an extra, different B passes `element`, as it is right today, and a B that is the same ref as A fails it.

A run is *right* where all three pass. A case is right where all its runs are.

## Today's grades from the items

| `answer` | `element` | `result` | the case expects | grade |
|---|---|---|---|---|
| fail: the call failed, `asPlace` returned null or the first labels are null | not judged | not judged | either | `no answer` |
| pass | fail: an element whose label is not null got null, whatever the other got | not judged | either | `not found` |
| pass | fail: any other mismatch | not judged | `fail` | `miss` |
| pass | fail: any other mismatch | not judged | `pass` | `wrong element` |
| pass | pass | fail | `fail` (the step passed) | `miss` |
| pass | pass | fail | `pass` (the step failed) | `false alarm` |
| pass | pass | pass | either | `right` |

*Not found* is decided before any other mismatch (`layout.ts:208-211`): a wrong A with a missing B, where the label has both, is `not found`, never `miss` or `wrong element`. It is the runner's own reading too (`packages/verify/src/run.ts:940-945`).

A case's grade over its runs, and the verdict of a set, stay as they are (`score.ts:26-43`): a false-alarm case is one whose every wrong run is a false alarm, and the list's limit on those is unchanged.

## Reasons

- Every item that was judged holds `expected` and `got`, built by code from the values compared: for `answer`, whether it was read, with the failure where it was not; the snapshot line of each element compared, or `none` (in a window case B only where it made the item fail); a ref that is not in the snapshot, said as such; `passed` or `failed`, with the step's own message where it failed.
- The first answer's `reason` is kept beside the items as the model's reason, or null. It is never read to grade.
- Text from the browser or the model's runtime is written with no path under a person's home and no session id.
- The screen prints, under a wrong case, each failed item as `<item>: expected …, got …`. The last line, `N of M right`, stays.
- A second call is reported as today (`recovered`), and the items are the first answer's and the step's.

## ADR change, in the same diff

`doc/decisions/0133-a-prompt-is-measured-by-evals.md` §4, add: *Each case is graded by item, one for each thing that can go wrong on its own, each with what was expected and what came. A case is right where every item of every run passes; there is no total score. A model's own reason for its answer is shown beside the items and is never evidence that the answer is right. How to write a grader: [evals/grading.md](../../evals/grading.md).*

## Edges

- **One ref for both elements**, a window case too: `element` fails, as today's *other elements*.
- **A label that does not resolve** stops the case before any grade, as today (`layout.ts:156-159`): there are no items.
- **The label says an element is absent** and the model names none for it: `element` passes. Where it names one: `miss` or `wrong element` by what the case expects.
- **A first answer that cannot be read and a second that can**: `answer` fails; the second rescues nothing.
- **A fault of the measuring** (E1) or a harness stop: no items and no grade, as today.
- **Ctrl+C, the cost cap**: unchanged.
- Restarts, two runs at once, a pause: not applicable.

## Out of scope

- The result file, names and `--full`: E2b. The Markdown summary stays as it is here.
- Any change to the runner, a case, a label or `placePrompt`.
- A model grader.

## Done when

- [ ] `apps/cli/unit/` proves with fakes each row of *Today's grades from the items*.
- [ ] For each item, an answer that fails that item while the ones before it pass, the ones after it `not judged`.
- [ ] Both window cases: a right A with an extra, different B passes all three items and is *right*; a B that is the same ref as A fails `element`. A wrong A with a missing B is `not found`, whatever the case expects.
- [ ] Every judged item has `expected` and `got`; a failure message holding a home path and a session id is shown without them; a held-out case's line has neither `expected`, `got` nor the model's reason.
- [ ] The existing tests of the Markdown summary's counts and the verdict still pass with the grades derived from items.
- [ ] ADR 0133 §4 says it.
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass; no number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up.

## Related

- #1995 decided the grades and `recovered`; #1996 the scoring over three runs. Neither changes what passes here.
- The folders ticket (E2a) set `cases/<scenario>/<case>/`.
- ADR 0133 §3 and §4, ADR 0134 §7.


===== FILE tickets/draft-7/E5.md =====

| | |
|---|---|
| **Problem** | Nothing says whether a `do:` picks the right element and action, or whether the act then has its effect: the one trial graded the choice only, executed nothing, and missed that a drop-down cannot be chosen. |
| **Want** | `pnpm evals act/click`, `act/fill` and `act/select` run act's cases, each graded by item on both the choice and what the page then shows, on small made pages and two of real size. `--dry` proves them for nothing. |
| **Fix** | An act eval beside layout's: each case runs four production steps, the eval wraps the page so it sees every `Page.act`, and each page carries a few lines of script that write what happened, and one fixed script that says when a script failed. |
| **Watch out** | **The pages of real size come from the operator's commit of `evals/pages/`, which no *blocked by* shows**: where they are not there, stop and say so. **The runner skips every step after a failed `do:`**, so for an element that is not there the eval must read the page itself. **A fault is not a grade.** **A handler can write the right line and then throw.** **`result` sees only what the page writes in its text**, so every control on a page writes a line, not only the labelled one. The agent never runs `pnpm evals`, and cannot start Chromium. |

---

**The evidence.**

- All of act's steps use one prompt, `actPrompt` (`packages/verify/src/run.ts:127`), and the list's `act` entry is off (`packages/verify/src/abilities.ts:257-269`).
- The runner corrects some answers on purpose before acting: a tab, and a key pressed on the page (`run.ts:661-670`).
- After a failed `do:` the rest of the case is skipped (`run.ts:1081-1086`, `:1155-1161`).
- In the operator's trial on 2026-12-30 (20 cases on real board pages, not in the repository), 19 were right and one wrong: *click the card of PR #1960* clicked the whole card, and only the title link inside opens.

## A case

`evals/act/cases/<scenario>/<case>/`, with a page and a `case.json`, in the form the folders ticket (E2a) set. The scenarios are `click`, `fill`, `select`, `press`, `hover` and `scroll`. This ticket writes cases for the first three; the other three have none yet, so `--full` is refused for act.

The page holds a few lines of script that write what happened, such as `[opened PR #1960]`. A case is four production steps: open; check that the text is not there; `do:`; check that the text is there. **For an element that is not on the page** the four are: open; check that a forbidden effect's text is not there; `do:`; the same check again. That text is what the page would show had the step been carried out, such as `[deleted PR #1960]`, and `case.json` holds it. A label names one element; the page is made so that one is right. One `click` case is the title link on a card, where clicking the card does nothing.

`select` and `fill` both expect the action `fill`. `--dry` checks that the labelled element is a native `<select>` for `select` and is not one for `fill`; `Page` cannot be asked an element's kind today (`ports.ts:184-248`). For an element that is not on the page, `case.json` says which control was meant, and the folder must agree with it.

## The grade

The eval reads an answer with production's own reader, `asAct` (`packages/verify/src/run.ts:263`), which gets an `export`, is exported again beside `asPlace` in `packages/verify/src/index.ts`, and is not changed (ADR 0133 §4).

Each run is graded by item, as the grading ticket (E2c) grades layout: `pass`, `fail` or `not judged`, a judged one with what was expected and what came, and the model's own reason beside them. A run is right where every item in its list passes; there is no total.

| Item | Passes when |
|---|---|
| `answer` | the model's first answer could be read. Where it fails, every other item is `not judged`, and a second call is reported and rescues nothing (ADR 0133 §3) |
| `element` | the element is the labelled one |
| `action` | there was exactly one `Page.act` for the `do:`, its action is the labelled one and, where it is used, so is the value (a fill's text or option, a key, the direction a page is scrolled). A value is never compared for a click or a hover. No call and two calls both fail it |
| `result` | the page shows the labelled effect and no other: the lines its text gained are the labelled effect's, and it lost none. `got` lists every line it gained or lost, or `nothing` |

`element` is read from the call of `Page.act`, after the runner's own corrections; where the runner made none, from the first answer. `action` is read from the call alone; where there was none, `got` says so and names what the answer chose. Once `answer` passes, every item is judged whatever the others came to: a wrong element can still show the effect.

**An element that is not on the page**: the label says so and code proves it on the snapshot, as layout's `absent` does. Its four items are: `answer`; `element`, the first answer named none; `action`, `Page.act` was never called; `result`, no effect is labelled, so the text is unchanged and it expects `nothing`. The runner skips the last check after the failed `do:` (`run.ts:1155-1161`), so the eval reads the text itself before the page closes, whether or not that check ran. Such cases are for click, fill and select here (and hover later). At least one case is of this kind.

**A fault is not a grade.** A fault of the measuring or of the page ends the run *incomplete*; in `--dry` the ability is *broken*. The effect's text on the page before the act is a fault of the page. So is a `Page.act` that fails after the right choice: the model did its part. A wrong choice, a wrong value among them, stays the model's error even when `Page.act` fails.

**A script fault or a failed measurement overrides every grade**, a wrong choice and an unreadable answer among them: the run has no items.

## A script that fails

A handler can write the right line and then throw: `Page.act` succeeds (`run.ts:685-689`), the text is right, and `Page` shows no script error (`ports.ts:184-248`). So:

- Every HTML page of an act case has, first in `<body>` and before any other script, one `<script>` whose text the code holds. On `error` and on `unhandledrejection` it adds the line `[script error]` to the body. It is its own element, so that a syntax error in the page's other script still reaches it.
- The line in any read of the text is a fault of the page.
- Reading the cases refuses a page without exactly that script, or with a script before it, so no paid call is made.
- A control on a case's page never leaves the page, since the line would go with it.

A script that fails after the last read of the text is not seen. Nothing is added to `Page`.

## How a page shows what happened

- Every control on a page writes its own line, such as `[deleted PR #1960]`, when it is used, the labelled one and every other. A change the page makes with no control shows in its text (a menu that opens, a row that moves).
- The eval reads `Page.text` (the visible text, `packages/verify/src/ports.ts:212-216`) just before the act, or after `open` where no act is made, and again before the page closes, and compares the two line by line.

`--dry` runs each case with the label's answer as the model's, for no money, and every item must pass: so the labelled act shows its effect and no other. A case where it does not is wrong as written.

**What `result` cannot see**, said in a comment where the eval judges it, and in the README's row for act where it is there:

- a change that leaves the visible text as it was: a value set without a line, an attribute, a colour, focus, a scroll;
- a control that writes no line;
- a second tab, a dialog or a download;
- what happens after the page has settled.

With the right element and action `result` passes on a steady page, since `--dry` saw it. What its `got` adds is that a wrong act that did something is told from one that did nothing.

## Pages of real size

Two cases on the two act pages in `evals/pages/` (E8), one of them held out: the page copied into the case's folder, with the case's few lines of script.

## The PR card

The step names the link and the tool does not guess. Add to the `act` entry's `wrong` examples (`abilities.ts`) a step that clicks a whole card where only its title link opens, saying to name the link. Nothing reads the list into a prompt today, so this changes no run.

## What the runner does with them

Parts, names, refusals, the result file and where it goes are the commands ticket's (E2b). Its hashes and what `--dry` says are the freshness ticket's (E3), and act writes them. In the result file an act case has no `expect`; its `grader` starts at 1.

## ADR changes, in the same diff

- `doc/decisions/0133-…` §5: act comes next after layout, graded by item on the choice and on what the page then shows; then the seed's params (#1940), then value with state, which share a prompt, then count. `case-writing` stays where it is.
- `doc/decisions/0134-…` *Order of work*: the same order.

## Edges

- **The effect's text is already on the page before the act**: no grade, and `--dry` says so.
- **Two `Page.act` calls for one `do:`**: `action` fails.
- **A wrong action, element or value, and `Page.act` then fails**: a wrong grade, not a fault.
- **A label that matches no line, or several with no number**: stops before any model call, naming the case, as layout does.
- **A page's script fails**, after it wrote the right line too: a fault of the page, over any grade.
- **The page address carries the server's port**: it must not reach the prompt.
- **The cap, Ctrl+C, two runs in one minute**: as the runner handles them.
- A daemon restart, a pause, a drain: not applicable.

## Out of scope

- `press`, `hover` and `scroll` cases: E6.
- *Switch to the new tab*: it asks no model (`run.ts:641-646`) and `packages/verify/unit/run.test.ts` tests it.
- Turning `act` on, a false-alarm limit for it, and any paid run.
- Changing `actPrompt`.
- A model grader.

## Done when

- [ ] `evals/act/cases/` holds click, fill and select cases, each scenario with at least one ordinary and one held-out case, at least one case with an element that is not there, at least one drop-down, the title link on a card, and the two pages of real size, one held out.
- [ ] `apps/cli/unit/` proves with fakes: for each of the four items, an answer or a page that fails that item while every item judged beside it passes (for `answer`, the rest are `not judged`); a fake page that writes the effect and one thing more fails `result`, and its `got` lists both; a wrong act that writes a line and one that writes nothing have different `got`; a click's value is not compared; a second call does not rescue an unreadable first answer, on a missing element too; a missing element's `result` expects `nothing`.
- [ ] And: no `Page.act` and two of them each fail `action` on a present element; a missing element's case checks the forbidden text before and after the `do:`, makes no `Page.act`, and has its text read although the runner skipped the last check.
- [ ] And: a fake page whose act writes the right line and `[script error]` gives no grade, and so do that line with a wrong choice and with an unreadable answer; a page without the script, or with a script before it, is refused before any model call.
- [ ] An integration test on a real Chromium has a page whose click writes the right line and then throws, and one whose click leaves a rejected promise: both end in the fault. The agent writes it and does not run it; the operator runs it before the first paid run.
- [ ] And: a right choice with a failing `Page.act` gives no grade, and a wrong value with a failing one is a wrong grade; each other fault, the effect's text there before the act among them, gives no grade; a `select` case on a text field is refused, and the reverse; `--full` is refused.
- [ ] A unit test holds every `case.json` to the form, each case to its folder, every page to the fixed script, and that no page loads anything from outside.
- [ ] An integration test runs `--dry` over all act cases and requires the snapshot of each of the two large pages, as cases, to be over 300 lines. The agent writes it and does not run it. The operator runs `--dry` before the first paid run.
- [ ] The `act` entry has the wrong example and is still off.
- [ ] `evals/README.md`, where it is there, has a row for act.
- [ ] The ADR changes above are made.
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass; no number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up.

## Related

- The grading ticket (E2c) set how an item and its reason are written.
- #1995 and #1996 built the runner; #2003 added the picture before an act, which the eval's page passes through.
- #1997 decided that a saved page holds no name or text from a real project.
- ADR 0133 §3 and §4, ADR 0134 §2 and §7. `evals/grading.md`, the guide to graders.


===== FILE tickets/draft-7/changes.md =====

# Draft 7: what changed after audit 4

Changed from draft 6: `E2b.md`, `E2c.md`, `E5.md`, `edit-1938.md`, `plan.md` (one section). The other tickets and edits are unchanged. Also edited, outside the draft: `doc-grading-guide.md` (now version 4) and `results-format.md` (now version 3).

All four blocking findings were checked against `c3b2f0d2b` and hold.

## 1. E2c, the `answer` and `element` predicates

Checked: `layout.ts:192-198`, `:201-216`, `run.ts:940-945`. A right A with an extra B is right today, and `missing` is decided before `other`.

In `E2c.md`:
- *The items*: `answer` passes where the first call did not fail, `asPlace` reads it and its labels resolved. `element` is `namedLabelled`, unchanged: A always, B only where labelled, null labels included, one ref for both refused in a window case too.
- *Today's grades*: the first row is the call failed, `asPlace` null or the first labels null; the second is a non-null label that got null, whatever the other got. *Not found* comes before any other mismatch.
- *Edges*: a label that does not resolve stops before any grade.
- *Done when*: both window cases, and a wrong A with a missing B.

"The first labels are null" cannot happen through `recording` today, which stops at the first refused label (`layout.ts:156-160`). `gradeCalls` handles it, so the row keeps it.

## 2. E2b and the format, failed runs and what is written

Checked: `score.ts:93-97`, `:39-43`, `run.ts:174-189`, `:215`, `:227-235`, `evals-layout.test.ts:418-420`.

In `E2b.md`:
- *Where results go*: no Markdown **result**. `prompt.md` (part) and `prompt.snapshot.md` (full run) stay, where a first prompt was sent.
- *Edges*: a failed dry pass in an accepted part or full run saves *incomplete* in that run's usual place, with zero cost, no case graded and the reason; `--dry` alone writes nothing. A failed write to the repository saves *incomplete* in the run folder. A failed prompt write is *incomplete*.
- Added, because the first of those needs it: the run folder is made, and the repository looked at, **before** the dry pass, so a dry failure never writes over another run's result.
- *The form*: no field holds a home path or session id, `modelReason` named.
- *What the screen says*: a held-out case's values reach no progress line, refusal, stop or `why`. `--dry` follows the same rule, so a person opens `case.json` to mend a label.
- *Done when*: each of these.

In `results-format.md`: no Markdown *result*, and that the two prompt files stay.

## 3. E5, a missing element and a script fault

Checked: `ports.ts:184-248` has no script errors; `run.ts:685-689`, `:1155-1161`.

In `E5.md`:
- *A case*: the four steps for an element that is not there, with a forbidden effect's text checked before and after.
- *The grade*: `action` needs exactly one `Page.act`; none and two fail it. The text of a missing element's case is read before close although the last check is skipped.
- A script fault or a failed measurement overrides every grade, a wrong choice and an unreadable answer among them. A failing `Page.act` keeps draft 6's rule.
- New section *A script that fails*: a fixed `<script>` first in `<body>` writes `[script error]` on `error` and `unhandledrejection`; a page without it is refused before any paid call.
- *Done when*: a fake page that writes the right line and `[script error]`; an integration test on real Chromium whose handler writes the right line and then throws.

**The marker covers the case the audit names, so nothing was added to `Page`.** Its limits:
- It is read through `Page.text`. It is independent of `Page.act` and of the effect's lines, not of the text itself.
- It does not see a script that fails after the last read of the text. An error listener on `Page` would see a little further, up to the close.
- Two rules keep it from being lost: the handler is its own first script, so a syntax error in the page's script still reaches it; and a control never leaves the page.

## 4. Edit #1938

The audit's two sentences replace my second sentence. My third, *Read this body again before `lingtai:hold` is lifted*, is dropped because theirs says it. The unit-test line now uses a fake file system.

The other blocks still carry the live body's committed result, and say `--dry` writes nothing where it wrote the snapshot. Both are among what the new sentence says to reconcile.

## Notes

- `doc-grading-guide.md`: model grading and the comparison view are marked future work; three runs for finished cases only.
- `results-format.md`: `expect` is layout's and is gone from the act example; `commit` is the commit the run started from, and the snapshot is committed later with the result.
- `E2b.md`: the same about `commit`.
- E3: **unchanged**. *Which run decides* already says a finished result without hashes counts as *never measured*.

## Not taken

Nothing.


===== FILE tickets/draft-7/edit-1938.md =====

# Edit to #1938 (draft, not made)

The design does not decide the judge's eval, but it changes the runner's commands, which this body quotes, and what a run leaves.

- **Blocked by**: add E2b.
- **Title**: OLD `evals: a developer runs the acceptance-red judge prompt on labelled cases and gets a committed summary`, NEW `evals: a developer runs the acceptance-red judge prompt on labelled cases and gets a committed result`.
- **Body**: add, as the first line under the rule:

```
E2b changed the runner's commands and what a run leaves: one JSON result file, graded by item (`evals/grading.md`), whose `prompt` for this eval is its own wording and schema hashed as `promptIdOf` does, since the judge's prompt is on no list. E2b leaves the judge's commands and rule for committing results undecided. Before lifting the hold, reconcile the requested committed result, --model override and snapshot timing.
```

## 1. Table row **Want**

OLD:

```
| **Want** | A developer runs `pnpm evals judge-acceptance-red` and gets the production `acceptance-red` judge prompt run three times on each labelled case, graded line by line, with a summary committed under `evals/judge-acceptance-red/results/`: per-line accuracy, a confusion matrix over `code`/`cases`/`tooling`/`flaky`, the unreadable rate, cost. `--dry` builds every prompt and calls no model. |
```

NEW:

```
| **Want** | A developer runs `pnpm evals judge-acceptance-red` and gets the production `acceptance-red` judge prompt run three times on each labelled case, graded line by line, with one JSON result file committed under `evals/judge-acceptance-red/results/`, from which per-line accuracy, a confusion matrix over `code`/`cases`/`tooling`/`flaky` and the unreadable rate are counted, with the cost. `--dry` builds every prompt, calls no model and writes nothing. |
```

## 2. Table row **Fix**

OLD:

```
| **Fix** | One more eval on the runner #1996 built: `apps/cli/src/evals/judge-acceptance-red.ts` (imports the builder, grades), named in `run.ts`. What the two evals share (the caps, three runs, the summary's file) moves out of `layout.ts` only where this one needs it. The data in `evals/judge-acceptance-red/`: `cases/*.json`, `prompt.snapshot.md`, `results/`. Export what the eval needs from `@lingtai/conductor`'s index. |
```

NEW:

```
| **Fix** | One more eval on the runner #1996 built: `apps/cli/src/evals/judge-acceptance-red.ts` (imports the builder, grades), named in `run.ts`. What the two evals share (the caps, three runs, the result file) moves out of `layout.ts` only where this one needs it. The data in `evals/judge-acceptance-red/`: `cases/*.json`, `prompt.snapshot.md`, `results/`. Export what the eval needs from `@lingtai/conductor`'s index. |
```

## 3. **What exists to build on**, the runner

OLD:

```
- The runner, the caps, `--dry`, `--model`, the raw answers' folder and the summary's file name: as #1995 and #1996 built them. Read them before writing anything.
```

NEW:

```
- The runner, the caps, `--dry`, `--model`, the raw answers' folder and the result file: as #1995, #1996 and E2b built them. Read them before writing anything.
```

## 4. **What exists to build on**, the model

OLD:

```
and the summary says which ran.
```

NEW:

```
and the result says which ran.
```

## 5. **What exists to build on**, `promptVersion`

OLD:

```
The summary writes the same, so a summary and a run in the log can be matched.
```

NEW:

```
The result file writes the same, in `promptVersion`, so a result and a run in the log can be matched.
```

## 6. The paragraph about what a run leaves

OLD:

```
**The summary** (`results/<YYYY-MM-DD>-<HHMM>.md`): date, `promptVersion`, runtime and model, cases × runs, per-line accuracy, the confusion matrix, unreadable count, total cost, and *stopped at the $5 cap* when it did. Raw answers go to `LINGTAI_HOME/evals/judge-acceptance-red/<run>/`, never committed.
```

NEW:

```
**The result** (`results/<run>.json`, in E2b's form): date, `promptVersion`, runtime and model, cases × runs, each failed line's expected and got cause, total cost, and *stopped at the $5 cap* in `why` when it did. Accuracy, the confusion matrix and the unreadable count are counted from the cases, never stored. Raw answers go to `LINGTAI_HOME/evals/judge-acceptance-red/<run>/`, never committed.
```

## 7. **Edges**, the unit test

OLD:

```
- **`--dry` in a unit test**: writes the snapshot to a temporary directory the test names, never into the checkout.
```

NEW:

```
- **A run in a unit test**: writes its result and the snapshot through a fake file system the test hands in (as `RealDeps.fs`, `apps/cli/src/evals/run.ts`), never to disk.
```

## 8. **Done when**, the dry pass

OLD:

```
- [ ] `pnpm evals judge-acceptance-red --dry` builds every case's prompt, writes `evals/judge-acceptance-red/prompt.snapshot.md`, and calls no model.
```

NEW:

```
- [ ] `pnpm evals judge-acceptance-red --dry` builds every case's prompt, calls no model and writes nothing.
```

## 9. **Done when**, the tests

OLD:

```
the summary's numbers
```

NEW:

```
the numbers counted from the result
```

## 10. **Related**, ADR 0133

OLD:

```
summary committed,
```

NEW:

```
result committed,
```


===== FILE tickets/draft-7/plan.md =====

# Ticket plan: Lingtai's evals run in parts

- **Design**: *A part is for working, one full run is for passing*, version 2, sha256 `c8e7ca39e3278124c8318c8ef08887e629043d8da79399890f68843f7991c793`, approved (`approvals.md`, 2026-12-31 05:28 UTC; the design's header is from before that). Owner's answers to §8: 1 yes, 2 no (names only), 3 yes.
- **Decided since**: grading is by item (`doc-grading-guide.md`); a run's result is one JSON file (`results-format.md`, version 2), with the prompt's hash; a display comes later. Act has four items; `nothing else` is inside `result`.
- **Checked against**: `c3b2f0d2ba982dd8ddf37812555808a90f241aac`; `ddfa1ae1c` on `steven-zhc/studio` adds the glossary's *Words in the evals* (two documents, no code).
- The plan's questions and the rulings on both ticket audits are in the bodies.
- Nothing is published. Before publishing: commit `evals/grading.md` (the Chair, no ticket; E2c, E5 and #1942 cite it); replace `E1`…`E8` and `E2c` with issue numbers; set each *blocked by* in GitHub; hold every ticket.

## Changed since draft 6

The fourth audit's four blocking findings and its notes: E2c's `answer` and `element`, E2b's failed runs and held-out screen, E5's missing element and script fault, and the #1938 edit. No ticket, edge or title changed. `changes.md` lists each.

## Changed since draft 5

The three decisions above. E2c is new: layout's grading by item, split from E2b. Then the Chair's rulings: four items for act, no extra control, `prompt` by `promptIdOf`, three words for the glossary in E2b. `changes.md` lists each file.

## Changed since draft 4

Only this file: the owner's choice of E8 is recorded, as the third audit asked. The nine tickets and four edits are unchanged and were called ready.

## Changed since draft 3

The second audit's two blocking findings and three notes, applied by the Chair with the auditor's wording: E8 proves whose listener it is before any request; E2b saves an *incomplete* summary when a full run's dry pass finds a wrong label or grade; one line each in E1, E2b and E5.

## Changed since draft 2

- E2 is split: E2a moves the folders, E2b changes the commands. Nine tickets.
- E5 is also blocked by E3, and E7 by E5: they change the same files.
- E1 counts a failed `unstyled` read as a fault. E3 judges the newest finished run by today's limit.
- E5 and E6 say what a right choice is and how a value is compared. E8 has rules for isolation and for what may be saved.
- E4 names `option.label`; E7 the integration test's count. The #1940 and #1642 edits follow the code as it is now.

## Where the pages of real size come from

The owner chose E8 and the operator will commit the four pages before E5 or E7 starts.

## Requirements to tickets

| # | Requirement (design section) | Ticket |
|---|---|---|
| R1 | A broken measurement is never graded right; `--dry` too (§2, §3.5) | E1 |
| R2 | A run that met a fault ends *incomplete*, with cost and reason (§3.5, §4) | E2b |
| R3 | Ability / scenario / case folders, checked by code; names only, no tags (§3.1, §8.2) | E2a (layout folders), E2b (names), E5, E6 (act) |
| R4 | A part leaves held-out cases out and says how many; naming one in a paid run is refused; `--dry` accepts it (§3.2, §8.3) | E2b |
| R5 | `--full` runs ordinary first and stops if they fail; `--held-out` is removed (§3.2) | E2b |
| R6 | A studied held-out case becomes ordinary and a new one is written (§3.2) | E2b (ADR text) |
| R7 | Part results to `LINGTAI_HOME`; every full run to the repository; snapshot by a full run only (§3.3) | E2b |
| R8 | The command table, the refusals, `--model`, exit codes, `--list` (§4) | E2b |
| R9 | What a pass is (§4) | E2b |
| R10 | A result records how long a run took and the range of snapshot lines (§3.6, §7) | E2b |
| R11 | `--dry` says what needs a new full run; newest finished run decides; *never measured*; nothing turns on or off (§3.4) | E3 |
| R12 | A full run stops where a case's three first prompts differ (§3.4) | E3 |
| R13 | `fill` chooses a drop-down option by label; refuses a missing or doubled one (§5, §6.4) | E4 |
| R14 | Act graded on choice and effect; the eval wraps the page; missing elements (§3.5) | E5 (click, fill, select), E6 (press, hover, scroll) |
| R15 | *Switch to the new tab* is an ordinary test (§3.5) | none: `packages/verify/unit/run.test.ts` already tests it (from line 1080) |
| R16 | PR card: the step names the link; a wrong example on act's entry (§3.5) | E5 |
| R17 | Two pages over 300 snapshot lines for each ability, one held out, from the board on seeded data (§3.6) | E8 (the pages), E5 (act cases), E7 (layout cases) |
| R18 | About 24 act cases, a third held out (§6.6) | E6 |
| R19 | Act is next, then seed params, value with state, count (§3.7) | E5 (ADRs); `edit-1940.md` |
| R20 | Layout passes with the two large pages before it is turned on (§8.1) | E7 (ADR); turning on is the owner's edit |
| R21 | ADR 0133 §1, §5, §7, §8, §9; ADR 0134 §2, §7, *Order of work* (§6) | 0133: §1 E2a+E2b, §4 E2c, §5 E5, §7 E2b+E3, §8 E1+E2b, §9 E2b+E3. 0134: §2 E3, §7 E2b+E7, Order of work E5 |
| R22 | #1940 and #1942 are read again (§6) | `edit-1940.md`, `edit-1942.md` |
| R23 | The paid `--full` runs after steps 3, 6 and 7 | none: the owner's, not a ticket |
| R24 | Graded by item, each with a reason, all must pass, no total (decision 1) | E2c (layout), E5, E6 (act), E2b (screen) |
| R25 | A run's result is one JSON file, in place of the summary and any second record (decision 2) | E2b, E3 |
| R26 | The result carries the prompt's hash (decision 3) | E2b (`prompt`), E3 (`request`, `case`) |

## Tickets

Every ticket gets `lingtai:hold`.

| ID | Title | Kind | Blocked by | Body |
|---|---|---|---|---|
| E1 | evals: a measurement that failed is never graded right | `bug` | none | `E1.md` |
| E2a | evals: layout's cases sit in a folder for each scenario | `tech-debt` | E1 | `E2a.md` |
| E2c | evals: each layout case is graded by item, with what was expected and what came | `feature` | E2a | `E2c.md` |
| E2b | evals: a part of an ability runs for a quick answer, and only `--full` can pass | `feature` | E2c | `E2b.md` |
| E3 | evals: `pnpm evals --dry` says which abilities need a new full run | `feature` | E2b | `E3.md` |
| E4 | verify: `fill` on a drop-down chooses the option with that label, and refuses one missing or there twice | `bug` | none | `E4.md` |
| E8 | evals: a developer's script saves four board pages of real size to `evals/pages/` | `feature` | none | `E8.md` |
| E5 | evals: act's click, fill and select are graded on the choice and the effect | `feature` | E2b, E3, E4, E8 | `E5.md` |
| E6 | evals: act's eval covers press, hover and scroll, and act can run `--full` | `feature` | E5 | `E6.md` |
| E7 | evals: layout has two pages of real size, one of them held out | `feature` | E2b, E5, E8 | `E7.md` |

Acceptance for each is its *Done when*. The edges, the issue edits below included, have no cycle.

**E5 and E7 also wait for the operator's commit of `evals/pages/`.** GitHub's *blocked by* lifts when E8 lands, not when the pages are committed, so both stay held until the commit is on the branch.

### Why each is one landable unit

| ID | Why it lands alone | Size and risk |
|---|---|---|
| E1 | A change to how one eval treats one fault. | Small: `layout.ts`, one test file, one ADR sentence. |
| E2a | A move with today's commands working as before. | Broad and mechanical: 20 folders, three test files. |
| E2c | The grade changes form and no verdict changes; the reasons show on the screen and in `grade.json` at once. Split from E2b, which was already the largest. | Small: `layout.ts`, `run.ts`'s line, their tests, one ADR paragraph. |
| E2b | Names, `--full`, scoring, the result file and where it goes are one command's contract: a piece of it alone leaves a command that misleads, and a result file for today's two half runs would be neither a part nor a full run. | **The largest.** `run.ts`, `score.ts`, `layout.ts`, their tests, 2 ADRs, the glossary. |
| E3 | Adds two hashes to the result and one comparison; before it, every full run is simply *never measured* by it. | Medium. |
| E4 | One action on one kind of element; useful to acceptance with or without any eval. | Small. |
| E8 | A script and tests of it with fakes; nothing reads it. | Medium. Not proven until the operator runs it. |
| E5 | One eval with its cases; `--full` is refused by E2b's rule while three scenarios are empty. | Large. |
| E6 | Cases for three more scenarios on E5's runner. | Medium. |
| E7 | Two cases and their counts. | Small. |

- E6 is blocked by E5: the design lists no edge for step 6, but it adds cases to the eval step 5 builds.
- No Epic: ten tickets are readable from their edges.
- No separate documentation ticket for the ADRs: they change with the step that makes each true, which overrides the planner role's default. The README stays #1942.
- E4 also edits ADR 0132 §2's `do:` row, which the design does not name.
- No `## Use cases` section: none of these has a page a person uses. CLAUDE.md gives a ticket without that section `brief`, and #1995, #1996, #1997 and #2003 are `feature` tickets that landed that way.
- E5 and E7: the labels are proven by `--dry`, which an attempt cannot run. The operator runs it before the first paid run.

## Owner's runs, not tickets

1. After E8: run its script, check the four line counts, read the diff, commit `evals/pages/`, then lift the holds on E5 and E7.
2. `pnpm evals --dry` before the first paid run of E5's and E7's cases.
3. After E3, E6 and E7: `pnpm evals act --full` and `pnpm evals layout --full` (the design estimates about $0.10 and $0.05).

## Later work, no ticket

- **A display** of the result files (Markdown or HTML): what is newly wrong and newly right since the last full run, the count for each item, each wrong case with its reasons; a held-out case by name and failed item only.
- **A model grader** (`evals/grading.md`, question 4): no ticket here builds one. The first eval that needs it is case writing.

## Edits to open issues (drafts only; no issue was changed)

| Issue | What changes | Edges | Draft |
|---|---|---|---|
| #1942 `evals/README.md` | parts, `--full`, `--list`, when a new run is needed; the JSON result, the link to `evals/grading.md`, its title | add E3; remove #1938, #1940, #1642 | `edit-1942.md` |
| #1940 seed params | two exports, not three; scenarios, held-out cases, the changed runner, items and the result file, its README row, line numbers | add E2b; remove #1938 | `edit-1940.md` |
| #1938 acceptance-red judge | its title, the sentences about the summary and `--dry`'s snapshot, and one line: read again before its hold is lifted | add E2b | `edit-1938.md` |
| #1642 `check: style` | one scenario folder, `--full`, items and the result file, its README row, line numbers; stays parked | add E2b | `edit-1642.md` |
| #1941 cold reviewer | nothing: the design does not decide its eval | unchanged | none |
| #1725, #1844, #1735, #1414, #1335, #1478, #340, #304 | nothing: not about evals | unchanged | none |

Closed work that no ticket here repeats: #1994 (a call can end at the first answer that does not fit), #1995 (the layout runner, grades, `--dry`), #1996 (the paid run, caps, `--held-out`, summary), #1997 (20 layout cases, 6 held out), #2003 (the picture before an act).

## Found while planning, in no ticket

- `pnpm e2e:start` and the seeds keep an exported `LINGTAI_DATABASE_URL` (`e2e/env/child-env.ts:11-15`, `e2e/seeds/lib/main.ts:87`), which beats the new store's file (`packages/env/src/index.ts:709`): from a shell that exports it, they would read and write the real log. E8 guards only the processes it starts.
- `doc/council/workflow.md` is not in the tree at the revision checked; it was read from an Orca checkpoint commit (`c619afa6e`).


===== FILE results-format.md =====

# The result of an eval run is data (version 3, 2026-12-31; owner's decision in chat, not reviewed)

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
      "right": false,
      "runs": [
        {
          "right": false,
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


===== FILE doc-grading-guide.md =====

# Draft: `evals/grading.md` (version 4, not reviewed, not in the repository's docs yet)

ADR 0133 §4 gets the decision in three sentences and links here. `evals/README.md` (#1942) links here.
The parts on items, reasons and the result describe what E2b and E5 are to build; none of it is built today.

---

# Writing a grader

A grader says what a model's answer got right and wrong, and why. A person who reads only the result
should know what to change next.

## Four questions, in this order

| | Question | Graded by | Effect |
|---|---|---|---|
| 1 | Was the run valid? A wrong label, a broken page or a failed measurement is not the model's fault. | code | no grade; the run is *incomplete* |
| 2 | Was it right? One item for each thing that can go wrong on its own. | code | every item must pass |
| 3 | Was it steady and cheap? Three runs alike, a second call needed, cost, time. | code | reported only |
| 4 | Was it good, where code cannot tell? | a model, against a rubric (**future work: nothing builds it**) | reported only, until a person has checked it against their own scores |

There is no total score. A total can hide a missed fault behind good marks elsewhere.

## Items for question 2

| Item | Right when | layout | act |
|---|---|---|---|
| `answer` | the first answer could be read | yes | yes |
| `element` | it named the labelled element or elements | yes | yes |
| `action` | the labelled action, and its value where it has one | | yes |
| `result` | layout: the measurement agrees with the label; act: the page shows the labelled effect **and no other** | yes | yes |

An item that could not be judged because an earlier one failed is `not judged`, never `failed`.
A new ability picks from these and adds one only for a mistake none of them would show.

## Every item has a reason

- **By code**: what was expected and what came, from the values compared:
  `element: expected link "Fix login" (e14), got article "PR #1960" (e12)`.
- **The model's own reason** for its answer is shown beside it. It helps to find the cause. It is never evidence
  that the answer is right.

## When a model grades (future work)

No eval has a model grader yet. These are the rules for the first one.

1. Use it only where code cannot tell: a claim's wording, a page's appearance.
2. One question for each call. Never "is it good?" for everything at once.
3. A score from 1 to 5, with what each score means written down and an example of each. 4 and above passes.
   If two people cannot agree on what separates a 3 from a 4, use pass or fail instead.
4. **The reason comes first, then the score.** A score with no reason is not a grade.
5. It may answer `unknown`. That is counted apart and goes to a person.
6. Before its score counts, a person scores about 20 answers without seeing the model's, and the disagreements
   are read. Do it again when the rubric or the grading model changes.

## The result is data

A run saves JSON: for each case whose three runs finished, and each of those runs, every item with what was expected and what came, and the
model's own reason; and once for the run, the model, the prompt's hash, the grader's version and the commit. Whatever a person reads is
made from that file, and nothing is kept only in a display. A case that did not finish is named with why, and has no runs.

**A view of it is future work**; the run's lines on the screen are all there is. It should answer, in this order: the verdict and why; what is newly wrong and newly right since the last full run; how many
cases passed each item; each case that is not right, with its reasons; then scenarios, cost and time.

A held-out case that is not right is shown by name and failed item only. Reading more of it makes it an ordinary
case, and a new one is written in its place.

## Check the grader

- One unit test for each item, with an answer that fails that item and no other.
- `--dry` gives the labelled answer to every case and must grade all of them right.
- When a prompt is changed because of a wrong case, open its raw answers first: the grader may be what is wrong.
