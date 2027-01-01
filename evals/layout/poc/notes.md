# The layout proof of concept: what it showed

The whole flow of an eval, run once for `layout` on scripted answers. No model was asked and nothing was spent.

- `report-1-first.md`: the first full run, with nothing in use to compare with. Advice: do not adopt.
- `report-2-better.md`: the second, with a changed prompt, compared with the first. Advice: adopt.
- `bash evals/layout/poc/flow.sh <a folder that does not exist>` runs it again, in about 70 seconds, in a clone with
  a `LINGTAI_HOME` of its own. The model and the summary agent are `scripted.ts`; the rest is the real code.

## What works

| Command in the flow | What it printed |
|---|---|
| `pnpm evals layout --dry` | `20 / 20 道对`, and the three held-out cases that repeat an ordinary one |
| `pnpm evals layout --full`, nothing in use | `layout：不建议采用`, 18 of 20 |
| `pnpm evals layout --adopt` | commits `live.json` and that run's `.json` and `.md`, nothing else |
| `--full` with the prompt changed and not committed | refused, names `packages/verify/src/run.ts`, exit 1 |
| `pnpm evals layout/align` on the same uncommitted change | `layout/align：变好`, written under `LINGTAI_HOME/evals/` |
| `--full` after committing it | `layout：建议采用`, 20 of 20; `bar-middle` was wrong once, run three more times, wavered |
| `--against <first run>` | `变好`, asks no model |
| `--adopt <first run>` with the new prompt in the code | refused: the prompt has changed since that run |
| `--adopt` | commits the second run as the one in use |

Each row of the decision, the edges of each number, and a failed measurement interrupting the run are in the unit tests
and in `apps/cli/integration/evals-flow.test.ts`.

## Not tried

- A real model call, and so the summary agent's real prompt: whether Sonnet writes a reason worth reading is unknown.
- `--full --model <other>`; the $5 cap with real prices; Ctrl+C by hand.
- The whole integration suite. Only the two `evals-*` files were run.

## Where the design did not fit the code

**To decide before the tickets**

1. Production always asks a second time when the answer is null, so the two cases whose right answer is "no such
   element" ask twice every time. "Asked again" is therefore 6 runs of 60 when everything is right.
2. Three held-out cases repeat an ordinary case (`align-1px-apart`, `align-bottom`, `off-centre-2px`). `--dry` says so
   and does not refuse: refusing would block every full run until their replacements exist.
3. A run that is advised against can still be adopted; the command prints the advice again and goes on.
4. Cases run four at a time. The design does not say. One at a time the scripted flow took four minutes, not one. With $0.30
   kept back for each call in flight, a run stops somewhat before $5.
5. Held-out status is read from today's cases, also for the old run. Otherwise a case held out since then would be
   named to the summary agent.
6. A fault in a held-out case names the case, because somebody has to repair it.

**The entry and the grader**

7. The entry needs more than the design's table: `parse`, `scenario`, `answerForm` and `modelAt` as well.
8. `samples` are finished texts with a label each, not inputs. `file` and `function` are only labels, so nothing could
   call the prompt function from them, and the report needs a heading for each sample.
9. `run` takes a context (browser, base address, page, signal, stamp, the recorded calls) rather than
   `(input, model, page)`.
10. The grader's reasons are in Chinese in the JSON too. The design shows English in the JSON and Chinese in the
    report, which would need two sets of sentences.
11. `askModel` is not a parameter of `grade`; only a model grader needs it.

**Hashes and places**

12. The prompt hash covers the samples and the answer form, so it is not the `bdae62c4535a` of the two old results.
    Those two cannot be compared with; the first real full run has nothing in use.
13. The model's place is printed as file and constant name, not `ports.ts:8`: a line number goes wrong on the next edit.
14. A case's hash leaves out `name`, `why`, `heldOut` and `from`, so moving or explaining a case does not end its
    comparison.

**Failures**

15. Only the prefix of the failure text tells a service failure from a bad answer. The model port should carry a kind.
16. The retry of a service failure is the whole attempt, after production's own second call. An error and then a timeout
    count as interrupted.
17. An interrupted run gets no comparison.
18. "没法判断" comes from code only. The agent chooses between adopt and keep.

**The report**

19. A row for "asked again" was added to the comparison table: the design's text asks for it, the sample lacks it.
20. Reports in rows 2 to 4 carry a line with the code's own judgement above the agent's reason.
21. "Time" is the time spent waiting for the model.

## Left out

- Asked for by the task: seed-params, act, pages, `modelGrader`, `aggregateGrader`, `--history`, several evals in one
  command, `--adopt none`, new held-out cases, recipe hashes, documents.
- Also: `--list`; a check that model and runtime fit beyond the `claude-` prefix; starting the browser only for an eval
  that needs a page.
- Gone: the `--held-out` flag, `prompt.snapshot.md`, and the old stop at one call over $0.30.

## The first real run

From this worktree, everything committed. Estimates use the 2026-12-31-0247 run: 18 calls for $0.0090.

    pnpm evals layout --dry          # free, about 6 seconds
    pnpm evals layout/align          # about 39 Haiku calls, about $0.02
    pnpm evals layout --full         # about 66 Haiku calls, about $0.03, and one Sonnet summary, perhaps $0.01–0.03
    pnpm evals layout --adopt        # commits evals/layout/live.json and the run

About $0.10 in all. The Sonnet figure is a guess; the cap is $5 a run. `layout/align` writes under the real
`LINGTAI_HOME/evals/layout/`; `--full` writes into `evals/layout/results/`.
