# Checks and spend

*What is checked, who reviews, and what a run and a day may cost*

A recipe decides what must pass before review, which model reviews, and what a run, a ticket and a day may spend.

## What goes at `build:`

<!-- site: callout -->
A check runs once per attempt, not once per ticket, so its cost is its runtime multiplied by how often your tickets fail it. **Keep the checks that refuse.**

<!-- site: cards -->
- **Put what makes the worktree usable at `prepared`**, the cheapest place to fail. Install dependencies there.
- **Put the checks you would not merge without at `build`**, and nothing else. `build` refuses, and a refusal buys the agent a round to fix it.
- **Keep the AI review at `review`.** It and `verify:` are the checks that cost model money.
- **A red `run:` check at `build`, `proposed` or `merge` runs once more at once**; an agent is never rerun. A red that turns green on the rerun, whose failing tests are not in your diff and have failed on the base before, does not stop the attempt. It is filed as a minor finding.
- **Add a new check only on a green base**, or every ticket queues behind it.
- **For every check, make it fail once on purpose** and watch the attempt refuse.

A [`verify:`](plugins/verify.md), written last at `build`, runs the ticket's acceptance script. A model finds the element; code compares the value, so the model never decides a result. A red goes to the recipe's judge, line by line, or is answered as an ordinary red where none is declared. An environment that does not work goes to a person with no round. It runs on the host, and `sandbox.required` says nothing about it. It costs about $0.02 and 30–60 seconds at `build`, plus a small model call per `given:` line and the application's start. See [acceptance](acceptance.md).

To stop for a person, declare a [`human:`](plugins/human.md) or [`watch:`](plugins/watch.md) at `proposed:`, never at `merge:`. A [`run:`](plugins/run.md) written at a step that is redone whole must be safe to run twice. Every key and where it may be written is in [Plugins](plugins/index.md).

## Who reviews

A recipe names an agent and a model per action, not once. `agent:` and `model:` sit beside each step's action, and `runtime.agent` is only the default a step's `agent:` overrides.

- Write down, per role, which runtime and model you run and why, in one line in the recipe. Ours are in [`examples/lingtai-recipe.yml`](examples/lingtai-recipe.yml).
- Review with another model family than the implement agent's, so the review agent's blind spots are not the implement agent's.
- Write the review prompt yourself, from your own repository's history. The generic checklist is already built in. What a review agent lacks is what your codebase keeps getting wrong.
- Check that every runtime a role names is installed and signed in before the first attempt. [Requirements](requirements.md#accounts-you-must-sign-in-to) lists each sign-in.

GitHub Copilot can be named at `implement` and at `discuss.agent`; Antigravity only at `implement`. Neither reports a cost, so `runtime.limits.run.usd` never stops a run on either. The day's ceiling cannot see a Copilot run, and counts an Antigravity run only when the rate card has a row for its model. [Where each agent may be named](reference.md#where-each-agent-may-be-named) has the rest.

## What a run and a day may spend

Treat each limit as an alarm with a reason, and read one that fires as news about the ticket before you raise it.

- `runtime.limits` bounds a run (`turns`, `wall`), an attempt (`refusalFixes`, `conflictResolutions`) and a ticket (`newAttempts`), and `runtime.budget.evidence` sizes the capture your check produces. [The reference](reference.md#what-an-attempt-may-spend--runtimelimits-the-recipes) has each key and its default.
- Read `error_max_turns` as *the ticket was wrong*, not *the number was low*.
- Each automatic path has its own bound, and no restart resets it. Read the ledger early and use `lingtai:hold`.

The day's ceiling is `limits.day_usd` in `~/.lingtai/config.yml`, not in the recipe, and it covers the whole installation. Set it before you run unattended; with no ceiling nothing stops new work but the slots, so spend grows with `runtime.concurrency`. When the day's recorded spend reaches it, the conductor finishes every pass in flight and takes no new work until local midnight. `lingtai resume` does not lift it; [`lingtai ceiling`](cli.md#lingtai-ceiling) raises it for the day.

The ceiling counts what runs reported plus rate-card estimates for the runs that reported nothing, such as every Codex run. A run nothing could price is unknown and outside the figure.

## Where you see what was spent

The footer of every page that reads the log shows today's spend against the ceiling as two figures, reported and estimated, and `/report` has what each ticket cost; [the board](board.md#the-bar-and-the-footer) says where else spend appears.

## Next

[Acceptance](acceptance.md)
