# When something fails

*What Lingtai fixes on its own, what it asks you, and where you see it*

Things go wrong while a ticket is built. Lingtai answers each in one of three tiers, and every answer has a limit. This page is for somebody who has run the [tutorial](tutorial/index.md).

## The three tiers

<!-- site: steps -->
1. **A rule** answers first. It costs nothing: wait, merge the new main, run the checks again.
2. **An AI** answers when a rule cannot tell, where your recipe declares one. **Triage** (`triage:`) names a cause, and Lingtai picks the action for it. **A judge** (`judge:` at `proposed:`) picks one of the moves it is offered, never more than the limits left.
3. **A person** is last, asked only where a limit is spent, a ticket is unclear, or the environment is broken.

Past its limit, a tier hands up.

## The common failures

Limits marked **recipe** are settings; the rest are fixed.

| What went wrong | What happens | Who | The limit, and past it |
|---|---|---|---|
| The API is down | Work is saved; it waits and redoes the step | Rule | 3 tries, after 1, 5, then 15 minutes. Then it asks you |
| A flaky test | The checks run again once on the same code | Rule | One rerun. Red twice means it is real, and the agent fixes it |
| AI review found a bug, or the `run:` checks (tests, lint, typecheck) stay red | The agent fixes the lines on its own work | Rule for red checks; AI judge for review findings if your recipe declares `judge:`, otherwise you | 6 fixes (**recipe**). Then a fresh start from main, at most 2 (**recipe**), or it asks you |
| A red acceptance | A judge gives each failed line one cause. `code`: the implementer fixes it. `cases`: the cases agent changes it. `flaky`: the cases run once more. `tooling`: no agent acts. The task page and PR say which line was not checked and whether the fault is your seed's or Lingtai's (a Lingtai fault carries a **Report it to Lingtai** link, sent only if you submit it), and nothing is filed. Either way the line counts as blocked and the ticket lands, its PR listing each blocked line | AI judge if your recipe declares one `when: acceptance-red`; otherwise a rule runs both agents again | The same 6 fixes (**recipe**). `flaky` is offered once per attempt |
| The ticket is unclear | It stops and asks you; your answer goes into the ticket | You | 5 stops per ticket. After that it waits for you |
| The ticket is too big | It is split into parts that run in order | Triage if your recipe declares `triage:`; otherwise you | Split once, into at most 8 parts. A part still too big comes to you |
| Someone else changed main | The new main is merged in and the checks run again | Rule | 10 merges per attempt. Then it asks you |
| Merging main conflicts | A fix round resolves the conflict | Rule | 6 resolutions (**recipe**) |
| Origin refused the landing | Transient errors are retried; any other refusal goes to a declared judge, otherwise to you | Rule | 3 times. Then it asks you |
| The Claude limit ran out | Held until the limit lifts | Rule | Nothing counted, and waiting is free |
| The base is already red | One fix ticket for the first red commit | Rule | One per first red commit |
| The acceptance environment will not start | `setup` fails, `start` exits, `ready` does not answer, the cases do not parse, or a seed's log shows it down | You | No fix round and no tries |
| The setup is broken | No guessing: it asks you straight away | You | No limit and no tries |

**The AI rows need setup.** Splitting needs `triage:`, and judging review findings needs `judge:` at `proposed:`. Setup writes `triage:` where one of your agents can triage; otherwise a big ticket waits for you. It writes a review-findings `judge:` only where the implement agent can judge, and never the acceptance judge: add `judge: … when: acceptance-red` at `proposed:` yourself ([Acceptance](acceptance.md)). Delete `triage:` to turn triage off; without it, or without a review `judge:`, the ticket waits for you. Without the acceptance judge a red acceptance runs both agents again.

A failure not listed here is answered the same way; see the [reference](reference.md).

## Where you see it

`/report` lists what was fixed without you under **Handled for you**, and what needs you, with the moves you can take, under **Waiting on you**. **Why nothing runs** sits under the queue when nothing takes the work.

To find why one ticket failed, read from the narrowest view outward:

1. The attempt's row on `/p/<project>/ticket/<n>`. `never-started` is Lingtai's failure, not the ticket's.
2. The evidence of the refusing check, through the pointer there.
3. The run log, with [`lingtai attach <runId>`](cli.md#lingtai-attach).
4. Triage's summary, which is the cause it named.

## Next

[The recipe](recipe.md): where a person's approval goes and where the limits are set. The judge has its own page, [`judge:`](plugins/judge.md).
