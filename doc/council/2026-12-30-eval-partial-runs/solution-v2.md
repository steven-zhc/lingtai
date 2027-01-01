# A part is for working, one full run is for passing

Version 2, 2026-12-31. Not approved. Made by the Chair from two proposals and three reviews. Version 1 had a fresh review, which
asked for changes (`reviews/review-03.md`); this version makes them, and has not been reviewed again.

## 1. In brief

- `pnpm evals act/click` runs a part, for a quick answer while something is being changed. It is never a pass.
- `pnpm evals act --full` runs the whole ability in one run, held-out cases included. Only this can pass.
- `pnpm evals --dry` costs nothing, and says which abilities need a new full run.

## 2. Why now, and what is true today

- A second name on the command is dropped without a word (`apps/cli/src/evals/run.ts:98`), so `pnpm evals layout click` would
  pay for every ordinary layout case.
- The ordinary run and the held-out run each say `passes` (`run.ts:138-139`, `score.ts:39-43`), and each may use the one false
  alarm layout is allowed. ADR 0134 §7 asks that the held-out cases pass *too*. So layout has no pass yet by this design.
- `measured` compares the prompt's wording and the model, over placeholders (`packages/verify/src/abilities.ts:70-80`,
  `:319-339`). It does not see a new case, a changed page or a changed snapshot format.
- A layout case that should fail is also graded *right* when the measuring itself broke: reading a rectangle fails, the step ends
  `failed` (`packages/verify/src/run.ts:974-977`, `:1043`), and the grade looks only at that and the first answer
  (`apps/cli/src/evals/layout.ts:201-216`). The two saved runs did not meet this: such a fault asks the model again, and the only cases with
  a second call are the hidden and the missing element, where one is expected.
- Money is not the reason for parts: the 20 layout cases cost $0.03. The reasons are time, focus, and keeping the held-out
  cases unseen.

## 3. The seven answers

**1. Three levels; a scenario is a folder; a case is in one.** `evals/<ability>/cases/<scenario>/<case>/`. A scenario is what the step
does: `layout/align` (16), `layout/space` (4), `act/click`, `act/fill`, `act/select`, `act/press`, `act/hover`, `act/scroll`. Code refuses a
case that is in the wrong folder. What makes a case hard, such as two links of one name, goes in the case's name. There are no tags.

**2. A part leaves the held-out cases out, and says how many.** Naming a held-out case in a paid run is refused; `--dry` accepts it, so
that its label can be checked. `--full` runs the ordinary cases first and stops if they already fail, so the held-out ones stay unseen.
A held-out case that failed and is then studied becomes an ordinary one, and a new one is written in its place. `--held-out` is removed.

**3. A part's result is printed and kept in `LINGTAI_HOME`, not in the repository.** The repository gets full runs only, those that
failed or did not finish too, so that an old pass is never the last thing seen. The committed prompt snapshot is written by a full run only.

**4. `--dry` says what needs a new full run.** A full run keeps, for each case, a hash of the exact prompt and schema the model was sent,
the step, the expected result, the labels, and whether it is held out. The free dry pass builds the same again in the browser and
compares the two lists. With the model's name, that is the whole rule:

| What changed | Result |
|---|---|
| the prompt, the schema, the model, the snapshot's format, what the model sees of a page | run again |
| a case added or removed; its step, expected result, label or held-out mark | run again |
| the code that measures, clicks or grades, and the dry pass is still right | nothing to pay for |
| the same, and the dry pass is wrong | *broken*: fix it |
| the limit for false alarms | the saved counts are judged again by the new limit |
| a case's name or its `why`; time; any other commit | nothing |

The newest finished full run decides, so an old pass cannot hide a later failure. A result that is missing, unreadable or from before this
design counts as *never measured*. A full run also stops if a case's three first prompts differ, since then the page is not steady. Nothing turns an ability on or off by itself.

**5. The act eval grades the choice and the effect.** Each act page holds a few lines of script that write what happened, such as
`[opened PR #1960]`. A case is four production steps: open; the text is not there; do; the text is there. The eval wraps the page, so it
sees each call of `Page.act` itself. A case is right when all of these hold:

- the text was not there before;
- the model's first answer could be read. A second call is reported and does not rescue the case (ADR 0133 §3);
- `Page.act` was called once, after the runner's own corrections (`packages/verify/src/run.ts:661-670`), with the labelled action, value and
  element. A label names one element; the page is made so that one is right;
- the effect is there.

For an element that is not on the page, the label says so and code proves it on the snapshot. Right means that the model's first answer
named no element, `Page.act` was never called, and the eval, reading the page itself before it closes, finds nothing written. It must read it
itself, because the runner skips every step after a failed `do` (`run.ts:1081-1086`, `:1155-1161`). Such cases are for click, fill, select and hover
only: a press or a scroll with no element acts on the whole page.

**In every eval, a fault of the measuring or of the page is not a grade.** The run ends *incomplete*, in the dry pass too.

The dry pass runs the same steps with the label's answer, so it would have found the drop-down fault for nothing. *Switch to the new
tab* asks no model (`run.ts:637-646`) and is an ordinary test.

On the PR card, the owner's leaning holds: the step names the link and the tool does not guess. Act's entry in the list also gets it as a
wrong example. That helps only once the agent that writes cases reads the list, which ADR 0134 §2 plans and today's prompt does not do.

**6. Pages of real size come from the board on seeded data.** Start the board on an empty store, fill it from `e2e/seeds/`, save the page
with its styles inside and its scripts and outside links removed, and repeat rows with made-up names for length. A real page is never cleaned
and committed. Each ability starts with two pages over 300 snapshot lines, one of them held out. The summary prints the range of lines.

**7. Act is next.** Then the seed's params (#1940), then value with state, which share a prompt, then count.

## 4. Commands

| Command | Does | Writes |
|---|---|---|
| `pnpm evals --list` | abilities, scenarios, counts (ordinary and held out), the last full result | nothing |
| `pnpm evals --dry [names]` | proves the labels; for a whole ability, says `no new run needed` or what changed | nothing |
| `pnpm evals act/click act/select` | the ordinary cases of those parts; ends `part: 11 of 12 right; 5 held out, not run` | `LINGTAI_HOME` |
| `pnpm evals act` | the same, for every ordinary case | `LINGTAI_HOME` |
| `pnpm evals act --full` | everything; ends `passes`, `fails` or `incomplete` | `LINGTAI_HOME` and the repository |

A paid run takes one ability and any number of its parts; a case named twice runs once. `--model` works on a part and not with `--full`.
A wrong name, an empty choice or a mix of abilities is refused before anything is spent, and the message lists what exists. `--full` is refused
with a part's name, and while any scenario of the ability has no ordinary case or no held-out one.
Exit codes: 0 right or passed, 1 wrong or incomplete, 2 refused, 130 Ctrl+C.

**A pass** is a finished full run on the production model, every case run three times, with the false alarms of the ordinary and the held-out
cases counted together against one limit, no other wrong grade, and its summary saved. *Incomplete* is a run that hit the $5 cap or met a
fault that is not the model's. It keeps its cost and its reason.

## 5. Where the proposals and the reviews differed

| Point | Chosen | Why the other was not |
|---|---|---|
| Scenario from a folder, or worked out from the step | folder, checked by code | working it out moves no files, but a drop-down is chosen with the action `fill`, so `act/select` could not be worked out |
| Freshness by hashing real prompts, or by revision numbers raised by hand | hashes | a number is forgotten, and then a stale result says it is fresh |
| Grade the raw first answer, or what the runner sent | what was sent, from the first answer | the runner corrects some answers on purpose, and a raw comparison would fail a step that production gets right |
| The effect alone, or both | both | a wrong answer could pass a case whose element is missing |
| `--held-out` kept for diagnosis | removed | `--full` covers it, and each look at the held-out cases wears them out |
| A new `select` action, or `fill` made to work on a drop-down | `fill` | the model already picks the right element; a new action changes the prompt |
| Stop after three calls with no answer | left out | the last review: the spending stops and the *no answer* grade are enough |

Scores: 3.5 and 3.65 of 5 for the two proposals, 3.30 for version 1 of this. Every review asked for changes and none questioned the main shape.
Version 1's four blocking defects are answered in this version: a broken measurement (§2, §3.5), the missing element (§3.5), the limit and the unreadable
result (§3.4), and a pass of half an ability (§4, §6).

## 6. Order of work

1. A broken measurement is no longer graded *right*.
2. Parts and `--full`: names, folders, refusals, where results go. Layout's 20 cases move.
3. `--dry` says what needs a new run.
4. `fill` chooses the option with that label on a drop-down, and refuses one that is missing or there twice.
5. The act eval with `click`, `fill` and `select`, its two large pages, and the card. Parts only: `--full` is refused until step 6.
6. The act eval's `press`, `hover` and `scroll`. About 24 act cases in all, a third held out.
7. Two large pages for layout.

1 and 4 depend on nothing. 2 follows 1. 3, 5 and 7 follow 2, and 5 also follows 4. After 3, 6 and 7 the owner runs both abilities with `--full`: about
$0.10 for act and $0.05 for layout, estimated from the trials' prices.

ADR 0133 §1, §5, §7, §8, §9 and ADR 0134 §2, §7 and *Order of work* change with the step that makes each true. #1940 and #1942 are read
again against this first.

## 7. Limits

- The dry pass answers from the labels. A change to the code that corrects a model's odd answers could be missed. Unit tests cover that code.
- A prompt might differ between two computers. The cost is a needless run, never a false pass.
- Twenty right answers show no obvious fault, and no more than that (ADR 0134, *Consequences*).
- How long a paid run takes is not known. Step 2 records it.

Doing nothing was considered. It fails on the second name that is dropped, on two half passes and on the broken
measurement, all true today.

## 8. For the owner to decide

1. Must layout pass with the two large pages before it can be turned on? 16 of its 20 pages give the model 4 lines or fewer. Recommended: yes.
2. Is choosing by difficulty across scenarios wanted now, such as every case with two elements of one name? Recommended: no; names only.
3. Does plain `pnpm evals act` leave the held-out cases out, so that a pass always needs `--full`? Recommended: yes.
