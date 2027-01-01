raw: Council ticket audit, draft 10: your findings on draft 9

All four findings were accepted. Below is the full text of every file that changed since the draft 9 you read; every other draft is byte for byte the same. Two additions you have not seen: each run in a result carries `grade` (E2b), so that E9 can say how a mistake changed; and a parser's message is never printed for a case file either. The changed-page rule is marked in `plan.md` for the owner to approve with publication; that is the Chair's to ask, not a finding.

Check only: that each finding is settled by the text as it stands, against the code; that the new text brings no new fault; and that the whole plan can be published. Call something blocking only if an agent building the ticket would build the wrong thing or lose a result; list the rest as notes.

Same rules as before: read only, no eval, no model call, nothing on GitHub.
Return at most 300 words, starting with `raw:`, as `worker_done`: a verdict for each finding, whether the whole plan is ready, exact replacement text for anything blocking.


===== FILE tickets/draft-10/E2b.md =====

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

===== FILE tickets/draft-10/E3.md =====

| | |
|---|---|
| **Problem** | Nothing sees that a passed result went stale: what is compared is the prompt's wording built over placeholders and the model, so a new case, a changed page or a changed snapshot format leaves it standing. |
| **Want** | `pnpm evals --dry` costs nothing and says for each ability `no new run needed`, what changed, `failed`, `never measured` or `broken`, by today's limit. |
| **Fix** | A full run's result file carries, for each case, a hash of the exact prompt and schema sent, one of the step, expected result, labels and held-out mark, and one of its page; the dry pass builds all three again and compares them, and the model's name. There is no second record. |
| **Watch out** | **The hash is of each case's first request exactly as it was sent, with nothing stripped**, so what differs from one run to the next, such as the page server's port, must never be in a request, or every result is always stale. A run that stopped after its ordinary cases can never become a pass, whatever the limit. |

---

**The evidence.**

- `promptIdOf` hashes the prompt and schema of an entry's asks (`packages/verify/src/abilities.ts:319-323`), and those are built over placeholders such as `<snapshot>` (`:70-80`).
- `measured` compares that hash and the models with what the entry passed with (`:331-339`). It reads no case, no page and no snapshot.
- `--dry` today proves labels and prints grades only (`apps/cli/src/evals/run.ts:174-184`).

## The three fields

The result file and its form are the commands ticket's (E2b). This adds, to each case in `cases` and each entry in `notRun`, of a full run and of a part:

- `request`: SHA-256 of the first request's prompt and schema, exactly as sent. Nothing else of the call is in it: `callId` differs every time (`packages/verify/src/ports.ts:74-75`).
- `case`: SHA-256 of the step, expected result, labels and held-out mark.
- `page`: SHA-256 of the case's `page.html`, byte for byte; a case with no page has none.

A case the run did not send to the model has the `request` its free dry pass built; where the run ended before that, it has none of the three.

## What needs a new full run

| What changed | `--dry` says |
|---|---|
| the prompt, the schema, the model, the snapshot's format, what the model sees of a page | run again |
| a case added or removed; its step, expected result, label, held-out mark or page file | run again |
| the code that measures, clicks or grades, `grader` is the same, and the dry pass is still right | no new run needed |
| what counts as right: the eval's `grader` is another number | run again |
| the same, and the dry pass is wrong | *broken* |
| the limit for false alarms | the saved counts are judged again by today's limit |
| a case's name or its `why`; time; any other commit | no new run needed |

A page's file counts, a style included, because it can change where the snapshot does not while the dry pass stays right. In the `hidden-element` case, a first answer that names no second element is asked again (`packages/verify/src/run.ts:940-945`); the dry model names none both times (`layout.ts:169-180`), but a live retry can name the other button, and a style that lines it up turns a right case into a miss.

## Which run decides

- The newest **finished** full run: one that passed or failed, including one that stopped early because its ordinary cases failed.
- Its saved counts, counted from its `cases`, are judged by today's limit, in both directions. Where that differs from its `verdict`, `--dry` says both. Where its `grader` is another number, its counts are not judged: run again.
- A run that stopped after its ordinary cases can never become a pass: its held-out cases were not run.
- Where it fails by today's limit, `--dry` says it failed, and never `no new run needed`.
- An *incomplete* run is not finished, so an older finished run still decides. `--dry` and `--list` also say that a later run did not finish.
- Only a full run's result in the repository is read. A part's never is.
- A result that is missing, or a finished one without these hashes, counts as *never measured*; the two `.md` summaries of 2026-12-31 are never read. Where the newest result cannot be read, or has another `format`, the ability is *never measured* and `--dry` says why: no older one is used instead.
- A full run also stops, `incomplete`, if a case's three first prompts differ: the page is not steady.
- `--dry` answers for a whole ability. For a part it proves the labels and says nothing about freshness.
- `--dry` exits 0 when every label is right, whether or not a new run is needed.

## ADR changes, in the same diff

- `doc/decisions/0133-…` §7: each case in a result carries `request`, `case` and `page`, three hashes. §9: what `--dry` says.
- `doc/decisions/0134-…` §2: `pnpm evals --dry` also says when a full run is needed, by the table above. What the list keeps is unchanged.

## Edges

- **The dry pass stops on a fault**: the ability is *broken*, the command says why and exits 1.
- **Two cases with the same three hashes**: both count; the lists are compared with their repeats.
- **Ctrl+C or a crash** leaves no result, so `--dry` and `--list` cannot mention that run.
- **A renamed or moved case**: no new run, so cases are matched by content and never by name.
- **Only incomplete runs so far**: *never measured*, and that a later run did not finish.
- **Another computer builds another prompt**: a needless run, never a false pass.
- **A result of another `format`**: said so, *never measured*, never an error that ends the command.
- **Several abilities**: one broken ability does not hide the others' answers.
- A restart, a pause, a drain: not applicable.

## Out of scope

- `measured()`, an entry's `passed` and the result's `measured` field stay as they are; a person records `passed` as today.
- Turning an ability on or off.
- Changes to the code that corrects a model's odd answers: the dry pass answers from the labels and can miss them. Unit tests cover that code.
- `lingtai doctor`.

## Done when

- [ ] `apps/cli/unit/` proves with fakes each row of the table and each rule of *Which run decides*: a tighter and a looser limit, a run that stopped after its ordinary cases, and an unreadable newest result beside an older pass.
- [ ] A unit test: the same case served on two different ports gives the same `request`, `case` and `page`.
- [ ] A unit test: a changed style in a page leaves `request` and `case` as they were, changes `page`, and `--dry` says run again.
- [ ] A unit test: a newest finished result with another `grader` says run again.
- [ ] A unit test: a full run whose three first prompts differ ends `incomplete`.
- [ ] A unit test: `--dry` writes nothing.
- [ ] An integration test runs `--dry` twice on a real Chromium and gets the same hashes. The agent writes it and does not run it.
- [ ] Every eval the runner has when this is built writes the three hashes, and no other file holds them.
- [ ] The ADR changes above are made.
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass; no number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

## Related

- #1993 decided the list of abilities and what `passed` holds.
- #1996 decided what a run committed. The commands ticket (E2b) replaced that with the result file and decided that only a full run is committed.

===== FILE tickets/draft-10/E9.md =====

| | |
|---|---|
| **Problem** | After a few rounds of changing a prompt nothing says whether it got better or worse: a run prints its own wrong cases and reads no earlier result. |
| **Want** | Every paid run ends by saying which cases got better and which got worse since an earlier run, in one word, and `pnpm evals --history <ability>` shows the runs in order for free. |
| **Fix** | A comparison counted from two result files, printed and never stored; `--against <run>` names the earlier run; `--history` lists them. |
| **Watch out** | **A comparison never changes a verdict or an exit code.** **Only the same case is compared, its page included**: a case that changed is left out and counted, never scored as better or worse. **It prints no case's values**, so a held-out case stays unread. The agent never runs `pnpm evals`. |

---

**The evidence.**

- Today's summary counts grades and names the wrong cases of its own run (`apps/cli/src/evals/score.ts:152-205`).
- `run.ts` writes it (`apps/cli/src/evals/run.ts:286`) and reads no earlier one: its only `readFile` is the page server's (`:356`).
- A run is named by its UTC minute, `YYYY-MM-DD-HHMM` (`score.ts:119`).
- A case that is a false alarm and one that names another element are both not right, but a set can pass with the first and never with the second (`score.ts:26-43`).

The result files are the commands ticket's (E2b). Their hashes `request`, `case` and `page` are the freshness ticket's (E3).

## What a paid run says at its end

After its own lines, for a part and a full run alike. Every eval the runner has does it, because the runner does.

```
compared with 2027-01-05-0930 (full, prompt bdae62c4535a; this one 9f0c1d2e3a4b)
same (18 compared; that run passes, this one fails): 0 newly wrong, 0 newly right, 1 still wrong; 2 left out (2 page changed)
still wrong  align/held-x (held out): result -> element
answer 18/18 -> 18/18   element 18/18 -> 17/18   result 17/18 -> 17/17
cost $0.030 -> $0.031, 100 s -> 104 s (that run graded 20 cases, this one 20)
```

- The run compared with, `part` or `full`, and both `prompt` hashes; where they are equal it says so.
- **Where the two models differ, that is said first**, and the rest follows.
- The word, the counts, and how many cases were left out, by reason.
- Each case newly wrong and still wrong by name, with the items that failed now; each newly right by name. An ordinary case also shows how many of its three runs were right, then and now (`3/3 -> 1/3`). **A held-out case shows its name and failed items only.**
- A case still wrong whose kind of mistake changed says it, then and now: its grade (`caseGrade`, over its runs' `grade`), as in `false alarm -> wrong element`. For a held-out case, or an eval with no grades, the failed items then and now.
- For each item, the cases that passed it, then and now, counted as the run's own lines count them, over the compared cases only.
- Cost and time, then and now. They are each whole run's, so both numbers of graded cases are beside them; calls with no price are counted apart.

Nothing else of a case is printed: no step, `expected`, `got` or model's reason.

## The word

Over the compared cases, by each case's `right`:

| newly wrong | newly right | word |
|---|---|---|
| one or more | none | *worse* |
| none | one or more | *better* |
| one or more | one or more | *mixed* |
| none | none | *same* |

*Cannot compare*, with why: there is no earlier run; no earlier run shares a case; or the two have another `grader`. Cost and time are still shown where there is an earlier run.

**Wherever the word is printed, the count of compared cases is beside it, and where both runs are full, both verdicts.** So *same* cannot hide a lost pass.

Cost, time, the item counts and how many of three runs were right never decide the word.

**One case changing is weak evidence.** Three runs of a few cases can differ by chance, so a `better` or `worse` by one case is a reason to read it, not a proof.

## The same case

Over the cases each run graded (its `cases`):

1. A case is paired with one of the other run that has the same `case` hash (step, expected result, labels, held-out mark) and the same `page` hash. Where either run has that pair of hashes more than once, the names must be equal too. **These are the compared cases**, a renamed one among them. A case with no page (the judge's) is paired on `case` alone.
2. The cases left over are paired by name, each once, only to say why they are left out, by the first that holds: `no hashes` (either has no `case`), `case changed`, `page changed`.
3. Each case still left over is counted once, on its own side: `only in this run` or `only in that run` (another part, held out, stopped, added or removed).

## Which earlier run

- Results are read from both places: `evals/<ability>/results/*.json` in this checkout, and `LINGTAI_HOME/evals/<ability>/<run>/result.json`. Where both hold one run's name, the repository's is read.
- **The default** comes from the finished results (`passes`, `fails`, `right`, `wrong`) older than this run, newest first. One that cannot be read, or has another `format`, is named and skipped. One with another `grader` ends the search: *cannot compare*. Otherwise the first with a compared case is taken, and one with none, its pages all changed among them, is skipped. Where the search runs out, it says *no earlier run* or *no earlier run shares a case*, whichever is so.
- `--against <run>` names another, such as the one from before a set of changes, whatever its verdict or time. One that is in neither place, cannot be read or has another `format` is refused before anything is spent (exit 2), by its name, quoting nothing of the file. `--against` is refused with `--dry` and `--list`.
- A full run may be compared with a part, over the cases they share, so its held-out cases are left out. Where the run compared with is a part and an older finished full run exists, one more line names that one, for `--against`.
- A run that is itself *incomplete* is compared over the cases it graded, and the lines say it did not finish.

## `pnpm evals --history <ability>`

One line for each run of the ability found in the two places, oldest first, so the newest is last: its time, `part` or `full`, `prompt`, model, right cases of graded ones, and the word against the line before (`-` on the first), as *The word* says it. An incomplete run says so.

The history's baseline is always the line before, not the run's own default, so its word can differ from what was printed after that run. A result that cannot be read is a line with its run's name that says so, and the line after it is *cannot compare*.

It reads result files only: no browser, no model, no case file. It writes nothing and exits 0, with no runs too. It takes one ability and no other flag or name; an unknown ability is refused (exit 2).

## Never stored

The comparison is counted each time from two results. No field is added to a result and no file is written. No Markdown, no HTML.

## ADR changes, in the same diff

- `doc/decisions/0133-…` §7: a run says what got better and worse since an earlier one, over the same cases and pages; it is counted from the two results, never stored, and changes no verdict. §9: `--against` and `--history`.

## Edges

- **The first run of an ability**: *cannot compare: no earlier run*.
- **Reading the earlier results fails**: *cannot compare*, with why; the run's verdict and exit code are its own.
- **A part from another branch or worktree sharing `LINGTAI_HOME`** can be the default: the first line names it, and `--against` picks another.
- **A full run committed on another machine with a later time** is not older, so not the default.
- **An empty `LINGTAI_HOME`**: only the committed full runs are there.
- **Ctrl+C or a crash**: no result, so no comparison; a run folder with no `result.json` is passed over in silence.
- **A full run whose repository write failed** left an *incomplete* result in `LINGTAI_HOME`: never the default.
- **One change to every page** (act's fixed script): every earlier run is skipped, and it says *no earlier run shares a case*.
- **Two runs at once**: each reads what is there when it ends.
- A daemon restart, a pause, a drain: not applicable.

## Out of scope

- A Markdown or HTML view.
- Any test of whether a difference is more than chance.
- Cost or time for each case.
- What passes, and what `--dry` says.

## Done when

- [ ] `apps/cli/unit/` proves with fakes each of the five words; that cost, time and runs right out of three change none; both verdicts where both runs are full; and a false alarm that becomes a wrong element, which reads *same* and says both.
- [ ] And: a renamed case is compared; a rename that reuses an old name pairs the renamed one by its hashes and counts the new one `only in this run`; a repeated pair of hashes pairs only equal names; each reason, in its order; each case left over counted once; another model is said first.
- [ ] And: the default takes the newer of a part and a full run; passes over an incomplete one; names and skips an unreadable one; stops at another `grader`; skips one with no compared case, its pages changed among them; says *no earlier run* and *no earlier run shares a case* apart; reads the repository's where a name is in both places.
- [ ] And: `--against` with a missing or unreadable run exits 2 before any model call; a full run compared with a part names the older full run.
- [ ] And: verdict and exit code are the same with no earlier run, a worse one and an unreadable one.
- [ ] And: for held-out cases show only names and failed items. Never echo parse errors containing file text, including in history or `--against` refusals.
- [ ] And: `--history` orders and prints as above, with the compared count, *cannot compare* after an unreadable line; it calls no model, starts no browser and writes nothing; a paid run writes nothing for its comparison.
- [ ] ADR 0133 §7 and §9 say it.
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass; no number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up. Nothing reachable from `apps/cli/src/entry.ts` imports `apps/cli/src/evals/`. The agent does not run `pnpm evals`.

## Related

- The commands ticket (E2b) set the result file, where each kind of run keeps it, and that a held-out case's values never reach the screen.
- The freshness ticket (E3) set `request`, `case` and `page`.
- #1996 decided the caps and the summary that E2b replaced.
- ADR 0133, ADR 0134 §2.

===== FILE tickets/draft-10/changes.md =====

# Draft 10: the sixth audit's findings on draft 9

Changed from draft 9: `E2b.md`, `E3.md`, `E9.md`, `edit-1942.md`, `plan.md`. No ticket or edge changed. Nothing is published or run. All four findings hold.

## 1. A half-written result, and one session for two invocations

**Checked**: `apps/cli/src/doc-images.ts:212-245` writes a temporary file and links it. A direct `wx` write can leave part of a file under the final name. `runStamp` is the minute, case and number (`apps/cli/src/evals/run.ts:256`); `callId` is built from it (`packages/verify/src/run.ts:427`), becomes `runId` (`apps/cli/src/verify.ts:132`) and then the session id (`packages/agent/src/claude-code.ts:92-99`).

**Changed**, `E2b.md`: the `wx` instruction is replaced by the audit's sentences; a unique `runStamp` component for each invocation; both in *Done when*. The existing test of the ids (`evals-layout.test.ts:413-416`) is named, since it has to change.

The losing run's local result stays hidden behind the repository's of the same name. It is *incomplete*, so it is never a default, and I added no rule for it.

## 2. *Same* over a lost pass, and the selection rules

**Checked**: `score.ts:26-43` passes a set with a false alarm within the limit and not one with a wrong element, and both are not `right`. `promptIdOf` hashes no model, and its prompts are built over placeholders (`abilities.ts:70-80`, `:319-323`).

**Changed**, `E9.md`:
- The sentence *it is chance or a change to the code* is cut.
- *Which earlier run* and *The same case* are rewritten as the audit words them. The reason table became the second and third pairing steps.
- Beside every word: the compared count, and both verdicts where both runs are full.
- A still-wrong case whose kind of mistake changed says then and now.
- Held-out: name and failed items only. The example, the text and *Done when* agree; the example is now two full runs with one held-out case.

**One addition this needed**, `E2b.md`: each run in a result carries `grade`, E2c's word. Without it, E9 would have to copy E2c's table to rebuild the kind of mistake, and could not tell *not found* from another element.

**Parse errors**: `E2b.md` and `E9.md` say the parser's message is never printed. `apps/cli/src/evals/layout.ts:50` prints it today for a `case.json`, a held-out one included.

## 3. A changed page leaves a false pass

**Checked**: the `hidden-element` page and label; `run.ts:940-945` asks again where the second element is null; the dry model answers null both times (`layout.ts:169-180`); the grade reads the first answer and the step (`:201-216`). A style that lines the other button up turns a right case into a miss while the dry pass stays right.

**Changed**: `E3.md`, the table's second row, *The three fields*, the reason under the table and the test; `edit-1942.md`; `plan.md` marks it as **a change to the approved design (§3.4) the owner must approve with publication**, at the top and in R11. `E9.md` needed nothing: it already compares the page.

## 4. History

**Changed**, `E9.md`: *cannot compare* after an unreadable line, the compared count beside each word, and the line-before baseline said outright. No free `--compare`.

## Not taken

Nothing. Open points 2 to 4 of draft 9 stand.

`results-format.md` is outside the draft and unchanged: it lists neither `page` nor `grade`.

===== FILE tickets/draft-10/edit-1942.md =====

# Edit to #1942 (draft, not made)

The command line in **Want** names `--held-out`, which E2b removes, nothing speaks of parts, `--full`, `--list` or when a new run is needed, and a run now leaves a JSON result graded by item, not a summary, and ends by comparing itself with an earlier one.

**Blocked by**: add E3 and E9; remove #1938, #1940 and #1642. #1642 is parked and would hold this ticket, and each later eval adds its own row. #1997 is closed and holds nothing.

## Title

OLD:

```
docs: evals/README.md tells a developer how to run an eval and read its summary
```

NEW:

```
docs: evals/README.md tells a developer how to run an eval and read its result
```

## Table row **Problem**

OLD:

```
| **Problem** | Nothing tells a person what `evals/` is, how to run it, what it costs, or how to read a summary, so the first person to change a prompt will not know to run one. |
```

NEW:

```
| **Problem** | Nothing tells a person what `evals/` is, how to run it, what it costs, or how to read a result, so the first person to change a prompt will not know to run one. |
```

## 1. Table row **Want**

OLD:

```
| **Want** | `evals/README.md` explains, for Lingtai's own developers, the evals there are, `pnpm evals <name> [--dry] [--held-out] [--model]`, the $5 cap, where raw answers go and where the summary goes, and how to compare two summaries; `doc/README.md`'s ADR 0133 row links to it. |
```

NEW:

```
| **Want** | `evals/README.md` explains, for Lingtai's own developers, the evals there are, `pnpm evals --list`, `--dry`, a part, `--full` and `--model`, the $5 cap, where a part's result file goes and where a full run's goes, when a new full run is needed, and how to read what a run says got better or worse, with `--against` and `--history`; it links to `evals/grading.md` for how a case is graded; `doc/README.md`'s ADR 0133 row links to it. |
```

## 2. The paragraph under the rule

OLD:

```
What a reader needs, in order: what an eval is here (prompt → cases → run → grade → summary), the folders and what each reports, running one (`--dry` first, then a real run, and what a real run costs), reading a summary, comparing two, adding a case or a folder, and what turns an ability on: its eval has passed, and a person writes that in the list with the prompt and the model it passed with (ADR 0134 §2, §7). Say what a miss, a false alarm and a held-out case are.
```

NEW:

```
What a reader needs, in order: what an eval is here (prompt → cases → run → grade → result), the folders (`evals/<ability>/cases/<scenario>/<case>/`) and what each reports, running a part while something is being changed (never a pass), `--dry` and what it says (a change to a page's file, a style included, needs a new full run), `--full` and what it costs (the only run that can pass, and the only one committed), reading a result (the lines on the screen and the JSON file; how a case is graded by item is `evals/grading.md`'s, linked and not repeated), reading the comparison a run ends with (which earlier run it takes and `--against` to name another; that *worse*, *better*, *mixed* and *same* come from cases newly wrong and newly right alone, never from cost, time or runs right of three; the count of compared cases beside the word, both verdicts where both runs are full, and a still-wrong case whose kind of mistake changed; *cannot compare*, and why a case is left out; that one case changing is weak evidence, since three runs of a few cases can differ by chance; that it changes no verdict), `--history`, adding a case (in its scenario's folder; a held-out case that failed and is then studied becomes an ordinary one, and a new one is written), and what turns an ability on: its eval has passed a full run, and a person writes that in the list with the prompt and the model it passed with (ADR 0134 §2, §7). Say what a miss, a false alarm, a held-out case and *incomplete* are, and the exit codes.
```

## 3. **Edges**

OLD:

```
- A run that stopped at the cap: say how the summary shows it.
```

NEW:

```
- A run that stopped at the cap: say how the result shows it.
```

## 4. **Done when**

OLD:

```
- [ ] `evals/README.md` covers the list above.
```

NEW:

```
- [ ] `evals/README.md` covers the list above and links to `evals/grading.md`.
```

===== FILE tickets/draft-10/plan.md =====

# Ticket plan: Lingtai's evals run in parts

- **Design**: *A part is for working, one full run is for passing*, version 2, sha256 `c8e7ca39e3278124c8318c8ef08887e629043d8da79399890f68843f7991c793`, approved (`approvals.md`, 2026-12-31 05:28 UTC; the design's header is from before that). Owner's answers to §8: 1 yes, 2 no (names only), 3 yes. **One rule of it is changed here and is not approved yet** (next section).
- **Decided since**: grading is by item (`doc-grading-guide.md`); a run's result is one JSON file (`results-format.md`, version 3), with the prompt's hash; what got better and worse is printed at the end of a run (E9), and a Markdown or HTML display comes later. Act has four items; `nothing else` is inside `result`.
- **Checked against**: `c3b2f0d2ba982dd8ddf37812555808a90f241aac`; `ddfa1ae1c` on `steven-zhc/studio` adds the glossary's *Words in the evals* (two documents, no code).
- The plan's questions and the rulings on both ticket audits are in the bodies.
- Nothing is published. Before publishing: commit `evals/grading.md` (the Chair, no ticket; E2c, E5 and #1942 cite it); replace `E1`…`E9` and `E2c` with issue numbers; set each *blocked by* in GitHub; hold every ticket.

## Needs the owner's approval with publication

- **A change to a page's file needs a new full run** (E3). The approved design, version 2 §3.4, counts only *what the model sees of a page*. A page can change where that does not, and the dry pass can stay right, so a saved pass can be false. E3's table, its hashes and tests, and the #1942 edit follow the new rule.

## Changed since draft 9

The sixth audit's findings, as the Chair ruled: E2b writes a result whole and gives each invocation its own `runStamp`; E3 counts a changed page; E9's choice of the earlier run, its pairing and its held-out lines are rewritten. No ticket or edge changed. `changes.md` lists each.

## Changed since draft 8

The owner asked that every run end with a comparison. E9 is new, blocked by E3; E3 also writes `page`; E2b and the #1942 edit follow. `changes.md` lists each.

## Changed since draft 7

The fifth audit settled all four findings and found one race: two full runs in the same minute from two homes. E2b now creates the repository file only where none is there, in place of the reservation across homes the audit asked for: the loser keeps an *incomplete* result in its own folder and nothing is lost but its cost. The Chair wrote this and no auditor has read it.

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
| R11 | `--dry` says what needs a new full run; newest finished run decides; *never measured*; nothing turns on or off (§3.4; a changed page file too, **the owner to approve**) | E3 |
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
| R27 | Every run ends by saying what got better and worse; the runs can be listed; counted from the files, never stored (owner) | E9; E3 (`page`) |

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
| E9 | evals: each run says what got better and what got worse since the one before | `feature` | E3 | `E9.md` |

Acceptance for each is its *Done when*. The edges, the issue edits below included, have no cycle.

**E5 and E7 also wait for the operator's commit of `evals/pages/`.** GitHub's *blocked by* lifts when E8 lands, not when the pages are committed, so both stay held until the commit is on the branch.

### Why each is one landable unit

| ID | Why it lands alone | Size and risk |
|---|---|---|
| E1 | A change to how one eval treats one fault. | Small: `layout.ts`, one test file, one ADR sentence. |
| E2a | A move with today's commands working as before. | Broad and mechanical: 20 folders, three test files. |
| E2c | The grade changes form and no verdict changes; the reasons show on the screen and in `grade.json` at once. Split from E2b, which was already the largest. | Small: `layout.ts`, `run.ts`'s line, their tests, one ADR paragraph. |
| E2b | Names, `--full`, scoring, the result file and where it goes are one command's contract: a piece of it alone leaves a command that misleads, and a result file for today's two half runs would be neither a part nor a full run. | **The largest.** `run.ts`, `score.ts`, `layout.ts`, their tests, 2 ADRs, the glossary. |
| E3 | Adds three hashes to the result and one freshness check; before it, every full run is simply *never measured* by it. | Medium. |
| E4 | One action on one kind of element; useful to acceptance with or without any eval. | Small. |
| E8 | A script and tests of it with fakes; nothing reads it. | Medium. Not proven until the operator runs it. |
| E5 | One eval with its cases; `--full` is refused by E2b's rule while three scenarios are empty. | Large. |
| E6 | Cases for three more scenarios on E5's runner. | Medium. |
| E7 | Two cases and their counts. | Small. |
| E9 | Reads result files and prints; no run's grade, verdict or file changes. | Medium. One pure comparison, `run.ts`, their tests, one ADR. |

- E6 is blocked by E5: the design lists no edge for step 6, but it adds cases to the eval step 5 builds.
- No Epic: eleven tickets are readable from their edges.
- No separate documentation ticket for the ADRs: they change with the step that makes each true, which overrides the planner role's default. The README stays #1942.
- E4 also edits ADR 0132 §2's `do:` row, which the design does not name.
- No `## Use cases` section: none of these has a page a person uses. CLAUDE.md gives a ticket without that section `brief`, and #1995, #1996, #1997 and #2003 are `feature` tickets that landed that way.
- E5 and E7: the labels are proven by `--dry`, which an attempt cannot run. The operator runs it before the first paid run.

## Owner's runs, not tickets

1. After E8: run its script, check the four line counts, read the diff, commit `evals/pages/`, then lift the holds on E5 and E7.
2. `pnpm evals --dry`, and E5's integration test of a page whose script fails, before the first paid run of E5's and E7's cases.
3. After E3, E6 and E7: `pnpm evals act --full` and `pnpm evals layout --full` (the design estimates about $0.10 and $0.05).

## Later work, no ticket

- **A display** of the result files (Markdown or HTML): each wrong case with its reasons, and the comparison E9 prints; a held-out case by name and failed item only.
- **A model grader** (`evals/grading.md`, question 4): no ticket here builds one. The first eval that needs it is case writing.

## Edits to open issues (drafts only; no issue was changed)

| Issue | What changes | Edges | Draft |
|---|---|---|---|
| #1942 `evals/README.md` | parts, `--full`, `--list`, when a new run is needed; the JSON result, how to read the comparison, the link to `evals/grading.md`, its title | add E3, E9; remove #1938, #1940, #1642 | `edit-1942.md` |
| #1940 seed params | two exports, not three; scenarios, held-out cases, the changed runner, items and the result file, its README row, line numbers | add E2b; remove #1938 | `edit-1940.md` |
| #1938 acceptance-red judge | its title, the sentences about the summary and `--dry`'s snapshot, and one line: read again before its hold is lifted | add E2b | `edit-1938.md` |
| #1642 `check: style` | one scenario folder, `--full`, items and the result file, its README row, line numbers; stays parked | add E2b | `edit-1642.md` |
| #1941 cold reviewer | nothing: the design does not decide its eval | unchanged | none |
| #1725, #1844, #1735, #1414, #1335, #1478, #340, #304 | nothing: not about evals | unchanged | none |

Closed work that no ticket here repeats: #1994 (a call can end at the first answer that does not fit), #1995 (the layout runner, grades, `--dry`), #1996 (the paid run, caps, `--held-out`, summary), #1997 (20 layout cases, 6 held out), #2003 (the picture before an act).

## Found while planning, in no ticket

- `pnpm e2e:start` and the seeds keep an exported `LINGTAI_DATABASE_URL` (`e2e/env/child-env.ts:11-15`, `e2e/seeds/lib/main.ts:87`), which beats the new store's file (`packages/env/src/index.ts:709`): from a shell that exports it, they would read and write the real log. E8 guards only the processes it starts.
- `doc/council/workflow.md` is not in the tree at the revision checked; it was read from an Orca checkpoint commit (`c619afa6e`).
