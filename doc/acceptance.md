# Acceptance

*How a ticket's use cases are checked in a browser, and what to do when one is red*

Acceptance checks that the change does what the ticket said a person would see, before it lands.

## What acceptance checks

A `feature` ticket carries a `## Use cases` section: what a person does on a page and what they see. Lingtai checks exactly that, in a real browser, against the running application. [Tickets](tickets.md) says how to write them.

A ticket of kind `bug`, or one with no use cases, is `brief`. A `brief` ticket that is still red after its fix rounds lands anyway, and the PR says *acceptance not passed*. Every other ticket is `spec`, and red refuses it.

You do not write the cases. A cases agent writes `tickets/<n>/cases.md` at `implement`, beside the implementer, from the use cases alone. It never sees the code, and the cases are committed after the implementer's last commit. So keep `given:`, `do:`, `check:` and `look:` lines out of the ticket: a ticket that carries them has written the script itself, and the expected values come from its author instead of being derived.

## What a case looks like

```markdown
## UC1: a closed PR sits in the last column beside the merged one, newest first
- given: pr-history —— project "demo", PR 1 merged and PR 2 closed without merging
- do: open /p/demo/pr
- check: the title of the board's last column = "Merged"
- check: the status pill on PR 2's card = "closed"
- look: PR 2's card is told apart from PR 1's at a glance by a muted "closed" pill
```

A case is one heading and one line per step. `given:` makes the state the page needs, with a [seed](seeds.md). `do:` acts on the page; `open /path at 390` sets the width and keeps the height at 720, and the default is 1280×720. `check:` asserts a value. `look:` asks whether the page reads right; it is reported and does not fail the case.

## Turning it on

Three pieces, all in the recipe. Write `verify: web` as the last action at `build:`, after the `run:` checks, so a red test saves the cases' cost. Write `acceptance: claude-code` beside the `agent:` at `implement:`. Declare an environment named `web` under `verify.environments`: how to set it up, start it and tell it is ready. The shapes are in [`verify:`](plugins/verify.md) and [`acceptance:`](plugins/acceptance.md).

`lingtai verify init` drafts the environment and writes it only on your yes, keeping a backup. `lingtai verify install` fetches Chromium ahead of time, so the first pass does not.

## Running a case yourself

`lingtai verify run <cases.md>` runs a file without a pass. Give it `--base <url>` for an app you started, or `--env <name>` to start the recipe's environment and stop it on every exit. It writes `allure-results/` under the directory `--out` names, a new temporary one by default: a result per use case, a screenshot per step, a `trace.zip`. It prints `npx allure serve <path>`.

By hand, a `look:` step runs, and costs a model call to read its screenshot: the answer is recorded as an observation and never fails the case. `check: style` steps are skipped, and a `given:` line is broken, because no seed is declared there. So the file above will not go green by hand. Reach the state with `lingtai seed run "<sentence>"` ([Seeds](seeds.md)), then point `--base` at the app with cases that carry no `given:`.

In a pass, the evidence, `environment.log` and `seeds.log` are under `~/.lingtai/runs/<project>/<runId>/verify/`, kept thirty days, and the task page's attempt tab links to them.

## When a case is red

A red buys a fix round, and the fixer's brief quotes the failed step. Before it refuses, the red is run once more in a fresh environment, which is why you may see two runs.

Both agents run again. A step the fixer thinks is wrong is `Disputed` and goes to the cases agent, and a line it changes must quote the ticket or it is refused.

An environment that will not start, or a missing Chromium, is not red. It goes to a person and buys no round. A pause or the day's ceiling met mid-run is neither: nothing was judged, and the ticket goes back to the queue.

## What it costs

Every model call is recorded as spend, `for: Acceptance`, the moment it is answered. The cases agent is one more call. A run by hand prints its calls and their spend, and appends no event, so it appears on no board.

`verify:` runs outside [the sandbox](safety.md), so a recipe with `sandbox.required: true` that names it is refused. The limits are in [Checks and spend](checks-and-spend.md).

## Next

[Seeds](seeds.md)
