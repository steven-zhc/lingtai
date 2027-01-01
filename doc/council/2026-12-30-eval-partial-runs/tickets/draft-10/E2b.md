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
          "grade": "miss",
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
- `grade`, `items`, `modelReason` and their words are the grading ticket's (E2c); an eval with no grade words leaves `grade` out. `secondCall` is null, or `{ "recovered": true }` or `false`.
- Totals for an item, a grade or a scenario are counted from `cases` and never stored. The verdict is stored.
- A held-out case has the same data as any other.
- **No field holds a path under a person's home or a session id**: `why`, `step`, `expected`, `got`, `modelReason`, each `notRun` reason and every other string is cleaned before it is written. A file of the run is named from the run's folder or the repository.
- A reader that meets another `format` says so and does not guess.

E3 adds `request`, `case` and `page` to each case and each `notRun` entry; this ticket writes none of them.

## What the screen says

Made from the same data, after the run's own progress lines:

- the verdict and `why`; a part says `part: 14 of 14 right; 6 held out, not run`;
- for each item, the cases that passed it in every run, of those where it was judged;
- each wrong case with its failed items and their `expected` and `got`; a held-out case by name and failed items only;
- the result file's path.

**A held-out case's values never reach the screen**: not its step, its labels, `expected`, `got` or the model's reason, in a progress line, a refusal, a stop or `why`. A line or a `why` about one, the run's or a `notRun` entry's, gives its name and its failed items or the kind of failure (label, fault, wrong grade), and quotes nothing of it; `--dry` does the same. Its entry in `cases` keeps the values. Never echo parse errors containing file text: a file that does not parse is named, and the parser's message is not printed (today `layout.ts:50` puts it in a case's refusal). Today a refused label is quoted in its message (`layout.ts:98-103`, `:115`) and the progress line prints a stop's words (`run.ts:51-53`, `:177`).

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
- **Two full runs in one minute from two `LINGTAI_HOME`s on one checkout**: both can pass that look. Write complete JSON to a unique sibling temporary file, then link it exclusively into place (as `writeWhole` does, `apps/cli/src/doc-images.ts:212-245`). Ignore temporary files. Keep the local fallback: the later run's link fails, which is a write that failed, by the next rule. So no reader meets half a result, which would hide an older pass behind a newest that cannot be read, and no lock is built.
- **Give each invocation a unique `runStamp` component.** Today it holds the run's minute, the case and the number (`run.ts:256`), the call id is built from it (`packages/verify/src/run.ts:427`) and the Claude session id from that (`apps/cli/src/verify.ts:132`, `packages/agent/src/claude-code.ts:92-99`), so two invocations in one minute ask for one session. The test of the ids changes with it (`apps/cli/unit/evals-layout.test.ts:413-416`).
- **A full run's result that cannot be written into the repository**: it is saved as `result.json` in the run folder with the verdict *incomplete* and the file in `why`, the screen says so, and it exits 1. Where that write fails too, the screen says both.
- **A `prompt.md`, `prompt.snapshot.md`, answer or `grade.json` that cannot be written**: *incomplete*, as today (`score.ts:39-43`), with the file in `why`.
- **A run that stops partway through a case**: the case is in `notRun`; its answers stay in `LINGTAI_HOME`.
- **The cap or a call over $0.30** in the held-out half: `incomplete`, never `passes` on the ordinary half alone.
- **A scenario with no case**: listed by `--list` as empty; naming it is refused as an empty choice.
- **`--list` with a missing or unreadable result, or one of another `format`**: says which of these, and does not fail.
- A daemon restart, a pause, a drain: not applicable.

## Out of scope

- Saying whether a new full run is needed: E3.
- Saying what got better or worse since an earlier run: E9.
- The act eval (E5) and large pages (E8, E7).
- Turning `layout` on, and any paid run.
- `evals/README.md` (#1942).

## Done when

- [ ] `apps/cli/unit/` proves with fakes: a part writes nothing under the repository and says how many it left out; a part with one false alarm exits 1; a held-out case named in a paid run is refused and accepted by `--dry`; `--full` runs ordinary first and stops when they fail; one false alarm in each half fails a full run; each refusal in *Commands* exits 2 before any model call.
- [ ] And: a fault, an unresolved label and a wrong grade in the dry pass of a part and of a full run each write an `incomplete` result in that run's usual place, with the case, the reason, zero cost and no case graded, and `--dry` alone writes nothing; a failed write to the repository leaves an `incomplete` result in the run folder; a result that appears there between the look and the write is not replaced, and the run ends the same way; a write interrupted halfway leaves no file under the run's name; two invocations in one minute send no call id in common; a failed write of the prompt is `incomplete`; a full run that hits the cap or a fault writes one with cost and reason; an interrupted one writes none; a failed model call is *no answer*; a result already in the repository under the run's name, with an empty `LINGTAI_HOME`, refuses before any model call.
- [ ] And: a full run's file and a part's have every field of *The form*; the screen's lines are made from that data alone; a held-out case that is wrong, whose label does not resolve or that stops puts none of its values on the screen or in a `why`; a case or result file that does not parse is named with none of its text; no field holds a home path or session id where a failure's words and a model's reason had both; no Markdown result is written, `prompt.md` (part) or `prompt.snapshot.md` (full run) is where a first prompt was sent, and neither where none was; `--list` writes nothing and does not count the two old summaries.
- [ ] `--held-out` is gone.
- [ ] The ADR changes above are made, and *Words in the evals* has *Scenario*, *Part* and *Full run*.
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass; no number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up. Nothing reachable from `apps/cli/src/entry.ts` imports `apps/cli/src/evals/`.

## Related

- #1995 decided the grades and `--dry`; #1996 the paid run, the caps, `--held-out`, the summary, and none on Ctrl+C. This replaces its two half runs and its summary.
- The grading ticket (E2c) set the items and their words.
- The folders ticket (E2a) set `cases/<scenario>/<case>/`.
- ADR 0133, ADR 0134 §7.
